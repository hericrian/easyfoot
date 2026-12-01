/**
 * Link público da partida (easyfoot.pages.dev/#/p/<id>): times, placar ao vivo, resultados
 * e confirmação de presença sem login. Quem organiza publica; o app dele puxa as confirmações.
 */
import type { Court, Entry, GameSide, Match } from "../types";
import type { PublicMatch, PublicMatchResponse, PublicSide, Rsvp } from "./publicTypes";
import { api } from "./cloud";
import { elapsedMs, liveScore, toGame } from "./live";
import { sideScore } from "./ranking";
import { SITE_URL } from "./share";
import { nameKey, uid } from "./util";

export function publicUrl(id: string): string {
  return `${SITE_URL}/p/${id}`;
}

function side(s: GameSide): PublicSide {
  return {
    name: s.name,
    color: s.color,
    score: sideScore(s),
    scorers: s.players.filter((p) => p.goals > 0 || (p.assists ?? 0) > 0).map((p) => ({ name: p.name, goals: p.goals || 0, assists: p.assists || 0 })),
  };
}

/** O que vai para o link público. Pagamentos e valores ficam de fora. */
export function buildPublic(m: Match, court?: Court, now = Date.now()): PublicMatch {
  const byId = new Map(m.entries.map((e) => [e.id, e]));
  let live: PublicMatch["live"] = null;
  if (m.live) {
    const g = toGame(m.live, now);
    const [sa, sb] = liveScore(m.live);
    live = {
      a: { ...side(g.a), score: sa },
      b: { ...side(g.b), score: sb },
      elapsedMs: elapsedMs(m.live, now),
      running: m.live.runningSince !== null,
      durationSec: m.live.durationSec,
    };
  }
  return {
    title: m.title,
    location: m.location,
    address: court?.address ?? "",
    date: m.date,
    time: m.time,
    endTime: m.endTime ?? "",
    entries: m.entries.map((e) => ({ name: e.name, gk: e.gk, reserve: e.reserve })),
    teams: m.teams.map((t) => ({
      name: t.name,
      color: t.color,
      players: t.playerIds
        .map((id) => byId.get(id))
        .filter((e): e is Entry => !!e)
        .map((e) => ({ name: e.name, gk: e.gk })),
    })),
    games: m.games.map((g) => ({ at: g.createdAt, durationMs: g.durationMs ?? 0, a: side(g.a), b: side(g.b) })),
    live,
  };
}

export async function publishMatch(m: Match, court?: Court): Promise<void> {
  const res = await api("/api/matches", {
    method: "POST",
    body: JSON.stringify({ id: m.id, match: buildPublic(m, court), rsvpOpen: !!m.rsvp?.open, maxPlayers: m.rsvp?.max ?? 0 }),
  });
  if (!res) throw new Error("Entre com sua conta Google para criar o link.");
  if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error || "Não foi possível publicar.");
}

export async function unpublishMatch(id: string): Promise<void> {
  await api(`/api/matches?id=${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function fetchPublic(id: string): Promise<PublicMatchResponse> {
  const res = await fetch(`/api/matches?id=${encodeURIComponent(id)}`, { headers: { accept: "application/json" }, cache: "no-store" });
  const data = (await res.json().catch(() => ({}))) as PublicMatchResponse & { error?: string };
  if (!res.ok) throw new Error(data.error || "Partida não encontrada.");
  return data;
}

/** Tempo de jogo no link público, corrigindo a diferença de relógio com o servidor. */
export function publicElapsed(r: PublicMatchResponse, fetchedAt: number, now = Date.now()): number {
  const live = r.match.live;
  if (!live) return 0;
  return live.elapsedMs + (live.running ? Math.max(0, r.serverNow - r.updatedAt + (now - fetchedAt)) : 0);
}

// ---------- Confirmação de presença ----------

const MINE = "easyfoot:rsvp";

type MyRsvp = { id: string; token: string; name: string };

export function myRsvp(matchId: string): MyRsvp | null {
  try {
    return (JSON.parse(localStorage.getItem(MINE) || "{}") as Record<string, MyRsvp>)[matchId] ?? null;
  } catch {
    return null;
  }
}

function setMyRsvp(matchId: string, v: MyRsvp | null) {
  try {
    const all = JSON.parse(localStorage.getItem(MINE) || "{}") as Record<string, MyRsvp>;
    if (v) all[matchId] = v;
    else delete all[matchId];
    localStorage.setItem(MINE, JSON.stringify(all));
  } catch {
    /* ignore */
  }
}

export async function confirmPresence(matchId: string, name: string, gk: boolean, website = ""): Promise<void> {
  const res = await fetch("/api/rsvp", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ matchId, name, gk, website }),
  });
  const data = (await res.json().catch(() => ({}))) as { id?: string; token?: string; error?: string };
  if (!res.ok || !data.id || !data.token) throw new Error(data.error || "Não foi possível confirmar.");
  setMyRsvp(matchId, { id: data.id, token: data.token, name });
}

export async function cancelPresence(matchId: string): Promise<void> {
  const mine = myRsvp(matchId);
  if (!mine) return;
  const res = await fetch(`/api/rsvp?id=${encodeURIComponent(mine.id)}&token=${encodeURIComponent(mine.token)}`, { method: "DELETE" });
  if (!res.ok) throw new Error("Não foi possível cancelar.");
  setMyRsvp(matchId, null);
}

/** Organizador tira alguém da lista do link. */
export async function removeRsvp(id: string): Promise<void> {
  await api(`/api/rsvp?id=${encodeURIComponent(id)}`, { method: "DELETE" });
}

/**
 * Junta as confirmações do link na lista da partida. Quem passou das vagas entra como reserva;
 * quem cancelou sai. Nomes que já estavam na lista não duplicam.
 */
export function mergeRsvps(m: Match, rsvps: Rsvp[]): { entries: Entry[]; added: number; removed: number } {
  const ids = new Set(rsvps.map((r) => r.id));
  let removed = 0;
  const entries = m.entries
    .filter((e) => {
      const keep = !e.rsvpId || ids.has(e.rsvpId);
      if (!keep) removed++;
      return keep;
    })
    .map((e) => ({ ...e }));
  const known = new Set(entries.map((e) => e.rsvpId).filter(Boolean));
  const names = new Set(entries.map((e) => nameKey(e.name)));
  const max = m.rsvp?.max ?? 0;
  let added = 0;
  for (const r of [...rsvps].sort((a, b) => a.createdAt - b.createdAt)) {
    if (known.has(r.id)) continue;
    const k = nameKey(r.name);
    if (names.has(k)) {
      // Já estava na lista (ex.: adicionado à mão): só liga à confirmação
      const e = entries.find((x) => nameKey(x.name) === k && !x.rsvpId);
      if (e) e.rsvpId = r.id;
      continue;
    }
    names.add(k);
    const active = entries.filter((e) => !e.reserve).length;
    entries.push({ id: uid(), name: r.name, gk: r.gk, reserve: max > 0 && active >= max, rsvpId: r.id });
    added++;
  }
  return { entries, added, removed };
}

// ---------- Publicação automática ----------

const published = new Map<string, string>();

function publishKey(m: Match, court?: Court): string {
  const p = buildPublic(m, court);
  // O tempo corrido muda a cada instante; o que importa é o estado (rodando/pausado, placar)
  const live = p.live ? { ...p.live, elapsedMs: m.live?.runningSince ?? m.live?.elapsedMs ?? 0 } : null;
  return JSON.stringify({ ...p, live, rsvp: m.rsvp ?? null });
}

/** Republica os links públicos que mudaram. Chamado a cada alteração (com espera). */
export async function syncPublicMatches(matches: Match[], courts: Court[]): Promise<void> {
  for (const m of matches) {
    if (!m.publicLink) continue;
    const court = courts.find((c) => c.id === m.courtId);
    const key = publishKey(m, court);
    if (published.get(m.id) === key) continue;
    try {
      await publishMatch(m, court);
      published.set(m.id, key);
    } catch {
      /* offline: tenta na próxima alteração */
    }
  }
}

export function forgetPublished(id: string) {
  published.delete(id);
}

// ---------- Sorteio ao vivo ----------

/** Agenda (ou faz "agora") o sorteio ao vivo pelo link. `revealAt` no relógio do servidor. */
export async function scheduleLiveDraw(
  matchId: string,
  revealAt: number,
  teamCount: number,
  scores: Record<string, number> | null,
): Promise<{ revealAt: number; offset: number }> {
  const sentAt = Date.now();
  const res = await api("/api/draws", { method: "POST", body: JSON.stringify({ matchId, revealAt, teamCount, scores }) });
  if (!res) throw new Error("Entre com sua conta Google para sortear ao vivo.");
  const data = (await res.json().catch(() => ({}))) as { revealAt?: number; serverNow?: number; error?: string };
  if (!res.ok || !data.revealAt) throw new Error(data.error || "Não foi possível agendar o sorteio.");
  const offset = data.serverNow ? data.serverNow - Math.round((sentAt + Date.now()) / 2) : 0;
  return { revealAt: data.revealAt, offset };
}

export async function cancelLiveDraw(matchId: string): Promise<void> {
  await api(`/api/draws?matchId=${encodeURIComponent(matchId)}`, { method: "DELETE" });
}

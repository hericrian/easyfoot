/**
 * Ranking compartilhado: os jogos de quem está logado vão para o banco (Cloudflare D1)
 * e todo mundo vê o mesmo ranking — geral e por horário + local — em qualquer aparelho.
 * Cada horário + local é um grupo com organizador: só membros (com o código) publicam jogos.
 */
import type { Game, Match } from "../types";
import { idToken } from "./auth";
import { slotOf } from "./slots";
import { nameKey } from "./util";
import type { AliasMap } from "./ranking";

export type SharedGroup = { key: string; label: string; count: number };
export type SharedGame = Game & { grp: string; playedAt: number };
export type SharedAlias = { grp: string; alias: string; target: string; targetName: string };

/** Ranking de um horário fixo num local: "Terça · 20h às 21h · Arena X". */
export function groupOf(m: Pick<Match, "date" | "time" | "endTime" | "location">): { key: string; label: string } | null {
  const slot = slotOf(m);
  if (!slot) return null;
  const loc = nameKey(m.location || "");
  return { key: `${slot.key}|${loc}`, label: m.location ? `${slot.label} · ${m.location.trim()}` : slot.label };
}

/** Ordem: segunda → domingo, depois horário (mesma regra dos chips locais). */
export function groupOrder(key: string): number {
  const [wd, time] = key.split("-");
  const [h, mi] = (time || "0:0").split(":").map(Number);
  return ((Number(wd) + 6) % 7) * 1440 + (h || 0) * 60 + (mi || 0);
}

function loadJson<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem(key) || "null") ?? fallback;
  } catch {
    return fallback;
  }
}

function saveJson(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* ignore */
  }
}

const SYNCED = "easyfoot:synced";
const DENIED = "easyfoot:denied-groups";

/** Horários em que esta conta não é membro: os jogos ficam só no aparelho até entrar com o código. */
export function deniedGroups(): Record<string, string> {
  return loadJson<Record<string, string>>(DENIED, {});
}

function setDenied(map: Record<string, string>) {
  saveJson(DENIED, map);
  window.dispatchEvent(new Event("easyfoot:groups"));
}

/** Requisição autenticada à API. `null` quando não há login. */
export async function api(path: string, init: RequestInit = {}): Promise<Response | null> {
  const token = await idToken();
  if (!token) return null;
  return fetch(path, {
    ...init,
    headers: { ...(init.body ? { "content-type": "application/json" } : {}), ...(init.headers || {}), authorization: `Bearer ${token}` },
  });
}

async function errorOf(res: Response | null): Promise<string> {
  if (!res) return "Entre com sua conta Google.";
  try {
    return ((await res.json()) as { error?: string }).error || `Erro ${res.status}`;
  } catch {
    return `Erro ${res.status}`;
  }
}

function payload(m: Match, g: Game) {
  const grp = groupOf(m)!;
  const side = (s: Game["a"]) => ({ ...s, players: s.players.map((p) => ({ id: p.id, name: p.name, goals: p.goals || 0, assists: p.assists || 0 })) });
  return { id: g.id, grp: grp.key, grpLabel: grp.label, playedAt: g.createdAt, a: side(g.a), b: side(g.b) };
}

export type SyncResult = { sent: number; created: { grp: string; code: string; label: string }[]; denied: { grp: string; label: string }[] };

let syncing = false;

/** Envia jogos novos ou alterados. Silencioso sem login/offline; tenta de novo na próxima mudança. */
export async function syncGames(matches: Match[]): Promise<SyncResult> {
  const out: SyncResult = { sent: 0, created: [], denied: [] };
  if (syncing) return out;
  const token = await idToken();
  if (!token) return out;
  syncing = true;
  try {
    const synced = loadJson<Record<string, string>>(SYNCED, {});
    const denied = deniedGroups();
    const pending: ReturnType<typeof payload>[] = [];
    const hashes: Record<string, string> = {};
    const labels: Record<string, string> = {};
    for (const m of matches) {
      const grp = groupOf(m);
      if (!grp || denied[grp.key]) continue;
      labels[grp.key] = grp.label;
      for (const g of m.games) {
        const p = payload(m, g);
        const h = JSON.stringify(p);
        if (synced[g.id] !== h) {
          pending.push(p);
          hashes[g.id] = h;
        }
      }
    }
    for (let i = 0; i < pending.length; i += 100) {
      const chunk = pending.slice(i, i + 100);
      const res = await fetch("/api/games", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
        body: JSON.stringify({ games: chunk }),
      });
      if (!res.ok) break;
      const data = (await res.json()) as { denied?: string[]; created?: { grp: string; code: string }[] };
      const deniedNow = new Set(data.denied ?? []);
      for (const p of chunk) {
        if (deniedNow.has(p.grp)) continue;
        synced[p.id] = hashes[p.id];
        out.sent++;
      }
      saveJson(SYNCED, synced);
      for (const c of data.created ?? []) out.created.push({ ...c, label: labels[c.grp] ?? c.grp });
      if (deniedNow.size) {
        const map = deniedGroups();
        for (const grp of deniedNow) {
          if (!map[grp]) out.denied.push({ grp, label: labels[grp] ?? grp });
          map[grp] = labels[grp] ?? grp;
        }
        setDenied(map);
      }
    }
    return out;
  } catch {
    return out;
  } finally {
    syncing = false;
  }
}

export async function deleteSharedGame(id: string): Promise<void> {
  const synced = loadJson<Record<string, string>>(SYNCED, {});
  delete synced[id];
  saveJson(SYNCED, synced);
  try {
    await api(`/api/games?id=${encodeURIComponent(id)}`, { method: "DELETE" });
  } catch {
    /* offline: fica no ranking até a próxima vez */
  }
}

export type SharedData = { groups: SharedGroup[]; games: SharedGame[]; aliases: SharedAlias[]; truncated?: boolean };

export async function fetchShared(grp?: string, range?: { from: number; to: number } | null): Promise<SharedData> {
  const q = new URLSearchParams();
  if (grp) q.set("grp", grp);
  if (range) {
    q.set("from", String(Math.floor(range.from)));
    if (range.to < Number.MAX_SAFE_INTEGER) q.set("to", String(Math.floor(range.to)));
  }
  const qs = q.toString();
  const res = await fetch(`/api/games${qs ? `?${qs}` : ""}`, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = (await res.json()) as SharedData;
  data.aliases ??= [];
  data.groups.sort((a, b) => groupOrder(a.key) - groupOrder(b.key));
  return data;
}

/** Apelidos do grupo escolhido (ou de todos, no ranking geral). */
export function aliasMap(aliases: SharedAlias[], grp?: string | null): AliasMap {
  const out: AliasMap = {};
  for (const a of aliases) if (!grp || a.grp === grp) out[a.alias] = a.targetName;
  return out;
}

export function hasUnsyncedGames(matches: Match[]): boolean {
  const synced = loadJson<Record<string, string>>(SYNCED, {});
  return matches.some((m) => groupOf(m) && m.games.some((g) => !synced[g.id]));
}

// ---------- Grupos ----------

export type GroupMember = { uid: string; name: string; owner: boolean; me: boolean };
export type GroupInfo = { exists: boolean; label?: string; role: "owner" | "member" | null; code?: string; members?: GroupMember[] };

export async function groupInfo(grp: string): Promise<GroupInfo> {
  const q = `/api/groups?grp=${encodeURIComponent(grp)}`;
  const res = (await api(q)) ?? (await fetch(q));
  if (!res.ok) throw new Error(await errorOf(res));
  return (await res.json()) as GroupInfo;
}

async function groupAction(body: Record<string, unknown>): Promise<Record<string, unknown>> {
  const res = await api("/api/groups", { method: "POST", body: JSON.stringify(body) });
  if (!res?.ok) throw new Error(await errorOf(res));
  return (await res.json()) as Record<string, unknown>;
}

/** Entra no grupo pelo código e libera os jogos daquele horário para o ranking. */
export async function joinGroup(code: string): Promise<{ grp: string; label: string }> {
  const r = (await groupAction({ action: "join", code })) as { grp: string; label: string };
  const map = deniedGroups();
  delete map[r.grp];
  setDenied(map);
  return r;
}

export const leaveGroup = (grp: string) => groupAction({ action: "leave", grp });
export const rotateCode = async (grp: string) => String((await groupAction({ action: "rotate", grp })).code);
export const kickMember = (grp: string, uid: string) => groupAction({ action: "kick", grp, uid });

// ---------- Apelidos ----------

export async function addSharedAlias(grp: string, alias: string, target: string): Promise<void> {
  const res = await api("/api/aliases", { method: "POST", body: JSON.stringify({ grp, alias, target }) });
  if (!res?.ok) throw new Error(await errorOf(res));
}

export async function removeSharedAlias(grp: string, alias: string): Promise<void> {
  const res = await api(`/api/aliases?grp=${encodeURIComponent(grp)}&alias=${encodeURIComponent(alias)}`, { method: "DELETE" });
  if (!res?.ok) throw new Error(await errorOf(res));
}

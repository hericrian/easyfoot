/**
 * Sorteio ao vivo: mesma regra no servidor (sorteio agendado) e no aparelho (sorteio local).
 * O resultado é calculado com uma semente, então dá para reproduzir e conferir.
 */
import type { DrawRecord, Entry, Match, Team } from "../types";
import type { DrawResult, PublicMatch, Rsvp } from "./publicTypes";
import { drawTeams } from "./draw";
import { nameKey, uid } from "./util";

/** Duração da animação do dado (ms). */
export const DRAW_MS = 10_000;

/** Gerador pseudoaleatório com semente (mulberry32). */
export function seededRandom(seed: string): () => number {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Lista do link na hora do sorteio: lista do organizador + quem confirmou pelo link (com vagas). */
export function drawListFrom(m: Pick<PublicMatch, "entries">, rsvps: Pick<Rsvp, "name" | "gk" | "createdAt">[], maxPlayers: number): DrawResult["list"] {
  const list = m.entries.map((e) => ({ name: e.name, gk: e.gk, reserve: e.reserve }));
  const known = new Set(list.map((e) => nameKey(e.name)));
  for (const r of [...rsvps].sort((a, b) => a.createdAt - b.createdAt)) {
    const k = nameKey(r.name);
    if (known.has(k)) continue;
    known.add(k);
    const active = list.filter((e) => !e.reserve).length;
    list.push({ name: r.name, gk: r.gk, reserve: maxPlayers > 0 && active >= maxPlayers });
  }
  return list;
}

/**
 * Sorteia os times a partir da lista. `scores` = força por nameKey (0..1), opcional.
 * Quem é reserva fica fora; um goleiro por time quando houver.
 */
export function computeDraw(list: DrawResult["list"], teamCount: number, scores: Record<string, number> | null, seed: string): DrawResult {
  const entries: Entry[] = list.map((e, i) => ({ id: String(i), name: e.name, gk: e.gk, reserve: e.reserve }));
  const active = entries.filter((e) => !e.reserve);
  const count = Math.max(2, Math.min(8, teamCount, Math.max(2, Math.floor(active.length / 2))));
  let byId: Record<string, number> | undefined;
  if (scores && Object.keys(scores).length) {
    byId = {};
    for (const e of active) byId[e.id] = scores[nameKey(e.name)] ?? 0.5;
  }
  const teams = drawTeams(entries, count, byId, seededRandom(seed));
  return {
    teams: teams.map((t) => ({
      name: t.name,
      color: t.color,
      players: t.playerIds.map((id) => entries[Number(id)]).map((e) => ({ name: e.name, gk: e.gk })),
    })),
    list,
  };
}

/** Aplica o resultado na partida: times por nome, criando quem ainda não estava na lista. */
export function applyDrawResult(m: Match, r: DrawResult): { entries: Entry[]; teams: Team[] } {
  const entries = m.entries.map((e) => ({ ...e }));
  const byKey = new Map(entries.map((e) => [nameKey(e.name), e]));
  for (const e of r.list) {
    const k = nameKey(e.name);
    const cur = byKey.get(k);
    if (cur) cur.reserve = e.reserve;
    else {
      const fresh: Entry = { id: uid(), name: e.name, gk: e.gk, reserve: e.reserve };
      entries.push(fresh);
      byKey.set(k, fresh);
    }
  }
  const teams: Team[] = r.teams.map((t, i) => ({
    id: m.teams[i]?.id ?? uid(),
    name: t.name,
    color: t.color,
    playerIds: t.players.map((p) => byKey.get(nameKey(p.name))?.id).filter((id): id is string => !!id),
  }));
  return { entries, teams };
}

export function drawRecord(r: DrawResult, at: number, mode: DrawRecord["mode"]): DrawRecord {
  return { id: uid(), at, mode, teams: r.teams, list: r.list };
}

/** Times atuais da partida no formato do resultado (para sortear no aparelho e registrar). */
export function resultFromMatch(m: Match): DrawResult {
  const byId = new Map(m.entries.map((e) => [e.id, e]));
  return {
    teams: m.teams.map((t) => ({
      name: t.name,
      color: t.color,
      players: t.playerIds
        .map((id) => byId.get(id))
        .filter((e): e is Entry => !!e)
        .map((e) => ({ name: e.name, gk: e.gk })),
    })),
    list: m.entries.map((e) => ({ name: e.name, gk: e.gk, reserve: e.reserve })),
  };
}

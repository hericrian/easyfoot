import type { Entry, Team } from "../types";
import { shuffle, uid } from "./util";

export const TEAM_COLORS: { name: string; hex: string }[] = [
  { name: "Preto", hex: "#111111" },
  { name: "Branco", hex: "#f5f5f5" },
  { name: "Verde", hex: "#16a34a" },
  { name: "Azul", hex: "#2563eb" },
  { name: "Vermelho", hex: "#dc2626" },
  { name: "Amarelo", hex: "#eab308" },
  { name: "Laranja", hex: "#ea580c" },
  { name: "Roxo", hex: "#7c3aed" },
];

export function emptyTeams(count: number): Team[] {
  return Array.from({ length: count }, (_, i) => {
    const c = TEAM_COLORS[i % TEAM_COLORS.length];
    return { id: uid(), name: `Time ${c.name}`, color: c.hex, playerIds: [] };
  });
}

export function suggestedTeamCount(entries: Entry[], perTeam = 5): number {
  const line = entries.filter((e) => !e.reserve && !e.gk).length;
  return Math.max(2, Math.min(8, Math.round(line / perTeam) || 2));
}

/**
 * Sorteio equilibrado:
 * - um goleiro por time (goleiros excedentes jogam na linha);
 * - linha distribuída para o time com menos jogadores;
 * - com `scores` (aproveitamento 0..1), usa distribuição gananciosa para igualar a força.
 */
export function drawTeams(
  entries: Entry[],
  teamCount: number,
  scores?: Record<string, number>,
  rnd: () => number = Math.random,
): Team[] {
  const teams = emptyTeams(teamCount);
  const active = entries.filter((e) => !e.reserve);
  const gks = shuffle(active.filter((e) => e.gk), rnd);
  const line = active.filter((e) => !e.gk);

  const lineCount = new Array(teamCount).fill(0);
  const strength = new Array(teamCount).fill(0);

  gks.slice(0, teamCount).forEach((g, i) => teams[i].playerIds.push(g.id));
  const pool = [...line, ...gks.slice(teamCount)];

  const ordered = scores
    ? pool
        .map((e) => ({ e, s: (scores[e.id] ?? 0.5) + (rnd() - 0.5) * 0.12 }))
        .sort((a, b) => b.s - a.s)
        .map((x) => x.e)
    : shuffle(pool, rnd);

  for (const e of ordered) {
    const order = shuffle(
      Array.from({ length: teamCount }, (_, i) => i),
      rnd,
    );
    let best = order[0];
    for (const i of order) {
      if (lineCount[i] < lineCount[best] || (lineCount[i] === lineCount[best] && strength[i] < strength[best])) best = i;
    }
    teams[best].playerIds.push(e.id);
    lineCount[best]++;
    strength[best] += scores ? (scores[e.id] ?? 0.5) : 0;
  }
  if (scores) improveBalance(teams, new Set(gks.slice(0, teamCount).map((g) => g.id)), scores);
  return teams;
}

/** Soma de força de cada time. */
export function teamStrengths(teams: Team[], scores: Record<string, number>): number[] {
  return teams.map((t) => t.playerIds.reduce((n, id) => n + (scores[id] ?? 0.5), 0));
}

/** Diferença entre o time mais forte e o mais fraco. */
export function strengthSpread(teams: Team[], scores: Record<string, number>): number {
  const s = teamStrengths(teams, scores);
  return Math.max(...s) - Math.min(...s);
}

/**
 * Busca local: troca pares de jogadores de linha entre times enquanto isso reduzir
 * a variância das forças. Mantém o tamanho dos times e os goleiros fixos.
 */
export function improveBalance(teams: Team[], fixed: Set<string>, scores: Record<string, number>, maxRounds = 50): void {
  const sc = (id: string) => scores[id] ?? 0.5;
  const sums = teamStrengths(teams, scores);
  const mean = sums.reduce((a, b) => a + b, 0) / sums.length;
  const dev = (x: number) => (x - mean) * (x - mean);
  for (let round = 0; round < maxRounds; round++) {
    let best: { i: number; j: number; p: number; q: number; gain: number } | null = null;
    for (let i = 0; i < teams.length; i++) {
      for (let j = i + 1; j < teams.length; j++) {
        const before = dev(sums[i]) + dev(sums[j]);
        const ti = teams[i].playerIds;
        const tj = teams[j].playerIds;
        for (let p = 0; p < ti.length; p++) {
          if (fixed.has(ti[p])) continue;
          for (let q = 0; q < tj.length; q++) {
            if (fixed.has(tj[q])) continue;
            const d = sc(tj[q]) - sc(ti[p]);
            const gain = before - (dev(sums[i] + d) + dev(sums[j] - d));
            if (gain > 1e-9 && (!best || gain > best.gain)) best = { i, j, p, q, gain };
          }
        }
      }
    }
    if (!best) return;
    const { i, j, p, q } = best;
    const a = teams[i].playerIds[p];
    const b = teams[j].playerIds[q];
    teams[i].playerIds[p] = b;
    teams[j].playerIds[q] = a;
    sums[i] += sc(b) - sc(a);
    sums[j] += sc(a) - sc(b);
  }
}

export type BalanceMode = "none" | "ranking" | "level" | "both";

/**
 * Força de cada jogador (0..1) para o sorteio: aproveitamento do ranking, nível 1–5
 * dado pelo organizador, ou a média dos dois. Quem não tem dado fica com 0.5.
 */
export function skillScores(
  entries: Entry[],
  mode: BalanceMode,
  ranking: Map<string, number>,
  ratings: Record<string, number>,
  keyOf: (name: string) => string,
): Record<string, number> | undefined {
  if (mode === "none") return undefined;
  const out: Record<string, number> = {};
  for (const e of entries) {
    const k = keyOf(e.name);
    const r = ranking.get(k);
    const l = ratings[k] ? (ratings[k] - 1) / 4 : undefined;
    const parts = mode === "ranking" ? [r] : mode === "level" ? [l] : [r, l];
    const known = parts.filter((x): x is number => x !== undefined);
    out[e.id] = known.length ? known.reduce((a, b) => a + b, 0) / known.length : 0.5;
  }
  return out;
}

/** Sequência de escolha do draft (índices dos times). */
export function draftOrder(teamCount: number, picks: number, first: number, snake: boolean): number[] {
  const base = Array.from({ length: teamCount }, (_, i) => (first + i) % teamCount);
  const seq: number[] = [];
  for (let round = 0; seq.length < picks; round++) {
    const r = snake && round % 2 === 1 ? [...base].reverse() : base;
    for (const t of r) {
      if (seq.length >= picks) break;
      seq.push(t);
    }
  }
  return seq;
}

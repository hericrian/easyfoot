import type { Game, GameSide, Match } from "../types";
import { nameKey } from "./util";

export type RankRow = {
  key: string;
  name: string;
  games: number;
  wins: number;
  draws: number;
  losses: number;
  goals: number;
  assists: number;
  /** Aproveitamento: pontos (V=3, E=1) / pontos possíveis. 0..1 */
  pct: number;
};

/** Apelidos: nameKey do nome que some → nome que fica ("joao" → "João Pedro"). */
export type AliasMap = Record<string, string>;

/** Chave e nome de exibição de um jogador, depois de aplicar os apelidos. */
export function resolvePlayer(name: string, aliases?: AliasMap): { key: string; name: string } {
  const k = nameKey(name);
  const target = aliases?.[k];
  return target ? { key: nameKey(target), name: target } : { key: k, name };
}

export function sideScore(s: GameSide): number {
  return s.players.reduce((n, p) => n + (p.goals || 0), 0) + (s.extra || 0);
}

export function gameScore(g: Game): [number, number] {
  return [sideScore(g.a), sideScore(g.b)];
}

export function computeRanking(matches: Match[], aliases?: AliasMap): RankRow[] {
  const rows = new Map<string, RankRow>();
  const row = (raw: string) => {
    const { key, name } = resolvePlayer(raw, aliases);
    let r = rows.get(key);
    if (!r) {
      r = { key, name, games: 0, wins: 0, draws: 0, losses: 0, goals: 0, assists: 0, pct: 0 };
      rows.set(key, r);
    }
    return r;
  };

  for (const m of matches) {
    for (const g of m.games) {
      const [sa, sb] = gameScore(g);
      const apply = (side: GameSide, mine: number, other: number) => {
        const seen = new Set<string>();
        for (const p of side.players) {
          if (!nameKey(p.name)) continue;
          const r = row(p.name);
          r.goals += p.goals || 0;
          r.assists += p.assists || 0;
          // Dois apelidos do mesmo jogador no mesmo time contam um jogo só
          if (seen.has(r.key)) continue;
          seen.add(r.key);
          r.games++;
          if (mine > other) r.wins++;
          else if (mine === other) r.draws++;
          else r.losses++;
        }
      };
      apply(g.a, sa, sb);
      apply(g.b, sb, sa);
    }
  }

  const list = [...rows.values()];
  for (const r of list) r.pct = r.games ? (r.wins * 3 + r.draws) / (r.games * 3) : 0;
  return list.sort(
    (a, b) => b.pct - a.pct || b.wins - a.wins || b.goals - a.goals || b.games - a.games || a.name.localeCompare(b.name),
  );
}

/** Força estimada (0..1) para equilibrar o sorteio, suavizada para quem tem poucos jogos. */
export function strengthByKey(matches: Match[], aliases?: AliasMap): Map<string, number> {
  const out = new Map<string, number>();
  for (const r of computeRanking(matches, aliases)) {
    out.set(r.key, (r.wins * 3 + r.draws + 1.5) / (r.games * 3 + 3));
  }
  return out;
}

// ---------- Temporadas ----------

/** "all", "30d", "y:2026" ou "m:2026-11". */
export type Period = string;

export function periodRange(p: Period, now = new Date()): { from: number; to: number } | null {
  if (p === "30d") return { from: now.getTime() - 30 * 86_400_000, to: Number.MAX_SAFE_INTEGER };
  const y = /^y:(\d{4})$/.exec(p);
  if (y) {
    const year = Number(y[1]);
    return { from: new Date(year, 0, 1).getTime(), to: new Date(year + 1, 0, 1).getTime() };
  }
  const m = /^m:(\d{4})-(\d{2})$/.exec(p);
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]) - 1;
    return { from: new Date(year, month, 1).getTime(), to: new Date(year, month + 1, 1).getTime() };
  }
  return null;
}

const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];

export function periodLabel(p: Period): string {
  if (p === "30d") return "Últimos 30 dias";
  const y = /^y:(\d{4})$/.exec(p);
  if (y) return `Temporada ${y[1]}`;
  const m = /^m:(\d{4})-(\d{2})$/.exec(p);
  if (m) return `${MONTHS[Number(m[2]) - 1].replace(/^./, (c) => c.toUpperCase())} de ${m[1]}`;
  return "Todo o período";
}

/** Opções de período: sempre, 30 dias, os anos e os últimos meses com jogos. */
export function periodOptions(times: number[], now = new Date()): Period[] {
  const years = new Set<number>();
  const months = new Set<string>();
  for (const t of times) {
    const d = new Date(t);
    years.add(d.getFullYear());
    months.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
  }
  years.add(now.getFullYear());
  months.add(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`);
  return [
    "all",
    "30d",
    ...[...years].sort((a, b) => b - a).map((y) => `y:${y}`),
    ...[...months]
      .sort()
      .reverse()
      .slice(0, 12)
      .map((m) => `m:${m}`),
  ];
}

export function filterByPeriod(matches: Match[], p: Period): Match[] {
  const r = periodRange(p);
  if (!r) return matches;
  return matches
    .map((m) => ({ ...m, games: m.games.filter((g) => g.createdAt >= r.from && g.createdAt < r.to) }))
    .filter((m) => m.games.length > 0);
}

// ---------- Destaques e perfil ----------

export type Highlights = { scorer?: RankRow; assister?: RankRow; best?: RankRow; iron?: RankRow };

export function highlights(rows: RankRow[]): Highlights {
  if (!rows.length) return {};
  const maxGames = Math.max(...rows.map((r) => r.games));
  const minGames = Math.max(1, Math.min(3, maxGames), Math.ceil(maxGames * 0.3));
  const top = (list: RankRow[], f: (r: RankRow) => number) => list.reduce<RankRow | undefined>((best, r) => (f(r) > 0 && (!best || f(r) > f(best)) ? r : best), undefined);
  return {
    scorer: top(rows, (r) => r.goals),
    assister: top(rows, (r) => r.assists),
    best: top(
      rows.filter((r) => r.games >= minGames),
      (r) => r.pct + r.games / 1e6,
    ),
    iron: top(rows, (r) => r.games),
  };
}

export type PlayerGame = {
  id: string;
  at: number;
  team: { name: string; color: string; score: number };
  rival: { name: string; color: string; score: number };
  result: "V" | "E" | "D";
  goals: number;
  assists: number;
  teammates: string[];
};

/** Histórico de um jogador (mais recente primeiro). */
export function playerGames(matches: Match[], key: string, aliases?: AliasMap): PlayerGame[] {
  const out: PlayerGame[] = [];
  for (const m of matches) {
    for (const g of m.games) {
      const [sa, sb] = gameScore(g);
      for (const [mine, other, ms, os] of [
        [g.a, g.b, sa, sb],
        [g.b, g.a, sb, sa],
      ] as const) {
        const me = mine.players.filter((p) => resolvePlayer(p.name, aliases).key === key);
        if (!me.length) continue;
        out.push({
          id: g.id,
          at: g.createdAt,
          team: { name: mine.name, color: mine.color, score: ms },
          rival: { name: other.name, color: other.color, score: os },
          result: ms > os ? "V" : ms === os ? "E" : "D",
          goals: me.reduce((n, p) => n + (p.goals || 0), 0),
          assists: me.reduce((n, p) => n + (p.assists || 0), 0),
          teammates: mine.players.map((p) => resolvePlayer(p.name, aliases)).filter((p) => p.key !== key).map((p) => p.name),
        });
      }
    }
  }
  return out.sort((a, b) => b.at - a.at);
}

/** Parceiro com quem o jogador mais venceu (mínimo 2 jogos juntos). */
export function bestPartner(history: PlayerGame[]): { name: string; games: number; wins: number } | null {
  const map = new Map<string, { name: string; games: number; wins: number }>();
  for (const h of history) {
    for (const t of h.teammates) {
      const k = nameKey(t);
      const r = map.get(k) ?? { name: t, games: 0, wins: 0 };
      r.games++;
      if (h.result === "V") r.wins++;
      map.set(k, r);
    }
  }
  const list = [...map.values()].filter((r) => r.games >= 2 && r.wins > 0);
  list.sort((a, b) => b.wins / b.games - a.wins / a.games || b.wins - a.wins);
  return list[0] ?? null;
}

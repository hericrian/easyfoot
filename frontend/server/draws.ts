// Sorteio ao vivo: calcula o resultado na hora marcada (uma vez só) e devolve para todos.
import type { D1 } from "./env";
import type { DrawResult, PublicDraw, PublicMatch } from "../src/lib/publicTypes";
import { computeDraw, drawListFrom } from "../src/lib/liveDraw";

type DrawRow = { reveal_at: number; team_count: number; scores: string; seed: string; result: string | null };

export async function publicDraw(db: D1, matchId: string, match: PublicMatch, maxPlayers: number, now = Date.now()): Promise<PublicDraw | null> {
  const row = await db.prepare("SELECT reveal_at, team_count, scores, seed, result FROM public_draws WHERE match_id = ?").bind(matchId).first<DrawRow>();
  if (!row) return null;
  // Antes da hora ninguém vê o resultado (nem o organizador)
  if (now < row.reveal_at) return { revealAt: row.reveal_at, teamCount: row.team_count, result: null };
  if (row.result) return { revealAt: row.reveal_at, teamCount: row.team_count, result: JSON.parse(row.result) as DrawResult };

  const rsvps = await db.prepare("SELECT name, gk, created_at FROM rsvps WHERE match_id = ? ORDER BY created_at").bind(matchId).all<{
    name: string;
    gk: number;
    created_at: number;
  }>();
  const list = drawListFrom(match, rsvps.results.map((r) => ({ name: r.name, gk: !!r.gk, createdAt: r.created_at })), maxPlayers);
  let scores: Record<string, number> | null = null;
  try {
    scores = JSON.parse(row.scores) as Record<string, number>;
  } catch {
    scores = null;
  }
  const result = computeDraw(list, row.team_count, scores, row.seed);
  // Só grava se ninguém gravou antes (duas pessoas abrindo ao mesmo tempo)
  await db.prepare("UPDATE public_draws SET result = ? WHERE match_id = ? AND result IS NULL").bind(JSON.stringify(result), matchId).run();
  const saved = await db.prepare("SELECT result FROM public_draws WHERE match_id = ?").bind(matchId).first<{ result: string | null }>();
  return { revealAt: row.reveal_at, teamCount: row.team_count, result: saved?.result ? (JSON.parse(saved.result) as DrawResult) : result };
}

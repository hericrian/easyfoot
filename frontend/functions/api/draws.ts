/**
 * Sorteio ao vivo pelo link público da partida.
 *   POST   /api/draws { matchId, revealAt, teamCount, scores? } → agenda (ou "agora" = daqui a segundos)
 *   DELETE /api/draws?matchId=<id>                             → cancela o agendado
 * Só a conta dona do link. O resultado é calculado pelo servidor na hora (GET /api/matches),
 * com a lista daquele momento, e aparece para todos ao mesmo tempo com a animação do dado.
 */
import { json, originAllowed, type Ctx } from "../../server/env";
import { userFromRequest } from "../../server/firebaseToken";
import { int, randomId, readJson, str } from "../../server/util";

const MAX_AHEAD = 30 * 86_400_000;

async function ownerOf(env: Ctx["env"], matchId: string): Promise<string | null> {
  const row = await env.DB.prepare("SELECT uid FROM public_matches WHERE id = ?").bind(matchId).first<{ uid: string }>();
  return row?.uid ?? null;
}

export async function onRequestPost({ request, env }: Ctx): Promise<Response> {
  if (!originAllowed(request)) return json({ error: "Origem não permitida." }, 403);
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Entre com sua conta Google." }, 401);
  const body = await readJson<Record<string, unknown>>(request, 20_000);
  if (!body) return json({ error: "Formato inválido." }, 400);
  const matchId = str(body.matchId, 80);
  const owner = await ownerOf(env, matchId);
  if (!owner) return json({ error: "Ative o link da partida antes de sortear ao vivo." }, 404);
  if (owner !== user.uid) return json({ error: "Esta partida pertence a outra conta." }, 403);

  const now = Date.now();
  const revealAt = Math.floor(Number(body.revealAt));
  if (!Number.isFinite(revealAt) || revealAt < now - 5_000 || revealAt > now + MAX_AHEAD) return json({ error: "Horário do sorteio inválido." }, 400);
  const teamCount = Math.max(2, int(body.teamCount, 8));
  const scores: Record<string, number> = {};
  if (body.scores && typeof body.scores === "object") {
    for (const [k, v] of Object.entries(body.scores as Record<string, unknown>).slice(0, 300)) {
      const n = Number(v);
      if (Number.isFinite(n)) scores[str(k, 40)] = Math.max(0, Math.min(1, n));
    }
  }
  await env.DB.prepare(
    "INSERT INTO public_draws (match_id, uid, reveal_at, team_count, scores, seed, result, created_at) VALUES (?, ?, ?, ?, ?, ?, NULL, ?) " +
      "ON CONFLICT(match_id) DO UPDATE SET reveal_at = excluded.reveal_at, team_count = excluded.team_count, scores = excluded.scores, " +
      "seed = excluded.seed, result = NULL, created_at = excluded.created_at",
  )
    .bind(matchId, user.uid, Math.max(revealAt, now), teamCount, JSON.stringify(scores), randomId(), now)
    .run();
  return json({ ok: true, revealAt: Math.max(revealAt, now), serverNow: now });
}

export async function onRequestDelete({ request, env }: Ctx): Promise<Response> {
  if (!originAllowed(request)) return json({ error: "Origem não permitida." }, 403);
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Entre com sua conta Google." }, 401);
  const matchId = str(new URL(request.url).searchParams.get("matchId"), 80);
  if ((await ownerOf(env, matchId)) !== user.uid) return json({ error: "Sem permissão." }, 403);
  await env.DB.prepare("DELETE FROM public_draws WHERE match_id = ?").bind(matchId).run();
  return json({ ok: true });
}

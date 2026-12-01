/**
 * Confirmação de presença pelo link público da partida (sem login).
 *   POST   /api/rsvp { matchId, name, gk, website }  → { id, token }  (website = isca para robôs)
 *   DELETE /api/rsvp?id=<id>&token=<token>          → cancela a própria confirmação
 *   DELETE /api/rsvp?id=<id>  (com login do organizador) → remove alguém da lista
 * Limites: lista aberta pelo organizador, até 100 nomes por partida, 4 por aparelho/rede, sem nomes repetidos.
 */
import { json, originAllowed, type Ctx } from "../../server/env";
import { userFromRequest } from "../../server/firebaseToken";
import { randomId, readJson, sha256, str } from "../../server/util";
import { nameKey } from "../../src/lib/util";

const MAX_PER_MATCH = 100;
const MAX_PER_IP = 4;

export async function onRequestPost({ request, env }: Ctx): Promise<Response> {
  if (!originAllowed(request)) return json({ error: "Origem não permitida." }, 403);
  const body = await readJson<Record<string, unknown>>(request, 2_000);
  if (!body) return json({ error: "Formato inválido." }, 400);
  if (str(body.website, 100)) return json({ ok: true, id: "x", token: "x" }); // robô: finge que deu certo

  const matchId = str(body.matchId, 80);
  const name = str(body.name, 40).replace(/\s+/g, " ");
  const key = nameKey(name);
  if (!matchId || key.replace(/ /g, "").length < 2) return json({ error: "Digite seu nome." }, 400);
  if (/https?:|www\.|@/.test(name)) return json({ error: "Nome inválido." }, 400);

  const match = await env.DB.prepare("SELECT rsvp_open FROM public_matches WHERE id = ?").bind(matchId).first<{ rsvp_open: number }>();
  if (!match) return json({ error: "Partida não encontrada." }, 404);
  if (!match.rsvp_open) return json({ error: "A lista desta partida está fechada." }, 403);

  const ip = request.headers.get("cf-connecting-ip") || "local";
  const ipHash = await sha256(`${env.REVIEWS_SALT || "easyfoot"}:${ip}`);
  const counts = await env.DB.prepare(
    "SELECT COUNT(*) AS total, SUM(CASE WHEN ip_hash = ? THEN 1 ELSE 0 END) AS mine, SUM(CASE WHEN name_key = ? THEN 1 ELSE 0 END) AS same FROM rsvps WHERE match_id = ?",
  )
    .bind(ipHash, key, matchId)
    .first<{ total: number; mine: number | null; same: number | null }>();
  if ((counts?.same ?? 0) > 0) return json({ error: `${name} já está na lista.` }, 409);
  if ((counts?.total ?? 0) >= MAX_PER_MATCH) return json({ error: "A lista está cheia." }, 409);
  if ((counts?.mine ?? 0) >= MAX_PER_IP) return json({ error: "Muitas confirmações deste aparelho. Peça ao organizador para incluir." }, 429);

  const id = randomId();
  const token = randomId();
  await env.DB.prepare("INSERT INTO rsvps (id, match_id, name, name_key, gk, token_hash, ip_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id, matchId, name, key, body.gk ? 1 : 0, await sha256(token), ipHash, Date.now())
    .run();
  return json({ ok: true, id, token });
}

export async function onRequestDelete({ request, env }: Ctx): Promise<Response> {
  if (!originAllowed(request)) return json({ error: "Origem não permitida." }, 403);
  const url = new URL(request.url);
  const id = str(url.searchParams.get("id"), 80);
  const token = str(url.searchParams.get("token"), 80);
  if (!id) return json({ error: "Confirmação inválida." }, 400);
  const row = await env.DB.prepare("SELECT r.token_hash, p.uid FROM rsvps r JOIN public_matches p ON p.id = r.match_id WHERE r.id = ?").bind(id).first<{
    token_hash: string;
    uid: string;
  }>();
  if (!row) return json({ ok: true });
  let allowed = !!token && (await sha256(token)) === row.token_hash;
  if (!allowed) {
    const user = await userFromRequest(request);
    allowed = !!user && user.uid === row.uid;
  }
  if (!allowed) return json({ error: "Sem permissão para remover." }, 403);
  await env.DB.prepare("DELETE FROM rsvps WHERE id = ?").bind(id).run();
  return json({ ok: true });
}

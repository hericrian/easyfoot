/**
 * Partidas da conta, sincronizadas entre aparelhos (o último a alterar vence).
 *   GET  /api/sync?since=<ms>  → { items: [{ id, data, updatedAt, deleted }], serverNow }
 *   POST /api/sync { items: [{ id, data, updatedAt, deleted }] } → grava o que for mais novo que o salvo
 */
import { json, originAllowed, type Ctx } from "../../server/env";
import { userFromRequest } from "../../server/firebaseToken";
import { readJson, str } from "../../server/util";

const MAX_ITEMS = 100;
const MAX_ITEM_BYTES = 200_000;
const MAX_PER_ACCOUNT = 2000;

export async function onRequestGet({ request, env }: Ctx): Promise<Response> {
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Entre com sua conta Google." }, 401);
  const since = Number(new URL(request.url).searchParams.get("since")) || 0;
  const rows = await env.DB.prepare("SELECT id, data, updated_at, deleted FROM user_matches WHERE uid = ? AND updated_at > ? ORDER BY updated_at")
    .bind(user.uid, since)
    .all<{ id: string; data: string; updated_at: number; deleted: number }>();
  return json(
    {
      items: rows.results.map((r) => ({ id: r.id, data: r.deleted ? null : JSON.parse(r.data), updatedAt: r.updated_at, deleted: !!r.deleted })),
      serverNow: Date.now(),
    },
    200,
    { "cache-control": "private, no-store" },
  );
}

export async function onRequestPost({ request, env }: Ctx): Promise<Response> {
  if (!originAllowed(request)) return json({ error: "Origem não permitida." }, 403);
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Entre com sua conta Google." }, 401);
  const body = await readJson<{ items?: unknown }>(request, 4_000_000);
  if (!body) return json({ error: "Formato inválido ou envio muito grande." }, 400);

  const count = await env.DB.prepare("SELECT COUNT(*) AS n FROM user_matches WHERE uid = ?").bind(user.uid).first<{ n: number }>();
  let room = MAX_PER_ACCOUNT - (count?.n ?? 0);

  const now = Date.now();
  const stmts = [];
  const rejected: string[] = [];
  for (const it of (Array.isArray(body.items) ? body.items : []).slice(0, MAX_ITEMS) as Record<string, unknown>[]) {
    const id = str(it.id, 80);
    // Relógio do aparelho pode estar adiantado: nunca grava data no futuro.
    const updatedAt = Math.min(Number(it.updatedAt) || 0, now);
    if (!id || !updatedAt) continue;
    const deleted = !!it.deleted;
    const data = deleted ? "null" : JSON.stringify(it.data ?? null);
    if (data.length > MAX_ITEM_BYTES || (!deleted && (!it.data || typeof it.data !== "object"))) {
      rejected.push(id);
      continue;
    }
    if (room-- <= 0) {
      rejected.push(id);
      continue;
    }
    stmts.push(
      env.DB.prepare(
        "INSERT INTO user_matches (uid, id, data, updated_at, deleted) VALUES (?, ?, ?, ?, ?) " +
          "ON CONFLICT(uid, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, deleted = excluded.deleted " +
          "WHERE excluded.updated_at > user_matches.updated_at",
      ).bind(user.uid, id, data, updatedAt, deleted ? 1 : 0),
    );
  }
  if (stmts.length) await env.DB.batch(stmts);
  return json({ ok: true, saved: stmts.length, rejected });
}

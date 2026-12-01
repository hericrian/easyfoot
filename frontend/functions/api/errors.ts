/**
 * POST /api/errors { kind, message, stack, route, version } — relato de erro do app.
 * Sem login e sem dados pessoais. Até 20 relatos por hora por rede (IP só como hash).
 * Ver no painel D1: SELECT * FROM client_errors ORDER BY id DESC LIMIT 50;
 */
import { json, originAllowed, type Ctx } from "../../server/env";
import { ipKey, rateLimit, readJson, str } from "../../server/util";

const KEEP_DAYS = 30;

export async function onRequestPost({ request, env }: Ctx): Promise<Response> {
  if (!originAllowed(request)) return json({ error: "Origem não permitida." }, 403);
  const body = await readJson<Record<string, unknown>>(request, 8_000);
  if (!body) return json({ error: "Formato inválido." }, 400);
  if (!(await rateLimit(env.DB, `err:${await ipKey(request, env.REVIEWS_SALT)}`, 20, 3_600_000))) return json({ ok: true });
  const now = Date.now();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO client_errors (kind, message, stack, route, version, user_agent, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    ).bind(
      str(body.kind, 20) || "error",
      str(body.message, 500) || "erro",
      String(body.stack ?? "").slice(0, 2000),
      str(body.route, 80),
      str(body.version, 80),
      str(request.headers.get("user-agent"), 200),
      now,
    ),
    env.DB.prepare("DELETE FROM client_errors WHERE created_at < ?").bind(now - KEEP_DAYS * 86_400_000),
  ]);
  return json({ ok: true });
}

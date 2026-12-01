/**
 * Apelidos de jogador no ranking de um grupo ("Joao" e "João P." viram o mesmo jogador).
 *   POST   /api/aliases { grp, alias, target }  → membro do grupo junta `alias` em `target`
 *   DELETE /api/aliases?grp=<chave>&alias=<nome> → desfaz
 * A leitura vem junto com os jogos em GET /api/games.
 */
import { json, originAllowed, type Ctx } from "../../server/env";
import { userFromRequest } from "../../server/firebaseToken";
import { readJson, roleIn, str } from "../../server/util";
import { nameKey } from "../../src/lib/util";

export async function onRequestPost({ request, env }: Ctx): Promise<Response> {
  if (!originAllowed(request)) return json({ error: "Origem não permitida." }, 403);
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Entre com sua conta Google." }, 401);
  const body = await readJson<Record<string, unknown>>(request, 4_000);
  if (!body) return json({ error: "Formato inválido." }, 400);
  const grp = str(body.grp, 160);
  const alias = nameKey(str(body.alias, 40));
  const targetName = str(body.target, 40);
  const target = nameKey(targetName);
  if (!grp || !alias || !target || alias === target) return json({ error: "Escolha dois nomes diferentes." }, 400);
  if (!(await roleIn(env.DB, grp, user.uid))) return json({ error: "Só quem é do grupo pode juntar jogadores." }, 403);

  // Evita cadeias (A→B, B→C): quem apontava para `alias` passa a apontar para `target`.
  await env.DB.batch([
    env.DB.prepare("DELETE FROM player_aliases WHERE grp = ? AND alias = ?").bind(grp, target),
    env.DB.prepare("UPDATE player_aliases SET target = ?, target_name = ? WHERE grp = ? AND target = ?").bind(target, targetName, grp, alias),
    env.DB.prepare(
      "INSERT INTO player_aliases (grp, alias, target, target_name, uid, created_at) VALUES (?, ?, ?, ?, ?, ?) " +
        "ON CONFLICT(grp, alias) DO UPDATE SET target = excluded.target, target_name = excluded.target_name, uid = excluded.uid, created_at = excluded.created_at",
    ).bind(grp, alias, target, targetName, user.uid, Date.now()),
  ]);
  return json({ ok: true });
}

export async function onRequestDelete({ request, env }: Ctx): Promise<Response> {
  if (!originAllowed(request)) return json({ error: "Origem não permitida." }, 403);
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Entre com sua conta Google." }, 401);
  const url = new URL(request.url);
  const grp = str(url.searchParams.get("grp"), 160);
  const alias = nameKey(str(url.searchParams.get("alias"), 40));
  if (!grp || !alias) return json({ error: "Apelido inválido." }, 400);
  if (!(await roleIn(env.DB, grp, user.uid))) return json({ error: "Só quem é do grupo pode separar jogadores." }, 403);
  await env.DB.prepare("DELETE FROM player_aliases WHERE grp = ? AND alias = ?").bind(grp, alias).run();
  return json({ ok: true });
}

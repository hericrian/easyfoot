/**
 * Grupos do ranking (horário fixo + local). Protege o ranking: só membros publicam jogos.
 *   GET  /api/groups?grp=<chave>  → { exists, label, role, code?, members? } (code e membros só para quem é do grupo)
 *   GET  /api/groups              → { groups: [...] } grupos da conta logada, com código
 *   POST /api/groups { action: "join", code }            → entra no grupo do código
 *   POST /api/groups { action: "leave", grp }            → sai do grupo (o dono não sai)
 *   POST /api/groups { action: "rotate", grp }           → dono gera um código novo
 *   POST /api/groups { action: "kick", grp, uid }        → dono remove um membro
 */
import { json, originAllowed, type Ctx } from "../../server/env";
import { userFromRequest } from "../../server/firebaseToken";
import { ipKey, randomCode, rateLimit, readJson, roleIn, str } from "../../server/util";

type GroupRow = { grp: string; label: string; owner_uid: string; code: string };

export async function onRequestGet({ request, env }: Ctx): Promise<Response> {
  const user = await userFromRequest(request);
  const grp = str(new URL(request.url).searchParams.get("grp"), 160);
  const headers = { "cache-control": "private, no-store" };

  if (!grp) {
    if (!user) return json({ groups: [] }, 200, headers);
    const rows = await env.DB.prepare(
      "SELECT g.grp, g.label, g.owner_uid, g.code FROM groups g JOIN group_members m ON m.grp = g.grp WHERE m.uid = ? " +
        "UNION SELECT grp, label, owner_uid, code FROM groups WHERE owner_uid = ?",
    )
      .bind(user.uid, user.uid)
      .all<GroupRow>();
    return json(
      { groups: rows.results.map((g) => ({ grp: g.grp, label: g.label, role: g.owner_uid === user.uid ? "owner" : "member", code: g.code })) },
      200,
      headers,
    );
  }

  const g = await env.DB.prepare("SELECT grp, label, owner_uid, code FROM groups WHERE grp = ?").bind(grp).first<GroupRow>();
  if (!g) return json({ exists: false, role: null }, 200, headers);
  const role = user ? await roleIn(env.DB, grp, user.uid) : null;
  if (!role) return json({ exists: true, label: g.label, role: null }, 200, headers);
  const members = await env.DB.prepare("SELECT uid, name, joined_at FROM group_members WHERE grp = ? ORDER BY joined_at").bind(grp).all<{
    uid: string;
    name: string;
    joined_at: number;
  }>();
  return json(
    {
      exists: true,
      label: g.label,
      role,
      code: g.code,
      members: members.results.map((m) => ({ uid: m.uid, name: m.name || "Membro", owner: m.uid === g.owner_uid, me: m.uid === user!.uid })),
    },
    200,
    headers,
  );
}

export async function onRequestPost({ request, env }: Ctx): Promise<Response> {
  if (!originAllowed(request)) return json({ error: "Origem não permitida." }, 403);
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Entre com sua conta Google." }, 401);
  const body = await readJson<Record<string, unknown>>(request, 4_000);
  if (!body) return json({ error: "Formato inválido." }, 400);
  const action = str(body.action, 20);
  const now = Date.now();

  if (action === "join") {
    const code = str(body.code, 12).toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (code.length < 4) return json({ error: "Código inválido." }, 400);
    // Contra tentativa e erro: até 10 tentativas por hora por conta e 30 por rede
    const okUser = await rateLimit(env.DB, `join:u:${user.uid}`, 10, 3_600_000);
    const okIp = okUser && (await rateLimit(env.DB, `join:ip:${await ipKey(request, env.REVIEWS_SALT)}`, 30, 3_600_000));
    if (!okUser || !okIp) return json({ error: "Muitas tentativas. Tente de novo daqui a uma hora." }, 429);
    const g = await env.DB.prepare("SELECT grp, label FROM groups WHERE code = ?").bind(code).first<{ grp: string; label: string }>();
    if (!g) return json({ error: "Código não encontrado. Confira com o organizador." }, 404);
    await env.DB.prepare("INSERT INTO group_members (grp, uid, name, joined_at) VALUES (?, ?, ?, ?) ON CONFLICT(grp, uid) DO UPDATE SET name = excluded.name")
      .bind(g.grp, user.uid, user.name, now)
      .run();
    return json({ ok: true, grp: g.grp, label: g.label });
  }

  const grp = str(body.grp, 160);
  if (!grp) return json({ error: "Grupo inválido." }, 400);
  const role = await roleIn(env.DB, grp, user.uid);

  if (action === "leave") {
    if (role === "owner") return json({ error: "O organizador não pode sair do próprio grupo." }, 400);
    await env.DB.prepare("DELETE FROM group_members WHERE grp = ? AND uid = ?").bind(grp, user.uid).run();
    return json({ ok: true });
  }

  if (role !== "owner") return json({ error: "Só o organizador do grupo pode fazer isso." }, 403);

  if (action === "rotate") {
    const code = randomCode();
    await env.DB.prepare("UPDATE groups SET code = ? WHERE grp = ?").bind(code, grp).run();
    return json({ ok: true, code });
  }
  if (action === "kick") {
    const uid = str(body.uid, 128);
    if (!uid || uid === user.uid) return json({ error: "Membro inválido." }, 400);
    await env.DB.prepare("DELETE FROM group_members WHERE grp = ? AND uid = ?").bind(grp, uid).run();
    return json({ ok: true });
  }
  return json({ error: "Ação inválida." }, 400);
}

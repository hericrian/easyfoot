/**
 * Ranking compartilhado.
 *   GET    /api/games?grp=<chave>&from=<ms>&to=<ms>
 *          → { groups, games, aliases } (sem grp = todos os grupos: ranking geral)
 *   POST   /api/games  → { games: [...] } publica/atualiza jogos (exige login Google)
 *          O primeiro a publicar num horário vira dono do grupo; os demais precisam
 *          entrar com o código do grupo (/api/groups). Jogos de quem não é membro voltam em `denied`.
 *   DELETE /api/games?id=<id>  → remove um jogo publicado pela própria conta (ou pelo dono do grupo)
 */
import { json, originAllowed, type Ctx } from "../../server/env";
import { userFromRequest } from "../../server/firebaseToken";
import { color, int, randomCode, readJson, str } from "../../server/util";

const MAX_GAMES_READ = 3000;
const MAX_PER_POST = 200;

type SideIn = { teamId?: unknown; name?: unknown; color?: unknown; extra?: unknown; players?: unknown };

function cleanSide(s: SideIn) {
  const players = (Array.isArray(s?.players) ? s.players : []).slice(0, 40).map((p: Record<string, unknown>) => ({
    id: str(p.id, 60),
    name: str(p.name, 40),
    goals: int(p.goals, 50),
    assists: int(p.assists, 50),
  }));
  return {
    teamId: str(s?.teamId, 60),
    name: str(s?.name, 30) || "Time",
    color: color(s?.color),
    extra: int(s?.extra, 50),
    players: players.filter((p) => p.name),
  };
}

function period(v: string | null, fallback: number): number {
  const n = Number(v);
  return v && Number.isFinite(n) ? n : fallback;
}

export async function onRequestGet({ request, env }: Ctx): Promise<Response> {
  const url = new URL(request.url);
  const grp = url.searchParams.get("grp");
  const from = period(url.searchParams.get("from"), 0);
  const to = period(url.searchParams.get("to"), Number.MAX_SAFE_INTEGER);

  const [groups, games, aliases] = await Promise.all([
    env.DB.prepare("SELECT grp AS key, MAX(grp_label) AS label, COUNT(*) AS count FROM games GROUP BY grp ORDER BY grp").all<{
      key: string;
      label: string;
      count: number;
    }>(),
    (grp
      ? env.DB.prepare("SELECT id, grp, played_at, data FROM games WHERE grp = ? AND played_at >= ? AND played_at < ? ORDER BY played_at DESC LIMIT ?").bind(
          grp,
          from,
          to,
          MAX_GAMES_READ,
        )
      : env.DB.prepare("SELECT id, grp, played_at, data FROM games WHERE played_at >= ? AND played_at < ? ORDER BY played_at DESC LIMIT ?").bind(from, to, MAX_GAMES_READ)
    ).all<{ id: string; grp: string; played_at: number; data: string }>(),
    (grp
      ? env.DB.prepare("SELECT grp, alias, target, target_name FROM player_aliases WHERE grp = ?").bind(grp)
      : env.DB.prepare("SELECT grp, alias, target, target_name FROM player_aliases")
    ).all<{ grp: string; alias: string; target: string; target_name: string }>(),
  ]);
  return json(
    {
      groups: groups.results,
      games: games.results.map((g) => ({ id: g.id, grp: g.grp, playedAt: g.played_at, ...JSON.parse(g.data) })),
      aliases: aliases.results.map((a) => ({ grp: a.grp, alias: a.alias, target: a.target, targetName: a.target_name })),
      truncated: games.results.length >= MAX_GAMES_READ,
    },
    200,
    { "cache-control": "public, max-age=10" },
  );
}

export async function onRequestPost({ request, env }: Ctx): Promise<Response> {
  if (!originAllowed(request)) return json({ error: "Origem não permitida." }, 403);
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Entre com sua conta Google." }, 401);
  const body = await readJson<{ games?: unknown }>(request, 500_000);
  if (!body) return json({ error: "Formato inválido ou envio muito grande." }, 400);

  const now = Date.now();
  const list = (Array.isArray(body.games) ? body.games : []).slice(0, MAX_PER_POST) as Record<string, unknown>[];
  const valid = list
    .map((g) => ({
      id: str(g.id, 80),
      grp: str(g.grp, 160),
      label: str(g.grpLabel, 120),
      playedAt: Number(g.playedAt),
      a: g.a as SideIn,
      b: g.b as SideIn,
    }))
    .filter((g) => g.id && g.grp && g.label && Number.isFinite(g.playedAt));

  // Permissão por grupo: cria o grupo se ainda não existe; senão exige ser membro.
  const allowed = new Set<string>();
  const denied = new Set<string>();
  const created: { grp: string; code: string }[] = [];
  for (const grp of new Set(valid.map((g) => g.grp))) {
    const row = await env.DB.prepare(
      "SELECT g.owner_uid AS owner, m.uid AS member FROM groups g LEFT JOIN group_members m ON m.grp = g.grp AND m.uid = ? WHERE g.grp = ?",
    )
      .bind(user.uid, grp)
      .first<{ owner: string; member: string | null }>();
    if (!row) {
      const code = randomCode();
      const label = valid.find((g) => g.grp === grp)!.label;
      await env.DB.batch([
        env.DB.prepare("INSERT OR IGNORE INTO groups (grp, label, owner_uid, code, created_at) VALUES (?, ?, ?, ?, ?)").bind(grp, label, user.uid, code, now),
        env.DB.prepare("INSERT OR IGNORE INTO group_members (grp, uid, name, joined_at) VALUES (?, ?, ?, ?)").bind(grp, user.uid, user.name, now),
      ]);
      // Outra pessoa pode ter criado ao mesmo tempo: confere quem ficou como dono.
      const owner = await env.DB.prepare("SELECT owner_uid AS owner FROM groups WHERE grp = ?").bind(grp).first<{ owner: string }>();
      if (owner?.owner === user.uid) {
        allowed.add(grp);
        created.push({ grp, code });
      } else denied.add(grp);
    } else if (row.owner === user.uid || row.member) allowed.add(grp);
    else denied.add(grp);
  }

  const stmts = [];
  for (const g of valid) {
    if (!allowed.has(g.grp)) continue;
    const data = JSON.stringify({ a: cleanSide(g.a), b: cleanSide(g.b) });
    // Só quem publicou pode atualizar o próprio jogo
    stmts.push(
      env.DB.prepare(
        "INSERT INTO games (id, uid, grp, grp_label, played_at, data, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) " +
          "ON CONFLICT(id) DO UPDATE SET grp = excluded.grp, grp_label = excluded.grp_label, played_at = excluded.played_at, " +
          "data = excluded.data, updated_at = excluded.updated_at WHERE games.uid = excluded.uid",
      ).bind(g.id, user.uid, g.grp, g.label, g.playedAt, data, now),
    );
  }
  if (stmts.length) await env.DB.batch(stmts);
  return json({ ok: true, saved: stmts.length, denied: [...denied], created });
}

export async function onRequestDelete({ request, env }: Ctx): Promise<Response> {
  if (!originAllowed(request)) return json({ error: "Origem não permitida." }, 403);
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Entre com sua conta Google." }, 401);
  const id = str(new URL(request.url).searchParams.get("id"), 80);
  if (!id) return json({ error: "Jogo inválido." }, 400);
  // Quem publicou apaga o próprio jogo; o dono do grupo pode remover qualquer jogo do grupo.
  await env.DB.prepare("DELETE FROM games WHERE id = ? AND (uid = ? OR grp IN (SELECT grp FROM groups WHERE owner_uid = ?))")
    .bind(id, user.uid, user.uid)
    .run();
  return json({ ok: true });
}

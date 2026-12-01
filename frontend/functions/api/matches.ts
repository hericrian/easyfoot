/**
 * Link público da partida: times, placar ao vivo, resultados e lista de confirmados.
 *   GET    /api/matches?id=<id>  → { match, rsvps, rsvpOpen, maxPlayers, updatedAt, serverNow } (público)
 *   POST   /api/matches { id, match, rsvpOpen, maxPlayers }  → publica/atualiza (só a conta que criou)
 *   DELETE /api/matches?id=<id>  → tira o link do ar (apaga também as confirmações)
 */
import { json, originAllowed, type Ctx } from "../../server/env";
import { userFromRequest } from "../../server/firebaseToken";
import { color, int, readJson, str } from "../../server/util";
import type { PublicMatch, PublicSide, Rsvp } from "../../src/lib/publicTypes";
import { publicDraw } from "../../server/draws";

const ID = /^[A-Za-z0-9-]{8,80}$/;

const arr = (v: unknown, max: number): Record<string, unknown>[] => (Array.isArray(v) ? v.slice(0, max) : []) as Record<string, unknown>[];

function side(s: unknown): PublicSide {
  const x = (s ?? {}) as Record<string, unknown>;
  return {
    name: str(x.name, 30) || "Time",
    color: color(x.color),
    score: int(x.score, 99),
    scorers: arr(x.scorers, 40)
      .map((p) => ({ name: str(p.name, 40), goals: int(p.goals, 50), assists: int(p.assists, 50) }))
      .filter((p) => p.name),
  };
}

function cleanPublicMatch(m: unknown): PublicMatch {
  const x = (m ?? {}) as Record<string, unknown>;
  const live = x.live as Record<string, unknown> | null | undefined;
  return {
    title: str(x.title, 60) || "Pelada",
    location: str(x.location, 80),
    address: str(x.address, 160),
    date: /^\d{4}-\d{2}-\d{2}$/.test(String(x.date)) ? String(x.date) : "",
    time: /^\d{2}:\d{2}$/.test(String(x.time)) ? String(x.time) : "",
    endTime: /^\d{2}:\d{2}$/.test(String(x.endTime)) ? String(x.endTime) : "",
    entries: arr(x.entries, 80)
      .map((e) => ({ name: str(e.name, 40), gk: !!e.gk, reserve: !!e.reserve }))
      .filter((e) => e.name),
    teams: arr(x.teams, 8).map((t) => ({
      name: str(t.name, 30) || "Time",
      color: color(t.color),
      players: arr(t.players, 40)
        .map((p) => ({ name: str(p.name, 40), gk: !!p.gk }))
        .filter((p) => p.name),
    })),
    games: arr(x.games, 60).map((g) => ({ at: Number(g.at) || 0, durationMs: int(g.durationMs, 86_400_000), a: side(g.a), b: side(g.b) })),
    live: live
      ? {
          a: side(live.a),
          b: side(live.b),
          elapsedMs: int(live.elapsedMs, 86_400_000),
          running: !!live.running,
          durationSec: int(live.durationSec, 86_400),
        }
      : null,
  };
}

export async function onRequestGet({ request, env }: Ctx): Promise<Response> {
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!ID.test(id)) return json({ error: "Link inválido." }, 400);
  const row = await env.DB.prepare("SELECT data, rsvp_open, max_players, updated_at FROM public_matches WHERE id = ?").bind(id).first<{
    data: string;
    rsvp_open: number;
    max_players: number;
    updated_at: number;
  }>();
  if (!row) return json({ error: "Esta partida não está mais pública." }, 404);
  const rsvps = await env.DB.prepare("SELECT id, name, gk, created_at FROM rsvps WHERE match_id = ? ORDER BY created_at").bind(id).all<{
    id: string;
    name: string;
    gk: number;
    created_at: number;
  }>();
  const match = JSON.parse(row.data) as PublicMatch;
  const draw = await publicDraw(env.DB, id, match, row.max_players);
  return json(
    {
      match,
      draw,
      rsvps: rsvps.results.map((r): Rsvp => ({ id: r.id, name: r.name, gk: !!r.gk, createdAt: r.created_at })),
      rsvpOpen: !!row.rsvp_open,
      maxPlayers: row.max_players,
      updatedAt: row.updated_at,
      serverNow: Date.now(),
    },
    200,
    { "cache-control": "no-store" },
  );
}

export async function onRequestPost({ request, env }: Ctx): Promise<Response> {
  if (!originAllowed(request)) return json({ error: "Origem não permitida." }, 403);
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Entre com sua conta Google." }, 401);
  const body = await readJson<Record<string, unknown>>(request, 150_000);
  if (!body) return json({ error: "Formato inválido ou envio muito grande." }, 400);
  const id = String(body.id || "");
  if (!ID.test(id)) return json({ error: "Partida inválida." }, 400);
  const data = JSON.stringify(cleanPublicMatch(body.match));
  const now = Date.now();
  await env.DB.prepare(
    "INSERT INTO public_matches (id, uid, data, rsvp_open, max_players, updated_at) VALUES (?, ?, ?, ?, ?, ?) " +
      "ON CONFLICT(id) DO UPDATE SET data = excluded.data, rsvp_open = excluded.rsvp_open, max_players = excluded.max_players, " +
      "updated_at = excluded.updated_at WHERE public_matches.uid = excluded.uid",
  )
    .bind(id, user.uid, data, body.rsvpOpen ? 1 : 0, int(body.maxPlayers, 80), now)
    .run();
  const owner = await env.DB.prepare("SELECT uid FROM public_matches WHERE id = ?").bind(id).first<{ uid: string }>();
  if (owner?.uid !== user.uid) return json({ error: "Esta partida pertence a outra conta." }, 403);
  return json({ ok: true, updatedAt: now });
}

export async function onRequestDelete({ request, env }: Ctx): Promise<Response> {
  if (!originAllowed(request)) return json({ error: "Origem não permitida." }, 403);
  const user = await userFromRequest(request);
  if (!user) return json({ error: "Entre com sua conta Google." }, 401);
  const id = new URL(request.url).searchParams.get("id") || "";
  if (!ID.test(id)) return json({ error: "Partida inválida." }, 400);
  const owner = await env.DB.prepare("SELECT uid FROM public_matches WHERE id = ?").bind(id).first<{ uid: string }>();
  if (!owner) return json({ ok: true });
  if (owner.uid !== user.uid) return json({ error: "Esta partida pertence a outra conta." }, 403);
  await env.DB.batch([
    env.DB.prepare("DELETE FROM rsvps WHERE match_id = ?").bind(id),
    env.DB.prepare("DELETE FROM public_draws WHERE match_id = ?").bind(id),
    env.DB.prepare("DELETE FROM public_matches WHERE id = ?").bind(id),
  ]);
  return json({ ok: true });
}

import { beforeEach, describe, expect, it, vi } from "vitest";
import { testD1 } from "./d1";
import type { D1, Env } from "../server/env";
import type { Match } from "../src/types";
import { applyDrawResult, computeDraw, drawListFrom, seededRandom } from "../src/lib/liveDraw";

vi.mock("../server/firebaseToken", () => ({
  userFromRequest: async (req: Request) => {
    const m = /^Bearer (.+)$/.exec(req.headers.get("authorization") || "");
    return m ? { uid: m[1], name: `Nome ${m[1]}`, email: "", picture: null } : null;
  },
}));

const matches = await import("../functions/api/matches");
const draws = await import("../functions/api/draws");
const rsvp = await import("../functions/api/rsvp");
const groups = await import("../functions/api/groups");
const errors = await import("../functions/api/errors");
const page = await import("../functions/p/[id]");

let DB: D1;
let env: Env;
beforeEach(() => {
  DB = testD1();
  env = { DB };
});

const ORIGIN = "https://easyfoot.pages.dev";
function req(method: string, path: string, opts: { uid?: string; body?: unknown; ip?: string } = {}) {
  const headers: Record<string, string> = { origin: ORIGIN };
  if (opts.uid) headers.authorization = `Bearer ${opts.uid}`;
  if (opts.ip) headers["cf-connecting-ip"] = opts.ip;
  return { request: new Request(`${ORIGIN}${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }), env };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const body = async (r: Response) => (await r.json()) as Record<string, any>;

const ID = "22222222-aaaa-bbbb-cccc-000000000001";
const names = ["Ana", "Bia", "Caio", "Duda", "Edu", "Fábio", "Gil", "Hugo"];
const publish = (uid = "dono", max = 0) =>
  matches.onRequestPost(
    req("POST", "/api/matches", {
      uid,
      body: {
        id: ID,
        rsvpOpen: true,
        maxPlayers: max,
        match: { title: "Pelada", date: "2026-12-01", time: "20:00", entries: names.map((n, i) => ({ name: n, gk: i < 2 })), teams: [], games: [], live: null },
      },
    }),
  );

describe("sorteio com semente", () => {
  const list = names.map((n, i) => ({ name: n, gk: i < 2, reserve: false }));

  it("é reproduzível e põe um goleiro em cada time", () => {
    const a = computeDraw(list, 2, null, "semente");
    const b = computeDraw(list, 2, null, "semente");
    expect(a).toEqual(b);
    expect(a.teams.map((t) => t.players.filter((p) => p.gk).length)).toEqual([1, 1]);
    expect(a.teams.flatMap((t) => t.players).length).toBe(8);
    expect(seededRandom("x")()).toBe(seededRandom("x")());
  });

  it("confirmações do link entram e passam das vagas como reserva", () => {
    const l = drawListFrom(
      { entries: [{ name: "Ana", gk: false, reserve: false }] },
      [
        { name: "ana", gk: false, createdAt: 1 },
        { name: "Bia", gk: false, createdAt: 2 },
        { name: "Caio", gk: false, createdAt: 3 },
      ],
      2,
    );
    expect(l.map((e) => [e.name, e.reserve])).toEqual([
      ["Ana", false],
      ["Bia", false],
      ["Caio", true],
    ]);
  });

  it("aplica o resultado na partida criando quem faltava", () => {
    const m: Match = { id: "m", title: "", location: "", date: "", time: "", createdAt: 0, entries: [{ id: "x", name: "Ana", gk: true, reserve: false }], teams: [], games: [] };
    const r = computeDraw([...list.slice(0, 4)], 2, null, "s");
    const out = applyDrawResult(m, r);
    expect(out.entries.map((e) => e.name)).toEqual(["Ana", "Bia", "Caio", "Duda"]);
    expect(out.entries[0].id).toBe("x");
    expect(out.teams.flatMap((t) => t.playerIds).sort()).toEqual(out.entries.map((e) => e.id).sort());
  });
});

describe("sorteio ao vivo pelo link", () => {
  it("esconde o resultado antes da hora, inclusive do organizador", async () => {
    await publish();
    const s = await draws.onRequestPost(req("POST", "/api/draws", { uid: "dono", body: { matchId: ID, revealAt: Date.now() + 60_000, teamCount: 2 } }));
    expect(s.status).toBe(200);
    const r = await body(await matches.onRequestGet(req("GET", `/api/matches?id=${ID}`)));
    expect(r.draw.result).toBeNull();
    expect(r.draw.teamCount).toBe(2);
  });

  it("na hora sorteia com quem confirmou pelo link, uma vez só, igual para todos", async () => {
    await publish("dono", 9);
    await rsvp.onRequestPost(req("POST", "/api/rsvp", { body: { matchId: ID, name: "Iara" }, ip: "1.1.1.1" }));
    await rsvp.onRequestPost(req("POST", "/api/rsvp", { body: { matchId: ID, name: "João" }, ip: "1.1.1.2" }));
    await draws.onRequestPost(req("POST", "/api/draws", { uid: "dono", body: { matchId: ID, revealAt: Date.now(), teamCount: 3 } }));
    const a = await body(await matches.onRequestGet(req("GET", `/api/matches?id=${ID}`)));
    const b = await body(await matches.onRequestGet(req("GET", `/api/matches?id=${ID}`)));
    expect(a.draw.result).toEqual(b.draw.result);
    expect(a.draw.result.teams).toHaveLength(3);
    const drawn = a.draw.result.teams.flatMap((t: { players: { name: string }[] }) => t.players.map((p) => p.name));
    expect(drawn).toContain("Iara");
    expect(drawn).not.toContain("João"); // passou das 9 vagas: reserva
    expect(a.draw.result.list.find((e: { name: string }) => e.name === "João").reserve).toBe(true);
  });

  it("só o dono agenda e cancela", async () => {
    await publish();
    expect((await draws.onRequestPost(req("POST", "/api/draws", { uid: "outro", body: { matchId: ID, revealAt: Date.now(), teamCount: 2 } }))).status).toBe(403);
    expect((await draws.onRequestPost(req("POST", "/api/draws", { uid: "dono", body: { matchId: ID, revealAt: Date.now() - 3_600_000, teamCount: 2 } }))).status).toBe(400);
    await draws.onRequestPost(req("POST", "/api/draws", { uid: "dono", body: { matchId: ID, revealAt: Date.now() + 60_000, teamCount: 2 } }));
    expect((await draws.onRequestDelete(req("DELETE", `/api/draws?matchId=${ID}`, { uid: "outro" }))).status).toBe(403);
    await draws.onRequestDelete(req("DELETE", `/api/draws?matchId=${ID}`, { uid: "dono" }));
    expect((await body(await matches.onRequestGet(req("GET", `/api/matches?id=${ID}`)))).draw).toBeNull();
  });
});

describe("prévia do link /p/<id>", () => {
  it("coloca título e descrição da partida nas meta tags, com escape", async () => {
    await matches.onRequestPost(
      req("POST", "/api/matches", {
        uid: "dono",
        body: { id: ID, match: { title: 'Pelada "<b>"', location: "Arena X", date: "2026-12-01", time: "20:00", entries: [{ name: "Ana" }], teams: [], games: [], live: null } },
      }),
    );
    const html = `<html><head><title>EasyFoot</title><meta name="description" content="x" /><meta property="og:title" content="EasyFoot" /><meta property="og:description" content="y" /><meta property="og:url" content="https://easyfoot.pages.dev/" /><link rel="canonical" href="https://easyfoot.pages.dev/" /></head><body></body></html>`;
    const ctx = { request: new Request(`${ORIGIN}/p/${ID}`), env: { DB, ASSETS: { fetch: async () => new Response(html, { headers: { "content-type": "text/html" } }) } }, params: { id: ID } };
    const out = await (await page.onRequestGet(ctx)).text();
    expect(out).toContain("<title>Pelada &quot;&lt;b&gt;&quot; · EasyFoot</title>");
    expect(out).toContain("Ter 01/12 · 20h · Arena X — 1 confirmados");
    expect(out).toContain(`href="https://easyfoot.pages.dev/p/${ID}"`);
    expect(out).toContain('name="robots" content="noindex"');
  });
});

describe("limites", () => {
  it("bloqueia tentativa e erro no código do grupo", async () => {
    let last = 0;
    for (let i = 0; i < 11; i++) last = (await groups.onRequestPost(req("POST", "/api/groups", { uid: "chutador", body: { action: "join", code: `AAAA${i}` }, ip: "5.5.5.5" }))).status;
    expect(last).toBe(429);
  });

  it("guarda relatos de erro com limite por rede", async () => {
    for (let i = 0; i < 25; i++) await errors.onRequestPost(req("POST", "/api/errors", { body: { kind: "error", message: `falha ${i}`, route: "#/ranking" }, ip: "7.7.7.7" }));
    const row = await DB.prepare("SELECT COUNT(*) AS n FROM client_errors").first<{ n: number }>();
    expect(row?.n).toBe(20);
  });
});

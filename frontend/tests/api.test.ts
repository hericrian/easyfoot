import { beforeEach, describe, expect, it, vi } from "vitest";
import { testD1 } from "./d1";
import type { D1, Env } from "../server/env";

// Login de teste: "Bearer <uid>" vira a conta <uid>
vi.mock("../server/firebaseToken", () => ({
  userFromRequest: async (req: Request) => {
    const m = /^Bearer (.+)$/.exec(req.headers.get("authorization") || "");
    return m ? { uid: m[1], name: `Nome ${m[1]}`, email: "", picture: null } : null;
  },
}));

const games = await import("../functions/api/games");
const groups = await import("../functions/api/groups");
const aliases = await import("../functions/api/aliases");
const matches = await import("../functions/api/matches");
const rsvp = await import("../functions/api/rsvp");
const sync = await import("../functions/api/sync");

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
  if (opts.body !== undefined) headers["content-type"] = "application/json";
  if (opts.ip) headers["cf-connecting-ip"] = opts.ip;
  return { request: new Request(`${ORIGIN}${path}`, { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body) }), env };
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const body = async (r: Response) => (await r.json()) as Record<string, any>;

const GRP = "2-20:00-21:00|arena x";
const game = (id: string, scorer = "João") => ({
  id,
  grp: GRP,
  grpLabel: "Terça · 20h às 21h · Arena X",
  playedAt: 1_700_000_000_000,
  a: { teamId: "t1", name: "Preto", color: "#111111", extra: 0, players: [{ id: "p1", name: scorer, goals: 2 }] },
  b: { teamId: "t2", name: "Branco", color: "#f5f5f5", extra: 0, players: [{ id: "p2", name: "Pedro", goals: 1 }] },
});

describe("ranking protegido por grupo", () => {
  it("quem publica primeiro vira organizador; estranhos são recusados até usar o código", async () => {
    const first = await body(await games.onRequestPost(req("POST", "/api/games", { uid: "ana", body: { games: [game("g1")] } })));
    expect(first.saved).toBe(1);
    expect(first.created).toHaveLength(1);
    const code = first.created[0].code as string;

    const stranger = await body(await games.onRequestPost(req("POST", "/api/games", { uid: "bia", body: { games: [game("g2")] } })));
    expect(stranger.saved).toBe(0);
    expect(stranger.denied).toEqual([GRP]);

    const bad = await groups.onRequestPost(req("POST", "/api/groups", { uid: "bia", body: { action: "join", code: "ZZZZZZ" } }));
    expect(bad.status).toBe(404);
    const join = await body(await groups.onRequestPost(req("POST", "/api/groups", { uid: "bia", body: { action: "join", code: code.toLowerCase() } })));
    expect(join.grp).toBe(GRP);

    const again = await body(await games.onRequestPost(req("POST", "/api/games", { uid: "bia", body: { games: [game("g2")] } })));
    expect(again.saved).toBe(1);

    const list = await body(await games.onRequestGet(req("GET", `/api/games?grp=${encodeURIComponent(GRP)}`)));
    expect(list.games.map((g: { id: string }) => g.id).sort()).toEqual(["g1", "g2"]);
  });

  it("só mostra código e membros para quem é do grupo", async () => {
    await games.onRequestPost(req("POST", "/api/games", { uid: "ana", body: { games: [game("g1")] } }));
    const outsider = await body(await groups.onRequestGet(req("GET", `/api/groups?grp=${encodeURIComponent(GRP)}`, { uid: "bia" })));
    expect(outsider).toMatchObject({ exists: true, role: null });
    expect(outsider.code).toBeUndefined();
    const owner = await body(await groups.onRequestGet(req("GET", `/api/groups?grp=${encodeURIComponent(GRP)}`, { uid: "ana" })));
    expect(owner.role).toBe("owner");
    expect(owner.code).toMatch(/^[A-Z0-9]{6}$/);
  });

  it("organizador remove jogo de membro; membro não remove jogo alheio", async () => {
    const { created } = await body(await games.onRequestPost(req("POST", "/api/games", { uid: "ana", body: { games: [game("g1")] } })));
    await groups.onRequestPost(req("POST", "/api/groups", { uid: "bia", body: { action: "join", code: created[0].code } }));
    await games.onRequestPost(req("POST", "/api/games", { uid: "bia", body: { games: [game("g2")] } }));

    await games.onRequestDelete(req("DELETE", "/api/games?id=g1", { uid: "bia" }));
    await games.onRequestDelete(req("DELETE", "/api/games?id=g2", { uid: "ana" }));
    const list = await body(await games.onRequestGet(req("GET", "/api/games")));
    expect(list.games.map((g: { id: string }) => g.id)).toEqual(["g1"]);
  });

  it("organizador troca o código e remove membro", async () => {
    const { created } = await body(await games.onRequestPost(req("POST", "/api/games", { uid: "ana", body: { games: [game("g1")] } })));
    await groups.onRequestPost(req("POST", "/api/groups", { uid: "bia", body: { action: "join", code: created[0].code } }));
    expect((await groups.onRequestPost(req("POST", "/api/groups", { uid: "bia", body: { action: "rotate", grp: GRP } }))).status).toBe(403);
    const rotated = await body(await groups.onRequestPost(req("POST", "/api/groups", { uid: "ana", body: { action: "rotate", grp: GRP } })));
    expect(rotated.code).not.toBe(created[0].code);
    expect((await groups.onRequestPost(req("POST", "/api/groups", { uid: "caio", body: { action: "join", code: created[0].code } }))).status).toBe(404);

    await groups.onRequestPost(req("POST", "/api/groups", { uid: "ana", body: { action: "kick", grp: GRP, uid: "bia" } }));
    const after = await body(await games.onRequestPost(req("POST", "/api/games", { uid: "bia", body: { games: [game("g3")] } })));
    expect(after.denied).toEqual([GRP]);
  });

  it("filtra por período", async () => {
    const old = { ...game("old"), playedAt: 1_600_000_000_000 };
    await games.onRequestPost(req("POST", "/api/games", { uid: "ana", body: { games: [old, game("new")] } }));
    const list = await body(await games.onRequestGet(req("GET", "/api/games?from=1650000000000")));
    expect(list.games.map((g: { id: string }) => g.id)).toEqual(["new"]);
  });
});

describe("apelidos", () => {
  it("membro junta nomes e evita cadeias; estranho não pode", async () => {
    await games.onRequestPost(req("POST", "/api/games", { uid: "ana", body: { games: [game("g1")] } }));
    expect((await aliases.onRequestPost(req("POST", "/api/aliases", { uid: "bia", body: { grp: GRP, alias: "Joãozinho", target: "João" } }))).status).toBe(403);

    await aliases.onRequestPost(req("POST", "/api/aliases", { uid: "ana", body: { grp: GRP, alias: "Joãozinho", target: "Joao" } }));
    await aliases.onRequestPost(req("POST", "/api/aliases", { uid: "ana", body: { grp: GRP, alias: "Joao", target: "João Pedro" } }));
    const list = await body(await games.onRequestGet(req("GET", `/api/games?grp=${encodeURIComponent(GRP)}`)));
    const map = Object.fromEntries(list.aliases.map((a: { alias: string; targetName: string }) => [a.alias, a.targetName]));
    expect(map).toEqual({ joaozinho: "João Pedro", joao: "João Pedro" });
  });
});

describe("link público e confirmação de presença", () => {
  const ID = "11111111-2222-3333-4444-555555555555";
  const publish = (uid: string, open = true, max = 0) =>
    matches.onRequestPost(
      req("POST", "/api/matches", {
        uid,
        body: { id: ID, rsvpOpen: open, maxPlayers: max, match: { title: "Pelada", entries: [{ name: "Ana" }], teams: [], games: [], live: null } },
      }),
    );

  it("só o dono atualiza; qualquer um lê", async () => {
    expect((await publish("ana")).status).toBe(200);
    expect((await publish("bia")).status).toBe(403);
    const r = await body(await matches.onRequestGet(req("GET", `/api/matches?id=${ID}`)));
    expect(r.match.title).toBe("Pelada");
    expect(r.rsvpOpen).toBe(true);
  });

  it("confirma sem login, recusa nome repetido e lista fechada, e cancela com o token", async () => {
    await publish("ana");
    const ok = await body(await rsvp.onRequestPost(req("POST", "/api/rsvp", { body: { matchId: ID, name: "Caio", gk: true }, ip: "1.1.1.1" })));
    expect(ok.id).toBeTruthy();
    expect((await rsvp.onRequestPost(req("POST", "/api/rsvp", { body: { matchId: ID, name: "caio" }, ip: "2.2.2.2" }))).status).toBe(409);

    const wrong = await rsvp.onRequestDelete(req("DELETE", `/api/rsvp?id=${ok.id}&token=errado`));
    expect(wrong.status).toBe(403);
    await rsvp.onRequestDelete(req("DELETE", `/api/rsvp?id=${ok.id}&token=${ok.token}`));
    expect((await body(await matches.onRequestGet(req("GET", `/api/matches?id=${ID}`)))).rsvps).toEqual([]);

    await publish("ana", false);
    expect((await rsvp.onRequestPost(req("POST", "/api/rsvp", { body: { matchId: ID, name: "Duda" }, ip: "3.3.3.3" }))).status).toBe(403);
  });

  it("limita confirmações por aparelho/rede", async () => {
    await publish("ana");
    for (const n of ["A1", "A2", "A3", "A4"]) {
      expect((await rsvp.onRequestPost(req("POST", "/api/rsvp", { body: { matchId: ID, name: `Jogador ${n}` }, ip: "9.9.9.9" }))).status).toBe(200);
    }
    expect((await rsvp.onRequestPost(req("POST", "/api/rsvp", { body: { matchId: ID, name: "Jogador A5" }, ip: "9.9.9.9" }))).status).toBe(429);
  });

  it("organizador remove alguém da lista e apaga o link", async () => {
    await publish("ana");
    const ok = await body(await rsvp.onRequestPost(req("POST", "/api/rsvp", { body: { matchId: ID, name: "Caio" }, ip: "1.1.1.1" })));
    expect((await rsvp.onRequestDelete(req("DELETE", `/api/rsvp?id=${ok.id}`, { uid: "bia" }))).status).toBe(403);
    expect((await rsvp.onRequestDelete(req("DELETE", `/api/rsvp?id=${ok.id}`, { uid: "ana" }))).status).toBe(200);
    await matches.onRequestDelete(req("DELETE", `/api/matches?id=${ID}`, { uid: "ana" }));
    expect((await matches.onRequestGet(req("GET", `/api/matches?id=${ID}`))).status).toBe(404);
  });
});

describe("sincronização de partidas", () => {
  it("grava só o que é mais novo e separa as contas", async () => {
    const item = (updatedAt: number, title: string) => ({ id: "m1", updatedAt, deleted: false, data: { id: "m1", title, games: [] } });
    await sync.onRequestPost(req("POST", "/api/sync", { uid: "ana", body: { items: [item(1000, "Nova")] } }));
    await sync.onRequestPost(req("POST", "/api/sync", { uid: "ana", body: { items: [item(500, "Velha")] } }));
    const mine = await body(await sync.onRequestGet(req("GET", "/api/sync", { uid: "ana" })));
    expect(mine.items).toHaveLength(1);
    expect(mine.items[0].data.title).toBe("Nova");

    const other = await body(await sync.onRequestGet(req("GET", "/api/sync", { uid: "bia" })));
    expect(other.items).toEqual([]);

    await sync.onRequestPost(req("POST", "/api/sync", { uid: "ana", body: { items: [{ id: "m1", updatedAt: 2000, deleted: true, data: null }] } }));
    const after = await body(await sync.onRequestGet(req("GET", "/api/sync", { uid: "ana" })));
    expect(after.items[0]).toMatchObject({ id: "m1", deleted: true, data: null });
  });

  it("exige login", async () => {
    expect((await sync.onRequestGet(req("GET", "/api/sync"))).status).toBe(401);
  });
});

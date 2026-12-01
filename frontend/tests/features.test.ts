import { describe, expect, it } from "vitest";
import type { DB, Entry, Game, Match } from "../src/types";
import { computeRanking, filterByPeriod, highlights, periodLabel, periodOptions, periodRange, playerGames } from "../src/lib/ranking";
import { drawTeams, improveBalance, skillScores, strengthSpread } from "../src/lib/draw";
import { acknowledge, applyMerge, contentHash, mergeSync, type SyncState } from "../src/lib/sync";
import { buildPublic, mergeRsvps } from "../src/lib/publicLink";
import { chargeText, parseMoney, paymentSummary } from "../src/lib/payments";
import { parseList } from "../src/lib/parser";
import { validateDB } from "../src/lib/store";

const side = (name: string, players: [string, number, number?][]) => ({
  teamId: name,
  name,
  color: "#111111",
  extra: 0,
  players: players.map(([n, goals, assists], i) => ({ id: `${name}${i}`, name: n, goals, assists })),
});
const game = (id: string, at: number, a: [string, number, number?][], b: [string, number, number?][]): Game => ({ id, createdAt: at, a: side("A", a), b: side("B", b) });
const match = (games: Game[], extra: Partial<Match> = {}): Match => ({ id: "m", title: "Pelada", location: "", date: "2026-11-17", time: "20:00", createdAt: 1, entries: [], teams: [], games, ...extra });

describe("ranking com apelidos, temporadas e destaques", () => {
  const games = [
    game("g1", new Date(2025, 5, 1).getTime(), [["João", 2, 1]], [["Pedro", 1]]),
    game("g2", new Date(2026, 10, 3).getTime(), [["Joao P.", 1]], [["Pedro", 0]]),
    game("g3", new Date(2026, 10, 10).getTime(), [["Pedro", 3]], [["João", 0]]),
  ];
  const m = match(games);

  it("junta apelidos no mesmo jogador", () => {
    const sem = computeRanking([m]);
    expect(sem.map((r) => r.name).sort()).toEqual(["Joao P.", "João", "Pedro"]);
    const com = computeRanking([m], { "joao p": "João" });
    const joao = com.find((r) => r.name === "João")!;
    expect(joao).toMatchObject({ games: 3, wins: 2, losses: 1, goals: 3, assists: 1 });
  });

  it("não conta dois apelidos no mesmo time como dois jogos", () => {
    const g = game("x", 1, [["Zé", 1], ["José", 1]], [["Ana", 0]]);
    const r = computeRanking([match([g])], { ze: "José" }).find((x) => x.name === "José")!;
    expect(r.games).toBe(1);
    expect(r.goals).toBe(2);
  });

  it("filtra por temporada e mês", () => {
    expect(filterByPeriod([m], "y:2026")[0].games.map((g) => g.id)).toEqual(["g2", "g3"]);
    expect(filterByPeriod([m], "m:2025-06")[0].games.map((g) => g.id)).toEqual(["g1"]);
    expect(filterByPeriod([m], "y:2024")).toEqual([]);
    expect(periodRange("all")).toBeNull();
    expect(periodLabel("m:2026-11")).toBe("Novembro de 2026");
    const opts = periodOptions(games.map((g) => g.createdAt), new Date(2026, 11, 1));
    expect(opts.slice(0, 4)).toEqual(["all", "30d", "y:2026", "y:2025"]);
    expect(opts).toContain("m:2025-06");
  });

  it("destaca artilheiro, garçom e craque com mínimo de jogos", () => {
    const rows = computeRanking([m], { "joao p": "João" });
    const h = highlights(rows);
    expect(h.scorer?.name).toBe("Pedro");
    expect(h.assister?.name).toBe("João");
    expect(h.best?.games).toBeGreaterThanOrEqual(1);
  });

  it("monta o histórico do jogador", () => {
    const hist = playerGames([m], "joao", { "joao p": "João" });
    expect(hist.map((h) => [h.id, h.result, h.goals])).toEqual([
      ["g3", "D", 0],
      ["g2", "V", 1],
      ["g1", "V", 2],
    ]);
  });
});

describe("sorteio equilibrado", () => {
  const entries: Entry[] = Array.from({ length: 12 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, gk: i < 2, reserve: false }));
  const scores = Object.fromEntries(entries.map((e, i) => [e.id, i % 3 === 0 ? 0.95 : i % 3 === 1 ? 0.5 : 0.1]));

  it("troca jogadores até reduzir a diferença de força, sem mexer nos goleiros", () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
    const teams = drawTeams(entries, 2, scores, rnd);
    // um goleiro em cada time
    expect(teams.map((t) => t.playerIds.filter((id) => id === "p0" || id === "p1").length)).toEqual([1, 1]);
    expect(teams.map((t) => t.playerIds.length)).toEqual([6, 6]);
    expect(strengthSpread(teams, scores)).toBeLessThan(0.2);
  });

  it("melhora uma divisão ruim", () => {
    const teams = [
      { id: "a", name: "A", color: "#000000", playerIds: ["p2", "p3", "p6", "p9"] },
      { id: "b", name: "B", color: "#ffffff", playerIds: ["p4", "p5", "p7", "p8"] },
    ];
    const before = strengthSpread(teams, scores);
    improveBalance(teams, new Set(), scores);
    expect(strengthSpread(teams, scores)).toBeLessThan(before);
  });

  it("combina ranking e nível do organizador", () => {
    const e = [entries[2], entries[3]];
    const ranking = new Map([["p2", 0.8]]);
    const ratings = { p2: 1, p3: 5 };
    const key = (n: string) => n.toLowerCase();
    expect(skillScores(e, "none", ranking, ratings, key)).toBeUndefined();
    expect(skillScores(e, "ranking", ranking, ratings, key)).toEqual({ p2: 0.8, p3: 0.5 });
    expect(skillScores(e, "level", ranking, ratings, key)).toEqual({ p2: 0, p3: 1 });
    expect(skillScores(e, "both", ranking, ratings, key)).toEqual({ p2: 0.4, p3: 1 });
  });
});

describe("sincronização entre aparelhos", () => {
  const m1 = match([], { id: "m1", title: "Terça", updatedAt: 100 });
  const db = (matches: Match[]): DB => ({ version: 1, matches });
  const empty: SyncState = { uid: "u", hashes: {}, tombstones: {} };

  it("primeira vez: envia tudo; depois de confirmado, nada", () => {
    const r = mergeSync(db([m1]), [], empty, 1000);
    expect(r.push.map((p) => p.id)).toEqual(["m1"]);
    const state = acknowledge(r.state, r.push);
    expect(mergeSync(db([m1]), [], state, 1000).push).toEqual([]);
  });

  it("recebe partida nova de outro aparelho", () => {
    const remote = { id: "m2", data: match([], { id: "m2", title: "Quinta" }), updatedAt: 500, deleted: false };
    const r = mergeSync(db([m1]), [remote], empty, 1000);
    const next = applyMerge(db([m1]), r);
    expect(next.matches.map((m) => m.id)).toEqual(["m1", "m2"]);
    expect(r.push.map((p) => p.id)).toEqual(["m1"]);
  });

  it("alteração só na nuvem substitui a local; conflito fica com a mais recente", () => {
    const state = { ...empty, hashes: { m1: contentHash(m1) } };
    const newer = { id: "m1", data: { ...m1, title: "Terça (nuvem)" }, updatedAt: 50, deleted: false };
    expect(mergeSync(db([m1]), [newer], state).incoming[0].title).toBe("Terça (nuvem)");

    const localEdit = { ...m1, title: "Terça (aqui)", updatedAt: 200 };
    const r = mergeSync(db([localEdit]), [newer], state);
    expect(r.incoming).toEqual([]);
    expect(r.push[0].id).toBe("m1");
  });

  it("apagada aqui não volta; apagada lá some daqui", () => {
    const state = { ...empty, tombstones: { m2: 900 } };
    const remote = { id: "m2", data: match([], { id: "m2" }), updatedAt: 500, deleted: false };
    const r = mergeSync(db([m1]), [remote], state, 1000);
    expect(r.incoming).toEqual([]);
    expect(r.push.find((p) => p.id === "m2")).toMatchObject({ deleted: true });

    const synced = { ...empty, hashes: { m1: contentHash(m1) } };
    const gone = mergeSync(db([m1]), [{ id: "m1", data: null, updatedAt: 999, deleted: true }], synced);
    expect(applyMerge(db([m1]), gone).matches).toEqual([]);
  });

  it("leva as quadras junto", () => {
    const local: DB = { version: 1, matches: [], prefs: { courts: [], ratings: {}, aliases: {}, updatedAt: 10 } };
    const remotePrefs = { courts: [{ id: "c", name: "Arena", address: "Rua 1" }], ratings: { ana: 4 }, aliases: {} };
    const r = mergeSync(local, [{ id: "_prefs", data: remotePrefs, updatedAt: 20, deleted: false }], empty);
    expect(applyMerge(local, r).prefs?.courts[0].name).toBe("Arena");
  });
});

describe("link público", () => {
  it("não expõe pagamentos e junta confirmações com vagas", () => {
    const m = match([], {
      id: "m1",
      price: 200,
      entries: [
        { id: "a", name: "Ana", gk: false, reserve: false, paid: true },
        { id: "b", name: "Bia", gk: false, reserve: false },
      ],
      rsvp: { open: true, max: 3 },
    });
    const pub = buildPublic(m);
    expect(JSON.stringify(pub)).not.toContain("paid");
    expect(JSON.stringify(pub)).not.toContain("200");

    const rsvps = [
      { id: "r1", name: "Caio", gk: true, createdAt: 1 },
      { id: "r2", name: "Duda", gk: false, createdAt: 2 },
      { id: "r3", name: "bia", gk: false, createdAt: 3 },
    ];
    const r = mergeRsvps(m, rsvps);
    expect(r.added).toBe(2);
    expect(r.entries.map((e) => [e.name, e.reserve, e.rsvpId ?? null])).toEqual([
      ["Ana", false, null],
      ["Bia", false, "r3"],
      ["Caio", false, "r1"],
      ["Duda", true, "r2"],
    ]);
    expect(m.entries[1].rsvpId).toBeUndefined(); // não altera o original

    const again = mergeRsvps({ ...m, entries: r.entries }, [rsvps[0], rsvps[2]]);
    expect(again.removed).toBe(1);
    expect(again.entries.map((e) => e.name)).toEqual(["Ana", "Bia", "Caio"]);
  });
});

describe("pagamento", () => {
  it("rateia entre os confirmados e monta a cobrança", () => {
    const m = match([], {
      price: 100,
      entries: [
        { id: "a", name: "Ana", gk: false, reserve: false, paid: true },
        { id: "b", name: "Bia", gk: false, reserve: false },
        { id: "c", name: "Caio", gk: false, reserve: false },
        { id: "d", name: "Duda", gk: false, reserve: true },
      ],
    });
    const s = paymentSummary(m)!;
    expect(s.perPerson).toBe(33.34);
    expect(s.paid).toBe(1);
    expect(s.pending).toEqual(["Bia", "Caio"]);
    const text = chargeText(m, { id: "c", name: "Arena", address: "", pix: "pix@arena" });
    expect(text).toContain("Bia");
    expect(text).toContain("Pix: pix@arena");
    expect(text).not.toContain("Duda");
    expect(paymentSummary(match([]))).toBeNull();
  });

  it("lê valores em reais", () => {
    expect(parseMoney("R$ 1.200,50")).toBe(1200.5);
    expect(parseMoney("120")).toBe(120);
    expect(parseMoney("abc")).toBeUndefined();
  });

  it("parser marca quem já pagou", () => {
    const out = parseList("1. Zé (pago)\n2. Ana\n3. Bia - pix\n4. Caio 💰");
    expect(out.map((e) => [e.name, !!e.paid])).toEqual([
      ["Zé", true],
      ["Ana", false],
      ["Bia", true],
      ["Caio", true],
    ]);
  });
});

describe("backup", () => {
  it("preserva quadras e notas e descarta lixo", () => {
    const d = validateDB({ matches: [], prefs: { courts: [{ id: "c", name: "Arena" }, { nome: "x" }], ratings: { ana: 4, bia: 9 }, aliases: { ze: "José", x: 3 } } })!;
    expect(d.prefs).toEqual({ courts: [{ id: "c", name: "Arena", address: "" }], ratings: { ana: 4 }, aliases: { ze: "José" } });
  });
});

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { useStore } from "../app/store";
import { useAccount } from "../app/account";
import { computeRanking, filterByPeriod, highlights, periodLabel, periodOptions, periodRange, type Period, type RankRow } from "../lib/ranking";
import { prefsOf, validateDB, validatePrefs } from "../lib/store";
import { Empty } from "../components/ui";
import { IconDownload, IconTrophy } from "../components/icons";
import { GroupPanel } from "../components/GroupPanel";
import { PlayerSheet } from "../components/PlayerSheet";
import { nameKey, todayISO } from "../lib/util";
import { addSharedAlias, aliasMap, fetchShared, groupOf, groupOrder, hasUnsyncedGames, removeSharedAlias, type GroupInfo, type SharedData } from "../lib/cloud";
import type { Match } from "../types";

type Sort = "pct" | "wins" | "goals" | "assists" | "games";
const chipStyle = { display: "inline-flex", alignItems: "center", textDecoration: "none" } as const;

/**
 * Ranking geral: jogos publicados por todo mundo (D1) + jogos deste aparelho que ainda não
 * foram publicados, sem contar o mesmo jogo duas vezes. Sem internet, mostra os jogos locais.
 */
export function Ranking({ slot }: { slot?: string }) {
  const { db, setDb, updatePrefs, toast } = useStore();
  const { account, openAccount } = useAccount();
  const prefs = prefsOf(db);
  const [sort, setSort] = useState<Sort>("pct");
  const [period, setPeriod] = useState<Period>("all");
  const [shared, setShared] = useState<SharedData | null>(null);
  const [sharedError, setSharedError] = useState(false);
  const [reload, setReload] = useState(0);
  const [player, setPlayer] = useState<RankRow | null>(null);
  const [role, setRole] = useState<GroupInfo["role"]>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const selected = slot ? decodeURIComponent(slot) : null;

  // Ranking compartilhado (banco D1): só o grupo e o período escolhidos vêm do servidor
  useEffect(() => {
    let alive = true;
    fetchShared(selected ?? undefined, periodRange(period))
      .then((d) => {
        if (!alive) return;
        setShared(d);
        setSharedError(false);
      })
      .catch(() => alive && setSharedError(true));
    return () => {
      alive = false;
    };
  }, [selected, period, reload]);

  useEffect(() => setRole(null), [selected]);
  const onRole = useCallback((r: GroupInfo["role"]) => setRole(r), []);

  // Mantém o horário escolhido visível na fileira de chips
  useEffect(() => {
    document.querySelector('.slot-chips [aria-current="page"]')?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [selected, shared]);

  // Jogos deste aparelho, já com o grupo (horário + local) de cada partida
  const localGames = useMemo(
    () =>
      filterByPeriod(db.matches, period).flatMap((m) => {
        const g = groupOf(m);
        return g ? m.games.map((game) => ({ ...game, grp: g.key, grpLabel: g.label, playedAt: game.createdAt })) : [];
      }),
    [db.matches, period],
  );

  // Chips: grupos do servidor + grupos que por enquanto só existem neste aparelho
  const groups = useMemo(() => {
    const map = new Map<string, { key: string; label: string; count: number }>();
    for (const g of shared?.groups ?? []) map.set(g.key, { ...g });
    const sharedIds = new Set((shared?.games ?? []).map((g) => g.id));
    for (const g of localGames) {
      if (sharedIds.has(g.id)) continue;
      const cur = map.get(g.grp) ?? { key: g.grp, label: g.grpLabel, count: 0 };
      cur.count++;
      map.set(g.grp, cur);
    }
    return [...map.values()].sort((a, b) => groupOrder(a.key) - groupOrder(b.key));
  }, [shared, localGames]);
  const current = groups.find((g) => g.key === selected) ?? null;

  // Apelidos: os do grupo (servidor) + os deste aparelho
  const aliases = useMemo(() => ({ ...aliasMap(shared?.aliases ?? [], current?.key), ...prefs.aliases }), [shared, current, prefs.aliases]);

  const scope: Match[] = useMemo(() => {
    const online = (shared?.games ?? []).filter((g) => !current || g.grp === current.key);
    const ids = new Set(online.map((g) => g.id));
    const local = localGames.filter((g) => !ids.has(g.id) && (!current || g.grp === current.key));
    const games = [...online, ...local];
    return [{ id: "geral", title: "", location: "", date: "", time: "", createdAt: 0, entries: [], teams: [], games }];
  }, [shared, current, localGames]);

  const periods = useMemo(
    () => periodOptions([...(shared?.games ?? []).map((g) => g.playedAt), ...db.matches.flatMap((m) => m.games.map((g) => g.createdAt))]),
    [shared, db.matches],
  );

  const base = useMemo(() => computeRanking(scope, aliases), [scope, aliases]);
  const rows = useMemo(() => (sort === "pct" ? base : [...base].sort((a, b) => b[sort] - a[sort] || b.pct - a.pct || a.name.localeCompare(b.name))), [base, sort]);
  const top = useMemo(() => highlights(base), [base]);

  const totalGames = scope.reduce((n, m) => n + m.games.length, 0);
  const where = current ? current.label : "Ranking geral";
  const label = period === "all" ? where : `${where} · ${periodLabel(period)}`;
  const unsynced = !account && hasUnsyncedGames(db.matches);
  const serverGroup = !!current && !!shared?.groups.some((g) => g.key === current.key);

  // Juntar nomes: no grupo (servidor) para quem é membro; senão vale só neste aparelho
  const canMerge = true;
  const mergeHint = "";
  const sharedMerge = serverGroup && !!role;

  const merge = async (aliasName: string, targetName: string) => {
    if (sharedMerge && current) {
      try {
        await addSharedAlias(current.key, aliasName, targetName);
        setReload((n) => n + 1);
        toast(`${aliasName} agora conta como ${targetName}.`);
      } catch (err) {
        toast((err as Error).message);
      }
      return;
    }
    const a = nameKey(aliasName);
    const t = nameKey(targetName);
    updatePrefs((p) => {
      const next: Record<string, string> = {};
      for (const [k, v] of Object.entries(p.aliases)) {
        if (k === t) continue;
        next[k] = nameKey(v) === a ? targetName : v;
      }
      next[a] = targetName;
      return { ...p, aliases: next };
    });
    toast(`${aliasName} agora conta como ${targetName} (neste aparelho).`);
  };

  const unmerge = async (aliasKey: string) => {
    if (sharedMerge && current) {
      try {
        await removeSharedAlias(current.key, aliasKey);
        setReload((n) => n + 1);
      } catch (err) {
        toast((err as Error).message);
      }
      return;
    }
    updatePrefs((p) => {
      const next = { ...p.aliases };
      delete next[aliasKey];
      return { ...p, aliases: next };
    });
  };

  const exportBackup = () => {
    try {
      const blob = new Blob([JSON.stringify(db, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `easyfoot-backup-${todayISO()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast("Backup baixado.");
    } catch {
      toast("Não foi possível gerar o backup.");
    }
  };

  const importBackup = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try {
      const data = validateDB(JSON.parse(await file.text()));
      if (!data) throw new Error("inválido");
      const known = new Set(db.matches.map((m) => m.id));
      const added = data.matches.filter((m) => !known.has(m.id));
      setDb((d) => {
        if (!data.prefs) return { ...d, matches: [...d.matches, ...added] };
        const cur = prefsOf(d);
        const courts = [...cur.courts, ...data.prefs.courts.filter((c) => !cur.courts.some((x) => x.id === c.id))];
        const prefs = validatePrefs({ courts, ratings: { ...data.prefs.ratings, ...cur.ratings }, aliases: { ...data.prefs.aliases, ...cur.aliases } });
        return { ...d, matches: [...d.matches, ...added], prefs: { ...prefs, updatedAt: Date.now() } };
      });
      toast(added.length ? `${added.length} partida(s) importada(s).` : "Nenhuma partida nova no arquivo.");
    } catch {
      toast("Arquivo de backup inválido.");
    }
  };

  const highlightCards = [
    top.scorer && ["Artilheiro", top.scorer, `${top.scorer.goals} gols`],
    top.assister && ["Garçom", top.assister, `${top.assister.assists} assist.`],
    top.best && ["Craque", top.best, `${Math.round(top.best.pct * 100)}% em ${top.best.games} jogos`],
    top.iron && ["Mais presente", top.iron, `${top.iron.games} jogos`],
  ].filter(Boolean) as [string, RankRow, string][];

  return (
    <section className="panel">
      <div className="section-head">
        <div>
          <p className="eyebrow">{label}</p>
          <h1>Ranking</h1>
        </div>
        <span className="muted">
          {totalGames} {totalGames === 1 ? "jogo" : "jogos"}
        </span>
      </div>

      {sharedError && <p className="hint warn">Sem conexão com o ranking online agora. Mostrando só os jogos deste aparelho.</p>}
      {shared?.truncated && <p className="hint">Muitos jogos neste período: mostrando os mais recentes. Escolha um horário ou uma temporada para ver tudo.</p>}
      {unsynced && (
        <div className="sync-hint">
          <span>Alguns jogos seus ainda não foram publicados: aparecem no ranking só para você. Entre com Google para todo mundo ver.</span>
          <button type="button" className="btn sm primary" onClick={openAccount}>
            Entrar
          </button>
        </div>
      )}

      {groups.length > 0 && (
        <nav className="slot-chips" aria-label="Ranking por horário">
          <a className="chip-btn" aria-current={!current ? "page" : undefined} href="#/ranking" style={chipStyle}>
            Geral
          </a>
          {groups.map((g) => (
            <a key={g.key} className="chip-btn" aria-current={current?.key === g.key ? "page" : undefined} href={`#/ranking/${encodeURIComponent(g.key)}`} style={chipStyle}>
              {g.label}
              <small>{g.count}</small>
            </a>
          ))}
        </nav>
      )}

      <label className="period-select">
        <span>Temporada</span>
        <select value={period} onChange={(e) => setPeriod(e.target.value)}>
          {periods.map((p) => (
            <option key={p} value={p}>
              {periodLabel(p)}
            </option>
          ))}
        </select>
      </label>

      {serverGroup && current && <GroupPanel grp={current.key} onRole={onRole} />}

      {rows.length === 0 ? (
        <Empty icon={<IconTrophy size={40} />} title="Ranking vazio">
          <p className="muted">
            {!shared && !sharedError ? "Carregando o ranking…" : period !== "all" ? "Nenhum jogo nesta temporada." : "Registre o resultado de um jogo e o ranking aparece aqui."}
          </p>
          <a className="btn primary" href="#/nova">
            Criar partida
          </a>
        </Empty>
      ) : (
        <>
          {highlightCards.length > 0 && (
            <div className="highlights">
              {highlightCards.map(([title, r, detail]) => (
                <button key={title} type="button" className="highlight" onClick={() => setPlayer(r)}>
                  <small>{title}</small>
                  <strong>{r.name}</strong>
                  <span>{detail}</span>
                </button>
              ))}
            </div>
          )}
          <div className="segmented" role="group" aria-label="Ordenar por">
            {(
              [
                ["pct", "Aprov."],
                ["wins", "Vitórias"],
                ["goals", "Gols"],
                ["assists", "Assist."],
                ["games", "Jogos"],
              ] as [Sort, string][]
            ).map(([k, text]) => (
              <button key={k} type="button" aria-pressed={sort === k} onClick={() => setSort(k)}>
                {text}
              </button>
            ))}
          </div>
          <div className="table-wrap">
            <table className="rank">
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col" className="left">
                    Jogador
                  </th>
                  <th scope="col" title="Jogos">
                    J
                  </th>
                  <th scope="col" title="Vitórias">
                    V
                  </th>
                  <th scope="col" title="Empates">
                    E
                  </th>
                  <th scope="col" title="Derrotas">
                    D
                  </th>
                  <th scope="col" title="Gols">
                    G
                  </th>
                  <th scope="col" title="Assistências">
                    A
                  </th>
                  <th scope="col" title="Aproveitamento">
                    %
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.key} className="tappable" onClick={() => setPlayer(r)}>
                    <td className="pos">
                      <span className={`pos-badge p${i + 1}`}>{i + 1}</span>
                    </td>
                    <td className="left name">
                      <button type="button" className="link-btn" onClick={() => setPlayer(r)}>
                        {r.name}
                      </button>
                    </td>
                    <td>{r.games}</td>
                    <td>{r.wins}</td>
                    <td>{r.draws}</td>
                    <td>{r.losses}</td>
                    <td>{r.goals}</td>
                    <td>{r.assists}</td>
                    <td className="strong">{Math.round(r.pct * 100)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="hint">Aproveitamento = pontos ganhos (vitória 3, empate 1) ÷ pontos possíveis. Toque num jogador para ver o perfil.</p>
        </>
      )}

      <PlayerSheet
        row={player ? (base.find((r) => r.key === player.key) ?? player) : null}
        rows={base}
        matches={scope}
        aliases={aliases}
        canMerge={canMerge}
        mergeHint={mergeHint}
        onMerge={merge}
        onUnmerge={unmerge}
        onClose={() => setPlayer(null)}
      />

      <div className="backup group">
        <h2 className="group-title">Backup</h2>
        <p className="muted">
          As partidas ficam salvas neste aparelho e, com login, na sua conta (aparecem em todos os seus aparelhos). Exporte um arquivo para guardar ou passar para outro celular sem login.
        </p>
        <div className="row">
          <button type="button" className="btn" onClick={exportBackup} disabled={!db.matches.length}>
            <IconDownload size={18} /> Exportar backup
          </button>
          <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
            Importar backup
          </button>
          <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={importBackup} />
        </div>
      </div>
    </section>
  );
}

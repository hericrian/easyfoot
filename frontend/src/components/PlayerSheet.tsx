import { useMemo, useState } from "react";
import type { Match } from "../types";
import { bestPartner, playerGames, type AliasMap, type RankRow } from "../lib/ranking";
import { formatDate, nameKey } from "../lib/util";
import { Sheet, Swatch } from "./ui";

function isoDay(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Perfil do jogador: números, forma recente, parceiro, histórico e junção de nomes repetidos. */
export function PlayerSheet({
  row,
  rows,
  matches,
  aliases,
  canMerge,
  mergeHint,
  onMerge,
  onUnmerge,
  onClose,
}: {
  row: RankRow | null;
  rows: RankRow[];
  matches: Match[];
  aliases: AliasMap;
  canMerge: boolean;
  mergeHint: string;
  onMerge: (aliasName: string, targetName: string) => Promise<void> | void;
  onUnmerge: (aliasKey: string) => Promise<void> | void;
  onClose: () => void;
}) {
  const [pick, setPick] = useState("");
  const history = useMemo(() => (row ? playerGames(matches, row.key, aliases) : []), [row, matches, aliases]);
  const partner = useMemo(() => bestPartner(history), [history]);
  if (!row) return null;

  const form = history.slice(0, 5);
  const merged = Object.entries(aliases).filter(([, target]) => nameKey(target) === row.key);
  const others = rows.filter((r) => r.key !== row.key);
  const pos = rows.findIndex((r) => r.key === row.key) + 1;
  const pct = Math.round(row.pct * 100);

  return (
    <Sheet open={!!row} onClose={onClose} title={row.name}>
      <div className="stack profile">
        <div className="profile-stats">
          <div>
            <strong>{pos}º</strong>
            <small>posição</small>
          </div>
          <div>
            <strong>{pct}%</strong>
            <small>aproveit.</small>
          </div>
          <div>
            <strong>{row.games}</strong>
            <small>jogos</small>
          </div>
          <div>
            <strong>{row.goals}</strong>
            <small>gols</small>
          </div>
          <div>
            <strong>{row.assists}</strong>
            <small>assist.</small>
          </div>
        </div>
        <p className="muted center">
          {row.wins}V · {row.draws}E · {row.losses}D{row.games ? ` · ${(row.goals / row.games).toFixed(1).replace(".", ",")} gol/jogo` : ""}
        </p>

        {form.length > 0 && (
          <div className="form-row" aria-label="Últimos jogos">
            <span className="muted">Últimos jogos</span>
            {form.map((h) => (
              <span key={h.id} className={`form-chip ${h.result}`}>
                {h.result}
              </span>
            ))}
          </div>
        )}
        {partner && (
          <p className="hint">
            Dupla que mais vence: <strong>{partner.name}</strong> ({partner.wins} vitórias em {partner.games} jogos juntos)
          </p>
        )}

        {history.length > 0 && (
          <section className="group">
            <h2 className="group-title">Histórico</h2>
            <ul className="list inset">
              {history.slice(0, 12).map((h) => (
                <li key={h.id + h.team.name} className="row-item">
                  <span className={`form-chip ${h.result}`}>{h.result}</span>
                  <span className="grow">
                    <strong>
                      <Swatch color={h.team.color} /> {h.team.score} × {h.rival.score} <Swatch color={h.rival.color} />
                    </strong>
                    <small>
                      {h.at ? formatDate(isoDay(h.at)) : ""}
                      {h.goals ? ` · ${h.goals} ${h.goals > 1 ? "gols" : "gol"}` : ""}
                      {h.assists ? ` · ${h.assists} assist.` : ""}
                    </small>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <section className="group">
          <h2 className="group-title">Nome repetido?</h2>
          {merged.length > 0 && (
            <ul className="list inset">
              {merged.map(([key]) => (
                <li key={key} className="row-item">
                  <span className="grow">
                    <strong>{key}</strong>
                    <small>conta como {row.name}</small>
                  </span>
                  {canMerge && (
                    <button type="button" className="btn sm ghost" onClick={() => void onUnmerge(key)}>
                      Separar
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {canMerge ? (
            <div className="join-row">
              <select value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Nome para juntar">
                <option value="">Juntar outro nome a {row.name}…</option>
                {others.map((r) => (
                  <option key={r.key} value={r.name}>
                    {r.name} ({r.games} {r.games === 1 ? "jogo" : "jogos"})
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn sm primary"
                disabled={!pick}
                onClick={async () => {
                  if (!window.confirm(`"${pick}" passa a contar como "${row.name}" neste ranking. Continuar?`)) return;
                  await onMerge(pick, row.name);
                  setPick("");
                }}
              >
                Juntar
              </button>
            </div>
          ) : (
            <p className="hint">{mergeHint}</p>
          )}
        </section>
      </div>
    </Sheet>
  );
}

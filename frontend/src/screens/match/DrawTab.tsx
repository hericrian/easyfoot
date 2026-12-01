import { useMemo, useState } from "react";
import { go, useStore } from "../../app/store";
import { useAccount } from "../../app/account";
import type { DrawRecord, Match } from "../../types";
import { suggestedTeamCount, type BalanceMode } from "../../lib/draw";
import { DRAW_MS, applyDrawResult, computeDraw, drawRecord } from "../../lib/liveDraw";
import { cancelLiveDraw, scheduleLiveDraw } from "../../lib/publicLink";
import { resolvePlayer, strengthByKey } from "../../lib/ranking";
import { prefsOf } from "../../lib/store";
import { schedulePush } from "../../lib/push";
import { SITE_URL, shareText, whatsappUrl } from "../../lib/share";
import { formatDate, plural, uid } from "../../lib/util";
import { DrawCountdown, DrawShow } from "../../components/DrawShow";
import { Empty, GkBadge, Stepper, Swatch } from "../../components/ui";
import { IconList, IconShare, IconShuffle } from "../../components/icons";

function isoLocal(ms: number): string {
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function whenLabel(ms: number): string {
  const d = new Date(ms);
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return `${formatDate(iso)} às ${d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`;
}

export function drawText(m: Match, r: DrawRecord): string {
  const teams = r.teams.map((t) => `*${t.name}*\n${t.players.map((p) => `${p.gk ? "🧤" : "▪️"} ${p.name}`).join("\n") || "—"}`).join("\n\n");
  const reserves = r.list.filter((e) => e.reserve).map((e) => e.name);
  const link = m.publicLink ? `${SITE_URL}/p/${m.id}` : SITE_URL;
  return `🎲 *Sorteio · ${m.title || "Pelada"}*\nSorteado em ${whenLabel(r.at)}\n\n${teams}${reserves.length ? `\n\n*Reservas*\n${reserves.join(", ")}` : ""}\n\n${link}`;
}

/** Força por nome (0..1) para o servidor equilibrar o sorteio ao vivo. */
function scoresByName(m: Match, mode: BalanceMode, strength: Map<string, number>, ratings: Record<string, number>, keyOf: (n: string) => string) {
  if (mode === "none") return null;
  const out: Record<string, number> = {};
  for (const e of m.entries) {
    const k = keyOf(e.name);
    const r = strength.get(k);
    const l = ratings[k] ? (ratings[k] - 1) / 4 : undefined;
    const parts = (mode === "ranking" ? [r] : mode === "level" ? [l] : [r, l]).filter((x): x is number => x !== undefined);
    if (parts.length) out[k] = parts.reduce((a, b) => a + b, 0) / parts.length;
  }
  return out;
}

/** Aba "Sorteio": sortear agora ou agendar ao vivo, animação do dado e o registro do sorteio do dia. */
export function DrawTab({ match, offset }: { match: Match; offset: number }) {
  const { db, updateMatch, toast } = useStore();
  const { account } = useAccount();
  const prefs = prefsOf(db);
  const active = match.entries.filter((e) => !e.reserve);
  const [teamCount, setTeamCount] = useState(() => (match.teams.length >= 2 ? match.teams.length : suggestedTeamCount(match.entries)));
  const [balance, setBalance] = useState<BalanceMode>("none");
  const [when, setWhen] = useState(() => {
    const start = match.date && match.time ? new Date(`${match.date}T${match.time}`).getTime() - 10 * 60_000 : Date.now() + 30 * 60_000;
    return isoLocal(Math.max(start, Date.now() + 5 * 60_000));
  });
  const [busy, setBusy] = useState(false);
  const [replayAt, setReplayAt] = useState<number | null>(null);

  const strength = useMemo(() => strengthByKey(db.matches, prefs.aliases), [db.matches, prefs.aliases]);
  const keyOf = (n: string) => resolvePlayer(n, prefs.aliases).key;
  const live = !!match.publicLink && !!account;
  const draws = [...(match.draws ?? [])].reverse();
  const latest = draws[0];
  const now = Date.now() + offset;
  const scheduled = match.scheduledDraw;
  const startAt = replayAt ?? latest?.at ?? 0;
  const playing = latest && now - startAt < DRAW_MS + 1500 ? latest : null;

  const drawNow = async () => {
    if (active.length < 2) return toast("Adicione pelo menos 2 confirmados na lista.");
    const scores = scoresByName(match, balance, strength, prefs.ratings, keyOf);
    if (live) {
      // Ao vivo pelo link: contagem de 5 s e todo mundo vê o mesmo dado girando
      setBusy(true);
      try {
        const r = await scheduleLiveDraw(match.id, Date.now() + offset + 5_000, teamCount, scores);
        updateMatch(match.id, (m) => ({ ...m, scheduledDraw: { revealAt: r.revealAt, teamCount } }));
      } catch (err) {
        toast((err as Error).message);
      } finally {
        setBusy(false);
      }
      return;
    }
    const list = match.entries.map((e) => ({ name: e.name, gk: e.gk, reserve: e.reserve }));
    const result = computeDraw(list, teamCount, scores, uid());
    const at = Date.now();
    setReplayAt(null);
    updateMatch(match.id, (m) => ({ ...m, ...applyDrawResult(m, result), draws: [...(m.draws ?? []), drawRecord(result, at, "local")] }));
  };

  const schedule = async () => {
    const revealAt = new Date(when).getTime();
    if (!Number.isFinite(revealAt) || revealAt < Date.now() + 30_000) return toast("Escolha um horário daqui a pelo menos 1 minuto.");
    setBusy(true);
    try {
      const r = await scheduleLiveDraw(match.id, revealAt + offset, teamCount, scoresByName(match, balance, strength, prefs.ratings, keyOf));
      updateMatch(match.id, (m) => ({ ...m, scheduledDraw: { revealAt: r.revealAt, teamCount } }));
      void schedulePush(`draw:${match.id}`, [
        {
          at: revealAt - 60_000,
          title: "Sorteio ao vivo em 1 minuto",
          body: `${match.title || "Pelada"}: abra para ver o dado girando.`,
          url: `/#/partida/${match.id}/sorteio`,
          tag: `draw-${match.id}`,
        },
      ]);
      toast(`Sorteio agendado para ${whenLabel(revealAt)}.`);
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (!window.confirm("Cancelar o sorteio agendado?")) return;
    await cancelLiveDraw(match.id);
    void schedulePush(`draw:${match.id}`, []);
    updateMatch(match.id, (m) => ({ ...m, scheduledDraw: null }));
    toast("Sorteio cancelado.");
  };

  if (match.entries.length === 0) {
    return (
      <Empty icon={<IconList size={40} />} title="Monte a lista primeiro">
        <p className="muted">O sorteio usa os confirmados da lista (reservas ficam de fora).</p>
        <a className="btn primary" href={`#/partida/${match.id}/lista`}>
          Ir para a lista
        </a>
      </Empty>
    );
  }

  return (
    <div className="stack">
      {scheduled ? (
        <>
          <DrawCountdown revealAt={scheduled.revealAt} offset={offset} names={active.map((e) => e.name)} />
          {scheduled.revealAt > now && (
            <button type="button" className="btn danger-text block" onClick={() => void cancel()}>
              Cancelar sorteio agendado
            </button>
          )}
        </>
      ) : playing ? (
        <DrawShow key={`${playing.id}-${startAt}`} result={playing} startAt={startAt} offset={offset} />
      ) : null}

      {!scheduled && (
        <div className="card">
          <h2>{latest ? "Novo sorteio" : "Sortear os times"}</h2>
          <div className="setting">
            <div>
              <strong>Número de times</strong>
              <small className="muted">
                {plural(active.length, "confirmado", "confirmados")} · {plural(active.filter((e) => e.gk).length, "goleiro", "goleiros")}
              </small>
            </div>
            <Stepper value={teamCount} onChange={setTeamCount} min={2} max={Math.max(2, Math.min(8, Math.floor(active.length / 2)))} label="número de times" />
          </div>
          <div className="setting">
            <div>
              <strong>Equilibrar por</strong>
              <small className="muted">Ranking e/ou nível dado na aba Times</small>
            </div>
            <select value={balance} onChange={(e) => setBalance(e.target.value as BalanceMode)} aria-label="Critério de equilíbrio">
              <option value="none">Sorteio puro</option>
              <option value="ranking">Ranking</option>
              <option value="level">Nível</option>
              <option value="both">Ranking + nível</option>
            </select>
          </div>
          <button type="button" className="btn primary lg block" disabled={busy} onClick={() => void drawNow()}>
            <IconShuffle size={20} /> {live ? "Sortear agora, ao vivo" : "Sortear agora"}
          </button>
          <div className="setting">
            <div>
              <strong>Agendar sorteio ao vivo</strong>
              <small className="muted">
                {live
                  ? "Na hora marcada, quem estiver com o link vê o dado girando junto. Quem confirmar até lá entra no sorteio."
                  : "Para agendar e todo mundo assistir, ative o link da partida (ícone de corrente no topo) com sua conta Google."}
              </small>
            </div>
          </div>
          <div className="schedule-row">
            <input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} disabled={!live} aria-label="Data e hora do sorteio" />
            <button type="button" className="btn" disabled={!live || busy} onClick={() => void schedule()}>
              Agendar
            </button>
          </div>
        </div>
      )}

      {draws.length > 0 && (
        <section className="group">
          <h2 className="group-title">Sorteio do dia</h2>
          <div className="stack">
            {draws.map((r, i) => {
              const confirmed = r.list.filter((e) => !e.reserve);
              const reserves = r.list.filter((e) => e.reserve);
              return (
                <article key={r.id} className="card draw-record">
                  <div>
                    <p className="eyebrow">{i === 0 ? "Último sorteio" : "Sorteio anterior"}</p>
                    <strong>Sorteado em {whenLabel(r.at)}</strong>
                    <small className="muted">{r.mode === "live" ? " · ao vivo pelo link" : " · neste aparelho"}</small>
                  </div>
                  <div className="draw-teams">
                    {r.teams.map((t, ti) => (
                      <div key={t.name + ti} className="draw-team">
                        <header>
                          <Swatch color={t.color} />
                          <strong>{t.name}</strong>
                          <span className="muted">{t.players.length}</span>
                        </header>
                        <ul>
                          {t.players.map((p) => (
                            <li key={p.name}>
                              {p.gk && <GkBadge />} {p.name}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                  <details>
                    <summary>
                      Lista completa · {plural(confirmed.length, "confirmado", "confirmados")}
                      {reserves.length ? ` · ${plural(reserves.length, "reserva", "reservas")}` : ""}
                    </summary>
                    <ol className="draw-list">
                      {confirmed.map((e) => (
                        <li key={e.name}>
                          {e.name}
                          {e.gk ? " 🧤" : ""}
                        </li>
                      ))}
                    </ol>
                    {reserves.length > 0 && <p className="hint">Reservas: {reserves.map((e) => e.name).join(", ")}</p>}
                  </details>
                  <div className="row wrap">
                    <button
                      type="button"
                      className="btn sm"
                      onClick={async () => {
                        const res = await shareText(drawText(match, r));
                        if (res === "copied") toast("Sorteio copiado.");
                      }}
                    >
                      <IconShare size={16} /> Compartilhar
                    </button>
                    <a className="btn sm whatsapp" href={whatsappUrl(drawText(match, r))} target="_blank" rel="noopener noreferrer">
                      WhatsApp
                    </a>
                    {i === 0 && (
                      <>
                        <button type="button" className="btn sm ghost" onClick={() => setReplayAt(Date.now() + offset)}>
                          Ver animação de novo
                        </button>
                        <button type="button" className="btn sm ghost" onClick={() => go(`/partida/${match.id}/times`)}>
                          Ajustar times
                        </button>
                      </>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

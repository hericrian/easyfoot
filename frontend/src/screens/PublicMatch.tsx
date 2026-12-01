import { useEffect, useRef, useState, type FormEvent } from "react";
import { useStore } from "../app/store";
import type { PublicMatchResponse } from "../lib/publicTypes";
import { cancelPresence, confirmPresence, fetchPublic, myRsvp, publicElapsed } from "../lib/publicLink";
import { clock } from "../lib/live";
import { hourLabel } from "../lib/slots";
import { formatDate, nameKey, plural } from "../lib/util";
import { Empty, GkBadge, Swatch } from "../components/ui";
import { IconGlove, IconLink, IconPin } from "../components/icons";
import { mapsUrl } from "../lib/payments";
import { DRAW_MS } from "../lib/liveDraw";
import { DrawCountdown, DrawShow } from "../components/DrawShow";

/** Página aberta pelo link público: lista, confirmação de presença, times, placar ao vivo e resultados. */
export function PublicMatch({ id }: { id: string }) {
  const { toast } = useStore();
  const [data, setData] = useState<PublicMatchResponse | null>(null);
  const [fetchedAt, setFetchedAt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const [name, setName] = useState("");
  const [gk, setGk] = useState(false);
  const [honey, setHoney] = useState("");
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState(() => myRsvp(id));
  const [offset, setOffset] = useState(0);
  const dataRef = useRef<PublicMatchResponse | null>(null);
  const offsetRef = useRef(0);

  const load = async () => {
    try {
      const t0 = Date.now();
      const r = await fetchPublic(id);
      dataRef.current = r;
      offsetRef.current = r.serverNow - Math.round((t0 + Date.now()) / 2);
      setOffset(offsetRef.current);
      setData(r);
      setFetchedAt(Date.now());
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  // Atualiza sozinho: a cada 30 s, 8 s com jogo ao vivo e ~1 s perto do sorteio ao vivo
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const loop = async () => {
      if (document.visibilityState === "visible" || !dataRef.current) await load();
      if (!alive) return;
      const d = dataRef.current;
      const left = d?.draw && !d.draw.result ? d.draw.revealAt - (Date.now() + offsetRef.current) : Infinity;
      const wait = left < 90_000 ? (left > 3_000 ? Math.min(left - 1_500, 5_000) : 700) : d?.match.live ? 8_000 : 30_000;
      timer = setTimeout(loop, Math.max(500, wait));
    };
    void loop();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [id]);

  // Relógio do jogo ao vivo
  useEffect(() => {
    if (!data?.match.live?.running) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [data?.match.live?.running]);

  if (error && !data) {
    return (
      <section className="panel">
        <Empty icon={<IconLink size={40} />} title="Link indisponível">
          <p className="muted">{error}</p>
          <a className="btn primary" href="/">
            Abrir o EasyFoot
          </a>
        </Empty>
      </section>
    );
  }
  if (!data) {
    return (
      <section className="panel">
        <div className="skeleton" />
        <div className="skeleton short" />
      </section>
    );
  }

  const m = data.match;
  const live = m.live;
  const draw = data.draw;
  const serverNow = Date.now() + offset;
  // Times do sorteio ao vivo valem até o organizador publicar uma alteração depois dele
  const teams = draw?.result && data.updatedAt < draw.revealAt + 2_000 ? draw.result.teams : m.teams;
  const showCountdown = !!draw && !draw.result && draw.revealAt > serverNow - 120_000;
  const showDraw = !!draw?.result && serverNow - draw.revealAt < DRAW_MS + 30 * 60_000;
  const confirmed = m.entries.filter((e) => !e.reserve);
  const reserves = m.entries.filter((e) => e.reserve);
  const listKeys = new Set(m.entries.map((e) => nameKey(e.name)));
  // Confirmações que o organizador ainda não puxou para a lista
  const pending = data.rsvps.filter((r) => !listKeys.has(nameKey(r.name)));
  const iAmIn = mine && data.rsvps.some((r) => r.id === mine.id);
  const when = [formatDate(m.date), m.time ? `${hourLabel(m.time)}${m.endTime ? ` às ${hourLabel(m.endTime)}` : ""}` : ""].filter(Boolean).join(" · ");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const n = name.trim().replace(/\s+/g, " ");
    if (n.length < 2) return;
    setBusy(true);
    try {
      await confirmPresence(id, n, gk, honey);
      setMine(myRsvp(id));
      setName("");
      toast("Presença confirmada!");
      await load();
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    if (!window.confirm("Cancelar sua presença?")) return;
    try {
      await cancelPresence(id);
      setMine(null);
      toast("Presença cancelada.");
      await load();
    } catch (err) {
      toast((err as Error).message);
    }
  };

  const elapsed = publicElapsed(data, fetchedAt, now);
  const remaining = live?.durationSec ? live.durationSec * 1000 - elapsed : null;

  return (
    <section className="panel public">
      <header className="page-head">
        <div>
          <p className="eyebrow">{[when, m.location].filter(Boolean).join(" · ") || "Partida"}</p>
          <h1>{m.title}</h1>
        </div>
      </header>
      {m.address && (
        <a className="address-link" href={mapsUrl(m.address)} target="_blank" rel="noopener noreferrer">
          <IconPin size={16} /> {m.address}
        </a>
      )}

      {showCountdown && draw && <DrawCountdown revealAt={draw.revealAt} offset={offset} names={[...confirmed.map((e) => e.name), ...pending.map((r) => r.name)]} />}
      {showDraw && draw?.result && <DrawShow result={draw.result} startAt={draw.revealAt} offset={offset} />}

      {live && (
        <div className="public-live" aria-live="polite">
          <span className="live-pill">
            <span className="dot" aria-hidden /> {live.running ? "Ao vivo" : "Pausado"}
          </span>
          <div className="scoreline">
            <span className="team-label">
              <Swatch color={live.a.color} />
              {live.a.name}
            </span>
            <strong className="score">
              {live.a.score}
              <small>×</small>
              {live.b.score}
            </strong>
            <span className="team-label right">
              {live.b.name}
              <Swatch color={live.b.color} />
            </span>
          </div>
          <p className="center muted">{remaining !== null ? (remaining >= 0 ? `Faltam ${clock(remaining)}` : `Acréscimo ${clock(remaining, true)}`) : clock(elapsed)}</p>
        </div>
      )}

      {(data.rsvpOpen || iAmIn) && (
        <div className="card">
          <h2>Vai jogar?</h2>
          {iAmIn ? (
            <div className="row wrap">
              <p className="grow">
                Você confirmou como <strong>{mine!.name}</strong>.
              </p>
              <button type="button" className="btn sm danger-text" onClick={() => void cancel()}>
                Cancelar presença
              </button>
            </div>
          ) : (
            <form className="rsvp-form" onSubmit={submit}>
              <button type="button" className="toggle gk" aria-pressed={gk} aria-label="Sou goleiro" title="Goleiro" onClick={() => setGk((v) => !v)}>
                <IconGlove size={19} />
              </button>
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Seu nome" maxLength={40} aria-label="Seu nome" autoComplete="name" />
              <input className="honey" tabIndex={-1} autoComplete="off" value={honey} onChange={(e) => setHoney(e.target.value)} aria-hidden="true" />
              <button type="submit" className="btn primary sm" disabled={busy || name.trim().length < 2}>
                {busy ? "…" : "Confirmar"}
              </button>
            </form>
          )}
          {data.maxPlayers > 0 && (
            <p className="hint">
              {data.maxPlayers} vagas · depois disso, quem confirmar fica na reserva.
            </p>
          )}
        </div>
      )}

      {teams.length > 0 && !showDraw && (
        <section className="group">
          <h2 className="group-title">Times</h2>
          <div className="teams">
            {teams.map((t) => (
              <article key={t.name + t.color} className="team">
                <header>
                  <Swatch color={t.color} />
                  <strong className="grow">{t.name}</strong>
                  <span className="muted">{t.players.length}</span>
                </header>
                <ul className="players">
                  {t.players.map((p) => (
                    <li key={p.name}>
                      <span className="player static">
                        {p.gk && <GkBadge />}
                        {p.name}
                      </span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>
      )}

      {m.games.length > 0 && (
        <section className="group">
          <h2 className="group-title">Jogos</h2>
          <ul className="games">
            {[...m.games].reverse().map((g, i) => (
              <li key={`${g.at}-${i}`} className="game">
                <div className="game-top">
                  <span className="eyebrow">
                    Jogo {m.games.length - i}
                    {g.durationMs ? ` · ${clock(g.durationMs)}` : ""}
                  </span>
                </div>
                <div className="scoreline">
                  <span className="team-label">
                    <Swatch color={g.a.color} />
                    {g.a.name}
                  </span>
                  <strong className="score">
                    {g.a.score}
                    <small>×</small>
                    {g.b.score}
                  </strong>
                  <span className="team-label right">
                    {g.b.name}
                    <Swatch color={g.b.color} />
                  </span>
                </div>
                {[...g.a.scorers, ...g.b.scorers].length > 0 && (
                  <p className="scorers">
                    {[...g.a.scorers, ...g.b.scorers]
                      .map((p) => {
                        const parts = [];
                        if (p.goals) parts.push(`${p.goals} ${p.goals > 1 ? "gols" : "gol"}`);
                        if (p.assists) parts.push(`${p.assists} assist.`);
                        return `${p.name} (${parts.join(", ")})`;
                      })
                      .join(" · ")}
                  </p>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="group">
        <div className="group-head">
          <h2 className="group-title">Lista</h2>
          <span className="footnote">{plural(confirmed.length + pending.length, "confirmado", "confirmados")}</span>
        </div>
        {confirmed.length + pending.length === 0 ? (
          <p className="muted">Ninguém confirmou ainda.</p>
        ) : (
          <ol className="list inset public-list">
            {confirmed.map((e) => (
              <li key={e.name} className="row-item">
                <span className="grow inline">
                  {e.gk && <GkBadge />} {e.name}
                </span>
              </li>
            ))}
            {pending.map((r) => (
              <li key={r.id} className="row-item">
                <span className="grow inline">
                  {r.gk && <GkBadge />} {r.name}
                </span>
                <small className="muted">pelo link</small>
              </li>
            ))}
          </ol>
        )}
        {reserves.length > 0 && (
          <p className="hint">
            <strong>Reservas:</strong> {reserves.map((e) => e.name).join(", ")}
          </p>
        )}
      </section>

      <a className="btn ghost block" href="/">
        Organize sua pelada no EasyFoot
      </a>
    </section>
  );
}

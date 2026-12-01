import { useEffect, useMemo, useRef, useState } from "react";
import type { DrawResult } from "../lib/publicTypes";
import { DRAW_MS } from "../lib/liveDraw";
import { GkBadge, Swatch } from "./ui";

const SPIN_MS = 2_500;
const ROW = 46; // altura de cada nome no cilindro (px)

/** Relógio que anda junto com o do servidor (`offset` = servidor − aparelho). */
export function useServerNow(offset = 0, active = true, every = 100): number {
  const [now, setNow] = useState(() => Date.now() + offset);
  useEffect(() => {
    setNow(Date.now() + offset);
    if (!active) return;
    const t = setInterval(() => setNow(Date.now() + offset), every);
    return () => clearInterval(t);
  }, [offset, active, every]);
  return now;
}

/**
 * Cilindro giratório com o nome de todos os jogadores (como o rolo de um caça-níquel).
 * O raio cresce com a quantidade de nomes, então cabe a lista inteira.
 * - `mode="spin"`: gira rápido embaralhando;
 * - `mode="idle"`: gira devagar (esperando o sorteio);
 * - `mode="stop"`: para no nome `target` (que fica destacado), sempre andando para a frente.
 */
export function NameReel({ names, mode, target, turns = 0 }: { names: string[]; mode: "spin" | "idle" | "stop"; target?: number; turns?: number }) {
  // Com poucos nomes, repete para o cilindro ficar redondo
  const faces = useMemo(() => {
    if (!names.length) return ["?"];
    const out = [...names];
    while (out.length < 10) out.push(...names);
    return out;
  }, [names]);
  const n = faces.length;
  const step = 360 / n;
  const radius = Math.round(ROW / 2 / Math.tan(Math.PI / n));
  const idx = target === undefined ? 0 : target % names.length;
  const angle = -(turns * 360 + idx * step);

  return (
    <div className={`reel ${mode}`} aria-hidden>
      <div className="reel-window">
        <div
          className="reel-drum"
          style={{
            transform: mode === "stop" ? `translateZ(${-radius}px) rotateX(${angle}deg)` : undefined,
            ["--r" as string]: `${-radius}px`,
          }}
        >
          {faces.map((name, i) => (
            <span
              key={i}
              className={`reel-face${mode === "stop" && i % names.length === idx && i < names.length ? " hit" : ""}`}
              style={{ transform: `rotateX(${i * step}deg) translateZ(${radius}px)` }}
            >
              {name}
            </span>
          ))}
        </div>
      </div>
      <span className="reel-marker left" />
      <span className="reel-marker right" />
    </div>
  );
}

/**
 * Animação do sorteio (≈10 s): o cilindro com todos os nomes gira embaralhando, depois para
 * em cada jogador sorteado, que "cai" no seu time, um por vez. Quem abre no meio entra no
 * ponto certo da animação.
 */
export function DrawShow({ result, startAt, offset = 0, onDone }: { result: DrawResult; startAt: number; offset?: number; onDone?: () => void }) {
  const done0 = Date.now() + offset - startAt >= DRAW_MS;
  const now = useServerNow(offset, !done0, 80);
  const t = now - startAt;
  const done = t >= DRAW_MS;
  const fired = useRef(false);

  // Ordem de revelação: um de cada time por vez
  const order = useMemo(() => {
    const out: { team: number; name: string; gk: boolean }[] = [];
    const max = Math.max(0, ...result.teams.map((x) => x.players.length));
    for (let i = 0; i < max; i++) result.teams.forEach((team, ti) => team.players[i] && out.push({ team: ti, ...team.players[i] }));
    return out;
  }, [result]);
  const names = useMemo(() => order.map((o) => o.name), [order]);

  const per = order.length ? (DRAW_MS - SPIN_MS) / order.length : DRAW_MS;
  const revealed = done ? order.length : t < SPIN_MS ? 0 : Math.min(order.length, Math.floor((t - SPIN_MS) / per) + 1);
  const current = revealed > 0 ? order[revealed - 1] : null;

  useEffect(() => {
    if (done && !fired.current) {
      fired.current = true;
      onDone?.();
    }
  }, [done, onDone]);

  const shown = new Set(order.slice(0, revealed).map((o) => `${o.team}:${o.name}`));

  return (
    <div className="draw-show" aria-live="polite">
      <NameReel names={names} mode={t < SPIN_MS || !current ? "spin" : "stop"} target={revealed - 1} turns={revealed} />
      <p className="draw-caption">
        {done ? (
          <strong>Sorteio concluído!</strong>
        ) : t < SPIN_MS ? (
          "Embaralhando os nomes…"
        ) : current ? (
          <>
            <strong>{current.name}</strong> → {result.teams[current.team].name}
          </>
        ) : (
          "…"
        )}
      </p>
      <div className="draw-progress" aria-hidden>
        <span style={{ transform: `scaleX(${Math.min(1, Math.max(0, t / DRAW_MS))})` }} />
      </div>
      <div className="draw-teams">
        {result.teams.map((team, ti) => (
          <article key={team.name + ti} className="draw-team">
            <header>
              <Swatch color={team.color} />
              <strong>{team.name}</strong>
              <span className="muted">{team.players.filter((p) => shown.has(`${ti}:${p.name}`)).length}</span>
            </header>
            <ul>
              {team.players
                .filter((p) => shown.has(`${ti}:${p.name}`))
                .map((p) => (
                  <li key={p.name} className={current && current.name === p.name && !done ? "just-in" : ""}>
                    {p.gk && <GkBadge />} {p.name}
                  </li>
                ))}
            </ul>
          </article>
        ))}
      </div>
    </div>
  );
}

/** Contagem regressiva até o sorteio ao vivo, com o cilindro de nomes girando devagar. */
export function DrawCountdown({ revealAt, offset = 0, names = [] }: { revealAt: number; offset?: number; names?: string[] }) {
  const now = useServerNow(offset, true, 500);
  const left = Math.max(0, revealAt - now);
  const s = Math.floor(left / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  const when = new Date(revealAt - offset).toLocaleString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  return (
    <div className="draw-countdown" aria-live="off">
      <NameReel names={names.length ? names : ["?"]} mode={left === 0 ? "spin" : "idle"} />
      <small>Sorteio ao vivo · {when}</small>
      <strong className="draw-timer">{left === 0 ? "Sorteando…" : d > 0 ? `${d}d ${pad(h)}:${pad(m)}:${pad(sec)}` : h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${pad(m)}:${pad(sec)}`}</strong>
      <span className="muted">Todo mundo com o link vê os nomes girando na hora.</span>
    </div>
  );
}

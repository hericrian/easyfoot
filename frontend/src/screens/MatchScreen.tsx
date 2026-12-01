import { Suspense, lazy, useEffect, useRef, useState, type ReactNode } from "react";
import { go, useStore } from "../app/store";
import { Empty, Loading, Sheet } from "../components/ui";
import { IconLink, IconList, IconPencil, IconPin, IconShirt, IconShuffle, IconTrophy, IconWhistle } from "../components/icons";
import { applyDrawResult, drawRecord } from "../lib/liveDraw";
const DrawTab = lazy(() => import("./match/DrawTab").then((m) => ({ default: m.DrawTab })));
import { PublicLinkSheet } from "../components/PublicLinkSheet";
import { fetchPublic, forgetPublished, mergeRsvps, unpublishMatch } from "../lib/publicLink";
import { markDeleted } from "../lib/sync";
import { prefsOf } from "../lib/store";
import { plural } from "../lib/util";
import { mapsUrl } from "../lib/payments";
import type { Match } from "../types";
import { formatDate } from "../lib/util";
import { hourLabel } from "../lib/slots";
import { scheduleMatchReminders, schedulePush } from "../lib/push";
import { deleteSharedGame } from "../lib/cloud";
import { MatchInfoFields, type MatchInfo } from "./NewMatch";
import { ListTab } from "./match/ListTab";
import { TeamsTab } from "./match/TeamsTab";
import { GamesTab } from "./match/GamesTab";
const LiveTab = lazy(() => import("./match/Live").then((m) => ({ default: m.LiveTab })));

const TABS: [string, string, ReactNode][] = [
  ["lista", "Lista", <IconList key="l" size={18} />],
  ["times", "Times", <IconShirt key="t" size={18} />],
  ["sorteio", "Sorteio", <IconShuffle key="s" size={18} />],
  ["ao-vivo", "Ao vivo", <IconWhistle key="v" size={18} />],
  ["jogos", "Jogos", <IconTrophy key="j" size={18} />],
];

/** Puxa as confirmações feitas pelo link público enquanto a partida está aberta. */
function useRsvpPull(match: Match | undefined) {
  const { updateMatch, toast } = useStore();
  const ref = useRef(match);
  ref.current = match;
  const active = !!match?.publicLink;
  const id = match?.id;
  useEffect(() => {
    if (!active || !id) return;
    let alive = true;
    const pull = async () => {
      try {
        const r = await fetchPublic(id);
        const m = ref.current;
        if (!alive || !m) return;
        const merged = mergeRsvps(m, r.rsvps);
        if (!merged.added && !merged.removed && merged.entries.every((e, i) => e.rsvpId === m.entries[i]?.rsvpId)) return;
        updateMatch(id, (cur) => {
          const next = mergeRsvps(cur, r.rsvps);
          const ids = new Set(next.entries.map((e) => e.id));
          return { ...cur, entries: next.entries, teams: cur.teams.map((t) => ({ ...t, playerIds: t.playerIds.filter((p) => ids.has(p)) })) };
        });
        if (merged.added) toast(`${plural(merged.added, "confirmação nova", "confirmações novas")} pelo link.`);
        if (merged.removed) toast(`${plural(merged.removed, "pessoa cancelou", "pessoas cancelaram")} pelo link.`);
      } catch {
        /* offline ou link removido */
      }
    };
    void pull();
    const t = setInterval(() => document.visibilityState === "visible" && void pull(), 30_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [active, id, updateMatch, toast]);
}

/**
 * Sorteio ao vivo agendado: acompanha o servidor (mais rápido perto da hora) e, quando o
 * resultado sai, monta os times e registra o sorteio do dia. Devolve a diferença de relógio.
 */
function useLiveDraw(match: Match | undefined): number {
  const { updateMatch, toast } = useStore();
  const [offset, setOffset] = useState(0);
  const offsetRef = useRef(0);
  const id = match?.id;
  const sched = match?.scheduledDraw ?? null;
  const revealAt = sched?.revealAt;
  const teamCount = sched?.teamCount ?? 2;
  useEffect(() => {
    if (!id || !revealAt) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      try {
        const t0 = Date.now();
        const r = await fetchPublic(id);
        if (!alive) return;
        offsetRef.current = r.serverNow - Math.round((t0 + Date.now()) / 2);
        setOffset(offsetRef.current);
        const d = r.draw;
        if (!d) {
          updateMatch(id, (m) => ({ ...m, scheduledDraw: null })); // cancelado em outro aparelho
          return;
        }
        if (d.revealAt !== revealAt && !d.result) {
          updateMatch(id, (m) => ({ ...m, scheduledDraw: { revealAt: d.revealAt, teamCount: d.teamCount } }));
          return;
        }
        if (d.result) {
          const result = d.result;
          updateMatch(id, (m) => ({
            ...m,
            ...applyDrawResult(m, result),
            draws: [...(m.draws ?? []), drawRecord(result, d.revealAt, "live")],
            scheduledDraw: null,
          }));
          if (Date.now() + offsetRef.current - d.revealAt > 15_000) toast("O sorteio agendado aconteceu. Os times já estão montados.");
          return;
        }
      } catch {
        /* offline: tenta de novo */
      }
      const left = revealAt - (Date.now() + offsetRef.current);
      timer = setTimeout(tick, left > 120_000 ? 30_000 : left > 4_000 ? Math.min(left - 2_000, 10_000) : 700);
    };
    void tick();
    return () => {
      alive = false;
      if (timer) clearTimeout(timer);
    };
  }, [id, revealAt, teamCount, updateMatch, toast]);
  return offset;
}

export function MatchScreen({ id, tab }: { id: string; tab?: string }) {
  const { db, updateMatch, setDb, toast } = useStore();
  const match = db.matches.find((m) => m.id === id);
  const [editing, setEditing] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  useRsvpPull(match);
  const offset = useLiveDraw(match);
  const [draft, setDraft] = useState<MatchInfo>({ title: "", location: "", date: "", time: "" });

  if (!match) {
    return (
      <section className="panel">
        <Empty icon={<IconList size={40} />} title="Partida não encontrada">
          <p className="muted">Ela pode ter sido apagada ou está em outro aparelho.</p>
          <a className="btn primary" href="#/">
            Voltar às partidas
          </a>
        </Empty>
      </section>
    );
  }

  const court = prefsOf(db).courts.find((c) => c.id === match.courtId);
  const fallback = match.live ? "ao-vivo" : match.scheduledDraw ? "sorteio" : "lista";
  const current = TABS.find(([k]) => k === tab)?.[0] ?? fallback;
  const counts: Record<string, number> = {
    lista: match.entries.filter((e) => !e.reserve).length,
    times: match.teams.length,
    jogos: match.games.length,
    sorteio: match.draws?.length ?? 0,
  };

  const openEdit = () => {
    setDraft({ title: match.title, location: match.location, date: match.date, time: match.time, endTime: match.endTime ?? "", courtId: match.courtId, price: match.price });
    setEditing(true);
  };

  const remove = () => {
    if (!window.confirm(`Apagar "${match.title}"? Os jogos dela saem do ranking.`)) return;
    setDb((d) => ({ ...d, matches: d.matches.filter((m) => m.id !== id) }));
    markDeleted(id);
    if (match.publicLink) {
      void unpublishMatch(id);
      forgetPublished(id);
    }
    match.games.forEach((g) => void deleteSharedGame(g.id));
    void schedulePush(`match:${id}`, []);
    toast("Partida apagada.");
    go("/");
  };

  return (
    <section className="panel">
      <header className="page-head">
        <div>
          <p className="eyebrow">{[formatDate(match.date) + (match.time ? ` · ${hourLabel(match.time)}${match.endTime ? ` às ${hourLabel(match.endTime)}` : ""}` : ""), match.location].filter(Boolean).join(" · ") || "Sem data definida"}</p>
          <h1>{match.title || "Pelada"}</h1>
        </div>
        <div className="head-actions">
          <button type="button" className={`icon-btn${match.publicLink ? " on" : ""}`} aria-label="Link público da partida" onClick={() => setLinkOpen(true)}>
            <IconLink size={18} />
          </button>
          <button type="button" className="icon-btn" aria-label="Editar partida" onClick={openEdit}>
            <IconPencil size={18} />
          </button>
        </div>
      </header>
      {court?.address && (
        <a className="address-link" href={mapsUrl(court.address)} target="_blank" rel="noopener noreferrer">
          <IconPin size={16} /> {court.address}
        </a>
      )}

      <nav className="segmented tabs" aria-label="Etapas da partida">
        {TABS.map(([k, label, icon]) => (
          <a key={k} href={`#/partida/${id}/${k}`} aria-current={current === k ? "page" : undefined}>
            {k === "ao-vivo" && match.live ? <span className="live-dot static" aria-label="ao vivo" /> : icon}
            <span>{label}</span>
            {counts[k] > 0 && <span className="tab-count">{counts[k]}</span>}
          </a>
        ))}
      </nav>

      {current === "lista" && <ListTab match={match} />}
      {current === "times" && <TeamsTab match={match} />}
      {current === "sorteio" && (
        <Suspense fallback={<Loading />}>
          <DrawTab match={match} offset={offset} />
        </Suspense>
      )}
      {current === "ao-vivo" && (
        <Suspense fallback={<Loading />}>
          <LiveTab match={match} />
        </Suspense>
      )}
      {current === "jogos" && <GamesTab match={match} />}

      <PublicLinkSheet match={match} open={linkOpen} onClose={() => setLinkOpen(false)} />

      <Sheet open={editing} onClose={() => setEditing(false)} title="Editar partida">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            updateMatch(id, (m) => ({ ...m, ...draft, title: draft.title.trim() || "Pelada", location: draft.location.trim() }));
            scheduleMatchReminders({ ...match, ...draft, title: draft.title.trim() || "Pelada", location: draft.location.trim() });
            setEditing(false);
            toast("Partida atualizada.");
          }}
        >
          <MatchInfoFields value={draft} onChange={setDraft} />
          <button type="submit" className="btn primary lg block">
            Salvar
          </button>
          <button type="button" className="btn danger-text block" onClick={remove}>
            Apagar partida
          </button>
        </form>
      </Sheet>
    </section>
  );
}

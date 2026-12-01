import { useState } from "react";
import { useStore } from "../app/store";
import { useAccount } from "../app/account";
import type { Match } from "../types";
import { prefsOf } from "../lib/store";
import { forgetPublished, publicUrl, publishMatch, unpublishMatch } from "../lib/publicLink";
import { copyText, shareText, whatsappUrl } from "../lib/share";
import { Sheet, Stepper } from "./ui";
import { IconCopy, IconShare } from "./icons";

/** Liga/desliga o link público da partida e a confirmação de presença por ele. */
export function PublicLinkSheet({ match, open, onClose }: { match: Match; open: boolean; onClose: () => void }) {
  const { db, updateMatch, toast } = useStore();
  const { account, openAccount } = useAccount();
  const [busy, setBusy] = useState(false);
  const url = publicUrl(match.id);
  const court = prefsOf(db).courts.find((c) => c.id === match.courtId);
  const rsvp = match.rsvp ?? { open: false, max: 0 };
  const inviteText = `⚽ *${match.title || "Pelada"}*\nConfirme sua presença e acompanhe times e placar:\n${url}`;

  const enable = async () => {
    setBusy(true);
    try {
      const next = { ...match, publicLink: true, rsvp: match.rsvp ?? { open: true, max: 0 } };
      await publishMatch(next, court);
      updateMatch(match.id, (m) => ({ ...m, publicLink: true, rsvp: m.rsvp ?? { open: true, max: 0 } }));
      toast("Link criado.");
    } catch (err) {
      toast((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    if (!window.confirm("Desativar o link? Quem tiver o endereço deixa de ver a partida e as confirmações pelo link são apagadas.")) return;
    setBusy(true);
    try {
      await unpublishMatch(match.id);
      forgetPublished(match.id);
      updateMatch(match.id, (m) => ({ ...m, publicLink: false, rsvp: m.rsvp ? { ...m.rsvp, open: false } : undefined, entries: m.entries.map(({ rsvpId: _r, ...e }) => e) }));
      toast("Link desativado.");
    } finally {
      setBusy(false);
    }
  };

  const setRsvp = (p: Partial<{ open: boolean; max: number }>) => updateMatch(match.id, (m) => ({ ...m, rsvp: { ...rsvp, ...p } }));

  return (
    <Sheet open={open} onClose={onClose} title="Link da partida">
      {!account ? (
        <div className="account-sheet">
          <p className="muted center">Entre com Google para criar um link que mostra os times, o placar ao vivo e os resultados, e recebe confirmações de presença.</p>
          <button type="button" className="btn primary lg block" onClick={openAccount}>
            Entrar
          </button>
        </div>
      ) : !match.publicLink ? (
        <div className="stack">
          <p className="muted">Quem abrir o link vê a lista, os times, o placar ao vivo e os resultados, e pode confirmar presença sem instalar nada. Valores e pagamentos não aparecem.</p>
          <button type="button" className="btn primary lg block" disabled={busy} onClick={() => void enable()}>
            {busy ? "Criando…" : "Criar link público"}
          </button>
        </div>
      ) : (
        <div className="stack">
          <div className="link-box">
            <code>{url}</code>
            <button
              type="button"
              className="icon-btn sm"
              aria-label="Copiar link"
              onClick={async () => toast((await copyText(url)) === "copied" ? "Link copiado." : "Não foi possível copiar.")}
            >
              <IconCopy size={17} />
            </button>
          </div>
          <div className="row wrap">
            <button
              type="button"
              className="btn primary"
              onClick={async () => {
                const r = await shareText(inviteText);
                if (r === "copied") toast("Convite copiado.");
              }}
            >
              <IconShare size={18} /> Compartilhar
            </button>
            <a className="btn whatsapp" href={whatsappUrl(inviteText)} target="_blank" rel="noopener noreferrer">
              Enviar no WhatsApp
            </a>
          </div>

          <label className="setting check">
            <div>
              <strong>Confirmação de presença</strong>
              <small className="muted">As confirmações entram na lista sozinhas enquanto a partida estiver aberta aqui.</small>
            </div>
            <input type="checkbox" checked={rsvp.open} onChange={(e) => setRsvp({ open: e.target.checked })} />
          </label>
          {rsvp.open && (
            <div className="setting">
              <div>
                <strong>Vagas</strong>
                <small className="muted">{rsvp.max ? `Depois de ${rsvp.max}, quem confirmar vira reserva` : "Sem limite"}</small>
              </div>
              <Stepper value={rsvp.max} min={0} max={60} label="vagas" onChange={(v) => setRsvp({ max: v })} />
            </div>
          )}
          <button type="button" className="btn danger-text block" disabled={busy} onClick={() => void disable()}>
            Desativar link
          </button>
        </div>
      )}
    </Sheet>
  );
}

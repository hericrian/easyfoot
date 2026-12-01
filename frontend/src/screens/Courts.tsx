import { useState, type FormEvent } from "react";
import { useStore } from "../app/store";
import type { Court } from "../types";
import { prefsOf } from "../lib/store";
import { brl, parseMoney } from "../lib/payments";
import { uid } from "../lib/util";
import { Empty, Sheet } from "../components/ui";
import { IconChevronRight, IconPin, IconPlus } from "../components/icons";

export function mapsUrl(address: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

type Draft = { id: string; name: string; address: string; price: string; pix: string };

export function Courts() {
  const { db, updatePrefs, toast } = useStore();
  const courts = prefsOf(db).courts;
  const [draft, setDraft] = useState<Draft | null>(null);
  const isNew = draft ? !courts.some((c) => c.id === draft.id) : false;

  const open = (c?: Court) =>
    setDraft(c ? { id: c.id, name: c.name, address: c.address, price: c.price ? String(c.price).replace(".", ",") : "", pix: c.pix ?? "" } : { id: uid(), name: "", address: "", price: "", pix: "" });

  const save = (e: FormEvent) => {
    e.preventDefault();
    if (!draft) return;
    const name = draft.name.trim();
    if (!name) {
      toast("Dê um nome para a quadra.");
      return;
    }
    const court: Court = { id: draft.id, name, address: draft.address.trim(), price: parseMoney(draft.price), pix: draft.pix.trim() || undefined };
    updatePrefs((p) => ({ ...p, courts: p.courts.some((c) => c.id === court.id) ? p.courts.map((c) => (c.id === court.id ? court : c)) : [...p.courts, court] }));
    toast(isNew ? "Quadra salva." : "Quadra atualizada.");
    setDraft(null);
  };

  const remove = () => {
    if (!draft || !window.confirm(`Apagar a quadra "${draft.name}"? As partidas continuam salvas.`)) return;
    updatePrefs((p) => ({ ...p, courts: p.courts.filter((c) => c.id !== draft.id) }));
    setDraft(null);
    toast("Quadra apagada.");
  };

  return (
    <section className="panel">
      <div className="section-head">
        <div>
          <p className="eyebrow">Cadastro</p>
          <h1>Quadras</h1>
        </div>
        <button type="button" className="btn sm primary" onClick={() => open()}>
          <IconPlus size={18} /> Nova
        </button>
      </div>
      <p className="muted">Salve endereço, valor do horário e chave Pix. Na hora de criar a partida é só escolher a quadra.</p>

      {courts.length === 0 ? (
        <Empty icon={<IconPin size={40} />} title="Nenhuma quadra ainda">
          <button type="button" className="btn primary" onClick={() => open()}>
            Cadastrar quadra
          </button>
        </Empty>
      ) : (
        <ul className="list inset">
          {courts.map((c) => (
            <li key={c.id}>
              <button type="button" className="row-item tappable" onClick={() => open(c)}>
                <span className="step-icon">
                  <IconPin size={20} />
                </span>
                <span className="grow">
                  <strong>{c.name}</strong>
                  <small>{[c.address, c.price ? `${brl(c.price)} o horário` : "", c.pix ? "Pix cadastrado" : ""].filter(Boolean).join(" · ") || "Sem detalhes"}</small>
                </span>
                <IconChevronRight size={18} className="chev" />
              </button>
            </li>
          ))}
        </ul>
      )}

      <Sheet open={!!draft} onClose={() => setDraft(null)} title={isNew ? "Nova quadra" : "Editar quadra"}>
        {draft && (
          <form onSubmit={save}>
            <div className="form-grid">
              <label className="field span-2">
                <span>Nome</span>
                <input value={draft.name} maxLength={80} onChange={(e) => setDraft({ ...draft, name: e.target.value })} placeholder="Arena Society, quadra 2" autoFocus />
              </label>
              <label className="field span-2">
                <span>Endereço</span>
                <input value={draft.address} maxLength={160} onChange={(e) => setDraft({ ...draft, address: e.target.value })} placeholder="Rua das Flores, 100 — Centro" />
              </label>
              <label className="field">
                <span>Valor do horário (R$)</span>
                <input inputMode="decimal" value={draft.price} maxLength={12} onChange={(e) => setDraft({ ...draft, price: e.target.value })} placeholder="200,00" />
              </label>
              <label className="field">
                <span>Chave Pix</span>
                <input value={draft.pix} maxLength={120} onChange={(e) => setDraft({ ...draft, pix: e.target.value })} placeholder="celular, e-mail ou chave" />
              </label>
            </div>
            {draft.address.trim() && (
              <a className="btn ghost block" href={mapsUrl(draft.address)} target="_blank" rel="noopener noreferrer">
                <IconPin size={18} /> Ver no mapa
              </a>
            )}
            <button type="submit" className="btn primary lg block">
              Salvar
            </button>
            {!isNew && (
              <button type="button" className="btn danger-text block" onClick={remove}>
                Apagar quadra
              </button>
            )}
          </form>
        )}
      </Sheet>
    </section>
  );
}

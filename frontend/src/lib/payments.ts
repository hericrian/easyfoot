import type { Court, Match } from "../types";
import { SITE_URL } from "./share";
import { formatDate } from "./util";

export function brl(v: number): string {
  return v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

/** Lê "120", "120,50" ou "R$ 1.200,00". */
export function parseMoney(text: string): number | undefined {
  const t = text.replace(/[^\d,.]/g, "");
  if (!t) return undefined;
  const normalized = t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t;
  const n = Number(normalized);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : undefined;
}

export type PaymentSummary = { players: number; paid: number; perPerson: number; collected: number; missing: number; pending: string[] };

/** Rateio do horário entre os confirmados (reservas não pagam). */
export function paymentSummary(m: Match): PaymentSummary | null {
  if (!m.price) return null;
  const active = m.entries.filter((e) => !e.reserve);
  if (!active.length) return { players: 0, paid: 0, perPerson: m.price, collected: 0, missing: m.price, pending: [] };
  const perPerson = Math.ceil((m.price / active.length) * 100) / 100;
  const paid = active.filter((e) => e.paid).length;
  const collected = Math.min(m.price, paid * perPerson);
  return {
    players: active.length,
    paid,
    perPerson,
    collected,
    missing: Math.max(0, Math.round((m.price - collected) * 100) / 100),
    pending: active.filter((e) => !e.paid).map((e) => e.name),
  };
}

/** Mensagem de cobrança para o grupo, com a chave Pix da quadra quando houver. */
export function chargeText(m: Match, court?: Court): string {
  const s = paymentSummary(m);
  if (!s) return "";
  const when = formatDate(m.date, m.time);
  const lines = [
    `💰 *${m.title || "Pelada"}*${when ? ` · ${when}` : ""}`,
    `Valor por pessoa: *${brl(s.perPerson)}* (${brl(m.price!)} ÷ ${s.players})`,
    "",
    s.pending.length ? `*Faltam pagar (${s.pending.length})*\n${s.pending.map((n) => `▫️ ${n}`).join("\n")}` : "✅ Todo mundo pagou!",
  ];
  if (s.pending.length && court?.pix) lines.push("", `Pix: ${court.pix}`);
  lines.push("", SITE_URL);
  return lines.join("\n");
}

/** Abre o endereço da quadra no Google Maps. */
export function mapsUrl(address: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;
}

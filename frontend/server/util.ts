// Utilitários das Functions: limpeza de entrada, códigos e leitura de JSON com limite.
import type { D1 } from "./env";

export const str = (v: unknown, max: number): string =>
  String(v ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .trim()
    .slice(0, max);

export const int = (v: unknown, max: number): number => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));

export const color = (v: unknown): string => (/^#[0-9a-fA-F]{6}$/.test(String(v)) ? String(v) : "#888888");

const CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** Código de convite curto, sem caracteres ambíguos (0/O, 1/I). */
export function randomCode(len = 6): string {
  const bytes = crypto.getRandomValues(new Uint8Array(len));
  return [...bytes].map((b) => CODE_CHARS[b % CODE_CHARS.length]).join("");
}

export function randomId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Lê o corpo como JSON; `null` se for grande demais ou inválido. */
export async function readJson<T>(req: Request, maxBytes: number): Promise<T | null> {
  const raw = await req.text();
  if (raw.length > maxBytes) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export type Role = "owner" | "member" | null;

export async function roleIn(db: D1, grp: string, uid: string): Promise<Role> {
  const row = await db
    .prepare("SELECT g.owner_uid AS owner, m.uid AS member FROM groups g LEFT JOIN group_members m ON m.grp = g.grp AND m.uid = ? WHERE g.grp = ?")
    .bind(uid, grp)
    .first<{ owner: string; member: string | null }>();
  if (!row) return null;
  if (row.owner === uid) return "owner";
  return row.member ? "member" : null;
}

/**
 * Limite simples por chave numa janela de tempo. Registra a tentativa e diz se ainda está
 * dentro do limite. Limpa registros velhos da mesma chave.
 */
export async function rateLimit(db: D1, key: string, max: number, windowMs: number): Promise<boolean> {
  const now = Date.now();
  const row = await db.prepare("SELECT COUNT(*) AS n FROM rate_hits WHERE key = ? AND at > ?").bind(key, now - windowMs).first<{ n: number }>();
  if ((row?.n ?? 0) >= max) return false;
  await db.batch([
    db.prepare("DELETE FROM rate_hits WHERE key = ? AND at <= ?").bind(key, now - windowMs),
    db.prepare("INSERT INTO rate_hits (key, at) VALUES (?, ?)").bind(key, now),
  ]);
  return true;
}

export async function ipKey(req: Request, salt = "easyfoot"): Promise<string> {
  return sha256(`${salt}:${req.headers.get("cf-connecting-ip") || "local"}`);
}

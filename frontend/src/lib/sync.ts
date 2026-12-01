/**
 * Sincroniza partidas e preferências da conta entre aparelhos (Cloudflare D1, /api/sync).
 * Regra: o que mudou só de um lado vence; se mudou dos dois, vence a alteração mais recente.
 */
import type { DB, Match, Prefs } from "../types";
import { validatePrefs } from "./store";
import { api } from "./cloud";

export const PREFS_ID = "_prefs";

export type RemoteItem = { id: string; data: unknown; updatedAt: number; deleted: boolean };
export type PushItem = { id: string; data: unknown; updatedAt: number; deleted: boolean };
export type SyncState = { uid: string; hashes: Record<string, string>; tombstones: Record<string, number> };

const KEY = "easyfoot:match-sync";

/** Hash curto (FNV-1a) do conteúdo, sem o carimbo de alteração. */
export function contentHash(value: unknown): string {
  const text = JSON.stringify(value, (k, v) => (k === "updatedAt" ? undefined : v));
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `${(h >>> 0).toString(36)}.${text.length}`;
}

export function loadState(uid: string): SyncState {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null") as SyncState | null;
    if (s && s.uid === uid) return { uid, hashes: s.hashes || {}, tombstones: s.tombstones || {} };
    // Outra conta (ou primeira vez): mantém as exclusões ainda não enviadas
    return { uid, hashes: {}, tombstones: s?.tombstones || {} };
  } catch {
    return { uid, hashes: {}, tombstones: {} };
  }
}

export function saveState(s: SyncState) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

/** Registra que a partida foi apagada aqui, para apagar também nos outros aparelhos. */
export function markDeleted(id: string) {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null") as SyncState | null;
    const state = s ?? { uid: "", hashes: {}, tombstones: {} };
    state.tombstones = { ...state.tombstones, [id]: Date.now() };
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* ignore */
  }
}

const isMatch = (d: unknown): d is Match => !!d && typeof d === "object" && typeof (d as Match).id === "string" && Array.isArray((d as Match).games);
const stamp = (m: Match) => m.updatedAt ?? m.createdAt ?? 0;

export type MergeResult = {
  /** Partidas que vieram da nuvem (novas ou mais recentes). */
  incoming: Match[];
  /** Partidas apagadas em outro aparelho. */
  removed: string[];
  prefs: Prefs | null;
  push: PushItem[];
  state: SyncState;
};

/** Junta o que está no aparelho com o que veio da nuvem. Função pura (testada). */
export function mergeSync(db: DB, remote: RemoteItem[], prev: SyncState, now = Date.now()): MergeResult {
  const state: SyncState = { uid: prev.uid, hashes: { ...prev.hashes }, tombstones: { ...prev.tombstones } };
  const local = new Map(db.matches.map((m) => [m.id, m]));
  const incoming: Match[] = [];
  const removed: string[] = [];
  let prefs: Prefs | null = null;
  const taken = new Set<string>();

  for (const r of remote) {
    if (r.id === PREFS_ID) {
      if (r.deleted || !r.data) continue;
      const lp = db.prefs;
      const rh = contentHash(r.data);
      const lh = lp ? contentHash(lp) : "";
      if (lh === rh) state.hashes[PREFS_ID] = rh;
      else if (!lp || lh === state.hashes[PREFS_ID] || r.updatedAt > (lp.updatedAt ?? 0)) {
        prefs = { ...validatePrefs(r.data), updatedAt: r.updatedAt };
        state.hashes[PREFS_ID] = contentHash(prefs);
        taken.add(PREFS_ID);
      }
      continue;
    }

    const mine = local.get(r.id);
    const tomb = state.tombstones[r.id];
    if (r.deleted) {
      delete state.tombstones[r.id];
      if (mine && (contentHash(mine) === state.hashes[r.id] || r.updatedAt >= stamp(mine))) {
        removed.push(r.id);
        taken.add(r.id);
      }
      delete state.hashes[r.id];
      continue;
    }
    if (!isMatch(r.data)) continue;
    if (tomb && tomb >= r.updatedAt) continue; // apagada aqui depois da última alteração lá
    if (tomb) delete state.tombstones[r.id]; // alterada em outro aparelho depois: volta
    const rh = contentHash(r.data);
    if (!mine) {
      incoming.push({ ...r.data, updatedAt: r.updatedAt });
      state.hashes[r.id] = rh;
      taken.add(r.id);
      continue;
    }
    const lh = contentHash(mine);
    if (lh === rh) state.hashes[r.id] = rh;
    else if (lh === state.hashes[r.id] || r.updatedAt > stamp(mine)) {
      incoming.push({ ...r.data, updatedAt: r.updatedAt });
      state.hashes[r.id] = rh;
      taken.add(r.id);
    }
  }

  const push: PushItem[] = [];
  for (const m of db.matches) {
    if (taken.has(m.id)) continue;
    if (contentHash(m) !== state.hashes[m.id]) push.push({ id: m.id, data: m, updatedAt: Math.min(stamp(m) || now, now), deleted: false });
  }
  for (const [id, at] of Object.entries(state.tombstones)) {
    if (!local.has(id)) push.push({ id, data: null, updatedAt: Math.min(at, now), deleted: true });
  }
  if (db.prefs && !taken.has(PREFS_ID) && contentHash(db.prefs) !== state.hashes[PREFS_ID]) {
    push.push({ id: PREFS_ID, data: db.prefs, updatedAt: Math.min(db.prefs.updatedAt ?? now, now), deleted: false });
  }
  return { incoming, removed, prefs, push, state };
}

/** Marca como enviados os itens que o servidor aceitou. */
export function acknowledge(state: SyncState, sent: PushItem[], rejected: string[] = []): SyncState {
  const next: SyncState = { uid: state.uid, hashes: { ...state.hashes }, tombstones: { ...state.tombstones } };
  const bad = new Set(rejected);
  for (const it of sent) {
    if (bad.has(it.id)) continue;
    if (it.deleted) {
      delete next.tombstones[it.id];
      delete next.hashes[it.id];
    } else next.hashes[it.id] = contentHash(it.data);
  }
  return next;
}

/** Aplica o resultado do merge no banco local. */
export function applyMerge(d: DB, r: Pick<MergeResult, "incoming" | "removed" | "prefs">): DB {
  if (!r.incoming.length && !r.removed.length && !r.prefs) return d;
  const gone = new Set(r.removed);
  const byId = new Map(r.incoming.map((m) => [m.id, m]));
  const matches = d.matches.filter((m) => !gone.has(m.id)).map((m) => byId.get(m.id) ?? m);
  const known = new Set(matches.map((m) => m.id));
  for (const m of r.incoming) if (!known.has(m.id)) matches.push(m);
  return { ...d, matches, prefs: r.prefs ?? d.prefs };
}

// ---------- Execução (rede) ----------

let running = false;
let lastPull = 0;

/**
 * Uma rodada de sincronização. Baixa da nuvem no máximo a cada minuto (ou quando `force`)
 * e sempre envia o que mudou aqui. Silenciosa offline.
 */
export async function runMatchSync(
  uid: string,
  getDb: () => DB,
  setDb: (fn: (d: DB) => DB) => void,
  force = false,
): Promise<{ received: number; sent: number } | null> {
  if (running) return null;
  running = true;
  try {
    let remote: RemoteItem[] = [];
    if (force || Date.now() - lastPull > 60_000) {
      const res = await api("/api/sync");
      if (!res?.ok) return null;
      remote = ((await res.json()) as { items: RemoteItem[] }).items;
      lastPull = Date.now();
    }
    const before = loadState(uid);
    const merged = mergeSync(getDb(), remote, before);
    setDb((d) => applyMerge(d, merged));
    let state = merged.state;
    let sent = 0;
    for (let i = 0; i < merged.push.length; i += 50) {
      const chunk = merged.push.slice(i, i + 50);
      const res = await api("/api/sync", { method: "POST", body: JSON.stringify({ items: chunk }) });
      if (!res?.ok) break;
      const { rejected } = (await res.json()) as { rejected?: string[] };
      state = acknowledge(state, chunk, rejected);
      sent += chunk.length - (rejected?.length ?? 0);
    }
    // Partidas apagadas enquanto a rodada acontecia continuam marcadas para a próxima
    for (const [id, at] of Object.entries(loadState(uid).tombstones)) {
      if (!(id in before.tombstones)) state.tombstones[id] = at;
    }
    saveState(state);
    return { received: merged.incoming.length + merged.removed.length + (merged.prefs ? 1 : 0), sent };
  } catch {
    return null;
  } finally {
    running = false;
  }
}

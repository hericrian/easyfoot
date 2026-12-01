import type { Court, DB, Match, Prefs } from "../types";

const KEY = "easyfoot:v1";

export function emptyDB(): DB {
  return { version: 1, matches: [] };
}

function isMatch(m: unknown): m is Match {
  if (!m || typeof m !== "object") return false;
  const x = m as Match;
  return typeof x.id === "string" && Array.isArray(x.entries) && Array.isArray(x.teams) && Array.isArray(x.games);
}

export function emptyPrefs(): Prefs {
  return { courts: [], ratings: {}, aliases: {} };
}

function isCourt(c: unknown): c is Court {
  return !!c && typeof c === "object" && typeof (c as Court).id === "string" && typeof (c as Court).name === "string";
}

export function validatePrefs(p: unknown): Prefs {
  const out = emptyPrefs();
  if (!p || typeof p !== "object") return out;
  const x = p as Partial<Prefs>;
  if (Array.isArray(x.courts)) out.courts = x.courts.filter(isCourt).map((c) => ({ ...c, address: String(c.address ?? "") }));
  if (x.ratings && typeof x.ratings === "object") {
    for (const [k, v] of Object.entries(x.ratings)) if (Number(v) >= 1 && Number(v) <= 5) out.ratings[k] = Math.round(Number(v));
  }
  if (x.aliases && typeof x.aliases === "object") {
    for (const [k, v] of Object.entries(x.aliases)) if (typeof v === "string" && v.trim()) out.aliases[k] = v;
  }
  if (typeof x.updatedAt === "number") out.updatedAt = x.updatedAt;
  return out;
}

export function prefsOf(db: DB): Prefs {
  return db.prefs ?? emptyPrefs();
}

export function validateDB(data: unknown): DB | null {
  if (!data || typeof data !== "object") return null;
  const d = data as DB;
  if (!Array.isArray(d.matches)) return null;
  const matches = d.matches.filter(isMatch);
  return d.prefs ? { version: 1, matches, prefs: validatePrefs(d.prefs) } : { version: 1, matches };
}

export function loadDB(): DB {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return validateDB(JSON.parse(raw)) ?? emptyDB();
  } catch {
    /* storage indisponível */
  }
  return emptyDB();
}

export function saveDB(db: DB): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
    return true;
  } catch {
    return false;
  }
}

export function requestPersistence(): void {
  try {
    navigator.storage?.persist?.().catch(() => undefined);
  } catch {
    /* ignore */
  }
}

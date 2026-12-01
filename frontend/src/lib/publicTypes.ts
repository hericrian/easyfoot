/** Formato do link público da partida (compartilhado entre o app e as Functions). */
export type PublicSide = { name: string; color: string; score: number; scorers: { name: string; goals: number; assists: number }[] };

export type PublicMatch = {
  title: string;
  location: string;
  address: string;
  date: string;
  time: string;
  endTime: string;
  entries: { name: string; gk: boolean; reserve: boolean }[];
  teams: { name: string; color: string; players: { name: string; gk: boolean }[] }[];
  games: { at: number; durationMs: number; a: PublicSide; b: PublicSide }[];
  /** Jogo ao vivo: `elapsedMs` é o tempo de bola rolando no momento do envio. */
  live: { a: PublicSide; b: PublicSide; elapsedMs: number; running: boolean; durationSec: number } | null;
};

export type Rsvp = { id: string; name: string; gk: boolean; createdAt: number };

/** Resultado de um sorteio (mesmo formato no servidor, no app e no link). */
export type DrawResult = {
  teams: { name: string; color: string; players: { name: string; gk: boolean }[] }[];
  list: { name: string; gk: boolean; reserve: boolean }[];
};

/** Sorteio ao vivo pelo link: o resultado só existe depois de `revealAt`. */
export type PublicDraw = { revealAt: number; teamCount: number; result: DrawResult | null };

export type PublicMatchResponse = {
  match: PublicMatch;
  rsvps: Rsvp[];
  rsvpOpen: boolean;
  maxPlayers: number;
  updatedAt: number;
  serverNow: number;
  draw: PublicDraw | null;
};

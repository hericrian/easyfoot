export type Entry = {
  id: string;
  name: string;
  gk: boolean;
  /** Reserva / lista de espera: não entra no sorteio. */
  reserve: boolean;
  /** Já pagou a parte do horário. */
  paid?: boolean;
  /** Veio da confirmação pelo link público (id da confirmação). */
  rsvpId?: string;
};

export type Team = {
  id: string;
  name: string;
  color: string;
  playerIds: string[];
};

export type GamePlayer = { id: string; name: string; goals: number; assists?: number };

export type GameSide = {
  teamId: string;
  name: string;
  color: string;
  players: GamePlayer[];
  /** Gols contra / sem autor. */
  extra: number;
};

/** Gol registrado durante o jogo ao vivo. `at` = ms de bola rolando. */
export type GoalEvent = {
  id: string;
  side: "a" | "b";
  at: number;
  scorerId?: string;
  assistId?: string;
};

export type Game = {
  id: string;
  createdAt: number;
  a: GameSide;
  b: GameSide;
  /** Preenchidos quando o jogo foi disputado no modo ao vivo. */
  durationMs?: number;
  events?: GoalEvent[];
};

/**
 * Jogo em andamento. O cronômetro é derivado do relógio do aparelho
 * (`runningSince` + `elapsedMs`), nunca de um contador de ticks — assim não atrasa
 * com a tela bloqueada, aba em segundo plano ou recarregamento.
 */
export type LiveGame = {
  id: string;
  createdAt: number;
  a: GameSide;
  b: GameSide;
  /** Duração regulamentar em segundos (0 = sem limite). */
  durationSec: number;
  /** Encerra ao atingir esse número de gols de um time (0 = sem limite). */
  goalLimit: number;
  /** Lembrete de substituição a cada N minutos de bola rolando (0/ausente = desligado). */
  subEveryMin?: number;
  /** Quantos lembretes de substituição já foram dados (evita repetir ao reabrir). */
  subAlerts?: number;
  elapsedMs: number;
  runningSince: number | null;
  events: GoalEvent[];
};

export type Match = {
  id: string;
  title: string;
  location: string;
  date: string; // yyyy-mm-dd
  time: string; // HH:mm
  /** Fim do horário (HH:mm). Dia da semana + início + fim definem o ranking do horário. */
  endTime?: string;
  createdAt: number;
  entries: Entry[];
  teams: Team[];
  games: Game[];
  live?: LiveGame | null;
  /** Quadra cadastrada usada nesta partida. */
  courtId?: string;
  /** Valor total do horário (R$), rateado entre os confirmados. */
  price?: number;
  /** Link público ativo (times, placar ao vivo e resultados para quem tiver o link). */
  publicLink?: boolean;
  /** Confirmação de presença pelo link público. `max` = vagas (0 = sem limite). */
  rsvp?: { open: boolean; max: number };
  /** Última alteração (ms), usada na sincronização entre aparelhos. */
  updatedAt?: number;
  /** Sorteios feitos nesta partida (o último é o "sorteio do dia"). */
  draws?: DrawRecord[];
  /** Sorteio ao vivo agendado pelo link público (resultado sai só na hora). */
  scheduledDraw?: { revealAt: number; teamCount: number } | null;
};

/** Registro de um sorteio: quando foi, a lista completa e os times que saíram. */
export type DrawRecord = {
  id: string;
  /** Hora em que o sorteio aconteceu (início da animação). */
  at: number;
  /** "agora" no aparelho, ou ao vivo pelo link (agendado ou na hora). */
  mode: "local" | "live";
  teams: { name: string; color: string; players: { name: string; gk: boolean }[] }[];
  list: { name: string; gk: boolean; reserve: boolean }[];
};

export type Court = {
  id: string;
  name: string;
  address: string;
  /** Valor do horário (R$). */
  price?: number;
  /** Chave Pix para cobrar o horário. */
  pix?: string;
};

/** Preferências que acompanham a conta: quadras, notas dos jogadores e apelidos locais. */
export type Prefs = {
  courts: Court[];
  /** Nível do jogador (1 a 5) por nameKey, usado no sorteio. */
  ratings: Record<string, number>;
  /** Apelidos do ranking local: nameKey do nome que some → nome que fica. */
  aliases: Record<string, string>;
  updatedAt?: number;
};

export type DB = { version: 1; matches: Match[]; prefs?: Prefs };

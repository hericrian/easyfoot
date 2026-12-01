-- Grupos do ranking: cada horário + local tem um dono e membros que podem publicar jogos.
CREATE TABLE IF NOT EXISTS groups (
  grp TEXT PRIMARY KEY,         -- mesma chave de games.grp ("2-20:00-21:00|arena x")
  label TEXT NOT NULL DEFAULT '',
  owner_uid TEXT NOT NULL,
  code TEXT NOT NULL,           -- código de convite (6 caracteres)
  created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_groups_code ON groups (code);

CREATE TABLE IF NOT EXISTS group_members (
  grp TEXT NOT NULL,
  uid TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (grp, uid)
);
CREATE INDEX IF NOT EXISTS idx_group_members_uid ON group_members (uid);

-- Grupos que já existiam: o dono é quem publicou o primeiro jogo; quem já publicou vira membro.
INSERT OR IGNORE INTO groups (grp, label, owner_uid, code, created_at)
  SELECT g.grp, g.grp_label, g.uid, upper(hex(randomblob(3))), g.played_at
  FROM games g
  WHERE g.played_at = (SELECT MIN(x.played_at) FROM games x WHERE x.grp = g.grp);
INSERT OR IGNORE INTO group_members (grp, uid, name, joined_at)
  SELECT DISTINCT grp, uid, '', 0 FROM games;

-- Apelidos: "Joao" e "João Pedro" contam como o mesmo jogador dentro de um grupo.
CREATE TABLE IF NOT EXISTS player_aliases (
  grp TEXT NOT NULL,
  alias TEXT NOT NULL,          -- nameKey do nome que some
  target TEXT NOT NULL,         -- nameKey do nome que fica
  target_name TEXT NOT NULL,
  uid TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (grp, alias)
);

-- Link público da partida (times, placar ao vivo, resultados e confirmação de presença).
CREATE TABLE IF NOT EXISTS public_matches (
  id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  data TEXT NOT NULL,
  rsvp_open INTEGER NOT NULL DEFAULT 0,
  max_players INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS rsvps (
  id TEXT PRIMARY KEY,
  match_id TEXT NOT NULL,
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  gk INTEGER NOT NULL DEFAULT 0,
  token_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rsvps_match ON rsvps (match_id, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_rsvps_name ON rsvps (match_id, name_key);

-- Partidas sincronizadas entre os aparelhos da mesma conta.
CREATE TABLE IF NOT EXISTS user_matches (
  uid TEXT NOT NULL,
  id TEXT NOT NULL,
  data TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  deleted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (uid, id)
);

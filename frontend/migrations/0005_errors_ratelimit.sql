-- Erros relatados pelo app (para o organizador do projeto ver o que quebra nos celulares)
CREATE TABLE IF NOT EXISTS client_errors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  stack TEXT NOT NULL DEFAULT '',
  route TEXT NOT NULL DEFAULT '',
  version TEXT NOT NULL DEFAULT '',
  user_agent TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_client_errors_created ON client_errors (created_at);

-- Limite de tentativas (ex.: código de grupo errado, relatos de erro por IP)
CREATE TABLE IF NOT EXISTS rate_hits (
  key TEXT NOT NULL,
  at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rate_hits_key ON rate_hits (key, at);

-- Sorteio ao vivo pelo link público: agendado (ou "agora"); o resultado só é calculado
-- e mostrado a partir de reveal_at, com a lista daquele momento.
CREATE TABLE IF NOT EXISTS public_draws (
  match_id TEXT PRIMARY KEY,
  uid TEXT NOT NULL,
  reveal_at INTEGER NOT NULL,
  team_count INTEGER NOT NULL,
  scores TEXT NOT NULL DEFAULT '{}',
  seed TEXT NOT NULL,
  result TEXT,
  created_at INTEGER NOT NULL
);

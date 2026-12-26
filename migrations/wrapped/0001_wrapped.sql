-- One finished record per player. The link token itself is never stored, only its SHA-256 hash.
CREATE TABLE wrapped_players (
  player_uuid TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE CHECK (length(token_hash) = 64),
  record TEXT NOT NULL CHECK (json_valid(record)),
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

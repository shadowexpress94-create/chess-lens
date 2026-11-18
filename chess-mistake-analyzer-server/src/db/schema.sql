-- ChessLens database schema

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  chesscom_username TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS games (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  chesscom_game_id TEXT NOT NULL,
  pgn TEXT NOT NULL,
  white_username TEXT,
  black_username TEXT,
  result TEXT,
  time_class TEXT,
  played_at TIMESTAMPTZ,
  accuracy_estimate INTEGER,
  analyzed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, chesscom_game_id)
);

CREATE TABLE IF NOT EXISTS mistakes (
  id SERIAL PRIMARY KEY,
  game_id INTEGER NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  move_number INTEGER NOT NULL,
  color TEXT NOT NULL CHECK (color IN ('w', 'b')),
  san TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('Blunder', 'Mistake', 'Inaccuracy')),
  category TEXT NOT NULL,
  cp_loss INTEGER NOT NULL,
  fen TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_games_user_id ON games(user_id);
CREATE INDEX IF NOT EXISTS idx_mistakes_game_id ON mistakes(game_id);
CREATE INDEX IF NOT EXISTS idx_mistakes_category ON mistakes(category);

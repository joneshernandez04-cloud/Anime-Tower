-- ANIME TOWER - Migration 011: Expert Daily Challenge schema (Lote 3)
-- Portable standard PostgreSQL (compatible with Neon, Supabase, Render PostgreSQL, local PostgreSQL, PGlite)
-- Strictly incremental and non-destructive. Does not alter migrations 001-010.

CREATE TABLE IF NOT EXISTS daily_challenges (
  id UUID PRIMARY KEY,
  challenge_date DATE NOT NULL UNIQUE,
  generator_version TEXT NOT NULL CHECK (char_length(generator_version) BETWEEN 1 AND 64),
  topic_id TEXT NOT NULL CHECK (char_length(topic_id) BETWEEN 1 AND 80),
  topic_name TEXT NOT NULL CHECK (char_length(topic_name) BETWEEN 1 AND 120),
  seed_hash TEXT NOT NULL CHECK (char_length(seed_hash) = 64),
  questions_payload JSONB NOT NULL,
  witness_route JSONB NOT NULL,
  audit_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (id, challenge_date),
  CHECK (jsonb_typeof(questions_payload) = 'array' AND jsonb_array_length(questions_payload) = 7),
  CHECK (jsonb_typeof(witness_route) = 'array' AND jsonb_array_length(witness_route) = 7)
);

CREATE INDEX IF NOT EXISTS idx_daily_challenges_topic_date
  ON daily_challenges (topic_id, challenge_date DESC);

CREATE TABLE IF NOT EXISTS daily_challenge_attempts (
  id UUID PRIMARY KEY,
  daily_challenge_id UUID NOT NULL,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  challenge_date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (
    status IN ('in_progress', 'completed', 'failed', 'timeout', 'abandoned')
  ),
  current_floor SMALLINT NOT NULL DEFAULT 1 CHECK (current_floor BETWEEN 1 AND 7),
  floors_completed SMALLINT NOT NULL DEFAULT 0 CHECK (floors_completed BETWEEN 0 AND 7),
  total_time_ms INTEGER NOT NULL DEFAULT 0 CHECK (total_time_ms >= 0),
  used_canonical_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  used_answers_display JSONB NOT NULL DEFAULT '[]'::jsonb,
  floor_results JSONB NOT NULL DEFAULT '[]'::jsonb,
  floor_started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  floor_ends_at TIMESTAMPTZ NOT NULL,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ,
  FOREIGN KEY (daily_challenge_id, challenge_date)
    REFERENCES daily_challenges(id, challenge_date) ON DELETE RESTRICT,
  UNIQUE (player_id, challenge_date),
  CHECK (
    (status = 'in_progress' AND finished_at IS NULL)
    OR (status <> 'in_progress' AND finished_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_daily_challenge_attempts_ranking
  ON daily_challenge_attempts (challenge_date, floors_completed DESC, total_time_ms ASC, finished_at ASC, id ASC)
  WHERE status IN ('completed', 'failed', 'timeout');

CREATE INDEX IF NOT EXISTS idx_daily_challenge_attempts_player_date
  ON daily_challenge_attempts (player_id, challenge_date DESC);

-- ANIME TOWER - Migration 001: Initial relational schema
-- Portable standard PostgreSQL (compatible with Neon, Supabase, Render PostgreSQL, local PostgreSQL)

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  checksum TEXT NOT NULL,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS players (
  id UUID PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  username_normalized TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'player' CHECK (role IN ('player', 'admin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_login_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS player_sessions (
  id UUID PRIMARY KEY,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_player_sessions_player_active
  ON player_sessions (player_id, expires_at)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS player_stats (
  player_id UUID PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  games_played INTEGER NOT NULL DEFAULT 0 CHECK (games_played >= 0),
  games_completed INTEGER NOT NULL DEFAULT 0 CHECK (games_completed >= 0),
  best_score INTEGER NOT NULL DEFAULT 0 CHECK (best_score >= 0),
  total_score_accumulated BIGINT NOT NULL DEFAULT 0 CHECK (total_score_accumulated >= 0),
  total_questions_answered INTEGER NOT NULL DEFAULT 0 CHECK (total_questions_answered >= 0),
  total_questions_correct INTEGER NOT NULL DEFAULT 0 CHECK (total_questions_correct >= 0),
  best_streak INTEGER NOT NULL DEFAULT 0 CHECK (best_streak >= 0),
  max_level_record INTEGER NOT NULL DEFAULT 0 CHECK (max_level_record >= 0),
  infinite_games_played INTEGER NOT NULL DEFAULT 0 CHECK (infinite_games_played >= 0),
  infinite_best_floor INTEGER NOT NULL DEFAULT 0 CHECK (infinite_best_floor >= 0),
  infinite_best_score INTEGER NOT NULL DEFAULT 0 CHECK (infinite_best_score >= 0),
  infinite_total_floors_cleared INTEGER NOT NULL DEFAULT 0 CHECK (infinite_total_floors_cleared >= 0),
  verified_matches_played INTEGER NOT NULL DEFAULT 0 CHECK (verified_matches_played >= 0),
  verified_wins INTEGER NOT NULL DEFAULT 0 CHECK (verified_wins >= 0),
  verified_best_score INTEGER NOT NULL DEFAULT 0 CHECK (verified_best_score >= 0),
  verified_total_score BIGINT NOT NULL DEFAULT 0 CHECK (verified_total_score >= 0),
  verified_correct_answers INTEGER NOT NULL DEFAULT 0 CHECK (verified_correct_answers >= 0),
  verified_total_answers INTEGER NOT NULL DEFAULT 0 CHECK (verified_total_answers >= 0),
  verified_best_streak INTEGER NOT NULL DEFAULT 0 CHECK (verified_best_streak >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_player_stats_verified_ranking
  ON player_stats (verified_best_score DESC, verified_wins DESC, verified_matches_played DESC)
  WHERE verified_matches_played > 0;

CREATE TABLE IF NOT EXISTS player_topic_stats (
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  topic_id TEXT NOT NULL,
  topic_name TEXT NOT NULL,
  plays INTEGER NOT NULL DEFAULT 0 CHECK (plays >= 0),
  completions INTEGER NOT NULL DEFAULT 0 CHECK (completions >= 0),
  best_score INTEGER NOT NULL DEFAULT 0 CHECK (best_score >= 0),
  total_answered INTEGER NOT NULL DEFAULT 0 CHECK (total_answered >= 0),
  total_correct INTEGER NOT NULL DEFAULT 0 CHECK (total_correct >= 0),
  verified_plays INTEGER NOT NULL DEFAULT 0 CHECK (verified_plays >= 0),
  verified_wins INTEGER NOT NULL DEFAULT 0 CHECK (verified_wins >= 0),
  verified_best_score INTEGER NOT NULL DEFAULT 0 CHECK (verified_best_score >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (player_id, topic_id)
);

CREATE INDEX IF NOT EXISTS idx_player_topic_stats_verified_ranking
  ON player_topic_stats (topic_id, verified_best_score DESC, verified_wins DESC)
  WHERE verified_plays > 0;

CREATE TABLE IF NOT EXISTS matches (
  id UUID PRIMARY KEY,
  idempotency_key TEXT NOT NULL UNIQUE,
  mode TEXT NOT NULL CHECK (mode IN ('classic', 'infinite', 'versus', 'survival')),
  topic_id TEXT NOT NULL,
  topic_name TEXT NOT NULL,
  room_code TEXT,
  verification_source TEXT NOT NULL CHECK (
    verification_source IN ('server_verified', 'unverified_client', 'local_import')
  ),
  status TEXT NOT NULL DEFAULT 'completed' CHECK (
    status IN ('completed', 'interrupted', 'abandoned')
  ),
  total_floors_cleared INTEGER NOT NULL DEFAULT 0 CHECK (total_floors_cleared >= 0),
  duration_ms INTEGER NOT NULL DEFAULT 0 CHECK (duration_ms >= 0),
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  finished_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_matches_verification_mode_finished
  ON matches (verification_source, mode, finished_at DESC);

CREATE INDEX IF NOT EXISTS idx_matches_verification_topic_finished
  ON matches (verification_source, topic_id, finished_at DESC);

CREATE TABLE IF NOT EXISTS match_participants (
  id UUID PRIMARY KEY,
  match_id UUID NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  player_id UUID REFERENCES players(id) ON DELETE SET NULL,
  seat_index SMALLINT NOT NULL DEFAULT 0 CHECK (seat_index >= 0 AND seat_index <= 7),
  display_label TEXT NOT NULL,
  score INTEGER NOT NULL DEFAULT 0 CHECK (score >= 0),
  correct_answers INTEGER NOT NULL DEFAULT 0 CHECK (correct_answers >= 0),
  total_answers INTEGER NOT NULL DEFAULT 0 CHECK (total_answers >= 0),
  max_streak INTEGER NOT NULL DEFAULT 0 CHECK (max_streak >= 0),
  floor_reached INTEGER NOT NULL DEFAULT 0 CHECK (floor_reached >= 0),
  placement SMALLINT NOT NULL DEFAULT 1 CHECK (placement >= 1),
  won BOOLEAN NOT NULL DEFAULT FALSE,
  completed_tower BOOLEAN NOT NULL DEFAULT FALSE,
  rank_label TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (match_id, seat_index)
);

CREATE INDEX IF NOT EXISTS idx_match_participants_player_created
  ON match_participants (player_id, created_at DESC)
  WHERE player_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_match_participants_match_placement
  ON match_participants (match_id, placement ASC);

CREATE TABLE IF NOT EXISTS room_snapshots (
  room_code TEXT PRIMARY KEY,
  room_id UUID NOT NULL UNIQUE,
  mode TEXT NOT NULL CHECK (mode IN ('versus', 'survival')),
  status TEXT NOT NULL CHECK (
    status IN ('lobby', 'active', 'finished', 'expired', 'interrupted_by_restart')
  ),
  phase TEXT NOT NULL,
  host_label TEXT NOT NULL,
  host_player_id UUID REFERENCES players(id) ON DELETE SET NULL,
  current_topic_id TEXT,
  current_topic_name TEXT,
  round_number INTEGER NOT NULL DEFAULT 0 CHECK (round_number >= 0),
  series_matches_played INTEGER NOT NULL DEFAULT 0 CHECK (series_matches_played >= 0),
  player_count SMALLINT NOT NULL DEFAULT 0 CHECK (player_count >= 0),
  state_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  interrupted_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_room_snapshots_status_updated
  ON room_snapshots (status, updated_at DESC);

CREATE TABLE IF NOT EXISTS local_migrations (
  id UUID PRIMARY KEY,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  fingerprint TEXT NOT NULL UNIQUE,
  source_version TEXT NOT NULL,
  imported_games INTEGER NOT NULL DEFAULT 0 CHECK (imported_games >= 0),
  payload_summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  migrated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_local_migrations_player
  ON local_migrations (player_id, migrated_at DESC);

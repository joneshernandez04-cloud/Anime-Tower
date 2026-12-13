-- ANIME TOWER - Migration 006: Aggregated question analytics, answer frequency patterns & bounded event deduplication
-- Portable standard PostgreSQL (compatible with Neon, Supabase, Render PostgreSQL, local PostgreSQL, PGlite)
-- Strictly incremental and non-destructive. Does not alter migrations 001-005.

CREATE TABLE IF NOT EXISTS question_performance_stats (
  id UUID PRIMARY KEY,
  topic_id TEXT NOT NULL CHECK (char_length(topic_id) BETWEEN 1 AND 80),
  question_key TEXT NOT NULL CHECK (char_length(question_key) BETWEEN 8 AND 64),
  prompt_hash TEXT NOT NULL CHECK (char_length(prompt_hash) BETWEEN 8 AND 64),
  floor INTEGER NOT NULL CHECK (floor >= 1 AND floor <= 200),
  question_origin TEXT NOT NULL CHECK (question_origin IN ('local', 'gemini_live', 'ai_bank')),
  trust_level TEXT NOT NULL CHECK (trust_level IN ('server_verified', 'low_confidence')),
  attempts_count INTEGER NOT NULL DEFAULT 0 CHECK (attempts_count >= 0),
  correct_count INTEGER NOT NULL DEFAULT 0 CHECK (correct_count >= 0),
  wrong_count INTEGER NOT NULL DEFAULT 0 CHECK (wrong_count >= 0),
  no_response_count INTEGER NOT NULL DEFAULT 0 CHECK (no_response_count >= 0),
  total_response_time_ms BIGINT NOT NULL DEFAULT 0 CHECK (total_response_time_ms >= 0),
  timed_observations_count INTEGER NOT NULL DEFAULT 0 CHECK (timed_observations_count >= 0),
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (topic_id, question_key, floor, question_origin, trust_level)
);

CREATE INDEX IF NOT EXISTS idx_question_perf_topic_floor
  ON question_performance_stats (topic_id, floor, trust_level);

CREATE INDEX IF NOT EXISTS idx_question_perf_key
  ON question_performance_stats (topic_id, question_key);

CREATE TABLE IF NOT EXISTS question_answer_patterns (
  id UUID PRIMARY KEY,
  topic_id TEXT NOT NULL CHECK (char_length(topic_id) BETWEEN 1 AND 80),
  question_key TEXT NOT NULL CHECK (char_length(question_key) BETWEEN 8 AND 64),
  canonical_id TEXT NOT NULL CHECK (char_length(canonical_id) BETWEEN 1 AND 120),
  trust_level TEXT NOT NULL CHECK (trust_level IN ('server_verified', 'low_confidence')),
  usage_count INTEGER NOT NULL DEFAULT 1 CHECK (usage_count >= 1),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (topic_id, question_key, canonical_id, trust_level)
);

CREATE INDEX IF NOT EXISTS idx_question_patterns_lookup
  ON question_answer_patterns (topic_id, question_key, trust_level, usage_count DESC);

CREATE TABLE IF NOT EXISTS question_analytics_dedup (
  event_id TEXT PRIMARY KEY CHECK (char_length(event_id) BETWEEN 1 AND 180),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_question_analytics_dedup_created
  ON question_analytics_dedup (created_at ASC);

-- ANIME TOWER - Migration 005: Persistent answer learning (alias candidates, account evidence & per-question wrong answers)
-- Portable standard PostgreSQL (compatible with Neon, Supabase, Render PostgreSQL, local PostgreSQL, PGlite)
-- Strictly incremental and non-destructive. Does not alter migrations 001-004.

CREATE TABLE IF NOT EXISTS alias_candidates (
  id UUID PRIMARY KEY,
  topic_id TEXT NOT NULL CHECK (char_length(topic_id) BETWEEN 1 AND 80),
  canonical_id TEXT NOT NULL CHECK (char_length(canonical_id) BETWEEN 1 AND 120),
  canonical_name TEXT NOT NULL CHECK (char_length(canonical_name) BETWEEN 1 AND 140),
  alias_raw TEXT NOT NULL CHECK (char_length(alias_raw) BETWEEN 1 AND 140),
  alias_normalized TEXT NOT NULL CHECK (char_length(alias_normalized) BETWEEN 1 AND 140),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'candidate', 'approved', 'rejected', 'conflicted', 'revoked')
  ),
  observation_count INTEGER NOT NULL DEFAULT 1 CHECK (observation_count >= 1),
  distinct_accounts_count INTEGER NOT NULL DEFAULT 0 CHECK (distinct_accounts_count >= 0),
  distinct_matches_count INTEGER NOT NULL DEFAULT 0 CHECK (distinct_matches_count >= 0),
  confidence_sum DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (confidence_sum >= 0),
  avg_confidence DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (avg_confidence >= 0 AND avg_confidence <= 1),
  last_confidence DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (last_confidence >= 0 AND last_confidence <= 1),
  last_model TEXT NOT NULL DEFAULT '' CHECK (char_length(last_model) <= 80),
  last_source TEXT NOT NULL DEFAULT 'gemini' CHECK (last_source IN ('gemini', 'gemini_cache')),
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  approved_at TIMESTAMPTZ,
  revoked_at TIMESTAMPTZ,
  UNIQUE (topic_id, alias_normalized, canonical_id)
);

CREATE INDEX IF NOT EXISTS idx_alias_candidates_topic_status
  ON alias_candidates (topic_id, status, alias_normalized);

CREATE INDEX IF NOT EXISTS idx_alias_candidates_topic_alias_norm
  ON alias_candidates (topic_id, alias_normalized);

CREATE TABLE IF NOT EXISTS alias_evidence_accounts (
  candidate_id UUID NOT NULL REFERENCES alias_candidates(id) ON DELETE CASCADE,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  verified_match_key TEXT CHECK (verified_match_key IS NULL OR char_length(verified_match_key) <= 160),
  confidence DOUBLE PRECISION NOT NULL CHECK (confidence >= 0 AND confidence <= 1),
  model_name TEXT NOT NULL DEFAULT '' CHECK (char_length(model_name) <= 80),
  source TEXT NOT NULL DEFAULT 'gemini' CHECK (source IN ('gemini', 'gemini_cache')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (candidate_id, player_id)
);

CREATE INDEX IF NOT EXISTS idx_alias_evidence_accounts_player
  ON alias_evidence_accounts (player_id, created_at DESC);

CREATE TABLE IF NOT EXISTS question_wrong_answers (
  id UUID PRIMARY KEY,
  topic_id TEXT NOT NULL CHECK (char_length(topic_id) BETWEEN 1 AND 80),
  question_key TEXT NOT NULL CHECK (char_length(question_key) BETWEEN 8 AND 64),
  wrong_normalized TEXT NOT NULL CHECK (char_length(wrong_normalized) BETWEEN 1 AND 140),
  sample_raw TEXT NOT NULL CHECK (char_length(sample_raw) BETWEEN 1 AND 100),
  reference_answers JSONB NOT NULL DEFAULT '[]'::jsonb,
  observation_count INTEGER NOT NULL DEFAULT 1 CHECK (observation_count >= 1),
  last_confidence DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (last_confidence >= 0 AND last_confidence <= 1),
  last_model TEXT NOT NULL DEFAULT '' CHECK (char_length(last_model) <= 80),
  last_source TEXT NOT NULL DEFAULT 'gemini' CHECK (last_source IN ('gemini', 'gemini_cache')),
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (topic_id, question_key, wrong_normalized)
);

CREATE INDEX IF NOT EXISTS idx_question_wrong_answers_topic_question
  ON question_wrong_answers (topic_id, question_key, observation_count DESC);

-- ANIME TOWER - Migration 008: Persistent intelligent AI question bank (T4.4)
-- Portable standard PostgreSQL (compatible with Neon, Supabase, Render PostgreSQL, local PostgreSQL, PGlite)
-- Strictly incremental and non-destructive. Does not alter migrations 001-007.

CREATE TABLE IF NOT EXISTS ai_generated_questions (
  id UUID PRIMARY KEY,
  topic_id TEXT NOT NULL CHECK (char_length(topic_id) BETWEEN 1 AND 80),
  prompt TEXT NOT NULL CHECK (char_length(prompt) BETWEEN 8 AND 400),
  prompt_hash TEXT NOT NULL CHECK (char_length(prompt_hash) BETWEEN 8 AND 64),
  question_key TEXT NOT NULL CHECK (char_length(question_key) BETWEEN 8 AND 64),
  difficulty_tag TEXT NOT NULL CHECK (difficulty_tag IN ('facil', 'medio', 'dificil', 'extremo')),
  min_floor INTEGER NOT NULL DEFAULT 8 CHECK (min_floor >= 8 AND min_floor <= 200),
  most_obvious_answer TEXT NOT NULL CHECK (char_length(most_obvious_answer) BETWEEN 1 AND 140),
  most_obvious_canonical_id TEXT NOT NULL CHECK (char_length(most_obvious_canonical_id) BETWEEN 1 AND 120),
  known_answers JSONB NOT NULL,
  canon_evidence JSONB NOT NULL DEFAULT '{}'::jsonb,
  thematic_tags JSONB NOT NULL DEFAULT '[]'::jsonb,
  reference_notes TEXT NOT NULL DEFAULT '' CHECK (char_length(reference_notes) <= 320),
  model_generator TEXT NOT NULL DEFAULT '' CHECK (char_length(model_generator) <= 80),
  model_auditor TEXT NOT NULL DEFAULT '' CHECK (char_length(model_auditor) <= 80),
  audit_summary TEXT NOT NULL DEFAULT '' CHECK (char_length(audit_summary) <= 320),
  status TEXT NOT NULL DEFAULT 'candidate' CHECK (
    status IN ('candidate', 'approved', 'rejected', 'retired')
  ),
  usage_count INTEGER NOT NULL DEFAULT 0 CHECK (usage_count >= 0),
  verified_exposures INTEGER NOT NULL DEFAULT 0 CHECK (verified_exposures >= 0),
  verified_matches_count INTEGER NOT NULL DEFAULT 0 CHECK (verified_matches_count >= 0),
  last_served_at TIMESTAMPTZ,
  approved_at TIMESTAMPTZ,
  retired_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (topic_id, prompt_hash)
);

CREATE INDEX IF NOT EXISTS idx_ai_questions_topic_status_floor
  ON ai_generated_questions (topic_id, status, min_floor);

CREATE INDEX IF NOT EXISTS idx_ai_questions_topic_key
  ON ai_generated_questions (topic_id, question_key);

-- ANIME TOWER - Migration 010: Online match rewards & anti-abuse pair tracking (M3-B)
-- Portable standard PostgreSQL (compatible with Neon, Supabase, Render PostgreSQL, local PostgreSQL, PGlite)
-- Strictly incremental and non-destructive. Does not alter migrations 001-009.

ALTER TABLE match_participants
  ADD COLUMN IF NOT EXISTS outcome_status TEXT NOT NULL DEFAULT 'completed',
  ADD COLUMN IF NOT EXISTS reward_fragments INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS reward_status TEXT NOT NULL DEFAULT 'none';

ALTER TABLE match_participants
  DROP CONSTRAINT IF EXISTS match_participants_outcome_status_chk;
ALTER TABLE match_participants
  ADD CONSTRAINT match_participants_outcome_status_chk
  CHECK (outcome_status IN ('completed', 'eliminated', 'forfeited', 'disconnected'));

ALTER TABLE match_participants
  DROP CONSTRAINT IF EXISTS match_participants_reward_fragments_chk;
ALTER TABLE match_participants
  ADD CONSTRAINT match_participants_reward_fragments_chk
  CHECK (reward_fragments >= 0);

ALTER TABLE match_participants
  DROP CONSTRAINT IF EXISTS match_participants_reward_status_chk;
ALTER TABLE match_participants
  ADD CONSTRAINT match_participants_reward_status_chk
  CHECK (reward_status IN ('none', 'granted', 'ineligible', 'capped', 'guest'));

-- Canonical pair tracking for 24h rolling online reward anti-abuse (player_a_id < player_b_id)
CREATE TABLE IF NOT EXISTS online_reward_pair_grants (
  id UUID PRIMARY KEY,
  match_id UUID NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  player_a_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  player_b_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK (mode IN ('versus', 'survival')),
  granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (player_a_id < player_b_id),
  UNIQUE (match_id, player_a_id, player_b_id)
);

CREATE INDEX IF NOT EXISTS idx_online_reward_pair_grants_pair_time
  ON online_reward_pair_grants (player_a_id, player_b_id, granted_at DESC);

CREATE INDEX IF NOT EXISTS idx_online_reward_pair_grants_granted_at
  ON online_reward_pair_grants (granted_at DESC);

-- Speeds up rolling 24h / 60m / 45s online reward quota checks on economy_transactions
CREATE INDEX IF NOT EXISTS idx_economy_transactions_online_quota
  ON economy_transactions (player_id, created_at DESC)
  WHERE kind = 'match_reward' AND trust_level = 'server_verified';

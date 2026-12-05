-- ANIME TOWER - Migration 003: Player missions, permanent achievements & progression
-- Portable standard PostgreSQL (compatible with Neon, Supabase, Render PostgreSQL, local PostgreSQL, PGlite)
-- Strictly incremental and non-destructive. Reuses existing `economy_transactions` ('milestone_bonus')
-- and `player_wallets` for authoritative mission rewards.

CREATE TABLE IF NOT EXISTS player_missions (
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  mission_id TEXT NOT NULL,
  progress INTEGER NOT NULL DEFAULT 0 CHECK (progress >= 0),
  target INTEGER NOT NULL CHECK (target > 0),
  completed_at TIMESTAMPTZ,
  claimed_at TIMESTAMPTZ,
  reward_transaction_id UUID REFERENCES economy_transactions(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (player_id, mission_id),
  CHECK (claimed_at IS NULL OR completed_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_player_missions_player_updated
  ON player_missions (player_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS player_achievements (
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  achievement_id TEXT NOT NULL,
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  PRIMARY KEY (player_id, achievement_id)
);

CREATE INDEX IF NOT EXISTS idx_player_achievements_player_unlocked
  ON player_achievements (player_id, unlocked_at DESC);

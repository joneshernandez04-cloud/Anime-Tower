-- ANIME TOWER - Migration 002: Internal cosmetic economy (Fragmentos de Torre) & avatar inventory
-- Portable standard PostgreSQL (compatible with Neon, Supabase, Render PostgreSQL, local PostgreSQL, PGlite)
-- Backward-compatible with existing accounts via idempotent backfill statements.

CREATE TABLE IF NOT EXISTS player_wallets (
  player_id UUID PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE,
  balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  lifetime_earned INTEGER NOT NULL DEFAULT 0 CHECK (lifetime_earned >= 0),
  lifetime_spent INTEGER NOT NULL DEFAULT 0 CHECK (lifetime_spent >= 0),
  active_avatar_id TEXT NOT NULL DEFAULT 'classic_climber',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS player_avatars (
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  avatar_id TEXT NOT NULL,
  unlock_source TEXT NOT NULL CHECK (unlock_source IN ('default', 'purchase', 'grant')),
  price_paid INTEGER NOT NULL DEFAULT 0 CHECK (price_paid >= 0),
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (player_id, avatar_id)
);

CREATE INDEX IF NOT EXISTS idx_player_avatars_player_unlocked
  ON player_avatars (player_id, unlocked_at DESC);

CREATE TABLE IF NOT EXISTS economy_transactions (
  id UUID PRIMARY KEY,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  idempotency_key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (
    kind IN ('match_reward', 'avatar_purchase', 'milestone_bonus', 'admin_adjustment')
  ),
  trust_level TEXT NOT NULL CHECK (
    trust_level IN ('unverified_client', 'server_verified', 'system')
  ),
  delta INTEGER NOT NULL CHECK (delta <> 0),
  balance_after INTEGER NOT NULL CHECK (balance_after >= 0),
  source_ref TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_economy_transactions_player_created
  ON economy_transactions (player_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_economy_transactions_player_kind_created
  ON economy_transactions (player_id, kind, created_at DESC);

-- Backfill wallets for existing accounts created prior to migration 002
INSERT INTO player_wallets (
  player_id, balance, lifetime_earned, lifetime_spent, active_avatar_id
)
SELECT p.id, 0, 0, 0, 'classic_climber'
FROM players p
ON CONFLICT (player_id) DO NOTHING;

-- Backfill default free starter avatar for existing accounts
INSERT INTO player_avatars (
  player_id, avatar_id, unlock_source, price_paid
)
SELECT p.id, 'classic_climber', 'default', 0
FROM players p
ON CONFLICT (player_id, avatar_id) DO NOTHING;

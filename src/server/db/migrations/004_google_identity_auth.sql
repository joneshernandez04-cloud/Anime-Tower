-- ANIME TOWER - Migration 004: Google Identity Services (OIDC) & account linking
-- Portable standard PostgreSQL (compatible with Neon, Supabase, Render PostgreSQL, local PostgreSQL, PGlite)
-- Strictly incremental and non-destructive. Preserves all existing players, passwords, economy, and progression.

ALTER TABLE players
  ALTER COLUMN password_hash DROP NOT NULL,
  ALTER COLUMN password_salt DROP NOT NULL;

ALTER TABLE players
  ADD COLUMN IF NOT EXISTS email TEXT,
  ADD COLUMN IF NOT EXISTS email_normalized TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_players_email_normalized_unique
  ON players (email_normalized)
  WHERE email_normalized IS NOT NULL;

CREATE TABLE IF NOT EXISTS player_identities (
  id UUID PRIMARY KEY,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('google')),
  provider_subject TEXT NOT NULL,
  email TEXT,
  email_verified BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider, provider_subject),
  UNIQUE (player_id, provider)
);

CREATE INDEX IF NOT EXISTS idx_player_identities_player
  ON player_identities (player_id);

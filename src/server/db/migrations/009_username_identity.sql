-- ANIME TOWER - Migration 009: Permanent username onboarding & single free username change (M1-A)
-- Portable standard PostgreSQL (compatible with Neon, Supabase, Render PostgreSQL, local PostgreSQL, PGlite)
-- Strictly incremental and non-destructive. Does not alter migrations 001-008.

ALTER TABLE players
  ADD COLUMN IF NOT EXISTS needs_username_setup BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS free_username_changes_used INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS username_changed_at TIMESTAMPTZ;

ALTER TABLE players
  DROP CONSTRAINT IF EXISTS players_free_username_changes_used_chk;
ALTER TABLE players
  ADD CONSTRAINT players_free_username_changes_used_chk CHECK (free_username_changes_used >= 0);

-- Conservative backfill:
-- Only mark Google-created accounts (no password) whose current username_normalized still
-- provably matches the auto-generated email local-part pattern from authenticateWithGoogle().
UPDATE players p
SET needs_username_setup = TRUE
FROM (
  SELECT
    id,
    CASE
      WHEN char_length(cleaned) >= 3 THEN left(cleaned, 16)
      ELSE 'jugador'
    END AS base
  FROM (
    SELECT
      id,
      btrim(
        regexp_replace(
          regexp_replace(lower(split_part(email_normalized, '@', 1)), '[^a-z0-9_-]+', '_', 'g'),
          '_+',
          '_',
          'g'
        ),
        '_-'
      ) AS cleaned
    FROM players
    WHERE needs_username_setup = FALSE
      AND password_hash IS NULL
      AND password_salt IS NULL
      AND email_normalized IS NOT NULL
  ) s
) eb
WHERE p.id = eb.id
  AND EXISTS (
    SELECT 1
    FROM player_identities pi
    WHERE pi.player_id = p.id
      AND pi.provider = 'google'
  )
  AND (
    p.username_normalized = eb.base
    OR p.username_normalized ~ ('^' || left(eb.base, 19) || '_[0-9a-f]{4}$')
  );

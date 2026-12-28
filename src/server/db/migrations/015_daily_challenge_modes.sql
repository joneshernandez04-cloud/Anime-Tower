-- ANIME TOWER - Migration 015: Daily Challenge modes (expert + classic)
-- Strictly incremental and non-destructive. Does NOT alter historical migrations 001-014.
-- Portable standard PostgreSQL (compatible with Neon, Supabase, Render PostgreSQL, local PostgreSQL, PGlite).
-- Preserves 100% of existing Expert challenges, questions, IDs, dates, attempts and rankings.

-- 1. Add explicit mode column to daily_challenges (existing rows become 'expert')
ALTER TABLE daily_challenges
  ADD COLUMN IF NOT EXISTS mode TEXT NOT NULL DEFAULT 'expert'
  CHECK (mode IN ('expert', 'classic'));

UPDATE daily_challenges
  SET mode = 'expert'
  WHERE mode IS NULL;

-- 2. Add explicit mode column to daily_challenge_attempts (existing rows become 'expert')
ALTER TABLE daily_challenge_attempts
  ADD COLUMN IF NOT EXISTS mode TEXT NOT NULL DEFAULT 'expert'
  CHECK (mode IN ('expert', 'classic'));

UPDATE daily_challenge_attempts
  SET mode = 'expert'
  WHERE mode IS NULL;

-- 3. Drop old composite FK before replacing referenced unique constraints on daily_challenges
ALTER TABLE daily_challenge_attempts
  DROP CONSTRAINT IF EXISTS daily_challenge_attempts_daily_challenge_id_challenge_date_fkey;

ALTER TABLE daily_challenge_attempts
  DROP CONSTRAINT IF EXISTS daily_challenge_attempts_player_id_challenge_date_key;

ALTER TABLE daily_challenges
  DROP CONSTRAINT IF EXISTS daily_challenges_id_challenge_date_key;

ALTER TABLE daily_challenges
  DROP CONSTRAINT IF EXISTS daily_challenges_challenge_date_key;

-- 4. Add mode-aware unique constraints on daily_challenges
ALTER TABLE daily_challenges
  ADD CONSTRAINT daily_challenges_date_mode_key
  UNIQUE (challenge_date, mode);

ALTER TABLE daily_challenges
  ADD CONSTRAINT daily_challenges_id_date_mode_key
  UNIQUE (id, challenge_date, mode);

-- 5. Add mode-aware composite FK and per-player/date/mode unique constraint on daily_challenge_attempts
ALTER TABLE daily_challenge_attempts
  ADD CONSTRAINT daily_challenge_attempts_challenge_fk
  FOREIGN KEY (daily_challenge_id, challenge_date, mode)
  REFERENCES daily_challenges(id, challenge_date, mode)
  ON DELETE RESTRICT;

ALTER TABLE daily_challenge_attempts
  ADD CONSTRAINT daily_challenge_attempts_player_date_mode_key
  UNIQUE (player_id, challenge_date, mode);

-- 6. Indexes for mode-aware lookups and rankings
CREATE INDEX IF NOT EXISTS idx_daily_challenges_mode_date
  ON daily_challenges (mode, challenge_date DESC);

DROP INDEX IF EXISTS idx_daily_challenge_attempts_ranking;
CREATE INDEX idx_daily_challenge_attempts_ranking
  ON daily_challenge_attempts (challenge_date, mode, floors_completed DESC, total_time_ms ASC, finished_at ASC, id ASC)
  WHERE status IN ('completed', 'failed', 'timeout');

DROP INDEX IF EXISTS idx_daily_challenge_attempts_player_date;
CREATE INDEX idx_daily_challenge_attempts_player_date
  ON daily_challenge_attempts (player_id, mode, challenge_date DESC);

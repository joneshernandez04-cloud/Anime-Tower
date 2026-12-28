-- ANIME TOWER - Migration 014: Capitán Otaku Online persistence
-- Strictly additive and non-destructive. Does NOT alter historical migrations 001-013.
-- Does NOT modify match_participants.score >= 0 or online_reward_pair_grants.
-- Portable standard PostgreSQL (compatible with Neon, PostgreSQL and PGlite).

-- 1. Ampliar CHECK de matches.mode para admitir 'capitan-otaku'
ALTER TABLE matches
  DROP CONSTRAINT IF EXISTS matches_mode_check;

ALTER TABLE matches
  ADD CONSTRAINT matches_mode_check
  CHECK (mode IN ('classic', 'infinite', 'versus', 'survival', 'capitan-otaku'));

-- 2. Participantes específicos de Capitán Otaku
-- total_score admite valores NEGATIVOS intencionalmente (sin CHECK >= 0).
CREATE TABLE IF NOT EXISTS capitan_otaku_match_participants (
  id UUID PRIMARY KEY,
  match_id UUID NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  participant_key TEXT NOT NULL,
  player_id UUID REFERENCES players(id) ON DELETE SET NULL,
  display_name TEXT NOT NULL,
  avatar_id TEXT NOT NULL,
  seat_index SMALLINT NOT NULL CHECK (seat_index >= 0 AND seat_index <= 3),
  total_score INTEGER NOT NULL DEFAULT 0,
  captain_rounds INTEGER NOT NULL DEFAULT 0 CHECK (captain_rounds >= 0),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'left', 'finished')),
  placement SMALLINT CHECK (placement IS NULL OR placement >= 1),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (match_id, participant_key),
  UNIQUE (match_id, seat_index)
);

CREATE INDEX IF NOT EXISTS idx_capitan_otaku_participants_standings
  ON capitan_otaku_match_participants (match_id, total_score DESC, captain_rounds DESC);

-- 3. Rondas resueltas de Capitán Otaku (idempotencia garantizada por BD)
-- exact_answer_canonical y explicación permanecen estrictamente en servidor.
CREATE TABLE IF NOT EXISTS capitan_otaku_rounds (
  id UUID PRIMARY KEY,
  match_id UUID NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  round_number SMALLINT NOT NULL CHECK (round_number >= 1),
  question_id TEXT NOT NULL,
  question_source TEXT NOT NULL CHECK (question_source IN ('wiki', 'anilist')),
  exact_answer_canonical TEXT NOT NULL,
  bid_canonical TEXT,
  captain_participant_key TEXT,
  outcome TEXT NOT NULL CHECK (outcome IN ('survive', 'sink', 'void')),
  roles_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  points_delta_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  resolved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (match_id, round_number)
);

CREATE INDEX IF NOT EXISTS idx_capitan_otaku_rounds_match_order
  ON capitan_otaku_rounds (match_id, round_number ASC);

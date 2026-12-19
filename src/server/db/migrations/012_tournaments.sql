-- ANIME TOWER - Migration 012: Online Tournaments schema (Lote 3)
-- Portable standard PostgreSQL (compatible with Neon, Supabase, Render PostgreSQL, local PostgreSQL, PGlite)
-- Strictly incremental and non-destructive. Does not alter migrations 001-011.

CREATE TABLE IF NOT EXISTS tournaments (
  id UUID PRIMARY KEY,
  code TEXT NOT NULL UNIQUE CHECK (char_length(code) BETWEEN 6 AND 16),
  host_player_id UUID NOT NULL REFERENCES players(id) ON DELETE RESTRICT,
  topic_id TEXT NOT NULL CHECK (char_length(topic_id) BETWEEN 1 AND 80),
  tower_id TEXT CHECK (tower_id IS NULL OR char_length(tower_id) BETWEEN 1 AND 80),
  status TEXT NOT NULL DEFAULT 'lobby' CHECK (
    status IN ('lobby', 'in_progress', 'completed', 'cancelled')
  ),
  max_players SMALLINT NOT NULL CHECK (max_players IN (8, 16, 32)),
  bracket_size SMALLINT CHECK (bracket_size IS NULL OR bracket_size IN (2, 4, 8, 16, 32)),
  current_round SMALLINT NOT NULL DEFAULT 0 CHECK (current_round >= 0),
  total_rounds SMALLINT NOT NULL DEFAULT 0 CHECK (total_rounds >= 0),
  champion_player_id UUID REFERENCES players(id) ON DELETE RESTRICT,
  no_show_timeout_ms INTEGER NOT NULL DEFAULT 60000 CHECK (no_show_timeout_ms BETWEEN 5000 AND 300000),
  generator_version TEXT NOT NULL DEFAULT 'bracket-v1' CHECK (char_length(generator_version) BETWEEN 1 AND 64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (status = 'lobby' AND started_at IS NULL AND finished_at IS NULL AND champion_player_id IS NULL)
    OR (status = 'in_progress' AND started_at IS NOT NULL AND finished_at IS NULL AND champion_player_id IS NULL)
    OR (status = 'completed' AND started_at IS NOT NULL AND finished_at IS NOT NULL AND champion_player_id IS NOT NULL)
    OR (status = 'cancelled' AND finished_at IS NOT NULL AND champion_player_id IS NULL)
  ),
  CHECK (current_round <= total_rounds)
);

CREATE INDEX IF NOT EXISTS idx_tournaments_status_updated
  ON tournaments (status, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_tournaments_host_created
  ON tournaments (host_player_id, created_at DESC);

CREATE TABLE IF NOT EXISTS tournament_participants (
  id UUID PRIMARY KEY,
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE RESTRICT,
  player_id UUID NOT NULL REFERENCES players(id) ON DELETE RESTRICT,
  display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 64),
  avatar_id TEXT NOT NULL CHECK (char_length(avatar_id) BETWEEN 1 AND 64),
  seed_slot SMALLINT CHECK (seed_slot IS NULL OR seed_slot >= 1),
  status TEXT NOT NULL DEFAULT 'registered' CHECK (
    status IN ('registered', 'active', 'eliminated', 'winner', 'no_show', 'left')
  ),
  elimination_reason TEXT CHECK (
    elimination_reason IS NULL OR elimination_reason IN (
      'versus_loss',
      'forfeit',
      'no_show',
      'double_no_show',
      'left_lobby',
      'cancelled'
    )
  ),
  eliminated_round SMALLINT CHECK (eliminated_round IS NULL OR eliminated_round >= 1),
  joined_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  left_at TIMESTAMPTZ,
  UNIQUE (tournament_id, player_id),
  UNIQUE (tournament_id, id),
  CHECK (
    (status IN ('registered', 'active', 'winner') AND eliminated_round IS NULL)
    OR (status IN ('eliminated', 'no_show', 'left'))
  ),
  CHECK (
    (status = 'left' AND left_at IS NOT NULL)
    OR (status <> 'left' AND left_at IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tournament_participants_seed_slot
  ON tournament_participants (tournament_id, seed_slot)
  WHERE seed_slot IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tournament_participants_tournament_status
  ON tournament_participants (tournament_id, status, joined_at ASC, id ASC);

CREATE TABLE IF NOT EXISTS tournament_rounds (
  id UUID PRIMARY KEY,
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE RESTRICT,
  round_number SMALLINT NOT NULL CHECK (round_number >= 1),
  status TEXT NOT NULL DEFAULT 'check_in' CHECK (
    status IN ('check_in', 'playing', 'barrier', 'completed')
  ),
  check_in_started_at TIMESTAMPTZ,
  check_in_deadline_at TIMESTAMPTZ,
  questions_json JSONB CHECK (questions_json IS NULL OR jsonb_typeof(questions_json) = 'array'),
  provider_version TEXT CHECK (provider_version IS NULL OR char_length(provider_version) BETWEEN 1 AND 64),
  round_seed TEXT CHECK (round_seed IS NULL OR char_length(round_seed) BETWEEN 8 AND 128),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tournament_id, round_number),
  CHECK (
    (status = 'completed' AND finished_at IS NOT NULL)
    OR (status <> 'completed' AND finished_at IS NULL)
  )
);

CREATE TABLE IF NOT EXISTS tournament_matches (
  id UUID PRIMARY KEY,
  tournament_id UUID NOT NULL REFERENCES tournaments(id) ON DELETE RESTRICT,
  round_number SMALLINT NOT NULL CHECK (round_number >= 1),
  match_index SMALLINT NOT NULL CHECK (match_index >= 0),
  slot_a_player_id UUID,
  slot_b_player_id UUID,
  winner_player_id UUID,
  loser_player_id UUID,
  next_match_id UUID,
  next_match_slot TEXT CHECK (next_match_slot IS NULL OR next_match_slot IN ('a', 'b')),
  is_bye BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN (
      'pending',
      'check_in',
      'ready',
      'active',
      'suspended',
      'completed',
      'bye',
      'walkover',
      'double_no_show',
      'cancelled'
    )
  ),
  room_code TEXT CHECK (room_code IS NULL OR char_length(room_code) BETWEEN 4 AND 16),
  finish_reason TEXT CHECK (
    finish_reason IS NULL OR finish_reason IN (
      'versus_win',
      'forfeit',
      'bye',
      'walkover',
      'no_show',
      'double_no_show',
      'cancelled'
    )
  ),
  suspension_reason TEXT CHECK (
    suspension_reason IS NULL OR char_length(suspension_reason) BETWEEN 1 AND 240
  ),
  version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tournament_id, round_number, match_index),
  UNIQUE (tournament_id, id),
  FOREIGN KEY (tournament_id, slot_a_player_id)
    REFERENCES tournament_participants(tournament_id, player_id) ON DELETE RESTRICT,
  FOREIGN KEY (tournament_id, slot_b_player_id)
    REFERENCES tournament_participants(tournament_id, player_id) ON DELETE RESTRICT,
  FOREIGN KEY (tournament_id, winner_player_id)
    REFERENCES tournament_participants(tournament_id, player_id) ON DELETE RESTRICT,
  FOREIGN KEY (tournament_id, loser_player_id)
    REFERENCES tournament_participants(tournament_id, player_id) ON DELETE RESTRICT,
  FOREIGN KEY (tournament_id, next_match_id)
    REFERENCES tournament_matches(tournament_id, id) ON DELETE RESTRICT,
  CHECK (next_match_id IS NULL OR next_match_id <> id),
  CHECK (
    (next_match_id IS NULL AND next_match_slot IS NULL)
    OR (next_match_id IS NOT NULL AND next_match_slot IS NOT NULL)
  ),
  CHECK (
    slot_a_player_id IS NULL OR slot_b_player_id IS NULL OR slot_a_player_id <> slot_b_player_id
  ),
  CHECK (
    winner_player_id IS NULL OR loser_player_id IS NULL OR winner_player_id <> loser_player_id
  ),
  CHECK (
    winner_player_id IS NULL
    OR winner_player_id = slot_a_player_id
    OR winner_player_id = slot_b_player_id
  ),
  CHECK (
    loser_player_id IS NULL
    OR loser_player_id = slot_a_player_id
    OR loser_player_id = slot_b_player_id
  ),
  CHECK (
    NOT is_bye OR (
      round_number = 1
      AND ((slot_a_player_id IS NOT NULL AND slot_b_player_id IS NULL)
        OR (slot_a_player_id IS NULL AND slot_b_player_id IS NOT NULL))
      AND status = 'bye'
      AND winner_player_id IS NOT NULL
      AND loser_player_id IS NULL
      AND room_code IS NULL
      AND finish_reason = 'bye'
      AND finished_at IS NOT NULL
    )
  ),
  CHECK (
    (status IN ('completed', 'bye', 'walkover', 'double_no_show', 'cancelled') AND finished_at IS NOT NULL AND finish_reason IS NOT NULL)
    OR (status IN ('pending', 'check_in', 'ready', 'active', 'suspended') AND finished_at IS NULL)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_tournament_matches_room_code
  ON tournament_matches (room_code)
  WHERE room_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tournament_matches_tournament_round_status
  ON tournament_matches (tournament_id, round_number, status, match_index);

CREATE INDEX IF NOT EXISTS idx_tournament_matches_suspended
  ON tournament_matches (tournament_id, updated_at DESC)
  WHERE status = 'suspended';

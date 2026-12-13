-- ANIME TOWER - Migration 007: per-player-per-question outcome counters (T4.3.1)
-- Strictly incremental. Does not alter migrations 001-006 beyond adding columns to question_performance_stats.
--
-- Semantics after this migration:
--   attempts_count / correct_count / wrong_count / no_response_count  -> individual ATTEMPT events (legacy, T4.3)
--   exposures_count                                                   -> distinct player-question presentations
--   solved_players_count / failed_players_count / no_response_players_count
--                                                                     -> how each presentation ended (one outcome per player)
--   attempts_to_solve_total                                           -> attempts used by players that solved
--   total_solve_time_ms / solve_time_observations                     -> time-to-solve for players that solved

ALTER TABLE question_performance_stats
  ADD COLUMN IF NOT EXISTS exposures_count INTEGER NOT NULL DEFAULT 0 CHECK (exposures_count >= 0),
  ADD COLUMN IF NOT EXISTS solved_players_count INTEGER NOT NULL DEFAULT 0 CHECK (solved_players_count >= 0),
  ADD COLUMN IF NOT EXISTS failed_players_count INTEGER NOT NULL DEFAULT 0 CHECK (failed_players_count >= 0),
  ADD COLUMN IF NOT EXISTS no_response_players_count INTEGER NOT NULL DEFAULT 0 CHECK (no_response_players_count >= 0),
  ADD COLUMN IF NOT EXISTS attempts_to_solve_total INTEGER NOT NULL DEFAULT 0 CHECK (attempts_to_solve_total >= 0),
  ADD COLUMN IF NOT EXISTS total_solve_time_ms BIGINT NOT NULL DEFAULT 0 CHECK (total_solve_time_ms >= 0),
  ADD COLUMN IF NOT EXISTS solve_time_observations INTEGER NOT NULL DEFAULT 0 CHECK (solve_time_observations >= 0);

-- Each presentation ends in exactly one outcome; forfeits are intentionally not a bucket,
-- so the sum of buckets can be lower than exposures but never higher.
ALTER TABLE question_performance_stats
  DROP CONSTRAINT IF EXISTS question_perf_player_buckets_chk;
ALTER TABLE question_performance_stats
  ADD CONSTRAINT question_perf_player_buckets_chk CHECK (
    solved_players_count + failed_players_count + no_response_players_count <= exposures_count
  );

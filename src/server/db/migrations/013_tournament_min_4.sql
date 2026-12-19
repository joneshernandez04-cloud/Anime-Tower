-- ANIME TOWER - Migration 013: Allow 4-player online tournaments (Lote 2)
-- Portable standard PostgreSQL (compatible with Neon, Supabase, Render PostgreSQL, local PostgreSQL, PGlite)
-- Strictly additive/compatible: replaces ONLY tournaments_max_players_check to allow 4, 8, 16, 32.
-- Does not alter any existing rows, tables, or migrations 001-012.

ALTER TABLE tournaments
  DROP CONSTRAINT IF EXISTS tournaments_max_players_check;

ALTER TABLE tournaments
  ADD CONSTRAINT tournaments_max_players_check
  CHECK (max_players IN (4, 8, 16, 32));

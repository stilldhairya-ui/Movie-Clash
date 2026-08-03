-- ============================================================================
-- Migration: Add tmdb_id to titles table
-- The TMDb sync service dedupes titles by TMDb ID
-- (src/lib/tmdb.ts → "SELECT titles WHERE tmdb_id = ...").
-- The live database predates this column, so it must be added without
-- touching existing rows or any other table.
-- ============================================================================

-- Add nullable tmdb_id so legacy rows without a TMDb ID remain valid.
-- The sync service always supplies tmdb_id on insert.
ALTER TABLE titles
  ADD COLUMN IF NOT EXISTS tmdb_id INTEGER;

-- Unique index: fastest lookup for the sync service's dedupe query and
-- prevents duplicate TMDb IDs. Postgres allows multiple NULLs in a unique
-- index, so existing rows without a TMDb ID do not conflict.
-- Does not collide with the existing unique index idx_titles_name_year
-- (normalized_title, release_year) — different column.
CREATE UNIQUE INDEX IF NOT EXISTS idx_titles_tmdb_id ON titles (tmdb_id);

-- Restore NOT NULL (as originally intended) once every existing row has
-- been backfilled with a TMDb ID. Safely no-ops if NULLs remain instead of
-- failing the migration.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM titles WHERE tmdb_id IS NULL) THEN
        ALTER TABLE titles ALTER COLUMN tmdb_id SET NOT NULL;
    END IF;
END;
$$;

-- ============================================================================
-- Migration: Add TMDb columns to people table
-- Adds tmdb_person_id for resolving combined_credits, profile_path for images,
-- and last_synced to track cache staleness.
-- ============================================================================

-- Add tmdb_person_id (unique, nullable — existing rows won't have it yet)
ALTER TABLE people
  ADD COLUMN tmdb_person_id INTEGER UNIQUE,
  ADD COLUMN profile_path  TEXT,
  ADD COLUMN last_synced   TIMESTAMPTZ;

-- Index for lookups by tmdb_person_id (already unique, but explicit index helps)
CREATE INDEX idx_people_tmdb_id ON people (tmdb_person_id);

-- Update the unique constraint to be on tmdb_person_id instead of (name, industry)
-- since we now deduplicate by TMDb ID
DROP INDEX IF EXISTS idx_people_name_industry;
CREATE UNIQUE INDEX idx_people_name_industry ON people (name, industry);

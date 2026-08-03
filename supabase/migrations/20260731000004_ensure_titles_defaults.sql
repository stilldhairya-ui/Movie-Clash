-- ============================================================================
-- Migration: Ensure timestamp defaults on titles / person_titles
-- Older applied versions of 20260723190003 / 20260723190004 declared
-- created_at / updated_at as NOT NULL WITHOUT a default. Inserts that omit
-- them (e.g. the TMDb sync) then fail with "null value ... violates
-- not-null constraint". Guarantee a default exists regardless of the shape
-- the table was originally applied with. Idempotent; no-op on already-fixed DBs.
-- ============================================================================

ALTER TABLE titles       ALTER COLUMN created_at SET DEFAULT now();
ALTER TABLE titles       ALTER COLUMN updated_at SET DEFAULT now();
ALTER TABLE person_titles ALTER COLUMN created_at SET DEFAULT now();

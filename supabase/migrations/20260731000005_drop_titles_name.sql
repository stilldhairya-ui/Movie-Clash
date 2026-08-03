-- ============================================================================
-- Migration: Drop legacy `name` column on titles
-- The live DB was created from an older version of 20260723190003 that used
-- `name TEXT NOT NULL`; the repo later renamed it to `title`. The stale column
-- (no default, NOT NULL) rejects every sync INSERT that omits it:
--   null value in column "name" of relation "titles" violates not-null constraint
-- Nothing reads `titles.name` (seed uses `title`, RLS has no column refs), so
-- it is dropped. DROP COLUMN IF EXISTS is safe to run more than once.
-- ============================================================================

ALTER TABLE titles DROP COLUMN IF EXISTS name;

-- Defensive: if an older applied 20260723190004 declared person_titles with a
-- NOT NULL updated_at and no default, the sync's relation upsert (which omits
-- that column) would fail the same way. Guarantee a default only when the
-- column exists.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'person_titles'
          AND column_name = 'updated_at'
    ) THEN
        ALTER TABLE person_titles ALTER COLUMN updated_at SET DEFAULT now();
    END IF;
END $$;

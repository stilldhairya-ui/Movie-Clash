-- ============================================================================
-- Migration: Ensure full schema compatibility for the TMDb sync service
--
-- Makes every table/column/index/constraint referenced by the sync code
-- (src/lib/tmdb.ts, src/app/actions/tmdb.ts, src/app/actions/admin.ts)
-- exist, regardless of which earlier migrations were applied to the live DB.
--
-- Safe to run repeatedly: columns are added with ADD COLUMN IF NOT EXISTS,
-- indexes with CREATE ... IF NOT EXISTS, and unique constraints / foreign
-- keys / triggers are only created when missing (and never when the existing
-- data would violate them).
--
-- The sync service requires:
--   people:          id, name, gender, industry, image_url,
--                    tmdb_person_id, profile_path, last_synced,
--                    known_for_department
--   titles:          id, tmdb_id, title, normalized_title, release_year,
--                    media_type ('movie'|'tv'), poster_path
--   person_titles:   person_id, title_id (FKs, PK for idempotent upsert)
-- ============================================================================

-- ── Shared updated_at trigger function ──────────────────────────────────────
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- ── titles ─────────────────────────────────────────────────────────────────
-- Add every column the sync code references (no-op when already present).
ALTER TABLE titles ADD COLUMN IF NOT EXISTS tmdb_id           INTEGER;
ALTER TABLE titles ADD COLUMN IF NOT EXISTS title             TEXT;
ALTER TABLE titles ADD COLUMN IF NOT EXISTS normalized_title  TEXT;
ALTER TABLE titles ADD COLUMN IF NOT EXISTS release_year      INTEGER;
ALTER TABLE titles ADD COLUMN IF NOT EXISTS media_type        TEXT NOT NULL DEFAULT 'movie';
ALTER TABLE titles ADD COLUMN IF NOT EXISTS poster_path       TEXT;
ALTER TABLE titles ADD COLUMN IF NOT EXISTS created_at        TIMESTAMPTZ NOT NULL DEFAULT now();
ALTER TABLE titles ADD COLUMN IF NOT EXISTS updated_at        TIMESTAMPTZ NOT NULL DEFAULT now();

-- Best-effort backfill for rows created before normalized_title existed.
-- The sync re-normalizes titles with the TS normalizer on every run, so this
-- only needs to be close enough to avoid duplicate rows in the interim.
UPDATE titles
SET normalized_title = lower(title)
WHERE normalized_title IS NULL AND title IS NOT NULL;

-- Restore NOT NULL on the base columns once no rows violate it.
-- Each check is independent so a partial legacy dataset can't fail the run.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM titles WHERE title IS NULL) THEN
        ALTER TABLE titles ALTER COLUMN title SET NOT NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM titles WHERE normalized_title IS NULL) THEN
        ALTER TABLE titles ALTER COLUMN normalized_title SET NOT NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM titles WHERE tmdb_id IS NULL) THEN
        ALTER TABLE titles ALTER COLUMN tmdb_id SET NOT NULL;
    END IF;
END $$;

-- Unique dedupe key for the sync (SELECT titles WHERE tmdb_id = ...).
-- Created only if missing AND no duplicate tmdb_id values already exist.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes
        WHERE schemaname = 'public' AND tablename = 'titles'
          AND indexname = 'idx_titles_tmdb_id'
    ) AND NOT EXISTS (
        SELECT 1 FROM titles GROUP BY tmdb_id HAVING COUNT(*) > 1 AND tmdb_id IS NOT NULL
    ) THEN
        CREATE UNIQUE INDEX idx_titles_tmdb_id ON titles (tmdb_id);
    END IF;
END $$;

-- Prevent duplicate titles by normalized name + year (fallback dedupe key).
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes
        WHERE schemaname = 'public' AND tablename = 'titles'
          AND indexname = 'idx_titles_name_year'
    ) AND NOT EXISTS (
        SELECT 1 FROM titles GROUP BY normalized_title, release_year HAVING COUNT(*) > 1
    ) THEN
        CREATE UNIQUE INDEX idx_titles_name_year ON titles (normalized_title, release_year);
    END IF;
END $$;

-- Lookup indexes (plain, no duplicate concerns).
CREATE INDEX IF NOT EXISTS idx_titles_normalized_title ON titles (normalized_title);
CREATE INDEX IF NOT EXISTS idx_titles_release_year    ON titles (release_year);
CREATE INDEX IF NOT EXISTS idx_titles_media_type      ON titles (media_type);

-- ── people ──────────────────────────────────────────────────────────────────
ALTER TABLE people ADD COLUMN IF NOT EXISTS name                  TEXT;
ALTER TABLE people ADD COLUMN IF NOT EXISTS gender                gender;
ALTER TABLE people ADD COLUMN IF NOT EXISTS industry              industry NOT NULL DEFAULT 'other';
ALTER TABLE people ADD COLUMN IF NOT EXISTS image_url             TEXT;
ALTER TABLE people ADD COLUMN IF NOT EXISTS tmdb_person_id        INTEGER;
ALTER TABLE people ADD COLUMN IF NOT EXISTS profile_path          TEXT;
ALTER TABLE people ADD COLUMN IF NOT EXISTS last_synced           TIMESTAMPTZ;
ALTER TABLE people ADD COLUMN IF NOT EXISTS known_for_department  TEXT;

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM people WHERE name IS NULL) THEN
        ALTER TABLE people ALTER COLUMN name SET NOT NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM people WHERE gender IS NULL) THEN
        ALTER TABLE people ALTER COLUMN gender SET NOT NULL;
    END IF;
END $$;

-- Unique tmdb_person_id so searchAndSelectPerson / lookupTmdbIds are idempotent.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes
        WHERE schemaname = 'public' AND tablename = 'people'
          AND indexdef ILIKE '%tmdb_person_id%'
          AND indexdef ILIKE '%UNIQUE%'
    ) AND NOT EXISTS (
        SELECT 1 FROM people GROUP BY tmdb_person_id HAVING COUNT(*) > 1 AND tmdb_person_id IS NOT NULL
    ) THEN
        CREATE UNIQUE INDEX idx_people_tmdb_person_id ON people (tmdb_person_id);
    END IF;
END $$;

-- Lookup index used by searchAndSelectPerson.
CREATE INDEX IF NOT EXISTS idx_people_tmdb_id ON people (tmdb_person_id);

-- Unique (name, industry) — required by the seed tooling's ON CONFLICT target.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_indexes
        WHERE schemaname = 'public' AND tablename = 'people'
          AND indexname = 'idx_people_name_industry'
    ) AND NOT EXISTS (
        SELECT 1 FROM people GROUP BY name, industry HAVING COUNT(*) > 1
    ) THEN
        CREATE UNIQUE INDEX idx_people_name_industry ON people (name, industry);
    END IF;
END $$;

-- ── person_titles ───────────────────────────────────────────────────────────
-- Add every column the sync code writes (no-op when already present).
-- The live DB may have been created from an older version of
-- 20260723190004_create_person_titles.sql that lacked credit_order, so these
-- columns are guaranteed here rather than assumed.
ALTER TABLE person_titles ADD COLUMN IF NOT EXISTS character    TEXT;
ALTER TABLE person_titles ADD COLUMN IF NOT EXISTS credit_order INTEGER DEFAULT 999;
ALTER TABLE person_titles ADD COLUMN IF NOT EXISTS created_at   TIMESTAMPTZ NOT NULL DEFAULT now();

-- Primary key (person_id, title_id) — the sync upserts on this exact key.
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints
        WHERE table_schema = 'public' AND table_name = 'person_titles'
          AND constraint_type = 'PRIMARY KEY'
    ) THEN
        ALTER TABLE person_titles ADD PRIMARY KEY (person_id, title_id);
    END IF;
END $$;

-- Foreign keys (guarded so a partially-migrated live DB is repaired).
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints
        WHERE table_schema = 'public' AND table_name = 'person_titles'
          AND constraint_name = 'person_titles_person_id_fkey'
    ) THEN
        ALTER TABLE person_titles
            ADD CONSTRAINT person_titles_person_id_fkey
            FOREIGN KEY (person_id) REFERENCES people (id) ON DELETE CASCADE;
    END IF;
END $$;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.table_constraints
        WHERE table_schema = 'public' AND table_name = 'person_titles'
          AND constraint_name = 'person_titles_title_id_fkey'
    ) THEN
        ALTER TABLE person_titles
            ADD CONSTRAINT person_titles_title_id_fkey
            FOREIGN KEY (title_id) REFERENCES titles (id) ON DELETE CASCADE;
    END IF;
END $$;

-- Lookup indexes.
CREATE INDEX IF NOT EXISTS idx_person_titles_title_id      ON person_titles (title_id);
CREATE INDEX IF NOT EXISTS idx_person_titles_credit_order  ON person_titles (person_id, credit_order);

-- ── Triggers (updated_at) ───────────────────────────────────────────────────
DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_trigger WHERE tgname = 'trg_people_updated_at' AND NOT tgisinternal
    ) THEN
        CREATE TRIGGER trg_people_updated_at
            BEFORE UPDATE ON people
            FOR EACH ROW
            EXECUTE FUNCTION set_updated_at();
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM pg_trigger WHERE tgname = 'trg_titles_updated_at' AND NOT tgisinternal
    ) THEN
        CREATE TRIGGER trg_titles_updated_at
            BEFORE UPDATE ON titles
            FOR EACH ROW
            EXECUTE FUNCTION set_updated_at();
    END IF;
END $$;

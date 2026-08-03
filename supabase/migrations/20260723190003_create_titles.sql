-- ============================================================================
-- Migration: Create titles table
-- Stores movies / shows with TMDb metadata for local gameplay validation.
-- Never used for live TMDb lookups — populated by background sync only.
-- ============================================================================

CREATE TABLE titles (
    id                UUID      PRIMARY KEY DEFAULT gen_random_uuid(),
    tmdb_id           INTEGER   UNIQUE NOT NULL,   -- TMDb movie/tv ID
    title             TEXT      NOT NULL,
    normalized_title  TEXT      NOT NULL,            -- lowercase, no punctuation
    release_year      INTEGER,                       -- nullable for unknown year
    media_type        TEXT      NOT NULL DEFAULT 'movie',  -- "movie" or "tv"
    poster_path       TEXT,                          -- TMDb poster path
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Prevent duplicate titles
CREATE UNIQUE INDEX idx_titles_name_year ON titles (normalized_title, release_year);

-- Speed up year-based queries (e.g. decade filters)
CREATE INDEX idx_titles_release_year ON titles (release_year);

-- Fast lookup by media type
CREATE INDEX idx_titles_media_type ON titles (media_type);

CREATE TRIGGER trg_titles_updated_at
    BEFORE UPDATE ON titles
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

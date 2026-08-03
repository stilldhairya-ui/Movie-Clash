-- ============================================================================
-- Migration: Create people table
-- Stores actors, actresses, directors, etc.
-- ============================================================================

CREATE TABLE people (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name        TEXT        NOT NULL,
    gender      gender      NOT NULL,
    industry    industry    NOT NULL DEFAULT 'other',
    image_url   TEXT,                      -- poster / profile image
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Faster look-ups when filtering by industry or gender
CREATE INDEX idx_people_industry ON people (industry);
CREATE INDEX idx_people_gender   ON people (gender);

-- Unique constraint: no duplicate people with the same name & industry
CREATE UNIQUE INDEX idx_people_name_industry ON people (name, industry);

-- Keep updated_at current on every write
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
    NEW.updated_at = now();
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_people_updated_at
    BEFORE UPDATE ON people
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

-- ============================================================================
-- Migration: Create person_titles junction table
-- Many-to-many: a person can star in many titles, a title has many people.
-- Populated by TMDb background sync; queried at game time.
-- ============================================================================

CREATE TABLE person_titles (
    person_id     UUID NOT NULL REFERENCES people (id) ON DELETE CASCADE,
    title_id      UUID NOT NULL REFERENCES titles  (id) ON DELETE CASCADE,
    character     TEXT,                       -- character name played
    credit_order  INTEGER DEFAULT 999,        -- TMDb credit order (lower = more prominent)
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

    PRIMARY KEY (person_id, title_id)
);

-- Reverse look-up: "which people appeared in title X?"
CREATE INDEX idx_person_titles_title_id ON person_titles (title_id);

-- Fast lookup by credit order
CREATE INDEX idx_person_titles_credit_order ON person_titles (person_id, credit_order);

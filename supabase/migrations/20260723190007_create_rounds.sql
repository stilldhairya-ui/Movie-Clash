-- ============================================================================
-- Migration: Create rounds table
-- Each round within a room focuses on one person
-- ============================================================================

CREATE TABLE rounds (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id       UUID        NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,
    round_number  INTEGER     NOT NULL CHECK (round_number >= 1),
    person_id     UUID        NOT NULL REFERENCES people (id) ON DELETE RESTRICT,
    round_type    round_type  NOT NULL DEFAULT 'name_movie',
    started_at    TIMESTAMPTZ,
    ended_at      TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),

    -- Each round number is unique within a room
    CONSTRAINT uq_rounds_room_number UNIQUE (room_id, round_number)
);

CREATE INDEX idx_rounds_room_id ON rounds (room_id);
CREATE INDEX idx_rounds_person  ON rounds (person_id);

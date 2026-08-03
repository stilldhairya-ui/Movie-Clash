-- ============================================================================
-- Migration: Create rooms table
-- Each game session lives in a room identified by a 4-digit code
-- ============================================================================

CREATE TABLE rooms (
    id            UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
    code          CHAR(4)       NOT NULL,              -- 4-digit numeric code
    status        room_status   NOT NULL DEFAULT 'waiting',

    -- Host settings (denormalised for fast reads & RLS-friendly queries)
    category      TEXT          NOT NULL DEFAULT 'Both',     -- 'Actor' | 'Actress' | 'Both'
    industry      TEXT          NOT NULL DEFAULT 'Both',     -- 'Bollywood' | 'Hollywood' | 'Both'
    initial_points INTEGER      NOT NULL DEFAULT 100         CHECK (initial_points BETWEEN 50 AND 500),
    num_rounds    INTEGER       NOT NULL DEFAULT 5           CHECK (num_rounds   BETWEEN 3  AND 20),
    guess_time    INTEGER       NOT NULL DEFAULT 30          CHECK (guess_time   BETWEEN 10 AND 120),

    -- Future: per-room game mode (currently unused)
    game_mode     TEXT          NOT NULL DEFAULT 'name_movie',

    created_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ   NOT NULL DEFAULT now()
);

-- Room codes must be unique and are looked up on every join
CREATE UNIQUE INDEX idx_rooms_code ON rooms (code);

-- Filter active rooms
CREATE INDEX idx_rooms_status ON rooms (status);

CREATE TRIGGER trg_rooms_updated_at
    BEFORE UPDATE ON rooms
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

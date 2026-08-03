-- ============================================================================
-- Migration: Create room_players table
-- Tracks who is in a room, their profile, and running score
-- ============================================================================

CREATE TABLE room_players (
    id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id     UUID        NOT NULL REFERENCES rooms (id) ON DELETE CASCADE,

    -- Optional auth link – null for anonymous / guest players
    user_id     UUID,

    name        TEXT        NOT NULL,
    avatar      TEXT        NOT NULL DEFAULT '🎬',   -- emoji
    color       TEXT        NOT NULL DEFAULT 'from-purple-500 to-pink-500',
    is_host     BOOLEAN     NOT NULL DEFAULT false,
    is_ready    BOOLEAN     NOT NULL DEFAULT false,
    score       INTEGER     NOT NULL DEFAULT 0,
    sort_order  SMALLINT    NOT NULL DEFAULT 0,       -- join order (determines AVATAR_COLORS index)
    joined_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- At most one host per room (partial unique index)
CREATE UNIQUE INDEX idx_room_players_one_host
    ON room_players (room_id)
    WHERE is_host = true;

-- Fast look-ups
CREATE INDEX idx_room_players_room_id ON room_players (room_id);
CREATE INDEX idx_room_players_user_id ON room_players (user_id) WHERE user_id IS NOT NULL;

-- Enforce max 8 players per room via trigger
CREATE OR REPLACE FUNCTION enforce_max_players()
RETURNS TRIGGER AS $$
BEGIN
    IF (SELECT count(*) FROM room_players WHERE room_id = NEW.room_id) >= 8 THEN
        RAISE EXCEPTION 'Room is full (max 8 players)';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_max_players
    BEFORE INSERT ON room_players
    FOR EACH ROW
    EXECUTE FUNCTION enforce_max_players();

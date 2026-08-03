-- ============================================================================
-- Migration: Room round state (current_round + current_celebrity)
-- ============================================================================
-- The server action that starts the game publishes the full "round is live"
-- payload as a single UPDATE on the rooms row:
--
--   { "status": "playing", "current_round": 1, "current_celebrity": { ... } }
--
-- Every client (host AND guests) watches this one row via Realtime. The exact
-- millisecond the payload arrives with status = 'playing', the client navigates
-- to the game screen and reads `current_celebrity` directly from the same row.
-- This removes the manual celebrity-search flow entirely.

ALTER TABLE rooms
    ADD COLUMN IF NOT EXISTS current_round INTEGER
        CHECK (current_round IS NULL OR current_round >= 1),
    ADD COLUMN IF NOT EXISTS current_celebrity JSONB;

COMMENT ON COLUMN rooms.current_round IS
    'The round number currently being played (NULL before the game starts).';
COMMENT ON COLUMN rooms.current_celebrity IS
    'Denormalised { name, image_url } of the live celebrity, broadcast to all clients.';

-- ============================================================================
-- Migration: Round skip votes + player elimination
-- ============================================================================
--
-- Features:
--   1. round_skips      — one vote per player per round ("Skip Actor").
--                         A majority (>50% of active players) aborts the
--                         round and restarts it with a fresh celebrity.
--   2. room_players.eliminated — TRUE once a player's score hits 0 or below.
--                         Eliminated players stop playing (no more penalties)
--                         and the game ends when only 1 active player remains.
-- ============================================================================


-- ════════════════════════════════════════════════════════════════════════════
-- 1.  Eliminated flag on room_players
-- ════════════════════════════════════════════════════════════════════════════

ALTER TABLE room_players
    ADD COLUMN IF NOT EXISTS eliminated BOOLEAN NOT NULL DEFAULT false;


-- ════════════════════════════════════════════════════════════════════════════
-- 2.  round_skips table
-- ════════════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS round_skips (
    id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    round_id       UUID        NOT NULL REFERENCES rounds (id) ON DELETE CASCADE,
    room_player_id UUID        NOT NULL REFERENCES room_players (id) ON DELETE CASCADE,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),

    -- A player can only vote once per round
    CONSTRAINT uq_round_skips_round_player UNIQUE (round_id, room_player_id)
);

CREATE INDEX IF NOT EXISTS idx_round_skips_round ON round_skips (round_id);
CREATE INDEX IF NOT EXISTS idx_round_skips_player ON round_skips (room_player_id);


-- ════════════════════════════════════════════════════════════════════════════
-- 3.  Row Level Security
-- ════════════════════════════════════════════════════════════════════════════

ALTER TABLE round_skips ENABLE ROW LEVEL SECURITY;

-- Anyone may read votes (needed for the vote counter + Realtime). The round
-- UUID is not guessable and the data is not sensitive.
CREATE POLICY "Round skips are viewable by everyone"
    ON round_skips FOR SELECT
    USING (true);

-- A player may add exactly their own vote. We verify the caller owns the
-- player row AND that the player belongs to the same room as the round.
CREATE POLICY "Players can add their own skip vote"
    ON round_skips FOR INSERT
    WITH CHECK (
        auth.uid() IS NOT NULL
        AND EXISTS (
            SELECT 1
              FROM room_players rp
              JOIN rounds r ON r.room_id = rp.room_id
             WHERE rp.id = round_skips.room_player_id
               AND r.id  = round_skips.round_id
               AND rp.user_id = auth.uid()
        )
    );

-- A player may remove their own vote (toggle).
CREATE POLICY "Players can remove their own skip vote"
    ON round_skips FOR DELETE
    USING (
        EXISTS (
            SELECT 1
              FROM room_players rp
             WHERE rp.id = round_skips.room_player_id
               AND rp.user_id = auth.uid()
        )
    );


-- ════════════════════════════════════════════════════════════════════════════
-- 4.  Realtime compatibility
-- ════════════════════════════════════════════════════════════════════════════

ALTER PUBLICATION supabase_realtime ADD TABLE round_skips;

-- DELETE events must carry the full old row so clients can match by round_id
-- (the filter column) and drop the vote from their local list.
ALTER TABLE round_skips  REPLICA IDENTITY FULL;

-- Same for submissions: the round-abort flow deletes every submission for the
-- round, and clients filter those DELETE events by round_id.
ALTER TABLE submissions REPLICA IDENTITY FULL;

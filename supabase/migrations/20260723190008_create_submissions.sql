-- ============================================================================
-- Migration: Create submissions table
-- Each player's answer per round, with scoring metadata
-- ============================================================================

CREATE TABLE submissions (
    id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
    round_id      UUID        NOT NULL REFERENCES rounds    (id) ON DELETE CASCADE,
    room_player_id UUID       NOT NULL REFERENCES room_players (id) ON DELETE CASCADE,

    answer        TEXT        NOT NULL,               -- raw movie title typed by the player
    normalized    TEXT        NOT NULL,               -- lowercased, stripped (for duplicate detection)
    is_duplicate  BOOLEAN     NOT NULL DEFAULT false, -- true when another player guessed the same movie
    score_change  INTEGER     NOT NULL DEFAULT 0,     -- -50 for duplicates, 0 for unique (current scoring)
    title_id      UUID        REFERENCES titles (id) ON DELETE SET NULL, -- resolved match (future use)

    submitted_at  TIMESTAMPTZ NOT NULL DEFAULT now(),

    -- One submission per player per round
    CONSTRAINT uq_submissions_player_round UNIQUE (round_id, room_player_id)
);

CREATE INDEX idx_submissions_round_id     ON submissions (round_id);
CREATE INDEX idx_submissions_player_id    ON submissions (room_player_id);
CREATE INDEX idx_submissions_normalized   ON submissions (round_id, normalized); -- fast duplicate scan

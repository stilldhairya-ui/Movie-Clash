-- ============================================================================
-- Migration: Authoritative round results on the rooms row
-- ============================================================================
-- Single source of truth for a just-ended round's evaluation. The server-side
-- settlement (settleRound server action) computes every player's outcome ONCE
-- and writes this JSONB column; every client renders the round reveal strictly
-- from this shared payload via the existing rooms-row realtime subscription.
-- No client ever evaluates a guess locally, so every screen shows the exact
-- same green / orange / duplicate verdicts for the same answer.
--
--   current_round_results ::= [ {
--     "room_player_id": uuid,
--     "user_id": uuid | null,
--     "username": text,
--     "avatar": text,
--     "color": text,
--     "guess": text,
--     "is_correct": bool,
--     "is_duplicate": bool,
--     "points_deducted": int,
--     "display_status": "correct_unique" | "duplicate" | "wrong_or_blank",
--     "score_change": int,
--     "new_score": int,
--     "group_size": int,
--     "eliminated": bool,
--     "round_id": uuid
--   }, ... ]
--
-- Cleared (NULL) whenever a new round starts so round N+1 never renders round
-- N's results.

ALTER TABLE rooms
    ADD COLUMN IF NOT EXISTS current_round_results JSONB;

COMMENT ON COLUMN rooms.current_round_results IS
    'Server-computed, authoritative evaluation for the just-ended round.';

-- Realtime must deliver the FULL rooms row on every UPDATE (not just the PK),
-- so the freshly-written current_round_results payload reaches every client.
ALTER TABLE rooms REPLICA IDENTITY FULL;

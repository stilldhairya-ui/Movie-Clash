-- ============================================================================
-- Migration: Celebrity round-history tracker
-- ============================================================================
-- Prevents duplicate actors within a single game session by tracking every
-- celebrity that has appeared in a `played_celebrity_ids UUID[]` column on
-- the rooms row.
--
-- - `startGame` initializes the array with the first celebrity's ID.
-- - `startNextRound` appends each new celebrity ID before selecting the next.
-- - `skip_round` RPC excludes the full played-history when picking a
--   replacement, so a skipped celebrity is never re-selected in the same match.
-- - Falls back to the full pool only when the filtered pool is exhausted
--   (rounds > roster size).
-- ============================================================================


-- ════════════════════════════════════════════════════════════════════════════
-- 1.  Add `played_celebrity_ids` column — UUID array tracking session history
-- ════════════════════════════════════════════════════════════════════════════

ALTER TABLE rooms
    ADD COLUMN IF NOT EXISTS played_celebrity_ids UUID[] NOT NULL DEFAULT '{}';

COMMENT ON COLUMN rooms.played_celebrity_ids IS
    'Ordered list of people.id UUIDs that have appeared in this game session. '
    'Used by pickRandomPerson and skip_round to exclude already-seen celebrities '
    'so every round features a fresh face. Falls back to the full pool when the '
    'filtered pool is exhausted.';

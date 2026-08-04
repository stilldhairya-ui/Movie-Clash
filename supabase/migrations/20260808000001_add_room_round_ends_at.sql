-- ============================================================================
-- Migration: Absolute round deadline on the rooms row
-- ============================================================================
-- The round countdown is no longer a host-driven, per-second broadcast. When a
-- round starts, the server computes `now() + guess_time` ONCE and writes it as
-- an absolute UTC timestamp into `rooms.round_ends_at`. Every client reads that
-- SAME value through the existing rooms-row realtime subscription and counts
-- down to the identical instant on its own clock — so all devices reach zero
-- together, regardless of when they joined or how their tab was throttled.
--
--   round_ends_at ::= TIMESTAMPTZ | NULL
--     NULL whenever no round is live (waiting / reveal / results).
--     Overwritten by startGame / startNextRound / abortAndRestartRound.
--
-- Realtime already delivers the FULL rooms row on every UPDATE (REPLICA
-- IDENTITY FULL, see 20260806000001), so the new column reaches clients with
-- no further publication changes.

ALTER TABLE rooms
    ADD COLUMN IF NOT EXISTS round_ends_at TIMESTAMPTZ;

COMMENT ON COLUMN rooms.round_ends_at IS
    'Absolute UTC timestamp when the current round ends (computed once at round start).';

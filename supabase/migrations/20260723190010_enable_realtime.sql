-- ============================================================================
-- Migration: Enable Supabase Realtime on game tables
-- All four tables publish INSERT / UPDATE / DELETE to the realtime replica
-- identity: FULL ensures Supabase sends full row data (not just PKs)
-- ============================================================================

ALTER PUBLICATION supabase_realtime ADD TABLE rooms;
ALTER PUBLICATION supabase_realtime ADD TABLE room_players;
ALTER PUBLICATION supabase_realtime ADD TABLE rounds;
ALTER PUBLICATION supabase_realtime ADD TABLE submissions;

-- ============================================================================
-- Migration: Celebrity pre-fetch cache
-- ============================================================================
-- Eliminates screen buffering and loading delays during round changes and
-- skip transitions by pre-fetching the next celebrity into a hidden cache
-- column on the rooms row.
--
-- Flow:
--   1. After a round starts, the HOST silently queries the people table for
--      the next random celebrity (respecting filters + played history) and
--      writes it to `next_celebrity_cache`.
--   2. ALL clients receive this cache via Realtime and hold it in local state.
--   3. When a round ends or a skip fires, the transition reads the cached
--      celebrity instantly — no mid-transition database query.
--   4. A background worker immediately re-fills the cache for the FOLLOWING
--      round, keeping one celebrity perpetually one step ahead.
-- ============================================================================


-- ════════════════════════════════════════════════════════════════════════════
-- 1.  Add `next_celebrity_cache` column — hidden pre-fetch slot
-- ════════════════════════════════════════════════════════════════════════════

ALTER TABLE rooms
    ADD COLUMN IF NOT EXISTS next_celebrity_cache JSONB;

COMMENT ON COLUMN rooms.next_celebrity_cache IS
    'Pre-fetched { name, image_url } of the celebrity for the NEXT round. '
    'Written by the host in the background while the current round ticks. '
    'Consumed instantly on round-end / skip-transition to eliminate loading. '
    'NULL means nothing is cached yet.';

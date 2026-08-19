-- ============================================================================
-- Migration: Submission version matching (celebrity_id)
-- ============================================================================
-- Fixes the "answer overlap bug" where a player submits a guess for Actor A
-- right as a skip replaces Actor B, causing the old text to be evaluated
-- against the wrong celebrity.
--
-- Solution:
--   1. New column `submissions.celebrity_id` — the person the player was
--      staring at when they clicked Submit.
--   2. During settlement, any submission whose celebrity_id does NOT match
--      the round's current person_id is treated as stale: 0 points, no
--      penalty, and the player is allowed a fresh submission on the next round.
-- ============================================================================


-- ════════════════════════════════════════════════════════════════════════════
-- 1.  Add `celebrity_id` column — version tag for each submission
-- ════════════════════════════════════════════════════════════════════════════

ALTER TABLE submissions
    ADD COLUMN IF NOT EXISTS celebrity_id UUID
        REFERENCES people (id) ON DELETE SET NULL;

COMMENT ON COLUMN submissions.celebrity_id IS
    'The person_id (celebrity) the player was viewing when they submitted. '
    'During settlement, if this does not match the round''s current person_id '
    '(meaning a skip or round-advance occurred mid-flight), the submission is '
    'discarded with 0 points — no penalty for a stale guess.';

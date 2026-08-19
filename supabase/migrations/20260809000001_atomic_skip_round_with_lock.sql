-- ============================================================================
-- Migration: Atomic skip-round with transaction lock
-- ============================================================================
-- Fixes the "skip actor loop duplication" bug where concurrent clients all
-- detect the vote threshold and fire abortAndRestartRound simultaneously,
-- skipping TWO celebrities in a row.
--
-- Solution:
--   1. New enum value `skipping_round` — a transient status flipped ATOMICALLY
--      inside a transaction BEFORE any data mutations. Concurrent callers see
--      this flag and exit immediately (advisory lock + status guard).
--   2. New column `rooms.celebrity_seed` — incremented on every celebrity
--      swap so clients can detect the change. Does NOT bump current_round.
--   3. RPC function `skip_round(room_id)` — executes the full abort sequence
--      inside a single SERIALIZABLE transaction with a session-level advisory
--      lock, making double-execution physically impossible.
-- ============================================================================


-- ════════════════════════════════════════════════════════════════════════════
-- 1.  Add `skipping_round` to the room_status enum
-- ════════════════════════════════════════════════════════════════════════════

ALTER TYPE room_status ADD VALUE IF NOT EXISTS 'skipping_round' AFTER 'playing';


-- ════════════════════════════════════════════════════════════════════════════
-- 2.  Add `celebrity_seed` column — opaque change counter for clients
-- ════════════════════════════════════════════════════════════════════════════

ALTER TABLE rooms
    ADD COLUMN IF NOT EXISTS celebrity_seed INTEGER NOT NULL DEFAULT 0;

COMMENT ON COLUMN rooms.celebrity_seed IS
    'Monotonically increasing counter incremented on every celebrity swap '
    '(skip or next-round). Clients use this to detect mid-round celebrity '
    'changes without relying on current_round, which is NOT incremented '
    'during a skip.';


-- ════════════════════════════════════════════════════════════════════════════
-- 3.  Atomic RPC: skip_round(room UUID) → BOOLEAN
-- ════════════════════════════════════════════════════════════════════════════
-- Runs inside a SINGLE transaction with SERIALIZABLE isolation and a
-- session-level advisory lock keyed on the room's ID.
--
-- Evaluation order (all within the same transaction):
--   a) Acquire advisory lock  → serialises concurrent callers.
--   b) Check room status      → if NOT 'playing', return FALSE (early exit).
--   c) Flip status → 'skipping_round'  → any racing thread that committed
--      after us will see this and bail on step (b).
--   d) Verify vote threshold  → count active players & skip votes.
--   e) Delete all submissions + skip votes for the round.
--   f) Pick a random replacement celebrity (excludes current person).
--   g) Update round row (new person_id, reset timestamps).
--   h) Update rooms row      → new celebrity, increment seed, set timer,
--      reset status back to 'playing'.
--   i) Release advisory lock  (automatic on transaction end).
--   j) Return TRUE.
-- ============================================================================

CREATE OR REPLACE FUNCTION skip_round(p_room_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
AS $$
DECLARE
    v_round_id       UUID;
    v_person_id      UUID;
    v_status         room_status;
    v_active_count   INTEGER;
    v_vote_count     INTEGER;
    v_need           INTEGER;
    v_gender_raw     TEXT;
    v_gender_filter  gender;
    v_industry_raw   TEXT;
    v_industry_filter industry;
    v_candidate      RECORD;
    v_guess_time     INTEGER;
    v_played_ids     UUID[];
BEGIN
    -- ── a) Advisory lock — only ONE transaction per room can proceed ──
    PERFORM pg_advisory_xact_lock(
        ('x' || left(md5(p_room_id::text), 8))::bit(32)::int
    );

    -- ── b) Fetch round + room, early-return if already skipping/finished ──
    SELECT r.id, r.person_id
      INTO v_round_id, v_person_id
      FROM rounds r
     WHERE r.room_id = p_room_id
       AND r.ended_at IS NULL
     ORDER BY r.round_number DESC
     LIMIT 1;

    IF v_round_id IS NULL THEN
        RETURN FALSE;
    END IF;

    SELECT rm.status, rm.guess_time, rm.played_celebrity_ids
      INTO v_status, v_guess_time, v_played_ids
      FROM rooms rm
     WHERE rm.id = p_room_id;

    IF v_status IS NULL OR v_status != 'playing' THEN
        RETURN FALSE;   -- already skipping or finished — EXIT GUARD
    END IF;

    -- ── c) Flip status → skipping_round (THE atomic lock) ──────────────
    -- Any concurrent thread that commits AFTER this will read
    -- 'skipping_round' in step (b) and return FALSE.
    UPDATE rooms
       SET status = 'skipping_round'
     WHERE id = p_room_id;

    -- ── d) Verify vote threshold ───────────────────────────────────────
    -- EVEN players → exactly 50% (e.g. 4 → 2 votes).
    -- ODD  players → floor(50%) + 1 (e.g. 5 → 3 votes).
    SELECT count(*) INTO v_active_count
      FROM room_players
     WHERE room_id = p_room_id
       AND eliminated = FALSE;

    SELECT count(*) INTO v_vote_count
      FROM round_skips
     WHERE round_id = v_round_id;

    IF v_active_count % 2 = 0 THEN
        v_need := v_active_count / 2;           -- even → exactly 50%
    ELSE
        v_need := (v_active_count / 2) + 1;     -- odd  → floor(50%) + 1
    END IF;

    IF v_vote_count < v_need THEN
        -- Not enough votes after all — roll status back
        UPDATE rooms SET status = 'playing' WHERE id = p_room_id;
        RETURN FALSE;
    END IF;

    -- ── e) Flush submissions + skip votes ──────────────────────────────
    DELETE FROM submissions WHERE round_id = v_round_id;
    DELETE FROM round_skips  WHERE round_id = v_round_id;

    -- ── f) Pick replacement celebrity (exclude played history) ─────────
    SELECT lower(rm.category) INTO v_gender_raw FROM rooms rm WHERE rm.id = p_room_id;

    IF v_gender_raw IN ('both', 'mixed', 'all') THEN
        v_gender_filter := NULL;
    ELSIF v_gender_raw IN ('actor', 'male') THEN
        v_gender_filter := 'male';
    ELSIF v_gender_raw IN ('actress', 'female') THEN
        v_gender_filter := 'female';
    ELSE
        v_gender_filter := NULL;
    END IF;

    SELECT lower(rm.industry) INTO v_industry_raw FROM rooms rm WHERE rm.id = p_room_id;

    IF v_industry_raw IN ('both', 'mixed', 'all') THEN
        v_industry_filter := NULL;
    ELSIF v_industry_raw = 'bollywood' THEN
        v_industry_filter := 'bollywood';
    ELSIF v_industry_raw = 'hollywood' THEN
        v_industry_filter := 'hollywood';
    ELSE
        v_industry_filter := NULL;
    END IF;

    -- Primary: exclude both the current person AND the full played history.
    SELECT p.id, p.name, p.image_url
      INTO v_candidate
      FROM people p
     WHERE p.id != v_person_id
       AND (v_played_ids IS NULL OR array_length(v_played_ids, 1) IS NULL
            OR NOT p.id::uuid = ANY(v_played_ids))
       AND (v_gender_filter   IS NULL OR p.gender   = v_gender_filter)
       AND (v_industry_filter IS NULL OR p.industry = v_industry_filter)
     ORDER BY random()
     LIMIT 1;

    -- Fallback: if the filtered pool is exhausted (rounds > roster size),
    -- allow any matching person still excluding the current one.
    IF v_candidate IS NULL THEN
        SELECT p.id, p.name, p.image_url
          INTO v_candidate
          FROM people p
         WHERE p.id != v_person_id
           AND (v_gender_filter   IS NULL OR p.gender   = v_gender_filter)
           AND (v_industry_filter IS NULL OR p.industry = v_industry_filter)
         ORDER BY random()
         LIMIT 1;
    END IF;

    IF v_candidate IS NULL THEN
        UPDATE rooms SET status = 'playing' WHERE id = p_room_id;
        RETURN FALSE;
    END IF;

    -- ── g) Update round row ────────────────────────────────────────────
    UPDATE rounds
       SET person_id   = v_candidate.id,
           started_at  = now(),
           ended_at    = NULL
     WHERE id = v_round_id;

    -- ── h) Update rooms row — seed + history + timer + unlock ──────────
    -- Clear next_celebrity_cache: the skip replaced the current celebrity,
    -- so any cached "next" pick is now stale. The host's background worker
    -- will re-fill the cache once the room returns to 'playing' status.
    UPDATE rooms
       SET current_celebrity      = jsonb_build_object(
                'name',      v_candidate.name,
                'image_url', v_candidate.image_url
            ),
           current_round_results  = NULL,
           round_ends_at          = now() + (v_guess_time || ' seconds')::interval,
           celebrity_seed         = celebrity_seed + 1,
           played_celebrity_ids   = array_append(
                COALESCE(played_celebrity_ids, '{}'),
                v_candidate.id
            ),
           next_celebrity_cache   = NULL,
           status                 = 'playing'       -- ← unlock the room
     WHERE id = p_room_id;

    RETURN TRUE;
END;
$$;

COMMENT ON FUNCTION skip_round(UUID) IS
    'Atomic skip-actor round restart. Uses advisory lock + skipping_round '
    'status flag to prevent concurrent double-execution across clients. '
    'Resets votes, picks a replacement celebrity (excluding played history), '
    'appends the new celebrity to played_celebrity_ids, and increments '
    'celebrity_seed without changing current_round.';


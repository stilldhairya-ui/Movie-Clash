-- ============================================================================
-- Migration: Player lifecycle rewrite — rejoin UPSERT + instant exit RPC
-- ============================================================================
-- Two changes that eliminate stale/ghost player rows:
--
-- 1. Composite-key uniqueness for authenticated players. The original design
--    asked for an UPSERT keyed on (room_code, user_id). The real schema keys
--    players by `room_id` (the 4-digit code lives on `rooms.code`) and links
--    accounts through the nullable `room_players.user_id` column, so the
--    equivalent guarantee is a PARTIAL UNIQUE INDEX on (room_id, user_id):
--    exactly one seat per authenticated user per room. Besides backing the
--    server action's rejoin (SELECT existing → UPDATE its stale name, or
--    INSERT), it turns a concurrent double-join race into a constraint error
--    instead of a duplicate ghost row.
--
-- 2. handle_player_exit_instant(room_code, leaving_user_id) — RPC. Same
--    cleanup semantics as `handle_player_exit` (remove the row, promote the
--    earliest remaining joiner to host, purge empty rooms via the ON DELETE
--    CASCADE chain) but as a SEPARATE function so PRESENCE-observed
--    departures (crashed/closed tabs) can run cleanup independently without
--    altering the existing voluntary-exit path.
--
-- 3. Defense in depth already exists: `trg_room_players_cleanup` (created in
--    20260804000001) runs on EVERY room_players DELETE and migrates the host /
--    purges the room atomically with the delete itself — so this migration
--    only needs the function + grants.

-- ════════════════════════════════════════════════════════════════════════════
-- 1.  One seat per authenticated user per room (UPSERT backbone)
-- ════════════════════════════════════════════════════════════════════════════
-- NULL user_id rows (pre-anon-auth guests) are exempt so the guest flow is
-- unaffected. If the database already contains duplicate (room_id, user_id)
-- rows from a prior race, resolve them before running this migration.

CREATE UNIQUE INDEX IF NOT EXISTS idx_room_players_room_user
    ON room_players (room_id, user_id)
    WHERE user_id IS NOT NULL;

-- ════════════════════════════════════════════════════════════════════════════
-- 2.  handle_player_exit_instant(room_code, leaving_user_id) — RPC
-- ════════════════════════════════════════════════════════════════════════════
-- Invoked by clients that observe (via Supabase Presence) another player's
-- presence dropping — i.e. a closed tab — and instantly removes that player
-- from the room, migrating host privileges and purging empty rooms.
--
-- SECURITY DEFINER: RLS lets players delete only their OWN row, but a crashed
-- tab cannot call anything — so a *remaining* player must be able to remove
-- the departed player's row. The function bypasses RLS but re-checks
-- authorization explicitly (caller must be the leaving player or a member).
--
-- RLS recap (20260723190011):
--   - rooms DELETE has NO policy → only this SECURITY DEFINER function (or the
--     service role) can purge a room.
--   - room_players DELETE is self-only → the DEFINER owner is required here.

CREATE OR REPLACE FUNCTION handle_player_exit_instant(
    room_code_param TEXT,
    leaving_user_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    room_id_var  UUID;
    was_host     BOOLEAN;
    players_left INT;
    next_host_id UUID;
BEGIN
    -- ── Argument / authorization guards ───────────────────────────────────
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'authentication required';
    END IF;
    IF leaving_user_id IS NULL THEN
        RAISE EXCEPTION 'leaving_user_id is required';
    END IF;

    -- Resolve the room by its 4-digit code.
    SELECT id INTO room_id_var
      FROM rooms
     WHERE code = room_code_param;

    IF room_id_var IS NULL THEN
        RETURN;   -- Room already gone — nothing to clean up.
    END IF;

    -- The caller must be the leaving player themselves, or an existing member
    -- of the room. Presence-leave detection runs on OTHER clients, so those
    -- clients need the right to run cleanup — but an outsider must not be able
    -- to nuke a room they are not part of.
    IF auth.uid() <> leaving_user_id
       AND NOT EXISTS (
            SELECT 1
              FROM room_players
             WHERE room_id   = room_id_var
               AND user_id   = auth.uid()
       ) THEN
        RAISE EXCEPTION 'not authorized to remove this player';
    END IF;

    -- ── 1. Was the leaving player the host? ──────────────────────────────
    SELECT is_host INTO was_host
      FROM room_players
     WHERE room_id = room_id_var
       AND user_id = leaving_user_id;

    -- ── 2. Remove the player from the room ────────────────────────────────
    DELETE FROM room_players
     WHERE room_id = room_id_var
       AND user_id = leaving_user_id;

    -- ── 3. How many players remain? ───────────────────────────────────────
    SELECT COUNT(*) INTO players_left
      FROM room_players
     WHERE room_id = room_id_var;

    -- ── 4a. Empty room → delete it. Cascade purges all related rows. ──────
    IF players_left = 0 THEN
        DELETE FROM rooms WHERE id = room_id_var;
        RETURN;
    END IF;

    -- ── 4b. Host left but players remain → promote the earliest joiner. ───
    IF was_host THEN
        SELECT id INTO next_host_id
          FROM room_players
         WHERE room_id = room_id_var
         ORDER BY joined_at ASC, sort_order ASC
         LIMIT 1;

        IF next_host_id IS NOT NULL THEN
            UPDATE room_players
               SET is_host = true
             WHERE id = next_host_id;
        END IF;
    END IF;
END;
$$;

-- Only authenticated players may invoke it (anonymously signed-in users count).
REVOKE ALL ON FUNCTION handle_player_exit_instant(TEXT, UUID) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION handle_player_exit_instant(TEXT, UUID) TO authenticated;

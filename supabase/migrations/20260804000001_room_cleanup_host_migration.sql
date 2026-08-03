-- ============================================================================
-- Migration: Automated room cleanup + host migration
-- ============================================================================
-- Handles players leaving a room gracefully (clicking "Leave") or abruptly
-- (closing the browser tab). Supabase Presence broadcasts join/leave events;
-- the remaining clients detect a departure and call `handle_player_exit(...)`
-- to remove the row, migrate host privileges, and purge empty rooms.
--
-- Schema notes (the room is keyed by `room_id`, NOT `room_code`, and the host
-- is `room_players.is_host`, NOT a `rooms.host_id` column):
--   room_players.room_id  → rooms.id      (ON DELETE CASCADE — see below)
--   rounds.room_id        → rooms.id      (ON DELETE CASCADE)
--   submissions.round_id  → rounds.id     (ON DELETE CASCADE)
--   round_skips           → rounds/room_players (ON DELETE CASCADE)
-- So deleting a single `rooms` row purges every related record automatically.


-- ════════════════════════════════════════════════════════════════════════════
-- 1.  Ensure room_players.room_id → rooms.id is ON DELETE CASCADE
-- ════════════════════════════════════════════════════════════════════════════
-- Already declared at table creation (20260723190006). This block re-asserts
-- it idempotently so the guarantee survives schema drift / manual edits.

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1
          FROM pg_constraint c
          JOIN pg_attribute a
            ON a.attrelid = c.conrelid
           AND a.attnum = ANY (c.conkey)
         WHERE c.contype   = 'f'
           AND c.conrelid  = 'room_players'::regclass
           AND a.attname   = 'room_id'
           AND c.confdeltype = 'c'   -- 'c' = CASCADE
    ) THEN
        ALTER TABLE room_players
            DROP CONSTRAINT IF EXISTS room_players_room_id_fkey;

        ALTER TABLE room_players
            ADD CONSTRAINT room_players_room_id_fkey
            FOREIGN KEY (room_id) REFERENCES rooms (id) ON DELETE CASCADE;
    END IF;
END $$;


-- ════════════════════════════════════════════════════════════════════════════
-- 2.  handle_player_exit(room_code, leaving_user_id) — RPC
-- ════════════════════════════════════════════════════════════════════════════
-- Called by clients that observe (via Presence) another player departing, and
-- by the departing player themselves on a voluntary exit.
--
-- SECURITY DEFINER: RLS lets players delete only their OWN row, but a crashed
-- tab cannot call the RPC — so a *remaining* player must be able to remove the
-- departed player's row. The function bypasses RLS but re-checks authorization
-- explicitly (see below).
--
-- RLS recap (20260723190011):
--   - rooms DELETE has NO policy → only this SECURITY DEFINER function (or the
--     service role) can purge a room.
--   - room_players DELETE is self-only → the DEFINER owner is required here.

CREATE OR REPLACE FUNCTION handle_player_exit(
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
REVOKE ALL ON FUNCTION handle_player_exit(TEXT, UUID) FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION handle_player_exit(TEXT, UUID) TO authenticated;


-- ════════════════════════════════════════════════════════════════════════════
-- 3.  Host-migration + room-cleanup trigger (defense in depth)
-- ════════════════════════════════════════════════════════════════════════════
-- Runs on EVERY room_players DELETE regardless of how it happened (the RPC
-- above, a player deleting their own row via the RLS "Players can leave rooms"
-- policy, or a host/admin action). Keeps host migration + room purge atomic
-- with the delete itself. Idempotent with the RPC's own logic.
--
-- SECURITY DEFINER is required: a plain anon user deleting their own row runs
-- the trigger with anon privileges, which cannot DELETE rooms (no policy).

CREATE OR REPLACE FUNCTION on_room_player_deleted()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    players_left INT;
    next_host_id UUID;
BEGIN
    -- If the deleted row was the host, promote the earliest remaining joiner.
    IF OLD.is_host THEN
        SELECT id INTO next_host_id
          FROM room_players
         WHERE room_id = OLD.room_id
         ORDER BY joined_at ASC, sort_order ASC
         LIMIT 1;

        IF next_host_id IS NOT NULL THEN
            UPDATE room_players
               SET is_host = true
             WHERE id = next_host_id;
        END IF;
    END IF;

    -- If the room is now empty, purge it. ON DELETE CASCADE clears every
    -- related room_players / rounds / submissions / round_skips row.
    SELECT COUNT(*) INTO players_left
      FROM room_players
     WHERE room_id = OLD.room_id;

    IF players_left = 0 THEN
        DELETE FROM rooms WHERE id = OLD.room_id;
    END IF;

    RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_room_players_cleanup ON room_players;

CREATE TRIGGER trg_room_players_cleanup
    AFTER DELETE ON room_players
    FOR EACH ROW
    EXECUTE FUNCTION on_room_player_deleted();

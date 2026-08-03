-- ============================================================================
-- Migration: Row Level Security
-- ============================================================================
--
-- Auth model:
--   All players must authenticate (anonymous or email) before any write.
--   The app should call supabase.auth.signInAnonymously() on first visit
--   if no session exists. This gives every visitor an auth.uid().
--
-- Access matrix:
--   people / titles / person_titles  →  public read-only (game content)
--   rooms                            →  public read, auth create, host update
--   room_players                     →  public read, auth join (self), self write
--   rounds                           →  member read, host write
--   submissions                      →  member read, self insert
--
-- "member" = the user has a row in room_players for that room
-- "host"   = the user's room_players row has is_host = true
-- "self"   = the user's room_players row matches the target row
-- ============================================================================


-- ════════════════════════════════════════════════════════════════════════════
-- 1.  Enable RLS on every table
-- ════════════════════════════════════════════════════════════════════════════

ALTER TABLE people          ENABLE ROW LEVEL SECURITY;
ALTER TABLE titles          ENABLE ROW LEVEL SECURITY;
ALTER TABLE person_titles   ENABLE ROW LEVEL SECURITY;
ALTER TABLE rooms           ENABLE ROW LEVEL SECURITY;
ALTER TABLE room_players    ENABLE ROW LEVEL SECURITY;
ALTER TABLE rounds          ENABLE ROW LEVEL SECURITY;
ALTER TABLE submissions     ENABLE ROW LEVEL SECURITY;


-- ════════════════════════════════════════════════════════════════════════════
-- 2.  Helper functions (STABLE, SECURITY INVOKER — runs as the caller)
-- ════════════════════════════════════════════════════════════════════════════

-- Returns the calling user's player row ID for a given room, or NULL.
CREATE OR REPLACE FUNCTION get_my_player_id(target_room_id UUID)
RETURNS UUID
LANGUAGE sql STABLE
AS $$
  SELECT id
    FROM room_players
   WHERE room_id = target_room_id
     AND user_id = auth.uid()
   LIMIT 1;
$$;

-- Returns TRUE if the calling user has any player row in the room.
CREATE OR REPLACE FUNCTION is_room_member(target_room_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM room_players
     WHERE room_id = target_room_id
       AND user_id = auth.uid()
  );
$$;

-- Returns TRUE if the calling user is the host of the room.
CREATE OR REPLACE FUNCTION is_room_host(target_room_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM room_players
     WHERE room_id = target_room_id
       AND user_id = auth.uid()
       AND is_host = true
  );
$$;

-- Returns TRUE if the given player row belongs to the calling user.
CREATE OR REPLACE FUNCTION is_my_player(target_player_id UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM room_players
     WHERE id = target_player_id
       AND user_id = auth.uid()
  );
$$;


-- ════════════════════════════════════════════════════════════════════════════
-- 3.  Policies — people  (public read-only game content)
-- ════════════════════════════════════════════════════════════════════════════

CREATE POLICY "People are viewable by everyone"
  ON people FOR SELECT
  USING (true);

-- No INSERT / UPDATE / DELETE policies — data managed by migrations & seed only.


-- ════════════════════════════════════════════════════════════════════════════
-- 4.  Policies — titles  (public read-only game content)
-- ════════════════════════════════════════════════════════════════════════════

CREATE POLICY "Titles are viewable by everyone"
  ON titles FOR SELECT
  USING (true);


-- ════════════════════════════════════════════════════════════════════════════
-- 5.  Policies — person_titles  (public read-only game content)
-- ════════════════════════════════════════════════════════════════════════════

CREATE POLICY "Person-title links are viewable by everyone"
  ON person_titles FOR SELECT
  USING (true);


-- ════════════════════════════════════════════════════════════════════════════
-- 6.  Policies — rooms
-- ════════════════════════════════════════════════════════════════════════════

-- Public read: join page must look up room by code.
-- The 4-digit code is the shareable token; restricting reads here adds no
-- security since Realtime subscriptions also need SELECT access.
CREATE POLICY "Rooms are viewable by everyone"
  ON rooms FOR SELECT
  USING (true);

-- Any authenticated user may create a room.
CREATE POLICY "Authenticated users can create rooms"
  ON rooms FOR INSERT
  WITH CHECK (auth.uid() IS NOT NULL);

-- Only the host may update settings or change room status.
CREATE POLICY "Host can update room settings"
  ON rooms FOR UPDATE
  USING (is_room_host(id));

-- No DELETE policy → no client can delete rooms (denied by default with RLS).


-- ════════════════════════════════════════════════════════════════════════════
-- 7.  Policies — room_players
-- ════════════════════════════════════════════════════════════════════════════

-- Public read: lobby must display the full player list, and Realtime
-- subscriptions need SELECT to deliver CDC events.
CREATE POLICY "Room players are viewable by everyone"
  ON room_players FOR SELECT
  USING (true);

-- Joining: the user must be authenticated and must set user_id = auth.uid().
-- The server-side max-8 trigger (enforce_max_players) still applies.
CREATE POLICY "Authenticated users can join rooms"
  ON room_players FOR INSERT
  WITH CHECK (
    auth.uid() IS NOT NULL
    AND user_id = auth.uid()
  );

-- Self-update: name, avatar, color, is_ready.  The host also uses UPDATE
-- to set score, but that targets a different player's row.  We allow the
-- host to update any player in their room via a second policy.
CREATE POLICY "Players can update their own row"
  ON room_players FOR UPDATE
  USING (user_id = auth.uid());

-- Host can update any player row in their room (for scoring, kick, etc.)
CREATE POLICY "Host can update any player in their room"
  ON room_players FOR UPDATE
  USING (is_room_host(room_id));

-- Leaving: players may delete their own row.
CREATE POLICY "Players can leave rooms"
  ON room_players FOR DELETE
  USING (user_id = auth.uid());


-- ════════════════════════════════════════════════════════════════════════════
-- 8.  Policies — rounds
-- ════════════════════════════════════════════════════════════════════════════

-- Members of the room can read all rounds (needed for Realtime + scoreboard).
CREATE POLICY "Room members can view rounds"
  ON rounds FOR SELECT
  USING (is_room_member(room_id));

-- Only the host may create a round.
CREATE POLICY "Host can create rounds"
  ON rounds FOR INSERT
  WITH CHECK (is_room_host(room_id));

-- Only the host may update rounds (start / end timestamps).
CREATE POLICY "Host can update rounds"
  ON rounds FOR UPDATE
  USING (is_room_host(room_id));

-- No DELETE policy — rounds are never deleted.


-- ════════════════════════════════════════════════════════════════════════════
-- 9.  Policies — submissions
-- ════════════════════════════════════════════════════════════════════════════

-- Any member of the room that owns the round may read all submissions
-- (needed for scoreboard, duplicate detection, Realtime).
CREATE POLICY "Room members can view submissions"
  ON submissions FOR SELECT
  USING (
    is_room_member(
      (SELECT room_id FROM rounds WHERE id = submissions.round_id)
    )
  );

-- A player may insert exactly their own submission.  We verify:
--   1. The room_player_id belongs to the calling user  (is_my_player)
--   2. That player belongs to the same room as the round (FK already enforces
--      this, but we double-check to prevent cross-room injection).
CREATE POLICY "Players can submit their own answers"
  ON submissions FOR INSERT
  WITH CHECK (
    is_my_player(room_player_id)
    AND EXISTS (
      SELECT 1
        FROM room_players rp
        JOIN rounds r ON r.room_id = rp.room_id
       WHERE rp.id = room_player_id
         AND r.id  = round_id
    )
  );

-- No UPDATE policy — scoring (is_duplicate, score_change, title_id) is
-- handled by a server-side function using the service role key.
-- No DELETE policy — submissions are never deleted.


-- ════════════════════════════════════════════════════════════════════════════
-- 10. Realtime compatibility
-- ════════════════════════════════════════════════════════════════════════════
--
-- Supabase Realtime (postgres_changes) respects RLS.  For CDC to deliver
-- events to a client, the client must pass the SELECT policy on the table.
--
-- rooms, room_players: SELECT is public → all subscribers receive events.
-- rounds, submissions: SELECT requires room membership (is_room_member).
--   The client must have joined the room (auth.uid() in room_players)
--   before subscribing.  This is the intended behaviour.

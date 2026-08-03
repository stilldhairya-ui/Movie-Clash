"use server";

import { createAdminClient } from "@/lib/supabase/admin";

const ROOM_EXPIRY_HOURS = 24;

/**
 * Server action: delete stale rooms and their related data.
 * Rooms in "waiting" or "finished" status older than ROOM_EXPIRY_HOURS are removed.
 * "playing" rooms are left alone (active games).
 */
export async function cleanupStaleRooms(): Promise<{
  deleted: number;
  errors: string[];
}> {
  const supabase = createAdminClient();
  const errors: string[] = [];
  let deleted = 0;

  const cutoff = new Date(Date.now() - ROOM_EXPIRY_HOURS * 60 * 60 * 1000).toISOString();

  // Find stale rooms (waiting or finished)
  const { data: staleRooms, error: fetchError } = await supabase
    .from("rooms")
    .select("id, status")
    .in("status", ["waiting", "finished"])
    .lt("created_at", cutoff);

  if (fetchError) {
    errors.push(`Failed to fetch stale rooms: ${fetchError.message}`);
    return { deleted, errors };
  }

  if (!staleRooms || staleRooms.length === 0) {
    return { deleted: 0, errors: [] };
  }

  const roomIds = staleRooms.map((r) => r.id);

  // Delete in order: submissions -> rounds -> room_players -> rooms
  // (respects foreign key constraints)

  // 1. Delete submissions for rounds in these rooms
  const { data: rounds } = await supabase
    .from("rounds")
    .select("id")
    .in("room_id", roomIds);

  if (rounds && rounds.length > 0) {
    const roundIds = rounds.map((r) => r.id);
    const { error } = await supabase
      .from("submissions")
      .delete()
      .in("round_id", roundIds);
    if (error) errors.push(`Failed to delete submissions: ${error.message}`);
  }

  // 2. Delete rounds
  const { error: roundsErr } = await supabase
    .from("rounds")
    .delete()
    .in("room_id", roomIds);
  if (roundsErr) errors.push(`Failed to delete rounds: ${roundsErr.message}`);

  // 3. Delete room_players
  const { error: playersErr } = await supabase
    .from("room_players")
    .delete()
    .in("room_id", roomIds);
  if (playersErr) errors.push(`Failed to delete players: ${playersErr.message}`);

  // 4. Delete rooms
  const { error: roomsErr } = await supabase
    .from("rooms")
    .delete()
    .in("id", roomIds);
  if (roomsErr) errors.push(`Failed to delete rooms: ${roomsErr.message}`);
  else deleted = staleRooms.length;

  return { deleted, errors };
}

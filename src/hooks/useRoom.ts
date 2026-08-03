"use client";

import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { onPostgresChanges } from "@/lib/supabase/realtime";
import type { DbRoom } from "@/types/realtime";

/**
 * Subscribes to room state changes (status, settings) via Postgres CDC.
 *
 * - Fetches the initial room row on mount.
 * - Listens for UPDATE and DELETE events on the `rooms` table.
 * - Returns a stable `updateRoom` helper for the host to push setting changes.
 *
 * Synchronized game start:
 * Every client (host AND guests) watches the `status` field on this same row.
 * The exact millisecond a payload arrives with `status === "playing"` we push
 * the page to the gameplay screen (`/room/<code>/play`). Nobody navigates on
 * their own click — the rooms-row UPDATE is the single source of truth, so all
 * players arrive at the same celebrity simultaneously.
 *
 * Execution-order rule: every `.on("postgres_changes", ...)` callback is fully
 * registered BEFORE `.subscribe()` is invoked. Calling `.on()` on a channel that
 * has already subscribed throws "tried to register a postgres_changes callback
 * on a channel that has already invoked .subscribe()".
 */
export function useRoom(roomCode: string) {
  const [room, setRoom] = useState<DbRoom | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  useEffect(() => {
    if (!roomCode) return;

    const supabase = createClient();
    const code = roomCode.trim();
    const gamePath = `/room/${code}/play`;

    // React to a room payload: store it, and route to the game screen the
    // instant the room flips to PLAYING (unless we are already there).
    const applyRoomUpdate = (next: DbRoom) => {
      setRoom(next);
      if (
        next.status === "playing" &&
        typeof window !== "undefined" &&
        window.location.pathname !== gamePath
      ) {
        router.push(gamePath);
      }
    };

    // ── Initial fetch ──
    (async () => {
      const { data, error } = await supabase
        .from("rooms")
        .select("*")
        .eq("code", code)
        .single();

      if (!error && data) {
        // Handles a player refreshing straight into an already-running game.
        applyRoomUpdate(data as DbRoom);
      }
      setLoading(false);
    })();

    // ── Realtime subscription ──
    // NOTE: this uses its own "room-state:<code>" topic rather than the shared
    // "room:<code>" channel managed by useRealtimeChannel. supabase.channel()
    // REUSES channels by topic name, and the shared one is already subscribed,
    // so calling .on("postgres_changes", ...) on it would throw the
    // "already invoked .subscribe()" error.
    const channel = onPostgresChanges<DbRoom>(
      `room-state:${roomCode}`,
      { event: "UPDATE", schema: "public", table: "rooms", filter: `code=eq.${code}` },
      (payload) => {
        applyRoomUpdate(payload.new);
      }
    );

    onPostgresChanges<DbRoom>(
      channel,
      { event: "DELETE", schema: "public", table: "rooms", filter: `code=eq.${code}` },
      () => {
        setRoom(null);
      }
    );

    // All listeners are registered — only now subscribe.
    channel.subscribe((status) => {
      if (status === "SUBSCRIBED") {
        console.log("Cleanly synchronized with the room channel");
      }
    });

    // Cleanly unsubscribe on unmount / dependency change so stale listeners
    // never clash with a fresh subscription.
    return () => {
      supabase.removeChannel(channel);
    };
  }, [roomCode, router]);

  const updateRoom = useCallback(
    async (updates: Partial<Pick<DbRoom, "status" | "category" | "industry" | "initial_points" | "num_rounds" | "guess_time">>) => {
      if (!room) return { error: new Error("Room not loaded") };
      const { error } = await createClient()
        .from("rooms")
        .update(updates)
        .eq("id", room.id);
      return { error };
    },
    [room]
  );

  return { room, loading, updateRoom };
}

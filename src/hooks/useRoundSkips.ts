"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import { onPostgresChanges } from "@/lib/supabase/realtime";
import { ensureAnonAuth } from "@/lib/auth";
import type { RealtimeChannel } from "@supabase/supabase-js";
import type { DbRoundSkip } from "@/types/realtime";

/**
 * Subscribes to "Skip Actor" votes for a specific round.
 *
 * - Fetches existing votes on mount.
 * - Listens for INSERT / DELETE on `round_skips` scoped to the round.
 * - `toggleSkip` inserts the caller's vote (or removes it if already voted).
 */
export function useRoundSkips(roundId: string | null) {
  const [skipVotes, setSkipVotes] = useState<DbRoundSkip[]>([]);
  const channelRef = useRef<RealtimeChannel | null>(null);

  useEffect(() => {
    if (!roundId) {
      setSkipVotes([]);
      return;
    }

    const supabase = createClient();

    // ── Initial fetch ──
    (async () => {
      const { data, error } = await supabase
        .from("round_skips")
        .select("*")
        .eq("round_id", roundId);
      if (!error && data) {
        setSkipVotes(data as DbRoundSkip[]);
      }
    })();

    // ── Realtime subscription ──
    const channel = supabase.channel(`round_skips:${roundId}`);

    onPostgresChanges<DbRoundSkip>(
      channel,
      { event: "INSERT", schema: "public", table: "round_skips", filter: `round_id=eq.${roundId}` },
      (payload) => {
        setSkipVotes((prev) =>
          prev.some((v) => v.id === payload.new.id) ? prev : [...prev, payload.new]
        );
      }
    );

    onPostgresChanges<DbRoundSkip>(
      channel,
      { event: "DELETE", schema: "public", table: "round_skips", filter: `round_id=eq.${roundId}` },
      (payload) => {
        setSkipVotes((prev) => prev.filter((v) => v.id !== payload.old.id));
      }
    );

    channel.subscribe();
    channelRef.current = channel;

    return () => {
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [roundId]);

  const toggleSkip = useCallback(
    async (roomPlayerId: string) => {
      if (!roundId) return { error: new Error("No round ID") };
      await ensureAnonAuth();
      const supabase = createClient();

      const existing = skipVotes.find((v) => v.room_player_id === roomPlayerId);
      if (existing) {
        const { error } = await supabase.from("round_skips").delete().eq("id", existing.id);
        return { error };
      }

      const { error } = await supabase
        .from("round_skips")
        .insert({ round_id: roundId, room_player_id: roomPlayerId });
      return { error };
    },
    [roundId, skipVotes]
  );

  return {
    skipVotes,
    skipCount: skipVotes.length,
    toggleSkip,
  };
}

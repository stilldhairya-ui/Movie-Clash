"use client";

import { useState, useEffect, useRef } from "react";
import { createClient } from "@/lib/supabase/client";
import { onPostgresChanges } from "@/lib/supabase/realtime";
import type { RealtimeChannel } from "@supabase/supabase-js";
import type { CurrentCelebrity } from "@/types/database";
import type { DbRoom } from "@/types/realtime";

/**
 * Exposes the room's pre-fetched celebrity cache to every client.
 *
 * When the host's background worker writes a celebrity to
 * `rooms.next_celebrity_cache`, every connected client receives that
 * update via Realtime and stores it locally. When a round ends or a
 * skip fires, the transition reads this cached celebrity instantly —
 * no mid-transition database query.
 *
 * Returns:
 *  - `cachedCelebrity` — the pre-fetched celebrity (or null).
 *  - `consumeCache()` — atomically reads AND clears the local cache
 *    so it can only be used once per round.
 */
export function useCelebrityCache(roomId: string | null) {
  const [cachedCelebrity, setCachedCelebrity] = useState<CurrentCelebrity | null>(null);
  const channelRef = useRef<RealtimeChannel | null>(null);

  useEffect(() => {
    if (!roomId) {
      setCachedCelebrity(null);
      return;
    }

    const supabase = createClient();

    // ── Initial fetch ──
    (async () => {
      const { data } = await supabase
        .from("rooms")
        .select("next_celebrity_cache")
        .eq("id", roomId)
        .maybeSingle();
      if (data?.next_celebrity_cache) {
        setCachedCelebrity(data.next_celebrity_cache as CurrentCelebrity);
      }
    })();

    // ── Realtime subscription ──
    const channel = supabase.channel(`celebrity-cache:${roomId}`);

    onPostgresChanges<DbRoom>(
      channel,
      { event: "UPDATE", schema: "public", table: "rooms", filter: `id=eq.${roomId}` },
      (payload) => {
        const next = payload.new.next_celebrity_cache as CurrentCelebrity | null;
        setCachedCelebrity(next ?? null);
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
  }, [roomId]);

  /**
   * Atomically reads the cached celebrity and clears the local reference
   * so it can only be consumed once. Returns the celebrity or null if
   * nothing was cached.
   */
  const consumeCache = (): CurrentCelebrity | null => {
    const value = cachedCelebrity;
    setCachedCelebrity(null);
    return value;
  };

  return { cachedCelebrity, consumeCache };
}

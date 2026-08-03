"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { createClient } from "@/lib/supabase/client";
import { onPostgresChanges } from "@/lib/supabase/realtime";
import type { RealtimeChannel } from "@supabase/supabase-js";
import type { DbRound, DbPerson } from "@/types/realtime";

export interface RoundWithPerson extends DbRound {
  person: DbPerson | null;
}

/**
 * Subscribes to rounds for a room, returning the full list and the current
 * (latest) round. When a new round is inserted, it becomes the current round.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function useRound(roomId: string | null, _totalRounds: number) {
  const [rounds, setRounds] = useState<RoundWithPerson[]>([]);
  const [loading, setLoading] = useState(true);
  const channelRef = useRef<RealtimeChannel | null>(null);

  useEffect(() => {
    if (!roomId) return;

    const supabase = createClient();

    // ── Initial fetch ──
    (async () => {
      const { data, error } = await supabase
        .from("rounds")
        .select("*, people(*)")
        .eq("room_id", roomId)
        .order("round_number", { ascending: true });

      if (!error && data) {
        setRounds(
          data.map((r) => ({
            ...r,
            person: r.people as DbPerson | null,
          })) as RoundWithPerson[]
        );
      }
      setLoading(false);
    })();

    // ── Realtime subscription ──
    const channel = supabase.channel(`rounds:${roomId}`);

    onPostgresChanges<DbRound>(
      channel,
      { event: "INSERT", schema: "public", table: "rounds", filter: `room_id=eq.${roomId}` },
      async (payload) => {
        const { data: person } = await supabase
          .from("people")
          .select("*")
          .eq("id", payload.new.person_id)
          .single();

        setRounds((prev) => {
          if (prev.some((r) => r.id === payload.new.id)) return prev;
          return [...prev, { ...payload.new, person: person as DbPerson | null }]
            .sort((a, b) => a.round_number - b.round_number);
        });
      }
    );

    onPostgresChanges<DbRound>(
      channel,
      { event: "UPDATE", schema: "public", table: "rounds", filter: `room_id=eq.${roomId}` },
      async (payload) => {
        // A skipped round swaps person_id — refetch the person so the UI shows
        // the brand-new celebrity.
        const { data: person } = await supabase
          .from("people")
          .select("*")
          .eq("id", payload.new.person_id)
          .single();

        setRounds((prev) =>
          prev.map((r) =>
            r.id === payload.new.id
              ? { ...r, ...payload.new, person: (person as DbPerson | null) ?? r.person }
              : r
          )
        );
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

  const currentRound = useMemo(
    () => (rounds.length === 0 ? null : rounds[rounds.length - 1]),
    [rounds]
  );

  const endRound = useCallback(async (roundId: string) => {
    const { error } = await createClient()
      .from("rounds")
      .update({ ended_at: new Date().toISOString() })
      .eq("id", roundId);
    return { error };
  }, []);

  return { rounds, currentRound, loading, endRound };
}

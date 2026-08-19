"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { createClient } from "@/lib/supabase/client";
import { onPostgresChanges } from "@/lib/supabase/realtime";
import { normalizeAnswer } from "@/lib/normalize";
import { ensureAnonAuth } from "@/lib/auth";
import type { RealtimeChannel } from "@supabase/supabase-js";
import type { DbSubmission, DbRoomPlayer } from "@/types/realtime";

export interface SubmissionWithPlayer extends DbSubmission {
  player: Pick<DbRoomPlayer, "id" | "name" | "avatar" | "color"> | null;
}

async function fetchPlayer(
  playerId: string
): Promise<Pick<DbRoomPlayer, "id" | "name" | "avatar" | "color"> | null> {
  const { data } = await createClient()
    .from("room_players")
    .select("id, name, avatar, color")
    .eq("id", playerId)
    .single();
  return (data as Pick<DbRoomPlayer, "id" | "name" | "avatar" | "color">) ?? null;
}

/**
 * Subscribes to submissions for a specific round.
 *
 * - Fetches existing submissions with player info on mount.
 * - Listens for INSERT and UPDATE on `submissions` scoped to the round.
 * - `submitAnswer` inserts the player's answer.
 * - Returns derived state: `submittedCount`, `submittedPlayerIds`.
 */
export function useSubmissions(roundId: string | null) {
  const [submissions, setSubmissions] = useState<SubmissionWithPlayer[]>([]);
  const [loading, setLoading] = useState(true);
  const channelRef = useRef<RealtimeChannel | null>(null);

  useEffect(() => {
    if (!roundId) {
      setSubmissions([]);
      setLoading(false);
      return;
    }

    // Reset immediately. The previous round's submissions must never leak into
    // this round's derived counts — otherwise `submittedCount >= totalPlayers`
    // flips true the instant the new round goes live and the round is settled
    // as a blank round (-5 for everyone) before anyone can type an answer.
    setSubmissions([]);
    setLoading(true);

    const supabase = createClient();

    // ── Initial fetch ──
    (async () => {
      const { data, error } = await supabase
        .from("submissions")
        .select("*, room_players(id, name, avatar, color)")
        .eq("round_id", roundId);

      if (!error && data) {
        setSubmissions(
          data.map((s) => ({
            ...s,
            player: s.room_players as SubmissionWithPlayer["player"],
          })) as SubmissionWithPlayer[]
        );
      }
      setLoading(false);
    })();

    // ── Realtime subscription ──
    const channel = supabase.channel(`submissions:${roundId}`);

    onPostgresChanges<DbSubmission>(
      channel,
      { event: "INSERT", schema: "public", table: "submissions", filter: `round_id=eq.${roundId}` },
      (payload) => {
        // Fetch player data, then merge
        fetchPlayer(payload.new.room_player_id).then((player) => {
          setSubmissions((prev) => {
            if (prev.some((s) => s.id === payload.new.id)) return prev;
            return [...prev, { ...payload.new, player }];
          });
        });
      }
    );

    onPostgresChanges<DbSubmission>(
      channel,
      { event: "UPDATE", schema: "public", table: "submissions", filter: `round_id=eq.${roundId}` },
      (payload) => {
        setSubmissions((prev) =>
          prev.map((s) => (s.id === payload.new.id ? { ...s, ...payload.new } : s))
        );
      }
    );

    // A skipped round deletes every submission — clear them locally.
    onPostgresChanges<DbSubmission>(
      channel,
      { event: "DELETE", schema: "public", table: "submissions", filter: `round_id=eq.${roundId}` },
      (payload) => {
        setSubmissions((prev) => prev.filter((s) => s.id !== payload.old.id));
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

  const submitAnswer = useCallback(
    async (roomPlayerId: string, answer: string, celebrityId: string) => {
      if (!roundId) return { data: null, error: new Error("No round ID") };

      const trimmed = answer.trim();
      if (!trimmed) return { data: null, error: new Error("Answer cannot be empty") };
      if (trimmed.length > 200) return { data: null, error: new Error("Answer too long (max 200 characters)") };

      const normalized = normalizeAnswer(trimmed);
      await ensureAnonAuth();

      const { data, error } = await createClient()
        .from("submissions")
        .insert({
          round_id: roundId,
          room_player_id: roomPlayerId,
          answer,
          normalized,
          is_duplicate: false,
          score_change: 0,
          celebrity_id: celebrityId,
        })
        .select("*, room_players(id, name, avatar, color)")
        .single();

      if (!error && data) {
        const sub: SubmissionWithPlayer = {
          ...data,
          player: data.room_players as SubmissionWithPlayer["player"],
        };
        setSubmissions((prev) => {
          if (prev.some((s) => s.id === sub.id)) return prev;
          return [...prev, sub];
        });
      }

      return { data: data as SubmissionWithPlayer | null, error };
    },
    [roundId]
  );

  const submittedPlayerIds = useMemo(
    () => new Set(submissions.map((s) => s.room_player_id)),
    [submissions]
  );

  return {
    submissions,
    loading,
    submittedPlayerIds,
    submittedCount: submissions.length,
    submitAnswer,
  };
}

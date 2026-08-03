"use client";

import { useEffect, useMemo, useState } from "react";
import { ensureAnonAuth } from "@/lib/auth";
import { useRealtimeChannel } from "./useRealtimeChannel";
import { useRoom } from "./useRoom";
import { useRoomPlayers } from "./useRoomPlayers";
import { useRoomPresence } from "./useRoomPresence";
import { useRound } from "./useRound";
import { useSubmissions } from "./useSubmissions";
import { useTimer } from "./useTimer";
import type { DbRoom, DbRoomPlayer } from "@/types/realtime";
import type { SubmissionWithPlayer } from "./useSubmissions";
import type { RoundWithPerson } from "./useRound";

export interface RealtimeRoom {
  room: { room: DbRoom | null; loading: boolean; updateRoom: ReturnType<typeof useRoom>["updateRoom"] };
  players: { players: DbRoomPlayer[]; playerCount: number; loading: boolean; joinRoom: ReturnType<typeof useRoomPlayers>["joinRoom"]; updatePlayer: ReturnType<typeof useRoomPlayers>["updatePlayer"]; leaveRoom: ReturnType<typeof useRoomPlayers>["leaveRoom"] };
  rounds: { rounds: RoundWithPerson[]; currentRound: RoundWithPerson | null; loading: boolean; endRound: ReturnType<typeof useRound>["endRound"] };
  submissions: { submissions: SubmissionWithPlayer[]; loading: boolean; submittedPlayerIds: Set<string>; submittedCount: number; submitAnswer: ReturnType<typeof useSubmissions>["submitAnswer"] };
  presence: { exitRoom: ReturnType<typeof useRoomPresence>["exitRoom"]; onlineUserIds: ReadonlySet<string> };
  timer: ReturnType<typeof useTimer>;
  isLoading: boolean;
  myPlayerId: string | null;
  isHost: boolean;
}

/**
 * Composite hook that wires all realtime hooks together for a single room.
 *
 * Usage:
 * ```tsx
 * const room = useRealtimeRoom("1234");
 * // room.players.players        — full player list
 * // room.room.room               — room settings
 * // room.rounds.currentRound     — the active round
 * // room.submissions.submissions — submissions for the current round
 * // room.timer.timer             — synchronised countdown
 * ```
 */
export function useRealtimeRoom(roomCode: string) {
  const { getChannel } = useRealtimeChannel(`room:${roomCode}`);

  const { room, loading: roomLoading, updateRoom } = useRoom(roomCode);

  const {
    players,
    playerCount,
    loading: playersLoading,
    joinRoom,
    updatePlayer,
    leaveRoom,
  } = useRoomPlayers(room?.id ?? null);

  const {
    rounds,
    currentRound,
    loading: roundsLoading,
    endRound,
  } = useRound(room?.id ?? null, room?.num_rounds ?? 5);

  const {
    submissions,
    loading: submissionsLoading,
    submittedPlayerIds,
    submittedCount,
    submitAnswer,
  } = useSubmissions(currentRound?.id ?? null);

  const { timer, startTimer, stopTimer, resetTimer } = useTimer(getChannel());

  const { exitRoom, onlineUserIds } = useRoomPresence(roomCode);

  // ── Session guard ────────────────────────────────────────────────────────
  // Identify the CURRENT player by auth identity (auth.uid() → user_id) with a
  // sessionStorage fallback. This makes host detection robust: a re-entering
  // host who lost sessionStorage (new tab, cleared storage) still resolves to
  // their existing room_players row, and the moment the server promotes them
  // via room_players.is_host (realtime UPDATE), `isHost` flips to true and the
  // host dashboard + "Lights, Camera, Action" button appear immediately.
  const [myUserId, setMyUserId] = useState<string | null>(null);

  useEffect(() => {
    if (!roomCode) return;
    let cancelled = false;
    void ensureAnonAuth().then((uid) => {
      if (!cancelled) setMyUserId(uid);
    });
    return () => {
      cancelled = true;
    };
  }, [roomCode]);

  const myPlayerId = useMemo(() => {
    // 1. Auth-identity match — the authoritative session guard.
    const byAuth = myUserId
      ? players.find((p) => p.user_id === myUserId)
      : undefined;
    if (byAuth) return byAuth.id;

    // 2. Fallback: the persisted sessionStorage id (legacy flow / rows that
    //    carry a NULL user_id because they predate anon-auth).
    if (typeof window !== "undefined") {
      try {
        const stored = sessionStorage.getItem(`player_${roomCode}`);
        if (stored && players.some((p) => p.id === stored)) return stored;
      } catch {
        // storage unavailable (private mode / quota) — auth match is primary
      }
    }
    return null;
  }, [myUserId, players, roomCode]);

  const me = players.find((p) => p.id === myPlayerId) ?? null;
  const isHost = me?.is_host ?? false;

  return {
    room: { room, loading: roomLoading, updateRoom },
    players: {
      players,
      playerCount,
      loading: playersLoading,
      joinRoom,
      updatePlayer,
      leaveRoom,
    },
    rounds: {
      rounds,
      currentRound,
      loading: roundsLoading,
      endRound,
    },
    submissions: {
      submissions,
      loading: submissionsLoading,
      submittedPlayerIds,
      submittedCount,
      submitAnswer,
    },
    presence: { exitRoom, onlineUserIds },
    timer: { timer, startTimer, stopTimer, resetTimer },
    isLoading: roomLoading || playersLoading || roundsLoading,
    myPlayerId,
    isHost,
  };
}

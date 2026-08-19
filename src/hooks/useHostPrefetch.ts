"use client";

import { useEffect, useRef } from "react";
import { prefetchNextCelebrity } from "@/app/actions/room";

/**
 * Host-only background prefetch worker.
 *
 * While the countdown timer is actively ticking, the host client polls
 * every 5 seconds. If the room has no cached celebrity AND there are
 * more rounds remaining, it fires a quiet `prefetchNextCelebrity` RPC
 * to stash the next celebrity in the room's cache row.
 *
 * All connected clients receive the cache via Realtime (useCelebrityCache)
 * and hold it in local memory, ready for instant consumption on round-end
 * or skip-transition.
 *
 * Rules:
 *  - Only runs on the host (isHost guard).
 *  - No-ops if `next_celebrity_cache` is already populated (idempotent).
 *  - No-ops if the timer has expired (round is over / settling).
 *  - No-ops if the game is not in "playing" status.
 *  - Fires once on mount when timer is active (catches the case where
 *    the host arrives mid-round and the cache is empty).
 */
export function useHostPrefetch({
  roomId,
  isHost,
  timeLeft,
  isRunning,
  currentRound,
  totalRounds,
  isSkippingRound,
}: {
  roomId: string | null;
  isHost: boolean;
  timeLeft: number;
  isRunning: boolean;
  currentRound: { id: string } | null;
  totalRounds: number;
  isSkippingRound: boolean;
}) {
  const fetchedForRoundRef = useRef<string | null>(null);

  useEffect(() => {
    if (!roomId || !isHost || !currentRound) return;
    if (isSkippingRound) return;
    if (timeLeft <= 0 || !isRunning) return;
    if (currentRound.id === fetchedForRoundRef.current) return;

    // Check if we've already completed all rounds
    // (we can't know the exact round number here without room state,
    // but the server-side guard in prefetchNextCelebrity handles this)
    const prefetch = async () => {
      const result = await prefetchNextCelebrity(roomId);
      if (result.ok) {
        fetchedForRoundRef.current = currentRound.id;
      }
    };

    // Fire once immediately when the host arrives mid-round
    prefetch();

    // Then poll every 5 seconds while the timer is active
    const interval = setInterval(() => {
      if (timeLeft > 0 && isRunning && !isSkippingRound) {
        prefetch();
      }
    }, 5000);

    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId, isHost, timeLeft, isRunning, currentRound?.id, totalRounds, isSkippingRound]);

  // Reset the guard when the round changes (new round started)
  useEffect(() => {
    if (currentRound) {
      fetchedForRoundRef.current = null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentRound?.id]);
}

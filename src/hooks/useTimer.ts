"use client";

import { useState, useEffect } from "react";

export interface TimerState {
  timeLeft: number;
  totalTime: number;
  isRunning: boolean;
  /** Latest local clock reading (ms) used to compute the countdown */
  serverTimestamp: number;
}

/**
 * Absolute-end-time countdown.
 *
 * The server writes `rooms.round_ends_at` — an absolute UTC timestamp computed
 * as `now() + guess_time` — the moment a round starts. Every client reads that
 * SAME value from the rooms row (via realtime) and counts down against its own
 * clock, so all devices reach zero at the identical instant. There is no host
 * broadcast and no per-client local countdown that can drift apart.
 */
export function useTimer(roundEndsAt: string | null, totalSeconds: number) {
  const [now, setNow] = useState<number>(() => Date.now());

  // Refresh the local clock on a short interval so the countdown always tracks
  // the real wall clock; the rendered value only changes once per second.
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);

  const endMs = roundEndsAt ? Date.parse(roundEndsAt) : Number.NaN;
  const hasDeadline = Number.isFinite(endMs) && endMs > 0;

  const msLeft = hasDeadline ? Math.max(0, endMs - now) : 0;
  const timeLeft = Math.ceil(msLeft / 1000);
  const isRunning = hasDeadline && msLeft > 0;

  return {
    timer: {
      timeLeft,
      totalTime: hasDeadline ? totalSeconds : 0,
      isRunning,
      serverTimestamp: now,
    },
  };
}

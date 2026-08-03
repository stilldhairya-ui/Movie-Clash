"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";

/**
 * Timer events broadcast over the channel (ephemeral, not persisted).
 * Only the host ticks the timer and broadcasts; all clients subscribe.
 */
export interface TimerState {
  timeLeft: number;
  totalTime: number;
  isRunning: boolean;
  /** Server timestamp (ms) when the tick was sent — clients offset for latency */
  serverTimestamp: number;
}

interface TimerBroadcast {
  event: string;
  payload: TimerState;
  type: "broadcast";
}

/**
 * Broadcast-based timer synchronisation.
 *
 * The host ticks a countdown every second and broadcasts `timer:tick`.
 * All clients (including the host) subscribe and update their local
 * `timeLeft` based on the most recent broadcast.
 *
 * This avoids every client running its own timer which would drift apart.
 */
export function useTimer(channel: RealtimeChannel | null) {
  const [timer, setTimer] = useState<TimerState>({
    timeLeft: 0,
    totalTime: 0,
    isRunning: false,
    serverTimestamp: 0,
  });

  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const isHostRef = useRef(false);

  // Subscribe to broadcasts
  useEffect(() => {
    if (!channel) return;

    const subscription = channel.on(
      "broadcast",
      { event: "timer:tick" },
      (msg: TimerBroadcast) => {
        setTimer(msg.payload);
      }
    );

    return () => {
      subscription.unsubscribe();
    };
  }, [channel]);

  // Host-side: start ticking and broadcasting
  const startTimer = useCallback(
    (totalTime: number) => {
      if (!channel) return;
      isHostRef.current = true;

      let remaining = totalTime;

      setTimer({
        timeLeft: remaining,
        totalTime,
        isRunning: true,
        serverTimestamp: Date.now(),
      });

      // Broadcast initial state
      channel.send({
        type: "broadcast",
        event: "timer:tick",
        payload: {
          timeLeft: remaining,
          totalTime,
          isRunning: true,
          serverTimestamp: Date.now(),
        },
      });

      // Clear any previous interval
      if (intervalRef.current) clearInterval(intervalRef.current);

      intervalRef.current = setInterval(() => {
        remaining -= 1;

        if (remaining <= 0) {
          remaining = 0;
          if (intervalRef.current) clearInterval(intervalRef.current);
          intervalRef.current = null;

          channel.send({
            type: "broadcast",
            event: "timer:tick",
            payload: {
              timeLeft: 0,
              totalTime,
              isRunning: false,
              serverTimestamp: Date.now(),
            },
          });

          setTimer({
            timeLeft: 0,
            totalTime,
            isRunning: false,
            serverTimestamp: Date.now(),
          });
          return;
        }

        channel.send({
          type: "broadcast",
          event: "timer:tick",
          payload: {
            timeLeft: remaining,
            totalTime,
            isRunning: true,
            serverTimestamp: Date.now(),
          },
        });

        setTimer({
          timeLeft: remaining,
          totalTime,
          isRunning: true,
          serverTimestamp: Date.now(),
        });
      }, 1000);
    },
    [channel]
  );

  const stopTimer = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }

    if (channel) {
      channel.send({
        type: "broadcast",
        event: "timer:tick",
        payload: {
          timeLeft: 0,
          totalTime: timer.totalTime,
          isRunning: false,
          serverTimestamp: Date.now(),
        },
      });
    }

    setTimer((prev) => ({
      ...prev,
      isRunning: false,
      serverTimestamp: Date.now(),
    }));
  }, [channel, timer.totalTime]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (intervalRef.current) {
        clearInterval(intervalRef.current);
        intervalRef.current = null;
      }
    };
  }, []);

  // Resets the local timer to a "never started" state (totalTime: 0). A stale
  // ended timer from the previous round must not trigger the client's
  // "timer ended → move to waiting" guard on a brand-new round, so the new
  // round's playing phase is reset alongside the timer before the host starts
  // the fresh countdown.
  const resetTimer = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    setTimer({
      timeLeft: 0,
      totalTime: 0,
      isRunning: false,
      serverTimestamp: Date.now(),
    });
  }, []);

  return {
    timer,
    startTimer,
    stopTimer,
    resetTimer,
  };
}

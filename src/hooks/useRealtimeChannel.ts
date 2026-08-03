"use client";

import { useEffect, useRef, useCallback } from "react";
import { createClient } from "@/lib/supabase/client";
import type { RealtimeChannel } from "@supabase/supabase-js";

type ChannelStatus = "closed" | "joined" | "errored" | "timed_out" | "channel_error";

/**
 * Core hook that manages a single Supabase Realtime channel for a room.
 *
 * Returns a stable reference to the channel and its connection status.
 * The channel is created once per `channelName` and torn down on unmount.
 *
 * Postgres CDC events (INSERT/UPDATE/DELETE) and ephemeral broadcast events
 * are both received through the same channel.
 */
export function useRealtimeChannel(channelName: string) {
  const channelRef = useRef<RealtimeChannel | null>(null);
  const statusRef = useRef<ChannelStatus>("closed");
  // Tracks whether the current channel instance has already invoked a
  // subscription attempt. Blocks re-subscribing during re-renders so the
  // channel is never joined a second time.
  const hasSubscribedRef = useRef(false);

  const getChannel = useCallback(() => {
    if (!channelRef.current) {
      const supabase = createClient();
      let channel = supabase.channel(channelName);

      // Self-heal against stale reused instances. supabase.channel() reuses an
      // existing channel by topic name, so a transition (e.g. lobby -> play) or
      // a StrictMode remount can hand back a channel that already joined once.
      // Phoenix forbids calling join() again on such an instance ("tried to
      // join multiple times"), so tear it down and mint a fresh one.
      if (channel.joinedOnce && channel.state === "closed") {
        supabase.removeChannel(channel);
        channel = supabase.channel(channelName);
      }

      channelRef.current = channel;
    }
    return channelRef.current;
  }, [channelName]);

  useEffect(() => {
    // 1. CRITICAL GUARD: If we have already subscribed during this component
    //    lifecycle, STOP IMMEDIATELY.
    if (hasSubscribedRef.current) {
      console.log("Subscription guard triggered: blocked a duplicate subscribe call.");
      return;
    }

    if (!channelName) return;

    const supabase = createClient();
    const channel = getChannel();
    if (!channel) return;

    // 2. Mark as subscribed BEFORE invoking the subscription call.
    hasSubscribedRef.current = true;

    channel.subscribe((status) => {
      statusRef.current = String(status) as ChannelStatus;
      if (status === "SUBSCRIBED") {
        console.log("Successfully connected to real-time sync safely.");
      }
    });

    // 3. CLEANUP: Fully dismantle the instance and reset flags when unmounting
    //    or changing views.
    return () => {
      console.log("Cleaning up channel instance...");
      if (channel) {
        supabase.removeChannel(channel);
      }
      channelRef.current = null;
      statusRef.current = "closed";
      hasSubscribedRef.current = false;
    };
    // Keep dependencies empty so the effect strictly fires ONCE per mount; the
    // channel is captured via the stable getChannel callback.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { getChannel, statusRef };
}

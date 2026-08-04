"use client";

import { useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { RealtimeChannel } from "@supabase/supabase-js";

type ChannelStatus = "closed" | "joined" | "errored" | "timed_out" | "channel_error";

interface ChannelEntry {
  channel: RealtimeChannel;
  /** Number of mounted consumers currently holding this channel. */
  refs: number;
  /** Live subscription status, fed by the subscribe() callback. */
  status: ChannelStatus;
  /** Handle of a deferred (not yet started) teardown, cancelable on re-acquire. */
  disposeTimer: ReturnType<typeof setTimeout> | null;
  /** In-flight removal promise — set once teardown has actually started. */
  pendingDispose: Promise<void> | null;
}

/**
 * Module-level singleton registry: one live channel per `channelName` for the
 * lifetime of the app. Every hook mount for the same room shares the SAME
 * instance, so `subscribe()` is invoked EXACTLY ONCE per channel — no matter
 * how many components mount/unmount (lobby -> play navigation, StrictMode
 * double-mount, re-entering a room) or how many rounds roll over.
 *
 * Why this is necessary: `supabase.channel()` reuses an existing channel by
 * topic, and a joined channel can never be joined again — Phoenix throws
 * "tried to join multiple times. 'join' can only be called a single time per
 * channel instance". The old per-hook lifecycle (remove + re-create on
 * unmount) raced navigation: a new page's `supabase.channel()` could be handed
 * the old, already-joined instance while its removal was still in flight, and
 * calling `.subscribe()` on it crashed every device.
 *
 * Consumers ref-count the shared channel. It is only torn down when the LAST
 * consumer leaves, and even then the removal is deferred so a same-task
 * re-acquire (a page navigation) cancels it and reuses the live channel.
 */
const registry = new Map<string, ChannelEntry>();

/**
 * Returns the shared channel for `channelName`, subscribing it exactly once for
 * its lifetime. Any consumer that mounts later reuses the same subscribed
 * channel. If the previous owner is mid-removal, this waits for the removal to
 * finish first so `supabase.channel()` never hands back a dying/joined
 * instance.
 */
async function acquireChannel(channelName: string): Promise<ChannelEntry> {
  const entry = await resolveEntry(channelName);
  entry.refs += 1;
  return entry;
}

async function resolveEntry(channelName: string): Promise<ChannelEntry> {
  const existing = registry.get(channelName);

  // Fast path: an alive, subscribed channel already exists -> share it. This
  // also cancels a deferred teardown scheduled by a previous consumer's
  // unmount, so a navigation (old page unmount -> new page mount, same commit)
  // reuses the exact same channel instead of re-creating it.
  if (existing && existing.channel && !existing.pendingDispose) {
    if (existing.disposeTimer !== null) {
      clearTimeout(existing.disposeTimer);
      existing.disposeTimer = null;
    }
    return existing;
  }

  // A previous owner's removal is actually in flight -> wait for it to finish
  // so the next `supabase.channel()` call gets a brand-new instance, never the
  // already-joined one.
  if (existing?.pendingDispose) {
    await existing.pendingDispose;
    const now = registry.get(channelName);
    if (now && now.channel && !now.pendingDispose) {
      if (now.disposeTimer !== null) {
        clearTimeout(now.disposeTimer);
        now.disposeTimer = null;
      }
      return now;
    }
  }

  const supabase = createClient();
  let channel = supabase.channel(channelName);

  // Defensive: if supabase handed back a previously-joined instance (removal
  // that never completed), it can never be subscribed again. Force it out and
  // wait for a genuinely fresh one.
  while (channel.joinedOnce || channel.state !== "closed") {
    await supabase.removeChannel(channel);
    channel = supabase.channel(channelName);
  }

  const entry: ChannelEntry = {
    channel,
    refs: 0,
    status: "closed",
    disposeTimer: null,
    pendingDispose: null,
  };
  registry.set(channelName, entry);

  // Subscribe exactly once for this channel's lifetime.
  channel.subscribe((status) => {
    entry.status = String(status) as ChannelStatus;
  });

  return entry;
}

function releaseChannel(channelName: string) {
  const entry = registry.get(channelName);
  if (!entry) return;
  entry.refs -= 1;
  if (entry.refs > 0 || entry.pendingDispose) return;
  // Defer actual removal so a same-task re-acquire (navigation remount,
  // StrictMode remount) can cancel it and reuse the channel.
  entry.disposeTimer = setTimeout(() => {
    void disposeChannel(channelName, entry);
  }, 0);
}

async function disposeChannel(channelName: string, entry: ChannelEntry) {
  if (registry.get(channelName) !== entry || entry.pendingDispose) return;
  entry.disposeTimer = null;
  const removal = (async () => {
    try {
      await createClient().removeChannel(entry.channel);
    } catch {
      // the client may already be torn down — nothing to do
    } finally {
      if (registry.get(channelName) === entry) registry.delete(channelName);
    }
  })();
  entry.pendingDispose = removal;
  await removal;
}

/**
 * Core hook that exposes the single shared Realtime channel for a room.
 *
 * Returns the channel as state plus its live status. The channel is null only
 * for the instant between the first render and the (asynchronous) acquisition;
 * after that it is stable and identical across every consumer of the same room,
 * so rounds and phase changes never recreate or resubscribe it.
 */
export function useRealtimeChannel(channelName: string) {
  const [channel, setChannel] = useState<RealtimeChannel | null>(null);
  const [status, setStatus] = useState<ChannelStatus>("closed");
  const acquiredRef = useRef(false);

  useEffect(() => {
    if (!channelName) return;

    let cancelled = false;

    void acquireChannel(channelName).then((entry) => {
      if (cancelled) {
        // Released before the acquisition resolved — balance the ref count.
        releaseChannel(channelName);
        return;
      }
      acquiredRef.current = true;
      setChannel(entry.channel);
      setStatus(entry.status);
    });

    return () => {
      cancelled = true;
      if (acquiredRef.current) {
        acquiredRef.current = false;
        releaseChannel(channelName);
      }
    };
    // channelName is the only dependency — the channel itself is a shared
    // singleton and must not be torn down or recreated across re-renders.
  }, [channelName]);

  return { channel, status };
}

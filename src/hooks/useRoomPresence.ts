"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ensureAnonAuth } from "@/lib/auth";
import type { RealtimeChannel } from "@supabase/supabase-js";

/**
 * Tracked presence state for one client in a room.
 * Each subscriber tracks this payload so every other subscriber can see who is
 * currently in the room and (crucially) who has left.
 */
interface RoomPresenceState {
  user_id: string;
  joined_at: string;
  room_code: string;
}

/** Extract `user_id` from an untrusted presence entry (which also carries
 *  Supabase's own `presence_ref` metadata field). */
function getUserId(entry: unknown): string | null {
  if (typeof entry !== "object" || entry === null) return null;
  const uid = (entry as Record<string, unknown>).user_id;
  return typeof uid === "string" && uid.length > 0 ? uid : null;
}

/**
 * How long a departed user's presence must be gone before we treat the exit as
 * real and run cleanup. This absorbs legitimate re-joins during lobby → game
 * navigation, where the page remount tears the presence channel down and
 * immediately re-tracks — without the grace window that would look like a
 * crash and delete a perfectly fine player's row.
 */
const PRESENCE_LEAVE_GRACE_MS = 1500;

/**
 * Room presence + automatic cleanup for departed players.
 *
 * How it works
 * ------------
 * Every player on the lobby or game screen subscribes to a shared Presence
 * channel (`presence:room:<code>`) and tracks `{ user_id, joined_at }`.
 * Supabase clears that presence entry automatically when the tab dies, so a
 * browser crash is indistinguishable from a click of "Leave" to everyone else.
 *
 * On a `presence leave` event the REMAINING clients:
 *   1. wait a short grace period (covers navigation re-joins),
 *   2. re-check the live presence map to make sure the player did not rejoin,
 *   3. call `handle_player_exit_instant(room_code, leaving_user_id)`.
 *
 * The RPC removes the row, migrates host privileges to the earliest remaining
 * joiner, and — if the room is now empty — deletes the room (cascade purges
 * everything). Voluntary exits run through the separate `handle_player_exit`
 * path via `exitRoom()`, invoked by the leaving player themselves.
 *
 * `onlineUserIds` is a live set of authenticated user_ids currently tracked on
 * the channel, for presence-aware UI (offline/ghost indicators).
 *
 * Registration rule: every `.on("presence", ...)` callback is registered
 * BEFORE `.subscribe()`. Calling `.on()` after subscribe throws.
 */
export function useRoomPresence(roomCode: string) {
  const channelRef = useRef<RealtimeChannel | null>(null);
  const myUserIdRef = useRef<string | null>(null);
  const subscribedRef = useRef(false);
  const trackedRef = useRef(false);
  const disposedRef = useRef(false);
  const cleanupTimersRef = useRef(new Map<string, ReturnType<typeof setTimeout>>());

  // Live set of user_ids currently present on the channel. Derived from the
  // presence map on every join/leave (and right after SUBSCRIBED), so the UI
  // can distinguish "in the DB but offline/ghost" from "actually connected".
  const [onlineUserIds, setOnlineUserIds] = useState<ReadonlySet<string>>(() => new Set());

  const syncOnline = useCallback((channel: RealtimeChannel) => {
    const ids = new Set<string>();
    for (const entry of Object.values(channel.presenceState()).flat()) {
      const uid = getUserId(entry);
      if (uid) ids.add(uid);
    }
    setOnlineUserIds(ids);
  }, []);

  // ── Authenticate + remember who we are ───────────────────────────────────
  useEffect(() => {
    if (!roomCode) return;
    let cancelled = false;
    void ensureAnonAuth().then((uid) => {
      if (cancelled) return;
      myUserIdRef.current = uid;
      if (uid && subscribedRef.current && !trackedRef.current) {
        trackedRef.current = true;
        const state: RoomPresenceState = {
          user_id: uid,
          joined_at: new Date().toISOString(),
          room_code: roomCode.trim(),
        };
        void channelRef.current?.track(state);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [roomCode]);

  // ── Presence channel ─────────────────────────────────────────────────────
  useEffect(() => {
    if (!roomCode) return;

    const supabase = createClient();
    const code = roomCode.trim();
    const channel = supabase.channel(`presence:room:${code}`);
    const timers = cleanupTimersRef.current;
    channelRef.current = channel;

    const cancelCleanup = (userId: string) => {
      const timer = timers.get(userId);
      if (timer) {
        clearTimeout(timer);
        timers.delete(userId);
      }
    };

    const scheduleCleanup = (userId: string) => {
      cancelCleanup(userId);
      const timer = setTimeout(() => {
        timers.delete(userId);
        if (disposedRef.current) return;

        const ch = channelRef.current;
        // Only act while we are live on the channel — a stale observer (one
        // that has since navigated away) must not delete anyone.
        if (!ch || ch.state !== "joined") return;

        const stillPresent = Object.values(ch.presenceState())
          .flat()
          .some((p) => getUserId(p) === userId);
        if (stillPresent) return; // they re-joined — navigation, not a crash

        void supabase
          .rpc("handle_player_exit_instant", {
            room_code_param: code,
            leaving_user_id: userId,
          })
          .then(({ error }) => {
            if (error) console.warn("handle_player_exit_instant failed:", error.message);
          });
      }, PRESENCE_LEAVE_GRACE_MS);
      timers.set(userId, timer);
    };

    // join → the player (re)appeared; cancel any pending cleanup for them so a
    // slow lobby→game re-join is never mistaken for a crash.
    channel.on("presence", { event: "join" }, (payload) => {
      syncOnline(channel);
      for (const entry of payload.newPresences ?? []) {
        const uid = getUserId(entry);
        if (uid) cancelCleanup(uid);
      }
    });

    // leave → a client dropped off (voluntary exit or dead tab). Debounce,
    // re-verify, then invoke the cleanup RPC on their behalf.
    channel.on("presence", { event: "leave" }, (payload) => {
      syncOnline(channel);
      for (const entry of payload.currentPresences ?? []) {
        const uid = getUserId(entry);
        if (uid && uid !== myUserIdRef.current) {
          scheduleCleanup(uid);
        }
      }
    });

    channel.subscribe((status) => {
      subscribedRef.current = status === "SUBSCRIBED";
      if (status === "SUBSCRIBED") {
        syncOnline(channel);
        if (myUserIdRef.current && !trackedRef.current) {
          trackedRef.current = true;
          const state: RoomPresenceState = {
            user_id: myUserIdRef.current,
            joined_at: new Date().toISOString(),
            room_code: code,
          };
          void channel.track(state);
        }
      }
    });

    return () => {
      disposedRef.current = true;
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
      channelRef.current = null;
      void supabase.removeChannel(channel);
    };
  }, [roomCode, syncOnline]);

  // ── Voluntary exit ───────────────────────────────────────────────────────
  const exitRoom = useCallback(async () => {
    const supabase = createClient();
    const code = roomCode?.trim();
    const userId = myUserIdRef.current ?? (await ensureAnonAuth());
    if (!code || !userId) return { error: new Error("Not authenticated or no room code") };

    // Remove our row first — the RPC migrates the host / purges the room if we
    // were the last one out.
    const { error } = await supabase.rpc("handle_player_exit", {
      room_code_param: code,
      leaving_user_id: userId,
    });

    // Drop presence immediately so remaining clients don't re-trigger cleanup
    // for a row we already removed.
    try {
      await channelRef.current?.untrack();
    } catch {
      // channel may already be closed — ignore
    }

    return { error };
  }, [roomCode]);

  return { exitRoom, onlineUserIds };
}

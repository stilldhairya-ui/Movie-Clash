"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { createClient } from "@/lib/supabase/client";
import { onPostgresChanges } from "@/lib/supabase/realtime";
import { ensureAnonAuth } from "@/lib/auth";
import { AVATAR_COLORS, MAX_PLAYERS } from "@/lib/constants";
import type { RealtimeChannel } from "@supabase/supabase-js";
import type { DbRoomPlayer } from "@/types/realtime";

/**
 * Subscribes to the full player list for a room.
 *
 * - Fetches all existing players on mount.
 * - Listens for INSERT, UPDATE, and DELETE on `room_players` scoped to the room.
 * - Players are kept sorted by `sort_order` for stable rendering.
 */
export function useRoomPlayers(roomId: string | null) {
  const [players, setPlayers] = useState<DbRoomPlayer[]>([]);
  const [loading, setLoading] = useState(true);
  const channelRef = useRef<RealtimeChannel | null>(null);

  useEffect(() => {
    if (!roomId) return;

    const supabase = createClient();

    // ── Initial fetch ──
    (async () => {
      const { data, error } = await supabase
        .from("room_players")
        .select("*")
        .eq("room_id", roomId)
        .order("sort_order", { ascending: true });

      if (!error && data) {
        setPlayers(data as DbRoomPlayer[]);
      }
      setLoading(false);
    })();

    // ── Realtime subscription ──
    const channel = supabase.channel(`room_players:${roomId}`);

    onPostgresChanges<DbRoomPlayer>(
      channel,
      { event: "INSERT", schema: "public", table: "room_players", filter: `room_id=eq.${roomId}` },
      (payload) => {
        setPlayers((prev) => {
          if (prev.some((p) => p.id === payload.new.id)) return prev;
          return [...prev, payload.new].sort((a, b) => a.sort_order - b.sort_order);
        });
      }
    );

    onPostgresChanges<DbRoomPlayer>(
      channel,
      { event: "UPDATE", schema: "public", table: "room_players", filter: `room_id=eq.${roomId}` },
      (payload) => {
        setPlayers((prev) =>
          prev.map((p) => (p.id === payload.new.id ? payload.new : p))
        );
      }
    );

    onPostgresChanges<DbRoomPlayer>(
      channel,
      { event: "DELETE", schema: "public", table: "room_players", filter: `room_id=eq.${roomId}` },
      (payload) => {
        setPlayers((prev) => prev.filter((p) => p.id !== payload.old.id));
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

  // ── Actions ──

  const joinRoom = useCallback(
    async (params: { name: string; avatar?: string; color?: string; user_id?: string }) => {
      if (!roomId) return { data: null, error: new Error("No room ID") };
      const supabase = createClient();
      const userId = params.user_id ?? (await ensureAnonAuth());

      // Host session recovery: if this authenticated user already has a slot in
      // the room (e.g. a re-entering host whose sessionStorage was cleared),
      // reuse the existing row instead of creating a duplicate. The recovered
      // row keeps `is_host`, so start privileges survive a re-entry.
      if (userId) {
        const { data: existing } = await supabase
          .from("room_players")
          .select("*")
          .eq("room_id", roomId)
          .eq("user_id", userId)
          .maybeSingle();
        if (existing) {
          return { data: existing as DbRoomPlayer, error: null };
        }
      }

      // Enforce max 8 players server-side check
      const { count } = await supabase
        .from("room_players")
        .select("id", { count: "exact", head: true })
        .eq("room_id", roomId);

      if (count !== null && count >= MAX_PLAYERS) {
        return { data: null, error: new Error("Room is full (max 8 players)") };
      }

      const { data: existing } = await supabase
        .from("room_players")
        .select("sort_order")
        .eq("room_id", roomId)
        .order("sort_order", { ascending: false })
        .limit(1);

      const nextOrder = existing && existing.length > 0 ? existing[0].sort_order + 1 : 0;

      const { data, error } = await supabase
        .from("room_players")
        .insert({
          room_id: roomId,
          name: params.name,
          avatar: params.avatar ?? "🎬",
          color: params.color ?? AVATAR_COLORS[nextOrder % AVATAR_COLORS.length],
          is_host: nextOrder === 0,
          sort_order: nextOrder,
          user_id: userId,
        })
        .select()
        .single();

      return { data: data as DbRoomPlayer | null, error };
    },
    [roomId]
  );

  const updatePlayer = useCallback(
    async (playerId: string, updates: Partial<Pick<DbRoomPlayer, "is_ready" | "score" | "eliminated" | "name" | "avatar" | "color">>) => {
      await ensureAnonAuth();
      const { error } = await createClient()
        .from("room_players")
        .update(updates)
        .eq("id", playerId);
      return { error };
    },
    []
  );

  const leaveRoom = useCallback(async (playerId: string) => {
    await ensureAnonAuth();
    const { error } = await createClient()
      .from("room_players")
      .delete()
      .eq("id", playerId);
    return { error };
  }, []);

  const sortedPlayers = useMemo(
    () => [...players].sort((a, b) => a.sort_order - b.sort_order),
    [players]
  );

  return {
    players: sortedPlayers,
    playerCount: players.length,
    loading,
    joinRoom,
    updatePlayer,
    leaveRoom,
  };
}

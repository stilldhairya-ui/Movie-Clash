// ============================================================================
// Typed database helper functions
// ============================================================================
// Every function accepts a SupabaseClient<Database> so it works with both
// the browser client and the server client.  All returns follow the
// { data, error } convention for consistency with Supabase's own API.
//
// Usage:
//   import { createClient } from "@/lib/supabase/client";
//   import { db } from "@/lib/supabase/database";
//   const supabase = createClient();
//   const { data, error } = await db.rooms.getByCode(supabase, "1234");
// ============================================================================

import type { SupabaseClient } from "@supabase/supabase-js";
import type { PostgrestError } from "@supabase/supabase-js";
import type { RealtimeChannel } from "@supabase/supabase-js";
import type { Database, Tables, TablesInsert, TablesUpdate } from "@/types/database";
import { onPostgresChanges } from "./realtime";
import { AVATAR_COLORS } from "@/lib/constants";

// ── Types ──────────────────────────────────────────────────────────────────

export type DbClient = SupabaseClient<Database, "public">;

export interface DbError {
  code: string;
  message: string;
  details: string;
  hint: string;
}

export type Result<T> =
  | { data: T; error: null }
  | { data: null; error: DbError }
  | { data: null; error: null };

// Matches both PostgrestSingleResponse and PostgrestResponse from supabase-js
// .single()/.maybeSingle() return { data: T | null; error: ... }
// .select() without modifiers return { data: T[] | null; error: ... }
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyPostgrestResponse = { data: any; error: PostgrestError | null };

// ── Internal helpers ───────────────────────────────────────────────────────

function toResult<T>(response: AnyPostgrestResponse): Result<T> {
  if (response.error) {
    return {
      data: null,
      error: {
        code: response.error.code,
        message: response.error.message,
        details: response.error.details,
        hint: response.error.hint,
      },
    };
  }
  return { data: response.data as T, error: null };
}

function toSingle<T>(response: AnyPostgrestResponse): Result<T> {
  if (response.error) {
    return {
      data: null,
      error: {
        code: response.error.code,
        message: response.error.message,
        details: response.error.details,
        hint: response.error.hint,
      },
    };
  }
  const row = Array.isArray(response.data)
    ? (response.data?.[0] ?? null)
    : response.data;
  if (!row) {
    return {
      data: null,
      error: { code: "PGRST116", message: "Row not found", details: "", hint: "" },
    };
  }
  return { data: row as T, error: null };
}

// ── Utility functions ──────────────────────────────────────────────────────

/** Normalizes a movie answer for duplicate detection. */
export { normalizeAnswer } from "@/lib/normalize";
import { normalizeAnswer } from "@/lib/normalize";

/** Generates a random 4-digit numeric room code. */
export function generateRoomCode(): string {
  return Array.from({ length: 4 }, () => Math.floor(Math.random() * 10)).join("");
}

// ════════════════════════════════════════════════════════════════════════════
// ROOMS
// ════════════════════════════════════════════════════════════════════════════

type RoomRow = Tables<"rooms">;
type RoomInsert = TablesInsert<"rooms">;
type RoomUpdate = TablesUpdate<"rooms">;

async function createRoom(
  client: DbClient,
  params: RoomInsert
): Promise<Result<RoomRow>> {
  const response = await client
    .from("rooms")
    .insert(params)
    .select()
    .single();
  return toSingle(response);
}

async function getRoomById(
  client: DbClient,
  roomId: string
): Promise<Result<RoomRow>> {
  const response = await client
    .from("rooms")
    .select("*")
    .eq("id", roomId)
    .single();
  return toSingle(response);
}

async function getRoomByCode(
  client: DbClient,
  code: string
): Promise<Result<RoomRow>> {
  const response = await client
    .from("rooms")
    .select("*")
    .eq("code", code.trim())
    .single();
  return toSingle(response);
}

async function updateRoom(
  client: DbClient,
  roomId: string,
  updates: RoomUpdate
): Promise<Result<RoomRow>> {
  const response = await client
    .from("rooms")
    .update(updates)
    .eq("id", roomId)
    .select()
    .single();
  return toSingle(response);
}

// ════════════════════════════════════════════════════════════════════════════
// ROOM PLAYERS
// ════════════════════════════════════════════════════════════════════════════

type PlayerRow = Tables<"room_players">;
type PlayerInsert = TablesInsert<"room_players">;
type PlayerUpdate = TablesUpdate<"room_players">;

async function getPlayersByRoom(
  client: DbClient,
  roomId: string
): Promise<Result<PlayerRow[]>> {
  const response = await client
    .from("room_players")
    .select("*")
    .eq("room_id", roomId)
    .order("sort_order", { ascending: true });
  return toResult(response);
}

async function joinRoom(
  client: DbClient,
  params: {
    room_id: string;
    name: string;
    user_id?: string | null;
    avatar?: string;
    color?: string;
  }
): Promise<Result<PlayerRow>> {
  // Determine sort order (next available slot)
  const { data: existing } = await client
    .from("room_players")
    .select("sort_order")
    .eq("room_id", params.room_id)
    .order("sort_order", { ascending: false })
    .limit(1);

  const nextOrder =
    existing && existing.length > 0 ? existing[0].sort_order + 1 : 0;

  const insert: PlayerInsert = {
    room_id: params.room_id,
    name: params.name,
    avatar: params.avatar ?? "🎬",
    color: params.color ?? AVATAR_COLORS[nextOrder % AVATAR_COLORS.length],
    is_host: nextOrder === 0,
    sort_order: nextOrder,
    user_id: params.user_id ?? null,
  };

  const response = await client
    .from("room_players")
    .insert(insert)
    .select()
    .single();
  return toSingle(response);
}

async function updatePlayer(
  client: DbClient,
  playerId: string,
  updates: PlayerUpdate
): Promise<Result<PlayerRow>> {
  const response = await client
    .from("room_players")
    .update(updates)
    .eq("id", playerId)
    .select()
    .single();
  return toSingle(response);
}

async function leaveRoom(
  client: DbClient,
  playerId: string
): Promise<Result<void>> {
  const { error } = await client
    .from("room_players")
    .delete()
    .eq("id", playerId);
  if (error) {
    return {
      data: null,
      error: { code: error.code, message: error.message, details: error.details, hint: error.hint },
    };
  }
  return { data: undefined as unknown as void, error: null };
}

async function getPlayerById(
  client: DbClient,
  playerId: string
): Promise<Result<PlayerRow>> {
  const response = await client
    .from("room_players")
    .select("*")
    .eq("id", playerId)
    .single();
  return toSingle(response);
}

async function getPlayerByUser(
  client: DbClient,
  roomId: string,
  userId: string
): Promise<Result<PlayerRow>> {
  const response = await client
    .from("room_players")
    .select("*")
    .eq("room_id", roomId)
    .eq("user_id", userId)
    .single();
  return toSingle(response);
}

// ════════════════════════════════════════════════════════════════════════════
// SCORES
// ════════════════════════════════════════════════════════════════════════════

async function updateScore(
  client: DbClient,
  playerId: string,
  scoreChange: number
): Promise<Result<PlayerRow>> {
  // Fetch current score first to avoid race conditions with a single query
  const { data: player, error: fetchError } = await client
    .from("room_players")
    .select("score")
    .eq("id", playerId)
    .single();

  if (fetchError || !player) {
    return {
      data: null,
      error: fetchError
        ? { code: fetchError.code, message: fetchError.message, details: fetchError.details, hint: fetchError.hint }
        : { code: "PGRST116", message: "Player not found", details: "", hint: "" },
    };
  }

  const response = await client
    .from("room_players")
    .update({ score: player.score + scoreChange })
    .eq("id", playerId)
    .select()
    .single();
  return toSingle(response);
}

async function resetScores(
  client: DbClient,
  roomId: string,
  initialPoints: number
): Promise<Result<void>> {
  const { error } = await client
    .from("room_players")
    .update({ score: initialPoints })
    .eq("room_id", roomId);
  if (error) {
    return {
      data: null,
      error: { code: error.code, message: error.message, details: error.details, hint: error.hint },
    };
  }
  return { data: undefined as unknown as void, error: null };
}

// ════════════════════════════════════════════════════════════════════════════
// ROUNDS
// ════════════════════════════════════════════════════════════════════════════

type RoundRow = Tables<"rounds">;
type RoundInsert = TablesInsert<"rounds">;

async function getRoundsByRoom(
  client: DbClient,
  roomId: string
): Promise<Result<RoundRow[]>> {
  const response = await client
    .from("rounds")
    .select("*")
    .eq("room_id", roomId)
    .order("round_number", { ascending: true });
  return toResult(response);
}

async function getCurrentRound(
  client: DbClient,
  roomId: string
): Promise<Result<RoundRow>> {
  const response = await client
    .from("rounds")
    .select("*")
    .eq("room_id", roomId)
    .order("round_number", { ascending: false })
    .limit(1)
    .single();
  return toSingle(response);
}

async function createRound(
  client: DbClient,
  params: {
    room_id: string;
    round_number: number;
    person_id: string;
    round_type?: RoundInsert["round_type"];
  }
): Promise<Result<RoundRow>> {
  const response = await client
    .from("rounds")
    .insert({
      room_id: params.room_id,
      round_number: params.round_number,
      person_id: params.person_id,
      round_type: params.round_type ?? "name_movie",
      started_at: new Date().toISOString(),
    })
    .select()
    .single();
  return toSingle(response);
}

async function startRound(
  client: DbClient,
  roundId: string
): Promise<Result<RoundRow>> {
  const response = await client
    .from("rounds")
    .update({ started_at: new Date().toISOString() })
    .eq("id", roundId)
    .select()
    .single();
  return toSingle(response);
}

async function endRound(
  client: DbClient,
  roundId: string
): Promise<Result<RoundRow>> {
  const response = await client
    .from("rounds")
    .update({ ended_at: new Date().toISOString() })
    .eq("id", roundId)
    .select()
    .single();
  return toSingle(response);
}

// ════════════════════════════════════════════════════════════════════════════
// PEOPLE (random actor selection)
// ════════════════════════════════════════════════════════════════════════════

type PersonRow = Tables<"people">;

/**
 * Lowercase-transform a UI-facing gender filter into the value stored in
 * people.gender, skipping the WHERE clause entirely for "both"/"mixed"/"all".
 *
 *   UI state → DB value
 *   "Actor"/"Male"       → 'male'
 *   "Actress"/"Female"   → 'female'
 *   "Both"/"Mixed"/"All" → null (bypass the gender condition; include every gender)
 *   Lowercase DB values ("male"/"female"/"other") pass through unchanged.
 */
function normalizeGenderFilter(value?: string): PersonRow["gender"] | null {
  if (!value) return null;
  const v = value.trim().toLowerCase();
  if (v === "both" || v === "mixed" || v === "all") return null;
  if (v === "actor" || v === "male") return "male";
  if (v === "actress" || v === "female") return "female";
  return v as PersonRow["gender"];
}

/**
 * Lowercase-transform a UI-facing industry filter into the value stored in
 * people.industry, skipping the WHERE clause entirely for "both"/"mixed"/"all".
 *
 *   UI state → DB value
 *   "Bollywood"          → 'bollywood'
 *   "Hollywood"          → 'hollywood'
 *   "Both"/"Mixed"/"All" → null (bypass the industry condition; include every industry)
 *   Lowercase DB values ("bollywood"/"hollywood"/"other") pass through unchanged.
 */
function normalizeIndustryFilter(value?: string): PersonRow["industry"] | null {
  if (!value) return null;
  const v = value.trim().toLowerCase();
  if (v === "both" || v === "mixed" || v === "all") return null;
  if (v === "bollywood") return "bollywood";
  if (v === "hollywood") return "hollywood";
  return v as PersonRow["industry"];
}

async function getRandomPerson(
  client: DbClient,
  filters?: {
    gender?: string;
    industry?: string;
  }
): Promise<Result<PersonRow>> {
  let query = client.from("people").select("*");

  // Map the UI state (capitalized) to the lowercase values the database
  // stores. "Both" normalises to null so the condition is bypassed and every
  // matching gender/industry row stays in the candidate set.
  const genderFilter = normalizeGenderFilter(filters?.gender);
  const industryFilter = normalizeIndustryFilter(filters?.industry);

  if (genderFilter) {
    query = query.eq("gender", genderFilter);
  }
  if (industryFilter) {
    query = query.eq("industry", industryFilter);
  }

  // Supabase doesn't have native RANDOM() in the JS client, so we fetch
  // all matching rows and pick one client-side.  The people table is small
  // (seed data has 8 rows), so this is efficient.
  const response = await query;
  if (response.error) {
    return toResult(response);
  }

  const rows = response.data;
  if (!rows || rows.length === 0) {
    return {
      data: null,
      error: { code: "PGRST116", message: "No people found matching filters", details: "", hint: "" },
    };
  }

  const idx = Math.floor(Math.random() * rows.length);
  return { data: rows[idx], error: null };
}

async function getPersonById(
  client: DbClient,
  personId: string
): Promise<Result<PersonRow>> {
  const response = await client
    .from("people")
    .select("*")
    .eq("id", personId)
    .single();
  return toSingle(response);
}

async function getPeople(
  client: DbClient,
  filters?: {
    gender?: string;
    industry?: string;
  }
): Promise<Result<PersonRow[]>> {
  let query = client.from("people").select("*");

  const genderFilter = normalizeGenderFilter(filters?.gender);
  const industryFilter = normalizeIndustryFilter(filters?.industry);

  if (genderFilter) {
    query = query.eq("gender", genderFilter);
  }
  if (industryFilter) {
    query = query.eq("industry", industryFilter);
  }

  const response = await query;
  return toResult(response);
}

// ════════════════════════════════════════════════════════════════════════════
// SUBMISSIONS (movie guesses)
// ════════════════════════════════════════════════════════════════════════════

type SubmissionRow = Tables<"submissions">;
type SubmissionInsert = TablesInsert<"submissions">;
type SubmissionUpdate = TablesUpdate<"submissions">;

/** Shape returned by getSubmissions — includes player info. */
export type SubmissionWithPlayer = SubmissionRow & {
  room_players: Pick<PlayerRow, "id" | "name" | "avatar" | "color">;
};

async function getSubmissionsByRound(
  client: DbClient,
  roundId: string
): Promise<Result<SubmissionWithPlayer[]>> {
  const response = await client
    .from("submissions")
    .select("*, room_players(id, name, avatar, color)")
    .eq("round_id", roundId);
  return toResult(response);
}

async function submitAnswer(
  client: DbClient,
  params: {
    round_id: string;
    room_player_id: string;
    answer: string;
  }
): Promise<Result<SubmissionWithPlayer>> {
  const normalized = normalizeAnswer(params.answer);

  const insert: SubmissionInsert = {
    round_id: params.round_id,
    room_player_id: params.room_player_id,
    answer: params.answer,
    normalized,
    is_duplicate: false,
    score_change: 0,
  };

  const response = await client
    .from("submissions")
    .insert(insert)
    .select("*, room_players(id, name, avatar, color)")
    .single();
  return toSingle(response);
}

async function updateSubmission(
  client: DbClient,
  submissionId: string,
  updates: SubmissionUpdate
): Promise<Result<SubmissionRow>> {
  const response = await client
    .from("submissions")
    .update(updates)
    .eq("id", submissionId)
    .select()
    .single();
  return toSingle(response);
}

/** Marks duplicate submissions and applies score penalties. */
async function resolveDuplicates(
  client: DbClient,
  roundId: string,
  penalty: number = -50
): Promise<Result<SubmissionRow[]>> {
  // Fetch all submissions for this round
  const { data: subs, error: fetchError } = await client
    .from("submissions")
    .select("*")
    .eq("round_id", roundId);

  if (fetchError || !subs) {
    return {
      data: null,
      error: fetchError
        ? { code: fetchError.code, message: fetchError.message, details: fetchError.details, hint: fetchError.hint }
        : { code: "PGRST116", message: "No submissions found", details: "", hint: "" },
    };
  }

  // Count occurrences of each normalized answer
  const counts = new Map<string, number>();
  for (const sub of subs) {
    counts.set(sub.normalized, (counts.get(sub.normalized) ?? 0) + 1);
  }

  // Mark duplicates and apply penalties
  const updates: PromiseLike<void>[] = [];
  for (const sub of subs) {
    const isDuplicate = (counts.get(sub.normalized) ?? 0) > 1;
    if (isDuplicate !== sub.is_duplicate || (isDuplicate && sub.score_change === 0)) {
      updates.push(
        client
          .from("submissions")
          .update({
            is_duplicate: isDuplicate,
            score_change: isDuplicate ? penalty : 0,
          })
          .eq("id", sub.id)
          .then(() => {})
      );
    }
  }

  await Promise.all(updates);

  // Re-fetch to return updated rows
  const response = await client
    .from("submissions")
    .select("*")
    .eq("round_id", roundId);
  return toResult(response);
}

// ════════════════════════════════════════════════════════════════════════════
// LEADERBOARD
// ════════════════════════════════════════════════════════════════════════════

export interface LeaderboardEntry {
  player: PlayerRow;
  rank: number;
  total_submissions: number;
  correct_submissions: number;
}

async function getLeaderboard(
  client: DbClient,
  roomId: string
): Promise<Result<LeaderboardEntry[]>> {
  // Fetch all players in the room, sorted by score descending
  const { data: players, error: playerError } = await client
    .from("room_players")
    .select("*")
    .eq("room_id", roomId)
    .order("score", { ascending: false })
    .order("sort_order", { ascending: true });

  if (playerError || !players) {
    return {
      data: null,
      error: playerError
        ? { code: playerError.code, message: playerError.message, details: playerError.details, hint: playerError.hint }
        : { code: "PGRST116", message: "No players found", details: "", hint: "" },
    };
  }

  // Fetch all rounds in this room
  const { data: rounds, error: roundError } = await client
    .from("rounds")
    .select("id")
    .eq("room_id", roomId);

  if (roundError || !rounds) {
    return {
      data: null,
      error: roundError
        ? { code: roundError.code, message: roundError.message, details: roundError.details, hint: roundError.hint }
        : { code: "PGRST116", message: "No rounds found", details: "", hint: "" },
    };
  }

  const roundIds = rounds.map((r) => r.id);

  // Fetch all non-duplicate submissions for these rounds
  let submissions: SubmissionRow[] = [];
  if (roundIds.length > 0) {
    const { data: subs } = await client
      .from("submissions")
      .select("*")
      .in("round_id", roundIds);

    submissions = subs ?? [];
  }

  // Build per-player stats
  const playerStats = new Map<string, { total: number; correct: number }>();
  for (const sub of submissions) {
    const stats = playerStats.get(sub.room_player_id) ?? { total: 0, correct: 0 };
    stats.total += 1;
    if (!sub.is_duplicate) stats.correct += 1;
    playerStats.set(sub.room_player_id, stats);
  }

  const leaderboard: LeaderboardEntry[] = players.map((player, i) => {
    const stats = playerStats.get(player.id) ?? { total: 0, correct: 0 };
    return {
      player,
      rank: i + 1,
      total_submissions: stats.total,
      correct_submissions: stats.correct,
    };
  });

  return { data: leaderboard, error: null };
}

// ════════════════════════════════════════════════════════════════════════════
// REALTIME SUBSCRIPTIONS
// ════════════════════════════════════════════════════════════════════════════

type SubscriptionCallbacks<T> = {
  onInsert?: (row: T) => void;
  onUpdate?: (row: T) => void;
  onDelete?: (oldRow: Partial<T>) => void;
};

interface Subscription {
  unsubscribe: () => void;
}

function subscribeToTable<T extends Record<string, unknown>>(
  client: DbClient,
  channelName: string,
  tableName: string,
  filter: string,
  callbacks: SubscriptionCallbacks<T>
): Subscription {
  const channel = client.channel(channelName);

  if (callbacks.onInsert) {
    onPostgresChanges<T>(channel, {
      event: "INSERT",
      schema: "public",
      table: tableName,
      filter,
    }, (payload) => callbacks.onInsert!(payload.new));
  }

  if (callbacks.onUpdate) {
    onPostgresChanges<T>(channel, {
      event: "UPDATE",
      schema: "public",
      table: tableName,
      filter,
    }, (payload) => callbacks.onUpdate!(payload.new));
  }

  if (callbacks.onDelete) {
    onPostgresChanges<T>(channel, {
      event: "DELETE",
      schema: "public",
      table: tableName,
      filter,
    }, (payload) => callbacks.onDelete!(payload.old));
  }

  channel.subscribe();

  return {
    unsubscribe: () => {
      client.removeChannel(channel);
    },
  };
}

function subscribeToRoom(
  client: DbClient,
  roomCode: string,
  callbacks: SubscriptionCallbacks<RoomRow>
): Subscription {
  return subscribeToTable<RoomRow>(
    client,
    `room:${roomCode}`,
    "rooms",
    `code=eq.${roomCode}`,
    callbacks
  );
}

function subscribeToPlayers(
  client: DbClient,
  roomId: string,
  callbacks: SubscriptionCallbacks<PlayerRow>
): Subscription {
  return subscribeToTable<PlayerRow>(
    client,
    `room_players:${roomId}`,
    "room_players",
    `room_id=eq.${roomId}`,
    callbacks
  );
}

function subscribeToRounds(
  client: DbClient,
  roomId: string,
  callbacks: SubscriptionCallbacks<RoundRow>
): Subscription {
  return subscribeToTable<RoundRow>(
    client,
    `rounds:${roomId}`,
    "rounds",
    `room_id=eq.${roomId}`,
    callbacks
  );
}

function subscribeToSubmissions(
  client: DbClient,
  roundId: string,
  callbacks: SubscriptionCallbacks<SubmissionRow>
): Subscription {
  return subscribeToTable<SubmissionRow>(
    client,
    `submissions:${roundId}`,
    "submissions",
    `round_id=eq.${roundId}`,
    callbacks
  );
}

// ════════════════════════════════════════════════════════════════════════════
// PUBLIC API — organized by domain
// ════════════════════════════════════════════════════════════════════════════

export const db = {
  /** Room creation, lookup, and settings. */
  rooms: {
    create: createRoom,
    getById: getRoomById,
    getByCode: getRoomByCode,
    update: updateRoom,
  },

  /** Player join, leave, and profile management. */
  players: {
    getByRoom: getPlayersByRoom,
    getById: getPlayerById,
    getByUser: getPlayerByUser,
    join: joinRoom,
    update: updatePlayer,
    leave: leaveRoom,
  },

  /** Score updates. */
  scores: {
    update: updateScore,
    reset: resetScores,
  },

  /** Round lifecycle: create, start, end. */
  rounds: {
    getByRoom: getRoundsByRoom,
    getCurrent: getCurrentRound,
    create: createRound,
    start: startRound,
    end: endRound,
  },

  /** People (actors) — random selection and lookup. */
  people: {
    getById: getPersonById,
    get: getPeople,
    random: getRandomPerson,
  },

  /** Answer submissions, duplicate detection, and scoring. */
  submissions: {
    getByRound: getSubmissionsByRound,
    submit: submitAnswer,
    update: updateSubmission,
    resolveDuplicates,
  },

  /** Leaderboard and aggregate stats. */
  leaderboard: {
    get: getLeaderboard,
  },

  /** Realtime subscriptions — returns { unsubscribe } handle. */
  realtime: {
    subscribeToRoom,
    subscribeToPlayers,
    subscribeToRounds,
    subscribeToSubmissions,
  },

  /** Utility functions. */
  utils: {
    normalizeAnswer,
    generateRoomCode,
  },
} as const;

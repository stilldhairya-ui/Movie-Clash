"use server";

// ============================================================================
// Room gameplay server actions
// ============================================================================
// Authoritative round settlement + round abort/restart. These run with the
// service-role client (bypasses RLS) and are the ONLY writer of scores and
// eliminations — clients never compute their own scores.
//
// Scoring (enforced here):
//   - unique correct answer  → 0 (safe)
//   - duplicate answer       → -groupSize for each matching player
//   - wrong or blank answer  → -5
//   - score <= 0             → eliminated
//   - game over when 1 active player remains (or all rounds done)
// ============================================================================

import { createAdminClient } from "@/lib/supabase/admin";
import { createClient as createServerSupabaseClient } from "@/lib/supabase/server";
import { resolveNickname, makeUniqueName } from "@/lib/names";
import { AVATAR_COLORS, MAX_PLAYERS } from "@/lib/constants";
import { fetchLocalPersonCredits } from "./tmdb";
import { validateRound } from "@/lib/scoring";
import { normalizeTitle } from "@/lib/normalize";
import type { SubmissionInput } from "@/lib/scoring";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database, Tables, TablesInsert, Gender, Industry, CurrentCelebrity, RoundResult, RoundResultStatus } from "@/types/database";

/**
 * Canonical, finalized evaluation for one player in a settled round.
 * Mirrors `rooms.current_round_results` — the single source of truth every
 * client renders the reveal screen from. Never computed on the client.
 */
export type SettleEntry = RoundResult;

export interface SettleRoundResult {
  results: SettleEntry[];
  alreadySettled: boolean;
  error: string | null;
}

export interface SkipAbortResult {
  ok: boolean;
  reason: string | null;
}

/**
 * Evaluate every submission for a round against the database, apply score
 * changes and eliminations, and persist everything.
 *
 * Idempotent: the first caller wins (guarded by `ended_at`), any later caller
 * receives the already-persisted results.
 */
export async function settleRound(
  roomId: string,
  roundId: string
): Promise<SettleRoundResult> {
  const supabase = createAdminClient();
  const now = new Date().toISOString();

  const { data: round } = await supabase
    .from("rounds")
    .select("*")
    .eq("id", roundId)
    .maybeSingle();
  if (!round) return { results: [], alreadySettled: false, error: "Round not found" };

  const { data: room } = await supabase
    .from("rooms")
    .select("*")
    .eq("id", roomId)
    .maybeSingle();
  if (!room) return { results: [], alreadySettled: false, error: "Room not found" };

  const { data: players } = await supabase
    .from("room_players")
    .select("*")
    .eq("room_id", roomId)
    .order("sort_order", { ascending: true });
  const playerRows = players ?? [];
  const playerById = new Map(playerRows.map((p) => [p.id, p]));

  const { data: subs } = await supabase
    .from("submissions")
    .select("*")
    .eq("round_id", roundId);
  const submissionRows = subs ?? [];

  /**
   * Read back the canonical results. The authoritative payload is the one the
   * settlement winner wrote to `rooms.current_round_results` — that is what
   * every client renders via realtime, so a caller that lost the atomic lock
   * must return the SAME payload, never a locally-reconstructed verdict.
   */
  const rebuildFromResults = async (): Promise<SettleRoundResult> => {
    // The winning settlement writes current_round_results exactly once after
    // processing all scores. Re-read with a short retry in case we arrive
    // just before the write lands.
    for (let attempt = 0; attempt < 3; attempt++) {
      const { data: settledRoom } = await supabase
        .from("rooms")
        .select("current_round_results")
        .eq("id", roomId)
        .maybeSingle();
      if (settledRoom?.current_round_results && settledRoom.current_round_results.length > 0) {
        return { results: settledRoom.current_round_results, alreadySettled: true, error: null };
      }
      // Brief pause to let the winning settlement's write land
      await new Promise((r) => setTimeout(r, 200));
    }

    // Legacy fallback (pre-migration rooms / settlement that never published):
    // Re-read submissions AFTER the winning settlement has had time to update
    // them. We also fetch ALL historical submissions for each player so we can
    // compute their score from room.initial_points without trusting
    // player.score (which may have already been updated by the winner).
    const { data: settledSubs } = await supabase
      .from("submissions")
      .select("*")
      .eq("round_id", roundId);
    const rows = settledSubs ?? submissionRows;

    // Gather every player's total score_change across ALL rounds (including
    // this one) so we can anchor from room.initial_points and avoid the
    // double-apply bug where player.score was already updated.
    const allPlayerIds = [...playerById.keys()];
    const { data: allHistoricSubs } = await supabase
      .from("submissions")
      .select("room_player_id, score_change")
      .in("room_player_id", allPlayerIds);
    const totalDeltaByPlayer = new Map<string, number>();
    for (const s of allHistoricSubs ?? []) {
      totalDeltaByPlayer.set(
        s.room_player_id,
        (totalDeltaByPlayer.get(s.room_player_id) ?? 0) + (s.score_change ?? 0)
      );
    }

    // Compute each player's elimination status from their true score
    const trueScoreByPlayer = new Map<string, number>();
    for (const [pid, delta] of totalDeltaByPlayer) {
      trueScoreByPlayer.set(pid, room.initial_points + delta);
    }

    const results: SettleEntry[] = rows.map((sub) => {
      const p = playerById.get(sub.room_player_id);
      // A submission is "settled" when the winning settlement has written
      // score_change or title_id. Un-settled rows still have their defaults
      // (score_change = 0, title_id = null) — skip those.
      const settled = sub.score_change !== 0 || sub.title_id != null || sub.answer === "";
      if (!settled) {
        // Submission not yet processed by the winning settlement — return a
        // placeholder that keeps the player visible on the reveal screen.
        return {
          room_player_id: sub.room_player_id,
          user_id: p?.user_id ?? null,
          username: p?.name ?? "Unknown",
          avatar: p?.avatar ?? "🎬",
          color: p?.color ?? "from-purple-500 to-pink-500",
          guess: sub.answer || "Pending…",
          is_correct: false,
          is_duplicate: false,
          points_deducted: 0,
          display_status: "wrong_or_blank" as RoundResultStatus,
          score_change: 0,
          new_score: trueScoreByPlayer.get(sub.room_player_id) ?? (p?.score ?? room.initial_points),
          group_size: 1,
          eliminated: p?.eliminated ?? false,
          round_id: roundId,
        };
      }

      const isCorrect = sub.title_id != null;
      const isDuplicate = sub.is_duplicate;
      const scoreChange = sub.score_change;
      const newScore = trueScoreByPlayer.get(sub.room_player_id) ?? room.initial_points;
      const status: RoundResultStatus = isDuplicate
        ? "duplicate"
        : isCorrect
          ? "correct_unique"
          : "wrong_or_blank";
      return {
        room_player_id: sub.room_player_id,
        user_id: p?.user_id ?? null,
        username: p?.name ?? "Unknown",
        avatar: p?.avatar ?? "🎬",
        color: p?.color ?? "from-purple-500 to-pink-500",
        guess: sub.answer,
        is_correct: isCorrect,
        is_duplicate: isDuplicate,
        points_deducted: isCorrect ? 0 : Math.max(1, Math.abs(scoreChange)),
        display_status: status,
        score_change: scoreChange,
        new_score: newScore,
        group_size: isDuplicate ? Math.max(2, Math.abs(scoreChange)) : 1,
        eliminated: (trueScoreByPlayer.get(sub.room_player_id) ?? room.initial_points) <= 0,
        round_id: roundId,
      };
    });

    return { results, alreadySettled: true, error: null };
  };

  // Fast-path: already settled by a previous caller → return the canonical
  // payload that was published onto the rooms row.
  if (round.ended_at) return rebuildFromResults();

  // ── Validate answers against the person's credits ──
  const { credits } = await fetchLocalPersonCredits(round.person_id);
  const validTitles = credits.map((c) => c.title);

  // Map matched title → DB title_id (only possible for locally-synced credits)
  const { data: personTitles } = await supabase
    .from("person_titles")
    .select("title_id, titles(title)")
    .eq("person_id", round.person_id);
  const titleIdByNorm = new Map<string, string>();
  for (const pt of personTitles ?? []) {
    const t = pt.titles as unknown as { title: string } | null;
    if (t?.title) titleIdByNorm.set(normalizeTitle(t.title), pt.title_id);
  }

  // ── Ensure every active player has a submission row ──
  // Players who left the answer blank (or never submitted) still get scored
  // with the blank penalty so no one can dodge the countdown.
  const activePlayers = playerRows.filter((p) => !p.eliminated);
  const activeIds = new Set(activePlayers.map((p) => p.id));

  // ── Stale-submission filter (celebrity version matching) ────────────────
  // Any submission whose celebrity_id does NOT match the round's current
  // person_id was typed for a previous celebrity (the player submitted right
  // as a skip or round-advance was in flight). Discard it with 0 points and
  // no penalty so the player gets a fresh chance next round.
  const staleIds = new Set<string>();
  for (const s of submissionRows) {
    if (s.celebrity_id && s.celebrity_id !== round.person_id) {
      staleIds.add(s.id);
    }
  }

  // Non-stale submissions only — stale ones are excluded from scoring.
  const validSubRows = submissionRows.filter((s) => !staleIds.has(s.id));
  const validSubmittedIds = new Set(validSubRows.map((s) => s.room_player_id));
  const missing = activePlayers.filter((p) => !validSubmittedIds.has(p.id));

  const allSubs: SubmissionInput[] = validSubRows.map((s) => ({
    id: s.id,
    room_player_id: s.room_player_id,
    answer: s.answer,
  }));

  if (missing.length > 0) {
    const { data: inserted } = await supabase
      .from("submissions")
      .insert(
        missing.map((p) => ({
          round_id: roundId,
          room_player_id: p.id,
          answer: "",
          normalized: "",
        }))
      )
      .select("id, room_player_id");
    for (const row of inserted ?? []) {
      allSubs.push({ id: row.id, room_player_id: row.room_player_id, answer: "" });
    }
  }

  const validation = validateRound(allSubs, validTitles, {
    initialPoints: room.initial_points,
    wrongAnswerPenalty: 5,
  });

  // ── Atomic settlement lock ──
  // Whoever clears `ended_at` first owns the settlement; everyone else reads
  // back the persisted state. This prevents double deductions from concurrent
  // client calls at timer-zero.
  const { data: lockRow } = await supabase
    .from("rounds")
    .update({ ended_at: now })
    .eq("id", roundId)
    .is("ended_at", null)
    .select("id")
    .maybeSingle();

  if (!lockRow) return rebuildFromResults();

  // ── Apply scores + eliminations + submission metadata ──
  const entries: SettleEntry[] = [];
  const newlyEliminatedIds = new Set<string>();

  for (const v of validation) {
    const player = playerById.get(v.playerId);
    if (!player || !activeIds.has(v.playerId)) continue;

    const base = player.score;
    const newScore = base + v.scoreChange;
    const eliminated = newScore <= 0;
    if (eliminated) newlyEliminatedIds.add(v.playerId);

    const matchedTitleNorm = v.matchedTitle ? normalizeTitle(v.matchedTitle) : null;
    await supabase
      .from("submissions")
      .update({
        is_duplicate: v.isDuplicate,
        score_change: v.scoreChange,
        title_id: matchedTitleNorm ? titleIdByNorm.get(matchedTitleNorm) ?? null : null,
      })
      .eq("id", v.submissionId);

    await supabase
      .from("room_players")
      .update({ score: newScore, eliminated })
      .eq("id", v.playerId);

    const status: RoundResultStatus = v.isDuplicate
      ? "duplicate"
      : v.isValid
        ? "correct_unique"
        : "wrong_or_blank";

    entries.push({
      room_player_id: v.playerId,
      user_id: player.user_id ?? null,
      username: player.name,
      avatar: player.avatar,
      color: player.color,
      guess: v.answer,
      is_correct: v.isValid,
      is_duplicate: v.isDuplicate,
      points_deducted: v.isValid ? 0 : Math.max(1, Math.abs(v.scoreChange)),
      display_status: status,
      score_change: v.scoreChange,
      new_score: newScore,
      group_size: v.isDuplicate ? v.groupSize : 1,
      eliminated,
      round_id: roundId,
    });
  }

  // ── Publish the canonical results payload ──
  // Written EXACTLY ONCE by the settlement winner, then broadcast to every
  // client through the rooms-row realtime subscription. This single payload is
  // the source of truth for the reveal screen — no client evaluates anything.
  await supabase
    .from("rooms")
    .update({ current_round_results: entries })
    .eq("id", roomId);

  // ── Game over? ──
  const aliveCount = playerRows.filter(
    (p) => !p.eliminated && !newlyEliminatedIds.has(p.id)
  ).length;
  const lastRound = round.round_number >= room.num_rounds;
  if (aliveCount <= 1 || lastRound) {
    await supabase.from("rooms").update({ status: "finished" }).eq("id", roomId);
  }

  return { results: entries, alreadySettled: false, error: null };
}

/**
 * Abort the current round (skip vote majority) and restart it with a brand-new
 * random celebrity from the people table, matching the room's filters.
 *
 * Delegates to the `skip_round` Postgres RPC which executes the entire
 * sequence inside a SINGLE SERIALIZABLE transaction with a session-level
 * advisory lock. The lock + the transient `skipping_round` status flag
 * make double-execution physically impossible:
 *
 *   1. Thread A acquires the advisory lock → proceeds.
 *   2. Thread B blocks on the same lock → Thread A commits → Thread B
 *      acquires the lock, reads status = 'skipping_round' (or 'playing'
 *      if Thread A already reset it) and either exits early or proceeds
 *      with a fresh celebrity for the SAME round number.
 *
 * - No score changes are applied — the round is simply restarted.
 * - `current_round` is NOT incremented. The new celebrity replaces the
 *   old one within the identical round.
 * - `celebrity_seed` IS incremented so clients can detect the swap.
 */
export async function abortAndRestartRound(
  roomId: string,
  roundId: string
): Promise<SkipAbortResult> {
  const supabase = createAdminClient();

  const { data: ok, error } = await supabase.rpc("skip_round", {
    p_room_id: roomId,
  });

  if (error) {
    console.error("skip_round RPC error:", error);
    return { ok: false, reason: error.message };
  }

  if (!ok) {
    return { ok: false, reason: "Skip conditions not met or already skipping" };
  }

  return { ok: true, reason: null };
}

// ============================================================================
// Automated game + round selection (host "Lights, Camera, Action!")
// ============================================================================
// The host NEVER picks a celebrity. Clicking "Lights, Camera, Action!" calls
// startGame(), which:
//   1. Runs an ORDER BY random() LIMIT 1 query against the people table,
//      filtered strictly by the room's category/industry settings.
//   2. Inserts the round BEFORE flipping the room status, so no client can
//      ever observe a "playing" room without a live round.
//   3. Writes the single denormalised payload onto the rooms row:
//        { status: "playing", current_round: N, current_celebrity: {...} }
//   Every client watching the rooms row reacts to that one UPDATE and routes
//   to the game screen together — no isolated per-client navigation.

type RoundRow = Tables<"rounds">;
type CelebrityPick = Pick<Tables<"people">, "id" | "name" | "image_url">;

export interface StartGameResult {
  ok: boolean;
  error: string | null;
  celebrity: CurrentCelebrity | null;
  round: RoundRow | null;
}

export interface StartNextRoundResult {
  ok: boolean;
  error: string | null;
  celebrity: CurrentCelebrity | null;
  round: RoundRow | null;
}

/**
 * Server-side host guard: these actions use the service-role client (bypasses
 * RLS), so we re-check the caller is actually the room host before letting the
 * write through. Returns an error string when the caller is not the host.
 */
async function requireHost(roomId: string): Promise<string | null> {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return "You must be signed in to start the game";

    const { data: me } = await supabase
      .from("room_players")
      .select("is_host")
      .eq("room_id", roomId)
      .eq("user_id", user.id)
      .maybeSingle();

    if (!me?.is_host) return "Only the host can start the game";
    return null;
  } catch (err) {
    return err instanceof Error ? err.message : "Could not verify room host";
  }
}

export interface JoinRoomResult {
  ok: boolean;
  error: string | null;
  player: {
    id: string;
    is_host: boolean;
    name: string;
    avatar: string;
    color: string;
  } | null;
}

/**
 * Host session recovery + fresh join, evaluated on the server.
 *
 * 1. Resolves the room by its 4-digit code.
 * 2. Host Session Recovery: if the authenticated user (auth.uid()) already owns
 *    a room_players row in this room — host or guest — that EXISTING row is
 *    returned untouched. No duplicate player slot is created, and a re-entering
 *    host keeps `is_host = true`, so their start privileges survive a cleared
 *    sessionStorage / new tab / crash. This is the schema's equivalent of
 *    "does auth.uid() match the room's host" (hosts live on room_players as
 *    `is_host`, not on a `rooms.host_id` column).
 * 3. Otherwise a fresh row is inserted. The first player into an empty room is
 *    made the host (`is_host = nextOrder === 0`), so an orphaned room always
 *    ends up with a host instead of a room nobody can start.
 */
export async function joinRoom(
  roomCode: string,
  profile: { nickname: string }
): Promise<JoinRoomResult> {
  const code = (roomCode ?? "").trim().toUpperCase();
  if (!/^\d{4}$/.test(code)) {
    return { ok: false, error: "Enter all 4 digits", player: null };
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const userId = user?.id ?? null;
  if (!userId) {
    return { ok: false, error: "You must be signed in to join a room", player: null };
  }

  // 1. Resolve the room by its code.
  const { data: room } = await supabase
    .from("rooms")
    .select("*")
    .eq("code", code)
    .maybeSingle();
  if (!room) return { ok: false, error: "Room not found", player: null };

  // 2. Host session recovery — reuse the existing slot instead of inserting a
  //    duplicate. UPSERT semantics on the (room_id, user_id) composite key
  //    (the real-schema equivalent of the blueprint's (room_code, user_id)):
  //    the stale row's name is OVERWRITTEN with the fresh nickname, while
  //    `is_host`, `score`, `avatar`, and `color` are preserved so a re-entering
  //    host keeps their start privileges and a guest keeps their look.
  const { data: existing } = await supabase
    .from("room_players")
    .select("id, is_host, name, avatar, color")
    .eq("room_id", room.id)
    .eq("user_id", userId)
    .maybeSingle();
  if (existing) {
    const { data: takenRows } = await supabase
      .from("room_players")
      .select("name")
      .eq("room_id", room.id)
      .neq("id", existing.id);
    const taken = new Set((takenRows ?? []).map((r) => r.name));
    const name = makeUniqueName(resolveNickname(profile.nickname), taken);

    const { data: refreshed, error } = await supabase
      .from("room_players")
      .update({ name })
      .eq("id", existing.id)
      .select("id, is_host, name, avatar, color")
      .single();

    if (error || !refreshed) {
      return { ok: false, error: error?.message ?? "Failed to refresh your seat", player: null };
    }
    return { ok: true, error: null, player: refreshed };
  }

  // 3. Fresh join — only waiting rooms accept new players.
  if (room.status === "playing") {
    return { ok: false, error: "Game already in progress", player: null };
  }
  if (room.status === "finished") {
    return { ok: false, error: "Game already finished", player: null };
  }

  const { count } = await supabase
    .from("room_players")
    .select("id", { count: "exact", head: true })
    .eq("room_id", room.id);
  if (count !== null && count >= MAX_PLAYERS) {
    return { ok: false, error: "Room is full (max 8 players)", player: null };
  }

  // Unique display name inside the room.
  const { data: takenRows } = await supabase
    .from("room_players")
    .select("name")
    .eq("room_id", room.id);
  const taken = new Set((takenRows ?? []).map((r) => r.name));
  const name = makeUniqueName(resolveNickname(profile.nickname), taken);

  const { data: last } = await supabase
    .from("room_players")
    .select("sort_order")
    .eq("room_id", room.id)
    .order("sort_order", { ascending: false })
    .limit(1);
  const nextOrder = last && last.length > 0 ? last[0].sort_order + 1 : 0;

  const { data: player, error } = await supabase
    .from("room_players")
    .insert({
      room_id: room.id,
      name,
      avatar: "🎬",
      color: AVATAR_COLORS[nextOrder % AVATAR_COLORS.length],
      is_host: nextOrder === 0,
      is_ready: false,
      score: room.initial_points,
      sort_order: nextOrder,
      user_id: userId,
    })
    .select("id, is_host, name, avatar, color")
    .single();

  if (error || !player) {
    return { ok: false, error: error?.message ?? "Failed to join room", player: null };
  }

  return { ok: true, error: null, player };
}

/**
 * Random celebrity selection. Semantic equivalent of:
 *
 *   SELECT id, name, image_url
 *     FROM people
 *    WHERE (gender = $1 AND industry = $2)   -- only when the room demands it
 *      AND id NOT IN ($3...)                 -- exclude already-used people;
 *
 * then a uniform random pick over the matching rows. PostgREST cannot express
 * ORDER BY random() through the JS client (`.order("random")` 400s as a
 * nonexistent column), so the whole matching pool is fetched and one row is
 * chosen server-side. The people table holds a small fixed roster, so this is
 * a cheap indexed scan plus an in-memory pick on the matching subset.
 */
async function pickRandomPerson(
  supabase: SupabaseClient<Database>,
  category: string,
  industry: string,
  excludeIds: string[] = []
): Promise<CelebrityPick | null> {
  // Lowercase-transform the room's stored category/industry before querying
  // people.gender / people.industry (the DB stores strict lowercase). Any
  // "both"/"mixed"/"all" casing bypasses that condition entirely, so the full
  // matching pool is returned.
  const genderRaw = category.trim().toLowerCase();
  const genderFilter: Gender | null =
    genderRaw === "both" || genderRaw === "mixed" || genderRaw === "all"
      ? null
      : genderRaw === "actor" || genderRaw === "male"
        ? "male"
        : genderRaw === "actress" || genderRaw === "female"
          ? "female"
          : null;

  const industryRaw = industry.trim().toLowerCase();
  const industryFilter: Industry | null =
    industryRaw === "both" || industryRaw === "mixed" || industryRaw === "all"
      ? null
      : industryRaw === "bollywood"
        ? "bollywood"
        : industryRaw === "hollywood"
          ? "hollywood"
          : null;

  const buildQuery = (exclude: string[]) => {
    let query = supabase
      .from("people")
      .select("id, name, image_url");
    if (genderFilter) query = query.eq("gender", genderFilter);
    if (industryFilter) query = query.eq("industry", industryFilter);
    if (exclude.length > 0) {
      const list = `(${exclude.map((id) => `"${id}"`).join(",")})`;
      query = query.not("id", "in", list);
    }
    return query;
  };

  // PostgREST has no native ORDER BY random() — the JS client cannot express
  // it (`.order("random")` is rejected as a nonexistent column). The people
  // table is a small fixed roster, so fetch the whole matching pool and pick
  // one server-side. This mirrors the documented approach in
  // src/lib/supabase/database.ts (getRandomPerson).
  const pickOne = async (exclude: string[]): Promise<CelebrityPick | null> => {
    const { data: rows, error } = await buildQuery(exclude);
    if (error || !rows || rows.length === 0) return null;
    return (rows[Math.floor(Math.random() * rows.length)] as CelebrityPick) ?? null;
  };

  // Prefer a celebrity not already used this game; fall back to any match if
  // the filtered pool is exhausted (only reachable when rounds > roster size).
  const unique = await pickOne(excludeIds);
  if (unique) return unique;
  return pickOne([]);
}

/**
 * Kick off round 1 of a fresh game. Host-only. No client-side navigation
 * happens here — the single rooms-row UPDATE below is what moves everyone.
 *
 * The lobby passes the host's current UI selection via `filterOverrides`
 * (already translated to lowercase 'male'/'female'/'both' and
 * 'bollywood'/'hollywood'/'both'). When omitted, the saved room values are
 * used. pickRandomPerson normalises both casings and treats "both" as no
 * gender/industry condition.
 */
export async function startGame(
  roomId: string,
  filterOverrides?: { category?: string; industry?: string }
): Promise<StartGameResult> {
  const supabase = createAdminClient();

  const { data: room } = await supabase
    .from("rooms")
    .select("*")
    .eq("id", roomId)
    .maybeSingle();
  if (!room) return { ok: false, error: "Room not found", celebrity: null, round: null };
  if (room.status === "playing") {
    return { ok: false, error: "The game has already started", celebrity: null, round: null };
  }

  const hostError = await requireHost(roomId);
  if (hostError) return { ok: false, error: hostError, celebrity: null, round: null };

  const { count: roundCount } = await supabase
    .from("rounds")
    .select("id", { count: "exact", head: true })
    .eq("room_id", roomId);
  const nextRoundNumber = (room.current_round ?? roundCount ?? 0) + 1;
  if (nextRoundNumber > room.num_rounds) {
    return { ok: false, error: "All rounds have already been played", celebrity: null, round: null };
  }

  const person = await pickRandomPerson(
    supabase,
    filterOverrides?.category ?? room.category,
    filterOverrides?.industry ?? room.industry
  );
  if (!person) {
    return { ok: false, error: "No celebrity matches the room's filters", celebrity: null, round: null };
  }

  // Insert the round BEFORE flipping status so no client can land on a
  // "playing" room that has no live round yet.
  const roundInsert: TablesInsert<"rounds"> = {
    room_id: roomId,
    round_number: nextRoundNumber,
    person_id: person.id,
    round_type: "name_movie",
    started_at: new Date().toISOString(),
  };
  const { data: round, error: roundError } = await supabase
    .from("rounds")
    .insert(roundInsert)
    .select()
    .single();
  if (roundError || !round) {
    return {
      ok: false,
      error: `Failed to create the round: ${roundError?.message ?? "Unknown error"}`,
      celebrity: null,
      round: null,
    };
  }

  // Single synchronized payload — the ONLY thing every client reacts to.
  // Initialize played_celebrity_ids with the first celebrity so subsequent
  // rounds and skip-replacements can exclude it from the pool.
  const celebrity: CurrentCelebrity = { name: person.name, image_url: person.image_url };
  const { error: roomError } = await supabase
    .from("rooms")
    .update({
      status: "playing",
      current_round: nextRoundNumber,
      current_celebrity: celebrity,
      current_round_results: null,
      round_ends_at: new Date(Date.now() + room.guess_time * 1000).toISOString(),
      played_celebrity_ids: [person.id],
    })
    .eq("id", roomId);

  if (roomError) {
    return {
      ok: false,
      error: `Failed to start the game: ${roomError.message}`,
      celebrity,
      round,
    };
  }

  // Fire-and-forget: pre-fetch the next celebrity in the background so it's
  // cached and ready the instant the host clicks "Next Round".
  prefetchNextCelebrity(roomId).catch(() => {});

  return { ok: true, error: null, celebrity, round };
}

/**
 * Advance to the next round during a live game. Host-only. Same random-pick +
 * rooms-row UPDATE pattern; status stays "playing" so already-navigated
 * clients simply swap in the new current_celebrity.
 */
export async function startNextRound(roomId: string): Promise<StartNextRoundResult> {
  const supabase = createAdminClient();

  const { data: room } = await supabase
    .from("rooms")
    .select("*")
    .eq("id", roomId)
    .maybeSingle();
  if (!room) return { ok: false, error: "Room not found", celebrity: null, round: null };
  if (room.status !== "playing") {
    return { ok: false, error: "The game is not running", celebrity: null, round: null };
  }

  const hostError = await requireHost(roomId);
  if (hostError) return { ok: false, error: hostError, celebrity: null, round: null };

  const nextRoundNumber = (room.current_round ?? 0) + 1;
  if (nextRoundNumber > room.num_rounds) {
    return { ok: false, error: "All rounds are complete", celebrity: null, round: null };
  }

  // ── Instant swap: consume the pre-fetched cache if available ──────────
  // The host's background worker should have stashed a celebrity here while
  // the previous round was ticking. If the cache exists, use it directly —
  // no slow database query needed. If not (cache miss), fall back to a
  // live pick so the game never stalls.
  const cached = room.next_celebrity_cache;
  let person: CelebrityPick | null = cached
    ? { id: "", name: cached.name, image_url: cached.image_url }
    : null;

  if (!person) {
    // Cache miss — fall back to live selection
    const playedIds = room.played_celebrity_ids ?? [];
    person = await pickRandomPerson(supabase, room.category, room.industry, playedIds);
  }

  if (!person) {
    return { ok: false, error: "No celebrity matches the room's filters", celebrity: null, round: null };
  }

  // If we used the cache, we need to resolve the person's actual ID for the
  // rounds table. Do a lightweight lookup by name (cache stores name + image).
  let personId: string;
  if (person.id) {
    personId = person.id;
  } else if (cached) {
    const { data: lookup } = await supabase
      .from("people")
      .select("id")
      .eq("name", cached.name)
      .maybeSingle();
    if (!lookup?.id) {
      return { ok: false, error: "Could not resolve cached celebrity", celebrity: null, round: null };
    }
    personId = lookup.id;
  } else {
    return { ok: false, error: "Could not resolve celebrity ID", celebrity: null, round: null };
  }

  const playedIds = room.played_celebrity_ids ?? [];

  const roundInsert: TablesInsert<"rounds"> = {
    room_id: roomId,
    round_number: nextRoundNumber,
    person_id: personId,
    round_type: "name_movie",
    started_at: new Date().toISOString(),
  };
  const { data: round, error: roundError } = await supabase
    .from("rounds")
    .insert(roundInsert)
    .select()
    .single();
  if (roundError || !round) {
    return {
      ok: false,
      error: `Failed to create the round: ${roundError?.message ?? "Unknown error"}`,
      celebrity: null,
      round: null,
    };
  }

  const celebrity: CurrentCelebrity = { name: person.name, image_url: person.image_url };
  const { error: roomError } = await supabase
    .from("rooms")
    .update({
      current_round: nextRoundNumber,
      current_celebrity: celebrity,
      current_round_results: null,
      round_ends_at: new Date(Date.now() + room.guess_time * 1000).toISOString(),
      played_celebrity_ids: [...playedIds, personId],
      next_celebrity_cache: null,   // ← consumed, clear the slot
    })
    .eq("id", roomId);

  if (roomError) {
    return {
      ok: false,
      error: `Failed to advance the round: ${roomError.message}`,
      celebrity,
      round,
    };
  }

  // Fire-and-forget: re-fill the cache for the FOLLOWING round immediately.
  prefetchNextCelebrity(roomId).catch(() => {});

  return { ok: true, error: null, celebrity, round };
}

// ============================================================================
// Background celebrity pre-fetch cache
// ============================================================================
// While the current round ticks, the host client calls this action to silently
// pick the NEXT random celebrity (respecting filters + played history) and
// write it to `rooms.next_celebrity_cache`. Every client receives this via
// Realtime and holds it in local state. When the round ends or a skip fires,
// the transition reads the cached celebrity instantly — no mid-transition
// database query. A background worker immediately re-fills for the FOLLOWING
// round, keeping one celebrity perpetually one step ahead.
// ============================================================================

export interface PrefetchResult {
  ok: boolean;
  error: string | null;
  celebrity: CurrentCelebrity | null;
}

/**
 * Quietly pre-fetch the next celebrity and stash it in the room's cache.
 * Called by the host client while the countdown timer is active. If a cache
 * already exists (double-call guard), this is a no-op.
 */
export async function prefetchNextCelebrity(roomId: string): Promise<PrefetchResult> {
  const supabase = createAdminClient();

  const { data: room } = await supabase
    .from("rooms")
    .select("*")
    .eq("id", roomId)
    .maybeSingle();
  if (!room) return { ok: false, error: "Room not found", celebrity: null };

  // No-op if already cached for this seed (prevents redundant background fetches)
  if (room.next_celebrity_cache) {
    return { ok: true, error: null, celebrity: room.next_celebrity_cache };
  }

  // No-op if game is not running
  if (room.status !== "playing") {
    return { ok: false, error: "Game is not running", celebrity: null };
  }

  // Check if there are more rounds left to play
  const nextRoundNumber = (room.current_round ?? 0) + 1;
  if (nextRoundNumber > room.num_rounds) {
    return { ok: false, error: "No more rounds", celebrity: null };
  }

  const playedIds = room.played_celebrity_ids ?? [];
  const person = await pickRandomPerson(supabase, room.category, room.industry, playedIds);
  if (!person) {
    return { ok: false, error: "No matching celebrity found", celebrity: null };
  }

  const celebrity: CurrentCelebrity = { name: person.name, image_url: person.image_url };
  const { error } = await supabase
    .from("rooms")
    .update({ next_celebrity_cache: celebrity })
    .eq("id", roomId);

  if (error) {
    return { ok: false, error: error.message, celebrity: null };
  }

  return { ok: true, error: null, celebrity };
}

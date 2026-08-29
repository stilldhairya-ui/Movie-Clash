"use client";

import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useRealtimeRoom } from "@/hooks/useRealtimeRoom";
import { useRoundSkips } from "@/hooks/useRoundSkips";
import { useCelebrityCache } from "@/hooks/useCelebrityCache";
import { useHostPrefetch } from "@/hooks/useHostPrefetch";
import { fetchLocalPersonCredits } from "@/app/actions/tmdb";
import { settleRound, abortAndRestartRound, startNextRound } from "@/app/actions/room";
import { sendGAEvent } from "@next/third-parties/google";
import type { RoundResult, RoundResultStatus } from "@/types/database";
import type { NormalizedCredit } from "@/lib/tmdb";
import { Scoreboard, type PlayerScore } from "@/components/ui/Scoreboard";
import { WinnerScreen } from "@/components/ui/WinnerScreen";
import LaserBackground from "@/components/ui/LaserBackground";

const REVEAL_STAGGER_MS = 400;
const SCORE_ANIM_DURATION_MS = 1200;

/**
 * Reveal-card view model. Derived STRICTLY from the shared `current_round_results`
 * realtime payload — every verdict flag comes from the server, never computed
 * locally. The renderer reads `displayStatus` to pick colors/badges.
 */
interface RevealEntry {
  id: string;
  name: string;
  avatar: string;
  color: string;
  answer: string;
  displayStatus: RoundResultStatus;
  scoreChange: number;
  isYou: boolean;
  groupSize: number;
  eliminated: boolean;
}

/* ─── Circular Timer ─── */
function CircularTimer({
  timeLeft,
  totalTime,
}: {
  timeLeft: number;
  totalTime: number;
}) {
  const radius = 54;
  const stroke = 6;
  const normalizedRadius = radius - stroke / 2;
  const circumference = normalizedRadius * 2 * Math.PI;

  const safeTimeLeft = Number.isFinite(timeLeft) ? Math.max(0, timeLeft) : 0;
  const safeTotal = Number.isFinite(totalTime) && totalTime > 0 ? totalTime : 1;
  const progress = Math.min(1, Math.max(0, safeTimeLeft / safeTotal));
  const strokeDashoffset = circumference - progress * circumference;

  const isUrgent = safeTimeLeft <= 10;
  const isCritical = safeTimeLeft <= 5;

  return (
    <div className="relative flex items-center justify-center">
      <div
        className={`absolute h-32 w-32 rounded-full transition-all duration-1000 ${
          isCritical
            ? "bg-[#f87171]/15 shadow-[0_0_40px_rgba(248,113,113,0.3)]"
            : isUrgent
              ? "bg-[#f59e0b]/10 shadow-[0_0_30px_rgba(245,158,11,0.25)]"
              : "bg-[#0095ff]/10 shadow-[0_0_30px_rgba(0,149,255,0.18)]"
        }`}
      />
      <svg height={radius * 2} width={radius * 2} className="-rotate-90">
        <circle
          stroke="rgba(255,255,255,0.06)"
          fill="transparent"
          strokeWidth={stroke}
          r={normalizedRadius}
          cx={radius}
          cy={radius}
        />
        <circle
          stroke={isCritical ? "#ef4444" : isUrgent ? "#f59e0b" : "#0095ff"}
          fill="transparent"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={strokeDashoffset}
          r={normalizedRadius}
          cx={radius}
          cy={radius}
          className="transition-all duration-1000 ease-linear"
        />
      </svg>
      <div className="absolute flex flex-col items-center">
        <span
          className={`text-3xl font-black tabular-nums transition-colors duration-300 ${
            isCritical ? "text-[#f87171]" : isUrgent ? "text-[#f59e0b]" : "text-white"
          }`}
        >
          {safeTimeLeft}
        </span>
        <span className="text-[10px] font-semibold uppercase tracking-wider text-text-muted">
          seconds
        </span>
      </div>
    </div>
  );
}

/* ─── Reveal Card ─── */
function RevealCard({
  entry,
  index,
  revealed,
  scoreAnimating,
}: {
  entry: RevealEntry;
  index: number;
  revealed: boolean;
  scoreAnimating: boolean;
}) {
  // Verdicts come exclusively from the server's `display_status` flag.
  const isCorrectUnique = entry.displayStatus === "correct_unique";
  const isDuplicate = entry.displayStatus === "duplicate";
  const isWrongOrBlank = entry.displayStatus === "wrong_or_blank";

  const containerStyle = isDuplicate
    ? "border-[#f87171]/50 bg-[#f87171]/5 shadow-[0_0_25px_rgba(248,113,113,0.12)]"
    : isCorrectUnique
      ? "border-[#0095ff]/50 bg-[#0095ff]/5 shadow-[0_0_25px_rgba(0,149,255,0.12)]"
      : "border-[#f59e0b]/40 bg-[#f59e0b]/5 shadow-[0_0_25px_rgba(245,158,11,0.08)]";

  const badgeStyle = isDuplicate
    ? "bg-[#f87171] shadow-[0_0_12px_rgba(248,113,113,0.35)]"
    : isCorrectUnique
      ? "bg-[#0095ff] shadow-[0_0_12px_rgba(0,149,255,0.35)]"
      : "bg-[#f59e0b] shadow-[0_0_12px_rgba(245,158,11,0.3)]";

  const answerTextStyle = isDuplicate
    ? "text-[#f87171]"
    : isCorrectUnique
      ? "text-[#0095ff]"
      : "text-text-secondary";

  return (
    <div
      className={`relative overflow-hidden rounded-none border-2 px-4 py-4 sm:px-5 ${
        revealed ? containerStyle : "border-white/10 bg-white/2"
      } ${entry.eliminated ? "opacity-50" : ""}`}
      style={{
        transitionProperty: "border-color, background-color, box-shadow, opacity",
        transitionDuration: "500ms",
        transitionTimingFunction: "ease",
        animationName: revealed ? "reveal-card" : "none",
        animationDuration: "0.5s",
        animationTimingFunction: "cubic-bezier(0.34, 1.56, 0.64, 1)",
        animationFillMode: "both",
        animationDelay: `${index * REVEAL_STAGGER_MS}ms`,
      }}
    >
      {revealed && (
        <div
          className="pointer-events-none absolute inset-0 z-10"
          style={{
            animationName: "reveal-shine",
            animationDuration: "0.8s",
            animationTimingFunction: "ease-out",
            animationFillMode: "both",
            animationDelay: `${index * REVEAL_STAGGER_MS + 200}ms`,
          }}
        >
          <div
            className="absolute inset-0 -translate-x-full"
            style={{
              background: "linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.08) 50%, transparent 100%)",
              animationName: "shine-sweep",
              animationDuration: "0.7s",
              animationTimingFunction: "ease-out",
              animationFillMode: "forwards",
              animationDelay: `${index * REVEAL_STAGGER_MS + 200}ms`,
            }}
          />
        </div>
      )}

      <div className="relative flex items-center gap-3 sm:gap-4">
        <div className="relative shrink-0">
          <div
            className={`flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br ${entry.color} text-xl shadow-lg sm:h-12 sm:w-12 sm:text-2xl`}
          >
            {entry.avatar}
          </div>
          {revealed && (
            <div
              className={`absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full shadow-lg ${badgeStyle}`}
              style={{
                animationName: "pop-in",
                animationDuration: "0.3s",
                animationTimingFunction: "cubic-bezier(0.34, 1.56, 0.64, 1)",
                animationFillMode: "both",
                animationDelay: `${index * REVEAL_STAGGER_MS + 350}ms`,
              }}
            >
              {isDuplicate ? (
                <svg className="h-3 w-3 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                </svg>
              ) : isCorrectUnique ? (
                <svg className="h-3 w-3 text-bg-deep" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                </svg>
              ) : (
                <svg className="h-3 w-3 text-bg-deep" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v11m5-5.5L12 15l-5-4.5" />
                </svg>
              )}
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="truncate text-sm font-bold text-text-primary">
              {entry.isYou ? "You" : entry.name}
            </span>
            {entry.isYou && (
              <span className="shrink-0 rounded-md bg-[#0095ff]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#0095ff]">
                YOU
              </span>
            )}
            {entry.eliminated && (
              <span className="shrink-0 rounded-md bg-[#f87171]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#f87171]">
                ELIMINATED
              </span>
            )}
          </div>
          {revealed ? (
            <div className="mt-0.5 flex items-center gap-2">
              <span
                className={`truncate text-base font-black sm:text-lg ${answerTextStyle}`}
                style={{
                  animationName: "text-reveal",
                  animationDuration: "0.3s",
                  animationTimingFunction: "ease-out",
                  animationFillMode: "both",
                  animationDelay: `${index * REVEAL_STAGGER_MS + 150}ms`,
                }}
              >
                {entry.answer || "No answer"}
              </span>
              {isDuplicate && (
                <span
                  className="shrink-0 rounded-md bg-[#f87171]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#f87171]"
                  style={{
                    animationName: "pop-in",
                    animationDuration: "0.3s",
                    animationTimingFunction: "cubic-bezier(0.34, 1.56, 0.64, 1)",
                    animationFillMode: "both",
                    animationDelay: `${index * REVEAL_STAGGER_MS + 400}ms`,
                  }}
                >
                  DUPLICATE ×{entry.groupSize}
                </span>
              )}
              {isWrongOrBlank && (
                <span
                  className="shrink-0 rounded-md bg-[#f59e0b]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#f59e0b]"
                  style={{
                    animationName: "pop-in",
                    animationDuration: "0.3s",
                    animationTimingFunction: "cubic-bezier(0.34, 1.56, 0.64, 1)",
                    animationFillMode: "both",
                    animationDelay: `${index * REVEAL_STAGGER_MS + 400}ms`,
                  }}
                >
                  WRONG OR BLANK
                </span>
              )}
            </div>
          ) : (
            <div className="mt-1 flex items-center gap-1.5">
              <div className="h-4 w-20 animate-pulse rounded-full bg-white/10 sm:w-24" />
            </div>
          )}
        </div>

        {revealed && entry.scoreChange !== 0 && (
          <div
            className="shrink-0 text-right"
            style={{
              animationName: scoreAnimating ? "score-float" : "none",
              animationDuration: "1.2s",
              animationTimingFunction: "cubic-bezier(0.34, 1.56, 0.64, 1)",
              animationFillMode: "both",
              animationDelay: `${index * 150 + 600}ms`,
            }}
          >
            <span
              className={`inline-block text-lg font-black tabular-nums ${
                entry.scoreChange < 0 ? "text-[#f87171]" : "text-[#0095ff]"
              }`}
            >
              {entry.scoreChange > 0 ? "+" : ""}
              {entry.scoreChange}
            </span>
          </div>
        )}
        {revealed && entry.scoreChange === 0 && (
          <div className="shrink-0 text-right">
            <span className="text-sm font-bold text-text-muted">—</span>
          </div>
        )}
      </div>

      {revealed && isDuplicate && (
        <div
          className="pointer-events-none absolute inset-0 rounded-none border-2 border-[#f87171]/30"
          style={{
            animationName: "pulse-ring",
            animationDuration: "1.5s",
            animationTimingFunction: "ease-in-out",
            animationIterationCount: 3,
            animationDelay: `${index * REVEAL_STAGGER_MS + 500}ms`,
          }}
        />
      )}
    </div>
  );
}

/* ─── Main Page ─── */
export default function PlayPage() {
  const params = useParams();
  const router = useRouter();
  const code = (params.code as string)?.toUpperCase() ?? "";

  const {
    room: { room },
    players: { players },
    rounds: { currentRound, rounds },
    submissions: { submittedPlayerIds, submittedCount, submitAnswer },
    presence: { exitRoom },
    timer: { timer },
    isLoading,
    myPlayerId,
    isHost,
  } = useRealtimeRoom(code);

  // Resolved by the session guard in useRealtimeRoom (auth.uid() → user_id
  // with a sessionStorage fallback), so a re-entering player is always matched
  // to their own row — submissions, votes, and host controls stay correct.
  const playerId = myPlayerId;

  const roomId = room?.id ?? null;
  const totalRounds = room?.num_rounds ?? 5;

  const [answer, setAnswer] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [phase, setPhase] = useState<"playing" | "waiting" | "reveal" | "results">("playing");
  const inputRef = useRef<HTMLInputElement>(null);

  /* TMDb credits for the current round's person */
  const [credits, setCredits] = useState<NormalizedCredit[]>([]);
  const [creditsLoading, setCreditsLoading] = useState(false);

  /* Reveal phase state */
  const [revealedCount, setRevealedCount] = useState(0);
  const [scoreAnimating, setScoreAnimating] = useState(false);
  const [revealComplete, setRevealComplete] = useState(false);

  /* Server-side settlement state — the settleRound response is authoritative
     but only a fallback; the reveal screen renders from the realtime
     `current_round_results` payload below. */
  const [settleEntries, setSettleEntries] = useState<RoundResult[] | null>(null);
  const [settleLoading, setSettleLoading] = useState(false);
  const [settleError, setSettleError] = useState<string | null>(null);
  const settleRequestedRef = useRef(false);

  /* Skip-Actor votes */
  const { skipVotes, skipCount, toggleSkip } = useRoundSkips(currentRound?.id ?? null);
  const [skipping, setSkipping] = useState(false);
  const abortingSkipRef = useRef(false);

  /* Next-round state (host triggers the server-side random pick) */
  const [startingNextRound, setStartingNextRound] = useState(false);
  const [nextRoundError, setNextRoundError] = useState<string | null>(null);

  /* ── Celebrity pre-fetch cache ──────────────────────────────────────────
     All clients receive the host's pre-fetched next celebrity via Realtime.
     The hook subscribes to next_celebrity_cache changes and keeps local state
     in sync. The server handles actual consumption in startNextRound / skip_round. */
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { cachedCelebrity, consumeCache } = useCelebrityCache(roomId);
  const isSkippingRound = room?.status === "skipping_round";

  /* Host background prefetch worker — silently fills the cache while the
     countdown timer is active. */
  useHostPrefetch({
    roomId,
    isHost,
    timeLeft: timer.timeLeft,
    isRunning: timer.isRunning,
    currentRound,
    totalRounds,
    isSkippingRound,
  });

  /* Celebrity for the current round — sourced ONLY from the room row that the
     host's startGame/startNextRound action pushed via realtime. There is no
     manual search anywhere in this flow. */
  const celebrity = room?.current_celebrity ?? null;
  const celebrityName = celebrity?.name ?? "";
  const celebrityImage = celebrity?.image_url ?? "";

  /* Active (non-eliminated) players */
  const activePlayers = useMemo(() => players.filter((p) => !p.eliminated), [players]);
  const totalPlayers = activePlayers.length;
  const meEliminated = players.find((p) => p.id === playerId)?.eliminated ?? false;

  const playerData = useMemo<PlayerScore[]>(() => {
    return players.map((p) => ({
      id: p.id,
      name: p.name,
      avatar: p.avatar,
      color: p.color,
      score: p.score,
      lastDelta: 0,
      isYou: p.id === playerId,
      eliminated: p.eliminated,
    }));
  }, [players, playerId]);

  /* Fetch credits from local DB when a new round starts */
  useEffect(() => {
    if (!currentRound?.person?.id) return;
    setCreditsLoading(true);
    fetchLocalPersonCredits(currentRound.person.id)
      .then(({ credits, source }) => {
        setCredits(credits);
        setCreditsLoading(false);
        if (source === "live") {
          console.warn("Credits fetched from live TMDb (person not yet synced locally)");
        }
      })
      .catch(() => setCreditsLoading(false));
  }, [currentRound?.person?.id, currentRound?.id]);

  /* Valid titles list from TMDb credits */
  const validTitles = useMemo(() => credits.map((c) => c.title), [credits]);

  /* ── Canonical round results (single source of truth) ──
     Read directly off the shared rooms row that the server settlement wrote.
     Every client maps over this identical realtime payload, so all screens
     show the same verdicts. Guarded by round_id so a stale payload from a
     previous round (before startNextRound cleared it) never leaks into the
     current round's reveal. */
  const currentRoundResults = useMemo<RoundResult[] | null>(() => {
    const raw = room?.current_round_results ?? null;
    if (!Array.isArray(raw) || raw.length === 0) return null;
    if (currentRound && raw[0]?.round_id && raw[0].round_id !== currentRound.id) return null;
    return raw;
  }, [room?.current_round_results, currentRound]);

  /* Reveal entries map DIRECTLY over the shared results payload. No local
     validation, no if/else scoring — every flag (`display_status`, score deltas)
     arrives pre-computed from the database. */
  const revealEntries = useMemo<RevealEntry[]>(() => {
    const source: RoundResult[] = currentRoundResults ?? settleEntries ?? [];
    return source.map((r) => ({
      id: r.room_player_id,
      name: r.username,
      avatar: r.avatar,
      color: r.color,
      answer: r.guess,
      displayStatus: r.display_status,
      scoreChange: r.score_change,
      groupSize: r.group_size,
      eliminated: r.eliminated,
      isYou: r.room_player_id === playerId,
    }));
  }, [currentRoundResults, settleEntries, playerId]);

  const allSubmitted = totalPlayers > 0 && submittedCount >= totalPlayers;
  const gameOver = room?.status === "finished";

  /* Banner counts derive from the shared payload's status flags — identical
     phrasing on every device. */
  const duplicateCount = revealEntries.filter((e) => e.displayStatus === "duplicate").length;
  const wrongCount = revealEntries.filter((e) => e.displayStatus === "wrong_or_blank").length;
  const currentRoundNumber = rounds?.length ?? 0;

  /* Focus input on mount */
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  /* Transition to waiting when all submit */
  useEffect(() => {
    if (phase === "playing" && allSubmitted && submittedCount > 0) {
      setPhase("waiting");
    }
  }, [phase, allSubmitted, submittedCount]);

  /* Timer ended → move to waiting. Only fires once this client has actually
     SEEN a live countdown for the current round. This guards a realtime race:
     a new round's INSERT can land a moment before the rooms-row UPDATE carrying
     the fresh `round_ends_at`, leaving a stale (already-expired) deadline in
     place — without this check the client would bounce straight to "waiting"
     for a round that just started. */
  const sawLiveCountdownRef = useRef(false);
  useEffect(() => {
    if (phase !== "playing") {
      sawLiveCountdownRef.current = false;
      return;
    }
    if (timer.timeLeft > 0 && timer.isRunning) {
      sawLiveCountdownRef.current = true;
    }
    if (
      sawLiveCountdownRef.current &&
      timer.timeLeft <= 0 &&
      !timer.isRunning &&
      timer.totalTime > 0
    ) {
      setPhase("waiting");
    }
  }, [phase, timer.timeLeft, timer.isRunning, timer.totalTime]);

  /* Settle the round server-side when entering waiting */
  const runSettle = useCallback(async () => {
    if (!roomId || !currentRound?.id) return;
    setSettleLoading(true);
    setSettleError(null);
    try {
      const res = await settleRound(roomId, currentRound.id);
      setSettleEntries(res.results);
      if (res.error) setSettleError(res.error);
    } catch (err) {
      setSettleError(err instanceof Error ? err.message : "Scoring failed");
    } finally {
      setSettleLoading(false);
    }
  }, [roomId, currentRound?.id]);

  useEffect(() => {
    if (phase === "waiting" && currentRound?.id && roomId && !settleRequestedRef.current) {
      settleRequestedRef.current = true;
      runSettle();
    }
  }, [phase, currentRound?.id, roomId, runSettle]);

  /* Transition to reveal once the canonical results arrive. Prefers the shared
     realtime `current_round_results` payload; falls back to the server's own
     settleRound response (identical data) if realtime hasn't landed yet. */
  useEffect(() => {
    if (phase === "waiting" && (currentRoundResults || settleEntries)) {
      const t = setTimeout(() => setPhase("reveal"), 800);
      return () => clearTimeout(t);
    }
  }, [phase, currentRoundResults, settleEntries]);

  /* Fallback to results if the room finished while not in the reveal flow */
  useEffect(() => {
    if (gameOver && phase !== "reveal" && phase !== "results") {
      const t = setTimeout(() => setPhase("results"), 5000);
      return () => clearTimeout(t);
    }
  }, [gameOver, phase]);

  /* Fire game_completed analytics exactly once when the game finishes */
  const gameCompletedFiredRef = useRef(false);
  useEffect(() => {
    if (gameOver && !gameCompletedFiredRef.current) {
      gameCompletedFiredRef.current = true;
      try {
        sendGAEvent({
          event: "game_completed",
          value: { total_rounds_played: room?.current_round ?? 0 },
        });
      } catch {
        // analytics blocked — do not disrupt game flow
      }
    }
  }, [gameOver, room?.current_round]);

  /* A new live round arriving via realtime (host clicked "Next Round", or a
     fresh round appears on refresh) resets this client's local UI and resumes
     play. Runs identically on every client — the server's round insert is the
     single signal, not any individual click. */
  const lastLiveRoundIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!currentRound || currentRound.ended_at) return;
    if (lastLiveRoundIdRef.current === currentRound.id) return;
    lastLiveRoundIdRef.current = currentRound.id;
    setAnswer("");
    setSubmitted(false);
    setRevealedCount(0);
    setScoreAnimating(false);
    setRevealComplete(false);
    setCredits([]);
    setSettleEntries(null);
    setSettleError(null);
    settleRequestedRef.current = false;
    setPhase("playing");
    setTimeout(() => inputRef.current?.focus(), 100);
  }, [currentRound?.id, currentRound?.ended_at, currentRound]);

  /* ── Celebrity ID version tracking ────────────────────────────────────────
     A ref that mirrors the current person_id. handleSubmit reads this at
     click-time to tag the submission with the exact celebrity the player
     was viewing. If a skip fires between the click and the server eval,
     settleRound sees the mismatch and discards the stale guess. */
  const celebrityIdRef = useRef<string | null>(null);
  const currentPersonId = currentRound?.person?.id ?? null;
  useEffect(() => {
    if (currentPersonId) celebrityIdRef.current = currentPersonId;
  }, [currentPersonId]);

  /* Detect a skipped round (person changed mid-round) and reset local state.
     This fires the instant currentRound.person.id changes via Realtime,
     clearing the input BEFORE any stale submission can slip through. */
  const lastPersonIdRef = useRef<string | null>(null);
  useEffect(() => {
    const pid = currentRound?.person?.id ?? null;
    if (pid && lastPersonIdRef.current && lastPersonIdRef.current !== pid) {
      // Reset submission state regardless of phase — if the celebrity
      // changed, any in-flight answer is now stale.
      setAnswer("");
      setSubmitted(false);
      if (phase === "playing") {
        setRevealedCount(0);
        setScoreAnimating(false);
        setRevealComplete(false);
        setSettleEntries(null);
        setSettleError(null);
        settleRequestedRef.current = false;
      }
      setTimeout(() => inputRef.current?.focus(), 50);
    }
    if (pid) lastPersonIdRef.current = pid;
  }, [currentRound?.person?.id, phase]);

  /* Reveal cards one by one */
  useEffect(() => {
    if (phase !== "reveal") return;
    if (revealedCount >= revealEntries.length) {
      const scoreTimer = setTimeout(() => setScoreAnimating(true), 500);
      const completeTimer = setTimeout(() => setRevealComplete(true), 500 + SCORE_ANIM_DURATION_MS + 400);
      return () => {
        clearTimeout(scoreTimer);
        clearTimeout(completeTimer);
      };
    }

    const timer = setTimeout(() => {
      setRevealedCount((c) => c + 1);
    }, revealedCount === 0 ? 600 : REVEAL_STAGGER_MS);

    return () => clearTimeout(timer);
  }, [phase, revealedCount, revealEntries.length]);

  /* Skip-Actor majority → abort & restart the round */
  // EVEN players → exactly 50% (e.g. 4 → 2 votes).
  // ODD  players → floor(50%) + 1 (e.g. 5 → 3 votes).
  const requiredSkipVotes =
    totalPlayers % 2 === 0
      ? totalPlayers / 2
      : Math.floor(totalPlayers / 2) + 1;
  useEffect(() => {
    if (phase !== "playing") return;
    if (totalPlayers < 2) return;
    if (isSkippingRound) return;                               // ← server-side lock already held
    if (skipCount >= requiredSkipVotes && !abortingSkipRef.current && roomId && currentRound?.id) {
      abortingSkipRef.current = true;
      setSkipping(true);
      abortAndRestartRound(roomId, currentRound.id)
        .then((res) => {
          if (!res.ok) console.warn("Skip abort:", res.reason);
        })
        .catch((err) => console.error("Skip abort failed:", err))
        .finally(() => {
          abortingSkipRef.current = false;
          setSkipping(false);
        });
    }
  }, [phase, skipCount, requiredSkipVotes, roomId, currentRound?.id, totalPlayers, isSkippingRound]);

  const handleSubmit = useCallback(async () => {
    if (!answer.trim() || submitted || !currentRound?.id || !playerId || meEliminated) return;
    // Require a valid celebrity ID — passing "" to a UUID column causes a
    // silent insert failure that leaves the player stuck in "submitted" state
    // with no actual submission, resulting in a false -5 "blank" penalty.
    if (!currentPersonId) return;
    // Stale-guard: if the celebrity changed between render and click, abort.
    // The useEffect above already clears the input, but this double-check
    // catches the exact-millisecond race where the handler fires before React
    // has re-rendered with the empty input.
    if (celebrityIdRef.current !== currentPersonId) {
      setAnswer("");
      setSubmitted(false);
      return;
    }
    setSubmitted(true);
    const { error } = await submitAnswer(playerId, answer, currentPersonId);
    // If the DB insert failed (e.g. UUID constraint, network error), undo the
    // optimistic submitted flag so the player can retry instead of being
    // silently penalised as "blank" when the round settles.
    if (error) {
      setSubmitted(false);
    }
  }, [answer, submitted, currentRound?.id, playerId, meEliminated, submitAnswer, currentPersonId]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === "Enter" && answer.trim() && !submitted && !meEliminated) {
        handleSubmit();
      }
    },
    [answer, submitted, handleSubmit, meEliminated]
  );

  const handleToggleSkip = useCallback(async () => {
    if (!playerId || meEliminated || skipping || isSkippingRound) return;
    await toggleSkip(playerId);
  }, [playerId, meEliminated, skipping, isSkippingRound, toggleSkip]);

  const mySkipVoted = skipVotes.some((v) => v.room_player_id === playerId);

  const handleNextRound = useCallback(async () => {
    if (!room || startingNextRound) return;

    if (gameOver) {
      setPhase("results");
      return;
    }

    // Same contract as "Lights, Camera, Action!": no manual picking. The server
    // picks a fresh random celebrity and writes it onto the rooms row; this
    // client (and every other client) reacts to that realtime payload via the
    // new-live-round effect above — nobody navigates on their own click.
    setNextRoundError(null);
    setStartingNextRound(true);
    try {
      const res = await startNextRound(room.id);
      if (!res.ok) {
        setNextRoundError(res.error ?? "Failed to start the next round");
      }
    } catch (err) {
      setNextRoundError(err instanceof Error ? err.message : "Failed to start the next round");
    } finally {
      setStartingNextRound(false);
    }
  }, [room, gameOver, startingNextRound]);

  const handlePlayAgain = useCallback(() => {
    router.push(`/room/${code}`);
  }, [router, code]);

  /* Leave the game entirely: remove our row (RPC migrates host / purges an
     empty room), drop presence, then head home. */
  const [leaving, setLeaving] = useState(false);
  const handleLeave = useCallback(async () => {
    if (leaving) return;
    setLeaving(true);
    const { error } = await exitRoom();
    if (error) console.warn("Failed to leave the room cleanly:", error.message);
    router.push("/");
  }, [exitRoom, leaving, router]);

  // Show loading
  if (isLoading) {
    return (
      <div className="cinema-landing-stage flex min-h-screen items-center justify-center">
        <LaserBackground />
        <div className="flex flex-col items-center gap-4">
          <div className="h-12 w-12 animate-spin rounded-full border-4 border-white/10 border-t-white" />
          <p className="text-sm text-text-muted">Loading game...</p>
        </div>
      </div>
    );
  }

  // Not playing yet — show start screen
  if (room?.status === "waiting") {
    return (
      <div className="cinema-landing-stage relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-6">
        <div className="pointer-events-none absolute inset-0 overflow-hidden">
          <LaserBackground />
          <div className="absolute -top-40 -left-40 h-[400px] w-[400px] rounded-full bg-[#0095ff]/10 blur-[140px] sm:h-[600px] sm:w-[600px]" />
          <div className="absolute -bottom-40 -right-40 h-[350px] w-[350px] rounded-full bg-white/5 blur-[120px] sm:h-[550px] sm:w-[550px]" />
        </div>
        <div className="relative z-10 flex w-full max-w-lg flex-col items-center text-center">
          <h1 className="film-heading mb-4 text-3xl">Waiting for Game to Start</h1>
          <p className="mb-8 text-text-secondary">
            {isHost ? "Click below to start the game" : "Waiting for the host to start..."}
          </p>
          <Link
            href={`/room/${code}`}
            className="film-cta film-cta-wireframe px-6 py-3 text-sm"
          >
            ← Back to Lobby
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="cinema-landing-stage relative flex min-h-screen flex-col items-center overflow-hidden px-4 py-6 sm:justify-center sm:py-10">
      {/* ── Background ── */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <LaserBackground />
        <div
          className="spotlight-left"
          style={{ animation: "blob-move-1 20s ease-in-out infinite" }}
        />
        <div
          className="spotlight-right"
          style={{ animation: "blob-move-2 24s ease-in-out infinite" }}
        />
      </div>

      <div className="relative z-10 flex w-full max-w-lg flex-col items-center">
        {/* ── Top Bar ── */}
        <div className="mb-6 flex w-full items-center justify-between animate-slide-up">
          <button
            onClick={handleLeave}
            disabled={leaving}
            className="film-back-link text-sm disabled:opacity-50"
          >
            {leaving ? "Leaving..." : "← Leave"}
          </button>
          <div className="flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3.5 py-1.5 text-xs font-bold text-text-secondary backdrop-blur-sm">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#0095ff] opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[#0095ff]" />
            </span>
            Round {currentRoundNumber} / {totalRounds}
          </div>
          <div className="flex items-center gap-1.5 rounded-full bg-white/5 px-3 py-1.5 text-xs font-bold text-text-muted">
            <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
            </svg>
            {code}
          </div>
        </div>

        {/* ══════════════════════════════════════════════════ */}
        {/* ── PLAYING PHASE ── */}
        {/* ══════════════════════════════════════════════════ */}
        {phase === "playing" && (
          <>
            {/* Timer */}
            <div className="mb-6 animate-fade-in">
              <CircularTimer
                key={currentRound?.id ?? "idle"}
                timeLeft={timer.timeLeft}
                totalTime={timer.totalTime}
              />
            </div>

            {/* Actor Card */}
            <div className="mb-8 w-full animate-scale-in" style={{ animationDelay: "0.1s" }}>
              <div className="group relative overflow-hidden border border-white/10 bg-white/2 p-1 backdrop-blur-md transition-all duration-500 hover:border-white/20">
                <div className="absolute -inset-px bg-gradient-to-br from-[#0095ff]/25 to-white/5 opacity-20 blur-sm transition-opacity duration-500 group-hover:opacity-35" />
                <div className="relative border border-white/5 bg-[#0a0a0d]/90 p-6 sm:p-8">
                  <div className="relative flex flex-col items-center text-center">
                    {creditsLoading ? (
                      <div className="mb-5 flex h-24 w-24 items-center justify-center rounded-none bg-[#050507] sm:h-28 sm:w-28">
                        <div className="h-8 w-8 animate-spin rounded-full border-4 border-white/10 border-t-white" />
                      </div>
                    ) : (
                      <div className="mb-5 relative">
                        <div className="flex h-24 w-24 items-center justify-center rounded-none bg-gradient-to-br from-white/20 via-white/10 to-white/5 text-5xl shadow-2xl ring-1 ring-white/15 transition-transform duration-500 group-hover:scale-105 sm:h-28 sm:w-28 sm:text-6xl"
                          style={{ animation: "avatar-float 4s ease-in-out infinite" }}
                        >
                          {celebrityImage ? (
                            <img
                              src={celebrityImage}
                              alt={celebrityName}
                              className="h-full w-full rounded-none object-cover"
                            />
                          ) : (
                            "🎬"
                          )}
                        </div>
                        <div className="absolute inset-0 -m-2 rounded-none bg-[#0095ff]/15 blur-lg" />
                      </div>
                    )}
                    <h2 className="mb-1.5 text-2xl font-black tracking-tight text-text-primary sm:text-3xl">
                      {celebrityName || "Loading..."}
                    </h2>
                    <p className="text-sm text-text-secondary">
                      {room?.industry === "bollywood" || room?.industry === "Bollywood"
                        ? "Bollywood"
                        : room?.industry === "hollywood" || room?.industry === "Hollywood"
                          ? "Hollywood"
                          : "Mixed Industries"}
                    </p>
                    <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-2 text-xs font-semibold text-text-muted">
                      <svg className="h-3.5 w-3.5 text-[#0095ff]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904L9 18.75l-.813-2.846a4.5 4.5 0 00-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 003.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 003.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 00-3.09 3.09z" />
                      </svg>
                      Name a movie starring this person
                    </div>
                    {validTitles.length > 0 && (
                      <p className="mt-2 text-xs text-text-muted/60">
                        {validTitles.length} titles in TMDb database
                      </p>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Answer Input */}
            <div className="mb-6 w-full animate-slide-up" style={{ animationDelay: "0.15s" }}>
              <div className="relative">
                <input
                  ref={inputRef}
                  type="text"
                  value={answer}
                  onChange={(e) => setAnswer(e.target.value)}
                  onKeyDown={handleKeyDown}
                  disabled={submitted || meEliminated}
                  placeholder={
                    meEliminated
                      ? "Eliminated — you can no longer answer"
                      : submitted
                        ? "Answer submitted!"
                        : "Type a movie name..."
                  }
                  className={`w-full rounded-none border-2 bg-white/2 px-5 py-4 pr-14 text-lg font-semibold text-white placeholder:text-text-muted/50 backdrop-blur-sm transition-all duration-300 focus:outline-none ${
                    meEliminated
                      ? "border-[#f87171]/30 bg-[#f87171]/5 cursor-not-allowed"
                      : submitted
                        ? "border-[#0095ff]/30 bg-[#0095ff]/5 cursor-not-allowed"
                        : "border-white/20 hover:border-white/30 focus:border-[#0095ff]/60 focus:shadow-[0_0_0_1px_rgba(0,149,255,0.35),0_0_25px_rgba(0,149,255,0.15)]"
                  }`}
                />
                {submitted && !meEliminated && (
                  <div className="absolute right-4 top-1/2 -translate-y-1/2">
                    <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#0095ff]/20">
                      <svg className="h-5 w-5 text-[#0095ff]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                      </svg>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Submit Button */}
            <div className="mb-8 w-full animate-slide-up" style={{ animationDelay: "0.2s" }}>
              {meEliminated ? (
                <div className="flex w-full items-center justify-center gap-3 border border-[#f87171]/40 bg-[#f87171]/10 px-6 py-4 text-sm font-bold text-[#f87171] backdrop-blur-sm">
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
                  </svg>
                  You&apos;ve been eliminated — watch and cheer!
                </div>
              ) : !submitted ? (
                <button
                  onClick={handleSubmit}
                  disabled={!answer.trim()}
                  className="film-cta film-cta-primary film-cta-block px-8 py-4 text-lg disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 12L3.269 3.126A59.768 59.768 0 0121.485 12 59.77 59.77 0 013.27 20.876L5.999 12zm0 0h7.5" />
                  </svg>
                  Submit Answer
                </button>
              ) : (
                <div className="flex w-full items-center justify-center gap-3 border border-white/10 bg-white/2 px-6 py-4 text-sm font-semibold text-text-secondary backdrop-blur-sm">
                  <div className="flex h-6 w-6 items-center justify-center rounded-full bg-[#0095ff]/20">
                    <svg className="h-3.5 w-3.5 text-[#0095ff]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                    </svg>
                  </div>
                  Answer submitted! Waiting for others...
                </div>
              )}
            </div>

            {/* Skip Actor */}
            {totalPlayers >= 2 && (
              <div className="mb-8 w-full animate-slide-up" style={{ animationDelay: "0.25s" }}>
                <div className="border border-white/10 bg-white/2 p-4 backdrop-blur-sm">
                  <div className="mb-2.5 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <svg className="h-4 w-4 text-text-muted" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M5.25 5.653c0-.856.917-1.398 1.667-.986l11.54 6.348a1.125 1.125 0 010 1.971l-11.54 6.347a1.125 1.125 0 01-1.667-.985V5.653zM19.5 5.25v13.5" />
                      </svg>
                      <span className="text-sm font-bold text-text-primary">Skip Actor</span>
                    </div>
                    <span className="rounded-md bg-white/5 px-2 py-0.5 text-[10px] font-bold tabular-nums text-text-muted">
                      {skipCount}/{requiredSkipVotes} votes
                    </span>
                  </div>
                  <button
                    onClick={handleToggleSkip}
                    disabled={meEliminated || skipping || isSkippingRound}
                    className={`flex w-full items-center justify-center gap-2 border px-4 py-2.5 text-sm font-bold transition-all duration-300 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 ${
                      mySkipVoted
                        ? "border-[#f87171]/40 bg-[#f87171]/15 text-[#f87171]"
                        : "border-white/20 bg-white/5 text-text-secondary hover:bg-white/10"
                    }`}
                  >
                    {skipping ? (
                      <>
                        <div className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                        Skipping...
                      </>
                    ) : mySkipVoted ? (
                      "Withdraw Vote"
                    ) : (
                      "Vote to Skip"
                    )}
                  </button>
                  <p className="mt-2 text-[11px] text-text-muted">
                    {skipCount >= requiredSkipVotes
                      ? "Majority reached — skipping this celebrity!"
                      : `${requiredSkipVotes - skipCount} more vote${requiredSkipVotes - skipCount === 1 ? "" : "s"} to restart with a fresh celebrity`}
                  </p>
                </div>
              </div>
            )}

            {/* Compact Scoreboard */}
            <div className="w-full animate-slide-up" style={{ animationDelay: "0.3s" }}>
              <Scoreboard
                players={playerData}
                round={currentRoundNumber}
                totalRounds={totalRounds}
                compact
              />
            </div>
          </>
        )}

        {/* ══════════════════════════════════════════════════ */}
        {/* ── WAITING PHASE ── */}
        {/* ══════════════════════════════════════════════════ */}
        {phase === "waiting" && (
          <div className="w-full">
            {settleLoading && (
              <div className="mb-6 flex items-center justify-center gap-3 border border-white/10 bg-white/2 px-6 py-4 text-sm font-semibold text-text-secondary backdrop-blur-sm animate-slide-up">
                <div className="h-5 w-5 animate-spin rounded-full border-2 border-white/15 border-t-white" />
                Scoring round...
              </div>
            )}
            {settleError && !settleLoading && (
              <div className="mb-6 flex flex-col items-center gap-3 border border-[#f87171]/40 bg-[#f87171]/10 px-6 py-4 text-center text-sm font-bold text-[#f87171] animate-slide-up">
                <p>Scoring failed: {settleError}</p>
                <button
                  onClick={runSettle}
                  className="rounded-lg bg-[#f87171]/20 px-4 py-2 text-xs font-bold text-[#f87171] transition-all hover:bg-[#f87171]/30"
                >
                  Retry scoring
                </button>
              </div>
            )}
            <div className="mb-6 animate-slide-up">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-bold text-text-primary">Players</h3>
                <span className="rounded-lg bg-white/5 px-2.5 py-1 text-xs font-bold text-text-muted">
                  {submittedCount}/{totalPlayers} submitted
                </span>
              </div>
              <div className="space-y-2">
                {players.map((p) => {
                  const hasSubmitted = submittedPlayerIds.has(p.id);
                  const isYou = p.id === playerId;
                  return (
                    <div
                      key={p.id}
                      className={`flex items-center gap-3 rounded-none border px-4 py-3 backdrop-blur-sm ${
                        p.eliminated
                          ? "border-[#f87171]/20 bg-[#f87171]/5 opacity-60"
                          : isYou
                            ? "border-[#0095ff]/20 bg-[#0095ff]/5"
                            : "border-white/10 bg-white/2"
                      }`}
                    >
                      <div className="relative shrink-0">
                        <div className={`flex h-10 w-10 items-center justify-center rounded-full bg-gradient-to-br ${p.color} text-lg shadow-md`}>
                          {p.eliminated ? (
                            <svg className="h-4 w-4 text-[#f87171]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M12 2.25c-2.89 0-5.25 2.36-5.25 5.25v2.25a4.5 4.5 0 01-2.25 3.899v3.351a2.25 2.25 0 002.25 2.25h10.5a2.25 2.25 0 002.25-2.25v-3.351a4.5 4.5 0 01-2.25-3.899V7.5c0-2.89-2.36-5.25-5.25-5.25z" />
                            </svg>
                          ) : (
                            p.avatar
                          )}
                        </div>
                        {hasSubmitted && !p.eliminated && (
                          <div className="absolute -bottom-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#0095ff] shadow-[0_0_8px_rgba(0,149,255,0.5)]">
                            <svg className="h-2.5 w-2.5 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                              <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                            </svg>
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold text-text-primary">
                          {p.name}
                          {isYou && <span className="ml-1.5 text-[9px] font-black text-[#0095ff]">YOU</span>}
                        </span>
                        <span className={`text-xs ${p.eliminated ? "text-[#f87171]" : hasSubmitted ? "text-[#0095ff]" : "text-text-muted"}`}>
                          {p.eliminated ? "Eliminated" : hasSubmitted ? "Submitted" : "Guessing..."}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="animate-slide-up" style={{ animationDelay: "0.2s" }}>
              <Scoreboard
                players={playerData}
                round={currentRoundNumber}
                totalRounds={totalRounds}
                compact
              />
            </div>
          </div>
        )}

        {/* ══════════════════════════════════════════════════ */}
        {/* ── REVEAL PHASE ── */}
        {/* ══════════════════════════════════════════════════ */}
        {phase === "reveal" && (
          <div className="w-full animate-scale-in">
            {/* Reveal header */}
            <div className="mb-5 text-center">
              <div className="film-icon-plate mx-auto mb-3 h-14 w-14">
                <svg className="h-7 w-7 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M2.036 12.322a1.012 1.012 0 010-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.963-7.178z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
              </div>
              <h2 className="film-heading text-xl sm:text-2xl">Answers Revealed</h2>
              <p className="mt-1 text-sm text-text-secondary">
                {duplicateCount > 0
                  ? `${duplicateCount} duplicate ${duplicateCount === 1 ? "guess" : "guesses"} found — penalty applied`
                  : wrongCount > 0
                    ? `${wrongCount} wrong or blank ${wrongCount === 1 ? "guess" : "guesses"} — −5 each`
                    : "All unique correct guesses — no penalties!"}
              </p>
            </div>

            {/* Reveal cards */}
            <div className="mb-5 space-y-2.5">
              {revealEntries.map((entry, i) => (
                <RevealCard
                  key={entry.id}
                  entry={entry}
                  index={i}
                  revealed={i < revealedCount}
                  scoreAnimating={scoreAnimating}
                />
              ))}
            </div>

            {/* Penalty flash */}
            {scoreAnimating && duplicateCount > 0 && (
              <div
                className="mb-5 flex items-center justify-center gap-2 border border-[#f87171]/30 bg-[#f87171]/5 py-3"
                style={{ animation: "slide-up 0.4s ease-out both" }}
              >
                <svg className="h-4 w-4 text-[#f87171]" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
                </svg>
                <span className="text-sm font-bold text-[#f87171]">
                  Duplicate penalty applied
                </span>
              </div>
            )}

            {/* Full Scoreboard */}
            <div className="mb-6">
              <Scoreboard
                players={playerData.map((p) => {
                  const entry = revealEntries.find((e) => e.id === p.id);
                  return {
                    ...p,
                    lastDelta: scoreAnimating && entry ? entry.scoreChange : 0,
                  };
                })}
                round={currentRoundNumber}
                totalRounds={totalRounds}
              />
            </div>

            {/* Next Round / Final Button */}
            {revealComplete &&
              (gameOver ? (
                <button
                  onClick={() => setPhase("results")}
                  className="film-cta film-cta-primary film-cta-block px-8 py-4 text-lg"
                  style={{ animation: "slide-up 0.4s ease-out both" }}
                >
                  See Final Results →
                </button>
              ) : isHost ? (
                <>
                  <button
                    onClick={handleNextRound}
                    disabled={startingNextRound}
                    className="film-cta film-cta-primary film-cta-block px-8 py-4 text-lg disabled:cursor-not-allowed disabled:opacity-70"
                    style={{ animation: "slide-up 0.4s ease-out both" }}
                  >
                    {startingNextRound ? (
                      <span className="flex items-center justify-center gap-3">
                        <div className="h-5 w-5 animate-spin rounded-full border-2 border-[#050507]/30 border-t-[#050507]" />
                        Picking next celebrity...
                      </span>
                    ) : (
                      "Next Round →"
                    )}
                  </button>
                  {nextRoundError && (
                    <p className="mt-3 flex items-center justify-center gap-2 border border-[#f87171]/40 bg-[#f87171]/10 px-4 py-3 text-sm font-semibold text-[#f87171]">
                      {nextRoundError}
                    </p>
                  )}
                </>
              ) : (
                <div
                  className="flex w-full items-center justify-center gap-3 border border-white/10 bg-white/2 px-6 py-4 text-sm font-semibold text-text-secondary backdrop-blur-sm"
                  style={{ animation: "slide-up 0.4s ease-out both" }}
                >
                  <div className="h-4 w-4 animate-spin rounded-full border-2 border-white/15 border-t-white" />
                  Waiting for host to start the next round...
                </div>
              ))}
          </div>
        )}

        {/* ══════════════════════════════════════════════════ */}
        {/* ── RESULTS PHASE (final) ── */}
        {/* ══════════════════════════════════════════════════ */}
        {phase === "results" && (
          <div className="w-full animate-scale-in">
            <WinnerScreen
              players={playerData}
              totalRounds={totalRounds}
              onPlayAgain={handlePlayAgain}
            />
          </div>
        )}
      </div>
    </div>
  );
}

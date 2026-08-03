"use client";

import { useMemo, useRef, useEffect, useState } from "react";

/* ─── Types ─── */
export interface PlayerScore {
  id: string;
  name: string;
  avatar: string;
  color: string;
  score: number;
  lastDelta: number;
  isYou: boolean;
  /** Player is out of the game (score dropped to 0 or below) */
  eliminated?: boolean;
}

interface ScoreboardProps {
  players: PlayerScore[];
  /** Current round number */
  round: number;
  /** Total rounds */
  totalRounds: number;
  /** Show compact inline version during gameplay */
  compact?: boolean;
  /** Callback when a player's rank position changes */
  onRankChange?: (playerId: string, oldRank: number, newRank: number) => void;
}

/* ─── Rank Medal ─── */
function RankMedal({ rank }: { rank: number }) {
  if (rank === 0) {
    return (
      <div className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-amber-400 to-yellow-500 text-sm font-black text-amber-950 shadow-[0_0_12px_rgba(251,191,36,0.4)]">
        1
      </div>
    );
  }
  if (rank === 1) {
    return (
      <div className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-gray-300 to-gray-400 text-sm font-black text-gray-800 shadow-[0_0_8px_rgba(156,163,175,0.3)]">
        2
      </div>
    );
  }
  if (rank === 2) {
    return (
      <div className="flex h-7 w-7 items-center justify-center rounded-full bg-gradient-to-br from-amber-600 to-amber-800 text-sm font-black text-amber-200 shadow-[0_0_8px_rgba(180,83,9,0.3)]">
        3
      </div>
    );
  }
  return (
    <div className="flex h-7 w-7 items-center justify-center rounded-full bg-white/5 text-sm font-bold text-text-muted">
      {rank + 1}
    </div>
  );
}

/* ─── Score Delta Pill ─── */
function ScoreDelta({ delta, animate }: { delta: number; animate: boolean }) {
  if (delta === 0) return null;

  const isPositive = delta > 0;

  return (
    <span
      className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-black tabular-nums ${
        isPositive
          ? "bg-neon/10 text-neon"
          : "bg-danger/10 text-danger"
      } ${animate ? "score-delta-enter" : ""}`}
    >
      {isPositive ? (
        <svg className="h-2.5 w-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 10.5L12 3m0 0l7.5 7.5M12 3v18" />
        </svg>
      ) : (
        <svg className="h-2.5 w-2.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 13.5L12 21m0 0l-7.5-7.5M12 21V3" />
        </svg>
      )}
      {isPositive ? "+" : ""}{delta}
    </span>
  );
}

/* ─── Rank Change Arrow ─── */
function RankChange({ change }: { change: number }) {
  if (change === 0) {
    return (
      <div className="flex h-5 w-5 items-center justify-center">
        <div className="h-0.5 w-2.5 rounded-full bg-text-muted/30" />
      </div>
    );
  }

  const isUp = change > 0;

  return (
    <div className={`flex h-5 w-5 items-center justify-center ${isUp ? "rank-up" : "rank-down"}`}>
      <svg
        className={`h-3.5 w-3.5 ${isUp ? "text-neon" : "text-danger"}`}
        fill="none"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth={2.5}
      >
        <path strokeLinecap="round" strokeLinejoin="round" d={isUp ? "M4.5 15.75l7.5-7.5 7.5 7.5" : "M19.5 8.25l-7.5 7.5-7.5-7.5"} />
      </svg>
      <span className={`absolute text-[8px] font-black ${isUp ? "text-neon" : "text-danger"}`}>
        {Math.abs(change)}
      </span>
    </div>
  );
}

/* ─── Floating Score Change ─── */
function FloatingDelta({ delta, show }: { delta: number; show: boolean }) {
  if (!show || delta === 0) return null;

  const isPositive = delta > 0;

  return (
    <div
      className={`pointer-events-none absolute -right-1 -top-1 z-20 floating-delta ${
        isPositive ? "text-neon" : "text-danger"
      }`}
    >
      <span className="text-sm font-black tabular-nums drop-shadow-lg">
        {isPositive ? "+" : ""}{delta}
      </span>
    </div>
  );
}

/* ─── Main Component ─── */
export function Scoreboard({
  players,
  round,
  totalRounds,
  compact = false,
}: ScoreboardProps) {
  const [showDeltas, setShowDeltas] = useState(false);
  const [animatedRanks] = useState(true);
  const prevRanksRef = useRef<Map<string, number>>(new Map());
  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());

  /* Sort players by score descending */
  const ranked = useMemo(() => {
    return [...players].sort((a, b) => b.score - a.score);
  }, [players]);

  /* Calculate rank changes */
  const rankChanges = useMemo(() => {
    const changes = new Map<string, number>();
    ranked.forEach((player, currentRank) => {
      const prevRank = prevRanksRef.current.get(player.id);
      if (prevRank !== undefined) {
        changes.set(player.id, prevRank - currentRank);
      } else {
        changes.set(player.id, 0);
      }
    });
    return changes;
  }, [ranked]);

  /* Update previous ranks after render */
  useEffect(() => {
    const timer = setTimeout(() => {
      ranked.forEach((player, rank) => {
        prevRanksRef.current.set(player.id, rank);
      });
    }, 800);
    return () => clearTimeout(timer);
  }, [ranked]);

  /* Show deltas briefly after round change */
  useEffect(() => {
    if (round > 1) {
      setShowDeltas(true);
      const timer = setTimeout(() => setShowDeltas(false), 3000);
      return () => clearTimeout(timer);
    }
  }, [round]);

  const hasAnyDelta = players.some((p) => p.lastDelta !== 0);

  /* ── COMPACT VIEW ── */
  if (compact) {
    return (
      <div className="w-full rounded-2xl border border-border-subtle bg-bg-elevated/80 backdrop-blur-md">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-2.5">
          <div className="flex items-center gap-2">
            <svg className="h-3.5 w-3.5 text-secondary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 18.75h-9m9 0a3 3 0 013 3h-15a3 3 0 013-3m9 0v-3.375c0-.621-.503-1.125-1.125-1.125h-.871M7.5 18.75v-3.375c0-.621.504-1.125 1.125-1.125h.872m5.007 0H9.497m5.007 0a7.454 7.454 0 01-.982-3.172M9.497 14.25a7.454 7.454 0 00.981-3.172M5.25 4.236c-.982.143-1.954.317-2.916.52A6.003 6.003 0 007.73 9.728M5.25 4.236V4.5c0 2.108.966 3.99 2.48 5.228M5.25 4.236V2.721C7.456 2.41 9.71 2.25 12 2.25c2.291 0 4.545.16 6.75.47v1.516M18.75 4.236c.982.143 1.954.317 2.916.52A6.003 6.003 0 0016.27 9.728M18.75 4.236V4.5c0 2.108-.966 3.99-2.48 5.228m0 0a6.023 6.023 0 01-2.77.853m0 0l.003.011m-.003-.011a6.016 6.016 0 01-2.775-.854m0 0a6.022 6.022 0 01-2.48-5.228" />
            </svg>
            <span className="text-[10px] font-bold uppercase tracking-wider text-text-muted">Leaderboard</span>
          </div>
          <span className="rounded-md bg-white/5 px-2 py-0.5 text-[10px] font-bold tabular-nums text-text-muted">
            R{round}/{totalRounds}
          </span>
        </div>

        {/* Compact player rows */}
        <div className="space-y-0.5 px-2 pb-2">
          {ranked.map((player, i) => {
            const delta = rankChanges.get(player.id) ?? 0;
            return (
              <div
                key={player.id}
                ref={(el) => { if (el) rowRefs.current.set(player.id, el); }}
                className={`relative flex items-center gap-2.5 rounded-xl px-3 py-2 transition-all duration-500 ${
                  player.eliminated ? "opacity-50" : ""
                } ${
                  player.isYou
                    ? "bg-primary/8 border border-primary/15"
                    : "hover:bg-white/3"
                } ${animatedRanks ? "rank-row" : ""}`}
                style={{
                  animationDelay: `${i * 60}ms`,
                }}
              >
                {/* Rank */}
                <RankMedal rank={i} />

                {/* Avatar */}
                <div className={`relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${player.color} text-sm shadow-md`}>
                  {player.eliminated ? (
                    <svg className="h-4 w-4 text-danger" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 2.25c-2.89 0-5.25 2.36-5.25 5.25v2.25a4.5 4.5 0 01-2.25 3.899v3.351a2.25 2.25 0 002.25 2.25h10.5a2.25 2.25 0 002.25-2.25v-3.351a4.5 4.5 0 01-2.25-3.899V7.5c0-2.89-2.36-5.25-5.25-5.25z" />
                    </svg>
                  ) : (
                    player.avatar
                  )}
                  {!player.eliminated && <FloatingDelta delta={player.lastDelta} show={showDeltas} />}
                </div>

                {/* Name */}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className={`truncate text-xs font-bold ${player.isYou ? "text-primary-light" : "text-text-primary"}`}>
                      {player.isYou ? "You" : player.name}
                    </span>
                    {player.isYou && (
                      <span className="shrink-0 rounded bg-primary/15 px-1 py-px text-[8px] font-black text-primary-light">
                        YOU
                      </span>
                    )}
                    {player.eliminated && (
                      <span className="shrink-0 rounded bg-danger/15 px-1 py-px text-[8px] font-black text-danger">
                        OUT
                      </span>
                    )}
                  </div>
                </div>

                {/* Rank change */}
                <RankChange change={player.eliminated ? 0 : delta} />

                {/* Score */}
                <div className="flex items-center gap-1.5">
                  <span className="tabular-nums text-sm font-black text-text-primary">
                    {player.score}
                  </span>
                  {showDeltas && !player.eliminated && player.lastDelta !== 0 && (
                    <ScoreDelta delta={player.lastDelta} animate />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  /* ── FULL VIEW (reveal phase) ── */
  return (
    <div className="w-full overflow-hidden rounded-2xl border border-border-subtle bg-bg-elevated/80 backdrop-blur-md">
      {/* Header */}
      <div className="flex items-center justify-between border-b border-border-subtle px-5 py-3">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-secondary/15">
            <svg className="h-4 w-4 text-secondary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 18.75h-9m9 0a3 3 0 013 3h-15a3 3 0 013-3m9 0v-3.375c0-.621-.503-1.125-1.125-1.125h-.871M7.5 18.75v-3.375c0-.621.504-1.125 1.125-1.125h.872m5.007 0H9.497m5.007 0a7.454 7.454 0 01-.982-3.172M9.497 14.25a7.454 7.454 0 00.981-3.172M5.25 4.236c-.982.143-1.954.317-2.916.52A6.003 6.003 0 007.73 9.728M5.25 4.236V4.5c0 2.108.966 3.99 2.48 5.228M5.25 4.236V2.721C7.456 2.41 9.71 2.25 12 2.25c2.291 0 4.545.16 6.75.47v1.516M18.75 4.236c.982.143 1.954.317 2.916.52A6.003 6.003 0 0016.27 9.728M18.75 4.236V4.5c0 2.108-.966 3.99-2.48 5.228m0 0a6.023 6.023 0 01-2.77.853m0 0l.003.011m-.003-.011a6.016 6.016 0 01-2.775-.854m0 0a6.022 6.022 0 01-2.48-5.228" />
            </svg>
          </div>
          <div>
            <h3 className="text-sm font-bold text-text-primary">Scoreboard</h3>
            <p className="text-[10px] text-text-muted">Round {round} of {totalRounds}</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 rounded-lg bg-white/5 px-2.5 py-1">
          <span className="relative flex h-1.5 w-1.5">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-neon opacity-75" />
            <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-neon" />
          </span>
          <span className="text-[10px] font-bold text-text-muted">LIVE</span>
        </div>
      </div>

      {/* Column labels */}
      <div className="flex items-center gap-3 border-b border-border-subtle/50 px-5 py-2 text-[10px] font-bold uppercase tracking-wider text-text-muted/60">
        <div className="w-7 text-center">#</div>
        <div className="w-8" />
        <div className="flex-1">Player</div>
        <div className="w-5" />
        <div className="w-20 text-right">Score</div>
      </div>

      {/* Player rows */}
      <div className="p-2">
        {ranked.map((player, i) => {
          const delta = rankChanges.get(player.id) ?? 0;
          const isTop = i === 0;

          return (
            <div
              key={player.id}
              ref={(el) => { if (el) rowRefs.current.set(player.id, el); }}
              className={`relative flex items-center gap-3 rounded-xl px-3 py-3 transition-all duration-500 ${
                player.eliminated ? "opacity-50" : ""
              } ${
                player.isYou
                  ? "bg-primary/8 border border-primary/15"
                  : isTop
                    ? "bg-secondary/5 border border-secondary/10"
                    : "hover:bg-white/3 border border-transparent"
              } ${animatedRanks ? "rank-row" : ""}`}
              style={{
                animationDelay: `${i * 80}ms`,
              }}
            >
              {/* Rank */}
              <div className="w-7">
                <RankMedal rank={i} />
              </div>

              {/* Avatar */}
              <div className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${player.color} text-lg shadow-lg`}>
                {player.eliminated ? (
                  <svg className="h-5 w-5 text-danger" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 2.25c-2.89 0-5.25 2.36-5.25 5.25v2.25a4.5 4.5 0 01-2.25 3.899v3.351a2.25 2.25 0 002.25 2.25h10.5a2.25 2.25 0 002.25-2.25v-3.351a4.5 4.5 0 01-2.25-3.899V7.5c0-2.89-2.36-5.25-5.25-5.25z" />
                  </svg>
                ) : (
                  player.avatar
                )}
                {!player.eliminated && <FloatingDelta delta={player.lastDelta} show={showDeltas} />}
              </div>

              {/* Name + rank change */}
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className={`truncate text-sm font-bold ${player.isYou ? "text-primary-light" : "text-text-primary"}`}>
                    {player.isYou ? "You" : player.name}
                  </span>
                  {player.isYou && (
                    <span className="shrink-0 rounded bg-primary/15 px-1.5 py-0.5 text-[9px] font-black text-primary-light">
                      YOU
                    </span>
                  )}
                  {player.eliminated && (
                    <span className="shrink-0 rounded bg-danger/15 px-1.5 py-0.5 text-[9px] font-black text-danger">
                      ELIMINATED
                    </span>
                  )}
                </div>
                {!player.eliminated && delta !== 0 && (
                  <span className={`text-[10px] font-bold ${delta > 0 ? "text-neon" : "text-danger"}`}>
                    {delta > 0 ? `↑ ${delta} position${delta > 1 ? "s" : ""}` : `↓ ${Math.abs(delta)} position${Math.abs(delta) > 1 ? "s" : ""}`}
                  </span>
                )}
              </div>

              {/* Rank change arrow */}
              <div className="w-5">
                <RankChange change={player.eliminated ? 0 : delta} />
              </div>

              {/* Score + delta */}
              <div className="flex w-20 flex-col items-end gap-0.5">
                <span className={`tabular-nums text-base font-black ${player.isYou ? "text-primary-light" : "text-text-primary"}`}>
                  {player.score}
                </span>
                {showDeltas && !player.eliminated && player.lastDelta !== 0 && (
                  <ScoreDelta delta={player.lastDelta} animate />
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Summary footer */}
      {hasAnyDelta && showDeltas && (
        <div className="border-t border-border-subtle px-5 py-3">
          <div className="flex items-center justify-between text-xs">
            <span className="text-text-muted">
              {players.filter((p) => p.lastDelta > 0).length} gained · {players.filter((p) => p.lastDelta < 0).length} lost
            </span>
            <span className="text-text-muted">
              Highest: <span className="font-bold text-secondary">{Math.max(...players.map((p) => p.score))}</span>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

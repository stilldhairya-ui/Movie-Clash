"use client";

import { useMemo, useEffect, useState } from "react";
import Link from "next/link";

/* ─── Types ─── */
export interface WinnerPlayer {
  id: string;
  name: string;
  avatar: string;
  color: string;
  score: number;
  isYou: boolean;
  /** Player was eliminated mid-game (score dropped to 0 or below) */
  eliminated?: boolean;
}

interface WinnerScreenProps {
  players: WinnerPlayer[];
  totalRounds: number;
  onPlayAgain: () => void;
}

/* ─── Confetti Particle ─── */
function ConfettiParticle({ index }: { index: number }) {
  const style = useMemo(() => {
    const colors = [
      "#7c3aed", "#a78bfa", "#ec4899", "#f472b6",
      "#f59e0b", "#fbbf24", "#06ffa5", "#22c55e",
      "#ef4444", "#3b82f6", "#06b6d4", "#f97316",
    ];
    const shapes = ["square", "circle", "strip"];
    const shape = shapes[index % shapes.length];
    const color = colors[index % colors.length];
    const left = `${(index * 7.3 + 3) % 100}%`;
    const delay = `${(index * 0.13) % 2.5}s`;
    const duration = `${2.5 + (index % 4) * 0.5}s`;
    const size = 6 + (index % 5) * 2;
    const drift = `${((index % 7) - 3) * 30}px`;

    return {
      position: "absolute" as const,
      top: "-5%",
      left,
      width: shape === "strip" ? `${size / 2}px` : `${size}px`,
      height: shape === "strip" ? `${size * 2.5}px` : `${size}px`,
      backgroundColor: color,
      borderRadius: shape === "circle" ? "50%" : "2px",
      animation: `confetti-fall ${duration} ease-in ${delay} infinite`,
      ["--confetti-drift" as string]: drift,
      ["--confetti-rotate" as string]: `${(index * 47) % 720}deg`,
      opacity: 0.9,
      zIndex: 50,
    };
  }, [index]);

  return <div style={style} />;
}

/* ─── Crown SVG ─── */
function Crown() {
  return (
    <svg viewBox="0 0 64 64" className="h-8 w-8 sm:h-10 sm:w-10">
      <defs>
        <linearGradient id="crown-gradient" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#fbbf24" />
          <stop offset="50%" stopColor="#f59e0b" />
          <stop offset="100%" stopColor="#d97706" />
        </linearGradient>
      </defs>
      <path
        d="M8 44 L12 16 L20 28 L32 8 L44 28 L52 16 L56 44 Z"
        fill="url(#crown-gradient)"
        stroke="#d97706"
        strokeWidth="2"
      />
      <circle cx="12" cy="16" r="3" fill="#fbbf24" />
      <circle cx="32" cy="8" r="3.5" fill="#fbbf24" />
      <circle cx="52" cy="16" r="3" fill="#fbbf24" />
      <rect x="8" y="44" width="48" height="6" rx="2" fill="url(#crown-gradient)" stroke="#d97706" strokeWidth="1.5" />
    </svg>
  );
}

/* ─── Medal Badge ─── */
function MedalBadge({ rank }: { rank: number }) {
  if (rank === 0) {
    return (
      <div className="relative">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-amber-300 via-yellow-400 to-amber-500 text-2xl font-black text-amber-900 shadow-[0_0_25px_rgba(251,191,36,0.5)] medal-gold">
          🥇
        </div>
        <div className="absolute inset-0 -m-1.5 rounded-full bg-gradient-to-br from-amber-300/30 to-yellow-400/30 blur-md" />
      </div>
    );
  }
  if (rank === 1) {
    return (
      <div className="relative">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-br from-gray-200 via-gray-300 to-gray-400 text-xl font-black text-gray-700 shadow-[0_0_15px_rgba(156,163,175,0.4)] medal-silver">
          🥈
        </div>
      </div>
    );
  }
  if (rank === 2) {
    return (
      <div className="relative">
        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-br from-amber-600 via-amber-700 to-amber-800 text-xl font-black text-amber-200 shadow-[0_0_12px_rgba(180,83,9,0.35)] medal-bronze">
          🥉
        </div>
      </div>
    );
  }
  return (
    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-white/5 text-sm font-bold text-text-muted">
      {rank + 1}
    </div>
  );
}

/* ─── Main Component ─── */
export function WinnerScreen({ players, totalRounds, onPlayAgain }: WinnerScreenProps) {
  const [showContent, setShowContent] = useState(false);
  const [showRankings, setShowRankings] = useState(false);
  const [showButtons, setShowButtons] = useState(false);

  const ranked = useMemo(() => {
    return [...players].sort((a, b) => b.score - a.score);
  }, [players]);

  const champion = ranked[0];
  const isChampionYou = champion?.isYou ?? false;

  /* Staggered reveal */
  useEffect(() => {
    const t1 = setTimeout(() => setShowContent(true), 300);
    const t2 = setTimeout(() => setShowRankings(true), 1200);
    const t3 = setTimeout(() => setShowButtons(true), 2000);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, []);

  return (
    <div className="relative w-full overflow-hidden">
      {/* ── Confetti Layer ── */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" style={{ zIndex: 50 }}>
        {[...Array(40)].map((_, i) => (
          <ConfettiParticle key={i} index={i} />
        ))}
      </div>

      {/* ── Content ── */}
      <div className="relative z-10">
        {/* Champion Card */}
        <div
          className={`mb-6 transition-all duration-700 ${
            showContent ? "opacity-100 translate-y-0" : "opacity-0 translate-y-6"
          }`}
        >
          <div className="relative overflow-hidden rounded-3xl border-2 border-amber-400/30 bg-gradient-to-b from-bg-elevated to-bg-base p-6 text-center backdrop-blur-md sm:p-8">
            {/* Radial glow behind champion */}
            <div className="pointer-events-none absolute inset-0">
              <div className="absolute left-1/2 top-0 h-64 w-64 -translate-x-1/2 rounded-full bg-gradient-to-b from-amber-400/20 via-yellow-500/10 to-transparent blur-3xl" />
              <div className="absolute left-1/2 top-12 h-32 w-32 -translate-x-1/2 rounded-full bg-gradient-to-b from-amber-300/25 to-transparent blur-xl" />
            </div>

            {/* Crown */}
            <div
              className={`mb-3 transition-all duration-500 delay-500 ${
                showContent ? "opacity-100 scale-100" : "opacity-0 scale-50"
              }`}
            >
              <div className="relative mx-auto inline-flex">
                <Crown />
                <div className="absolute -inset-2 rounded-full bg-amber-400/10 blur-lg" />
              </div>
            </div>

            {/* Label */}
            <div
              className={`mb-2 transition-all duration-500 delay-700 ${
                showContent ? "opacity-100 translate-y-0" : "opacity-0 translate-y-2"
              }`}
            >
              <span className="inline-block rounded-full bg-amber-400/15 px-4 py-1.5 text-xs font-black uppercase tracking-widest text-amber-400">
                {isChampionYou ? "You Win!" : `${champion?.name} Wins!`}
              </span>
            </div>

            {/* Champion Avatar */}
            <div
              className={`mx-auto mb-4 transition-all duration-700 delay-300 ${
                showContent ? "opacity-100 scale-100" : "opacity-0 scale-75"
              }`}
            >
              <div className="relative inline-flex">
                <div
                  className={`flex h-28 w-28 items-center justify-center rounded-full bg-gradient-to-br ${champion?.color} text-6xl shadow-2xl sm:h-32 sm:w-32 sm:text-7xl champion-pulse`}
                  style={{ animation: "champion-breathe 3s ease-in-out infinite" }}
                >
                  {champion?.avatar}
                </div>
                {/* Glow ring */}
                <div className="absolute inset-0 -m-3 rounded-full bg-gradient-to-br from-amber-400/20 to-yellow-500/10 blur-xl" />
                {/* Sparkle dots */}
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="absolute h-1.5 w-1.5 rounded-full bg-amber-300"
                    style={{
                      top: `${20 + (i % 2) * 50}%`,
                      left: i < 2 ? "-8%" : "auto",
                      right: i >= 2 ? "-8%" : "auto",
                      animation: `sparkle 1.5s ease-in-out ${i * 0.3}s infinite`,
                    }}
                  />
                ))}
              </div>
            </div>

            {/* Champion Name */}
            <h2
              className={`mb-1 text-2xl font-black tracking-tight sm:text-3xl transition-all duration-500 delay-500 ${
                showContent ? "opacity-100 translate-y-0" : "opacity-0 translate-y-3"
              } ${isChampionYou ? "gradient-text" : "text-text-primary"}`}
            >
              {isChampionYou ? "You" : champion?.name}
            </h2>

            {/* Score */}
            <div
              className={`transition-all duration-500 delay-700 ${
                showContent ? "opacity-100 translate-y-0" : "opacity-0 translate-y-2"
              }`}
            >
              <div className="inline-flex items-center gap-2 rounded-full bg-white/5 px-5 py-2">
                <svg className="h-4 w-4 text-secondary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 18.75h-9m9 0a3 3 0 013 3h-15a3 3 0 013-3m9 0v-3.375c0-.621-.503-1.125-1.125-1.125h-.871M7.5 18.75v-3.375c0-.621.504-1.125 1.125-1.125h.872m5.007 0H9.497m5.007 0a7.454 7.454 0 01-.982-3.172M9.497 14.25a7.454 7.454 0 00.981-3.172M5.25 4.236c-.982.143-1.954.317-2.916.52A6.003 6.003 0 007.73 9.728M5.25 4.236V4.5c0 2.108.966 3.99 2.48 5.228M5.25 4.236V2.721C7.456 2.41 9.71 2.25 12 2.25c2.291 0 4.545.16 6.75.47v1.516M18.75 4.236c.982.143 1.954.317 2.916.52A6.003 6.003 0 0016.27 9.728M18.75 4.236V4.5c0 2.108-.966 3.99-2.48 5.228m0 0a6.023 6.023 0 01-2.77.853m0 0l.003.011m-.003-.011a6.016 6.016 0 01-2.775-.854m0 0a6.022 6.022 0 01-2.48-5.228" />
                </svg>
                <span className="text-lg font-black tabular-nums text-secondary">{champion?.score}</span>
                <span className="text-xs font-bold text-text-muted">points</span>
              </div>
            </div>
          </div>
        </div>

        {/* ── Final Rankings ── */}
        <div
          className={`mb-6 transition-all duration-600 ${
            showRankings ? "opacity-100 translate-y-0" : "opacity-0 translate-y-4"
          }`}
        >
          <div className="rounded-2xl border border-border-subtle bg-bg-elevated/80 backdrop-blur-md">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-border-subtle px-5 py-3">
              <h3 className="text-sm font-bold text-text-primary">Final Standings</h3>
              <span className="rounded-md bg-white/5 px-2.5 py-1 text-[10px] font-bold text-text-muted">
                {totalRounds} rounds
              </span>
            </div>

            {/* Rankings */}
            <div className="p-2">
              {ranked.map((player, i) => (
                <div
                  key={player.id}
                  className={`relative flex items-center gap-3 rounded-xl px-4 py-3 transition-all duration-500 ${
                    player.eliminated ? "opacity-50" : ""
                  } ${
                    player.isYou
                      ? "bg-primary/8 border border-primary/15"
                      : i === 0
                        ? "bg-amber-400/5 border border-amber-400/10"
                        : "border border-transparent hover:bg-white/3"
                  }`}
                  style={{
                    animation: showRankings
                      ? `rank-row 0.5s cubic-bezier(0.22, 1, 0.36, 1) both`
                      : "none",
                    animationDelay: `${i * 120}ms`,
                  }}
                >
                  {/* Medal / Rank */}
                  <MedalBadge rank={i} />

                  {/* Avatar */}
                  <div className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${player.color} text-xl shadow-lg`}>
                    {player.eliminated ? (
                      <svg className="h-5 w-5 text-danger" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M12 2.25c-2.89 0-5.25 2.36-5.25 5.25v2.25a4.5 4.5 0 01-2.25 3.899v3.351a2.25 2.25 0 002.25 2.25h10.5a2.25 2.25 0 002.25-2.25v-3.351a4.5 4.5 0 01-2.25-3.899V7.5c0-2.89-2.36-5.25-5.25-5.25z" />
                      </svg>
                    ) : (
                      player.avatar
                    )}
                  </div>

                  {/* Name */}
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
                    {i === 0 && (
                      <span className="text-[10px] font-bold text-amber-400">Champion</span>
                    )}
                    {i === 1 && (
                      <span className="text-[10px] font-bold text-gray-400">Runner-up</span>
                    )}
                  </div>

                  {/* Score */}
                  <div className="text-right">
                    <span className={`tabular-nums text-lg font-black ${i === 0 ? "text-secondary" : "text-text-primary"}`}>
                      {player.score}
                    </span>
                    <span className="ml-1 text-[10px] font-bold text-text-muted">pts</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* ── Action Buttons ── */}
        <div
          className={`space-y-3 transition-all duration-500 ${
            showButtons ? "opacity-100 translate-y-0" : "opacity-0 translate-y-4"
          }`}
        >
          {/* Play Again */}
          <button
            onClick={onPlayAgain}
            className="group relative w-full overflow-hidden rounded-2xl px-8 py-4 text-lg font-bold text-white shadow-xl transition-all duration-300 active:scale-[0.98]"
          >
            <span className="relative z-10 flex items-center justify-center gap-3">
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0l3.181 3.183a8.25 8.25 0 0013.803-3.7M4.031 9.865a8.25 8.25 0 0113.803-3.7l3.181 3.182" />
              </svg>
              Play Again
            </span>
            <div className="absolute inset-0 rounded-2xl bg-gradient-to-r from-primary to-accent shadow-[0_0_30px_rgba(124,58,237,0.3)] transition-shadow duration-300 group-hover:shadow-[0_0_50px_rgba(124,58,237,0.45)]" />
            <div className="absolute inset-0 rounded-2xl bg-gradient-to-r from-accent to-primary opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
          </button>

          {/* Return Home */}
          <Link
            href="/"
            className="flex w-full items-center justify-center gap-3 rounded-2xl border border-border-subtle bg-bg-elevated/80 px-8 py-4 text-lg font-bold text-text-primary backdrop-blur-sm transition-all duration-300 hover:border-border-default hover:bg-bg-surface hover:scale-[1.01] active:scale-[0.99]"
          >
            <svg className="h-5 w-5 text-text-muted" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M2.25 12l8.954-8.955c.44-.439 1.152-.439 1.591 0L21.75 12M4.5 9.75v10.125c0 .621.504 1.125 1.125 1.125H9.75v-4.875c0-.621.504-1.125 1.125-1.125h2.25c.621 0 1.125.504 1.125 1.125V21h4.125c.621 0 1.125-.504 1.125-1.125V9.75M8.25 21h8.25" />
            </svg>
            Return Home
          </Link>
        </div>
      </div>
    </div>
  );
}

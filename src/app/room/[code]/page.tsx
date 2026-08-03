"use client";

import { useState, useEffect, useCallback, useMemo } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { useRealtimeRoom } from "@/hooks/useRealtimeRoom";
import { startGame } from "@/app/actions/room";
import { MAX_PLAYERS } from "@/lib/constants";

/* ─── UI filter labels → lowercase DB values ───
   The buttons show capitalized labels ("Actor", "Bollywood", ...) but the
   rooms/people tables store lowercase strings ('male', 'bollywood', ...).
   "Both" is stored as 'both' and treated by the pick query as "no filter" —
   the gender/industry condition is skipped so every row is returned. */
const GENDER_DB_VALUES: Record<string, string> = {
  Actor: "male",
  Actress: "female",
  Both: "both",
};

const INDUSTRY_DB_VALUES: Record<string, string> = {
  Bollywood: "bollywood",
  Hollywood: "hollywood",
  Both: "both",
};

/* ─── Animated Avatar ─── */
function AnimatedAvatar({
  avatar,
  color,
  size = "md",
  isNew = false,
}: {
  avatar: string;
  color: string;
  size?: "sm" | "md";
  isNew?: boolean;
}) {
  const dims = size === "sm" ? "h-10 w-10 text-lg" : "h-14 w-14 text-2xl";
  const ring = size === "sm" ? "h-12 w-12" : "h-16 w-16";

  return (
    <div className="relative shrink-0">
      {isNew && (
        <div
          className={`absolute inset-0 -m-1 rounded-full bg-gradient-to-br ${color} opacity-75`}
          style={{ animation: "avatar-ping 1s ease-out forwards" }}
        />
      )}
      <div className={`${ring} absolute inset-0 -m-1 rounded-full bg-gradient-to-br ${color} opacity-20 blur-sm`} />
      <div
        className={`relative ${dims} flex items-center justify-center rounded-full bg-gradient-to-br ${color} shadow-lg`}
        style={{
          animation: "avatar-float 3s ease-in-out infinite",
          animationDelay: `${Math.random() * 2}s`,
        }}
      >
        <span className="drop-shadow-sm">{avatar}</span>
      </div>
    </div>
  );
}

/* ─── Player Row ─── */
function PlayerRow({
  player,
  index,
  isNew,
  isYou,
  isOnline = true,
}: {
  player: { name: string; avatar: string; color: string; is_host: boolean; is_ready: boolean };
  index: number;
  isNew?: boolean;
  isYou?: boolean;
  isOnline?: boolean;
}) {
  return (
    <div
      className={`group flex items-center gap-4 rounded-2xl border border-border-subtle bg-bg-elevated/60 px-4 py-3.5 backdrop-blur-sm transition-all duration-300 hover:border-border-default hover:bg-bg-elevated sm:px-5 ${
        isOnline ? "" : "opacity-60 saturate-50"
      }`}
      style={{
        animation: "slide-up 0.4s ease-out both",
        animationDelay: `${index * 100}ms`,
      }}
    >
      <AnimatedAvatar avatar={player.avatar} color={player.color} isNew={isNew} />

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="truncate text-sm font-bold text-text-primary sm:text-[15px]">
            {player.name}
          </span>
          {isYou && (
            <span className="shrink-0 rounded-md bg-primary/20 px-1.5 py-0.5 text-[10px] font-bold text-primary-light">
              YOU
            </span>
          )}
          {player.is_host && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-secondary/20 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-secondary">
              <svg className="h-2.5 w-2.5" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z" />
              </svg>
              Host
            </span>
          )}
        </div>
        <p className="text-xs text-text-muted">
          {!isOnline ? (
            <span className="text-text-muted/50">Offline</span>
          ) : player.is_ready ? (
            <span className="text-neon/80">Ready to play</span>
          ) : (
            "Preparing..."
          )}
        </p>
      </div>

      <div className="flex items-center gap-2">
        <div
          className={`h-2.5 w-2.5 rounded-full transition-colors duration-500 ${
            !isOnline
              ? "bg-red-400/40"
              : player.is_ready
                ? "bg-neon shadow-[0_0_10px_rgba(6,255,165,0.5)]"
                : "bg-text-muted/20"
          }`}
        />
      </div>
    </div>
  );
}

/* ─── Empty Slot ─── */
function EmptySlot({ index }: { index: number }) {
  return (
    <div
      className="flex items-center gap-4 rounded-2xl border border-dashed border-white/[0.04] bg-white/[0.01] px-4 py-3.5 sm:px-5"
      style={{
        animation: "slide-up 0.4s ease-out both",
        animationDelay: `${index * 100}ms`,
      }}
    >
      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-dashed border-white/10 bg-white/[0.02] sm:h-14 sm:w-14">
        <svg className="h-5 w-5 text-text-muted/20" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
        </svg>
      </div>
      <span className="text-sm text-text-muted/30">Waiting for player...</span>
    </div>
  );
}

/* ─── Main Page ─── */
export default function WaitingRoomPage() {
  const params = useParams();
  const router = useRouter();
  const code = (params.code as string)?.toUpperCase() ?? "";

  const {
    room: { room, updateRoom },
    players: { players, playerCount, updatePlayer },
    presence: { exitRoom, onlineUserIds },
    isLoading,
    myPlayerId,
    isHost,
  } = useRealtimeRoom(code);

  const [copied, setCopied] = useState(false);
  const [shared, setShared] = useState(false);
  const [dots, setDots] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSaved, setSettingsSaved] = useState(false);
  const [newPlayerId, setNewPlayerId] = useState<string | null>(null);

  /* Local settings state (editable by host) */
  const [category, setCategory] = useState("Both");
  const [industry, setIndustry] = useState("Both");
  const [initialPoints, setInitialPoints] = useState(100);
  const [numRounds, setNumRounds] = useState(5);
  const [guessTime, setGuessTime] = useState(30);

  // Sync settings from room when it loads
  useEffect(() => {
    if (room) {
      setCategory(room.category === "male" ? "Actor" : room.category === "female" ? "Actress" : "Both");
      setIndustry(room.industry === "bollywood" ? "Bollywood" : room.industry === "hollywood" ? "Hollywood" : "Both");
      setInitialPoints(room.initial_points);
      setNumRounds(room.num_rounds);
      setGuessTime(room.guess_time);
    }
  }, [room]);

  const maxPlayers = MAX_PLAYERS;
  const playerCountDisplay = playerCount;
  const allReady = playerCount >= 2 && players.every((p) => p.is_ready);
  const canStart = playerCount >= 2;

  // Detect new players for animation
  const playerIds = useMemo(() => players.map((p) => p.id), [players]);
  useEffect(() => {
    if (playerIds.length > 0) {
      const last = playerIds[playerIds.length - 1];
      setNewPlayerId(last);
      const timer = setTimeout(() => setNewPlayerId(null), 1200);
      return () => clearTimeout(timer);
    }
  }, [playerIds]);

  /* animated dots */
  useEffect(() => {
    const id = setInterval(() => setDots((d) => (d.length >= 3 ? "" : d + ".")), 600);
    return () => clearInterval(id);
  }, []);

  /* ── handlers ── */
  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [code]);

  const handleShare = useCallback(async () => {
    const shareData = {
      title: "Movie Clash",
      text: `Join my Movie Clash room! Use code: ${code}`,
      url: `${window.location.origin}/join?code=${code}`,
    };
    try {
      if (navigator.share) {
        await navigator.share(shareData);
      } else {
        await navigator.clipboard.writeText(
          `${shareData.text}\n${shareData.url}`
        );
      }
      setShared(true);
      setTimeout(() => setShared(false), 2000);
    } catch {
      /* user cancelled share */
    }
  }, [code]);

  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  /**
   * "Lights, Camera, Action!" — host click. This performs NO router navigation.
   * It only asks the server to pick a random celebrity (filtered by the room's
   * category/industry) and writes the synchronized payload onto the rooms row:
   *
   *   { status: "playing", current_round: 1, current_celebrity: {...} }
   *
   * Every client — host included — is watching that row via useRoom's realtime
   * subscription and navigates to the game screen together.
   */
  const handleStart = useCallback(async () => {
    if (!room || starting) return;
    setStarting(true);
    setStartError(null);
    try {
      // Send the CURRENT UI selection — translated to the lowercase values the
      // pick query expects — so the game initialises with the filters the host
      // has selected right now, even if they weren't saved yet.
      const res = await startGame(room.id, {
        category: GENDER_DB_VALUES[category] ?? "both",
        industry: INDUSTRY_DB_VALUES[industry] ?? "both",
      });
      if (!res.ok) {
        setStartError(res.error ?? "Failed to start the game");
      }
    } catch (err) {
      setStartError(err instanceof Error ? err.message : "Failed to start the game");
    } finally {
      setStarting(false);
    }
  }, [room, starting, category, industry]);

  /* Leave the room cleanly: remove our row (RPC migrates host / purges an
     empty room), drop presence, then head home. */
  const [leaving, setLeaving] = useState(false);
  const handleLeave = useCallback(async () => {
    if (leaving) return;
    setLeaving(true);
    const { error } = await exitRoom();
    if (error) console.warn("Failed to leave the room cleanly:", error.message);
    router.push("/");
  }, [exitRoom, leaving, router]);

  // Current player ("me") for the ready-up toggle. Resolved by the session
  // guard in useRealtimeRoom: primary = auth.uid() → room_players.user_id,
  // fallback = the player id persisted in sessionStorage by the join screen.
  const me = players.find((p) => p.id === myPlayerId) ?? null;

  const [readyToggling, setReadyToggling] = useState(false);

  const handleReadyToggle = useCallback(async () => {
    if (!me || readyToggling) return;
    setReadyToggling(true);
    await updatePlayer(me.id, { is_ready: !me.is_ready });
    setReadyToggling(false);
  }, [me, readyToggling, updatePlayer]);

  const handleSaveSettings = useCallback(async () => {
    if (!room) return;

    // Translate the UI labels ("Actor"/"Actress"/"Both" and
    // "Bollywood"/"Hollywood"/"Both") into the lowercase values the database
    // stores. Missing/undefined state safely falls back to "both".
    await updateRoom({
      category: GENDER_DB_VALUES[category] ?? "both",
      industry: INDUSTRY_DB_VALUES[industry] ?? "both",
      initial_points: initialPoints,
      num_rounds: numRounds,
      guess_time: guessTime,
    });
    setSettingsSaved(true);
    setTimeout(() => setSettingsSaved(false), 2000);
  }, [room, category, industry, initialPoints, numRounds, guessTime, updateRoom]);

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="h-12 w-12 animate-spin rounded-full border-4 border-border-subtle border-t-primary" />
          <p className="text-sm text-text-muted">Loading room...</p>
        </div>
      </div>
    );
  }

  if (!room) {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <div className="flex flex-col items-center gap-4 text-center">
          <div className="inline-flex h-16 w-16 items-center justify-center rounded-2xl bg-danger/15">
            <svg className="h-8 w-8 text-danger" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
            </svg>
          </div>
          <h2 className="text-xl font-black text-text-primary">Room Not Found</h2>
          <p className="text-sm text-text-secondary">
            This room doesn&apos;t exist or has been closed.
          </p>
          <Link
            href="/join"
            className="rounded-xl bg-gradient-to-r from-primary to-accent px-6 py-3 text-sm font-bold text-white shadow-lg shadow-primary/25"
          >
            Join Another Room
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex min-h-screen flex-col items-center overflow-hidden px-4 py-6 sm:justify-center sm:py-10">
      {/* ── Background ── */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="absolute -top-40 -left-40 h-[400px] w-[400px] rounded-full bg-primary/20 blur-[140px] sm:h-[600px] sm:w-[600px]"
          style={{ animation: "blob-move-1 20s ease-in-out infinite" }}
        />
        <div
          className="absolute -bottom-40 -right-40 h-[350px] w-[350px] rounded-full bg-accent/15 blur-[120px] sm:h-[550px] sm:w-[550px]"
          style={{ animation: "blob-move-2 24s ease-in-out infinite" }}
        />
        <div
          className="absolute top-1/2 left-1/2 h-[250px] w-[250px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-neon/8 blur-[100px]"
          style={{ animation: "blob-move-3 18s ease-in-out infinite" }}
        />
      </div>

      {/* ── Content ── */}
      <div className="relative z-10 flex w-full max-w-lg flex-col items-center">
        {/* Leave */}
        <button
          onClick={handleLeave}
          disabled={leaving}
          className="mb-5 self-start rounded-xl px-3 py-2 text-sm text-text-muted transition-all hover:bg-white/5 hover:text-text-primary disabled:opacity-50"
        >
          {leaving ? "Leaving..." : "← Leave Room"}
        </button>

        {/* ── Room Code Card ── */}
        <div className="mb-6 w-full animate-slide-up">
          <div className="group relative overflow-hidden rounded-3xl border border-border-subtle bg-bg-elevated/80 p-6 text-center backdrop-blur-md transition-all duration-500 hover:border-primary/20 hover:shadow-[0_0_60px_rgba(124,58,237,0.08)] sm:p-8">
            <div className="absolute -top-24 left-1/2 h-48 w-48 -translate-x-1/2 rounded-full bg-primary/10 blur-3xl transition-all duration-700 group-hover:w-64 group-hover:bg-primary/15" />

            <p className="relative mb-4 text-xs font-extrabold uppercase tracking-[0.2em] text-text-muted">
              Room Code
            </p>

            <div className="relative mb-5 flex items-center justify-center gap-2.5 sm:gap-3">
              {code.split("").map((digit, i) => (
                <div
                  key={i}
                  className="flex h-[72px] w-[60px] items-center justify-center rounded-2xl border-2 border-primary/40 bg-gradient-to-b from-primary/15 to-primary/5 text-4xl font-black text-text-primary shadow-[0_0_24px_rgba(124,58,237,0.15)] backdrop-blur-sm transition-all duration-300 hover:border-primary/60 hover:shadow-[0_0_32px_rgba(124,58,237,0.25)] sm:h-24 sm:w-[76px] sm:text-5xl"
                  style={{
                    animation: "scale-in 0.3s ease-out both",
                    animationDelay: `${i * 80}ms`,
                  }}
                >
                  {digit}
                </div>
              ))}
            </div>

            <div className="relative flex items-center justify-center gap-2.5">
              <button
                onClick={handleCopy}
                className="inline-flex items-center gap-2 rounded-xl border border-border-subtle bg-white/5 px-4 py-2.5 text-sm font-semibold text-text-secondary transition-all duration-300 hover:border-border-default hover:bg-white/10 hover:text-text-primary"
              >
                {copied ? (
                  <>
                    <svg className="h-4 w-4 text-neon" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                    </svg>
                    Copied!
                  </>
                ) : (
                  <>
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15.666 3.888A2.25 2.25 0 0013.5 2.25h-3c-1.03 0-1.9.693-2.166 1.638m7.332 0c.055.194.084.4.084.612v0a.75.75 0 01-.75.75H9.75a.75.75 0 01-.75-.75v0c0-.212.03-.418.084-.612m7.332 0c.646.049 1.288.11 1.927.184 1.1.128 1.907 1.077 1.907 2.185V19.5a2.25 2.25 0 01-2.25 2.25H6.75A2.25 2.25 0 014.5 19.5V6.257c0-1.108.806-2.057 1.907-2.185a48.208 48.208 0 011.927-.184" />
                    </svg>
                    Copy
                  </>
                )}
              </button>

              <button
                onClick={handleShare}
                className="inline-flex items-center gap-2 rounded-xl border border-border-subtle bg-white/5 px-4 py-2.5 text-sm font-semibold text-text-secondary transition-all duration-300 hover:border-border-default hover:bg-white/10 hover:text-text-primary"
              >
                {shared ? (
                  <>
                    <svg className="h-4 w-4 text-neon" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                    </svg>
                    Shared!
                  </>
                ) : (
                  <>
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M7.217 10.907a2.25 2.25 0 100 2.186m0-2.186c.18.324.283.696.283 1.093s-.103.77-.283 1.093m0-2.186l9.566-5.314m-9.566 7.5l9.566 5.314m0 0a2.25 2.25 0 103.935 2.186 2.25 2.25 0 00-3.935-2.186zm0-12.814a2.25 2.25 0 103.933-2.185 2.25 2.25 0 00-3.933 2.185z" />
                    </svg>
                    Share
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* ── Players ── */}
        <div className="mb-6 w-full animate-slide-up" style={{ animationDelay: "0.1s" }}>
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <h2 className="text-base font-bold text-text-primary">
                Players
              </h2>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-3 py-1 text-xs font-bold text-primary-light">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-neon opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-neon" />
                </span>
                {playerCountDisplay}/{maxPlayers}
              </span>
            </div>
            {allReady && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-neon/10 px-3 py-1 text-xs font-bold text-neon animate-scale-in">
                <svg className="h-3 w-3" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                </svg>
                All Ready
              </span>
            )}
          </div>

          <div className="space-y-2">
            {players.map((player, i) => (
              <PlayerRow
                key={player.id}
                player={player}
                index={i}
                isNew={player.id === newPlayerId}
                isYou={player.id === myPlayerId}
                isOnline={!player.user_id || onlineUserIds.has(player.user_id)}
              />
            ))}
            {Array.from({ length: maxPlayers - playerCountDisplay }).map((_, i) => (
              <EmptySlot key={`empty-${i}`} index={playerCountDisplay + i} />
            ))}
          </div>
        </div>

        {/* ── Room Settings ── */}
        <div className="mb-6 w-full animate-slide-up" style={{ animationDelay: "0.15s" }}>
          <button
            onClick={() => setSettingsOpen(!settingsOpen)}
            className="mb-4 flex w-full items-center justify-between rounded-2xl border border-border-subtle bg-bg-elevated/60 px-5 py-4 backdrop-blur-sm transition-all duration-300 hover:border-border-default hover:bg-bg-elevated"
          >
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/15 text-primary-light">
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9.594 3.94c.09-.542.56-.94 1.11-.94h2.593c.55 0 1.02.398 1.11.94l.213 1.281c.063.374.313.686.645.87.074.04.147.083.22.127.324.196.72.257 1.075.124l1.217-.456a1.125 1.125 0 011.37.49l1.296 2.247a1.125 1.125 0 01-.26 1.431l-1.003.827c-.293.24-.438.613-.431.992a6.759 6.759 0 010 .255c-.007.378.138.75.43.99l1.005.828c.424.35.534.954.26 1.43l-1.298 2.247a1.125 1.125 0 01-1.369.491l-1.217-.456c-.355-.133-.75-.072-1.076.124a6.57 6.57 0 01-.22.128c-.331.183-.581.495-.644.869l-.213 1.28c-.09.543-.56.941-1.11.941h-2.594c-.55 0-1.02-.398-1.11-.94l-.213-1.281c-.062-.374-.312-.686-.644-.87a6.52 6.52 0 01-.22-.127c-.325-.196-.72-.257-1.076-.124l-1.217.456a1.125 1.125 0 01-1.369-.49l-1.297-2.247a1.125 1.125 0 01.26-1.431l1.004-.827c.292-.24.437-.613.43-.992a6.932 6.932 0 010-.255c.007-.378-.138-.75-.43-.99l-1.004-.828a1.125 1.125 0 01-.26-1.43l1.297-2.247a1.125 1.125 0 011.37-.491l1.216.456c.356.133.751.072 1.076-.124.072-.044.146-.087.22-.128.332-.183.582-.495.644-.869l.214-1.281z" />
                  <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                </svg>
              </div>
              <div className="text-left">
                <span className="block text-sm font-bold text-text-primary">Room Settings</span>
                <span className="text-xs text-text-muted">
                  {isHost ? "Customize the game rules" : "Host-controlled settings"}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {!isHost && (
                <svg className="h-4 w-4 text-text-muted/50" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
                </svg>
              )}
              <svg
                className={`h-5 w-5 text-text-muted transition-transform duration-300 ${settingsOpen ? "rotate-180" : ""}`}
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 8.25l-7.5 7.5-7.5-7.5" />
              </svg>
            </div>
          </button>

          <div
            className="overflow-hidden transition-all duration-500 ease-in-out"
            style={{
              maxHeight: settingsOpen ? "800px" : "0px",
              opacity: settingsOpen ? 1 : 0,
            }}
          >
            <div className="rounded-3xl border border-border-subtle bg-bg-elevated/70 p-5 backdrop-blur-md sm:p-6">
              <div className="space-y-5">
                {/* Gender Filter */}
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <svg className="h-4 w-4 text-text-muted" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
                    </svg>
                    <span className="text-sm font-semibold text-text-secondary">Gender Filter</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-bg-deep/60 p-1">
                    {["Actor", "Actress", "Both"].map((opt) => {
                      const active = category === opt;
                      return (
                        <button
                          key={opt}
                          onClick={() => isHost && setCategory(opt)}
                          disabled={!isHost}
                          className={`rounded-lg px-3 py-2.5 text-xs font-bold transition-all duration-200 ${
                            active
                              ? "bg-primary text-white shadow-lg shadow-primary/25"
                              : isHost
                                ? "text-text-muted hover:text-text-secondary hover:bg-white/5"
                                : "text-text-muted/50 cursor-not-allowed"
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Industry */}
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <svg className="h-4 w-4 text-text-muted" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3.375 19.5h17.25m-17.25 0a1.125 1.125 0 01-1.125-1.125M3.375 19.5h7.5c.621 0 1.125-.504 1.125-1.125m-9.75 0V5.625m0 12.75v-1.5c0-.621.504-1.125 1.125-1.125m18.375 2.625V5.625m0 12.75c0 .621-.504 1.125-1.125 1.125m1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125m0 3.75h-7.5A1.125 1.125 0 0112 18.375m9.75-12.75c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125m19.5 0v1.5c0 .621-.504 1.125-1.125 1.125M2.25 5.625v1.5c0 .621.504 1.125 1.125 1.125m0 0h17.25m-17.25 0h7.5c.621 0 1.125.504 1.125 1.125M3.375 8.25c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125m17.25-3.75h-7.5c-.621 0-1.125.504-1.125 1.125m8.625-1.125c.621 0 1.125.504 1.125 1.125v1.5c0 .621-.504 1.125-1.125 1.125m-17.25 0h7.5m-7.5 0c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125M12 10.875v-1.5m0 1.5c0 .621-.504 1.125-1.125 1.125M12 10.875c0 .621.504 1.125 1.125 1.125m-2.25 0c.621 0 1.125.504 1.125 1.125M13.125 12h7.5m-7.5 0c-.621 0-1.125.504-1.125 1.125M20.625 12c.621 0 1.125.504 1.125 1.125v1.5c0 .621-.504 1.125-1.125 1.125m-17.25 0h7.5M12 14.625v-1.5m0 1.5c0 .621-.504 1.125-1.125 1.125M12 14.625c0 .621.504 1.125 1.125 1.125m-2.25 0c.621 0 1.125.504 1.125 1.125m0 0v.375" />
                    </svg>
                    <span className="text-sm font-semibold text-text-secondary">Industry</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-bg-deep/60 p-1">
                    {["Bollywood", "Hollywood", "Both"].map((opt) => {
                      const active = industry === opt;
                      return (
                        <button
                          key={opt}
                          onClick={() => isHost && setIndustry(opt)}
                          disabled={!isHost}
                          className={`rounded-lg px-3 py-2.5 text-xs font-bold transition-all duration-200 ${
                            active
                              ? "bg-primary text-white shadow-lg shadow-primary/25"
                              : isHost
                                ? "text-text-muted hover:text-text-secondary hover:bg-white/5"
                                : "text-text-muted/50 cursor-not-allowed"
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="h-px bg-border-subtle" />

                {/* Starting Points */}
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <svg className="h-4 w-4 text-text-muted" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v12m-3-2.818l.879.659c1.171.879 3.07.879 4.242 0 1.172-.879 1.172-2.303 0-3.182C13.536 12.219 12.768 12 12 12c-.725 0-1.45-.22-2.003-.659-1.106-.879-1.106-2.303 0-3.182s2.9-.879 4.006 0l.415.33M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <span className="text-sm font-semibold text-text-secondary">Starting Points</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => isHost && setInitialPoints(Math.max(10, initialPoints - 10))}
                      disabled={!isHost || initialPoints <= 10}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-elevated text-lg font-bold text-text-secondary transition-all hover:border-border-default hover:bg-bg-surface-hover disabled:opacity-30 disabled:cursor-not-allowed active:scale-90"
                    >
                      −
                    </button>
                    <div className="flex flex-1 items-center justify-center rounded-xl border border-border-subtle bg-bg-elevated px-4 py-2.5">
                      <span className="text-xl font-black text-text-primary tabular-nums">{initialPoints}</span>
                      <span className="ml-1.5 text-xs font-semibold text-text-muted">pts</span>
                    </div>
                    <button
                      onClick={() => isHost && setInitialPoints(Math.min(500, initialPoints + 10))}
                      disabled={!isHost || initialPoints >= 500}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-elevated text-lg font-bold text-text-secondary transition-all hover:border-border-default hover:bg-bg-surface-hover disabled:opacity-30 disabled:cursor-not-allowed active:scale-90"
                    >
                      +
                    </button>
                  </div>
                </div>

                {/* Number of Rounds */}
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <svg className="h-4 w-4 text-text-muted" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 12h16.5m-16.5 3.75h16.5M3.75 19.5h16.5M5.625 4.5h12.75a1.875 1.875 0 010 3.75H5.625a1.875 1.875 0 010-3.75z" />
                    </svg>
                    <span className="text-sm font-semibold text-text-secondary">Number of Rounds</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => isHost && setNumRounds(Math.max(3, numRounds - 1))}
                      disabled={!isHost || numRounds <= 3}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-elevated text-lg font-bold text-text-secondary transition-all hover:border-border-default hover:bg-bg-surface-hover disabled:opacity-30 disabled:cursor-not-allowed active:scale-90"
                    >
                      −
                    </button>
                    <div className="flex flex-1 items-center justify-center rounded-xl border border-border-subtle bg-bg-elevated px-4 py-2.5">
                      <span className="text-xl font-black text-text-primary tabular-nums">{numRounds}</span>
                    </div>
                    <button
                      onClick={() => isHost && setNumRounds(Math.min(20, numRounds + 1))}
                      disabled={!isHost || numRounds >= 20}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-elevated text-lg font-bold text-text-secondary transition-all hover:border-border-default hover:bg-bg-surface-hover disabled:opacity-30 disabled:cursor-not-allowed active:scale-90"
                    >
                      +
                    </button>
                  </div>
                </div>

                {/* Guess Time */}
                <div className="space-y-2.5">
                  <div className="flex items-center gap-2">
                    <svg className="h-4 w-4 text-text-muted" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <span className="text-sm font-semibold text-text-secondary">Guess Time</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      onClick={() => isHost && setGuessTime(Math.max(10, guessTime - 5))}
                      disabled={!isHost || guessTime <= 10}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-elevated text-lg font-bold text-text-secondary transition-all hover:border-border-default hover:bg-bg-surface-hover disabled:opacity-30 disabled:cursor-not-allowed active:scale-90"
                    >
                      −
                    </button>
                    <div className="flex flex-1 items-center justify-center rounded-xl border border-border-subtle bg-bg-elevated px-4 py-2.5">
                      <span className="text-xl font-black text-text-primary tabular-nums">{guessTime}</span>
                      <span className="ml-1.5 text-xs font-semibold text-text-muted">sec</span>
                    </div>
                    <button
                      onClick={() => isHost && setGuessTime(Math.min(120, guessTime + 5))}
                      disabled={!isHost || guessTime >= 120}
                      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-border-subtle bg-bg-elevated text-lg font-bold text-text-secondary transition-all hover:border-border-default hover:bg-bg-surface-hover disabled:opacity-30 disabled:cursor-not-allowed active:scale-90"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>

              {isHost ? (
                <button
                  onClick={handleSaveSettings}
                  className="mt-6 flex w-full items-center justify-center gap-2.5 rounded-xl border border-primary/30 bg-primary/10 px-5 py-3 text-sm font-bold text-primary-light transition-all duration-300 hover:bg-primary/20 hover:border-primary/50 hover:shadow-[0_0_20px_rgba(124,58,237,0.15)] active:scale-[0.98]"
                >
                  {settingsSaved ? (
                    <>
                      <svg className="h-4 w-4 text-neon" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                      </svg>
                      <span className="text-neon">Settings Saved!</span>
                    </>
                  ) : (
                    <>
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                      </svg>
                      Save Settings
                    </>
                  )}
                </button>
              ) : (
                <div className="mt-6 flex items-center justify-center gap-2 rounded-xl bg-white/[0.03] px-5 py-3 text-xs text-text-muted">
                  <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
                  </svg>
                  Only the host can change these settings
                </div>
              )}
            </div>
          </div>
        </div>

        {/* ── Waiting / Status ── */}
        <div className="mb-5 h-8 w-full animate-slide-up" style={{ animationDelay: "0.15s" }}>
          {canStart ? (
            <div className="flex items-center justify-center gap-2 text-sm text-text-muted">
              <div className="h-2 w-2 rounded-full bg-neon shadow-[0_0_6px_rgba(6,255,165,0.4)]" />
              {allReady
                ? "Everyone is ready!"
                : "Waiting for players to ready up..."}
            </div>
          ) : (
            <div className="flex items-center justify-center gap-2.5 text-sm text-text-muted">
              <svg className="h-4 w-4 animate-spin" fill="none" viewBox="0 0 24 24">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
              </svg>
              Waiting for players{dots}
            </div>
          )}
        </div>

        {/* ── Start Game (Host only) ── */}
        {isHost ? (
          <>
            <button
              onClick={handleStart}
              disabled={!canStart || !allReady || starting}
            className="group relative mb-6 w-full overflow-hidden rounded-2xl px-8 py-4.5 text-lg font-bold text-white shadow-xl transition-all duration-300 active:scale-[0.98] disabled:cursor-not-allowed animate-slide-up sm:py-5"
            style={{ animationDelay: "0.2s" }}
          >
            {starting ? (
              <span className="relative z-10 flex items-center justify-center gap-3">
                <div className="h-5 w-5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                Starting Game...
              </span>
            ) : canStart && allReady ? (
              <>
                <span className="relative z-10 flex items-center justify-center gap-3">
                  <svg className="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M5.25 5.653c0-.856.917-1.398 1.667-.986l11.54 6.348a1.125 1.125 0 010 1.971l-11.54 6.347a1.125 1.125 0 01-1.667-.985V5.653z" />
                  </svg>
                  Lights, Camera, Action!
                </span>
                <div className="absolute inset-0 rounded-2xl bg-gradient-to-r from-neon to-emerald-500 shadow-[0_0_40px_rgba(6,255,165,0.3)] transition-shadow duration-300 group-hover:shadow-[0_0_60px_rgba(6,255,165,0.45)]" />
                <div className="absolute inset-0 rounded-2xl bg-gradient-to-r from-emerald-400 to-neon opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
              </>
            ) : (
              <span className="flex items-center justify-center gap-3 text-text-muted">
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
                </svg>
                {playerCount < 2
                  ? `Waiting for ${2 - playerCount} more player${2 - playerCount === 1 ? "" : "s"}`
                  : "Waiting for everyone to ready up..."}
              </span>
            )}
            </button>
            {startError && (
              <div className="mb-6 flex items-center justify-center gap-2 rounded-2xl border border-danger/40 bg-danger/10 px-5 py-3 text-sm font-semibold text-danger animate-scale-in">
                <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
                </svg>
                {startError}
              </div>
            )}
          </>
        ) : me ? (
          <button
            onClick={handleReadyToggle}
            disabled={readyToggling}
            className={`mb-6 flex w-full items-center justify-center gap-3 rounded-2xl px-6 py-4 text-sm font-bold transition-all duration-300 active:scale-[0.98] animate-slide-up ${
              me.is_ready
                ? "border border-neon/40 bg-neon/10 text-neon shadow-[0_0_24px_rgba(6,255,165,0.15)]"
                : "bg-gradient-to-r from-primary to-accent px-8 py-4 text-base text-white shadow-lg shadow-primary/25 hover:shadow-xl hover:shadow-primary/40"
            }`}
            style={{ animationDelay: "0.2s" }}
          >
            {readyToggling ? (
              <>
                <div className="h-5 w-5 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                Please wait...
              </>
            ) : me.is_ready ? (
              <>
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                </svg>
                Ready! Waiting for the host to start
              </>
            ) : (
              <>
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5.25 5.653c0-.856.917-1.398 1.667-.986l11.54 6.348a1.125 1.125 0 010 1.971l-11.54 6.347a1.125 1.125 0 01-1.667-.985V5.653z" />
                </svg>
                Ready Up
              </>
            )}
          </button>
        ) : (
          <div
            className="mb-6 flex w-full items-center justify-center gap-3 rounded-2xl border border-border-subtle bg-bg-elevated/50 px-6 py-4 text-sm font-semibold text-text-secondary backdrop-blur-sm animate-slide-up"
            style={{ animationDelay: "0.2s" }}
          >
            <svg className="h-5 w-5 text-secondary" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
            </svg>
            Only the host can start the game
          </div>
        )}

        {/* ── Rules ── */}
        <div className="w-full rounded-2xl border border-border-subtle bg-bg-elevated/40 p-5 backdrop-blur-sm animate-slide-up" style={{ animationDelay: "0.25s" }}>
          <h3 className="mb-3 flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.15em] text-text-muted">
            <svg className="h-3.5 w-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.042A8.967 8.967 0 006 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 016 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 016-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0018 18a8.967 8.967 0 00-6 2.292m0-14.25v14.25" />
            </svg>
            How to Play
          </h3>
          <ul className="space-y-2.5">
            {[
              { icon: "🎯", text: "A celebrity appears — name a movie they starred in" },
              { icon: "⭐", text: "Unique answer = no penalty" },
              { icon: "💥", text: "Duplicate answer = penalty for both players" },
              { icon: "🏆", text: "Lowest score wins when all rounds are done" },
            ].map((rule, i) => (
              <li key={i} className="flex items-start gap-3 text-xs text-text-secondary">
                <span className="mt-px text-sm">{rule.icon}</span>
                {rule.text}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}

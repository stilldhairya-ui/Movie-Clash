"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ensureAnonAuth } from "@/lib/auth";
import { resolveNickname } from "@/lib/names";
import { AVATAR_COLORS } from "@/lib/constants";
import { sendGAEvent } from "@next/third-parties/google";
import LaserBackground from "@/components/ui/LaserBackground";

type Phase = "idle" | "generating" | "revealed";

type GenderFilter = "both" | "male" | "female";
type IndustryFilter = "both" | "bollywood" | "hollywood";

interface RoomSettings {
  gender: GenderFilter;
  industry: IndustryFilter;
  startingPoints: number;
  numRounds: number;
  guessTime: number;
}

/* ─── Helpers ─── */
function generateRoomCode(): string {
  return Array.from({ length: 4 }, () => Math.floor(Math.random() * 10)).join("");
}

function ScrambleDigit({ delay, final }: { delay: number; final: string }) {
  const [display, setDisplay] = useState("0");

  useEffect(() => {
    const chars = "0123456789";
    let frame = 0;
    const totalFrames = 15 + Math.floor(delay / 40);

    const interval = setInterval(() => {
      frame++;
      if (frame < totalFrames) {
        setDisplay(chars[Math.floor(Math.random() * chars.length)]);
      } else {
        setDisplay(final);
        clearInterval(interval);
      }
    }, 50);

    return () => clearInterval(interval);
  }, [delay, final]);

  return <span>{display}</span>;
}

/* ─── Toggle Selector ─── */
function ToggleGroup({
  label,
  options,
  value,
  onChange,
  icon,
}: {
  label: string;
  options: { label: string; value: string }[];
  value: string;
  onChange: (v: string) => void;
  icon: React.ReactNode;
}) {
  return (
    <div className="space-y-2.5">
      <div className="film-field-label">
        <span>{icon}</span>
        <span>{label}</span>
      </div>
      <div className="film-segment">
        {options.map((opt) => {
          const active = value === opt.value;
          return (
            <button
              key={opt.value}
              onClick={() => onChange(opt.value)}
              className={`film-segment-btn ${active ? "is-active" : ""}`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ─── Number Selector ─── */
function NumberSelector({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  suffix,
  icon,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  icon: React.ReactNode;
}) {
  const decrease = () => onChange(Math.max(min, value - step));
  const increase = () => onChange(Math.min(max, value + step));

  return (
    <div className="space-y-2.5">
      <div className="film-field-label">
        <span>{icon}</span>
        <span>{label}</span>
      </div>
      <div className="flex items-center gap-3">
        <button
          onClick={decrease}
          disabled={value <= min}
          className="film-stepper-btn"
          aria-label={`Decrease ${label}`}
        >
          −
        </button>
        <div className="film-stepper-value">
          <b>{value}</b>
          {suffix && <span>{suffix}</span>}
        </div>
        <button
          onClick={increase}
          disabled={value >= max}
          className="film-stepper-btn"
          aria-label={`Increase ${label}`}
        >
          +
        </button>
      </div>
    </div>
  );
}

/* ─── Main Page ─── */
export default function CreateRoomPage() {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("idle");
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [countdown, setCountdown] = useState(5);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [nickname, setNickname] = useState("");

  const [settings, setSettings] = useState<RoomSettings>({
    gender: "both",
    industry: "both",
    startingPoints: 100,
    numRounds: 5,
    guessTime: 30,
  });

  const updateSetting = useCallback(<K extends keyof RoomSettings>(
    key: K,
    value: RoomSettings[K]
  ) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  }, []);

  const handleCreate = useCallback(async () => {
    setCreating(true);
    setError("");

    try {
      const supabase = createClient();
      const roomCode = generateRoomCode();

      // Authenticate (anonymous) so RLS-accepted rows carry user_id = auth.uid()
      const userId = await ensureAnonAuth();
      if (!userId) {
        throw new Error("Could not authenticate. Enable anonymous sign-ins in Supabase Auth.");
      }

      // Insert room
      const { data: room, error: roomError } = await supabase
        .from("rooms")
        .insert({
          code: roomCode,
          category: settings.gender,
          industry: settings.industry,
          initial_points: settings.startingPoints,
          num_rounds: settings.numRounds,
          guess_time: settings.guessTime,
          game_mode: "classic",
          status: "waiting",
        })
        .select()
        .single();

      if (roomError || !room) {
        throw new Error(roomError?.message ?? "Failed to create room");
      }

      // Insert host as first player (always ready, starts with full points)
      const hostName = resolveNickname(nickname);
      const { data: hostPlayer, error: playerError } = await supabase
        .from("room_players")
        .insert({
          room_id: room.id,
          name: hostName,
          avatar: "🎬",
          color: AVATAR_COLORS[0],
          is_host: true,
          is_ready: true,
          score: settings.startingPoints,
          sort_order: 0,
          user_id: userId,
        })
        .select("id")
        .single();

      if (playerError || !hostPlayer) {
        throw new Error(playerError?.message ?? "Failed to create host player");
      }

      sessionStorage.setItem(`player_${roomCode}`, hostPlayer.id);

      try {
        sendGAEvent({
          event: "room_created",
          value: { industry: settings.industry.toLowerCase() },
        });
      } catch {
        // analytics blocked — do not disrupt game flow
      }

      setCode(roomCode);
      setPhase("generating");

      setTimeout(() => {
        setPhase("revealed");
      }, 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setCreating(false);
    }
  }, [settings, nickname]);

  const handleCopy = useCallback(() => {
    navigator.clipboard.writeText(code).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, [code]);

  const handleGoToRoom = useCallback(() => {
    router.push(`/room/${code}`);
  }, [router, code]);

  // Countdown after reveal
  useEffect(() => {
    if (phase !== "revealed") return;
    if (countdown <= 0) {
      handleGoToRoom();
      return;
    }
    const timer = setTimeout(() => setCountdown((c) => c - 1), 1000);
    return () => clearTimeout(timer);
  }, [phase, countdown, handleGoToRoom]);

  return (
    <div className="cinema-landing-stage">
      {/* Edge spotlights + laser streaks — same atmosphere as the landing */}
      <div className="spotlight-left" aria-hidden="true" />
      <div className="spotlight-right" aria-hidden="true" />
      <LaserBackground />

      {/* Content */}
      <div className="relative z-10 flex w-full max-w-md flex-col items-center">
        {/* Back Link */}
        <Link
          href="/"
          className="film-back-link mb-10 self-start"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
          Back
        </Link>

        {/* ── IDLE PHASE ── */}
        {phase === "idle" && (
          <div className="flex w-full flex-col items-center text-center animate-slide-up">
            {/* Icon */}
            <div className="film-icon-plate mb-6 h-20 w-20">
              <svg className="h-10 w-10" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M16.5 10.5V6.75a4.5 4.5 0 10-9 0v3.75m-.75 11.25h10.5a2.25 2.25 0 002.25-2.25v-6.75a2.25 2.25 0 00-2.25-2.25H6.75a2.25 2.25 0 00-2.25 2.25v6.75a2.25 2.25 0 002.25 2.25z" />
              </svg>
            </div>

            <h1 className="film-heading">Create a Room</h1>
            <p className="film-subtitle mb-8">
              Set up your game rules and generate a code to share with friends.
            </p>

            {/* Settings Form */}
            <div className="film-card mb-8 p-5 sm:p-6">
              <div className="space-y-5">
                {/* Nickname */}
                <div className="space-y-2.5">
                  <div className="film-field-label">
                    <span>
                      <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                        <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
                      </svg>
                    </span>
                    <span>Your Nickname</span>
                  </div>
                  <input
                    type="text"
                    value={nickname}
                    onChange={(e) => setNickname(e.target.value)}
                    placeholder="e.g. PopcornPirate"
                    maxLength={20}
                    className="film-input"
                  />
                  <p className="film-hint">
                    Leave blank for a random movie-themed name
                  </p>
                </div>

                <ToggleGroup
                  label="Gender Filter"
                  options={[
                    { label: "Both", value: "both" },
                    { label: "Male", value: "male" },
                    { label: "Female", value: "female" },
                  ]}
                  value={settings.gender}
                  onChange={(v) => updateSetting("gender", v as GenderFilter)}
                  icon={
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
                    </svg>
                  }
                />

                <ToggleGroup
                  label="Industry"
                  options={[
                    { label: "Both", value: "both" },
                    { label: "Bollywood", value: "bollywood" },
                    { label: "Hollywood", value: "hollywood" },
                  ]}
                  value={settings.industry}
                  onChange={(v) => updateSetting("industry", v as IndustryFilter)}
                  icon={
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3.375 19.5h17.25m-17.25 0a1.125 1.125 0 01-1.125-1.125M3.375 19.5h7.5c.621 0 1.125-.504 1.125-1.125m-9.75 0V5.625m0 12.75v-1.5c0-.621.504-1.125 1.125-1.125m18.375 2.625V5.625m0 12.75c0 .621-.504 1.125-1.125 1.125m1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125m0 3.75h-7.5A1.125 1.125 0 0112 18.375m9.75-12.75c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125m19.5 0v1.5c0 .621-.504 1.125-1.125 1.125M2.25 5.625v1.5c0 .621.504 1.125 1.125 1.125m0 0h17.25m-17.25 0h7.5c.621 0 1.125.504 1.125 1.125M3.375 8.25c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125m17.25-3.75h-7.5c-.621 0-1.125.504-1.125 1.125m8.625-1.125c.621 0 1.125.504 1.125 1.125v1.5c0 .621-.504 1.125-1.125 1.125m-17.25 0h7.5m-7.5 0c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125M12 10.875v-1.5m0 1.5c0 .621-.504 1.125-1.125 1.125M12 10.875c0 .621.504 1.125 1.125 1.125m-2.25 0c.621 0 1.125.504 1.125 1.125M13.125 12h7.5m-7.5 0c-.621 0-1.125.504-1.125 1.125M20.625 12c.621 0 1.125.504 1.125 1.125v1.5c0 .621-.504 1.125-1.125 1.125m-17.25 0h7.5M12 14.625v-1.5m0 1.5c0 .621-.504 1.125-1.125 1.125M12 14.625c0 .621.504 1.125 1.125 1.125m-2.25 0c.621 0 1.125.504 1.125 1.125m0 0v.375" />
                    </svg>
                  }
                />

                <div className="film-divider" />

                <NumberSelector
                  label="Starting Points"
                  value={settings.startingPoints}
                  onChange={(v) => updateSetting("startingPoints", v)}
                  min={10}
                  max={500}
                  step={10}
                  suffix="pts"
                  icon={
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v12m-3-2.818l.879.659c1.171.879 3.07.879 4.242 0 1.172-.879 1.172-2.303 0-3.182C13.536 12.219 12.768 12 12 12c-.725 0-1.45-.22-2.003-.659-1.106-.879-1.106-2.303 0-3.182s2.9-.879 4.006 0l.415.33M21 12a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  }
                />

                <NumberSelector
                  label="Number of Rounds"
                  value={settings.numRounds}
                  onChange={(v) => updateSetting("numRounds", v)}
                  min={3}
                  max={20}
                  step={1}
                  icon={
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 12h16.5m-16.5 3.75h16.5M3.75 19.5h16.5M5.625 4.5h12.75a1.875 1.875 0 010 3.75H5.625a1.875 1.875 0 010-3.75z" />
                    </svg>
                  }
                />

                <NumberSelector
                  label="Guess Time"
                  value={settings.guessTime}
                  onChange={(v) => updateSetting("guessTime", v)}
                  min={10}
                  max={120}
                  step={5}
                  suffix="sec"
                  icon={
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="M12 6v6h4.5m4.5 0a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                  }
                />
              </div>
            </div>

            {error && (
              <p className="film-error mb-5">
                <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
                </svg>
                {error}
              </p>
            )}

            <button
              onClick={handleCreate}
              disabled={creating}
              className="film-cta film-cta-primary film-cta-block px-8 py-5"
            >
              {creating ? (
                <>
                  <svg className="h-5 w-5 animate-spin" fill="none" viewBox="0 0 24 24">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                  </svg>
                  Creating Room...
                </>
              ) : (
                <>
                  <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
                  </svg>
                  Create Room
                </>
              )}
            </button>
          </div>
        )}

        {/* ── GENERATING PHASE ── */}
        {phase === "generating" && (
          <div className="flex flex-col items-center text-center animate-fade-in">
            {/* Spinner */}
            <div className="relative mb-8">
              <div className="h-20 w-20 rounded-full border-2 border-white/10" />
              <div className="absolute inset-0 h-20 w-20 animate-spin rounded-full border-2 border-transparent border-t-white" />
              <div
                className="absolute inset-2 h-16 w-16 animate-spin rounded-full border-2 border-transparent border-t-white/50"
                style={{ animationDirection: "reverse", animationDuration: "1.5s" }}
              />
            </div>

            <h2 className="film-heading">Generating Code</h2>
            <p className="film-subtitle">Creating your unique room...</p>

            {/* Scramble preview */}
            <div className="mt-8 flex items-center gap-3">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="film-code-tile h-14 w-11 text-2xl sm:h-16 sm:w-14 sm:text-3xl">
                  <ScrambleDigit delay={i * 120} final={code[i] ?? "0"} />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* ── REVEALED PHASE ── */}
        {phase === "revealed" && (
          <div className="flex flex-col items-center text-center animate-scale-in">
            {/* Checkmark */}
            <div className="film-icon-plate mb-6 h-16 w-16">
              <svg className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
              </svg>
            </div>

            <h2 className="film-heading">Room Created!</h2>
            <p className="film-subtitle mb-8">Share this code with your friends</p>

            {/* Code Display */}
            <div className="mb-3 flex items-center gap-3 sm:gap-4">
              {code.split("").map((digit, i) => (
                <div
                  key={i}
                  className="film-code-tile h-18 w-14 text-4xl sm:h-22 sm:w-18 sm:text-5xl"
                  style={{ animationDelay: `${i * 80}ms` }}
                >
                  {digit}
                </div>
              ))}
            </div>

            {/* Copy Button */}
            <button
              onClick={handleCopy}
              className="film-cta film-cta-wireframe mb-8 px-6 py-3"
            >
              {copied ? (
                <>
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
                  </svg>
                  Copied!
                </>
              ) : (
                <>
                  <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15.666 3.888A2.25 2.25 0 0013.5 2.25h-3c-1.03 0-1.9.693-2.166 1.638m7.332 0c.055.194.084.4.084.612v0a.75.75 0 01-.75.75H9.75a.75.75 0 01-.75-.75v0c0-.212.03-.418.084-.612m7.332 0c.646.049 1.288.11 1.927.184 1.1.128 1.907 1.077 1.907 2.185V19.5a2.25 2.25 0 01-2.25 2.25H6.75A2.25 2.25 0 014.5 19.5V6.257c0-1.108.806-2.057 1.907-2.185a48.208 48.208 0 011.927-.184" />
                  </svg>
                  Copy Code
                </>
              )}
            </button>

            {/* Join Room Button */}
            <button
              onClick={handleGoToRoom}
              className="film-cta film-cta-primary film-cta-block mb-6 px-8 py-5"
            >
              Enter Waiting Room
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M13 7l5 5m0 0l-5 5m5-5H6" />
              </svg>
            </button>

            {/* Auto-redirect countdown */}
            <p className="film-hint text-center">
              Auto-joining in <span className="font-bold text-white">{countdown}</span>s
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

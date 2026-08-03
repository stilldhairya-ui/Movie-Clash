"use client";

import { useState, useCallback, useEffect, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ensureAnonAuth } from "@/lib/auth";
import { joinRoom } from "@/app/actions/room";

const DIGIT_COUNT = 4;

function DigitSlot({
  digit,
  isActive,
  isError,
  isFilled,
}: {
  digit: string;
  isActive: boolean;
  isError: boolean;
  isFilled: boolean;
}) {
  return (
    <div
      className={`relative flex h-16 w-12 items-center justify-center rounded-xl border-2 text-3xl font-black transition-all duration-300 sm:h-20 sm:w-16 sm:text-4xl ${
        isError
          ? "border-danger bg-danger/10 text-danger animate-[shake_0.4s_ease-in-out]"
          : isFilled
            ? "border-primary bg-bg-elevated text-text-primary shadow-[0_0_20px_rgba(124,58,237,0.25)]"
            : isActive
              ? "border-primary/50 bg-bg-elevated text-text-primary"
              : "border-border-subtle bg-bg-elevated text-text-muted"
      }`}
    >
      {digit}
      {isActive && !isFilled && (
        <span className="absolute inset-x-3 bottom-3 h-0.5 animate-pulse rounded-full bg-primary" />
      )}
    </div>
  );
}

function KeypadButton({
  label,
  onClick,
  variant,
  disabled,
}: {
  label: React.ReactNode;
  onClick: () => void;
  variant?: "number" | "action";
  disabled?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={`flex h-14 items-center justify-center rounded-2xl text-lg font-bold transition-all duration-200 active:scale-90 disabled:opacity-30 disabled:active:scale-100 sm:h-16 ${
        variant === "action"
          ? "bg-white/5 text-text-secondary hover:bg-white/10 hover:text-text-primary"
          : "bg-bg-elevated text-text-primary border border-border-subtle hover:bg-bg-surface-hover hover:border-border-default hover:shadow-lg"
      }`}
    >
      {label}
    </button>
  );
}

function JoinRoomContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialCode = searchParams.get("code") ?? "";

  const [roomCode, setRoomCode] = useState(initialCode.slice(0, DIGIT_COUNT));
  const [nickname, setNickname] = useState("");
  const [error, setError] = useState("");
  const [isJoining, setIsJoining] = useState(false);
  const [shakeError, setShakeError] = useState(false);

  const maxDigits = DIGIT_COUNT;
  const isFull = roomCode.length === maxDigits;

  // Clear stale errors as soon as the player corrects the code
  useEffect(() => {
    setError("");
  }, [roomCode]);

  const handleKeyPress = useCallback((num: string) => {
    setRoomCode((prev) => (prev.length < DIGIT_COUNT ? prev + num : prev));
  }, []);

  const handleBackspace = useCallback(() => {
    setRoomCode((prev) => prev.slice(0, -1));
  }, []);

  const handleClearAll = useCallback(() => {
    setRoomCode("");
    setError("");
    setShakeError(false);
  }, []);

  const handleJoinRoomSubmit = useCallback(async () => {
    if (isJoining) return;

    // Ensure the room code string exists and is exactly 4 digits before
    // touching the database server.
    if (!roomCode || !/^\d{4}$/.test(roomCode)) {
      console.error("Validation failed: Code must be 4 digits.");
      setError("Enter all 4 digits");
      setShakeError(true);
      setTimeout(() => setShakeError(false), 400);
      return;
    }

    setIsJoining(true);
    setError("");

    try {
      // 1. Authenticate user anonymously. Failures (missing dashboard config,
      //    anonymous sign-ins disabled, network blips) are contained here so
      //    they never bubble into the global error boundary.
      let userId: string | null = null;
      try {
        userId = await ensureAnonAuth({
          options: { data: { nickname: nickname.trim() } },
        });
      } catch {
        userId = null;
      }
      if (!userId) {
        console.error("Authentication setup error: check dashboard configs.");
        alert("Authentication setup error, check dashboard configs.");
        return;
      }

      // 2. Join (or recover) the room on the server. The action resolves the
      //    room by code and — if this authenticated user already has a slot in
      //    it, e.g. a re-entering host whose sessionStorage was cleared — the
      //    existing row is returned instead of inserting a duplicate. A
      //    recovered host keeps `is_host`, so start privileges are preserved.
      const res = await joinRoom(roomCode, { nickname });
      if (!res.ok || !res.player) {
        throw new Error(res.error ?? "Failed to join room");
      }
      const player = res.player;

      // 3. Persist the authenticated profile metadata + validated room code so
      //    the lobby screen can read them without null pointer issues.
      try {
        sessionStorage.setItem(`player_${roomCode}`, player.id);
        sessionStorage.setItem(
          `profile_${roomCode}`,
          JSON.stringify({
            name: player.name,
            avatar: player.avatar,
            color: player.color,
            playerId: player.id,
          })
        );
      } catch {
        // sessionStorage can be unavailable (private mode / storage quota).
        // Not fatal: the lobby falls back to its own player fetch.
      }

      // Navigate cleanly to the waiting lobby route/view.
      router.push(`/room/${roomCode}`);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Something went wrong";
      console.error("Failed to join waiting room securely:", message);
      // Alert the user instead of breaking the entire app layout component.
      alert(`Could not join lobby: ${message}`);
      setError(message);
      setShakeError(true);
      setTimeout(() => setShakeError(false), 400);
    } finally {
      setIsJoining(false);
    }
  }, [isJoining, roomCode, nickname, router]);

  // Physical keyboard support
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (isJoining) return;
      if (e.key >= "0" && e.key <= "9") {
        handleKeyPress(e.key);
      } else if (e.key === "Backspace") {
        handleBackspace();
      } else if (e.key === "Enter") {
        handleJoinRoomSubmit();
      } else if (e.key === "Escape") {
        handleClearAll();
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [handleKeyPress, handleBackspace, handleJoinRoomSubmit, handleClearAll, isJoining]);

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-12">
      {/* Background Blobs */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="absolute -top-32 -left-32 h-[350px] w-[350px] rounded-full bg-primary/20 blur-[120px] sm:h-[500px] sm:w-[500px]"
          style={{ animation: "blob-move-1 20s ease-in-out infinite" }}
        />
        <div
          className="absolute -bottom-32 -right-32 h-[300px] w-[300px] rounded-full bg-accent/15 blur-[100px] sm:h-[450px] sm:w-[450px]"
          style={{ animation: "blob-move-2 24s ease-in-out infinite" }}
        />
      </div>

      {/* Content */}
      <div className="relative z-10 flex w-full max-w-sm flex-col items-center">
        {/* Back Link */}
        <Link
          href="/"
          className="mb-8 inline-flex items-center gap-2 self-start rounded-xl px-3 py-2 text-sm text-text-secondary transition-all hover:bg-white/5 hover:text-text-primary"
        >
          <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M15 19l-7-7 7-7" />
          </svg>
          Back
        </Link>

        {/* Header */}
        <div className="mb-10 text-center animate-slide-up">
          <div className="mb-5 inline-flex h-16 w-16 items-center justify-center rounded-2xl bg-primary/15 text-primary-light">
            <svg className="h-8 w-8" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 5.25a3 3 0 013 3m3 0a6 6 0 01-7.029 5.912c-.563-.097-1.159.026-1.563.43L10.5 17.25H8.25v2.25H6v2.25H2.25v-2.818c0-.597.237-1.17.659-1.591l6.499-6.499c.404-.404.527-1 .43-1.563A6 6 0 1121.75 8.25z" />
            </svg>
          </div>
          <h1 className="mb-2 text-3xl font-black tracking-tight sm:text-4xl">
            Join a Room
          </h1>
          <p className="text-text-secondary">
            Enter the 4-digit room code to join
          </p>
        </div>

        {/* Nickname */}
        <div className="mb-5 w-full animate-slide-up" style={{ animationDelay: "0.05s" }}>
          <div className="mb-2 flex items-center gap-2">
            <svg className="h-4 w-4 text-text-muted" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 6a3.75 3.75 0 11-7.5 0 3.75 3.75 0 017.5 0zM4.501 20.118a7.5 7.5 0 0114.998 0A17.933 17.933 0 0112 21.75c-2.676 0-5.216-.584-7.499-1.632z" />
            </svg>
            <span className="text-sm font-semibold text-text-secondary">Your Nickname</span>
          </div>
          <input
            type="text"
            value={nickname}
            onChange={(e) => setNickname(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && handleJoinRoomSubmit()}
            placeholder="e.g. PopcornPirate (optional)"
            maxLength={20}
            className="w-full rounded-xl border-2 border-border-subtle bg-bg-elevated px-4 py-3 text-sm font-semibold text-text-primary placeholder:text-text-muted/50 focus:border-primary focus:outline-none"
          />
          <p className="mt-1.5 text-left text-[11px] text-text-muted">
            Leave blank for a random movie-themed name
          </p>
        </div>

        {/* Validation Message (reserved space, sits above the boxes) */}
        <div className="mb-2 h-6 w-full">
          {error && (
            <p className="flex items-center justify-center gap-2 text-sm font-semibold text-danger animate-slide-down">
              <svg className="h-4 w-4 shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
              </svg>
              {error}
            </p>
          )}
        </div>

        {/* Room Code Boxes (between the nickname caption and the keypad) */}
        <div
          className={`mb-6 flex items-center gap-3 sm:gap-4 animate-slide-up ${
            shakeError ? "animate-[shake_0.4s_ease-in-out]" : ""
          }`}
          style={{ animationDelay: "0.1s" }}
        >
          {[...Array(maxDigits)].map((_, index) => (
            <DigitSlot
              key={index}
              digit={roomCode[index] ?? ""}
              isActive={index === roomCode.length}
              isError={!!error && shakeError}
              isFilled={index < roomCode.length}
            />
          ))}
        </div>

        {/* Keypad */}
        <div className="mb-8 grid w-full max-w-[280px] grid-cols-3 gap-2.5 sm:gap-3 animate-slide-up" style={{ animationDelay: "0.15s" }}>
          {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((num) => (
            <KeypadButton
              key={num}
              label={String(num)}
              onClick={() => handleKeyPress(String(num))}
              disabled={isFull || isJoining}
            />
          ))}
          <KeypadButton
            label=""
            onClick={() => {}}
            variant="action"
            disabled
          />
          <KeypadButton
            label="0"
            onClick={() => handleKeyPress("0")}
            disabled={isFull || isJoining}
          />
          <KeypadButton
            label={
              <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
              </svg>
            }
            onClick={handleBackspace}
            variant="action"
            disabled={roomCode.length === 0 || isJoining}
          />
        </div>

        {/* Join Button */}
        <button
          onClick={handleJoinRoomSubmit}
          disabled={!isFull || isJoining}
          className="group relative w-full overflow-hidden rounded-2xl bg-gradient-to-r from-primary to-accent px-8 py-4 text-lg font-bold text-white shadow-xl shadow-primary/25 transition-all duration-300 hover:scale-[1.02] hover:shadow-2xl hover:shadow-primary/40 active:scale-[0.98] disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:scale-100 disabled:hover:shadow-xl disabled:active:scale-100 animate-slide-up"
          style={{ animationDelay: "0.2s" }}
        >
          <span className="relative z-10 flex items-center justify-center gap-3">
            {isJoining ? (
              <>
                <svg className="h-5 w-5 animate-spin" fill="none" viewBox="0 0 24 24">
                  <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                  <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
                </svg>
                Joining...
              </>
            ) : (
              <>
                Join Room
                <svg className="h-5 w-5 transition-transform duration-300 group-hover:translate-x-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M13 7l5 5m0 0l-5 5m5-5H6" />
                </svg>
              </>
            )}
          </span>
          <div className="absolute inset-0 bg-gradient-to-r from-accent to-primary opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
        </button>

        {/* Tip */}
        <p className="mt-6 text-center text-xs text-text-muted animate-fade-in" style={{ animationDelay: "0.25s" }}>
          Ask your friend for the room code, then type it using your keyboard or the keypad above.
        </p>
      </div>
    </div>
  );
}

export default function JoinRoomPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center">
          <div className="h-12 w-12 animate-spin rounded-full border-4 border-border-subtle border-t-primary" />
        </div>
      }
    >
      <JoinRoomContent />
    </Suspense>
  );
}

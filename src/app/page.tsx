"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import CinematicSplash from "@/components/ui/CinematicSplash";

type IconName =
  | "reel"
  | "ticket"
  | "clapper"
  | "popcorn"
  | "megaphone"
  | "glasses"
  | "camera"
  | "filmstrip"
  | "projector"
  | "star"
  | "chair";

type Depth = "far" | "mid" | "near";

type AmbientItem = {
  icon: IconName;
  top?: string;
  left?: string;
  right?: string;
  bottom?: string;
  size: string;
  floatDur: string;
  floatDelay: string;
  glowDur: string;
  glowDelay: string;
  opacity: number;
  color: string;
  depth: Depth;
};

const ambientIcons: AmbientItem[] = [
  { icon: "reel", top: "12%", left: "6%", size: "h-10 w-10 sm:h-14 sm:w-14", floatDur: "18s", floatDelay: "0s", glowDur: "11s", glowDelay: "-2s", opacity: 0.3, color: "#a78bfa", depth: "far" },
  { icon: "popcorn", top: "28%", right: "8%", size: "h-9 w-9 sm:h-12 sm:w-12", floatDur: "13s", floatDelay: "-4s", glowDur: "9s", glowDelay: "-5s", opacity: 0.55, color: "#f0abfc", depth: "near" },
  { icon: "glasses", top: "64%", left: "9%", size: "h-10 w-10 sm:h-12 sm:w-12", floatDur: "21s", floatDelay: "-8s", glowDur: "13s", glowDelay: "-8s", opacity: 0.28, color: "#67e8f9", depth: "far" },
  { icon: "clapper", top: "15%", right: "24%", size: "h-9 w-9 sm:h-12 sm:w-12", floatDur: "15s", floatDelay: "-2s", glowDur: "10s", glowDelay: "-1s", opacity: 0.42, color: "#c084fc", depth: "mid" },
  { icon: "ticket", top: "50%", left: "3%", size: "h-8 w-8 sm:h-11 sm:w-11", floatDur: "24s", floatDelay: "-12s", glowDur: "14s", glowDelay: "-10s", opacity: 0.25, color: "#f472b6", depth: "far" },
  { icon: "megaphone", top: "46%", right: "4%", size: "h-8 w-8 sm:h-11 sm:w-11", floatDur: "19s", floatDelay: "-6s", glowDur: "9.5s", glowDelay: "-6s", opacity: 0.5, color: "#fb923c", depth: "near" },
  { icon: "filmstrip", bottom: "16%", right: "15%", size: "h-9 w-9 sm:h-12 sm:w-12", floatDur: "17s", floatDelay: "-10s", glowDur: "12s", glowDelay: "-9s", opacity: 0.4, color: "#818cf8", depth: "mid" },
  { icon: "camera", bottom: "24%", left: "14%", size: "h-8 w-8 sm:h-11 sm:w-11", floatDur: "22s", floatDelay: "-14s", glowDur: "15s", glowDelay: "-12s", opacity: 0.24, color: "#7dd3fc", depth: "far" },
  { icon: "star", top: "22%", left: "28%", size: "h-6 w-6 sm:h-9 sm:w-9", floatDur: "12s", floatDelay: "-3s", glowDur: "8s", glowDelay: "-2s", opacity: 0.6, color: "#fde047", depth: "near" },
  { icon: "projector", bottom: "34%", right: "26%", size: "h-8 w-8 sm:h-11 sm:w-11", floatDur: "20s", floatDelay: "-16s", glowDur: "11s", glowDelay: "-7s", opacity: 0.4, color: "#e879f9", depth: "mid" },
  { icon: "reel", bottom: "12%", left: "26%", size: "h-8 w-8 sm:h-11 sm:w-11", floatDur: "16s", floatDelay: "-7s", glowDur: "10s", glowDelay: "-11s", opacity: 0.38, color: "#c4b5fd", depth: "mid" },
  { icon: "ticket", top: "56%", right: "30%", size: "h-7 w-7 sm:h-10 sm:w-10", floatDur: "14s", floatDelay: "-9s", glowDur: "9s", glowDelay: "-3s", opacity: 0.5, color: "#f9a8d4", depth: "near" },
  { icon: "star", top: "18%", right: "12%", size: "h-6 w-6 sm:h-8 sm:w-8", floatDur: "23s", floatDelay: "-5s", glowDur: "16s", glowDelay: "-14s", opacity: 0.3, color: "#fbbf24", depth: "far" },
  { icon: "popcorn", bottom: "30%", left: "4%", size: "h-8 w-8 sm:h-11 sm:w-11", floatDur: "18s", floatDelay: "-11s", glowDur: "10.5s", glowDelay: "-4s", opacity: 0.42, color: "#f5d0fe", depth: "mid" },
  { icon: "glasses", bottom: "20%", right: "30%", size: "h-8 w-8 sm:h-11 sm:w-11", floatDur: "21s", floatDelay: "-13s", glowDur: "13s", glowDelay: "-13s", opacity: 0.48, color: "#93c5fd", depth: "near" },
  { icon: "clapper", top: "38%", left: "22%", size: "h-7 w-7 sm:h-10 sm:w-10", floatDur: "25s", floatDelay: "-1s", glowDur: "17s", glowDelay: "-16s", opacity: 0.26, color: "#d8b4fe", depth: "far" },
  { icon: "chair", top: "8%", right: "36%", size: "h-9 w-9 sm:h-12 sm:w-12", floatDur: "19s", floatDelay: "-15s", glowDur: "12s", glowDelay: "-5s", opacity: 0.45, color: "#a78bfa", depth: "mid" },
  { icon: "megaphone", top: "34%", left: "36%", size: "h-7 w-7 sm:h-10 sm:w-10", floatDur: "14s", floatDelay: "-6s", glowDur: "9s", glowDelay: "-12s", opacity: 0.32, color: "#f0abfc", depth: "far" },
  { icon: "ticket", bottom: "42%", left: "30%", size: "h-8 w-8 sm:h-11 sm:w-11", floatDur: "22s", floatDelay: "-18s", glowDur: "13s", glowDelay: "-8s", opacity: 0.38, color: "#f472b6", depth: "mid" },
  { icon: "chair", bottom: "8%", left: "40%", size: "h-8 w-8 sm:h-11 sm:w-11", floatDur: "17s", floatDelay: "-12s", glowDur: "11s", glowDelay: "-15s", opacity: 0.3, color: "#c084fc", depth: "far" },
  { icon: "megaphone", bottom: "26%", right: "12%", size: "h-8 w-8 sm:h-11 sm:w-11", floatDur: "20s", floatDelay: "-8s", glowDur: "10s", glowDelay: "-1s", opacity: 0.52, color: "#fb923c", depth: "near" },
  { icon: "chair", top: "72%", left: "26%", size: "h-8 w-8 sm:h-11 sm:w-11", floatDur: "23s", floatDelay: "-16s", glowDur: "14s", glowDelay: "-6s", opacity: 0.4, color: "#e879f9", depth: "mid" },
];

const ruleCards = [
  {
    title: "THE CHALLENGE",
    body: "Think of a unique movie starring the shown celebrity.",
    accent: "text-red-500",
    delayClass: "[animation-delay:200ms]",
  },
  {
    title: "THE TWIST",
    body: "If anyone else types the same movie, everyone who entered that movie loses points.",
    accent: "text-amber-500",
    delayClass: "[animation-delay:400ms]",
  },
  {
    title: "THE GOAL",
    body: "Protect your score. Think differently. Reach the final round with the most points.",
    accent: "text-purple-400",
    delayClass: "[animation-delay:600ms]",
  },
];

function CinemaIcon({ name, className }: { name: IconName; className?: string }) {
  switch (name) {
    case "reel":
      return (
        <svg viewBox="0 0 48 48" fill="currentColor" className={className} aria-hidden="true">
          <circle cx="24" cy="24" r="19" fill="none" stroke="currentColor" strokeWidth="3" />
          <circle cx="24" cy="24" r="6" />
          {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
            <g key={deg} transform={`rotate(${deg} 24 24)`}>
              <rect x="22.5" y="8" width="3" height="7" rx="1.5" />
              <rect x="22.5" y="33" width="3" height="7" rx="1.5" />
            </g>
          ))}
        </svg>
      );
    case "popcorn":
      return (
        <svg viewBox="0 0 48 48" fill="currentColor" className={className} aria-hidden="true">
          <path d="M13 24 L17 42 L31 42 L35 24 Z" />
          <circle cx="17" cy="24" r="5" />
          <circle cx="24" cy="21" r="5.5" />
          <circle cx="31" cy="24" r="5" />
        </svg>
      );
    case "glasses":
      return (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          className={className}
          aria-hidden="true"
        >
          <rect x="5" y="13" width="16" height="13" rx="3" />
          <rect x="27" y="13" width="16" height="13" rx="3" />
          <path d="M21 19.5 h6" />
          <path d="M5 16.5 L2 11" />
          <path d="M43 16.5 L46 11" />
        </svg>
      );
    case "clapper":
      return (
        <svg viewBox="0 0 48 48" fill="currentColor" className={className} aria-hidden="true">
          <rect x="6" y="20" width="36" height="20" rx="2" />
          <path d="M6 20 L14 10 H38 L30 20 Z" />
          <g stroke="#09090b" strokeWidth="2.5" fill="none">
            <path d="M10 20 L18 10" />
            <path d="M16 20 L24 10" />
            <path d="M22 20 L30 10" />
          </g>
        </svg>
      );
    case "ticket":
      return (
        <svg viewBox="0 0 48 48" fill="currentColor" className={className} aria-hidden="true">
          <path d="M10 12 H38 V22 a3 3 0 0 0 0 4 V36 H10 V26 a3 3 0 0 0 0 -4 Z" />
          <line x1="24" y1="13" x2="24" y2="35" stroke="#09090b" strokeWidth="1.5" strokeDasharray="3 2" />
        </svg>
      );
    case "megaphone":
      return (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <path d="M8 22 L36 12 V38 L8 32 Z" />
          <path d="M18 32 L21 44 H31 L28 32" />
          <path d="M40 17 v16 M45 20 v10" />
        </svg>
      );
    case "camera":
      return (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <path d="M10 18 H18 L22 12 H26 L30 18 H38 A6 6 0 0 1 44 24 V36 A6 6 0 0 1 38 42 H10 A6 6 0 0 1 4 36 V24 A6 6 0 0 1 10 18 Z" />
          <circle cx="24" cy="29" r="8" />
        </svg>
      );
    case "filmstrip":
      return (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <rect x="6" y="14" width="36" height="20" rx="2" />
          <path d="M11 17 h4 M19 17 h4 M27 17 h4 M35 17 h4" />
          <path d="M11 31 h4 M19 31 h4 M27 31 h4 M35 31 h4" />
          <rect x="11" y="22" width="6" height="4" rx="1" />
          <rect x="21" y="22" width="6" height="4" rx="1" />
          <rect x="31" y="22" width="6" height="4" rx="1" />
        </svg>
      );
    case "projector":
      return (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <path d="M8 36 H40 V41 H8 Z" />
          <path d="M15 36 L18 22 H34 L31 36 Z" />
          <circle cx="36" cy="28" r="4.5" />
          <path d="M40.5 28 L45 23 M40.5 28 L45 33" />
        </svg>
      );
    case "star":
      return (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <path d="M24 5 L30 18 L44 19.5 L34 29 L36.5 43.5 L24 36.5 L11.5 43.5 L14 29 L4 19.5 L18 18 Z" />
        </svg>
      );
    case "chair":
      return (
        <svg
          viewBox="0 0 48 48"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <path d="M12 6 H36" />
          <path d="M14 6 V30" />
          <path d="M34 6 V30" />
          <path d="M17 9 L31 27 M31 9 L17 27" />
          <path d="M12 22 H36" />
          <path d="M14 30 H34" />
          <path d="M14 33 H34" />
          <path d="M14 33 L7 45 M34 33 L41 45" />
          <path d="M14 33 L21 45 M34 33 L27 45" />
        </svg>
      );
    default:
      return null;
  }
}

export default function Home() {
  const [showSplash, setShowSplash] = useState(true);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setShowSplash(false);
      return;
    }
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const timer = window.setTimeout(() => {
      document.body.style.overflow = previous;
      setShowSplash(false);
    }, 6200);
    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = previous;
    };
  }, []);

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-x-hidden px-4 py-12">
      {/* Cinematic Splash Screen */}
      {showSplash && <CinematicSplash />}

      {/* Cinematic Background: 3-stop gradient + studio spotlights */}
      <div
        className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
        aria-hidden="true"
      >
        <div className="bg-cinema-gradient absolute inset-0" />
        <div className="absolute -top-40 -left-40 h-[85vh] w-[85vh] rounded-full bg-purple-600/30 opacity-40 blur-[140px]" />
        <div className="absolute -bottom-40 -right-40 h-[85vh] w-[85vh] rounded-full bg-pink-600/30 opacity-40 blur-[140px]" />
        <div className="absolute left-1/2 top-1/2 h-[55vh] w-[55vh] -translate-x-1/2 -translate-y-1/2 rounded-full bg-violet-700/25 opacity-30 blur-[120px]" />
      </div>

      {/* Ambient Cinema Elements (auto neon glow loop) */}
      <div
        className="pointer-events-none absolute inset-0 overflow-hidden"
        aria-hidden="true"
      >
        {ambientIcons.map((item, i) => (
          <div
            key={i}
            className={`fx-ambient absolute select-none will-change-transform ${item.size}`}
            style={{
              top: item.top,
              left: item.left,
              right: item.right,
              bottom: item.bottom,
              opacity: item.opacity,
              color: item.color,
              "--float-dur": item.floatDur,
              "--float-delay": item.floatDelay,
              "--glow-dur": item.glowDur,
              "--glow-delay": item.glowDelay,
              "--ambient-dim": item.opacity,
              "--ambient-peak": 0.9,
            } as React.CSSProperties}
          >
            <CinemaIcon
              name={item.icon}
              className={`h-full w-full ${
                item.depth === "far"
                  ? "blur-[2px]"
                  : item.depth === "mid"
                    ? "blur-[1px]"
                    : ""
              }`}
            />
          </div>
        ))}
      </div>

      {/* Structured Cinema Framing: vertical film strip edges */}
      <div
        className="film-strip-frame pointer-events-none fixed inset-y-0 left-0 w-12 opacity-10"
        aria-hidden="true"
      />
      <div
        className="film-strip-frame pointer-events-none fixed inset-y-0 right-0 w-12 opacity-10"
        aria-hidden="true"
      />

      {/* Depth Vignette */}
      <div
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_0%,rgba(0,0,0,0.55)_100%)]"
        aria-hidden="true"
      />

      {/* Main Content */}
      <div className="relative z-10 flex flex-col gap-4 md:gap-6 mt-6 md:mt-8 px-4 w-full max-w-xl mx-auto">
        {/* Logo / Title / Subtitle */}
        <div className="flex flex-col items-center text-center">
          {/* Logo */}
          <div className="mb-8 animate-slide-up">
            <div className="relative inline-flex">
              {/* Glow ring behind logo */}
              <div
                className="absolute inset-0 -m-3 rounded-3xl bg-primary/20 blur-xl"
                style={{ animation: "pulse-ring 4s ease-in-out infinite" }}
              />
              <div className="relative flex h-20 w-20 items-center justify-center rounded-2xl bg-gradient-to-br from-primary via-accent to-secondary shadow-2xl shadow-primary/30 sm:h-24 sm:w-24 sm:rounded-3xl">
                <span className="text-3xl font-black text-white sm:text-4xl">MC</span>
              </div>
            </div>
          </div>

          {/* Title */}
          <h1
            className="mb-3 animate-slide-up select-none text-center text-4xl font-black tracking-tight text-white drop-shadow-[0_0_25px_rgba(168,85,247,0.35)] md:text-6xl"
            style={{ animationDelay: "0.1s" }}
          >
            Movie{" "}
            <span className="glitch-clash inline-block bg-gradient-to-r from-white to-[#c4b5fd] bg-clip-text text-transparent">
              Clash
            </span>
          </h1>

          {/* Subtitle */}
          <p
            className="mb-10 mt-2 animate-slide-up text-center font-mono text-[11px] font-bold uppercase tracking-widest text-neutral-400 md:text-xs"
            style={{ animationDelay: "0.15s" }}
          >
            Guess a movie nobody else will guess
          </p>
        </div>

        {/* Action Buttons */}
        <div
          className="flex w-full flex-col gap-3 animate-slide-up sm:flex-row sm:gap-4"
          style={{ animationDelay: "0.2s" }}
        >
          {/* Create Room */}
          <Link
            href="/create"
            className="group relative flex-1 overflow-hidden rounded-2xl bg-gradient-to-r from-primary to-accent px-8 py-5 text-center text-lg font-bold text-white shadow-xl shadow-primary/25 transition-all duration-300 ease-out hover:scale-[1.04] hover:shadow-2xl hover:shadow-primary/50 hover:brightness-110 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-purple-400/70 focus-visible:ring-offset-2 focus-visible:ring-offset-bg-deep sm:py-6"
          >
            <span className="relative z-10 flex items-center justify-center gap-3">
              <svg
                className="h-6 w-6 transition-transform duration-300 group-hover:rotate-12"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2.5}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 4v16m8-8H4"
                />
              </svg>
              Create Room
            </span>
            <div className="absolute inset-0 bg-gradient-to-r from-accent to-primary opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
          </Link>

          {/* Join Room */}
          <Link
            href="/join"
            className="group relative flex-1 overflow-hidden rounded-2xl border-2 border-border-strong bg-white/5 px-8 py-5 text-center text-lg font-bold text-text-primary backdrop-blur-sm transition-all duration-300 ease-out hover:scale-[1.03] hover:border-purple-400/70 hover:bg-white/10 hover:text-white hover:shadow-xl hover:shadow-purple-500/20 active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-purple-400/70 focus-visible:ring-offset-2 focus-visible:ring-offset-bg-deep sm:py-6"
          >
            <span className="relative z-10 flex items-center justify-center gap-3">
              <svg
                className="h-6 w-6 transition-transform duration-300 group-hover:scale-110 group-hover:text-white"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2.5}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M11 16l-4-4m0 0l4-4m-4 4h14m-5 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h7a3 3 0 013 3v1"
                />
              </svg>
              Join Room
            </span>
          </Link>
        </div>

        {/* Rule Cards */}
        <div className="flex w-full flex-col gap-4 md:gap-6">
          {ruleCards.map((card, i) => (
            <div
              key={i}
              className={`w-full max-w-xl mx-auto bg-[#121214]/40 backdrop-blur-md border border-purple-500/10 hover:border-purple-500/30 rounded-2xl p-4 md:p-5 shadow-2xl flex flex-col gap-1 transition-all duration-300 text-left animate-fadeInUp ${card.delayClass}`}
            >
              <h2
                className={`font-mono tracking-widest text-[11px] md:text-xs uppercase font-black ${card.accent}`}
              >
                {card.title}
              </h2>
              <p className="text-neutral-300 font-sans text-xs sm:text-sm md:text-base leading-relaxed">
                {card.body}
              </p>
            </div>
          ))}
        </div>
      </div>

      {/* Footer */}
      <footer className="absolute bottom-0 left-0 right-0 z-10 pb-6 text-center">
        <p className="text-xs text-text-muted/60">
          &copy; {new Date().getFullYear()} Movie Clash
        </p>
      </footer>
    </div>
  );
}

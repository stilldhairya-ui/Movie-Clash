"use client";

import Link from "next/link";

const floatingIcons = [
  { icon: "🎬", top: "10%", left: "8%", size: "text-3xl sm:text-4xl", dur: "6s", floatY: "-25px", rot: "-12deg", delay: "0s" },
  { icon: "🍿", top: "18%", right: "12%", size: "text-2xl sm:text-4xl", dur: "7s", floatY: "-20px", rot: "8deg", delay: "1s" },
  { icon: "🎭", bottom: "25%", left: "5%", size: "text-3xl sm:text-4xl", dur: "8s", floatY: "-30px", rot: "-6deg", delay: "0.5s" },
  { icon: "🎥", top: "35%", right: "6%", size: "text-2xl sm:text-3xl", dur: "6.5s", floatY: "-18px", rot: "15deg", delay: "2s" },
  { icon: "🎞️", bottom: "18%", right: "10%", size: "text-2xl sm:text-4xl", dur: "7.5s", floatY: "-22px", rot: "-10deg", delay: "1.5s" },
  { icon: "⭐", top: "60%", left: "12%", size: "text-xl sm:text-2xl", dur: "5.5s", floatY: "-15px", rot: "20deg", delay: "3s" },
  { icon: "🏆", top: "70%", right: "18%", size: "text-xl sm:text-3xl", dur: "6s", floatY: "-20px", rot: "-15deg", delay: "0.8s" },
  { icon: "🎪", top: "8%", left: "45%", size: "text-xl sm:text-2xl", dur: "9s", floatY: "-28px", rot: "5deg", delay: "2.5s" },
  { icon: "🦸", bottom: "35%", left: "22%", size: "text-xl sm:text-2xl", dur: "7s", floatY: "-16px", rot: "-8deg", delay: "1.2s" },
  { icon: "👻", top: "45%", left: "88%", size: "text-2xl sm:text-3xl", dur: "6.8s", floatY: "-24px", rot: "12deg", delay: "0.3s" },
];

function FloatingIcon({
  icon,
  top,
  left,
  right,
  bottom,
  size,
  dur,
  floatY,
  rot,
  delay,
}: {
  icon: string;
  top?: string;
  left?: string;
  right?: string;
  bottom?: string;
  size: string;
  dur: string;
  floatY: string;
  rot: string;
  delay: string;
}) {
  return (
    <div
      className={`absolute ${size} select-none opacity-20 sm:opacity-30`}
      style={{
        top,
        left,
        right,
        bottom,
        "--dur": dur,
        "--float-y": floatY,
        "--rot": rot,
        animation: `float-sway ${dur} ease-in-out infinite`,
        animationDelay: delay,
        transform: `rotate(${rot})`,
      } as React.CSSProperties}
    >
      {icon}
    </div>
  );
}

export default function Home() {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-12">
      {/* Animated Background Blobs */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        <div
          className="absolute -top-32 -left-32 h-[350px] w-[350px] rounded-full bg-primary/25 blur-[100px] sm:h-[500px] sm:w-[500px] sm:blur-[140px]"
          style={{ animation: "blob-move-1 20s ease-in-out infinite" }}
        />
        <div
          className="absolute top-1/4 -right-24 h-[300px] w-[300px] rounded-full bg-accent/20 blur-[100px] sm:h-[450px] sm:w-[450px] sm:blur-[130px]"
          style={{ animation: "blob-move-2 24s ease-in-out infinite" }}
        />
        <div
          className="absolute -bottom-24 left-1/3 h-[250px] w-[250px] rounded-full bg-neon/15 blur-[80px] sm:h-[380px] sm:w-[380px] sm:blur-[120px]"
          style={{ animation: "blob-move-3 18s ease-in-out infinite" }}
        />
        <div
          className="absolute top-2/3 left-1/6 h-[200px] w-[200px] rounded-full bg-secondary/10 blur-[80px] sm:h-[300px] sm:w-[300px]"
          style={{ animation: "blob-move-2 22s ease-in-out infinite reverse" }}
        />
        {/* Subtle grid overlay */}
        <div
          className="absolute inset-0 opacity-[0.03]"
          style={{
            backgroundImage:
              "linear-gradient(rgba(255,255,255,0.1) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.1) 1px, transparent 1px)",
            backgroundSize: "60px 60px",
          }}
        />
      </div>

      {/* Floating Movie Icons */}
      <div className="pointer-events-none absolute inset-0 hidden sm:block">
        {floatingIcons.map((item, i) => (
          <FloatingIcon key={i} {...item} />
        ))}
      </div>

      {/* Main Content */}
      <div className="relative z-10 flex w-full max-w-lg flex-col items-center text-center">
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
          className="mb-3 text-5xl font-black tracking-tight sm:text-6xl lg:text-7xl animate-slide-up"
          style={{ animationDelay: "0.1s" }}
        >
          Movie{" "}
          <span className="gradient-text">Clash</span>
        </h1>

        {/* Subtitle */}
        <p
          className="mb-10 max-w-sm text-lg text-text-secondary sm:text-xl animate-slide-up"
          style={{ animationDelay: "0.15s" }}
        >
          Guess a movie nobody else will guess
        </p>

        {/* Action Buttons */}
        <div
          className="flex w-full flex-col gap-3 animate-slide-up sm:flex-row sm:gap-4"
          style={{ animationDelay: "0.2s" }}
        >
          {/* Create Room */}
          <Link
            href="/create"
            className="group relative flex-1 overflow-hidden rounded-2xl bg-gradient-to-r from-primary to-accent px-8 py-5 text-center text-lg font-bold text-white shadow-xl shadow-primary/25 transition-all duration-300 hover:scale-[1.03] hover:shadow-2xl hover:shadow-primary/40 active:scale-[0.97] sm:py-6"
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
            className="group relative flex-1 overflow-hidden rounded-2xl border-2 border-border-strong bg-white/5 px-8 py-5 text-center text-lg font-bold text-text-primary backdrop-blur-sm transition-all duration-300 hover:border-primary/50 hover:bg-white/10 hover:shadow-xl hover:shadow-primary/10 active:scale-[0.97] sm:py-6"
          >
            <span className="relative z-10 flex items-center justify-center gap-3">
              <svg
                className="h-6 w-6 transition-transform duration-300 group-hover:scale-110"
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

        {/* Divider */}
        <div
          className="my-8 flex w-full items-center gap-4 animate-fade-in sm:my-10"
          style={{ animationDelay: "0.25s" }}
        >
          <div className="h-px flex-1 bg-gradient-to-r from-transparent to-border-default" />
          <span className="text-xs font-semibold text-text-muted uppercase tracking-widest">
            or
          </span>
          <div className="h-px flex-1 bg-gradient-to-l from-transparent to-border-default" />
        </div>

        {/* How to Play */}
        <div
          className="w-full space-y-3 animate-slide-up"
          style={{ animationDelay: "0.35s" }}
        >
          <div className="flex items-center gap-4 rounded-2xl border border-border-subtle bg-bg-elevated/60 px-5 py-4 backdrop-blur-sm transition-all duration-300 hover:border-border-default hover:bg-bg-elevated">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary-light">
              <svg
                className="h-5 w-5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z"
                />
              </svg>
            </div>
            <div className="text-left">
              <p className="text-sm font-bold text-text-primary">
                Create a room & invite friends
              </p>
              <p className="text-xs text-text-muted">
                Share the code and play together
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4 rounded-2xl border border-border-subtle bg-bg-elevated/60 px-5 py-4 backdrop-blur-sm transition-all duration-300 hover:border-border-default hover:bg-bg-elevated">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-secondary/15 text-secondary">
              <svg
                className="h-5 w-5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z"
                />
              </svg>
            </div>
            <div className="text-left">
              <p className="text-sm font-bold text-text-primary">
                Take turns guessing movies
              </p>
              <p className="text-xs text-text-muted">
                Unique guesses score points
              </p>
            </div>
          </div>

          <div className="flex items-center gap-4 rounded-2xl border border-border-subtle bg-bg-elevated/60 px-5 py-4 backdrop-blur-sm transition-all duration-300 hover:border-border-default hover:bg-bg-elevated">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-neon/15 text-neon">
              <svg
                className="h-5 w-5"
                fill="none"
                viewBox="0 0 24 24"
                stroke="currentColor"
                strokeWidth={2}
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M9 12l2 2 4-4M7.835 4.697a3.42 3.42 0 001.946-.806 3.42 3.42 0 014.438 0 3.42 3.42 0 001.946.806 3.42 3.42 0 013.138 3.138 3.42 3.42 0 00.806 1.946 3.42 3.42 0 010 4.438 3.42 3.42 0 00-.806 1.946 3.42 3.42 0 01-3.138 3.138 3.42 3.42 0 00-1.946.806 3.42 3.42 0 01-4.438 0 3.42 3.42 0 00-1.946-.806 3.42 3.42 0 01-3.138-3.138 3.42 3.42 0 00-.806-1.946 3.42 3.42 0 010-4.438 3.42 3.42 0 00.806-1.946 3.42 3.42 0 013.138-3.138z"
                />
              </svg>
            </div>
            <div className="text-left">
              <p className="text-sm font-bold text-text-primary">
                Crown the movie master
              </p>
              <p className="text-xs text-text-muted">
                Highest score wins the clash
              </p>
            </div>
          </div>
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

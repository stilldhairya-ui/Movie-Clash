"use client";

import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import CinematicSplash from "@/components/ui/CinematicSplash";
import LaserBackground from "@/components/ui/LaserBackground";

/* Deterministic engine-independent PRNG (Murmur3 finalizer). Uses only
   integer math (imul/shifts/>>>) so the 90 dust motes are laid out with
   identical values on the Node.js server and every browser engine — no
   hydration drift, even on Safari/Firefox where Math.sin-based randoms
   can differ from V8's. */
const seededRand = (seed: number): number => {
  let x = (seed >>> 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x21f0aaad);
  x = Math.imul(x ^ (x >>> 15), 0x735a2d97);
  x = x ^ (x >>> 15);
  return (x >>> 0) / 4294967296;
};

type DustDrift = {
  x1: string;
  y1: string;
  x2: string;
  y2: string;
  x3: string;
  y3: string;
};

type DustParticle = {
  top: string;
  left: string;
  size: string;
  dur: string;
  delay: string;
  twinkle: string;
  twinkleDelay: string;
  glow: number;
  opacity: number;
  drift: DustDrift;
};

/* 90 dust motes scattered across the full stage. Motes near the
   spotlight core (upper-centre) glow brighter, matching the misty
   projector-lit atmosphere. */
const dustParticles: DustParticle[] = Array.from({ length: 90 }, (_, i) => {
  const s = (n: number) => seededRand(i * 31.7 + n * 13.37);
  const top = s(1) * 88 + 6;
  const left = s(2) * 88 + 6;
  const nearCore = Math.max(
    0,
    1 - Math.sqrt(((left - 50) / 32) ** 2 + ((top - 26) / 28) ** 2),
  );
  const px = (n: number) => `${((s(n) - 0.5) * 100).toFixed(0)}px`;
  return {
    top: `${top.toFixed(1)}%`,
    left: `${left.toFixed(1)}%`,
    size: `${(s(3) * 4.4 + 2.2).toFixed(2)}px`,
    dur: `${(s(4) * 10 + 13).toFixed(1)}s`,
    delay: `${(-s(5) * 22).toFixed(1)}s`,
    twinkle: `${(s(6) * 3 + 2.6).toFixed(1)}s`,
    twinkleDelay: `${(-s(7) * 12).toFixed(1)}s`,
    glow: 0.12 + nearCore * 0.5,
    opacity: 0.25 + s(8) * 0.45,
    drift: {
      x1: px(9),
      y1: px(10),
      x2: px(11),
      y2: px(12),
      x3: px(13),
      y3: px(14),
    },
  };
});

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
    }, 5700);
    return () => {
      window.clearTimeout(timer);
      document.body.style.overflow = previous;
    };
  }, []);

  return (
    <div className="cinema-landing-stage">
      {/* Cinematic Splash Screen */}
      {showSplash && <CinematicSplash onComplete={() => setShowSplash(false)} />}

      {/* Diagonal laser streaks — fixed background layer behind everything */}
      <LaserBackground />

      {/* Intersecting Edge Lighting Layer */}
      <div className="spotlight-left" aria-hidden="true" />
      <div className="spotlight-right" aria-hidden="true" />

      {/* Floating dust mote field — glowing specks drifting in the beam */}
      <div className="dust-particle-layer" aria-hidden="true">
        {dustParticles.map((p, i) => (
          <span
            key={i}
            className="dust-particle"
            style={
              {
                top: p.top,
                left: p.left,
                "--p-size": p.size,
                "--p-dur": p.dur,
                "--p-delay": p.delay,
                "--p-twinkle": p.twinkle,
                "--p-twinkle-delay": p.twinkleDelay,
                "--p-glow": p.glow,
                "--p-opacity": p.opacity,
                "--dx1": p.drift.x1,
                "--dy1": p.drift.y1,
                "--dx2": p.drift.x2,
                "--dy2": p.drift.y2,
                "--dx3": p.drift.x3,
                "--dy3": p.drift.y3,
              } as CSSProperties
            }
          />
        ))}
      </div>

      {/* Ultra-clean core content container */}
      <main className="minimal-interface-group">
        {/* Branding Section (miniature clapperboard + serif typography) */}
        <header className="branding-block">
          {/* Meticulous miniature matte-black clapperboard */}
          <div className="mini-clapper-logo" aria-hidden="true">
            <div className="mini-clapper-arm" />
            <div className="mini-clapper-body">
              <span className="engraved-text">LA LA LAND</span>
            </div>
          </div>

          {/* Unified single-line title */}
          <h1 className="landing-title">Movie Clash</h1>
          <p className="landing-subtitle">Guess a movie nobody else will guess</p>
        </header>

        {/* Sleek sharp-edged button matrix — router hooks untouched */}
        <div className="cta-action-matrix">
          <Link href="/create" className="btn-solid-matte">
            Create Room
          </Link>
          <Link href="/join" className="btn-wireframe-silver">
            Join Room
          </Link>
        </div>

        {/* Rules panel (upgraded to individual wireframe cards) */}
        <section className="theatrical-rules-container">
          <div className="rule-card-node">
            <h2 className="rule-label">The Challenge</h2>
            <p className="rule-detail">Think of a unique movie starring the shown celebrity.</p>
          </div>

          <div className="rule-card-node">
            <h2 className="rule-label">The Twist</h2>
            <p className="rule-detail">
              If anyone else types the same movie, everyone who entered that movie loses points.
            </p>
          </div>

          <div className="rule-card-node">
            <h2 className="rule-label">The Goal</h2>
            <p className="rule-detail">
              Protect your score. Think differently. Reach the final round with the most points.
            </p>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="landing-stage-footer">
        <p>&copy; {new Date().getFullYear()} Movie Clash</p>
      </footer>
    </div>
  );
}

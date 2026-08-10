import type { CSSProperties } from "react";

/* "#22d3ee" -> "34 211 238" (space-separated RGB triple used by the modern
   rgb(r g b / a) syntax in the CSS below — works in every browser). */
const hexToRgb = (hex: string): string => {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
};

/* Deterministic engine-independent PRNG (Murmur3 finalizer, same as the
   dust-mote field in page.tsx). Only integer math (imul/shifts/>>>), so the
   randomized beam lengths are laid out with identical values on the Node.js
   server and every browser engine — no hydration drift on SSR. */
const seededRand = (seed: number): number => {
  let x = (seed >>> 0) ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x21f0aaad);
  x = Math.imul(x ^ (x >>> 15), 0x735a2d97);
  x = x ^ (x >>> 15);
  return (x >>> 0) / 4294967296;
};

type LaserBeam = {
  /* Steepness measured from the horizontal (deg) — desktop fan */
  angle: number;
  /* How far the beam travels before fading out (vw) */
  length: string;
  /* Core thickness (px) */
  thickness: string;
  /* Core color — each beam uses its own neon-blue shade */
  color: string;
  /* Glow/halo color */
  glow: string;
  /* Glow intensity, 0..1 — brighter beams also run longer */
  strength: number;
  /* Blur radius for this beam's halo (px) — varied for depth */
  blur: string;
  /* Stagger for the slow shimmer */
  delay: string;
  /* Small offsets (vw/vh) so origins fan out instead of stacking */
  x: number;
  y: number;
};

/* Fan geometry: the beams sweep from a max 55° steepness down to 30° in
   2.5° steps. The 11-beam cluster keeps adjacent streaks tightly packed
   ("nearer" spacing) instead of the old 5° / six-beam spread. The whole
   layer is hidden below 768px via the @media (max-width: 767px) rule in
   globals.css — this fan only ever renders on desktop/tablet. */
const ANGLE_MAX = 55;
const ANGLE_MIN = 30;
const ANGLE_STEP = 2.5;
const BEAM_COUNT = Math.round((ANGLE_MAX - ANGLE_MIN) / ANGLE_STEP) + 1;

/* Neon-blue shade ramp, cycled across the fan from deep cobalt to electric
   cyan. Kept as plain data so it renders identically server + client. */
const SHADES = [
  { color: "#1e40af", glow: "#1e3a8a" },
  { color: "#2563eb", glow: "#1d4ed8" },
  { color: "#3b82f6", glow: "#2563eb" },
  { color: "#60a5fa", glow: "#3b82f6" },
  { color: "#38bdf8", glow: "#0284c7" },
  { color: "#22d3ee", glow: "#06b6d4" },
];

/* Dense fan of beams leaking from a single bottom-left projector source.
   The generator loop keeps the streak origins close together (x advances
   only 0.14vw per step) so the cluster reads as one tight conical bloom.
   Every beam gets its own randomized maximum-length multiplier, breaking
   the old clean ascending length curve — streaks now end at staggered,
   non-monotonic points. All visual data is passed through CSS custom
   properties; the shared beam construction lives in globals.css. */
const LASER_BEAMS: LaserBeam[] = Array.from({ length: BEAM_COUNT }, (_, i) => {
  const t = i / (BEAM_COUNT - 1); // 0 (steepest) -> 1 (flattest)
  const shade = SHADES[i % SHADES.length];
  const angle = +(ANGLE_MAX - i * ANGLE_STEP).toFixed(1);

  /* Randomized maximum-length multiplier: 0.55x-1.45x of the ascending
     baseline, so two neighboring beams never share a clean progression. */
  const rand = seededRand(i * 12.9898 + 7.77);
  const jitter = seededRand(i * 91.73 + 3.33) - 0.5;
  const base = 30 + t * 75; // ascending baseline 30vw -> 105vw
  const vw = Math.min(130, Math.max(22, Math.round(base * (0.55 + rand * 0.9))));

  return {
    angle,
    length: `${vw}vw`,
    thickness: `${(1.5 + t * 2).toFixed(1)}px`,
    color: shade.color,
    glow: shade.glow,
    /* Strength tracks the randomized length, not the index: bright beams
       are long beams, dim ones short — regardless of where they sit in
       the fan. */
    strength: +(0.25 + (vw / 130) * 0.75).toFixed(2),
    blur: `${(10 - t * 8).toFixed(1)}px`,
    delay: `${(0.2 + seededRand(i * 5.11) * 2).toFixed(1)}s`,
    x: +(i * 0.14 + jitter * 0.08).toFixed(2),
    y: +(0.5 - t * 0.45).toFixed(2),
  };
});

const beamStyle = (b: LaserBeam): CSSProperties =>
  ({
    left: `calc(-1.2% + ${b.x}vw)`,
    bottom: `calc(-2% + ${b.y}vh)`,
    width: b.length,
    height: b.thickness,
    "--beam-angle": `${b.angle}deg`,
    "--beam-rgb": hexToRgb(b.color),
    "--beam-glow-rgb": hexToRgb(b.glow),
    "--beam-strength": b.strength,
    "--beam-blur": b.blur,
    "--beam-delay": b.delay,
  }) as CSSProperties;

/* Single shared background layer: fixed, at the very bottom of the stacking
   order (z-index -1 via .laser-bg in globals.css), pointer-events none.
   Drop it into any page once and the beams render behind all of that page's
   content. */
export default function LaserBackground() {
  return (
    <div className="laser-bg" aria-hidden="true">
      {LASER_BEAMS.map((b, i) => (
        <span key={i} className="laser-streak" style={beamStyle(b)} />
      ))}
    </div>
  );
}

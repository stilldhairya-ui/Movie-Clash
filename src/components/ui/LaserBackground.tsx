import type { CSSProperties } from "react";

/* "#22d3ee" -> "34 211 238" (space-separated RGB triple used by the modern
   rgb(r g b / a) syntax in the CSS below — works in every browser). */
const hexToRgb = (hex: string): string => {
  const n = parseInt(hex.slice(1), 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
};

type LaserBeam = {
  /* Steepness measured from the horizontal (deg) */
  angle: number;
  /* How far the beam travels before fading out (vw) */
  length: string;
  /* Core thickness (px) */
  thickness: string;
  /* Core color — each beam uses its own neon-blue shade */
  color: string;
  /* Glow/halo color */
  glow: string;
  /* Glow intensity, 0..1 — some beams barely-there, some vivid */
  strength: number;
  /* Blur radius for this beam's halo (px) — varied for depth */
  blur: string;
  /* Stagger for the slow shimmer */
  delay: string;
  /* Small offsets (vw/vh) so origins fan out instead of stacking */
  x: number;
  y: number;
};

/* Six beams leaking from a single bottom-left source and fanning out toward
   the top-right. Each carries its own shade of neon blue, glow intensity,
   blur, length and thickness. All visual data is passed through CSS custom
   properties, and the shared beam construction lives in globals.css. */
const LASER_BEAMS: LaserBeam[] = [
  { angle: 10, length: "40vw", thickness: "2px", color: "#22d3ee", glow: "#06b6d4", strength: 0.8, blur: "6px", delay: "0.2s", x: -1, y: 0 },
  { angle: 15, length: "55vw", thickness: "3px", color: "#3b82f6", glow: "#2563eb", strength: 1, blur: "3px", delay: "1.1s", x: 1, y: 0.5 },
  { angle: 20, length: "72vw", thickness: "2px", color: "#2563eb", glow: "#1d4ed8", strength: 0.7, blur: "9px", delay: "0.6s", x: 3, y: 1 },
  { angle: 25, length: "85vw", thickness: "4px", color: "#60a5fa", glow: "#3b82f6", strength: 1, blur: "2px", delay: "1.6s", x: 5, y: 1.5 },
  { angle: 30, length: "60vw", thickness: "3px", color: "#7dd3fc", glow: "#38bdf8", strength: 0.55, blur: "10px", delay: "0.9s", x: 7, y: 2 },
  { angle: 35, length: "42vw", thickness: "2px", color: "#0ea5e9", glow: "#0284c7", strength: 0.85, blur: "5px", delay: "2.1s", x: 9, y: 2.5 },
];

const beamStyle = (b: LaserBeam): CSSProperties =>
  ({
    left: `calc(-6% + ${b.x}vw)`,
    bottom: `calc(-6% + ${b.y}vh)`,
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
   order (z-index 0), pointer-events none. Drop it into any page once and the
   beams render behind all of that page's content. */
export default function LaserBackground() {
  return (
    <div className="laser-bg" aria-hidden="true">
      {LASER_BEAMS.map((b, i) => (
        <span key={i} className="laser-streak" style={beamStyle(b)} />
      ))}
    </div>
  );
}

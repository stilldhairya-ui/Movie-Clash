"use client";

import { useEffect, useRef } from "react";

type AshParticle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: string;
  opacity: number;
  fadeSpeed: number;
  seed: number;
  activationDelay: number;
};

type GradientSpec = {
  stops: [number, string][];
};

const FONT_STACK =
  "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";
const TAGLINE_TEXT = "Guess a movie nobody else will guess";
const SNAP_AT = 3600;
const WIPE_MS = 1400;
const TOTAL = 5800;
const FRICTION = 0.91;

const WHITE_GRADIENT: GradientSpec = {
  stops: [
    [0, "#ffffff"],
    [0.6, "#e4e4e7"],
    [1, "#a1a1aa"],
  ],
};

const VIOLET_GRADIENT: GradientSpec = {
  stops: [
    [0, "#f3e8ff"],
    [0.3, "#c084fc"],
    [0.7, "#a855f7"],
    [1, "#6b21a8"],
  ],
};

export default function CinematicSplash() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const whiteSpanRef = useRef<HTMLSpanElement>(null);
  const violetSpanRef = useRef<HTMLSpanElement>(null);
  const taglineRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    ctx.scale(dpr, dpr);

    const sampleText = (
      element: HTMLElement,
      text: string,
      gradient: GradientSpec | null
    ): AshParticle[] => {
      const rect = element.getBoundingClientRect();
      const cs = window.getComputedStyle(element);
      const fontSize = parseFloat(cs.fontSize);
      const fontWeight = cs.fontWeight;
      const tracking = parseFloat(cs.letterSpacing) || 0;
      const font = `${fontWeight} ${fontSize}px ${FONT_STACK}`;

      const off = document.createElement("canvas");
      const octx = off.getContext("2d");
      if (!octx) return [];

      octx.font = font;
      const glyphs = text.split("");
      const widths = glyphs.map((g) => octx.measureText(g).width);

      off.width = Math.max(4, Math.ceil(rect.width) + 4);
      off.height = Math.max(4, Math.ceil(rect.height) + 4);

      const probe = octx.measureText("M");
      const ascent = probe.actualBoundingBoxAscent;
      const descent = probe.actualBoundingBoxDescent;
      const baseline = (off.height - (ascent + descent)) / 2 + ascent;

      if (gradient) {
        const grad = octx.createLinearGradient(0, 0, 0, off.height);
        gradient.stops.forEach(([offset, color]) =>
          grad.addColorStop(offset, color)
        );
        octx.fillStyle = grad;
      } else {
        octx.fillStyle = "#a1a1aa";
      }

      let cursor = 2;
      glyphs.forEach((g, i) => {
        octx.fillText(g, cursor, baseline);
        cursor += widths[i] + tracking;
      });

      const image = octx.getImageData(0, 0, off.width, off.height);
      const data = image.data;
      const out: AshParticle[] = [];
      const originX = rect.left - 2;
      const originY = rect.top;
      for (let y = 0; y < off.height; y += 1) {
        for (let x = 0; x < off.width; x += 1) {
          const idx = (y * off.width + x) * 4;
          if (data[idx + 3] > 40) {
            out.push({
              x: originX + x,
              y: originY + y,
              vx: (Math.random() - 0.25) * 21,
              vy: (Math.random() - 0.75) * 16.5,
              radius:
                Math.random() < 0.15
                  ? 4.5 + Math.random() * 0.5
                  : Math.random() * 3 + 1.5,
              color: `rgb(${data[idx]}, ${data[idx + 1]}, ${data[idx + 2]})`,
              opacity: 1,
              fadeSpeed: 0.0025 + Math.random() * 0.0015,
              seed: Math.random() * Math.PI * 2,
              activationDelay: 0,
            });
          }
        }
      }
      return out;
    };

    const applyWave = (group: AshParticle[]): void => {
      if (group.length === 0) return;
      let minX = Infinity;
      let maxX = -Infinity;
      for (const p of group) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
      }
      const span = maxX - minX || 1;
      for (const p of group) {
        p.activationDelay = ((p.x - minX) / span) * WIPE_MS;
      }
    };

    let particles: AshParticle[] = [];
    let snapped = false;
    let start = 0;
    let previous = 0;
    let raf = 0;

    const tick = (now: number) => {
      if (!start) {
        start = now;
        previous = now;
      }
      const dt = Math.min(0.05, (now - previous) / 1000);
      previous = now;
      const t = now - start;
      const frame = dt * 60;

      ctx.clearRect(0, 0, width, height);

      if (t >= SNAP_AT && !snapped) {
        snapped = true;
        const white = whiteSpanRef.current;
        const violet = violetSpanRef.current;
        const tagline = taglineRef.current;
        const title: AshParticle[] = [];
        if (white) title.push(...sampleText(white, "MOVIE", WHITE_GRADIENT));
        if (violet) title.push(...sampleText(violet, "CLASH", VIOLET_GRADIENT));
        applyWave(title);
        const subtitle: AshParticle[] = [];
        if (tagline) subtitle.push(...sampleText(tagline, TAGLINE_TEXT, null));
        applyWave(subtitle);
        particles = [...title, ...subtitle];
      }

      if (particles.length > 0) {
        const waveTime = t - SNAP_AT;
        const wipeProgress = Math.min(1, Math.max(0, waveTime / WIPE_MS));
        const clip = `inset(0 0 0 ${wipeProgress * 100}%)`;
        if (titleRef.current) titleRef.current.style.clipPath = clip;
        if (taglineRef.current) taglineRef.current.style.clipPath = clip;
        ctx.globalCompositeOperation = "lighter";
        for (let i = particles.length - 1; i >= 0; i -= 1) {
          const p = particles[i];
          if (waveTime < p.activationDelay) continue;

          p.vx *= Math.pow(FRICTION, frame);
          p.vy *= Math.pow(FRICTION, frame);
          const sway = 1.5 * Math.sin(now * 0.002 + p.seed);
          p.x += (p.vx + 0.9 + sway) * frame;
          p.y += (p.vy - 0.45) * frame;
          p.opacity -= p.fadeSpeed * frame;
          if (p.opacity <= 0) {
            particles.splice(i, 1);
            continue;
          }

          ctx.globalAlpha = p.opacity;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "source-over";
      }

      const done = snapped && particles.length === 0;
      if (t < TOTAL && !done) {
        raf = requestAnimationFrame(tick);
      }
    };

    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <div id="cinema-splash-stage" aria-hidden="true">
      <div className="fx-anamorphic-flare" aria-hidden="true" />
      <div className="fx-shockwave-pulse" aria-hidden="true" />
      <div className="brand-assets-group" id="branding-container">
        <h1 className="ui-title" id="text-source" ref={titleRef}>
          <span className="text-white" ref={whiteSpanRef}>
            Movie
          </span>{" "}
          <span className="text-violet" ref={violetSpanRef}>
            Clash
          </span>
        </h1>
        <p className="ui-tagline" id="tagline-source" ref={taglineRef}>
          {TAGLINE_TEXT}
        </p>
      </div>
      <canvas
        ref={canvasRef}
        id="disintegration-canvas"
        className="splash-canvas"
        aria-hidden="true"
      />
    </div>
  );
}

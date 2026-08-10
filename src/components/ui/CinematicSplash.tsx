"use client";

import { useEffect, useRef } from "react";

/* Timeline:
   0–1.2s   flicker ON/OFF twice
   1.2–4.2s steady glow
   4.2–5.1s LIGHTS OFF — the whole lit picture dims out (projector power-down)
   5.1–5.7s the black background fades into the landing page
   The parent is notified at 5.7s so the splash can unmount. */
const LIGHTS_OUT_MS = 4200;
const FADE_OUT_MS = 5100;
const SPLASH_DISMISS_MS = 5700;

type CinematicSplashProps = {
  onComplete?: () => void;
};

export default function CinematicSplash({ onComplete }: CinematicSplashProps) {
  const splashRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const lightOverlayRef = useRef<HTMLDivElement>(null);
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  /* Sequencer: turn the lights off at 4.2s, fade the black background into
     the landing page at 5.1s, notify the parent at 5.7s */
  useEffect(() => {
    const lightsOutHandle = window.setTimeout(() => {
      splashRef.current?.classList.add("lights-out");
    }, LIGHTS_OUT_MS);

    const fadeHandle = window.setTimeout(() => {
      splashRef.current?.classList.add("fade-out");
    }, FADE_OUT_MS);

    const dismissHandle = window.setTimeout(() => {
      const notifyParent = onCompleteRef.current;
      if (typeof notifyParent === "function") {
        notifyParent();
      }
    }, SPLASH_DISMISS_MS);

    return () => {
      window.clearTimeout(lightsOutHandle);
      window.clearTimeout(fadeHandle);
      window.clearTimeout(dismissHandle);
    };
  }, []);

  /* Canvas atmosphere: foggy beams, hotspot glare and drifting dust.
     The beams + particles read this hidden element's computed opacity
     every frame, so everything stays in sync with the CSS flicker. */
  useEffect(() => {
    const canvas = canvasRef.current;
    const lightOverlay = lightOverlayRef.current;
    if (!canvas || !lightOverlay) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    /* Non-null aliases so the captured narrowings survive inside the
       nested draw helpers and the particle class below. */
    const canvasEl: HTMLCanvasElement = canvas;
    const ctx2D: CanvasRenderingContext2D = ctx;
    const lightOverlayEl: HTMLDivElement = lightOverlay;

    const particleCount = 40;
    let running = true;
    let rafId = 0;

    const resize = () => {
      canvasEl.width = canvasEl.parentElement?.clientWidth ?? window.innerWidth;
      canvasEl.height = canvasEl.parentElement?.clientHeight ?? window.innerHeight;
    };
    resize();

    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

    /* Safe read of the bridge's animated opacity. Browsers can transiently
       report an unparsable string (e.g. "NaN") while an animation is being
       swapped, which would poison every rgba() below. Coerce to a finite
       0..1 number — 0 means "lights out", so the scene simply skips. */
    const bridgeOpacity = (): number => {
      const raw = window.getComputedStyle(lightOverlayEl).opacity;
      const v = parseFloat(raw);
      return Number.isFinite(v) && v > 0 && v <= 1 ? v : 0;
    };

    /* Volumetric "foggy" beam: a chain of soft blurred puffs marching from
       the apex (a top corner, just off-canvas) straight toward the hotspot
       center, widening and blending together as they approach it. */
    const drawFoggyBeam = (
      apex: { x: number; y: number },
      target: { x: number; y: number },
      colorRGB: string,
      globalAlpha: number,
    ) => {
      const puffCount = 16;
      ctx2D.save();
      ctx2D.globalCompositeOperation = "screen";
      ctx2D.filter = "blur(14px)";

      for (let i = 0; i < puffCount; i++) {
        const t = i / (puffCount - 1);
        const jitter = Math.sin(i * 12.9898) * 0.5 * (canvasEl.width * 0.01);
        const x = lerp(apex.x, target.x, t) + jitter;
        const y = lerp(apex.y, target.y, t);
        const radius = lerp(canvasEl.width * 0.05, canvasEl.width * 0.22, t);
        const alpha = lerp(0.16, 0.05, t) * globalAlpha;

        const grad = ctx2D.createRadialGradient(x, y, 0, x, y, radius);
        grad.addColorStop(0, `rgba(${colorRGB}, ${alpha})`);
        grad.addColorStop(1, `rgba(${colorRGB}, 0)`);
        ctx2D.fillStyle = grad;
        ctx2D.beginPath();
        ctx2D.arc(x, y, radius, 0, Math.PI * 2);
        ctx2D.fill();
      }
      ctx2D.restore();
    };

    const drawHotspot = (cx: number, cy: number, radius: number, globalAlpha: number) => {
      ctx2D.save();
      ctx2D.globalCompositeOperation = "screen";

      /* Outer hazy bloom */
      ctx2D.filter = "blur(10px)";
      const outer = ctx2D.createRadialGradient(cx, cy, 0, cx, cy, radius * 1.3);
      outer.addColorStop(0, `rgba(255, 250, 240, ${0.55 * globalAlpha})`);
      outer.addColorStop(0.6, `rgba(255, 248, 235, ${0.28 * globalAlpha})`);
      outer.addColorStop(1, "rgba(255, 245, 230, 0)");
      ctx2D.fillStyle = outer;
      ctx2D.beginPath();
      ctx2D.arc(cx, cy, radius * 1.3, 0, Math.PI * 2);
      ctx2D.fill();

      /* Crisp bright core = the "glare" center */
      ctx2D.filter = "blur(2px)";
      const core = ctx2D.createRadialGradient(cx, cy, 0, cx, cy, radius * 0.72);
      core.addColorStop(0, `rgba(255, 253, 250, ${1.0 * globalAlpha})`);
      core.addColorStop(0.6, `rgba(255, 250, 244, ${0.9 * globalAlpha})`);
      core.addColorStop(1, "rgba(255, 247, 238, 0)");
      ctx2D.fillStyle = core;
      ctx2D.beginPath();
      ctx2D.arc(cx, cy, radius * 0.72, 0, Math.PI * 2);
      ctx2D.fill();

      ctx2D.restore();
    };

    const drawScene = () => {
      const w = canvasEl.width;
      const h = canvasEl.height;

      ctx2D.fillStyle = "#000000";
      ctx2D.fillRect(0, 0, w, h);

      const globalAlpha = bridgeOpacity();
      if (globalAlpha === 0) return;

      const cx = w * 0.5;
      const cy = h * 0.34;
      const hotspotRadius = Math.min(w, h) * 0.4;

      /* Both beams aim straight at the hotspot's center */
      drawFoggyBeam({ x: w * 0.05, y: -h * 0.03 }, { x: cx, y: cy }, "255, 214, 170", globalAlpha);
      drawFoggyBeam({ x: w * 0.95, y: -h * 0.03 }, { x: cx, y: cy }, "175, 205, 255", globalAlpha);

      drawHotspot(cx, cy, hotspotRadius, globalAlpha);
    };

    class DustParticle {
      x!: number;
      y!: number;
      size!: number;
      speedY!: number;
      speedX!: number;
      brightness!: number;

      constructor() {
        this.reset();
        this.y = Math.random() * canvasEl.height;
      }

      reset() {
        this.x = Math.random() * canvasEl.width;
        this.y = canvasEl.height + 10;
        this.size = Math.random() * 1.4 + 0.4;
        this.speedY = -(Math.random() * 0.22 + 0.08);
        this.speedX = (Math.random() - 0.5) * 0.08;
        this.brightness = Math.random() * 0.5 + 0.4;
      }

      update() {
        this.x += this.speedX;
        this.y += this.speedY;
        if (this.y < -10 || this.x < 0 || this.x > canvasEl.width) {
          this.reset();
        }
      }

      draw() {
        const opacityMod = bridgeOpacity();
        if (opacityMod === 0) return;

        const dx = this.x - canvasEl.width * 0.5;
        const dy = this.y - canvasEl.height * 0.34;
        const insideOverlap = Math.hypot(dx, dy) < Math.min(canvasEl.width, canvasEl.height) * 0.42;
        const finalAlpha = insideOverlap
          ? this.brightness * opacityMod
          : this.brightness * 0.08 * opacityMod;

        ctx2D.beginPath();
        ctx2D.arc(this.x, this.y, this.size, 0, Math.PI * 2);
        ctx2D.fillStyle = `rgba(255, 255, 255, ${finalAlpha})`;
        if (insideOverlap) {
          ctx2D.shadowBlur = 4;
          ctx2D.shadowColor = "#ffffff";
        }
        ctx2D.fill();
        ctx2D.shadowBlur = 0;
      }
    }

    let particlesArray: DustParticle[] = [];
    const init = () => {
      particlesArray = [];
      for (let i = 0; i < particleCount; i++) {
        particlesArray.push(new DustParticle());
      }
    };

    const loop = () => {
      if (!running) return;
      drawScene();
      for (let i = 0; i < particlesArray.length; i++) {
        particlesArray[i].update();
        particlesArray[i].draw();
      }
      rafId = requestAnimationFrame(loop);
    };

    init();
    loop();

    const handleResize = () => resize();
    window.addEventListener("resize", handleResize);

    return () => {
      running = false;
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  return (
    <div id="stage" aria-hidden="true">
      <div id="splash-screen" ref={splashRef}>
        <canvas id="atmosphereCanvas" ref={canvasRef} />

        {/* Hidden anchor used to safely read animated opacity values inside JS */}
        <div className="lighting-control-bridge" id="lightOverlay" ref={lightOverlayRef} />

        <div className="text-halo" />

        <div className="text-container">
          <h1 className="title">Movie Clash</h1>
          <p className="subtitle">Guess a movie nobody else will guess</p>
        </div>

        <div className="sparkle">
          <svg viewBox="0 0 24 24">
            <path d="M12 0 C12.8 6.5 13.8 9.8 24 12 C13.8 14.2 12.8 17.5 12 24 C11.2 17.5 10.2 14.2 0 12 C10.2 9.8 11.2 6.5 12 0 Z" />
          </svg>
        </div>
      </div>

      <style>{`
        #stage {
          position: fixed;
          inset: 0;
          z-index: 999999;
          width: 100vw;
          height: 100vh;
          font-family: 'Times New Roman', Times, serif;
        }

        #splash-screen {
          position: absolute;
          inset: 0;
          /* faint indigo ambient tone low-center, pure black at the corners */
          background: radial-gradient(ellipse 70% 55% at 50% 68%, #14141c 0%, #000000 70%);
          z-index: 10;
          overflow: hidden;
          transition: opacity 0.6s ease-out;
        }

        /* After the lights go out the screen is pure black; this fades the
           black background into the landing page below. */
        #splash-screen.fade-out {
          opacity: 0;
          pointer-events: none;
        }

        #splash-screen canvas {
          position: absolute;
          inset: 0;
          width: 100%;
          height: 100%;
          z-index: 1;
          pointer-events: none;
        }

        /* Controls global timing/flicker synchronization. The canvas beams,
           the text halo, the text, and the sparkle icon all read this hidden
           element's computed opacity every frame, so everything stays in sync. */
        .lighting-control-bridge {
          position: absolute;
          opacity: 0;
          animation: spotlightSequence 4.2s forwards;
        }

        /* Soft blurred bright ellipse directly behind the text, sized in
           viewport-min units so it scales the same on phone and desktop. */
        .text-halo {
          position: absolute;
          top: 34%;
          left: 50%;
          transform: translate(-50%, -50%);
          width: min(88vw, 62vmin, 640px);
          height: min(40vh, 30vmin, 320px);
          background: radial-gradient(ellipse at center,
            rgba(255,255,255,0.95) 0%,
            rgba(255,250,240,0.55) 45%,
            rgba(255,245,235,0) 78%);
          filter: blur(6px);
          mix-blend-mode: screen;
          z-index: 2;
          opacity: 0;
          animation: spotlightSequence 4.2s forwards;
        }

        .text-container {
          position: absolute;
          top: 34%;
          left: 50%;
          transform: translate(-50%, -50%);
          z-index: 3;
          text-align: center;
          width: min(90vw, 640px);
          opacity: 0;
          animation: textSequence 4.2s forwards;
        }

        .title {
          color: #16141d;
          font-size: clamp(1.7rem, 5.4vmin, 2.9rem);
          letter-spacing: 0.22em;
          text-transform: uppercase;
          font-weight: 600;
          margin-bottom: 0.6em;
          white-space: nowrap;
          text-shadow: 0 1px 2px rgba(0,0,0,0.18);
        }

        .subtitle {
          font-family: Arial, sans-serif;
          color: #4b4b57;
          font-size: clamp(0.72rem, 2vmin, 0.95rem);
          letter-spacing: 0.05em;
        }

        .sparkle {
          position: absolute;
          bottom: 6%;
          right: 6%;
          width: clamp(16px, 3vmin, 26px);
          height: clamp(16px, 3vmin, 26px);
          z-index: 4;
          opacity: 0;
          animation: textSequence 4.2s forwards, twinkle 2.6s ease-in-out 4.2s infinite;
        }

        .sparkle svg {
          width: 100%;
          height: 100%;
          fill: #f5f5f5;
        }

        /* Keyframe percentages are mapped against the 4.2s total duration.
           1.2s of flicker = 28.57% of the timeline. */
        @keyframes spotlightSequence {
          0%              { opacity: 0; }
          2%              { opacity: 1; }
          6%              { opacity: 0; }
          12%             { opacity: 1; }
          16%             { opacity: 0; }
          28.57%, 100%    { opacity: 1; }
        }

        @keyframes textSequence {
          0%              { opacity: 0; }
          2%              { opacity: 1; }
          6%              { opacity: 0; }
          12%             { opacity: 1; }
          16%             { opacity: 0; }
          28.57%, 100%    { opacity: 1; }
        }

        @keyframes twinkle {
          0%, 100% { opacity: 0.6; transform: scale(1); }
          50%      { opacity: 1; transform: scale(1.15); }
        }

        /* ── Lights Off (applied at 4.2s) ──
           Every lit element swaps onto this single power-down animation:
           a brief dim, one final flash, then a rapid decay to black. The
           canvas reads the bridge's opacity each frame, so the beams dim
           with exactly the same flicker. */
        #splash-screen.lights-out .lighting-control-bridge,
        #splash-screen.lights-out .text-halo,
        #splash-screen.lights-out .text-container,
        #splash-screen.lights-out .sparkle {
          animation: lightsOut 0.9s ease-in forwards;
        }

        @keyframes lightsOut {
          0%   { opacity: 1; }
          7%   { opacity: 0.85; }
          14%  { opacity: 1; }
          20%  { opacity: 0.6; }
          30%  { opacity: 0.25; }
          45%  { opacity: 0.08; }
          100% { opacity: 0; }
        }

        /* Small phones: tighten spacing a touch */
        @media (max-width: 380px) {
          .title { letter-spacing: 0.16em; }
        }
      `}</style>
    </div>
  );
}

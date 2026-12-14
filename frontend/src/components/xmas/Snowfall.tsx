'use client';

import { useEffect, useRef } from 'react';
import { XMAS_BURST_EVENT } from '@/lib/xmas';

// "Classic A" from the approved mockup (.ralphy/xmas-snow-mockup.js).
const LAYERS = [
  { n: 30, r: [1.2, 2.4], v: [22, 38], a: 0.55 },
  { n: 20, r: [2.4, 4], v: [40, 65], a: 0.9 },
] as const;
const SWAY = 12;
const BURST_COUNT = 26;
const BURST_LIFE = 1.4;
const GRAVITY = 220;
const TAU = Math.PI * 2;
// LAYERS counts are for a phone-sized screen; bigger screens get more flakes so
// every device shows the same density (Alex: same speed and intensity everywhere).
const REF_AREA = 400 * 800;
const MAX_SCALE = 10;

type Flake = { layer: number; a: number; x: number; y: number; r: number; v: number; p: number };
type Particle = { x: number; y: number; vx: number; vy: number; r: number; life: number };

const between = ([lo, hi]: readonly [number, number]) => lo + Math.random() * (hi - lo);

/** Flakes per layer for a W×H screen, keeping the phone density. */
export function layerCounts(W: number, H: number): number[] {
  const scale = Math.min(MAX_SCALE, (W * H) / REF_AREA);
  return LAYERS.map((L) => Math.max(1, Math.round(L.n * scale)));
}

/** Full-screen snowfall canvas plus the logo snow burst. `tint` is an "r,g,b" string. */
export default function Snowfall({ tint }: { tint: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const g = canvas?.getContext('2d');
    if (!canvas || !g) return;

    let W = 0;
    let H = 0;
    let flakes: Flake[] = [];
    // Add or drop flakes per layer to keep the density after a resize/rotation.
    const fill = () => {
      layerCounts(W, H).forEach((want, layer) => {
        const L = LAYERS[layer];
        const have = flakes.filter((f) => f.layer === layer);
        if (have.length > want) {
          const drop = new Set(have.slice(want));
          flakes = flakes.filter((f) => !drop.has(f));
        }
        for (let i = have.length; i < want; i++) {
          flakes.push({ layer, a: L.a, x: Math.random() * W, y: Math.random() * H, r: between(L.r), v: between(L.v), p: Math.random() * TAU });
        }
      });
    };
    const resize = () => {
      const dpr = window.devicePixelRatio || 1;
      W = window.innerWidth;
      H = window.innerHeight;
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      fill();
    };
    resize();

    const burst: Particle[] = [];

    const onBurst = (e: Event) => {
      const { x, y } = (e as CustomEvent<{ x: number; y: number }>).detail;
      for (let i = 0; i < BURST_COUNT; i++) {
        const angle = Math.random() * TAU;
        const speed = 80 + Math.random() * 160;
        burst.push({ x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 60, r: 2 + Math.random() * 3, life: BURST_LIFE });
      }
    };

    let raf = 0;
    let last = performance.now();
    const tick = (t: number) => {
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      g.clearRect(0, 0, W, H);
      g.shadowColor = 'rgba(30,20,50,.55)';
      g.shadowBlur = 4;
      for (const f of flakes) {
        f.p += dt * 1.1;
        f.y += f.v * dt;
        f.x += Math.sin(f.p) * SWAY * dt;
        if (f.y > H + 10) {
          f.y = -10;
          f.x = Math.random() * W;
        }
        g.fillStyle = `rgba(${tint},${f.a})`;
        g.beginPath();
        g.arc(f.x, f.y, f.r, 0, TAU);
        g.fill();
      }
      for (let i = burst.length - 1; i >= 0; i--) {
        const b = burst[i];
        b.life -= dt;
        b.vy += GRAVITY * dt;
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        if (b.life <= 0) {
          burst.splice(i, 1);
          continue;
        }
        g.fillStyle = `rgba(${tint},${Math.min(1, b.life)})`;
        g.beginPath();
        g.arc(b.x, b.y, b.r, 0, TAU);
        g.fill();
      }
      raf = requestAnimationFrame(tick);
    };

    const start = () => {
      if (raf || document.hidden) return;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    };
    const stop = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };
    const onVisibility = () => (document.hidden ? stop() : start());

    start();
    window.addEventListener('resize', resize);
    window.addEventListener(XMAS_BURST_EVENT, onBurst);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      stop();
      window.removeEventListener('resize', resize);
      window.removeEventListener(XMAS_BURST_EVENT, onBurst);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [tint]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden
      data-testid="xmas-snow"
      className="pointer-events-none fixed inset-0 h-full w-full"
      style={{ zIndex: 2147483647 }}
    />
  );
}

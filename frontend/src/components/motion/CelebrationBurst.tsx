import { useEffect, useRef } from "react";

import { prefersReducedMotion } from "./useAnimatedPresence";

interface CelebrationBurstProps {
  active: boolean;
  onComplete?: () => void;
}

interface Particle {
  angle: number;
  speed: number;
  radius: number;
  color: string;
  alpha: number;
  drag: number;
  x: number;
  y: number;
}

const COLORS = ["#E6C67A", "#F3DFA2", "#22B07D", "#5CE0A8", "#D8A54E"];
const DURATION_MS = 1400;
const PARTICLE_COUNT = 32;

/**
 * Lightweight, zero-dependency canvas micro-particle burst radiating softly
 * behind the Goal Spotlight watch bezel when a goal newly reaches 100%.
 * Strictly bypassed under `prefers-reduced-motion: reduce`.
 */
export function CelebrationBurst({ active, onComplete }: CelebrationBurstProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!active) return;
    if (prefersReducedMotion()) {
      onComplete?.();
      return;
    }

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) {
      onComplete?.();
      return;
    }

    const width = 280;
    const height = 248;
    const dpr = typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = 140;
    const cy = 142;
    const particles: Particle[] = Array.from({ length: PARTICLE_COUNT }, (_, idx) => {
      const baseAngle = (idx / PARTICLE_COUNT) * Math.PI * 2;
      const jitter = ((idx * 37) % 17) * 0.015 - 0.12;
      return {
        angle: baseAngle + jitter,
        speed: 1.5 + ((idx * 29) % 10) * 0.22,
        radius: 1.7 + (idx % 3) * 0.85,
        color: COLORS[idx % COLORS.length],
        alpha: 0.92,
        drag: 0.962,
        x: cx + Math.cos(baseAngle) * 34,
        y: cy + Math.sin(baseAngle) * 34,
      };
    });

    const start = performance.now();
    let rafId = 0;

    const frame = (now: number) => {
      const elapsed = now - start;
      const progress = Math.min(1, elapsed / DURATION_MS);
      ctx.clearRect(0, 0, width, height);

      for (const p of particles) {
        p.x += Math.cos(p.angle) * p.speed;
        p.y += Math.sin(p.angle) * p.speed + 0.14;
        p.speed *= p.drag;
        const opacity = p.alpha * (1 - progress) * (1 - progress * 0.4);
        if (opacity <= 0.01) continue;
        ctx.globalAlpha = opacity;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      if (progress < 1) {
        rafId = requestAnimationFrame(frame);
      } else {
        ctx.clearRect(0, 0, width, height);
        onComplete?.();
      }
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      ctx.clearRect(0, 0, width, height);
    };
  }, [active, onComplete]);

  if (!active || prefersReducedMotion()) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-testid="celebration-burst-canvas"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}

import * as React from 'react';
import { useReducedMotion } from 'motion/react';

interface PrismAtmosphereProps {
  /** Continuous scroll energy / position passed from parent to create subtle chromatic ripple on card glides */
  scrollPos?: number;
  className?: string;
}

const GLYPHS = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz·:+';

interface Ripple {
  x: number;
  y: number;
  born: number;
  strength: number;
}

/**
 * 100% Original MIT Lightweight Prismatic Field Canvas
 * - Subtle atmospheric character-light lattice inspired by optical prism refraction
 * - Reacts delicately to pointer glides & card scrolling with chromatic dispersion waves
 * - Automatically idles to 0fps after ~2.6s of inactivity (zero GPU waste)
 * - Fully respects prefers-reduced-motion (renders one crisp calm static frame)
 */
export function PrismAtmosphere({ scrollPos = 0, className }: PrismAtmosphereProps) {
  const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const reducedMotion = useReducedMotion();
  const scrollPosRef = React.useRef(scrollPos);
  const wakeRef = React.useRef<((ripple?: Ripple) => void) | null>(null);

  React.useEffect(() => {
    const delta = Math.abs(scrollPos - scrollPosRef.current);
    scrollPosRef.current = scrollPos;
    if (delta > 0.002 && wakeRef.current) {
      wakeRef.current({
        x: 0.5 + Math.sin(scrollPos * 1.4) * 0.16,
        y: 0.52,
        born: performance.now(),
        strength: Math.min(1, 0.38 + delta * 1.6),
      });
    }
  }, [scrollPos]);

  React.useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let width = 0;
    let height = 0;
    let cols = 0;
    let rows = 0;
    let cellW = 16;
    let cellH = 22;
    let grid: string[] = [];
    let lastActiveAt = performance.now();
    let pointer = { x: -10, y: -10, active: false };
    const ripples: Ripple[] = [];

    const readTheme = () => document.documentElement.dataset.theme || 'liquid-glass';

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.max(1, Math.floor(width * dpr));
      canvas.height = Math.max(1, Math.floor(height * dpr));
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      cellW = 15;
      cellH = 22;
      cols = Math.ceil(width / cellW) + 1;
      rows = Math.ceil(height / cellH) + 1;
      grid = new Array(cols * rows);
      // Deterministic pleasant glyph field (no jittery flicker)
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const h = Math.imul(r * 73856093 ^ c * 19349663, 2654435761) >>> 0;
          grid[r * cols + c] = GLYPHS[h % GLYPHS.length];
        }
      }
      renderFrame(performance.now());
    };

    const renderFrame = (now: number) => {
      ctx.clearRect(0, 0, width, height);
      const theme = readTheme();
      const isDark = theme === 'starry-obsidian';
      const isWarm = theme === 'warm-paper';

      // Prune finished ripples
      while (ripples.length > 0 && now - ripples[0].born > 2200) {
        ripples.shift();
      }

      // Soft ambient prism sheen bands
      const t = reducedMotion ? 0 : now * 0.00035;
      const g1 = ctx.createRadialGradient(
        width * (0.28 + Math.sin(t) * 0.05),
        height * 0.24,
        20,
        width * 0.3,
        height * 0.3,
        width * 0.56
      );
      if (isDark) {
        g1.addColorStop(0, 'rgba(96, 165, 250, 0.14)');
        g1.addColorStop(0.5, 'rgba(139, 92, 246, 0.07)');
        g1.addColorStop(1, 'rgba(7, 9, 17, 0)');
      } else if (isWarm) {
        g1.addColorStop(0, 'rgba(217, 119, 6, 0.08)');
        g1.addColorStop(0.55, 'rgba(194, 65, 12, 0.04)');
        g1.addColorStop(1, 'rgba(245, 241, 232, 0)');
      } else {
        g1.addColorStop(0, 'rgba(125, 185, 255, 0.16)');
        g1.addColorStop(0.5, 'rgba(167, 139, 250, 0.08)');
        g1.addColorStop(1, 'rgba(236, 242, 250, 0)');
      }
      ctx.fillStyle = g1;
      ctx.fillRect(0, 0, width, height);

      // Subtle optical glyph lattice (very quiet in center behind active card, luminous around edges & wave fronts)
      ctx.font = '500 11px "JetBrains Mono", "Cascadia Mono", Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const baseAlpha = isDark ? 0.075 : isWarm ? 0.065 : 0.095;
      const px = pointer.x;
      const py = pointer.y;
      const phaseShift = scrollPosRef.current * 0.65;

      for (let r = 0; r < rows; r++) {
        const y = r * cellH + cellH * 0.5;
        const ny = y / Math.max(1, height);
        for (let c = 0; c < cols; c++) {
          const x = c * cellW + cellW * 0.5;
          const nx = x / Math.max(1, width);

          // Gentle low-frequency interference wave
          const wave =
            Math.sin(nx * 5.2 + t * 1.4 + phaseShift) * 0.5 +
            Math.cos(ny * 4.6 - t * 1.1 + nx * 2.1) * 0.5;

          // Pointer proximity & chromatic ripples
          let energy = 0;
          let hueMix = 0;
          if (pointer.active) {
            const dx = x - px;
            const dy = y - py;
            const dist = Math.hypot(dx, dy);
            if (dist < 220) {
              const pFalloff = Math.pow(1 - dist / 220, 2);
              energy += pFalloff * 0.85;
              hueMix += (dx / 220) * pFalloff;
            }
          }

          for (let i = 0; i < ripples.length; i++) {
            const rp = ripples[i];
            const age = (now - rp.born) / 1000;
            const radius = age * 460;
            const d = Math.hypot(x - rp.x * width, y - rp.y * height);
            const band = Math.exp(-Math.pow((d - radius) / 68, 2));
            const decay = Math.max(0, 1 - age / 2.2) * rp.strength;
            if (band * decay > 0.01) {
              energy += band * decay * 0.9;
              hueMix += ((d - radius) / 68) * band * decay;
            }
          }

          // Keep center behind main showcase card ultra-clean & subtle
          const centerDist = Math.hypot((nx - 0.5) * 1.35, (ny - 0.48) * 1.25);
          const centerDamp = Math.min(1, 0.35 + centerDist * 0.95);
          const alpha = Math.min(
            isDark ? 0.52 : 0.48,
            (baseAlpha * (0.55 + (wave + 1) * 0.42) + energy * 0.36) * centerDamp
          );
          if (alpha < 0.025) continue;

          if (energy > 0.14) {
            // Subtle prism chromatic dispersion: cobalt / indigo / warm coral shimmer
            if (hueMix > 0.16) {
              ctx.fillStyle = isDark
                ? `rgba(244, 140, 114, ${alpha.toFixed(3)})`
                : `rgba(217, 108, 72, ${alpha.toFixed(3)})`;
            } else if (hueMix < -0.16) {
              ctx.fillStyle = isDark
                ? `rgba(125, 166, 255, ${alpha.toFixed(3)})`
                : `rgba(37, 99, 235, ${alpha.toFixed(3)})`;
            } else {
              ctx.fillStyle = isDark
                ? `rgba(167, 139, 250, ${alpha.toFixed(3)})`
                : `rgba(99, 102, 241, ${alpha.toFixed(3)})`;
            }
          } else {
            ctx.fillStyle = isDark
              ? `rgba(168, 194, 255, ${alpha.toFixed(3)})`
              : isWarm
                ? `rgba(138, 129, 117, ${alpha.toFixed(3)})`
                : `rgba(100, 124, 168, ${alpha.toFixed(3)})`;
          }

          ctx.fillText(grid[r * cols + c], x, y);
        }
      }
    };

    const tick = (now: number) => {
      renderFrame(now);
      if (reducedMotion) {
        rafId = 0;
        return;
      }
      const idleMs = now - lastActiveAt;
      if (idleMs > 2800 && ripples.length === 0) {
        rafId = 0;
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    const wake = (ripple?: Ripple) => {
      lastActiveAt = performance.now();
      if (ripple && !reducedMotion) {
        ripples.push(ripple);
        if (ripples.length > 5) ripples.shift();
      }
      if (!rafId) {
        rafId = requestAnimationFrame(tick);
      }
    };
    wakeRef.current = wake;

    const onMove = (e: PointerEvent) => {
      pointer = { x: e.clientX, y: e.clientY, active: true };
      wake();
    };
    const onDown = (e: PointerEvent) => {
      wake({
        x: e.clientX / Math.max(1, width),
        y: e.clientY / Math.max(1, height),
        born: performance.now(),
        strength: 0.72,
      });
    };
    const onLeave = () => {
      pointer.active = false;
    };

    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointerleave', onLeave, { passive: true });

    // Re-render when theme attribute switches
    const mo = new MutationObserver(() => wake());
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      wakeRef.current = null;
      mo.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerleave', onLeave);
    };
  }, [reducedMotion]);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={className || 'pointer-events-none fixed inset-0 z-0'}
    />
  );
}

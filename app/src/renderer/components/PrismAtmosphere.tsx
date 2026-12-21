import * as React from 'react';
import { useReducedMotion } from 'motion/react';

export interface PrismAtmosphereHandle {
  pulse: (scrollPos: number, velocity?: number) => void;
  burst: (normX?: number, normY?: number, mega?: boolean) => void;
  triggerEasterEgg: (normX?: number, normY?: number) => boolean;
}

interface PrismAtmosphereProps {
  /** Optional legacy scroll position prop (prefer imperative ref.pulse for zero re-renders at 120Hz) */
  scrollPos?: number;
  className?: string;
  /** Disable canvas completely in Basic FX mode (0% CPU/GPU) */
  disabled?: boolean;
  /** Pause canvas rAF loop while covered by modals/cinema drawer (efficient-background-processing) */
  paused?: boolean;
  onEasterEggTriggered?: (active: boolean) => void;
}

const GLYPHS = '0123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz·:+';
const STAR_GLYPHS = '✦✧⋆★◈◇⊹✵✺·';

interface Ripple {
  x: number;
  y: number;
  born: number;
  strength: number;
  speed: number;
  band: number;
  life: number;
  rainbow?: boolean;
}

interface StarParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  born: number;
  life: number;
  size: number;
  hue: number;
  glyph: string;
}

/**
 * 100% Original MIT Optical Prismatic Field Canvas
 * - Wide, luminous chromatic dispersion waves (primary + harmonic ring + soft radial refraction halo)
 * - Reacts to pointer glides, clicks & 120Hz deck scrolling via imperative ref (0 React re-renders)
 * - Hidden Easter Egg: Triple-click empty background or press 'P' to trigger "Prismatic Aurora Resonance"
 * - Auto-idles to 0fps after inactivity; fully respects prefers-reduced-motion
 */
export const PrismAtmosphere = React.memo(
  React.forwardRef<PrismAtmosphereHandle, PrismAtmosphereProps>(function PrismAtmosphere(
    { scrollPos = 0, className, disabled = false, paused = false, onEasterEggTriggered },
    ref
  ) {
    const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
    const reducedMotion = useReducedMotion();
    const scrollPosRef = React.useRef(scrollPos);
    const pausedRef = React.useRef(paused);
    pausedRef.current = paused;
    const wakeRef = React.useRef<((ripple?: Ripple) => void) | null>(null);
    const easterEggFnRef = React.useRef<((nx?: number, ny?: number) => boolean) | null>(null);
    const lastRippleAtRef = React.useRef(0);
    const onEasterEggRef = React.useRef(onEasterEggTriggered);
    onEasterEggRef.current = onEasterEggTriggered;

    const triggerPulse = React.useCallback((nextPos: number, velocity = 0) => {
      const delta = Math.abs(nextPos - scrollPosRef.current);
      scrollPosRef.current = nextPos;
      if (delta <= 0.002 || !wakeRef.current) return;
      const now = performance.now();
      if (now - lastRippleAtRef.current > 130) {
        lastRippleAtRef.current = now;
        const dirShift = Math.max(-0.24, Math.min(0.24, -velocity * 0.045));
        const energyBoost = Math.min(0.55, Math.abs(velocity) * 0.09);
        wakeRef.current({
          x: 0.5 + dirShift + Math.sin(nextPos * 1.25) * 0.14,
          y: 0.5,
          born: now,
          strength: Math.min(1.15, 0.52 + delta * 1.5 + energyBoost),
          speed: 580 + energyBoost * 240,
          band: 138,
          life: 3.0,
        });
      } else {
        wakeRef.current();
      }
    }, []);

    const triggerBurst = React.useCallback((normX = 0.5, normY = 0.5, mega = false) => {
      if (!wakeRef.current) return;
      const now = performance.now();
      wakeRef.current({
        x: normX,
        y: normY,
        born: now,
        strength: mega ? 1.35 : 0.95,
        speed: mega ? 760 : 640,
        band: mega ? 190 : 148,
        life: mega ? 3.8 : 3.1,
        rainbow: mega,
      });
    }, []);

    const triggerEasterEgg = React.useCallback((normX = 0.5, normY = 0.5) => {
      return easterEggFnRef.current ? easterEggFnRef.current(normX, normY) : false;
    }, []);

    React.useImperativeHandle(
      ref,
      () => ({
        pulse: triggerPulse,
        burst: triggerBurst,
        triggerEasterEgg,
      }),
      [triggerPulse, triggerBurst, triggerEasterEgg]
    );

    React.useEffect(() => {
      triggerPulse(scrollPos, 0);
    }, [scrollPos, triggerPulse]);

    React.useEffect(() => {
      if (disabled) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      let rafId = 0;
      const eggTimers: number[] = [];
      let width = 0;
      let height = 0;
      let cols = 0;
      let rows = 0;
      let cellW = 32;
      let cellH = 38;
      let grid: string[] = [];
      let starGrid: string[] = [];
      let lastActiveAt = performance.now();
      let lastRenderAt = 0;
      let lastPointerWakeAt = 0;
      let pointer = { x: -10, y: -10, active: false };
      let auroraUntil = 0;
      const ripples: Ripple[] = [];
      const particles: StarParticle[] = [];

      // Pre-quantized RGBA strings (16 alpha buckets) to avoid 2000+ template allocations per frame
      const makeAlphaRamp = (rgb: string) =>
        Array.from({ length: 16 }, (_, i) => `rgba(${rgb}, ${((i + 1) / 16 * 0.66).toFixed(3)})`);
      const PAL = {
        darkBase: makeAlphaRamp('168, 194, 255'),
        warmBase: makeAlphaRamp('138, 129, 117'),
        lightBase: makeAlphaRamp('100, 124, 168'),
        darkWarm: makeAlphaRamp('251, 146, 120'),
        lightWarm: makeAlphaRamp('234, 88, 12'),
        darkCool: makeAlphaRamp('110, 185, 255'),
        lightCool: makeAlphaRamp('14, 165, 233'),
        darkMid: makeAlphaRamp('192, 132, 252'),
        lightMid: makeAlphaRamp('124, 58, 237'),
      };

      const readTheme = () => document.documentElement.dataset.theme || 'liquid-glass';

      const resize = () => {
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        width = window.innerWidth;
        height = window.innerHeight;
        canvas.width = Math.max(1, Math.floor(width * dpr));
        canvas.height = Math.max(1, Math.floor(height * dpr));
        canvas.style.width = `${width}px`;
        canvas.style.height = `${height}px`;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        cellW = 32;
        cellH = 38;
        cols = Math.ceil(width / cellW) + 1;
        rows = Math.ceil(height / cellH) + 1;
        grid = new Array(cols * rows);
        starGrid = new Array(cols * rows);
        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const h = Math.imul((r * 73856093) ^ (c * 19349663), 2654435761) >>> 0;
            const idx = r * cols + c;
            grid[idx] = GLYPHS[h % GLYPHS.length];
            starGrid[idx] = STAR_GLYPHS[h % STAR_GLYPHS.length];
          }
        }
        renderFrame(performance.now());
      };

      const renderFrame = (now: number) => {
        ctx.clearRect(0, 0, width, height);
        const theme = readTheme();
        const isDark = theme === 'starry-obsidian';
        const isWarm = theme === 'warm-paper';

        // Prune expired ripples & particles
        while (ripples.length > 0 && (now - ripples[0].born) / 1000 > ripples[0].life) {
          ripples.shift();
        }
        for (let i = particles.length - 1; i >= 0; i--) {
          if ((now - particles[i].born) / 1000 > particles[i].life) {
            particles.splice(i, 1);
          }
        }

        const auroraRemaining = Math.max(0, (auroraUntil - now) / 1000);
        const auroraFactor = reducedMotion ? 0 : Math.min(1, auroraRemaining / 1.4);

        // Soft ambient prism sheen bands
        const t = reducedMotion ? 0 : now * 0.00038;
        const g1 = ctx.createRadialGradient(
          width * (0.28 + Math.sin(t) * 0.06),
          height * 0.24,
          24,
          width * 0.3,
          height * 0.3,
          width * 0.62
        );
        if (isDark) {
          g1.addColorStop(0, `rgba(96, 165, 250, ${(0.15 + auroraFactor * 0.14).toFixed(3)})`);
          g1.addColorStop(0.5, `rgba(167, 139, 250, ${(0.08 + auroraFactor * 0.11).toFixed(3)})`);
          g1.addColorStop(1, 'rgba(7, 9, 17, 0)');
        } else if (isWarm) {
          g1.addColorStop(0, `rgba(217, 119, 6, ${(0.085 + auroraFactor * 0.1).toFixed(3)})`);
          g1.addColorStop(0.55, `rgba(244, 114, 182, ${(0.035 + auroraFactor * 0.085).toFixed(3)})`);
          g1.addColorStop(1, 'rgba(245, 241, 232, 0)');
        } else {
          g1.addColorStop(0, `rgba(96, 165, 250, ${(0.17 + auroraFactor * 0.13).toFixed(3)})`);
          g1.addColorStop(0.5, `rgba(192, 132, 252, ${(0.09 + auroraFactor * 0.1).toFixed(3)})`);
          g1.addColorStop(1, 'rgba(236, 242, 250, 0)');
        }
        ctx.fillStyle = g1;
        ctx.fillRect(0, 0, width, height);

        // Luminous large-scale optical refraction halo rings behind the glyph lattice
        if (!reducedMotion && ripples.length > 0) {
          for (let i = 0; i < ripples.length; i++) {
            const rp = ripples[i];
            const age = (now - rp.born) / 1000;
            const progress = age / rp.life;
            if (progress < 0 || progress >= 1) continue;
            const decay = Math.pow(1 - progress, 1.45) * rp.strength;
            const radius = Math.max(12, age * rp.speed);
            const innerR = Math.max(0, radius - rp.band * 1.15);
            const outerR = radius + rp.band * 1.25;
            const cx = rp.x * width;
            const cy = rp.y * height;

            const ringGrad = ctx.createRadialGradient(cx, cy, innerR, cx, cy, outerR);
            const aMid = Math.min(isDark ? 0.24 : 0.16, decay * (rp.rainbow ? 0.2 : 0.12));
            const aEdge = aMid * 0.55;
            ringGrad.addColorStop(0, 'rgba(56, 189, 248, 0)');
            if (rp.rainbow) {
              ringGrad.addColorStop(0.28, `rgba(56, 189, 248, ${aEdge.toFixed(3)})`);
              ringGrad.addColorStop(0.5, `rgba(168, 85, 247, ${aMid.toFixed(3)})`);
              ringGrad.addColorStop(0.7, `rgba(244, 114, 182, ${aMid.toFixed(3)})`);
              ringGrad.addColorStop(0.86, `rgba(251, 191, 36, ${aEdge.toFixed(3)})`);
            } else if (isWarm) {
              ringGrad.addColorStop(0.32, `rgba(251, 146, 60, ${aEdge.toFixed(3)})`);
              ringGrad.addColorStop(0.54, `rgba(244, 114, 182, ${aMid.toFixed(3)})`);
              ringGrad.addColorStop(0.76, `rgba(56, 189, 248, ${aEdge.toFixed(3)})`);
            } else {
              ringGrad.addColorStop(0.3, `rgba(56, 189, 248, ${aEdge.toFixed(3)})`);
              ringGrad.addColorStop(0.52, `rgba(129, 140, 248, ${aMid.toFixed(3)})`);
              ringGrad.addColorStop(0.76, `rgba(244, 114, 182, ${aEdge.toFixed(3)})`);
            }
            ringGrad.addColorStop(1, 'rgba(244, 114, 182, 0)');

            ctx.fillStyle = ringGrad;
            ctx.fillRect(0, 0, width, height);
          }
        }

        // Optical glyph lattice
        ctx.font = '500 11px "JetBrains Mono", "Cascadia Mono", Consolas, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';

        const baseAlpha = isDark ? 0.072 : isWarm ? 0.062 : 0.092;
        const px = pointer.x;
        const py = pointer.y;
        const phaseShift = scrollPosRef.current * 0.62;

        // Precompute active ripple parameters outside inner grid loop
        const activeRipples = ripples.map((rp) => {
          const age = (now - rp.born) / 1000;
          const progress = Math.max(0, Math.min(1, age / rp.life));
          return {
            cx: rp.x * width,
            cy: rp.y * height,
            radius: age * rp.speed,
            radius2: Math.max(0, age * rp.speed - rp.band * 0.92),
            band: rp.band,
            decay: Math.pow(1 - progress, 1.35) * rp.strength,
            rainbow: Boolean(rp.rainbow),
          };
        });

        for (let r = 0; r < rows; r++) {
          const y = r * cellH + cellH * 0.5;
          const ny = y / Math.max(1, height);
          for (let c = 0; c < cols; c++) {
            const x = c * cellW + cellW * 0.5;
            const nx = x / Math.max(1, width);

            const wave =
              Math.sin(nx * 4.8 + t * 1.45 + phaseShift) * 0.5 +
              Math.cos(ny * 4.2 - t * 1.15 + nx * 2.0) * 0.5;

            let energy = 0;
            let hueMix = 0;
            let rainbowEnergy = auroraFactor * 0.42;

            if (pointer.active) {
              const dx = x - px;
              const dy = y - py;
              const distSq = dx * dx + dy * dy;
              if (distSq < 67600) {
                // 260px generous pointer light field
                const dist = Math.sqrt(distSq);
                const pFalloff = Math.pow(1 - dist / 260, 2);
                energy += pFalloff * 0.88;
                hueMix += (dx / 260) * pFalloff;
              }
            }

            for (let i = 0; i < activeRipples.length; i++) {
              const rp = activeRipples[i];
              if (rp.decay <= 0.01) continue;
              const d = Math.hypot(x - rp.cx, y - rp.cy);
              const delta1 = d - rp.radius;
              if (Math.abs(delta1) < rp.band * 2.3) {
                const band1 = Math.exp(-Math.pow(delta1 / rp.band, 2));
                const contrib = band1 * rp.decay * 1.08;
                if (contrib > 0.012) {
                  energy += contrib;
                  hueMix += (delta1 / rp.band) * contrib;
                  if (rp.rainbow) rainbowEnergy += contrib;
                }
              }
              // Secondary harmonic echo ring trailing slightly behind primary wave
              if (rp.radius2 > 20) {
                const delta2 = d - rp.radius2;
                if (Math.abs(delta2) < rp.band * 1.4) {
                  const band2 = Math.exp(-Math.pow(delta2 / (rp.band * 0.62), 2));
                  const contrib2 = band2 * rp.decay * 0.48;
                  if (contrib2 > 0.012) {
                    energy += contrib2;
                    hueMix -= (delta2 / rp.band) * contrib2;
                    if (rp.rainbow) rainbowEnergy += contrib2;
                  }
                }
              }
            }

            // Keep center behind showcase card subtle while letting outer waves shine generously
            const centerDist = Math.hypot((nx - 0.5) * 1.32, (ny - 0.48) * 1.22);
            const centerDamp = Math.min(1, 0.34 + centerDist * 0.92);
            const alpha = Math.min(
              isDark ? 0.66 : 0.58,
              (baseAlpha * (0.55 + (wave + 1) * 0.42) + energy * 0.42 + auroraFactor * 0.08) * centerDamp
            );
            if (alpha < 0.038) continue;

            const bucket = Math.min(15, Math.max(0, Math.floor((alpha / 0.66) * 15)));
            if (rainbowEnergy > 0.22) {
              const hue = ((nx * 240 + ny * 120 + now * 0.09 + energy * 95) % 360) | 0;
              ctx.fillStyle = `hsla(${hue}, ${isDark ? 92 : 82}%, ${isDark ? 72 : 56}%, ${alpha.toFixed(2)})`;
            } else if (energy > 0.12) {
              if (hueMix > 0.16) {
                ctx.fillStyle = (isDark ? PAL.darkWarm : PAL.lightWarm)[bucket];
              } else if (hueMix < -0.16) {
                ctx.fillStyle = (isDark ? PAL.darkCool : PAL.lightCool)[bucket];
              } else {
                ctx.fillStyle = (isDark ? PAL.darkMid : PAL.lightMid)[bucket];
              }
            } else {
              ctx.fillStyle = (isDark ? PAL.darkBase : isWarm ? PAL.warmBase : PAL.lightBase)[bucket];
            }

            const idx = r * cols + c;
            const useStar = rainbowEnergy > 0.34 || (auroraFactor > 0.3 && ((r + c) & 3) === 0);
            ctx.fillText(useStar ? starGrid[idx] : grid[idx], x, y);
          }
        }

        // Easter-Egg Floating Starburst Particles
        if (!reducedMotion && particles.length > 0) {
          for (let i = 0; i < particles.length; i++) {
            const pt = particles[i];
            const age = (now - pt.born) / 1000;
            const p = age / pt.life;
            if (p < 0 || p >= 1) continue;
            const easeOut = 1 - Math.pow(1 - p, 2.2);
            const x = pt.x + pt.vx * easeOut * pt.life;
            const y = pt.y + pt.vy * easeOut * pt.life + 18 * p * p;
            const fade = p < 0.14 ? p / 0.14 : Math.pow(1 - (p - 0.14) / 0.86, 1.5);
            ctx.font = `600 ${Math.round(pt.size)}px "Segoe UI Symbol", sans-serif`;
            ctx.fillStyle = `hsla(${pt.hue}, ${isDark ? 95 : 85}%, ${isDark ? 76 : 56}%, ${(fade * 0.92).toFixed(3)})`;
            ctx.fillText(pt.glyph, x, y);
          }
        }
      };

      const tick = (now: number) => {
        if (pausedRef.current || document.hidden) {
          rafId = 0;
          return;
        }
        // Throttle idle/pointer-only frames to ~30fps; keep active ripple/particle bursts smooth at 60fps
        const hasActiveBurst = ripples.length > 0 || particles.length > 0 || now < auroraUntil;
        const minInterval = hasActiveBurst ? 16 : 34;
        if (now - lastRenderAt >= minInterval) {
          lastRenderAt = now;
          renderFrame(now);
        }
        if (reducedMotion) {
          rafId = 0;
          return;
        }
        const idleMs = now - lastActiveAt;
        if (idleMs > 1600 && !hasActiveBurst) {
          rafId = 0;
          return;
        }
        rafId = requestAnimationFrame(tick);
      };

      const wake = (ripple?: Ripple) => {
        if (pausedRef.current || document.hidden) return;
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

      const fireEasterEgg = (normX = 0.5, normY = 0.5) => {
        const now = performance.now();
        auroraUntil = now + (reducedMotion ? 1600 : 4800);
        if (!reducedMotion) {
          // Layered triple full-spectrum prism waves
          const baseWaves: Array<{ delay: number; speed: number; band: number; life: number }> = [
            { delay: 0, speed: 780, band: 210, life: 3.9 },
            { delay: 190, speed: 660, band: 175, life: 3.6 },
            { delay: 380, speed: 560, band: 150, life: 3.3 },
          ];
          baseWaves.forEach((w) => {
            const tid = window.setTimeout(() => {
              wake({
                x: normX,
                y: normY,
                born: performance.now(),
                strength: 1.4,
                speed: w.speed,
                band: w.band,
                life: w.life,
                rainbow: true,
              });
            }, w.delay);
            eggTimers.push(tid);
          });

          // 28 prismatic stardust particles blossoming smoothly outward
          const cx = normX * width;
          const cy = normY * height;
          for (let i = 0; i < 28; i++) {
            const angle = (Math.PI * 2 * i) / 28 + (Math.random() - 0.5) * 0.25;
            const speed = 95 + Math.random() * 220;
            particles.push({
              x: cx,
              y: cy,
              vx: Math.cos(angle) * speed,
              vy: Math.sin(angle) * speed - 20,
              born: now,
              life: 1.5 + Math.random() * 1.4,
              size: 11 + Math.random() * 9,
              hue: (i * 15 + Math.random() * 35) % 360,
              glyph: STAR_GLYPHS[i % STAR_GLYPHS.length],
            });
          }
          if (particles.length > 64) particles.splice(0, particles.length - 64);
        }
        wake();
        onEasterEggRef.current?.(true);
        return true;
      };
      easterEggFnRef.current = fireEasterEgg;

      const onMove = (e: PointerEvent) => {
        pointer = { x: e.clientX, y: e.clientY, active: true };
        const now = performance.now();
        if (now - lastPointerWakeAt > 45) {
          lastPointerWakeAt = now;
          wake();
        }
      };
      const onDown = (e: PointerEvent) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest?.('button, a, input, select, article, header, [role="slider"]')) return;
        const nx = e.clientX / Math.max(1, width);
        const ny = e.clientY / Math.max(1, height);
        wake({
          x: nx,
          y: ny,
          born: performance.now(),
          strength: 0.92,
          speed: 640,
          band: 155,
          life: 3.1,
        });
      };
      const onLeave = () => {
        pointer.active = false;
      };
      const onVis = () => {
        if (document.hidden) {
          if (rafId) {
            cancelAnimationFrame(rafId);
            rafId = 0;
          }
        } else if (!pausedRef.current) {
          wake();
        }
      };

      resize();
      window.addEventListener('resize', resize);
      window.addEventListener('pointermove', onMove, { passive: true });
      window.addEventListener('pointerdown', onDown, { passive: true });
      window.addEventListener('pointerleave', onLeave, { passive: true });
      document.addEventListener('visibilitychange', onVis);

      const mo = new MutationObserver(() => wake());
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

      return () => {
        if (rafId) cancelAnimationFrame(rafId);
        while (eggTimers.length) {
          const tid = eggTimers.pop();
          if (tid !== undefined) window.clearTimeout(tid);
        }
        wakeRef.current = null;
        easterEggFnRef.current = null;
        mo.disconnect();
        window.removeEventListener('resize', resize);
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerdown', onDown);
        window.removeEventListener('pointerleave', onLeave);
        document.removeEventListener('visibilitychange', onVis);
      };
    }, [reducedMotion, disabled]);

    React.useEffect(() => {
      if (!paused && !disabled) {
        wakeRef.current?.();
      }
    }, [paused, disabled]);

    if (disabled) {
      return null;
    }

    return (
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className={className || 'pointer-events-none fixed inset-0 z-0'}
      />
    );
  })
);

import * as React from 'react';

export interface ParticleRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface CinemaParticleTrigger {
  mode: 'open' | 'close';
  rect?: ParticleRect | null;
  accentHex?: string;
  isDark?: boolean;
}

export interface CinemaParticleHandle {
  trigger: (opts: CinemaParticleTrigger) => void;
  clear: () => void;
}

interface GlowParticle {
  // Position endpoints or physics state
  mode: 'open' | 'close';
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  ctrlX: number;
  ctrlY: number;
  vx: number;
  vy: number;
  curlPhase: number;
  curlFreq: number;
  curlAmp: number;
  born: number;
  delay: number;
  life: number;
  size: number;
  spriteIdx: number;
  isSparkle: boolean;
  rotation: number;
  rotSpeed: number;
  peakAlpha: number;
}

interface EdgePulse {
  mode: 'open' | 'close';
  rect: ParticleRect;
  born: number;
  life: number;
  accentHex: string;
}

const SPECTRAL_LIGHT = [
  '#0EA5E9', // Apple Cyan
  '#3B82F6', // Sapphire
  '#8B5CF6', // Iris Violet
  '#EC4899', // Harmony Rose
  '#F43F5E', // Coral Magenta
  '#F59E0B', // Solar Gold
  '#10B981', // Prism Mint
];

const SPECTRAL_DARK = [
  '#38BDF8',
  '#60A5FA',
  '#A78BFA',
  '#F472B6',
  '#FB7185',
  '#FBBF24',
  '#34D399',
];

function computeDefaultCinemaRect(): ParticleRect {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.min(1480, vw * 0.95);
  const height = Math.min(vh * 0.92, 940);
  return {
    left: (vw - width) * 0.5,
    top: (vh - height) * 0.5,
    width,
    height,
  };
}

function buildGlowSprite(hex: string, isDark: boolean): HTMLCanvasElement {
  const size = 28;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  if (!g) return c;
  const half = size * 0.5;
  const grad = g.createRadialGradient(half, half, 0, half, half, half);
  if (isDark) {
    grad.addColorStop(0, '#FFFFFF');
    grad.addColorStop(0.26, hex);
    grad.addColorStop(0.62, `${hex}AA`);
    grad.addColorStop(1, `${hex}00`);
  } else {
    grad.addColorStop(0, '#FFFFFF');
    grad.addColorStop(0.16, hex);
    grad.addColorStop(0.52, `${hex}E6`);
    grad.addColorStop(0.82, `${hex}55`);
    grad.addColorStop(1, `${hex}00`);
  }
  g.fillStyle = grad;
  g.beginPath();
  g.arc(half, half, half, 0, Math.PI * 2);
  g.fill();
  return c;
}

function drawFourPointSparkle(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  rot: number,
  color: string,
  alpha: number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.beginPath();
  const inner = r * 0.28;
  for (let i = 0; i < 8; i++) {
    const rad = i % 2 === 0 ? r : inner;
    const ang = (i * Math.PI) / 4;
    const px = Math.cos(ang) * rad;
    const py = Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * Apple iOS / HarmonyOS-Inspired Dual-Pane Colorful Particle Coalesce & Dissolve Engine
 * - Open ('open'): ~380 iridescent micro-particles swirl inward to materialize the dual-pane cinema studio.
 * - Close ('close'): ~480 luminous particles sweep off the cinema frame along a diagonal wavefront & dissolve away.
 * - Pre-baked 28×28 offscreen glow sprites => <2ms per frame at 60/120fps; completely unmounts/idles at 0% CPU when done.
 * - Respects prefers-reduced-motion automatically.
 */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface CinemaParticleFieldProps {}

export const CinemaParticleField = React.memo(
  React.forwardRef<CinemaParticleHandle, CinemaParticleFieldProps>(function CinemaParticleField(_props, ref) {
    const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
    const rafRef = React.useRef<number>(0);
    const particlesRef = React.useRef<GlowParticle[]>([]);
    const pulsesRef = React.useRef<EdgePulse[]>([]);
    const paletteRef = React.useRef<{ colors: string[]; sprites: HTMLCanvasElement[]; isDark: boolean }>({
      colors: [],
      sprites: [],
      isDark: false,
    });
    const [active, setActive] = React.useState(false);

    const stopLoop = React.useCallback(() => {
      if (rafRef.current) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
      particlesRef.current = [];
      pulsesRef.current = [];
      setActive(false);
    }, []);

    const ensureSprites = React.useCallback((accentHex: string | undefined, isDark: boolean) => {
      const base = isDark ? SPECTRAL_DARK : SPECTRAL_LIGHT;
      const colors = accentHex ? [accentHex, accentHex, ...base] : base;
      const prev = paletteRef.current;
      if (
        prev.isDark === isDark &&
        prev.colors.length === colors.length &&
        prev.colors[0] === colors[0] &&
        prev.sprites.length === colors.length
      ) {
        return prev;
      }
      const sprites = colors.map((hex) => buildGlowSprite(hex, isDark));
      paletteRef.current = { colors, sprites, isDark };
      return paletteRef.current;
    }, []);

    const runLoop = React.useCallback(() => {
      if (rafRef.current) return;

      const step = (now: number) => {
        const canvas = canvasRef.current;
        if (!canvas) {
          rafRef.current = 0;
          return;
        }
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          rafRef.current = 0;
          return;
        }

        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        const targetW = Math.max(1, Math.floor(vw * dpr));
        const targetH = Math.max(1, Math.floor(vh * dpr));
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
          canvas.style.width = `${vw}px`;
          canvas.style.height = `${vh}px`;
        }

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, vw, vh);

        const { sprites, colors, isDark } = paletteRef.current;
        const particles = particlesRef.current;
        const pulses = pulsesRef.current;

        // 1. Soft iridescent perimeter pulse ring during coalesce/dissolve
        for (let i = pulses.length - 1; i >= 0; i--) {
          const pl = pulses[i];
          const p = (now - pl.born) / pl.life;
          if (p >= 1) {
            pulses.splice(i, 1);
            continue;
          }
          if (p < 0) continue;
          const r = pl.rect;
          const ease = 1 - Math.pow(1 - p, 2.4);
          const inset = pl.mode === 'open' ? (1 - ease) * -28 : ease * 18;
          const alpha =
            pl.mode === 'open'
              ? Math.sin(p * Math.PI) * (isDark ? 0.55 : 0.44)
              : Math.pow(1 - p, 1.6) * (isDark ? 0.42 : 0.34);
          if (alpha > 0.01) {
            ctx.save();
            ctx.globalAlpha = alpha;
            const grad = ctx.createLinearGradient(r.left, r.top, r.left + r.width, r.top + r.height);
            grad.addColorStop(0, '#38BDF8');
            grad.addColorStop(0.35, pl.accentHex || '#A78BFA');
            grad.addColorStop(0.7, '#F472B6');
            grad.addColorStop(1, '#FBBF24');
            ctx.strokeStyle = grad;
            ctx.lineWidth = pl.mode === 'open' ? 2.4 * (1 - p * 0.4) : 1.8;
            const rx = r.left + inset;
            const ry = r.top + inset;
            const rw = Math.max(10, r.width - inset * 2);
            const rh = Math.max(10, r.height - inset * 2);
            ctx.beginPath();
            ctx.roundRect(rx, ry, rw, rh, 22);
            ctx.stroke();
            ctx.restore();
          }
        }

        // 2. Render particles (additive bloom in dark mode; vivid luminous chroma in light mode)
        ctx.save();
        ctx.globalCompositeOperation = isDark ? 'lighter' : 'source-over';

        for (let i = particles.length - 1; i >= 0; i--) {
          const pt = particles[i];
          const elapsed = now - pt.born - pt.delay;
          if (elapsed < 0) {
            // For close mode, show subtle sparkling ember on the frame just before wavefront hits
            if (pt.mode === 'close' && elapsed > -65) {
              const pre = 1 + elapsed / 65;
              const sprite = sprites[pt.spriteIdx % sprites.length];
              if (sprite) {
                const sz = pt.size * (0.65 + pre * 0.45);
                ctx.globalAlpha = pre * 0.55;
                ctx.drawImage(sprite, pt.sx - sz * 0.5, pt.sy - sz * 0.5, sz, sz);
              }
            }
            continue;
          }

          const t = elapsed / pt.life;
          if (t >= 1) {
            particles.splice(i, 1);
            continue;
          }

          let x = pt.sx;
          let y = pt.sy;
          let alpha = 1;
          let scale = 1;

          if (pt.mode === 'open') {
            // Quadratic Bezier curved swirl convergence onto the cinema pane
            const u = 1 - Math.pow(1 - t, 3.1);
            const inv = 1 - u;
            x = inv * inv * pt.sx + 2 * inv * u * pt.ctrlX + u * u * pt.tx;
            y = inv * inv * pt.sy + 2 * inv * u * pt.ctrlY + u * u * pt.ty;
            // Fade in quickly, crest brightly near arrival, melt softly into the materialized glass
            const fadeIn = Math.min(1, t / 0.18);
            const fadeOut = t > 0.68 ? Math.pow(1 - (t - 0.68) / 0.32, 1.45) : 1;
            alpha = fadeIn * fadeOut * pt.peakAlpha;
            scale = 1.25 - u * 0.52 + Math.sin(t * Math.PI) * 0.25;
          } else {
            // Apple / HarmonyOS Particle Delete Dissolve: ignite -> organic curl-breeze lift -> twinkle dissolve
            const sec = elapsed * 0.001;
            const drag = 1 - Math.exp(-sec * 2.9);
            const curl = Math.sin(sec * pt.curlFreq + pt.curlPhase) * pt.curlAmp * (0.35 + t * 0.9);
            const curlY = Math.cos(sec * pt.curlFreq * 0.8 + pt.curlPhase) * pt.curlAmp * 0.55 * t;
            x = pt.sx + pt.vx * drag * 0.48 + curl;
            y = pt.sy + pt.vy * drag * 0.48 + curlY - sec * sec * 32;
            const pop = t < 0.14 ? 0.78 + (t / 0.14) * 0.58 : 1.36 - ((t - 0.14) / 0.86) * 0.96;
            const twinkle = 0.84 + Math.sin(elapsed * 0.024 + pt.curlPhase) * 0.16;
            const fadeOut = t < 0.1 ? t / 0.1 : Math.pow(1 - (t - 0.1) / 0.9, 1.55);
            alpha = fadeOut * twinkle * pt.peakAlpha;
            scale = Math.max(0.25, pop);
          }

          if (alpha <= 0.015) continue;

          const drawSize = pt.size * scale;
          if (pt.isSparkle) {
            drawFourPointSparkle(
              ctx,
              x,
              y,
              drawSize * 0.48,
              pt.rotation + elapsed * pt.rotSpeed,
              colors[pt.spriteIdx % colors.length] || '#FFFFFF',
              Math.min(1, alpha * 1.1)
            );
          } else {
            const sprite = sprites[pt.spriteIdx % sprites.length];
            if (sprite) {
              ctx.globalAlpha = Math.min(1, alpha);
              ctx.drawImage(sprite, x - drawSize * 0.5, y - drawSize * 0.5, drawSize, drawSize);
            }
          }
        }
        ctx.restore();

        if (particles.length === 0 && pulses.length === 0) {
          ctx.clearRect(0, 0, vw, vh);
          rafRef.current = 0;
          setActive(false);
          return;
        }

        rafRef.current = requestAnimationFrame(step);
      };

      rafRef.current = requestAnimationFrame(step);
    }, []);

    const trigger = React.useCallback(
      (opts: CinemaParticleTrigger) => {
        if (typeof window === 'undefined') return;
        if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

        const rect = opts.rect && opts.rect.width > 40 && opts.rect.height > 40
          ? opts.rect
          : computeDefaultCinemaRect();
        const isDark =
          typeof opts.isDark === 'boolean'
            ? opts.isDark
            : document.documentElement.dataset.theme === 'starry-obsidian';

        const palette = ensureSprites(opts.accentHex, isDark);
        const now = performance.now();
        const cx = rect.left + rect.width * 0.5;
        const cy = rect.top + rect.height * 0.5;
        const dividerX = rect.left + rect.width * 0.56;
        const headerY = rect.top + 54;

        const nextParticles: GlowParticle[] = [];
        const total = opts.mode === 'open' ? 420 : 520;

        for (let i = 0; i < total; i++) {
          // Distribute points meaningfully: 46% perimeter frame, 14% header & dual-pane split, 40% interior surface
          let px = rect.left;
          let py = rect.top;
          const bucket = Math.random();

          if (bucket < 0.46) {
            // Perimeter border with gentle feather thickness
            const side = Math.floor(Math.random() * 4);
            const jitter = (Math.random() - 0.5) * 18;
            if (side === 0) {
              px = rect.left + Math.random() * rect.width;
              py = rect.top + jitter;
            } else if (side === 1) {
              px = rect.left + rect.width + jitter;
              py = rect.top + Math.random() * rect.height;
            } else if (side === 2) {
              px = rect.left + Math.random() * rect.width;
              py = rect.top + rect.height + jitter;
            } else {
              px = rect.left + jitter;
              py = rect.top + Math.random() * rect.height;
            }
          } else if (bucket < 0.6) {
            if (Math.random() < 0.55) {
              // Dual-pane vertical seam
              px = dividerX + (Math.random() - 0.5) * 16;
              py = rect.top + Math.random() * rect.height;
            } else {
              // Top bar seam
              px = rect.left + Math.random() * rect.width;
              py = headerY + (Math.random() - 0.5) * 12;
            }
          } else {
            px = rect.left + Math.random() * rect.width;
            py = rect.top + Math.random() * rect.height;
          }

          const nx = Math.max(0, Math.min(1, (px - rect.left) / Math.max(1, rect.width)));
          const ny = Math.max(0, Math.min(1, (py - rect.top) / Math.max(1, rect.height)));
          const spriteIdx = Math.floor(Math.random() * palette.colors.length);
          const isSparkle = Math.random() < 0.22;

          if (opts.mode === 'open') {
            // Swirl inward from scattered iridescent aura around the frame
            const dx = px - cx;
            const dy = py - cy;
            const baseAngle = Math.atan2(dy, dx);
            const spread = 58 + Math.random() * 190;
            const swirlAngle = baseAngle + (Math.random() - 0.35) * 0.55;
            const sx = px + Math.cos(swirlAngle) * spread;
            const sy = py + Math.sin(swirlAngle) * spread;
            // Curved midpoint gives organic magnetic pull rather than rigid straight lines
            const midX = (sx + px) * 0.5;
            const midY = (sy + py) * 0.5;
            const perpAngle = baseAngle + Math.PI * 0.5;
            const bend = (Math.random() - 0.5) * 76;

            nextParticles.push({
              mode: 'open',
              sx,
              sy,
              tx: px,
              ty: py,
              ctrlX: midX + Math.cos(perpAngle) * bend,
              ctrlY: midY + Math.sin(perpAngle) * bend,
              vx: 0,
              vy: 0,
              curlPhase: Math.random() * Math.PI * 2,
              curlFreq: 5,
              curlAmp: 0,
              born: now,
              delay: (1 - nx) * 48 + ny * 34 + Math.random() * 35,
              life: 320 + Math.random() * 175,
              size: isSparkle ? 8 + Math.random() * 7.5 : 8 + Math.random() * 12,
              spriteIdx,
              isSparkle,
              rotation: Math.random() * Math.PI,
              rotSpeed: (Math.random() - 0.5) * 0.008,
              peakAlpha: isDark ? 0.96 : 0.95,
            });
          } else {
            // Diagonal sweeping dissolve wavefront (Apple iOS / HarmonyOS particle-erase choreography)
            const waveNorm = nx * 0.64 + (1 - ny) * 0.26;
            const delay = waveNorm * 165 + Math.random() * 48;
            // Breeze flows gently up-right with natural fan dispersion
            const angle = -0.45 + (Math.random() - 0.5) * 1.15;
            const speed = 135 + Math.random() * 245;

            nextParticles.push({
              mode: 'close',
              sx: px,
              sy: py,
              tx: px,
              ty: py,
              ctrlX: px,
              ctrlY: py,
              vx: Math.cos(angle) * speed,
              vy: Math.sin(angle) * speed - 30,
              curlPhase: Math.random() * Math.PI * 2,
              curlFreq: 4.5 + Math.random() * 4.5,
              curlAmp: 10 + Math.random() * 22,
              born: now,
              delay,
              life: 390 + Math.random() * 260,
              size: isSparkle ? 8.5 + Math.random() * 8 : 8.5 + Math.random() * 13,
              spriteIdx,
              isSparkle,
              rotation: Math.random() * Math.PI,
              rotSpeed: (Math.random() - 0.5) * 0.011,
              peakAlpha: isDark ? 0.98 : 0.96,
            });
          }
        }

        // Cap total live particles if user rapidly clicks open/close back-to-back
        const combined = particlesRef.current.concat(nextParticles);
        particlesRef.current = combined.length > 760 ? combined.slice(combined.length - 760) : combined;

        pulsesRef.current.push({
          mode: opts.mode,
          rect,
          born: now,
          life: opts.mode === 'open' ? 320 : 250,
          accentHex: opts.accentHex || (isDark ? '#A78BFA' : '#0071E3'),
        });
        if (pulsesRef.current.length > 3) pulsesRef.current.shift();

        setActive(true);
        // Defer loop start 1 tick if canvas was just mounted by setActive(true)
        window.requestAnimationFrame(() => runLoop());
      },
      [ensureSprites, runLoop]
    );

    React.useImperativeHandle(ref, () => ({ trigger, clear: stopLoop }), [trigger, stopLoop]);

    React.useEffect(() => {
      return () => {
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
      };
    }, []);

    if (!active) return null;

    return (
      <canvas
        ref={canvasRef}
        data-cinema-particles="active"
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-[70]"
      />
    );
  })
);

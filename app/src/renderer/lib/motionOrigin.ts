import type { ParticleRect, RawBgraBitmap } from '@/components/CinemaParticleField';

export interface MotionPoint {
  x: number;
  y: number;
}

export interface MotionOrigin {
  x: number;
  y: number;
  rect?: ParticleRect;
  ts: number;
  pinned?: boolean;
}

export type MotionPulseVariant = 'reassemble' | 'trash' | 'emerald' | 'amber';

interface CaptureDesktopBridge {
  captureRect?: (rect: ParticleRect) => Promise<RawBgraBitmap | null>;
}

const originStore = new Map<string, MotionOrigin>();
let lastPointerOrigin: MotionOrigin = {
  x: typeof window !== 'undefined' ? window.innerWidth * 0.5 : 720,
  y: typeof window !== 'undefined' ? window.innerHeight * 0.5 : 460,
  ts: 0,
};
let trackerInstalled = false;

function toParticleRect(el: Element | null | undefined): ParticleRect | undefined {
  if (!el || typeof el.getBoundingClientRect !== 'function') return undefined;
  const r = el.getBoundingClientRect();
  if (r.width < 4 || r.height < 4) return undefined;
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

function centerOfRect(rect: ParticleRect): MotionPoint {
  return {
    x: rect.left + rect.width * 0.5,
    y: rect.top + rect.height * 0.5,
  };
}

export function installMotionOriginTracker(): void {
  if (trackerInstalled || typeof window === 'undefined') return;
  trackerInstalled = true;
  window.addEventListener(
    'pointerdown',
    (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest?.('[data-video-card-id], [data-motion-target], button, a, article') ?? null;
      const rect = toParticleRect(anchor);
      lastPointerOrigin = {
        x: e.clientX,
        y: e.clientY,
        rect,
        ts: performance.now(),
      };
    },
    { capture: true, passive: true }
  );
}

// Auto-install idempotently on module load in browser environments
installMotionOriginTracker();

export function getLastPointerOrigin(maxAgeMs = 1500): MotionOrigin {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (lastPointerOrigin.ts > 0 && now - lastPointerOrigin.ts <= maxAgeMs) {
    return lastPointerOrigin;
  }
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 920;
  return { x: vw * 0.5, y: vh * 0.5, ts: now };
}

export function rememberMotionOrigin(key: string, origin?: MotionOrigin | null): void {
  if (!key) return;
  const resolved = origin ?? getLastPointerOrigin();
  originStore.set(key, {
    x: resolved.x,
    y: resolved.y,
    rect: resolved.rect,
    ts: typeof performance !== 'undefined' ? performance.now() : Date.now(),
    pinned: true,
  });
}

export function peekMotionOrigin(key: string): MotionOrigin | null {
  if (!key) return null;
  return originStore.get(key) ?? null;
}

export function clearMotionOrigin(key: string): void {
  if (!key) return;
  originStore.delete(key);
}

export interface AppleZoomDelta {
  dx: number;
  dy: number;
  scale: number;
}

export function isElementInViewport(el: HTMLElement | null | undefined): boolean {
  if (!el || !el.isConnected || typeof window === 'undefined') return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const vw = window.innerWidth || 1440;
  const vh = window.innerHeight || 920;
  return r.right > 0 && r.bottom > 0 && r.left < vw && r.top < vh;
}

export function measureFinalLayoutRect(el: HTMLElement | null | undefined): ParticleRect | null {
  if (!el || typeof el.getBoundingClientRect !== 'function') return null;
  const prevTransform = el.style.transform;
  el.style.transform = '';
  const r = el.getBoundingClientRect();
  el.style.transform = prevTransform;
  if (r.width < 4 || r.height < 4) return null;
  return { left: r.left, top: r.top, width: r.width, height: r.height };
}

export function computeAppleZoomDelta(
  finalRect: ParticleRect | null,
  origin: MotionOrigin | null | undefined,
  variant: 'drawer' | 'modal' | 'zone' = 'modal'
): AppleZoomDelta {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 920;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();

  const fw =
    finalRect && finalRect.width > 24
      ? finalRect.width
      : variant === 'zone'
        ? vw
        : variant === 'drawer'
          ? Math.min(1480, vw * 0.95)
          : Math.min(760, vw * 0.94);
  const fh =
    finalRect && finalRect.height > 24
      ? finalRect.height
      : variant === 'zone'
        ? vh
        : variant === 'drawer'
          ? Math.min(vh * 0.92, 940)
          : Math.min(vh * 0.84, 680);
  const fx = finalRect && finalRect.width > 24 ? finalRect.left + finalRect.width * 0.5 : vw * 0.5;
  const fy = finalRect && finalRect.height > 24 ? finalRect.top + finalRect.height * 0.5 : vh * 0.5;

  if (!origin || origin.ts <= 0 || (!origin.pinned && now - origin.ts > 2500)) {
    return {
      dx: 0,
      dy: variant === 'modal' ? 16 : 10,
      scale: variant === 'zone' ? 0.92 : 0.88,
    };
  }

  const rawSx = origin.rect ? origin.rect.left + origin.rect.width * 0.5 : origin.x;
  const rawSy = origin.rect ? origin.rect.top + origin.rect.height * 0.5 : origin.y;
  const sx = Math.max(24, Math.min(vw - 24, Number.isFinite(rawSx) ? rawSx : vw * 0.5));
  const sy = Math.max(24, Math.min(vh - 24, Number.isFinite(rawSy) ? rawSy : vh * 0.5));

  const bounds =
    variant === 'drawer'
      ? { min: 0.24, max: 0.52, fallback: 0.32 }
      : variant === 'zone'
        ? { min: 0.16, max: 0.34, fallback: 0.24 }
        : { min: 0.28, max: 0.58, fallback: 0.36 };

  let scale = bounds.fallback;
  if (origin.rect && origin.rect.width >= 8 && origin.rect.height >= 8) {
    const ratio = Math.min(origin.rect.width / Math.max(1, fw), origin.rect.height / Math.max(1, fh));
    scale = Math.max(bounds.min, Math.min(bounds.max, ratio));
  }

  return {
    dx: Math.round((sx - fx) * 10) / 10,
    dy: Math.round((sy - fy) * 10) / 10,
    scale: Math.round(scale * 1000) / 1000,
  };
}

export interface SolidExpandMotion {
  mode: 'origin-expand' | 'edge-pop';
  edge?: 'left' | 'right' | 'top' | 'bottom';
  dx: number;
  dy: number;
  scale: number;
  opacityFrom: number;
  clipFrom: string;
  clipTo: string;
}

export function computeSolidExpandMotion(
  finalRect: ParticleRect | null,
  origin: MotionOrigin | null | undefined,
  variant: 'drawer' | 'modal' | 'zone' = 'modal'
): SolidExpandMotion {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 920;
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();

  const fw =
    finalRect && finalRect.width > 24
      ? finalRect.width
      : variant === 'zone'
        ? vw
        : variant === 'drawer'
          ? Math.min(1480, vw * 0.95)
          : Math.min(760, vw * 0.94);
  const fh =
    finalRect && finalRect.height > 24
      ? finalRect.height
      : variant === 'zone'
        ? vh
        : variant === 'drawer'
          ? Math.min(vh * 0.92, 940)
          : Math.min(vh * 0.84, 680);
  const left = finalRect && finalRect.width > 24 ? finalRect.left : (vw - fw) * 0.5;
  const top = finalRect && finalRect.height > 24 ? finalRect.top : (vh - fh) * 0.5;
  const fx = left + fw * 0.5;
  const fy = top + fh * 0.5;
  const targetRadius = variant === 'zone' ? 0 : variant === 'drawer' ? 20 : 18;
  const clipTo = `inset(0px 0px 0px 0px round ${targetRadius}px)`;

  const originValid = Boolean(origin && origin.ts > 0 && (origin.pinned || now - origin.ts <= 2500));

  if (originValid && origin?.rect && origin.rect.width >= 32 && origin.rect.height >= 24) {
    const r = origin.rect;
    const maxInsetX = Math.max(0, fw - 36);
    const maxInsetY = Math.max(0, fh - 28);
    let insL = Math.max(0, r.left - left);
    let insT = Math.max(0, r.top - top);
    let insR = Math.max(0, left + fw - (r.left + r.width));
    let insB = Math.max(0, top + fh - (r.top + r.height));

    // Clamp total horizontal & vertical inset so the expanded surface keeps a solid visible core
    if (insL + insR > maxInsetX && insL + insR > 0) {
      const k = maxInsetX / (insL + insR);
      insL *= k;
      insR *= k;
    }
    if (insT + insB > maxInsetY && insT + insB > 0) {
      const k = maxInsetY / (insT + insB);
      insT *= k;
      insB *= k;
    }

    const sx = r.left + r.width * 0.5;
    const sy = r.top + r.height * 0.5;
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

    return {
      mode: 'origin-expand',
      dx: Math.round(clamp((sx - fx) * 0.14, -56, 56) * 10) / 10,
      dy: Math.round(clamp((sy - fy) * 0.14, -44, 44) * 10) / 10,
      scale: variant === 'drawer' ? 0.94 : variant === 'zone' ? 0.96 : 0.93,
      opacityFrom: 0.94,
      clipFrom: `inset(${Math.round(insT)}px ${Math.round(insR)}px ${Math.round(insB)}px ${Math.round(insL)}px round 22px)`,
      clipTo,
    };
  }

  // Fallback: solid pop from the closest viewport border when no expandable card anchor exists
  let edge: 'left' | 'right' | 'top' | 'bottom' = variant === 'modal' ? 'bottom' : 'left';
  if (originValid && origin) {
    const px = Number.isFinite(origin.x) ? origin.x : vw * 0.5;
    const py = Number.isFinite(origin.y) ? origin.y : vh * 0.5;
    const dLeft = px;
    const dRight = vw - px;
    const dTop = py;
    const dBottom = vh - py;
    const minD = Math.min(dLeft, dRight, dTop, dBottom);
    if (px < vw * 0.28 || minD === dLeft) {
      edge = 'left';
    } else if (minD === dRight || px > vw * 0.78) {
      edge = 'right';
    } else if (minD === dTop || py < vh * 0.2) {
      edge = 'top';
    } else {
      edge = 'bottom';
    }
  }

  if (edge === 'right') {
    return {
      mode: 'edge-pop',
      edge,
      dx: 32,
      dy: 0,
      scale: 0.975,
      opacityFrom: 0.92,
      clipFrom: 'inset(0px 0px 0px 88% round 18px)',
      clipTo,
    };
  }
  if (edge === 'top') {
    return {
      mode: 'edge-pop',
      edge,
      dx: 0,
      dy: -24,
      scale: 0.975,
      opacityFrom: 0.92,
      clipFrom: 'inset(0px 0px 86% 0px round 18px)',
      clipTo,
    };
  }
  if (edge === 'bottom') {
    return {
      mode: 'edge-pop',
      edge,
      dx: 0,
      dy: 28,
      scale: 0.975,
      opacityFrom: 0.92,
      clipFrom: 'inset(86% 0px 0px 0px round 18px)',
      clipTo,
    };
  }
  return {
    mode: 'edge-pop',
    edge: 'left',
    dx: -32,
    dy: 0,
    scale: 0.975,
    opacityFrom: 0.92,
    clipFrom: 'inset(0px 88% 0px 0px round 18px)',
    clipTo,
  };
}

export function findMotionTarget(
  selectorOrKey: string
): { point: MotionPoint; rect: ParticleRect; el: HTMLElement } | null {
  if (typeof document === 'undefined' || !selectorOrKey) return null;

  let el: HTMLElement | null = null;

  if (selectorOrKey.startsWith('video:')) {
    const id = selectorOrKey.slice(6).trim();
    if (id) {
      const sel = `[data-video-card-id="${id}"]`;
      const activeScope =
        document.querySelector<HTMLElement>('[data-creator-zone="open"]') ||
        document.querySelector<HTMLElement>('[data-compound-studio="open"]');
      if (activeScope) {
        const scopedMatches = activeScope.querySelectorAll<HTMLElement>(sel);
        for (let i = 0; i < scopedMatches.length; i++) {
          if (isElementInViewport(scopedMatches[i])) {
            el = scopedMatches[i];
            break;
          }
        }
        if (!el && scopedMatches.length > 0) el = scopedMatches[0];
      }
      if (!el) {
        const allMatches = document.querySelectorAll<HTMLElement>(sel);
        for (let i = 0; i < allMatches.length; i++) {
          if (isElementInViewport(allMatches[i])) {
            el = allMatches[i];
            break;
          }
        }
        if (!el && allMatches.length > 0) el = allMatches[0];
      }
    }
  } else if (selectorOrKey === 'trash') {
    el =
      document.querySelector<HTMLElement>('[data-motion-target="trash"]') ||
      document.querySelector<HTMLElement>('[data-motion-target="queues"]') ||
      document.querySelector<HTMLElement>('[data-motion-target="sidebar-nav"]');
  } else if (/^[\[.#:a-zA-Z]/.test(selectorOrKey) && /[\[.#: ]/.test(selectorOrKey)) {
    el = document.querySelector<HTMLElement>(selectorOrKey);
  } else {
    el = document.querySelector<HTMLElement>(`[data-motion-target="${selectorOrKey}"]`);
  }

  if (!el) return null;
  const rect = toParticleRect(el);
  if (!rect) return null;
  return {
    point: centerOfRect(rect),
    rect,
    el,
  };
}

export function resolveLiveMotionOrigin(
  targetKey?: string,
  originKey?: string
): { origin: MotionOrigin | null; el: HTMLElement | null } {
  const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (targetKey) {
    const hit = findMotionTarget(targetKey);
    if (hit && isElementInViewport(hit.el)) {
      return {
        origin: {
          x: hit.point.x,
          y: hit.point.y,
          rect: hit.rect,
          ts: now,
        },
        el: hit.el,
      };
    }
  }
  const saved = originKey ? peekMotionOrigin(originKey) : null;
  if (saved) return { origin: saved, el: null };
  const last = getLastPointerOrigin();
  if (last.ts > 0 && now - last.ts <= 2500) {
    return { origin: last, el: null };
  }
  return { origin: null, el: null };
}

const PULSE_CLASSES: Record<MotionPulseVariant, string> = {
  reassemble: 'cv-origin-reassemble',
  trash: 'cv-target-catch-trash',
  emerald: 'cv-target-catch-emerald',
  amber: 'cv-target-catch-amber',
};

const ALL_PULSE_CLASSES = Object.values(PULSE_CLASSES);
const pulseTimers = new WeakMap<HTMLElement, number>();

export function pulseMotionElement(
  elOrKey: HTMLElement | string | null | undefined,
  variant: MotionPulseVariant = 'reassemble'
): void {
  if (typeof document === 'undefined' || !elOrKey) return;
  if (document.documentElement.dataset.fx === 'basic') return;

  const el = typeof elOrKey === 'string' ? findMotionTarget(elOrKey)?.el ?? null : elOrKey;
  if (!el) return;

  const cls = PULSE_CLASSES[variant] || PULSE_CLASSES.reassemble;
  const prevTimer = pulseTimers.get(el);
  if (prevTimer !== undefined) {
    window.clearTimeout(prevTimer);
  }
  for (const c of ALL_PULSE_CLASSES) {
    el.classList.remove(c);
  }
  // Force reflow so rapid repeated pulses restart smoothly
  void el.offsetWidth;
  el.classList.add(cls);
  const tid = window.setTimeout(() => {
    el.classList.remove(cls);
    pulseTimers.delete(el);
  }, 660);
  pulseTimers.set(el, tid);
}

export async function captureRectBitmap(
  rect: ParticleRect | null | undefined,
  timeoutMs = 220
): Promise<RawBgraBitmap | null> {
  if (typeof window === 'undefined' || !rect || rect.width < 24 || rect.height < 24) return null;
  const desktopCap = (window as unknown as { clipvaultDesktop?: CaptureDesktopBridge }).clipvaultDesktop?.captureRect;
  if (!desktopCap) return null;
  return Promise.race([
    desktopCap(rect).catch(() => null),
    new Promise<null>((resolve) => window.setTimeout(() => resolve(null), timeoutMs)),
  ]);
}

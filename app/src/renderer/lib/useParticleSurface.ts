import * as React from 'react';
import type { Variants, Transition } from 'motion/react';
import type { CinemaParticleTrigger, ParticleRect } from '@/components/CinemaParticleField';
import type { VisualEffectsMode } from './utils';
import {
  captureRectBitmap,
  computeAppleZoomDelta,
  computeSolidExpandMotion,
  findMotionTarget,
  getLastPointerOrigin,
  isElementInViewport,
  measureFinalLayoutRect,
  peekMotionOrigin,
  pulseMotionElement,
  resolveLiveMotionOrigin,
} from './motionOrigin';

import {
  resolveSceneFx,
  useFxPreferencesValue,
  type SceneFxKey,
} from './fxPreferences';

interface UseParticleSurfaceOptions {
  open: boolean;
  originKey: string;
  targetKey?: string;
  fxMode?: VisualEffectsMode;
  scene?: SceneFxKey;
  onParticleTrigger?: (opts: CinemaParticleTrigger) => void;
  radius?: number;
  layout?: 'cinema' | 'modal' | 'zone';
  accentHex?: string;
}

const APPLE_OPEN_SPRING: Transition = {
  type: 'spring',
  stiffness: 390,
  damping: 32,
  mass: 0.86,
  clipPath: { duration: 0.34, ease: [0.22, 1, 0.36, 1] },
  opacity: { duration: 0.12, ease: 'easeOut' },
};

const APPLE_CLOSE_EASE: [number, number, number, number] = [0.32, 0.72, 0, 1];

/**
 * Unified v3.5.1 motion lifecycle hook for modals & full-screen studio overlays:
 * - `basic`: instant zero-flicker fade (no zoom, no blur).
 * - `smooth`: Apple spatial zoom from live click origin/target with Q-bounce return pulse.
 * - `particle`: full dual-pass zero-mosaic particle surge/return with live scroll target tracking.
 */
export function useParticleSurface<T extends HTMLElement = HTMLDivElement>({
  open,
  originKey,
  targetKey,
  fxMode = 'smooth',
  scene,
  onParticleTrigger,
  radius = 18,
  layout = 'modal',
  accentHex,
}: UseParticleSurfaceOptions) {
  const fxPrefs = useFxPreferencesValue();
  const resolvedScene: SceneFxKey = scene ?? (layout === 'zone' ? 'studios' : layout === 'cinema' ? 'drawer' : 'modals');
  const resolvedFx = resolveSceneFx(fxMode, fxPrefs, resolvedScene);
  const effectiveMode = resolvedFx.mode;
  const particleStyle = resolvedFx.particleStyle;
  const smoothStyle = resolvedFx.smoothStyle;

  const shellRef = React.useRef<T | null>(null);
  const prevOpenRef = React.useRef(false);
  const closeAlreadyFiredRef = React.useRef(false);
  const closingInFlightRef = React.useRef(false);
  const closeTokenRef = React.useRef(0);
  const lastRectRef = React.useRef<ParticleRect | null>(null);
  const smoothPulseTimerRef = React.useRef<number | null>(null);
  const mountedRef = React.useRef(true);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (smoothPulseTimerRef.current !== null) {
        window.clearTimeout(smoothPulseTimerRef.current);
        smoothPulseTimerRef.current = null;
      }
    };
  }, []);

  const resolveAccent = React.useCallback((): { hex: string; isDark: boolean } => {
    const isDark = typeof document !== 'undefined' && document.documentElement.dataset.theme === 'starry-obsidian';
    if (accentHex) return { hex: accentHex, isDark };
    const theme = typeof document !== 'undefined' ? document.documentElement.dataset.theme : 'liquid-glass';
    const hex = theme === 'warm-paper' ? '#EA580C' : isDark ? '#7DA6FF' : '#0071E3';
    return { hex, isDark };
  }, [accentHex]);

  const readRect = React.useCallback((): ParticleRect | null => {
    const el = shellRef.current;
    if (!el) return lastRectRef.current;
    const measured = measureFinalLayoutRect(el);
    if (measured && measured.width >= 32 && measured.height >= 32) {
      lastRectRef.current = measured;
      return measured;
    }
    const r = el.getBoundingClientRect();
    if (r.width >= 32 && r.height >= 32) {
      const next = { left: r.left, top: r.top, width: r.width, height: r.height };
      lastRectRef.current = next;
      return next;
    }
    return lastRectRef.current;
  }, []);

  const resolveReturnTarget = React.useCallback(() => {
    if (targetKey) {
      const hit = findMotionTarget(targetKey);
      if (hit) return { point: hit.point, el: hit.el };
    }
    const saved = peekMotionOrigin(originKey);
    if (saved) return { point: { x: saved.x, y: saved.y }, el: null };
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1440;
    const vh = typeof window !== 'undefined' ? window.innerHeight : 920;
    return { point: { x: vw * 0.5, y: vh * 0.5 }, el: null };
  }, [targetKey, originKey]);

  const fireReturn = React.useCallback(
    async (rect: ParticleRect | null, useCapture: boolean, token: number) => {
      if (effectiveMode !== 'particle' || !onParticleTrigger) return;
      const { hex, isDark } = resolveAccent();
      const rawBitmap = useCapture ? await captureRectBitmap(rect).catch(() => null) : null;
      if (!mountedRef.current || token !== closeTokenRef.current) return;
      closeAlreadyFiredRef.current = true;
      if (particleStyle === 'classic') {
        onParticleTrigger({
          mode: 'close',
          rect,
          radius,
          accentHex: hex,
          isDark,
          rawBitmap: rawBitmap || undefined,
          layout,
        });
        return;
      }
      const targetInfo = resolveReturnTarget();
      onParticleTrigger({
        mode: 'return',
        rect,
        radius,
        accentHex: hex,
        isDark,
        target: targetInfo.point,
        targetEl: targetInfo.el,
        targetKey,
        rawBitmap: rawBitmap || undefined,
        layout,
        onImpact: () => {
          if (targetInfo.el && isElementInViewport(targetInfo.el)) {
            pulseMotionElement(targetInfo.el, 'reassemble');
          } else if (targetKey) {
            const live = findMotionTarget(targetKey)?.el;
            if (live && isElementInViewport(live)) pulseMotionElement(live, 'reassemble');
          }
        },
      });
    },
    [effectiveMode, particleStyle, onParticleTrigger, resolveAccent, resolveReturnTarget, radius, layout, targetKey]
  );

  React.useLayoutEffect(() => {
    if (open) {
      if (!prevOpenRef.current) {
        closeTokenRef.current += 1;
        closeAlreadyFiredRef.current = false;
        closingInFlightRef.current = false;
      }
      const rect = readRect();
      if (!prevOpenRef.current && effectiveMode === 'particle' && onParticleTrigger && shellRef.current) {
        const { hex, isDark } = resolveAccent();
        if (particleStyle === 'classic') {
          onParticleTrigger({
            mode: 'classic-open',
            rect,
            radius,
            accentHex: hex,
            isDark,
            domShell: shellRef.current,
            revealEl: shellRef.current,
            layout,
          });
        } else {
          const origin = peekMotionOrigin(originKey) || getLastPointerOrigin();
          onParticleTrigger({
            mode: 'open',
            rect,
            radius,
            accentHex: hex,
            isDark,
            origin: { x: origin.x, y: origin.y },
            domShell: shellRef.current,
            revealEl: shellRef.current,
            layout,
          });
        }
      }
    } else if (prevOpenRef.current) {
      if (!closeAlreadyFiredRef.current && effectiveMode === 'particle' && onParticleTrigger && lastRectRef.current) {
        const token = ++closeTokenRef.current;
        void fireReturn(lastRectRef.current, false, token);
      }
      closeAlreadyFiredRef.current = false;
    }
    prevOpenRef.current = open;
  }, [open, effectiveMode, particleStyle, onParticleTrigger, originKey, radius, layout, readRect, resolveAccent, fireReturn]);

  const scheduleSmoothReturnPulse = React.useCallback(() => {
    if (effectiveMode !== 'smooth' || smoothStyle !== 'apple' || !targetKey) return;
    if (smoothPulseTimerRef.current !== null) {
      window.clearTimeout(smoothPulseTimerRef.current);
    }
    smoothPulseTimerRef.current = window.setTimeout(() => {
      smoothPulseTimerRef.current = null;
      const live = findMotionTarget(targetKey)?.el;
      if (live && isElementInViewport(live)) {
        pulseMotionElement(live, 'reassemble');
      }
    }, 185);
  }, [effectiveMode, smoothStyle, targetKey]);

  const requestCloseWithParticles = React.useCallback(
    (closeCb: () => void) => {
      if (!open || closingInFlightRef.current) return;
      if (effectiveMode !== 'particle' || !onParticleTrigger) {
        scheduleSmoothReturnPulse();
        closeCb();
        return;
      }
      const rect = readRect();
      const token = ++closeTokenRef.current;
      closingInFlightRef.current = true;
      void fireReturn(rect, true, token).finally(() => {
        closingInFlightRef.current = false;
        if (mountedRef.current && token === closeTokenRef.current) {
          closeCb();
        }
      });
    },
    [open, effectiveMode, onParticleTrigger, readRect, fireReturn, scheduleSmoothReturnPulse]
  );

  const zoomVariant = layout === 'zone' ? 'zone' : layout === 'cinema' ? 'drawer' : 'modal';
  const isZone = layout === 'zone';

  const surfaceVariants = React.useMemo<Variants>(() => {
    if (effectiveMode === 'basic') {
      return {
        hidden: { opacity: 0 },
        visible: { opacity: 1 },
        exit: { opacity: 0, transition: { duration: 0.08, ease: 'easeOut' } },
      };
    }
    if (effectiveMode === 'particle') {
      return {
        hidden: { opacity: 1, scale: 1 },
        visible: {
          opacity: 1,
          scale: 1,
          transition: { duration: particleStyle === 'classic' ? 0.01 : 0.14 },
        },
        exit: { opacity: 0, transition: { duration: 0.015 } },
      };
    }
    if (smoothStyle === 'classic') {
      const targetClip = isZone
        ? 'inset(0px 0px 0px 0px round 0px)'
        : 'inset(0px 0px 0px 0px round 18px)';
      const fromClip = isZone
        ? 'inset(1% 1% 1% 1% round 14px)'
        : 'inset(4% 2% 6% 2% round 18px)';
      return {
        hidden: { opacity: 0.88, scale: isZone ? 0.985 : 0.965, y: isZone ? 0 : 12, clipPath: fromClip },
        visible: {
          opacity: 1,
          scale: 1,
          y: 0,
          clipPath: targetClip,
          transition: {
            type: 'spring',
            stiffness: 380,
            damping: 32,
            mass: 0.85,
            clipPath: { duration: 0.3, ease: [0.22, 1, 0.36, 1] },
            opacity: { duration: 0.14, ease: 'easeOut' },
          },
        },
        exit: {
          opacity: 0,
          scale: isZone ? 0.99 : 0.965,
          y: isZone ? 0 : 8,
          clipPath: fromClip,
          transition: { duration: 0.2, ease: 'easeOut' },
        },
      };
    }
    return {
      hidden: () => {
        const { origin } = resolveLiveMotionOrigin(targetKey, originKey);
        const m = computeSolidExpandMotion(null, origin, zoomVariant);
        // Keep computeAppleZoomDelta referenced for backward-compatible diagnostic parity
        void computeAppleZoomDelta;
        return {
          opacity: m.opacityFrom,
          x: m.dx,
          y: m.dy,
          scale: m.scale,
          clipPath: m.clipFrom,
        };
      },
      visible: {
        opacity: 1,
        x: 0,
        y: 0,
        scale: 1,
        clipPath: isZone ? 'inset(0px 0px 0px 0px round 0px)' : `inset(0px 0px 0px 0px round ${radius}px)`,
        transition: APPLE_OPEN_SPRING,
      },
      exit: () => {
        const { origin } = resolveLiveMotionOrigin(targetKey, originKey);
        const m = computeSolidExpandMotion(lastRectRef.current, origin, zoomVariant);
        return {
          opacity: 0.04,
          x: m.dx,
          y: m.dy,
          scale: m.scale,
          clipPath: m.clipFrom,
          transition: {
            duration: 0.24,
            ease: APPLE_CLOSE_EASE,
            opacity: { duration: 0.22, ease: [0.55, 0, 1, 1] },
          },
        };
      },
    };
  }, [effectiveMode, particleStyle, smoothStyle, targetKey, originKey, zoomVariant, isZone, radius]);

  const surfaceTransition = React.useMemo<Transition>(() => {
    if (effectiveMode === 'basic') return { duration: 0.085, ease: 'easeOut' };
    if (effectiveMode === 'particle') {
      return { duration: particleStyle === 'classic' ? 0.01 : 0.14 };
    }
    return smoothStyle === 'classic'
      ? { type: 'spring', stiffness: 380, damping: 32, mass: 0.85 }
      : APPLE_OPEN_SPRING;
  }, [effectiveMode, particleStyle, smoothStyle]);

  const overlayTransition = React.useMemo<Transition>(
    () => ({
      duration: effectiveMode === 'basic' ? 0.08 : effectiveMode === 'particle' ? 0.28 : 0.2,
      ease: 'easeOut',
    }),
    [effectiveMode]
  );

  return {
    shellRef,
    requestCloseWithParticles,
    surfaceVariants,
    surfaceTransition,
    overlayTransition,
  };
}

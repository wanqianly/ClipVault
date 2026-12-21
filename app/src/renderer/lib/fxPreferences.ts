import * as React from 'react';
import type { VisualEffectsMode } from './utils';

export type FxEnginePreset = 'classic' | 'experimental' | 'custom';
export type SceneFxKey = 'drawer' | 'studios' | 'modals' | 'actions';
export type SceneFxChoice = 'off' | 'smooth' | 'classic' | 'experimental';
export type SmoothMotionStyle = 'classic' | 'apple';

export interface FxPreferences {
  smoothStyle: SmoothMotionStyle;
  scenes: Record<SceneFxKey, SceneFxChoice>;
}

export interface ResolvedSceneFx {
  mode: VisualEffectsMode;
  particleStyle: 'classic' | 'experimental';
  smoothStyle: SmoothMotionStyle;
}

export const FX_PREFS_STORAGE_KEY = 'clipvault-fx-prefs-v1';

export const CLASSIC_STABLE_PREFS: FxPreferences = {
  smoothStyle: 'classic',
  scenes: {
    drawer: 'classic',
    studios: 'smooth',
    modals: 'smooth',
    actions: 'classic',
  },
};

export const EXPERIMENTAL_V35_PREFS: FxPreferences = {
  smoothStyle: 'apple',
  scenes: {
    drawer: 'experimental',
    studios: 'experimental',
    modals: 'experimental',
    actions: 'experimental',
  },
};

const VALID_CHOICES: ReadonlySet<string> = new Set(['off', 'smooth', 'classic', 'experimental']);
const SCENE_KEYS: readonly SceneFxKey[] = ['drawer', 'studios', 'modals', 'actions'];

function clonePrefs(p: FxPreferences): FxPreferences {
  return {
    smoothStyle: p.smoothStyle,
    scenes: {
      drawer: p.scenes.drawer,
      studios: p.scenes.studios,
      modals: p.scenes.modals,
      actions: p.scenes.actions,
    },
  };
}

export function normalizeFxPreferences(raw: unknown): FxPreferences {
  const base = clonePrefs(CLASSIC_STABLE_PREFS);
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as { smoothStyle?: unknown; scenes?: Record<string, unknown> };
  if (obj.smoothStyle === 'classic' || obj.smoothStyle === 'apple') {
    base.smoothStyle = obj.smoothStyle;
  }
  if (obj.scenes && typeof obj.scenes === 'object') {
    for (const key of SCENE_KEYS) {
      const val = obj.scenes[key];
      if (typeof val === 'string' && VALID_CHOICES.has(val)) {
        base.scenes[key] = val as SceneFxChoice;
      }
    }
  }
  return base;
}

export function detectFxPreset(prefs: FxPreferences): FxEnginePreset {
  const isClassic =
    prefs.smoothStyle === CLASSIC_STABLE_PREFS.smoothStyle &&
    SCENE_KEYS.every((k) => prefs.scenes[k] === CLASSIC_STABLE_PREFS.scenes[k]);
  if (isClassic) return 'classic';

  const isExp =
    prefs.smoothStyle === EXPERIMENTAL_V35_PREFS.smoothStyle &&
    SCENE_KEYS.every((k) => prefs.scenes[k] === EXPERIMENTAL_V35_PREFS.scenes[k]);
  if (isExp) return 'experimental';

  return 'custom';
}

export function resolveSceneFx(
  fxMode: VisualEffectsMode,
  prefs: FxPreferences,
  scene: SceneFxKey
): ResolvedSceneFx {
  const choice = prefs.scenes[scene] ?? CLASSIC_STABLE_PREFS.scenes[scene];
  if (fxMode === 'basic' || choice === 'off') {
    return { mode: 'basic', particleStyle: 'classic', smoothStyle: 'classic' };
  }
  if (fxMode === 'smooth' || choice === 'smooth') {
    return { mode: 'smooth', particleStyle: 'classic', smoothStyle: prefs.smoothStyle };
  }
  return {
    mode: 'particle',
    particleStyle: choice === 'experimental' ? 'experimental' : 'classic',
    smoothStyle: prefs.smoothStyle,
  };
}

export function hasAnyParticleScene(fxMode: VisualEffectsMode, prefs: FxPreferences): boolean {
  if (fxMode !== 'particle') return false;
  return SCENE_KEYS.some((k) => prefs.scenes[k] === 'classic' || prefs.scenes[k] === 'experimental');
}

function readStoredPrefs(): FxPreferences {
  if (typeof window === 'undefined') return clonePrefs(CLASSIC_STABLE_PREFS);
  try {
    const raw = window.localStorage.getItem(FX_PREFS_STORAGE_KEY);
    if (!raw) return clonePrefs(CLASSIC_STABLE_PREFS);
    return normalizeFxPreferences(JSON.parse(raw));
  } catch {
    return clonePrefs(CLASSIC_STABLE_PREFS);
  }
}

let currentPrefs: FxPreferences = readStoredPrefs();
const listeners = new Set<() => void>();

function syncDatasetPreset(prefs: FxPreferences) {
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.dataset.fxPreset = detectFxPreset(prefs);
  }
}

syncDatasetPreset(currentPrefs);

function commitPrefs(next: FxPreferences) {
  currentPrefs = normalizeFxPreferences(next);
  syncDatasetPreset(currentPrefs);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(FX_PREFS_STORAGE_KEY, JSON.stringify(currentPrefs));
    } catch {}
  }
  listeners.forEach((fn) => fn());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getFxPreferences(): FxPreferences {
  return currentPrefs;
}

export function setFxPreferences(next: FxPreferences): void {
  commitPrefs(next);
}

export function applyFxPreset(preset: 'classic' | 'experimental'): void {
  commitPrefs(preset === 'experimental' ? clonePrefs(EXPERIMENTAL_V35_PREFS) : clonePrefs(CLASSIC_STABLE_PREFS));
}

export function updateSceneFx(scene: SceneFxKey, choice: SceneFxChoice): void {
  commitPrefs({
    ...currentPrefs,
    scenes: {
      ...currentPrefs.scenes,
      [scene]: choice,
    },
  });
}

export function updateSmoothStyle(style: SmoothMotionStyle): void {
  commitPrefs({
    ...currentPrefs,
    smoothStyle: style,
  });
}

export function useFxPreferencesValue(): FxPreferences {
  return React.useSyncExternalStore(subscribe, getFxPreferences, () => CLASSIC_STABLE_PREFS);
}

export function useFxPreferences(): [FxPreferences, typeof setFxPreferences] {
  const value = useFxPreferencesValue();
  return [value, setFxPreferences];
}

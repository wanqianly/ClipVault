import * as React from 'react';

export const PORTRAIT_ADAPT_STORAGE_KEY = 'clipvault-portrait-cinema-adapt';

let cachedPortraitAdapt: boolean | null = null;
const listeners = new Set<() => void>();

function readStoredValue(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(PORTRAIT_ADAPT_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function getPortraitAdaptEnabled(): boolean {
  if (cachedPortraitAdapt === null) {
    cachedPortraitAdapt = readStoredValue();
  }
  return cachedPortraitAdapt;
}

export function setPortraitAdaptEnabled(next: boolean): void {
  const val = Boolean(next);
  cachedPortraitAdapt = val;
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PORTRAIT_ADAPT_STORAGE_KEY, val ? '1' : '0');
    } catch {}
  }
  for (const fn of listeners) fn();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePortraitAdaptEnabled(): boolean {
  return React.useSyncExternalStore(subscribe, getPortraitAdaptEnabled, () => false);
}

import * as React from 'react';

export const PORTRAIT_ADAPT_STORAGE_KEY = 'clipvault-portrait-cinema-adapt';

// Portrait adaptation is intentionally disabled to guarantee stable zero-jitter cinema framing.
export function getPortraitAdaptEnabled(): boolean {
  return false;
}

export function setPortraitAdaptEnabled(_next: boolean): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(PORTRAIT_ADAPT_STORAGE_KEY, '0');
    } catch {}
  }
}

function subscribe(_listener: () => void) {
  return () => {};
}

export function usePortraitAdaptEnabled(): boolean {
  return React.useSyncExternalStore(subscribe, getPortraitAdaptEnabled, () => false);
}

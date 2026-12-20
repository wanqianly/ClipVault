export type ViewingFocusPersistMode = 'session' | 'remember';

export interface ViewingFocusStateRaw {
  persistMode: ViewingFocusPersistMode;
  snoozedCategories: string[];
  snoozedAuthors: string[];
  snoozedVideoIds: number[];
  pinnedCategories: string[];
  pinnedAuthors: string[];
  focusPinnedOnly: boolean;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const FOCUS_MODE_KEY: string;
export const FOCUS_DATA_KEY: string;

export function createEmptyFocusState(persistMode?: ViewingFocusPersistMode): ViewingFocusStateRaw;
export function normalizeFocusState(raw: unknown, fallbackMode?: ViewingFocusPersistMode): ViewingFocusStateRaw;
export function loadViewingFocus(localStore?: StorageLike, sessionStore?: StorageLike): ViewingFocusStateRaw;
export function saveViewingFocus(
  state: ViewingFocusStateRaw,
  localStore?: StorageLike,
  sessionStore?: StorageLike
): ViewingFocusStateRaw;
export function toggleSnoozeCategory(state: ViewingFocusStateRaw, category: string): ViewingFocusStateRaw;
export function toggleSnoozeAuthor(state: ViewingFocusStateRaw, author: string): ViewingFocusStateRaw;
export function toggleSnoozeVideo(state: ViewingFocusStateRaw, videoId: number): ViewingFocusStateRaw;
export function togglePinCategory(state: ViewingFocusStateRaw, category: string): ViewingFocusStateRaw;
export function togglePinAuthor(state: ViewingFocusStateRaw, author: string): ViewingFocusStateRaw;
export function restoreAllSnoozed(state: ViewingFocusStateRaw): ViewingFocusStateRaw;
export function resetAllFocus(state: ViewingFocusStateRaw): ViewingFocusStateRaw;
export function countSnoozedRules(state: ViewingFocusStateRaw): number;
export function countPinnedRules(state: ViewingFocusStateRaw): number;
export function applyViewingFocus<T extends { id: number; category?: string; author?: string; is_demo?: boolean }>(
  items: T[],
  state: ViewingFocusStateRaw,
  options?: { bypassSnooze?: boolean; explicitCategory?: string; explicitAuthor?: string }
): {
  visibleItems: T[];
  pinnedIds: Set<number>;
  hiddenCount: number;
  hiddenByCategory: number;
  hiddenByAuthor: number;
  hiddenByVideo: number;
  hiddenByPinFocus: number;
  pinnedCount: number;
};

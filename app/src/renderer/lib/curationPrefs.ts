import {
  applyViewingFocus as applyViewingFocusCore,
  countPinnedRules as countPinnedRulesCore,
  countSnoozedRules as countSnoozedRulesCore,
  createEmptyFocusState as createEmptyFocusStateCore,
  loadViewingFocus as loadViewingFocusCore,
  resetAllFocus as resetAllFocusCore,
  restoreAllSnoozed as restoreAllSnoozedCore,
  saveViewingFocus as saveViewingFocusCore,
  togglePinAuthor as togglePinAuthorCore,
  togglePinCategory as togglePinCategoryCore,
  toggleSnoozeAuthor as toggleSnoozeAuthorCore,
  toggleSnoozeCategory as toggleSnoozeCategoryCore,
  toggleSnoozeVideo as toggleSnoozeVideoCore,
} from './curationPrefsCore.mjs';
import type { VideoItem } from './api';

export type ViewingFocusPersistMode = 'session' | 'remember';

export interface ViewingFocusState {
  persistMode: ViewingFocusPersistMode;
  snoozedCategories: string[];
  snoozedAuthors: string[];
  snoozedVideoIds: number[];
  pinnedCategories: string[];
  pinnedAuthors: string[];
  focusPinnedOnly: boolean;
}

export interface ViewingFocusResult {
  visibleItems: VideoItem[];
  pinnedIds: Set<number>;
  hiddenCount: number;
  hiddenByCategory: number;
  hiddenByAuthor: number;
  hiddenByVideo: number;
  hiddenByPinFocus: number;
  pinnedCount: number;
}

export function createEmptyFocusState(mode: ViewingFocusPersistMode = 'session'): ViewingFocusState {
  return createEmptyFocusStateCore(mode) as ViewingFocusState;
}

export function loadBrowserViewingFocus(): ViewingFocusState {
  return loadViewingFocusCore(window.localStorage, window.sessionStorage) as ViewingFocusState;
}

export function saveBrowserViewingFocus(state: ViewingFocusState): ViewingFocusState {
  return saveViewingFocusCore(state, window.localStorage, window.sessionStorage) as ViewingFocusState;
}

export function toggleSnoozeCategory(state: ViewingFocusState, category: string): ViewingFocusState {
  return toggleSnoozeCategoryCore(state, category) as ViewingFocusState;
}

export function toggleSnoozeAuthor(state: ViewingFocusState, author: string): ViewingFocusState {
  return toggleSnoozeAuthorCore(state, author) as ViewingFocusState;
}

export function toggleSnoozeVideo(state: ViewingFocusState, videoId: number): ViewingFocusState {
  return toggleSnoozeVideoCore(state, videoId) as ViewingFocusState;
}

export function togglePinCategory(state: ViewingFocusState, category: string): ViewingFocusState {
  return togglePinCategoryCore(state, category) as ViewingFocusState;
}

export function togglePinAuthor(state: ViewingFocusState, author: string): ViewingFocusState {
  return togglePinAuthorCore(state, author) as ViewingFocusState;
}

export function restoreAllSnoozed(state: ViewingFocusState): ViewingFocusState {
  return restoreAllSnoozedCore(state) as ViewingFocusState;
}

export function resetAllFocus(state: ViewingFocusState): ViewingFocusState {
  return resetAllFocusCore(state) as ViewingFocusState;
}

export function countSnoozedRules(state: ViewingFocusState): number {
  return countSnoozedRulesCore(state);
}

export function countPinnedRules(state: ViewingFocusState): number {
  return countPinnedRulesCore(state);
}

export function applyViewingFocus(
  items: VideoItem[],
  state: ViewingFocusState,
  options?: { bypassSnooze?: boolean; explicitCategory?: string; explicitAuthor?: string }
): ViewingFocusResult {
  return applyViewingFocusCore(items, state, options) as ViewingFocusResult;
}

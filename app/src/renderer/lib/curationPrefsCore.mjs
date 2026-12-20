/**
 * ClipVault Viewing Focus (选片聚焦 / 暂不看) Core Module
 *
 * Pure, storage-injectable logic for foreground display preferences:
 * - Pinned favorites (置顶先看): elevate preferred categories/creators without hiding others
 * - Snoozed items (先收起 / 暂不看): temporarily tuck away categories, creators, or already-watched videos
 * - Persist mode switch:
 *   - 'session' (default): resets cleanly on next app restart (zero mental burden)
 *   - 'remember': persists across restarts until user restores them
 *
 * IMPORTANT: Strictly foreground viewing only — NEVER alters DB or stops background Agent penetration.
 */

export const FOCUS_MODE_KEY = 'clipvault:viewing-focus:mode';
export const FOCUS_DATA_KEY = 'clipvault:viewing-focus:data:v1';

export function createEmptyFocusState(persistMode = 'session') {
  return {
    persistMode: persistMode === 'remember' ? 'remember' : 'session',
    snoozedCategories: [],
    snoozedAuthors: [],
    snoozedVideoIds: [],
    pinnedCategories: [],
    pinnedAuthors: [],
    focusPinnedOnly: false,
  };
}

function dedupeStrings(arr) {
  if (!Array.isArray(arr)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of arr) {
    const val = String(raw || '').trim();
    if (!val) continue;
    const key = val.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(val);
  }
  return out;
}

function dedupeNumbers(arr) {
  if (!Array.isArray(arr)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of arr) {
    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0 || seen.has(n)) continue;
    seen.add(n);
    out.push(n);
  }
  return out;
}

export function normalizeFocusState(raw, fallbackMode = 'session') {
  const mode = raw?.persistMode === 'remember' || fallbackMode === 'remember' ? 'remember' : 'session';
  return {
    persistMode: mode,
    snoozedCategories: dedupeStrings(raw?.snoozedCategories),
    snoozedAuthors: dedupeStrings(raw?.snoozedAuthors),
    snoozedVideoIds: dedupeNumbers(raw?.snoozedVideoIds),
    pinnedCategories: dedupeStrings(raw?.pinnedCategories),
    pinnedAuthors: dedupeStrings(raw?.pinnedAuthors),
    focusPinnedOnly: Boolean(raw?.focusPinnedOnly),
  };
}

export function loadViewingFocus(localStore, sessionStore) {
  let mode = 'session';
  try {
    const savedMode = localStore?.getItem(FOCUS_MODE_KEY);
    if (savedMode === 'remember' || savedMode === 'session') mode = savedMode;
  } catch {}

  const activeStore = mode === 'remember' ? localStore : sessionStore;
  try {
    const rawJson = activeStore?.getItem(FOCUS_DATA_KEY);
    if (!rawJson) return createEmptyFocusState(mode);
    return normalizeFocusState(JSON.parse(rawJson), mode);
  } catch {
    return createEmptyFocusState(mode);
  }
}

export function saveViewingFocus(state, localStore, sessionStore) {
  const normalized = normalizeFocusState(state, state?.persistMode);
  const payload = JSON.stringify({
    snoozedCategories: normalized.snoozedCategories,
    snoozedAuthors: normalized.snoozedAuthors,
    snoozedVideoIds: normalized.snoozedVideoIds,
    pinnedCategories: normalized.pinnedCategories,
    pinnedAuthors: normalized.pinnedAuthors,
    focusPinnedOnly: normalized.focusPinnedOnly,
  });
  try {
    localStore?.setItem(FOCUS_MODE_KEY, normalized.persistMode);
    if (normalized.persistMode === 'remember') {
      localStore?.setItem(FOCUS_DATA_KEY, payload);
      sessionStore?.removeItem(FOCUS_DATA_KEY);
    } else {
      sessionStore?.setItem(FOCUS_DATA_KEY, payload);
      localStore?.removeItem(FOCUS_DATA_KEY);
    }
  } catch {}
  return normalized;
}

function toggleStringInList(list, value) {
  const clean = String(value || '').trim();
  if (!clean) return list;
  const key = clean.toLowerCase();
  const exists = list.some((x) => x.toLowerCase() === key);
  return exists ? list.filter((x) => x.toLowerCase() !== key) : [...list, clean];
}

export function toggleSnoozeCategory(state, category) {
  const clean = String(category || '').trim();
  if (!clean) return state;
  const nextSnoozed = toggleStringInList(state.snoozedCategories, clean);
  const nowSnoozed = nextSnoozed.length > state.snoozedCategories.length;
  return {
    ...state,
    snoozedCategories: nextSnoozed,
    pinnedCategories: nowSnoozed
      ? state.pinnedCategories.filter((x) => x.toLowerCase() !== clean.toLowerCase())
      : state.pinnedCategories,
  };
}

export function toggleSnoozeAuthor(state, author) {
  const clean = String(author || '').trim();
  if (!clean) return state;
  const nextSnoozed = toggleStringInList(state.snoozedAuthors, clean);
  const nowSnoozed = nextSnoozed.length > state.snoozedAuthors.length;
  return {
    ...state,
    snoozedAuthors: nextSnoozed,
    pinnedAuthors: nowSnoozed
      ? state.pinnedAuthors.filter((x) => x.toLowerCase() !== clean.toLowerCase())
      : state.pinnedAuthors,
  };
}

export function toggleSnoozeVideo(state, videoId) {
  const id = Number(videoId);
  if (!Number.isFinite(id) || id <= 0) return state;
  const exists = state.snoozedVideoIds.includes(id);
  return {
    ...state,
    snoozedVideoIds: exists
      ? state.snoozedVideoIds.filter((x) => x !== id)
      : [...state.snoozedVideoIds, id],
  };
}

export function togglePinCategory(state, category) {
  const clean = String(category || '').trim();
  if (!clean) return state;
  const nextPinned = toggleStringInList(state.pinnedCategories, clean);
  const nowPinned = nextPinned.length > state.pinnedCategories.length;
  const hasAnyPin = nextPinned.length > 0 || state.pinnedAuthors.length > 0;
  return {
    ...state,
    pinnedCategories: nextPinned,
    snoozedCategories: nowPinned
      ? state.snoozedCategories.filter((x) => x.toLowerCase() !== clean.toLowerCase())
      : state.snoozedCategories,
    focusPinnedOnly: hasAnyPin ? state.focusPinnedOnly : false,
  };
}

export function togglePinAuthor(state, author) {
  const clean = String(author || '').trim();
  if (!clean) return state;
  const nextPinned = toggleStringInList(state.pinnedAuthors, clean);
  const nowPinned = nextPinned.length > state.pinnedAuthors.length;
  const hasAnyPin = state.pinnedCategories.length > 0 || nextPinned.length > 0;
  return {
    ...state,
    pinnedAuthors: nextPinned,
    snoozedAuthors: nowPinned
      ? state.snoozedAuthors.filter((x) => x.toLowerCase() !== clean.toLowerCase())
      : state.snoozedAuthors,
    focusPinnedOnly: hasAnyPin ? state.focusPinnedOnly : false,
  };
}

export function restoreAllSnoozed(state) {
  return {
    ...state,
    snoozedCategories: [],
    snoozedAuthors: [],
    snoozedVideoIds: [],
  };
}

export function resetAllFocus(state) {
  return createEmptyFocusState(state.persistMode);
}

export function countSnoozedRules(state) {
  return (
    (state?.snoozedCategories?.length || 0) +
    (state?.snoozedAuthors?.length || 0) +
    (state?.snoozedVideoIds?.length || 0)
  );
}

export function countPinnedRules(state) {
  return (state?.pinnedCategories?.length || 0) + (state?.pinnedAuthors?.length || 0);
}

export function applyViewingFocus(items, state, options = {}) {
  const list = Array.isArray(items) ? items : [];
  const bypassSnooze = Boolean(options.bypassSnooze);
  const explicitCategory = String(options.explicitCategory || 'all').toLowerCase();
  const explicitAuthor = String(options.explicitAuthor || 'all').toLowerCase();

  const snoozedCatSet = new Set((state?.snoozedCategories || []).map((x) => x.toLowerCase()));
  const snoozedAuthorSet = new Set((state?.snoozedAuthors || []).map((x) => x.toLowerCase()));
  const snoozedVideoSet = new Set(state?.snoozedVideoIds || []);
  const pinnedCatSet = new Set((state?.pinnedCategories || []).map((x) => x.toLowerCase()));
  const pinnedAuthorSet = new Set((state?.pinnedAuthors || []).map((x) => x.toLowerCase()));
  const hasPins = pinnedCatSet.size > 0 || pinnedAuthorSet.size > 0;
  const focusPinnedOnly = Boolean(state?.focusPinnedOnly) && hasPins;

  let hiddenByCategory = 0;
  let hiddenByAuthor = 0;
  let hiddenByVideo = 0;
  let hiddenByPinFocus = 0;

  const pinnedBucket = [];
  const regularBucket = [];

  for (const item of list) {
    const isDemo = Boolean(item?.is_demo);
    const catKey = String(item?.category || '').trim().toLowerCase();
    const authorKey = String(item?.author || '').trim().toLowerCase();
    const isPinned = pinnedCatSet.has(catKey) || pinnedAuthorSet.has(authorKey);

    if (!isDemo && !bypassSnooze) {
      if (snoozedVideoSet.has(item.id)) {
        hiddenByVideo += 1;
        continue;
      }
      if (catKey && snoozedCatSet.has(catKey) && explicitCategory !== catKey) {
        hiddenByCategory += 1;
        continue;
      }
      if (authorKey && snoozedAuthorSet.has(authorKey) && explicitAuthor !== authorKey) {
        hiddenByAuthor += 1;
        continue;
      }
    }

    if (!isDemo && focusPinnedOnly && !isPinned) {
      hiddenByPinFocus += 1;
      continue;
    }

    if (isPinned) pinnedBucket.push(item);
    else regularBucket.push(item);
  }

  const visibleItems = hasPins ? [...pinnedBucket, ...regularBucket] : [...pinnedBucket, ...regularBucket];
  return {
    visibleItems,
    pinnedIds: new Set(pinnedBucket.map((x) => x.id)),
    hiddenCount: hiddenByCategory + hiddenByAuthor + hiddenByVideo,
    hiddenByCategory,
    hiddenByAuthor,
    hiddenByVideo,
    hiddenByPinFocus,
    pinnedCount: pinnedBucket.length,
  };
}

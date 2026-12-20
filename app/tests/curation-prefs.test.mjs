import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyViewingFocus,
  createEmptyFocusState,
  loadViewingFocus,
  restoreAllSnoozed,
  saveViewingFocus,
  togglePinAuthor,
  togglePinCategory,
  toggleSnoozeAuthor,
  toggleSnoozeCategory,
  toggleSnoozeVideo,
} from '../src/renderer/lib/curationPrefsCore.mjs';

function makeMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

describe('Viewing Focus (选片聚焦 / 暂不看 & 重启自动恢复开关)', () => {
  const sampleItems = [
    { id: 1, title: 'AI 工具实战', category: 'AI工具', author: '博主甲', is_demo: false },
    { id: 2, title: '穿搭分享', category: '日常种草', author: '博主乙', is_demo: false },
    { id: 3, title: '重点博主已看视频', category: '前沿模型', author: '博主丙', is_demo: false },
    { id: 4, title: '官方演示视频', category: '新手演示', author: 'ClipVault', is_demo: true },
  ];

  it('defaults to session mode: snoozed categories/authors/videos reset cleanly after app restart', () => {
    const local = makeMemoryStorage();
    const firstSession = makeMemoryStorage();

    let state = loadViewingFocus(local, firstSession);
    assert.equal(state.persistMode, 'session');

    state = toggleSnoozeCategory(state, '日常种草');
    state = toggleSnoozeVideo(state, 3);
    saveViewingFocus(state, local, firstSession);

    // Within same session: item 2 and 3 are hidden, demo item 4 stays visible
    const sameSessionResult = applyViewingFocus(sampleItems, loadViewingFocus(local, firstSession));
    assert.deepEqual(
      sameSessionResult.visibleItems.map((x) => x.id),
      [1, 4]
    );
    assert.equal(sameSessionResult.hiddenCount, 2);

    // Simulate Electron app restart -> fresh empty sessionStorage, same localStorage
    const freshSessionAfterRestart = makeMemoryStorage();
    const afterRestartState = loadViewingFocus(local, freshSessionAfterRestart);
    assert.equal(afterRestartState.persistMode, 'session');
    assert.equal(afterRestartState.snoozedCategories.length, 0);
    assert.equal(afterRestartState.snoozedVideoIds.length, 0);

    const afterRestartResult = applyViewingFocus(sampleItems, afterRestartState);
    assert.equal(afterRestartResult.visibleItems.length, 4);
    assert.equal(afterRestartResult.hiddenCount, 0);
  });

  it('persists snoozed & pinned rules across restarts when persistMode is switched to remember', () => {
    const local = makeMemoryStorage();
    const firstSession = makeMemoryStorage();

    let state = createEmptyFocusState('session');
    state = toggleSnoozeAuthor(state, '博主乙');
    state = togglePinCategory(state, '前沿模型');
    state = { ...state, persistMode: 'remember' };
    saveViewingFocus(state, local, firstSession);

    // Simulate app restart with fresh empty sessionStorage
    const freshSessionAfterRestart = makeMemoryStorage();
    const reloaded = loadViewingFocus(local, freshSessionAfterRestart);
    assert.equal(reloaded.persistMode, 'remember');
    assert.deepEqual(reloaded.snoozedAuthors, ['博主乙']);
    assert.deepEqual(reloaded.pinnedCategories, ['前沿模型']);

    const res = applyViewingFocus(sampleItems, reloaded);
    // Item 3 (前沿模型) floats to the front, item 2 (博主乙) stays hidden
    assert.deepEqual(
      res.visibleItems.map((x) => x.id),
      [3, 1, 4]
    );
    assert.equal(res.hiddenByAuthor, 1);
    assert.equal(res.pinnedCount, 1);
  });

  it('resolves pin vs snooze conflicts cleanly and supports one-click restore', () => {
    let state = createEmptyFocusState('session');
    state = togglePinAuthor(state, '博主甲');
    assert.deepEqual(state.pinnedAuthors, ['博主甲']);

    // Snoozing a pinned author automatically unpins it (never contradictory)
    state = toggleSnoozeAuthor(state, '博主甲');
    assert.deepEqual(state.pinnedAuthors, []);
    assert.deepEqual(state.snoozedAuthors, ['博主甲']);

    // One-click restore brings everything back
    state = restoreAllSnoozed(state);
    assert.equal(state.snoozedAuthors.length, 0);
    assert.equal(applyViewingFocus(sampleItems, state).hiddenCount, 0);
  });
});

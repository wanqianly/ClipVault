import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createDatabase, DEFAULT_CONFIG } from '../src/server/db.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');
import {
  evaluateCatalogHealth,
  shouldSkipColdArchive,
  filterIncrementalCreatorPosts,
  resolveScheduledRunDate,
  pickReusablePreparedPack,
} from '../src/server/sync-policy.mjs';

test('DEFAULT_CONFIG defaults to favorite-only scope and requires initial confirmation', () => {
  assert.deepEqual(DEFAULT_CONFIG.scopes, ['favorite']);
  assert.equal(DEFAULT_CONFIG.scope_confirmed, false);
});

test('evaluateCatalogHealth blocks silent partial failure when favorite returns 0 with timeout', () => {
  // Exact regression of 2026-12-19 23:06 failure: like returned 65, favorite timed out at 0
  const bad = evaluateCatalogHealth({
    requestedScopes: ['favorite', 'like'],
    scopeCounts: { favorite: 0, like: 65 },
    scopeStatus: { favorite: 'timeout', like: 'ok' },
    scopeWarnings: ['抖音「收藏」列表等待超时未收到接口返回'],
    scopeHasMore: { favorite: true, like: false },
    historicalScopeCounts: { favorite: 177, like: 64 },
  });
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.incomplete_scopes, ['favorite']);
  assert.ok(bad.reasons.some((r) => r.includes('收藏')));

  // Genuine empty account (explicit_empty) must NOT false-fail
  const genuineEmpty = evaluateCatalogHealth({
    requestedScopes: ['favorite'],
    scopeCounts: { favorite: 0 },
    scopeStatus: { favorite: 'empty' },
    scopeWarnings: [],
    scopeHasMore: { favorite: false },
    historicalScopeCounts: { favorite: 0 },
  });
  assert.equal(genuineEmpty.ok, true);
  assert.deepEqual(genuineEmpty.incomplete_scopes, []);

  // Historical baseline drop: had 177 favorites before, now 0 without explicit empty -> fail
  const dropped = evaluateCatalogHealth({
    requestedScopes: ['favorite'],
    scopeCounts: { favorite: 0 },
    scopeStatus: { favorite: 'ok' },
    scopeWarnings: [],
    scopeHasMore: { favorite: false },
    historicalScopeCounts: { favorite: 177 },
  });
  assert.equal(dropped.ok, false);
  assert.deepEqual(dropped.incomplete_scopes, ['favorite']);
});

test('shouldSkipColdArchive upgrades video when user newly favorites a cold-archived creator/like item', () => {
  const coldSources = new Map([
    ['douyin:creator-old', '关注博主'],
    ['douyin:like-old', '喜爱'],
    ['douyin:fav-old', '收藏'],
  ]);
  const creatorSelected = new Set();

  // Previously cold-archived from followed creator, now user explicitly favorited -> MUST NOT skip
  const r1 = shouldSkipColdArchive({
    mode: 'incremental',
    item: { video_key: 'douyin:creator-old', source_list: '收藏' },
    coldSources,
    creatorSelectedKeys: creatorSelected,
  });
  assert.equal(r1.skip, false);
  assert.equal(r1.upgradedFromCold, true);
  assert.equal(r1.previousSource, '关注博主');

  // Previously cold-archived from like, now user explicitly favorited -> MUST NOT skip
  const r2 = shouldSkipColdArchive({
    mode: 'incremental',
    item: { video_key: 'douyin:like-old', source_list: '收藏' },
    coldSources,
    creatorSelectedKeys: creatorSelected,
  });
  assert.equal(r2.skip, false);
  assert.equal(r2.upgradedFromCold, true);

  // Already cold-archived as favorite, still favorite -> skip normally
  const r3 = shouldSkipColdArchive({
    mode: 'incremental',
    item: { video_key: 'douyin:fav-old', source_list: '收藏' },
    coldSources,
    creatorSelectedKeys: creatorSelected,
  });
  assert.equal(r3.skip, true);
  assert.equal(r3.upgradedFromCold, false);
});

test('filterIncrementalCreatorPosts keeps new uploads since last_sync_at - 48h and archives old spillover', () => {
  // Regression: creator synced on Dec 18 should keep Dec 17-19 uploads and archive Oct-Dec 14 spillover
  const nowMs = Date.parse('2026-12-19T15:06:50Z');
  const lastSyncAt = '2026-12-18T13:53:10.554Z';
  const posts = [
    { video_key: 'douyin:new1', published_at: '2026-12-19', _pub_ts_ms: Date.parse('2026-12-19T00:00:00+08:00') },
    { video_key: 'douyin:grace1', published_at: '2026-12-17', _pub_ts_ms: Date.parse('2026-12-17T12:00:00+08:00') },
    { video_key: 'douyin:old_dec14', published_at: '2026-12-14', _pub_ts_ms: Date.parse('2026-12-14T00:00:00+08:00') },
    { video_key: 'douyin:old_oct30', published_at: '2026-10-30', _pub_ts_ms: Date.parse('2026-10-30T00:00:00+08:00') },
  ];

  const { freshPosts, staleOlderPosts } = filterIncrementalCreatorPosts({
    posts,
    lastSyncAt,
    recentHours: 48,
    nowMs,
  });

  assert.deepEqual(
    freshPosts.map((x) => x.video_key),
    ['douyin:new1', 'douyin:grace1']
  );
  assert.deepEqual(
    staleOlderPosts.map((x) => x.video_key),
    ['douyin:old_dec14', 'douyin:old_oct30']
  );
});

test('resolveScheduledRunDate uses Beijing date of started_at so post-midnight finish never skips next evening', () => {
  // Started 2026-12-19 23:06:50 +08:00 (= 15:06:50Z), finished 2026-12-20 00:48:07 +08:00 (= 16:48:07Z)
  const d = resolveScheduledRunDate('2026-12-19T15:06:50.927Z', '2026-12-19T16:48:07.800Z');
  assert.equal(d, '2026-12-19');
});

test('pickReusablePreparedPack reuses valid fresh L4 pack with intact disk MP4 and rejects L1 or missing MP4', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-resume-test-'));
  const mediaDir = path.join(tmpDir, 'media');
  const videoFolder = path.join(mediaDir, 'douyin_1001');
  fs.mkdirSync(videoFolder, { recursive: true });
  fs.writeFileSync(path.join(videoFolder, 'video.mp4'), Buffer.alloc(20_000, 1));

  try {
    const nowMs = Date.now();
    const validPack = {
      _pack_schema: 2,
      _prepared_at: new Date(nowMs - 60_000).toISOString(),
      video_key: 'douyin:1001',
      media_kind: 'video',
      penetration_level: 'L4',
      local_video_path: '/api/media/douyin_1001/video.mp4',
      transcript: 'hello world',
    };
    const reused = pickReusablePreparedPack({
      existingPack: validPack,
      item: { video_key: 'douyin:1001' },
      mediaDir,
      nowMs,
    });
    assert.ok(reused);
    assert.equal(reused.video_key, 'douyin:1001');

    // L1 failed pack must NOT be reused
    const rejectedL1 = pickReusablePreparedPack({
      existingPack: { ...validPack, penetration_level: 'L1' },
      item: { video_key: 'douyin:1001' },
      mediaDir,
      nowMs,
    });
    assert.equal(rejectedL1, null);

    // Missing disk MP4 must NOT be reused
    const rejectedMissingMp4 = pickReusablePreparedPack({
      existingPack: { ...validPack, local_video_path: '/api/media/douyin_9999/video.mp4' },
      item: { video_key: 'douyin:1001' },
      mediaDir,
      nowMs,
    });
    assert.equal(rejectedMissingMp4, null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('db exposes coldSources map, findKnownVideoUrlsByAuthor, historicalScopeCounts, and prevents deleted item resurrection', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-db-sync-test-'));
  const store = createDatabase(path.join(tmpDir, 'clipvault.db'), path.join(tmpDir, 'config.json'));

  try {
    store.importItems(
      [
        {
          video_key: 'douyin:7700000000000000101',
          platform: 'douyin',
          title: '创作者测试视频',
          url: 'https://www.douyin.com/video/7700000000000000101',
          author: 'SampleCreatorA',
          source_list: '收藏',
          penetration_level: 'L4',
          tldr: '测试钩子',
        },
        {
          video_key: 'douyin:7700000000000000102',
          platform: 'douyin',
          title: '促销广告视频',
          url: 'https://www.douyin.com/video/7700000000000000102',
          author: 'PromoAccountB',
          source_list: '喜爱',
          penetration_level: 'L4',
          tldr: '广告视频',
        },
      ],
      'test',
      'seed'
    );

    store.archiveColdItems([
      {
        video_key: 'douyin:7700000000000000103',
        platform: 'douyin',
        video_id: '7700000000000000103',
        title: '创作者冷库视频',
        author: 'SampleCreatorA',
        url: 'https://www.douyin.com/video/7700000000000000103',
        source_list: '关注博主',
      },
    ]);

    const known = store.getKnownVideoKeys('douyin');
    assert.equal(known.coldSources.get('douyin:7700000000000000103'), '关注博主');

    const urls = store.findKnownVideoUrlsByAuthor('SampleCreatorA', 'douyin', 3);
    assert.deepEqual(urls, [
      'https://www.douyin.com/video/7700000000000000101',
      'https://www.douyin.com/video/7700000000000000103',
    ]);

    const hist = store.getHistoricalScopeCounts('douyin');
    assert.equal(hist.favorite, 1);
    assert.equal(hist.like, 1);

    // Deleting a non-demo video archives its key to cold_archive so spam does not resurrect on next incremental sync
    const adItem = store.listItems({ status: 'all' }).find((x) => x.video_key === 'douyin:7700000000000000102');
    assert.ok(adItem);
    assert.equal(store.deleteItem(adItem.id), true);
    const knownAfterDel = store.getKnownVideoKeys('douyin');
    assert.equal(knownAfterDel.penetrated.has('douyin:7700000000000000102'), false);
    assert.equal(knownAfterDel.cold.has('douyin:7700000000000000102'), true);
    assert.equal(knownAfterDel.coldSources.get('douyin:7700000000000000102'), '喜爱');

    // Re-importing a previously cold-archived item cleans it from cold_archive
    store.importItems(
      [
        {
          video_key: 'douyin:7700000000000000103',
          platform: 'douyin',
          title: '创作者升格视频',
          url: 'https://www.douyin.com/video/7700000000000000103',
          author: 'SampleCreatorA',
          source_list: '收藏',
          penetration_level: 'L4',
          tldr: '已升格',
        },
      ],
      'test',
      'upgrade'
    );
    const knownAfterUpgrade = store.getKnownVideoKeys('douyin');
    assert.equal(knownAfterUpgrade.penetrated.has('douyin:7700000000000000103'), true);
    assert.equal(knownAfterUpgrade.cold.has('douyin:7700000000000000103'), false);
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('pipeline.mjs plan CLI end-to-end promotes newly favorited cold-archive video and skips same-source cold video', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-plan-e2e-'));
  const dbPath = path.join(tmpDir, 'clipvault.db');
  const cfgPath = path.join(tmpDir, 'clipvault.config.json');
  const catalogPath = path.join(tmpDir, 'catalog.json');

  try {
    const store = createDatabase(dbPath, cfgPath);
    store.saveConfig({ initial_completed: true, scopes: ['favorite'], scope_confirmed: true });
    store.archiveColdItems([
      {
        video_key: 'douyin:7720000000000000001',
        platform: 'douyin',
        video_id: '7720000000000000001',
        title: '冷库博主旧视频',
        author: 'SampleCreatorA',
        url: 'https://www.douyin.com/video/7720000000000000001',
        source_list: '关注博主',
      },
      {
        video_key: 'douyin:7720000000000000002',
        platform: 'douyin',
        video_id: '7720000000000000002',
        title: '冷库收藏旧视频',
        author: 'OtherAuthor',
        url: 'https://www.douyin.com/video/7720000000000000002',
        source_list: '收藏',
      },
    ]);
    store.close();

    fs.writeFileSync(
      catalogPath,
      JSON.stringify([
        {
          platform: 'douyin',
          video_id: '7720000000000000001',
          url: 'https://www.douyin.com/video/7720000000000000001',
          title: '冷库博主旧视频（现在被主人新收藏）',
          author: 'SampleCreatorA',
          source_list: '收藏',
          published_at: '2026-12-10',
        },
        {
          platform: 'douyin',
          video_id: '7720000000000000002',
          url: 'https://www.douyin.com/video/7720000000000000002',
          title: '冷库收藏旧视频（仍在收藏里）',
          author: 'OtherAuthor',
          source_list: '收藏',
          published_at: '2026-12-01',
        },
        {
          platform: 'douyin',
          video_id: '7720000000000000003',
          url: 'https://www.douyin.com/video/7720000000000000003',
          title: '全新收藏视频',
          author: 'NewAuthor',
          source_list: '收藏',
          published_at: '2026-12-20',
        },
      ]),
      'utf8'
    );

    const out = execFileSync(
      process.execPath,
      [path.join(APP_ROOT, 'src', 'server', 'pipeline.mjs'), 'plan', '--catalog-file', catalogPath],
      {
        cwd: APP_ROOT,
        encoding: 'utf8',
        env: { ...process.env, CLIPVAULT_DATA_DIR: tmpDir },
      }
    );
    const parsed = JSON.parse(out);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.mode, 'incremental');
    assert.equal(parsed.upgraded_from_cold_count, 1);
    assert.equal(parsed.new_candidates_count, 2);
    assert.deepEqual(parsed.recommended_top_n, ['douyin:7720000000000000001', 'douyin:7720000000000000003']);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

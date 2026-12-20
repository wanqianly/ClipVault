import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createDatabase } from '../src/server/db.mjs';

describe('Followed Creators & Creator Zone (regression for v2.0 bugs)', () => {
  let tmpDir;
  let store;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-creators-'));
    store = createDatabase(path.join(tmpDir, 'clipvault.db'), tmpDir);
    store.importItems(
      [
        {
          video_key: 'douyin:a1',
          platform: 'douyin',
          title: '博主A最新干货',
          author: '博主Alpha',
          author_sec_uid: 'sec_alpha_001',
          published_at: '2026-12-19',
          collected_at: '2026-12-19',
          category: 'AI工具',
          tldr: '博主A的一号总结',
          penetration_level: 'L4',
        },
        {
          video_key: 'douyin:a2',
          platform: 'douyin',
          title: '博主A历史精品',
          author: '博主Alpha',
          author_sec_uid: 'sec_alpha_001',
          published_at: '2026-12-10',
          collected_at: '2026-12-11',
          category: 'AI工具',
          tldr: '博主A的二号总结',
          penetration_level: 'L4',
        },
        {
          video_key: 'douyin:b1',
          platform: 'douyin',
          title: '博主B深度复盘',
          author: '博主Beta',
          author_sec_uid: 'sec_beta_002',
          published_at: '2026-12-18',
          collected_at: '2026-12-18',
          category: '效率工作流',
          tldr: '博主B的一号总结',
          penetration_level: 'L4',
        },
      ],
      'test'
    );
  });

  afterEach(() => {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('tracks multiple followed creators independently and filters cleanly by creator_id', () => {
    const a = store.upsertFollowedCreator({ platform: 'douyin', nickname: '博主Alpha', sec_uid: 'sec_alpha_001' });
    const b = store.upsertFollowedCreator({ platform: 'douyin', nickname: '博主Beta', sec_uid: 'sec_beta_002' });

    const allZone = store.listCreatorZoneItems();
    assert.equal(allZone.creators.length, 2);
    assert.equal(allZone.total, 3);
    assert.deepEqual(
      allZone.items.map((x) => x.video_key),
      ['douyin:a1', 'douyin:b1', 'douyin:a2']
    );

    const onlyA = store.listCreatorZoneItems({ creator_id: a.id });
    assert.equal(onlyA.total, 2);
    assert.ok(onlyA.items.every((x) => x.author === '博主Alpha'));

    const onlyB = store.listCreatorZoneItems({ creator_id: b.id });
    assert.equal(onlyB.total, 1);
    assert.equal(onlyB.items[0].video_key, 'douyin:b1');
  });

  it('removes unfollowed creator videos from Creator Zone immediately while preserving them in main vault', () => {
    const a = store.upsertFollowedCreator({ platform: 'douyin', nickname: '博主Alpha', sec_uid: 'sec_alpha_001' });
    const b = store.upsertFollowedCreator({ platform: 'douyin', nickname: '博主Beta', sec_uid: 'sec_beta_002' });

    assert.equal(store.listCreatorZoneItems().total, 3);
    assert.equal(store.getStats().creator_zone_count, 3);

    // Unfollow A -> A's videos must disappear from Creator Zone & stats count immediately
    const removedA = store.removeFollowedCreator(a.id);
    assert.equal(removedA, true);

    const afterRemoveA = store.listCreatorZoneItems();
    assert.equal(afterRemoveA.creators.length, 1);
    assert.equal(afterRemoveA.total, 1);
    assert.deepEqual(
      afterRemoveA.items.map((x) => x.video_key),
      ['douyin:b1']
    );
    assert.equal(store.getStats().creator_zone_count, 1);

    // Unfollow B -> Creator Zone must become completely empty (0 ghost items)
    assert.equal(store.removeFollowedCreator(b.id), true);
    const afterRemoveAll = store.listCreatorZoneItems();
    assert.equal(afterRemoveAll.creators.length, 0);
    assert.equal(afterRemoveAll.total, 0);
    assert.equal(store.getStats().creator_zone_count, 0);

    // Main library must still retain all 3 videos safely
    assert.equal(store.listItems({ status: 'all' }).length, 3);
  });

  it('ignores stale creator_zone=1 flags if a creator is no longer in followed_creators', () => {
    const a = store.upsertFollowedCreator({ platform: 'douyin', nickname: '博主Alpha', sec_uid: 'sec_alpha_001' });
    // Even if an external/historical video has creator_zone=1 without an active followed creator, unfollowing must clear it
    store.db.prepare('UPDATE videos SET creator_zone = 1 WHERE video_key = ?').run('douyin:a1');
    store.removeFollowedCreator(a.id);
    assert.equal(store.listCreatorZoneItems().total, 0);
    assert.equal(store.getStats().creator_zone_count, 0);
  });
});

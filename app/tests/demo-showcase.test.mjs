import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase } from '../src/server/db.mjs';
import { resolveDemoAssetsDir } from '../src/server/demo-showcase.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '..');

describe('Built-in 3.1 Showcase Demo Video lifecycle', () => {
  let tmpDir;
  let store;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-demo-'));
    store = createDatabase(path.join(tmpDir, 'clipvault.db'), tmpDir);
  });

  afterEach(() => {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('ships real playable 3.1 MP4 + cover + 8 keyframes and cleanly removes demo without touching real items', () => {
    const demoDir = resolveDemoAssetsDir(APP_ROOT);
    assert.ok(fs.existsSync(path.join(demoDir, 'clipvault_demo_3.1.mp4')), 'demo MP4 must exist');
    assert.ok(fs.existsSync(path.join(demoDir, 'cover.jpg')), 'demo cover must exist');

    // Add 1 real user video first
    store.importItems(
      [
        {
          video_key: 'douyin:real_1',
          platform: 'douyin',
          title: '真实用户收藏视频',
          author: '真实博主',
          category: 'AI工具',
          tldr: '一条受保护的真实收藏',
          penetration_level: 'L4',
        },
      ],
      'agent'
    );

    const loaded = store.loadDemoData(APP_ROOT);
    assert.ok(loaded.demo_item_id, 'should return demo_item_id');
    assert.equal(loaded.demo_item.is_demo, true);
    assert.equal(loaded.demo_item.local_video_path, '/api/demo-assets/clipvault_demo_3.1.mp4');
    assert.equal(loaded.demo_item.keyframes.length, 8);
    assert.equal(loaded.demo_item.key_points.length, 8);
    assert.equal(store.getStats().counts.demo, 1);

    // Clear demo must remove demo cleanly while preserving real item
    const cleared = store.clearDemoData();
    assert.equal(cleared.deleted, 1);
    assert.equal(store.getStats().counts.demo, 0);
    assert.equal(store.listItems({ status: 'all' }).length, 1);
    assert.equal(store.listItems({ status: 'all' })[0].video_key, 'douyin:real_1');
  });
});

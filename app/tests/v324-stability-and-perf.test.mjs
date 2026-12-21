import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { createDatabase } from '../src/server/db.mjs';
import { computeStorageStatus, invalidateStorageCache } from '../src/server/video-cache.mjs';

function makeTempDir(prefix = 'cv-v324-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function httpRequest(port, method, urlPath, bodyObj = null) {
  return new Promise((resolve, reject) => {
    const raw = bodyObj ? JSON.stringify(bodyObj) : null;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: urlPath,
        method,
        headers: raw
          ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(raw) }
          : {},
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try { json = JSON.parse(text); } catch {}
          resolve({ status: res.statusCode, text, json, headers: res.headers });
        });
      }
    );
    req.on('error', reject);
    if (raw) req.write(raw);
    req.end();
  });
}

describe('v3.2.4 stability, SQL projection & performance guards', () => {
  it('supports compact listItems without losing full-text transcript search or strict domain isolation', () => {
    const dir = makeTempDir();
    let store;
    try {
      store = createDatabase(path.join(dir, 'clipvault.db'), path.join(dir, 'clipvault.config.json'));
      store.upsertFollowedCreator({ platform: 'douyin', nickname: '精选主库博主', role: 'follow' });
      store.upsertFollowedCreator({ platform: 'douyin', nickname: '对标隔离博主', role: 'benchmark' });

      store.importItems(
        [
          {
            video_key: 'douyin:1001',
            platform: 'douyin',
            title: '主库视频一',
            author: '精选主库博主',
            tags: ['效率', 'AI'],
            resources: ['Cursor IDE'],
            transcript: '[00:12] 这里讲解了非常关键的零回流缩放技巧\n[00:45] 第二段总结',
            raw_text: 'X'.repeat(4000),
            rating: 5,
            penetration_level: 'L4',
            workspace_scope: 'vault',
          },
          {
            video_key: 'douyin:1002',
            platform: 'douyin',
            title: '主库视频二',
            author: '其他博主',
            tags: ['AI', '编程'],
            resources: ['Cursor'],
            transcript: '[00:05] 另一段测试文稿',
            raw_text: 'Y'.repeat(4000),
            rating: 4,
            penetration_level: 'L3',
            workspace_scope: 'vault',
          },
          {
            video_key: 'douyin:2001',
            platform: 'douyin',
            title: '对标视频隔离测试',
            author: '对标隔离博主',
            tags: ['AI', '效率'],
            resources: ['Cursor'],
            workspace_scope: 'benchmark',
            deconstruct_status: 'queued_now',
          },
        ],
        'test',
        'seed'
      );

      // Compact list strips transcript/raw_text/related while keeping flags
      const compactList = store.listItems({ compact: true });
      assert.equal(compactList.length, 2);
      const c1 = compactList.find((x) => x.video_key === 'douyin:1001');
      assert.ok(c1);
      assert.equal(c1.transcript, '');
      assert.equal(c1.raw_text, '');
      assert.equal(c1.has_transcript, true);
      assert.ok(c1.transcript_length > 20);
      assert.deepEqual(c1.related, []);

      // Search with compact still matches inside transcript and returns timecode
      const searchHits = store.listItems({ compact: true, q: '零回流缩放技巧' });
      assert.equal(searchHits.length, 1);
      assert.equal(searchHits[0].video_key, 'douyin:1001');
      assert.equal(searchHits[0].match_timestamp, '00:12');
      assert.equal(searchHits[0].transcript, '');

      // getItemById with includeRelated hydrates full transcript and strictly isolated related peers
      const full1 = store.getItemById(c1.id, { includeRelated: true });
      assert.ok(full1.transcript.includes('零回流缩放技巧'));
      assert.equal(full1.related.length, 1);
      assert.equal(full1.related[0].title, '主库视频二');
      assert.ok(!full1.related.some((r) => r.author === '对标隔离博主'));

      // Lightweight stats projection matches exact counts including creator_zone_count & compound_stats
      const stats = store.getStats();
      assert.equal(stats.counts.all, 2);
      assert.equal(stats.counts.high_rating, 2);
      assert.equal(stats.levels.L4, 1);
      assert.equal(stats.levels.L3, 1);
      assert.equal(stats.creator_zone_count, 1);
      assert.equal(stats.compound_stats.creators_count, 1);
      assert.equal(stats.compound_stats.videos_count, 1);
      assert.equal(stats.compound_stats.queued_now_count, 1);
    } finally {
      try { store?.close(); } catch {}
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('caches computeStorageStatus briefly and honors invalidateStorageCache', () => {
    const dir = makeTempDir('cv-storage-');
    const mediaDir = path.join(dir, 'media');
    fs.mkdirSync(mediaDir, { recursive: true });
    let store;
    try {
      store = createDatabase(path.join(dir, 'clipvault.db'), path.join(dir, 'clipvault.config.json'));
      invalidateStorageCache();
      const s1 = computeStorageStatus({ appRoot: dir, dataDir: dir, mediaDir, store });
      const sampleFile = path.join(mediaDir, 'sample.mp4');
      fs.writeFileSync(sampleFile, Buffer.alloc(64 * 1024, 1));
      const s2Cached = computeStorageStatus({ appRoot: dir, dataDir: dir, mediaDir, store });
      assert.equal(s2Cached.video_bytes, s1.video_bytes);
      invalidateStorageCache();
      const s3Fresh = computeStorageStatus({ appRoot: dir, dataDir: dir, mediaDir, store });
      assert.equal(s3Fresh.video_bytes, s1.video_bytes + 64 * 1024);
    } finally {
      try { store?.close(); } catch {}
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('serves /api/items?compact=1, /api/items/:id, /api/doctor/install-cancel and rejects malformed URLs without crashing', async () => {
    const dir = makeTempDir('cv-srv-');
    const port = 4791;
    const serverEntry = path.resolve(process.cwd(), 'src/server/server.mjs');
    const child = spawn(process.execPath, [serverEntry], {
      env: {
        ...process.env,
        CLIPVAULT_DATA_DIR: dir,
        CLIPVAULT_HOST: '127.0.0.1',
        CLIPVAULT_PORT: String(port),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    try {
      let ready = false;
      for (let i = 0; i < 30; i++) {
        try {
          const h = await httpRequest(port, 'GET', '/api/health');
          if (h.status === 200 && h.json?.ok) { ready = true; break; }
        } catch {}
        await new Promise((r) => setTimeout(r, 150));
      }
      assert.equal(ready, true, 'server failed to start');

      await httpRequest(port, 'POST', '/api/import', {
        items: [
          {
            video_key: 'douyin:888000111222',
            platform: 'douyin',
            title: '服务端精简接口测试',
            author: '测试博主',
            transcript: '[00:08] 服务端按需详情测试文本',
            tags: ['测试'],
          },
        ],
      });

      const listRes = await httpRequest(port, 'GET', '/api/items?compact=1');
      assert.equal(listRes.status, 200);
      assert.equal(listRes.json.items.length, 1);
      assert.equal(listRes.json.items[0].transcript, '');
      assert.equal(listRes.json.items[0].has_transcript, true);

      const id = listRes.json.items[0].id;
      const detailRes = await httpRequest(port, 'GET', `/api/items/${id}`);
      assert.equal(detailRes.status, 200);
      assert.ok(detailRes.json.transcript.includes('按需详情测试文本'));

      const cancelRes = await httpRequest(port, 'POST', '/api/doctor/install-cancel', {});
      assert.equal(cancelRes.status, 200);
      assert.equal(cancelRes.json.ok, true);

      const badUrlRes = await httpRequest(port, 'GET', '/api/media/%E0%A4%A');
      assert.equal(badUrlRes.status, 400);
    } finally {
      try { await httpRequest(port, 'POST', '/api/shutdown', {}); } catch {}
      await new Promise((r) => setTimeout(r, 250));
      try { child.kill(); } catch {}
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

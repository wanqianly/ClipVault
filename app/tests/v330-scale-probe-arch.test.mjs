import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createDatabase } from '../src/server/db.mjs';
import {
  detectPlatformFromTarget,
  extractUrlFromText,
} from '../src/server/adapter-probe.mjs';
import {
  buildRowOffsets,
  computeGridColumns,
  findVisibleRowRange,
} from '../src/renderer/lib/virtualGridCore.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_PATH = path.resolve(__dirname, '../src/server/server.mjs');

function reqHttp(port, method, urlPath, body = null) {
  return new Promise((resolve, reject) => {
    const payload = body !== null ? JSON.stringify(body) : null;
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: urlPath,
        method,
        headers: payload
          ? {
              'Content-Type': 'application/json',
              'Content-Length': Buffer.byteLength(payload),
            }
          : {},
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          let json = null;
          try { json = JSON.parse(text); } catch {}
          resolve({ status: res.statusCode || 0, text, json });
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function waitForHealth(port, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await reqHttp(port, 'GET', '/api/health');
      if (r.status === 200 && r.json?.ok) return r.json;
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`server did not start on port ${port}`);
}

test('v3.3.0 modular db.mjs preserves full repo contract and scales cleanly to 1,500 items', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-v330-scale-'));
  const dbPath = path.join(tmpDir, 'clipvault.sqlite');
  const store = createDatabase(dbPath);
  try {
    // 1. Verify modular repo exports remain 100% intact
    const requiredMethods = [
      'getConfig', 'saveConfig', 'getStyleMemory', 'listItems', 'getItemById',
      'updateItem', 'deleteItem', 'batchUpdateItems', 'getStats',
      'listFollowedCreators', 'upsertFollowedCreator', 'removeFollowedCreator',
      'setVideoWorkspaceScope', 'saveVideoDeconstruct', 'listCompoundTasks',
      'enqueueCompoundTask', 'updateCompoundTask', 'deleteCompoundTask',
      'getCreatorPersona', 'saveCreatorPersona', 'getCompoundStudioOverview',
      'listCreatorZoneItems', 'listDistilledNotes', 'getDistilledNoteById',
      'createDistilledNote', 'updateDistilledNote', 'deleteDistilledNote',
      'getDistilleryStats',
    ];
    for (const m of requiredMethods) {
      assert.equal(typeof store[m], 'function', `missing store.${m}`);
    }

    // 2. Seed 1,500 realistic records with long transcripts & raw_text
    const longTranscript = Array.from({ length: 12 }, (_, i) => `[00:${String(i * 5).padStart(2, '0')}] 这是第 ${i + 1} 段实战讲解内容，涵盖性能基准与架构拆分方法。`).join('\n');
    const longRawText = 'RAW_BODY '.repeat(120);
    const items = Array.from({ length: 1500 }, (_, i) => ({
      video_key: `douyin:scale_${String(i + 1).padStart(5, '0')}`,
      platform: i % 5 === 0 ? 'bilibili' : 'douyin',
      title: `千条压测样片 #${i + 1}：高并发架构与本地知识库实战`,
      author: `压测作者_${i % 40}`,
      url: `https://www.douyin.com/video/740000000${String(i).padStart(6, '0')}`,
      source_list: i % 3 === 0 ? '喜爱' : '收藏',
      category: ['AI大模型', '效率工具', '编程实战', '商业认知'][i % 4],
      content_type: '动手教程',
      penetration_level: 'L4',
      rating: (i % 5) + 1,
      digg_count: i * 17,
      tldr: `这是第 ${i + 1} 条测试视频的核心一句话结论。`,
      key_points: [`[00:05] 核心要点 ${i + 1}`],
      steps: ['步骤一'],
      transcript: i === 777 ? `${longTranscript}\n[03:18] 独特暗号：量子折跃索引基准` : longTranscript,
      raw_text: longRawText,
      collected_at: '2026-12-21',
    }));
    const imported = store.importItems(items, 'scale-test', '1500 items benchmark');
    assert.equal(imported.inserted, 1500);

    // 3. Compact vs Full payload comparison
    const t0 = Date.now();
    const compact = store.listItems({ compact: true });
    const compactMs = Date.now() - t0;
    const full = store.listItems({ compact: false });
    const compactBytes = Buffer.byteLength(JSON.stringify(compact));
    const fullBytes = Buffer.byteLength(JSON.stringify(full));

    assert.equal(compact.length, 1500);
    assert.equal(compact[0].has_transcript, true);
    assert.equal(compact[0].transcript, '');
    assert.equal(compact[0].raw_text, '');
    assert.ok(compactBytes < fullBytes * 0.45, `expected >=55% shrink: compact=${compactBytes} full=${fullBytes}`);

    // 4. Stats projection accuracy
    const s0 = Date.now();
    const stats = store.getStats();
    const statsMs = Date.now() - s0;
    assert.equal(stats.counts.all, 1500);
    assert.ok(statsMs < 2000, `getStats too slow: ${statsMs}ms`);

    // 5. FTS5 search still locates transcript timecode accurately under compact mode
    const found = store.listItems({ q: '量子折跃索引基准', compact: true });
    assert.equal(found.length, 1);
    assert.equal(found[0].match_seconds, 198);

    console.log(
      `[v3.3.0 1500-item benchmark] full=${(fullBytes / 1024 / 1024).toFixed(2)}MB -> compact=${(compactBytes / 1024 / 1024).toFixed(2)}MB (-${((1 - compactBytes / fullBytes) * 100).toFixed(1)}%), listCompact=${compactMs}ms, getStats=${statsMs}ms`
    );
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('v3.3.0 virtualGridCore computes bounded windows for 1,500 cards across variable row heights', () => {
  assert.equal(computeGridColumns(1100, 336, 16), 3);
  assert.equal(computeGridColumns(1440, 336, 16), 4);
  assert.equal(computeGridColumns(300, 336, 16), 1);

  const rowCount = 500; // 1,500 cards @ 3 cols
  const measured = new Map();
  for (let i = 0; i < rowCount; i++) {
    measured.set(i, i % 3 === 0 ? 360 : i % 3 === 1 ? 480 : 520);
  }
  const { offsets, totalHeight } = buildRowOffsets(rowCount, measured, 436, 16);
  assert.equal(offsets.length, rowCount);
  assert.ok(totalHeight > 200_000);

  for (const scrollTop of [0, Math.floor(totalHeight / 2), totalHeight - 700]) {
    const r = findVisibleRowRange({
      offsets,
      rowCount,
      totalHeight,
      scrollTop,
      viewportHeight: 860,
      overscanRows: 3,
      gap: 16,
    });
    assert.ok(r.startRow >= 0 && r.startRow <= r.endRow && r.endRow < rowCount);
    const renderedRows = r.endRow - r.startRow + 1;
    assert.ok(renderedRows <= 12, `too many rows mounted: ${renderedRows}`);
    assert.ok(r.topSpacer >= 0 && r.bottomSpacer >= 0);
  }
});

test('v3.3.0 adapter-probe validates 6 platforms, extracts share-text URLs, and blocks SSRF', async () => {
  // Share-text extraction
  assert.equal(
    extractUrlFromText('7.43 复制打开抖音，看看【测试作品】 https://v.douyin.com/iAbCdEfG/。'),
    'https://v.douyin.com/iAbCdEfG/'
  );

  // All 6 official platforms
  assert.equal(detectPlatformFromTarget('https://v.douyin.com/abc/').platform, 'douyin');
  assert.equal(detectPlatformFromTarget('https://b23.tv/xyz').platform, 'bilibili');
  assert.equal(detectPlatformFromTarget('https://xhslink.com/a/123').platform, 'xiaohongshu');
  assert.equal(detectPlatformFromTarget('https://v.kuaishou.com/k123').platform, 'kuaishou');
  assert.equal(detectPlatformFromTarget('https://youtu.be/dQw4w9WgXcQ').platform, 'youtube');
  assert.equal(detectPlatformFromTarget('', { explicitPlatform: 'channels' }).platform, 'channels');

  // Strict SSRF & allowlist blocking
  for (const badUrl of [
    'http://127.0.0.1:4688/api/health',
    'http://localhost:8080/admin',
    'http://169.254.169.254/latest/meta-data/',
    'https://evil-example.com/video/123',
    'file:///C:/Windows/win.ini',
  ]) {
    const res = detectPlatformFromTarget(badUrl);
    assert.equal(res.ok, false, `should block ${badUrl}`);
    assert.equal(res.status, 'unsupported_url');
  }

  // Live HTTP route test on isolated port
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-v330-http-'));
  const port = 14800 + Math.floor(Math.random() * 600);
  const child = spawn(process.execPath, [SERVER_PATH], {
    env: {
      ...process.env,
      CLIPVAULT_PORT: String(port),
      CLIPVAULT_DATA_DIR: tmpData,
    },
    stdio: 'ignore',
  });
  try {
    const health = await waitForHealth(port);
    assert.equal(health.ok, true);

    const badResp = await reqHttp(port, 'POST', '/api/adapters/probe-url', {
      url: 'http://127.0.0.1:4688/api/health',
    });
    assert.equal(badResp.status, 400);
    assert.equal(badResp.json?.ok, false);

    const chResp = await reqHttp(port, 'POST', '/api/adapters/probe-url', {
      platform: 'channels',
      url: '',
    });
    assert.equal(chResp.status, 200);
    assert.equal(chResp.json?.ok, true);
    assert.equal(chResp.json?.platform, 'channels');
    assert.ok(Array.isArray(chResp.json?.checks) && chResp.json.checks.length >= 3);
  } finally {
    child.kill();
    await new Promise((r) => setTimeout(r, 250));
    fs.rmSync(tmpData, { recursive: true, force: true });
  }
});

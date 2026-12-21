import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createDatabase } from '../src/server/db.mjs';
import { DEMO_VIDEO_KEY } from '../src/server/demo-showcase.mjs';
import { createVaultBackup, restoreVaultBackup } from '../src/server/backup-manager.mjs';
import { buildDownloadCandidates, isAllowedReleaseUrl, parseSha256SumsText, verifyDownloadedBinary } from '../src/server/updater-utils.mjs';
import { isAllowedLocalRequest } from '../src/server/request-guard.mjs';
import { scanRepairQueue } from '../src/server/repair-engine.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '..');

describe('v3.2 Reliability, FTS5 Search, Bulk Ops, Backup Privacy & Updater Security', () => {
  it('auto-cleans obsolete v2.0 demo record on boot and keeps only current showcase demo', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-demo-mig-'));
    try {
      const dbPath = path.join(tmpDir, 'clipvault.db');
      const store1 = createDatabase(dbPath, path.join(tmpDir, 'clipvault.config.json'));
      // Simulate legacy v2.0 broken demo row left over from older version
      const now = new Date().toISOString();
      store1.db
        .prepare(`
          INSERT INTO videos (video_key, platform, title, collected_at, local_video_path, is_demo, created_at, updated_at)
          VALUES ('demo:clipvault-2.0-showcase', 'douyin', 'Legacy 2.0 Demo', '2026-12-18', '/api/demo-assets/clipvault_demo_2.0.mp4', 1, ?, ?)
        `)
        .run(now, now);
      store1.close();

      // Re-opening DB must automatically purge the obsolete 2.0 demo row (preventing 404 black screen)
      const store2 = createDatabase(dbPath, path.join(tmpDir, 'clipvault.config.json'));
      const leftover = store2.db.prepare("SELECT * FROM videos WHERE video_key = 'demo:clipvault-2.0-showcase'").get();
      assert.equal(leftover, undefined, 'Legacy 2.0 demo record must be purged on boot');

      // Loading showcase demo produces exactly 1 demo pointing to current 3.1/3.2 asset
      const loaded = store2.loadDemoData(APP_ROOT);
      assert.equal(loaded.demo_item.video_key, DEMO_VIDEO_KEY);
      assert.equal(store2.getStats().counts.demo, 1);
      store2.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('keeps penetration_runs idempotent for same session and caps inflated idle duration', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-run-idem-'));
    try {
      const store = createDatabase(path.join(tmpDir, 'clipvault.db'), path.join(tmpDir, 'clipvault.config.json'));
      const started = '2026-12-20T07:04:23.794Z';
      const id1 = store.recordPenetrationRun({
        mode: 'incremental',
        platforms: ['douyin'],
        scopes: ['favorite'],
        target_count: 2,
        success_count: 1,
        duration_sec: 11309,
        active_duration_sec: 48,
        summary: 'first commit',
        started_at: started,
        finished_at: '2026-12-20T09:50:11.000Z',
      });
      const id2 = store.recordPenetrationRun({
        mode: 'incremental',
        platforms: ['douyin'],
        scopes: ['favorite'],
        target_count: 2,
        success_count: 2,
        duration_sec: 11800,
        active_duration_sec: 72,
        summary: 'second commit updated',
        started_at: started,
        finished_at: '2026-12-20T10:12:53.000Z',
      });

      assert.equal(id1, id2, 'Same session (started_at + mode) must update existing row, not duplicate');
      const runs = store.listPenetrationRuns(10);
      assert.equal(runs.length, 1);
      assert.equal(runs[0].success_count, 2);
      assert.equal(runs[0].duration_sec, 72, 'Must prefer realistic active duration over 3h idle gap');
      store.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('powers FTS5 search with exact [MM:SS] transcript jump-point extraction and multi-term note search', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-fts-'));
    try {
      const store = createDatabase(path.join(tmpDir, 'clipvault.db'), path.join(tmpDir, 'clipvault.config.json'));
      store.importItems([
        {
          video_key: 'douyin:fts_01',
          platform: 'douyin',
          title: 'Claude Code 深度架构拆解',
          author: 'AI极客',
          category: 'AI编程',
          tldr: '用子代理并行重构大型项目减少上下文污染',
          key_points: ['[00:15] 初始化上下文边界', '[01:42] 使用 FTS5 加速本地知识库搜索'],
          transcript: '[00:15] 今天演示工作流隔离\n[01:42] 当你的本地视频达到上千条时，SQLite FTS5 可以毫秒级命中关键词',
          penetration_level: 'L4',
        },
        {
          video_key: 'douyin:fts_02',
          platform: 'douyin',
          title: '家庭意面零失败配方',
          author: '厨房笔记',
          category: '生活好物',
          tldr: '水煮 8 分钟配黑胡椒奶油酱',
          transcript: '[00:10] 先把盐放进沸水里',
          penetration_level: 'L3',
        },
      ]);

      const hits = store.listItems({ q: 'SQLite FTS5' });
      assert.equal(hits.length, 1);
      assert.equal(hits[0].video_key, 'douyin:fts_01');
      assert.equal(hits[0].match_timestamp, '01:42');
      assert.equal(hits[0].match_seconds, 102);

      // Multi-term search on Personal Distillery notes
      store.createDistilledNote({
        title: 'AI Agent 记忆架构笔记',
        summary: '分层检索与 FTS5 实战',
        content_md: '结合 SQLite 与本地 Markdown 镜像实现零锁定。',
        category: '知识沉淀',
        tags: ['Agent', 'FTS5'],
      });
      const noteHits = store.listDistilledNotes({ q: 'Agent SQLite' });
      assert.equal(noteHits.length, 1);
      store.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('batch-releases local video cache & deletes items without ever harming Personal Distillery notes', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-batch-'));
    try {
      const mediaDir = path.join(tmpDir, 'media');
      fs.mkdirSync(path.join(mediaDir, 'v1'), { recursive: true });
      fs.mkdirSync(path.join(mediaDir, 'v2'), { recursive: true });
      const mp4_1 = path.join(mediaDir, 'v1', 'video.mp4');
      const mp4_2 = path.join(mediaDir, 'v2', 'video.mp4');
      fs.writeFileSync(mp4_1, Buffer.alloc(65536, 1));
      fs.writeFileSync(mp4_2, Buffer.alloc(32768, 2));

      const store = createDatabase(path.join(tmpDir, 'clipvault.db'), path.join(tmpDir, 'clipvault.config.json'));
      const imp = store.importItems([
        { video_key: 'douyin:b1', platform: 'douyin', title: '视频1', category: 'AI', local_video_path: '/api/media/v1/video.mp4', tldr: '摘要1', penetration_level: 'L4' },
        { video_key: 'douyin:b2', platform: 'douyin', title: '视频2', category: 'AI', local_video_path: '/api/media/v2/video.mp4', tldr: '摘要2', penetration_level: 'L4' },
      ]);
      const [id1, id2] = imp.touched_ids;

      // Link a personal distilled note to video 1
      const note = store.createDistilledNote({
        title: '我亲手写的精华沉淀',
        content_md: '删原片绝不能丢这篇笔记！',
        source_videos: [{ video_id: id1, video_key: 'douyin:b1', title: '视频1', author: 'A', platform: 'douyin', url: '' }],
      });

      // 1. Batch release local media only
      const rel = store.batchUpdateItems({ ids: [id1, id2], action: 'release_media', mediaDir });
      assert.equal(rel.affected, 2);
      assert.equal(rel.freed_bytes, 65536 + 32768);
      assert.equal(fs.existsSync(mp4_1), false);
      assert.equal(fs.existsSync(mp4_2), false);
      assert.equal(store.getItemById(id1).local_video_path, '');
      assert.equal(store.getItemById(id1).tldr, '摘要1');

      // 2. Batch category update
      const cat = store.batchUpdateItems({ ids: [id1, id2], action: 'category', category: '精选工具' });
      assert.equal(cat.affected, 2);
      assert.equal(store.getItemById(id2).category, '精选工具');

      // 3. Batch delete must preserve personal distilled note!
      const del = store.batchUpdateItems({ ids: [id1], action: 'delete', mediaDir });
      assert.equal(del.affected, 1);
      assert.equal(store.getItemById(id1), null);
      const survivedNote = store.getDistilledNoteById(note.id);
      assert.ok(survivedNote, 'Personal distilled note must survive batch video deletion');
      assert.equal(survivedNote.content_md, '删原片绝不能丢这篇笔记！');
      store.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('exports full-vault ZIP backup excluding auth cookies and safely restores with rollback point', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-backup-'));
    try {
      const dbPath = path.join(tmpDir, 'clipvault.db');
      const authDir = path.join(tmpDir, 'auth');
      fs.mkdirSync(authDir, { recursive: true });
      fs.writeFileSync(path.join(authDir, 'douyin_cookies.json'), '[{"name":"sessionid","value":"TOP_SECRET"}]', 'utf8');

      let store = createDatabase(dbPath, path.join(tmpDir, 'clipvault.config.json'));
      store.importItems([{ video_key: 'douyin:bk1', platform: 'douyin', title: '珍贵收藏', category: 'AI', tldr: '原始摘要', penetration_level: 'L4' }]);
      store.createDistilledNote({ title: '永久个人笔记', content_md: '这是必须备份回来的精华。' });

      const exported = createVaultBackup({ dataDir: tmpDir, dbPath, db: store.db, includeMedia: false });
      assert.equal(exported.ok, true);
      assert.ok(fs.existsSync(exported.path));

      // Verify ZIP NEVER leaks auth cookies!
      const zipEntries = JSON.parse(
        execFileSync('python', ['-c', 'import sys,zipfile,json; z=zipfile.ZipFile(sys.argv[1]); print(json.dumps(z.namelist()))', exported.path], { encoding: 'utf8' })
      );
      assert.ok(zipEntries.includes('clipvault.db'));
      assert.ok(zipEntries.includes('backup_manifest.json'));
      assert.equal(zipEntries.some((n) => /auth|cookie|_state\.json/i.test(n)), false, 'Backup ZIP must NEVER contain cookies/auth');

      // Mutate live DB (delete video & note), then restore
      const curItem = store.listItems({ status: 'all' })[0];
      store.deleteItem(curItem.id);
      assert.equal(store.listItems({ status: 'all' }).length, 0);

      const restored = restoreVaultBackup({
        zipPath: exported.path,
        dataDir: tmpDir,
        dbPath,
        db: store.db,
        onBeforeReplace: () => store.close(),
        onAfterReplace: () => {
          store = createDatabase(dbPath, path.join(tmpDir, 'clipvault.config.json'));
        },
      });
      assert.equal(restored.ok, true);
      assert.ok(restored.safety_backup?.path && fs.existsSync(restored.safety_backup.path), 'Must create pre-restore rollback point');
      assert.equal(store.listItems({ status: 'all' }).length, 1);
      assert.equal(store.listItems({ status: 'all' })[0].title, '珍贵收藏');
      assert.equal(store.listDistilledNotes().length, 1);
      // Local auth cookies on disk remain untouched!
      assert.ok(fs.existsSync(path.join(authDir, 'douyin_cookies.json')));
      store.close();
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('verifies updater multi-mirror fallback, URL allowlist, and strict SHA-256 tamper rejection', () => {
    const rawUrl = 'https://github.com/wanqianly/ClipVault/releases/download/v3.2.0/ClipVault-Setup-3.2.0.exe';
    assert.equal(isAllowedReleaseUrl(rawUrl), true);
    assert.equal(isAllowedReleaseUrl('https://evil.example.com/ClipVault-Setup-3.2.0.exe'), false);
    assert.equal(isAllowedReleaseUrl(`https://ghfast.top/${rawUrl}`), false);

    const mirrorFirst = buildDownloadCandidates(rawUrl, true);
    assert.equal(mirrorFirst.length, 7);
    assert.equal(mirrorFirst[0].id, 'ghproxy_org');
    assert.equal(mirrorFirst[1].id, 'ghproxy_edgeone');
    assert.equal(mirrorFirst[2].id, 'ghproxy_cdn');
    assert.equal(mirrorFirst[3].id, 'ghproxy_hk');
    assert.equal(mirrorFirst[4].id, 'wget_la');
    assert.equal(mirrorFirst[5].id, 'ghproxy_com');
    assert.equal(mirrorFirst[6].id, 'direct');

    const directFirst = buildDownloadCandidates(rawUrl, false);
    assert.equal(directFirst.length, 7);
    assert.equal(directFirst[0].id, 'direct');
    assert.equal(directFirst[1].id, 'ghproxy_org');

    const sums = parseSha256SumsText(
      'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa  ClipVault-Setup-3.2.0.exe\n' +
      'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb *ClipVault-3.2.0-Portable.exe\n'
    );
    assert.equal(sums['ClipVault-Setup-3.2.0.exe'], 'a'.repeat(64));
    assert.equal(sums['ClipVault-3.2.0-Portable.exe'], 'b'.repeat(64));

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-upd-'));
    try {
      const fakeExe = path.join(tmpDir, 'fake.exe');
      const payload = Buffer.concat([Buffer.from([0x4d, 0x5a]), Buffer.alloc(2048, 0x41)]);
      fs.writeFileSync(fakeExe, payload);
      const realSha = crypto.createHash('sha256').update(payload).digest('hex');

      const pass = verifyDownloadedBinary(fakeExe, realSha, 1024);
      assert.equal(pass.ok, true);
      assert.equal(pass.sha256Verified, true);

      const tampered = verifyDownloadedBinary(fakeExe, 'f'.repeat(64), 1024);
      assert.equal(tampered.ok, false);
      assert.match(tampered.reason, /SHA-256/);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('blocks DNS rebinding Hosts and non-local mutating Origins while allowing CLI & local dev UI', () => {
    assert.equal(isAllowedLocalRequest({ method: 'POST', headers: { host: '127.0.0.1:4688' } }).ok, true);
    assert.equal(isAllowedLocalRequest({ method: 'POST', headers: { host: 'localhost:4688', origin: 'http://localhost:5178' } }).ok, true);
    assert.equal(isAllowedLocalRequest({ method: 'POST', headers: { host: '127.0.0.1:4688', origin: 'null' } }).ok, true);
    assert.equal(isAllowedLocalRequest({ method: 'POST', headers: { host: '127.0.0.1:4688', origin: 'file://' } }).ok, true);
    assert.equal(isAllowedLocalRequest({ method: 'POST', headers: { host: '127.0.0.1:4688', origin: 'https://evil.example.com' } }).ok, false);
    assert.equal(isAllowedLocalRequest({ method: 'GET', headers: { host: 'evil.example.com:4688' } }).ok, false);
  });

  it('aligns platform_accounts schedules with config and skips recently checked 0-comment items', () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-v323-'));
    let store = null;
    try {
      store = createDatabase(path.join(tmpDir, 'clipvault.db'), path.join(tmpDir, 'clipvault.config.json'));
      store.saveConfig({ platforms: ['douyin'], schedule: { enabled: true, time: '22:30' } });
      const accounts = store.getPlatforms();
      const dy = accounts.find((a) => a.platform === 'douyin');
      const ch = accounts.find((a) => a.platform === 'channels');
      assert.equal(dy.schedule_enabled, true);
      assert.equal(dy.schedule_cron, '30 22 * * *');
      if (ch) assert.equal(ch.schedule_enabled, false);

      const imported = store.importItems(
        [
          {
            video_key: 'douyin:999000111222',
            platform: 'douyin',
            video_id: '999000111222',
            title: 'Zero comment video',
            url: 'https://www.douyin.com/video/999000111222',
          },
        ],
        'agent',
        'test'
      );
      const vidId = imported.touched_ids[0];
      const before = scanRepairQueue(store, path.join(tmpDir, 'media'), { probeMp4: false });
      assert.equal(before.counts.missing_comments, 1);

      store.markCommentsChecked(vidId);
      const after = scanRepairQueue(store, path.join(tmpDir, 'media'), { probeMp4: false });
      assert.equal(after.counts.missing_comments, 0);
      assert.equal(after.counts.checked_empty_skipped, 1);
    } finally {
      try { store?.close(); } catch {}
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('doctor.mjs reports yt-dlp and ffprobe status cleanly in JSON mode', () => {
    const out = execFileSync(process.execPath, [path.join(APP_ROOT, 'src', 'server', 'doctor.mjs'), '--json'], {
      encoding: 'utf8',
      timeout: 15000,
    });
    const report = JSON.parse(out);
    assert.ok('yt_dlp' in report, 'doctor must report yt_dlp status');
    assert.ok('ffprobe' in report, 'doctor must report ffprobe status');
    assert.ok('youtube_ready' in report, 'doctor must report youtube_ready flag');
  });
});

describe('v3.2 HTTP Endpoints: Batch Ops, Channels Inbox Drop, Repair Summary & Backup API', () => {
  const PORT = 4722;
  const BASE = `http://127.0.0.1:${PORT}`;
  let tmpDir;
  let serverProc;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-v32-http-'));
    serverProc = spawn(process.execPath, [path.join(APP_ROOT, 'src', 'server', 'server.mjs')], {
      cwd: APP_ROOT,
      env: { ...process.env, CLIPVAULT_DATA_DIR: tmpDir, CLIPVAULT_PORT: String(PORT), CLIPVAULT_APP_VERSION: '3.2.0' },
      stdio: 'ignore',
    });
    const start = Date.now();
    while (Date.now() - start < 10000) {
      try {
        const r = await fetch(`${BASE}/api/health`);
        if (r.ok) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 150));
    }
  });

  after(async () => {
    if (serverProc && !serverProc.killed) {
      const exited = new Promise((resolve) => serverProc.once('exit', resolve));
      serverProc.kill();
      await Promise.race([exited, new Promise((r) => setTimeout(r, 2000))]);
    }
    for (let i = 0; i < 6; i++) {
      try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 120));
      }
    }
  });

  it('handles HTTP batch update, channels drag-drop inbox upload, sync live status, repair summary & ZIP backup', async () => {
    // 1. Seed 2 videos
    const imp = await (
      await fetch(`${BASE}/api/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'test',
          items: [
            { video_key: 'douyin:h1', platform: 'douyin', title: 'HTTP批量一', url: 'https://www.douyin.com/video/7710000000000000001', category: 'AI', tldr: '测一', penetration_level: 'L4' },
            { video_key: 'douyin:h2', platform: 'douyin', title: 'HTTP批量二', url: 'https://www.douyin.com/video/7710000000000000002', category: 'AI', tldr: '测二', penetration_level: 'L4' },
          ],
        }),
      })
    ).json();
    assert.equal(imp.inserted, 2);

    // 2. Batch mark done
    const batchRes = await (
      await fetch(`${BASE}/api/videos/batch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: imp.touched_ids, action: 'status', status: 'done' }),
      })
    ).json();
    assert.equal(batchRes.ok, true);
    assert.equal(batchRes.affected, 2);

    // 3. Repair summary sees 2 videos missing comments
    const rep = await (await fetch(`${BASE}/api/repair/summary`)).json();
    assert.equal(rep.ok, true);
    assert.equal(rep.counts.missing_comments, 2);

    // 4. Live sync status returns cleanly
    const live = await (await fetch(`${BASE}/api/sync/live-status`)).json();
    assert.equal(live.ok, true);
    assert.equal(live.has_active_work, false);

    // 5. Drag-and-drop Channels MP4 inbox upload
    const fakeMp4 = Buffer.alloc(16384, 0x20);
    const upRes = await (
      await fetch(`${BASE}/api/channels/inbox-upload`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/octet-stream',
          'X-File-Name': encodeURIComponent('视频号测试片.mp4'),
          'X-Video-Title': encodeURIComponent('视频号干货实测'),
          'X-Video-Author': encodeURIComponent('测试视频号博主'),
        },
        body: fakeMp4,
      })
    ).json();
    assert.equal(upRes.ok, true);
    assert.equal(upRes.inbox_count, 1);
    assert.ok(fs.existsSync(upRes.path));

    // 6. Export & download ZIP backup
    const expRes = await (
      await fetch(`${BASE}/api/backup/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ include_media: false }),
      })
    ).json();
    assert.equal(expRes.ok, true);
    assert.ok(expRes.download_url);
    const dl = await fetch(`${BASE}${expRes.download_url}`);
    assert.equal(dl.status, 200);
    assert.equal(dl.headers.get('content-type'), 'application/zip');
    const zipBytes = await dl.arrayBuffer();
    assert.ok(zipBytes.byteLength > 200);

    // 7. Reject cross-origin mutating browser requests with HTTP 403
    const csrfRes = await fetch(`${BASE}/api/batch/videos`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil.example.com',
      },
      body: JSON.stringify({ ids: [1], action: 'status', status: 'done' }),
    });
    assert.equal(csrfRes.status, 403);

    // 8. Env doctor API & install action allowlist guard
    const docRes = await (await fetch(`${BASE}/api/doctor`)).json();
    assert.equal(docRes.ok, true);
    assert.ok(docRes.report && 'whisper_models' in docRes.report && 'winget_available' in docRes.report);

    const stRes = await (await fetch(`${BASE}/api/doctor/install-status`)).json();
    assert.equal(stRes.ok, true);
    assert.equal(stRes.running, false);

    const badInstall = await fetch(`${BASE}/api/doctor/install`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'rm_rf_evil' }),
    });
    assert.equal(badInstall.status, 400);
  });
});

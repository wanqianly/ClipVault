import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createDatabase } from '../src/server/db.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '..');
const PORT = 4739;
const BASE_URL = `http://127.0.0.1:${PORT}`;

async function waitForHealth(url, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${url}/api/health`);
      if (r.ok) return await r.json();
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Server did not become healthy in time');
}

describe('v4.0 Shared ClipPro Assets Backend (Zero-Copy SQLite WAL + HTTP + Traversal Guard)', () => {
  let tmpDir;
  let store;
  let sampleVideoId;

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-clippro-'));
    store = createDatabase(path.join(tmpDir, 'clipvault.db'), path.join(tmpDir, 'clipvault.config.json'));
    const imported = store.importItems(
      [
        {
          video_key: 'douyin:shared_001',
          platform: 'douyin',
          video_id: 'shared_001',
          title: '卡点转场教学示例',
          author: '示例剪辑师',
          url: 'https://www.douyin.com/video/shared_001',
          duration: '01:02',
          category: '剪辑技巧',
          tags: ['卡点', '转场'],
          tldr: '前三秒反常识开场 + 120BPM 鼓点切换',
          local_video_path: 'videos/shared_001/video.mp4',
          music_meta: {
            title: 'Night Drive Beat',
            author: 'Demo Musician',
            source_kind: 'platform',
            local_audio_path: 'videos/shared_001/audio.m4a',
            audio_duration_sec: 62.4,
            bpm: 120,
            beat_confidence: 0.78,
            energy_profile: [0.2, 0.5, 0.9, 0.4],
            beat_markers_sec: [0.5, 1.0, 1.5, 2.0],
            highlight_beats_sec: [1.0, 2.0],
          },
        },
      ],
      'test',
      'seed shared asset test'
    );
    sampleVideoId = imported.touched_ids?.[0] || store.listItems({ status: 'all' })[0]?.id;
    assert.ok(sampleVideoId > 0, `expected valid sampleVideoId, got ${JSON.stringify(imported)}`);
  });

  after(() => {
    store?.close();
    if (tmpDir) {
      for (let i = 0; i < 6; i++) {
        try {
          fs.rmSync(tmpDir, { recursive: true, force: true });
          break;
        } catch {}
      }
    }
  });

  it('promotes video music, format, template and draft project idempotently without copying files', () => {
    const p1 = store.promoteVideoToClipProAssets(sampleVideoId, {
      include_music: true,
      include_format: true,
      include_template: true,
      create_project: true,
      aspect_ratio: '9:16',
    });
    assert.ok(p1.music_asset);
    assert.equal(p1.music_asset.audio_path, '/api/media/videos/shared_001/audio.m4a');
    assert.equal(p1.music_asset.bpm, 120);
    assert.deepEqual(p1.music_asset.highlight_beats_sec, [1.0, 2.0]);
    assert.ok(p1.format);
    assert.equal(p1.format.resolution, '1080x1920');
    assert.ok(p1.template);
    assert.ok(p1.project);
    assert.equal(p1.project.music_asset_id, p1.music_asset.id);
    assert.equal(p1.project.format_id, p1.format.id);
    assert.equal(p1.project.template_id, p1.template.id);

    // Promote again -> must stay idempotent (no duplicate rows)
    const p2 = store.promoteVideoToClipProAssets(sampleVideoId, {
      include_music: true,
      include_format: true,
      include_template: true,
      create_project: true,
    });
    assert.equal(p2.music_asset.id, p1.music_asset.id);
    assert.equal(p2.format.id, p1.format.id);
    assert.equal(p2.template.id, p1.template.id);
    assert.equal(p2.project.id, p1.project.id);

    const stats = store.getClipProAssetsStats();
    assert.deepEqual(stats, {
      templates_count: 1,
      ppt_templates_count: 0,
      fragments_count: 0,
      formats_count: 1,
      music_assets_count: 1,
      projects_count: 1,
      ideas_count: 0,
    });

    const idea = store.upsertClipProIdea({
      title: '用 3 分钟拆解 AI 剪辑闭环',
      content: '钩子：不再来回倒腾素材\n结构：收集 -> 拖拽模板 -> 剪映直出',
      kind: 'script',
      tags: ['AI剪辑', '爆款选题'],
      linked_video_ids: [sampleVideoId],
    });
    assert.ok(idea.id > 0);
    assert.equal(idea.kind, 'script');
    assert.equal(store.getClipProAssetsStats().ideas_count, 1);
    assert.equal(store.deleteClipProIdea(idea.id), true);
  });

  it('supports CRUD across all 4 shared tables and exposes clippro_assets_stats in getStats()', () => {
    const tpl = store.upsertClipProTemplate({
      slug: 'tpl_popost_demo',
      name: 'Popost 双语标题卡片',
      source_plugin: 'popost',
      aspect_ratio: '9:16',
      tags: ['popost', '口播'],
      slots: [{ key: 'headline', label: '大标题', kind: 'text' }],
    });
    assert.equal(tpl.source_plugin, 'popost');
    const updatedTpl = store.updateClipProTemplate(tpl.id, { starred: true, name: 'Popost 双语标题卡片 v2' });
    assert.equal(updatedTpl.starred, true);
    assert.equal(updatedTpl.name, 'Popost 双语标题卡片 v2');
    assert.equal(store.deleteClipProTemplate(tpl.id), true);

    const fmt = store.upsertClipProFormat({ slug: 'fmt_16x9_demo', name: '横屏教程 16:9', aspect_ratio: '16:9', fps: 60 });
    assert.equal(fmt.resolution, '1920x1080');
    assert.equal(store.deleteClipProFormat(fmt.id), true);

    const prj = store.upsertClipProProject({ slug: 'prj_demo', name: '实测工程', status: 'rendering' });
    assert.equal(prj.revision, 1);
    const prj2 = store.updateClipProProject(prj.id, { status: 'exported', output_video_path: 'exports/demo.mp4' });
    assert.equal(prj2.revision, 2);
    assert.equal(prj2.status, 'exported');
    assert.equal(store.deleteClipProProject(prj.id), true);

    const overall = store.getStats();
    assert.equal(overall.clippro_assets_stats.music_assets_count, 1);

    // Stage 1: ClipPro prefs + ingestVideoToPro (knowledge/work mode) + benchmark creator deep-dive
    const prefs0 = store.getClipProPrefs();
    assert.equal(prefs0.hide_from_vault_on_benchmark, true);
    const prefs1 = store.saveClipProPrefs({
      pinned_nav_ids: ['ppt', 'motion'],
      hide_from_vault_on_benchmark: false,
      default_pro_tab: 'motion',
    });
    assert.deepEqual(prefs1.pinned_nav_ids, ['ppt', 'motion']);
    assert.equal(prefs1.hide_from_vault_on_benchmark, false);
    assert.equal(prefs1.default_pro_tab, 'motion');

    const ingested = store.ingestVideoToPro(sampleVideoId, {
      role: 'material',
      hide_from_vault: false,
      note: '前3秒反常识切镜很丝滑',
      timestamp_sec: 12,
      include_music: true,
    });
    assert.equal(ingested.video.pro_linked, true);
    assert.equal(ingested.video.workspace_scope, 'vault');
    assert.ok(ingested.idea && ingested.idea.title.includes('[00:12]'));
    store.deleteClipProIdea(ingested.idea.id);

    const benchCreator = store.upsertFollowedCreator({
      platform: 'douyin',
      nickname: '示例剪辑师',
      role: 'benchmark',
      niche: '剪辑教学',
      migrate_existing_videos: false,
    });
    const updatedBench = store.updateFollowedCreator(benchCreator.id, {
      pinned: true,
      persona_summary: '实操派极客剪辑师',
      hook_formula: '痛点反问 + 3秒直接出成片对比',
      pacing_profile: '均镜 2.4s，强卡鼓点',
    });
    assert.equal(updatedBench.pinned, true);
    assert.equal(updatedBench.hook_formula, '痛点反问 + 3秒直接出成片对比');
    const deepDive = store.getBenchmarkCreatorsDeepDive();
    assert.equal(deepDive.creators.length, 1);
    assert.equal(deepDive.creators[0].metrics.video_count, 1);
    store.removeFollowedCreator(benchCreator.id, { restoreVideosToVault: true });
  });

  it('serves HTTP API routes and blocks /api/clippro-files path traversal', async () => {
    const srvTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-clippro-http-'));
    const clipproExports = path.join(srvTmp, 'clippro', 'exports');
    fs.mkdirSync(clipproExports, { recursive: true });
    fs.writeFileSync(path.join(clipproExports, 'hello.txt'), 'CLIPPRO_OK', 'utf8');
    fs.writeFileSync(path.join(srvTmp, 'secret.txt'), 'SECRET_NO_LEAK', 'utf8');

    const proc = spawn(process.execPath, [path.join(APP_ROOT, 'src', 'server', 'server.mjs')], {
      cwd: APP_ROOT,
      env: {
        ...process.env,
        CLIPVAULT_DATA_DIR: srvTmp,
        CLIPVAULT_PORT: String(PORT),
      },
      stdio: 'ignore',
    });
    try {
      await waitForHealth(BASE_URL);

      const postTpl = await fetch(`${BASE_URL}/api/clippro/templates`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'HTTP 测试模板', source_plugin: 'popost', aspect_ratio: '9:16' }),
      }).then((r) => r.json());
      assert.equal(postTpl.ok, true);
      const tplId = postTpl.template.id;

      const overview = await fetch(`${BASE_URL}/api/clippro/overview`).then((r) => r.json());
      assert.equal(overview.ok, true);
      assert.equal(overview.templates.length, 1);
      assert.equal(overview.stats.templates_count, 1);

      const patched = await fetch(`${BASE_URL}/api/clippro/templates/${tplId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ starred: true }),
      }).then((r) => r.json());
      assert.equal(patched.template.starred, true);

      const okFile = await fetch(`${BASE_URL}/api/clippro-files/exports/hello.txt`);
      assert.equal(okFile.status, 200);
      assert.equal(await okFile.text(), 'CLIPPRO_OK');

      const badFile = await fetch(`${BASE_URL}/api/clippro-files/%2e%2e/secret.txt`);
      const badText = await badFile.text();
      assert.ok(!badText.includes('SECRET_NO_LEAK'), 'path traversal must never leak secret.txt');
      assert.ok(badFile.status === 404 || badFile.status === 400 || badText.includes('<!doctype html>'), `unexpected traversal response: ${badFile.status}`);

      const del = await fetch(`${BASE_URL}/api/clippro/templates/${tplId}`, { method: 'DELETE' }).then((r) => r.json());
      assert.equal(del.ok, true);
    } finally {
      if (!proc.killed) {
        const exited = new Promise((resolve) => proc.once('exit', resolve));
        proc.kill();
        await Promise.race([exited, new Promise((r) => setTimeout(r, 2000))]);
      }
      for (let i = 0; i < 6; i++) {
        try {
          fs.rmSync(srvTmp, { recursive: true, force: true });
          break;
        } catch {}
      }
    }
  });
});

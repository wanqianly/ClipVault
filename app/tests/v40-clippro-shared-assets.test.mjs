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
      productions_count: 0,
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

    // Verify trend item starring permanently survives subsequent board refreshes
    store.replaceClipProTrendItems(
      [
        { uid: 'github_ai:keep/repo', board: 'github_ai', board_label: 'GitHub', item_kind: 'repo', rank: 1, title: 'keep/repo', viral_score: 95 },
        { uid: 'github_ai:drop/repo', board: 'github_ai', board_label: 'GitHub', item_kind: 'repo', rank: 2, title: 'drop/repo', viral_score: 80 },
      ],
      ['github_ai']
    );
    const starredTrend = store.toggleClipProTrendStar('github_ai:keep/repo', true);
    assert.equal(starredTrend.starred, true);
    store.replaceClipProTrendItems(
      [
        { uid: 'github_ai:fresh/repo', board: 'github_ai', board_label: 'GitHub', item_kind: 'repo', rank: 1, title: 'fresh/repo', viral_score: 92 },
      ],
      ['github_ai']
    );
    const afterRefresh = store.listClipProTrendItems({ board: 'github_ai' });
    assert.ok(afterRefresh.some((x) => x.uid === 'github_ai:keep/repo' && x.starred), 'starred trend must survive refresh');
    assert.ok(!afterRefresh.some((x) => x.uid === 'github_ai:drop/repo'), 'unstarred trend must be replaced on refresh');
    assert.ok(afterRefresh.some((x) => x.uid === 'github_ai:fresh/repo'), 'fresh trend must be inserted');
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

      // Verify Lyria 3.5 original BGM guardrails, honest ledger, config persistence & 0-cost manual import
      const cfgRes = await fetch(`${BASE_URL}/api/clippro/music/lyria-config`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          auto_generate_enabled: false,
          target_scope: 'favorites',
          daily_cap_usd: 0.16,
          monthly_cap_usd: 5.0,
          credit_expires_at: '2027-03-24',
        }),
      }).then((r) => r.json());
      assert.equal(cfgRes.ok, true);
      assert.equal(cfgRes.config.target_scope, 'favorites');
      assert.equal(cfgRes.config.daily_cap_usd, 0.16);
      assert.equal(cfgRes.config.credit_expires_at, '2027-03-24');

      const createdMusic = await fetch(`${BASE_URL}/api/clippro/music`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: '测试热门曲目',
          author: '测试歌手',
          bpm: 128,
          curation_status: 'keep',
          starred: true,
        }),
      }).then((r) => r.json());
      assert.equal(createdMusic.ok, true);
      const mid = createdMusic.music_asset.id;
      assert.equal(createdMusic.music_asset.copyright_tier, 'yellow');

      // 0-cost Scheme B import flips track to green copyright tier with $0.00 spend
      const fakeMp3B64 = Buffer.alloc(4096, 0x49).toString('base64');
      const impRes = await fetch(`${BASE_URL}/api/clippro/music/${mid}/import-original`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: 'gemini_web_128bpm.mp3', data_base64: fakeMp3B64 }),
      }).then((r) => r.json());
      assert.equal(impRes.ok, true);
      assert.equal(impRes.music_asset.copyright_tier, 'green');
      assert.ok(impRes.ai_original_url.startsWith('/clippro-files/'));
      const origStream = await fetch(`${BASE_URL}${impRes.ai_original_url}`);
      assert.equal(origStream.status, 200);
      assert.equal(impRes.lyria_status.ledger.manual_import_count, 1);
      assert.equal(impRes.lyria_status.ledger.total_spend_usd, 0);

      // Verify isolated CC0 pool upload, per-board independent pinning, ecosystem classification & delete cleanup
      const cc0Up = await fetch(`${BASE_URL}/api/clippro/music/pool-upload`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pool: 'cc0_free', filename: 'ambient_cc0.mp3', data_base64: fakeMp3B64 }),
      }).then((r) => r.json());
      assert.equal(cc0Up.ok, true);
      const cc0Id = cc0Up.music_asset.id;
      assert.equal(cc0Up.music_asset.scene_board, 'cc0_free');
      assert.equal(cc0Up.music_asset.copyright_tier, 'green');

      const pinRes = await fetch(`${BASE_URL}/api/clippro/music/board-pin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ board: 'cc0_free', music_id: cc0Id, pinned: true }),
      }).then((r) => r.json());
      assert.equal(pinRes.ok, true);
      assert.ok(pinRes.board_pins.cc0_free.includes(cc0Id));

      const hub = await fetch(`${BASE_URL}/api/clippro/music-hub`).then((r) => r.json());
      assert.equal(hub.ok, true);
      assert.equal(hub.scene_counts.cc0_free, 1);
      assert.equal(hub.scene_counts.all, 1); // Hot-all must exclude isolated CC0 pool!
      const cc0Entry = hub.items.find((x) => x.id === cc0Id);
      assert.equal(cc0Entry.ecosystem.id, 'cc0');
      assert.ok(cc0Entry.pinned_boards.includes('cc0_free'));

      const delCc0 = await fetch(`${BASE_URL}/api/clippro/music/${cc0Id}`, { method: 'DELETE' }).then((r) => r.json());
      assert.equal(delCc0.ok, true);

      // Verify Compound Productions Pipeline + Local .md Skills Warehouse + Word/De-AI Metrics + Undo History + Dispatch Scan
      const skillsRes = await fetch(`${BASE_URL}/api/clippro/skills`).then((r) => r.json());
      assert.equal(skillsRes.ok, true);
      assert.ok(skillsRes.skills.length >= 5, 'should auto-seed 5 starter markdown skills');
      assert.ok(skillsRes.expression_dna.banned_phrases.includes('赋能'));

      const saveSkillRes = await fetch(`${BASE_URL}/api/clippro/skills`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'custom_test_skill',
          name: '测试自定义改写 Skill',
          kind: 'rewrite',
          target_scene: '测试场景',
          body: '# 测试策略\n只讲干货不说废话。',
        }),
      }).then((r) => r.json());
      assert.equal(saveSkillRes.ok, true);
      assert.equal(saveSkillRes.skill.id, 'custom_test_skill');

      const prodRes = await fetch(`${BASE_URL}/api/clippro/productions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: '实测开源神器 NOCA',
          stage: 'scripting',
          source_kind: 'trend_repo',
          source_title: 'NVIDIA/NOCA',
          source_transcript: '这是一段正好五十个字左右的爆款原稿测试文本用来核对改写后的字数偏差比例以及预计口播时长计算是否精准无误',
          draft_script: '这是一段包含赋能和综上所述两个禁用词的测试初稿文本用来验证自动扫描和字数核对功能是否全部正常生效',
        }),
      }).then((r) => r.json());
      assert.equal(prodRes.ok, true);
      const pid = prodRes.production.id;
      assert.ok(prodRes.production.code.match(/^\d{2}-\d{2}-\d{2}-\d{2}$/));
      assert.equal(prodRes.production.metrics.ai_cliche_count, 2);
      assert.ok(fs.existsSync(prodRes.production.markdown_path), 'should write local Markdown mirror');

      // Updating draft records undo history and cleans banned phrases
      const prodPatch = await fetch(`${BASE_URL}/api/clippro/productions/${pid}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          draft_script: '三秒直出实录：一句话让电脑自己把活干完，直接省掉半小时机械点击，这才是真提效。',
          stage: 'producing',
        }),
      }).then((r) => r.json());
      assert.equal(prodPatch.ok, true);
      assert.equal(prodPatch.production.stage, 'producing');
      assert.equal(prodPatch.production.metrics.ai_cliche_count, 0);
      assert.equal(prodPatch.production.script_history.length, 1);

      // Dispatch packages scan links manifest directories cleanly into packaged stage
      const fakeDispatchRoot = path.join(srvTmp, 'fake_dispatch');
      const fakePack = path.join(fakeDispatchRoot, 'DemoPack_2026');
      fs.mkdirSync(fakePack, { recursive: true });
      fs.writeFileSync(
        path.join(fakePack, 'dispatch_manifest.json'),
        JSON.stringify({
          package_name: 'DemoPack_2026',
          project: { name: '测试 7 平台分发大片' },
          assets: { video: { path: 'demo.mp4', duration_sec: 95 } },
          platforms: [{ id: 'douyin', name: '抖音', title: '抖音标题' }, { id: 'bilibili', name: 'B站', title: 'B站标题' }],
        }),
        'utf8'
      );
      const scanRes = await fetch(`${BASE_URL}/api/clippro/productions/scan-dispatch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dispatch_packages_dir: fakeDispatchRoot }),
      }).then((r) => r.json());
      assert.equal(scanRes.ok, true);
      assert.equal(scanRes.synced_count, 1);
      assert.equal(scanRes.items[0].stage, 'packaged');

      // Live 7-platform dispatch pack editor: read + atomic dual-write JSON & .md + traversal guard
      const packProdId = scanRes.items[0].id;
      const packRead = await fetch(`${BASE_URL}/api/clippro/productions/${packProdId}/dispatch-pack`).then((r) => r.json());
      assert.equal(packRead.ok, true);
      assert.equal(packRead.pack.platforms.length, 2);

      const thirtyHoursAgo = new Date(Date.now() - 30 * 3600 * 1000).toISOString();
      const packEdit = await fetch(`${BASE_URL}/api/clippro/productions/${packProdId}/dispatch-pack/douyin`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: '精修后的抖音 26 字爆款标题',
          body: '三秒直出实录：直接改本地分发包并同步写回 JSON 和 Markdown。',
          tags: ['#AI工具', '#ClipPro'],
          pinned_comment: '你们平时发几个平台？',
          published: true,
          published_at: thirtyHoursAgo,
          post_url: 'https://www.douyin.com/video/7999999999999',
        }),
      }).then((r) => r.json());
      assert.equal(packEdit.ok, true);
      assert.ok(fs.existsSync(path.join(fakePack, 'platforms', '01_抖音.md')), 'must dual-write platforms/01_抖音.md');
      const mdWrittenText = fs.readFileSync(path.join(fakePack, 'platforms', '01_抖音.md'), 'utf8');
      assert.ok(mdWrittenText.includes('精修后的抖音 26 字爆款标题'));
      const manifestDisk = JSON.parse(fs.readFileSync(path.join(fakePack, 'dispatch_manifest.json'), 'utf8'));
      assert.equal(manifestDisk.platforms[0].title, '精修后的抖音 26 字爆款标题');

      const badPackAsset = await fetch(`${BASE_URL}/api/clippro/productions/${packProdId}/dispatch-asset?rel=../../secret.txt`);
      assert.equal(badPackAsset.status, 404, 'dispatch-asset must strictly reject traversal');

      // 1d / 7d pending alarm & orthogonal analytics dashboard (dedup upsert + by_video + by_platform + by_skill)
      const pendBefore = await fetch(`${BASE_URL}/api/clippro/analytics/pending`).then((r) => r.json());
      assert.equal(pendBefore.ok, true);
      assert.ok(pendBefore.due_1d.some((t) => t.production_id === packProdId && t.platform === 'douyin'), '30h post must enter due_1d alarm');

      const mCommit = await fetch(`${BASE_URL}/api/clippro/analytics/metrics`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source_agent: 'test_agent',
          entries: [
            { production_id: packProdId, platform: 'douyin', snapshot_stage: '1d', views: 10000, likes: 620, saves: 410, watch_rate: 42.5, diagnosis: '前3秒留存高' },
            { production_id: packProdId, platform: 'douyin', snapshot_stage: '7d', views: 32000, likes: 1900, saves: 1440, watch_rate: 44.0, followers_gained: 210, diagnosis: '7天长尾突破3倍' },
            { production_id: packProdId, platform: 'bilibili', snapshot_stage: '1d', views: 5000, likes: 380, saves: 450, watch_rate: 51.0 },
          ],
        }),
      }).then((r) => r.json());
      assert.equal(mCommit.ok, true);
      assert.equal(mCommit.count, 3);

      // Re-committing same (production_id, platform, 1d) must upsert in place rather than duplicating rows
      await fetch(`${BASE_URL}/api/clippro/analytics/metrics`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ production_id: packProdId, platform: 'douyin', snapshot_stage: '1d', views: 10500, likes: 640, saves: 420 }),
      });

      const dash = await fetch(`${BASE_URL}/api/clippro/analytics/dashboard`).then((r) => r.json());
      assert.equal(dash.ok, true);
      assert.equal(dash.summary.total_snapshots, 3, 'upsert must keep snapshot count at 3 with zero duplicates');
      const vRow = dash.by_video.find((v) => v.production_id === packProdId);
      assert.ok(vRow, 'by_video must contain measured production');
      const dyCell = vRow.platforms.find((p) => p.platform === 'douyin');
      assert.equal(dyCell.best.views, 32000);
      assert.equal(dyCell.tail_ratio, 3.05, 'tail_ratio = 32000 / 10500 = 3.05');
      const dyBoard = dash.by_platform.find((p) => p.platform === 'douyin');
      assert.equal(dyBoard.total_views, 32000);
      assert.equal(dyBoard.videos.length, 1);

      const pendAfter = await fetch(`${BASE_URL}/api/clippro/analytics/pending`).then((r) => r.json());
      assert.equal(pendAfter.due_1d.some((t) => t.production_id === packProdId && t.platform === 'douyin'), false, 'committed 1d must clear due_1d alarm');

      const delSkill = await fetch(`${BASE_URL}/api/clippro/skills/custom_test_skill`, { method: 'DELETE' }).then((r) => r.json());
      assert.equal(delSkill.ok, true);
      const delProd = await fetch(`${BASE_URL}/api/clippro/productions/${pid}`, { method: 'DELETE' }).then((r) => r.json());
      assert.equal(delProd.ok, true);

      // Module B: Idea -> Production promotion, Authentic Voice -> expression_dna.md sync, & Smart Non-Overwriting Auto-Upgrade
      const ideaRes = await fetch(`${BASE_URL}/api/clippro/ideas`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'idea', title: '140BPM 三体水滴纯代码动效', content: '开场直接 0.5 秒静音反差', tags: ['视觉动效'] }),
      }).then((r) => r.json());
      assert.equal(ideaRes.ok, true);
      const promoIdea = await fetch(`${BASE_URL}/api/clippro/ideas/${ideaRes.idea.id}/promote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      }).then((r) => r.json());
      assert.equal(promoIdea.ok, true);
      assert.equal(promoIdea.idea.status, 'promoted');
      assert.equal(promoIdea.production.stage, 'scripting');

      const voiceRes = await fetch(`${BASE_URL}/api/clippro/ideas`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'voice', title: '别画大饼，实测跑不通直接砍掉', content: '测评打假口吻', tags: ['招牌狠话'] }),
      }).then((r) => r.json());
      assert.equal(voiceRes.ok, true);
      const syncDna = await fetch(`${BASE_URL}/api/clippro/skills/sync-voice-dna`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      }).then((r) => r.json());
      assert.equal(syncDna.ok, true);
      assert.equal(syncDna.synced_count, 1);
      assert.ok(syncDna.dna.body.includes('别画大饼，实测跑不通直接砍掉'), 'voice item must compile into expression_dna.md');
      assert.ok(syncDna.dna.body.includes('## 1. 口吻与人设底色'), 'voice sync must preserve existing DNA rules');

      // Install community skill -> auto-upgrade when unmodified -> protect when locally modified -> backup_and_apply
      const instHub = await fetch(`${BASE_URL}/api/clippro/skills/install-hub`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: 'demo_hub_skill',
          repo: 'demo/high-star-skill',
          name: '高星演示 Skill',
          category: 'tech_review',
          stars: 12800,
          source_url: 'https://raw.githubusercontent.com/demo/high-star-skill/main/SKILL.md',
          body: '# Upstream v1\nOriginal clean skill.',
          auto_upgrade: true,
        }),
      }).then((r) => r.json());
      assert.equal(instHub.ok, true);
      const hubId = instHub.skill.id;
      assert.equal(instHub.skill.is_local_modified, false);

      // 1) Unmodified -> automatic silent upgrade!
      const chkAuto = await fetch(`${BASE_URL}/api/clippro/skills/check-upgrades`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: hubId, _test_upstream_body: '# Upstream v2\nAuto upgraded cleanly.' }),
      }).then((r) => r.json());
      assert.equal(chkAuto.ok, true);
      assert.equal(chkAuto.auto_upgraded, 1);
      const skAfterAuto = chkAuto.skills.find((s) => s.id === hubId);
      assert.ok(skAfterAuto.body.includes('Upstream v2'), 'unmodified skill must auto-upgrade');

      // 2) User locally customizes -> NEVER overwrite! Stage pending_upgrade instead
      await fetch(`${BASE_URL}/api/clippro/skills`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: hubId, name: '高星演示 Skill', body: '# My Custom Rule\nDo NOT overwrite me!' }),
      });
      const chkProtected = await fetch(`${BASE_URL}/api/clippro/skills/check-upgrades`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: hubId, _test_upstream_body: '# Upstream v3\nNew upstream features.' }),
      }).then((r) => r.json());
      assert.equal(chkProtected.ok, true);
      assert.equal(chkProtected.conflict_protected, 1);
      const skProtected = chkProtected.skills.find((s) => s.id === hubId);
      assert.ok(skProtected.body.includes('Do NOT overwrite me!'), 'locally modified skill MUST NOT be overwritten');
      assert.ok(skProtected.pending_upgrade && skProtected.pending_upgrade.upstream_body.includes('Upstream v3'));

      // 3) Resolve conflict with backup_and_apply -> creates backup file & applies v3
      const resUp = await fetch(`${BASE_URL}/api/clippro/skills/${hubId}/resolve-upgrade`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'backup_and_apply' }),
      }).then((r) => r.json());
      assert.equal(resUp.ok, true);
      assert.ok(resUp.backup_path && fs.existsSync(resUp.backup_path), 'local customized version must be backed up');
      assert.ok(resUp.skill.body.includes('Upstream v3'));

      // Module C: Authentic Music Purity — purify removes 0.8x/cover/short & strips legacy Bilibili rips while preserving CC0/original/starred metadata; official audio import works
      const dirty1 = await fetch(`${BASE_URL}/api/clippro/music`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: '某网红歌（0.8x变速DJ版）', author: '翻唱号', duration_sec: 160, curation_status: 'inbox' }),
      }).then((r) => r.json());
      const dirtyBvid = await fetch(`${BASE_URL}/api/clippro/music`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: '正规专辑单曲', author: '原唱歌手', duration_sec: 215, bvid: 'BV1TestLegacyRip', audio_path: 'legacy.m4a', curation_status: 'keep', starred: true }),
      }).then((r) => r.json());
      assert.equal(dirty1.ok, true);
      assert.equal(dirtyBvid.ok, true);

      const purifyRes = await fetch(`${BASE_URL}/api/clippro/music/purify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      }).then((r) => r.json());
      assert.equal(purifyRes.ok, true);
      assert.ok(purifyRes.deleted_variants >= 1, '0.8x/DJ uncurated variant must be purged');
      assert.ok(purifyRes.stripped_bvid_rips >= 1, 'legacy Bilibili rip must be stripped from kept track');

      const hubAfterPurify = await fetch(`${BASE_URL}/api/clippro/music-hub`).then((r) => r.json());
      assert.equal(hubAfterPurify.items.some((x) => x.id === dirty1.music_asset.id), false, 'dirty 0.8x track must be gone');
      const keptClean = hubAfterPurify.items.find((x) => x.id === dirtyBvid.music_asset.id);
      assert.ok(keptClean, 'starred official song metadata must survive purification');
      assert.equal(keptClean.bvid, '', 'legacy bvid must be cleared');
      assert.equal(keptClean.audio_url, '', 'legacy Bilibili ripped audio_url must be cleared');
      assert.ok(keptClean.official_links?.netease && keptClean.official_links?.qq, 'must provide direct official platform links');

      // Import local official studio audio into keptClean -> restores playable official audio with zero bvid
      const impOff = await fetch(`${BASE_URL}/api/clippro/music/${dirtyBvid.music_asset.id}/import-official-audio`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filename: 'studio_master.mp3', data_base64: fakeMp3B64 }),
      }).then((r) => r.json());
      assert.equal(impOff.ok, true);
      assert.ok(impOff.audio_abs_path.includes('official_'), 'official audio must be stored in dedicated official folder');

      // Verify benchmark creator safe repatriation (follow vs vault_only) + single video Pro removal leave ZERO ghost items
      const impBench = await fetch(`${BASE_URL}/api/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [
            {
              platform: 'douyin',
              video_id: '7990011223344556601',
              url: 'https://www.douyin.com/video/7990011223344556601',
              title: '对标遣返实测视频A',
              author: 'RepatriateTestCreator',
              author_sec_uid: 'sec_repat_001',
            },
            {
              platform: 'douyin',
              video_id: '7990011223344556602',
              url: 'https://www.douyin.com/video/7990011223344556602',
              title: '单条入Pro遣返实测视频B',
              author: 'SoloCreator',
            },
          ],
        }),
      }).then((r) => r.json());
      assert.equal(impBench.ok, true);

      // Push video B into Pro via real /api/clippro/ingest so pro_linked=1
      const allImported = await fetch(`${BASE_URL}/api/items?workspace_scope=vault&status=all`).then((r) => r.json());
      const vidA = allImported.items.find((v) => v.author === 'RepatriateTestCreator');
      const vidB = allImported.items.find((v) => v.author === 'SoloCreator');
      assert.ok(vidA && vidB, 'both imported test videos must exist');
      await fetch(`${BASE_URL}/api/clippro/ingest-video`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ video_id: vidA.id, note: '测试入Pro' }),
      });
      await fetch(`${BASE_URL}/api/clippro/ingest-video`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ video_id: vidB.id, note: '单条入Pro测试' }),
      });

      const addBench = await fetch(`${BASE_URL}/api/compound/creators`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platform: 'douyin',
          nickname: 'RepatriateTestCreator',
          sec_uid: 'sec_repat_001',
          niche: 'AI测试',
          benchmark_schedule: 'next',
        }),
      }).then((r) => r.json());
      assert.equal(addBench.ok, true);
      const benchCid = addBench.creator.id;

      // 1) Repatriate benchmark creator to ClipVault follow (downgrade, zero data loss, zero ghost pro_linked)
      const repatFollow = await fetch(`${BASE_URL}/api/clippro/benchmark/creators/${benchCid}/repatriate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: 'follow' }),
      }).then((r) => r.json());
      assert.equal(repatFollow.ok, true);
      assert.equal(repatFollow.target, 'follow');
      assert.equal(repatFollow.restored_videos_count, 1);

      const deepAfterFollow = await fetch(`${BASE_URL}/api/clippro/benchmark/creators`).then((r) => r.json());
      assert.equal(deepAfterFollow.creators.some((c) => c.id === benchCid), false, 'creator must leave benchmark list');
      assert.equal(deepAfterFollow.follow_creators.some((c) => c.id === benchCid), true, 'creator must appear in ClipVault follow list');
      assert.equal(
        deepAfterFollow.standalone_pro_videos.some((v) => v.author === 'RepatriateTestCreator'),
        false,
        'repatriated creator videos must NOT linger as ghost standalone pro videos'
      );

      // 2) Repatriate single standalone pro_linked video back to ClipVault vault cleanly
      const soloVid = deepAfterFollow.standalone_pro_videos.find((v) => v.author === 'SoloCreator');
      assert.ok(soloVid, 'solo pro_linked video should be present before repatriation');
      const moveBack = await fetch(`${BASE_URL}/api/compound/videos/move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids: [soloVid.id], scope: 'vault' }),
      }).then((r) => r.json());
      assert.equal(moveBack.ok, true);
      const deepAfterSolo = await fetch(`${BASE_URL}/api/clippro/benchmark/creators`).then((r) => r.json());
      assert.equal(
        deepAfterSolo.standalone_pro_videos.some((v) => v.id === soloVid.id),
        false,
        'single video moved to vault must clear pro_linked and exit standalone_pro_videos'
      );

      // 3) Re-promote creator to benchmark then repatriate with vault_only (completely remove creator, preserve video in main vault)
      await fetch(`${BASE_URL}/api/compound/creators`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform: 'douyin', nickname: 'RepatriateTestCreator', sec_uid: 'sec_repat_001' }),
      });
      const repatVaultOnly = await fetch(`${BASE_URL}/api/clippro/benchmark/creators/${benchCid}/repatriate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ target: 'vault_only' }),
      }).then((r) => r.json());
      assert.equal(repatVaultOnly.ok, true);
      const deepFinal = await fetch(`${BASE_URL}/api/clippro/benchmark/creators`).then((r) => r.json());
      assert.equal(deepFinal.creators.some((c) => c.id === benchCid), false);
      assert.equal(deepFinal.follow_creators.some((c) => c.id === benchCid), false);
      const vaultList = await fetch(`${BASE_URL}/api/items?workspace_scope=vault&status=all`).then((r) => r.json());
      assert.equal(
        vaultList.items.some((v) => v.author === 'RepatriateTestCreator'),
        true,
        'repatriated creator video must remain safely preserved in ClipVault main vault'
      );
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

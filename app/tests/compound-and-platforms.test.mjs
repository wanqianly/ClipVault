import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createDatabase } from '../src/server/db.mjs';
import { detectPlatform, extractPlatformVideoId } from '../src/server/parser.mjs';
import { listAdapters } from '../src/adapters/registry.mjs';
import { buildBaselineDeconstruct, buildRemixAssetPack } from '../src/server/compound-engine.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '..');

describe('v3.0 Multi-Platform Specialization Registry & Parser', () => {
  it('discovers all 6 native specialized adapters with specialty_tags', () => {
    const adapters = listAdapters();
    const ids = new Set(adapters.map((a) => a.id));
    for (const required of ['douyin', 'channels', 'bilibili', 'xiaohongshu', 'kuaishou', 'youtube']) {
      assert.ok(ids.has(required), `missing native adapter: ${required}`);
      const ad = adapters.find((a) => a.id === required);
      assert.ok(Array.isArray(ad.specialty_tags) && ad.specialty_tags.length >= 2, `${required} should expose specialty_tags`);
      assert.ok(fs.existsSync(ad.entry_abs), `${required} entry script should exist on disk`);
    }
  });

  it('accurately detects platform & video IDs across all 6 platforms', () => {
    assert.equal(detectPlatform('', 'https://www.douyin.com/video/7412345678901234567'), 'douyin');
    assert.equal(extractPlatformVideoId('douyin', 'https://www.douyin.com/video/7412345678901234567'), '7412345678901234567');

    assert.equal(detectPlatform('', 'https://channels.weixin.qq.com/web/pages/feed?id=export_9988'), 'channels');
    assert.equal(detectPlatform('微信视频号', ''), 'channels');

    assert.equal(detectPlatform('', 'https://www.bilibili.com/video/BV1xx411c7mD/'), 'bilibili');
    assert.equal(extractPlatformVideoId('bilibili', 'https://www.bilibili.com/video/BV1xx411c7mD/'), 'BV1xx411c7mD');

    assert.equal(detectPlatform('', 'https://www.xiaohongshu.com/explore/66a1b2c3000000001e02f999'), 'xiaohongshu');
    assert.equal(extractPlatformVideoId('xiaohongshu', 'https://www.xiaohongshu.com/explore/66a1b2c3000000001e02f999'), '66a1b2c3000000001e02f999');

    assert.equal(detectPlatform('', 'https://www.kuaishou.com/short-video/3xabcd1234efgh5'), 'kuaishou');
    assert.equal(extractPlatformVideoId('kuaishou', 'https://www.kuaishou.com/short-video/3xabcd1234efgh5'), '3xabcd1234efgh5');

    assert.equal(detectPlatform('', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'youtube');
    assert.equal(extractPlatformVideoId('youtube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
    assert.equal(extractPlatformVideoId('youtube', 'https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
    assert.equal(extractPlatformVideoId('youtube', 'https://www.youtube.com/shorts/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  });
});

describe('v3.0 Compound Studio Strict Domain Isolation (DB Layer)', () => {
  let tmpDir;
  let store;

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-v3-db-'));
    store = createDatabase(path.join(tmpDir, 'clipvault.db'), path.join(tmpDir, 'config.json'));
  });

  after(() => {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('strictly isolates benchmark creators and videos from Main Vault, Stats, Related, and Creator Zone', () => {
    // 1. Import 3 normal vault items across 2 creators + 1 normal followed creator
    store.importItems(
      [
        {
          video_key: 'douyin:vault_normal_1',
          platform: 'douyin',
          title: '普通知识库视频：工作流提效',
          author: '普通关注博主',
          author_sec_uid: 'sec_follow_1',
          category: 'AI工具',
          tags: ['AI', '工作流'],
          resources: ['Cursor'],
          tldr: '普通收藏条目应留在主库与重点博主区',
          penetration_level: 'L4',
          collected_at: '2026-12-20',
          published_at: '2026-12-19',
        },
        {
          video_key: 'douyin:bench_target_1',
          platform: 'douyin',
          title: '3秒反常识钩子：为什么90%人剪辑越慢越没流量',
          author: '对标大V小红',
          author_sec_uid: 'sec_bench_1',
          category: '自媒体方法论',
          tags: ['AI', '工作流', '爆款'],
          resources: ['Cursor', '剪映'],
          tldr: '先抛出90%人的误区，再用3步结构拆解完播率翻倍逻辑',
          key_points: [
            '[00:02] 反常识开场：直接否定传统长铺垫',
            '[00:18] 痛点放大：算一笔完播率流失账',
            '[00:42] 给出3步可复制钩子公式',
            '[01:05] 引导评论区领模板提升互动',
          ],
          transcript: '[00:00] 千万别再花三小时精修开头了，90%的人完播率低就是因为前3秒没给冲突。[00:20] 你看这条数据，只要换成反常识提问，留存立刻翻倍。[00:45] 三步模板送你：冲突数字、真实对比、结尾留钩子。',
          comment_highlights: '评论都在问：口播语速怎么控？有没有剪映字幕模板？',
          duration: '01:15',
          digg_count: 88200,
          penetration_level: 'L4',
          collected_at: '2026-12-20',
          published_at: '2026-12-18',
        },
        {
          video_key: 'bilibili:BV1testBench2',
          platform: 'bilibili',
          title: 'B站百万播放长视频结构复盘',
          author: '普通关注博主',
          author_sec_uid: 'sec_follow_1',
          category: '知识干货',
          tags: ['AI'],
          tldr: 'B站官方字幕直接穿透的高密度复盘',
          penetration_level: 'L4',
          collected_at: '2026-12-20',
          published_at: '2026-12-17',
        },
      ],
      'test_seed',
      'v3 isolation seed'
    );

    // Follow 普通关注博主 in Creator Zone (role='follow')
    store.upsertFollowedCreator({
      platform: 'douyin',
      nickname: '普通关注博主',
      sec_uid: 'sec_follow_1',
      role: 'follow',
    });

    assert.equal(store.listItems().length, 3);
    assert.equal(store.getStats().counts.all, 3);
    assert.equal(store.listFollowedCreators('follow').length, 1);

    // 2. Promote 对标大V小红 to Benchmark Creator (role='benchmark') — should migrate existing videos out of vault!
    const benchCreator = store.upsertFollowedCreator({
      platform: 'douyin',
      nickname: '对标大V小红',
      sec_uid: 'sec_bench_1',
      role: 'benchmark',
      niche: '口播爆款',
      benchmark_schedule: 'now',
      migrate_existing_videos: true,
    });
    assert.equal(benchCreator.role, 'benchmark');

    // ASSERTION A: Main Vault list, stats, authors, and Creator Zone MUST NOT contain bench_target_1 or 对标大V小红
    const vaultItems = store.listItems();
    assert.equal(vaultItems.length, 2, 'vault should only have 2 remaining items');
    assert.ok(!vaultItems.some((v) => v.video_key === 'douyin:bench_target_1'), 'benchmark video leaked into vault listItems');
    // Related recommendations on vault items must NEVER cross into benchmark scope
    for (const vi of vaultItems) {
      assert.ok(
        !(vi.related || []).some((r) => r.author === '对标大V小红'),
        'benchmark video leaked into vault related recommendations'
      );
    }

    const stats = store.getStats();
    assert.equal(stats.counts.all, 2, 'vault stats.counts.all must exclude benchmark videos');
    assert.ok(!stats.authors.some((a) => a.name === '对标大V小红'), 'benchmark author leaked into vault stats.authors');
    assert.equal(stats.followed_creators.length, 1, 'benchmark creator leaked into stats.followed_creators');
    assert.equal(stats.followed_creators[0].nickname, '普通关注博主');
    assert.equal(stats.compound_stats.creators_count, 1);
    assert.equal(stats.compound_stats.videos_count, 1);

    const creatorZone = store.listCreatorZoneItems();
    assert.equal(creatorZone.creators.length, 1);
    assert.ok(!creatorZone.items.some((v) => v.author === '对标大V小红'), 'benchmark video leaked into Creator Zone');

    // ASSERTION B: Nightly incremental importItems MUST preserve benchmark scope AND auto-scope new videos from benchmark creators!
    store.importItems(
      [
        {
          video_key: 'douyin:bench_target_1',
          platform: 'douyin',
          title: '3秒反常识钩子（夜间刷新标题）',
          author: '对标大V小红',
          author_sec_uid: 'sec_bench_1',
          tldr: '即使夜间全量重刷也绝不能拉回主库',
          penetration_level: 'L4',
        },
        {
          video_key: 'douyin:bench_new_upload_2',
          platform: 'douyin',
          title: '对标大V小红最新爆款视频',
          author: '对标大V小红',
          author_sec_uid: 'sec_bench_1',
          tldr: '对标博主新作自动进入复利工作站而非主库',
          penetration_level: 'L3',
        },
      ],
      'nightly_sync',
      'nightly incremental check'
    );

    assert.equal(store.listItems().length, 2, 'nightly sync must NEVER pull benchmark items back into vault');
    assert.equal(store.listItems({ workspace_scope: 'benchmark' }).length, 2, 'new upload from benchmark creator should auto-enter benchmark scope');

    // ASSERTION C: Baseline deconstruct + saveVideoDeconstruct + Remix Asset Pack + Persona
    const benchItem = store.listItems({ workspace_scope: 'benchmark' }).find((v) => v.video_key === 'douyin:bench_target_1');
    assert.ok(benchItem);
    const dec = buildBaselineDeconstruct(benchItem);
    assert.ok(dec.hook_type && dec.hook_line);
    assert.ok(Array.isArray(dec.pacing_segments) && dec.pacing_segments.length >= 3);
    assert.ok(Array.isArray(dec.viral_drivers) && dec.viral_drivers.length >= 1);
    assert.ok(dec.remix_skeleton.length > 20);

    const task = store.enqueueCompoundTask({
      target_type: 'video',
      target_id: benchItem.id,
      video_key: benchItem.video_key,
      platform: 'douyin',
      title: benchItem.title,
      mode: 'now',
    });
    assert.equal(task.status, 'pending');

    const saved = store.saveVideoDeconstruct(benchItem.id, dec, { status: 'done', benchmark_niche: '口播爆款' });
    assert.equal(saved.deconstruct_status, 'done');
    assert.equal(saved.deconstruct.hook_type, dec.hook_type);
    const updatedTask = store.listCompoundTasks().find((t) => t.id === task.id);
    assert.equal(updatedTask.status, 'done', 'saveVideoDeconstruct should mark matching compound_task done');

    const persona = store.saveCreatorPersona({
      account_name: '顽乾AI实战',
      niche: 'AI提效与自媒体复利',
      audience: '想用AI提效的创作者',
      tone: '直接锐利、大白话',
      signature_cta: '评论区扣「模板」直接发你',
    });
    assert.equal(persona.account_name, '顽乾AI实战');

    const pack = buildRemixAssetPack(saved, persona, path.join(tmpDir, 'media'));
    assert.ok(pack.markdown.includes('顽乾AI实战'));
    assert.ok(pack.markdown.includes(dec.hook_line));

    // ASSERTION D: Catalog index separates Main Vault and Compound Studio cleanly
    const catalogMd = fs.readFileSync(store.catalogIndexPath, 'utf8');
    assert.ok(catalogMd.includes('复利视频工作站'));

    // ASSERTION E: Restoring video back to vault works cleanly
    store.setVideoWorkspaceScope([benchItem.id], 'vault');
    assert.equal(store.listItems().length, 3, 'restored video should reappear in vault');
    assert.equal(store.listItems({ workspace_scope: 'benchmark' }).length, 1);
  });
});

describe('v3.0 HTTP Compound API, Channels Direct Upload & MCP Compound Tools', () => {
  const PORT = 4719;
  const BASE_URL = `http://127.0.0.1:${PORT}`;
  let tmpDir;
  let serverProc;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-v3-http-'));
    serverProc = spawn(process.execPath, [path.join(APP_ROOT, 'src', 'server', 'server.mjs')], {
      cwd: APP_ROOT,
      env: {
        ...process.env,
        CLIPVAULT_DATA_DIR: tmpDir,
        CLIPVAULT_PORT: String(PORT),
        CLIPVAULT_APP_VERSION: '3.0.0',
      },
      stdio: 'ignore',
    });
    const start = Date.now();
    while (Date.now() - start < 10000) {
      try {
        const r = await fetch(`${BASE_URL}/api/health`);
        if (r.ok) {
          const h = await r.json();
          assert.equal(h.version, '3.0.0');
          return;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 150));
    }
    throw new Error('v3.0 test server did not become healthy');
  });

  after(async () => {
    if (serverProc && !serverProc.killed) {
      const exited = new Promise((resolve) => serverProc.once('exit', resolve));
      serverProc.kill();
      await Promise.race([exited, new Promise((r) => setTimeout(r, 2000))]);
    }
    if (tmpDir) {
      for (let i = 0; i < 6; i++) {
        try {
          fs.rmSync(tmpDir, { recursive: true, force: true });
          break;
        } catch {
          await new Promise((r) => setTimeout(r, 120));
        }
      }
    }
  });

  it('serves all 6 native adapters via GET /api/adapters and honors auto-update push toggle', async () => {
    const res = await (await fetch(`${BASE_URL}/api/adapters`)).json();
    assert.ok(Array.isArray(res.adapters));
    const ids = res.adapters.map((a) => a.id);
    for (const p of ['douyin', 'channels', 'bilibili', 'xiaohongshu', 'kuaishou', 'youtube']) {
      assert.ok(ids.includes(p), `GET /api/adapters missing ${p}`);
    }
    const ch = res.adapters.find((a) => a.id === 'channels');
    assert.ok(ch.channels_inbox_dir);
    assert.ok(Array.isArray(ch.specialty_tags) && ch.specialty_tags.length >= 2);

    // Disable automatic update push -> GET /api/update-check returns auto_push_enabled: false & should_prompt: false
    const prefOff = await (await fetch(`${BASE_URL}/api/update-check/preference`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ auto_push: false }),
    })).json();
    assert.equal(prefOff.ok, true);
    assert.equal(prefOff.auto_push_enabled, false);

    const chkOff = await (await fetch(`${BASE_URL}/api/update-check`)).json();
    assert.equal(chkOff.auto_push_enabled, false);
    assert.equal(chkOff.should_prompt, false);

    // Re-enable automatic update push cleanly
    const prefOn = await (await fetch(`${BASE_URL}/api/update-check/preference`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ auto_push: true }),
    })).json();
    assert.equal(prefOn.auto_push_enabled, true);
  });

  it('supports Compound Studio end-to-end HTTP workflow with strict vault isolation + Channels upload', async () => {
    // Seed 2 vault items
    await fetch(`${BASE_URL}/api/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'v3_test',
        items: [
          {
            video_key: 'douyin:http_keep_vault',
            platform: 'douyin',
            title: '主库保留视频',
            author: '主库作者',
            tldr: '应该一直留在普通主库',
            penetration_level: 'L4',
          },
          {
            video_key: 'xiaohongshu:66a1b2c3000000001e02f888',
            platform: 'xiaohongshu',
            title: '小红书爆款图文复盘',
            author: '爆款对标作者',
            tldr: '首图大字反差 + 5张对比步骤图',
            key_points: ['[00:00] 首图强冲突标题', '[00:15] 前后效果实测对比', '[00:40] 评论区置顶引流'],
            transcript: '首图一定要放前后反差对比，前3秒抓停滑，后面直接给三步操作清单，结尾引导收藏。',
            penetration_level: 'L4',
          },
        ],
      }),
    });

    const initialVault = await (await fetch(`${BASE_URL}/api/items`)).json();
    assert.equal(initialVault.items.length, 2);
    const xhsItem = initialVault.items.find((x) => x.platform === 'xiaohongshu');

    // Move xhsItem to Compound Studio with mode='now'
    const moveRes = await (await fetch(`${BASE_URL}/api/compound/videos/move`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [xhsItem.id], scope: 'benchmark', mode: 'now', benchmark_niche: '小红书图文' }),
    })).json();
    assert.equal(moveRes.ok, true);
    assert.equal(moveRes.moved_count, 1);
    assert.equal(moveRes.items[0].workspace_scope, 'benchmark');
    assert.equal(moveRes.items[0].deconstruct_status, 'done');

    // Verify Main Vault now only shows 1 item!
    const afterVault = await (await fetch(`${BASE_URL}/api/items`)).json();
    assert.equal(afterVault.items.length, 1);
    assert.equal(afterVault.items[0].title, '主库保留视频');

    // Verify Remix Asset Pack endpoint
    const packRes = await (await fetch(`${BASE_URL}/api/compound/videos/${xhsItem.id}/remix-pack`)).json();
    assert.equal(packRes.ok, true);
    assert.ok(packRes.markdown.includes('小红书爆款图文复盘'));

    // Verify Channels streaming MP4 upload rejects tiny corrupt file (<4KB) and accepts valid MP4 into benchmark scope
    const tinyBad = await fetch(`${BASE_URL}/api/channels/upload?platform=channels&workspace_scope=benchmark`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: Buffer.alloc(64, 0),
    });
    assert.equal(tinyBad.status, 400);

    const fakeMp4 = Buffer.concat([
      Buffer.from('00000018667479706d703432000000006d70343269736f6d', 'hex'),
      Buffer.alloc(8192, 0x11),
    ]);
    const upRes = await (await fetch(
      `${BASE_URL}/api/channels/upload?platform=channels&workspace_scope=benchmark&mode=next&title=${encodeURIComponent('视频号爆款直传测试')}&author=${encodeURIComponent('视频号大V')}&filename=demo_channels.mp4`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: fakeMp4,
      }
    )).json();
    assert.equal(upRes.ok, true);
    assert.equal(upRes.item.platform, 'channels');
    assert.equal(upRes.item.workspace_scope, 'benchmark');
    assert.equal(upRes.item.deconstruct_status, 'queued_next');

    const vaultAfterUpload = await (await fetch(`${BASE_URL}/api/items`)).json();
    assert.equal(vaultAfterUpload.items.length, 1, 'benchmark channels upload must NOT leak into Main Vault');

    const overview = await (await fetch(`${BASE_URL}/api/compound/overview`)).json();
    assert.equal(overview.stats.videos_count, 2);
    assert.equal(overview.stats.deconstructed_count, 1);
    assert.equal(overview.stats.queued_next_count, 1);
  });

  it('executes clipvault_compound_manage, commit, and list over MCP stdio JSON-RPC', async () => {
    const mcp = spawn(process.execPath, [path.join(APP_ROOT, 'src', 'mcp', 'mcp-server.mjs')], {
      cwd: APP_ROOT,
      env: { ...process.env, CLIPVAULT_DATA_DIR: tmpDir, CLIPVAULT_PORT: String(PORT) },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const pending = new Map();
    let buf = '';
    mcp.stdout.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line) continue;
        try {
          const msg = JSON.parse(line);
          if (msg.id && pending.has(msg.id)) {
            const { resolve } = pending.get(msg.id);
            pending.delete(msg.id);
            resolve(msg);
          }
        } catch {}
      }
    });

    const rpc = (id, method, params) =>
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`MCP timeout id=${id}`)), 8000);
        pending.set(id, {
          resolve: (m) => {
            clearTimeout(timer);
            resolve(m);
          },
        });
        mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
      });

    await rpc(1, 'initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'v3test', version: '1.0' } });

    const enqResp = await rpc(2, 'tools/call', {
      name: 'clipvault_compound_manage',
      arguments: {
        action: 'enqueue_url',
        url: 'https://www.kuaishou.com/short-video/3xmcpdemo999',
        title: '快手老铁实战爆款口播',
        author: '快手对标达人',
        mode: 'next',
      },
    });
    const enqData = JSON.parse(enqResp.result.content[0].text);
    assert.equal(enqData.ok, true);
    assert.ok(enqData.item_id > 0);

    const commitResp = await rpc(3, 'tools/call', {
      name: 'clipvault_compound_commit',
      arguments: {
        id: enqData.item_id,
        benchmark_niche: '快手实用干货',
        deconstruct: {
          hook_type: '反常识痛点',
          hook_line: '别再花冤枉钱买剪辑课了，这3个免费工具就够了',
          hook_why: '直接省钱切入，前2秒抓精准人群',
          pacing_segments: [
            { phase: '黄金3秒钩子', start: '00:00', end: '00:04', color: 'rose', purpose: '拦停划走', summary: '省钱反差提问' },
            { phase: '实操干货', start: '00:04', end: '00:45', color: 'blue', purpose: '价值兑现', summary: '逐一展示3个免费工具' },
            { phase: '行动转化', start: '00:45', end: '00:55', color: 'emerald', purpose: '评论复利', summary: '引导评论领清单' },
          ],
          viral_drivers: ['真实省钱收益明确', '节奏紧凑无废话'],
          comment_topics: ['安卓和苹果都能免费用吗？'],
          remix_skeleton: '开场反问 -> 3工具同屏对比 -> 评论区留资料入口',
        },
      },
    });
    const commitData = JSON.parse(commitResp.result.content[0].text);
    assert.equal(commitData.ok, true);
    assert.equal(commitData.workspace_scope, 'benchmark');
    assert.equal(commitData.deconstruct_status, 'done');
    assert.equal(commitData.deconstruct.hook_type, '反常识痛点');

    const listResp = await rpc(4, 'tools/call', {
      name: 'clipvault_compound_list',
      arguments: { platform: 'kuaishou' },
    });
    const listData = JSON.parse(listResp.result.content[0].text);
    assert.equal(listData.ok, true);
    assert.equal(listData.items.length, 1);
    assert.equal(listData.items[0].hook_type, '反常识痛点');

    mcp.kill();
  });
});

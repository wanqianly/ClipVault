#!/usr/bin/env node
/**
 * ClipVault Unified Penetration Pipeline CLI (pipeline.mjs)
 *
 * 为任意 AI Agent（豆包 / Claude / Codex / OpenClaw / Antigravity 等）提供标准化 3 步视频穿透流水线：
 *   1. node pipeline.mjs plan     -> 按主人配置拉取收藏/喜爱目录、增量去重、客观预打分，输出候选计划（支持 Agent 结合自身记忆改选 Top N）
 *   2. node pipeline.mjs prepare  -> 串行防风控下载视频 + 调用本地关键帧/纯口播短路/Whisper 引擎 + 清理临时 MP4，输出 AI 资料包
 *   3. node pipeline.mjs commit   -> 合并 Agent 撰写的极简卡片总结与本地真实穿透证据（严禁虚标等级），入库 SQLite + 写战报 + 推 SSE 刷新
 *   辅助：node pipeline.mjs login --platform douyin
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createDatabase } from './db.mjs';
import {
  computeVideoKey,
  detectPlatform,
  getBeijingDateString,
  mergeSourceList,
  normalizeCount,
  normalizeDate,
  normalizeDuration,
  normalizeSourceList,
  parseClipInput,
} from './parser.mjs';
import { getAdapter, runAdapter } from '../adapters/registry.mjs';
import { resolvePythonBin, resolveRuntimePaths } from './paths.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '../..');
const RUNTIME = resolveRuntimePaths(APP_ROOT);
const DATA_DIR = RUNTIME.dataDir;
const DB_PATH = RUNTIME.dbPath;
const CONFIG_PATH = RUNTIME.configPath;
const MEDIA_DIR = RUNTIME.mediaDir;
const AUTH_DIR = RUNTIME.authDir;
const WORK_DIR = RUNTIME.workDir;
const TMP_VIDEO_DIR = path.join(WORK_DIR, 'tmp_videos');
const PENETRATE_PY = path.join(APP_ROOT, 'tools', 'clipvault_penetrate.py');
const PORT = Number(process.env.CLIPVAULT_PORT || 4688);
const HOST = process.env.CLIPVAULT_HOST || '127.0.0.1';

const LEVEL_RANK = { L4: 4, L3: 3, L2: 2, L1: 1, L0: 0 };

const LOCAL_SPEC_PATH = path.join(APP_ROOT, 'docs', 'CARD_EDITORIAL_SPEC.md');
const EDITORIAL_CONTRACT = {
  spec_file: fs.existsSync(LOCAL_SPEC_PATH) ? LOCAL_SPEC_PATH : path.resolve(APP_ROOT, '../docs/CARD_EDITORIAL_SPEC.md'),
  outer_card_strict: {
    title: '事件/主题名（严格 8~18 字，彻底删掉 #话题、@提及与感叹号）',
    tldr: '记忆锚点核心钩子（严格 ≤2 行、12~26 字！直击最值钱的结论/做法/数字，帮看过一半或没看完的主人 2 秒唤起记忆，严禁“本视频主要介绍了/非常实用”等套话）',
    category: '自然通俗的人话分类（2~8 字），不要硬套刻板四字八股词！可按主人实际收藏内容自由新建（如 AI编程、视频出片、3D建模、英语考试、副业项目、效率工具、生活好物等），同主题自动聚合。',
    cover_frame_index: '可选整数（1-based）：从已提取的关键帧中挑选最能唤起记忆的一帧作为卡片封面（永不失效且零额外消耗）；不填时由系统自动选信息密度最高的一帧。',
  },
  drawer_schema_by_type: {
    动手教程: '必填前置工具(resources) + 完整不跳步步骤(steps，含精确命令/菜单/参数，末步含验证标准) + 易错卡点与前提限制(pitfalls)',
    好物工具: '必填精准工具名/仓库/网址(resources) + 免费/收费/系统门槛限制(pitfalls) + 适用场景(key_points)',
    案例复盘: '必填核心杠杆动作与关键数据(key_points带[MM:SS]) + 不可盲抄的前提限制(pitfalls)',
    避坑对比: '必填结论先行与红黑榜梯度(key_points，禁止和稀泥) + 最大雷区(pitfalls)',
    想法观点: '必填底层逻辑链(key_points) + 落地行动改变，禁止空洞鸡汤',
  },
  anti_hallucination_rule: '视频画面或语音未给全的具体参数/命令/网址，严禁 AI 脑补编造，必须诚实标注 [原片未展示具体参数，请回看 MM:SS]。',
  drawer_plain_explainer_zone: 'plain_explainer（放宽区）：可结合你对当前主人的长期记忆与知识背景，用大白话多解释几句难懂术语、前置背景或举例，防止主人看完仍云里雾里。',
  required_fields: [
    'video_key',
    'title',
    'tldr',
    'category (自然人话分类，可自由新建，拒绝死板八股)',
    'content_type (动手教程|好物工具|案例复盘|避坑对比|想法观点)',
    'cover_frame_index (可选 1-based 整数，选最抓眼球的关键帧作本地封面)',
    'tags (2~4个短词)',
    'rating (1~5整数)',
    'ad_flag (无|软广|纯带货|标题党)',
    'pitfalls (前提限制与易错避坑，无则空字符串)',
    'key_points (数组)',
    'steps (动手教程类必填完整有序数组，非教程可为空)',
    'resources (具体工具/仓库/链接名数组)',
    'plain_explainer (面向主人的通俗补充解读，可结合记忆多讲几句避免看不懂)',
  ],
};

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const cur = argv[i];
    if (cur.startsWith('--')) {
      const key = cur.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        args[key] = true;
      } else {
        args[key] = next;
        i += 1;
      }
    } else {
      args._.push(cur);
    }
  }
  return args;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function parseDurationSeconds(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 10000 ? Math.round(raw / 1000) : Math.round(raw);
  }
  const s = String(raw || '').trim();
  if (!s) return 0;
  const parts = s.split(':').map(Number);
  if (parts.every((n) => Number.isFinite(n))) {
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  const m = s.match(/(\d+)/);
  return m ? Number(m[1]) : 0;
}

/**
 * 客观普适价值基础分（0-100）：不写死任何个人垂直偏好，对所有用户通用。
 * 若外部 Agent 有关于该主人的长期记忆，可直接覆盖筛选结果。
 */
function scoreCandidateObjective(item) {
  let score = 10;

  // 1. 留存信号：收藏代表明确想留存复看，赞+藏最高
  const src = normalizeSourceList(item.source_list);
  if (src === '赞+藏') score += 32;
  else if (src === '收藏') score += 24;
  else score += 10;

  // 2. 时长结构信号：35秒~12分钟通常是高信息密度讲解/教程/拆解
  const sec = parseDurationSeconds(item.duration_raw ?? item.duration);
  if (sec >= 45 && sec <= 720) score += 18;
  else if (sec >= 25 && sec < 45) score += 12;
  else if (sec > 720 && sec <= 2400) score += 14;
  else if (sec > 0 && sec < 15) score += 3;
  else score += 8;

  // 3. 文案结构密度（客观形态词，非特定行业）
  const title = String(item.title || '');
  const cleanTitle = title.replace(/#[^\s#]+/g, '').trim();
  if (cleanTitle.length >= 16) score += 8;
  else if (cleanTitle.length >= 8) score += 5;
  if (/教程|实操|步骤|方法|攻略|清单|对比|拆解|原理|避坑|开源|免费|工具|神器|模板|指南|复盘|完整|合集/.test(cleanTitle)) {
    score += 10;
  }

  // 4. 社区互动与讨论深度
  const digg = normalizeCount(item.digg_count);
  const comm = normalizeCount(item.comment_count);
  if (digg > 0) score += Math.min(14, Math.round(Math.log10(digg + 1) * 3.1));
  if (digg >= 100 && comm > 0) {
    const ratio = comm / digg;
    if (ratio >= 0.03) score += 6;
    else if (ratio >= 0.015) score += 3;
  }

  // 5. 新鲜度轻微加权
  const pub = normalizeDate(item.published_at, '');
  if (pub) {
    const ageDays = Math.max(0, (Date.now() - new Date(`${pub}T00:00:00+08:00`).getTime()) / 86400_000);
    if (ageDays <= 14) score += 6;
    else if (ageDays <= 60) score += 3;
  }

  return Math.max(0, Math.min(100, Math.round(score)));
}

function cleanEditorialTitle(raw) {
  let s = String(raw || '').trim();
  // Strip trailing or inline #hashtags and noisy mentions while keeping real content
  s = s.replace(/#[^\s#]{1,32}/g, ' ').replace(/\s+/g, ' ').trim();
  s = s.replace(/^[【\[]?(?:干货|必看|建议收藏|强烈推荐|太牛了|绝了)[】\]]?[：:！!\s]*/i, '').trim();
  s = s.replace(/[！!]{2,}/g, '！').trim();
  return s || String(raw || '').trim();
}

function runPythonPenetrate(pyArgs, timeoutMs = 900_000) {
  const py = resolvePythonBin();
  return new Promise((resolve) => {
    execFile(
      py.bin,
      [...py.prefixArgs, PENETRATE_PY, ...pyArgs],
      {
        cwd: APP_ROOT,
        encoding: 'utf8',
        maxBuffer: 25 * 1024 * 1024,
        timeout: timeoutMs,
        env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      },
      (err, stdout, stderr) => {
        const lines = String(stdout || '').trim().split(/\r?\n/).filter(Boolean);
        for (let i = lines.length - 1; i >= 0; i--) {
          try {
            resolve(JSON.parse(lines[i]));
            return;
          } catch {}
        }
        resolve({
          ok: false,
          error: (stderr || err?.message || 'clipvault_penetrate.py 未返回有效 JSON').trim().slice(0, 400),
        });
      }
    );
  });
}

function postLiveServer(urlPath, payload) {
  return new Promise((resolve) => {
    const body = JSON.stringify(payload);
    const req = http.request(
      {
        hostname: HOST,
        port: PORT,
        path: urlPath,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) },
        timeout: 1500,
      },
      (res) => {
        res.resume();
        resolve(res.statusCode === 200);
      }
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => { req.destroy(); resolve(false); });
    req.write(body);
    req.end();
  });
}

function notifyLiveServer(payload) {
  return postLiveServer('/api/notify', payload);
}

function reportProgress(payload) {
  return postLiveServer('/api/progress', payload);
}

async function cmdLogin(args) {
  const platformId = String(args.platform || 'douyin').trim().toLowerCase();
  const ad = getAdapter(platformId);
  if (!ad) {
    console.log(JSON.stringify({ ok: false, status: 'adapter_missing', error: `未安装平台适配器: ${platformId}` }, null, 2));
    process.exit(1);
  }
  fs.mkdirSync(AUTH_DIR, { recursive: true });
  const authFile = path.join(AUTH_DIR, `${platformId}_cookies.json`);
  const result = await runAdapter(platformId, ['--action', 'login', '--auth-file', authFile], 210_000);
  const store = createDatabase(DB_PATH, CONFIG_PATH);
  store.updatePlatformAccount(platformId, {
    display_name: ad.name || platformId,
    connected: Boolean(result.ok && result.connected !== false),
    account_label: result.account_label || '',
    last_sync_status: result.ok ? 'connected' : (result.status || 'login_failed'),
    last_sync_message: result.reason || (result.ok ? '扫码登录成功' : '登录未完成'),
  });
  store.close();
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
}

async function cmdPlan(args) {
  fs.mkdirSync(WORK_DIR, { recursive: true });
  const store = createDatabase(DB_PATH, CONFIG_PATH);
  const config = store.getConfig();

  const platforms = args.platform
    ? String(args.platform).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
    : config.platforms;
  const scopes = args.scopes
    ? String(args.scopes).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
    : config.scopes;
  const topN = Math.max(1, Math.min(100, Number(args['top-n'] || config.initial_top_n) || 15));
  const maxItems = Math.max(20, Math.min(2000, Number(args['max-items']) || 300));

  const forceMode = args.mode;
  const mode = forceMode || (config.initial_completed && config.incremental_only_after_init ? 'incremental' : 'initial_top15');

  const rawEntries = [];
  const platformErrors = [];
  const platformScopeCounts = {};
  const scopeWarnings = [];

  if (args['catalog-file']) {
    const raw = JSON.parse(fs.readFileSync(path.resolve(String(args['catalog-file'])), 'utf8'));
    const list = Array.isArray(raw) ? raw : Array.isArray(raw.items) ? raw.items : [];
    rawEntries.push(...list);
  } else {
    for (const p of platforms) {
      const authFile = path.join(AUTH_DIR, `${p}_cookies.json`);
      const res = await runAdapter(
        p,
        ['--action', 'catalog', '--auth-file', authFile, '--scopes', scopes.join(','), '--max-items', String(maxItems)],
        240_000
      );
      if (res.scope_counts && typeof res.scope_counts === 'object') {
        platformScopeCounts[p] = res.scope_counts;
      }
      if (Array.isArray(res.scope_warnings) && res.scope_warnings.length > 0) {
        for (const w of res.scope_warnings) scopeWarnings.push(`[${p}] ${w}`);
      }
      if (!res.ok) {
        platformErrors.push({ platform: p, status: res.status || 'error', reason: res.reason || res.error || '目录拉取失败' });
        store.updatePlatformAccount(p, {
          connected: res.status === 'captcha_blocked' ? true : false,
          last_sync_status: res.status || 'failed',
          last_sync_message: res.reason || res.error || '目录拉取失败',
        });
        continue;
      }
      const scDesc = res.scope_counts
        ? `（${Object.entries(res.scope_counts).map(([k, v]) => `${k === 'favorite' ? '收藏' : k === 'like' ? '喜爱' : k} ${v}`).join(' · ')}）`
        : '';
      store.updatePlatformAccount(p, {
        connected: true,
        last_sync_at: new Date().toISOString(),
        last_sync_status: 'catalog_ok',
        last_sync_message: `成功扫描 ${(res.items || []).length} 条目录${scDesc}`,
      });
      if (Array.isArray(res.items)) rawEntries.push(...res.items);
    }
  }

  if (rawEntries.length === 0 && platformErrors.length > 0) {
    store.close();
    const errOut = {
      ok: false,
      mode,
      status: platformErrors[0].status,
      errors: platformErrors,
      action_required: '请先完成对应平台的扫码登录或安全验证，再重新运行 plan。',
    };
    console.log(JSON.stringify(errOut, null, 2));
    process.exit(1);
  }

  // Normalize & merge duplicates across favorite + like lists (preserving original newest-first list_order)
  const byKey = new Map();
  let scanIdx = 0;
  for (const r of rawEntries) {
    if (!r || typeof r !== 'object') continue;
    const platform = detectPlatform(r.platform, r.url);
    const vid = String(r.video_id || r.aweme_id || r.bvid || '').trim();
    const url = r.url || (platform === 'douyin' && vid ? `https://www.douyin.com/video/${vid}` : '');
    const title = String(r.title || r.desc || '').trim();
    const author = String(r.author || r.nickname || '').trim();
    const videoKey = r.video_key || computeVideoKey(platform, url, author, title, vid);
    const sourceList = normalizeSourceList(r.source_list);

    if (byKey.has(videoKey)) {
      const ex = byKey.get(videoKey);
      ex.source_list = mergeSourceList(ex.source_list, sourceList);
      ex.digg_count = Math.max(ex.digg_count, normalizeCount(r.digg_count));
      ex.comment_count = Math.max(ex.comment_count, normalizeCount(r.comment_count));
      if (!ex.stream_url && r.stream_url) ex.stream_url = r.stream_url;
      if (!ex.cover_url && r.cover_url) ex.cover_url = r.cover_url;
    } else {
      byKey.set(videoKey, {
        list_order: scanIdx++,
        video_key: videoKey,
        platform,
        video_id: vid,
        url,
        title,
        author,
        published_at: normalizeDate(r.published_at ?? r.create_time, ''),
        duration_raw: r.duration ?? 0,
        duration: normalizeDuration(r.duration),
        digg_count: normalizeCount(r.digg_count),
        comment_count: normalizeCount(r.comment_count),
        cover_url: String(r.cover_url || ''),
        source_list: sourceList,
        stream_url: String(r.stream_url || ''),
      });
    }
  }

  const known = store.getKnownVideoKeys();
  const allScanned = [...byKey.values()];
  const newCandidates = [];
  let alreadyKnownCount = 0;

  for (const item of allScanned) {
    if (known.penetrated.has(item.video_key)) {
      alreadyKnownCount += 1;
      continue;
    }
    if (mode === 'incremental' && known.cold.has(item.video_key)) {
      alreadyKnownCount += 1;
      continue;
    }
    item.base_score = scoreCandidateObjective(item);
    newCandidates.push(item);
  }

  if (mode === 'initial_top15') {
    newCandidates.sort((a, b) => (b.base_score - a.base_score) || (b.digg_count - a.digg_count));
  } else {
    // 增量模式保留原平台“最新收藏/点赞在前”的顺序，方便先穿透今天刚藏的视频
    newCandidates.sort((a, b) => (a.list_order - b.list_order));
  }

  const targetLimit = mode === 'initial_top15' ? topN : newCandidates.length;
  const recommendedIds = newCandidates.slice(0, targetLimit).map((x) => x.video_key);

  const plan = {
    ok: true,
    generated_at: new Date().toISOString(),
    mode,
    platforms,
    scopes,
    initial_top_n: topN,
    scanned_count: allScanned.length,
    scope_counts: platformScopeCounts,
    scope_warnings: scopeWarnings,
    already_known_count: alreadyKnownCount,
    new_candidates_count: newCandidates.length,
    cold_archive_total: store.getColdArchiveCount(),
    recommended_top_n: recommendedIds,
    platform_errors: platformErrors,
    selection_guidance:
      mode === 'initial_top15'
        ? `当前为首次冷启动，共发现 ${newCandidates.length} 条未穿透视频。若你（Agent）拥有关于主人的长期记忆与兴趣偏好，请优先结合主人记忆从 candidates 中自选最有价值的 ${topN} 条 video_key 传给 prepare --ids；若无记忆，直接运行 prepare 即可使用客观综合分 Top ${topN}。其余历史条目将在 commit 时自动归入冷库，后续将全量穿透所有新增视频。`
        : `当前为全量增量模式（不设上限），共发现 ${newCandidates.length} 条新增加视频，将全部穿透（新增多少穿透多少）。`,
    candidates: newCandidates,
  };

  const planOut = path.resolve(String(args.out || path.join(WORK_DIR, 'plan_latest.json')));
  fs.writeFileSync(planOut, JSON.stringify(plan, null, 2), 'utf8');
  store.close();

  // Print compact summary (keep full candidates in plan_latest.json so terminal stays readable)
  console.log(
    JSON.stringify(
      {
        ok: true,
        plan_path: planOut,
        mode: plan.mode,
        scanned_count: plan.scanned_count,
        scope_counts: plan.scope_counts,
        scope_warnings: plan.scope_warnings,
        already_known_count: plan.already_known_count,
        new_candidates_count: plan.new_candidates_count,
        recommended_count: recommendedIds.length,
        recommended_top_n: recommendedIds,
        platform_errors: platformErrors,
        selection_guidance: plan.selection_guidance,
      },
      null,
      2
    )
  );
}

async function cmdPrepare(args) {
  fs.mkdirSync(WORK_DIR, { recursive: true });
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  fs.mkdirSync(TMP_VIDEO_DIR, { recursive: true });

  const startedAt = new Date().toISOString();
  const t0 = Date.now();
  const planPath = path.resolve(String(args.plan || path.join(WORK_DIR, 'plan_latest.json')));
  if (!fs.existsSync(planPath)) {
    console.log(JSON.stringify({ ok: false, error: `未找到计划文件: ${planPath}，请先运行 plan` }, null, 2));
    process.exit(1);
  }

  const plan = JSON.parse(fs.readFileSync(planPath, 'utf8'));
  const store = createDatabase(DB_PATH, CONFIG_PATH);
  const config = store.getConfig();
  const styleMemory = store.getStyleMemory();
  store.close();

  const candidates = Array.isArray(plan.candidates) ? plan.candidates : [];
  let selectedSet;
  if (args.ids && typeof args.ids === 'string') {
    const rawIds = args.ids.split(/[,，\s]+/).map((s) => s.trim()).filter(Boolean);
    selectedSet = new Set(rawIds);
  } else {
    selectedSet = new Set(plan.recommended_top_n || []);
  }

  const targets = candidates.filter((c) => selectedSet.has(c.video_key) || (c.video_id && selectedSet.has(c.video_id)));
  const coldCandidates = candidates.filter((c) => !targets.includes(c));

  // Optional local file map for deterministic offline testing: { "<video_key_or_id>": "<local_mp4_path>" }
  let localMap = null;
  if (args['local-map']) {
    localMap = JSON.parse(fs.readFileSync(path.resolve(String(args['local-map'])), 'utf8'));
  }

  const penMode = args.mode === 'deep' ? 'deep' : 'standard';
  const maxFrames = args['max-frames'] !== undefined
    ? Number(args['max-frames'])
    : Number(config.penetration.max_keyframes ?? 0);
  const whisperModel = String(args['whisper-model'] || config.penetration.whisper_model || 'small');
  const buildSheet = config.penetration.contact_sheet !== false;
  const keepRawVideo = Boolean(config.penetration.keep_raw_video);
  const deleteSource = true; // always clean tmp_videos copy; if keepRawVideo is true, --save-video archives cleanly into media/<key>/source.mp4
  const skipWhisper = Boolean(args['skip-whisper']);

  const packs = [];
  const levelCounts = { L4: 0, L3: 0, L2: 0, L1: 0 };
  let downloadFailed = 0;

  for (let i = 0; i < targets.length; i++) {
    const item = targets[i];
    const safeName = item.video_key.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
    const tmpMp4 = path.join(TMP_VIDEO_DIR, `${safeName}.mp4`);
    const packJsonPath = path.join(WORK_DIR, `pack_${safeName}.json`);

    await reportProgress({
      active: true,
      current: i + 1,
      total: targets.length,
      stage: '正在下载并提取关键帧与逐字稿',
      current_title: cleanEditorialTitle(item.title).slice(0, 40),
    });

    let videoReady = false;
    let failReason = '';

    if (localMap) {
      const mapped = localMap[item.video_key] || (item.video_id ? localMap[item.video_id] : '');
      if (mapped && fs.existsSync(mapped)) {
        // Copy into tmpMp4 so --delete-source deletes only the working copy and never destroys test fixtures
        fs.copyFileSync(mapped, tmpMp4);
        videoReady = true;
      } else {
        failReason = '未提供本地视频文件（模拟私密/失效降级为 L1）';
      }
    } else {
      if (i > 0) {
        // Human-paced jitter between downloads (anti-risk iron rule)
        await sleep(2500 + Math.floor(Math.random() * 2200));
      }
      const authFile = path.join(AUTH_DIR, `${item.platform}_cookies.json`);
      const dlArgs = [
        '--action', 'download',
        '--auth-file', authFile,
        '--video-id', item.video_id || '',
        '--url', item.url || '',
        '--out', tmpMp4,
      ];
      if (item.stream_url) dlArgs.push('--stream-url', item.stream_url);
      const dlRes = await runAdapter(item.platform, dlArgs, 120_000);
      if (dlRes.ok && fs.existsSync(tmpMp4)) {
        videoReady = true;
      } else {
        failReason = dlRes.reason || dlRes.error || '视频流不可用（已删/私密/限流）';
      }
    }

    if (!videoReady) {
      downloadFailed += 1;
      levelCounts.L1 += 1;
      packs.push({
        video_key: item.video_key,
        platform: item.platform,
        video_id: item.video_id,
        url: item.url,
        original_title: item.title,
        clean_title_hint: cleanEditorialTitle(item.title),
        author: item.author,
        published_at: item.published_at,
        collected_at: getBeijingDateString(),
        duration: item.duration,
        cover_url: item.cover_url,
        source_list: item.source_list,
        digg_count: item.digg_count,
        comment_count: item.comment_count,
        value_score: item.base_score || 0,
        penetration_level: 'L1',
        penetration_note: `轻量元数据降级：${failReason}`,
        is_talking_head: false,
        keyframes: [],
        contact_sheet_path: '',
        contact_sheet_abs: '',
        transcript: '',
        deleted_source: false,
      });
      continue;
    }

    const pyArgs = [
      '--video', tmpMp4,
      '--video-key', item.video_key,
      '--media-root', MEDIA_DIR,
      '--pack-out', packJsonPath,
      '--max-frames', String(maxFrames),
      '--whisper-model', whisperModel,
      '--mode', penMode,
    ];
    if (!buildSheet) pyArgs.push('--no-contact-sheet');
    if (keepRawVideo) pyArgs.push('--save-video');
    if (deleteSource) pyArgs.push('--delete-source');
    if (skipWhisper) pyArgs.push('--skip-whisper');

    const perVideoTimeoutMs = Math.max(60, Number(args.timeout) || 900) * 1000;
    const pen = await runPythonPenetrate(pyArgs, perVideoTimeoutMs);
    if (!pen.ok) {
      try { if (deleteSource && fs.existsSync(tmpMp4)) fs.unlinkSync(tmpMp4); } catch {}
      downloadFailed += 1;
      levelCounts.L1 += 1;
      packs.push({
        video_key: item.video_key,
        platform: item.platform,
        video_id: item.video_id,
        url: item.url,
        original_title: item.title,
        clean_title_hint: cleanEditorialTitle(item.title),
        author: item.author,
        published_at: item.published_at,
        collected_at: getBeijingDateString(),
        duration: item.duration,
        cover_url: item.cover_url,
        source_list: item.source_list,
        digg_count: item.digg_count,
        comment_count: item.comment_count,
        value_score: item.base_score || 0,
        penetration_level: 'L1',
        penetration_note: `音画解析异常降级：${pen.error || '未知错误'}`,
        is_talking_head: false,
        keyframes: [],
        contact_sheet_path: '',
        contact_sheet_abs: '',
        transcript: '',
        deleted_source: deleteSource,
      });
      continue;
    }

    const lvl = ['L4', 'L3', 'L2', 'L1'].includes(pen.penetration_level) ? pen.penetration_level : 'L1';
    levelCounts[lvl] += 1;
    packs.push({
      video_key: item.video_key,
      platform: item.platform,
      video_id: item.video_id,
      url: item.url,
      original_title: item.title,
      clean_title_hint: cleanEditorialTitle(item.title),
      author: item.author,
      published_at: item.published_at,
      collected_at: getBeijingDateString(),
      duration: pen.duration || item.duration,
      cover_url: item.cover_url,
      source_list: item.source_list,
      digg_count: item.digg_count,
      comment_count: item.comment_count,
      value_score: item.base_score || 0,
      penetration_level: lvl,
      penetration_note: pen.penetration_note || '',
      is_talking_head: Boolean(pen.is_talking_head),
      keyframes: pen.keyframes || [],
      best_cover_index: Number(pen.best_cover_index || 1),
      contact_sheet_path: pen.contact_sheet_path || '',
      contact_sheet_abs: pen.contact_sheet_abs || '',
      local_video_path: pen.local_video_path || '',
      transcript: pen.transcript || '',
      deleted_source: Boolean(pen.deleted_source),
      elapsed_sec: pen.elapsed_sec || 0,
    });
  }

  const readyPayload = {
    ok: true,
    prepared_at: new Date().toISOString(),
    run_meta: {
      mode: plan.mode,
      platforms: plan.platforms || ['douyin'],
      scopes: plan.scopes || ['favorite', 'like'],
      scanned_count: plan.scanned_count || candidates.length,
      already_known_count: plan.already_known_count || 0,
      target_count: targets.length,
      download_failed_count: downloadFailed,
      level_counts: levelCounts,
      started_at: startedAt,
      prepare_duration_sec: Math.max(1, Math.round((Date.now() - t0) / 1000)),
      cold_archive_candidates: coldCandidates.map((c) => ({
        video_key: c.video_key,
        platform: c.platform,
        video_id: c.video_id,
        title: c.title,
        author: c.author,
        url: c.url,
        source_list: c.source_list,
        digg_count: c.digg_count,
        comment_count: c.comment_count,
        value_score: c.base_score || 0,
        published_at: c.published_at,
      })),
    },
    editorial_contract: EDITORIAL_CONTRACT,
    user_style_memory: styleMemory,
    packs,
  };

  await reportProgress({
    active: targets.length > 0,
    current: targets.length,
    total: targets.length,
    stage: '音画素材已就绪，等待 AI 提炼卡片入库',
    current_title: '',
  });

  const outPath = path.resolve(String(args.out || path.join(WORK_DIR, 'packs_ready.json')));
  fs.writeFileSync(outPath, JSON.stringify(readyPayload, null, 2), 'utf8');

  console.log(
    JSON.stringify(
      {
        ok: true,
        packs_path: outPath,
        target_count: targets.length,
        level_counts: levelCounts,
        download_failed_count: downloadFailed,
        cold_archive_pending: coldCandidates.length,
        next_step: `请阅读 ${outPath}（重点看每条的 contact_sheet_abs 关键帧拼图与 transcript 逐字稿），按 editorial_contract 产出 summaries.json，最后执行 node "${__filename}" commit "<summaries.json>"`,
      },
      null,
      2
    )
  );
}

async function cmdCommit(args) {
  const summariesFile = args._[1] || args.summaries;
  if (!summariesFile || !fs.existsSync(path.resolve(String(summariesFile)))) {
    console.log(JSON.stringify({ ok: false, error: '请传入有效的 summaries.json 路径：node pipeline.mjs commit <summaries.json>' }, null, 2));
    process.exit(1);
  }

  const packsPath = path.resolve(String(args.packs || path.join(WORK_DIR, 'packs_ready.json')));
  const ready = fs.existsSync(packsPath) ? JSON.parse(fs.readFileSync(packsPath, 'utf8')) : { run_meta: {}, packs: [] };
  const packMap = new Map();
  for (const p of ready.packs || []) {
    packMap.set(p.video_key, p);
    if (p.video_id) packMap.set(p.video_id, p);
  }

  const rawSummaries = JSON.parse(fs.readFileSync(path.resolve(String(summariesFile)), 'utf8'));
  const summaryList = Array.isArray(rawSummaries)
    ? rawSummaries
    : Array.isArray(rawSummaries.items)
      ? rawSummaries.items
      : [rawSummaries];

  const mergedRaw = [];
  const levelCounts = { L4: 0, L3: 0, L2: 0, L1: 0 };
  const cfgStore = createDatabase(DB_PATH, CONFIG_PATH);
  const preferKfCover = cfgStore.getConfig().penetration?.prefer_keyframe_cover !== false;
  cfgStore.close();

  for (const s of summaryList) {
    if (!s || typeof s !== 'object') continue;
    const pack = packMap.get(s.video_key) || (s.video_id ? packMap.get(s.video_id) : null);

    // Merge Agent editorial writing with verified local media pack (never allow inflated penetration_level!)
    const verifiedKeyframes = (pack?.keyframes || []).map((kf, idx) => {
      const agentKf = Array.isArray(s.keyframes) ? s.keyframes[idx] : null;
      return {
        timestamp: kf.timestamp,
        src: kf.src,
        caption: (agentKf && typeof agentKf === 'object' && agentKf.caption) ? String(agentKf.caption).slice(0, 60) : (kf.caption || ''),
      };
    });

    // Pick local high-value keyframe as permanent card cover (Agent choice > auto best frame > remote cover fallback)
    let chosenCover = pack?.cover_url || s.cover_url || '';
    const requestedCoverIdx = Number(s.cover_frame_index || 0);
    if (verifiedKeyframes.length > 0) {
      if (requestedCoverIdx >= 1 && requestedCoverIdx <= verifiedKeyframes.length) {
        chosenCover = verifiedKeyframes[requestedCoverIdx - 1].src;
      } else if (preferKfCover) {
        const autoIdx = Math.max(1, Math.min(verifiedKeyframes.length, Number(pack?.best_cover_index || 1)));
        chosenCover = verifiedKeyframes[autoIdx - 1].src;
      }
    }

    const verifiedLevel = pack ? pack.penetration_level : (s.penetration_level || 'L1');
    const claimedLevel = String(s.penetration_level || verifiedLevel).toUpperCase();
    // Clamp to verified local ceiling so no Agent can claim L4 without real frames + transcript
    const finalLevel = pack
      ? ((LEVEL_RANK[claimedLevel] || 1) <= (LEVEL_RANK[verifiedLevel] || 1) ? claimedLevel : verifiedLevel)
      : verifiedLevel;

    if (levelCounts[finalLevel] !== undefined) levelCounts[finalLevel] += 1;
    else levelCounts.L1 += 1;

    mergedRaw.push({
      video_key: pack?.video_key || s.video_key,
      platform: pack?.platform || s.platform || 'douyin',
      video_id: pack?.video_id || s.video_id || '',
      url: pack?.url || s.url || '',
      title: cleanEditorialTitle(s.title || pack?.clean_title_hint || pack?.original_title || ''),
      author: s.author || pack?.author || '',
      published_at: s.published_at || pack?.published_at || '',
      collected_at: s.collected_at || pack?.collected_at || getBeijingDateString(),
      duration: pack?.duration || s.duration || '',
      cover_url: chosenCover,
      local_video_path: pack?.local_video_path || s.local_video_path || '',
      source_list: pack?.source_list || s.source_list || '收藏',
      digg_count: pack?.digg_count ?? s.digg_count ?? 0,
      comment_count: pack?.comment_count ?? s.comment_count ?? 0,
      category: s.category || '未分类',
      content_type: s.content_type || '想法观点',
      tags: s.tags || [],
      rating: s.rating ?? 0,
      ad_flag: s.ad_flag || '无',
      penetration_level: finalLevel,
      penetration_note: pack?.penetration_note || s.penetration_note || '',
      value_score: pack?.value_score ?? s.value_score ?? 0,
      keyframes: verifiedKeyframes.length ? verifiedKeyframes : (s.keyframes || []),
      contact_sheet_path: pack?.contact_sheet_path || s.contact_sheet_path || '',
      tldr: String(s.tldr || '').trim(),
      key_points: s.key_points || [],
      steps: s.steps || [],
      resources: s.resources || [],
      pitfalls: s.pitfalls || '',
      plain_explainer: s.plain_explainer || '',
      extra_notes: s.extra_notes || '',
      transcript: pack?.transcript || s.transcript || '',
    });
  }

  const { items, warnings } = parseClipInput(mergedRaw);
  if (!items.length) {
    console.log(JSON.stringify({ ok: false, error: '合并后未产出有效条目', warnings }, null, 2));
    process.exit(1);
  }

  const isSingleIncremental = Boolean(args.single);
  const store = createDatabase(DB_PATH, CONFIG_PATH);
  const meta = ready.run_meta || {};
  const source = String(args.source || 'agent');
  const importRes = store.importItems(items, source, `管道穿透入库（${meta.mode || 'manual'}）`);

  let coldArchived = 0;
  let runId = null;
  let durationSec = 1;
  let failedCount = 0;
  let summaryText = `已实时入库 ${items.length} 条卡片`;

  if (!isSingleIncremental) {
    const shouldArchiveRest = meta.mode === 'initial_top15' || Boolean(args['archive-rest']);
    if (shouldArchiveRest && Array.isArray(meta.cold_archive_candidates) && meta.cold_archive_candidates.length > 0) {
      coldArchived = store.archiveColdItems(meta.cold_archive_candidates);
    }
    if (meta.mode === 'initial_top15' && items.length > 0) {
      store.saveConfig({ initial_completed: true });
    }

    const finishedAt = new Date().toISOString();
    const startedAt = meta.started_at || finishedAt;
    durationSec = Math.max(
      1,
      Math.round((new Date(finishedAt).getTime() - new Date(startedAt).getTime()) / 1000) || (meta.prepare_duration_sec || 1)
    );
    const targetCount = meta.target_count || items.length;
    failedCount = Math.max(0, targetCount - items.length);
    summaryText =
      `本次穿透成功 ${items.length} / ${targetCount} 条` +
      (failedCount > 0 ? `（失败 ${failedCount} 条）` : '') +
      `｜穿透等级分布：L4全息 ${levelCounts.L4} · L3音文 ${levelCounts.L3} · L2视觉 ${levelCounts.L2} · L1轻量 ${levelCounts.L1}` +
      (coldArchived > 0 ? `｜已将 ${coldArchived} 条历史未选视频归入冷库，后续仅穿透增量` : '');

    runId = store.recordPenetrationRun(
      {
        mode: meta.mode || 'manual',
        platforms: meta.platforms || ['douyin'],
        scopes: meta.scopes || ['favorite', 'like'],
        status: failedCount === 0 ? 'success' : 'partial',
        scanned_count: meta.scanned_count || items.length,
        target_count: targetCount,
        success_count: items.length,
        failed_count: failedCount,
        skipped_count: (meta.already_known_count || 0) + coldArchived,
        l4_count: levelCounts.L4,
        l3_count: levelCounts.L3,
        l2_count: levelCounts.L2,
        l1_count: levelCounts.L1,
        duration_sec: durationSec,
        summary: summaryText,
        started_at: startedAt,
        finished_at: finishedAt,
      },
      0
    );

    store.setSetting('last_scheduled_run_date', getBeijingDateString());
    store.setSetting('last_scheduled_run_at', finishedAt);
  }
  store.close();

  const notified = await notifyLiveServer({
    reason: isSingleIncremental ? 'pipeline_single' : 'pipeline_commit',
    run_id: runId,
    inserted: importRes.inserted,
    updated: importRes.updated,
    touched_ids: importRes.touched_ids,
    levels: levelCounts,
  });
  if (!isSingleIncremental) {
    await reportProgress({ active: false, current: 0, total: 0, stage: '', current_title: '' });
  }

  const onboardingGuide = meta.mode === 'initial_top15'
    ? '【请一并告知主人】① 建议把当前对话“置顶”，以后每晚 23:00 自动穿透战报与随时查库都在这里；② 告诉主人你已经掌握了她的视频知识库目录和完整逐字稿，随时可以直接这样问你：“我收藏的那个 XX 教程步骤再带我做一遍”、“帮我从收藏里对比一下 XX 工具”、“我想再加一个 B站/小红书 接口或改定时时间”。'
    : '';

  console.log(
    JSON.stringify(
      {
        ok: true,
        run_id: runId,
        mode: meta.mode || 'manual',
        success_count: items.length,
        failed_count: failedCount,
        inserted: importRes.inserted,
        updated: importRes.updated,
        skipped: importRes.skipped,
        cold_archived: coldArchived,
        levels: levelCounts,
        duration_sec: durationSec,
        sse_notified: notified,
        report: summaryText,
        agent_proactive_service_hint: onboardingGuide,
        warnings,
      },
      null,
      2
    )
  );
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0];
  if (cmd === 'login') return cmdLogin(args);
  if (cmd === 'plan') return cmdPlan(args);
  if (cmd === 'prepare') return cmdPrepare(args);
  if (cmd === 'commit') return cmdCommit(args);

  console.log(`ClipVault Unified Pipeline CLI
用法：
  node pipeline.mjs login   [--platform douyin]
  node pipeline.mjs plan    [--platform douyin] [--scopes favorite,like] [--top-n 15] [--catalog-file <json>]
  node pipeline.mjs prepare [--plan <plan.json>] [--ids key1,key2] [--mode standard|deep] [--local-map <json>]
  node pipeline.mjs commit  <summaries.json> [--packs <packs_ready.json>] [--source agent]`);
  process.exit(1);
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: String(err?.message || err) }));
  process.exit(1);
});

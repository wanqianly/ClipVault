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
import { execFile, execFileSync } from 'node:child_process';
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
  mergeMusicMeta,
} from './parser.mjs';
import { getAdapter, runAdapter } from '../adapters/registry.mjs';
import { resolvePythonBin, resolveRuntimePaths } from './paths.mjs';
import { compressVideoForCache, computeStorageStatus, enforceStorageGuard } from './video-cache.mjs';
import {
  buildCompactStyleMemory,
  buildInlineMandatoryRules,
  buildPerItemChecklist,
  parseDurationSeconds,
  validateEditorialBatch,
} from './editorial-gate.mjs';
import {
  buildAgentQuestions,
  classifySyncScopes,
  evaluateCatalogHealth,
  filterIncrementalCreatorPosts,
  formatPlatformScopesSummary,
  getItemScopeKeys,
  getPlatformEffectiveScopes,
  pickReusablePreparedPack,
  resolveScheduledRunDate,
  shouldSkipColdArchive,
} from './sync-policy.mjs';
import { backfillMissingComments, extractVideoIdForBackfill, scanRepairQueue as scanRepairQueueEngine } from './repair-engine.mjs';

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
const BATCHES_DIR = path.join(WORK_DIR, 'batches');
const BATCH_MANIFEST_PATH = path.join(BATCHES_DIR, 'manifest.json');
const TMP_VIDEO_DIR = path.join(WORK_DIR, 'tmp_videos');
const PENETRATE_PY = path.join(APP_ROOT, 'tools', 'clipvault_penetrate.py');
const PORT = Number(process.env.CLIPVAULT_PORT || 4688);
const HOST = process.env.CLIPVAULT_HOST || '127.0.0.1';

const LEVEL_RANK = { L4: 4, L3: 3, L2: 2, L1: 1, L0: 0 };

function isInsideDir(targetAbs, baseDirAbs) {
  const rel = path.relative(path.resolve(baseDirAbs), path.resolve(targetAbs));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function formatSecToClock(seconds) {
  const secs = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  return h > 0
    ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
    : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function scanRepairQueue(store, opts = {}) {
  return scanRepairQueueEngine(store, MEDIA_DIR, opts);
}

function buildBatchFiles(readyPayload, packsPath, batchSizeInput = 3) {
  const batchSize = Math.max(1, Math.min(5, Number(batchSizeInput) || 3));
  const packs = Array.isArray(readyPayload.packs) ? readyPayload.packs : [];
  fs.mkdirSync(BATCHES_DIR, { recursive: true });
  // Clear old batch files so stale batches from previous runs never leak
  for (const name of fs.readdirSync(BATCHES_DIR)) {
    if (/^batch_\d+\.json$/.test(name) || name === 'manifest.json') {
      try { fs.unlinkSync(path.join(BATCHES_DIR, name)); } catch {}
    }
  }

  const totalBatches = Math.ceil(packs.length / batchSize);
  const compactStyle = buildCompactStyleMemory(readyPayload.user_style_memory);
  const manifestBatches = [];

  for (let i = 0; i < totalBatches; i++) {
    const batchIdx = i + 1;
    const slice = packs.slice(i * batchSize, (i + 1) * batchSize);
    const fileName = `batch_${String(batchIdx).padStart(2, '0')}.json`;
    const fileAbs = path.join(BATCHES_DIR, fileName);
    const requiredKeys = slice.map((p) => p.video_key);
    const batchDoc = {
      ok: true,
      batch_index: batchIdx,
      total_batches: totalBatches,
      item_count: slice.length,
      required_video_keys: requiredKeys,
      mandatory_rules_inline: buildInlineMandatoryRules(batchIdx, totalBatches),
      user_style_memory: compactStyle,
      per_item_requirements: slice.map(buildPerItemChecklist),
      commit_command: `node "${__filename}" commit "<本批summaries_${String(batchIdx).padStart(2, '0')}.json>" --batch ${batchIdx}`,
      packs: slice,
    };
    fs.writeFileSync(fileAbs, JSON.stringify(batchDoc, null, 2), 'utf8');
    manifestBatches.push({
      batch_index: batchIdx,
      file: fileAbs,
      video_keys: requiredKeys,
      status: 'pending',
      committed_at: null,
      committed_count: 0,
      playable_count: 0,
      levels: { L4: 0, L3: 0, L2: 0, L1: 0 },
    });
  }

  const manifest = {
    created_at: new Date().toISOString(),
    packs_path: packsPath,
    mode: readyPayload.run_meta?.mode || 'manual',
    batch_size: batchSize,
    total_items: packs.length,
    total_batches: totalBatches,
    finalized: packs.length === 0,
    batches: manifestBatches,
  };
  fs.writeFileSync(BATCH_MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf8');
  return manifest;
}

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
  cinema_sync_rule: '【2.0 放映室同步必备】无论哪种体裁，每条 key_points 开头务必标注真实 [MM:SS] 时间码（例如 "[00:32] 第二步..."，从 transcript 或 keyframes 中取，严禁编造），这样放映室进度条才能自动打出重点节点并实现“边放视频边高亮当前讲解”！',
  local_playback_rule: 'prepare 已默认对每条新视频做 H.264 视觉无损精压缓存（+faststart 秒拖）并执行存储空间上限守护；commit 会自动绑定 local_video_path，严禁手动清空该字段。',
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
    'comment_highlights (结合 top_comments 提炼评论区精华：作者置顶链接/工具名、网友实测纠错/失效提醒，无有效评论则空字符串，严禁编造)',
    'key_points (数组，每条开头务必带真实 [MM:SS] 时间码以驱动 2.0 放映室重点节点与边播边亮)',
    'steps (动手教程类必填完整有序数组，非教程可为空)',
    'resources (具体工具/仓库/链接名数组，务必同步采纳评论区置顶链接)',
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
    : Array.isArray(config.platforms) ? config.platforms : ['douyin'];
  const cliScopeOverride = args.scopes
    ? String(args.scopes).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
    : null;
  const effectivePlatformScopes = {};
  if (cliScopeOverride && cliScopeOverride.length > 0) {
    const perPlatArg = {};
    const flatScopes = [];
    for (const tok of cliScopeOverride) {
      if (tok.includes(':')) {
        const [pk, sv] = tok.split(':');
        const pName = String(pk || '').trim().toLowerCase();
        const rawSv = String(sv || '').trim().toLowerCase();
        if (pName && (rawSv === 'off' || rawSv === 'none' || rawSv === 'disabled' || rawSv === '')) {
          perPlatArg[pName] = [];
        } else {
          const sVals = rawSv.split('+').map((x) => x.trim().toLowerCase()).filter((x) => x === 'favorite' || x === 'like');
          if (pName && sVals.length > 0) perPlatArg[pName] = sVals;
        }
      } else if (tok === 'favorite' || tok === 'like') {
        flatScopes.push(tok);
      }
    }
    const baseFallback = flatScopes.length > 0 ? flatScopes : config.scopes;
    for (const p of platforms) {
      effectivePlatformScopes[p] = getPlatformEffectiveScopes(p, baseFallback, Object.keys(perPlatArg).length > 0 ? perPlatArg : null);
    }
  } else {
    for (const p of platforms) {
      effectivePlatformScopes[p] = getPlatformEffectiveScopes(p, config.scopes, config.platform_scopes);
    }
  }
  const unionScopes = ['favorite', 'like'].filter((s) => platforms.some((p) => (effectivePlatformScopes[p] || []).includes(s)));
  const scopes = unionScopes;
  const topN = Math.max(1, Math.min(100, Number(args['top-n'] || config.initial_top_n) || 15));
  const maxItems = Math.max(20, Math.min(2000, Number(args['max-items']) || 500));
  const maxScrolls = Math.max(10, Math.min(80, Number(args['max-scrolls']) || 35));

  const forceMode = args.mode || '';
  const scopeClass = classifySyncScopes({
    platforms,
    scopes,
    platformScopes: effectivePlatformScopes,
    initializedScopes: config.initialized_scopes || [],
    forceMode: forceMode || (!config.incremental_only_after_init ? 'initial_top15' : ''),
  });
  const coldStartScopeSet = new Set(scopeClass.coldStartScopeKeys);
  const mode = scopeClass.effectiveMode;

  const rawEntries = [];
  const platformErrors = [];
  const platformScopeCounts = {};
  const platformScopeStatus = {};
  const incompleteScopesAll = [];
  const truncatedScopesAll = [];
  const scopeWarnings = [];
  const skippedPausedPlatforms = [];

  if (args['catalog-file']) {
    const raw = JSON.parse(fs.readFileSync(path.resolve(String(args['catalog-file'])), 'utf8'));
    const list = Array.isArray(raw) ? raw : Array.isArray(raw.items) ? raw.items : [];
    const activePlatSet = new Set(platforms.filter((p) => (effectivePlatformScopes[p] || []).length > 0));
    rawEntries.push(...list.filter((it) => {
      const p = String(it?.platform || 'douyin').trim().toLowerCase();
      return activePlatSet.has(p);
    }));
  } else {
    for (const p of platforms) {
      const authFile = path.join(AUTH_DIR, `${p}_cookies.json`);
      const pScopes = effectivePlatformScopes[p] || [];
      if (pScopes.length === 0) {
        skippedPausedPlatforms.push(p);
        continue;
      }
      const res = await runAdapter(
        p,
        ['--action', 'catalog', '--auth-file', authFile, '--scopes', pScopes.join(','), '--max-items', String(maxItems), '--max-scrolls', String(maxScrolls)],
        300_000
      );
      if (res.scope_counts && typeof res.scope_counts === 'object') {
        platformScopeCounts[p] = res.scope_counts;
      }
      if (res.scope_status && typeof res.scope_status === 'object') {
        platformScopeStatus[p] = res.scope_status;
      }
      if (Array.isArray(res.scope_warnings) && res.scope_warnings.length > 0) {
        for (const w of res.scope_warnings) scopeWarnings.push(`[${p}] ${w}`);
      }
      const health = evaluateCatalogHealth({
        requestedScopes: pScopes,
        scopeCounts: res.scope_counts || {},
        scopeStatus: res.scope_status || {},
        scopeWarnings: res.scope_warnings || [],
        scopeHasMore: res.scope_has_more || {},
        historicalScopeCounts: store.getHistoricalScopeCounts(p),
      });
      for (const s of health.truncated_scopes) truncatedScopesAll.push(`${p}:${s}`);

      if (!res.ok || !health.ok) {
        const inc = Array.isArray(res.incomplete_scopes) && res.incomplete_scopes.length
          ? res.incomplete_scopes
          : health.incomplete_scopes;
        for (const s of inc) incompleteScopesAll.push(`${p}:${s}`);
        const reason = res.reason || res.error || health.reasons.join('；') || '目录拉取不完整';
        platformErrors.push({
          platform: p,
          status: !res.ok ? (res.status || 'error') : 'partial_catalog_failure',
          incomplete_scopes: inc,
          reason,
        });
        store.updatePlatformAccount(p, {
          connected: ['captcha_blocked', 'partial_catalog_failure', 'catalog_timeout'].includes(res.status || '') || !health.ok,
          last_sync_status: !res.ok ? (res.status || 'failed') : 'partial_catalog_failure',
          last_sync_message: reason,
        });
        if (args['allow-partial'] && Array.isArray(res.items)) {
          rawEntries.push(...res.items);
        }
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

  // Hard guard: never silently proceed with a missing scope (e.g. favorite timed out at 0 while like returned 65)
  if (incompleteScopesAll.length > 0 && !args['allow-partial']) {
    store.close();
    const errOut = {
      ok: false,
      mode,
      status: platformErrors[0]?.status || 'partial_catalog_failure',
      incomplete_scopes: incompleteScopesAll,
      scope_counts: platformScopeCounts,
      scope_status: platformScopeStatus,
      scope_warnings: scopeWarnings,
      errors: platformErrors,
      action_required:
        '部分列表抓取超时或返回异常（已自动显式窗重试仍未拿到），为防漏抓已主动拦截。请确认网络正常且抖音未弹滑块后重新运行 plan（如确认要忽略缺失继续，可加 --allow-partial）。',
    };
    console.log(JSON.stringify(errOut, null, 2));
    process.exit(1);
  }

  // Build nickname -> { sec_uid, avatar } index from newly scanned catalog items so followed creators can auto-fill in 0ms
  const scannedAuthorIndex = new Map();
  for (const r of rawEntries) {
    if (!r || typeof r !== 'object') continue;
    const nk = String(r.author || r.nickname || '').trim().toLowerCase();
    const su = String(r.author_sec_uid || '').trim();
    if (nk && su && !scannedAuthorIndex.has(nk)) {
      scannedAuthorIndex.set(nk, {
        sec_uid: su,
        avatar_url: String(r.author_avatar || '').trim(),
      });
    }
  }

  // 2. Also scan Followed Creators (重点关注博主专区：近 1 年内 15 个历史精品由 Agent 结合记忆判断 + 最近 48 小时全部新作，之后按时间窗全量增量)
  const creatorInitIds = [];
  const creatorSyncedIds = [];
  const creatorColdArchive = [];
  const incrementalCreatorColdArchive = [];
  const creatorSummary = [];
  const creatorSelectedKeys = new Set();
  const creatorsNeedingAgentAction = [];
  const creatorSelectionPools = [];
  const known = store.getKnownVideoKeys();

  if (!args['catalog-file'] && !args['skip-creators']) {
    const creators = store.listFollowedCreators();
    for (let c of creators) {
      const authFile = path.join(AUTH_DIR, `${c.platform}_cookies.json`);

      // 3-tier automatic creator resolution so users almost NEVER need to manually paste profile URLs!
      if (!c.sec_uid && !c.profile_url && c.nickname) {
        // Tier 1: match from freshly scanned catalog entries (0ms)
        const hit = scannedAuthorIndex.get(c.nickname.toLowerCase());
        if (hit && hit.sec_uid) {
          const updated = store.upsertFollowedCreator({
            platform: c.platform,
            nickname: c.nickname,
            sec_uid: hit.sec_uid,
            avatar_url: hit.avatar_url || c.avatar_url,
            initial_top_n: c.initial_top_n || 15,
            history_days: c.history_days || 365,
            recent_hours: c.recent_hours || 48,
          });
          if (updated) c = updated;
        }
      }

      if (!c.sec_uid && !c.profile_url && c.nickname) {
        // Tier 2 (known video URL detail lookup) -> Tier 3 (Douyin user search by nickname)
        const knownUrls = store.findKnownVideoUrlsByAuthor(c.nickname, c.platform, 3);
        const rArgs = ['--action', 'resolve-creator', '--auth-file', authFile, '--nickname', c.nickname];
        if (knownUrls.length > 0) rArgs.push('--video-url', knownUrls.join(','));
        const rRes = await runAdapter(c.platform, rArgs, 160_000);
        if (rRes.ok && rRes.resolved && rRes.creator?.sec_uid) {
          const updated = store.upsertFollowedCreator({
            platform: c.platform,
            sec_uid: rRes.creator.sec_uid,
            nickname: rRes.creator.nickname || c.nickname,
            avatar_url: rRes.creator.avatar_url || c.avatar_url,
            profile_url: rRes.creator.profile_url || '',
            signature: rRes.creator.signature || c.signature,
            follower_count: rRes.creator.follower_count || c.follower_count,
            initial_top_n: c.initial_top_n || 15,
            history_days: c.history_days || 365,
            recent_hours: c.recent_hours || 48,
          });
          if (updated) c = updated;
        } else if (rRes.ok && rRes.ambiguous && Array.isArray(rRes.candidates) && rRes.candidates.length > 0) {
          const top3 = rRes.candidates.slice(0, 3);
          const candDesc = top3
            .map((u, idx) => `${idx + 1}. ${u.nickname}（粉丝 ${u.follower_count || '未知'}${u.signature ? `｜${u.signature.slice(0, 28)}` : ''}）`)
            .join('；');
          creatorsNeedingAgentAction.push({
            id: c.id,
            nickname: c.nickname,
            platform: c.platform,
            reason: 'ambiguous_creator_match',
            candidates: top3,
            agent_obligation: `你已自动在抖音搜索「@${c.nickname}」，但搜到多个重名或相近账号，请直接把这几个候选列给主人确认哪一位（无需主人去复制链接）：${candDesc}。主人确认后用对应 profile_url 执行 node pipeline.mjs follow --nickname "${c.nickname}" --url "<候选主页>" 再重跑 plan！`,
          });
          creatorSummary.push({
            id: c.id,
            nickname: c.nickname,
            mode: 'ambiguous_candidates',
            candidates_count: top3.length,
            action_required: '已自动搜到多个重名候选，请向主人确认哪一位即可（免手动找链接）',
          });
          continue;
        }
      }

      if (!c.sec_uid && !c.profile_url) {
        creatorsNeedingAgentAction.push({
          id: c.id,
          nickname: c.nickname,
          platform: c.platform,
          reason: 'creator_not_found',
          agent_obligation: `系统已自动从本地历史视频和抖音站内搜人查找「@${c.nickname}」但未定位到唯一账号，请用一句大白话向主人核对一下博主昵称拼写或让主人顺手贴一下 TA 的任意一条作品/主页分享链接，拿到后立即执行 node pipeline.mjs follow --nickname "${c.nickname}" --url "<链接>" 再重跑 plan！`,
        });
        creatorSummary.push({
          id: c.id,
          nickname: c.nickname,
          mode: 'needs_profile_url',
          action_required: '自动寻人未找到唯一匹配，请核对昵称或补充主页链接',
        });
        continue;
      }

      const cArgs = ['--action', 'creator-catalog', '--auth-file', authFile, '--max-items', '150', '--max-scrolls', '16'];
      if (c.sec_uid) cArgs.push('--sec-uid', c.sec_uid);
      else if (c.profile_url) cArgs.push('--creator-url', c.profile_url);

      const cRes = await runAdapter(c.platform, cArgs, 180_000);
      if (!cRes.ok) {
        scopeWarnings.push(`[重点博主:${c.nickname}] ${cRes.reason || cRes.error || '主页扫描失败'}`);
        creatorsNeedingAgentAction.push({
          id: c.id,
          nickname: c.nickname,
          platform: c.platform,
          reason: cRes.status || 'creator_scan_failed',
          agent_obligation: `扫描「@${c.nickname}」主页遇到异常（${cRes.reason || cRes.error || '访问受限'}）。请用大白话告诉主人并确认是否需要重新扫码登录或核对主页链接，严禁暴露报错堆栈。`,
        });
        continue;
      }
      if (cRes.creator && (cRes.creator.sec_uid || cRes.creator.avatar_url || cRes.creator.nickname)) {
        store.upsertFollowedCreator({
          platform: c.platform,
          sec_uid: cRes.creator.sec_uid || c.sec_uid,
          nickname: cRes.creator.nickname || c.nickname,
          avatar_url: cRes.creator.avatar_url || c.avatar_url,
          profile_url: cRes.creator.profile_url || c.profile_url,
          signature: cRes.creator.signature || c.signature,
          follower_count: cRes.creator.follower_count || c.follower_count,
          initial_top_n: c.initial_top_n || 15,
          history_days: c.history_days || 365,
          recent_hours: c.recent_hours || 48,
        });
      }
      const posts = Array.isArray(cRes.items) ? cRes.items : [];
      const unseenPosts = [];
      for (const pItem of posts) {
        const plat = detectPlatform(pItem.platform || c.platform, pItem.url);
        const vid = String(pItem.video_id || pItem.aweme_id || '').trim();
        const url = pItem.url || (plat === 'douyin' && vid ? `https://www.douyin.com/video/${vid}` : '');
        const title = String(pItem.title || pItem.desc || '').trim();
        const author = String(pItem.author || c.nickname || '').trim();
        const vKey = computeVideoKey(plat, url, author, title, vid);
        if (known.penetrated.has(vKey)) continue;
        if (c.initial_completed && known.cold.has(vKey)) continue;

        const pubSec = typeof pItem.published_at === 'number'
          ? (pItem.published_at > 1e12 ? pItem.published_at / 1000 : pItem.published_at)
          : (Date.parse(normalizeDate(pItem.published_at, '')) / 1000 || 0);
        const enriched = {
          ...pItem,
          video_key: vKey,
          platform: plat,
          video_id: vid,
          url,
          title,
          author,
          author_sec_uid: pItem.author_sec_uid || c.sec_uid || '',
          author_avatar: pItem.author_avatar || c.avatar_url || '',
          source_list: '关注博主',
          creator_zone: true,
          _pub_ts_ms: pubSec ? pubSec * 1000 : 0,
        };
        enriched._score = scoreCandidateObjective(enriched);
        unseenPosts.push(enriched);
      }

      if (!c.initial_completed) {
        creatorInitIds.push(c.id);
        const recentHours = c.recent_hours || 48;
        const historyDays = c.history_days || 365;
        const topLimit = c.initial_top_n || 15;
        const nowMs = Date.now();
        const recentCutoffMs = nowMs - recentHours * 3600_000;
        const yearCutoffMs = nowMs - historyDays * 86400_000;

        // 1) All works published within recent 48h -> always include
        const recent48h = unseenPosts.filter((x) => x._pub_ts_ms >= recentCutoffMs);
        // 2) Historical works within the past 1 year (365 days) -> Agent curates top 15 best!
        const withinOneYearOlder = unseenPosts.filter(
          (x) => x._pub_ts_ms < recentCutoffMs && (!x._pub_ts_ms || x._pub_ts_ms >= yearCutoffMs)
        );
        const olderThanOneYear = unseenPosts.filter((x) => x._pub_ts_ms > 0 && x._pub_ts_ms < yearCutoffMs);

        withinOneYearOlder.sort((a, b) => (b._score - a._score) || (b.digg_count - a.digg_count));
        const pickedOlder = withinOneYearOlder.slice(0, topLimit);
        const agentCandidatePool = withinOneYearOlder.slice(0, Math.max(topLimit + 25, 40));
        const archivedOlder = [...withinOneYearOlder.slice(topLimit), ...olderThanOneYear];

        const poolAll = [...recent48h, ...agentCandidatePool];
        for (const pk of poolAll) {
          if (recent48h.includes(pk) || pickedOlder.includes(pk)) {
            creatorSelectedKeys.add(pk.video_key);
          }
          rawEntries.push(pk);
        }
        for (const ar of archivedOlder) {
          creatorColdArchive.push({
            video_key: ar.video_key,
            platform: ar.platform,
            video_id: ar.video_id,
            title: ar.title,
            author: ar.author,
            url: ar.url,
            source_list: '关注博主',
            digg_count: normalizeCount(ar.digg_count),
            comment_count: normalizeCount(ar.comment_count),
            value_score: ar._score || 0,
            published_at: normalizeDate(ar.published_at, ''),
          });
        }
        creatorSelectionPools.push({
          creator_id: c.id,
          nickname: c.nickname,
          rule: `最近 ${recentHours} 小时全部必选（${recent48h.length} 条） + 近 ${historyDays} 天（1 年内）精选 ${topLimit} 条历史精品`,
          agent_guidance: `请结合你对主人的记忆，从 candidates_within_1y 中自主挑出最值得主人看的 ${topLimit} 条历史精品（加上全部 recent_48h_keys）。若该博主内容主题跨度较大、拿不准主人偏好哪类，你有义务先用一句大白话问主人再穿透。`,
          recent_48h_keys: recent48h.map((x) => x.video_key),
          default_top15_keys: pickedOlder.map((x) => x.video_key),
          candidates_within_1y: agentCandidatePool.map((x) => ({
            video_key: x.video_key,
            title: x.title,
            published_at: normalizeDate(x.published_at, ''),
            duration: normalizeDuration(x.duration),
            digg_count: normalizeCount(x.digg_count),
            comment_count: normalizeCount(x.comment_count),
            objective_score: x._score,
          })),
        });
        creatorSummary.push({
          id: c.id,
          nickname: c.nickname,
          mode: 'initial_1y_top15_plus_48h',
          scanned: posts.length,
          within_1y_pool: withinOneYearOlder.length,
          skipped_over_1y: olderThanOneYear.length,
          picked_recent_48h: recent48h.length,
          default_top15: pickedOlder.length,
          cold_archived_pending: archivedOlder.length,
        });
      } else {
        creatorSyncedIds.push(c.id);
        const { freshPosts, staleOlderPosts } = filterIncrementalCreatorPosts({
          posts: unseenPosts,
          lastSyncAt: c.last_sync_at || '',
          recentHours: c.recent_hours || 48,
        });
        for (const pk of freshPosts) {
          creatorSelectedKeys.add(pk.video_key);
          rawEntries.push(pk);
        }
        for (const ar of staleOlderPosts) {
          const entry = {
            video_key: ar.video_key,
            platform: ar.platform,
            video_id: ar.video_id,
            title: ar.title,
            author: ar.author,
            url: ar.url,
            source_list: '关注博主',
            digg_count: normalizeCount(ar.digg_count),
            comment_count: normalizeCount(ar.comment_count),
            value_score: ar._score || 0,
            published_at: normalizeDate(ar.published_at, ''),
          };
          creatorColdArchive.push(entry);
          incrementalCreatorColdArchive.push(entry);
        }
        creatorSummary.push({
          id: c.id,
          nickname: c.nickname,
          mode: 'incremental',
          scanned: posts.length,
          picked_new: freshPosts.length,
          archived_old_spillover: staleOlderPosts.length,
        });
      }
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

  // Normalize & merge duplicates across favorite + like + followed creators (preserving original newest-first list_order)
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
      if (r.creator_zone) ex.creator_zone = true;
      if (!ex.author_sec_uid && r.author_sec_uid) ex.author_sec_uid = String(r.author_sec_uid);
      if (!ex.author_avatar && r.author_avatar) ex.author_avatar = String(r.author_avatar);
      if (!ex.stream_url && r.stream_url) ex.stream_url = r.stream_url;
      if (!ex.cover_url && r.cover_url) ex.cover_url = r.cover_url;
      if (!ex.article_text && r.article_text) ex.article_text = String(r.article_text);
      if ((!ex.image_urls || !ex.image_urls.length) && Array.isArray(r.image_urls) && r.image_urls.length) ex.image_urls = r.image_urls;
      if (r.media_kind && r.media_kind !== 'video') ex.media_kind = r.media_kind;
    } else {
      byKey.set(videoKey, {
        list_order: scanIdx++,
        video_key: videoKey,
        platform,
        video_id: vid,
        url,
        title,
        author,
        author_sec_uid: String(r.author_sec_uid || ''),
        author_avatar: String(r.author_avatar || ''),
        media_kind: String(r.media_kind || 'video'),
        article_text: String(r.article_text || ''),
        image_urls: Array.isArray(r.image_urls) ? r.image_urls : [],
        creator_zone: Boolean(r.creator_zone),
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

  const includeFailed = Boolean(args['include-failed']);
  const allScanned = [...byKey.values()];
  const newCandidates = [];
  let alreadyKnownCount = 0;
  let requeuedFailedCount = 0;
  let upgradedFromColdCount = 0;

  for (const item of allScanned) {
    if (known.penetrated.has(item.video_key)) {
      // Allow previously L1-failed items to re-enter backfill queue when --include-failed is set!
      if (includeFailed && known.l1Failed && known.l1Failed.has(item.video_key)) {
        item.base_score = scoreCandidateObjective(item);
        item._requeued_from_l1 = true;
        newCandidates.push(item);
        requeuedFailedCount += 1;
        continue;
      }
      alreadyKnownCount += 1;
      continue;
    }
    const coldCheck = shouldSkipColdArchive({
      mode: mode === 'mixed' ? 'incremental' : mode,
      item,
      coldSources: known.coldSources,
      userDeletedKeys: known.userDeleted,
      creatorSelectedKeys,
    });
    if (coldCheck.skip) {
      alreadyKnownCount += 1;
      continue;
    }
    if (coldCheck.upgradedFromCold) {
      item._upgraded_from_cold = coldCheck.previousSource;
      upgradedFromColdCount += 1;
    }
    item.base_score = scoreCandidateObjective(item);
    newCandidates.push(item);
  }

  // If no new candidates require prepare/commit, still safely archive old creator spillover,
  // mark BOTH synced and newly-initialized creators, initialize any empty cold-start scopes,
  // and record last_scheduled_run_date so an empty day never triggers a false "missed yesterday" alert!
  if (newCandidates.length === 0) {
    if (incrementalCreatorColdArchive.length > 0) {
      store.archiveColdItems(incrementalCreatorColdArchive);
    }
    for (const cid of creatorSyncedIds) {
      store.markCreatorSynced(cid, false);
    }
    for (const cid of creatorInitIds) {
      store.markCreatorSynced(cid, true);
    }
    if (platformErrors.length === 0 && !args['catalog-file']) {
      if (scopeClass.coldStartScopeKeys.length > 0) {
        const mergedInit = [...new Set([...(config.initialized_scopes || []), ...scopeClass.coldStartScopeKeys])].sort();
        store.saveConfig({ initialized_scopes: mergedInit, initial_completed: true });
      }
      store.setSetting('last_scheduled_run_date', getBeijingDateString());
      store.setSetting('last_scheduled_run_at', new Date().toISOString());
    }
  }

  // Partition candidates independently so:
  // 1) Followed creator picks (48h + curated 15) NEVER get clipped by the normal Top N cap
  // 2) Already-initialized incremental scopes pass ALL new items through
  // 3) Newly-enabled cold-start scopes (e.g. adding Bilibili or 'like') each get their OWN Top N cap
  const creatorPicks = [];
  const incrementalPicks = [];
  const coldByScope = new Map();
  const coldCountsByScope = {};

  for (const item of newCandidates) {
    if (creatorSelectedKeys.has(item.video_key)) {
      item._selection_bucket = 'creator';
      creatorPicks.push(item);
      continue;
    }
    if (item.source_list === '关注博主') {
      item._selection_bucket = 'creator_pool';
      continue;
    }
    const itemScopes = getItemScopeKeys(item);
    const matchingCold = itemScopes.filter((sk) => coldStartScopeSet.has(sk));
    const isColdOnly =
      mode === 'initial_top15' ||
      (matchingCold.length > 0 && matchingCold.length === itemScopes.length);
    if (isColdOnly) {
      item._selection_bucket = 'cold_start';
      item._cold_archive_eligible = true;
      const bucketKey = matchingCold[0] || itemScopes[0] || `${item.platform}:favorite`;
      if (!coldByScope.has(bucketKey)) coldByScope.set(bucketKey, []);
      coldByScope.get(bucketKey).push(item);
      coldCountsByScope[bucketKey] = (coldCountsByScope[bucketKey] || 0) + 1;
    } else {
      item._selection_bucket = 'incremental';
      incrementalPicks.push(item);
    }
  }

  const recommendedSet = new Set();
  for (const x of creatorPicks) recommendedSet.add(x.video_key);
  incrementalPicks.sort((a, b) => a.list_order - b.list_order);
  for (const x of incrementalPicks) recommendedSet.add(x.video_key);
  for (const [, list] of coldByScope.entries()) {
    list.sort((a, b) => (b.base_score - a.base_score) || (b.digg_count - a.digg_count));
    for (const x of list.slice(0, topN)) {
      recommendedSet.add(x.video_key);
    }
  }

  if (mode === 'initial_top15') {
    newCandidates.sort((a, b) => (b.base_score - a.base_score) || (b.digg_count - a.digg_count));
  } else {
    // 增量/混合模式保留“重点博主优先 + 最新收藏在前”的顺序
    newCandidates.sort((a, b) => (a.list_order - b.list_order));
  }

  const recommendedIds = newCandidates
    .filter((x) => recommendedSet.has(x.video_key))
    .map((x) => x.video_key);

  let inboxBacklogCount = 0;
  try {
    const bRow = store.db
      .prepare(`
        SELECT COUNT(*) AS cnt
        FROM videos v
        LEFT JOIN user_state u ON u.video_key = v.video_key
        WHERE v.is_demo = 0
          AND COALESCE(v.workspace_scope, 'vault') != 'benchmark'
          AND COALESCE(u.status, 'inbox') = 'inbox'
      `)
      .get();
    inboxBacklogCount = Number(bRow?.cnt || 0);
  } catch {}
  const storageSnapshot = computeStorageStatus({ appRoot: APP_ROOT, dataDir: DATA_DIR, mediaDir: MEDIA_DIR, store });

  const scopeConfirmed = Boolean(config.scope_confirmed || config.initial_completed);
  const agentQuestionsForUser = buildAgentQuestions({
    scopeConfirmed,
    platforms,
    scopes,
    platformScopes: effectivePlatformScopes,
    schedule: config.schedule || {},
    topN,
    coldStartScopeKeys: scopeClass.coldStartScopeKeys,
    coldStartCounts: coldCountsByScope,
    incrementalNewCount: incrementalPicks.length,
    creatorSelectionPools,
    creatorsNeedingAction: creatorsNeedingAgentAction,
    inboxBacklogCount,
    storageStatus: storageSnapshot,
  });
  const requiresUserConfirmation = agentQuestionsForUser.length > 0;
  const scopeConfirmPrefix = requiresUserConfirmation
    ? `【请先用大白话问主人（共 ${agentQuestionsForUser.length} 个确认项，合并发一次即可）】${agentQuestionsForUser.map((q, idx) => `${idx + 1}) ${q.question}`).join(' ')} `
    : '';
  const repairSummary = scanRepairQueue(store);
  const compoundOverview = store.getCompoundStudioOverview();
  const compoundPendingSummary = {
    creators_count: compoundOverview.stats.creators_count,
    videos_count: compoundOverview.stats.videos_count,
    deconstructed_count: compoundOverview.stats.deconstructed_count,
    queued_now_count: compoundOverview.stats.queued_now_count,
    queued_next_count: compoundOverview.stats.queued_next_count,
    pending_tasks: compoundOverview.tasks
      .filter((t) => t.status === 'pending' || t.status === 'running')
      .slice(0, 20)
      .map((t) => ({ id: t.id, target_type: t.target_type, target_id: t.target_id, platform: t.platform, title: t.title, author: t.author, mode: t.mode, status: t.status })),
    isolation_rule: '【严禁混库】复利视频工作站的对标博主与对标视频必须保持 workspace_scope="benchmark"，只能通过 clipvault_compound_commit 或 node pipeline.mjs compound-commit 写入，绝不写入普通知识库与重点博主专区！',
  };
  const plan = {
    ok: true,
    generated_at: new Date().toISOString(),
    mode,
    platforms,
    scopes,
    platform_scopes: effectivePlatformScopes,
    paused_platforms: skippedPausedPlatforms,
    scope_confirmed: scopeConfirmed,
    cold_start_scopes: scopeClass.coldStartScopeKeys,
    incremental_scopes: scopeClass.incrementalScopeKeys,
    cold_start_counts: coldCountsByScope,
    inbox_backlog_count: inboxBacklogCount,
    large_batch_ask_threshold: Number(config.schedule?.large_batch_ask_threshold ?? 25),
    requires_user_confirmation: requiresUserConfirmation,
    agent_questions_for_user: agentQuestionsForUser,
    initial_top_n: topN,
    scanned_count: allScanned.length,
    scope_counts: platformScopeCounts,
    scope_status: platformScopeStatus,
    truncated_scopes: truncatedScopesAll,
    scope_warnings: scopeWarnings,
    creator_summary: creatorSummary,
    creators_needing_agent_action: creatorsNeedingAgentAction,
    creator_selection_pools: creatorSelectionPools,
    creator_init_ids: creatorInitIds,
    creator_synced_ids: creatorSyncedIds,
    creator_cold_archive: creatorColdArchive,
    already_known_count: alreadyKnownCount,
    requeued_failed_count: requeuedFailedCount,
    upgraded_from_cold_count: upgradedFromColdCount,
    repair_queue_summary: repairSummary.counts,
    compound_benchmark_summary: compoundPendingSummary,
    new_candidates_count: newCandidates.length,
    cold_archive_total: store.getColdArchiveCount(),
    recommended_top_n: recommendedIds,
    platform_errors: platformErrors,
    selection_guidance:
      scopeConfirmPrefix +
      (mode === 'initial_top15'
        ? `当前为首次冷启动，共发现 ${newCandidates.length} 条未穿透视频。若你（Agent）拥有关于主人的长期记忆与兴趣偏好，请优先结合主人记忆从 candidates 中自选最有价值的 ${topN} 条 video_key 传给 prepare --ids；若无记忆，直接运行 prepare 即可使用客观综合分 Top ${topN}。其余历史条目将在 commit 时自动归入冷库，后续将全量穿透所有新增视频。`
        : `当前为全量增量模式（不设上限），已按各平台独立配置（${formatPlatformScopesSummary(platforms, scopes, effectivePlatformScopes)}）增量穿透；重点关注博主首次穿透按「近 1 年内 15 个历史精品（由你结合主人记忆从 creator_selection_pools 自主判断，拿不准时用大白话问主人）+ 最近 48 小时全部新作」执行。如 repair_queue_summary 显示有下载失败/时长错配/弱关键帧视频，请顺手跑 node pipeline.mjs repair 自动补录！`),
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
        configured_scopes: scopes,
        platform_scopes: effectivePlatformScopes,
        paused_platforms: plan.paused_platforms,
        scope_confirmed: scopeConfirmed,
        cold_start_scopes: plan.cold_start_scopes,
        incremental_scopes: plan.incremental_scopes,
        inbox_backlog_count: plan.inbox_backlog_count,
        requires_user_confirmation: plan.requires_user_confirmation,
        agent_questions_for_user: plan.agent_questions_for_user,
        scanned_count: plan.scanned_count,
        scope_counts: plan.scope_counts,
        scope_status: plan.scope_status,
        truncated_scopes: plan.truncated_scopes,
        scope_warnings: plan.scope_warnings,
        creator_summary: creatorSummary,
        creators_needing_agent_action: creatorsNeedingAgentAction,
        creator_selection_pools_count: creatorSelectionPools.length,
        already_known_count: plan.already_known_count,
        requeued_failed_count: requeuedFailedCount,
        upgraded_from_cold_count: upgradedFromColdCount,
        repair_queue_summary: repairSummary.counts,
        compound_benchmark_summary: compoundPendingSummary,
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
  const planColdScopeSet = new Set(Array.isArray(plan.cold_start_scopes) ? plan.cold_start_scopes : []);
  // Only cold-archive unselected items that truly came from a cold-start scope or followed-creator selection pool.
  // Never accidentally cold-archive fresh incremental favorites just because the Agent selected a subset with --ids!
  const coldCandidates = candidates.filter((c) => {
    if (targets.includes(c)) return false;
    if (c._cold_archive_eligible || c.source_list === '关注博主' || plan.mode === 'initial_top15') return true;
    const itemScopes = getItemScopeKeys(c);
    return itemScopes.some((sk) => planColdScopeSet.has(sk));
  });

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
  const storageCfg = config.storage || {};
  const cacheVideoEnabled =
    (storageCfg.video_cache_enabled !== false && storageCfg.video_codec_preset !== 'off') ||
    Boolean(config.penetration.keep_raw_video);
  const videoCodecPreset =
    storageCfg.video_codec_preset && storageCfg.video_codec_preset !== 'off'
      ? storageCfg.video_codec_preset
      : 'h264_balanced';
  const deleteSource = true; // always clean raw tmp_videos copy after visually-lossless compression
  const skipWhisper = Boolean(args['skip-whisper']);

  const outPath = path.resolve(String(args.out || path.join(WORK_DIR, 'packs_ready.json')));
  const resumeEnabled = !localMap && !args['no-resume'];
  const packs = [];
  const levelCounts = { L4: 0, L3: 0, L2: 0, L1: 0 };
  let downloadFailed = 0;
  let videoTargetCount = 0;
  let cachedVideoCount = 0;
  let resumedCount = 0;

  const coldCandidatesPayload = coldCandidates.map((c) => ({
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
  }));

  const buildReadyPayload = (storageStatus, inProgress) => ({
    ok: true,
    in_progress: inProgress,
    completed_count: packs.length,
    total_count: targets.length,
    prepared_at: new Date().toISOString(),
    run_meta: {
      mode: plan.mode,
      platforms: plan.platforms || ['douyin'],
      scopes: plan.scopes || ['favorite'],
      platform_scopes: plan.platform_scopes || {},
      cold_start_scopes: Array.isArray(plan.cold_start_scopes) ? plan.cold_start_scopes : [],
      scanned_count: plan.scanned_count || candidates.length,
      already_known_count: plan.already_known_count || 0,
      target_count: targets.length,
      resumed_count: resumedCount,
      download_failed_count: downloadFailed,
      level_counts: { ...levelCounts },
      started_at: startedAt,
      prepare_duration_sec: Math.max(1, Math.round((Date.now() - t0) / 1000)),
      creator_init_ids: Array.isArray(plan.creator_init_ids) ? plan.creator_init_ids : [],
      creator_synced_ids: Array.isArray(plan.creator_synced_ids) ? plan.creator_synced_ids : [],
      creator_cold_archive: Array.isArray(plan.creator_cold_archive) ? plan.creator_cold_archive : [],
      cold_archive_candidates: coldCandidatesPayload,
    },
    storage_status: storageStatus,
    editorial_contract: EDITORIAL_CONTRACT,
    user_style_memory: styleMemory,
    packs,
  });

  const persistSingleAndCheckpoint = (packObj, packJsonPath) => {
    const stamped = {
      _pack_schema: 2,
      _prepared_at: packObj._prepared_at || new Date().toISOString(),
      ...packObj,
    };
    packs.push(stamped);
    try {
      fs.writeFileSync(packJsonPath, JSON.stringify(stamped, null, 2), 'utf8');
    } catch {}
    try {
      fs.writeFileSync(outPath, JSON.stringify(buildReadyPayload(null, true), null, 2), 'utf8');
    } catch {}
  };

  for (let i = 0; i < targets.length; i++) {
    const item = targets[i];
    const safeName = item.video_key.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
    const tmpMp4 = path.join(TMP_VIDEO_DIR, `${safeName}.mp4`);
    const tmpSlidesDir = path.join(TMP_VIDEO_DIR, `${safeName}_slides`);
    const tmpMetaPath = path.join(TMP_VIDEO_DIR, `${safeName}_meta.json`);
    const tmpArticlePath = path.join(TMP_VIDEO_DIR, `${safeName}_article.txt`);
    const packJsonPath = path.join(WORK_DIR, `pack_${safeName}.json`);

    // Resume checkpoint: reuse intact pack generated within 24h so long batches interrupted by timeouts seamlessly continue!
    if (resumeEnabled && fs.existsSync(packJsonPath)) {
      try {
        const cachedRaw = JSON.parse(fs.readFileSync(packJsonPath, 'utf8'));
        const reusable = pickReusablePreparedPack({ existingPack: cachedRaw, item, mediaDir: MEDIA_DIR });
        if (reusable) {
          const lvl = ['L4', 'L3', 'L2', 'L1'].includes(reusable.penetration_level) ? reusable.penetration_level : 'L4';
          levelCounts[lvl] += 1;
          if ((reusable.media_kind || 'video') === 'video') {
            videoTargetCount += 1;
            if (reusable.local_video_path) cachedVideoCount += 1;
          }
          resumedCount += 1;
          persistSingleAndCheckpoint(
            {
              ...reusable,
              source_list: item.source_list || reusable.source_list,
              creator_zone: Boolean(item.creator_zone || reusable.creator_zone),
              value_score: item.base_score || reusable.value_score || 0,
              resumed_from_checkpoint: true,
            },
            packJsonPath
          );
          continue;
        }
      } catch {}
    }

    await reportProgress({
      active: true,
      current: i + 1,
      total: targets.length,
      stage: '正在拉取音画/图文/评论区并提取关键帧与逐字稿',
      current_title: cleanEditorialTitle(item.title).slice(0, 40),
    });

    let mediaReady = false;
    let mediaKind = item.media_kind || 'video';
    let failReason = '';
    let dlMeta = { comments: [], article_text: item.article_text || '', image_paths: [], author_sec_uid: item.author_sec_uid || '', author_avatar: item.author_avatar || '', music_meta: item.music_meta || null };

    if (localMap) {
      const mapped = localMap[item.video_key] || (item.video_id ? localMap[item.video_id] : '');
      if (mapped && fs.existsSync(mapped)) {
        fs.copyFileSync(mapped, tmpMp4);
        mediaReady = true;
      } else {
        failReason = '未提供本地视频文件（模拟私密/失效降级为 L1）';
      }
    } else {
      if (i > 0) {
        await sleep(2500 + Math.floor(Math.random() * 2200));
      }
      const authFile = path.join(AUTH_DIR, `${item.platform}_cookies.json`);
      const expectedSec = parseDurationSeconds(item.duration_raw ?? item.duration);
      const dlArgs = [
        '--action', 'download',
        '--auth-file', authFile,
        '--video-id', item.video_id || '',
        '--url', item.url || '',
        '--out', tmpMp4,
        '--slides-dir', tmpSlidesDir,
        '--out-meta', tmpMetaPath,
      ];
      if (expectedSec > 0) dlArgs.push('--expected-duration', String(expectedSec));
      if (args['no-comments']) dlArgs.push('--no-comments');
      if (item.stream_url) dlArgs.push('--stream-url', item.stream_url);
      const dlRes = await runAdapter(item.platform, dlArgs, 155_000);
      if (fs.existsSync(tmpMetaPath)) {
        try {
          const parsedMeta = JSON.parse(fs.readFileSync(tmpMetaPath, 'utf8'));
          dlMeta = {
            comments: Array.isArray(parsedMeta.comments)
              ? parsedMeta.comments
              : Array.isArray(parsedMeta.top_comments)
                ? parsedMeta.top_comments
                : [],
            article_text: parsedMeta.article_text || parsedMeta.desc || item.article_text || '',
            image_paths: Array.isArray(parsedMeta.image_paths)
              ? parsedMeta.image_paths
              : Array.isArray(parsedMeta.image_slides)
                ? parsedMeta.image_slides
                : [],
            subtitle_transcript: String(parsedMeta.subtitle_transcript || ''),
            chapters: Array.isArray(parsedMeta.chapters) ? parsedMeta.chapters : [],
            author_sec_uid: parsedMeta.author_sec_uid || item.author_sec_uid || '',
            author_avatar: parsedMeta.author_avatar || item.author_avatar || '',
            music_meta: mergeMusicMeta(item.music_meta, parsedMeta.music_meta),
          };
          if (parsedMeta.media_kind) mediaKind = parsedMeta.media_kind;
        } catch {}
      }
      if (!dlMeta.subtitle_transcript && dlRes.subtitle_transcript) {
        dlMeta.subtitle_transcript = String(dlRes.subtitle_transcript);
      }
      if (dlRes.music_meta) {
        dlMeta.music_meta = mergeMusicMeta(dlMeta.music_meta, dlRes.music_meta);
      }
      if ((!dlMeta.comments || !dlMeta.comments.length) && Array.isArray(dlRes.top_comments) && dlRes.top_comments.length) {
        dlMeta.comments = dlRes.top_comments;
      }
      if ((!dlMeta.chapters || !dlMeta.chapters.length) && Array.isArray(dlRes.chapters) && dlRes.chapters.length) {
        dlMeta.chapters = dlRes.chapters;
      }
      if (!dlMeta.subtitle_transcript && Array.isArray(dlMeta.chapters) && dlMeta.chapters.length >= 2) {
        dlMeta.article_text = `${dlMeta.article_text ? `${dlMeta.article_text}\n\n` : ''}原片官方章节：\n${dlMeta.chapters.join('\n')}`;
      }
      if (dlRes.ok) {
        if (dlRes.media_kind) mediaKind = dlRes.media_kind;
        if (mediaKind === 'article' && (dlMeta.article_text || dlMeta.image_paths.length > 0)) {
          mediaReady = true;
        } else if (mediaKind === 'image_note' && dlMeta.image_paths.length > 0) {
          mediaReady = true;
        } else if (fs.existsSync(tmpMp4)) {
          mediaReady = true;
        } else {
          failReason = dlRes.reason || '未获取到有效媒体文件';
        }
      } else {
        failReason = dlRes.reason || dlRes.error || '视频流不可用（已删/私密/限流）';
      }
    }

    const cleanupTemps = () => {
      try { if (fs.existsSync(tmpMetaPath)) fs.unlinkSync(tmpMetaPath); } catch {}
      try { if (fs.existsSync(tmpArticlePath)) fs.unlinkSync(tmpArticlePath); } catch {}
      try { if (fs.existsSync(tmpSlidesDir)) fs.rmSync(tmpSlidesDir, { recursive: true, force: true }); } catch {}
    };

    if (!mediaReady) {
      cleanupTemps();
      downloadFailed += 1;
      levelCounts.L1 += 1;
      persistSingleAndCheckpoint(
        {
          video_key: item.video_key,
          platform: item.platform,
          video_id: item.video_id,
          url: item.url,
          original_title: item.title,
          clean_title_hint: cleanEditorialTitle(item.title),
          author: item.author,
          author_sec_uid: dlMeta.author_sec_uid || item.author_sec_uid || '',
          author_avatar: dlMeta.author_avatar || item.author_avatar || '',
          creator_zone: Boolean(item.creator_zone),
          media_kind: mediaKind,
          published_at: item.published_at,
          collected_at: getBeijingDateString(),
          duration: item.duration,
          cover_url: item.cover_url,
          source_list: item.source_list,
          digg_count: item.digg_count,
          comment_count: item.comment_count,
          top_comments: dlMeta.comments || [],
          value_score: item.base_score || 0,
          penetration_level: 'L1',
          penetration_note: `轻量元数据降级：${failReason}`,
          is_talking_head: false,
          keyframes: [],
          contact_sheet_path: '',
          contact_sheet_abs: '',
          transcript: '',
          music_meta: dlMeta.music_meta || null,
          deleted_source: false,
        },
        packJsonPath
      );
      continue;
    }

    const pyArgs = [
      '--video-key', item.video_key,
      '--media-root', MEDIA_DIR,
      '--pack-out', packJsonPath,
      '--max-frames', String(maxFrames),
      '--whisper-model', whisperModel,
      '--mode', penMode,
      '--media-kind', ['video', 'image_note', 'article'].includes(mediaKind) ? mediaKind : 'video',
    ];
    if (fs.existsSync(tmpMp4)) pyArgs.push('--video', tmpMp4);
    if (fs.existsSync(tmpSlidesDir) && dlMeta.image_paths.length > 0) pyArgs.push('--slides-dir', tmpSlidesDir);
    if (dlMeta.article_text) {
      fs.writeFileSync(tmpArticlePath, dlMeta.article_text, 'utf8');
      pyArgs.push('--article-text-file', tmpArticlePath);
    }
    if (!buildSheet) pyArgs.push('--no-contact-sheet');
    if (!cacheVideoEnabled && deleteSource) pyArgs.push('--delete-source');
    const hasOfficialSubtitle = Boolean(dlMeta.subtitle_transcript && dlMeta.subtitle_transcript.length >= 25);
    if (skipWhisper || hasOfficialSubtitle) pyArgs.push('--skip-whisper');
    const shouldExtractMusic = config.penetration?.extract_music !== false && mediaKind === 'video' && fs.existsSync(tmpMp4);
    if (shouldExtractMusic) pyArgs.push('--with-music');

    const perVideoTimeoutMs = Math.max(60, Number(args.timeout) || 900) * 1000;
    const pen = await runPythonPenetrate(pyArgs, perVideoTimeoutMs);
    if (hasOfficialSubtitle && pen && pen.ok && (!pen.transcript || pen.transcript.length < 25)) {
      pen.transcript = dlMeta.subtitle_transcript;
      if (pen.penetration_level === 'L2' || pen.penetration_level === 'L1') {
        pen.penetration_level = Array.isArray(pen.keyframes) && pen.keyframes.length >= 2 ? 'L4' : 'L3';
      }
      pen.penetration_note = `${pen.penetration_note ? `${pen.penetration_note} · ` : ''}已直拉官方精确字幕（免 Whisper）`;
    }
    let cachedVideoRel = pen.local_video_path || '';
    let videoCompression = null;
    const finalKind = pen.media_kind || mediaKind;
    if (finalKind === 'video') videoTargetCount += 1;
    if (cacheVideoEnabled && fs.existsSync(tmpMp4) && finalKind === 'video') {
      const destMp4 = path.join(MEDIA_DIR, safeName, 'video.mp4');
      const comp = await compressVideoForCache(tmpMp4, destMp4, videoCodecPreset);
      if (comp.ok) {
        cachedVideoRel = `/api/media/${safeName}/video.mp4`;
        videoCompression = comp;
        cachedVideoCount += 1;
      } else {
        // Safety fallback: preserve original MP4 so newly penetrated videos ALWAYS stay playable
        try {
          if (fs.statSync(tmpMp4).size > 10_000) {
            fs.mkdirSync(path.dirname(destMp4), { recursive: true });
            fs.copyFileSync(tmpMp4, destMp4);
            cachedVideoRel = `/api/media/${safeName}/video.mp4`;
            cachedVideoCount += 1;
          }
        } catch {}
      }
    }
    try { if (deleteSource && fs.existsSync(tmpMp4)) fs.unlinkSync(tmpMp4); } catch {}
    cleanupTemps();
    if (!pen.ok) {
      try { if (deleteSource && fs.existsSync(tmpMp4)) fs.unlinkSync(tmpMp4); } catch {}
      downloadFailed += 1;
      levelCounts.L1 += 1;
      persistSingleAndCheckpoint(
        {
          video_key: item.video_key,
          platform: item.platform,
          video_id: item.video_id,
          url: item.url,
          original_title: item.title,
          clean_title_hint: cleanEditorialTitle(item.title),
          author: item.author,
          author_sec_uid: dlMeta.author_sec_uid || item.author_sec_uid || '',
          author_avatar: dlMeta.author_avatar || item.author_avatar || '',
          creator_zone: Boolean(item.creator_zone),
          media_kind: mediaKind,
          published_at: item.published_at,
          collected_at: getBeijingDateString(),
          duration: item.duration,
          cover_url: item.cover_url,
          local_video_path: cachedVideoRel,
          source_list: item.source_list,
          digg_count: item.digg_count,
          comment_count: item.comment_count,
          top_comments: dlMeta.comments || [],
          value_score: item.base_score || 0,
          penetration_level: 'L1',
          penetration_note: `音画解析异常降级：${pen.error || '未知错误'}`,
          is_talking_head: false,
          keyframes: [],
          contact_sheet_path: '',
          contact_sheet_abs: '',
          transcript: '',
          deleted_source: deleteSource,
        },
        packJsonPath
      );
      continue;
    }

    const lvl = ['L4', 'L3', 'L2', 'L1'].includes(pen.penetration_level) ? pen.penetration_level : 'L1';
    levelCounts[lvl] += 1;
    persistSingleAndCheckpoint(
      {
        video_key: item.video_key,
        platform: item.platform,
        video_id: item.video_id,
        url: item.url,
        original_title: item.title,
        clean_title_hint: cleanEditorialTitle(item.title),
        author: item.author,
        author_sec_uid: dlMeta.author_sec_uid || item.author_sec_uid || '',
        author_avatar: dlMeta.author_avatar || item.author_avatar || '',
        creator_zone: Boolean(item.creator_zone),
        media_kind: finalKind,
        published_at: item.published_at,
        collected_at: getBeijingDateString(),
        duration: pen.duration || item.duration,
        cover_url: item.cover_url,
        source_list: item.source_list,
        digg_count: item.digg_count,
        comment_count: item.comment_count,
        top_comments: dlMeta.comments || [],
        value_score: item.base_score || 0,
        penetration_level: lvl,
        penetration_note: pen.penetration_note || '',
        is_talking_head: Boolean(pen.is_talking_head),
        keyframes: pen.keyframes || [],
        best_cover_index: Number(pen.best_cover_index || 1),
        contact_sheet_path: pen.contact_sheet_path || '',
        contact_sheet_abs: pen.contact_sheet_abs || '',
        local_video_path: cachedVideoRel,
        video_compression: videoCompression,
        transcript: pen.transcript || '',
        music_meta: mergeMusicMeta(dlMeta.music_meta, pen.music_meta),
        deleted_source: Boolean(pen.deleted_source),
        elapsed_sec: pen.elapsed_sec || 0,
      },
      packJsonPath
    );
  }

  const guardStore = createDatabase(DB_PATH, CONFIG_PATH);
  const guardRes = enforceStorageGuard({
    appRoot: APP_ROOT,
    dataDir: DATA_DIR,
    mediaDir: MEDIA_DIR,
    store: guardStore,
    protectVideoKeys: targets.map((t) => t.video_key),
  });
  guardStore.close();

  const readyPayload = buildReadyPayload(guardRes.storage, false);

  await reportProgress({
    active: targets.length > 0,
    current: targets.length,
    total: targets.length,
    stage: '音画素材已就绪，等待 AI 提炼卡片入库',
    current_title: '',
  });

  fs.writeFileSync(outPath, JSON.stringify(readyPayload, null, 2), 'utf8');

  // Auto-chunk into small forced-injection batches (default 3 videos/batch) so Agents never suffer context dilution or laziness
  const batchSize = Math.max(1, Math.min(5, Number(args['batch-size']) || 3));
  const manifest = buildBatchFiles(readyPayload, outPath, batchSize);

  console.log(
    JSON.stringify(
      {
        ok: true,
        packs_path: outPath,
        batch_manifest_path: BATCH_MANIFEST_PATH,
        batch_size: manifest.batch_size,
        batch_count: manifest.total_batches,
        target_count: targets.length,
        resumed_count: resumedCount,
        video_target_count: videoTargetCount,
        cached_video_count: cachedVideoCount,
        video_cache_enabled: cacheVideoEnabled,
        level_counts: levelCounts,
        download_failed_count: downloadFailed,
        cold_archive_pending: coldCandidates.length,
        storage_total_label: guardRes.storage.total_label,
        storage_max_limit_gb: guardRes.storage.max_limit_gb,
        storage_pruned_count: guardRes.pruned_count,
        next_step:
          manifest.total_batches > 0
            ? `已自动切分为 ${manifest.total_batches} 批（每批最多 ${manifest.batch_size} 条，每批自带内联红线契约与风格记忆，commit 端启用服务端硬门禁质检）。请立即运行 node "${__filename}" next-batch（或 MCP 工具 clipvault_next_batch）领取第 1 批，逐批精炼并执行 commit --batch <批号> 直到全部完成！`
            : '本次无可穿透目标视频，无需继续提炼。',
      },
      null,
      2
    )
  );
}

async function cmdNextBatch(args) {
  let manifest = null;
  if (fs.existsSync(BATCH_MANIFEST_PATH)) {
    try {
      manifest = JSON.parse(fs.readFileSync(BATCH_MANIFEST_PATH, 'utf8'));
    } catch {}
  }

  // Backward compatibility: if packs_ready.json exists without a batch manifest, auto-build batches now
  const packsPath = path.resolve(String(args.packs || path.join(WORK_DIR, 'packs_ready.json')));
  if (!manifest && fs.existsSync(packsPath)) {
    const ready = JSON.parse(fs.readFileSync(packsPath, 'utf8'));
    manifest = buildBatchFiles(ready, packsPath, Number(args['batch-size']) || 3);
  }

  if (!manifest || !Array.isArray(manifest.batches) || manifest.batches.length === 0) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          all_done: true,
          total_batches: 0,
          message: '当前没有待处理的穿透批次，请先运行 plan 与 prepare。',
        },
        null,
        2
      )
    );
    return;
  }

  const completedCount = manifest.batches.filter((b) => b.status === 'completed').length;
  const pendingBatches = manifest.batches.filter((b) => b.status !== 'completed');

  let targetEntry = null;
  if (args.batch !== undefined) {
    const reqIdx = Number(args.batch);
    targetEntry = manifest.batches.find((b) => b.batch_index === reqIdx) || null;
    if (!targetEntry) {
      console.log(JSON.stringify({ ok: false, error: `批次 ${reqIdx} 不存在（总计 ${manifest.total_batches} 批）` }, null, 2));
      process.exit(1);
    }
  } else {
    targetEntry = pendingBatches[0] || null;
  }

  if (!targetEntry) {
    console.log(
      JSON.stringify(
        {
          ok: true,
          all_done: true,
          total_batches: manifest.total_batches,
          completed_batches: completedCount,
          total_items: manifest.total_items,
          message: '所有批次均已通过服务端硬质检并入库完成！',
        },
        null,
        2
      )
    );
    return;
  }

  if (!fs.existsSync(targetEntry.file)) {
    console.log(JSON.stringify({ ok: false, error: `批次文件丢失: ${targetEntry.file}，请重新运行 prepare` }, null, 2));
    process.exit(1);
  }

  const batchDoc = JSON.parse(fs.readFileSync(targetEntry.file, 'utf8'));
  await reportProgress({
    active: true,
    current: completedCount,
    total: manifest.total_batches,
    stage: `AI 正在精炼第 ${targetEntry.batch_index}/${manifest.total_batches} 批（硬质检护航）`,
    current_title: (batchDoc.packs || []).map((p) => p.clean_title_hint || p.original_title || '').join(' / ').slice(0, 50),
  });

  console.log(
    JSON.stringify(
      {
        ...batchDoc,
        all_done: false,
        batch_file: targetEntry.file,
        batch_status: targetEntry.status,
        progress: {
          completed_batches: completedCount,
          pending_batches: pendingBatches.length,
          total_batches: manifest.total_batches,
        },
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

  const isSingleIncremental = Boolean(args.single);
  const batchNum = args.batch !== undefined ? Number(args.batch) : 0;
  let manifest = null;
  let batchEntry = null;
  if (batchNum > 0) {
    if (!fs.existsSync(BATCH_MANIFEST_PATH)) {
      console.log(JSON.stringify({ ok: false, error: '未找到批次清单 work/batches/manifest.json，请先运行 prepare' }, null, 2));
      process.exit(1);
    }
    manifest = JSON.parse(fs.readFileSync(BATCH_MANIFEST_PATH, 'utf8'));
    batchEntry = (manifest.batches || []).find((b) => b.batch_index === batchNum) || null;
    if (!batchEntry) {
      console.log(JSON.stringify({ ok: false, error: `无效批号 --batch ${batchNum}（总计 ${manifest.total_batches} 批）` }, null, 2));
      process.exit(1);
    }
  }

  // Server-side hard quality gate (rejects lazy/incomplete/boilerplate/missing-timecode summaries before writing DB!)
  if (!args.force) {
    let expectedKeys = [];
    if (batchEntry && Array.isArray(batchEntry.video_keys)) {
      expectedKeys = batchEntry.video_keys;
    } else if (!isSingleIncremental && Array.isArray(ready.packs) && ready.packs.length > 0) {
      expectedKeys = ready.packs.map((p) => p.video_key);
    }
    const violations = validateEditorialBatch(summaryList, packMap, expectedKeys);
    if (violations.length > 0) {
      console.log(
        JSON.stringify(
          {
            ok: false,
            rejected: true,
            retry_required: true,
            batch: batchNum || null,
            violation_count: violations.length,
            violations,
            how_to_proceed:
              '服务端硬质检门禁未通过，本批数据未入库！请逐条修正上述 violations 列出的缺陷（补全漏条、去 # 清理标题、重写无套话 tldr、补全真实 [MM:SS] 时间码、提炼评论区热评或实操步骤）后，重新执行本批 commit 命令。',
          },
          null,
          2
        )
      );
      process.exit(2);
    }
  }

  const mergedRaw = [];
  const levelCounts = { L4: 0, L3: 0, L2: 0, L1: 0 };
  let playableVideoCount = 0;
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

    const resolvedKey = pack?.video_key || s.video_key || '';
    // Double-insurance local playable video resolver: auto-attach cached disk MP4 even if Agent omitted local_video_path
    let resolvedLocalVideo = pack?.local_video_path || s.local_video_path || '';
    if (!resolvedLocalVideo && resolvedKey) {
      const safeFolder = resolvedKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
      const diskMp4 = path.join(MEDIA_DIR, safeFolder, 'video.mp4');
      if (fs.existsSync(diskMp4) && fs.statSync(diskMp4).size > 10_000) {
        resolvedLocalVideo = `/api/media/${safeFolder}/video.mp4`;
      }
    }
    if (resolvedLocalVideo) playableVideoCount += 1;

    mergedRaw.push({
      video_key: resolvedKey,
      platform: pack?.platform || s.platform || 'douyin',
      video_id: pack?.video_id || s.video_id || '',
      url: pack?.url || s.url || '',
      title: cleanEditorialTitle(s.title || pack?.clean_title_hint || pack?.original_title || ''),
      author: s.author || pack?.author || '',
      author_sec_uid: pack?.author_sec_uid || s.author_sec_uid || '',
      author_avatar: pack?.author_avatar || s.author_avatar || '',
      creator_zone: Boolean(pack?.creator_zone || s.creator_zone),
      published_at: s.published_at || pack?.published_at || '',
      collected_at: s.collected_at || pack?.collected_at || getBeijingDateString(),
      duration: pack?.duration || s.duration || '',
      cover_url: chosenCover,
      local_video_path: resolvedLocalVideo,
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
      deep_insights: s.deep_insights || null,
      comment_highlights: s.comment_highlights || '',
      comments: Array.isArray(pack?.top_comments) && pack.top_comments.length > 0 ? pack.top_comments : (s.comments || []),
      extra_notes: s.extra_notes || '',
      transcript: pack?.transcript || s.transcript || '',
      music_meta: mergeMusicMeta(pack?.music_meta, s.music_meta),
    });
  }

  const { items, warnings } = parseClipInput(mergedRaw);
  if (!items.length) {
    console.log(JSON.stringify({ ok: false, error: '合并后未产出有效条目', warnings }, null, 2));
    process.exit(1);
  }

  const store = createDatabase(DB_PATH, CONFIG_PATH);
  const meta = ready.run_meta || {};
  const source = String(args.source || 'agent');
  const importRes = store.importItems(items, source, `管道穿透入库（${meta.mode || 'manual'}）`);

  let coldArchived = 0;
  let runId = null;
  let durationSec = 1;
  let failedCount = 0;
  let summaryText = `已实时入库 ${items.length} 条卡片`;
  let allBatchesDone = true;
  let remainingBatches = 0;
  let totalBatches = 1;
  let aggSuccessCount = items.length;
  let aggPlayableCount = playableVideoCount;
  let aggLevels = { ...levelCounts };

  if (batchEntry && manifest) {
    batchEntry.status = 'completed';
    batchEntry.committed_at = new Date().toISOString();
    batchEntry.committed_count = items.length;
    batchEntry.playable_count = playableVideoCount;
    batchEntry.levels = { ...levelCounts };
    totalBatches = manifest.total_batches || manifest.batches.length;
    remainingBatches = manifest.batches.filter((b) => b.status !== 'completed').length;
    allBatchesDone = remainingBatches === 0;
    if (allBatchesDone) {
      manifest.finalized = true;
      aggSuccessCount = manifest.batches.reduce((acc, b) => acc + Number(b.committed_count || 0), 0);
      aggPlayableCount = manifest.batches.reduce((acc, b) => acc + Number(b.playable_count || 0), 0);
      aggLevels = { L4: 0, L3: 0, L2: 0, L1: 0 };
      for (const b of manifest.batches) {
        for (const k of ['L4', 'L3', 'L2', 'L1']) {
          aggLevels[k] += Number(b.levels?.[k] || 0);
        }
      }
    }
    fs.writeFileSync(BATCH_MANIFEST_PATH, JSON.stringify(manifest, null, 2), 'utf8');
  }

  const shouldFinalizeRun = !isSingleIncremental && allBatchesDone;

  if (shouldFinalizeRun) {
    const knownAfterCommit = store.getKnownVideoKeys();
    const coldStartScopesMeta = Array.isArray(meta.cold_start_scopes) ? meta.cold_start_scopes : [];
    const shouldArchiveRest =
      meta.mode === 'initial_top15' ||
      coldStartScopesMeta.length > 0 ||
      Boolean(args['archive-rest']);
    if (shouldArchiveRest && Array.isArray(meta.cold_archive_candidates) && meta.cold_archive_candidates.length > 0) {
      const cleanCold = meta.cold_archive_candidates.filter((x) => x?.video_key && !knownAfterCommit.penetrated.has(x.video_key));
      coldArchived += store.archiveColdItems(cleanCold);
    }
    const creatorColdToArchive = [];
    if (Array.isArray(meta.creator_cold_archive) && meta.creator_cold_archive.length > 0) {
      creatorColdToArchive.push(...meta.creator_cold_archive);
    }
    // Also archive unselected creator-pool items when Agent overrode default top15 via --ids in incremental mode
    if (!shouldArchiveRest && Array.isArray(meta.cold_archive_candidates) && meta.cold_archive_candidates.length > 0) {
      for (const c of meta.cold_archive_candidates) {
        if (c?.source_list === '关注博主') creatorColdToArchive.push(c);
      }
    }
    if (creatorColdToArchive.length > 0) {
      const cleanCreatorCold = creatorColdToArchive.filter((x) => x?.video_key && !knownAfterCommit.penetrated.has(x.video_key));
      coldArchived += store.archiveColdItems(cleanCreatorCold);
    }
    if (Array.isArray(meta.creator_init_ids) && meta.creator_init_ids.length > 0) {
      for (const cid of meta.creator_init_ids) store.markCreatorSynced(cid, true);
    }
    if (Array.isArray(meta.creator_synced_ids) && meta.creator_synced_ids.length > 0) {
      for (const cid of meta.creator_synced_ids) store.markCreatorSynced(cid, false);
    }
    if ((meta.mode === 'initial_top15' || coldStartScopesMeta.length > 0) && aggSuccessCount > 0) {
      const curCfg = store.getConfig();
      const nextInitScopes = [...new Set([...(curCfg.initialized_scopes || []), ...coldStartScopesMeta])].sort();
      store.saveConfig({ initial_completed: true, initialized_scopes: nextInitScopes });
    }

    const finishedAt = new Date().toISOString();
    const startedAt = meta.started_at || finishedAt;
    durationSec = Math.max(
      1,
      Math.round((new Date(finishedAt).getTime() - new Date(startedAt).getTime()) / 1000) || (meta.prepare_duration_sec || 1)
    );
    const targetCount = meta.target_count || aggSuccessCount;
    failedCount = Math.max(0, targetCount - aggSuccessCount);
    summaryText =
      `本次穿透成功 ${aggSuccessCount} / ${targetCount} 条` +
      (failedCount > 0 ? `（失败 ${failedCount} 条）` : '') +
      (aggPlayableCount > 0 ? `｜本地可播 ${aggPlayableCount} 条` : '') +
      `｜穿透等级分布：L4全息 ${aggLevels.L4} · L3音文 ${aggLevels.L3} · L2视觉 ${aggLevels.L2} · L1轻量 ${aggLevels.L1}` +
      (coldArchived > 0 ? `｜已将 ${coldArchived} 条历史未选视频归入冷库，后续仅穿透增量` : '');

    const activeDurationSec = Math.max(1, Number(meta.prepare_duration_sec || 0) + Math.min(300, Math.max(2, aggSuccessCount * 12)));
    runId = store.recordPenetrationRun(
      {
        mode: meta.mode || 'manual',
        platforms: meta.platforms || ['douyin'],
        scopes: meta.scopes || ['favorite'],
        status: failedCount === 0 ? 'success' : 'partial',
        scanned_count: meta.scanned_count || aggSuccessCount,
        target_count: targetCount,
        success_count: aggSuccessCount,
        failed_count: failedCount,
        skipped_count: (meta.already_known_count || 0) + coldArchived,
        l4_count: aggLevels.L4,
        l3_count: aggLevels.L3,
        l2_count: aggLevels.L2,
        l1_count: aggLevels.L1,
        duration_sec: durationSec,
        active_duration_sec: activeDurationSec,
        summary: summaryText,
        started_at: startedAt,
        finished_at: finishedAt,
      },
      0
    );

    store.setSetting('last_scheduled_run_date', resolveScheduledRunDate(startedAt, finishedAt));
    store.setSetting('last_scheduled_run_at', finishedAt);
  } else if (batchEntry) {
    summaryText = `第 ${batchNum} / ${totalBatches} 批质检通过并已入库 ${items.length} 条，剩余 ${remainingBatches} 批待处理`;
  }
  const storageNow = computeStorageStatus({ appRoot: APP_ROOT, dataDir: DATA_DIR, mediaDir: MEDIA_DIR, store });
  store.close();

  const notified = await notifyLiveServer({
    reason: isSingleIncremental ? 'pipeline_single' : (allBatchesDone ? 'pipeline_commit' : 'pipeline_batch'),
    run_id: runId,
    inserted: importRes.inserted,
    updated: importRes.updated,
    touched_ids: importRes.touched_ids,
    levels: levelCounts,
  });
  if (shouldFinalizeRun) {
    await reportProgress({ active: false, current: 0, total: 0, stage: '', current_title: '' });
  } else if (batchEntry) {
    const doneBatches = totalBatches - remainingBatches;
    await reportProgress({
      active: true,
      current: doneBatches,
      total: totalBatches,
      stage: `已完成 ${doneBatches}/${totalBatches} 批质检入库，继续下一批`,
      current_title: '',
    });
  }

  const onboardingGuide = !allBatchesDone
    ? `【请勿停手，继续执行下一批】第 ${batchNum}/${totalBatches} 批已通过硬质检入库，还剩 ${remainingBatches} 批未完成。请立即执行 node "${__filename}" next-batch（或 MCP clipvault_next_batch）领取下一批！`
    : meta.mode === 'initial_top15'
      ? `【请用自然大白话一并告知主人（绝不提 JSON/CLI/SQLite）】① 建议把当前对话“置顶”，以后每晚自动穿透战报与随时查收藏都在这里；② 本次所有新视频已压缩缓存到本地，点开卡片就能在双栏放映室里边播边看重点高亮与热评（当前软件+视频共占 ${storageNow.total_label} / ${storageNow.max_limit_gb}G 上限）；③ 告诉主人你已经接管她的视频知识库，随时可以直接这样使唤你：“帮我查之前藏的 XX 教程”、“把这个博主加进重点关注”、“把之前没缓存的旧视频也缓存成可播放”、“把每晚定时或空间上限改一下”。`
      : `【请用简短大白话汇报】告知主人本次穿透成功条数、本地可播放条数、L4/L3/L2/L1 分布以及当前总占用（${storageNow.total_label} / ${storageNow.max_limit_gb}G）；若自动寻人遇到重名重点博主候选，顺手请主人确认哪一位。`;

  console.log(
    JSON.stringify(
      {
        ok: true,
        quality_gate_passed: !args.force,
        batch: batchNum || null,
        total_batches: batchEntry ? totalBatches : 1,
        all_batches_done: allBatchesDone,
        remaining_batches: remainingBatches,
        next_batch_command: !allBatchesDone ? `node "${__filename}" next-batch` : null,
        run_id: runId,
        mode: meta.mode || 'manual',
        success_count: shouldFinalizeRun ? aggSuccessCount : items.length,
        failed_count: failedCount,
        playable_video_count: shouldFinalizeRun ? aggPlayableCount : playableVideoCount,
        inserted: importRes.inserted,
        updated: importRes.updated,
        skipped: importRes.skipped,
        cold_archived: coldArchived,
        levels: shouldFinalizeRun ? aggLevels : levelCounts,
        duration_sec: durationSec,
        storage: {
          total_label: storageNow.total_label,
          video_label: storageNow.video_label,
          cached_video_count: storageNow.cached_video_count,
          max_limit_gb: storageNow.max_limit_gb,
          crossed_threshold_gb: storageNow.crossed_threshold_gb,
          over_limit: storageNow.over_limit,
        },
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

async function cmdCreators() {
  const store = createDatabase(DB_PATH, CONFIG_PATH);
  const creators = store.listFollowedCreators();
  store.close();
  const missingUrl = creators.filter((c) => !c.sec_uid && !c.profile_url).map((c) => c.nickname);
  console.log(
    JSON.stringify(
      {
        ok: true,
        count: creators.length,
        creators,
        missing_profile_url_nicknames: missingUrl,
        agent_hint:
          missingUrl.length > 0
            ? `以下重点关注博主尚未补全主页地址：${missingUrl.join('、')}。运行 plan 或 follow 时系统将自动从库内已有视频反查或抖音站内搜人定位主页（仅重名时才需向主人确认哪一位，无需让主人手动找链接）。`
            : '所有重点关注博主均已就绪。',
      },
      null,
      2
    )
  );
}

async function cmdFollow(args) {
  const platform = String(args.platform || 'douyin').trim().toLowerCase();
  const profileUrl = String(args.url || args['profile-url'] || '').trim();
  let secUid = String(args['sec-uid'] || '').trim();
  if (!secUid && profileUrl) {
    const m = profileUrl.match(/\/user\/([A-Za-z0-9_-]{12,})/);
    if (m) secUid = m[1];
  }
  const nickname = String(args.nickname || args.name || args._[1] || '').trim();
  if (!nickname && !profileUrl && !secUid) {
    console.log(JSON.stringify({ ok: false, error: '请提供 --nickname 或 --url' }, null, 2));
    process.exit(1);
  }
  const store = createDatabase(DB_PATH, CONFIG_PATH);
  let creator = store.upsertFollowedCreator({
    platform,
    nickname,
    profile_url: profileUrl,
    sec_uid: secUid,
    initial_top_n: args['top-n'] ? Number(args['top-n']) : undefined,
    history_days: args['history-days'] ? Number(args['history-days']) : 365,
    recent_hours: args['recent-hours'] ? Number(args['recent-hours']) : 48,
  });

  let autoResolve = null;
  if (creator && !creator.sec_uid && !creator.profile_url && creator.nickname && !args['no-resolve']) {
    const authFile = path.join(AUTH_DIR, `${platform}_cookies.json`);
    const knownUrls = store.findKnownVideoUrlsByAuthor(creator.nickname, platform, 3);
    const rArgs = ['--action', 'resolve-creator', '--auth-file', authFile, '--nickname', creator.nickname];
    if (knownUrls.length > 0) rArgs.push('--video-url', knownUrls.join(','));
    const rRes = await runAdapter(platform, rArgs, 160_000);
    autoResolve = {
      resolved: Boolean(rRes.ok && rRes.resolved),
      via: rRes.via || '',
      ambiguous: Boolean(rRes.ambiguous),
      candidates: Array.isArray(rRes.candidates) ? rRes.candidates.slice(0, 3) : [],
      reason: rRes.reason || '',
    };
    if (rRes.ok && rRes.resolved && rRes.creator?.sec_uid) {
      const updated = store.upsertFollowedCreator({
        platform,
        sec_uid: rRes.creator.sec_uid,
        nickname: rRes.creator.nickname || creator.nickname,
        avatar_url: rRes.creator.avatar_url || creator.avatar_url,
        profile_url: rRes.creator.profile_url || '',
        signature: rRes.creator.signature || creator.signature,
        follower_count: rRes.creator.follower_count || creator.follower_count,
        initial_top_n: creator.initial_top_n,
        history_days: creator.history_days,
        recent_hours: creator.recent_hours,
      });
      if (updated) creator = updated;
    }
  }
  store.close();
  await notifyLiveServer({ reason: 'creator_added', creator_id: creator?.id });
  console.log(JSON.stringify({ ok: Boolean(creator), creator, auto_resolve: autoResolve }, null, 2));
}

async function cmdUnfollow(args) {
  const store = createDatabase(DB_PATH, CONFIG_PATH);
  let targetId = Number(args.id || 0);
  if (!targetId && (args.nickname || args.name || args._[1])) {
    const targetNick = String(args.nickname || args.name || args._[1]).trim().toLowerCase();
    const found = store.listFollowedCreators().find((c) => c.nickname.toLowerCase() === targetNick);
    if (found) targetId = found.id;
  }
  const ok = targetId > 0 ? store.removeFollowedCreator(targetId) : false;
  store.close();
  if (ok) await notifyLiveServer({ reason: 'creator_removed', creator_id: targetId });
  console.log(JSON.stringify({ ok, removed_id: ok ? targetId : null }, null, 2));
}

async function cmdConfig(args) {
  const store = createDatabase(DB_PATH, CONFIG_PATH);
  if (args['set-json']) {
    const patch = JSON.parse(String(args['set-json']));
    const saved = store.saveConfig(patch);
    store.close();
    await notifyLiveServer({ reason: 'config_updated' });
    console.log(JSON.stringify({ ok: true, config: saved }, null, 2));
    return;
  }
  const cfg = store.getConfig();
  const styleMem = store.getStyleMemory();
  store.close();
  console.log(JSON.stringify({ ok: true, config: cfg, style_memory: styleMem }, null, 2));
}

async function cmdStorage(args) {
  const store = createDatabase(DB_PATH, CONFIG_PATH);
  if (args.prune || args['clear-all']) {
    const res = enforceStorageGuard({
      appRoot: APP_ROOT,
      dataDir: DATA_DIR,
      mediaDir: MEDIA_DIR,
      store,
      clearAll: Boolean(args['clear-all']),
    });
    store.close();
    if (res.pruned_count > 0) {
      await notifyLiveServer({ reason: 'storage_pruned', pruned_count: res.pruned_count });
    }
    console.log(JSON.stringify({ ok: true, ...res }, null, 2));
    return;
  }
  const status = computeStorageStatus({ appRoot: APP_ROOT, dataDir: DATA_DIR, mediaDir: MEDIA_DIR, store });
  store.close();
  console.log(JSON.stringify({ ok: true, storage: status }, null, 2));
}

async function cmdCacheVideo(args) {
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  fs.mkdirSync(TMP_VIDEO_DIR, { recursive: true });
  const store = createDatabase(DB_PATH, CONFIG_PATH);
  const cfg = store.getConfig();
  const preset =
    cfg.storage?.video_codec_preset && cfg.storage.video_codec_preset !== 'off'
      ? cfg.storage.video_codec_preset
      : 'h264_balanced';

  const targets = [];
  if (args.id) {
    const ids = String(args.id).split(/[,，\s]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0);
    for (const id of ids) {
      const it = store.getItemById(id);
      if (it) targets.push(it);
    }
  } else if (args.missing) {
    const limit = Math.max(1, Math.min(30, Number(args.limit) || 5));
    const all = store.listItems({ status: 'all', sort: 'collected_desc' }).filter((it) => !it.is_demo && it.url);
    for (const it of all) {
      if (targets.length >= limit) break;
      if (it.local_video_path) {
        const rel = String(it.local_video_path).replace(/^\/api\/media\//, '').replace(/^\/+/, '');
        const abs = path.resolve(MEDIA_DIR, rel);
        if (isInsideDir(abs, MEDIA_DIR) && fs.existsSync(abs) && fs.statSync(abs).size > 10_000) {
          continue;
        }
      }
      if (/图文轮播|长图文|文章/.test(it.penetration_note || '')) continue;
      if (it.media_released) continue;
      targets.push(it);
    }
  } else {
    store.close();
    console.log(JSON.stringify({ ok: false, error: '请传入 --id <ID列表> 或 --missing [--limit 5]' }, null, 2));
    process.exit(1);
  }

  const results = [];
  let cachedOk = 0;
  for (let i = 0; i < targets.length; i++) {
    const item = targets[i];
    if (i > 0) await sleep(2200 + Math.floor(Math.random() * 1800));
    const platformId = String(item.platform || 'douyin').toLowerCase();
    const authFile = path.join(AUTH_DIR, `${platformId}_cookies.json`);
    const videoId = extractVideoIdForBackfill(item);
    const safeFolder = String(item.video_key || `item_${item.id}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    const tmpMp4 = path.join(TMP_VIDEO_DIR, `cache_cli_${item.id}_${Date.now()}.mp4`);
    const tmpMeta = path.join(TMP_VIDEO_DIR, `cache_cli_${item.id}_${Date.now()}_meta.json`);

    await reportProgress({
      active: true,
      current: i + 1,
      total: targets.length,
      stage: '正在补缓存本地可播视频（视觉无损精压）',
      current_title: String(item.title || '').slice(0, 40),
    });

    try {
      const expectedSec = parseDurationSeconds(item.duration);
      const cacheDlArgs = ['--action', 'download', '--auth-file', authFile, '--video-id', videoId, '--url', item.url || '', '--out', tmpMp4, '--out-meta', tmpMeta, '--no-comments'];
      if (expectedSec > 0) cacheDlArgs.push('--expected-duration', String(expectedSec));
      const dlRes = await runAdapter(platformId, cacheDlArgs, 150_000);
      if (!dlRes.ok) {
        results.push({ id: item.id, title: item.title, ok: false, reason: dlRes.reason || dlRes.error || '下载失败或时长校验未通过' });
        continue;
      }
      if (dlRes.media_kind === 'article' || dlRes.media_kind === 'image_note' || !fs.existsSync(tmpMp4)) {
        results.push({ id: item.id, title: item.title, ok: false, skipped: true, reason: '图文/长文笔记，无需缓存视频' });
        continue;
      }
      const destAbs = path.join(MEDIA_DIR, safeFolder, 'video.mp4');
      const comp = await compressVideoForCache(tmpMp4, destAbs, preset);
      if (!comp.ok) {
        results.push({ id: item.id, title: item.title, ok: false, reason: comp.error || '压制失败' });
        continue;
      }
      const relUrl = `/api/media/${safeFolder}/video.mp4`;
      const syncedDur = Number(dlRes.actual_duration_sec) > 0 ? formatSecToClock(dlRes.actual_duration_sec) : undefined;
      store.updateVideoMediaMeta(item.id, { local_video_path: relUrl, ...(syncedDur ? { duration: syncedDur } : {}) });
      cachedOk += 1;
      results.push({
        id: item.id,
        title: item.title,
        ok: true,
        local_video_path: relUrl,
        duration: syncedDur || item.duration,
        original_label: comp.original_label,
        compressed_label: comp.compressed_label,
        saved_pct: comp.saved_pct,
      });
    } finally {
      try { if (fs.existsSync(tmpMp4)) fs.unlinkSync(tmpMp4); } catch {}
      try { if (fs.existsSync(tmpMeta)) fs.unlinkSync(tmpMeta); } catch {}
    }
  }

  const guard = enforceStorageGuard({
    appRoot: APP_ROOT,
    dataDir: DATA_DIR,
    mediaDir: MEDIA_DIR,
    store,
    protectVideoKeys: targets.map((t) => t.video_key),
  });
  store.close();
  await reportProgress({ active: false, current: 0, total: 0, stage: '', current_title: '' });
  if (cachedOk > 0) {
    await notifyLiveServer({ reason: 'video_cached', updated: cachedOk, touched_ids: results.filter((r) => r.ok).map((r) => r.id) });
  }
  console.log(JSON.stringify({ ok: true, target_count: targets.length, cached_count: cachedOk, pruned_count: guard.pruned_count, storage: guard.storage, results }, null, 2));
}

async function cmdExtractFrames(args) {
  const store = createDatabase(DB_PATH, CONFIG_PATH);
  let item = null;
  if (args.id) {
    item = store.getItemById(Number(args.id));
  } else if (args['video-key']) {
    const key = String(args['video-key']).trim();
    item = store.listItems({ status: 'all_inc_trash' }).find((x) => x.video_key === key) || null;
  }

  let videoAbs = '';
  let videoKey = item?.video_key || String(args['video-key'] || '').trim();
  if (args.video && fs.existsSync(path.resolve(String(args.video)))) {
    videoAbs = path.resolve(String(args.video));
  } else if (item?.local_video_path) {
    const rel = String(item.local_video_path).replace(/^\/api\/media\//, '').replace(/^\/+/, '');
    const candidate = path.resolve(MEDIA_DIR, rel);
    if (isInsideDir(candidate, MEDIA_DIR) && fs.existsSync(candidate)) videoAbs = candidate;
  } else if (videoKey) {
    const safeFolder = videoKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    const candidate = path.join(MEDIA_DIR, safeFolder, 'video.mp4');
    if (fs.existsSync(candidate)) videoAbs = candidate;
  }

  if (!videoAbs || !videoKey) {
    store.close();
    console.log(JSON.stringify({ ok: false, error: '未找到该条目的本地缓存视频文件，请先用 cache-video 缓存本片后再定点抽帧' }, null, 2));
    process.exit(1);
  }

  const pyArgs = [
    '--extract-only',
    '--video', videoAbs,
    '--video-key', videoKey,
    '--media-root', MEDIA_DIR,
    '--mode', args.mode === 'standard' ? 'standard' : 'deep',
  ];
  if (args.timestamps) pyArgs.push('--timestamps', String(args.timestamps));
  if (args['captions-json']) pyArgs.push('--captions-json', String(args['captions-json']));
  if (args['max-frames']) pyArgs.push('--max-frames', String(args['max-frames']));
  if (args['jitter-sec']) pyArgs.push('--jitter-sec', String(args['jitter-sec']));

  const res = await runPythonPenetrate(pyArgs, 180_000);
  if (!res.ok || !Array.isArray(res.keyframes) || res.keyframes.length === 0) {
    store.close();
    console.log(JSON.stringify({ ok: false, error: res.error || '定点抽帧失败', raw: res }, null, 2));
    process.exit(1);
  }

  let updatedItem = null;
  if (item) {
    const coverIdx = Math.max(1, Math.min(res.keyframes.length, Number(args['cover-index'] || res.best_cover_index || 1)));
    const nextCover = res.keyframes[coverIdx - 1]?.src || item.cover_url;
    const cleanFrames = res.keyframes.map((kf) => ({
      timestamp: kf.timestamp,
      src: kf.src,
      caption: kf.caption || '',
    }));
    const nextLevel = item.transcript && item.transcript.trim().length >= 20 && cleanFrames.length >= 2 ? 'L4' : item.penetration_level;
    updatedItem = store.updateVideoMediaMeta(item.id, {
      keyframes: cleanFrames,
      contact_sheet_path: res.contact_sheet_rel || '',
      cover_url: nextCover,
      duration: res.duration || item.duration,
      penetration_level: nextLevel,
    });
  }
  store.close();

  if (updatedItem) {
    await notifyLiveServer({ reason: 'keyframes_refreshed', updated: 1, touched_ids: [updatedItem.id] });
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        id: item?.id || null,
        video_key: videoKey,
        mode: args.timestamps ? 'agent_custom_timestamps' : 'auto_multi_signal',
        scene_engine: res.scene_engine || 'agent_timestamps',
        duration: res.duration || '',
        keyframe_count: res.keyframes.length,
        best_cover_index: res.best_cover_index || 1,
        cover_url: updatedItem?.cover_url || '',
        contact_sheet_path: res.contact_sheet_rel || '',
        contact_sheet_abs: res.contact_sheet_abs || '',
        keyframes: res.keyframes,
        elapsed_sec: res.elapsed_sec || 0,
      },
      null,
      2
    )
  );
}

async function cmdRepair(args) {
  fs.mkdirSync(MEDIA_DIR, { recursive: true });
  fs.mkdirSync(TMP_VIDEO_DIR, { recursive: true });
  const store = createDatabase(DB_PATH, CONFIG_PATH);
  const queue = scanRepairQueue(store);

  if (args['dry-run'] || args.inspect) {
    store.close();
    console.log(JSON.stringify({ ok: true, dry_run: true, ...queue }, null, 2));
    return;
  }

  const cfg = store.getConfig();
  const preset =
    cfg.storage?.video_codec_preset && cfg.storage.video_codec_preset !== 'off'
      ? cfg.storage.video_codec_preset
      : 'h264_balanced';
  const limit = Math.max(1, Math.min(20, Number(args.limit) || 5));

  // Prioritize: explicit --id > duration_mismatch > l1_degraded > missing_video
  const targetIds = [];
  const mismatchIdSet = new Set(queue.duration_mismatch.map((x) => x.id));
  if (args.id) {
    for (const id of String(args.id).split(/[,，\s]+/).map(Number).filter((n) => Number.isFinite(n) && n > 0)) {
      if (!targetIds.includes(id)) targetIds.push(id);
    }
  } else {
    for (const list of [queue.duration_mismatch, queue.l1_degraded, queue.missing_video]) {
      for (const entry of list) {
        if (targetIds.length >= limit) break;
        if (!targetIds.includes(entry.id)) targetIds.push(entry.id);
      }
      if (targetIds.length >= limit) break;
    }
  }

  const results = [];
  let fixedCount = 0;
  for (let i = 0; i < targetIds.length; i++) {
    const item = store.getItemById(targetIds[i]);
    if (!item || !item.url) continue;
    if (i > 0) await sleep(2400 + Math.floor(Math.random() * 1800));

    const platformId = String(item.platform || 'douyin').toLowerCase();
    const authFile = path.join(AUTH_DIR, `${platformId}_cookies.json`);
    const videoId = extractVideoIdForBackfill(item);
    const safeFolder = String(item.video_key || `item_${item.id}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    const tmpMp4 = path.join(TMP_VIDEO_DIR, `repair_${item.id}_${Date.now()}.mp4`);
    const tmpMeta = path.join(TMP_VIDEO_DIR, `repair_${item.id}_${Date.now()}_meta.json`);
    const expectedSec = parseDurationSeconds(item.duration);

    await reportProgress({
      active: true,
      current: i + 1,
      total: targetIds.length,
      stage: '正在自动补录与校验异常视频（防错片/时长对齐）',
      current_title: String(item.title || '').slice(0, 40),
    });

    try {
      const dlArgs = ['--action', 'download', '--auth-file', authFile, '--video-id', videoId, '--url', item.url, '--out', tmpMp4, '--out-meta', tmpMeta, '--no-comments'];
      if (expectedSec > 0) dlArgs.push('--expected-duration', String(expectedSec));
      const dlRes = await runAdapter(platformId, dlArgs, 155_000);
      if (!dlRes.ok) {
        results.push({ id: item.id, title: item.title, ok: false, reason: dlRes.reason || dlRes.error || '补录失败' });
        continue;
      }
      if (dlRes.media_kind === 'article' || dlRes.media_kind === 'image_note' || !fs.existsSync(tmpMp4)) {
        results.push({ id: item.id, title: item.title, ok: false, skipped: true, reason: '图文/长文笔记，无需视频缓存' });
        continue;
      }
      const destAbs = path.join(MEDIA_DIR, safeFolder, 'video.mp4');
      const comp = await compressVideoForCache(tmpMp4, destAbs, preset);
      if (!comp.ok) {
        results.push({ id: item.id, title: item.title, ok: false, reason: comp.error || '压制失败' });
        continue;
      }
      const relUrl = `/api/media/${safeFolder}/video.mp4`;
      const syncedDur = Number(dlRes.actual_duration_sec) > 0 ? formatSecToClock(dlRes.actual_duration_sec) : item.duration;
      const metaPatch = { local_video_path: relUrl, duration: syncedDur };

      // Auto refresh keyframes for previously duration-mismatched items or when --re-extract-frames requested!
      if (args['re-extract-frames'] || mismatchIdSet.has(item.id) || (item.keyframes || []).length <= 1) {
        const kfRes = await runPythonPenetrate(
          ['--extract-only', '--video', destAbs, '--video-key', item.video_key, '--media-root', MEDIA_DIR, '--mode', 'deep'],
          160_000
        );
        if (kfRes.ok && Array.isArray(kfRes.keyframes) && kfRes.keyframes.length > 0) {
          metaPatch.keyframes = kfRes.keyframes.map((k) => ({ timestamp: k.timestamp, src: k.src, caption: k.caption || '' }));
          metaPatch.contact_sheet_path = kfRes.contact_sheet_rel || '';
          const bestIdx = Math.max(1, Math.min(kfRes.keyframes.length, Number(kfRes.best_cover_index || 1)));
          metaPatch.cover_url = kfRes.keyframes[bestIdx - 1]?.src || item.cover_url;
        }
      }

      store.updateVideoMediaMeta(item.id, metaPatch);
      fixedCount += 1;
      results.push({
        id: item.id,
        title: item.title,
        ok: true,
        duration: syncedDur,
        local_video_path: relUrl,
        keyframes_refreshed: Boolean(metaPatch.keyframes),
      });
    } finally {
      try { if (fs.existsSync(tmpMp4)) fs.unlinkSync(tmpMp4); } catch {}
      try { if (fs.existsSync(tmpMeta)) fs.unlinkSync(tmpMeta); } catch {}
    }
  }

  const remaining = scanRepairQueue(store);
  store.close();
  await reportProgress({ active: false, current: 0, total: 0, stage: '', current_title: '' });
  if (fixedCount > 0) {
    await notifyLiveServer({ reason: 'repair_completed', updated: fixedCount, touched_ids: results.filter((r) => r.ok).map((r) => r.id) });
  }
  console.log(JSON.stringify({ ok: true, attempted: targetIds.length, fixed_count: fixedCount, results, remaining_counts: remaining.counts }, null, 2));
}

async function cmdRepairComments(args) {
  const store = createDatabase(DB_PATH, CONFIG_PATH);
  const ids = args.id
    ? String(args.id).split(',').map((s) => Number(s.trim())).filter(Boolean)
    : [];
  const limit = Math.max(1, Math.min(30, Number(args.limit) || 10));
  const platform = String(args.platform || '').trim().toLowerCase();
  const res = await backfillMissingComments({
    store,
    mediaDir: MEDIA_DIR,
    authDir: AUTH_DIR,
    workDir: WORK_DIR,
    runAdapter,
    getAdapter,
    ids,
    platform,
    limit,
    onProgress: reportProgress,
  });
  store.close();
  if (res.updated > 0) {
    await notifyLiveServer({
      reason: 'comments_backfilled',
      updated: res.updated,
      touched_ids: res.results.filter((r) => r.ok && r.comments_added > 0).map((r) => r.id),
    });
  }
  console.log(JSON.stringify(res, null, 2));
}

async function cmdCompoundList() {
  const store = createDatabase(DB_PATH, CONFIG_PATH);
  const overview = store.getCompoundStudioOverview();
  store.close();
  console.log(JSON.stringify({ ok: true, ...overview }, null, 2));
}

async function cmdCompoundCommit(args) {
  const filePath = args._[1] || args.file;
  if (!filePath || !fs.existsSync(path.resolve(String(filePath)))) {
    console.log(JSON.stringify({ ok: false, error: '请提供包含爆款拆解 JSON 的文件路径（支持单条对象或数组，每条需含 id 或 video_key 与 deconstruct）' }));
    process.exit(1);
  }
  const parsed = JSON.parse(fs.readFileSync(path.resolve(String(filePath)), 'utf8'));
  const entries = Array.isArray(parsed) ? parsed : Array.isArray(parsed.items) ? parsed.items : [parsed];
  const store = createDatabase(DB_PATH, CONFIG_PATH);
  const savedIds = [];
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object') continue;
    let targetId = Number(entry.id || 0);
    if (!targetId && entry.video_key) {
      const hit = store.listItems({ workspace_scope: 'all', status: 'all' }).find((x) => x.video_key === entry.video_key);
      if (hit) targetId = hit.id;
    }
    if (!targetId) continue;
    const dec = entry.deconstruct && typeof entry.deconstruct === 'object' ? entry.deconstruct : entry;
    const upd = store.saveVideoDeconstruct(targetId, dec, {
      status: 'done',
      benchmark_niche: entry.benchmark_niche,
      benchmark_note: entry.benchmark_note,
    });
    if (upd) savedIds.push(upd.id);
  }
  store.close();
  if (savedIds.length > 0) {
    await notifyLiveServer({ reason: 'compound_deconstructed', updated: savedIds.length, touched_ids: savedIds });
  }
  console.log(JSON.stringify({ ok: true, committed_count: savedIds.length, ids: savedIds }, null, 2));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cmd = args._[0];
  if (cmd === 'login') return cmdLogin(args);
  if (cmd === 'plan') return cmdPlan(args);
  if (cmd === 'prepare') return cmdPrepare(args);
  if (cmd === 'next-batch') return cmdNextBatch(args);
  if (cmd === 'commit') return cmdCommit(args);
  if (cmd === 'extract-frames') return cmdExtractFrames(args);
  if (cmd === 'repair') return cmdRepair(args);
  if (cmd === 'repair-comments') return cmdRepairComments(args);
  if (cmd === 'creators') return cmdCreators();
  if (cmd === 'follow') return cmdFollow(args);
  if (cmd === 'unfollow') return cmdUnfollow(args);
  if (cmd === 'config') return cmdConfig(args);
  if (cmd === 'storage') return cmdStorage(args);
  if (cmd === 'cache-video') return cmdCacheVideo(args);
  if (cmd === 'compound-list') return cmdCompoundList();
  if (cmd === 'compound-commit') return cmdCompoundCommit(args);

  console.log(`ClipVault 3.2 Unified Pipeline & Compound Studio CLI
用法：
  node pipeline.mjs login           [--platform douyin|channels|bilibili|xiaohongshu|kuaishou|youtube]
  node pipeline.mjs plan            [--platform douyin,bilibili,...] [--scopes favorite,like] [--top-n 15]
  node pipeline.mjs prepare         [--plan <plan.json>] [--ids key1,key2] [--batch-size 3]
  node pipeline.mjs next-batch      [--batch <N>]
  node pipeline.mjs commit          <summaries.json> [--batch <N>]
  node pipeline.mjs compound-list
  node pipeline.mjs compound-commit <deconstruct.json>
  node pipeline.mjs extract-frames  --id <ID> [--timestamps "00:15,00:48,01:25"]
  node pipeline.mjs repair          [--dry-run] [--limit 5]
  node pipeline.mjs repair-comments [--id <id1,id2>] [--platform douyin] [--limit 10]
  node pipeline.mjs cache-video     --id <id1,id2> | --missing [--limit 5]
  node pipeline.mjs storage         [--prune | --clear-all]
  node pipeline.mjs creators
  node pipeline.mjs follow          --nickname "<昵称>" [--platform douyin] [--url "<主页链接>"]
  node pipeline.mjs unfollow        --nickname "<昵称>" | --id <id>
  node pipeline.mjs config          [--set-json '<配置JSON>']`);
  process.exit(1);
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: String(err?.message || err) }));
  process.exit(1);
});

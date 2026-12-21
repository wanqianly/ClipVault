import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createDatabase } from './db.mjs';
import { parseClipInput, getBeijingDateString, detectPlatform, computeVideoKey, normalizeDuration } from './parser.mjs';
import { listAdapters, getAdapter, runAdapter } from '../adapters/registry.mjs';
import { evaluateScheduleStatus } from './schedule.mjs';
import { resolvePythonBin, resolveRuntimePaths, writeActiveRuntimePointer } from './paths.mjs';
import { compressVideoForCache, computeStorageStatus, enforceStorageGuard } from './video-cache.mjs';
import { resolveDemoAssetsDir } from './demo-showcase.mjs';
import {
  buildBaselineDeconstruct,
  buildRemixAssetPack,
  buildAduDirectorHandoff,
  buildAiEditingHandoff,
  ADU_DIRECTOR_ECOSYSTEM,
  AI_EDITING_ECOSYSTEM,
} from './compound-engine.mjs';
import { createVaultBackup, listBackups, restoreVaultBackup } from './backup-manager.mjs';
import { backfillMissingComments, scanRepairQueue } from './repair-engine.mjs';
import { parseSha256SumsText } from './updater-utils.mjs';
import { isAllowedLocalRequest } from './request-guard.mjs';
import { runDoctorCheck } from './doctor.mjs';
import { ALLOWED_ENV_ACTIONS, getInstallStatus, startInstallJob } from './env-installer.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '../..');
const DIST_RENDERER = path.join(APP_ROOT, 'dist', 'renderer');
const RUNTIME = resolveRuntimePaths(APP_ROOT);
const DATA_DIR = RUNTIME.dataDir;
const DB_PATH = RUNTIME.dbPath;
const CONFIG_MIRROR_PATH = RUNTIME.configPath;
const MEDIA_DIR = RUNTIME.mediaDir;
const DISTILLERY_DIR = RUNTIME.distilleryDir;
const DISTILLERY_ASSETS_DIR = RUNTIME.distilleryAssetsDir;
const DEMO_ASSETS_DIR = resolveDemoAssetsDir(APP_ROOT);
fs.mkdirSync(DISTILLERY_ASSETS_DIR, { recursive: true });
const AUTH_DIR = RUNTIME.authDir;
const WORK_DIR = RUNTIME.workDir;
const INBOX_DIR = RUNTIME.inboxDir;
const CHANNELS_INBOX_DIR = path.join(DATA_DIR, 'channels_inbox');
const PENETRATE_PY = path.join(APP_ROOT, 'tools', 'clipvault_penetrate.py');
const PROCESSED_DIR = path.join(INBOX_DIR, '_processed');
const FAILED_DIR = path.join(INBOX_DIR, '_failed');
fs.mkdirSync(CHANNELS_INBOX_DIR, { recursive: true });

const REPO_SLUG = 'wanqianly/ClipVault';
const REPO_URL = `https://github.com/${REPO_SLUG}`;
const REPO_RELEASES_URL = `${REPO_URL}/releases`;
const REPO_ISSUES_NEW_URL = `${REPO_URL}/issues/new`;

let APP_VERSION = String(process.env.CLIPVAULT_APP_VERSION || '').trim() || '3.2.3';
if (!process.env.CLIPVAULT_APP_VERSION) {
  try {
    const pkgPath = path.join(APP_ROOT, 'package.json');
    if (fs.existsSync(pkgPath)) APP_VERSION = JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version || APP_VERSION;
  } catch {}
}

function isInsideDir(targetAbs, baseDirAbs) {
  const rel = path.relative(path.resolve(baseDirAbs), path.resolve(targetAbs));
  return Boolean(rel) && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function safeDecodeUri(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return null;
  }
}

function compareSemver(a, b) {
  const pa = String(a || '').replace(/^v/i, '').split('-')[0].split('.').map((n) => Number(n) || 0);
  const pb = String(b || '').replace(/^v/i, '').split('-')[0].split('.').map((n) => Number(n) || 0);
  const len = Math.max(3, pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

function fetchHttpsText(urlStr, timeoutMs = 4000, redirectsLeft = 4) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      urlStr,
      {
        timeout: timeoutMs,
        headers: { 'User-Agent': `ClipVault/${APP_VERSION} (Windows; Local-First)` },
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirectsLeft > 0) {
          res.resume();
          fetchHttpsText(new URL(res.headers.location, urlStr).toString(), timeoutMs, redirectsLeft - 1).then(resolve, reject);
          return;
        }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => resolve({ status: res.statusCode || 0, text: Buffer.concat(chunks).toString('utf8') }));
      }
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('读取校验和超时')));
  });
}

function fetchHttpsJson(urlStr, timeoutMs = 5500) {
  return new Promise((resolve, reject) => {
    const req = https.get(
      urlStr,
      {
        timeout: timeoutMs,
        headers: {
          'User-Agent': `ClipVault/${APP_VERSION} (Windows; Local-First)`,
          Accept: 'application/vnd.github+json',
        },
      },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          res.resume();
          fetchHttpsJson(res.headers.location, timeoutMs).then(resolve, reject);
          return;
        }
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            resolve({ status: res.statusCode || 0, data: parsed });
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy(new Error('检查更新超时'));
    });
  });
}

async function checkGithubUpdate(force = false) {
  const now = Date.now();
  const cacheTtlMs = 6 * 60 * 60 * 1000;
  const dismissedVersion = String(store.getSetting('update_dismissed_version') || '');
  const autoPushEnabled = String(store.getSetting('update_auto_push') ?? '1') !== '0';
  const cachedRaw = store.getSetting('update_check_cache');
  let cached = null;
  if (cachedRaw) {
    try { cached = JSON.parse(cachedRaw); } catch {}
  }

  // If user disabled automatic update push and this is NOT an explicit manual check, return fast without hitting network!
  if (!force && !autoPushEnabled) {
    const latest = cached?.latest_version || APP_VERSION;
    const hasUpdate = compareSemver(latest, APP_VERSION) > 0;
    return {
      ok: true,
      cached: true,
      offline: false,
      auto_push_enabled: false,
      current_version: APP_VERSION,
      latest_version: latest,
      has_update: hasUpdate,
      should_prompt: false,
      dismissed_version: dismissedVersion,
      release_name: cached?.release_name || '',
      release_url: cached?.release_url || REPO_RELEASES_URL,
      repo_url: REPO_URL,
      published_at: cached?.published_at || '',
      release_notes: cached?.release_notes || '',
      assets: Array.isArray(cached?.assets) ? cached.assets : [],
      checked_at: cached?.checked_at ? new Date(Number(cached.checked_at)).toISOString() : '',
    };
  }

  if (!force && cached && cached.checked_at && now - Number(cached.checked_at) < cacheTtlMs) {
    const hasUpdate = compareSemver(cached.latest_version, APP_VERSION) > 0;
    return {
      ok: true,
      cached: true,
      offline: Boolean(cached.offline),
      auto_push_enabled: autoPushEnabled,
      current_version: APP_VERSION,
      latest_version: cached.latest_version || APP_VERSION,
      has_update: hasUpdate,
      should_prompt: hasUpdate && autoPushEnabled && dismissedVersion !== cached.latest_version,
      dismissed_version: dismissedVersion,
      release_name: cached.release_name || '',
      release_url: cached.release_url || REPO_RELEASES_URL,
      repo_url: REPO_URL,
      published_at: cached.published_at || '',
      release_notes: cached.release_notes || '',
      assets: Array.isArray(cached.assets) ? cached.assets : [],
      checked_at: new Date(Number(cached.checked_at)).toISOString(),
    };
  }

  try {
    const resp = await fetchHttpsJson(`https://api.github.com/repos/${REPO_SLUG}/releases/latest`, 5500);
    if (resp.status !== 200 || !resp.data?.tag_name) {
      throw new Error(`GitHub API HTTP ${resp.status}`);
    }
    const d = resp.data;
    const latest = String(d.tag_name || '').replace(/^v/i, '').trim() || APP_VERSION;
    const rawAssets = Array.isArray(d.assets)
      ? d.assets.map((a) => ({
          name: String(a.name || ''),
          size: Number(a.size || 0),
          size_mb: Number(((Number(a.size || 0)) / (1024 * 1024)).toFixed(2)),
          url: String(a.browser_download_url || ''),
        }))
      : [];
    // Best-effort fetch SHA256SUMS.txt from the same release so the desktop updater verifies exact hash!
    let shaMap = {};
    const shaAsset = rawAssets.find((a) => /^sha256sums(\.txt)?$/i.test(a.name) && a.url);
    if (shaAsset) {
      try {
        const shaResp = await fetchHttpsText(shaAsset.url, 3800);
        if (shaResp.status === 200 && shaResp.text) {
          shaMap = parseSha256SumsText(shaResp.text);
        }
      } catch {}
    }
    const assets = rawAssets.map((a) => ({
      ...a,
      sha256: shaMap[a.name] || '',
    }));
    const notes = String(d.body || '').replace(/\r\n/g, '\n').trim().slice(0, 1200);
    const snapshot = {
      checked_at: now,
      offline: false,
      latest_version: latest,
      release_name: String(d.name || `ClipVault v${latest}`),
      release_url: String(d.html_url || `${REPO_RELEASES_URL}/tag/v${latest}`),
      published_at: String(d.published_at || ''),
      release_notes: notes,
      assets,
    };
    store.setSetting('update_check_cache', JSON.stringify(snapshot));
    const hasUpdate = compareSemver(latest, APP_VERSION) > 0;
    return {
      ok: true,
      cached: false,
      offline: false,
      auto_push_enabled: autoPushEnabled,
      current_version: APP_VERSION,
      latest_version: latest,
      has_update: hasUpdate,
      should_prompt: hasUpdate && autoPushEnabled && dismissedVersion !== latest,
      dismissed_version: dismissedVersion,
      release_name: snapshot.release_name,
      release_url: snapshot.release_url,
      repo_url: REPO_URL,
      published_at: snapshot.published_at,
      release_notes: snapshot.release_notes,
      assets: snapshot.assets,
      checked_at: new Date(now).toISOString(),
    };
  } catch (err) {
    return {
      ok: false,
      cached: false,
      offline: true,
      auto_push_enabled: autoPushEnabled,
      error: String(err?.message || '网络不可达'),
      current_version: APP_VERSION,
      latest_version: cached?.latest_version || APP_VERSION,
      has_update: false,
      should_prompt: false,
      dismissed_version: dismissedVersion,
      release_name: cached?.release_name || '',
      release_url: cached?.release_url || REPO_RELEASES_URL,
      repo_url: REPO_URL,
      published_at: cached?.published_at || '',
      release_notes: cached?.release_notes || '',
      assets: Array.isArray(cached?.assets) ? cached.assets : [],
      checked_at: new Date(now).toISOString(),
    };
  }
}

function getFeedbackStatus() {
  const today = getBeijingDateString();
  const firstSeen = store.getSetting('usage_first_seen_at') || today;
  if (!store.getSetting('usage_first_seen_at')) store.setSetting('usage_first_seen_at', firstSeen);

  let daysArr = [];
  try { daysArr = JSON.parse(store.getSetting('usage_active_days') || '[]'); } catch {}
  if (!Array.isArray(daysArr)) daysArr = [];
  if (!daysArr.includes(today)) {
    daysArr.push(today);
    if (daysArr.length > 365) daysArr = daysArr.slice(-365);
    store.setSetting('usage_active_days', JSON.stringify(daysArr));
  }

  const openedCount = Number(store.getSetting('usage_opened_videos') || 0);
  const state = String(store.getSetting('star_prompt_state') || 'pending'); // pending | starred | snoozed
  const snoozeUntil = Number(store.getSetting('star_prompt_snooze_until') || 0);
  const lastRating = Number(store.getSetting('star_user_rating') || 0);
  const stats = store.getStats();
  const allActive = Number(stats?.counts?.all ?? 0);
  const demoCount = Number(stats?.counts?.demo ?? 0);
  const realVideoCount = Math.max(0, allActive - demoCount);

  const now = Date.now();
  const milestoneReached =
    (realVideoCount >= 12 && openedCount >= 3) ||
    (daysArr.length >= 3 && openedCount >= 2);
  const shouldPrompt =
    state !== 'starred' &&
    milestoneReached &&
    (state !== 'snoozed' || now >= snoozeUntil);

  return {
    ok: true,
    repo_url: REPO_URL,
    issues_new_url: REPO_ISSUES_NEW_URL,
    version: APP_VERSION,
    state,
    never_prompt_again: state === 'starred',
    should_prompt: shouldPrompt,
    milestone_reached: milestoneReached,
    rating: lastRating,
    real_item_count: realVideoCount,
    opened_videos: openedCount,
    days_used: Math.max(1, daysArr.length),
  };
}

function resolveDocPath(localRel, repoRel) {
  const localAbs = path.resolve(APP_ROOT, localRel);
  if (fs.existsSync(localAbs)) return localAbs;
  return path.resolve(APP_ROOT, repoRel);
}

const HOST = process.env.CLIPVAULT_HOST || '127.0.0.1';
const PORT = Number(process.env.CLIPVAULT_PORT || 4688);

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(MEDIA_DIR, { recursive: true });
fs.mkdirSync(AUTH_DIR, { recursive: true });
fs.mkdirSync(INBOX_DIR, { recursive: true });
fs.mkdirSync(PROCESSED_DIR, { recursive: true });
fs.mkdirSync(FAILED_DIR, { recursive: true });
writeActiveRuntimePointer({ app_root: APP_ROOT, data_dir: DATA_DIR, db_path: DB_PATH, config_path: CONFIG_MIRROR_PATH, port: PORT });

let store = createDatabase(DB_PATH, CONFIG_MIRROR_PATH);
const sseClients = new Set();
let liveProgress = {
  active: false,
  current: 0,
  total: 0,
  stage: '',
  current_title: '',
  updated_at: '',
};

function broadcast(eventName, payload) {
  const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try { res.write(frame); } catch { sseClients.delete(res); }
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
};

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function streamRequestToFile(req, destAbs, maxBytes) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(path.dirname(destAbs), { recursive: true });
    const ws = fs.createWriteStream(destAbs);
    let total = 0;
    let aborted = false;
    req.on('data', (chunk) => {
      if (aborted) return;
      total += chunk.length;
      if (total > maxBytes) {
        aborted = true;
        ws.destroy();
        try { if (fs.existsSync(destAbs)) fs.unlinkSync(destAbs); } catch {}
        reject(new Error(`上传文件超过大小上限（${Math.round(maxBytes / (1024 * 1024))} MB）`));
        req.destroy();
        return;
      }
      ws.write(chunk);
    });
    req.on('end', () => {
      if (aborted) return;
      ws.end(() => resolve(total));
    });
    req.on('error', (err) => {
      aborted = true;
      ws.destroy();
      try { if (fs.existsSync(destAbs)) fs.unlinkSync(destAbs); } catch {}
      reject(err);
    });
    ws.on('error', (err) => {
      aborted = true;
      req.destroy();
      reject(err);
    });
  });
}

function readBody(req, maxBytes = 10 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (c) => {
      total += c.length;
      if (total > maxBytes) { reject(new Error('请求体超过 10MB 限制')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function formatMarkdownExport(items) {
  const lines = [`# ClipVault 短视频知识导出（${getBeijingDateString()}）`, '', `共 ${items.length} 条记录`, ''];
  for (const it of items) {
    lines.push(`## ${it.title}`);
    const meta = [
      `平台：${it.platform}`,
      `穿透等级：${it.penetration_level}`,
      it.author ? `博主：@${it.author}` : '',
      `领域：${it.category}`,
      `体裁：${it.content_type}`,
      it.rating ? `含金量：${it.rating}/5` : '',
      it.collected_at ? `收藏：${it.collected_at}` : '',
    ].filter(Boolean);
    lines.push(meta.join(' | '));
    if (it.url) lines.push(`原视频：${it.url}`);
    lines.push('');
    if (it.tldr) lines.push(`> ${it.tldr}`, '');
    if (it.key_points.length) lines.push('**核心要点**', ...it.key_points.map((x) => `- ${x}`), '');
    if (it.steps.length) lines.push('**实操步骤**', ...it.steps.map((x, i) => `- [${it.checklist_done.includes(i) ? 'x' : ' '}] ${i + 1}. ${x}`), '');
    if (it.resources.length) lines.push('**提及资源**', ...it.resources.map((x) => `- ${x}`), '');
    if (it.user_notes) lines.push('**我的批注**', it.user_notes, '');
    if (it.transcript) lines.push('**逐字稿**', it.transcript, '');
    lines.push('---', '');
  }
  return lines.join('\n');
}

const processing = new Set();
const VALID_EXTS = new Set(['.json', '.md', '.txt']);

function scanInbox() {
  let entries;
  try { entries = fs.readdirSync(INBOX_DIR, { withFileTypes: true }); } catch { return; }
  for (const ent of entries) {
    if (!ent.isFile() || ent.name.startsWith('.') || ent.name.startsWith('_')) continue;
    if (!VALID_EXTS.has(path.extname(ent.name).toLowerCase())) continue;
    const fp = path.join(INBOX_DIR, ent.name);
    if (processing.has(fp)) continue;
    processing.add(fp);
    try {
      const content = fs.readFileSync(fp, 'utf8');
      if (!content.trim()) { processing.delete(fp); continue; }
      const { items } = parseClipInput(content);
      const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
      if (items.length > 0) {
        const res = store.importItems(items, 'inbox', `自动接收：${ent.name}`);
        fs.renameSync(fp, path.join(PROCESSED_DIR, `${stamp}_${ent.name}`));
        broadcast('vault_updated', { reason: 'inbox', filename: ent.name, ...res });
      } else {
        const dest = path.join(FAILED_DIR, `${stamp}_${ent.name}`);
        fs.renameSync(fp, dest);
        fs.writeFileSync(`${dest}.error.txt`, '未能解析出有效视频条目', 'utf8');
      }
    } catch (err) {
      try {
        const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
        const dest = path.join(FAILED_DIR, `${stamp}_${ent.name}`);
        if (fs.existsSync(fp)) fs.renameSync(fp, dest);
        fs.writeFileSync(`${dest}.error.txt`, String(err?.message || err), 'utf8');
      } catch {}
    } finally {
      processing.delete(fp);
    }
  }
}

const inboxTimer = setInterval(scanInbox, 2500);
inboxTimer.unref?.();

let watcher = null;
try { watcher = fs.watch(INBOX_DIR, () => setTimeout(scanInbox, 350)); } catch {}

let cachedDoctorReport = null;
let cachedDoctorAt = 0;

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || `${HOST}:${PORT}`}`);
  const pathname = urlObj.pathname;
  const method = req.method || 'GET';

  if (pathname.startsWith('/api/')) {
    const guard = isAllowedLocalRequest(req);
    if (!guard.ok) {
      return sendJson(res, 403, { ok: false, error: guard.reason });
    }
  }

  try {
    if (method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, {
        ok: true,
        service: 'clipvault',
        version: APP_VERSION,
        port: PORT,
        app_root: APP_ROOT,
        data_dir: DATA_DIR,
        data_dir_resolved_via: RUNTIME.resolvedVia,
        db_path: DB_PATH,
        config_path: CONFIG_MIRROR_PATH,
        catalog_index_path: store.catalogIndexPath,
        style_memory_path: store.styleMemoryMirrorPath,
        inbox_dir: INBOX_DIR,
        media_dir: MEDIA_DIR,
        pipeline_cli: path.join(__dirname, 'pipeline.mjs'),
        doctor_cli: path.join(__dirname, 'doctor.mjs'),
        search_cli: path.join(__dirname, 'search-cli.mjs'),
        mcp_server: path.resolve(APP_ROOT, 'src', 'mcp', 'mcp-server.mjs'),
        agent_bootstrap_path: resolveDocPath('docs/AGENT_BOOTSTRAP.md', '../AGENT_BOOTSTRAP.md'),
        agent_operations_path: resolveDocPath('docs/AGENT_OPERATIONS.md', '../docs/AGENT_OPERATIONS.md'),
        editorial_spec_path: resolveDocPath('docs/CARD_EDITORIAL_SPEC.md', '../docs/CARD_EDITORIAL_SPEC.md'),
        update_tutorial_path: resolveDocPath('docs/UPDATE_TUTORIAL_V3.1.md', '../docs/UPDATE_TUTORIAL_V3.1.md'),
        adapter_spec_path: path.resolve(__dirname, '../adapters/ADAPTER_SPEC.md'),
        fts_enabled: Boolean(store.ftsEnabled),
      });
    }

    if (method === 'GET' && pathname === '/api/doctor') {
      const refresh = urlObj.searchParams.get('refresh') === '1';
      if (!refresh && cachedDoctorReport && Date.now() - cachedDoctorAt < 5000) {
        return sendJson(res, 200, { ok: true, report: cachedDoctorReport });
      }
      const report = runDoctorCheck();
      cachedDoctorReport = report;
      cachedDoctorAt = Date.now();
      return sendJson(res, 200, { ok: true, report });
    }

    if (method === 'GET' && pathname === '/api/doctor/install-status') {
      return sendJson(res, 200, { ok: true, ...getInstallStatus() });
    }

    if (method === 'POST' && pathname === '/api/doctor/install') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const action = String(body.action || '').trim();
      if (!ALLOWED_ENV_ACTIONS.includes(action)) {
        return sendJson(res, 400, { ok: false, error: `不支持的安装动作: ${action}` });
      }
      const resJob = startInstallJob({
        action,
        appRoot: APP_ROOT,
        useMirror: body.use_mirror !== false,
        whisperModel: String(body.whisper_model || 'small'),
        onUpdate: (st) => {
          broadcast('doctor_install_updated', st);
          if (!st.running) {
            cachedDoctorReport = null;
            cachedDoctorAt = 0;
          }
        },
      });
      return sendJson(res, resJob.status || (resJob.ok ? 200 : 400), resJob);
    }

    if (method === 'GET' && pathname === '/api/sync/live-status') {
      const manifestPath = path.join(WORK_DIR, 'batches', 'manifest.json');
      let batchProgress = null;
      if (fs.existsSync(manifestPath)) {
        try {
          const mf = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
          const batches = Array.isArray(mf.batches) ? mf.batches : [];
          const completed = batches.filter((b) => b.status === 'completed').length;
          const total = Number(mf.total_batches || batches.length || 0);
          batchProgress = {
            created_at: mf.created_at || '',
            mode: mf.mode || 'incremental',
            total_items: Number(mf.total_items || 0),
            total_batches: total,
            completed_batches: completed,
            pending_batches: Math.max(0, total - completed),
            finalized: Boolean(mf.finalized || (total > 0 && completed >= total)),
          };
        } catch {}
      }
      const recentRuns = store.listPenetrationRuns(3);
      return sendJson(res, 200, {
        ok: true,
        progress: liveProgress,
        batch_progress: batchProgress,
        latest_run: recentRuns[0] || null,
        has_active_work: Boolean(
          liveProgress.active ||
          (batchProgress && !batchProgress.finalized && batchProgress.pending_batches > 0)
        ),
      });
    }

    if (method === 'GET' && pathname === '/api/progress') {
      return sendJson(res, 200, liveProgress);
    }
    if (method === 'POST' && pathname === '/api/progress') {
      const body = JSON.parse((await readBody(req)) || '{}');
      liveProgress = {
        active: Boolean(body.active),
        current: Number(body.current || 0),
        total: Number(body.total || 0),
        stage: String(body.stage || '').slice(0, 60),
        current_title: String(body.current_title || '').slice(0, 80),
        updated_at: new Date().toISOString(),
      };
      broadcast('penetration_progress', liveProgress);
      return sendJson(res, 200, liveProgress);
    }

    if (method === 'GET' && pathname === '/api/style-memory') {
      return sendJson(res, 200, { ...store.getStyleMemory(), path: store.styleMemoryMirrorPath });
    }
    if (method === 'POST' && pathname === '/api/style-memory/rules') {
      const body = JSON.parse((await readBody(req)) || '{}');
      return sendJson(res, 200, store.addStyleRule(body.rule || ''));
    }
    if (method === 'POST' && pathname === '/api/style-memory/clear') {
      return sendJson(res, 200, store.clearStyleMemory());
    }
    const delRuleMatch = pathname.match(/^\/api\/style-memory\/rules\/(\d+)$/);
    if (method === 'DELETE' && delRuleMatch) {
      return sendJson(res, 200, store.deleteStyleRule(Number(delRuleMatch[1])));
    }
    const delExMatch = pathname.match(/^\/api\/style-memory\/examples\/(\d+)$/);
    if (method === 'DELETE' && delExMatch) {
      return sendJson(res, 200, store.deleteStyleExample(Number(delExMatch[1])));
    }

    if (method === 'GET' && pathname === '/api/catalog-index') {
      store.syncCatalogIndex();
      return sendJson(res, 200, {
        path: store.catalogIndexPath,
        search_cli: path.join(__dirname, 'search-cli.mjs'),
        mcp_server: path.resolve(APP_ROOT, 'src', 'mcp', 'mcp-server.mjs'),
      });
    }

    if (method === 'GET' && pathname === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
      if (liveProgress.active) {
        res.write(`event: penetration_progress\ndata: ${JSON.stringify(liveProgress)}\n\n`);
      }
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      return;
    }

    const serveRangedMedia = (baseDir, relEncoded) => {
      const decoded = safeDecodeUri(relEncoded);
      if (decoded === null) return sendJson(res, 400, { error: '无效的媒体路径编码' });
      const rel = decoded.replace(/^\/+/, '');
      const resolved = path.resolve(baseDir, rel);
      if (!isInsideDir(resolved, baseDir) || !fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
        return sendJson(res, 404, { error: '媒体文件不存在' });
      }
      const stat = fs.statSync(resolved);
      const mime = MIME[path.extname(resolved).toLowerCase()] || 'application/octet-stream';
      const range = req.headers.range;
      if (range && stat.size > 0) {
        const match = range.match(/bytes=(\d+)-(\d*)/);
        if (match) {
          const rawStart = Number(match[1]);
          const rawEnd = match[2] ? Number(match[2]) : stat.size - 1;
          if (!Number.isFinite(rawStart) || rawStart >= stat.size) {
            res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` });
            res.end();
            return;
          }
          const start = Math.max(0, rawStart);
          const end = Math.min(stat.size - 1, Math.max(start, Number.isFinite(rawEnd) ? rawEnd : stat.size - 1));
          res.writeHead(206, {
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': end - start + 1,
            'Content-Type': mime,
            'Cache-Control': 'public, max-age=3600',
          });
          fs.createReadStream(resolved, { start, end }).pipe(res);
          return;
        }
      }
      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': stat.size,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=3600',
      });
      fs.createReadStream(resolved).pipe(res);
    };

    // Serve local keyframe images & optional saved MP4 videos safely (with HTTP Range for instant seeking!)
    if (method === 'GET' && pathname.startsWith('/api/media/')) {
      return serveRangedMedia(MEDIA_DIR, pathname.slice('/api/media/'.length));
    }

    // Serve built-in showcase demo video & keyframes safely (with HTTP Range 206 streaming!)
    if (method === 'GET' && pathname.startsWith('/api/demo-assets/')) {
      return serveRangedMedia(DEMO_ASSETS_DIR, pathname.slice('/api/demo-assets/'.length));
    }

    // Serve permanent Personal Distillery quoted keyframe assets safely (independent of deletable video media!)
    if (method === 'GET' && pathname.startsWith('/api/distillery-assets/')) {
      return serveRangedMedia(DISTILLERY_ASSETS_DIR, pathname.slice('/api/distillery-assets/'.length));
    }

    // Master preferences config (read by UI & external Agents)
    if (method === 'GET' && pathname === '/api/config') {
      return sendJson(res, 200, store.getConfig());
    }
    if (method === 'PUT' && pathname === '/api/config') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const saved = store.saveConfig(body);
      broadcast('config_updated', saved);
      return sendJson(res, 200, saved);
    }

    // Schedule status & catch-up check
    if (method === 'GET' && pathname === '/api/schedule') {
      return sendJson(res, 200, evaluateScheduleStatus(store));
    }

    // Penetration run reports
    if (method === 'GET' && pathname === '/api/runs') {
      return sendJson(res, 200, { runs: store.listPenetrationRuns(20) });
    }
    if (method === 'POST' && pathname === '/api/runs') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const id = store.recordPenetrationRun(body, 0);
      broadcast('vault_updated', { reason: 'run_recorded', run_id: id });
      return sendJson(res, 200, { ok: true, id });
    }

    if (method === 'GET' && pathname === '/api/adapters') {
      const accounts = new Map(store.getPlatforms().map((p) => [p.platform, p]));
      const adapters = listAdapters().map((ad) => {
        const authFile = path.join(AUTH_DIR, `${ad.id}_cookies.json`);
        const hasAuthFile = fs.existsSync(authFile) && fs.statSync(authFile).size > 20;
        const acc = accounts.get(ad.id);
        let extraMeta = {};
        if (ad.id === 'channels') {
          let inboxMp4Count = 0;
          try {
            inboxMp4Count = fs.readdirSync(CHANNELS_INBOX_DIR).filter((f) => /\.(mp4|mov|mkv|webm)$/i.test(f)).length;
          } catch {}
          extraMeta = {
            channels_inbox_dir: CHANNELS_INBOX_DIR,
            channels_inbox_count: inboxMp4Count,
          };
        }
        return {
          id: ad.id,
          name: ad.name || ad.id,
          short: ad.short || ad.name || ad.id,
          description: ad.description || '',
          specialty_tags: Array.isArray(ad.specialty_tags) ? ad.specialty_tags : [],
          auth_mode: ad.auth_mode || 'cookie_window',
          capabilities: ad.capabilities || {},
          scopes: ad.scopes || ['favorite', 'like'],
          login_url: ad.login_url || '',
          auth_file_exists: hasAuthFile,
          connected: Boolean(acc?.connected || hasAuthFile || (ad.id === 'channels' && true)),
          account_label:
            acc?.account_label ||
            (hasAuthFile
              ? '已保存登录态'
              : ad.id === 'channels'
                ? '本地直通就绪（可选扫码视频号助手）'
                : ''),
          last_sync_at: acc?.last_sync_at || '',
          last_sync_status: acc?.last_sync_status || 'idle',
          last_sync_message: acc?.last_sync_message || '',
          ...extraMeta,
        };
      });
      return sendJson(res, 200, {
        adapters,
        channels_inbox_dir: CHANNELS_INBOX_DIR,
        adapter_spec_path: path.resolve(__dirname, '../adapters/ADAPTER_SPEC.md'),
      });
    }

    const markConnMatch = pathname.match(/^\/api\/adapters\/([a-z0-9_-]{2,24})\/mark-connected$/);
    if (method === 'POST' && markConnMatch) {
      const platformId = markConnMatch[1];
      const ad = getAdapter(platformId);
      const body = JSON.parse((await readBody(req)) || '{}');
      const connected = body.connected !== false;
      store.updatePlatformAccount(platformId, {
        display_name: ad?.name || platformId,
        connected,
        account_label: String(body.account_label || (connected ? `${ad?.short || platformId}已登录` : '')),
        last_sync_status: connected ? 'connected' : 'auth_expired',
        last_sync_message: String(body.message || (connected ? '已保存登录态' : '未登录')),
      });
      broadcast('vault_updated', { reason: 'adapter_login', platform: platformId, connected });
      return sendJson(res, 200, { ok: true, platform: platformId, connected });
    }

    const adapterActionMatch = pathname.match(/^\/api\/adapters\/([a-z0-9_-]{2,24})\/(check-auth|login)$/);
    if (method === 'POST' && adapterActionMatch) {
      const [, platformId, action] = adapterActionMatch;
      const ad = getAdapter(platformId);
      if (!ad) return sendJson(res, 404, { ok: false, error: `未找到平台 "${platformId}" 的适配器` });
      const authFile = path.join(AUTH_DIR, `${platformId}_cookies.json`);
      const timeoutMs = action === 'login' ? 210_000 : 45_000;
      const result = await runAdapter(platformId, ['--action', action, '--auth-file', authFile], timeoutMs);
      const connected = Boolean(result.ok && result.connected !== false);
      store.updatePlatformAccount(platformId, {
        display_name: ad.name || platformId,
        connected,
        account_label: result.account_label || (connected ? `${ad.short || ad.name}已登录` : ''),
        last_sync_status: connected ? 'connected' : (result.status || 'auth_expired'),
        last_sync_message: result.reason || (connected ? '登录态验证通过' : '登录态失效'),
      });
      broadcast('vault_updated', { reason: `adapter_${action}`, platform: platformId, connected });
      return sendJson(res, 200, { ...result, platform: platformId, connected });
    }

    if (method === 'GET' && pathname === '/api/integration') {
      const cfg = store.getConfig();
      const platLabel = cfg.platforms.join(' / ');
      const scopeLabel = cfg.scopes.map((s) => (s === 'favorite' ? '收藏' : '喜爱')).join(' + ');
      const storageMaxGb = cfg.storage?.max_limit_gb || 10;
      const pipelinePath = path.join(__dirname, 'pipeline.mjs');
      const doctorPath = path.join(__dirname, 'doctor.mjs');
      const mcpPath = path.resolve(APP_ROOT, 'src', 'mcp', 'mcp-server.mjs');
      const agentBootstrapPath = resolveDocPath('docs/AGENT_BOOTSTRAP.md', '../AGENT_BOOTSTRAP.md');
      const agentOperationsPath = resolveDocPath('docs/AGENT_OPERATIONS.md', '../docs/AGENT_OPERATIONS.md');
      const editorialSpecPath = resolveDocPath('docs/CARD_EDITORIAL_SPEC.md', '../docs/CARD_EDITORIAL_SPEC.md');
      const adapterSpecPath = path.resolve(__dirname, '../adapters/ADAPTER_SPEC.md');
      return sendJson(res, 200, {
        config_path: CONFIG_MIRROR_PATH,
        inbox_dir: INBOX_DIR,
        media_dir: MEDIA_DIR,
        distillery_dir: DISTILLERY_DIR,
        catalog_index_path: store.catalogIndexPath,
        style_memory_path: store.styleMemoryMirrorPath,
        pipeline_cli: pipelinePath,
        search_cli: path.join(__dirname, 'search-cli.mjs'),
        mcp_server: mcpPath,
        agent_bootstrap_path: agentBootstrapPath,
        agent_operations_path: agentOperationsPath,
        editorial_spec_path: editorialSpecPath,
        adapter_spec_path: adapterSpecPath,
        cli_command: `node "${pipelinePath}" plan && node "${pipelinePath}" prepare --batch-size 3 && node "${pipelinePath}" next-batch && node "${pipelinePath}" commit "<batch_summaries.json>" --batch 1`,
        api_endpoint: `http://${HOST}:${PORT}/api/import`,
        agent_prompt: `你是主人 ClipVault ${APP_VERSION} 多平台短视频知识库、「复利视频工作站」与「AI 剪辑工作流」的全权专属管家（日常多平台穿透、保证新视频全部可播、时长校验与失败自动补录、历史缺失热评补齐、关键帧按需定点重抽、重点博主追更、复利工作站对标拆解、整库备份提醒、配置与存储上限调整、以及对接下游 AI 剪辑工具出片全部由你负责；对主人永远用自然大白话，严禁吐出 JSON/SQLite/CLI/sec_uid 等技术词；主人不会装环境或拿不准怎么用时，由你全权代劳并提醒主人随时直接问你）。\n\n支持豆包 / 腾讯 WorkBuddy / Codex / Claude / DeepSeek / Antigravity 等任意 Agent，原生专精支持 6 大平台：抖音（douyin）、微信视频号（channels，本地零风控 MP4 直投）、哔哩哔哩（bilibili，官方/AI 字幕秒转 L4 + 1080P）、小红书（xiaohongshu，图文幻灯片+无水印视频双模）、快手（kuaishou，GraphQL 收藏/热评/无水印原片）、YouTube（youtube，官方/自动中英字幕秒转 + 原生章节 + 稍后观看/点赞）。\n\n【v3.2 核心亮点与双域强隔离铁律】\n1. 「复利视频工作站」中的对标博主（role=benchmark）与对标视频（workspace_scope=benchmark）必须严格隔离在工作站内，绝对禁止混入主知识库或重点关注博主专区！\n2. 主人的「个人知识沉淀池」（${DISTILLERY_DIR}）属于永久个人精华资产，只允许你通过只读 MCP 工具 clipvault_distillery_search 检索参考，严禁未经主人确认修改或删除任何沉淀笔记！\n3. 已内置 FTS5 全文检索（命中 [MM:SS] 精准跳播）、批量多选瘦身（释放大视频保留笔记）、整库 ZIP 安全备份（严剔 Cookie）与静默补齐缺失热评。\n\n请严格按「分批强制注入 + 硬门禁质检」流水线干活（详细规范见 ${agentBootstrapPath} 与 ${agentOperationsPath}）：\n1. 先自检：node "${doctorPath}" --json（如有未装依赖自动装好；若未登录对应平台则提醒主人扫码一次，视频号则提醒把 MP4 放进 channels_inbox 或界面直接拖入）。\n2. 生成计划：node "${pipelinePath}" plan（当前配置：平台 ${platLabel}，范围 ${scopeLabel}，首次优选 Top ${cfg.initial_top_n}，之后新增全量穿透；同时检查「重点关注博主」：近 1 年内 15 个历史精品由你结合主人记忆挑选 + 最近 48 小时新作全收；检查 compound_benchmark_summary 里「复利视频工作站」排期/立即拆解的对标任务；若 repair_queue_summary 显示有下载失败/时长错配/弱关键帧/缺热评视频，顺手执行 node "${pipelinePath}" repair 或 MCP clipvault_repair_queue 自动补录）。\n3. 准备素材并自动切分为小批次（每批 3 条防止偷懒与上下文遗忘）：node "${pipelinePath}" prepare --ids <video_key列表> --batch-size 3（B站/YouTube 有官方字幕时自动免 Whisper 提速 10× 升 L4；引擎内置 ffprobe 时长防错片校验、PySceneDetect 5 信号智能抽帧、H.264 视觉无损精压缓存与 ${storageMaxGb}G 存储守护）。\n4. 逐批领活、逐批提交（服务端硬门禁校验，不达标会被自动拒收打回！）：\n   - 执行 node "${pipelinePath}" next-batch（或 MCP clipvault_next_batch）领取当前 1 批（≤3 条）素材与内联红线契约；\n   - 若你读完逐字稿发现自动关键帧没截到真正重要的演示/代码/结论时刻，可随时调用 node "${pipelinePath}" extract-frames --id <ID> --timestamps "00:18,00:54,..."（或 MCP clipvault_extract_frames）亲自定点抽取最清晰无糊帧并更新封面；\n   - 严格按该批内联要求与主人风格记忆（${store.styleMemoryMirrorPath}）产出本批 summaries JSON，执行 node "${pipelinePath}" commit "<batch_summaries.json>" --batch <批号>（若返回 rejected: true 必须按 violations 逐条修到通过），循环直到全部批次完成。\n5. 处理「复利视频工作站」对标拆解队列：调用 node "${pipelinePath}" compound-list（或 MCP clipvault_compound_list），对每个待拆解对标视频完成「黄金3秒钩子 + 5段节奏切片 + 爆款成因 + 评论选题 + 一键复刻脚本骨架」，再通过 node "${pipelinePath}" compound-commit <file.json> 或 MCP clipvault_compound_commit 提交。\n6. 下游 AI 剪辑工具联动：当主人说想把拆解脚本或沉淀笔记剪成成片时，可主动承接「豆包 / Codex 本机自动剪辑（FFmpeg / Python / Remotion / 字幕合成）」，或引导主人接入第三方开源工具如「阿杜导演」（github.com/adunext/adudir-open / .motion / MEP）或剪映草稿。\n7. 全部入库后用简短大白话汇报「主库成功条数、各平台分布、复利工作站拆解条数、本地可播放条数、当前总占用空间」，并提醒主人把当前对话置顶、以后查收藏/查沉淀笔记/加重点博主/把视频丢进复利工作站拆解/一键剪成片/改定时或空间上限/不懂装环境直接对你开口就行。\n\n全权维护指令：next-batch / extract-frames / repair / compound-list / compound-commit / creators / follow / unfollow / config / cache-video / storage（也可直接通过 19 工具 MCP Server：${mcpPath} 操作）。`,
      });
    }

    if (method === 'GET' && pathname === '/api/creators') {
      return sendJson(res, 200, { creators: store.listFollowedCreators() });
    }
    if (method === 'POST' && pathname === '/api/creators') {
      const body = JSON.parse((await readBody(req)) || '{}');
      let payload = { ...body };
      const platformId = String(body.platform || 'douyin').trim().toLowerCase();
      // If user pasted a creator URL (or sec_uid without nickname) and requested resolve, probe live profile cleanly
      if (body.resolve && (body.profile_url || body.sec_uid)) {
        const authFile = path.join(AUTH_DIR, `${platformId}_cookies.json`);
        const args = ['--action', 'creator-catalog', '--auth-file', authFile, '--max-items', '5', '--max-scrolls', '1'];
        if (body.profile_url) args.push('--creator-url', String(body.profile_url));
        if (body.sec_uid) args.push('--sec-uid', String(body.sec_uid));
        const probe = await runAdapter(platformId, args, 75_000);
        if (probe.creator && (probe.creator.nickname || probe.creator.sec_uid)) {
          payload = {
            ...payload,
            sec_uid: probe.creator.sec_uid || payload.sec_uid,
            nickname: probe.creator.nickname || payload.nickname,
            avatar_url: probe.creator.avatar_url || payload.avatar_url,
            profile_url: probe.creator.profile_url || payload.profile_url,
            signature: probe.creator.signature || payload.signature,
            follower_count: probe.creator.follower_count || payload.follower_count,
          };
        }
      }
      const created = store.upsertFollowedCreator(payload);
      if (!created) return sendJson(res, 400, { ok: false, error: '请提供博主名称或抖音主页链接' });
      broadcast('vault_updated', { reason: 'creator_added', creator_id: created.id });

      // Non-blocking background auto-resolve if profile/sec_uid is still missing and platform auth cookie exists
      const authFileBg = path.join(AUTH_DIR, `${platformId}_cookies.json`);
      if (!created.sec_uid && !created.profile_url && created.nickname && fs.existsSync(authFileBg)) {
        const knownUrls = store.findKnownVideoUrlsByAuthor(created.nickname, platformId, 3);
        const rArgs = ['--action', 'resolve-creator', '--auth-file', authFileBg, '--nickname', created.nickname];
        if (knownUrls.length > 0) rArgs.push('--video-url', knownUrls.join(','));
        runAdapter(platformId, rArgs, 160_000)
          .then((rRes) => {
            if (rRes?.ok && rRes.resolved && rRes.creator?.sec_uid) {
              store.upsertFollowedCreator({
                platform: platformId,
                sec_uid: rRes.creator.sec_uid,
                nickname: rRes.creator.nickname || created.nickname,
                avatar_url: rRes.creator.avatar_url || created.avatar_url,
                profile_url: rRes.creator.profile_url || '',
                signature: rRes.creator.signature || created.signature,
                follower_count: rRes.creator.follower_count || created.follower_count,
                initial_top_n: created.initial_top_n,
                history_days: created.history_days,
                recent_hours: created.recent_hours,
              });
              broadcast('vault_updated', { reason: 'creator_resolved', creator_id: created.id });
            }
          })
          .catch(() => {});
      }

      return sendJson(res, 200, { ok: true, creator: created });
    }
    const creatorDelMatch = pathname.match(/^\/api\/creators\/(\d+)$/);
    if (method === 'DELETE' && creatorDelMatch) {
      const ok = store.removeFollowedCreator(Number(creatorDelMatch[1]));
      if (ok) broadcast('vault_updated', { reason: 'creator_removed' });
      return ok ? sendJson(res, 200, { ok: true }) : sendJson(res, 404, { error: '博主不存在' });
    }
    if (method === 'GET' && pathname === '/api/creator-zone') {
      const filters = Object.fromEntries(urlObj.searchParams.entries());
      return sendJson(res, 200, store.listCreatorZoneItems(filters));
    }

    // ==================== v3.0 COMPOUND VIDEO STUDIO (复利视频工作站 · 严格域隔离) ====================
    const runLocalDeconstructJob = async (itemId, taskId = 0) => {
      const target = store.getItemById(itemId);
      if (!target) return null;
      const safeFolder = String(target.video_key || `bench_${itemId}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
      const itemMediaDir = path.join(MEDIA_DIR, safeFolder);
      fs.mkdirSync(itemMediaDir, { recursive: true });

      const setTaskProgress = (text, status = 'running') => {
        if (taskId > 0) store.updateCompoundTask(taskId, { status, progress_text: text });
      };

      try {
        store.saveVideoDeconstruct(itemId, null, { status: 'running' });
        broadcast('vault_updated', { reason: 'compound_running', id: itemId });

        let working = store.getItemById(itemId);
        let localVideoAbs = '';
        if (working?.local_video_path?.startsWith('/api/media/')) {
          const rel = working.local_video_path.replace(/^\/api\/media\//, '').replace(/^\/+/, '');
          const candidate = path.resolve(MEDIA_DIR, rel);
          if (isInsideDir(candidate, MEDIA_DIR) && fs.existsSync(candidate) && fs.statSync(candidate).size > 10_000) {
            localVideoAbs = candidate;
          }
        }

        // Step 1: If missing local video and URL exists, fetch via platform-specialized adapter!
        if (!localVideoAbs && working?.url) {
          const plat = String(working.platform || 'douyin').toLowerCase();
          const ad = getAdapter(plat);
          if (ad) {
            setTaskProgress(`正在通过 ${ad.name} 专精接口拉取原视频与热评...`);
            const authFile = path.join(AUTH_DIR, `${plat}_cookies.json`);
            const tmpDir = path.join(WORK_DIR, 'tmp_videos');
            fs.mkdirSync(tmpDir, { recursive: true });
            const tmpMp4 = path.join(tmpDir, `bench_${itemId}_${Date.now()}.mp4`);
            const tmpMeta = path.join(tmpDir, `bench_${itemId}_${Date.now()}_meta.json`);
            const vidPart = String(working.video_key || '').includes(':') ? String(working.video_key).split(':').slice(1).join(':') : '';
            try {
              const dlRes = await runAdapter(
                plat,
                ['--action', 'download', '--auth-file', authFile, '--video-id', vidPart, '--url', working.url, '--out', tmpMp4, '--out-meta', tmpMeta],
                150_000
              );
              let extraTranscript = '';
              let extraComments = [];
              let extraTitle = '';
              let extraAuthor = '';
              if (fs.existsSync(tmpMeta)) {
                try {
                  const metaJson = JSON.parse(fs.readFileSync(tmpMeta, 'utf8'));
                  if (metaJson.subtitle_transcript) extraTranscript = String(metaJson.subtitle_transcript);
                  if (Array.isArray(metaJson.top_comments)) extraComments = metaJson.top_comments;
                  if (metaJson.title && (!working.title || working.title.startsWith('待拆解'))) extraTitle = String(metaJson.title);
                  if (metaJson.author && !working.author) extraAuthor = String(metaJson.author);
                } catch {}
              }
              if (dlRes.ok && fs.existsSync(tmpMp4) && fs.statSync(tmpMp4).size > 10_000) {
                const destAbs = path.join(itemMediaDir, 'video.mp4');
                const cfg = store.getConfig();
                const preset = cfg.storage?.video_codec_preset && cfg.storage.video_codec_preset !== 'off' ? cfg.storage.video_codec_preset : 'h264_balanced';
                const comp = await compressVideoForCache(tmpMp4, destAbs, preset);
                if (comp.ok && fs.existsSync(destAbs)) {
                  localVideoAbs = destAbs;
                  const metaPatch = {
                    local_video_path: `/api/media/${safeFolder}/video.mp4`,
                    ...(Number(dlRes.actual_duration_sec) > 0 ? { duration: normalizeDuration(Number(dlRes.actual_duration_sec)) } : {}),
                  };
                  store.updateVideoMediaMeta(itemId, metaPatch);
                }
              }
              if (extraTranscript || extraComments.length || extraTitle || extraAuthor) {
                const curItem = store.getItemById(itemId);
                store.importItems(
                  [
                    {
                      ...curItem,
                      title: extraTitle || curItem.title,
                      author: extraAuthor || curItem.author,
                      transcript: extraTranscript || curItem.transcript,
                      comments: extraComments.length ? extraComments : curItem.comments,
                      workspace_scope: 'benchmark',
                    },
                  ],
                  'compound',
                  '对标视频元数据与字幕补全'
                );
              }
            } finally {
              try { if (fs.existsSync(tmpMp4)) fs.unlinkSync(tmpMp4); } catch {}
              try { if (fs.existsSync(tmpMeta)) fs.unlinkSync(tmpMeta); } catch {}
            }
          }
        }

        working = store.getItemById(itemId);
        // Step 2: If we have local MP4 and lack keyframes or transcript, run local Whisper + PySceneDetect!
        const needLocalPenetrate =
          localVideoAbs &&
          fs.existsSync(PENETRATE_PY) &&
          ((!working.transcript || working.transcript.length < 25) || !Array.isArray(working.keyframes) || working.keyframes.length === 0);
        if (needLocalPenetrate) {
          setTaskProgress('正在执行本地语音转写与多信号关键帧抽取...');
          const py = resolvePythonBin();
          const cfg = store.getConfig();
          const penArgs = [
            ...py.prefixArgs,
            PENETRATE_PY,
            '--video', localVideoAbs,
            '--out-dir', itemMediaDir,
            '--max-frames', String(cfg.penetration?.max_keyframes || 0),
            '--whisper-model', String(cfg.penetration?.whisper_model || 'small'),
          ];
          if (working.transcript && working.transcript.length >= 25) penArgs.push('--skip-whisper');
          const penRes = await new Promise((resolve) => {
            execFile(
              py.bin,
              penArgs,
              { encoding: 'utf8', maxBuffer: 15 * 1024 * 1024, timeout: 240_000, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } },
              (_err, stdout) => {
                const lines = String(stdout || '').trim().split(/\r?\n/).filter(Boolean);
                for (let i = lines.length - 1; i >= 0; i--) {
                  try { resolve(JSON.parse(lines[i])); return; } catch {}
                }
                resolve(null);
              }
            );
          });
          if (penRes && penRes.ok) {
            const relFrames = (Array.isArray(penRes.keyframes) ? penRes.keyframes : [])
              .map((kf) => {
                const fname = path.basename(String(kf.path || kf.src || ''));
                if (!fname) return null;
                return { timestamp: kf.timestamp || '', src: `/api/media/${safeFolder}/${fname}`, caption: kf.caption || '' };
              })
              .filter(Boolean);
            const coverRel = relFrames[0]?.src || working.cover_url;
            const sheetRel = penRes.contact_sheet ? `/api/media/${safeFolder}/${path.basename(penRes.contact_sheet)}` : working.contact_sheet_path;
            store.updateVideoMediaMeta(itemId, {
              ...(relFrames.length ? { keyframes: relFrames } : {}),
              ...(coverRel ? { cover_url: coverRel } : {}),
              ...(sheetRel ? { contact_sheet_path: sheetRel } : {}),
              ...(Number(penRes.duration_sec) > 0 ? { duration: normalizeDuration(Number(penRes.duration_sec)) } : {}),
              penetration_level: penRes.transcript && relFrames.length ? 'L4' : penRes.transcript ? 'L3' : relFrames.length ? 'L2' : working.penetration_level,
            });
            if (penRes.transcript && (!working.transcript || working.transcript.length < 25)) {
              const curItem = store.getItemById(itemId);
              store.importItems([{ ...curItem, transcript: String(penRes.transcript), workspace_scope: 'benchmark' }], 'compound', '本地转写补全');
            }
          }
        }

        // Step 3: Build deterministic viral breakdown from REAL transcript/key_points/comments!
        setTaskProgress('正在生成黄金钩子、叙事节奏与二创骨架...');
        working = store.getItemById(itemId);
        const deconstruct = buildBaselineDeconstruct(working);
        const finalItem = store.saveVideoDeconstruct(itemId, deconstruct, { status: 'done' });
        broadcast('vault_updated', { reason: 'compound_deconstructed', id: itemId, touched_ids: [itemId] });
        return finalItem;
      } catch (err) {
        if (taskId > 0) {
          store.updateCompoundTask(taskId, {
            status: 'failed',
            progress_text: '本地拆解遇到阻塞，已保留在工作台供 Agent 继续接管',
            error_detail: String(err?.message || err),
          });
        }
        store.saveVideoDeconstruct(itemId, null, { status: 'queued_now' });
        broadcast('vault_updated', { reason: 'compound_failed', id: itemId });
        return store.getItemById(itemId);
      }
    };

    if (method === 'GET' && pathname === '/api/compound/overview') {
      const filters = Object.fromEntries(urlObj.searchParams.entries());
      return sendJson(res, 200, store.getCompoundStudioOverview(filters));
    }

    if (method === 'GET' && pathname === '/api/compound/candidates') {
      const vaultVideos = store
        .listItems({ workspace_scope: 'vault', status: 'all', sort: 'collected_desc' })
        .filter((v) => !v.is_demo)
        .map((v) => ({
          id: v.id,
          video_key: v.video_key,
          platform: v.platform,
          title: v.title,
          author: v.author,
          cover_url: v.cover_url,
          duration: v.duration,
          digg_count: v.digg_count,
          penetration_level: v.penetration_level,
          collected_at: v.collected_at,
          local_video_path: v.local_video_path,
        }));
      const vaultCreators = store.listFollowedCreators('follow');
      const authorCounts = new Map();
      for (const v of vaultVideos) {
        if (!v.author) continue;
        const key = `${v.platform}:${v.author.toLowerCase()}`;
        const prev = authorCounts.get(key) || { platform: v.platform, nickname: v.author, video_count: 0, sample_cover: v.cover_url };
        prev.video_count += 1;
        if (!prev.sample_cover && v.cover_url) prev.sample_cover = v.cover_url;
        authorCounts.set(key, prev);
      }
      return sendJson(res, 200, {
        vault_creators: vaultCreators,
        vault_authors: [...authorCounts.values()].sort((a, b) => b.video_count - a.video_count).slice(0, 40),
        vault_videos: vaultVideos.slice(0, 120),
      });
    }

    if (method === 'POST' && pathname === '/api/compound/creators') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const platformId = String(body.platform || detectPlatform('', body.profile_url || '') || 'douyin').trim().toLowerCase();
      const mode = body.benchmark_schedule === 'now' || body.mode === 'now' ? 'now' : 'next';
      const created = store.upsertFollowedCreator({
        ...body,
        platform: platformId,
        role: 'benchmark',
        benchmark_schedule: mode,
        migrate_existing_videos: body.migrate_existing_videos !== false,
      });
      if (!created) return sendJson(res, 400, { ok: false, error: '请提供对标博主名称或主页链接' });

      const task = store.enqueueCompoundTask({
        target_type: 'creator',
        target_id: created.id,
        platform: created.platform,
        title: `对标博主 @${created.nickname}`,
        url: created.profile_url || '',
        author: created.nickname,
        mode,
      });

      // If mode === 'now' and migrated videos already exist in benchmark scope, kick off immediate baseline deconstruct for top 3!
      if (mode === 'now') {
        const benchItems = store
          .listItems({ workspace_scope: 'benchmark', status: 'all' })
          .filter(
            (v) =>
              v.deconstruct_status !== 'done' &&
              ((created.sec_uid && v.author_sec_uid === created.sec_uid) ||
                (created.nickname && v.author.toLowerCase() === created.nickname.toLowerCase()))
          )
          .slice(0, 3);
        if (benchItems.length > 0) {
          void (async () => {
            for (const bi of benchItems) {
              await runLocalDeconstructJob(bi.id, 0);
            }
            store.updateCompoundTask(task.id, {
              status: 'done',
              progress_text: `已完成 @${created.nickname} 现有 ${benchItems.length} 条视频首版拆解`,
              result_summary: `已隔离迁移并拆解 ${benchItems.length} 条`,
            });
            broadcast('vault_updated', { reason: 'compound_creator_ready', creator_id: created.id });
          })();
        }
      }

      broadcast('vault_updated', { reason: 'compound_creator_added', creator_id: created.id });
      return sendJson(res, 200, { ok: true, creator: created, task });
    }

    const benchCreatorDelMatch = pathname.match(/^\/api\/compound\/creators\/(\d+)$/);
    if (method === 'DELETE' && benchCreatorDelMatch) {
      const restore = urlObj.searchParams.get('restore') === '1' || urlObj.searchParams.get('restore') === 'true';
      const ok = store.removeFollowedCreator(Number(benchCreatorDelMatch[1]), { restoreVideosToVault: restore });
      if (ok) broadcast('vault_updated', { reason: 'compound_creator_removed' });
      return ok ? sendJson(res, 200, { ok: true }) : sendJson(res, 404, { error: '对标博主不存在' });
    }

    if (method === 'POST' && pathname === '/api/compound/videos/move') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const ids = Array.isArray(body.ids) ? body.ids : body.id ? [body.id] : [];
      const scope = body.scope === 'vault' ? 'vault' : 'benchmark';
      const mode = body.mode === 'now' ? 'now' : 'next';
      if (!ids.length) return sendJson(res, 400, { ok: false, error: '请至少选择 1 条视频' });

      const moved = store.setVideoWorkspaceScope(ids, scope, {
        deconstruct_status: scope === 'benchmark' ? (mode === 'now' ? 'queued_now' : 'queued_next') : 'none',
        benchmark_niche: body.benchmark_niche || '',
        benchmark_note: body.benchmark_note,
        force_requeue: Boolean(body.force_requeue),
      });

      const tasks = [];
      if (scope === 'benchmark') {
        for (const it of moved) {
          if (it.deconstruct_status === 'done' && !body.force_requeue) continue;
          const t = store.enqueueCompoundTask({
            target_type: 'video',
            target_id: it.id,
            video_key: it.video_key,
            platform: it.platform,
            title: it.title,
            url: it.url,
            author: it.author,
            mode,
          });
          tasks.push(t);
          if (mode === 'now') {
            // If item already has rich transcript/key_points, run synchronously so UI gets instant breakdown!
            if ((it.transcript && it.transcript.length >= 25) || (Array.isArray(it.key_points) && it.key_points.length >= 2)) {
              const dec = buildBaselineDeconstruct(it);
              store.saveVideoDeconstruct(it.id, dec, { status: 'done' });
            } else {
              void runLocalDeconstructJob(it.id, t.id);
            }
          }
        }
      }

      broadcast('vault_updated', { reason: 'compound_videos_moved', scope, count: moved.length });
      return sendJson(res, 200, {
        ok: true,
        scope,
        mode,
        moved_count: moved.length,
        items: moved.map((m) => store.getItemById(m.id)),
        tasks,
      });
    }

    if (method === 'POST' && pathname === '/api/compound/videos/add-url') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const rawUrl = String(body.url || '').trim();
      const platform = String(body.platform || detectPlatform('', rawUrl) || 'douyin').trim().toLowerCase();
      const mode = body.mode === 'now' ? 'now' : 'next';
      const title = String(body.title || '').trim() || `待拆解对标视频（${platform}）`;
      const author = String(body.author || '').trim();
      if (!rawUrl && !body.title) return sendJson(res, 400, { ok: false, error: '请粘贴视频链接或填写标题' });

      const vKey = computeVideoKey(platform, rawUrl, author, title);
      const importRes = store.importItems(
        [
          {
            video_key: vKey,
            platform,
            title,
            url: rawUrl,
            author,
            source_list: '对标',
            penetration_level: 'L0',
            workspace_scope: 'benchmark',
            deconstruct_status: mode === 'now' ? 'queued_now' : 'queued_next',
            benchmark_niche: String(body.benchmark_niche || '').trim(),
            benchmark_note: String(body.benchmark_note || '').trim(),
            collected_at: getBeijingDateString(),
          },
        ],
        'compound',
        '添加对标拆解链接'
      );
      const itemId = importRes.touched_ids?.[0];
      const item = itemId ? store.getItemById(itemId) : store.listItems({ workspace_scope: 'benchmark', status: 'all' }).find((x) => x.video_key === vKey);
      const task = store.enqueueCompoundTask({
        target_type: 'video',
        target_id: item?.id || 0,
        video_key: vKey,
        platform,
        title: item?.title || title,
        url: rawUrl,
        author: item?.author || author,
        mode,
      });

      if (mode === 'now' && item?.id) {
        void runLocalDeconstructJob(item.id, task.id);
      }

      broadcast('vault_updated', { reason: 'compound_url_added', id: item?.id });
      return sendJson(res, 200, { ok: true, item, task });
    }

    const deconstructMatch = pathname.match(/^\/api\/compound\/videos\/(\d+)\/deconstruct$/);
    if (method === 'POST' && deconstructMatch) {
      const id = Number(deconstructMatch[1]);
      const item = store.getItemById(id);
      if (!item) return sendJson(res, 404, { ok: false, error: '视频条目不存在' });
      const body = JSON.parse((await readBody(req)) || '{}');

      // Direct commit of AI/manual structured deconstruction JSON
      if (body.deconstruct && typeof body.deconstruct === 'object') {
        const saved = store.saveVideoDeconstruct(id, body.deconstruct, {
          status: 'done',
          benchmark_niche: body.benchmark_niche,
          benchmark_note: body.benchmark_note,
        });
        broadcast('vault_updated', { reason: 'compound_deconstructed', id, touched_ids: [id] });
        return sendJson(res, 200, { ok: true, item: saved });
      }

      const mode = body.mode === 'next' ? 'next' : 'now';
      store.setVideoWorkspaceScope([id], 'benchmark', {
        deconstruct_status: mode === 'now' ? 'queued_now' : 'queued_next',
        force_requeue: true,
      });
      const task = store.enqueueCompoundTask({
        target_type: 'video',
        target_id: id,
        video_key: item.video_key,
        platform: item.platform,
        title: item.title,
        url: item.url,
        author: item.author,
        mode,
      });

      if (mode === 'next') {
        broadcast('vault_updated', { reason: 'compound_queued_next', id });
        return sendJson(res, 200, { ok: true, mode: 'next', item: store.getItemById(id), task });
      }

      // mode === 'now': if already has transcript/key_points, run fast synchronously; else run full background media pipeline!
      if ((item.transcript && item.transcript.length >= 25) || (Array.isArray(item.key_points) && item.key_points.length >= 2)) {
        const dec = buildBaselineDeconstruct(item);
        const saved = store.saveVideoDeconstruct(id, dec, { status: 'done' });
        broadcast('vault_updated', { reason: 'compound_deconstructed', id, touched_ids: [id] });
        return sendJson(res, 200, { ok: true, mode: 'now', instant: true, item: saved, task });
      }

      void runLocalDeconstructJob(id, task.id);
      broadcast('vault_updated', { reason: 'compound_running', id });
      return sendJson(res, 200, { ok: true, mode: 'now', instant: false, item: store.getItemById(id), task });
    }

    const remixPackMatch = pathname.match(/^\/api\/compound\/videos\/(\d+)\/remix-pack$/);
    if (method === 'GET' && remixPackMatch) {
      const item = store.getItemById(Number(remixPackMatch[1]));
      if (!item) return sendJson(res, 404, { ok: false, error: '视频条目不存在' });
      const pack = buildRemixAssetPack(item, store.getCreatorPersona(), MEDIA_DIR);
      return sendJson(res, 200, { ok: true, ...pack });
    }

    const editCompoundMatch = pathname.match(/^\/api\/compound\/videos\/(\d+)\/(?:editing-handoff|adudir-handoff)$/);
    if (method === 'GET' && editCompoundMatch) {
      const item = store.getItemById(Number(editCompoundMatch[1]));
      if (!item) return sendJson(res, 404, { ok: false, error: '视频条目不存在' });
      const defaultTool = pathname.endsWith('/adudir-handoff') ? 'adudir' : 'doubao_codex';
      const toolId = String(urlObj.searchParams.get('tool') || defaultTool).trim();
      const handoff = buildAiEditingHandoff({
        kind: 'compound',
        toolId,
        item,
        persona: store.getCreatorPersona(),
        mediaDirAbs: MEDIA_DIR,
        distilleryDirAbs: DISTILLERY_DIR,
        mcpServerPath: path.resolve(APP_ROOT, 'src', 'mcp', 'mcp-server.mjs'),
        pipelineCliPath: path.join(__dirname, 'pipeline.mjs'),
      });
      return sendJson(res, 200, handoff);
    }

    if (method === 'GET' && pathname === '/api/ecosystem/ai-editing') {
      const toolId = String(urlObj.searchParams.get('tool') || AI_EDITING_ECOSYSTEM.default_tool_id).trim();
      const handoff = buildAiEditingHandoff({
        kind: 'setup',
        toolId,
        persona: store.getCreatorPersona(),
        mediaDirAbs: MEDIA_DIR,
        distilleryDirAbs: DISTILLERY_DIR,
        mcpServerPath: path.resolve(APP_ROOT, 'src', 'mcp', 'mcp-server.mjs'),
        pipelineCliPath: path.join(__dirname, 'pipeline.mjs'),
      });
      return sendJson(res, 200, handoff);
    }

    if (method === 'GET' && pathname === '/api/ecosystem/adudir') {
      return sendJson(res, 200, { ok: true, ecosystem: ADU_DIRECTOR_ECOSYSTEM, ai_editing: AI_EDITING_ECOSYSTEM });
    }

    // ==================== PERSONAL KNOWLEDGE DISTILLERY (独立永久沉淀池) ====================
    if (method === 'GET' && pathname === '/api/distillery/notes') {
      const filters = Object.fromEntries(urlObj.searchParams.entries());
      const notes = store.listDistilledNotes(filters);
      const stats = store.getDistilleryStats();
      return sendJson(res, 200, { ok: true, notes, total: notes.length, stats });
    }
    if (method === 'POST' && pathname === '/api/distillery/notes') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const created = store.createDistilledNote(body);
      broadcast('vault_updated', { reason: 'distillery_updated', note_id: created?.id });
      return sendJson(res, 200, { ok: true, note: created, stats: store.getDistilleryStats() });
    }
    if (method === 'POST' && pathname === '/api/distillery/copy-frame') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const rawSrc = String(body.src || '').trim();
      let sourceAbs = '';
      if (rawSrc.startsWith('/api/distillery-assets/')) {
        const rel = rawSrc.replace(/^\/api\/distillery-assets\//, '').replace(/^\/+/, '');
        const abs = path.resolve(DISTILLERY_ASSETS_DIR, rel);
        if (isInsideDir(abs, DISTILLERY_ASSETS_DIR) && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
          return sendJson(res, 200, {
            ok: true,
            frame: {
              id: `fr_${Date.now().toString(36)}`,
              src: rawSrc,
              abs_path: abs,
              timestamp: String(body.timestamp || '').trim().slice(0, 16),
              caption: String(body.caption || '').trim().slice(0, 160),
              video_key: String(body.video_key || '').trim(),
              video_title: String(body.video_title || '').trim().slice(0, 140),
            },
          });
        }
      } else if (rawSrc.startsWith('/api/media/')) {
        const rel = rawSrc.replace(/^\/api\/media\//, '').replace(/^\/+/, '');
        const abs = path.resolve(MEDIA_DIR, rel);
        if (isInsideDir(abs, MEDIA_DIR) && fs.existsSync(abs) && fs.statSync(abs).isFile()) sourceAbs = abs;
      } else if (rawSrc.startsWith('/api/demo-assets/')) {
        const rel = rawSrc.replace(/^\/api\/demo-assets\//, '').replace(/^\/+/, '');
        const abs = path.resolve(DEMO_ASSETS_DIR, rel);
        if (isInsideDir(abs, DEMO_ASSETS_DIR) && fs.existsSync(abs) && fs.statSync(abs).isFile()) sourceAbs = abs;
      }
      if (!sourceAbs) {
        return sendJson(res, 404, { ok: false, error: '未找到可拷贝的本地关键帧文件' });
      }
      const ext = ['.jpg', '.jpeg', '.png', '.webp'].includes(path.extname(sourceAbs).toLowerCase())
        ? path.extname(sourceAbs).toLowerCase()
        : '.jpg';
      const buf = fs.readFileSync(sourceAbs);
      const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16);
      const fileName = `frame_${hash}${ext}`;
      const destAbs = path.join(DISTILLERY_ASSETS_DIR, fileName);
      fs.mkdirSync(DISTILLERY_ASSETS_DIR, { recursive: true });
      if (!fs.existsSync(destAbs)) fs.writeFileSync(destAbs, buf);
      return sendJson(res, 200, {
        ok: true,
        frame: {
          id: `fr_${hash.slice(0, 8)}`,
          src: `/api/distillery-assets/${fileName}`,
          abs_path: destAbs,
          timestamp: String(body.timestamp || '').trim().slice(0, 16),
          caption: String(body.caption || '').trim().slice(0, 160),
          video_key: String(body.video_key || '').trim(),
          video_title: String(body.video_title || '').trim().slice(0, 140),
        },
      });
    }

    const distNoteExportMatch = pathname.match(/^\/api\/distillery\/notes\/(\d+)\/export-md$/);
    if (method === 'GET' && distNoteExportMatch) {
      const note = store.getDistilledNoteById(Number(distNoteExportMatch[1]));
      if (!note) return sendJson(res, 404, { ok: false, error: '沉淀笔记不存在' });
      const md = note.markdown_path && fs.existsSync(note.markdown_path)
        ? fs.readFileSync(note.markdown_path, 'utf8')
        : `# ${note.title}\n\n${note.content_md || ''}`;
      res.writeHead(200, {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': `attachment; filename="distilled-note-${note.id}.md"`,
      });
      res.end(md);
      return;
    }

    const distNoteEditMatch = pathname.match(/^\/api\/distillery\/notes\/(\d+)\/(?:editing-handoff|adudir-handoff)$/);
    if (method === 'GET' && distNoteEditMatch) {
      const note = store.getDistilledNoteById(Number(distNoteEditMatch[1]));
      if (!note) return sendJson(res, 404, { ok: false, error: '沉淀笔记不存在' });
      const defaultTool = pathname.endsWith('/adudir-handoff') ? 'adudir' : 'doubao_codex';
      const toolId = String(urlObj.searchParams.get('tool') || defaultTool).trim();
      const handoff = buildAiEditingHandoff({
        kind: 'distillery',
        toolId,
        note,
        persona: store.getCreatorPersona(),
        mediaDirAbs: MEDIA_DIR,
        distilleryDirAbs: DISTILLERY_DIR,
        mcpServerPath: path.resolve(APP_ROOT, 'src', 'mcp', 'mcp-server.mjs'),
        pipelineCliPath: path.join(__dirname, 'pipeline.mjs'),
      });
      return sendJson(res, 200, handoff);
    }

    const distNoteMatch = pathname.match(/^\/api\/distillery\/notes\/(\d+)$/);
    if (distNoteMatch) {
      const noteId = Number(distNoteMatch[1]);
      if (method === 'GET') {
        const note = store.getDistilledNoteById(noteId);
        return note ? sendJson(res, 200, { ok: true, note }) : sendJson(res, 404, { ok: false, error: '沉淀笔记不存在' });
      }
      if (method === 'PATCH') {
        const body = JSON.parse((await readBody(req)) || '{}');
        const updated = store.updateDistilledNote(noteId, body);
        if (updated) broadcast('vault_updated', { reason: 'distillery_updated', note_id: noteId });
        return updated
          ? sendJson(res, 200, { ok: true, note: updated, stats: store.getDistilleryStats() })
          : sendJson(res, 404, { ok: false, error: '沉淀笔记不存在' });
      }
      if (method === 'DELETE') {
        const ok = store.deleteDistilledNote(noteId);
        if (ok) broadcast('vault_updated', { reason: 'distillery_deleted', note_id: noteId });
        return ok
          ? sendJson(res, 200, { ok: true, stats: store.getDistilleryStats() })
          : sendJson(res, 404, { ok: false, error: '沉淀笔记不存在' });
      }
    }

    if (method === 'GET' && pathname === '/api/compound/persona') {
      return sendJson(res, 200, store.getCreatorPersona());
    }
    if (method === 'PUT' && pathname === '/api/compound/persona') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const saved = store.saveCreatorPersona(body);
      return sendJson(res, 200, { ok: true, persona: saved });
    }

    const taskDelMatch = pathname.match(/^\/api\/compound\/tasks\/(\d+)$/);
    if (method === 'DELETE' && taskDelMatch) {
      const ok = store.deleteCompoundTask(Number(taskDelMatch[1]));
      if (ok) broadcast('vault_updated', { reason: 'compound_task_removed' });
      return ok ? sendJson(res, 200, { ok: true }) : sendJson(res, 404, { error: '任务不存在' });
    }

    // Native WeChat Channels & Local MP4 Streaming Upload (0-risk direct ingest into Vault or Compound Studio!)
    if (method === 'POST' && pathname === '/api/channels/upload') {
      const rawTitle = String(urlObj.searchParams.get('title') || '').trim();
      const rawAuthor = String(urlObj.searchParams.get('author') || '').trim();
      const platform = String(urlObj.searchParams.get('platform') || 'channels').trim().toLowerCase();
      const workspaceScope =
        (urlObj.searchParams.get('workspace_scope') || urlObj.searchParams.get('scope')) === 'benchmark'
          ? 'benchmark'
          : 'vault';
      const mode = urlObj.searchParams.get('mode') === 'now' ? 'now' : 'next';
      const niche = String(urlObj.searchParams.get('niche') || '').trim();
      const origName = String(urlObj.searchParams.get('filename') || 'video.mp4').trim();
      const ext = ['.mp4', '.mov', '.mkv', '.webm'].includes(path.extname(origName).toLowerCase())
        ? path.extname(origName).toLowerCase()
        : '.mp4';

      const maxUploadBytes = 260 * 1024 * 1024;
      const hash = crypto.createHash('sha1');
      const tmpUpload = path.join(CHANNELS_INBOX_DIR, `upload_${Date.now()}_${Math.random().toString(16).slice(2, 8)}${ext}`);
      fs.mkdirSync(CHANNELS_INBOX_DIR, { recursive: true });

      let receivedBytes = 0;
      try {
        await new Promise((resolve, reject) => {
          const ws = fs.createWriteStream(tmpUpload);
          req.on('data', (chunk) => {
            receivedBytes += chunk.length;
            if (receivedBytes > maxUploadBytes) {
              ws.destroy();
              reject(new Error('单个视频文件超过 260MB 上限'));
              return;
            }
            hash.update(chunk);
            ws.write(chunk);
          });
          req.on('end', () => ws.end(() => resolve()));
          req.on('error', (e) => {
            ws.destroy();
            reject(e);
          });
          ws.on('error', reject);
        });
      } catch (upErr) {
        try { if (fs.existsSync(tmpUpload)) fs.unlinkSync(tmpUpload); } catch {}
        return sendJson(res, 400, { ok: false, error: String(upErr?.message || '上传失败') });
      }

      if (receivedBytes < 4096) {
        try { if (fs.existsSync(tmpUpload)) fs.unlinkSync(tmpUpload); } catch {}
        return sendJson(res, 400, { ok: false, error: '上传的视频文件为空或损坏' });
      }

      const fileId = hash.digest('hex').slice(0, 16);
      const videoKey = `${platform}:${fileId}`;
      const safeFolder = videoKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
      const destAbs = path.join(MEDIA_DIR, safeFolder, 'video.mp4');
      fs.mkdirSync(path.dirname(destAbs), { recursive: true });

      const cfg = store.getConfig();
      const preset = cfg.storage?.video_codec_preset && cfg.storage.video_codec_preset !== 'off' ? cfg.storage.video_codec_preset : 'h264_balanced';
      const comp = await compressVideoForCache(tmpUpload, destAbs, preset);
      if (!comp.ok) {
        // Fallback: copy original MP4 directly if ffmpeg unavailable
        fs.copyFileSync(tmpUpload, destAbs);
      }
      try { if (fs.existsSync(tmpUpload)) fs.unlinkSync(tmpUpload); } catch {}

      const fallbackTitle = path.basename(origName, path.extname(origName)).replace(/[_-]+/g, ' ').trim() || '视频号本地导入视频';
      const finalTitle = (rawTitle || fallbackTitle).slice(0, 120);
      const importRes = store.importItems(
        [
          {
            video_key: videoKey,
            platform,
            title: finalTitle,
            author: rawAuthor || (platform === 'channels' ? '视频号创作者' : ''),
            local_video_path: `/api/media/${safeFolder}/video.mp4`,
            source_list: workspaceScope === 'benchmark' ? '对标' : '收藏',
            penetration_level: 'L1',
            penetration_note: '微信视频号本地 MP4 零风控直通导入',
            workspace_scope: workspaceScope,
            deconstruct_status: workspaceScope === 'benchmark' ? (mode === 'now' ? 'queued_now' : 'queued_next') : 'none',
            benchmark_niche: niche,
            collected_at: getBeijingDateString(),
          },
        ],
        'channels-upload',
        `本地直通导入 ${finalTitle}`
      );
      const itemId = importRes.touched_ids?.[0];
      const item = itemId ? store.getItemById(itemId) : store.listItems({ workspace_scope: 'all', status: 'all' }).find((x) => x.video_key === videoKey);

      let task = null;
      if (workspaceScope === 'benchmark' && item) {
        task = store.enqueueCompoundTask({
          target_type: 'video',
          target_id: item.id,
          video_key: videoKey,
          platform,
          title: item.title,
          author: item.author,
          mode,
        });
        if (mode === 'now') {
          void runLocalDeconstructJob(item.id, task.id);
        }
      }

      broadcast('vault_updated', { reason: 'channels_uploaded', id: item?.id, workspace_scope: workspaceScope });
      return sendJson(res, 200, { ok: true, item, task, compression: comp.ok ? comp : null });
    }

    if (method === 'GET' && pathname === '/api/stats') {
      return sendJson(res, 200, store.getStats());
    }

    if (method === 'GET' && pathname === '/api/items') {
      const filters = Object.fromEntries(urlObj.searchParams.entries());
      const items = store.listItems(filters);
      let globalMatchCount = items.length;
      if (filters.q && String(filters.q).trim()) {
        const hasExtraFilter =
          (filters.status && filters.status !== 'all') ||
          (filters.platform && filters.platform !== 'all') ||
          (filters.source_list && filters.source_list !== 'all') ||
          (filters.penetration_level && filters.penetration_level !== 'all') ||
          (filters.category && filters.category !== 'all') ||
          (filters.content_type && filters.content_type !== 'all') ||
          (filters.author && filters.author !== 'all') ||
          (filters.tag && filters.tag !== 'all') ||
          Boolean(filters.day) ||
          (filters.date_range && filters.date_range !== 'all') ||
          (filters.min_rating && filters.min_rating !== '0') ||
          filters.hide_ads === '1' ||
          filters.hide_ads === 'true';
        if (hasExtraFilter) {
          globalMatchCount = store.listItems({ status: 'all', workspace_scope: filters.workspace_scope || 'vault', q: filters.q }).length;
        }
      }
      return sendJson(res, 200, { items, total: items.length, global_match_count: globalMatchCount });
    }

    if (method === 'GET' && pathname === '/api/export/markdown') {
      const filters = Object.fromEntries(urlObj.searchParams.entries());
      const md = formatMarkdownExport(store.listItems(filters));
      res.writeHead(200, {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': `attachment; filename="clipvault-${getBeijingDateString()}.md"`,
      });
      res.end(md);
      return;
    }

    if (method === 'POST' && pathname === '/api/import/preview') {
      const raw = await readBody(req);
      let input = raw;
      if ((req.headers['content-type'] || '').includes('application/json')) {
        const j = JSON.parse(raw || '{}');
        input = j.items || j.text || j;
      }
      const { items, warnings } = parseClipInput(input);
      return sendJson(res, 200, { ...store.previewImport(items), warnings });
    }

    if (method === 'POST' && pathname === '/api/import') {
      const raw = await readBody(req);
      let input = raw;
      let source = 'agent';
      let summary = '';
      if ((req.headers['content-type'] || '').includes('application/json')) {
        const j = JSON.parse(raw || '{}');
        source = String(j.source || 'agent').slice(0, 32);
        summary = String(j.summary || '').slice(0, 120);
        input = j.items || j.text || j;
      }
      const { items, warnings } = parseClipInput(input);
      if (!items.length) return sendJson(res, 400, { ok: false, error: '未解析出有效视频条目', warnings });
      const result = store.importItems(items, source, summary || `通过 ${source} 自动同步`);
      broadcast('vault_updated', { reason: source, ...result });
      return sendJson(res, 200, { ok: true, ...result, warnings });
    }

    if (method === 'POST' && pathname === '/api/notify') {
      const raw = await readBody(req);
      let payload = { reason: 'agent-auto' };
      try { payload = JSON.parse(raw || '{}'); } catch {}
      broadcast('vault_updated', payload);
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'POST' && pathname === '/api/demo/load') {
      const result = store.loadDemoData(APP_ROOT);
      broadcast('vault_updated', { reason: 'demo_load', ...result });
      return sendJson(res, 200, { ok: true, ...result });
    }

    if (method === 'POST' && pathname === '/api/demo/clear') {
      const result = store.clearDemoData();
      broadcast('vault_updated', { reason: 'demo_clear', ...result });
      return sendJson(res, 200, { ok: true, ...result });
    }

    // GitHub Release Update Check & Dismiss
    if (method === 'GET' && pathname === '/api/update-check') {
      const force = urlObj.searchParams.get('force') === '1' || urlObj.searchParams.get('force') === 'true';
      const result = await checkGithubUpdate(force);
      return sendJson(res, 200, result);
    }
    if (method === 'POST' && pathname === '/api/update-check/dismiss') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const ver = String(body.version || '').replace(/^v/i, '').trim();
      if (ver) store.setSetting('update_dismissed_version', ver);
      return sendJson(res, 200, { ok: true, dismissed_version: ver });
    }
    if (method === 'POST' && pathname === '/api/update-check/preference') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const enabled = body.auto_push !== false;
      store.setSetting('update_auto_push', enabled ? '1' : '0');
      if (enabled) {
        // Re-enabling auto push clears skipped-version block only if explicitly asked
        if (body.clear_dismissed) store.setSetting('update_dismissed_version', '');
      }
      return sendJson(res, 200, { ok: true, auto_push_enabled: enabled });
    }

    // Usage Milestone & Gentle Star / Rating / Feedback Prompt
    if (method === 'GET' && pathname === '/api/feedback/status') {
      return sendJson(res, 200, getFeedbackStatus());
    }
    if (method === 'POST' && pathname === '/api/feedback/action') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const action = String(body.action || '').trim();
      const rating = Number(body.rating || 0);
      if (rating >= 1 && rating <= 5) {
        store.setSetting('star_user_rating', String(Math.round(rating)));
      }
      const prevState = String(store.getSetting('star_prompt_state') || 'pending');
      if (action === 'opened_video') {
        const cur = Number(store.getSetting('usage_opened_videos') || 0);
        store.setSetting('usage_opened_videos', String(cur + 1));
      } else if (action === 'already_starred') {
        store.setSetting('star_prompt_state', 'starred');
        store.setSetting('star_prompt_snooze_until', '0');
      } else if (action === 'star_clicked') {
        if (prevState !== 'starred') {
          store.setSetting('star_prompt_state', 'snoozed');
          store.setSetting('star_prompt_snooze_until', String(Date.now() + 30 * 86400_000));
        }
      } else if (action === 'snooze') {
        if (prevState !== 'starred') {
          const days = Math.max(1, Math.min(90, Number(body.days) || 14));
          store.setSetting('star_prompt_state', 'snoozed');
          store.setSetting('star_prompt_snooze_until', String(Date.now() + days * 86400_000));
        }
      } else if (action === 'complain') {
        const note = String(body.note || '').trim().slice(0, 1500);
        const tags = Array.isArray(body.tags) ? body.tags.map((x) => String(x || '').slice(0, 24)).filter(Boolean).slice(0, 6) : [];
        let logs = [];
        try { logs = JSON.parse(store.getSetting('user_feedback_logs') || '[]'); } catch {}
        if (!Array.isArray(logs)) logs = [];
        logs.unshift({
          at: new Date().toISOString(),
          version: APP_VERSION,
          rating: rating || Number(store.getSetting('star_user_rating') || 0),
          tags,
          note,
        });
        store.setSetting('user_feedback_logs', JSON.stringify(logs.slice(0, 30)));
        if (prevState !== 'starred') {
          store.setSetting('star_prompt_state', 'snoozed');
          store.setSetting('star_prompt_snooze_until', String(Date.now() + 30 * 86400_000));
        }
      }
      return sendJson(res, 200, getFeedbackStatus());
    }

    // Storage footprint (App + Cached Videos + Knowledge DB) & Threshold Guard APIs
    if (method === 'GET' && pathname === '/api/storage') {
      return sendJson(res, 200, computeStorageStatus({ appRoot: APP_ROOT, dataDir: DATA_DIR, mediaDir: MEDIA_DIR, store }));
    }
    if (method === 'POST' && pathname === '/api/storage/ack-alert') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const threshold = Number(body.threshold_gb || 0);
      if (threshold > 0) store.setSetting('storage_last_notified_gb', String(threshold));
      return sendJson(res, 200, computeStorageStatus({ appRoot: APP_ROOT, dataDir: DATA_DIR, mediaDir: MEDIA_DIR, store }));
    }
    if (method === 'POST' && pathname === '/api/storage/prune') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const clearAll = Boolean(body.clear_all_videos);
      const resPrune = enforceStorageGuard({
        appRoot: APP_ROOT,
        dataDir: DATA_DIR,
        mediaDir: MEDIA_DIR,
        store,
        clearAll,
      });
      if (resPrune.pruned_count > 0) {
        broadcast('vault_updated', { reason: 'storage_pruned', pruned_count: resPrune.pruned_count });
      }
      return sendJson(res, 200, { ok: true, ...resPrune });
    }

    const cacheVidMatch = pathname.match(/^\/api\/items\/(\d+)\/cache-video$/);
    if (method === 'POST' && cacheVidMatch) {
      const id = Number(cacheVidMatch[1]);
      const item = store.getItemById(id);
      if (!item) return sendJson(res, 404, { ok: false, error: '视频条目不存在' });

      if (item.local_video_path) {
        const rel = String(item.local_video_path).replace(/^\/api\/media\//, '').replace(/^\/+/, '');
        const abs = path.resolve(MEDIA_DIR, rel);
        if (isInsideDir(abs, MEDIA_DIR) && fs.existsSync(abs) && fs.statSync(abs).size > 10_000) {
          return sendJson(res, 200, {
            ok: true,
            already_cached: true,
            item,
            storage: computeStorageStatus({ appRoot: APP_ROOT, dataDir: DATA_DIR, mediaDir: MEDIA_DIR, store }),
          });
        }
      }

      const platformId = String(item.platform || 'douyin').toLowerCase();
      const ad = getAdapter(platformId);
      if (!ad) return sendJson(res, 400, { ok: false, error: `未找到平台「${platformId}」的视频适配器` });

      const authFile = path.join(AUTH_DIR, `${platformId}_cookies.json`);
      const vidFromKey = String(item.video_key || '').includes(':') ? String(item.video_key).split(':').slice(1).join(':') : '';
      const vidFromUrl = (String(item.url || '').match(/\/(?:video|note|slides)\/(\d+)/) || [])[1] || '';
      const videoId = /^\d{8,}$/.test(vidFromKey) ? vidFromKey : vidFromUrl;
      if (!videoId && !item.url) {
        return sendJson(res, 400, { ok: false, error: '该条目缺少原视频链接或编号，无法拉取' });
      }

      const safeFolder = String(item.video_key || `item_${id}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
      const tmpDir = path.join(WORK_DIR, 'tmp_videos');
      fs.mkdirSync(tmpDir, { recursive: true });
      const tmpMp4 = path.join(tmpDir, `cache_${id}_${Date.now()}.mp4`);
      const tmpMeta = path.join(tmpDir, `cache_${id}_${Date.now()}_meta.json`);
      const durParts = String(item.duration || '').split(':').map(Number).filter((n) => Number.isFinite(n));
      const expectedDurSec =
        durParts.length === 2 ? durParts[0] * 60 + durParts[1]
          : durParts.length === 3 ? durParts[0] * 3600 + durParts[1] * 60 + durParts[2]
            : 0;
      const dlArgs = [
        '--action', 'download',
        '--auth-file', authFile,
        '--video-id', videoId,
        '--url', item.url || '',
        '--out', tmpMp4,
        '--out-meta', tmpMeta,
        '--no-comments',
      ];
      if (expectedDurSec > 0) dlArgs.push('--expected-duration', String(expectedDurSec));

      try {
        const dlRes = await runAdapter(platformId, dlArgs, 150_000);
        if (!dlRes.ok) {
          return sendJson(res, 502, { ok: false, error: dlRes.reason || dlRes.error || '拉取原视频失败（可能已删除、私密或时长校验未通过）' });
        }
        if (dlRes.media_kind === 'article' || dlRes.media_kind === 'image_note' || !fs.existsSync(tmpMp4)) {
          return sendJson(res, 422, { ok: false, error: '该条目为图文/长文笔记，没有独立视频流，可直接在左侧翻看高清图文帧' });
        }

        const cfg = store.getConfig();
        const preset = cfg.storage?.video_codec_preset && cfg.storage.video_codec_preset !== 'off'
          ? cfg.storage.video_codec_preset
          : 'h264_balanced';
        const destAbs = path.join(MEDIA_DIR, safeFolder, 'video.mp4');
        const comp = await compressVideoForCache(tmpMp4, destAbs, preset);
        if (!comp.ok) {
          return sendJson(res, 500, { ok: false, error: comp.error || '视频视觉无损压制失败' });
        }

        const relUrl = `/api/media/${safeFolder}/video.mp4`;
        let syncedDuration;
        if (Number(dlRes.actual_duration_sec) > 0) {
          const secs = Math.round(Number(dlRes.actual_duration_sec));
          const h = Math.floor(secs / 3600);
          const m = Math.floor((secs % 3600) / 60);
          const s = secs % 60;
          syncedDuration = h > 0
            ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
            : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
        }
        const updatedItem = store.updateVideoMediaMeta(id, {
          local_video_path: relUrl,
          ...(syncedDuration ? { duration: syncedDuration } : {}),
        });
        const guard = enforceStorageGuard({
          appRoot: APP_ROOT,
          dataDir: DATA_DIR,
          mediaDir: MEDIA_DIR,
          store,
          protectVideoKeys: [item.video_key],
        });
        broadcast('vault_updated', { reason: 'video_cached', id, touched_ids: [id] });
        return sendJson(res, 200, {
          ok: true,
          already_cached: false,
          item: updatedItem,
          compression: comp,
          pruned_count: guard.pruned_count,
          storage: guard.storage,
        });
      } finally {
        try { if (fs.existsSync(tmpMp4)) fs.unlinkSync(tmpMp4); } catch {}
        try { if (fs.existsSync(tmpMeta)) fs.unlinkSync(tmpMeta); } catch {}
      }
    }

    const releaseMediaMatch = pathname.match(/^\/api\/items\/(\d+)\/release-media$/);
    if (method === 'POST' && releaseMediaMatch) {
      const id = Number(releaseMediaMatch[1]);
      const existing = store.getItemById(id);
      if (!existing) return sendJson(res, 404, { ok: false, error: '视频条目不存在' });
      let freedBytes = 0;
      if (existing.local_video_path) {
        const rel = String(existing.local_video_path).replace(/^\/api\/media\//, '').replace(/^\/+/, '');
        const abs = path.resolve(MEDIA_DIR, rel);
        if (isInsideDir(abs, MEDIA_DIR) && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
          try {
            freedBytes = fs.statSync(abs).size || 0;
            fs.unlinkSync(abs);
          } catch {}
        }
      }
      const updated = store.setLocalVideoPath(id, '');
      broadcast('vault_updated', { reason: 'storage_pruned', id });
      return sendJson(res, 200, {
        ok: true,
        freed_bytes: freedBytes,
        item: updated,
        storage: computeStorageStatus({ appRoot: APP_ROOT, dataDir: DATA_DIR, mediaDir: MEDIA_DIR, store }),
      });
    }

    // Batch operations on multiple selected video cards (never harms Personal Distillery notes!)
    if (method === 'POST' && pathname === '/api/videos/batch') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const action = String(body.action || '').trim();
      const ids = Array.isArray(body.ids) ? body.ids : [];
      if (!['status', 'category', 'release_media', 'to_benchmark', 'delete'].includes(action)) {
        return sendJson(res, 400, { ok: false, error: '不支持的批量操作类型' });
      }
      if (!ids.length) {
        return sendJson(res, 400, { ok: false, error: '请至少选择 1 条视频卡片' });
      }
      const result = store.batchUpdateItems({
        ids,
        action,
        status: String(body.status || ''),
        category: String(body.category || ''),
        mediaDir: MEDIA_DIR,
      });
      broadcast('vault_updated', { reason: `batch_${action}`, ...result });
      return sendJson(res, 200, {
        ...result,
        storage: computeStorageStatus({ appRoot: APP_ROOT, dataDir: DATA_DIR, mediaDir: MEDIA_DIR, store }),
      });
    }

    // Repair queue summary & lightweight comment-only backfill
    if (method === 'GET' && pathname === '/api/repair/summary') {
      const probeMp4 = urlObj.searchParams.get('probe') === '1';
      const scan = scanRepairQueue(store, MEDIA_DIR, { probeMp4 });
      return sendJson(res, 200, {
        ok: true,
        counts: scan.counts,
        missing_comments_sample: scan.missing_comments.slice(0, 20),
        missing_video_sample: scan.missing_video.slice(0, 20),
        l1_degraded_sample: scan.l1_degraded.slice(0, 20),
      });
    }

    if (method === 'POST' && pathname === '/api/repair/comments') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const ids = Array.isArray(body.ids) ? body.ids : [];
      const platform = String(body.platform || '').trim().toLowerCase();
      const limit = Math.max(1, Math.min(20, Number(body.limit) || 8));
      const resBackfill = await backfillMissingComments({
        store,
        mediaDir: MEDIA_DIR,
        authDir: AUTH_DIR,
        workDir: WORK_DIR,
        runAdapter,
        getAdapter,
        ids,
        platform,
        limit,
        onProgress: async (p) => {
          liveProgress = { ...p, updated_at: new Date().toISOString() };
          broadcast('penetration_progress', liveProgress);
        },
      });
      if (resBackfill.updated > 0) {
        broadcast('vault_updated', {
          reason: 'comments_backfilled',
          updated: resBackfill.updated,
          touched_ids: resBackfill.results.filter((r) => r.ok && r.comments_added > 0).map((r) => r.id),
        });
      }
      return sendJson(res, 200, resBackfill);
    }

    // Drag-and-drop WeChat Channels / Local MP4 direct inbox upload
    if (method === 'POST' && pathname === '/api/channels/inbox-upload') {
      const rawNameHeader = String(req.headers['x-file-name'] || urlObj.searchParams.get('filename') || 'channels_video.mp4');
      const decodedName = safeDecodeUri(rawNameHeader) || rawNameHeader;
      const ext = path.extname(decodedName).toLowerCase();
      if (!['.mp4', '.mov', '.mkv', '.webm'].includes(ext)) {
        return sendJson(res, 400, { ok: false, error: '仅支持拖入 MP4 / MOV / MKV / WEBM 视频文件' });
      }
      const rawTitle = safeDecodeUri(String(req.headers['x-video-title'] || '')) || path.basename(decodedName, ext);
      const rawAuthor = safeDecodeUri(String(req.headers['x-video-author'] || '')) || '';
      const safeStem = rawTitle.replace(/[\\/:*?"<>|]/g, '_').trim().slice(0, 64) || `channels_${Date.now()}`;
      const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
      const finalFileName = `${stamp}_${safeStem}${ext}`;
      const destAbs = path.join(CHANNELS_INBOX_DIR, finalFileName);
      const totalBytes = await streamRequestToFile(req, destAbs, 500 * 1024 * 1024);
      if (totalBytes < 4096) {
        try { fs.unlinkSync(destAbs); } catch {}
        return sendJson(res, 400, { ok: false, error: '上传的视频文件过小或为空' });
      }
      const sidecar = {
        title: rawTitle.trim().slice(0, 120),
        author: rawAuthor.trim().slice(0, 60),
        platform: 'channels',
        uploaded_at: new Date().toISOString(),
        original_filename: decodedName,
      };
      fs.writeFileSync(destAbs.replace(/\.[^.]+$/, '.json'), JSON.stringify(sidecar, null, 2), 'utf8');
      let inboxCount = 0;
      try {
        inboxCount = fs.readdirSync(CHANNELS_INBOX_DIR).filter((f) => /\.(mp4|mov|mkv|webm)$/i.test(f)).length;
      } catch {}
      broadcast('vault_updated', { reason: 'channels_inbox_upload', filename: finalFileName, inbox_count: inboxCount });
      return sendJson(res, 200, {
        ok: true,
        filename: finalFileName,
        path: destAbs,
        size_bytes: totalBytes,
        size_mb: Number((totalBytes / (1024 * 1024)).toFixed(2)),
        inbox_dir: CHANNELS_INBOX_DIR,
        inbox_count: inboxCount,
        sidecar,
      });
    }

    // Full-Vault Backup Export, List, Download & Safe Restore (excludes auth/ cookies!)
    if (method === 'GET' && pathname === '/api/backup/list') {
      return sendJson(res, 200, {
        ok: true,
        backup_dir: path.join(DATA_DIR, 'backups'),
        backups: listBackups(DATA_DIR),
      });
    }

    if (method === 'POST' && pathname === '/api/backup/export') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const includeMedia = Boolean(body.include_media);
      const result = createVaultBackup({
        dataDir: DATA_DIR,
        dbPath: DB_PATH,
        db: store.db,
        appVersion: APP_VERSION,
        includeMedia,
      });
      return sendJson(res, 200, {
        ...result,
        download_url: `/api/backup/download/${encodeURIComponent(result.filename)}`,
        backups: listBackups(DATA_DIR),
      });
    }

    const dlBackupMatch = pathname.match(/^\/api\/backup\/download\/([^/]+)$/);
    if (method === 'GET' && dlBackupMatch) {
      const decoded = safeDecodeUri(dlBackupMatch[1]);
      if (!decoded || !/^[a-zA-Z0-9._-]+\.zip$/i.test(decoded)) {
        return sendJson(res, 400, { ok: false, error: '非法备份文件名' });
      }
      const backupDir = path.join(DATA_DIR, 'backups');
      const abs = path.resolve(backupDir, decoded);
      if (!isInsideDir(abs, backupDir) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
        return sendJson(res, 404, { ok: false, error: '备份文件不存在' });
      }
      const stat = fs.statSync(abs);
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Length': stat.size,
        'Content-Disposition': `attachment; filename="${decoded}"`,
      });
      fs.createReadStream(abs).pipe(res);
      return;
    }

    if (method === 'POST' && pathname === '/api/backup/restore') {
      const ct = String(req.headers['content-type'] || '').toLowerCase();
      let zipPath = '';
      let tempUploadedZip = '';
      try {
        if (ct.includes('application/json')) {
          const body = JSON.parse((await readBody(req)) || '{}');
          const fn = path.basename(String(body.filename || '').trim());
          if (!fn || !/^[a-zA-Z0-9._-]+\.zip$/i.test(fn)) {
            return sendJson(res, 400, { ok: false, error: '请指定有效的备份文件名' });
          }
          const backupDir = path.join(DATA_DIR, 'backups');
          const abs = path.resolve(backupDir, fn);
          if (!isInsideDir(abs, backupDir) || !fs.existsSync(abs)) {
            return sendJson(res, 404, { ok: false, error: '本地备份目录中未找到该备份文件' });
          }
          zipPath = abs;
        } else {
          tempUploadedZip = path.join(WORK_DIR, `restore_upload_${Date.now()}.zip`);
          await streamRequestToFile(req, tempUploadedZip, 1024 * 1024 * 1024);
          zipPath = tempUploadedZip;
        }

        const resRestore = restoreVaultBackup({
          zipPath,
          dataDir: DATA_DIR,
          dbPath: DB_PATH,
          db: store.db,
          appVersion: APP_VERSION,
          onBeforeReplace: () => {
            try { store.close(); } catch {}
          },
          onAfterReplace: () => {
            store = createDatabase(DB_PATH, CONFIG_MIRROR_PATH);
          },
        });
        broadcast('vault_updated', { reason: 'backup_restored' });
        return sendJson(res, 200, { ...resRestore, backups: listBackups(DATA_DIR) });
      } finally {
        if (tempUploadedZip) {
          try { if (fs.existsSync(tempUploadedZip)) fs.unlinkSync(tempUploadedZip); } catch {}
        }
      }
    }

    const itemMatch = pathname.match(/^\/api\/items\/(\d+)$/);
    if (itemMatch) {
      const id = Number(itemMatch[1]);
      if (method === 'GET') {
        const it = store.getItemById(id);
        return it ? sendJson(res, 200, it) : sendJson(res, 404, { error: '条目不存在' });
      }
      if (method === 'PATCH') {
        const patch = JSON.parse((await readBody(req)) || '{}');
        const upd = store.updateItem(id, patch);
        return upd ? sendJson(res, 200, upd) : sendJson(res, 404, { error: '条目不存在' });
      }
      if (method === 'DELETE') {
        const existing = store.getItemById(id);
        const linkedNotesCount = existing
          ? store.listDistilledNotes({ video_id: id, video_key: existing.video_key }).length
          : 0;
        let freedBytes = 0;
        if (existing?.local_video_path) {
          const rel = String(existing.local_video_path).replace(/^\/api\/media\//, '').replace(/^\/+/, '');
          const abs = path.resolve(MEDIA_DIR, rel);
          if (isInsideDir(abs, MEDIA_DIR) && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
            try {
              freedBytes = fs.statSync(abs).size || 0;
              fs.unlinkSync(abs);
            } catch {}
          }
        }
        const deleted = store.deleteItem(id);
        if (deleted) {
          broadcast('vault_updated', { reason: 'storage_pruned', id });
        }
        return deleted
          ? sendJson(res, 200, { ok: true, freed_bytes: freedBytes, preserved_notes_count: linkedNotesCount })
          : sendJson(res, 404, { error: '条目不存在' });
      }
    }

    if (method === 'POST' && pathname === '/api/shutdown') {
      sendJson(res, 200, { ok: true });
      setTimeout(shutdown, 100);
      return;
    }

    if (method === 'GET' && fs.existsSync(DIST_RENDERER)) {
      const decoded = pathname === '/' ? 'index.html' : safeDecodeUri(pathname);
      if (decoded === null) return sendJson(res, 400, { error: 'Bad Request' });
      const rel = decoded.replace(/^\/+/, '');
      const resolved = path.resolve(DIST_RENDERER, rel);
      const target = isInsideDir(resolved, DIST_RENDERER) && fs.existsSync(resolved) && fs.statSync(resolved).isFile()
        ? resolved
        : path.join(DIST_RENDERER, 'index.html');
      if (fs.existsSync(target)) {
        res.writeHead(200, { 'Content-Type': MIME[path.extname(target).toLowerCase()] || 'application/octet-stream' });
        fs.createReadStream(target).pipe(res);
        return;
      }
    }

    sendJson(res, 404, { error: 'Not Found' });
  } catch (err) {
    sendJson(res, 500, { error: String(err?.message || err) });
  }
});

function shutdown() {
  clearInterval(inboxTimer);
  try { watcher?.close(); } catch {}
  for (const res of sseClients) { try { res.end(); } catch {} }
  server.close(() => { try { store.close(); } catch {} process.exit(0); });
  setTimeout(() => process.exit(0), 1500).unref?.();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, HOST, () => {
  console.log(`[ClipVault] API listening on http://${HOST}:${PORT}`);
  scanInbox();
});

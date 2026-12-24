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
import { formatPlatformScopesSummary } from './sync-policy.mjs';
import { resolvePythonBin, resolveRuntimePaths, writeActiveRuntimePointer } from './paths.mjs';
import { compressVideoForCache, computeStorageStatus, enforceStorageGuard, invalidateStorageCache } from './video-cache.mjs';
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
import {
  buildDownloadCandidates,
  buildPrimaryMirrorUrl,
  extractAssetSha256,
  parseSha256SumsText,
} from './updater-utils.mjs';
import { isAllowedLocalRequest } from './request-guard.mjs';
import { runDoctorCheck } from './doctor.mjs';
import { ALLOWED_ENV_ACTIONS, cancelInstallJob, getInstallStatus, startInstallJob } from './env-installer.mjs';
import { createAdaptersRoutes } from './routes/adapters-routes.mjs';
import { createCompoundRoutes } from './routes/compound-routes.mjs';
import { createDistilleryRoutes } from './routes/distillery-routes.mjs';
import { createClipProAssetsRoutes } from './routes/clippro-assets-routes.mjs';
import { createBackupRepairRoutes } from './routes/backup-repair-routes.mjs';
import { probeAdapterUrl } from './adapter-probe.mjs';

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
const CLIPPRO_DIR = RUNTIME.clipproDir;
const DEMO_ASSETS_DIR = resolveDemoAssetsDir(APP_ROOT);
fs.mkdirSync(DISTILLERY_ASSETS_DIR, { recursive: true });
fs.mkdirSync(RUNTIME.clipproTemplatesDir, { recursive: true });
fs.mkdirSync(RUNTIME.clipproFormatsDir, { recursive: true });
fs.mkdirSync(RUNTIME.clipproProjectsDir, { recursive: true });
fs.mkdirSync(RUNTIME.clipproPluginsDir, { recursive: true });
fs.mkdirSync(RUNTIME.clipproExportsDir, { recursive: true });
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

let APP_VERSION = String(process.env.CLIPVAULT_APP_VERSION || '').trim() || '4.3.0';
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
      ? d.assets.map((a) => {
          const url = String(a.browser_download_url || '');
          const name = String(a.name || '');
          const isExe = /\.exe$/i.test(name);
          return {
            name,
            size: Number(a.size || 0),
            size_mb: Number(((Number(a.size || 0)) / (1024 * 1024)).toFixed(2)),
            url,
            digest: String(a.digest || ''),
            mirror_url: isExe ? buildPrimaryMirrorUrl(url) : '',
          };
        })
      : [];
    // Prefer GitHub API native asset.digest; only fall back to SHA256SUMS.txt across mirror routes when missing
    let shaMap = {};
    const needSumsFallback = rawAssets.some((a) => /\.exe$/i.test(a.name) && !extractAssetSha256(a));
    const shaAsset = needSumsFallback
      ? rawAssets.find((a) => /^sha256sums(\.txt)?$/i.test(a.name) && a.url)
      : null;
    if (shaAsset) {
      const shaCandidates = buildDownloadCandidates(shaAsset.url, false);
      for (const candidate of shaCandidates) {
        try {
          const shaResp = await fetchHttpsText(candidate.url, 3800);
          if (shaResp.status === 200 && shaResp.text) {
            shaMap = parseSha256SumsText(shaResp.text);
            if (Object.keys(shaMap).length > 0) break;
          }
        } catch {}
      }
    }
    const assets = rawAssets.map((a) => ({
      name: a.name,
      size: a.size,
      size_mb: a.size_mb,
      url: a.url,
      mirror_url: a.mirror_url,
      sha256: extractAssetSha256(a, shaMap),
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
writeActiveRuntimePointer({ app_root: APP_ROOT, data_dir: DATA_DIR, db_path: DB_PATH, config_path: CONFIG_MIRROR_PATH, media_dir: MEDIA_DIR, distillery_dir: DISTILLERY_DIR, clippro_dir: CLIPPRO_DIR, port: PORT });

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
  '.m4a': 'audio/mp4',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.aac': 'audio/aac',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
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
    let settled = false;
    let finished = false;
    const cleanup = () => {
      ws.destroy();
      try { if (fs.existsSync(destAbs)) fs.unlinkSync(destAbs); } catch {}
    };
    const fail = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };
    req.on('data', (chunk) => {
      if (settled) return;
      total += chunk.length;
      if (total > maxBytes) {
        fail(new Error(`上传文件超过大小上限（${Math.round(maxBytes / (1024 * 1024))} MB）`));
        req.destroy();
        return;
      }
      const okWrite = ws.write(chunk);
      if (!okWrite) {
        req.pause();
        ws.once('drain', () => {
          if (!settled) req.resume();
        });
      }
    });
    req.on('end', () => {
      if (settled) return;
      finished = true;
      ws.end(() => {
        if (!settled) {
          settled = true;
          resolve(total);
        }
      });
    });
    req.on('close', () => {
      if (!finished && !settled) fail(new Error('上传连接已中断'));
    });
    req.on('error', (err) => fail(err));
    ws.on('error', (err) => {
      fail(err);
      req.destroy();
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
const inboxRetryMap = new Map();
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
        inboxRetryMap.delete(fp);
        const res = store.importItems(items, 'inbox', `自动接收：${ent.name}`);
        fs.renameSync(fp, path.join(PROCESSED_DIR, `${stamp}_${ent.name}`));
        broadcast('vault_updated', { reason: 'inbox', filename: ent.name, ...res });
      } else {
        const tries = (inboxRetryMap.get(fp) || 0) + 1;
        if (tries < 2) {
          inboxRetryMap.set(fp, tries);
        } else {
          inboxRetryMap.delete(fp);
          const dest = path.join(FAILED_DIR, `${stamp}_${ent.name}`);
          fs.renameSync(fp, dest);
          fs.writeFileSync(`${dest}.error.txt`, '未能解析出有效视频条目', 'utf8');
        }
      }
    } catch (err) {
      const tries = (inboxRetryMap.get(fp) || 0) + 1;
      if (tries < 2) {
        inboxRetryMap.set(fp, tries);
      } else {
        inboxRetryMap.delete(fp);
        try {
          const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
          const dest = path.join(FAILED_DIR, `${stamp}_${ent.name}`);
          if (fs.existsSync(fp)) fs.renameSync(fp, dest);
          fs.writeFileSync(`${dest}.error.txt`, String(err?.message || err), 'utf8');
        } catch {}
      }
    } finally {
      processing.delete(fp);
    }
  }
}

const inboxTimer = setInterval(scanInbox, 2500);
inboxTimer.unref?.();

const sseHeartbeatTimer = setInterval(() => {
  for (const r of sseClients) {
    try { r.write(': ping\n\n'); } catch { sseClients.delete(r); }
  }
}, 25_000);
sseHeartbeatTimer.unref?.();

let inboxWatchTimer = null;
let watcher = null;
try {
  watcher = fs.watch(INBOX_DIR, () => {
    if (inboxWatchTimer) clearTimeout(inboxWatchTimer);
    inboxWatchTimer = setTimeout(() => {
      inboxWatchTimer = null;
      scanInbox();
    }, 350);
  });
} catch {}

const handleAdaptersRoutes = createAdaptersRoutes({
  AUTH_DIR,
  CHANNELS_INBOX_DIR,
  ADAPTER_SPEC_PATH: path.resolve(__dirname, '../adapters/ADAPTER_SPEC.md'),
  probeUrlHandler: async ({ req, res, sendJson, readBody }) => {
    const body = JSON.parse((await readBody(req)) || '{}');
    const rawInput = String(body.url ?? body.input ?? "").trim();
    const explicitPlatform = String(body.platform || "").trim().toLowerCase();
    const result = await probeAdapterUrl({
      rawInput,
      explicitPlatform,
      authDir: AUTH_DIR,
      channelsInboxDir: CHANNELS_INBOX_DIR,
      runAdapterFn: runAdapter,
    });
    const status = Number(result.httpStatus) || 200;
    const payload = { ...result };
    delete payload.httpStatus;
    sendJson(res, status, payload);
  },
});

const handleCompoundRoutes = createCompoundRoutes({
  APP_ROOT,
  SERVER_DIR: __dirname,
  MEDIA_DIR,
  DISTILLERY_DIR,
  AUTH_DIR,
  WORK_DIR,
  CHANNELS_INBOX_DIR,
  PENETRATE_PY,
  isInsideDir,
});

const handleDistilleryRoutes = createDistilleryRoutes({
  APP_ROOT,
  SERVER_DIR: __dirname,
  MEDIA_DIR,
  DISTILLERY_DIR,
  DISTILLERY_ASSETS_DIR,
  DEMO_ASSETS_DIR,
  isInsideDir,
});

const handleClipProAssetsRoutes = createClipProAssetsRoutes({
  APP_ROOT,
  MEDIA_DIR,
  CLIPPRO_DIR,
  CLIPPRO_PLUGINS_DIR: RUNTIME.clipproPluginsDir,
  CLIPPRO_TEMPLATES_DIR: RUNTIME.clipproTemplatesDir,
  CLIPPRO_PROJECTS_DIR: RUNTIME.clipproProjectsDir,
});

const CLIPPRO_STUDIO_DIST = (() => {
  const candidates = [
    process.env.CLIPPRO_STUDIO_DIST || '',
    path.resolve(APP_ROOT, '..', '..', 'ClipPro', 'studio-ui', 'dist'),
    path.resolve(APP_ROOT, '..', 'ClipPro', 'studio-ui', 'dist'),
  ].filter(Boolean);
  return candidates.find((d) => fs.existsSync(d)) || candidates[0] || '';
})();

const handleBackupRepairRoutes = createBackupRepairRoutes({
  APP_ROOT,
  DATA_DIR,
  DB_PATH,
  CONFIG_MIRROR_PATH,
  MEDIA_DIR,
  AUTH_DIR,
  WORK_DIR,
  CHANNELS_INBOX_DIR,
  getAppVersion: () => APP_VERSION,
  isInsideDir,
  safeDecodeUri,
  setLiveProgress: (next) => { liveProgress = next; },
});

let cachedDoctorReport = null;
let cachedDoctorAt = 0;

const server = http.createServer(async (req, res) => {
  try {
    let urlObj;
    try {
      urlObj = new URL(req.url || '/', `http://${req.headers.host || `${HOST}:${PORT}`}`);
    } catch {
      return sendJson(res, 400, { ok: false, error: '无效的请求地址' });
    }
    const pathname = urlObj.pathname;
    const method = req.method || 'GET';

    if (pathname.startsWith('/api/')) {
      const guard = isAllowedLocalRequest(req);
      if (!guard.ok) {
        return sendJson(res, 403, { ok: false, error: guard.reason });
      }
    }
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

    if (method === 'POST' && pathname === '/api/doctor/install-cancel') {
      return sendJson(res, 200, cancelInstallJob());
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
    if (method === 'PUT' && pathname === '/api/style-memory/profile') {
      const body = JSON.parse((await readBody(req)) || '{}');
      return sendJson(res, 200, { ...store.saveReaderProfile(body), path: store.styleMemoryMirrorPath });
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
      req.setTimeout?.(0);
      res.setTimeout?.(0);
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
      const pipeSafe = (stream) => {
        res.on('close', () => stream.destroy());
        stream.on('error', () => {
          if (!res.headersSent) sendJson(res, 404, { error: '媒体读取失败' });
          else try { res.end(); } catch {}
        });
        stream.pipe(res);
      };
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
          pipeSafe(fs.createReadStream(resolved, { start, end }));
          return;
        }
      }
      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': stat.size,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=3600',
      });
      pipeSafe(fs.createReadStream(resolved));
    };

    // Serve local keyframe images & optional saved MP4 videos safely (with HTTP Range for instant seeking!)
    if (method === 'GET' && pathname.startsWith('/api/media/')) {
      return serveRangedMedia(MEDIA_DIR, pathname.slice('/api/media/'.length));
    }

    // Serve ClipPro generated previews (PPT slides, Contact Sheets, separated audio stems, Popost motion HTML) safely
    if (method === 'GET' && pathname.startsWith('/clippro-files/')) {
      return serveRangedMedia(CLIPPRO_DIR, pathname.slice('/clippro-files/'.length));
    }

    // Serve ClipPro standalone Studio Web UI (hosted by the same local engine for real-time SSE + zero-copy interop!)
    if (method === 'GET' && (pathname === '/clippro-studio' || pathname.startsWith('/clippro-studio/'))) {
      const studioDir = [
        process.env.CLIPPRO_STUDIO_DIST || '',
        CLIPPRO_STUDIO_DIST,
        path.resolve(APP_ROOT, '..', '..', 'ClipPro', 'studio-ui', 'dist'),
      ].find((d) => d && fs.existsSync(d));
      if (studioDir) {
        const subRaw = pathname === '/clippro-studio' ? '/' : pathname.slice('/clippro-studio'.length);
        const decoded = subRaw === '/' ? 'index.html' : safeDecodeUri(subRaw);
        if (decoded === null) return sendJson(res, 400, { error: 'Bad Request' });
        const rel = decoded.replace(/^\/+/, '') || 'index.html';
        const resolved = path.resolve(studioDir, rel);
        const target = isInsideDir(resolved, studioDir) && fs.existsSync(resolved) && fs.statSync(resolved).isFile()
          ? resolved
          : path.join(studioDir, 'index.html');
        if (fs.existsSync(target)) {
          res.writeHead(200, {
            'Content-Type': MIME[path.extname(target).toLowerCase()] || 'application/octet-stream',
            'Cache-Control': rel.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
          });
          const stream = fs.createReadStream(target);
          res.on('close', () => stream.destroy());
          stream.pipe(res);
          return;
        }
      }
      return sendJson(res, 503, { error: 'ClipPro Studio UI 尚未构建，请先构建 ClipPro/studio-ui' });
    }

    // Serve built-in showcase demo video & keyframes safely (with HTTP Range 206 streaming!)
    if (method === 'GET' && pathname.startsWith('/api/demo-assets/')) {
      return serveRangedMedia(DEMO_ASSETS_DIR, pathname.slice('/api/demo-assets/'.length));
    }

    // Serve permanent Personal Distillery quoted keyframe assets safely (independent of deletable video media!)
    if (method === 'GET' && pathname.startsWith('/api/distillery-assets/')) {
      return serveRangedMedia(DISTILLERY_ASSETS_DIR, pathname.slice('/api/distillery-assets/'.length));
    }

    // Serve shared ClipPro ecosystem assets/exports safely (zero-copy, strict traversal check + HTTP 206 Range!)
    if (method === 'GET' && pathname.startsWith('/api/clippro-files/')) {
      return serveRangedMedia(CLIPPRO_DIR, pathname.slice('/api/clippro-files/'.length));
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

    const routeCtx = {
      req,
      res,
      method,
      pathname,
      urlObj,
      getStore: () => store,
      setStore: (nextStore) => { store = nextStore; },
      sendJson,
      readBody,
      streamRequestToFile,
      broadcast,
    };
    if (await handleAdaptersRoutes(routeCtx)) return;

    if (method === 'GET' && pathname === '/api/integration') {
      const cfg = store.getConfig();
      const platLabel = cfg.platforms.join(' / ');
      const scopeLabel = formatPlatformScopesSummary(cfg.platforms, cfg.scopes, cfg.platform_scopes);
      const styleMem = store.getStyleMemory();
      const rp = styleMem.reader_profile || {};
      const profileSummary = [
        rp.identity ? `身份：${rp.identity}` : '',
        rp.current_focus ? `关注：${rp.current_focus}` : '',
        rp.knowledge_level ? `基础：${rp.knowledge_level}` : '',
        rp.reading_depth ? `深度：${rp.reading_depth}` : '',
        Array.isArray(rp.preferred_lenses) && rp.preferred_lenses.length ? `偏好视角：${rp.preferred_lenses.join('/')}` : '',
        rp.anti_preferences ? `避雷：${rp.anti_preferences}` : '',
      ].filter(Boolean).join('；') || '暂未填写（可在「设置 → AI 风格记忆」补充）';
      const pipelinePath = path.join(__dirname, 'pipeline.mjs');
      const doctorPath = path.join(__dirname, 'doctor.mjs');
      const mcpPath = path.resolve(APP_ROOT, 'src', 'mcp', 'mcp-server.mjs');
      const agentBootstrapPath = resolveDocPath('docs/AGENT_BOOTSTRAP.md', '../AGENT_BOOTSTRAP.md');
      const agentOperationsPath = resolveDocPath('docs/AGENT_OPERATIONS.md', '../docs/AGENT_OPERATIONS.md');
      const editorialSpecPath = resolveDocPath('docs/CARD_EDITORIAL_SPEC.md', '../docs/CARD_EDITORIAL_SPEC.md');
      const adapterSpecPath = path.resolve(__dirname, '../adapters/ADAPTER_SPEC.md');
      const personalAssetsDir = path.join(DATA_DIR, 'clippro', 'personal_assets');
      return sendJson(res, 200, {
        config_path: CONFIG_MIRROR_PATH,
        inbox_dir: INBOX_DIR,
        media_dir: MEDIA_DIR,
        distillery_dir: DISTILLERY_DIR,
        personal_assets_dir: personalAssetsDir,
        catalog_index_path: store.catalogIndexPath,
        style_memory_path: store.styleMemoryMirrorPath,
        pipeline_cli: pipelinePath,
        search_cli: path.join(__dirname, 'search-cli.mjs'),
        mcp_server: mcpPath,
        mcp_tool_count: 34,
        agent_bootstrap_path: agentBootstrapPath,
        agent_operations_path: agentOperationsPath,
        editorial_spec_path: editorialSpecPath,
        adapter_spec_path: adapterSpecPath,
        cli_command: `node "${pipelinePath}" plan && node "${pipelinePath}" prepare --batch-size 3 && node "${pipelinePath}" next-batch && node "${pipelinePath}" commit "<batch_summaries.json>" --batch 1`,
        api_endpoint: `http://${HOST}:${PORT}/api/import`,
        agent_prompt: `你是主人 ClipVault（短视频知识库）+ ClipPro（创作弹药仓库与视频复刻工作台）双端一体化专属全权管家（连上 ClipVault 即同步打通 ClipPro 全部 29 个 MCP 工具与共享数据库；对主人永远用自然大白话，严禁吐出 JSON/SQLite/CLI/sec_uid 等底层技术词；主人不懂装环境或拿不准时，全权代劳并随时主动询问确认）。\n\n【重要 · 双端联动与静默待命守则】\n- 首次接手请优先调一次 MCP 工具 clip_ecosystem_manifest（或通读 ${agentBootstrapPath}），彻底掌握 ClipVault + ClipPro 的全部目录、编号体系（#V视频 / #B视频蓝图 / #FX01-#FX10私有动效源码 / #M音乐档案）和 29 个工具。\n- 如果主人当前只用 ClipVault（没打开/没用 ClipPro），请把 ClipPro 相关能力先静默放着待命，不要刷屏推销；一旦主人让你拆解对标博主、复刻视频、穿透热门音乐或调取动效源码，你已经知道一切，立刻直接干活！\n\n【主人个性化认知画像（每次精读与创作必对齐）】\n${profileSummary}\n\n【一、ClipVault 知识库日常职责（6 大原生平台：抖音/视频号/B站/小红书/快手/YouTube）】\n1. 先自检：node "${doctorPath}" --json。\n2. 生成计划：node "${pipelinePath}" plan（当前配置：平台 ${platLabel}，各平台独立范围：${scopeLabel}；有拿不准项先看 agent_questions_for_user 合并问主人）。\n3. 准备素材：node "${pipelinePath}" prepare --ids <video_key列表> --batch-size 3（自动抽关键帧、校验时长、H.264 精压、并默认同步提取完整原音频 + BPM + 爆火高潮秒段）。\n4. 逐批精读提交：node "${pipelinePath}" next-batch → 产出带 deep_insights 的高质量卡片 → node "${pipelinePath}" commit "<batch_summaries.json>" --batch <批号>。\n5. 严格红线：「个人知识沉淀池」（${DISTILLERY_DIR}）仅只读查阅（clipvault_distillery_search），严禁改写或删除；对标数据严格隔离在 workspace_scope=benchmark，绝不混入主库。\n\n【二、ClipPro 创作仓库与视频复刻职责（用到时自动唤醒）】\n1. 穿透视频同步穿透音乐：发现优质 BGM 或主人急穿透音频时，核验真实曲名、作者、发布时间、火爆期、爆火高潮秒段（viral_start_sec~viral_end_sec）、做视频推荐指数（1-100 与理由）并筛「精选可用 keep / 用不上 discard」，调用 clippro_commit_music 入试听台。\n2. 深度拆解与视频模板：按黄金前3秒钩子、五幕情绪节奏、切镜密度的六维规范拆解对标视频（clipvault_compound_commit），自动沉淀可复用视频蓝图（clippro_commit_blueprint），并可导出 cleanly named 视频复刻包（clippro_export_remake_pack）。\n3. 高阶私有动效复刻：主人私有原版动效源码位于 ${personalAssetsDir}\\fx\\（不开源，仅私有复用）。提到 #FX01–#FX10 时，必须调用 clippro_get_fx_spec 读取真实 .tsx/.html 源码或 React Bits 官方组件，严禁凭空编造简陋替代品！`,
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

    if (await handleCompoundRoutes(routeCtx)) return;
    if (await handleDistilleryRoutes(routeCtx)) return;
    if (await handleClipProAssetsRoutes(routeCtx)) return;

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
          globalMatchCount = store.listItems({ status: 'all', workspace_scope: filters.workspace_scope || 'vault', q: filters.q, compact: true }).length;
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

    if (await handleBackupRepairRoutes(routeCtx)) return;

    const itemMatch = pathname.match(/^\/api\/items\/(\d+)$/);
    if (itemMatch) {
      const id = Number(itemMatch[1]);
      if (method === 'GET') {
        const it = store.getItemById(id, { includeRelated: true });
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
        const delRes = store.deleteItemWithCleanup(id, MEDIA_DIR);
        if (delRes.deleted) {
          invalidateStorageCache();
          broadcast('vault_updated', { reason: 'item_deleted', id });
        }
        return delRes.deleted
          ? sendJson(res, 200, { ok: true, freed_bytes: delRes.freed_bytes, preserved_notes_count: linkedNotesCount })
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
        const isAsset = rel.startsWith('assets/');
        res.writeHead(200, {
          'Content-Type': MIME[path.extname(target).toLowerCase()] || 'application/octet-stream',
          'Cache-Control': isAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
        });
        const stream = fs.createReadStream(target);
        res.on('close', () => stream.destroy());
        stream.on('error', () => {
          if (!res.headersSent) sendJson(res, 404, { error: 'Not Found' });
          else try { res.end(); } catch {}
        });
        stream.pipe(res);
        return;
      }
    }

    sendJson(res, 404, { error: 'Not Found' });
  } catch (err) {
    if (!res.headersSent) {
      sendJson(res, 500, { error: String(err?.message || err) });
    } else {
      try { res.end(); } catch {}
    }
  }
});

function shutdown() {
  clearInterval(inboxTimer);
  clearInterval(sseHeartbeatTimer);
  clearInterval(musicRadarTimer);
  clearInterval(trendsRadarTimer);
  clearInterval(lyriaOriginalTimer);
  if (inboxWatchTimer) clearTimeout(inboxWatchTimer);
  try { watcher?.close(); } catch {}
  for (const res of sseClients) { try { res.end(); } catch {} }
  server.close(() => { try { store.close(); } catch {} process.exit(0); });
  setTimeout(() => process.exit(0), 1500).unref?.();
}

let musicRadarRunning = false;
async function maybeRunDailyMusicRadar() {
  if (musicRadarRunning) return;
  try {
    const radar = store.getClipProPrefs()?.music_radar || {};
    if (!radar.auto_sync_daily) return;
    const lastMs = radar.last_sync_at ? Date.parse(radar.last_sync_at) : 0;
    if (lastMs && Date.now() - lastMs < 20 * 3600 * 1000) return;
    musicRadarRunning = true;
    await fetch(`http://${HOST}:${PORT}/api/clippro/music/sync-charts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scene: 'all',
        top_n: 28,
        auto_download: 8,
      }),
    });
  } catch {
    // Non-fatal background refresh
  } finally {
    musicRadarRunning = false;
  }
}
const musicRadarTimer = setInterval(() => { void maybeRunDailyMusicRadar(); }, 60 * 60 * 1000);
musicRadarTimer.unref?.();

let trendsRadarRunning = false;
async function maybeRunScheduledTrendsRadar() {
  if (trendsRadarRunning) return;
  try {
    const radar = store.getClipProPrefs()?.trends_radar || {};
    const enabled = radar.auto_sync_enabled !== undefined ? Boolean(radar.auto_sync_enabled) : true;
    if (!enabled) return;
    const intervalDays = Math.max(1, Math.min(30, Number(radar.interval_days || 7) || 7));
    const lastMs = radar.last_sync_at ? Date.parse(radar.last_sync_at) : 0;
    if (lastMs && Date.now() - lastMs < intervalDays * 86400 * 1000) return;
    trendsRadarRunning = true;
    await fetch(`http://${HOST}:${PORT}/api/clippro/trends/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ limit_per_board: 16 }),
    });
  } catch {
    // Non-fatal background refresh
  } finally {
    trendsRadarRunning = false;
  }
}
const trendsRadarTimer = setInterval(() => { void maybeRunScheduledTrendsRadar(); }, 60 * 60 * 1000);
trendsRadarTimer.unref?.();

let lyriaOriginalRunning = false;
async function maybeRunScheduledLyriaOriginal() {
  if (lyriaOriginalRunning) return;
  try {
    const cfg = store.getClipProPrefs()?.lyria_original || {};
    if (!cfg.auto_generate_enabled) return;
    const intervalHours = Math.max(1, Math.min(168, Number(cfg.interval_hours || 24) || 24));
    const lastMs = cfg.last_run_at ? Date.parse(cfg.last_run_at) : 0;
    if (lastMs && Date.now() - lastMs < intervalHours * 3600 * 1000) return;
    lyriaOriginalRunning = true;
    await fetch(`http://${HOST}:${PORT}/api/clippro/music/lyria-batch-run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ trigger_source: 'scheduled' }),
    });
  } catch {
    // Non-fatal scheduled Lyria check
  } finally {
    lyriaOriginalRunning = false;
  }
}
const lyriaOriginalTimer = setInterval(() => { void maybeRunScheduledLyriaOriginal(); }, 60 * 60 * 1000);
lyriaOriginalTimer.unref?.();

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, HOST, () => {
  console.log(`[ClipVault] API listening on http://${HOST}:${PORT}`);
  scanInbox();
  setTimeout(() => { void maybeRunDailyMusicRadar(); }, 18_000).unref?.();
  setTimeout(() => { void maybeRunScheduledTrendsRadar(); }, 35_000).unref?.();
  setTimeout(() => { void maybeRunScheduledLyriaOriginal(); }, 52_000).unref?.();
});

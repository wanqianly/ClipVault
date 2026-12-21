/**
 * ClipVault 2.0 Visual-Lossless Video Cache & Storage Threshold Guard
 * - Compresses cached videos to perceptually-lossless H.264 (default) or H.265 with +faststart for instant seeking
 * - Accurately measures real disk footprint: App + Cached Videos + Keyframes/SQLite Data
 * - Enforces configurable alert thresholds (default 1G / 3G / 5G / 8G) and hard ceiling (default 10G, adjustable)
 * - Auto-prunes oldest unstarred, non-VIP-creator cached MP4s on ceiling breach while preserving all notes & keyframes
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

const GB = 1024 * 1024 * 1024;
const VIDEO_EXTS = new Set(['.mp4', '.m4v', '.webm', '.mov']);

let cachedAppSize = { path: '', bytes: 0, at: 0 };
const storageStatusCache = new Map();
const STORAGE_CACHE_TTL_MS = 5000;

export function invalidateStorageCache() {
  storageStatusCache.clear();
  cachedAppSize = { path: '', bytes: 0, at: 0 };
}

function walkDirBytes(dirPath, { excludeNames = new Set(), filterExt = null, invertExt = false } = {}) {
  let bytes = 0;
  let files = 0;
  if (!dirPath || !fs.existsSync(dirPath)) return { bytes: 0, files: 0 };

  const stack = [dirPath];
  while (stack.length > 0) {
    const cur = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (excludeNames.has(ent.name)) continue;
      const full = path.join(cur, ent.name);
      if (ent.isSymbolicLink()) continue;
      if (ent.isDirectory()) {
        stack.push(full);
      } else if (ent.isFile()) {
        const ext = path.extname(ent.name).toLowerCase();
        if (filterExt) {
          const hit = filterExt.has(ext);
          if ((hit && invertExt) || (!hit && !invertExt)) continue;
        }
        try {
          const st = fs.statSync(full);
          bytes += st.size;
          files += 1;
        } catch {}
      }
    }
  }
  return { bytes, files };
}

/**
 * Resolve the actual installed application directory to report truthful "App + Videos" total disk usage.
 * - Packaged Electron app: .../win-unpacked/resources/backend -> measures .../win-unpacked (excluding data/)
 * - Source workspace: measures appRoot (excluding release/ & data/)
 */
export function resolveAppFootprintDir(appRoot) {
  const norm = path.resolve(appRoot);
  const parent = path.dirname(norm);
  const grand = path.dirname(parent);
  if (path.basename(norm).toLowerCase() === 'backend' && path.basename(parent).toLowerCase() === 'resources') {
    return grand;
  }
  return norm;
}

export function measureAppFootprintBytes(appRoot, dataDir) {
  const targetDir = resolveAppFootprintDir(appRoot);
  const now = Date.now();
  if (cachedAppSize.path === targetDir && now - cachedAppSize.at < 90_000) {
    return { dir: targetDir, bytes: cachedAppSize.bytes };
  }
  const dataBase = dataDir ? path.basename(path.resolve(dataDir)) : 'data';
  const exclude = new Set([dataBase, 'release', '.git', 'tmp']);
  const { bytes } = walkDirBytes(targetDir, { excludeNames: exclude });
  cachedAppSize = { path: targetDir, bytes, at: now };
  return { dir: targetDir, bytes };
}

export function formatBytesCompact(bytes) {
  const b = Math.max(0, Number(bytes) || 0);
  if (b >= GB) return `${(b / GB).toFixed(2)} GB`;
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1)} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} KB`;
  return `${b} B`;
}

export function computeStorageStatus({ appRoot, dataDir, mediaDir, store, forceRefresh = false }) {
  const cfg = store.getConfig();
  const storageCfg = cfg.storage || {};
  const warnThresholds = (Array.isArray(storageCfg.warn_thresholds_gb) ? storageCfg.warn_thresholds_gb : [1, 3, 5, 8])
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
  const maxLimitGb = Math.max(1, Math.min(100, Number(storageCfg.max_limit_gb) || 10));
  const lastNotifiedGb = Number(store.getSetting('storage_last_notified_gb') || 0);

  const cacheKey = `${path.resolve(appRoot || '')}|${path.resolve(dataDir || '')}|${path.resolve(mediaDir || '')}`;
  const now = Date.now();
  const hit = storageStatusCache.get(cacheKey);
  if (!forceRefresh && hit && now - hit.at < STORAGE_CACHE_TTL_MS) {
    const totalGb = hit.totalBytes / GB;
    const limitBytes = maxLimitGb * GB;
    const usagePct = Math.min(100, Number(((hit.totalBytes / Math.max(1, limitBytes)) * 100).toFixed(1)));
    let crossedThresholdGb = 0;
    let nextThresholdGb = null;
    for (const th of warnThresholds) {
      if (th > maxLimitGb) continue;
      if (totalGb >= th) crossedThresholdGb = th;
      else if (nextThresholdGb === null) nextThresholdGb = th;
    }
    const overLimit = totalGb >= maxLimitGb;
    if (overLimit) crossedThresholdGb = maxLimitGb;
    const shouldAlert = crossedThresholdGb > 0 && crossedThresholdGb > lastNotifiedGb;
    return {
      ...hit.snapshot,
      max_limit_gb: maxLimitGb,
      warn_thresholds_gb: warnThresholds,
      usage_pct: usagePct,
      crossed_threshold_gb: crossedThresholdGb,
      next_threshold_gb: nextThresholdGb ?? maxLimitGb,
      over_limit: overLimit,
      should_alert: shouldAlert,
      last_notified_gb: lastNotifiedGb,
      auto_prune: storageCfg.auto_prune !== false,
      video_cache_enabled: storageCfg.video_cache_enabled !== false,
      video_codec_preset: storageCfg.video_codec_preset || 'h264_balanced',
    };
  }

  const appFootprint = measureAppFootprintBytes(appRoot, dataDir);
  const vidStat = walkDirBytes(mediaDir, { filterExt: VIDEO_EXTS, invertExt: false });
  const dataAllStat = walkDirBytes(dataDir, { excludeNames: new Set(['work']) });
  const dataOtherBytes = Math.max(0, dataAllStat.bytes - vidStat.bytes);
  const totalBytes = appFootprint.bytes + vidStat.bytes + dataOtherBytes;
  const totalGb = totalBytes / GB;
  const limitBytes = maxLimitGb * GB;
  const usagePct = Math.min(100, Number(((totalBytes / Math.max(1, limitBytes)) * 100).toFixed(1)));

  let crossedThresholdGb = 0;
  let nextThresholdGb = null;
  for (const th of warnThresholds) {
    if (th > maxLimitGb) continue;
    if (totalGb >= th) crossedThresholdGb = th;
    else if (nextThresholdGb === null) nextThresholdGb = th;
  }
  const overLimit = totalGb >= maxLimitGb;
  if (overLimit) crossedThresholdGb = maxLimitGb;

  const shouldAlert = crossedThresholdGb > 0 && crossedThresholdGb > lastNotifiedGb;

  const baseSnapshot = {
    app_dir: appFootprint.dir,
    app_bytes: appFootprint.bytes,
    video_bytes: vidStat.bytes,
    cached_video_count: vidStat.files,
    data_other_bytes: dataOtherBytes,
    total_bytes: totalBytes,
    total_gb: Number(totalGb.toFixed(3)),
    total_label: formatBytesCompact(totalBytes),
    app_label: formatBytesCompact(appFootprint.bytes),
    video_label: formatBytesCompact(vidStat.bytes),
    data_other_label: formatBytesCompact(dataOtherBytes),
  };
  storageStatusCache.set(cacheKey, { at: now, totalBytes, snapshot: baseSnapshot });

  return {
    ...baseSnapshot,
    max_limit_gb: maxLimitGb,
    warn_thresholds_gb: warnThresholds,
    usage_pct: usagePct,
    crossed_threshold_gb: crossedThresholdGb,
    next_threshold_gb: nextThresholdGb ?? maxLimitGb,
    over_limit: overLimit,
    should_alert: shouldAlert,
    last_notified_gb: lastNotifiedGb,
    auto_prune: storageCfg.auto_prune !== false,
    video_cache_enabled: storageCfg.video_cache_enabled !== false,
    video_codec_preset: storageCfg.video_codec_preset || 'h264_balanced',
  };
}

function runFfmpeg(args, timeoutMs = 180_000) {
  return new Promise((resolve) => {
    execFile('ffmpeg', args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      resolve({ ok: !err, error: err ? String(stderr || err.message || err).slice(-320) : '' });
    });
  });
}

/**
 * Visually-lossless local video compression:
 * - h264_balanced (Default Plan A): H.264 CRF 24, short-edge cap 720p, AAC 64k stereo, +faststart (100% hardware-safe, ~70-80% smaller)
 * - hevc_compact (Optional Plan B): H.265 CRF 27, short-edge cap 720p, AAC 64k stereo, +faststart (falls back to H.264 if unavailable)
 * - Never inflates a file: if the compressed output is larger than original, fast-remuxes original with +faststart instead.
 */
export async function compressVideoForCache(inputPath, outPath, preset = 'h264_balanced') {
  const t0 = Date.now();
  if (!inputPath || !fs.existsSync(inputPath)) {
    return { ok: false, error: '待压缩源视频不存在' };
  }
  const origSize = fs.statSync(inputPath).size;
  if (origSize < 10_000) {
    return { ok: false, error: '源视频文件过小或损坏' };
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const tmpOut = `${outPath}.enc.mp4`;
  try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch {}

  const scaleFilter = "scale='if(gt(iw,ih),-2,min(720,iw))':'if(gt(iw,ih),min(720,ih),-2)'";
  let codecUsed = 'h264_balanced';
  let res;

  if (preset === 'hevc_compact') {
    codecUsed = 'hevc_compact';
    res = await runFfmpeg([
      '-y', '-v', 'error', '-i', inputPath,
      '-vf', scaleFilter,
      '-c:v', 'libx265', '-preset', 'fast', '-crf', '27', '-pix_fmt', 'yuv420p', '-tag:v', 'hvc1',
      '-c:a', 'aac', '-b:a', '64k', '-ac', '2',
      '-movflags', '+faststart',
      tmpOut,
    ]);
    if (!res.ok) {
      try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch {}
      codecUsed = 'h264_balanced';
      res = null;
    }
  }

  if (!res) {
    res = await runFfmpeg([
      '-y', '-v', 'error', '-i', inputPath,
      '-vf', scaleFilter,
      '-c:v', 'libx264', '-preset', 'faster', '-crf', '24', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', '64k', '-ac', '2',
      '-movflags', '+faststart',
      tmpOut,
    ]);
  }

  if (!res.ok || !fs.existsSync(tmpOut)) {
    // Graceful fallback: faststart remux of original
    const remux = await runFfmpeg(['-y', '-v', 'error', '-i', inputPath, '-c', 'copy', '-movflags', '+faststart', tmpOut], 45_000);
    if (!remux.ok || !fs.existsSync(tmpOut)) {
      try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch {}
      return { ok: false, error: res.error || remux.error || 'FFmpeg 压制失败' };
    }
    codecUsed = 'remux_original';
  }

  let finalSize = fs.statSync(tmpOut).size;
  // Never store a re-encoded file larger than the original stream
  if (finalSize >= origSize * 0.96 && codecUsed !== 'remux_original') {
    const remuxTmp = `${outPath}.remux.mp4`;
    const remux = await runFfmpeg(['-y', '-v', 'error', '-i', inputPath, '-c', 'copy', '-movflags', '+faststart', remuxTmp], 45_000);
    if (remux.ok && fs.existsSync(remuxTmp) && fs.statSync(remuxTmp).size < finalSize) {
      try { fs.unlinkSync(tmpOut); } catch {}
      fs.renameSync(remuxTmp, tmpOut);
      finalSize = fs.statSync(tmpOut).size;
      codecUsed = 'remux_original';
    } else {
      try { if (fs.existsSync(remuxTmp)) fs.unlinkSync(remuxTmp); } catch {}
    }
  }

  try { if (fs.existsSync(outPath)) fs.unlinkSync(outPath); } catch {}
  fs.renameSync(tmpOut, outPath);

  const savedPct = origSize > 0 ? Math.max(0, Math.round((1 - finalSize / origSize) * 100)) : 0;
  const elapsedSec = Number(((Date.now() - t0) / 1000).toFixed(1));
  return {
    ok: true,
    codec_used: codecUsed,
    original_bytes: origSize,
    compressed_bytes: finalSize,
    original_label: formatBytesCompact(origSize),
    compressed_label: formatBytesCompact(finalSize),
    saved_pct: savedPct,
    elapsed_sec: elapsedSec,
  };
}

/**
 * Storage ceiling guard:
 * When total footprint exceeds max_limit_gb (or user clicks manual prune), removes oldest cached MP4 files
 * for non-starred, non-VIP-creator videos ONLY. All text summaries, comments, transcripts & keyframes stay intact!
 */
export function enforceStorageGuard({ appRoot, dataDir, mediaDir, store, clearAll = false, protectVideoKeys = [] }) {
  const statusBefore = computeStorageStatus({ appRoot, dataDir, mediaDir, store });
  const maxBytes = statusBefore.max_limit_gb * GB;
  const targetBytes = clearAll ? 0 : Math.floor(maxBytes * 0.88);

  if (!clearAll && (!statusBefore.auto_prune || statusBefore.total_bytes <= maxBytes)) {
    return {
      pruned_count: 0,
      freed_bytes: 0,
      freed_label: '0 B',
      storage: statusBefore,
    };
  }

  const protectSet = new Set(protectVideoKeys);
  const followed = store.listFollowedCreators();
  const vipSecSet = new Set(
    followed
      .filter((c) => c.sec_uid)
      .map((c) => `${String(c.platform || 'douyin').trim().toLowerCase()}:${String(c.sec_uid).trim()}`)
  );
  const vipNickSet = new Set(
    followed
      .filter((c) => c.nickname)
      .map((c) => `${String(c.platform || 'douyin').trim().toLowerCase()}:${String(c.nickname).trim().toLowerCase()}`)
  );

  // Priority order when pruning (lowest rank pruned first):
  // 0: trash (回收站) -> 1: done (已吸收) -> 2: inbox (未看，最后不得已才清)
  // Always protects: protectSet, starred, VIP followed creators, and todo (待实操)
  const prunePriority = (st) => (st === 'trash' ? 0 : st === 'done' ? 1 : 2);
  const allItems = store
    .listItems({ status: 'all_inc_trash', sort: 'updated_desc' })
    .reverse()
    .sort((a, b) => {
      if (clearAll) return 0;
      const pa = prunePriority(a.status);
      const pb = prunePriority(b.status);
      if (pa !== pb) return pa - pb;
      return String(a.updated_at || '').localeCompare(String(b.updated_at || ''));
    });
  let curTotal = statusBefore.total_bytes;
  let prunedCount = 0;
  let freedBytes = 0;

  for (const item of allItems) {
    if (!clearAll && curTotal <= targetBytes) break;
    if (!item.local_video_path) continue;
    if (protectSet.has(item.video_key)) continue;

    if (!clearAll) {
      const itemPlat = String(item.platform || 'douyin').trim().toLowerCase();
      const isVip =
        Boolean(item.creator_zone) ||
        (item.author_sec_uid && vipSecSet.has(`${itemPlat}:${String(item.author_sec_uid).trim()}`)) ||
        (item.author && vipNickSet.has(`${itemPlat}:${String(item.author).trim().toLowerCase()}`));
      if (item.starred || isVip || item.status === 'todo') continue;
    }

    const rel = String(item.local_video_path).replace(/^\/api\/media\//, '').replace(/^\/+/, '');
    const abs = path.resolve(mediaDir, rel);
    const relCheck = path.relative(path.resolve(mediaDir), abs);
    const insideMedia = relCheck !== '' && !relCheck.startsWith('..') && !path.isAbsolute(relCheck);
    let fsize = 0;
    if (insideMedia && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      fsize = fs.statSync(abs).size;
      try {
        fs.unlinkSync(abs);
      } catch {
        continue;
      }
    }
    store.setLocalVideoPath(item.id, '');
    prunedCount += 1;
    freedBytes += fsize;
    curTotal = Math.max(0, curTotal - fsize);
  }

  invalidateStorageCache();
  const statusAfter = computeStorageStatus({ appRoot, dataDir, mediaDir, store, forceRefresh: true });
  // If user freed space below previous alerted threshold, reset notification watermark so future climbs remind cleanly
  let finalStatus = statusAfter;
  if (statusAfter.crossed_threshold_gb < statusAfter.last_notified_gb) {
    store.setSetting('storage_last_notified_gb', String(statusAfter.crossed_threshold_gb));
    finalStatus = {
      ...statusAfter,
      last_notified_gb: statusAfter.crossed_threshold_gb,
      should_alert: false,
    };
  }

  return {
    pruned_count: prunedCount,
    freed_bytes: freedBytes,
    freed_label: formatBytesCompact(freedBytes),
    storage: finalStatus,
  };
}

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { getAdapter, runAdapter } from '../../adapters/registry.mjs';
import { createDatabase } from '../db.mjs';
import { resolvePythonBin } from '../paths.mjs';
import { compressVideoForCache, computeStorageStatus, enforceStorageGuard, invalidateStorageCache } from '../video-cache.mjs';
import { createVaultBackup, listBackups, restoreVaultBackup } from '../backup-manager.mjs';
import { backfillMissingComments, extractVideoIdForBackfill, scanRepairQueue } from '../repair-engine.mjs';
import { mergeMusicMeta } from '../parser.mjs';

function runPenetratePy(appRoot, pyArgs, timeoutMs = 120_000) {
  const penPy = path.resolve(appRoot, 'tools', 'clipvault_penetrate.py');
  const py = resolvePythonBin();
  if (!py.ok) {
    return Promise.resolve({ ok: false, error: '未检测到可用 Python 环境' });
  }
  return new Promise((resolve) => {
    execFile(
      py.bin,
      [...py.prefixArgs, penPy, ...pyArgs],
      { cwd: appRoot, encoding: 'utf8', timeout: timeoutMs, maxBuffer: 10 * 1024 * 1024 },
      (err, stdout, stderr) => {
        const lines = String(stdout || '').trim().split(/\r?\n/).filter(Boolean);
        const last = lines[lines.length - 1] || '';
        try {
          resolve(JSON.parse(last));
          return;
        } catch {}
        resolve({ ok: false, error: (stderr || err?.message || last || '关键帧脚本未返回有效结果').trim().slice(0, 320) });
      }
    );
  });
}

export function createBackupRepairRoutes({
  APP_ROOT,
  DATA_DIR,
  DB_PATH,
  CONFIG_MIRROR_PATH,
  MEDIA_DIR,
  AUTH_DIR,
  WORK_DIR,
  CHANNELS_INBOX_DIR,
  getAppVersion,
  isInsideDir,
  safeDecodeUri,
  setLiveProgress,
}) {
  let commentBackfillRunning = false;
  const reextractInFlight = new Set();
  const musicExtractInFlight = new Set();

  return async function handleBackupRepairRoutes(ctx) {
    const { req, res, method, pathname, urlObj, getStore, setStore, sendJson, readBody, streamRequestToFile, broadcast } = ctx;
    const store = getStore();
    const APP_VERSION = getAppVersion();

    if (method === 'GET' && pathname === '/api/storage') {
      sendJson(res, 200, computeStorageStatus({ appRoot: APP_ROOT, dataDir: DATA_DIR, mediaDir: MEDIA_DIR, store }));
      return true;
    }
    if (method === 'POST' && pathname === '/api/storage/ack-alert') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const threshold = Number(body.threshold_gb || 0);
      if (threshold > 0) store.setSetting('storage_last_notified_gb', String(threshold));
      sendJson(res, 200, computeStorageStatus({ appRoot: APP_ROOT, dataDir: DATA_DIR, mediaDir: MEDIA_DIR, store }));
      return true;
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
      sendJson(res, 200, { ok: true, ...resPrune });
      return true;
    }

    const cacheVidMatch = pathname.match(/^\/api\/items\/(\d+)\/cache-video$/);
    if (method === 'POST' && cacheVidMatch) {
      const id = Number(cacheVidMatch[1]);
      const item = store.getItemById(id);
      if (!item) {
        sendJson(res, 404, { ok: false, error: '视频条目不存在' });
        return true;
      }

      if (item.local_video_path) {
        const rel = String(item.local_video_path).replace(/^\/api\/media\//, '').replace(/^\/+/, '');
        const abs = path.resolve(MEDIA_DIR, rel);
        if (isInsideDir(abs, MEDIA_DIR) && fs.existsSync(abs) && fs.statSync(abs).size > 10_000) {
          sendJson(res, 200, {
            ok: true,
            already_cached: true,
            item,
            storage: computeStorageStatus({ appRoot: APP_ROOT, dataDir: DATA_DIR, mediaDir: MEDIA_DIR, store }),
          });
          return true;
        }
      }

      const platformId = String(item.platform || 'douyin').toLowerCase();
      const ad = getAdapter(platformId);
      if (!ad) {
        sendJson(res, 400, { ok: false, error: `未找到平台「${platformId}」的视频适配器` });
        return true;
      }

      const authFile = path.join(AUTH_DIR, `${platformId}_cookies.json`);
      const videoId = extractVideoIdForBackfill(item);
      if (!videoId && !item.url) {
        sendJson(res, 400, { ok: false, error: '该条目缺少原视频链接或编号，无法拉取' });
        return true;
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
          sendJson(res, 502, { ok: false, error: dlRes.reason || dlRes.error || '拉取原视频失败（可能已删除、私密或时长校验未通过）' });
          return true;
        }
        if (dlRes.media_kind === 'article' || dlRes.media_kind === 'image_note' || !fs.existsSync(tmpMp4)) {
          sendJson(res, 422, { ok: false, error: '该条目为图文/长文笔记，没有独立视频流，可直接在左侧翻看高清图文帧' });
          return true;
        }

        const cfg = store.getConfig();
        const preset = cfg.storage?.video_codec_preset && cfg.storage.video_codec_preset !== 'off'
          ? cfg.storage.video_codec_preset
          : 'h264_balanced';
        const destAbs = path.join(MEDIA_DIR, safeFolder, 'video.mp4');
        const comp = await compressVideoForCache(tmpMp4, destAbs, preset);
        if (!comp.ok) {
          sendJson(res, 500, { ok: false, error: comp.error || '视频视觉无损压制失败' });
          return true;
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
        let incomingMusic = dlRes.music_meta || null;
        if (fs.existsSync(tmpMeta)) {
          try {
            const parsedMeta = JSON.parse(fs.readFileSync(tmpMeta, 'utf8'));
            if (parsedMeta?.music_meta) incomingMusic = parsedMeta.music_meta;
          } catch {}
        }
        const updatedItem = store.updateVideoMediaMeta(id, {
          local_video_path: relUrl,
          ...(syncedDuration ? { duration: syncedDuration } : {}),
          ...(incomingMusic ? { music_meta: incomingMusic } : {}),
        });
        invalidateStorageCache();
        const guard = enforceStorageGuard({
          appRoot: APP_ROOT,
          dataDir: DATA_DIR,
          mediaDir: MEDIA_DIR,
          store,
          protectVideoKeys: [item.video_key],
        });
        broadcast('vault_updated', { reason: 'video_cached', id, touched_ids: [id] });
        sendJson(res, 200, {
          ok: true,
          already_cached: false,
          item: updatedItem,
          compression: comp,
          pruned_count: guard.pruned_count,
          storage: guard.storage,
        });
        return true;
      } finally {
        try { if (fs.existsSync(tmpMp4)) fs.unlinkSync(tmpMp4); } catch {}
        try { if (fs.existsSync(tmpMeta)) fs.unlinkSync(tmpMeta); } catch {}
      }
    }

    const kfCaptureMatch = pathname.match(/^\/api\/items\/(\d+)\/keyframes\/capture$/);
    if (method === 'POST' && kfCaptureMatch) {
      const id = Number(kfCaptureMatch[1]);
      const item = store.getItemById(id);
      if (!item) {
        sendJson(res, 404, { ok: false, error: '视频条目不存在' });
        return true;
      }
      if (!item.local_video_path) {
        sendJson(res, 400, { ok: false, error: '当前视频尚未缓存到本地，请先点「缓存视频播放」' });
        return true;
      }
      const rel = String(item.local_video_path).replace(/^\/api\/media\//, '').replace(/^\/+/, '');
      const videoAbs = path.resolve(MEDIA_DIR, rel);
      if (!isInsideDir(videoAbs, MEDIA_DIR) || !fs.existsSync(videoAbs)) {
        sendJson(res, 404, { ok: false, error: '本地视频文件不存在' });
        return true;
      }
      const body = JSON.parse((await readBody(req)) || '{}');
      const rawSec = body.seconds ?? body.timestamp_sec ?? 0;
      const secs = Math.max(0, Number.isFinite(Number(rawSec)) ? Number(rawSec) : 0);
      const caption = String(body.caption || '').trim().slice(0, 60);
      const pyArgs = [
        '--video', videoAbs,
        '--video-key', item.video_key,
        '--media-root', MEDIA_DIR,
        '--capture-at', String(secs),
      ];
      if (caption) pyArgs.push('--caption', caption);
      const pyRes = await runPenetratePy(APP_ROOT, pyArgs, 45_000);
      if (!pyRes.ok || !pyRes.frame?.src) {
        sendJson(res, 500, { ok: false, error: pyRes.error || '截取关键帧失败' });
        return true;
      }
      const parseTs = (ts) => {
        const parts = String(ts || '').split(':').map(Number);
        if (parts.some((n) => !Number.isFinite(n))) return 0;
        return parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : parts.length === 2 ? parts[0] * 60 + parts[1] : 0;
      };
      const existingFrames = Array.isArray(item.keyframes) ? item.keyframes : [];
      const merged = [
        ...existingFrames.filter((kf) => kf.src !== pyRes.frame.src),
        {
          timestamp: pyRes.frame.timestamp,
          src: pyRes.frame.src,
          caption: pyRes.frame.caption,
        },
      ].sort((a, b) => parseTs(a.timestamp) - parseTs(b.timestamp));
      const updated = store.updateVideoMediaMeta(id, { keyframes: merged.slice(0, 24) });
      invalidateStorageCache();
      broadcast('vault_updated', { reason: 'keyframes_refreshed', updated: 1, touched_ids: [id] });
      sendJson(res, 200, { ok: true, item: updated, frame: pyRes.frame });
      return true;
    }

    const kfReextractMatch = pathname.match(/^\/api\/items\/(\d+)\/keyframes\/reextract$/);
    if (method === 'POST' && kfReextractMatch) {
      const id = Number(kfReextractMatch[1]);
      if (reextractInFlight.has(id)) {
        sendJson(res, 409, { ok: false, error: '该视频正在智能重抽关键帧中，请稍候完成' });
        return true;
      }
      const item = store.getItemById(id);
      if (!item) {
        sendJson(res, 404, { ok: false, error: '视频条目不存在' });
        return true;
      }
      if (!item.local_video_path) {
        sendJson(res, 400, { ok: false, error: '当前视频尚未缓存到本地，请先点「缓存视频播放」' });
        return true;
      }
      const rel = String(item.local_video_path).replace(/^\/api\/media\//, '').replace(/^\/+/, '');
      const videoAbs = path.resolve(MEDIA_DIR, rel);
      if (!isInsideDir(videoAbs, MEDIA_DIR) || !fs.existsSync(videoAbs)) {
        sendJson(res, 404, { ok: false, error: '本地视频文件不存在' });
        return true;
      }
      const tmpDir = path.join(WORK_DIR, 'tmp_videos');
      fs.mkdirSync(tmpDir, { recursive: true });
      const tmpTranscript = path.join(tmpDir, `tr_${id}_${Date.now()}.txt`);
      const pyArgs = [
        '--extract-only',
        '--video', videoAbs,
        '--video-key', item.video_key,
        '--media-root', MEDIA_DIR,
        '--mode', 'deep',
      ];
      reextractInFlight.add(id);
      try {
        if (item.transcript && item.transcript.trim().length >= 20) {
          fs.writeFileSync(tmpTranscript, item.transcript, 'utf8');
          pyArgs.push('--transcript-file', tmpTranscript);
        }
        const pyRes = await runPenetratePy(APP_ROOT, pyArgs, 120_000);
        if (!pyRes.ok || !Array.isArray(pyRes.keyframes) || pyRes.keyframes.length === 0) {
          sendJson(res, 500, { ok: false, error: pyRes.error || '智能重抽关键帧失败' });
          return true;
        }
        const cleanFrames = pyRes.keyframes.map((kf) => ({
          timestamp: kf.timestamp,
          src: kf.src,
          caption: kf.caption || '',
        }));
        const bestIdx = Math.max(1, Math.min(cleanFrames.length, Number(pyRes.best_cover_index || 1)));
        const keepOldCover = Boolean(item.user_edited && item.cover_url && item.cover_url.startsWith('/api/media/'));
        const nextCover = keepOldCover ? item.cover_url : (cleanFrames[bestIdx - 1]?.src || item.cover_url);
        const nextLevel = item.transcript && item.transcript.trim().length >= 20 && cleanFrames.length >= 2 ? 'L4' : item.penetration_level;
        const updated = store.updateVideoMediaMeta(id, {
          keyframes: cleanFrames,
          contact_sheet_path: pyRes.contact_sheet_rel || '',
          cover_url: nextCover,
          duration: pyRes.duration || item.duration,
          penetration_level: nextLevel,
        });
        invalidateStorageCache();
        broadcast('vault_updated', { reason: 'keyframes_refreshed', updated: 1, touched_ids: [id] });
        sendJson(res, 200, { ok: true, item: updated, count: cleanFrames.length, elapsed_sec: pyRes.elapsed_sec || 0 });
        return true;
      } finally {
        reextractInFlight.delete(id);
        try { if (fs.existsSync(tmpTranscript)) fs.unlinkSync(tmpTranscript); } catch {}
      }
    }

    const musicExtractMatch = pathname.match(/^\/api\/items\/(\d+)\/music\/extract$/);
    if (method === 'POST' && musicExtractMatch) {
      const id = Number(musicExtractMatch[1]);
      if (musicExtractInFlight.has(id)) {
        sendJson(res, 409, { ok: false, error: '正在提取该视频的音轨与节拍，请稍候完成' });
        return true;
      }
      const item = store.getItemById(id);
      if (!item) {
        sendJson(res, 404, { ok: false, error: '视频条目不存在' });
        return true;
      }
      if (!item.local_video_path) {
        sendJson(res, 400, { ok: false, error: '当前视频尚未缓存到本地，请先点「一键缓存本片播放」' });
        return true;
      }
      const rel = String(item.local_video_path).replace(/^\/api\/media\//, '').replace(/^\/+/, '');
      const videoAbs = path.resolve(MEDIA_DIR, rel);
      if (!isInsideDir(videoAbs, MEDIA_DIR) || !fs.existsSync(videoAbs)) {
        sendJson(res, 404, { ok: false, error: '本地视频文件不存在' });
        return true;
      }
      musicExtractInFlight.add(id);
      try {
        const pyRes = await runPenetratePy(
          APP_ROOT,
          ['--extract-music', '--video', videoAbs, '--video-key', item.video_key, '--media-root', MEDIA_DIR],
          120_000
        );
        if (!pyRes.ok || !pyRes.music_meta) {
          sendJson(res, 500, { ok: false, error: pyRes.error || '提取音轨与节拍分析失败' });
          return true;
        }
        const mergedMusic = mergeMusicMeta(item.music_meta, pyRes.music_meta);
        const updated = store.updateVideoMediaMeta(id, { music_meta: mergedMusic });
        invalidateStorageCache();
        broadcast('vault_updated', { reason: 'music_extracted', updated: 1, touched_ids: [id] });
        sendJson(res, 200, {
          ok: true,
          item: updated,
          music_meta: updated?.music_meta || mergedMusic,
          elapsed_sec: pyRes.elapsed_sec || 0,
        });
        return true;
      } finally {
        musicExtractInFlight.delete(id);
      }
    }

    const musicReleaseMatch = pathname.match(/^\/api\/items\/(\d+)\/music\/release$/);
    if (method === 'POST' && musicReleaseMatch) {
      const id = Number(musicReleaseMatch[1]);
      const item = store.getItemById(id);
      if (!item) {
        sendJson(res, 404, { ok: false, error: '视频条目不存在' });
        return true;
      }
      const curMusic = item.music_meta || null;
      const audioSrc = String(curMusic?.local_audio_path || '').trim();
      let freedBytes = 0;
      if (audioSrc.startsWith('/api/media/')) {
        const rel = audioSrc.replace(/^\/api\/media\//, '').replace(/^\/+/, '');
        const abs = path.resolve(MEDIA_DIR, rel);
        let sharedByOther = false;
        if (store.db) {
          try {
            const refRow = store.db
              .prepare('SELECT id FROM videos WHERE id != ? AND music_meta_json LIKE ? LIMIT 1')
              .get(id, `%${audioSrc}%`);
            sharedByOther = Boolean(refRow);
          } catch {}
        }
        if (!sharedByOther && /\.(m4a|mp3|wav|aac|ogg|flac)$/i.test(abs) && isInsideDir(abs, MEDIA_DIR) && fs.existsSync(abs)) {
          try {
            freedBytes = fs.statSync(abs).size || 0;
            fs.unlinkSync(abs);
          } catch {}
        }
      }
      const nextMusic = curMusic ? { ...curMusic, local_audio_path: '', audio_size_bytes: 0 } : null;
      const updated = store.updateVideoMediaMeta(id, { music_meta: nextMusic, replace_music_meta: true });
      invalidateStorageCache();
      broadcast('vault_updated', { reason: 'music_released', updated: 1, touched_ids: [id] });
      sendJson(res, 200, { ok: true, freed_bytes: freedBytes, item: updated, music_meta: updated?.music_meta || null });
      return true;
    }

    const musicDownloadMatch = pathname.match(/^\/api\/items\/(\d+)\/music\/download$/);
    if (method === 'GET' && musicDownloadMatch) {
      const id = Number(musicDownloadMatch[1]);
      const item = store.getItemById(id);
      if (!item || !item.music_meta?.local_audio_path) {
        sendJson(res, 404, { ok: false, error: '该视频尚未提取本地独立音轨' });
        return true;
      }
      const rel = String(item.music_meta.local_audio_path).replace(/^\/api\/media\//, '').replace(/^\/+/, '');
      const abs = path.resolve(MEDIA_DIR, rel);
      if (!isInsideDir(abs, MEDIA_DIR) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
        sendJson(res, 404, { ok: false, error: '本地音轨文件不存在' });
        return true;
      }
      const rawName = (item.music_meta.title || item.title || `clipvault_audio_${id}`)
        .replace(/[\\/:*?"<>|\r\n]+/g, '_')
        .trim()
        .slice(0, 64);
      const ext = path.extname(abs).toLowerCase() || '.m4a';
      const st = fs.statSync(abs);
      res.writeHead(200, {
        'Content-Type': ext === '.mp3' ? 'audio/mpeg' : 'audio/mp4',
        'Content-Length': st.size,
        'Content-Disposition': `attachment; filename="audio_${id}${ext}"; filename*=UTF-8''${encodeURIComponent(rawName + ext)}`,
        'Cache-Control': 'no-store',
      });
      const stream = fs.createReadStream(abs);
      res.on('close', () => stream.destroy());
      stream.pipe(res);
      return true;
    }

    const kfRemoveMatch = pathname.match(/^\/api\/items\/(\d+)\/keyframes\/remove$/);
    if (method === 'POST' && kfRemoveMatch) {
      const id = Number(kfRemoveMatch[1]);
      const item = store.getItemById(id);
      if (!item) {
        sendJson(res, 404, { ok: false, error: '视频条目不存在' });
        return true;
      }
      const body = JSON.parse((await readBody(req)) || '{}');
      const targetSrc = String(body.src || '').trim();
      if (!targetSrc) {
        sendJson(res, 400, { ok: false, error: '缺少关键帧地址 src' });
        return true;
      }
      const prevFrames = Array.isArray(item.keyframes) ? item.keyframes : [];
      const belongedToItem = prevFrames.some((kf) => kf.src === targetSrc);
      if (!belongedToItem) {
        sendJson(res, 404, { ok: false, error: '该关键帧不属于此视频' });
        return true;
      }
      const nextFrames = prevFrames.filter((kf) => kf.src !== targetSrc);
      const nextCover = item.cover_url === targetSrc ? (nextFrames[0]?.src || '') : item.cover_url;
      const updated = store.updateVideoMediaMeta(id, { keyframes: nextFrames, cover_url: nextCover });
      if (targetSrc.startsWith('/api/media/') && targetSrc !== nextCover) {
        const rel = targetSrc.replace(/^\/api\/media\//, '').replace(/^\/+/, '');
        const abs = path.resolve(MEDIA_DIR, rel);
        let sharedByOther = false;
        if (store.db) {
          try {
            const refRow = store.db
              .prepare('SELECT id FROM videos WHERE id != ? AND (cover_url = ? OR keyframes_json LIKE ?) LIMIT 1')
              .get(id, targetSrc, `%${targetSrc}%`);
            sharedByOther = Boolean(refRow);
          } catch {}
        }
        if (
          !sharedByOther &&
          !/\.(mp4|mov|mkv|webm|m4a|mp3|wav|aac|ogg|flac)$/i.test(abs) &&
          isInsideDir(abs, MEDIA_DIR) &&
          fs.existsSync(abs) &&
          fs.statSync(abs).isFile()
        ) {
          try { fs.unlinkSync(abs); } catch {}
        }
      }
      invalidateStorageCache();
      broadcast('vault_updated', { reason: 'keyframes_refreshed', updated: 1, touched_ids: [id] });
      sendJson(res, 200, { ok: true, item: updated });
      return true;
    }

    const releaseMediaMatch = pathname.match(/^\/api\/items\/(\d+)\/release-media$/);
    if (method === 'POST' && releaseMediaMatch) {
      const id = Number(releaseMediaMatch[1]);
      const existing = store.getItemById(id);
      if (!existing) {
        sendJson(res, 404, { ok: false, error: '视频条目不存在' });
        return true;
      }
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
      const updated = store.setLocalVideoPath(id, '', { markReleased: true });
      invalidateStorageCache();
      broadcast('vault_updated', { reason: 'storage_pruned', id });
      sendJson(res, 200, {
        ok: true,
        freed_bytes: freedBytes,
        item: updated,
        storage: computeStorageStatus({ appRoot: APP_ROOT, dataDir: DATA_DIR, mediaDir: MEDIA_DIR, store }),
      });
      return true;
    }

    if (method === 'POST' && pathname === '/api/videos/batch') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const action = String(body.action || '').trim();
      const ids = Array.isArray(body.ids) ? body.ids : [];
      if (!['status', 'category', 'release_media', 'to_benchmark', 'delete'].includes(action)) {
        sendJson(res, 400, { ok: false, error: '不支持的批量操作类型' });
        return true;
      }
      if (!ids.length) {
        sendJson(res, 400, { ok: false, error: '请至少选择 1 条视频卡片' });
        return true;
      }
      const result = store.batchUpdateItems({
        ids,
        action,
        status: String(body.status || ''),
        category: String(body.category || ''),
        mediaDir: MEDIA_DIR,
      });
      invalidateStorageCache();
      broadcast('vault_updated', { reason: `batch_${action}`, ...result });
      sendJson(res, 200, {
        ...result,
        storage: computeStorageStatus({ appRoot: APP_ROOT, dataDir: DATA_DIR, mediaDir: MEDIA_DIR, store }),
      });
      return true;
    }

    if (method === 'GET' && pathname === '/api/repair/summary') {
      const probeMp4 = urlObj.searchParams.get('probe') === '1';
      const scan = scanRepairQueue(store, MEDIA_DIR, { probeMp4 });
      sendJson(res, 200, {
        ok: true,
        counts: scan.counts,
        missing_comments_sample: scan.missing_comments.slice(0, 20),
        missing_video_sample: scan.missing_video.slice(0, 20),
        l1_degraded_sample: scan.l1_degraded.slice(0, 20),
      });
      return true;
    }

    if (method === 'POST' && pathname === '/api/repair/comments') {
      if (commentBackfillRunning) {
        sendJson(res, 409, { ok: false, error: '当前已有评论补齐任务在运行中，请等待完成' });
        return true;
      }
      const body = JSON.parse((await readBody(req)) || '{}');
      const ids = Array.isArray(body.ids) ? body.ids : [];
      const platform = String(body.platform || '').trim().toLowerCase();
      const limit = Math.max(1, Math.min(30, Number(body.limit) || 8));
      commentBackfillRunning = true;
      try {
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
            const next = { ...p, updated_at: new Date().toISOString() };
            setLiveProgress(next);
            broadcast('penetration_progress', next);
          },
        });
        if (resBackfill.updated > 0) {
          broadcast('vault_updated', {
            reason: 'comments_backfilled',
            updated: resBackfill.updated,
            touched_ids: resBackfill.results.filter((r) => r.ok && r.comments_added > 0).map((r) => r.id),
          });
        }
        sendJson(res, 200, resBackfill);
        return true;
      } finally {
        commentBackfillRunning = false;
      }
    }

    if (method === 'POST' && pathname === '/api/channels/inbox-upload') {
      const rawNameHeader = String(req.headers['x-file-name'] || urlObj.searchParams.get('filename') || 'channels_video.mp4');
      const decodedName = safeDecodeUri(rawNameHeader) || rawNameHeader;
      const ext = path.extname(decodedName).toLowerCase();
      if (!['.mp4', '.mov', '.mkv', '.webm'].includes(ext)) {
        sendJson(res, 400, { ok: false, error: '仅支持拖入 MP4 / MOV / MKV / WEBM 视频文件' });
        return true;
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
        sendJson(res, 400, { ok: false, error: '上传的视频文件过小或为空' });
        return true;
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
      sendJson(res, 200, {
        ok: true,
        filename: finalFileName,
        path: destAbs,
        size_bytes: totalBytes,
        size_mb: Number((totalBytes / (1024 * 1024)).toFixed(2)),
        inbox_dir: CHANNELS_INBOX_DIR,
        inbox_count: inboxCount,
        sidecar,
      });
      return true;
    }

    if (method === 'GET' && pathname === '/api/backup/list') {
      sendJson(res, 200, {
        ok: true,
        backup_dir: path.join(DATA_DIR, 'backups'),
        backups: listBackups(DATA_DIR),
      });
      return true;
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
      sendJson(res, 200, {
        ...result,
        download_url: `/api/backup/download/${encodeURIComponent(result.filename)}`,
        backups: listBackups(DATA_DIR),
      });
      return true;
    }

    const dlBackupMatch = pathname.match(/^\/api\/backup\/download\/([^/]+)$/);
    if (method === 'GET' && dlBackupMatch) {
      const decoded = safeDecodeUri(dlBackupMatch[1]);
      if (!decoded || !/^[a-zA-Z0-9._-]+\.zip$/i.test(decoded)) {
        sendJson(res, 400, { ok: false, error: '非法备份文件名' });
        return true;
      }
      const backupDir = path.join(DATA_DIR, 'backups');
      const abs = path.resolve(backupDir, decoded);
      if (!isInsideDir(abs, backupDir) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
        sendJson(res, 404, { ok: false, error: '备份文件不存在' });
        return true;
      }
      const stat = fs.statSync(abs);
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Length': stat.size,
        'Content-Disposition': `attachment; filename="${decoded}"`,
      });
      const stream = fs.createReadStream(abs);
      stream.on('error', () => {
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
      res.on('close', () => stream.destroy());
      stream.pipe(res);
      return true;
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
            sendJson(res, 400, { ok: false, error: '请指定有效的备份文件名' });
            return true;
          }
          const backupDir = path.join(DATA_DIR, 'backups');
          const abs = path.resolve(backupDir, fn);
          if (!isInsideDir(abs, backupDir) || !fs.existsSync(abs)) {
            sendJson(res, 404, { ok: false, error: '本地备份目录中未找到该备份文件' });
            return true;
          }
          zipPath = abs;
        } else {
          tempUploadedZip = path.join(WORK_DIR, `restore_upload_${Date.now()}.zip`);
          await streamRequestToFile(req, tempUploadedZip, 1024 * 1024 * 1024);
          zipPath = tempUploadedZip;
        }

        let dbClosedForRestore = false;
        let resRestore;
        try {
          resRestore = restoreVaultBackup({
            zipPath,
            dataDir: DATA_DIR,
            dbPath: DB_PATH,
            db: getStore().db,
            appVersion: APP_VERSION,
            onBeforeReplace: () => {
              dbClosedForRestore = true;
              try { getStore().close(); } catch {}
            },
            onAfterReplace: () => {
              const reopened = createDatabase(DB_PATH, CONFIG_MIRROR_PATH);
              try { reopened.rebuildFtsIndex(); } catch {}
              try { reopened.syncCatalogIndex(); } catch {}
              try { reopened.reconcileDistilleryMirrors?.(); } catch {}
              setStore(reopened);
              dbClosedForRestore = false;
            },
          });
        } catch (restoreErr) {
          if (dbClosedForRestore) {
            try { setStore(createDatabase(DB_PATH, CONFIG_MIRROR_PATH)); } catch {}
          }
          throw restoreErr;
        }
        invalidateStorageCache();
        broadcast('vault_updated', { reason: 'backup_restored' });
        sendJson(res, 200, { ...resRestore, backups: listBackups(DATA_DIR) });
        return true;
      } finally {
        if (tempUploadedZip) {
          try { if (fs.existsSync(tempUploadedZip)) fs.unlinkSync(tempUploadedZip); } catch {}
        }
      }
    }

    return false;
  };
}

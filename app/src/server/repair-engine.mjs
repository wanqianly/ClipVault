/**
 * ClipVault Repair Queue & Lightweight Comment Backfill Engine (repair-engine.mjs)
 *
 * Scans real vault items for:
 *   - L1 degraded items
 *   - Missing or duration-mismatched local videos
 *   - Weak keyframes on long videos
 *   - Missing comments (for lightweight comment-only backfill)
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export function parseDurationSeconds(durStr) {
  const s = String(durStr || '').trim();
  if (!s) return 0;
  if (/^\d+(\.\d+)?$/.test(s)) return Math.round(Number(s));
  const parts = s.split(':').map((n) => Number(n));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function isInsideDir(targetPath, baseDir) {
  const rel = path.relative(path.resolve(baseDir), path.resolve(targetPath));
  return Boolean(rel && !rel.startsWith('..') && !path.isAbsolute(rel));
}

export function probeLocalMp4DurationSec(absPath) {
  if (!absPath || !fs.existsSync(absPath)) return -1;
  try {
    const out = execFileSync(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', absPath],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 8000 }
    ).trim();
    const val = Number.parseFloat(out);
    return Number.isFinite(val) && val > 0 ? Math.round(val * 10) / 10 : -2;
  } catch {
    return -2;
  }
}

export function scanRepairQueue(store, mediaDir, opts = {}) {
  const probeMp4 = opts.probeMp4 !== false;
  const all = store.listItems({ status: 'all', sort: 'collected_desc' }).filter((it) => !it.is_demo && it.status !== 'trash');
  const l1Degraded = [];
  const durationMismatch = [];
  const missingVideo = [];
  const weakKeyframes = [];
  const missingComments = [];
  let checkedEmptySkipped = 0;
  let releasedMediaSkipped = 0;
  const sevenDaysMs = 7 * 86400 * 1000;
  const nowMs = Date.now();

  for (const it of all) {
    const isNote = /图文轮播|长图文|文章|图文笔记/.test(it.penetration_note || '');
    const metaSec = parseDurationSeconds(it.duration);
    const kfCount = Array.isArray(it.keyframes) ? it.keyframes.length : 0;
    const cmtCount = Array.isArray(it.comments) ? it.comments.length : 0;

    if (it.penetration_level === 'L1') {
      l1Degraded.push({
        id: it.id,
        video_key: it.video_key,
        platform: it.platform,
        title: it.title,
        url: it.url,
        reason: it.penetration_note || '此前下载失败降级为 L1',
      });
    }

    if (cmtCount === 0 && it.url && it.platform !== 'channels') {
      const checkedMs = it.comments_checked_at ? Date.parse(it.comments_checked_at) : NaN;
      if (!opts.includeChecked && Number.isFinite(checkedMs) && nowMs - checkedMs < sevenDaysMs) {
        checkedEmptySkipped += 1;
      } else {
        missingComments.push({
          id: it.id,
          video_key: it.video_key,
          platform: it.platform,
          title: it.title,
          url: it.url,
          author: it.author,
        });
      }
    }

    if (!isNote && it.url) {
      if (!it.local_video_path) {
        if (it.media_released) {
          releasedMediaSkipped += 1;
        } else {
          missingVideo.push({ id: it.id, video_key: it.video_key, platform: it.platform, title: it.title, duration: it.duration });
        }
      } else {
        const rel = String(it.local_video_path).replace(/^\/api\/media\//, '').replace(/^\/+/, '');
        const abs = path.resolve(mediaDir, rel);
        if (!isInsideDir(abs, mediaDir) || !fs.existsSync(abs) || fs.statSync(abs).size < 12_000) {
          durationMismatch.push({
            id: it.id,
            video_key: it.video_key,
            platform: it.platform,
            title: it.title,
            meta_sec: metaSec,
            actual_sec: -1,
            reason: '本地视频文件缺失或损坏',
          });
        } else if (probeMp4) {
          const actualSec = probeLocalMp4DurationSec(abs);
          const mismatch =
            actualSec < 0 ||
            (metaSec >= 10 && actualSec <= 3.8) ||
            (metaSec >= 15 && Math.abs(actualSec - metaSec) > Math.max(8, metaSec * 0.25));
          if (mismatch) {
            durationMismatch.push({
              id: it.id,
              video_key: it.video_key,
              platform: it.platform,
              title: it.title,
              meta_sec: metaSec,
              actual_sec: actualSec,
              reason: `本地视频时长 ${actualSec}s 与原片 ${metaSec}s 严重不符`,
            });
          } else if (['L3', 'L4'].includes(it.penetration_level) && kfCount <= 1 && Math.max(metaSec, actualSec) >= 35) {
            weakKeyframes.push({
              id: it.id,
              video_key: it.video_key,
              platform: it.platform,
              title: it.title,
              duration_sec: Math.round(Math.max(metaSec, actualSec)),
              keyframe_count: kfCount,
            });
          }
        }
      }
    }
  }

  return {
    l1_degraded: l1Degraded,
    duration_mismatch: durationMismatch,
    missing_video: missingVideo,
    weak_keyframes: weakKeyframes,
    missing_comments: missingComments,
    counts: {
      l1_degraded: l1Degraded.length,
      duration_mismatch: durationMismatch.length,
      missing_video: missingVideo.length,
      weak_keyframes: weakKeyframes.length,
      missing_comments: missingComments.length,
      checked_empty_skipped: checkedEmptySkipped,
      released_media_skipped: releasedMediaSkipped,
    },
  };
}

export function extractVideoIdForBackfill(item) {
  const vk = String(item?.video_key || '');
  const fromKey = vk.includes(':') ? vk.split(':').slice(1).join(':') : '';
  const url = String(item?.url || '');
  const mDy = url.match(/\/(?:video|note|slides)\/(\d+)/);
  const mBv = url.match(/(BV[0-9A-Za-z]{10})/);
  const mYt = url.match(/(?:v=|youtu\.be\/|shorts\/)([A-Za-z0-9_-]{11})/);
  const mXhs = url.match(/\/(?:explore|discovery\/item)\/([a-f0-9]{16,})/i);
  const mKs = url.match(/\/short-video\/([A-Za-z0-9_-]+)/);
  const fromUrl = mDy?.[1] || mBv?.[1] || mYt?.[1] || mXhs?.[1] || mKs?.[1] || '';

  if (fromKey && !/^demo/i.test(fromKey)) {
    const isSyntheticHash = /^(?:h_[a-f0-9]+|url_)/i.test(fromKey);
    if (!isSyntheticHash || !fromUrl) return fromKey;
  }
  return fromUrl;
}

export async function backfillMissingComments({
  store,
  mediaDir,
  authDir,
  workDir,
  runAdapter,
  getAdapter,
  ids = [],
  platform = '',
  limit = 10,
  onProgress = async () => {},
}) {
  const scan = scanRepairQueue(store, mediaDir, { probeMp4: false });
  let targets = scan.missing_comments;
  if (Array.isArray(ids) && ids.length > 0) {
    const idSet = new Set(ids.map(Number).filter(Boolean));
    targets = targets.filter((t) => idSet.has(Number(t.id)));
  }
  if (platform) {
    const p = String(platform).trim().toLowerCase();
    targets = targets.filter((t) => t.platform === p);
  }
  const maxN = Math.max(1, Math.min(30, Number(limit) || 10));
  targets = targets.slice(0, maxN);

  const results = [];
  let updatedCount = 0;
  let emptyCount = 0;
  let failedCount = 0;

  const tmpDir = path.join(workDir, 'tmp_comments');
  fs.mkdirSync(tmpDir, { recursive: true });

  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    const fullItem = store.getItemById(t.id);
    if (!fullItem) continue;
    const plat = String(fullItem.platform || 'douyin').toLowerCase();
    const ad = getAdapter(plat);
    if (!ad) {
      failedCount += 1;
      results.push({ id: t.id, title: t.title, ok: false, reason: `未找到平台 ${plat} 适配器` });
      continue;
    }

    await onProgress({
      active: true,
      current: i + 1,
      total: targets.length,
      stage: `正在补齐评论 (${i + 1}/${targets.length})`,
      current_title: fullItem.title,
    });

    const authFile = path.join(authDir, `${plat}_cookies.json`);
    const videoId = extractVideoIdForBackfill(fullItem);
    const outMeta = path.join(tmpDir, `cmt_${t.id}_${Date.now()}.json`);
    const outTmpMp4 = path.join(tmpDir, `cmt_${t.id}_${Date.now()}.mp4`);
    try {
      // Douyin supports fast comments-only action without re-downloading video
      const adapterArgs =
        plat === 'douyin'
          ? ['--action', 'comments', '--auth-file', authFile, '--video-id', videoId, '--url', fullItem.url || '', '--out-meta', outMeta]
          : ['--action', 'download', '--auth-file', authFile, '--video-id', videoId, '--url', fullItem.url || '', '--out', outTmpMp4, '--out-meta', outMeta];

      const res = await runAdapter(plat, adapterArgs, 75_000);
      let comments = [];
      let commentTotal = 0;
      if (fs.existsSync(outMeta)) {
        try {
          const metaDoc = JSON.parse(fs.readFileSync(outMeta, 'utf8'));
          if (Array.isArray(metaDoc.top_comments)) comments = metaDoc.top_comments;
          else if (Array.isArray(metaDoc.comments)) comments = metaDoc.comments;
          commentTotal = Number(metaDoc.comment_count || comments.length || 0);
        } catch {}
      }
      if (!comments.length && Array.isArray(res.top_comments)) {
        comments = res.top_comments;
      }

      if (comments.length > 0) {
        store.updateVideoComments(fullItem.id, comments, Math.max(commentTotal, comments.length));
        updatedCount += 1;
        results.push({ id: t.id, title: t.title, ok: true, comments_added: comments.length });
      } else if (res.ok) {
        store.markCommentsChecked?.(fullItem.id);
        emptyCount += 1;
        results.push({ id: t.id, title: t.title, ok: true, comments_added: 0, note: '原视频暂无公开高赞评论（7 天内不再重复扫描）' });
      } else {
        failedCount += 1;
        results.push({ id: t.id, title: t.title, ok: false, reason: res.reason || res.error || '补抓评论失败' });
      }
    } catch (err) {
      failedCount += 1;
      results.push({ id: t.id, title: t.title, ok: false, reason: String(err?.message || err) });
    } finally {
      try { if (fs.existsSync(outMeta)) fs.unlinkSync(outMeta); } catch {}
      try { if (fs.existsSync(outTmpMp4)) fs.unlinkSync(outTmpMp4); } catch {}
    }
  }

  await onProgress({ active: false, current: 0, total: 0, stage: '', current_title: '' });

  return {
    ok: true,
    attempted: targets.length,
    updated: updatedCount,
    empty: emptyCount,
    failed: failedCount,
    remaining_missing: Math.max(0, scan.counts.missing_comments - updatedCount - emptyCount),
    results,
  };
}

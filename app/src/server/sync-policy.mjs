import fs from 'node:fs';
import path from 'node:path';
import { getBeijingDateString, normalizeSourceList } from './parser.mjs';

const SCOPE_LABELS = {
  favorite: '收藏',
  like: '喜爱',
};

const SOURCE_PRIORITY = {
  关注博主: 1,
  喜爱: 2,
  收藏: 3,
  '赞+藏': 4,
};

function isInsideDir(targetAbs, baseDirAbs) {
  const rel = path.relative(path.resolve(baseDirAbs), path.resolve(targetAbs));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

/**
 * Evaluate whether a platform catalog scan returned complete data for all requested scopes.
 * Blocks silent partial failures (e.g., favorite timed out at 0 while like returned 65).
 */
export function evaluateCatalogHealth({
  requestedScopes = ['favorite'],
  scopeCounts = {},
  scopeStatus = {},
  scopeWarnings = [],
  scopeHasMore = {},
  historicalScopeCounts = {},
} = {}) {
  const incompleteScopes = [];
  const truncatedScopes = [];
  const reasons = [];
  const warnText = Array.isArray(scopeWarnings) ? scopeWarnings.join('；') : '';

  for (const scope of requestedScopes) {
    if (!scope) continue;
    const label = SCOPE_LABELS[scope] || scope;
    const count = Number(scopeCounts?.[scope] ?? 0);
    const status = String(scopeStatus?.[scope] || '').trim().toLowerCase();
    const hasMore = Boolean(scopeHasMore?.[scope]);
    const histCount = Number(historicalScopeCounts?.[scope] ?? 0);
    const hasWarnForScope = warnText.includes(label) || warnText.toLowerCase().includes(scope.toLowerCase());

    if (status === 'timeout' || status === 'error' || status === 'captcha_blocked' || status === 'auth_expired') {
      incompleteScopes.push(scope);
      reasons.push(`「${label}」列表抓取未完成（状态: ${status}，数量: ${count}）`);
      continue;
    }

    if (count === 0 && status !== 'empty') {
      if (histCount > 0) {
        incompleteScopes.push(scope);
        reasons.push(`「${label}」历史库内已有 ${histCount} 条记录，但本次扫描返回 0 条且非明确空列表，疑似风控空壳或超时漏抓`);
        continue;
      }
      if (hasWarnForScope) {
        incompleteScopes.push(scope);
        reasons.push(`「${label}」列表返回 0 条且伴随抓取告警`);
        continue;
      }
    }

    if (status === 'truncated' || (hasMore && hasWarnForScope)) {
      truncatedScopes.push(scope);
    }
  }

  return {
    ok: incompleteScopes.length === 0,
    incomplete_scopes: incompleteScopes,
    truncated_scopes: truncatedScopes,
    reasons,
  };
}

/**
 * Determine whether a cold-archived item should be skipped during incremental sync.
 * If the user newly upgraded their intent (e.g., cold-archived from followed-creator or like,
 * and now explicitly favorited), promote it into the incremental penetration queue instead of swallowing it.
 */
export function shouldSkipColdArchive({
  mode = 'incremental',
  item,
  coldSources,
  creatorSelectedKeys = new Set(),
} = {}) {
  if (mode !== 'incremental' || !item?.video_key) {
    return { skip: false, upgradedFromCold: false, previousSource: '' };
  }
  if (creatorSelectedKeys.has(item.video_key)) {
    return { skip: false, upgradedFromCold: false, previousSource: '' };
  }
  if (!coldSources || !coldSources.has(item.video_key)) {
    return { skip: false, upgradedFromCold: false, previousSource: '' };
  }

  const previousSource = normalizeSourceList(coldSources.get(item.video_key));
  const incomingSource = normalizeSourceList(item.source_list);
  const prevRank = SOURCE_PRIORITY[previousSource] || 1;
  const nextRank = SOURCE_PRIORITY[incomingSource] || 1;

  if (nextRank > prevRank) {
    return { skip: false, upgradedFromCold: true, previousSource };
  }
  return { skip: true, upgradedFromCold: false, previousSource };
}

/**
 * Guard incremental followed-creator scans against old historical spillover caused by pagination jitter.
 * Keeps uploads published on/after (lastSyncAt - max(48h, recentHours)) and archives older unseen posts.
 */
export function filterIncrementalCreatorPosts({
  posts = [],
  lastSyncAt = '',
  recentHours = 48,
  fallbackWindowDays = 14,
  nowMs = Date.now(),
} = {}) {
  const graceMs = Math.max(48, Number(recentHours) || 48) * 3600_000;
  const parsedSync = lastSyncAt ? Date.parse(String(lastSyncAt)) : NaN;
  const cutoffMs = Number.isFinite(parsedSync)
    ? parsedSync - graceMs
    : nowMs - Math.max(2, Number(fallbackWindowDays) || 14) * 86400_000;

  const freshPosts = [];
  const staleOlderPosts = [];

  for (const post of posts) {
    const ts = Number(post?._pub_ts_ms || 0);
    if (ts > 0 && ts < cutoffMs) {
      staleOlderPosts.push(post);
    } else {
      freshPosts.push(post);
    }
  }

  return {
    cutoffMs,
    freshPosts,
    staleOlderPosts,
  };
}

/**
 * Resolve the Beijing calendar date for a completed scheduled run.
 * Anchors to started_at so runs starting at 23:06 and finishing after 00:00 do NOT skip the next evening's run.
 */
export function resolveScheduledRunDate(startedAtIso, finishedAtIso) {
  for (const raw of [startedAtIso, finishedAtIso]) {
    if (!raw) continue;
    const ms = Date.parse(String(raw));
    if (Number.isFinite(ms)) {
      return getBeijingDateString(new Date(ms));
    }
  }
  return getBeijingDateString(new Date());
}

/**
 * Validate whether an existing single-video pack on disk can be safely reused during prepare --resume.
 * Never reuses L1-degraded packs, stale packs (>maxAgeMs), schema<2 packs, or video packs with missing MP4.
 */
export function pickReusablePreparedPack({
  existingPack,
  item,
  mediaDir,
  maxAgeMs = 24 * 3600_000,
  nowMs = Date.now(),
} = {}) {
  if (!existingPack || typeof existingPack !== 'object' || !item?.video_key) return null;
  if (Number(existingPack._pack_schema || 0) < 2) return null;
  if (existingPack.video_key !== item.video_key) return null;

  const lvl = String(existingPack.penetration_level || 'L1').toUpperCase();
  if (!['L4', 'L3', 'L2'].includes(lvl)) return null;

  const prepMs = Date.parse(String(existingPack._prepared_at || ''));
  if (!Number.isFinite(prepMs) || nowMs - prepMs > maxAgeMs || prepMs > nowMs + 300_000) {
    return null;
  }

  const kind = String(existingPack.media_kind || 'video');
  if (kind === 'video') {
    const rel = String(existingPack.local_video_path || '').replace(/^\/api\/media\//, '').replace(/^\/+/, '');
    if (!rel || !mediaDir) return null;
    const abs = path.resolve(mediaDir, rel);
    if (!isInsideDir(abs, mediaDir) || !fs.existsSync(abs)) return null;
    try {
      if (fs.statSync(abs).size < 12_000) return null;
    } catch {
      return null;
    }
  }

  return existingPack;
}

import fs from 'node:fs';
import path from 'node:path';
import { getBeijingDateString, normalizeSourceList } from './parser.mjs';

const SCOPE_LABELS = {
  favorite: '收藏',
  like: '喜爱',
};

export const PLATFORM_SUPPORTED_SCOPES = {
  channels: ['favorite'],
};

export const PLATFORM_SHORT_NAMES = {
  douyin: '抖音',
  channels: '视频号',
  bilibili: 'B站',
  xiaohongshu: '小红书',
  kuaishou: '快手',
  youtube: 'YouTube',
};

export const PLATFORM_SCOPE_DISPLAY = {
  douyin: { favorite: '收藏', like: '喜爱', both: '收藏+喜爱' },
  bilibili: { favorite: '收藏夹', like: '点赞', both: '收藏+点赞' },
  xiaohongshu: { favorite: '收藏', like: '点赞', both: '收藏+点赞' },
  kuaishou: { favorite: '收藏', like: '喜爱', both: '收藏+喜爱' },
  youtube: { favorite: '稍后观看', like: '点赞列表', both: '稍后观看+点赞' },
  channels: { favorite: '本地 MP4 / 收件箱', like: '本地 MP4 / 收件箱', both: '本地 MP4 / 收件箱' },
};

export function getPlatformEffectiveScopes(platform, fallbackScopes = ['favorite'], platformScopes = null) {
  const p = String(platform || 'douyin').trim().toLowerCase();
  const supported = PLATFORM_SUPPORTED_SCOPES[p] || ['favorite', 'like'];
  const hasExplicitPlatformEntry =
    Boolean(platformScopes && typeof platformScopes === 'object' && Object.prototype.hasOwnProperty.call(platformScopes, p)) &&
    Array.isArray(platformScopes[p]);
  if (hasExplicitPlatformEntry && platformScopes[p].length === 0) {
    return [];
  }
  const raw =
    hasExplicitPlatformEntry && platformScopes[p].length > 0
      ? platformScopes[p]
      : Array.isArray(fallbackScopes) && fallbackScopes.length > 0
        ? fallbackScopes
        : ['favorite'];
  const candidateSet = new Set(raw.map((s) => String(s || '').trim().toLowerCase()));
  const filtered = ['favorite', 'like'].filter((s) => supported.includes(s) && candidateSet.has(s));
  return filtered.length > 0 ? filtered : [supported[0] || 'favorite'];
}

export function formatPlatformScopesSummary(platforms = ['douyin'], fallbackScopes = ['favorite'], platformScopes = null) {
  if (Array.isArray(platforms) && platforms.length === 0) {
    return '已暂停全部平台抓取';
  }
  const list = (Array.isArray(platforms) && platforms.length > 0 ? platforms : ['douyin'])
    .map((p) => String(p || '').trim().toLowerCase())
    .filter(Boolean);
  return list
    .map((p) => {
      const name = PLATFORM_SHORT_NAMES[p] || p;
      const eff = getPlatformEffectiveScopes(p, fallbackScopes, platformScopes);
      if (eff.length === 0) return `${name}(已关闭)`;
      const disp = PLATFORM_SCOPE_DISPLAY[p] || { favorite: '收藏', like: '喜爱', both: '收藏+喜爱' };
      const label = eff.includes('favorite') && eff.includes('like')
        ? disp.both
        : eff.includes('like')
          ? `仅${disp.like}`
          : p === 'channels'
            ? disp.favorite
            : `仅${disp.favorite}`;
      return `${name}(${label})`;
    })
    .join(' · ');
}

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
 * Determine whether a cold-archived item should be skipped during sync.
 * - Permanently skips items explicitly hard-deleted by the user (user_deleted = 1) even across list upgrades.
 * - If the user newly upgraded their intent (e.g., cold-archived from followed-creator or like,
 *   and now explicitly favorited), promote it into the incremental penetration queue instead of swallowing it.
 */
export function shouldSkipColdArchive({
  mode = 'incremental',
  item,
  coldSources,
  userDeletedKeys = null,
  creatorSelectedKeys = new Set(),
} = {}) {
  if (!item?.video_key) {
    return { skip: false, upgradedFromCold: false, previousSource: '', userDeleted: false };
  }
  if (userDeletedKeys && userDeletedKeys.has(item.video_key)) {
    return { skip: true, upgradedFromCold: false, previousSource: 'user_deleted', userDeleted: true };
  }
  if (mode !== 'incremental') {
    return { skip: false, upgradedFromCold: false, previousSource: '', userDeleted: false };
  }
  if (creatorSelectedKeys.has(item.video_key)) {
    return { skip: false, upgradedFromCold: false, previousSource: '', userDeleted: false };
  }
  if (!coldSources || !coldSources.has(item.video_key)) {
    return { skip: false, upgradedFromCold: false, previousSource: '', userDeleted: false };
  }

  const previousSource = normalizeSourceList(coldSources.get(item.video_key));
  const incomingSource = normalizeSourceList(item.source_list);
  const prevRank = SOURCE_PRIORITY[previousSource] || 1;
  const nextRank = SOURCE_PRIORITY[incomingSource] || 1;

  if (nextRank > prevRank) {
    return { skip: false, upgradedFromCold: true, previousSource, userDeleted: false };
  }
  return { skip: true, upgradedFromCold: false, previousSource, userDeleted: false };
}

export function getScopeKey(platform, scope) {
  const p = String(platform || 'douyin').trim().toLowerCase();
  const s = String(scope || 'favorite').trim().toLowerCase();
  return `${p}:${s}`;
}

export function getItemScopeKeys(item) {
  const p = String(item?.platform || 'douyin').trim().toLowerCase();
  const src = normalizeSourceList(item?.source_list);
  if (src === '赞+藏') return [getScopeKey(p, 'favorite'), getScopeKey(p, 'like')];
  if (src === '喜爱') return [getScopeKey(p, 'like')];
  if (src === '关注博主') return [];
  return [getScopeKey(p, 'favorite')];
}

/**
 * Partition requested platform:scope pairs into cold-start vs incremental.
 * Prevents software upgrades from re-running Top 15 on existing sources AND prevents newly
 * enabled platforms/scopes (e.g. adding Bilibili or 'like') from dumping hundreds of old items at once.
 */
export function classifySyncScopes({
  platforms = ['douyin'],
  scopes = ['favorite'],
  platformScopes = null,
  initializedScopes = [],
  forceMode = '',
} = {}) {
  const requestedKeys = [];
  const seen = new Set();
  const platformList = Array.isArray(platforms) ? platforms : ['douyin'];
  for (const p of platformList) {
    const pn = String(p || '').trim().toLowerCase();
    if (!pn) continue;
    const pScopes = getPlatformEffectiveScopes(pn, scopes, platformScopes);
    for (const s of pScopes) {
      const sn = String(s || '').trim().toLowerCase();
      if (sn !== 'favorite' && sn !== 'like') continue;
      const k = getScopeKey(pn, sn);
      if (!seen.has(k)) {
        seen.add(k);
        requestedKeys.push(k);
      }
    }
  }
  if (requestedKeys.length === 0) {
    return {
      requestedScopeKeys: [],
      coldStartScopeKeys: [],
      incrementalScopeKeys: [],
      effectiveMode: 'paused',
    };
  }
  const initSet = new Set((Array.isArray(initializedScopes) ? initializedScopes : []).map((x) => String(x || '').trim().toLowerCase()));
  if (forceMode === 'incremental') {
    return {
      requestedScopeKeys: requestedKeys,
      coldStartScopeKeys: [],
      incrementalScopeKeys: requestedKeys,
      effectiveMode: 'incremental',
    };
  }
  if (forceMode === 'initial_top15') {
    return {
      requestedScopeKeys: requestedKeys,
      coldStartScopeKeys: requestedKeys,
      incrementalScopeKeys: [],
      effectiveMode: 'initial_top15',
    };
  }
  const coldStartScopeKeys = requestedKeys.filter((k) => !initSet.has(k));
  const incrementalScopeKeys = requestedKeys.filter((k) => initSet.has(k));
  const effectiveMode =
    coldStartScopeKeys.length === 0
      ? 'incremental'
      : incrementalScopeKeys.length === 0
        ? 'initial_top15'
        : 'mixed';
  return {
    requestedScopeKeys: requestedKeys,
    coldStartScopeKeys,
    incrementalScopeKeys,
    effectiveMode,
  };
}

/**
 * Build plain-Chinese questions the Agent should ask the user before running heavy prepare/commit work.
 */
export function buildAgentQuestions({
  scopeConfirmed = false,
  platforms = ['douyin'],
  scopes = ['favorite'],
  platformScopes = null,
  schedule = {},
  topN = 15,
  coldStartScopeKeys = [],
  coldStartCounts = {},
  incrementalNewCount = 0,
  creatorSelectionPools = [],
  creatorsNeedingAction = [],
  inboxBacklogCount = 0,
  storageStatus = null,
} = {}) {
  const questions = [];
  const scopeDesc = formatPlatformScopesSummary(platforms, scopes, platformScopes);
  const freqLabel =
    schedule?.frequency === 'manual'
      ? '仅手动同步（不主动催收）'
      : schedule?.frequency === 'weekly'
        ? `每周 ${schedule?.time || '23:00'} 提醒`
        : schedule?.frequency === 'every_3_days'
          ? `每 3 天 ${schedule?.time || '23:00'} 提醒`
          : `每天 ${schedule?.time || '23:00'} 提醒`;

  if (!scopeConfirmed) {
    questions.push({
      id: 'initial_scope_confirm',
      priority: 'high',
      topic: '首次范围与同步节奏',
      question: `首次接入前想确认一下：各个平台可以分别设置只收「收藏」还是也收「点赞/喜爱」（当前各平台范围：${scopeDesc}），以及同步提醒节奏（当前「${freqLabel}」；平时没空看也可以改成每 3 天/每周/仅手动）可以吗？`,
      recommended_option: '按当前各平台默认开跑',
      options: ['按当前各平台默认开跑', '按平台单独调整收藏/点赞', '改成仅手动/每3天提醒'],
    });
  }

  const nonEmptyNewCold = (Array.isArray(coldStartScopeKeys) ? coldStartScopeKeys : []).filter(
    (k) => Number(coldStartCounts?.[k] || 0) > 0
  );
  if (scopeConfirmed && nonEmptyNewCold.length > 0) {
    const desc = nonEmptyNewCold
      .map((k) => {
        const [p, s] = k.split(':');
        const pName = PLATFORM_SHORT_NAMES[p] || p;
        const sLabel = PLATFORM_SCOPE_DISPLAY[p]?.[s] || (s === 'like' ? '喜爱' : '收藏');
        return `${pName} 的「${sLabel}」（扫到 ${coldStartCounts[k]} 条历史未收）`;
      })
      .join('、');
    questions.push({
      id: 'new_source_cold_start',
      priority: 'high',
      topic: '新开平台/范围首次冷启动',
      question: `检测到你新开启了 ${desc}。为避免一次塞进太多旧视频，建议先各挑最有价值的 Top ${topN} 条穿透，其余历史自动归入冷库以后不再打扰，你觉得行吗？`,
      recommended_option: `各挑 Top ${topN} 条精华并归档其余`,
      options: [`各挑 Top ${topN} 条精华`, '我指定只看哪类主题', '暂缓这个新平台'],
    });
  }

  const backlogThreshold = Math.max(0, Number(schedule?.inbox_backlog_ask_threshold ?? 40));
  if (backlogThreshold > 0 && inboxBacklogCount >= backlogThreshold) {
    questions.push({
      id: 'inbox_backlog_check',
      priority: 'normal',
      topic: '未看积压提醒',
      question: `你库里「待检阅」还有 ${inboxBacklogCount} 条没顾上看（超过你设的 ${backlogThreshold} 条提醒线）。这次要照常把新视频都收进来，还是只追重点博主新作 / 先歇两天？`,
      recommended_option: '只追重点博主新作，其余先缓一缓',
      options: ['只追重点博主新作', '照常全收新收藏', '这次先不收了'],
    });
  }

  const batchThreshold = Math.max(0, Number(schedule?.large_batch_ask_threshold ?? 25));
  if (batchThreshold > 0 && incrementalNewCount > batchThreshold) {
    questions.push({
      id: 'large_batch_confirm',
      priority: 'high',
      topic: '单次新增条数较多',
      question: `这次新增了 ${incrementalNewCount} 条视频（超过 ${batchThreshold} 条询问线），全部穿透比较耗时耗额度。你希望全部收、只收最近 3 天的，还是先挑最有价值的 Top 15？`,
      recommended_option: '先挑最有价值的 Top 15',
      options: ['先挑 Top 15 精华', '只收最近 3 天新增', '全部穿透'],
    });
  }

  if (Array.isArray(creatorsNeedingAction) && creatorsNeedingAction.length > 0) {
    const names = creatorsNeedingAction.map((c) => `@${c.nickname}`).join('、');
    questions.push({
      id: 'creator_action_needed',
      priority: 'high',
      topic: '重点博主确认',
      question: `重点关注的 ${names} 需要你确认一下（如重名候选选第几个，或核对昵称拼写）。`,
      recommended_option: '按候选列表确认对应博主',
      options: ['回复对应序号', '暂跳过该博主'],
    });
  }

  if (Array.isArray(creatorSelectionPools) && creatorSelectionPools.length > 0) {
    const names = creatorSelectionPools.map((c) => `@${c.nickname}`).join('、');
    questions.push({
      id: 'creator_initial_curation',
      priority: 'normal',
      topic: '重点博主历史精品方向',
      question: `刚重点关注的 ${names} 历史作品比较多，如果你有特别想先看的方向（比如教程/底层认知/某话题）可以告诉我，不然我就按你的偏好挑近 1 年最值的 15 条加近 48 小时新作啦。`,
      recommended_option: '按我的偏好直接挑 15 条 + 48h 新作',
      options: ['按偏好直接挑', '我指定想看的主题'],
    });
  }

  if (storageStatus && (storageStatus.over_limit || Number(storageStatus.usage_pct || 0) >= 80)) {
    questions.push({
      id: 'storage_guard_ask',
      priority: 'normal',
      topic: '本地空间提醒',
      question: `目前软件 + 视频已占用 ${storageStatus.total_label} / ${storageStatus.max_limit_gb}G（${storageStatus.usage_pct}%）。要不要顺手把「已吸收」旧视频的本地 MP4 缓存清掉（笔记和关键帧永久保留），或者把上限调大一点？`,
      recommended_option: '保留笔记关键帧，清理已吸收视频缓存',
      options: ['清理已吸收旧视频缓存', '把空间上限调大到 20G', '暂时不动'],
    });
  }

  return questions;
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

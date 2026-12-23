import crypto from 'node:crypto';

export const STANDARD_PLATFORMS = ['douyin', 'channels', 'bilibili', 'xiaohongshu', 'kuaishou', 'youtube', 'other'];

// 轻量默认参考分类（活人日常用语，绝不强制限制；Agent 与用户均可自由新建任意 2~10 字自然分类）
export const STANDARD_CATEGORIES = [
  'AI编程与建站',
  'AI效率与工具',
  '视频与视觉创作',
  '搞钱与副业',
  '学习与考试',
  '动手教程',
  '生活与好物',
  '思考与观察',
];

// 去八股化的人话体裁（向下兼容历史旧词）
export const STANDARD_TYPES = [
  '动手教程',
  '好物工具',
  '案例复盘',
  '避坑对比',
  '想法观点',
];

export const LEGACY_TYPE_MAP = {
  实操步骤: '动手教程',
  工具资源: '好物工具',
  案例拆解: '案例复盘',
  清单避坑: '避坑对比',
  观点金句: '想法观点',
};

export const PENETRATION_LEVELS = ['L4', 'L3', 'L2', 'L1', 'L0'];

export const MUSIC_COMPLIANCE_NOTE =
  '仅供本地学习、音轨试听与节奏分析使用；公开或商业发布成片前，请替换为平台正版曲库或免版权授权音频。';

export function normalizeMusicMeta(raw) {
  if (!raw || typeof raw !== 'object') return null;
  let obj = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object') return null;
  const title = String(obj.title || '').trim().slice(0, 120);
  const author = String(obj.author || '').trim().slice(0, 80);
  const album = String(obj.album || '').trim().slice(0, 100);
  const musicId = String(obj.music_id || '').trim().slice(0, 64);
  const platform = String(obj.platform || '').trim().toLowerCase().slice(0, 24);
  const isOrig = Boolean(obj.is_original_sound || obj.source_kind === 'original_sound');
  const sourceKind = isOrig ? 'original_sound' : (obj.source_kind === 'bgm' ? 'bgm' : '');
  const durationSec = Math.max(0, Number(obj.duration_sec || 0) || 0);
  const coverUrl = sanitizeHttpUrl(obj.cover_url || '');
  const localAudioPath = sanitizeMediaRef(obj.local_audio_path || '');
  const audioCodec = String(obj.audio_codec || '').trim().toLowerCase().slice(0, 24);
  const audioBitrateKbps = Math.max(0, Math.round(Number(obj.audio_bitrate_kbps || 0) || 0));
  const audioSizeBytes = Math.max(0, Math.round(Number(obj.audio_size_bytes || 0) || 0));
  const bpm = Math.max(0, Math.min(300, Math.round(Number(obj.bpm || 0) || 0)));
  const beatConfidence = Math.max(0, Math.min(1, Number(obj.beat_confidence || 0) || 0));
  const beatMarkers = Array.isArray(obj.beat_markers_sec)
    ? [...new Set(obj.beat_markers_sec.map((x) => Number(Number(x).toFixed(2))).filter((n) => Number.isFinite(n) && n >= 0))].sort((a, b) => a - b).slice(0, 160)
    : [];
  const highlightBeats = Array.isArray(obj.highlight_beats_sec)
    ? [...new Set(obj.highlight_beats_sec.map((x) => Number(Number(x).toFixed(2))).filter((n) => Number.isFinite(n) && n >= 0))].sort((a, b) => a - b).slice(0, 24)
    : [];
  const energyProfile = Array.isArray(obj.energy_profile)
    ? obj.energy_profile.map((x) => Math.max(0, Math.min(100, Math.round(Number(x) || 0)))).slice(0, 64)
    : [];
  const viralStartSec = Math.max(0, Number(obj.viral_start_sec || 0) || 0);
  const viralEndSec = Math.max(0, Number(obj.viral_end_sec || 0) || 0);
  const detectedVia = String(obj.detected_via || '').trim().slice(0, 48);
  const extractedAt = String(obj.extracted_at || '').trim().slice(0, 40);

  const hasContent = Boolean(
    title || author || album || musicId || localAudioPath || bpm > 0 || beatMarkers.length > 0 || energyProfile.length > 0
  );
  if (!hasContent) return null;

  return {
    title,
    author,
    album,
    music_id: musicId,
    platform,
    source_kind: sourceKind || (title ? 'bgm' : ''),
    is_original_sound: isOrig,
    duration_sec: Number(durationSec.toFixed(2)),
    cover_url: coverUrl,
    local_audio_path: localAudioPath,
    audio_codec: audioCodec,
    audio_bitrate_kbps: audioBitrateKbps,
    audio_size_bytes: audioSizeBytes,
    bpm,
    beat_confidence: Number(beatConfidence.toFixed(3)),
    beat_markers_sec: beatMarkers,
    highlight_beats_sec: highlightBeats,
    energy_profile: energyProfile,
    viral_start_sec: Number(viralStartSec.toFixed(1)),
    viral_end_sec: Number(viralEndSec.toFixed(1)),
    detected_via: detectedVia,
    extracted_at: extractedAt,
    compliance_note: MUSIC_COMPLIANCE_NOTE,
  };
}

export function mergeMusicMeta(existingRaw, incomingRaw) {
  const ex = normalizeMusicMeta(existingRaw);
  const inc = normalizeMusicMeta(incomingRaw);
  if (!ex && !inc) return null;
  if (!ex) return inc;
  if (!inc) return ex;
  const preferPlatformVia = (a, b) => {
    const isPlat = (v) => v && v !== 'ffmpeg_numpy_rhythm';
    if (isPlat(a)) return a;
    if (isPlat(b)) return b;
    return b || a;
  };
  return normalizeMusicMeta({
    title: inc.title || ex.title,
    author: inc.author || ex.author,
    album: inc.album || ex.album,
    music_id: inc.music_id || ex.music_id,
    platform: ex.platform || inc.platform,
    source_kind: ex.is_original_sound || inc.is_original_sound ? 'original_sound' : (inc.source_kind || ex.source_kind),
    is_original_sound: Boolean(ex.is_original_sound || inc.is_original_sound),
    duration_sec: inc.duration_sec > 0 ? inc.duration_sec : ex.duration_sec,
    cover_url: inc.cover_url || ex.cover_url,
    local_audio_path: inc.local_audio_path || ex.local_audio_path,
    audio_codec: inc.audio_codec || ex.audio_codec,
    audio_bitrate_kbps: inc.audio_bitrate_kbps || ex.audio_bitrate_kbps,
    audio_size_bytes: inc.audio_size_bytes || ex.audio_size_bytes,
    bpm: inc.bpm > 0 ? inc.bpm : ex.bpm,
    beat_confidence: inc.beat_confidence > 0 ? inc.beat_confidence : ex.beat_confidence,
    beat_markers_sec: inc.beat_markers_sec.length > 0 ? inc.beat_markers_sec : ex.beat_markers_sec,
    highlight_beats_sec: inc.highlight_beats_sec.length > 0 ? inc.highlight_beats_sec : ex.highlight_beats_sec,
    energy_profile: inc.energy_profile.length > 0 ? inc.energy_profile : ex.energy_profile,
    viral_start_sec: inc.viral_end_sec > inc.viral_start_sec ? inc.viral_start_sec : ex.viral_start_sec,
    viral_end_sec: inc.viral_end_sec > inc.viral_start_sec ? inc.viral_end_sec : ex.viral_end_sec,
    detected_via: preferPlatformVia(ex.detected_via, inc.detected_via),
    extracted_at: inc.extracted_at || ex.extracted_at,
  });
}

export function getBeijingDateString(date = new Date()) {
  const parts = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const y = parts.find((p) => p.type === 'year')?.value || '2026';
  const m = parts.find((p) => p.type === 'month')?.value || '01';
  const d = parts.find((p) => p.type === 'day')?.value || '01';
  return `${y}-${m}-${d}`;
}

export function sanitizeHttpUrl(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const match = raw.match(/https?:\/\/[^\s<>"'`）)】\]]+/i);
  if (!match) return '';
  const candidate = match[0].replace(/[.,;!?，。；！？]+$/, '');
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.href;
  } catch {
    return '';
  }
}

export function sanitizeMediaRef(raw) {
  if (!raw || typeof raw !== 'string') return '';
  const s = raw.trim();
  if (!s) return '';
  if (
    s.startsWith('/api/media/') ||
    s.startsWith('/api/demo-assets/') ||
    s.startsWith('/api/distillery-assets/') ||
    s.startsWith('data:image/svg+xml;base64,')
  ) {
    return s;
  }
  if (/^https?:\/\//i.test(s)) return sanitizeHttpUrl(s);
  // Relative media path under data/media/
  const clean = s.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!clean || clean.includes('..')) return '';
  return `/api/media/${clean}`;
}

export function detectPlatform(rawPlatform, url = '') {
  const p = String(rawPlatform || '').trim().toLowerCase();
  if (/channels|wechat|weixin|视频号|微信视频号|finder/.test(p)) return 'channels';
  if (/kuaishou|快手|^ks$/.test(p)) return 'kuaishou';
  if (/douyin|抖音|^dy$/.test(p)) return 'douyin';
  if (/bili|b站|哔哩/.test(p)) return 'bilibili';
  if (/xhs|xiaohongshu|小红书/.test(p)) return 'xiaohongshu';
  if (/youtube|yt|油管/.test(p)) return 'youtube';

  const u = String(url || '').toLowerCase();
  if (/channels\.weixin\.qq\.com|finder\.video\.qq\.com|weixin\.qq\.com\/sph/.test(u)) return 'channels';
  if (/kuaishou\.com|chenzhongtech\.com|v\.kuaishou\.com/.test(u)) return 'kuaishou';
  if (/douyin\.com|iesdouyin\.com/.test(u)) return 'douyin';
  if (/bilibili\.com|b23\.tv/.test(u)) return 'bilibili';
  if (/xiaohongshu\.com|xhslink\.com/.test(u)) return 'xiaohongshu';
  if (/youtube\.com|youtu\.be/.test(u)) return 'youtube';
  return 'douyin';
}

export function extractPlatformVideoId(platform, raw) {
  if (!raw) return '';
  const s = String(raw).trim();
  if (platform === 'douyin') {
    if (/^\d{15,22}$/.test(s)) return s;
    const m1 = s.match(/\/(?:video|note|slides)\/(\d{15,22})/);
    if (m1) return m1[1];
    const m2 = s.match(/[?&](?:modal_id|aweme_id|item_id)=(\d{15,22})/);
    if (m2) return m2[1];
  }
  if (platform === 'bilibili') {
    const bv = s.match(/(BV[0-9A-Za-z]{10})/);
    if (bv) return bv[1];
  }
  if (platform === 'xiaohongshu') {
    const xhs = s.match(/\/(?:explore|discovery\/item)\/([0-9a-f]{24})/i);
    if (xhs) return xhs[1];
    if (/^[0-9a-f]{24}$/i.test(s)) return s;
  }
  if (platform === 'kuaishou') {
    const ks1 = s.match(/\/short-video\/([A-Za-z0-9_-]{6,32})/);
    if (ks1) return ks1[1];
    const ks2 = s.match(/[?&]photoId=([A-Za-z0-9_-]{6,32})/);
    if (ks2) return ks2[1];
    if (/^[A-Za-z0-9_-]{8,32}$/.test(s) && !/^https?$/i.test(s)) return s;
  }
  if (platform === 'channels') {
    const ch1 = s.match(/[?&](?:exportId|objectId|feedId)=([A-Za-z0-9_-]{8,96})/);
    if (ch1) return ch1[1];
    const ch2 = s.match(/\/sph\/([A-Za-z0-9_-]{6,32})/);
    if (ch2) return ch2[1];
    if (/^[A-Za-z0-9_-]{8,64}$/.test(s) && !/^https?$/i.test(s)) return s;
  }
  if (platform === 'youtube') {
    const yt = s.match(/(?:v=|youtu\.be\/|shorts\/)([A-Za-z0-9_-]{11})/);
    if (yt) return yt[1];
  }
  return '';
}

export function computeVideoKey(platform, url, author, title, explicitVid = '') {
  const vid = extractPlatformVideoId(platform, explicitVid) || extractPlatformVideoId(platform, url);
  if (vid) return `${platform}:${vid}`;

  const cleanUrl = sanitizeHttpUrl(url);
  if (cleanUrl) {
    const dyShort = cleanUrl.match(/v\.douyin\.com\/([A-Za-z0-9_-]{4,24})/i);
    if (dyShort) return `douyin_short:${dyShort[1]}`;
    try {
      const u = new URL(cleanUrl);
      const drop = ['utm_source', 'utm_medium', 'utm_campaign', 'share_id', 'timestamp', 'u_code', 'iid', 'did', 'spm_id_from', 'vd_source'];
      for (const k of drop) u.searchParams.delete(k);
      const norm = `${u.origin}${u.pathname.replace(/\/+$/, '')}${u.search}`.toLowerCase();
      return `url:${crypto.createHash('sha1').update(norm).digest('hex').slice(0, 16)}`;
    } catch {}
  }
  const seed = `${platform}|${String(author || '').trim().toLowerCase()}|${String(title || '').trim().toLowerCase().replace(/[\s\p{P}]+/gu, '')}`;
  return `hash:${crypto.createHash('sha1').update(seed).digest('hex').slice(0, 16)}`;
}

export function normalizeDate(raw, fallback = '') {
  if (raw === undefined || raw === null || raw === '') return fallback;
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 946684800) {
    return getBeijingDateString(new Date(raw > 1e12 ? raw : raw * 1000));
  }
  const s = String(raw).trim();
  if (!s || /^(无|未知|留空|空|none|null|n\/a|-|--)$/i.test(s)) return fallback;
  if (/^\d{10}$/.test(s)) return getBeijingDateString(new Date(Number(s) * 1000));
  if (/^\d{13}$/.test(s)) return getBeijingDateString(new Date(Number(s)));

  let m = s.match(/(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/);
  if (m) {
    const mo = m[2].padStart(2, '0');
    const d = m[3].padStart(2, '0');
    if (+mo >= 1 && +mo <= 12 && +d >= 1 && +d <= 31) return `${m[1]}-${mo}-${d}`;
  }
  m = s.match(/^(\d{1,2})[-/.月](\d{1,2})日?$/);
  if (m) {
    const curYear = getBeijingDateString().slice(0, 4);
    return `${curYear}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  }
  if (/今天|今日/.test(s)) return getBeijingDateString();
  if (/昨天|昨日/.test(s)) return getBeijingDateString(new Date(Date.now() - 86400_000));
  return fallback;
}

export function normalizeDuration(raw) {
  if (raw === undefined || raw === null || raw === '') return '';
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    if (raw <= 0) return '';
    const secs = raw > 10000 ? Math.round(raw / 1000) : Math.round(raw);
    const h = Math.floor(secs / 3600);
    const m = Math.floor((secs % 3600) / 60);
    const s = secs % 60;
    return h > 0
      ? `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
      : `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  const s = String(raw).trim();
  if (!s || /^(无|未知|留空|空|none|null|-|--)$/i.test(s)) return '';
  const colon = s.match(/(\d{1,2}:)?\d{1,2}:\d{2}/);
  if (colon) return colon[0];
  const cn = s.match(/(?:(\d+)\s*分)?\s*(\d+)\s*秒/);
  if (cn) return `${String(Number(cn[1] || 0)).padStart(2, '0')}:${String(Number(cn[2] || 0)).padStart(2, '0')}`;
  const numOnly = s.match(/^(\d{1,7})\s*s?$/i);
  if (numOnly) return normalizeDuration(Number(numOnly[1]));
  return s.slice(0, 12);
}

export function normalizeCount(raw) {
  if (raw === undefined || raw === null || raw === '') return 0;
  if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, Math.round(raw));
  const s = String(raw).trim().replace(/,/g, '');
  const wan = s.match(/([\d.]+)\s*[wW万]/);
  if (wan) return Math.round(Number(wan[1]) * 10000);
  const num = s.match(/\d+/);
  return num ? Number(num[0]) : 0;
}

export function normalizeSourceList(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (/对标|benchmark|复利|拆解/.test(s)) return '对标';
  if (/both|双|赞\+藏|藏\+赞|赞藏|收藏\+喜爱|喜爱\+收藏/.test(s)) return '赞+藏';
  if (/博主|creator|follow|关注/.test(s)) return '关注博主';
  if (/like|赞|点赞|喜爱|红心|喜欢/.test(s)) return '喜爱';
  return '收藏';
}

export function normalizeDeepInsights(raw) {
  let obj = raw;
  if (typeof obj === 'string') {
    const trimmed = obj.trim();
    if (!trimmed) return null;
    try {
      obj = JSON.parse(trimmed);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
  const normArr = (val, maxLen = 6, itemMax = 180) => {
    if (!val) return [];
    const list = Array.isArray(val) ? val : String(val).split(/\r?\n/);
    const out = [];
    for (const rawItem of list) {
      const s = String(rawItem || '').trim().replace(/^[-*•·]\s*/, '').trim();
      if (s && !out.includes(s)) out.push(s.slice(0, itemMax));
      if (out.length >= maxLen) break;
    }
    return out;
  };
  const concepts = Array.isArray(obj.concepts)
    ? obj.concepts
        .filter((c) => c && typeof c === 'object')
        .map((c) => ({
          term: String(c.term || c.name || '').trim().slice(0, 48),
          plain: String(c.plain || c.meaning || c.desc || '').trim().slice(0, 220),
          ...(c.analogy ? { analogy: String(c.analogy).trim().slice(0, 140) } : {}),
        }))
        .filter((c) => c.term && c.plain)
        .slice(0, 8)
    : [];
  const coreMechanism = String(obj.core_mechanism || '').trim().slice(0, 600);
  const personalizedAngle = String(obj.personalized_angle || '').trim().slice(0, 400);
  const mentalModels = normArr(obj.mental_models, 6, 160);
  const counterpoints = normArr(obj.counterpoints, 6, 200);
  const actionScenarios = normArr(obj.action_scenarios, 6, 200);
  const breadthLinks = normArr(obj.breadth_links, 6, 180);
  const followUpQuestions = normArr(obj.follow_up_questions, 5, 160);
  const hasAny =
    Boolean(coreMechanism || personalizedAngle) ||
    mentalModels.length > 0 ||
    counterpoints.length > 0 ||
    concepts.length > 0 ||
    actionScenarios.length > 0 ||
    breadthLinks.length > 0 ||
    followUpQuestions.length > 0;
  if (!hasAny) return null;
  return {
    core_mechanism: coreMechanism,
    mental_models: mentalModels,
    counterpoints,
    concepts,
    action_scenarios: actionScenarios,
    breadth_links: breadthLinks,
    follow_up_questions: followUpQuestions,
    personalized_angle: personalizedAngle,
    ...(obj.updated_at ? { updated_at: String(obj.updated_at) } : {}),
  };
}

export function normalizeDeconstruct(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const hookType = String(raw.hook_type || '').trim().slice(0, 32);
  const hookLine = String(raw.hook_line || '').trim().slice(0, 220);
  const hookWhy = String(raw.hook_why || '').trim().slice(0, 320);
  const pacingSegments = Array.isArray(raw.pacing_segments)
    ? raw.pacing_segments
        .filter((s) => s && typeof s === 'object')
        .map((s) => ({
          phase: String(s.phase || '段落').trim().slice(0, 24),
          start: String(s.start || '00:00').trim().slice(0, 12),
          end: String(s.end || '').trim().slice(0, 12),
          summary: String(s.summary || '').trim().slice(0, 180),
          color: ['rose', 'amber', 'blue', 'violet', 'emerald', 'cyan'].includes(String(s.color || ''))
            ? String(s.color)
            : 'blue',
        }))
        .slice(0, 10)
    : [];
  const viralDrivers = Array.isArray(raw.viral_drivers)
    ? raw.viral_drivers.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 8)
    : [];
  const commentTopics = Array.isArray(raw.comment_topics)
    ? raw.comment_topics.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 8)
    : [];
  const remixSkeleton = String(raw.remix_skeleton || '').trim().slice(0, 2000);
  const storyboard = Array.isArray(raw.storyboard)
    ? raw.storyboard
        .filter((s) => s && typeof s === 'object')
        .map((s) => ({
          time: String(s.time || '').trim().slice(0, 20),
          shot: String(s.shot || '').trim().slice(0, 40),
          visual: String(s.visual || '').trim().slice(0, 240),
          script: String(s.script || '').trim().slice(0, 320),
          sfx: String(s.sfx || '').trim().slice(0, 120),
        }))
        .slice(0, 16)
    : [];
  const hasAny =
    Boolean(hookType || hookLine || hookWhy || remixSkeleton) ||
    pacingSegments.length > 0 ||
    viralDrivers.length > 0 ||
    commentTopics.length > 0 ||
    storyboard.length > 0;
  if (!hasAny) return null;
  return {
    hook_type: hookType,
    hook_line: hookLine,
    hook_why: hookWhy,
    pacing_segments: pacingSegments,
    viral_drivers: viralDrivers,
    comment_topics: commentTopics,
    remix_skeleton: remixSkeleton,
    storyboard,
    deconstructed_at: String(raw.deconstructed_at || new Date().toISOString()),
  };
}

export function mergeSourceList(oldVal, newVal) {
  const a = normalizeSourceList(oldVal);
  const b = normalizeSourceList(newVal);
  if (a === '赞+藏' || b === '赞+藏') return '赞+藏';
  if (a === '关注博主' && b !== '关注博主') return b;
  if (b === '关注博主' && a !== '关注博主') return a;
  if (a !== b) return '赞+藏';
  return b;
}

export function normalizeCategory(raw) {
  const s = String(raw || '').trim().replace(/^#+/, '').trim();
  if (!s || /^(无|未知|留空|空|其他|未分类|none|null)$/i.test(s)) return '未分类';
  // 允许 Agent 与用户自由创建自然通俗的自定义分类（不再强行压回刻板四字词）
  return s.slice(0, 14);
}

export function normalizeContentType(raw, steps = [], resources = []) {
  const s = String(raw || '').trim();
  if (STANDARD_TYPES.includes(s)) return s;
  if (LEGACY_TYPE_MAP[s]) return LEGACY_TYPE_MAP[s];
  if (/工具|资源|软件|网站|开源|神器|好物/i.test(s)) return '好物工具';
  if (/步|教程|实操|操作|流程|教学|动手/i.test(s)) return '动手教程';
  if (/案例|拆解|复盘|分析|方法论/i.test(s)) return '案例复盘';
  if (/清单|避坑|合集|对比|排行|测评|总结/i.test(s)) return '避坑对比';
  if (/观点|金句|认知|分享|口播|思考|想法/i.test(s)) return '想法观点';
  if (steps.length >= 2) return '动手教程';
  if (resources.length >= 1) return '好物工具';
  return '想法观点';
}

export function normalizeRating(raw) {
  if (raw === undefined || raw === null || raw === '') return 0;
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const r = Math.round(raw);
    return r >= 1 && r <= 5 ? r : 0;
  }
  const s = String(raw).trim();
  const stars = (s.match(/[★⭐]/g) || []).length;
  if (stars >= 1 && stars <= 5) return stars;
  const m = s.match(/([1-5])(?:\s*[/／]\s*5|\s*[星分])?/);
  return m ? Number(m[1]) : 0;
}

export function normalizeAdFlag(raw) {
  const s = String(raw || '').trim();
  if (!s || /^(无|否|没有|正常|纯干货|none|false|0)$/i.test(s)) return '无';
  if (/纯带货|硬广|纯广|广告/i.test(s)) return '纯带货';
  if (/软广|恰饭|推广|引流|卖课/i.test(s)) return '软广';
  if (/标题党|水|注水|情绪/i.test(s)) return '标题党';
  return '无';
}

export function normalizeComments(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    if (!item) continue;
    if (typeof item === 'string') {
      const t = item.trim();
      if (t) out.push({ user: '网友', text: t.slice(0, 360), digg_count: 0, is_author: false, is_pinned: false });
    } else if (typeof item === 'object') {
      const text = String(item.text || item.content || '').trim();
      if (!text) continue;
      const entry = {
        user: String(item.user || item.nickname || '匿名用户').trim().slice(0, 32),
        text: text.slice(0, 360),
        digg_count: normalizeCount(item.digg_count ?? item.likes ?? 0),
        is_author: Boolean(item.is_author),
        is_pinned: Boolean(item.is_pinned),
      };
      if (item.author_reply) entry.author_reply = String(item.author_reply).trim().slice(0, 260);
      out.push(entry);
    }
    if (out.length >= 15) break;
  }
  return out;
}

export function normalizeKeyframes(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    if (!item) continue;
    if (typeof item === 'string') {
      const src = sanitizeMediaRef(item);
      if (src) out.push({ timestamp: '', src, caption: '' });
    } else if (typeof item === 'object') {
      const src = sanitizeMediaRef(item.src || item.path || item.url || '');
      if (src) {
        out.push({
          timestamp: String(item.timestamp || item.ts || '').slice(0, 16),
          src,
          caption: String(item.caption || item.label || '').slice(0, 120),
        });
      }
    }
    if (out.length >= 16) break;
  }
  return out;
}

export function inferPenetrationLevel(explicitLevel, { transcript = '', keyframes = [], contactSheet = '', tldr = '', keyPoints = [] }) {
  const raw = String(explicitLevel || '').trim().toUpperCase();
  if (['L4', 'L3', 'L2', 'L1', 'L0'].includes(raw)) return raw;
  const hasTranscript = String(transcript || '').trim().length >= 30;
  const hasFrames = keyframes.length >= 2 || Boolean(contactSheet);
  const hasSummary = Boolean(tldr) || keyPoints.length > 0;
  if (hasTranscript && hasFrames) return 'L4';
  if (hasTranscript) return 'L3';
  if (hasFrames) return 'L2';
  if (hasSummary) return 'L1';
  return 'L0';
}

export function normalizeList(raw) {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw.map((x) => String(x || '')) : String(raw).split(/\r?\n/);
  const cleaned = [];
  for (const line of items) {
    const t = line.trim().replace(/^[-*•·▪▫►▶]\s*/, '').replace(/^\d+[.、)）]\s*/, '').trim();
    if (!t || /^(无|没有|暂无|留空|空|none|null|n\/a|-|--)$/i.test(t)) continue;
    if (!cleaned.includes(t)) cleaned.push(t);
  }
  return cleaned;
}

export function normalizeTags(raw) {
  if (!raw) return [];
  const list = Array.isArray(raw)
    ? raw.flatMap((x) => String(x || '').split(/[,，、;/|]+/))
    : String(raw).split(/[,，、;/|\r\n]+/);
  const tags = [];
  for (const piece of list) {
    const t = piece.trim().replace(/^#+/, '').replace(/^[-*•]\s*/, '').trim();
    if (!t || /^(无|留空|空|none|null)$/i.test(t) || t.length > 24) continue;
    if (!tags.includes(t)) tags.push(t);
    if (tags.length >= 8) break;
  }
  return tags;
}

function cleanPlaceholder(val) {
  const s = String(val ?? '').trim();
  if (!s) return '';
  if (/^(无|没有|暂无|未知|留空|空|none|null|n\/a|-|--|（.*?留空.*?）|\(.*?留空.*?\))$/i.test(s)) return '';
  return s;
}

function normalizeRecord(rawObj, rawText = '') {
  const today = getBeijingDateString();
  let url = sanitizeHttpUrl(rawObj.url || rawObj.link || rawObj['链接'] || rawObj['视频链接'] || rawText);
  const platform = detectPlatform(rawObj.platform || rawObj['平台'], url);
  const explicitVid = extractPlatformVideoId(platform, rawObj.video_id || rawObj.vid || rawObj.aweme_id || rawObj.bvid || rawObj['视频ID'] || '');
  if (!url && explicitVid) {
    if (platform === 'douyin') url = `https://www.douyin.com/video/${explicitVid}`;
    else if (platform === 'bilibili') url = `https://www.bilibili.com/video/${explicitVid}`;
    else if (platform === 'xiaohongshu') url = `https://www.xiaohongshu.com/explore/${explicitVid}`;
    else if (platform === 'kuaishou') url = `https://www.kuaishou.com/short-video/${explicitVid}`;
    else if (platform === 'youtube') url = `https://www.youtube.com/watch?v=${explicitVid}`;
  }

  const coverUrl = sanitizeMediaRef(rawObj.cover_url || rawObj.cover || rawObj['封面'] || rawObj['封面图'] || '');
  const localVideoPath = sanitizeMediaRef(rawObj.local_video_path || rawObj.local_video || '');
  const author = cleanPlaceholder(rawObj.author || rawObj.nickname || rawObj.creator || rawObj['博主'] || rawObj['作者'] || rawObj['up主']);
  const authorSecUid = cleanPlaceholder(rawObj.author_sec_uid || rawObj.sec_uid || '');
  const authorAvatar = sanitizeMediaRef(rawObj.author_avatar || rawObj.avatar_url || '');
  let title = cleanPlaceholder(rawObj.title || rawObj.desc || rawObj['标题'] || rawObj['视频标题']);

  const keyPoints = normalizeList(rawObj.key_points || rawObj.points || rawObj['核心要点'] || rawObj['要点']);
  const steps = normalizeList(rawObj.steps || rawObj.checklist || rawObj['实操步骤'] || rawObj['步骤']);
  const resources = normalizeList(rawObj.resources || rawObj.tools || rawObj['提及资源'] || rawObj['工具资源'] || rawObj['工具']);
  const pitfalls = cleanPlaceholder(rawObj.pitfalls || rawObj.caveats || rawObj.prerequisites || rawObj['前提与避坑'] || rawObj['避坑提醒'] || rawObj['前提限制']);
  const plainExplainer = cleanPlaceholder(rawObj.plain_explainer || rawObj.explainer || rawObj['通俗解读'] || rawObj['背景补充']);
  const deepInsights = normalizeDeepInsights(rawObj.deep_insights || rawObj.deep_insights_json);
  const musicMeta = normalizeMusicMeta(rawObj.music_meta || rawObj.music_meta_json);
  const commentHighlights = cleanPlaceholder(rawObj.comment_highlights || rawObj['评论区精华'] || rawObj['热评总结'] || '');
  const comments = normalizeComments(rawObj.comments || rawObj.top_comments);
  const creatorZone = Boolean(rawObj.creator_zone);
  const workspaceScope = rawObj.workspace_scope === 'benchmark' ? 'benchmark' : 'vault';
  const deconstructObj = normalizeDeconstruct(rawObj.deconstruct || rawObj.deconstruct_json);
  const rawDeconstructStatus = String(rawObj.deconstruct_status || '').trim();
  const deconstructStatus = ['none', 'queued_next', 'queued_now', 'running', 'done'].includes(rawDeconstructStatus)
    ? rawDeconstructStatus
    : deconstructObj
      ? 'done'
      : 'none';
  const benchmarkNote = cleanPlaceholder(rawObj.benchmark_note || '');
  const benchmarkNiche = cleanPlaceholder(rawObj.benchmark_niche || '');
  const extraNotes = cleanPlaceholder(rawObj.extra_notes || rawObj.notes || rawObj['补充说明'] || rawObj['避坑']);
  const transcript = cleanPlaceholder(rawObj.transcript || rawObj.verbatim || rawObj['逐字稿'] || rawObj['全文转写']);
  const keyframes = normalizeKeyframes(rawObj.keyframes || rawObj.frames);
  const contactSheet = sanitizeMediaRef(rawObj.contact_sheet || rawObj.contact_sheet_path || '');
  let tldr = cleanPlaceholder(rawObj.tldr || rawObj.summary || rawObj['一句话总结'] || rawObj['核心结论'] || rawObj['摘要']);

  if (!tldr && keyPoints.length > 0) tldr = keyPoints[0].slice(0, 60);
  if (!tldr && extraNotes) tldr = extraNotes.split(/\r?\n/)[0].slice(0, 60);
  if (!title) {
    if (tldr) title = tldr.slice(0, 26);
    else if (keyPoints[0]) title = keyPoints[0].slice(0, 26);
    else if (author) title = `${author} 的视频收藏`;
    else return null;
  }

  const publishedAt = normalizeDate(rawObj.published_at ?? rawObj.create_time ?? rawObj['发布时间'], '');
  const collectedAt = normalizeDate(rawObj.collected_at ?? rawObj['收藏时间'] ?? rawObj['入库时间'], today);
  const duration = normalizeDuration(rawObj.duration ?? rawObj['时长']);
  const sourceList = normalizeSourceList(rawObj.source_list || rawObj['来源列表'] || rawObj['来源']);
  const diggCount = normalizeCount(rawObj.digg_count ?? rawObj.likes ?? rawObj['点赞数']);
  const commentCount = normalizeCount(rawObj.comment_count ?? rawObj.comments ?? rawObj['评论数']);
  const category = normalizeCategory(rawObj.category || rawObj['分类'] || rawObj['领域']);
  const contentType = normalizeContentType(rawObj.content_type || rawObj.type || rawObj['体裁'], steps, resources);
  const tags = normalizeTags(rawObj.tags || rawObj['标签']);
  const rating = normalizeRating(rawObj.rating ?? rawObj.score ?? rawObj['含金量'] ?? rawObj['评分']);
  const adFlag = normalizeAdFlag(rawObj.ad_flag || rawObj['推广标记'] || rawObj['广告标记']);
  const penetrationLevel = inferPenetrationLevel(rawObj.penetration_level || rawObj['穿透等级'], {
    transcript,
    keyframes,
    contactSheet,
    tldr,
    keyPoints,
  });
  const penetrationNote = cleanPlaceholder(rawObj.penetration_note || rawObj['穿透说明'] || '');
  const valueScore = Math.max(0, Math.min(100, Number(rawObj.value_score || 0) || 0));
  const videoKey = computeVideoKey(platform, url, author, title, explicitVid);

  return {
    video_key: videoKey,
    platform,
    title: title.slice(0, 120),
    url,
    author: author.slice(0, 60),
    author_sec_uid: authorSecUid.slice(0, 120),
    author_avatar: authorAvatar,
    published_at: publishedAt,
    collected_at: collectedAt,
    duration,
    cover_url: coverUrl,
    local_video_path: localVideoPath,
    source_list: sourceList,
    digg_count: diggCount,
    comment_count: commentCount,
    category,
    content_type: contentType,
    tags,
    rating,
    ad_flag: adFlag,
    penetration_level: penetrationLevel,
    penetration_note: penetrationNote,
    value_score: valueScore,
    keyframes,
    contact_sheet_path: contactSheet,
    tldr: tldr.slice(0, 220),
    key_points: keyPoints,
    steps,
    resources,
    pitfalls,
    plain_explainer: plainExplainer,
    deep_insights: deepInsights,
    music_meta: musicMeta,
    comment_highlights: commentHighlights,
    comments,
    creator_zone: workspaceScope === 'benchmark' ? false : creatorZone,
    workspace_scope: workspaceScope,
    deconstruct_status: deconstructStatus,
    deconstruct: deconstructObj,
    benchmark_note: benchmarkNote,
    benchmark_niche: benchmarkNiche,
    extra_notes: extraNotes,
    transcript,
    raw_text: (rawText || JSON.stringify(rawObj, null, 2)).trim(),
  };
}

const KEY_ALIASES = new Map([
  ['平台', 'platform'], ['platform', 'platform'],
  ['标题', 'title'], ['视频标题', 'title'], ['title', 'title'], ['desc', 'title'],
  ['视频id', 'video_id'], ['video_id', 'video_id'], ['vid', 'video_id'], ['bvid', 'video_id'],
  ['链接', 'url'], ['视频链接', 'url'], ['原链接', 'url'], ['url', 'url'], ['link', 'url'],
  ['博主', 'author'], ['作者', 'author'], ['up主', 'author'], ['author', 'author'], ['nickname', 'author'],
  ['发布时间', 'published_at'], ['发布日期', 'published_at'], ['published_at', 'published_at'], ['create_time', 'published_at'],
  ['收藏时间', 'collected_at'], ['收藏日期', 'collected_at'], ['collected_at', 'collected_at'],
  ['时长', 'duration'], ['duration', 'duration'],
  ['封面', 'cover_url'], ['封面图', 'cover_url'], ['cover_url', 'cover_url'],
  ['来源', 'source_list'], ['来源列表', 'source_list'], ['source_list', 'source_list'],
  ['点赞数', 'digg_count'], ['digg_count', 'digg_count'],
  ['评论数', 'comment_count'], ['comment_count', 'comment_count'],
  ['分类', 'category'], ['领域', 'category'], ['category', 'category'],
  ['体裁', 'content_type'], ['类型', 'content_type'], ['content_type', 'content_type'],
  ['标签', 'tags'], ['关键词', 'tags'], ['tags', 'tags'],
  ['含金量', 'rating'], ['评分', 'rating'], ['rating', 'rating'],
  ['推广标记', 'ad_flag'], ['广告标记', 'ad_flag'], ['ad_flag', 'ad_flag'],
  ['穿透等级', 'penetration_level'], ['penetration_level', 'penetration_level'],
  ['穿透说明', 'penetration_note'], ['penetration_note', 'penetration_note'],
  ['一句话总结', 'tldr'], ['核心结论', 'tldr'], ['tldr', 'tldr'], ['summary', 'tldr'],
  ['核心要点', 'key_points'], ['要点', 'key_points'], ['key_points', 'key_points'],
  ['实操步骤', 'steps'], ['步骤', 'steps'], ['steps', 'steps'],
  ['提及资源', 'resources'], ['工具资源', 'resources'], ['resources', 'resources'],
  ['前提与避坑', 'pitfalls'], ['避坑提醒', 'pitfalls'], ['前提限制', 'pitfalls'], ['pitfalls', 'pitfalls'], ['caveats', 'pitfalls'],
  ['通俗解读', 'plain_explainer'], ['背景补充', 'plain_explainer'], ['plain_explainer', 'plain_explainer'], ['explainer', 'plain_explainer'],
  ['评论区精华', 'comment_highlights'], ['热评总结', 'comment_highlights'], ['comment_highlights', 'comment_highlights'],
  ['补充说明', 'extra_notes'], ['避坑', 'extra_notes'], ['extra_notes', 'extra_notes'],
  ['逐字稿', 'transcript'], ['transcript', 'transcript'],
]);

const LIST_FIELDS = new Set(['key_points', 'steps', 'resources']);

function unwrapCodeFence(text) {
  const t = text.trim();
  const m = t.match(/^```(?:json|markdown|md|text|txt|yaml)?\s*\r?\n([\s\S]*?)\r?\n```$/i);
  return m ? m[1].trim() : t;
}

function tryParseJsonPayload(text) {
  const candidate = unwrapCodeFence(text);
  if (!candidate.startsWith('{') && !candidate.startsWith('[')) return null;
  try {
    const parsed = JSON.parse(candidate);
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed.items)
        ? parsed.items
        : Array.isArray(parsed.videos)
          ? parsed.videos
          : [parsed];
    const records = list.filter((x) => x && typeof x === 'object').map((x) => normalizeRecord(x)).filter(Boolean);
    return records.length > 0 ? records : null;
  } catch {
    return null;
  }
}

function parseKvBlock(blockText) {
  const lines = blockText.split(/\r?\n/);
  const obj = {};
  let currentKey = null;
  let recognized = 0;

  for (const rawLine of lines) {
    const stripped = rawLine.trim();
    if (!stripped) continue;
    const kv = stripped.match(/^(?:[-*•]\s*)?(?:\*\*|__)?(?:【([^】]+)】|([A-Za-z_\u4e00-\u9fa5]{1,12}))(?:\*\*|__)?\s*[:：]?\s*(.*)$/);
    if (kv) {
      const rawKey = (kv[1] || kv[2] || '').trim().toLowerCase();
      const mapped = KEY_ALIASES.get(rawKey);
      const hasSep = Boolean(kv[1]) || /[:：]/.test(stripped.slice(0, (kv[2] || '').length + 8));
      if (mapped && hasSep) {
        currentKey = mapped;
        recognized += 1;
        const val = (kv[3] || '').trim();
        if (LIST_FIELDS.has(mapped)) {
          if (!obj[mapped]) obj[mapped] = [];
          if (val) obj[mapped].push(val);
        } else {
          obj[mapped] = val;
        }
        continue;
      }
    }
    if (currentKey) {
      if (LIST_FIELDS.has(currentKey)) obj[currentKey].push(stripped);
      else if (currentKey === 'extra_notes' || currentKey === 'tldr' || currentKey === 'transcript' || currentKey === 'pitfalls' || currentKey === 'plain_explainer') {
        obj[currentKey] = obj[currentKey] ? `${obj[currentKey]}\n${stripped}` : stripped;
      } else if (currentKey === 'tags') {
        obj[currentKey] = obj[currentKey] ? `${obj[currentKey]},${stripped}` : stripped;
      }
    }
  }

  if (recognized >= 2) return normalizeRecord(obj, blockText);
  if (blockText.trim().length < 12) return null;

  const nonEmpty = lines.map((l) => l.trim()).filter(Boolean);
  const first = nonEmpty[0].replace(/^#+\s*/, '').replace(/^\*\*|\*\*$/g, '').trim();
  const bullets = nonEmpty.filter((l) => /^[-*•·]\s+|^\d+[.、]\s+/.test(l)).map((l) => l.replace(/^[-*•·]\s+|^\d+[.、]\s+/, '').trim());
  const url = sanitizeHttpUrl(blockText);
  const authorM = blockText.match(/(?:博主|作者|up主|@)\s*[:：]?\s*([^\s，。、；\n]{2,24})/i);

  return normalizeRecord({
    title: first.slice(0, 60),
    url,
    author: authorM ? authorM[1] : '',
    tldr: (nonEmpty[1] || first).replace(/^[-*•\d.、\s]+/, '').slice(0, 120),
    key_points: bullets.slice(0, 6),
    extra_notes: blockText.trim(),
  }, blockText);
}

export function parseClipInput(input) {
  if (!input) return { items: [], warnings: ['输入为空'] };
  if (Array.isArray(input)) {
    const items = input.map((x) => normalizeRecord(x)).filter(Boolean);
    return { items, warnings: items.length ? [] : ['未识别出有效视频条目'] };
  }
  if (typeof input === 'object') {
    const list = Array.isArray(input.items) ? input.items : Array.isArray(input.videos) ? input.videos : [input];
    const items = list.map((x) => normalizeRecord(x)).filter(Boolean);
    return { items, warnings: items.length ? [] : ['未识别出有效视频条目'] };
  }

  const raw = String(input).replace(/^\uFEFF/, '').trim();
  if (!raw) return { items: [], warnings: ['输入为空'] };

  const jsonRecords = tryParseJsonPayload(raw);
  if (jsonRecords) return { items: jsonRecords, warnings: [] };

  const text = unwrapCodeFence(raw);
  let blocks = text.split(/\r?\n\s*(?:={3,}|-{3,})\s*\r?\n|^={3,}\s*$/m).map((b) => b.trim()).filter(Boolean);
  if (blocks.length === 1) {
    const starts = [...text.matchAll(/^(?:[-*•]\s*)?(?:\*\*|__)?(?:【标题】|标题)(?:\*\*|__)?\s*[:：]/gm)];
    if (starts.length >= 2) {
      blocks = starts.map((m, i) => text.slice(m.index, i + 1 < starts.length ? starts[i + 1].index : text.length).trim()).filter(Boolean);
    }
  }

  const items = [];
  const warnings = [];
  blocks.forEach((b, i) => {
    const parsed = parseKvBlock(b);
    if (parsed) items.push(parsed);
    else warnings.push(`第 ${i + 1} 段解析为空，已跳过`);
  });
  return { items, warnings };
}

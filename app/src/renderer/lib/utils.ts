import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export type ThemeId = 'liquid-glass' | 'warm-paper' | 'starry-obsidian';
export type VisualEffectsMode = 'basic' | 'smooth' | 'particle';
export type PenetrationLevel = 'L4' | 'L3' | 'L2' | 'L1' | 'L0';

export const FX_MODE_STORAGE_KEY = 'clipvault-fx-mode';

export function readSavedFxMode(): VisualEffectsMode {
  try {
    const v = localStorage.getItem(FX_MODE_STORAGE_KEY);
    if (v === 'basic' || v === 'smooth' || v === 'particle') return v;
  } catch {}
  return 'smooth';
}

const SLOT_ACCENT_LIGHT: Record<number, string> = {
  [-1]: '#64748B',
  0: '#2563EB',
  1: '#0D9488',
  2: '#D97706',
  3: '#3B82F6',
  4: '#A855F7',
  5: '#EA580C',
  6: '#16A34A',
  7: '#92400E',
  8: '#7C3AED',
  9: '#EC4899',
};

const SLOT_ACCENT_DARK: Record<number, string> = {
  [-1]: '#94A3B8',
  0: '#60A5FA',
  1: '#2DD4BF',
  2: '#FBBF24',
  3: '#818CF8',
  4: '#E879F9',
  5: '#FB923C',
  6: '#34D399',
  7: '#FDBA74',
  8: '#C084FC',
  9: '#F472B6',
};

export function getCategoryAccentHex(slot: number, isDark = false): string {
  const map = isDark ? SLOT_ACCENT_DARK : SLOT_ACCENT_LIGHT;
  return map[slot] ?? (isDark ? '#7DA6FF' : '#0071E3');
}

// 轻量通俗默认参考分类（绝不限制：Agent 与用户可自由新建任意人话分类，均自动匹配高级矿物色）
export const CATEGORIES = [
  'AI编程与建站',
  'AI效率与工具',
  '视频与视觉创作',
  '搞钱与副业',
  '学习与考试',
  '动手教程',
  '生活与好物',
  '思考与观察',
  '未分类',
] as const;

export const CONTENT_TYPES = [
  '动手教程',
  '好物工具',
  '案例复盘',
  '避坑对比',
  '想法观点',
] as const;

export const LEGACY_TYPE_DISPLAY: Record<string, string> = {
  实操步骤: '动手教程',
  工具资源: '好物工具',
  案例拆解: '案例复盘',
  清单避坑: '避坑对比',
  观点金句: '想法观点',
};

export function formatContentType(raw?: string): string {
  if (!raw) return '想法观点';
  return LEGACY_TYPE_DISPLAY[raw] || raw;
}

const PINNED_SLOTS: Record<string, number> = {
  AI编程与建站: 0,
  AI效率与工具: 1,
  AI工具: 1,
  视频与视觉创作: 4,
  设计灵感: 4,
  搞钱与副业: 2,
  商业变现: 2,
  学习与考试: 3,
  学习科研: 3,
  动手教程: 5,
  实操教程: 5,
  生活与好物: 6,
  生活攻略: 6,
  思考与观察: 7,
  观点认知: 7,
};

/** 确定性高级矿物色槽位（0~9，未分类返 -1）：让任意自定义新建分类都有专属高对比度矿物色 */
export function getCategorySlot(category?: string): number {
  const name = String(category || '').trim();
  if (!name || name === '未分类') return -1;
  if (PINNED_SLOTS[name] !== undefined) return PINNED_SLOTS[name];
  let hash = 2166136261;
  for (let i = 0; i < name.length; i++) {
    hash ^= name.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash) % 10;
}

export function getCategoryMonogram(category?: string): string {
  const name = String(category || '').trim();
  if (!name || name === '未分类') return '录';
  const cnChar = name.match(/[\u4e00-\u9fa5]/);
  if (cnChar) return cnChar[0];
  return name.slice(0, 2).toUpperCase();
}

export const PLATFORM_META: Record<string, { label: string; short: string; tone?: string }> = {
  douyin: { label: '抖音', short: '抖音', tone: '#111827' },
  channels: { label: '微信视频号', short: '视频号', tone: '#07C160' },
  bilibili: { label: '哔哩哔哩', short: 'B站', tone: '#FB7299' },
  xiaohongshu: { label: '小红书', short: '小红书', tone: '#FF2442' },
  kuaishou: { label: '快手', short: '快手', tone: '#FF4906' },
  youtube: { label: 'YouTube', short: 'YT', tone: '#EF4444' },
  other: { label: '其他', short: '其他', tone: '#64748B' },
};

export const PLATFORM_SCOPE_LABELS: Record<
  string,
  { favorite: string; like: string; both: string; onlyNote?: string }
> = {
  douyin: { favorite: '仅收藏', like: '仅喜爱', both: '收藏+喜爱' },
  bilibili: { favorite: '仅收藏夹', like: '仅点赞', both: '收藏+点赞' },
  xiaohongshu: { favorite: '仅收藏', like: '仅点赞', both: '收藏+点赞' },
  kuaishou: { favorite: '仅收藏', like: '仅喜爱', both: '收藏+喜爱' },
  youtube: { favorite: '稍后观看', like: '点赞列表', both: '都要' },
  channels: {
    favorite: '本地 MP4 / 收件箱',
    like: '本地 MP4 / 收件箱',
    both: '本地 MP4 / 收件箱',
    onlyNote: '视频号无网页点赞列表，仅支持本地 MP4 / 收件箱',
  },
};

export function getPlatformScopeMode(
  config: { scopes?: Array<'favorite' | 'like'>; platform_scopes?: Record<string, Array<'favorite' | 'like'>> } | null | undefined,
  platformId: string
): 'off' | 'favorite' | 'like' | 'both' {
  const p = String(platformId || 'douyin').trim().toLowerCase();
  const hasExplicit =
    Boolean(config?.platform_scopes && Object.prototype.hasOwnProperty.call(config.platform_scopes, p)) &&
    Array.isArray(config?.platform_scopes?.[p]);
  if (hasExplicit && config!.platform_scopes![p].length === 0) return 'off';
  if (p === 'channels') return 'favorite';
  const raw =
    hasExplicit && config!.platform_scopes![p].length > 0
      ? config!.platform_scopes![p]
      : config?.scopes && config.scopes.length > 0
        ? config.scopes
        : ['favorite'];
  const hasFav = raw.includes('favorite');
  const hasLike = raw.includes('like');
  if (hasFav && hasLike) return 'both';
  if (hasLike) return 'like';
  return 'favorite';
}

export function formatPlatformScopesBrief(
  config: {
    platforms?: string[];
    scopes?: Array<'favorite' | 'like'>;
    platform_scopes?: Record<string, Array<'favorite' | 'like'>>;
  } | null | undefined
): string {
  if (Array.isArray(config?.platforms) && config!.platforms.length === 0) {
    return '已暂停全部抓取';
  }
  const platforms = Array.isArray(config?.platforms) && config.platforms.length > 0 ? config.platforms : ['douyin'];
  const entries = platforms.map((p) => {
    const id = String(p || '').trim().toLowerCase();
    const short = PLATFORM_META[id]?.short || id;
    const mode = getPlatformScopeMode(config, id);
    const meta = PLATFORM_SCOPE_LABELS[id] || { favorite: '仅收藏', like: '仅喜爱', both: '收藏+喜爱' };
    const modeLabel =
      mode === 'off'
        ? '已关闭'
        : mode === 'both'
          ? meta.both
          : mode === 'like'
            ? meta.like
            : meta.favorite;
    return { id, short, mode, modeLabel };
  });
  if (entries.length === 1) return `${entries[0].short} · ${entries[0].modeLabel}`;
  const activeEntries = entries.filter((e) => e.mode !== 'off');
  if (activeEntries.length === 0) return '已暂停全部抓取';
  const multiScopeEntries = entries.filter((e) => e.id !== 'channels' && e.mode !== 'off');
  const distinctModes = new Set(multiScopeEntries.map((e) => e.mode));
  if (distinctModes.size <= 1 && multiScopeEntries.length > 0 && activeEntries.length === entries.length) {
    const sharedMode = multiScopeEntries[0].mode;
    const sharedLabel = sharedMode === 'both' ? '收藏+喜爱/点赞' : sharedMode === 'like' ? '仅喜爱/点赞' : '仅收藏';
    return `${entries.map((e) => e.short).join('/')} · ${sharedLabel}`;
  }
  return entries.map((e) => `${e.short}(${e.modeLabel})`).join(' · ');
}

export const HOOK_TYPE_META: Record<string, { label: string; color: string; bg: string }> = {
  痛点直击: { label: '痛点直击', color: '#E11D48', bg: 'rgba(225,29,72,0.12)' },
  反常识: { label: '反常识', color: '#7C3AED', bg: 'rgba(124,58,237,0.12)' },
  数据冲击: { label: '数据冲击', color: '#0284C7', bg: 'rgba(2,132,199,0.12)' },
  悬念冲突: { label: '悬念冲突', color: '#D97706', bg: 'rgba(217,119,6,0.12)' },
  成果前置: { label: '成果前置', color: '#059669', bg: 'rgba(5,150,105,0.12)' },
  场景共鸣: { label: '场景共鸣', color: '#4F46E5', bg: 'rgba(79,70,229,0.12)' },
};

export const STATUS_LABELS: Record<string, string> = {
  inbox: '待检阅',
  todo: '待实操',
  done: '已吸收',
  trash: '低质回收',
};

export const PENETRATION_META: Record<
  PenetrationLevel,
  { code: PenetrationLevel; label: string; desc: string; tone: 'done' | 'accent' | 'todo' | 'muted' }
> = {
  L4: { code: 'L4', label: 'L4 全息', desc: '关键帧画面 + 完整逐字稿 + AI 提炼', tone: 'done' },
  L3: { code: 'L3', label: 'L3 音文', desc: '完整逐字稿 + 元数据 + AI 提炼', tone: 'accent' },
  L2: { code: 'L2', label: 'L2 视觉', desc: '精选关键帧 + 画面解析（无口播）', tone: 'todo' },
  L1: { code: 'L1', label: 'L1 轻量', desc: '仅标题文案与元数据降级穿透', tone: 'muted' },
  L0: { code: 'L0', label: '待穿透', desc: '尚未执行深度穿透', tone: 'muted' },
};

export function safeHttpUrl(raw?: string): string {
  if (!raw) return '';
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
  } catch {
    return '';
  }
}

export function safeMediaSrc(raw?: string): string {
  if (!raw) return '';
  if (
    raw.startsWith('/api/media/') ||
    raw.startsWith('/api/demo-assets/') ||
    raw.startsWith('/api/distillery-assets/') ||
    raw.startsWith('data:image/svg+xml;base64,')
  ) {
    return raw;
  }
  return safeHttpUrl(raw);
}

export function formatCompactNum(n?: number): string {
  const num = Number(n || 0);
  if (num <= 0) return '';
  if (num >= 10000) return `${(num / 10000).toFixed(1).replace(/\.0$/, '')}万`;
  return String(num);
}

export function parseTimecodeToSeconds(tc?: string): number {
  const s = String(tc || '').trim();
  const parts = s.split(':').map(Number);
  if (!parts.length || parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

export function splitTimecodes(text: string): Array<{ type: 'text' | 'timecode'; value: string }> {
  const parts: Array<{ type: 'text' | 'timecode'; value: string }> = [];
  const regex = /\[(\d{1,2}:\d{2}(?::\d{2})?)\]/g;
  let last = 0;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > last) {
      parts.push({ type: 'text', value: text.slice(last, match.index) });
    }
    parts.push({ type: 'timecode', value: match[1] });
    last = match.index + match[0].length;
  }
  if (last < text.length) {
    parts.push({ type: 'text', value: text.slice(last) });
  }
  return parts;
}

export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      return true;
    } catch {
      return false;
    }
  }
}

export interface DeepInsightsLike {
  core_mechanism?: string;
  mental_models?: string[];
  counterpoints?: string[];
  concepts?: Array<{ term: string; plain: string; analogy?: string }>;
  action_scenarios?: string[];
  breadth_links?: string[];
  follow_up_questions?: string[];
  personalized_angle?: string;
}

export interface ReaderProfileLike {
  identity?: string;
  current_focus?: string;
  knowledge_level?: 'beginner' | 'intermediate' | 'advanced';
  reading_depth?: 'concise' | 'balanced' | 'deep';
  preferred_lenses?: string[];
  anti_preferences?: string;
  custom_prompt_note?: string;
}

export interface CoreIdeaVideoLike {
  title: string;
  platform?: string;
  author?: string;
  category?: string;
  content_type?: string;
  tldr?: string;
  plain_explainer?: string;
  deep_insights?: DeepInsightsLike;
  key_points?: string[];
  steps?: string[];
  pitfalls?: string;
  comment_highlights?: string;
  resources?: string[];
  user_notes?: string;
}

/**
 * Builds a high-density, directly reusable "AI Core Idea & Key Points" prompt block
 * designed to paste straight into any AI Agent (Doubao, Codex, Claude, Antigravity, etc.)
 * so the Agent immediately absorbs and reuses the video's methodology without transcript bloat.
 */
export function buildAgentCoreIdeaPrompt(
  item: CoreIdeaVideoLike,
  readerProfile?: ReaderProfileLike | null
): string {
  const plat = PLATFORM_META[item.platform || '']?.label || item.platform || '短视频';
  const ctype = item.content_type ? formatContentType(item.content_type) : '';
  const metaBits = [plat, item.author ? `@${item.author}` : '', item.category || '', ctype].filter(Boolean);

  const lines: string[] = [
    `# AI 核心思想与重点复用包 · 《${item.title || '未命名视频'}》`,
    `> 来源：${metaBits.join(' · ')}`,
    '',
  ];

  if (readerProfile && (readerProfile.identity || readerProfile.current_focus || (readerProfile.preferred_lenses && readerProfile.preferred_lenses.length > 0))) {
    const depthMap = { concise: '精简速读', balanced: '均衡实用', deep: '深度拆解' };
    const pBits = [
      readerProfile.identity ? `身份：${readerProfile.identity}` : '',
      readerProfile.current_focus ? `关注：${readerProfile.current_focus}` : '',
      readerProfile.reading_depth ? `深度：${depthMap[readerProfile.reading_depth] || readerProfile.reading_depth}` : '',
      readerProfile.preferred_lenses?.length ? `视角：${readerProfile.preferred_lenses.join(' / ')}` : '',
    ].filter(Boolean);
    if (pBits.length > 0) {
      lines.push(`> 我的读者画像：${pBits.join(' · ')}`, '');
    }
  }

  if (item.tldr?.trim()) {
    lines.push('## 一、核心思想（一句话结论）', item.tldr.trim(), '');
  }

  if (item.plain_explainer?.trim()) {
    lines.push('## 二、底层逻辑与通俗拆解', item.plain_explainer.trim(), '');
  }

  const di = item.deep_insights;
  if (di) {
    if (di.core_mechanism?.trim()) {
      lines.push('## 深度 · 底层原理与核心机制', di.core_mechanism.trim(), '');
    }
    if (Array.isArray(di.mental_models) && di.mental_models.length > 0) {
      lines.push('## 深度 · 可迁移心智模型', ...di.mental_models.map((m) => `- ${m}`), '');
    }
    if (Array.isArray(di.concepts) && di.concepts.length > 0) {
      lines.push(
        '## 深度 · 核心概念白话词典',
        ...di.concepts.map((c) => `- **${c.term}**：${c.plain}${c.analogy ? `（类比：${c.analogy}）` : ''}`),
        ''
      );
    }
    if (Array.isArray(di.counterpoints) && di.counterpoints.length > 0) {
      lines.push('## 深度 · 反方视角与适用边界', ...di.counterpoints.map((a) => `- ${a}`), '');
    }
    if (Array.isArray(di.action_scenarios) && di.action_scenarios.length > 0) {
      lines.push('## 深度 · 落地应用场景', ...di.action_scenarios.map((s) => `- ${s}`), '');
    }
    if (Array.isArray(di.breadth_links) && di.breadth_links.length > 0) {
      lines.push('## 深度 · 跨界关联延展', ...di.breadth_links.map((b) => `- ${b}`), '');
    }
    if (di.personalized_angle?.trim()) {
      lines.push('## 深度 · 个性化视角', di.personalized_angle.trim(), '');
    }
  }

  const keyPoints = (Array.isArray(item.key_points) ? item.key_points : [])
    .map((kp) => String(kp || '').replace(/^(?:\[|【)\d{1,2}:\d{2}(?::\d{2})?(?:\]|】)\s*/, '').trim())
    .filter(Boolean);
  if (keyPoints.length > 0) {
    lines.push('## 三、核心重点与方法框架', ...keyPoints.map((kp, i) => `${i + 1}. ${kp}`), '');
  }

  const steps = (Array.isArray(item.steps) ? item.steps : []).map((s) => String(s || '').trim()).filter(Boolean);
  if (steps.length > 0) {
    lines.push('## 四、可执行实操步骤', ...steps.map((s, i) => `${i + 1}. ${s}`), '');
  }

  if (item.pitfalls?.trim()) {
    lines.push('## 五、前提限制与避坑边界', item.pitfalls.trim(), '');
  }

  if (item.comment_highlights?.trim()) {
    lines.push('## 六、高价值补充洞见（评论区精华）', item.comment_highlights.trim(), '');
  }

  const resources = (Array.isArray(item.resources) ? item.resources : []).map((r) => String(r || '').trim()).filter(Boolean);
  if (resources.length > 0) {
    lines.push('## 七、涉及工具与参考资源', ...resources.map((r) => `- ${r}`), '');
  }

  if (item.user_notes?.trim()) {
    lines.push('## 我的个人批注', item.user_notes.trim(), '');
  }

  lines.push(
    '---',
    '【给 AI Agent 的直接复用指令】',
    readerProfile?.custom_prompt_note
      ? `请直接内化以上核心思想与深度框架，特别遵循：「${readerProfile.custom_prompt_note}」，应用到我接下来给你的具体任务/项目里。`
      : '请直接内化并复用以上核心思想、判断框架、实操步骤与避坑边界（无需复述原文），直接应用到我接下来给你的具体任务/项目里，输出可落地的方案或执行结果。'
  );

  return lines.join('\n');
}

export function buildAgentDeepFollowupPrompt(
  item: CoreIdeaVideoLike,
  question: string,
  readerProfile?: ReaderProfileLike | null
): string {
  const plat = PLATFORM_META[item.platform || '']?.label || item.platform || '短视频';
  const lines = [
    `请结合 ClipVault 库里的视频《${item.title}》（${plat}${item.author ? ` · @${item.author}` : ''}），帮我深入拆解下面这个问题：`,
    '',
    `**追问**：${question.trim()}`,
  ];
  if (item.tldr?.trim()) {
    lines.push('', `> 原视频核心结论：${item.tldr.trim()}`);
  }
  if (readerProfile?.identity || readerProfile?.current_focus) {
    lines.push(
      `> 我的背景：${[readerProfile.identity, readerProfile.current_focus].filter(Boolean).join(' · ')}`
    );
  }
  lines.push('', '请给出：① 底层逻辑拆解 ② 反方风险/边界条件 ③ 我可以直接执行的下一步动作。');
  return lines.join('\n');
}

export interface CoreIdeaNoteLike {
  title: string;
  category?: string;
  summary?: string;
  content_md?: string;
  tags?: string[];
}

export function buildDistilledNoteCoreIdeaPrompt(note: CoreIdeaNoteLike): string {
  const lines: string[] = [
    `# 我的个人沉淀核心思想复用包 · 《${note.title || '未命名沉淀'}》`,
    `> 来源：ClipVault 个人知识沉淀池 · ${note.category || '知识沉淀'}${note.tags?.length ? ` · ${note.tags.map((t) => `#${t}`).join(' ')}` : ''}`,
    '',
  ];
  if (note.summary?.trim()) {
    lines.push('## 核心结论', note.summary.trim(), '');
  }
  if (note.content_md?.trim()) {
    lines.push('## 核心思想与精华正文', note.content_md.trim(), '');
  }
  lines.push(
    '---',
    '【给 AI Agent 的直接复用指令】',
    '以上是我亲自消化并沉淀的核心思想与原则，请严格遵循这套思路与判断框架，直接结合我接下来的需求帮我推进落地执行。'
  );
  return lines.join('\n');
}

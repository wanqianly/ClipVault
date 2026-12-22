import fs from 'node:fs';
import path from 'node:path';
import { parseDurationSeconds } from './editorial-gate.mjs';

export const HOOK_TYPES = [
  '痛点直击',
  '反常识',
  '数据冲击',
  '悬念冲突',
  '成果前置',
  '场景共鸣',
];

function formatClock(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function parseTimecodeSec(tc) {
  const m = String(tc || '').match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  if (!m) return null;
  if (m[3] !== undefined) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
  return Number(m[1]) * 60 + Number(m[2]);
}

function parseTranscriptEntries(transcript) {
  const normalized = String(transcript || '')
    .replace(/([^\r\n])(?=(?:\[|【)\d{1,2}:\d{2}(?::\d{2})?(?:\]|】))/g, '$1\n');
  const lines = normalized
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  const out = [];
  for (const line of lines) {
    const m = line.match(/^(?:\[|【)?(\d{1,2}:\d{2}(?::\d{2})?)(?:\]|】)?[\s\-—:：]*(.*)$/);
    if (m) {
      const cleanTxt = m[2].replace(/(?:\[|【)\d{1,2}:\d{2}(?::\d{2})?(?:\]|】)/g, '').trim();
      out.push({ tc: m[1], sec: parseTimecodeSec(m[1]) ?? 0, text: cleanTxt });
    } else {
      out.push({ tc: '', sec: null, text: line.replace(/(?:\[|【)\d{1,2}:\d{2}(?::\d{2})?(?:\]|】)/g, '').trim() });
    }
  }
  return out;
}

function detectHookType(text) {
  const s = String(text || '');
  if (/\d+%|\d+倍|\d+万|\d+秒|\d+分钟|\d+块|\d+元|TOP\s*\d|第\s*\d/i.test(s)) return '数据冲击';
  if (/千万别|不要再|竟然|居然|其实错了|误区|颠覆|真相|99%的人|你以为/.test(s)) return '反常识';
  if (/为什么|到底|结局|猜猜|万万没想到|离谱|竟然发生|揭秘|秘密/.test(s)) return '悬念冲突';
  if (/直接看效果|实测出来|我用.*做出|搞定了|成品|展示一下|先看结果|一步到位/.test(s)) return '成果前置';
  if (/痛点|卡死|吃灰|浪费|太难|焦虑|崩溃|踩坑|慢|麻烦|救命|头疼|总是不/.test(s)) return '痛点直击';
  return '场景共鸣';
}

function explainHookWhy(hookType) {
  switch (hookType) {
    case '数据冲击':
      return '开场直接抛出可量化的具体数字或对比幅度，降低大脑理解成本，瞬间建立专业可信度与预期差。';
    case '反常识':
      return '前 3 秒打破观众原有认知惯性，制造信息差与轻微认知失调，迫使观众停下来看论证。';
    case '悬念冲突':
      return '开篇抛出未闭合的冲突或反差问题，利用蔡格尼克效应拉高前 5 秒留存与完播率。';
    case '成果前置':
      return '先直接亮出最终惊艳画面或实测成品，用“可见回报”换取观众耐心观看后续步骤。';
    case '痛点直击':
      return '精准点名目标受众当下最烦躁的高频困境，触发“这说的就是我”的即时代入与收藏欲。';
    default:
      return '用高频真实生活/工作场景切入，快速完成受众筛选与情绪共振，过渡顺滑无硬广感。';
  }
}

/**
 * Deterministic, zero-hallucination baseline viral deconstruction computed directly from
 * the video's REAL transcript, timecoded key_points, comments, title, and duration.
 * External AI Agents can later refine this further via MCP `clipvault_compound_commit`.
 */
export function buildBaselineDeconstruct(item) {
  const entries = parseTranscriptEntries(item.transcript);
  const totalSec = Math.max(
    parseDurationSeconds(item.duration) || 0,
    entries.reduce((acc, e) => Math.max(acc, e.sec || 0), 0),
    30
  );

  // Extract genuine opening hook from first ~8 seconds of transcript or tldr/title
  const openingLines = entries
    .filter((e) => (e.sec !== null ? e.sec <= 8 : false))
    .map((e) => e.text)
    .filter(Boolean);
  const rawHook =
    openingLines.slice(0, 2).join(' ').trim() ||
    entries.slice(0, 2).map((e) => e.text).filter(Boolean).join(' ').trim() ||
    item.tldr ||
    item.title ||
    '';
  const hookLine = rawHook.slice(0, 90);
  const hookType = detectHookType(`${hookLine} ${item.title || ''} ${item.tldr || ''}`);
  const hookWhy = explainHookWhy(hookType);

  // Build pacing segments anchored to REAL key_points timestamps or proportional narrative phases
  const timedPoints = (Array.isArray(item.key_points) ? item.key_points : [])
    .map((raw) => {
      const m = String(raw || '').match(/(?:\[|【|\()?(\d{1,2}:\d{2}(?::\d{2})?)(?:\]|】|\))?/);
      const sec = m ? parseTimecodeSec(m[1]) : null;
      const text = String(raw || '').replace(m ? m[0] : '', '').replace(/^[\s\-—:：·]+/, '').trim();
      return { sec, tc: m ? m[1] : '', text };
    })
    .filter((x) => x.text);

  const phasePalette = [
    { phase: '黄金钩子', color: 'rose' },
    { phase: '痛点/铺垫', color: 'amber' },
    { phase: '核心干货', color: 'blue' },
    { phase: '证据/转折', color: 'violet' },
    { phase: '收口/行动', color: 'emerald' },
  ];

  let pacingSegments = [];
  const validTimed = timedPoints.filter((p) => p.sec !== null).sort((a, b) => a.sec - b.sec);
  if (validTimed.length >= 2) {
    // Anchor segment 0 to opening hook if first key point starts after 4s
    const anchors = [];
    if (validTimed[0].sec > 4) {
      anchors.push({ sec: 0, text: hookLine || item.title });
    }
    for (const tp of validTimed.slice(0, 5)) {
      anchors.push({ sec: tp.sec, text: tp.text });
    }
    pacingSegments = anchors.map((a, idx) => {
      const nextSec = idx + 1 < anchors.length ? anchors[idx + 1].sec : totalSec;
      const meta =
        idx === 0
          ? phasePalette[0]
          : idx === anchors.length - 1
            ? phasePalette[4]
            : phasePalette[Math.min(3, idx)];
      return {
        phase: meta.phase,
        start: formatClock(a.sec),
        end: formatClock(Math.max(a.sec + 2, nextSec)),
        summary: a.text.slice(0, 120),
        color: meta.color,
      };
    });
  } else {
    const cuts = [0, Math.min(5, Math.round(totalSec * 0.12)), Math.round(totalSec * 0.3), Math.round(totalSec * 0.78), totalSec];
    const summaries = [
      hookLine || item.title || '开场 3-5 秒抛出核心钩子',
      item.pitfalls || item.tldr || '切入痛点与使用前提',
      timedPoints[0]?.text || item.plain_explainer?.slice(0, 90) || '展开核心方法/演示步骤',
      timedPoints[1]?.text || item.comment_highlights?.slice(0, 90) || '展示实测效果或避坑收尾',
    ];
    pacingSegments = [0, 1, 2, 3].map((i) => ({
      phase: phasePalette[i === 3 ? 4 : i].phase,
      start: formatClock(cuts[i]),
      end: formatClock(Math.max(cuts[i] + 2, cuts[i + 1])),
      summary: summaries[i].slice(0, 120),
      color: phasePalette[i === 3 ? 4 : i].color,
    }));
  }

  // Extract viral drivers based on authentic metadata & content signals
  const viralDrivers = [];
  if (Number(item.digg_count || 0) >= 5000) viralDrivers.push(`高互动验证（点赞 ${item.digg_count}，具备强传播势能）`);
  if (Array.isArray(item.steps) && item.steps.length >= 2) viralDrivers.push('低门槛可执行清单，强收藏复利属性');
  if (Array.isArray(item.resources) && item.resources.length >= 1) viralDrivers.push(`自带具象工具/资源锚点（${item.resources.slice(0, 2).join('、')}）`);
  if (item.pitfalls) viralDrivers.push('自带真实避坑/反差提醒，容易激发评论区讨论与转发');
  if (viralDrivers.length === 0) {
    viralDrivers.push(`${hookType}开场拉高前 5 秒留存`, '信息密度紧凑，结论先于铺垫');
  }

  // Mine comment topics from real comments & comment_highlights
  const commentTopics = [];
  const comments = Array.isArray(item.comments) ? item.comments : [];
  for (const c of comments) {
    const txt = String(c?.text || '').trim();
    if (!txt || txt.length < 5) continue;
    if (/[？?怎么|如何|求|哪里|链接|对比|行不行|能不能|报错|坑]/.test(txt)) {
      commentTopics.push(`评论区高频追问：「${txt.slice(0, 42)}」→ 可单拆一期答疑/实测`);
    }
    if (commentTopics.length >= 3) break;
  }
  if (commentTopics.length === 0 && item.comment_highlights) {
    commentTopics.push(`热评延伸选题：围绕「${item.comment_highlights.slice(0, 48)}」做实测对比`);
  }
  if (commentTopics.length === 0 && item.pitfalls) {
    commentTopics.push(`避坑衍生选题：专门拆解「${item.pitfalls.slice(0, 42)}」的替代方案`);
  }

  // Build reusable remix skeleton & storyboard from real pacing segments
  const remixLines = [
    `【钩子类型：${hookType}｜总时长参考 ${formatClock(totalSec)}】`,
    ...pacingSegments.map(
      (seg, idx) => `${idx + 1}. [${seg.start}-${seg.end}] ${seg.phase}：参照原片「${seg.summary.slice(0, 48)}」→ 替换为你的赛道案例：[在此填入你的观点/实测画面]`
    ),
  ];

  const keyframes = Array.isArray(item.keyframes) ? item.keyframes : [];
  const storyboard = pacingSegments.map((seg, idx) => {
    const kf = keyframes[Math.min(idx, Math.max(0, keyframes.length - 1))];
    return {
      time: `${seg.start}-${seg.end}`,
      shot: idx === 0 ? '强视觉抓手 / 成品或冲突特写' : idx === pacingSegments.length - 1 ? '总结卡片 / 引导收藏' : '实操演示 / 对比画面',
      visual: kf?.caption ? `参考原片帧(${kf.timestamp})：${kf.caption}` : `对应原片 ${seg.phase} 画面节奏`,
      script: `【复用骨架】${seg.summary}`,
      sfx: idx === 0 ? '开场重音 + 大字金句字幕' : '自然切镜音效 + 关键词高亮',
    };
  });

  return {
    hook_type: hookType,
    hook_line: hookLine,
    hook_why: hookWhy,
    pacing_segments: pacingSegments,
    viral_drivers: viralDrivers.slice(0, 5),
    comment_topics: commentTopics.slice(0, 4),
    remix_skeleton: remixLines.join('\n'),
    storyboard,
    deconstructed_at: new Date().toISOString(),
  };
}

/**
 * Assemble a ready-to-paste Remix Asset Pack (exact local disk paths + breakdown + transcript + user persona)
 * so creators can feed it directly to Jianying / Video Agent / Copywriting Agent in 1 click.
 */
export function buildRemixAssetPack(item, persona = {}, mediaDirAbs = '') {
  const resolveMediaAbs = (webPath) => {
    if (!webPath || !String(webPath).startsWith('/api/media/') || !mediaDirAbs) return '';
    const rel = String(webPath).replace(/^\/api\/media\//, '').replace(/^\/+/, '');
    const abs = path.resolve(mediaDirAbs, rel);
    return fs.existsSync(abs) ? abs : '';
  };

  const localVideoAbs = resolveMediaAbs(item.local_video_path);
  const localAudioAbs = resolveMediaAbs(item.music_meta?.local_audio_path);
  const firstFrameAbs = Array.isArray(item.keyframes) && item.keyframes[0] ? resolveMediaAbs(item.keyframes[0].src) : '';
  const keyframeDirAbs = firstFrameAbs ? path.dirname(firstFrameAbs) : localVideoAbs ? path.dirname(localVideoAbs) : '';
  const coverAbs = resolveMediaAbs(item.cover_url);
  const dec = item.deconstruct || buildBaselineDeconstruct(item);
  const music = item.music_meta && typeof item.music_meta === 'object' ? item.music_meta : null;

  const lines = [
    `# ClipVault 3.0 复利二创素材包 · 《${item.title}》`,
    `- 对标来源：${item.platform} · @${item.author || '未知'} · 时长 ${item.duration || '未知'} · 点赞 ${item.digg_count || 0}`,
    item.url ? `- 原视频链接：${item.url}` : '',
    localVideoAbs ? `- 本地无损原片路径：${localVideoAbs}` : '',
    keyframeDirAbs ? `- 本地高清关键帧目录：${keyframeDirAbs}` : '',
    coverAbs ? `- 本地封面路径：${coverAbs}` : '',
    '',
    '## 一、黄金 3 秒钩子公式',
    `- 钩子类型：${dec.hook_type || '未标注'}`,
    `- 开场原句：${dec.hook_line || item.tldr || ''}`,
    dec.hook_why ? `- 留存原理：${dec.hook_why}` : '',
    '',
    '## 二、原片叙事节奏骨架',
    ...(dec.pacing_segments || []).map((s) => `- [${s.start}-${s.end}] ${s.phase}：${s.summary}`),
    '',
    ...(dec.viral_drivers?.length ? ['## 三、爆款驱动力', ...dec.viral_drivers.map((d) => `- ${d}`), ''] : []),
    ...(dec.comment_topics?.length ? ['## 四、评论区衍生选题矿山', ...dec.comment_topics.map((t) => `- ${t}`), ''] : []),
    '## 五、可直接复刻的二创口播骨架',
    dec.remix_skeleton || '',
    '',
  ];

  if (persona && (persona.account_name || persona.niche || persona.audience || persona.tone)) {
    lines.push(
      '## 六、我的创作者人设（请 AI 按此人设完成换血改写，保留上方爆款节奏骨架）',
      persona.account_name ? `- 账号定位：${persona.account_name}` : '',
      persona.niche ? `- 我的赛道：${persona.niche}` : '',
      persona.audience ? `- 目标受众：${persona.audience}` : '',
      persona.tone ? `- 口播人设/语气：${persona.tone}` : '',
      persona.signature_cta ? `- 专属收口/CTA：${persona.signature_cta}` : '',
      persona.custom_rules ? `- 额外禁区与偏好：${persona.custom_rules}` : '',
      ''
    );
  }

  if (music && (music.title || music.bpm > 0 || localAudioAbs)) {
    const hlBeats = Array.isArray(music.highlight_beats_sec) && music.highlight_beats_sec.length > 0
      ? music.highlight_beats_sec.slice(0, 12).map((s) => formatClock(s)).join(', ')
      : '';
    lines.push(
      '## 🎵 穿透音乐与节奏卡点（ClipPro 直连参考）',
      music.title ? `- 曲名：${music.title}${music.author ? ` — ${music.author}` : ''}${music.is_original_sound ? '（原声）' : '（BGM）'}` : '',
      music.bpm > 0 ? `- 估算 BPM：${music.bpm}（置信度 ${Math.round((music.beat_confidence || 0) * 100)}%）` : '',
      hlBeats ? `- 高能卡点时刻：${hlBeats}` : '',
      localAudioAbs ? `- 本地独立音轨路径：${localAudioAbs}` : '',
      `- 版权合规提示：${music.compliance_note || '仅供本地学习与节奏分析使用；公开或商业发布前请替换为平台正版曲库或免版权授权音频。'}`,
      ''
    );
  }

  if (item.transcript) {
    lines.push('## 七、原片带时间码逐字稿参考', item.transcript.slice(0, 3500), '');
  }

  return {
    local_video_abs: localVideoAbs,
    local_audio_abs: localAudioAbs,
    keyframe_dir_abs: keyframeDirAbs,
    cover_abs: coverAbs,
    deconstruct: dec,
    markdown: lines.filter((x) => x !== null && x !== undefined).join('\n'),
  };
}

export const ADU_DIRECTOR_ECOSYSTEM = {
  name: '阿杜导演（AduDirector）',
  author: 'Michael Du (adunext)',
  repo_url: 'https://github.com/adunext/adudir-open',
  motion_skill_url: 'https://github.com/adunext/adu-motion-video',
  mep_url: 'https://github.com/adunext/mep',
  motiongit_url: 'https://motiongit.com/adunext',
  disclaimer:
    '第三方开源生态联动推荐（ClipVault 本身不内置/不捆绑阿杜导演或任何剪辑渲染引擎，完全保持轻量纯净；你可按需自行安装使用）。',
  workflow_steps: [
    '在 ClipVault 完成视频拆解或个人知识沉淀，点下方「一键复制交接包」',
    '前往 GitHub 获取阿杜导演（adudir-open）或 MotionGit 开源 .motion 动画模板',
    '把复制好的脚本、分镜与本地素材路径直接发给你的 AI Agent（豆包 / Codex / Claude / Antigravity），让它结合 .motion 模板与 MEP 协议直接生成代码式动效成片',
  ],
};

export const AI_EDITING_TOOLS = [
  {
    id: 'doubao_codex',
    name: '豆包 / Codex AI 自动剪辑',
    short: '豆包 / Codex 剪辑',
    badge: '首推 · 全自动',
    tagline: '把 ClipVault 的原片路径、高光时间码、分镜脚本与沉淀笔记直接交给你的豆包 / Codex / Claude / Antigravity 自动剪出成片',
    best_for: '想零门槛一句话出片：自动切片、加动态字幕、配口播音频、合成 1080P 成片',
    links: [
      { label: 'FFmpeg 官方工具', url: 'https://ffmpeg.org/' },
      { label: 'Remotion 代码剪辑', url: 'https://www.remotion.dev/' },
    ],
    workflow_steps: [
      '点「一键复制发给 Agent 接入」发给你常用的 AI（豆包 / Codex / Claude / Antigravity），让它自检本机剪辑环境（FFmpeg / Python / Remotion / 语音合成）并记住 ClipVault 目录与 MCP 工具',
      '以后在「复利视频工作站」拆完对标爆款，或在「个人沉淀池」写完原创笔记，点「交给 AI 剪辑出片」复制交接包发给 Agent',
      'Agent 会直接读取你本地原片/关键帧与分镜时间轴，自动剪辑、配字幕、导出成片并告诉你成品路径',
    ],
    disclaimer: '开放协议联动：由你自己的 AI Agent 驱动本机剪辑工具完成渲染，ClipVault 保持轻量纯净、绝不捆绑重型剪辑引擎。',
  },
  {
    id: 'adudir',
    name: '阿杜导演（AduDirector）',
    short: '阿杜导演',
    badge: '开源代码剪辑',
    tagline: 'Michael Du (adunext) 开源的代码式 AI 视频剪辑生态（.motion 动效模板 + MEP 开放协议）',
    best_for: '适合做高质感科技感/知识口播动效视频，用 .motion 模板与代码驱动精密动效',
    links: [
      { label: 'adudir-open 仓库', url: ADU_DIRECTOR_ECOSYSTEM.repo_url },
      { label: '.motion 模板库', url: ADU_DIRECTOR_ECOSYSTEM.motiongit_url },
      { label: 'adu-motion-video Skill', url: ADU_DIRECTOR_ECOSYSTEM.motion_skill_url },
      { label: 'MEP 协议', url: ADU_DIRECTOR_ECOSYSTEM.mep_url },
    ],
    workflow_steps: ADU_DIRECTOR_ECOSYSTEM.workflow_steps,
    disclaimer: ADU_DIRECTOR_ECOSYSTEM.disclaimer,
  },
  {
    id: 'remotion_ffmpeg',
    name: 'Remotion / FFmpeg 确定性剪辑管线',
    short: 'Remotion / FFmpeg',
    badge: '批量 / 数据可视化',
    tagline: '用 React (Remotion) 或 HTML5 Canvas + Playwright + FFmpeg 批量渲染 1080P/4K 动效讲解视频',
    best_for: '适合批量产出结构化科技评测、数据图表、实机演示类短视频（与 ClipVault 3.1 官方宣传片同款思路）',
    links: [
      { label: 'Remotion 官网', url: 'https://www.remotion.dev/' },
      { label: 'FFmpeg 文档', url: 'https://ffmpeg.org/documentation.html' },
    ],
    workflow_steps: [
      '复制下方接入指令给你的编程 Agent（Codex / Claude Code / Antigravity），让它在独立工作区初始化 Remotion 或 Playwright+FFmpeg 模板',
      '从 ClipVault 导出分镜表、时间码口播稿与本地关键帧路径，作为结构化输入',
      'Agent 按时间轴确定性渲染每一帧并混音输出 MP4，反复微调文案和画面 0 返工成本',
    ],
    disclaimer: '第三方开源工具推荐，零锁定、完全在你的本机按需安装使用。',
  },
  {
    id: 'jianying_custom',
    name: '剪映 / CapCut · 自定义剪辑软件',
    short: '剪映 / 自定义工具',
    badge: '可视化精修',
    tagline: '把本机原片、永久关键帧、提词器口播稿与分镜表一键整理给剪映 / PR / 达芬奇或任意自定义剪辑工具',
    best_for: '习惯在可视化时间轴上自己精调画面、配乐与口播节奏的创作者',
    links: [
      { label: '剪映专业版', url: 'https://www.capcut.cn/' },
    ],
    workflow_steps: [
      '复制下方指令让 Agent 帮你把 ClipVault 产出的本地素材、关键帧与分镜口播稿归档到专属成片工程文件夹',
      '若你装了剪映草稿脚本或自动化剪辑插件，Agent 可直接生成草稿轨道；否则一键打开文件夹直接拖进剪映/PR/达芬奇开剪',
      '成片完成后回到 ClipVault 沉淀复用本次爆款结构',
    ],
    disclaimer: 'ClipVault 输出完全开放的 Markdown 分镜 + 本机绝对路径，兼容任意你喜欢的视频剪辑软件。',
  },
];

export const AI_EDITING_ECOSYSTEM = {
  version: '3.1.0',
  default_tool_id: 'doubao_codex',
  disclaimer:
    'ClipVault 是你的「上游知识沉淀 + 爆款拆解中心」，本身保持轻量纯净、绝不捆绑重型剪辑渲染软件；你可一键把下方指令发给你的 AI Agent（豆包 / Codex / Claude / Antigravity），自由接入任意 AI 剪辑工具完成下游成片。',
  tools: AI_EDITING_TOOLS,
};

export function getAiEditingToolMeta(toolId = 'doubao_codex') {
  const id = String(toolId || 'doubao_codex').trim().toLowerCase();
  return AI_EDITING_TOOLS.find((t) => t.id === id) || AI_EDITING_TOOLS[0];
}

/**
 * Build a ready-to-send Agent instruction to connect ClipVault v3.1 with any downstream AI video editing tool
 * (Doubao / Codex AI Editing, AduDirector .motion/MEP, Remotion/FFmpeg, Jianying/Custom),
 * either for global initial setup (`kind='setup'`) or with a specific compound video / distilled note payload.
 */
export function buildAiEditingHandoff({
  kind = 'setup',
  toolId = 'doubao_codex',
  item = null,
  note = null,
  persona = {},
  mediaDirAbs = '',
  distilleryDirAbs = '',
  mcpServerPath = '',
  pipelineCliPath = '',
} = {}) {
  const tool = getAiEditingToolMeta(toolId);

  const resolveAssetAbs = (webPath) => {
    const raw = String(webPath || '').trim();
    if (!raw) return '';
    if (raw.startsWith('/api/media/') && mediaDirAbs) {
      const rel = raw.replace(/^\/api\/media\//, '').replace(/^\/+/, '');
      const abs = path.resolve(mediaDirAbs, rel);
      return fs.existsSync(abs) ? abs : '';
    }
    if (raw.startsWith('/api/distillery-assets/') && distilleryDirAbs) {
      const rel = raw.replace(/^\/api\/distillery-assets\//, '').replace(/^\/+/, '');
      const abs = path.resolve(distilleryDirAbs, 'assets', rel);
      return fs.existsSync(abs) ? abs : '';
    }
    return '';
  };

  const buildSetupMarkdown = () => {
    const toolDirectives = {
      doubao_codex: [
        '1. **建立「ClipVault 3.1 → AI 自动剪辑」本地管线**：',
        '   - 检测本机是否已安装 `ffmpeg` / `ffprobe` / `python` / `node`（以及你偏好的语音合成 TTS 或字幕工具）；缺失项告诉我或按我确认后补齐。',
        '   - 约定好一套默认成片输出目录（例如桌面或我的项目工作区），以后只要我发来 ClipVault 的复利拆解包或个人沉淀笔记，并说「用这套流程剪一条」，你就自动完成：',
        '     ① 结合我的人设重写黄金 3 秒钩子与分段口播词；',
        '     ② 自动读取 ClipVault 给出的本地原片路径/关键帧素材与时间码；',
        '     ③ 调用本机 FFmpeg / Python / Remotion 或你擅长的代码剪辑方案完成切镜、字幕压制、配音混音并输出 1080P MP4 成片。',
      ],
      adudir: [
        `1. **接入第三方开源项目「阿杜导演（AduDirector）」生态**：`,
        `   - 参考官方仓库：${ADU_DIRECTOR_ECOSYSTEM.repo_url}、.motion 动效 Skill：${ADU_DIRECTOR_ECOSYSTEM.motion_skill_url}、MEP 协议：${ADU_DIRECTOR_ECOSYSTEM.mep_url}、模板市场：${ADU_DIRECTOR_ECOSYSTEM.motiongit_url}。`,
        '   - 请先检查我本机是否已安装阿杜导演 / .motion 模板环境；若尚未安装，请用大白话一步步引导我部署到独立目录（不要修改 ClipVault 源码）。',
        '   - 接通后，以后我从 ClipVault 发来对标分镜或沉淀笔记时，自动映射成 .motion 场景与时间线脚本并生成动效预览成片。',
      ],
      remotion_ffmpeg: [
        '1. **搭建 Remotion / FFmpeg 确定性代码剪辑工作区**：',
        '   - 检测本机 Node.js、FFmpeg 与 Remotion（https://www.remotion.dev/）或 Playwright 渲染环境，在独立成片目录初始化可复用的短视频模板工程（16:9 横屏 & 9:16 竖屏）。',
        '   - 接通后，把 ClipVault 的分镜 JSON / 个人沉淀 Markdown 与本地关键帧作为输入，确定性渲染 1080P 30fps 成片并自动烧录高亮字幕。',
      ],
      jianying_custom: [
        '1. **打通剪映 / CapCut / 自定义剪辑软件交接工作流**：',
        '   - 询问我平时最常用的可视化剪辑软件（剪映 / CapCut / Premiere / 达芬奇等）及工程存放目录。',
        '   - 以后我发来 ClipVault 的素材包或笔记时，自动帮我建好「成片素材目录」（拷贝用到的本地原片片段、永久关键帧、提词器口播稿、SRT 字幕与分镜清单）；如已配置剪映草稿脚本则直接生成草稿。',
      ],
    };

    const lines = [
      `# 一键接入指令：为 ClipVault 3.1 接通「${tool.name}」`,
      `> 请把我本地的 ClipVault 3.1（短视频知识库 + 复利工作站 + 个人沉淀池）与下游「${tool.name}」打通，并把这套能力写入你的长期记忆。全程用自然大白话和我沟通。`,
      '',
      '## 一、上游 ClipVault 3.1 本地接口信息',
      mcpServerPath ? `- ClipVault 3.1 MCP Server（19 个工具）：${mcpServerPath}` : '- ClipVault 3.1 MCP Server：已内置 19 个工具（含复利工作站与沉淀池只读检索）',
      pipelineCliPath ? `- Pipeline CLI：${pipelineCliPath}` : '',
      mediaDirAbs ? `- 本地无损原片与关键帧目录：${mediaDirAbs}` : '',
      distilleryDirAbs ? `- 个人知识沉淀池目录（只读，严禁擅改或删除）：${distilleryDirAbs}` : '',
      '- 常用上游读取工具：`clipvault_compound_list`（复利对标与分镜）、`clipvault_distillery_search`（个人沉淀笔记只读检索）、`clipvault_get_video`（原片路径/关键帧/逐字稿）。',
      '',
      `## 二、请立刻帮我完成「${tool.short}」接入与自检`,
      ...(toolDirectives[tool.id] || toolDirectives.doubao_codex),
      '2. **记住我的默认剪辑偏好**：先向我确认 3 个简短问题（① 默认画幅 16:9 横屏还是 9:16 竖屏；② 口播用我真人录音还是 AI 语音合成；③ 平时主打什么风格/人设），确认后保存进记忆。',
      '3. **接入完成后用大白话告诉我**：已就绪的剪辑能力有哪些、还缺什么依赖（如有），以及以后我只需要对你发哪一句话就能一键开剪。',
    ];
    return lines.filter((x) => x !== null && x !== undefined).join('\n');
  };

  const setupPrompt = buildSetupMarkdown();

  // Global setup mode (no specific video/note attached)
  if (kind === 'setup' || (!item && !note)) {
    return {
      ok: true,
      kind: 'setup',
      tool,
      ecosystem: ADU_DIRECTOR_ECOSYSTEM,
      catalog: AI_EDITING_ECOSYSTEM,
      title: `接入 ${tool.name}`,
      asset_paths: [mediaDirAbs, distilleryDirAbs].filter(Boolean),
      setup_prompt_markdown: setupPrompt,
      prompt_markdown: setupPrompt,
    };
  }

  const toolExecutionTail = (sourceKind) => {
    const subject = sourceKind === 'distillery' ? '这篇我在 ClipVault 亲自沉淀的原创笔记' : '这条在 ClipVault 拆解好的复利对标视频';
    if (tool.id === 'adudir') {
      return [
        `## 给 AI 助手的执行指令（适配阿杜导演 .motion / MEP 生态）`,
        `请基于${subject}，配合开源项目「阿杜导演」（${ADU_DIRECTOR_ECOSYSTEM.repo_url} / .motion 模板库 ${ADU_DIRECTOR_ECOSYSTEM.motion_skill_url} / MEP 协议）：`,
        `1. 先设计 3 秒黄金开场钩子 + 4~6 段带时间码分镜（标注屏幕重点大字、动效与口播词），彻底换血为我的原创表达；`,
        `2. 若当前工作区已接入阿杜导演 / .motion 模板，请直接写入工程并生成可预览成片；若尚未安装，请先引导我从 motiongit.com/adunext 获取模板后再继续。`,
      ];
    }
    if (tool.id === 'remotion_ffmpeg') {
      return [
        `## 给 AI 助手的执行指令（适配 Remotion / FFmpeg 代码剪辑管线）`,
        `请基于${subject}与上方本地素材绝对路径：`,
        `1. 生成结构化时间轴分镜（每段标注起止秒数、口播词、大字字幕、用到的本地关键帧/原片切片与动效转场）；`,
        `2. 直接写入我的 Remotion 或 Playwright+FFmpeg 渲染工程，生成 1080P 30fps 成片 MP4，并把成品路径与时长汇报给我。`,
      ];
    }
    if (tool.id === 'jianying_custom') {
      return [
        `## 给 AI 助手的执行指令（适配剪映 / CapCut / 自定义剪辑软件）`,
        `请基于${subject}与上方本地素材绝对路径：`,
        `1. 为我整理出一份可直接对着提词器录制的分段口播稿 + 画面/素材对应清单 + SRT 字幕稿；`,
        `2. 将用到的本地原片与永久关键帧整理到一个干净的成片工程目录（如已配置剪映草稿脚本则自动生成草稿），完成后告诉我文件夹位置方便我直接拖入剪映/PR/达芬奇精修。`,
      ];
    }
    // Default: doubao_codex
    return [
      `## 给 AI 助手的执行指令（豆包 / Codex AI 自动剪辑工作流）`,
      `请作为我的 AI 视频导演与剪辑师，基于${subject}和上方本地素材绝对路径直接开工：`,
      `1. 先结合我的人设写出 3 个备选「黄金 3 秒开头钩子」与完整分段口播分镜表，发我快速确认或直接按最优版开剪；`,
      `2. 直接读取上方本机原片/永久关键帧，调用你已接入的本机剪辑管线（FFmpeg / Python / Remotion / 语音合成 / 字幕烧录）自动完成剪辑合成；`,
      `3. 导出 1080P 可发布 MP4 成片与封面，并用大白话告诉我成片路径、总时长以及是否需要我微调哪一段。`,
    ];
  };

  if (kind === 'distillery' && note) {
    const framePaths = (Array.isArray(note.saved_frames) ? note.saved_frames : [])
      .map((f) => ({
        timestamp: f.timestamp || '',
        caption: f.caption || f.video_title || '',
        abs_path: resolveAssetAbs(f.src),
      }))
      .filter((f) => f.abs_path);

    const sources = (Array.isArray(note.source_videos) ? note.source_videos : [])
      .map((sv) => `- ${sv.title || '未命名视频'}（@${sv.author || '未知'} · ${sv.platform || ''}${sv.released ? ' · 原视频已释放' : ''}）`);

    const lines = [
      `# ClipVault 3.1 个人沉淀池 → 「${tool.name}」成片交接包`,
      `> 用途：把下面我在 ClipVault 亲自沉淀的原创笔记与永久配图，直接交给已接入「${tool.short}」的 AI Agent 剪辑成片。`,
      '',
      `## 一、核心主题与个人观点`,
      `- 标题：《${note.title}》`,
      `- 分类：${note.category || '知识沉淀'}`,
      Array.isArray(note.tags) && note.tags.length ? `- 标签：${note.tags.map((t) => `#${t}`).join(' ')}` : '',
      note.summary ? `- 一句话结论：${note.summary}` : '',
      '',
      `## 二、我的沉淀正文（请提炼为有节奏的口播脚本与信息卡片）`,
      String(note.content_md || '').trim() || '（暂无正文）',
      '',
      ...(framePaths.length > 0
        ? [
            `## 三、本地已永久保存的配图/关键帧素材（绝对路径）`,
            ...framePaths.map((f, i) => `${i + 1}. [${f.timestamp || '截图'}] ${f.caption ? `${f.caption} — ` : ''}${f.abs_path}`),
            '',
          ]
        : []),
      ...(sources.length > 0 ? [`## 四、灵感来源参考`, ...sources, ''] : []),
      ...(persona && (persona.account_name || persona.niche || persona.tone)
        ? [
            `## 五、我的口播人设与风格`,
            persona.account_name ? `- 账号定位：${persona.account_name}` : '',
            persona.niche ? `- 赛道领域：${persona.niche}` : '',
            persona.audience ? `- 目标观众：${persona.audience}` : '',
            persona.tone ? `- 表达语气：${persona.tone}` : '',
            persona.signature_cta ? `- 结尾 CTA：${persona.signature_cta}` : '',
            '',
          ]
        : []),
      ...toolExecutionTail('distillery'),
    ];

    return {
      ok: true,
      kind: 'distillery',
      tool,
      ecosystem: ADU_DIRECTOR_ECOSYSTEM,
      catalog: AI_EDITING_ECOSYSTEM,
      title: note.title,
      asset_paths: framePaths.map((f) => f.abs_path),
      setup_prompt_markdown: setupPrompt,
      prompt_markdown: lines.filter((x) => x !== null && x !== undefined).join('\n'),
    };
  }

  // Compound Studio benchmark video handoff
  const pack = buildRemixAssetPack(item || {}, persona, mediaDirAbs);
  const dec = pack.deconstruct;
  const storyboardLines = (Array.isArray(dec.storyboard) ? dec.storyboard : []).map(
    (row, idx) =>
      `${idx + 1}. [${row.time || ''}] 景别/构图：${row.shot || '口播+大字'} ｜ 画面：${row.visual || ''} ｜ 口播词：${row.script || ''} ｜ 动效/音效：${row.sfx || ''}`
  );

  const lines = [
    `# ClipVault 3.1 复利工作站 → 「${tool.name}」二创成片交接包`,
    `> 用途：将 ClipVault 拆解好的爆款节奏骨架、改写口播与本地素材，一键交给「${tool.short}」AI Agent 生成高质量短视频成片。`,
    '',
    `## 一、爆款结构与开场钩子`,
    `- 对标原片：《${item?.title || '未命名'}》（${item?.platform || ''} · @${item?.author || '未知'} · 时长 ${item?.duration || '未知'}）`,
    `- 钩子类型：${dec.hook_type || '强钩子'}`,
    `- 黄金 3 秒钩子：${dec.hook_line || item?.tldr || ''}`,
    dec.hook_why ? `- 留存逻辑：${dec.hook_why}` : '',
    '',
    `## 二、分镜节奏与口播脚本`,
    ...(storyboardLines.length > 0
      ? storyboardLines
      : (dec.pacing_segments || []).map((s, i) => `${i + 1}. [${s.start}-${s.end}] ${s.phase}：${s.summary}`)),
    '',
    ...(dec.remix_skeleton ? [`## 三、完整换血口播骨架`, dec.remix_skeleton, ''] : []),
    `## 四、本地参考素材路径`,
    pack.local_video_abs ? `- 原片参考路径：${pack.local_video_abs}` : '- 原片未缓存本地（仅使用上方脚本与节奏骨架即可成片）',
    pack.keyframe_dir_abs ? `- 关键帧目录：${pack.keyframe_dir_abs}` : '',
    pack.cover_abs ? `- 封面参考图：${pack.cover_abs}` : '',
    pack.local_audio_abs ? `- 独立音轨文件：${pack.local_audio_abs}` : '',
    item?.music_meta?.title
      ? `- 穿透音乐：${item.music_meta.title}${item.music_meta.author ? ` — ${item.music_meta.author}` : ''}${item.music_meta.bpm > 0 ? `（约 ${item.music_meta.bpm} BPM）` : ''}`
      : '',
    item?.music_meta?.compliance_note ? `- 音乐版权提醒：${item.music_meta.compliance_note}` : '',
    '',
    ...(persona && (persona.account_name || persona.niche || persona.tone)
      ? [
          `## 五、我的创作者人设（请严格替换原片案例为我的视角）`,
          persona.account_name ? `- 账号：${persona.account_name}` : '',
          persona.niche ? `- 赛道：${persona.niche}` : '',
          persona.audience ? `- 受众：${persona.audience}` : '',
          persona.tone ? `- 语气：${persona.tone}` : '',
          persona.signature_cta ? `- 专属 CTA：${persona.signature_cta}` : '',
          persona.custom_rules ? `- 避坑与偏好：${persona.custom_rules}` : '',
          '',
        ]
      : []),
    ...toolExecutionTail('compound'),
  ];

  return {
    ok: true,
    kind: 'compound',
    tool,
    ecosystem: ADU_DIRECTOR_ECOSYSTEM,
    catalog: AI_EDITING_ECOSYSTEM,
    title: item?.title || '复利二创视频',
    asset_paths: [pack.local_video_abs, pack.local_audio_abs, pack.keyframe_dir_abs, pack.cover_abs].filter(Boolean),
    setup_prompt_markdown: setupPrompt,
    prompt_markdown: lines.filter((x) => x !== null && x !== undefined).join('\n'),
  };
}

/**
 * Backwards-compatible wrapper specifically targeting AduDirector (.motion / MEP).
 */
export function buildAduDirectorHandoff(opts = {}) {
  return buildAiEditingHandoff({ ...opts, toolId: 'adudir' });
}

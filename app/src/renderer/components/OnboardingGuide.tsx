import * as React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, ArrowRight, Check, Heart, Play, Sparkles, Trash2, X } from 'lucide-react';
import { Button } from './ui/button';
import { cn } from '@/lib/utils';

export type OnboardingMode = 'brief' | 'detailed';

export interface TourStep {
  id: string;
  target: string; // matches [data-tour="<target>"]
  title: string;
  body: string;
  hint?: string;
  shape: 'heart' | 'rounded-heart';
  requiresDemoCinema?: boolean;
  requiresMainView?: boolean;
  allowTargetClick?: boolean;
}

const CIRCLED_NUMS = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'] as const;

const BRIEF_STEPS: TourStep[] = [
  {
    id: 'agent-setup',
    target: 'agent-setup',
    title: '一条指令接管 6 大平台 + 每晚自动整理',
    body: '点这里打开「设置 → 平台与抓取 / 操作指南」：可自由启用抖音、微信视频号、B站、小红书、快手、YouTube 并选择收藏或喜爱，再一键复制 3.2 指令发给豆包 / 腾讯 WorkBuddy / Codex / Claude / Antigravity 即可全权接管。',
    hint: '旧版用户升级或不懂装环境？把 3.2 指令发给你的 Agent，不用自己折腾命令行！',
    shape: 'heart',
    requiresMainView: true,
  },
  {
    id: 'compound-studio',
    target: 'compound-studio',
    title: '复利视频工作站 · 独立隔离对标拆解',
    body: '把对标博主和爆款视频放入这里，与主库/重点博主严格隔离不串味：自动拆解黄金 3 秒钩子、5 段节奏与分镜二创骨架，支持一键生成 3 版改写开头。',
    shape: 'rounded-heart',
    requiresMainView: true,
  },
  {
    id: 'distillery-pool',
    target: 'distillery-pool',
    title: '个人知识沉淀池 · 删视频永不丢笔记',
    body: '视频越存越大迟早要删，这里专门沉淀你亲手总结的精华 Markdown 笔记与永久关键帧备份——释放大体积 MP4 腾空间后，你的沉淀笔记依然 100% 完好，且外部 Agent 仅只读不可擅改。',
    shape: 'rounded-heart',
    requiresMainView: true,
  },
  {
    id: 'ai-editing-entry',
    target: 'ai-editing-entry',
    title: '接入 AI 剪辑工具 · 一键发给 Agent 出片',
    body: '推荐豆包 / Codex AI 自动剪辑、阿杜导演（.motion/MEP）、Remotion / FFmpeg 等开放生态：点这里一键复制接入指令发给你的 Agent，把拆解分镜和沉淀笔记直接变成成片。',
    shape: 'rounded-heart',
    requiresMainView: true,
  },
  {
    id: 'cinema-stage',
    target: 'cinema-stage',
    title: '双栏影音放映室（已为你载入 3.2 旗舰演示片）',
    body: '左边是内置 3.2 旗舰中文口播演示片！点顶部「✦ 沉淀笔记」可将左栏秒切为精密双层堆叠（不中断播片边写笔记），点黄色重点或蓝色 [MM:SS] 时间码精准秒跳。',
    hint: '现在就可以直接点播放体验，还能试试顶栏的「✦ 沉淀笔记」和「4 分区编辑」！',
    shape: 'rounded-heart',
    requiresDemoCinema: true,
    allowTargetClick: true,
  },
];

const DETAILED_STEPS: TourStep[] = [
  BRIEF_STEPS[0],
  {
    id: 'card-grid',
    target: 'card-grid',
    title: '卡片策展流 · 2 秒唤起记忆',
    body: '每条收藏浓缩成干净卡片：上方清晰主题，中间 ≤2 行记忆钩子；带绿色「▶ 可播」代表本地无损缓存，带翡翠绿「💎 已沉淀」代表已提炼入你的个人沉淀池。',
    shape: 'rounded-heart',
    requiresMainView: true,
  },
  {
    id: 'creator-zone',
    target: 'creator-zone',
    title: '重点博主专区 · 堆叠滑览',
    body: '特别喜欢的宝藏博主点关注后在这里以 iOS 堆叠视图呈现：Agent 自动挑出近 1 年 15 个历史精品 + 48 小时新作，滚轮丝滑翻阅。',
    shape: 'rounded-heart',
    requiresMainView: true,
  },
  BRIEF_STEPS[1],
  BRIEF_STEPS[2],
  BRIEF_STEPS[3],
  {
    id: 'viewing-focus',
    target: 'viewing-focus',
    title: '选片口味 · 想看置顶，不想看先收起',
    body: '暂时不想看某个分类或已看过的重点博主？点「先收起」画面立刻清爽——默认下次重启自动回归原样，绝不删视频也不影响收录。',
    shape: 'heart',
    requiresMainView: true,
  },
  BRIEF_STEPS[4],
  {
    id: 'cinema-notes',
    target: 'cinema-notes',
    title: '右栏伴读 · 4 分区编辑 & 沉淀笔记堆叠',
    body: '视频播到哪段右侧就高亮哪段；点顶栏「编辑」进入 4-Tab 结构化编辑再也不迷路，点「✦ 沉淀笔记」边播视频边写个人精华（所有重要修改与删除均需二次确认）。',
    hint: '点「完成体验」后，你可以选择一键关闭并移除这条 3.2 演示视频。',
    shape: 'rounded-heart',
    requiresDemoCinema: true,
    allowTargetClick: true,
  },
];

interface RectBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Generates a wide, generous, softly rounded heart SVG path centered around (cx, cy)
 * so text inside small buttons/targets stays 100% readable in full original brightness.
 */
function buildGenerousHeartPath(cx: number, cy: number, halfW: number, halfH: number): string {
  // Slightly wider organic heart geometry centered visually on the target box
  const topDipY = cy - halfH * 0.56;
  const topPeakY = cy - halfH * 1.18;
  const sideTopY = cy - halfH * 0.25;
  const bottomY = cy + halfH * 1.12;
  const leftX = cx - halfW;
  const rightX = cx + halfW;

  return [
    `M ${cx.toFixed(1)} ${bottomY.toFixed(1)}`,
    `C ${(cx - halfW * 0.88).toFixed(1)} ${(cy + halfH * 0.62).toFixed(1)}, ${leftX.toFixed(1)} ${(cy + halfH * 0.22).toFixed(1)}, ${leftX.toFixed(1)} ${sideTopY.toFixed(1)}`,
    `C ${leftX.toFixed(1)} ${(cy - halfH * 0.96).toFixed(1)}, ${(cx - halfW * 0.24).toFixed(1)} ${topPeakY.toFixed(1)}, ${cx.toFixed(1)} ${topDipY.toFixed(1)}`,
    `C ${(cx + halfW * 0.24).toFixed(1)} ${topPeakY.toFixed(1)}, ${rightX.toFixed(1)} ${(cy - halfH * 0.96).toFixed(1)}, ${rightX.toFixed(1)} ${sideTopY.toFixed(1)}`,
    `C ${rightX.toFixed(1)} ${(cy + halfH * 0.22).toFixed(1)}, ${(cx + halfW * 0.88).toFixed(1)} ${(cy + halfH * 0.62).toFixed(1)}, ${cx.toFixed(1)} ${bottomY.toFixed(1)}`,
    'Z',
  ].join(' ');
}

interface OnboardingGuideProps {
  phase: 'closed' | 'welcome' | 'tour' | 'demo-cleanup';
  mode: OnboardingMode;
  stepIndex: number;
  onChooseMode: (mode: OnboardingMode) => void;
  onSkip: () => void;
  onStepChange: (nextIndex: number) => void;
  onFinishTour: () => void;
  onCloseDemoAndClear: () => Promise<void>;
  onKeepDemo: () => void;
  onEnsureDemoCinema: () => Promise<void>;
  onEnsureMainView: () => void;
}

export function OnboardingGuide({
  phase,
  mode,
  stepIndex,
  onChooseMode,
  onSkip,
  onStepChange,
  onFinishTour,
  onCloseDemoAndClear,
  onKeepDemo,
  onEnsureDemoCinema,
  onEnsureMainView,
}: OnboardingGuideProps) {
  const steps = mode === 'detailed' ? DETAILED_STEPS : BRIEF_STEPS;
  const clampedStepIndex = Math.max(0, Math.min(stepIndex, steps.length - 1));
  const activeStep = steps[clampedStepIndex];
  const stepTitle = activeStep
    ? `${CIRCLED_NUMS[clampedStepIndex] || `${clampedStepIndex + 1}.`} ${activeStep.title}`
    : '';

  const [targetRect, setTargetRect] = React.useState<RectBox | null>(null);
  const [viewport, setViewport] = React.useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));
  const [busyDemo, setBusyDemo] = React.useState(false);

  // Sync required view (main grid vs demo cinema drawer) when entering a step
  React.useEffect(() => {
    if (phase !== 'tour' || !activeStep) return;
    let cancelled = false;

    const prepare = async () => {
      if (activeStep.requiresDemoCinema) {
        setBusyDemo(true);
        try {
          await onEnsureDemoCinema();
        } finally {
          if (!cancelled) setBusyDemo(false);
        }
      } else if (activeStep.requiresMainView) {
        onEnsureMainView();
      }
    };
    void prepare();
    return () => {
      cancelled = true;
    };
  }, [phase, activeStep?.id]);

  // Measure highlighted target continuously (handles portal mount delay, scroll, resize, drawer spring animation)
  React.useEffect(() => {
    if (phase !== 'tour' || !activeStep) {
      setTargetRect(null);
      return;
    }

    let resizeObserver: ResizeObserver | null = null;
    let observedEl: HTMLElement | null = null;
    let pollAttempts = 0;
    let pollTimer: number | null = null;

    const measure = () => {
      setViewport({ w: window.innerWidth, h: window.innerHeight });
      const el = document.querySelector(`[data-tour="${activeStep.target}"]`) as HTMLElement | null;
      if (!el) {
        setTargetRect(null);
        return false;
      }
      if (el !== observedEl) {
        resizeObserver?.disconnect();
        observedEl = el;
        if (typeof ResizeObserver !== 'undefined') {
          resizeObserver = new ResizeObserver(() => measure());
          resizeObserver.observe(el);
        }
      }
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) {
        setTargetRect(null);
        return false;
      }
      // Clamp rect gently inside viewport
      const left = Math.max(8, r.left);
      const top = Math.max(8, r.top);
      const right = Math.min(window.innerWidth - 8, r.right);
      const bottom = Math.min(window.innerHeight - 8, r.bottom);
      setTargetRect({
        left,
        top,
        width: Math.max(24, right - left),
        height: Math.max(24, bottom - top),
      });
      return true;
    };

    const elInit = document.querySelector(`[data-tour="${activeStep.target}"]`) as HTMLElement | null;
    if (elInit) {
      try {
        elInit.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
      } catch {}
    }

    const foundNow = measure();
    const t1 = window.setTimeout(measure, 120);
    const t2 = window.setTimeout(measure, 360);
    const t3 = window.setTimeout(measure, 720);

    if (!foundNow) {
      pollTimer = window.setInterval(() => {
        pollAttempts += 1;
        if (measure() || pollAttempts >= 25) {
          if (pollTimer !== null) {
            window.clearInterval(pollTimer);
            pollTimer = null;
          }
        }
      }, 80);
    }

    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      resizeObserver?.disconnect();
      if (pollTimer !== null) window.clearInterval(pollTimer);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [phase, activeStep?.id, busyDemo]);

  // Esc key to dismiss gracefully
  React.useEffect(() => {
    if (phase === 'closed') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (phase === 'welcome') onSkip();
        else if (phase === 'tour') onSkip();
        else if (phase === 'demo-cleanup') onKeepDemo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phase, onSkip, onKeepDemo]);

  if (phase === 'closed') return null;

  // Decide heart-mask vs rounded-glow-with-heart-beacon (Plan A)
  // Only use the full sculptural heart cutout when the target is compact AND has enough breathing room from viewport edges
  const hasHeartRoom =
    Boolean(targetRect) &&
    targetRect!.left >= 70 &&
    targetRect!.top >= 70 &&
    viewport.w - (targetRect!.left + targetRect!.width) >= 70 &&
    viewport.h - (targetRect!.top + targetRect!.height) >= 70;
  const usePureHeartCutout =
    hasHeartRoom &&
    activeStep?.shape === 'heart' &&
    targetRect!.width <= 220 &&
    targetRect!.height <= 90;

  const pad = 10;
  const rx = targetRect ? Math.max(6, targetRect.left - pad) : 0;
  const ry = targetRect ? Math.max(6, targetRect.top - pad) : 0;
  const rw = targetRect ? Math.min(viewport.w - rx - 6, targetRect.width + pad * 2) : 0;
  const rh = targetRect ? Math.min(viewport.h - ry - 6, targetRect.height + pad * 2) : 0;
  const heartCx = targetRect ? targetRect.left + targetRect.width / 2 : viewport.w / 2;
  const heartCy = targetRect ? targetRect.top + targetRect.height / 2 : viewport.h / 2;
  const heartHalfW = targetRect ? Math.max(targetRect.width * 0.72 + 26, 92) : 110;
  const heartHalfH = targetRect ? Math.max(targetRect.height * 0.95 + 32, 74) : 88;
  const heartPath = buildGenerousHeartPath(heartCx, heartCy, heartHalfW, heartHalfH);

  // Compute smart tooltip placement avoiding the full luminous halo (heart or rounded glow)
  const avoidBox = targetRect
    ? usePureHeartCutout
      ? {
          left: Math.max(8, heartCx - heartHalfW - 6),
          top: Math.max(8, heartCy - heartHalfH * 1.18 - 6),
          width: heartHalfW * 2 + 12,
          height: heartHalfH * 2.3 + 12,
        }
      : { left: rx, top: ry, width: rw, height: rh }
    : null;

  const tooltipW = Math.min(390, viewport.w - 32);
  const tooltipEstH = 235;
  let tipLeft = Math.round((viewport.w - tooltipW) / 2);
  let tipTop = Math.round(viewport.h - tooltipEstH - 28);

  if (avoidBox) {
    const spaceRight = viewport.w - (avoidBox.left + avoidBox.width);
    const spaceLeft = avoidBox.left;
    const spaceBottom = viewport.h - (avoidBox.top + avoidBox.height);
    const spaceTop = avoidBox.top;

    if (spaceRight >= tooltipW + 28) {
      tipLeft = avoidBox.left + avoidBox.width + 18;
      tipTop = Math.max(20, Math.min(viewport.h - tooltipEstH - 20, avoidBox.top + avoidBox.height / 2 - tooltipEstH / 2));
    } else if (spaceLeft >= tooltipW + 28) {
      tipLeft = avoidBox.left - tooltipW - 18;
      tipTop = Math.max(20, Math.min(viewport.h - tooltipEstH - 20, avoidBox.top + avoidBox.height / 2 - tooltipEstH / 2));
    } else if (spaceBottom >= tooltipEstH + 24) {
      tipLeft = Math.max(16, Math.min(viewport.w - tooltipW - 16, avoidBox.left + avoidBox.width / 2 - tooltipW / 2));
      tipTop = avoidBox.top + avoidBox.height + 18;
    } else if (spaceTop >= tooltipEstH + 24) {
      tipLeft = Math.max(16, Math.min(viewport.w - tooltipW - 16, avoidBox.left + avoidBox.width / 2 - tooltipW / 2));
      tipTop = avoidBox.top - tooltipEstH - 18;
    } else {
      const targetOnLeft = avoidBox.left + avoidBox.width / 2 < viewport.w / 2;
      tipLeft = targetOnLeft ? viewport.w - tooltipW - 24 : 24;
      tipTop = viewport.h - tooltipEstH - 24;
    }
  }

  return (
    <AnimatePresence>
      {/* 1. First-run Welcome Modal: Choose Skip / Brief / Detailed */}
      {phase === 'welcome' && (
        <motion.div
          key="cv-tour-welcome"
          data-onboarding-ui="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[75] flex items-center justify-center p-5"
          style={{
            background: 'rgba(15, 23, 42, 0.48)',
            backdropFilter: 'blur(6px)',
          }}
        >
          <motion.div
            initial={{ opacity: 0, y: 16, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 390, damping: 24, mass: 0.8 }}
            role="dialog"
            aria-modal="true"
            aria-label="欢迎使用 ClipVault 新手引导"
            className="cv-card-surface relative w-full max-w-[520px] rounded-[24px] p-6 sm:p-7 shadow-2xl border border-pink-300/45 space-y-5"
          >
            <button
              type="button"
              onClick={onSkip}
              aria-label="跳过引导"
              className="absolute top-4 right-4 p-1.5 rounded-full text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)] hover:bg-[var(--cv-inset)] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="flex items-center gap-3">
              <div className="relative w-12 h-12 rounded-2xl bg-gradient-to-br from-pink-400/20 via-rose-400/15 to-sky-400/20 border border-pink-400/40 flex items-center justify-center shrink-0">
                <img src="./clipvault-icon.png" alt="ClipVault" className="w-8 h-8 rounded-lg" />
                <span className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-pink-500 text-white flex items-center justify-center shadow-sm cv-heart-pulse">
                  <Heart className="w-3 h-3 fill-current" />
                </span>
              </div>
              <div>
                  <h2 className="font-editorial text-[20px] font-bold m-0 text-[var(--cv-ink)]">
                    欢迎来到 ClipVault 3.2
                  </h2>
                  <p className="m-0 mt-0.5 text-[12.5px] text-[var(--cv-ink-2)]">
                    不会装环境或拿不准怎么配？别自己折腾，直接复制一句话问你的 Agent 就行。
                  </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              <button
                type="button"
                onClick={() => onChooseMode('brief')}
                className="group flex items-center justify-between gap-3 p-3.5 rounded-[15px] border-2 border-pink-400/55 bg-gradient-to-r from-pink-500/[0.08] via-[var(--cv-surface)] to-sky-500/[0.06] hover:border-pink-400 text-left transition-all cursor-pointer shadow-xs"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 text-[14px] font-bold text-[var(--cv-ink)]">
                    <Sparkles className="w-4 h-4 text-pink-500" />
                    <span>3.2 简短引导</span>
                    <span className="text-[10.5px] px-2 py-0.5 rounded-full bg-pink-500 text-white font-semibold">
                      推荐 · 约 35 秒
                    </span>
                  </div>
                  <p className="m-0 text-[12px] text-[var(--cv-ink-2)]">
                    5 步直抓核心：6 平台指令 → 复利工作站 → 个人沉淀池 → 接入 AI 剪辑 → 体验 3.2 旗舰有声放映室。
                  </p>
                </div>
                <ArrowRight className="w-4 h-4 text-pink-500 shrink-0 group-hover:translate-x-0.5 transition-transform" />
              </button>

              <button
                type="button"
                onClick={() => onChooseMode('detailed')}
                className="group flex items-center justify-between gap-3 p-3.5 rounded-[15px] border border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-[var(--cv-accent)] text-left transition-all cursor-pointer"
              >
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 text-[13.5px] font-bold text-[var(--cv-ink)]">
                    <Play className="w-3.5 h-3.5 text-[var(--cv-accent)]" />
                    <span>详细全览（9 步完整教程）</span>
                  </div>
                  <p className="m-0 text-[12px] text-[var(--cv-ink-2)]">
                    额外覆盖卡片策展、重点博主堆叠、选片收起，以及双栏放映室的精密堆叠沉淀与 4 分区编辑。
                  </p>
                </div>
                <ArrowRight className="w-4 h-4 text-[var(--cv-ink-muted)] shrink-0 group-hover:translate-x-0.5 transition-transform" />
              </button>
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-[11.5px] text-[var(--cv-ink-muted)]">
                随时可在左下角「设置 → 操作指南」重新开启引导
              </span>
              <button
                type="button"
                onClick={onSkip}
                className="px-3 py-1.5 rounded-full text-[12px] font-medium text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)] hover:bg-[var(--cv-inset)] cursor-pointer"
              >
                先跳过，自己摸索
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}

      {/* 2. Interactive Spotlight Tour: Soft Gray Mist + Full-Brightness Luminous Cutout + Pink Glowing Heart */}
      {phase === 'tour' && activeStep && (
        <div
          key="cv-tour-stage"
          data-onboarding-ui="true"
          className="fixed inset-0 z-[75] pointer-events-none"
          aria-live="polite"
        >
          {/* SVG Soft Gray Mist Dimming Overlay with Crisp Unblurred White-Light Cutout & Pink Heart Rim */}
          <svg
            width={viewport.w}
            height={viewport.h}
            viewBox={`0 0 ${viewport.w} ${viewport.h}`}
            className="fixed inset-0 w-full h-full pointer-events-none"
          >
            <defs>
              <mask id="cv-tour-spotlight-mask">
                <rect x="0" y="0" width={viewport.w} height={viewport.h} fill="white" />
                {targetRect &&
                  (usePureHeartCutout ? (
                    <path d={heartPath} fill="black" />
                  ) : (
                    <rect x={rx} y={ry} width={rw} height={rh} rx={18} ry={18} fill="black" />
                  ))}
              </mask>

              <filter id="cv-pink-glow" x="-30%" y="-30%" width="160%" height="160%">
                <feGaussianBlur stdDeviation="5.5" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>

              <linearGradient id="cv-pink-rim-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#F9A8D4" />
                <stop offset="50%" stopColor="#F472B6" />
                <stop offset="100%" stopColor="#FB7185" />
              </linearGradient>
            </defs>

            {/* Gray mist everywhere EXCEPT the target cutout (center stays 100% original brightness!) */}
            <rect
              x="0"
              y="0"
              width={viewport.w}
              height={viewport.h}
              fill="rgba(18, 22, 34, 0.56)"
              mask="url(#cv-tour-spotlight-mask)"
            />

            {/* Luminous Pink-Rimmed Heart or Rounded Spotlight + Heart Glow */}
            {targetRect &&
              (usePureHeartCutout ? (
                <g className="cv-heart-pulse">
                  <path
                    d={heartPath}
                    fill="none"
                    stroke="rgba(244, 114, 182, 0.42)"
                    strokeWidth="9"
                    filter="url(#cv-pink-glow)"
                  />
                  <path
                    d={heartPath}
                    fill="none"
                    stroke="url(#cv-pink-rim-grad)"
                    strokeWidth="3"
                    strokeLinejoin="round"
                  />
                </g>
              ) : (
                <g>
                  <rect
                    x={rx}
                    y={ry}
                    width={rw}
                    height={rh}
                    rx={18}
                    ry={18}
                    fill="none"
                    stroke="rgba(244, 114, 182, 0.4)"
                    strokeWidth="8"
                    filter="url(#cv-pink-glow)"
                  />
                  <rect
                    x={rx}
                    y={ry}
                    width={rw}
                    height={rh}
                    rx={18}
                    ry={18}
                    fill="none"
                    stroke="url(#cv-pink-rim-grad)"
                    strokeWidth="2.8"
                  />
                </g>
              ))}
          </svg>

          {/* Pulsing Pink Heart Beacon mounted on wide rounded spotlight rim (Plan A) */}
          {targetRect && !usePureHeartCutout && (
            <div
              aria-hidden="true"
              className="fixed z-[76] pointer-events-none cv-heart-pulse flex items-center justify-center w-9 h-9 rounded-full bg-white/95 border-2 border-pink-400 shadow-[0_0_24px_rgba(244,114,182,0.75)]"
              style={{
                left: Math.min(viewport.w - 44, rx + rw - 16),
                top: Math.max(8, ry - 16),
              }}
            >
              <Heart className="w-4.5 h-4.5 text-pink-500 fill-pink-400/90" />
            </div>
          )}

          {/* Click-blocker outside target only when target interaction isn't requested */}
          {!activeStep.allowTargetClick && (
            <div
              className="fixed inset-0 z-[74] pointer-events-auto"
              style={{ background: 'transparent' }}
              onClick={(e) => e.stopPropagation()}
            />
          )}

          {/* Floating Explanation Bubble Card */}
          <motion.div
            key={activeStep.id}
            initial={{ opacity: 0, y: 12, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 25, mass: 0.78 }}
            role="dialog"
            aria-label={stepTitle}
            data-onboarding-ui="true"
            style={{ left: tipLeft, top: tipTop, width: tooltipW }}
            className="fixed z-[78] pointer-events-auto cv-card-surface rounded-[18px] border border-pink-400/55 shadow-[0_22px_60px_rgba(15,23,42,0.45),0_0_0_1px_rgba(244,114,182,0.25)] p-4.5 space-y-3"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-pink-500/15 text-pink-500 shrink-0">
                  <Heart className="w-3.5 h-3.5 fill-pink-500/70" />
                </span>
                <h3 className="m-0 text-[14px] font-bold text-[var(--cv-ink)] leading-snug">
                  {stepTitle}
                </h3>
              </div>
              <button
                type="button"
                onClick={onSkip}
                title="结束引导"
                aria-label="结束引导"
                className="p-1 rounded-full text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)] hover:bg-[var(--cv-inset)] cursor-pointer shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <p className="m-0 text-[12.5px] leading-relaxed text-[var(--cv-ink-2)]">
              {busyDemo ? '正在为你载入内置 3.2 旗舰有声演示视频...' : activeStep.body}
            </p>

            {activeStep.hint && (
              <div className="rounded-[10px] px-2.5 py-1.5 bg-pink-500/[0.08] border border-pink-400/25 text-[11.5px] text-[var(--cv-ink)] leading-relaxed">
                {activeStep.hint}
              </div>
            )}

            <div className="flex items-center justify-between pt-1 gap-2">
              {/* Progress dots */}
              <div className="flex items-center gap-1.5">
                {steps.map((s, i) => (
                  <span
                    key={s.id}
                    className={cn(
                      'h-1.5 rounded-full transition-all',
                      i === stepIndex
                        ? 'w-5 bg-pink-500'
                        : i < stepIndex
                          ? 'w-1.5 bg-pink-400/55'
                          : 'w-1.5 bg-[var(--cv-border-strong)]'
                    )}
                  />
                ))}
                <span className="ml-1 font-mono-num text-[11px] text-[var(--cv-ink-muted)]">
                  {stepIndex + 1}/{steps.length}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                {stepIndex > 0 && (
                  <Button
                    size="sm"
                    variant="subtle"
                    onClick={() => onStepChange(stepIndex - 1)}
                    className="h-7.5 px-2.5 text-[12px]"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>上一步</span>
                  </Button>
                )}
                {stepIndex < steps.length - 1 ? (
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={busyDemo}
                    onClick={() => onStepChange(stepIndex + 1)}
                    className="h-7.5 px-3 text-[12px]"
                  >
                    <span>下一步</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={busyDemo}
                    onClick={onFinishTour}
                    className="h-7.5 px-3 text-[12px]"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>完成体验</span>
                  </Button>
                )}
              </div>
            </div>
          </motion.div>
        </div>
      )}

      {/* 3. Post-Demo Cleanup Prompt: Ask whether to close & remove demo video */}
      {phase === 'demo-cleanup' && (
        <motion.div
          key="cv-tour-cleanup"
          data-onboarding-ui="true"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[80] flex items-center justify-center p-5"
          style={{
            background: 'rgba(15, 23, 42, 0.48)',
            backdropFilter: 'blur(6px)',
          }}
        >
          <motion.div
            initial={{ opacity: 0, y: 14, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 410, damping: 24, mass: 0.8 }}
            role="dialog"
            aria-modal="true"
            aria-label="是否关闭并移除演示视频"
            className="cv-card-surface w-full max-w-[440px] rounded-[22px] p-6 shadow-2xl border border-[var(--cv-border-strong)] space-y-4"
          >
            <div className="flex items-center gap-2.5">
              <span className="w-9 h-9 rounded-xl bg-pink-500/15 text-pink-500 flex items-center justify-center shrink-0">
                <Heart className="w-4.5 h-4.5 fill-pink-500/70" />
              </span>
              <div>
                <h3 className="m-0 font-editorial text-[17px] font-bold text-[var(--cv-ink)]">
                  演示体验完成，要关闭演示视频吗？
                </h3>
                <p className="m-0 mt-0.5 text-[12px] text-[var(--cv-ink-2)]">
                  移除后列表只保留你自己的真实收藏，保持干干净净。
                </p>
              </div>
            </div>

            <p className="m-0 text-[12px] text-[var(--cv-ink-muted)] leading-relaxed">
              以后任何时候想重温演示视频或重新跑新手引导，点左下角「设置 → 操作指南」即可一键唤出。
            </p>

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button variant="subtle" onClick={onKeepDemo}>
                <span>先留着，继续看演示</span>
              </Button>
              <Button variant="primary" onClick={() => void onCloseDemoAndClear()}>
                <Trash2 className="w-3.5 h-3.5" />
                <span>关闭并移除演示视频</span>
              </Button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

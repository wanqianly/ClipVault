import * as React from 'react';
import { Dialog } from 'radix-ui';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpenText,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  DownloadCloud,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Film,
  Flame,
  FolderOpen,
  Gem,
  Grid2x2,
  Heart,
  Image as ImageIcon,
  Layers,
  Link,
  Loader2,
  Maximize2,
  MessageSquare,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Save,
  Search,
  ShieldCheck,
  SkipBack,
  SkipForward,
  Sparkles,
  Star,
  Trash2,
  UserCheck,
  UserPlus,
  Volume2,
  VolumeX,
  X,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  api,
  type DistilledNote,
  type FollowedCreator,
  type KeyframeItem,
  type StorageStatus,
  type VideoItem,
} from '@/lib/api';
import {
  buildAgentCoreIdeaPrompt,
  cn,
  copyToClipboard,
  formatCompactNum,
  formatContentType,
  getCategoryAccentHex,
  getCategorySlot,
  HOOK_TYPE_META,
  parseTimecodeToSeconds,
  PENETRATION_META,
  PLATFORM_META,
  safeHttpUrl,
  safeMediaSrc,
  STATUS_LABELS,
  type VisualEffectsMode,
} from '@/lib/utils';
import { Button } from './ui/button';
import type { CinemaParticleTrigger, ParticleRect, RawBgraBitmap } from './CinemaParticleField';
import { ConfirmDialog } from './ConfirmDialog';
import {
  buildInitialEditForm,
  CardEditDeck,
  computeEditDirtySections,
  type CardEditFormState,
  type EditSectionId,
} from './CardEditDeck';
import { DistillNoteComposer } from './DistillNoteComposer';

interface CaptureDesktopBridge {
  captureRect?: (rect: ParticleRect) => Promise<RawBgraBitmap | null>;
}

function findCachedLoadedImage(src: string): HTMLImageElement | null {
  if (!src || typeof document === 'undefined') return null;
  const imgs = document.querySelectorAll('img');
  for (let i = 0; i < imgs.length; i++) {
    const img = imgs[i];
    if (!img.complete || img.naturalWidth <= 0) continue;
    const attrSrc = img.getAttribute('src') || '';
    if (attrSrc === src || img.src === src || (src.startsWith('/') && img.src.endsWith(src))) {
      return img;
    }
  }
  return null;
}

interface ReadingDrawerProps {
  item: VideoItem | null;
  positionLabel: string;
  tourActive?: boolean;
  fxMode?: VisualEffectsMode;
  onParticleTrigger?: (opts: CinemaParticleTrigger) => void;
  followedCreators?: FollowedCreator[];
  onToggleFollowCreator?: (item: VideoItem) => Promise<void>;
  onOpenCreatorZone?: (creatorId?: number | null) => void;
  isSnoozed?: boolean;
  onToggleSnoozeVideo?: (item: VideoItem) => void;
  onMoveToBenchmark?: (item: VideoItem) => Promise<void>;
  onMoveToVault?: (item: VideoItem) => Promise<void>;
  onDeconstructUpdated?: (updated: VideoItem) => void;
  distilledNotes?: DistilledNote[];
  onDistilledNoteSaved?: (note: DistilledNote) => Promise<void> | void;
  onOpenDistillery?: (noteId?: number) => void;
  onReleaseVideoMedia?: (item: VideoItem) => Promise<void>;
  onClose: () => void;
  onStep: (delta: -1 | 1) => void;
  onPatch: (id: number, patch: Partial<VideoItem> & { record_style_learning?: boolean }) => Promise<VideoItem | void>;
  onVideoCached?: (updated: VideoItem, storage?: StorageStatus) => void;
  onHardDelete: (id: number) => Promise<void>;
  onJumpRelated: (id: number) => void;
}

interface ParsedChapter {
  idx: number;
  timeSec: number | null;
  tc: string;
  text: string;
  raw: string;
  frameSrc?: string;
}

interface TranscriptLine {
  idx: number;
  timeSec: number | null;
  tc: string;
  text: string;
}

function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

function parsePointTimecode(raw: string): { tc: string; timeSec: number | null; cleanText: string } {
  const m = raw.match(/(?:\[|【|\()?(\d{1,2}:\d{2}(?::\d{2})?)(?:\]|】|\))?/);
  if (!m) return { tc: '', timeSec: null, cleanText: raw.trim() };
  const tc = m[1];
  const timeSec = parseTimecodeToSeconds(tc);
  const cleanText = raw.replace(m[0], '').replace(/^[\s\-—:：·]+/, '').trim() || raw.trim();
  return { tc, timeSec, cleanText };
}

function parseTranscriptLines(raw: string): TranscriptLine[] {
  if (!raw || !raw.trim()) return [];
  const rawLines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out: TranscriptLine[] = [];
  rawLines.forEach((line, idx) => {
    const m = line.match(/^(?:\[|【)?(\d{1,2}:\d{2}(?::\d{2})?)(?:\]|】)?[\s\-—:：]*(.*)$/);
    if (m) {
      out.push({
        idx,
        tc: m[1],
        timeSec: parseTimecodeToSeconds(m[1]),
        text: m[2].trim() || line,
      });
    } else {
      out.push({ idx, tc: '', timeSec: null, text: line });
    }
  });
  return out;
}

function formatItemMarkdown(it: VideoItem): string {
  const lines = [`# ${it.title}`];
  const meta = [
    `平台：${PLATFORM_META[it.platform]?.label || it.platform}`,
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
  if (it.pitfalls) lines.push('## 前提限制与避坑提醒', it.pitfalls, '');
  if (it.key_points.length) lines.push('## 核心要点', ...it.key_points.map((x) => `- ${x}`), '');
  if (it.steps.length) {
    lines.push('## 实操步骤', ...it.steps.map((x, idx) => `- [${it.checklist_done.includes(idx) ? 'x' : ' '}] ${idx + 1}. ${x}`), '');
  }
  if (it.resources.length) lines.push('## 提及资源', ...it.resources.map((x) => `- ${x}`), '');
  if (it.comment_highlights) lines.push('## 评论区精华', it.comment_highlights, '');
  if (it.plain_explainer) lines.push('## 通俗解读与背景补充', it.plain_explainer, '');
  if (it.user_notes) lines.push('## 我的批注', it.user_notes, '');
  if (it.transcript) lines.push('## 逐字稿', it.transcript, '');
  return lines.join('\n');
}

const RATES = [1, 1.25, 1.5, 2] as const;
const PLAYBACK_MEMORY_KEY = 'clipvault:playback_pos:v1';

function readPlaybackMemory(): Record<string, { t: number; ts: number }> {
  try {
    const raw = localStorage.getItem(PLAYBACK_MEMORY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function getSavedPlaybackSec(videoKey?: string): number {
  if (!videoKey) return 0;
  const map = readPlaybackMemory();
  const entry = map[videoKey];
  return entry && Number.isFinite(entry.t) && entry.t >= 5 ? entry.t : 0;
}

function savePlaybackSec(videoKey: string | undefined, sec: number, duration: number) {
  if (!videoKey || !Number.isFinite(sec) || !Number.isFinite(duration) || duration <= 12) return;
  try {
    const map = readPlaybackMemory();
    if (sec < 5 || duration - sec <= 7) {
      if (videoKey in map) {
        delete map[videoKey];
        localStorage.setItem(PLAYBACK_MEMORY_KEY, JSON.stringify(map));
      }
      return;
    }
    map[videoKey] = { t: Math.floor(sec), ts: Date.now() };
    // Keep at most 80 most-recent entries
    const entries = Object.entries(map);
    if (entries.length > 80) {
      entries.sort((a, b) => (b[1]?.ts || 0) - (a[1]?.ts || 0));
      localStorage.setItem(PLAYBACK_MEMORY_KEY, JSON.stringify(Object.fromEntries(entries.slice(0, 80))));
    } else {
      localStorage.setItem(PLAYBACK_MEMORY_KEY, JSON.stringify(map));
    }
  } catch {}
}

export function ReadingDrawer({
  item,
  positionLabel,
  tourActive = false,
  fxMode = 'smooth',
  onParticleTrigger,
  followedCreators = [],
  onToggleFollowCreator,
  onOpenCreatorZone,
  isSnoozed = false,
  onToggleSnoozeVideo,
  onMoveToBenchmark,
  onMoveToVault,
  onDeconstructUpdated,
  distilledNotes = [],
  onDistilledNoteSaved,
  onOpenDistillery,
  onReleaseVideoMedia,
  onClose,
  onStep,
  onPatch,
  onVideoCached,
  onHardDelete,
  onJumpRelated,
}: ReadingDrawerProps) {
  const [activeTab, setActiveTab] = React.useState<'deconstruct' | 'highlights' | 'explainer' | 'comments' | 'transcript'>('highlights');
  const [deconstructing, setDeconstructing] = React.useState(false);
  const [notesDraft, setNotesDraft] = React.useState('');
  const [saveState, setSaveState] = React.useState<'' | 'saving' | 'saved'>('');
  const [autoFollow, setAutoFollow] = React.useState(true);
  const [transcriptQuery, setTranscriptQuery] = React.useState('');
  const [lightboxFrame, setLightboxFrame] = React.useState<KeyframeItem | null>(null);
  const [showSheetMode, setShowSheetMode] = React.useState(false);

  // Video & Keyframe Slide Playback State
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const scrubberTrackRef = React.useRef<HTMLDivElement | null>(null);
  const dialogShellRef = React.useRef<HTMLDivElement | null>(null);
  const prevOpenRef = React.useRef(false);
  const closeSnapshotCanvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const closeAlreadyFiredRef = React.useRef(false);
  const closingInFlightRef = React.useRef(false);
  const closeHandlerRef = React.useRef<() => void>(onClose);
  const lastOpenMetaRef = React.useRef<{ rect: ParticleRect | null; accentHex: string; coverSrc: string }>({
    rect: null,
    accentHex: '#0071E3',
    coverSrc: '',
  });
  const [isPlaying, setIsPlaying] = React.useState(false);
  const [currentTime, setCurrentTime] = React.useState(0);
  const [mediaDuration, setMediaDuration] = React.useState(0);
  const [bufferedPct, setBufferedPct] = React.useState(0);
  const [playbackRate, setPlaybackRate] = React.useState<number>(1);
  const [muted, setMuted] = React.useState(false);
  const [volume, setVolume] = React.useState<number>(0.9);
  const [hudBadge, setHudBadge] = React.useState<string | null>(null);
  const hudTimerRef = React.useRef<number | null>(null);
  const lastSavedPlaybackAtRef = React.useRef(0);
  const resumedForKeyRef = React.useRef<string>('');
  const [slideIdx, setSlideIdx] = React.useState(0);
  const [cachingVideo, setCachingVideo] = React.useState(false);
  const [hoverMarker, setHoverMarker] = React.useState<{ pct: number; tc: string; label: string; thumb?: string } | null>(null);
  const [hoverNorm, setHoverNorm] = React.useState<number | null>(null);
  const tabRefs = React.useRef<Record<string, HTMLButtonElement | null>>({});

  // Structured Edit Mode + Precision Stacked Distill Mode + Confirmation Guards
  const [editMode, setEditMode] = React.useState(false);
  const [editSection, setEditSection] = React.useState<EditSectionId>('basic');
  const [savingEdit, setSavingEdit] = React.useState(false);
  const [rememberStyle, setRememberStyle] = React.useState(true);
  const [editInitialForm, setEditInitialForm] = React.useState<CardEditFormState>(() => ({
    title: '',
    tldr: '',
    category: '未分类',
    content_type: '想法观点',
    tags: [],
    key_points: [],
    steps: [],
    pitfalls: '',
    comment_highlights: '',
    plain_explainer: '',
    resources: [],
    transcript: '',
  }));
  const [editForm, setEditForm] = React.useState<CardEditFormState>(() => ({
    title: '',
    tldr: '',
    category: '未分类',
    content_type: '想法观点',
    tags: [],
    key_points: [],
    steps: [],
    pitfalls: '',
    comment_highlights: '',
    plain_explainer: '',
    resources: [],
    transcript: '',
  }));
  const [distillMode, setDistillMode] = React.useState(false);
  const [stackFront, setStackFront] = React.useState<'video' | 'companion'>('video');
  const [distillDirty, setDistillDirty] = React.useState(false);
  const [copiedCoreIdea, setCopiedCoreIdea] = React.useState(false);
  const handleCopyCoreIdea = React.useCallback(async () => {
    if (!item) return;
    const text = buildAgentCoreIdeaPrompt(item);
    await copyToClipboard(text);
    setCopiedCoreIdea(true);
    toast.success(`已复制 AI 核心思想复用包（${text.length} 字），直接粘贴发给你的 Agent 即可复用`);
    window.setTimeout(() => setCopiedCoreIdea(false), 2000);
  }, [item]);
  const [confirmSaveEditOpen, setConfirmSaveEditOpen] = React.useState(false);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = React.useState(false);
  const [deletingItem, setDeletingItem] = React.useState(false);
  const [pendingDiscardAction, setPendingDiscardAction] = React.useState<null | {
    title: string;
    description: string;
    run: () => void;
  }>(null);
  const saveTimer = React.useRef<number | null>(null);
  const chapterRefs = React.useRef<Record<number, HTMLButtonElement | null>>({});
  const lyricRefs = React.useRef<Record<number, HTMLButtonElement | null>>({});
  const frameRefs = React.useRef<Record<number, HTMLButtonElement | null>>({});
  const lastScrolledChapterRef = React.useRef(-1);
  const lastScrolledLyricRef = React.useRef(-1);

  const localVideoSrc = item?.local_video_path ? safeMediaSrc(item.local_video_path) : '';
  const keyframes = item?.keyframes ?? [];
  const totalDurationSec = React.useMemo(() => {
    if (mediaDuration > 0) return mediaDuration;
    if (item?.duration) {
      const parsed = parseTimecodeToSeconds(item.duration);
      if (parsed > 0) return parsed;
    }
    const maxKf = keyframes.reduce((acc, k) => Math.max(acc, parseTimecodeToSeconds(k.timestamp || '')), 0);
    return maxKf > 0 ? maxKf + 5 : 60;
  }, [mediaDuration, item?.duration, keyframes]);

  const parsedChapters = React.useMemo<ParsedChapter[]>(() => {
    if (!item?.key_points?.length) return [];
    return item.key_points.map((raw, idx) => {
      const { tc, timeSec, cleanText } = parsePointTimecode(raw);
      let frameSrc = '';
      if (timeSec !== null && keyframes.length > 0) {
        let best = keyframes[0];
        let bestDiff = Infinity;
        for (const kf of keyframes) {
          const d = Math.abs(parseTimecodeToSeconds(kf.timestamp || '') - timeSec);
          if (d < bestDiff) {
            bestDiff = d;
            best = kf;
          }
        }
        frameSrc = safeMediaSrc(best?.src);
      }
      return { idx, timeSec, tc, text: cleanText, raw, frameSrc };
    });
  }, [item?.key_points, keyframes]);

  const transcriptLines = React.useMemo<TranscriptLine[]>(
    () => parseTranscriptLines(item?.transcript || ''),
    [item?.transcript]
  );

  // Scrubber timeline markers: merge timed key_points + keyframes cleanly
  const timelineMarkers = React.useMemo(() => {
    const raw: Array<{ timeSec: number; tc: string; label: string; thumb?: string; kind: 'chapter' | 'frame' }> = [];
    for (const ch of parsedChapters) {
      if (ch.timeSec !== null && ch.timeSec >= 0) {
        raw.push({
          timeSec: ch.timeSec,
          tc: ch.tc,
          label: ch.text.slice(0, 32),
          thumb: ch.frameSrc,
          kind: 'chapter',
        });
      }
    }
    for (const kf of keyframes) {
      const sec = parseTimecodeToSeconds(kf.timestamp || '');
      if (sec >= 0 && !raw.some((m) => Math.abs(m.timeSec - sec) <= 2)) {
        raw.push({
          timeSec: sec,
          tc: kf.timestamp || formatClock(sec),
          label: kf.caption || `关键帧 ${kf.timestamp}`,
          thumb: safeMediaSrc(kf.src),
          kind: 'frame',
        });
      }
    }
    return raw.sort((a, b) => a.timeSec - b.timeSec);
  }, [parsedChapters, keyframes]);

  // Active indices synchronized to currentTime (or slideIdx when browsing keyframes without video)
  const effectiveTimeSec = React.useMemo(() => {
    if (localVideoSrc) return currentTime;
    if (keyframes[slideIdx]?.timestamp) return parseTimecodeToSeconds(keyframes[slideIdx].timestamp);
    return currentTime;
  }, [localVideoSrc, currentTime, keyframes, slideIdx]);

  const activeChapterIdx = React.useMemo(() => {
    const timed = parsedChapters.filter((c) => c.timeSec !== null);
    if (!timed.length) return -1;
    let chosen = timed[0].idx;
    for (const c of timed) {
      if ((c.timeSec as number) <= effectiveTimeSec + 0.6) chosen = c.idx;
    }
    return chosen;
  }, [parsedChapters, effectiveTimeSec]);

  const activeTranscriptIdx = React.useMemo(() => {
    const timed = transcriptLines.filter((l) => l.timeSec !== null);
    if (!timed.length) return -1;
    let chosen = timed[0].idx;
    for (const l of timed) {
      if ((l.timeSec as number) <= effectiveTimeSec + 0.5) chosen = l.idx;
    }
    return chosen;
  }, [transcriptLines, effectiveTimeSec]);

  const activeFrameIdx = React.useMemo(() => {
    if (!keyframes.length) return -1;
    if (!localVideoSrc) return Math.max(0, Math.min(keyframes.length - 1, slideIdx));
    let chosen = 0;
    for (let i = 0; i < keyframes.length; i++) {
      if (parseTimecodeToSeconds(keyframes[i].timestamp || '') <= currentTime + 0.8) chosen = i;
    }
    return chosen;
  }, [keyframes, localVideoSrc, slideIdx, currentTime]);

  // Reset state whenever switching video item
  React.useEffect(() => {
    setNotesDraft(item?.user_notes ?? '');
    setSaveState('');
    setActiveTab(item?.workspace_scope === 'benchmark' ? 'deconstruct' : 'highlights');
    setDeconstructing(false);
    setTranscriptQuery('');
    setLightboxFrame(null);
    setShowSheetMode(false);
    setEditMode(false);
    setEditSection('basic');
    setDistillMode(false);
    setStackFront('video');
    setDistillDirty(false);
    setConfirmSaveEditOpen(false);
    setConfirmDeleteOpen(false);
    setPendingDiscardAction(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setMediaDuration(0);
    setBufferedPct(0);
    setSlideIdx(0);
    setCachingVideo(false);
    setHudBadge(null);
    lastSavedPlaybackAtRef.current = 0;
    resumedForKeyRef.current = '';
    lastScrolledChapterRef.current = -1;
    lastScrolledLyricRef.current = -1;
  }, [item?.id]);

  // Auto-follow scroll in right companion panel (also syncs immediately on tab switch or seek even while paused!)
  React.useEffect(() => {
    if (!autoFollow) return;
    if (activeTab === 'highlights' && activeChapterIdx >= 0 && (isPlaying || activeChapterIdx !== lastScrolledChapterRef.current)) {
      lastScrolledChapterRef.current = activeChapterIdx;
      chapterRefs.current[activeChapterIdx]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
    if (activeTab === 'transcript' && activeTranscriptIdx >= 0 && (isPlaying || activeTranscriptIdx !== lastScrolledLyricRef.current)) {
      lastScrolledLyricRef.current = activeTranscriptIdx;
      lyricRefs.current[activeTranscriptIdx]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [autoFollow, isPlaying, activeTab, activeChapterIdx, activeTranscriptIdx]);

  // Keep active keyframe visible inside horizontal filmstrip as playback progresses
  React.useEffect(() => {
    if (activeFrameIdx < 0 || showSheetMode) return;
    frameRefs.current[activeFrameIdx]?.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
      inline: 'center',
    });
  }, [activeFrameIdx, showSheetMode]);

  const flashHud = React.useCallback((label: string, durationMs = 700) => {
    setHudBadge(label);
    if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    hudTimerRef.current = window.setTimeout(() => setHudBadge(null), durationMs);
  }, []);

  const tryResumePlayback = React.useCallback(
    (v: HTMLVideoElement | null) => {
      if (!v || !item || item.is_demo || tourActive) return;
      const memKey = item.video_key || `id:${item.id}`;
      if (resumedForKeyRef.current === memKey) return;
      const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
      if (dur <= 12) return;
      resumedForKeyRef.current = memKey;
      const savedSec = getSavedPlaybackSec(memKey);
      if (savedSec >= 5 && dur > savedSec + 8) {
        v.currentTime = savedSec;
        setCurrentTime(savedSec);
        flashHud(`已续播至 ${formatClock(savedSec)}`, 1600);
      }
    },
    [item, tourActive, flashHud]
  );

  // Also attempt resume if browser served cached video metadata synchronously before React attached listener
  React.useEffect(() => {
    const v = videoRef.current;
    if (v && v.readyState >= 1) {
      tryResumePlayback(v);
    }
  }, [item?.id, localVideoSrc, tryResumePlayback]);

  React.useEffect(() => {
    return () => {
      if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    };
  }, []);

  const seekToSeconds = React.useCallback(
    (secs: number, autoPlay = true) => {
      const clamped = Math.max(0, Math.min(totalDurationSec, secs));
      setCurrentTime(clamped);
      if (videoRef.current && localVideoSrc) {
        videoRef.current.currentTime = clamped;
        if (autoPlay) videoRef.current.play().catch(() => {});
      } else if (keyframes.length > 0) {
        // Without local video, jump keyframe slideshow to nearest timestamp!
        let bestIdx = 0;
        let bestDiff = Infinity;
        keyframes.forEach((kf, i) => {
          const d = Math.abs(parseTimecodeToSeconds(kf.timestamp || '') - clamped);
          if (d < bestDiff) {
            bestDiff = d;
            bestIdx = i;
          }
        });
        setSlideIdx(bestIdx);
      }
    },
    [totalDurationSec, localVideoSrc, keyframes]
  );

  const togglePlay = React.useCallback(() => {
    const v = videoRef.current;
    if (!v || !localVideoSrc) return;
    if (v.paused) {
      v.play().catch(() => {});
    } else {
      v.pause();
    }
  }, [localVideoSrc]);

  const applyRate = (nextRate: number) => {
    setPlaybackRate(nextRate);
    if (videoRef.current) videoRef.current.playbackRate = nextRate;
    flashHud(`${nextRate}x 倍速`);
  };

  const toggleMute = React.useCallback(() => {
    setMuted((m) => {
      const next = !m;
      if (videoRef.current) videoRef.current.muted = next;
      flashHud(next ? '已静音' : '已开启声音');
      return next;
    });
  }, [flashHud]);

  const applyVolume = (val: number) => {
    const v = Math.max(0, Math.min(1, val));
    setVolume(v);
    const shouldMute = v <= 0.01;
    setMuted(shouldMute);
    if (videoRef.current) {
      videoRef.current.volume = v;
      videoRef.current.muted = shouldMute;
    }
  };

  const handleSetCoverFrame = async (kf: KeyframeItem) => {
    if (!item || !kf.src) return;
    await onPatch(item.id, { cover_url: kf.src });
    toast.success(`已将 ${kf.timestamp || '当前帧'} 设为卡片封面`);
  };

  const stepMarker = (dir: -1 | 1) => {
    if (!timelineMarkers.length) return;
    if (dir < 0) {
      const prev = [...timelineMarkers].reverse().find((m) => m.timeSec < effectiveTimeSec - 1.5);
      seekToSeconds(prev ? prev.timeSec : timelineMarkers[0].timeSec, true);
    } else {
      const next = timelineMarkers.find((m) => m.timeSec > effectiveTimeSec + 1.0);
      seekToSeconds(next ? next.timeSec : timelineMarkers[timelineMarkers.length - 1].timeSec, true);
    }
  };

  const handleCacheVideoNow = async () => {
    if (!item || cachingVideo) return;
    setCachingVideo(true);
    toast.info('正在拉取原视频并做 H.264 视觉无损精压，通常需要 5~15 秒...');
    try {
      const res = await api.cacheItemVideo(item.id);
      if (res.ok && res.item) {
        onVideoCached?.(res.item, res.storage);
        if (res.already_cached) {
          toast.success('本地精压视频已就绪');
        } else if (res.compression) {
          toast.success(
            `已缓存本片：${res.compression.original_label} → ${res.compression.compressed_label}（省 ${res.compression.saved_pct}%，耗时 ${res.compression.elapsed_sec}s）`
          );
        } else {
          toast.success('已缓存本地视频，可直接秒播');
        }
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '缓存本地视频失败');
    } finally {
      setCachingVideo(false);
    }
  };

  const linkedDistilledNotes = React.useMemo(() => {
    if (!item) return [];
    return distilledNotes.filter((n) =>
      n.source_videos.some((sv) => sv.video_key === item.video_key || sv.video_id === item.id)
    );
  }, [distilledNotes, item]);

  const editHasDirty = React.useMemo(() => {
    if (!editMode) return false;
    return Object.values(computeEditDirtySections(editForm, editInitialForm)).some(Boolean);
  }, [editMode, editForm, editInitialForm]);

  const openEditMode = React.useCallback(
    (target: VideoItem, initialSection: EditSectionId = 'basic') => {
      const doOpen = () => {
        const init = buildInitialEditForm(target);
        setEditInitialForm(init);
        setEditForm(init);
        setEditSection(initialSection);
        setDistillMode(false);
        setEditMode(true);
      };
      if (distillMode && distillDirty) {
        setPendingDiscardAction({
          title: '切换前确认：沉淀笔记尚未入池',
          description: '当前右侧个人沉淀笔记有尚未确认写入的改动，切换去编辑卡片将暂时收起沉淀栏（新草稿会本地暂存）。确认继续吗？',
          run: doOpen,
        });
        return;
      }
      doOpen();
    },
    [distillMode, distillDirty]
  );

  const requestExitEdit = React.useCallback(
    (afterExit?: () => void) => {
      if (editMode && editHasDirty) {
        setPendingDiscardAction({
          title: '放弃未保存的卡片修改？',
          description: '你对这张卡片的修改尚未保存，关闭编辑后未保存的改动将被还原。',
          run: () => {
            setEditMode(false);
            afterExit?.();
          },
        });
        return;
      }
      setEditMode(false);
      afterExit?.();
    },
    [editMode, editHasDirty]
  );

  const toggleDistillMode = React.useCallback(() => {
    if (distillMode) {
      if (distillDirty) {
        setPendingDiscardAction({
          title: '退出个人沉淀笔记栏？',
          description: '右侧个人笔记还有尚未点「确认沉淀入池」的改动（新建草稿会自动暂存在本地）。确认退出沉淀视图回到普通双栏吗？',
          run: () => {
            setDistillMode(false);
            setDistillDirty(false);
          },
        });
        return;
      }
      setDistillMode(false);
      return;
    }
    const enter = () => {
      setEditMode(false);
      setStackFront('video');
      setDistillMode(true);
    };
    if (editMode && editHasDirty) {
      setPendingDiscardAction({
        title: '进入沉淀笔记前确认',
        description: '当前卡片编辑区还有未保存改动，直接进入沉淀笔记将放弃卡片编辑。确认继续吗？',
        run: enter,
      });
      return;
    }
    enter();
  }, [distillMode, distillDirty, editMode, editHasDirty]);

  const handleSaveEdit = async () => {
    if (!item) return;
    setSavingEdit(true);
    try {
      const patch = {
        title: editForm.title.trim() || item.title,
        tldr: editForm.tldr.trim(),
        category: editForm.category.trim() || '未分类',
        content_type: editForm.content_type,
        tags: editForm.tags.map((s) => s.trim()).filter(Boolean).slice(0, 8),
        pitfalls: editForm.pitfalls.trim(),
        comment_highlights: editForm.comment_highlights.trim(),
        key_points: editForm.key_points.map((s) => s.trim()).filter(Boolean),
        steps: editForm.steps.map((s) => s.trim()).filter(Boolean),
        resources: editForm.resources.map((s) => s.trim()).filter(Boolean),
        plain_explainer: editForm.plain_explainer.trim(),
        transcript: editForm.transcript.trim(),
        record_style_learning: rememberStyle,
      };
      const updated = await onPatch(item.id, patch);
      setConfirmSaveEditOpen(false);
      setEditMode(false);
      const learned = updated && typeof updated === 'object' ? (updated as VideoItem)._style_learned : 0;
      toast.success(
        learned && learned > 0
          ? `已确认保存修改，并记住 ${learned} 处你的改写风格（下次整理自动对齐）`
          : '已确认保存修改'
      );
    } finally {
      setSavingEdit(false);
    }
  };

  const handleConfirmedHardDelete = async () => {
    if (!item || deletingItem) return;
    setDeletingItem(true);
    setConfirmDeleteOpen(false);
    try {
      if (videoRef.current && !videoRef.current.paused) {
        try {
          videoRef.current.pause();
        } catch {}
      }
      // Special Ember Vortex Incineration Particle FX for Deletion (active in smooth & particle modes!)
      if (fxMode !== 'basic' && onParticleTrigger) {
        const isDark = document.documentElement.dataset.theme === 'starry-obsidian';
        const shell = dialogShellRef.current;
        const r = shell?.getBoundingClientRect();
        const rect =
          r && r.width > 40 && r.height > 40
            ? { left: r.left, top: r.top, width: r.width, height: r.height }
            : lastOpenMetaRef.current.rect;
        const desktopCap = (window as unknown as { clipvaultDesktop?: CaptureDesktopBridge }).clipvaultDesktop?.captureRect;
        let rawBitmap: RawBgraBitmap | null = null;
        if (desktopCap && rect) {
          rawBitmap = await Promise.race([
            desktopCap(rect).catch(() => null),
            new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 110)),
          ]);
        }
        const liveFrame = rawBitmap ? null : captureLiveVideoFrame();
        const fallbackCover =
          safeMediaSrc(item.cover_url) ||
          (item.keyframes?.length ? safeMediaSrc(item.keyframes[0]?.src) : '');
        closeAlreadyFiredRef.current = true;
        onParticleTrigger({
          mode: 'delete',
          rect,
          radius: 20,
          accentHex: '#F97316',
          isDark,
          rawBitmap: rawBitmap || undefined,
          domShell: rawBitmap ? undefined : shell,
          mediaSource: rawBitmap ? undefined : liveFrame,
          coverSrc: rawBitmap || liveFrame ? undefined : fallbackCover,
          layout: 'cinema',
        });
      }
      await onHardDelete(item.id);
    } finally {
      setDeletingItem(false);
    }
  };

  // Keyboard shortcuts inside Cinema Study Studio
  React.useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (lightboxFrame) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setLightboxFrame(null);
        }
        return;
      }
      if (e.key === 'Escape') {
        if (tourActive || confirmDeleteOpen || confirmSaveEditOpen || pendingDiscardAction) return;
        if (editMode) {
          e.preventDefault();
          requestExitEdit();
          return;
        }
        closeHandlerRef.current();
      } else if (e.altKey && e.key.toLowerCase() === 's' && distillMode) {
        e.preventDefault();
        setStackFront((cur) => (cur === 'video' ? 'companion' : 'video'));
      } else if (e.code === 'Space' && localVideoSrc && !editMode) {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft' && !editMode) {
        e.preventDefault();
        if (localVideoSrc) {
          seekToSeconds(currentTime - 5, isPlaying);
          flashHud('快退 5s');
        } else if (keyframes.length > 1) {
          setSlideIdx((i) => Math.max(0, i - 1));
        }
      } else if (e.key === 'ArrowRight' && !editMode) {
        e.preventDefault();
        if (localVideoSrc) {
          seekToSeconds(currentTime + 5, isPlaying);
          flashHud('快进 5s');
        } else if (keyframes.length > 1) {
          setSlideIdx((i) => Math.min(keyframes.length - 1, i + 1));
        }
      } else if ((e.key === 'm' || e.key === 'M') && localVideoSrc && !editMode) {
        e.preventDefault();
        toggleMute();
      } else if ((e.key === 'f' || e.key === 'F') && localVideoSrc && !editMode) {
        e.preventDefault();
        videoRef.current?.requestFullscreen?.().catch(() => {});
      } else if (e.key === 'j' || e.key === 'J') {
        e.preventDefault();
        onStep(1);
      } else if (e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        onStep(-1);
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        onPatch(item.id, { starred: !item.starred });
        toast.success(item.starred ? '已取消标星' : '已加入标星精选');
      } else if (e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        const next = item.status === 'done' ? 'inbox' : 'done';
        onPatch(item.id, { status: next });
        toast.success(`已标记为「${STATUS_LABELS[next]}」`);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [item, tourActive, lightboxFrame, editMode, localVideoSrc, currentTime, isPlaying, keyframes.length, onClose, onStep, onPatch, togglePlay, toggleMute, flashHud, seekToSeconds]);

  const handleNotesChange = (val: string) => {
    setNotesDraft(val);
    if (!item) return;
    setSaveState('saving');
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    const id = item.id;
    saveTimer.current = window.setTimeout(async () => {
      await onPatch(id, { user_notes: val });
      setSaveState('saved');
    }, 500);
  };

  const handleToggleStep = (idx: number) => {
    if (!item) return;
    const set = new Set(item.checklist_done);
    if (set.has(idx)) set.delete(idx);
    else set.add(idx);
    onPatch(item.id, { checklist_done: [...set].sort((a, b) => a - b) });
  };

  const handleScrubClientX = (clientX: number) => {
    const track = scrubberTrackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    const norm = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    seekToSeconds(norm * totalDurationSec, isPlaying);
  };

  const handleTrackHover = (clientX: number) => {
    const track = scrubberTrackRef.current;
    if (!track || totalDurationSec <= 0) return;
    const rect = track.getBoundingClientRect();
    const norm = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    setHoverNorm(norm);
    const sec = norm * totalDurationSec;
    const pct = norm * 100;

    // Pick nearest chapter label & nearest keyframe thumbnail cleanly
    let label = '';
    for (const ch of parsedChapters) {
      if (ch.timeSec !== null && ch.timeSec <= sec + 1) label = ch.text;
    }
    let thumb = coverUrl;
    if (keyframes.length > 0) {
      let bestKf = keyframes[0];
      let bestDiff = Infinity;
      for (const kf of keyframes) {
        const d = Math.abs(parseTimecodeToSeconds(kf.timestamp || '') - sec);
        if (d < bestDiff) {
          bestDiff = d;
          bestKf = kf;
        }
      }
      thumb = safeMediaSrc(bestKf?.src) || coverUrl;
      if (!label && bestKf?.caption) label = bestKf.caption;
    }
    setHoverMarker({
      pct,
      tc: formatClock(sec),
      label: (label || '点击跳到此时间点').slice(0, 34),
      thumb,
    });
  };

  const isNoteOrArticle = Boolean(
    item && !localVideoSrc && /图文轮播|长图文|图文笔记|文章/.test(item.penetration_note || '')
  );
  const isBenchmark = item?.workspace_scope === 'benchmark';

  const handleRunDeconstructHere = async () => {
    if (!item || deconstructing) return;
    setDeconstructing(true);
    try {
      const res = await api.deconstructVideo(item.id, { mode: 'now' });
      if (res.item) onDeconstructUpdated?.(res.item);
      toast.success(res.instant ? '已完成结构化爆款拆解！' : '已启动本地拉取与一键拆解，稍后自动刷新');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '拆解失败');
    } finally {
      setDeconstructing(false);
    }
  };

  const handleCopyRemixPackHere = async () => {
    if (!item) return;
    try {
      const pack = await api.getRemixPack(item.id);
      await copyToClipboard(pack.markdown);
      toast.success('已复制完整复刻素材包（含本地原片与关键帧绝对路径 + 节奏骨架 + 你的人设）');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '复制素材包失败');
    }
  };

  const handleRevealLocalAssetHere = async () => {
    if (!item) return;
    try {
      const pack = await api.getRemixPack(item.id);
      const target = pack.local_video_abs || pack.keyframe_dir_abs || pack.cover_abs;
      if (!target) {
        toast.info('该视频尚未缓存本地文件，先点左侧「缓存视频播放」即可本地定位');
        return;
      }
      const desktop = (window as unknown as { clipvaultDesktop?: { revealPath?: (p: string) => Promise<boolean> } }).clipvaultDesktop;
      if (desktop?.revealPath && (await desktop.revealPath(target))) {
        toast.success('已在资源管理器中定位本地视频/素材位置');
      } else {
        await copyToClipboard(target);
        toast.success(`已复制本地素材精确路径：${target}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '定位本地素材失败');
    }
  };

  const open = Boolean(item);
  const url = item ? safeHttpUrl(item.url) : '';
  const coverUrl = item ? safeMediaSrc(item.cover_url) : '';
  const sheetUrl = item ? safeMediaSrc(item.contact_sheet_path) : '';
  const catSlot = item ? getCategorySlot(item.category) : -1;
  const pMeta = item ? PENETRATION_META[item.penetration_level] || PENETRATION_META.L1 : PENETRATION_META.L1;
  const doneSteps = item ? item.checklist_done.filter((i) => i >= 0 && i < item.steps.length).length : 0;
  const stepPct = item && item.steps.length > 0 ? Math.round((doneSteps / item.steps.length) * 100) : 0;

  const matchedCreator = React.useMemo(() => {
    if (!item?.author) return null;
    return (
      followedCreators.find(
        (c) =>
          (item.author_sec_uid && c.sec_uid && c.sec_uid === item.author_sec_uid) ||
          c.nickname.toLowerCase() === item.author.toLowerCase()
      ) || null
    );
  }, [followedCreators, item?.author, item?.author_sec_uid]);

  const progressPct = totalDurationSec > 0 ? Math.max(0, Math.min(100, (effectiveTimeSec / totalDurationSec) * 100)) : 0;
  const currentChapter = activeChapterIdx >= 0 ? parsedChapters[activeChapterIdx] : null;
  const currentLyric = activeTranscriptIdx >= 0 ? transcriptLines[activeTranscriptIdx] : null;
  const currentSlide = keyframes[Math.max(0, Math.min(keyframes.length - 1, slideIdx))] || null;
  const ambientBackdropSrc =
    (activeFrameIdx >= 0 && keyframes[activeFrameIdx] ? safeMediaSrc(keyframes[activeFrameIdx].src) : '') ||
    (currentSlide ? safeMediaSrc(currentSlide.src) : '') ||
    coverUrl;

  const filteredTranscript = React.useMemo(() => {
    const q = transcriptQuery.trim().toLowerCase();
    if (!q) return transcriptLines;
    return transcriptLines.filter((l) => l.text.toLowerCase().includes(q) || l.tc.includes(q));
  }, [transcriptLines, transcriptQuery]);

  const commentsCount = (item?.comments?.length || 0) + (item?.comment_highlights ? 1 : 0);

  const preventOnboardingDismiss = (event: { target: EventTarget | null; preventDefault: () => void }) => {
    const targetEl = event.target as HTMLElement | null;
    if (tourActive || targetEl?.closest?.('[data-onboarding-ui="true"]')) {
      event.preventDefault();
    }
  };

  const captureLiveVideoFrame = React.useCallback((): HTMLCanvasElement | null => {
    const v = videoRef.current;
    if (!v || v.readyState < 2 || v.videoWidth <= 0 || v.videoHeight <= 0) return null;
    try {
      const c = closeSnapshotCanvasRef.current || document.createElement('canvas');
      closeSnapshotCanvasRef.current = c;
      const scale = Math.min(1, 320 / Math.max(v.videoWidth, v.videoHeight));
      c.width = Math.max(1, Math.round(v.videoWidth * scale));
      c.height = Math.max(1, Math.round(v.videoHeight * scale));
      const ctx = c.getContext('2d');
      if (!ctx) return null;
      ctx.drawImage(v, 0, 0, c.width, c.height);
      return c;
    } catch {
      return null;
    }
  }, []);

  const handleCloseWithParticles = React.useCallback(() => {
    if (closingInFlightRef.current) return;

    // Guard unsaved edits or unconfirmed personal distillation notes before closing!
    if (editMode && editHasDirty) {
      setPendingDiscardAction({
        title: '放弃未保存的编辑并关闭？',
        description: '卡片编辑区还有未保存改动，直接关闭将丢失本次编辑。',
        run: () => {
          setEditMode(false);
          onClose();
        },
      });
      return;
    }
    if (distillMode && distillDirty) {
      setPendingDiscardAction({
        title: '个人沉淀笔记尚未确认入池',
        description: '右侧个人笔记还有尚未点「确认沉淀入池」的内容（新建草稿会本地暂存）。确认先关闭放映室吗？',
        run: () => {
          setDistillMode(false);
          setDistillDirty(false);
          onClose();
        },
      });
      return;
    }

    if (fxMode !== 'particle' || !onParticleTrigger || !item) {
      onClose();
      return;
    }

    // Stop playback immediately so audio responds in 0ms and the captured frame is razor-sharp
    if (videoRef.current && !videoRef.current.paused) {
      try {
        videoRef.current.pause();
      } catch {}
    }

    const isDark = document.documentElement.dataset.theme === 'starry-obsidian';
    const accentHex = getCategoryAccentHex(getCategorySlot(item.category), isDark);
    const shell = dialogShellRef.current;
    const r = shell?.getBoundingClientRect();
    const rect =
      r && r.width > 40 && r.height > 40
        ? { left: r.left, top: r.top, width: r.width, height: r.height }
        : lastOpenMetaRef.current.rect;
    const liveFrame = captureLiveVideoFrame();
    const fallbackCover =
      safeMediaSrc(item.cover_url) ||
      (item.keyframes?.length ? safeMediaSrc(item.keyframes[0]?.src) : '');

    const desktopCap = (window as unknown as { clipvaultDesktop?: CaptureDesktopBridge }).clipvaultDesktop?.captureRect;

    if (desktopCap && rect) {
      closingInFlightRef.current = true;
      void Promise.race([
        desktopCap(rect).catch(() => null),
        new Promise<null>((resolve) => window.setTimeout(() => resolve(null), 110)),
      ]).then((rawBitmap) => {
        closingInFlightRef.current = false;
        closeAlreadyFiredRef.current = true;
        onParticleTrigger({
          mode: 'close',
          rect,
          radius: 20,
          accentHex,
          isDark,
          rawBitmap: rawBitmap || undefined,
          domShell: rawBitmap ? undefined : shell,
          mediaSource: rawBitmap ? undefined : liveFrame,
          coverSrc: rawBitmap || liveFrame ? undefined : fallbackCover,
          layout: 'cinema',
        });
        onClose();
      });
      return;
    }

    closeAlreadyFiredRef.current = true;
    onParticleTrigger({
      mode: 'close',
      rect,
      radius: 20,
      accentHex,
      isDark,
      domShell: shell,
      mediaSource: liveFrame,
      coverSrc: liveFrame ? undefined : fallbackCover,
      layout: 'cinema',
    });
    onClose();
  }, [fxMode, onParticleTrigger, item, captureLiveVideoFrame, onClose, editMode, editHasDirty, distillMode, distillDirty]);
  closeHandlerRef.current = handleCloseWithParticles;

  // Capture cinema shell geometry + cover/frame so HarmonyOS-style Fluid Micro-Sand Particle FX
  // triggers seamlessly whether opened/closed via click, Esc, overlay, or programmatic close.
  React.useLayoutEffect(() => {
    const isDark = document.documentElement.dataset.theme === 'starry-obsidian';
    const accentHex = getCategoryAccentHex(catSlot, isDark);
    const activeCoverSrc =
      coverUrl || (keyframes.length > 0 ? safeMediaSrc(keyframes[0]?.src) : '');
    const shell = dialogShellRef.current;
    const readRect = (): ParticleRect | null => {
      const r = shell?.getBoundingClientRect();
      return r && r.width > 40 && r.height > 40
        ? { left: r.left, top: r.top, width: r.width, height: r.height }
        : null;
    };

    if (open) {
      closeAlreadyFiredRef.current = false;
      closingInFlightRef.current = false;
      const rect = readRect();
      lastOpenMetaRef.current = {
        rect: rect || lastOpenMetaRef.current.rect,
        accentHex,
        coverSrc: activeCoverSrc,
      };
    }

    if (open && !prevOpenRef.current) {
      if (fxMode === 'particle' && onParticleTrigger) {
        const cachedCover = findCachedLoadedImage(activeCoverSrc);
        onParticleTrigger({
          mode: 'open',
          rect: readRect(),
          radius: 20,
          accentHex,
          isDark,
          domShell: shell,
          revealEl: shell,
          mediaSource: cachedCover,
          coverSrc: cachedCover ? undefined : activeCoverSrc,
          layout: 'cinema',
        });
      }
    } else if (!open && prevOpenRef.current) {
      if (!closeAlreadyFiredRef.current && fxMode === 'particle' && onParticleTrigger) {
        onParticleTrigger({
          mode: 'close',
          rect: lastOpenMetaRef.current.rect,
          radius: 20,
          accentHex: lastOpenMetaRef.current.accentHex,
          isDark,
          coverSrc: lastOpenMetaRef.current.coverSrc,
          layout: 'cinema',
        });
      }
      closeAlreadyFiredRef.current = false;
    }
    prevOpenRef.current = open;
  }, [open, catSlot, coverUrl, keyframes, fxMode, onParticleTrigger]);

  const isBasicFx = fxMode === 'basic';
  const isParticleFx = fxMode === 'particle';

  return (
    <Dialog.Root open={open} modal={!tourActive} onOpenChange={(o) => !o && handleCloseWithParticles()}>
      <AnimatePresence>
        {item && (
          <Dialog.Portal forceMount>
            <Dialog.Overlay asChild>
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: isBasicFx ? 0.1 : isParticleFx ? 0.36 : 0.18 }}
                className={cn(
                  'fixed inset-0 z-50',
                  isBasicFx ? 'bg-black/56' : 'bg-black/50 backdrop-blur-[4px]'
                )}
              />
            </Dialog.Overlay>

            <Dialog.Content
              asChild
              aria-describedby={undefined}
              onPointerDownOutside={preventOnboardingDismiss}
              onInteractOutside={preventOnboardingDismiss}
              onFocusOutside={preventOnboardingDismiss}
              onEscapeKeyDown={(e) => {
                if (tourActive) e.preventDefault();
              }}
            >
              <motion.div
                ref={dialogShellRef}
                data-cat={item.category}
                data-cat-slot={catSlot}
                initial={
                  isBasicFx
                    ? { opacity: 0 }
                    : isParticleFx
                      ? { opacity: 1 }
                      : { opacity: 0, scale: 0.952, y: 12 }
                }
                animate={
                  isBasicFx
                    ? { opacity: 1 }
                    : isParticleFx
                      ? { opacity: 1 }
                      : { opacity: 1, scale: 1, y: 0 }
                }
                exit={
                  isBasicFx
                    ? { opacity: 0 }
                    : isParticleFx
                      ? { opacity: 0, transition: { duration: 0.01 } }
                      : { opacity: 0, scale: 0.965, y: 10, transition: { duration: 0.18 } }
                }
                transition={
                  isBasicFx
                    ? { duration: 0.1 }
                    : isParticleFx
                      ? { duration: 0.01 }
                      : { type: 'spring', stiffness: 390, damping: 26, mass: 0.8 }
                }
                className="cat-tone cv-dialog-contain fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[min(1480px,95vw)] h-[min(92dvh,940px)] flex flex-col rounded-[20px] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] shadow-2xl overflow-hidden outline-none"
              >
                {/* Compact 52px Top Chrome: Navigation + Title + Creator Follow + Quick Actions */}
                <header data-snap="header" className="h-[54px] px-4 border-b border-[var(--cv-border)] bg-[var(--cv-topbar)] flex items-center justify-between gap-3 shrink-0">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <Button size="sm" variant="subtle" onClick={handleCloseWithParticles} title="返回 (Esc)" className="shrink-0">
                      <ArrowLeft className="w-3.5 h-3.5" />
                      <span className="hidden sm:inline">返回</span>
                    </Button>

                    <div className="inline-flex items-center gap-0.5 shrink-0">
                      <Button size="icon" variant="ghost" onClick={() => onStep(-1)} title="上一条 (K)" className="h-7 w-7">
                        <ChevronUp className="w-4 h-4" />
                      </Button>
                      <Button size="icon" variant="ghost" onClick={() => onStep(1)} title="下一条 (J)" className="h-7 w-7">
                        <ChevronDown className="w-4 h-4" />
                      </Button>
                      <span className="text-[11.5px] text-[var(--cv-ink-muted)] font-mono-num px-1">
                        {positionLabel}
                      </span>
                    </div>

                    <div className="h-4 w-px bg-[var(--cv-border)] shrink-0 hidden md:block" />

                    <Dialog.Title className="font-editorial text-[15.5px] sm:text-[16.5px] font-bold text-[var(--cv-ink)] truncate m-0">
                      {item.title}
                    </Dialog.Title>

                    {item.author && (
                      <div className="hidden lg:inline-flex items-center gap-1 shrink-0">
                        <span className="text-[12px] text-[var(--cv-ink-2)] font-medium">@{item.author}</span>
                        {isBenchmark ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold border border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300">
                            <Flame className="w-3 h-3" />
                            <span>对标域</span>
                          </span>
                        ) : (
                          <>
                            {onToggleFollowCreator && (
                              <button
                                type="button"
                                onClick={() => void onToggleFollowCreator(item)}
                                className={cn(
                                  'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border cursor-pointer transition-colors',
                                  matchedCreator
                                    ? 'bg-[var(--cv-accent)] border-[var(--cv-accent)] text-[var(--cv-accent-ink)]'
                                    : 'bg-[var(--cv-surface)] border-[var(--cv-border)] text-[var(--cv-ink-2)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)]'
                                )}
                              >
                                {matchedCreator ? <UserCheck className="w-3 h-3" /> : <UserPlus className="w-3 h-3" />}
                                <span>{matchedCreator ? '已重点关注' : '重点关注'}</span>
                              </button>
                            )}
                            {matchedCreator && onOpenCreatorZone && (
                              <button
                                type="button"
                                onClick={() => {
                                  handleCloseWithParticles();
                                  onOpenCreatorZone(matchedCreator.id);
                                }}
                                className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-[var(--cv-accent-soft)] text-[var(--cv-accent)] hover:underline cursor-pointer"
                              >
                                专区 ↗
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    )}

                    <span
                      title={`${pMeta.label}：${pMeta.desc}`}
                      className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold border border-[var(--cv-done)]/30 bg-[var(--cv-done-soft)] text-[var(--cv-done)] shrink-0"
                    >
                      <ShieldCheck className="w-3 h-3" />
                      {pMeta.code}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    {/* Compact Status Switcher */}
                    <div className="hidden xl:inline-flex items-center p-0.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-inset)]">
                      {(['inbox', 'todo', 'done', 'trash'] as const).map((st) => {
                        const active = item.status === st;
                        return (
                          <button
                            key={st}
                            type="button"
                            onClick={() => {
                              onPatch(item.id, { status: st });
                              toast.success(`已切换为「${STATUS_LABELS[st]}」`);
                            }}
                            className={cn(
                              'h-6.5 px-2 rounded-[6px] text-[11.5px] font-medium cursor-pointer transition-all',
                              active
                                ? 'bg-[var(--cv-ink)] text-[var(--cv-surface)] font-semibold'
                                : 'text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)]'
                            )}
                          >
                            {st === 'trash' ? '回收' : STATUS_LABELS[st]}
                          </button>
                        );
                      })}
                    </div>

                    {isBenchmark && (
                      <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border border-amber-500/40 bg-amber-500/12 text-amber-700 dark:text-amber-300 shrink-0">
                        <Flame className="w-3 h-3" />
                        复利工作站
                      </span>
                    )}

                    {/* 1-Click Copy Reusable AI Core Idea & Key Points directly for Agent */}
                    <Button
                      size="sm"
                      variant="subtle"
                      data-copy-core-idea="true"
                      onClick={() => void handleCopyCoreIdea()}
                      title="一键复制该视频的 AI 核心思想、重点框架与避坑清单，直接粘贴发给你的 AI Agent 复用执行"
                      className="border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300 hover:border-sky-500"
                    >
                      {copiedCoreIdea ? <Check className="w-3.5 h-3.5" /> : <Sparkles className="w-3.5 h-3.5" />}
                      <span>{copiedCoreIdea ? '已复制思想' : '复制核心思想'}</span>
                    </Button>

                    {/* Crown-Jewel Personal Distillery Trigger (Transforms Dual-Pane -> Precision 2-Card Stack + Right Note Column) */}
                    {!item.is_demo && (
                      <Button
                        size="sm"
                        variant={distillMode ? 'primary' : 'subtle'}
                        data-distill-trigger="true"
                        onClick={toggleDistillMode}
                        title="点击进入沉淀模式：左侧视频与AI讲解叠放（点底层随时上浮），右侧展开你的独立沉淀笔记栏"
                        className={cn(
                          !distillMode &&
                            linkedDistilledNotes.length > 0 &&
                            'border-emerald-500/45 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 hover:border-emerald-500'
                        )}
                      >
                        <Gem className="w-3.5 h-3.5" />
                        <span>
                          {distillMode
                            ? '退出沉淀'
                            : linkedDistilledNotes.length > 0
                              ? `已沉淀 (${linkedDistilledNotes.length})`
                              : '沉淀笔记'}
                        </span>
                      </Button>
                    )}

                    <Button
                      size="sm"
                      variant={editMode ? 'primary' : 'subtle'}
                      onClick={() => (editMode ? requestExitEdit() : openEditMode(item, 'basic'))}
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>{editMode ? '取消编辑' : '编辑'}</span>
                    </Button>

                    {!isBenchmark && !item.is_demo && onMoveToBenchmark && (
                      <Button
                        size="sm"
                        variant="subtle"
                        onClick={() => void onMoveToBenchmark(item)}
                        title="划入「复利视频工作站」进行爆款拆解（自动从普通库隐身）"
                      >
                        <Flame className="w-3.5 h-3.5 text-amber-500" />
                        <span className="hidden xl:inline">复利拆解</span>
                      </Button>
                    )}

                    {onToggleSnoozeVideo && !item.is_demo && !isBenchmark && (
                      <Button
                        size="sm"
                        variant="subtle"
                        onClick={() => onToggleSnoozeVideo(item)}
                        title={isSnoozed ? '恢复显示这条视频' : '看过了，今天先收起（不删视频，默认重启复原）'}
                      >
                        {isSnoozed ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        <span className="hidden xl:inline">{isSnoozed ? '恢复' : '先略过'}</span>
                      </Button>
                    )}

                    <Button
                      size="sm"
                      variant="subtle"
                      onClick={() => {
                        onPatch(item.id, { starred: !item.starred });
                        toast.success(item.starred ? '已取消标星' : '已加入标星精选');
                      }}
                      title="标星 (S)"
                    >
                      <Star className={cn('w-3.5 h-3.5', item.starred && 'fill-amber-500 text-amber-500')} />
                      <span className="hidden md:inline">{item.starred ? '已标星' : '标星'}</span>
                    </Button>

                    <Button
                      size="sm"
                      variant="subtle"
                      onClick={async () => {
                        await copyToClipboard(formatItemMarkdown(item));
                        toast.success('已复制完整 Markdown 笔记');
                      }}
                      title="复制完整 Markdown"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span className="hidden md:inline">MD</span>
                    </Button>

                    {url && (
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 h-8 px-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-[var(--cv-accent)] text-[12px] text-[var(--cv-ink-2)] hover:text-[var(--cv-accent)] font-medium transition-colors"
                      >
                        <span className="hidden sm:inline">原视频</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}

                    <Dialog.Close asChild>
                      <Button size="icon" variant="ghost" aria-label="关闭放映室">
                        <X className="w-4 h-4" />
                      </Button>
                    </Dialog.Close>
                  </div>
                </header>

                {/* Dual-Pane Cinema Study Body OR Precision 2-Card Stacked Distill Mode (keeps <video> mounted at all times!) */}
                <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
                  <div
                    data-distill-stack={distillMode ? stackFront : 'off'}
                    className={cn(
                      'min-h-0 overflow-hidden',
                      distillMode
                        ? 'relative flex-1 lg:flex-none lg:w-[49%] bg-[var(--cv-inset)]/82'
                        : 'flex-1 grid grid-cols-1 lg:grid-cols-[minmax(0,1.46fr)_minmax(0,1fr)]'
                    )}
                  >
                    {/* PANEL A: Video Stage + Optical Ruler + Live Spotlight + Synced Filmstrip */}
                    <motion.section
                      data-tour="cinema-stage"
                      data-snap="left-pane"
                      data-stack-card="video"
                      animate={
                        distillMode
                          ? stackFront === 'video'
                            ? { y: 54, scale: 1, opacity: 1 }
                            : { y: 0, scale: 0.966, opacity: 0.96 }
                          : { y: 0, scale: 1, opacity: 1 }
                      }
                      transition={
                        isBasicFx
                          ? { duration: 0.1 }
                          : { type: 'spring', stiffness: 370, damping: 30, mass: 0.84 }
                      }
                      style={
                        distillMode
                          ? {
                              zIndex: stackFront === 'video' ? 20 : 10,
                              height: 'calc(100% - 70px)',
                              transformOrigin: 'top center',
                            }
                          : undefined
                      }
                      className={cn(
                        'flex flex-col min-h-0 overflow-hidden',
                        distillMode
                          ? cn(
                              'absolute inset-x-3 top-3 rounded-[16px] border bg-[var(--cv-surface-elevated)]',
                              stackFront === 'video'
                                ? 'border-[var(--cv-border-strong)] shadow-[0_22px_50px_-14px_rgba(0,0,0,0.34)]'
                                : 'border-[var(--cv-border)] shadow-md hover:border-[var(--cv-accent)]/60'
                            )
                          : 'p-4 pb-3 gap-3 border-b lg:border-b-0 lg:border-r border-[var(--cv-border)] bg-[var(--cv-inset)]/65 overflow-y-auto lg:overflow-hidden cv-scroller'
                      )}
                    >
                      {/* Precision 52px Stack Handle Bar on Top of Video Panel (Visible in Distill Mode) */}
                      {distillMode && (
                        <div
                          role="button"
                          tabIndex={0}
                          data-stack-peek="video"
                          onClick={() => setStackFront('video')}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setStackFront('video');
                            }
                          }}
                          className={cn(
                            'h-[52px] px-3 border-b border-[var(--cv-border)] flex items-center justify-between gap-2 shrink-0 select-none transition-colors cursor-pointer',
                            stackFront === 'video'
                              ? 'bg-[var(--cv-topbar)]'
                              : 'bg-gradient-to-r from-[var(--cv-accent-soft)]/70 via-[var(--cv-surface-elevated)] to-[var(--cv-surface-elevated)] hover:from-[var(--cv-accent-soft)]'
                          )}
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            {ambientBackdropSrc && (
                              <img
                                src={ambientBackdropSrc}
                                alt=""
                                className="w-8 h-6 rounded-[5px] object-cover border border-[var(--cv-border)] shrink-0"
                              />
                            )}
                            <span className="inline-flex items-center gap-1 text-[12px] font-bold text-[var(--cv-ink)] shrink-0">
                              <Film className="w-3.5 h-3.5 text-[var(--cv-accent)]" />
                              <span>视频面板</span>
                            </span>
                            {localVideoSrc && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  togglePlay();
                                }}
                                title={isPlaying ? '暂停播放' : '继续播放'}
                                className="h-6 px-2 rounded-full bg-[var(--cv-accent)] text-[var(--cv-accent-ink)] text-[10.5px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                              >
                                {isPlaying ? <Pause className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5 fill-current" />}
                                <span className="font-mono-num">{formatClock(effectiveTimeSec)}</span>
                              </button>
                            )}
                            {stackFront !== 'video' && (
                              <div className="hidden sm:block flex-1 h-1.5 rounded-full bg-[var(--cv-inset)] overflow-hidden max-w-[110px]">
                                <div
                                  className="h-full rounded-full bg-[var(--cv-accent)]"
                                  style={{ width: `${progressPct}%` }}
                                />
                              </div>
                            )}
                          </div>
                          <span
                            className={cn(
                              'px-2 py-0.5 rounded-full text-[10.5px] font-semibold shrink-0',
                              stackFront === 'video'
                                ? 'bg-[var(--cv-inset)] text-[var(--cv-ink-muted)]'
                                : 'bg-[var(--cv-accent)] text-[var(--cv-accent-ink)] shadow-xs'
                            )}
                          >
                            {stackFront === 'video' ? '当前顶层' : '点击上浮 ⇅'}
                          </span>
                        </div>
                      )}

                      <div
                        className={cn(
                          distillMode
                            ? 'flex-1 min-h-0 flex flex-col gap-2.5 p-3 overflow-y-auto cv-scroller bg-[var(--cv-inset)]/45'
                            : 'contents'
                        )}
                      >
                    {/* TOP-LEFT HERO VIDEO / KEYFRAME SLIDESHOW STAGE (Large + Ambient Cinema Glow for 9:16 Portrait!) */}
                    <div
                      data-snap="video-stage"
                      className={cn(
                        'relative flex-1 rounded-[16px] overflow-hidden border border-[var(--cv-border-strong)] bg-[#080B13] flex items-center justify-center shadow-lg group',
                        distillMode ? 'min-h-[210px]' : 'min-h-[260px] lg:min-h-[340px]'
                      )}
                    >
                      {/* Ambient Cinema Glow Layer eliminates stark pitch-black sidebars on 9:16 vertical Douyin videos */}
                      {ambientBackdropSrc && (
                        <>
                          <img
                            src={ambientBackdropSrc}
                            alt=""
                            aria-hidden="true"
                            className="pointer-events-none select-none absolute inset-0 w-full h-full object-cover scale-125 blur-3xl opacity-35 saturate-150 transition-opacity duration-500"
                          />
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-0"
                            style={{
                              background:
                                'radial-gradient(ellipse 68% 82% at 50% 50%, rgb(8 11 19 / 0.25) 0%, rgb(6 9 16 / 0.78) 100%)',
                            }}
                          />
                        </>
                      )}

                      {/* Transient Action Feedback HUD (-5s / +5s / 1.5x / Muted) */}
                      <AnimatePresence>
                        {hudBadge && (
                          <motion.div
                            initial={{ opacity: 0, scale: 0.9, y: -4 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.94 }}
                            transition={{ duration: 0.14 }}
                            className="pointer-events-none absolute top-14 left-1/2 -translate-x-1/2 z-30 px-3 py-1 rounded-full bg-black/72 text-white text-[12px] font-semibold border border-white/15 backdrop-blur-md shadow-lg"
                          >
                            {hudBadge}
                          </motion.div>
                        )}
                      </AnimatePresence>

                      {localVideoSrc ? (
                        <>
                          <video
                            ref={videoRef}
                            src={localVideoSrc}
                            poster={coverUrl || (keyframes[0] ? safeMediaSrc(keyframes[0].src) : undefined)}
                            playsInline
                            preload="metadata"
                            onLoadedMetadata={(e) => {
                              const v = e.currentTarget;
                              if (Number.isFinite(v.duration) && v.duration > 0) setMediaDuration(v.duration);
                              v.playbackRate = playbackRate;
                              v.volume = volume;
                              v.muted = muted;
                              tryResumePlayback(v);
                            }}
                            onProgress={(e) => {
                              const v = e.currentTarget;
                              if (v.buffered.length > 0 && v.duration > 0) {
                                const end = v.buffered.end(v.buffered.length - 1);
                                setBufferedPct(Math.min(100, (end / v.duration) * 100));
                              }
                            }}
                            onTimeUpdate={(e) => {
                              const v = e.currentTarget;
                              setCurrentTime(v.currentTime);
                              if (item && !item.is_demo) {
                                const now = performance.now();
                                if (now - lastSavedPlaybackAtRef.current > 2000) {
                                  lastSavedPlaybackAtRef.current = now;
                                  savePlaybackSec(item.video_key || `id:${item.id}`, v.currentTime, v.duration);
                                }
                              }
                            }}
                            onPlay={() => setIsPlaying(true)}
                            onPause={(e) => {
                              setIsPlaying(false);
                              if (item && !item.is_demo) {
                                savePlaybackSec(item.video_key || `id:${item.id}`, e.currentTarget.currentTime, e.currentTarget.duration);
                              }
                            }}
                            onEnded={(e) => {
                              setIsPlaying(false);
                              if (item && !item.is_demo) {
                                savePlaybackSec(item.video_key || `id:${item.id}`, e.currentTarget.duration, e.currentTarget.duration);
                              }
                            }}
                            onClick={togglePlay}
                            className="relative z-10 w-full h-full object-contain cursor-pointer drop-shadow-[0_14px_34px_rgba(0,0,0,0.6)]"
                          />
                          {/* Top subtle local-cache badge + current chapter pill */}
                          <div className="absolute top-3 inset-x-3 z-20 flex items-center justify-between gap-2 pointer-events-none">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-black/58 text-white/90 border border-white/15 backdrop-blur-md">
                              <Film className="w-3 h-3 text-emerald-300" />
                              <span>本地视觉无损缓存 · 秒播秒跳</span>
                            </span>
                            {currentChapter && (
                              <span className="max-w-[52%] truncate px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[var(--cv-accent)]/90 text-white shadow-sm backdrop-blur-md">
                                {currentChapter.tc ? `${currentChapter.tc} · ` : ''}
                                {currentChapter.text}
                              </span>
                            )}
                          </div>
                          {!isPlaying && (
                            <button
                              type="button"
                              onClick={togglePlay}
                              aria-label="播放视频"
                              className="absolute inset-0 z-20 flex items-center justify-center bg-black/15 hover:bg-black/25 transition-colors cursor-pointer"
                            >
                              <span className="w-15 h-15 rounded-full bg-white/92 text-[#0B1020] flex items-center justify-center shadow-2xl transition-transform group-hover:scale-105">
                                <Play className="w-6 h-6 fill-current ml-0.5" />
                              </span>
                            </button>
                          )}
                        </>
                      ) : (
                        <>
                          {/* Keyframe Slideshow Stage for uncached legacy videos or image-notes/articles */}
                          {currentSlide || coverUrl ? (
                            <img
                              src={currentSlide ? safeMediaSrc(currentSlide.src) : coverUrl}
                              alt={item.title}
                              onClick={() => {
                                if (currentSlide) setLightboxFrame(currentSlide);
                              }}
                              className="relative z-10 w-full h-full object-contain cursor-zoom-in drop-shadow-[0_14px_34px_rgba(0,0,0,0.55)]"
                            />
                          ) : (
                            <div className="relative z-10 cv-plate-pattern w-full h-full flex flex-col items-center justify-center gap-2 text-[var(--cv-ink-muted)]">
                              <Film className="w-10 h-10 opacity-40" />
                              <span className="text-[13px]">暂无本地画面预览</span>
                            </div>
                          )}

                          {/* Top Bar inside Stage: Slideshow Label + 1-Click Cache Video Button */}
                          <div className="absolute top-3 inset-x-3 z-20 flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium bg-black/62 text-white/92 border border-white/15 backdrop-blur-md">
                              <ImageIcon className="w-3 h-3 text-sky-300" />
                              <span>
                                {isNoteOrArticle
                                  ? `高清图文轮播 · ${slideIdx + 1}/${Math.max(1, keyframes.length)}`
                                  : keyframes.length > 0
                                    ? `关键帧放映 · ${slideIdx + 1}/${keyframes.length}${currentSlide?.timestamp ? ` (${currentSlide.timestamp})` : ''}`
                                    : '封面预览模式'}
                              </span>
                            </span>

                            <div className="flex items-center gap-1.5">
                              {item.url && !isNoteOrArticle && (
                                <button
                                  type="button"
                                  disabled={cachingVideo}
                                  onClick={handleCacheVideoNow}
                                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-[11.5px] font-semibold bg-[var(--cv-accent)] hover:bg-[var(--cv-accent-hover)] text-[var(--cv-accent-ink)] shadow-lg cursor-pointer disabled:opacity-70"
                                >
                                  {cachingVideo ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : (
                                    <DownloadCloud className="w-3.5 h-3.5" />
                                  )}
                                  <span>{cachingVideo ? '拉取精压中...' : '一键缓存本片播放'}</span>
                                </button>
                              )}
                              {currentSlide && (
                                <button
                                  type="button"
                                  onClick={() => setLightboxFrame(currentSlide)}
                                  title="放大当前关键帧"
                                  className="w-8 h-8 rounded-full bg-black/58 hover:bg-black/80 text-white border border-white/15 flex items-center justify-center cursor-pointer backdrop-blur-md"
                                >
                                  <Maximize2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {/* Left / Right Slide Arrows */}
                          {keyframes.length > 1 && (
                            <>
                              <button
                                type="button"
                                onClick={() => setSlideIdx((i) => Math.max(0, i - 1))}
                                disabled={slideIdx <= 0}
                                aria-label="上一关键帧"
                                className="absolute left-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/55 hover:bg-black/80 text-white border border-white/15 flex items-center justify-center cursor-pointer disabled:opacity-25 backdrop-blur-md"
                              >
                                <ChevronLeft className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setSlideIdx((i) => Math.min(keyframes.length - 1, i + 1))}
                                disabled={slideIdx >= keyframes.length - 1}
                                aria-label="下一关键帧"
                                className="absolute right-3 top-1/2 -translate-y-1/2 z-20 w-9 h-9 rounded-full bg-black/55 hover:bg-black/80 text-white border border-white/15 flex items-center justify-center cursor-pointer disabled:opacity-25 backdrop-blur-md"
                              >
                                <ChevronRight className="w-4 h-4" />
                              </button>
                            </>
                          )}

                          {currentSlide?.caption && (
                            <div className="absolute bottom-3 inset-x-4 z-20 px-3 py-1.5 rounded-lg bg-black/62 text-white/92 text-[12px] backdrop-blur-md truncate pointer-events-none">
                              {currentSlide.caption}
                            </div>
                          )}
                        </>
                      )}
                    </div>

                    {/* PRECISION OPTICAL WAVEFORM PROGRESS RULER (3-Bar Rich Amber Keypoints + Tallest Crimson Active Zone) */}
                    <div className="space-y-2 shrink-0">
                      <div className="relative pt-1 pb-0.5 select-none">
                        {/* Hover Chapter Thumbnail & Title Preview */}
                        {hoverMarker && (
                          <div
                            className="pointer-events-none absolute bottom-[52px] -translate-x-1/2 z-30 flex items-center gap-2 p-1.5 pr-2.5 rounded-[10px] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] shadow-xl whitespace-nowrap max-w-[290px]"
                            style={{ left: `${Math.max(16, Math.min(84, hoverMarker.pct))}%` }}
                          >
                            {hoverMarker.thumb && (
                              <img
                                src={hoverMarker.thumb}
                                alt=""
                                className="w-12 h-8 rounded-[5px] object-cover shrink-0 border border-[var(--cv-border)]"
                              />
                            )}
                            <div className="min-w-0">
                              <div className="font-mono-num text-[10.5px] font-bold text-[var(--cv-ruler-amber-core)]">
                                {hoverMarker.tc}
                              </div>
                              <div className="text-[11.5px] text-[var(--cv-ink)] truncate font-medium">
                                {hoverMarker.label}
                              </div>
                            </div>
                          </div>
                        )}

                        {(() => {
                          const TICK_COUNT = 92;
                          const activeTickFloat = (progressPct / 100) * (TICK_COUNT - 1);
                          const activeIdx = Math.round(activeTickFloat);
                          const hoverIdx = hoverNorm !== null ? hoverNorm * (TICK_COUNT - 1) : null;

                          // Map each AI chapter keypoint to its 3-bar rich amber cluster [c-1, c, c+1]
                          const chapterCoreSet = new Set<number>();
                          const chapterWingSet = new Set<number>();
                          const frameTickSet = new Set<number>();
                          const chapterMarkers = timelineMarkers.filter((m) => m.kind === 'chapter');
                          for (const mk of timelineMarkers) {
                            const norm = totalDurationSec > 0 ? Math.max(0, Math.min(1, mk.timeSec / totalDurationSec)) : 0;
                            const idx = Math.round(norm * (TICK_COUNT - 1));
                            if (mk.kind === 'chapter') {
                              chapterCoreSet.add(idx);
                              if (idx - 1 >= 0) chapterWingSet.add(idx - 1);
                              if (idx + 1 < TICK_COUNT) chapterWingSet.add(idx + 1);
                            } else {
                              frameTickSet.add(idx);
                            }
                          }

                          return (
                            <div
                              ref={scrubberTrackRef}
                              data-snap="ruler"
                              role="slider"
                              aria-label="光学刻度播放进度与重点节点"
                              aria-valuemin={0}
                              aria-valuemax={Math.round(totalDurationSec)}
                              aria-valuenow={Math.round(effectiveTimeSec)}
                              aria-valuetext={`${formatClock(effectiveTimeSec)} / ${formatClock(totalDurationSec)}`}
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (e.key === 'ArrowRight') {
                                  e.preventDefault();
                                  seekToSeconds(effectiveTimeSec + 5, isPlaying);
                                } else if (e.key === 'ArrowLeft') {
                                  e.preventDefault();
                                  seekToSeconds(effectiveTimeSec - 5, isPlaying);
                                } else if (e.key === 'Home') {
                                  e.preventDefault();
                                  seekToSeconds(0, isPlaying);
                                } else if (e.key === 'End') {
                                  e.preventDefault();
                                  seekToSeconds(totalDurationSec, false);
                                }
                              }}
                              onPointerDown={(e) => {
                                e.currentTarget.setPointerCapture(e.pointerId);
                                handleScrubClientX(e.clientX);
                                handleTrackHover(e.clientX);
                              }}
                              onPointerMove={(e) => {
                                handleTrackHover(e.clientX);
                                if (e.buttons === 1) handleScrubClientX(e.clientX);
                              }}
                              onPointerLeave={() => {
                                setHoverMarker(null);
                                setHoverNorm(null);
                              }}
                              style={{
                                background: `radial-gradient(84px 36px at ${progressPct}% 75%, color-mix(in oklab, var(--cv-ruler-red) 15%, transparent), transparent 72%), var(--cv-surface)`,
                              }}
                              className="cv-chrome relative h-[44px] px-3 rounded-[13px] border border-[var(--cv-border)] shadow-[inset_0_1px_0_rgba(255,255,255,0.45),0_4px_14px_-10px_rgba(15,23,42,0.18)] flex items-end pb-[7px] cursor-pointer overflow-visible"
                            >
                              {/* Precision Tick Array */}
                              <div className="relative w-full h-[30px] flex items-end justify-between pointer-events-none">
                                {Array.from({ length: TICK_COUNT }, (_, tIdx) => {
                                  const norm = tIdx / (TICK_COUNT - 1);
                                  const distActive = Math.abs(tIdx - activeIdx);
                                  const isCoreChapter = chapterCoreSet.has(tIdx);
                                  const isWingChapter = !isCoreChapter && chapterWingSet.has(tIdx);
                                  const isFrameTick = !isCoreChapter && !isWingChapter && frameTickSet.has(tIdx);
                                  const isMajorGrad = tIdx % 8 === 0;
                                  const isWatched = tIdx < activeIdx;
                                  const isBuffered = localVideoSrc && norm * 100 <= bufferedPct;

                                  // Tactile optical hover wave (+4px smooth lens lift)
                                  const hoverDist = hoverIdx !== null ? Math.abs(tIdx - hoverIdx) : 99;
                                  const hoverLift = hoverDist < 3.2 ? Math.cos((hoverDist / 3.2) * (Math.PI / 2)) * 4.2 : 0;

                                  // Layer hierarchy: Crimson Active Peak (tallest) > 3-Bar Rich Amber Keypoints > Keyframe Cut > Base Ruler
                                  let heightPx = isMajorGrad ? 11 : 7.5;
                                  let widthPx = isMajorGrad ? 1.8 : 1.3;
                                  let bg = isWatched ? 'var(--cv-ink)' : 'var(--cv-ink-muted)';
                                  let opacity = isWatched ? 0.56 : isBuffered ? 0.34 : 0.2;
                                  let glow = 'none';

                                  if (isFrameTick) {
                                    heightPx = 13.5;
                                    widthPx = 2;
                                    bg = 'var(--cv-ruler-frame)';
                                    opacity = 0.68;
                                  }

                                  // 3-bar rich amber cluster for key moments (clearly taller & saturated!)
                                  if (isWingChapter) {
                                    heightPx = 18;
                                    widthPx = 2.6;
                                    bg = 'var(--cv-ruler-amber-wing)';
                                    opacity = 0.94;
                                    glow = '0 0 6px color-mix(in oklab, var(--cv-ruler-amber-wing) 42%, transparent)';
                                  }
                                  if (isCoreChapter) {
                                    heightPx = 23;
                                    widthPx = 3;
                                    bg = 'var(--cv-ruler-amber-core)';
                                    opacity = 1;
                                    glow = '0 0 9px color-mix(in oklab, var(--cv-ruler-amber-core) 52%, transparent)';
                                  }

                                  // Current active playhead zone: TALLEST vivid crimson peak!
                                  if (distActive === 2 && !isCoreChapter && !isWingChapter) {
                                    heightPx = Math.max(heightPx, 15.5);
                                    widthPx = 2.2;
                                    bg = 'var(--cv-ruler-red-soft)';
                                    opacity = 0.62;
                                  } else if (distActive === 1) {
                                    heightPx = Math.max(heightPx, 22);
                                    widthPx = 2.6;
                                    bg = isCoreChapter ? 'var(--cv-ruler-amber-core)' : 'var(--cv-ruler-red-soft)';
                                    opacity = 0.92;
                                    glow = isCoreChapter
                                      ? '0 0 9px color-mix(in oklab, var(--cv-ruler-amber-core) 55%, transparent)'
                                      : '0 0 7px color-mix(in oklab, var(--cv-ruler-red) 40%, transparent)';
                                  } else if (distActive === 0) {
                                    heightPx = 30;
                                    widthPx = 3.4;
                                    bg = 'var(--cv-ruler-red)';
                                    opacity = 1;
                                    glow = '0 0 12px color-mix(in oklab, var(--cv-ruler-red) 62%, transparent)';
                                  }

                                  const finalHeight = Math.min(31, Number((heightPx + (distActive === 0 ? 0 : hoverLift)).toFixed(1)));
                                  if (hoverDist < 1.2 && distActive > 1 && !isCoreChapter && !isWingChapter) {
                                    opacity = Math.min(0.9, opacity + 0.32);
                                  }

                                  return (
                                    <span
                                      key={tIdx}
                                      className="rounded-full transition-[height,opacity] duration-75 ease-out"
                                      style={{
                                        width: `${widthPx}px`,
                                        height: `${finalHeight}px`,
                                        backgroundColor: bg,
                                        opacity,
                                        boxShadow: glow,
                                      }}
                                    />
                                  );
                                })}
                              </div>

                              {/* Clickable Precision Hit Targets Directly Over Each 3-Bar Amber Keypoint Cluster */}
                              {chapterMarkers.map((mk, i) => {
                                const pct = totalDurationSec > 0 ? Math.max(0, Math.min(100, (mk.timeSec / totalDurationSec) * 100)) : 0;
                                return (
                                  <button
                                    key={`${mk.tc}-${i}`}
                                    type="button"
                                    aria-label={`跳至重点 ${mk.tc} ${mk.label}`}
                                    onMouseEnter={(e) => {
                                      e.stopPropagation();
                                      setHoverNorm(pct / 100);
                                      setHoverMarker({ pct, tc: mk.tc, label: mk.label, thumb: mk.thumb });
                                    }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      seekToSeconds(mk.timeSec, true);
                                    }}
                                    style={{ left: `calc(12px + (100% - 24px) * ${pct / 100})` }}
                                    className="absolute inset-y-0 -translate-x-1/2 w-5 bg-transparent cursor-pointer z-10 focus-visible:outline-2 focus-visible:outline-[var(--cv-ruler-amber-core)] rounded"
                                  />
                                );
                              })}
                            </div>
                          );
                        })()}
                      </div>

                      {/* Benchmark Narrative Pacing Color Ribbon (Only in Compound Video Studio Anatomy Mode!) */}
                      {isBenchmark && item.deconstruct?.pacing_segments && item.deconstruct.pacing_segments.length > 0 && (
                        <div className="flex items-center gap-1 pt-0.5">
                          {item.deconstruct.pacing_segments.map((seg, idx) => {
                            const palette: Record<string, string> = {
                              rose: 'bg-rose-500/15 border-rose-500/40 text-rose-700 dark:text-rose-300 hover:bg-rose-500/25',
                              amber: 'bg-amber-500/15 border-amber-500/40 text-amber-700 dark:text-amber-300 hover:bg-amber-500/25',
                              blue: 'bg-sky-500/15 border-sky-500/40 text-sky-700 dark:text-sky-300 hover:bg-sky-500/25',
                              violet: 'bg-violet-500/15 border-violet-500/40 text-violet-700 dark:text-violet-300 hover:bg-violet-500/25',
                              emerald: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/25',
                              cyan: 'bg-cyan-500/15 border-cyan-500/40 text-cyan-700 dark:text-cyan-300 hover:bg-cyan-500/25',
                            };
                            return (
                              <button
                                key={`${seg.phase}-${idx}`}
                                type="button"
                                onClick={() => seekToSeconds(parseTimecodeToSeconds(seg.start), true)}
                                title={`${seg.start}-${seg.end} ${seg.phase}：${seg.summary}（点击秒跳）`}
                                className={cn(
                                  'flex-1 min-w-0 px-2 py-1 rounded-[7px] border text-[10.5px] font-semibold truncate cursor-pointer transition-colors text-left',
                                  palette[seg.color] || palette.blue
                                )}
                              >
                                <span className="font-mono-num opacity-75 mr-1">{seg.start}</span>
                                <span>{seg.phase}</span>
                              </button>
                            );
                          })}
                        </div>
                      )}

                      {/* Playback Controls Row */}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                        <div className="flex items-center gap-1.5">
                          {localVideoSrc ? (
                            <Button size="sm" variant="primary" onClick={togglePlay} className="h-7.5 px-3">
                              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                              <span>{isPlaying ? '暂停' : '播放'}</span>
                            </Button>
                          ) : !isNoteOrArticle ? (
                            <Button
                              size="sm"
                              variant="subtle"
                              disabled={cachingVideo || !item.url}
                              onClick={handleCacheVideoNow}
                              className="h-7.5 px-2.5"
                            >
                              {cachingVideo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <DownloadCloud className="w-3.5 h-3.5" />}
                              <span>{cachingVideo ? '压制中...' : '缓存视频播放'}</span>
                            </Button>
                          ) : null}

                          {timelineMarkers.length > 0 && (
                            <>
                              <Button
                                size="sm"
                                variant="subtle"
                                onClick={() => stepMarker(-1)}
                                title="跳到上一个重点节点"
                                className="h-7.5 px-2"
                              >
                                <SkipBack className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">上一重点</span>
                              </Button>
                              <Button
                                size="sm"
                                variant="subtle"
                                onClick={() => stepMarker(1)}
                                title="跳到下一个重点节点"
                                className="h-7.5 px-2"
                              >
                                <SkipForward className="w-3.5 h-3.5" />
                                <span className="hidden sm:inline">下一重点</span>
                              </Button>
                            </>
                          )}

                          <span className="font-mono-num text-[11.5px] text-[var(--cv-ink-2)] pl-1">
                            {formatClock(effectiveTimeSec)} / {formatClock(totalDurationSec)}
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          {localVideoSrc && (
                            <>
                              <div className="group/vol inline-flex items-center gap-1 h-7.5 px-1.5 rounded-[7px] border border-[var(--cv-border)] bg-[var(--cv-surface)]">
                                <button
                                  type="button"
                                  onClick={toggleMute}
                                  title={muted ? '取消静音 (M)' : '静音 (M)'}
                                  className="w-5 h-5 flex items-center justify-center text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)] cursor-pointer"
                                >
                                  {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                                </button>
                                <input
                                  type="range"
                                  min={0}
                                  max={1}
                                  step={0.05}
                                  value={muted ? 0 : volume}
                                  aria-label="音量调节"
                                  onChange={(e) => applyVolume(Number(e.target.value))}
                                  className="w-12 sm:w-14 h-1 accent-[var(--cv-accent)] cursor-pointer"
                                />
                              </div>
                              <div className="inline-flex items-center p-0.5 rounded-[7px] border border-[var(--cv-border)] bg-[var(--cv-surface)]">
                                {RATES.map((r) => (
                                  <button
                                    key={r}
                                    type="button"
                                    onClick={() => applyRate(r)}
                                    className={cn(
                                      'px-1.5 py-0.5 rounded-[5px] font-mono-num text-[11px] cursor-pointer transition-colors',
                                      playbackRate === r
                                        ? 'bg-[var(--cv-accent)] text-[var(--cv-accent-ink)] font-bold'
                                        : 'text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)]'
                                    )}
                                  >
                                    {r}x
                                  </button>
                                ))}
                              </div>
                              <button
                                type="button"
                                onClick={() => videoRef.current?.requestFullscreen?.().catch(() => {})}
                                title="全屏观看 (F)"
                                className="h-7.5 w-7.5 rounded-[7px] border border-[var(--cv-border)] bg-[var(--cv-surface)] flex items-center justify-center text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)] cursor-pointer"
                              >
                                <Maximize2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* LIVE "CURRENTLY EXPLAINING" SPOTLIGHT BAR */}
                    {(currentChapter || currentLyric) && (
                      <div
                        data-snap="spotlight"
                        className="shrink-0 rounded-[12px] border px-3.5 py-2.5 bg-[var(--cv-surface)] space-y-1"
                        style={{ borderColor: 'color-mix(in oklab, var(--cv-accent) 36%, var(--cv-border))' }}
                      >
                        <div className="flex items-center gap-2 text-[11.5px]">
                          <span className="inline-flex items-center gap-1.5 font-bold text-[var(--cv-accent)] shrink-0">
                            <span className="w-2 h-2 rounded-full bg-[var(--cv-accent)]" />
                            <span>正在讲到这里</span>
                          </span>
                          {(currentChapter?.tc || currentLyric?.tc) && (
                            <span className="font-mono-num px-1.5 py-0.5 rounded bg-[var(--cv-inset)] border border-[var(--cv-border)] text-[10.5px] font-semibold text-[var(--cv-ink)]">
                              {currentChapter?.tc || currentLyric?.tc}
                            </span>
                          )}
                          {currentChapter && (
                            <span className="font-semibold text-[var(--cv-ink)] truncate">
                              {currentChapter.text}
                            </span>
                          )}
                        </div>
                        {currentLyric && (
                          <p className="m-0 text-[12px] text-[var(--cv-ink-2)] line-clamp-2 leading-relaxed">
                            “{currentLyric.text}”
                          </p>
                        )}
                      </div>
                    )}

                    {/* SYNCED HORIZONTAL KEYFRAME FILMSTRIP */}
                    {(keyframes.length > 0 || sheetUrl) && (
                      <div data-snap="filmstrip" className="shrink-0 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px] text-[var(--cv-ink-muted)]">
                          <span className="font-semibold">关键帧同步胶片带（点击秒跳画面）</span>
                          <div className="flex items-center gap-2">
                            {sheetUrl && keyframes.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setShowSheetMode((s) => !s)}
                                className="inline-flex items-center gap-1 text-[var(--cv-accent)] hover:underline cursor-pointer"
                              >
                                <Grid2x2 className="w-3 h-3" />
                                <span>{showSheetMode ? '切回胶片带' : '看完整宫格图'}</span>
                              </button>
                            )}
                            <span className="font-mono-num">{keyframes.length} 帧</span>
                          </div>
                        </div>

                        {showSheetMode && sheetUrl ? (
                          <button
                            type="button"
                            onClick={() => setLightboxFrame({ timestamp: '全片宫格', src: item.contact_sheet_path, caption: item.title })}
                            className="w-full h-[84px] rounded-[10px] overflow-hidden border border-[var(--cv-border)] bg-[var(--cv-surface)] cursor-zoom-in"
                          >
                            <img src={sheetUrl} alt="全片关键帧宫格图" className="w-full h-full object-cover" />
                          </button>
                        ) : (
                          <div className="flex items-center gap-2 overflow-x-auto pb-1 cv-scroller">
                            {keyframes.map((kf, idx) => {
                              const active = idx === activeFrameIdx;
                              const isCover = Boolean(kf.src && item.cover_url === kf.src);
                              const src = safeMediaSrc(kf.src);
                              return (
                                <div key={`${kf.timestamp}-${idx}`} className="group/kf relative shrink-0">
                                  <button
                                    ref={(el) => {
                                      frameRefs.current[idx] = el;
                                    }}
                                    type="button"
                                    onClick={() => {
                                      setSlideIdx(idx);
                                      if (localVideoSrc && kf.timestamp) {
                                        seekToSeconds(parseTimecodeToSeconds(kf.timestamp), true);
                                      }
                                    }}
                                    onDoubleClick={() => setLightboxFrame(kf)}
                                    title={kf.caption ? `${kf.timestamp} ${kf.caption}（双击放大）` : `${kf.timestamp}（双击放大）`}
                                    className={cn(
                                      'block w-[108px] rounded-[9px] overflow-hidden border bg-[var(--cv-surface)] text-left cursor-pointer transition-all',
                                      active
                                        ? 'border-[var(--cv-accent)] ring-2 ring-[var(--cv-accent)]/35'
                                        : 'border-[var(--cv-border)] hover:border-[var(--cv-border-strong)] opacity-85 hover:opacity-100'
                                    )}
                                  >
                                    <div className="relative aspect-video bg-[var(--cv-inset)]">
                                      {src && <img src={src} alt={kf.caption || ''} className="w-full h-full object-cover" />}
                                      <span className="font-mono-num absolute bottom-1 right-1 px-1.5 py-0.2 rounded bg-black/72 text-white text-[9.5px] font-semibold">
                                        {kf.timestamp || `#${idx + 1}`}
                                      </span>
                                    </div>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void handleSetCoverFrame(kf);
                                    }}
                                    title={isCover ? '当前卡片封面' : '设为卡片封面'}
                                    className={cn(
                                      'absolute top-1 left-1 px-1.5 py-0.5 rounded text-[9.5px] font-semibold backdrop-blur-md cursor-pointer transition-opacity',
                                      isCover
                                        ? 'bg-[var(--cv-accent)] text-[var(--cv-accent-ink)] opacity-100'
                                        : 'bg-black/68 text-white/92 opacity-0 group-hover/kf:opacity-100 focus-visible:opacity-100 hover:bg-[var(--cv-accent)]'
                                    )}
                                  >
                                    {isCover ? '封面' : '设封面'}
                                  </button>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}

                    {/* SINGLE-LINE CONDENSED META BAR */}
                    <div className="shrink-0 pt-2 border-t border-[var(--cv-border)] flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--cv-ink-muted)] tabular-nums">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="px-2 py-0.5 rounded-full text-[11px] font-semibold"
                          style={{ backgroundColor: 'var(--pigment)', color: 'var(--pigment-ink)' }}
                        >
                          {item.category}
                        </span>
                        <span className="px-2 py-0.5 rounded-full border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[var(--cv-ink-2)]">
                          {formatContentType(item.content_type)}
                        </span>
                        <span className="inline-flex items-center gap-0.5 px-1.5">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <button
                              key={n}
                              type="button"
                              onClick={() => onPatch(item.id, { rating: n === item.rating ? 0 : n })}
                              title={`设为 ${n} 星含金量`}
                              className="cursor-pointer"
                            >
                              <Star
                                className={cn(
                                  'w-3.5 h-3.5',
                                  n <= item.rating ? 'fill-amber-400 text-amber-400' : 'text-[var(--cv-border-strong)]'
                                )}
                              />
                            </button>
                          ))}
                        </span>
                        {item.tags.slice(0, 4).map((t) => (
                          <span key={t} className="text-[11px]">#{t}</span>
                        ))}
                      </div>
                      <div className="flex items-center gap-2">
                        {/* Compact Status Switcher on < xl screens where header segmented pill collapses */}
                        <select
                          aria-label="切换阅览状态"
                          value={item.status}
                          onChange={(e) => {
                            const nextSt = e.target.value as VideoItem['status'];
                            onPatch(item.id, { status: nextSt });
                            toast.success(`已切换为「${STATUS_LABELS[nextSt]}」`);
                          }}
                          className="xl:hidden h-6 px-1.5 rounded-[6px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[11px] text-[var(--cv-ink)] cursor-pointer"
                        >
                          {(['inbox', 'todo', 'done', 'trash'] as const).map((st) => (
                            <option key={st} value={st}>
                              {STATUS_LABELS[st]}
                            </option>
                          ))}
                        </select>
                        {item.digg_count > 0 && (
                          <span className="inline-flex items-center gap-0.5">
                            <Heart className="w-3 h-3" />
                            {formatCompactNum(item.digg_count)}
                          </span>
                        )}
                        <span>收藏 {item.collected_at}</span>
                        {item.published_at && <span>· 原发 {item.published_at}</span>}
                      </div>
                    </div>
                      </div>
                    </motion.section>

                    {/* PANEL B: Companion Study Deck (or Structured CardEditDeck) */}
                    <motion.aside
                      data-tour="cinema-notes"
                      data-snap="right-pane"
                      data-stack-card="companion"
                      animate={
                        distillMode
                          ? stackFront === 'companion'
                            ? { y: 54, scale: 1, opacity: 1 }
                            : { y: 0, scale: 0.966, opacity: 0.96 }
                          : { y: 0, scale: 1, opacity: 1 }
                      }
                      transition={
                        isBasicFx
                          ? { duration: 0.1 }
                          : { type: 'spring', stiffness: 370, damping: 30, mass: 0.84 }
                      }
                      style={
                        distillMode
                          ? {
                              zIndex: stackFront === 'companion' ? 20 : 10,
                              height: 'calc(100% - 70px)',
                              transformOrigin: 'top center',
                            }
                          : undefined
                      }
                      className={cn(
                        'flex flex-col min-h-0 bg-[var(--cv-surface-elevated)] overflow-hidden',
                        distillMode
                          ? cn(
                              'absolute inset-x-3 top-3 rounded-[16px] border',
                              stackFront === 'companion'
                                ? 'border-[var(--cv-border-strong)] shadow-[0_22px_50px_-14px_rgba(0,0,0,0.34)]'
                                : 'border-[var(--cv-border)] shadow-md hover:border-[var(--cv-accent)]/60'
                            )
                          : ''
                      )}
                    >
                      {/* Precision 52px Stack Handle Bar on Top of AI Companion Panel (Visible in Distill Mode) */}
                      {distillMode && (
                        <div
                          role="button"
                          tabIndex={0}
                          data-stack-peek="companion"
                          onClick={() => setStackFront('companion')}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              setStackFront('companion');
                            }
                          }}
                          className={cn(
                            'h-[52px] px-3 border-b border-[var(--cv-border)] flex items-center justify-between gap-2 shrink-0 select-none transition-colors cursor-pointer',
                            stackFront === 'companion'
                              ? 'bg-[var(--cv-topbar)]'
                              : 'bg-gradient-to-r from-amber-500/12 via-[var(--cv-surface-elevated)] to-[var(--cv-surface-elevated)] hover:from-amber-500/20'
                          )}
                        >
                          <div className="flex items-center gap-2 min-w-0 flex-1">
                            <span className="inline-flex items-center gap-1 text-[12px] font-bold text-[var(--cv-ink)] shrink-0">
                              <BookOpenText className="w-3.5 h-3.5 text-amber-500" />
                              <span>AI 讲解 · 口播逐字稿</span>
                            </span>
                            {(currentChapter?.text || currentLyric?.text) && (
                              <span className="text-[11px] text-[var(--cv-ink-2)] truncate">
                                {currentChapter?.tc || currentLyric?.tc ? `[${currentChapter?.tc || currentLyric?.tc}] ` : ''}
                                {currentChapter?.text || currentLyric?.text}
                              </span>
                            )}
                          </div>
                          <span
                            className={cn(
                              'px-2 py-0.5 rounded-full text-[10.5px] font-semibold shrink-0',
                              stackFront === 'companion'
                                ? 'bg-[var(--cv-inset)] text-[var(--cv-ink-muted)]'
                                : 'bg-amber-500 text-white shadow-xs'
                            )}
                          >
                            {stackFront === 'companion' ? '当前顶层' : '点击上浮 ⇅'}
                          </span>
                        </div>
                      )}

                      {editMode ? (
                        <CardEditDeck
                          initialForm={editInitialForm}
                          form={editForm}
                          section={editSection}
                          onSectionChange={setEditSection}
                          onChange={setEditForm}
                          rememberStyle={rememberStyle}
                          onRememberStyleChange={setRememberStyle}
                          currentTimeLabel={formatClock(effectiveTimeSec)}
                          saving={savingEdit}
                          onRequestSave={() => setConfirmSaveEditOpen(true)}
                          onRequestCancel={() => requestExitEdit()}
                          onResetForm={() => setEditForm(editInitialForm)}
                        />
                      ) : (
                        <>
                        {/* Sticky Top Memory Hook + 4 Clean Companion Tabs */}
                        <div className="p-4 pb-3 border-b border-[var(--cv-border)] space-y-3 shrink-0">
                          {item.tldr && (
                            <div
                              data-snap="hook-card"
                              className="group/hook relative px-3.5 py-2.5 rounded-[11px] border border-[var(--cv-border)]"
                              style={{
                                backgroundColor: 'color-mix(in oklab, var(--pigment) 7%, var(--cv-inset))',
                                borderLeft: '3.5px solid var(--pigment)',
                              }}
                            >
                              <div className="flex items-center justify-between gap-2 mb-0.5">
                                <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--cv-ink-muted)]">
                                  核心记忆钩子
                                </span>
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => void handleCopyCoreIdea()}
                                    title="一键复制整片 AI 核心思想与重点框架，直接发给 Agent 复用"
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] font-medium text-sky-700 dark:text-sky-300 bg-sky-500/10 hover:bg-sky-500/20 cursor-pointer transition-colors"
                                  >
                                    {copiedCoreIdea ? <Check className="w-2.5 h-2.5" /> : <Sparkles className="w-2.5 h-2.5" />}
                                    <span>{copiedCoreIdea ? '已复制' : '复制核心思想给 Agent'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => openEditMode(item, 'basic')}
                                    title="直接编辑基础标题与记忆钩子"
                                    className="opacity-0 group-hover/hook:opacity-100 focus-visible:opacity-100 inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10.5px] text-[var(--cv-accent)] hover:bg-[var(--cv-surface)] cursor-pointer transition-opacity"
                                  >
                                    <Pencil className="w-2.5 h-2.5" />
                                    <span>改这里</span>
                                  </button>
                                </div>
                              </div>
                              <p className="m-0 text-[13.5px] font-semibold leading-snug text-[var(--cv-ink)]">
                                {item.tldr}
                              </p>
                            </div>
                          )}

                          <div
                            data-snap="tabs"
                            role="tablist"
                            aria-label="伴读知识分栏"
                            onKeyDown={(e) => {
                              const order: Array<typeof activeTab> = isBenchmark
                                ? ['deconstruct', 'highlights', 'explainer', 'comments', 'transcript']
                                : ['highlights', 'explainer', 'comments', 'transcript'];
                              const idx = order.indexOf(activeTab);
                              if (e.key === 'ArrowRight') {
                                e.preventDefault();
                                const next = order[(idx + 1) % order.length];
                                setActiveTab(next);
                                tabRefs.current[next]?.focus();
                              } else if (e.key === 'ArrowLeft') {
                                e.preventDefault();
                                const next = order[(idx - 1 + order.length) % order.length];
                                setActiveTab(next);
                                tabRefs.current[next]?.focus();
                              } else if (e.key === 'Home') {
                                e.preventDefault();
                                setActiveTab(order[0]);
                                tabRefs.current[order[0]]?.focus();
                              } else if (e.key === 'End') {
                                e.preventDefault();
                                setActiveTab(order[order.length - 1]);
                                tabRefs.current[order[order.length - 1]]?.focus();
                              }
                            }}
                            className={cn(
                              'grid p-0.5 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-inset)]',
                              isBenchmark ? 'grid-cols-5' : 'grid-cols-4'
                            )}
                          >
                            {[
                              ...(isBenchmark ? [{ id: 'deconstruct', label: '✦ 拆解', count: 0 }] : []),
                              { id: 'highlights', label: '重点讲解', count: parsedChapters.length },
                              { id: 'explainer', label: '通俗解读', count: 0 },
                              { id: 'comments', label: '评论热评', count: commentsCount },
                              { id: 'transcript', label: '同步逐字稿', count: 0 },
                            ].map((tb) => {
                              const active = activeTab === tb.id;
                              return (
                                <button
                                  key={tb.id}
                                  id={`cv-studio-tab-${tb.id}`}
                                  ref={(el) => {
                                    tabRefs.current[tb.id] = el;
                                  }}
                                  type="button"
                                  role="tab"
                                  aria-selected={active}
                                  tabIndex={active ? 0 : -1}
                                  onClick={() => setActiveTab(tb.id as typeof activeTab)}
                                  className={cn(
                                    'cv-studio-tab relative z-10 h-8.5 px-1.5 rounded-[8px] text-[12px] font-medium cursor-pointer transition-colors truncate border border-transparent',
                                    active
                                      ? 'text-[var(--cv-ink)] font-semibold'
                                      : 'text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)]'
                                  )}
                                >
                                  {active && (
                                    <motion.span
                                      layoutId="cv-studio-tab-pill"
                                      transition={{ type: 'spring', stiffness: 430, damping: 25, mass: 0.74 }}
                                      className="absolute inset-0 -z-10 rounded-[8px] bg-[var(--cv-surface-elevated)] border border-[var(--cv-border)] shadow-xs"
                                    />
                                  )}
                                  {tb.label}
                                  {tb.count > 0 && (
                                    <span className="ml-1 font-mono-num text-[10.5px] opacity-70">{tb.count}</span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {/* Independent Scrollable Reading Deck */}
                        <div
                          role="tabpanel"
                          aria-labelledby={`cv-studio-tab-${activeTab}`}
                          className="cv-scroller flex-1 min-h-0 overflow-y-auto p-4 space-y-4"
                        >
                          {activeTab === 'deconstruct' && isBenchmark && (
                            <div className="space-y-4">
                              {/* Quick Remix Action Strip */}
                              <div className="flex items-center justify-between gap-2 flex-wrap p-2.5 rounded-[11px] border border-amber-500/30 bg-amber-500/8">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <Button size="sm" variant="primary" onClick={() => void handleCopyRemixPackHere()} className="h-7.5 px-2.5 text-[11.5px]">
                                    <Copy className="w-3.5 h-3.5" />
                                    <span>一键复制复刻素材包</span>
                                  </Button>
                                  <Button size="sm" variant="subtle" onClick={() => void handleRevealLocalAssetHere()} className="h-7.5 px-2.5 text-[11.5px]" title="在资源管理器中直接打开视频/关键帧所在文件夹">
                                    <FolderOpen className="w-3.5 h-3.5" />
                                    <span>打开素材位置</span>
                                  </Button>
                                  <Button size="sm" variant="subtle" disabled={deconstructing} onClick={() => void handleRunDeconstructHere()} className="h-7.5 px-2.5 text-[11.5px]">
                                    {deconstructing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5 text-amber-500" />}
                                    <span>{item.deconstruct ? '重新拆解' : '立即一键拆解'}</span>
                                  </Button>
                                </div>
                                {onMoveToVault && (
                                  <button
                                    type="button"
                                    onClick={() => void onMoveToVault(item)}
                                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] text-[var(--cv-ink-muted)] hover:text-[var(--cv-ink)] hover:bg-[var(--cv-surface)] cursor-pointer"
                                  >
                                    <RotateCcw className="w-3 h-3" />
                                    <span>移回普通库</span>
                                  </button>
                                )}
                              </div>

                              {item.deconstruct ? (
                                <>
                                  {/* Golden 3s Hook Anatomy */}
                                  <section className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-2">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--cv-ink-muted)] inline-flex items-center gap-1">
                                        <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                                        黄金 3 秒钩子公式
                                      </span>
                                      {item.deconstruct.hook_type && (
                                        <span
                                          className="px-2 py-0.5 rounded-full text-[11px] font-bold"
                                          style={{
                                            color: HOOK_TYPE_META[item.deconstruct.hook_type]?.color || 'var(--cv-accent)',
                                            backgroundColor: HOOK_TYPE_META[item.deconstruct.hook_type]?.bg || 'var(--cv-accent-soft)',
                                          }}
                                        >
                                          {item.deconstruct.hook_type}
                                        </span>
                                      )}
                                    </div>
                                    {item.deconstruct.hook_line && (
                                      <div className="text-[13.5px] font-bold text-[var(--cv-ink)] leading-snug">
                                        “{item.deconstruct.hook_line}”
                                      </div>
                                    )}
                                    {item.deconstruct.hook_why && (
                                      <p className="m-0 text-[12px] text-[var(--cv-ink-2)] leading-relaxed">
                                        {item.deconstruct.hook_why}
                                      </p>
                                    )}
                                  </section>

                                  {/* Viral Drivers */}
                                  {item.deconstruct.viral_drivers?.length > 0 && (
                                    <section className="space-y-1.5">
                                      <div className="text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
                                        爆款底层驱动力
                                      </div>
                                      <div className="flex flex-wrap gap-1.5">
                                        {item.deconstruct.viral_drivers.map((drv, idx) => (
                                          <span
                                            key={idx}
                                            className="px-2.5 py-1 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px] text-[var(--cv-ink)]"
                                          >
                                            • {drv}
                                          </span>
                                        ))}
                                      </div>
                                    </section>
                                  )}

                                  {/* Clickable Narrative Pacing Breakdown */}
                                  {item.deconstruct.pacing_segments?.length > 0 && (
                                    <section className="space-y-2">
                                      <div className="text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
                                        叙事节奏逐段拆解（点击秒跳原片）
                                      </div>
                                      <div className="space-y-1.5">
                                        {item.deconstruct.pacing_segments.map((seg, idx) => (
                                          <button
                                            key={idx}
                                            type="button"
                                            onClick={() => seekToSeconds(parseTimecodeToSeconds(seg.start), true)}
                                            className="w-full text-left p-2.5 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/70 hover:border-[var(--cv-accent)] transition-colors cursor-pointer space-y-1"
                                          >
                                            <div className="flex items-center justify-between gap-2 text-[11.5px]">
                                              <span className="font-bold text-[var(--cv-ink)]">{seg.phase}</span>
                                              <span className="font-mono-num text-[11px] text-[var(--cv-accent)] font-semibold">
                                                {seg.start} – {seg.end}
                                              </span>
                                            </div>
                                            <p className="m-0 text-[12.5px] text-[var(--cv-ink-2)] leading-relaxed">{seg.summary}</p>
                                          </button>
                                        ))}
                                      </div>
                                    </section>
                                  )}

                                  {/* Comment Topic Mine */}
                                  {item.deconstruct.comment_topics?.length > 0 && (
                                    <section className="space-y-1.5">
                                      <div className="text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
                                        评论区衍生选题矿山
                                      </div>
                                      <div className="space-y-1.5">
                                        {item.deconstruct.comment_topics.map((tp, idx) => (
                                          <div
                                            key={idx}
                                            className="p-2.5 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-surface)] flex items-center justify-between gap-2 text-[12px]"
                                          >
                                            <span className="text-[var(--cv-ink)]">{tp}</span>
                                            <button
                                              type="button"
                                              onClick={async () => {
                                                await copyToClipboard(tp);
                                                toast.success('已复制选题灵感');
                                              }}
                                              className="text-[11px] text-[var(--cv-accent)] hover:underline shrink-0 cursor-pointer"
                                            >
                                              复制
                                            </button>
                                          </div>
                                        ))}
                                      </div>
                                    </section>
                                  )}

                                  {/* Remix Skeleton & Storyboard */}
                                  {item.deconstruct.remix_skeleton && (
                                    <section className="space-y-1.5">
                                      <div className="flex items-center justify-between">
                                        <span className="text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
                                          可直接换血的二创口播骨架
                                        </span>
                                        <button
                                          type="button"
                                          onClick={async () => {
                                            await copyToClipboard(item.deconstruct?.remix_skeleton || '');
                                            toast.success('已复制二创口播骨架');
                                          }}
                                          className="text-[11px] text-[var(--cv-accent)] hover:underline cursor-pointer"
                                        >
                                          复制骨架
                                        </button>
                                      </div>
                                      <pre className="m-0 p-3 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[12px] whitespace-pre-wrap leading-relaxed text-[var(--cv-ink)] font-sans">
                                        {item.deconstruct.remix_skeleton}
                                      </pre>
                                    </section>
                                  )}
                                </>
                              ) : (
                                <div className="p-8 rounded-[14px] border border-dashed border-[var(--cv-border)] text-center space-y-3">
                                  <div className="text-[13.5px] font-bold text-[var(--cv-ink)]">尚未生成爆款结构拆解</div>
                                  <p className="text-[12px] text-[var(--cv-ink-muted)] m-0">
                                    点击上方「立即一键拆解」，系统会自动提炼黄金 3 秒钩子、叙事节奏色带、评论区衍生选题与可直接复刻的二创骨架。
                                  </p>
                                </div>
                              )}
                            </div>
                          )}

                          {activeTab === 'highlights' && (
                            <>
                              {/* Synced Timeline Key Points */}
                              {parsedChapters.length > 0 ? (
                                <section className="space-y-2">
                                  <div className="flex items-center justify-between text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
                                    <span>时间轴重点讲解（播到哪段亮哪段 · 点击跳播）</span>
                                    <button
                                      type="button"
                                      onClick={() => openEditMode(item, 'points')}
                                      className="inline-flex items-center gap-1 text-[10.5px] font-medium normal-case text-[var(--cv-accent)] hover:underline cursor-pointer"
                                    >
                                      <Pencil className="w-2.5 h-2.5" />
                                      <span>编辑重点</span>
                                    </button>
                                  </div>
                                  <div className="space-y-2">
                                    {parsedChapters.map((ch) => {
                                      const active = ch.idx === activeChapterIdx;
                                      return (
                                        <button
                                          key={ch.idx}
                                          data-snap="note-card"
                                          ref={(el) => {
                                            chapterRefs.current[ch.idx] = el;
                                          }}
                                          type="button"
                                          onClick={() => {
                                            if (ch.timeSec !== null) seekToSeconds(ch.timeSec, true);
                                          }}
                                          className={cn(
                                            'w-full text-left rounded-[11px] border p-3 transition-all',
                                            ch.timeSec !== null ? 'cursor-pointer' : 'cursor-default',
                                            active
                                              ? 'border-[var(--cv-accent)] shadow-xs'
                                              : 'border-[var(--cv-border)] bg-[var(--cv-inset)]/65 hover:border-[var(--cv-border-strong)]'
                                          )}
                                          style={
                                            active
                                              ? {
                                                  backgroundColor: 'color-mix(in oklab, var(--cv-accent) 9%, var(--cv-surface))',
                                                  boxShadow: 'inset 3px 0 0 var(--cv-accent)',
                                                }
                                              : undefined
                                          }
                                        >
                                          <div className="flex items-start justify-between gap-2">
                                            <div className="flex items-start gap-2 min-w-0">
                                              {ch.tc && (
                                                <span className="font-mono-num shrink-0 mt-0.5 px-1.5 py-0.5 rounded-[6px] text-[11px] font-bold bg-[var(--cv-surface)] border border-[var(--cv-border)] text-[var(--cv-accent)]">
                                                  {ch.tc}
                                                </span>
                                              )}
                                              <p className="m-0 text-[13px] leading-relaxed text-[var(--cv-ink)]">
                                                {ch.text}
                                              </p>
                                            </div>
                                            {active && (
                                              <span className="shrink-0 text-[10.5px] font-bold text-[var(--cv-accent)] whitespace-nowrap mt-0.5">
                                                ● 正在讲
                                              </span>
                                            )}
                                          </div>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </section>
                              ) : (
                                <div className="p-4 rounded-[12px] border border-dashed border-[var(--cv-border)] text-[12.5px] text-[var(--cv-ink-muted)] text-center">
                                  暂未拆分重点讲解，可切换到「通俗解读」或「同步逐字稿」查看完整信息。
                                </div>
                              )}

                              {/* Collapsible Pitfalls (Never hijacks the first screen!) */}
                              {item.pitfalls && (
                                <details className="group/pit rounded-[12px] border border-amber-500/35 bg-[var(--cv-todo-soft)]/55 overflow-hidden">
                                  <summary className="px-3.5 py-2.5 text-[12.5px] font-semibold text-[var(--cv-todo)] cursor-pointer flex items-center justify-between gap-2 select-none list-none">
                                    <span className="inline-flex items-center gap-1.5 min-w-0 truncate">
                                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                      <span className="truncate">前提限制与避坑提醒：{item.pitfalls}</span>
                                    </span>
                                    <span className="text-[11px] shrink-0 opacity-85 group-open/pit:hidden">展开 ▾</span>
                                    <span className="text-[11px] shrink-0 opacity-85 hidden group-open/pit:inline">收起 ▴</span>
                                  </summary>
                                  <div className="px-3.5 pb-3 pt-2 text-[12.5px] text-[var(--cv-ink)] leading-relaxed border-t border-amber-500/20 whitespace-pre-wrap">
                                    {item.pitfalls}
                                  </div>
                                </details>
                              )}

                              {/* Interactive Checklist Steps */}
                              {item.steps.length > 0 && (
                                <section className="space-y-2">
                                  <div className="flex items-center justify-between text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
                                    <span>实操清单（边看边打勾）</span>
                                    <span className="font-mono-num text-[var(--cv-done)]">
                                      {doneSteps} / {item.steps.length}
                                    </span>
                                  </div>
                                  <div className="h-1.5 rounded-full bg-[var(--cv-inset)] overflow-hidden">
                                    <div
                                      className="h-full rounded-full bg-[var(--cv-done)] transition-all duration-300"
                                      style={{ width: `${stepPct}%` }}
                                    />
                                  </div>
                                  <div className="space-y-1.5">
                                    {item.steps.map((st, idx) => {
                                      const checked = item.checklist_done.includes(idx);
                                      return (
                                        <button
                                          key={idx}
                                          type="button"
                                          onClick={() => handleToggleStep(idx)}
                                          className={cn(
                                            'w-full text-left flex items-start gap-2.5 p-2.5 rounded-[10px] border text-[12.5px] cursor-pointer transition-colors',
                                            checked
                                              ? 'border-[var(--cv-done)]/35 bg-[var(--cv-done-soft)]/40 text-[var(--cv-ink-muted)] line-through'
                                              : 'border-[var(--cv-border)] bg-[var(--cv-inset)]/60 text-[var(--cv-ink)] hover:border-[var(--cv-done)]'
                                          )}
                                        >
                                          <span
                                            className={cn(
                                              'w-4 h-4 mt-0.5 rounded-[5px] border flex items-center justify-center shrink-0',
                                              checked
                                                ? 'bg-[var(--cv-done)] border-[var(--cv-done)] text-white'
                                                : 'border-[var(--cv-border-strong)] bg-[var(--cv-surface)]'
                                            )}
                                          >
                                            {checked && <Check className="w-3 h-3" />}
                                          </span>
                                          <span className="leading-relaxed">{idx + 1}. {st}</span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </section>
                              )}

                              {/* Mentioned Tools / Resources (1-Click Copy) */}
                              {item.resources.length > 0 && (
                                <section className="space-y-2">
                                  <div className="text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
                                    提及工具 / 开源仓库 / 链接（点击复制）
                                  </div>
                                  <div className="flex flex-wrap gap-1.5">
                                    {item.resources.map((res, idx) => (
                                      <button
                                        key={`${res}-${idx}`}
                                        type="button"
                                        onClick={async () => {
                                          await copyToClipboard(res);
                                          toast.success(`已复制：${res}`);
                                        }}
                                        className="inline-flex items-center gap-1.5 max-w-full px-2.5 py-1 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-inset)] hover:border-[var(--cv-accent)] hover:text-[var(--cv-accent)] text-[12px] text-[var(--cv-ink)] cursor-pointer transition-colors"
                                      >
                                        <Link className="w-3 h-3 shrink-0 opacity-65" />
                                        <span className="truncate">{res}</span>
                                      </button>
                                    ))}
                                  </div>
                                </section>
                              )}
                            </>
                          )}

                          {activeTab === 'explainer' && (
                            <>
                              {item.plain_explainer ? (
                                <section className="rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/70 p-4 space-y-2">
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[var(--cv-accent)]">
                                      <BookOpenText className="w-4 h-4" />
                                      <span>Agent 通俗解读与背景补充</span>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => openEditMode(item, 'notes')}
                                      className="inline-flex items-center gap-1 text-[11px] text-[var(--cv-accent)] hover:underline cursor-pointer"
                                    >
                                      <Pencil className="w-2.5 h-2.5" />
                                      <span>编辑解读</span>
                                    </button>
                                  </div>
                                  <p className="m-0 text-[13.5px] leading-[1.75] text-[var(--cv-ink)] whitespace-pre-wrap">
                                    {item.plain_explainer}
                                  </p>
                                </section>
                              ) : (
                                <div className="p-5 rounded-[12px] border border-dashed border-[var(--cv-border)] text-center text-[12.5px] text-[var(--cv-ink-muted)]">
                                  该条目暂无通俗解读，可点右上角「编辑」补充，或在 Agent 对话框里让它结合你的背景帮你拆解。
                                </div>
                              )}

                              {item.extra_notes && (
                                <section className="rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-surface)] p-3.5 space-y-1">
                                  <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--cv-ink-muted)]">
                                    补充备注
                                  </div>
                                  <p className="m-0 text-[12.5px] leading-relaxed text-[var(--cv-ink-2)] whitespace-pre-wrap">
                                    {item.extra_notes}
                                  </p>
                                </section>
                              )}

                              <section className="rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/55 p-3.5 text-[12px] text-[var(--cv-ink-2)] space-y-1">
                                <div className="font-semibold text-[var(--cv-ink)]">
                                  穿透证据：{pMeta.code} {pMeta.label}（价值分 {item.value_score || 0}）
                                </div>
                                <div>{item.penetration_note || pMeta.desc}</div>
                              </section>

                              {item.related && item.related.length > 0 && (
                                <section className="space-y-2">
                                  <div className="text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
                                    库内关联视频（一点直跳）
                                  </div>
                                  <div className="space-y-1.5">
                                    {item.related.map((rel) => (
                                      <button
                                        key={rel.id}
                                        type="button"
                                        onClick={() => onJumpRelated(rel.id)}
                                        className="w-full text-left p-3 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/60 hover:border-[var(--cv-accent)] flex items-center justify-between gap-2 cursor-pointer transition-colors"
                                      >
                                        <div className="min-w-0">
                                          <div className="text-[13px] font-semibold text-[var(--cv-ink)] truncate">
                                            {rel.title}
                                          </div>
                                          <div className="text-[11.5px] text-[var(--cv-ink-muted)]">
                                            @{rel.author || '未知'} · {PLATFORM_META[rel.platform]?.short || '抖音'}
                                            {rel.rating > 0 ? ` · ★${rel.rating}.0` : ''}
                                          </div>
                                        </div>
                                        <span className="text-[11.5px] font-semibold text-[var(--cv-accent)] shrink-0">查看 →</span>
                                      </button>
                                    ))}
                                  </div>
                                </section>
                              )}
                            </>
                          )}

                          {activeTab === 'comments' && (
                            <>
                              {item.comment_highlights && (
                                <section
                                  className="rounded-[12px] border p-3.5 space-y-1.5"
                                  style={{
                                    borderColor: 'color-mix(in oklab, var(--cv-accent) 32%, var(--cv-border))',
                                    backgroundColor: 'color-mix(in oklab, var(--cv-accent) 7%, var(--cv-inset))',
                                  }}
                                >
                                  <div className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[var(--cv-accent)]">
                                    <MessageSquare className="w-3.5 h-3.5" />
                                    <span>AI 提炼 · 评论区精华与避坑补充</span>
                                  </div>
                                  <p className="m-0 text-[13px] leading-relaxed text-[var(--cv-ink)] whitespace-pre-wrap">
                                    {item.comment_highlights}
                                  </p>
                                </section>
                              )}

                              {item.comments && item.comments.length > 0 ? (
                                <section className="space-y-2">
                                  <div className="text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)]">
                                    抓取到的原始高赞热评（{item.comments.length} 条）
                                  </div>
                                  <div className="space-y-2">
                                    {item.comments.map((cm, idx) => (
                                      <div
                                        key={idx}
                                        className="p-3 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-inset)]/65 space-y-1.5 text-[12.5px]"
                                      >
                                        <div className="flex items-center justify-between gap-2">
                                          <span className="font-semibold text-[var(--cv-ink)] flex items-center gap-1.5 truncate">
                                            <span className="truncate">{cm.user || '网友'}</span>
                                            {cm.is_pinned && (
                                              <span className="px-1.5 py-0.2 rounded bg-[var(--cv-accent-soft)] text-[var(--cv-accent)] text-[10.5px]">
                                                置顶
                                              </span>
                                            )}
                                            {cm.is_author && (
                                              <span className="px-1.5 py-0.2 rounded bg-[var(--cv-done-soft)] text-[var(--cv-done)] text-[10.5px]">
                                                作者
                                              </span>
                                            )}
                                          </span>
                                          {cm.digg_count > 0 && (
                                            <span className="font-mono-num text-[11px] text-[var(--cv-ink-muted)] shrink-0">
                                              ♥ {formatCompactNum(cm.digg_count)}
                                            </span>
                                          )}
                                        </div>
                                        <p className="m-0 text-[var(--cv-ink-2)] leading-relaxed">{cm.text}</p>
                                        {cm.author_reply && (
                                          <div className="pl-2.5 border-l-2 border-[var(--cv-done)] text-[12px] text-[var(--cv-ink-2)]">
                                            <span className="font-semibold text-[var(--cv-done)]">作者回复：</span>
                                            {cm.author_reply}
                                          </div>
                                        )}
                                      </div>
                                    ))}
                                  </div>
                                </section>
                              ) : !item.comment_highlights ? (
                                <div className="p-6 rounded-[12px] border border-dashed border-[var(--cv-border)] text-center text-[12.5px] text-[var(--cv-ink-muted)]">
                                  该旧条目穿透时未启用评论区抓取；后续新穿透的视频与重点关注博主作品会自动抓回高赞热评与作者置顶回复。
                                </div>
                              ) : null}
                            </>
                          )}

                          {activeTab === 'transcript' && (
                            <>
                              {transcriptLines.length > 0 ? (
                                <div className="space-y-2.5">
                                  <div className="flex items-center gap-2">
                                    <div className="relative flex-1">
                                      <Search className="w-3.5 h-3.5 text-[var(--cv-ink-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                                      <input
                                        type="search"
                                        value={transcriptQuery}
                                        onChange={(e) => setTranscriptQuery(e.target.value)}
                                        placeholder="在逐字稿内秒搜关键词..."
                                        className="w-full h-8 pl-8 pr-3 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[12px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
                                      />
                                    </div>
                                    <Button
                                      size="sm"
                                      variant="subtle"
                                      onClick={() => openEditMode(item, 'transcript')}
                                      title="直接编辑修正逐字稿错字"
                                    >
                                      <Pencil className="w-3.5 h-3.5" />
                                      <span>修正错字</span>
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="subtle"
                                      onClick={async () => {
                                        await copyToClipboard(item.transcript);
                                        toast.success('已复制完整逐字稿');
                                      }}
                                    >
                                      <FileText className="w-3.5 h-3.5" />
                                      <span>复制全文</span>
                                    </Button>
                                  </div>

                                  <div className="space-y-1">
                                    {filteredTranscript.map((line) => {
                                      const active = line.idx === activeTranscriptIdx;
                                      return (
                                        <button
                                          key={line.idx}
                                          ref={(el) => {
                                            lyricRefs.current[line.idx] = el;
                                          }}
                                          type="button"
                                          onClick={() => {
                                            if (line.timeSec !== null) seekToSeconds(line.timeSec, true);
                                          }}
                                          className={cn(
                                            'w-full text-left px-3 py-2 rounded-[8px] text-[12.5px] leading-relaxed transition-all flex items-start gap-2.5',
                                            line.timeSec !== null ? 'cursor-pointer' : 'cursor-default',
                                            active
                                              ? 'text-[var(--cv-ink)] font-semibold'
                                              : 'text-[var(--cv-ink-2)] hover:bg-[var(--cv-inset)]'
                                          )}
                                          style={
                                            active
                                              ? {
                                                  backgroundColor: 'color-mix(in oklab, var(--cv-accent) 12%, transparent)',
                                                  borderLeft: '3px solid var(--cv-accent)',
                                                }
                                              : undefined
                                          }
                                        >
                                          {line.tc && (
                                            <span className="font-mono-num text-[11px] font-semibold text-[var(--cv-accent)] shrink-0 mt-0.5">
                                              {line.tc}
                                            </span>
                                          )}
                                          <span>{line.text}</span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                </div>
                              ) : (
                                <div className="p-6 rounded-[12px] border border-dashed border-[var(--cv-border)] text-center text-[12.5px] text-[var(--cv-ink-muted)]">
                                  该视频无口播逐字稿（可能为纯 BGM 画面或图文笔记），可直接查看左侧关键帧与重点讲解。
                                </div>
                              )}
                            </>
                          )}
                        </div>

                        {/* Sticky Bottom Quick Note + Auto-Follow + Delete */}
                        <footer className="px-3.5 py-2.5 border-t border-[var(--cv-border)] bg-[var(--cv-inset)] flex items-center gap-2 shrink-0">
                          <div className="relative flex-1">
                            <input
                              type="text"
                              value={notesDraft}
                              onChange={(e) => handleNotesChange(e.target.value)}
                              placeholder="随手记一条我的批注（自动保存）..."
                              className="w-full h-8 px-3 pr-14 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px] text-[var(--cv-ink)] placeholder:text-[var(--cv-ink-muted)] outline-none focus:border-[var(--cv-accent)]"
                            />
                            {saveState && (
                              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10.5px] text-[var(--cv-done)]">
                                {saveState === 'saving' ? '保存中' : '已存'}
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => setAutoFollow((v) => !v)}
                            title="播放视频时自动高亮并滚动到当前讲解位置"
                            className={cn(
                              'h-8 px-2.5 rounded-[8px] border text-[11.5px] font-semibold cursor-pointer shrink-0 transition-colors',
                              autoFollow
                                ? 'border-[var(--cv-accent)]/45 bg-[var(--cv-accent-soft)] text-[var(--cv-accent)]'
                                : 'border-[var(--cv-border)] bg-[var(--cv-surface)] text-[var(--cv-ink-muted)]'
                            )}
                          >
                            {autoFollow ? '跟随：开' : '跟随：关'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteOpen(true)}
                            title="彻底删除此视频（你的个人沉淀笔记永不被删）"
                            className="h-8 w-8 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[var(--cv-ink-muted)] hover:text-[var(--cv-danger)] hover:border-[var(--cv-danger)] flex items-center justify-center cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </footer>
                        </>
                      )}
                    </motion.aside>
                  </div>

                  {/* Independent Right Personal Distillery Note Column (Shown when Distill Mode is active) */}
                  {distillMode && (
                    <div className="w-full lg:w-[51%] min-w-0 h-full overflow-hidden">
                      <DistillNoteComposer
                        item={item}
                        currentTimeLabel={formatClock(effectiveTimeSec)}
                        currentQuoteText={currentLyric?.text || currentChapter?.text || item.tldr || ''}
                        activeKeyframe={
                          (activeFrameIdx >= 0 && keyframes[activeFrameIdx]) || currentSlide || keyframes[0] || null
                        }
                        allNotes={distilledNotes}
                        onNoteSaved={(saved) => onDistilledNoteSaved?.(saved)}
                        onOpenDistillery={(noteId) => {
                          setDistillMode(false);
                          onClose();
                          onOpenDistillery?.(noteId);
                        }}
                        onReleaseVideoMedia={onReleaseVideoMedia}
                        onExitDistillMode={toggleDistillMode}
                        onDirtyChange={setDistillDirty}
                      />
                    </div>
                  )}
                </div>

                {/* Native <dialog> Confirmation Guards (Every important personal action confirmed!) */}
                <ConfirmDialog
                  open={confirmSaveEditOpen}
                  tone="primary"
                  title="确认保存卡片修改？"
                  description={`将更新《${editForm.title.trim() || item.title}》的卡片内容。`}
                  details={[
                    rememberStyle
                      ? '已开启「风格记忆」：系统会自动记录你的改写偏好，供 Agent 下次整理自动对齐'
                      : '未开启风格记忆：仅更新当前这张卡片内容',
                  ]}
                  confirmLabel="确认保存"
                  cancelLabel="继续编辑"
                  busy={savingEdit}
                  onConfirm={handleSaveEdit}
                  onCancel={() => setConfirmSaveEditOpen(false)}
                />

                <ConfirmDialog
                  open={confirmDeleteOpen}
                  tone="danger"
                  title={`确认彻底删除这条视频？`}
                  description={`将从知识库彻底移除《${item.title}》，此操作不可撤销。`}
                  details={[
                    item.local_video_path
                      ? '同时删除本地缓存的 MP4 视频文件，立即释放硬盘占用空间'
                      : '仅移除本条视频卡片元数据，并将编号加入冷归档防止重复抓回',
                    linkedDistilledNotes.length > 0
                      ? `✅ 你关联的 ${linkedDistilledNotes.length} 篇「个人沉淀笔记」及独立备份的关键帧将 100% 永久保留，绝不被连带删除！`
                      : '如果你有特别想留下的心得，建议先点顶栏「✦ 沉淀笔记」留存后再删视频',
                  ]}
                  confirmLabel="确认彻底删除"
                  cancelLabel="先保留"
                  busy={deletingItem}
                  onConfirm={handleConfirmedHardDelete}
                  onCancel={() => setConfirmDeleteOpen(false)}
                />

                <ConfirmDialog
                  open={Boolean(pendingDiscardAction)}
                  tone="warning"
                  title={pendingDiscardAction?.title || '确认离开？'}
                  description={pendingDiscardAction?.description || ''}
                  confirmLabel="确认继续"
                  cancelLabel="留在这里"
                  onConfirm={() => {
                    const fn = pendingDiscardAction?.run;
                    setPendingDiscardAction(null);
                    fn?.();
                  }}
                  onCancel={() => setPendingDiscardAction(null)}
                />

                {/* Keyframe / Contact-Sheet Fullscreen Lightbox */}
                <AnimatePresence>
                  {lightboxFrame && (
                    <motion.div
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      exit={{ opacity: 0 }}
                      onClick={() => setLightboxFrame(null)}
                      className="fixed inset-0 z-[70] bg-black/88 backdrop-blur-md flex flex-col items-center justify-center p-6 gap-3 cursor-zoom-out"
                    >
                      <img
                        src={safeMediaSrc(lightboxFrame.src)}
                        alt={lightboxFrame.caption || ''}
                        onClick={(e) => e.stopPropagation()}
                        className="max-w-[92vw] max-h-[82vh] rounded-[14px] object-contain shadow-2xl border border-white/15 cursor-default"
                      />
                      <div className="flex items-center gap-3 flex-wrap justify-center text-[13px] text-white/90">
                        {lightboxFrame.timestamp && (
                          <span className="font-mono-num px-2 py-0.5 rounded-full bg-white/15">
                            {lightboxFrame.timestamp}
                          </span>
                        )}
                        {lightboxFrame.caption && <span>{lightboxFrame.caption}</span>}
                        {lightboxFrame.src && lightboxFrame.src !== item.contact_sheet_path && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleSetCoverFrame(lightboxFrame);
                            }}
                            className="px-2.5 py-1 rounded-full bg-[var(--cv-accent)] text-[var(--cv-accent-ink)] text-[11.5px] font-semibold cursor-pointer hover:opacity-92"
                          >
                            设为卡片封面
                          </button>
                        )}
                        <span className="text-white/50 text-[11.5px]">点击空白处或按 Esc 关闭</span>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}

import * as React from 'react';
import { Dialog } from 'radix-ui';
import { AnimatePresence, type Variants } from 'motion/react';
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
  Scissors,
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
  type ReaderProfile,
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
import { MotionDialogBackdrop, MotionDialogShell } from './ui/MotionDialogParts';
import type { CinemaParticleTrigger, ParticleRect, RawBgraBitmap } from './CinemaParticleField';
import {
  captureRectBitmap,
  computeAppleZoomDelta,
  computeSolidExpandMotion,
  findMotionTarget,
  getLastPointerOrigin,
  isElementInViewport,
  measureFinalLayoutRect,
  peekMotionOrigin,
  pulseMotionElement,
  resolveLiveMotionOrigin,
} from '@/lib/motionOrigin';
import { resolveSceneFx, useFxPreferencesValue } from '@/lib/fxPreferences';
import { ConfirmDialog } from './ConfirmDialog';
import {
  buildInitialEditForm,
  CardEditDeck,
  computeEditDirtySections,
  type CardEditFormState,
  type EditSectionId,
} from './CardEditDeck';
import { DistillNoteComposer } from './DistillNoteComposer';
import { ImageNoteGallery } from './ImageNoteGallery';
import { CinemaTimelineRuler } from './CinemaTimelineRuler';
import { ReadingDrawerHeader } from './ReadingDrawerHeader';
import { ReadingKeyframeLightbox } from './ReadingKeyframeLightbox';
import { ReadingVideoStage } from './ReadingVideoStage';
import { ReadingCompanionDeck } from './ReadingCompanionDeck';
import { FragmentClipModal } from './FragmentClipModal';
import {
  PLAYBACK_RATES as RATES,
  formatClock,
  formatItemMarkdown,
  getSavedPlaybackSec,
  isImageNoteItem,
  parsePointTimecode,
  parseTranscriptLines,
  savePlaybackSec,
  type ParsedChapter,
  type TranscriptLine,
} from '@/lib/reading-helpers';

interface CaptureDesktopBridge {
  captureRect?: (rect: ParticleRect) => Promise<RawBgraBitmap | null>;
}

function isSameOriginMediaSrc(src: string): boolean {
  if (!src || typeof window === 'undefined') return false;
  const s = src.trim();
  if (!s) return false;
  if (s.startsWith('/') || s.startsWith('data:') || s.startsWith('blob:')) return true;
  try {
    return new URL(s, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

function findCachedLoadedImage(src: string): HTMLImageElement | null {
  if (!src || typeof document === 'undefined' || !isSameOriginMediaSrc(src)) return null;
  const imgs = document.querySelectorAll('img');
  for (let i = 0; i < imgs.length; i++) {
    const img = imgs[i];
    if (!img.complete || img.naturalWidth <= 0) continue;
    const liveSrc = img.currentSrc || img.src || '';
    if (!isSameOriginMediaSrc(liveSrc)) continue;
    const attrSrc = img.getAttribute('src') || '';
    if (attrSrc === src || img.src === src || (src.startsWith('/') && img.src.endsWith(src))) {
      return img;
    }
  }
  return null;
}

const mediaAspectCache = new Map<string, { width: number; height: number }>();

function getMediaAspectCacheKey(target: VideoItem): string {
  return target.video_key || `id:${target.id}`;
}

function resolveInitialMediaAspect(target: VideoItem | null): { width: number; height: number } | null {
  if (!target) return null;
  const key = getMediaAspectCacheKey(target);
  const cached = mediaAspectCache.get(key);
  if (cached && cached.width > 0 && cached.height > 0) return cached;
  if (typeof document === 'undefined') return null;

  const cardImg = document.querySelector<HTMLImageElement>(`[data-video-card-id="${target.id}"] img`);
  if (cardImg && cardImg.complete && cardImg.naturalWidth > 0 && cardImg.naturalHeight > 0) {
    const detected = { width: cardImg.naturalWidth, height: cardImg.naturalHeight };
    mediaAspectCache.set(key, detected);
    return detected;
  }

  const coverSrc = target.cover_url ? safeMediaSrc(target.cover_url) : '';
  const coverImg = coverSrc ? findCachedLoadedImage(coverSrc) : null;
  if (coverImg && coverImg.naturalWidth > 0 && coverImg.naturalHeight > 0) {
    const detected = { width: coverImg.naturalWidth, height: coverImg.naturalHeight };
    mediaAspectCache.set(key, detected);
    return detected;
  }

  const firstKfSrc = target.keyframes?.[0]?.src ? safeMediaSrc(target.keyframes[0].src) : '';
  const kfImg = firstKfSrc ? findCachedLoadedImage(firstKfSrc) : null;
  if (kfImg && kfImg.naturalWidth > 0 && kfImg.naturalHeight > 0) {
    const detected = { width: kfImg.naturalWidth, height: kfImg.naturalHeight };
    mediaAspectCache.set(key, detected);
    return detected;
  }

  return null;
}

interface ReadingDrawerProps {
  item: VideoItem | null;
  initialSeekSec?: number | null;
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
  onVideoIngestedToPro?: (updated: VideoItem, hideFromVault: boolean) => void;
  onDeconstructUpdated?: (updated: VideoItem) => void;
  readerProfile?: ReaderProfile | null;
  onOpenPersonalization?: () => void;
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

export function ReadingDrawer({
  item,
  initialSeekSec = null,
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
  onVideoIngestedToPro,
  onDeconstructUpdated,
  readerProfile = null,
  onOpenPersonalization,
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
  const fxPrefs = useFxPreferencesValue();
  const drawerFx = resolveSceneFx(fxMode, fxPrefs, 'drawer');
  const actionFx = resolveSceneFx(fxMode, fxPrefs, 'actions');

  const [activeTab, setActiveTab] = React.useState<'deconstruct' | 'highlights' | 'explainer' | 'comments' | 'transcript' | 'music'>('highlights');
  const [extractingMusic, setExtractingMusic] = React.useState(false);
  const [releasingMusic, setReleasingMusic] = React.useState(false);
  const [deconstructing, setDeconstructing] = React.useState(false);
  const [notesDraft, setNotesDraft] = React.useState('');
  const [saveState, setSaveState] = React.useState<'' | 'saving' | 'saved'>('');
  const [autoFollow, setAutoFollow] = React.useState(true);
  const [transcriptQuery, setTranscriptQuery] = React.useState('');
  const [lightboxFrame, setLightboxFrame] = React.useState<KeyframeItem | null>(null);
  const [showSheetMode, setShowSheetMode] = React.useState(false);

  // Video & Keyframe Slide Playback State
  const videoRef = React.useRef<HTMLVideoElement | null>(null);
  const dialogShellRef = React.useRef<HTMLDivElement | null>(null);
  const prevOpenRef = React.useRef(false);
  const closeSnapshotCanvasRef = React.useRef<HTMLCanvasElement | null>(null);
  const closeAlreadyFiredRef = React.useRef(false);
  const closingInFlightRef = React.useRef(false);
  const closeTokenRef = React.useRef(0);
  const smoothPulseTimerRef = React.useRef<number | null>(null);
  const lastFrameScrollSkippedRef = React.useRef(false);
  const closeHandlerRef = React.useRef<() => void>(onClose);
  const lastOpenMetaRef = React.useRef<{ rect: ParticleRect | null; accentHex: string; coverSrc: string; itemId: number | null }>({
    rect: null,
    accentHex: '#0071E3',
    coverSrc: '',
    itemId: null,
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
  const lastUiTimeUpdateAtRef = React.useRef(0);
  const resumedForKeyRef = React.useRef<string>('');
  const notesItemIdRef = React.useRef<number | null>(null);
  const [slideIdx, setSlideIdx] = React.useState(0);
  const [cachingVideo, setCachingVideo] = React.useState(false);
  const tabRefs = React.useRef<Record<string, HTMLButtonElement | null>>({});

  // Structured Edit Mode + Precision Stacked Distill Mode + Confirmation Guards
  const [mediaAspect, setMediaAspect] = React.useState<{ width: number; height: number } | null>(() =>
    resolveInitialMediaAspect(item)
  );
  const [capturingFrame, setCapturingFrame] = React.useState(false);
  const [reextractingFrames, setReextractingFrames] = React.useState(false);
  const effectiveMediaAspect = mediaAspect ?? resolveInitialMediaAspect(item);
  const isPortraitVideo = Boolean(
    effectiveMediaAspect && effectiveMediaAspect.height > effectiveMediaAspect.width * 1.15
  );
  const handleMediaAspectDetected = React.useCallback(
    (w: number, h: number) => {
      if (w > 0 && h > 0) {
        if (item) {
          mediaAspectCache.set(getMediaAspectCacheKey(item), { width: w, height: h });
        }
        setMediaAspect((prev) => (prev && prev.width === w && prev.height === h ? prev : { width: w, height: h }));
      }
    },
    [item]
  );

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
    core_mechanism: '',
    mental_models_text: '',
    counterpoints_text: '',
    action_scenarios_text: '',
    breadth_links_text: '',
    follow_up_questions_text: '',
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
    core_mechanism: '',
    mental_models_text: '',
    counterpoints_text: '',
    action_scenarios_text: '',
    breadth_links_text: '',
    follow_up_questions_text: '',
    resources: [],
    transcript: '',
  }));
  const [distillMode, setDistillMode] = React.useState(false);
  const [sendToProOpen, setSendToProOpen] = React.useState(false);
  const [proRole, setProRole] = React.useState<'material' | 'benchmark' | 'inspiration'>('material');
  const [proNote, setProNote] = React.useState('');
  const [proHideFromVault, setProHideFromVault] = React.useState(false);
  const [proIncludeMusic, setProIncludeMusic] = React.useState(true);
  const [proSubmitting, setProSubmitting] = React.useState(false);
  const [proPrefsLoaded, setProPrefsLoaded] = React.useState(false);
  const [clipStudioOpen, setClipStudioOpen] = React.useState(false);

  React.useEffect(() => {
    setSendToProOpen(false);
    setProNote('');
    setClipStudioOpen(false);
  }, [item?.id]);

  React.useEffect(() => {
    if (!sendToProOpen || proPrefsLoaded) return;
    api.getClipProPrefs()
      .then((res) => {
        setProPrefsLoaded(true);
        if (res?.prefs) {
          setProIncludeMusic(res.prefs.auto_promote_music !== false);
          if (proRole === 'benchmark') {
            setProHideFromVault(Boolean(res.prefs.hide_from_vault_on_benchmark));
          }
        }
      })
      .catch(() => {});
  }, [sendToProOpen, proPrefsLoaded, proRole]);

  // Portrait adaptation intentionally disabled for rock-solid uniform cinema framing
  const portraitAdapted = false;
  const [stackFront, setStackFront] = React.useState<'video' | 'companion'>('video');
  const [distillDirty, setDistillDirty] = React.useState(false);
  const [copiedCoreIdea, setCopiedCoreIdea] = React.useState(false);
  const handleCopyCoreIdea = React.useCallback(async () => {
    if (!item) return;
    const text = buildAgentCoreIdeaPrompt(item, readerProfile);
    await copyToClipboard(text);
    setCopiedCoreIdea(true);
    toast.success(`已复制 AI 核心思想复用包（${text.length} 字），直接粘贴发给你的 Agent 即可复用`);
    window.setTimeout(() => setCopiedCoreIdea(false), 2000);
  }, [item, readerProfile]);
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

  const handleOpenFocusClipStudio = React.useCallback(() => {
    if (videoRef.current && !videoRef.current.paused) {
      try {
        videoRef.current.pause();
      } catch {}
    }
    setSendToProOpen(false);
    setClipStudioOpen(true);
  }, []);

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
    if (saveTimer.current) {
      window.clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    notesItemIdRef.current = item?.id ?? null;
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
    setMediaAspect(resolveInitialMediaAspect(item));
    setCachingVideo(false);
    setHudBadge(null);
    lastSavedPlaybackAtRef.current = 0;
    lastUiTimeUpdateAtRef.current = 0;
    resumedForKeyRef.current = '';
    lastScrolledChapterRef.current = -1;
    lastScrolledLyricRef.current = -1;
    lastFrameScrollSkippedRef.current = false;
  }, [item?.id]);

  React.useEffect(() => {
    return () => {
      if (saveTimer.current) {
        window.clearTimeout(saveTimer.current);
        saveTimer.current = null;
      }
      if (smoothPulseTimerRef.current !== null) {
        window.clearTimeout(smoothPulseTimerRef.current);
        smoothPulseTimerRef.current = null;
      }
    };
  }, []);

  // Auto-follow scroll in right companion panel (skip initial index 0 jump while paused so user can scroll freely)
  React.useEffect(() => {
    if (!autoFollow) return;
    if (activeTab === 'highlights' && activeChapterIdx >= 0) {
      if (lastScrolledChapterRef.current === -1 && !isPlaying && activeChapterIdx === 0) {
        lastScrolledChapterRef.current = 0;
      } else if (isPlaying || activeChapterIdx !== lastScrolledChapterRef.current) {
        lastScrolledChapterRef.current = activeChapterIdx;
        chapterRefs.current[activeChapterIdx]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
    if (activeTab === 'transcript' && activeTranscriptIdx >= 0) {
      if (lastScrolledLyricRef.current === -1 && !isPlaying && activeTranscriptIdx === 0) {
        lastScrolledLyricRef.current = 0;
      } else if (isPlaying || activeTranscriptIdx !== lastScrolledLyricRef.current) {
        lastScrolledLyricRef.current = activeTranscriptIdx;
        lyricRefs.current[activeTranscriptIdx]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }
  }, [autoFollow, isPlaying, activeTab, activeChapterIdx, activeTranscriptIdx]);

  // Keep active keyframe visible inside horizontal filmstrip as playback progresses (skip initial frame 0 jump)
  React.useEffect(() => {
    if (activeFrameIdx < 0 || showSheetMode) return;
    if (!lastFrameScrollSkippedRef.current && !isPlaying && activeFrameIdx === 0) {
      lastFrameScrollSkippedRef.current = true;
      return;
    }
    lastFrameScrollSkippedRef.current = true;
    frameRefs.current[activeFrameIdx]?.scrollIntoView(
      portraitAdapted
        ? {
            behavior: 'smooth',
            block: 'center',
            inline: 'nearest',
          }
        : {
            behavior: 'smooth',
            block: 'nearest',
            inline: 'center',
          }
    );
  }, [activeFrameIdx, showSheetMode, isPlaying, portraitAdapted]);

  const flashHud = React.useCallback((label: string, durationMs = 700) => {
    setHudBadge(label);
    if (hudTimerRef.current) window.clearTimeout(hudTimerRef.current);
    hudTimerRef.current = window.setTimeout(() => setHudBadge(null), durationMs);
  }, []);

  const tryResumePlayback = React.useCallback(
    (v: HTMLVideoElement | null) => {
      if (!v || !item || tourActive) return;
      const memKey = `${item.video_key || `id:${item.id}`}:${initialSeekSec ?? 'auto'}`;
      if (resumedForKeyRef.current === memKey) return;
      const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
      if (initialSeekSec !== null && initialSeekSec !== undefined && initialSeekSec >= 0) {
        resumedForKeyRef.current = memKey;
        const clamped = dur > 0 ? Math.min(Math.max(0, dur - 0.5), initialSeekSec) : initialSeekSec;
        v.currentTime = Math.max(0, clamped);
        setCurrentTime(Math.max(0, clamped));
        flashHud(`搜索定位 ${formatClock(Math.max(0, clamped))}`, 1800);
        return;
      }
      if (item.is_demo || dur <= 12) return;
      resumedForKeyRef.current = memKey;
      const savedSec = getSavedPlaybackSec(item.video_key || `id:${item.id}`);
      if (savedSec >= 5 && dur > savedSec + 8) {
        v.currentTime = savedSec;
        setCurrentTime(savedSec);
        flashHud(`已续播至 ${formatClock(savedSec)}`, 1600);
      }
    },
    [item, tourActive, initialSeekSec, flashHud]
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
      const deepChanged =
        editForm.core_mechanism.trim() !== editInitialForm.core_mechanism.trim() ||
        editForm.mental_models_text.trim() !== editInitialForm.mental_models_text.trim() ||
        editForm.counterpoints_text.trim() !== editInitialForm.counterpoints_text.trim() ||
        editForm.action_scenarios_text.trim() !== editInitialForm.action_scenarios_text.trim() ||
        editForm.breadth_links_text.trim() !== editInitialForm.breadth_links_text.trim() ||
        editForm.follow_up_questions_text.trim() !== editInitialForm.follow_up_questions_text.trim();
      const splitLines = (txt: string) => txt.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      const patch: Partial<VideoItem> & { record_style_learning?: boolean } = {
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
      if (deepChanged) {
        patch.deep_insights = {
          core_mechanism: editForm.core_mechanism.trim(),
          mental_models: splitLines(editForm.mental_models_text),
          counterpoints: splitLines(editForm.counterpoints_text),
          concepts: item.deep_insights?.concepts || [],
          action_scenarios: splitLines(editForm.action_scenarios_text),
          breadth_links: splitLines(editForm.breadth_links_text),
          follow_up_questions: splitLines(editForm.follow_up_questions_text),
          personalized_angle: item.deep_insights?.personalized_angle || '',
        };
      }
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
      if (videoRef.current) {
        try {
          videoRef.current.pause();
          videoRef.current.removeAttribute('src');
          videoRef.current.load();
        } catch {}
      }
      // Special Ember Vortex Incineration Particle FX for Deletion (when actions scene uses particle tier)
      if (actionFx.mode === 'particle' && onParticleTrigger) {
        const isDark = document.documentElement.dataset.theme === 'starry-obsidian';
        const shell = dialogShellRef.current;
        const r = shell?.getBoundingClientRect();
        const rect =
          r && r.width > 40 && r.height > 40
            ? { left: r.left, top: r.top, width: r.width, height: r.height }
            : lastOpenMetaRef.current.rect;
        const rawBitmap = await captureRectBitmap(rect);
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
    } catch (err) {
      closeAlreadyFiredRef.current = false;
      toast.error(err instanceof Error ? err.message : '彻底删除失败，请重试');
    } finally {
      setDeletingItem(false);
    }
  };

  const safeStep = React.useCallback(
    (delta: -1 | 1) => {
      if (editMode && editHasDirty) {
        setPendingDiscardAction({
          title: '放弃未保存的卡片修改？',
          description: '当前卡片编辑区还有未保存改动，切换视频将会丢失这些修改。',
          run: () => {
            setEditMode(false);
            onStep(delta);
          },
        });
        return;
      }
      if (distillMode && distillDirty) {
        setPendingDiscardAction({
          title: '切换视频前确认：沉淀笔记尚未入池',
          description: '右侧个人沉淀笔记有尚未确认写入的改动（新草稿会本地暂存）。确认切换吗？',
          run: () => {
            setDistillMode(false);
            setDistillDirty(false);
            onStep(delta);
          },
        });
        return;
      }
      onStep(delta);
    },
    [editMode, editHasDirty, distillMode, distillDirty, onStep]
  );

  // Keyboard shortcuts inside Cinema Study Studio (Escape is handled solely by Dialog.Content onEscapeKeyDown)
  React.useEffect(() => {
    if (!item) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (lightboxFrame) return;
      if (e.altKey && e.key.toLowerCase() === 's' && distillMode) {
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
        safeStep(1);
      } else if (e.key === 'k' || e.key === 'K') {
        e.preventDefault();
        safeStep(-1);
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        const nextStarred = !item.starred;
        void Promise.resolve(onPatch(item.id, { starred: nextStarred }))
          .then(() => toast.success(nextStarred ? '已加入标星精选' : '已取消标星'))
          .catch((err) => toast.error(err instanceof Error ? err.message : '标星失败'));
      } else if (e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        const next = item.status === 'done' ? 'inbox' : 'done';
        void Promise.resolve(onPatch(item.id, { status: next }))
          .then(() => toast.success(`已标记为「${STATUS_LABELS[next]}」`))
          .catch((err) => toast.error(err instanceof Error ? err.message : '状态更新失败'));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    item,
    lightboxFrame,
    editMode,
    distillMode,
    localVideoSrc,
    currentTime,
    isPlaying,
    keyframes.length,
    safeStep,
    onPatch,
    togglePlay,
    toggleMute,
    flashHud,
    seekToSeconds,
  ]);

  const handleNotesChange = (val: string) => {
    setNotesDraft(val);
    if (!item) return;
    setSaveState('saving');
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    const id = item.id;
    saveTimer.current = window.setTimeout(async () => {
      saveTimer.current = null;
      try {
        await onPatch(id, { user_notes: val });
        if (notesItemIdRef.current === id) setSaveState('saved');
      } catch (err) {
        if (notesItemIdRef.current === id) setSaveState('');
        toast.error(err instanceof Error ? err.message : '批注保存失败');
      }
    }, 500);
  };

  const handleToggleStep = (idx: number) => {
    if (!item) return;
    const set = new Set(item.checklist_done);
    if (set.has(idx)) set.delete(idx);
    else set.add(idx);
    onPatch(item.id, { checklist_done: [...set].sort((a, b) => a - b) });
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

  const handleCaptureKeyframeHere = async () => {
    if (!item || capturingFrame) return;
    setCapturingFrame(true);
    try {
      const ts = Math.max(0, Math.round(effectiveTimeSec * 10) / 10);
      const res = await api.captureKeyframe(item.id, {
        timestamp_sec: ts,
        caption: currentChapter?.text?.slice(0, 42) || `手动截取 ${formatClock(ts)}`,
      });
      if (res.item) onDeconstructUpdated?.(res.item);
      toast.success(`已截取 ${formatClock(ts)} 高清关键帧`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '截取关键帧失败');
    } finally {
      setCapturingFrame(false);
    }
  };

  const handleReextractKeyframesHere = async () => {
    if (!item || reextractingFrames) return;
    setReextractingFrames(true);
    try {
      const res = await api.reextractKeyframes(item.id, {});
      if (res.item) onDeconstructUpdated?.(res.item);
      toast.success(`智能重抽完成，共更新 ${res.count ?? res.keyframes?.length ?? 0} 张关键帧`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '智能重抽关键帧失败');
    } finally {
      setReextractingFrames(false);
    }
  };

  const handleRemoveKeyframeHere = async (kf: KeyframeItem) => {
    if (!item) return;
    try {
      const res = await api.removeKeyframe(item.id, { src: kf.src, timestamp: kf.timestamp });
      if (res.item) onDeconstructUpdated?.(res.item);
      toast.success('已移除该关键帧');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '移除关键帧失败');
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
    const itemPlat = (item.platform || 'douyin').toLowerCase();
    return (
      followedCreators.find(
        (c) =>
          (c.platform || 'douyin').toLowerCase() === itemPlat &&
          ((item.author_sec_uid && c.sec_uid && c.sec_uid === item.author_sec_uid) ||
            c.nickname.toLowerCase() === item.author.toLowerCase())
      ) || null
    );
  }, [followedCreators, item?.platform, item?.author, item?.author_sec_uid]);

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

  const handleExtractMusicHere = async () => {
    if (!item || extractingMusic) return;
    setExtractingMusic(true);
    try {
      const res = await api.extractItemMusic(item.id);
      if (res.item) await onPatch(item.id, { music_meta: res.item.music_meta });
      const bpmMsg = res.music_meta?.bpm > 0 ? ` · 约 ${res.music_meta.bpm} BPM` : '';
      toast.success(`已提取独立音轨与节拍${bpmMsg}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '提取音轨失败');
    } finally {
      setExtractingMusic(false);
    }
  };

  const handleReleaseMusicHere = async () => {
    if (!item || releasingMusic) return;
    setReleasingMusic(true);
    try {
      const res = await api.releaseItemMusic(item.id);
      if (res.item) await onPatch(item.id, { music_meta: res.item.music_meta });
      toast.success('已释放独立音轨文件（保留曲名与节拍元数据）');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '释放音轨失败');
    } finally {
      setReleasingMusic(false);
    }
  };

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
    if (!open || closingInFlightRef.current) return;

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

    if (drawerFx.mode !== 'particle' || !onParticleTrigger || !item) {
      if (drawerFx.mode === 'smooth' && drawerFx.smoothStyle === 'apple' && item) {
        const closedId = item.id;
        if (smoothPulseTimerRef.current !== null) window.clearTimeout(smoothPulseTimerRef.current);
        smoothPulseTimerRef.current = window.setTimeout(() => {
          smoothPulseTimerRef.current = null;
          const live = findMotionTarget(`video:${closedId}`)?.el;
          if (live && isElementInViewport(live)) {
            pulseMotionElement(live, 'reassemble');
          }
        }, 185);
      }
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
    const rect = measureFinalLayoutRect(shell) || lastOpenMetaRef.current.rect;
    const liveFrame = captureLiveVideoFrame();
    const localKfUrl = (item.keyframes || []).map((k) => safeMediaSrc(k.src)).find((s) => isSameOriginMediaSrc(s)) || '';
    const sameOriginCover = isSameOriginMediaSrc(safeMediaSrc(item.cover_url)) ? safeMediaSrc(item.cover_url) : '';
    const fallbackCover = localKfUrl || sameOriginCover || safeMediaSrc(item.cover_url) || '';
    const syncFallbackImg = !liveFrame
      ? (findCachedLoadedImage(localKfUrl || sameOriginCover) ||
        Array.from(shell?.querySelectorAll('img') || []).find(
          (im) => im.complete && im.naturalWidth > 48 && isSameOriginMediaSrc(im.currentSrc || im.src)
        ) ||
        null)
      : null;
    const syncMedia = liveFrame || syncFallbackImg;
    const targetKey = `video:${item.id}`;
    const cardTarget = findMotionTarget(targetKey);
    const savedOrigin = peekMotionOrigin('drawer');
    const returnPt = cardTarget?.point ?? (savedOrigin ? { x: savedOrigin.x, y: savedOrigin.y } : { x: window.innerWidth * 0.5, y: window.innerHeight * 0.85 });

    const fireReturn = (rawBitmap: RawBgraBitmap | null, token: number) => {
      if (token !== closeTokenRef.current) return;
      closeAlreadyFiredRef.current = true;
      if (videoRef.current) {
        videoRef.current.style.visibility = 'hidden';
        videoRef.current.style.opacity = '0';
      }
      if (shell) {
        shell.style.visibility = 'hidden';
        shell.style.opacity = '0';
      }
      if (drawerFx.particleStyle === 'classic') {
        onParticleTrigger({
          mode: 'close',
          rect,
          radius: 20,
          accentHex,
          isDark,
          rawBitmap: rawBitmap || undefined,
          domShell: rawBitmap ? undefined : shell,
          mediaSource: rawBitmap ? undefined : syncMedia,
          coverSrc: rawBitmap || syncMedia ? undefined : fallbackCover,
          layout: 'cinema',
        });
      } else {
        onParticleTrigger({
          mode: 'return',
          rect,
          radius: 20,
          accentHex,
          isDark,
          target: returnPt,
          targetEl: cardTarget?.el,
          targetKey,
          rawBitmap: rawBitmap || undefined,
          domShell: rawBitmap ? undefined : shell,
          mediaSource: rawBitmap ? undefined : syncMedia,
          coverSrc: rawBitmap || syncMedia ? undefined : fallbackCover,
          layout: 'cinema',
          onImpact: () => {
            const live = cardTarget?.el && cardTarget.el.isConnected ? cardTarget.el : findMotionTarget(targetKey)?.el;
            if (live && isElementInViewport(live)) pulseMotionElement(live, 'reassemble');
          },
        });
      }
      onClose();
    };

    const desktopCap = (window as unknown as { clipvaultDesktop?: CaptureDesktopBridge }).clipvaultDesktop?.captureRect;
    const token = ++closeTokenRef.current;

    if (desktopCap && rect) {
      closingInFlightRef.current = true;
      void captureRectBitmap(rect)
        .catch(() => null)
        .then((rawBitmap) => {
          closingInFlightRef.current = false;
          fireReturn(rawBitmap, token);
        });
      return;
    }

    fireReturn(null, token);
  }, [open, drawerFx.mode, drawerFx.particleStyle, drawerFx.smoothStyle, onParticleTrigger, item, captureLiveVideoFrame, onClose, editMode, editHasDirty, distillMode, distillDirty]);
  closeHandlerRef.current = handleCloseWithParticles;

  const handleFlowAction = React.useCallback(
    async (targetKey: 'trash' | 'benchmark' | 'distillery', accentHex: string, variant: 'trash' | 'amber' | 'emerald', after?: () => void) => {
      const targetHit = findMotionTarget(targetKey);
      if (actionFx.mode === 'particle' && actionFx.particleStyle === 'experimental' && onParticleTrigger && dialogShellRef.current && item) {
        const r = dialogShellRef.current.getBoundingClientRect();
        const rect = r.width > 40 && r.height > 40 ? { left: r.left, top: r.top, width: r.width, height: r.height } : lastOpenMetaRef.current.rect;
        const rawBitmap = await captureRectBitmap(rect);
        const isDark = document.documentElement.dataset.theme === 'starry-obsidian';
        const fallbackPt = targetKey === 'trash' ? { x: 112, y: 420 } : { x: 120, y: 200 };
        onParticleTrigger({
          mode: targetKey === 'trash' ? 'trash' : 'flow',
          rect,
          radius: 20,
          accentHex,
          isDark,
          target: targetHit?.point ?? fallbackPt,
          targetEl: targetHit?.el,
          targetKey,
          rawBitmap: rawBitmap || undefined,
          domShell: rawBitmap ? undefined : dialogShellRef.current,
          layout: 'cinema',
          onImpact: () => pulseMotionElement(targetHit?.el ?? targetKey, variant),
        });
      } else if (actionFx.mode !== 'basic') {
        pulseMotionElement(targetHit?.el ?? targetKey, variant);
      }
      after?.();
    },
    [actionFx.mode, actionFx.particleStyle, onParticleTrigger, item]
  );

  const handleSubmitSendToPro = React.useCallback(
    async (launchAfter = false) => {
      if (!item || proSubmitting) return;
      setProSubmitting(true);
      try {
        const res = await api.ingestVideoToPro({
          video_id: item.id,
          role: proRole,
          hide_from_vault: proRole === 'benchmark' ? proHideFromVault : false,
          note: proNote.trim() || undefined,
          timestamp_sec: effectiveTimeSec > 0 ? Math.floor(effectiveTimeSec) : undefined,
          include_music: proIncludeMusic,
          deconstruct_mode: proRole === 'benchmark' ? 'now' : 'none',
        });
        void handleFlowAction('benchmark', '#F59E0B', 'amber');
        onVideoIngestedToPro?.(res.video, res.hide_from_vault);
        setSendToProOpen(false);
        setProNote('');
        toast.success(
          res.hide_from_vault
            ? '已送入 ClipPro 对标域并从知识库隐身（可在设置切换双端共存）'
            : res.idea
              ? '已送入 ClipPro 并记录带时间码的灵感（知识库照常保留）'
              : '已送入 ClipPro 工作台（零拷贝直连，知识库照常保留）'
        );
        if (launchAfter) {
          const bridge = (window as unknown as {
            clipproBridge?: { openClipProDesktop?: (tab?: string) => Promise<{ ok?: boolean }> };
          }).clipproBridge;
          const targetTab = proRole === 'benchmark' ? 'benchmark' : 'studio';
          if (bridge?.openClipProDesktop) await bridge.openClipProDesktop(targetTab);
          else window.open(`/clippro-studio/#${targetTab}`, '_blank', 'noopener');
        }
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '送入 ClipPro 失败');
      } finally {
        setProSubmitting(false);
      }
    },
    [item, proSubmitting, proRole, proHideFromVault, proNote, effectiveTimeSec, proIncludeMusic, handleFlowAction, onVideoIngestedToPro]
  );

  // Capture cinema shell geometry + cover/frame so v3.5 Dual-Pass Fluid Micro-Sand Particle FX
  // triggers seamlessly whether opened/closed via click, Esc, overlay, or programmatic close.
  React.useLayoutEffect(() => {
    const isDark = document.documentElement.dataset.theme === 'starry-obsidian';
    const accentHex = getCategoryAccentHex(catSlot, isDark);
    const localKeyframeSrc = keyframes.map((k) => safeMediaSrc(k.src)).find((s) => isSameOriginMediaSrc(s)) || '';
    const safeSameOriginCover = isSameOriginMediaSrc(coverUrl) ? coverUrl : '';
    const activeCoverSrc = localKeyframeSrc || safeSameOriginCover;
    const shell = dialogShellRef.current;
    const readRect = (): ParticleRect | null => measureFinalLayoutRect(shell);

    if (open) {
      if (!prevOpenRef.current) {
        closeTokenRef.current += 1;
        closeAlreadyFiredRef.current = false;
        closingInFlightRef.current = false;
      }
      // Guarantee fresh visibility if a previous particle exit hid inline styles mid-transition
      if (shell) {
        shell.style.visibility = '';
        shell.style.opacity = '';
      }
      if (videoRef.current) {
        videoRef.current.style.visibility = '';
        videoRef.current.style.opacity = '';
      }
      const rect = readRect();
      lastOpenMetaRef.current = {
        rect: rect || lastOpenMetaRef.current.rect,
        accentHex,
        coverSrc: activeCoverSrc,
        itemId: item?.id ?? lastOpenMetaRef.current.itemId,
      };
    }

    if (open && !prevOpenRef.current) {
      if (drawerFx.mode === 'particle' && onParticleTrigger) {
        const cachedCover = findCachedLoadedImage(activeCoverSrc);
        if (drawerFx.particleStyle === 'classic') {
          onParticleTrigger({
            mode: 'classic-open',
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
        } else {
          const clickOrigin = peekMotionOrigin('drawer') || getLastPointerOrigin();
          onParticleTrigger({
            mode: 'open',
            rect: readRect(),
            radius: 20,
            accentHex,
            isDark,
            origin: { x: clickOrigin.x, y: clickOrigin.y },
            domShell: shell,
            revealEl: shell,
            mediaSource: cachedCover,
            coverSrc: cachedCover ? undefined : activeCoverSrc,
            layout: 'cinema',
          });
        }
      }
    } else if (!open && prevOpenRef.current) {
      if (!closeAlreadyFiredRef.current && drawerFx.mode === 'particle' && onParticleTrigger) {
        if (drawerFx.particleStyle === 'classic') {
          onParticleTrigger({
            mode: 'close',
            rect: lastOpenMetaRef.current.rect,
            radius: 20,
            accentHex: lastOpenMetaRef.current.accentHex,
            isDark,
            coverSrc: lastOpenMetaRef.current.coverSrc,
            layout: 'cinema',
          });
        } else {
          const lastId = lastOpenMetaRef.current.itemId;
          const targetKey = lastId !== null ? `video:${lastId}` : undefined;
          const cardHit = targetKey ? findMotionTarget(targetKey) : null;
          const savedOrigin = peekMotionOrigin('drawer');
          onParticleTrigger({
            mode: 'return',
            rect: lastOpenMetaRef.current.rect,
            radius: 20,
            accentHex: lastOpenMetaRef.current.accentHex,
            isDark,
            target:
              cardHit?.point ??
              (savedOrigin ? { x: savedOrigin.x, y: savedOrigin.y } : { x: window.innerWidth * 0.5, y: window.innerHeight * 0.85 }),
            targetEl: cardHit?.el,
            targetKey,
            coverSrc: lastOpenMetaRef.current.coverSrc,
            layout: 'cinema',
            onImpact: targetKey
              ? () => {
                  const live = cardHit?.el && cardHit.el.isConnected ? cardHit.el : findMotionTarget(targetKey)?.el;
                  if (live && isElementInViewport(live)) pulseMotionElement(live, 'reassemble');
                }
              : undefined,
          });
        }
      }
      closeAlreadyFiredRef.current = false;
    }
    prevOpenRef.current = open;
  }, [open, catSlot, coverUrl, keyframes, drawerFx.mode, drawerFx.particleStyle, onParticleTrigger]);

  const isBasicFx = drawerFx.mode === 'basic';
  const isParticleFx = drawerFx.mode === 'particle';
  const currentItemIdRef = React.useRef<number | null>(null);
  currentItemIdRef.current = item?.id ?? null;

  const drawerVariants = React.useMemo<Variants>(() => {
    if (isBasicFx) {
      return {
        hidden: { opacity: 0 },
        visible: { opacity: 1, transition: { duration: 0.085, ease: 'easeOut' } },
        exit: { opacity: 0, transition: { duration: 0.08, ease: 'easeOut' } },
      };
    }
    if (isParticleFx) {
      return {
        hidden: { opacity: 1, scale: 1 },
        visible: {
          opacity: 1,
          scale: 1,
          transition: { duration: drawerFx.particleStyle === 'classic' ? 0.01 : 0.14 },
        },
        exit: { opacity: 0, transition: { duration: 0.015 } },
      };
    }
    if (drawerFx.smoothStyle === 'classic') {
      return {
        hidden: {
          opacity: 0.88,
          scale: 0.965,
          y: 12,
          clipPath: 'inset(4% 2% 6% 2% round 20px)',
        },
        visible: {
          opacity: 1,
          scale: 1,
          y: 0,
          clipPath: 'inset(0px 0px 0px 0px round 20px)',
          transition: {
            type: 'spring',
            stiffness: 380,
            damping: 32,
            mass: 0.85,
            clipPath: { duration: 0.3, ease: [0.22, 1, 0.36, 1] },
            opacity: { duration: 0.14, ease: 'easeOut' },
          },
        },
        exit: {
          opacity: 0,
          scale: 0.965,
          y: 10,
          clipPath: 'inset(4% 2% 6% 2% round 20px)',
          transition: { duration: 0.2, ease: 'easeOut' },
        },
      };
    }
    return {
      hidden: () => {
        const tKey = currentItemIdRef.current !== null ? `video:${currentItemIdRef.current}` : undefined;
        const { origin } = resolveLiveMotionOrigin(tKey, 'drawer');
        const m = computeSolidExpandMotion(null, origin, 'drawer');
        void computeAppleZoomDelta;
        return { opacity: m.opacityFrom, x: m.dx, y: m.dy, scale: m.scale, clipPath: m.clipFrom };
      },
      visible: {
        opacity: 1,
        x: 0,
        y: 0,
        scale: 1,
        clipPath: 'inset(0px 0px 0px 0px round 20px)',
        transition: {
          type: 'spring',
          stiffness: 390,
          damping: 32,
          mass: 0.86,
          clipPath: { duration: 0.34, ease: [0.22, 1, 0.36, 1] },
          opacity: { duration: 0.12, ease: 'easeOut' },
        },
      },
      exit: () => {
        const tKey = currentItemIdRef.current !== null ? `video:${currentItemIdRef.current}` : undefined;
        const { origin } = resolveLiveMotionOrigin(tKey, 'drawer');
        const m = computeSolidExpandMotion(lastOpenMetaRef.current.rect, origin, 'drawer');
        return {
          opacity: 0.04,
          x: m.dx,
          y: m.dy,
          scale: m.scale,
          clipPath: m.clipFrom,
          transition: {
            duration: 0.24,
            ease: [0.32, 0.72, 0, 1],
            opacity: { duration: 0.22, ease: [0.55, 0, 1, 1] },
          },
        };
      },
    };
  }, [isBasicFx, isParticleFx, drawerFx.particleStyle, drawerFx.smoothStyle]);

  const stableModalRef = React.useRef(!tourActive);
  if (open) {
    stableModalRef.current = !tourActive;
  }

  return (
    <Dialog.Root open={open} modal={stableModalRef.current} onOpenChange={(o) => !o && handleCloseWithParticles()}>
      <AnimatePresence>
        {item && (
          <Dialog.Portal forceMount>
            {!tourActive && (
              <MotionDialogBackdrop
                transition={{ duration: isBasicFx ? 0.1 : isParticleFx ? 0.28 : 0.2 }}
                className={cn(
                  'fixed inset-0 z-50',
                  isBasicFx ? 'bg-black/56' : 'bg-black/50 backdrop-blur-[4px]'
                )}
              />
            )}

            <Dialog.Content
              asChild
              aria-describedby={undefined}
              onCloseAutoFocus={(e) => e.preventDefault()}
              onPointerDownOutside={(e) => {
                if (clipStudioOpen) {
                  e.preventDefault();
                  return;
                }
                preventOnboardingDismiss(e);
              }}
              onInteractOutside={(e) => {
                if (clipStudioOpen) {
                  e.preventDefault();
                  return;
                }
                preventOnboardingDismiss(e);
              }}
              onFocusOutside={(e) => {
                if (clipStudioOpen) {
                  e.preventDefault();
                  return;
                }
                preventOnboardingDismiss(e);
              }}
              onEscapeKeyDown={(e) => {
                if (tourActive || confirmDeleteOpen || confirmSaveEditOpen || pendingDiscardAction) {
                  e.preventDefault();
                  return;
                }
                if (clipStudioOpen) {
                  e.preventDefault();
                  setClipStudioOpen(false);
                  return;
                }
                if (lightboxFrame) {
                  e.preventDefault();
                  setLightboxFrame(null);
                  return;
                }
                if (editMode) {
                  e.preventDefault();
                  requestExitEdit();
                }
              }}
            >
              <MotionDialogShell
                ref={dialogShellRef}
                data-cat={item.category}
                data-cat-slot={catSlot}
                variants={drawerVariants}
                initial="hidden"
                animate="visible"
                exit="exit"
                className="cat-tone cv-dialog-contain fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-50 w-[min(1480px,95vw)] h-[min(92dvh,940px)] flex flex-col rounded-[20px] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] shadow-2xl overflow-hidden outline-none"
              >
                <ReadingDrawerHeader
                  item={item}
                  positionLabel={positionLabel}
                  pMeta={pMeta}
                  url={url}
                  isBenchmark={isBenchmark}
                  matchedCreator={matchedCreator}
                  copiedCoreIdea={copiedCoreIdea}
                  distillMode={distillMode}
                  linkedDistilledCount={linkedDistilledNotes.length}
                  editMode={editMode}
                  isSnoozed={isSnoozed}
                  onCloseWithParticles={handleCloseWithParticles}
                  onSafeStep={safeStep}
                  onToggleFollowCreator={onToggleFollowCreator}
                  onNavigateToCreatorZone={(creatorId) => {
                    if (editMode && editHasDirty) {
                      setPendingDiscardAction({
                        title: '放弃未保存的卡片修改并跳转专区？',
                        description: '卡片编辑区还有未保存改动，离开将会丢失本次修改。',
                        run: () => {
                          setEditMode(false);
                          onClose();
                          onOpenCreatorZone?.(creatorId);
                        },
                      });
                      return;
                    }
                    if (distillMode && distillDirty) {
                      setPendingDiscardAction({
                        title: '跳转专区前确认：沉淀笔记尚未入池',
                        description: '右侧个人沉淀笔记有尚未确认写入的改动（新草稿会本地暂存）。确认离开吗？',
                        run: () => {
                          setDistillMode(false);
                          setDistillDirty(false);
                          onClose();
                          onOpenCreatorZone?.(creatorId);
                        },
                      });
                      return;
                    }
                    onClose();
                    onOpenCreatorZone?.(creatorId);
                  }}
                  onPatch={onPatch}
                  onCopyCoreIdea={() => void handleCopyCoreIdea()}
                  onToggleDistillMode={toggleDistillMode}
                  onToggleEditMode={() => (editMode ? requestExitEdit() : openEditMode(item, 'basic'))}
                  onMoveToBenchmark={
                    onMoveToBenchmark
                      ? (target) => {
                          void handleFlowAction('benchmark', '#F59E0B', 'amber');
                          void onMoveToBenchmark(target);
                        }
                      : undefined
                  }
                  onOpenSendToPro={!item.is_demo ? () => setSendToProOpen((v) => !v) : undefined}
                  sendToProOpen={sendToProOpen}
                  onTrashWithMotion={(target) => {
                    void handleFlowAction('trash', '#F43F5E', 'trash', () => {
                      void onPatch(target.id, { status: 'trash' });
                      toast.success('已移入低质回收站');
                    });
                  }}
                  onToggleSnoozeVideo={onToggleSnoozeVideo}
                />

                {/* Inline Contextual "Send to Pro" Strip — stays unobtrusive while video keeps playing */}
                {sendToProOpen && !item.is_demo && (
                  <div
                    data-send-to-pro-panel="true"
                    className="px-4 py-2.5 border-b border-amber-500/35 bg-gradient-to-r from-amber-500/10 via-[var(--cv-inset)] to-[var(--cv-inset)] flex flex-wrap items-center gap-2.5 shrink-0"
                  >
                    <div className="inline-flex items-center p-0.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] shrink-0">
                      {[
                        { id: 'material' as const, label: '剪辑素材（双端共存）' },
                        { id: 'benchmark' as const, label: '对标爆款（拆解剖析）' },
                        { id: 'inspiration' as const, label: '创意灵感' },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setProRole(opt.id);
                            if (opt.id !== 'benchmark') setProHideFromVault(false);
                          }}
                          className={cn(
                            'h-7 px-2.5 rounded-[6px] text-[11.5px] font-medium cursor-pointer transition-colors',
                            proRole === opt.id
                              ? 'bg-amber-500 text-slate-950 font-semibold'
                              : 'text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)]'
                          )}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    <div className="flex items-center gap-1.5 flex-1 min-w-[220px]">
                      <span className="font-mono-num text-[11px] px-1.5 py-0.5 rounded bg-[var(--cv-surface)] border border-[var(--cv-border)] text-amber-600 dark:text-amber-300 shrink-0">
                        {formatClock(effectiveTimeSec)}
                      </span>
                      <input
                        type="text"
                        value={proNote}
                        onChange={(e) => setProNote(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.shiftKey) {
                            e.preventDefault();
                            void handleSubmitSendToPro(false);
                          }
                        }}
                        placeholder="顺手记一句想法/复刻点（可选，自动带上当前时间码同步至 ClipPro）…"
                        className="flex-1 h-8 px-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px] text-[var(--cv-ink)] outline-none focus:border-amber-500"
                      />
                    </div>

                    <div className="flex items-center gap-3 text-[11.5px] text-[var(--cv-ink-2)] shrink-0">
                      {Boolean(item.music_meta?.local_audio_path || item.music_meta?.title) && (
                        <label className="inline-flex items-center gap-1 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={proIncludeMusic}
                            onChange={(e) => setProIncludeMusic(e.target.checked)}
                            className="accent-amber-500 cursor-pointer"
                          />
                          <span>同步音乐</span>
                        </label>
                      )}
                      {proRole === 'benchmark' && (
                        <label className="inline-flex items-center gap-1 cursor-pointer select-none" title="勾选后从普通知识库隐身，仅在 ClipPro 对标域展示">
                          <input
                            type="checkbox"
                            checked={proHideFromVault}
                            onChange={(e) => setProHideFromVault(e.target.checked)}
                            className="accent-amber-500 cursor-pointer"
                          />
                          <span>从知识库隐身</span>
                        </label>
                      )}
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={proSubmitting}
                        onClick={() => void handleSubmitSendToPro(false)}
                        className="h-8 px-3 text-[12px] bg-amber-500 hover:bg-amber-400 text-slate-950 border-0 font-semibold"
                      >
                        {proSubmitting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <span>送入 Pro</span>}
                      </Button>
                      <Button
                        size="sm"
                        variant="subtle"
                        disabled={proSubmitting}
                        onClick={() => void handleSubmitSendToPro(true)}
                        className="h-8 px-2.5 text-[11.5px]"
                      >
                        <span>送入并去 Pro ↗</span>
                      </Button>
                      {Boolean(localVideoSrc) && (
                        <Button
                          size="sm"
                          variant="subtle"
                          onClick={handleOpenFocusClipStudio}
                          className="h-8 px-2.5 text-[11.5px] border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300"
                        >
                          <Scissors className="w-3.5 h-3.5" />
                          <span>进入截取模式</span>
                        </Button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSendToProOpen(false)}
                        aria-label="收起入 Pro 条"
                        className="w-7 h-7 rounded-[7px] hover:bg-[var(--cv-hover)] flex items-center justify-center text-[var(--cv-ink-muted)] cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                )}

                {/* Dual-Pane Cinema Study Body OR Precision 2-Card Stacked Distill Mode (keeps <video> mounted at all times!) */}
                <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
                  <div
                    data-distill-stack={distillMode ? stackFront : 'off'}
                    data-portrait-adapted={portraitAdapted ? 'true' : 'false'}
                    className={cn(
                      'min-h-0 overflow-hidden',
                      distillMode
                        ? 'relative flex-1 lg:flex-none lg:w-[49%] bg-[var(--cv-inset)]/82'
                        : portraitAdapted
                          ? !isNoteOrArticle && (keyframes.length > 0 || Boolean(sheetUrl) || Boolean(localVideoSrc))
                            ? 'flex-1 grid grid-cols-1 lg:grid-cols-[minmax(440px,508px)_minmax(0,1fr)] xl:grid-cols-[minmax(468px,540px)_minmax(0,1fr)]'
                            : 'flex-1 grid grid-cols-1 lg:grid-cols-[minmax(360px,430px)_minmax(0,1fr)]'
                          : 'flex-1 grid grid-cols-1 lg:grid-cols-[minmax(0,1.46fr)_minmax(0,1fr)]'
                    )}
                  >
                    <ReadingVideoStage
                      item={item}
                      distillMode={distillMode}
                      stackFront={stackFront}
                      onSetStackFront={setStackFront}
                      isBasicFx={isBasicFx}
                      fxMode={fxMode}
                      isBenchmark={isBenchmark}
                      isNoteOrArticle={isNoteOrArticle}
                      localVideoSrc={localVideoSrc}
                      coverUrl={coverUrl}
                      sheetUrl={sheetUrl}
                      ambientBackdropSrc={ambientBackdropSrc}
                      keyframes={keyframes}
                      currentSlide={currentSlide}
                      slideIdx={slideIdx}
                      onSetSlideIdx={setSlideIdx}
                      activeFrameIdx={activeFrameIdx}
                      showSheetMode={showSheetMode}
                      onToggleSheetMode={() => setShowSheetMode((s) => !s)}
                      cachingVideo={cachingVideo}
                      onCacheVideoNow={() => void handleCacheVideoNow()}
                      isPlaying={isPlaying}
                      effectiveTimeSec={effectiveTimeSec}
                      totalDurationSec={totalDurationSec}
                      progressPct={progressPct}
                      bufferedPct={bufferedPct}
                      playbackRate={playbackRate}
                      rates={RATES}
                      muted={muted}
                      volume={volume}
                      hudBadge={hudBadge}
                      currentChapter={currentChapter}
                      currentLyric={currentLyric}
                      timelineMarkers={timelineMarkers}
                      parsedChapters={parsedChapters}
                      videoRef={videoRef}
                      frameRefs={frameRefs}
                      lastUiTimeUpdateAtRef={lastUiTimeUpdateAtRef}
                      lastSavedPlaybackAtRef={lastSavedPlaybackAtRef}
                      onSetMediaDuration={setMediaDuration}
                      onSetBufferedPct={setBufferedPct}
                      onSetCurrentTime={setCurrentTime}
                      onSetIsPlaying={setIsPlaying}
                      onTryResumePlayback={tryResumePlayback}
                      onTogglePlay={togglePlay}
                      onSeekToSeconds={seekToSeconds}
                      onStepMarker={stepMarker}
                      onToggleMute={toggleMute}
                      onApplyVolume={applyVolume}
                      onApplyRate={applyRate}
                      onSetLightboxFrame={setLightboxFrame}
                      onSetCoverFrame={(kf) => void handleSetCoverFrame(kf)}
                      onPatch={onPatch}
                      isPortraitVideo={false}
                      portraitAdaptEnabled={false}
                      portraitAdapted={false}
                      onMediaAspectDetected={handleMediaAspectDetected}
                      capturingFrame={capturingFrame}
                      reextractingFrames={reextractingFrames}
                      onCaptureKeyframe={() => void handleCaptureKeyframeHere()}
                      onReextractKeyframes={() => void handleReextractKeyframesHere()}
                      onRemoveKeyframe={(kf) => void handleRemoveKeyframeHere(kf)}
                      onOpenMusicTab={() => setActiveTab('music')}
                      sliceOpen={clipStudioOpen}
                      onToggleSliceOpen={handleOpenFocusClipStudio}
                    />

                    <ReadingCompanionDeck
                      item={item}
                      distillMode={distillMode}
                      stackFront={stackFront}
                      onSetStackFront={setStackFront}
                      isBasicFx={isBasicFx}
                      isBenchmark={isBenchmark}
                      pMeta={pMeta}
                      editMode={editMode}
                      editInitialForm={editInitialForm}
                      editForm={editForm}
                      editSection={editSection}
                      onEditSectionChange={setEditSection}
                      onEditFormChange={setEditForm}
                      rememberStyle={rememberStyle}
                      onRememberStyleChange={setRememberStyle}
                      savingEdit={savingEdit}
                      effectiveTimeSec={effectiveTimeSec}
                      onRequestSaveEdit={() => setConfirmSaveEditOpen(true)}
                      onRequestExitEdit={requestExitEdit}
                      onResetEditForm={() => setEditForm(editInitialForm)}
                      onOpenEditMode={openEditMode}
                      activeTab={activeTab}
                      onSetActiveTab={setActiveTab}
                      tabRefs={tabRefs}
                      chapterRefs={chapterRefs}
                      lyricRefs={lyricRefs}
                      parsedChapters={parsedChapters}
                      activeChapterIdx={activeChapterIdx}
                      currentChapter={currentChapter}
                      currentLyric={currentLyric}
                      transcriptLines={transcriptLines}
                      filteredTranscript={filteredTranscript}
                      activeTranscriptIdx={activeTranscriptIdx}
                      transcriptQuery={transcriptQuery}
                      onSetTranscriptQuery={setTranscriptQuery}
                      commentsCount={commentsCount}
                      doneSteps={doneSteps}
                      stepPct={stepPct}
                      copiedCoreIdea={copiedCoreIdea}
                      onCopyCoreIdea={() => void handleCopyCoreIdea()}
                      deconstructing={deconstructing}
                      onRunDeconstruct={() => void handleRunDeconstructHere()}
                      onCopyRemixPack={() => void handleCopyRemixPackHere()}
                      onRevealLocalAsset={() => void handleRevealLocalAssetHere()}
                      onMoveToVault={onMoveToVault}
                      onSeekToSeconds={seekToSeconds}
                      onToggleStep={handleToggleStep}
                      onJumpRelated={onJumpRelated}
                      notesDraft={notesDraft}
                      onNotesChange={handleNotesChange}
                      saveState={saveState}
                      autoFollow={autoFollow}
                      onToggleAutoFollow={() => setAutoFollow((v) => !v)}
                      onRequestDelete={() => setConfirmDeleteOpen(true)}
                      readerProfile={readerProfile}
                      hasLocalVideo={Boolean(localVideoSrc)}
                      extractingMusic={extractingMusic}
                      releasingMusic={releasingMusic}
                      onExtractMusic={() => void handleExtractMusicHere()}
                      onReleaseMusic={() => void handleReleaseMusicHere()}
                      onSaveMusicMeta={async (patch) => {
                        const base = item.music_meta || {
                          title: '',
                          author: '',
                          album: '',
                          music_id: '',
                          platform: item.platform,
                          source_kind: '',
                          is_original_sound: false,
                          duration_sec: 0,
                          cover_url: '',
                          local_audio_path: '',
                          audio_codec: '',
                          audio_bitrate_kbps: 0,
                          audio_size_bytes: 0,
                          bpm: 0,
                          beat_confidence: 0,
                          beat_markers_sec: [],
                          highlight_beats_sec: [],
                          energy_profile: [],
                          detected_via: '',
                          extracted_at: '',
                          compliance_note: '',
                        };
                        await onPatch(item.id, { music_meta: { ...base, ...patch } });
                      }}
                      onPauseVideo={() => {
                        videoRef.current?.pause();
                      }}
                      onOpenPersonalization={
                        onOpenPersonalization
                          ? () => {
                              onClose();
                              onOpenPersonalization();
                            }
                          : undefined
                      }
                    />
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
                        onNoteSaved={(saved) => {
                          void handleFlowAction('distillery', '#10B981', 'emerald');
                          return onDistilledNoteSaved?.(saved);
                        }}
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

                <ReadingKeyframeLightbox
                  frame={lightboxFrame}
                  contactSheetPath={item.contact_sheet_path}
                  onClose={() => setLightboxFrame(null)}
                  onSetCover={(fr) => void handleSetCoverFrame(fr)}
                />

                {Boolean(localVideoSrc) && !item.is_demo && (
                  <FragmentClipModal
                    open={clipStudioOpen}
                    item={item}
                    videoSrc={localVideoSrc}
                    initialTimeSec={effectiveTimeSec}
                    durationSec={totalDurationSec}
                    keyframes={keyframes}
                    onClose={() => setClipStudioOpen(false)}
                  />
                )}
              </MotionDialogShell>
            </Dialog.Content>
          </Dialog.Portal>
        )}
      </AnimatePresence>
    </Dialog.Root>
  );
}

import * as React from 'react';
import { AnimatePresence, motion, useIsPresent } from 'motion/react';
import {
  ArrowLeft,
  Check,
  Clapperboard,
  Clock,
  Copy,
  FileText,
  Film,
  Flame,
  FolderOpen,
  Layers,
  Link2,
  Loader2,
  MessageSquareQuote,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Scissors,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UserPlus,
  Users,
  Wand2,
  X,
  Zap,
} from 'lucide-react';
import { toast } from 'sonner';
import {
  api,
  type CompoundCandidates,
  type CompoundStudioOverview,
  type CreatorPersona,
  type DeconstructData,
  type IntegrationInfo,
  type VideoItem,
} from '@/lib/api';
import {
  cn,
  copyToClipboard,
  formatCompactNum,
  HOOK_TYPE_META,
  PLATFORM_META,
  safeMediaSrc,
  type VisualEffectsMode,
} from '@/lib/utils';
import { Button } from './ui/button';
import { AiEditingHandoffModal, type AiEditingContext } from './AduDirectorHandoffModal';
import type { CinemaParticleTrigger } from './CinemaParticleField';
import { useParticleSurface } from '@/lib/useParticleSurface';

interface CompoundStudioViewProps {
  fxMode?: VisualEffectsMode;
  onParticleTrigger?: (opts: CinemaParticleTrigger) => void;
  vaultRevision?: number;
  backgroundPaused?: boolean;
  integration?: IntegrationInfo | null;
  onExit: () => void;
  onOpenItem: (item: VideoItem, list: VideoItem[]) => void;
  onRefreshVault: () => Promise<void>;
}

const PHASE_COLOR_CLASS: Record<string, string> = {
  rose: 'bg-rose-500',
  amber: 'bg-amber-500',
  blue: 'bg-sky-500',
  violet: 'bg-violet-500',
  emerald: 'bg-emerald-500',
  cyan: 'bg-cyan-500',
};

const STUDIO_PLATFORMS = [
  { id: 'all', label: '全平台' },
  { id: 'douyin', label: '抖音' },
  { id: 'channels', label: '视频号' },
  { id: 'bilibili', label: 'B站' },
  { id: 'xiaohongshu', label: '小红书' },
  { id: 'kuaishou', label: '快手' },
  { id: 'youtube', label: 'YouTube' },
] as const;

const PLATFORM_COVER_BG: Record<string, string> = {
  douyin: 'from-slate-900 via-zinc-900 to-rose-950/80',
  channels: 'from-emerald-950 via-teal-950 to-slate-900',
  bilibili: 'from-sky-950 via-blue-950 to-slate-900',
  xiaohongshu: 'from-rose-950 via-red-950 to-slate-900',
  kuaishou: 'from-orange-950 via-amber-950 to-slate-900',
  youtube: 'from-red-950 via-neutral-900 to-slate-950',
};

function generateFormulaHookVariants(item: VideoItem, persona: CreatorPersona): string[] {
  const hookType = item.deconstruct?.hook_type || '反常识';
  const niche = persona.niche || item.benchmark_niche || item.category || '你所在的领域';
  const audience = persona.audience || '绝大多数同行/新手';
  const toneTail = persona.signature_cta ? `（收口可接：${persona.signature_cta}）` : '';

  switch (hookType) {
    case '数据冲击':
      return [
        `我实测了 10 套「${niche}」方案，90% 的${audience}都在第一步白白浪费了 3 倍时间，看这组真实对比——`,
        `同样做「${niche}」，为什么别人 10 分钟出成品、你熬 3 小时还没人看？关键就在前 3 秒这 1 个动作。`,
        `别猜了！把「${niche}」流程砍掉这 2 个多余步骤，效率直接拉高 2 倍，今天把完整模板直接给你。${toneTail}`,
      ];
    case '痛点直击':
      return [
        `做「${niche}」是不是总卡在这一步：越用心做、数据越差？先别急着改内容，问题出在结构上。`,
        `如果你也在为「${niche}」发愁，今天这 60 秒直接帮你避开 3 个最坑的弯路。`,
        `给所有${audience}提个醒：这一招不换掉，你再多努力 10 倍效果都上不去！${toneTail}`,
      ];
    case '悬念冲突':
      return [
        `很多人劝我千万别把「${niche}」这套底层做法讲出来，但我今天还是决定一口气摊开给你们看。`,
        `同样是普通人做「${niche}」，为什么这条能跑出 10 倍复利？看到第 3 步你就彻底懂了。`,
        `如果明天我从零重做「${niche}」，我绝对不会碰常规套路，而是先做这 3 件事——${toneTail}`,
      ];
    case '成果前置':
      return [
        `先直接看最终效果：这就是用这套「${niche}」复利结构跑出来的结果，下面 3 步带你原样复刻。`,
        `话不多说，先把「${niche}」现成成品摆出来——只需要 3 个固定节点，你今天就能照着做完。`,
        `直接交作业！这是我把对标爆款换血改写后的「${niche}」实测版本，拆解全过程都在这里。${toneTail}`,
      ];
    case '场景共鸣':
      return [
        `每次刷到「${niche}」干货都收藏吃灰？其实不是你懒，而是没人给你一套顺手就能套的骨架。`,
        `给正在做「${niche}」的${audience}录一条大实话：别再死磕灵感了，先把节奏跑通。`,
        `其实你离做出一条高完播「${niche}」作品，只差把开场这 15 个字换个说法。${toneTail}`,
      ];
    default:
      return [
        `千万别再用老办法做「${niche}」了！90% 的${audience}从开头第 2 秒就走偏了。`,
        `你以为「${niche}」拼的是设备/时长？错！真正拉开差距的其实是这 3 段节奏切换。`,
        `反常识真相：做「${niche}」越想面面俱到越没人看，只讲透这 1 个钩子反而爆了。${toneTail}`,
      ];
  }
}

export function CompoundStudioView({
  fxMode = 'smooth',
  onParticleTrigger,
  vaultRevision = 0,
  backgroundPaused = false,
  integration,
  onExit,
  onOpenItem,
  onRefreshVault,
}: CompoundStudioViewProps) {
  const [overview, setOverview] = React.useState<CompoundStudioOverview | null>(null);
  const [candidates, setCandidates] = React.useState<CompoundCandidates | null>(null);
  const [loading, setLoading] = React.useState(true);

  // Split workbench selection & right sub-view
  const [selectedVideoId, setSelectedVideoId] = React.useState<number | null>(null);
  const [rightMode, setRightMode] = React.useState<'anatomy' | 'hooks' | 'persona'>('anatomy');

  // Left feed filters (strictly benchmark-scoped)
  const [platFilter, setPlatFilter] = React.useState<string>('all');
  const [statusFilter, setStatusFilter] = React.useState<string>('all');
  const [authorFilter, setAuthorFilter] = React.useState<string>('all');
  const [query, setQuery] = React.useState('');

  // Focused Slide-Over Intake Modal (选视频 / 加对标博主 / 链接或视频号MP4直投)
  const [intakeOpen, setIntakeOpen] = React.useState(false);
  const [intakeTab, setIntakeTab] = React.useState<'vault' | 'creator' | 'ingest'>('vault');

  // Open AI Editing Tools Hub (Doubao/Codex, AduDirector, Remotion/FFmpeg, Jianying)
  const [aiEditingOpen, setAiEditingOpen] = React.useState(false);
  const [aiEditingCtx, setAiEditingCtx] = React.useState<AiEditingContext>({ kind: 'setup' });

  // Intake: Select Vault Videos
  const [vaultSearch, setVaultSearch] = React.useState('');
  const [pickedVaultIds, setPickedVaultIds] = React.useState<Set<number>>(new Set());
  const [movingVault, setMovingVault] = React.useState(false);

  // Intake: Add Benchmark Creator
  const [creatorPlat, setCreatorPlat] = React.useState('douyin');
  const [creatorInput, setCreatorInput] = React.useState('');
  const [creatorNiche, setCreatorNiche] = React.useState('');
  const [creatorMode, setCreatorMode] = React.useState<'now' | 'next'>('now');
  const [migrateExisting, setMigrateExisting] = React.useState(true);
  const [addingCreator, setAddingCreator] = React.useState(false);

  // Intake: Paste URL
  const [urlInput, setUrlInput] = React.useState('');
  const [urlTitle, setUrlTitle] = React.useState('');
  const [urlAuthor, setUrlAuthor] = React.useState('');
  const [urlNiche, setUrlNiche] = React.useState('');
  const [urlMode, setUrlMode] = React.useState<'now' | 'next'>('now');
  const [submittingUrl, setSubmittingUrl] = React.useState(false);

  // Intake: WeChat Channels / Local MP4 Upload
  const [uploadFile, setUploadFile] = React.useState<File | null>(null);
  const [uploadPlatform, setUploadPlatform] = React.useState('channels');
  const [uploadTitle, setUploadTitle] = React.useState('');
  const [uploadAuthor, setUploadAuthor] = React.useState('');
  const [uploadNiche, setUploadNiche] = React.useState('');
  const [uploadMode, setUploadMode] = React.useState<'now' | 'next'>('now');
  const [uploading, setUploading] = React.useState(false);
  const [dragOver, setDragOver] = React.useState(false);

  // Interactive Storyboard Remix Draft & Hook Variants for selected benchmark item
  const [remixBeats, setRemixBeats] = React.useState<Record<number, string>>({});
  const [savingRemix, setSavingRemix] = React.useState(false);
  const [generatedHooks, setGeneratedHooks] = React.useState<string[]>([]);
  const [busyVideoId, setBusyVideoId] = React.useState<number | null>(null);

  // Hooks wall filter & Persona editor
  const [hookWallFilter, setHookWallFilter] = React.useState<string>('all');
  const [personaDraft, setPersonaDraft] = React.useState<CreatorPersona>({
    account_name: '',
    niche: '',
    audience: '',
    tone: '',
    signature_cta: '',
    custom_rules: '',
  });
  const [savingPersona, setSavingPersona] = React.useState(false);

  const loadSeqRef = React.useRef(0);
  const personaDirtyRef = React.useRef(false);
  const lastSyncedRevRef = React.useRef(vaultRevision);

  const loadAll = React.useCallback(async () => {
    const seq = ++loadSeqRef.current;
    try {
      const [ov, cand] = await Promise.all([
        api.getCompoundOverview({
          platform: platFilter,
          deconstruct_status: statusFilter,
          author: authorFilter,
          q: query,
        }),
        api.getCompoundCandidates(),
      ]);
      if (seq !== loadSeqRef.current) return;
      setOverview(ov);
      setCandidates(cand);
      if (ov.persona && !personaDirtyRef.current) setPersonaDraft(ov.persona);
    } catch (err) {
      if (seq === loadSeqRef.current) {
        toast.error(err instanceof Error ? err.message : '加载复利工作站失败');
      }
    } finally {
      if (seq === loadSeqRef.current) setLoading(false);
    }
  }, [platFilter, statusFilter, authorFilter, query]);

  React.useEffect(() => {
    const t = window.setTimeout(() => {
      void loadAll();
    }, query ? 140 : 0);
    return () => window.clearTimeout(t);
  }, [loadAll, query]);

  const isPresent = useIsPresent();
  const { shellRef, requestCloseWithParticles, surfaceVariants } = useParticleSurface<HTMLDivElement>({
    open: true,
    originKey: 'compound-studio',
    targetKey: 'benchmark',
    fxMode,
    onParticleTrigger,
    radius: 0,
    layout: 'zone',
    accentHex: '#F59E0B',
  });

  const handleExitWithMotion = React.useCallback(() => {
    requestCloseWithParticles(onExit);
  }, [requestCloseWithParticles, onExit]);

  // Silent refresh on global vault updates (delete / move / edit / SSE)
  React.useEffect(() => {
    if (vaultRevision === lastSyncedRevRef.current) return;
    lastSyncedRevRef.current = vaultRevision;
    void loadAll();
  }, [vaultRevision, loadAll]);

  // Auto-poll when active deconstruct jobs are running (paused while tab/window is hidden)
  React.useEffect(() => {
    const activeJobs = (overview?.tasks || []).some((t) => t.status === 'running') ||
      (overview?.items || []).some((it) => it.deconstruct_status === 'running');
    if (!activeJobs) return;
    const iv = window.setInterval(() => {
      if (document.hidden) return;
      void loadAll();
    }, 2800);
    return () => window.clearInterval(iv);
  }, [overview?.tasks, overview?.items, loadAll]);

  const items = overview?.items ?? [];
  const creators = overview?.creators ?? [];
  const tasks = overview?.tasks ?? [];
  const hooks = overview?.hooks_library ?? [];
  const filteredHooks = hookWallFilter === 'all' ? hooks : hooks.filter((h) => h.hook_type === hookWallFilter);
  const topics = overview?.comment_topics_pool ?? [];
  const stats = overview?.stats ?? {
    creators_count: 0,
    videos_count: 0,
    deconstructed_count: 0,
    queued_now_count: 0,
    queued_next_count: 0,
    pending_tasks_count: 0,
  };

  // Auto-select first benchmark video when list loads or selection disappears
  const selectedItem = React.useMemo(() => {
    if (!items.length) return null;
    if (selectedVideoId !== null) {
      const hit = items.find((x) => x.id === selectedVideoId);
      if (hit) return hit;
    }
    return items[0];
  }, [items, selectedVideoId]);

  // Gentle Escape exit & J/K benchmark stepping when no modal or input is focused
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isPresent || backgroundPaused || aiEditingOpen) return;
      if (e.key === 'Escape') {
        if (intakeOpen) {
          e.preventDefault();
          setIntakeOpen(false);
          return;
        }
        const tag = (document.activeElement as HTMLElement | null)?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
        e.preventDefault();
        handleExitWithMotion();
        return;
      }
      if (intakeOpen || rightMode !== 'anatomy' || !items.length) return;
      const tag = (document.activeElement as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'j' || e.key === 'J' || e.key === 'k' || e.key === 'K') {
        const idx = Math.max(0, items.findIndex((x) => x.id === selectedItem?.id));
        const nextIdx = e.key === 'j' || e.key === 'J'
          ? Math.min(items.length - 1, idx + 1)
          : Math.max(0, idx - 1);
        if (nextIdx !== idx && items[nextIdx]) {
          e.preventDefault();
          setSelectedVideoId(items[nextIdx].id);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isPresent, backgroundPaused, intakeOpen, aiEditingOpen, handleExitWithMotion, rightMode, items, selectedItem?.id]);

  // Sync editable remix beat drafts when selected video changes
  React.useEffect(() => {
    setGeneratedHooks([]);
    if (!selectedItem) {
      setRemixBeats({});
      return;
    }
    const segs = selectedItem.deconstruct?.pacing_segments || [];
    const sb = selectedItem.deconstruct?.storyboard || [];
    const nextMap: Record<number, string> = {};
    segs.forEach((seg, idx) => {
      const savedScript = sb[idx]?.script || '';
      // Leave blank placeholder unless user already wrote a custom adaptation (skip default boilerplate prefix)
      nextMap[idx] = savedScript.startsWith('【复用骨架】') ? '' : savedScript;
    });
    setRemixBeats(nextMap);
  }, [selectedItem?.id, selectedItem?.deconstruct?.deconstructed_at]);

  const filteredVaultVideos = React.useMemo(() => {
    const list = candidates?.vault_videos ?? [];
    const q = vaultSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (v) =>
        v.title.toLowerCase().includes(q) ||
        v.author.toLowerCase().includes(q) ||
        v.platform.toLowerCase().includes(q)
    );
  }, [candidates?.vault_videos, vaultSearch]);

  const openIntake = (tab: 'vault' | 'creator' | 'ingest' = 'vault') => {
    setIntakeTab(tab);
    setIntakeOpen(true);
  };

  // Actions
  const handleAddBenchmarkCreator = async (e?: React.FormEvent, preset?: { platform: string; nickname: string; sec_uid?: string; avatar_url?: string }) => {
    if (e) e.preventDefault();
    const raw = preset ? preset.nickname : creatorInput.trim();
    if (!raw) {
      toast.info('请输入对标博主昵称或主页链接');
      return;
    }
    setAddingCreator(true);
    try {
      const isUrl = /^https?:\/\//i.test(raw);
      const res = await api.addBenchmarkCreator({
        platform: preset?.platform || creatorPlat,
        nickname: isUrl ? undefined : raw,
        profile_url: isUrl ? raw : undefined,
        sec_uid: preset?.sec_uid,
        niche: creatorNiche.trim(),
        benchmark_schedule: creatorMode,
        migrate_existing_videos: migrateExisting,
      });
      toast.success(
        creatorMode === 'now'
          ? `已将 @${res.creator.nickname} 设为对标博主并隔离出主库，正在拆解！`
          : `已将 @${res.creator.nickname} 设为对标博主并隔离出主库，已排入下次穿透一起拆解`
      );
      if (!preset) {
        setCreatorInput('');
        setCreatorNiche('');
      }
      setIntakeOpen(false);
      await Promise.all([loadAll(), onRefreshVault()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '添加对标博主失败');
    } finally {
      setAddingCreator(false);
    }
  };

  const handleRemoveBenchmarkCreator = async (id: number, nickname: string, restore: boolean) => {
    try {
      await api.removeBenchmarkCreator(id, restore);
      if (authorFilter.toLowerCase() === nickname.toLowerCase()) setAuthorFilter('all');
      toast.success(restore ? `已移除对标博主 @${nickname}，并将其视频移回主库` : `已移除对标博主 @${nickname}`);
      await Promise.all([loadAll(), onRefreshVault()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '移除失败');
    }
  };

  const handleMovePickedVaultVideos = async (mode: 'now' | 'next') => {
    const ids = [...pickedVaultIds];
    if (!ids.length) {
      toast.info('请先勾选至少 1 条普通库视频');
      return;
    }
    setMovingVault(true);
    try {
      const res = await api.moveVideosWorkspace({ ids, scope: 'benchmark', mode });
      setPickedVaultIds(new Set());
      setIntakeOpen(false);
      if (res.items?.[0]?.id) setSelectedVideoId(res.items[0].id);
      setRightMode('anatomy');
      toast.success(
        mode === 'now'
          ? `已划入 ${res.moved_count} 条视频并启动一键拆解（已从主库与重点博主区隐身）`
          : `已划入 ${res.moved_count} 条视频至下次穿透拆解队列（已从主库与重点博主区隐身）`
      );
      await Promise.all([loadAll(), onRefreshVault()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '划入失败');
    } finally {
      setMovingVault(false);
    }
  };

  const handleRestoreToVault = async (video: VideoItem) => {
    setBusyVideoId(video.id);
    try {
      await api.moveVideosWorkspace({ ids: [video.id], scope: 'vault' });
      toast.success(`已将《${video.title.slice(0, 18)}》移回普通知识库`);
      await Promise.all([loadAll(), onRefreshVault()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '移回普通库失败');
    } finally {
      setBusyVideoId(null);
    }
  };

  const handleDeconstructNow = async (video: VideoItem) => {
    setBusyVideoId(video.id);
    try {
      const res = await api.deconstructVideo(video.id, { mode: 'now' });
      toast.success(
        res.instant
          ? `已完成《${video.title.slice(0, 16)}》结构化爆款拆解`
          : `正在后台拉取音画并深度拆解《${video.title.slice(0, 16)}》...`
      );
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '启动拆解失败');
    } finally {
      setBusyVideoId(null);
    }
  };

  const handleRevealLocalPath = async (video: VideoItem, copyOnly = false) => {
    try {
      const pack = await api.getRemixPack(video.id);
      const target = pack.local_video_abs || pack.keyframe_dir_abs || pack.cover_abs;
      if (!target) {
        toast.info('该视频尚未缓存本地 MP4/关键帧，可点「双栏看原片 → 缓存视频」或让 Agent 补拉');
        return;
      }
      if (copyOnly) {
        await copyToClipboard(target);
        toast.success(`已复制本地素材精确位置：${target}`);
        return;
      }
      const desktop = (window as unknown as { clipvaultDesktop?: { revealPath?: (p: string) => Promise<boolean> } }).clipvaultDesktop;
      if (desktop?.revealPath && (await desktop.revealPath(target))) {
        toast.success('已在资源管理器中打开本地视频/关键帧所在文件夹');
      } else {
        await copyToClipboard(target);
        toast.success(`已复制本地素材精确位置：${target}`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '获取本地素材位置失败');
    }
  };

  const handleCopyRemixPack = async (video: VideoItem) => {
    try {
      const pack = await api.getRemixPack(video.id);
      await copyToClipboard(pack.markdown);
      toast.success('已复制完整复刻素材包（含本机原片/关键帧绝对路径 + 节奏骨架 + 你的人设）');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '复制素材包失败');
    }
  };

  const handleOpenAiEditingHub = (video?: VideoItem | null) => {
    if (video) {
      setAiEditingCtx({ kind: 'compound', videoId: video.id, title: video.title });
    } else {
      setAiEditingCtx({ kind: 'setup' });
    }
    setAiEditingOpen(true);
  };

  const handleOpenExternalUrl = (url: string) => {
    const desktop = (window as unknown as { clipvaultDesktop?: { openExternal?: (u: string) => void } }).clipvaultDesktop;
    if (desktop?.openExternal) desktop.openExternal(url);
    else window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleCopySingleAgentRewrite = async (video: VideoItem) => {
    const pack = await api.getRemixPack(video.id).catch(() => null);
    const cli = integration?.pipeline_cli || 'node src/server/pipeline.mjs';
    const prompt = [
      `请作为我的短视频编导，帮我深度拆解并结合我的人设换血改写 ClipVault 复利工作站中的这条对标视频：`,
      `- 视频 ID：${video.id}（${PLATFORM_META[video.platform]?.label || video.platform} · @${video.author || '未知'} · 《${video.title}》）`,
      pack?.local_video_abs ? `- 本机原片存放路径：${pack.local_video_abs}` : '',
      pack?.keyframe_dir_abs ? `- 本机关键帧目录：${pack.keyframe_dir_abs}` : '',
      personaDraft.account_name || personaDraft.niche
        ? `- 我的账号人设：${personaDraft.account_name || '未命名'}｜赛道：${personaDraft.niche || '通用'}｜受众：${personaDraft.audience || '泛受众'}｜语气：${personaDraft.tone || '自然大白话'}｜收口：${personaDraft.signature_cta || '引导收藏评论'}`
        : '',
      `请先通过 MCP clipvault_get_video(id=${video.id})（或 clipvault_compound_list）读完完整逐字稿、关键帧和热评：`,
      `1. 用大白话告诉我它为什么能火（黄金 3 秒钩子 + 节奏转折点 + 评论区真实痛点）；`,
      `2. 保留它的爆款节奏骨架，按我的人设完全换血写出 1 版可直接对着提词器开拍的口播分镜脚本（含镜头画面建议 + 3 个备选开头钩子）；`,
      `3. 把更新后的结构化拆解写回 ClipVault：MCP clipvault_compound_commit(id=${video.id}, deconstruct={...})（或 node "${cli}" compound-commit），严格保持在复利工作站隔离域，绝不混入主库。`,
    ]
      .filter(Boolean)
      .join('\n');
    await copyToClipboard(prompt);
    toast.success('已复制专属「让 Agent 深度换血改写」指令，直接发给豆包 / Codex / Claude 即可！');
  };

  const handleCopyAllAgentDeconstruct = async () => {
    const cli = integration?.pipeline_cli || 'node src/server/pipeline.mjs';
    const prompt = [
      '请帮我处理 ClipVault「复利视频工作站」里的待拆解对标视频与对标博主：',
      `1. 调用 MCP clipvault_compound_list（或 node "${cli}" compound-list）读取所有待拆解队列（queued_now / queued_next）与我的创作者人设。`,
      '2. 【严格域隔离铁律】复利工作站的对标博主与对标视频严禁混入主知识库或重点博主专区，必须保持 workspace_scope="benchmark"。',
      '3. 对每条待拆解视频结合逐字稿、关键帧与评论热评，输出黄金 3 秒钩子、带时间码叙事节奏段、爆款成因、评论衍生选题及结合我的人设改写的复刻分镜脚本。',
      `4. 通过 MCP clipvault_compound_commit（或 node "${cli}" compound-commit <file.json>）写回复利工作站，并用大白话告诉我下期最值得拍的 1 个选题。`,
    ].join('\n');
    await copyToClipboard(prompt);
    toast.success('已复制复利工作站全队列 Agent 拆解指令！');
  };

  const handleSaveRemixStoryboard = async () => {
    if (!selectedItem?.deconstruct) return;
    setSavingRemix(true);
    try {
      const segs = selectedItem.deconstruct.pacing_segments || [];
      const prevSb = selectedItem.deconstruct.storyboard || [];
      const nextStoryboard = segs.map((seg, idx) => ({
        time: `${seg.start}-${seg.end}`,
        shot: prevSb[idx]?.shot || seg.phase,
        visual: prevSb[idx]?.visual || seg.summary,
        script: (remixBeats[idx] || '').trim() || `【复用骨架】${seg.summary}`,
        sfx: prevSb[idx]?.sfx || '',
      }));
      const nextDeconstruct: DeconstructData = {
        ...selectedItem.deconstruct,
        storyboard: nextStoryboard,
      };
      await api.deconstructVideo(selectedItem.id, { deconstruct: nextDeconstruct });
      toast.success('已保存你的分镜改写脚本，下次打开与复制复刻包自动生效');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存改写脚本失败');
    } finally {
      setSavingRemix(false);
    }
  };

  const handleCopyTeleprompter = async () => {
    if (!selectedItem?.deconstruct) return;
    const segs = selectedItem.deconstruct.pacing_segments || [];
    const lines = [
      `# 提词器口播稿 · 复刻《${selectedItem.title}》`,
      '',
      ...segs.map((seg, idx) => {
        const draft = (remixBeats[idx] || '').trim();
        return `【${seg.start}-${seg.end} ${seg.phase}】\n${draft || `（参考原片节奏：${seg.summary}）`}`;
      }),
    ];
    await copyToClipboard(lines.join('\n\n'));
    toast.success('已复制提词器分段口播稿！');
  };

  const handleAddUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    const u = urlInput.trim();
    if (!u) {
      toast.info('请粘贴任意 6 平台视频链接');
      return;
    }
    setSubmittingUrl(true);
    try {
      const res = await api.addBenchmarkUrl({
        url: u,
        title: urlTitle.trim() || undefined,
        author: urlAuthor.trim() || undefined,
        benchmark_niche: urlNiche.trim() || undefined,
        mode: urlMode,
      });
      toast.success(
        urlMode === 'now'
          ? '已直入复利工作站并启动本地拉取与一键拆解（绝不混入普通库）'
          : '已直入复利工作站并排入下次穿透一起拆解'
      );
      setUrlInput('');
      setUrlTitle('');
      setUrlAuthor('');
      setIntakeOpen(false);
      if (res.item?.id) setSelectedVideoId(res.item.id);
      await Promise.all([loadAll(), onRefreshVault()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '添加链接失败');
    } finally {
      setSubmittingUrl(false);
    }
  };

  const handleUploadChannelsMp4 = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile) {
      toast.info('请先选择或拖入微信视频号 / 本地 MP4 视频文件');
      return;
    }
    setUploading(true);
    try {
      const res = await api.uploadChannelsVideo(uploadFile, {
        platform: uploadPlatform,
        title: uploadTitle.trim() || undefined,
        author: uploadAuthor.trim() || undefined,
        niche: uploadNiche.trim() || undefined,
        workspace_scope: 'benchmark',
        mode: uploadMode,
      });
      toast.success(
        uploadMode === 'now'
          ? '视频已零风控导入复利工作站，正在精压、转写抽帧并执行一键拆解...'
          : '视频已零风控导入复利工作站并排入下次穿透拆解队列'
      );
      setUploadFile(null);
      setUploadTitle('');
      setUploadAuthor('');
      setIntakeOpen(false);
      if (res.item?.id) setSelectedVideoId(res.item.id);
      await Promise.all([loadAll(), onRefreshVault()]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '上传导入失败');
    } finally {
      setUploading(false);
    }
  };

  const handleSavePersona = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPersona(true);
    try {
      const res = await api.saveCreatorPersona(personaDraft);
      setPersonaDraft(res.persona);
      personaDirtyRef.current = false;
      toast.success('已保存你的创作者人设档案，后续生成钩子与复制复刻包将自动带入');
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSavingPersona(false);
    }
  };

  return (
    <motion.div
      ref={shellRef}
      key="cv-compound-studio"
      variants={surfaceVariants}
      initial="hidden"
      animate="visible"
      exit="exit"
      className={cn(
        'fixed inset-0 z-40 flex flex-col bg-[var(--cv-bg)] text-[var(--cv-ink)] overflow-hidden',
        !isPresent && 'pointer-events-none'
      )}
      data-compound-studio="open"
    >
      {/* 1. Sleek Unified Single-Row Studio Header */}
      <header className="h-[56px] px-4 sm:px-5 border-b border-[var(--cv-border)] bg-[var(--cv-topbar)] flex items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <Button size="sm" variant="subtle" onClick={handleExitWithMotion} className="shrink-0">
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>返回普通库</span>
          </Button>
          <div className="h-4 w-px bg-[var(--cv-border)] shrink-0" />
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center justify-center w-7 h-7 rounded-[8px] bg-gradient-to-br from-amber-500 to-fuchsia-600 text-white shadow-xs shrink-0">
              <Flame className="w-4 h-4" />
            </span>
            <h1 className="font-editorial text-[15.5px] font-bold m-0 truncate">复利视频工作站</h1>
            <span className="hidden md:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-semibold border border-amber-500/35 bg-amber-500/12 text-amber-700 dark:text-amber-300 shrink-0">
              <ShieldCheck className="w-3 h-3" />
              独立对标域
            </span>
            <span className="hidden xl:inline-flex font-mono-num text-[11px] text-[var(--cv-ink-muted)] shrink-0">
              已拆 {stats.deconstructed_count}/{stats.videos_count}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex items-center gap-0.5 p-0.5 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-inset)] shrink-0">
            {[
              { id: 'anatomy', label: '解剖与复刻', icon: Flame },
              { id: 'hooks', label: `钩子库 (${hooks.length})`, icon: Sparkles },
              { id: 'persona', label: `人设与队列${stats.pending_tasks_count > 0 ? ` (${stats.pending_tasks_count})` : ''}`, icon: Users },
            ].map((m) => {
              const Icon = m.icon;
              const active = rightMode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setRightMode(m.id as 'anatomy' | 'hooks' | 'persona')}
                  className={cn(
                    'inline-flex items-center gap-1 px-2.5 py-1 rounded-[7px] text-[11.5px] font-semibold transition-all cursor-pointer whitespace-nowrap',
                    active
                      ? 'bg-[var(--cv-surface-elevated)] text-[var(--cv-ink)] shadow-xs border border-[var(--cv-border)]'
                      : 'text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)] border border-transparent'
                  )}
                >
                  <Icon className="w-3 h-3" />
                  <span>{m.label}</span>
                </button>
              );
            })}
          </div>
          <Button size="sm" variant="primary" onClick={() => openIntake('vault')}>
            <Plus className="w-3.5 h-3.5" />
            <span>选对标 / 投视频</span>
          </Button>
        </div>
      </header>

      {/* 2. Main Studio Body: Launchpad (if 0 total items) OR Left Primary Focus + Right Multi-Panel Rail */}
      {loading ? (
        <div className="flex-1 flex items-center justify-center gap-2 text-[13px] text-[var(--cv-ink-muted)]">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>正在载入复利视频工作站...</span>
        </div>
      ) : stats.videos_count === 0 && rightMode === 'anatomy' ? (
        /* Inspiring Zero-State Launchpad (Shown when user first opens Compound Studio!) */
        <div className="flex-1 overflow-y-auto cv-scroller p-6 flex items-center justify-center">
          <div className="max-w-[780px] w-full cv-card-surface rounded-[22px] p-8 space-y-6 text-center">
            <div className="w-13 h-13 rounded-2xl bg-gradient-to-br from-amber-500 to-fuchsia-600 text-white flex items-center justify-center mx-auto shadow-md">
              <Flame className="w-6 h-6" />
            </div>
            <div className="space-y-2">
              <h2 className="font-editorial text-[22px] font-bold m-0">
                把刷到的爆款，沉淀成你的可复刻内容复利库
              </h2>
              <p className="text-[13.5px] text-[var(--cv-ink-2)] max-w-[560px] mx-auto m-0 leading-relaxed">
                这里与主知识库及重点关注博主专区<strong>彻底隔离</strong>。选进来的对标博主与视频只在工作站里深度解剖，绝不弄乱你日常看的收藏。
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left">
              <div className="p-4 rounded-[14px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-1.5">
                <span className="font-mono-num text-[11px] font-bold text-amber-600 dark:text-amber-400">STEP 01</span>
                <div className="font-bold text-[13.5px]">选对标博主 / 挑爆款片</div>
                <p className="text-[12px] text-[var(--cv-ink-muted)] m-0 leading-relaxed">
                  从主库一键勾选，或贴入抖音 / 视频号 MP4 / B站 / 小红书 / 快手 / YouTube 链接。
                </p>
              </div>
              <div className="p-4 rounded-[14px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-1.5">
                <span className="font-mono-num text-[11px] font-bold text-fuchsia-600 dark:text-fuchsia-400">STEP 02</span>
                <div className="font-bold text-[13.5px]">立刻拆解 / 下次顺便拆</div>
                <p className="text-[12px] text-[var(--cv-ink-muted)] m-0 leading-relaxed">
                  急着拍就「现在一键拆解」秒出钩子与节奏；不急就丢给 Agent 下次定时穿透一起拆完。
                </p>
              </div>
              <div className="p-4 rounded-[14px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-1.5">
                <span className="font-mono-num text-[11px] font-bold text-emerald-600 dark:text-emerald-400">STEP 03</span>
                <div className="font-bold text-[13.5px]">对照改写 · 一键开剪</div>
                <p className="text-[12px] text-[var(--cv-ink-muted)] m-0 leading-relaxed">
                  套公式一键生 3 条替代钩子、分镜对照改写提词稿，支持一键打开原片与关键帧本机位置直接拖剪映。
                </p>
              </div>
            </div>

            <div className="flex items-center justify-center gap-2.5 flex-wrap pt-1">
              <Button variant="primary" onClick={() => openIntake('vault')}>
                <Zap className="w-4 h-4" />
                <span>从主库选片拆解（{candidates?.vault_videos.length || 0} 条可选）</span>
              </Button>
              <Button variant="subtle" onClick={() => openIntake('creator')}>
                <UserPlus className="w-4 h-4" />
                <span>添加对标博主</span>
              </Button>
              <Button variant="subtle" onClick={() => openIntake('ingest')}>
                <Upload className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>微信视频号 MP4 / 链接直投</span>
              </Button>
            </div>
          </div>
        </div>
      ) : (
        /* Unified Left Primary Focus + Right Multi-Panel Rail */
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_360px] xl:grid-cols-[minmax(0,1fr)_390px] overflow-hidden">
          {/* LEFT PRIMARY CANVAS: Real-Time Anatomy & 1-Click Remix Studio / Hooks Wall / Persona */}
          <section className="flex flex-col min-h-0 overflow-hidden bg-[var(--cv-bg)]">
            {rightMode === 'anatomy' && selectedItem && (
              <>
                {/* Clean Sticky Focus Bar (only core play/re-run/restore controls; tool cluster lives in right rail!) */}
                <div className="px-5 py-3 border-b border-[var(--cv-border)] bg-[var(--cv-surface)] flex items-center justify-between gap-3 shrink-0">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    {(() => {
                      const focusCover = safeMediaSrc(selectedItem.cover_url || selectedItem.keyframes?.[0]?.src || '');
                      return (
                        <button
                          type="button"
                          onClick={() => onOpenItem(selectedItem, items)}
                          title="打开双栏放映室看原片"
                          className={cn(
                            'group relative w-[72px] h-[46px] rounded-[8px] overflow-hidden shrink-0 bg-gradient-to-br flex items-center justify-center cursor-pointer border border-[var(--cv-border)]',
                            PLATFORM_COVER_BG[selectedItem.platform] || PLATFORM_COVER_BG.douyin
                          )}
                        >
                          {focusCover ? (
                            <img src={focusCover} alt="" className="w-full h-full object-cover" />
                          ) : (
                            <Play className="w-4 h-4 text-white/85" />
                          )}
                          <span className="absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                            <Play className="w-4 h-4 text-white fill-white" />
                          </span>
                        </button>
                      );
                    })()}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 shrink-0">
                          {PLATFORM_META[selectedItem.platform]?.short || selectedItem.platform}
                        </span>
                        <h2 className="font-editorial text-[15.5px] font-bold text-[var(--cv-ink)] truncate m-0">
                          {selectedItem.title}
                        </h2>
                      </div>
                      <div className="text-[11.5px] text-[var(--cv-ink-muted)] mt-0.5 flex items-center gap-2 flex-wrap truncate">
                        <span>{selectedItem.author ? `@${selectedItem.author}` : '未标博主'}</span>
                        {selectedItem.duration && <span>· {selectedItem.duration}</span>}
                        {selectedItem.digg_count > 0 && <span>· ♥ {formatCompactNum(selectedItem.digg_count)}</span>}
                        {selectedItem.local_video_path ? (
                          <span className="text-emerald-600 dark:text-emerald-400 font-medium">· ● 本地原片就绪</span>
                        ) : (
                          <span>· 待缓存 MP4</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <Button size="sm" variant="primary" onClick={() => onOpenItem(selectedItem, items)}>
                      <Play className="w-3.5 h-3.5" />
                      <span>双栏看原片</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busyVideoId === selectedItem.id}
                      onClick={() => void handleDeconstructNow(selectedItem)}
                      title="重新运行本机拆解"
                    >
                      {busyVideoId === selectedItem.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Zap className="w-3.5 h-3.5 text-amber-500" />}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busyVideoId === selectedItem.id}
                      onClick={() => void handleRestoreToVault(selectedItem)}
                      title="移回普通知识库（退出隔离）"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                    </Button>
                  </div>
                </div>

                {/* Scrollable Anatomy + Editable Storyboard Remix Studio */}
                <div className="flex-1 overflow-y-auto cv-scroller p-5 space-y-5">
                  {selectedItem.deconstruct ? (
                    <>
                      {/* A. Golden 3s Hook Lab + 1-Click 3-Variant Generator */}
                      <section className="cv-card-surface rounded-[16px] p-4 space-y-3">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2">
                            <Sparkles className="w-4 h-4 text-amber-500" />
                            <h3 className="text-[13.5px] font-bold m-0">一、黄金 3 秒钩子公式 & 现场套用生成</h3>
                            {selectedItem.deconstruct.hook_type && (
                              <span
                                className="px-2 py-0.5 rounded-full text-[11px] font-bold"
                                style={{
                                  color: HOOK_TYPE_META[selectedItem.deconstruct.hook_type]?.color || 'var(--cv-accent)',
                                  backgroundColor: HOOK_TYPE_META[selectedItem.deconstruct.hook_type]?.bg || 'var(--cv-accent-soft)',
                                }}
                              >
                                {selectedItem.deconstruct.hook_type}
                              </span>
                            )}
                          </div>
                          <Button
                            size="sm"
                            variant="subtle"
                            onClick={() => {
                              const vars = generateFormulaHookVariants(selectedItem, personaDraft);
                              setGeneratedHooks(vars);
                              toast.success('已按此片钩子公式 + 你的赛道人设生成 3 条改写开头');
                            }}
                          >
                            <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                            <span>一键生成 3 条我的改写钩子</span>
                          </Button>
                        </div>

                        <div className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-1.5">
                          <div className="text-[14.5px] font-semibold text-[var(--cv-ink)] leading-relaxed">
                            “{selectedItem.deconstruct.hook_line || selectedItem.tldr}”
                          </div>
                          {selectedItem.deconstruct.hook_why && (
                            <p className="text-[12px] text-[var(--cv-ink-2)] m-0 leading-relaxed">
                              <strong>留存原理：</strong>{selectedItem.deconstruct.hook_why}
                            </p>
                          )}
                        </div>

                        {generatedHooks.length > 0 && (
                          <div className="space-y-2 pt-1">
                            <div className="text-[11.5px] font-semibold text-[var(--cv-accent)]">
                              ✦ 为你生成的 3 个备选开场钩子（点击一键复制或直接填入下方第 1 段分镜）：
                            </div>
                            <div className="grid grid-cols-1 gap-2">
                              {generatedHooks.map((gh, idx) => (
                                <div
                                  key={idx}
                                  className="p-2.5 rounded-[10px] border border-[var(--cv-accent)]/30 bg-[var(--cv-accent-soft)]/35 flex items-start justify-between gap-3"
                                >
                                  <span className="text-[12.5px] text-[var(--cv-ink)] leading-relaxed">
                                    <strong className="text-[var(--cv-accent)] mr-1">方案 {idx + 1}：</strong>
                                    {gh}
                                  </span>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setRemixBeats((prev) => ({ ...prev, 0: gh }));
                                        toast.success('已填入下方第 1 段「我的复刻改写」');
                                      }}
                                      className="px-2 py-1 rounded-md text-[11px] font-semibold bg-[var(--cv-surface)] border border-[var(--cv-border)] text-[var(--cv-accent)] hover:border-[var(--cv-accent)] cursor-pointer"
                                    >
                                      填入分镜
                                    </button>
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        await copyToClipboard(gh);
                                        toast.success('已复制开场钩子');
                                      }}
                                      className="px-2 py-1 rounded-md text-[11px] bg-[var(--cv-surface)] border border-[var(--cv-border)] text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)] cursor-pointer"
                                    >
                                      复制
                                    </button>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </section>

                      {/* B. Visual Side-by-Side Storyboard Remix Table (Original Beat + Keyframe <-> Editable My Adaptation) */}
                      <section className="cv-card-surface rounded-[16px] p-4 space-y-3">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-2">
                            <Film className="w-4 h-4 text-[var(--cv-accent)]" />
                            <h3 className="text-[13.5px] font-bold m-0">二、分镜节奏对照 & 我的复刻改写台</h3>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Button size="sm" variant="subtle" onClick={() => void handleCopyTeleprompter()}>
                              <Copy className="w-3.5 h-3.5" />
                              <span>复制提词器稿</span>
                            </Button>
                            <Button size="sm" variant="primary" disabled={savingRemix} onClick={() => void handleSaveRemixStoryboard()}>
                              <Save className="w-3.5 h-3.5" />
                              <span>{savingRemix ? '保存中...' : '保存改写脚本'}</span>
                            </Button>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 h-2 rounded-full overflow-hidden mb-2">
                          {(selectedItem.deconstruct.pacing_segments || []).map((seg, idx) => (
                            <div
                              key={idx}
                              className={cn('h-full flex-1 rounded-full', PHASE_COLOR_CLASS[seg.color] || 'bg-amber-500')}
                              title={`${seg.phase} (${seg.start}–${seg.end})`}
                            />
                          ))}
                        </div>

                        <div className="space-y-2.5">
                          {(selectedItem.deconstruct.pacing_segments || []).map((seg, idx) => {
                            const kfs = selectedItem.keyframes || [];
                            const kf = kfs.length > 0 ? kfs[Math.min(idx, kfs.length - 1)] : null;
                            const kfSrc = kf ? safeMediaSrc(kf.src) : '';
                            return (
                              <div
                                key={idx}
                                className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 p-3 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)]"
                              >
                                {/* Left: Original Beat + Keyframe */}
                                <div className="flex items-start gap-2.5 min-w-0">
                                  <div className={cn('w-1.5 self-stretch rounded-full shrink-0', PHASE_COLOR_CLASS[seg.color] || 'bg-amber-500')} />
                                  {kfSrc && (
                                    <img
                                      src={kfSrc}
                                      alt={seg.phase}
                                      className="w-[74px] h-[52px] rounded-[7px] object-cover border border-[var(--cv-border)] shrink-0"
                                    />
                                  )}
                                  <div className="min-w-0 flex-1 space-y-1">
                                    <div className="flex items-center gap-2 flex-wrap">
                                      <span className="font-mono-num text-[11px] font-bold text-[var(--cv-accent)]">
                                        {seg.start} – {seg.end}
                                      </span>
                                      <span className="text-[12.5px] font-bold text-[var(--cv-ink)]">{seg.phase}</span>
                                    </div>
                                    <p className="text-[12px] text-[var(--cv-ink-2)] m-0 leading-relaxed">
                                      {seg.summary}
                                    </p>
                                  </div>
                                </div>

                                {/* Right: Editable My Remix Script for this exact beat */}
                                <div className="space-y-1">
                                  <label className="text-[11px] font-semibold text-[var(--cv-ink-muted)] block">
                                    我的复刻改写 · 第 {idx + 1} 段（保留上方节奏，换成你的案例/口播）
                                  </label>
                                  <textarea
                                    rows={2}
                                    value={remixBeats[idx] ?? ''}
                                    onChange={(e) => setRemixBeats((prev) => ({ ...prev, [idx]: e.target.value }))}
                                    placeholder={`参照原片「${seg.phase}」，在这里写你自己的台词或画面提示...`}
                                    className="w-full p-2 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px] text-[var(--cv-ink)] placeholder:text-[var(--cv-ink-muted)] outline-none focus:border-[var(--cv-accent)] resize-y leading-relaxed"
                                  />
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </section>

                      {/* C. Viral Drivers + Comment Topics Mine (2-column compact footer) */}
                      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
                        {(selectedItem.deconstruct.viral_drivers?.length || 0) > 0 && (
                          <section className="cv-card-surface rounded-[14px] p-4 space-y-2.5">
                            <h3 className="text-[12.5px] font-bold text-[var(--cv-ink)] m-0">三、爆款底层驱动力</h3>
                            <div className="flex flex-wrap gap-1.5">
                              {selectedItem.deconstruct.viral_drivers.map((d, i) => (
                                <span
                                  key={i}
                                  className="px-2.5 py-1 rounded-lg text-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[var(--cv-ink-2)]"
                                >
                                  • {d}
                                </span>
                              ))}
                            </div>
                          </section>
                        )}

                        <section className="cv-card-surface rounded-[14px] p-4 space-y-2.5">
                          <h3 className="text-[12.5px] font-bold text-[var(--cv-ink)] m-0 inline-flex items-center gap-1.5">
                            <MessageSquareQuote className="w-3.5 h-3.5 text-emerald-500" />
                            <span>四、评论区衍生选题矿山</span>
                          </h3>
                          {(selectedItem.deconstruct.comment_topics?.length || 0) === 0 ? (
                            <p className="text-[12px] text-[var(--cv-ink-muted)] m-0">
                              暂无评论衍生选题；点上方「让 Agent 换血改写」或深度穿透评论区后自动沉淀。
                            </p>
                          ) : (
                            <div className="space-y-1.5">
                              {selectedItem.deconstruct.comment_topics.map((tp, i) => (
                                <div
                                  key={i}
                                  className="p-2 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-inset)] flex items-center justify-between gap-2 text-[12px]"
                                >
                                  <span className="text-[var(--cv-ink-2)]">{tp}</span>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await copyToClipboard(tp);
                                      toast.success('已复制衍生选题');
                                    }}
                                    className="px-2 py-0.5 rounded bg-[var(--cv-surface)] border border-[var(--cv-border)] text-[11px] text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)] cursor-pointer shrink-0"
                                  >
                                    复制
                                  </button>
                                </div>
                              ))}
                            </div>
                          )}
                        </section>
                      </div>
                    </>
                  ) : (
                    /* Not Deconstructed Yet Card */
                    <div className="cv-card-surface rounded-[18px] p-8 text-center max-w-[540px] mx-auto my-8 space-y-4">
                      <div className="w-11 h-11 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
                        {selectedItem.deconstruct_status === 'running' ? (
                          <Loader2 className="w-5 h-5 animate-spin" />
                        ) : (
                          <Zap className="w-5 h-5" />
                        )}
                      </div>
                      <div className="space-y-1">
                        <h3 className="font-editorial text-[17px] font-bold m-0">
                          {selectedItem.deconstruct_status === 'running'
                            ? '正在本地拉取音画并生成结构化爆款拆解...'
                            : selectedItem.deconstruct_status === 'queued_next'
                              ? '已排入「下次穿透一起拆解」队列'
                              : '等待一键爆款拆解'}
                        </h3>
                        <p className="text-[12.5px] text-[var(--cv-ink-muted)] m-0">
                          已严格隔离在复利工作站中；你可以现在立刻拆解，或等晚上 Agent 定时穿透时顺便深度拆完。
                        </p>
                      </div>
                      <div className="flex items-center justify-center gap-2 flex-wrap">
                        <Button
                          variant="primary"
                          disabled={busyVideoId === selectedItem.id}
                          onClick={() => void handleDeconstructNow(selectedItem)}
                        >
                          <Zap className="w-4 h-4" />
                          <span>现在一键拆解</span>
                        </Button>
                        <Button variant="subtle" onClick={() => void handleCopySingleAgentRewrite(selectedItem)}>
                          <Wand2 className="w-4 h-4 text-fuchsia-500" />
                          <span>交给 Agent 深度拆解</span>
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}

            {/* Right Sub-View 2: Cross-Video Hooks Wall & Comment Topics Mine */}
            {rightMode === 'hooks' && (
              <div className="flex-1 overflow-y-auto cv-scroller p-5 space-y-5">
                <section className="space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <h2 className="font-editorial text-[16px] font-bold m-0 inline-flex items-center gap-1.5">
                      <Sparkles className="w-4 h-4 text-amber-500" />
                      <span>黄金 3 秒钩子公式墙（共 {hooks.length} 条）</span>
                    </h2>
                    <div className="flex items-center gap-1 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setHookWallFilter('all')}
                        className={cn(
                          'px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer',
                          hookWallFilter === 'all'
                            ? 'bg-[var(--cv-ink)] border-[var(--cv-ink)] text-[var(--cv-surface)]'
                            : 'bg-[var(--cv-surface)] border-[var(--cv-border)] text-[var(--cv-ink-2)]'
                        )}
                      >
                        全部
                      </button>
                      {Object.keys(HOOK_TYPE_META).map((ht) => (
                        <button
                          key={ht}
                          type="button"
                          onClick={() => setHookWallFilter(ht)}
                          className={cn(
                            'px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer',
                            hookWallFilter === ht
                              ? 'bg-[var(--cv-accent)] border-[var(--cv-accent)] text-[var(--cv-accent-ink)]'
                              : 'bg-[var(--cv-surface)] border-[var(--cv-border)] text-[var(--cv-ink-2)]'
                          )}
                        >
                          {ht}
                        </button>
                      ))}
                    </div>
                  </div>

                  {filteredHooks.length === 0 ? (
                    <div className="cv-card-surface rounded-[14px] p-6 text-center text-[12.5px] text-[var(--cv-ink-muted)]">
                      拆解对标视频后，所有高留存开头钩子会自动按公式沉淀在这里，方便发片前随时套用。
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                      {filteredHooks.map((h, i) => {
                        const meta = HOOK_TYPE_META[h.hook_type];
                        return (
                          <div key={`${h.video_id}-${i}`} className="cv-card-surface rounded-[13px] p-3.5 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                className="px-2 py-0.5 rounded-full text-[10.5px] font-bold"
                                style={{ color: meta?.color || 'var(--cv-accent)', backgroundColor: meta?.bg || 'var(--cv-accent-soft)' }}
                              >
                                {h.hook_type}
                              </span>
                              <div className="flex items-center gap-2 text-[11px] text-[var(--cv-ink-muted)]">
                                <span>@{h.author || '未知'} · {PLATFORM_META[h.platform]?.short || h.platform}</span>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    await copyToClipboard(h.hook_line);
                                    toast.success('已复制黄金钩子原句');
                                  }}
                                  className="text-[var(--cv-accent)] hover:underline cursor-pointer"
                                >
                                  复制
                                </button>
                              </div>
                            </div>
                            <div className="text-[13.5px] font-semibold text-[var(--cv-ink)] leading-snug">
                              “{h.hook_line}”
                            </div>
                            {h.hook_why && <div className="text-[11.5px] text-[var(--cv-ink-muted)]">{h.hook_why}</div>}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                <section className="space-y-2.5">
                  <h2 className="font-editorial text-[16px] font-bold m-0 inline-flex items-center gap-1.5">
                    <MessageSquareQuote className="w-4 h-4 text-emerald-500" />
                    <span>评论区爆款选题矿山（{topics.length}）</span>
                  </h2>
                  {topics.length === 0 ? (
                    <div className="cv-card-surface rounded-[14px] p-5 text-center text-[12px] text-[var(--cv-ink-muted)]">
                      对标视频拆出热评痛点后，会自动汇聚成下期选题灵感池。
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-2.5">
                      {topics.map((tp, idx) => (
                        <div key={idx} className="cv-card-surface rounded-[12px] p-3 flex items-start justify-between gap-2.5">
                          <div className="min-w-0">
                            <div className="text-[12.5px] font-medium text-[var(--cv-ink)]">{tp.topic}</div>
                            <div className="text-[11px] text-[var(--cv-ink-muted)] mt-0.5 truncate">
                              来源：《{tp.video_title}》(@{tp.author || '未知'})
                            </div>
                          </div>
                          <Button
                            size="sm"
                            variant="subtle"
                            className="h-7 px-2 text-[11px] shrink-0"
                            onClick={async () => {
                              await copyToClipboard(tp.topic);
                              toast.success('已复制选题');
                            }}
                          >
                            复制
                          </Button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}

            {/* Right Sub-View 3: My Creator Persona + Live Task Queue */}
            {rightMode === 'persona' && (
              <div className="flex-1 overflow-y-auto cv-scroller p-5 grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
                <form onSubmit={handleSavePersona} className="cv-card-surface rounded-[16px] p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-fuchsia-500" />
                    <div>
                      <h3 className="text-[14px] font-bold m-0">我的创作者人设档案</h3>
                      <p className="text-[11.5px] text-[var(--cv-ink-muted)] m-0">
                        填一次即可；「一键生成改写钩子」「复制复刻包」「让 Agent 换血改写」全部自动带入。
                      </p>
                    </div>
                  </div>
                  {[
                    { key: 'account_name', label: '账号定位 / IP 名称', ph: '例如：阿明AI提效实战' },
                    { key: 'niche', label: '核心赛道', ph: '例如：AI 工作流 / 自媒体效率工具' },
                    { key: 'audience', label: '目标受众', ph: '例如：想用 AI 省时间的创作者与职场人' },
                    { key: 'tone', label: '口播风格与语气', ph: '例如：大白话直给结论、不端着、带点犀利吐槽' },
                    { key: 'signature_cta', label: '专属结尾收口 / CTA', ph: '例如：评论区扣「模板」直接发你' },
                  ].map((f) => (
                    <div key={f.key} className="space-y-1">
                      <label className="text-[11.5px] font-semibold text-[var(--cv-ink-2)]">{f.label}</label>
                      <input
                        type="text"
                        value={personaDraft[f.key as keyof CreatorPersona]}
                        onChange={(e) => {
                          personaDirtyRef.current = true;
                          setPersonaDraft({ ...personaDraft, [f.key]: e.target.value });
                        }}
                        placeholder={f.ph}
                        className="w-full h-9 px-3 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12.5px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
                      />
                    </div>
                  ))}
                  <div className="space-y-1">
                    <label className="text-[11.5px] font-semibold text-[var(--cv-ink-2)]">额外禁区与偏好</label>
                    <textarea
                      rows={2}
                      value={personaDraft.custom_rules}
                      onChange={(e) => {
                        personaDirtyRef.current = true;
                        setPersonaDraft({ ...personaDraft, custom_rules: e.target.value });
                      }}
                      placeholder="例如：绝不用“家人们/震惊体”，优先给 Windows 实操录屏分镜..."
                      className="w-full p-2.5 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12.5px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)] resize-none"
                    />
                  </div>
                  <Button type="submit" variant="primary" disabled={savingPersona} className="w-full justify-center">
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingPersona ? '保存中...' : '保存我的创作者人设'}</span>
                  </Button>
                </form>

                {/* Live Deconstruction Task Queue */}
                <section className="cv-card-surface rounded-[16px] p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-[14px] font-bold m-0">拆解任务队列（最新 {tasks.length} 条）</h3>
                      <p className="text-[11.5px] text-[var(--cv-ink-muted)] m-0">
                        支持立即拆解与排入下次穿透；你的 Agent 也会在定时穿透时自动接管处理。
                      </p>
                    </div>
                    <Button size="sm" variant="subtle" onClick={() => void handleCopyAllAgentDeconstruct()}>
                      <Copy className="w-3.5 h-3.5" />
                      <span>交给 Agent</span>
                    </Button>
                  </div>
                  {tasks.length === 0 ? (
                    <div className="p-6 text-center text-[12px] text-[var(--cv-ink-muted)] border border-dashed border-[var(--cv-border)] rounded-[12px]">
                      暂无排队任务，点右上角「选对标 / 投视频」即可创建。
                    </div>
                  ) : (
                    <div className="space-y-2 max-h-[420px] overflow-y-auto cv-scroller">
                      {tasks.slice(0, 20).map((t) => (
                        <div
                          key={t.id}
                          className="p-3 rounded-[11px] border border-[var(--cv-border)] bg-[var(--cv-inset)] flex items-center justify-between gap-2 text-[12px]"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span
                                className={cn(
                                  'px-1.5 py-0.5 rounded text-[10px] font-bold',
                                  t.status === 'done'
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                    : t.status === 'running'
                                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                      : t.status === 'failed'
                                        ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                        : 'bg-sky-500/15 text-sky-700 dark:text-sky-300'
                                )}
                              >
                                {t.status === 'done'
                                  ? '已完成'
                                  : t.status === 'running'
                                    ? '拆解中'
                                    : t.status === 'failed'
                                      ? '失败'
                                      : t.mode === 'now'
                                        ? '立即队列'
                                        : '下次穿透拆'}
                              </span>
                              <span className="font-semibold text-[var(--cv-ink)] truncate">
                                {t.title || t.author || t.url}
                              </span>
                            </div>
                            <div className="text-[11px] text-[var(--cv-ink-muted)] truncate mt-0.5">
                              {t.result_summary || t.error_detail || t.progress_text}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              await api.deleteCompoundTask(t.id);
                              await loadAll();
                            }}
                            title="移除任务记录"
                            className="p-1 text-[var(--cv-ink-muted)] hover:text-[var(--cv-danger)] cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}
          </section>

          {/* RIGHT UNIFIED MULTI-PANEL RAIL: Tool Hub + Creator Chips + Filters + Benchmark Feed */}
          <aside
            data-compound-right-rail="true"
            className="border-l border-[var(--cv-border)] bg-[var(--cv-sidebar)]/65 flex flex-col min-h-0 overflow-hidden"
          >
            {/* Panel A: Consolidated 出片与 Agent 工具箱 */}
            <div className="p-3 border-b border-[var(--cv-border)] bg-[var(--cv-surface)]/80 space-y-2 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold tracking-wider uppercase text-[var(--cv-ink-muted)] inline-flex items-center gap-1.5">
                  <Scissors className="w-3 h-3 text-violet-500" />
                  <span>出片与 Agent 工具箱</span>
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyAllAgentDeconstruct()}
                  className="text-[11px] font-semibold text-fuchsia-600 dark:text-fuchsia-400 hover:underline cursor-pointer"
                >
                  让 Agent 深拆全队列
                </button>
              </div>
              {selectedItem && rightMode === 'anatomy' ? (
                <div className="space-y-1.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    <Button
                      size="sm"
                      variant="subtle"
                      className="justify-center h-8 text-[11.5px]"
                      onClick={() => void handleRevealLocalPath(selectedItem, false)}
                      title="在 Windows 资源管理器直接定位该视频/关键帧所在位置，方便拖入剪映"
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                      <span>打开视频位置</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="subtle"
                      className="justify-center h-8 text-[11.5px]"
                      onClick={() => void handleRevealLocalPath(selectedItem, true)}
                      title="仅复制本机绝对路径"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>复制路径</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="subtle"
                      className="justify-center h-8 text-[11.5px]"
                      onClick={() => void handleCopyRemixPack(selectedItem)}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>复刻素材包</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="subtle"
                      className="justify-center h-8 text-[11.5px]"
                      onClick={() => void handleCopySingleAgentRewrite(selectedItem)}
                    >
                      <Wand2 className="w-3.5 h-3.5 text-fuchsia-500" />
                      <span>换血改写指令</span>
                    </Button>
                  </div>
                  <Button
                    size="sm"
                    variant="subtle"
                    onClick={() => handleOpenAiEditingHub(selectedItem)}
                    title="导出标准分镜脚本与素材路径，一键交给豆包/Codex 剪辑、阿杜导演等 AI 剪辑工具成片（不内置/零捆绑）"
                    className="w-full justify-center h-8 text-[12px] border-violet-500/40 bg-violet-500/8 text-violet-700 dark:text-violet-300 hover:border-violet-500"
                  >
                    <Clapperboard className="w-3.5 h-3.5" />
                    <span>交给 AI 剪辑出片</span>
                  </Button>
                </div>
              ) : (
                <Button
                  size="sm"
                  variant="subtle"
                  onClick={() => handleOpenAiEditingHub(selectedItem || null)}
                  className="w-full justify-center h-8 text-[12px] border-violet-500/40 bg-violet-500/8 text-violet-700 dark:text-violet-300 hover:border-violet-500"
                >
                  <Scissors className="w-3.5 h-3.5" />
                  <span>接入 AI 剪辑工具</span>
                </Button>
              )}
            </div>

            {/* Panel B: Benchmark Creators + Search + Platform Filters */}
            <div className="p-3 border-b border-[var(--cv-border)] space-y-2 shrink-0">
              <div className="flex items-center gap-1.5 overflow-x-auto cv-scroller pb-0.5">
                <button
                  type="button"
                  onClick={() => setAuthorFilter('all')}
                  className={cn(
                    'inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11px] font-semibold border shrink-0 transition-colors cursor-pointer',
                    authorFilter === 'all'
                      ? 'bg-[var(--cv-ink)] border-[var(--cv-ink)] text-[var(--cv-surface)]'
                      : 'bg-[var(--cv-surface)] border-[var(--cv-border)] text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)]'
                  )}
                >
                  <Layers className="w-3 h-3" />
                  <span>全部</span>
                  <span className="font-mono-num text-[10px] opacity-75">{stats.videos_count}</span>
                </button>
                {creators.map((c) => {
                  const active = authorFilter.toLowerCase() === c.nickname.toLowerCase();
                  return (
                    <div
                      key={c.id}
                      className={cn(
                        'group inline-flex items-center gap-1 h-7 pl-1.5 pr-1.5 rounded-full text-[11px] border shrink-0 transition-colors',
                        active
                          ? 'bg-amber-500/15 border-amber-500/50 text-amber-800 dark:text-amber-200 font-semibold'
                          : 'bg-[var(--cv-surface)] border-[var(--cv-border)] text-[var(--cv-ink-2)] hover:border-[var(--cv-border-strong)]'
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => setAuthorFilter(active ? 'all' : c.nickname)}
                        className="inline-flex items-center gap-1 cursor-pointer"
                      >
                        <span className="w-4 h-4 rounded-full bg-gradient-to-br from-amber-500 to-fuchsia-600 text-white text-[9px] font-bold flex items-center justify-center shrink-0">
                          {c.nickname.slice(0, 1)}
                        </span>
                        <span className="max-w-[80px] truncate">@{c.nickname}</span>
                        <span className="font-mono-num text-[9.5px] opacity-70">{c.video_count || 0}</span>
                      </button>
                      <button
                        type="button"
                        title={`移出对标博主 @${c.nickname}（视频移回普通库）`}
                        onClick={() => void handleRemoveBenchmarkCreator(c.id, c.nickname, true)}
                        className="opacity-0 group-hover:opacity-100 p-0.5 rounded-full text-[var(--cv-ink-muted)] hover:text-[var(--cv-danger)] cursor-pointer transition-opacity"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  );
                })}
                <button
                  type="button"
                  onClick={() => openIntake('creator')}
                  className="inline-flex items-center gap-1 h-7 px-2 rounded-full text-[11px] font-medium border border-dashed border-[var(--cv-border-strong)] text-[var(--cv-ink-muted)] hover:text-[var(--cv-accent)] hover:border-[var(--cv-accent)] shrink-0 cursor-pointer transition-colors"
                >
                  <UserPlus className="w-3 h-3" />
                  <span>加博主</span>
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-[var(--cv-ink-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="搜标题、钩子、博主..."
                    className="w-full h-8 pl-8 pr-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
                  />
                </div>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="h-8 px-1.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[11px] text-[var(--cv-ink)] cursor-pointer"
                >
                  <option value="all">全部</option>
                  <option value="done">已拆解</option>
                  <option value="queued_now">待拆中</option>
                  <option value="queued_next">下次拆</option>
                </select>
                <button
                  type="button"
                  onClick={() => void loadAll()}
                  title="刷新工作站"
                  className="w-8 h-8 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] flex items-center justify-center text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)] cursor-pointer shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="flex items-center gap-1 overflow-x-auto cv-scroller pb-0.5">
                {STUDIO_PLATFORMS.map((sp) => (
                  <button
                    key={sp.id}
                    type="button"
                    onClick={() => setPlatFilter(sp.id)}
                    className={cn(
                      'px-2 py-0.5 rounded-full text-[10.5px] font-medium border shrink-0 cursor-pointer transition-colors',
                      platFilter === sp.id
                        ? 'bg-[var(--cv-ink)] border-[var(--cv-ink)] text-[var(--cv-surface)]'
                        : 'bg-[var(--cv-surface)] border-[var(--cv-border)] text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)]'
                    )}
                  >
                    {sp.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Panel C: Scannable Benchmark Video Queue (J/K switch) */}
            <div className="flex-1 overflow-y-auto cv-scroller p-2.5 space-y-2">
              {items.length === 0 ? (
                <div className="p-6 text-center space-y-2.5">
                  <div className="text-[12.5px] text-[var(--cv-ink-muted)]">当前筛选条件下暂无对标视频</div>
                  <Button size="sm" variant="subtle" onClick={() => { setPlatFilter('all'); setStatusFilter('all'); setAuthorFilter('all'); setQuery(''); }}>
                    重置筛选
                  </Button>
                </div>
              ) : (
                items.map((it) => {
                  const selected = selectedItem?.id === it.id && rightMode === 'anatomy';
                  const cover = safeMediaSrc(it.cover_url || it.keyframes?.[0]?.src || '');
                  const dec = it.deconstruct;
                  const segs = dec?.pacing_segments || [];
                  const hookMeta = dec?.hook_type ? HOOK_TYPE_META[dec.hook_type] : null;
                  const platGrad = PLATFORM_COVER_BG[it.platform] || PLATFORM_COVER_BG.douyin;
                  return (
                    <div
                      key={it.id}
                      onClick={() => {
                        setSelectedVideoId(it.id);
                        setRightMode('anatomy');
                      }}
                      onDoubleClick={() => onOpenItem(it, items)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedVideoId(it.id);
                          setRightMode('anatomy');
                        }
                      }}
                      className={cn(
                        'rounded-[12px] border p-2.5 transition-all cursor-pointer space-y-1.5',
                        selected
                          ? 'border-amber-500/70 border-l-[3px] border-l-amber-500 bg-[var(--cv-surface-elevated)] shadow-sm'
                          : 'border-[var(--cv-border)] bg-[var(--cv-surface)] hover:border-[var(--cv-border-strong)]'
                      )}
                    >
                      <div className="flex items-start gap-2.5">
                        <div className={cn('relative w-[76px] h-[54px] rounded-[8px] overflow-hidden shrink-0 bg-gradient-to-br flex items-center justify-center', platGrad)}>
                          {cover ? (
                            <img src={cover} alt={it.title} loading="lazy" className="w-full h-full object-cover" />
                          ) : (
                            <div className="text-center px-1">
                              <div className="text-[10px] font-bold text-white/85">{PLATFORM_META[it.platform]?.short || it.platform}</div>
                              <div className="text-[9px] text-white/55 mt-0.5">{it.duration || '对标'}</div>
                            </div>
                          )}
                          {it.duration && cover && (
                            <span className="font-mono-num absolute bottom-1 right-1 px-1 py-0.2 rounded bg-black/75 text-white text-[9px]">
                              {it.duration}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-1 flex-wrap">
                            <span className="px-1.5 py-0.2 rounded bg-[var(--cv-inset)] border border-[var(--cv-border)] text-[9.5px] font-semibold text-[var(--cv-ink-2)]">
                              {PLATFORM_META[it.platform]?.short || it.platform}
                            </span>
                            {it.deconstruct_status === 'done' ? (
                              <span className="px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[9.5px] font-semibold">
                                ✦ 已拆
                              </span>
                            ) : it.deconstruct_status === 'running' ? (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[9.5px] font-semibold">
                                <Loader2 className="w-2.5 h-2.5 animate-spin" /> 拆中
                              </span>
                            ) : (
                              <span className="px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-700 dark:text-sky-300 text-[9.5px] font-semibold">
                                {it.deconstruct_status === 'queued_now' ? '立即待拆' : '下次拆'}
                              </span>
                            )}
                            {hookMeta && dec?.hook_type && (
                              <span
                                className="px-1.5 py-0.2 rounded text-[9.5px] font-bold"
                                style={{ color: hookMeta.color, backgroundColor: hookMeta.bg }}
                              >
                                {dec.hook_type}
                              </span>
                            )}
                          </div>
                          <h3 className="font-editorial text-[12.5px] font-bold text-[var(--cv-ink)] line-clamp-2 leading-snug m-0">
                            {it.title}
                          </h3>
                          <div className="flex items-center justify-between text-[10.5px] text-[var(--cv-ink-muted)]">
                            <span className="truncate">{it.author ? `@${it.author}` : '未标博主'}</span>
                            {it.digg_count > 0 && (
                              <span className="font-mono-num shrink-0">♥ {formatCompactNum(it.digg_count)}</span>
                            )}
                          </div>
                        </div>
                      </div>
                      {dec?.hook_line && (
                        <div className="text-[11px] text-[var(--cv-ink-2)] bg-[var(--cv-inset)] rounded-[6px] px-2 py-1 line-clamp-1 leading-snug">
                          “{dec.hook_line}”
                        </div>
                      )}
                      {segs.length > 0 && (
                        <div className="flex items-center gap-0.5 h-1 rounded-full overflow-hidden">
                          {segs.map((seg, idx) => (
                            <div
                              key={idx}
                              className={cn('h-full flex-1 rounded-full', PHASE_COLOR_CLASS[seg.color] || 'bg-amber-500')}
                              title={`${seg.phase} (${seg.start}-${seg.end})`}
                            />
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        </div>
      )}

      {/* 4. Focused Slide-Over Intake Modal: Pick Vault Videos / Add Benchmark Creator / Channels MP4 & URL */}
      <AnimatePresence>
        {intakeOpen && (
          <motion.div
            key="cv-compound-intake-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setIntakeOpen(false)}
            className={cn(
              'fixed inset-0 z-50 flex items-center justify-center p-4',
              fxMode === 'basic' ? 'bg-black/52' : 'bg-black/45 backdrop-blur-[4px]'
            )}
          >
            <motion.div
              data-compound-intake="open"
              initial={{ opacity: 0, scale: 0.95, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              transition={{ type: 'spring', stiffness: 420, damping: 28 }}
              onClick={(e) => e.stopPropagation()}
              className="cv-chrome w-[min(780px,95vw)] max-h-[86dvh] rounded-[18px] border border-[var(--cv-border-strong)] bg-[var(--cv-surface-elevated)] shadow-2xl flex flex-col overflow-hidden"
            >
              <header className="px-5 py-3.5 border-b border-[var(--cv-border)] flex items-center justify-between gap-3 shrink-0">
                <div>
                  <h3 className="font-editorial text-[17px] font-bold m-0">投递对标博主或爆款视频进复利工作站</h3>
                  <p className="text-[11.5px] text-[var(--cv-ink-muted)] m-0 mt-0.5">
                    选入后自动从普通主库和重点关注博主区隐身隔离，支持「现在一键拆解」或「下次穿透一起拆」。
                  </p>
                </div>
                <Button size="icon" variant="ghost" onClick={() => setIntakeOpen(false)} aria-label="关闭投递弹窗">
                  <X className="w-4 h-4" />
                </Button>
              </header>

              {/* 3 Focused Intake Tabs */}
              <div className="px-5 py-2.5 border-b border-[var(--cv-border)] bg-[var(--cv-inset)] flex items-center gap-1.5 flex-wrap shrink-0">
                {[
                  { id: 'vault', label: `从主库选片 (${candidates?.vault_videos.length || 0})`, icon: Layers },
                  { id: 'creator', label: '添加对标博主', icon: UserPlus },
                  { id: 'ingest', label: '微信视频号 MP4 / 贴 6 平台链接', icon: Upload },
                ].map((tb) => {
                  const Icon = tb.icon;
                  const active = intakeTab === tb.id;
                  return (
                    <button
                      key={tb.id}
                      type="button"
                      onClick={() => setIntakeTab(tb.id as 'vault' | 'creator' | 'ingest')}
                      className={cn(
                        'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] text-[12.5px] font-semibold transition-all cursor-pointer',
                        active
                          ? 'bg-[var(--cv-surface)] text-[var(--cv-ink)] shadow-xs border border-[var(--cv-border)]'
                          : 'text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)]'
                      )}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      <span>{tb.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex-1 overflow-y-auto cv-scroller p-5 space-y-4">
                {intakeTab === 'vault' && (
                  <div className="space-y-3">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-[var(--cv-ink-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={vaultSearch}
                        onChange={(e) => setVaultSearch(e.target.value)}
                        placeholder="按标题、博主或平台筛选主库视频..."
                        className="w-full h-9 pl-8.5 pr-3 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12.5px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
                      />
                    </div>
                    <div className="max-h-[340px] overflow-y-auto cv-scroller space-y-1.5 pr-1">
                      {filteredVaultVideos.length === 0 ? (
                        <div className="py-10 text-center text-[12.5px] text-[var(--cv-ink-muted)]">
                          暂无可划入的普通库视频
                        </div>
                      ) : (
                        filteredVaultVideos.map((v) => {
                          const checked = pickedVaultIds.has(v.id);
                          return (
                            <label
                              key={v.id}
                              className={cn(
                                'flex items-center gap-2.5 p-2.5 rounded-[10px] border cursor-pointer transition-colors',
                                checked
                                  ? 'border-[var(--cv-accent)] bg-[var(--cv-accent-soft)]/45'
                                  : 'border-[var(--cv-border)] bg-[var(--cv-inset)] hover:border-[var(--cv-border-strong)]'
                              )}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => {
                                  setPickedVaultIds((prev) => {
                                    const next = new Set(prev);
                                    if (next.has(v.id)) next.delete(v.id);
                                    else next.add(v.id);
                                    return next;
                                  });
                                }}
                                className="w-4 h-4 cursor-pointer shrink-0"
                              />
                              <span className="px-1.5 py-0.5 rounded bg-[var(--cv-surface)] border border-[var(--cv-border)] text-[10.5px] font-semibold shrink-0">
                                {PLATFORM_META[v.platform]?.short || v.platform}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="text-[12.5px] font-semibold text-[var(--cv-ink)] truncate">{v.title}</div>
                                <div className="text-[11px] text-[var(--cv-ink-muted)] truncate">
                                  @{v.author || '未知'} · {v.penetration_level} · {v.duration || '未知时长'}
                                </div>
                              </div>
                            </label>
                          );
                        })
                      )}
                    </div>
                    <div className="pt-2 border-t border-[var(--cv-border)] flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[12px] text-[var(--cv-ink-2)]">
                        已勾选 <strong className="font-mono-num text-[var(--cv-ink)]">{pickedVaultIds.size}</strong> 条
                      </span>
                      <div className="flex items-center gap-2">
                        <Button size="sm" variant="subtle" disabled={movingVault || pickedVaultIds.size === 0} onClick={() => void handleMovePickedVaultVideos('next')}>
                          <Clock className="w-3.5 h-3.5" />
                          <span>划入 · 下次穿透一起拆解</span>
                        </Button>
                        <Button size="sm" variant="primary" disabled={movingVault || pickedVaultIds.size === 0} onClick={() => void handleMovePickedVaultVideos('now')}>
                          <Zap className="w-3.5 h-3.5" />
                          <span>划入 · 现在一键拆解</span>
                        </Button>
                      </div>
                    </div>
                  </div>
                )}

                {intakeTab === 'creator' && (
                  <div className="space-y-4">
                    <form onSubmit={(e) => void handleAddBenchmarkCreator(e)} className="space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <select
                          value={creatorPlat}
                          onChange={(e) => setCreatorPlat(e.target.value)}
                          className="h-9 px-3 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12.5px] text-[var(--cv-ink)] cursor-pointer"
                        >
                          <option value="douyin">抖音</option>
                          <option value="channels">微信视频号</option>
                          <option value="bilibili">哔哩哔哩 B站</option>
                          <option value="xiaohongshu">小红书</option>
                          <option value="kuaishou">快手</option>
                          <option value="youtube">YouTube 油管</option>
                        </select>
                        <input
                          type="text"
                          value={creatorInput}
                          onChange={(e) => setCreatorInput(e.target.value)}
                          placeholder="对标博主昵称 / @handle / 主页链接..."
                          className="sm:col-span-2 h-9 px-3 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12.5px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
                        />
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center">
                        <input
                          type="text"
                          value={creatorNiche}
                          onChange={(e) => setCreatorNiche(e.target.value)}
                          placeholder="对标赛道标签（可选，如：AI口播 / 知识IP）"
                          className="h-9 px-3 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12.5px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
                        />
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setCreatorMode('now')}
                            className={cn(
                              'flex-1 h-9 rounded-[9px] text-[12px] font-semibold border cursor-pointer',
                              creatorMode === 'now'
                                ? 'bg-amber-500 border-amber-500 text-white'
                                : 'bg-[var(--cv-surface)] border-[var(--cv-border)] text-[var(--cv-ink-2)]'
                            )}
                          >
                            ⚡ 现在一键拆解
                          </button>
                          <button
                            type="button"
                            onClick={() => setCreatorMode('next')}
                            className={cn(
                              'flex-1 h-9 rounded-[9px] text-[12px] font-semibold border cursor-pointer',
                              creatorMode === 'next'
                                ? 'bg-[var(--cv-ink)] border-[var(--cv-ink)] text-[var(--cv-surface)]'
                                : 'bg-[var(--cv-surface)] border-[var(--cv-border)] text-[var(--cv-ink-2)]'
                            )}
                          >
                            🕒 下次穿透拆
                          </button>
                        </div>
                      </div>
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <label className="inline-flex items-center gap-2 text-[12px] text-[var(--cv-ink-2)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={migrateExisting}
                            onChange={(e) => setMigrateExisting(e.target.checked)}
                            className="w-4 h-4 cursor-pointer"
                          />
                          <span>自动把该博主库里已有视频迁入工作站（立即从普通库与重点博主区隐身）</span>
                        </label>
                        <Button type="submit" variant="primary" size="sm" disabled={addingCreator}>
                          <Check className="w-3.5 h-3.5" />
                          <span>{addingCreator ? '加入中...' : '确认设为对标博主'}</span>
                        </Button>
                      </div>
                    </form>

                    {(candidates?.vault_authors.length || 0) > 0 && (
                      <div className="pt-3 border-t border-[var(--cv-border)] space-y-2">
                        <div className="text-[11.5px] font-semibold text-[var(--cv-ink-muted)]">
                          或一键从现有主库博主中划转进对标池：
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {candidates!.vault_authors.slice(0, 14).map((au) => (
                            <button
                              key={`${au.platform}:${au.nickname}`}
                              type="button"
                              disabled={addingCreator}
                              onClick={() => void handleAddBenchmarkCreator(undefined, { platform: au.platform, nickname: au.nickname })}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11.5px] border border-[var(--cv-border)] bg-[var(--cv-inset)] hover:border-amber-500 hover:text-amber-700 dark:hover:text-amber-300 cursor-pointer transition-colors"
                            >
                              <span>@{au.nickname}</span>
                              <span className="text-[10px] opacity-70">{PLATFORM_META[au.platform]?.short || au.platform} · {au.video_count}条</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {intakeTab === 'ingest' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* WeChat Channels / Local MP4 Drag & Drop */}
                    <form onSubmit={handleUploadChannelsMp4} className="p-4 rounded-[14px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[13px] font-bold inline-flex items-center gap-1.5">
                          <Upload className="w-4 h-4 text-emerald-500" />
                          <span>微信视频号 / 本地 MP4 零风控直拆</span>
                        </span>
                      </div>
                      <label
                        onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
                        onDragLeave={() => setDragOver(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setDragOver(false);
                          const f = e.dataTransfer.files?.[0];
                          if (f) setUploadFile(f);
                        }}
                        className={cn(
                          'block p-4 rounded-[11px] border-2 border-dashed text-center cursor-pointer transition-colors',
                          dragOver
                            ? 'border-emerald-500 bg-emerald-500/12'
                            : 'border-[var(--cv-border-strong)] bg-[var(--cv-surface)] hover:border-emerald-500/60'
                        )}
                      >
                        <input
                          type="file"
                          accept=".mp4,.mov,.mkv,.webm,video/*"
                          className="hidden"
                          onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                        />
                        {uploadFile ? (
                          <div className="space-y-0.5">
                            <div className="text-[12.5px] font-bold text-emerald-600 dark:text-emerald-400 truncate">✓ {uploadFile.name}</div>
                            <div className="text-[11px] text-[var(--cv-ink-muted)]">{(uploadFile.size / 1048576).toFixed(1)} MB</div>
                          </div>
                        ) : (
                          <div className="text-[12px] font-medium text-[var(--cv-ink-2)]">点击选择 或 拖入视频号 MP4</div>
                        )}
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={uploadPlatform}
                          onChange={(e) => setUploadPlatform(e.target.value)}
                          className="h-8.5 px-2 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px]"
                        >
                          <option value="channels">微信视频号</option>
                          <option value="douyin">抖音</option>
                          <option value="bilibili">B站</option>
                          <option value="xiaohongshu">小红书</option>
                          <option value="kuaishou">快手</option>
                          <option value="youtube">YouTube</option>
                        </select>
                        <input
                          type="text"
                          value={uploadAuthor}
                          onChange={(e) => setUploadAuthor(e.target.value)}
                          placeholder="对标博主（可选）"
                          className="h-8.5 px-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px]"
                        />
                        <input
                          type="text"
                          value={uploadTitle}
                          onChange={(e) => setUploadTitle(e.target.value)}
                          placeholder="视频标题（可选）"
                          className="h-8.5 px-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px]"
                        />
                        <input
                          type="text"
                          value={uploadNiche}
                          onChange={(e) => setUploadNiche(e.target.value)}
                          placeholder="赛道标签（可选）"
                          className="h-8.5 px-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px]"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <div className="inline-flex items-center gap-1">
                          {(['now', 'next'] as const).map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => setUploadMode(m)}
                              className={cn(
                                'px-2.5 py-1 rounded-md text-[11px] font-semibold border cursor-pointer',
                                uploadMode === m
                                  ? 'bg-emerald-600 border-emerald-600 text-white'
                                  : 'bg-[var(--cv-surface)] border-[var(--cv-border)] text-[var(--cv-ink-2)]'
                              )}
                            >
                              {m === 'now' ? '⚡ 立刻拆' : '🕒 下次拆'}
                            </button>
                          ))}
                        </div>
                        <Button type="submit" size="sm" variant="primary" disabled={uploading || !uploadFile}>
                          {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                          <span>直入工作站</span>
                        </Button>
                      </div>
                    </form>

                    {/* Paste Any 6-Platform URL */}
                    <form onSubmit={handleAddUrl} className="p-4 rounded-[14px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-3 flex flex-col justify-between">
                      <div className="space-y-2.5">
                        <span className="text-[13px] font-bold inline-flex items-center gap-1.5">
                          <Link2 className="w-4 h-4 text-[var(--cv-accent)]" />
                          <span>粘贴 6 平台爆款链接直入拆解</span>
                        </span>
                        <input
                          type="url"
                          value={urlInput}
                          onChange={(e) => setUrlInput(e.target.value)}
                          placeholder="抖音 / B站 BV / 小红书 / 快手 / YouTube / 视频号..."
                          className="w-full h-9 px-3 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px] outline-none focus:border-[var(--cv-accent)]"
                        />
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={urlTitle}
                            onChange={(e) => setUrlTitle(e.target.value)}
                            placeholder="标题备注（可选）"
                            className="h-8.5 px-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px]"
                          />
                          <input
                            type="text"
                            value={urlAuthor}
                            onChange={(e) => setUrlAuthor(e.target.value)}
                            placeholder="博主名（可选）"
                            className="h-8.5 px-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px]"
                          />
                        </div>
                        <input
                          type="text"
                          value={urlNiche}
                          onChange={(e) => setUrlNiche(e.target.value)}
                          placeholder="赛道标签（可选，如：AI工具测评）"
                          className="w-full h-8.5 px-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px]"
                        />
                      </div>
                      <div className="flex items-center justify-between gap-2 pt-2">
                        <div className="inline-flex items-center gap-1">
                          {(['now', 'next'] as const).map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => setUrlMode(m)}
                              className={cn(
                                'px-2.5 py-1 rounded-md text-[11px] font-semibold border cursor-pointer',
                                urlMode === m
                                  ? 'bg-amber-500 border-amber-500 text-white'
                                  : 'bg-[var(--cv-surface)] border-[var(--cv-border)] text-[var(--cv-ink-2)]'
                              )}
                            >
                              {m === 'now' ? '⚡ 立刻拆' : '🕒 下次拆'}
                            </button>
                          ))}
                        </div>
                        <Button type="submit" size="sm" variant="primary" disabled={submittingUrl || !urlInput.trim()}>
                          {submittingUrl ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                          <span>加入拆解</span>
                        </Button>
                      </div>
                    </form>
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Open AI Editing Tools Hub (Doubao/Codex, AduDirector, Remotion/FFmpeg, Jianying) */}
      <AiEditingHandoffModal
        open={aiEditingOpen}
        fxMode={fxMode}
        onParticleTrigger={onParticleTrigger}
        context={aiEditingCtx}
        onClose={() => setAiEditingOpen(false)}
        onOpenExternal={handleOpenExternalUrl}
      />
    </motion.div>
  );
}

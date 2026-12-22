import * as React from 'react';
import {
  AlertTriangle,
  Copy,
  Download,
  Edit3,
  Loader2,
  Music2,
  Pause,
  Play,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, type MusicMeta, type VideoItem } from '@/lib/api';
import { cn, copyToClipboard } from '@/lib/utils';
import { formatClock } from '@/lib/reading-helpers';
import { Button } from './ui/button';

interface ReadingMusicPanelProps {
  item: VideoItem;
  hasLocalVideo: boolean;
  extracting: boolean;
  releasing: boolean;
  onExtractMusic: () => void;
  onReleaseMusic: () => void;
  onSaveMusicMeta: (patch: Partial<MusicMeta>) => Promise<void>;
  onPauseVideo?: () => void;
  onSeekVideoSeconds?: (sec: number, autoPlay?: boolean) => void;
}

const DEFAULT_COMPLIANCE_NOTE =
  '仅供本地学习、音轨试听与节奏分析使用；公开或商业发布成片前，请替换为平台正版曲库或免版权授权音频。';

function formatBytesShort(bytes: number): string {
  const b = Math.max(0, Number(bytes) || 0);
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(2)} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} KB`;
  return b > 0 ? `${b} B` : '';
}

function getSourceViaLabel(via?: string): string {
  switch (via) {
    case 'douyin_aweme_music':
      return '抖音原声元数据';
    case 'bilibili_bgm_info':
      return 'B站 bgm_info';
    case 'kuaishou_soundtrack':
      return '快手 soundTrack';
    case 'xiaohongshu_note_music':
      return '小红书音频信息';
    case 'youtube_info_json':
      return 'YouTube 曲目元数据';
    case 'channels_sidecar_or_tags':
      return '侧车 / 容器标签';
    case 'ffmpeg_numpy_rhythm':
      return '本地频谱节拍分析';
    default:
      return via ? via : '未识别来源';
  }
}

function getConfidenceLabel(conf: number, bpm: number): { label: string; tone: string } {
  if (bpm <= 0 || conf < 0.16) {
    return { label: '偏口播 / 弱节拍', tone: 'text-[var(--cv-ink-muted)] bg-[var(--cv-inset)] border-[var(--cv-border)]' };
  }
  if (conf >= 0.38) {
    return { label: '强节奏 · 适合卡点', tone: 'text-amber-700 dark:text-amber-300 bg-amber-500/12 border-amber-500/35' };
  }
  return { label: '中等律动 · 参考卡点', tone: 'text-sky-700 dark:text-sky-300 bg-sky-500/10 border-sky-500/30' };
}

export function ReadingMusicPanel({
  item,
  hasLocalVideo,
  extracting,
  releasing,
  onExtractMusic,
  onReleaseMusic,
  onSaveMusicMeta,
  onPauseVideo,
  onSeekVideoSeconds,
}: ReadingMusicPanelProps) {
  const music = item.music_meta || null;
  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  const [audioPlaying, setAudioPlaying] = React.useState(false);
  const [audioTime, setAudioTime] = React.useState(0);
  const [audioDuration, setAudioDuration] = React.useState(0);
  const [editingMeta, setEditingMeta] = React.useState(false);
  const [draftTitle, setDraftTitle] = React.useState('');
  const [draftAuthor, setDraftAuthor] = React.useState('');
  const [savingMeta, setSavingMeta] = React.useState(false);
  const [promotingClipPro, setPromotingClipPro] = React.useState(false);
  const [promotedToClipPro, setPromotedToClipPro] = React.useState(false);

  React.useEffect(() => {
    setAudioPlaying(false);
    setAudioTime(0);
    setAudioDuration(0);
    setEditingMeta(false);
    setPromotedToClipPro(false);
  }, [item.id, music?.local_audio_path]);

  const handlePromoteMusicToClipPro = async () => {
    setPromotingClipPro(true);
    try {
      await api.promoteVideoToClipPro(item.id, {
        include_music: true,
        include_format: true,
        include_template: false,
        create_project: false,
      });
      setPromotedToClipPro(true);
      toast.success('已零拷贝同步至 ClipPro 共有音乐库与节奏规范');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '同步至 ClipPro 失败');
    } finally {
      setPromotingClipPro(false);
    }
  };

  const energy = React.useMemo(
    () => (Array.isArray(music?.energy_profile) ? music.energy_profile : []),
    [music?.energy_profile]
  );
  const highlightBeats = React.useMemo(
    () => (Array.isArray(music?.highlight_beats_sec) ? music.highlight_beats_sec : []),
    [music?.highlight_beats_sec]
  );
  const effectiveDuration = audioDuration || music?.duration_sec || 0;

  const toggleAudioPlay = () => {
    const el = audioRef.current;
    if (!el || !music?.local_audio_path) return;
    if (el.paused) {
      onPauseVideo?.();
      el.play().catch(() => toast.error('音轨播放失败，可尝试重新提取'));
    } else {
      el.pause();
    }
  };

  const seekAudioOrVideo = (sec: number) => {
    const clamped = Math.max(0, effectiveDuration > 0 ? Math.min(effectiveDuration, sec) : sec);
    if (audioRef.current && music?.local_audio_path) {
      audioRef.current.currentTime = clamped;
      setAudioTime(clamped);
    }
    onSeekVideoSeconds?.(clamped, false);
  };

  const handleCopyForClipPro = async () => {
    if (!music) return;
    const hlText = highlightBeats.length > 0 ? highlightBeats.slice(0, 14).map((s) => formatClock(s)).join(' / ') : '无明显重音';
    const text = [
      `【ClipVault 穿透音乐与卡点参考 · 供 ClipPro / Agent 复用】`,
      `- 来源视频：《${item.title}》（${item.platform} · @${item.author || '未知'}）`,
      `- 曲名：${music.title || '未标注曲名'}${music.author ? ` — ${music.author}` : ''}${music.is_original_sound ? '（原声）' : '（BGM）'}`,
      music.album ? `- 专辑：${music.album}` : '',
      music.bpm > 0 ? `- 估算 BPM：${music.bpm}（置信度 ${Math.round((music.beat_confidence || 0) * 100)}%）` : '- 节奏特征：偏口播/弱节拍',
      `- 高能卡点时刻：${hlText}`,
      music.local_audio_path ? `- 独立音轨接口：${music.local_audio_path}` : '- 独立音轨：尚未提取本地文件',
      `- 合规提醒：${music.compliance_note || DEFAULT_COMPLIANCE_NOTE}`,
    ]
      .filter(Boolean)
      .join('\n');
    const ok = await copyToClipboard(text);
    if (ok) toast.success('已复制音乐信息与卡点时间戳，可直接发给 Agent / ClipPro');
    else toast.error('复制失败');
  };

  const openEditMeta = () => {
    setDraftTitle(music?.title || '');
    setDraftAuthor(music?.author || '');
    setEditingMeta(true);
  };

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingMeta(true);
    try {
      await onSaveMusicMeta({
        title: draftTitle.trim(),
        author: draftAuthor.trim(),
      });
      setEditingMeta(false);
      toast.success('已更新音乐曲名与音乐人信息');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSavingMeta(false);
    }
  };

  const confMeta = getConfidenceLabel(music?.beat_confidence || 0, music?.bpm || 0);

  return (
    <div data-music-panel="true" className="space-y-3.5">
      {/* Main Music Card */}
      <div className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-surface)] space-y-3">
        <div className="flex items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-[10px] bg-gradient-to-br from-amber-500/20 via-orange-500/15 to-rose-500/20 border border-amber-500/30 flex items-center justify-center shrink-0">
              <Music2 className="w-4.5 h-4.5 text-amber-600 dark:text-amber-300" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <h4 className="m-0 text-[13.5px] font-bold text-[var(--cv-ink)] truncate">
                  {music?.title || (music?.local_audio_path ? '已提取音轨（未标注曲名）' : '尚未识别到音乐信息')}
                </h4>
                {music && (
                  <span
                    className={cn(
                      'px-1.5 py-0.5 rounded-full text-[10px] font-semibold border whitespace-nowrap',
                      music.is_original_sound
                        ? 'bg-[var(--cv-inset)] text-[var(--cv-ink-2)] border-[var(--cv-border)]'
                        : 'bg-amber-500/12 text-amber-700 dark:text-amber-300 border-amber-500/30'
                    )}
                  >
                    {music.is_original_sound ? '原声' : 'BGM'}
                  </span>
                )}
              </div>
              <p className="m-0 mt-0.5 text-[11.5px] text-[var(--cv-ink-muted)] truncate">
                {music?.author ? `音乐人：${music.author}` : '音乐人：未标注'}
                {music?.album ? ` · 专辑：${music.album}` : ''}
                {music?.detected_via ? ` · ${getSourceViaLabel(music.detected_via)}` : ''}
              </p>
            </div>
          </div>
          {music && (
            <button
              type="button"
              onClick={openEditMeta}
              title="手动修正曲名或音乐人"
              className="h-7 px-2 rounded-[7px] border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[11px] text-[var(--cv-ink-2)] hover:text-[var(--cv-ink)] inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Edit3 className="w-3 h-3" />
              <span>修正</span>
            </button>
          )}
        </div>

        {editingMeta && (
          <form onSubmit={handleSaveMeta} className="p-2.5 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <input
                type="text"
                value={draftTitle}
                onChange={(e) => setDraftTitle(e.target.value)}
                placeholder="真实曲名 / BGM 名称"
                className="h-7.5 px-2.5 rounded-[7px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
              />
              <input
                type="text"
                value={draftAuthor}
                onChange={(e) => setDraftAuthor(e.target.value)}
                placeholder="音乐人 / 作者"
                className="h-7.5 px-2.5 rounded-[7px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px] text-[var(--cv-ink)] outline-none focus:border-[var(--cv-accent)]"
              />
            </div>
            <div className="flex items-center justify-end gap-1.5">
              <Button type="button" size="sm" variant="ghost" onClick={() => setEditingMeta(false)} className="h-7 text-[11px]">
                取消
              </Button>
              <Button type="submit" size="sm" variant="primary" disabled={savingMeta} className="h-7 text-[11px]">
                {savingMeta ? <Loader2 className="w-3 h-3 animate-spin" /> : null}
                <span>保存修正</span>
              </Button>
            </div>
          </form>
        )}

        {/* BPM & Audio Stats */}
        <div className="flex items-center gap-2 flex-wrap">
          <span
            data-music-bpm-badge="true"
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] font-mono-num text-[12px] font-bold border border-[var(--cv-border)] bg-[var(--cv-inset)] text-[var(--cv-ink)]"
          >
            <span>BPM</span>
            <span className="text-amber-600 dark:text-amber-300">
              {music?.bpm && music.bpm > 0 ? music.bpm : '—'}
            </span>
          </span>
          <span className={cn('px-2 py-1 rounded-[8px] text-[11px] font-medium border', confMeta.tone)}>
            {confMeta.label}
            {music?.beat_confidence ? ` (${Math.round(music.beat_confidence * 100)}%)` : ''}
          </span>
          {music?.audio_codec && music?.local_audio_path && (
            <span className="text-[11px] font-mono-num text-[var(--cv-ink-muted)]">
              {music.audio_codec.toUpperCase()}
              {music.audio_bitrate_kbps ? ` · ${music.audio_bitrate_kbps}k` : ''}
              {music.audio_size_bytes ? ` · ${formatBytesShort(music.audio_size_bytes)}` : ''}
            </span>
          )}
        </div>

        {/* Extract / Re-analyze CTA */}
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            type="button"
            size="sm"
            variant={music?.local_audio_path ? 'subtle' : 'primary'}
            disabled={extracting || !hasLocalVideo}
            onClick={onExtractMusic}
            data-music-extract-btn="true"
            className="h-8 px-3 text-[12px]"
          >
            {extracting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <RefreshCw className={cn('w-3.5 h-3.5', music?.local_audio_path ? '' : 'text-current')} />
            )}
            <span>
              {extracting
                ? '正在提取音轨与分析节拍...'
                : music?.local_audio_path
                  ? '重新分析节拍'
                  : '提取独立音轨与节拍'}
            </span>
          </Button>
          {!hasLocalVideo && (
            <span className="text-[11px] text-[var(--cv-ink-muted)]">
              请先在左侧点击「一键缓存本片播放」后再提取独立音轨
            </span>
          )}
        </div>
      </div>

      {/* Independent Audio Player + 48-Bar Energy Waveform */}
      {music?.local_audio_path && (
        <div className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-surface)] space-y-2.5">
          <audio
            ref={audioRef}
            src={music.local_audio_path}
            preload="metadata"
            onPlay={() => setAudioPlaying(true)}
            onPause={() => setAudioPlaying(false)}
            onEnded={() => setAudioPlaying(false)}
            onTimeUpdate={(e) => setAudioTime(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => setAudioDuration(e.currentTarget.duration || 0)}
          />
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={toggleAudioPlay}
              data-music-play-btn="true"
              className="inline-flex items-center gap-1.5 h-7.5 px-3 rounded-full bg-[var(--cv-accent)] hover:bg-[var(--cv-accent-hover)] text-[var(--cv-accent-ink)] text-[11.5px] font-semibold cursor-pointer transition-colors"
            >
              {audioPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{audioPlaying ? '暂停独立音轨' : '试听独立音轨'}</span>
            </button>
            <span className="font-mono-num text-[11px] text-[var(--cv-ink-muted)]">
              {formatClock(audioTime)} / {formatClock(effectiveDuration)}
            </span>
          </div>

          {energy.length > 0 && (
            <div className="space-y-1">
              <div
                data-music-waveform="true"
                className="relative h-14 px-1.5 py-2 rounded-[9px] border border-[var(--cv-border)] bg-[var(--cv-inset)] flex items-end gap-[2px]"
              >
                {energy.map((val, idx) => {
                  const pct = energy.length > 0 ? idx / energy.length : 0;
                  const targetSec = effectiveDuration * pct;
                  const played = effectiveDuration > 0 && audioTime >= targetSec;
                  const barStart = effectiveDuration * (idx / energy.length);
                  const barEnd = effectiveDuration * ((idx + 1) / energy.length);
                  const isHighlight = highlightBeats.some((hb) => hb >= barStart && hb < barEnd);
                  const hPct = Math.max(12, Math.min(100, val));
                  return (
                    <button
                      key={idx}
                      type="button"
                      title={`跳转到 ${formatClock(targetSec)}${isHighlight ? '（高能卡点）' : ''}`}
                      onClick={() => seekAudioOrVideo(targetSec)}
                      className="flex-1 h-full flex items-end justify-center cursor-pointer group/bar"
                    >
                      <span
                        className={cn(
                          'w-full rounded-full transition-colors',
                          isHighlight
                            ? 'bg-amber-500 group-hover/bar:bg-amber-400'
                            : played
                              ? 'bg-[var(--cv-accent)]'
                              : 'bg-[var(--cv-border-strong)] group-hover/bar:bg-[var(--cv-ink-muted)]'
                        )}
                        style={{ height: `${hPct}%` }}
                      />
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center justify-between text-[10.5px] text-[var(--cv-ink-muted)]">
                <span>点击波形柱可同步定位视频与音轨</span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-amber-500 inline-block" />
                  <span>高能卡点（{highlightBeats.length} 处）</span>
                </span>
              </div>
            </div>
          )}

          {/* Action Row */}
          <div className="flex items-center gap-1.5 flex-wrap pt-1">
            <a
              href={api.getItemMusicDownloadUrl(item.id)}
              download
              className="inline-flex items-center gap-1 h-7.5 px-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-inset)] hover:bg-[var(--cv-surface-elevated)] text-[11.5px] font-medium text-[var(--cv-ink)] no-underline"
            >
              <Download className="w-3.5 h-3.5" />
              <span>导出音轨 (.m4a)</span>
            </a>
            <button
              type="button"
              disabled={promotingClipPro}
              onClick={() => void handlePromoteMusicToClipPro()}
              className={cn(
                'inline-flex items-center gap-1 h-7.5 px-2.5 rounded-[8px] border text-[11.5px] font-semibold cursor-pointer transition-colors disabled:opacity-60',
                promotedToClipPro
                  ? 'border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                  : 'border-amber-500/35 bg-amber-500/12 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300'
              )}
            >
              {promotingClipPro ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Music2 className="w-3.5 h-3.5" />}
              <span>{promotedToClipPro ? '已存入 ClipPro 音乐库' : '存入 ClipPro 音乐库'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopyForClipPro()}
              className="inline-flex items-center gap-1 h-7.5 px-2.5 rounded-[8px] border border-sky-500/30 bg-sky-500/10 hover:bg-sky-500/20 text-[11.5px] font-medium text-sky-700 dark:text-sky-300 cursor-pointer"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>复制音乐与卡点给 Agent / ClipPro</span>
            </button>
            <button
              type="button"
              disabled={releasing}
              onClick={onReleaseMusic}
              className="inline-flex items-center gap-1 h-7.5 px-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] hover:text-[var(--cv-danger)] hover:border-[var(--cv-danger)] text-[11.5px] text-[var(--cv-ink-muted)] cursor-pointer disabled:opacity-60"
            >
              {releasing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
              <span>释放独立音轨</span>
            </button>
          </div>
        </div>
      )}

      {/* Highlight Beat Timestamps */}
      {highlightBeats.length > 0 && (
        <div className="p-3 rounded-[11px] border border-[var(--cv-border)] bg-[var(--cv-surface)] space-y-2">
          <div className="text-[11.5px] font-semibold text-[var(--cv-ink)]">
            高能节奏卡点时间戳（点一下跳转）
          </div>
          <div className="flex flex-wrap gap-1.5">
            {highlightBeats.slice(0, 20).map((sec, i) => (
              <button
                key={`${sec}-${i}`}
                type="button"
                onClick={() => seekAudioOrVideo(sec)}
                className="px-2 py-0.5 rounded-[6px] border border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20 font-mono-num text-[11px] font-semibold text-amber-700 dark:text-amber-300 cursor-pointer transition-colors"
              >
                {formatClock(sec)}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Copyright Compliance Notice */}
      <div
        data-music-compliance="true"
        className="p-2.5 rounded-[10px] border border-amber-500/28 bg-amber-500/8 flex items-start gap-2 text-[11px] leading-relaxed text-[var(--cv-ink-2)]"
      >
        <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0 mt-0.5" />
        <span>{music?.compliance_note || DEFAULT_COMPLIANCE_NOTE}</span>
      </div>
    </div>
  );
}

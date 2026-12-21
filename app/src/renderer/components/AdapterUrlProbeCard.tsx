import * as React from 'react';
import {
  CheckCircle2,
  Copy,
  FolderOpen,
  KeyRound,
  Link2,
  Loader2,
  Radar,
  ShieldAlert,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, type AdapterInfo, type AdapterProbeResult } from '@/lib/api';
import { cn, copyToClipboard } from '@/lib/utils';
import { Button } from './ui/button';

interface AdapterUrlProbeCardProps {
  adapters: AdapterInfo[];
  onTriggerLogin?: (adapter: AdapterInfo) => void;
  onOpenEnvGuide?: () => void;
}

const QUICK_PLATFORMS = [
  { id: 'auto', label: '自动识别' },
  { id: 'douyin', label: '抖音' },
  { id: 'bilibili', label: 'B站' },
  { id: 'xiaohongshu', label: '小红书' },
  { id: 'kuaishou', label: '快手' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'channels', label: '视频号' },
];

function previewDetectedPlatform(raw: string): string {
  const s = raw.toLowerCase();
  if (!s.trim()) return '';
  if (s.includes('douyin.com') || s.includes('iesdouyin.com')) return '抖音';
  if (s.includes('bilibili.com') || s.includes('b23.tv')) return 'B站';
  if (s.includes('xiaohongshu.com') || s.includes('xhslink.com')) return '小红书';
  if (s.includes('kuaishou.com') || s.includes('chenzhongtech.com')) return '快手';
  if (s.includes('youtube.com') || s.includes('youtu.be')) return 'YouTube';
  if (s.includes('channels.weixin.qq.com') || /\.(mp4|mov|mkv|webm)$/i.test(s.trim())) return '微信视频号';
  return '';
}

function formatSec(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '';
  const total = Math.round(sec);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function AdapterUrlProbeCard({
  adapters,
  onTriggerLogin,
  onOpenEnvGuide,
}: AdapterUrlProbeCardProps) {
  const [rawUrl, setRawUrl] = React.useState('');
  const [platform, setPlatform] = React.useState('auto');
  const [probing, setProbing] = React.useState(false);
  const [result, setResult] = React.useState<AdapterProbeResult | null>(null);

  const detectedLabel = React.useMemo(() => previewDetectedPlatform(rawUrl), [rawUrl]);

  const runProbe = async (override?: { url?: string; platform?: string }) => {
    const nextUrl = override?.url !== undefined ? override.url : rawUrl.trim();
    const nextPlat = override?.platform !== undefined ? override.platform : platform;
    if (!nextUrl && nextPlat !== 'channels') {
      toast.info('请先粘贴一条短视频链接或手机分享口令（或点「自测视频号收件箱」）');
      return;
    }
    setProbing(true);
    try {
      const res = await api.probeAdapterUrl({ url: nextUrl, platform: nextPlat });
      setResult(res);
      if (res.ok) {
        toast.success(`${res.platform_name || '平台'}单链接连通性自测通过（${res.elapsed_ms}ms）`);
      } else {
        toast.error(res.reason || '探测未通过，请查看下方诊断建议');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '探测请求失败';
      setResult({
        ok: false,
        platform: nextPlat === 'auto' ? '' : nextPlat,
        platform_name: '',
        status: 'request_error',
        clean_url: nextUrl,
        elapsed_ms: 0,
        auth_file_exists: false,
        checks: [{ name: '请求发送', ok: false, detail: msg }],
        preview: null,
        reason: msg,
        suggestion: '请检查链接是否来自 6 大官方短视频平台，或稍后重试。',
        agent_prompt: '',
      });
      toast.error(msg);
    } finally {
      setProbing(false);
    }
  };

  const matchedAdapter = result?.platform
    ? adapters.find((a) => a.id === result.platform) || null
    : null;

  return (
    <section
      data-adapter-probe="true"
      className="p-3.5 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-3"
    >
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="space-y-0.5">
          <div className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--cv-ink)]">
            <Radar className="w-4 h-4 text-[var(--cv-accent)]" />
            <span>单链接 6 平台连通性自测器</span>
            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-[var(--cv-accent-soft)] text-[var(--cv-accent)]">
              只读探测 · 不下大视频
            </span>
          </div>
          <p className="text-[11.5px] text-[var(--cv-ink-muted)] m-0">
            粘贴任意抖音 / B站 / 小红书 / 快手 / YouTube 公开链接或手机 App 分享口令，一键实测适配器解析、登录态、字幕与视频流是否畅通。
          </p>
        </div>
        <Button
          size="sm"
          variant="subtle"
          disabled={probing}
          onClick={() => void runProbe({ url: '', platform: 'channels' })}
        >
          <FolderOpen className="w-3.5 h-3.5" />
          <span>自测视频号收件箱</span>
        </Button>
      </div>

      <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
        <select
          value={platform}
          onChange={(e) => setPlatform(e.target.value)}
          aria-label="选择测试平台"
          className="h-9 px-2.5 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px] text-[var(--cv-ink)] cursor-pointer shrink-0"
        >
          {QUICK_PLATFORMS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>

        <div className="relative flex-1 min-w-[200px]">
          <Link2 className="w-3.5 h-3.5 text-[var(--cv-ink-muted)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={rawUrl}
            onChange={(e) => setRawUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !probing) void runProbe();
            }}
            placeholder="粘贴视频链接或整段分享口令，如 https://www.bilibili.com/video/BV..."
            className="w-full h-9 pl-8 pr-16 rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] text-[12px] text-[var(--cv-ink)] placeholder:text-[var(--cv-ink-muted)] outline-none focus:border-[var(--cv-accent)]"
          />
          {detectedLabel && (
            <span className="absolute right-2 top-1/2 -translate-y-1/2 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[var(--cv-accent-soft)] text-[var(--cv-accent)]">
              {detectedLabel}
            </span>
          )}
        </div>

        <Button
          size="sm"
          variant="primary"
          disabled={probing}
          onClick={() => void runProbe()}
          className="h-9 px-3.5 shrink-0"
        >
          {probing ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
          <span>{probing ? '探测中...' : '真实探测'}</span>
        </Button>
      </div>

      {result && (
        <div
          className={cn(
            'rounded-[10px] border p-3 space-y-2.5 text-[12px]',
            result.ok
              ? 'border-emerald-500/35 bg-emerald-500/8'
              : result.status === 'captcha_blocked' || result.status === 'auth_expired'
                ? 'border-amber-500/40 bg-amber-500/8'
                : 'border-rose-500/35 bg-rose-500/8'
          )}
        >
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="inline-flex items-center gap-1.5 font-semibold text-[var(--cv-ink)]">
              {result.ok ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              ) : result.status === 'captcha_blocked' || result.status === 'auth_expired' ? (
                <ShieldAlert className="w-4 h-4 text-amber-500" />
              ) : (
                <XCircle className="w-4 h-4 text-rose-500" />
              )}
              <span>
                {result.ok
                  ? `${result.platform_name} 连通正常`
                  : `${result.platform_name || '探测'} 未通过（${result.status}）`}
              </span>
            </div>
            {result.elapsed_ms > 0 && (
              <span className="font-mono-num text-[11px] text-[var(--cv-ink-muted)]">
                耗时 {result.elapsed_ms}ms
              </span>
            )}
          </div>

          <ul className="space-y-1 m-0 pl-0 list-none">
            {result.checks.map((ck, idx) => (
              <li key={`${ck.name}-${idx}`} className="flex items-start gap-2 text-[11.5px]">
                <span className={cn('mt-0.5 shrink-0 font-bold', ck.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500')}>
                  {ck.ok ? '✓' : '✕'}
                </span>
                <span className="text-[var(--cv-ink-2)]">
                  <strong className="text-[var(--cv-ink)] mr-1.5">{ck.name}</strong>
                  {ck.detail}
                </span>
              </li>
            ))}
          </ul>

          {result.preview && (
            <div className="rounded-[8px] border border-[var(--cv-border)] bg-[var(--cv-surface)] p-2.5 space-y-1">
              <div className="font-semibold text-[12.5px] text-[var(--cv-ink)] line-clamp-1">
                {result.preview.title || '（无标题元数据）'}
              </div>
              <div className="flex items-center gap-2 flex-wrap text-[11px] text-[var(--cv-ink-muted)]">
                {result.preview.author && <span>@{result.preview.author}</span>}
                {result.preview.duration_sec > 0 && (
                  <span className="font-mono-num">时长 {formatSec(result.preview.duration_sec)}</span>
                )}
                <span className="px-1.5 py-0.2 rounded bg-[var(--cv-inset)] text-[var(--cv-ink-2)]">
                  {result.preview.media_kind === 'image_note'
                    ? `图文笔记(${result.preview.slide_count}图)`
                    : '视频'}
                </span>
                {result.preview.has_stream && (
                  <span className="px-1.5 py-0.2 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                    流可用
                  </span>
                )}
                {result.preview.has_official_subtitle && (
                  <span className="px-1.5 py-0.2 rounded bg-sky-500/15 text-sky-700 dark:text-sky-300">
                    官方/AI字幕
                  </span>
                )}
                {result.preview.comments_available && (
                  <span className="px-1.5 py-0.2 rounded bg-violet-500/15 text-violet-700 dark:text-violet-300">
                    支持热评
                  </span>
                )}
              </div>
            </div>
          )}

          {!result.ok && result.suggestion && (
            <div className="space-y-2">
              <p className="text-[11.5px] text-[var(--cv-ink-2)] m-0 leading-relaxed">
                建议：{result.suggestion}
              </p>
              <div className="flex items-center gap-2 flex-wrap">
                {matchedAdapter && onTriggerLogin && (result.status === 'auth_expired' || result.status === 'captcha_blocked') && (
                  <Button size="sm" variant="subtle" onClick={() => onTriggerLogin(matchedAdapter)}>
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>去扫码登录 {matchedAdapter.short}</span>
                  </Button>
                )}
                {result.status === 'dependency_missing' && onOpenEnvGuide && (
                  <Button size="sm" variant="subtle" onClick={onOpenEnvGuide}>
                    <span>打开本机环境自检</span>
                  </Button>
                )}
                {result.agent_prompt && (
                  <Button
                    size="sm"
                    variant="subtle"
                    onClick={async () => {
                      await copyToClipboard(result.agent_prompt);
                      toast.success('已复制排查指令，直接粘贴发给你的 Agent 即可');
                    }}
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>复制诊断指令问 Agent</span>
                  </Button>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

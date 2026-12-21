import * as React from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  Loader2,
  RefreshCw,
  Terminal,
  TriangleAlert,
  Wrench,
} from 'lucide-react';
import { toast } from 'sonner';
import { api, type DoctorReport, type EnvInstallAction, type EnvInstallStatus } from '@/lib/api';
import { cn, copyToClipboard } from '@/lib/utils';
import { Button } from './ui/button';

export function EnvSetupWizardCard() {
  const [report, setReport] = React.useState<DoctorReport | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [useMirror, setUseMirror] = React.useState(true);
  const [whisperModel, setWhisperModel] = React.useState<'tiny' | 'base' | 'small' | 'medium'>('small');
  const [job, setJob] = React.useState<EnvInstallStatus | null>(null);
  const [starting, setStarting] = React.useState(false);
  const logRef = React.useRef<HTMLPreElement | null>(null);
  const prevRunningRef = React.useRef(false);

  const fetchReport = React.useCallback(async (refresh = false) => {
    setLoading(true);
    try {
      const [docRes, stRes] = await Promise.all([api.getDoctorReport(refresh), api.getEnvInstallStatus()]);
      if (docRes.ok) setReport(docRes.report);
      if (stRes.ok) setJob(stRes);
    } catch {
      // Keep UI resilient when offline/mocked
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void fetchReport(false);
  }, [fetchReport]);

  React.useEffect(() => {
    if (!job?.running) {
      if (prevRunningRef.current) {
        prevRunningRef.current = false;
        void fetchReport(true);
        if (job?.job_ok) toast.success(job.summary || '环境任务已完成');
        else if (job?.job_ok === false) toast.error(job.summary || '部分环境步骤未完成，请查看日志');
      }
      return;
    }
    prevRunningRef.current = true;
    const t = window.setInterval(async () => {
      if (document.hidden) return;
      try {
        const st = await api.getEnvInstallStatus();
        if (st.ok) setJob(st);
      } catch {}
    }, 1200);
    return () => window.clearInterval(t);
  }, [job?.running, job?.job_ok, job?.summary, fetchReport]);

  React.useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [job?.logs?.length]);

  const handleRun = async (action: EnvInstallAction) => {
    if (starting || job?.running) return;
    setStarting(true);
    try {
      const res = await api.startEnvInstall({
        action,
        use_mirror: useMirror,
        whisper_model: whisperModel,
      });
      setJob(res);
      toast.info(`已启动：${res.label}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '启动安装任务失败');
    } finally {
      setStarting(false);
    }
  };

  const pythonReady = Boolean(report?.python?.ok);
  const missingPkgs = report?.missing_pip_packages ?? [];
  const depsReady = pythonReady && missingPkgs.length === 0;
  const whisperReady = Boolean(report?.whisper_models?.cached);
  const ffmpegReady = Boolean(report?.ffmpeg?.ok && report?.ffprobe?.ok);
  const browserReady = Boolean(report?.browser?.ok);
  const busy = Boolean(starting || job?.running);

  const pills = [
    {
      label: 'Python 3',
      ok: pythonReady,
      detail: pythonReady ? report?.python.version : '未检测到',
    },
    {
      label: 'FFmpeg / FFprobe',
      ok: ffmpegReady,
      detail: ffmpegReady ? '已就绪' : '缺少组件',
    },
    {
      label: '穿透库 & yt-dlp',
      ok: depsReady,
      detail: depsReady ? '全部齐备' : `缺 ${missingPkgs.length} 项`,
    },
    {
      label: '浏览器内核',
      ok: browserReady,
      detail: browserReady ? report?.browser.via : '未就绪',
    },
    {
      label: 'Whisper 本地模型',
      ok: whisperReady,
      detail: whisperReady ? (report?.whisper_models?.models || []).slice(0, 2).join(', ') : '未预下载',
    },
    {
      label: 'GPU CUDA 加速',
      ok: Boolean(report?.python?.cuda),
      detail: report?.python?.cuda ? '已启用' : 'CPU 模式',
      optional: true,
    },
  ];

  return (
    <section className="p-4 rounded-[12px] border border-[var(--cv-border)] bg-[var(--cv-inset)] space-y-3">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div className="space-y-0.5 min-w-0">
          <div className="flex items-center gap-1.5 text-[12.5px] font-bold text-[var(--cv-ink)]">
            <Wrench className="w-4 h-4 text-[var(--cv-accent)] shrink-0" />
            <span>本机运行环境自检 & 一键国内镜像补齐（可选）</span>
          </div>
          <p className="m-0 text-[11.5px] text-[var(--cv-ink-muted)] leading-relaxed">
            新电脑缺 Python / FFmpeg / Whisper 模型？可点下方按钮直装，或直接点「复制让 Agent 帮我装」。
          </p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <Button
            size="sm"
            variant="ghost"
            disabled={loading}
            onClick={() => void fetchReport(true)}
          >
            <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
            <span>重新检测</span>
          </Button>
          <Button
            size="sm"
            variant="subtle"
            onClick={async () => {
              await copyToClipboard(
                '帮我检查本机 ClipVault 运行环境（运行 doctor --json），缺 Python/FFmpeg/yt-dlp/Whisper 模型或浏览器内核的话优先用国内镜像帮我装好，最后用大白话告诉我结果。'
              );
              toast.success('已复制环境安装指令，粘贴给你的 Agent 即可');
            }}
          >
            <Copy className="w-3 h-3" />
            <span>复制让 Agent 帮我装</span>
          </Button>
        </div>
      </div>

      {/* 6 Status Pills */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {pills.map((p) => (
          <div
            key={p.label}
            className="px-2.5 py-2 rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-surface)] flex items-center justify-between gap-2 text-[11.5px]"
          >
            <div className="min-w-0">
              <div className="font-semibold text-[var(--cv-ink)] truncate">{p.label}</div>
              <div className="text-[10.5px] text-[var(--cv-ink-muted)] truncate">{p.detail || '检测中...'}</div>
            </div>
            {p.ok ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
            ) : p.optional ? (
              <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--cv-inset)] text-[var(--cv-ink-muted)] shrink-0">可选</span>
            ) : (
              <TriangleAlert className="w-4 h-4 text-amber-500 shrink-0" />
            )}
          </div>
        ))}
      </div>

      {/* Controls */}
      <div className="flex items-center justify-between gap-2.5 flex-wrap pt-0.5">
        <label className="inline-flex items-center gap-2 text-[11.5px] text-[var(--cv-ink-2)] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={useMirror}
            onChange={(e) => setUseMirror(e.target.checked)}
            disabled={busy}
            className="w-3.5 h-3.5 accent-[var(--cv-accent)]"
          />
          <span>使用国内加速镜像（清华 PyPI / HF-Mirror）</span>
        </label>

        <div className="flex items-center gap-1.5 flex-wrap">
          <Button
            size="sm"
            variant={depsReady ? 'subtle' : 'primary'}
            disabled={busy || !pythonReady}
            onClick={() => void handleRun('pip_deps')}
          >
            {job?.running && job.action === 'pip_deps' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Download className="w-3.5 h-3.5" />
            )}
            <span>{depsReady ? '升级/核验 Python 依赖' : '一键装 Python 依赖'}</span>
          </Button>

          <div className="inline-flex items-center rounded-lg border border-[var(--cv-border)] bg-[var(--cv-surface)] overflow-hidden">
            <select
              value={whisperModel}
              onChange={(e) => setWhisperModel(e.target.value as 'tiny' | 'base' | 'small' | 'medium')}
              disabled={busy}
              className="h-7 px-2 bg-transparent text-[11px] text-[var(--cv-ink)] outline-none cursor-pointer"
              title="选择要预下载的 Whisper 模型尺寸"
            >
              <option value="tiny">tiny (~75MB)</option>
              <option value="base">base (~145MB)</option>
              <option value="small">small (~465MB 推荐)</option>
              <option value="medium">medium (~1.5GB)</option>
            </select>
            <button
              type="button"
              disabled={busy || !pythonReady}
              onClick={() => void handleRun('whisper_model')}
              className="h-7 px-2.5 text-[11.5px] font-medium border-l border-[var(--cv-border)] hover:bg-[var(--cv-inset)] text-[var(--cv-ink)] disabled:opacity-50 cursor-pointer"
            >
              {job?.running && job.action === 'whisper_model' ? '下载中...' : '预下 Whisper'}
            </button>
          </div>

          {!ffmpegReady && report?.winget_available && (
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void handleRun('ffmpeg_winget')}>
              <Download className="w-3.5 h-3.5" />
              <span>winget 装 FFmpeg</span>
            </Button>
          )}
          {!browserReady && pythonReady && (
            <Button size="sm" variant="primary" disabled={busy} onClick={() => void handleRun('playwright_browser')}>
              <Download className="w-3.5 h-3.5" />
              <span>装 Chromium</span>
            </Button>
          )}
        </div>
      </div>

      {/* Real Log Output & Progress Bar */}
      {job && (job.running || (job.logs && job.logs.length > 0)) && (
        <div className="rounded-[10px] border border-[var(--cv-border)] bg-[var(--cv-surface)] overflow-hidden">
          <div className="px-3 py-1.5 border-b border-[var(--cv-border)] flex items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-1.5 text-[var(--cv-ink)] font-medium min-w-0 truncate">
              <Terminal className="w-3.5 h-3.5 text-[var(--cv-accent)] shrink-0" />
              <span className="truncate">{job.summary || job.label}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono-num text-[10.5px] text-[var(--cv-ink-muted)] shrink-0">
                {job.running
                  ? job.progress_pct !== null
                    ? `${job.progress_pct}%`
                    : '执行中...'
                  : job.job_ok
                    ? '已完成'
                    : '需排查'}
              </span>
              {job.running && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await api.cancelEnvInstall();
                      if (res.ok) setJob(res);
                      toast.info('已发送取消指令，正在中止任务');
                    } catch {}
                  }}
                  className="px-1.5 py-0.5 rounded border border-rose-500/40 bg-rose-500/10 text-[10px] font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 cursor-pointer"
                >
                  取消任务
                </button>
              )}
            </div>
          </div>
          {job.running && (
            <div className="h-1 w-full bg-[var(--cv-inset)] overflow-hidden">
              {job.progress_pct !== null ? (
                <div
                  className="h-full bg-[var(--cv-accent)] transition-all duration-300"
                  style={{ width: `${Math.max(4, Math.min(100, job.progress_pct))}%` }}
                />
              ) : (
                <div className="h-full w-1/3 bg-[var(--cv-accent)]/80 animate-pulse" />
              )}
            </div>
          )}
          <pre
            ref={logRef}
            className="m-0 p-2.5 max-h-[140px] overflow-y-auto cv-scroller font-mono text-[10.5px] leading-relaxed text-[var(--cv-ink-2)] whitespace-pre-wrap break-all"
          >
            {(job.logs || []).join('\n')}
          </pre>
        </div>
      )}
    </section>
  );
}

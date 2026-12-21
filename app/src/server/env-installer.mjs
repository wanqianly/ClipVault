import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { resolvePythonBin } from './paths.mjs';

export const ALLOWED_ENV_ACTIONS = ['pip_deps', 'whisper_model', 'playwright_browser', 'ffmpeg_winget'];
const ALLOWED_WHISPER_MODELS = ['tiny', 'base', 'small', 'medium', 'large-v3-turbo'];

const MAX_LOG_LINES = 150;
const SUBPROCESS_TIMEOUT_MS = 12 * 60 * 1000;

let activeChild = null;
let cancelRequested = false;

const ACTION_LABELS = {
  pip_deps: '安装 Python 穿透依赖与 yt-dlp',
  whisper_model: '预下载 Whisper 本地语音识别模型',
  playwright_browser: '安装 Playwright Chromium 浏览器内核',
  ffmpeg_winget: '通过 winget 安装 FFmpeg / FFprobe',
};

let state = {
  running: false,
  action: '',
  label: '',
  use_mirror: true,
  whisper_model: 'small',
  job_ok: null,
  exit_code: null,
  progress_pct: null,
  started_at: '',
  finished_at: '',
  summary: '',
  logs: [],
};

function pushLog(rawChunk) {
  const text = String(rawChunk || '');
  const lines = text.split(/\r?\n|\r/);
  for (const rawLine of lines) {
    const line = rawLine.trimEnd();
    if (!line.trim()) continue;
    state.logs.push(line.slice(0, 260));
    if (state.logs.length > MAX_LOG_LINES) {
      state.logs = state.logs.slice(-MAX_LOG_LINES);
    }
    const pctMatch = line.match(/\b(\d{1,3})%/);
    if (pctMatch) {
      const val = Number(pctMatch[1]);
      if (Number.isFinite(val) && val >= 0 && val <= 100) {
        state.progress_pct = val;
      }
    }
  }
}

export function getInstallStatus() {
  return {
    ...state,
    logs: [...state.logs],
  };
}

function runSubprocess(bin, args, envPatch = {}) {
  return new Promise((resolve) => {
    let settled = false;
    let timeoutId = null;
    let child;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      if (timeoutId) clearTimeout(timeoutId);
      if (activeChild === child) activeChild = null;
      resolve(res);
    };
    try {
      child = spawn(bin, args, {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          ...process.env,
          PYTHONUNBUFFERED: '1',
          PIP_DISABLE_PIP_VERSION_CHECK: '1',
          ...envPatch,
        },
      });
      activeChild = child;
    } catch (err) {
      pushLog(`[错误] 启动失败: ${err?.message || err}`);
      finish({ code: -1, error: String(err?.message || err) });
      return;
    }
    timeoutId = setTimeout(() => {
      pushLog('[错误] 子进程执行超时（12 分钟），已自动中止');
      try { child.kill(); } catch {}
      finish({ code: -1, error: 'timeout' });
    }, SUBPROCESS_TIMEOUT_MS);
    timeoutId.unref?.();
    child.stdout?.on('data', (d) => pushLog(d.toString('utf8')));
    child.stderr?.on('data', (d) => pushLog(d.toString('utf8')));
    child.on('error', (err) => {
      pushLog(`[错误] 进程异常: ${err?.message || err}`);
      finish({ code: -1, error: String(err?.message || err) });
    });
    child.on('close', (code) => finish({ code: code ?? -1 }));
  });
}

export function cancelInstallJob() {
  if (!state.running) {
    return { ok: true, cancelled: false, ...getInstallStatus() };
  }
  cancelRequested = true;
  pushLog('[ClipVault] 收到取消请求，正在中止当前安装任务...');
  if (activeChild) {
    try { activeChild.kill(); } catch {}
  }
  return { ok: true, cancelled: true, ...getInstallStatus() };
}

export function startInstallJob({
  action,
  appRoot,
  useMirror = true,
  whisperModel = 'small',
  onUpdate = () => {},
} = {}) {
  if (!ALLOWED_ENV_ACTIONS.includes(action)) {
    return { ok: false, status: 400, error: `不支持的安装动作: ${action}` };
  }
  if (state.running) {
    return { ok: false, status: 409, error: `当前正在执行「${state.label}」，请等待完成后再操作` };
  }

  const safeModel = ALLOWED_WHISPER_MODELS.includes(whisperModel) ? whisperModel : 'small';
  const mirrorOn = useMirror !== false;
  cancelRequested = false;

  state = {
    running: true,
    action,
    label: ACTION_LABELS[action] || action,
    use_mirror: mirrorOn,
    whisper_model: safeModel,
    job_ok: null,
    exit_code: null,
    progress_pct: null,
    started_at: new Date().toISOString(),
    finished_at: '',
    summary: `正在执行：${ACTION_LABELS[action] || action}...`,
    logs: [`[ClipVault] 开始任务：${ACTION_LABELS[action] || action}${mirrorOn ? '（国内加速镜像）' : '（官方源）'}`],
  };

  const notify = () => {
    try {
      onUpdate(getInstallStatus());
    } catch {}
  };
  notify();

  const timer = setInterval(notify, 900);

  void (async () => {
    let finalCode = -1;
    let summaryText = '';
    try {
      if (action === 'ffmpeg_winget') {
        pushLog('[ClipVault] 调用 winget 安装 Gyan.FFmpeg...');
        const r = await runSubprocess('winget', [
          'install',
          '--id',
          'Gyan.FFmpeg',
          '-e',
          '--accept-source-agreements',
          '--accept-package-agreements',
        ]);
        finalCode = r.code;
        summaryText =
          finalCode === 0
            ? 'FFmpeg 安装完成（若自检暂未识别，重启 ClipVault 即可刷新环境变量）'
            : 'FFmpeg 安装未成功，请查看日志或让 Agent 协助排查';
      } else {
        const py = resolvePythonBin();
        if (!py.ok) {
          pushLog('[错误] 未检测到可用的 Python 3，请先安装 Python 3.10+ 或点击「复制让 Agent 帮我装」');
          finalCode = -1;
          summaryText = '未检测到 Python 3 环境';
        } else if (action === 'pip_deps') {
          const reqFile = path.join(appRoot, 'requirements.txt');
          const baseArgs = [...py.prefixArgs, '-m', 'pip', 'install', ...(fs.existsSync(reqFile)
            ? ['-r', reqFile]
            : ['opencv-python', 'pillow', 'numpy', 'scenedetect', 'faster-whisper', 'playwright', 'yt-dlp'])];
          if (mirrorOn) {
            pushLog('[ClipVault] 优先使用清华 PyPI 镜像源安装...');
            let r = await runSubprocess(py.bin, [
              ...baseArgs,
              '-i',
              'https://pypi.tuna.tsinghua.edu.cn/simple',
              '--trusted-host',
              'pypi.tuna.tsinghua.edu.cn',
            ]);
            if (r.code !== 0) {
              pushLog('[ClipVault] 清华镜像未成功，自动回退官方 PyPI 源重试...');
              r = await runSubprocess(py.bin, baseArgs);
            }
            finalCode = r.code;
          } else {
            const r = await runSubprocess(py.bin, baseArgs);
            finalCode = r.code;
          }
          summaryText = finalCode === 0 ? 'Python 依赖与 yt-dlp 安装完成！' : '部分依赖安装失败，请查看上方日志';
        } else if (action === 'playwright_browser') {
          pushLog('[ClipVault] 正在安装 Playwright Chromium 内核（通常 Windows 会优先复用自带 Edge）...');
          const r = await runSubprocess(py.bin, [...py.prefixArgs, '-m', 'playwright', 'install', 'chromium']);
          finalCode = r.code;
          summaryText = finalCode === 0 ? 'Chromium 浏览器内核安装完成！' : 'Chromium 安装未完成，请查看日志';
        } else if (action === 'whisper_model') {
          pushLog(`[ClipVault] 正在预下载 Whisper 模型「${safeModel}」${mirrorOn ? '（HF-Mirror 加速）' : '（HuggingFace 官方源）'}...`);
          const script = `from faster_whisper import WhisperModel; print('Downloading/loading faster-whisper-${safeModel}...'); WhisperModel('${safeModel}', device='cpu', compute_type='int8'); print('WHISPER_MODEL_READY')`;
          const envPatch = mirrorOn ? { HF_ENDPOINT: 'https://hf-mirror.com' } : {};
          const r = await runSubprocess(py.bin, [...py.prefixArgs, '-c', script], envPatch);
          finalCode = r.code;
          summaryText =
            finalCode === 0
              ? `Whisper「${safeModel}」模型已缓存就绪！`
              : `Whisper「${safeModel}」下载未完成，请查看日志或切换镜像`;
        }
      }
    } catch (err) {
      pushLog(`[错误] ${err?.message || err}`);
      summaryText = `执行异常：${err?.message || err}`;
      finalCode = -1;
    } finally {
      clearInterval(timer);
      const wasCancelled = cancelRequested;
      cancelRequested = false;
      activeChild = null;
      const finalSummary = wasCancelled ? '任务已手动取消' : summaryText;
      state = {
        ...state,
        running: false,
        job_ok: wasCancelled ? false : finalCode === 0,
        exit_code: finalCode,
        progress_pct: !wasCancelled && finalCode === 0 ? 100 : state.progress_pct,
        finished_at: new Date().toISOString(),
        summary: finalSummary,
        logs: [...state.logs, `[ClipVault] 任务结束（exit=${finalCode}）：${finalSummary}`].slice(-MAX_LOG_LINES),
      };
      notify();
    }
  })();

  return { ok: true, status: 200, ...getInstallStatus() };
}

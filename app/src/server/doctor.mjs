#!/usr/bin/env node
/**
 * ClipVault 环境自检器（doctor.mjs）
 * 任何 Agent 在首次部署 ClipVault 时先运行此脚本，
 * 即可拿到精确的 JSON 诊断结果：依赖状态、可用浏览器内核（含 Windows Edge 回退）、
 * 前端是否已构建、统一数据目录、已安装平台适配器与登录态。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { listAdapters } from '../adapters/registry.mjs';
import { resolvePythonBin, resolveRuntimePaths } from './paths.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '../..');
const RUNTIME = resolveRuntimePaths(APP_ROOT);
const DATA_DIR = RUNTIME.dataDir;
const CONFIG_PATH = RUNTIME.configPath;
const DB_PATH = RUNTIME.dbPath;
const AUTH_DIR = RUNTIME.authDir;

function tryCmd(bin, args = ['--version']) {
  try {
    const out = execFileSync(bin, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 6000 });
    return { ok: true, output: (out || '').trim().split(/\r?\n/)[0].slice(0, 100) };
  } catch {
    return { ok: false, output: '' };
  }
}

function findFfmpeg() {
  const candidates = [
    process.env.FFMPEG_PATH,
    'ffmpeg',
    'C:\\ffmpeg\\bin\\ffmpeg.exe',
    'C:\\Program Files\\ffmpeg\\bin\\ffmpeg.exe',
  ].filter(Boolean);
  for (const c of candidates) {
    const r = tryCmd(c, ['-version']);
    if (r.ok) return { ok: true, path: c, version: r.output };
  }
  return { ok: false, path: '', version: '' };
}

function findFfprobe(ffmpegPath = '') {
  const candidates = [
    process.env.FFPROBE_PATH,
    ffmpegPath && /ffmpeg(\.exe)?$/i.test(ffmpegPath) ? ffmpegPath.replace(/ffmpeg(\.exe)?$/i, 'ffprobe$1') : '',
    'ffprobe',
    'C:\\ffmpeg\\bin\\ffprobe.exe',
    'C:\\Program Files\\ffmpeg\\bin\\ffprobe.exe',
  ].filter(Boolean);
  for (const c of candidates) {
    const r = tryCmd(c, ['-version']);
    if (r.ok) return { ok: true, path: c, version: r.output };
  }
  return { ok: false, path: '', version: '' };
}

function findYtDlp(pythonBinInfo) {
  const cli = tryCmd('yt-dlp', ['--version']);
  if (cli.ok) return { ok: true, via: 'cli', bin: 'yt-dlp', version: cli.output };
  if (pythonBinInfo?.ok && pythonBinInfo.bin) {
    const pyBin = String(pythonBinInfo.rawBin || pythonBinInfo.bin).trim();
    const prefix = Array.isArray(pythonBinInfo.prefixArgs) ? pythonBinInfo.prefixArgs : [];
    const mod = tryCmd(pyBin, [...prefix, '-m', 'yt_dlp', '--version']);
    if (mod.ok) return { ok: true, via: 'python-module', bin: `${pyBin} -m yt_dlp`, version: mod.output };
  }
  return { ok: false, via: 'missing', bin: '', version: '' };
}

function findSystemBrowser() {
  const edgePaths = [
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const p of edgePaths) {
    if (fs.existsSync(p)) return { ok: true, via: 'msedge', path: p };
  }
  const chromePaths = [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  ];
  for (const p of chromePaths) {
    if (fs.existsSync(p)) return { ok: true, via: 'chrome', path: p };
  }
  return { ok: false, via: 'missing', path: '' };
}

function checkPythonStack() {
  const py = resolvePythonBin();
  if (!py.ok) return { ok: false, bin: '', version: '', modules: {}, cuda: false, playwright_chromium: false };
  try {
    const script = `
import json, importlib, os
from pathlib import Path
mods = {}
for m in ['cv2', 'PIL', 'numpy', 'scenedetect', 'faster_whisper', 'playwright']:
    try:
        importlib.import_module(m)
        mods[m] = True
    except Exception:
        mods[m] = False
cuda = False
try:
    import ctranslate2
    cuda = ctranslate2.get_cuda_device_count() > 0
except Exception:
    cuda = False
pw_chromium = False
try:
    cache = Path(os.environ.get('LOCALAPPDATA', '')) / 'ms-playwright'
    if cache.exists():
        pw_chromium = any(p.name.startswith('chromium') for p in cache.iterdir() if p.is_dir())
except Exception:
    pw_chromium = False
print(json.dumps({'modules': mods, 'cuda': cuda, 'playwright_chromium': pw_chromium}))
`;
    const out = execFileSync(py.bin, [...py.prefixArgs, '-c', script], { encoding: 'utf8', timeout: 10000 });
    const parsed = JSON.parse(out.trim());
    return {
      ok: true,
      bin: [py.bin, ...py.prefixArgs].join(' '),
      rawBin: py.bin,
      prefixArgs: py.prefixArgs,
      version: py.version,
      modules: parsed.modules,
      cuda: parsed.cuda,
      playwright_chromium: Boolean(parsed.playwright_chromium),
    };
  } catch (err) {
    return { ok: true, bin: py.bin, version: py.version, modules: {}, cuda: false, playwright_chromium: false, error: String(err.message || err) };
  }
}

function checkAdaptersAuth() {
  const adapters = listAdapters();
  const auth = {};
  for (const ad of adapters) {
    const primary = path.join(AUTH_DIR, `${ad.id}_cookies.json`);
    const fallback = path.join(AUTH_DIR, `${ad.id}_state.json`);
    const found = [primary, fallback].find((p) => fs.existsSync(p) && fs.statSync(p).size > 20);
    auth[ad.id] = {
      name: ad.name || ad.id,
      connected: Boolean(found),
      storage_path: found || primary,
      scopes: ad.scopes || ['favorite', 'like'],
    };
  }
  return { adapters: adapters.map((a) => ({ id: a.id, name: a.name, short: a.short || a.name, scopes: a.scopes || [] })), auth };
}

function findWhisperModelCache() {
  const dirs = [
    process.env.HF_HOME ? path.join(process.env.HF_HOME, 'hub') : '',
    process.env.HF_HOME || '',
    path.join(os.homedir(), '.cache', 'huggingface', 'hub'),
    path.join(os.homedir(), '.cache', 'huggingface'),
  ].filter(Boolean);
  const uniqueDirs = [...new Set(dirs.map((d) => path.resolve(d)))];
  const models = [];
  let foundDir = uniqueDirs[0] || '';
  for (const dir of uniqueDirs) {
    if (!fs.existsSync(dir)) continue;
    if (!foundDir) foundDir = dir;
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        const m = entry.name.match(/^models--(?:Systran|guillaumekln)--faster-whisper-(.+)$/i);
        if (!m) continue;
        const snapDir = path.join(dir, entry.name, 'snapshots');
        if (fs.existsSync(snapDir) && fs.readdirSync(snapDir).length > 0) {
          models.push(m[1]);
          foundDir = dir;
        }
      }
    } catch {}
  }
  const uniqueModels = [...new Set(models)];
  return { cached: uniqueModels.length > 0, models: uniqueModels, cache_dir: foundDir };
}

function checkWinget() {
  const r = tryCmd('winget', ['--version']);
  return { ok: r.ok, version: r.output };
}

export function runDoctorCheck() {
  const ffmpeg = findFfmpeg();
  const ffprobe = findFfprobe(ffmpeg.path);
  const python = checkPythonStack();
  const ytDlp = findYtDlp(python);
  const sysBrowser = findSystemBrowser();
  const whisperModels = findWhisperModelCache();
  const winget = checkWinget();
  const { adapters, auth } = checkAdaptersAuth();

  const browserReady = Boolean(python.playwright_chromium || sysBrowser.ok);
  const browserVia = python.playwright_chromium ? 'playwright-chromium' : sysBrowser.via;
  const uiBuilt = fs.existsSync(path.join(APP_ROOT, 'dist', 'renderer', 'index.html'));
  const reqFile = path.join(APP_ROOT, 'requirements.txt');

  const missingPython = Object.entries(python.modules || {})
    .filter(([, ok]) => !ok)
    .map(([name]) => (name === 'cv2' ? 'opencv-python' : name === 'PIL' ? 'pillow' : name === 'faster_whisper' ? 'faster-whisper' : name));
  if (!ytDlp.ok) missingPython.push('yt-dlp');

  const readyForPenetration =
    ffmpeg.ok &&
    python.ok &&
    Boolean(python.modules?.cv2) &&
    Boolean(python.modules?.PIL) &&
    Boolean(python.modules?.faster_whisper) &&
    Boolean(python.modules?.playwright) &&
    browserReady;
  const youtubeReady = Boolean(readyForPenetration && ytDlp.ok);

  const fixes = [];
  if (missingPython.length) {
    fixes.push(fs.existsSync(reqFile) ? `pip install -r "${reqFile}"` : `pip install ${missingPython.join(' ')}`);
  }
  if (!browserReady) fixes.push('python -m playwright install chromium');
  if (!ffmpeg.ok) fixes.push('安装 FFmpeg（如 winget install Gyan.FFmpeg）并加入 PATH');
  if (!uiBuilt) fixes.push('ELECTRON_SKIP_BINARY_DOWNLOAD=1 npm install && npm run build:ui');

  const resolveDoc = (localRel, repoRel) => {
    const a = path.resolve(APP_ROOT, localRel);
    return fs.existsSync(a) ? a : path.resolve(APP_ROOT, repoRel);
  };

  return {
    ok: readyForPenetration,
    youtube_ready: youtubeReady,
    whisper_models: whisperModels,
    winget_available: winget.ok,
    winget,
    app_root: APP_ROOT,
    data_dir: DATA_DIR,
    data_dir_resolved_via: RUNTIME.resolvedVia,
    db_path: DB_PATH,
    config_path: CONFIG_PATH,
    config_exists: fs.existsSync(CONFIG_PATH),
    ui_built: uiBuilt,
    pipeline_cli: path.join(__dirname, 'pipeline.mjs'),
    schedule_cli: path.join(__dirname, 'schedule.mjs'),
    search_cli: path.join(__dirname, 'search-cli.mjs'),
    mcp_server: path.resolve(APP_ROOT, 'src', 'mcp', 'mcp-server.mjs'),
    agent_bootstrap: resolveDoc('docs/AGENT_BOOTSTRAP.md', '../AGENT_BOOTSTRAP.md'),
    agent_operations: resolveDoc('docs/AGENT_OPERATIONS.md', '../docs/AGENT_OPERATIONS.md'),
    editorial_spec: resolveDoc('docs/CARD_EDITORIAL_SPEC.md', '../docs/CARD_EDITORIAL_SPEC.md'),
    update_tutorial: resolveDoc('docs/UPDATE_TUTORIAL_V3.1.md', '../docs/UPDATE_TUTORIAL_V3.1.md'),
    adapter_spec: path.resolve(__dirname, '../adapters/ADAPTER_SPEC.md'),
    installed_adapters: adapters,
    node: { ok: true, version: process.version },
    ffmpeg,
    ffprobe,
    yt_dlp: ytDlp,
    python,
    browser: { ok: browserReady, via: browserVia },
    auth,
    missing_pip_packages: missingPython,
    suggested_fix: fixes.join(' ; '),
  };
}

function main() {
  const report = runDoctorCheck();
  const { ffmpeg, ffprobe, yt_dlp: ytDlp, python, browser, installed_adapters: adapters, auth, youtube_ready: youtubeReady, ui_built: uiBuilt } = report;

  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`[ClipVault Doctor] 整体穿透引擎就绪: ${report.ok ? 'YES' : 'NO'} | YouTube 引擎就绪: ${youtubeReady ? 'YES' : 'NO（缺少 yt-dlp）'}`);
    console.log(`  Data Dir  : ${DATA_DIR} (${RUNTIME.resolvedVia})`);
    console.log(`  Node.js   : ${report.node.version} | UI Built: ${uiBuilt ? 'YES' : 'NO'}`);
    console.log(`  FFmpeg    : ${ffmpeg.ok ? ffmpeg.path : 'MISSING'} | FFprobe: ${ffprobe.ok ? 'OK' : 'MISSING'}`);
    console.log(`  yt-dlp    : ${ytDlp.ok ? `${ytDlp.version} (${ytDlp.via})` : 'MISSING（如需 YouTube 请 pip install yt-dlp）'}`);
    console.log(`  Python    : ${python.ok ? `${python.version} (${python.bin})` : 'MISSING'} (CUDA: ${python.cuda ? 'YES' : 'CPU'})`);
    console.log(`  Whisper   : ${report.whisper_models?.cached ? `已缓存 (${report.whisper_models.models.join(', ')})` : '尚未预下载'}`);
    console.log(`  Browser   : ${browser.ok ? `OK (${browser.via})` : 'MISSING'}`);
    console.log(`  Media Libs: ${JSON.stringify(python.modules)}`);
    console.log(`  Adapters  : ${adapters.map((a) => `${a.name}(${a.id})`).join(', ') || 'NONE'}`);
    for (const [id, st] of Object.entries(auth)) {
      console.log(`  Auth[${id}]: ${st.connected ? `已存登录态 (${st.storage_path})` : '未登录（需首次扫码登录）'}`);
    }
    if (report.suggested_fix) console.log(`  修复建议  : ${report.suggested_fix}`);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]).toLowerCase() === path.resolve(__filename).toLowerCase()) {
  main();
}

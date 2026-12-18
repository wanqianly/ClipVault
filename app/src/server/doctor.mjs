#!/usr/bin/env node
/**
 * ClipVault 环境自检器（doctor.mjs）
 * 任何 Agent 在首次部署 ClipVault 时先运行此脚本，
 * 即可拿到精确的 JSON 诊断结果，知道缺什么依赖、是否已登录平台、配置文件在哪。
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { listAdapters } from '../adapters/registry.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '../..');
const DATA_DIR = process.env.CLIPVAULT_DATA_DIR || path.join(APP_ROOT, 'data');
const CONFIG_PATH = path.join(DATA_DIR, 'clipvault.config.json');
const DB_PATH = process.env.CLIPVAULT_DB || path.join(DATA_DIR, 'clipvault.db');
const AUTH_DIR = path.join(DATA_DIR, 'auth');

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
  ].filter(Boolean);
  for (const c of candidates) {
    const r = tryCmd(c, ['-version']);
    if (r.ok) return { ok: true, path: c, version: r.output };
  }
  return { ok: false, path: '', version: '' };
}

function checkPythonStack() {
  const py = tryCmd('python', ['--version']);
  if (!py.ok) return { ok: false, version: '', modules: {}, cuda: false };
  try {
    const script = `
import json, importlib
mods = {}
for m in ['cv2', 'PIL', 'numpy', 'faster_whisper', 'playwright']:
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
print(json.dumps({'modules': mods, 'cuda': cuda}))
`;
    const out = execFileSync('python', ['-c', script], { encoding: 'utf8', timeout: 10000 });
    const parsed = JSON.parse(out.trim());
    return { ok: true, version: py.output, modules: parsed.modules, cuda: parsed.cuda };
  } catch (err) {
    return { ok: true, version: py.output, modules: {}, cuda: false, error: String(err.message || err) };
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

function main() {
  const ffmpeg = findFfmpeg();
  const python = checkPythonStack();
  const { adapters, auth } = checkAdaptersAuth();
  const missingPython = Object.entries(python.modules || {})
    .filter(([, ok]) => !ok)
    .map(([name]) => (name === 'cv2' ? 'opencv-python' : name === 'PIL' ? 'pillow' : name === 'faster_whisper' ? 'faster-whisper' : name));

  const readyForPenetration =
    ffmpeg.ok &&
    python.ok &&
    Boolean(python.modules?.cv2) &&
    Boolean(python.modules?.PIL) &&
    Boolean(python.modules?.faster_whisper);

  const report = {
    ok: readyForPenetration,
    app_root: APP_ROOT,
    data_dir: DATA_DIR,
    db_path: DB_PATH,
    config_path: CONFIG_PATH,
    config_exists: fs.existsSync(CONFIG_PATH),
    pipeline_cli: path.join(__dirname, 'pipeline.mjs'),
    schedule_cli: path.join(__dirname, 'schedule.mjs'),
    adapter_spec: path.resolve(__dirname, '../adapters/ADAPTER_SPEC.md'),
    installed_adapters: adapters,
    node: { ok: true, version: process.version },
    ffmpeg,
    python,
    auth,
    missing_pip_packages: missingPython,
    suggested_fix: missingPython.length
      ? `pip install ${missingPython.join(' ')}`
      : !ffmpeg.ok
        ? '请安装 ffmpeg 并加入系统 PATH（或设置环境变量 FFMPEG_PATH）'
        : '',
  };

  if (process.argv.includes('--json')) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`[ClipVault Doctor] 整体穿透引擎就绪: ${report.ok ? 'YES' : 'NO'}`);
    console.log(`  Node.js   : ${report.node.version}`);
    console.log(`  FFmpeg    : ${ffmpeg.ok ? ffmpeg.path : 'MISSING'}`);
    console.log(`  Python    : ${python.ok ? python.version : 'MISSING'} (CUDA GPU: ${python.cuda ? 'YES' : 'CPU'})`);
    console.log(`  Media Libs: ${JSON.stringify(python.modules)}`);
    console.log(`  Adapters  : ${adapters.map((a) => `${a.name}(${a.id})`).join(', ') || 'NONE'}`);
    for (const [id, st] of Object.entries(auth)) {
      console.log(`  Auth[${id}]: ${st.connected ? `已存登录态 (${st.storage_path})` : '未登录（需首次扫码登录）'}`);
    }
    if (report.suggested_fix) console.log(`  修复建议  : ${report.suggested_fix}`);
  }
}

main();

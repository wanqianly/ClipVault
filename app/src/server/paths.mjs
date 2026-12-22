import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export function getActivePointerFile() {
  const base = process.env.APPDATA || path.join(os.homedir(), '.clipvault');
  return path.join(base, 'clipvault', 'active_runtime.json');
}

export function getEcosystemWorkspaceFile() {
  const base = process.env.APPDATA || path.join(os.homedir(), '.clipvault');
  return path.join(base, 'ClipEcosystem', 'workspace.json');
}

export function writeActiveRuntimePointer(info) {
  // Never overwrite global pointer during isolated tests with custom env overrides
  if (
    process.env.CLIPVAULT_DATA_DIR ||
    process.env.CLIP_ECOSYSTEM_DATA_DIR ||
    (process.env.CLIPVAULT_PORT && process.env.CLIPVAULT_PORT !== '4688')
  ) {
    return;
  }
  const nowIso = new Date().toISOString();
  try {
    const file = getActivePointerFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(
      file,
      JSON.stringify({ ...info, updated_at: nowIso }, null, 2),
      'utf8'
    );
  } catch {}
  try {
    const wsFile = getEcosystemWorkspaceFile();
    const dataDir = info?.data_dir ? path.resolve(info.data_dir) : '';
    if (dataDir) {
      fs.mkdirSync(path.dirname(wsFile), { recursive: true });
      fs.writeFileSync(
        wsFile,
        JSON.stringify(
          {
            schema_version: 1,
            data_dir: dataDir,
            db_path: info.db_path || path.join(dataDir, 'clipvault.db'),
            media_dir: info.media_dir || path.join(dataDir, 'media'),
            distillery_dir: info.distillery_dir || path.join(dataDir, 'distillery'),
            clippro_dir: info.clippro_dir || path.join(dataDir, 'clippro'),
            clipvault_port: Number(info.port || 4688),
            updated_at: nowIso,
          },
          null,
          2
        ),
        'utf8'
      );
    }
  } catch {}
}

/**
 * 统一解析 ClipVault / ClipPro 共享生态数据目录（零复制双端互通）：
 * 1. 显式环境变量 CLIP_ECOSYSTEM_DATA_DIR / CLIPVAULT_DATA_DIR（最高优先，隔离测试与自定义部署专用）
 * 2. %APPDATA%\ClipEcosystem\workspace.json（ClipVault 与 ClipPro 共享生态主指针）
 * 3. %APPDATA%\clipvault\active_runtime.json（向后兼容旧版指针）
 * 4. 回退到当前源码目录 <APP_ROOT>/data
 */
export function resolveRuntimePaths(appRoot) {
  let dataDir = '';
  let resolvedVia = 'app_local';

  if (process.env.CLIP_ECOSYSTEM_DATA_DIR) {
    dataDir = path.resolve(process.env.CLIP_ECOSYSTEM_DATA_DIR);
    resolvedVia = 'ecosystem_env';
  } else if (process.env.CLIPVAULT_DATA_DIR) {
    dataDir = path.resolve(process.env.CLIPVAULT_DATA_DIR);
    resolvedVia = 'env';
  } else {
    const wsFile = getEcosystemWorkspaceFile();
    if (fs.existsSync(wsFile)) {
      try {
        const ws = JSON.parse(fs.readFileSync(wsFile, 'utf8'));
        if (ws?.data_dir && fs.existsSync(ws.data_dir)) {
          dataDir = path.resolve(ws.data_dir);
          resolvedVia = 'ecosystem_workspace_pointer';
        }
      } catch {}
    }
    if (!dataDir) {
      const pointerFile = getActivePointerFile();
      if (fs.existsSync(pointerFile)) {
        try {
          const ptr = JSON.parse(fs.readFileSync(pointerFile, 'utf8'));
          if (ptr?.data_dir && fs.existsSync(ptr.data_dir)) {
            dataDir = path.resolve(ptr.data_dir);
            resolvedVia = 'desktop_runtime_pointer';
          }
        } catch {}
      }
    }
    if (!dataDir) {
      dataDir = path.join(appRoot, 'data');
      resolvedVia = 'app_local';
    }
  }

  const clipproDir = path.join(dataDir, 'clippro');
  const dbPath = process.env.CLIPVAULT_DB ? path.resolve(process.env.CLIPVAULT_DB) : path.join(dataDir, 'clipvault.db');
  return {
    dataDir,
    dbPath,
    configPath: path.join(dataDir, 'clipvault.config.json'),
    mediaDir: path.join(dataDir, 'media'),
    distilleryDir: path.join(dataDir, 'distillery'),
    distilleryAssetsDir: path.join(dataDir, 'distillery', 'assets'),
    clipproDir,
    clipproTemplatesDir: path.join(clipproDir, 'templates'),
    clipproFormatsDir: path.join(clipproDir, 'formats'),
    clipproProjectsDir: path.join(clipproDir, 'projects'),
    clipproPluginsDir: path.join(clipproDir, 'plugins'),
    clipproExportsDir: path.join(clipproDir, 'exports'),
    authDir: path.join(dataDir, 'auth'),
    workDir: path.join(dataDir, 'work'),
    inboxDir: process.env.CLIPVAULT_INBOX ? path.resolve(process.env.CLIPVAULT_INBOX) : path.join(dataDir, 'inbox'),
    resolvedVia,
  };
}

let cachedPython = null;

/** 自动探测本机可用 Python 解释器（兼容仅装了 py / python3 的 Windows 机器） */
export function resolvePythonBin() {
  if (cachedPython) return cachedPython;
  const candidates = [
    ...(process.env.CLIPVAULT_PYTHON ? [{ bin: process.env.CLIPVAULT_PYTHON, prefixArgs: [] }] : []),
    { bin: 'python', prefixArgs: [] },
    { bin: 'py', prefixArgs: ['-3'] },
    { bin: 'python3', prefixArgs: [] },
  ];
  for (const c of candidates) {
    try {
      const out = execFileSync(c.bin, [...c.prefixArgs, '--version'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 5000,
      });
      const ver = String(out || '').trim().split(/\r?\n/)[0];
      if (/Python\s+3\./i.test(ver)) {
        cachedPython = { ok: true, bin: c.bin, prefixArgs: c.prefixArgs, version: ver };
        return cachedPython;
      }
    } catch {}
  }
  return { ok: false, bin: 'python', prefixArgs: [], version: '' };
}

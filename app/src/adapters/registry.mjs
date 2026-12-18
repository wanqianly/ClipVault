import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { resolvePythonBin } from '../server/paths.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ADAPTERS_DIR = __dirname;

export function listAdapters() {
  const adapters = [];
  if (!fs.existsSync(ADAPTERS_DIR)) return adapters;
  for (const entry of fs.readdirSync(ADAPTERS_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const manifestPath = path.join(ADAPTERS_DIR, entry.name, 'adapter.json');
    if (!fs.existsSync(manifestPath)) continue;
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      const entryAbs = path.join(ADAPTERS_DIR, entry.name, manifest.entry || '');
      if (manifest.id && fs.existsSync(entryAbs)) {
        adapters.push({
          ...manifest,
          dir: path.join(ADAPTERS_DIR, entry.name),
          entry_abs: entryAbs,
        });
      }
    } catch {
      // skip invalid plugin manifest
    }
  }
  return adapters;
}

export function getAdapter(platformId) {
  return listAdapters().find((a) => a.id === platformId) || null;
}

export function runAdapter(platformId, args = [], timeoutMs = 180_000) {
  const adapter = getAdapter(platformId);
  if (!adapter) {
    return Promise.resolve({
      ok: false,
      status: 'adapter_missing',
      error: `未找到平台 "${platformId}" 的适配器，请按 src/adapters/ADAPTER_SPEC.md 添加自定义插件`,
    });
  }

  const py = adapter.runner === 'node' ? { bin: process.execPath, prefixArgs: [] } : resolvePythonBin();
  return new Promise((resolve) => {
    execFile(
      py.bin,
      [...py.prefixArgs, adapter.entry_abs, ...args],
      {
        cwd: adapter.dir,
        encoding: 'utf8',
        maxBuffer: 20 * 1024 * 1024,
        timeout: timeoutMs,
        env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      },
      (err, stdout, stderr) => {
        const text = String(stdout || '').trim();
        const lines = text.split(/\r?\n/).filter(Boolean);
        for (let i = lines.length - 1; i >= 0; i--) {
          try {
            const parsed = JSON.parse(lines[i]);
            resolve(parsed);
            return;
          } catch {}
        }
        resolve({
          ok: false,
          status: 'adapter_error',
          error: (stderr || err?.message || '适配器未返回有效 JSON').trim().slice(0, 400),
        });
      }
    );
  });
}

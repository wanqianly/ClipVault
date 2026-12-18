import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.CLIPVAULT_PORT || 4688);
const URL_BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = path.join(__dirname, 'data');
const LOG_PATH = path.join(DATA_DIR, 'server.log');
const SERVER_SCRIPT = path.join(__dirname, 'src', 'server', 'server.mjs');

async function isHealthy() {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 700);
    const res = await fetch(`${URL_BASE}/api/health`, { signal: ctrl.signal });
    clearTimeout(timer);
    if (!res.ok) return false;
    const data = await res.json();
    return data?.service === 'clipvault';
  } catch {
    return false;
  }
}

function openBrowser(url) {
  const child = spawn('cmd.exe', ['/c', 'start', '', url], {
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.unref();
}

async function main() {
  if (await isHealthy()) {
    openBrowser(URL_BASE);
    return;
  }

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const outFd = fs.openSync(LOG_PATH, 'a');
  const child = spawn(process.execPath, [SERVER_SCRIPT], {
    cwd: __dirname,
    detached: true,
    windowsHide: true,
    stdio: ['ignore', outFd, outFd],
  });
  child.unref();
  fs.closeSync(outFd);

  for (let i = 0; i < 45; i++) {
    await new Promise((r) => setTimeout(r, 150));
    if (await isHealthy()) {
      openBrowser(URL_BASE);
      return;
    }
  }
  process.exit(1);
}

main();

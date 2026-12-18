#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase } from './db.mjs';
import { parseClipInput } from './parser.mjs';
import { resolveRuntimePaths } from './paths.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '../..');
const RUNTIME = resolveRuntimePaths(APP_ROOT);
const DATA_DIR = RUNTIME.dataDir;
const DB_PATH = RUNTIME.dbPath;
const PORT = Number(process.env.CLIPVAULT_PORT || 4688);

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

async function notifyServer(payload) {
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 800);
    await fetch(`http://127.0.0.1:${PORT}/api/notify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    clearTimeout(t);
  } catch {}
}

async function main() {
  const args = process.argv.slice(2);
  let filePath = '';
  let useStdin = false;
  let source = 'agent-cli';
  let summary = '';

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--stdin') useStdin = true;
    else if (a === '--file' && args[i + 1]) filePath = args[++i];
    else if (a === '--source' && args[i + 1]) source = args[++i];
    else if (a === '--summary' && args[i + 1]) summary = args[++i];
    else if (!a.startsWith('-') && !filePath) filePath = a;
  }

  let raw = '';
  if (filePath) {
    raw = fs.readFileSync(filePath, 'utf8');
    if (!summary) summary = `Agent 自动推送：${path.basename(filePath)}`;
  } else if (useStdin || !process.stdin.isTTY) {
    raw = await readStdin();
    if (!summary) summary = 'Agent CLI 自动入库';
  } else {
    console.error(JSON.stringify({ ok: false, error: '请传入文件路径或通过 --stdin 提供 JSON/MD 总结' }));
    process.exit(2);
  }

  const { items, warnings } = parseClipInput(raw);
  if (!items.length) {
    console.error(JSON.stringify({ ok: false, error: '未解析出有效视频条目', warnings }));
    process.exit(1);
  }

  const store = createDatabase(DB_PATH);
  let result;
  try {
    result = store.importItems(items, source, summary);
  } finally {
    store.close();
  }

  await notifyServer({ reason: source, ...result });
  console.log(JSON.stringify({ ok: true, db: DB_PATH, ...result, warnings }));
}

main().catch((err) => {
  console.error(JSON.stringify({ ok: false, error: String(err?.message || err) }));
  process.exit(1);
});

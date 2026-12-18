#!/usr/bin/env node
/**
 * ClipVault 本地检索 CLI（search-cli.mjs）
 * 供任何不支持 MCP 的 Agent（如豆包等）在聊天问答时 1 行命令精准检索与读取全量视频知识：
 *   node search-cli.mjs index                      # 刷新并打印目录索引路径
 *   node search-cli.mjs search "<关键词>" [--cat AI工具] [--limit 10]
 *   node search-cli.mjs get <id>                   # 读取单条完整要点、步骤、避坑、通俗解读、关键帧与逐字稿
 *   node search-cli.mjs recent [--limit 10]
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase } from './db.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '../..');
const DATA_DIR = process.env.CLIPVAULT_DATA_DIR || path.join(APP_ROOT, 'data');
const DB_PATH = process.env.CLIPVAULT_DB || path.join(DATA_DIR, 'clipvault.db');
const CONFIG_PATH = path.join(DATA_DIR, 'clipvault.config.json');

function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const cur = argv[i];
    if (cur.startsWith('--')) {
      const k = cur.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) args[k] = true;
      else { args[k] = next; i += 1; }
    } else args._.push(cur);
  }
  return args;
}

function compactItem(it) {
  return {
    id: it.id,
    title: it.title,
    tldr: it.tldr,
    category: it.category,
    content_type: it.content_type,
    penetration_level: it.penetration_level,
    author: it.author,
    collected_at: it.collected_at,
    rating: it.rating,
    status: it.status,
    resources: it.resources,
    tags: it.tags,
  };
}

const args = parseArgs(process.argv.slice(2));
const cmd = args._[0] || 'help';
const store = createDatabase(DB_PATH, CONFIG_PATH);

try {
  if (cmd === 'index') {
    store.syncCatalogIndex();
    const stats = store.getStats();
    console.log(JSON.stringify({
      ok: true,
      catalog_index_path: store.catalogIndexPath,
      total_items: stats.counts.all,
      categories: stats.categories,
    }, null, 2));
  } else if (cmd === 'search') {
    const q = args._.slice(1).join(' ').trim();
    const limit = Math.max(1, Math.min(50, Number(args.limit) || 12));
    const list = store.listItems({
      q,
      category: args.cat || 'all',
      penetration_level: args.level || 'all',
      status: args.status || 'all',
    }).filter((it) => !it.is_demo).slice(0, limit);
    console.log(JSON.stringify({ ok: true, query: q, count: list.length, items: list.map(compactItem) }, null, 2));
  } else if (cmd === 'recent') {
    const limit = Math.max(1, Math.min(30, Number(args.limit) || 10));
    const list = store.listItems({ status: 'all', sort: 'collected_desc' }).filter((it) => !it.is_demo).slice(0, limit);
    console.log(JSON.stringify({ ok: true, count: list.length, items: list.map(compactItem) }, null, 2));
  } else if (cmd === 'get') {
    const id = Number(args._[1]);
    const item = store.getItemById(id);
    if (!item) {
      console.log(JSON.stringify({ ok: false, error: `未找到 ID=${args._[1]} 的收藏条目` }));
      process.exit(1);
    }
    console.log(JSON.stringify({ ok: true, item }, null, 2));
  } else {
    console.log(`ClipVault 本地搜索 CLI
用法：
  node search-cli.mjs index
  node search-cli.mjs search "<关键词>" [--cat AI工具] [--level L4] [--limit 10]
  node search-cli.mjs recent [--limit 10]
  node search-cli.mjs get <id>`);
  }
} finally {
  store.close();
}

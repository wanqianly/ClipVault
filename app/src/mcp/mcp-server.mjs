#!/usr/bin/env node
/**
 * ClipVault Zero-Dependency Local MCP Server (stdio JSON-RPC 2.0)
 * 像 AI 界的 USB-C 接口：让任意支持 MCP 的 Agent（Claude Desktop / Cursor / Antigravity / OpenMausBot / Codex）
 * 在自己原本的聊天框里即可直接检索 ClipVault 视频库、读取逐字稿与关键帧、勾选实操进度或写批注。
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline';
import { createDatabase } from '../server/db.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '../..');
const DATA_DIR = process.env.CLIPVAULT_DATA_DIR || path.join(APP_ROOT, 'data');
const DB_PATH = process.env.CLIPVAULT_DB || path.join(DATA_DIR, 'clipvault.db');
const CONFIG_PATH = path.join(DATA_DIR, 'clipvault.config.json');

const TOOLS = [
  {
    name: 'clipvault_search',
    description: '按关键词、领域或穿透等级搜索本地 ClipVault 视频知识库，返回匹配的精简目录列表与条目 ID。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '搜索关键词（标题、钩子、工具名、博主、逐字稿均可命中）' },
        category: { type: 'string', description: '可选领域筛选，如 AI工具 / 实操教程 / 商业变现' },
        level: { type: 'string', description: '可选穿透等级筛选：L4 / L3 / L2 / L1' },
        limit: { type: 'number', description: '返回最大条数（默认 10）' },
      },
      required: ['query'],
    },
  },
  {
    name: 'clipvault_get_video',
    description: '按条目 ID 读取单条视频的完整穿透详情：核心要点、完整实操步骤、前提与避坑、通俗解读、关键帧路径与带时间码逐字稿。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number', description: '视频条目 ID（可先通过 clipvault_search 或 clipvault_list_recent 获取）' },
      },
      required: ['id'],
    },
  },
  {
    name: 'clipvault_list_recent',
    description: '列出最近收藏并穿透入库的短视频目录，用于快速回顾近期新内容。',
    inputSchema: {
      type: 'object',
      properties: {
        limit: { type: 'number', description: '返回条数（默认 10，最多 30）' },
        status: { type: 'string', description: '可选状态：all / inbox / todo / done / starred' },
      },
    },
  },
  {
    name: 'clipvault_update_progress',
    description: '帮主人更新某条视频的阅览状态、已完成的实操步骤序号或追加个人批注。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number', description: '视频条目 ID' },
        status: { type: 'string', enum: ['inbox', 'todo', 'done', 'trash'] },
        checklist_done: { type: 'array', items: { type: 'number' }, description: '已完成步骤的 0-based 索引列表' },
        user_notes: { type: 'string', description: '个人批注内容' },
      },
      required: ['id'],
    },
  },
  {
    name: 'clipvault_stats',
    description: '查看本地 ClipVault 知识库总览、领域分布、L1-L4 穿透等级统计、最新批次战报与目录索引路径。',
    inputSchema: { type: 'object', properties: {} },
  },
];

function send(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

function handleToolCall(name, args = {}) {
  const store = createDatabase(DB_PATH, CONFIG_PATH);
  try {
    if (name === 'clipvault_search') {
      const limit = Math.max(1, Math.min(30, Number(args.limit) || 10));
      const items = store
        .listItems({
          q: String(args.query || ''),
          category: args.category || 'all',
          penetration_level: args.level || 'all',
          status: 'all',
        })
        .filter((it) => !it.is_demo)
        .slice(0, limit)
        .map((it) => ({
          id: it.id,
          title: it.title,
          tldr: it.tldr,
          category: it.category,
          content_type: it.content_type,
          penetration_level: it.penetration_level,
          author: it.author,
          collected_at: it.collected_at,
          resources: it.resources,
          pitfalls: it.pitfalls,
        }));
      return { count: items.length, items };
    }

    if (name === 'clipvault_get_video') {
      const item = store.getItemById(Number(args.id));
      if (!item) return { error: `未找到 ID=${args.id} 的视频条目` };
      return item;
    }

    if (name === 'clipvault_list_recent') {
      const limit = Math.max(1, Math.min(30, Number(args.limit) || 10));
      const items = store
        .listItems({ status: args.status || 'all', sort: 'collected_desc' })
        .filter((it) => !it.is_demo)
        .slice(0, limit)
        .map((it) => ({
          id: it.id,
          title: it.title,
          tldr: it.tldr,
          category: it.category,
          content_type: it.content_type,
          penetration_level: it.penetration_level,
          status: it.status,
          collected_at: it.collected_at,
        }));
      return { count: items.length, items };
    }

    if (name === 'clipvault_update_progress') {
      const patch = {};
      if (args.status) patch.status = args.status;
      if (Array.isArray(args.checklist_done)) patch.checklist_done = args.checklist_done;
      if (args.user_notes !== undefined) patch.user_notes = String(args.user_notes);
      const updated = store.updateItem(Number(args.id), patch);
      return updated ? { ok: true, id: updated.id, status: updated.status, checklist_done: updated.checklist_done } : { error: '条目不存在' };
    }

    if (name === 'clipvault_stats') {
      const stats = store.getStats();
      return {
        counts: stats.counts,
        levels: stats.levels,
        categories: stats.categories,
        recent_runs: stats.recent_runs.slice(0, 5),
        catalog_index_path: store.catalogIndexPath,
        style_memory_path: store.styleMemoryMirrorPath,
      };
    }

    return { error: `Unknown tool: ${name}` };
  } finally {
    store.close();
  }
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  let req;
  try {
    req = JSON.parse(trimmed);
  } catch {
    return;
  }
  const { id, method, params } = req;

  if (method === 'initialize') {
    return send({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'clipvault-mcp', version: '1.0.0' },
      },
    });
  }

  if (method === 'notifications/initialized') return;

  if (method === 'tools/list') {
    return send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
  }

  if (method === 'tools/call') {
    try {
      const data = handleToolCall(params?.name, params?.arguments || {});
      return send({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
          isError: Boolean(data?.error),
        },
      });
    } catch (err) {
      return send({
        jsonrpc: '2.0',
        id,
        result: {
          content: [{ type: 'text', text: String(err?.message || err) }],
          isError: true,
        },
      });
    }
  }

  if (id !== undefined) {
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
});

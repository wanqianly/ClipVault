#!/usr/bin/env node
/**
 * ClipVault 2.0 Zero-Dependency Local MCP Server (stdio JSON-RPC 2.0)
 * 像 AI 界的 USB-C 接口：让任意支持 MCP 的 Agent（Claude / Cursor / Antigravity / OpenClaw / Codex 等）
 * 不仅能在自己的对话框里查视频、看关键帧/热评/逐字稿，还能全权维护 ClipVault 的日常运维：
 * 重点关注博主管理、1年内15精品专区查阅、卡片内容编辑与风格学习、穿透配置与策略管理。
 */
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline';
import { createDatabase } from '../server/db.mjs';
import { resolveRuntimePaths } from '../server/paths.mjs';
import { computeStorageStatus, enforceStorageGuard } from '../server/video-cache.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '../..');
const RUNTIME = resolveRuntimePaths(APP_ROOT);
const DB_PATH = RUNTIME.dbPath;
const CONFIG_PATH = RUNTIME.configPath;

const TOOLS = [
  {
    name: 'clipvault_search',
    description: '按关键词、领域或穿透等级搜索本地 ClipVault 视频知识库（按标题/工具/结论/正文相关度自动排序，附带命中缘由与正文摘录）。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '搜索关键词（标题、钩子、工具名、博主、热评、逐字稿均可命中）' },
        category: { type: 'string', description: '可选领域筛选，如 AI工具 / 动手教程 / 商业变现' },
        level: { type: 'string', description: '可选穿透等级筛选：L4 / L3 / L2 / L1' },
        limit: { type: 'number', description: '返回最大条数（默认 10）' },
      },
      required: ['query'],
    },
  },
  {
    name: 'clipvault_get_video',
    description: '按条目 ID 读取单条视频的完整穿透详情：核心要点、完整实操步骤、前提避坑、评论区高赞热评精华、通俗解读、关键帧路径与逐字稿。',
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
    description: '替主人更新某条视频的阅览状态、已完成实操步骤、个人批注，或直接按主人要求优化卡片标题/总结/分类/标签/热评精华。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number', description: '视频条目 ID' },
        status: { type: 'string', enum: ['inbox', 'todo', 'done', 'trash'] },
        starred: { type: 'boolean', description: '是否标星精选' },
        checklist_done: { type: 'array', items: { type: 'number' }, description: '已完成步骤的 0-based 索引列表' },
        user_notes: { type: 'string', description: '个人批注内容' },
        title: { type: 'string', description: '可选：更新卡片标题（8-18字）' },
        tldr: { type: 'string', description: '可选：更新 2 行记忆钩子' },
        category: { type: 'string', description: '可选：自然人话分类' },
        tags: { type: 'array', items: { type: 'string' }, description: '可选：更新标签列表' },
        comment_highlights: { type: 'string', description: '可选：更新评论区热评精华' },
        record_style_learning: { type: 'boolean', description: '是否把本次文字改动记入主人风格记忆' },
      },
      required: ['id'],
    },
  },
  {
    name: 'clipvault_list_creators',
    description: '查看主人全部「重点关注博主」列表，检查谁还缺主页链接（需用大白话向主人询问）以及谁等待首次「近 1 年 15 精品 + 48h 新作」穿透。',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'clipvault_follow_creator',
    description: '替主人新增或补全重点关注博主（支持补填抖音主页链接、昵称、近 1 年精品数量与新作时间窗口）。',
    inputSchema: {
      type: 'object',
      properties: {
        platform: { type: 'string', description: '平台 ID，默认 douyin' },
        nickname: { type: 'string', description: '博主昵称' },
        profile_url: { type: 'string', description: '博主主页链接（如 https://www.douyin.com/user/...）' },
        sec_uid: { type: 'string', description: '可选：抖音 sec_uid' },
        initial_top_n: { type: 'number', description: '首次精选的历史精品条数，默认 15' },
        history_days: { type: 'number', description: '历史精选回溯天数，默认 365（1 年内）' },
        recent_hours: { type: 'number', description: '最近新作必穿小时数，默认 48' },
      },
    },
  },
  {
    name: 'clipvault_unfollow_creator',
    description: '替主人取消重点关注某位博主（已穿透入库的视频会保留在主库中）。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number', description: '博主记录 ID（优先）' },
        nickname: { type: 'string', description: '或按博主昵称取消' },
      },
    },
  },
  {
    name: 'clipvault_get_creator_zone',
    description: '读取「重点博主专区」的视频流（严格按左新右老排序），用于帮主人回顾某位重点博主的精品合集。',
    inputSchema: {
      type: 'object',
      properties: {
        creator_id: { type: 'number', description: '可选：只看某位重点关注博主的作品' },
        limit: { type: 'number', description: '最大返回条数，默认 20' },
      },
    },
  },
  {
    name: 'clipvault_manage_config',
    description: '读取或修改 ClipVault 2.0 穿透配置、视频存储上限/提醒阈值与主人风格记忆规则（如定时时间、平台范围、语音模型、storage.max_limit_gb、storage.warn_thresholds_gb、storage.video_codec_preset、新增风格偏好规则）。日常维护全部归 Agent 处理。',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['get', 'update_config', 'add_style_rule'], description: '默认 get' },
        config_patch: { type: 'object', description: 'action=update_config 时传入的部分配置对象（如 {"schedule":{"time":"22:30"}} 或 {"storage":{"max_limit_gb":15,"warn_thresholds_gb":[1,3,5,8,12]}}）' },
        style_rule: { type: 'string', description: 'action=add_style_rule 时传入的一条风格偏好规则' },
      },
    },
  },
  {
    name: 'clipvault_storage',
    description: '查看 ClipVault 真实磁盘总占用（软件本体 + 本地精压视频 + 知识库）与阈值提醒状态，或按主人要求清理超限/全部旧视频缓存（所有文字总结、热评和关键帧永久保留）。',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['status', 'prune', 'clear_all_videos'], description: '默认 status；prune 仅在超限时清理最久未看且非标星/非重点博主视频；clear_all_videos 清空全部本地视频缓存' },
      },
    },
  },
  {
    name: 'clipvault_cache_video',
    description: '替主人将库里尚未缓存的旧视频下载并视觉无损压制（H.264 +faststart）到本地，实现放映室秒播秒跳；支持指定单条/多条 ID，或批量缓存最近 N 条未缓存视频。',
    inputSchema: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'number' }, description: '要缓存的视频条目 ID 列表（可选）' },
        missing_limit: { type: 'number', description: '不传 ids 时，自动补缓存最近未缓存视频的条数（默认 3，最多 15）' },
      },
    },
  },
  {
    name: 'clipvault_stats',
    description: '查看本地 ClipVault 知识库总览、领域分布、L1-L4 穿透等级统计、重点关注博主状态、本地存储占用、最新批次战报与关键文件路径。',
    inputSchema: { type: 'object', properties: {} },
  },
];

function send(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

function runPipelineCacheCli(cliArgs) {
  const pipelinePath = path.resolve(APP_ROOT, 'src', 'server', 'pipeline.mjs');
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [pipelinePath, ...cliArgs],
      { cwd: APP_ROOT, encoding: 'utf8', timeout: 300_000, maxBuffer: 10 * 1024 * 1024 },
      (err, stdout, stderr) => {
        const txt = String(stdout || '').trim();
        try {
          resolve(JSON.parse(txt));
          return;
        } catch {}
        resolve({ ok: false, error: (stderr || err?.message || txt || '缓存视频失败').slice(0, 400) });
      }
    );
  });
}

async function handleToolCall(name, args = {}) {
  if (name === 'clipvault_cache_video') {
    const cliArgs = ['cache-video'];
    if (Array.isArray(args.ids) && args.ids.length > 0) {
      cliArgs.push('--id', args.ids.map(Number).filter(Boolean).join(','));
    } else {
      const lim = Math.max(1, Math.min(15, Number(args.missing_limit) || 3));
      cliArgs.push('--missing', '--limit', String(lim));
    }
    return runPipelineCacheCli(cliArgs);
  }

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
          comment_highlights: it.comment_highlights,
          match_reason: it.match_reason,
          match_snippet: it.match_snippet,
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
          comment_highlights: it.comment_highlights,
        }));
      return { count: items.length, items };
    }

    if (name === 'clipvault_update_progress') {
      const patch = {};
      if (args.status) patch.status = args.status;
      if (args.starred !== undefined) patch.starred = Boolean(args.starred);
      if (Array.isArray(args.checklist_done)) patch.checklist_done = args.checklist_done;
      if (args.user_notes !== undefined) patch.user_notes = String(args.user_notes);
      if (args.title !== undefined) patch.title = String(args.title);
      if (args.tldr !== undefined) patch.tldr = String(args.tldr);
      if (args.category !== undefined) patch.category = String(args.category);
      if (Array.isArray(args.tags)) patch.tags = args.tags;
      if (args.comment_highlights !== undefined) patch.comment_highlights = String(args.comment_highlights);
      if (args.record_style_learning !== undefined) patch.record_style_learning = Boolean(args.record_style_learning);
      const updated = store.updateItem(Number(args.id), patch);
      return updated
        ? { ok: true, id: updated.id, title: updated.title, status: updated.status, category: updated.category }
        : { error: '条目不存在' };
    }

    if (name === 'clipvault_list_creators') {
      const creators = store.listFollowedCreators();
      const missing = creators.filter((c) => !c.sec_uid && !c.profile_url).map((c) => c.nickname);
      const pendingInit = creators.filter((c) => !c.initial_completed).map((c) => c.nickname);
      return {
        count: creators.length,
        creators,
        missing_profile_url_nicknames: missing,
        pending_initial_curation_nicknames: pendingInit,
        agent_obligation:
          missing.length > 0
            ? `发现以下重点关注博主还缺主页链接：${missing.join('、')}。请用一句自然大白话向主人要主页分享链接后再继续。`
            : '所有重点关注博主链接齐全。',
      };
    }

    if (name === 'clipvault_follow_creator') {
      const url = String(args.profile_url || '').trim();
      const secMatch = url.match(/\/user\/([A-Za-z0-9_-]{12,})/);
      const created = store.upsertFollowedCreator({
        platform: args.platform || 'douyin',
        nickname: args.nickname,
        profile_url: url,
        sec_uid: args.sec_uid || (secMatch ? secMatch[1] : ''),
        initial_top_n: args.initial_top_n ?? 15,
        history_days: args.history_days ?? 365,
        recent_hours: args.recent_hours ?? 48,
      });
      return created ? { ok: true, creator: created } : { error: '请至少提供博主昵称或主页链接' };
    }

    if (name === 'clipvault_unfollow_creator') {
      let targetId = Number(args.id || 0);
      if (!targetId && args.nickname) {
        const found = store
          .listFollowedCreators()
          .find((c) => c.nickname.toLowerCase() === String(args.nickname).trim().toLowerCase());
        if (found) targetId = found.id;
      }
      const ok = targetId > 0 ? store.removeFollowedCreator(targetId) : false;
      return ok ? { ok: true, removed_id: targetId } : { error: '未找到对应重点关注博主' };
    }

    if (name === 'clipvault_get_creator_zone') {
      const limit = Math.max(1, Math.min(50, Number(args.limit) || 20));
      const res = store.listCreatorZoneItems(args.creator_id ? { creator_id: args.creator_id } : {});
      return {
        creators: res.creators,
        total: res.total,
        items: res.items.slice(0, limit).map((it) => ({
          id: it.id,
          title: it.title,
          tldr: it.tldr,
          author: it.author,
          published_at: it.published_at,
          penetration_level: it.penetration_level,
          rating: it.rating,
          comment_highlights: it.comment_highlights,
        })),
      };
    }

    if (name === 'clipvault_manage_config') {
      const action = String(args.action || 'get');
      if (action === 'update_config' && args.config_patch && typeof args.config_patch === 'object') {
        return { ok: true, config: store.saveConfig(args.config_patch) };
      }
      if (action === 'add_style_rule' && args.style_rule) {
        return { ok: true, style_memory: store.addStyleRule(String(args.style_rule)) };
      }
      return {
        ok: true,
        config: store.getConfig(),
        style_memory: store.getStyleMemory(),
      };
    }

    if (name === 'clipvault_storage') {
      const action = String(args.action || 'status');
      if (action === 'prune' || action === 'clear_all_videos') {
        return {
          ok: true,
          ...enforceStorageGuard({
            appRoot: APP_ROOT,
            dataDir: RUNTIME.dataDir,
            mediaDir: RUNTIME.mediaDir,
            store,
            clearAll: action === 'clear_all_videos',
          }),
        };
      }
      return {
        ok: true,
        storage: computeStorageStatus({
          appRoot: APP_ROOT,
          dataDir: RUNTIME.dataDir,
          mediaDir: RUNTIME.mediaDir,
          store,
        }),
      };
    }

    if (name === 'clipvault_stats') {
      const stats = store.getStats();
      const storage = computeStorageStatus({ appRoot: APP_ROOT, dataDir: RUNTIME.dataDir, mediaDir: RUNTIME.mediaDir, store });
      return {
        counts: stats.counts,
        levels: stats.levels,
        categories: stats.categories,
        followed_creators: stats.followed_creators,
        creator_zone_count: stats.creator_zone_count,
        storage,
        recent_runs: stats.recent_runs.slice(0, 5),
        catalog_index_path: store.catalogIndexPath,
        style_memory_path: store.styleMemoryMirrorPath,
        pipeline_cli: path.resolve(APP_ROOT, 'src', 'server', 'pipeline.mjs'),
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
        serverInfo: { name: 'clipvault-mcp', version: '2.0.0' },
      },
    });
  }

  if (method === 'notifications/initialized') return;

  if (method === 'tools/list') {
    return send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
  }

  if (method === 'tools/call') {
    Promise.resolve(handleToolCall(params?.name, params?.arguments || {}))
      .then((data) => {
        send({
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
            isError: Boolean(data?.error),
          },
        });
      })
      .catch((err) => {
        send({
          jsonrpc: '2.0',
          id,
          result: {
            content: [{ type: 'text', text: String(err?.message || err) }],
            isError: true,
          },
        });
      });
    return;
  }

  if (id !== undefined) {
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
});

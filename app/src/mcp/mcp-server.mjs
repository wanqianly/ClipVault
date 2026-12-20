#!/usr/bin/env node
/**
 * ClipVault 2.0 Zero-Dependency Local MCP Server (stdio JSON-RPC 2.0)
 * 像 AI 界的 USB-C 接口：让任意支持 MCP 的 Agent（Claude / Cursor / Antigravity / OpenClaw / Codex 等）
 * 不仅能在自己的对话框里查视频、看关键帧/热评/逐字稿，还能全权维护 ClipVault 的日常运维：
 * 重点关注博主管理、1年内15精品专区查阅、卡片内容编辑与风格学习、穿透配置与策略管理。
 */
import fs from 'node:fs';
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
const BATCH_MANIFEST_PATH = path.join(RUNTIME.workDir, 'batches', 'manifest.json');

const APP_VERSION = (() => {
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(APP_ROOT, 'package.json'), 'utf8'));
    return String(pkg.version || '2.6.1');
  } catch {
    return '2.6.1';
  }
})();

function readPendingBatchSummary() {
  try {
    if (!fs.existsSync(BATCH_MANIFEST_PATH)) return null;
    const manifest = JSON.parse(fs.readFileSync(BATCH_MANIFEST_PATH, 'utf8'));
    if (!manifest || !Array.isArray(manifest.batches) || manifest.batches.length === 0) return null;
    const pending = manifest.batches.filter((b) => b.status !== 'completed');
    return {
      total_batches: manifest.total_batches || manifest.batches.length,
      pending_count: pending.length,
      next_batch_index: pending[0]?.batch_index || null,
      manifest,
    };
  } catch {
    return null;
  }
}

function buildAgentReminder(store) {
  const reminders = [];
  const batchInfo = readPendingBatchSummary();
  if (batchInfo && batchInfo.pending_count > 0) {
    reminders.push(
      `当前还有 ${batchInfo.pending_count}/${batchInfo.total_batches} 批待提炼入库（下一批：第 ${batchInfo.next_batch_index} 批），请调用 clipvault_next_batch 领取并逐批提交，勿半途遗漏。`
    );
  }
  const missingCreators = store
    .listFollowedCreators()
    .filter((c) => !c.sec_uid && !c.profile_url)
    .map((c) => c.nickname);
  if (missingCreators.length > 0) {
    reminders.push(`重点关注博主 ${missingCreators.join('、')} 尚未定位主页，调用 clipvault_follow_creator 或运行 plan 会自动反查库内视频与站内搜人补全（无需向主人要链接，仅重名时再让主人挑）。`);
  }
  const st = computeStorageStatus({ appRoot: APP_ROOT, dataDir: RUNTIME.dataDir, mediaDir: RUNTIME.mediaDir, store });
  if (st.over_limit || st.should_notify) {
    reminders.push(
      `本地视频+软件共占 ${st.total_label}（上限 ${st.max_limit_gb}G${st.over_limit ? '，已触发上限' : `，已达 ${st.crossed_threshold_gb}G 提醒线`}），可用大白话告知主人或按指示调大上限/清理旧缓存。`
    );
  }
  const l1Count = store.listItems({ status: 'all' }).filter((it) => !it.is_demo && it.penetration_level === 'L1').length;
  if (l1Count > 0) {
    reminders.push(
      `库内有 ${l1Count} 条此前下载失败降级为 L1 的视频，可调用 clipvault_repair_queue(action="repair") 自动补录校验。`
    );
  }
  return reminders;
}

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
    description: '查看主人全部「重点关注博主」列表，检查谁尚未自动定位主页以及谁等待首次「近 1 年 15 精品 + 48h 新作」穿透。',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'clipvault_follow_creator',
    description: '替主人新增或补全重点关注博主（仅提供昵称也会自动反查库内视频或搜抖音用户定位主页，免让主人找链接；也支持直接传主页链接、近 1 年精品数量与新作时间窗口）。',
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
    name: 'clipvault_extract_frames',
    description: '【Agent 自主定点抽帧】当自动关键帧没截到真正重要的页面（或读完逐字稿后发现更值钱的演示/代码/结论时刻）时，由 Agent 亲自指定 timestamps（如 ["00:18","00:54","01:35"]）与可选 captions/cover_index，引擎在每个时刻 ±1.2s 窗口内挑最清晰无糊帧并实时更新卡片关键帧、宫格图与封面；不传 timestamps 则重跑 PySceneDetect + 5 信号智能抽帧。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number', description: '视频条目 ID' },
        timestamps: { type: 'array', items: { type: 'string' }, description: 'Agent 亲自选定的关键时间点数组（如 ["00:15", "00:48", "01:22"]）；留空则自动重跑多信号场景抽帧' },
        captions: { type: 'array', items: { type: 'string' }, description: '可选：与 timestamps 一一对应的画面说明' },
        cover_index: { type: 'number', description: '可选：1-based 整数，指定第几帧设为卡片封面' },
      },
      required: ['id'],
    },
  },
  {
    name: 'clipvault_repair_queue',
    description: '【失败自动补录与时长错配修复】扫描或自动修复库内的异常视频（下载失败降级 L1、本地 MP4 时长与原片严重不符、缺失本地缓存、或长片仅有 1 张弱关键帧），严格启用 ffprobe 时长校验防止错片入库。',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['inspect', 'repair'], description: 'inspect 仅查看待修复清单；repair 执行自动补录并刷新异常关键帧（默认 inspect）' },
        ids: { type: 'array', items: { type: 'number' }, description: '可选：只修复指定 ID 列表' },
        limit: { type: 'number', description: '单次最多补录条数（默认 5，最多 20）' },
        re_extract_frames: { type: 'boolean', description: '补录后是否同步用 PySceneDetect + 5 信号引擎重抽关键帧' },
      },
    },
  },
  {
    name: 'clipvault_next_batch',
    description: '【2.1 分批强制注入】领取下一批（每批 ≤3 条）待提炼入库的视频素材包，响应中强制内联硬质检红线、主人风格记忆、逐条必填清单与精确 commit --batch 命令，防止长对话遗忘规则或偷懒漏条。',
    inputSchema: {
      type: 'object',
      properties: {
        batch: { type: 'number', description: '可选：指定查看第 N 批（默认自动返回下一批待处理批次）' },
      },
    },
  },
  {
    name: 'clipvault_stats',
    description: '查看本地 ClipVault 知识库总览、领域分布、L1-L4 穿透等级统计、重点关注博主状态、本地存储占用、待提交批次数、最新批次战报与关键文件路径。',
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

  if (name === 'clipvault_extract_frames') {
    const id = Number(args.id || 0);
    if (!id) return { error: '请提供有效的视频条目 id' };
    const cliArgs = ['extract-frames', '--id', String(id)];
    if (Array.isArray(args.timestamps) && args.timestamps.length > 0) {
      cliArgs.push('--timestamps', args.timestamps.map((t) => String(t || '').trim()).filter(Boolean).join(','));
    }
    if (Array.isArray(args.captions) && args.captions.length > 0) {
      cliArgs.push('--captions-json', JSON.stringify(args.captions.map((c) => String(c || ''))));
    }
    if (args.cover_index) {
      cliArgs.push('--cover-index', String(Number(args.cover_index)));
    }
    return runPipelineCacheCli(cliArgs);
  }

  if (name === 'clipvault_repair_queue') {
    const action = String(args.action || 'inspect');
    const cliArgs = ['repair'];
    if (action === 'inspect') {
      cliArgs.push('--dry-run');
    } else {
      if (Array.isArray(args.ids) && args.ids.length > 0) {
        cliArgs.push('--id', args.ids.map(Number).filter(Boolean).join(','));
      }
      const lim = Math.max(1, Math.min(20, Number(args.limit) || 5));
      cliArgs.push('--limit', String(lim));
      if (args.re_extract_frames) cliArgs.push('--re-extract-frames');
    }
    return runPipelineCacheCli(cliArgs);
  }

  const store = createDatabase(DB_PATH, CONFIG_PATH);
  let storeClosed = false;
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
      const reminder = buildAgentReminder(store);
      return {
        count: creators.length,
        creators,
        missing_profile_url_nicknames: missing,
        pending_initial_curation_nicknames: pendingInit,
        agent_obligation:
          missing.length > 0
            ? `以下重点关注博主尚未定位主页：${missing.join('、')}。运行 pipeline.mjs plan 或 clipvault_follow_creator 会自动反查库内已有视频并站内搜人补全，仅当搜到多个重名候选时才把候选列给主人确认。`
            : '所有重点关注博主链接齐全。',
        ...(reminder.length > 0 ? { _agent_reminder: reminder } : {}),
      };
    }

    if (name === 'clipvault_follow_creator') {
      const platform = String(args.platform || 'douyin').trim().toLowerCase();
      const url = String(args.profile_url || '').trim();
      const secMatch = url.match(/\/user\/([A-Za-z0-9_-]{12,})/);
      const created = store.upsertFollowedCreator({
        platform,
        nickname: args.nickname,
        profile_url: url,
        sec_uid: args.sec_uid || (secMatch ? secMatch[1] : ''),
        initial_top_n: args.initial_top_n ?? 15,
        history_days: args.history_days ?? 365,
        recent_hours: args.recent_hours ?? 48,
      });
      if (!created) return { error: '请至少提供博主昵称或主页链接' };
      const authFile = path.join(RUNTIME.authDir, `${platform}_cookies.json`);
      if (!created.sec_uid && !created.profile_url && created.nickname && fs.existsSync(authFile)) {
        store.close();
        storeClosed = true;
        const cliRes = await runPipelineCacheCli(['follow', '--platform', platform, '--nickname', created.nickname]);
        return cliRes?.ok ? cliRes : { ok: true, creator: created };
      }
      return { ok: true, creator: created };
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
      const reminder = buildAgentReminder(store);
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
        ...(reminder.length > 0 ? { _agent_reminder: reminder } : {}),
      };
    }

    if (name === 'clipvault_next_batch') {
      const batchInfo = readPendingBatchSummary();
      if (!batchInfo) {
        return {
          ok: true,
          all_done: true,
          total_batches: 0,
          message: '当前没有待处理的穿透批次，请先执行 pipeline plan 与 prepare。',
          _agent_reminder: buildAgentReminder(store),
        };
      }
      const { manifest } = batchInfo;
      let targetEntry = null;
      if (args.batch !== undefined) {
        targetEntry = manifest.batches.find((b) => b.batch_index === Number(args.batch)) || null;
        if (!targetEntry) return { error: `批次 ${args.batch} 不存在（共 ${manifest.total_batches} 批）` };
      } else {
        targetEntry = manifest.batches.find((b) => b.status !== 'completed') || null;
      }
      if (!targetEntry) {
        return {
          ok: true,
          all_done: true,
          total_batches: manifest.total_batches,
          completed_batches: manifest.batches.length,
          message: '全部批次均已通过硬质检并入库完成！',
          _agent_reminder: buildAgentReminder(store),
        };
      }
      if (!fs.existsSync(targetEntry.file)) {
        return { error: `批次文件缺失：${targetEntry.file}，请重新执行 prepare` };
      }
      const batchDoc = JSON.parse(fs.readFileSync(targetEntry.file, 'utf8'));
      const completed = manifest.batches.filter((b) => b.status === 'completed').length;
      return {
        ...batchDoc,
        all_done: false,
        batch_file: targetEntry.file,
        batch_status: targetEntry.status,
        progress: {
          completed_batches: completed,
          pending_batches: manifest.batches.length - completed,
          total_batches: manifest.total_batches,
        },
        _agent_reminder: buildAgentReminder(store),
      };
    }

    if (name === 'clipvault_stats') {
      const stats = store.getStats();
      const storage = computeStorageStatus({ appRoot: APP_ROOT, dataDir: RUNTIME.dataDir, mediaDir: RUNTIME.mediaDir, store });
      const batchInfo = readPendingBatchSummary();
      const reminder = buildAgentReminder(store);
      return {
        version: APP_VERSION,
        counts: stats.counts,
        levels: stats.levels,
        categories: stats.categories,
        followed_creators: stats.followed_creators,
        creator_zone_count: stats.creator_zone_count,
        pending_batches: batchInfo ? batchInfo.pending_count : 0,
        total_batches: batchInfo ? batchInfo.total_batches : 0,
        storage,
        recent_runs: stats.recent_runs.slice(0, 5),
        catalog_index_path: store.catalogIndexPath,
        style_memory_path: store.styleMemoryMirrorPath,
        pipeline_cli: path.resolve(APP_ROOT, 'src', 'server', 'pipeline.mjs'),
        ...(reminder.length > 0 ? { _agent_reminder: reminder } : {}),
      };
    }

    return { error: `Unknown tool: ${name}` };
  } finally {
    if (!storeClosed) store.close();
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
        serverInfo: { name: 'clipvault-mcp', version: APP_VERSION },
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

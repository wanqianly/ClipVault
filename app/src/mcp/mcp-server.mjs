#!/usr/bin/env node
/**
 * ClipVault 3.0 Zero-Dependency Local MCP Server (stdio JSON-RPC 2.0 · 19 Tools)
 * 像 AI 界的 USB-C 接口：让任意支持 MCP 的 Agent（Claude / Cursor / Antigravity / OpenClaw / Codex / 豆包等）
 * 既能管好「主知识库 + 重点博主专区」，也能在严格隔离的「复利视频工作站」里管理对标博主、
 * 立即/排期拆解爆款结构、产出复刻资产包（可一键交接豆包/Codex 剪辑、阿杜导演等 AI 剪辑工具），并只读检索主人的「个人知识沉淀池」。
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline';
import { createDatabase } from '../server/db.mjs';
import { resolvePythonBin, resolveRuntimePaths } from '../server/paths.mjs';
import { computeStorageStatus, enforceStorageGuard } from '../server/video-cache.mjs';
import { buildBaselineDeconstruct, buildRemixAssetPack } from '../server/compound-engine.mjs';
import { computeVideoKey, detectPlatform, getBeijingDateString, mergeMusicMeta } from '../server/parser.mjs';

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
    return String(pkg.version || '3.6.2');
  } catch {
    return '3.6.2';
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
  const pendingCompound = store.listCompoundTasks({ status: 'pending' });
  if (pendingCompound.length > 0) {
    const nowCnt = pendingCompound.filter((t) => t.mode === 'now').length;
    const nextCnt = pendingCompound.length - nowCnt;
    reminders.push(
      `「复利视频工作站」有 ${pendingCompound.length} 条待拆解任务（立即拆解 ${nowCnt} / 下次顺便拆 ${nextCnt}），请调用 clipvault_compound_list 查看并用 clipvault_compound_commit 提交结构化爆款拆解（严格保持 workspace_scope='benchmark'，绝不混入主库或重点博主区）。`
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
        plain_explainer: { type: 'string', description: '可选：更新大白话精解' },
        deep_insights: {
          type: 'object',
          description: '可选：写入结构化深度精读 { core_mechanism, mental_models[], counterpoints[], concepts:[{term,plain,analogy?}], action_scenarios[], breadth_links[], follow_up_questions[], personalized_angle }',
        },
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
    description: '读取或修改 ClipVault 穿透配置、按平台独立抓取范围（platform_scopes）、视频存储上限/提醒阈值与主人风格记忆规则（如定时时间、平台范围、语音模型、storage.max_limit_gb、storage.warn_thresholds_gb、storage.video_codec_preset、新增风格偏好规则）。日常维护全部归 Agent 处理。',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['get', 'update_config', 'add_style_rule', 'update_reader_profile'], description: '默认 get' },
        config_patch: { type: 'object', description: 'action=update_config 时传入的部分配置对象（如 {"platform_scopes":{"douyin":["favorite"],"bilibili":[]}}，空数组 [] 表示暂停该平台抓取）' },
        style_rule: { type: 'string', description: 'action=add_style_rule 时传入的一条风格偏好规则' },
        reader_profile: { type: 'object', description: 'action=update_reader_profile 时传入的主人认知画像 {identity, current_focus, knowledge_level, reading_depth, preferred_lenses, anti_preferences, custom_prompt_note}' },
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
    name: 'clipvault_extract_music',
    description: '【真实音乐穿透与节拍提取】从已缓存的本地视频中提取独立音轨 audio.m4a，并用纯 NumPy 频谱分析计算 BPM、节拍置信度、卡点时间戳与 48 柱声学能量波形，与现有平台曲名/音乐人信息合并落库，直接供 ClipPro 等下游剪辑工具复用。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number', description: '视频条目 ID（与 video_key 二选一）' },
        video_key: { type: 'string', description: '视频唯一键 video_key（可选）' },
      },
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
    name: 'clipvault_compound_list',
    description: '【3.0 复利视频工作站 · 严格域隔离】查看独立的「复利视频工作站」总览：全部对标博主（role=benchmark）、对标爆款视频与拆解状态、待拆解任务队列（立即/下次）、黄金3秒钩子库、评论选题池与主人自媒体人设档案。对标数据永远与主知识库和重点关注博主区严格隔离。',
    inputSchema: {
      type: 'object',
      properties: {
        platform: { type: 'string', description: '可选平台筛选：all / douyin / channels / bilibili / xiaohongshu / kuaishou' },
        deconstruct_status: { type: 'string', description: '可选拆解状态筛选：all / done / queued_now / queued_next / running' },
        author: { type: 'string', description: '可选按对标博主昵称筛选' },
        q: { type: 'string', description: '可选关键词搜索' },
      },
    },
  },
  {
    name: 'clipvault_compound_manage',
    description: '【3.0 复利视频工作站管理】管理对标博主池、把普通视频移入/移出复利工作站、投递跨平台视频链接到拆解队列（支持立即拆解 now 或下次穿透一起拆 next），或更新主人自媒体账号人设。所有移入对标区的博主和视频会自动从主知识库与重点博主区隐藏隔离。',
    inputSchema: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: ['add_creator', 'remove_creator', 'move_to_benchmark', 'restore_to_vault', 'enqueue_url', 'save_persona'],
          description: '操作类型',
        },
        platform: { type: 'string', description: '平台 ID（douyin / channels / bilibili / xiaohongshu / kuaishou）' },
        nickname: { type: 'string', description: '对标博主昵称（add_creator 时使用）' },
        profile_url: { type: 'string', description: '对标博主主页链接（可选）' },
        sec_uid: { type: 'string', description: '可选 sec_uid / mid' },
        niche: { type: 'string', description: '赛道标签（如 AI干货 / 口播知识）' },
        benchmark_note: { type: 'string', description: '对标学习备注' },
        mode: { type: 'string', enum: ['now', 'next'], description: 'now=现在一键拆解，next=下次穿透顺便拆解（默认 next）' },
        migrate_existing_videos: { type: 'boolean', description: 'add_creator 时是否把该博主已有视频自动隔离迁入工作站（默认 true）' },
        creator_id: { type: 'number', description: 'remove_creator 时的对标博主 ID' },
        restore_videos_to_vault: { type: 'boolean', description: 'remove_creator 时是否把其视频移回普通主库（默认 false）' },
        ids: { type: 'array', items: { type: 'number' }, description: 'move_to_benchmark / restore_to_vault 时的视频 ID 数组' },
        url: { type: 'string', description: 'enqueue_url 时的单条视频链接' },
        title: { type: 'string', description: 'enqueue_url 时的可选视频标题' },
        author: { type: 'string', description: 'enqueue_url 时的可选博主名' },
        persona: { type: 'object', description: 'save_persona 时的自媒体人设对象 {account_name, niche, audience, tone, signature_cta, custom_rules}' },
      },
      required: ['action'],
    },
  },
  {
    name: 'clipvault_compound_commit',
    description: '【3.0 复利视频工作站 · 提交深度爆款拆解】为指定对标视频写入深度结构化爆款拆解（黄金3秒钩子、五段式情绪节奏切片、爆款成因、评论区痛点选题、一键复刻脚本骨架与分镜表），自动标记对应任务完成，并返回包含本地视频/关键帧/封面绝对路径的复刻资产包供 Agent 或剪辑软件直接复用。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number', description: '对标视频条目 ID（与 video_key 二选一）' },
        video_key: { type: 'string', description: '或传 video_key（如 douyin:74xxx / bilibili:BV1xxx）' },
        deconstruct: {
          type: 'object',
          description: '结构化拆解对象：{ hook_type, hook_line, hook_why, pacing_segments: [{phase, start, end, color, purpose, summary}], viral_drivers: string[], comment_topics: string[], cta_pattern, visual_style, target_audience, remix_skeleton, remix_storyboard: [{shot, time, visual, copy, tip}], confidence_note }',
        },
        benchmark_niche: { type: 'string', description: '可选：更新赛道标签' },
        benchmark_note: { type: 'string', description: '可选：更新对标笔记' },
      },
      required: ['deconstruct'],
    },
  },
  {
    name: 'clipvault_distillery_search',
    description: '【只读】检索主人在「个人知识沉淀池」中亲自总结的永久沉淀笔记与已保存关键帧路径。沉淀池属于主人独有核心资产，Agent 仅可只读查阅以辅助回答或创作，严禁擅自修改或删除。',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '可选搜索关键词（留空则返回全部沉淀笔记列表）' },
        category: { type: 'string', description: '可选分类筛选' },
        maturity: { type: 'string', enum: ['all', 'seed', 'refining', 'distilled'], description: '可选成熟度筛选：seed(萌芽) / refining(提炼中) / distilled(已入沉淀池)' },
        limit: { type: 'number', description: '最大返回条数（默认 15）' },
      },
    },
  },
  {
    name: 'clipvault_stats',
    description: '查看本地 ClipVault 知识库总览、领域分布、L1-L4 穿透等级统计、重点关注博主状态、复利视频工作站隔离统计、个人知识沉淀池统计、ClipPro 共享资产池统计、6 大原生平台能力、本地存储占用、待提交批次数、最新批次战报与关键文件路径。',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'clipvault_list_clippro_assets',
    description: '查看 ClipVault 与 ClipPro 双端零倒腾共享资产池汇总与明细（templates 模板 / formats 格式规范 / music_assets 音乐卡点 / projects 关联剪辑工程）。',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['all', 'templates', 'formats', 'music', 'projects'], description: '资产类别（默认 all）' },
        query: { type: 'string', description: '可选关键词过滤' },
      },
    },
  },
  {
    name: 'clipvault_promote_to_clippro',
    description: '将指定视频的真实音乐/节拍、格式规范、复刻模板占位或关联剪辑草稿零拷贝纳管进共享 ClipPro 资产池（幂等操作，不复制大文件）。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'integer', description: '视频条目 ID' },
        include_music: { type: 'boolean', description: '是否纳管真实音乐与节拍（有音乐时默认 true）' },
        include_format: { type: 'boolean', description: '是否提炼格式与节奏规范（默认 true）' },
        include_template: { type: 'boolean', description: '是否登记待复刻模板（默认 false）' },
        create_project: { type: 'boolean', description: '是否同时创建关联剪辑工程草稿（默认 false）' },
        aspect_ratio: { type: 'string', description: '目标画幅，默认 9:16' },
      },
      required: ['id'],
    },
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

  if (name === 'clipvault_extract_music') {
    const py = resolvePythonBin();
    if (!py.ok) return { ok: false, error: '未检测到可用 Python 环境，无法提取音轨与节拍' };
    const penPy = path.resolve(APP_ROOT, 'tools', 'clipvault_penetrate.py');
    const store = createDatabase(DB_PATH, CONFIG_PATH);
    try {
      let item = null;
      if (args.id) {
        item = store.getItemById(Number(args.id));
      } else if (args.video_key) {
        const row = store.db.prepare('SELECT id FROM videos WHERE video_key = ? LIMIT 1').get(String(args.video_key).trim());
        if (row?.id) item = store.getItemById(row.id);
      }
      if (!item) return { ok: false, error: '未找到对应的视频条目' };
      if (!item.local_video_path) return { ok: false, error: '该视频尚未缓存到本地，无法提取独立音轨' };
      const rel = String(item.local_video_path).replace(/^\/api\/media\//, '').replace(/^\/+/, '');
      const videoAbs = path.resolve(RUNTIME.mediaDir, rel);
      const relCheck = path.relative(path.resolve(RUNTIME.mediaDir), videoAbs);
      if (!relCheck || relCheck.startsWith('..') || path.isAbsolute(relCheck) || !fs.existsSync(videoAbs)) {
        return { ok: false, error: '本地视频文件不存在或路径非法' };
      }
      const pyRes = await new Promise((resolve) => {
        execFile(
          py.bin,
          [...py.prefixArgs, penPy, '--extract-music', '--video', videoAbs, '--video-key', item.video_key, '--media-root', RUNTIME.mediaDir],
          { cwd: APP_ROOT, encoding: 'utf8', timeout: 120_000, maxBuffer: 10 * 1024 * 1024 },
          (err, stdout, stderr) => {
            const lines = String(stdout || '').trim().split(/\r?\n/).filter(Boolean);
            const last = lines[lines.length - 1] || '';
            try {
              resolve(JSON.parse(last));
              return;
            } catch {}
            resolve({ ok: false, error: (stderr || err?.message || last || '音轨提取失败').trim().slice(0, 300) });
          }
        );
      });
      if (!pyRes.ok || !pyRes.music_meta) return { ok: false, error: pyRes.error || '音轨提取失败' };
      const mergedMusic = mergeMusicMeta(item.music_meta, pyRes.music_meta);
      const updated = store.updateVideoMediaMeta(item.id, { music_meta: mergedMusic });
      return { ok: true, id: item.id, music_meta: updated?.music_meta || mergedMusic, elapsed_sec: pyRes.elapsed_sec || 0 };
    } finally {
      store.close();
    }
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
      const styleMem = store.getStyleMemory();
      return { ...item, reader_profile: styleMem.reader_profile };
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
      if (args.plain_explainer !== undefined) patch.plain_explainer = String(args.plain_explainer);
      if (args.deep_insights && typeof args.deep_insights === 'object') patch.deep_insights = args.deep_insights;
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
      if (action === 'update_reader_profile' && args.reader_profile && typeof args.reader_profile === 'object') {
        return { ok: true, style_memory: store.saveReaderProfile(args.reader_profile) };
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

    if (name === 'clipvault_compound_list') {
      const overview = store.getCompoundStudioOverview({
        platform: args.platform || 'all',
        deconstruct_status: args.deconstruct_status || 'all',
        author: args.author || 'all',
        q: args.q || '',
      });
      const reminder = buildAgentReminder(store);
      return {
        ok: true,
        isolation_rule: '复利视频工作站严格与主知识库及重点关注博主区隔离（workspace_scope=benchmark / role=benchmark），绝不混入普通列表。',
        stats: overview.stats,
        creators: overview.creators,
        tasks: overview.tasks.slice(0, 40),
        persona: overview.persona,
        hook_type_counts: overview.hook_type_counts,
        hooks_count: overview.hooks_library.length,
        comment_topics_count: overview.comment_topics_pool.length,
        items: overview.items.slice(0, 40).map((it) => ({
          id: it.id,
          video_key: it.video_key,
          platform: it.platform,
          title: it.title,
          author: it.author,
          duration: it.duration,
          digg_count: it.digg_count,
          penetration_level: it.penetration_level,
          deconstruct_status: it.deconstruct_status,
          benchmark_niche: it.benchmark_niche,
          benchmark_note: it.benchmark_note,
          local_video_path: it.local_video_path,
          hook_type: it.deconstruct?.hook_type || '',
          hook_line: it.deconstruct?.hook_line || '',
          pacing_count: Array.isArray(it.deconstruct?.pacing_segments) ? it.deconstruct.pacing_segments.length : 0,
        })),
        ...(reminder.length > 0 ? { _agent_reminder: reminder } : {}),
      };
    }

    if (name === 'clipvault_compound_manage') {
      const action = String(args.action || '').trim();
      const mode = args.mode === 'now' ? 'now' : 'next';

      if (action === 'add_creator') {
        const platformId = String(args.platform || detectPlatform('', args.profile_url || '') || 'douyin').trim().toLowerCase();
        const created = store.upsertFollowedCreator({
          platform: platformId,
          nickname: args.nickname,
          profile_url: args.profile_url || '',
          sec_uid: args.sec_uid || '',
          niche: args.niche || '',
          benchmark_note: args.benchmark_note || '',
          role: 'benchmark',
          benchmark_schedule: mode,
          migrate_existing_videos: args.migrate_existing_videos !== false,
        });
        if (!created) return { error: '请至少提供对标博主昵称或主页链接' };
        const task = store.enqueueCompoundTask({
          target_type: 'creator',
          target_id: created.id,
          platform: created.platform,
          title: `对标博主 @${created.nickname}`,
          url: created.profile_url || '',
          author: created.nickname,
          mode,
        });
        return {
          ok: true,
          action,
          creator: created,
          task,
          isolation_note: `对标博主 @${created.nickname} 及其关联视频已隔离进「复利视频工作站」，不会出现在主知识库和重点关注博主专区。`,
        };
      }

      if (action === 'remove_creator') {
        const cid = Number(args.creator_id || 0);
        if (!cid) return { error: '请提供有效的 creator_id' };
        const ok = store.removeFollowedCreator(cid, { restoreVideosToVault: Boolean(args.restore_videos_to_vault) });
        return ok ? { ok: true, action, removed_id: cid, restored_to_vault: Boolean(args.restore_videos_to_vault) } : { error: '未找到对应对标博主' };
      }

      if (action === 'move_to_benchmark' || action === 'restore_to_vault') {
        const ids = Array.isArray(args.ids) ? args.ids.map(Number).filter(Boolean) : [];
        if (!ids.length) return { error: '请提供非空视频 ids 数组' };
        const scope = action === 'restore_to_vault' ? 'vault' : 'benchmark';
        const moved = store.setVideoWorkspaceScope(ids, scope, {
          deconstruct_status: scope === 'benchmark' ? (mode === 'now' ? 'queued_now' : 'queued_next') : 'none',
          benchmark_niche: args.niche || '',
          benchmark_note: args.benchmark_note,
        });
        const tasks = [];
        if (scope === 'benchmark') {
          for (const it of moved) {
            const t = store.enqueueCompoundTask({
              target_type: 'video',
              target_id: it.id,
              video_key: it.video_key,
              platform: it.platform,
              title: it.title,
              url: it.url,
              author: it.author,
              mode,
            });
            tasks.push(t);
            if (mode === 'now' && ((it.transcript && it.transcript.length >= 25) || (Array.isArray(it.key_points) && it.key_points.length >= 2))) {
              const dec = buildBaselineDeconstruct(it);
              store.saveVideoDeconstruct(it.id, dec, { status: 'done' });
            }
          }
        }
        return {
          ok: true,
          action,
          scope,
          mode,
          moved_count: moved.length,
          ids: moved.map((m) => m.id),
          tasks,
        };
      }

      if (action === 'enqueue_url') {
        const url = String(args.url || '').trim();
        if (!url) return { error: '请提供视频链接 url' };
        const platform = String(args.platform || detectPlatform('', url) || 'douyin').trim().toLowerCase();
        const title = String(args.title || '').trim() || `${platform.toUpperCase()} 对标爆款待拆解`;
        const author = String(args.author || '').trim();
        const videoKey = computeVideoKey({ platform, url, title, author });
        const today = getBeijingDateString();
        const imp = store.importItems(
          [
            {
              video_key: videoKey,
              platform,
              source_list: '对标',
              title,
              author,
              url,
              collected_at: today,
              published_at: today,
              category: String(args.niche || '').trim() || '对标拆解',
              penetration_level: 'L1',
              tldr: mode === 'now' ? '已投递复利工作站，等待立即深度拆解' : '已排入下次穿透顺便拆解',
              workspace_scope: 'benchmark',
              deconstruct_status: mode === 'now' ? 'queued_now' : 'queued_next',
              benchmark_niche: String(args.niche || '').trim(),
              benchmark_note: String(args.benchmark_note || '').trim(),
            },
          ],
          'mcp_compound_url',
          `MCP 投递对标视频：${title}`
        );
        const itemId = imp.touched_ids?.[0] || 0;
        const item = itemId ? store.getItemById(itemId) : null;
        const task = store.enqueueCompoundTask({
          target_type: 'video',
          target_id: itemId,
          video_key: item?.video_key || videoKey,
          platform,
          title: item?.title || title,
          url,
          author,
          mode,
        });
        return { ok: true, action, item_id: itemId, video_key: item?.video_key || videoKey, task };
      }

      if (action === 'save_persona') {
        const saved = store.saveCreatorPersona(args.persona || {});
        return { ok: true, action, persona: saved };
      }

      return { error: `未知的 action: ${action}` };
    }

    if (name === 'clipvault_compound_commit') {
      let targetId = Number(args.id || 0);
      if (!targetId && args.video_key) {
        const row = store.db.prepare('SELECT id FROM videos WHERE video_key = ?').get(String(args.video_key).trim());
        if (row) targetId = Number(row.id);
      }
      if (!targetId) return { error: '请提供有效的视频 id 或 video_key' };
      const existing = store.getItemById(targetId);
      if (!existing) return { error: `未找到 ID=${targetId} 的视频条目` };
      if (existing.workspace_scope !== 'benchmark') {
        store.setVideoWorkspaceScope([targetId], 'benchmark', { deconstruct_status: 'running' });
      }
      const updated = store.saveVideoDeconstruct(targetId, args.deconstruct || {}, {
        status: 'done',
        benchmark_niche: args.benchmark_niche !== undefined ? String(args.benchmark_niche) : undefined,
        benchmark_note: args.benchmark_note !== undefined ? String(args.benchmark_note) : undefined,
      });
      const pack = buildRemixAssetPack(updated, store.getCreatorPersona(), RUNTIME.mediaDir);
      return {
        ok: true,
        id: updated.id,
        title: updated.title,
        workspace_scope: updated.workspace_scope,
        deconstruct_status: updated.deconstruct_status,
        deconstruct: updated.deconstruct,
        remix_asset_pack: pack,
      };
    }

    if (name === 'clipvault_distillery_search') {
      const lim = Math.max(1, Math.min(40, Number(args.limit) || 15));
      const notes = store
        .listDistilledNotes({
          q: args.query || '',
          category: args.category || 'all',
          maturity: args.maturity || 'all',
        })
        .slice(0, lim);
      return {
        read_only_policy: '个人沉淀池属于主人独有知识资产，MCP 严格只读，不可由 Agent 擅自修改或删除。',
        total: notes.length,
        distillery_dir: store.distilleryDir,
        notes: notes.map((n) => ({
          id: n.id,
          title: n.title,
          summary: n.summary,
          category: n.category,
          tags: n.tags,
          maturity: n.maturity,
          pinned: n.pinned,
          content_md: n.content_md,
          markdown_path: n.markdown_path,
          saved_frames: n.saved_frames,
          source_videos: n.source_videos,
          updated_at: n.updated_at,
        })),
      };
    }

    if (name === 'clipvault_list_clippro_assets') {
      const kind = String(args.kind || 'all');
      const filters = args.query ? { q: String(args.query) } : {};
      const stats = store.getClipProAssetsStats();
      if (kind === 'templates') return { ok: true, stats, templates: store.listClipProTemplates(filters) };
      if (kind === 'formats') return { ok: true, stats, formats: store.listClipProFormats(filters) };
      if (kind === 'music') return { ok: true, stats, music_assets: store.listClipProMusicAssets(filters) };
      if (kind === 'projects') return { ok: true, stats, projects: store.listClipProProjects(filters) };
      return {
        ok: true,
        clippro_dir: RUNTIME.clipproDir,
        stats,
        templates: store.listClipProTemplates(filters),
        formats: store.listClipProFormats(filters),
        music_assets: store.listClipProMusicAssets(filters),
        projects: store.listClipProProjects(filters),
      };
    }

    if (name === 'clipvault_promote_to_clippro') {
      const id = Number(args.id || 0);
      if (!id) return { error: '请提供有效的视频条目 id' };
      const promoted = store.promoteVideoToClipProAssets(id, {
        include_music: args.include_music,
        include_format: args.include_format,
        include_template: args.include_template,
        create_project: args.create_project,
        aspect_ratio: args.aspect_ratio,
      });
      if (!promoted) return { error: `未找到 ID=${id} 的视频条目` };
      return { ok: true, promoted, stats: store.getClipProAssetsStats() };
    }

    if (name === 'clipvault_stats') {
      const stats = store.getStats();
      const storage = computeStorageStatus({ appRoot: APP_ROOT, dataDir: RUNTIME.dataDir, mediaDir: RUNTIME.mediaDir, store });
      const batchInfo = readPendingBatchSummary();
      const reminder = buildAgentReminder(store);
      return {
        version: APP_VERSION,
        native_platforms: ['douyin', 'channels', 'bilibili', 'xiaohongshu', 'kuaishou', 'youtube'],
        counts: stats.counts,
        levels: stats.levels,
        categories: stats.categories,
        followed_creators: stats.followed_creators,
        creator_zone_count: stats.creator_zone_count,
        compound_stats: stats.compound_stats,
        distillery_stats: stats.distillery_stats,
        clippro_assets_stats: stats.clippro_assets_stats,
        pending_batches: batchInfo ? batchInfo.pending_count : 0,
        total_batches: batchInfo ? batchInfo.total_batches : 0,
        storage,
        recent_runs: stats.recent_runs.slice(0, 5),
        catalog_index_path: store.catalogIndexPath,
        style_memory_path: store.styleMemoryMirrorPath,
        distillery_dir: store.distilleryDir,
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

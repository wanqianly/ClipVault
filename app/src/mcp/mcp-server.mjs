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
import { getMotionSpecByCode, loadCuratedMotionCatalog } from '../server/clippro/clippro-motion-catalog.mjs';
import { loadAduDynamicPacks } from '../server/clippro/clippro-template-engine.mjs';
import {
  listClipProSkills,
  getExpressionDnaSkill,
  analyzeScriptMetrics,
  saveClipProSkill,
  syncVoiceBankIntoExpressionDna,
} from '../server/clippro/clippro-skills-engine.mjs';
import { readProductionDispatchPack, saveDispatchPlatformEdit } from '../server/clippro/clippro-dispatch-engine.mjs';
import { applyAgentJobResult } from '../server/clippro/clippro-agent-bridge.mjs';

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
    return String(pkg.version || '4.3.0');
  } catch {
    return '4.3.0';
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
  const queuedAgentJobs = store.listAgentJobs({ status: 'queued', limit: 20 });
  if (queuedAgentJobs.length > 0) {
    reminders.push(
      `ClipPro 工作台有 ${queuedAgentJobs.length} 条主人刚点下的一键待办任务（${queuedAgentJobs.slice(0, 3).map((j) => `${j.code} ${j.title}`).join('、')}），请调用 clippro_list_agent_jobs 领取执行，完成后调用 clippro_complete_agent_job 自动写回界面！`
    );
  }
  return reminders;
}

const TOOLS = [
  {
    name: 'clip_ecosystem_manifest',
    description: '【首次连接必调 · 全知地图】一次性获取 ClipVault（知识库）+ ClipPro（创作弹药库与视频复刻工作台）双端完整地图：全部路径、29 个工具分工、私有个人资产目录（fx/music/remake_packs）、#V/#B/#FX/#M 编号规则、以及「若主人当前没用 ClipPro 则 Pro 能力先静默待命」守则。',
    inputSchema: { type: 'object', properties: {} },
  },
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
  {
    name: 'clippro_list_fx',
    description: '【ClipPro 导演级高阶动效库】列出全部 10 大旗舰交互动效（#FX01~#FX10 WebGL2 粒子场/棱镜极光/React Bits GLSL/Astra 粒子球/3D 叠牌）与筛选后的高阶 Three.js/GSAP 导演动效清单（#FX11+）。',
    inputSchema: {
      type: 'object',
      properties: {
        category: { type: 'string', description: '可选分类筛选：Clip 招牌 / Shader 光影 / 3D 空间 / 粒子与节拍 / 交互微动效 / 文字动效 / 电影运镜 / AI 与 UI 叙事 / 数据叙事 / 电影转场 / 光影氛围' },
        query: { type: 'string', description: '可选关键词或编号搜索（如 #FX01 / 粒子 / 3D）' },
        limit: { type: 'number', description: '返回条数上限（默认 30）' },
      },
    },
  },
  {
    name: 'clippro_get_fx_spec',
    description: '【ClipPro 编号直出完整动效代码与参数】只要用户提到一个动效编号（如 #FX01 / #FX03 / #FX12），立即调用本工具获取该动效的精准来源、React Bits MCP/shadcn 安装命令、默认参数 JSON 与本机可运行源码片段，彻底杜绝 AI 瞎写或降配复刻。',
    inputSchema: {
      type: 'object',
      properties: {
        code: { type: 'string', description: '动效编号或 ID（如 #FX01 / FX03 / #FX12 / clip-webgl-particles）' },
      },
      required: ['code'],
    },
  },
  {
    name: 'clippro_list_video_templates',
    description: '【ClipPro 真实视频模板库】列出已从真实爆款视频逆向提取的视频节奏蓝图（含五段结构、切镜密度、推荐 #FX 动效与可替换槽位 slots）以及本机 13 套阿杜动态视频模板包。',
    inputSchema: {
      type: 'object',
      properties: {
        include_adu_packs: { type: 'boolean', description: '是否同时列出本机 13 套阿杜动态视频包（默认 true）' },
      },
    },
  },
  {
    name: 'clippro_commit_music',
    description: '【ClipPro 音乐试听台入库/更新】供同一个 Agent 在穿透视频或响应「急穿透音乐」时写入真实曲名、音乐作者、完整原音频本地路径、发布时间、火爆时间、爆火高潮秒段（viral_start_sec 到 viral_end_sec）、做视频推荐指数（1-100）与筛选状态（keep 精选可用 / inbox 待听 / discard 用不上）。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'integer', description: '可选：更新已有音乐资产 ID' },
        source_video_id: { type: 'integer', description: '可选：关联 ClipVault 视频 ID' },
        title: { type: 'string', description: '真实音乐曲名（必填）' },
        author: { type: 'string', description: '歌手 / 作曲作者' },
        platform: { type: 'string', description: '来源平台：douyin / bilibili / xiaohongshu / youtube 等' },
        audio_path: { type: 'string', description: '完整原音频本地绝对路径或 /api/media/... 路径' },
        published_at: { type: 'string', description: '曲目发布时间（如 2026-10-18）' },
        viral_period: { type: 'string', description: '火爆时间 / 趋势期（如 2026-12 爆发上升期）' },
        viral_start_sec: { type: 'number', description: '爆火/高潮黄金区间起始秒数（如 14.5）' },
        viral_end_sec: { type: 'number', description: '爆火/高潮黄金区间结束秒数（如 38.0）' },
        recommend_score: { type: 'integer', description: '当前做视频推荐指数 1-100（综合热度、卡点与适配度）' },
        recommend_reason: { type: 'string', description: '推荐理由与适用视频类型（如 适合 AI 工具硬核盘点前 3 秒强起势）' },
        curation_status: { type: 'string', enum: ['keep', 'inbox', 'discard'], description: '筛选状态：keep(精选可用) / inbox(待听筛选) / discard(用不上)' },
        bpm: { type: 'number', description: 'BPM 速度' },
        duration_sec: { type: 'number', description: '原音频总时长（秒）' },
        mood_tags: { type: 'array', items: { type: 'string' }, description: '风格/情绪标签' },
        source_url: { type: 'string', description: '来源视频或音乐链接' },
        starred: { type: 'boolean', description: '是否置顶' },
      },
      required: ['title'],
    },
  },
  {
    name: 'clippro_commit_blueprint',
    description: '【ClipPro AI 穿透视频模板】由 Agent 自行穿透任意爆款视频并提交结构化双视图视频模板蓝图（锁定骨架五幕节奏、切镜节奏、推荐 #FX 动效与可替换槽位 slots），主人无需手动拆解。',
    inputSchema: {
      type: 'object',
      properties: {
        source_video_id: { type: 'integer', description: '来源视频 ID（可选）' },
        name: { type: 'string', description: '模板名称（必填）' },
        aspect_ratio: { type: 'string', description: '画幅比例：9:16 或 16:9' },
        duration_sec: { type: 'number', description: '参考总时长（秒）' },
        blueprint: {
          type: 'object',
          description: '蓝图结构对象：{ canvas, pacing, audio_grid, segments: [{ id, role_zh, start_sec, end_sec, duration_sec, shot_count, color, recommended_fx, cue }], slots: [{ key, label, value, example }] }',
        },
        tags: { type: 'array', items: { type: 'string' }, description: '模板标签' },
        notes: { type: 'string', description: '适用赛道与核心复刻要领' },
      },
      required: ['name', 'blueprint'],
    },
  },
  {
    name: 'clippro_export_remake_pack',
    description: '【ClipPro 视频复刻包导出】把指定视频/蓝图、爆款拆解、二创脚本与配套原音频整理为文件名一一对应的私有复刻包（存放在 data/clippro/personal_assets/remake_packs/，绝不污染开源仓库），返回精确路径可直接拖给任意 Agent。',
    inputSchema: {
      type: 'object',
      properties: {
        video_id: { type: 'integer', description: '来源视频 ID' },
        template_id: { type: 'integer', description: '来源视频蓝图模板 ID' },
        remix_script: { type: 'string', description: '可选：附带最新二创口播脚本' },
      },
    },
  },
  {
    name: 'clippro_unpack_fragment',
    description: '【进阶 · 视频片段拆封】当主人只想精准复刻某一段（如 00:05–00:18 黄金钩子/神级转场）而非整条视频时，自动用本机 ffmpeg 切出独立 MP4 片段原片 + 独立音频 + 密集分镜参考帧 + 专属片段复刻包，编号 #S 入拆封片段仓。',
    inputSchema: {
      type: 'object',
      properties: {
        video_id: { type: 'integer', description: '来源视频 ID' },
        start_sec: { type: 'number', description: '片段入点（秒）' },
        end_sec: { type: 'number', description: '片段出点（秒）' },
        title: { type: 'string', description: '片段标题（如：3秒反转黄金开场）' },
        role_tag: { type: 'string', description: '功能标签：黄金开场钩子 / 神级转场 / 视觉实证 / 数据对比 / 情绪反转 / 金句收口' },
        technique_notes: { type: 'string', description: '可选：该片段运镜与复刻要点' },
        fx_codes: { type: 'array', items: { type: 'string' }, description: '可选：配套私有高阶动效编号（如 ["#FX01","#FX04"]）' },
      },
      required: ['video_id', 'start_sec', 'end_sec'],
    },
  },
  {
    name: 'clippro_list_fragments',
    description: '列出 ClipPro「拆封片段仓」全部原子片段（#S1, #S2...），含独立 MP4、密集分镜帧、该段逐字稿与复刻包路径，支持跨博主多片段拼装成新爆款。',
    inputSchema: {
      type: 'object',
      properties: {
        role_tag: { type: 'string', description: '可选功能标签筛选' },
        q: { type: 'string', description: '可选关键词搜索' },
      },
    },
  },
  {
    name: 'clippro_sync_hot_music',
    description: '【进阶 · 做视频专用 BGM 场景分榜雷达】一键拉取抖音/快手/剪映卡点热歌、科技展示/高燃电音、Vlog氛围/听歌识曲/影视金曲与轻量纯音乐 4 大剪辑场景实时榜单（覆盖网易云日更BGM/QQ抖音电音识曲/酷狗抖音快手DJ共15路真实数据源），均衡自动下载 Top 8 完整原音频（.m4a）算出真实 BPM、48 柱波形与爆火高潮秒段入试听台。',
    inputSchema: {
      type: 'object',
      properties: {
        scene: { type: 'string', description: '场景分榜：all（默认综合4场景） / douyin_cut（抖音剪映卡点） / tech_edm（科技展示高燃电音） / vlog_mood（Vlog氛围与识曲影视） / instrumental（纯音乐铺底）' },
        top_n: { type: 'integer', description: '拉取榜单曲目数（默认 28）' },
        auto_download: { type: 'integer', description: '自动下载完整原音频并算高潮的曲数（默认 8）' },
      },
    },
  },
  {
    name: 'clippro_list_video_trends',
    description: '【进阶 · 做视频爆款风向榜查询】读取当前已同步的抖音实时热点选题榜、B站全站飙升/科技数码/知识干货/影视剪辑/AI工具热门视频榜、以及 GitHub 今日飙升开源项目榜，帮助主人快速选今天拍什么爆款、找哪条视频来拆封复刻。',
    inputSchema: {
      type: 'object',
      properties: {
        board: { type: 'string', description: '榜单过滤：all / douyin_hot / bili_popular / bili_tech / bili_know / bili_film / bili_ai / github_ai' },
        q: { type: 'string', description: '关键词筛选' },
        limit: { type: 'integer', description: '返回条数上限（默认 20）' },
      },
    },
  },
  {
    name: 'clippro_sync_video_trends',
    description: '【进阶 · 实时刷新做视频爆款风向榜 + 定时周期 + 中文项目解读回写】实时抓取今日抖音热点榜、B站 5 大爆款视频榜与 GitHub 今日飙升榜（含中文用途说明），也支持设置定时刷新周期（默认 7 天）或由 Agent 批量回写中文「干什么的/亮点/爆款拍法」深度解读（传 enrich_items）。',
    inputSchema: {
      type: 'object',
      properties: {
        boards: { type: 'array', items: { type: 'string' }, description: '可选刷新指定分榜' },
        limit_per_board: { type: 'integer', description: '每个分榜拉取条数（默认 16）' },
        auto_sync_enabled: { type: 'boolean', description: '可选：开启或关闭定时自动刷新（默认开启）' },
        interval_days: { type: 'integer', description: '可选：定时刷新天数周期（默认 7 天，可选 1~30）' },
        enrich_items: {
          type: 'array',
          description: '可选：由 Agent 批量回写中文项目解读，每项 { uid, zh_what, zh_category, zh_why_hot, zh_video_angle, zh_audience }',
          items: { type: 'object' },
        },
      },
    },
  },
  {
    name: 'clippro_separate_audio',
    description: '【后台自动 · 音乐纯音乐版/人声版双轨分离】由接入的 Agent 在后台调用本机 UVR5 将任意热门音乐或视频原声分离为「曲名_纯音乐.mp3（去人声伴奏，适合口播垫乐）」和「曲名_人声.mp3（干声）」，自动落盘并写入试听台数据库，供主人随时一键切换试听与复制。',
    inputSchema: {
      type: 'object',
      properties: {
        music_asset_id: { type: 'integer', description: 'ClipPro 音乐资产 ID（与 video_id 二选一）' },
        video_id: { type: 'integer', description: 'ClipVault 视频 ID（可选，从原视频音轨分离）' },
        model: { type: 'string', description: '可选模型文件名（默认 UVR-MDX-NET-Inst_HQ_3.onnx）' },
      },
    },
  },
  {
    name: 'clippro_auto_unpack_fragments',
    description: '【后台自动 · AI 自动拆封 2–3 段精华入选择仓】由 Agent 在后台结合视频分幕结构与节奏，自动切出最值钱的 2–3 段独立 MP4 + 音频 + 密集分镜帧（编号 #S）送入 ClipPro 片段选择仓，主人无需手动填写起止秒数。',
    inputSchema: {
      type: 'object',
      properties: {
        video_id: { type: 'integer', description: 'ClipVault 视频 ID（必填）' },
        max_fragments: { type: 'integer', description: '最多拆封段数（默认 3，范围 1-5）' },
        fx_codes: { type: 'array', items: { type: 'string' }, description: '可选：配套私有动效编号' },
      },
      required: ['video_id'],
    },
  },
  {
    name: 'clippro_update_benchmark_creator',
    description: '【后台自动 · 对标博主深度剖析归档】由 Agent 在后台归纳对标博主的垂直赛道、人设差异化、黄金前 3 秒钩子公式与镜头切镜节奏，写入对标博主剖析仪表盘。',
    inputSchema: {
      type: 'object',
      properties: {
        creator_id: { type: 'integer', description: '对标博主 ID（必填）' },
        niche: { type: 'string', description: '赛道与定位标签' },
        persona_summary: { type: 'string', description: '人设定位与差异化护城河' },
        hook_formula: { type: 'string', description: '黄金前 3 秒钩子公式与高频句式' },
        pacing_profile: { type: 'string', description: '镜头语言、均镜时长与切镜节奏规律' },
      },
      required: ['creator_id'],
    },
  },
  {
    name: 'clippro_creator_persona',
    description: '【后台自动 · 读写主人完整 4 维自媒体人设档案】支持 get 读取当前完整人设（含多套主/副号预设），或 save 在完成 AI 5 题采访/讨论后自动写回账号定位、镜头口播人格、视觉审美与内容红线、差异化护城河与反差标签。',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['get', 'save'], description: 'get 读取 / save 保存（默认 get）' },
        persona: {
          type: 'object',
          description: 'action="save" 时写入的完整人设对象：account_name, niche, content_goal, audience, tone, opening_hook_style, signature_cta, visual_style, content_boundaries, moat_cases, custom_rules, persona_tags, active_preset_id, presets',
        },
      },
    },
  },
  {
    name: 'clippro_get_studio_recipe',
    description: '【AI 拼装剪辑台 · 一键取走最新物理出片配方包】读取主人在 ClipPro「AI 拼装剪辑台」里编排并一键打包好的完整配方（含已精准物理裁切好的 S1/S2 视频段 MP4、已裁好区间的 M1/M2 原曲/纯音乐 MP3、D1/D2 动效源码路径、编排公式与主人的一句话制作指令），零歧义直接出片。',
    inputSchema: {
      type: 'object',
      properties: {
        recipe_id: { type: 'string', description: '可选配方 ID（如 R_20261223_131500）；留空默认读取最新打包的配方' },
        list_recent: { type: 'boolean', description: '设为 true 时同时列出最近 10 份打包配方摘要' },
      },
    },
  },
  {
    name: 'clippro_lyria_status',
    description: '【版权红绿灯与 Lyria 3.5 原创 BGM 实记账本（只读）】查看收藏精选音乐的绿灯原创轨就绪数、待转列表、本机实记花费与今日/本月硬熔断余量（不暴露明文 API Key）。',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'clippro_list_skills',
    description: '【ClipPro 本地 Skill 策略仓与个人表达 DNA（单一源文件）】读取主人在 ClipPro 中维护的拆解 Skill、改写 Skill 和去 AI 味表达 DNA 红线，写脚本或拆爆款前务必先读。',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['all', 'dna', 'deconstruct', 'rewrite'], description: '按类型过滤 Skill' },
      },
    },
  },
  {
    name: 'clippro_list_productions',
    description: '【ClipPro 作品流水线】查看当前 5 态流水线（选题/脚本/视觉制作/分发包就绪/已发布）中的视频作品、参考原稿、我的改写稿、字数红线核对与关联分发包路径。',
    inputSchema: {
      type: 'object',
      properties: {
        stage: { type: 'string', enum: ['all', 'idea', 'scripting', 'producing', 'packaged', 'published'] },
        q: { type: 'string' },
      },
    },
  },
  {
    name: 'clippro_commit_production',
    description: '【写入/更新 ClipPro 作品流水线】创建新作品，或将 Agent 完成的五维商业拆解（deconstruct_5d）、去 AI 味改写定稿（draft_script）、阶段流转（stage）或分发包路径直接写回 ClipPro（自动生成本地 Markdown 镜像与撤销历史）。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number', description: '更新已有作品时传 id；新建留空' },
        title: { type: 'string' },
        stage: { type: 'string', enum: ['idea', 'scripting', 'producing', 'packaged', 'published'] },
        source_title: { type: 'string' },
        source_url: { type: 'string' },
        source_transcript: { type: 'string' },
        deconstruct_5d: { type: 'object' },
        draft_script: { type: 'string' },
        rewrite_skill_id: { type: 'string' },
        dispatch_pack_dir: { type: 'string' },
        dispatch_pack_name: { type: 'string' },
        notes: { type: 'string' },
        review_notes: { type: 'string', description: '单条视频的深度复盘解读与跨平台数据归因结论（显示在数据复盘中心）' },
      },
    },
  },
  {
    name: 'clippro_get_dispatch_pack',
    description: '【读取 7 平台分发包】读取指定流水线作品绑定的本地 dispatch_manifest.json 与 7 平台标题/正文/标签/置顶评论/合规规则。',
    inputSchema: {
      type: 'object',
      properties: {
        production_id: { type: 'number', description: '作品流水线 ID' },
      },
      required: ['production_id'],
    },
  },
  {
    name: 'clippro_update_dispatch_platform',
    description: '【直改 7 平台分发包文案（原子双写 JSON + .md）】修改指定作品在某个平台的标题/备选标题/正文/标签/置顶评论/发布链接/发布状态，自动留备份并同步重写 dispatch_manifest.json 与 platforms/0X_平台.md。',
    inputSchema: {
      type: 'object',
      properties: {
        production_id: { type: 'number' },
        platform: { type: 'string', enum: ['douyin', 'bilibili', 'xiaohongshu', 'weixin_channels', 'kuaishou', 'zhihu', 'xigua'] },
        title: { type: 'string' },
        alt_titles: { type: 'array', items: { type: 'string' } },
        body: { type: 'string' },
        tags: { type: 'array', items: { type: 'string' } },
        category: { type: 'string' },
        pinned_comment: { type: 'string' },
        post_url: { type: 'string' },
        published: { type: 'boolean' },
        published_at: { type: 'string' },
      },
      required: ['production_id', 'platform'],
    },
  },
  {
    name: 'clippro_list_pending_metrics_tasks',
    description: '【1天/7天数据自动回采闹钟】列出所有已满 24 小时（1d 爆发期）或满 7 天（7d 长尾期）待回采真实数据的已发作品与各平台发布链接，供接入的 Agent 自动回采分析。',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'clippro_commit_publish_metrics',
    description: '【批量回写分平台 1d/7d 视频数据与复盘诊断】由接入的 Agent 将回采到的抖音/B站/小红书/视频号/快手/知乎/西瓜真实数据（播放/点赞/收藏/评论/转发/完播率/涨粉）及归因诊断写回 ClipPro 04 数据复盘中心（同作品同平台同期次自动去重更新）。',
    inputSchema: {
      type: 'object',
      properties: {
        source_agent: { type: 'string', description: '回采 Agent 名称（如 codex / doubao / antigravity）' },
        entries: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              production_id: { type: 'number' },
              platform: { type: 'string' },
              snapshot_stage: { type: 'string', enum: ['1d', '7d', 'latest'] },
              post_url: { type: 'string' },
              views: { type: 'number' },
              likes: { type: 'number' },
              saves: { type: 'number' },
              comments: { type: 'number' },
              shares: { type: 'number' },
              watch_rate: { type: 'number', description: '完播率百分比 0-100' },
              followers_gained: { type: 'number' },
              avg_watch_sec: { type: 'number' },
              diagnosis: { type: 'string', description: 'Agent 对该条视频在该平台表现的归因诊断与改法建议' },
            },
            required: ['production_id', 'platform'],
          },
        },
      },
      required: ['entries'],
    },
  },
  {
    name: 'clippro_list_ideas_and_voice',
    description: '【读取主人的碎片灵感池与原声语言库】获取主人随手记的视频灵感点子（kind="idea"）以及招牌狠话/高频比喻/真实口癖（kind="voice"），便于写稿时贴近主人真实语感。',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['all', 'idea', 'voice'] },
        q: { type: 'string' },
      },
    },
  },
  {
    name: 'clippro_capture_idea_or_voice',
    description: '【捕获主人的灵感或原声语言金句】在日常对话或复盘中发现主人脱口而出的神转折、爆款灵感（kind="idea"）或极具个人特色的原声狠话/口癖（kind="voice"）时，直接沉淀入库；当 auto_sync_dna=true 时自动编译进全局 expression_dna.md。',
    inputSchema: {
      type: 'object',
      properties: {
        kind: { type: 'string', enum: ['idea', 'voice'], description: 'idea=视频灵感/钩子/反转；voice=我的原声语言/狠话/比喻' },
        title: { type: 'string', description: '一句话灵感标题或原声金句主体' },
        content: { type: 'string', description: '展开说明、使用场景或原话上下文' },
        tags: { type: 'array', items: { type: 'string' } },
        pinned: { type: 'boolean' },
        auto_sync_dna: { type: 'boolean', description: 'kind=voice 时是否同步编译进全局 expression_dna.md（默认 true）' },
      },
      required: ['kind', 'title'],
    },
  },
  {
    name: 'clippro_save_skill',
    description: '【保存/智能融合本地 Markdown Skill】将 Agent 根据真实数据复盘优化后的 Skill 规则，或将「主人本地魔改版 + 上游高星新版」智能融合后的最终版本安全写回本地 skills/*.md。',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        kind: { type: 'string', enum: ['dna', 'deconstruct', 'rewrite'] },
        category: { type: 'string', enum: ['dna', 'deconstruct', 'script', 'tech_review', 'motion_storyboard', 'de_ai', 'analytics', 'prompt_eng'] },
        target_scene: { type: 'string' },
        description: { type: 'string' },
        body: { type: 'string' },
        banned_phrases: { type: 'array', items: { type: 'string' } },
      },
      required: ['name', 'body'],
    },
  },
  {
    name: 'clippro_list_agent_jobs',
    description: '【一键任务接单口】列出主人在 ClipPro 界面上点下的一键 Agent 任务队列（五维拆解、写稿精修、前3秒钩子爆改、单视频数据深度解读、1d/7d数据回采、按PPT模板站制作、定制中文Skill），支持直接领取并执行。',
    inputSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: ['queued', 'running', 'completed', 'all'], description: '默认 queued（优先领取待办任务）' },
        limit: { type: 'number', description: '最多返回条数，默认 20' },
      },
    },
  },
  {
    name: 'clippro_complete_agent_job',
    description: '【一键任务自动写回】提交已完成任务的结果，系统将按 job_type 自动写回对应作品的五维拆解(deconstruct_5d)、定稿区(draft_script)、视频深度复盘(review_notes)、分平台数据快照或本地中文 Skill，并实时刷新 ClipPro 界面！',
    inputSchema: {
      type: 'object',
      properties: {
        job_id: { type: 'number', description: '任务 ID（来自 clippro_list_agent_jobs）' },
        executor: { type: 'string', description: '执行该任务的 Agent 名称（如 doubao / antigravity / codex / claude）' },
        result_text: { type: 'string', description: '生成的文本结果（如终稿、钩子方案、视频深度解读或 JSON 字符串）' },
        result_json: { type: 'object', description: '可选：结构化 JSON 结果（如五维拆解对象、entries 指标数组或新 Skill 对象）' },
        result_summary: { type: 'string', description: '一句话结果摘要（给主人看）' },
      },
      required: ['job_id'],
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

    if (name === 'clippro_list_fx') {
      const popostSkillDir = path.join(RUNTIME.clipproDir, 'plugins', 'popost', 'skills', 'popost');
      const curated = loadCuratedMotionCatalog(popostSkillDir, { includeBasic: false });
      const catFilter = String(args.category || '').trim();
      const q = String(args.query || '').trim().toLowerCase();
      const lim = Math.max(1, Math.min(100, Number(args.limit) || 30));
      const items = curated.items
        .filter((m) => {
          if (catFilter && m.category !== catFilter) return false;
          if (q && !`${m.code} ${m.name} ${m.title_zh} ${m.category} ${m.about}`.toLowerCase().includes(q)) return false;
          return true;
        })
        .slice(0, lim)
        .map((m) => ({
          code: m.code,
          name: m.name,
          title_zh: m.title_zh,
          category: m.category,
          engine: m.engine,
          seconds: m.seconds,
          params: m.params,
          about: m.about,
          is_signature: Boolean(m.is_signature),
        }));
      return { ok: true, total_curated: curated.items.length, returned: items.length, items };
    }

    if (name === 'clippro_get_fx_spec') {
      const popostSkillDir = path.join(RUNTIME.clipproDir, 'plugins', 'popost', 'skills', 'popost');
      const spec = getMotionSpecByCode(args.code || '', popostSkillDir, RUNTIME.clipproDir, APP_ROOT);
      if (!spec) return { error: `未找到编号为 ${args.code || ''} 的动效，请先调用 clippro_list_fx 查看全部编号` };
      return spec;
    }

    if (name === 'clippro_list_video_templates') {
      const blueprints = store.listClipProTemplates({ asset_type: 'video_blueprint' }).map((t) => ({
        id: t.id,
        name: t.name,
        aspect_ratio: t.aspect_ratio,
        duration_sec: t.duration_sec,
        source_video_id: t.source_video_id,
        manifest_path: t.manifest_path,
        slots: t.slots,
        blueprint: t.spec?.blueprint || null,
      }));
      const includeAdu = args.include_adu_packs !== false;
      const aduPacks = includeAdu ? loadAduDynamicPacks(path.join(RUNTIME.clipproDir, 'plugins')) : [];
      return {
        ok: true,
        video_blueprints_count: blueprints.length,
        video_blueprints: blueprints,
        adu_dynamic_packs_count: aduPacks.length,
        adu_dynamic_packs: aduPacks.map((p) => ({
          code: p.code,
          slug: p.slug,
          name: p.name,
          style: p.style_label,
          version: p.version,
          fps: p.fps,
          scene_count: p.scene_count,
          manifest_path: p.manifest_path,
        })),
      };
    }

    if (name === 'clippro_commit_music') {
      const saved = args.id
        ? store.updateClipProMusicAsset(Number(args.id), args)
        : store.upsertClipProMusicAsset(args);
      if (!saved) return { error: '未找到指定音乐记录或写入失败' };
      return { ok: true, music_asset: saved };
    }

    if (name === 'clippro_commit_blueprint') {
      const bp = args.blueprint && typeof args.blueprint === 'object' ? args.blueprint : {};
      const slots = Array.isArray(bp.slots) ? bp.slots : [];
      const packDir = path.join(RUNTIME.clipproDir, 'templates');
      fs.mkdirSync(packDir, { recursive: true });
      const cleanName = String(args.name || 'AI穿透视频模板').replace(/[\\/:*?"<>|\r\n\t]+/g, '_').slice(0, 36);
      const manifestPath = path.join(packDir, `${cleanName}_blueprint.json`);
      fs.writeFileSync(manifestPath, JSON.stringify(bp, null, 2), 'utf8');
      const saved = store.upsertClipProTemplate({
        slug: args.source_video_id ? `vbp_v${Number(args.source_video_id)}` : undefined,
        name: String(args.name || 'AI穿透视频模板'),
        asset_type: 'video_blueprint',
        source_plugin: 'agent-penetrated-blueprint',
        source_video_id: Number(args.source_video_id || 0),
        aspect_ratio: String(args.aspect_ratio || bp.canvas?.aspect_ratio || '9:16'),
        duration_sec: Number(args.duration_sec || bp.canvas?.duration_sec || 0),
        manifest_path: manifestPath,
        spec: { blueprint: bp },
        slots,
        tags: Array.isArray(args.tags) ? args.tags : ['AI穿透蓝图'],
        notes: String(args.notes || '由共享 Agent 自动穿透沉淀的视频节奏蓝图'),
        starred: true,
      });
      return { ok: true, template: saved, manifest_path: manifestPath };
    }

    if (name === 'clippro_export_remake_pack') {
      try {
        const resp = await fetch('http://127.0.0.1:4688/api/clippro/remake-pack/export', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(args || {}),
        });
        return await resp.json();
      } catch (err) {
        return { error: `导出复刻包失败（请确认 ClipVault 本机引擎在线）：${String(err?.message || err)}` };
      }
    }

    if (name === 'clippro_unpack_fragment') {
      try {
        const resp = await fetch('http://127.0.0.1:4688/api/clippro/fragments/unpack', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(args || {}),
        });
        return await resp.json();
      } catch (err) {
        return { error: `拆封视频片段失败（请确认本机引擎 127.0.0.1:4688 在线）：${String(err?.message || err)}` };
      }
    }

    if (name === 'clippro_list_fragments') {
      const list = store.listClipProFragments({
        role_tag: args.role_tag || 'all',
        q: args.q || '',
      });
      return {
        total: list.length,
        fragments: list.map((f) => ({
          code: f.code,
          id: f.id,
          title: f.title,
          role_tag: f.role_tag,
          source_video_id: f.source_video_id,
          source_author: f.source_author,
          start_sec: f.start_sec,
          end_sec: f.end_sec,
          duration_sec: f.duration_sec,
          clip_mp4_path: f.clip_mp4_path,
          clip_audio_path: f.clip_audio_path,
          pack_md_path: f.pack_md_path,
          fx_codes: f.fx_codes,
          transcript_excerpt: (f.transcript_excerpt || '').slice(0, 260),
        })),
      };
    }

    if (name === 'clippro_sync_hot_music') {
      try {
        const resp = await fetch('http://127.0.0.1:4688/api/clippro/music/sync-charts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(args || {}),
        });
        return await resp.json();
      } catch (err) {
        return { error: `做视频 BGM 场景分榜同步失败（请确认本机引擎 127.0.0.1:4688 在线）：${String(err?.message || err)}` };
      }
    }

    if (name === 'clippro_list_video_trends') {
      const lim = Math.max(1, Math.min(60, Number(args.limit) || 20));
      const items = store.listClipProTrendItems({ board: args.board || 'all', q: args.q || '' }).slice(0, lim);
      const tMeta = store.getClipProPrefs()?.trends_radar || {};
      return {
        ok: true,
        total: items.length,
        schedule: {
          auto_sync_enabled: tMeta.auto_sync_enabled !== undefined ? Boolean(tMeta.auto_sync_enabled) : true,
          interval_days: Number(tMeta.interval_days || 7),
          last_sync_at: tMeta.last_sync_at || '',
        },
        items: items.map((x) => ({
          uid: x.uid,
          board: x.board,
          board_label: x.board_label,
          rank: x.rank,
          title: x.title,
          author: x.author,
          platform: x.platform,
          url: x.url,
          hot_value: x.hot_value,
          fav_rate: x.fav_rate,
          viral_score: x.viral_score,
          duration_text: x.duration_text,
          badge_text: x.badge_text,
          summary: x.summary,
          detail: x.detail || {},
        })),
      };
    }

    if (name === 'clippro_sync_video_trends') {
      try {
        if (args?.auto_sync_enabled !== undefined || args?.interval_days !== undefined) {
          await fetch('http://127.0.0.1:4688/api/clippro/trends/schedule', {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              auto_sync_enabled: args.auto_sync_enabled,
              interval_days: args.interval_days,
            }),
          });
        }
        if (Array.isArray(args?.enrich_items) && args.enrich_items.length > 0) {
          const er = await fetch('http://127.0.0.1:4688/api/clippro/trends/enrich', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ items: args.enrich_items }),
          });
          return await er.json();
        }
        const resp = await fetch('http://127.0.0.1:4688/api/clippro/trends/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(args || {}),
        });
        return await resp.json();
      } catch (err) {
        return { error: `刷新做视频爆款风向榜失败（请确认本机引擎 127.0.0.1:4688 在线）：${String(err?.message || err)}` };
      }
    }

    if (name === 'clippro_separate_audio') {
      try {
        const resp = await fetch('http://127.0.0.1:4688/api/clippro/tools/audio-separate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(args || {}),
        });
        return await resp.json();
      } catch (err) {
        return { error: `纯音乐/人声双轨分离失败（请确认本机引擎 127.0.0.1:4688 在线）：${String(err?.message || err)}` };
      }
    }

    if (name === 'clippro_auto_unpack_fragments') {
      try {
        const resp = await fetch('http://127.0.0.1:4688/api/clippro/fragments/auto-unpack', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(args || {}),
        });
        return await resp.json();
      } catch (err) {
        return { error: `自动拆封视频精华片段失败（请确认本机引擎 127.0.0.1:4688 在线）：${String(err?.message || err)}` };
      }
    }

    if (name === 'clippro_update_benchmark_creator') {
      const cid = Number(args.creator_id || 0);
      if (!cid) return { error: '缺少 creator_id' };
      try {
        const { creator_id: _cid, ...patch } = args || {};
        const resp = await fetch(`http://127.0.0.1:4688/api/clippro/benchmark/creators/${cid}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(patch),
        });
        return await resp.json();
      } catch (err) {
        return { error: `更新对标博主深度剖析档案失败：${String(err?.message || err)}` };
      }
    }

    if (name === 'clippro_creator_persona') {
      const act = String(args.action || 'get').toLowerCase();
      if (act === 'save') {
        const saved = store.saveCreatorPersona(args.persona || {});
        return { ok: true, persona: saved };
      }
      return { ok: true, persona: store.getCreatorPersona() };
    }

    if (name === 'clippro_get_studio_recipe') {
      const recipesRoot = path.join(RUNTIME.clipproDir, 'personal_assets', 'studio_recipes');
      const targetId = String(args.recipe_id || '').trim();
      let recipe = null;
      if (targetId && fs.existsSync(recipesRoot)) {
        const dirs = fs.readdirSync(recipesRoot, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name.startsWith(targetId));
        if (dirs[0]) {
          const rp = path.join(recipesRoot, dirs[0].name, 'recipe.json');
          if (fs.existsSync(rp)) recipe = JSON.parse(fs.readFileSync(rp, 'utf8'));
        }
      } else {
        const latestPath = path.join(recipesRoot, '_latest_recipe.json');
        if (fs.existsSync(latestPath)) {
          recipe = JSON.parse(fs.readFileSync(latestPath, 'utf8'));
        }
      }
      const recent = [];
      if (args.list_recent && fs.existsSync(recipesRoot)) {
        for (const d of fs.readdirSync(recipesRoot, { withFileTypes: true }).filter((x) => x.isDirectory())) {
          const rp = path.join(recipesRoot, d.name, 'recipe.json');
          if (!fs.existsSync(rp)) continue;
          try {
            const p = JSON.parse(fs.readFileSync(rp, 'utf8'));
            recent.push({ recipe_id: p.recipe_id, title: p.title, formula: p.formula, created_at: p.created_at, pack_dir: p.pack_dir });
          } catch {}
        }
        recent.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
      }
      if (!recipe) {
        return { ok: true, recipe: null, message: '目前还没有在 AI 拼装剪辑台打包过配方，等主人在剪辑台点「一键打包给 AI」后再读取。', recent: recent.slice(0, 10) };
      }
      let markdown = '';
      if (recipe.recipe_md_path && fs.existsSync(recipe.recipe_md_path)) {
        markdown = fs.readFileSync(recipe.recipe_md_path, 'utf8');
      }
      return {
        ok: true,
        recipe,
        markdown,
        ...(args.list_recent ? { recent: recent.slice(0, 10) } : {}),
      };
    }

    if (name === 'clippro_lyria_status') {
      const cfg = store.getClipProPrefs()?.lyria_original || {};
      const ledger = store.getLyriaLedgerSummary({
        dailyCapUsd: cfg.daily_cap_usd ?? 0.4,
        monthlyCapUsd: cfg.monthly_cap_usd ?? 5.0,
        limit: 15,
      });
      const all = store.listClipProMusicAssets();
      const scope = cfg.target_scope || 'favorites';
      const inScope = all.filter((x) => {
        if (x.curation_status === 'discard') return false;
        if (scope === 'starred') return Boolean(x.starred);
        if (scope === 'keep') return x.curation_status === 'keep';
        return Boolean(x.starred) || x.curation_status === 'keep';
      });
      const pending = inScope.filter((x) => !(x.ai_original_path && fs.existsSync(x.ai_original_path)));
      const ready = all.filter((x) => Boolean(x.ai_original_path && fs.existsSync(x.ai_original_path)));
      return {
        ok: true,
        config: cfg,
        ledger,
        green_ready_count: ready.length,
        in_scope_total: inScope.length,
        pending_count: pending.length,
        pending_items: pending.slice(0, 12).map((x) => ({
          id: x.id,
          title: x.title,
          author: x.author,
          bpm: x.bpm,
          starred: Boolean(x.starred),
          curation_status: x.curation_status,
        })),
      };
    }

    if (name === 'clippro_list_skills') {
      const { skills_dir, skills } = listClipProSkills(RUNTIME.clipproDir);
      const kind = String(args.kind || 'all').toLowerCase();
      const filtered = kind === 'all' ? skills : skills.filter((s) => s.kind === kind);
      return {
        ok: true,
        skills_dir,
        count: filtered.length,
        expression_dna: getExpressionDnaSkill(RUNTIME.clipproDir),
        skills: filtered,
      };
    }

    if (name === 'clippro_list_productions') {
      const dna = getExpressionDnaSkill(RUNTIME.clipproDir);
      const items = store.listClipProProductions({ stage: args.stage || 'all', q: args.q || '' }).map((p) => ({
        ...p,
        metrics: analyzeScriptMetrics(p.source_transcript || '', p.draft_script || '', dna.banned_phrases),
      }));
      return {
        ok: true,
        count: items.length,
        stats: store.getProductionPipelineStats(),
        items,
      };
    }

    if (name === 'clippro_commit_production') {
      const dna = getExpressionDnaSkill(RUNTIME.clipproDir);
      const saved = Number(args.id || 0) > 0
        ? store.updateClipProProduction(Number(args.id), args)
        : store.upsertClipProProduction(args);
      if (!saved) return { ok: false, error: '未找到目标作品记录' };
      return {
        ok: true,
        production: {
          ...saved,
          metrics: analyzeScriptMetrics(saved.source_transcript || '', saved.draft_script || '', dna.banned_phrases),
        },
      };
    }

    if (name === 'clippro_get_dispatch_pack') {
      const prod = store.getClipProProductionById(Number(args.production_id || 0));
      if (!prod) return { ok: false, error: '未找到目标作品记录' };
      if (!prod.dispatch_pack_dir) return { ok: false, error: '该作品尚未绑定本地分发包目录' };
      try {
        return { ok: true, production_id: prod.id, code: prod.code, pack: readProductionDispatchPack(prod.dispatch_pack_dir, prod.id) };
      } catch (err) {
        return { ok: false, error: String(err.message || err) };
      }
    }

    if (name === 'clippro_update_dispatch_platform') {
      const prod = store.getClipProProductionById(Number(args.production_id || 0));
      if (!prod || !prod.dispatch_pack_dir) return { ok: false, error: '目标作品或其本地分发包目录不存在' };
      try {
        const saved = saveDispatchPlatformEdit({
          packDir: prod.dispatch_pack_dir,
          platformId: String(args.platform || ''),
          patch: args,
          backupDir: path.join(RUNTIME.clipproDir, 'dispatch_backups'),
          productionId: prod.id,
        });
        const anyPub = Object.values(saved.platforms_map || {}).some((p) => Boolean(p?.published));
        const prodPatch = { dispatch_platforms: saved.platforms_map, record_history: false };
        if (anyPub && prod.stage === 'packaged') {
          prodPatch.stage = 'published';
          if (!prod.published_at) prodPatch.published_at = new Date().toISOString();
        }
        store.updateClipProProduction(prod.id, prodPatch);
        return {
          ok: true,
          production_id: prod.id,
          platform: args.platform,
          md_written: saved.md_written,
          updated_platform: saved.updated_platform,
        };
      } catch (err) {
        return { ok: false, error: String(err.message || err) };
      }
    }

    if (name === 'clippro_list_pending_metrics_tasks') {
      return {
        ok: true,
        ...store.getPendingMetricsTasks(),
        analytics_summary: store.getPublishAnalyticsDashboard().summary,
      };
    }

    if (name === 'clippro_commit_publish_metrics') {
      try {
        const entries = Array.isArray(args.entries) ? args.entries : [];
        const saved = store.commitPublishMetricsBatch(entries, { source_agent: args.source_agent || 'mcp_agent' });
        return {
          ok: true,
          committed_count: saved.length,
          items: saved,
          summary: store.getPublishAnalyticsDashboard().summary,
        };
      } catch (err) {
        return { ok: false, error: String(err.message || err) };
      }
    }

    if (name === 'clippro_list_ideas_and_voice') {
      const k = String(args.kind || 'all').trim().toLowerCase();
      const q = String(args.q || '').trim().toLowerCase();
      const all = store.listClipProIdeas().filter((it) => {
        if (k !== 'all' && String(it.kind || 'idea') !== k) return false;
        if (q && !`${it.title} ${it.content} ${(it.tags || []).join(' ')}`.toLowerCase().includes(q)) return false;
        return true;
      });
      return {
        ok: true,
        total: all.length,
        ideas: all.filter((x) => x.kind !== 'voice'),
        voices: all.filter((x) => x.kind === 'voice'),
      };
    }

    if (name === 'clippro_capture_idea_or_voice') {
      const kind = args.kind === 'voice' ? 'voice' : 'idea';
      const created = store.upsertClipProIdea({
        kind,
        title: String(args.title || '').trim(),
        content: String(args.content || '').trim(),
        tags: Array.isArray(args.tags) ? args.tags : [],
        pinned: Boolean(args.pinned),
        status: 'inbox',
      });
      let dnaSynced = null;
      if (kind === 'voice' && args.auto_sync_dna !== false) {
        const voiceItems = store.listClipProIdeas().filter((x) => x.kind === 'voice');
        dnaSynced = syncVoiceBankIntoExpressionDna(RUNTIME.clipproDir, voiceItems);
      }
      return { ok: true, item: created, dna_synced_count: dnaSynced?.synced_count ?? null };
    }

    if (name === 'clippro_save_skill') {
      const saved = saveClipProSkill(RUNTIME.clipproDir, args);
      return { ok: true, skill: saved };
    }

    if (name === 'clippro_list_agent_jobs') {
      const st = String(args.status || 'queued');
      const jobs = store.listAgentJobs({ status: st, limit: Number(args.limit || 20) });
      return {
        ok: true,
        status: st,
        count: jobs.length,
        jobs,
      };
    }

    if (name === 'clippro_complete_agent_job') {
      const jobId = Number(args.job_id || 0);
      const job = store.getAgentJobById(jobId);
      if (!job) return { ok: false, error: `未找到任务 #${jobId}` };
      const executor = String(args.executor || 'mcp_agent');
      const applied = applyAgentJobResult({
        store,
        clipproDir: RUNTIME.clipproDir,
        job,
        resultText: String(args.result_text || ''),
        resultJson: args.result_json && typeof args.result_json === 'object' ? args.result_json : null,
        executor,
      });
      const updated = store.updateAgentJob(jobId, {
        status: 'completed',
        executor,
        result_text: String(args.result_text || ''),
        result_json: args.result_json && typeof args.result_json === 'object' ? args.result_json : {},
        result_summary: String(args.result_summary || applied.summary),
        error_message: '',
        completed_at: new Date().toISOString(),
      });
      return { ok: true, job: updated, applied };
    }

    if (name === 'clip_ecosystem_manifest') {
      const stats = store.getStats();
      const personalDir = path.join(RUNTIME.clipproDir, 'personal_assets');
      const fxDir = path.join(personalDir, 'fx');
      const musicDir = path.join(personalDir, 'music');
      const packsDir = path.join(personalDir, 'remake_packs');
      const clipproRepoDir = path.resolve(APP_ROOT, '..', '..', 'ClipPro');
      const clipproInstalled = fs.existsSync(clipproRepoDir);
      const fxFiles = fs.existsSync(fxDir) ? fs.readdirSync(fxDir) : [];
      const packFolders = fs.existsSync(packsDir) ? fs.readdirSync(packsDir) : [];
      const cfg = store.getConfig();
      const styleMem = store.getStyleMemory();
      return {
        ecosystem: 'ClipVault + ClipPro Dual-Warehouse (Zero-Copy Shared SQLite WAL · 52 MCP Tools)',
        version: APP_VERSION,
        permanent_clippro_structure: {
          flow: ['选题与灵感 (ideas/benchmark/trends)', '我的作品 (单作品工作区+7平台分发包直编)', 'AI 拼装剪辑台 (S1/M1/D1)', '数据复盘 (视频详细解读+7平台1d/7d宽表)'],
          assets: ['实时动效 (40套60fps源码)', '原版音乐 (纯净原版+CC0+原创)', '片段与模板 (#S/蓝图/阿杜包 + PPT模板网站/母版/图文)'],
          brain: ['AI 技能与人设 (我的表达DNA + 13套中文视频实战Skill + 中文精选技能市场)'],
        },
        agent_job_queue: {
          queued_count: store.listAgentJobs({ status: 'queued', limit: 20 }).length,
          how_to_handle: '当主人说「把 ClipPro 里的待办任务做了」或日常巡检时，先调 clippro_list_agent_jobs 领取 queued 任务，完成后调 clippro_complete_agent_job 自动写回对应作品/复盘/Skill 面板！',
        },
        silent_standby_rule:
          '连上 ClipVault 即已同步联通 ClipPro 全部能力。如果主人当前没有使用 ClipPro 或只是日常看片整理，请把 ClipPro 相关工具和提示静默放着、绝不主动推销或打扰；一旦主人要求拆解对标博主、复刻视频、穿透音乐/纯音乐分离、调取高阶动效源码或打开 ClipPro，你已掌握一切，直接无缝上手。',
        background_agent_division:
          '【人机后台分工铁律】音乐穿透与纯音乐/人声双轨分离（clippro_separate_audio）、做视频BGM与风向榜同步（clippro_sync_hot_music / clippro_sync_video_trends）、对标博主深度剖析归纳（clippro_update_benchmark_creator）、爆款自动拆封精华片段入选择仓（clippro_auto_unpack_fragments）、AI采访建档完整4维人设（clippro_creator_persona）全部由接入的 Agent 在后台自动完成；主人前端只负责看片感受、置顶收藏、挑选素材与手动精裁心仪片段。',
        clippro_status: {
          installed_locally: clipproInstalled,
          workspace_dir: clipproInstalled ? clipproRepoDir : '',
          has_pro_data: Boolean(
            (stats.compound_stats?.creators_count || 0) > 0 ||
            (stats.clippro_assets_stats?.templates || 0) > 0 ||
            (stats.clippro_assets_stats?.music || 0) > 0
          ),
        },
        paths: {
          app_root: APP_ROOT,
          db_path: DB_PATH,
          media_dir: RUNTIME.mediaDir,
          distillery_dir_readonly: store.distilleryDir,
          catalog_index_md: store.catalogIndexPath,
          style_memory_md: store.styleMemoryMirrorPath,
          agent_bootstrap_md: path.resolve(APP_ROOT, '..', 'AGENT_BOOTSTRAP.md'),
          pipeline_cli: path.resolve(APP_ROOT, 'src', 'server', 'pipeline.mjs'),
          personal_assets_private_not_opensource: {
            root: personalDir,
            fx_sources_dir: fxDir,
            fx_files_count: fxFiles.length,
            fx_files: fxFiles,
            music_audio_dir: musicDir,
            remake_packs_dir: packsDir,
            remake_packs_count: packFolders.length,
          },
        },
        code_conventions: {
          '#V<id>': '视频条目 ID（调 clipvault_get_video 读取逐字稿/关键帧/原片/热评/音乐）',
          '#S<id> / S1, S2': '原子拆封视频片段（精准切出的短片 MP4 + 音频 + 密集分镜帧 + 片段复刻包；剪辑台内编号为 S1, S2…）',
          '#B<id>': '视频节奏蓝图模板（支持一键按幕真拆出 S1~Sn 独立 MP4；调 clippro_list_video_templates / clippro_commit_blueprint）',
          '#FX01-#FX11 / D1, D2': '主人私有高阶实时动效/转场源码（剪辑台内编号为 D1, D2…；调 clippro_get_fx_spec 读取真实 .tsx/.html 源码）',
          '#M<id> / M1, M2': '做视频 BGM 与音乐裁切段（整首入剪辑台后可精准裁切区间与切换纯音乐/原曲/人声；打包时物理生成精准 MP3）',
          'R_<timestamp>': 'AI 拼装剪辑台一键打包的完整出片配方（含全部已裁切好的物理文件与一句话要求；调 clippro_get_studio_recipe 读取）',
        },
        live_inventory: {
          vault_videos: stats.counts,
          followed_creators: stats.followed_creators,
          benchmark_compound: stats.compound_stats,
          distillery_notes_readonly: stats.distillery_stats,
          clippro_assets: stats.clippro_assets_stats,
        },
        owner_profile: styleMem.reader_profile || {},
        platforms_config: {
          enabled: cfg.platforms,
          platform_scopes: cfg.platform_scopes,
        },
        workflow_playbooks: {
          clipvault_daily: 'clipvault_stats -> pipeline plan/prepare -> clipvault_next_batch -> clipvault_commit_batch（含深度精读 + 自动穿透音乐与高潮秒段）',
          clippro_dissect_and_remake: 'clipvault_get_video(#V) -> 六维爆款深度拆解(clipvault_compound_commit) + 归档博主深度档案(clippro_update_benchmark_creator) -> 后台自动拆 2-3 段精华入选择仓(clippro_auto_unpack_fragments)或整片蓝图(clippro_commit_blueprint) -> 查私有动效源码(clippro_get_fx_spec) -> 打包复刻包(clippro_export_remake_pack)',
          clippro_music_curation: 'clippro_sync_hot_music（后台自动拉4大做视频BGM榜 + 下载高分完整原音频与高潮秒段） -> 对精选/高分带人声曲目自动后台分离纯音乐版+人声版(clippro_separate_audio) -> 核验真实曲名、发布时间、火爆期、高潮秒段、推荐指数与留弃筛选 -> clippro_commit_music',
          clippro_persona_interview: 'clippro_creator_persona(action="get") -> 5题轻松采访主人 -> clippro_creator_persona(action="save", persona={...}) 落盘完整4维人设',
        },
        red_lines: [
          '对标拆解数据严格隔离在 workspace_scope="benchmark"，绝不混入主知识库或重点关注博主区。',
          '个人知识沉淀池（distillery）严格只读，严禁改写或删除。',
          'personal_assets/ 属于主人私有个人资产（不随开源发布），可直接使用与引用，严禁推送到公开仓库。',
          '对主人始终用自然大白话汇报，绝不抛 JSON/SQLite/CLI/sec_uid 等底层黑话。',
        ],
      };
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
        instructions:
          '你已同时接入主人的 ClipVault（短视频知识库）与 ClipPro（创作弹药库与 AI 拼装剪辑台）统一本地生态（52 个全生态工具）。首次交互请调用 clip_ecosystem_manifest 掌握全部路径、编号规则（S1/M1/D1 与 #V/#S/#B/#FX/#M/#J）与人机后台分工铁律：当主人在 ClipPro 界面点下任意「一键拆解 / 一键写稿 / 爆改钩子 / 视频深度解读 / 1天7天数据回采 / PPT制作 / 定制Skill」时，会实时进入任务队列，请调用 clippro_list_agent_jobs 领取并用 clippro_complete_agent_job 自动写回界面！其余后台重活（音乐穿透与双轨分离、对标拆解、精华拆封、7平台分发包直编、人设建档）也全部由你直接操作完成。静默守则：若主人当前未用 ClipPro，Pro 能力先静默放着不打扰；一旦用到立即无缝调用。',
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

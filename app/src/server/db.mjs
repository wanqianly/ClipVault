import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getBeijingDateString, computeVideoKey, mergeSourceList, LEGACY_TYPE_MAP, normalizeDeconstruct } from './parser.mjs';
import { buildShowcaseDemoItems, DEMO_VIDEO_KEY } from './demo-showcase.mjs';
import { initFtsEngine, scoreSearchMatch } from './fts-search.mjs';

export const DEFAULT_CONFIG = {
  platforms: ['douyin'],
  scopes: ['favorite'], // favorite | like (默认仅收藏，避免随手赞广告污染，可在穿透策略或首次对话一键改为喜爱/都要)
  scope_confirmed: false, // 首次接入前由 Agent 与主人确认平台与收藏/喜爱范围后置为 true
  initial_top_n: 15,
  incremental_only_after_init: true,
  initial_completed: false,
  schedule: {
    enabled: true,
    time: '23:00',
    catch_up_on_boot: true,
  },
  penetration: {
    max_keyframes: 0, // 0 = 按视频时长自动自适应（3~15帧）；也可设固定值 4/6/8/12/16
    contact_sheet: true,
    keep_raw_video: false,
    prefer_keyframe_cover: true,
    whisper_model: 'small',
  },
  storage: {
    video_cache_enabled: true, // 默认开启：新穿透视频自动视觉无损精压缓存本地
    video_codec_preset: 'h264_balanced', // h264_balanced (方案A默认) | hevc_compact | off
    max_limit_gb: 10, // 总空间上限（软件+视频+知识库），默认 10G，可在设置中调整
    warn_thresholds_gb: [1, 3, 5, 8], // 分级提醒阈值（GB）
    auto_prune: true, // 达到上限时自动清理最久未看且非标星/非重点博主的旧视频缓存
  },
};

export function createDatabase(dbPath, configMirrorPath = '') {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS videos (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      video_key TEXT UNIQUE NOT NULL,
      platform TEXT DEFAULT 'douyin',
      title TEXT NOT NULL,
      url TEXT DEFAULT '',
      author TEXT DEFAULT '',
      published_at TEXT DEFAULT '',
      collected_at TEXT NOT NULL,
      duration TEXT DEFAULT '',
      cover_url TEXT DEFAULT '',
      local_video_path TEXT DEFAULT '',
      source_list TEXT DEFAULT '收藏',
      digg_count INTEGER DEFAULT 0,
      comment_count INTEGER DEFAULT 0,
      category TEXT DEFAULT '未分类',
      content_type TEXT DEFAULT '观点金句',
      tags_json TEXT DEFAULT '[]',
      rating INTEGER DEFAULT 0,
      ad_flag TEXT DEFAULT '无',
      penetration_level TEXT DEFAULT 'L1',
      penetration_note TEXT DEFAULT '',
      value_score INTEGER DEFAULT 0,
      keyframes_json TEXT DEFAULT '[]',
      contact_sheet_path TEXT DEFAULT '',
      tldr TEXT DEFAULT '',
      key_points_json TEXT DEFAULT '[]',
      steps_json TEXT DEFAULT '[]',
      resources_json TEXT DEFAULT '[]',
      pitfalls TEXT DEFAULT '',
      plain_explainer TEXT DEFAULT '',
      extra_notes TEXT DEFAULT '',
      transcript TEXT DEFAULT '',
      raw_text TEXT DEFAULT '',
      user_edited INTEGER DEFAULT 0,
      is_demo INTEGER DEFAULT 0,
      source TEXT DEFAULT 'agent',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_state (
      video_key TEXT PRIMARY KEY,
      status TEXT DEFAULT 'inbox',
      starred INTEGER DEFAULT 0,
      checklist_done_json TEXT DEFAULT '[]',
      user_notes TEXT DEFAULT '',
      custom_category TEXT DEFAULT '',
      custom_tags_json TEXT DEFAULT '[]',
      updated_at TEXT NOT NULL,
      FOREIGN KEY (video_key) REFERENCES videos(video_key) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS import_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source TEXT NOT NULL,
      platform TEXT DEFAULT 'douyin',
      total_parsed INTEGER DEFAULT 0,
      inserted_count INTEGER DEFAULT 0,
      updated_count INTEGER DEFAULT 0,
      skipped_count INTEGER DEFAULT 0,
      summary TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS platform_accounts (
      platform TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      connected INTEGER DEFAULT 0,
      account_label TEXT DEFAULT '',
      schedule_cron TEXT DEFAULT '0 23 * * *',
      schedule_enabled INTEGER DEFAULT 0,
      last_sync_at TEXT DEFAULT '',
      last_sync_status TEXT DEFAULT 'idle',
      last_sync_message TEXT DEFAULT '',
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS penetration_runs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mode TEXT NOT NULL,
      platforms_json TEXT DEFAULT '["douyin"]',
      scopes_json TEXT DEFAULT '["favorite","like"]',
      status TEXT DEFAULT 'success',
      scanned_count INTEGER DEFAULT 0,
      target_count INTEGER DEFAULT 0,
      success_count INTEGER DEFAULT 0,
      failed_count INTEGER DEFAULT 0,
      skipped_count INTEGER DEFAULT 0,
      l4_count INTEGER DEFAULT 0,
      l3_count INTEGER DEFAULT 0,
      l2_count INTEGER DEFAULT 0,
      l1_count INTEGER DEFAULT 0,
      duration_sec INTEGER DEFAULT 0,
      summary TEXT DEFAULT '',
      error_detail TEXT DEFAULT '',
      is_demo INTEGER DEFAULT 0,
      started_at TEXT NOT NULL,
      finished_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS cold_archive (
      video_key TEXT PRIMARY KEY,
      platform TEXT NOT NULL,
      video_id TEXT DEFAULT '',
      title TEXT DEFAULT '',
      author TEXT DEFAULT '',
      url TEXT DEFAULT '',
      source_list TEXT DEFAULT '收藏',
      digg_count INTEGER DEFAULT 0,
      comment_count INTEGER DEFAULT 0,
      value_score INTEGER DEFAULT 0,
      published_at TEXT DEFAULT '',
      seen_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS followed_creators (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      platform TEXT NOT NULL DEFAULT 'douyin',
      sec_uid TEXT DEFAULT '',
      nickname TEXT NOT NULL,
      avatar_url TEXT DEFAULT '',
      profile_url TEXT DEFAULT '',
      signature TEXT DEFAULT '',
      follower_count INTEGER DEFAULT 0,
      initial_top_n INTEGER DEFAULT 15,
      history_days INTEGER DEFAULT 365,
      recent_hours INTEGER DEFAULT 48,
      initial_completed INTEGER DEFAULT 0,
      last_sync_at TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS compound_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      target_type TEXT NOT NULL,
      target_id INTEGER DEFAULT 0,
      video_key TEXT DEFAULT '',
      platform TEXT DEFAULT 'douyin',
      title TEXT DEFAULT '',
      url TEXT DEFAULT '',
      author TEXT DEFAULT '',
      mode TEXT NOT NULL DEFAULT 'next',
      status TEXT NOT NULL DEFAULT 'pending',
      progress_text TEXT DEFAULT '',
      result_summary TEXT DEFAULT '',
      error_detail TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS distilled_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      summary TEXT DEFAULT '',
      content_md TEXT DEFAULT '',
      category TEXT DEFAULT '知识沉淀',
      tags_json TEXT DEFAULT '[]',
      maturity TEXT DEFAULT 'distilled',
      pinned INTEGER DEFAULT 0,
      source_videos_json TEXT DEFAULT '[]',
      saved_frames_json TEXT DEFAULT '[]',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_videos_platform ON videos(platform);
    CREATE INDEX IF NOT EXISTS idx_videos_collected ON videos(collected_at DESC);
    CREATE INDEX IF NOT EXISTS idx_videos_category ON videos(category);
    CREATE INDEX IF NOT EXISTS idx_user_state_status ON user_state(status);
    CREATE INDEX IF NOT EXISTS idx_cold_archive_platform ON cold_archive(platform);
    CREATE INDEX IF NOT EXISTS idx_creators_platform_nick ON followed_creators(platform, nickname);
    CREATE INDEX IF NOT EXISTS idx_compound_tasks_status ON compound_tasks(status, mode);
    CREATE INDEX IF NOT EXISTS idx_distilled_notes_updated ON distilled_notes(pinned DESC, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_distilled_notes_category ON distilled_notes(category);
  `);

  // Safe migrations for existing ClipVault DBs
  const cols = new Set(db.prepare('PRAGMA table_info(videos)').all().map((c) => c.name));
  const migrations = [
    ['penetration_level', "TEXT DEFAULT 'L1'"],
    ['penetration_note', "TEXT DEFAULT ''"],
    ['value_score', 'INTEGER DEFAULT 0'],
    ['keyframes_json', "TEXT DEFAULT '[]'"],
    ['contact_sheet_path', "TEXT DEFAULT ''"],
    ['pitfalls', "TEXT DEFAULT ''"],
    ['plain_explainer', "TEXT DEFAULT ''"],
    ['user_edited', 'INTEGER DEFAULT 0'],
    ['local_video_path', "TEXT DEFAULT ''"],
    ['author_sec_uid', "TEXT DEFAULT ''"],
    ['author_avatar', "TEXT DEFAULT ''"],
    ['comments_json', "TEXT DEFAULT '[]'"],
    ['comment_highlights', "TEXT DEFAULT ''"],
    ['creator_zone', 'INTEGER DEFAULT 0'],
    ['workspace_scope', "TEXT DEFAULT 'vault'"],
    ['deconstruct_status', "TEXT DEFAULT 'none'"],
    ['deconstruct_json', "TEXT DEFAULT '{}'"],
    ['benchmark_note', "TEXT DEFAULT ''"],
    ['benchmark_niche', "TEXT DEFAULT ''"],
    ['comments_checked_at', "TEXT DEFAULT ''"],
  ];
  for (const [col, def] of migrations) {
    if (!cols.has(col)) db.exec(`ALTER TABLE videos ADD COLUMN ${col} ${def};`);
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_videos_workspace_scope ON videos(workspace_scope);');

  const creatorCols = new Set(db.prepare('PRAGMA table_info(followed_creators)').all().map((c) => c.name));
  const creatorMigrations = [
    ['history_days', 'INTEGER DEFAULT 365'],
    ['role', "TEXT DEFAULT 'follow'"],
    ['niche', "TEXT DEFAULT ''"],
    ['benchmark_schedule', "TEXT DEFAULT 'next'"],
    ['benchmark_note', "TEXT DEFAULT ''"],
  ];
  for (const [col, def] of creatorMigrations) {
    if (!creatorCols.has(col)) db.exec(`ALTER TABLE followed_creators ADD COLUMN ${col} ${def};`);
  }

  const nowInit = new Date().toISOString();
  const seedPlat = db.prepare(`
    INSERT OR IGNORE INTO platform_accounts (platform, display_name, connected, account_label, schedule_cron, schedule_enabled, updated_at)
    VALUES (?, ?, 0, '', '0 23 * * *', 0, ?)
  `);
  seedPlat.run('douyin', '抖音', nowInit);
  seedPlat.run('channels', '微信视频号', nowInit);
  seedPlat.run('bilibili', '哔哩哔哩 B站', nowInit);
  seedPlat.run('xiaohongshu', '小红书', nowInit);
  seedPlat.run('kuaishou', '快手', nowInit);
  seedPlat.run('youtube', 'YouTube 油管', nowInit);

  function safeJsonParse(str, fallback) {
    try {
      const v = JSON.parse(str || '');
      return v ?? fallback;
    } catch {
      return fallback;
    }
  }

  function writeConfigMirror(cfg) {
    if (!configMirrorPath) return;
    try {
      fs.mkdirSync(path.dirname(configMirrorPath), { recursive: true });
      fs.writeFileSync(configMirrorPath, JSON.stringify(cfg, null, 2), 'utf8');
    } catch {}
  }

  const dataDir = path.dirname(dbPath);
  const styleMemoryMirrorPath = path.join(dataDir, 'style_memory.json');
  const catalogIndexPath = path.join(dataDir, 'catalog_index.md');
  const distilleryDir = path.join(dataDir, 'distillery');
  const distilleryAssetsDir = path.join(distilleryDir, 'assets');
  fs.mkdirSync(distilleryAssetsDir, { recursive: true });

  function writeStyleMemoryMirror(mem) {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(styleMemoryMirrorPath, JSON.stringify(mem, null, 2), 'utf8');
    } catch {}
  }

  function getStyleMemory() {
    const row = db.prepare("SELECT value_json FROM app_settings WHERE key = 'style_memory'").get();
    const saved = row ? safeJsonParse(row.value_json, {}) : {};
    const mem = {
      rules: Array.isArray(saved.rules) ? saved.rules : [],
      examples: Array.isArray(saved.examples) ? saved.examples : [],
    };
    if (!fs.existsSync(styleMemoryMirrorPath)) writeStyleMemoryMirror(mem);
    return mem;
  }

  function saveStyleMemory(mem) {
    const clean = {
      rules: (Array.isArray(mem.rules) ? mem.rules : []).map((r) => String(r || '').trim()).filter(Boolean).slice(0, 20),
      examples: (Array.isArray(mem.examples) ? mem.examples : []).slice(0, 12),
    };
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value_json, updated_at) VALUES ('style_memory', ?, ?)")
      .run(JSON.stringify(clean), new Date().toISOString());
    writeStyleMemoryMirror(clean);
    return clean;
  }

  function addStyleRule(rule) {
    const text = String(rule || '').trim().slice(0, 140);
    if (!text) return getStyleMemory();
    const cur = getStyleMemory();
    if (!cur.rules.includes(text)) cur.rules.unshift(text);
    return saveStyleMemory(cur);
  }

  function deleteStyleRule(idx) {
    const cur = getStyleMemory();
    cur.rules.splice(Number(idx), 1);
    return saveStyleMemory(cur);
  }

  function deleteStyleExample(idx) {
    const cur = getStyleMemory();
    cur.examples.splice(Number(idx), 1);
    return saveStyleMemory(cur);
  }

  function clearStyleMemory() {
    return saveStyleMemory({ rules: [], examples: [] });
  }

  function syncCatalogIndex() {
    try {
      const all = db.prepare(selectJoinedBase).all().map(hydrateRow)
        .filter((it) => !it.is_demo && it.status !== 'trash');
      const vaultItems = all.filter((it) => it.workspace_scope !== 'benchmark');
      const benchItems = all.filter((it) => it.workspace_scope === 'benchmark');
      const byCat = new Map();
      for (const it of vaultItems) {
        if (!byCat.has(it.category)) byCat.set(it.category, []);
        byCat.get(it.category).push(it);
      }
      const lines = [
        '# ClipVault 本地视频知识目录索引（自动维护）',
        '',
        `> 更新时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })} ｜ 普通知识库：${vaultItems.length} 条 ｜ 复利视频工作站（严格隔离）：${benchItems.length} 条`,
        '> **给 AI Agent 的检索说明**：先扫下方目录定位目标视频 `ID`，再通过 `ClipVault MCP` 的 `clipvault_get_video(id)` 或命令行 `node src/server/search-cli.mjs get <ID>` 读取完整步骤、避坑、关键帧与逐字稿。对标视频仅属于「复利视频工作站」，严禁混入普通知识库。',
        '',
      ];
      if (!vaultItems.length) {
        lines.push('_当前普通知识库为空，等待首批视频穿透入库。_', '');
      } else {
        for (const [cat, list] of byCat.entries()) {
          list.sort((a, b) => (b.collected_at || '').localeCompare(a.collected_at || '') || b.id - a.id);
          lines.push(`## ${cat}（${list.length}）`, '');
          for (const it of list) {
            const tools = it.resources.length ? ` ｜ 工具：${it.resources.slice(0, 3).join('、')}` : '';
            const tags = it.tags.length ? ` ｜ #${it.tags.slice(0, 3).join(' #')}` : '';
            lines.push(`- **[ID:${it.id}] ${it.title}**（${it.platform} · ${it.penetration_level} · ${it.content_type} · @${it.author || '未知'} · ${it.collected_at}）`);
            if (it.tldr) lines.push(`  - 钩子：${it.tldr}${tools}${tags}`);
          }
          lines.push('');
        }
      }
      if (benchItems.length > 0) {
        lines.push('---', '', `## 复利视频工作站 · 对标拆解库（${benchItems.length} 条 · 独立隔离）`, '');
        for (const it of benchItems) {
          const hookInfo = it.deconstruct?.hook_type ? ` ｜ 钩子[${it.deconstruct.hook_type}]：${it.deconstruct.hook_line || ''}` : '';
          lines.push(`- **[ID:${it.id}] ${it.title}**（${it.platform} · @${it.author || '未知'} · 状态:${it.deconstruct_status}${hookInfo}）`);
        }
        lines.push('');
      }
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(catalogIndexPath, lines.join('\n'), 'utf8');
    } catch {}
  }

  function getConfig() {
    const row = db.prepare("SELECT value_json FROM app_settings WHERE key = 'main_config'").get();
    const saved = row ? safeJsonParse(row.value_json, {}) : {};
    const merged = {
      ...DEFAULT_CONFIG,
      ...saved,
      schedule: { ...DEFAULT_CONFIG.schedule, ...(saved.schedule || {}) },
      penetration: { ...DEFAULT_CONFIG.penetration, ...(saved.penetration || {}) },
      storage: { ...DEFAULT_CONFIG.storage, ...(saved.storage || {}) },
    };
    if (!row) {
      db.prepare("INSERT OR REPLACE INTO app_settings (key, value_json, updated_at) VALUES ('main_config', ?, ?)")
        .run(JSON.stringify(merged), new Date().toISOString());
      writeConfigMirror(merged);
    } else if (configMirrorPath && !fs.existsSync(configMirrorPath)) {
      writeConfigMirror(merged);
    }
    return merged;
  }

  function saveConfig(patch = {}) {
    const cur = getConfig();
    const validPlatforms = Array.isArray(patch.platforms)
      ? [...new Set(patch.platforms.map((p) => String(p || '').trim().toLowerCase()).filter((p) => /^[a-z0-9_-]{2,24}$/.test(p)))]
      : cur.platforms;
    const validScopes = Array.isArray(patch.scopes)
      ? patch.scopes.filter((s) => ['favorite', 'like'].includes(s))
      : cur.scopes;
    const next = {
      platforms: validPlatforms.length ? validPlatforms : ['douyin'],
      scopes: validScopes.length ? validScopes : ['favorite'],
      scope_confirmed:
        patch.scope_confirmed !== undefined
          ? Boolean(patch.scope_confirmed)
          : (Array.isArray(patch.scopes) || Array.isArray(patch.platforms) ? true : Boolean(cur.scope_confirmed)),
      initial_top_n: Math.max(1, Math.min(100, Number(patch.initial_top_n ?? cur.initial_top_n) || 15)),
      incremental_only_after_init: patch.incremental_only_after_init !== undefined
        ? Boolean(patch.incremental_only_after_init)
        : cur.incremental_only_after_init,
      initial_completed: patch.initial_completed !== undefined
        ? Boolean(patch.initial_completed)
        : cur.initial_completed,
      schedule: {
        enabled: patch.schedule?.enabled !== undefined ? Boolean(patch.schedule.enabled) : cur.schedule.enabled,
        time: /^\d{2}:\d{2}$/.test(patch.schedule?.time || '') ? patch.schedule.time : cur.schedule.time,
        catch_up_on_boot: patch.schedule?.catch_up_on_boot !== undefined
          ? Boolean(patch.schedule.catch_up_on_boot)
          : cur.schedule.catch_up_on_boot,
      },
      penetration: {
        max_keyframes:
          patch.penetration?.max_keyframes !== undefined
            ? (Number(patch.penetration.max_keyframes) === 0 ? 0 : Math.max(2, Math.min(16, Number(patch.penetration.max_keyframes) || 0)))
            : cur.penetration.max_keyframes,
        contact_sheet: patch.penetration?.contact_sheet !== undefined ? Boolean(patch.penetration.contact_sheet) : cur.penetration.contact_sheet,
        keep_raw_video: patch.penetration?.keep_raw_video !== undefined ? Boolean(patch.penetration.keep_raw_video) : cur.penetration.keep_raw_video,
        prefer_keyframe_cover: patch.penetration?.prefer_keyframe_cover !== undefined ? Boolean(patch.penetration.prefer_keyframe_cover) : cur.penetration.prefer_keyframe_cover,
        whisper_model: ['tiny', 'base', 'small', 'medium', 'large-v3-turbo'].includes(patch.penetration?.whisper_model)
          ? patch.penetration.whisper_model
          : cur.penetration.whisper_model,
      },
      storage: {
        video_cache_enabled:
          patch.storage?.video_cache_enabled !== undefined
            ? Boolean(patch.storage.video_cache_enabled)
            : cur.storage.video_cache_enabled,
        video_codec_preset: ['h264_balanced', 'hevc_compact', 'off'].includes(patch.storage?.video_codec_preset)
          ? patch.storage.video_codec_preset
          : cur.storage.video_codec_preset,
        max_limit_gb: Math.max(1, Math.min(100, Number(patch.storage?.max_limit_gb ?? cur.storage.max_limit_gb) || 10)),
        warn_thresholds_gb: Array.isArray(patch.storage?.warn_thresholds_gb)
          ? [...new Set(patch.storage.warn_thresholds_gb.map(Number).filter((n) => Number.isFinite(n) && n > 0 && n <= 100))].sort((a, b) => a - b)
          : cur.storage.warn_thresholds_gb,
        auto_prune:
          patch.storage?.auto_prune !== undefined
            ? Boolean(patch.storage.auto_prune)
            : cur.storage.auto_prune,
      },
    };
    const now = new Date().toISOString();
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value_json, updated_at) VALUES ('main_config', ?, ?)")
      .run(JSON.stringify(next), now);
    writeConfigMirror(next);
    syncPlatformAccountsWithConfig(next);
    return next;
  }

  function syncPlatformAccountsWithConfig(cfg = null) {
    try {
      const c = cfg || getConfig();
      const activeSet = new Set((Array.isArray(c.platforms) ? c.platforms : ['douyin']).map((p) => String(p || '').trim().toLowerCase()));
      const schedEnabled = Boolean(c.schedule?.enabled);
      const t = /^\d{2}:\d{2}$/.test(c.schedule?.time || '') ? c.schedule.time : '23:00';
      const [hh, mm] = t.split(':').map((n) => Number(n) || 0);
      const cronStr = `${Math.max(0, Math.min(59, mm))} ${Math.max(0, Math.min(23, hh))} * * *`;
      const now = new Date().toISOString();
      const ins = db.prepare(`
        INSERT OR IGNORE INTO platform_accounts (platform, display_name, connected, account_label, schedule_cron, schedule_enabled, updated_at)
        VALUES (?, ?, 0, '', ?, 0, ?)
      `);
      for (const p of activeSet) {
        if (/^[a-z0-9_-]{2,24}$/.test(p)) ins.run(p, p, cronStr, now);
      }
      const rows = db.prepare('SELECT platform FROM platform_accounts').all();
      const upd = db.prepare('UPDATE platform_accounts SET schedule_enabled = ?, schedule_cron = ?, updated_at = ? WHERE platform = ?');
      for (const r of rows) {
        const shouldEnable = schedEnabled && activeSet.has(String(r.platform || '').toLowerCase()) ? 1 : 0;
        upd.run(shouldEnable, cronStr, now, r.platform);
      }
    } catch {}
  }

  // Auto-clean obsolete legacy demo records (e.g. v2.0 demo pointing to deleted clipvault_demo_2.0.mp4)
  try {
    db.prepare('DELETE FROM videos WHERE is_demo = 1 AND video_key != ?').run(DEMO_VIDEO_KEY);
  } catch {}

  const fts = initFtsEngine(db);

  function syncFtsVideoById(id) {
    if (!fts.enabled || !id) return;
    try {
      const row = db
        .prepare(`SELECT v.*, u.user_notes, u.custom_category, u.custom_tags_json FROM videos v LEFT JOIN user_state u ON u.video_key = v.video_key WHERE v.id = ?`)
        .get(Number(id));
      if (row) fts.syncVideoRow(row);
    } catch {}
  }

  function syncFtsNoteById(id) {
    if (!fts.enabled || !id) return;
    try {
      const row = db.prepare('SELECT * FROM distilled_notes WHERE id = ?').get(Number(id));
      if (row) fts.syncNoteRow(row);
    } catch {}
  }

  // Ensure config mirror exists on startup
  getConfig();

  function hydrateRow(row) {
    if (!row) return null;
    const baseTags = safeJsonParse(row.tags_json, []);
    const customTags = safeJsonParse(row.custom_tags_json, []);
    return {
      id: row.id,
      video_key: row.video_key,
      platform: row.platform || 'douyin',
      title: row.title,
      url: row.url || '',
      author: row.author || '',
      author_sec_uid: row.author_sec_uid || '',
      author_avatar: row.author_avatar || '',
      published_at: row.published_at || '',
      collected_at: row.collected_at || '',
      duration: row.duration || '',
      cover_url: row.cover_url || '',
      local_video_path: row.local_video_path || '',
      source_list: row.source_list || '收藏',
      digg_count: Number(row.digg_count || 0),
      comment_count: Number(row.comment_count || 0),
      category: row.custom_category ? row.custom_category : row.category || '未分类',
      raw_category: row.category || '未分类',
      content_type: LEGACY_TYPE_MAP[row.content_type] || row.content_type || '想法观点',
      tags: Array.isArray(customTags) && customTags.length > 0 ? customTags : (Array.isArray(baseTags) ? baseTags : []),
      rating: Number(row.rating || 0),
      ad_flag: row.ad_flag || '无',
      penetration_level: row.penetration_level || 'L1',
      penetration_note: row.penetration_note || '',
      value_score: Number(row.value_score || 0),
      keyframes: safeJsonParse(row.keyframes_json, []),
      contact_sheet_path: row.contact_sheet_path || '',
      tldr: row.tldr || '',
      key_points: safeJsonParse(row.key_points_json, []),
      steps: safeJsonParse(row.steps_json, []),
      resources: safeJsonParse(row.resources_json, []),
      pitfalls: row.pitfalls || '',
      plain_explainer: row.plain_explainer || '',
      comment_highlights: row.comment_highlights || '',
      comments: safeJsonParse(row.comments_json, []),
      comments_checked_at: row.comments_checked_at || '',
      creator_zone: row.workspace_scope === 'benchmark' ? false : Boolean(row.creator_zone),
      workspace_scope: row.workspace_scope === 'benchmark' ? 'benchmark' : 'vault',
      deconstruct_status: row.deconstruct_status || 'none',
      deconstruct: (() => {
        const parsed = safeJsonParse(row.deconstruct_json, null);
        return parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0 ? parsed : null;
      })(),
      benchmark_note: row.benchmark_note || '',
      benchmark_niche: row.benchmark_niche || '',
      extra_notes: row.extra_notes || '',
      transcript: row.transcript || '',
      raw_text: row.raw_text || '',
      user_edited: Boolean(row.user_edited),
      is_demo: Boolean(row.is_demo),
      source: row.source || 'agent',
      created_at: row.created_at,
      updated_at: row.updated_at,
      status: row.status || 'inbox',
      starred: Boolean(row.starred),
      checklist_done: safeJsonParse(row.checklist_done_json, []),
      user_notes: row.user_notes || '',
    };
  }

  const selectJoinedBase = `
    SELECT
      v.*,
      COALESCE(u.status, 'inbox') AS status,
      COALESCE(u.starred, 0) AS starred,
      COALESCE(u.checklist_done_json, '[]') AS checklist_done_json,
      COALESCE(u.user_notes, '') AS user_notes,
      COALESCE(u.custom_category, '') AS custom_category,
      COALESCE(u.custom_tags_json, '[]') AS custom_tags_json
    FROM videos v
    LEFT JOIN user_state u ON u.video_key = v.video_key
  `;

  function previewImport(items) {
    const stmt = db.prepare('SELECT video_key, title, tldr, key_points_json, resources_json, steps_json, transcript, penetration_level FROM videos WHERE video_key = ?');
    let willInsert = 0;
    let willUpdate = 0;
    let willSkip = 0;
    const seen = new Set();
    const previewItems = [];

    for (const item of items) {
      if (seen.has(item.video_key)) {
        willSkip += 1;
        previewItems.push({ ...item, action: 'duplicate_in_batch' });
        continue;
      }
      seen.add(item.video_key);
      const ex = stmt.get(item.video_key);
      if (!ex) {
        willInsert += 1;
        previewItems.push({ ...item, action: 'insert' });
      } else {
        const same =
          ex.title === item.title &&
          ex.tldr === item.tldr &&
          ex.penetration_level === item.penetration_level &&
          ex.key_points_json === JSON.stringify(item.key_points) &&
          ex.steps_json === JSON.stringify(item.steps) &&
          ex.resources_json === JSON.stringify(item.resources) &&
          (ex.transcript || '') === (item.transcript || '');
        if (same) {
          willSkip += 1;
          previewItems.push({ ...item, action: 'skip' });
        } else {
          willUpdate += 1;
          previewItems.push({ ...item, action: 'update' });
        }
      }
    }
    return { total: items.length, will_insert: willInsert, will_update: willUpdate, will_skip: willSkip, items: previewItems };
  }

  function importItems(items, source = 'agent', summary = '', isDemo = 0) {
    const now = new Date().toISOString();
    let inserted = 0;
    let updated = 0;
    let skipped = 0;
    const touchedIds = [];

    const benchCreatorRows = db.prepare("SELECT platform, sec_uid, nickname FROM followed_creators WHERE role = 'benchmark'").all();
    const benchSecSet = new Set(benchCreatorRows.map((c) => `${c.platform}:${String(c.sec_uid || '').trim()}`).filter((k) => !k.endsWith(':')));
    const benchNickSet = new Set(benchCreatorRows.map((c) => `${c.platform}:${String(c.nickname || '').trim().toLowerCase()}`).filter((k) => !k.endsWith(':')));
    const isBenchAuthor = (plat, secUid, nick) =>
      (secUid && benchSecSet.has(`${plat}:${String(secUid).trim()}`)) ||
      (nick && benchNickSet.has(`${plat}:${String(nick).trim().toLowerCase()}`));

    const findStmt = db.prepare('SELECT * FROM videos WHERE video_key = ?');
    const insStmt = db.prepare(`
      INSERT INTO videos (
        video_key, platform, title, url, author, author_sec_uid, author_avatar, published_at, collected_at, duration, cover_url, local_video_path,
        source_list, digg_count, comment_count, category, content_type, tags_json, rating, ad_flag,
        penetration_level, penetration_note, value_score, keyframes_json, contact_sheet_path,
        tldr, key_points_json, steps_json, resources_json, pitfalls, plain_explainer, comment_highlights, comments_json, creator_zone,
        workspace_scope, deconstruct_status, deconstruct_json, benchmark_note, benchmark_niche,
        extra_notes, transcript, raw_text,
        is_demo, source, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const updStmt = db.prepare(`
      UPDATE videos SET
        platform = ?, title = ?, url = ?, author = ?, author_sec_uid = ?, author_avatar = ?, published_at = ?, collected_at = ?, duration = ?, cover_url = ?, local_video_path = ?,
        source_list = ?, digg_count = ?, comment_count = ?, category = ?, content_type = ?, tags_json = ?, rating = ?, ad_flag = ?,
        penetration_level = ?, penetration_note = ?, value_score = ?, keyframes_json = ?, contact_sheet_path = ?,
        tldr = ?, key_points_json = ?, steps_json = ?, resources_json = ?, pitfalls = ?, plain_explainer = ?, comment_highlights = ?, comments_json = ?, creator_zone = ?,
        workspace_scope = ?, deconstruct_status = ?, deconstruct_json = ?, benchmark_note = ?, benchmark_niche = ?,
        extra_notes = ?, transcript = ?, raw_text = ?,
        is_demo = ?, source = ?, updated_at = ?
      WHERE video_key = ?
    `);
    const ensureStateStmt = db.prepare(`
      INSERT OR IGNORE INTO user_state (video_key, status, starred, checklist_done_json, user_notes, custom_category, custom_tags_json, updated_at)
      VALUES (?, 'inbox', 0, '[]', '', '', '[]', ?)
    `);
    const clearColdStmt = db.prepare('DELETE FROM cold_archive WHERE video_key = ?');
    const logStmt = db.prepare(`
      INSERT INTO import_logs (source, platform, total_parsed, inserted_count, updated_count, skipped_count, summary, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const levelRank = { L4: 4, L3: 3, L2: 2, L1: 1, L0: 0 };

    db.exec('BEGIN');
    try {
      const seen = new Set();
      let mainPlatform = 'douyin';
      for (const item of items) {
        if (!item || !item.video_key) continue;
        mainPlatform = item.platform || mainPlatform;
        if (seen.has(item.video_key)) { skipped += 1; continue; }
        seen.add(item.video_key);

        const ex = findStmt.get(item.video_key);
        const tagsJson = JSON.stringify(item.tags || []);
        const kpJson = JSON.stringify(item.key_points || []);
        const stepsJson = JSON.stringify(item.steps || []);
        const resJson = JSON.stringify(item.resources || []);
        const kfJson = JSON.stringify(item.keyframes || []);
        const cmtJson = JSON.stringify(item.comments || []);

        const plat = item.platform || 'douyin';
        const incomingDeconstruct = item.deconstruct ? normalizeDeconstruct(item.deconstruct) : null;
        const incomingDeconstructJson = incomingDeconstruct ? JSON.stringify(incomingDeconstruct) : '{}';
        const autoBench = !isDemo && (item.workspace_scope === 'benchmark' || isBenchAuthor(plat, item.author_sec_uid, item.author));

        if (!ex) {
          const scopeVal = autoBench ? 'benchmark' : 'vault';
          const decStatus = incomingDeconstruct
            ? 'done'
            : (['none', 'queued_next', 'queued_now', 'running', 'done'].includes(item.deconstruct_status)
                ? item.deconstruct_status
                : (scopeVal === 'benchmark' ? 'queued_next' : 'none'));
          const info = insStmt.run(
            item.video_key, plat, item.title, item.url || '', item.author || '', item.author_sec_uid || '', item.author_avatar || '',
            item.published_at || '', item.collected_at || getBeijingDateString(), item.duration || '', item.cover_url || '', item.local_video_path || '',
            item.source_list || (scopeVal === 'benchmark' ? '对标' : '收藏'), Number(item.digg_count || 0), Number(item.comment_count || 0),
            item.category || '未分类', item.content_type || '想法观点', tagsJson, Number(item.rating || 0), item.ad_flag || '无',
            item.penetration_level || 'L1', item.penetration_note || '', Number(item.value_score || 0), kfJson, item.contact_sheet_path || '',
            item.tldr || '', kpJson, stepsJson, resJson, item.pitfalls || '', item.plain_explainer || '', item.comment_highlights || '', cmtJson,
            scopeVal === 'benchmark' ? 0 : (item.creator_zone ? 1 : 0),
            scopeVal, decStatus, incomingDeconstructJson, item.benchmark_note || '', item.benchmark_niche || '',
            item.extra_notes || '', item.transcript || '', item.raw_text || '',
            isDemo ? 1 : 0, source, now, now
          );
          ensureStateStmt.run(item.video_key, now);
          if (!isDemo) clearColdStmt.run(item.video_key);
          inserted += 1;
          touchedIds.push(Number(info.lastInsertRowid));
        } else {
          const bestLevel = (levelRank[item.penetration_level] || 0) >= (levelRank[ex.penetration_level] || 0)
            ? (item.penetration_level || ex.penetration_level || 'L1')
            : ex.penetration_level;
          const keepEdits = Boolean(ex.user_edited);
          // HARD DOMAIN ISOLATION INVARIANT:
          // Never allow incremental sync to pull an existing benchmark video back into the normal vault!
          const nextScope =
            item._explicit_scope === 'vault'
              ? 'vault'
              : (ex.workspace_scope === 'benchmark' || autoBench ? 'benchmark' : 'vault');
          const nextDeconstructJson = incomingDeconstruct ? incomingDeconstructJson : (ex.deconstruct_json || '{}');
          const nextDeconstructStatus = incomingDeconstruct
            ? 'done'
            : (item.deconstruct_status && item.deconstruct_status !== 'none'
                ? item.deconstruct_status
                : (ex.deconstruct_status || 'none'));
          const next = {
            platform: plat || ex.platform || 'douyin',
            title: keepEdits ? ex.title : (item.title || ex.title),
            url: item.url || ex.url,
            author: item.author || ex.author,
            author_sec_uid: item.author_sec_uid || ex.author_sec_uid || '',
            author_avatar: item.author_avatar || ex.author_avatar || '',
            published_at: item.published_at || ex.published_at,
            collected_at: item.collected_at || ex.collected_at,
            duration: item.duration || ex.duration,
            cover_url: keepEdits && ex.cover_url?.startsWith('/api/media/') ? ex.cover_url : (item.cover_url || ex.cover_url),
            local_video_path: item.local_video_path || ex.local_video_path || '',
            source_list: mergeSourceList(ex.source_list, item.source_list),
            digg_count: Math.max(Number(item.digg_count || 0), Number(ex.digg_count || 0)),
            comment_count: Math.max(Number(item.comment_count || 0), Number(ex.comment_count || 0)),
            category: item.category && item.category !== '未分类' ? item.category : ex.category,
            content_type: keepEdits ? ex.content_type : (item.content_type || ex.content_type),
            tags_json: item.tags?.length && !keepEdits ? tagsJson : ex.tags_json,
            rating: Number(item.rating || 0) > 0 && !keepEdits ? Number(item.rating) : ex.rating,
            ad_flag: item.ad_flag || ex.ad_flag,
            penetration_level: bestLevel,
            penetration_note: item.penetration_note || ex.penetration_note || '',
            value_score: Math.max(Number(item.value_score || 0), Number(ex.value_score || 0)),
            keyframes_json: item.keyframes?.length ? kfJson : (ex.keyframes_json || '[]'),
            contact_sheet_path: item.contact_sheet_path || ex.contact_sheet_path || '',
            tldr: keepEdits ? ex.tldr : (item.tldr || ex.tldr),
            key_points_json: item.key_points?.length && !keepEdits ? kpJson : ex.key_points_json,
            steps_json: item.steps?.length && !keepEdits ? stepsJson : ex.steps_json,
            resources_json: item.resources?.length && !keepEdits ? resJson : ex.resources_json,
            pitfalls: keepEdits ? (ex.pitfalls || '') : (item.pitfalls || ex.pitfalls || ''),
            plain_explainer: keepEdits ? (ex.plain_explainer || '') : (item.plain_explainer || ex.plain_explainer || ''),
            comment_highlights: keepEdits ? (ex.comment_highlights || '') : (item.comment_highlights || ex.comment_highlights || ''),
            comments_json: item.comments?.length ? cmtJson : (ex.comments_json || '[]'),
            creator_zone: nextScope === 'benchmark' ? 0 : ((item.creator_zone || ex.creator_zone) ? 1 : 0),
            workspace_scope: nextScope,
            deconstruct_status: nextDeconstructStatus,
            deconstruct_json: nextDeconstructJson,
            benchmark_note: item.benchmark_note || ex.benchmark_note || '',
            benchmark_niche: item.benchmark_niche || ex.benchmark_niche || '',
            extra_notes: keepEdits ? ex.extra_notes : (item.extra_notes || ex.extra_notes),
            transcript: item.transcript || ex.transcript || '',
            raw_text: item.raw_text || ex.raw_text,
            is_demo: isDemo ? ex.is_demo : 0,
          };

          const unchanged =
            next.title === ex.title &&
            next.author_sec_uid === (ex.author_sec_uid || '') &&
            next.cover_url === ex.cover_url &&
            next.local_video_path === (ex.local_video_path || '') &&
            next.source_list === ex.source_list &&
            next.tldr === ex.tldr &&
            next.pitfalls === (ex.pitfalls || '') &&
            next.plain_explainer === (ex.plain_explainer || '') &&
            next.comment_highlights === (ex.comment_highlights || '') &&
            next.comments_json === (ex.comments_json || '[]') &&
            next.creator_zone === Number(ex.creator_zone || 0) &&
            next.workspace_scope === (ex.workspace_scope || 'vault') &&
            next.deconstruct_status === (ex.deconstruct_status || 'none') &&
            next.deconstruct_json === (ex.deconstruct_json || '{}') &&
            next.penetration_level === ex.penetration_level &&
            next.keyframes_json === (ex.keyframes_json || '[]') &&
            next.key_points_json === ex.key_points_json &&
            next.steps_json === ex.steps_json &&
            next.resources_json === ex.resources_json &&
            next.transcript === (ex.transcript || '');

          if (unchanged) {
            skipped += 1;
          } else {
            updStmt.run(
              next.platform, next.title, next.url, next.author, next.author_sec_uid, next.author_avatar, next.published_at, next.collected_at, next.duration, next.cover_url, next.local_video_path,
              next.source_list, next.digg_count, next.comment_count, next.category, next.content_type, next.tags_json, next.rating, next.ad_flag,
              next.penetration_level, next.penetration_note, next.value_score, next.keyframes_json, next.contact_sheet_path,
              next.tldr, next.key_points_json, next.steps_json, next.resources_json, next.pitfalls, next.plain_explainer, next.comment_highlights, next.comments_json, next.creator_zone,
              next.workspace_scope, next.deconstruct_status, next.deconstruct_json, next.benchmark_note, next.benchmark_niche,
              next.extra_notes, next.transcript, next.raw_text,
              next.is_demo, source, now, item.video_key
            );
            updated += 1;
            touchedIds.push(ex.id);
          }
          ensureStateStmt.run(item.video_key, now);
          if (!isDemo) clearColdStmt.run(item.video_key);
        }
      }
      if (!isDemo) {
        logStmt.run(source, mainPlatform, items.length, inserted, updated, skipped, summary || `${source} 自动入库`, now);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    for (const tid of touchedIds) syncFtsVideoById(tid);
    syncCatalogIndex();
    return { total_parsed: items.length, inserted, updated, skipped, touched_ids: touchedIds };
  }

  function recordPenetrationRun(run, isDemo = 0) {
    const now = new Date().toISOString();
    const mode = run.mode || 'incremental';
    const startedAt = run.started_at || now;
    const finishedAt = run.finished_at || now;
    const demoFlag = isDemo ? 1 : 0;
    const rawDur = Math.max(1, Number(run.duration_sec || 0));
    const safeDur =
      rawDur > 3600 && Number(run.active_duration_sec || 0) > 0
        ? Math.max(1, Math.round(Number(run.active_duration_sec)))
        : Math.min(rawDur, 3600);

    // Idempotency guard: if the exact same prepare session (started_at + mode) commits again,
    // update the existing run record in place instead of creating duplicate ghost rows.
    const existing = db
      .prepare('SELECT id FROM penetration_runs WHERE started_at = ? AND mode = ? AND is_demo = ? ORDER BY id DESC LIMIT 1')
      .get(startedAt, mode, demoFlag);

    if (existing?.id) {
      db.prepare(`
        UPDATE penetration_runs SET
          platforms_json = ?, scopes_json = ?, status = ?,
          scanned_count = ?, target_count = ?, success_count = ?, failed_count = ?, skipped_count = ?,
          l4_count = ?, l3_count = ?, l2_count = ?, l1_count = ?,
          duration_sec = ?, summary = ?, error_detail = ?, finished_at = ?
        WHERE id = ?
      `).run(
        JSON.stringify(run.platforms || ['douyin']),
        JSON.stringify(run.scopes || ['favorite', 'like']),
        run.status || 'success',
        Number(run.scanned_count || 0),
        Number(run.target_count || 0),
        Number(run.success_count || 0),
        Number(run.failed_count || 0),
        Number(run.skipped_count || 0),
        Number(run.l4_count || 0),
        Number(run.l3_count || 0),
        Number(run.l2_count || 0),
        Number(run.l1_count || 0),
        safeDur,
        String(run.summary || ''),
        String(run.error_detail || ''),
        finishedAt,
        Number(existing.id)
      );
      return Number(existing.id);
    }

    const info = db.prepare(`
      INSERT INTO penetration_runs (
        mode, platforms_json, scopes_json, status,
        scanned_count, target_count, success_count, failed_count, skipped_count,
        l4_count, l3_count, l2_count, l1_count,
        duration_sec, summary, error_detail, is_demo, started_at, finished_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      mode,
      JSON.stringify(run.platforms || ['douyin']),
      JSON.stringify(run.scopes || ['favorite', 'like']),
      run.status || 'success',
      Number(run.scanned_count || 0),
      Number(run.target_count || 0),
      Number(run.success_count || 0),
      Number(run.failed_count || 0),
      Number(run.skipped_count || 0),
      Number(run.l4_count || 0),
      Number(run.l3_count || 0),
      Number(run.l2_count || 0),
      Number(run.l1_count || 0),
      safeDur,
      String(run.summary || ''),
      String(run.error_detail || ''),
      demoFlag,
      startedAt,
      finishedAt
    );
    return Number(info.lastInsertRowid);
  }

  function listPenetrationRuns(limit = 15) {
    return db.prepare('SELECT * FROM penetration_runs ORDER BY id DESC LIMIT ?').all(limit).map((r) => ({
      ...r,
      platforms: safeJsonParse(r.platforms_json, ['douyin']),
      scopes: safeJsonParse(r.scopes_json, ['favorite']),
      is_demo: Boolean(r.is_demo),
    }));
  }

  function listItems(filters = {}) {
    const rows = db.prepare(selectJoinedBase).all();
    const allHydrated = rows.map(hydrateRow);
    const scope = String(filters.workspace_scope || 'vault').trim().toLowerCase();
    let items =
      scope === 'all'
        ? allHydrated
        : scope === 'benchmark'
          ? allHydrated.filter((it) => it.workspace_scope === 'benchmark')
          : allHydrated.filter((it) => it.workspace_scope !== 'benchmark');

    const today = getBeijingDateString();
    const d7 = getBeijingDateString(new Date(Date.now() - 6 * 86400_000));
    const d30 = getBeijingDateString(new Date(Date.now() - 29 * 86400_000));

    const status = filters.status || 'all';
    if (status === 'all') items = items.filter((it) => it.status !== 'trash');
    else if (status === 'starred') items = items.filter((it) => it.starred && it.status !== 'trash');
    else if (status !== 'all_inc_trash') items = items.filter((it) => it.status === status);

    if (filters.deconstruct_status && filters.deconstruct_status !== 'all') {
      items = items.filter((it) => it.deconstruct_status === filters.deconstruct_status);
    }
    if (filters.hook_type && filters.hook_type !== 'all') {
      items = items.filter((it) => (it.deconstruct?.hook_type || '') === filters.hook_type);
    }
    if (filters.benchmark_niche && filters.benchmark_niche !== 'all') {
      items = items.filter((it) => (it.benchmark_niche || '') === filters.benchmark_niche);
    }

    if (filters.platform && filters.platform !== 'all') items = items.filter((it) => it.platform === filters.platform);
    if (filters.source_list && filters.source_list !== 'all') {
      if (filters.source_list === '收藏') items = items.filter((it) => it.source_list === '收藏' || it.source_list === '赞+藏');
      else if (filters.source_list === '喜爱') items = items.filter((it) => it.source_list === '喜爱' || it.source_list === '点赞' || it.source_list === '赞+藏');
      else items = items.filter((it) => it.source_list === filters.source_list);
    }
    if (filters.penetration_level && filters.penetration_level !== 'all') {
      items = items.filter((it) => it.penetration_level === filters.penetration_level);
    }
    if (filters.category && filters.category !== 'all') items = items.filter((it) => it.category === filters.category);
    if (filters.content_type && filters.content_type !== 'all') items = items.filter((it) => it.content_type === filters.content_type);
    if (filters.author && filters.author !== 'all') items = items.filter((it) => it.author === filters.author);
    if (filters.tag && filters.tag !== 'all') items = items.filter((it) => it.tags.includes(filters.tag));
    if (filters.hide_ads === '1' || filters.hide_ads === 'true') items = items.filter((it) => it.ad_flag === '无');

    const minRating = Number(filters.min_rating || 0);
    if (minRating > 0) items = items.filter((it) => it.rating >= minRating);

    const dateField = filters.date_field === 'published_at' ? 'published_at' : 'collected_at';
    if (filters.day) {
      items = items.filter((it) => (it[dateField] || it.collected_at) === filters.day);
    } else if (filters.date_range && filters.date_range !== 'all') {
      items = items.filter((it) => {
        const val = it[dateField];
        if (!val) return filters.date_range === 'older';
        if (filters.date_range === 'today') return val === today;
        if (filters.date_range === '7d') return val >= d7;
        if (filters.date_range === '30d') return val >= d30;
        if (filters.date_range === 'older') return val < d30;
        return true;
      });
    }

    const hasQuery = Boolean(filters.q && String(filters.q).trim());
    if (hasQuery) {
      const tokens = String(filters.q).trim().toLowerCase().split(/\s+/).filter(Boolean);
      const ftsCandidateIds = fts.queryVideoIds(tokens);
      const pool = ftsCandidateIds ? items.filter((it) => ftsCandidateIds.has(Number(it.id))) : items;
      const scored = [];
      for (const it of pool) {
        const m = scoreSearchMatch(it, tokens);
        if (m) {
          it.search_score = m.score;
          it.match_reason = m.reason;
          it.match_snippet = m.snippet;
          it.match_timestamp = m.match_timestamp || '';
          it.match_seconds = m.match_seconds;
          scored.push(it);
        }
      }
      items = scored;
    }

    const sort = filters.sort || 'collected_desc';
    const lvlRank = { L4: 4, L3: 3, L2: 2, L1: 1, L0: 0 };
    items.sort((a, b) => {
      if (hasQuery && sort === 'collected_desc') {
        const sDiff = (b.search_score || 0) - (a.search_score || 0);
        if (sDiff !== 0) return sDiff;
      }
      if (sort === 'published_desc') return (b.published_at || '').localeCompare(a.published_at || '') || b.id - a.id;
      if (sort === 'rating_desc') return (b.rating - a.rating) || (b.digg_count - a.digg_count) || b.id - a.id;
      if (sort === 'digg_desc') return (b.digg_count - a.digg_count) || b.id - a.id;
      if (sort === 'level_desc') return ((lvlRank[b.penetration_level] || 0) - (lvlRank[a.penetration_level] || 0)) || b.id - a.id;
      if (sort === 'updated_desc') return (b.updated_at || '').localeCompare(a.updated_at || '') || b.id - a.id;
      return (b.collected_at || '').localeCompare(a.collected_at || '') || b.id - a.id;
    });

    const activeAll = allHydrated.filter(
      (r) =>
        r.status !== 'trash' &&
        (scope === 'all' ? true : scope === 'benchmark' ? r.workspace_scope === 'benchmark' : r.workspace_scope !== 'benchmark')
    );
    for (const item of items) {
      const related = [];
      for (const other of activeAll) {
        if (other.id === item.id) continue;
        let score = 0;
        if (item.author && other.author && item.author === other.author) score += 1;
        score += item.tags.filter((t) => other.tags.includes(t)).length * 2;
        score += item.resources.filter((r) => {
          const head = r.split(/[\s(（:：-]/)[0].toLowerCase();
          return head.length >= 2 && other.resources.some((or) => or.toLowerCase().includes(head));
        }).length * 3;
        if (score >= 2) related.push({ id: other.id, title: other.title, author: other.author, platform: other.platform, rating: other.rating, score });
      }
      related.sort((x, y) => y.score - x.score);
      item.related = related.slice(0, 4);
    }

    return items;
  }

  function getItemById(id) {
    return hydrateRow(db.prepare(`${selectJoinedBase} WHERE v.id = ?`).get(Number(id)));
  }

  function updateItem(id, patch = {}) {
    const existing = getItemById(id);
    if (!existing) return null;
    const now = new Date().toISOString();

    db.prepare(`
      INSERT OR IGNORE INTO user_state (video_key, status, starred, checklist_done_json, user_notes, custom_category, custom_tags_json, updated_at)
      VALUES (?, 'inbox', 0, '[]', '', '', '[]', ?)
    `).run(existing.video_key, now);

    const nextStatus = ['inbox', 'todo', 'done', 'trash'].includes(patch.status) ? patch.status : existing.status;
    const nextStarred = patch.starred !== undefined ? (patch.starred ? 1 : 0) : (existing.starred ? 1 : 0);
    const nextChecklist = Array.isArray(patch.checklist_done)
      ? JSON.stringify(patch.checklist_done.map(Number).filter(Number.isInteger))
      : JSON.stringify(existing.checklist_done);
    const nextNotes = patch.user_notes !== undefined ? String(patch.user_notes) : existing.user_notes;
    const nextCustomCat = patch.category !== undefined ? String(patch.category).trim() : (existing.category !== existing.raw_category ? existing.category : '');
    const nextCustomTags = Array.isArray(patch.tags)
      ? JSON.stringify(patch.tags.map((t) => String(t || '').trim().replace(/^#+/, '')).filter(Boolean).slice(0, 8))
      : JSON.stringify(existing.tags);

    db.prepare(`
      UPDATE user_state SET status = ?, starred = ?, checklist_done_json = ?, user_notes = ?, custom_category = ?, custom_tags_json = ?, updated_at = ?
      WHERE video_key = ?
    `).run(nextStatus, nextStarred, nextChecklist, nextNotes, nextCustomCat, nextCustomTags, now, existing.video_key);

    const isContentEdit =
      patch.rating !== undefined ||
      patch.ad_flag !== undefined ||
      patch.title !== undefined ||
      patch.tldr !== undefined ||
      patch.cover_url !== undefined ||
      patch.content_type !== undefined ||
      patch.pitfalls !== undefined ||
      patch.plain_explainer !== undefined ||
      patch.comment_highlights !== undefined ||
      patch.extra_notes !== undefined ||
      patch.key_points !== undefined ||
      patch.steps !== undefined ||
      patch.resources !== undefined;

    let styleLearned = 0;
    if (isContentEdit) {
      const nextRating = patch.rating !== undefined ? Math.max(0, Math.min(5, Number(patch.rating) || 0)) : existing.rating;
      const nextAd = patch.ad_flag !== undefined ? String(patch.ad_flag) : existing.ad_flag;
      const nextTitle = patch.title !== undefined && String(patch.title).trim() ? String(patch.title).trim().slice(0, 120) : existing.title;
      const nextTldr = patch.tldr !== undefined ? String(patch.tldr).trim().slice(0, 220) : existing.tldr;
      const nextCover = patch.cover_url !== undefined ? String(patch.cover_url).trim() : existing.cover_url;
      const nextType = patch.content_type !== undefined && String(patch.content_type).trim() ? String(patch.content_type).trim() : existing.content_type;
      const nextPitfalls = patch.pitfalls !== undefined ? String(patch.pitfalls).trim() : existing.pitfalls;
      const nextExplainer = patch.plain_explainer !== undefined ? String(patch.plain_explainer).trim() : existing.plain_explainer;
      const nextCmtHl = patch.comment_highlights !== undefined ? String(patch.comment_highlights).trim() : existing.comment_highlights;
      const nextExtra = patch.extra_notes !== undefined ? String(patch.extra_notes).trim() : existing.extra_notes;
      const nextKp = Array.isArray(patch.key_points)
        ? patch.key_points.map((x) => String(x || '').trim()).filter(Boolean)
        : existing.key_points;
      const nextSteps = Array.isArray(patch.steps)
        ? patch.steps.map((x) => String(x || '').trim()).filter(Boolean)
        : existing.steps;
      const nextRes = Array.isArray(patch.resources)
        ? patch.resources.map((x) => String(x || '').trim()).filter(Boolean)
        : existing.resources;

      const markUserEdited =
        patch.title !== undefined ||
        patch.tldr !== undefined ||
        patch.cover_url !== undefined ||
        patch.pitfalls !== undefined ||
        patch.plain_explainer !== undefined ||
        patch.key_points !== undefined ||
        patch.steps !== undefined ||
        patch.resources !== undefined
          ? 1
          : (existing.user_edited ? 1 : 0);

      db.prepare(`
        UPDATE videos SET
          rating = ?, ad_flag = ?, title = ?, tldr = ?, cover_url = ?, content_type = ?,
          pitfalls = ?, plain_explainer = ?, comment_highlights = ?, extra_notes = ?,
          key_points_json = ?, steps_json = ?, resources_json = ?,
          user_edited = ?, updated_at = ?
        WHERE id = ?
      `).run(
        nextRating, nextAd, nextTitle, nextTldr, nextCover, nextType,
        nextPitfalls, nextExplainer, nextCmtHl, nextExtra,
        JSON.stringify(nextKp), JSON.stringify(nextSteps), JSON.stringify(nextRes),
        markUserEdited, now, Number(id)
      );

      // Silently record high-signal before->after style preferences for future AI runs (skip demo items)
      if (!existing.is_demo && patch.record_style_learning !== false) {
        const diffs = [];
        if (patch.title !== undefined && nextTitle !== existing.title) {
          diffs.push({ field: '标题(title)', before: existing.title, after: nextTitle });
        }
        if (patch.tldr !== undefined && nextTldr !== existing.tldr) {
          diffs.push({ field: '记忆钩子(tldr)', before: existing.tldr, after: nextTldr });
        }
        if (patch.pitfalls !== undefined && nextPitfalls !== existing.pitfalls && nextPitfalls) {
          diffs.push({ field: '前提避坑(pitfalls)', before: existing.pitfalls || '(空)', after: nextPitfalls.slice(0, 120) });
        }
        if (patch.plain_explainer !== undefined && nextExplainer !== existing.plain_explainer && nextExplainer) {
          diffs.push({ field: '通俗补充(plain_explainer)', before: (existing.plain_explainer || '(空)').slice(0, 80), after: nextExplainer.slice(0, 120) });
        }
        if (diffs.length > 0) {
          const curMem = getStyleMemory();
          const dateStr = getBeijingDateString();
          for (const d of diffs) {
            curMem.examples.unshift({ ...d, video_title: nextTitle, date: dateStr });
          }
          saveStyleMemory(curMem);
          styleLearned = diffs.length;
        }
      }
    }

    syncFtsVideoById(Number(id));
    syncCatalogIndex();
    const updated = getItemById(id);
    if (updated) updated._style_learned = styleLearned;
    return updated;
  }

  function deleteItem(id) {
    const existing = db.prepare('SELECT * FROM videos WHERE id = ?').get(Number(id));
    if (!existing) return false;
    const ok = db.prepare('DELETE FROM videos WHERE id = ?').run(Number(id)).changes > 0;
    if (ok) {
      fts.deleteVideoRow(Number(id));
      // NEVER cascade-delete user's personal distilled notes! Mark their source video entry as released.
      try {
        markSourceVideoReleasedInNotes(Number(id), existing.video_key || '');
      } catch {}
      // Archive non-demo deleted video key so dismissed spam/ads never resurrect on next incremental sync
      if (!existing.is_demo && existing.video_key) {
        const vidFromKey = String(existing.video_key).includes(':')
          ? String(existing.video_key).split(':').slice(1).join(':')
          : '';
        try {
          archiveColdItems([
            {
              video_key: existing.video_key,
              platform: existing.platform || 'douyin',
              video_id: vidFromKey,
              title: existing.title || '',
              author: existing.author || '',
              url: existing.url || '',
              source_list: existing.source_list || '收藏',
              digg_count: Number(existing.digg_count || 0),
              comment_count: Number(existing.comment_count || 0),
              value_score: Number(existing.value_score || 0),
              published_at: existing.published_at || '',
            },
          ]);
        } catch {}
      }
      syncCatalogIndex();
    }
    return ok;
  }

  function setLocalVideoPath(id, relPath) {
    const now = new Date().toISOString();
    db.prepare('UPDATE videos SET local_video_path = ?, updated_at = ? WHERE id = ?')
      .run(String(relPath || ''), now, Number(id));
    return getItemById(id);
  }

  function updateVideoMediaMeta(id, patch = {}) {
    const existing = getItemById(id);
    if (!existing) return null;
    const now = new Date().toISOString();
    const sets = ['updated_at = ?'];
    const vals = [now];
    if (patch.local_video_path !== undefined) {
      sets.push('local_video_path = ?');
      vals.push(String(patch.local_video_path || ''));
    }
    if (patch.duration !== undefined && String(patch.duration).trim()) {
      sets.push('duration = ?');
      vals.push(String(patch.duration).trim());
    }
    if (Array.isArray(patch.keyframes)) {
      sets.push('keyframes_json = ?');
      vals.push(JSON.stringify(patch.keyframes));
    }
    if (patch.contact_sheet_path !== undefined) {
      sets.push('contact_sheet_path = ?');
      vals.push(String(patch.contact_sheet_path || ''));
    }
    if (patch.cover_url !== undefined && String(patch.cover_url).trim()) {
      sets.push('cover_url = ?');
      vals.push(String(patch.cover_url).trim());
    }
    if (patch.penetration_level !== undefined && String(patch.penetration_level).trim()) {
      sets.push('penetration_level = ?');
      vals.push(String(patch.penetration_level).trim());
    }
    if (patch.penetration_note !== undefined) {
      sets.push('penetration_note = ?');
      vals.push(String(patch.penetration_note || ''));
    }
    vals.push(Number(id));
    db.prepare(`UPDATE videos SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
    syncFtsVideoById(Number(id));
    syncCatalogIndex();
    return getItemById(id);
  }

  function updateVideoComments(id, comments = [], commentCount = 0) {
    const existing = getItemById(id);
    if (!existing) return null;
    const clean = (Array.isArray(comments) ? comments : [])
      .filter((c) => c && String(c.text || '').trim())
      .slice(0, 20)
      .map((c) => ({
        user: String(c.user || '网友').slice(0, 40),
        text: String(c.text || '').trim().slice(0, 400),
        digg_count: Math.max(0, Number(c.digg_count || 0)),
        is_author: Boolean(c.is_author),
      }));
    const now = new Date().toISOString();
    const nextCnt = Math.max(Number(existing.comment_count || 0), Number(commentCount || 0), clean.length);
    db.prepare('UPDATE videos SET comments_json = ?, comment_count = ?, comments_checked_at = ?, updated_at = ? WHERE id = ?')
      .run(JSON.stringify(clean), nextCnt, now, now, Number(id));
    syncFtsVideoById(Number(id));
    return getItemById(id);
  }

  function markCommentsChecked(id) {
    const existing = getItemById(id);
    if (!existing) return null;
    const now = new Date().toISOString();
    db.prepare('UPDATE videos SET comments_checked_at = ?, updated_at = ? WHERE id = ?').run(now, now, Number(id));
    return getItemById(id);
  }

  function batchUpdateItems({ ids = [], action = '', status = '', category = '', mediaDir = '' } = {}) {
    const uniqueIds = [...new Set((Array.isArray(ids) ? ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
    if (!uniqueIds.length) return { ok: true, affected: 0, freed_bytes: 0, ids: [] };

    let affected = 0;
    let freedBytes = 0;
    const touched = [];

    if (action === 'status' && ['inbox', 'todo', 'done', 'trash'].includes(status)) {
      for (const id of uniqueIds) {
        const res = updateItem(id, { status, record_style_learning: false });
        if (res) {
          affected += 1;
          touched.push(id);
        }
      }
    } else if (action === 'category' && String(category || '').trim()) {
      const cat = String(category).trim().slice(0, 32);
      for (const id of uniqueIds) {
        const res = updateItem(id, { category: cat, record_style_learning: false });
        if (res) {
          affected += 1;
          touched.push(id);
        }
      }
    } else if (action === 'release_media') {
      const baseMedia = mediaDir ? path.resolve(mediaDir) : '';
      for (const id of uniqueIds) {
        const cur = getItemById(id);
        if (!cur || !cur.local_video_path) continue;
        if (cur.is_demo) continue;
        if (baseMedia) {
          const rel = String(cur.local_video_path).replace(/^\/api\/media\//, '').replace(/^\/+/, '');
          const abs = path.resolve(baseMedia, rel);
          const checkRel = path.relative(baseMedia, abs);
          if (checkRel && !checkRel.startsWith('..') && !path.isAbsolute(checkRel) && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
            try {
              freedBytes += fs.statSync(abs).size || 0;
              fs.unlinkSync(abs);
            } catch {}
          }
        }
        setLocalVideoPath(id, '');
        affected += 1;
        touched.push(id);
      }
    } else if (action === 'to_benchmark') {
      const moved = setVideoWorkspaceScope(uniqueIds, 'benchmark', { deconstruct_status: 'queued_next' });
      affected = moved.length;
      touched.push(...moved.map((m) => m.id));
    } else if (action === 'delete') {
      const baseMedia = mediaDir ? path.resolve(mediaDir) : '';
      for (const id of uniqueIds) {
        const cur = getItemById(id);
        if (!cur) continue;
        if (!cur.is_demo && baseMedia && cur.local_video_path) {
          const rel = String(cur.local_video_path).replace(/^\/api\/media\//, '').replace(/^\/+/, '');
          const abs = path.resolve(baseMedia, rel);
          const checkRel = path.relative(baseMedia, abs);
          if (checkRel && !checkRel.startsWith('..') && !path.isAbsolute(checkRel) && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
            try {
              freedBytes += fs.statSync(abs).size || 0;
              fs.unlinkSync(abs);
            } catch {}
          }
        }
        if (deleteItem(id)) {
          affected += 1;
          touched.push(id);
        }
      }
    }

    return { ok: true, action, affected, freed_bytes: freedBytes, ids: touched };
  }

  function getSetting(key, fallback = null) {
    const row = db.prepare('SELECT value_json FROM app_settings WHERE key = ?').get(String(key));
    return row ? safeJsonParse(row.value_json, fallback) : fallback;
  }

  function setSetting(key, value) {
    db.prepare('INSERT OR REPLACE INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)')
      .run(String(key), JSON.stringify(value), new Date().toISOString());
    return value;
  }

  function getKnownVideoKeys(platform = '') {
    const p = String(platform || '').trim();
    const penetratedRows = p
      ? db.prepare('SELECT video_key, penetration_level FROM videos WHERE is_demo = 0 AND platform = ?').all(p)
      : db.prepare('SELECT video_key, penetration_level FROM videos WHERE is_demo = 0').all();
    const coldRows = p
      ? db.prepare('SELECT video_key, source_list FROM cold_archive WHERE platform = ?').all(p)
      : db.prepare('SELECT video_key, source_list FROM cold_archive').all();
    const coldSources = new Map();
    for (const r of coldRows) {
      coldSources.set(r.video_key, r.source_list || '收藏');
    }
    return {
      penetrated: new Set(penetratedRows.map((r) => r.video_key)),
      l1Failed: new Set(penetratedRows.filter((r) => r.penetration_level === 'L1').map((r) => r.video_key)),
      cold: new Set(coldRows.map((r) => r.video_key)),
      coldSources,
    };
  }

  function findKnownVideoUrlsByAuthor(nickname, platform = 'douyin', limit = 3) {
    const nick = String(nickname || '').trim();
    if (!nick) return [];
    const plat = String(platform || 'douyin').trim().toLowerCase();
    const maxN = Math.max(1, Math.min(10, Number(limit) || 3));
    const seen = new Set();
    const out = [];

    const vRows = db
      .prepare("SELECT url FROM videos WHERE is_demo = 0 AND platform = ? AND lower(author) = lower(?) AND url != '' ORDER BY id DESC LIMIT ?")
      .all(plat, nick, maxN * 2);
    for (const r of vRows) {
      const u = String(r.url || '').trim();
      if (u && !seen.has(u)) {
        seen.add(u);
        out.push(u);
        if (out.length >= maxN) return out;
      }
    }

    const cRows = db
      .prepare("SELECT url FROM cold_archive WHERE platform = ? AND lower(author) = lower(?) AND url != '' ORDER BY rowid DESC LIMIT ?")
      .all(plat, nick, maxN * 2);
    for (const r of cRows) {
      const u = String(r.url || '').trim();
      if (u && !seen.has(u)) {
        seen.add(u);
        out.push(u);
        if (out.length >= maxN) return out;
      }
    }
    return out;
  }

  function getHistoricalScopeCounts(platform = 'douyin') {
    const plat = String(platform || 'douyin').trim().toLowerCase();
    const favKeys = new Set();
    const likeKeys = new Set();
    const vRows = db.prepare('SELECT video_key, source_list FROM videos WHERE is_demo = 0 AND platform = ?').all(plat);
    const cRows = db.prepare('SELECT video_key, source_list FROM cold_archive WHERE platform = ?').all(plat);
    for (const r of [...vRows, ...cRows]) {
      const src = String(r.source_list || '');
      if (src === '收藏' || src === '赞+藏') favKeys.add(r.video_key);
      if (src === '喜爱' || src === '赞+藏') likeKeys.add(r.video_key);
    }
    return { favorite: favKeys.size, like: likeKeys.size };
  }

  function archiveColdItems(items = []) {
    if (!Array.isArray(items) || !items.length) return 0;
    const now = new Date().toISOString();
    const stmt = db.prepare(`
      INSERT OR REPLACE INTO cold_archive (
        video_key, platform, video_id, title, author, url, source_list,
        digg_count, comment_count, value_score, published_at, seen_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    let count = 0;
    db.exec('BEGIN');
    try {
      for (const it of items) {
        if (!it?.video_key) continue;
        stmt.run(
          it.video_key,
          it.platform || 'douyin',
          String(it.video_id || ''),
          String(it.title || '').slice(0, 180),
          String(it.author || '').slice(0, 80),
          String(it.url || ''),
          String(it.source_list || '收藏'),
          Number(it.digg_count || 0),
          Number(it.comment_count || 0),
          Number(it.value_score || 0),
          String(it.published_at || ''),
          now
        );
        count += 1;
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return count;
  }

  function getColdArchiveCount(platform = '') {
    const p = String(platform || '').trim();
    const row = p
      ? db.prepare('SELECT COUNT(*) AS cnt FROM cold_archive WHERE platform = ?').get(p)
      : db.prepare('SELECT COUNT(*) AS cnt FROM cold_archive').get();
    return Number(row?.cnt || 0);
  }

  function updatePlatformAccount(platform, patch = {}) {
    const id = String(platform || '').trim().toLowerCase();
    if (!id) return null;
    const now = new Date().toISOString();
    db.prepare(`
      INSERT OR IGNORE INTO platform_accounts (platform, display_name, connected, account_label, schedule_cron, schedule_enabled, updated_at)
      VALUES (?, ?, 0, '', '0 23 * * *', 0, ?)
    `).run(id, patch.display_name || id, now);
    const cur = db.prepare('SELECT * FROM platform_accounts WHERE platform = ?').get(id);
    const next = {
      display_name: patch.display_name || cur.display_name,
      connected: patch.connected !== undefined ? (patch.connected ? 1 : 0) : cur.connected,
      account_label: patch.account_label !== undefined ? String(patch.account_label) : cur.account_label,
      last_sync_at: patch.last_sync_at !== undefined ? String(patch.last_sync_at) : cur.last_sync_at,
      last_sync_status: patch.last_sync_status !== undefined ? String(patch.last_sync_status) : cur.last_sync_status,
      last_sync_message: patch.last_sync_message !== undefined ? String(patch.last_sync_message).slice(0, 240) : cur.last_sync_message,
    };
    db.prepare(`
      UPDATE platform_accounts
      SET display_name = ?, connected = ?, account_label = ?, last_sync_at = ?, last_sync_status = ?, last_sync_message = ?, updated_at = ?
      WHERE platform = ?
    `).run(next.display_name, next.connected, next.account_label, next.last_sync_at, next.last_sync_status, next.last_sync_message, now, id);
    return {
      ...db.prepare('SELECT * FROM platform_accounts WHERE platform = ?').get(id),
      connected: Boolean(next.connected),
    };
  }

  function getPlatforms() {
    return db.prepare('SELECT * FROM platform_accounts ORDER BY platform ASC').all().map((r) => ({
      ...r,
      connected: Boolean(r.connected),
      schedule_enabled: Boolean(r.schedule_enabled),
    }));
  }

  function listFollowedCreators(role = 'follow') {
    const targetRole = String(role || 'follow').trim().toLowerCase();
    const creators =
      targetRole === 'all'
        ? db.prepare('SELECT * FROM followed_creators ORDER BY id DESC').all()
        : targetRole === 'benchmark'
          ? db.prepare("SELECT * FROM followed_creators WHERE role = 'benchmark' ORDER BY id DESC").all()
          : db.prepare("SELECT * FROM followed_creators WHERE COALESCE(role, 'follow') = 'follow' ORDER BY id DESC").all();
    const allVideos = db.prepare(selectJoinedBase).all().map(hydrateRow).filter((v) => v.status !== 'trash' && !v.is_demo);
    return creators.map((c) => {
      const cRole = c.role === 'benchmark' ? 'benchmark' : 'follow';
      const scopedVideos = allVideos.filter((v) =>
        cRole === 'benchmark' ? v.workspace_scope === 'benchmark' : v.workspace_scope !== 'benchmark'
      );
      const matched = scopedVideos.filter((v) =>
        (c.sec_uid && v.author_sec_uid && v.author_sec_uid === c.sec_uid) ||
        (c.nickname && v.author && v.author.toLowerCase() === c.nickname.toLowerCase() && (!c.platform || v.platform === c.platform))
      );
      matched.sort((a, b) => (b.published_at || b.collected_at || '').localeCompare(a.published_at || a.collected_at || '') || b.id - a.id);
      return {
        ...c,
        role: cRole,
        niche: c.niche || '',
        benchmark_schedule: c.benchmark_schedule === 'now' ? 'now' : 'next',
        benchmark_note: c.benchmark_note || '',
        history_days: Number(c.history_days || 365),
        initial_completed: Boolean(c.initial_completed),
        video_count: matched.length,
        deconstructed_count: matched.filter((m) => m.deconstruct_status === 'done').length,
        queued_count: matched.filter((m) => m.deconstruct_status === 'queued_now' || m.deconstruct_status === 'queued_next').length,
        latest_published_at: matched[0]?.published_at || matched[0]?.collected_at || '',
        sample_cover: matched[0]?.cover_url || '',
        avatar_url: c.avatar_url || matched.find((m) => m.author_avatar)?.author_avatar || '',
      };
    });
  }

  function upsertFollowedCreator(input = {}) {
    const platform = String(input.platform || 'douyin').trim().toLowerCase();
    const secUid = String(input.sec_uid || input.author_sec_uid || '').trim();
    const nickname = String(input.nickname || input.author || '').trim();
    const role = input.role === 'benchmark' ? 'benchmark' : 'follow';
    const niche = String(input.niche || '').trim().slice(0, 48);
    const benchmarkSchedule = input.benchmark_schedule === 'now' ? 'now' : 'next';
    const benchmarkNote = String(input.benchmark_note || '').trim().slice(0, 300);
    const defaultProfile =
      secUid && platform === 'douyin'
        ? `https://www.douyin.com/user/${secUid}`
        : secUid && platform === 'bilibili'
          ? `https://space.bilibili.com/${secUid}`
          : secUid && platform === 'xiaohongshu'
            ? `https://www.xiaohongshu.com/user/profile/${secUid}`
            : secUid && platform === 'kuaishou'
              ? `https://www.kuaishou.com/profile/${secUid}`
              : secUid && platform === 'youtube'
                ? (secUid.startsWith('@') ? `https://www.youtube.com/${secUid}` : `https://www.youtube.com/channel/${secUid}`)
                : '';
    const profileUrl = String(input.profile_url || defaultProfile).trim();
    if (!nickname && !secUid && !profileUrl) return null;

    const now = new Date().toISOString();
    let existing = null;
    if (secUid) {
      existing = db.prepare('SELECT * FROM followed_creators WHERE platform = ? AND sec_uid = ?').get(platform, secUid);
    }
    if (!existing && nickname) {
      existing = db.prepare('SELECT * FROM followed_creators WHERE platform = ? AND lower(nickname) = lower(?)').get(platform, nickname);
    }
    if (!existing && profileUrl) {
      existing = db.prepare('SELECT * FROM followed_creators WHERE platform = ? AND profile_url = ?').get(platform, profileUrl);
    }

    // Backfill sec_uid / avatar from existing videos if missing
    let resolvedSec = secUid || existing?.sec_uid || '';
    let resolvedAvatar = String(input.avatar_url || existing?.avatar_url || '').trim();
    let resolvedNick = nickname || existing?.nickname || (resolvedSec ? `博主_${resolvedSec.slice(-6)}` : (role === 'benchmark' ? '对标博主' : '重点关注博主'));
    if ((!resolvedSec || !resolvedAvatar) && resolvedNick) {
      const sample = db.prepare("SELECT author_sec_uid, author_avatar FROM videos WHERE platform = ? AND lower(author) = lower(?) AND (author_sec_uid != '' OR author_avatar != '') LIMIT 1").get(platform, resolvedNick);
      if (sample) {
        if (!resolvedSec && sample.author_sec_uid) resolvedSec = sample.author_sec_uid;
        if (!resolvedAvatar && sample.author_avatar) resolvedAvatar = sample.author_avatar;
      }
    }
    const finalProfile = profileUrl || existing?.profile_url || defaultProfile;
    const finalRole = input.role ? role : (existing?.role === 'benchmark' ? 'benchmark' : 'follow');
    const migrateExisting = input.migrate_existing_videos !== undefined ? Boolean(input.migrate_existing_videos) : (finalRole === 'benchmark');
    const defaultQueuedStatus = benchmarkSchedule === 'now' ? 'queued_now' : 'queued_next';

    let targetId = 0;
    if (existing) {
      db.prepare(`
        UPDATE followed_creators
        SET sec_uid = ?, nickname = ?, avatar_url = ?, profile_url = ?, signature = ?, follower_count = ?,
            initial_top_n = ?, history_days = ?, recent_hours = ?, role = ?, niche = ?, benchmark_schedule = ?, benchmark_note = ?, updated_at = ?
        WHERE id = ?
      `).run(
        resolvedSec,
        resolvedNick,
        resolvedAvatar,
        finalProfile,
        String(input.signature ?? existing.signature ?? '').slice(0, 200),
        Math.max(Number(input.follower_count || 0), Number(existing.follower_count || 0)),
        Math.max(1, Math.min(50, Number(input.initial_top_n ?? existing.initial_top_n) || 15)),
        Math.max(30, Math.min(1825, Number(input.history_days ?? existing.history_days) || 365)),
        Math.max(12, Math.min(336, Number(input.recent_hours ?? existing.recent_hours) || 48)),
        finalRole,
        niche || existing.niche || '',
        input.benchmark_schedule ? benchmarkSchedule : (existing.benchmark_schedule || 'next'),
        input.benchmark_note !== undefined ? benchmarkNote : (existing.benchmark_note || ''),
        now,
        existing.id
      );
      targetId = existing.id;
    } else {
      const info = db.prepare(`
        INSERT INTO followed_creators (
          platform, sec_uid, nickname, avatar_url, profile_url, signature, follower_count,
          initial_top_n, history_days, recent_hours, role, niche, benchmark_schedule, benchmark_note,
          initial_completed, last_sync_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', ?, ?)
      `).run(
        platform,
        resolvedSec,
        resolvedNick,
        resolvedAvatar,
        finalProfile,
        String(input.signature || '').slice(0, 200),
        Number(input.follower_count || 0),
        Math.max(1, Math.min(50, Number(input.initial_top_n) || 15)),
        Math.max(30, Math.min(1825, Number(input.history_days) || 365)),
        Math.max(12, Math.min(336, Number(input.recent_hours) || 48)),
        finalRole,
        niche,
        benchmarkSchedule,
        benchmarkNote,
        now,
        now
      );
      targetId = Number(info.lastInsertRowid);
    }

    // Enforce strict domain isolation when setting creator role!
    if (finalRole === 'benchmark') {
      if (migrateExisting) {
        if (resolvedSec) {
          db.prepare(`
            UPDATE videos
            SET workspace_scope = 'benchmark', creator_zone = 0,
                benchmark_niche = CASE WHEN ? != '' THEN ? ELSE benchmark_niche END,
                deconstruct_status = CASE WHEN deconstruct_status = 'none' THEN ? ELSE deconstruct_status END,
                updated_at = ?
            WHERE is_demo = 0 AND platform = ? AND author_sec_uid = ?
          `).run(niche, niche, defaultQueuedStatus, now, platform, resolvedSec);
        }
        if (resolvedNick) {
          db.prepare(`
            UPDATE videos
            SET workspace_scope = 'benchmark', creator_zone = 0,
                benchmark_niche = CASE WHEN ? != '' THEN ? ELSE benchmark_niche END,
                deconstruct_status = CASE WHEN deconstruct_status = 'none' THEN ? ELSE deconstruct_status END,
                updated_at = ?
            WHERE is_demo = 0 AND platform = ? AND lower(author) = lower(?)
          `).run(niche, niche, defaultQueuedStatus, now, platform, resolvedNick);
        }
      }
      reconcileCreatorZoneFlags();
      syncCatalogIndex();
    } else {
      // Only mark vault videos for VIP Creator Zone
      if (resolvedSec) {
        db.prepare("UPDATE videos SET creator_zone = 1 WHERE workspace_scope != 'benchmark' AND platform = ? AND author_sec_uid = ?").run(platform, resolvedSec);
      }
      if (resolvedNick) {
        db.prepare("UPDATE videos SET creator_zone = 1 WHERE workspace_scope != 'benchmark' AND platform = ? AND lower(author) = lower(?)").run(platform, resolvedNick);
      }
    }

    return listFollowedCreators('all').find((c) => c.id === targetId) || null;
  }

  function reconcileCreatorZoneFlags() {
    const activeCreators = db.prepare("SELECT sec_uid, nickname FROM followed_creators WHERE COALESCE(role, 'follow') = 'follow'").all();
    const secSet = new Set(activeCreators.map((c) => String(c.sec_uid || '').trim()).filter(Boolean));
    const nickSet = new Set(activeCreators.map((c) => String(c.nickname || '').trim().toLowerCase()).filter(Boolean));
    // Benchmark videos NEVER belong in Creator Zone
    db.prepare("UPDATE videos SET creator_zone = 0 WHERE workspace_scope = 'benchmark' AND creator_zone = 1").run();
    const flagged = db.prepare("SELECT id, author, author_sec_uid FROM videos WHERE creator_zone = 1 AND workspace_scope != 'benchmark'").all();
    const clearStmt = db.prepare('UPDATE videos SET creator_zone = 0 WHERE id = ?');
    for (const row of flagged) {
      const keep =
        (row.author_sec_uid && secSet.has(String(row.author_sec_uid).trim())) ||
        (row.author && nickSet.has(String(row.author).trim().toLowerCase()));
      if (!keep) clearStmt.run(row.id);
    }
  }

  function removeFollowedCreator(id, opts = {}) {
    const existing = db.prepare('SELECT * FROM followed_creators WHERE id = ?').get(Number(id));
    if (!existing) return false;
    const deleted = db.prepare('DELETE FROM followed_creators WHERE id = ?').run(Number(id)).changes > 0;
    if (deleted) {
      if (existing.role === 'benchmark' && opts.restoreVideosToVault) {
        const now = new Date().toISOString();
        if (existing.sec_uid) {
          db.prepare("UPDATE videos SET workspace_scope = 'vault', updated_at = ? WHERE platform = ? AND author_sec_uid = ?")
            .run(now, existing.platform, existing.sec_uid);
        }
        if (existing.nickname) {
          db.prepare("UPDATE videos SET workspace_scope = 'vault', updated_at = ? WHERE platform = ? AND lower(author) = lower(?)")
            .run(now, existing.platform, existing.nickname);
        }
      }
      reconcileCreatorZoneFlags();
      syncCatalogIndex();
    }
    return deleted;
  }

  function setVideoWorkspaceScope(ids, scope = 'benchmark', opts = {}) {
    const idList = (Array.isArray(ids) ? ids : [ids]).map(Number).filter((n) => Number.isInteger(n) && n > 0);
    if (!idList.length) return [];
    const targetScope = scope === 'benchmark' ? 'benchmark' : 'vault';
    const now = new Date().toISOString();
    const niche = String(opts.benchmark_niche || '').trim().slice(0, 48);
    const note = opts.benchmark_note !== undefined ? String(opts.benchmark_note).trim().slice(0, 400) : undefined;
    const decStatus = ['none', 'queued_next', 'queued_now', 'running', 'done'].includes(String(opts.deconstruct_status || ''))
      ? String(opts.deconstruct_status)
      : targetScope === 'benchmark'
        ? 'queued_next'
        : 'none';

    const updated = [];
    for (const id of idList) {
      const cur = getItemById(id);
      if (!cur || cur.is_demo) continue;
      const finalStatus =
        targetScope === 'benchmark'
          ? (cur.deconstruct_status === 'done' && !opts.force_requeue ? 'done' : decStatus)
          : cur.deconstruct_status;
      db.prepare(`
        UPDATE videos
        SET workspace_scope = ?,
            creator_zone = CASE WHEN ? = 'benchmark' THEN 0 ELSE creator_zone END,
            deconstruct_status = ?,
            benchmark_niche = CASE WHEN ? != '' THEN ? ELSE benchmark_niche END,
            benchmark_note = CASE WHEN ? IS NOT NULL THEN ? ELSE benchmark_note END,
            updated_at = ?
        WHERE id = ?
      `).run(
        targetScope,
        targetScope,
        finalStatus,
        niche,
        niche,
        note !== undefined ? note : null,
        note !== undefined ? note : '',
        now,
        id
      );
      const next = getItemById(id);
      if (next) updated.push(next);
    }
    reconcileCreatorZoneFlags();
    syncCatalogIndex();
    return updated;
  }

  function saveVideoDeconstruct(id, deconstructInput, opts = {}) {
    const cur = getItemById(id);
    if (!cur) return null;
    const clean = normalizeDeconstruct(deconstructInput);
    const now = new Date().toISOString();
    const status = ['none', 'queued_next', 'queued_now', 'running', 'done'].includes(String(opts.status || ''))
      ? String(opts.status)
      : clean
        ? 'done'
        : cur.deconstruct_status || 'queued_now';
    const nextNiche = opts.benchmark_niche !== undefined ? String(opts.benchmark_niche).trim().slice(0, 48) : cur.benchmark_niche;
    const nextNote = opts.benchmark_note !== undefined ? String(opts.benchmark_note).trim().slice(0, 500) : cur.benchmark_note;
    db.prepare(`
      UPDATE videos
      SET workspace_scope = 'benchmark',
          creator_zone = 0,
          deconstruct_status = ?,
          deconstruct_json = ?,
          benchmark_niche = ?,
          benchmark_note = ?,
          updated_at = ?
      WHERE id = ?
    `).run(
      status,
      clean ? JSON.stringify(clean) : (cur.deconstruct ? JSON.stringify(cur.deconstruct) : '{}'),
      nextNiche,
      nextNote,
      now,
      Number(id)
    );
    if (status === 'done') {
      db.prepare(`
        UPDATE compound_tasks
        SET status = 'done', progress_text = '深度爆款拆解完成', result_summary = ?, updated_at = ?
        WHERE (target_id = ? AND target_type = 'video') OR (video_key != '' AND video_key = ?)
      `).run(clean?.hook_type ? `${clean.hook_type} · ${clean.hook_line || ''}`.slice(0, 120) : '已完成爆款拆解', now, Number(id), cur.video_key);
    }
    syncCatalogIndex();
    return getItemById(id);
  }

  function listCompoundTasks(filters = {}) {
    let rows = db.prepare('SELECT * FROM compound_tasks ORDER BY id DESC LIMIT 120').all();
    if (filters.status && filters.status !== 'all') {
      rows = rows.filter((r) => r.status === filters.status);
    }
    if (filters.mode && filters.mode !== 'all') {
      rows = rows.filter((r) => r.mode === filters.mode);
    }
    return rows;
  }

  function enqueueCompoundTask(input = {}) {
    const now = new Date().toISOString();
    const targetType = ['creator', 'video', 'url'].includes(String(input.target_type || '')) ? String(input.target_type) : 'video';
    const mode = input.mode === 'now' ? 'now' : 'next';
    const targetId = Number(input.target_id || 0);
    const videoKey = String(input.video_key || '').trim();
    const platform = String(input.platform || 'douyin').trim().toLowerCase();
    const title = String(input.title || '').trim().slice(0, 140);
    const url = String(input.url || '').trim().slice(0, 500);
    const author = String(input.author || '').trim().slice(0, 64);

    // Avoid duplicate pending/running task for the exact same target
    let existing = null;
    if (targetId > 0) {
      existing = db
        .prepare("SELECT * FROM compound_tasks WHERE target_type = ? AND target_id = ? AND status IN ('pending', 'running') ORDER BY id DESC LIMIT 1")
        .get(targetType, targetId);
    } else if (url) {
      existing = db
        .prepare("SELECT * FROM compound_tasks WHERE target_type = ? AND url = ? AND status IN ('pending', 'running') ORDER BY id DESC LIMIT 1")
        .get(targetType, url);
    }

    if (existing) {
      db.prepare('UPDATE compound_tasks SET mode = ?, progress_text = ?, updated_at = ? WHERE id = ?').run(
        mode,
        mode === 'now' ? '已提升为立即拆解优先任务' : '已排入下次穿透一起拆解',
        now,
        existing.id
      );
      return db.prepare('SELECT * FROM compound_tasks WHERE id = ?').get(existing.id);
    }

    const info = db
      .prepare(`
        INSERT INTO compound_tasks (
          target_type, target_id, video_key, platform, title, url, author,
          mode, status, progress_text, result_summary, error_detail, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, '', '', ?, ?)
      `)
      .run(
        targetType,
        targetId,
        videoKey,
        platform,
        title,
        url,
        author,
        mode,
        mode === 'now' ? '准备立即一键拆解...' : '已排入下次穿透顺便拆解',
        now,
        now
      );
    return db.prepare('SELECT * FROM compound_tasks WHERE id = ?').get(Number(info.lastInsertRowid));
  }

  function updateCompoundTask(id, patch = {}) {
    const cur = db.prepare('SELECT * FROM compound_tasks WHERE id = ?').get(Number(id));
    if (!cur) return null;
    const now = new Date().toISOString();
    const status = ['pending', 'running', 'done', 'failed'].includes(String(patch.status || '')) ? String(patch.status) : cur.status;
    const mode = ['now', 'next'].includes(String(patch.mode || '')) ? String(patch.mode) : cur.mode;
    db.prepare(`
      UPDATE compound_tasks
      SET mode = ?, status = ?, progress_text = ?, result_summary = ?, error_detail = ?, target_id = ?, video_key = ?, updated_at = ?
      WHERE id = ?
    `).run(
      mode,
      status,
      patch.progress_text !== undefined ? String(patch.progress_text).slice(0, 200) : cur.progress_text,
      patch.result_summary !== undefined ? String(patch.result_summary).slice(0, 280) : cur.result_summary,
      patch.error_detail !== undefined ? String(patch.error_detail).slice(0, 320) : cur.error_detail,
      patch.target_id !== undefined ? Number(patch.target_id) : cur.target_id,
      patch.video_key !== undefined ? String(patch.video_key) : cur.video_key,
      now,
      Number(id)
    );
    return db.prepare('SELECT * FROM compound_tasks WHERE id = ?').get(Number(id));
  }

  function deleteCompoundTask(id) {
    return db.prepare('DELETE FROM compound_tasks WHERE id = ?').run(Number(id)).changes > 0;
  }

  function getCreatorPersona() {
    const saved = getSetting('creator_persona', {}) || {};
    return {
      account_name: String(saved.account_name || ''),
      niche: String(saved.niche || ''),
      audience: String(saved.audience || ''),
      tone: String(saved.tone || ''),
      signature_cta: String(saved.signature_cta || ''),
      custom_rules: String(saved.custom_rules || ''),
    };
  }

  function saveCreatorPersona(input = {}) {
    const clean = {
      account_name: String(input.account_name || '').trim().slice(0, 60),
      niche: String(input.niche || '').trim().slice(0, 80),
      audience: String(input.audience || '').trim().slice(0, 120),
      tone: String(input.tone || '').trim().slice(0, 120),
      signature_cta: String(input.signature_cta || '').trim().slice(0, 160),
      custom_rules: String(input.custom_rules || '').trim().slice(0, 500),
    };
    return setSetting('creator_persona', clean);
  }

  function getCompoundStudioOverview(filters = {}) {
    const creators = listFollowedCreators('benchmark');
    const items = listItems({ ...filters, workspace_scope: 'benchmark', status: 'all' });
    const allBenchItems = listItems({ workspace_scope: 'benchmark', status: 'all' });
    const tasks = listCompoundTasks();

    const hooksLibrary = [];
    const commentTopicsPool = [];
    for (const it of allBenchItems) {
      if (it.deconstruct?.hook_line || it.deconstruct?.hook_type) {
        hooksLibrary.push({
          video_id: it.id,
          title: it.title,
          author: it.author,
          platform: it.platform,
          hook_type: it.deconstruct.hook_type || '强钩子',
          hook_line: it.deconstruct.hook_line || it.tldr || it.title,
          hook_why: it.deconstruct.hook_why || '',
          digg_count: it.digg_count,
          cover_url: it.cover_url,
        });
      }
      if (Array.isArray(it.deconstruct?.comment_topics)) {
        for (const topic of it.deconstruct.comment_topics) {
          commentTopicsPool.push({
            video_id: it.id,
            video_title: it.title,
            author: it.author,
            platform: it.platform,
            topic,
          });
        }
      }
    }

    const hookTypeCounts = {};
    for (const h of hooksLibrary) {
      hookTypeCounts[h.hook_type] = (hookTypeCounts[h.hook_type] || 0) + 1;
    }

    return {
      creators,
      items,
      tasks,
      hooks_library: hooksLibrary,
      hook_type_counts: hookTypeCounts,
      comment_topics_pool: commentTopicsPool,
      persona: getCreatorPersona(),
      stats: {
        creators_count: creators.length,
        videos_count: allBenchItems.length,
        deconstructed_count: allBenchItems.filter((x) => x.deconstruct_status === 'done').length,
        queued_now_count: allBenchItems.filter((x) => x.deconstruct_status === 'queued_now' || x.deconstruct_status === 'running').length,
        queued_next_count: allBenchItems.filter((x) => x.deconstruct_status === 'queued_next').length,
        pending_tasks_count: tasks.filter((t) => t.status === 'pending' || t.status === 'running').length,
      },
    };
  }

  function markCreatorSynced(id, initialCompleted = true) {
    const now = new Date().toISOString();
    db.prepare('UPDATE followed_creators SET initial_completed = CASE WHEN ? = 1 THEN 1 ELSE initial_completed END, last_sync_at = ?, updated_at = ? WHERE id = ?')
      .run(initialCompleted ? 1 : 0, now, now, Number(id));
  }

  function listCreatorZoneItems(filters = {}) {
    const creators = listFollowedCreators('follow');
    const creatorId = Number(filters.creator_id || 0);
    const targetCreators = creatorId > 0 ? creators.filter((c) => c.id === creatorId) : creators;
    if (targetCreators.length === 0) {
      return { creators, items: [], total: 0 };
    }
    const secSet = new Set(targetCreators.map((c) => c.sec_uid).filter(Boolean));
    const nickSet = new Set(targetCreators.map((c) => c.nickname.toLowerCase()).filter(Boolean));

    const all = db
      .prepare(selectJoinedBase)
      .all()
      .map(hydrateRow)
      .filter((v) => v.status !== 'trash' && !v.is_demo && v.workspace_scope !== 'benchmark');
    const items = all.filter((v) =>
      (v.author_sec_uid && secSet.has(v.author_sec_uid)) ||
      (v.author && nickSet.has(v.author.toLowerCase()))
    );

    // 严格按「左边最新 -> 右边最老」时间轴倒序（published_at DESC, collected_at DESC, id DESC）
    items.sort((a, b) => {
      const da = a.published_at || a.collected_at || '';
      const dbStr = b.published_at || b.collected_at || '';
      return dbStr.localeCompare(da) || b.id - a.id;
    });
    return { creators, items, total: items.length };
  }

  // ==================== PERSONAL KNOWLEDGE DISTILLERY (永久个人沉淀池) ====================
  function sanitizeDistilleryFileName(id, title) {
    const clean = String(title || 'untitled')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
      .replace(/\s+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48);
    return `${String(id).padStart(4, '0')}-${clean || 'note'}.md`;
  }

  function normalizeSourceVideos(rawList) {
    if (!Array.isArray(rawList)) return [];
    const seen = new Set();
    const out = [];
    for (const entry of rawList) {
      if (!entry || typeof entry !== 'object') continue;
      const videoId = Number(entry.video_id || 0);
      const videoKey = String(entry.video_key || '').trim();
      const dedupeKey = videoKey || (videoId > 0 ? `id:${videoId}` : String(entry.title || '').trim());
      if (!dedupeKey || seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      out.push({
        video_id: videoId,
        video_key: videoKey,
        title: String(entry.title || '').trim().slice(0, 140),
        author: String(entry.author || '').trim().slice(0, 80),
        platform: String(entry.platform || 'douyin').trim().toLowerCase(),
        url: String(entry.url || '').trim(),
        collected_at: String(entry.collected_at || '').trim(),
        released: Boolean(entry.released),
        released_at: String(entry.released_at || '').trim(),
      });
    }
    return out;
  }

  function normalizeSavedFrames(rawList) {
    if (!Array.isArray(rawList)) return [];
    const seen = new Set();
    const out = [];
    for (const f of rawList) {
      if (!f || typeof f !== 'object') continue;
      const src = String(f.src || '').trim();
      if (!src || seen.has(src)) continue;
      seen.add(src);
      out.push({
        id: String(f.id || `fr_${out.length + 1}`).trim(),
        src,
        timestamp: String(f.timestamp || '').trim().slice(0, 16),
        caption: String(f.caption || '').trim().slice(0, 160),
        video_key: String(f.video_key || '').trim(),
        video_title: String(f.video_title || '').trim().slice(0, 140),
      });
    }
    return out.slice(0, 40);
  }

  function buildDistilleryMarkdownFile(note) {
    const maturityLabel =
      note.maturity === 'seed' ? '🌱 萌芽想法' : note.maturity === 'refining' ? '🧪 提炼中' : '💎 已入沉淀池';
    const lines = [
      '---',
      `id: ${note.id}`,
      `slug: "${String(note.slug || '').replace(/"/g, '\\"')}"`,
      `title: "${String(note.title || '').replace(/"/g, '\\"')}"`,
      `category: "${String(note.category || '知识沉淀').replace(/"/g, '\\"')}"`,
      `maturity: "${note.maturity || 'distilled'}"`,
      `tags: [${(note.tags || []).map((t) => `"${String(t).replace(/"/g, '\\"')}"`).join(', ')}]`,
      `pinned: ${note.pinned ? 'true' : 'false'}`,
      `created_at: "${note.created_at || ''}"`,
      `updated_at: "${note.updated_at || ''}"`,
      '---',
      '',
      `# ${note.title}`,
      '',
      `> 状态：${maturityLabel} ｜ 分类：${note.category || '知识沉淀'}${note.tags?.length ? ` ｜ 标签：${note.tags.map((t) => `#${t}`).join(' ')}` : ''}`,
      '',
    ];
    if (note.summary) {
      lines.push(`**核心结论**：${note.summary}`, '');
    }
    lines.push(String(note.content_md || '').trim() || '（暂无正文）', '');
    if (Array.isArray(note.saved_frames) && note.saved_frames.length > 0) {
      lines.push('## 已永久保存的关键帧配图', '');
      for (const fr of note.saved_frames) {
        const relAsset = fr.src.startsWith('/api/distillery-assets/')
          ? `./assets/${fr.src.replace(/^\/api\/distillery-assets\//, '')}`
          : fr.src;
        lines.push(`- [${fr.timestamp || '截图'}] ${fr.caption || fr.video_title || '引用画面'} → \`${relAsset}\``);
      }
      lines.push('');
    }
    if (Array.isArray(note.source_videos) && note.source_videos.length > 0) {
      lines.push('## 关联灵感视频', '');
      for (const sv of note.source_videos) {
        lines.push(
          `- ${sv.title || '未命名视频'}${sv.author ? `（@${sv.author}）` : ''} [${sv.platform || 'douyin'}]${sv.released ? ' · 原视频已释放' : ''}${sv.url ? ` ${sv.url}` : ''}`
        );
      }
      lines.push('');
    }
    return lines.join('\n');
  }

  function removeStaleDistilleryMirrorFiles(noteId, keepFileName = '') {
    try {
      fs.mkdirSync(distilleryDir, { recursive: true });
      const prefix = `${String(noteId).padStart(4, '0')}-`;
      for (const name of fs.readdirSync(distilleryDir)) {
        if (name.startsWith(prefix) && name.endsWith('.md') && name !== keepFileName) {
          try { fs.unlinkSync(path.join(distilleryDir, name)); } catch {}
        }
      }
    } catch {}
  }

  function syncDistilleryMirror(note) {
    if (!note || !note.id) return '';
    try {
      fs.mkdirSync(distilleryDir, { recursive: true });
      const fileName = sanitizeDistilleryFileName(note.id, note.title);
      removeStaleDistilleryMirrorFiles(note.id, fileName);
      const absPath = path.join(distilleryDir, fileName);
      fs.writeFileSync(absPath, buildDistilleryMarkdownFile(note), 'utf8');
      return absPath;
    } catch {
      return '';
    }
  }

  function hydrateDistilledNote(row) {
    if (!row) return null;
    const rawSources = normalizeSourceVideos(safeJsonParse(row.source_videos_json, []));
    const savedFrames = normalizeSavedFrames(safeJsonParse(row.saved_frames_json, []));
    const tags = safeJsonParse(row.tags_json, []);
    // Enrich source videos with live existence & local video cache availability (without mutating persisted JSON)
    const enrichedSources = rawSources.map((sv) => {
      let live = null;
      if (sv.video_key) {
        live = db.prepare('SELECT id, title, local_video_path, workspace_scope FROM videos WHERE video_key = ?').get(sv.video_key);
      }
      if (!live && sv.video_id > 0) {
        live = db.prepare('SELECT id, title, local_video_path, workspace_scope FROM videos WHERE id = ?').get(sv.video_id);
      }
      return {
        ...sv,
        video_id: live ? Number(live.id) : sv.video_id,
        still_exists: Boolean(live),
        has_local_video: Boolean(live?.local_video_path),
        released: live ? false : true,
      };
    });

    const mdFile = path.join(distilleryDir, sanitizeDistilleryFileName(row.id, row.title));
    return {
      id: Number(row.id),
      slug: row.slug || '',
      title: row.title || '未命名沉淀笔记',
      summary: row.summary || '',
      content_md: row.content_md || '',
      category: row.category || '知识沉淀',
      tags: Array.isArray(tags) ? tags : [],
      maturity: ['seed', 'refining', 'distilled'].includes(row.maturity) ? row.maturity : 'distilled',
      pinned: Boolean(row.pinned),
      source_videos: enrichedSources,
      saved_frames: savedFrames,
      markdown_path: mdFile,
      word_count: String(row.content_md || '').replace(/\s+/g, '').length,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  function markSourceVideoReleasedInNotes(videoId, videoKey) {
    const rows = db.prepare('SELECT * FROM distilled_notes').all();
    const now = new Date().toISOString();
    let affected = 0;
    for (const row of rows) {
      const sources = normalizeSourceVideos(safeJsonParse(row.source_videos_json, []));
      let changed = false;
      const next = sources.map((sv) => {
        if ((videoKey && sv.video_key === videoKey) || (videoId > 0 && sv.video_id === videoId)) {
          changed = true;
          return { ...sv, released: true, released_at: now };
        }
        return sv;
      });
      if (changed) {
        db.prepare('UPDATE distilled_notes SET source_videos_json = ? WHERE id = ?')
          .run(JSON.stringify(next), Number(row.id));
        const hydrated = getDistilledNoteById(row.id);
        if (hydrated) syncDistilleryMirror(hydrated);
        affected += 1;
      }
    }
    return affected;
  }

  function getDistilledNoteById(id) {
    const row = db.prepare('SELECT * FROM distilled_notes WHERE id = ?').get(Number(id));
    return hydrateDistilledNote(row);
  }

  function listDistilledNotes(filters = {}) {
    let notes = db
      .prepare('SELECT * FROM distilled_notes ORDER BY pinned DESC, updated_at DESC, id DESC')
      .all()
      .map(hydrateDistilledNote);

    if (filters.category && filters.category !== 'all') {
      notes = notes.filter((n) => n.category === filters.category);
    }
    if (filters.maturity && filters.maturity !== 'all') {
      notes = notes.filter((n) => n.maturity === filters.maturity);
    }
    if (filters.pinned_only === '1' || filters.pinned_only === true) {
      notes = notes.filter((n) => n.pinned);
    }
    if (filters.video_id || filters.video_key) {
      const vid = Number(filters.video_id || 0);
      const vkey = String(filters.video_key || '').trim();
      notes = notes.filter((n) =>
        n.source_videos.some((sv) => (vkey && sv.video_key === vkey) || (vid > 0 && sv.video_id === vid))
      );
    }
    if (filters.q && String(filters.q).trim()) {
      const tokens = String(filters.q).trim().toLowerCase().split(/\s+/).filter(Boolean);
      const ftsNoteIds = fts.queryNoteIds(tokens);
      if (ftsNoteIds) {
        notes = notes.filter((n) => ftsNoteIds.has(Number(n.id)));
      }
      notes = notes.filter((n) => {
        const hay = [
          n.title,
          n.summary,
          n.content_md,
          n.category,
          ...(n.tags || []),
          ...(n.source_videos || []).map((sv) => `${sv.title} ${sv.author}`),
        ]
          .join(' ')
          .toLowerCase();
        return tokens.every((tk) => hay.includes(tk));
      });
    }
    return notes;
  }

  function createDistilledNote(payload = {}) {
    const now = new Date().toISOString();
    const title = String(payload.title || '').trim().slice(0, 140) || '未命名沉淀笔记';
    const summary = String(payload.summary || '').trim().slice(0, 320);
    const contentMd = String(payload.content_md || '').trim();
    const category = String(payload.category || '').trim().slice(0, 32) || '知识沉淀';
    const tags = Array.isArray(payload.tags)
      ? payload.tags.map((t) => String(t || '').trim()).filter(Boolean).slice(0, 12)
      : String(payload.tags || '')
          .split(/[,，\s#]+/)
          .map((t) => t.trim())
          .filter(Boolean)
          .slice(0, 12);
    const maturity = ['seed', 'refining', 'distilled'].includes(payload.maturity) ? payload.maturity : 'distilled';
    const pinned = payload.pinned ? 1 : 0;
    const sources = normalizeSourceVideos(
      payload.source_videos || (payload.source_video ? [payload.source_video] : [])
    );
    const frames = normalizeSavedFrames(payload.saved_frames || []);
    const slug = `dn-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

    const info = db
      .prepare(
        `INSERT INTO distilled_notes (slug, title, summary, content_md, category, tags_json, maturity, pinned, source_videos_json, saved_frames_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        slug,
        title,
        summary,
        contentMd,
        category,
        JSON.stringify(tags),
        maturity,
        pinned,
        JSON.stringify(sources),
        JSON.stringify(frames),
        now,
        now
      );
    const created = getDistilledNoteById(Number(info.lastInsertRowid));
    if (created) {
      syncFtsNoteById(created.id);
      syncDistilleryMirror(created);
    }
    return created;
  }

  function updateDistilledNote(id, patch = {}) {
    const existingRow = db.prepare('SELECT * FROM distilled_notes WHERE id = ?').get(Number(id));
    if (!existingRow) return null;
    const existing = hydrateDistilledNote(existingRow);
    const now = new Date().toISOString();

    const title = patch.title !== undefined ? String(patch.title || '').trim().slice(0, 140) || existing.title : existing.title;
    const summary = patch.summary !== undefined ? String(patch.summary || '').trim().slice(0, 320) : existing.summary;
    let contentMd = patch.content_md !== undefined ? String(patch.content_md || '') : existing.content_md;
    if (patch.append_md && String(patch.append_md).trim()) {
      contentMd = contentMd.trim()
        ? `${contentMd.trim()}\n\n${String(patch.append_md).trim()}`
        : String(patch.append_md).trim();
    }
    const category = patch.category !== undefined ? String(patch.category || '').trim().slice(0, 32) || '知识沉淀' : existing.category;
    const tags =
      patch.tags !== undefined
        ? Array.isArray(patch.tags)
          ? patch.tags.map((t) => String(t || '').trim()).filter(Boolean).slice(0, 12)
          : String(patch.tags || '')
              .split(/[,，\s#]+/)
              .map((t) => t.trim())
              .filter(Boolean)
              .slice(0, 12)
        : existing.tags;
    const maturity =
      patch.maturity !== undefined && ['seed', 'refining', 'distilled'].includes(patch.maturity)
        ? patch.maturity
        : existing.maturity;
    const pinned = patch.pinned !== undefined ? (patch.pinned ? 1 : 0) : existing.pinned ? 1 : 0;

    let sources = normalizeSourceVideos(safeJsonParse(existingRow.source_videos_json, []));
    if (Array.isArray(patch.source_videos)) {
      sources = normalizeSourceVideos(patch.source_videos);
    } else if (patch.add_source_video) {
      sources = normalizeSourceVideos([...sources, patch.add_source_video]);
    }

    let frames = normalizeSavedFrames(safeJsonParse(existingRow.saved_frames_json, []));
    if (Array.isArray(patch.saved_frames)) {
      frames = normalizeSavedFrames(patch.saved_frames);
    } else if (patch.add_saved_frame) {
      frames = normalizeSavedFrames([...frames, patch.add_saved_frame]);
    }

    db.prepare(
      `UPDATE distilled_notes
       SET title = ?, summary = ?, content_md = ?, category = ?, tags_json = ?, maturity = ?, pinned = ?, source_videos_json = ?, saved_frames_json = ?, updated_at = ?
       WHERE id = ?`
    ).run(
      title,
      summary,
      contentMd,
      category,
      JSON.stringify(tags),
      maturity,
      pinned,
      JSON.stringify(sources),
      JSON.stringify(frames),
      now,
      Number(id)
    );

    const updated = getDistilledNoteById(Number(id));
    if (updated) {
      syncFtsNoteById(updated.id);
      syncDistilleryMirror(updated);
    }
    return updated;
  }

  function deleteDistilledNote(id) {
    const existing = getDistilledNoteById(Number(id));
    if (!existing) return false;
    const ok = db.prepare('DELETE FROM distilled_notes WHERE id = ?').run(Number(id)).changes > 0;
    if (ok) {
      fts.deleteNoteRow(Number(id));
      removeStaleDistilleryMirrorFiles(Number(id), '');
    }
    return ok;
  }

  function getDistilleryStats() {
    const allNotes = listDistilledNotes();
    const catMap = new Map();
    const videoKeys = new Set();
    const videoIds = new Set();
    let releasedSources = 0;
    for (const n of allNotes) {
      catMap.set(n.category, (catMap.get(n.category) || 0) + 1);
      for (const sv of n.source_videos) {
        if (sv.video_key) videoKeys.add(sv.video_key);
        if (sv.video_id > 0) videoIds.add(Number(sv.video_id));
        if (sv.released) releasedSources += 1;
      }
    }
    return {
      total_notes: allNotes.length,
      seed_count: allNotes.filter((n) => n.maturity === 'seed').length,
      refining_count: allNotes.filter((n) => n.maturity === 'refining').length,
      distilled_count: allNotes.filter((n) => n.maturity === 'distilled').length,
      pinned_count: allNotes.filter((n) => n.pinned).length,
      linked_videos_count: Math.max(videoKeys.size, videoIds.size),
      released_sources_count: releasedSources,
      distilled_video_keys: [...videoKeys],
      distilled_video_ids: [...videoIds],
      categories: [...catMap.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
      dir_path: distilleryDir,
    };
  }

  function getStats() {
    const allRows = db.prepare(selectJoinedBase).all().map(hydrateRow);
    // Strict isolation: main vault stats NEVER include benchmark videos!
    const all = allRows.filter((it) => it.workspace_scope !== 'benchmark');
    const benchActive = allRows.filter((it) => it.workspace_scope === 'benchmark' && it.status !== 'trash' && !it.is_demo);
    const benchCreators = listFollowedCreators('benchmark');
    const pendingBenchTasks = db.prepare("SELECT COUNT(*) AS cnt FROM compound_tasks WHERE status IN ('pending', 'running')").get();

    const counts = { all: 0, inbox: 0, todo: 0, done: 0, trash: 0, starred: 0, high_rating: 0, demo: 0 };
    const levels = { L4: 0, L3: 0, L2: 0, L1: 0, L0: 0 };
    const platformMap = new Map();
    const catMap = new Map();
    const authorMap = new Map();
    const tagMap = new Map();
    const dayMap = new Map();

    for (const it of all) {
      if (it.is_demo) counts.demo += 1;
      if (it.status === 'trash') { counts.trash += 1; continue; }
      counts.all += 1;
      if (it.status === 'inbox') counts.inbox += 1;
      else if (it.status === 'todo') counts.todo += 1;
      else if (it.status === 'done') counts.done += 1;
      if (it.starred) counts.starred += 1;
      if (it.rating >= 4) counts.high_rating += 1;

      const lvl = levels[it.penetration_level] !== undefined ? it.penetration_level : 'L1';
      levels[lvl] += 1;

      platformMap.set(it.platform, (platformMap.get(it.platform) || 0) + 1);
      catMap.set(it.category, (catMap.get(it.category) || 0) + 1);
      if (it.author) {
        const a = authorMap.get(it.author) || { name: it.author, platform: it.platform, count: 0, sum: 0, rated: 0 };
        a.count += 1;
        if (it.rating > 0) { a.sum += it.rating; a.rated += 1; }
        authorMap.set(it.author, a);
      }
      for (const t of it.tags) tagMap.set(t, (tagMap.get(t) || 0) + 1);
      if (it.collected_at) dayMap.set(it.collected_at, (dayMap.get(it.collected_at) || 0) + 1);
    }

    const heatmap = [];
    for (let offset = 83; offset >= 0; offset--) {
      const dateStr = getBeijingDateString(new Date(Date.now() - offset * 86400_000));
      heatmap.push({ date: dateStr, count: dayMap.get(dateStr) || 0 });
    }

    return {
      today: getBeijingDateString(),
      counts,
      levels,
      platforms: Object.fromEntries(platformMap.entries()),
      platform_accounts: getPlatforms(),
      categories: [...catMap.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
      authors: [...authorMap.values()].map((a) => ({
        name: a.name,
        platform: a.platform,
        count: a.count,
        avg_rating: a.rated ? Number((a.sum / a.rated).toFixed(1)) : 0,
      })).sort((a, b) => b.count - a.count || b.avg_rating - a.avg_rating).slice(0, 12),
      tags: [...tagMap.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 20),
      heatmap,
      followed_creators: listFollowedCreators('follow'),
      creator_zone_count: listCreatorZoneItems().total,
      compound_stats: {
        creators_count: benchCreators.length,
        videos_count: benchActive.length,
        deconstructed_count: benchActive.filter((x) => x.deconstruct_status === 'done').length,
        queued_now_count: benchActive.filter((x) => x.deconstruct_status === 'queued_now' || x.deconstruct_status === 'running').length,
        queued_next_count: benchActive.filter((x) => x.deconstruct_status === 'queued_next').length,
        pending_tasks_count: Number(pendingBenchTasks?.cnt || 0),
      },
      distillery_stats: getDistilleryStats(),
      recent_logs: db.prepare('SELECT * FROM import_logs ORDER BY id DESC LIMIT 12').all(),
      recent_runs: listPenetrationRuns(10),
    };
  }

  function loadDemoData(appRoot) {
    // Clear any legacy/obsolete demo items first so only the single current real-video showcase demo appears
    db.prepare('DELETE FROM videos WHERE is_demo = 1 AND video_key != ?').run(DEMO_VIDEO_KEY);
    const demoItems = buildShowcaseDemoItems(appRoot);
    const res = importItems(demoItems, 'demo', '载入内置 ClipVault 3.1/3.2 实机口播演示视频（体验后可一键关闭移除）', 1);
    const demoItemId = res.touched_ids?.[0] ?? null;
    const demoItem = demoItemId ? getItemById(demoItemId) : null;
    return { ...res, demo_item_id: demoItemId, demo_item: demoItem };
  }

  function clearDemoData() {
    const demoRows = db.prepare('SELECT id FROM videos WHERE is_demo = 1').all();
    const deletedVideos = db.prepare('DELETE FROM videos WHERE is_demo = 1').run().changes;
    for (const r of demoRows) fts.deleteVideoRow(r.id);
    db.prepare('DELETE FROM penetration_runs WHERE is_demo = 1').run();
    syncCatalogIndex();
    return { deleted: deletedVideos };
  }

  // Ensure style_memory.json, catalog_index.md & platform schedule alignment on boot
  syncPlatformAccountsWithConfig(getConfig());
  getStyleMemory();
  if (!fs.existsSync(catalogIndexPath)) syncCatalogIndex();

  let isClosed = false;
  return {
    db,
    getConfig,
    saveConfig,
    getSetting,
    setSetting,
    getStyleMemory,
    addStyleRule,
    deleteStyleRule,
    deleteStyleExample,
    clearStyleMemory,
    syncCatalogIndex,
    catalogIndexPath,
    styleMemoryMirrorPath,
    getKnownVideoKeys,
    findKnownVideoUrlsByAuthor,
    getHistoricalScopeCounts,
    archiveColdItems,
    getColdArchiveCount,
    updatePlatformAccount,
    previewImport,
    importItems,
    recordPenetrationRun,
    listPenetrationRuns,
    listItems,
    getItemById,
    updateItem,
    setLocalVideoPath,
    updateVideoMediaMeta,
    updateVideoComments,
    markCommentsChecked,
    syncPlatformAccountsWithConfig,
    batchUpdateItems,
    deleteItem,
    ftsEnabled: fts.enabled,
    rebuildFtsIndex: () => fts.rebuildIfNeeded(true),
    getPlatforms,
    listFollowedCreators,
    upsertFollowedCreator,
    removeFollowedCreator,
    markCreatorSynced,
    listCreatorZoneItems,
    setVideoWorkspaceScope,
    saveVideoDeconstruct,
    listCompoundTasks,
    enqueueCompoundTask,
    updateCompoundTask,
    deleteCompoundTask,
    getCreatorPersona,
    saveCreatorPersona,
    getCompoundStudioOverview,
    distilleryDir,
    distilleryAssetsDir,
    listDistilledNotes,
    getDistilledNoteById,
    createDistilledNote,
    updateDistilledNote,
    deleteDistilledNote,
    getDistilleryStats,
    getStats,
    loadDemoData,
    clearDemoData,
    close: () => {
      if (!isClosed) {
        isClosed = true;
        db.close();
      }
    },
  };
}

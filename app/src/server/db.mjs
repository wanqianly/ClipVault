import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getBeijingDateString, computeVideoKey, mergeSourceList, LEGACY_TYPE_MAP } from './parser.mjs';

export const DEFAULT_CONFIG = {
  platforms: ['douyin'],
  scopes: ['favorite', 'like'], // favorite | like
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

function makeDemoFrameSvg(bgA, bgB, badge, ts, title, lines) {
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${bgA}"/>
        <stop offset="100%" stop-color="${bgB}"/>
      </linearGradient>
    </defs>
    <rect width="640" height="360" fill="url(#g)"/>
    <rect x="28" y="28" width="584" height="304" rx="16" fill="rgba(255,255,255,0.08)" stroke="rgba(255,255,255,0.2)" stroke-width="1.5"/>
    <rect x="48" y="48" width="96" height="30" rx="15" fill="rgba(0,0,0,0.55)"/>
    <text x="96" y="68" fill="#FFF" font-family="monospace" font-size="14" font-weight="700" text-anchor="middle">${esc(ts)}</text>
    <rect x="460" y="48" width="132" height="30" rx="15" fill="rgba(255,255,255,0.18)"/>
    <text x="526" y="68" fill="#FFF" font-family="sans-serif" font-size="12" font-weight="600" text-anchor="middle">${esc(badge)}</text>
    <text x="52" y="138" fill="#FFF" font-family="sans-serif" font-size="24" font-weight="700">${esc(title)}</text>
    <text x="52" y="186" fill="rgba(255,255,255,0.86)" font-family="monospace" font-size="15">${esc(lines[0] || '')}</text>
    <text x="52" y="218" fill="rgba(255,255,255,0.82)" font-family="monospace" font-size="15">${esc(lines[1] || '')}</text>
    <text x="52" y="250" fill="rgba(255,255,255,0.75)" font-family="monospace" font-size="14">${esc(lines[2] || '')}</text>
    <text x="52" y="308" fill="rgba(255,255,255,0.45)" font-family="sans-serif" font-size="12">ClipVault 示例关键帧预览 · 真实穿透将展示原视频高清截帧</text>
  </svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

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
      schedule_enabled INTEGER DEFAULT 1,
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

    CREATE INDEX IF NOT EXISTS idx_videos_platform ON videos(platform);
    CREATE INDEX IF NOT EXISTS idx_videos_collected ON videos(collected_at DESC);
    CREATE INDEX IF NOT EXISTS idx_videos_category ON videos(category);
    CREATE INDEX IF NOT EXISTS idx_user_state_status ON user_state(status);
    CREATE INDEX IF NOT EXISTS idx_cold_archive_platform ON cold_archive(platform);
    CREATE INDEX IF NOT EXISTS idx_creators_platform_nick ON followed_creators(platform, nickname);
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
  ];
  for (const [col, def] of migrations) {
    if (!cols.has(col)) db.exec(`ALTER TABLE videos ADD COLUMN ${col} ${def};`);
  }
  const creatorCols = new Set(db.prepare('PRAGMA table_info(followed_creators)').all().map((c) => c.name));
  if (!creatorCols.has('history_days')) {
    db.exec('ALTER TABLE followed_creators ADD COLUMN history_days INTEGER DEFAULT 365;');
  }

  const nowInit = new Date().toISOString();
  const seedPlat = db.prepare(`
    INSERT OR IGNORE INTO platform_accounts (platform, display_name, connected, account_label, schedule_cron, schedule_enabled, updated_at)
    VALUES (?, ?, 0, '', '0 23 * * *', 1, ?)
  `);
  seedPlat.run('douyin', '抖音', nowInit);
  seedPlat.run('bilibili', '哔哩哔哩 B站', nowInit);
  seedPlat.run('xiaohongshu', '小红书', nowInit);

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
      const byCat = new Map();
      for (const it of all) {
        if (!byCat.has(it.category)) byCat.set(it.category, []);
        byCat.get(it.category).push(it);
      }
      const lines = [
        '# ClipVault 本地视频知识目录索引（自动维护）',
        '',
        `> 更新时间：${new Date().toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })} ｜ 有效收藏：${all.length} 条`,
        '> **给 AI Agent 的检索说明**：先扫下方目录定位目标视频 `ID`，再通过 `ClipVault MCP` 的 `clipvault_get_video(id)` 或命令行 `node src/server/search-cli.mjs get <ID>` 读取完整步骤、避坑、关键帧与逐字稿。',
        '',
      ];
      if (!all.length) {
        lines.push('_当前知识库为空，等待首批视频穿透入库。_', '');
      } else {
        for (const [cat, list] of byCat.entries()) {
          list.sort((a, b) => (b.collected_at || '').localeCompare(a.collected_at || '') || b.id - a.id);
          lines.push(`## ${cat}（${list.length}）`, '');
          for (const it of list) {
            const tools = it.resources.length ? ` ｜ 工具：${it.resources.slice(0, 3).join('、')}` : '';
            const tags = it.tags.length ? ` ｜ #${it.tags.slice(0, 3).join(' #')}` : '';
            lines.push(`- **[ID:${it.id}] ${it.title}**（${it.penetration_level} · ${it.content_type} · @${it.author || '未知'} · ${it.collected_at}）`);
            if (it.tldr) lines.push(`  - 钩子：${it.tldr}${tools}${tags}`);
          }
          lines.push('');
        }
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
    return next;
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
      creator_zone: Boolean(row.creator_zone),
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

    const findStmt = db.prepare('SELECT * FROM videos WHERE video_key = ?');
    const insStmt = db.prepare(`
      INSERT INTO videos (
        video_key, platform, title, url, author, author_sec_uid, author_avatar, published_at, collected_at, duration, cover_url, local_video_path,
        source_list, digg_count, comment_count, category, content_type, tags_json, rating, ad_flag,
        penetration_level, penetration_note, value_score, keyframes_json, contact_sheet_path,
        tldr, key_points_json, steps_json, resources_json, pitfalls, plain_explainer, comment_highlights, comments_json, creator_zone, extra_notes, transcript, raw_text,
        is_demo, source, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const updStmt = db.prepare(`
      UPDATE videos SET
        platform = ?, title = ?, url = ?, author = ?, author_sec_uid = ?, author_avatar = ?, published_at = ?, collected_at = ?, duration = ?, cover_url = ?, local_video_path = ?,
        source_list = ?, digg_count = ?, comment_count = ?, category = ?, content_type = ?, tags_json = ?, rating = ?, ad_flag = ?,
        penetration_level = ?, penetration_note = ?, value_score = ?, keyframes_json = ?, contact_sheet_path = ?,
        tldr = ?, key_points_json = ?, steps_json = ?, resources_json = ?, pitfalls = ?, plain_explainer = ?, comment_highlights = ?, comments_json = ?, creator_zone = ?, extra_notes = ?, transcript = ?, raw_text = ?,
        is_demo = ?, source = ?, updated_at = ?
      WHERE video_key = ?
    `);
    const ensureStateStmt = db.prepare(`
      INSERT OR IGNORE INTO user_state (video_key, status, starred, checklist_done_json, user_notes, custom_category, custom_tags_json, updated_at)
      VALUES (?, 'inbox', 0, '[]', '', '', '[]', ?)
    `);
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

        if (!ex) {
          const info = insStmt.run(
            item.video_key, item.platform || 'douyin', item.title, item.url || '', item.author || '', item.author_sec_uid || '', item.author_avatar || '',
            item.published_at || '', item.collected_at || getBeijingDateString(), item.duration || '', item.cover_url || '', item.local_video_path || '',
            item.source_list || '收藏', Number(item.digg_count || 0), Number(item.comment_count || 0),
            item.category || '未分类', item.content_type || '想法观点', tagsJson, Number(item.rating || 0), item.ad_flag || '无',
            item.penetration_level || 'L1', item.penetration_note || '', Number(item.value_score || 0), kfJson, item.contact_sheet_path || '',
            item.tldr || '', kpJson, stepsJson, resJson, item.pitfalls || '', item.plain_explainer || '', item.comment_highlights || '', cmtJson, item.creator_zone ? 1 : 0, item.extra_notes || '', item.transcript || '', item.raw_text || '',
            isDemo ? 1 : 0, source, now, now
          );
          ensureStateStmt.run(item.video_key, now);
          inserted += 1;
          touchedIds.push(Number(info.lastInsertRowid));
        } else {
          const bestLevel = (levelRank[item.penetration_level] || 0) >= (levelRank[ex.penetration_level] || 0)
            ? (item.penetration_level || ex.penetration_level || 'L1')
            : ex.penetration_level;
          const keepEdits = Boolean(ex.user_edited);
          const next = {
            platform: item.platform || ex.platform || 'douyin',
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
            creator_zone: (item.creator_zone || ex.creator_zone) ? 1 : 0,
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
              next.tldr, next.key_points_json, next.steps_json, next.resources_json, next.pitfalls, next.plain_explainer, next.comment_highlights, next.comments_json, next.creator_zone, next.extra_notes, next.transcript, next.raw_text,
              next.is_demo, source, now, item.video_key
            );
            updated += 1;
            touchedIds.push(ex.id);
          }
          ensureStateStmt.run(item.video_key, now);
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

    syncCatalogIndex();
    return { total_parsed: items.length, inserted, updated, skipped, touched_ids: touchedIds };
  }

  function recordPenetrationRun(run, isDemo = 0) {
    const now = new Date().toISOString();
    const info = db.prepare(`
      INSERT INTO penetration_runs (
        mode, platforms_json, scopes_json, status,
        scanned_count, target_count, success_count, failed_count, skipped_count,
        l4_count, l3_count, l2_count, l1_count,
        duration_sec, summary, error_detail, is_demo, started_at, finished_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      run.mode || 'incremental',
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
      Number(run.duration_sec || 0),
      String(run.summary || ''),
      String(run.error_detail || ''),
      isDemo ? 1 : 0,
      run.started_at || now,
      run.finished_at || now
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
    let items = rows.map(hydrateRow);

    const today = getBeijingDateString();
    const d7 = getBeijingDateString(new Date(Date.now() - 6 * 86400_000));
    const d30 = getBeijingDateString(new Date(Date.now() - 29 * 86400_000));

    const status = filters.status || 'all';
    if (status === 'all') items = items.filter((it) => it.status !== 'trash');
    else if (status === 'starred') items = items.filter((it) => it.starred && it.status !== 'trash');
    else if (status !== 'all_inc_trash') items = items.filter((it) => it.status === status);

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

    function extractSnippet(text, token) {
      const s = String(text || '').replace(/\s+/g, ' ').trim();
      if (!s) return '';
      const idx = s.toLowerCase().indexOf(token);
      if (idx < 0) return '';
      const start = Math.max(0, idx - 16);
      const end = Math.min(s.length, idx + token.length + 26);
      return `${start > 0 ? '…' : ''}${s.slice(start, end)}${end < s.length ? '…' : ''}`;
    }

    function scoreSearchMatch(it, tokens) {
      const fields = [
        { key: 'title', label: '标题命中', weight: 100, text: it.title || '' },
        { key: 'resources', label: '提及工具命中', weight: 78, text: (it.resources || []).join(' · ') },
        { key: 'author', label: '博主名命中', weight: 74, text: it.author || '' },
        { key: 'tldr', label: '核心结论命中', weight: 68, text: it.tldr || '' },
        { key: 'tags', label: '领域/标签命中', weight: 60, text: `${it.category || ''} ${it.content_type || ''} ${(it.tags || []).join(' ')}` },
        { key: 'points', label: '要点/步骤命中', weight: 36, text: [...(it.key_points || []), ...(it.steps || [])].join(' ') },
        { key: 'comments', label: '热评/避坑命中', weight: 32, text: `${it.comment_highlights || ''} ${it.pitfalls || ''} ${(it.comments || []).map((c) => `${c.user} ${c.text}`).join(' ')}` },
        { key: 'body', label: '正文顺带提及', weight: 14, text: `${it.plain_explainer || ''} ${it.extra_notes || ''} ${it.user_notes || ''}` },
        { key: 'frames', label: '关键帧/逐字稿提及', weight: 10, text: `${(it.keyframes || []).map((k) => k.caption || '').join(' ')} ${it.transcript || ''}` },
      ];

      const fullHay = fields.map((f) => f.text).join(' ').toLowerCase();
      if (!tokens.every((tk) => fullHay.includes(tk))) return null;

      let totalScore = 0;
      let bestField = null;
      let bestToken = tokens[0];
      for (const tk of tokens) {
        let tkBest = null;
        for (const f of fields) {
          if (f.text && f.text.toLowerCase().includes(tk)) {
            if (!tkBest || f.weight > tkBest.weight) tkBest = f;
          }
        }
        if (tkBest) {
          totalScore += tkBest.weight;
          if (!bestField || tkBest.weight > bestField.weight) {
            bestField = tkBest;
            bestToken = tk;
          }
        }
      }
      // Extra boost when the exact full query phrase matches title
      const fullQuery = tokens.join(' ');
      if ((it.title || '').toLowerCase().includes(fullQuery)) totalScore += 45;

      const reason = bestField ? bestField.label : '全文匹配';
      const snippet = bestField && bestField.weight < 65 ? extractSnippet(bestField.text, bestToken) : '';
      return { score: totalScore, reason, snippet };
    }

    const hasQuery = Boolean(filters.q && String(filters.q).trim());
    if (hasQuery) {
      const tokens = String(filters.q).trim().toLowerCase().split(/\s+/).filter(Boolean);
      const scored = [];
      for (const it of items) {
        const m = scoreSearchMatch(it, tokens);
        if (m) {
          it.search_score = m.score;
          it.match_reason = m.reason;
          it.match_snippet = m.snippet;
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

    const activeAll = rows.map(hydrateRow).filter((r) => r.status !== 'trash');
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

    syncCatalogIndex();
    const updated = getItemById(id);
    if (updated) updated._style_learned = styleLearned;
    return updated;
  }

  function deleteItem(id) {
    const ok = db.prepare('DELETE FROM videos WHERE id = ?').run(Number(id)).changes > 0;
    if (ok) syncCatalogIndex();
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
    syncCatalogIndex();
    return getItemById(id);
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
      ? db.prepare('SELECT video_key FROM cold_archive WHERE platform = ?').all(p)
      : db.prepare('SELECT video_key FROM cold_archive').all();
    return {
      penetrated: new Set(penetratedRows.map((r) => r.video_key)),
      l1Failed: new Set(penetratedRows.filter((r) => r.penetration_level === 'L1').map((r) => r.video_key)),
      cold: new Set(coldRows.map((r) => r.video_key)),
    };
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
      VALUES (?, ?, 0, '', '0 23 * * *', 1, ?)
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

  function listFollowedCreators() {
    const creators = db.prepare('SELECT * FROM followed_creators ORDER BY id DESC').all();
    const allVideos = db.prepare(selectJoinedBase).all().map(hydrateRow).filter((v) => v.status !== 'trash');
    return creators.map((c) => {
      const matched = allVideos.filter((v) =>
        (c.sec_uid && v.author_sec_uid && v.author_sec_uid === c.sec_uid) ||
        (c.nickname && v.author && v.author.toLowerCase() === c.nickname.toLowerCase())
      );
      matched.sort((a, b) => (b.published_at || b.collected_at || '').localeCompare(a.published_at || a.collected_at || '') || b.id - a.id);
      return {
        ...c,
        history_days: Number(c.history_days || 365),
        initial_completed: Boolean(c.initial_completed),
        video_count: matched.length,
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
    const profileUrl = String(input.profile_url || (secUid && platform === 'douyin' ? `https://www.douyin.com/user/${secUid}` : '')).trim();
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
    let resolvedNick = nickname || existing?.nickname || (resolvedSec ? `博主_${resolvedSec.slice(-6)}` : '重点关注博主');
    if ((!resolvedSec || !resolvedAvatar) && resolvedNick) {
      const sample = db.prepare("SELECT author_sec_uid, author_avatar FROM videos WHERE lower(author) = lower(?) AND (author_sec_uid != '' OR author_avatar != '') LIMIT 1").get(resolvedNick);
      if (sample) {
        if (!resolvedSec && sample.author_sec_uid) resolvedSec = sample.author_sec_uid;
        if (!resolvedAvatar && sample.author_avatar) resolvedAvatar = sample.author_avatar;
      }
    }
    const finalProfile = profileUrl || existing?.profile_url || (resolvedSec && platform === 'douyin' ? `https://www.douyin.com/user/${resolvedSec}` : '');

    if (existing) {
      db.prepare(`
        UPDATE followed_creators
        SET sec_uid = ?, nickname = ?, avatar_url = ?, profile_url = ?, signature = ?, follower_count = ?,
            initial_top_n = ?, history_days = ?, recent_hours = ?, updated_at = ?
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
        now,
        existing.id
      );
      return listFollowedCreators().find((c) => c.id === existing.id) || null;
    }

    const info = db.prepare(`
      INSERT INTO followed_creators (
        platform, sec_uid, nickname, avatar_url, profile_url, signature, follower_count,
        initial_top_n, history_days, recent_hours, initial_completed, last_sync_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, '', ?, ?)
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
      now,
      now
    );
    const newId = Number(info.lastInsertRowid);
    // Mark already-penetrated videos from this creator as belonging to creator_zone too
    if (resolvedNick) {
      db.prepare('UPDATE videos SET creator_zone = 1 WHERE lower(author) = lower(?)').run(resolvedNick);
    }
    return listFollowedCreators().find((c) => c.id === newId) || null;
  }

  function removeFollowedCreator(id) {
    return db.prepare('DELETE FROM followed_creators WHERE id = ?').run(Number(id)).changes > 0;
  }

  function markCreatorSynced(id, initialCompleted = true) {
    const now = new Date().toISOString();
    db.prepare('UPDATE followed_creators SET initial_completed = CASE WHEN ? = 1 THEN 1 ELSE initial_completed END, last_sync_at = ?, updated_at = ? WHERE id = ?')
      .run(initialCompleted ? 1 : 0, now, now, Number(id));
  }

  function listCreatorZoneItems(filters = {}) {
    const creators = listFollowedCreators();
    const creatorId = Number(filters.creator_id || 0);
    const targetCreators = creatorId > 0 ? creators.filter((c) => c.id === creatorId) : creators;
    const secSet = new Set(targetCreators.map((c) => c.sec_uid).filter(Boolean));
    const nickSet = new Set(targetCreators.map((c) => c.nickname.toLowerCase()).filter(Boolean));

    const all = db.prepare(selectJoinedBase).all().map(hydrateRow).filter((v) => v.status !== 'trash');
    let items = all.filter((v) => {
      if (creatorId > 0) {
        return (v.author_sec_uid && secSet.has(v.author_sec_uid)) || (v.author && nickSet.has(v.author.toLowerCase()));
      }
      return (v.author_sec_uid && secSet.has(v.author_sec_uid)) || (v.author && nickSet.has(v.author.toLowerCase())) || v.creator_zone;
    });

    // 严格按「左边最新 -> 右边最老」时间轴倒序（published_at DESC, collected_at DESC, id DESC）
    items.sort((a, b) => {
      const da = a.published_at || a.collected_at || '';
      const dbStr = b.published_at || b.collected_at || '';
      return dbStr.localeCompare(da) || b.id - a.id;
    });
    return { creators, items, total: items.length };
  }

  function getStats() {
    const all = db.prepare(selectJoinedBase).all().map(hydrateRow);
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
      followed_creators: listFollowedCreators(),
      creator_zone_count: listCreatorZoneItems().total,
      recent_logs: db.prepare('SELECT * FROM import_logs ORDER BY id DESC LIMIT 12').all(),
      recent_runs: listPenetrationRuns(10),
    };
  }

  function loadDemoData() {
    const today = getBeijingDateString();
    const d1 = getBeijingDateString(new Date(Date.now() - 1 * 86400_000));
    const d2 = getBeijingDateString(new Date(Date.now() - 2 * 86400_000));
    const d5 = getBeijingDateString(new Date(Date.now() - 5 * 86400_000));
    const d9 = getBeijingDateString(new Date(Date.now() - 9 * 86400_000));

    const demoFrames1 = [
      {
        timestamp: '00:24',
        caption: '本地转写与云端限流耗时对比表',
        src: makeDemoFrameSvg('#0B4F52', '#122E38', '关键帧 #1', '00:24', '离线 Whisper 速度实测', ['本地 GPU 5分钟视频 -> 18 秒完成', '隐私音频不出本机 · 无时长上限', '开启 VAD 过滤彻底消除重复幻觉']),
      },
      {
        timestamp: '01:15',
        caption: '关键参数配置界面（vad_filter=True）',
        src: makeDemoFrameSvg('#113F58', '#1A2438', '关键帧 #2', '01:15', '核心命令行参数演示', ['model = WhisperModel("large-v3-turbo")', 'segments, _ = model.transcribe(wav,', '    vad_filter=True, beam_size=5)']),
      },
      {
        timestamp: '02:38',
        caption: '时间码字幕 + 关键帧拼图合成结果',
        src: makeDemoFrameSvg('#2D3A4F', '#141B29', '关键帧 #3', '02:38', 'AI 多模态宫格拼图输出', ['4-12 张高信息密度帧自动去重', '单张 Contact Sheet 省 80% 视觉 Token', '任何看图模型即可达到 L4 全息穿透']),
      },
    ];

    const demoFrames3 = [
      {
        timestamp: '01:40',
        caption: '液态玻璃光学折射层与正文层分离示意图',
        src: makeDemoFrameSvg('#4B2852', '#1C2747', '关键帧 #1', '01:40', 'Apple Liquid Glass 分层规范', ['Chrome 导航层：blur(24px) + 顶部白边', 'Content 内容层：高不透明度纯净表面', '守住 WCAG AAA 正文清晰度底线']),
      },
      {
        timestamp: '05:12',
        caption: '深色模式矿物徽章反白对比度校验',
        src: makeDemoFrameSvg('#2B365C', '#121626', '关键帧 #2', '05:12', '无障碍对比度自动检测', ['高亮矿物色徽章配深黑字 #080B14', '支持 prefers-reduced-transparency', '支持 prefers-reduced-motion']),
      },
    ];

    const demoItems = [
      {
        video_key: computeVideoKey('douyin', 'https://www.douyin.com/video/7900000000000000001', '工具实验室', '本地零配置 Whisper 语音转字幕与关键帧穿透'),
        platform: 'douyin',
        title: '【示例】本地零配置 Whisper 语音转字幕与关键帧穿透',
        url: 'https://www.douyin.com/video/7900000000000000001',
        author: '工具实验室',
        published_at: d5,
        collected_at: today,
        duration: '03:18',
        cover_url: '',
        source_list: '赞+藏',
        digg_count: 18400,
        comment_count: 620,
        category: 'AI工具',
        content_type: '实操步骤',
        tags: ['语音转写', '关键帧', '效率'],
        rating: 5,
        ad_flag: '无',
        penetration_level: 'L4',
        penetration_note: '音画双全：提取完整逐字稿 + 3 张高价值关键帧',
        value_score: 96,
        keyframes: demoFrames1,
        contact_sheet_path: demoFrames1[2].src,
        tldr: '用 faster-whisper + 场景关键帧去重，让任意支持看图的普通 Agent 也能无损看懂视频里的代码与 PPT。',
        key_points: [
          '[00:24] 相比在线转写免排队无时长限制，隐私音频不出本机',
          '[01:15] 开启 vad_filter=True 可显著减少背景音乐引起的重复幻觉',
          '[02:38] 场景切屏抽帧并拼成时间码宫格图，省 80% 视觉 Token 且信息不丢',
        ],
        steps: [
          '确认本机已安装 Python 3.12 与 FFmpeg',
          '运行场景切分与清晰度/相似度去重抽取 4~12 张关键帧',
          '运行 faster-whisper 产出带 [MM:SS] 时间码逐字稿',
          '把关键帧拼图 + 逐字稿喂给多模态 Agent 自动入库 ClipVault',
        ],
        resources: ['faster-whisper (GitHub)', 'FFmpeg', 'video-frames-skill'],
        extra_notes: '显式【示例】数据，点开右侧抽屉可体验 L4 关键帧画廊与大图预览，随时可一键清空。',
        transcript: '[00:00] 今天分享一套彻底脱离云端限时的本地音视频穿透工作流...\n[01:15] 最关键的一行参数是开启 vad_filter=True，能直接切掉静音段防止模型循环复读。',
        raw_text: '示例条目（is_demo=1）',
      },
      {
        video_key: computeVideoKey('douyin', 'https://www.douyin.com/video/7900000000000000002', '商业产品观察', '小微工具如何用“互动计算器”替代 PDF 实现 3 倍转化'),
        platform: 'douyin',
        title: '【示例】小微工具如何用“互动计算器”替代 PDF 实现 3 倍转化',
        url: 'https://www.douyin.com/video/7900000000000000002',
        author: '商业产品观察',
        published_at: d5,
        collected_at: d1,
        duration: '04:42',
        cover_url: '',
        source_list: '收藏',
        digg_count: 42300,
        comment_count: 1390,
        category: '商业变现',
        content_type: '案例拆解',
        tags: ['小微产品', '引流钩子', '变现'],
        rating: 5,
        ad_flag: '无',
        penetration_level: 'L3',
        penetration_note: '纯口播深度拆解：已提取完整逐字稿（画面无新增板书）',
        value_score: 91,
        keyframes: [],
        contact_sheet_path: '',
        tldr: '把枯燥图文资料做成免费单页互动工具，自然完播率与精准咨询转化率提升 3 倍。',
        key_points: [
          '[00:18] 前 15 秒直接放真实交互操作录屏，完播率远高于纯口播讲概念',
          '[02:10] 免费层给足 80% 可用结果，批量导出与定制工作流作为低门槛交付项',
          '[03:50] 评论区置顶高频实测问答，比硬广更能过滤高意向需求',
        ],
        steps: [],
        resources: ['单页互动钩子模板', '评论区需求筛选清单'],
        extra_notes: '示例条目：演示 L3 音文穿透等级与商业变现赭石矿物色。',
        transcript: '[00:18] 为什么现在发 PDF 资料包转化越来越低？因为用户根本懒得下载打开...',
        raw_text: '示例条目（is_demo=1）',
      },
      {
        video_key: computeVideoKey('bilibili', 'https://www.bilibili.com/video/BV1demo000001', '界面设计研习社', 'Apple 液态玻璃材质的克制用法：绝不牺牲阅读清晰度'),
        platform: 'bilibili',
        title: '【示例】Apple 液态玻璃材质的克制用法：绝不牺牲阅读清晰度',
        url: 'https://www.bilibili.com/video/BV1demo000001',
        author: '界面设计研习社',
        published_at: d2,
        collected_at: d2,
        duration: '11:26',
        cover_url: '',
        source_list: '收藏',
        digg_count: 31500,
        comment_count: 890,
        category: '设计灵感',
        content_type: '清单避坑',
        tags: ['液态玻璃', 'UI审美', '设计系统'],
        rating: 5,
        ad_flag: '无',
        penetration_level: 'L4',
        penetration_note: '音画双全：提取完整逐字稿 + 2 张设计规范关键帧',
        value_score: 93,
        keyframes: demoFrames3,
        contact_sheet_path: demoFrames3[0].src,
        tldr: '液态玻璃只用在导航与悬浮控件层，正文阅读区必须与装饰层隔离以守住对比度底线。',
        key_points: [
          '[01:40] 顶栏与滑块用 blur(24px) + 1px 顶部折射白边营造立体通透感',
          '[05:12] 正文卡片保持高不透明度纯净表面，确保长文阅读眼睛不累',
          '[08:50] 同步支持 prefers-reduced-transparency 与 prefers-reduced-motion 无障碍回退',
        ],
        steps: [],
        resources: ['Apple HIG Liquid Glass', 'shadcn/ui + Motion Primitives'],
        extra_notes: '示例条目（B站来源）：演示跨平台筛选与 L4 视觉关键帧查看。',
        transcript: '[01:40] 很多设计师把液态玻璃套在所有卡片上，结果正文文字发灰发糊...',
        raw_text: '示例条目（is_demo=1）',
      },
      {
        video_key: computeVideoKey('xiaohongshu', 'https://www.xiaohongshu.com/explore/660000000000000000000004', '论文精读笔记', '研究生文献精读三遍法：15 分钟吃透顶会核心贡献'),
        platform: 'xiaohongshu',
        title: '【示例】研究生文献精读三遍法：15 分钟吃透顶会核心贡献',
        url: 'https://www.xiaohongshu.com/explore/660000000000000000000004',
        author: '论文精读笔记',
        published_at: d9,
        collected_at: d5,
        duration: '02:15',
        cover_url: '',
        source_list: '喜爱',
        digg_count: 12900,
        comment_count: 340,
        category: '学习科研',
        content_type: '实操步骤',
        tags: ['论文阅读', '效率', '学习方法'],
        rating: 4,
        ad_flag: '无',
        penetration_level: 'L2',
        penetration_note: '无口播纯图文演示：通过 3 张画面关键帧视觉穿透',
        value_score: 84,
        keyframes: [demoFrames3[1]],
        contact_sheet_path: '',
        tldr: '按“标题图注 → 问题与实验对比 → 方法细节”三遍推进，先判值不值得深读再投入时间。',
        key_points: [
          '[00:20] 第一遍只看 Abstract、Conclusion 与 Figure 1/Table 1，5 分钟定生死',
          '[01:10] 第二遍专抓 Baseline 对比和消融实验，看清真实增益来自哪一处',
        ],
        steps: [
          '通读摘要、结论与主结构图，用一句话写下核心创新',
          '检查实验主表与消融表，标出可复现前提与局限',
          '仅对高价值论文展开精读公式与代码复现',
        ],
        resources: ['Three-Pass Paper Reading Method'],
        extra_notes: '示例条目（小红书来源）：演示 L2 视觉穿透等级。',
        transcript: '',
        raw_text: '示例条目（is_demo=1）',
      },
      {
        video_key: computeVideoKey('douyin', 'https://www.douyin.com/video/7900000000000000005', '工具实验室', '让收藏彻底不吃灰：把视频总结接入自动定时流水线'),
        platform: 'douyin',
        title: '【示例】让收藏彻底不吃灰：把视频总结接入自动定时流水线',
        url: 'https://www.douyin.com/video/7900000000000000005',
        author: '工具实验室',
        published_at: d9,
        collected_at: d9,
        duration: '05:05',
        cover_url: '',
        source_list: '喜爱',
        digg_count: 25100,
        comment_count: 840,
        category: '观点认知',
        content_type: '观点金句',
        tags: ['效率', '自动化', '知识管理'],
        rating: 4,
        ad_flag: '无',
        penetration_level: 'L1',
        penetration_note: '原视频已设私密无法拉流：诚实降级为 L1 标题文案穿透',
        value_score: 76,
        keyframes: [],
        contact_sheet_path: '',
        tldr: '凡是需要人肉复制粘贴的收集系统平均活不过 14 天，必须做到一次登录、每晚 23:00 定时自动穿透。',
        key_points: [
          '[00:40] 人只负责看精华、勾待办和做决策，采集与清洗全部交给定时 Agent',
          '[02:20] 区分“待检阅收件箱”与“待实操行动队列”，每天 5 分钟清完最有效',
        ],
        steps: [],
        resources: ['ClipVault 开源知识工作台'],
        extra_notes: '示例条目：演示原视频失效时的诚实 L1 降级标记，绝不冒充已看全片。',
        transcript: '',
        raw_text: '示例条目（is_demo=1）',
      },
    ];

    const res = importItems(demoItems, 'demo', '载入 5 条含 L1-L4 等级与关键帧的示例卡片', 1);
    const hasDemoRun = db.prepare('SELECT id FROM penetration_runs WHERE is_demo = 1 LIMIT 1').get();
    if (!hasDemoRun) {
      recordPenetrationRun(
        {
          mode: 'initial_top15',
          platforms: ['douyin', 'bilibili', 'xiaohongshu'],
          scopes: ['favorite', 'like'],
          status: 'success',
          scanned_count: 128,
          target_count: 5,
          success_count: 5,
          failed_count: 0,
          skipped_count: 123,
          l4_count: 2,
          l3_count: 1,
          l2_count: 1,
          l1_count: 1,
          duration_sec: 74,
          summary: '【示例战报】从 128 条历史目录中优选高价值条目完成穿透（清空示例时自动一并清除）',
        },
        1
      );
    }
    return res;
  }

  function clearDemoData() {
    const deletedVideos = db.prepare('DELETE FROM videos WHERE is_demo = 1').run().changes;
    db.prepare('DELETE FROM penetration_runs WHERE is_demo = 1').run();
    syncCatalogIndex();
    return { deleted: deletedVideos };
  }

  // Ensure style_memory.json & catalog_index.md exist on boot
  getStyleMemory();
  if (!fs.existsSync(catalogIndexPath)) syncCatalogIndex();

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
    deleteItem,
    getPlatforms,
    listFollowedCreators,
    upsertFollowedCreator,
    removeFollowedCreator,
    markCreatorSynced,
    listCreatorZoneItems,
    getStats,
    loadDemoData,
    clearDemoData,
    close: () => db.close(),
  };
}

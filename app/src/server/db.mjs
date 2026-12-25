import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { getBeijingDateString, computeVideoKey, mergeSourceList, LEGACY_TYPE_MAP, normalizeDeepInsights, normalizeMusicMeta, mergeMusicMeta } from './parser.mjs';
import { buildShowcaseDemoItems, DEMO_VIDEO_KEY } from './demo-showcase.mjs';
import { initFtsEngine, scoreSearchMatch } from './fts-search.mjs';
import { DEFAULT_CONFIG, initDatabaseSchema } from './db/schema.mjs';
import { createCompoundRepo } from './db/compound-repo.mjs';
import { createDistilleryRepo } from './db/distillery-repo.mjs';
import { createClipProAssetsRepo } from './db/clippro-assets-repo.mjs';
import { getPlatformEffectiveScopes } from './sync-policy.mjs';

export { DEFAULT_CONFIG };

export function createDatabase(dbPath, configMirrorPath = '') {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
  db.exec('PRAGMA foreign_keys = ON;');
  initDatabaseSchema(db);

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

  const DEFAULT_READER_PROFILE = {
    identity: '',
    current_focus: '',
    knowledge_level: 'intermediate', // 'beginner' | 'intermediate' | 'advanced'
    reading_depth: 'balanced', // 'concise' | 'balanced' | 'deep'
    preferred_lenses: ['底层原理', '实操落地', '反例避坑'],
    anti_preferences: '',
    custom_prompt_note: '',
  };

  function normalizeReaderProfile(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const validLevels = ['beginner', 'intermediate', 'advanced'];
    const validDepths = ['concise', 'balanced', 'deep'];
    const lenses = Array.isArray(src.preferred_lenses)
      ? [...new Set(src.preferred_lenses.map((x) => String(x || '').trim()).filter(Boolean))].slice(0, 8)
      : [...DEFAULT_READER_PROFILE.preferred_lenses];
    return {
      identity: String(src.identity || '').trim().slice(0, 120),
      current_focus: String(src.current_focus || '').trim().slice(0, 200),
      knowledge_level: validLevels.includes(src.knowledge_level) ? src.knowledge_level : DEFAULT_READER_PROFILE.knowledge_level,
      reading_depth: validDepths.includes(src.reading_depth) ? src.reading_depth : DEFAULT_READER_PROFILE.reading_depth,
      preferred_lenses: lenses,
      anti_preferences: String(src.anti_preferences || '').trim().slice(0, 160),
      custom_prompt_note: String(src.custom_prompt_note || '').trim().slice(0, 240),
    };
  }

  function getStyleMemory() {
    const row = db.prepare("SELECT value_json FROM app_settings WHERE key = 'style_memory'").get();
    const saved = row ? safeJsonParse(row.value_json, {}) : {};
    const mem = {
      rules: Array.isArray(saved.rules) ? saved.rules : [],
      examples: Array.isArray(saved.examples) ? saved.examples : [],
      reader_profile: normalizeReaderProfile(saved.reader_profile),
    };
    if (!fs.existsSync(styleMemoryMirrorPath)) writeStyleMemoryMirror(mem);
    return mem;
  }

  function saveStyleMemory(mem) {
    const existing = (() => {
      const row = db.prepare("SELECT value_json FROM app_settings WHERE key = 'style_memory'").get();
      return row ? safeJsonParse(row.value_json, {}) : {};
    })();
    const clean = {
      rules: (Array.isArray(mem.rules) ? mem.rules : []).map((r) => String(r || '').trim()).filter(Boolean).slice(0, 20),
      examples: (Array.isArray(mem.examples) ? mem.examples : []).slice(0, 12),
      reader_profile: normalizeReaderProfile(mem.reader_profile !== undefined ? mem.reader_profile : existing.reader_profile),
    };
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value_json, updated_at) VALUES ('style_memory', ?, ?)")
      .run(JSON.stringify(clean), new Date().toISOString());
    writeStyleMemoryMirror(clean);
    return clean;
  }

  function saveReaderProfile(patch) {
    const cur = getStyleMemory();
    const merged = {
      ...cur.reader_profile,
      ...(patch && typeof patch === 'object' ? patch : {}),
    };
    return saveStyleMemory({ ...cur, reader_profile: merged });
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

  function normalizeInitializedScopes(list) {
    if (!Array.isArray(list)) return [];
    const out = new Set();
    for (const raw of list) {
      const s = String(raw || '').trim().toLowerCase();
      if (/^[a-z0-9_-]{2,24}:(favorite|like)$/.test(s)) out.add(s);
    }
    return [...out].sort();
  }

  function normalizePlatformScopes(rawMap, fallbackScopes = ['favorite'], platforms = ['douyin']) {
    const out = {};
    const keys = new Set();
    if (rawMap && typeof rawMap === 'object') {
      for (const k of Object.keys(rawMap)) {
        const pn = String(k || '').trim().toLowerCase();
        if (/^[a-z0-9_-]{2,24}$/.test(pn)) keys.add(pn);
      }
    }
    for (const p of (Array.isArray(platforms) ? platforms : [])) {
      const pn = String(p || '').trim().toLowerCase();
      if (/^[a-z0-9_-]{2,24}$/.test(pn)) keys.add(pn);
    }
    for (const p of keys) {
      out[p] = getPlatformEffectiveScopes(p, fallbackScopes, rawMap);
    }
    return out;
  }

  function inferInitializedScopesFromHistory(platforms = ['douyin'], scopes = ['favorite'], forceCurrentWhenCompleted = false, platformScopes = null) {
    const out = new Set();
    const addFromSource = (plat, src) => {
      const p = String(plat || 'douyin').trim().toLowerCase();
      if (!/^[a-z0-9_-]{2,24}$/.test(p)) return;
      const s = String(src || '');
      if (s === '收藏' || s === '赞+藏') out.add(`${p}:favorite`);
      if (s === '喜爱' || s === '赞+藏') out.add(`${p}:like`);
    };
    try {
      const vRows = db.prepare('SELECT DISTINCT platform, source_list FROM videos WHERE is_demo = 0').all();
      for (const r of vRows) addFromSource(r.platform, r.source_list);
    } catch {}
    try {
      const cRows = db.prepare('SELECT DISTINCT platform, source_list FROM cold_archive').all();
      for (const r of cRows) addFromSource(r.platform, r.source_list);
    } catch {}
    if (forceCurrentWhenCompleted) {
      for (const p of (Array.isArray(platforms) ? platforms : ['douyin'])) {
        const pn = String(p || '').trim().toLowerCase();
        if (!/^[a-z0-9_-]{2,24}$/.test(pn)) continue;
        for (const sc of getPlatformEffectiveScopes(pn, scopes, platformScopes)) {
          if (sc === 'favorite' || sc === 'like') out.add(`${pn}:${sc}`);
        }
      }
    }
    return [...out].sort();
  }

  function hasAnyHistoryData() {
    try {
      const v = db.prepare('SELECT 1 FROM videos WHERE is_demo = 0 LIMIT 1').get();
      if (v) return true;
      const c = db.prepare('SELECT 1 FROM cold_archive LIMIT 1').get();
      if (c) return true;
    } catch {}
    return false;
  }

  function getConfig() {
    const row = db.prepare("SELECT value_json FROM app_settings WHERE key = 'main_config'").get();
    const saved = row ? safeJsonParse(row.value_json, {}) : {};
    const savedSched = saved.schedule || {};
    const freq = ['daily', 'every_3_days', 'weekly', 'manual'].includes(savedSched.frequency)
      ? savedSched.frequency
      : (savedSched.enabled === false ? 'manual' : 'daily');
    const normalizedPlatforms = Array.isArray(saved.platforms)
      ? [...new Set(saved.platforms.map((p) => String(p || '').trim().toLowerCase()).filter((p) => /^[a-z0-9_-]{2,24}$/.test(p)))]
      : [...DEFAULT_CONFIG.platforms];
    const safePlatforms = normalizedPlatforms;
    const normalizedFallbackScopes = Array.isArray(saved.scopes) && saved.scopes.length > 0
      ? [...new Set(saved.scopes.filter((s) => ['favorite', 'like'].includes(s)))]
      : [...DEFAULT_CONFIG.scopes];
    const safeFallbackScopes = normalizedFallbackScopes.length > 0 ? normalizedFallbackScopes : ['favorite'];
    const merged = {
      ...DEFAULT_CONFIG,
      ...saved,
      platforms: safePlatforms,
      scopes: safeFallbackScopes,
      platform_scopes: normalizePlatformScopes(saved.platform_scopes, safeFallbackScopes, safePlatforms),
      initialized_scopes: normalizeInitializedScopes(saved.initialized_scopes),
      schedule: {
        ...DEFAULT_CONFIG.schedule,
        ...savedSched,
        frequency: freq,
        enabled: freq === 'manual' ? false : (savedSched.enabled !== undefined ? Boolean(savedSched.enabled) : true),
        inbox_backlog_ask_threshold: Math.max(0, Math.min(500, Number(savedSched.inbox_backlog_ask_threshold ?? DEFAULT_CONFIG.schedule.inbox_backlog_ask_threshold))),
        large_batch_ask_threshold: Math.max(0, Math.min(200, Number(savedSched.large_batch_ask_threshold ?? DEFAULT_CONFIG.schedule.large_batch_ask_threshold))),
      },
      penetration: { ...DEFAULT_CONFIG.penetration, ...(saved.penetration || {}) },
      storage: { ...DEFAULT_CONFIG.storage, ...(saved.storage || {}) },
    };
    let dirty = false;
    // Upgrade safety net: never re-trigger Top 15 cold start on existing libraries that already have real data or initial_completed=true
    if (merged.initialized_scopes.length === 0 && (Boolean(merged.initial_completed) || hasAnyHistoryData())) {
      const inferred = inferInitializedScopesFromHistory(merged.platforms, merged.scopes, Boolean(merged.initial_completed), merged.platform_scopes);
      if (inferred.length > 0) {
        merged.initialized_scopes = inferred;
        merged.initial_completed = true;
        dirty = true;
      }
    }
    if (!row || dirty) {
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
    const hasPatchPlatformScopes = Boolean(patch.platform_scopes && typeof patch.platform_scopes === 'object' && !Array.isArray(patch.platform_scopes));
    const hasPatchScopes = Array.isArray(patch.scopes);
    const validScopes = hasPatchScopes
      ? [...new Set(patch.scopes.filter((s) => ['favorite', 'like'].includes(s)))]
      : cur.scopes;
    const nextPlatforms = Array.isArray(patch.platforms) ? validPlatforms : cur.platforms;
    const fallbackScopes = validScopes.length ? validScopes : ['favorite'];
    let nextPlatformScopes;
    let nextScopes;
    if (hasPatchPlatformScopes) {
      const mergedRaw = { ...(cur.platform_scopes || {}), ...patch.platform_scopes };
      nextPlatformScopes = normalizePlatformScopes(mergedRaw, fallbackScopes, nextPlatforms);
      if (hasPatchScopes) {
        nextScopes = fallbackScopes;
      } else {
        const union = ['favorite', 'like'].filter((s) => nextPlatforms.some((p) => (nextPlatformScopes[p] || []).includes(s)));
        nextScopes = union.length > 0 ? union : (cur.scopes?.length ? cur.scopes : ['favorite']);
      }
    } else if (hasPatchScopes) {
      nextScopes = fallbackScopes;
      const overrideRaw = {};
      for (const p of nextPlatforms) overrideRaw[p] = fallbackScopes;
      nextPlatformScopes = normalizePlatformScopes({ ...(cur.platform_scopes || {}), ...overrideRaw }, fallbackScopes, nextPlatforms);
    } else {
      nextScopes = fallbackScopes;
      nextPlatformScopes = normalizePlatformScopes(cur.platform_scopes, fallbackScopes, nextPlatforms);
    }
    let nextInitScopes;
    if (Array.isArray(patch.initialized_scopes)) {
      nextInitScopes = normalizeInitializedScopes(patch.initialized_scopes);
    } else if (patch.initial_completed === true && (!cur.initialized_scopes || cur.initialized_scopes.length === 0)) {
      // Backward compatibility for legacy callers that only set initial_completed=true
      const seed = new Set(inferInitializedScopesFromHistory(nextPlatforms, nextScopes, true, nextPlatformScopes));
      nextInitScopes = [...seed].sort();
    } else {
      // Keep existing initialized_scopes untouched so newly enabled platforms/scopes still run Top N cold start
      nextInitScopes = normalizeInitializedScopes(cur.initialized_scopes);
    }
    const patchSched = patch.schedule || {};
    const validFreqs = ['daily', 'every_3_days', 'weekly', 'manual'];
    let nextFreq = validFreqs.includes(patchSched.frequency)
      ? patchSched.frequency
      : (cur.schedule.frequency || (cur.schedule.enabled ? 'daily' : 'manual'));
    let nextEnabled = patchSched.enabled !== undefined ? Boolean(patchSched.enabled) : cur.schedule.enabled;
    if (patchSched.frequency === 'manual') {
      nextEnabled = false;
    } else if (patchSched.frequency && patchSched.enabled === undefined) {
      nextEnabled = true;
    } else if (patchSched.enabled === true && nextFreq === 'manual' && !patchSched.frequency) {
      nextFreq = 'daily';
    }
    const nextBacklogThr = patchSched.inbox_backlog_ask_threshold !== undefined
      ? Math.max(0, Math.min(500, Math.round(Number(patchSched.inbox_backlog_ask_threshold) || 0)))
      : Math.max(0, Math.min(500, Number(cur.schedule.inbox_backlog_ask_threshold ?? 40)));
    const nextBatchThr = patchSched.large_batch_ask_threshold !== undefined
      ? Math.max(0, Math.min(200, Math.round(Number(patchSched.large_batch_ask_threshold) || 0)))
      : Math.max(0, Math.min(200, Number(cur.schedule.large_batch_ask_threshold ?? 25)));
    const next = {
      platforms: nextPlatforms,
      scopes: nextScopes,
      platform_scopes: nextPlatformScopes,
      scope_confirmed:
        patch.scope_confirmed !== undefined
          ? Boolean(patch.scope_confirmed)
          : (hasPatchPlatformScopes || hasPatchScopes || Array.isArray(patch.platforms) ? true : Boolean(cur.scope_confirmed)),
      initial_top_n: Math.max(1, Math.min(100, Number(patch.initial_top_n ?? cur.initial_top_n) || 15)),
      incremental_only_after_init: patch.incremental_only_after_init !== undefined
        ? Boolean(patch.incremental_only_after_init)
        : cur.incremental_only_after_init,
      initial_completed: patch.initial_completed !== undefined
        ? Boolean(patch.initial_completed)
        : (cur.initial_completed || nextInitScopes.length > 0),
      initialized_scopes: nextInitScopes,
      schedule: {
        enabled: nextEnabled,
        frequency: nextFreq,
        time: /^\d{2}:\d{2}$/.test(patchSched.time || '') ? patchSched.time : cur.schedule.time,
        catch_up_on_boot: patchSched.catch_up_on_boot !== undefined
          ? Boolean(patchSched.catch_up_on_boot)
          : cur.schedule.catch_up_on_boot,
        inbox_backlog_ask_threshold: nextBacklogThr,
        large_batch_ask_threshold: nextBatchThr,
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
        extract_music: patch.penetration?.extract_music !== undefined
          ? Boolean(patch.penetration.extract_music)
          : (cur.penetration.extract_music !== false),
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
        const plat = String(r.platform || '').toLowerCase();
        const effScopes = getPlatformEffectiveScopes(plat, c.scopes, c.platform_scopes);
        const shouldEnable = schedEnabled && activeSet.has(plat) && effScopes.length > 0 ? 1 : 0;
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
      media_released: Boolean(row.media_released),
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
      deep_insights: (() => {
        const parsed = safeJsonParse(row.deep_insights_json, null);
        return normalizeDeepInsights(parsed);
      })(),
      music_meta: (() => {
        const parsed = safeJsonParse(row.music_meta_json, null);
        return normalizeMusicMeta(parsed);
      })(),
      comment_highlights: row.comment_highlights || '',
      comments: safeJsonParse(row.comments_json, []),
      comments_checked_at: row.comments_checked_at || '',
      creator_zone: row.workspace_scope === 'benchmark' ? false : Boolean(row.creator_zone),
      workspace_scope: row.workspace_scope === 'benchmark' ? 'benchmark' : 'vault',
      pro_linked: Boolean(row.pro_linked || row.workspace_scope === 'benchmark'),
      pro_role: row.pro_role || (row.workspace_scope === 'benchmark' ? 'benchmark' : ''),
      deconstruct_status: row.deconstruct_status || 'none',
      deconstruct: (() => {
        const parsed = safeJsonParse(row.deconstruct_json, null);
        return parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0 ? parsed : null;
      })(),
      benchmark_note: row.benchmark_note || '',
      benchmark_niche: row.benchmark_niche || '',
      extra_notes: row.extra_notes || '',
      has_transcript: row.has_transcript !== undefined ? Boolean(row.has_transcript) : Boolean(row.transcript),
      transcript_length: row.transcript_length !== undefined ? Number(row.transcript_length || 0) : String(row.transcript || '').length,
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

  const selectJoinedCompact = `
    SELECT
      v.id, v.video_key, v.platform, v.title, v.url, v.author, v.author_sec_uid, v.author_avatar,
      v.published_at, v.collected_at, v.duration, v.cover_url, v.local_video_path, v.media_released, v.source_list,
      v.digg_count, v.comment_count, v.category, v.content_type, v.tags_json, v.rating,
      v.ad_flag, v.penetration_level, v.penetration_note, v.value_score, v.keyframes_json,
      v.contact_sheet_path, v.tldr, v.key_points_json, v.steps_json, v.resources_json,
      v.pitfalls, v.plain_explainer, v.deep_insights_json, v.music_meta_json, v.comment_highlights, v.comments_json, v.comments_checked_at,
      v.creator_zone, v.workspace_scope, v.pro_linked, v.pro_role, v.deconstruct_status, v.deconstruct_json,
      v.benchmark_note, v.benchmark_niche, v.extra_notes, v.user_edited, v.is_demo, v.source,
      v.created_at, v.updated_at,
      CASE WHEN LENGTH(COALESCE(v.transcript, '')) > 0 THEN 1 ELSE 0 END AS has_transcript,
      LENGTH(COALESCE(v.transcript, '')) AS transcript_length,
      COALESCE(u.status, 'inbox') AS status,
      COALESCE(u.starred, 0) AS starred,
      COALESCE(u.checklist_done_json, '[]') AS checklist_done_json,
      COALESCE(u.user_notes, '') AS user_notes,
      COALESCE(u.custom_category, '') AS custom_category,
      COALESCE(u.custom_tags_json, '[]') AS custom_tags_json
    FROM videos v
    LEFT JOIN user_state u ON u.video_key = v.video_key
  `;

  const selectStatsProjection = `
    SELECT
      v.id, v.video_key, v.platform, v.author, v.author_sec_uid, v.category, v.tags_json,
      v.rating, v.penetration_level, v.collected_at, v.workspace_scope, v.pro_linked, v.pro_role, v.deconstruct_status, v.is_demo,
      COALESCE(u.status, 'inbox') AS status,
      COALESCE(u.starred, 0) AS starred,
      COALESCE(u.custom_category, '') AS custom_category,
      COALESCE(u.custom_tags_json, '[]') AS custom_tags_json
    FROM videos v
    LEFT JOIN user_state u ON u.video_key = v.video_key
  `;

  function extractResHeads(resources) {
    const heads = new Set();
    if (!Array.isArray(resources)) return heads;
    for (const r of resources) {
      const head = String(r || '').split(/[\s(（:：-]/)[0].toLowerCase();
      if (head.length >= 2) heads.add(head);
    }
    return heads;
  }

  function computeRelatedForItem(item, candidates) {
    if (!item || !Array.isArray(candidates) || !candidates.length) return [];
    const itemTags = new Set(Array.isArray(item.tags) ? item.tags : []);
    const itemHeads = [...extractResHeads(item.resources)];
    const related = [];
    for (const other of candidates) {
      if (other.id === item.id) continue;
      let score = 0;
      const reasons = [];
      if (item.author && other.author && item.author === other.author) {
        score += 1;
        reasons.push('同博主');
      }
      if (itemTags.size > 0 && Array.isArray(other.tags)) {
        for (const t of other.tags) {
          if (itemTags.has(t)) {
            score += 2;
            if (reasons.length < 3) reasons.push(`#${t}`);
          }
        }
      }
      if (itemHeads.length > 0 && Array.isArray(other.resources) && other.resources.length > 0) {
        const otherLower = other.resources.map((or) => String(or || '').toLowerCase());
        for (const head of itemHeads) {
          if (otherLower.some((ol) => ol.includes(head))) {
            score += 3;
            if (reasons.length < 3) reasons.push(`同工具:${head}`);
          }
        }
      }
      if (score >= 2) {
        related.push({
          id: other.id,
          title: other.title,
          author: other.author,
          platform: other.platform,
          rating: other.rating,
          tldr: String(other.tldr || '').slice(0, 90),
          match_reasons: reasons,
          score,
        });
      }
    }
    related.sort((x, y) => y.score - x.score);
    return related.slice(0, 4);
  }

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
        tldr, key_points_json, steps_json, resources_json, pitfalls, plain_explainer, deep_insights_json, music_meta_json, comment_highlights, comments_json, creator_zone,
        workspace_scope, deconstruct_status, deconstruct_json, benchmark_note, benchmark_niche,
        extra_notes, transcript, raw_text,
        is_demo, source, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const updStmt = db.prepare(`
      UPDATE videos SET
        platform = ?, title = ?, url = ?, author = ?, author_sec_uid = ?, author_avatar = ?, published_at = ?, collected_at = ?, duration = ?, cover_url = ?, local_video_path = ?, media_released = ?,
        source_list = ?, digg_count = ?, comment_count = ?, category = ?, content_type = ?, tags_json = ?, rating = ?, ad_flag = ?,
        penetration_level = ?, penetration_note = ?, value_score = ?, keyframes_json = ?, contact_sheet_path = ?,
        tldr = ?, key_points_json = ?, steps_json = ?, resources_json = ?, pitfalls = ?, plain_explainer = ?, deep_insights_json = ?, music_meta_json = ?, comment_highlights = ?, comments_json = ?, creator_zone = ?,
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
        const incomingDeep = item.deep_insights ? normalizeDeepInsights(item.deep_insights) : null;
        const incomingDeepJson = incomingDeep ? JSON.stringify({ ...incomingDeep, updated_at: now }) : '{}';
        const incomingMusic = item.music_meta ? normalizeMusicMeta(item.music_meta) : null;
        const incomingMusicJson = incomingMusic ? JSON.stringify(incomingMusic) : '{}';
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
            item.tldr || '', kpJson, stepsJson, resJson, item.pitfalls || '', item.plain_explainer || '', incomingDeepJson, incomingMusicJson, item.comment_highlights || '', cmtJson,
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
          const incomingLocalPath = String(item.local_video_path || '').trim();
          const nextMediaReleased = incomingLocalPath ? 0 : Number(ex.media_released || 0);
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
            media_released: nextMediaReleased,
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
            deep_insights_json: keepEdits
              ? (ex.deep_insights_json || '{}')
              : (incomingDeep ? incomingDeepJson : (ex.deep_insights_json || '{}')),
            music_meta_json: (() => {
              const mergedMusic = mergeMusicMeta(safeJsonParse(ex.music_meta_json, null), incomingMusic);
              return mergedMusic ? JSON.stringify(mergedMusic) : (ex.music_meta_json || '{}');
            })(),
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
            next.media_released === Number(ex.media_released || 0) &&
            next.source_list === ex.source_list &&
            next.tldr === ex.tldr &&
            next.pitfalls === (ex.pitfalls || '') &&
            next.plain_explainer === (ex.plain_explainer || '') &&
            next.deep_insights_json === (ex.deep_insights_json || '{}') &&
            next.music_meta_json === (ex.music_meta_json || '{}') &&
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
              next.platform, next.title, next.url, next.author, next.author_sec_uid, next.author_avatar, next.published_at, next.collected_at, next.duration, next.cover_url, next.local_video_path, next.media_released,
              next.source_list, next.digg_count, next.comment_count, next.category, next.content_type, next.tags_json, next.rating, next.ad_flag,
              next.penetration_level, next.penetration_note, next.value_score, next.keyframes_json, next.contact_sheet_path,
              next.tldr, next.key_points_json, next.steps_json, next.resources_json, next.pitfalls, next.plain_explainer, next.deep_insights_json, next.music_meta_json, next.comment_highlights, next.comments_json, next.creator_zone,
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
    const isCompact = filters.compact === true || filters.compact === '1' || filters.compact === 'true';
    const hasQuery = Boolean(filters.q && String(filters.q).trim());
    // When searching, always read full rows so transcript/raw_text snippet & timecode extraction stays 100% accurate.
    const sql = isCompact && !hasQuery ? selectJoinedCompact : selectJoinedBase;
    const rows = db.prepare(sql).all();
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

    if (isCompact) {
      for (const item of items) {
        item.has_transcript = Boolean(item.has_transcript || item.transcript);
        item.transcript_length = item.transcript_length || String(item.transcript || '').length;
        item.transcript = '';
        item.raw_text = '';
        item.related = [];
      }
      return items;
    }

    const activeAll = allHydrated.filter(
      (r) =>
        r.status !== 'trash' &&
        (scope === 'all' ? true : scope === 'benchmark' ? r.workspace_scope === 'benchmark' : r.workspace_scope !== 'benchmark')
    );
    const authorIndex = new Map();
    const tagIndex = new Map();
    for (const r of activeAll) {
      if (r.author) {
        if (!authorIndex.has(r.author)) authorIndex.set(r.author, []);
        authorIndex.get(r.author).push(r);
      }
      for (const t of r.tags) {
        if (!tagIndex.has(t)) tagIndex.set(t, []);
        tagIndex.get(t).push(r);
      }
    }
    const resLowerList = activeAll.filter((r) => Array.isArray(r.resources) && r.resources.length > 0);
    for (const item of items) {
      const candidateSet = new Set();
      if (item.author && authorIndex.has(item.author)) {
        for (const r of authorIndex.get(item.author)) candidateSet.add(r);
      }
      for (const t of item.tags) {
        if (tagIndex.has(t)) {
          for (const r of tagIndex.get(t)) candidateSet.add(r);
        }
      }
      if (item.resources.length > 0) {
        for (const r of resLowerList) candidateSet.add(r);
      }
      item.related = computeRelatedForItem(item, [...candidateSet]);
    }

    return items;
  }

  function getItemById(id, { includeRelated = false } = {}) {
    const item = hydrateRow(db.prepare(`${selectJoinedBase} WHERE v.id = ?`).get(Number(id)));
    if (!item || !includeRelated) return item;
    const scope = item.workspace_scope === 'benchmark' ? 'benchmark' : 'vault';
    const peers = db
      .prepare(selectJoinedCompact)
      .all()
      .map(hydrateRow)
      .filter((r) => r.status !== 'trash' && r.id !== item.id && (scope === 'benchmark' ? r.workspace_scope === 'benchmark' : r.workspace_scope !== 'benchmark'));
    item.related = computeRelatedForItem(item, peers);
    return item;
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
      patch.deep_insights !== undefined ||
      patch.music_meta !== undefined ||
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
      const nextDeepInsights = patch.deep_insights !== undefined
        ? normalizeDeepInsights(patch.deep_insights)
        : existing.deep_insights;
      const nextDeepInsightsJson = nextDeepInsights
        ? JSON.stringify({ ...nextDeepInsights, updated_at: now })
        : '{}';
      const nextMusicMeta = patch.music_meta !== undefined
        ? (patch.music_meta === null ? null : mergeMusicMeta(existing.music_meta, patch.music_meta))
        : existing.music_meta;
      const nextMusicMetaJson = nextMusicMeta ? JSON.stringify(nextMusicMeta) : '{}';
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
          pitfalls = ?, plain_explainer = ?, deep_insights_json = ?, music_meta_json = ?, comment_highlights = ?, extra_notes = ?,
          key_points_json = ?, steps_json = ?, resources_json = ?,
          user_edited = ?, updated_at = ?
        WHERE id = ?
      `).run(
        nextRating, nextAd, nextTitle, nextTldr, nextCover, nextType,
        nextPitfalls, nextExplainer, nextDeepInsightsJson, nextMusicMetaJson, nextCmtHl, nextExtra,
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

  function cleanupVideoMediaAssets(videoRow, mediaDir) {
    if (!videoRow || videoRow.is_demo || !mediaDir) return 0;
    const baseMedia = path.resolve(mediaDir);
    const candidateRels = new Set();
    const pushRel = (src) => {
      const s = String(src || '').trim();
      if (!s.startsWith('/api/media/')) return;
      const rel = s.replace(/^\/api\/media\//, '').replace(/^\/+/, '').split('?')[0].split('#')[0];
      if (rel) candidateRels.add(rel);
    };
    pushRel(videoRow.local_video_path);
    pushRel(videoRow.cover_url);
    pushRel(videoRow.contact_sheet_path);
    const vMusic = safeJsonParse(videoRow.music_meta_json, null);
    if (vMusic && typeof vMusic === 'object') pushRel(vMusic.local_audio_path);
    const kfs = safeJsonParse(videoRow.keyframes_json, []);
    if (Array.isArray(kfs)) {
      for (const kf of kfs) {
        if (kf && typeof kf === 'object') pushRel(kf.src);
      }
    }
    if (!candidateRels.size) return 0;

    // Collect references from all remaining videos so shared media assets are never unlinked
    const remainingRows = db
      .prepare('SELECT local_video_path, cover_url, contact_sheet_path, keyframes_json, music_meta_json FROM videos')
      .all();
    const stillUsedRels = new Set();
    const recordRef = (src) => {
      const s = String(src || '').trim();
      if (!s.startsWith('/api/media/')) return;
      const rel = s.replace(/^\/api\/media\//, '').replace(/^\/+/, '').split('?')[0].split('#')[0];
      if (rel) stillUsedRels.add(rel);
    };
    for (const r of remainingRows) {
      recordRef(r.local_video_path);
      recordRef(r.cover_url);
      recordRef(r.contact_sheet_path);
      const rMusic = safeJsonParse(r.music_meta_json, null);
      if (rMusic && typeof rMusic === 'object') recordRef(rMusic.local_audio_path);
      const rkfs = safeJsonParse(r.keyframes_json, []);
      if (Array.isArray(rkfs)) {
        for (const kf of rkfs) {
          if (kf && typeof kf === 'object') recordRef(kf.src);
        }
      }
    }

    let freedBytes = 0;
    const touchedDirs = new Set();
    for (const rel of candidateRels) {
      if (stillUsedRels.has(rel)) continue;
      const abs = path.resolve(baseMedia, rel);
      const checkRel = path.relative(baseMedia, abs);
      if (!checkRel || checkRel.startsWith('..') || path.isAbsolute(checkRel)) continue;
      if (fs.existsSync(abs)) {
        try {
          const st = fs.statSync(abs);
          if (st.isFile()) {
            freedBytes += st.size || 0;
            fs.unlinkSync(abs);
            let curDir = path.dirname(abs);
            while (curDir && path.resolve(curDir) !== baseMedia) {
              const dirRel = path.relative(baseMedia, curDir);
              if (!dirRel || dirRel.startsWith('..') || path.isAbsolute(dirRel)) break;
              touchedDirs.add(curDir);
              curDir = path.dirname(curDir);
            }
          }
        } catch {}
      }
    }

    // Remove empty media subdirectories deepest-first (never removes mediaDir itself or distillery/)
    const sortedDirs = [...touchedDirs].sort((a, b) => b.length - a.length);
    for (const dir of sortedDirs) {
      try {
        if (fs.existsSync(dir) && fs.readdirSync(dir).length === 0) {
          fs.rmdirSync(dir);
        }
      } catch {}
    }
    return freedBytes;
  }

  function deleteItem(id) {
    const existing = db.prepare('SELECT * FROM videos WHERE id = ?').get(Number(id));
    if (!existing) return false;
    const ok = db.prepare('DELETE FROM videos WHERE id = ?').run(Number(id)).changes > 0;
    if (ok) {
      fts.deleteVideoRow(Number(id));
      // Purge any orphan compound_tasks targeting this deleted video
      try {
        db.prepare("DELETE FROM compound_tasks WHERE (target_type = 'video' AND target_id = ?) OR (video_key != '' AND video_key = ?)")
          .run(Number(id), existing.video_key || '');
      } catch {}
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
              user_deleted: 1,
            },
          ]);
        } catch {}
      }
      syncCatalogIndex();
    }
    return ok;
  }

  function deleteItemWithCleanup(id, mediaDir = '') {
    const existing = db.prepare('SELECT * FROM videos WHERE id = ?').get(Number(id));
    if (!existing) return { deleted: false, freed_bytes: 0 };
    const deleted = deleteItem(id);
    if (!deleted) return { deleted: false, freed_bytes: 0 };
    const freedBytes = cleanupVideoMediaAssets(existing, mediaDir);
    return { deleted: true, freed_bytes: freedBytes };
  }

  function setLocalVideoPath(id, relPath, opts = {}) {
    const existing = db.prepare('SELECT id, video_key FROM videos WHERE id = ?').get(Number(id));
    const cleanPath = String(relPath || '').trim();
    const markReleased = cleanPath ? 0 : (opts.markReleased === false ? 0 : 1);
    const now = new Date().toISOString();
    db.prepare('UPDATE videos SET local_video_path = ?, media_released = ?, updated_at = ? WHERE id = ?')
      .run(cleanPath, markReleased, now, Number(id));
    if (markReleased === 1 && existing) {
      try {
        markSourceMediaReleasedInNotes(Number(id), existing.video_key || '');
      } catch {}
    }
    return getItemById(id);
  }

  function updateVideoMediaMeta(id, patch = {}) {
    const existing = getItemById(id);
    if (!existing) return null;
    const now = new Date().toISOString();
    const sets = ['updated_at = ?'];
    const vals = [now];
    if (patch.local_video_path !== undefined) {
      const cleanLocal = String(patch.local_video_path || '').trim();
      sets.push('local_video_path = ?');
      vals.push(cleanLocal);
      if (cleanLocal) {
        sets.push('media_released = ?');
        vals.push(0);
      } else if (patch.media_released !== undefined) {
        sets.push('media_released = ?');
        vals.push(patch.media_released ? 1 : 0);
      }
    } else if (patch.media_released !== undefined) {
      sets.push('media_released = ?');
      vals.push(patch.media_released ? 1 : 0);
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
    if (patch.music_meta !== undefined) {
      const nextMusic = patch.music_meta === null
        ? null
        : patch.replace_music_meta
          ? normalizeMusicMeta(patch.music_meta)
          : mergeMusicMeta(existing.music_meta, patch.music_meta);
      sets.push('music_meta_json = ?');
      vals.push(nextMusic ? JSON.stringify(nextMusic) : '{}');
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
        setLocalVideoPath(id, '', { markReleased: true });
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
        const delRes = deleteItemWithCleanup(id, baseMedia);
        if (delRes.deleted) {
          freedBytes += delRes.freed_bytes || 0;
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
      ? db.prepare('SELECT video_key, source_list, user_deleted FROM cold_archive WHERE platform = ?').all(p)
      : db.prepare('SELECT video_key, source_list, user_deleted FROM cold_archive').all();
    const coldSources = new Map();
    const userDeleted = new Set();
    for (const r of coldRows) {
      coldSources.set(r.video_key, r.source_list || '收藏');
      if (Number(r.user_deleted || 0) === 1) userDeleted.add(r.video_key);
    }
    return {
      penetrated: new Set(penetratedRows.map((r) => r.video_key)),
      l1Failed: new Set(penetratedRows.filter((r) => r.penetration_level === 'L1').map((r) => r.video_key)),
      cold: new Set(coldRows.map((r) => r.video_key)),
      coldSources,
      userDeleted,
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
    const checkDelStmt = db.prepare('SELECT user_deleted FROM cold_archive WHERE video_key = ?');
    const stmt = db.prepare(`
      INSERT OR REPLACE INTO cold_archive (
        video_key, platform, video_id, title, author, url, source_list,
        digg_count, comment_count, value_score, published_at, seen_at, user_deleted
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    let count = 0;
    db.exec('BEGIN');
    try {
      for (const it of items) {
        if (!it?.video_key) continue;
        const prev = checkDelStmt.get(it.video_key);
        const stickyDeleted = (prev && Number(prev.user_deleted || 0) === 1) || Number(it.user_deleted || 0) === 1 ? 1 : 0;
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
          now,
          stickyDeleted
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

  const distilleryRepo = createDistilleryRepo({
    db,
    distilleryDir,
    distilleryAssetsDir,
    fts,
    safeJsonParse,
    syncFtsNoteById,
  });
  const {
    markSourceVideoReleasedInNotes,
    markSourceMediaReleasedInNotes,
    reconcileDistilleryMirrors,
    getDistilledNoteById,
    listDistilledNotes,
    createDistilledNote,
    updateDistilledNote,
    deleteDistilledNote,
    getDistilleryStats,
  } = distilleryRepo;

  const clipProAssetsRepo = createClipProAssetsRepo({
    db,
    dataDir,
    safeJsonParse,
    getItemById,
  });
  const {
    listClipProTemplates,
    getClipProTemplateById,
    upsertClipProTemplate,
    updateClipProTemplate,
    deleteClipProTemplate,
    listClipProFragments,
    getClipProFragmentById,
    upsertClipProFragment,
    updateClipProFragment,
    deleteClipProFragment,
    listClipProProductions,
    getClipProProductionById,
    upsertClipProProduction,
    updateClipProProduction,
    deleteClipProProduction,
    syncDispatchPackagesToProductions,
    getProductionPipelineStats,
    listPublishMetrics,
    upsertPublishMetric,
    commitPublishMetricsBatch,
    deletePublishMetric,
    getPendingMetricsTasks,
    getPublishAnalyticsDashboard,
    createAgentJob,
    listAgentJobs,
    getAgentJobById,
    updateAgentJob,
    deleteAgentJob,
    listClipProFormats,
    getClipProFormatById,
    upsertClipProFormat,
    updateClipProFormat,
    deleteClipProFormat,
    listClipProMusicAssets,
    getClipProMusicAssetById,
    upsertClipProMusicAsset,
    updateClipProMusicAsset,
    deleteClipProMusicAsset,
    purgeUncuratedRadarMusic,
    recordLyriaUsage,
    getLyriaLedgerSummary,
    listClipProTrendItems,
    replaceClipProTrendItems,
    updateClipProTrendDetail,
    toggleClipProTrendStar,
    listClipProProjects,
    getClipProProjectById,
    upsertClipProProject,
    updateClipProProject,
    deleteClipProProject,
    listClipProIdeas,
    getClipProIdeaById,
    upsertClipProIdea,
    updateClipProIdea,
    deleteClipProIdea,
    promoteVideoToClipProAssets,
    getClipProAssetsStats,
    getClipProAssetsOverview,
  } = clipProAssetsRepo;

  const compoundRepo = createCompoundRepo({
    db,
    hydrateRow,
    selectJoinedBase,
    selectJoinedCompact,
    syncCatalogIndex,
    getItemById,
    listItems,
    getSetting,
    setSetting,
  });
  const {
    listFollowedCreators,
    updateFollowedCreator,
    getBenchmarkCreatorsDeepDive,
    upsertFollowedCreator,
    reconcileCreatorZoneFlags,
    repatriateBenchmarkCreator,
    removeFollowedCreator,
    setVideoWorkspaceScope,
    saveVideoDeconstruct,
    listCompoundTasks,
    enqueueCompoundTask,
    updateCompoundTask,
    deleteCompoundTask,
    getCreatorPersona,
    saveCreatorPersona,
    getCompoundStudioOverview,
    markCreatorSynced,
    listCreatorZoneItems,
  } = compoundRepo;

  const DEFAULT_CLIPPRO_PREFS = {
    workspace_mode: 'knowledge', // 'knowledge' | 'work'
    hide_from_vault_on_benchmark: true, // true = 设为对标时从知识库隐身防混杂；false = 知识库与 Pro 双端共存
    auto_promote_music: true, // 视频入 Pro 时自动把已穿透的音轨与 BPM 写入热门音乐库
    default_pro_tab: 'benchmark', // 'benchmark' | 'ppt' | 'motion' | 'music' | 'templates' | 'studio'
    left_sidebar_collapsed: false,
    right_drawer_open: false,
    effect_autoplay_mode: 'hover', // 'hover' | 'click' | 'always'
    compact_card_density: 'comfortable', // 'comfortable' | 'compact'
    preferred_agent: 'codex', // 'codex' | 'doubao' | 'workbuddy' | 'claude' | 'custom'
    pinned_nav_ids: [], // 左侧置顶导航 ID，如 ['ppt', 'motion']
    pinned_motion_ids: [], // 置顶/收藏的动效 ID
    pinned_popost_ids: [], // 置顶/收藏的 Popost 模板 ID
    show_basic_motions: false, // 默认隐藏简单入门CSS玩具，仅展示导演级高阶动效与Clip招牌特效
    enable_rift_transition: true, // 进入导演舱时启用中轴光裂双门退场转场
  };

  function normalizeStrArr(raw, max = 200) {
    if (!Array.isArray(raw)) return [];
    return [...new Set(raw.map((x) => String(x || '').trim()).filter(Boolean))].slice(0, max);
  }

  function getClipProPrefs() {
    const saved = getSetting('clippro_prefs', {}) || {};
    const validTabs = ['pipeline', 'discover', 'scripts', 'studio', 'benchmark', 'trends', 'motion', 'templates', 'music', 'ppt'];
    const validAutoplay = ['hover', 'click', 'always'];
    const validAgents = ['codex', 'doubao', 'workbuddy', 'claude', 'custom'];
    return {
      workspace_mode: saved.workspace_mode === 'work' ? 'work' : 'knowledge',
      hide_from_vault_on_benchmark:
        saved.hide_from_vault_on_benchmark !== undefined ? Boolean(saved.hide_from_vault_on_benchmark) : true,
      auto_promote_music: saved.auto_promote_music !== undefined ? Boolean(saved.auto_promote_music) : true,
      default_pro_tab: validTabs.includes(saved.default_pro_tab) ? saved.default_pro_tab : 'pipeline',
      dispatch_packages_dir: String(saved.dispatch_packages_dir || '').trim().slice(0, 400),
      wip_limit: Math.max(1, Math.min(10, Number(saved.wip_limit || 3) || 3)),
      left_sidebar_collapsed: Boolean(saved.left_sidebar_collapsed),
      right_drawer_open: Boolean(saved.right_drawer_open),
      effect_autoplay_mode: validAutoplay.includes(saved.effect_autoplay_mode) ? saved.effect_autoplay_mode : 'hover',
      compact_card_density: saved.compact_card_density === 'compact' ? 'compact' : 'comfortable',
      preferred_agent: validAgents.includes(saved.preferred_agent) ? saved.preferred_agent : 'codex',
      pinned_nav_ids: normalizeStrArr(saved.pinned_nav_ids, 12),
      pinned_motion_ids: normalizeStrArr(saved.pinned_motion_ids, 200),
      pinned_popost_ids: normalizeStrArr(saved.pinned_popost_ids, 200),
      music_board_pins: (() => {
        const raw = saved.music_board_pins && typeof saved.music_board_pins === 'object' ? saved.music_board_pins : {};
        const out = {};
        for (const [k, v] of Object.entries(raw)) {
          if (typeof k !== 'string' || !Array.isArray(v)) continue;
          out[k.slice(0, 32)] = [...new Set(v.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 200);
        }
        return out;
      })(),
      hidden_template_video_ids: Array.isArray(saved.hidden_template_video_ids)
        ? [...new Set(saved.hidden_template_video_ids.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0))].slice(0, 500)
        : [],
      show_basic_motions: Boolean(saved.show_basic_motions),
      enable_rift_transition: saved.enable_rift_transition !== undefined ? Boolean(saved.enable_rift_transition) : true,
      music_radar: saved.music_radar && typeof saved.music_radar === 'object' ? saved.music_radar : {},
      trends_radar: {
        auto_sync_enabled: saved.trends_radar?.auto_sync_enabled !== undefined ? Boolean(saved.trends_radar.auto_sync_enabled) : true,
        interval_days: Math.max(1, Math.min(30, Number(saved.trends_radar?.interval_days || 7) || 7)),
        last_sync_at: String(saved.trends_radar?.last_sync_at || ''),
        board_status: saved.trends_radar?.board_status && typeof saved.trends_radar.board_status === 'object' ? saved.trends_radar.board_status : {},
      },
      lyria_original: {
        auto_generate_enabled: Boolean(saved.lyria_original?.auto_generate_enabled),
        target_scope: ['favorites', 'starred', 'keep'].includes(saved.lyria_original?.target_scope)
          ? saved.lyria_original.target_scope
          : 'favorites',
        interval_hours: Math.max(1, Math.min(168, Number(saved.lyria_original?.interval_hours || 24) || 24)),
        max_per_run: Math.max(1, Math.min(5, Number(saved.lyria_original?.max_per_run || 2) || 2)),
        daily_cap_usd: Math.max(0.08, Math.min(20, Number(saved.lyria_original?.daily_cap_usd || 0.4) || 0.4)),
        monthly_cap_usd: Math.max(0.16, Math.min(100, Number(saved.lyria_original?.monthly_cap_usd || 5.0) || 5.0)),
        credit_total_usd: Math.max(0, Math.min(10000, Number(saved.lyria_original?.credit_total_usd ?? 300) || 0)),
        credit_expires_at: String(saved.lyria_original?.credit_expires_at || ''),
        last_run_at: String(saved.lyria_original?.last_run_at || ''),
        last_run_summary: String(saved.lyria_original?.last_run_summary || ''),
      },
    };
  }

  function saveClipProPrefs(patch = {}) {
    const cur = getClipProPrefs();
    const merged = {
      ...cur,
      ...(patch && typeof patch === 'object' ? patch : {}),
    };
    setSetting('clippro_prefs', merged);
    return getClipProPrefs();
  }

  function ingestVideoToPro(videoId, opts = {}) {
    const video = getItemById(Number(videoId));
    if (!video || video.is_demo) return null;
    const prefs = getClipProPrefs();
    const validRoles = ['benchmark', 'material', 'inspiration'];
    const role = validRoles.includes(String(opts.role || '').trim()) ? String(opts.role).trim() : 'benchmark';
    const hideFromVault =
      opts.hide_from_vault !== undefined
        ? Boolean(opts.hide_from_vault)
        : (role === 'benchmark' ? prefs.hide_from_vault_on_benchmark : false);
    const now = new Date().toISOString();

    db.prepare(`
      UPDATE videos
      SET pro_linked = 1, pro_role = ?, updated_at = ?
      WHERE id = ?
    `).run(role, now, video.id);

    if (hideFromVault) {
      setVideoWorkspaceScope([video.id], 'benchmark', {
        deconstruct_status: opts.deconstruct_mode === 'now' ? 'queued_now' : opts.deconstruct_mode === 'next' ? 'queued_next' : undefined,
        benchmark_note: opts.benchmark_note,
        benchmark_niche: opts.benchmark_niche,
      });
    } else if (opts.restore_to_vault) {
      setVideoWorkspaceScope([video.id], 'vault');
      db.prepare('UPDATE videos SET pro_linked = 1, pro_role = ?, updated_at = ? WHERE id = ?').run(role, now, video.id);
    }

    const includeMusic = opts.include_music !== undefined ? Boolean(opts.include_music) : prefs.auto_promote_music;
    let promoted = null;
    if (includeMusic && (video.music_meta?.local_audio_path || video.music_meta?.title)) {
      promoted = promoteVideoToClipProAssets(video.id, { include_music: true, include_format: false });
    }

    let idea = null;
    const noteText = String(opts.note || '').trim();
    if (noteText) {
      const tsSec = Number(opts.timestamp_sec);
      const tsTag = Number.isFinite(tsSec) && tsSec >= 0
        ? `${String(Math.floor(tsSec / 60)).padStart(2, '0')}:${String(Math.floor(tsSec % 60)).padStart(2, '0')}`
        : '';
      const ideaTitle = String(opts.idea_title || '').trim() || `${tsTag ? `[${tsTag}] ` : ''}${video.title.slice(0, 34)}`;
      idea = upsertClipProIdea({
        title: ideaTitle,
        content: noteText,
        kind: role === 'benchmark' ? 'hook' : 'idea',
        tags: [role === 'benchmark' ? '对标拆解' : '视频灵感', ...(video.tags || []).slice(0, 3)],
        linked_video_ids: [video.id],
        reference_urls: video.url ? [video.url] : [],
      });
    }

    let task = null;
    if (opts.deconstruct_mode === 'now' || opts.deconstruct_mode === 'next') {
      task = enqueueCompoundTask({
        target_type: 'video',
        target_id: video.id,
        video_key: video.video_key,
        platform: video.platform,
        title: video.title,
        url: video.url,
        author: video.author,
        mode: opts.deconstruct_mode,
      });
    }

    return {
      video: getItemById(video.id),
      role,
      hide_from_vault: hideFromVault,
      music_asset: promoted?.music_asset || null,
      idea,
      task,
    };
  }

  function getStats() {
    // Lightweight SQL projection: skips raw_text, transcript, keyframes_json, comments_json, steps_json, deconstruct_json
    const allRows = db.prepare(selectStatsProjection).all();
    const followedCreators = listFollowedCreators('follow');
    const followSecSet = new Set(
      followedCreators
        .filter((c) => c.sec_uid)
        .map((c) => `${String(c.platform || 'douyin').trim().toLowerCase()}:${String(c.sec_uid).trim()}`)
    );
    const followNickSet = new Set(
      followedCreators
        .filter((c) => c.nickname)
        .map((c) => `${String(c.platform || 'douyin').trim().toLowerCase()}:${String(c.nickname).trim().toLowerCase()}`)
    );
    const benchCreators = listFollowedCreators('benchmark');
    const pendingBenchTasks = db.prepare("SELECT COUNT(*) AS cnt FROM compound_tasks WHERE status IN ('pending', 'running')").get();

    const counts = { all: 0, inbox: 0, todo: 0, done: 0, trash: 0, starred: 0, high_rating: 0, demo: 0 };
    const levels = { L4: 0, L3: 0, L2: 0, L1: 0, L0: 0 };
    const platformMap = new Map();
    const catMap = new Map();
    const authorMap = new Map();
    const tagMap = new Map();
    const dayMap = new Map();
    let creatorZoneCount = 0;
    const compoundStats = {
      creators_count: benchCreators.length,
      videos_count: 0,
      deconstructed_count: 0,
      queued_now_count: 0,
      queued_next_count: 0,
      pending_tasks_count: Number(pendingBenchTasks?.cnt || 0),
    };

    for (const row of allRows) {
      const isBench = row.workspace_scope === 'benchmark';
      const isDemo = Boolean(row.is_demo);
      const status = row.status || 'inbox';

      if (isBench) {
        if (status !== 'trash' && !isDemo) {
          compoundStats.videos_count += 1;
          const ds = row.deconstruct_status || 'none';
          if (ds === 'done') compoundStats.deconstructed_count += 1;
          else if (ds === 'queued_now' || ds === 'running') compoundStats.queued_now_count += 1;
          else if (ds === 'queued_next') compoundStats.queued_next_count += 1;
        }
        continue;
      }

      if (isDemo) counts.demo += 1;
      if (status === 'trash') { counts.trash += 1; continue; }
      counts.all += 1;
      if (status === 'inbox') counts.inbox += 1;
      else if (status === 'todo') counts.todo += 1;
      else if (status === 'done') counts.done += 1;
      if (row.starred) counts.starred += 1;
      const rating = Number(row.rating || 0);
      if (rating >= 4) counts.high_rating += 1;

      const author = row.author || '';
      const rowPlat = String(row.platform || 'douyin').trim().toLowerCase();
      if (
        !isDemo &&
        ((row.author_sec_uid && followSecSet.has(`${rowPlat}:${String(row.author_sec_uid).trim()}`)) ||
          (author && followNickSet.has(`${rowPlat}:${author.toLowerCase()}`)))
      ) {
        creatorZoneCount += 1;
      }

      const pLvl = row.penetration_level || 'L1';
      const lvl = levels[pLvl] !== undefined ? pLvl : 'L1';
      levels[lvl] += 1;

      const plat = row.platform || 'douyin';
      platformMap.set(plat, (platformMap.get(plat) || 0) + 1);
      const cat = row.custom_category ? row.custom_category : (row.category || '未分类');
      catMap.set(cat, (catMap.get(cat) || 0) + 1);
      if (author) {
        const authorKey = `${plat}:${author.toLowerCase()}`;
        const a = authorMap.get(authorKey) || { name: author, platform: plat, count: 0, sum: 0, rated: 0 };
        a.count += 1;
        if (rating > 0) { a.sum += rating; a.rated += 1; }
        authorMap.set(authorKey, a);
      }
      const customTags = safeJsonParse(row.custom_tags_json, []);
      const tags = Array.isArray(customTags) && customTags.length > 0 ? customTags : safeJsonParse(row.tags_json, []);
      if (Array.isArray(tags)) {
        for (const t of tags) tagMap.set(t, (tagMap.get(t) || 0) + 1);
      }
      if (row.collected_at) dayMap.set(row.collected_at, (dayMap.get(row.collected_at) || 0) + 1);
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
      followed_creators: followedCreators,
      creator_zone_count: creatorZoneCount,
      compound_stats: compoundStats,
      distillery_stats: getDistilleryStats(),
      clippro_assets_stats: getClipProAssetsStats(),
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
    saveReaderProfile,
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
    deleteItemWithCleanup,
    ftsEnabled: fts.enabled,
    rebuildFtsIndex: () => fts.rebuildIfNeeded(true),
    getPlatforms,
    listFollowedCreators,
    updateFollowedCreator,
    getBenchmarkCreatorsDeepDive,
    upsertFollowedCreator,
    reconcileCreatorZoneFlags,
    repatriateBenchmarkCreator,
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
    reconcileDistilleryMirrors,
    listDistilledNotes,
    getDistilledNoteById,
    createDistilledNote,
    updateDistilledNote,
    deleteDistilledNote,
    getDistilleryStats,
    listClipProTemplates,
    getClipProTemplateById,
    upsertClipProTemplate,
    updateClipProTemplate,
    deleteClipProTemplate,
    listClipProFragments,
    getClipProFragmentById,
    upsertClipProFragment,
    updateClipProFragment,
    deleteClipProFragment,
    listClipProProductions,
    getClipProProductionById,
    upsertClipProProduction,
    updateClipProProduction,
    deleteClipProProduction,
    syncDispatchPackagesToProductions,
    getProductionPipelineStats,
    listPublishMetrics,
    upsertPublishMetric,
    commitPublishMetricsBatch,
    deletePublishMetric,
    getPendingMetricsTasks,
    getPublishAnalyticsDashboard,
    createAgentJob,
    listAgentJobs,
    getAgentJobById,
    updateAgentJob,
    deleteAgentJob,
    listClipProFormats,
    getClipProFormatById,
    upsertClipProFormat,
    updateClipProFormat,
    deleteClipProFormat,
    listClipProMusicAssets,
    getClipProMusicAssetById,
    upsertClipProMusicAsset,
    updateClipProMusicAsset,
    deleteClipProMusicAsset,
    purgeUncuratedRadarMusic,
    recordLyriaUsage,
    getLyriaLedgerSummary,
    listClipProTrendItems,
    replaceClipProTrendItems,
    updateClipProTrendDetail,
    toggleClipProTrendStar,
    listClipProProjects,
    getClipProProjectById,
    upsertClipProProject,
    updateClipProProject,
    deleteClipProProject,
    listClipProIdeas,
    getClipProIdeaById,
    upsertClipProIdea,
    updateClipProIdea,
    deleteClipProIdea,
    promoteVideoToClipProAssets,
    getClipProAssetsStats,
    getClipProAssetsOverview,
    getClipProPrefs,
    saveClipProPrefs,
    ingestVideoToPro,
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

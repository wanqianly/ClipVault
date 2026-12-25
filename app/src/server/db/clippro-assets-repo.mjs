import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { MUSIC_COMPLIANCE_NOTE } from '../parser.mjs';

function makeSlug(prefix, rawKey = '') {
  const clean = String(rawKey || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  const hash = crypto.createHash('sha1').update(String(rawKey || `${Date.now()}-${Math.random()}`)).digest('hex').slice(0, 8);
  return clean ? `${prefix}_${clean}_${hash}` : `${prefix}_${hash}`;
}

function parseDurationSec(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return Number(raw.toFixed(2));
  const str = String(raw || '').trim();
  if (!str) return 0;
  if (/^\d+(\.\d+)?$/.test(str)) return Number(Number(str).toFixed(2));
  const parts = str.split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
  if (parts.length === 2) return Number((parts[0] * 60 + parts[1]).toFixed(2));
  if (parts.length === 3) return Number((parts[0] * 3600 + parts[1] * 60 + parts[2]).toFixed(2));
  return 0;
}

function normStrList(val, max = 24) {
  if (!Array.isArray(val)) return [];
  return [...new Set(val.map((v) => String(v || '').trim()).filter(Boolean))].slice(0, max);
}

function normNumList(val, max = 200) {
  if (!Array.isArray(val)) return [];
  return val
    .map((v) => Number(v))
    .filter((n) => Number.isFinite(n))
    .slice(0, max)
    .map((n) => Number(n.toFixed(3)));
}

function normIdList(val, max = 64) {
  if (!Array.isArray(val)) return [];
  return [...new Set(val.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))].slice(0, max);
}

function normJsonObject(val) {
  return val && typeof val === 'object' && !Array.isArray(val) ? val : {};
}

function normJsonArray(val, max = 64) {
  return Array.isArray(val) ? val.slice(0, max) : [];
}

function aspectToResolution(aspect) {
  const a = String(aspect || '9:16').trim();
  if (a === '16:9') return '1920x1080';
  if (a === '1:1') return '1080x1080';
  if (a === '3:4') return '1080x1440';
  if (a === '4:3') return '1440x1080';
  return '1080x1920';
}

export function createClipProAssetsRepo({ db, dataDir, safeJsonParse, getItemById }) {
  const clipproDir = path.join(dataDir, 'clippro');
  const projectsDir = path.join(clipproDir, 'projects');

  const hydrateTemplate = (row) => {
    if (!row) return null;
    const previewImages = safeJsonParse(row.preview_images_json, []);
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      asset_type: row.asset_type || 'video_template',
      source_plugin: row.source_plugin || 'manual',
      source_video_id: Number(row.source_video_id || 0),
      source_video_key: row.source_video_key || '',
      aspect_ratio: row.aspect_ratio || '9:16',
      duration_sec: Number(row.duration_sec || 0),
      preview_image_path: row.preview_image_path || (Array.isArray(previewImages) && previewImages[0]) || '',
      preview_images: Array.isArray(previewImages) ? previewImages : [],
      manifest_path: row.manifest_path || '',
      source_file_path: row.source_file_path || '',
      pack_source: row.pack_source || 'local',
      spec: safeJsonParse(row.spec_json, {}),
      slots: safeJsonParse(row.slots_json, []),
      tags: safeJsonParse(row.tags_json, []),
      notes: row.notes || '',
      starred: Boolean(row.starred),
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  };

  const hydrateFormat = (row) => {
    if (!row) return null;
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      source_video_id: Number(row.source_video_id || 0),
      source_video_key: row.source_video_key || '',
      aspect_ratio: row.aspect_ratio || '9:16',
      fps: Number(row.fps || 30),
      resolution: row.resolution || aspectToResolution(row.aspect_ratio),
      hook_type: row.hook_type || '',
      pacing_bpm: Number(row.pacing_bpm || 0),
      subtitle_style: safeJsonParse(row.subtitle_style_json, {}),
      structure_beats: safeJsonParse(row.structure_beats_json, []),
      color_palette: safeJsonParse(row.color_palette_json, []),
      notes: row.notes || '',
      starred: Boolean(row.starred),
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  };

  const hydrateMusic = (row) => {
    if (!row) return null;
    const rawStatus = String(row.curation_status || 'inbox').trim().toLowerCase();
    const curationStatus = ['keep', 'inbox', 'discard'].includes(rawStatus) ? rawStatus : 'inbox';
    return {
      id: row.id,
      slug: row.slug,
      source_video_id: Number(row.source_video_id || 0),
      source_video_key: row.source_video_key || '',
      title: row.title,
      author: row.author || '',
      platform: row.platform || '',
      audio_path: row.audio_path || '',
      instrumental_path: row.instrumental_path || '',
      vocals_path: row.vocals_path || '',
      separation_model: row.separation_model || '',
      published_at: row.published_at || '',
      viral_period: row.viral_period || '',
      viral_start_sec: Number(row.viral_start_sec || 0),
      viral_end_sec: Number(row.viral_end_sec || 0),
      recommend_score: Number(row.recommend_score || 0),
      recommend_reason: row.recommend_reason || '',
      curation_status: curationStatus,
      source_url: row.source_url || '',
      chart_source: row.chart_source || '',
      chart_rank: Number(row.chart_rank || 0),
      bvid: row.bvid || '',
      song_id: row.song_id || '',
      scene_board: row.scene_board || '',
      duration_sec: Number(row.duration_sec || 0),
      bpm: Number(row.bpm || 0),
      beat_confidence: Number(row.beat_confidence || 0),
      energy_profile: safeJsonParse(row.energy_profile_json, []),
      beat_markers_sec: safeJsonParse(row.beat_markers_json, []),
      highlight_beats_sec: safeJsonParse(row.highlight_beats_json, []),
      mood_tags: safeJsonParse(row.mood_tags_json, []),
      ai_original_path: row.ai_original_path || '',
      ai_original_model: row.ai_original_model || '',
      ai_original_prompt: row.ai_original_prompt || '',
      ai_original_bpm: Number(row.ai_original_bpm || 0),
      ai_original_duration_sec: Number(row.ai_original_duration_sec || 0),
      ai_original_created_at: row.ai_original_created_at || '',
      copyright_tier: (row.copyright_tier === 'green' || row.copyright_tier === 'yellow')
        ? row.copyright_tier
        : (row.ai_original_path ? 'green' : 'yellow'),
      compliance_note: row.compliance_note || MUSIC_COMPLIANCE_NOTE,
      starred: Boolean(row.starred),
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  };

  const hydrateProject = (row) => {
    if (!row) return null;
    return {
      id: row.id,
      slug: row.slug,
      name: row.name,
      project_kind: row.project_kind || 'video',
      target_editor: row.target_editor || 'popost',
      project_dir: row.project_dir || '',
      draft_path: row.draft_path || '',
      template_id: Number(row.template_id || 0),
      format_id: Number(row.format_id || 0),
      music_asset_id: Number(row.music_asset_id || 0),
      idea_id: Number(row.idea_id || 0),
      source_video_ids: safeJsonParse(row.source_video_ids_json, []),
      source_note_ids: safeJsonParse(row.source_note_ids_json, []),
      status: row.status || 'draft',
      output_video_path: row.output_video_path || '',
      contact_sheet_path: row.contact_sheet_path || '',
      qa_report: safeJsonParse(row.qa_report_json, {}),
      revision: Number(row.revision || 1),
      notes: row.notes || '',
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  };

  const hydrateIdea = (row) => {
    if (!row) return null;
    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      content: row.content || '',
      kind: row.kind || 'idea',
      status: row.status || 'inbox',
      priority: row.priority || 'normal',
      tags: safeJsonParse(row.tags_json, []),
      linked_video_ids: safeJsonParse(row.linked_video_ids_json, []),
      linked_note_ids: safeJsonParse(row.linked_note_ids_json, []),
      linked_template_id: Number(row.linked_template_id || 0),
      reference_urls: safeJsonParse(row.reference_urls_json, []),
      pinned: Boolean(row.pinned),
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  };

  const TABLE_CONFIG = {
    template: { table: 'clippro_templates', hydrate: hydrateTemplate },
    format: { table: 'clippro_formats', hydrate: hydrateFormat },
    music: { table: 'clippro_music_assets', hydrate: hydrateMusic },
    project: { table: 'clippro_projects', hydrate: hydrateProject },
    idea: { table: 'clippro_ideas', hydrate: hydrateIdea },
  };

  // --- Templates ---
  function listClipProTemplates(filters = {}) {
    const rows = db.prepare('SELECT * FROM clippro_templates ORDER BY starred DESC, updated_at DESC, id DESC').all();
    const q = String(filters.q || '').trim().toLowerCase();
    const assetType = String(filters.asset_type || '').trim().toLowerCase();
    return rows.map(hydrateTemplate).filter((item) => {
      if (filters.starred === '1' || filters.starred === true) {
        if (!item.starred) return false;
      }
      if (assetType && assetType !== 'all' && item.asset_type !== assetType) {
        return false;
      }
      if (q) {
        const hay = `${item.name} ${item.asset_type} ${item.source_plugin} ${item.notes} ${item.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function getClipProTemplateById(id) {
    return hydrateTemplate(db.prepare('SELECT * FROM clippro_templates WHERE id = ?').get(Number(id)));
  }

  function upsertClipProTemplate(input = {}) {
    const now = new Date().toISOString();
    const slug = String(input.slug || '').trim() || makeSlug('tpl', input.source_video_key || input.name || Date.now());
    const existing = db.prepare('SELECT * FROM clippro_templates WHERE slug = ?').get(slug);
    const name = String(input.name ?? existing?.name ?? '').trim().slice(0, 140) || '未命名模板';
    const assetType = String(input.asset_type ?? existing?.asset_type ?? 'video_template').trim().slice(0, 32) || 'video_template';
    const sourcePlugin = String(input.source_plugin ?? existing?.source_plugin ?? 'manual').trim().slice(0, 48);
    const sourceVideoId = Number(input.source_video_id ?? existing?.source_video_id ?? 0) || 0;
    const sourceVideoKey = String(input.source_video_key ?? existing?.source_video_key ?? '').trim().slice(0, 180);
    const aspectRatio = String(input.aspect_ratio ?? existing?.aspect_ratio ?? '9:16').trim().slice(0, 16) || '9:16';
    const durationSec = Number(input.duration_sec ?? existing?.duration_sec ?? 0) || 0;
    const previewImages = input.preview_images !== undefined ? normStrList(input.preview_images, 64) : safeJsonParse(existing?.preview_images_json, []);
    const previewImagePath = String(input.preview_image_path ?? existing?.preview_image_path ?? previewImages[0] ?? '').trim().slice(0, 500);
    const manifestPath = String(input.manifest_path ?? existing?.manifest_path ?? '').trim().slice(0, 500);
    const sourceFilePath = String(input.source_file_path ?? existing?.source_file_path ?? '').trim().slice(0, 500);
    const packSource = String(input.pack_source ?? existing?.pack_source ?? 'local').trim().slice(0, 48) || 'local';
    const spec = input.spec !== undefined ? normJsonObject(input.spec) : safeJsonParse(existing?.spec_json, {});
    const slots = input.slots !== undefined ? normJsonArray(input.slots, 64) : safeJsonParse(existing?.slots_json, []);
    const tags = input.tags !== undefined ? normStrList(input.tags, 20) : safeJsonParse(existing?.tags_json, []);
    const notes = String(input.notes ?? existing?.notes ?? '').trim().slice(0, 1000);
    const starred = input.starred !== undefined ? (input.starred ? 1 : 0) : Number(existing?.starred || 0);

    if (existing) {
      db.prepare(`
        UPDATE clippro_templates
        SET name = ?, asset_type = ?, source_plugin = ?, source_video_id = ?, source_video_key = ?, aspect_ratio = ?,
            duration_sec = ?, preview_image_path = ?, preview_images_json = ?, manifest_path = ?,
            source_file_path = ?, pack_source = ?, spec_json = ?, slots_json = ?, tags_json = ?,
            notes = ?, starred = ?, updated_at = ?
        WHERE id = ?
      `).run(
        name,
        assetType,
        sourcePlugin,
        sourceVideoId,
        sourceVideoKey,
        aspectRatio,
        durationSec,
        previewImagePath,
        JSON.stringify(previewImages),
        manifestPath,
        sourceFilePath,
        packSource,
        JSON.stringify(spec),
        JSON.stringify(slots),
        JSON.stringify(tags),
        notes,
        starred,
        now,
        existing.id
      );
      return getClipProTemplateById(existing.id);
    }
    const res = db.prepare(`
      INSERT INTO clippro_templates (
        slug, name, asset_type, source_plugin, source_video_id, source_video_key, aspect_ratio, duration_sec,
        preview_image_path, preview_images_json, manifest_path, source_file_path, pack_source,
        spec_json, slots_json, tags_json, notes, starred, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      slug,
      name,
      assetType,
      sourcePlugin,
      sourceVideoId,
      sourceVideoKey,
      aspectRatio,
      durationSec,
      previewImagePath,
      JSON.stringify(previewImages),
      manifestPath,
      sourceFilePath,
      packSource,
      JSON.stringify(spec),
      JSON.stringify(slots),
      JSON.stringify(tags),
      notes,
      starred,
      now,
      now
    );
    return getClipProTemplateById(Number(res.lastInsertRowid));
  }

  function updateClipProTemplate(id, patch = {}) {
    const existing = db.prepare('SELECT * FROM clippro_templates WHERE id = ?').get(Number(id));
    if (!existing) return null;
    return upsertClipProTemplate({ ...hydrateTemplate(existing), ...patch, slug: existing.slug });
  }

  function deleteClipProTemplate(id) {
    return db.prepare('DELETE FROM clippro_templates WHERE id = ?').run(Number(id)).changes > 0;
  }

  // --- Formats ---
  function listClipProFormats(filters = {}) {
    const rows = db.prepare('SELECT * FROM clippro_formats ORDER BY starred DESC, updated_at DESC, id DESC').all();
    const q = String(filters.q || '').trim().toLowerCase();
    return rows.map(hydrateFormat).filter((item) => {
      if (filters.starred === '1' || filters.starred === true) {
        if (!item.starred) return false;
      }
      if (q) {
        const hay = `${item.name} ${item.aspect_ratio} ${item.hook_type} ${item.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function getClipProFormatById(id) {
    return hydrateFormat(db.prepare('SELECT * FROM clippro_formats WHERE id = ?').get(Number(id)));
  }

  function upsertClipProFormat(input = {}) {
    const now = new Date().toISOString();
    const slug = String(input.slug || '').trim() || makeSlug('fmt', input.source_video_key || input.name || Date.now());
    const existing = db.prepare('SELECT * FROM clippro_formats WHERE slug = ?').get(slug);
    const name = String(input.name ?? existing?.name ?? '').trim().slice(0, 140) || '未命名格式规范';
    const sourceVideoId = Number(input.source_video_id ?? existing?.source_video_id ?? 0) || 0;
    const sourceVideoKey = String(input.source_video_key ?? existing?.source_video_key ?? '').trim().slice(0, 180);
    const aspectRatio = String(input.aspect_ratio ?? existing?.aspect_ratio ?? '9:16').trim().slice(0, 16) || '9:16';
    const fps = Number(input.fps ?? existing?.fps ?? 30) || 30;
    const resolution = String(input.resolution ?? existing?.resolution ?? aspectToResolution(aspectRatio)).trim().slice(0, 24);
    const hookType = String(input.hook_type ?? existing?.hook_type ?? '').trim().slice(0, 48);
    const pacingBpm = Number(input.pacing_bpm ?? existing?.pacing_bpm ?? 0) || 0;
    const subtitleStyle = input.subtitle_style !== undefined ? normJsonObject(input.subtitle_style) : safeJsonParse(existing?.subtitle_style_json, {});
    const structureBeats = input.structure_beats !== undefined ? normJsonArray(input.structure_beats, 40) : safeJsonParse(existing?.structure_beats_json, []);
    const colorPalette = input.color_palette !== undefined ? normStrList(input.color_palette, 12) : safeJsonParse(existing?.color_palette_json, []);
    const notes = String(input.notes ?? existing?.notes ?? '').trim().slice(0, 1000);
    const starred = input.starred !== undefined ? (input.starred ? 1 : 0) : Number(existing?.starred || 0);

    if (existing) {
      db.prepare(`
        UPDATE clippro_formats
        SET name = ?, source_video_id = ?, source_video_key = ?, aspect_ratio = ?, fps = ?, resolution = ?,
            hook_type = ?, pacing_bpm = ?, subtitle_style_json = ?, structure_beats_json = ?,
            color_palette_json = ?, notes = ?, starred = ?, updated_at = ?
        WHERE id = ?
      `).run(
        name,
        sourceVideoId,
        sourceVideoKey,
        aspectRatio,
        fps,
        resolution,
        hookType,
        pacingBpm,
        JSON.stringify(subtitleStyle),
        JSON.stringify(structureBeats),
        JSON.stringify(colorPalette),
        notes,
        starred,
        now,
        existing.id
      );
      return getClipProFormatById(existing.id);
    }
    const res = db.prepare(`
      INSERT INTO clippro_formats (
        slug, name, source_video_id, source_video_key, aspect_ratio, fps, resolution, hook_type,
        pacing_bpm, subtitle_style_json, structure_beats_json, color_palette_json, notes, starred, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      slug,
      name,
      sourceVideoId,
      sourceVideoKey,
      aspectRatio,
      fps,
      resolution,
      hookType,
      pacingBpm,
      JSON.stringify(subtitleStyle),
      JSON.stringify(structureBeats),
      JSON.stringify(colorPalette),
      notes,
      starred,
      now,
      now
    );
    return getClipProFormatById(Number(res.lastInsertRowid));
  }

  function updateClipProFormat(id, patch = {}) {
    const existing = db.prepare('SELECT * FROM clippro_formats WHERE id = ?').get(Number(id));
    if (!existing) return null;
    return upsertClipProFormat({ ...hydrateFormat(existing), ...patch, slug: existing.slug });
  }

  function deleteClipProFormat(id) {
    return db.prepare('DELETE FROM clippro_formats WHERE id = ?').run(Number(id)).changes > 0;
  }

  // --- Music Assets ---
  function listClipProMusicAssets(filters = {}) {
    const rows = db.prepare('SELECT * FROM clippro_music_assets ORDER BY starred DESC, recommend_score DESC, updated_at DESC, id DESC').all();
    const q = String(filters.q || '').trim().toLowerCase();
    const statusFilter = String(filters.curation_status || 'all').trim().toLowerCase();
    const sceneFilter = String(filters.scene_board || 'all').trim().toLowerCase();
    return rows.map(hydrateMusic).filter((item) => {
      if (filters.starred === '1' || filters.starred === true) {
        if (!item.starred) return false;
      }
      if (statusFilter && statusFilter !== 'all' && item.curation_status !== statusFilter) {
        return false;
      }
      if (sceneFilter && sceneFilter !== 'all') {
        const sc = item.scene_board || (item.source_video_id > 0 || String(item.slug || '').startsWith('qmus_') ? 'penetrated' : '');
        if (sc !== sceneFilter) return false;
      }
      if (q) {
        const hay = `${item.title} ${item.author} ${item.platform} ${item.scene_board} ${item.chart_source} ${item.viral_period} ${item.recommend_reason} ${item.mood_tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function getClipProMusicAssetById(id) {
    return hydrateMusic(db.prepare('SELECT * FROM clippro_music_assets WHERE id = ?').get(Number(id)));
  }

  function upsertClipProMusicAsset(input = {}) {
    const now = new Date().toISOString();
    const slug = String(input.slug || '').trim() || makeSlug('mus', input.source_video_key || input.source_url || input.audio_path || input.title || Date.now());
    const existing = db.prepare('SELECT * FROM clippro_music_assets WHERE slug = ?').get(slug);
    const sourceVideoId = Number(input.source_video_id ?? existing?.source_video_id ?? 0) || 0;
    const sourceVideoKey = String(input.source_video_key ?? existing?.source_video_key ?? '').trim().slice(0, 180);
    const title = String(input.title ?? existing?.title ?? '').trim().slice(0, 160) || '未命名音乐资产';
    const author = String(input.author ?? existing?.author ?? '').trim().slice(0, 120);
    const platform = String(input.platform ?? existing?.platform ?? '').trim().slice(0, 32);
    const audioPath = String(input.audio_path ?? existing?.audio_path ?? '').trim().slice(0, 500);
    const instrumentalPath = String(input.instrumental_path ?? existing?.instrumental_path ?? '').trim().slice(0, 500);
    const vocalsPath = String(input.vocals_path ?? existing?.vocals_path ?? '').trim().slice(0, 500);
    const separationModel = String(input.separation_model ?? existing?.separation_model ?? '').trim().slice(0, 120);
    const publishedAt = String(input.published_at ?? existing?.published_at ?? '').trim().slice(0, 40);
    const viralPeriod = String(input.viral_period ?? existing?.viral_period ?? '').trim().slice(0, 80);
    const viralStartSec = Math.max(0, Number(input.viral_start_sec ?? existing?.viral_start_sec ?? 0) || 0);
    const viralEndSec = Math.max(0, Number(input.viral_end_sec ?? existing?.viral_end_sec ?? 0) || 0);
    const durationSec = Number(input.duration_sec ?? existing?.duration_sec ?? 0) || 0;
    const bpm = Number(input.bpm ?? existing?.bpm ?? 0) || 0;
    const beatConfidence = Number(input.beat_confidence ?? existing?.beat_confidence ?? 0) || 0;
    const rawRec = input.recommend_score ?? existing?.recommend_score;
    const autoRec = Math.min(98, Math.max(55, Math.round(62 + (bpm >= 85 && bpm <= 155 ? 14 : 6) + Math.min(16, beatConfidence * 22) + (viralEndSec > viralStartSec ? 6 : 0))));
    const recommendScore = rawRec !== undefined && rawRec !== null && Number(rawRec) > 0 ? Math.max(1, Math.min(100, Math.round(Number(rawRec)))) : autoRec;
    const recommendReason = String(input.recommend_reason ?? existing?.recommend_reason ?? '').trim().slice(0, 300);
    const rawCur = String(input.curation_status ?? existing?.curation_status ?? 'inbox').trim().toLowerCase();
    const curationStatus = ['keep', 'inbox', 'discard'].includes(rawCur) ? rawCur : 'inbox';
    const sourceUrl = String(input.source_url ?? existing?.source_url ?? '').trim().slice(0, 500);
    const chartSource = String(input.chart_source ?? existing?.chart_source ?? '').trim().slice(0, 80);
    const chartRank = Math.max(0, Math.round(Number(input.chart_rank ?? existing?.chart_rank ?? 0) || 0));
    const bvid = String(input.bvid ?? existing?.bvid ?? '').trim().slice(0, 32);
    const songId = String(input.song_id ?? existing?.song_id ?? '').trim().slice(0, 48);
    const sceneBoard = String(input.scene_board ?? existing?.scene_board ?? (sourceVideoId > 0 ? 'penetrated' : '')).trim().slice(0, 32);
    const energyProfile = input.energy_profile !== undefined ? normNumList(input.energy_profile, 128) : safeJsonParse(existing?.energy_profile_json, []);
    const beatMarkers = input.beat_markers_sec !== undefined ? normNumList(input.beat_markers_sec, 200) : safeJsonParse(existing?.beat_markers_json, []);
    const highlightBeats = input.highlight_beats_sec !== undefined ? normNumList(input.highlight_beats_sec, 48) : safeJsonParse(existing?.highlight_beats_json, []);
    const moodTags = input.mood_tags !== undefined ? normStrList(input.mood_tags, 16) : safeJsonParse(existing?.mood_tags_json, []);
    const aiOriginalPath = String(input.ai_original_path ?? existing?.ai_original_path ?? '').trim().slice(0, 500);
    const aiOriginalModel = String(input.ai_original_model ?? existing?.ai_original_model ?? '').trim().slice(0, 80);
    const aiOriginalPrompt = String(input.ai_original_prompt ?? existing?.ai_original_prompt ?? '').trim().slice(0, 2000);
    const aiOriginalBpm = Number(input.ai_original_bpm ?? existing?.ai_original_bpm ?? 0) || 0;
    const aiOriginalDurationSec = Number(input.ai_original_duration_sec ?? existing?.ai_original_duration_sec ?? 0) || 0;
    const aiOriginalCreatedAt = String(input.ai_original_created_at ?? existing?.ai_original_created_at ?? '').trim().slice(0, 48);
    const rawTier = String(input.copyright_tier ?? existing?.copyright_tier ?? '').trim().toLowerCase();
    const copyrightTier = rawTier === 'green' || rawTier === 'yellow' ? rawTier : (aiOriginalPath ? 'green' : 'yellow');
    const complianceNote = String(input.compliance_note ?? existing?.compliance_note ?? MUSIC_COMPLIANCE_NOTE).trim().slice(0, 400);
    const starred = input.starred !== undefined ? (input.starred ? 1 : 0) : Number(existing?.starred || 0);

    if (existing) {
      db.prepare(`
        UPDATE clippro_music_assets
        SET source_video_id = ?, source_video_key = ?, title = ?, author = ?, platform = ?, audio_path = ?,
            instrumental_path = ?, vocals_path = ?, separation_model = ?,
            published_at = ?, viral_period = ?, viral_start_sec = ?, viral_end_sec = ?,
            recommend_score = ?, recommend_reason = ?, curation_status = ?, source_url = ?,
            chart_source = ?, chart_rank = ?, bvid = ?, song_id = ?, scene_board = ?,
            duration_sec = ?, bpm = ?, beat_confidence = ?, energy_profile_json = ?, beat_markers_json = ?,
            highlight_beats_json = ?, mood_tags_json = ?,
            ai_original_path = ?, ai_original_model = ?, ai_original_prompt = ?,
            ai_original_bpm = ?, ai_original_duration_sec = ?, ai_original_created_at = ?, copyright_tier = ?,
            compliance_note = ?, starred = ?, updated_at = ?
        WHERE id = ?
      `).run(
        sourceVideoId,
        sourceVideoKey,
        title,
        author,
        platform,
        audioPath,
        instrumentalPath,
        vocalsPath,
        separationModel,
        publishedAt,
        viralPeriod,
        viralStartSec,
        viralEndSec,
        recommendScore,
        recommendReason,
        curationStatus,
        sourceUrl,
        chartSource,
        chartRank,
        bvid,
        songId,
        sceneBoard,
        durationSec,
        bpm,
        beatConfidence,
        JSON.stringify(energyProfile),
        JSON.stringify(beatMarkers),
        JSON.stringify(highlightBeats),
        JSON.stringify(moodTags),
        aiOriginalPath,
        aiOriginalModel,
        aiOriginalPrompt,
        aiOriginalBpm,
        aiOriginalDurationSec,
        aiOriginalCreatedAt,
        copyrightTier,
        complianceNote,
        starred,
        now,
        existing.id
      );
      return getClipProMusicAssetById(existing.id);
    }
    const res = db.prepare(`
      INSERT INTO clippro_music_assets (
        slug, source_video_id, source_video_key, title, author, platform, audio_path,
        instrumental_path, vocals_path, separation_model,
        published_at, viral_period, viral_start_sec, viral_end_sec,
        recommend_score, recommend_reason, curation_status, source_url,
        chart_source, chart_rank, bvid, song_id, scene_board,
        duration_sec, bpm, beat_confidence, energy_profile_json, beat_markers_json, highlight_beats_json,
        mood_tags_json, ai_original_path, ai_original_model, ai_original_prompt,
        ai_original_bpm, ai_original_duration_sec, ai_original_created_at, copyright_tier,
        compliance_note, starred, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      slug,
      sourceVideoId,
      sourceVideoKey,
      title,
      author,
      platform,
      audioPath,
      instrumentalPath,
      vocalsPath,
      separationModel,
      publishedAt,
      viralPeriod,
      viralStartSec,
      viralEndSec,
      recommendScore,
      recommendReason,
      curationStatus,
      sourceUrl,
      chartSource,
      chartRank,
      bvid,
      songId,
      sceneBoard,
      durationSec,
      bpm,
      beatConfidence,
      JSON.stringify(energyProfile),
      JSON.stringify(beatMarkers),
      JSON.stringify(highlightBeats),
      JSON.stringify(moodTags),
      aiOriginalPath,
      aiOriginalModel,
      aiOriginalPrompt,
      aiOriginalBpm,
      aiOriginalDurationSec,
      aiOriginalCreatedAt,
      copyrightTier,
      complianceNote,
      starred,
      now,
      now
    );
    return getClipProMusicAssetById(Number(res.lastInsertRowid));
  }

  function updateClipProMusicAsset(id, patch = {}) {
    const existing = db.prepare('SELECT * FROM clippro_music_assets WHERE id = ?').get(Number(id));
    if (!existing) return null;
    return upsertClipProMusicAsset({ ...hydrateMusic(existing), ...patch, slug: existing.slug });
  }

  function deleteClipProMusicAsset(id) {
    return db.prepare('DELETE FROM clippro_music_assets WHERE id = ?').run(Number(id)).changes > 0;
  }

  function purgeUncuratedRadarMusic(keepSlugs = []) {
    const keepSet = new Set(Array.isArray(keepSlugs) ? keepSlugs : []);
    const rows = db.prepare("SELECT id, slug FROM clippro_music_assets WHERE slug LIKE 'radar_%' AND starred = 0 AND curation_status = 'inbox'").all();
    let removed = 0;
    const delStmt = db.prepare('DELETE FROM clippro_music_assets WHERE id = ?');
    for (const r of rows) {
      if (!keepSet.has(r.slug)) {
        delStmt.run(r.id);
        removed += 1;
      }
    }
    return removed;
  }

  // --- Lyria 3.5 Local Usage Ledger (Honest local tracking, never fabricated balances) ---
  function recordLyriaUsage(entry = {}) {
    const now = new Date().toISOString();
    const res = db.prepare(`
      INSERT INTO clippro_lyria_ledger (
        music_asset_id, music_title, model, cost_usd, status, trigger_source,
        key_source, prompt_preview, output_path, error_message, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      Number(entry.music_asset_id || 0),
      String(entry.music_title || '').slice(0, 160),
      String(entry.model || 'lyria-3.5').slice(0, 64),
      Number(entry.cost_usd ?? 0.08) || 0,
      String(entry.status || 'ok').slice(0, 24),
      String(entry.trigger_source || 'manual').slice(0, 32),
      String(entry.key_source || '').slice(0, 48),
      String(entry.prompt_preview || '').slice(0, 280),
      String(entry.output_path || '').slice(0, 500),
      String(entry.error_message || '').slice(0, 400),
      now
    );
    return Number(res.lastInsertRowid || 0);
  }

  function getLyriaLedgerSummary({ dailyCapUsd = 0.4, monthlyCapUsd = 5.0, limit = 20 } = {}) {
    const rows = db.prepare('SELECT * FROM clippro_lyria_ledger ORDER BY id DESC LIMIT 500').all();
    const bjNow = new Date(Date.now() + 8 * 3600 * 1000);
    const todayKey = bjNow.toISOString().slice(0, 10);
    const monthKey = bjNow.toISOString().slice(0, 7);

    let todaySpendUsd = 0;
    let todayCount = 0;
    let monthSpendUsd = 0;
    let monthCount = 0;
    let totalSpendUsd = 0;
    let totalSongs = 0;
    let manualImportCount = 0;

    for (const r of rows) {
      if (r.status !== 'ok') continue;
      const cost = Number(r.cost_usd || 0);
      if (r.trigger_source === 'manual_upload' || cost <= 0) {
        manualImportCount += 1;
        continue;
      }
      totalSpendUsd += cost;
      totalSongs += 1;
      const bjRow = new Date(Date.parse(r.created_at) + 8 * 3600 * 1000);
      const rowDay = Number.isNaN(bjRow.getTime()) ? '' : bjRow.toISOString().slice(0, 10);
      const rowMonth = Number.isNaN(bjRow.getTime()) ? '' : bjRow.toISOString().slice(0, 7);
      if (rowDay === todayKey) {
        todaySpendUsd += cost;
        todayCount += 1;
      }
      if (rowMonth === monthKey) {
        monthSpendUsd += cost;
        monthCount += 1;
      }
    }

    const round2 = (n) => Math.round(n * 100) / 100;
    return {
      scope_note: '本机 ClipPro 实记成功调用账本（不含其他设备/网页消耗；官方真实剩余赠金请点右侧直达账单）',
      today_date_bj: todayKey,
      month_bj: monthKey,
      today_count: todayCount,
      today_spend_usd: round2(todaySpendUsd),
      today_remaining_usd: round2(Math.max(0, Number(dailyCapUsd || 0.4) - todaySpendUsd)),
      daily_cap_usd: round2(Number(dailyCapUsd || 0.4)),
      daily_cap_reached: todaySpendUsd + 0.001 >= Number(dailyCapUsd || 0.4),
      month_count: monthCount,
      month_spend_usd: round2(monthSpendUsd),
      month_remaining_usd: round2(Math.max(0, Number(monthlyCapUsd || 5.0) - monthSpendUsd)),
      monthly_cap_usd: round2(Number(monthlyCapUsd || 5.0)),
      monthly_cap_reached: monthSpendUsd + 0.001 >= Number(monthlyCapUsd || 5.0),
      total_songs_generated: totalSongs,
      total_spend_usd: round2(totalSpendUsd),
      manual_import_count: manualImportCount,
      recent: rows.slice(0, Math.max(1, Math.min(50, Number(limit || 20)))).map((r) => ({
        id: r.id,
        music_asset_id: Number(r.music_asset_id || 0),
        music_title: r.music_title || '',
        model: r.model || '',
        cost_usd: Number(r.cost_usd || 0),
        status: r.status || 'ok',
        trigger_source: r.trigger_source || 'manual',
        key_source: r.key_source || '',
        output_path: r.output_path || '',
        error_message: r.error_message || '',
        created_at: r.created_at,
      })),
    };
  }

  // --- Live Video & Creator Trend Charts ---
  const hydrateTrend = (row) => {
    if (!row) return null;
    return {
      id: row.id,
      uid: row.uid,
      board: row.board,
      board_label: row.board_label || '',
      item_kind: row.item_kind || 'video',
      platform: row.platform || '',
      rank: Number(row.rank || 0),
      title: row.title,
      author: row.author || '',
      cover_url: row.cover_url || '',
      url: row.url || '',
      external_id: row.external_id || '',
      summary: row.summary || '',
      duration_sec: Number(row.duration_sec || 0),
      duration_text: row.duration_text || '',
      published_at: row.published_at || '',
      hot_value: Number(row.hot_value || 0),
      like_count: Number(row.like_count || 0),
      fav_count: Number(row.fav_count || 0),
      comment_count: Number(row.comment_count || 0),
      coin_count: Number(row.coin_count || 0),
      fav_rate: Number(row.fav_rate || 0),
      like_rate: Number(row.like_rate || 0),
      viral_score: Number(row.viral_score || 0),
      badge_text: row.badge_text || '',
      tags: safeJsonParse(row.tags_json, []),
      detail: safeJsonParse(row.detail_json, {}),
      starred: Boolean(row.starred),
      starred_at: row.starred_at || '',
      synced_at: row.synced_at || '',
    };
  };

  function listClipProTrendItems(filters = {}) {
    const board = String(filters.board || 'all').trim().toLowerCase();
    const q = String(filters.q || '').trim().toLowerCase();
    const rows = board === 'starred'
      ? db.prepare('SELECT * FROM clippro_trend_items WHERE starred = 1 ORDER BY starred_at DESC, viral_score DESC').all()
      : board && board !== 'all'
        ? db.prepare('SELECT * FROM clippro_trend_items WHERE board = ? ORDER BY starred DESC, rank ASC, viral_score DESC').all(board)
        : db.prepare('SELECT * FROM clippro_trend_items ORDER BY starred DESC, viral_score DESC, rank ASC').all();
    return rows.map(hydrateTrend).filter((it) => {
      if (!q) return true;
      const d = it.detail || {};
      const hay = `${it.title} ${it.author} ${it.board_label} ${it.summary} ${it.badge_text} ${(it.tags || []).join(' ')} ${d.zh_what || ''} ${d.zh_category || ''} ${d.zh_why_hot || ''} ${d.zh_video_angle || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }

  function replaceClipProTrendItems(items = [], syncedBoards = []) {
    const now = new Date().toISOString();
    const boardsToClear = [...new Set((Array.isArray(syncedBoards) && syncedBoards.length ? syncedBoards : items.map((x) => x.board)).filter(Boolean))];
    // Preserve Agent-enriched details AND starred protection so starred items NEVER disappear on refresh!
    const prevDetailMap = new Map();
    const prevStarMap = new Map();
    for (const b of boardsToClear) {
      const prevRows = db.prepare('SELECT uid, detail_json, starred, starred_at FROM clippro_trend_items WHERE board = ?').all(String(b));
      for (const r of prevRows) {
        const parsed = safeJsonParse(r.detail_json, null);
        if (parsed && typeof parsed === 'object' && Object.keys(parsed).length > 0) {
          prevDetailMap.set(r.uid, parsed);
        }
        if (Number(r.starred) === 1) {
          prevStarMap.set(r.uid, { starred: 1, starred_at: r.starred_at || now });
        }
      }
    }
    // Only clear UNSTARRED rows; starred items remain permanently protected across every refresh!
    const delBoard = db.prepare('DELETE FROM clippro_trend_items WHERE board = ? AND starred = 0');
    const ins = db.prepare(`
      INSERT OR REPLACE INTO clippro_trend_items (
        uid, board, board_label, item_kind, platform, rank, title, author, cover_url, url, external_id,
        summary, duration_sec, duration_text, published_at, hot_value, like_count, fav_count,
        comment_count, coin_count, fav_rate, like_rate, viral_score, badge_text, tags_json, detail_json, starred, starred_at, synced_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const b of boardsToClear) delBoard.run(String(b));
      for (const it of items) {
        if (!it || !it.uid || !it.title) continue;
        const uid = String(it.uid).slice(0, 120);
        const incomingDetail = it.detail && typeof it.detail === 'object' ? it.detail : {};
        const prevDetail = prevDetailMap.get(uid);
        const prevStar = prevStarMap.get(uid);
        const mergedDetail = prevDetail && prevDetail.source === 'agent'
          ? { ...incomingDetail, ...prevDetail, source: 'agent' }
          : prevDetail && prevDetail.readme_excerpt && !incomingDetail.readme_excerpt
            ? { ...prevDetail, ...incomingDetail, readme_excerpt: prevDetail.readme_excerpt, topics: prevDetail.topics || incomingDetail.topics }
            : incomingDetail;
        ins.run(
          uid,
          String(it.board || '').slice(0, 32),
          String(it.board_label || '').slice(0, 48),
          String(it.item_kind || 'video').slice(0, 24),
          String(it.platform || '').slice(0, 24),
          Math.max(0, Math.round(Number(it.rank || 0))),
          String(it.title).slice(0, 200),
          String(it.author || '').slice(0, 100),
          String(it.cover_url || '').slice(0, 500),
          String(it.url || '').slice(0, 500),
          String(it.external_id || '').slice(0, 80),
          String(it.summary || '').slice(0, 400),
          Math.max(0, Math.round(Number(it.duration_sec || 0))),
          String(it.duration_text || '').slice(0, 20),
          String(it.published_at || '').slice(0, 32),
          Math.max(0, Math.round(Number(it.hot_value || 0))),
          Math.max(0, Math.round(Number(it.like_count || 0))),
          Math.max(0, Math.round(Number(it.fav_count || 0))),
          Math.max(0, Math.round(Number(it.comment_count || 0))),
          Math.max(0, Math.round(Number(it.coin_count || 0))),
          Number(it.fav_rate || 0),
          Number(it.like_rate || 0),
          Math.max(0, Math.min(100, Math.round(Number(it.viral_score || 0)))),
          String(it.badge_text || '').slice(0, 48),
          JSON.stringify(Array.isArray(it.tags) ? it.tags.slice(0, 6) : []),
          JSON.stringify(mergedDetail || {}),
          prevStar ? 1 : (it.starred ? 1 : 0),
          prevStar ? prevStar.starred_at : (it.starred ? now : ''),
          now
        );
      }
      db.exec('COMMIT');
    } catch (err) {
      try { db.exec('ROLLBACK'); } catch {}
      throw err;
    }
    return listClipProTrendItems();
  }

  function toggleClipProTrendStar(uid, starred) {
    const cleanUid = String(uid || '').trim();
    if (!cleanUid) return null;
    const row = db.prepare('SELECT * FROM clippro_trend_items WHERE uid = ?').get(cleanUid);
    if (!row) return null;
    const nextStar = starred !== undefined ? (starred ? 1 : 0) : (Number(row.starred) === 1 ? 0 : 1);
    const nextAt = nextStar ? new Date().toISOString() : '';
    db.prepare('UPDATE clippro_trend_items SET starred = ?, starred_at = ? WHERE uid = ?').run(nextStar, nextAt, cleanUid);
    return hydrateTrend(db.prepare('SELECT * FROM clippro_trend_items WHERE uid = ?').get(cleanUid));
  }

  function updateClipProTrendDetail(uid, detailPatch = {}) {
    const cleanUid = String(uid || '').trim();
    if (!cleanUid) return null;
    const row = db.prepare('SELECT * FROM clippro_trend_items WHERE uid = ?').get(cleanUid);
    if (!row) return null;
    const cur = safeJsonParse(row.detail_json, {});
    const merged = {
      ...(cur && typeof cur === 'object' ? cur : {}),
      ...(detailPatch && typeof detailPatch === 'object' ? detailPatch : {}),
      enriched_at: new Date().toISOString(),
    };
    db.prepare('UPDATE clippro_trend_items SET detail_json = ? WHERE uid = ?').run(JSON.stringify(merged), cleanUid);
    return hydrateTrend(db.prepare('SELECT * FROM clippro_trend_items WHERE uid = ?').get(cleanUid));
  }

  // --- Projects ---
  function listClipProProjects(filters = {}) {
    const rows = db.prepare('SELECT * FROM clippro_projects ORDER BY updated_at DESC, id DESC').all();
    const q = String(filters.q || '').trim().toLowerCase();
    return rows.map(hydrateProject).filter((item) => {
      if (filters.status && filters.status !== 'all' && item.status !== filters.status) return false;
      if (q) {
        const hay = `${item.name} ${item.status} ${item.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function getClipProProjectById(id) {
    return hydrateProject(db.prepare('SELECT * FROM clippro_projects WHERE id = ?').get(Number(id)));
  }

  function upsertClipProProject(input = {}) {
    const now = new Date().toISOString();
    const slug = String(input.slug || '').trim() || makeSlug('prj', input.name || Date.now());
    const existing = db.prepare('SELECT * FROM clippro_projects WHERE slug = ?').get(slug);
    const name = String(input.name ?? existing?.name ?? '').trim().slice(0, 140) || '未命名剪辑工程';
    const projectKind = String(input.project_kind ?? existing?.project_kind ?? 'video').trim().slice(0, 24) || 'video';
    const targetEditor = String(input.target_editor ?? existing?.target_editor ?? 'popost').trim().slice(0, 32) || 'popost';
    const defaultDir = path.join(projectsDir, `${slug}.clippro`);
    const projectDir = String(input.project_dir ?? existing?.project_dir ?? defaultDir).trim().slice(0, 500);
    const draftPath = String(input.draft_path ?? existing?.draft_path ?? '').trim().slice(0, 500);
    const templateId = Number(input.template_id ?? existing?.template_id ?? 0) || 0;
    const formatId = Number(input.format_id ?? existing?.format_id ?? 0) || 0;
    const musicAssetId = Number(input.music_asset_id ?? existing?.music_asset_id ?? 0) || 0;
    const ideaId = Number(input.idea_id ?? existing?.idea_id ?? 0) || 0;
    const sourceVideoIds = input.source_video_ids !== undefined ? normIdList(input.source_video_ids) : safeJsonParse(existing?.source_video_ids_json, []);
    const sourceNoteIds = input.source_note_ids !== undefined ? normIdList(input.source_note_ids) : safeJsonParse(existing?.source_note_ids_json, []);
    const status = String(input.status ?? existing?.status ?? 'draft').trim().slice(0, 32) || 'draft';
    const outputVideoPath = String(input.output_video_path ?? existing?.output_video_path ?? '').trim().slice(0, 500);
    const contactSheetPath = String(input.contact_sheet_path ?? existing?.contact_sheet_path ?? '').trim().slice(0, 500);
    const qaReport = input.qa_report !== undefined ? normJsonObject(input.qa_report) : safeJsonParse(existing?.qa_report_json, {});
    const revision = Number(input.revision ?? (existing ? Number(existing.revision || 1) + 1 : 1)) || 1;
    const notes = String(input.notes ?? existing?.notes ?? '').trim().slice(0, 1000);

    if (existing) {
      db.prepare(`
        UPDATE clippro_projects
        SET name = ?, project_kind = ?, target_editor = ?, project_dir = ?, draft_path = ?,
            template_id = ?, format_id = ?, music_asset_id = ?, idea_id = ?,
            source_video_ids_json = ?, source_note_ids_json = ?, status = ?, output_video_path = ?,
            contact_sheet_path = ?, qa_report_json = ?, revision = ?, notes = ?, updated_at = ?
        WHERE id = ?
      `).run(
        name,
        projectKind,
        targetEditor,
        projectDir,
        draftPath,
        templateId,
        formatId,
        musicAssetId,
        ideaId,
        JSON.stringify(sourceVideoIds),
        JSON.stringify(sourceNoteIds),
        status,
        outputVideoPath,
        contactSheetPath,
        JSON.stringify(qaReport),
        revision,
        notes,
        now,
        existing.id
      );
      return getClipProProjectById(existing.id);
    }
    const res = db.prepare(`
      INSERT INTO clippro_projects (
        slug, name, project_kind, target_editor, project_dir, draft_path, template_id, format_id, music_asset_id, idea_id,
        source_video_ids_json, source_note_ids_json, status, output_video_path, contact_sheet_path, qa_report_json, revision, notes, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      slug,
      name,
      projectKind,
      targetEditor,
      projectDir,
      draftPath,
      templateId,
      formatId,
      musicAssetId,
      ideaId,
      JSON.stringify(sourceVideoIds),
      JSON.stringify(sourceNoteIds),
      status,
      outputVideoPath,
      contactSheetPath,
      JSON.stringify(qaReport),
      revision,
      notes,
      now,
      now
    );
    return getClipProProjectById(Number(res.lastInsertRowid));
  }

  function updateClipProProject(id, patch = {}) {
    const existing = db.prepare('SELECT * FROM clippro_projects WHERE id = ?').get(Number(id));
    if (!existing) return null;
    const nextRevision =
      patch.revision !== undefined && Number(patch.revision) > 0
        ? Number(patch.revision)
        : Number(existing.revision || 1) + 1;
    return upsertClipProProject({ ...hydrateProject(existing), ...patch, slug: existing.slug, revision: nextRevision });
  }

  function deleteClipProProject(id) {
    return db.prepare('DELETE FROM clippro_projects WHERE id = ?').run(Number(id)).changes > 0;
  }

  // --- Shared Work Ideas & Creativity Box ---
  function listClipProIdeas(filters = {}) {
    const rows = db.prepare('SELECT * FROM clippro_ideas ORDER BY pinned DESC, updated_at DESC, id DESC').all();
    const q = String(filters.q || '').trim().toLowerCase();
    const kind = String(filters.kind || '').trim().toLowerCase();
    const status = String(filters.status || '').trim().toLowerCase();
    return rows.map(hydrateIdea).filter((item) => {
      if (kind && kind !== 'all' && item.kind !== kind) return false;
      if (status && status !== 'all' && item.status !== status) return false;
      if (q) {
        const hay = `${item.title} ${item.content} ${item.kind} ${item.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function getClipProIdeaById(id) {
    return hydrateIdea(db.prepare('SELECT * FROM clippro_ideas WHERE id = ?').get(Number(id)));
  }

  function upsertClipProIdea(input = {}) {
    const now = new Date().toISOString();
    const slug = String(input.slug || '').trim() || makeSlug('idea', input.title || Date.now());
    const existing = db.prepare('SELECT * FROM clippro_ideas WHERE slug = ?').get(slug);
    const title = String(input.title ?? existing?.title ?? '').trim().slice(0, 160) || '未命名创意';
    const content = String(input.content ?? existing?.content ?? '').trim().slice(0, 8000);
    const validKinds = ['idea', 'voice', 'script', 'hook', 'ppt_outline', 'brief'];
    const rawKind = String(input.kind ?? existing?.kind ?? 'idea').trim().toLowerCase();
    const kind = validKinds.includes(rawKind) ? rawKind : 'idea';
    const validStatuses = ['inbox', 'active', 'planned', 'in_progress', 'promoted', 'done'];
    const rawStatus = String(input.status ?? existing?.status ?? 'inbox').trim().toLowerCase();
    const status = validStatuses.includes(rawStatus) ? rawStatus : 'inbox';
    const priority = String(input.priority ?? existing?.priority ?? 'normal').trim() === 'high' ? 'high' : 'normal';
    const tags = input.tags !== undefined ? normStrList(input.tags, 16) : safeJsonParse(existing?.tags_json, []);
    const linkedVideoIds = input.linked_video_ids !== undefined ? normIdList(input.linked_video_ids) : safeJsonParse(existing?.linked_video_ids_json, []);
    const linkedNoteIds = input.linked_note_ids !== undefined ? normIdList(input.linked_note_ids) : safeJsonParse(existing?.linked_note_ids_json, []);
    const linkedTemplateId = Number(input.linked_template_id ?? existing?.linked_template_id ?? 0) || 0;
    const referenceUrls = input.reference_urls !== undefined ? normStrList(input.reference_urls, 16) : safeJsonParse(existing?.reference_urls_json, []);
    const pinned = input.pinned !== undefined ? (input.pinned ? 1 : 0) : Number(existing?.pinned || 0);

    if (existing) {
      db.prepare(`
        UPDATE clippro_ideas
        SET title = ?, content = ?, kind = ?, status = ?, priority = ?, tags_json = ?,
            linked_video_ids_json = ?, linked_note_ids_json = ?, linked_template_id = ?,
            reference_urls_json = ?, pinned = ?, updated_at = ?
        WHERE id = ?
      `).run(
        title,
        content,
        kind,
        status,
        priority,
        JSON.stringify(tags),
        JSON.stringify(linkedVideoIds),
        JSON.stringify(linkedNoteIds),
        linkedTemplateId,
        JSON.stringify(referenceUrls),
        pinned,
        now,
        existing.id
      );
      return getClipProIdeaById(existing.id);
    }
    const res = db.prepare(`
      INSERT INTO clippro_ideas (
        slug, title, content, kind, status, priority, tags_json,
        linked_video_ids_json, linked_note_ids_json, linked_template_id,
        reference_urls_json, pinned, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      slug,
      title,
      content,
      kind,
      status,
      priority,
      JSON.stringify(tags),
      JSON.stringify(linkedVideoIds),
      JSON.stringify(linkedNoteIds),
      linkedTemplateId,
      JSON.stringify(referenceUrls),
      pinned,
      now,
      now
    );
    return getClipProIdeaById(Number(res.lastInsertRowid));
  }

  function updateClipProIdea(id, patch = {}) {
    const existing = db.prepare('SELECT * FROM clippro_ideas WHERE id = ?').get(Number(id));
    if (!existing) return null;
    return upsertClipProIdea({ ...hydrateIdea(existing), ...patch, slug: existing.slug });
  }

  function deleteClipProIdea(id) {
    return db.prepare('DELETE FROM clippro_ideas WHERE id = ?').run(Number(id)).changes > 0;
  }

  // --- Idempotent Zero-Copy Promotion from ClipVault Video -> ClipPro Shared Assets ---
  function promoteVideoToClipProAssets(videoId, opts = {}) {
    const video = getItemById(Number(videoId));
    if (!video) return null;
    const includeMusic = opts.include_music !== undefined ? Boolean(opts.include_music) : Boolean(video.music_meta?.local_audio_path || video.music_meta?.title);
    const includeFormat = opts.include_format !== undefined ? Boolean(opts.include_format) : true;
    const includeTemplate = Boolean(opts.include_template);
    const createProject = Boolean(opts.create_project);
    const durationSec = Number(video.music_meta?.audio_duration_sec || parseDurationSec(video.duration) || 0);
    const aspectRatio = String(opts.aspect_ratio || '9:16').trim() || '9:16';

    const promoted = {
      video_id: video.id,
      video_key: video.video_key,
      music_asset: null,
      format: null,
      template: null,
      project: null,
    };

    if (includeMusic && (video.music_meta?.local_audio_path || video.music_meta?.title)) {
      const m = video.music_meta || {};
      promoted.music_asset = upsertClipProMusicAsset({
        slug: makeSlug('mus', video.video_key),
        source_video_id: video.id,
        source_video_key: video.video_key,
        title: m.title || `${video.title}（原声）`,
        author: m.author || video.author || '',
        platform: video.platform || '',
        audio_path: m.local_audio_path || '',
        published_at: video.published_at || video.collected_at || '',
        viral_period: video.collected_at ? `${video.collected_at.slice(0, 7)} 热门期` : '',
        viral_start_sec: Number(m.viral_start_sec || 0),
        viral_end_sec: Number(m.viral_end_sec || 0),
        source_url: video.url || '',
        duration_sec: durationSec,
        bpm: Number(m.bpm || 0),
        beat_confidence: Number(m.beat_confidence || 0),
        energy_profile: Array.isArray(m.energy_profile) ? m.energy_profile : [],
        beat_markers_sec: Array.isArray(m.beat_markers_sec) ? m.beat_markers_sec : [],
        highlight_beats_sec: Array.isArray(m.highlight_beats_sec) ? m.highlight_beats_sec : [],
        mood_tags: Array.isArray(video.tags) ? video.tags.slice(0, 6) : [],
        compliance_note: m.compliance_note || MUSIC_COMPLIANCE_NOTE,
      });
    }

    if (includeFormat) {
      const d = video.deconstruct || {};
      const structureBeats = Array.isArray(d.structure_phases)
        ? d.structure_phases.map((p) => ({
            label: p.phase || p.label || '',
            range: p.time_range || '',
            goal: p.summary || p.goal || '',
          }))
        : [];
      promoted.format = upsertClipProFormat({
        slug: makeSlug('fmt', video.video_key),
        name: opts.format_name || `${video.author ? `@${video.author} · ` : ''}${video.category || '通用'}节奏规范`,
        source_video_id: video.id,
        source_video_key: video.video_key,
        aspect_ratio: aspectRatio,
        fps: 30,
        resolution: aspectToResolution(aspectRatio),
        hook_type: d.hook_type || '',
        pacing_bpm: Number(video.music_meta?.bpm || 0),
        subtitle_style: { preset: 'clean-shadow', position: 'lower-third' },
        structure_beats: structureBeats,
        color_palette: ['#0F172A', '#3B82F6', '#F8FAFC'],
        notes: video.tldr || '',
      });
    }

    if (includeTemplate) {
      const firstFrame = Array.isArray(video.keyframes) && video.keyframes.length > 0 ? String(video.keyframes[0]?.path || video.keyframes[0]?.src || '') : '';
      promoted.template = upsertClipProTemplate({
        slug: makeSlug('tpl', video.video_key),
        name: opts.template_name || `${video.title.slice(0, 28)} · 复刻模板`,
        source_plugin: opts.source_plugin || 'clipvault_ref',
        source_video_id: video.id,
        source_video_key: video.video_key,
        aspect_ratio: aspectRatio,
        duration_sec: durationSec,
        preview_image_path: firstFrame || video.cover_url || '',
        slots: [
          { key: 'title', label: '主标题', kind: 'text', default_value: video.title.slice(0, 24) },
          { key: 'hook', label: '开场钩子', kind: 'text', default_value: video.tldr.slice(0, 48) },
          { key: 'main_media', label: '主视觉素材', kind: 'media', default_value: video.local_video_path || '' },
        ],
        tags: Array.isArray(video.tags) ? video.tags.slice(0, 6) : [],
        notes: `来源视频：${video.title}`,
      });
    }

    if (createProject) {
      promoted.project = upsertClipProProject({
        slug: makeSlug('prj', video.video_key),
        name: opts.project_name || `${video.title.slice(0, 28)} · 剪辑草稿`,
        template_id: promoted.template?.id || 0,
        format_id: promoted.format?.id || 0,
        music_asset_id: promoted.music_asset?.id || 0,
        source_video_ids: [video.id],
        status: 'draft',
        notes: `由 ClipVault 零拷贝纳管（原视频 ID=${video.id}）`,
      });
    }

    return promoted;
  }

  // --- Atomic Unpacked Video Fragments (#S1, #S2...) ---
  const hydrateFragment = (row) => {
    if (!row) return null;
    return {
      id: row.id,
      code: `#S${row.id}`,
      slug: row.slug,
      source_video_id: Number(row.source_video_id || 0),
      source_video_title: row.source_video_title || '',
      source_author: row.source_author || '',
      platform: row.platform || '',
      title: row.title,
      role_tag: row.role_tag || '高能片段',
      start_sec: Number(row.start_sec || 0),
      end_sec: Number(row.end_sec || 0),
      duration_sec: Number(row.duration_sec || 0),
      width: Number(row.width || 0),
      height: Number(row.height || 0),
      fps: Number(row.fps || 30),
      clip_mp4_path: row.clip_mp4_path || '',
      clip_audio_path: row.clip_audio_path || '',
      pack_dir: row.pack_dir || '',
      pack_md_path: row.pack_md_path || '',
      keyframes: safeJsonParse(row.keyframes_json, []),
      transcript_excerpt: row.transcript_excerpt || '',
      technique_notes: row.technique_notes || '',
      fx_codes: safeJsonParse(row.fx_codes_json, []),
      bpm: Number(row.bpm || 0),
      starred: Boolean(row.starred),
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  };

  function listClipProFragments(filters = {}) {
    const rows = db.prepare('SELECT * FROM clippro_fragments ORDER BY starred DESC, updated_at DESC, id DESC').all();
    const q = String(filters.q || '').trim().toLowerCase();
    const role = String(filters.role_tag || '').trim();
    const vid = Number(filters.source_video_id || 0);
    return rows.map(hydrateFragment).filter((item) => {
      if (role && role !== 'all' && item.role_tag !== role) return false;
      if (vid > 0 && item.source_video_id !== vid) return false;
      if (q) {
        const hay = `${item.code} ${item.title} ${item.source_video_title} ${item.source_author} ${item.role_tag} ${item.transcript_excerpt} ${item.technique_notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function getClipProFragmentById(id) {
    return hydrateFragment(db.prepare('SELECT * FROM clippro_fragments WHERE id = ?').get(Number(id)));
  }

  function upsertClipProFragment(input = {}) {
    const now = new Date().toISOString();
    const slug = String(input.slug || '').trim() || makeSlug('frag', `${input.source_video_id || 0}_${Math.round(Number(input.start_sec || 0))}_${Math.round(Number(input.end_sec || 0))}_${input.title || Date.now()}`);
    const existing = db.prepare('SELECT * FROM clippro_fragments WHERE slug = ?').get(slug);
    const sourceVideoId = Number(input.source_video_id ?? existing?.source_video_id ?? 0) || 0;
    const sourceVideoTitle = String(input.source_video_title ?? existing?.source_video_title ?? '').trim().slice(0, 180);
    const sourceAuthor = String(input.source_author ?? existing?.source_author ?? '').trim().slice(0, 100);
    const platform = String(input.platform ?? existing?.platform ?? '').trim().slice(0, 32);
    const title = String(input.title ?? existing?.title ?? '').trim().slice(0, 140) || '未命名拆封片段';
    const roleTag = String(input.role_tag ?? existing?.role_tag ?? '高能片段').trim().slice(0, 40) || '高能片段';
    const startSec = Math.max(0, Number(input.start_sec ?? existing?.start_sec ?? 0) || 0);
    const endSec = Math.max(startSec, Number(input.end_sec ?? existing?.end_sec ?? 0) || 0);
    const durationSec = Math.max(0, Number(input.duration_sec ?? existing?.duration_sec ?? (endSec - startSec)) || 0);
    const width = Math.max(0, Math.round(Number(input.width ?? existing?.width ?? 0) || 0));
    const height = Math.max(0, Math.round(Number(input.height ?? existing?.height ?? 0) || 0));
    const fps = Number(input.fps ?? existing?.fps ?? 30) || 30;
    const clipMp4Path = String(input.clip_mp4_path ?? existing?.clip_mp4_path ?? '').trim().slice(0, 500);
    const clipAudioPath = String(input.clip_audio_path ?? existing?.clip_audio_path ?? '').trim().slice(0, 500);
    const packDir = String(input.pack_dir ?? existing?.pack_dir ?? '').trim().slice(0, 500);
    const packMdPath = String(input.pack_md_path ?? existing?.pack_md_path ?? '').trim().slice(0, 500);
    const keyframes = input.keyframes !== undefined ? (Array.isArray(input.keyframes) ? input.keyframes.slice(0, 16) : []) : safeJsonParse(existing?.keyframes_json, []);
    const transcriptExcerpt = String(input.transcript_excerpt ?? existing?.transcript_excerpt ?? '').trim().slice(0, 2000);
    const techniqueNotes = String(input.technique_notes ?? existing?.technique_notes ?? '').trim().slice(0, 1500);
    const fxCodes = input.fx_codes !== undefined ? normStrList(input.fx_codes, 12) : safeJsonParse(existing?.fx_codes_json, []);
    const bpm = Math.max(0, Math.round(Number(input.bpm ?? existing?.bpm ?? 0) || 0));
    const starred = input.starred !== undefined ? (input.starred ? 1 : 0) : Number(existing?.starred || 0);

    if (existing) {
      db.prepare(`
        UPDATE clippro_fragments
        SET source_video_id = ?, source_video_title = ?, source_author = ?, platform = ?, title = ?, role_tag = ?,
            start_sec = ?, end_sec = ?, duration_sec = ?, width = ?, height = ?, fps = ?,
            clip_mp4_path = ?, clip_audio_path = ?, pack_dir = ?, pack_md_path = ?,
            keyframes_json = ?, transcript_excerpt = ?, technique_notes = ?, fx_codes_json = ?, bpm = ?,
            starred = ?, updated_at = ?
        WHERE id = ?
      `).run(
        sourceVideoId, sourceVideoTitle, sourceAuthor, platform, title, roleTag,
        startSec, endSec, durationSec, width, height, fps,
        clipMp4Path, clipAudioPath, packDir, packMdPath,
        JSON.stringify(keyframes), transcriptExcerpt, techniqueNotes, JSON.stringify(fxCodes), bpm,
        starred, now, existing.id
      );
      return getClipProFragmentById(existing.id);
    }
    const res = db.prepare(`
      INSERT INTO clippro_fragments (
        slug, source_video_id, source_video_title, source_author, platform, title, role_tag,
        start_sec, end_sec, duration_sec, width, height, fps,
        clip_mp4_path, clip_audio_path, pack_dir, pack_md_path,
        keyframes_json, transcript_excerpt, technique_notes, fx_codes_json, bpm,
        starred, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      slug, sourceVideoId, sourceVideoTitle, sourceAuthor, platform, title, roleTag,
      startSec, endSec, durationSec, width, height, fps,
      clipMp4Path, clipAudioPath, packDir, packMdPath,
      JSON.stringify(keyframes), transcriptExcerpt, techniqueNotes, JSON.stringify(fxCodes), bpm,
      starred, now, now
    );
    return getClipProFragmentById(Number(res.lastInsertRowid));
  }

  function updateClipProFragment(id, patch = {}) {
    const existing = db.prepare('SELECT * FROM clippro_fragments WHERE id = ?').get(Number(id));
    if (!existing) return null;
    return upsertClipProFragment({ ...hydrateFragment(existing), ...patch, slug: existing.slug });
  }

  function deleteClipProFragment(id) {
    return db.prepare('DELETE FROM clippro_fragments WHERE id = ?').run(Number(id)).changes > 0;
  }

  // --- Compound Productions Pipeline (01 作品流水线 + 03 双栏脚本复刻台) ---
  const VALID_PROD_STAGES = ['idea', 'scripting', 'producing', 'packaged', 'published'];
  const productionsMdDir = path.join(clipproDir, 'personal_assets', 'productions');

  const hydrateProduction = (row) => {
    if (!row) return null;
    const rawStage = String(row.stage || 'idea').trim().toLowerCase();
    return {
      id: row.id,
      code: row.code,
      slug: row.slug,
      title: row.title,
      stage: VALID_PROD_STAGES.includes(rawStage) ? rawStage : 'idea',
      priority: row.priority === 'high' ? 'high' : 'normal',
      source_kind: row.source_kind || 'manual',
      source_id: row.source_id || '',
      source_title: row.source_title || '',
      source_author: row.source_author || '',
      source_url: row.source_url || '',
      source_platform: row.source_platform || '',
      source_transcript: row.source_transcript || '',
      deconstruct_skill_id: row.deconstruct_skill_id || '',
      rewrite_skill_id: row.rewrite_skill_id || '',
      deconstruct_5d: safeJsonParse(row.deconstruct_5d_json, {}),
      draft_script: row.draft_script || '',
      de_ai_enabled: row.de_ai_enabled !== undefined ? Boolean(row.de_ai_enabled) : true,
      last_feedback: row.last_feedback || '',
      script_history: safeJsonParse(row.script_history_json, []),
      linked_fx: safeJsonParse(row.linked_fx_json, []),
      linked_music: safeJsonParse(row.linked_music_json, []),
      linked_fragments: safeJsonParse(row.linked_fragments_json, []),
      dispatch_pack_dir: row.dispatch_pack_dir || '',
      dispatch_pack_name: row.dispatch_pack_name || '',
      dispatch_platforms: safeJsonParse(row.dispatch_platforms_json, {}),
      markdown_path: row.markdown_path || '',
      notes: row.notes || '',
      review_notes: row.review_notes || '',
      published_at: row.published_at || '',
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  };

  function nextProductionCode() {
    const bj = new Date(Date.now() + 8 * 3600 * 1000);
    const yy = String(bj.getUTCFullYear()).slice(-2);
    const mm = String(bj.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(bj.getUTCDate()).padStart(2, '0');
    const prefix = `${yy}-${mm}-${dd}`;
    const existing = db.prepare('SELECT code FROM clippro_productions WHERE code LIKE ?').all(`${prefix}-%`);
    let maxSeq = 0;
    for (const r of existing) {
      const m = String(r.code || '').match(/-(\d+)$/);
      if (m) maxSeq = Math.max(maxSeq, Number(m[1]) || 0);
    }
    return `${prefix}-${String(maxSeq + 1).padStart(2, '0')}`;
  }

  function writeProductionMarkdownMirror(prod) {
    if (!prod || !prod.code) return '';
    try {
      fs.mkdirSync(productionsMdDir, { recursive: true });
      const safeName = String(prod.title || prod.code)
        .replace(/[\\/:*?"<>|\r\n\t]+/g, '_')
        .replace(/^[\s._-]+|[\s._-]+$/g, '')
        .slice(0, 32) || 'production';
      const mdPath = prod.markdown_path && prod.markdown_path.startsWith(productionsMdDir)
        ? prod.markdown_path
        : path.join(productionsMdDir, `${prod.code}_${safeName}.md`);
      const dec = prod.deconstruct_5d || {};
      const lines = [
        `---`,
        `code: ${prod.code}`,
        `title: ${String(prod.title || '').replace(/\r?\n/g, ' ')}`,
        `stage: ${prod.stage}`,
        `source_kind: ${prod.source_kind}`,
        `source_url: ${prod.source_url || ''}`,
        `rewrite_skill: ${prod.rewrite_skill_id || ''}`,
        `dispatch_pack: ${prod.dispatch_pack_name || ''}`,
        `updated_at: ${prod.updated_at}`,
        `---`,
        ``,
        `# ${prod.code} · ${prod.title}`,
        ``,
        prod.source_title ? `> 参考来源：${prod.source_title}${prod.source_author ? ` (@${prod.source_author})` : ''}${prod.source_url ? ` · ${prod.source_url}` : ''}` : '',
        ``,
        `## 1. 我的定稿 / 二创脚本`,
        prod.draft_script ? prod.draft_script : '_（尚未撰写定稿）_',
        ``,
      ];
      if (Object.values(dec).some((v) => v && (typeof v === 'string' ? v.trim() : Array.isArray(v) && v.length))) {
        lines.push('## 2. 五维商业拆解');
        if (dec.audience) lines.push(`- **人群洞察**：${dec.audience}`);
        if (dec.trigger_scene) lines.push(`- **触发场景**：${dec.trigger_scene}`);
        if (dec.narrative_structure) lines.push(`- **叙事结构**：${dec.narrative_structure}`);
        if (dec.persuasion_path) lines.push(`- **情绪与传播诱因**：${dec.persuasion_path}`);
        if (dec.conversion_hook) lines.push(`- **互动转化收口**：${dec.conversion_hook}`);
        if (dec.one_line_skeleton) lines.push(`- **一句话可复刻骨架**：${dec.one_line_skeleton}`);
        lines.push('');
      }
      if (prod.source_transcript) {
        lines.push('## 3. 参考原文 / 爆款逐字稿', prod.source_transcript.slice(0, 6000), '');
      }
      if (prod.notes) {
        lines.push('## 4. 制作备注', prod.notes, '');
      }
      fs.writeFileSync(mdPath, lines.filter((x) => x !== undefined).join('\n'), 'utf8');
      return mdPath;
    } catch {
      return prod.markdown_path || '';
    }
  }

  function listClipProProductions(filters = {}) {
    const rows = db.prepare('SELECT * FROM clippro_productions ORDER BY CASE priority WHEN \'high\' THEN 0 ELSE 1 END ASC, updated_at DESC, id DESC').all();
    const stage = String(filters.stage || 'all').trim().toLowerCase();
    const q = String(filters.q || '').trim().toLowerCase();
    return rows.map(hydrateProduction).filter((p) => {
      if (stage && stage !== 'all' && p.stage !== stage) return false;
      if (q) {
        const hay = `${p.code} ${p.title} ${p.source_title} ${p.source_author} ${p.draft_script} ${p.dispatch_pack_name} ${p.notes}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function getClipProProductionById(id) {
    return hydrateProduction(db.prepare('SELECT * FROM clippro_productions WHERE id = ?').get(Number(id)));
  }

  function upsertClipProProduction(input = {}) {
    const now = new Date().toISOString();
    const slug = String(input.slug || '').trim() || makeSlug('prod', input.dispatch_pack_name || input.source_url || input.title || Date.now());
    const existing = input.id
      ? db.prepare('SELECT * FROM clippro_productions WHERE id = ?').get(Number(input.id))
      : db.prepare('SELECT * FROM clippro_productions WHERE slug = ?').get(slug);
    const prev = existing ? hydrateProduction(existing) : null;

    const code = String(input.code || prev?.code || '').trim() || nextProductionCode();
    const title = String(input.title ?? prev?.title ?? '').trim().slice(0, 140) || '未命名视频作品';
    const rawStage = String(input.stage ?? prev?.stage ?? 'idea').trim().toLowerCase();
    const stage = VALID_PROD_STAGES.includes(rawStage) ? rawStage : 'idea';
    const priority = String(input.priority ?? prev?.priority ?? 'normal') === 'high' ? 'high' : 'normal';
    const sourceKind = String(input.source_kind ?? prev?.source_kind ?? 'manual').trim().slice(0, 32);
    const sourceId = String(input.source_id ?? prev?.source_id ?? '').trim().slice(0, 120);
    const sourceTitle = String(input.source_title ?? prev?.source_title ?? '').trim().slice(0, 180);
    const sourceAuthor = String(input.source_author ?? prev?.source_author ?? '').trim().slice(0, 80);
    const sourceUrl = String(input.source_url ?? prev?.source_url ?? '').trim().slice(0, 500);
    const sourcePlatform = String(input.source_platform ?? prev?.source_platform ?? '').trim().slice(0, 32);
    const sourceTranscript = String(input.source_transcript ?? prev?.source_transcript ?? '').slice(0, 30000);
    const deconstructSkillId = String(input.deconstruct_skill_id ?? prev?.deconstruct_skill_id ?? 'deconstruct_5d_commercial').trim().slice(0, 64);
    const rewriteSkillId = String(input.rewrite_skill_id ?? prev?.rewrite_skill_id ?? 'rewrite_clone_deai').trim().slice(0, 64);
    const deconstruct5d = normJsonObject(input.deconstruct_5d !== undefined ? input.deconstruct_5d : prev?.deconstruct_5d);
    const draftScript = String(input.draft_script ?? prev?.draft_script ?? '').slice(0, 30000);
    const deAiEnabled = (input.de_ai_enabled !== undefined ? Boolean(input.de_ai_enabled) : (prev ? prev.de_ai_enabled : true)) ? 1 : 0;
    const lastFeedback = String(input.last_feedback ?? prev?.last_feedback ?? '').slice(0, 1000);

    // Maintain undo history whenever a non-empty previous draft is overwritten
    let history = Array.isArray(input.script_history) ? input.script_history : (prev?.script_history || []);
    if (
      input.record_history !== false &&
      prev &&
      prev.draft_script &&
      input.draft_script !== undefined &&
      String(input.draft_script).trim() !== prev.draft_script.trim()
    ) {
      history = [
        {
          at: prev.updated_at || now,
          label: String(input.history_label || '历史版本').slice(0, 40),
          text: prev.draft_script,
        },
        ...history,
      ].slice(0, 10);
    }

    const linkedFx = normStrList(input.linked_fx !== undefined ? input.linked_fx : prev?.linked_fx, 16);
    const linkedMusic = normJsonArray(input.linked_music !== undefined ? input.linked_music : prev?.linked_music, 12);
    const linkedFragments = normJsonArray(input.linked_fragments !== undefined ? input.linked_fragments : prev?.linked_fragments, 16);
    const dispatchPackDir = String(input.dispatch_pack_dir ?? prev?.dispatch_pack_dir ?? '').trim().slice(0, 500);
    const dispatchPackName = String(input.dispatch_pack_name ?? prev?.dispatch_pack_name ?? '').trim().slice(0, 140);
    const dispatchPlatforms = normJsonObject(input.dispatch_platforms !== undefined ? input.dispatch_platforms : prev?.dispatch_platforms);
    const notes = String(input.notes ?? prev?.notes ?? '').slice(0, 4000);
    const reviewNotes = String(input.review_notes ?? prev?.review_notes ?? '').slice(0, 12000);
    const publishedAt = stage === 'published'
      ? (String(input.published_at || prev?.published_at || '') || now)
      : String(input.published_at ?? prev?.published_at ?? '');

    let id = existing ? existing.id : 0;
    if (existing) {
      db.prepare(`
        UPDATE clippro_productions SET
          title = ?, stage = ?, priority = ?, source_kind = ?, source_id = ?, source_title = ?,
          source_author = ?, source_url = ?, source_platform = ?, source_transcript = ?,
          deconstruct_skill_id = ?, rewrite_skill_id = ?, deconstruct_5d_json = ?,
          draft_script = ?, de_ai_enabled = ?, last_feedback = ?, script_history_json = ?,
          linked_fx_json = ?, linked_music_json = ?, linked_fragments_json = ?,
          dispatch_pack_dir = ?, dispatch_pack_name = ?, dispatch_platforms_json = ?,
          notes = ?, review_notes = ?, published_at = ?, updated_at = ?
        WHERE id = ?
      `).run(
        title, stage, priority, sourceKind, sourceId, sourceTitle,
        sourceAuthor, sourceUrl, sourcePlatform, sourceTranscript,
        deconstructSkillId, rewriteSkillId, JSON.stringify(deconstruct5d),
        draftScript, deAiEnabled, lastFeedback, JSON.stringify(history),
        JSON.stringify(linkedFx), JSON.stringify(linkedMusic), JSON.stringify(linkedFragments),
        dispatchPackDir, dispatchPackName, JSON.stringify(dispatchPlatforms),
        notes, reviewNotes, publishedAt, now, existing.id
      );
    } else {
      const res = db.prepare(`
        INSERT INTO clippro_productions (
          code, slug, title, stage, priority, source_kind, source_id, source_title,
          source_author, source_url, source_platform, source_transcript,
          deconstruct_skill_id, rewrite_skill_id, deconstruct_5d_json,
          draft_script, de_ai_enabled, last_feedback, script_history_json,
          linked_fx_json, linked_music_json, linked_fragments_json,
          dispatch_pack_dir, dispatch_pack_name, dispatch_platforms_json,
          markdown_path, notes, review_notes, published_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?, ?, ?, ?)
      `).run(
        code, slug, title, stage, priority, sourceKind, sourceId, sourceTitle,
        sourceAuthor, sourceUrl, sourcePlatform, sourceTranscript,
        deconstructSkillId, rewriteSkillId, JSON.stringify(deconstruct5d),
        draftScript, deAiEnabled, lastFeedback, JSON.stringify(history),
        JSON.stringify(linkedFx), JSON.stringify(linkedMusic), JSON.stringify(linkedFragments),
        dispatchPackDir, dispatchPackName, JSON.stringify(dispatchPlatforms),
        notes, reviewNotes, publishedAt, now, now
      );
      id = Number(res.lastInsertRowid);
    }

    const fresh = getClipProProductionById(id);
    if (fresh) {
      const mdPath = writeProductionMarkdownMirror(fresh);
      if (mdPath && mdPath !== fresh.markdown_path) {
        db.prepare('UPDATE clippro_productions SET markdown_path = ? WHERE id = ?').run(mdPath, id);
        return getClipProProductionById(id);
      }
    }
    return fresh;
  }

  function updateClipProProduction(id, patch = {}) {
    const existing = db.prepare('SELECT * FROM clippro_productions WHERE id = ?').get(Number(id));
    if (!existing) return null;
    return upsertClipProProduction({ ...patch, id: existing.id, slug: existing.slug });
  }

  function deleteClipProProduction(id) {
    const existing = getClipProProductionById(id);
    const ok = db.prepare('DELETE FROM clippro_productions WHERE id = ?').run(Number(id)).changes > 0;
    if (ok && existing?.markdown_path && existing.markdown_path.startsWith(productionsMdDir) && fs.existsSync(existing.markdown_path)) {
      try { fs.unlinkSync(existing.markdown_path); } catch {}
    }
    return ok;
  }

  function syncDispatchPackagesToProductions(packages = []) {
    const synced = [];
    for (const pk of Array.isArray(packages) ? packages : []) {
      if (!pk || !pk.pack_name) continue;
      const cleanNote =
        pk.summary_note ||
        `本地 7 平台分发包（含 ${pk.platform_count || 0} 平台文案与封面${pk.duration_sec ? ` · 成片 ${Math.round(pk.duration_sec)}s` : ''}）`;
      const byPack = db.prepare('SELECT * FROM clippro_productions WHERE dispatch_pack_name = ?').get(String(pk.pack_name));
      if (byPack) {
        const cur = hydrateProduction(byPack);
        const nextStage = cur.stage === 'published' ? 'published' : 'packaged';
        // Clean legacy mis-mapped dispatch-pack backfill where highlights/captions were dumped into reference/rewrite script slots
        const hasLegacyPollutedSource =
          cur.source_kind === 'dispatch_pack' &&
          (String(cur.source_transcript || '').includes('7 平台差异化标题矩阵：') ||
            String(cur.source_transcript || '').startsWith('主题定位：') ||
            String(cur.source_transcript || '').startsWith('成片核心亮点：'));
        const hasLegacyPollutedDraft =
          cur.source_kind === 'dispatch_pack' && String(cur.draft_script || '').startsWith('【主标题】');
        const updated = upsertClipProProduction({
          id: cur.id,
          stage: nextStage,
          dispatch_pack_dir: pk.pack_dir,
          dispatch_pack_name: pk.pack_name,
          dispatch_platforms: { ...(pk.platforms || {}), ...(cur.dispatch_platforms || {}) },
          ...(hasLegacyPollutedSource ? { source_transcript: '' } : {}),
          ...(hasLegacyPollutedDraft ? { draft_script: '' } : {}),
          notes: cur.notes && !cur.notes.startsWith('自动关联本地') ? cur.notes : cleanNote,
          record_history: false,
        });
        synced.push(updated);
      } else {
        const created = upsertClipProProduction({
          slug: `dispatch_${pk.pack_name}`,
          title: pk.title || pk.pack_name,
          stage: 'packaged',
          source_kind: 'dispatch_pack',
          source_title: pk.pack_name,
          source_transcript: '',
          draft_script: '',
          dispatch_pack_dir: pk.pack_dir,
          dispatch_pack_name: pk.pack_name,
          dispatch_platforms: pk.platforms || {},
          notes: cleanNote,
        });
        synced.push(created);
      }
    }
    return synced;
  }

  function getProductionPipelineStats() {
    const all = listClipProProductions();
    const byStage = { idea: 0, scripting: 0, producing: 0, packaged: 0, published: 0 };
    for (const p of all) {
      if (byStage[p.stage] !== undefined) byStage[p.stage] += 1;
    }
    return {
      total: all.length,
      ...byStage,
      wip_count: byStage.scripting + byStage.producing,
    };
  }

  // --- Publish Analytics & 1d / 7d Multi-Platform Review Engine ---
  const SEVEN_PLAT_ORDER = [
    { id: 'douyin', name: '抖音', short: '抖音' },
    { id: 'bilibili', name: 'B站', short: 'B站' },
    { id: 'xiaohongshu', name: '小红书', short: '小红书' },
    { id: 'weixin_channels', name: '微信视频号', short: '视频号' },
    { id: 'kuaishou', name: '快手', short: '快手' },
    { id: 'zhihu', name: '知乎', short: '知乎' },
    { id: 'xigua', name: '西瓜视频', short: '西瓜' },
  ];
  const SEVEN_PLAT_MAP = Object.fromEntries(SEVEN_PLAT_ORDER.map((p) => [p.id, p]));

  function normalizeMetricPlatform(raw = '') {
    const s = String(raw || '').trim().toLowerCase();
    if (s === 'channels' || s === 'wechat_channels' || s === '视频号' || s === '微信视频号') return 'weixin_channels';
    if (s === '抖音') return 'douyin';
    if (s === 'b站' || s === '哔哩哔哩') return 'bilibili';
    if (s === '小红书' || s === 'xhs') return 'xiaohongshu';
    if (s === '快手') return 'kuaishou';
    if (s === '知乎') return 'zhihu';
    if (s === '西瓜' || s === '西瓜视频' || s === 'toutiao' || s === '今日头条') return 'xigua';
    return s || 'douyin';
  }

  function normalizeSnapshotStage(raw = '') {
    const s = String(raw || '').trim().toLowerCase();
    if (['1d', '24h', 'day1', '1天', '首日'].includes(s)) return '1d';
    if (['7d', '7day', 'week1', '7天', '一周', '长尾'].includes(s)) return '7d';
    return 'latest';
  }

  function hydrateMetricRow(row) {
    if (!row) return null;
    const views = Math.max(0, Number(row.views || 0));
    const likes = Math.max(0, Number(row.likes || 0));
    const saves = Math.max(0, Number(row.saves || 0));
    const comments = Math.max(0, Number(row.comments || 0));
    const shares = Math.max(0, Number(row.shares || 0));
    const watchRate = Math.max(0, Math.min(100, Number(row.watch_rate || 0)));
    return {
      id: Number(row.id),
      production_id: Number(row.production_id),
      platform: normalizeMetricPlatform(row.platform),
      platform_name: SEVEN_PLAT_MAP[normalizeMetricPlatform(row.platform)]?.name || row.platform,
      post_url: String(row.post_url || ''),
      views,
      likes,
      saves,
      comments,
      shares,
      watch_rate: Number(watchRate.toFixed(1)),
      followers_gained: Math.max(0, Number(row.followers_gained || 0)),
      avg_watch_sec: Math.max(0, Number(row.avg_watch_sec || 0)),
      diagnosis: String(row.diagnosis || ''),
      raw_extra: safeJsonParse(row.raw_extra_json, {}),
      snapshot_stage: normalizeSnapshotStage(row.snapshot_stage),
      source_agent: String(row.source_agent || 'manual'),
      recorded_at: String(row.recorded_at || ''),
      save_rate: views > 0 ? Number(((saves / views) * 100).toFixed(2)) : 0,
      like_rate: views > 0 ? Number(((likes / views) * 100).toFixed(2)) : 0,
      interact_rate: views > 0 ? Number((((likes + saves + comments + shares) / views) * 100).toFixed(2)) : 0,
    };
  }

  function listPublishMetrics(filters = {}) {
    const rows = db.prepare('SELECT * FROM clippro_publish_metrics ORDER BY recorded_at DESC, id DESC').all();
    const pid = Number(filters.production_id || 0);
    const plat = filters.platform ? normalizeMetricPlatform(filters.platform) : '';
    const stage = filters.snapshot_stage ? normalizeSnapshotStage(filters.snapshot_stage) : '';
    return rows.map(hydrateMetricRow).filter((m) => {
      if (pid > 0 && m.production_id !== pid) return false;
      if (plat && plat !== 'all' && m.platform !== plat) return false;
      if (stage && stage !== 'all' && m.snapshot_stage !== stage) return false;
      return true;
    });
  }

  function upsertPublishMetric(input = {}) {
    const productionId = Number(input.production_id || 0);
    const prod = getClipProProductionById(productionId);
    if (!prod) throw new Error(`作品 ID=${productionId} 不存在`);
    const platform = normalizeMetricPlatform(input.platform);
    const stage = normalizeSnapshotStage(input.snapshot_stage || '1d');
    const now = String(input.recorded_at || new Date().toISOString());

    const existing = db
      .prepare('SELECT * FROM clippro_publish_metrics WHERE production_id = ? AND platform = ? AND snapshot_stage = ?')
      .get(productionId, platform, stage);

    const postUrl = String(input.post_url !== undefined ? input.post_url : existing?.post_url || '').trim();
    const views = Math.max(0, Math.round(Number(input.views ?? existing?.views ?? 0) || 0));
    const likes = Math.max(0, Math.round(Number(input.likes ?? existing?.likes ?? 0) || 0));
    const saves = Math.max(0, Math.round(Number(input.saves ?? existing?.saves ?? 0) || 0));
    const comments = Math.max(0, Math.round(Number(input.comments ?? existing?.comments ?? 0) || 0));
    const shares = Math.max(0, Math.round(Number(input.shares ?? existing?.shares ?? 0) || 0));
    const watchRate = Math.max(0, Math.min(100, Number(input.watch_rate ?? existing?.watch_rate ?? 0) || 0));
    const followersGained = Math.max(0, Math.round(Number(input.followers_gained ?? existing?.followers_gained ?? 0) || 0));
    const avgWatchSec = Math.max(0, Number(input.avg_watch_sec ?? existing?.avg_watch_sec ?? 0) || 0);
    const diagnosis = String(input.diagnosis !== undefined ? input.diagnosis : existing?.diagnosis || '').trim().slice(0, 2000);
    const rawExtra =
      input.raw_extra && typeof input.raw_extra === 'object'
        ? input.raw_extra
        : safeJsonParse(existing?.raw_extra_json, {});
    const sourceAgent = String(input.source_agent || existing?.source_agent || 'manual').trim().slice(0, 64);

    let metricId = 0;
    if (existing) {
      db.prepare(`
        UPDATE clippro_publish_metrics
        SET post_url = ?, views = ?, likes = ?, saves = ?, comments = ?, shares = ?, watch_rate = ?,
            followers_gained = ?, avg_watch_sec = ?, diagnosis = ?, raw_extra_json = ?, source_agent = ?, recorded_at = ?
        WHERE id = ?
      `).run(
        postUrl, views, likes, saves, comments, shares, watchRate,
        followersGained, avgWatchSec, diagnosis, JSON.stringify(rawExtra), sourceAgent, now,
        existing.id
      );
      metricId = Number(existing.id);
    } else {
      const info = db.prepare(`
        INSERT INTO clippro_publish_metrics (
          production_id, platform, post_url, views, likes, saves, comments, shares, watch_rate,
          followers_gained, avg_watch_sec, diagnosis, raw_extra_json, snapshot_stage, source_agent, recorded_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        productionId, platform, postUrl, views, likes, saves, comments, shares, watchRate,
        followersGained, avgWatchSec, diagnosis, JSON.stringify(rawExtra), stage, sourceAgent, now
      );
      metricId = Number(info.lastInsertRowid);
    }

    // Keep production's dispatch_platforms & published stage consistent when real publish metrics arrive
    const nextPlats = { ...(prod.dispatch_platforms || {}) };
    const curPl = nextPlats[platform] || { name: SEVEN_PLAT_MAP[platform]?.name || platform, title: prod.title, ready: true };
    nextPlats[platform] = {
      ...curPl,
      published: true,
      post_url: postUrl || curPl.post_url || '',
      published_at: curPl.published_at || prod.published_at || now,
    };
    const patchProd = { dispatch_platforms: nextPlats, record_history: false };
    if (prod.stage !== 'published' && (views > 0 || likes > 0 || postUrl)) {
      patchProd.stage = 'published';
      if (!prod.published_at) patchProd.published_at = now;
    }
    updateClipProProduction(productionId, patchProd);

    return hydrateMetricRow(db.prepare('SELECT * FROM clippro_publish_metrics WHERE id = ?').get(metricId));
  }

  function commitPublishMetricsBatch(entries = [], defaults = {}) {
    const saved = [];
    for (const raw of Array.isArray(entries) ? entries : []) {
      if (!raw || !raw.production_id || !raw.platform) continue;
      saved.push(
        upsertPublishMetric({
          ...raw,
          source_agent: raw.source_agent || defaults.source_agent || 'agent',
        })
      );
    }
    return saved;
  }

  function deletePublishMetric(id) {
    return db.prepare('DELETE FROM clippro_publish_metrics WHERE id = ?').run(Number(id)).changes > 0;
  }

  function getPendingMetricsTasks(nowMs = Date.now()) {
    const allProds = listClipProProductions();
    const allMetrics = listPublishMetrics();
    const metricIndex = new Map();
    for (const m of allMetrics) {
      metricIndex.set(`${m.production_id}:${m.platform}:${m.snapshot_stage}`, m);
    }
    const due1d = [];
    const due7d = [];
    const upcoming = [];

    for (const prod of allProds) {
      const dPlats = prod.dispatch_platforms && typeof prod.dispatch_platforms === 'object' ? prod.dispatch_platforms : {};
      const explicitPublishedPlats = Object.entries(dPlats).filter(([, v]) => Boolean(v?.published));
      if (prod.stage !== 'published' && explicitPublishedPlats.length === 0) continue;

      // If marked published as a whole without per-platform toggles yet, monitor all platforms in its dispatch pack (or default core 7)
      const targetEntries =
        explicitPublishedPlats.length > 0
          ? explicitPublishedPlats
          : Object.keys(dPlats).length > 0
            ? Object.entries(dPlats)
            : SEVEN_PLAT_ORDER.map((p) => [p.id, { name: p.name, title: prod.title, published: true, published_at: prod.published_at }]);

      for (const [rawPid, plObj] of targetEntries) {
        const pid = normalizeMetricPlatform(rawPid);
        const pubAtStr = String(plObj?.published_at || prod.published_at || prod.updated_at || '');
        const pubMs = Date.parse(pubAtStr);
        if (!Number.isFinite(pubMs)) continue;
        const elapsedH = Math.max(0, (nowMs - pubMs) / 3600000);
        const has1d = metricIndex.has(`${prod.id}:${pid}:1d`);
        const has7d = metricIndex.has(`${prod.id}:${pid}:7d`);

        const baseTask = {
          production_id: prod.id,
          production_code: prod.code,
          production_title: prod.title,
          platform: pid,
          platform_name: SEVEN_PLAT_MAP[pid]?.name || plObj?.name || pid,
          platform_title: String(plObj?.title || prod.title),
          post_url: String(plObj?.post_url || ''),
          published_at: pubAtStr,
          elapsed_hours: Number(elapsedH.toFixed(1)),
        };

        if (elapsedH >= 24 && !has1d) {
          due1d.push({ ...baseTask, due_stage: '1d', due_label: '满 1 天（24h 爆发期）' });
        } else if (elapsedH < 24 && !has1d) {
          upcoming.push({ ...baseTask, due_stage: '1d', remaining_hours: Number((24 - elapsedH).toFixed(1)) });
        }

        if (elapsedH >= 168 && !has7d) {
          due7d.push({ ...baseTask, due_stage: '7d', due_label: '满 7 天（长尾定型期）' });
        } else if (elapsedH >= 24 && elapsedH < 168 && !has7d) {
          upcoming.push({ ...baseTask, due_stage: '7d', remaining_hours: Number((168 - elapsedH).toFixed(1)) });
        }
      }
    }

    upcoming.sort((a, b) => a.remaining_hours - b.remaining_hours);
    return {
      due_1d: due1d,
      due_7d: due7d,
      due_total: due1d.length + due7d.length,
      upcoming: upcoming.slice(0, 30),
    };
  }

  function getPublishAnalyticsDashboard() {
    const allProds = listClipProProductions();
    const allMetrics = listPublishMetrics();
    const pending = getPendingMetricsTasks();
    const prodById = new Map(allProds.map((p) => [p.id, p]));

    // Pick best representative snapshot per (production_id, platform): prefer 7d > latest > 1d
    const byProdPlat = new Map();
    for (const m of allMetrics) {
      const k = `${m.production_id}:${m.platform}`;
      if (!byProdPlat.has(k)) byProdPlat.set(k, { '1d': null, '7d': null, latest: null });
      byProdPlat.get(k)[m.snapshot_stage] = m;
    }

    const pickBest = (bundle) => bundle?.['7d'] || bundle?.latest || bundle?.['1d'] || null;

    // 1. Perspective A: Per-Video -> 7 Platforms Matrix
    const publishedOrMeasuredProds = allProds.filter((p) => {
      if (p.stage === 'published') return true;
      const dPlats = p.dispatch_platforms || {};
      if (Object.values(dPlats).some((v) => Boolean(v?.published))) return true;
      return allMetrics.some((m) => m.production_id === p.id);
    });

    const byVideo = publishedOrMeasuredProds.map((prod) => {
      let totalViews = 0;
      let totalLikes = 0;
      let totalSaves = 0;
      let totalComments = 0;
      let totalShares = 0;
      let totalFollowers = 0;
      let watchSum = 0;
      let watchCnt = 0;
      let bestViewsPlat = null;
      let bestSavePlat = null;
      let lastCollectedAt = '';
      const diagnoses = [];

      // Safely read local dispatch pack dossier metadata (theme, highlights, duration, resolution) when bound
      let packDossier = { theme: '', highlights: [], duration_sec: 0, resolution: '', target_audience: '' };
      if (prod.dispatch_pack_dir) {
        try {
          const mp = path.join(prod.dispatch_pack_dir, 'dispatch_manifest.json');
          if (fs.existsSync(mp)) {
            const m = JSON.parse(fs.readFileSync(mp, 'utf8'));
            const rawHl = Array.isArray(m?.assets?.video?.highlights)
              ? m.assets.video.highlights
              : Array.isArray(m?.project?.highlights)
                ? m.project.highlights
                : [];
            packDossier = {
              theme: String(m?.project?.theme || m?.project?.pipeline || '').trim(),
              highlights: rawHl.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 6),
              duration_sec: Number(m?.assets?.video?.duration_sec || 0),
              resolution: String(m?.assets?.video?.resolution || '').trim(),
              target_audience: String(m?.project?.target_audience || '').trim(),
            };
          }
        } catch {}
      }

      const pendingByPlat = new Map();
      for (const t of [...(pending.due_1d || []), ...(pending.due_7d || [])]) {
        if (t.production_id === prod.id && !pendingByPlat.has(t.platform)) {
          pendingByPlat.set(t.platform, { due_stage: t.due_stage, is_overdue: true, remaining_hours: 0, elapsed_hours: t.elapsed_hours });
        }
      }
      for (const u of pending.upcoming || []) {
        if (u.production_id === prod.id && !pendingByPlat.has(u.platform)) {
          pendingByPlat.set(u.platform, { due_stage: u.due_stage, is_overdue: false, remaining_hours: u.remaining_hours, elapsed_hours: u.elapsed_hours });
        }
      }

      const hasExplicitPubPlats = Object.values(prod.dispatch_platforms || {}).some((v) => Boolean(v?.published));
      const platforms = SEVEN_PLAT_ORDER.map((pm) => {
        const bundle = byProdPlat.get(`${prod.id}:${pm.id}`) || { '1d': null, '7d': null, latest: null };
        const best = pickBest(bundle);
        const s1d = bundle['1d'];
        const s7d = bundle['7d'];
        const dMeta = (prod.dispatch_platforms || {})[pm.id] || {};
        const inPack = Boolean((prod.dispatch_platforms || {})[pm.id]);
        const inferredPublished = Boolean(
          dMeta.published || best || (prod.stage === 'published' && (!hasExplicitPubPlats ? (inPack || Object.keys(prod.dispatch_platforms || {}).length === 0) : false))
        );
        const tailRatio = s1d && s7d && s1d.views > 0 ? Number((s7d.views / s1d.views).toFixed(2)) : null;
        const pSched = pendingByPlat.get(pm.id) || null;
        const platCollectedAt = String(s7d?.recorded_at || bundle.latest?.recorded_at || s1d?.recorded_at || '');
        if (platCollectedAt && (!lastCollectedAt || platCollectedAt > lastCollectedAt)) {
          lastCollectedAt = platCollectedAt;
        }

        if (best) {
          totalViews += best.views;
          totalLikes += best.likes;
          totalSaves += best.saves;
          totalComments += best.comments;
          totalShares += best.shares;
          totalFollowers += best.followers_gained;
          if (best.watch_rate > 0) {
            watchSum += best.watch_rate;
            watchCnt += 1;
          }
          if (!bestViewsPlat || best.views > bestViewsPlat.views) {
            bestViewsPlat = { platform: pm.id, name: pm.name, views: best.views };
          }
          if (best.views > 0 && (!bestSavePlat || best.save_rate > bestSavePlat.save_rate)) {
            bestSavePlat = { platform: pm.id, name: pm.name, save_rate: best.save_rate };
          }
          if (best.diagnosis) {
            diagnoses.push({ platform: pm.id, name: pm.name, stage: best.snapshot_stage, text: best.diagnosis, recorded_at: best.recorded_at });
          }
        }

        return {
          platform: pm.id,
          name: pm.name,
          short: pm.short,
          published: inferredPublished,
          platform_title: String(dMeta.title || ''),
          post_url: String(best?.post_url || dMeta.post_url || ''),
          published_at: String(dMeta.published_at || prod.published_at || ''),
          collected_1d_at: String(s1d?.recorded_at || ''),
          collected_7d_at: String(s7d?.recorded_at || ''),
          last_collected_at: platCollectedAt,
          due_stage: pSched?.due_stage || '',
          is_overdue: Boolean(pSched?.is_overdue),
          remaining_hours: pSched ? pSched.remaining_hours : null,
          snapshot_1d: s1d,
          snapshot_7d: s7d,
          snapshot_latest: bundle.latest,
          best,
          tail_ratio: tailRatio,
        };
      });

      const overduePlats = platforms.filter((p) => p.is_overdue);
      const upcomingPlats = platforms.filter((p) => !p.is_overdue && p.due_stage).sort((a, b) => Number(a.remaining_hours ?? 999) - Number(b.remaining_hours ?? 999));
      const nextDue = overduePlats[0]
        ? { stage: overduePlats[0].due_stage, is_overdue: true, remaining_hours: 0, overdue_count: overduePlats.length, platform_name: overduePlats[0].name }
        : upcomingPlats[0]
          ? { stage: upcomingPlats[0].due_stage, is_overdue: false, remaining_hours: upcomingPlats[0].remaining_hours, overdue_count: 0, platform_name: upcomingPlats[0].name }
          : null;

      return {
        production_id: prod.id,
        code: prod.code,
        title: prod.title,
        stage: prod.stage,
        production_mode: prod.dispatch_pack_dir && !String(prod.source_transcript || '').trim()
          ? 'dispatch_pack'
          : String(prod.source_transcript || '').trim()
            ? 'remix'
            : 'original',
        rewrite_skill_id: prod.rewrite_skill_id || '',
        source_author: prod.source_author || '',
        source_title: prod.source_title || '',
        created_at: prod.created_at || '',
        published_at: prod.published_at || prod.updated_at,
        last_collected_at: lastCollectedAt,
        next_due: nextDue,
        dispatch_pack_name: prod.dispatch_pack_name || '',
        notes: prod.notes || '',
        review_notes: prod.review_notes || '',
        draft_script_excerpt: String(prod.draft_script || '').trim().slice(0, 260),
        deconstruct_5d: prod.deconstruct_5d || {},
        linked_fx: prod.linked_fx || [],
        linked_music: prod.linked_music || [],
        linked_fragments: prod.linked_fragments || [],
        dossier: packDossier,
        totals: {
          views: totalViews,
          likes: totalLikes,
          saves: totalSaves,
          comments: totalComments,
          shares: totalShares,
          followers_gained: totalFollowers,
          save_rate: totalViews > 0 ? Number(((totalSaves / totalViews) * 100).toFixed(2)) : 0,
          like_rate: totalViews > 0 ? Number(((totalLikes / totalViews) * 100).toFixed(2)) : 0,
          avg_watch_rate: watchCnt > 0 ? Number((watchSum / watchCnt).toFixed(1)) : 0,
          measured_platforms: platforms.filter((x) => Boolean(x.best)).length,
        },
        best_views_platform: bestViewsPlat,
        best_save_platform: bestSavePlat,
        diagnoses,
        platforms,
      };
    });

    // 2. Perspective B: Per-Platform -> All Videos Leaderboard
    const byPlatform = SEVEN_PLAT_ORDER.map((pm) => {
      const videoRows = [];
      let totalViews = 0;
      let totalLikes = 0;
      let totalSaves = 0;
      let totalFollowers = 0;
      let watchSum = 0;
      let watchCnt = 0;
      const skillPerf = new Map();

      for (const v of byVideo) {
        const pl = v.platforms.find((x) => x.platform === pm.id);
        if (!pl || (!pl.best && !pl.published)) continue;
        const best = pl.best;
        if (best) {
          totalViews += best.views;
          totalLikes += best.likes;
          totalSaves += best.saves;
          totalFollowers += best.followers_gained;
          if (best.watch_rate > 0) {
            watchSum += best.watch_rate;
            watchCnt += 1;
          }
          if (v.rewrite_skill_id) {
            const cur = skillPerf.get(v.rewrite_skill_id) || { views: 0, count: 0 };
            cur.views += best.views;
            cur.count += 1;
            skillPerf.set(v.rewrite_skill_id, cur);
          }
        }
        videoRows.push({
          production_id: v.production_id,
          code: v.code,
          title: v.title,
          rewrite_skill_id: v.rewrite_skill_id,
          post_url: pl.post_url,
          published_at: pl.published_at,
          snapshot_1d: pl.snapshot_1d,
          snapshot_7d: pl.snapshot_7d,
          best,
          tail_ratio: pl.tail_ratio,
        });
      }

      videoRows.sort((a, b) => Number(b.best?.views || 0) - Number(a.best?.views || 0));
      const measuredCount = videoRows.filter((r) => Boolean(r.best)).length;
      const topSkillEntry = Array.from(skillPerf.entries())
        .map(([skillId, st]) => ({ skill_id: skillId, avg_views: Math.round(st.views / Math.max(1, st.count)), count: st.count }))
        .sort((a, b) => b.avg_views - a.avg_views)[0] || null;

      return {
        platform: pm.id,
        name: pm.name,
        short: pm.short,
        video_count: videoRows.length,
        measured_count: measuredCount,
        total_views: totalViews,
        avg_views: measuredCount > 0 ? Math.round(totalViews / measuredCount) : 0,
        total_likes: totalLikes,
        total_saves: totalSaves,
        total_followers: totalFollowers,
        avg_save_rate: totalViews > 0 ? Number(((totalSaves / totalViews) * 100).toFixed(2)) : 0,
        avg_watch_rate: watchCnt > 0 ? Number((watchSum / watchCnt).toFixed(1)) : 0,
        top_skill: topSkillEntry,
        videos: videoRows,
      };
    });

    // 3. Perspective C: Skill Win-Rate & Compounding Attribution
    const skillBuckets = new Map();
    for (const v of byVideo) {
      if (v.totals.measured_platforms === 0) continue;
      const key = v.rewrite_skill_id || 'untagged_manual';
      const cur = skillBuckets.get(key) || {
        skill_id: key,
        video_count: 0,
        total_views: 0,
        total_likes: 0,
        total_saves: 0,
        watch_sum: 0,
        watch_cnt: 0,
        top_video: null,
      };
      cur.video_count += 1;
      cur.total_views += v.totals.views;
      cur.total_likes += v.totals.likes;
      cur.total_saves += v.totals.saves;
      if (v.totals.avg_watch_rate > 0) {
        cur.watch_sum += v.totals.avg_watch_rate;
        cur.watch_cnt += 1;
      }
      if (!cur.top_video || v.totals.views > cur.top_video.views) {
        cur.top_video = { code: v.code, title: v.title, views: v.totals.views };
      }
      skillBuckets.set(key, cur);
    }
    const bySkill = Array.from(skillBuckets.values())
      .map((s) => ({
        skill_id: s.skill_id,
        video_count: s.video_count,
        total_views: s.total_views,
        avg_views: Math.round(s.total_views / Math.max(1, s.video_count)),
        avg_save_rate: s.total_views > 0 ? Number(((s.total_saves / s.total_views) * 100).toFixed(2)) : 0,
        avg_like_rate: s.total_views > 0 ? Number(((s.total_likes / s.total_views) * 100).toFixed(2)) : 0,
        avg_watch_rate: s.watch_cnt > 0 ? Number((s.watch_sum / s.watch_cnt).toFixed(1)) : 0,
        top_video: s.top_video,
      }))
      .sort((a, b) => b.avg_views - a.avg_views);

    // Overall summary KPIs
    let sumViews = 0;
    let sumLikes = 0;
    let sumSaves = 0;
    let sumFollowers = 0;
    let sumWatch = 0;
    let cntWatch = 0;
    for (const v of byVideo) {
      sumViews += v.totals.views;
      sumLikes += v.totals.likes;
      sumSaves += v.totals.saves;
      sumFollowers += v.totals.followers_gained;
      if (v.totals.avg_watch_rate > 0) {
        sumWatch += v.totals.avg_watch_rate;
        cntWatch += 1;
      }
    }

    // Pure-code honest insights (only emitted from real data!)
    const insights = [];
    const rankedPlatforms = byPlatform.filter((p) => p.measured_count > 0).sort((a, b) => b.avg_views - a.avg_views);
    if (rankedPlatforms.length >= 2) {
      const topP = rankedPlatforms[0];
      const bestSaveP = [...rankedPlatforms].sort((a, b) => b.avg_save_rate - a.avg_save_rate)[0];
      insights.push(`目前均播最强平台是「${topP.name}」（均播 ${topP.avg_views.toLocaleString()}，共 ${topP.measured_count} 条已回采）；干货收藏率最高的是「${bestSaveP.name}」（${bestSaveP.avg_save_rate}%）。`);
    }
    if (bySkill.length >= 1) {
      const winSk = bySkill[0];
      insights.push(`表现领跑的创作策略「${winSk.skill_id}」单片全平台均播 ${winSk.avg_views.toLocaleString()}、收藏率 ${winSk.avg_save_rate}%，建议将其共性反哺固化进对应 Skill。`);
    }
    if (pending.due_total > 0) {
      insights.push(`当前有 ${pending.due_1d.length} 条满 1 天爆发数据、${pending.due_7d.length} 条满 7 天长尾数据到点待回采，可直接一键派单给接入的 Agent 自动完成。`);
    }

    return {
      summary: {
        published_videos: byVideo.length,
        measured_videos: byVideo.filter((v) => v.totals.measured_platforms > 0).length,
        total_snapshots: allMetrics.length,
        total_views: sumViews,
        total_likes: sumLikes,
        total_saves: sumSaves,
        total_followers: sumFollowers,
        avg_save_rate: sumViews > 0 ? Number(((sumSaves / sumViews) * 100).toFixed(2)) : 0,
        avg_watch_rate: cntWatch > 0 ? Number((sumWatch / cntWatch).toFixed(1)) : 0,
        due_1d_count: pending.due_1d.length,
        due_7d_count: pending.due_7d.length,
        due_total: pending.due_total,
      },
      pending_tasks: pending,
      by_video: byVideo,
      by_platform: byPlatform,
      by_skill: bySkill,
      auto_insights: insights,
      all_productions: allProds.map((p) => ({ id: p.id, code: p.code, title: p.title, stage: p.stage })),
    };
  }

  // --- Unified Agent Live Task Queue (clippro_agent_jobs) ---
  const hydrateAgentJob = (row) => {
    if (!row) return null;
    return {
      id: row.id,
      code: row.code,
      job_type: row.job_type,
      title: row.title,
      target_type: row.target_type || '',
      target_id: Number(row.target_id || 0),
      prompt: row.prompt || '',
      payload: safeJsonParse(row.payload_json, {}),
      status: row.status || 'queued',
      executor: row.executor || 'mcp_queue',
      result_text: row.result_text || '',
      result_json: safeJsonParse(row.result_json, {}),
      result_summary: row.result_summary || '',
      error_message: row.error_message || '',
      elapsed_ms: Number(row.elapsed_ms || 0),
      created_at: row.created_at,
      started_at: row.started_at || '',
      completed_at: row.completed_at || '',
    };
  };

  function createAgentJob(input = {}) {
    const now = new Date().toISOString();
    const maxId = Number(db.prepare('SELECT COALESCE(MAX(id), 0) AS m FROM clippro_agent_jobs').get()?.m || 0);
    const code = `#J${maxId + 1}`;
    const res = db.prepare(`
      INSERT INTO clippro_agent_jobs (
        code, job_type, title, target_type, target_id, prompt, payload_json,
        status, executor, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      code,
      String(input.job_type || 'general').trim().slice(0, 48),
      String(input.title || 'Agent 任务').trim().slice(0, 140),
      String(input.target_type || '').trim().slice(0, 32),
      Number(input.target_id || 0),
      String(input.prompt || '').slice(0, 40000),
      JSON.stringify(input.payload && typeof input.payload === 'object' ? input.payload : {}),
      String(input.status || 'queued'),
      String(input.executor || 'mcp_queue').slice(0, 64),
      now
    );
    return hydrateAgentJob(db.prepare('SELECT * FROM clippro_agent_jobs WHERE id = ?').get(Number(res.lastInsertRowid)));
  }

  function listAgentJobs(filters = {}) {
    const st = String(filters.status || 'all').trim().toLowerCase();
    const limit = Math.max(1, Math.min(80, Number(filters.limit || 30)));
    const rows = st && st !== 'all'
      ? db.prepare('SELECT * FROM clippro_agent_jobs WHERE status = ? ORDER BY id DESC LIMIT ?').all(st, limit)
      : db.prepare('SELECT * FROM clippro_agent_jobs ORDER BY id DESC LIMIT ?').all(limit);
    return rows.map(hydrateAgentJob);
  }

  function getAgentJobById(id) {
    return hydrateAgentJob(db.prepare('SELECT * FROM clippro_agent_jobs WHERE id = ?').get(Number(id)));
  }

  function updateAgentJob(id, patch = {}) {
    const cur = db.prepare('SELECT * FROM clippro_agent_jobs WHERE id = ?').get(Number(id));
    if (!cur) return null;
    const status = String(patch.status ?? cur.status);
    const executor = String(patch.executor ?? cur.executor ?? 'mcp_queue').slice(0, 64);
    const resultText = patch.result_text !== undefined ? String(patch.result_text || '').slice(0, 40000) : cur.result_text;
    const resultJson = patch.result_json !== undefined
      ? JSON.stringify(patch.result_json && typeof patch.result_json === 'object' ? patch.result_json : {})
      : cur.result_json;
    const resultSummary = patch.result_summary !== undefined ? String(patch.result_summary || '').slice(0, 400) : cur.result_summary;
    const errorMessage = patch.error_message !== undefined ? String(patch.error_message || '').slice(0, 800) : cur.error_message;
    const elapsedMs = patch.elapsed_ms !== undefined ? Math.max(0, Number(patch.elapsed_ms || 0)) : cur.elapsed_ms;
    const startedAt = patch.started_at !== undefined ? String(patch.started_at || '') : cur.started_at;
    const completedAt = patch.completed_at !== undefined ? String(patch.completed_at || '') : cur.completed_at;
    db.prepare(`
      UPDATE clippro_agent_jobs SET
        status = ?, executor = ?, result_text = ?, result_json = ?, result_summary = ?,
        error_message = ?, elapsed_ms = ?, started_at = ?, completed_at = ?
      WHERE id = ?
    `).run(status, executor, resultText, resultJson, resultSummary, errorMessage, elapsedMs, startedAt, completedAt, cur.id);
    return getAgentJobById(cur.id);
  }

  function deleteAgentJob(id) {
    return db.prepare('DELETE FROM clippro_agent_jobs WHERE id = ?').run(Number(id)).changes > 0;
  }

  function getClipProAssetsStats() {
    const countOf = (table) => Number(db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get()?.c || 0);
    const pptTemplatesCount = Number(
      db.prepare("SELECT COUNT(*) AS c FROM clippro_templates WHERE asset_type = 'ppt_template'").get()?.c || 0
    );
    return {
      templates_count: countOf('clippro_templates'),
      ppt_templates_count: pptTemplatesCount,
      fragments_count: countOf('clippro_fragments'),
      formats_count: countOf('clippro_formats'),
      music_assets_count: countOf('clippro_music_assets'),
      projects_count: countOf('clippro_projects'),
      ideas_count: countOf('clippro_ideas'),
      productions_count: countOf('clippro_productions'),
    };
  }

  function getClipProAssetsOverview() {
    return {
      clippro_dir: clipproDir,
      stats: getClipProAssetsStats(),
      ideas: listClipProIdeas(),
      templates: listClipProTemplates(),
      fragments: listClipProFragments(),
      formats: listClipProFormats(),
      music_assets: listClipProMusicAssets(),
      projects: listClipProProjects(),
    };
  }

  return {
    clipproDir,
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
    _tableConfig: TABLE_CONFIG,
  };
}

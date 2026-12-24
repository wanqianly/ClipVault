import crypto from 'node:crypto';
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
    const validKinds = ['idea', 'script', 'hook', 'ppt_outline', 'brief'];
    const rawKind = String(input.kind ?? existing?.kind ?? 'idea').trim().toLowerCase();
    const kind = validKinds.includes(rawKind) ? rawKind : 'idea';
    const validStatuses = ['inbox', 'planned', 'in_progress', 'done'];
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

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
      duration_sec: Number(row.duration_sec || 0),
      bpm: Number(row.bpm || 0),
      beat_confidence: Number(row.beat_confidence || 0),
      energy_profile: safeJsonParse(row.energy_profile_json, []),
      beat_markers_sec: safeJsonParse(row.beat_markers_json, []),
      highlight_beats_sec: safeJsonParse(row.highlight_beats_json, []),
      mood_tags: safeJsonParse(row.mood_tags_json, []),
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
    const rows = db.prepare('SELECT * FROM clippro_music_assets ORDER BY starred DESC, updated_at DESC, id DESC').all();
    const q = String(filters.q || '').trim().toLowerCase();
    return rows.map(hydrateMusic).filter((item) => {
      if (filters.starred === '1' || filters.starred === true) {
        if (!item.starred) return false;
      }
      if (q) {
        const hay = `${item.title} ${item.author} ${item.platform} ${item.mood_tags.join(' ')}`.toLowerCase();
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
    const slug = String(input.slug || '').trim() || makeSlug('mus', input.source_video_key || input.audio_path || input.title || Date.now());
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
    const durationSec = Number(input.duration_sec ?? existing?.duration_sec ?? 0) || 0;
    const bpm = Number(input.bpm ?? existing?.bpm ?? 0) || 0;
    const beatConfidence = Number(input.beat_confidence ?? existing?.beat_confidence ?? 0) || 0;
    const energyProfile = input.energy_profile !== undefined ? normNumList(input.energy_profile, 128) : safeJsonParse(existing?.energy_profile_json, []);
    const beatMarkers = input.beat_markers_sec !== undefined ? normNumList(input.beat_markers_sec, 200) : safeJsonParse(existing?.beat_markers_json, []);
    const highlightBeats = input.highlight_beats_sec !== undefined ? normNumList(input.highlight_beats_sec, 48) : safeJsonParse(existing?.highlight_beats_json, []);
    const moodTags = input.mood_tags !== undefined ? normStrList(input.mood_tags, 16) : safeJsonParse(existing?.mood_tags_json, []);
    const complianceNote = String(input.compliance_note ?? existing?.compliance_note ?? MUSIC_COMPLIANCE_NOTE).trim().slice(0, 400);
    const starred = input.starred !== undefined ? (input.starred ? 1 : 0) : Number(existing?.starred || 0);

    if (existing) {
      db.prepare(`
        UPDATE clippro_music_assets
        SET source_video_id = ?, source_video_key = ?, title = ?, author = ?, platform = ?, audio_path = ?,
            instrumental_path = ?, vocals_path = ?, separation_model = ?,
            duration_sec = ?, bpm = ?, beat_confidence = ?, energy_profile_json = ?, beat_markers_json = ?,
            highlight_beats_json = ?, mood_tags_json = ?, compliance_note = ?, starred = ?, updated_at = ?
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
        durationSec,
        bpm,
        beatConfidence,
        JSON.stringify(energyProfile),
        JSON.stringify(beatMarkers),
        JSON.stringify(highlightBeats),
        JSON.stringify(moodTags),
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
        instrumental_path, vocals_path, separation_model, duration_sec,
        bpm, beat_confidence, energy_profile_json, beat_markers_json, highlight_beats_json,
        mood_tags_json, compliance_note, starred, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
      durationSec,
      bpm,
      beatConfidence,
      JSON.stringify(energyProfile),
      JSON.stringify(beatMarkers),
      JSON.stringify(highlightBeats),
      JSON.stringify(moodTags),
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
        title: m.title || `${video.title}（音频）`,
        author: m.author || video.author || '',
        platform: video.platform || '',
        audio_path: m.local_audio_path || '',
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

  function getClipProAssetsStats() {
    const countOf = (table) => Number(db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get()?.c || 0);
    const pptTemplatesCount = Number(
      db.prepare("SELECT COUNT(*) AS c FROM clippro_templates WHERE asset_type = 'ppt_template'").get()?.c || 0
    );
    return {
      templates_count: countOf('clippro_templates'),
      ppt_templates_count: pptTemplatesCount,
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

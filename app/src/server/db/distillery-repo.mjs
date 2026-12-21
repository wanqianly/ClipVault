import fs from 'node:fs';
import path from 'node:path';

export function createDistilleryRepo({ db, distilleryDir, distilleryAssetsDir, fts, safeJsonParse, syncFtsNoteById }) {
  fs.mkdirSync(distilleryAssetsDir, { recursive: true });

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
        media_released: Boolean(entry.media_released),
        media_released_at: String(entry.media_released_at || '').trim(),
        video_deleted: Boolean(entry.video_deleted),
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
        const relLabel =
          sv.release_state === 'video_deleted' || sv.video_deleted || (!sv.still_exists && sv.released)
            ? ' · 原视频卡片已删（笔记永久保留）'
            : sv.release_state === 'media_released' || sv.media_released
              ? ' · 原片缓存已释放（文字卡片与笔记保留）'
              : '';
        lines.push(
          `- ${sv.title || '未命名视频'}${sv.author ? `（@${sv.author}）` : ''} [${sv.platform || 'douyin'}]${relLabel}${sv.url ? ` ${sv.url}` : ''}`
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

  function extractAssetNamesFromNoteRow(row) {
    const names = new Set();
    if (!row) return names;
    const frames = normalizeSavedFrames(safeJsonParse(row.saved_frames_json, []));
    for (const fr of frames) {
      const m = String(fr.src || '').match(/\/api\/distillery-assets\/([A-Za-z0-9._-]+)/);
      if (m) names.add(path.basename(m[1]));
    }
    const md = String(row.content_md || '');
    const re = /(?:\/api\/distillery-assets\/|\.\/assets\/)([A-Za-z0-9._-]+)/g;
    let hit;
    while ((hit = re.exec(md)) !== null) {
      names.add(path.basename(hit[1]));
    }
    return names;
  }

  function gcUnreferencedDistilleryAssets(candidateNames = []) {
    const candidates = [...new Set(candidateNames.map((n) => path.basename(String(n || '').trim())).filter(Boolean))];
    if (!candidates.length) return 0;
    const referenced = new Set();
    try {
      const rows = db.prepare('SELECT saved_frames_json, content_md FROM distilled_notes').all();
      for (const r of rows) {
        for (const n of extractAssetNamesFromNoteRow(r)) referenced.add(n);
      }
    } catch {
      return 0;
    }
    let removed = 0;
    const baseDir = path.resolve(distilleryAssetsDir);
    for (const name of candidates) {
      if (referenced.has(name)) continue;
      const abs = path.resolve(baseDir, name);
      const rel = path.relative(baseDir, abs);
      if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) continue;
      try {
        if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
          fs.unlinkSync(abs);
          removed += 1;
        }
      } catch {}
    }
    return removed;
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
        live = db.prepare('SELECT id, title, local_video_path, media_released, workspace_scope FROM videos WHERE video_key = ?').get(sv.video_key);
      }
      if (!live && sv.video_id > 0) {
        live = db.prepare('SELECT id, title, local_video_path, media_released, workspace_scope FROM videos WHERE id = ?').get(sv.video_id);
      }
      const stillExists = Boolean(live);
      const hasLocalVideo = Boolean(live?.local_video_path);
      const videoDeleted = !stillExists;
      const mediaReleased = stillExists
        ? (!hasLocalVideo && (Boolean(live.media_released) || Boolean(sv.media_released)))
        : true;
      const released = videoDeleted || mediaReleased;
      const releaseState = videoDeleted
        ? 'video_deleted'
        : mediaReleased
          ? 'media_released'
          : hasLocalVideo
            ? 'cached'
            : 'card_only';
      return {
        ...sv,
        video_id: live ? Number(live.id) : sv.video_id,
        still_exists: stillExists,
        has_local_video: hasLocalVideo,
        video_deleted: videoDeleted,
        media_released: mediaReleased,
        released,
        release_state: releaseState,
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
          return { ...sv, released: true, video_deleted: true, released_at: now };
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

  function markSourceMediaReleasedInNotes(videoId, videoKey) {
    const rows = db.prepare('SELECT * FROM distilled_notes').all();
    const now = new Date().toISOString();
    let affected = 0;
    for (const row of rows) {
      const sources = normalizeSourceVideos(safeJsonParse(row.source_videos_json, []));
      let changed = false;
      const next = sources.map((sv) => {
        if ((videoKey && sv.video_key === videoKey) || (videoId > 0 && sv.video_id === videoId)) {
          changed = true;
          return { ...sv, media_released: true, media_released_at: now };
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
    const prevAssetNames = extractAssetNamesFromNoteRow(existingRow);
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
      if (patch.saved_frames !== undefined || patch.content_md !== undefined) {
        const updatedRow = db.prepare('SELECT saved_frames_json, content_md FROM distilled_notes WHERE id = ?').get(Number(id));
        const nextAssetNames = extractAssetNamesFromNoteRow(updatedRow);
        const dropped = [...prevAssetNames].filter((n) => !nextAssetNames.has(n));
        if (dropped.length > 0) gcUnreferencedDistilleryAssets(dropped);
      }
    }
    return updated;
  }

  function deleteDistilledNote(id) {
    const rawRow = db.prepare('SELECT * FROM distilled_notes WHERE id = ?').get(Number(id));
    if (!rawRow) return false;
    const prevAssetNames = extractAssetNamesFromNoteRow(rawRow);
    const ok = db.prepare('DELETE FROM distilled_notes WHERE id = ?').run(Number(id)).changes > 0;
    if (ok) {
      fts.deleteNoteRow(Number(id));
      removeStaleDistilleryMirrorFiles(Number(id), '');
      if (prevAssetNames.size > 0) gcUnreferencedDistilleryAssets([...prevAssetNames]);
    }
    return ok;
  }

  function reconcileDistilleryMirrors() {
    fs.mkdirSync(distilleryDir, { recursive: true });
    fs.mkdirSync(distilleryAssetsDir, { recursive: true });
    const rawRows = db.prepare('SELECT * FROM distilled_notes').all();
    const expectedMd = new Set();
    const referencedAssets = new Set();
    let notesSynced = 0;

    for (const row of rawRows) {
      const hydrated = hydrateDistilledNote(row);
      if (hydrated) {
        const fn = sanitizeDistilleryFileName(hydrated.id, hydrated.title);
        expectedMd.add(fn);
        syncDistilleryMirror(hydrated);
        notesSynced += 1;
      }
      for (const n of extractAssetNamesFromNoteRow(row)) referencedAssets.add(n);
    }

    let orphanMdRemoved = 0;
    try {
      for (const name of fs.readdirSync(distilleryDir)) {
        if (!name.toLowerCase().endsWith('.md')) continue;
        if (expectedMd.has(name)) continue;
        const abs = path.join(distilleryDir, name);
        try {
          if (fs.statSync(abs).isFile()) {
            fs.unlinkSync(abs);
            orphanMdRemoved += 1;
          }
        } catch {}
      }
    } catch {}

    let orphanAssetsRemoved = 0;
    try {
      const assetFiles = fs.readdirSync(distilleryAssetsDir).filter((name) => {
        try {
          return fs.statSync(path.join(distilleryAssetsDir, name)).isFile();
        } catch {
          return false;
        }
      });
      for (const name of assetFiles) {
        if (referencedAssets.has(name)) continue;
        try {
          fs.unlinkSync(path.join(distilleryAssetsDir, name));
          orphanAssetsRemoved += 1;
        } catch {}
      }
    } catch {}

    return {
      notes_synced: notesSynced,
      orphan_md_removed: orphanMdRemoved,
      orphan_assets_removed: orphanAssetsRemoved,
    };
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

  return {
    markSourceVideoReleasedInNotes,
    markSourceMediaReleasedInNotes,
    reconcileDistilleryMirrors,
    getDistilledNoteById,
    listDistilledNotes,
    createDistilledNote,
    updateDistilledNote,
    deleteDistilledNote,
    getDistilleryStats,
  };
}

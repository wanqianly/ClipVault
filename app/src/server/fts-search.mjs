/**
 * ClipVault FTS5 Full-Text Search & Transcript Timecode Matcher (fts-search.mjs)
 *
 * Combines SQLite FTS5 indexing (for fast multi-term narrowing on large vaults)
 * with weighted multi-field Chinese/English scoring and exact [MM:SS] transcript
 * jump-point extraction.
 */

export function parseClockToSeconds(ts) {
  const s = String(ts || '').trim().replace(/^\[|\]$/g, '');
  const parts = s.split(':').map((n) => Number(n));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

export function extractSnippet(text, token) {
  const s = String(text || '').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  const idx = s.toLowerCase().indexOf(String(token || '').toLowerCase());
  if (idx < 0) return '';
  const start = Math.max(0, idx - 18);
  const end = Math.min(s.length, idx + String(token).length + 28);
  return `${start > 0 ? '…' : ''}${s.slice(start, end)}${end < s.length ? '…' : ''}`;
}

/**
 * Find the best matching timestamped line inside transcript or key_points so UI can jump
 * directly to the exact second the matched phrase is spoken.
 */
export function findTimecodeMatch(item, tokens) {
  if (!Array.isArray(tokens) || !tokens.length) return null;
  const lines = [];

  // Prefer key_points with [MM:SS] first, then transcript lines with [MM:SS]
  for (const kp of item.key_points || []) {
    const m = String(kp || '').match(/\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*(.+)/);
    if (m) lines.push({ source: 'key_point', timestamp: m[1], text: m[2], priority: 2 });
  }
  for (const rawLine of String(item.transcript || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const m = line.match(/^\[(\d{1,2}:\d{2}(?::\d{2})?)\]\s*(.+)/);
    if (m) lines.push({ source: 'transcript', timestamp: m[1], text: m[2], priority: 1 });
  }
  for (const kf of item.keyframes || []) {
    if (kf?.timestamp && kf?.caption) {
      lines.push({ source: 'keyframe', timestamp: String(kf.timestamp), text: String(kf.caption), priority: 1 });
    }
  }

  let best = null;
  for (const entry of lines) {
    const low = entry.text.toLowerCase();
    let hitCount = 0;
    let firstToken = '';
    for (const tk of tokens) {
      if (low.includes(tk)) {
        hitCount += 1;
        if (!firstToken) firstToken = tk;
      }
    }
    if (hitCount > 0) {
      const rank = hitCount * 10 + entry.priority;
      if (!best || rank > best.rank) {
        best = {
          rank,
          timestamp: entry.timestamp,
          seconds: parseClockToSeconds(entry.timestamp),
          source: entry.source,
          snippet: extractSnippet(entry.text, firstToken) || entry.text.slice(0, 64),
        };
      }
    }
  }
  if (!best) return null;
  return {
    timestamp: best.timestamp,
    seconds: best.seconds,
    source: best.source,
    snippet: best.snippet,
  };
}

export function scoreSearchMatch(it, tokens) {
  const fields = [
    { key: 'title', label: '标题命中', weight: 100, text: it.title || '' },
    { key: 'resources', label: '提及工具命中', weight: 78, text: (it.resources || []).join(' · ') },
    { key: 'author', label: '博主名命中', weight: 74, text: it.author || '' },
    { key: 'tldr', label: '核心结论命中', weight: 68, text: it.tldr || '' },
    { key: 'tags', label: '领域/标签命中', weight: 60, text: `${it.category || ''} ${it.content_type || ''} ${(it.tags || []).join(' ')}` },
    { key: 'points', label: '要点/步骤命中', weight: 36, text: [...(it.key_points || []), ...(it.steps || [])].join(' ') },
    {
      key: 'comments',
      label: '热评/避坑命中',
      weight: 32,
      text: `${it.comment_highlights || ''} ${it.pitfalls || ''} ${(it.comments || []).map((c) => `${c.user} ${c.text}`).join(' ')}`,
    },
    { key: 'body', label: '正文顺带提及', weight: 14, text: `${it.plain_explainer || ''} ${it.extra_notes || ''} ${it.user_notes || ''}` },
    {
      key: 'frames',
      label: '关键帧/逐字稿提及',
      weight: 10,
      text: `${(it.keyframes || []).map((k) => k.caption || '').join(' ')} ${it.transcript || ''}`,
    },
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

  const fullQuery = tokens.join(' ');
  if ((it.title || '').toLowerCase().includes(fullQuery)) totalScore += 45;

  const tcMatch = findTimecodeMatch(it, tokens);
  const reason = bestField ? bestField.label : '全文匹配';
  const snippet = tcMatch
    ? `[${tcMatch.timestamp}] ${tcMatch.snippet}`
    : bestField && bestField.weight < 65
      ? extractSnippet(bestField.text, bestToken)
      : '';

  return {
    score: totalScore,
    reason,
    snippet,
    match_timestamp: tcMatch?.timestamp || '',
    match_seconds: tcMatch ? tcMatch.seconds : null,
  };
}

/**
 * Initialize SQLite FTS5 virtual tables for videos and distilled_notes.
 * Gracefully degrades to { enabled: false } if SQLite build lacks FTS5.
 */
export function initFtsEngine(db) {
  let enabled = false;
  try {
    db.exec(`
      CREATE VIRTUAL TABLE IF NOT EXISTS videos_fts USING fts5(
        video_id UNINDEXED,
        title,
        author,
        category,
        tags_text,
        tldr,
        points_text,
        resources_text,
        comments_text,
        body_text,
        transcript,
        tokenize='unicode61'
      );
      CREATE VIRTUAL TABLE IF NOT EXISTS distilled_notes_fts USING fts5(
        note_id UNINDEXED,
        title,
        summary,
        category,
        tags_text,
        content_md,
        sources_text,
        tokenize='unicode61'
      );
    `);
    enabled = true;
  } catch {
    enabled = false;
  }

  function safeParseArr(str) {
    try {
      const v = JSON.parse(str || '[]');
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  }

  function syncVideoRow(row) {
    if (!enabled || !row || !row.id) return;
    try {
      const vid = Number(row.id);
      const tags = safeParseArr(row.tags_json).concat(safeParseArr(row.custom_tags_json)).join(' ');
      const points = safeParseArr(row.key_points_json).concat(safeParseArr(row.steps_json)).join(' ');
      const resources = safeParseArr(row.resources_json).join(' ');
      const comments = safeParseArr(row.comments_json)
        .map((c) => (typeof c === 'object' && c ? `${c.user || ''} ${c.text || ''}` : ''))
        .join(' ');
      const frames = safeParseArr(row.keyframes_json)
        .map((k) => (typeof k === 'object' && k ? k.caption || '' : ''))
        .join(' ');
      const deepRaw = (() => {
        try {
          const d = JSON.parse(row.deep_insights_json || '{}');
          if (!d || typeof d !== 'object') return '';
          const parts = [
            d.core_mechanism || '',
            d.personalized_angle || '',
            ...(Array.isArray(d.mental_models) ? d.mental_models : []),
            ...(Array.isArray(d.counterpoints) ? d.counterpoints : []),
            ...(Array.isArray(d.action_scenarios) ? d.action_scenarios : []),
            ...(Array.isArray(d.breadth_links) ? d.breadth_links : []),
            ...(Array.isArray(d.concepts) ? d.concepts.map((c) => `${c?.term || ''} ${c?.plain || ''}`) : []),
          ];
          return parts.filter(Boolean).join(' ');
        } catch {
          return '';
        }
      })();
      const body = [row.plain_explainer || '', deepRaw, row.pitfalls || '', row.extra_notes || '', row.user_notes || '', frames].join(' ');
      const cmtAll = [row.comment_highlights || '', comments].join(' ');
      db.prepare('DELETE FROM videos_fts WHERE video_id = ?').run(vid);
      db.prepare(`
        INSERT INTO videos_fts (
          video_id, title, author, category, tags_text, tldr,
          points_text, resources_text, comments_text, body_text, transcript
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        vid,
        String(row.title || ''),
        String(row.author || ''),
        String(row.custom_category || row.category || ''),
        tags,
        String(row.tldr || ''),
        points,
        resources,
        cmtAll,
        body,
        String(row.transcript || '')
      );
    } catch {}
  }

  function deleteVideoRow(id) {
    if (!enabled) return;
    try {
      db.prepare('DELETE FROM videos_fts WHERE video_id = ?').run(Number(id));
    } catch {}
  }

  function syncNoteRow(row) {
    if (!enabled || !row || !row.id) return;
    try {
      const nid = Number(row.id);
      const tags = safeParseArr(row.tags_json).join(' ');
      const sources = safeParseArr(row.source_videos_json)
        .map((sv) => `${sv.title || ''} ${sv.author || ''}`)
        .join(' ');
      db.prepare('DELETE FROM distilled_notes_fts WHERE note_id = ?').run(nid);
      db.prepare(`
        INSERT INTO distilled_notes_fts (note_id, title, summary, category, tags_text, content_md, sources_text)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        nid,
        String(row.title || ''),
        String(row.summary || ''),
        String(row.category || ''),
        tags,
        String(row.content_md || ''),
        sources
      );
    } catch {}
  }

  function deleteNoteRow(id) {
    if (!enabled) return;
    try {
      db.prepare('DELETE FROM distilled_notes_fts WHERE note_id = ?').run(Number(id));
    } catch {}
  }

  function rebuildIfNeeded(force = false) {
    if (!enabled) return { enabled: false, videos_indexed: 0, notes_indexed: 0 };
    try {
      const vCnt = Number(db.prepare('SELECT COUNT(*) AS c FROM videos').get()?.c || 0);
      const vfCnt = Number(db.prepare('SELECT COUNT(*) AS c FROM videos_fts').get()?.c || 0);
      if (force || vCnt !== vfCnt) {
        db.exec('DELETE FROM videos_fts');
        const rows = db.prepare(`
          SELECT v.*, u.user_notes, u.custom_category, u.custom_tags_json
          FROM videos v LEFT JOIN user_state u ON u.video_key = v.video_key
        `).all();
        for (const r of rows) syncVideoRow(r);
      }

      const nCnt = Number(db.prepare('SELECT COUNT(*) AS c FROM distilled_notes').get()?.c || 0);
      const nfCnt = Number(db.prepare('SELECT COUNT(*) AS c FROM distilled_notes_fts').get()?.c || 0);
      if (force || nCnt !== nfCnt) {
        db.exec('DELETE FROM distilled_notes_fts');
        const nRows = db.prepare('SELECT * FROM distilled_notes').all();
        for (const r of nRows) syncNoteRow(r);
      }

      return {
        enabled: true,
        videos_indexed: Number(db.prepare('SELECT COUNT(*) AS c FROM videos_fts').get()?.c || 0),
        notes_indexed: Number(db.prepare('SELECT COUNT(*) AS c FROM distilled_notes_fts').get()?.c || 0),
      };
    } catch {
      return { enabled: false, videos_indexed: 0, notes_indexed: 0 };
    }
  }

  /**
   * Build safe FTS5 MATCH expression for ASCII/alphanumeric words (>=2 chars).
   * Note: unicode61 tokenizes continuous CJK strings as single tokens, so pure-CJK
   * substring queries fall back cleanly to our in-memory substring scorer to avoid
   * any false negatives on Chinese substrings, while ASCII/English/mixed queries get
   * instant FTS5 bm25 acceleration.
   */
  function queryVideoIds(tokens) {
    if (!enabled || !Array.isArray(tokens) || !tokens.length) return null;
    // Only pre-filter via FTS5 when every token is ASCII word >=2 chars (prefix match guaranteed exact superset)
    const allAsciiPrefixable = tokens.every((t) => /^[a-z0-9_]{2,}$/i.test(t));
    if (!allAsciiPrefixable) return null;
    try {
      const expr = tokens.map((t) => `"${t.replace(/"/g, '')}"*`).join(' AND ');
      const rows = db.prepare('SELECT video_id, bm25(videos_fts) AS rank FROM videos_fts WHERE videos_fts MATCH ? ORDER BY rank LIMIT 400').all(expr);
      return new Set(rows.map((r) => Number(r.video_id)));
    } catch {
      return null;
    }
  }

  function queryNoteIds(tokens) {
    if (!enabled || !Array.isArray(tokens) || !tokens.length) return null;
    const allAsciiPrefixable = tokens.every((t) => /^[a-z0-9_]{2,}$/i.test(t));
    if (!allAsciiPrefixable) return null;
    try {
      const expr = tokens.map((t) => `"${t.replace(/"/g, '')}"*`).join(' AND ');
      const rows = db.prepare('SELECT note_id, bm25(distilled_notes_fts) AS rank FROM distilled_notes_fts WHERE distilled_notes_fts MATCH ? ORDER BY rank LIMIT 300').all(expr);
      return new Set(rows.map((r) => Number(r.note_id)));
    } catch {
      return null;
    }
  }

  rebuildIfNeeded(false);

  return {
    enabled,
    syncVideoRow,
    deleteVideoRow,
    syncNoteRow,
    deleteNoteRow,
    rebuildIfNeeded,
    queryVideoIds,
    queryNoteIds,
  };
}

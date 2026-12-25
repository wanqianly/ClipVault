import { normalizeDeconstruct } from '../parser.mjs';

export function createCompoundRepo({
  db,
  hydrateRow,
  selectJoinedBase,
  selectJoinedCompact,
  syncCatalogIndex,
  getItemById,
  listItems,
  getSetting,
  setSetting,
}) {
  function creatorMatchesVideo(creator, video) {
    const cPlat = String(creator?.platform || '').trim().toLowerCase();
    const vPlat = String(video?.platform || 'douyin').trim().toLowerCase();
    if (cPlat && vPlat && cPlat !== vPlat) return false;
    const cSec = String(creator?.sec_uid || '').trim();
    const vSec = String(video?.author_sec_uid || '').trim();
    if (cSec && vSec && cSec === vSec) return true;
    const cNick = String(creator?.nickname || '').trim().toLowerCase();
    const vNick = String(video?.author || '').trim().toLowerCase();
    return Boolean(cNick && vNick && cNick === vNick);
  }

  function listFollowedCreators(role = 'follow') {
    const targetRole = String(role || 'follow').trim().toLowerCase();
    const creators =
      targetRole === 'all'
        ? db.prepare('SELECT * FROM followed_creators ORDER BY pinned DESC, id DESC').all()
        : targetRole === 'benchmark'
          ? db.prepare("SELECT * FROM followed_creators WHERE role = 'benchmark' ORDER BY pinned DESC, id DESC").all()
          : db.prepare("SELECT * FROM followed_creators WHERE COALESCE(role, 'follow') = 'follow' ORDER BY pinned DESC, id DESC").all();
    const allVideos = db.prepare(selectJoinedBase).all().map(hydrateRow).filter((v) => v.status !== 'trash' && !v.is_demo);
    return creators.map((c) => {
      const cRole = c.role === 'benchmark' ? 'benchmark' : 'follow';
      const scopedVideos = allVideos.filter((v) =>
        cRole === 'benchmark'
          ? (v.workspace_scope === 'benchmark' || v.pro_linked)
          : v.workspace_scope !== 'benchmark'
      );
      const matched = scopedVideos.filter((v) => creatorMatchesVideo(c, v));
      matched.sort((a, b) => (b.published_at || b.collected_at || '').localeCompare(a.published_at || a.collected_at || '') || b.id - a.id);
      return {
        ...c,
        role: cRole,
        pinned: Boolean(c.pinned),
        niche: c.niche || '',
        benchmark_schedule: c.benchmark_schedule === 'now' ? 'now' : 'next',
        benchmark_note: c.benchmark_note || '',
        persona_summary: c.persona_summary || '',
        hook_formula: c.hook_formula || '',
        pacing_profile: c.pacing_profile || '',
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

  function updateFollowedCreator(id, patch = {}) {
    const existing = db.prepare('SELECT * FROM followed_creators WHERE id = ?').get(Number(id));
    if (!existing) return null;
    const now = new Date().toISOString();
    const pinned = patch.pinned !== undefined ? (patch.pinned ? 1 : 0) : Number(existing.pinned || 0);
    const niche = patch.niche !== undefined ? String(patch.niche || '').trim().slice(0, 64) : (existing.niche || '');
    const benchmarkNote = patch.benchmark_note !== undefined ? String(patch.benchmark_note || '').trim().slice(0, 600) : (existing.benchmark_note || '');
    const personaSummary = patch.persona_summary !== undefined ? String(patch.persona_summary || '').trim().slice(0, 600) : (existing.persona_summary || '');
    const hookFormula = patch.hook_formula !== undefined ? String(patch.hook_formula || '').trim().slice(0, 600) : (existing.hook_formula || '');
    const pacingProfile = patch.pacing_profile !== undefined ? String(patch.pacing_profile || '').trim().slice(0, 400) : (existing.pacing_profile || '');
    const schedule = patch.benchmark_schedule !== undefined ? (patch.benchmark_schedule === 'now' ? 'now' : 'next') : (existing.benchmark_schedule || 'next');
    db.prepare(`
      UPDATE followed_creators
      SET pinned = ?, niche = ?, benchmark_note = ?, persona_summary = ?, hook_formula = ?, pacing_profile = ?, benchmark_schedule = ?, updated_at = ?
      WHERE id = ?
    `).run(pinned, niche, benchmarkNote, personaSummary, hookFormula, pacingProfile, schedule, now, existing.id);
    return listFollowedCreators('all').find((c) => c.id === existing.id) || null;
  }

  function getBenchmarkCreatorsDeepDive() {
    const benchCreators = listFollowedCreators('benchmark');
    const followCreators = listFollowedCreators('follow');
    const allVideos = db
      .prepare(selectJoinedCompact)
      .all()
      .map(hydrateRow)
      .filter((v) => v.status !== 'trash' && !v.is_demo);

    const parseDur = (raw) => {
      const s = String(raw || '').trim();
      if (!s) return 0;
      if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
      const parts = s.split(':').map(Number);
      if (parts.some((n) => !Number.isFinite(n))) return 0;
      if (parts.length === 2) return parts[0] * 60 + parts[1];
      if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
      return 0;
    };

    const assignedVideoIds = new Set();
    const proPoolVideos = allVideos.filter((v) => v.workspace_scope === 'benchmark' || v.pro_linked);
    const deepCreators = benchCreators.map((c) => {
      const matched = proPoolVideos
        .filter((v) => creatorMatchesVideo(c, v))
        .sort((a, b) => (b.published_at || b.collected_at || '').localeCompare(a.published_at || a.collected_at || '') || b.id - a.id);
      for (const m of matched) assignedVideoIds.add(m.id);

      const hookCounts = {};
      const topHooks = [];
      const tagCounts = {};
      let diggSum = 0;
      let durSum = 0;
      let durCnt = 0;
      let musicCount = 0;
      let topVideo = null;

      for (const v of matched) {
        diggSum += Number(v.digg_count || 0);
        if (!topVideo || Number(v.digg_count || 0) > Number(topVideo.digg_count || 0)) topVideo = v;
        const sec = parseDur(v.duration) || Number(v.music_meta?.duration_sec || 0);
        if (sec > 0) { durSum += sec; durCnt += 1; }
        if (v.music_meta?.local_audio_path || v.music_meta?.bpm) musicCount += 1;
        for (const t of (v.tags || [])) tagCounts[t] = (tagCounts[t] || 0) + 1;
        const ht = v.deconstruct?.hook_type || '';
        const hl = v.deconstruct?.hook_line || v.tldr || '';
        if (ht) hookCounts[ht] = (hookCounts[ht] || 0) + 1;
        if (hl && topHooks.length < 6) {
          topHooks.push({
            video_id: v.id,
            title: v.title,
            hook_type: ht || '核心钩子',
            hook_line: hl,
            digg_count: v.digg_count,
          });
        }
      }

      const topTags = Object.entries(tagCounts)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 8)
        .map(([name, count]) => ({ name, count }));

      return {
        ...c,
        videos: matched.slice(0, 60),
        metrics: {
          video_count: matched.length,
          deconstructed_count: matched.filter((v) => v.deconstruct_status === 'done').length,
          cached_count: matched.filter((v) => Boolean(v.local_video_path)).length,
          music_count: musicCount,
          avg_digg: matched.length ? Math.round(diggSum / matched.length) : 0,
          avg_duration_sec: durCnt ? Math.round(durSum / durCnt) : 0,
          top_video_title: topVideo?.title || '',
          top_video_digg: topVideo?.digg_count || 0,
        },
        hook_distribution: Object.entries(hookCounts)
          .sort((a, b) => b[1] - a[1])
          .map(([type, count]) => ({ type, count })),
        top_hooks: topHooks,
        top_tags: topTags,
      };
    });

    const proVideos = allVideos
      .filter((v) => v.workspace_scope === 'benchmark' || v.pro_linked)
      .sort((a, b) => (b.updated_at || '').localeCompare(a.updated_at || '') || b.id - a.id);

    return {
      creators: deepCreators,
      follow_creators: followCreators,
      pro_videos: proVideos.slice(0, 80),
      standalone_pro_videos: proVideos.filter((v) => !assignedVideoIds.has(v.id)).slice(0, 40),
    };
  }

  function reconcileCreatorZoneFlags() {
    const activeCreators = db.prepare("SELECT platform, sec_uid, nickname FROM followed_creators WHERE COALESCE(role, 'follow') = 'follow'").all();
    const secSet = new Set(
      activeCreators
        .filter((c) => String(c.sec_uid || '').trim())
        .map((c) => `${String(c.platform || 'douyin').trim().toLowerCase()}:${String(c.sec_uid || '').trim()}`)
    );
    const nickSet = new Set(
      activeCreators
        .filter((c) => String(c.nickname || '').trim())
        .map((c) => `${String(c.platform || 'douyin').trim().toLowerCase()}:${String(c.nickname || '').trim().toLowerCase()}`)
    );
    // Benchmark videos NEVER belong in Creator Zone
    db.prepare("UPDATE videos SET creator_zone = 0 WHERE workspace_scope = 'benchmark' AND creator_zone = 1").run();
    const flagged = db.prepare("SELECT id, platform, author, author_sec_uid FROM videos WHERE creator_zone = 1 AND workspace_scope != 'benchmark'").all();
    const clearStmt = db.prepare('UPDATE videos SET creator_zone = 0 WHERE id = ?');
    for (const row of flagged) {
      const rowPlat = String(row.platform || 'douyin').trim().toLowerCase();
      const keep =
        (row.author_sec_uid && secSet.has(`${rowPlat}:${String(row.author_sec_uid).trim()}`)) ||
        (row.author && nickSet.has(`${rowPlat}:${String(row.author).trim().toLowerCase()}`));
      if (!keep) clearStmt.run(row.id);
    }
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
    let finalRole;
    if (existing?.role === 'benchmark') {
      finalRole = input.role === 'follow' && input.force_role === true ? 'follow' : 'benchmark';
    } else {
      finalRole = input.role === 'benchmark' ? 'benchmark' : 'follow';
    }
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
              AND NOT EXISTS (SELECT 1 FROM user_state u WHERE u.video_key = videos.video_key AND u.status = 'trash')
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
              AND NOT EXISTS (SELECT 1 FROM user_state u WHERE u.video_key = videos.video_key AND u.status = 'trash')
          `).run(niche, niche, defaultQueuedStatus, now, platform, resolvedNick);
        }
      }
      reconcileCreatorZoneFlags();
      syncCatalogIndex();
    } else {
      // Only mark vault videos for VIP Creator Zone
      if (resolvedSec) {
        db.prepare(`
          UPDATE videos SET creator_zone = 1
          WHERE workspace_scope != 'benchmark' AND platform = ? AND author_sec_uid = ?
            AND NOT EXISTS (SELECT 1 FROM user_state u WHERE u.video_key = videos.video_key AND u.status = 'trash')
        `).run(platform, resolvedSec);
      }
      if (resolvedNick) {
        db.prepare(`
          UPDATE videos SET creator_zone = 1
          WHERE workspace_scope != 'benchmark' AND platform = ? AND lower(author) = lower(?)
            AND NOT EXISTS (SELECT 1 FROM user_state u WHERE u.video_key = videos.video_key AND u.status = 'trash')
        `).run(platform, resolvedNick);
      }
    }

    return listFollowedCreators('all').find((c) => c.id === targetId) || null;
  }

  function repatriateBenchmarkCreator(id, opts = {}) {
    const existing = db.prepare('SELECT * FROM followed_creators WHERE id = ?').get(Number(id));
    if (!existing) return null;
    const target = opts.target === 'vault_only' ? 'vault_only' : 'follow';
    const now = new Date().toISOString();
    const restoredZone = target === 'follow' ? 1 : 0;

    // Collect all videos belonging to this creator before updating so we can clean queued tasks cleanly
    const matchedIds = new Set();
    if (existing.sec_uid) {
      const rows = db
        .prepare('SELECT id FROM videos WHERE platform = ? AND author_sec_uid = ?')
        .all(existing.platform, existing.sec_uid);
      for (const r of rows) matchedIds.add(Number(r.id));
    }
    if (existing.nickname) {
      const rows = db
        .prepare('SELECT id FROM videos WHERE platform = ? AND lower(author) = lower(?)')
        .all(existing.platform, existing.nickname);
      for (const r of rows) matchedIds.add(Number(r.id));
    }

    if (target === 'follow') {
      db.prepare("UPDATE followed_creators SET role = 'follow', updated_at = ? WHERE id = ?").run(now, existing.id);
    } else {
      db.prepare('DELETE FROM followed_creators WHERE id = ?').run(existing.id);
    }

    let restoredCount = 0;
    const restoreStmt = db.prepare(`
      UPDATE videos
      SET workspace_scope = 'vault',
          pro_linked = 0,
          creator_zone = ?,
          deconstruct_status = CASE WHEN deconstruct_status IN ('queued_now', 'queued_next', 'running') THEN 'none' ELSE deconstruct_status END,
          updated_at = ?
      WHERE id = ?
    `);
    for (const vid of matchedIds) {
      restoredCount += restoreStmt.run(restoredZone, now, vid).changes;
    }

    // Cancel pending/running compound tasks for this creator and their videos so no ghost worker resurrects them
    try {
      db.prepare("DELETE FROM compound_tasks WHERE target_type = 'creator' AND target_id = ? AND status IN ('queued', 'running')").run(existing.id);
      if (existing.nickname) {
        db.prepare("DELETE FROM compound_tasks WHERE lower(author) = lower(?) AND status IN ('queued', 'running')").run(existing.nickname);
      }
      for (const vid of matchedIds) {
        db.prepare("DELETE FROM compound_tasks WHERE target_type = 'video' AND target_id = ? AND status IN ('queued', 'running')").run(vid);
      }
    } catch {}

    reconcileCreatorZoneFlags();
    syncCatalogIndex();
    return {
      ok: true,
      target,
      creator_id: existing.id,
      nickname: existing.nickname || '',
      platform: existing.platform || 'douyin',
      restored_videos_count: restoredCount,
    };
  }

  function removeFollowedCreator(id, opts = {}) {
    const existing = db.prepare('SELECT * FROM followed_creators WHERE id = ?').get(Number(id));
    if (!existing) return false;
    if (existing.role === 'benchmark' && opts.restoreVideosToVault) {
      const res = repatriateBenchmarkCreator(existing.id, { target: 'vault_only' });
      return Boolean(res?.ok);
    }
    const deleted = db.prepare('DELETE FROM followed_creators WHERE id = ?').run(Number(id)).changes > 0;
    if (deleted) {
      try {
        db.prepare("DELETE FROM compound_tasks WHERE target_type = 'creator' AND target_id = ? AND status IN ('queued', 'running')").run(existing.id);
      } catch {}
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
          : ['queued_now', 'queued_next', 'running'].includes(cur.deconstruct_status)
            ? 'none'
            : cur.deconstruct_status;
      db.prepare(`
        UPDATE videos
        SET workspace_scope = ?,
            pro_linked = CASE WHEN ? = 'vault' THEN 0 ELSE pro_linked END,
            creator_zone = CASE WHEN ? = 'benchmark' THEN 0 ELSE creator_zone END,
            deconstruct_status = ?,
            benchmark_niche = CASE WHEN ? != '' THEN ? ELSE benchmark_niche END,
            benchmark_note = CASE WHEN ? IS NOT NULL THEN ? ELSE benchmark_note END,
            updated_at = ?
        WHERE id = ?
      `).run(
        targetScope,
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
      if (targetScope === 'vault') {
        try {
          db.prepare("DELETE FROM compound_tasks WHERE target_type = 'video' AND target_id = ? AND status IN ('queued', 'running')").run(id);
        } catch {}
      }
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

  function normalizePersonaFields(raw = {}) {
    const tags = Array.isArray(raw.persona_tags)
      ? raw.persona_tags.map((t) => String(t || '').trim().slice(0, 24)).filter(Boolean).slice(0, 12)
      : String(raw.persona_tags || '')
          .split(/[,，、\s]+/)
          .map((t) => t.trim().slice(0, 24))
          .filter(Boolean)
          .slice(0, 12);
    return {
      account_name: String(raw.account_name || '').trim().slice(0, 60),
      niche: String(raw.niche || '').trim().slice(0, 80),
      content_goal: String(raw.content_goal || '').trim().slice(0, 140),
      audience: String(raw.audience || '').trim().slice(0, 160),
      tone: String(raw.tone || '').trim().slice(0, 140),
      opening_hook_style: String(raw.opening_hook_style || '').trim().slice(0, 180),
      signature_cta: String(raw.signature_cta || '').trim().slice(0, 180),
      visual_style: String(raw.visual_style || '').trim().slice(0, 200),
      content_boundaries: String(raw.content_boundaries || '').trim().slice(0, 220),
      moat_cases: String(raw.moat_cases || '').trim().slice(0, 320),
      custom_rules: String(raw.custom_rules || '').trim().slice(0, 500),
      persona_tags: tags,
    };
  }

  function getCreatorPersona() {
    const saved = getSetting('creator_persona', {}) || {};
    const base = normalizePersonaFields(saved);
    const presets = Array.isArray(saved.presets)
      ? saved.presets
          .slice(0, 6)
          .map((p, i) => ({
            id: String(p?.id || `preset_${i + 1}`).slice(0, 32),
            label: String(p?.label || p?.account_name || `方案 ${i + 1}`).slice(0, 30),
            ...normalizePersonaFields(p || {}),
          }))
      : [];
    return {
      ...base,
      active_preset_id: String(saved.active_preset_id || presets[0]?.id || 'main').slice(0, 32),
      presets,
    };
  }

  function saveCreatorPersona(input = {}) {
    const base = normalizePersonaFields(input);
    const presets = Array.isArray(input.presets)
      ? input.presets
          .slice(0, 6)
          .map((p, i) => ({
            id: String(p?.id || `preset_${i + 1}`).slice(0, 32),
            label: String(p?.label || p?.account_name || `方案 ${i + 1}`).slice(0, 30),
            ...normalizePersonaFields(p || {}),
          }))
      : [];
    const clean = {
      ...base,
      active_preset_id: String(input.active_preset_id || presets[0]?.id || 'main').slice(0, 32),
      presets,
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
    const isCompact = filters.compact === true || filters.compact === '1' || filters.compact === 'true';
    const creators = listFollowedCreators('follow');
    const creatorId = Number(filters.creator_id || 0);
    const targetCreators = creatorId > 0 ? creators.filter((c) => c.id === creatorId) : creators;
    if (targetCreators.length === 0) {
      return { creators, items: [], total: 0 };
    }
    const all = db
      .prepare(isCompact ? selectJoinedCompact : selectJoinedBase)
      .all()
      .map(hydrateRow)
      .filter((v) => v.status !== 'trash' && !v.is_demo && v.workspace_scope !== 'benchmark');
    const items = all.filter((v) => targetCreators.some((c) => creatorMatchesVideo(c, v)));

    // 严格按「左边最新 -> 右边最老」时间轴倒序（published_at DESC, collected_at DESC, id DESC）
    items.sort((a, b) => {
      const da = a.published_at || a.collected_at || '';
      const dbStr = b.published_at || b.collected_at || '';
      return dbStr.localeCompare(da) || b.id - a.id;
    });
    if (isCompact) {
      for (const it of items) {
        it.transcript = '';
        it.raw_text = '';
        it.related = [];
      }
    }
    return { creators, items, total: items.length };
  }

  return {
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
  };
}

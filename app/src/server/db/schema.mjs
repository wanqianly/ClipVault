export const DEFAULT_CONFIG = {
  platforms: ['douyin'],
  scopes: ['favorite'], // 全局兜底默认值（向后兼容旧版脚本）；实际抓取优先读取下方按平台独立配置的 platform_scopes
  platform_scopes: {}, // 按平台独立配置抓取范围（Record<platformId, Array<'favorite' | 'like'>>，如 { douyin: ['favorite'], bilibili: ['favorite', 'like'] }）
  scope_confirmed: false, // 首次接入前由 Agent 与主人确认平台与收藏/喜爱范围后置为 true
  initial_top_n: 15,
  incremental_only_after_init: true,
  initial_completed: false,
  initialized_scopes: [], // 按 platform:scope 独立追踪冷启动（如 ['douyin:favorite']），避免升级重算或新开平台全量雪崩
  schedule: {
    enabled: true,
    frequency: 'daily', // 'daily' | 'every_3_days' | 'weekly' | 'manual'
    time: '23:00',
    catch_up_on_boot: true,
    inbox_backlog_ask_threshold: 40, // 待检阅积压达到多少条时先让 Agent 问主人（0=关闭）
    large_batch_ask_threshold: 25, // 单次新增超过多少条时先让 Agent 问主人（0=关闭）
  },
  penetration: {
    max_keyframes: 0, // 0 = 按视频时长自动自适应（3~15帧）；也可设固定值 4/6/8/12/16
    contact_sheet: true,
    keep_raw_video: false,
    prefer_keyframe_cover: true,
    whisper_model: 'small',
    extract_music: true,
  },
  storage: {
    video_cache_enabled: true, // 默认开启：新穿透视频自动视觉无损精压缓存本地
    video_codec_preset: 'h264_balanced', // h264_balanced (方案A默认) | hevc_compact | off
    max_limit_gb: 10, // 总空间上限（软件+视频+知识库），默认 10G，可在设置中调整
    warn_thresholds_gb: [1, 3, 5, 8], // 分级提醒阈值（GB）
    auto_prune: true, // 达到上限时自动清理最久未看且非标星/非重点博主的旧视频缓存
  },
};

export function initDatabaseSchema(db) {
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

    CREATE TABLE IF NOT EXISTS clippro_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      source_plugin TEXT DEFAULT 'manual',
      source_video_id INTEGER DEFAULT 0,
      source_video_key TEXT DEFAULT '',
      aspect_ratio TEXT DEFAULT '9:16',
      duration_sec REAL DEFAULT 0,
      preview_image_path TEXT DEFAULT '',
      manifest_path TEXT DEFAULT '',
      slots_json TEXT DEFAULT '[]',
      tags_json TEXT DEFAULT '[]',
      notes TEXT DEFAULT '',
      starred INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS clippro_formats (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      source_video_id INTEGER DEFAULT 0,
      source_video_key TEXT DEFAULT '',
      aspect_ratio TEXT DEFAULT '9:16',
      fps INTEGER DEFAULT 30,
      resolution TEXT DEFAULT '1080x1920',
      hook_type TEXT DEFAULT '',
      pacing_bpm REAL DEFAULT 0,
      subtitle_style_json TEXT DEFAULT '{}',
      structure_beats_json TEXT DEFAULT '[]',
      color_palette_json TEXT DEFAULT '[]',
      notes TEXT DEFAULT '',
      starred INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS clippro_music_assets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      source_video_id INTEGER DEFAULT 0,
      source_video_key TEXT DEFAULT '',
      title TEXT NOT NULL,
      author TEXT DEFAULT '',
      platform TEXT DEFAULT '',
      audio_path TEXT DEFAULT '',
      duration_sec REAL DEFAULT 0,
      bpm REAL DEFAULT 0,
      beat_confidence REAL DEFAULT 0,
      energy_profile_json TEXT DEFAULT '[]',
      beat_markers_json TEXT DEFAULT '[]',
      highlight_beats_json TEXT DEFAULT '[]',
      mood_tags_json TEXT DEFAULT '[]',
      compliance_note TEXT DEFAULT '',
      starred INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS clippro_projects (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      project_dir TEXT DEFAULT '',
      template_id INTEGER DEFAULT 0,
      format_id INTEGER DEFAULT 0,
      music_asset_id INTEGER DEFAULT 0,
      source_video_ids_json TEXT DEFAULT '[]',
      source_note_ids_json TEXT DEFAULT '[]',
      status TEXT DEFAULT 'draft',
      output_video_path TEXT DEFAULT '',
      revision INTEGER DEFAULT 1,
      notes TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS clippro_ideas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      content TEXT DEFAULT '',
      kind TEXT DEFAULT 'idea',
      status TEXT DEFAULT 'inbox',
      priority TEXT DEFAULT 'normal',
      tags_json TEXT DEFAULT '[]',
      linked_video_ids_json TEXT DEFAULT '[]',
      linked_note_ids_json TEXT DEFAULT '[]',
      linked_template_id INTEGER DEFAULT 0,
      reference_urls_json TEXT DEFAULT '[]',
      pinned INTEGER DEFAULT 0,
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
    CREATE INDEX IF NOT EXISTS idx_clippro_templates_updated ON clippro_templates(starred DESC, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_clippro_formats_updated ON clippro_formats(starred DESC, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_clippro_music_updated ON clippro_music_assets(starred DESC, updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_clippro_projects_updated ON clippro_projects(updated_at DESC);
    CREATE INDEX IF NOT EXISTS idx_clippro_ideas_updated ON clippro_ideas(pinned DESC, updated_at DESC);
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
    ['media_released', 'INTEGER DEFAULT 0'],
    ['deep_insights_json', "TEXT DEFAULT '{}'"],
    ['music_meta_json', "TEXT DEFAULT '{}'"],
    ['pro_linked', 'INTEGER DEFAULT 0'],
    ['pro_role', "TEXT DEFAULT ''"],
  ];
  for (const [col, def] of migrations) {
    if (!cols.has(col)) db.exec(`ALTER TABLE videos ADD COLUMN ${col} ${def};`);
  }
  db.exec('CREATE INDEX IF NOT EXISTS idx_videos_workspace_scope ON videos(workspace_scope);');
  db.exec('CREATE INDEX IF NOT EXISTS idx_videos_pro_linked ON videos(pro_linked);');

  const creatorCols = new Set(db.prepare('PRAGMA table_info(followed_creators)').all().map((c) => c.name));
  const creatorMigrations = [
    ['history_days', 'INTEGER DEFAULT 365'],
    ['role', "TEXT DEFAULT 'follow'"],
    ['niche', "TEXT DEFAULT ''"],
    ['benchmark_schedule', "TEXT DEFAULT 'next'"],
    ['benchmark_note', "TEXT DEFAULT ''"],
    ['pinned', 'INTEGER DEFAULT 0'],
    ['persona_summary', "TEXT DEFAULT ''"],
    ['hook_formula', "TEXT DEFAULT ''"],
    ['pacing_profile', "TEXT DEFAULT ''"],
  ];
  for (const [col, def] of creatorMigrations) {
    if (!creatorCols.has(col)) db.exec(`ALTER TABLE followed_creators ADD COLUMN ${col} ${def};`);
  }

  const coldCols = new Set(db.prepare('PRAGMA table_info(cold_archive)').all().map((c) => c.name));
  if (!coldCols.has('user_deleted')) {
    db.exec('ALTER TABLE cold_archive ADD COLUMN user_deleted INTEGER DEFAULT 0;');
  }

  // Safe migrations for ClipPro shared ecosystem tables (v4.0)
  const ensureCols = (table, list) => {
    const existing = new Set(db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name));
    for (const [col, def] of list) {
      if (!existing.has(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def};`);
    }
  };
  ensureCols('clippro_templates', [
    ['asset_type', "TEXT DEFAULT 'video_template'"],
    ['preview_images_json', "TEXT DEFAULT '[]'"],
    ['spec_json', "TEXT DEFAULT '{}'"],
    ['source_file_path', "TEXT DEFAULT ''"],
    ['pack_source', "TEXT DEFAULT 'local'"],
  ]);
  ensureCols('clippro_music_assets', [
    ['instrumental_path', "TEXT DEFAULT ''"],
    ['vocals_path', "TEXT DEFAULT ''"],
    ['separation_model', "TEXT DEFAULT ''"],
    ['published_at', "TEXT DEFAULT ''"],
    ['viral_period', "TEXT DEFAULT ''"],
    ['viral_start_sec', 'REAL DEFAULT 0'],
    ['viral_end_sec', 'REAL DEFAULT 0'],
    ['recommend_score', 'INTEGER DEFAULT 0'],
    ['recommend_reason', "TEXT DEFAULT ''"],
    ['curation_status', "TEXT DEFAULT 'inbox'"],
    ['source_url', "TEXT DEFAULT ''"],
    ['chart_source', "TEXT DEFAULT ''"],
    ['chart_rank', 'INTEGER DEFAULT 0'],
    ['bvid', "TEXT DEFAULT ''"],
    ['song_id', "TEXT DEFAULT ''"],
    ['scene_board', "TEXT DEFAULT ''"],
    ['ai_original_path', "TEXT DEFAULT ''"],
    ['ai_original_model', "TEXT DEFAULT ''"],
    ['ai_original_prompt', "TEXT DEFAULT ''"],
    ['ai_original_bpm', 'REAL DEFAULT 0'],
    ['ai_original_duration_sec', 'REAL DEFAULT 0'],
    ['ai_original_created_at', "TEXT DEFAULT ''"],
    ['copyright_tier', "TEXT DEFAULT ''"],
  ]);

  db.exec(`
    CREATE TABLE IF NOT EXISTS clippro_lyria_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      music_asset_id INTEGER DEFAULT 0,
      music_title TEXT DEFAULT '',
      model TEXT NOT NULL,
      cost_usd REAL DEFAULT 0.08,
      status TEXT DEFAULT 'ok',
      trigger_source TEXT DEFAULT 'manual',
      key_source TEXT DEFAULT '',
      prompt_preview TEXT DEFAULT '',
      output_path TEXT DEFAULT '',
      error_message TEXT DEFAULT '',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_lyria_ledger_created ON clippro_lyria_ledger(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_lyria_ledger_music ON clippro_lyria_ledger(music_asset_id);
  `);

  db.exec(`
    CREATE TABLE IF NOT EXISTS clippro_trend_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      uid TEXT UNIQUE NOT NULL,
      board TEXT NOT NULL,
      board_label TEXT DEFAULT '',
      item_kind TEXT DEFAULT 'video',
      platform TEXT DEFAULT '',
      rank INTEGER DEFAULT 0,
      title TEXT NOT NULL,
      author TEXT DEFAULT '',
      cover_url TEXT DEFAULT '',
      url TEXT DEFAULT '',
      external_id TEXT DEFAULT '',
      summary TEXT DEFAULT '',
      duration_sec INTEGER DEFAULT 0,
      duration_text TEXT DEFAULT '',
      published_at TEXT DEFAULT '',
      hot_value INTEGER DEFAULT 0,
      like_count INTEGER DEFAULT 0,
      fav_count INTEGER DEFAULT 0,
      comment_count INTEGER DEFAULT 0,
      coin_count INTEGER DEFAULT 0,
      fav_rate REAL DEFAULT 0,
      like_rate REAL DEFAULT 0,
      viral_score INTEGER DEFAULT 0,
      badge_text TEXT DEFAULT '',
      tags_json TEXT DEFAULT '[]',
      detail_json TEXT DEFAULT '{}',
      starred INTEGER NOT NULL DEFAULT 0,
      starred_at TEXT DEFAULT '',
      synced_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_clippro_trends_board_rank ON clippro_trend_items(board, rank ASC);
  `);
  ensureCols('clippro_trend_items', [
    ['detail_json', "TEXT DEFAULT '{}'"],
    ['starred', 'INTEGER NOT NULL DEFAULT 0'],
    ['starred_at', "TEXT DEFAULT ''"],
  ]);

  db.exec(`
    CREATE TABLE IF NOT EXISTS clippro_fragments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      source_video_id INTEGER DEFAULT 0,
      source_video_title TEXT DEFAULT '',
      source_author TEXT DEFAULT '',
      platform TEXT DEFAULT '',
      title TEXT NOT NULL,
      role_tag TEXT DEFAULT '高能片段',
      start_sec REAL DEFAULT 0,
      end_sec REAL DEFAULT 0,
      duration_sec REAL DEFAULT 0,
      width INTEGER DEFAULT 0,
      height INTEGER DEFAULT 0,
      fps REAL DEFAULT 30,
      clip_mp4_path TEXT DEFAULT '',
      clip_audio_path TEXT DEFAULT '',
      pack_dir TEXT DEFAULT '',
      pack_md_path TEXT DEFAULT '',
      keyframes_json TEXT DEFAULT '[]',
      transcript_excerpt TEXT DEFAULT '',
      technique_notes TEXT DEFAULT '',
      fx_codes_json TEXT DEFAULT '[]',
      bpm INTEGER DEFAULT 0,
      starred INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_clippro_fragments_video ON clippro_fragments(source_video_id);
    CREATE INDEX IF NOT EXISTS idx_clippro_fragments_role ON clippro_fragments(role_tag);
  `);
  ensureCols('clippro_projects', [
    ['project_kind', "TEXT DEFAULT 'video'"],
    ['target_editor', "TEXT DEFAULT 'popost'"],
    ['draft_path', "TEXT DEFAULT ''"],
    ['qa_report_json', "TEXT DEFAULT '{}'"],
    ['contact_sheet_path', "TEXT DEFAULT ''"],
    ['idea_id', 'INTEGER DEFAULT 0'],
  ]);

  db.exec(`
    CREATE TABLE IF NOT EXISTS clippro_productions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      slug TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      stage TEXT NOT NULL DEFAULT 'idea',
      priority TEXT NOT NULL DEFAULT 'normal',
      source_kind TEXT DEFAULT 'manual',
      source_id TEXT DEFAULT '',
      source_title TEXT DEFAULT '',
      source_author TEXT DEFAULT '',
      source_url TEXT DEFAULT '',
      source_platform TEXT DEFAULT '',
      source_transcript TEXT DEFAULT '',
      deconstruct_skill_id TEXT DEFAULT '',
      rewrite_skill_id TEXT DEFAULT '',
      deconstruct_5d_json TEXT DEFAULT '{}',
      draft_script TEXT DEFAULT '',
      de_ai_enabled INTEGER NOT NULL DEFAULT 1,
      last_feedback TEXT DEFAULT '',
      script_history_json TEXT DEFAULT '[]',
      linked_fx_json TEXT DEFAULT '[]',
      linked_music_json TEXT DEFAULT '[]',
      linked_fragments_json TEXT DEFAULT '[]',
      dispatch_pack_dir TEXT DEFAULT '',
      dispatch_pack_name TEXT DEFAULT '',
      dispatch_platforms_json TEXT DEFAULT '{}',
      markdown_path TEXT DEFAULT '',
      notes TEXT DEFAULT '',
      published_at TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_clippro_productions_stage ON clippro_productions(stage, updated_at DESC);

    CREATE TABLE IF NOT EXISTS clippro_publish_metrics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      production_id INTEGER NOT NULL,
      platform TEXT NOT NULL,
      post_url TEXT DEFAULT '',
      views INTEGER DEFAULT 0,
      likes INTEGER DEFAULT 0,
      saves INTEGER DEFAULT 0,
      comments INTEGER DEFAULT 0,
      shares INTEGER DEFAULT 0,
      watch_rate REAL DEFAULT 0,
      followers_gained INTEGER DEFAULT 0,
      avg_watch_sec REAL DEFAULT 0,
      diagnosis TEXT DEFAULT '',
      raw_extra_json TEXT DEFAULT '{}',
      snapshot_stage TEXT DEFAULT 'manual',
      source_agent TEXT DEFAULT 'manual',
      recorded_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_clippro_metrics_prod ON clippro_publish_metrics(production_id, recorded_at DESC);
  `);
  ensureCols('clippro_publish_metrics', [
    ['followers_gained', 'INTEGER DEFAULT 0'],
    ['avg_watch_sec', 'REAL DEFAULT 0'],
    ['diagnosis', "TEXT DEFAULT ''"],
    ['raw_extra_json', "TEXT DEFAULT '{}'"],
  ]);
  ensureCols('clippro_productions', [
    ['review_notes', "TEXT DEFAULT ''"],
  ]);

  db.exec(`
    CREATE TABLE IF NOT EXISTS clippro_agent_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT UNIQUE NOT NULL,
      job_type TEXT NOT NULL,
      title TEXT NOT NULL,
      target_type TEXT DEFAULT '',
      target_id INTEGER DEFAULT 0,
      prompt TEXT NOT NULL,
      payload_json TEXT DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'queued',
      executor TEXT DEFAULT 'mcp_queue',
      result_text TEXT DEFAULT '',
      result_json TEXT DEFAULT '{}',
      result_summary TEXT DEFAULT '',
      error_message TEXT DEFAULT '',
      elapsed_ms INTEGER DEFAULT 0,
      created_at TEXT NOT NULL,
      started_at TEXT DEFAULT '',
      completed_at TEXT DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS idx_clippro_agent_jobs_status ON clippro_agent_jobs(status, created_at DESC);
  `);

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
}

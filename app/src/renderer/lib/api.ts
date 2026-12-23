import type { PenetrationLevel } from './utils';

export interface KeyframeItem {
  timestamp: string;
  src: string;
  caption?: string;
}

export interface MusicMeta {
  title: string;
  author: string;
  album: string;
  music_id: string;
  platform: string;
  source_kind: 'original_sound' | 'bgm' | '';
  is_original_sound: boolean;
  duration_sec: number;
  cover_url: string;
  local_audio_path: string;
  audio_codec: string;
  audio_bitrate_kbps: number;
  audio_size_bytes: number;
  bpm: number;
  beat_confidence: number;
  beat_markers_sec: number[];
  highlight_beats_sec: number[];
  energy_profile: number[];
  detected_via: string;
  extracted_at: string;
  compliance_note: string;
}

export interface DeepInsights {
  core_mechanism?: string;
  mental_models?: string[];
  counterpoints?: string[];
  concepts?: Array<{ term: string; plain: string; analogy?: string }>;
  action_scenarios?: string[];
  breadth_links?: string[];
  follow_up_questions?: string[];
  personalized_angle?: string;
  updated_at?: string;
}

export interface ReaderProfile {
  identity: string;
  current_focus: string;
  knowledge_level: 'beginner' | 'intermediate' | 'advanced';
  reading_depth: 'concise' | 'balanced' | 'deep';
  preferred_lenses: string[];
  anti_preferences: string;
  custom_prompt_note: string;
}

export interface RelatedItem {
  id: number;
  title: string;
  author: string;
  platform: string;
  rating: number;
  score: number;
  tldr?: string;
  match_reasons?: string[];
}

export interface CommentItem {
  user: string;
  text: string;
  digg_count: number;
  is_author?: boolean;
  is_pinned?: boolean;
  author_reply?: string;
}

export interface DeconstructSegment {
  phase: string;
  start: string;
  end: string;
  summary: string;
  color: 'rose' | 'amber' | 'blue' | 'violet' | 'emerald' | 'cyan';
}

export interface DeconstructStoryboard {
  time: string;
  shot: string;
  visual: string;
  script: string;
  sfx: string;
}

export interface DeconstructData {
  hook_type: string;
  hook_line: string;
  hook_why: string;
  pacing_segments: DeconstructSegment[];
  viral_drivers: string[];
  comment_topics: string[];
  remix_skeleton: string;
  storyboard: DeconstructStoryboard[];
  deconstructed_at?: string;
}

export interface CompoundTask {
  id: number;
  target_type: 'creator' | 'video' | 'url';
  target_id: number;
  video_key: string;
  platform: string;
  title: string;
  url: string;
  author: string;
  mode: 'now' | 'next';
  status: 'pending' | 'running' | 'done' | 'failed';
  progress_text: string;
  result_summary: string;
  error_detail: string;
  created_at: string;
  updated_at: string;
}

export interface CreatorPersona {
  account_name: string;
  niche: string;
  audience: string;
  tone: string;
  signature_cta: string;
  custom_rules: string;
}

export interface CompoundStats {
  creators_count: number;
  videos_count: number;
  deconstructed_count: number;
  queued_now_count: number;
  queued_next_count: number;
  pending_tasks_count: number;
}

export interface DistilledNoteSourceVideo {
  video_id: number;
  video_key: string;
  title: string;
  author: string;
  platform: string;
  url: string;
  collected_at: string;
  released?: boolean;
  released_at?: string;
  media_released?: boolean;
  media_released_at?: string;
  video_deleted?: boolean;
  release_state?: 'cached' | 'card_only' | 'media_released' | 'video_deleted';
  still_exists?: boolean;
  has_local_video?: boolean;
}

export interface DistilledNoteFrame {
  id: string;
  src: string;
  abs_path?: string;
  timestamp: string;
  caption: string;
  video_key: string;
  video_title: string;
}

export interface DistilledNote {
  id: number;
  slug: string;
  title: string;
  summary: string;
  content_md: string;
  category: string;
  tags: string[];
  maturity: 'seed' | 'refining' | 'distilled';
  pinned: boolean;
  source_videos: DistilledNoteSourceVideo[];
  saved_frames: DistilledNoteFrame[];
  markdown_path: string;
  word_count: number;
  created_at: string;
  updated_at: string;
}

export interface DistilleryStats {
  total_notes: number;
  seed_count: number;
  refining_count: number;
  distilled_count: number;
  pinned_count: number;
  linked_videos_count: number;
  released_sources_count: number;
  distilled_video_keys: string[];
  distilled_video_ids?: number[];
  categories: Array<{ name: string; count: number }>;
  dir_path: string;
}

export interface AduDirectorEcosystem {
  name: string;
  author: string;
  repo_url: string;
  motion_skill_url: string;
  mep_url: string;
  motiongit_url: string;
  disclaimer: string;
  workflow_steps: string[];
}

export interface AiEditingToolLink {
  label: string;
  url: string;
}

export interface AiEditingToolMeta {
  id: 'doubao_codex' | 'adudir' | 'remotion_ffmpeg' | 'jianying_custom' | string;
  name: string;
  short: string;
  badge: string;
  tagline: string;
  best_for: string;
  links: AiEditingToolLink[];
  workflow_steps: string[];
  disclaimer: string;
}

export interface AiEditingEcosystem {
  version: string;
  default_tool_id: string;
  disclaimer: string;
  tools: AiEditingToolMeta[];
}

export interface AiEditingHandoff {
  ok: boolean;
  kind: 'setup' | 'compound' | 'distillery';
  tool: AiEditingToolMeta;
  ecosystem: AduDirectorEcosystem;
  catalog: AiEditingEcosystem;
  title: string;
  asset_paths: string[];
  setup_prompt_markdown: string;
  prompt_markdown: string;
}

export type AduDirectorHandoff = AiEditingHandoff;

export interface FollowedCreator {
  id: number;
  platform: string;
  sec_uid: string;
  nickname: string;
  avatar_url: string;
  profile_url: string;
  signature: string;
  follower_count: number;
  initial_top_n: number;
  history_days?: number;
  recent_hours: number;
  role?: 'follow' | 'benchmark';
  niche?: string;
  benchmark_schedule?: 'now' | 'next';
  benchmark_note?: string;
  initial_completed: boolean;
  last_sync_at: string;
  video_count: number;
  deconstructed_count?: number;
  queued_count?: number;
  latest_published_at: string;
  sample_cover: string;
}

export interface VideoItem {
  id: number;
  video_key: string;
  platform: string;
  title: string;
  url: string;
  author: string;
  author_sec_uid?: string;
  author_avatar?: string;
  published_at: string;
  collected_at: string;
  duration: string;
  cover_url: string;
  local_video_path?: string;
  media_released?: boolean;
  source_list: string;
  digg_count: number;
  comment_count: number;
  category: string;
  raw_category: string;
  content_type: string;
  tags: string[];
  rating: number;
  ad_flag: string;
  penetration_level: PenetrationLevel;
  penetration_note: string;
  value_score: number;
  keyframes: KeyframeItem[];
  contact_sheet_path: string;
  tldr: string;
  key_points: string[];
  steps: string[];
  resources: string[];
  pitfalls: string;
  plain_explainer: string;
  deep_insights?: DeepInsights;
  music_meta?: MusicMeta | null;
  comment_highlights?: string;
  comments?: CommentItem[];
  creator_zone?: boolean;
  workspace_scope?: 'vault' | 'benchmark';
  pro_linked?: boolean;
  pro_role?: '' | 'benchmark' | 'material' | 'inspiration' | string;
  deconstruct_status?: 'none' | 'queued_next' | 'queued_now' | 'running' | 'done';
  deconstruct?: DeconstructData | null;
  benchmark_note?: string;
  benchmark_niche?: string;
  extra_notes: string;
  has_transcript?: boolean;
  transcript_length?: number;
  transcript: string;
  raw_text: string;
  user_edited?: boolean;
  is_demo: boolean;
  _style_learned?: number;
  source: string;
  created_at: string;
  updated_at: string;
  status: 'inbox' | 'todo' | 'done' | 'trash';
  starred: boolean;
  checklist_done: number[];
  user_notes: string;
  related?: RelatedItem[];
  search_score?: number;
  match_reason?: string;
  match_snippet?: string;
  match_timestamp?: string;
  match_seconds?: number | null;
}

export interface AppConfig {
  platforms: string[];
  scopes: Array<'favorite' | 'like'>;
  platform_scopes?: Record<string, Array<'favorite' | 'like'>>;
  scope_confirmed?: boolean;
  initial_top_n: number;
  incremental_only_after_init: boolean;
  initial_completed: boolean;
  initialized_scopes?: string[];
  schedule: {
    enabled: boolean;
    frequency?: 'daily' | 'every_3_days' | 'weekly' | 'manual';
    time: string;
    catch_up_on_boot: boolean;
    inbox_backlog_ask_threshold?: number;
    large_batch_ask_threshold?: number;
  };
  penetration: {
    max_keyframes: number;
    contact_sheet: boolean;
    keep_raw_video: boolean;
    prefer_keyframe_cover?: boolean;
    whisper_model: 'tiny' | 'base' | 'small' | 'medium' | 'large-v3-turbo';
    extract_music?: boolean;
  };
  storage?: {
    video_cache_enabled: boolean;
    video_codec_preset: 'h264_balanced' | 'hevc_compact' | 'off';
    max_limit_gb: number;
    warn_thresholds_gb: number[];
    auto_prune: boolean;
  };
}

export interface StorageStatus {
  app_dir: string;
  app_bytes: number;
  video_bytes: number;
  cached_video_count: number;
  data_other_bytes: number;
  total_bytes: number;
  total_gb: number;
  total_label: string;
  app_label: string;
  video_label: string;
  data_other_label: string;
  max_limit_gb: number;
  warn_thresholds_gb: number[];
  usage_pct: number;
  crossed_threshold_gb: number;
  next_threshold_gb: number;
  over_limit: boolean;
  should_alert: boolean;
  last_notified_gb: number;
  auto_prune: boolean;
  video_cache_enabled: boolean;
  video_codec_preset: 'h264_balanced' | 'hevc_compact' | 'off';
}

export interface CacheVideoResult {
  ok: boolean;
  already_cached?: boolean;
  item: VideoItem;
  compression?: {
    codec_used: string;
    original_bytes: number;
    compressed_bytes: number;
    original_label: string;
    compressed_label: string;
    saved_pct: number;
    elapsed_sec: number;
  };
  pruned_count?: number;
  storage?: StorageStatus;
}

export interface PenetrationRun {
  id: number;
  mode: string;
  platforms: string[];
  scopes: string[];
  status: 'running' | 'success' | 'partial' | 'auth_expired' | 'failed';
  scanned_count: number;
  target_count: number;
  success_count: number;
  failed_count: number;
  skipped_count: number;
  l4_count: number;
  l3_count: number;
  l2_count: number;
  l1_count: number;
  duration_sec: number;
  summary: string;
  error_detail: string;
  is_demo: boolean;
  started_at: string;
  finished_at: string;
}

export interface PlatformAccount {
  platform: string;
  display_name: string;
  connected: boolean;
  account_label: string;
  schedule_cron: string;
  schedule_enabled: boolean;
  last_sync_at: string;
  last_sync_status: string;
  last_sync_message: string;
}

export interface ImportLog {
  id: number;
  source: string;
  platform: string;
  total_parsed: number;
  inserted_count: number;
  updated_count: number;
  skipped_count: number;
  summary: string;
  created_at: string;
}

export interface VaultStats {
  today: string;
  counts: {
    all: number;
    inbox: number;
    todo: number;
    done: number;
    trash: number;
    starred: number;
    high_rating: number;
    demo: number;
  };
  levels: Record<PenetrationLevel, number>;
  platforms: Record<string, number>;
  platform_accounts: PlatformAccount[];
  categories: Array<{ name: string; count: number }>;
  authors: Array<{ name: string; platform: string; count: number; avg_rating: number }>;
  tags: Array<{ name: string; count: number }>;
  heatmap: Array<{ date: string; count: number }>;
  followed_creators?: FollowedCreator[];
  creator_zone_count?: number;
  compound_stats?: CompoundStats;
  distillery_stats?: DistilleryStats;
  clippro_assets_stats?: {
    templates_count: number;
    ppt_templates_count?: number;
    formats_count: number;
    music_assets_count: number;
    projects_count: number;
    ideas_count?: number;
  };
  recent_logs: ImportLog[];
  recent_runs: PenetrationRun[];
}

export interface AdapterInfo {
  id: string;
  name: string;
  short: string;
  description: string;
  specialty_tags?: string[];
  auth_mode?: string;
  capabilities?: Record<string, boolean>;
  channels_inbox_dir?: string;
  channels_inbox_count?: number;
  scopes: string[];
  login_url: string;
  auth_file_exists: boolean;
  connected: boolean;
  account_label: string;
  last_sync_at: string;
  last_sync_status: string;
  last_sync_message: string;
}

export interface CompoundStudioOverview {
  creators: FollowedCreator[];
  items: VideoItem[];
  tasks: CompoundTask[];
  hooks_library: Array<{
    video_id: number;
    title: string;
    author: string;
    platform: string;
    hook_type: string;
    hook_line: string;
    hook_why: string;
    digg_count: number;
    cover_url: string;
  }>;
  hook_type_counts: Record<string, number>;
  comment_topics_pool: Array<{
    video_id: number;
    video_title: string;
    author: string;
    platform: string;
    topic: string;
  }>;
  persona: CreatorPersona;
  stats: CompoundStats;
}

export interface CompoundCandidates {
  vault_creators: FollowedCreator[];
  vault_authors: Array<{ platform: string; nickname: string; video_count: number; sample_cover: string }>;
  vault_videos: Array<{
    id: number;
    video_key: string;
    platform: string;
    title: string;
    author: string;
    cover_url: string;
    duration: string;
    digg_count: number;
    penetration_level: PenetrationLevel;
    collected_at: string;
    local_video_path?: string;
  }>;
}

export interface RemixAssetPack {
  ok: boolean;
  local_video_abs: string;
  keyframe_dir_abs: string;
  cover_abs: string;
  deconstruct: DeconstructData;
  markdown: string;
}

export interface PenetrationProgress {
  active: boolean;
  current: number;
  total: number;
  stage: string;
  current_title: string;
  updated_at?: string;
}

export interface StyleMemoryExample {
  field: string;
  before: string;
  after: string;
  video_title?: string;
  date?: string;
}

export interface StyleMemory {
  rules: string[];
  examples: StyleMemoryExample[];
  reader_profile?: ReaderProfile;
  path?: string;
}

export interface IntegrationInfo {
  config_path: string;
  inbox_dir: string;
  media_dir: string;
  distillery_dir?: string;
  catalog_index_path?: string;
  style_memory_path?: string;
  pipeline_cli?: string;
  search_cli?: string;
  mcp_server?: string;
  agent_bootstrap_path?: string;
  agent_operations_path?: string;
  editorial_spec_path?: string;
  adapter_spec_path?: string;
  cli_command: string;
  api_endpoint: string;
  agent_prompt: string;
}

export interface HealthInfo {
  ok: boolean;
  service: string;
  version: string;
  port: number;
  data_dir: string;
  fts_enabled?: boolean;
}

export interface BackupEntry {
  filename: string;
  path: string;
  size_bytes: number;
  size_mb: number;
  created_at: string;
  is_pre_restore?: boolean;
}

export interface RepairSummary {
  ok: boolean;
  counts: {
    l1_degraded: number;
    duration_mismatch: number;
    missing_video: number;
    weak_keyframes: number;
    missing_comments: number;
    checked_empty_skipped?: number;
    released_media_skipped?: number;
  };
  missing_comments_sample?: Array<{ id: number; platform: string; title: string; author: string }>;
  missing_video_sample?: Array<{ id: number; platform: string; title: string; duration: string }>;
  l1_degraded_sample?: Array<{ id: number; platform: string; title: string; reason: string }>;
}

export interface DoctorReport {
  ok: boolean;
  youtube_ready: boolean;
  winget_available?: boolean;
  whisper_models?: { cached: boolean; models: string[]; cache_dir: string };
  ffmpeg: { ok: boolean; path: string; version: string };
  ffprobe: { ok: boolean; path: string; version: string };
  yt_dlp: { ok: boolean; via: string; bin: string; version: string };
  python: {
    ok: boolean;
    bin: string;
    version: string;
    modules: Record<string, boolean>;
    cuda: boolean;
    playwright_chromium: boolean;
  };
  browser: { ok: boolean; via: string };
  missing_pip_packages: string[];
  suggested_fix: string;
}

export type EnvInstallAction = 'pip_deps' | 'whisper_model' | 'playwright_browser' | 'ffmpeg_winget';

export interface EnvInstallStatus {
  running: boolean;
  action: string;
  label: string;
  use_mirror: boolean;
  whisper_model?: string;
  job_ok: boolean | null;
  exit_code: number | null;
  progress_pct: number | null;
  started_at: string;
  finished_at: string;
  summary: string;
  logs: string[];
  error?: string;
}

export interface AdapterProbeCheck {
  name: string;
  ok: boolean;
  detail: string;
}

export interface AdapterProbePreview {
  video_id: string;
  title: string;
  author: string;
  duration_sec: number;
  media_kind: string;
  has_stream: boolean;
  has_official_subtitle: boolean;
  comments_available: boolean;
  slide_count: number;
  chapter_count: number;
  cover_url: string;
}

export interface AdapterProbeResult {
  ok: boolean;
  platform: string;
  platform_name: string;
  status: string;
  clean_url: string;
  elapsed_ms: number;
  auth_file_exists: boolean;
  checks: AdapterProbeCheck[];
  preview: AdapterProbePreview | null;
  reason: string;
  suggestion: string;
  agent_prompt: string;
}

export interface SyncLiveStatus {
  ok: boolean;
  progress: PenetrationProgress;
  batch_progress: {
    created_at: string;
    mode: string;
    total_items: number;
    total_batches: number;
    completed_batches: number;
    pending_batches: number;
    finalized: boolean;
  } | null;
  latest_run: PenetrationRun | null;
  has_active_work: boolean;
}

export interface UpdateCheckResult {
  ok: boolean;
  auto_push_enabled?: boolean;
  current_version: string;
  latest_version: string;
  has_update: boolean;
  should_prompt: boolean;
  dismissed_version: string;
  release_name: string;
  release_notes: string;
  release_url: string;
  repo_url: string;
  published_at: string;
  assets: Array<{ name: string; size: number; url: string; sha256?: string; mirror_url?: string }>;
  checked_at: string;
  error?: string;
}

export interface FeedbackStatus {
  state: 'pending' | 'snoozed' | 'starred';
  never_prompt_again: boolean;
  rating: number;
  real_item_count: number;
  opened_videos: number;
  days_used: number;
  milestone_reached: boolean;
  should_prompt: boolean;
  repo_url: string;
  issues_new_url: string;
  version: string;
}

export interface FilterState {
  status: string;
  platform: string;
  source_list: string;
  penetration_level: string;
  category: string;
  content_type: string;
  author: string;
  tag: string;
  date_range: string;
  date_field: 'collected_at' | 'published_at';
  day: string;
  min_rating: string;
  hide_ads: boolean;
  sort: string;
  q: string;
}

async function reqJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as { error?: string }).error || `请求失败 (${res.status})`);
  return data as T;
}

export function buildQuery(f: FilterState): string {
  const p = new URLSearchParams();
  if (f.status && f.status !== 'all') p.set('status', f.status);
  if (f.platform && f.platform !== 'all') p.set('platform', f.platform);
  if (f.source_list && f.source_list !== 'all') p.set('source_list', f.source_list);
  if (f.penetration_level && f.penetration_level !== 'all') p.set('penetration_level', f.penetration_level);
  if (f.category && f.category !== 'all') p.set('category', f.category);
  if (f.content_type && f.content_type !== 'all') p.set('content_type', f.content_type);
  if (f.author && f.author !== 'all') p.set('author', f.author);
  if (f.tag && f.tag !== 'all') p.set('tag', f.tag);
  if (f.day) p.set('day', f.day);
  else if (f.date_range && f.date_range !== 'all') p.set('date_range', f.date_range);
  if (f.date_field) p.set('date_field', f.date_field);
  if (f.min_rating && f.min_rating !== '0') p.set('min_rating', f.min_rating);
  if (f.hide_ads) p.set('hide_ads', '1');
  if (f.sort) p.set('sort', f.sort);
  if (f.q.trim()) p.set('q', f.q.trim());
  return p.toString();
}

export const api = {
  listItems: (f: FilterState, opts?: { compact?: boolean; signal?: AbortSignal }) => {
    const qs = buildQuery(f);
    const params = new URLSearchParams(qs);
    if (opts?.compact) params.set('compact', '1');
    const qStr = params.toString();
    return reqJson<{ items: VideoItem[]; total: number; global_match_count?: number }>(
      `/api/items${qStr ? `?${qStr}` : ''}`,
      opts?.signal ? { signal: opts.signal } : undefined
    );
  },
  getItem: (id: number, signal?: AbortSignal) =>
    reqJson<VideoItem>(`/api/items/${id}`, signal ? { signal } : undefined),
  patchItem: (id: number, patch: Partial<VideoItem> & { record_style_learning?: boolean }) =>
    reqJson<VideoItem>(`/api/items/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),
  deleteItem: (id: number) =>
    reqJson<{ ok: boolean; freed_bytes?: number; preserved_notes_count?: number }>(`/api/items/${id}`, {
      method: 'DELETE',
    }),
  releaseItemMedia: (id: number) =>
    reqJson<{ ok: boolean; freed_bytes: number; item: VideoItem; storage?: StorageStatus }>(
      `/api/items/${id}/release-media`,
      { method: 'POST' }
    ),
  getStats: () => reqJson<VaultStats>('/api/stats'),
  getConfig: () => reqJson<AppConfig>('/api/config'),
  saveConfig: (cfg: Partial<AppConfig>) =>
    reqJson<AppConfig>('/api/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cfg),
    }),
  getIntegration: () => reqJson<IntegrationInfo>('/api/integration'),
  getAdapters: () =>
    reqJson<{ adapters: AdapterInfo[]; adapter_spec_path: string; channels_inbox_dir?: string }>('/api/adapters'),
  checkAdapterAuth: (id: string) =>
    reqJson<{ ok: boolean; connected: boolean; status?: string; reason?: string; account_label?: string }>(
      `/api/adapters/${encodeURIComponent(id)}/check-auth`,
      { method: 'POST' }
    ),
  loginAdapter: (id: string) =>
    reqJson<{ ok: boolean; connected: boolean; status?: string; reason?: string; account_label?: string }>(
      `/api/adapters/${encodeURIComponent(id)}/login`,
      { method: 'POST' }
    ),
  previewImport: (text: string) =>
    reqJson<{
      total: number;
      will_insert: number;
      will_update: number;
      will_skip: number;
      items: Array<VideoItem & { action: string }>;
    }>('/api/import/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    }),
  commitImport: (text: string, source = 'manual', summary = '手动补录') =>
    reqJson<{ ok: boolean; inserted: number; updated: number; skipped: number }>('/api/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, source, summary }),
    }),
  getProgress: () => reqJson<PenetrationProgress>('/api/progress'),
  getStorage: () => reqJson<StorageStatus>('/api/storage'),
  ackStorageAlert: (thresholdGb: number) =>
    reqJson<StorageStatus>('/api/storage/ack-alert', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ threshold_gb: thresholdGb }),
    }),
  pruneStorage: (clearAllVideos = false) =>
    reqJson<{ ok: boolean; pruned_count: number; freed_bytes: number; freed_label: string; storage: StorageStatus }>(
      '/api/storage/prune',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clear_all_videos: clearAllVideos }),
      }
    ),
  cacheItemVideo: (id: number) =>
    reqJson<CacheVideoResult>(`/api/items/${id}/cache-video`, { method: 'POST' }),
  getStyleMemory: () => reqJson<StyleMemory>('/api/style-memory'),
  listCreators: () => reqJson<{ creators: FollowedCreator[] }>('/api/creators'),
  addCreator: (payload: {
    platform?: string;
    nickname?: string;
    sec_uid?: string;
    avatar_url?: string;
    profile_url?: string;
    resolve?: boolean;
    initial_top_n?: number;
    history_days?: number;
    recent_hours?: number;
  }) =>
    reqJson<{ ok: boolean; creator: FollowedCreator }>('/api/creators', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  removeCreator: (id: number) =>
    reqJson<{ ok: boolean }>(`/api/creators/${id}`, { method: 'DELETE' }),
  getCreatorZone: (creatorId?: number, opts?: { compact?: boolean; signal?: AbortSignal }) => {
    const params = new URLSearchParams();
    if (creatorId) params.set('creator_id', String(creatorId));
    if (opts?.compact) params.set('compact', '1');
    const qs = params.toString();
    return reqJson<{ creators: FollowedCreator[]; items: VideoItem[]; total: number }>(
      `/api/creator-zone${qs ? `?${qs}` : ''}`,
      opts?.signal ? { signal: opts.signal } : undefined
    );
  },
  addStyleRule: (rule: string) =>
    reqJson<StyleMemory>('/api/style-memory/rules', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rule }),
    }),
  deleteStyleRule: (idx: number) =>
    reqJson<StyleMemory>(`/api/style-memory/rules/${idx}`, { method: 'DELETE' }),
  deleteStyleExample: (idx: number) =>
    reqJson<StyleMemory>(`/api/style-memory/examples/${idx}`, { method: 'DELETE' }),
  clearStyleMemory: () =>
    reqJson<StyleMemory>('/api/style-memory/clear', { method: 'POST' }),
  saveReaderProfile: (profile: Partial<ReaderProfile>) =>
    reqJson<StyleMemory>(
      '/api/style-memory/profile',
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(profile),
      }
    ),
  captureKeyframe: (id: number, payload: { timestamp_sec: number; caption?: string }) =>
    reqJson<{ ok: boolean; item: VideoItem; keyframe?: KeyframeItem; keyframes?: KeyframeItem[] }>(
      `/api/items/${id}/keyframes/capture`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    ),
  reextractKeyframes: (id: number, payload?: { max_keyframes?: number }) =>
    reqJson<{ ok: boolean; item: VideoItem; keyframes?: KeyframeItem[]; count?: number }>(
      `/api/items/${id}/keyframes/reextract`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload || {}),
      }
    ),
  removeKeyframe: (id: number, payload: { src?: string; timestamp?: string }) =>
    reqJson<{ ok: boolean; item: VideoItem; keyframes?: KeyframeItem[] }>(
      `/api/items/${id}/keyframes/remove`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    ),
  getHealth: () => reqJson<HealthInfo>('/api/health'),
  checkUpdate: (force = false) =>
    reqJson<UpdateCheckResult>(`/api/update-check${force ? '?force=1' : ''}`),
  dismissUpdate: (version: string) =>
    reqJson<{ ok: boolean; dismissed_version: string }>('/api/update-check/dismiss', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version }),
    }),
  setUpdateAutoPush: (auto_push: boolean, clear_dismissed = false) =>
    reqJson<{ ok: boolean; auto_push_enabled: boolean }>('/api/update-check/preference', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ auto_push, clear_dismissed }),
    }),
  getFeedbackStatus: () => reqJson<FeedbackStatus>('/api/feedback/status'),
  submitFeedbackAction: (payload: {
    action: 'opened_video' | 'already_starred' | 'star_clicked' | 'snooze' | 'complain';
    rating?: number;
    note?: string;
    tags?: string[];
    days?: number;
  }) =>
    reqJson<FeedbackStatus>('/api/feedback/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  loadDemo: () =>
    reqJson<{ ok: boolean; inserted: number; demo_item_id?: number | null; demo_item?: VideoItem | null }>(
      '/api/demo/load',
      { method: 'POST' }
    ),
  clearDemo: () => reqJson<{ ok: boolean; deleted: number }>('/api/demo/clear', { method: 'POST' }),

  // v3.0 Compound Video Studio (复利视频工作站 · 严格域隔离)
  getCompoundOverview: (filters?: Record<string, string>) => {
    const p = new URLSearchParams();
    if (filters) {
      for (const [k, v] of Object.entries(filters)) {
        if (v && v !== 'all') p.set(k, v);
      }
    }
    const qs = p.toString();
    return reqJson<CompoundStudioOverview>(`/api/compound/overview${qs ? `?${qs}` : ''}`);
  },
  getCompoundCandidates: () => reqJson<CompoundCandidates>('/api/compound/candidates'),
  addBenchmarkCreator: (payload: {
    platform?: string;
    nickname?: string;
    profile_url?: string;
    sec_uid?: string;
    niche?: string;
    benchmark_schedule?: 'now' | 'next';
    benchmark_note?: string;
    migrate_existing_videos?: boolean;
  }) =>
    reqJson<{ ok: boolean; creator: FollowedCreator; task: CompoundTask }>('/api/compound/creators', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  removeBenchmarkCreator: (id: number, restoreVideos = false) =>
    reqJson<{ ok: boolean }>(`/api/compound/creators/${id}${restoreVideos ? '?restore=1' : ''}`, {
      method: 'DELETE',
    }),
  moveVideosWorkspace: (payload: {
    ids: number[];
    scope: 'benchmark' | 'vault';
    mode?: 'now' | 'next';
    benchmark_niche?: string;
    benchmark_note?: string;
    force_requeue?: boolean;
  }) =>
    reqJson<{ ok: boolean; scope: string; mode: string; moved_count: number; items: VideoItem[]; tasks: CompoundTask[] }>(
      '/api/compound/videos/move',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    ),
  addBenchmarkUrl: (payload: {
    url: string;
    platform?: string;
    title?: string;
    author?: string;
    mode?: 'now' | 'next';
    benchmark_niche?: string;
    benchmark_note?: string;
  }) =>
    reqJson<{ ok: boolean; item: VideoItem; task: CompoundTask }>('/api/compound/videos/add-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  deconstructVideo: (
    id: number,
    payload: {
      mode?: 'now' | 'next';
      deconstruct?: DeconstructData;
      benchmark_niche?: string;
      benchmark_note?: string;
    }
  ) =>
    reqJson<{ ok: boolean; mode?: string; instant?: boolean; item: VideoItem; task?: CompoundTask }>(
      `/api/compound/videos/${id}/deconstruct`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    ),
  getRemixPack: (id: number) => reqJson<RemixAssetPack>(`/api/compound/videos/${id}/remix-pack`),
  getAiEditingSetup: (toolId = 'doubao_codex') =>
    reqJson<AiEditingHandoff>(`/api/ecosystem/ai-editing?tool=${encodeURIComponent(toolId)}`),
  getCompoundEditingHandoff: (id: number, toolId = 'doubao_codex') =>
    reqJson<AiEditingHandoff>(`/api/compound/videos/${id}/editing-handoff?tool=${encodeURIComponent(toolId)}`),
  getCompoundAduHandoff: (id: number) => reqJson<AduDirectorHandoff>(`/api/compound/videos/${id}/adudir-handoff`),
  getAduEcosystem: () => reqJson<{ ok: boolean; ecosystem: AduDirectorEcosystem; ai_editing?: AiEditingEcosystem }>('/api/ecosystem/adudir'),

  // Personal Knowledge Distillery (永久独立个人沉淀池)
  listDistilledNotes: (filters?: {
    q?: string;
    category?: string;
    maturity?: string;
    video_id?: number;
    video_key?: string;
    pinned_only?: boolean;
  }) => {
    const p = new URLSearchParams();
    if (filters?.q?.trim()) p.set('q', filters.q.trim());
    if (filters?.category && filters.category !== 'all') p.set('category', filters.category);
    if (filters?.maturity && filters.maturity !== 'all') p.set('maturity', filters.maturity);
    if (filters?.video_id) p.set('video_id', String(filters.video_id));
    if (filters?.video_key) p.set('video_key', filters.video_key);
    if (filters?.pinned_only) p.set('pinned_only', '1');
    const qs = p.toString();
    return reqJson<{ ok: boolean; notes: DistilledNote[]; total: number; stats: DistilleryStats }>(
      `/api/distillery/notes${qs ? `?${qs}` : ''}`
    );
  },
  getDistilledNote: (id: number) => reqJson<{ ok: boolean; note: DistilledNote }>(`/api/distillery/notes/${id}`),
  createDistilledNote: (payload: {
    title: string;
    summary?: string;
    content_md: string;
    category?: string;
    tags?: string[];
    maturity?: 'seed' | 'refining' | 'distilled';
    pinned?: boolean;
    source_videos?: DistilledNoteSourceVideo[];
    source_video?: DistilledNoteSourceVideo;
    saved_frames?: DistilledNoteFrame[];
  }) =>
    reqJson<{ ok: boolean; note: DistilledNote; stats: DistilleryStats }>('/api/distillery/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  updateDistilledNote: (
    id: number,
    patch: Partial<{
      title: string;
      summary: string;
      content_md: string;
      append_md: string;
      category: string;
      tags: string[];
      maturity: 'seed' | 'refining' | 'distilled';
      pinned: boolean;
      source_videos: DistilledNoteSourceVideo[];
      add_source_video: DistilledNoteSourceVideo;
      saved_frames: DistilledNoteFrame[];
      add_saved_frame: DistilledNoteFrame;
    }>
  ) =>
    reqJson<{ ok: boolean; note: DistilledNote; stats: DistilleryStats }>(`/api/distillery/notes/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),
  deleteDistilledNote: (id: number) =>
    reqJson<{ ok: boolean; stats: DistilleryStats }>(`/api/distillery/notes/${id}`, { method: 'DELETE' }),
  copyFrameToDistillery: (payload: {
    src: string;
    timestamp?: string;
    caption?: string;
    video_key?: string;
    video_title?: string;
  }) =>
    reqJson<{ ok: boolean; frame: DistilledNoteFrame }>('/api/distillery/copy-frame', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  getDistilledNoteEditingHandoff: (id: number, toolId = 'doubao_codex') =>
    reqJson<AiEditingHandoff>(`/api/distillery/notes/${id}/editing-handoff?tool=${encodeURIComponent(toolId)}`),
  getDistilledNoteAduHandoff: (id: number) =>
    reqJson<AduDirectorHandoff>(`/api/distillery/notes/${id}/adudir-handoff`),
  getCreatorPersona: () => reqJson<CreatorPersona>('/api/compound/persona'),
  saveCreatorPersona: (persona: CreatorPersona) =>
    reqJson<{ ok: boolean; persona: CreatorPersona }>('/api/compound/persona', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(persona),
    }),
  deleteCompoundTask: (id: number) =>
    reqJson<{ ok: boolean }>(`/api/compound/tasks/${id}`, { method: 'DELETE' }),
  uploadChannelsVideo: async (
    file: File,
    meta: {
      title?: string;
      author?: string;
      platform?: string;
      workspace_scope?: 'vault' | 'benchmark';
      mode?: 'now' | 'next';
      niche?: string;
    }
  ) => {
    const p = new URLSearchParams();
    p.set('filename', file.name || 'video.mp4');
    if (meta.title) p.set('title', meta.title);
    if (meta.author) p.set('author', meta.author);
    p.set('platform', meta.platform || 'channels');
    p.set('workspace_scope', meta.workspace_scope || 'benchmark');
    p.set('mode', meta.mode || 'now');
    if (meta.niche) p.set('niche', meta.niche);
    return reqJson<{ ok: boolean; item: VideoItem; task?: CompoundTask | null }>(`/api/channels/upload?${p.toString()}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: file,
    });
  },
  uploadChannelsInboxVideo: async (
    file: File,
    meta?: { title?: string; author?: string }
  ) =>
    reqJson<{
      ok: boolean;
      filename: string;
      path: string;
      size_bytes: number;
      size_mb: number;
      inbox_dir: string;
      inbox_count: number;
    }>('/api/channels/inbox-upload', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'X-File-Name': encodeURIComponent(file.name || 'channels_video.mp4'),
        'X-Video-Title': encodeURIComponent(meta?.title || ''),
        'X-Video-Author': encodeURIComponent(meta?.author || ''),
      },
      body: file,
    }),
  batchUpdateVideos: (payload: {
    ids: number[];
    action: 'status' | 'category' | 'release_media' | 'to_benchmark' | 'delete';
    status?: string;
    category?: string;
  }) =>
    reqJson<{ ok: boolean; action: string; affected: number; freed_bytes: number; ids: number[]; storage?: StorageStatus }>(
      '/api/videos/batch',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    ),
  getItemMusicDownloadUrl: (id: number) => `/api/items/${id}/music/download`,
  extractItemMusic: (id: number) =>
    reqJson<{ ok: boolean; item: VideoItem; music_meta: MusicMeta; elapsed_sec: number }>(`/api/items/${id}/music/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }),
  releaseItemMusic: (id: number) =>
    reqJson<{ ok: boolean; freed_bytes: number; item: VideoItem; music_meta: MusicMeta | null }>(`/api/items/${id}/music/release`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }),
  getSyncLiveStatus: () => reqJson<SyncLiveStatus>('/api/sync/live-status'),
  getDoctorReport: (refresh = false) =>
    reqJson<{ ok: boolean; report: DoctorReport }>(`/api/doctor${refresh ? '?refresh=1' : ''}`),
  getEnvInstallStatus: () => reqJson<{ ok: boolean } & EnvInstallStatus>('/api/doctor/install-status'),
  startEnvInstall: (payload: { action: EnvInstallAction; use_mirror?: boolean; whisper_model?: string }) =>
    reqJson<{ ok: boolean } & EnvInstallStatus>('/api/doctor/install', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  cancelEnvInstall: () =>
    reqJson<{ ok: boolean; cancelled?: boolean } & EnvInstallStatus>('/api/doctor/install-cancel', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    }),
  probeAdapterUrl: (payload: { url: string; platform?: string }) =>
    reqJson<AdapterProbeResult>('/api/adapters/probe-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  getRepairSummary: (probe = false) => reqJson<RepairSummary>(`/api/repair/summary${probe ? '?probe=1' : ''}`),
  backfillComments: (payload?: { ids?: number[]; platform?: string; limit?: number }) =>
    reqJson<{
      ok: boolean;
      attempted: number;
      updated: number;
      empty: number;
      failed: number;
      remaining_missing: number;
      results: Array<{ id: number; title: string; ok: boolean; comments_added?: number; reason?: string; note?: string }>;
    }>('/api/repair/comments', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    }),
  listVaultBackups: () => reqJson<{ ok: boolean; backup_dir: string; backups: BackupEntry[] }>('/api/backup/list'),
  exportVaultBackup: (includeMedia = false) =>
    reqJson<{
      ok: boolean;
      filename: string;
      path: string;
      size_bytes: number;
      size_mb: number;
      file_count: number;
      download_url: string;
      backups: BackupEntry[];
    }>('/api/backup/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ include_media: includeMedia }),
    }),
  restoreVaultBackup: async (opts: { filename?: string; file?: File }) => {
    if (opts.file) {
      return reqJson<{ ok: boolean; restored_from: string; entries: number; backups: BackupEntry[] }>('/api/backup/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/zip' },
        body: opts.file,
      });
    }
    return reqJson<{ ok: boolean; restored_from: string; entries: number; backups: BackupEntry[] }>('/api/backup/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ filename: opts.filename || '' }),
    });
  },
  getClipProOverview: () =>
    reqJson<{
      ok: boolean;
      clippro_dir: string;
      stats: {
        templates_count: number;
        ppt_templates_count: number;
        formats_count: number;
        music_assets_count: number;
        projects_count: number;
        ideas_count: number;
      };
      ideas: ClipProIdea[];
      templates: ClipProTemplate[];
      formats: ClipProFormat[];
      music_assets: ClipProMusicAsset[];
      projects: ClipProProject[];
      prefs?: ClipProPrefs;
    }>('/api/clippro/overview'),
  getClipProPrefs: () => reqJson<{ ok: boolean; prefs: ClipProPrefs }>('/api/clippro/prefs'),
  unpackClipProFragment: (payload: {
    video_id: number;
    start_sec: number;
    end_sec: number;
    title?: string;
    role_tag?: string;
  }) =>
    reqJson<{ ok: boolean; fragment?: { id: number; code: string; duration_sec: number; title: string; clip_mp4_path: string; pack_md_path: string } }>('/api/clippro/fragments/unpack', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  autoUnpackClipProFragments: (payload: { video_id: number; max_fragments?: number }) =>
    reqJson<{ ok: boolean; count: number; elapsed_sec?: number; fragments?: Array<{ id: number; code: string; title: string }> }>('/api/clippro/fragments/auto-unpack', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  saveClipProPrefs: (patch: Partial<ClipProPrefs>) =>
    reqJson<{ ok: boolean; prefs: ClipProPrefs }>('/api/clippro/prefs', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),
  ingestVideoToPro: (payload: {
    video_id: number;
    role?: 'benchmark' | 'material' | 'inspiration';
    hide_from_vault?: boolean;
    restore_to_vault?: boolean;
    note?: string;
    idea_title?: string;
    timestamp_sec?: number;
    include_music?: boolean;
    deconstruct_mode?: 'now' | 'next' | 'none';
  }) =>
    reqJson<{
      ok: boolean;
      video: VideoItem;
      role: string;
      hide_from_vault: boolean;
      music_asset: ClipProMusicAsset | null;
      idea: ClipProIdea | null;
      task: CompoundTask | null;
    }>('/api/clippro/ingest-video', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  createClipProIdea: (payload: Partial<ClipProIdea>) =>
    reqJson<{ ok: boolean; idea: ClipProIdea }>('/api/clippro/ideas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),
  updateClipProIdea: (id: number, patch: Partial<ClipProIdea>) =>
    reqJson<{ ok: boolean; idea: ClipProIdea }>(`/api/clippro/ideas/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),
  deleteClipProIdea: (id: number) =>
    reqJson<{ ok: boolean; deleted: boolean }>(`/api/clippro/ideas/${id}`, { method: 'DELETE' }),
  promoteVideoToClipPro: (
    videoId: number,
    opts?: { include_music?: boolean; include_format?: boolean; include_template?: boolean; create_project?: boolean }
  ) =>
    reqJson<{ ok: boolean; promoted: Record<string, unknown> }>(`/api/clippro/promote-video/${videoId}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(opts || {}),
    }),
};

export interface ClipProIdea {
  id: number;
  slug: string;
  title: string;
  content: string;
  kind: 'idea' | 'script' | 'hook' | 'ppt_outline' | 'brief';
  status: 'inbox' | 'planned' | 'in_progress' | 'done';
  priority: 'normal' | 'high';
  tags: string[];
  linked_video_ids: number[];
  linked_note_ids: number[];
  linked_template_id: number;
  reference_urls: string[];
  pinned: boolean;
  created_at: string;
  updated_at: string;
}

export interface ClipProTemplate {
  id: number;
  slug: string;
  name: string;
  asset_type: 'video_template' | 'ppt_template' | 'popost_template' | 'motion_template' | string;
  source_plugin: string;
  aspect_ratio: string;
  duration_sec: number;
  preview_image_path: string;
  preview_images: string[];
  tags: string[];
  notes: string;
  starred: boolean;
  updated_at: string;
}

export interface ClipProFormat {
  id: number;
  name: string;
  aspect_ratio: string;
  fps: number;
  resolution: string;
  hook_type: string;
  pacing_bpm: number;
  notes: string;
  updated_at: string;
}

export interface ClipProMusicAsset {
  id: number;
  title: string;
  author: string;
  platform: string;
  audio_path: string;
  instrumental_path?: string;
  vocals_path?: string;
  duration_sec: number;
  bpm: number;
  beat_confidence: number;
  highlight_beats_sec: number[];
  updated_at: string;
}

export interface ClipProProject {
  id: number;
  name: string;
  project_kind?: string;
  target_editor?: string;
  project_dir: string;
  draft_path?: string;
  status: string;
  revision: number;
  notes: string;
  updated_at: string;
}

export interface ClipProPrefs {
  workspace_mode: 'knowledge' | 'work';
  hide_from_vault_on_benchmark: boolean;
  auto_promote_music: boolean;
  default_pro_tab: 'benchmark' | 'ppt' | 'motion' | 'music' | 'templates' | 'studio';
  left_sidebar_collapsed: boolean;
  right_drawer_open: boolean;
  effect_autoplay_mode: 'hover' | 'click' | 'always';
  compact_card_density: 'comfortable' | 'compact';
  preferred_agent: 'codex' | 'doubao' | 'workbuddy' | 'claude' | 'custom';
  pinned_nav_ids: string[];
  pinned_motion_ids: string[];
  pinned_popost_ids: string[];
}

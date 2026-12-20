import type { PenetrationLevel } from './utils';

export interface KeyframeItem {
  timestamp: string;
  src: string;
  caption?: string;
}

export interface RelatedItem {
  id: number;
  title: string;
  author: string;
  platform: string;
  rating: number;
  score: number;
}

export interface CommentItem {
  user: string;
  text: string;
  digg_count: number;
  is_author?: boolean;
  is_pinned?: boolean;
  author_reply?: string;
}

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
  initial_completed: boolean;
  last_sync_at: string;
  video_count: number;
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
  comment_highlights?: string;
  comments?: CommentItem[];
  creator_zone?: boolean;
  extra_notes: string;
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
}

export interface AppConfig {
  platforms: string[];
  scopes: Array<'favorite' | 'like'>;
  scope_confirmed?: boolean;
  initial_top_n: number;
  incremental_only_after_init: boolean;
  initial_completed: boolean;
  schedule: {
    enabled: boolean;
    time: string;
    catch_up_on_boot: boolean;
  };
  penetration: {
    max_keyframes: number;
    contact_sheet: boolean;
    keep_raw_video: boolean;
    prefer_keyframe_cover?: boolean;
    whisper_model: 'tiny' | 'base' | 'small' | 'medium' | 'large-v3-turbo';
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
  recent_logs: ImportLog[];
  recent_runs: PenetrationRun[];
}

export interface AdapterInfo {
  id: string;
  name: string;
  short: string;
  description: string;
  scopes: string[];
  login_url: string;
  auth_file_exists: boolean;
  connected: boolean;
  account_label: string;
  last_sync_at: string;
  last_sync_status: string;
  last_sync_message: string;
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
  path?: string;
}

export interface IntegrationInfo {
  config_path: string;
  inbox_dir: string;
  media_dir: string;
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
}

export interface UpdateCheckResult {
  ok: boolean;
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
  assets: Array<{ name: string; size: number; url: string }>;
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
  listItems: (f: FilterState) => {
    const qs = buildQuery(f);
    return reqJson<{ items: VideoItem[]; total: number; global_match_count?: number }>(`/api/items${qs ? `?${qs}` : ''}`);
  },
  getItem: (id: number) => reqJson<VideoItem>(`/api/items/${id}`),
  patchItem: (id: number, patch: Partial<VideoItem> & { record_style_learning?: boolean }) =>
    reqJson<VideoItem>(`/api/items/${id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    }),
  deleteItem: (id: number) => reqJson<{ ok: boolean }>(`/api/items/${id}`, { method: 'DELETE' }),
  getStats: () => reqJson<VaultStats>('/api/stats'),
  getConfig: () => reqJson<AppConfig>('/api/config'),
  saveConfig: (cfg: Partial<AppConfig>) =>
    reqJson<AppConfig>('/api/config', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cfg),
    }),
  getIntegration: () => reqJson<IntegrationInfo>('/api/integration'),
  getAdapters: () => reqJson<{ adapters: AdapterInfo[]; adapter_spec_path: string }>('/api/adapters'),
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
  getCreatorZone: (creatorId?: number) =>
    reqJson<{ creators: FollowedCreator[]; items: VideoItem[]; total: number }>(
      `/api/creator-zone${creatorId ? `?creator_id=${creatorId}` : ''}`
    ),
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
  getHealth: () => reqJson<HealthInfo>('/api/health'),
  checkUpdate: (force = false) =>
    reqJson<UpdateCheckResult>(`/api/update-check${force ? '?force=1' : ''}`),
  dismissUpdate: (version: string) =>
    reqJson<{ ok: boolean; dismissed_version: string }>('/api/update-check/dismiss', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version }),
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
};

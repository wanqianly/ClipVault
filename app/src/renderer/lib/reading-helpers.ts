import type { VideoItem } from './api';
import { PLATFORM_META, parseTimecodeToSeconds } from './utils';

export interface ParsedChapter {
  idx: number;
  timeSec: number | null;
  tc: string;
  text: string;
  raw: string;
  frameSrc?: string;
}

export interface TranscriptLine {
  idx: number;
  timeSec: number | null;
  tc: string;
  text: string;
}

export function formatClock(sec: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

export function parsePointTimecode(raw: string): { tc: string; timeSec: number | null; cleanText: string } {
  const m = raw.match(/(?:\[|【|\()?(\d{1,2}:\d{2}(?::\d{2})?)(?:\]|】|\))?/);
  if (!m) return { tc: '', timeSec: null, cleanText: raw.trim() };
  const tc = m[1];
  const timeSec = parseTimecodeToSeconds(tc);
  const cleanText = raw.replace(m[0], '').replace(/^[\s\-—:：·]+/, '').trim() || raw.trim();
  return { tc, timeSec, cleanText };
}

export function parseTranscriptLines(raw: string): TranscriptLine[] {
  if (!raw || !raw.trim()) return [];
  const rawLines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out: TranscriptLine[] = [];
  rawLines.forEach((line, idx) => {
    const m = line.match(/^(?:\[|【)?(\d{1,2}:\d{2}(?::\d{2})?)(?:\]|】)?[\s\-—:：]*(.*)$/);
    if (m) {
      out.push({
        idx,
        tc: m[1],
        timeSec: parseTimecodeToSeconds(m[1]),
        text: m[2].trim() || line,
      });
    } else {
      out.push({ idx, tc: '', timeSec: null, text: line });
    }
  });
  return out;
}

export function formatItemMarkdown(it: VideoItem): string {
  const lines = [`# ${it.title}`];
  const meta = [
    `平台：${PLATFORM_META[it.platform]?.label || it.platform}`,
    `穿透等级：${it.penetration_level}`,
    it.author ? `博主：@${it.author}` : '',
    `领域：${it.category}`,
    `体裁：${it.content_type}`,
    it.rating ? `含金量：${it.rating}/5` : '',
    it.collected_at ? `收藏：${it.collected_at}` : '',
  ].filter(Boolean);
  lines.push(meta.join(' | '));
  if (it.url) lines.push(`原视频：${it.url}`);
  lines.push('');
  if (it.tldr) lines.push(`> ${it.tldr}`, '');
  if (it.pitfalls) lines.push('## 前提限制与避坑提醒', it.pitfalls, '');
  if (it.key_points.length) lines.push('## 核心要点', ...it.key_points.map((x) => `- ${x}`), '');
  if (it.steps.length) {
    lines.push('## 实操步骤', ...it.steps.map((x, idx) => `- [${it.checklist_done.includes(idx) ? 'x' : ' '}] ${idx + 1}. ${x}`), '');
  }
  if (it.resources.length) lines.push('## 提及资源', ...it.resources.map((x) => `- ${x}`), '');
  if (it.comment_highlights) lines.push('## 评论区精华', it.comment_highlights, '');
  if (it.plain_explainer) lines.push('## 通俗解读与背景补充', it.plain_explainer, '');
  if (it.user_notes) lines.push('## 我的批注', it.user_notes, '');
  if (it.transcript) lines.push('## 逐字稿', it.transcript, '');
  return lines.join('\n');
}

export const PLAYBACK_RATES = [1, 1.25, 1.5, 2] as const;
const PLAYBACK_MEMORY_KEY = 'clipvault:playback_pos:v1';

function readPlaybackMemory(): Record<string, { t: number; ts: number }> {
  try {
    const raw = localStorage.getItem(PLAYBACK_MEMORY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function getSavedPlaybackSec(videoKey?: string): number {
  if (!videoKey) return 0;
  const map = readPlaybackMemory();
  const entry = map[videoKey];
  return entry && Number.isFinite(entry.t) && entry.t >= 5 ? entry.t : 0;
}

export function savePlaybackSec(videoKey: string | undefined, sec: number, duration: number) {
  if (!videoKey || !Number.isFinite(sec) || !Number.isFinite(duration) || duration <= 12) return;
  try {
    const map = readPlaybackMemory();
    if (sec < 5 || duration - sec <= 7) {
      if (videoKey in map) {
        delete map[videoKey];
        localStorage.setItem(PLAYBACK_MEMORY_KEY, JSON.stringify(map));
      }
      return;
    }
    map[videoKey] = { t: Math.floor(sec), ts: Date.now() };
    const entries = Object.entries(map);
    if (entries.length > 80) {
      entries.sort((a, b) => (b[1]?.ts || 0) - (a[1]?.ts || 0));
      localStorage.setItem(PLAYBACK_MEMORY_KEY, JSON.stringify(Object.fromEntries(entries.slice(0, 80))));
    } else {
      localStorage.setItem(PLAYBACK_MEMORY_KEY, JSON.stringify(map));
    }
  } catch {}
}

export function isImageNoteItem(item: VideoItem | null): boolean {
  if (!item || item.local_video_path) return false;
  if (/图文轮播|长图文|图文笔记|图集/.test(item.penetration_note || '')) return true;
  if (item.platform === 'xiaohongshu' && (item.keyframes?.length || 0) > 0) return true;
  return false;
}

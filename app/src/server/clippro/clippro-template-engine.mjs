import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

const SEGMENT_ROLES = [
  { role: 'hook', role_zh: '黄金开场钩子', color: '#38BDF8', fx: '#FX04', fx_reason: '中轴光裂/重击定格拉高前 3 秒留存' },
  { role: 'setup', role_zh: '痛点铺垫 / 悬念展开', color: '#818CF8', fx: '#FX03', fx_reason: '3D 液态玻璃叠牌呈现多角度痛点' },
  { role: 'proof', role_zh: '核心论据 / 硬核实证', color: '#34D399', fx: '#FX02', fx_reason: '数据/界面实证搭配棱镜光学氛围' },
  { role: 'climax', role_zh: '反转高潮 / 价值爆发', color: '#F472B6', fx: '#FX01', fx_reason: 'WebGL2 星尘微粒场制造记忆高光点' },
  { role: 'cta', role_zh: '金句收口 / 转化引导', color: '#FBBF24', fx: '#FX02', fx_reason: '清爽收尾定版并引导收藏评论' },
];

const ADU_PACK_META_ZH = {
  'dark-3d-showcase': { title: '暗黑 3D 科技发布会大秀', style: '3D 暗房 · 9 幕宏叙事', accent: '#38BDF8', bg: '#070B16' },
  'doubao-console-performance': { title: '深色控制台 · 双输入融合演出', style: 'AI 终端 · 科技实操', accent: '#60A5FA', bg: '#090F1E' },
  'kinetic-performance': { title: '动能节拍字效 · 整词实体推动', style: '高频口播 · 节拍字效', accent: '#F472B6', bg: '#111827' },
  'editorial-performance': { title: '高级杂志编辑风 · 观点推演', style: '质感社论 · 深度长评', accent: '#D97706', bg: '#1A1714' },
  'paper-balance': { title: '拟物纸张天平 · 利弊对比', style: '温暖纸感 · 测评对比', accent: '#EA580C', bg: '#211B16' },
  'paper-ball-performance': { title: '撕纸抛球物理动效 · 痛点反转', style: '创意物理 · 破冰开场', accent: '#F59E0B', bg: '#18181B' },
  'stage-performance': { title: '聚光灯演讲舞台 · 金句主讲', style: '大屏舞台 · 人物核心', accent: '#A78BFA', bg: '#0F1020' },
  'vibrant-color-performance': { title: '高饱和撞色能量 · 快节奏盘点', style: '活力撞色 · 强视觉吸睛', accent: '#FB7185', bg: '#1C1124' },
  'vivid-sticker-performance': { title: '立体贴纸波普风 · 趣味科普', style: '潮流贴纸 · 年轻网感', accent: '#34D399', bg: '#0D1F1C' },
  'classic-performance': { title: '经典结构口播 · 稳态叙事', style: '百搭通用 · 知识干货', accent: '#60A5FA', bg: '#0F172A' },
  'continuous-performance': { title: '一镜到底连续运镜 · 丝滑长镜头', style: '连续空间 · 高级流畅', accent: '#2DD4BF', bg: '#09191F' },
  'anim3': { title: '全屏代码动效模板 V3', style: '多幕综合 · 可直播 HTML', accent: '#38BDF8', bg: '#090D18' },
  'anim4': { title: '9 幕暗黑 3D 展示母版 V4', style: '60fps 宏编排 · 可直播 HTML', accent: '#818CF8', bg: '#070A14' },
};

function parseDurationSec(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw;
  const s = String(raw || '').trim();
  if (!s) return 0;
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
  const parts = s.split(':').map(Number);
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function captureFrameFfmpeg(videoAbs, sec, outPath) {
  return new Promise((resolve) => {
    if (!videoAbs || !fs.existsSync(videoAbs)) return resolve(false);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    execFile(
      'ffmpeg',
      ['-y', '-ss', String(Math.max(0, Number(sec || 0)).toFixed(2)), '-i', videoAbs, '-frames:v', '1', '-vf', 'scale=480:-2', '-q:v', '4', outPath],
      { timeout: 15000, windowsHide: true },
      (err) => resolve(!err && fs.existsSync(outPath))
    );
  });
}

function splitTranscriptSentences(video) {
  const raw = String(video.transcript || '').trim();
  if (raw) {
    return raw
      .replace(/\r\n/g, '\n')
      .split(/(?<=[。！？；!?;])\s*|\n+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 4);
  }
  const pts = Array.isArray(video.key_points) ? video.key_points : [];
  return pts.map((p) => String(p || '').replace(/^\[?\d{1,2}:\d{2}\]?\s*/, '').trim()).filter(Boolean);
}

/**
 * Reverse-extract a dual Human+AI Video Template Blueprint from any real ClipVault/Benchmark video.
 * Combines real PySceneDetect cuts + music BPM/beats + real keyframe thumbnails + deconstruct/transcript.
 */
export async function extractVideoTemplateBlueprint({
  video,
  videoAbs,
  clipproTemplatesDir,
  clipproProjectsDir,
  runToolkit,
  toClipProFileUrl,
}) {
  const totalSec = Math.max(
    8,
    Number(video.duration_sec || 0) || parseDurationSec(video.duration) || Number(video.music_meta?.duration_sec || 0) || 45
  );

  // 1. Obtain real PySceneDetect cut points (reuse cached scenes.json if exists, else run fast scene-detect)
  let scenes = [];
  let videoMeta = { width: 1080, height: 1920, fps: 30, duration_sec: totalSec };
  let contactSheetUrl = '';

  const cachedSceneDir = path.join(clipproProjectsDir, `scenes_v${video.id}`);
  const cachedSceneJson = path.join(cachedSceneDir, 'scenes.json');
  if (fs.existsSync(cachedSceneJson)) {
    try {
      const cached = JSON.parse(fs.readFileSync(cachedSceneJson, 'utf8'));
      if (Array.isArray(cached.scenes) && cached.scenes.length) {
        scenes = cached.scenes;
        if (cached.video_meta) videoMeta = { ...videoMeta, ...cached.video_meta };
        if (cached.contact_sheet_path && fs.existsSync(cached.contact_sheet_path)) {
          contactSheetUrl = toClipProFileUrl(cached.contact_sheet_path);
        }
      }
    } catch {}
  }

  if (!scenes.length && videoAbs && fs.existsSync(videoAbs) && typeof runToolkit === 'function') {
    try {
      const sd = await runToolkit({
        args: ['scene-detect', '--video', videoAbs, '--out-dir', cachedSceneDir, '--threshold', '27.0'],
        timeoutMs: 90000,
      });
      if (Array.isArray(sd.scenes) && sd.scenes.length) {
        scenes = sd.scenes;
        if (sd.video_meta) videoMeta = { ...videoMeta, ...sd.video_meta };
        if (sd.contact_sheet_path) contactSheetUrl = toClipProFileUrl(sd.contact_sheet_path);
      }
    } catch {}
  }

  const realDur = Number(videoMeta.duration_sec || 0) > 1 ? Number(videoMeta.duration_sec) : totalSec;
  const aspectRatio = videoMeta.width > videoMeta.height ? '16:9' : videoMeta.width === videoMeta.height ? '1:1' : '9:16';

  // 2. Group raw cuts into 5 clear narrative template beats (Hook -> Setup -> Proof -> Climax -> CTA)
  const deconstructSegs = Array.isArray(video.deconstruct?.pacing_segments) ? video.deconstruct.pacing_segments : [];
  const sentences = splitTranscriptSentences(video);
  const existingKfs = Array.isArray(video.keyframes) ? video.keyframes : [];
  const bpDir = path.join(clipproTemplatesDir, `bp_v${video.id}`);
  fs.mkdirSync(bpDir, { recursive: true });

  // Target boundaries: hook ~0-12% (min 2.5s, max 6s), setup ~12-32%, proof ~32-66%, climax ~66-86%, cta ~86-100%
  const rawBounds = [
    0,
    Math.min(Math.max(2.6, realDur * 0.12), Math.min(7, realDur * 0.22)),
    realDur * 0.34,
    realDur * 0.66,
    realDur * 0.87,
    realDur,
  ];
  // Snap boundaries to nearest real PySceneDetect cut when within 2.5s!
  const snappedBounds = rawBounds.map((b, idx) => {
    if (idx === 0 || idx === rawBounds.length - 1 || !scenes.length) return Number(b.toFixed(2));
    let best = b;
    let bestDist = 2.6;
    for (const sc of scenes) {
      const d = Math.abs(sc.start_sec - b);
      if (d < bestDist && sc.start_sec > rawBounds[idx - 1] + 1.2 && sc.start_sec < rawBounds[idx + 1] - 1.2) {
        bestDist = d;
        best = sc.start_sec;
      }
    }
    return Number(best.toFixed(2));
  });

  const segments = [];
  for (let i = 0; i < SEGMENT_ROLES.length; i++) {
    const metaRole = SEGMENT_ROLES[i];
    const startSec = snappedBounds[i];
    const endSec = Math.max(startSec + 0.8, snappedBounds[i + 1]);
    const durSec = Number((endSec - startSec).toFixed(2));
    const midSec = Number(((startSec + endSec) / 2).toFixed(2));

    const segCuts = scenes.filter((s) => s.start_sec >= startSec - 0.1 && s.start_sec < endSec);
    const shotCount = Math.max(1, segCuts.length);
    const avgShot = Number((durSec / shotCount).toFixed(2));
    const pacingTag = avgShot <= 2.2 ? '高频快切' : avgShot <= 4.5 ? '紧凑推进' : '稳态讲透';

    // Real frame thumbnail for this exact segment
    let thumbUrl = '';
    const outThumb = path.join(bpDir, `seg_${String(i + 1).padStart(2, '0')}.jpg`);
    if (fs.existsSync(outThumb)) {
      thumbUrl = toClipProFileUrl(outThumb);
    } else if (videoAbs && fs.existsSync(videoAbs)) {
      const ok = await captureFrameFfmpeg(videoAbs, i === 0 ? Math.min(1.2, midSec) : midSec, outThumb);
      if (ok) thumbUrl = toClipProFileUrl(outThumb);
    }
    if (!thumbUrl && existingKfs[i]?.src) thumbUrl = existingKfs[i].src;
    if (!thumbUrl && video.cover_url) thumbUrl = video.cover_url;

    // Sample transcript / deconstruct copy for this segment
    const decMatch = deconstructSegs[i];
    const sentSliceStart = Math.floor((i / SEGMENT_ROLES.length) * sentences.length);
    const sentSliceEnd = Math.max(sentSliceStart + 1, Math.floor(((i + 1) / SEGMENT_ROLES.length) * sentences.length));
    const sampleCopy =
      decMatch?.summary ||
      (i === 0 ? (video.deconstruct?.hook_line || video.tldr || '') : '') ||
      sentences.slice(sentSliceStart, sentSliceEnd).join(' ').slice(0, 96) ||
      `${metaRole.role_zh}（${startSec.toFixed(1)}s–${endSec.toFixed(1)}s）`;

    segments.push({
      index: i + 1,
      id: `seg_${i + 1}`,
      role: metaRole.role,
      role_zh: decMatch?.phase || metaRole.role_zh,
      color: decMatch?.color || metaRole.color,
      start_sec: startSec,
      end_sec: endSec,
      duration_sec: durSec,
      pct: Number(((durSec / realDur) * 100).toFixed(1)),
      shot_count: shotCount,
      avg_shot_sec: avgShot,
      pacing_tag: pacingTag,
      thumb_url: thumbUrl,
      sample_copy: sampleCopy,
      suggested_fx: metaRole.fx,
      fx_reason: metaRole.fx_reason,
      locked_rules: `保持 ${durSec.toFixed(1)}s 窗口 · 约 ${shotCount} 镜 (${pacingTag}) · 推荐动效 ${metaRole.fx}`,
    });
  }

  const totalCuts = Math.max(segments.length, scenes.length);
  const avgCutSec = Number((realDur / totalCuts).toFixed(2));
  const pacingStyle = avgCutSec <= 2.2 ? '高频爆款快剪' : avgCutSec <= 4.5 ? '紧凑信息密度' : '深度稳态叙事';
  const musicMeta = video.music_meta || {};

  // 3. Editable User/AI Slots (What changes when replicating!)
  const slots = [
    {
      key: 'hook_headline',
      label: '前 3 秒黄金钩子 / 标题',
      type: 'text',
      segment_id: 'seg_1',
      max_chars: 28,
      example: (video.deconstruct?.hook_line || video.tldr || video.title || '').slice(0, 36),
      value: (video.deconstruct?.hook_line || video.tldr || video.title || '').slice(0, 36),
    },
    {
      key: 'setup_pain',
      label: '痛点铺垫 / 核心问题',
      type: 'text',
      segment_id: 'seg_2',
      max_chars: 48,
      example: (segments[1]?.sample_copy || '').slice(0, 48),
      value: (segments[1]?.sample_copy || '').slice(0, 48),
    },
    {
      key: 'proof_points',
      label: '硬核实证要点（分镜核心干货）',
      type: 'text',
      segment_id: 'seg_3',
      max_chars: 120,
      example: (Array.isArray(video.key_points) && video.key_points.length ? video.key_points.slice(0, 3).join('；') : segments[2]?.sample_copy || '').slice(0, 120),
      value: (Array.isArray(video.key_points) && video.key_points.length ? video.key_points.slice(0, 3).join('；') : segments[2]?.sample_copy || '').slice(0, 120),
    },
    {
      key: 'climax_reveal',
      label: '高潮反转 / 结果展示画面',
      type: 'video',
      segment_id: 'seg_4',
      max_chars: 64,
      example: (segments[3]?.sample_copy || '替换为你自己的核心演示录屏或对比结果画面').slice(0, 64),
      value: (segments[3]?.sample_copy || '').slice(0, 64),
    },
    {
      key: 'cta_outro',
      label: '结尾收口与互动钩子',
      type: 'text',
      segment_id: 'seg_5',
      max_chars: 36,
      example: (video.deconstruct?.cta_pattern || segments[4]?.sample_copy || '评论区告诉我你最想先试哪一步').slice(0, 36),
      value: (video.deconstruct?.cta_pattern || segments[4]?.sample_copy || '评论区告诉我你最想先试哪一步').slice(0, 36),
    },
  ];

  const blueprint = {
    schema: 'clippro.video_blueprint/1.0',
    extracted_at: new Date().toISOString(),
    source_video: {
      id: video.id,
      title: video.title,
      author: video.author || '',
      platform: video.platform || 'douyin',
      local_video_path: video.local_video_path || '',
      cover_url: video.cover_url || segments[0]?.thumb_url || '',
    },
    canvas: {
      width: videoMeta.width || 1080,
      height: videoMeta.height || 1920,
      aspect_ratio: aspectRatio,
      fps: Number(videoMeta.fps || 30),
      duration_sec: Number(realDur.toFixed(2)),
    },
    pacing: {
      total_cuts: totalCuts,
      avg_shot_sec: avgCutSec,
      style: pacingStyle,
      raw_cuts_sec: scenes.slice(0, 60).map((s) => Number(s.start_sec)),
      contact_sheet_url: contactSheetUrl,
    },
    audio_grid: {
      title: musicMeta.title || '',
      bpm: Number(musicMeta.bpm || 0),
      target_lufs: -16,
      audio_url: musicMeta.local_audio_path || '',
      highlight_beats_sec: Array.isArray(musicMeta.highlight_beats_sec) ? musicMeta.highlight_beats_sec.slice(0, 40) : [],
    },
    locked_skeleton: [
      `画幅与帧率锁定：${aspectRatio} (${videoMeta.width}×${videoMeta.height} @ ${Math.round(videoMeta.fps || 30)}fps)`,
      `总时长与切镜密度：${realDur.toFixed(1)}s · 共 ${totalCuts} 镜 · 均镜 ${avgCutSec}s (${pacingStyle})`,
      musicMeta.bpm ? `音乐节拍锚点：BPM ${Math.round(musicMeta.bpm)} · ${musicMeta.highlight_beats_sec?.length || 0} 个强拍卡点 · 成片 -16 LUFS` : '成片响度红线：-16 LUFS，口播清晰优先',
      `推荐招牌高阶动效链：${segments.map((s) => `${s.role_zh}→${s.suggested_fx}`).join(' / ')}`,
    ],
    segments,
    slots,
  };

  const blueprintPath = path.join(bpDir, 'video-template.blueprint.json');
  fs.writeFileSync(blueprintPath, JSON.stringify(blueprint, null, 2), 'utf8');

  return {
    blueprint,
    blueprint_path: blueprintPath,
    preview_images: segments.map((s) => s.thumb_url).filter(Boolean),
  };
}

/**
 * Scan & index all 13 local ADu dynamic video packs from plugins/adu-motion-video/packs/.
 */
export function loadAduDynamicPacks(clipproPluginsDir) {
  const packsRoot = path.join(clipproPluginsDir, 'adu-motion-video', 'packs');
  if (!fs.existsSync(packsRoot)) return [];

  const packs = [];
  let idx = 0;
  for (const dirName of fs.readdirSync(packsRoot).sort()) {
    const packDir = path.join(packsRoot, dirName);
    if (!fs.statSync(packDir).isDirectory()) continue;

    // Resolve latest version subfolder if manifest.json isn't directly at root
    let activeDir = packDir;
    let activeVersion = '1.0.0';
    if (!fs.existsSync(path.join(packDir, 'manifest.json'))) {
      const subs = fs
        .readdirSync(packDir)
        .filter((s) => fs.statSync(path.join(packDir, s)).isDirectory() && fs.existsSync(path.join(packDir, s, 'manifest.json')))
        .sort();
      if (!subs.length) continue;
      activeVersion = subs[subs.length - 1];
      activeDir = path.join(packDir, activeVersion);
    }

    let manifest = {};
    try {
      manifest = JSON.parse(fs.readFileSync(path.join(activeDir, 'manifest.json'), 'utf8'));
    } catch {}

    idx += 1;
    const zhMeta = ADU_PACK_META_ZH[dirName] || {
      title: manifest.title || dirName,
      style: '动态视频模板包',
      accent: '#38BDF8',
      bg: '#0B1120',
    };
    const hasNativeHtml = fs.existsSync(path.join(activeDir, 'index.html'));
    const rawScenes = Array.isArray(manifest.scenes) ? manifest.scenes : [];
    const sceneSummaries = rawScenes.slice(0, 8).map((s, si) => ({
      index: si + 1,
      title: String(s.title || s.id || s.role || `幕 ${si + 1}`).slice(0, 36),
      role: String(s.role || s.unit || '').slice(0, 42),
    }));

    packs.push({
      id: `adu_pack_${dirName}`,
      slug: dirName,
      code: `#A${String(idx).padStart(2, '0')}`,
      name: zhMeta.title,
      style_label: zhMeta.style,
      version: manifest.version || activeVersion,
      fps: Number(manifest.fps || 60),
      width: Number(manifest.width || 1920),
      height: Number(manifest.height || 1080),
      scene_count: Number(manifest.originalSceneCount || rawScenes.length || 4),
      sfx_count: Number(manifest.originalSfxCount || 0),
      source_format: manifest.sourceFormat || (hasNativeHtml ? 'html-canvas/60fps' : 'authored-unit/1'),
      accent: zhMeta.accent,
      bg: zhMeta.bg,
      scenes: sceneSummaries,
      has_native_html: hasNativeHtml,
      preview_url: `/clippro-adu-pack-preview/${encodeURIComponent(dirName)}`,
      native_html_url: hasNativeHtml ? `/clippro-adu-pack/${encodeURIComponent(dirName)}/index.html` : '',
      manifest_path: path.join(activeDir, 'manifest.json'),
      dir_path: activeDir,
    });
  }
  return packs;
}

/**
 * Serves real interactive kinetic storyboard previews for all 13 ADu dynamic video packs
 * (and static files for native-HTML packs under /clippro-adu-pack/:slug/*).
 */
export function handleAduPackRuntimeRequest({ pathname, res, clipproPluginsDir }) {
  if (pathname.startsWith('/clippro-adu-pack-preview/')) {
    const slug = path.basename(decodeURIComponent(pathname.slice('/clippro-adu-pack-preview/'.length)));
    const packs = loadAduDynamicPacks(clipproPluginsDir);
    const pack = packs.find((p) => p.slug === slug);
    if (!pack) {
      res.writeHead(404);
      res.end('Pack Not Found');
      return true;
    }

    // Build real animated multi-scene director showcase using the pack's real manifest scenes + palette
    const scenesJson = JSON.stringify(
      pack.scenes.length
        ? pack.scenes
        : [
            { index: 1, title: '主视觉开场 · HOOK', role: pack.style_label },
            { index: 2, title: '核心观点 · 动效推进', role: `${pack.fps}fps 精准时钟` },
            { index: 3, title: '实证演示 · 人物小窗锁定', role: '竖屏/横屏双布局兼容' },
            { index: 4, title: '高能收口 · 转化定版', role: '音效 + 字幕合同对齐' },
          ]
    );
    const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    width: 100vw; height: 100vh; overflow: hidden;
    background: radial-gradient(circle at 24% 22%, ${pack.accent}28 0%, ${pack.bg} 58%, #040710 100%);
    color: #F8FAFC; font-family: "Segoe UI", "PingFang SC", system-ui, sans-serif;
  }
  .grid {
    position: absolute; inset: 0; opacity: 0.16;
    background-image: linear-gradient(rgba(255,255,255,0.16) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.16) 1px, transparent 1px);
    background-size: 32px 32px;
  }
  .wrap {
    position: relative; z-index: 2; width: 100%; height: 100%;
    padding: 18px 18px 16px; display: flex; flex-direction: column; justify-content: space-between;
  }
  .top { display: flex; justify-content: space-between; align-items: center; font-size: 10px; letter-spacing: 0.1em; color: rgba(226,232,240,0.78); }
  .pill { padding: 3px 8px; border-radius: 999px; background: ${pack.accent}24; border: 1px solid ${pack.accent}66; color: #FFFFFF; font-weight: 700; }
  .stage {
    position: relative; flex: 1; margin: 10px 0; border-radius: 14px; overflow: hidden;
    background: rgba(15, 23, 42, 0.56); border: 1px solid rgba(255,255,255,0.14);
    display: flex; align-items: center; justify-content: center; padding: 14px;
  }
  .beam {
    position: absolute; width: 140%; height: 42px; background: linear-gradient(90deg, transparent, ${pack.accent}35, transparent);
    transform: rotate(-18deg); animation: sweep 3.2s ease-in-out infinite;
  }
  @keyframes sweep { 0% { transform: translate(-45%, -80px) rotate(-18deg); } 100% { transform: translate(45%, 90px) rotate(-18deg); } }
  .scene-card {
    position: relative; z-index: 2; width: 100%; text-align: left; padding-right: 48px;
    transition: transform 0.55s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.45s ease;
  }
  .scene-kicker { font-size: 10px; font-weight: 700; color: ${pack.accent}; letter-spacing: 0.12em; text-transform: uppercase; margin-bottom: 5px; }
  .scene-title { font-size: 13.5px; font-weight: 800; line-height: 1.35; letter-spacing: -0.01em; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .scene-role { font-size: 10.5px; color: rgba(203,213,225,0.78); margin-top: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .presenter-pip {
    position: absolute; right: 10px; bottom: 10px; width: 34px; height: 46px; border-radius: 8px;
    border: 1.5px solid ${pack.accent}AA; background: linear-gradient(160deg, rgba(255,255,255,0.18), rgba(15,23,42,0.85));
    display: flex; align-items: center; justify-content: center; font-size: 8px; color: rgba(255,255,255,0.75);
  }
  .bar-wrap { display: flex; gap: 4px; align-items: center; }
  .seg-bar { flex: 1; height: 4px; border-radius: 99px; background: rgba(255,255,255,0.16); overflow: hidden; }
  .seg-fill { height: 100%; width: 0%; background: ${pack.accent}; border-radius: 99px; }
  .seg-bar.done .seg-fill { width: 100%; opacity: 0.65; }
</style>
</head>
<body>
  <div class="grid"></div>
  <div class="wrap">
    <div class="top">
      <span class="pill">${pack.code} · ${pack.fps}FPS</span>
      <span>${pack.scene_count} 幕动态模板</span>
    </div>
    <div class="stage">
      <div class="beam"></div>
      <div class="scene-card" id="sc">
        <div class="scene-kicker" id="sk"></div>
        <div class="scene-title" id="st"></div>
        <div class="scene-role" id="sr"></div>
      </div>
      <div class="presenter-pip" title="稳定人物小窗区">人物</div>
    </div>
    <div class="bar-wrap" id="bars"></div>
  </div>
  <script>
    const scenes = ${scenesJson};
    const scEl = document.getElementById('sc');
    const skEl = document.getElementById('sk');
    const stEl = document.getElementById('st');
    const srEl = document.getElementById('sr');
    const bars = document.getElementById('bars');
    bars.innerHTML = scenes.map(() => '<div class="seg-bar"><div class="seg-fill"></div></div>').join('');
    const segBars = Array.from(bars.querySelectorAll('.seg-bar'));
    const segFills = Array.from(bars.querySelectorAll('.seg-fill'));
    let lastIdx = -1;
    const perScene = 2.4;
    const t0 = performance.now();
    function tick(now) {
      const elapsed = (now - t0) / 1000;
      const idx = Math.floor(elapsed / perScene) % scenes.length;
      const frac = (elapsed % perScene) / perScene;
      if (idx !== lastIdx) {
        lastIdx = idx;
        const s = scenes[idx];
        skEl.textContent = 'SCENE 0' + s.index + ' / 0' + scenes.length;
        stEl.textContent = s.title;
        srEl.textContent = s.role || '${pack.style_label}';
        scEl.style.opacity = '0';
        scEl.style.transform = 'translateY(10px) scale(0.97)';
        requestAnimationFrame(() => {
          scEl.style.opacity = '1';
          scEl.style.transform = 'translateY(0) scale(1)';
        });
      }
      segBars.forEach((b, i) => {
        b.classList.toggle('done', i < idx);
        segFills[i].style.width = i < idx ? '100%' : i === idx ? (frac * 100).toFixed(1) + '%' : '0%';
      });
      requestAnimationFrame(tick);
    }
    requestAnimationFrame(tick);
  </script>
</body>
</html>`;
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(html);
    return true;
  }

  // Serve raw pack files safely if requested (for dark-3d-showcase / anim3 / anim4)
  if (pathname.startsWith('/clippro-adu-pack/')) {
    const rest = pathname.slice('/clippro-adu-pack/'.length);
    const slash = rest.indexOf('/');
    if (slash <= 0) {
      res.writeHead(400);
      res.end('Bad Request');
      return true;
    }
    const slug = decodeURIComponent(rest.slice(0, slash));
    const subPath = decodeURIComponent(rest.slice(slash + 1));
    const packs = loadAduDynamicPacks(clipproPluginsDir);
    const pack = packs.find((p) => p.slug === slug);
    if (!pack) {
      res.writeHead(404);
      res.end('Pack Not Found');
      return true;
    }
    const resolved = path.resolve(pack.dir_path, subPath);
    if (!resolved.startsWith(path.resolve(pack.dir_path)) || !fs.existsSync(resolved) || fs.statSync(resolved).isDirectory()) {
      res.writeHead(404);
      res.end('File Not Found');
      return true;
    }
    const ext = path.extname(resolved).toLowerCase();
    const mime =
      ext === '.html' ? 'text/html; charset=utf-8'
      : ext === '.js' || ext === '.mjs' ? 'application/javascript; charset=utf-8'
      : ext === '.css' ? 'text/css; charset=utf-8'
      : ext === '.json' ? 'application/json; charset=utf-8'
      : ext === '.svg' ? 'image/svg+xml'
      : ext === '.png' ? 'image/png'
      : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg'
      : 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': mime, 'Cache-Control': 'no-cache' });
    res.end(fs.readFileSync(resolved));
    return true;
  }

  return false;
}

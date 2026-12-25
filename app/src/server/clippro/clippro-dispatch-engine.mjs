import fs from 'node:fs';
import path from 'node:path';

export const SEVEN_PLATFORMS = [
  { id: 'douyin', name: '抖音', short: '抖音', titleMax: 30, fileName: '01_抖音.md', creatorUrl: 'https://creator.douyin.com/creator-micro/content/upload' },
  { id: 'bilibili', name: 'B站（哔哩哔哩）', short: 'B站', titleMax: 80, fileName: '02_B站.md', creatorUrl: 'https://member.bilibili.com/platform/upload/video/frame' },
  { id: 'xiaohongshu', name: '小红书', short: '小红书', titleMax: 20, fileName: '03_小红书.md', creatorUrl: 'https://creator.xiaohongshu.com/publish/publish' },
  { id: 'weixin_channels', name: '微信视频号', short: '视频号', titleMax: 30, fileName: '04_微信视频号.md', creatorUrl: 'https://channels.weixin.qq.com/platform/post/create' },
  { id: 'kuaishou', name: '快手', short: '快手', titleMax: 30, fileName: '05_快手.md', creatorUrl: 'https://cp.kuaishou.com/article/publish/video' },
  { id: 'zhihu', name: '知乎', short: '知乎', titleMax: 50, fileName: '06_知乎.md', creatorUrl: 'https://www.zhihu.com/zvideo/upload-video' },
  { id: 'xigua', name: '西瓜视频 / 今日头条', short: '西瓜', titleMax: 30, fileName: '07_西瓜视频_今日头条.md', creatorUrl: 'https://studio.ixigua.com/upload' },
];

export const PLATFORM_META_MAP = Object.fromEntries(SEVEN_PLATFORMS.map((p) => [p.id, p]));

export function isPathInsideDir(parentDir, targetPath) {
  const parent = path.resolve(String(parentDir || ''));
  const target = path.resolve(String(targetPath || ''));
  if (!parent || !target) return false;
  const rel = path.relative(parent, target);
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

export function resolveSafeAssetInsidePack(packDir, rawRef = '') {
  const root = path.resolve(String(packDir || ''));
  const raw = String(rawRef || '').trim();
  if (!root || !raw || !fs.existsSync(root)) return '';
  // Normalize Windows/POSIX slashes & handle absolute legacy paths by matching covers/<basename> or basename inside packDir
  const normalized = raw.replace(/\\/g, '/');
  const candidates = [];
  if (!path.isAbsolute(raw) && !/^[a-zA-Z]:\//.test(normalized)) {
    candidates.push(path.resolve(root, normalized));
  } else {
    const idxCovers = normalized.toLowerCase().lastIndexOf('/covers/');
    if (idxCovers >= 0) {
      candidates.push(path.resolve(root, normalized.slice(idxCovers + 1)));
    }
    const idxPlat = normalized.toLowerCase().lastIndexOf('/platforms/');
    if (idxPlat >= 0) {
      candidates.push(path.resolve(root, normalized.slice(idxPlat + 1)));
    }
    candidates.push(path.resolve(root, path.basename(normalized)));
  }
  for (const cand of candidates) {
    if (isPathInsideDir(root, cand) && fs.existsSync(cand) && fs.statSync(cand).isFile()) {
      return cand;
    }
  }
  return '';
}

function normalizeTags(raw) {
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x || '').trim()).filter(Boolean);
  }
  return String(raw || '')
    .split(/[\s,，、]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}

function normalizeLinesList(raw) {
  if (Array.isArray(raw)) {
    return raw.map((x) => String(x || '').trim()).filter(Boolean);
  }
  return String(raw || '')
    .split(/\r?\n/)
    .map((x) => x.replace(/^[-•*]\s*/, '').trim())
    .filter(Boolean);
}

export function renderPlatformDispatchMarkdown(pl = {}, orderFallback = 1) {
  const ord = String(Number(pl.order || orderFallback)).padStart(2, '0');
  const name = String(pl.name || PLATFORM_META_MAP[pl.id]?.name || pl.id || '平台');
  const title = String(pl.title || '').trim();
  const titleMax = Number(pl.title_max_chars || PLATFORM_META_MAP[pl.id]?.titleMax || 30);
  const altTitles = normalizeLinesList(pl.alt_titles);
  const body = String(pl.body || '').trim();
  const tags = normalizeTags(pl.tags);
  const pinned = String(pl.pinned_comment || '').trim();
  const ps = pl.publish_settings && typeof pl.publish_settings === 'object' ? pl.publish_settings : {};
  const rules = normalizeLinesList(pl.compliance_rules);

  const lines = [
    `# ${ord} · ${name} 发布指南`,
    '',
    `- **平台 ID**：\`${pl.id || ''}\`${pl.tier ? `（分组：\`${pl.tier}\`）` : ''}`,
    pl.creator_url ? `- **创作者后台**：${pl.creator_url}` : '',
    pl.cover_file ? `- **推荐封面**：\`${pl.cover_file}\`${pl.cover_note ? `（${pl.cover_note}）` : ''}` : '',
    `- **正文外链权限**：${pl.allow_url_in_body ? '允许按平台规范附开源仓库或参考链接' : '严禁外链与引流词'}`,
    `- **标题上限**：≤ ${titleMax} 字（当前主标题 ${title.length} 字）`,
    pl.category ? `- **推荐分区**：${pl.category}` : '',
    ps.recommended_time ? `- **推荐发布时段**：${ps.recommended_time}` : '',
    pl.post_url ? `- **已发布链接**：${pl.post_url}` : '',
    '',
    '## 主标题',
    title || '（待补充）',
    '',
  ].filter((x) => x !== '');

  if (altTitles.length > 0) {
    lines.push('## 备选标题');
    for (const alt of altTitles) lines.push(`- ${alt}`);
    lines.push('');
  }

  lines.push('## 正文文案', body || '（待补充）', '');

  if (tags.length > 0) {
    lines.push('## 话题标签', tags.join(' '), '');
  }

  if (pinned) {
    lines.push('## 发布后 30 秒内置顶评论', pinned, '');
  }

  if (Object.keys(ps).length > 0) {
    lines.push('## 自主声明与合规设置');
    if (ps.ai_generated_declaration) lines.push(`- **AI 声明**：${ps.ai_generated_declaration}`);
    if (ps.fictional_declaration) lines.push(`- **虚拟演绎**：${ps.fictional_declaration}`);
    if (ps.original_declaration) lines.push(`- **原创/自制处理**：${ps.original_declaration}`);
    if (ps.repost_setting) lines.push(`- **转载设置**：${ps.repost_setting}`);
    if (ps.download_permission) lines.push(`- **下载权限**：${ps.download_permission}`);
    lines.push('');
  }

  if (rules.length > 0) {
    lines.push('## 合规核对项');
    for (const r of rules) lines.push(`- ${r}`);
    lines.push('');
  }

  return `${lines.join('\n').trim()}\n`;
}

export function readProductionDispatchPack(packDir, productionId = 0) {
  const root = path.resolve(String(packDir || ''));
  if (!root || !fs.existsSync(root)) {
    throw new Error('未绑定本地分发包目录或目录不存在');
  }
  const manifestPath = path.join(root, 'dispatch_manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error('分发包目录缺少 dispatch_manifest.json');
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const rawPlats = Array.isArray(manifest.platforms) ? manifest.platforms : [];
  const platforms = rawPlats.map((pl, idx) => {
    const meta = PLATFORM_META_MAP[pl.id] || {};
    const coverAbs = resolveSafeAssetInsidePack(root, pl.cover_file || '');
    const coverRel = coverAbs ? path.relative(root, coverAbs).replace(/\\/g, '/') : '';
    const mdFileName = String(pl.file_name || meta.fileName || `${String(idx + 1).padStart(2, '0')}_${pl.id || 'platform'}.md`);
    const mdPath = path.join(root, 'platforms', mdFileName);
    const mdSafe = isPathInsideDir(root, mdPath) ? mdPath : '';
    const title = String(pl.title || '');
    const titleMax = Number(pl.title_max_chars || meta.titleMax || 30);
    return {
      ...pl,
      id: String(pl.id || ''),
      order: Number(pl.order || idx + 1),
      name: String(pl.name || meta.name || pl.id || ''),
      short: meta.short || String(pl.name || pl.id || '').slice(0, 4),
      file_name: mdFileName,
      md_exists: Boolean(mdSafe && fs.existsSync(mdSafe)),
      md_path: mdSafe,
      creator_url: String(pl.creator_url || meta.creatorUrl || ''),
      title,
      title_len: title.length,
      title_max_chars: titleMax,
      title_over_limit: titleMax > 0 && title.length > titleMax,
      alt_titles: normalizeLinesList(pl.alt_titles),
      body: String(pl.body || ''),
      tags: normalizeTags(pl.tags),
      category: String(pl.category || ''),
      pinned_comment: String(pl.pinned_comment || ''),
      publish_settings: pl.publish_settings && typeof pl.publish_settings === 'object' ? pl.publish_settings : {},
      compliance_rules: normalizeLinesList(pl.compliance_rules),
      post_url: String(pl.post_url || ''),
      published: Boolean(pl.published),
      published_at: String(pl.published_at || ''),
      cover_preview_url:
        coverRel && productionId > 0
          ? `/api/clippro/productions/${productionId}/dispatch-asset?rel=${encodeURIComponent(coverRel)}`
          : '',
    };
  });

  // Also locate landscape & portrait covers for top summary strip
  const cover16 = resolveSafeAssetInsidePack(root, manifest.assets?.cover_16x9?.path || 'covers/cover_16x9_landscape.jpg');
  const cover34 = resolveSafeAssetInsidePack(root, manifest.assets?.cover_3x4?.path || 'covers/cover_3x4_portrait.jpg');

  return {
    pack_dir: root,
    manifest_path: manifestPath,
    package_name: String(manifest.package_name || path.basename(root)),
    created_at: String(manifest.created_at || ''),
    status: String(manifest.status || 'ready_for_dispatch'),
    project: manifest.project || {},
    video: manifest.assets?.video || {},
    covers: {
      landscape: cover16 && productionId > 0 ? `/api/clippro/productions/${productionId}/dispatch-asset?rel=${encodeURIComponent(path.relative(root, cover16).replace(/\\/g, '/'))}` : '',
      portrait: cover34 && productionId > 0 ? `/api/clippro/productions/${productionId}/dispatch-asset?rel=${encodeURIComponent(path.relative(root, cover34).replace(/\\/g, '/'))}` : '',
    },
    platforms,
  };
}

export function saveDispatchPlatformEdit({ packDir, platformId, patch = {}, backupDir = '', productionId = 0 }) {
  const root = path.resolve(String(packDir || ''));
  if (!root || !fs.existsSync(root)) {
    throw new Error('分发包目录不存在');
  }
  const manifestPath = path.join(root, 'dispatch_manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error('找不到 dispatch_manifest.json');
  }
  const rawManifestText = fs.readFileSync(manifestPath, 'utf8');
  const manifest = JSON.parse(rawManifestText);
  if (!Array.isArray(manifest.platforms)) manifest.platforms = [];

  const pid = String(platformId || '').trim();
  const idx = manifest.platforms.findIndex((p) => String(p?.id || '') === pid);
  if (idx < 0) {
    throw new Error(`该分发包中不存在平台：${pid}`);
  }

  // Save rollback backup outside packDir so user's dispatch folder stays spotless
  if (backupDir) {
    try {
      fs.mkdirSync(backupDir, { recursive: true });
      const safePack = path.basename(root).replace(/[^a-zA-Z0-9\u4e00-\u9fa5_-]+/g, '_').slice(0, 48);
      fs.writeFileSync(path.join(backupDir, `${safePack}_last_manifest.json`), rawManifestText, 'utf8');
    } catch {}
  }

  const cur = manifest.platforms[idx] || {};
  const next = { ...cur };
  if (patch.title !== undefined) next.title = String(patch.title || '').trim();
  if (patch.alt_titles !== undefined) next.alt_titles = normalizeLinesList(patch.alt_titles);
  if (patch.body !== undefined) next.body = String(patch.body || '');
  if (patch.tags !== undefined) next.tags = normalizeTags(patch.tags);
  if (patch.category !== undefined) next.category = String(patch.category || '').trim();
  if (patch.pinned_comment !== undefined) next.pinned_comment = String(patch.pinned_comment || '').trim();
  if (patch.compliance_rules !== undefined) next.compliance_rules = normalizeLinesList(patch.compliance_rules);
  if (patch.publish_settings !== undefined && patch.publish_settings && typeof patch.publish_settings === 'object') {
    next.publish_settings = { ...(cur.publish_settings || {}), ...patch.publish_settings };
  }
  if (patch.post_url !== undefined) next.post_url = String(patch.post_url || '').trim();
  if (patch.published !== undefined) {
    next.published = Boolean(patch.published);
    if (next.published && !next.published_at && !patch.published_at) {
      next.published_at = new Date().toISOString();
    }
  }
  if (patch.published_at !== undefined) next.published_at = String(patch.published_at || '').trim();
  next.updated_at = new Date().toISOString();

  manifest.platforms[idx] = next;
  manifest.updated_at = new Date().toISOString();

  // Atomic write dispatch_manifest.json
  const tmpJson = `${manifestPath}.tmp.${Date.now()}`;
  fs.writeFileSync(tmpJson, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpJson, manifestPath);

  // Sync corresponding platforms/0X_*.md strictly inside packDir/platforms/
  const meta = PLATFORM_META_MAP[pid] || {};
  const mdName = path.basename(String(next.file_name || meta.fileName || `${String(idx + 1).padStart(2, '0')}_${pid}.md`));
  const platformsDir = path.join(root, 'platforms');
  let mdWritten = '';
  if (mdName && mdName.endsWith('.md')) {
    fs.mkdirSync(platformsDir, { recursive: true });
    const mdTarget = path.join(platformsDir, mdName);
    if (isPathInsideDir(root, mdTarget)) {
      const mdTmp = `${mdTarget}.tmp.${Date.now()}`;
      fs.writeFileSync(mdTmp, renderPlatformDispatchMarkdown(next, idx + 1), 'utf8');
      fs.renameSync(mdTmp, mdTarget);
      mdWritten = mdTarget;
    }
  }

  // Build normalized dispatch_platforms summary map for SQLite mirror
  const platformsMap = {};
  for (const pl of manifest.platforms) {
    if (!pl?.id) continue;
    platformsMap[pl.id] = {
      name: pl.name || PLATFORM_META_MAP[pl.id]?.name || pl.id,
      title: pl.title || '',
      ready: true,
      published: Boolean(pl.published),
      post_url: pl.post_url || '',
      published_at: pl.published_at || '',
    };
  }

  return {
    pack: readProductionDispatchPack(root, productionId),
    updated_platform: next,
    md_written: mdWritten,
    platforms_map: platformsMap,
  };
}

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase } from './db.mjs';
import { parseClipInput, getBeijingDateString } from './parser.mjs';
import { listAdapters, getAdapter, runAdapter } from '../adapters/registry.mjs';
import { evaluateScheduleStatus } from './schedule.mjs';
import { resolveRuntimePaths, writeActiveRuntimePointer } from './paths.mjs';
import { compressVideoForCache, computeStorageStatus, enforceStorageGuard } from './video-cache.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '../..');
const DIST_RENDERER = path.join(APP_ROOT, 'dist', 'renderer');
const RUNTIME = resolveRuntimePaths(APP_ROOT);
const DATA_DIR = RUNTIME.dataDir;
const DB_PATH = RUNTIME.dbPath;
const CONFIG_MIRROR_PATH = RUNTIME.configPath;
const MEDIA_DIR = RUNTIME.mediaDir;
const AUTH_DIR = RUNTIME.authDir;
const WORK_DIR = RUNTIME.workDir;
const INBOX_DIR = RUNTIME.inboxDir;
const PROCESSED_DIR = path.join(INBOX_DIR, '_processed');
const FAILED_DIR = path.join(INBOX_DIR, '_failed');

let APP_VERSION = '2.0.0';
try {
  const pkgPath = path.join(APP_ROOT, 'package.json');
  if (fs.existsSync(pkgPath)) APP_VERSION = JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version || APP_VERSION;
} catch {}

function resolveDocPath(localRel, repoRel) {
  const localAbs = path.resolve(APP_ROOT, localRel);
  if (fs.existsSync(localAbs)) return localAbs;
  return path.resolve(APP_ROOT, repoRel);
}

const HOST = process.env.CLIPVAULT_HOST || '127.0.0.1';
const PORT = Number(process.env.CLIPVAULT_PORT || 4688);

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(MEDIA_DIR, { recursive: true });
fs.mkdirSync(AUTH_DIR, { recursive: true });
fs.mkdirSync(INBOX_DIR, { recursive: true });
fs.mkdirSync(PROCESSED_DIR, { recursive: true });
fs.mkdirSync(FAILED_DIR, { recursive: true });
writeActiveRuntimePointer({ app_root: APP_ROOT, data_dir: DATA_DIR, db_path: DB_PATH, config_path: CONFIG_MIRROR_PATH, port: PORT });

const store = createDatabase(DB_PATH, CONFIG_MIRROR_PATH);
const sseClients = new Set();
let liveProgress = {
  active: false,
  current: 0,
  total: 0,
  stage: '',
  current_title: '',
  updated_at: '',
};

function broadcast(eventName, payload) {
  const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try { res.write(frame); } catch { sseClients.delete(res); }
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
};

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function readBody(req, maxBytes = 10 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (c) => {
      total += c.length;
      if (total > maxBytes) { reject(new Error('请求体超过 10MB 限制')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function formatMarkdownExport(items) {
  const lines = [`# ClipVault 短视频知识导出（${getBeijingDateString()}）`, '', `共 ${items.length} 条记录`, ''];
  for (const it of items) {
    lines.push(`## ${it.title}`);
    const meta = [
      `平台：${it.platform}`,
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
    if (it.key_points.length) lines.push('**核心要点**', ...it.key_points.map((x) => `- ${x}`), '');
    if (it.steps.length) lines.push('**实操步骤**', ...it.steps.map((x, i) => `- [${it.checklist_done.includes(i) ? 'x' : ' '}] ${i + 1}. ${x}`), '');
    if (it.resources.length) lines.push('**提及资源**', ...it.resources.map((x) => `- ${x}`), '');
    if (it.user_notes) lines.push('**我的批注**', it.user_notes, '');
    if (it.transcript) lines.push('**逐字稿**', it.transcript, '');
    lines.push('---', '');
  }
  return lines.join('\n');
}

const processing = new Set();
const VALID_EXTS = new Set(['.json', '.md', '.txt']);

function scanInbox() {
  let entries;
  try { entries = fs.readdirSync(INBOX_DIR, { withFileTypes: true }); } catch { return; }
  for (const ent of entries) {
    if (!ent.isFile() || ent.name.startsWith('.') || ent.name.startsWith('_')) continue;
    if (!VALID_EXTS.has(path.extname(ent.name).toLowerCase())) continue;
    const fp = path.join(INBOX_DIR, ent.name);
    if (processing.has(fp)) continue;
    processing.add(fp);
    try {
      const content = fs.readFileSync(fp, 'utf8');
      if (!content.trim()) { processing.delete(fp); continue; }
      const { items } = parseClipInput(content);
      const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
      if (items.length > 0) {
        const res = store.importItems(items, 'inbox', `自动接收：${ent.name}`);
        fs.renameSync(fp, path.join(PROCESSED_DIR, `${stamp}_${ent.name}`));
        broadcast('vault_updated', { reason: 'inbox', filename: ent.name, ...res });
      } else {
        const dest = path.join(FAILED_DIR, `${stamp}_${ent.name}`);
        fs.renameSync(fp, dest);
        fs.writeFileSync(`${dest}.error.txt`, '未能解析出有效视频条目', 'utf8');
      }
    } catch (err) {
      try {
        const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
        const dest = path.join(FAILED_DIR, `${stamp}_${ent.name}`);
        if (fs.existsSync(fp)) fs.renameSync(fp, dest);
        fs.writeFileSync(`${dest}.error.txt`, String(err?.message || err), 'utf8');
      } catch {}
    } finally {
      processing.delete(fp);
    }
  }
}

const inboxTimer = setInterval(scanInbox, 2500);
inboxTimer.unref?.();

let watcher = null;
try { watcher = fs.watch(INBOX_DIR, () => setTimeout(scanInbox, 350)); } catch {}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || `${HOST}:${PORT}`}`);
  const pathname = urlObj.pathname;
  const method = req.method || 'GET';

  try {
    if (method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, {
        ok: true,
        service: 'clipvault',
        version: APP_VERSION,
        port: PORT,
        app_root: APP_ROOT,
        data_dir: DATA_DIR,
        data_dir_resolved_via: RUNTIME.resolvedVia,
        db_path: DB_PATH,
        config_path: CONFIG_MIRROR_PATH,
        catalog_index_path: store.catalogIndexPath,
        style_memory_path: store.styleMemoryMirrorPath,
        inbox_dir: INBOX_DIR,
        media_dir: MEDIA_DIR,
        pipeline_cli: path.join(__dirname, 'pipeline.mjs'),
        doctor_cli: path.join(__dirname, 'doctor.mjs'),
        search_cli: path.join(__dirname, 'search-cli.mjs'),
        mcp_server: path.resolve(APP_ROOT, 'src', 'mcp', 'mcp-server.mjs'),
        agent_bootstrap_path: resolveDocPath('docs/AGENT_BOOTSTRAP.md', '../AGENT_BOOTSTRAP.md'),
        agent_operations_path: resolveDocPath('docs/AGENT_OPERATIONS.md', '../docs/AGENT_OPERATIONS.md'),
        editorial_spec_path: resolveDocPath('docs/CARD_EDITORIAL_SPEC.md', '../docs/CARD_EDITORIAL_SPEC.md'),
        adapter_spec_path: path.resolve(__dirname, '../adapters/ADAPTER_SPEC.md'),
      });
    }

    if (method === 'GET' && pathname === '/api/progress') {
      return sendJson(res, 200, liveProgress);
    }
    if (method === 'POST' && pathname === '/api/progress') {
      const body = JSON.parse((await readBody(req)) || '{}');
      liveProgress = {
        active: Boolean(body.active),
        current: Number(body.current || 0),
        total: Number(body.total || 0),
        stage: String(body.stage || '').slice(0, 60),
        current_title: String(body.current_title || '').slice(0, 80),
        updated_at: new Date().toISOString(),
      };
      broadcast('penetration_progress', liveProgress);
      return sendJson(res, 200, liveProgress);
    }

    if (method === 'GET' && pathname === '/api/style-memory') {
      return sendJson(res, 200, { ...store.getStyleMemory(), path: store.styleMemoryMirrorPath });
    }
    if (method === 'POST' && pathname === '/api/style-memory/rules') {
      const body = JSON.parse((await readBody(req)) || '{}');
      return sendJson(res, 200, store.addStyleRule(body.rule || ''));
    }
    if (method === 'POST' && pathname === '/api/style-memory/clear') {
      return sendJson(res, 200, store.clearStyleMemory());
    }
    const delRuleMatch = pathname.match(/^\/api\/style-memory\/rules\/(\d+)$/);
    if (method === 'DELETE' && delRuleMatch) {
      return sendJson(res, 200, store.deleteStyleRule(Number(delRuleMatch[1])));
    }
    const delExMatch = pathname.match(/^\/api\/style-memory\/examples\/(\d+)$/);
    if (method === 'DELETE' && delExMatch) {
      return sendJson(res, 200, store.deleteStyleExample(Number(delExMatch[1])));
    }

    if (method === 'GET' && pathname === '/api/catalog-index') {
      store.syncCatalogIndex();
      return sendJson(res, 200, {
        path: store.catalogIndexPath,
        search_cli: path.join(__dirname, 'search-cli.mjs'),
        mcp_server: path.resolve(APP_ROOT, 'src', 'mcp', 'mcp-server.mjs'),
      });
    }

    if (method === 'GET' && pathname === '/api/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);
      if (liveProgress.active) {
        res.write(`event: penetration_progress\ndata: ${JSON.stringify(liveProgress)}\n\n`);
      }
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      return;
    }

    // Serve local keyframe images & optional saved MP4 videos safely (with HTTP Range for instant seeking!)
    if (method === 'GET' && pathname.startsWith('/api/media/')) {
      const rel = decodeURIComponent(pathname.slice('/api/media/'.length)).replace(/^\/+/, '');
      const resolved = path.resolve(MEDIA_DIR, rel);
      if (!resolved.startsWith(MEDIA_DIR) || !fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
        return sendJson(res, 404, { error: '媒体文件不存在' });
      }
      const stat = fs.statSync(resolved);
      const mime = MIME[path.extname(resolved).toLowerCase()] || 'application/octet-stream';
      const range = req.headers.range;
      if (range && stat.size > 0) {
        const match = range.match(/bytes=(\d+)-(\d*)/);
        if (match) {
          const start = Math.min(Number(match[1]), stat.size - 1);
          const end = match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
          res.writeHead(206, {
            'Content-Range': `bytes ${start}-${end}/${stat.size}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': end - start + 1,
            'Content-Type': mime,
            'Cache-Control': 'public, max-age=3600',
          });
          fs.createReadStream(resolved, { start, end }).pipe(res);
          return;
        }
      }
      res.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': stat.size,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'public, max-age=3600',
      });
      fs.createReadStream(resolved).pipe(res);
      return;
    }

    // Master preferences config (read by UI & external Agents)
    if (method === 'GET' && pathname === '/api/config') {
      return sendJson(res, 200, store.getConfig());
    }
    if (method === 'PUT' && pathname === '/api/config') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const saved = store.saveConfig(body);
      broadcast('config_updated', saved);
      return sendJson(res, 200, saved);
    }

    // Schedule status & catch-up check
    if (method === 'GET' && pathname === '/api/schedule') {
      return sendJson(res, 200, evaluateScheduleStatus(store));
    }

    // Penetration run reports
    if (method === 'GET' && pathname === '/api/runs') {
      return sendJson(res, 200, { runs: store.listPenetrationRuns(20) });
    }
    if (method === 'POST' && pathname === '/api/runs') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const id = store.recordPenetrationRun(body, 0);
      broadcast('vault_updated', { reason: 'run_recorded', run_id: id });
      return sendJson(res, 200, { ok: true, id });
    }

    if (method === 'GET' && pathname === '/api/adapters') {
      const accounts = new Map(store.getPlatforms().map((p) => [p.platform, p]));
      const adapters = listAdapters().map((ad) => {
        const authFile = path.join(AUTH_DIR, `${ad.id}_cookies.json`);
        const hasAuthFile = fs.existsSync(authFile) && fs.statSync(authFile).size > 20;
        const acc = accounts.get(ad.id);
        return {
          id: ad.id,
          name: ad.name || ad.id,
          short: ad.short || ad.name || ad.id,
          description: ad.description || '',
          scopes: ad.scopes || ['favorite', 'like'],
          login_url: ad.login_url || '',
          auth_file_exists: hasAuthFile,
          connected: Boolean(acc?.connected || hasAuthFile),
          account_label: acc?.account_label || (hasAuthFile ? '已保存登录态' : ''),
          last_sync_at: acc?.last_sync_at || '',
          last_sync_status: acc?.last_sync_status || 'idle',
          last_sync_message: acc?.last_sync_message || '',
        };
      });
      return sendJson(res, 200, {
        adapters,
        adapter_spec_path: path.resolve(__dirname, '../adapters/ADAPTER_SPEC.md'),
      });
    }

    const markConnMatch = pathname.match(/^\/api\/adapters\/([a-z0-9_-]{2,24})\/mark-connected$/);
    if (method === 'POST' && markConnMatch) {
      const platformId = markConnMatch[1];
      const ad = getAdapter(platformId);
      const body = JSON.parse((await readBody(req)) || '{}');
      const connected = body.connected !== false;
      store.updatePlatformAccount(platformId, {
        display_name: ad?.name || platformId,
        connected,
        account_label: String(body.account_label || (connected ? `${ad?.short || platformId}已登录` : '')),
        last_sync_status: connected ? 'connected' : 'auth_expired',
        last_sync_message: String(body.message || (connected ? '已保存登录态' : '未登录')),
      });
      broadcast('vault_updated', { reason: 'adapter_login', platform: platformId, connected });
      return sendJson(res, 200, { ok: true, platform: platformId, connected });
    }

    const adapterActionMatch = pathname.match(/^\/api\/adapters\/([a-z0-9_-]{2,24})\/(check-auth|login)$/);
    if (method === 'POST' && adapterActionMatch) {
      const [, platformId, action] = adapterActionMatch;
      const ad = getAdapter(platformId);
      if (!ad) return sendJson(res, 404, { ok: false, error: `未找到平台 "${platformId}" 的适配器` });
      const authFile = path.join(AUTH_DIR, `${platformId}_cookies.json`);
      const timeoutMs = action === 'login' ? 210_000 : 45_000;
      const result = await runAdapter(platformId, ['--action', action, '--auth-file', authFile], timeoutMs);
      const connected = Boolean(result.ok && result.connected !== false);
      store.updatePlatformAccount(platformId, {
        display_name: ad.name || platformId,
        connected,
        account_label: result.account_label || (connected ? `${ad.short || ad.name}已登录` : ''),
        last_sync_status: connected ? 'connected' : (result.status || 'auth_expired'),
        last_sync_message: result.reason || (connected ? '登录态验证通过' : '登录态失效'),
      });
      broadcast('vault_updated', { reason: `adapter_${action}`, platform: platformId, connected });
      return sendJson(res, 200, { ...result, platform: platformId, connected });
    }

    if (method === 'GET' && pathname === '/api/integration') {
      const cfg = store.getConfig();
      const platLabel = cfg.platforms.join(' / ');
      const scopeLabel = cfg.scopes.map((s) => (s === 'favorite' ? '收藏' : '喜爱')).join(' + ');
      const storageMaxGb = cfg.storage?.max_limit_gb || 10;
      const pipelinePath = path.join(__dirname, 'pipeline.mjs');
      const doctorPath = path.join(__dirname, 'doctor.mjs');
      const mcpPath = path.resolve(APP_ROOT, 'src', 'mcp', 'mcp-server.mjs');
      const agentBootstrapPath = resolveDocPath('docs/AGENT_BOOTSTRAP.md', '../AGENT_BOOTSTRAP.md');
      const agentOperationsPath = resolveDocPath('docs/AGENT_OPERATIONS.md', '../docs/AGENT_OPERATIONS.md');
      const editorialSpecPath = resolveDocPath('docs/CARD_EDITORIAL_SPEC.md', '../docs/CARD_EDITORIAL_SPEC.md');
      const adapterSpecPath = path.resolve(__dirname, '../adapters/ADAPTER_SPEC.md');
      return sendJson(res, 200, {
        config_path: CONFIG_MIRROR_PATH,
        inbox_dir: INBOX_DIR,
        media_dir: MEDIA_DIR,
        catalog_index_path: store.catalogIndexPath,
        style_memory_path: store.styleMemoryMirrorPath,
        pipeline_cli: pipelinePath,
        search_cli: path.join(__dirname, 'search-cli.mjs'),
        mcp_server: mcpPath,
        agent_bootstrap_path: agentBootstrapPath,
        agent_operations_path: agentOperationsPath,
        editorial_spec_path: editorialSpecPath,
        adapter_spec_path: adapterSpecPath,
        cli_command: `node "${pipelinePath}" plan && node "${pipelinePath}" prepare && node "${pipelinePath}" commit "<summaries.json>"`,
        api_endpoint: `http://${HOST}:${PORT}/api/import`,
        agent_prompt: `你是主人 ClipVault 2.0 本地短视频知识库的全权专属管家（日常穿透、保证新视频全部可播、重点博主追更、配置与存储上限调整、漏片补穿全部由你负责；对主人永远用自然大白话，严禁吐出 JSON/SQLite/CLI/sec_uid 等技术词）。\n\n请严格按以下步骤干活（详细规范见 ${agentBootstrapPath} 与 ${agentOperationsPath}）：\n1. 先自检：node "${doctorPath}" --json（如有未装依赖自动装好；若未登录抖音则提醒主人扫码一次）。\n2. 生成计划：node "${pipelinePath}" plan（当前配置：平台 ${platLabel}，范围 ${scopeLabel}，首次优选 Top ${cfg.initial_top_n}，之后新增全量穿透；同时自动检查「重点关注博主」：近 1 年内 15 个历史精品由你结合主人记忆挑选 + 最近 48 小时新作全收；如果发现有博主缺主页链接或拿不准偏好，立刻用大白话问主人，严禁默默跳过）。\n3. 执行穿透与本地可播压制：node "${pipelinePath}" prepare --ids <video_key列表>（引擎已默认开启 H.264 视觉无损精压缓存与 ${storageMaxGb}G 存储守护，自动抓取视频/图文/长文/高赞热评，并确保每条新视频都在放映室里直接秒播，切勿清空 local_video_path）。\n4. 严格按排版规范（${editorialSpecPath}）并对齐主人风格记忆（${store.styleMemoryMirrorPath}）产出 summaries.json：\n   - 卡片正面：8~18 字干净标题 + ≤2 行记忆钩子 + 自然人话分类 + 精选关键帧封面 cover_frame_index；\n   - 2.0 放映室同步必备：每条 key_points 开头务必带真实 [MM:SS] 时间码（从逐字稿/关键帧取，绝不编造），这样播放视频时进度条重点节点与右侧高亮才能精准联动；\n   - 抽屉完整信息：步骤 steps、工具 resources、避坑 pitfalls、评论区精华 comment_highlights、大白话补充 plain_explainer。\n5. 提交入库并汇报：node "${pipelinePath}" commit "<summaries.json>"，用简短人话汇报「成功穿透条数、L4/L3/L2/L1 等级、本地可播放条数、当前总占用空间」，并提醒主人把当前对话置顶、以后查收藏/加博主/缓存旧视频/改定时或空间上限直接对你开口就行。\n\n全权维护指令：creators / follow / unfollow / config / cache-video / storage（也可通过 12 工具 MCP Server：${mcpPath} 直接操作）。`,
      });
    }

    if (method === 'GET' && pathname === '/api/creators') {
      return sendJson(res, 200, { creators: store.listFollowedCreators() });
    }
    if (method === 'POST' && pathname === '/api/creators') {
      const body = JSON.parse((await readBody(req)) || '{}');
      let payload = { ...body };
      const platformId = String(body.platform || 'douyin').trim().toLowerCase();
      // If user pasted a creator URL (or sec_uid without nickname) and requested resolve, probe live profile cleanly
      if (body.resolve && (body.profile_url || body.sec_uid)) {
        const authFile = path.join(AUTH_DIR, `${platformId}_cookies.json`);
        const args = ['--action', 'creator-catalog', '--auth-file', authFile, '--max-items', '5', '--max-scrolls', '1'];
        if (body.profile_url) args.push('--creator-url', String(body.profile_url));
        if (body.sec_uid) args.push('--sec-uid', String(body.sec_uid));
        const probe = await runAdapter(platformId, args, 75_000);
        if (probe.creator && (probe.creator.nickname || probe.creator.sec_uid)) {
          payload = {
            ...payload,
            sec_uid: probe.creator.sec_uid || payload.sec_uid,
            nickname: probe.creator.nickname || payload.nickname,
            avatar_url: probe.creator.avatar_url || payload.avatar_url,
            profile_url: probe.creator.profile_url || payload.profile_url,
            signature: probe.creator.signature || payload.signature,
            follower_count: probe.creator.follower_count || payload.follower_count,
          };
        }
      }
      const created = store.upsertFollowedCreator(payload);
      if (!created) return sendJson(res, 400, { ok: false, error: '请提供博主名称或抖音主页链接' });
      broadcast('vault_updated', { reason: 'creator_added', creator_id: created.id });
      return sendJson(res, 200, { ok: true, creator: created });
    }
    const creatorDelMatch = pathname.match(/^\/api\/creators\/(\d+)$/);
    if (method === 'DELETE' && creatorDelMatch) {
      const ok = store.removeFollowedCreator(Number(creatorDelMatch[1]));
      if (ok) broadcast('vault_updated', { reason: 'creator_removed' });
      return ok ? sendJson(res, 200, { ok: true }) : sendJson(res, 404, { error: '博主不存在' });
    }
    if (method === 'GET' && pathname === '/api/creator-zone') {
      const filters = Object.fromEntries(urlObj.searchParams.entries());
      return sendJson(res, 200, store.listCreatorZoneItems(filters));
    }

    if (method === 'GET' && pathname === '/api/stats') {
      return sendJson(res, 200, store.getStats());
    }

    if (method === 'GET' && pathname === '/api/items') {
      const filters = Object.fromEntries(urlObj.searchParams.entries());
      const items = store.listItems(filters);
      let globalMatchCount = items.length;
      if (filters.q && String(filters.q).trim()) {
        const hasExtraFilter =
          (filters.status && filters.status !== 'all') ||
          (filters.platform && filters.platform !== 'all') ||
          (filters.source_list && filters.source_list !== 'all') ||
          (filters.penetration_level && filters.penetration_level !== 'all') ||
          (filters.category && filters.category !== 'all') ||
          (filters.content_type && filters.content_type !== 'all') ||
          (filters.author && filters.author !== 'all') ||
          (filters.tag && filters.tag !== 'all') ||
          Boolean(filters.day) ||
          (filters.date_range && filters.date_range !== 'all') ||
          (filters.min_rating && filters.min_rating !== '0') ||
          filters.hide_ads === '1' ||
          filters.hide_ads === 'true';
        if (hasExtraFilter) {
          globalMatchCount = store.listItems({ status: 'all', q: filters.q }).length;
        }
      }
      return sendJson(res, 200, { items, total: items.length, global_match_count: globalMatchCount });
    }

    if (method === 'GET' && pathname === '/api/export/markdown') {
      const filters = Object.fromEntries(urlObj.searchParams.entries());
      const md = formatMarkdownExport(store.listItems(filters));
      res.writeHead(200, {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': `attachment; filename="clipvault-${getBeijingDateString()}.md"`,
      });
      res.end(md);
      return;
    }

    if (method === 'POST' && pathname === '/api/import/preview') {
      const raw = await readBody(req);
      let input = raw;
      if ((req.headers['content-type'] || '').includes('application/json')) {
        const j = JSON.parse(raw || '{}');
        input = j.items || j.text || j;
      }
      const { items, warnings } = parseClipInput(input);
      return sendJson(res, 200, { ...store.previewImport(items), warnings });
    }

    if (method === 'POST' && pathname === '/api/import') {
      const raw = await readBody(req);
      let input = raw;
      let source = 'agent';
      let summary = '';
      if ((req.headers['content-type'] || '').includes('application/json')) {
        const j = JSON.parse(raw || '{}');
        source = String(j.source || 'agent').slice(0, 32);
        summary = String(j.summary || '').slice(0, 120);
        input = j.items || j.text || j;
      }
      const { items, warnings } = parseClipInput(input);
      if (!items.length) return sendJson(res, 400, { ok: false, error: '未解析出有效视频条目', warnings });
      const result = store.importItems(items, source, summary || `通过 ${source} 自动同步`);
      broadcast('vault_updated', { reason: source, ...result });
      return sendJson(res, 200, { ok: true, ...result, warnings });
    }

    if (method === 'POST' && pathname === '/api/notify') {
      const raw = await readBody(req);
      let payload = { reason: 'agent-auto' };
      try { payload = JSON.parse(raw || '{}'); } catch {}
      broadcast('vault_updated', payload);
      return sendJson(res, 200, { ok: true });
    }

    if (method === 'POST' && pathname === '/api/demo/load') {
      const result = store.loadDemoData();
      broadcast('vault_updated', { reason: 'demo_load', ...result });
      return sendJson(res, 200, { ok: true, ...result });
    }

    if (method === 'POST' && pathname === '/api/demo/clear') {
      const result = store.clearDemoData();
      broadcast('vault_updated', { reason: 'demo_clear', ...result });
      return sendJson(res, 200, { ok: true, ...result });
    }

    // Storage footprint (App + Cached Videos + Knowledge DB) & Threshold Guard APIs
    if (method === 'GET' && pathname === '/api/storage') {
      return sendJson(res, 200, computeStorageStatus({ appRoot: APP_ROOT, dataDir: DATA_DIR, mediaDir: MEDIA_DIR, store }));
    }
    if (method === 'POST' && pathname === '/api/storage/ack-alert') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const threshold = Number(body.threshold_gb || 0);
      if (threshold > 0) store.setSetting('storage_last_notified_gb', String(threshold));
      return sendJson(res, 200, computeStorageStatus({ appRoot: APP_ROOT, dataDir: DATA_DIR, mediaDir: MEDIA_DIR, store }));
    }
    if (method === 'POST' && pathname === '/api/storage/prune') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const clearAll = Boolean(body.clear_all_videos);
      const resPrune = enforceStorageGuard({
        appRoot: APP_ROOT,
        dataDir: DATA_DIR,
        mediaDir: MEDIA_DIR,
        store,
        clearAll,
      });
      if (resPrune.pruned_count > 0) {
        broadcast('vault_updated', { reason: 'storage_pruned', pruned_count: resPrune.pruned_count });
      }
      return sendJson(res, 200, { ok: true, ...resPrune });
    }

    const cacheVidMatch = pathname.match(/^\/api\/items\/(\d+)\/cache-video$/);
    if (method === 'POST' && cacheVidMatch) {
      const id = Number(cacheVidMatch[1]);
      const item = store.getItemById(id);
      if (!item) return sendJson(res, 404, { ok: false, error: '视频条目不存在' });

      if (item.local_video_path) {
        const rel = String(item.local_video_path).replace(/^\/api\/media\//, '').replace(/^\/+/, '');
        const abs = path.resolve(MEDIA_DIR, rel);
        if (abs.startsWith(path.resolve(MEDIA_DIR)) && fs.existsSync(abs) && fs.statSync(abs).size > 10_000) {
          return sendJson(res, 200, {
            ok: true,
            already_cached: true,
            item,
            storage: computeStorageStatus({ appRoot: APP_ROOT, dataDir: DATA_DIR, mediaDir: MEDIA_DIR, store }),
          });
        }
      }

      const platformId = String(item.platform || 'douyin').toLowerCase();
      const ad = getAdapter(platformId);
      if (!ad) return sendJson(res, 400, { ok: false, error: `未找到平台「${platformId}」的视频适配器` });

      const authFile = path.join(AUTH_DIR, `${platformId}_cookies.json`);
      const vidFromKey = String(item.video_key || '').includes(':') ? String(item.video_key).split(':').slice(1).join(':') : '';
      const vidFromUrl = (String(item.url || '').match(/\/(?:video|note|slides)\/(\d+)/) || [])[1] || '';
      const videoId = /^\d{8,}$/.test(vidFromKey) ? vidFromKey : vidFromUrl;
      if (!videoId && !item.url) {
        return sendJson(res, 400, { ok: false, error: '该条目缺少原视频链接或编号，无法拉取' });
      }

      const safeFolder = String(item.video_key || `item_${id}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
      const tmpDir = path.join(WORK_DIR, 'tmp_videos');
      fs.mkdirSync(tmpDir, { recursive: true });
      const tmpMp4 = path.join(tmpDir, `cache_${id}_${Date.now()}.mp4`);
      const tmpMeta = path.join(tmpDir, `cache_${id}_${Date.now()}_meta.json`);
      const dlArgs = [
        '--action', 'download',
        '--auth-file', authFile,
        '--video-id', videoId,
        '--url', item.url || '',
        '--out', tmpMp4,
        '--out-meta', tmpMeta,
        '--no-comments',
      ];

      try {
        const dlRes = await runAdapter(platformId, dlArgs, 130_000);
        if (!dlRes.ok) {
          return sendJson(res, 502, { ok: false, error: dlRes.reason || dlRes.error || '拉取原视频失败（可能已删除、私密或登录过期）' });
        }
        if (dlRes.media_kind === 'article' || dlRes.media_kind === 'image_note' || !fs.existsSync(tmpMp4)) {
          return sendJson(res, 422, { ok: false, error: '该条目为图文/长文笔记，没有独立视频流，可直接在左侧翻看高清图文帧' });
        }

        const cfg = store.getConfig();
        const preset = cfg.storage?.video_codec_preset && cfg.storage.video_codec_preset !== 'off'
          ? cfg.storage.video_codec_preset
          : 'h264_balanced';
        const destAbs = path.join(MEDIA_DIR, safeFolder, 'video.mp4');
        const comp = await compressVideoForCache(tmpMp4, destAbs, preset);
        if (!comp.ok) {
          return sendJson(res, 500, { ok: false, error: comp.error || '视频视觉无损压制失败' });
        }

        const relUrl = `/api/media/${safeFolder}/video.mp4`;
        const updatedItem = store.setLocalVideoPath(id, relUrl);
        const guard = enforceStorageGuard({
          appRoot: APP_ROOT,
          dataDir: DATA_DIR,
          mediaDir: MEDIA_DIR,
          store,
          protectVideoKeys: [item.video_key],
        });
        broadcast('vault_updated', { reason: 'video_cached', id, touched_ids: [id] });
        return sendJson(res, 200, {
          ok: true,
          already_cached: false,
          item: updatedItem,
          compression: comp,
          pruned_count: guard.pruned_count,
          storage: guard.storage,
        });
      } finally {
        try { if (fs.existsSync(tmpMp4)) fs.unlinkSync(tmpMp4); } catch {}
        try { if (fs.existsSync(tmpMeta)) fs.unlinkSync(tmpMeta); } catch {}
      }
    }

    const itemMatch = pathname.match(/^\/api\/items\/(\d+)$/);
    if (itemMatch) {
      const id = Number(itemMatch[1]);
      if (method === 'GET') {
        const it = store.getItemById(id);
        return it ? sendJson(res, 200, it) : sendJson(res, 404, { error: '条目不存在' });
      }
      if (method === 'PATCH') {
        const patch = JSON.parse((await readBody(req)) || '{}');
        const upd = store.updateItem(id, patch);
        return upd ? sendJson(res, 200, upd) : sendJson(res, 404, { error: '条目不存在' });
      }
      if (method === 'DELETE') {
        return store.deleteItem(id) ? sendJson(res, 200, { ok: true }) : sendJson(res, 404, { error: '条目不存在' });
      }
    }

    if (method === 'POST' && pathname === '/api/shutdown') {
      sendJson(res, 200, { ok: true });
      setTimeout(shutdown, 100);
      return;
    }

    if (method === 'GET' && fs.existsSync(DIST_RENDERER)) {
      const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
      const resolved = path.resolve(DIST_RENDERER, rel);
      const target = resolved.startsWith(DIST_RENDERER) && fs.existsSync(resolved) && fs.statSync(resolved).isFile()
        ? resolved
        : path.join(DIST_RENDERER, 'index.html');
      if (fs.existsSync(target)) {
        res.writeHead(200, { 'Content-Type': MIME[path.extname(target).toLowerCase()] || 'application/octet-stream' });
        fs.createReadStream(target).pipe(res);
        return;
      }
    }

    sendJson(res, 404, { error: 'Not Found' });
  } catch (err) {
    sendJson(res, 500, { error: String(err?.message || err) });
  }
});

function shutdown() {
  clearInterval(inboxTimer);
  try { watcher?.close(); } catch {}
  for (const res of sseClients) { try { res.end(); } catch {} }
  server.close(() => { try { store.close(); } catch {} process.exit(0); });
  setTimeout(() => process.exit(0), 1500).unref?.();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

server.listen(PORT, HOST, () => {
  console.log(`[ClipVault] API listening on http://${HOST}:${PORT}`);
  scanInbox();
});

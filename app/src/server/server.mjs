import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase } from './db.mjs';
import { parseClipInput, getBeijingDateString } from './parser.mjs';
import { listAdapters, getAdapter, runAdapter } from '../adapters/registry.mjs';
import { evaluateScheduleStatus } from './schedule.mjs';
import { resolveRuntimePaths, writeActiveRuntimePointer } from './paths.mjs';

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
const INBOX_DIR = RUNTIME.inboxDir;
const PROCESSED_DIR = path.join(INBOX_DIR, '_processed');
const FAILED_DIR = path.join(INBOX_DIR, '_failed');

let APP_VERSION = '1.0.1';
try {
  const pkgPath = path.join(APP_ROOT, 'package.json');
  if (fs.existsSync(pkgPath)) APP_VERSION = JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version || APP_VERSION;
} catch {}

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
      const pipelinePath = path.join(__dirname, 'pipeline.mjs');
      const localSpec = path.join(APP_ROOT, 'docs', 'CARD_EDITORIAL_SPEC.md');
      const editorialSpecPath = fs.existsSync(localSpec) ? localSpec : path.resolve(APP_ROOT, '../docs/CARD_EDITORIAL_SPEC.md');
      const adapterSpecPath = path.resolve(__dirname, '../adapters/ADAPTER_SPEC.md');
      return sendJson(res, 200, {
        config_path: CONFIG_MIRROR_PATH,
        inbox_dir: INBOX_DIR,
        media_dir: MEDIA_DIR,
        catalog_index_path: store.catalogIndexPath,
        style_memory_path: store.styleMemoryMirrorPath,
        pipeline_cli: pipelinePath,
        search_cli: path.join(__dirname, 'search-cli.mjs'),
        mcp_server: path.resolve(APP_ROOT, 'src', 'mcp', 'mcp-server.mjs'),
        editorial_spec_path: editorialSpecPath,
        adapter_spec_path: adapterSpecPath,
        cli_command: `node "${pipelinePath}" plan && node "${pipelinePath}" prepare && node "${pipelinePath}" commit "<summaries.json>"`,
        api_endpoint: `http://${HOST}:${PORT}/api/import`,
        agent_prompt: `请按 ClipVault 标准化 3 步穿透流执行本次整理：\n1. 先运行自检：node "${path.join(__dirname, 'doctor.mjs')}" --json\n2. 生成候选计划：node "${pipelinePath}" plan（将读取主人配置：平台 ${platLabel}，范围 ${scopeLabel}，首次优选 Top ${cfg.initial_top_n} 条，后续仅穿透新增）。如你有关于主人的长期记忆，请结合记忆从候选清单中挑出最契合主人的条目 ID；否则使用默认客观分 Top ${cfg.initial_top_n}。\n3. 执行本地穿透：node "${pipelinePath}" prepare --ids <id1,id2,...>\n4. 严格按精确分体裁规范（${editorialSpecPath}）并参考主人手改风格记忆（${store.styleMemoryMirrorPath}）产出 summaries.json（外层死锁 8~18 字标题 + ≤2 行记忆钩子；抽屉按体裁补齐步骤与前提避坑 pitfalls，并在 plain_explainer 放宽做通俗补充避免看不懂），最后执行：node "${pipelinePath}" commit "<summaries.json>"，汇报穿透成功数与 L4/L3/L2/L1 等级分布。\n日常查库问答：直接读目录索引 ${store.catalogIndexPath} 或运行 node "${path.join(__dirname, 'search-cli.mjs')}" search "<关键词>"。`,
      });
    }

    if (method === 'GET' && pathname === '/api/stats') {
      return sendJson(res, 200, store.getStats());
    }

    if (method === 'GET' && pathname === '/api/items') {
      const filters = Object.fromEntries(urlObj.searchParams.entries());
      const items = store.listItems(filters);
      return sendJson(res, 200, { items, total: items.length });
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

import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { resolvePythonBin } from '../paths.mjs';

function resolveClipProRepoDir(appRoot) {
  const candidates = [
    process.env.CLIPPRO_REPO_DIR || '',
    path.resolve(appRoot, '..', '..', 'ClipPro'),
    path.resolve(appRoot, '..', 'ClipPro'),
  ].filter(Boolean);
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'plugins-lock.json'))) return dir;
  }
  return candidates[0] || '';
}

function resolveToolkitPython(clipproDir) {
  const venvPy = path.join(clipproDir, 'venv', 'Scripts', 'python.exe');
  if (fs.existsSync(venvPy)) return { bin: venvPy, prefixArgs: [], isolated: true };
  const sys = resolvePythonBin();
  return { bin: sys.bin, prefixArgs: sys.prefixArgs || [], isolated: false };
}

function runToolkitCommand({ clipproDir, clipproRepoDir, args, timeoutMs = 120000 }) {
  const toolkitPy = path.join(clipproRepoDir, 'tools', 'clippro_toolkit.py');
  if (!fs.existsSync(toolkitPy)) {
    return Promise.reject(new Error(`未找到 ClipPro 工具脚本：${toolkitPy}`));
  }
  const py = resolveToolkitPython(clipproDir);
  return new Promise((resolve, reject) => {
    execFile(
      py.bin,
      [...py.prefixArgs, toolkitPy, ...args],
      {
        timeout: timeoutMs,
        maxBuffer: 16 * 1024 * 1024,
        windowsHide: true,
        env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
      },
      (err, stdout, stderr) => {
        const lines = String(stdout || '')
          .trim()
          .split(/\r?\n/)
          .filter(Boolean);
        const lastLine = lines[lines.length - 1] || '';
        try {
          const parsed = JSON.parse(lastLine);
          if (parsed && typeof parsed === 'object') {
            if (parsed.ok === false) return reject(new Error(parsed.error || '工具执行失败'));
            return resolve(parsed);
          }
        } catch {}
        if (err) {
          return reject(new Error(String(stderr || err.message || '工具执行异常').slice(0, 600)));
        }
        return reject(new Error(`工具输出非 JSON：${lastLine.slice(0, 240)}`));
      }
    );
  });
}

function readRawBody(req, maxBytes = 64 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('上传文件超过 64MB 上限'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function hardLinkOrCopy(src, dst) {
  if (!src || !fs.existsSync(src)) return false;
  try {
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    if (fs.existsSync(dst)) return true;
    try {
      fs.linkSync(src, dst);
      return true;
    } catch {
      fs.copyFileSync(src, dst);
      return true;
    }
  } catch {
    return false;
  }
}

function resolveMediaAbs(mediaDir, rawPath) {
  const s = String(rawPath || '').trim();
  if (!s) return '';
  if (s.startsWith('/api/media/')) {
    const rel = decodeURIComponent(s.slice('/api/media/'.length)).replace(/^\/+/, '');
    const abs = path.resolve(mediaDir, rel);
    return fs.existsSync(abs) ? abs : '';
  }
  if (path.isAbsolute(s) && fs.existsSync(s)) return s;
  const relAbs = path.resolve(mediaDir, s);
  return fs.existsSync(relAbs) ? relAbs : '';
}

function buildSrtFromVideo(video) {
  const raw = String(video.transcript || '').trim();
  const lines = raw
    ? raw.replace(/\r\n/g, '\n').split(/(?<=[。！？；!?;])\s*|\n+/)
    : (Array.isArray(video.key_points) ? video.key_points : []);
  const cleaned = lines.map((s) => String(s || '').trim()).filter((s) => s.length >= 2).slice(0, 90);
  if (!cleaned.length) cleaned.push(video.tldr || video.title || '字幕');
  const fmt = (sec) => {
    const ms = Math.max(0, Math.round(sec * 1000));
    const h = Math.floor(ms / 3600000);
    const m = Math.floor((ms % 3600000) / 60000);
    const s = Math.floor((ms % 60000) / 1000);
    const r = ms % 1000;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(r).padStart(3, '0')}`;
  };
  let cursor = 0;
  const out = [];
  cleaned.forEach((rawLine, idx) => {
    let line = rawLine;
    const m = line.match(/^\[?(\d{1,2}):(\d{2})\]?\s*(.+)$/);
    if (m) {
      cursor = Number(m[1]) * 60 + Number(m[2]);
      line = m[3].trim();
    }
    const dur = Math.max(1.5, Math.min(6.0, line.length * 0.22));
    out.push(`${idx + 1}\n${fmt(cursor)} --> ${fmt(cursor + dur)}\n${line}\n`);
    cursor += dur + 0.08;
  });
  return out.join('\n');
}

function findFreePort(startPort = 4317) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', () => {
      const srv2 = net.createServer();
      srv2.unref();
      srv2.listen(0, '127.0.0.1', () => {
        const port = srv2.address().port;
        srv2.close(() => resolve(port));
      });
    });
    srv.listen(startPort, '127.0.0.1', () => {
      const port = srv.address().port;
      srv.close(() => resolve(port));
    });
  });
}

function waitPortReady(port, timeoutMs = 12000) {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve) => {
    const attempt = () => {
      const sock = net.connect(port, '127.0.0.1');
      sock.once('connect', () => {
        sock.destroy();
        resolve(true);
      });
      sock.once('error', () => {
        sock.destroy();
        if (Date.now() >= deadline) resolve(false);
        else setTimeout(attempt, 220);
      });
    };
    attempt();
  });
}

export function createClipProAssetsRoutes(opts = {}) {
  const APP_ROOT = opts.APP_ROOT || '';
  const MEDIA_DIR = opts.MEDIA_DIR || '';
  const CLIPPRO_DIR = opts.CLIPPRO_DIR || '';
  const CLIPPRO_PLUGINS_DIR = opts.CLIPPRO_PLUGINS_DIR || (CLIPPRO_DIR ? path.join(CLIPPRO_DIR, 'plugins') : '');
  const CLIPPRO_TEMPLATES_DIR = opts.CLIPPRO_TEMPLATES_DIR || (CLIPPRO_DIR ? path.join(CLIPPRO_DIR, 'templates') : '');
  const CLIPPRO_PROJECTS_DIR = opts.CLIPPRO_PROJECTS_DIR || (CLIPPRO_DIR ? path.join(CLIPPRO_DIR, 'projects') : '');
  const CLIPPRO_REPO_DIR = resolveClipProRepoDir(APP_ROOT);

  let cachedPopostCatalog = null;
  let cachedPopostAt = 0;
  let cachedPluginsProbe = null;
  let cachedPluginsAt = 0;
  let popostStudioProc = null;
  let popostStudioState = { running: false, url: '', port: 0, project_dir: '', started_at: '' };

  function toClipProFileUrl(absPath) {
    if (!absPath || !CLIPPRO_DIR) return '';
    const rel = path.relative(path.resolve(CLIPPRO_DIR), path.resolve(absPath));
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return '';
    return `/clippro-files/${rel.split(path.sep).map((s) => encodeURIComponent(s)).join('/')}`;
  }

  function loadPopostCatalog(force = false) {
    if (!force && cachedPopostCatalog && Date.now() - cachedPopostAt < 30000) {
      return cachedPopostCatalog;
    }
    const popostSkillDir = path.join(CLIPPRO_PLUGINS_DIR, 'popost', 'skills', 'popost');
    const commIndexPath = path.join(popostSkillDir, 'templates', 'community', 'index.json');
    const templates = [];
    if (fs.existsSync(commIndexPath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(commIndexPath, 'utf8'));
        for (const item of raw.templates || []) {
          const tplDir = path.join(popostSkillDir, 'templates', 'community', item.id);
          const tplJsonPath = path.join(tplDir, 'template.json');
          let previews = [];
          let animatedCover = false;
          if (fs.existsSync(tplJsonPath)) {
            try {
              const tj = JSON.parse(fs.readFileSync(tplJsonPath, 'utf8'));
              previews = Array.isArray(tj.previews) ? tj.previews : [];
              animatedCover = Boolean(tj.animatedCover);
            } catch {}
          }
          templates.push({
            id: item.id,
            platform: item.platform || 'xiaohongshu',
            name_zh: item.copy?.zh?.name || item.id,
            name_en: item.copy?.en?.name || item.id,
            summary: item.copy?.zh?.summary || item.copy?.en?.summary || '',
            use_when: item.copy?.zh?.useWhen || item.copy?.en?.useWhen || '',
            output: item.copy?.zh?.output || '',
            goals: item.match?.goals || [],
            previews,
            animated_cover: animatedCover,
            template_dir: tplDir,
            template_md: path.join(tplDir, 'TEMPLATE.md'),
            kind: 'popost_community',
          });
        }
      } catch {}
    }

    // Video motion examples (playable local HTML via /clippro-files/!)
    const motionExamples = [];
    const cataloguePath = path.join(popostSkillDir, 'assets', 'video', 'examples', 'catalogue.json');
    if (fs.existsSync(cataloguePath)) {
      try {
        const cat = JSON.parse(fs.readFileSync(cataloguePath, 'utf8'));
        for (const entry of (cat.entries || []).slice(0, 60)) {
          const absFile = path.join(popostSkillDir, entry.file || '');
          if (fs.existsSync(absFile)) {
            motionExamples.push({
              id: entry.name,
              name: entry.name,
              class_name: entry.class || 'motion',
              about: entry.about || '',
              seconds: Number(entry.seconds || 3),
              params: Array.isArray(entry.params) ? entry.params : [],
              tags: Array.isArray(entry.tags) ? entry.tags : [],
              preview_url: toClipProFileUrl(absFile),
              abs_path: absFile,
            });
          }
        }
      } catch {}
    }

    // ADu Director .motion templates
    const aduTemplates = [];
    const aduOpenTplDir = path.join(CLIPPRO_PLUGINS_DIR, 'adudir-open', 'templates');
    if (fs.existsSync(aduOpenTplDir)) {
      try {
        for (const name of fs.readdirSync(aduOpenTplDir)) {
          const full = path.join(aduOpenTplDir, name);
          if (fs.statSync(full).isDirectory() || name.endsWith('.motion')) {
            aduTemplates.push({
              id: `adu_${name}`,
              name: `阿杜导演 · ${name}`,
              source_plugin: 'adudir-open',
              path: full,
              kind: 'motion_template',
            });
          }
        }
      } catch {}
    }

    cachedPopostCatalog = {
      popost_cli_ready: fs.existsSync(path.join(popostSkillDir, 'dist', 'cli.js')),
      total_community: templates.length,
      total_motion_examples: motionExamples.length,
      total_adu_templates: aduTemplates.length,
      templates,
      motion_examples: motionExamples,
      adu_templates: aduTemplates,
    };
    cachedPopostAt = Date.now();
    return cachedPopostCatalog;
  }

  function stopPopostStudio() {
    if (popostStudioProc && !popostStudioProc.killed) {
      try {
        popostStudioProc.kill();
      } catch {}
    }
    popostStudioProc = null;
    popostStudioState = { running: false, url: '', port: 0, project_dir: '', started_at: '' };
  }

  process.once('exit', stopPopostStudio);

  return async function handleClipProAssetsRoutes(ctx) {
    const { req, res, method, pathname, urlObj, getStore, sendJson, readBody, broadcast } = ctx;
    const store = getStore();

    if (method === 'GET' && pathname === '/api/clippro/overview') {
      sendJson(res, 200, {
        ok: true,
        ...store.getClipProAssetsOverview(),
        popost_studio: popostStudioState,
        clippro_repo_dir: CLIPPRO_REPO_DIR,
      });
      return true;
    }

    // Plugins lock + live local venv/tools probe
    if (method === 'GET' && pathname === '/api/clippro/plugins') {
      const force = urlObj.searchParams.get('refresh') === '1';
      let lock = { schema_version: 2, plugins: [] };
      const lockPath = path.join(CLIPPRO_REPO_DIR, 'plugins-lock.json');
      if (fs.existsSync(lockPath)) {
        try {
          lock = JSON.parse(fs.readFileSync(lockPath, 'utf8'));
        } catch {}
      }
      if (force || !cachedPluginsProbe || Date.now() - cachedPluginsAt > 15000) {
        try {
          cachedPluginsProbe = await runToolkitCommand({
            clipproDir: CLIPPRO_DIR,
            clipproRepoDir: CLIPPRO_REPO_DIR,
            args: ['probe'],
            timeoutMs: 15000,
          });
        } catch (err) {
          cachedPluginsProbe = { ok: false, error: String(err.message || err), packages: {} };
        }
        cachedPluginsAt = Date.now();
      }
      const pkgs = cachedPluginsProbe?.packages || {};
      const plugins = (lock.plugins || []).map((p) => {
        let installed = false;
        let localVersion = p.verified_version || '';
        if (p.install_kind === 'git_plugin' && p.install_dir) {
          const dir = path.join(CLIPPRO_DIR, p.install_dir);
          installed = fs.existsSync(dir) && fs.readdirSync(dir).length > 0;
        } else if (p.install_kind === 'python_venv') {
          const pkgName = String(p.pypi_package || '').split('==')[0];
          if (pkgName && pkgs[pkgName]) {
            installed = true;
            localVersion = pkgs[pkgName];
          }
        }
        return { ...p, installed, local_version: localVersion };
      });
      sendJson(res, 200, {
        ok: true,
        lock_path: lockPath,
        policy: lock.policy || 'zero_bundling_verified_ref_only',
        plugins,
        toolkit_probe: cachedPluginsProbe,
        popost_cli_ready: fs.existsSync(path.join(CLIPPRO_PLUGINS_DIR, 'popost', 'skills', 'popost', 'dist', 'cli.js')),
        popost_studio: popostStudioState,
      });
      return true;
    }

    // Popost 200+ template catalog & playable motion examples
    if (method === 'GET' && pathname === '/api/clippro/popost/catalog') {
      const cat = loadPopostCatalog(urlObj.searchParams.get('refresh') === '1');
      const q = String(urlObj.searchParams.get('q') || '').trim().toLowerCase();
      const platform = String(urlObj.searchParams.get('platform') || 'all').trim().toLowerCase();
      const limit = Math.max(1, Math.min(250, Number(urlObj.searchParams.get('limit') || 60)));
      const filtered = cat.templates.filter((t) => {
        if (platform !== 'all' && t.platform !== platform) return false;
        if (q) {
          const hay = `${t.id} ${t.name_zh} ${t.name_en} ${t.summary} ${t.use_when} ${(t.goals || []).join(' ')}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      sendJson(res, 200, {
        ok: true,
        popost_cli_ready: cat.popost_cli_ready,
        total_community: cat.total_community,
        matched_total: filtered.length,
        templates: filtered.slice(0, limit),
        motion_examples: cat.motion_examples,
        adu_templates: cat.adu_templates,
      });
      return true;
    }

    // Save a Popost community template into user's shared clippro_templates
    if (method === 'POST' && pathname === '/api/clippro/templates/import-popost') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const tplId = String(body.popost_id || '').trim();
      const cat = loadPopostCatalog();
      const found = cat.templates.find((t) => t.id === tplId);
      if (!found) {
        sendJson(res, 404, { ok: false, error: `未找到 Popost 模板：${tplId}` });
        return true;
      }
      const saved = store.upsertClipProTemplate({
        slug: `popost_${found.id}`,
        name: found.name_zh || found.name_en,
        asset_type: 'popost_template',
        source_plugin: 'popost',
        aspect_ratio: found.platform === 'xiaohongshu' ? '3:4' : '9:16',
        preview_image_path: found.previews[0] || '',
        preview_images: found.previews,
        manifest_path: found.template_md,
        source_file_path: found.template_dir,
        spec: {
          popost_id: found.id,
          platform: found.platform,
          summary: found.summary,
          use_when: found.use_when,
          output: found.output,
          goals: found.goals,
        },
        slots: [
          { key: 'topic', label: '复刻主题', kind: 'text', default_value: found.name_zh },
          { key: 'core_points', label: '核心要点 / 事实素材', kind: 'text', default_value: found.use_when },
          { key: 'media_assets', label: '参考图片 / 视频画面', kind: 'media', default_value: '' },
        ],
        tags: [found.platform, ...(found.goals || []).slice(0, 4)],
        notes: `${found.summary}（适用：${found.use_when}）`,
        starred: true,
      });
      broadcast('vault_updated', { reason: 'clippro_assets_updated', kind: 'template', id: saved.id });
      sendJson(res, 200, { ok: true, template: saved, stats: store.getClipProAssetsStats() });
      return true;
    }

    // Import .pptx template (binary upload OR local absolute path) -> inspect & export slide PNGs
    if (method === 'POST' && pathname === '/api/clippro/templates/import-pptx') {
      const ct = String(req.headers['content-type'] || '').toLowerCase();
      let pptxAbs = '';
      let displayName = '';
      const slug = `ppt_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const tplDir = path.join(CLIPPRO_TEMPLATES_DIR, slug);
      fs.mkdirSync(tplDir, { recursive: true });

      if (ct.includes('application/json')) {
        const body = JSON.parse((await readBody(req)) || '{}');
        const srcPath = String(body.file_path || '').trim();
        if (!srcPath || !fs.existsSync(srcPath) || !srcPath.toLowerCase().endsWith('.pptx')) {
          sendJson(res, 400, { ok: false, error: '请提供有效的本地 .pptx 文件路径' });
          return true;
        }
        displayName = String(body.name || '').trim() || path.basename(srcPath, '.pptx');
        pptxAbs = path.join(tplDir, path.basename(srcPath));
        fs.copyFileSync(srcPath, pptxAbs);
      } else {
        const rawName = req.headers['x-file-name'] ? decodeURIComponent(String(req.headers['x-file-name'])) : 'template.pptx';
        const safeFile = rawName.replace(/[\\/:*?"<>|]+/g, '_');
        if (!safeFile.toLowerCase().endsWith('.pptx')) {
          sendJson(res, 400, { ok: false, error: '当前仅支持导入 .pptx 模板文件' });
          return true;
        }
        displayName = path.basename(safeFile, '.pptx');
        const buf = await readRawBody(req, 64 * 1024 * 1024);
        if (!buf.length) {
          sendJson(res, 400, { ok: false, error: '上传的 .pptx 文件为空' });
          return true;
        }
        pptxAbs = path.join(tplDir, safeFile);
        fs.writeFileSync(pptxAbs, buf);
      }

      const previewDir = path.join(tplDir, 'previews');
      const inspected = await runToolkitCommand({
        clipproDir: CLIPPRO_DIR,
        clipproRepoDir: CLIPPRO_REPO_DIR,
        args: ['pptx-inspect', '--pptx', pptxAbs, '--out-dir', previewDir],
        timeoutMs: 90000,
      });

      const previewUrls = (inspected.preview_images || []).map(toClipProFileUrl).filter(Boolean);
      const saved = store.upsertClipProTemplate({
        slug,
        name: displayName,
        asset_type: 'ppt_template',
        source_plugin: 'ppt-template-engine',
        aspect_ratio: inspected.aspect_ratio || '16:9',
        duration_sec: Number(inspected.slide_count || 0),
        preview_image_path: previewUrls[0] || '',
        preview_images: previewUrls,
        manifest_path: inspected.spec_path || '',
        source_file_path: pptxAbs,
        spec: inspected.spec || {},
        slots: inspected.slots || [],
        tags: ['PPT模板', `${inspected.slide_count || 0}页`, inspected.aspect_ratio || '16:9'],
        notes: `已解析 ${inspected.slide_count || 0} 页幻灯片（渲染引擎：${inspected.render_engine || 'python-pptx'}），支持拖拽至 AI 复刻台一键生成可编辑新 PPTX。`,
      });
      broadcast('vault_updated', { reason: 'clippro_assets_updated', kind: 'template', id: saved.id });
      sendJson(res, 200, { ok: true, template: saved, inspected, stats: store.getClipProAssetsStats() });
      return true;
    }

    // Drag-to-AI Remake PPTX: clone original .pptx template styles with new topic/idea/video bullets
    if (method === 'POST' && pathname === '/api/clippro/templates/remake-pptx') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const tpl = store.getClipProTemplateById(Number(body.template_id || 0));
      if (!tpl || !tpl.source_file_path || !fs.existsSync(tpl.source_file_path)) {
        sendJson(res, 404, { ok: false, error: '未找到可用的源 .pptx 模板文件' });
        return true;
      }

      let topic = String(body.topic || '').trim();
      let subtitle = String(body.subtitle || '').trim();
      let bullets = Array.isArray(body.bullets) ? body.bullets.map((x) => String(x || '').trim()).filter(Boolean) : [];
      const ideaId = Number(body.idea_id || 0);
      const videoId = Number(body.video_id || 0);

      if (ideaId > 0) {
        const idea = store.getClipProIdeaById(ideaId);
        if (idea) {
          if (!topic) topic = idea.title;
          if (!bullets.length && idea.content) {
            bullets = idea.content.split(/\r?\n/).map((s) => s.replace(/^[-•*\d.\s]+/, '').trim()).filter(Boolean).slice(0, 12);
          }
        }
      }
      if (videoId > 0) {
        const vid = store.getItemById(videoId);
        if (vid) {
          if (!topic) topic = vid.title;
          if (!subtitle) subtitle = vid.tldr || `来自 @${vid.author || '收藏视频'} 拆解复刻`;
          if (!bullets.length) {
            bullets = [...(vid.key_points || []), ...(vid.steps || [])].filter(Boolean).slice(0, 10);
          }
        }
      }
      if (!topic) topic = `${tpl.name} · 复刻版`;
      if (!subtitle) subtitle = '由 ClipPro 模板复刻引擎自动生成，保留原母版排版';

      const prjSlug = `ppt_remake_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
      const prjDir = path.join(CLIPPRO_PROJECTS_DIR, `${prjSlug}.clippro`);
      fs.mkdirSync(prjDir, { recursive: true });
      const payloadPath = path.join(prjDir, 'remake_payload.json');
      fs.writeFileSync(
        payloadPath,
        JSON.stringify({ topic, subtitle, bullets, slides: Array.isArray(body.slides) ? body.slides : [] }, null, 2),
        'utf8'
      );
      const outPptx = path.join(prjDir, `${topic.replace(/[\\/:*?"<>|]+/g, '_').slice(0, 42) || 'remade'}.pptx`);
      const outPreviewDir = path.join(prjDir, 'previews');

      const result = await runToolkitCommand({
        clipproDir: CLIPPRO_DIR,
        clipproRepoDir: CLIPPRO_REPO_DIR,
        args: [
          'pptx-remake',
          '--template-pptx', tpl.source_file_path,
          '--payload-json', payloadPath,
          '--out-pptx', outPptx,
          '--out-preview-dir', outPreviewDir,
        ],
        timeoutMs: 90000,
      });

      const previewUrls = (result.preview_images || []).map(toClipProFileUrl).filter(Boolean);
      const project = store.upsertClipProProject({
        slug: prjSlug,
        name: `${topic}（PPT 复刻）`,
        project_kind: 'ppt',
        target_editor: 'pptx',
        project_dir: prjDir,
        draft_path: result.out_pptx || outPptx,
        template_id: tpl.id,
        idea_id: ideaId,
        source_video_ids: videoId > 0 ? [videoId] : [],
        status: 'ready_for_editor',
        output_video_path: result.out_pptx || outPptx,
        contact_sheet_path: previewUrls[0] || '',
        qa_report: {
          slide_count: result.slide_count,
          replaced_slots: result.replaced_slots,
          preview_urls: previewUrls,
          brief_path: result.brief_path,
        },
        notes: `基于模板「${tpl.name}」克隆生成 ${result.slide_count} 页可编辑 PPTX（替换 ${result.replaced_slots} 处槽位）`,
      });
      broadcast('vault_updated', { reason: 'clippro_assets_updated', kind: 'project', id: project.id });
      sendJson(res, 200, {
        ok: true,
        project,
        remake: { ...result, preview_urls: previewUrls },
        stats: store.getClipProAssetsStats(),
      });
      return true;
    }

    // P0 Tool: PySceneDetect shot cut analysis + Contact Sheet
    if (method === 'POST' && pathname === '/api/clippro/tools/scene-detect') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const videoId = Number(body.video_id || 0);
      const video = videoId > 0 ? store.getItemById(videoId) : null;
      const videoAbs = body.video_path && fs.existsSync(body.video_path)
        ? body.video_path
        : resolveMediaAbs(MEDIA_DIR, video?.local_video_path);
      if (!videoAbs) {
        sendJson(res, 400, { ok: false, error: '该视频尚未缓存本地 MP4，请先在 ClipVault 中缓存播放后再分析切镜' });
        return true;
      }
      const outDir = path.join(CLIPPRO_PROJECTS_DIR, `scenes_v${videoId || Date.now()}`);
      const resData = await runToolkitCommand({
        clipproDir: CLIPPRO_DIR,
        clipproRepoDir: CLIPPRO_REPO_DIR,
        args: ['scene-detect', '--video', videoAbs, '--out-dir', outDir, '--threshold', String(body.threshold || 27.0)],
        timeoutMs: 180000,
      });
      sendJson(res, 200, {
        ok: true,
        ...resData,
        contact_sheet_url: toClipProFileUrl(resData.contact_sheet_path),
      });
      return true;
    }

    // P0 Tool: pyJianYingDraft real multi-track JianyingPro editable draft
    if (method === 'POST' && pathname === '/api/clippro/tools/jianying-draft') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const videoId = Number(body.video_id || 0);
      const video = videoId > 0 ? store.getItemById(videoId) : null;
      const videoAbs = body.video_path && fs.existsSync(body.video_path)
        ? body.video_path
        : resolveMediaAbs(MEDIA_DIR, video?.local_video_path);
      if (!videoAbs) {
        sendJson(res, 400, { ok: false, error: '未找到本地视频文件，请先在 ClipVault 缓存该视频后再生成剪映草稿' });
        return true;
      }

      const slug = `jy_v${videoId || Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
      const workDir = path.join(CLIPPRO_PROJECTS_DIR, `${slug}.clippro`);
      fs.mkdirSync(workDir, { recursive: true });

      const srtPath = path.join(workDir, 'subtitles.srt');
      if (video) fs.writeFileSync(srtPath, buildSrtFromVideo(video), 'utf8');

      const beatsPath = path.join(workDir, 'beats_markers.json');
      if (video?.music_meta) {
        fs.writeFileSync(beatsPath, JSON.stringify(video.music_meta, null, 2), 'utf8');
      }

      let audioAbs = '';
      if (body.music_asset_id) {
        const ma = store.getClipProMusicAssetById(Number(body.music_asset_id));
        audioAbs = resolveMediaAbs(MEDIA_DIR, ma?.instrumental_path || ma?.audio_path);
      } else if (video?.music_meta?.local_audio_path) {
        audioAbs = resolveMediaAbs(MEDIA_DIR, video.music_meta.local_audio_path);
      }

      const draftName = String(body.name || (video ? `ClipPro_${video.title.slice(0, 20)}` : slug));
      const args = ['jianying-draft', '--video', videoAbs, '--name', draftName];
      if (audioAbs && fs.existsSync(audioAbs)) args.push('--audio', audioAbs);
      if (fs.existsSync(srtPath)) args.push('--srt', srtPath);
      if (fs.existsSync(beatsPath)) args.push('--beats-json', beatsPath);
      if (body.draft_root) args.push('--draft-root', String(body.draft_root));

      const draftRes = await runToolkitCommand({
        clipproDir: CLIPPRO_DIR,
        clipproRepoDir: CLIPPRO_REPO_DIR,
        args,
        timeoutMs: 90000,
      });

      const project = store.upsertClipProProject({
        slug,
        name: `${video ? video.title.slice(0, 26) : draftName} → 剪映草稿`,
        project_kind: 'video',
        target_editor: 'jianying',
        project_dir: workDir,
        draft_path: draftRes.draft_dir || '',
        idea_id: Number(body.idea_id || 0),
        source_video_ids: videoId > 0 ? [videoId] : [],
        status: 'ready_for_editor',
        notes: `已生成剪映专业版多轨草稿（${(draftRes.tracks || []).join(' / ')}）`,
      });
      broadcast('vault_updated', { reason: 'clippro_assets_updated', kind: 'project', id: project.id });
      sendJson(res, 200, { ok: true, draft: draftRes, project, stats: store.getClipProAssetsStats() });
      return true;
    }

    // P0 Tool: python-audio-separator vocal/instrumental stem separation
    if (method === 'POST' && pathname === '/api/clippro/tools/audio-separate') {
      const body = JSON.parse((await readBody(req)) || '{}');
      let musicAsset = body.music_asset_id ? store.getClipProMusicAssetById(Number(body.music_asset_id)) : null;
      const videoId = Number(body.video_id || musicAsset?.source_video_id || 0);
      const video = videoId > 0 ? store.getItemById(videoId) : null;
      const srcAudio =
        resolveMediaAbs(MEDIA_DIR, musicAsset?.audio_path) ||
        resolveMediaAbs(MEDIA_DIR, video?.music_meta?.local_audio_path) ||
        resolveMediaAbs(MEDIA_DIR, video?.local_video_path);

      if (!srcAudio) {
        sendJson(res, 400, { ok: false, error: '未找到可用于分离的本地音频或视频文件' });
        return true;
      }

      const outDir = path.join(CLIPPRO_DIR, 'stems', `stem_${musicAsset?.id || videoId || Date.now()}`);
      const modelDir = path.join(CLIPPRO_DIR, 'models', 'audio-separator');
      const sepRes = await runToolkitCommand({
        clipproDir: CLIPPRO_DIR,
        clipproRepoDir: CLIPPRO_REPO_DIR,
        args: [
          'audio-separate',
          '--audio', srcAudio,
          '--out-dir', outDir,
          '--model-dir', modelDir,
          '--model', String(body.model || 'UVR-MDX-NET-Inst_HQ_3.onnx'),
        ],
        timeoutMs: 300000,
      });

      const instUrl = toClipProFileUrl(sepRes.instrumental_path);
      const vocUrl = toClipProFileUrl(sepRes.vocals_path);
      if (musicAsset) {
        musicAsset = store.updateClipProMusicAsset(musicAsset.id, {
          instrumental_path: sepRes.instrumental_path || '',
          vocals_path: sepRes.vocals_path || '',
          separation_model: sepRes.model || '',
        });
      } else if (video) {
        const promoted = store.promoteVideoToClipProAssets(video.id, { include_music: true, include_format: false });
        if (promoted?.music_asset) {
          musicAsset = store.updateClipProMusicAsset(promoted.music_asset.id, {
            instrumental_path: sepRes.instrumental_path || '',
            vocals_path: sepRes.vocals_path || '',
            separation_model: sepRes.model || '',
          });
        }
      }
      broadcast('vault_updated', { reason: 'clippro_assets_updated', kind: 'music', id: musicAsset?.id });
      sendJson(res, 200, {
        ok: true,
        separation: { ...sepRes, instrumental_url: instUrl, vocals_url: vocUrl },
        music_asset: musicAsset,
      });
      return true;
    }

    // ADu Director MEP 1.0 Full Collaborative Workbench generator
    if (method === 'POST' && pathname === '/api/clippro/tools/prepare-mep') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const videoId = Number(body.video_id || 0);
      const ideaId = Number(body.idea_id || 0);
      const video = videoId > 0 ? store.getItemById(videoId) : null;
      const idea = ideaId > 0 ? store.getClipProIdeaById(ideaId) : null;
      const title = String(body.name || idea?.title || video?.title || '未命名阿杜MEP工程').trim();
      const slug = `mep_${videoId || ideaId || Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
      const workDir = path.join(CLIPPRO_PROJECTS_DIR, `${slug}.clippro`);
      const mepDir = path.join(workDir, 'mep');
      const mediaOutDir = path.join(workDir, 'media');
      for (const sub of ['requests', 'results', 'inbox', 'looks', 'snapshots']) {
        fs.mkdirSync(path.join(mepDir, sub), { recursive: true });
      }
      fs.mkdirSync(mediaOutDir, { recursive: true });

      let linked = 0;
      const linkedFiles = [];
      if (video) {
        const vAbs = resolveMediaAbs(MEDIA_DIR, video.local_video_path);
        if (vAbs && hardLinkOrCopy(vAbs, path.join(mediaOutDir, `source_video${path.extname(vAbs)}`))) {
          linked++;
          linkedFiles.push(path.join(mediaOutDir, `source_video${path.extname(vAbs)}`));
        }
        const aAbs = resolveMediaAbs(MEDIA_DIR, video.music_meta?.local_audio_path);
        if (aAbs && hardLinkOrCopy(aAbs, path.join(mediaOutDir, `music_track${path.extname(aAbs)}`))) {
          linked++;
          linkedFiles.push(path.join(mediaOutDir, `music_track${path.extname(aAbs)}`));
        }
        fs.writeFileSync(path.join(workDir, 'subtitles.srt'), buildSrtFromVideo(video), 'utf8');
        fs.writeFileSync(path.join(workDir, 'beats_markers.json'), JSON.stringify(video.music_meta || {}, null, 2), 'utf8');
      }

      const nowIso = new Date().toISOString();
      fs.writeFileSync(
        path.join(mepDir, 'mep.json'),
        JSON.stringify({ schema: 'mep/1', version: '1.0', project_name: title, revision: 1, created_at: nowIso }, null, 2),
        'utf8'
      );
      fs.writeFileSync(
        path.join(mepDir, 'status.json'),
        JSON.stringify({ state: 'ready', revision: 1, updated_at: nowIso, host: 'ClipPro' }, null, 2),
        'utf8'
      );
      fs.writeFileSync(
        path.join(mepDir, 'project.json'),
        JSON.stringify({
          title,
          revision: 1,
          source_video_id: videoId,
          idea_id: ideaId,
          hook: video?.tldr || idea?.title || '',
          media_files: linkedFiles,
          read_only: true,
        }, null, 2),
        'utf8'
      );
      fs.writeFileSync(
        path.join(mepDir, 'captions.json'),
        JSON.stringify({ lines: (video?.key_points || []).slice(0, 30), transcript: video?.transcript || idea?.content || '' }, null, 2),
        'utf8'
      );
      fs.writeFileSync(
        path.join(mepDir, 'content.json'),
        JSON.stringify({
          title,
          hook: video?.tldr || '',
          idea_content: idea?.content || '',
          steps: video?.steps || [],
          deconstruct: video?.deconstruct || {},
        }, null, 2),
        'utf8'
      );

      const aduPluginDir = path.join(CLIPPRO_PLUGINS_DIR, 'adudir-open');
      const aduMotionDir = path.join(CLIPPRO_PLUGINS_DIR, 'adu-motion-video');
      const mepSpecDir = path.join(CLIPPRO_PLUGINS_DIR, 'mep');
      const agentPrompt = [
        `请严格遵循阿杜导演 MEP 1.0 协议与本机已锁定的开源插件，协作完成工程「${title}」：`,
        `- MEP 协作目录：${mepDir}`,
        `- 工程摘要与字幕：${path.join(mepDir, 'project.json')} / ${path.join(mepDir, 'content.json')} / ${path.join(workDir, 'subtitles.srt')}`,
        `- 本机阿杜开源框架：${aduPluginDir}`,
        `- 本机阿杜动效 Skill：${aduMotionDir}`,
        `- MEP 规范文档：${path.join(mepSpecDir, 'SPEC.md')}`,
        ``,
        `执行要求：`,
        `1. 先读取 mep/project.json、mep/content.json 和 beats_markers.json，绝不直接覆盖原工程；`,
        `2. 按 revision=1 乐观锁把剪辑指令单写入 mep/requests/order_001.json；`,
        `3. 渲染预览帧到 mep/looks/ 并完成画面与响度自检后，输出回执至 mep/results/order_001.json。`,
      ].join('\n');

      fs.writeFileSync(path.join(mepDir, 'README.md'), agentPrompt, 'utf8');
      fs.writeFileSync(path.join(workDir, 'AGENT_PROMPT.md'), agentPrompt, 'utf8');

      const project = store.upsertClipProProject({
        slug,
        name: `${title.slice(0, 26)} → 阿杜 MEP 1.0`,
        project_kind: 'video',
        target_editor: 'adudir',
        project_dir: workDir,
        draft_path: mepDir,
        idea_id: ideaId,
        source_video_ids: videoId > 0 ? [videoId] : [],
        status: 'ready_for_editor',
        notes: `标准 MEP 1.0 协作目录就绪（硬链接 ${linked} 个素材 · revision=1）`,
      });
      broadcast('vault_updated', { reason: 'clippro_assets_updated', kind: 'project', id: project.id });
      sendJson(res, 200, {
        ok: true,
        mep_dir: mepDir,
        work_dir: workDir,
        agent_prompt: agentPrompt,
        linked_files: linked,
        project,
      });
      return true;
    }

    // Popost Local Visual Studio server lifecycle (free, no login, embeddable via iframe)
    if (method === 'POST' && pathname === '/api/clippro/tools/popost-studio/start') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const popostCli = path.join(CLIPPRO_PLUGINS_DIR, 'popost', 'skills', 'popost', 'dist', 'cli.js');
      if (!fs.existsSync(popostCli)) {
        sendJson(res, 400, { ok: false, error: '本机 Popost CLI 尚未构建，请检查 data/clippro/plugins/popost' });
        return true;
      }

      const videoId = Number(body.video_id || 0);
      const video = videoId > 0 ? store.getItemById(videoId) : null;
      const slug = `popost_studio_${videoId || 'demo'}`;
      const projectDir = body.project_dir && fs.existsSync(body.project_dir)
        ? body.project_dir
        : path.join(CLIPPRO_PROJECTS_DIR, slug);
      fs.mkdirSync(projectDir, { recursive: true });

      const videoJsonPath = path.join(projectDir, 'video.json');
      if (!fs.existsSync(videoJsonPath)) {
        const title = video?.title || 'ClipPro × Popost 可视化剪辑室';
        const hook = video?.tldr || '点击右侧画布或下方轨道即可实时可视化编辑';
        fs.writeFileSync(
          videoJsonPath,
          JSON.stringify(
            {
              schemaVersion: 1,
              title,
              fps: 30,
              width: 1080,
              height: 1920,
              duration: 12,
              tracks: [],
              scenes: [
                {
                  id: 'scene-opening',
                  start: 0,
                  duration: 6,
                  title,
                  caption: hook,
                },
                {
                  id: 'scene-body',
                  start: 6,
                  duration: 6,
                  title: '核心要点',
                  caption: (video?.key_points?.[0] || '支持原片对比、声波试听与声明式槽位替换'),
                },
              ],
            },
            null,
            2
          ),
          'utf8'
        );
      }

      stopPopostStudio();
      const port = await findFreePort(4317);
      const cliArgs = [popostCli, 'video', 'preview', projectDir, '--edit', '--cloud', 'off', '--port', String(port)];
      const refVideo = resolveMediaAbs(MEDIA_DIR, video?.local_video_path);
      if (refVideo) cliArgs.push('--reference', refVideo);

      const child = spawn(process.execPath, cliArgs, {
        cwd: projectDir,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      popostStudioProc = child;
      let lastErr = '';
      child.stderr?.on('data', (d) => { lastErr += String(d); });
      child.on('exit', () => {
        if (popostStudioProc === child) {
          popostStudioProc = null;
          popostStudioState = { running: false, url: '', port: 0, project_dir: '', started_at: '' };
        }
      });

      const ready = await waitPortReady(port, 10000);
      if (!ready) {
        stopPopostStudio();
        sendJson(res, 500, { ok: false, error: `Popost 本地预览服务启动超时：${lastErr.slice(0, 300)}` });
        return true;
      }

      popostStudioState = {
        running: true,
        url: `http://127.0.0.1:${port}`,
        port,
        project_dir: projectDir,
        started_at: new Date().toISOString(),
      };
      sendJson(res, 200, { ok: true, studio: popostStudioState });
      return true;
    }

    if (method === 'POST' && pathname === '/api/clippro/tools/popost-studio/stop') {
      stopPopostStudio();
      sendJson(res, 200, { ok: true, studio: popostStudioState });
      return true;
    }

    // QA Audit (ADu finishing_loudness + neardup + ffprobe + 9-frame Contact Sheet)
    if (method === 'POST' && pathname === '/api/clippro/tools/qa-audit') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const videoId = Number(body.video_id || 0);
      const projectId = Number(body.project_id || 0);
      const video = videoId > 0 ? store.getItemById(videoId) : null;
      const videoAbs = body.video_path && fs.existsSync(body.video_path)
        ? body.video_path
        : resolveMediaAbs(MEDIA_DIR, video?.local_video_path);
      if (!videoAbs) {
        sendJson(res, 400, { ok: false, error: '请先选择一条已缓存本地 MP4 的视频或成品文件进行质检' });
        return true;
      }
      const outDir = path.join(CLIPPRO_PROJECTS_DIR, `qa_${projectId || videoId || Date.now()}`);
      const aduDir = path.join(CLIPPRO_PLUGINS_DIR, 'adudir-open');
      const qa = await runToolkitCommand({
        clipproDir: CLIPPRO_DIR,
        clipproRepoDir: CLIPPRO_REPO_DIR,
        args: ['qa-audit', '--video', videoAbs, '--adudir', aduDir, '--out-dir', outDir],
        timeoutMs: 90000,
      });
      const sheetUrl = toClipProFileUrl(qa.contact_sheet_path);
      if (projectId > 0) {
        store.updateClipProProject(projectId, {
          qa_report: qa,
          contact_sheet_path: sheetUrl || qa.contact_sheet_path || '',
        });
      }
      sendJson(res, 200, { ok: true, qa: { ...qa, contact_sheet_url: sheetUrl } });
      return true;
    }

    const promoteMatch = pathname.match(/^\/api\/clippro\/promote-video\/(\d+)$/);
    if (method === 'POST' && promoteMatch) {
      const videoId = Number(promoteMatch[1]);
      const body = JSON.parse((await readBody(req)) || '{}');
      const result = store.promoteVideoToClipProAssets(videoId, body);
      if (!result) {
        sendJson(res, 404, { ok: false, error: '未找到指定视频条目' });
        return true;
      }
      broadcast('vault_updated', { reason: 'clippro_assets_updated', kind: 'promote', video_id: videoId });
      sendJson(res, 200, { ok: true, promoted: result, stats: store.getClipProAssetsStats() });
      return true;
    }

    const resources = [
      {
        kind: 'idea',
        base: '/api/clippro/ideas',
        listKey: 'ideas',
        itemKey: 'idea',
        list: (f) => store.listClipProIdeas(f),
        get: (id) => store.getClipProIdeaById(id),
        upsert: (b) => store.upsertClipProIdea(b),
        update: (id, b) => store.updateClipProIdea(id, b),
        del: (id) => store.deleteClipProIdea(id),
      },
      {
        kind: 'template',
        base: '/api/clippro/templates',
        listKey: 'templates',
        itemKey: 'template',
        list: (f) => store.listClipProTemplates(f),
        get: (id) => store.getClipProTemplateById(id),
        upsert: (b) => store.upsertClipProTemplate(b),
        update: (id, b) => store.updateClipProTemplate(id, b),
        del: (id) => store.deleteClipProTemplate(id),
      },
      {
        kind: 'format',
        base: '/api/clippro/formats',
        listKey: 'formats',
        itemKey: 'format',
        list: (f) => store.listClipProFormats(f),
        get: (id) => store.getClipProFormatById(id),
        upsert: (b) => store.upsertClipProFormat(b),
        update: (id, b) => store.updateClipProFormat(id, b),
        del: (id) => store.deleteClipProFormat(id),
      },
      {
        kind: 'music',
        base: '/api/clippro/music',
        listKey: 'music_assets',
        itemKey: 'music_asset',
        list: (f) => store.listClipProMusicAssets(f),
        get: (id) => store.getClipProMusicAssetById(id),
        upsert: (b) => store.upsertClipProMusicAsset(b),
        update: (id, b) => store.updateClipProMusicAsset(id, b),
        del: (id) => store.deleteClipProMusicAsset(id),
      },
      {
        kind: 'project',
        base: '/api/clippro/projects',
        listKey: 'projects',
        itemKey: 'project',
        list: (f) => store.listClipProProjects(f),
        get: (id) => store.getClipProProjectById(id),
        upsert: (b) => store.upsertClipProProject(b),
        update: (id, b) => store.updateClipProProject(id, b),
        del: (id) => store.deleteClipProProject(id),
      },
    ];

    for (const r of resources) {
      if (pathname === r.base) {
        if (method === 'GET') {
          const filters = Object.fromEntries(urlObj.searchParams.entries());
          const items = r.list(filters);
          sendJson(res, 200, { ok: true, [r.listKey]: items, total: items.length, stats: store.getClipProAssetsStats() });
          return true;
        }
        if (method === 'POST') {
          const body = JSON.parse((await readBody(req)) || '{}');
          const saved = r.upsert(body);
          broadcast('vault_updated', { reason: 'clippro_assets_updated', kind: r.kind, id: saved?.id });
          sendJson(res, 200, { ok: true, [r.itemKey]: saved, stats: store.getClipProAssetsStats() });
          return true;
        }
      }
      if (pathname.startsWith(`${r.base}/`)) {
        const idStr = pathname.slice(r.base.length + 1);
        if (/^\d+$/.test(idStr)) {
          const id = Number(idStr);
          if (method === 'GET') {
            const item = r.get(id);
            if (!item) sendJson(res, 404, { ok: false, error: '资产记录不存在' });
            else sendJson(res, 200, { ok: true, [r.itemKey]: item });
            return true;
          }
          if (method === 'PATCH' || method === 'PUT') {
            const body = JSON.parse((await readBody(req)) || '{}');
            const updated = r.update(id, body);
            if (!updated) sendJson(res, 404, { ok: false, error: '资产记录不存在' });
            else {
              broadcast('vault_updated', { reason: 'clippro_assets_updated', kind: r.kind, id });
              sendJson(res, 200, { ok: true, [r.itemKey]: updated, stats: store.getClipProAssetsStats() });
            }
            return true;
          }
          if (method === 'DELETE') {
            const ok = r.del(id);
            if (!ok) sendJson(res, 404, { ok: false, error: '资产记录不存在' });
            else {
              broadcast('vault_updated', { reason: 'clippro_assets_updated', kind: r.kind, id, deleted: true });
              sendJson(res, 200, { ok: true, deleted: true, stats: store.getClipProAssetsStats() });
            }
            return true;
          }
        }
      }
    }

    return false;
  };
}

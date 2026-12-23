import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import crypto from 'node:crypto';
import { execFile, spawn } from 'node:child_process';
import { resolvePythonBin } from '../paths.mjs';
import { computeVideoKey, detectPlatform, getBeijingDateString } from '../parser.mjs';
import { buildBaselineDeconstruct } from '../compound-engine.mjs';
import { ensurePersonalFxVault, getMotionSpecByCode, handleMotionRuntimeRequest, loadCuratedMotionCatalog } from '../clippro/clippro-motion-catalog.mjs';
import { extractVideoTemplateBlueprint, handleAduPackRuntimeRequest, loadAduDynamicPacks } from '../clippro/clippro-template-engine.mjs';

function safeAssetFilename(raw, limit = 38) {
  const cleaned = String(raw || '')
    .replace(/[\\/:*?"<>|\r\n\t]+/g, '_')
    .replace(/^[\s._-]+|[\s._-]+$/g, '');
  return (cleaned || 'clippro_asset').slice(0, limit);
}

function classifyMotionCategory(className = '', tags = [], name = '') {
  const hay = `${className} ${name} ${(tags || []).join(' ')}`.toLowerCase();
  if (/text|title|type|word|caption|subtitle|quote|kinetic|headline|lyric/.test(hay)) return '文字动效';
  if (/chart|bar|line|graph|metric|counter|stat|number|pie|data|kpi/.test(hay)) return '数据图表';
  if (/transition|wipe|zoom|slide|pan|reveal|curtain|morph|flip|camera/.test(hay)) return '转场运镜';
  if (/card|badge|pill|list|grid|split|layout|frame|box|ui|mockup|phone/.test(hay)) return '卡片排版';
  if (/glow|particle|gradient|wave|beam|spark|light|bg|background|aura|aurora|blob|grid/.test(hay)) return '氛围特效';
  return '其他动效';
}

function classifyPopostCategory(tpl = {}) {
  const hay = `${tpl.id || ''} ${tpl.name_zh || ''} ${tpl.summary || ''} ${(tpl.goals || []).join(' ')}`.toLowerCase();
  if (/对比|vs|评测|测评|compare|before|after/.test(hay)) return '对比测评';
  if (/清单|列表|盘点|攻略|步骤|top|list|checklist|step/.test(hay)) return '清单干货';
  if (/封面|海报|杂志|cover|poster|magazine|title/.test(hay)) return '封面海报';
  if (/故事|叙事|日记|vlog|story|narrative|quote|金句/.test(hay)) return '故事图文';
  if (/科普|数据|图表|卡片|知识|info|card|data|explain/.test(hay)) return '知识卡片';
  return '爆款图文';
}

function runAppToolPython({ appRoot, scriptName, args, timeoutMs = 180000 }) {
  const scriptPath = path.join(appRoot, 'tools', scriptName);
  if (!fs.existsSync(scriptPath)) {
    return Promise.reject(new Error(`未找到工具脚本：${scriptPath}`));
  }
  const py = resolvePythonBin();
  return new Promise((resolve, reject) => {
    execFile(
      py.bin,
      [...(py.prefixArgs || []), scriptPath, ...args],
      {
        timeout: timeoutMs,
        maxBuffer: 24 * 1024 * 1024,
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
            if (parsed.ok === false) return reject(new Error(parsed.error || '脚本执行失败'));
            return resolve(parsed);
          }
        } catch {}
        if (err) {
          return reject(new Error(String(stderr || err.message || '脚本执行异常').slice(0, 600)));
        }
        return reject(new Error(`脚本输出非 JSON：${lastLine.slice(0, 240)}`));
      }
    );
  });
}

function extractTranscriptSlice(video, startSec, endSec) {
  const s = Math.max(0, Number(startSec || 0));
  const e = Math.max(s + 1, Number(endSec || 0));
  const lines = [];
  const rawText = String(video?.transcript || '');
  for (const line of rawText.split(/\r?\n/)) {
    const m = line.match(/\[?(\d{1,2}):(\d{2})\]?/);
    if (!m) continue;
    const t = Number(m[1]) * 60 + Number(m[2]);
    if (t >= s - 2 && t <= e + 2) lines.push(line.trim());
  }
  if (lines.length > 0) return lines.join('\n');
  const kps = Array.isArray(video?.key_points) ? video.key_points : [];
  for (const kp of kps) {
    const m = String(kp).match(/\[?(\d{1,2}):(\d{2})\]?/);
    if (!m) continue;
    const t = Number(m[1]) * 60 + Number(m[2]);
    if (t >= s - 3 && t <= e + 3) lines.push(String(kp).trim());
  }
  return lines.join('\n') || String(video?.tldr || '').trim();
}

function fmtClockShort(sec) {
  const s = Math.max(0, Math.round(Number(sec || 0)));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`;
}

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
  const personalFxVault = CLIPPRO_DIR ? ensurePersonalFxVault(CLIPPRO_DIR, APP_ROOT) : { personal_fx_dir: '', files: {} };

  let cachedPopostCatalog = null;
  let cachedPopostAt = 0;
  let cachedPopostBasic = null;
  let cachedAduPacks = null;
  let cachedAduPacksAt = 0;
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

  function loadPopostCatalog(force = false, includeBasic = false) {
    if (!force && !includeBasic && cachedPopostCatalog && Date.now() - cachedPopostAt < 30000) {
      return cachedPopostCatalog;
    }
    if (!force && includeBasic && cachedPopostBasic && Date.now() - cachedPopostAt < 30000) {
      return cachedPopostBasic;
    }
    const popostSkillDir = path.join(CLIPPRO_PLUGINS_DIR, 'popost', 'skills', 'popost');
    const commIndexPath = path.join(popostSkillDir, 'templates', 'community', 'index.json');
    const templates = [];
    if (fs.existsSync(commIndexPath)) {
      try {
        const raw = JSON.parse(fs.readFileSync(commIndexPath, 'utf8'));
        let tplIdx = 0;
        for (const item of raw.templates || []) {
          tplIdx += 1;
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
          const rec = {
            id: item.id,
            code: `#T${String(tplIdx).padStart(3, '0')}`,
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
          };
          rec.category = classifyPopostCategory(rec);
          templates.push(rec);
        }
      } catch {}
    }

    // Curated Director-Grade Motion Arsenal (4 Clip Signature FX + top HF Three.js / GSAP / Camera / Particle FX)
    const curated = loadCuratedMotionCatalog(popostSkillDir, { includeBasic });
    const motionExamples = curated.items;

    // ADu Director .motion templates + all 13 local ADu dynamic video packs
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

    if (force || !cachedAduPacks || Date.now() - cachedAduPacksAt > 30000) {
      cachedAduPacks = loadAduDynamicPacks(CLIPPRO_PLUGINS_DIR);
      cachedAduPacksAt = Date.now();
    }

    const result = {
      popost_cli_ready: fs.existsSync(path.join(popostSkillDir, 'dist', 'cli.js')),
      total_community: templates.length,
      total_motion_examples: motionExamples.length,
      total_motion_available: curated.total_available,
      signature_motion_count: curated.signature_count,
      total_adu_templates: aduTemplates.length,
      total_adu_packs: cachedAduPacks.length,
      templates,
      motion_examples: motionExamples,
      adu_templates: aduTemplates,
      adu_packs: cachedAduPacks,
    };
    cachedPopostAt = Date.now();
    if (includeBasic) cachedPopostBasic = result;
    else cachedPopostCatalog = result;
    return result;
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

    // Live Curated Motion Sandbox Runtime (Clip Signature WebGL2/Optical FX + 436 HF Three.js/GSAP FX + Libs)
    if (method === 'GET' && pathname.startsWith('/clippro-motion/')) {
      return handleMotionRuntimeRequest({ pathname, urlObj, res, clipproPluginsDir: CLIPPRO_PLUGINS_DIR });
    }

    // Zero-Hallucination #FX Code -> Complete AI Spec + Source Code Endpoint (with private personal file path!)
    const fxSpecMatch = pathname.match(/^\/api\/clippro\/fx\/([^/]+)\/spec$/i);
    if (method === 'GET' && fxSpecMatch) {
      const code = decodeURIComponent(fxSpecMatch[1] || '');
      const popostSkillDir = path.join(CLIPPRO_PLUGINS_DIR, 'popost', 'skills', 'popost');
      const spec = getMotionSpecByCode(code, popostSkillDir);
      if (!spec) {
        sendJson(res, 404, { ok: false, error: `未找到动效编号 ${code}` });
        return true;
      }
      const personalFile = personalFxVault.files?.[spec.code] || spec.abs_path || '';
      sendJson(res, 200, { ...spec, personal_file_path: personalFile, personal_fx_dir: personalFxVault.personal_fx_dir || '' });
      return true;
    }

    // Live ADu 13 Dynamic Video Packs Preview & Static Runtime
    if (method === 'GET' && (pathname.startsWith('/clippro-adu-pack-preview/') || pathname.startsWith('/clippro-adu-pack/'))) {
      return handleAduPackRuntimeRequest({ pathname, res, clipproPluginsDir: CLIPPRO_PLUGINS_DIR });
    }

    const store = getStore();

    if (method === 'GET' && pathname === '/api/clippro/overview') {
      sendJson(res, 200, {
        ok: true,
        ...store.getClipProAssetsOverview(),
        prefs: store.getClipProPrefs(),
        popost_studio: popostStudioState,
        clippro_repo_dir: CLIPPRO_REPO_DIR,
      });
      return true;
    }

    // Shared ClipPro + ClipVault Mode & Workflow Preferences
    if (method === 'GET' && pathname === '/api/clippro/prefs') {
      sendJson(res, 200, { ok: true, prefs: store.getClipProPrefs() });
      return true;
    }
    if ((method === 'PATCH' || method === 'PUT') && pathname === '/api/clippro/prefs') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const prefs = store.saveClipProPrefs(body);
      broadcast('vault_updated', { reason: 'clippro_prefs_updated' });
      sendJson(res, 200, { ok: true, prefs });
      return true;
    }

    // Contextual "Send to Pro" (入 Pro) from ClipVault video card or reading drawer
    if (method === 'POST' && pathname === '/api/clippro/ingest-video') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const videoId = Number(body.video_id || 0);
      if (!videoId) {
        sendJson(res, 400, { ok: false, error: '请提供有效的 video_id' });
        return true;
      }
      const resIngest = store.ingestVideoToPro(videoId, body);
      if (!resIngest) {
        sendJson(res, 404, { ok: false, error: '未找到指定视频条目' });
        return true;
      }
      if (body.deconstruct_mode === 'now' && resIngest.video && resIngest.video.deconstruct_status !== 'done') {
        const it = resIngest.video;
        if ((it.transcript && it.transcript.length >= 25) || (Array.isArray(it.key_points) && it.key_points.length >= 2)) {
          const dec = buildBaselineDeconstruct(it);
          resIngest.video = store.saveVideoDeconstruct(it.id, dec, { status: 'done' });
        }
      }
      broadcast('vault_updated', { reason: 'clippro_video_ingested', video_id: videoId, role: resIngest.role });
      sendJson(res, 200, { ok: true, ...resIngest, stats: store.getClipProAssetsStats() });
      return true;
    }

    // Global Direct Search inside ClipPro across ALL ClipVault videos (knowledge + benchmark) & Distilled Notes
    if (method === 'GET' && pathname === '/api/clippro/search') {
      const q = String(urlObj.searchParams.get('q') || '').trim();
      const limit = Math.max(1, Math.min(80, Number(urlObj.searchParams.get('limit') || 30)));
      const scope = String(urlObj.searchParams.get('scope') || 'all').trim().toLowerCase();
      const videos = store
        .listItems({ q, workspace_scope: scope, status: 'all', compact: true })
        .filter((v) => !v.is_demo)
        .slice(0, limit);
      const notes = store
        .listDistilledNotes({ q })
        .slice(0, 15)
        .map((n) => ({
          id: n.id,
          title: n.title,
          summary: n.summary,
          category: n.category,
          tags: n.tags,
          maturity: n.maturity,
          pinned: n.pinned,
          word_count: n.word_count,
          updated_at: n.updated_at,
        }));
      sendJson(res, 200, { ok: true, q, videos, notes, total_videos: videos.length, total_notes: notes.length });
      return true;
    }

    // Urgent Remake Quick-Intake: paste any URL or title straight into ClipPro
    if (method === 'POST' && pathname === '/api/clippro/quick-intake') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const rawUrl = String(body.url || '').trim();
      const rawTitle = String(body.title || '').trim();
      const note = String(body.note || '').trim();
      if (!rawUrl && !rawTitle) {
        sendJson(res, 400, { ok: false, error: '请粘贴参考视频链接或输入复刻主题' });
        return true;
      }
      const platform = String(body.platform || detectPlatform('', rawUrl) || 'douyin').trim().toLowerCase();
      const title = rawTitle || `急复刻素材（${platform}）`;
      const author = String(body.author || '').trim();
      const vKey = computeVideoKey(platform, rawUrl, author, title);
      const importRes = store.importItems(
        [
          {
            video_key: vKey,
            platform,
            title,
            url: rawUrl,
            author,
            source_list: '急复刻',
            penetration_level: 'L0',
            workspace_scope: 'benchmark',
            deconstruct_status: 'queued_now',
            benchmark_note: note,
            collected_at: getBeijingDateString(),
          },
        ],
        'clippro-intake',
        'ClipPro 急复刻直通导入'
      );
      const itemId = importRes.touched_ids?.[0];
      const item = itemId ? store.getItemById(itemId) : store.listItems({ workspace_scope: 'all', status: 'all' }).find((x) => x.video_key === vKey);
      let ingestRes = null;
      if (item) {
        ingestRes = store.ingestVideoToPro(item.id, {
          role: 'benchmark',
          hide_from_vault: true,
          note,
          deconstruct_mode: 'now',
        });
      }
      broadcast('vault_updated', { reason: 'clippro_quick_intake', id: item?.id });
      sendJson(res, 200, { ok: true, item: ingestRes?.video || item, idea: ingestRes?.idea || null, task: ingestRes?.task || null });
      return true;
    }

    // Benchmark Creator Deep-Dive Studio API (clones & upgrades ClipVault VIP Creator Zone)
    if (method === 'GET' && pathname === '/api/clippro/benchmark/creators') {
      sendJson(res, 200, { ok: true, ...store.getBenchmarkCreatorsDeepDive() });
      return true;
    }
    const benchPatchMatch = pathname.match(/^\/api\/clippro\/benchmark\/creators\/(\d+)$/);
    if ((method === 'PATCH' || method === 'PUT') && benchPatchMatch) {
      const body = JSON.parse((await readBody(req)) || '{}');
      const updated = store.updateFollowedCreator(Number(benchPatchMatch[1]), body);
      if (!updated) {
        sendJson(res, 404, { ok: false, error: '对标博主不存在' });
        return true;
      }
      broadcast('vault_updated', { reason: 'benchmark_creator_updated', id: updated.id });
      sendJson(res, 200, { ok: true, creator: updated });
      return true;
    }

    // Unified Video-Making BGM Listening Deck API (4 video-creation scene boards + video-penetrated tracks, pure audio intelligence!)
    if (method === 'GET' && pathname === '/api/clippro/music-hub') {
      const q = String(urlObj.searchParams.get('q') || '').trim().toLowerCase();
      const statusFilter = String(urlObj.searchParams.get('curation_status') || 'all').trim().toLowerCase();
      const sceneFilter = String(urlObj.searchParams.get('scene_board') || 'all').trim().toLowerCase();
      const savedAssets = store.listClipProMusicAssets();
      const savedByVideoId = new Map();
      const savedByKey = new Map();
      for (const a of savedAssets) {
        if (a.source_video_id) savedByVideoId.set(a.source_video_id, a);
        if (a.source_video_key) savedByKey.set(a.source_video_key, a);
      }

      const combined = [];
      let mIdx = 0;
      for (const a of savedAssets) {
        mIdx += 1;
        const audioAbs = resolveMediaAbs(MEDIA_DIR, a.audio_path) || (a.audio_path && fs.existsSync(a.audio_path) ? a.audio_path : '');
        const instAbs = a.instrumental_path && fs.existsSync(a.instrumental_path) ? a.instrumental_path : '';
        const vocAbs = a.vocals_path && fs.existsSync(a.vocals_path) ? a.vocals_path : '';
        const inferredScene = a.scene_board || (a.source_video_id > 0 || String(a.slug || '').startsWith('qmus_') ? 'penetrated' : 'douyin_cut');
        combined.push({
          ...a,
          scene_board: inferredScene,
          code: `#M${String(mIdx).padStart(2, '0')}`,
          origin: 'clippro_saved',
          audio_abs_path: audioAbs,
          instrumental_abs_path: instAbs,
          vocals_abs_path: vocAbs,
          audio_url: a.audio_path?.startsWith('/api/media/') ? a.audio_path : toClipProFileUrl(a.audio_path) || a.audio_path || '',
          instrumental_url: instAbs ? toClipProFileUrl(a.instrumental_path) || '' : '',
          vocals_url: vocAbs ? toClipProFileUrl(a.vocals_path) || '' : '',
        });
      }

      const vaultItems = store.listItems({ workspace_scope: 'all', status: 'all', compact: true }).filter((v) => !v.is_demo);
      for (const v of vaultItems) {
        const m = v.music_meta;
        if (!m || (!m.local_audio_path && !m.title && !m.bpm)) continue;
        if (savedByVideoId.has(v.id) || savedByKey.has(v.video_key)) continue;
        mIdx += 1;
        const bpmNum = Number(m.bpm || 0);
        const beatConf = Number(m.beat_confidence || 0);
        const vStart = Number(m.viral_start_sec || 0);
        const vEnd = Number(m.viral_end_sec || 0);
        const autoRec = Math.min(96, Math.max(58, Math.round(62 + (bpmNum >= 85 && bpmNum <= 155 ? 14 : 6) + Math.min(14, beatConf * 20) + (Number(v.digg_count || 0) >= 5000 ? 8 : 0))));
        const audioAbs = resolveMediaAbs(MEDIA_DIR, m.local_audio_path || '');
        combined.push({
          id: 0,
          source_video_id: v.id,
          source_video_key: v.video_key,
          code: `#M${String(mIdx).padStart(2, '0')}`,
          origin: 'vault_penetrated',
          title: m.title || `${v.title.slice(0, 26)}（原声）`,
          author: m.author || v.author || '',
          platform: v.platform || '',
          audio_path: m.local_audio_path || '',
          audio_abs_path: audioAbs,
          audio_url: m.local_audio_path || '',
          instrumental_path: '',
          instrumental_abs_path: '',
          instrumental_url: '',
          vocals_path: '',
          vocals_abs_path: '',
          vocals_url: '',
          published_at: v.published_at || v.collected_at || '',
          viral_period: v.collected_at ? `${String(v.collected_at).slice(0, 7)} 热门期` : '',
          viral_start_sec: vStart,
          viral_end_sec: vEnd,
          recommend_score: autoRec,
          recommend_reason: bpmNum > 0 ? `节奏清晰（${Math.round(bpmNum)} BPM）` : '已穿透原声，可由 Agent 补全曲名与热度评估',
          curation_status: 'inbox',
          scene_board: 'penetrated',
          source_url: v.url || '',
          duration_sec: Number(m.duration_sec || 0),
          bpm: bpmNum,
          beat_confidence: beatConf,
          energy_profile: Array.isArray(m.energy_profile) ? m.energy_profile : [],
          beat_markers_sec: Array.isArray(m.beat_markers_sec) ? m.beat_markers_sec : [],
          highlight_beats_sec: Array.isArray(m.highlight_beats_sec) ? m.highlight_beats_sec : [],
          mood_tags: Array.isArray(v.tags) ? v.tags.slice(0, 5) : [],
          digg_count: Number(v.digg_count || 0),
          starred: false,
        });
      }

      const filtered = combined.filter((item) => {
        if (statusFilter && statusFilter !== 'all' && item.curation_status !== statusFilter) return false;
        if (sceneFilter && sceneFilter !== 'all' && item.scene_board !== sceneFilter) return false;
        if (!q) return true;
        const hay = `${item.code} ${item.title} ${item.author} ${item.platform} ${item.scene_board || ''} ${item.chart_source || ''} ${item.viral_period || ''} ${item.recommend_reason || ''} ${(item.mood_tags || []).join(' ')}`.toLowerCase();
        return hay.includes(q);
      });
      filtered.sort(
        (a, b) =>
          Number(a.curation_status === 'discard') - Number(b.curation_status === 'discard') ||
          Number(Boolean(b.starred)) - Number(Boolean(a.starred)) ||
          (b.recommend_score || 0) - (a.recommend_score || 0) ||
          (b.digg_count || 0) - (a.digg_count || 0)
      );

      const radarPrefs = store.getClipProPrefs()?.music_radar || {};
      const sceneCounts = {
        all: combined.length,
        douyin_cut: combined.filter((x) => x.scene_board === 'douyin_cut').length,
        tech_edm: combined.filter((x) => x.scene_board === 'tech_edm').length,
        vlog_mood: combined.filter((x) => x.scene_board === 'vlog_mood').length,
        instrumental: combined.filter((x) => x.scene_board === 'instrumental').length,
        penetrated: combined.filter((x) => x.scene_board === 'penetrated').length,
      };
      sendJson(res, 200, {
        ok: true,
        items: filtered,
        total: filtered.length,
        counts: {
          all: combined.length,
          keep: combined.filter((x) => x.curation_status === 'keep').length,
          inbox: combined.filter((x) => x.curation_status === 'inbox').length,
          discard: combined.filter((x) => x.curation_status === 'discard').length,
          ready_audio: combined.filter((x) => Boolean(x.audio_url || x.audio_abs_path)).length,
        },
        scene_counts: sceneCounts,
        radar_meta: {
          last_sync_at: radarPrefs.last_sync_at || '',
          auto_sync_daily: Boolean(radarPrefs.auto_sync_daily),
          sources: Array.isArray(radarPrefs.sources) && radarPrefs.sources.length
            ? radarPrefs.sources
            : ['wy_short_2026', 'wy_jianying_cut', 'kugou_douyin', 'kugou_kuaishou', 'qq_douyin', 'wy_tech_showcase', 'wy_edm', 'qq_edm', 'wy_vlog_mood', 'qq_shazam', 'wy_talk_pure'],
          last_source_status: radarPrefs.last_source_status || {},
        },
        saved_count: savedAssets.length,
        vault_count: combined.length - savedAssets.length,
      });
      return true;
    }

    // Fast Urgent Music Penetration from Video URL (audio-only, real title, artist, full .m4a, BPM & viral climax seconds!)
    if (method === 'POST' && pathname === '/api/clippro/music/quick-penetrate') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const rawUrl = String(body.url || '').trim();
      if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) {
        sendJson(res, 400, { ok: false, error: '请粘贴有效的视频/音频链接（以 http:// 或 https:// 开头）' });
        return true;
      }
      const py = resolvePythonBin();
      if (!py.ok) {
        sendJson(res, 500, { ok: false, error: '未检测到可用 Python 环境，可一键发给 Agent 代为穿透' });
        return true;
      }
      const penPy = path.resolve(APP_ROOT, 'tools', 'clipvault_penetrate.py');
      const personalMusicDir = path.join(CLIPPRO_DIR, 'personal_assets', 'music');
      fs.mkdirSync(personalMusicDir, { recursive: true });
      const key = `qmus_${crypto.createHash('sha1').update(rawUrl).digest('hex').slice(0, 12)}`;
      const pyRes = await new Promise((resolve) => {
        execFile(
          py.bin,
          [...py.prefixArgs, penPy, '--video-key', key, '--media-root', MEDIA_DIR, '--quick-music-url', rawUrl, '--music-out-dir', personalMusicDir],
          { cwd: APP_ROOT, encoding: 'utf8', timeout: 150_000, maxBuffer: 10 * 1024 * 1024, windowsHide: true },
          (err, stdout, stderr) => {
            const lines = String(stdout || '').trim().split(/\r?\n/).filter(Boolean);
            const last = lines[lines.length - 1] || '';
            try {
              resolve(JSON.parse(last));
              return;
            } catch {}
            resolve({ ok: false, error: (stderr || err?.message || last || '急穿透音乐失败，请一键发给 Agent 穿透').trim().slice(0, 320) });
          }
        );
      });
      if (!pyRes.ok || !pyRes.music) {
        sendJson(res, 400, { ok: false, error: pyRes.error || '未能直接从链接提取音频，请点「发给 Agent 深度穿透」' });
        return true;
      }
      const m = pyRes.music;
      const saved = store.upsertClipProMusicAsset({
        slug: `qmus_${crypto.createHash('sha1').update(rawUrl).digest('hex').slice(0, 12)}`,
        title: String(body.title || m.title || '急穿透曲目').trim(),
        author: String(body.author || m.author || '').trim(),
        platform: detectPlatform('', rawUrl) || 'douyin',
        audio_path: m.audio_abs_path || '',
        published_at: m.published_at || '',
        viral_period: m.viral_period || '',
        viral_start_sec: Number(m.viral_start_sec || 0),
        viral_end_sec: Number(m.viral_end_sec || 0),
        recommend_reason: m.bpm > 0 ? `急穿透原音频 · ${Math.round(m.bpm)} BPM · 黄金高潮 ${Math.round(m.viral_start_sec || 0)}s–${Math.round(m.viral_end_sec || 0)}s` : '急穿透完整原音频',
        curation_status: 'inbox',
        source_url: rawUrl,
        duration_sec: Number(m.duration_sec || 0),
        bpm: Number(m.bpm || 0),
        beat_confidence: Number(m.beat_confidence || 0),
        energy_profile: m.energy_profile || [],
        beat_markers_sec: m.beat_markers_sec || [],
        highlight_beats_sec: m.highlight_beats_sec || [],
      });
      broadcast('vault_updated', { reason: 'clippro_music_quick_penetrated', id: saved?.id });
      sendJson(res, 200, { ok: true, music_asset: saved, audio_abs_path: m.audio_abs_path || '', elapsed_sec: pyRes.elapsed_sec || 0 });
      return true;
    }

    // Video-Making BGM Scene Radar Sync (4 Video-Creator Scene Boards + Balanced Auto-Download Full Audio + Climax!)
    if (method === 'POST' && pathname === '/api/clippro/music/sync-charts') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const scene = ['all', 'douyin_cut', 'tech_edm', 'vlog_mood', 'instrumental'].includes(String(body.scene || 'all').trim())
        ? String(body.scene || 'all').trim()
        : 'all';
      const topN = Math.max(5, Math.min(44, Number(body.top_n || (scene === 'all' ? 28 : 14)) || 28));
      const autoDownload = Math.max(0, Math.min(topN, body.auto_download !== undefined ? Number(body.auto_download) : (scene === 'all' ? 8 : 4)));
      const musicOutDir = path.join(CLIPPRO_DIR, 'personal_assets', 'music');
      fs.mkdirSync(musicOutDir, { recursive: true });

      const pyArgs = [
        '--sync-charts',
        '--scene', scene,
        '--top-n', String(topN),
        '--auto-download', String(autoDownload),
        '--out-dir', musicOutDir,
      ];
      if (Array.isArray(body.sources) && body.sources.length) {
        pyArgs.push('--sources', body.sources.map((s) => String(s).trim()).filter(Boolean).join(','));
      }

      const radarRes = await runAppToolPython({
        appRoot: APP_ROOT,
        scriptName: 'clippro_hot_music_radar.py',
        args: pyArgs,
        timeoutMs: 240_000,
      });

      const existingAll = store.listClipProMusicAssets();
      const existingBySlug = new Map(existingAll.map((a) => [a.slug, a]));
      const savedList = [];
      const freshSlugs = [];

      for (const tr of radarRes.tracks || []) {
        const normKey = `${String(tr.title || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '')}_${String(tr.author || '').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]+/g, '').slice(0, 12)}`;
        const slug = `radar_${crypto.createHash('sha1').update(normKey || tr.title || '').digest('hex').slice(0, 14)}`;
        freshSlugs.push(slug);
        const prev = existingBySlug.get(slug);
        const saved = store.upsertClipProMusicAsset({
          slug,
          title: tr.title,
          author: tr.author,
          platform: tr.platform || 'douyin',
          scene_board: tr.scene_board || prev?.scene_board || 'douyin_cut',
          audio_path: tr.audio_abs_path || prev?.audio_path || '',
          published_at: tr.published_at || prev?.published_at || '',
          viral_period: tr.viral_period || prev?.viral_period || '',
          viral_start_sec: tr.viral_end_sec > tr.viral_start_sec ? tr.viral_start_sec : (prev?.viral_start_sec || 0),
          viral_end_sec: tr.viral_end_sec > tr.viral_start_sec ? tr.viral_end_sec : (prev?.viral_end_sec || 0),
          recommend_score: Number(tr.recommend_score || prev?.recommend_score || 80),
          recommend_reason: tr.recommend_reason || prev?.recommend_reason || '',
          curation_status: prev?.curation_status || 'inbox',
          source_url: tr.source_url || prev?.source_url || '',
          chart_source: tr.chart_source || prev?.chart_source || '',
          chart_rank: Number(tr.chart_rank || prev?.chart_rank || 0),
          bvid: tr.bvid || prev?.bvid || '',
          song_id: tr.song_id || prev?.song_id || '',
          duration_sec: Number(tr.duration_sec || prev?.duration_sec || 0),
          bpm: Number(tr.bpm || prev?.bpm || 0),
          beat_confidence: Number(tr.beat_confidence || prev?.beat_confidence || 0),
          energy_profile: Array.isArray(tr.energy_profile) && tr.energy_profile.length ? tr.energy_profile : (prev?.energy_profile || []),
          beat_markers_sec: Array.isArray(tr.beat_markers_sec) && tr.beat_markers_sec.length ? tr.beat_markers_sec : (prev?.beat_markers_sec || []),
          highlight_beats_sec: Array.isArray(tr.highlight_beats_sec) && tr.highlight_beats_sec.length ? tr.highlight_beats_sec : (prev?.highlight_beats_sec || []),
          mood_tags: Array.isArray(tr.mood_tags) && tr.mood_tags.length ? tr.mood_tags : (prev?.mood_tags || []),
        });
        if (saved) savedList.push(saved);
      }

      // Clean out stale uncurated old-generation listening-chart tracks when refreshing the full Video-BGM radar (keeps user's keep/starred & video-penetrated tracks!)
      let purgedStale = 0;
      if (scene === 'all' && body.replace_legacy !== false && freshSlugs.length >= 10) {
        purgedStale = store.purgeUncuratedRadarMusic(freshSlugs);
      }

      const curPrefs = store.getClipProPrefs() || {};
      store.saveClipProPrefs({
        ...curPrefs,
        music_radar: {
          ...(curPrefs.music_radar || {}),
          last_scene: scene,
          last_sync_at: new Date().toISOString(),
          last_source_status: radarRes.source_status || {},
        },
      });
      broadcast('vault_updated', { reason: 'clippro_music_radar_synced', count: savedList.length, scene });
      sendJson(res, 200, {
        ok: true,
        scene,
        synced_count: savedList.length,
        purged_stale_count: purgedStale,
        scene_counts: radarRes.scene_counts || {},
        downloaded_audio_count: Number(radarRes.downloaded_audio_count || 0),
        source_status: radarRes.source_status || {},
        elapsed_sec: radarRes.elapsed_sec || 0,
      });
      return true;
    }

    // --- Live Video & Creator Trends Radar (Douyin Hot + Bilibili Popular/Tech/Know/Film/AI + GitHub Trending) ---
    if (method === 'GET' && pathname === '/api/clippro/trends') {
      const board = String(urlObj.searchParams.get('board') || 'all').trim().toLowerCase();
      const q = String(urlObj.searchParams.get('q') || '').trim();
      const allItems = store.listClipProTrendItems({ board: 'all' });
      const items = store.listClipProTrendItems({ board, q });
      const counts = {
        all: allItems.length,
        douyin_hot: allItems.filter((x) => x.board === 'douyin_hot').length,
        bili_popular: allItems.filter((x) => x.board === 'bili_popular').length,
        bili_tech: allItems.filter((x) => x.board === 'bili_tech').length,
        bili_know: allItems.filter((x) => x.board === 'bili_know').length,
        bili_film: allItems.filter((x) => x.board === 'bili_film').length,
        bili_ai: allItems.filter((x) => x.board === 'bili_ai').length,
        github_ai: allItems.filter((x) => x.board === 'github_ai').length,
      };
      const tMeta = store.getClipProPrefs()?.trends_radar || {};
      const lastSyncAt = tMeta.last_sync_at || (allItems[0]?.synced_at || '');
      const intervalDays = Math.max(1, Math.min(30, Number(tMeta.interval_days || 7) || 7));
      const autoSyncEnabled = tMeta.auto_sync_enabled !== undefined ? Boolean(tMeta.auto_sync_enabled) : true;
      const lastMs = lastSyncAt ? Date.parse(lastSyncAt) : 0;
      const nextSyncAt = autoSyncEnabled && lastMs ? new Date(lastMs + intervalDays * 86400 * 1000).toISOString() : '';
      sendJson(res, 200, {
        ok: true,
        items,
        total: items.length,
        counts,
        radar_meta: {
          last_sync_at: lastSyncAt,
          auto_sync_enabled: autoSyncEnabled,
          interval_days: intervalDays,
          next_sync_at: nextSyncAt,
          board_status: tMeta.board_status || {},
        },
      });
      return true;
    }

    if (method === 'PATCH' && pathname === '/api/clippro/trends/schedule') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const curPrefs = store.getClipProPrefs() || {};
      const curMeta = curPrefs.trends_radar || {};
      const nextInterval = body.interval_days !== undefined
        ? Math.max(1, Math.min(30, Number(body.interval_days) || 7))
        : (curMeta.interval_days || 7);
      const nextEnabled = body.auto_sync_enabled !== undefined
        ? Boolean(body.auto_sync_enabled)
        : (curMeta.auto_sync_enabled !== undefined ? Boolean(curMeta.auto_sync_enabled) : true);
      const nextMeta = {
        ...curMeta,
        auto_sync_enabled: nextEnabled,
        interval_days: nextInterval,
      };
      store.saveClipProPrefs({ ...curPrefs, trends_radar: nextMeta });
      const lastMs = nextMeta.last_sync_at ? Date.parse(nextMeta.last_sync_at) : 0;
      sendJson(res, 200, {
        ok: true,
        radar_meta: {
          ...nextMeta,
          next_sync_at: nextEnabled && lastMs ? new Date(lastMs + nextInterval * 86400 * 1000).toISOString() : '',
        },
      });
      return true;
    }

    if (method === 'POST' && pathname === '/api/clippro/trends/enrich') {
      const body = JSON.parse((await readBody(req)) || '{}');
      // Mode 1: Batch writeback from connected AI Agent (zh_what / zh_why_hot / zh_video_angle / zh_category)
      if (Array.isArray(body.items) && body.items.length > 0) {
        const updated = [];
        for (const it of body.items) {
          if (!it || !it.uid) continue;
          const resItem = store.updateClipProTrendDetail(String(it.uid), {
            ...(it.detail && typeof it.detail === 'object' ? it.detail : it),
            source: 'agent',
          });
          if (resItem) updated.push(resItem);
        }
        broadcast('vault_updated', { reason: 'clippro_trends_enriched', count: updated.length });
        sendJson(res, 200, { ok: true, updated_count: updated.length, items: updated });
        return true;
      }
      // Mode 2: On-demand deep fetch for a single GitHub repo card when user expands details
      const uid = String(body.uid || '').trim();
      const repo = String(body.repo || uid.replace(/^github_ai:/, '')).trim();
      if (!uid || !repo.includes('/')) {
        sendJson(res, 400, { ok: false, error: '请提供有效的 GitHub 项目 uid 与 owner/repo' });
        return true;
      }
      const deepRes = await runAppToolPython({
        appRoot: APP_ROOT,
        scriptName: 'clippro_video_trends_radar.py',
        args: ['--repo-detail', repo],
        timeoutMs: 30_000,
      });
      const updatedItem = store.updateClipProTrendDetail(uid, deepRes.detail || {});
      broadcast('vault_updated', { reason: 'clippro_trend_detail_fetched', uid });
      sendJson(res, 200, { ok: true, item: updatedItem, detail: deepRes.detail || {}, elapsed_sec: deepRes.elapsed_sec || 0 });
      return true;
    }

    if (method === 'POST' && pathname === '/api/clippro/trends/sync') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const boards = Array.isArray(body.boards) && body.boards.length
        ? body.boards.map((b) => String(b).trim()).filter(Boolean)
        : ['douyin_hot', 'bili_popular', 'bili_tech', 'bili_know', 'bili_film', 'bili_ai', 'github_ai'];
      const lim = Math.max(6, Math.min(28, Number(body.limit_per_board || 16) || 16));

      const radarRes = await runAppToolPython({
        appRoot: APP_ROOT,
        scriptName: 'clippro_video_trends_radar.py',
        args: ['--boards', boards.join(','), '--limit-per-board', String(lim)],
        timeoutMs: 90_000,
      });

      const okBoards = Object.entries(radarRes.board_status || {})
        .filter(([, st]) => st && st.ok && (st.count || 0) > 0)
        .map(([k]) => k);
      const saved = store.replaceClipProTrendItems(radarRes.items || [], okBoards);

      const curPrefs = store.getClipProPrefs() || {};
      const prevTrendsMeta = curPrefs.trends_radar || {};
      store.saveClipProPrefs({
        ...curPrefs,
        trends_radar: {
          auto_sync_enabled: prevTrendsMeta.auto_sync_enabled !== undefined ? Boolean(prevTrendsMeta.auto_sync_enabled) : true,
          interval_days: Math.max(1, Math.min(30, Number(prevTrendsMeta.interval_days || 7) || 7)),
          last_sync_at: radarRes.synced_at || new Date().toISOString(),
          board_status: radarRes.board_status || {},
        },
      });
      broadcast('vault_updated', { reason: 'clippro_trends_synced', count: saved.length });
      sendJson(res, 200, {
        ok: true,
        synced_count: (radarRes.items || []).length,
        total_stored: saved.length,
        board_status: radarRes.board_status || {},
        elapsed_sec: radarRes.elapsed_sec || 0,
      });
      return true;
    }

    // Download & Analyze Full Original Audio for Any Pending Track in the Listening Deck
    const musicDlMatch = pathname.match(/^\/api\/clippro\/music\/(\d+)\/download-audio$/);
    if (method === 'POST' && musicDlMatch) {
      const id = Number(musicDlMatch[1]);
      const item = store.getClipProMusicAssetById(id);
      if (!item) {
        sendJson(res, 404, { ok: false, error: '未找到指定音乐曲目' });
        return true;
      }
      const musicOutDir = path.join(CLIPPRO_DIR, 'personal_assets', 'music');
      fs.mkdirSync(musicOutDir, { recursive: true });
      const args = [
        '--download-single',
        '--title', item.title,
        '--author', item.author || '',
        '--out-dir', musicOutDir,
      ];
      if (item.bvid) args.push('--bvid', item.bvid);
      if (item.song_id) args.push('--song-id', item.song_id);

      const dl = await runAppToolPython({
        appRoot: APP_ROOT,
        scriptName: 'clippro_hot_music_radar.py',
        args,
        timeoutMs: 90_000,
      });
      const updated = store.updateClipProMusicAsset(id, {
        audio_path: dl.audio_abs_path || item.audio_path,
        bvid: dl.matched_bvid || item.bvid,
        duration_sec: dl.duration_sec || item.duration_sec,
        bpm: dl.bpm || item.bpm,
        beat_confidence: dl.beat_confidence || item.beat_confidence,
        energy_profile: dl.energy_profile?.length ? dl.energy_profile : item.energy_profile,
        highlight_beats_sec: dl.highlight_beats_sec?.length ? dl.highlight_beats_sec : item.highlight_beats_sec,
        viral_start_sec: dl.viral_end_sec > dl.viral_start_sec ? dl.viral_start_sec : item.viral_start_sec,
        viral_end_sec: dl.viral_end_sec > dl.viral_start_sec ? dl.viral_end_sec : item.viral_end_sec,
      });
      broadcast('vault_updated', { reason: 'clippro_music_audio_ready', id });
      sendJson(res, 200, { ok: true, music_asset: updated, audio_abs_path: dl.audio_abs_path || '', elapsed_sec: dl.elapsed_sec || 0 });
      return true;
    }

    // Save / Toggle Daily Auto-Sync Setting for Multi-Platform Hot Music Radar
    if (method === 'PATCH' && pathname === '/api/clippro/music/radar-schedule') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const curPrefs = store.getClipProPrefs() || {};
      const nextRadar = {
        ...(curPrefs.music_radar || {}),
        ...(body.auto_sync_daily !== undefined ? { auto_sync_daily: Boolean(body.auto_sync_daily) } : {}),
        ...(Array.isArray(body.sources) ? { sources: body.sources } : {}),
      };
      store.saveClipProPrefs({ ...curPrefs, music_radar: nextRadar });
      sendJson(res, 200, { ok: true, radar_meta: nextRadar });
      return true;
    }

    // --- Atomic Video Fragment Unpacking & Remake Vault (#S1, #S2...) ---
    const hydrateFragForClient = (f) => {
      if (!f) return null;
      return {
        ...f,
        clip_mp4_url: f.clip_mp4_path ? toClipProFileUrl(f.clip_mp4_path) : '',
        clip_audio_url: f.clip_audio_path ? toClipProFileUrl(f.clip_audio_path) : '',
        keyframes: (f.keyframes || []).map((k) => ({
          ...k,
          url: k.abs_path ? toClipProFileUrl(k.abs_path) : k.url || '',
        })),
      };
    };

    if (method === 'GET' && pathname === '/api/clippro/fragments') {
      const q = urlObj.searchParams.get('q') || '';
      const roleTag = urlObj.searchParams.get('role_tag') || 'all';
      const sourceVideoId = Number(urlObj.searchParams.get('source_video_id') || 0);
      const list = store.listClipProFragments({ q, role_tag: roleTag, source_video_id: sourceVideoId }).map(hydrateFragForClient);
      sendJson(res, 200, { ok: true, fragments: list, total: list.length });
      return true;
    }

    function parseClockLoose(raw) {
      if (typeof raw === 'number' && Number.isFinite(raw)) return Math.max(0, raw);
      const s = String(raw || '').trim();
      if (!s) return 0;
      const m = s.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
      if (m) {
        if (m[3] !== undefined) return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
        return Number(m[1]) * 60 + Number(m[2]);
      }
      const n = Number(s.replace(/[^\d.]/g, ''));
      return Number.isFinite(n) ? Math.max(0, n) : 0;
    }

    function planAutoHighlightSegments(video, maxFragments = 3) {
      const totalDur = Math.max(12, parseClockLoose(video.duration) || Number(video.music_meta?.duration_sec || 0) || 60);
      const cap = totalDur < 26 ? Math.min(2, maxFragments) : Math.max(2, Math.min(4, Number(maxFragments || 3)));
      const picks = [];
      const addPick = (start, end, roleTag, titleHint, techHint = '') => {
        const s = Math.max(0, Math.min(totalDur - 3, Math.round(start * 10) / 10));
        let e = Math.min(totalDur, Math.max(s + 4, Math.round(end * 10) / 10));
        if (e - s > 15) e = Math.min(totalDur, Math.round((s + 13) * 10) / 10);
        if (e - s < 3) return;
        // Prevent overlapping duplicate slices
        if (picks.some((p) => Math.max(p.start_sec, s) < Math.min(p.end_sec, e) - 1.5)) return;
        picks.push({
          start_sec: s,
          end_sec: e,
          role_tag: roleTag,
          title: `${roleTag} · ${String(titleHint || video.title || '精华').slice(0, 18)}`,
          technique_notes: techHint,
        });
      };

      const segs = Array.isArray(video.deconstruct?.pacing_segments) ? video.deconstruct.pacing_segments : [];
      if (segs.length >= 2) {
        const first = segs[0];
        addPick(parseClockLoose(first.start), Math.max(parseClockLoose(first.end), parseClockLoose(first.start) + 9), '黄金开场钩子', first.summary || video.title, 'AI 识别原片黄金开场钩子段');
        if (segs.length >= 3) {
          const mid = segs[Math.floor(segs.length / 2)];
          addPick(parseClockLoose(mid.start), parseClockLoose(mid.end), '视觉实证', mid.summary || video.title, 'AI 识别中段核心干货与视觉实证');
        }
        const last = segs[segs.length - 1];
        const ls = parseClockLoose(last.start);
        const le = parseClockLoose(last.end) || totalDur;
        addPick(Math.max(ls, le - 12), le, segs.length >= 4 ? '情绪反转' : '金句收口', last.summary || video.title, 'AI 识别结尾高潮或转化收口');
      }

      if (picks.length < cap) {
        const kps = Array.isArray(video.key_points) ? video.key_points : [];
        const timed = kps
          .map((kp) => {
            const m = String(kp).match(/\[?(\d{1,2}:\d{2})\]?\s*(.*)/);
            return m ? { sec: parseClockLoose(m[1]), text: (m[2] || '').trim() } : null;
          })
          .filter(Boolean);

        // 1) Opening hook
        if (picks.length === 0) {
          const hookText = timed[0]?.text || video.tldr || video.title;
          addPick(0, Math.min(10, totalDur * 0.35), '黄金开场钩子', hookText, '前 10 秒黄金钩子与节奏确立');
        }
        // 2) Music climax or mid highlight
        const vm = video.music_meta || {};
        if (picks.length < cap && Number(vm.viral_end_sec || 0) > Number(vm.viral_start_sec || 0) + 3) {
          addPick(Number(vm.viral_start_sec), Math.min(Number(vm.viral_end_sec), Number(vm.viral_start_sec) + 12), '情绪反转', video.title, '自动锁定配乐能量高潮与情绪爆发段');
        }
        if (picks.length < cap && timed.length >= 2) {
          const midKp = timed[Math.floor(timed.length / 2)];
          addPick(midKp.sec, midKp.sec + 11, '视觉实证', midKp.text || video.title, '中段核心实证/高密度信息切换段');
        }
        if (picks.length < cap && totalDur >= 24) {
          const tailStart = Math.max(totalDur * 0.68, totalDur - 12);
          addPick(tailStart, totalDur, '金句收口', timed[timed.length - 1]?.text || video.title, '结尾金句收口与高完播拉动段');
        }
      }

      if (picks.length === 0) {
        addPick(0, Math.min(10, totalDur), '黄金开场钩子', video.title, '前 10 秒开场钩子');
        if (totalDur >= 22) {
          addPick(Math.round(totalDur * 0.42), Math.round(totalDur * 0.42) + 10, '视觉实证', video.title, '中段核心演示段');
        }
      }
      return picks.slice(0, cap);
    }

    async function unpackOneFragmentForVideo(video, videoAbs, opts = {}) {
      const startSec = Math.max(0, Number(opts.start_sec || 0));
      const endSec = Math.max(startSec + 1, Number(opts.end_sec || startSec + 10));
      const roleTag = String(opts.role_tag || '高能片段').trim().slice(0, 32) || '高能片段';
      const fragTitle = String(opts.title || `${roleTag} · ${video.title.slice(0, 18)} (${fmtClockShort(startSec)}–${fmtClockShort(endSec)})`).trim();
      const folderName = safeAssetFilename(`${video.title.slice(0, 16)}_${fragTitle.slice(0, 18)}_${Math.round(startSec)}s-${Math.round(endSec)}s`, 56);
      const packDir = path.join(CLIPPRO_DIR, 'personal_assets', 'fragments', folderName);
      fs.mkdirSync(packDir, { recursive: true });

      const cutRes = await runAppToolPython({
        appRoot: APP_ROOT,
        scriptName: 'clippro_fragment_unpacker.py',
        args: [
          '--video', videoAbs,
          '--start', String(startSec),
          '--end', String(endSec),
          '--out-dir', packDir,
          '--name', safeAssetFilename(fragTitle, 28),
        ],
        timeoutMs: 120_000,
      });

      const transcriptExcerpt = String(opts.transcript_excerpt || '').trim() || extractTranscriptSlice(video, cutRes.start_sec, cutRes.end_sec);
      const techniqueNotes = String(opts.technique_notes || '').trim() || `精准原子片段（${fmtClockShort(cutRes.start_sec)}–${fmtClockShort(cutRes.end_sec)}，共 ${cutRes.duration_sec}s），保留原片运镜、切镜节奏与构图，仅替换我方选题文案与素材。`;
      const fxCodes = Array.isArray(opts.fx_codes) ? opts.fx_codes.map((x) => String(x).trim().toUpperCase()).filter(Boolean) : [];

      const linkedFx = [];
      if (fxCodes.length > 0) {
        const fxVaultDir = path.join(CLIPPRO_DIR, 'personal_assets', 'fx');
        if (fs.existsSync(fxVaultDir)) {
          const allFx = fs.readdirSync(fxVaultDir);
          for (const code of fxCodes) {
            const norm = code.replace(/^#/, '');
            const matched = allFx.find((fn) => fn.toUpperCase().startsWith(`${norm}_`));
            if (matched) {
              const dst = path.join(packDir, matched);
              if (hardLinkOrCopy(path.join(fxVaultDir, matched), dst)) linkedFx.push({ code: `#${norm}`, path: dst, name: matched });
            }
          }
        }
      }

      const mdLines = [
        `# 【ClipPro 原子片段复刻包】${fragTitle}`,
        '',
        `- 片段定位标签：**${roleTag}**`,
        `- 截取区间：\`${fmtClockShort(cutRes.start_sec)} – ${fmtClockShort(cutRes.end_sec)}\`（精准时长 **${cutRes.duration_sec} 秒** · ${cutRes.width}×${cutRes.height} @ ${cutRes.fps}fps）`,
        `- 来源原片：#V${video.id} · ${video.title}（@${video.author || '未知'} · ${video.platform || ''}）`,
        `- **片段独立 MP4 原片**：\`${cutRes.clip_mp4_path}\``,
        cutRes.clip_audio_path ? `- **片段独立原音频**：\`${cutRes.clip_audio_path}\`${cutRes.bpm ? `（实测 ${cutRes.bpm} BPM）` : ''}` : '',
        linkedFx.length ? `- **配套私有高阶动效源码**：${linkedFx.map((x) => `${x.code} (\`${x.path}\`)`).join('、')}` : '',
        '',
        '## 1. 仅此片段内的逐字稿 / 要点',
        transcriptExcerpt || '（纯视觉/无口播高能片段，请直接参考下方逐帧画面与片段原片 MP4）',
        '',
        '## 2. 镜头手法与复刻要点',
        techniqueNotes,
        '',
        `## 3. 密集分镜参考帧（共 ${cutRes.keyframes?.length || 0} 帧）`,
        ...(cutRes.keyframes || []).map((k) => `- 帧 #${k.index} [${k.time} · 片段第 ${k.rel_sec}s]：\`${k.abs_path}\``),
        '',
        '---',
        '> 给 AI Agent 的执行说明：主人只想**精准复刻这一小段（而非整条视频）**。请直接查看片段原片 MP4 与密集分镜帧，还原其节奏、构图、转场与动效质感，替换为我方主题内容。',
      ].filter((x) => x !== '');

      const cleanBase = safeAssetFilename(fragTitle, 32);
      const packMdPath = path.join(packDir, `${cleanBase}_片段复刻包.md`);
      const packJsonPath = path.join(packDir, `${cleanBase}_片段契约.json`);
      fs.writeFileSync(packMdPath, mdLines.join('\n'), 'utf8');
      fs.writeFileSync(
        packJsonPath,
        JSON.stringify(
          {
            title: fragTitle,
            role_tag: roleTag,
            source_video_id: video.id,
            source_video_title: video.title,
            source_author: video.author || '',
            start_sec: cutRes.start_sec,
            end_sec: cutRes.end_sec,
            duration_sec: cutRes.duration_sec,
            clip_mp4_path: cutRes.clip_mp4_path,
            clip_audio_path: cutRes.clip_audio_path,
            keyframes: cutRes.keyframes || [],
            transcript_excerpt: transcriptExcerpt,
            technique_notes: techniqueNotes,
            fx_codes: fxCodes,
            linked_fx: linkedFx,
          },
          null,
          2
        ),
        'utf8'
      );

      const saved = store.upsertClipProFragment({
        source_video_id: video.id,
        source_video_title: video.title,
        source_author: video.author || '',
        platform: video.platform || '',
        title: fragTitle,
        role_tag: roleTag,
        start_sec: cutRes.start_sec,
        end_sec: cutRes.end_sec,
        duration_sec: cutRes.duration_sec,
        width: cutRes.width,
        height: cutRes.height,
        fps: cutRes.fps,
        clip_mp4_path: cutRes.clip_mp4_path,
        clip_audio_path: cutRes.clip_audio_path,
        pack_dir: packDir,
        pack_md_path: packMdPath,
        keyframes: cutRes.keyframes || [],
        transcript_excerpt: transcriptExcerpt,
        technique_notes: techniqueNotes,
        fx_codes: fxCodes,
        bpm: cutRes.bpm || 0,
      });

      return { saved, packDir, packMdPath, cutRes };
    }

    if (method === 'POST' && pathname === '/api/clippro/fragments/unpack') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const videoId = Number(body.video_id || 0);
      const video = videoId > 0 ? store.getItemById(videoId) : null;
      if (!video) {
        sendJson(res, 404, { ok: false, error: '未找到指定视频，无法拆封片段' });
        return true;
      }
      const videoAbs = resolveMediaAbs(MEDIA_DIR, video.local_video_path || '');
      if (!videoAbs || !fs.existsSync(videoAbs)) {
        sendJson(res, 400, { ok: false, error: '该视频尚未缓存本地 MP4，无法真切出片段原片' });
        return true;
      }
      const { saved, packDir, packMdPath, cutRes } = await unpackOneFragmentForVideo(video, videoAbs, body);
      broadcast('vault_updated', { reason: 'clippro_fragment_unpacked', id: saved?.id });
      sendJson(res, 200, {
        ok: true,
        fragment: hydrateFragForClient(saved),
        pack_dir: packDir,
        pack_md_path: packMdPath,
        clip_mp4_path: cutRes.clip_mp4_path,
        elapsed_sec: cutRes.elapsed_sec || 0,
      });
      return true;
    }

    // Smart Auto-Unpack: reasonably extracts 2-3 highest-value non-overlapping highlights (Hook + Proof + Climax) in 1 click!
    if (method === 'POST' && pathname === '/api/clippro/fragments/auto-unpack') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const videoId = Number(body.video_id || 0);
      const video = videoId > 0 ? store.getItemById(videoId) : null;
      if (!video) {
        sendJson(res, 404, { ok: false, error: '未找到指定视频，无法自动拆封' });
        return true;
      }
      const videoAbs = resolveMediaAbs(MEDIA_DIR, video.local_video_path || '');
      if (!videoAbs || !fs.existsSync(videoAbs)) {
        sendJson(res, 400, { ok: false, error: '该视频尚未缓存本地 MP4，请先在 ClipVault 缓存原片后再拆封' });
        return true;
      }
      const t0 = Date.now();
      const maxFragments = Math.max(2, Math.min(4, Number(body.max_fragments || 3)));
      const planned = planAutoHighlightSegments(video, maxFragments);
      const unpacked = [];
      for (const seg of planned) {
        try {
          const { saved } = await unpackOneFragmentForVideo(video, videoAbs, {
            ...seg,
            fx_codes: Array.isArray(body.fx_codes) ? body.fx_codes : [],
          });
          if (saved) unpacked.push(hydrateFragForClient(saved));
        } catch {}
      }
      if (unpacked.length === 0) {
        sendJson(res, 500, { ok: false, error: '自动拆封未能切出有效片段，请检查本地 MP4 文件是否完整' });
        return true;
      }
      broadcast('vault_updated', { reason: 'clippro_fragments_auto_unpacked', video_id: video.id, count: unpacked.length });
      sendJson(res, 200, {
        ok: true,
        count: unpacked.length,
        fragments: unpacked,
        elapsed_sec: Number(((Date.now() - t0) / 1000).toFixed(2)),
      });
      return true;
    }

    const fragIdMatch = pathname.match(/^\/api\/clippro\/fragments\/(\d+)$/);
    if (fragIdMatch) {
      const id = Number(fragIdMatch[1]);
      if (method === 'PATCH' || method === 'PUT') {
        const body = JSON.parse((await readBody(req)) || '{}');
        const updated = store.updateClipProFragment(id, body);
        if (!updated) {
          sendJson(res, 404, { ok: false, error: '片段不存在' });
          return true;
        }
        broadcast('vault_updated', { reason: 'clippro_fragment_updated', id });
        sendJson(res, 200, { ok: true, fragment: hydrateFragForClient(updated) });
        return true;
      }
      if (method === 'DELETE') {
        const existing = store.getClipProFragmentById(id);
        const ok = store.deleteClipProFragment(id);
        if (ok && existing?.pack_dir && existing.pack_dir.includes('personal_assets') && fs.existsSync(existing.pack_dir)) {
          try { fs.rmSync(existing.pack_dir, { recursive: true, force: true }); } catch {}
        }
        broadcast('vault_updated', { reason: 'clippro_fragment_deleted', id });
        sendJson(res, 200, { ok });
        return true;
      }
    }

    // Export Cleanly Named Video Remake Pack (视频复刻包: matching filename .md + blueprint .json + linked audio!)
    if (method === 'POST' && pathname === '/api/clippro/remake-pack/export') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const videoId = Number(body.video_id || 0);
      const templateId = Number(body.template_id || 0);
      const video = videoId > 0 ? store.getItemById(videoId) : null;
      const tpl = templateId > 0 ? store.getClipProTemplateById(templateId) : null;
      if (!video && !tpl) {
        sendJson(res, 400, { ok: false, error: '请指定 video_id 或 template_id 以导出视频复刻包' });
        return true;
      }
      const refVideo = video || (tpl?.source_video_id ? store.getItemById(tpl.source_video_id) : null);
      const baseTitle = safeAssetFilename(tpl?.name || refVideo?.title || '未命名爆款', 36);
      const packDir = path.join(CLIPPRO_DIR, 'personal_assets', 'remake_packs', `${baseTitle}_视频复刻包`);
      fs.mkdirSync(packDir, { recursive: true });

      const bp = tpl?.spec?.blueprint || null;
      const jsonPath = path.join(packDir, `${baseTitle}_蓝图契约.json`);
      if (bp) {
        fs.writeFileSync(jsonPath, JSON.stringify({ ...bp, slots: tpl?.slots || bp.slots || [] }, null, 2), 'utf8');
      }

      let linkedAudioPath = '';
      const audioSrc = resolveMediaAbs(MEDIA_DIR, refVideo?.music_meta?.local_audio_path || '');
      if (audioSrc && fs.existsSync(audioSrc)) {
        const audioTitle = safeAssetFilename(refVideo?.music_meta?.title || baseTitle, 28);
        const dst = path.join(packDir, `${audioTitle}_原音频${path.extname(audioSrc) || '.m4a'}`);
        if (hardLinkOrCopy(audioSrc, dst)) linkedAudioPath = dst;
      }

      // Hard-link any selected private FX source files right into the pack folder so Agent gets real files directly!
      const fxCodes = Array.isArray(body.fx_codes) ? body.fx_codes.map((c) => String(c || '').trim().toUpperCase()).filter(Boolean) : [];
      const linkedFxFiles = [];
      if (fxCodes.length > 0) {
        const fxVaultDir = path.join(CLIPPRO_DIR, 'personal_assets', 'fx');
        if (fs.existsSync(fxVaultDir)) {
          const allFxFiles = fs.readdirSync(fxVaultDir);
          for (const code of fxCodes) {
            const norm = code.replace(/^#/, '');
            const matched = allFxFiles.find((f) => f.toUpperCase().startsWith(`${norm}_`));
            if (matched) {
              const src = path.join(fxVaultDir, matched);
              const dst = path.join(packDir, matched);
              if (hardLinkOrCopy(src, dst)) linkedFxFiles.push({ code: `#${norm}`, file: dst, name: matched });
            }
          }
        }
      }

      const keyframeAbsPaths = Array.isArray(refVideo?.keyframes)
        ? refVideo.keyframes
            .map((kf) => ({
              time: kf.time || kf.label || '',
              abs: resolveMediaAbs(MEDIA_DIR, kf.path || kf.src || ''),
            }))
            .filter((x) => x.abs && fs.existsSync(x.abs))
        : [];

      const mdLines = [
        `# 【ClipPro 视频复刻包】${tpl?.name || refVideo?.title || ''}`,
        '',
        `- 来源视频：${refVideo ? `#V${refVideo.id} · @${refVideo.author || '未知'} (${refVideo.platform || ''}) · 时长 ${refVideo.duration || '—'}` : '独立视频蓝图'}`,
        refVideo?.local_video_path ? `- 本地原片路径：\`${resolveMediaAbs(MEDIA_DIR, refVideo.local_video_path) || refVideo.local_video_path}\`` : '',
        linkedAudioPath ? `- 配套原音频：\`${linkedAudioPath}\`${refVideo?.music_meta?.bpm ? `（BPM ${Math.round(refVideo.music_meta.bpm)}，高潮 ${refVideo.music_meta.viral_start_sec || 0}s–${refVideo.music_meta.viral_end_sec || 0}s）` : ''}` : '',
        bp ? `- 蓝图契约文件：\`${jsonPath}\`` : '',
        linkedFxFiles.length > 0 ? `- 配套私有高阶动效源码（已随包打包）：${linkedFxFiles.map((x) => `${x.code} (\`${x.file}\`)`).join('、')}` : '',
        keyframeAbsPaths.length > 0 ? `- 关键帧视觉参考（${keyframeAbsPaths.length} 帧）：${keyframeAbsPaths.slice(0, 6).map((k) => `${k.time ? `[${k.time}] ` : ''}\`${k.abs}\``).join(' ; ')}` : '',
        '',
      ].filter((x) => x !== '');

      if (refVideo?.deconstruct) {
        const d = refVideo.deconstruct;
        mdLines.push('## 1. 爆款钩子与结构剖析', `- 黄金钩子类型：${d.hook_type || '未标'}`, `- 开场钩子原句：${d.hook_line || refVideo.tldr || ''}`, '');
        if (Array.isArray(d.pacing_segments) && d.pacing_segments.length) {
          mdLines.push('### 情绪与节奏切片');
          d.pacing_segments.forEach((s) => mdLines.push(`- **${s.phase}** (${s.start}–${s.end})：${s.summary}`));
          mdLines.push('');
        }
      }
      if (bp?.segments?.length) {
        mdLines.push('## 2. 逆向视频模板蓝图（锁定骨架）', `- 画幅：${bp.canvas?.aspect_ratio || '9:16'} · 总镜数：${bp.pacing?.total_cuts || 0} 镜 · 均镜 ${bp.pacing?.avg_shot_sec || 0}s`);
        bp.segments.forEach((s, i) => mdLines.push(`${i + 1}. **${s.role_zh}** (${s.start_sec}s–${s.end_sec}s · ${s.shot_count}镜 · 推荐动效 ${s.recommended_fx || '#FX01'})：${s.cue || ''}`));
        mdLines.push('');
        const slots = tpl?.slots?.length ? tpl.slots : bp.slots || [];
        if (slots.length) {
          mdLines.push('### 可替换槽位内容');
          slots.forEach((sl) => mdLines.push(`- **${sl.label || sl.key}**：${sl.value || sl.example || ''}`));
          mdLines.push('');
        }
      }
      if (Array.isArray(body.act_comparisons) && body.act_comparisons.length > 0) {
        mdLines.push('## 2.5 逐幕对照复刻表（原片手法 ⇄ 我方替换内容）');
        body.act_comparisons.forEach((act, idx) => {
          mdLines.push(
            `### 第 ${idx + 1} 幕 · ${act.phase || `分幕${idx + 1}`} (${act.timeRange || '00:00'}${act.fx ? ` · 动效 ${act.fx}` : ''})`,
            `- 原片要点与手法：${act.sourceText || '—'}`,
            `- 我方复刻文案/镜头：${act.myCopy || '（请 Agent 结合主人账号人设补齐）'}`,
            ''
          );
        });
      }
      if (body.remix_script) {
        mdLines.push('## 3. 我的二创口播脚本', String(body.remix_script).trim(), '');
      } else if (refVideo?.deconstruct?.remix_skeleton) {
        mdLines.push('## 3. 二创复刻脚本骨架', refVideo.deconstruct.remix_skeleton, '');
      }
      if (refVideo?.transcript) {
        mdLines.push('## 4. 原片逐字稿参考', refVideo.transcript.slice(0, 4500), '');
      }
      mdLines.push('---', '> 给 AI Agent 的执行说明：本复刻包内所有文件路径与动效编号（#FX）均已对应本机真实文件；如需读取动效源码请调 `clippro_get_fx_spec(code)`。');

      const mdText = mdLines.join('\n');
      const mdPath = path.join(packDir, `${baseTitle}_视频复刻包.md`);
      fs.writeFileSync(mdPath, mdText, 'utf8');

      sendJson(res, 200, {
        ok: true,
        pack_dir: packDir,
        pack_md_path: mdPath,
        pack_json_path: bp ? jsonPath : '',
        linked_audio_path: linkedAudioPath,
        linked_fx_files: linkedFxFiles,
        keyframe_count: keyframeAbsPaths.length,
        filename: path.basename(mdPath),
        markdown: mdText,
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

    // Curated Motion Arsenal + ADu 13 Dynamic Video Packs + Popost Graphic Layout Catalog
    if (method === 'GET' && pathname === '/api/clippro/popost/catalog') {
      const prefs = store.getClipProPrefs();
      const includeBasic = urlObj.searchParams.get('include_basic') === '1' || Boolean(prefs.show_basic_motions);
      const cat = loadPopostCatalog(urlObj.searchParams.get('refresh') === '1', includeBasic);
      const pinnedPopost = new Set(prefs.pinned_popost_ids || []);
      const pinnedMotion = new Set(prefs.pinned_motion_ids || []);
      const q = String(urlObj.searchParams.get('q') || '').trim().toLowerCase();
      const platform = String(urlObj.searchParams.get('platform') || 'all').trim().toLowerCase();
      const category = String(urlObj.searchParams.get('category') || 'all').trim();
      const limit = Math.max(1, Math.min(250, Number(urlObj.searchParams.get('limit') || 80)));

      const templatesAnnotated = cat.templates
        .map((t) => ({ ...t, pinned: pinnedPopost.has(t.id) }))
        .filter((t) => {
          if (platform !== 'all' && t.platform !== platform) return false;
          if (category !== 'all' && t.category !== category) return false;
          if (q) {
            const hay = `${t.code} ${t.id} ${t.name_zh} ${t.name_en} ${t.category} ${t.summary} ${t.use_when} ${(t.goals || []).join(' ')}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        })
        .sort((a, b) => Number(b.pinned) - Number(a.pinned));

      const motionsAnnotated = cat.motion_examples
        .map((m) => ({
          ...m,
          pinned: pinnedMotion.has(m.id),
          personal_file_path: personalFxVault.files?.[m.code] || m.abs_path || '',
        }))
        .sort((a, b) => Number(b.pinned) - Number(a.pinned) || Number(Boolean(b.is_signature)) - Number(Boolean(a.is_signature)));

      sendJson(res, 200, {
        ok: true,
        personal_fx_dir: personalFxVault.personal_fx_dir || '',
        popost_cli_ready: cat.popost_cli_ready,
        total_community: cat.total_community,
        total_motion_available: cat.total_motion_available,
        signature_motion_count: cat.signature_motion_count,
        total_adu_packs: cat.total_adu_packs,
        matched_total: templatesAnnotated.length,
        templates: templatesAnnotated.slice(0, limit),
        motion_examples: motionsAnnotated,
        adu_templates: cat.adu_templates,
        adu_packs: cat.adu_packs || [],
      });
      return true;
    }

    // Reverse-Extract Real Video Template Blueprint (Dual Human Visual Bar + AI JSON Contract) from any ClipVault/Benchmark Video
    if (method === 'POST' && pathname === '/api/clippro/templates/extract-from-video') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const videoId = Number(body.video_id || 0);
      const video = videoId > 0 ? store.getItemById(videoId) : null;
      if (!video) {
        sendJson(res, 404, { ok: false, error: '未找到指定视频条目，请先选择一条已收录视频' });
        return true;
      }
      const videoAbs = resolveMediaAbs(MEDIA_DIR, video.local_video_path);
      const extracted = await extractVideoTemplateBlueprint({
        video,
        videoAbs,
        clipproTemplatesDir: CLIPPRO_TEMPLATES_DIR,
        clipproProjectsDir: CLIPPRO_PROJECTS_DIR,
        runToolkit: ({ args, timeoutMs }) =>
          runToolkitCommand({ clipproDir: CLIPPRO_DIR, clipproRepoDir: CLIPPRO_REPO_DIR, args, timeoutMs }),
        toClipProFileUrl,
      });

      const bp = extracted.blueprint;
      const customName = String(body.name || '').trim() || `${video.title.slice(0, 26)} · 视频节奏蓝图`;
      const saved = store.upsertClipProTemplate({
        slug: `vbp_v${video.id}`,
        name: customName,
        asset_type: 'video_blueprint',
        source_plugin: 'clippro-blueprint-extractor',
        source_video_id: video.id,
        source_video_key: video.video_key,
        aspect_ratio: bp.canvas.aspect_ratio,
        duration_sec: bp.canvas.duration_sec,
        preview_image_path: extracted.preview_images[0] || video.cover_url || '',
        preview_images: extracted.preview_images,
        manifest_path: extracted.blueprint_path,
        source_file_path: videoAbs || video.local_video_path || '',
        spec: { blueprint: bp },
        slots: bp.slots,
        tags: [bp.canvas.aspect_ratio, bp.pacing.style, `${bp.segments.length}幕结构`, ...(bp.audio_grid.bpm ? [`BPM ${Math.round(bp.audio_grid.bpm)}`] : [])],
        notes: `逆向提取自 @${video.author || '收藏视频'}（${bp.pacing.total_cuts} 镜 · 均镜 ${bp.pacing.avg_shot_sec}s · ${bp.pacing.style}）`,
        starred: true,
      });
      broadcast('vault_updated', { reason: 'clippro_blueprint_extracted', template_id: saved.id, video_id: video.id });
      const autoSplit = Boolean(body.auto_split_fragments);
      const splitFragments = [];
      if (autoSplit && videoAbs && fs.existsSync(videoAbs) && Array.isArray(bp.segments) && bp.segments.length > 0) {
        for (const seg of bp.segments.slice(0, 6)) {
          const ss = Math.max(0, Number(seg.start_sec || 0));
          const ee = Math.max(ss + 1.2, Number(seg.end_sec || ss + 8));
          try {
            const { saved: fSaved } = await unpackOneFragmentForVideo(video, videoAbs, {
              start_sec: ss,
              end_sec: ee,
              role_tag: seg.role_zh || '分幕精华',
              title: `${seg.role_zh || '分幕'} · ${video.title.slice(0, 18)}`,
              technique_notes: seg.cue || `蓝图分幕（${seg.shot_count || 1}镜 · 推荐动效 ${seg.recommended_fx || '#FX01'}）`,
              fx_codes: seg.recommended_fx ? [seg.recommended_fx] : [],
            });
            if (fSaved) splitFragments.push(hydrateFragForClient(fSaved));
          } catch {}
        }
        if (splitFragments.length > 0) {
          broadcast('vault_updated', { reason: 'clippro_fragments_auto_unpacked', video_id: video.id, count: splitFragments.length });
        }
      }
      sendJson(res, 200, {
        ok: true,
        template: saved,
        blueprint: bp,
        split_fragments: splitFragments,
        stats: store.getClipProAssetsStats(),
      });
      return true;
    }

    // Split ALL acts of a video blueprint into real independent playable MP4 fragments (#S1, #S2, ...)
    const bpSplitMatch = pathname.match(/^\/api\/clippro\/blueprints\/(\d+)\/split-all$/);
    if (method === 'POST' && bpSplitMatch) {
      const tplId = Number(bpSplitMatch[1]);
      const tpl = store.getClipProTemplateById(tplId);
      if (!tpl) {
        sendJson(res, 404, { ok: false, error: '未找到该视频蓝图' });
        return true;
      }
      const video = tpl.source_video_id ? store.getItemById(Number(tpl.source_video_id)) : null;
      const videoAbs =
        resolveMediaAbs(MEDIA_DIR, video?.local_video_path || '') ||
        (tpl.source_file_path && fs.existsSync(tpl.source_file_path) ? tpl.source_file_path : '');
      if (!video || !videoAbs || !fs.existsSync(videoAbs)) {
        sendJson(res, 400, { ok: false, error: '该蓝图原视频尚未缓存本地 MP4，无法物理拆成独立片段' });
        return true;
      }
      const segs = Array.isArray(tpl.spec?.blueprint?.segments) ? tpl.spec.blueprint.segments : [];
      if (segs.length === 0) {
        sendJson(res, 400, { ok: false, error: '蓝图里没有可拆分的分幕区间' });
        return true;
      }
      const t0 = Date.now();
      const created = [];
      for (const seg of segs.slice(0, 8)) {
        const ss = Math.max(0, Number(seg.start_sec || 0));
        const ee = Math.max(ss + 1.2, Number(seg.end_sec || ss + 8));
        try {
          const { saved: fSaved } = await unpackOneFragmentForVideo(video, videoAbs, {
            start_sec: ss,
            end_sec: ee,
            role_tag: seg.role_zh || '分幕精华',
            title: `${seg.role_zh || '分幕'} · ${video.title.slice(0, 18)}`,
            technique_notes: seg.cue || `蓝图 #B${tpl.id} 物理拆分段（${seg.shot_count || 1}镜 · 推荐动效 ${seg.recommended_fx || '#FX01'}）`,
            fx_codes: seg.recommended_fx ? [seg.recommended_fx] : [],
          });
          if (fSaved) created.push(hydrateFragForClient(fSaved));
        } catch {}
      }
      if (created.length === 0) {
        sendJson(res, 500, { ok: false, error: '物理拆分失败，请检查本机 ffmpeg 与视频文件完整性' });
        return true;
      }
      broadcast('vault_updated', { reason: 'clippro_blueprint_split_all', template_id: tplId, count: created.length });
      sendJson(res, 200, {
        ok: true,
        count: created.length,
        fragments: created,
        elapsed_sec: Number(((Date.now() - t0) / 1000).toFixed(2)),
      });
      return true;
    }

    // List recent AI Assembly Studio recipes
    if (method === 'GET' && pathname === '/api/clippro/studio/recipes') {
      const recipesRoot = path.join(CLIPPRO_DIR, 'personal_assets', 'studio_recipes');
      const items = [];
      if (fs.existsSync(recipesRoot)) {
        const dirs = fs.readdirSync(recipesRoot, { withFileTypes: true }).filter((d) => d.isDirectory());
        for (const d of dirs) {
          const rp = path.join(recipesRoot, d.name, 'recipe.json');
          if (!fs.existsSync(rp)) continue;
          try {
            const parsed = JSON.parse(fs.readFileSync(rp, 'utf8'));
            items.push(parsed);
          } catch {}
        }
      }
      items.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
      sendJson(res, 200, { ok: true, recipes: items.slice(0, 30) });
      return true;
    }

    // AI Assembly Editing Studio: physically trim video/audio tracks & package a self-contained AI production bundle!
    if (method === 'POST' && pathname === '/api/clippro/studio/package-recipe') {
      const t0 = Date.now();
      const body = JSON.parse((await readBody(req)) || '{}');
      const recipeTitle = String(body.title || '').trim() || 'AI拼装出片配方';
      const userPrompt = String(body.prompt || '').trim();
      const targetAgent = String(body.agent || 'doubao').trim();
      const videoClips = Array.isArray(body.video_clips) ? body.video_clips : [];
      const audioClips = Array.isArray(body.audio_clips) ? body.audio_clips : [];
      const effects = Array.isArray(body.effects) ? body.effects : [];

      if (videoClips.length === 0 && audioClips.length === 0 && effects.length === 0 && !userPrompt) {
        sendJson(res, 400, { ok: false, error: '剪辑台还是空的，先拖入片段/音乐/动效或写一句制作要求' });
        return true;
      }

      const now = new Date();
      const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}_${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}${String(now.getSeconds()).padStart(2, '0')}`;
      const recipeId = `R_${stamp}`;
      const folderName = `${recipeId}_${safeAssetFilename(recipeTitle, 26)}`;
      const packDir = path.join(CLIPPRO_DIR, 'personal_assets', 'studio_recipes', folderName);
      fs.mkdirSync(packDir, { recursive: true });

      const packagedVideos = [];
      const packagedAudios = [];
      const packagedEffects = [];
      const packagedFiles = [];

      // 1) Process Video Clips (S1, S2, ...)
      let videoTimelineCursor = 0;
      for (let i = 0; i < videoClips.length; i++) {
        const vc = videoClips[i] || {};
        const slot = String(vc.slot || `S${i + 1}`).toUpperCase();
        const title = String(vc.title || `片段${i + 1}`).trim();
        let srcPath = '';
        let transcript = String(vc.transcript || '').trim();
        let sourceAuthor = String(vc.author || '').trim();
        let sourceDuration = Number(vc.source_duration || 0);

        if (vc.source_kind === 'fragment' && Number(vc.source_id || 0) > 0) {
          const frag = store.getClipProFragmentById(Number(vc.source_id));
          if (frag) {
            srcPath = frag.clip_mp4_path || '';
            if (!transcript) transcript = frag.transcript_excerpt || '';
            if (!sourceAuthor) sourceAuthor = frag.source_author || '';
            if (!sourceDuration) sourceDuration = Number(frag.duration_sec || 0);
          }
        } else if (Number(vc.video_id || vc.source_id || 0) > 0) {
          const vid = store.getItemById(Number(vc.video_id || vc.source_id));
          if (vid) {
            srcPath = resolveMediaAbs(MEDIA_DIR, vid.local_video_path || '');
            if (!transcript) transcript = extractTranscriptSlice(vid, vc.trim_start || 0, vc.trim_end || 20);
            if (!sourceAuthor) sourceAuthor = vid.author || '';
          }
        }
        if (!srcPath && vc.abs_path && fs.existsSync(String(vc.abs_path))) {
          srcPath = String(vc.abs_path);
        }

        const trimStart = Math.max(0, Number(vc.trim_start || 0));
        const trimEnd = Math.max(0, Number(vc.trim_end || 0));
        const needsTrim = Boolean(
          srcPath &&
            fs.existsSync(srcPath) &&
            (trimStart > 0.15 || (trimEnd > trimStart + 0.5 && sourceDuration > 0 && trimEnd < sourceDuration - 0.25) || (vc.source_kind !== 'fragment' && trimEnd > trimStart + 0.5))
        );

        let outPath = '';
        let finalDur = trimEnd > trimStart ? Number((trimEnd - trimStart).toFixed(2)) : sourceDuration;
        if (srcPath && fs.existsSync(srcPath)) {
          const safeName = `${slot}_${safeAssetFilename(title, 26)}${needsTrim ? `_${Math.round(trimStart)}s-${Math.round(trimEnd)}s` : ''}.mp4`;
          const dst = path.join(packDir, safeName);
          if (needsTrim) {
            const cut = await runAppToolPython({
              appRoot: APP_ROOT,
              scriptName: 'clippro_recipe_packager.py',
              args: ['cut-video', '--input', srcPath, '--output', dst, '--start', String(trimStart), '--end', String(trimEnd)],
              timeoutMs: 120_000,
            });
            outPath = cut.output || dst;
            finalDur = Number(cut.duration_sec || finalDur);
          } else if (hardLinkOrCopy(srcPath, dst)) {
            outPath = dst;
          }
        }
        if (outPath) packagedFiles.push(outPath);
        const tlStart = Number(videoTimelineCursor.toFixed(2));
        const tlDur = Number((finalDur || 0).toFixed(2));
        const tlEnd = Number((videoTimelineCursor + tlDur).toFixed(2));
        videoTimelineCursor = tlEnd;
        packagedVideos.push({
          slot,
          title,
          role_tag: String(vc.role_tag || ''),
          author: sourceAuthor,
          source_kind: vc.source_kind || 'fragment',
          source_id: vc.source_id || null,
          video_id: vc.video_id || null,
          trim_start: Number(trimStart.toFixed(2)),
          trim_end: Number((trimEnd || finalDur).toFixed(2)),
          duration_sec: tlDur,
          timeline_start: tlStart,
          timeline_end: tlEnd,
          transition_after: String(vc.transition_after || '').toUpperCase(),
          fx_slots: Array.isArray(vc.fx_slots) ? vc.fx_slots : [],
          note: String(vc.note || '').trim(),
          transcript: transcript.slice(0, 500),
          file_path: outPath,
          file_url: toClipProFileUrl(outPath),
        });
      }

      // 2) Process Audio Clips (M1, M2, ... with real physical ffmpeg trimming + version selection!)
      for (let i = 0; i < audioClips.length; i++) {
        const ac = audioClips[i] || {};
        const slot = String(ac.slot || `M${i + 1}`).toUpperCase();
        const version = ['original', 'instrumental', 'vocals'].includes(ac.version) ? ac.version : 'original';
        const verZh = version === 'instrumental' ? '纯音乐' : version === 'vocals' ? '人声' : '原曲';
        const ma = Number(ac.music_id || 0) > 0 ? store.getClipProMusicAssetById(Number(ac.music_id)) : null;
        const title = String(ac.title || ma?.title || `音乐${i + 1}`).trim();
        const artist = String(ac.artist || ma?.artist || '').trim();
        const bpm = Number(ac.bpm || ma?.bpm || 0);

        let srcAudio = '';
        if (ma) {
          const origAbs = resolveMediaAbs(MEDIA_DIR, ma.audio_path || '');
          const instAbs = resolveMediaAbs(MEDIA_DIR, ma.instrumental_path || '');
          const vocAbs = resolveMediaAbs(MEDIA_DIR, ma.vocals_path || '');
          if (version === 'instrumental' && instAbs) srcAudio = instAbs;
          else if (version === 'vocals' && vocAbs) srcAudio = vocAbs;
          else srcAudio = origAbs || instAbs || vocAbs;
        }
        if (!srcAudio && ac.abs_path && fs.existsSync(String(ac.abs_path))) {
          srcAudio = String(ac.abs_path);
        }

        const trimStart = Math.max(0, Number(ac.trim_start || 0));
        const trimEnd = Math.max(0, Number(ac.trim_end || 0));
        const volPct = Math.max(10, Math.min(150, Number(ac.volume_pct ?? 100)));
        const fadeIn = Math.max(0, Number(ac.fade_in ?? 0.3));
        const fadeOut = Math.max(0, Number(ac.fade_out ?? 0.6));
        const totalDur = Number(ac.source_duration || ma?.duration_sec || 0);

        let outPath = '';
        let finalDur = trimEnd > trimStart ? Number((trimEnd - trimStart).toFixed(2)) : totalDur;
        if (srcAudio && fs.existsSync(srcAudio)) {
          const rangeTag = trimEnd > trimStart ? `_${fmtClockShort(trimStart).replace(':', 'm')}s-${fmtClockShort(trimEnd).replace(':', 'm')}s` : '';
          const safeName = `${slot}_${safeAssetFilename(title, 22)}_${verZh}${rangeTag}.mp3`;
          const dst = path.join(packDir, safeName);
          const cut = await runAppToolPython({
            appRoot: APP_ROOT,
            scriptName: 'clippro_recipe_packager.py',
            args: [
              'cut-audio',
              '--input', srcAudio,
              '--output', dst,
              '--start', String(trimStart),
              '--end', String(trimEnd || totalDur || 0),
              '--volume', String(volPct),
              '--fade-in', String(fadeIn),
              '--fade-out', String(fadeOut),
            ],
            timeoutMs: 90_000,
          });
          outPath = cut.output || dst;
          finalDur = Number(cut.duration_sec || finalDur);
        }
        if (outPath) packagedFiles.push(outPath);
        const audioTlStart = Math.max(0, Number(ac.timeline_start || 0));
        const audioDur = Number((finalDur || 0).toFixed(2));
        packagedAudios.push({
          slot,
          music_id: ma?.id || ac.music_id || null,
          title,
          artist,
          version,
          version_zh: verZh,
          bpm: Math.round(bpm),
          trim_start: Number(trimStart.toFixed(2)),
          trim_end: Number((trimEnd || finalDur).toFixed(2)),
          duration_sec: audioDur,
          timeline_start: Number(audioTlStart.toFixed(2)),
          timeline_end: Number((audioTlStart + audioDur).toFixed(2)),
          volume_pct: volPct,
          fade_in: fadeIn,
          fade_out: fadeOut,
          attach_to: String(ac.attach_to || '').toUpperCase(),
          note: String(ac.note || '').trim(),
          file_path: outPath,
          file_url: toClipProFileUrl(outPath),
        });
      }

      // 3) Process Effects / Transitions (D1, D2, ... -> real source files!)
      const fxVaultDir = path.join(CLIPPRO_DIR, 'personal_assets', 'fx');
      const allFxFiles = fs.existsSync(fxVaultDir) ? fs.readdirSync(fxVaultDir) : [];
      for (let i = 0; i < effects.length; i++) {
        const ef = effects[i] || {};
        const slot = String(ef.slot || `D${i + 1}`).toUpperCase();
        const fxCode = String(ef.code || '').trim().toUpperCase();
        const normCode = fxCode.replace(/^#/, '');
        let outPath = '';
        if (normCode) {
          const matched = allFxFiles.find((fn) => fn.toUpperCase().startsWith(`${normCode}_`));
          if (matched) {
            const dst = path.join(packDir, `${slot}_${matched}`);
            if (hardLinkOrCopy(path.join(fxVaultDir, matched), dst)) outPath = dst;
          }
        }
        if (!outPath && ef.personal_file_path && fs.existsSync(String(ef.personal_file_path))) {
          const dst = path.join(packDir, `${slot}_${path.basename(String(ef.personal_file_path))}`);
          if (hardLinkOrCopy(String(ef.personal_file_path), dst)) outPath = dst;
        }
        if (outPath) packagedFiles.push(outPath);
        packagedEffects.push({
          slot,
          code: fxCode || slot,
          name: String(ef.name || ef.title_zh || fxCode || slot),
          category: String(ef.category || ''),
          usage: String(ef.usage || '转场/视觉动效'),
          file_path: outPath,
        });
      }

      // 4) Build Flow Formula (e.g. [S1 + M1] ─(D1)→ [S2 + M2])
      const flowSteps = packagedVideos.map((v, idx) => {
        const boundM = packagedAudios.filter((a) => a.attach_to === v.slot).map((a) => `${a.slot}(${a.version_zh})`).join('+');
        const selfFx = v.fx_slots?.length ? `·动效${v.fx_slots.join('/')}` : '';
        const block = `[${v.slot}${boundM ? ` + ${boundM}` : ''}${selfFx}]`;
        const nextArrow = idx < packagedVideos.length - 1 ? (v.transition_after ? ` ──(${v.transition_after}转场)──▶ ` : ' ──▶ ') : '';
        return `${block}${nextArrow}`;
      });
      const formulaLine = flowSteps.join('') || packagedAudios.map((a) => `[${a.slot}]`).join(' + ');

      const persona = store.getCreatorPersona();
      const mdLines = [
        `# 【ClipPro AI 拼装出片配方单】${recipeTitle}`,
        '',
        `- 配方编号：\`${recipeId}\` · 目标 AI：**${targetAgent}** · 打包目录：\`${packDir}\``,
        formulaLine ? `- **编排结构公式**：\`${formulaLine}\`` : '',
        '',
        '## 一、主人的一句话出片指令',
        userPrompt || `请严格按照上方编排公式 ${formulaLine} 与下方精确切好的物理素材文件帮我出片。`,
        '',
      ].filter((x) => x !== '');

      if (packagedVideos.length > 0) {
        mdLines.push('## 二、画面轨道（已按时间轴对齐并物理切好，直接取用）');
        packagedVideos.forEach((v) => {
          mdLines.push(
            `- **${v.slot}**｜成片时间 \`${fmtClockShort(v.timeline_start)}–${fmtClockShort(v.timeline_end)}\`（共 ${v.duration_sec}s）｜${v.title}（${v.role_tag || '视频段'} · 原片区间 ${fmtClockShort(v.trim_start)}–${fmtClockShort(v.trim_end)}${v.author ? ` · 原博主 @${v.author}` : ''}）`,
            v.file_path ? `  - 真实 MP4 文件：\`${v.file_path}\`` : '  - （未找到本地 MP4，请按原视频编号读取）',
            v.transition_after ? `  - 在 \`${fmtClockShort(v.timeline_end)}\` 处触发段后转场：**${v.transition_after}**` : '',
            v.fx_slots?.length ? `  - 本段叠加视觉动效：**${v.fx_slots.join(' / ')}**` : '',
            v.note ? `  - 画面备注：${v.note}` : '',
            v.transcript ? `  - 原片逐字稿参考：${v.transcript.replace(/\r?\n/g, ' ')}` : ''
          );
        });
        mdLines.push('');
      }

      if (packagedAudios.length > 0) {
        mdLines.push('## 三、音乐轨道（已按时间轴对齐并裁好保留区间 + 版本，直接铺轨）');
        packagedAudios.forEach((a) => {
          mdLines.push(
            `- **${a.slot}**｜成片落点 \`${fmtClockShort(a.timeline_start)}–${fmtClockShort(a.timeline_end)}\`（共 ${a.duration_sec}s）｜${a.title}${a.artist ? `（${a.artist}）` : ''} · **${a.version_zh}版** · 取自原曲 \`${fmtClockShort(a.trim_start)}–${fmtClockShort(a.trim_end)}\`${a.bpm ? ` · ${a.bpm} BPM` : ''}`,
            `  - 混音参数：音量 ${a.volume_pct}% · 淡入 ${a.fade_in}s · 淡出 ${a.fade_out}s${a.attach_to ? ` · 对齐段落 **${a.attach_to}**` : ''}`,
            a.file_path ? `  - 真实裁切音频文件：\`${a.file_path}\`` : '  - （尚未下载本地音频）',
            a.note ? `  - 音乐备注：${a.note}` : ''
          );
        });
        mdLines.push('');
      }

      if (packagedEffects.length > 0) {
        mdLines.push('## 四、高阶动效 / 转场（真实私有源码随包直给）');
        packagedEffects.forEach((e) => {
          mdLines.push(
            `- **${e.slot}**（对应原库 \`${e.code}\`）｜${e.name}${e.category ? ` · ${e.category}` : ''}（用途：${e.usage}）`,
            e.file_path ? `  - 源码文件：\`${e.file_path}\`` : `  - 调 MCP \`clippro_get_fx_spec("${e.code}")\` 读取完整源码`
          );
        });
        mdLines.push('');
      }

      if (persona && (persona.account_name || persona.niche || persona.tone)) {
        mdLines.push(
          '## 五、我的自媒体 4D 人设（出片文案/口播必须贴合）',
          persona.account_name ? `- 账号与赛道：${persona.account_name} · ${persona.niche || ''}` : '',
          persona.audience ? `- 目标受众：${persona.audience}` : '',
          persona.tone ? `- 口播风格：${persona.tone}` : '',
          persona.opening_hook_style ? `- 开场习惯：${persona.opening_hook_style}` : '',
          persona.visual_style ? `- 视觉偏好：${persona.visual_style}` : '',
          persona.content_boundaries ? `- 内容红线：${persona.content_boundaries}` : '',
          persona.signature_cta ? `- 结尾引导：${persona.signature_cta}` : '',
          ''
        );
      }

      mdLines.push(
        '---',
        '> 给 AI Agent 的执行说明：以上所有 `S`（画面段 MP4）、`M`（已裁切好的音乐段 MP3，含纯音乐/原曲区分）、`D`（动效源码）全部已落盘为真实物理文件，编号一一对应。若已连接本机 ClipVault MCP，可调用 `clippro_get_studio_recipe` 直接读取完整结构化 JSON 配方并开始制作/写脚本/生成成片。'
      );

      const markdown = mdLines.filter((l) => l !== '').join('\n');
      const recipeMdPath = path.join(packDir, '00_AI出片配方单.md');
      const recipeJsonPath = path.join(packDir, 'recipe.json');
      fs.writeFileSync(recipeMdPath, markdown, 'utf8');

      const recipeRecord = {
        recipe_id: recipeId,
        title: recipeTitle,
        created_at: now.toISOString(),
        agent: targetAgent,
        prompt: userPrompt,
        formula: formulaLine,
        pack_dir: packDir,
        recipe_md_path: recipeMdPath,
        recipe_json_path: recipeJsonPath,
        video_clips: packagedVideos,
        audio_clips: packagedAudios,
        effects: packagedEffects,
        packaged_files: [recipeMdPath, ...packagedFiles],
        elapsed_sec: Number(((Date.now() - t0) / 1000).toFixed(2)),
      };
      fs.writeFileSync(recipeJsonPath, JSON.stringify(recipeRecord, null, 2), 'utf8');
      fs.writeFileSync(
        path.join(CLIPPRO_DIR, 'personal_assets', 'studio_recipes', '_latest_recipe.json'),
        JSON.stringify(recipeRecord, null, 2),
        'utf8'
      );

      broadcast('vault_updated', { reason: 'clippro_studio_recipe_packaged', recipe_id: recipeId });
      sendJson(res, 200, {
        ok: true,
        recipe: recipeRecord,
        markdown,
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

      let videoId = Number(body.video_id || 0);
      let video = videoId > 0 ? store.getItemById(videoId) : null;
      if (!video) {
        // Default to the first locally-cached real video so Popost opens straight onto real footage instead of an empty placeholder!
        const firstCached = store
          .listItems({ workspace_scope: 'all', status: 'all', compact: true })
          .find((v) => !v.is_demo && v.local_video_path && resolveMediaAbs(MEDIA_DIR, v.local_video_path));
        if (firstCached) {
          video = store.getItemById(firstCached.id);
          videoId = firstCached.id;
        }
      }
      const slug = `popost_studio_${videoId || 'demo'}`;
      const projectDir = body.project_dir && fs.existsSync(body.project_dir)
        ? body.project_dir
        : path.join(CLIPPRO_PROJECTS_DIR, slug);
      fs.mkdirSync(projectDir, { recursive: true });

      // Reuse already-running Popost Studio process for the same project (0ms instant load, zero flicker!)
      if (
        !body.force_restart &&
        popostStudioState.running &&
        popostStudioState.port > 0 &&
        popostStudioState.project_dir === projectDir &&
        popostStudioProc &&
        !popostStudioProc.killed
      ) {
        sendJson(res, 200, { ok: true, reused: true, studio: popostStudioState });
        return true;
      }

      const videoJsonPath = path.join(projectDir, 'video.json');
      const refVideo = resolveMediaAbs(MEDIA_DIR, video?.local_video_path);
      const assetsDir = path.join(projectDir, 'assets');
      fs.mkdirSync(assetsDir, { recursive: true });
      let linkedRel = '';
      if (refVideo) {
        const ext = path.extname(refVideo) || '.mp4';
        const dst = path.join(assetsDir, `source${ext}`);
        if (hardLinkOrCopy(refVideo, dst)) {
          linkedRel = `assets/source${ext}`;
        }
      }

      let needsWrite = !fs.existsSync(videoJsonPath);
      if (!needsWrite) {
        try {
          const existing = JSON.parse(fs.readFileSync(videoJsonPath, 'utf8'));
          const firstBase = existing?.segments?.[0]?.base;
          if (!existing || existing.version !== 1 || !existing.canvas || !Array.isArray(existing.segments) || (firstBase?.material && !firstBase?.subject)) {
            needsWrite = true;
          }
        } catch {
          needsWrite = true;
        }
      }

      if (needsWrite) {
        const title = (video?.title || 'ClipPro × Popost 可视化剪辑室').slice(0, 48);
        const hook = (video?.tldr || '打开右侧 AI 副驾，随时用自然语言与动效编号实时修改画布').slice(0, 96);
        const materials = [];
        const segments = [];
        if (linkedRel) {
          materials.push({ id: 'source', kind: 'video', file: linkedRel });
          const durSec = Math.max(4, Math.min(60, Number(video?.duration_sec || 12)));
          segments.push({
            id: 'shot-main',
            frames: Math.round(durSec * 30),
            base: {
              material: 'source',
              fit: 'contain',
              subject: { what: 'source video canvas', person: false, box: [0.05, 0.05, 0.9, 0.9] },
            },
          });
        } else {
          segments.push({
            id: 'shot-opening',
            frames: 150,
            base: {
              color: {
                type: 'linear',
                angle: 148,
                stops: [
                  { at: 0, color: '#0F172A' },
                  { at: 0.55, color: '#1E3A5F' },
                  { at: 1, color: '#0B1020' },
                ],
              },
            },
          });
        }
        const firstSegId = segments[0].id;
        const tracks = [
          {
            id: 'title-card',
            type: 'text',
            text: title,
            box: [0.08, 0.12, 0.84, 0.14],
            during: { segment: firstSegId, from: 6, to: Math.min(segments[0].frames, 120) },
            style: { size: 0.052, weight: 700, color: '#ffffff' },
            enter: { preset: 'fade', frames: 10 },
            exit: { preset: 'fade', frames: 8 },
          },
          {
            id: 'hook-caption',
            type: 'text',
            text: hook,
            box: [0.08, 0.78, 0.84, 0.12],
            during: { segment: firstSegId, from: 15, to: Math.min(segments[0].frames, 150) },
            style: { size: 0.036, weight: 500, color: '#E2E8F0' },
            enter: { preset: 'fade', frames: 8 },
          },
        ];
        fs.writeFileSync(
          videoJsonPath,
          JSON.stringify(
            {
              version: 1,
              canvas: { width: 1080, height: 1920, fps: 30 },
              language: 'zh',
              materials,
              segments,
              tracks,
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

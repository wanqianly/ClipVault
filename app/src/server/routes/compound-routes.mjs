import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { getAdapter, runAdapter } from '../../adapters/registry.mjs';
import { resolvePythonBin } from '../paths.mjs';
import { compressVideoForCache } from '../video-cache.mjs';
import { computeVideoKey, detectPlatform, getBeijingDateString, normalizeDuration } from '../parser.mjs';
import {
  ADU_DIRECTOR_ECOSYSTEM,
  AI_EDITING_ECOSYSTEM,
  buildAiEditingHandoff,
  buildBaselineDeconstruct,
  buildRemixAssetPack,
} from '../compound-engine.mjs';

export function createCompoundRoutes({
  APP_ROOT,
  SERVER_DIR,
  MEDIA_DIR,
  DISTILLERY_DIR,
  AUTH_DIR,
  WORK_DIR,
  CHANNELS_INBOX_DIR,
  PENETRATE_PY,
  isInsideDir,
}) {
  const deconstructQueue = [];
  const pendingDeconstructIds = new Set();
  let deconstructWorkerRunning = false;

  const runLocalDeconstructJob = async (getStore, broadcast, itemId, taskId = 0) => {
    const store = getStore();
    const target = store.getItemById(itemId);
    if (!target) return null;
    const safeFolder = String(target.video_key || `bench_${itemId}`).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
    const itemMediaDir = path.join(MEDIA_DIR, safeFolder);
    fs.mkdirSync(itemMediaDir, { recursive: true });

    const setTaskProgress = (text, status = 'running') => {
      if (taskId > 0) getStore().updateCompoundTask(taskId, { status, progress_text: text });
    };

    try {
      getStore().saveVideoDeconstruct(itemId, null, { status: 'running' });
      broadcast('vault_updated', { reason: 'compound_running', id: itemId });

      let working = getStore().getItemById(itemId);
      let localVideoAbs = '';
      if (working?.local_video_path?.startsWith('/api/media/')) {
        const rel = working.local_video_path.replace(/^\/api\/media\//, '').replace(/^\/+/, '');
        const candidate = path.resolve(MEDIA_DIR, rel);
        if (isInsideDir(candidate, MEDIA_DIR) && fs.existsSync(candidate) && fs.statSync(candidate).size > 10_000) {
          localVideoAbs = candidate;
        }
      }

      if (!localVideoAbs && working?.url) {
        const plat = String(working.platform || 'douyin').toLowerCase();
        const ad = getAdapter(plat);
        if (ad) {
          setTaskProgress(`正在通过 ${ad.name} 专精接口拉取原视频与热评...`);
          const authFile = path.join(AUTH_DIR, `${plat}_cookies.json`);
          const tmpDir = path.join(WORK_DIR, 'tmp_videos');
          fs.mkdirSync(tmpDir, { recursive: true });
          const tmpMp4 = path.join(tmpDir, `bench_${itemId}_${Date.now()}.mp4`);
          const tmpMeta = path.join(tmpDir, `bench_${itemId}_${Date.now()}_meta.json`);
          const vidPart = String(working.video_key || '').includes(':') ? String(working.video_key).split(':').slice(1).join(':') : '';
          try {
            const dlRes = await runAdapter(
              plat,
              ['--action', 'download', '--auth-file', authFile, '--video-id', vidPart, '--url', working.url, '--out', tmpMp4, '--out-meta', tmpMeta],
              150_000
            );
            let extraTranscript = '';
            let extraComments = [];
            let extraTitle = '';
            let extraAuthor = '';
            if (fs.existsSync(tmpMeta)) {
              try {
                const metaJson = JSON.parse(fs.readFileSync(tmpMeta, 'utf8'));
                if (metaJson.subtitle_transcript) extraTranscript = String(metaJson.subtitle_transcript);
                if (Array.isArray(metaJson.top_comments)) extraComments = metaJson.top_comments;
                if (metaJson.title && (!working.title || working.title.startsWith('待拆解'))) extraTitle = String(metaJson.title);
                if (metaJson.author && !working.author) extraAuthor = String(metaJson.author);
              } catch {}
            }
            if (dlRes.ok && fs.existsSync(tmpMp4) && fs.statSync(tmpMp4).size > 10_000) {
              const destAbs = path.join(itemMediaDir, 'video.mp4');
              const cfg = getStore().getConfig();
              const preset = cfg.storage?.video_codec_preset && cfg.storage.video_codec_preset !== 'off' ? cfg.storage.video_codec_preset : 'h264_balanced';
              const comp = await compressVideoForCache(tmpMp4, destAbs, preset);
              if (comp.ok && fs.existsSync(destAbs)) {
                localVideoAbs = destAbs;
                const metaPatch = {
                  local_video_path: `/api/media/${safeFolder}/video.mp4`,
                  ...(Number(dlRes.actual_duration_sec) > 0 ? { duration: normalizeDuration(Number(dlRes.actual_duration_sec)) } : {}),
                };
                getStore().updateVideoMediaMeta(itemId, metaPatch);
              }
            }
            if (extraTranscript || extraComments.length || extraTitle || extraAuthor) {
              const curItem = getStore().getItemById(itemId);
              getStore().importItems(
                [
                  {
                    ...curItem,
                    title: extraTitle || curItem.title,
                    author: extraAuthor || curItem.author,
                    transcript: extraTranscript || curItem.transcript,
                    comments: extraComments.length ? extraComments : curItem.comments,
                    workspace_scope: 'benchmark',
                  },
                ],
                'compound',
                '对标视频元数据与字幕补全'
              );
            }
          } finally {
            try { if (fs.existsSync(tmpMp4)) fs.unlinkSync(tmpMp4); } catch {}
            try { if (fs.existsSync(tmpMeta)) fs.unlinkSync(tmpMeta); } catch {}
          }
        }
      }

      working = getStore().getItemById(itemId);
      const needLocalPenetrate =
        localVideoAbs &&
        fs.existsSync(PENETRATE_PY) &&
        ((!working.transcript || working.transcript.length < 25) || !Array.isArray(working.keyframes) || working.keyframes.length === 0);
      if (needLocalPenetrate) {
        setTaskProgress('正在执行本地语音转写与多信号关键帧抽取...');
        const py = resolvePythonBin();
        const cfg = getStore().getConfig();
        const penArgs = [
          ...py.prefixArgs,
          PENETRATE_PY,
          '--video', localVideoAbs,
          '--out-dir', itemMediaDir,
          '--max-frames', String(cfg.penetration?.max_keyframes || 0),
          '--whisper-model', String(cfg.penetration?.whisper_model || 'small'),
        ];
        if (working.transcript && working.transcript.length >= 25) penArgs.push('--skip-whisper');
        const penRes = await new Promise((resolve) => {
          execFile(
            py.bin,
            penArgs,
            { encoding: 'utf8', maxBuffer: 15 * 1024 * 1024, timeout: 240_000, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } },
            (_err, stdout) => {
              const lines = String(stdout || '').trim().split(/\r?\n/).filter(Boolean);
              for (let i = lines.length - 1; i >= 0; i--) {
                try { resolve(JSON.parse(lines[i])); return; } catch {}
              }
              resolve(null);
            }
          );
        });
        if (penRes && penRes.ok) {
          const relFrames = (Array.isArray(penRes.keyframes) ? penRes.keyframes : [])
            .map((kf) => {
              const fname = path.basename(String(kf.path || kf.src || ''));
              if (!fname) return null;
              return { timestamp: kf.timestamp || '', src: `/api/media/${safeFolder}/${fname}`, caption: kf.caption || '' };
            })
            .filter(Boolean);
          const coverRel = relFrames[0]?.src || working.cover_url;
          const sheetRel = penRes.contact_sheet ? `/api/media/${safeFolder}/${path.basename(penRes.contact_sheet)}` : working.contact_sheet_path;
          getStore().updateVideoMediaMeta(itemId, {
            ...(relFrames.length ? { keyframes: relFrames } : {}),
            ...(coverRel ? { cover_url: coverRel } : {}),
            ...(sheetRel ? { contact_sheet_path: sheetRel } : {}),
            ...(Number(penRes.duration_sec) > 0 ? { duration: normalizeDuration(Number(penRes.duration_sec)) } : {}),
            penetration_level: penRes.transcript && relFrames.length ? 'L4' : penRes.transcript ? 'L3' : relFrames.length ? 'L2' : working.penetration_level,
          });
          if (penRes.transcript && (!working.transcript || working.transcript.length < 25)) {
            const curItem = getStore().getItemById(itemId);
            getStore().importItems([{ ...curItem, transcript: String(penRes.transcript), workspace_scope: 'benchmark' }], 'compound', '本地转写补全');
          }
        }
      }

      setTaskProgress('正在生成黄金钩子、叙事节奏与二创骨架...');
      working = getStore().getItemById(itemId);
      const deconstruct = buildBaselineDeconstruct(working);
      const finalItem = getStore().saveVideoDeconstruct(itemId, deconstruct, { status: 'done' });
      broadcast('vault_updated', { reason: 'compound_deconstructed', id: itemId, touched_ids: [itemId] });
      return finalItem;
    } catch (err) {
      if (taskId > 0) {
        getStore().updateCompoundTask(taskId, {
          status: 'failed',
          progress_text: '本地拆解遇到阻塞，已保留在工作台供 Agent 继续接管',
          error_detail: String(err?.message || err),
        });
      }
      getStore().saveVideoDeconstruct(itemId, null, { status: 'queued_now' });
      broadcast('vault_updated', { reason: 'compound_failed', id: itemId });
      return getStore().getItemById(itemId);
    }
  };

  const enqueueLocalDeconstruct = (getStore, broadcast, itemId, taskId = 0, onDone = null) => {
    const id = Number(itemId);
    if (!id || pendingDeconstructIds.has(id)) return;
    pendingDeconstructIds.add(id);
    deconstructQueue.push({ itemId: id, taskId, onDone, getStore, broadcast });
    if (deconstructWorkerRunning) return;
    deconstructWorkerRunning = true;
    void (async () => {
      try {
        while (deconstructQueue.length > 0) {
          const job = deconstructQueue.shift();
          try {
            await runLocalDeconstructJob(job.getStore, job.broadcast, job.itemId, job.taskId);
          } catch {}
          pendingDeconstructIds.delete(job.itemId);
          try { job.onDone?.(); } catch {}
        }
      } finally {
        deconstructWorkerRunning = false;
      }
    })();
  };

  return async function handleCompoundRoutes(ctx) {
    const { req, res, method, pathname, urlObj, getStore, sendJson, readBody, streamRequestToFile, broadcast } = ctx;
    const store = getStore();

    if (method === 'GET' && pathname === '/api/compound/overview') {
      const filters = Object.fromEntries(urlObj.searchParams.entries());
      sendJson(res, 200, store.getCompoundStudioOverview(filters));
      return true;
    }

    if (method === 'GET' && pathname === '/api/compound/candidates') {
      const vaultVideos = store
        .listItems({ workspace_scope: 'vault', status: 'all', sort: 'collected_desc' })
        .filter((v) => !v.is_demo)
        .map((v) => ({
          id: v.id,
          video_key: v.video_key,
          platform: v.platform,
          title: v.title,
          author: v.author,
          cover_url: v.cover_url,
          duration: v.duration,
          digg_count: v.digg_count,
          penetration_level: v.penetration_level,
          collected_at: v.collected_at,
          local_video_path: v.local_video_path,
        }));
      const vaultCreators = store.listFollowedCreators('follow');
      const authorCounts = new Map();
      for (const v of vaultVideos) {
        if (!v.author) continue;
        const key = `${v.platform}:${v.author.toLowerCase()}`;
        const prev = authorCounts.get(key) || { platform: v.platform, nickname: v.author, video_count: 0, sample_cover: v.cover_url };
        prev.video_count += 1;
        if (!prev.sample_cover && v.cover_url) prev.sample_cover = v.cover_url;
        authorCounts.set(key, prev);
      }
      sendJson(res, 200, {
        vault_creators: vaultCreators,
        vault_authors: [...authorCounts.values()].sort((a, b) => b.video_count - a.video_count).slice(0, 40),
        vault_videos: vaultVideos.slice(0, 120),
      });
      return true;
    }

    if (method === 'POST' && pathname === '/api/compound/creators') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const platformId = String(body.platform || detectPlatform('', body.profile_url || '') || 'douyin').trim().toLowerCase();
      const mode = body.benchmark_schedule === 'now' || body.mode === 'now' ? 'now' : 'next';
      const created = store.upsertFollowedCreator({
        ...body,
        platform: platformId,
        role: 'benchmark',
        benchmark_schedule: mode,
        migrate_existing_videos: body.migrate_existing_videos !== false,
      });
      if (!created) {
        sendJson(res, 400, { ok: false, error: '请提供对标博主名称或主页链接' });
        return true;
      }

      const task = store.enqueueCompoundTask({
        target_type: 'creator',
        target_id: created.id,
        platform: created.platform,
        title: `对标博主 @${created.nickname}`,
        url: created.profile_url || '',
        author: created.nickname,
        mode,
      });

      if (mode === 'now') {
        const benchItems = store
          .listItems({ workspace_scope: 'benchmark', status: 'all' })
          .filter(
            (v) =>
              v.deconstruct_status !== 'done' &&
              String(v.platform || 'douyin').toLowerCase() === String(created.platform || 'douyin').toLowerCase() &&
              ((created.sec_uid && v.author_sec_uid === created.sec_uid) ||
                (created.nickname && v.author.toLowerCase() === created.nickname.toLowerCase()))
          )
          .slice(0, 3);
        if (benchItems.length > 0) {
          let remaining = benchItems.length;
          for (const bi of benchItems) {
            enqueueLocalDeconstruct(getStore, broadcast, bi.id, 0, () => {
              remaining -= 1;
              if (remaining <= 0) {
                getStore().updateCompoundTask(task.id, {
                  status: 'done',
                  progress_text: `已完成 @${created.nickname} 现有 ${benchItems.length} 条视频首版拆解`,
                  result_summary: `已隔离迁移并拆解 ${benchItems.length} 条`,
                });
                broadcast('vault_updated', { reason: 'compound_creator_ready', creator_id: created.id });
              }
            });
          }
        }
      }

      broadcast('vault_updated', { reason: 'compound_creator_added', creator_id: created.id });
      sendJson(res, 200, { ok: true, creator: created, task });
      return true;
    }

    const benchCreatorDelMatch = pathname.match(/^\/api\/compound\/creators\/(\d+)$/);
    if (method === 'DELETE' && benchCreatorDelMatch) {
      const restore = urlObj.searchParams.get('restore') === '1' || urlObj.searchParams.get('restore') === 'true';
      const ok = store.removeFollowedCreator(Number(benchCreatorDelMatch[1]), { restoreVideosToVault: restore });
      if (ok) broadcast('vault_updated', { reason: 'compound_creator_removed' });
      sendJson(res, ok ? 200 : 404, ok ? { ok: true } : { error: '对标博主不存在' });
      return true;
    }

    if (method === 'POST' && pathname === '/api/compound/videos/move') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const ids = Array.isArray(body.ids) ? body.ids : body.id ? [body.id] : [];
      const scope = body.scope === 'vault' ? 'vault' : 'benchmark';
      const mode = body.mode === 'now' ? 'now' : 'next';
      if (!ids.length) {
        sendJson(res, 400, { ok: false, error: '请至少选择 1 条视频' });
        return true;
      }

      const moved = store.setVideoWorkspaceScope(ids, scope, {
        deconstruct_status: scope === 'benchmark' ? (mode === 'now' ? 'queued_now' : 'queued_next') : 'none',
        benchmark_niche: body.benchmark_niche || '',
        benchmark_note: body.benchmark_note,
        force_requeue: Boolean(body.force_requeue),
      });

      const tasks = [];
      if (scope === 'benchmark') {
        for (const it of moved) {
          if (it.deconstruct_status === 'done' && !body.force_requeue) continue;
          const t = store.enqueueCompoundTask({
            target_type: 'video',
            target_id: it.id,
            video_key: it.video_key,
            platform: it.platform,
            title: it.title,
            url: it.url,
            author: it.author,
            mode,
          });
          tasks.push(t);
          if (mode === 'now') {
            if ((it.transcript && it.transcript.length >= 25) || (Array.isArray(it.key_points) && it.key_points.length >= 2)) {
              const dec = buildBaselineDeconstruct(it);
              store.saveVideoDeconstruct(it.id, dec, { status: 'done' });
            } else {
              enqueueLocalDeconstruct(getStore, broadcast, it.id, t.id);
            }
          }
        }
      }

      broadcast('vault_updated', { reason: 'compound_videos_moved', scope, count: moved.length });
      sendJson(res, 200, {
        ok: true,
        scope,
        mode,
        moved_count: moved.length,
        items: moved.map((m) => store.getItemById(m.id)),
        tasks,
      });
      return true;
    }

    if (method === 'POST' && pathname === '/api/compound/videos/add-url') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const rawUrl = String(body.url || '').trim();
      const platform = String(body.platform || detectPlatform('', rawUrl) || 'douyin').trim().toLowerCase();
      const mode = body.mode === 'now' ? 'now' : 'next';
      const title = String(body.title || '').trim() || `待拆解对标视频（${platform}）`;
      const author = String(body.author || '').trim();
      if (!rawUrl && !body.title) {
        sendJson(res, 400, { ok: false, error: '请粘贴视频链接或填写标题' });
        return true;
      }

      const vKey = computeVideoKey(platform, rawUrl, author, title);
      const importRes = store.importItems(
        [
          {
            video_key: vKey,
            platform,
            title,
            url: rawUrl,
            author,
            source_list: '对标',
            penetration_level: 'L0',
            workspace_scope: 'benchmark',
            deconstruct_status: mode === 'now' ? 'queued_now' : 'queued_next',
            benchmark_niche: String(body.benchmark_niche || '').trim(),
            benchmark_note: String(body.benchmark_note || '').trim(),
            collected_at: getBeijingDateString(),
          },
        ],
        'compound',
        '添加对标拆解链接'
      );
      const itemId = importRes.touched_ids?.[0];
      const item = itemId ? store.getItemById(itemId) : store.listItems({ workspace_scope: 'benchmark', status: 'all' }).find((x) => x.video_key === vKey);
      const task = store.enqueueCompoundTask({
        target_type: 'video',
        target_id: item?.id || 0,
        video_key: vKey,
        platform,
        title: item?.title || title,
        url: rawUrl,
        author: item?.author || author,
        mode,
      });

      if (mode === 'now' && item?.id) {
        enqueueLocalDeconstruct(getStore, broadcast, item.id, task.id);
      }

      broadcast('vault_updated', { reason: 'compound_url_added', id: item?.id });
      sendJson(res, 200, { ok: true, item, task });
      return true;
    }

    const deconstructMatch = pathname.match(/^\/api\/compound\/videos\/(\d+)\/deconstruct$/);
    if (method === 'POST' && deconstructMatch) {
      const id = Number(deconstructMatch[1]);
      const item = store.getItemById(id);
      if (!item) {
        sendJson(res, 404, { ok: false, error: '视频条目不存在' });
        return true;
      }
      const body = JSON.parse((await readBody(req)) || '{}');

      if (body.deconstruct && typeof body.deconstruct === 'object') {
        const saved = store.saveVideoDeconstruct(id, body.deconstruct, {
          status: 'done',
          benchmark_niche: body.benchmark_niche,
          benchmark_note: body.benchmark_note,
        });
        broadcast('vault_updated', { reason: 'compound_deconstructed', id, touched_ids: [id] });
        sendJson(res, 200, { ok: true, item: saved });
        return true;
      }

      const mode = body.mode === 'next' ? 'next' : 'now';
      store.setVideoWorkspaceScope([id], 'benchmark', {
        deconstruct_status: mode === 'now' ? 'queued_now' : 'queued_next',
        force_requeue: true,
      });
      const task = store.enqueueCompoundTask({
        target_type: 'video',
        target_id: id,
        video_key: item.video_key,
        platform: item.platform,
        title: item.title,
        url: item.url,
        author: item.author,
        mode,
      });

      if (mode === 'next') {
        broadcast('vault_updated', { reason: 'compound_queued_next', id });
        sendJson(res, 200, { ok: true, mode: 'next', item: store.getItemById(id), task });
        return true;
      }

      if ((item.transcript && item.transcript.length >= 25) || (Array.isArray(item.key_points) && item.key_points.length >= 2)) {
        const dec = buildBaselineDeconstruct(item);
        const saved = store.saveVideoDeconstruct(id, dec, { status: 'done' });
        broadcast('vault_updated', { reason: 'compound_deconstructed', id, touched_ids: [id] });
        sendJson(res, 200, { ok: true, mode: 'now', instant: true, item: saved, task });
        return true;
      }

      enqueueLocalDeconstruct(getStore, broadcast, id, task.id);
      broadcast('vault_updated', { reason: 'compound_running', id });
      sendJson(res, 200, { ok: true, mode: 'now', instant: false, item: store.getItemById(id), task });
      return true;
    }

    const remixPackMatch = pathname.match(/^\/api\/compound\/videos\/(\d+)\/remix-pack$/);
    if (method === 'GET' && remixPackMatch) {
      const item = store.getItemById(Number(remixPackMatch[1]));
      if (!item) {
        sendJson(res, 404, { ok: false, error: '视频条目不存在' });
        return true;
      }
      const pack = buildRemixAssetPack(item, store.getCreatorPersona(), MEDIA_DIR);
      sendJson(res, 200, { ok: true, ...pack });
      return true;
    }

    const editCompoundMatch = pathname.match(/^\/api\/compound\/videos\/(\d+)\/(?:editing-handoff|adudir-handoff)$/);
    if (method === 'GET' && editCompoundMatch) {
      const item = store.getItemById(Number(editCompoundMatch[1]));
      if (!item) {
        sendJson(res, 404, { ok: false, error: '视频条目不存在' });
        return true;
      }
      const defaultTool = pathname.endsWith('/adudir-handoff') ? 'adudir' : 'doubao_codex';
      const toolId = String(urlObj.searchParams.get('tool') || defaultTool).trim();
      const handoff = buildAiEditingHandoff({
        kind: 'compound',
        toolId,
        item,
        persona: store.getCreatorPersona(),
        mediaDirAbs: MEDIA_DIR,
        distilleryDirAbs: DISTILLERY_DIR,
        mcpServerPath: path.resolve(APP_ROOT, 'src', 'mcp', 'mcp-server.mjs'),
        pipelineCliPath: path.join(SERVER_DIR, 'pipeline.mjs'),
      });
      sendJson(res, 200, handoff);
      return true;
    }

    if (method === 'GET' && pathname === '/api/ecosystem/ai-editing') {
      const toolId = String(urlObj.searchParams.get('tool') || AI_EDITING_ECOSYSTEM.default_tool_id).trim();
      const handoff = buildAiEditingHandoff({
        kind: 'setup',
        toolId,
        persona: store.getCreatorPersona(),
        mediaDirAbs: MEDIA_DIR,
        distilleryDirAbs: DISTILLERY_DIR,
        mcpServerPath: path.resolve(APP_ROOT, 'src', 'mcp', 'mcp-server.mjs'),
        pipelineCliPath: path.join(SERVER_DIR, 'pipeline.mjs'),
      });
      sendJson(res, 200, handoff);
      return true;
    }

    if (method === 'GET' && pathname === '/api/ecosystem/adudir') {
      sendJson(res, 200, { ok: true, ecosystem: ADU_DIRECTOR_ECOSYSTEM, ai_editing: AI_EDITING_ECOSYSTEM });
      return true;
    }

    if (method === 'GET' && pathname === '/api/compound/persona') {
      sendJson(res, 200, store.getCreatorPersona());
      return true;
    }
    if (method === 'PUT' && pathname === '/api/compound/persona') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const saved = store.saveCreatorPersona(body);
      sendJson(res, 200, { ok: true, persona: saved });
      return true;
    }

    const taskDelMatch = pathname.match(/^\/api\/compound\/tasks\/(\d+)$/);
    if (method === 'DELETE' && taskDelMatch) {
      const ok = store.deleteCompoundTask(Number(taskDelMatch[1]));
      if (ok) broadcast('vault_updated', { reason: 'compound_task_removed' });
      sendJson(res, ok ? 200 : 404, ok ? { ok: true } : { error: '任务不存在' });
      return true;
    }

    if (method === 'POST' && pathname === '/api/channels/upload') {
      const rawTitle = String(urlObj.searchParams.get('title') || '').trim();
      const rawAuthor = String(urlObj.searchParams.get('author') || '').trim();
      const platform = String(urlObj.searchParams.get('platform') || 'channels').trim().toLowerCase();
      const workspaceScope =
        (urlObj.searchParams.get('workspace_scope') || urlObj.searchParams.get('scope')) === 'benchmark'
          ? 'benchmark'
          : 'vault';
      const mode = urlObj.searchParams.get('mode') === 'now' ? 'now' : 'next';
      const niche = String(urlObj.searchParams.get('niche') || '').trim();
      const origName = String(urlObj.searchParams.get('filename') || 'video.mp4').trim();
      const ext = ['.mp4', '.mov', '.mkv', '.webm'].includes(path.extname(origName).toLowerCase())
        ? path.extname(origName).toLowerCase()
        : '.mp4';

      const maxUploadBytes = 260 * 1024 * 1024;
      const hash = crypto.createHash('sha1');
      const tmpUpload = path.join(CHANNELS_INBOX_DIR, `upload_${Date.now()}_${Math.random().toString(16).slice(2, 8)}${ext}`);
      fs.mkdirSync(CHANNELS_INBOX_DIR, { recursive: true });

      let receivedBytes = 0;
      try {
        await streamRequestToFile(req, tmpUpload, maxUploadBytes);
        const st = fs.statSync(tmpUpload);
        receivedBytes = st.size;
        const hashData = fs.readFileSync(tmpUpload);
        hash.update(hashData);
      } catch (upErr) {
        try { if (fs.existsSync(tmpUpload)) fs.unlinkSync(tmpUpload); } catch {}
        sendJson(res, 400, { ok: false, error: String(upErr?.message || '上传失败') });
        return true;
      }

      if (receivedBytes < 4096) {
        try { if (fs.existsSync(tmpUpload)) fs.unlinkSync(tmpUpload); } catch {}
        sendJson(res, 400, { ok: false, error: '上传的视频文件为空或损坏' });
        return true;
      }

      const fileId = hash.digest('hex').slice(0, 16);
      const videoKey = `${platform}:${fileId}`;
      const safeFolder = videoKey.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64);
      const destAbs = path.join(MEDIA_DIR, safeFolder, 'video.mp4');
      fs.mkdirSync(path.dirname(destAbs), { recursive: true });

      const cfg = store.getConfig();
      const preset = cfg.storage?.video_codec_preset && cfg.storage.video_codec_preset !== 'off' ? cfg.storage.video_codec_preset : 'h264_balanced';
      const comp = await compressVideoForCache(tmpUpload, destAbs, preset);
      if (!comp.ok) {
        fs.copyFileSync(tmpUpload, destAbs);
      }
      try { if (fs.existsSync(tmpUpload)) fs.unlinkSync(tmpUpload); } catch {}

      const fallbackTitle = path.basename(origName, path.extname(origName)).replace(/[_-]+/g, ' ').trim() || '视频号本地导入视频';
      const finalTitle = (rawTitle || fallbackTitle).slice(0, 120);
      const importRes = store.importItems(
        [
          {
            video_key: videoKey,
            platform,
            title: finalTitle,
            author: rawAuthor || (platform === 'channels' ? '视频号创作者' : ''),
            local_video_path: `/api/media/${safeFolder}/video.mp4`,
            source_list: workspaceScope === 'benchmark' ? '对标' : '收藏',
            penetration_level: 'L1',
            penetration_note: '微信视频号本地 MP4 零风控直通导入',
            workspace_scope: workspaceScope,
            deconstruct_status: workspaceScope === 'benchmark' ? (mode === 'now' ? 'queued_now' : 'queued_next') : 'none',
            benchmark_niche: niche,
            collected_at: getBeijingDateString(),
          },
        ],
        'channels-upload',
        `本地直通导入 ${finalTitle}`
      );
      const itemId = importRes.touched_ids?.[0];
      const item = itemId ? store.getItemById(itemId) : store.listItems({ workspace_scope: 'all', status: 'all' }).find((x) => x.video_key === videoKey);

      let task = null;
      if (workspaceScope === 'benchmark' && item) {
        task = store.enqueueCompoundTask({
          target_type: 'video',
          target_id: item.id,
          video_key: videoKey,
          platform,
          title: item.title,
          author: item.author,
          mode,
        });
        if (mode === 'now') {
          enqueueLocalDeconstruct(getStore, broadcast, item.id, task.id);
        }
      }

      broadcast('vault_updated', { reason: 'channels_uploaded', id: item?.id, workspace_scope: workspaceScope });
      sendJson(res, 200, { ok: true, item, task, compression: comp.ok ? comp : null });
      return true;
    }

    return false;
  };
}

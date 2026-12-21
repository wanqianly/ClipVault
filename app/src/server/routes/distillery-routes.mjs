import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { buildAiEditingHandoff } from '../compound-engine.mjs';

export function createDistilleryRoutes({
  APP_ROOT,
  SERVER_DIR,
  MEDIA_DIR,
  DISTILLERY_DIR,
  DISTILLERY_ASSETS_DIR,
  DEMO_ASSETS_DIR,
  isInsideDir,
}) {
  return async function handleDistilleryRoutes(ctx) {
    const { req, res, method, pathname, urlObj, getStore, sendJson, readBody, broadcast } = ctx;
    const store = getStore();

    if (method === 'GET' && pathname === '/api/distillery/notes') {
      const filters = Object.fromEntries(urlObj.searchParams.entries());
      const notes = store.listDistilledNotes(filters);
      const stats = store.getDistilleryStats();
      sendJson(res, 200, { ok: true, notes, total: notes.length, stats });
      return true;
    }

    if (method === 'POST' && pathname === '/api/distillery/notes') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const created = store.createDistilledNote(body);
      broadcast('vault_updated', { reason: 'distillery_updated', note_id: created?.id });
      sendJson(res, 200, { ok: true, note: created, stats: store.getDistilleryStats() });
      return true;
    }

    if (method === 'POST' && pathname === '/api/distillery/copy-frame') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const rawSrc = String(body.src || '').trim();
      let sourceAbs = '';
      if (rawSrc.startsWith('/api/distillery-assets/')) {
        const rel = rawSrc.replace(/^\/api\/distillery-assets\//, '').replace(/^\/+/, '');
        const abs = path.resolve(DISTILLERY_ASSETS_DIR, rel);
        if (isInsideDir(abs, DISTILLERY_ASSETS_DIR) && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
          sendJson(res, 200, {
            ok: true,
            frame: {
              id: `fr_${Date.now().toString(36)}`,
              src: rawSrc,
              abs_path: abs,
              timestamp: String(body.timestamp || '').trim().slice(0, 16),
              caption: String(body.caption || '').trim().slice(0, 160),
              video_key: String(body.video_key || '').trim(),
              video_title: String(body.video_title || '').trim().slice(0, 140),
            },
          });
          return true;
        }
      } else if (rawSrc.startsWith('/api/media/')) {
        const rel = rawSrc.replace(/^\/api\/media\//, '').replace(/^\/+/, '');
        const abs = path.resolve(MEDIA_DIR, rel);
        if (isInsideDir(abs, MEDIA_DIR) && fs.existsSync(abs) && fs.statSync(abs).isFile()) sourceAbs = abs;
      } else if (rawSrc.startsWith('/api/demo-assets/')) {
        const rel = rawSrc.replace(/^\/api\/demo-assets\//, '').replace(/^\/+/, '');
        const abs = path.resolve(DEMO_ASSETS_DIR, rel);
        if (isInsideDir(abs, DEMO_ASSETS_DIR) && fs.existsSync(abs) && fs.statSync(abs).isFile()) sourceAbs = abs;
      }
      if (!sourceAbs) {
        sendJson(res, 404, { ok: false, error: '未找到可拷贝的本地关键帧文件' });
        return true;
      }
      const ext = ['.jpg', '.jpeg', '.png', '.webp'].includes(path.extname(sourceAbs).toLowerCase())
        ? path.extname(sourceAbs).toLowerCase()
        : '.jpg';
      const buf = fs.readFileSync(sourceAbs);
      const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 16);
      const fileName = `frame_${hash}${ext}`;
      const destAbs = path.join(DISTILLERY_ASSETS_DIR, fileName);
      fs.mkdirSync(DISTILLERY_ASSETS_DIR, { recursive: true });
      if (!fs.existsSync(destAbs)) fs.writeFileSync(destAbs, buf);
      sendJson(res, 200, {
        ok: true,
        frame: {
          id: `fr_${hash.slice(0, 8)}`,
          src: `/api/distillery-assets/${fileName}`,
          abs_path: destAbs,
          timestamp: String(body.timestamp || '').trim().slice(0, 16),
          caption: String(body.caption || '').trim().slice(0, 160),
          video_key: String(body.video_key || '').trim(),
          video_title: String(body.video_title || '').trim().slice(0, 140),
        },
      });
      return true;
    }

    const distNoteExportMatch = pathname.match(/^\/api\/distillery\/notes\/(\d+)\/export-md$/);
    if (method === 'GET' && distNoteExportMatch) {
      const note = store.getDistilledNoteById(Number(distNoteExportMatch[1]));
      if (!note) {
        sendJson(res, 404, { ok: false, error: '沉淀笔记不存在' });
        return true;
      }
      const md = note.markdown_path && fs.existsSync(note.markdown_path)
        ? fs.readFileSync(note.markdown_path, 'utf8')
        : `# ${note.title}\n\n${note.content_md || ''}`;
      res.writeHead(200, {
        'Content-Type': 'text/markdown; charset=utf-8',
        'Content-Disposition': `attachment; filename="distilled-note-${note.id}.md"`,
      });
      res.end(md);
      return true;
    }

    const distNoteEditMatch = pathname.match(/^\/api\/distillery\/notes\/(\d+)\/(?:editing-handoff|adudir-handoff)$/);
    if (method === 'GET' && distNoteEditMatch) {
      const note = store.getDistilledNoteById(Number(distNoteEditMatch[1]));
      if (!note) {
        sendJson(res, 404, { ok: false, error: '沉淀笔记不存在' });
        return true;
      }
      const defaultTool = pathname.endsWith('/adudir-handoff') ? 'adudir' : 'doubao_codex';
      const toolId = String(urlObj.searchParams.get('tool') || defaultTool).trim();
      const handoff = buildAiEditingHandoff({
        kind: 'distillery',
        toolId,
        note,
        persona: store.getCreatorPersona(),
        mediaDirAbs: MEDIA_DIR,
        distilleryDirAbs: DISTILLERY_DIR,
        mcpServerPath: path.resolve(APP_ROOT, 'src', 'mcp', 'mcp-server.mjs'),
        pipelineCliPath: path.join(SERVER_DIR, 'pipeline.mjs'),
      });
      sendJson(res, 200, handoff);
      return true;
    }

    const distNoteMatch = pathname.match(/^\/api\/distillery\/notes\/(\d+)$/);
    if (distNoteMatch) {
      const noteId = Number(distNoteMatch[1]);
      if (method === 'GET') {
        const note = store.getDistilledNoteById(noteId);
        sendJson(res, note ? 200 : 404, note ? { ok: true, note } : { ok: false, error: '沉淀笔记不存在' });
        return true;
      }
      if (method === 'PATCH') {
        const body = JSON.parse((await readBody(req)) || '{}');
        const updated = store.updateDistilledNote(noteId, body);
        if (updated) broadcast('vault_updated', { reason: 'distillery_updated', note_id: noteId });
        sendJson(res, updated ? 200 : 404, updated ? { ok: true, note: updated, stats: store.getDistilleryStats() } : { ok: false, error: '沉淀笔记不存在' });
        return true;
      }
      if (method === 'DELETE') {
        const ok = store.deleteDistilledNote(noteId);
        if (ok) broadcast('vault_updated', { reason: 'distillery_deleted', note_id: noteId });
        sendJson(res, ok ? 200 : 404, ok ? { ok: true, stats: store.getDistilleryStats() } : { ok: false, error: '沉淀笔记不存在' });
        return true;
      }
    }

    return false;
  };
}

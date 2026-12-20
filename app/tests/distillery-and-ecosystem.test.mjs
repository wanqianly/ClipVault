import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT = path.resolve(__dirname, '..');
const PORT = 4789;
const BASE_URL = `http://127.0.0.1:${PORT}`;

async function waitForHealth(timeoutMs = 10_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return await res.json();
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Server did not become healthy in time');
}

describe('Personal Knowledge Distillery Survival & AduDirector Open Handoff', () => {
  let tmpDir;
  let serverProc;
  let videoId = 0;
  let videoKey = '';
  let noteId = 0;
  let copiedFrameUrl = '';

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-distill-'));
    // Prepare a real fake MP4 & keyframe inside isolated MEDIA_DIR
    const safeFolder = 'douyin_9988776655';
    const mediaFolder = path.join(tmpDir, 'media', safeFolder);
    fs.mkdirSync(mediaFolder, { recursive: true });
    fs.writeFileSync(path.join(mediaFolder, 'video.mp4'), Buffer.alloc(64 * 1024, 0x22));
    // Valid 1x1 PNG header bytes so copy-frame & static serving work realistically
    const tinyPng = Buffer.from(
      '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c49444154789c63f80f00000101000518d4e2130000000049454e44ae426082',
      'hex'
    );
    fs.writeFileSync(path.join(mediaFolder, 'kf_01.png'), tinyPng);

    serverProc = spawn(process.execPath, [path.join(APP_ROOT, 'src', 'server', 'server.mjs')], {
      cwd: APP_ROOT,
      env: {
        ...process.env,
        CLIPVAULT_DATA_DIR: tmpDir,
        CLIPVAULT_PORT: String(PORT),
        CLIPVAULT_HOST: '127.0.0.1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    await waitForHealth();

    // Seed one real video with local MP4 + keyframe
    const impRes = await (
      await fetch(`${BASE_URL}/api/import`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          source: 'test-seed',
          items: [
            {
              video_key: 'douyin:9988776655',
              platform: 'douyin',
              title: '系统思维：把碎片视频沉淀成自己的框架',
              author: '思考实验室',
              url: 'https://www.douyin.com/video/9988776655',
              local_video_path: `/api/media/${safeFolder}/video.mp4`,
              cover_url: `/api/media/${safeFolder}/kf_01.png`,
              keyframes: [{ timestamp: '00:15', src: `/api/media/${safeFolder}/kf_01.png`, caption: '三层沉淀框架图' }],
              tldr: '视频是流转消耗品，亲手写进沉淀池的笔记才是永久资产',
              key_points: ['[00:15] 区分消耗性媒体与永久知识资产', '[00:48] 边看口播边写自己的提炼'],
              transcript: '[00:00] 刷了一千条收藏却记不住？因为你把视频当资产了。[00:15] 真正值钱的是你消化后写下来的三句话。',
              penetration_level: 'L4',
              collected_at: '2026-12-20',
            },
          ],
        }),
      })
    ).json();
    assert.equal(impRes.ok, true);
    videoId = impRes.touched_ids[0];
    videoKey = 'douyin:9988776655';
  });

  after(() => {
    try {
      serverProc?.kill();
    } catch {}
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
  });

  it('copies keyframes independently, writes Markdown mirror, and preserves note 100% after video hard-delete', async () => {
    // 1. Copy keyframe into permanent distillery/assets/
    const cpRes = await (
      await fetch(`${BASE_URL}/api/distillery/copy-frame`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          src: '/api/media/douyin_9988776655/kf_01.png',
          timestamp: '00:15',
          caption: '三层沉淀框架图',
          video_key: videoKey,
          video_title: '系统思维：把碎片视频沉淀成自己的框架',
        }),
      })
    ).json();
    assert.equal(cpRes.ok, true);
    assert.ok(cpRes.frame.src.startsWith('/api/distillery-assets/'));
    copiedFrameUrl = cpRes.frame.src;

    // 2. Create personal distilled note referencing that video + copied frame
    const createRes = await (
      await fetch(`${BASE_URL}/api/distillery/notes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: '我的短视频沉淀方法论',
          summary: '看过的视频放心删掉腾硬盘，自己总结的笔记和关键帧永远留在沉淀池',
          content_md: '## 核心原则\n- 视频只是输入，个人笔记才是复利\n> [00:15] 真正值钱的是你消化后写下来的三句话',
          category: '认知心法',
          tags: ['沉淀池', '知识管理'],
          maturity: 'distilled',
          source_video: {
            video_id: videoId,
            video_key: videoKey,
            title: '系统思维：把碎片视频沉淀成自己的框架',
            author: '思考实验室',
            platform: 'douyin',
            url: 'https://www.douyin.com/video/9988776655',
            collected_at: '2026-12-20',
          },
          saved_frames: [cpRes.frame],
        }),
      })
    ).json();
    assert.equal(createRes.ok, true);
    noteId = createRes.note.id;
    assert.ok(fs.existsSync(createRes.note.markdown_path), 'Markdown mirror must exist on disk');
    assert.equal(createRes.note.source_videos[0].still_exists, true);
    assert.equal(createRes.note.source_videos[0].has_local_video, true);

    // 3. Release ONLY heavy local MP4 first via release-media -> card & note stay intact, MP4 freed!
    const relRes = await (await fetch(`${BASE_URL}/api/items/${videoId}/release-media`, { method: 'POST' })).json();
    assert.equal(relRes.ok, true);
    assert.ok(relRes.freed_bytes >= 64 * 1024, 'should report freed MP4 bytes');
    assert.equal(relRes.item.local_video_path, '');

    // 4. Hard-delete the video completely from the vault -> Note & copied frame MUST survive 100%!
    const delRes = await (await fetch(`${BASE_URL}/api/items/${videoId}`, { method: 'DELETE' })).json();
    assert.equal(delRes.ok, true);
    assert.equal(delRes.preserved_notes_count, 1, 'must report 1 preserved personal note');

    // Verify note still exists & source_video cleanly shows released: true
    const afterNoteRes = await (await fetch(`${BASE_URL}/api/distillery/notes/${noteId}`)).json();
    assert.equal(afterNoteRes.ok, true);
    assert.equal(afterNoteRes.note.title, '我的短视频沉淀方法论');
    assert.equal(afterNoteRes.note.source_videos[0].released, true);
    assert.equal(afterNoteRes.note.source_videos[0].still_exists, false);
    assert.equal(afterNoteRes.note.saved_frames.length, 1);

    // Verify copied frame still serves HTTP 200 even after original video was deleted!
    const imgResp = await fetch(`${BASE_URL}${copiedFrameUrl}`);
    assert.equal(imgResp.status, 200);
  });

  it('generates honest non-bundled AI Editing Tools & AduDirector handoff packs from distillery notes and global setup', async () => {
    // Global AI Editing Tools Hub setup (no video/note required!)
    const globalRes = await (await fetch(`${BASE_URL}/api/ecosystem/ai-editing?tool=doubao_codex`)).json();
    assert.equal(globalRes.ok, true);
    assert.equal(globalRes.kind, 'setup');
    assert.equal(globalRes.tool.id, 'doubao_codex');
    assert.ok(Array.isArray(globalRes.catalog.tools) && globalRes.catalog.tools.length >= 4);
    assert.match(globalRes.setup_prompt_markdown, /豆包|Codex/);

    // Note-attached Doubao/Codex editing handoff
    const noteDoubaoRes = await (await fetch(`${BASE_URL}/api/distillery/notes/${noteId}/editing-handoff?tool=doubao_codex`)).json();
    assert.equal(noteDoubaoRes.ok, true);
    assert.equal(noteDoubaoRes.kind, 'distillery');
    assert.equal(noteDoubaoRes.tool.id, 'doubao_codex');
    assert.match(noteDoubaoRes.prompt_markdown, /我的短视频沉淀方法论/);
    assert.ok(noteDoubaoRes.asset_paths.length >= 1, 'should include permanent copied keyframe disk path');

    // Backwards-compatible AduDirector (.motion / MEP) endpoint
    const handoffRes = await (await fetch(`${BASE_URL}/api/distillery/notes/${noteId}/adudir-handoff`)).json();
    assert.equal(handoffRes.ok, true);
    assert.equal(handoffRes.kind, 'distillery');
    assert.match(handoffRes.ecosystem.repo_url, /github\.com\/adunext\/adudir-open/);
    assert.match(handoffRes.ecosystem.disclaimer, /不内置|不捆绑/);
    assert.match(handoffRes.prompt_markdown, /我的短视频沉淀方法论/);
    assert.match(handoffRes.prompt_markdown, /\.motion/);
    assert.ok(handoffRes.asset_paths.length >= 1, 'should include permanent copied keyframe disk path');
  });

  it('exposes personal distillery notes strictly read-only over MCP clipvault_distillery_search', async () => {
    const mcp = spawn(process.execPath, [path.join(APP_ROOT, 'src', 'mcp', 'mcp-server.mjs')], {
      cwd: APP_ROOT,
      env: { ...process.env, CLIPVAULT_DATA_DIR: tmpDir, CLIPVAULT_PORT: String(PORT) },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const pending = new Map();
    let buf = '';
    mcp.stdout.setEncoding('utf8');
    mcp.stdout.on('data', (chunk) => {
      buf += chunk;
      let idx;
      while ((idx = buf.indexOf('\n')) !== -1) {
        const line = buf.slice(0, idx).trim();
        buf = buf.slice(idx + 1);
        if (!line) continue;
        const msg = JSON.parse(line);
        const r = pending.get(msg.id);
        if (r) {
          pending.delete(msg.id);
          r(msg);
        }
      }
    });
    const rpc = (id, method, params = {}) =>
      new Promise((resolve) => {
        pending.set(id, resolve);
        mcp.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      });

    try {
      await rpc(1, 'initialize', {});
      const searchResp = await rpc(2, 'tools/call', {
        name: 'clipvault_distillery_search',
        arguments: { query: '沉淀方法论' },
      });
      const payload = JSON.parse(searchResp.result.content[0].text);
      assert.equal(payload.total, 1);
      assert.equal(payload.notes[0].title, '我的短视频沉淀方法论');
      assert.match(payload.read_only_policy, /只读/);
    } finally {
      mcp.kill();
    }
  });
});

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
const PORT = 4712;
const BASE_URL = `http://127.0.0.1:${PORT}`;

async function waitForHealth(url, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${url}/api/health`);
      if (r.ok) return await r.json();
    } catch {}
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Server did not become healthy in time');
}

describe('HTTP Server & MCP 19-Tool End-to-End Integration', () => {
  let tmpDir;
  let serverProc;

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-e2e-'));
    serverProc = spawn(process.execPath, [path.join(APP_ROOT, 'src', 'server', 'server.mjs')], {
      cwd: APP_ROOT,
      env: {
        ...process.env,
        CLIPVAULT_DATA_DIR: tmpDir,
        CLIPVAULT_PORT: String(PORT),
        CLIPVAULT_APP_VERSION: '2.2.0',
      },
      stdio: 'ignore',
    });
    const health = await waitForHealth(BASE_URL);
    assert.equal(health.ok, true);
    assert.equal(health.version, '2.2.0');
  });

  after(async () => {
    if (serverProc && !serverProc.killed) {
      const exited = new Promise((resolve) => serverProc.once('exit', resolve));
      serverProc.kill();
      await Promise.race([exited, new Promise((r) => setTimeout(r, 2000))]);
    }
    if (tmpDir) {
      for (let i = 0; i < 6; i++) {
        try {
          fs.rmSync(tmpDir, { recursive: true, force: true });
          break;
        } catch {
          await new Promise((r) => setTimeout(r, 120));
        }
      }
    }
  });

  it('loads built-in 3.1 demo video, streams with HTTP 206 Range, blocks traversal, and clears cleanly', async () => {
    const loadRes = await fetch(`${BASE_URL}/api/demo/load`, { method: 'POST' });
    assert.equal(loadRes.status, 200);
    const loaded = await loadRes.json();
    assert.equal(loaded.ok, true);
    assert.ok(loaded.demo_item_id);
    assert.equal(loaded.demo_item.local_video_path, '/api/demo-assets/clipvault_demo_3.1.mp4');

    // HTTP Range 206 streaming verification
    const rangeRes = await fetch(`${BASE_URL}${loaded.demo_item.local_video_path}`, {
      headers: { Range: 'bytes=0-1023' },
    });
    assert.equal(rangeRes.status, 206);
    assert.match(rangeRes.headers.get('content-range') || '', /^bytes 0-1023\/\d+$/);
    assert.equal(rangeRes.headers.get('content-type'), 'video/mp4');
    const buf = await rangeRes.arrayBuffer();
    assert.equal(buf.byteLength, 1024);

    // Path traversal defense on demo-assets
    const travRes = await fetch(`${BASE_URL}/api/demo-assets/..%2F..%2Fpackage.json`);
    assert.equal(travRes.status, 404);

    // Clear demo cleanly
    const clearRes = await fetch(`${BASE_URL}/api/demo/clear`, { method: 'POST' });
    assert.equal(clearRes.status, 200);
    const cleared = await clearRes.json();
    assert.equal(cleared.deleted, 1);
  });

  it('handles multi-creator follow and unfollow over HTTP with zero ghost items', async () => {
    // Seed 2 videos from 2 creators
    const imp = await fetch(`${BASE_URL}/api/import`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source: 'test',
        items: [
          {
            video_key: 'douyin:http_a',
            platform: 'douyin',
            title: '博主一号作品',
            author: 'HTTP博主一',
            author_sec_uid: 'sec_http_1',
            category: 'AI工具',
            tldr: '测试一号总结',
            penetration_level: 'L4',
          },
          {
            video_key: 'douyin:http_b',
            platform: 'douyin',
            title: '博主二号作品',
            author: 'HTTP博主二',
            author_sec_uid: 'sec_http_2',
            category: '效率神器',
            tldr: '测试二号总结',
            penetration_level: 'L4',
          },
        ],
      }),
    });
    assert.equal(imp.status, 200);

    const add1 = await (await fetch(`${BASE_URL}/api/creators`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: 'douyin', nickname: 'HTTP博主一', sec_uid: 'sec_http_1' }),
    })).json();
    const add2 = await (await fetch(`${BASE_URL}/api/creators`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ platform: 'douyin', nickname: 'HTTP博主二', sec_uid: 'sec_http_2' }),
    })).json();

    const zoneBoth = await (await fetch(`${BASE_URL}/api/creator-zone`)).json();
    assert.equal(zoneBoth.creators.length, 2);
    assert.equal(zoneBoth.total, 2);

    // Unfollow creator 1
    const del1 = await fetch(`${BASE_URL}/api/creators/${add1.creator.id}`, { method: 'DELETE' });
    assert.equal(del1.status, 200);

    const zoneAfter1 = await (await fetch(`${BASE_URL}/api/creator-zone`)).json();
    assert.equal(zoneAfter1.creators.length, 1);
    assert.equal(zoneAfter1.total, 1);
    assert.equal(zoneAfter1.items[0].author, 'HTTP博主二');

    // Unfollow creator 2
    await fetch(`${BASE_URL}/api/creators/${add2.creator.id}`, { method: 'DELETE' });
    const zoneEmpty = await (await fetch(`${BASE_URL}/api/creator-zone`)).json();
    assert.equal(zoneEmpty.creators.length, 0);
    assert.equal(zoneEmpty.total, 0);
  });

  it('exposes all 20 MCP tools cleanly via stdio JSON-RPC (with read-only distillery search & extract_music)', async () => {
    const mcp = spawn(process.execPath, [path.join(APP_ROOT, 'src', 'mcp', 'mcp-server.mjs')], {
      cwd: APP_ROOT,
      env: { ...process.env, CLIPVAULT_DATA_DIR: tmpDir, CLIPVAULT_PORT: String(PORT) },
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const responses = [];
    let buffer = '';
    const done = new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('MCP response timeout')), 8000);
      mcp.stdout.on('data', (chunk) => {
        buffer += chunk.toString('utf8');
        let idx;
        while ((idx = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, idx).trim();
          buffer = buffer.slice(idx + 1);
          if (!line) continue;
          try {
            const msg = JSON.parse(line);
            responses.push(msg);
            if (msg.id === 2) {
              clearTimeout(timer);
              resolve(msg);
            }
          } catch {}
        }
      });
    });

    mcp.stdin.write(
      JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '1.0' } },
      }) + '\n'
    );
    mcp.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }) + '\n');

    const toolsResp = await done;
    mcp.kill();

    const tools = toolsResp?.result?.tools || [];
    assert.equal(tools.length, 52, `expected 52 MCP tools, got ${tools.length}`);
    const names = new Set(tools.map((t) => t.name));
    assert.ok(names.has('clip_ecosystem_manifest'));
    assert.ok(names.has('clippro_list_agent_jobs'));
    assert.ok(names.has('clippro_complete_agent_job'));
    assert.ok(names.has('clippro_get_dispatch_pack'));
    assert.ok(names.has('clippro_update_dispatch_platform'));
    assert.ok(names.has('clippro_list_pending_metrics_tasks'));
    assert.ok(names.has('clippro_commit_publish_metrics'));
    assert.ok(names.has('clippro_list_ideas_and_voice'));
    assert.ok(names.has('clippro_capture_idea_or_voice'));
    assert.ok(names.has('clippro_save_skill'));
    assert.ok(names.has('clippro_lyria_status'));
    assert.ok(names.has('clippro_unpack_fragment'));
    assert.ok(names.has('clippro_auto_unpack_fragments'));
    assert.ok(names.has('clippro_list_fragments'));
    assert.ok(names.has('clippro_sync_hot_music'));
    assert.ok(names.has('clippro_separate_audio'));
    assert.ok(names.has('clippro_update_benchmark_creator'));
    assert.ok(names.has('clippro_creator_persona'));
    assert.ok(names.has('clippro_list_video_trends'));
    assert.ok(names.has('clippro_sync_video_trends'));
    assert.ok(names.has('clipvault_next_batch'));
    assert.ok(names.has('clipvault_extract_frames'));
    assert.ok(names.has('clipvault_extract_music'));
    assert.ok(names.has('clipvault_list_clippro_assets'));
    assert.ok(names.has('clipvault_promote_to_clippro'));
    assert.ok(names.has('clippro_list_fx'));
    assert.ok(names.has('clippro_get_fx_spec'));
    assert.ok(names.has('clippro_list_video_templates'));
    assert.ok(names.has('clippro_commit_music'));
    assert.ok(names.has('clippro_commit_blueprint'));
    assert.ok(names.has('clippro_export_remake_pack'));

    // Also verify HTTP zero-hallucination #FX spec endpoint works for #FX03 (React Bits Aurora GLSL)
    const fxSpecRes = await fetch(`${BASE_URL}/api/clippro/fx/FX03/spec`);
    assert.equal(fxSpecRes.status, 200);
    const fxSpec = await fxSpecRes.json();
    assert.equal(fxSpec.ok, true);
    assert.equal(fxSpec.code, '#FX03');
    assert.ok(fxSpec.install_cmd.includes('Aurora-TS-TW'));
    assert.ok(names.has('clipvault_repair_queue'));
    assert.ok(names.has('clipvault_unfollow_creator'));
    assert.ok(names.has('clipvault_compound_list'));
    assert.ok(names.has('clipvault_compound_manage'));
    assert.ok(names.has('clipvault_compound_commit'));
    assert.ok(names.has('clipvault_distillery_search'));
    // Guard: no MCP mutation/deletion tools exist for user's personal distillery
    assert.ok(!names.has('clipvault_distillery_delete'));
    assert.ok(!names.has('clipvault_distillery_write'));
  });
});

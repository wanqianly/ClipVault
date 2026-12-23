import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createDatabase } from '../src/server/db.mjs';
import { MUSIC_COMPLIANCE_NOTE, mergeMusicMeta, normalizeMusicMeta } from '../src/server/parser.mjs';
import { buildRemixAssetPack } from '../src/server/compound-engine.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const APP_ROOT = path.resolve(__dirname, '..');

function detectFfmpeg() {
  try {
    const r = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore', timeout: 5_000 });
    return r.status === 0;
  } catch {
    return false;
  }
}

const HAS_FFMPEG = detectFfmpeg();

function make120BpmTestMp4(destPath) {
  // Synthesize an 8-second 120 BPM pulsed kick + dummy 160x90 video using FFmpeg
  execFileSync(
    'ffmpeg',
    [
      '-y',
      '-f', 'lavfi',
      '-i', 'color=c=black:s=160x90:r=15:d=8',
      '-f', 'lavfi',
      '-i', "aevalsrc='0.85*sin(2*PI*110*t)*exp(-18*mod(t,0.5))':s=44100:d=8",
      '-shortest',
      '-c:v', 'libx264',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-b:a', '128k',
      destPath,
    ],
    { stdio: 'ignore', timeout: 30_000 }
  );
}

test('normalizeMusicMeta & mergeMusicMeta preserve platform truth and attach compliance note', () => {
  assert.equal(normalizeMusicMeta(null), null);
  assert.equal(normalizeMusicMeta({}), null);

  const plat = normalizeMusicMeta({
    title: '夜的钢琴曲五',
    author: '石进',
    album: '夜的钢琴曲',
    music_id: '7123456789',
    platform: 'douyin',
    source_kind: 'bgm',
    duration_sec: 185,
    detected_via: 'douyin_aweme_music',
  });
  assert.ok(plat);
  assert.equal(plat.title, '夜的钢琴曲五');
  assert.equal(plat.author, '石进');
  assert.equal(plat.compliance_note, MUSIC_COMPLIANCE_NOTE);
  assert.equal(plat.detected_via, 'douyin_aweme_music');

  const audio = normalizeMusicMeta({
    local_audio_path: '/api/media/douyin_1/audio.m4a',
    audio_codec: 'aac',
    audio_bitrate_kbps: 128,
    audio_size_bytes: 245760,
    bpm: 120,
    beat_confidence: 0.72,
    beat_markers_sec: [0.5, 1.0, 1.5, 2.0],
    highlight_beats_sec: [1.0, 3.0],
    energy_profile: [20, 90, 30, 88],
    detected_via: 'ffmpeg_numpy_rhythm',
  });
  const merged = mergeMusicMeta(plat, audio);
  assert.equal(merged.title, '夜的钢琴曲五');
  assert.equal(merged.detected_via, 'douyin_aweme_music');
  assert.equal(merged.bpm, 120);
  assert.equal(merged.local_audio_path, '/api/media/douyin_1/audio.m4a');
  assert.deepEqual(merged.highlight_beats_sec, [1.0, 3.0]);
});

test('6-platform Python music metadata extractors parse authentic payloads accurately', () => {
  const pyCode = `
import json, importlib.util, sys
def load(p, name):
    spec = importlib.util.spec_from_file_location(name, p)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m

dy = load(r"${path.join(APP_ROOT, 'src', 'adapters', 'douyin', 'fetch_douyin.py')}", "dy")
bi = load(r"${path.join(APP_ROOT, 'src', 'adapters', 'bilibili', 'fetch_bilibili.py')}", "bi")
ks = load(r"${path.join(APP_ROOT, 'src', 'adapters', 'kuaishou', 'fetch_kuaishou.py')}", "ks")
xhs = load(r"${path.join(APP_ROOT, 'src', 'adapters', 'xiaohongshu', 'fetch_xiaohongshu.py')}", "xhs")
yt = load(r"${path.join(APP_ROOT, 'src', 'adapters', 'youtube', 'fetch_youtube.py')}", "yt")

res = {
    "douyin": dy.extract_douyin_music({"music": {"id_str": "777", "title": "夏天的风", "author": "温岚", "album": "温岚", "duration": 210, "is_original": False}}),
    "douyin_orig": dy.extract_douyin_music({"music": {"id_str": "888", "title": "小明创作的原声", "owner_nickname": "小明", "duration": 18000}}),
    "bilibili": bi.extract_bilibili_music({"music_title": "B站背景音乐", "music_id": "MA1234"}),
    "kuaishou": ks.extract_ks_music({"photo": {"soundTrack": {"id": "ks1", "name": "快手鼓点", "artist": "DJ", "type": "music"}}}),
    "xiaohongshu": xhs.extract_xhs_music({"video": {"music": {"id": "x1", "title": "轻快LoFi", "author": "BeatLab"}}}),
    "youtube": yt.extract_youtube_music({"track": "Synthwave", "artist": "Neon", "album": "Drive"}),
}
print(json.dumps(res, ensure_ascii=False))
`;
  const out = execFileSync('python', ['-c', pyCode], { encoding: 'utf8' });
  const parsed = JSON.parse(out.trim());
  assert.equal(parsed.douyin.title, '夏天的风');
  assert.equal(parsed.douyin.source_kind, 'bgm');
  assert.equal(parsed.douyin_orig.is_original_sound, true);
  assert.equal(parsed.douyin_orig.duration_sec, 18);
  assert.equal(parsed.bilibili.title, 'B站背景音乐');
  assert.equal(parsed.kuaishou.title, '快手鼓点');
  assert.equal(parsed.xiaohongshu.title, '轻快LoFi');
  assert.equal(parsed.youtube.title, 'Synthwave');
  assert.equal(parsed.youtube.author, 'Neon');
});

test('clipvault_penetrate.py --extract-music extracts audio.m4a, 48-bar energy & BPM from real 120 BPM video', (t) => {
  if (!HAS_FFMPEG) {
    t.skip('ffmpeg not installed in PATH');
    return;
  }
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-music-py-'));
  try {
    const mp4 = path.join(tmpDir, 'beat120.mp4');
    const mediaRoot = path.join(tmpDir, 'media');
    make120BpmTestMp4(mp4);

    const out = execFileSync(
      'python',
      [
        path.join(APP_ROOT, 'tools', 'clipvault_penetrate.py'),
        '--extract-music',
        '--video', mp4,
        '--video-key', 'douyin:beat120',
        '--media-root', mediaRoot,
      ],
      { encoding: 'utf8', timeout: 60_000 }
    );
    const lines = out.trim().split(/\r?\n/).filter(Boolean);
    const res = JSON.parse(lines[lines.length - 1]);
    assert.equal(res.ok, true);
    assert.ok(res.music_meta.local_audio_path.endsWith('/audio.m4a'));
    const audioFile = path.join(mediaRoot, 'douyin_beat120', 'audio.m4a');
    assert.ok(fs.existsSync(audioFile) && fs.statSync(audioFile).size > 4096);
    assert.equal(res.music_meta.energy_profile.length, 48);
    assert.ok(res.music_meta.beat_markers_sec.length >= 6, `expected >= 6 beat markers, got ${res.music_meta.beat_markers_sec.length}`);
    assert.ok(res.music_meta.bpm >= 110 && res.music_meta.bpm <= 130, `expected ~120 BPM, got ${res.music_meta.bpm}`);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('DB persistence, HTTP 206 streaming, download, release, cleanup & remix pack integration', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-music-e2e-'));
  const mediaDir = path.join(tmpDir, 'media');
  const folder = path.join(mediaDir, 'douyin_990001');
  fs.mkdirSync(folder, { recursive: true });
  const mp4 = path.join(folder, 'video.mp4');
  const audioAbs = path.join(folder, 'audio.m4a');
  if (HAS_FFMPEG) {
    make120BpmTestMp4(mp4);
  } else {
    fs.writeFileSync(mp4, Buffer.alloc(4096, 0x11));
    fs.writeFileSync(audioAbs, Buffer.alloc(4096, 0x22));
  }

  const PORT = 4729;
  const dbPath = path.join(tmpDir, 'clipvault.db');
  const cfgPath = path.join(tmpDir, 'config.json');
  const store = createDatabase(dbPath, cfgPath);
  let serverProc = null;

  try {
    store.importItems(
      [
        {
          video_key: 'douyin:990001',
          platform: 'douyin',
          title: '卡点音乐测试视频',
          author: 'MusicLab',
          local_video_path: '/api/media/douyin_990001/video.mp4',
          penetration_level: 'L4',
          tldr: '测试音乐穿透与节拍卡点',
          music_meta: {
            title: '测试原声节拍',
            author: 'MusicLab',
            platform: 'douyin',
            source_kind: 'bgm',
            detected_via: 'douyin_aweme_music',
            ...(HAS_FFMPEG ? {} : { local_audio_path: '/api/media/douyin_990001/audio.m4a', bpm: 120, energy_profile: Array(48).fill(50) }),
          },
        },
      ],
      'test',
      'seed'
    );
    const item = store.listItems({ status: 'all' })[0];
    assert.equal(item.music_meta.title, '测试原声节拍');

    // Re-importing without music_meta must preserve existing music_meta
    store.importItems(
      [{ video_key: 'douyin:990001', platform: 'douyin', title: '卡点音乐测试视频', author: 'MusicLab' }],
      'test',
      'reimport'
    );
    const afterReimport = store.getItemById(item.id);
    assert.equal(afterReimport.music_meta.title, '测试原声节拍');
    store.close();

    // Start real HTTP server
    serverProc = spawn(process.execPath, [path.join(APP_ROOT, 'src', 'server', 'server.mjs')], {
      cwd: APP_ROOT,
      env: { ...process.env, CLIPVAULT_DATA_DIR: tmpDir, CLIPVAULT_PORT: String(PORT), CLIPVAULT_HOST: '127.0.0.1' },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let healthy = false;
    for (let i = 0; i < 30; i++) {
      await new Promise((r) => setTimeout(r, 200));
      try {
        const hr = await fetch(`http://127.0.0.1:${PORT}/api/health`);
        if (hr.ok) {
          healthy = true;
          break;
        }
      } catch {}
    }
    assert.equal(healthy, true, 'test HTTP server failed to become healthy');

    let latestItem = afterReimport;
    let audioUrl = '/api/media/douyin_990001/audio.m4a';

    // 1. Extract music via HTTP (when ffmpeg is installed)
    if (HAS_FFMPEG) {
      const exResp = await fetch(`http://127.0.0.1:${PORT}/api/items/${item.id}/music/extract`, { method: 'POST' });
      assert.equal(exResp.status, 200);
      const exData = await exResp.json();
      assert.equal(exData.ok, true);
      assert.equal(exData.music_meta.title, '测试原声节拍');
      assert.ok(exData.music_meta.local_audio_path.endsWith('/audio.m4a'));
      assert.equal(exData.music_meta.energy_profile.length, 48);
      latestItem = exData.item;
      audioUrl = exData.music_meta.local_audio_path;
    }

    // 2. Verify HTTP 206 Range streaming + audio/mp4 MIME
    const audioResp = await fetch(`http://127.0.0.1:${PORT}${audioUrl}`, {
      headers: { Range: 'bytes=0-1023' },
    });
    assert.equal(audioResp.status, 206);
    assert.match(audioResp.headers.get('content-type') || '', /audio\/mp4/);

    // 3. Verify download endpoint
    const dlResp = await fetch(`http://127.0.0.1:${PORT}/api/items/${item.id}/music/download`);
    assert.equal(dlResp.status, 200);
    assert.match(dlResp.headers.get('content-disposition') || '', /attachment;/);

    // 4. Verify remix asset pack includes music & compliance note
    const pack = buildRemixAssetPack(latestItem, {}, mediaDir);
    assert.ok(pack.markdown.includes('测试原声节拍'));
    assert.ok(pack.markdown.includes('版权合规提示'));
    assert.ok(pack.local_audio_abs.endsWith('audio.m4a'));

    // 5. Release audio file while keeping metadata
    const relResp = await fetch(`http://127.0.0.1:${PORT}/api/items/${item.id}/music/release`, { method: 'POST' });
    assert.equal(relResp.status, 200);
    const relData = await relResp.json();
    assert.equal(relData.ok, true);
    assert.equal(relData.music_meta.local_audio_path, '');
    assert.equal(relData.music_meta.title, '测试原声节拍');

    // Re-extract (when ffmpeg available) so hard-delete cleanup test verifies audio.m4a deletion too
    if (HAS_FFMPEG) {
      const exResp2 = await fetch(`http://127.0.0.1:${PORT}/api/items/${item.id}/music/extract`, { method: 'POST' });
      assert.equal(exResp2.status, 200);
      assert.ok(fs.existsSync(audioAbs));
    }

    const delResp = await fetch(`http://127.0.0.1:${PORT}/api/items/${item.id}`, { method: 'DELETE' });
    assert.equal(delResp.status, 200);
    assert.equal(fs.existsSync(audioAbs), false, 'hard-delete must remove exclusive audio.m4a');
  } finally {
    if (serverProc) serverProc.kill();
    await new Promise((r) => setTimeout(r, 300));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

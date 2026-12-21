/**
 * ClipVault Full-Vault Backup & Safe Restore Manager (backup-manager.mjs)
 *
 * Exports portable .zip backups containing:
 *   - Consistent SQLite snapshot (clipvault.db via VACUUM INTO or WAL checkpoint copy)
 *   - Personal Distillery (distillery/*.md + distillery/assets/*)
 *   - Settings, style memory, catalog index (clipvault.config.json, style_memory.json, catalog_index.md)
 *   - Optional media/ cache (disabled by default to keep core asset backups fast & lightweight)
 *
 * STRICT PRIVACY GUARD:
 *   NEVER includes auth/ cookies, *_cookies.json, *_state.json, or work/ temp files.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { resolvePythonBin } from './paths.mjs';

const FORBIDDEN_PATH_PATTERNS = [
  /(^|\/|\\)auth(\/|\\|$)/i,
  /_cookies\.json$/i,
  /_state\.json$/i,
  /(^|\/|\\)work(\/|\\|$)/i,
  /(^|\/|\\)updates(\/|\\|$)/i,
  /(^|\/|\\)backups(\/|\\|$)/i,
];

export function isForbiddenBackupEntry(relPath) {
  const norm = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
  return FORBIDDEN_PATH_PATTERNS.some((re) => re.test(norm));
}

function runPythonZipHelper(pyScript, args) {
  const py = resolvePythonBin();
  if (!py.ok) {
    throw new Error('需要 Python 环境执行标准 ZIP 打包/解包（请确认系统已安装 Python）');
  }
  const out = execFileSync(py.bin, [...py.prefixArgs, '-c', pyScript, ...args], {
    encoding: 'utf8',
    timeout: 180_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  return JSON.parse(String(out || '{}').trim() || '{}');
}

function snapshotSqliteSafe(db, dbPath, destPath) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  try {
    if (fs.existsSync(destPath)) fs.unlinkSync(destPath);
  } catch {}
  if (db) {
    try {
      const escaped = destPath.replace(/'/g, "''");
      db.exec(`VACUUM INTO '${escaped}';`);
      if (fs.existsSync(destPath) && fs.statSync(destPath).size > 0) return;
    } catch {}
    try {
      db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
    } catch {}
  }
  fs.copyFileSync(dbPath, destPath);
}

export function listBackups(dataDir) {
  const backupDir = path.join(dataDir, 'backups');
  if (!fs.existsSync(backupDir)) return [];
  const entries = [];
  for (const name of fs.readdirSync(backupDir)) {
    if (!name.toLowerCase().endsWith('.zip')) continue;
    const abs = path.join(backupDir, name);
    try {
      const st = fs.statSync(abs);
      if (!st.isFile()) continue;
      entries.push({
        filename: name,
        path: abs,
        size_bytes: st.size,
        size_mb: Number((st.size / (1024 * 1024)).toFixed(2)),
        created_at: st.mtime.toISOString(),
        is_pre_restore: name.startsWith('pre_restore_'),
      });
    } catch {}
  }
  entries.sort((a, b) => b.created_at.localeCompare(a.created_at));
  return entries;
}

export function createVaultBackup({
  dataDir,
  dbPath,
  db = null,
  appVersion = '3.6.0',
  includeMedia = false,
  prefix = 'clipvault_backup',
}) {
  const backupDir = path.join(dataDir, 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 15);
  const tag = includeMedia ? 'full_with_media' : 'core_assets';
  const filename = `${prefix}_${stamp}_${tag}.zip`;
  const zipPath = path.join(backupDir, filename);

  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-backup-stage-'));
  try {
    const dbSnap = path.join(stageDir, 'clipvault.db');
    snapshotSqliteSafe(db, dbPath, dbSnap);

    // Collect metadata summary
    let videoCount = 0;
    let noteCount = 0;
    if (db) {
      try {
        videoCount = Number(db.prepare('SELECT COUNT(*) AS c FROM videos WHERE is_demo = 0').get()?.c || 0);
        noteCount = Number(db.prepare('SELECT COUNT(*) AS c FROM distilled_notes').get()?.c || 0);
      } catch {}
    }

    const manifest = {
      schema: 'clipvault-backup-v1',
      app_version: appVersion,
      created_at: new Date().toISOString(),
      include_media: Boolean(includeMedia),
      video_count: videoCount,
      distilled_note_count: noteCount,
      privacy_note: '已自动排除 auth/ 登录凭证与临时缓存目录，可安全换机迁移',
    };
    fs.writeFileSync(path.join(stageDir, 'backup_manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

    const pyScript = `
import os, sys, json, zipfile, re

zip_path, stage_dir, data_dir, include_media = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4] == '1'
forbidden = [
  re.compile(r'(^|/)auth(/|$)', re.I),
  re.compile(r'_cookies\\.json$', re.I),
  re.compile(r'_state\\.json$', re.I),
  re.compile(r'(^|/)work(/|$)', re.I),
  re.compile(r'(^|/)updates(/|$)', re.I),
  re.compile(r'(^|/)backups(/|$)', re.I),
]
def is_forbidden(rel):
  norm = rel.replace('\\\\', '/').lstrip('/')
  return any(r.search(norm) for r in forbidden)

file_count = 0
with zipfile.ZipFile(zip_path, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
  # Always include staged DB snapshot & manifest
  for name in ('clipvault.db', 'backup_manifest.json'):
    p = os.path.join(stage_dir, name)
    if os.path.isfile(p):
      zf.write(p, name)
      file_count += 1

  # Safe top-level config/memory files
  for name in ('clipvault.config.json', 'style_memory.json', 'catalog_index.md'):
    p = os.path.join(data_dir, name)
    if os.path.isfile(p) and not is_forbidden(name):
      zf.write(p, name)
      file_count += 1

  # Always include Personal Distillery (Markdown + permanently saved keyframes)
  dirs_to_pack = ['distillery']
  if include_media:
    dirs_to_pack.append('media')

  for sub in dirs_to_pack:
    root_sub = os.path.join(data_dir, sub)
    if not os.path.isdir(root_sub):
      continue
    for cur, _, files in os.walk(root_sub):
      for fn in files:
        full = os.path.join(cur, fn)
        rel = os.path.relpath(full, data_dir).replace('\\\\', '/')
        if is_forbidden(rel):
          continue
        zf.write(full, rel)
        file_count += 1

size = os.path.getsize(zip_path)
print(json.dumps({'ok': True, 'file_count': file_count, 'size_bytes': size}))
`;
    const res = runPythonZipHelper(pyScript, [zipPath, stageDir, dataDir, includeMedia ? '1' : '0']);
    return {
      ok: true,
      filename,
      path: zipPath,
      size_bytes: Number(res.size_bytes || fs.statSync(zipPath).size),
      size_mb: Number((Number(res.size_bytes || fs.statSync(zipPath).size) / (1024 * 1024)).toFixed(2)),
      file_count: Number(res.file_count || 0),
      manifest,
    };
  } finally {
    try {
      fs.rmSync(stageDir, { recursive: true, force: true });
    } catch {}
  }
}

export function restoreVaultBackup({
  zipPath,
  dataDir,
  dbPath,
  db = null,
  appVersion = '3.6.0',
  onBeforeReplace = () => {},
  onAfterReplace = () => {},
}) {
  const resolvedZip = path.resolve(String(zipPath || ''));
  if (!fs.existsSync(resolvedZip) || !fs.statSync(resolvedZip).isFile()) {
    throw new Error('找不到指定的备份 ZIP 文件');
  }

  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cv-restore-stage-'));
  try {
    // 1. Safely unpack and validate ZIP contents before touching live data
    const pyUnpack = `
import os, sys, json, zipfile, sqlite3

zip_path, stage_dir = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(zip_path, 'r') as zf:
  names = zf.namelist()
  if 'clipvault.db' not in names:
    print(json.dumps({'ok': False, 'error': '备份包中缺少 clipvault.db，不是有效的 ClipVault 备份'}))
    sys.exit(0)
  for info in zf.infolist():
    norm = info.filename.replace('\\\\', '/')
    if norm.startswith('/') or '..' in norm.split('/'):
      print(json.dumps({'ok': False, 'error': f'备份包包含非法路径: {norm}'}))
      sys.exit(0)
  zf.extractall(stage_dir)

db_file = os.path.join(stage_dir, 'clipvault.db')
with open(db_file, 'rb') as f:
  hdr = f.read(16)
if not hdr.startswith(b'SQLite format 3'):
  print(json.dumps({'ok': False, 'error': 'clipvault.db 不是有效的 SQLite 数据库文件'}))
  sys.exit(0)

conn = sqlite3.connect(db_file)
tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
conn.close()
if 'videos' not in tables:
  print(json.dumps({'ok': False, 'error': '备份数据库缺少核心 videos 表，已取消还原'}))
  sys.exit(0)

manifest = {}
mf = os.path.join(stage_dir, 'backup_manifest.json')
if os.path.isfile(mf):
  try:
    manifest = json.loads(open(mf, encoding='utf-8').read())
  except Exception:
    pass

print(json.dumps({'ok': True, 'tables': sorted(tables), 'manifest': manifest, 'entries': len(names)}))
`;
    const check = runPythonZipHelper(pyUnpack, [resolvedZip, stageDir]);
    if (!check.ok) {
      throw new Error(check.error || '备份包校验失败');
    }

    // 2. Always create an automatic pre-restore safety rollback point first!
    let safetyBackup = null;
    if (fs.existsSync(dbPath)) {
      safetyBackup = createVaultBackup({
        dataDir,
        dbPath,
        db,
        appVersion,
        includeMedia: false,
        prefix: 'pre_restore',
      });
    }

    // 3. Close live DB handle cleanly before swapping SQLite files
    onBeforeReplace();
    try {
      for (const suffix of ['', '-wal', '-shm']) {
        const target = `${dbPath}${suffix}`;
        if (fs.existsSync(target)) {
          try { fs.unlinkSync(target); } catch {}
        }
      }
      fs.copyFileSync(path.join(stageDir, 'clipvault.db'), dbPath);

      // Reset FTS5 shadow tables inside restored DB so reopen always performs a clean full rebuild
      try {
        const tmpDb = new DatabaseSync(dbPath);
        try {
          const ftsTables = tmpDb
            .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('videos_fts', 'distilled_notes_fts')")
            .all()
            .map((r) => r.name);
          if (ftsTables.includes('videos_fts')) tmpDb.exec('DELETE FROM videos_fts;');
          if (ftsTables.includes('distilled_notes_fts')) tmpDb.exec('DELETE FROM distilled_notes_fts;');
        } finally {
          tmpDb.close();
        }
      } catch {}

      for (const cfgFile of ['clipvault.config.json', 'style_memory.json', 'catalog_index.md']) {
        const src = path.join(stageDir, cfgFile);
        if (fs.existsSync(src) && fs.statSync(src).isFile()) {
          fs.copyFileSync(src, path.join(dataDir, cfgFile));
        }
      }

      // Replace Personal Distillery cleanly to purge orphan .md/asset files not in backup (with rollback on error)
      const liveDist = path.join(dataDir, 'distillery');
      const stageDist = path.join(stageDir, 'distillery');
      const prevDistBackup = path.join(dataDir, `.distillery_pre_restore_${Date.now()}`);
      let movedOldDist = false;
      try {
        if (fs.existsSync(liveDist)) {
          fs.renameSync(liveDist, prevDistBackup);
          movedOldDist = true;
        }
        if (fs.existsSync(stageDist) && fs.statSync(stageDist).isDirectory()) {
          fs.cpSync(stageDist, liveDist, { recursive: true, force: true });
        } else {
          fs.mkdirSync(path.join(liveDist, 'assets'), { recursive: true });
        }
        if (movedOldDist && fs.existsSync(prevDistBackup)) {
          try { fs.rmSync(prevDistBackup, { recursive: true, force: true }); } catch {}
        }
      } catch (distErr) {
        if (movedOldDist && fs.existsSync(prevDistBackup)) {
          try {
            if (fs.existsSync(liveDist)) fs.rmSync(liveDist, { recursive: true, force: true });
            fs.renameSync(prevDistBackup, liveDist);
          } catch {}
        }
        throw distErr;
      }

      const stageMedia = path.join(stageDir, 'media');
      if (fs.existsSync(stageMedia) && fs.statSync(stageMedia).isDirectory()) {
        fs.cpSync(stageMedia, path.join(dataDir, 'media'), { recursive: true, force: true });
      }
    } finally {
      onAfterReplace();
    }

    return {
      ok: true,
      restored_from: resolvedZip,
      entries: check.entries || 0,
      manifest: check.manifest || {},
      safety_backup: safetyBackup,
    };
  } finally {
    try {
      fs.rmSync(stageDir, { recursive: true, force: true });
    } catch {}
  }
}

import crypto from 'node:crypto';
import fs from 'node:fs';

export const RELEASE_MIRROR_PREFIXES = [
  { id: 'ghproxy_org', label: '国内加速 1 · gh-proxy.org', prefix: 'https://gh-proxy.org/' },
  { id: 'ghproxy_edgeone', label: '国内加速 2 · EdgeOne', prefix: 'https://edgeone.gh-proxy.org/' },
  { id: 'ghproxy_cdn', label: '国内加速 3 · CDN', prefix: 'https://cdn.gh-proxy.org/' },
  { id: 'ghproxy_hk', label: '港澳加速 · hk.gh-proxy.org', prefix: 'https://hk.gh-proxy.org/' },
  { id: 'wget_la', label: '国内加速 4 · wget.la', prefix: 'https://wget.la/' },
  { id: 'ghproxy_com', label: '国内加速 5 · gh-proxy.com', prefix: 'https://gh-proxy.com/' },
];

export const ALLOWED_MIRROR_HOSTS = new Set([
  'gh-proxy.org',
  'hk.gh-proxy.org',
  'cdn.gh-proxy.org',
  'edgeone.gh-proxy.org',
  'gh-proxy.com',
  'hk.gh-proxy.com',
  'cdn.gh-proxy.com',
  'edgeone.gh-proxy.com',
  'wget.la',
  'ghproxy.vip',
]);

export function isAllowedReleaseUrl(urlStr) {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (host === 'github.com' && u.pathname.toLowerCase().startsWith('/wanqianly/clipvault/releases/')) return true;
    if (host === 'objects.githubusercontent.com' || host === 'release-assets.githubusercontent.com') return true;
    if (
      ALLOWED_MIRROR_HOSTS.has(host) &&
      u.pathname.toLowerCase().includes('/https://github.com/wanqianly/clipvault/releases/')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function buildPrimaryMirrorUrl(rawUrl) {
  const clean = String(rawUrl || '').trim();
  if (!clean || !clean.startsWith('https://github.com/wanqianly/ClipVault/releases/')) return '';
  return `${RELEASE_MIRROR_PREFIXES[0].prefix}${clean}`;
}

export function extractAssetSha256(asset, shaMap = {}) {
  const digest = String(asset?.digest || '').trim();
  const match = digest.match(/^sha256:([a-fA-F0-9]{64})$/);
  if (match) return match[1].toLowerCase();
  const name = String(asset?.name || '').trim();
  const fallback = name && shaMap && typeof shaMap === 'object' ? String(shaMap[name] || '').trim().toLowerCase() : '';
  return /^[a-f0-9]{64}$/.test(fallback) ? fallback : '';
}

export function formatFriendlyNetError(err) {
  const msg = String(err?.message || err || '').trim();
  if (!msg) return '网络连接异常';
  if (/ENOTFOUND|ERR_NAME_NOT_RESOLVED/i.test(msg)) return '域名解析失败';
  if (/ECONNRESET|ERR_CONNECTION_RESET|ERR_SOCKET_NOT_CONNECTED/i.test(msg)) return '连接被重置';
  if (/ETIMEDOUT|ERR_TIMED_OUT|ERR_CONNECTION_TIMED_OUT/i.test(msg)) return '连接超时';
  if (/ECONNREFUSED|ERR_CONNECTION_REFUSED/i.test(msg)) return '连接被拒绝';
  if (/ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED/i.test(msg)) return '当前网络已断开';
  if (/ERR_CERT_|UNABLE_TO_VERIFY_LEAF_SIGNATURE/i.test(msg)) return 'TLS 证书校验失败';
  return msg.length > 80 ? `${msg.slice(0, 77)}...` : msg;
}

export function buildDownloadCandidates(rawUrl, useMirror = false) {
  const clean = String(rawUrl || '').trim();
  if (!clean) return [];
  const isOfficialRelease = clean.startsWith('https://github.com/wanqianly/ClipVault/releases/');
  const mirrors = isOfficialRelease
    ? RELEASE_MIRROR_PREFIXES.map((m) => ({
        id: m.id,
        label: m.label,
        url: `${m.prefix}${clean}`,
      }))
    : [];
  const direct = { id: 'direct', label: 'GitHub 官方直连', url: clean };
  const ordered = useMirror ? [...mirrors, direct] : [direct, ...mirrors];
  return ordered.filter((c) => isAllowedReleaseUrl(c.url));
}

export function rankProbedRoutes(probeResults, { directTieRatio = 0.85, fastTieMinBps = 1.5 * 1024 * 1024 } = {}) {
  const list = Array.isArray(probeResults) ? probeResults : [];
  const healthy = list
    .filter((r) => r && r.ok && Number(r.speedBps) > 0)
    .sort((a, b) => Number(b.speedBps) - Number(a.speedBps));
  const failed = list.filter((r) => !r || !r.ok || !(Number(r.speedBps) > 0));

  if (healthy.length >= 2) {
    const top = healthy[0];
    const directIdx = healthy.findIndex((r) => r.id === 'direct');
    if (directIdx > 0) {
      const direct = healthy[directIdx];
      if (
        Number(direct.speedBps) >= fastTieMinBps &&
        Number(top.speedBps) >= fastTieMinBps &&
        Number(direct.speedBps) >= Number(top.speedBps) * directTieRatio
      ) {
        healthy.splice(directIdx, 1);
        healthy.unshift(direct);
      }
    }
  }

  return [...healthy, ...failed];
}

export function shouldSwitchForSlowSpeed({
  elapsedMs = 0,
  rollingSpeedBps = 0,
  lowSpeedSinceMs = null,
  nowMs = Date.now(),
  minElapsedMs = 7000,
  minSpeedBps = 150 * 1024,
  sustainMs = 4000,
  hasAlternative = true,
} = {}) {
  if (!hasAlternative) return false;
  if (Number(elapsedMs) < minElapsedMs) return false;
  if (Number(rollingSpeedBps) >= minSpeedBps) return false;
  if (lowSpeedSinceMs === null || lowSpeedSinceMs === undefined) return false;
  return Number(nowMs) - Number(lowSpeedSinceMs) >= sustainMs;
}

export function parseSha256SumsText(text) {
  const map = {};
  for (const rawLine of String(text || '').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/);
    if (!m) continue;
    const hash = m[1].toLowerCase();
    const fileName = m[2].trim().replace(/^\.?\//, '');
    if (fileName) map[fileName] = hash;
  }
  return map;
}

export function computeFileSha256(filePath) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(256 * 1024);
    let read = 0;
    while ((read = fs.readSync(fd, buf, 0, buf.length, null)) > 0) {
      hash.update(read === buf.length ? buf : buf.subarray(0, read));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex').toLowerCase();
}

export function verifyDownloadedBinary(filePath, expectedSha256 = '', minBytes = 1024 * 1024) {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size < minBytes) {
      return { ok: false, reason: '下载的文件过小或损坏，请重试或切换线路' };
    }
    const fd = fs.openSync(filePath, 'r');
    const hdr = Buffer.alloc(2);
    try {
      fs.readSync(fd, hdr, 0, 2, 0);
    } finally {
      fs.closeSync(fd);
    }
    if (hdr[0] !== 0x4d || hdr[1] !== 0x5a) {
      return { ok: false, reason: '下载内容不是有效的 Windows 安装包（可能被网络拦截），请切换线路' };
    }
    const actualSha256 = computeFileSha256(filePath);
    const expected = String(expectedSha256 || '').trim().toLowerCase();
    if (/^[a-f0-9]{64}$/.test(expected)) {
      if (actualSha256 !== expected) {
        return {
          ok: false,
          size: stat.size,
          sha256: actualSha256,
          sha256Verified: false,
          reason: `SHA-256 哈希校验不通过（文件可能被篡改或下载不完整），已自动拒绝安装`,
        };
      }
      return { ok: true, size: stat.size, sha256: actualSha256, sha256Verified: true };
    }
    return { ok: true, size: stat.size, sha256: actualSha256, sha256Verified: false };
  } catch (err) {
    return { ok: false, reason: String(err?.message || '安装包校验失败') };
  }
}

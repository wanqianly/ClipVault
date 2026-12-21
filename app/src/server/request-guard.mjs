const ALLOWED_LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function extractHostname(hostHeader) {
  const raw = String(hostHeader || '').trim().toLowerCase();
  if (!raw) return '';
  if (raw.startsWith('[')) {
    const end = raw.indexOf(']');
    if (end === -1) return raw;
    return raw.slice(0, end + 1);
  }
  const colonIdx = raw.lastIndexOf(':');
  if (colonIdx !== -1 && raw.indexOf(':') === colonIdx) {
    return raw.slice(0, colonIdx);
  }
  return raw;
}

export function isAllowedLocalHost(hostHeader) {
  const raw = String(hostHeader || '').trim();
  if (!raw) return true;
  const host = extractHostname(raw);
  return ALLOWED_LOOPBACK_HOSTS.has(host);
}

export function isAllowedLocalRequest(req) {
  if (!isAllowedLocalHost(req?.headers?.host)) {
    return { ok: false, reason: '拒绝非本机 Host 请求（防 DNS Rebinding）' };
  }
  const method = String(req?.method || 'GET').toUpperCase();
  if (!MUTATING_METHODS.has(method)) {
    return { ok: true };
  }
  const originRaw = String(req?.headers?.origin || '').trim();
  if (!originRaw || originRaw.toLowerCase() === 'null') {
    return { ok: true };
  }
  try {
    const parsed = new URL(originRaw);
    if (parsed.protocol === 'file:' || parsed.protocol === 'app:') {
      return { ok: true };
    }
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      const host = String(parsed.hostname || '').toLowerCase();
      if (ALLOWED_LOOPBACK_HOSTS.has(host)) {
        return { ok: true };
      }
    }
  } catch {}
  return { ok: false, reason: '禁止非本机网页来源的写入请求' };
}

import fs from 'node:fs';
import path from 'node:path';
import { getAdapter, listAdapters, runAdapter } from '../../adapters/registry.mjs';

export function createAdaptersRoutes({ AUTH_DIR, CHANNELS_INBOX_DIR, ADAPTER_SPEC_PATH, probeUrlHandler = null }) {
  return async function handleAdaptersRoutes(ctx) {
    const { req, res, method, pathname, getStore, sendJson, readBody, broadcast } = ctx;
    const store = getStore();

    if (method === 'GET' && pathname === '/api/adapters') {
      const accounts = new Map(store.getPlatforms().map((p) => [p.platform, p]));
      const adapters = listAdapters().map((ad) => {
        const authFile = path.join(AUTH_DIR, `${ad.id}_cookies.json`);
        const hasAuthFile = fs.existsSync(authFile) && fs.statSync(authFile).size > 20;
        const acc = accounts.get(ad.id);
        let extraMeta = {};
        if (ad.id === 'channels') {
          let inboxMp4Count = 0;
          try {
            inboxMp4Count = fs.readdirSync(CHANNELS_INBOX_DIR).filter((f) => /\.(mp4|mov|mkv|webm)$/i.test(f)).length;
          } catch {}
          extraMeta = {
            channels_inbox_dir: CHANNELS_INBOX_DIR,
            channels_inbox_count: inboxMp4Count,
          };
        }
        return {
          id: ad.id,
          name: ad.name || ad.id,
          short: ad.short || ad.name || ad.id,
          description: ad.description || '',
          specialty_tags: Array.isArray(ad.specialty_tags) ? ad.specialty_tags : [],
          auth_mode: ad.auth_mode || 'cookie_window',
          capabilities: ad.capabilities || {},
          scopes: ad.scopes || ['favorite', 'like'],
          login_url: ad.login_url || '',
          auth_file_exists: hasAuthFile,
          connected: Boolean(acc?.connected || hasAuthFile || ad.id === 'channels'),
          account_label:
            acc?.account_label ||
            (hasAuthFile
              ? '已保存登录态'
              : ad.id === 'channels'
                ? '本地直通就绪（可选扫码视频号助手）'
                : ''),
          last_sync_at: acc?.last_sync_at || '',
          last_sync_status: acc?.last_sync_status || 'idle',
          last_sync_message: acc?.last_sync_message || '',
          ...extraMeta,
        };
      });
      sendJson(res, 200, {
        adapters,
        channels_inbox_dir: CHANNELS_INBOX_DIR,
        adapter_spec_path: ADAPTER_SPEC_PATH,
      });
      return true;
    }

    if (method === 'POST' && pathname === '/api/adapters/probe-url' && probeUrlHandler) {
      await probeUrlHandler(ctx);
      return true;
    }

    const markConnMatch = pathname.match(/^\/api\/adapters\/([a-z0-9_-]{2,24})\/mark-connected$/);
    if (method === 'POST' && markConnMatch) {
      const platformId = markConnMatch[1];
      const ad = getAdapter(platformId);
      const body = JSON.parse((await readBody(req)) || '{}');
      const connected = body.connected !== false;
      store.updatePlatformAccount(platformId, {
        display_name: ad?.name || platformId,
        connected,
        account_label: String(body.account_label || (connected ? `${ad?.short || platformId}已登录` : '')),
        last_sync_status: connected ? 'connected' : 'auth_expired',
        last_sync_message: String(body.message || (connected ? '已保存登录态' : '未登录')),
      });
      broadcast('vault_updated', { reason: 'adapter_login', platform: platformId, connected });
      sendJson(res, 200, { ok: true, platform: platformId, connected });
      return true;
    }

    const adapterActionMatch = pathname.match(/^\/api\/adapters\/([a-z0-9_-]{2,24})\/(check-auth|login)$/);
    if (method === 'POST' && adapterActionMatch) {
      const [, platformId, action] = adapterActionMatch;
      const ad = getAdapter(platformId);
      if (!ad) {
        sendJson(res, 404, { ok: false, error: `未找到平台 "${platformId}" 的适配器` });
        return true;
      }
      const authFile = path.join(AUTH_DIR, `${platformId}_cookies.json`);
      const timeoutMs = action === 'login' ? 210_000 : 45_000;
      const result = await runAdapter(platformId, ['--action', action, '--auth-file', authFile], timeoutMs);
      const connected = Boolean(result.ok && result.connected !== false);
      store.updatePlatformAccount(platformId, {
        display_name: ad.name || platformId,
        connected,
        account_label: result.account_label || (connected ? `${ad.short || ad.name}已登录` : ''),
        last_sync_status: connected ? 'connected' : (result.status || 'auth_expired'),
        last_sync_message: result.reason || (connected ? '登录态验证通过' : '登录态失效'),
      });
      broadcast('vault_updated', { reason: `adapter_${action}`, platform: platformId, connected });
      sendJson(res, 200, { ...result, platform: platformId, connected });
      return true;
    }

    return false;
  };
}

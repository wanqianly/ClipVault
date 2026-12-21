'use strict';

const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  Notification,
  ipcMain,
  nativeImage,
  shell,
  net,
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const http = require('node:http');
const https = require('node:https');
const { spawn } = require('node:child_process');

const HOST = '127.0.0.1';
const PORT = Number(process.env.CLIPVAULT_PORT || 4688);
const BASE_URL = `http://${HOST}:${PORT}`;

const MODERN_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

// Platform cookie signatures used to detect completed user login (never bypasses any auth/captcha)
const LOGIN_COOKIE_HINTS = {
  douyin: ['sessionid', 'sessionid_ss', 'sid_tt', 'uid_tt', 'passport_csrf_token'],
  channels: ['sessionid', 'wxuin', 'finder_username', 'uin'],
  bilibili: ['SESSDATA', 'bili_jct', 'DedeUserID'],
  xiaohongshu: ['web_session', 'a1', 'id_token'],
  kuaishou: ['passToken', 'userId', 'kuaishou.server.web_st'],
  youtube: ['SAPISID', 'SID', 'HSID', '__Secure-3PSID', '__Secure-1PSID'],
};

const PLATFORM_DOMAINS = {
  douyin: 'douyin.com',
  channels: 'weixin.qq.com',
  bilibili: 'bilibili.com',
  xiaohongshu: 'xiaohongshu.com',
  kuaishou: 'kuaishou.com',
  youtube: 'youtube.com',
};

const PLATFORM_LOGIN_URLS = {
  douyin: 'https://www.douyin.com/',
  channels: 'https://channels.weixin.qq.com/',
  bilibili: 'https://www.bilibili.com/',
  xiaohongshu: 'https://www.xiaohongshu.com/',
  kuaishou: 'https://www.kuaishou.com/',
  youtube: 'https://www.youtube.com/',
};

let mainWindow = null;
let tray = null;
let serverProc = null;
let backendRestartTimestamps = [];
let sseReq = null;
let sseReconnectTimer = null;
let serverLogRing = [];
let scheduleTimer = null;
let isQuitting = false;
let shownTrayHint = false;
let lastScheduleNotifyDate = '';

function resolvePaths() {
  const isPackaged = app.isPackaged;
  const appRoot = isPackaged
    ? path.join(process.resourcesPath, 'backend')
    : path.resolve(__dirname, '../..');

  // Portable-first data dir: honor PORTABLE_EXECUTABLE_DIR so Portable.exe never loses data inside %TEMP%!
  const cliDataArg = process.argv.find((a) => a.startsWith('--data-dir='));
  let dataDir;
  if (cliDataArg && cliDataArg.slice('--data-dir='.length).trim()) {
    dataDir = path.resolve(cliDataArg.slice('--data-dir='.length).trim());
  } else if (process.env.CLIPVAULT_DATA_DIR) {
    dataDir = process.env.CLIPVAULT_DATA_DIR;
  } else if (!isPackaged) {
    dataDir = path.join(appRoot, 'data');
  } else {
    const exeDir = process.env.PORTABLE_EXECUTABLE_DIR || path.dirname(process.execPath);
    const pointerFile = path.join(exeDir, 'data-dir.txt');
    const portableDir = path.join(exeDir, 'data');
    const portableFlag = path.join(exeDir, 'portable.flag');
    if (fs.existsSync(pointerFile)) {
      const target = fs.readFileSync(pointerFile, 'utf8').trim();
      dataDir = target ? path.resolve(exeDir, target) : portableDir;
    } else if (fs.existsSync(portableFlag) || fs.existsSync(portableDir)) {
      dataDir = portableDir;
    } else {
      dataDir = path.join(app.getPath('userData'), 'data');
    }
  }

  const iconIco = isPackaged
    ? path.join(process.resourcesPath, 'icon.ico')
    : path.join(appRoot, 'build', 'icon.ico');
  const iconPng = isPackaged
    ? path.join(process.resourcesPath, 'icon.png')
    : path.join(appRoot, 'build', 'icon.png');

  return {
    isPackaged,
    appRoot,
    dataDir,
    mediaDir: path.join(dataDir, 'media'),
    distilleryDir: path.join(dataDir, 'distillery'),
    updatesDir: path.join(app.getPath('userData'), 'updates'),
    authDir: path.join(dataDir, 'auth'),
    serverEntry: path.join(appRoot, 'src', 'server', 'server.mjs'),
    iconIco,
    iconPng,
  };
}

const PATHS = resolvePaths();
fs.mkdirSync(PATHS.dataDir, { recursive: true });
fs.mkdirSync(PATHS.authDir, { recursive: true });

// Publish unified active runtime pointer so external Agent CLIs (even from a separate git clone) auto-align to the exact same DB & Cookies!
if (!process.env.CLIPVAULT_DATA_DIR) {
  try {
    const ptrDir = path.join(process.env.APPDATA || app.getPath('userData'), 'clipvault');
    fs.mkdirSync(ptrDir, { recursive: true });
    fs.writeFileSync(
      path.join(ptrDir, 'active_runtime.json'),
      JSON.stringify(
        {
          app_root: PATHS.appRoot,
          data_dir: PATHS.dataDir,
          db_path: path.join(PATHS.dataDir, 'clipvault.db'),
          config_path: path.join(PATHS.dataDir, 'clipvault.config.json'),
          port: PORT,
          is_packaged: PATHS.isPackaged,
          updated_at: new Date().toISOString(),
        },
        null,
        2
      ),
      'utf8'
    );
  } catch {}
}

function httpGetJson(urlPath, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const req = http.get(`${BASE_URL}${urlPath}`, { timeout: timeoutMs }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, data: JSON.parse(Buffer.concat(chunks).toString('utf8')) });
        } catch {
          resolve({ status: res.statusCode, data: null });
        }
      });
    });
    req.on('error', () => resolve(null));
    req.on('timeout', () => {
      req.destroy();
      resolve(null);
    });
  });
}

function httpPostJson(urlPath, bodyObj, timeoutMs = 2500) {
  return new Promise((resolve) => {
    const body = JSON.stringify(bodyObj || {});
    const req = http.request(
      {
        hostname: HOST,
        port: PORT,
        path: urlPath,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(body),
        },
        timeout: timeoutMs,
      },
      (res) => {
        res.resume();
        resolve(res.statusCode >= 200 && res.statusCode < 300);
      }
    );
    req.on('error', () => resolve(false));
    req.on('timeout', () => {
      req.destroy();
      resolve(false);
    });
    req.write(body);
    req.end();
  });
}

async function ensureBackendRunning() {
  const alive = await httpGetJson('/api/health', 800);
  if (alive?.data?.ok && alive?.data?.service === 'clipvault') {
    return true;
  }

  // Spawn embedded backend using Electron's own built-in Node runtime (zero external Node.js dependency!)
  const child = spawn(process.execPath, [PATHS.serverEntry], {
    cwd: PATHS.appRoot,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      CLIPVAULT_DATA_DIR: PATHS.dataDir,
      CLIPVAULT_APP_VERSION: app.getVersion(),
      CLIPVAULT_HOST: HOST,
      CLIPVAULT_PORT: String(PORT),
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });

  serverProc = child;
  const drainChildLog = (prefix, chunk) => {
    const lines = String(chunk || '').split(/\r?\n/).filter(Boolean);
    for (const ln of lines) {
      serverLogRing.push(`[${prefix}] ${ln.slice(0, 240)}`);
      if (serverLogRing.length > 80) serverLogRing.shift();
    }
  };
  child.stdout?.on('data', (c) => drainChildLog('out', c));
  child.stderr?.on('data', (c) => drainChildLog('err', c));
  child.on('exit', (code, signal) => {
    if (serverProc === child) serverProc = null;
    if (!isQuitting && (code !== 0 || signal)) {
      const now = Date.now();
      backendRestartTimestamps = backendRestartTimestamps.filter((t) => now - t < 60_000);
      if (backendRestartTimestamps.length < 3) {
        backendRestartTimestamps.push(now);
        setTimeout(() => {
          if (!isQuitting) {
            void ensureBackendRunning().then((ok) => {
              if (ok && !isQuitting) connectServerEvents();
            });
          }
        }, 1200);
      } else {
        sendDesktopNotification('ClipVault 后台服务异常退出', '60 秒内已自动重启 3 次仍失败，请重启应用或检查端口占用。');
      }
    }
  });

  for (let i = 0; i < 40; i++) {
    const check = await httpGetJson('/api/health', 500);
    if (check?.data?.ok) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

function sendDesktopNotification(title, body) {
  if (!Notification.isSupported()) return;
  try {
    const icon = fs.existsSync(PATHS.iconPng) ? PATHS.iconPng : undefined;
    const n = new Notification({ title, body, icon, silent: false });
    n.on('click', () => {
      showMainWindow();
    });
    n.show();
  } catch {}
}

function scheduleSseReconnect(delayMs = 5000) {
  if (isQuitting || sseReconnectTimer) return;
  sseReconnectTimer = setTimeout(() => {
    sseReconnectTimer = null;
    if (!isQuitting) connectServerEvents();
  }, delayMs);
}

function connectServerEvents() {
  if (sseReconnectTimer) {
    clearTimeout(sseReconnectTimer);
    sseReconnectTimer = null;
  }
  if (sseReq) {
    try { sseReq.destroy(); } catch {}
    sseReq = null;
  }
  const req = http.get(`${BASE_URL}/api/events`, (res) => {
    let buf = '';
    res.setEncoding('utf8');
    res.on('data', (chunk) => {
      buf += chunk;
      if (buf.length > 512 * 1024) {
        buf = '';
        return;
      }
      let idx;
      while ((idx = buf.indexOf('\n\n')) !== -1) {
        const rawEvent = buf.slice(0, idx);
        buf = buf.slice(idx + 2);
        const dataLine = rawEvent.split('\n').find((l) => l.startsWith('data:'));
        const eventLine = rawEvent.split('\n').find((l) => l.startsWith('event:'));
        if (!dataLine || !eventLine) continue;
        const evName = eventLine.slice(6).trim();
        if (evName === 'vault_updated') {
          try {
            const payload = JSON.parse(dataLine.slice(5).trim());
            if (payload.reason === 'pipeline_commit' || payload.reason === 'inbox') {
              const ins = Number(payload.inserted || 0);
              const upd = Number(payload.updated || 0);
              const lv = payload.levels
                ? `L4:${payload.levels.L4 || 0} L3:${payload.levels.L3 || 0} L2:${payload.levels.L2 || 0} L1:${payload.levels.L1 || 0}`
                : '';
              sendDesktopNotification(
                'ClipVault 穿透完成',
                `新增 ${ins} 条${upd ? ` · 更新 ${upd} 条` : ''}${lv ? ` ｜ ${lv}` : ''}，点击查看精华卡片`
              );
            }
          } catch {}
        }
      }
    });
    res.on('end', () => scheduleSseReconnect(5000));
    res.on('close', () => scheduleSseReconnect(5000));
  });
  req.on('error', () => scheduleSseReconnect(8000));
  sseReq = req;
}

function startScheduleWatcher() {
  const check = async () => {
    const res = await httpGetJson('/api/schedule', 2000);
    const st = res?.data;
    if (!st || !st.due_now) return;
    const today = String(st.beijing_now || '').slice(0, 10);
    if (lastScheduleNotifyDate === today) return;
    lastScheduleNotifyDate = today;
    const freqLabel =
      st.frequency === 'weekly'
        ? '每周同步'
        : st.frequency === 'every_3_days'
          ? '每 3 天同步'
          : '每日同步';
    if (st.backlog_warning) {
      sendDesktopNotification(
        'ClipVault 待检阅提醒（不催收）',
        `当前已有 ${st.inbox_backlog_count} 条待检阅未看，可先在软件里挑几条看，或告诉 Agent 只追重点博主 / 暂缓同步。`
      );
      return;
    }
    const label =
      st.reason === 'catch_up_missed_run'
        ? `距上次${freqLabel}已过设定时间（${st.schedule_time}）`
        : `已到设定的${freqLabel}提醒时间（${st.schedule_time}）`;
    sendDesktopNotification('ClipVault 同步提醒（可随时跳过）', `${label}；有空再让 Agent 收新收藏即可，也可在设置改为仅手动。`);
  };
  setTimeout(check, 6000);
  scheduleTimer = setInterval(check, 5 * 60 * 1000);
}

function convertToPlaywrightCookies(electronCookies) {
  return electronCookies.map((c) => {
    const out = {
      name: c.name,
      value: c.value,
      domain: c.domain,
      path: c.path || '/',
      secure: Boolean(c.secure),
      httpOnly: Boolean(c.httpOnly),
      sameSite:
        c.sameSite === 'strict'
          ? 'Strict'
          : c.sameSite === 'no_restriction'
            ? 'None'
            : 'Lax',
    };
    if (typeof c.expirationDate === 'number' && Number.isFinite(c.expirationDate)) {
      out.expires = c.expirationDate;
    }
    return out;
  });
}

async function openNativePlatformLogin({ platformId = 'douyin', loginUrl = '', displayName = '抖音' }) {
  const id = String(platformId || 'douyin').toLowerCase();
  const targetUrl = loginUrl || PLATFORM_LOGIN_URLS[id] || 'https://www.douyin.com/';
  let domain = PLATFORM_DOMAINS[id] || '';
  if (!domain) {
    try {
      domain = new URL(targetUrl).hostname.replace(/^www\./, '');
    } catch {
      domain = 'douyin.com';
    }
  }
  const hints = LOGIN_COOKIE_HINTS[id] || ['sessionid', 'sid_tt', 'SESSDATA', 'web_session'];
  const authFile = path.join(PATHS.authDir, `${id}_cookies.json`);

  return new Promise((resolve) => {
    let settled = false;
    let pollTimer = null;

    const finish = async (result) => {
      if (settled) return;
      settled = true;
      if (pollTimer) clearInterval(pollTimer);
      resolve(result);
    };

    const loginWin = new BrowserWindow({
      width: 1120,
      height: 780,
      parent: mainWindow || undefined,
      title: `ClipVault 安全登录 · 请在窗口内登录 ${displayName}（完成后将自动保存并关闭）`,
      icon: fs.existsSync(PATHS.iconIco) ? PATHS.iconIco : undefined,
      autoHideMenuBar: true,
      webPreferences: {
        partition: `persist:clipvault-${id}`,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    loginWin.webContents.setUserAgent(MODERN_UA);
    loginWin.loadURL(targetUrl).catch(() => {});

    const inspectCookies = async () => {
      if (settled || loginWin.isDestroyed()) return;
      try {
        const allCookies = await loginWin.webContents.session.cookies.get({});
        const scoped = allCookies.filter((c) => (c.domain || '').includes(domain));
        const names = new Set(scoped.map((c) => c.name));
        const hasAuth = hints.some((h) => names.has(h));
        if (hasAuth && scoped.length >= 3) {
          const pwCookies = convertToPlaywrightCookies(scoped);
          fs.mkdirSync(PATHS.authDir, { recursive: true });
          fs.writeFileSync(authFile, JSON.stringify(pwCookies, null, 2), 'utf8');
          await httpPostJson(`/api/adapters/${encodeURIComponent(id)}/mark-connected`, {
            connected: true,
            account_label: `${displayName}已登录`,
            message: '已通过桌面原生登录窗安全保存登录态',
          });
          sendDesktopNotification('ClipVault 登录成功', `${displayName} 登录态已安全保存，现在可以开始自动穿透了。`);
          if (!loginWin.isDestroyed()) loginWin.close();
          await finish({
            ok: true,
            connected: true,
            platform: id,
            account_label: `${displayName}已登录`,
            auth_file: authFile,
            cookie_count: pwCookies.length,
          });
        }
      } catch {}
    };

    pollTimer = setInterval(inspectCookies, 1800);

    loginWin.on('closed', () => {
      if (!settled) {
        finish({ ok: false, connected: false, status: 'cancelled', reason: '登录窗口已关闭，未检测到完整登录态' });
      }
    });
  });
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    createMainWindow();
    return;
  }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createMainWindow() {
  const iconImg = fs.existsSync(PATHS.iconIco)
    ? PATHS.iconIco
    : fs.existsSync(PATHS.iconPng)
      ? PATHS.iconPng
      : undefined;

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1024,
    minHeight: 680,
    title: 'ClipVault · 短视频知识策展台',
    icon: iconImg,
    show: false,
    autoHideMenuBar: true,
    backgroundColor: '#12151C',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const u = new URL(url);
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        shell.openExternal(u.href).catch(() => {});
      }
    } catch {}
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, targetUrl) => {
    try {
      const u = new URL(targetUrl);
      const base = new URL(BASE_URL);
      if (u.origin !== base.origin) {
        event.preventDefault();
        if (u.protocol === 'http:' || u.protocol === 'https:') {
          shell.openExternal(u.href).catch(() => {});
        }
      }
    } catch {
      event.preventDefault();
    }
  });

  // Crash & white-screen recovery guard (reload at most once every 15s to prevent reload loops)
  let lastCrashReloadAt = 0;
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    const now = Date.now();
    if (!isQuitting && mainWindow && !mainWindow.isDestroyed() && details?.reason !== 'clean-exit') {
      if (now - lastCrashReloadAt > 15_000) {
        lastCrashReloadAt = now;
        setTimeout(() => {
          if (!isQuitting && mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.loadURL(BASE_URL).catch(() => {});
          }
        }, 400);
      } else {
        sendDesktopNotification('ClipVault 界面异常退出', '渲染进程连续异常，请重启应用或联系排查。');
      }
    }
  });
  mainWindow.webContents.on('did-fail-load', (_event, errorCode, errorDesc, validatedURL, isMainFrame) => {
    if (isMainFrame && errorCode !== -3 && !isQuitting) {
      serverLogRing.push(`[renderer] did-fail-load ${errorCode} ${errorDesc} ${validatedURL}`);
      if (serverLogRing.length > 80) serverLogRing.shift();
    }
  });

  mainWindow.once('ready-to-show', () => {
    if (!process.argv.includes('--hidden')) {
      mainWindow.show();
    }
  });

  mainWindow.on('close', (e) => {
    if (!isQuitting && tray) {
      e.preventDefault();
      mainWindow.hide();
      if (!shownTrayHint) {
        shownTrayHint = true;
        sendDesktopNotification('ClipVault 已最小化到托盘', '后台保持监听与 23:00 定时守护，双击托盘图标可随时打开。');
      }
    }
  });

  mainWindow.loadURL(BASE_URL);
}

function createTray() {
  const trayIconPath = fs.existsSync(PATHS.iconPng)
    ? PATHS.iconPng
    : fs.existsSync(PATHS.iconIco)
      ? PATHS.iconIco
      : null;
  if (!trayIconPath) return;

  const img = nativeImage.createFromPath(trayIconPath).resize({ width: 20, height: 20 });
  tray = new Tray(img);
  tray.setToolTip('ClipVault · 短视频知识策展台');

  const menu = Menu.buildFromTemplate([
    { label: '打开 ClipVault 主窗口', click: () => showMainWindow() },
    {
      label: '一键登录抖音（安全窗口）',
      click: async () => {
        showMainWindow();
        await openNativePlatformLogin({ platformId: 'douyin', loginUrl: 'https://www.douyin.com/', displayName: '抖音' });
      },
    },
    { type: 'separator' },
    {
      label: '打开本地数据目录',
      click: () => shell.openPath(PATHS.dataDir),
    },
    {
      label: '在浏览器中打开',
      click: () => shell.openExternal(BASE_URL),
    },
    { type: 'separator' },
    {
      label: '彻底退出 ClipVault',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);

  tray.setContextMenu(menu);
  tray.on('double-click', () => showMainWindow());
}

// IPC handlers
ipcMain.handle('clipvault:get-app-info', () => ({
  version: app.getVersion(),
  isPackaged: app.isPackaged,
  isPortable: Boolean(process.env.PORTABLE_EXECUTABLE_FILE),
  dataDir: PATHS.dataDir,
  distilleryDir: PATHS.distilleryDir,
  baseUrl: BASE_URL,
}));

ipcMain.handle('clipvault:open-platform-login', (_event, opts) => openNativePlatformLogin(opts || {}));

ipcMain.handle('clipvault:open-data-dir', () => shell.openPath(PATHS.dataDir));

ipcMain.handle('clipvault:reveal-path', (_event, targetPath) => {
  try {
    const raw = String(targetPath || '').trim();
    if (!raw) return false;
    const abs = path.resolve(raw);
    const allowedRoots = [
      path.resolve(PATHS.dataDir),
      path.resolve(PATHS.mediaDir),
      path.resolve(PATHS.distilleryDir),
      path.resolve(PATHS.updatesDir),
    ];
    const inside = allowedRoots.some((root) => {
      const rel = path.relative(root, abs);
      return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
    });
    if (!inside || !fs.existsSync(abs)) return false;
    const stat = fs.statSync(abs);
    if (stat.isDirectory()) {
      void shell.openPath(abs);
    } else {
      shell.showItemInFolder(abs);
    }
    return true;
  } catch {
    return false;
  }
});

// ==================== IN-APP RELEASE DOWNLOADER & SAFE INSTALLER ====================
let activeUpdateDownload = null;

const ALLOWED_MIRROR_HOSTS = new Set([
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

function isAllowedReleaseUrl(urlStr) {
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

function formatFriendlyNetError(err) {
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

function sendUpdateProgress(payload) {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('clipvault:update-download-progress', payload);
    }
  } catch {}
}

const RELEASE_MIRRORS = [
  { id: 'ghproxy_org', label: '国内加速 1 · gh-proxy.org', prefix: 'https://gh-proxy.org/' },
  { id: 'ghproxy_edgeone', label: '国内加速 2 · EdgeOne', prefix: 'https://edgeone.gh-proxy.org/' },
  { id: 'ghproxy_cdn', label: '国内加速 3 · CDN', prefix: 'https://cdn.gh-proxy.org/' },
  { id: 'ghproxy_hk', label: '港澳加速 · hk.gh-proxy.org', prefix: 'https://hk.gh-proxy.org/' },
  { id: 'wget_la', label: '国内加速 4 · wget.la', prefix: 'https://wget.la/' },
  { id: 'ghproxy_com', label: '国内加速 5 · gh-proxy.com', prefix: 'https://gh-proxy.com/' },
];

const PROBE_BYTES = 256 * 1024;
const SLOW_SPEED_THRESHOLD_BPS = 150 * 1024;
const SLOW_SPEED_MIN_ELAPSED_MS = 7000;
const SLOW_SPEED_SUSTAIN_MS = 4000;

function rankProbedRoutesLocal(probeResults, { directTieRatio = 0.85, fastTieMinBps = 1.5 * 1024 * 1024 } = {}) {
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

function shouldSwitchForSlowSpeedLocal({ elapsedMs, rollingSpeedBps, lowSpeedSinceMs, nowMs, hasAlternative }) {
  if (!hasAlternative) return false;
  if (Number(elapsedMs) < SLOW_SPEED_MIN_ELAPSED_MS) return false;
  if (Number(rollingSpeedBps) >= SLOW_SPEED_THRESHOLD_BPS) return false;
  if (lowSpeedSinceMs === null || lowSpeedSinceMs === undefined) return false;
  return Number(nowMs) - Number(lowSpeedSinceMs) >= SLOW_SPEED_SUSTAIN_MS;
}

function probeSingleUpdateRoute(route, state, timeoutMs = 3500) {
  return new Promise((resolve) => {
    if (state.cancelled) return resolve({ ...route, ok: false, speedBps: 0, latencyMs: 0, error: '已取消' });
    if (!isAllowedReleaseUrl(route.url)) {
      return resolve({ ...route, ok: false, speedBps: 0, latencyMs: 0, error: '域名不在白名单' });
    }
    const startAt = Date.now();
    let firstByteAt = 0;
    let received = 0;
    let peHeaderChecked = false;
    let settled = false;
    let redirectsUsed = 0;
    let timer = null;
    let headBuf = Buffer.alloc(0);

    const finish = (resObj) => {
      if (settled) return;
      settled = true;
      if (timer) {
        clearTimeout(timer);
        timer = null;
      }
      state.probeReqs?.delete?.(req);
      try { req?.abort?.(); } catch {}
      resolve(resObj);
    };

    const req = net.request({
      method: 'GET',
      url: route.url,
      redirect: 'manual',
    });
    req.setHeader('User-Agent', `ClipVault/${app.getVersion()} (Windows; RouteProbe)`);
    req.setHeader('Range', `bytes=0-${PROBE_BYTES - 1}`);
    state.probeReqs?.add?.(req);

    timer = setTimeout(() => {
      const elapsedSec = Math.max(0.05, (Date.now() - (firstByteAt || startAt)) / 1000);
      if (peHeaderChecked && received >= 32 * 1024) {
        finish({
          ...route,
          ok: true,
          speedBps: Math.round(received / elapsedSec),
          latencyMs: firstByteAt ? firstByteAt - startAt : timeoutMs,
          bytes: received,
        });
      } else {
        finish({ ...route, ok: false, speedBps: 0, latencyMs: timeoutMs, error: '测速超时' });
      }
    }, timeoutMs);

    req.on('redirect', (_code, _method, redirectUrl) => {
      if (state.cancelled) return finish({ ...route, ok: false, speedBps: 0, latencyMs: 0, error: '已取消' });
      redirectsUsed += 1;
      if (redirectsUsed > 6 || !isAllowedReleaseUrl(redirectUrl)) {
        return finish({ ...route, ok: false, speedBps: 0, latencyMs: Date.now() - startAt, error: '重定向被拦截' });
      }
      req.followRedirect();
    });

    req.on('response', (res) => {
      if (state.cancelled) return finish({ ...route, ok: false, speedBps: 0, latencyMs: 0, error: '已取消' });
      if (res.statusCode !== 200 && res.statusCode !== 206) {
        return finish({ ...route, ok: false, speedBps: 0, latencyMs: Date.now() - startAt, error: `HTTP ${res.statusCode}` });
      }
      res.on('data', (chunk) => {
        if (settled || state.cancelled) return;
        if (!firstByteAt) firstByteAt = Date.now();
        if (!peHeaderChecked) {
          headBuf = Buffer.concat([headBuf, chunk.subarray(0, 4)]);
          if (headBuf.length >= 2) {
            if (headBuf[0] !== 0x4d || headBuf[1] !== 0x5a) {
              return finish({ ...route, ok: false, speedBps: 0, latencyMs: firstByteAt - startAt, error: '非安装包响应' });
            }
            peHeaderChecked = true;
          }
        }
        received += chunk.length;
        if (received >= PROBE_BYTES) {
          const totalSec = Math.max(0.05, (Date.now() - startAt) / 1000);
          finish({
            ...route,
            ok: true,
            speedBps: Math.round(received / totalSec),
            latencyMs: firstByteAt - startAt,
            bytes: received,
          });
        }
      });
      res.on('end', () => {
        if (settled) return;
        if (peHeaderChecked && received > 0) {
          const totalSec = Math.max(0.05, (Date.now() - startAt) / 1000);
          finish({
            ...route,
            ok: true,
            speedBps: Math.round(received / totalSec),
            latencyMs: firstByteAt ? firstByteAt - startAt : Date.now() - startAt,
            bytes: received,
          });
        } else {
          finish({ ...route, ok: false, speedBps: 0, latencyMs: Date.now() - startAt, error: '空响应' });
        }
      });
      res.on('error', (err) => finish({ ...route, ok: false, speedBps: 0, latencyMs: Date.now() - startAt, error: formatFriendlyNetError(err) }));
    });

    req.on('error', (err) => finish({ ...route, ok: false, speedBps: 0, latencyMs: Date.now() - startAt, error: formatFriendlyNetError(err) }));
    req.end();
  });
}

async function raceUpdateRoutes(candidates, state) {
  const probeStartAt = Date.now();
  const results = [];
  let earlyDone = false;
  let earlyTimer = null;

  await new Promise((resolve) => {
    let remaining = candidates.length;
    if (remaining === 0) return resolve();

    const finishEarly = () => {
      if (earlyDone) return;
      earlyDone = true;
      if (earlyTimer) {
        clearTimeout(earlyTimer);
        earlyTimer = null;
      }
      if (state.probeReqs) {
        for (const pr of Array.from(state.probeReqs)) {
          try { pr.abort(); } catch {}
        }
        state.probeReqs.clear();
      }
      resolve();
    };

    for (const route of candidates) {
      probeSingleUpdateRoute(route, state, 3500).then((res) => {
        results.push(res);
        remaining -= 1;
        if (res.ok && res.speedBps >= 2.5 * 1024 * 1024 && !earlyTimer) {
          const elapsed = Date.now() - probeStartAt;
          const waitMore = Math.max(400, 900 - elapsed);
          earlyTimer = setTimeout(finishEarly, waitMore);
        }
        if (remaining <= 0 && !earlyDone) {
          earlyDone = true;
          if (earlyTimer) clearTimeout(earlyTimer);
          resolve();
        }
      });
    }
  });

  const probedMap = new Map(results.map((r) => [r.id, r]));
  const fullResults = candidates.map((c) => probedMap.get(c.id) || { ...c, ok: false, speedBps: 0, latencyMs: 0, error: '已跳过' });
  return rankProbedRoutesLocal(fullResults);
}

function buildUpdateRouteCandidates(rawUrl, useMirror = false) {
  const clean = String(rawUrl || '').trim();
  if (!clean) return [];
  const isOfficial = clean.startsWith('https://github.com/wanqianly/ClipVault/releases/');
  const mirrors = isOfficial
    ? RELEASE_MIRRORS.map((m) => ({ id: m.id, label: m.label, url: `${m.prefix}${clean}` }))
    : [];
  const direct = { id: 'direct', label: 'GitHub 官方直连', url: clean };
  const list = useMirror ? [...mirrors, direct] : [direct, ...mirrors];
  return list.filter((c) => isAllowedReleaseUrl(c.url));
}

function computeFileSha256Sync(filePath) {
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

function verifyPeExecutable(filePath, expectedSha256 = '') {
  try {
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size < 1024 * 1024) {
      return { ok: false, reason: '下载的文件过小或损坏（不足 1MB），请重试或切换线路' };
    }
    const fd = fs.openSync(filePath, 'r');
    const hdr = Buffer.alloc(2);
    try {
      fs.readSync(fd, hdr, 0, 2, 0);
    } finally {
      fs.closeSync(fd);
    }
    if (hdr[0] !== 0x4d || hdr[1] !== 0x5a) {
      return { ok: false, reason: '下载内容不是有效的 Windows 安装包（可能被网络拦截），请切换下载线路' };
    }
    const sha256 = computeFileSha256Sync(filePath);
    const exp = String(expectedSha256 || '').trim().toLowerCase();
    if (/^[a-f0-9]{64}$/.test(exp)) {
      if (sha256 !== exp) {
        return {
          ok: false,
          size: stat.size,
          sha256,
          sha256Verified: false,
          reason: '安装包 SHA-256 哈希校验未通过（可能下载损坏或被劫持），已自动拦截安装',
        };
      }
      return { ok: true, size: stat.size, sha256, sha256Verified: true };
    }
    return { ok: true, size: stat.size, sha256, sha256Verified: false };
  } catch (err) {
    return { ok: false, reason: String(err?.message || '安装包校验失败') };
  }
}

ipcMain.handle('clipvault:cancel-update-download', () => {
  if (activeUpdateDownload) {
    activeUpdateDownload.cancelled = true;
    if (activeUpdateDownload.probeReqs) {
      for (const pr of Array.from(activeUpdateDownload.probeReqs)) {
        try { pr.abort(); } catch {}
      }
      activeUpdateDownload.probeReqs.clear();
    }
    try { activeUpdateDownload.req?.abort?.(); } catch {}
    try { activeUpdateDownload.req?.destroy?.(); } catch {}
    try { activeUpdateDownload.ws?.destroy?.(); } catch {}
    try {
      if (activeUpdateDownload.partPath && fs.existsSync(activeUpdateDownload.partPath)) {
        fs.unlinkSync(activeUpdateDownload.partPath);
      }
    } catch {}
    const info = {
      status: 'cancelled',
      filename: activeUpdateDownload.filename,
      version: activeUpdateDownload.version,
    };
    activeUpdateDownload = null;
    sendUpdateProgress(info);
    return { ok: true };
  }
  return { ok: true };
});

ipcMain.handle('clipvault:switch-update-route', () => {
  if (!activeUpdateDownload) return { ok: false, error: '当前无正在进行的下载' };
  activeUpdateDownload.manualSwitch = true;
  try { activeUpdateDownload.req?.abort?.(); } catch {}
  return { ok: true };
});

ipcMain.handle('clipvault:download-update', async (_event, opts = {}) => {
  const rawUrl = String(opts.url || '').trim();
  const version = String(opts.version || '').replace(/^v/i, '').trim();
  const useMirror = Boolean(opts.useMirror);
  const routeMode = String(opts.routeMode || (useMirror ? 'mirror' : 'auto')).trim().toLowerCase();
  const expectedSha256 = String(opts.expectedSha256 || '').trim().toLowerCase();
  const rawFilename = path.basename(String(opts.filename || `ClipVault-Update-${version || 'latest'}.exe`).trim());
  const safeFilename = rawFilename.replace(/[^a-zA-Z0-9._-]/g, '_') || 'ClipVault-Update.exe';

  const baseCandidates = buildUpdateRouteCandidates(rawUrl, routeMode === 'mirror');
  if (!baseCandidates.length) {
    return { ok: false, error: '仅允许从 ClipVault 官方 GitHub Release 下载安装包' };
  }

  // Cancel any stale download first
  if (activeUpdateDownload) {
    activeUpdateDownload.cancelled = true;
    if (activeUpdateDownload.probeReqs) {
      for (const pr of Array.from(activeUpdateDownload.probeReqs)) {
        try { pr.abort(); } catch {}
      }
      activeUpdateDownload.probeReqs.clear();
    }
    try { activeUpdateDownload.req?.abort?.(); } catch {}
    try { activeUpdateDownload.req?.destroy?.(); } catch {}
    try { activeUpdateDownload.ws?.destroy?.(); } catch {}
    activeUpdateDownload = null;
  }

  fs.mkdirSync(PATHS.updatesDir, { recursive: true });
  const finalPath = path.join(PATHS.updatesDir, safeFilename);
  const partPath = `${finalPath}.part`;

  // Reuse already verified local installer for the exact same filename!
  if (fs.existsSync(finalPath)) {
    const cachedCheck = verifyPeExecutable(finalPath, expectedSha256);
    if (cachedCheck.ok) {
      const readyPayload = {
        status: 'ready',
        filename: safeFilename,
        version,
        filePath: finalPath,
        receivedBytes: cachedCheck.size,
        totalBytes: cachedCheck.size,
        percent: 100,
        speedBps: 0,
        etaSec: 0,
        sha256: cachedCheck.sha256,
        sha256Verified: Boolean(cachedCheck.sha256Verified),
        routeLabel: '本地已校验缓存',
      };
      sendUpdateProgress(readyPayload);
      return { ok: true, ...readyPayload };
    }
    try { fs.unlinkSync(finalPath); } catch {}
  }

  try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath); } catch {}

  const state = {
    cancelled: false,
    manualSwitch: false,
    probeReqs: new Set(),
    req: null,
    ws: null,
    partPath,
    filename: safeFilename,
    version,
    startedAt: Date.now(),
    lastEmitAt: 0,
    receivedBytes: 0,
    totalBytes: 0,
    routeLabel: baseCandidates[0].label,
    probedSpeedBps: 0,
  };
  activeUpdateDownload = state;

  let candidates = baseCandidates;
  if (routeMode === 'auto' && baseCandidates.length > 1) {
    sendUpdateProgress({
      status: 'probing',
      filename: safeFilename,
      version,
      receivedBytes: 0,
      totalBytes: 0,
      percent: 0,
      speedBps: 0,
      etaSec: 0,
      routeLabel: `正在并发测速 ${baseCandidates.length} 条线路，自动分配最快节点...`,
    });
    candidates = await raceUpdateRoutes(baseCandidates, state);
    if (state.cancelled) {
      activeUpdateDownload = null;
      return { ok: false, cancelled: true };
    }
    state.probedSpeedBps = Number(candidates[0]?.speedBps || 0);
  }

  sendUpdateProgress({
    status: 'downloading',
    filename: safeFilename,
    version,
    receivedBytes: 0,
    totalBytes: 0,
    percent: 0,
    speedBps: state.probedSpeedBps,
    probedSpeedBps: state.probedSpeedBps,
    etaSec: 0,
    routeLabel: candidates[0].label,
  });

  const downloadWithRedirects = (startUrl, resumeOffset = 0, totalKnownBytes = 0, hasAlternative = false) =>
    new Promise((resolve, reject) => {
      if (state.cancelled) return reject(new Error('已取消下载'));
      if (!isAllowedReleaseUrl(startUrl)) return reject(new Error('下载地址不在官方发布域名白名单内'));

      let settled = false;
      let redirectsUsed = 0;
      let timeoutHandle = null;
      let wsRef = null;
      let lowSpeedSinceMs = null;
      const speedSamples = [];

      const clearTimer = () => {
        if (timeoutHandle) {
          clearTimeout(timeoutHandle);
          timeoutHandle = null;
        }
      };

      const finishOk = () => {
        if (settled) return;
        settled = true;
        clearTimer();
        resolve();
      };

      const finishErr = (err) => {
        if (settled) return;
        settled = true;
        clearTimer();
        const finalize = () => {
          try { req?.abort?.(); } catch {}
          reject(err instanceof Error ? err : new Error(String(err || '下载失败')));
        };
        if (wsRef) {
          try {
            wsRef.end(() => finalize());
            return;
          } catch {}
        }
        finalize();
      };

      const armTimeout = (ms, label) => {
        clearTimer();
        timeoutHandle = setTimeout(() => {
          finishErr(new Error(label));
        }, ms);
      };

      const req = net.request({
        method: 'GET',
        url: startUrl,
        redirect: 'manual',
      });
      req.setHeader('User-Agent', `ClipVault/${app.getVersion()} (Windows; InAppUpdater)`);
      if (resumeOffset > 0) {
        req.setHeader('Range', `bytes=${resumeOffset}-`);
      }
      state.req = req;
      state.manualSwitch = false;
      armTimeout(10_000, '连接超时');

      req.on('redirect', (_statusCode, _method, redirectUrl) => {
        if (state.cancelled) return finishErr(new Error('已取消下载'));
        if (state.manualSwitch) {
          const sw = new Error('手动切换线路');
          sw.code = 'MANUAL_SWITCH';
          return finishErr(sw);
        }
        redirectsUsed += 1;
        if (redirectsUsed > 6) return finishErr(new Error('下载重定向次数过多'));
        if (!isAllowedReleaseUrl(redirectUrl)) return finishErr(new Error('重定向目标不在官方发布域名白名单内'));
        armTimeout(10_000, '连接超时');
        req.followRedirect();
      });

      req.on('response', (res) => {
        if (state.cancelled) return finishErr(new Error('已取消下载'));
        const status = res.statusCode;
        const isPartial = status === 206 && resumeOffset > 0;
        if (status !== 200 && !isPartial) {
          return finishErr(new Error(`服务器返回 HTTP ${status}`));
        }

        let effectiveOffset = 0;
        let expectedTotal = 0;
        if (isPartial) {
          const rawCr = res.headers?.['content-range'];
          const crVal = String(Array.isArray(rawCr) ? rawCr[0] : rawCr || '');
          const m = crVal.match(/bytes\s+(\d+)-\d+\/(\d+)/i);
          const crTotal = m ? Number(m[2]) : 0;
          if (m && Number(m[1]) === resumeOffset && (totalKnownBytes === 0 || crTotal === totalKnownBytes)) {
            effectiveOffset = resumeOffset;
            expectedTotal = crTotal;
          } else {
            effectiveOffset = 0;
          }
        }
        if (!expectedTotal) {
          const rawCl = res.headers?.['content-length'];
          const clVal = Array.isArray(rawCl) ? rawCl[0] : rawCl;
          const parsedCl = Number(clVal || 0);
          expectedTotal = effectiveOffset > 0 && parsedCl > 0 ? effectiveOffset + parsedCl : parsedCl || totalKnownBytes || 0;
        }

        state.totalBytes = expectedTotal;
        state.receivedBytes = effectiveOffset;
        state.startedAt = Date.now();
        speedSamples.push({ t: state.startedAt, bytes: state.receivedBytes });
        armTimeout(25_000, '下载数据停滞超时');

        const ws = fs.createWriteStream(partPath, {
          flags: effectiveOffset > 0 ? 'a' : 'w',
          highWaterMark: 512 * 1024,
        });
        wsRef = ws;
        state.ws = ws;

        res.on('data', (chunk) => {
          if (state.cancelled) return finishErr(new Error('已取消下载'));
          if (state.manualSwitch) {
            const sw = new Error('手动切换线路');
            sw.code = 'MANUAL_SWITCH';
            return finishErr(sw);
          }
          armTimeout(25_000, '下载数据停滞超时');
          state.receivedBytes += chunk.length;
          ws.write(chunk);

          const now = Date.now();
          speedSamples.push({ t: now, bytes: state.receivedBytes });
          while (speedSamples.length > 2 && now - speedSamples[0].t > 5000) {
            speedSamples.shift();
          }
          const oldest = speedSamples[0];
          const winSec = Math.max(0.25, (now - oldest.t) / 1000);
          const rollingSpeedBps = Math.max(0, Math.round((state.receivedBytes - oldest.bytes) / winSec));
          const elapsedMs = now - state.startedAt;

          if (rollingSpeedBps < SLOW_SPEED_THRESHOLD_BPS && elapsedMs >= SLOW_SPEED_MIN_ELAPSED_MS) {
            if (lowSpeedSinceMs === null) lowSpeedSinceMs = now;
          } else {
            lowSpeedSinceMs = null;
          }

          if (
            shouldSwitchForSlowSpeedLocal({
              elapsedMs,
              rollingSpeedBps,
              lowSpeedSinceMs,
              nowMs: now,
              hasAlternative,
            })
          ) {
            const slowErr = new Error(`当前线路过慢（${Math.round(rollingSpeedBps / 1024)} KB/s），正在切换更快节点`);
            slowErr.code = 'SLOW_ROUTE';
            return finishErr(slowErr);
          }

          if (now - state.lastEmitAt >= 180) {
            state.lastEmitAt = now;
            const percent = state.totalBytes > 0
              ? Math.min(99, Math.round((state.receivedBytes / state.totalBytes) * 1000) / 10)
              : 0;
            const etaSec = state.totalBytes > 0 && rollingSpeedBps > 0
              ? Math.max(1, Math.round((state.totalBytes - state.receivedBytes) / rollingSpeedBps))
              : 0;
            sendUpdateProgress({
              status: 'downloading',
              filename: safeFilename,
              version,
              receivedBytes: state.receivedBytes,
              totalBytes: state.totalBytes,
              percent,
              speedBps: rollingSpeedBps,
              probedSpeedBps: state.probedSpeedBps,
              etaSec,
              routeLabel: state.routeLabel,
            });
          }
        });

        res.on('end', () => {
          if (state.cancelled) return finishErr(new Error('已取消下载'));
          if (state.manualSwitch) {
            const sw = new Error('手动切换线路');
            sw.code = 'MANUAL_SWITCH';
            return finishErr(sw);
          }
          if (state.totalBytes > 0 && state.receivedBytes < state.totalBytes) {
            return finishErr(new Error(`下载不完整（${state.receivedBytes}/${state.totalBytes} 字节）`));
          }
          clearTimer();
          ws.end(() => finishOk());
        });

        res.on('aborted', () => {
          if (state.manualSwitch) {
            const sw = new Error('手动切换线路');
            sw.code = 'MANUAL_SWITCH';
            return finishErr(sw);
          }
          finishErr(new Error(state.cancelled ? '已取消下载' : '下载连接意外中断'));
        });
        res.on('error', (err) => finishErr(err));
        ws.on('error', (err) => finishErr(err));
      });

      req.on('error', (err) => {
        if (state.manualSwitch) {
          const sw = new Error('手动切换线路');
          sw.code = 'MANUAL_SWITCH';
          return finishErr(sw);
        }
        finishErr(err);
      });

      req.on('abort', () => {
        if (state.manualSwitch) {
          const sw = new Error('手动切换线路');
          sw.code = 'MANUAL_SWITCH';
          return finishErr(sw);
        }
        if (!settled) finishErr(new Error(state.cancelled ? '已取消下载' : '请求已中止'));
      });

      req.end();
    });

  try {
    const routeFailures = [];
    let verifiedCheck = null;
    for (let i = 0; i < candidates.length; i++) {
      const route = candidates[i];
      if (state.cancelled) throw new Error('已取消下载');
      const existingSize = fs.existsSync(partPath) ? fs.statSync(partPath).size : 0;
      const resumeOffset = existingSize >= 64 * 1024 ? existingSize : 0;
      state.routeLabel = route.label;
      state.probedSpeedBps = Number(route.speedBps || 0);
      const hasAlternative = i < candidates.length - 1;

      sendUpdateProgress({
        status: 'downloading',
        filename: safeFilename,
        version,
        receivedBytes: resumeOffset,
        totalBytes: state.totalBytes,
        percent: state.totalBytes > 0 ? Math.min(99, Math.round((resumeOffset / state.totalBytes) * 1000) / 10) : 0,
        speedBps: state.probedSpeedBps,
        probedSpeedBps: state.probedSpeedBps,
        etaSec: 0,
        routeLabel: i > 0 ? `自动切换至 ${route.label}${resumeOffset > 0 ? '（续传）' : ''}` : route.label,
      });
      try {
        await downloadWithRedirects(route.url, resumeOffset, state.totalBytes, hasAlternative);
        sendUpdateProgress({
          status: 'verifying',
          filename: safeFilename,
          version,
          receivedBytes: state.receivedBytes,
          totalBytes: state.totalBytes || state.receivedBytes,
          percent: 99.5,
          speedBps: 0,
          etaSec: 0,
          routeLabel: route.label,
        });
        const check = verifyPeExecutable(partPath, expectedSha256);
        if (!check.ok) {
          try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath); } catch {}
          throw new Error(check.reason);
        }
        verifiedCheck = check;
        break;
      } catch (routeErr) {
        if (state.cancelled) throw routeErr;
        if (routeErr?.code === 'SLOW_ROUTE' || routeErr?.code === 'MANUAL_SWITCH') {
          routeFailures.push(`${route.label}：${routeErr.message}`);
          continue; // Keep .part for seamless HTTP Range resume!
        }
        routeFailures.push(`${route.label}：${formatFriendlyNetError(routeErr)}`);
      }
    }

    if (!verifiedCheck) {
      const detail = routeFailures.length
        ? `已尝试 ${routeFailures.length} 条下载线路均失败（${routeFailures.slice(0, 3).join('；')}${routeFailures.length > 3 ? '…' : ''}），请切换网络或点「国内镜像浏览器下载」`
        : '全部下载线路均失败，请稍后重试或使用浏览器下载';
      throw new Error(detail);
    }

    try { if (fs.existsSync(finalPath)) fs.unlinkSync(finalPath); } catch {}
    fs.renameSync(partPath, finalPath);
    activeUpdateDownload = null;

    const readyPayload = {
      status: 'ready',
      filename: safeFilename,
      version,
      filePath: finalPath,
      receivedBytes: verifiedCheck.size,
      totalBytes: verifiedCheck.size,
      percent: 100,
      speedBps: 0,
      etaSec: 0,
      sha256: verifiedCheck.sha256,
      sha256Verified: Boolean(verifiedCheck.sha256Verified),
      routeLabel: state.routeLabel,
    };
    sendUpdateProgress(readyPayload);
    return { ok: true, ...readyPayload };
  } catch (err) {
    const cancelled = state.cancelled;
    activeUpdateDownload = null;
    try { if (fs.existsSync(partPath)) fs.unlinkSync(partPath); } catch {}
    if (cancelled) return { ok: false, cancelled: true };
    const message = String(err?.message || '下载失败');
    sendUpdateProgress({ status: 'error', filename: safeFilename, version, error: message, routeLabel: state.routeLabel });
    return { ok: false, error: message };
  }
});

ipcMain.handle('clipvault:install-downloaded-update', async (_event, opts = {}) => {
  try {
    const target = path.resolve(String(opts.filePath || '').trim());
    const rel = path.relative(path.resolve(PATHS.updatesDir), target);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      return { ok: false, error: '非法安装包路径' };
    }
    const check = verifyPeExecutable(target);
    if (!check.ok) return { ok: false, error: check.reason };

    const portableExe = process.env.PORTABLE_EXECUTABLE_FILE || '';
    const isPortableAsset = /portable/i.test(path.basename(target));

    if (portableExe && isPortableAsset && fs.existsSync(portableExe)) {
      // Safe backup + replace + relaunch script for Windows Portable.exe
      const psPath = path.join(PATHS.updatesDir, 'apply_portable_update.ps1');
      const esc = (p) => String(p).replace(/'/g, "''");
      const psScript = [
        `$targetPid = ${process.pid}`,
        `$src = '${esc(target)}'`,
        `$dst = '${esc(portableExe)}'`,
        `$bak = "$dst.bak"`,
        'for ($i = 0; $i -lt 40; $i++) {',
        '  if (-not (Get-Process -Id $targetPid -ErrorAction SilentlyContinue)) { break }',
        '  Start-Sleep -Milliseconds 300',
        '}',
        'Start-Sleep -Milliseconds 500',
        'try {',
        '  if (Test-Path $dst) { Copy-Item -Path $dst -Destination $bak -Force }',
        '  Copy-Item -Path $src -Destination $dst -Force',
        '  Start-Process -FilePath $dst',
        '} catch {',
        '  if (Test-Path $bak) { Copy-Item -Path $bak -Destination $dst -Force -ErrorAction SilentlyContinue }',
        '  Start-Process -FilePath $src',
        '}',
      ].join('\r\n');
      fs.writeFileSync(psPath, psScript, 'utf8');
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-WindowStyle', 'Hidden', '-File', psPath],
        { detached: true, stdio: 'ignore', windowsHide: true }
      );
      child.unref();
    } else {
      // Standard Windows Setup installer (or manual portable exe launch): start installer & quit cleanly
      const child = spawn(target, [], { detached: true, stdio: 'ignore' });
      child.unref();
    }

    setTimeout(() => {
      isQuitting = true;
      app.quit();
    }, 350);
    return { ok: true, launching: true };
  } catch (err) {
    return { ok: false, error: String(err?.message || '启动更新安装失败') };
  }
});

ipcMain.handle('clipvault:open-external', (_event, url) => {
  try {
    const u = new URL(String(url || '').trim());
    if (u.protocol === 'http:' || u.protocol === 'https:') {
      return shell.openExternal(u.href);
    }
  } catch {}
  return false;
});

ipcMain.handle('clipvault:notify', (_event, { title, body }) => {
  sendDesktopNotification(String(title || 'ClipVault'), String(body || ''));
  return true;
});

function getAutoLaunchOpts() {
  const exePath = process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
  return { path: exePath, args: ['--hidden'] };
}

ipcMain.handle('clipvault:get-auto-launch', () => {
  try {
    const opts = getAutoLaunchOpts();
    return Boolean(
      app.getLoginItemSettings(opts).openAtLogin ||
      app.getLoginItemSettings({ path: opts.path }).openAtLogin
    );
  } catch {
    return false;
  }
});

ipcMain.handle('clipvault:set-auto-launch', (_event, enabled) => {
  const openAtLogin = Boolean(enabled);
  const opts = getAutoLaunchOpts();
  try {
    app.setLoginItemSettings({
      ...opts,
      openAtLogin,
    });
    if (!openAtLogin) {
      app.setLoginItemSettings({ openAtLogin: false, path: opts.path, args: [] });
      if (opts.path !== process.execPath) {
        app.setLoginItemSettings({ openAtLogin: false, path: process.execPath, args: ['--hidden'] });
        app.setLoginItemSettings({ openAtLogin: false, path: process.execPath, args: [] });
      }
    }
    return Boolean(app.getLoginItemSettings(opts).openAtLogin);
  } catch {
    return false;
  }
});

ipcMain.handle('clipvault:capture-rect', async (_event, rect) => {
  if (!mainWindow || mainWindow.isDestroyed()) return null;
  try {
    const content = mainWindow.getContentBounds();
    const maxW = Math.max(1, content.width || 1440);
    const maxH = Math.max(1, content.height || 920);
    const x = Math.max(0, Math.min(maxW - 1, Math.round(Number(rect?.left || 0))));
    const y = Math.max(0, Math.min(maxH - 1, Math.round(Number(rect?.top || 0))));
    const width = Math.max(1, Math.min(maxW - x, Math.round(Number(rect?.width || 0))));
    const height = Math.max(1, Math.min(maxH - y, Math.round(Number(rect?.height || 0))));
    if (width < 24 || height < 24) return null;

    const img = await mainWindow.webContents.capturePage({ x, y, width, height });
    const sz = img.getSize();
    if (!sz || sz.width <= 0 || sz.height <= 0) return null;

    const targetW = Math.min(768, sz.width);
    const targetH = Math.max(1, Math.round((sz.height * targetW) / sz.width));
    const resized =
      sz.width > targetW || sz.height > targetH
        ? img.resize({ width: targetW, height: targetH, quality: 'good' })
        : img;
    const outSz = resized.getSize();
    const bmp = resized.toBitmap({ scaleFactor: 1.0 });
    if (!bmp || bmp.length !== outSz.width * outSz.height * 4) return null;
    return {
      width: outSz.width,
      height: outSz.height,
      bgra: new Uint8Array(bmp.buffer, bmp.byteOffset, bmp.byteLength),
    };
  } catch {
    return null;
  }
});

// Single-instance lock
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showMainWindow();
  });

  app.whenReady().then(async () => {
    app.setAppUserModelId('com.clipvault.desktop');
    const ok = await ensureBackendRunning();
    if (!ok) {
      sendDesktopNotification('ClipVault 启动失败', `无法在端口 ${PORT} 启动本地知识库服务，请检查端口占用。`);
      app.quit();
      return;
    }
    createTray();
    createMainWindow();
    connectServerEvents();
    startScheduleWatcher();
  });

  app.on('before-quit', () => {
    isQuitting = true;
    if (scheduleTimer) clearInterval(scheduleTimer);
    if (sseReconnectTimer) {
      clearTimeout(sseReconnectTimer);
      sseReconnectTimer = null;
    }
    if (sseReq) {
      try { sseReq.destroy(); } catch {}
    }
    if (serverProc && !serverProc.killed) {
      const childRef = serverProc;
      void httpPostJson('/api/shutdown', {}, 400);
      setTimeout(() => {
        if (childRef && !childRef.killed) {
          try { childRef.kill(); } catch {}
        }
      }, 350).unref?.();
    }
  });

  app.on('window-all-closed', () => {
    if (isQuitting) app.quit();
  });
}

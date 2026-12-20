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
} = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const http = require('node:http');
const { spawn } = require('node:child_process');

const HOST = '127.0.0.1';
const PORT = Number(process.env.CLIPVAULT_PORT || 4688);
const BASE_URL = `http://${HOST}:${PORT}`;

const MODERN_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/134.0.0.0 Safari/537.36';

// Platform cookie signatures used to detect completed user login (never bypasses any auth/captcha)
const LOGIN_COOKIE_HINTS = {
  douyin: ['sessionid', 'sessionid_ss', 'sid_tt', 'uid_tt', 'passport_csrf_token'],
  bilibili: ['SESSDATA', 'bili_jct', 'DedeUserID'],
  xiaohongshu: ['web_session', 'a1', 'id_token'],
  youtube: ['SAPISID', 'SID', 'HSID'],
};

const PLATFORM_DOMAINS = {
  douyin: 'douyin.com',
  bilibili: 'bilibili.com',
  xiaohongshu: 'xiaohongshu.com',
  youtube: 'youtube.com',
};

const PLATFORM_LOGIN_URLS = {
  douyin: 'https://www.douyin.com/',
  bilibili: 'https://www.bilibili.com/',
  xiaohongshu: 'https://www.xiaohongshu.com/',
  youtube: 'https://www.youtube.com/',
};

let mainWindow = null;
let tray = null;
let serverProc = null;
let sseReq = null;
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
  child.on('exit', () => {
    if (serverProc === child) serverProc = null;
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

function connectServerEvents() {
  if (sseReq) {
    try { sseReq.destroy(); } catch {}
    sseReq = null;
  }
  const req = http.get(`${BASE_URL}/api/events`, (res) => {
    let buf = '';
    res.setEncoding('utf8');
    res.on('data', (chunk) => {
      buf += chunk;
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
    res.on('end', () => {
      if (!isQuitting) setTimeout(connectServerEvents, 5000);
    });
  });
  req.on('error', () => {
    if (!isQuitting) setTimeout(connectServerEvents, 8000);
  });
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
    const label =
      st.reason === 'catch_up_missed_run'
        ? `检测到昨日定时（${st.schedule_time}）未执行，已进入开机补跑窗口`
        : `已到设定的每日穿透时间（${st.schedule_time}）`;
    sendDesktopNotification('ClipVault 定时穿透提醒', `${label}，可让 Agent 立即增量穿透新收藏。`);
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
      sandbox: false,
    },
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url).catch(() => {});
    }
    return { action: 'deny' };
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
  dataDir: PATHS.dataDir,
  baseUrl: BASE_URL,
}));

ipcMain.handle('clipvault:open-platform-login', (_event, opts) => openNativePlatformLogin(opts || {}));

ipcMain.handle('clipvault:open-data-dir', () => shell.openPath(PATHS.dataDir));

ipcMain.handle('clipvault:open-external', (_event, url) => {
  if (/^https?:\/\//i.test(String(url || ''))) {
    return shell.openExternal(String(url));
  }
  return false;
});

ipcMain.handle('clipvault:notify', (_event, { title, body }) => {
  sendDesktopNotification(String(title || 'ClipVault'), String(body || ''));
  return true;
});

ipcMain.handle('clipvault:get-auto-launch', () => {
  try {
    return Boolean(app.getLoginItemSettings().openAtLogin);
  } catch {
    return false;
  }
});

ipcMain.handle('clipvault:set-auto-launch', (_event, enabled) => {
  const openAtLogin = Boolean(enabled);
  app.setLoginItemSettings({
    openAtLogin,
    path: process.execPath,
    args: openAtLogin ? ['--hidden'] : [],
  });
  return Boolean(app.getLoginItemSettings().openAtLogin);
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

    const targetW = Math.min(512, sz.width);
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
    if (sseReq) {
      try { sseReq.destroy(); } catch {}
    }
    if (serverProc && !serverProc.killed) {
      try { serverProc.kill(); } catch {}
    }
  });

  app.on('window-all-closed', () => {
    if (isQuitting) app.quit();
  });
}

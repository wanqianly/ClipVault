'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('clipvaultDesktop', {
  isDesktop: true,
  platform: process.platform,
  getAppInfo: () => ipcRenderer.invoke('clipvault:get-app-info'),
  openPlatformLogin: (platformId, loginUrl, displayName) =>
    ipcRenderer.invoke('clipvault:open-platform-login', { platformId, loginUrl, displayName }),
  openDataDir: () => ipcRenderer.invoke('clipvault:open-data-dir'),
  revealPath: (targetPath) => ipcRenderer.invoke('clipvault:reveal-path', targetPath),
  openExternal: (url) => ipcRenderer.invoke('clipvault:open-external', url),
  showNotification: (title, body) => ipcRenderer.invoke('clipvault:notify', { title, body }),
  getAutoLaunch: () => ipcRenderer.invoke('clipvault:get-auto-launch'),
  setAutoLaunch: (enabled) => ipcRenderer.invoke('clipvault:set-auto-launch', Boolean(enabled)),
  captureRect: (rect) => ipcRenderer.invoke('clipvault:capture-rect', rect),
  downloadUpdate: (opts) => ipcRenderer.invoke('clipvault:download-update', opts),
  cancelUpdateDownload: () => ipcRenderer.invoke('clipvault:cancel-update-download'),
  switchUpdateRoute: () => ipcRenderer.invoke('clipvault:switch-update-route'),
  installDownloadedUpdate: (opts) => ipcRenderer.invoke('clipvault:install-downloaded-update', opts),
  onUpdateDownloadProgress: (cb) => {
    if (typeof cb !== 'function') return () => {};
    const handler = (_event, payload) => cb(payload);
    ipcRenderer.on('clipvault:update-download-progress', handler);
    return () => ipcRenderer.removeListener('clipvault:update-download-progress', handler);
  },
});

'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('clipvaultDesktop', {
  isDesktop: true,
  platform: process.platform,
  getAppInfo: () => ipcRenderer.invoke('clipvault:get-app-info'),
  openPlatformLogin: (platformId, loginUrl, displayName) =>
    ipcRenderer.invoke('clipvault:open-platform-login', { platformId, loginUrl, displayName }),
  openDataDir: () => ipcRenderer.invoke('clipvault:open-data-dir'),
  openExternal: (url) => ipcRenderer.invoke('clipvault:open-external', url),
  showNotification: (title, body) => ipcRenderer.invoke('clipvault:notify', { title, body }),
  getAutoLaunch: () => ipcRenderer.invoke('clipvault:get-auto-launch'),
  setAutoLaunch: (enabled) => ipcRenderer.invoke('clipvault:set-auto-launch', Boolean(enabled)),
  captureRect: (rect) => ipcRenderer.invoke('clipvault:capture-rect', rect),
});

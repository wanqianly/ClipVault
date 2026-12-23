namespace ClipVault.Native.Host;

/// <summary>
/// Preload script injected via CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync
/// providing 100% API parity with app/src/electron/preload.cjs plus theme sync and clipproBridge.
/// </summary>
public static class DesktopBridgeScript
{
    public static string Build()
    {
        return """
        (function () {
          if (window.__clipvaultNativeBridgeInstalled) return;
          window.__clipvaultNativeBridgeInstalled = true;

          const pending = new Map();
          const listeners = new Map();
          let seq = 1;

          function ensureListenerSet(eventName) {
            let set = listeners.get(eventName);
            if (!set) {
              set = new Set();
              listeners.set(eventName, set);
            }
            return set;
          }

          window.chrome.webview.addEventListener('message', (ev) => {
            const msg = ev && ev.data;
            if (!msg || typeof msg !== 'object') return;
            if (msg.kind === 'reply') {
              const entry = pending.get(msg.id);
              if (!entry) return;
              pending.delete(msg.id);
              if (msg.ok) entry.resolve(msg.result);
              else entry.reject(new Error(msg.error || 'Native bridge call failed'));
            } else if (msg.kind === 'event' && typeof msg.event === 'string') {
              const set = listeners.get(msg.event);
              if (!set) return;
              for (const cb of Array.from(set)) {
                try { cb(msg.payload); } catch {}
              }
            }
          });

          function invoke(method, args) {
            return new Promise((resolve, reject) => {
              const id = seq++;
              pending.set(id, { resolve, reject });
              try {
                window.chrome.webview.postMessage({ kind: 'rpc', id, method, args: args ?? {} });
              } catch (err) {
                pending.delete(id);
                reject(err);
              }
            });
          }

          async function captureRectToBgra(rect) {
            const r = rect || {};
            if (!r.width || !r.height || r.width < 24 || r.height < 24) return null;
            const shot = await invoke('captureRect', {
              left: Math.max(0, Number(r.left || 0)),
              top: Math.max(0, Number(r.top || 0)),
              width: Number(r.width || 0),
              height: Number(r.height || 0),
            });
            if (!shot || !shot.dataBase64) return null;
            const mime = shot.mime || 'image/jpeg';
            const resp = await fetch('data:' + mime + ';base64,' + shot.dataBase64);
            const blob = await resp.blob();
            const bitmap = await createImageBitmap(blob);
            try {
              const vw = Math.max(1, window.innerWidth || document.documentElement.clientWidth || 1);
              const vh = Math.max(1, window.innerHeight || document.documentElement.clientHeight || 1);
              let sx = 0, sy = 0, sw = bitmap.width, sh = bitmap.height;
              if (shot.fullFrame) {
                const scaleX = bitmap.width / vw;
                const scaleY = bitmap.height / vh;
                sx = Math.max(0, Math.min(bitmap.width - 1, Math.round(Number(r.left || 0) * scaleX)));
                sy = Math.max(0, Math.min(bitmap.height - 1, Math.round(Number(r.top || 0) * scaleY)));
                sw = Math.max(1, Math.min(bitmap.width - sx, Math.round(Number(r.width) * scaleX)));
                sh = Math.max(1, Math.min(bitmap.height - sy, Math.round(Number(r.height) * scaleY)));
              }
              const downScale = Math.min(1, 768 / Math.max(1, sw));
              const w = Math.max(1, Math.round(sw * downScale));
              const h = Math.max(1, Math.round(sh * downScale));
              const canvas = typeof OffscreenCanvas !== 'undefined'
                ? new OffscreenCanvas(w, h)
                : Object.assign(document.createElement('canvas'), { width: w, height: h });
              const ctx = canvas.getContext('2d');
              if (!ctx) return null;
              ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, w, h);
              const imgData = ctx.getImageData(0, 0, w, h);
              const data = imgData.data;
              // CinemaParticleField expects BGRA byte order (sets swapRB = true when uploading rawBitmap)
              for (let i = 0; i < data.length; i += 4) {
                const red = data[i];
                data[i] = data[i + 2];
                data[i + 2] = red;
              }
              return {
                width: w,
                height: h,
                bgra: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
              };
            } finally {
              bitmap.close?.();
            }
          }

          window.clipvaultDesktop = {
            isDesktop: true,
            platform: 'win32',
            getAppInfo: () => invoke('getAppInfo'),
            openPlatformLogin: (platformId, loginUrl, displayName) =>
              invoke('openPlatformLogin', { platformId, loginUrl, displayName }),
            openDataDir: () => invoke('openDataDir'),
            revealPath: (targetPath) => invoke('revealPath', { targetPath }),
            openExternal: (url) => invoke('openExternal', { url }),
            showNotification: (title, body) => invoke('showNotification', { title, body }),
            getAutoLaunch: () => invoke('getAutoLaunch'),
            setAutoLaunch: (enabled) => invoke('setAutoLaunch', { enabled: Boolean(enabled) }),
            captureRect: (rect) => captureRectToBgra(rect),
            downloadUpdate: (opts) => invoke('downloadUpdate', opts || {}),
            cancelUpdateDownload: () => invoke('cancelUpdateDownload'),
            switchUpdateRoute: () => invoke('switchUpdateRoute'),
            installDownloadedUpdate: (opts) => invoke('installDownloadedUpdate', opts || {}),
            onUpdateDownloadProgress: (cb) => {
              if (typeof cb !== 'function') return () => {};
              const set = ensureListenerSet('update-download-progress');
              set.add(cb);
              return () => set.delete(cb);
            },
          };

          window.clipproBridge = {
            detectEditors: () => invoke('clippro.detectEditors'),
            prepareHandoff: (videoId, editorId) => invoke('clippro.prepareHandoff', { videoId, editorId }),
            launchEditor: (editorId, workspaceDir) => invoke('clippro.launchEditor', { editorId, workspaceDir }),
            openClipProDesktop: (tab) => invoke('clippro.openDesktop', { tab: tab || 'ideas' }),
          };

          // Sync native Win11 title bar dark/light mode with React UI data-theme attribute
          let lastTheme = '';
          function pushTheme() {
            try {
              const t = document.documentElement?.dataset?.theme || '';
              if (t && t !== lastTheme) {
                lastTheme = t;
                window.chrome.webview.postMessage({ kind: 'theme', theme: t });
              }
            } catch {}
          }
          try {
            pushTheme();
            const observer = new MutationObserver(pushTheme);
            observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
            document.addEventListener('DOMContentLoaded', pushTheme, { once: true });
          } catch {}
        })();
        """;
    }
}

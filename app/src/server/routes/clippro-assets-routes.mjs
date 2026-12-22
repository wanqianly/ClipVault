export function createClipProAssetsRoutes() {
  return async function handleClipProAssetsRoutes(ctx) {
    const { req, res, method, pathname, urlObj, getStore, sendJson, readBody, broadcast } = ctx;
    const store = getStore();

    if (method === 'GET' && pathname === '/api/clippro/overview') {
      sendJson(res, 200, { ok: true, ...store.getClipProAssetsOverview() });
      return true;
    }

    const promoteMatch = pathname.match(/^\/api\/clippro\/promote-video\/(\d+)$/);
    if (method === 'POST' && promoteMatch) {
      const videoId = Number(promoteMatch[1]);
      const body = JSON.parse((await readBody(req)) || '{}');
      const result = store.promoteVideoToClipProAssets(videoId, body);
      if (!result) {
        sendJson(res, 404, { ok: false, error: '未找到指定视频条目' });
        return true;
      }
      broadcast('vault_updated', { reason: 'clippro_assets_updated', kind: 'promote', video_id: videoId });
      sendJson(res, 200, { ok: true, promoted: result, stats: store.getClipProAssetsStats() });
      return true;
    }

    const resources = [
      {
        kind: 'template',
        base: '/api/clippro/templates',
        listKey: 'templates',
        itemKey: 'template',
        list: (f) => store.listClipProTemplates(f),
        get: (id) => store.getClipProTemplateById(id),
        upsert: (b) => store.upsertClipProTemplate(b),
        update: (id, b) => store.updateClipProTemplate(id, b),
        del: (id) => store.deleteClipProTemplate(id),
      },
      {
        kind: 'format',
        base: '/api/clippro/formats',
        listKey: 'formats',
        itemKey: 'format',
        list: (f) => store.listClipProFormats(f),
        get: (id) => store.getClipProFormatById(id),
        upsert: (b) => store.upsertClipProFormat(b),
        update: (id, b) => store.updateClipProFormat(id, b),
        del: (id) => store.deleteClipProFormat(id),
      },
      {
        kind: 'music',
        base: '/api/clippro/music',
        listKey: 'music_assets',
        itemKey: 'music_asset',
        list: (f) => store.listClipProMusicAssets(f),
        get: (id) => store.getClipProMusicAssetById(id),
        upsert: (b) => store.upsertClipProMusicAsset(b),
        update: (id, b) => store.updateClipProMusicAsset(id, b),
        del: (id) => store.deleteClipProMusicAsset(id),
      },
      {
        kind: 'project',
        base: '/api/clippro/projects',
        listKey: 'projects',
        itemKey: 'project',
        list: (f) => store.listClipProProjects(f),
        get: (id) => store.getClipProProjectById(id),
        upsert: (b) => store.upsertClipProProject(b),
        update: (id, b) => store.updateClipProProject(id, b),
        del: (id) => store.deleteClipProProject(id),
      },
    ];

    for (const r of resources) {
      if (pathname === r.base) {
        if (method === 'GET') {
          const filters = Object.fromEntries(urlObj.searchParams.entries());
          const items = r.list(filters);
          sendJson(res, 200, { ok: true, [r.listKey]: items, total: items.length, stats: store.getClipProAssetsStats() });
          return true;
        }
        if (method === 'POST') {
          const body = JSON.parse((await readBody(req)) || '{}');
          const saved = r.upsert(body);
          broadcast('vault_updated', { reason: 'clippro_assets_updated', kind: r.kind, id: saved?.id });
          sendJson(res, 200, { ok: true, [r.itemKey]: saved, stats: store.getClipProAssetsStats() });
          return true;
        }
      }
      if (pathname.startsWith(`${r.base}/`)) {
        const idStr = pathname.slice(r.base.length + 1);
        if (/^\d+$/.test(idStr)) {
          const id = Number(idStr);
          if (method === 'GET') {
            const item = r.get(id);
            if (!item) sendJson(res, 404, { ok: false, error: '资产记录不存在' });
            else sendJson(res, 200, { ok: true, [r.itemKey]: item });
            return true;
          }
          if (method === 'PATCH' || method === 'PUT') {
            const body = JSON.parse((await readBody(req)) || '{}');
            const updated = r.update(id, body);
            if (!updated) sendJson(res, 404, { ok: false, error: '资产记录不存在' });
            else {
              broadcast('vault_updated', { reason: 'clippro_assets_updated', kind: r.kind, id });
              sendJson(res, 200, { ok: true, [r.itemKey]: updated, stats: store.getClipProAssetsStats() });
            }
            return true;
          }
          if (method === 'DELETE') {
            const ok = r.del(id);
            if (!ok) sendJson(res, 404, { ok: false, error: '资产记录不存在' });
            else {
              broadcast('vault_updated', { reason: 'clippro_assets_updated', kind: r.kind, id, deleted: true });
              sendJson(res, 200, { ok: true, deleted: true, stats: store.getClipProAssetsStats() });
            }
            return true;
          }
        }
      }
    }

    return false;
  };
}

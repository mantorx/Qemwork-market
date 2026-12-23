// Seule destination autorisée : aucune URL, clé ou en-tête d’utilisateur relayé.
// Les coordonnées sont des indices de tuile Leaflet, pas une position GPS brute.
export function tileService(request = fetch) {
  const cache = new Map(),
    pending = new Map();
  let bytes = 0;
  async function download(path, previous) {
    const headers = {
      'User-Agent': 'QemWorkMarket/1.0 (+https://github.com/mantorx/Qemwork-market)',
    };
    if (process.env.APP_ORIGIN) headers.Referer = new URL(process.env.APP_ORIGIN).origin + '/';
    if (previous?.etag) headers['If-None-Match'] = previous.etag;
    const response = await request('https://tile.openstreetmap.org/' + path, {
      headers,
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    const policy = response.headers.get('cache-control') || '';
    const ttl = /no-store|no-cache|private/i.test(policy)
      ? 0
      : Number(policy.match(/max-age=(\d+)/i)?.[1] ?? 604800);
    let data = previous?.data;
    if (response.status !== 304) {
      if (response.status !== 200 || response.headers.get('content-type') !== 'image/png')
        throw Error();
      const chunks = [];
      let size = 0;
      for await (const chunk of response.body) {
        if ((size += chunk.length) > 512000) throw Error();
        chunks.push(chunk);
      }
      data = Buffer.concat(chunks);
      if (data.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a') throw Error();
    }
    if (!data) throw Error();
    const item = {
      data,
      expires: Date.now() + ttl * 1000,
      etag: response.headers.get('etag') || previous?.etag,
    };
    if (cache.delete(path)) bytes -= previous.data.length;
    if (ttl) {
      cache.set(path, item);
      bytes += data.length;
      while (bytes > 32 * 1024 * 1024 || cache.size > 4096) {
        const oldest = cache.keys().next().value;
        bytes -= cache.get(oldest).data.length;
        cache.delete(oldest);
      }
    }
    return item;
  }
  return async (url, res, json) => {
    const match = /^\/api\/tiles\/(\d{1,2})\/(\d{1,6})\/(\d{1,6})\.png$/.exec(url.pathname);
    if (!match || url.search) return json(400, { error: 'Tuile invalide.' });
    const [z, x, y] = match.slice(1).map(Number);
    if (z > 18 || x >= 2 ** z || y >= 2 ** z) return json(400, { error: 'Coordonnées invalides.' });
    const path = z + '/' + x + '/' + y + '.png';
    let item = cache.get(path);
    if (!item || item.expires <= Date.now()) {
      if (!pending.has(path)) {
        if (pending.size >= 32) return json(429, { error: 'Carte occupée.' });
        pending.set(
          path,
          download(path, item).finally(() => pending.delete(path)),
        );
      }
      try {
        item = await pending.get(path);
      } catch {
        return json(503, { error: 'Fond de carte indisponible.' });
      }
    }
    const age = Math.max(0, Math.floor((item.expires - Date.now()) / 1000));
    res.writeHead(200, {
      'Content-Type': 'image/png',
      'Cache-Control': age ? 'public, max-age=' + age : 'no-store',
    });
    res.end(item.data);
  };
}

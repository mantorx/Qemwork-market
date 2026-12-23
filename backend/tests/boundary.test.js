// Régression : le navigateur ne reçoit ni secret serveur ni hôte de service à appeler.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { tileService } from '../src/tiles.js';

test('Les ressources frontend ne contiennent ni variable privée ni appel réseau externe automatique', async () => {
  const root = new URL('../../frontend/', import.meta.url);
  for (const name of await readdir(root)) {
    if (!/\.(js|html|css)$/.test(name)) continue;
    const source = await readFile(new URL(name, root), 'utf8');
    assert.ok(
      !/DATABASE_URL|DATA_KEY|GOOGLE_CLIENT_SECRET|GMAIL_APP_PASSWORD|TWILIO_AUTH_TOKEN|SMTP_PASS|process\.env/.test(
        source,
      ),
      name,
    );
    assert.ok(
      !/(?:fetch\s*\(|\.src\s*=|src\s*=|url\s*\(|tileLayer\s*\()\s*['"`]?https?:|innerHTML\s*=|eval\s*\(/i.test(
        source,
      ),
      name,
    );
  }
});

test('Carte : destination fixe, aucune redirection, cache local, coordonnées bornées', async () => {
  let calls = 0;
  const tiles = tileService(async (url, options) => {
    calls++;
    assert.equal(url, 'https://tile.openstreetmap.org/3/2/1.png');
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Cookie, undefined);
    return new Response(Buffer.from('89504e470d0a1a0a', 'hex'), {
      headers: { 'content-type': 'image/png', 'cache-control': 'max-age=300' },
    });
  });
  const run = async (path) => {
    let status;
    await tiles(
      new URL(path, 'http://localhost'),
      {
        writeHead: (s) => {
          status = s;
        },
        end() {},
      },
      (s) => {
        status = s;
      },
    );
    return status;
  };
  for (const path of ['19/2/1.png', '3/8/1.png', '3/2/1.png?url=x', '3/2/1.jpg'])
    assert.equal(await run('/api/tiles/' + path), 400);
  for (let i = 0; i < 2; i++) assert.equal(await run('/api/tiles/3/2/1.png'), 200);
  assert.equal(calls, 1);
});

// Contrôle en lecture seule : ne pas installer l’autorité locale dans Windows.
import { execFileSync } from 'node:child_process';
import { get } from 'node:https';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const ca = execFileSync('docker', [
  'compose', 'exec', '-T', 'proxy', 'cat', '/data/caddy/pki/authorities/local/root.crt',
], { cwd: fileURLToPath(new URL('../', import.meta.url)) });

function check(path, expected = 200) {
  return new Promise((resolve, reject) => {
    const req = get('https://localhost:8443' + path, { ca, family: 4, timeout: 10000 }, (res) => {
      const chunks = [];
      res.on('data', chunk => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () => {
        if (res.statusCode !== expected) return reject(Error(path + ' : HTTP ' + res.statusCode));
        resolve(Buffer.concat(chunks));
      });
    });
    req.on('timeout', () => req.destroy(Error('Délai dépassé')));
    req.on('error', reject);
  });
}

const redirect = await fetch('http://127.0.0.1:8080/', {redirect:'manual'});
assert.equal(redirect.status, 308);
assert.equal(redirect.headers.get('location'), 'https://localhost:8443/');
for (const path of ['/', '/admin', '/journal', '/securite', '/politiques', '/qemwork.jpeg']) {
  await check(path);
}
assert.equal(JSON.parse(await check('/api/health')).status, 'ok');
assert.equal(JSON.parse(await check('/api/session')).payments.enabled, false);
assert.ok(Array.isArray(JSON.parse(await check('/api/gallery'))));
await check('/api/admin', 401);
await check('/.env', 404);
console.log('OK : redirection, certificat TLS, pages, API, accès privés et paiements désactivés.');

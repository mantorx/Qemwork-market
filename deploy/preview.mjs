// Prévisualisation Windows sans modifier les autorités de confiance du poste.
// La clé publique admise dans ce profil jetable provient du certificat vérifié
// contre la CA du conteneur local. Aucune exception générale aux erreurs TLS.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { get } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const browser = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]
  .filter(Boolean)
  .flatMap(root => ['Microsoft/Edge/Application/msedge.exe', 'Google/Chrome/Application/chrome.exe']
    .map(exe => join(root, exe))).find(existsSync);
if (!browser) throw Error('Edge ou Chrome requis pour cette prévisualisation Windows.');
const ca = execFileSync('docker', [
  'compose', 'exec', '-T', 'proxy', 'cat', '/data/caddy/pki/authorities/local/root.crt',
], { cwd: fileURLToPath(new URL('../', import.meta.url)) });
const origin = 'https://localhost:8443';
get(origin + '/api/health', { ca, family: 4 }, response => {
  const key = response.socket.getPeerX509Certificate().publicKey;
  response.resume();
  if (response.statusCode !== 200) throw Error('Préproduction indisponible.');
  const pin = createHash('sha256').update(key.export({ type: 'spki', format: 'der' })).digest('base64');
  const profile = mkdtempSync(join(tmpdir(), 'qem-preview-'));
  const child = spawn(browser, [
    '--user-data-dir=' + profile, '--no-first-run', '--no-default-browser-check',
    '--ignore-certificate-errors-spki-list=' + pin, '--app=' + origin,
  ], { stdio: 'ignore' });
  child.once('close', () => {
    // Supprimer uniquement le profil créé par ce lancement, jamais le profil habituel.
    rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  });
});

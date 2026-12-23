// Initialisation locale uniquement. Aucun secret affiché, embarqué ou importé du poste.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync, chownSync } from 'node:fs';

function provision(path, uid, value = randomBytes(32).toString('hex')) {
  if (!existsSync(path)) writeFileSync(path, value, { flag: 'wx', mode: 0o400 });
  chownSync(path, uid, uid);
  const saved = readFileSync(path, 'utf8');
  if (!/^[a-f0-9]{64}$/.test(saved)) throw Error('Configuration privée invalide');
  return saved;
}
// UID des utilisateurs postgres (Debian) et node des deux images.
provision('/run/db-private/owner', 999);
const password = provision('/run/db-private/web', 999);
if (provision('/run/web-private/web', 1000, password) !== password)
  throw Error('Volumes de préproduction incohérents');
provision('/run/web-private/data', 1000);

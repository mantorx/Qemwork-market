import { readFileSync } from 'node:fs';
// Le conteneur web ne peut pas lire le secret du propriétaire PostgreSQL.
const password = readFileSync('/run/web-private/web', 'utf8');
process.env.DATA_KEY = readFileSync('/run/web-private/data', 'utf8');
process.env.DATABASE_URL = 'postgresql://qem_web_v1:' + password + '@db:5432/qem_preprod';
await import('../backend/src/server.js');

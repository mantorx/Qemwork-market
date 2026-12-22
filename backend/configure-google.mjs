// Utilitaire local uniquement : aucune route HTTP ne reçoit les secrets.
import { readFile, writeFile, rename, unlink } from 'node:fs/promises';
import { parseEnv } from 'node:util';
import { randomUUID } from 'node:crypto';
import nodemailer from 'nodemailer';

const file = new URL('../.env', import.meta.url);
const keys = ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GMAIL_USER', 'GMAIL_APP_PASSWORD'];
function merge(source, values) {
  const lines = source
    .split(/\r?\n/)
    .filter(
      (line) => !keys.some((key) => new RegExp('^\\s*(?:export\\s+)?' + key + '\\s*=').test(line)),
    );
  const result = [...lines, ...keys.map((k) => k + '=' + values[k]), ''].join('\n');
  const parsed = parseEnv(result);
  for (const [k, v] of Object.entries({ ...parseEnv(source), ...values }))
    if (parsed[k] !== v) throw Error();
  return result;
}

async function configure() {
  if (process.argv.includes('--check')) {
    // Test de conservation des paramètres, sans accès au fichier privé ni au réseau.
    const values = Object.fromEntries(keys.map((k) => [k, randomUUID()]));
    const result = merge('PORT=3100\nGMAIL_USER=\n', values);
    if (parseEnv(result).PORT !== '3100' || result.split('GMAIL_USER=').length !== 2) throw Error();
    return;
  }
  let input = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) input += chunk;
  const data = JSON.parse(input);
  const values = Object.fromEntries(keys.map((k) => [k, data[k].trim()]));
  values.GMAIL_APP_PASSWORD = values.GMAIL_APP_PASSWORD.replace(/ /g, '');
  if (
    !/^[\w-]+\.apps\.googleusercontent\.com$/.test(values.GOOGLE_CLIENT_ID) ||
    !/^[\w-]{12,}$/.test(values.GOOGLE_CLIENT_SECRET) ||
    !/^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(values.GMAIL_USER) ||
    !/^[a-zA-Z0-9]{16}$/.test(values.GMAIL_APP_PASSWORD)
  )
    return 2;
  const source = await readFile(file, 'utf8');
  const result = merge(source, values);
  const smtp = nodemailer.createTransport({
    service: 'gmail',
    secure: true,
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
    auth: { user: values.GMAIL_USER, pass: values.GMAIL_APP_PASSWORD },
  });
  try {
    await smtp.verify();
  } catch {
    return 3;
  } finally {
    smtp.close();
  }
  // Écrire sur le même volume, sans écraser une édition concurrente détectée.
  const tmp = new URL('../.env.' + randomUUID() + '.private', import.meta.url);
  await writeFile(tmp, result, { flag: 'wx', mode: 0o600 });
  try {
    if (source !== (await readFile(file, 'utf8'))) throw Error();
    await rename(tmp, file);
  } finally {
    await unlink(tmp).catch(() => {});
  }
}
try {
  process.exitCode = (await configure()) ?? 0;
} catch {
  process.exitCode = 1;
}

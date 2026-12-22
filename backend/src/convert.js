// Ce module s’exécute dans le worker, pas dans la requête HTTP principale.
import { parentPort, workerData } from 'node:worker_threads';
import { promisify } from 'node:util';
// OWASP A03 : les parseurs de documents sont des dépendances critiques. Versions fixées par package-lock.json ; mises à jour à tester.
import yauzl from 'yauzl';
import sharp from 'sharp';
function check(ok) {
  if (!ok) throw Error('Document invalide');
}
// Lire le XML du document sans extraire l’archive sur disque ni exécuter de macro.
async function word(buffer) {
  const zip = await promisify(yauzl.fromBuffer)(buffer, { lazyEntries: true });
  check(zip.entryCount <= 500);
  let xml;
  try {
    for await (const entry of zip.eachEntry()) {
      if (entry.fileName !== 'word/document.xml') continue;
      check(!xml && entry.uncompressedSize <= 3000000);
      const stream = await promisify(zip.openReadStream.bind(zip))(entry);
      // Borner aussi les octets décompressés, pas uniquement la taille annoncée par l’archive.
      const chunks = [];
      let n = 0;
      for await (const chunk of stream) {
        n += chunk.length;
        check(n <= 3000000);
        chunks.push(chunk);
      }
      xml = Buffer.concat(chunks).toString('utf8');
    }
  } finally {
    zip.close();
  }
  check(xml?.includes('<w:document') && !xml.includes('<!DOCTYPE'));
  return xml
    .replaceAll('</w:p>', '\n')
    .replace(/<[^<>]*>/g, '')
    .replaceAll('&amp;', '&');
}
// Lire seulement le texte des pages, sans afficher le PDF dans le navigateur.
async function pdf(buffer) {
  check(buffer.subarray(0, 5).toString() === '%PDF-');
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // Désactiver l’évaluation de code et limiter le nombre de pages traitées.
  const task = getDocument({
    data: new Uint8Array(buffer),
    isEvalSupported: false,
    useSystemFonts: false,
    disableFontFace: true,
    verbosity: 0,
  });
  try {
    const doc = await task.promise;
    check(doc.numPages <= 20);
    let result = '';
    for (let i = 1; i <= doc.numPages; i++) {
      const page = await doc.getPage(i);
      const text = await page.getTextContent();
      result += text.items.map((item) => item.str).join(' ') + '\n';
      check(result.length <= 60000);
    }
    return result;
  } finally {
    await task.destroy();
  }
}
// OWASP A08 : contrôler le format réel puis conserver la représentation convertie, pas le fichier original.
const result = [];
for (const { type, data } of workerData) {
  const buffer = Buffer.from(data, 'base64');
  check(buffer.length <= 2000000);
  if (type === 'jpeg' || type === 'png') {
    const img = sharp(buffer, { limitInputPixels: 16000000, failOn: 'warning' });
    check((await img.metadata()).format === type);
    const bytes = await img
      .rotate()
      .resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
    result.push({ format: 'webp', data: bytes.toString('base64') });
  } else {
    const content = (type === 'pdf' ? await pdf(buffer) : await word(buffer)).trim();
    check(content.length > 0 && content.length <= 60000);
    result.push({ format: 'txt', data: Buffer.from(content).toString('base64') });
  }
}
// Ne restituer les pièces qu’après validation de tout le lot.
parentPort.postMessage(result);

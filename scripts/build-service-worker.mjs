import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';

const dist = new URL('../dist/', import.meta.url);
const template = await readFile(new URL('../src/service-worker.js', import.meta.url), 'utf8');
const assets = await readdir(new URL('assets/', dist), { withFileTypes: true });
const files = [
  'index.html',
  'manifest.webmanifest',
  'quicklook-icon.png',
  'quicklook-icon-192.png',
  'quicklook-apple-icon.png',
  ...assets.filter(entry => entry.isFile()).map(entry => `assets/${entry.name}`).sort(),
];

const revision = createHash('sha256').update(template);
for (const file of files) {
  revision.update(file).update(await readFile(new URL(file, dist)));
}

const worker = template
  .replace('__QUICKLOOK_REVISION__', revision.digest('hex').slice(0, 20))
  .replace('__QUICKLOOK_FILES__', JSON.stringify(files.map(file => `/${file}`)));
await writeFile(new URL('service-worker.js', dist), worker);

import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { extname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = new URL('../dist/', import.meta.url);
const directory = fileURLToPath(dist);
const types = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
};
const paths = (await readdir(dist, { recursive: true, withFileTypes: true }))
  .filter(entry => entry.isFile())
  .map(entry => relative(directory, resolve(entry.parentPath, entry.name)).split(sep).join('/'))
  .filter(path => !path.startsWith('server/') && Object.hasOwn(types, extname(path)))
  .sort();
const files = Object.fromEntries(await Promise.all(paths.map(async path => {
  const bytes = await readFile(resolve(directory, path));
  return [`/${path}`, [types[extname(path)], bytes.toString('base64')]];
})));
const handler = await readFile(new URL('../server/site-worker.js', import.meta.url), 'utf8');
await mkdir(new URL('server/', dist), { recursive: true });
await writeFile(new URL('server/index.js', dist), `const files = ${JSON.stringify(files)};\n${handler}`);

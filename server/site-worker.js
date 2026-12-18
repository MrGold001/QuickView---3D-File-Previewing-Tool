// The build supplies the static app's file map.
const crashKinds = new Set(['javascript-error', 'promise-rejection', 'webgl-context-lost', 'webgl-unavailable']);
const assetName = /^[a-zA-Z0-9_-]{1,90}\.js$/;
const allowedFields = new Set(['kind', 'build', 'source', 'line', 'column']);
const maxReportBytes = 1024;
const empty = status => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });

function assetBytes(encoded) {
  if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(encoded);
  const decoded = atob(encoded);
  const bytes = new Uint8Array(decoded.length);
  for (let index = 0; index < decoded.length; index += 1) bytes[index] = decoded.charCodeAt(index);
  return bytes;
}

async function readReport(request) {
  if (!request.body || Number(request.headers.get('Content-Length')) > maxReportBytes) return null;
  const reader = request.body.getReader();
  const bytes = new Uint8Array(maxReportBytes);
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return JSON.parse(new TextDecoder().decode(bytes.subarray(0, length)));
      if (length + value.length > maxReportBytes) {
        await reader.cancel();
        return null;
      }
      bytes.set(value, length);
      length += value.length;
    }
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

async function acceptCrash(request, url) {
  if (request.method !== 'POST') return empty(405);
  if (request.headers.get('Origin') !== url.origin) return empty(403);
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json') return empty(415);
  const data = await readReport(request);
  if (!data || !crashKinds.has(data.kind) ||
      typeof data.build !== 'string' || !data.build.startsWith('index-') ||
      !assetName.test(data.build) || !Object.hasOwn(files, `/assets/${data.build}`) ||
      Object.keys(data).some(key => !allowedFields.has(key))) return empty(400);

  const report = { kind: data.kind, build: data.build };
  if (data.source !== undefined) {
    if (typeof data.source !== 'string' || !assetName.test(data.source) || !Object.hasOwn(files, `/assets/${data.source}`)) return empty(400);
    report.source = data.source;
  }
  for (const key of ['line', 'column']) {
    if (data[key] === undefined) continue;
    if (!report.source || !Number.isSafeInteger(data[key]) || data[key] < 1 || data[key] > 10_000_000) return empty(400);
    report[key] = data[key];
  }

  // The Site owner can read these through the private Worker logs.
  console.error(`QuickLook crash ${JSON.stringify(report)}`);
  return empty(204);
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === '/api/crashes') return acceptCrash(request, url);
    if (request.method !== 'GET' && request.method !== 'HEAD') return empty(405);
    const path = url.pathname === '/' ? '/index.html' : url.pathname;
    if (!Object.hasOwn(files, path)) return empty(404);
    const [type, asset] = files[path];
    const body = request.method === 'HEAD' ? null : assetBytes(asset);
    return new Response(body, {
      headers: {
        'Content-Type': type,
        'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  },
};

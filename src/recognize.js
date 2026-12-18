export const supportedFormats = ['stl', '3mf', 'obj', 'glb', 'gltf'];
const recognized = new WeakMap();
const decoder = new TextDecoder();

export function modelFormat(file) {
  const name = typeof file === 'string' ? file : file.name;
  return name.match(/\.([^./\\]+)$/)?.[1]?.toLowerCase() ?? '';
}

export function recognizeModel(file) {
  if (!recognized.has(file)) recognized.set(file, sniff(file));
  return recognized.get(file);
}

async function sniff(file) {
  const sample = await file.slice(0, 64 * 1024).arrayBuffer();
  const view = new DataView(sample);
  const extension = modelFormat(file);
  if (view.byteLength >= 12 && view.getUint32(0, true) === 0x46546c67) return 'glb';
  if (view.byteLength >= 4 && view.getUint32(0, true) === 0x04034b50) {
    if (await has3mfDirectory(file)) return '3mf';
  }
  if (view.byteLength >= 84 && 84 + 50 * view.getUint32(80, true) === file.size) return 'stl';
  const text = decoder.decode(sample).trimStart();
  if (/^solid(?:\s|$)/i.test(text) && /\bfacet\s+normal\b/i.test(text)) return 'stl';
  if (/^\{/.test(text) && /"asset"\s*:\s*\{/.test(text) && /"version"\s*:\s*"2(?:\.\d+)?"/.test(text)) return 'gltf';
  if (/^\s*v\s+[+\-.\d]/m.test(text) && (/^\s*f\s+[-\d]/m.test(text) || !supportedFormats.includes(extension))) return 'obj';
  return supportedFormats.includes(extension) ? extension : '';
}

async function has3mfDirectory(file) {
  const tail = new DataView(await file.slice(Math.max(0, file.size - 65557)).arrayBuffer());
  for (let cursor = tail.byteLength - 22; cursor >= 0; cursor -= 1) {
    if (tail.getUint32(cursor, true) !== 0x06054b50 || cursor + 22 + tail.getUint16(cursor + 20, true) !== tail.byteLength) continue;
    const bytes = tail.getUint32(cursor + 12, true);
    const offset = tail.getUint32(cursor + 16, true);
    if (bytes > 8 * 1024 ** 2 || bytes + offset > file.size) return false;
    const directory = new DataView(await file.slice(offset, offset + bytes).arrayBuffer());
    let model = false;
    let relationships = false;
    for (let entry = 0; entry + 46 <= directory.byteLength;) {
      if (directory.getUint32(entry, true) !== 0x02014b50) return false;
      const length = directory.getUint16(entry + 28, true);
      if (entry + 46 + length > directory.byteLength) return false;
      const name = decoder.decode(new Uint8Array(directory.buffer, entry + 46, length));
      model ||= /\.model$/i.test(name);
      relationships ||= name === '_rels/.rels';
      if (model && relationships) return true;
      entry += 46 + length + directory.getUint16(entry + 30, true) + directory.getUint16(entry + 32, true);
    }
    return false;
  }
  return false;
}

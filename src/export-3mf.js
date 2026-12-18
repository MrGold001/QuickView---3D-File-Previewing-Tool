import { Vector3 } from 'three';
import { strToU8, zip } from 'three/addons/libs/fflate.module.js';
import { meshInstances, triangleMeshes } from './geometry.js';

const core = 'http://schemas.microsoft.com/3dmanufacturing/core/2015/02';
const relationship = 'http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel';
const xml = '<?xml version="1.0" encoding="UTF-8"?>';
const maxTriangles = 1_000_000;

export async function exportThreeMf(object, { membership, selectedPart, offsets, signal } = {}) {
  signal?.throwIfAborted();
  const meshes = triangleMeshes(object);
  const faces = meshes.reduce((sum, entry) => sum + entry.count / 3 * entry.instances, 0);
  if (membership && faces !== membership.length) throw new Error('The model changed after its components were identified.');
  const count = selectedPart == null ? faces : membership.reduce((sum, part) => sum + Number(part === selectedPart), 0);
  if (!count) throw new Error('This model has no triangle surfaces to export.');
  if (count > maxTriangles) throw new Error('3MF export supports up to one million triangles. Use transformed STL for larger models.');
  const parts = [];
  const point = new Vector3();
  const components = new Map();
  const makePart = () => ({ vertices: [], triangles: [], vertexIds: new Map() });
  let face = 0;
  for (const entry of meshes) {
    const { index, start, count } = entry;
    for (const { mesh, matrix, mirrored } of meshInstances(entry)) {
      const batch = membership ? null : makePart();
      const cornerOrder = mirrored ? [0, 2, 1] : [0, 1, 2];
      for (let corner = start; corner < start + count; corner += 3, face += 1) {
        if (face && face % 16384 === 0) {
          await new Promise(resolve => setTimeout(resolve, 0));
          signal?.throwIfAborted();
        }
        const part = membership?.[face];
        if (part < 0 || selectedPart != null && part !== selectedPart) continue;
        if (!batch && !components.has(part)) components.set(part, makePart());
        const { vertices, triangles, vertexIds } = batch ?? components.get(part);
        const shift = offsets?.[part];
        const ids = cornerOrder.map(offset => {
          const sourceIndex = index ? index.getX(corner + offset) : corner + offset;
          mesh.getVertexPosition(sourceIndex, point).applyMatrix4(matrix);
          if (shift) for (let axis = 0; axis < 3; axis += 1) {
            point.setComponent(axis, point.getComponent(axis) + shift[axis]);
          }
          const { x, y, z } = point;
          if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
            throw new Error('The model contains coordinates that cannot be exported.');
          }
          const coordinate = `${x} ${y} ${z}`;
          if (!vertexIds.has(coordinate)) {
            vertexIds.set(coordinate, vertices.length);
            vertices.push(`<vertex x="${x}" y="${y}" z="${z}"/>`);
          }
          return vertexIds.get(coordinate);
        });
        if (new Set(ids).size < 3) continue;
        triangles.push(`<triangle v1="${ids[0]}" v2="${ids[1]}" v3="${ids[2]}"/>`);
      }
      if (batch) addPart(batch);
    }
  }
  for (const part of components.values()) addPart(part);
  if (!parts.length) throw new Error('The model has no non-degenerate triangles to export.');

  function addPart({ vertices, triangles }) {
    if (triangles.length) parts.push(`<object id="${parts.length + 1}" type="model"><mesh><vertices>${vertices.join('')}</vertices><triangles>${triangles.join('')}</triangles></mesh></object>`);
  }
  const resources = {
    '[Content_Types].xml': strToU8(`${xml}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`),
    '_rels/.rels': strToU8(`${xml}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="${relationship}"/></Relationships>`),
    '3D/3dmodel.model': strToU8(`${xml}<model unit="millimeter" xml:lang="en-US" xmlns="${core}"><resources>${parts.join('')}</resources><build>${parts.map((_, index) => `<item objectid="${index + 1}"/>`).join('')}</build></model>`),
  };
  signal?.throwIfAborted();
  return new Promise((resolve, reject) => {
    let stop;
    function abort() {
      stop?.();
      reject(signal.reason);
    }
    signal?.addEventListener('abort', abort, { once: true });
    stop = zip(resources, { level: 4 }, (error, data) => {
      signal?.removeEventListener('abort', abort);
      if (error) reject(error);
      else resolve(data);
    });
  });
}

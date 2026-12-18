import { Matrix3, Vector3 } from 'three';
import { forEachMeshInstance, triangleMeshes } from './geometry.js';

const HEADER_BYTES = 84;
const FACE_BYTES = 50;

function roundVertex(source, matrix, target) {
  target.copy(source).applyMatrix4(matrix);
  target.set(Math.fround(target.x), Math.fround(target.y), Math.fround(target.z));
  if (!Number.isFinite(target.x) || !Number.isFinite(target.y) || !Number.isFinite(target.z)) {
    throw new Error('Some model coordinates cannot be represented in a binary STL.');
  }
}

function hasSurfaceArea(a, b, c, linear, firstEdge, secondEdge) {
  firstEdge.subVectors(b, a).applyMatrix3(linear);
  secondEdge.subVectors(c, a).applyMatrix3(linear);
  const scale = Math.max(
    Math.abs(firstEdge.x), Math.abs(firstEdge.y), Math.abs(firstEdge.z),
    Math.abs(secondEdge.x), Math.abs(secondEdge.y), Math.abs(secondEdge.z)
  );
  if (!(scale > 0) || !Number.isFinite(scale)) return false;
  firstEdge.set(firstEdge.x / scale, firstEdge.y / scale, firstEdge.z / scale);
  secondEdge.set(secondEdge.x / scale, secondEdge.y / scale, secondEdge.z / scale);
  return firstEdge.cross(secondEdge).lengthSq() > (Number.EPSILON * 8) ** 2;
}

function writeVector(output, offset, vector) {
  output.setFloat32(offset, vector.x, true);
  output.setFloat32(offset + 4, vector.y, true);
  output.setFloat32(offset + 8, vector.z, true);
}

export function exportBinaryStl(object) {
  const meshes = object ? triangleMeshes(object) : [];
  const triangles = meshes.reduce((count, entry) => count + entry.count / 3 * entry.instances, 0);
  if (!triangles) throw new Error('This model has no visible triangle surfaces to export.');

  let buffer;
  try {
    if (triangles > 0xffffffff) throw new RangeError();
    buffer = new ArrayBuffer(HEADER_BYTES + triangles * FACE_BYTES);
  } catch {
    throw new Error('This model is too large to export as a single binary STL.');
  }

  new Uint8Array(buffer).set(new TextEncoder().encode('QuickLook transformed model, millimeters'));
  const output = new DataView(buffer);
  output.setUint32(80, triangles, true);

  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const normal = new Vector3();
  const edge = new Vector3();
  const sourceA = new Vector3();
  const sourceB = new Vector3();
  const sourceC = new Vector3();
  const sourceEdge = new Vector3();
  const linear = new Matrix3();
  let offset = HEADER_BYTES;

  for (const entry of meshes) {
    const { index, start, count } = entry;
    forEachMeshInstance(entry, (mesh, matrix, flip) => {
      linear.setFromMatrix4(matrix);
      const second = flip ? 2 : 1;
      const third = flip ? 1 : 2;
      for (let corner = start; corner < start + count; corner += 3) {
        mesh.getVertexPosition(index ? index.getX(corner) : corner, sourceA);
        mesh.getVertexPosition(index ? index.getX(corner + second) : corner + second, sourceB);
        mesh.getVertexPosition(index ? index.getX(corner + third) : corner + third, sourceC);
        roundVertex(sourceA, matrix, a);
        roundVertex(sourceB, matrix, b);
        roundVertex(sourceC, matrix, c);
        normal.subVectors(b, a).cross(edge.subVectors(c, a)).normalize();
        if (normal.lengthSq() === 0 && hasSurfaceArea(sourceA, sourceB, sourceC, linear, edge, sourceEdge)) {
          throw new Error('Some triangles are too small at their current position for binary STL. Try a transformed 3MF to preserve their detail.');
        }
        writeVector(output, offset, normal);
        writeVector(output, offset + 12, a);
        writeVector(output, offset + 24, b);
        writeVector(output, offset + 36, c);
        offset += FACE_BYTES;
      }
    });
  }

  return buffer;
}

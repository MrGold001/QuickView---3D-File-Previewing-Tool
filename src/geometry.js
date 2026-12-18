import { Box3, Matrix4, Mesh, Vector3 } from 'three';

const ANALYSIS_BYTE_LIMIT = 256 * 1024 ** 2;
const ANALYSIS_SIZE_ERROR = 'This model is too large to complete the geometry checks.';

export function triangleMeshes(model) {
  model.parent?.updateWorldMatrix(true, false);
  model.updateMatrixWorld(true);
  const parentInverse = new Matrix4();
  if (model.parent) parentInverse.copy(model.parent.matrixWorld).invert();

  const meshes = [];
  model.traverseVisible(mesh => {
    const geometry = mesh.geometry;
    if (!mesh.isMesh || !geometry?.attributes.position || mesh.count === 0) return;

    const { index, drawRange } = geometry;
    const size = index?.count ?? geometry.attributes.position.count;
    const start = Math.min(size, Math.max(0, Math.trunc(drawRange.start)));
    const count = Math.floor(Math.min(size - start, drawRange.count) / 3) * 3;
    if (count > 0) {
      const matrix = new Matrix4().multiplyMatrices(parentInverse, mesh.matrixWorld);
      meshes.push({ mesh, index, matrix, start, count, instances: mesh.isInstancedMesh ? mesh.count : 1 });
    }
  });
  return meshes;
}

export function* meshInstances(entry) {
  const { mesh, matrix, instances } = entry;
  if (!mesh.isInstancedMesh) {
    yield { mesh, matrix, mirrored: matrix.determinant() < 0 };
    return;
  }

  const instanceMatrix = new Matrix4();
  const transform = new Matrix4();
  const morphMesh = mesh.morphTexture ? new Mesh(mesh.geometry, mesh.material) : null;
  for (let instance = 0; instance < instances; instance += 1) {
    mesh.getMatrixAt(instance, instanceMatrix);
    transform.multiplyMatrices(matrix, instanceMatrix);
    if (morphMesh) mesh.getMorphAt(instance, morphMesh);
    yield { mesh: morphMesh ?? mesh, matrix: transform, mirrored: transform.determinant() < 0 };
  }
}

export function forEachMeshInstance(entry, visit) {
  for (const { mesh, matrix, mirrored } of meshInstances(entry)) visit(mesh, matrix, mirrored);
}

function referencedIndices(entry) {
  const { mesh, index, start, count } = entry;
  const vertexCount = mesh.geometry.attributes.position.count;
  const seen = new Uint8Array(vertexCount);
  const vertices = new Uint32Array(Math.min(count, vertexCount));
  let length = 0;
  for (let corner = start; corner < start + count; corner += 1) {
    const vertex = index.getX(corner);
    if (!Number.isInteger(vertex) || vertex < 0 || vertex >= vertexCount) {
      throw new Error('Some triangles reference vertices missing from the mesh.');
    }
    if (seen[vertex]) continue;
    seen[vertex] = 1;
    vertices[length] = vertex;
    length += 1;
  }
  return vertices.subarray(0, length);
}

export function triangleBounds(entries, target = new Box3(), frame) {
  target.makeEmpty();
  const point = new Vector3();
  const combined = new Matrix4();
  for (const entry of entries) {
    const { index, start, count } = entry;
    const vertices = index ? (entry.boundsIndices ??= referencedIndices(entry)) : null;
    forEachMeshInstance(entry, (mesh, matrix) => {
      const transform = frame ? combined.multiplyMatrices(frame, matrix) : matrix;
      const { position } = mesh.geometry.attributes;
      const deformed = mesh.isSkinnedMesh || mesh.morphTargetInfluences?.some(Boolean);
      const length = vertices?.length ?? count;
      for (let offset = 0; offset < length; offset += 1) {
        const vertex = vertices ? vertices[offset] : start + offset;
        if (deformed) mesh.getVertexPosition(vertex, point);
        else point.fromBufferAttribute(position, vertex);
        target.expandByPoint(point.applyMatrix4(transform));
      }
    });
  }
  return target;
}

export function getModelBounds(model, target = new Box3()) {
  return triangleBounds(triangleMeshes(model), target);
}

function copyPositions(mesh, start, count) {
  const { position } = mesh.geometry.attributes;
  const deformed = mesh.isSkinnedMesh || mesh.morphTargetInfluences?.some(Boolean);
  if (!deformed && !position.isInterleavedBufferAttribute && !position.normalized &&
      position.itemSize === 3 && position.array instanceof Float32Array) {
    return position.array.slice(start * 3, (start + count) * 3);
  }

  const PositionArray = deformed || position.array instanceof Float64Array ? Float64Array : Float32Array;
  const positions = new PositionArray(count * 3);
  const point = new Vector3();
  for (let offset = 0; offset < count; offset += 1) {
    mesh.getVertexPosition(start + offset, point).toArray(positions, offset * 3);
  }
  return positions;
}

function measureAnalysisInput(entries) {
  let bytes = 0;
  let faces = 0;
  for (const { mesh, index, count, instances } of entries) {
    const position = mesh.geometry.attributes.position;
    const perInstanceShape = mesh.isInstancedMesh && Boolean(mesh.morphTexture);
    const deformed = perInstanceShape || mesh.isSkinnedMesh || mesh.morphTargetInfluences?.some(Boolean);
    const positionBytes = deformed || position.array instanceof Float64Array ? 8 : 4;
    bytes += (index ? position.count : count) * 3 * positionBytes * (perInstanceShape ? instances : 1);
    bytes += index ? count * index.array.BYTES_PER_ELEMENT : 0;
    // Include descriptor and transform records in the transfer estimate. A large
    // instance count can expand a small source file considerably.
    bytes += instances * 192 + (perInstanceShape ? instances : 1) * 128;
    faces += count / 3 * instances;
  }
  if (!Number.isSafeInteger(bytes) || !Number.isSafeInteger(faces) || bytes + faces * 28 > ANALYSIS_BYTE_LIMIT) {
    throw new Error(ANALYSIS_SIZE_ERROR);
  }
  return bytes;
}

function collectMeshes(model) {
  const entries = triangleMeshes(model);
  const inputBytes = measureAnalysisInput(entries);
  const meshes = [];
  const transfers = [];

  for (const entry of entries) {
    const { mesh, index, start, count } = entry;
    const indices = index?.array.slice(start, start + count) ?? null;
    if (indices) transfers.push(indices.buffer);

    function addPositions(shape) {
      const positions = indices
        ? copyPositions(shape, 0, shape.geometry.attributes.position.count)
        : copyPositions(shape, start, count);
      transfers.push(positions.buffer);
      const batch = { positions, indices, start: 0, count, transforms: [] };
      meshes.push(batch);
      return batch;
    }

    // Regular instances share copied vertices. Instance-specific morphs supply
    // separate deformed positions while continuing to share the same index.
    const shared = mesh.isInstancedMesh && mesh.morphTexture ? null : addPositions(mesh);
    forEachMeshInstance(entry, (shape, matrix, flip) => {
      const batch = shared ?? addPositions(shape);
      batch.transforms.push({ matrix: matrix.toArray(), flip });
    });
  }

  return { meshes, transfers, inputBytes };
}

export async function analyzeGeometry(model, { signal, mode, bounds } = {}) {
  signal?.throwIfAborted();
  // Give the preview a turn to paint and let the next file selection cancel
  // before copying its mesh buffers for inspection.
  await new Promise(resolve => setTimeout(resolve, 0));
  signal?.throwIfAborted();
  let data;
  try {
    data = collectMeshes(model);
  } catch (error) {
    if (error instanceof RangeError) throw new Error(ANALYSIS_SIZE_ERROR);
    throw error;
  }
  const { meshes, transfers, inputBytes } = data;
  if (!meshes.length) throw new Error('This file does not contain a visible triangle mesh.');

  return new Promise((resolve, reject) => {
    const surfaceOnly = mode === 'bed-contact' || mode === 'footprint' || mode === 'surface-area';
    const worker = surfaceOnly
      ? new Worker(new URL('./preparation.worker.js', import.meta.url), { type: 'module' })
      : new Worker(new URL('./geometry.worker.js', import.meta.url), { type: 'module' });
    let finished = false;

    function finish(callback, result) {
      if (finished) return;
      finished = true;
      signal?.removeEventListener('abort', abort);
      worker.terminate();
      callback(result);
    }

    function abort() {
      finish(reject, signal.reason);
    }

    worker.onmessage = ({ data }) => {
      if (data.error) finish(reject, new Error(data.error));
      else finish(resolve, data);
    };
    worker.onerror = event => {
      event.preventDefault?.();
      finish(reject, new Error('Geometry checks could not finish for this model.'));
    };
    worker.onmessageerror = () => finish(reject, new Error('The geometry results could not be read.'));
    signal?.addEventListener('abort', abort, { once: true });

    try {
      worker.postMessage({ meshes, inputBytes, byteLimit: ANALYSIS_BYTE_LIMIT, mode, bounds }, transfers);
    } catch (error) {
      finish(reject, error);
    }
  });
}

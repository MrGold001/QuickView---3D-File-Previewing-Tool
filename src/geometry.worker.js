import { inspectRepair } from './repair-faces.js';
import { visitTriangles } from './preparation-geometry.js';

const MAX_WELD_TOLERANCE = 0.00001;
const MAX_HIGHLIGHT_COORDINATES = 8192 * 6;
const CELL_BITS = new Float64Array(1);
const CELL_WORDS = new Uint32Array(CELL_BITS.buffer);

class MemoryBudget {
  constructor(limit) {
    this.available = limit;
  }

  reserve(bytes) {
    if (!Number.isSafeInteger(bytes) || bytes > this.available) throw new RangeError();
    this.available -= bytes;
  }

  release(bytes) {
    this.available += bytes;
  }
}

class InvalidMeshError extends Error {}

function hash(x, y, z = 0) {
  const mixed = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
  const folded = Math.imul(mixed ^ (mixed >>> 16), 0x7feb352d);
  return folded ^ (folded >>> 15);
}

function hashCell(value) {
  if (value >= -0x80000000 && value <= 0x7fffffff) return value;
  // Large cell coordinates can share their low 32 bits. Mix the full double.
  CELL_BITS[0] = value;
  return CELL_WORDS[0] ^ Math.imul(CELL_WORDS[1], 0x9e3779b9);
}

function edgeLengthSquared(positions, a, b) {
  const x = positions[a] - positions[b];
  const y = positions[a + 1] - positions[b + 1];
  const z = positions[a + 2] - positions[b + 2];
  const squared = x * x + y * y + z * z;
  return squared > 0 && Number.isFinite(squared) ? squared : Infinity;
}

function meshScale(meshes) {
  let smallest = Infinity;
  let largest = 0;
  for (const { positions, indices, start, count, transforms } of meshes) {
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    let shortest = Infinity;
    for (let source = start; source < start + count; source += 3) {
      const a = (indices ? indices[source] : source) * 3;
      const b = (indices ? indices[source + 1] : source + 1) * 3;
      const c = (indices ? indices[source + 2] : source + 2) * 3;
      const lowX = Math.min(positions[a], positions[b], positions[c]);
      const lowY = Math.min(positions[a + 1], positions[b + 1], positions[c + 1]);
      const lowZ = Math.min(positions[a + 2], positions[b + 2], positions[c + 2]);
      const highX = Math.max(positions[a], positions[b], positions[c]);
      const highY = Math.max(positions[a + 1], positions[b + 1], positions[c + 1]);
      const highZ = Math.max(positions[a + 2], positions[b + 2], positions[c + 2]);
      if (Number.isFinite(lowX) && Number.isFinite(highX)) {
        minX = Math.min(minX, lowX);
        maxX = Math.max(maxX, highX);
      }
      if (Number.isFinite(lowY) && Number.isFinite(highY)) {
        minY = Math.min(minY, lowY);
        maxY = Math.max(maxY, highY);
      }
      if (Number.isFinite(lowZ) && Number.isFinite(highZ)) {
        minZ = Math.min(minZ, lowZ);
        maxZ = Math.max(maxZ, highZ);
      }
      shortest = Math.min(
        shortest, edgeLengthSquared(positions, a, b), edgeLengthSquared(positions, b, c),
        edgeLengthSquared(positions, c, a)
      );
    }

    const spans = [maxX - minX, maxY - minY, maxZ - minZ];
    const shortestEdge = Math.sqrt(shortest);
    for (const { matrix } of transforms) {
      let minimumScale = Infinity;
      for (let axis = 0; axis < 3; axis += 1) {
        const column = axis * 4;
        const scale = Math.hypot(matrix[column], matrix[column + 1], matrix[column + 2]);
        if (scale > 0) minimumScale = Math.min(minimumScale, scale);
        const span = spans[axis] * scale;
        if (!(span > 0) || !Number.isFinite(span)) continue;
        smallest = Math.min(smallest, span);
        largest = Math.max(largest, span);
      }
      smallest = Math.min(smallest, shortestEdge * minimumScale);
    }
  }
  return { smallest, largest };
}

function tableCapacity(expected) {
  return 2 ** Math.ceil(Math.log2(Math.max(16, expected / 0.72)));
}

class VertexTable {
  constructor(expected, tolerance, budget) {
    const coordinateLength = Math.max(16, expected) * 3;
    const capacity = tableCapacity(expected);
    budget.reserve(coordinateLength * 8 + capacity * 4);
    this.budget = budget;
    this.coordinates = new Float64Array(coordinateLength);
    this.slots = new Uint32Array(capacity);
    this.count = 0;
    this.cellSize = tolerance * 2;
    this.toleranceSquared = tolerance ** 2;
  }

  insert(vertex, cellX, cellY, cellZ) {
    const mask = this.slots.length - 1;
    let slot = hash(hashCell(cellX), hashCell(cellY), hashCell(cellZ)) & mask;
    while (this.slots[slot]) slot = (slot + 1) & mask;
    this.slots[slot] = vertex + 1;
  }

  grow() {
    const oldBytes = this.coordinates.byteLength + this.slots.byteLength;
    this.budget.reserve(oldBytes * 2);
    const expanded = new Float64Array(this.coordinates.length * 2);
    expanded.set(this.coordinates);
    this.coordinates = expanded;

    this.slots = new Uint32Array(this.slots.length * 2);
    for (let vertex = 0; vertex < this.count; vertex += 1) {
      const offset = vertex * 3;
      this.insert(
        vertex,
        Math.floor(expanded[offset] / this.cellSize),
        Math.floor(expanded[offset + 1] / this.cellSize),
        Math.floor(expanded[offset + 2] / this.cellSize)
      );
    }
    this.budget.release(oldBytes);
  }

  lookup(x, y, z, cellX, cellY, cellZ) {
    const mask = this.slots.length - 1;
    let slot = hash(hashCell(cellX), hashCell(cellY), hashCell(cellZ)) & mask;
    while (this.slots[slot]) {
      const vertex = this.slots[slot] - 1;
      const offset = vertex * 3;
      const dx = x - this.coordinates[offset];
      const dy = y - this.coordinates[offset + 1];
      const dz = z - this.coordinates[offset + 2];
      if (dx * dx + dy * dy + dz * dz <= this.toleranceSquared) return vertex;
      slot = (slot + 1) & mask;
    }
    return -1;
  }

  weld(x, y, z) {
    const gridX = x / this.cellSize;
    const gridY = y / this.cellSize;
    const gridZ = z / this.cellSize;
    const cellX = Math.floor(gridX);
    const cellY = Math.floor(gridY);
    const cellZ = Math.floor(gridZ);
    const neighborX = gridX - cellX < 0.5 ? -1 : 1;
    const neighborY = gridY - cellY < 0.5 ? -1 : 1;
    const neighborZ = gridZ - cellZ < 0.5 ? -1 : 1;

    for (let offsetZ = 0; offsetZ < 2; offsetZ += 1) {
      for (let offsetY = 0; offsetY < 2; offsetY += 1) {
        for (let offsetX = 0; offsetX < 2; offsetX += 1) {
          const vertex = this.lookup(
            x, y, z, cellX + offsetX * neighborX, cellY + offsetY * neighborY, cellZ + offsetZ * neighborZ
          );
          if (vertex !== -1) return vertex;
        }
      }
    }

    if (this.count * 3 >= this.coordinates.length || this.count + 1 > this.slots.length * 0.72) {
      this.grow();
    }
    const vertex = this.count;
    const offset = vertex * 3;
    this.coordinates[offset] = x;
    this.coordinates[offset + 1] = y;
    this.coordinates[offset + 2] = z;
    this.insert(vertex, cellX, cellY, cellZ);
    this.count += 1;
    return vertex;
  }
}

function findRoot(components, index) {
  while (components[index] >= 0) {
    const parent = components[index];
    if (components[parent] >= 0) components[index] = components[parent];
    index = parent;
  }
  return index;
}

function union(components, first, second) {
  let firstRoot = findRoot(components, first);
  let secondRoot = findRoot(components, second);
  if (firstRoot === secondRoot) return;
  if (components[firstRoot] > components[secondRoot]) {
    const smallerRoot = firstRoot;
    firstRoot = secondRoot;
    secondRoot = smallerRoot;
  }
  components[firstRoot] += components[secondRoot];
  components[secondRoot] = firstRoot;
}

function nextCorner(corner) {
  return corner % 3 === 2 ? corner - 2 : corner + 1;
}

const EDGE_OPEN = 1;
const EDGE_MANIFOLD = 2;
const EDGE_WINDING = 3;
const EDGE_NON_MANIFOLD = 4;

class EdgeTable {
  constructor(triangleCount, faces, parts, fans, budget) {
    const capacity = tableCapacity(Math.min(1_500_000, triangleCount * 1.5));
    budget.reserve(capacity * 5);
    this.budget = budget;
    this.references = new Uint32Array(capacity);
    this.states = new Uint8Array(capacity);
    this.faces = faces;
    this.parts = parts;
    this.fans = fans;
    this.count = 0;
  }

  lookup(a, b) {
    const mask = this.references.length - 1;
    let slot = hash(Math.min(a, b), Math.max(a, b)) & mask;
    while (this.references[slot]) {
      const corner = this.references[slot] - 1;
      const first = this.faces[corner];
      const second = this.faces[nextCorner(corner)];
      if ((a === first && b === second) || (a === second && b === first)) break;
      slot = (slot + 1) & mask;
    }
    return slot;
  }

  grow() {
    const { references, states } = this;
    const oldBytes = references.byteLength + states.byteLength;
    this.budget.reserve(oldBytes * 2);
    this.references = new Uint32Array(references.length * 2);
    this.states = new Uint8Array(states.length * 2);
    for (let slot = 0; slot < references.length; slot += 1) {
      if (!references[slot]) continue;
      const corner = references[slot] - 1;
      const expandedSlot = this.lookup(this.faces[corner], this.faces[nextCorner(corner)]);
      this.references[expandedSlot] = references[slot];
      this.states[expandedSlot] = states[slot];
    }
    this.budget.release(oldBytes);
  }

  add(corner) {
    const end = nextCorner(corner);
    const a = this.faces[corner];
    const b = this.faces[end];
    let slot = this.lookup(a, b);
    if (!this.references[slot]) {
      if (this.count + 1 > this.references.length * 0.72) {
        this.grow();
        slot = this.lookup(a, b);
      }
      this.references[slot] = corner + 1;
      this.states[slot] = EDGE_OPEN;
      this.count += 1;
      return;
    }

    const first = this.references[slot] - 1;
    const firstEnd = nextCorner(first);
    const sameDirection = this.faces[first] === a;
    this.states[slot] = this.states[slot] !== EDGE_OPEN
      ? EDGE_NON_MANIFOLD
      : sameDirection ? EDGE_WINDING : EDGE_MANIFOLD;
    union(this.parts, Math.floor(first / 3), Math.floor(corner / 3));
    union(this.fans, corner, sameDirection ? first : firstEnd);
    union(this.fans, end, sameDirection ? firstEnd : first);
  }
}

function readVertex(vertices, positions, matrix, index) {
  const offset = index * 3;
  const x = positions[offset];
  const y = positions[offset + 1];
  const z = positions[offset + 2];
  const transformedX = matrix[0] * x + matrix[4] * y + matrix[8] * z + matrix[12];
  const transformedY = matrix[1] * x + matrix[5] * y + matrix[9] * z + matrix[13];
  const transformedZ = matrix[2] * x + matrix[6] * y + matrix[10] * z + matrix[14];
  if (!Number.isFinite(transformedX) || !Number.isFinite(transformedY) || !Number.isFinite(transformedZ)) {
    throw new InvalidMeshError('Some triangles contain invalid vertex coordinates.');
  }
  return vertices.weld(transformedX, transformedY, transformedZ);
}

function degenerate(coordinates, a, b, c) {
  if (a < 0 || b < 0 || c < 0 || a === b || b === c || c === a) return true;
  const first = a * 3;
  const second = b * 3;
  const third = c * 3;
  const deltaABX = coordinates[second] - coordinates[first];
  const deltaABY = coordinates[second + 1] - coordinates[first + 1];
  const deltaABZ = coordinates[second + 2] - coordinates[first + 2];
  const deltaACX = coordinates[third] - coordinates[first];
  const deltaACY = coordinates[third + 1] - coordinates[first + 1];
  const deltaACZ = coordinates[third + 2] - coordinates[first + 2];
  // Normalize before taking the cross product to test collinearity at any scale.
  const scale = Math.max(
    Math.abs(deltaABX), Math.abs(deltaABY), Math.abs(deltaABZ),
    Math.abs(deltaACX), Math.abs(deltaACY), Math.abs(deltaACZ)
  );
  if (!(scale > 0) || !Number.isFinite(scale)) return true;
  const abx = deltaABX / scale;
  const aby = deltaABY / scale;
  const abz = deltaABZ / scale;
  const acx = deltaACX / scale;
  const acy = deltaACY / scale;
  const acz = deltaACZ / scale;
  const crossX = aby * acz - abz * acy;
  const crossY = abz * acx - abx * acz;
  const crossZ = abx * acy - aby * acx;
  return crossX * crossX + crossY * crossY + crossZ * crossZ <= (Number.EPSILON * 8) ** 2;
}

function addLine(lines, coordinates, a, b) {
  if (a < 0 || b < 0 || a === b || lines.length >= MAX_HIGHLIGHT_COORDINATES) return;
  const first = a * 3;
  const second = b * 3;
  lines.push(
    coordinates[first], coordinates[first + 1], coordinates[first + 2],
    coordinates[second], coordinates[second + 1], coordinates[second + 2]
  );
}

function addTriangle(lines, coordinates, a, b, c) {
  addLine(lines, coordinates, a, b);
  addLine(lines, coordinates, b, c);
  addLine(lines, coordinates, c, a);
}

function addPointMarker(lines, coordinates, vertex, radius) {
  if (vertex < 0 || lines.length > MAX_HIGHLIGHT_COORDINATES - 18) return;
  const offset = vertex * 3;
  const x = coordinates[offset];
  const y = coordinates[offset + 1];
  const z = coordinates[offset + 2];
  lines.push(
    x - radius, y, z, x + radius, y, z,
    x, y - radius, z, x, y + radius, z,
    x, y, z - radius, x, y, z + radius
  );
}

function collectEdgeIssues(edges, vertices, highlights) {
  const result = { openEdges: 0, boundaryLoops: 0, nonManifoldEdges: 0, windingErrors: 0 };
  let boundaries;
  let degrees;
  for (let slot = 0; slot < edges.references.length; slot += 1) {
    let issue;
    switch (edges.states[slot]) {
      case EDGE_OPEN: issue = 'openEdges'; break;
      case EDGE_WINDING: issue = 'windingErrors'; break;
      case EDGE_NON_MANIFOLD: issue = 'nonManifoldEdges'; break;
      default: continue;
    }
    result[issue] += 1;
    const corner = edges.references[slot] - 1;
    const a = edges.faces[corner];
    const b = edges.faces[nextCorner(corner)];
    addLine(highlights[issue], vertices.coordinates, a, b);
    if (issue === 'openEdges') {
      boundaries ??= new Int32Array(vertices.count).fill(-1);
      degrees ??= new Uint8Array(vertices.count);
      degrees[a] = Math.min(3, degrees[a] + 1);
      degrees[b] = Math.min(3, degrees[b] + 1);
      union(boundaries, a, b);
    }
  }
  if (!boundaries) return result;

  // An unbranched closed boundary has exactly two open edges at each vertex.
  const branched = new Uint8Array(vertices.count);
  for (let vertex = 0; vertex < vertices.count; vertex += 1) {
    if (degrees[vertex] && degrees[vertex] !== 2) branched[findRoot(boundaries, vertex)] = 1;
  }
  for (let vertex = 0; vertex < vertices.count; vertex += 1) {
    if (degrees[vertex] && boundaries[vertex] < 0 && !branched[vertex]) result.boundaryLoops += 1;
  }
  return result;
}

function collectVertexIssues(faces, fans, vertices, lines) {
  const firstFans = new Int32Array(vertices.count);
  firstFans.fill(-1);
  let nonManifoldVertices = 0;
  for (let start = 0; start < faces.length; start += 3) {
    if (faces[start] < 0) continue;
    for (let corner = start; corner < start + 3; corner += 1) {
      const vertex = faces[corner];
      const first = firstFans[vertex];
      if (first === -2) continue;
      const fan = findRoot(fans, corner);
      if (first === -1) {
        firstFans[vertex] = fan;
      } else if (first !== fan) {
        firstFans[vertex] = -2;
        nonManifoldVertices += 1;
        addTriangle(lines, vertices.coordinates, faces[start], faces[start + 1], faces[start + 2]);
      }
    }
  }
  return nonManifoldVertices;
}

function measureParts(faces, components, coordinates, calculateVolume, disconnectedLines, budget) {
  let parts = 0;
  let largest = -1;
  let largestSize = 0;
  let validTriangles = 0;
  for (let face = 0; face < components.length; face += 1) {
    if (faces[face * 3] < 0 || components[face] >= 0) continue;
    const size = -components[face];
    parts += 1;
    validTriangles += size;
    if (size > largestSize) {
      largest = face;
      largestSize = size;
    }
  }

  if (!parts || (parts === 1 && !calculateVolume)) return { parts, volume: null, componentBounds: null };
  if (calculateVolume) budget.reserve(parts * 48);
  const volumes = new Map();
  const componentBounds = parts > 1 && parts <= 128 ? new Map() : null;
  const stride = Math.max(1, Math.ceil((validTriangles - largestSize) * 18 / MAX_HIGHLIGHT_COORDINATES));
  let disconnected = 0;
  for (let face = 0; face < components.length; face += 1) {
    const start = face * 3;
    const a = faces[start];
    if (a < 0) continue;
    const b = faces[start + 1];
    const c = faces[start + 2];
    const part = findRoot(components, face);
    if (componentBounds) {
      if (!componentBounds.has(part)) componentBounds.set(part, [[Infinity, Infinity, Infinity], [-Infinity, -Infinity, -Infinity]]);
      const [min, max] = componentBounds.get(part);
      for (let axis = 0; axis < 3; axis += 1) {
        min[axis] = Math.min(min[axis], coordinates[a * 3 + axis], coordinates[b * 3 + axis], coordinates[c * 3 + axis]);
        max[axis] = Math.max(max[axis], coordinates[a * 3 + axis], coordinates[b * 3 + axis], coordinates[c * 3 + axis]);
      }
    }

    if (part !== largest) {
      if (disconnected % stride === 0) addTriangle(disconnectedLines, coordinates, a, b, c);
      disconnected += 1;
    }
    if (!calculateVolume) continue;

    // Taking each shell relative to one of its own vertices limits cancellation
    // when the model is far from the origin.
    const origin = faces[part * 3] * 3;
    const ax = coordinates[a * 3] - coordinates[origin];
    const ay = coordinates[a * 3 + 1] - coordinates[origin + 1];
    const az = coordinates[a * 3 + 2] - coordinates[origin + 2];
    const bx = coordinates[b * 3] - coordinates[origin];
    const by = coordinates[b * 3 + 1] - coordinates[origin + 1];
    const bz = coordinates[b * 3 + 2] - coordinates[origin + 2];
    const cx = coordinates[c * 3] - coordinates[origin];
    const cy = coordinates[c * 3 + 1] - coordinates[origin + 1];
    const cz = coordinates[c * 3 + 2] - coordinates[origin + 2];
    const tetrahedron = ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
    volumes.set(part, (volumes.get(part) ?? 0) + tetrahedron / 6);
  }

  let volume = 0;
  for (const signedVolume of volumes.values()) volume += Math.abs(signedVolume);
  return { parts, volume: calculateVolume && Number.isFinite(volume) ? volume : null, componentBounds: componentBounds ? [...componentBounds.values()] : null };
}

function centerHighlights(linesByIssue) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const lines of Object.values(linesByIssue)) {
    for (let offset = 0; offset < lines.length; offset += 3) {
      for (let axis = 0; axis < 3; axis += 1) {
        const coordinate = lines[offset + axis];
        min[axis] = Math.min(min[axis], coordinate);
        max[axis] = Math.max(max[axis], coordinate);
      }
    }
  }
  const highlightOrigin = min.map((value, axis) => Number.isFinite(value) ? value / 2 + max[axis] / 2 : 0);
  const highlights = Object.fromEntries(
    Object.entries(linesByIssue).map(([issue, coordinates]) => [
      issue, Float32Array.from(coordinates, (value, offset) => value - highlightOrigin[offset % 3]),
    ])
  );
  return { highlights, highlightOrigin };
}

function identifyComponents(faces, components, meshes, budget) {
  budget.reserve(components.length * 4);
  const membership = new Int32Array(components.length).fill(-1);
  const ids = new Map();
  const parts = [];
  for (let face = 0; face < components.length; face += 1) {
    if (faces[face * 3] < 0) continue;
    const root = findRoot(components, face);
    if (!ids.has(root)) {
      if (parts.length === 8192) throw new InvalidMeshError('Part tools support up to 8,192 connected components.');
      ids.set(root, parts.length);
      parts.push({ triangles: 0, min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] });
    }
    const index = ids.get(root);
    membership[face] = index;
    const part = parts[index];
    part.triangles += 1;
  }
  let face = 0;
  visitTriangles(meshes, (a, b, c) => {
    const part = parts[membership[face++]];
    if (!part) return;
    for (let axis = 0; axis < 3; axis += 1) {
      part.min[axis] = Math.min(part.min[axis], a[axis], b[axis], c[axis]);
      part.max[axis] = Math.max(part.max[axis], a[axis], b[axis], c[axis]);
    }
  });
  return { membership, parts, degenerateFaces: components.length - parts.reduce((sum, part) => sum + part.triangles, 0) };
}

function inspectMeshes({ meshes, inputBytes, byteLimit, mode }) {
  const triangles = meshes.reduce((total, mesh) => total + mesh.count / 3 * mesh.transforms.length, 0);
  const budget = new MemoryBudget(byteLimit);
  // Count transferred buffers, face topology, and the bounded highlight arrays.
  budget.reserve(inputBytes + triangles * 28 + 4 * 1024 ** 2);
  const faces = new Int32Array(triangles * 3);
  const components = new Int32Array(triangles).fill(-1);
  const fans = new Int32Array(faces.length).fill(-1);
  const { smallest, largest } = meshScale(meshes);
  // The same mesh can arrive in millimeters, meters, or unitless coordinates.
  // Keep the weld distance proportional to its smallest nonzero extent.
  const tolerance = Math.max(1e-150, Math.min(MAX_WELD_TOLERANCE, smallest * 1e-7));
  const vertices = new VertexTable(Math.min(500_000, Math.ceil(triangles / 2)), tolerance, budget);
  const markerRadius = largest * 0.0035 || MAX_WELD_TOLERANCE;
  const edges = new EdgeTable(triangles, faces, components, fans, budget);
  const highlights = {
    openEdges: [],
    nonManifoldEdges: [],
    degenerateFaces: [],
    windingErrors: [],
    disconnectedParts: [],
  };
  let degenerateFaces = 0;
  let corner = 0;

  for (const { positions, indices, start, count, transforms } of meshes) {
    const cacheBytes = indices ? positions.length / 3 * 4 : 0;
    budget.reserve(cacheBytes);
    const cachedVertices = indices ? new Int32Array(positions.length / 3) : null;
    for (const { matrix, flip } of transforms) {
      cachedVertices?.fill(-2);
      function vertexAt(source) {
        if (!cachedVertices) return readVertex(vertices, positions, matrix, source);
        const index = indices[source];
        if (!Number.isInteger(index) || index < 0 || index >= cachedVertices.length) {
          throw new InvalidMeshError('Some triangles reference vertices missing from the mesh.');
        }
        if (cachedVertices[index] === -2) {
          cachedVertices[index] = readVertex(vertices, positions, matrix, index);
        }
        return cachedVertices[index];
      }

      for (let source = start; source < start + count; source += 3) {
        const a = vertexAt(source);
        const b = vertexAt(source + (flip ? 2 : 1));
        const c = vertexAt(source + (flip ? 1 : 2));
        if (degenerate(vertices.coordinates, a, b, c)) {
          faces[corner] = -1;
          degenerateFaces += 1;
          if (a === b && b === c) addPointMarker(highlights.degenerateFaces, vertices.coordinates, a, markerRadius);
          else addTriangle(highlights.degenerateFaces, vertices.coordinates, a, b, c);
        } else {
          faces[corner] = a;
          faces[corner + 1] = b;
          faces[corner + 2] = c;
          edges.add(corner);
          edges.add(corner + 1);
          edges.add(corner + 2);
        }
        corner += 3;
      }
    }
    budget.release(cacheBytes);
  }

  if (mode === 'parts') return identifyComponents(faces, components, meshes, budget);

  const issueScratchBytes = vertices.count * 10;
  budget.reserve(issueScratchBytes);
  const edgeIssues = collectEdgeIssues(edges, vertices, highlights);
  const nonManifoldVertices = collectVertexIssues(faces, fans, vertices, highlights.nonManifoldEdges);
  budget.release(issueScratchBytes);
  const watertight = triangles > 0 && !degenerateFaces && !nonManifoldVertices &&
    !edgeIssues.openEdges && !edgeIssues.nonManifoldEdges && !edgeIssues.windingErrors;
  const { parts, volume, componentBounds } = measureParts(
    faces, components, vertices.coordinates, watertight, highlights.disconnectedParts, budget
  );

  return {
    triangles,
    vertices: vertices.count,
    parts,
    ...edgeIssues,
    nonManifoldVertices,
    degenerateFaces,
    watertight,
    volume,
    componentBounds,
    ...centerHighlights(highlights),
  };
}

self.onmessage = ({ data }) => {
  try {
    if (data.mode === 'repair') {
      const result = inspectRepair(data.meshes);
      self.postMessage(result, result.masks.map(mask => mask.buffer));
      return;
    }
    const results = inspectMeshes(data);
    const transfers = results.membership ? [results.membership.buffer]
      : Object.values(results.highlights).map(lines => lines.buffer);
    self.postMessage(results, transfers);
  } catch (error) {
    let message = 'Geometry checks could not finish for this model.';
    if (error instanceof RangeError) message = 'This model is too large to complete the geometry checks.';
    if (error instanceof InvalidMeshError) message = error.message;
    self.postMessage({ error: message });
  }
};

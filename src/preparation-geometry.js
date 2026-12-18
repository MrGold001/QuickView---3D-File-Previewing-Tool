// Coordinates in this module are physical print coordinates, in millimeters.
export function visitTriangles(meshes, visit) {
  const points = [new Float64Array(3), new Float64Array(3), new Float64Array(3)];
  for (const { positions, indices, start, count, transforms } of meshes) {
    for (const { matrix, flip } of transforms) {
      const cornerOrder = flip ? [0, 2, 1] : [0, 1, 2];
      for (let source = start; source < start + count; source += 3) {
        for (let corner = 0; corner < 3; corner += 1) {
          const index = source + cornerOrder[corner];
          const offset = (indices ? indices[index] : index) * 3;
          const x = positions[offset];
          const y = positions[offset + 1];
          const z = positions[offset + 2];
          for (let axis = 0; axis < 3; axis += 1) {
            points[corner][axis] = matrix[axis] * x + matrix[axis + 4] * y + matrix[axis + 8] * z + matrix[axis + 12];
          }
        }
        visit(...points);
      }
    }
  }
}

function projectedUnion(bounds, triangles) {
  const [minX, minY] = bounds.min;
  const width = bounds.max[0] - minX;
  const depth = bounds.max[1] - minY;
  // Keep the worst-case number of triangle/row intersections bounded.
  const resolution = Math.max(32, Math.min(384, Math.floor(12_000_000 / triangles)));
  const columns = 384;
  const rowLength = columns + 1;
  const rows = new Int32Array(resolution * rowLength);
  const dx = width / columns;
  const dy = depth / resolution;
  const points = [null, null, null];
  return {
    add(a, b, c) {
      if (!(dx > 0 && dy > 0)) return;
      points[0] = a;
      points[1] = b;
      points[2] = c;
      const first = Math.max(0, Math.ceil((Math.min(a[1], b[1], c[1]) - minY) / dy - 0.5));
      const last = Math.min(resolution - 1, Math.floor((Math.max(a[1], b[1], c[1]) - minY) / dy - 0.5));
      for (let row = first; row <= last; row += 1) {
        const y = minY + (row + 0.5) * dy;
        let left = Infinity;
        let right = -Infinity;
        for (let edge = 0; edge < 3; edge += 1) {
          const start = points[edge];
          const end = points[(edge + 1) % 3];
          if ((start[1] > y) === (end[1] > y)) continue;
          const x = start[0] + (end[0] - start[0]) * ((y - start[1]) / (end[1] - start[1]));
          left = Math.min(left, x);
          right = Math.max(right, x);
        }
        if (!(right > left)) continue;
        const start = Math.max(0, Math.ceil((left - minX) / dx - 0.5));
        const end = Math.min(columns, Math.ceil((right - minX) / dx - 0.5));
        if (start >= end) continue;
        rows[row * rowLength + start] += 1;
        rows[row * rowLength + end] -= 1;
      }
    },
    result() {
      let cells = 0;
      for (let row = 0; row < resolution; row += 1) {
        let winding = 0;
        for (let column = 0; column < columns; column += 1) {
          winding += rows[row * rowLength + column];
          if (winding > 0) cells += 1;
        }
      }
      return { area: cells * dx * dy, boxArea: width * depth, cell: [dx, dy] };
    },
  };
}

export function prepareSurfaces(meshes, mode, bounds) {
  const triangles = meshes.reduce((sum, mesh) => sum + mesh.count / 3 * mesh.transforms.length, 0);
  const footprint = mode === 'footprint' ? projectedUnion(bounds, triangles) : null;
  const contactLimit = 150_000;
  const contact = mode === 'bed-contact' ? new Float32Array(Math.min(triangles, contactLimit) * 9) : null;
  const origin = bounds?.min.map((value, axis) => value / 2 + bounds.max[axis] / 2);
  const tolerance = 0.02;
  let area = 0;
  let contactArea = 0;
  let contactFaces = 0;

  visitTriangles(meshes, (a, b, c) => {
    const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
    const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
    const nz = abx * acy - aby * acx;
    const twiceArea = Math.hypot(aby * acz - abz * acy, abz * acx - abx * acz, nz);
    if (!Number.isFinite(twiceArea)) throw new Error('Some triangle coordinates are invalid.');
    area += twiceArea / 2;
    if (nz) footprint?.add(a, b, c);
    if (!contact || !twiceArea || Math.abs(nz) < 0.995 * twiceArea ||
        Math.max(Math.abs(a[2]), Math.abs(b[2]), Math.abs(c[2])) > tolerance) return;
    contactArea += Math.abs(nz) / 2;
    if (contactFaces < contactLimit) {
      for (let axis = 0; axis < 3; axis += 1) {
        const offset = contactFaces * 9 + axis;
        contact[offset] = a[axis] - origin[axis];
        contact[offset + 3] = b[axis] - origin[axis];
        contact[offset + 6] = c[axis] - origin[axis];
      }
    }
    contactFaces += 1;
  });
  if (contact) {
    const length = Math.min(contactFaces, contactLimit) * 9;
    return {
      contactArea, contactFaces, tolerance, origin,
      positions: contact.length === length ? contact : contact.slice(0, length),
      limited: contactFaces > contactLimit,
    };
  }
  if (footprint) return footprint.result();
  return { area, triangles };
}

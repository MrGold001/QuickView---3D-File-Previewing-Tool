// Only exact duplicate faces of the same winding and zero-area triangles are removed.
export function inspectRepair(meshes) {
  const triangles = meshes.reduce((sum, mesh) => sum + mesh.count / 3, 0);
  if (triangles > 500_000) throw new RangeError('Repair previews support up to 500,000 triangles.');
  let duplicate = 0;
  let degenerate = 0;
  const masks = meshes.map(({ positions, indices, count }) => {
    const mask = new Uint8Array(count / 3);
    const seen = new Set();
    for (let corner = 0; corner < count; corner += 3) {
      const vertices = [0, 1, 2].map(offset => (indices ? indices[corner + offset] : corner + offset) * 3);
      const [a, b, c] = vertices;
      const x = positions[b] - positions[a];
      const y = positions[b + 1] - positions[a + 1];
      const z = positions[b + 2] - positions[a + 2];
      const u = positions[c] - positions[a];
      const v = positions[c + 1] - positions[a + 1];
      const w = positions[c + 2] - positions[a + 2];
      if (y * w === z * v && z * u === x * w && x * v === y * u) {
        mask[corner / 3] = 1;
        degenerate += 1;
        continue;
      }
      const keys = vertices.map(offset => `${positions[offset]},${positions[offset + 1]},${positions[offset + 2]}`);
      const first = keys.indexOf([...keys].sort()[0]);
      const key = [keys[first], keys[(first + 1) % 3], keys[(first + 2) % 3]].join('/');
      if (seen.has(key)) {
        mask[corner / 3] = 1;
        duplicate += 1;
      } else seen.add(key);
    }
    return mask;
  });
  return { masks, duplicate, degenerate };
}

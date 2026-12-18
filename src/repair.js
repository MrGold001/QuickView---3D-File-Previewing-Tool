import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { BufferAttribute, Vector3 } from 'three';
import { analyzeGeometry, getModelBounds, triangleMeshes } from './geometry.js';
import { releaseModel } from './models.js';

export async function proposeRepair(model, signal) {
  const input = triangleMeshes(model.object);
  if (input.some(({ mesh }) => mesh.isInstancedMesh || mesh.isSkinnedMesh || mesh.morphTargetInfluences?.some(Boolean))) {
    throw new Error('Cleanup is available for static, non-instanced meshes.');
  }
  const count = input.reduce((sum, item) => sum + item.count / 3, 0);
  if (count > 500_000) throw new Error('Cleanup previews support up to 500,000 triangles.');
  const result = await analyzeGeometry(model.object, { signal, mode: 'repair' });
  const removed = result.degenerate + result.duplicate;
  if (!removed || removed >= count) return { ...result, variant: null };
  const object = clone(model.object);
  try {
    triangleMeshes(object).forEach(({ mesh, index, start, count }, slot) => {
      const mask = result.masks[slot];
      if (!mask.includes(1)) return;
      const geometry = mesh.geometry.clone();
      const indices = [];
      const groups = geometry.groups.map(group => ({ source: group, start: 0, count: 0 }));
      for (let offset = 0; offset < count; offset += 3) {
        if (mask[offset / 3]) continue;
        const corner = start + offset;
        for (const group of groups) {
          if (corner < group.source.start || corner >= group.source.start + group.source.count) continue;
          if (!group.count) group.start = indices.length;
          group.count += 3;
        }
        for (let vertex = corner; vertex < corner + 3; vertex += 1) indices.push(index ? index.getX(vertex) : vertex);
      }
      const Index = geometry.attributes.position.count > 65536 ? Uint32Array : Uint16Array;
      geometry.setIndex(new BufferAttribute(Index.from(indices), 1));
      geometry.setDrawRange(0, indices.length);
      geometry.clearGroups();
      for (const group of groups) if (group.count) geometry.addGroup(group.start, group.count, group.source.materialIndex);
      mesh.geometry = geometry;
      if (!indices.length) mesh.visible = false;
    });
    const bounds = getModelBounds(object);
    return { degenerate: result.degenerate, duplicate: result.duplicate, variant: { ...model, object, bounds, dimensions: bounds.getSize(new Vector3()) } };
  } catch (error) {
    releaseModel(object, model.object);
    throw error;
  }
}

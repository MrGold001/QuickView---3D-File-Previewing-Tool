import { getModelBounds, triangleMeshes, analyzeGeometry } from './geometry.js';
import { loadModel, releaseModel } from './models.js';
import { metricUnits } from './preferences.js';
import { isSupportedScale, physicalDelta, uniformAxes } from './coordinates.js';

const historyLimit = 40;
const hashChunk = 4 * 1024 ** 2;
const sourceFactors = { mm: 1, cm: 10, in: 25.4, m: 1000 };

export function snapshot(entry, label) {
  const { rotation, position, scale, unit, axisScale = uniformAxes, unlocked = false } = entry.transform;
  return {
    label, unit: entry.unit, repaired: Boolean(entry.repaired),
    transform: { rotation: [...rotation], position: [...position], scale, unit, axisScale: [...axisScale], unlocked },
    notes: (entry.notes ?? []).map(note => ({ text: note.text, points: note.points.map(point => [...point]), kind: note.kind })),
  };
}

const finiteTriple = value => Array.isArray(value) && value.length === 3 && value.every(Number.isFinite);

function savedSnapshot(state, fallbackUnit) {
  const { rotation, position, scale, axisScale = uniformAxes, unlocked = false } = state?.transform ?? {};
  if (!finiteTriple(rotation) || !finiteTriple(position) || !finiteTriple(axisScale) || !(scale > 0) ||
      !Number.isFinite(scale)) return null;
  // Older version records could express an allowed physical axis scale using
  // a uniform factor that exceeded the current field limits.
  const effectiveAxes = axisScale.map(factor => factor * scale);
  if (!isSupportedScale(1, effectiveAxes)) return null;
  const preserveScale = isSupportedScale(scale, axisScale);
  const unit = state.unit === null || Object.hasOwn(sourceFactors, state.unit) ? state.unit : fallbackUnit;
  const notes = Array.isArray(state.notes) ? state.notes.filter(note => typeof note?.text === 'string' &&
    ['note', 'distance', 'angle'].includes(note.kind) && Array.isArray(note.points) && note.points.every(finiteTriple)) : [];
  return snapshot({ unit, repaired: state.repaired, notes, transform: {
    rotation, position, scale: preserveScale ? scale : 1, unit: sourceFactors[unit] ?? 1,
    axisScale: preserveScale ? axisScale : effectiveAxes, unlocked: unlocked === true,
  } }, typeof state.label === 'string' ? state.label : 'Saved version');
}

export function initializeHistory(entry, saved) {
  const versions = [];
  let version = 0;
  const savedIndex = Number.isSafeInteger(saved?.version) ? saved.version : 0;
  if (Array.isArray(saved?.versions)) saved.versions.forEach((state, index) => {
    const restored = savedSnapshot(state, entry.unit);
    if (!restored) return;
    if (index <= savedIndex) version = versions.length;
    versions.push(restored);
  });
  entry.versions = versions.length ? versions : [snapshot(entry, 'Original')];
  entry.version = version;
  restoreSnapshot(entry, entry.versions[entry.version]);
}

export function restoreSnapshot(entry, state) {
  entry.transform = structuredClone(state.transform);
  entry.transform.axisScale ??= [...uniformAxes];
  entry.transform.unlocked ??= false;
  entry.unit = state.unit;
  entry.repaired = state.repaired;
  entry.notes = structuredClone(state.notes);
}

export function recordVersion(entry, label) {
  const state = snapshot(entry, label);
  const { label: ignored, ...previous } = entry.versions[entry.version];
  const { label: title, ...next } = state;
  if (JSON.stringify(previous) === JSON.stringify(next)) return false;
  entry.versions.splice(entry.version + 1, entry.versions.length, state);
  if (entry.versions.length > historyLimit) entry.versions.splice(1, 1);
  entry.version = entry.versions.length - 1;
  return true;
}

export function unitSuggestions(entry, printer) {
  const span = entry.fit?.size;
  if (!entry.model?.unitless || !span || !entry.unit) return [];
  const length = Math.max(...span);
  if (length >= 2 && length < Math.max(...printer) * 2.5) return [];
  return Object.entries(sourceFactors).flatMap(([unit, unitFactor]) => {
    if (unit === entry.unit) return [];
    const dimensions = span.map(size => size * unitFactor / entry.transform.unit);
    if (Math.max(...dimensions) < 2 || dimensions.some((size, axis) => size > printer[axis])) return [];
    return [{ unit, dimensions }];
  });
}

export function toleranceEstimate(componentBounds, scale) {
  if (!componentBounds?.length) return null;
  let minimum = Infinity;
  let overlapping = 0;
  let nearest = null;
  componentBounds.forEach(([min, max], a) => {
    for (let b = a + 1; b < componentBounds.length; b += 1) {
      const [otherMin, otherMax] = componentBounds[b];
      const gaps = min.map((low, axis) => Math.max(0, otherMin[axis] - max[axis], low - otherMax[axis]));
      const clearance = Math.hypot(...gaps) * scale;
      if (!clearance) overlapping += 1;
      if (clearance < minimum) {
        minimum = clearance;
        nearest = [a + 1, b + 1];
      }
    }
  });
  return nearest ? { minimum, overlapping, nearest, parts: componentBounds.length } : null;
}

export function recommend(entry) {
  const { stats, fit, unit } = entry;
  const list = [];
  if (!unit) list.push({ action: 'confirm-units', label: 'Confirm source units' });
  if (unit && fit?.fits === false) list.push({ action: 'clearance', label: 'Review build-volume clearance' });
  if (stats?.openEdges) list.push({ issue: 'openEdges', label: 'Inspect open edges' });
  if (stats?.nonManifoldEdges || stats?.nonManifoldVertices) list.push({ issue: 'nonManifoldEdges', label: 'Inspect non-manifold geometry' });
  if (stats?.degenerateFaces) list.push({ action: 'repair', label: 'Preview mesh cleanup', issue: 'degenerateFaces' });
  if (stats?.windingErrors) list.push({ issue: 'windingErrors', label: 'Inspect inconsistent face winding' });
  if (stats?.parts > 1) list.push({ action: 'tolerance', label: 'Estimate clearance between parts', issue: 'disconnectedParts' });
  if (entry.model && !stats && !entry.checking) list.push({ action: 'inspect', label: 'Run geometry checks' });
  return list;
}

async function digestFile(file) {
  const digests = [];
  for (let offset = 0; offset < file.size; offset += hashChunk) {
    const bytes = await file.slice(offset, offset + hashChunk).arrayBuffer();
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    digests.push(Array.from(hash, value => value.toString(16).padStart(2, '0')).join(''));
  }
  return digests.join('');
}

export async function fingerprint(file, companions = []) {
  if (!crypto.subtle) return null;
  const parts = [await digestFile(file)];
  for (const companion of [...companions].sort((a, b) => a.name.localeCompare(b.name))) {
    parts.push(companion.name, await digestFile(companion));
  }
  const combined = new TextEncoder().encode(JSON.stringify(parts));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', combined));
  return Array.from(hash, value => value.toString(16).padStart(2, '0')).join('');
}

export async function validateExport(file, printObject, expectedFit, { watertight, signal, expectedTriangles } = {}) {
  const expectedBounds = expectedFit.bounds ?? (() => {
    const { min, max } = getModelBounds(printObject);
    return { min: min.toArray(), max: max.toArray() };
  })();
  const model = await loadModel(file, [], { signal });
  try {
    const { x, y, z } = model.dimensions;
    const size = [x, z, y];
    const [min, max] = [
      [model.bounds.min.x, -model.bounds.max.z, model.bounds.min.y],
      [model.bounds.max.x, -model.bounds.min.z, model.bounds.max.y],
    ];
    const tolerance = (expected, axis) => Math.max(1e-8, Math.abs(expected) * 2e-6, expectedFit.size[axis] * 2e-6);
    if (size.some((value, axis) => Math.abs(value - expectedFit.size[axis]) > Math.max(1e-8, Math.abs(expectedFit.size[axis]) * 2e-6))
      || [min, max].some((point, side) => point.some((value, axis) => {
        const expected = (side === 0 ? expectedBounds.min : expectedBounds.max)[axis];
        return Math.abs(value - expected) > tolerance(expected, axis);
      }))) {
      throw new Error('Export validation found a dimension or placement change.');
    }
    const count = object => triangleMeshes(object).reduce((sum, mesh) => sum + mesh.count * mesh.instances / 3, 0);
    const triangles = count(model.object);
    if (triangles !== (expectedTriangles ?? count(printObject))) throw new Error('Export validation found a triangle count change.');
    let stats;
    let analysisError;
    try { stats = await analyzeGeometry(model.object, { signal }); }
    catch (error) {
      signal?.throwIfAborted();
      analysisError = error.message;
    }
    if (watertight && stats && !stats.watertight) throw new Error('Export validation found a mesh that no longer closes.');
    return { size, triangles, stats, analysisError };
  } finally {
    releaseModel(model.object);
  }
}

export const references = {
  ruler: { label: 'Metric ruler · 100 mm', length: 100 },
  card: { label: 'Credit-card width · 85.6 mm', length: 85.6 },
  battery: { label: 'AA battery length · 50.5 mm', length: 50.5 },
};

export function compareScale(size, axis, reference, unit) {
  const modelLength = size[axis];
  const { length, label } = references[reference];
  const maximum = Math.max(modelLength, length);
  return { modelLength: modelLength / metricUnits[unit].millimeters, modelPercent: modelLength / maximum * 100, referencePercent: length / maximum * 100, label };
}

export function annotationValue(note, transform) {
  const [a, b, c] = note.points;
  if (!a || !b || note.kind === 'note') return null;
  const first = physicalDelta(a, b, transform);
  if (note.kind === 'distance') return first.length();
  if (!c) return null;
  const second = physicalDelta(c, b, transform);
  if (!first.lengthSq() || !second.lengthSq()) return null;
  return first.angleTo(second) * 180 / Math.PI;
}

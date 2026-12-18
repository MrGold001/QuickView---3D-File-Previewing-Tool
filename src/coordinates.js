import { Box3, Euler, Group, Line3, MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { triangleBounds, triangleMeshes } from './geometry.js';
import { buildVolumeTolerance } from './preferences.js';

export const printFromYUp = new Matrix4().set(
  1, 0, 0, 0,
  0, 0, -1, 0,
  0, 1, 0, 0,
  0, 0, 0, 1,
);
const yUpFromPrint = printFromYUp.clone().transpose();
export const uniformAxes = Object.freeze([1, 1, 1]);

export function isSupportedScale(scale, axes) {
  if (!Number.isFinite(scale)) return false;
  return [1, ...axes].every(factor => {
    const percent = Number((scale * factor * 100).toPrecision(12));
    return percent >= 0.1 && percent <= 10_000;
  });
}

export function rotationInYUp(angles, target = new Matrix4()) {
  const degrees = angles.map(angle => angle % 360);
  const euler = new Euler(...degrees.map(MathUtils.degToRad));
  target.makeRotationFromEuler(euler).premultiply(yUpFromPrint).multiply(printFromYUp);
  if (degrees.every(angle => angle % 90 === 0)) target.fromArray(target.elements.map(Math.round));
  return target;
}

export function layFlatRotation(normal, currentRotation) {
  const rotation = new Quaternion().setFromUnitVectors(normal, new Vector3(0, -1, 0));
  const aligned = new Matrix4().makeRotationFromQuaternion(rotation).multiply(currentRotation);
  aligned.premultiply(printFromYUp).multiply(yUpFromPrint);
  return new Euler().setFromRotationMatrix(aligned).toArray().slice(0, 3).map(MathUtils.radToDeg);
}

export function physicalScales(transform) {
  const scale = transform.scale * transform.unit;
  return (transform.axisScale ?? uniformAxes).map(axis => axis * scale);
}

export function physicalVolumeScale(transform) {
  return physicalScales(transform).reduce((volume, factor) => volume * factor, 1);
}

export function scaleInYUp(transform, target = new Vector3()) {
  const [x, y, z] = physicalScales(transform);
  return target.set(x, z, y);
}

function centeredRotation(model, transform) {
  const center = model.bounds.getCenter(new Vector3()).negate();
  return rotationInYUp(transform.rotation).multiply(new Matrix4().makeTranslation(center.x, center.y, center.z));
}

function transformedBounds(model, transform, frame, scale) {
  const bounds = transform.rotation.some(angle => angle % 360)
    ? triangleBounds(triangleMeshes(model.object), new Box3(), frame)
    : model.bounds.clone().translate(new Vector3().setFromMatrixPosition(frame));
  bounds.min.multiply(scale);
  bounds.max.multiply(scale);
  return bounds;
}

export function comparisonDimensions(items) {
  const shared = new Vector3();
  for (const { model, transform } of items) {
    const frame = centeredRotation(model, transform);
    const bounds = transformedBounds(model, transform, frame, scaleInYUp(transform));
    shared.max(bounds.getSize(new Vector3()));
  }
  return shared.toArray();
}

export function modelFitWithoutViewport(model, transform, printerSize) {
  const bounds = transformedBounds(model, transform, centeredRotation(model, transform), scaleInYUp(transform));
  const size = bounds.getSize(new Vector3());
  const [x, y, z] = transform.position;
  bounds.translate(new Vector3(x, z - bounds.min.y, -y));
  const min = [bounds.min.x, -bounds.max.z, bounds.min.y];
  const max = [bounds.max.x, -bounds.min.z, bounds.max.y];
  const fits = printerSize.every((extent, axis) => {
    const lower = axis === 2 ? 0 : -extent / 2;
    const tolerance = buildVolumeTolerance(extent);
    return min[axis] >= lower - tolerance && max[axis] <= lower + extent + tolerance;
  });
  return { fits, size: [size.x, size.z, size.y], bounds: { min, max } };
}

export function printModelForExport(model, transform) {
  const frame = centeredRotation(model, transform);
  const scale = scaleInYUp(transform);
  const bounds = transformedBounds(model, transform, frame, scale);
  const [x, y, z] = transform.position;
  const root = new Group();
  root.matrixAutoUpdate = false;
  root.matrix.copy(printFromYUp)
    .multiply(new Matrix4().makeTranslation(x, z - bounds.min.y, -y))
    .multiply(new Matrix4().makeScale(scale.x, scale.y, scale.z))
    .multiply(frame);
  root.add(clone(model.object));
  root.updateMatrixWorld(true);
  return root;
}

export function physicalDelta(a, b, transform) {
  return new Vector3().fromArray(a).sub(new Vector3().fromArray(b))
    .applyMatrix4(rotationInYUp(transform.rotation)).multiply(scaleInYUp(transform)).applyMatrix4(printFromYUp);
}

export function snapOnTriangle(mode, point, vertices, plane) {
  const visible = candidate => !plane || plane.distanceToPoint(candidate) >= -1e-8;
  const candidates = mode === 'vertex' ? vertices.filter(visible) : vertices.flatMap((start, index) => {
    const end = vertices[(index + 1) % 3];
    if (start.distanceToSquared(end) === 0 || !visible(start) && !visible(end)) return [];
    const segment = new Line3(start, end);
    if (!plane || visible(start) && visible(end)) return [segment.closestPointToPoint(point, true, new Vector3())];
    const intersection = plane.intersectLine(segment, new Vector3());
    const retained = visible(start) ? start : end;
    if (!intersection || intersection.distanceToSquared(retained) === 0) return [retained];
    return [new Line3(retained, intersection).closestPointToPoint(point, true, new Vector3())];
  });
  return candidates.reduce((nearest, candidate) =>
    !nearest || candidate.distanceToSquared(point) < nearest.distanceToSquared(point) ? candidate : nearest, null) ?? point;
}

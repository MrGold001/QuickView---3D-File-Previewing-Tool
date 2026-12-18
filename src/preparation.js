import { isSupportedScale, uniformAxes } from './coordinates.js';

export function fitToPrinter(fit, transform, printerSize) {
  const axes = transform.axisScale ?? uniformAxes;
  const maximumScale = 100 / Math.max(1, ...axes);
  const limit = Math.min(...fit.size.map((extent, axis) => extent > 0 ? printerSize[axis] / extent : Infinity));
  const factor = Math.min(limit, maximumScale / transform.scale);
  const scale = transform.scale * factor;
  if (!isSupportedScale(scale, axes)) return null;
  // Scaling preserves the offset between the pivot and the actual bounds.
  const position = transform.position.map((coordinate, axis) => axis === 2 ? 0
    : (coordinate - (fit.bounds.min[axis] / 2 + fit.bounds.max[axis] / 2)) * factor);
  return { scale, position, size: fit.size.map(extent => extent * factor), capped: factor < limit };
}

export function alignmentOffsets(parts, axis, relation, reference) {
  const anchor = part => relation === 'min' ? part.min[axis] :
    relation === 'max' ? part.max[axis] : part.min[axis] / 2 + part.max[axis] / 2;
  const target = reference < 0 ? 0 : anchor(parts[reference]);
  return parts.map(part => {
    const offset = [0, 0, 0];
    offset[axis] = target - anchor(part);
    return offset;
  });
}

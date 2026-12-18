import { prepareSurfaces } from './preparation-geometry.js';

self.onmessage = ({ data: { meshes, mode, bounds } }) => {
  try {
    const result = prepareSurfaces(meshes, mode, bounds);
    self.postMessage(result, result.positions ? [result.positions.buffer] : []);
  } catch (error) {
    self.postMessage({
      error: error instanceof RangeError ? 'This model is too large for this calculation.' : error.message,
    });
  }
};

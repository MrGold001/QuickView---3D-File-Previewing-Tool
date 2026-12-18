import { isSupportedScale, uniformAxes } from './coordinates.js';

const fields = new Set(['version', 'scaleFactor', 'rotateDegrees', 'moveMm', 'dropToPlate']);
const zero = [0, 0, 0];
const vector = values => Array.isArray(values) && values.length === 3 && values.every(Number.isFinite);

export function planAiTransform(text, current) {
  const clean = text.trim();
  if (!clean || clean.length > 4096) throw new Error('Paste a single QuickLook edit in JSON format.');
  const fenced = /^\x60{3}(?:json)?\s*([\s\S]+?)\s*\x60{3}$/i.exec(clean);
  let edit;
  try {
    edit = JSON.parse(fenced?.[1] ?? clean);
  } catch {
    throw new Error('Paste only the JSON edit from your assistant.');
  }
  if (!edit || typeof edit !== 'object' || Array.isArray(edit) ||
      edit.version !== 1 || Object.keys(edit).some(key => !fields.has(key))) {
    throw new Error('This edit needs version 1 and supported QuickLook fields.');
  }
  const { scaleFactor = 1, rotateDegrees = zero, moveMm = zero, dropToPlate = false } = edit;
  if (!Number.isFinite(scaleFactor) || scaleFactor <= 0 ||
      !vector(rotateDegrees) || !vector(moveMm) || typeof dropToPlate !== 'boolean') {
    throw new Error('Use numbers for scale, three numbers each for rotation and movement, and true or false for Drop to Plate.');
  }
  if (dropToPlate && moveMm[2] !== 0) throw new Error('Choose either a Z move or Drop to Plate in the same edit.');

  const scale = current.scale * scaleFactor;
  if (!isSupportedScale(scale, current.axisScale ?? uniformAxes)) {
    throw new Error('The result must keep each scale between 0.1% and 10,000%.');
  }
  const rotation = current.rotation.map((angle, axis) => angle % 360 + rotateDegrees[axis] % 360);
  const position = current.position.map((offset, axis) => dropToPlate && axis === 2 ? 0 : offset + moveMm[axis]);
  if (position.some(offset => !Number.isFinite(Math.fround(offset)))) {
    throw new Error('The resulting position is outside QuickLook’s supported range.');
  }
  if (scale === current.scale && position.every((offset, axis) => offset === current.position[axis]) &&
      rotateDegrees.every(angle => angle % 360 === 0)) {
    throw new Error('This edit leaves the model placement as it is.');
  }

  return { ...current, rotation, position, scale };
}

export const aiEditInstructions = [
  'Translate my request into one JSON object. Use "version": 1 and any of these optional fields:',
  '"scaleFactor": a positive uniform multiplier of the current scale (0.5 halves it).',
  '"rotateDegrees": three numbers to add to the current X, Y, Z rotation fields in degrees.',
  '"moveMm": three offsets to add to the current printer X, Y, Z position in millimeters.',
  '"dropToPlate": true to place the lowest point on the build plate. Use a zero Z offset if dropping.',
  'Only include fields needed for the request. Do not send code or claim that you edited the model. If the task requires changing mesh geometry, explain that this workflow only supports placement and scale.',
  'Example: {"version":1,"scaleFactor":0.5,"rotateDegrees":[0,0,90],"dropToPlate":true}',
];

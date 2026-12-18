export const metricUnits = {
  mm: { label: 'Millimeters', millimeters: 1 },
  cm: { label: 'Centimeters', millimeters: 10 },
  in: { label: 'Inches', millimeters: 25.4 },
};

export const a1Mini = {
  name: 'Bambu Lab A1 Mini',
  dimensions: [180, 180, 180],
};
export const printers = {
  'a1-mini': a1Mini,
  a1: { name: 'Bambu Lab A1', dimensions: [256, 256, 256] },
  p1p: { name: 'Bambu Lab P1P', dimensions: [256, 256, 256] },
  p1s: { name: 'Bambu Lab P1S', dimensions: [256, 256, 256] },
  x1c: { name: 'Bambu Lab X1 Carbon', dimensions: [256, 256, 256] },
};

// Typical solid filament densities in g/cm³. Use a spool's datasheet for a custom value.
export const filamentMaterials = {
  pla: { name: 'PLA', density: 1.24 },
  petg: { name: 'PETG', density: 1.27 },
  abs: { name: 'ABS', density: 1.04 },
  asa: { name: 'ASA', density: 1.07 },
  tpu: { name: 'TPU', density: 1.21 },
};

export function buildVolumeTolerance(extent) {
  return Math.min(0.0001, extent * 0.000001);
}

export const preferenceChoices = {
  printer: { ...Object.fromEntries(Object.entries(printers).map(([id, printer]) => [id, printer.name])), custom: 'Custom printer' },
  displayUnit: Object.fromEntries(Object.entries(metricUnits).map(([key, { label }]) => [key, label])),
  sourceUnit: { ask: 'Ask for each file', mm: 'Millimeters', cm: 'Centimeters', in: 'Inches' },
  appearance: { light: 'Light', dark: 'Dark', system: 'System' },
  textSize: { standard: 'Standard', large: 'Larger', extra: 'Extra large' },
  quality: { adaptive: 'Adaptive', performance: 'Performance', balanced: 'Balanced', high: 'High quality' },
  lighting: { neutral: 'Neutral', studio: 'Studio', soft: 'Low glare' },
  sidebarLayout: { icons: 'Icons only', expanded: 'Icons and labels', collapsed: 'Collapsed' },
  sidebarSide: { left: 'Left', right: 'Right' },
  projection: { perspective: 'Perspective', orthographic: 'Orthographic' },
  surfaceMode: { solid: 'Studio', clay: 'Clay', wireframe: 'Wireframe', transparent: 'X-Ray', silhouette: 'Silhouette' },
  modelColor: { automatic: 'Automatic', custom: 'Custom', original: 'Original material' },
  filamentFinish: { matte: 'Matte', glossy: 'Glossy', metallic: 'Metallic' },
  material: { ...Object.fromEntries(Object.entries(filamentMaterials).map(([id, material]) => [id, material.name])), custom: 'Custom density' },
  background: { solid: 'Solid', gradient: 'Gradient', transparent: 'Transparent' },
  mouseControls: { standard: 'Standard', blender: 'Blender-style' },
  animations: { smooth: 'Smooth', minimal: 'Minimal', disabled: 'Disabled' },
  magnifierSize: { 112: '112 pixels', 144: '144 pixels', 192: '192 pixels' },
  magnifierZoom: { 2: '2×', 3: '3×', 4: '4×' },
  measurementLabels: { compact: 'Compact', technical: 'Technical' },
  sidebarIcons: { standard: 'Standard', compact: 'Compact', large: 'Large' },
};

const toggles = ['buildPlate', 'grid', 'axes', 'shadows', 'automaticInspection', 'autoRotate'];
const storageKey = 'quicklook.preferences.v1';
export const approvedDefaults = {
  printer: 'a1-mini',
  customPrinter: null,
  displayUnit: 'mm',
  sourceUnit: 'ask',
  appearance: 'system',
  textSize: 'standard',
  quality: 'adaptive',
  lighting: 'studio',
  sidebarLayout: 'icons',
  sidebarSide: 'left',
  projection: 'perspective',
  surfaceMode: 'solid',
  modelColor: 'automatic',
  customColor: null,
  filamentFinish: 'matte',
  material: 'pla',
  customDensity: 1.24,
  background: 'gradient',
  buildPlate: true,
  grid: true,
  axes: true,
  shadows: true,
  automaticInspection: true,
  autoRotate: false,
  mouseControls: 'blender',
  animations: 'smooth',
  magnifierSize: '144',
  magnifierZoom: '2',
  measurementLabels: 'compact',
  sidebarIcons: 'standard',
};

export function isModelColor(value) {
  return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value);
}

export function isCustomPrinter(printer) {
  return typeof printer?.name === 'string' && printer.name.trim().length > 0 &&
    Array.isArray(printer.dimensions) && printer.dimensions.length === 3 &&
    printer.dimensions.every((size) => Number.isFinite(size) && size > 0);
}

export function normalizePreferences(value, approvedDefaults) {
  const result = { ...approvedDefaults };
  for (const [key, choices] of Object.entries(preferenceChoices)) {
    if (typeof value?.[key] === 'string' && Object.hasOwn(choices, value[key])) result[key] = value[key];
  }
  for (const key of toggles) {
    if (typeof value?.[key] === 'boolean') result[key] = value[key];
  }
  if (isModelColor(value?.customColor)) result.customColor = value.customColor;
  if (Number.isFinite(value?.customDensity) && value.customDensity > 0) result.customDensity = value.customDensity;
  const customPrinter = isCustomPrinter(value?.customPrinter) ? value.customPrinter : approvedDefaults.customPrinter;
  result.customPrinter = customPrinter
    ? { name: customPrinter.name.trim(), dimensions: [...customPrinter.dimensions] }
    : null;
  if (result.printer === 'custom' && !result.customPrinter) result.printer = 'a1-mini';
  return result;
}

export function readPreferences(approvedDefaults) {
  try {
    return normalizePreferences(JSON.parse(localStorage.getItem(storageKey)), approvedDefaults);
  } catch {
    return normalizePreferences(null, approvedDefaults);
  }
}

export function savePreferences(preferences) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(preferences));
    return true;
  } catch {
    return false;
  }
}

export function activePrinter(preferences) {
  return preferences.printer === 'custom' && preferences.customPrinter ? preferences.customPrinter : printers[preferences.printer] ?? a1Mini;
}

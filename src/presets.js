import { approvedDefaults, normalizePreferences } from './preferences.js';

const key = 'quicklook.presets.v1';

export const builtInPresets = {
  quick: { name: 'Quick Preview', values: {
    quality: 'performance', automaticInspection: false, grid: false, axes: false, buildPlate: false, shadows: false, autoRotate: false,
  } },
  print: { name: 'Print Inspection', values: {
    quality: 'balanced', automaticInspection: true, projection: 'orthographic', surfaceMode: 'solid',
    grid: true, axes: true, buildPlate: true, shadows: true, autoRotate: false,
  } },
  presentation: { name: 'Presentation', values: {
    quality: 'high', projection: 'perspective', surfaceMode: 'solid', background: 'gradient',
    automaticInspection: false, grid: false, axes: false, buildPlate: false, shadows: true, autoRotate: true,
  } },
};

export function readPresets() {
  try {
    const records = JSON.parse(localStorage.getItem(key));
    if (Array.isArray(records)) return records.filter(item =>
      typeof item?.name === 'string' && item.name.length > 0 && item.name.length <= 48 && item.values
    ).map(({ name, values }) => ({ name, values: normalizePreferences(values, approvedDefaults) }));
  } catch {
    // A fresh browser or unavailable local storage has no saved presets.
  }
  return [];
}

export function writePresets(presets) {
  localStorage.setItem(key, JSON.stringify(presets));
}

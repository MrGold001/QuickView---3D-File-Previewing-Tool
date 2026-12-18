import { loadModel, releaseModel } from './models.js';
import { createViewport } from './viewport.js';
import { metricUnits } from './preferences.js';
import { comparisonDimensions, physicalVolumeScale, printModelForExport } from './coordinates.js';
import { analyzeGeometry } from './geometry.js';

const factors = { ...Object.fromEntries(Object.entries(metricUnits).map(([name, value]) => [name, value.millimeters])), m: 1000 };
const count = new Intl.NumberFormat();

export function openComparison(dialog, entries, selected, { formatDimensions, formatVolume, formatArea }) {
  const panel = dialog.querySelector('#compare-summary');
  const link = dialog.querySelector('#compare-link');
  if (entries.length < 2) {
    panel.textContent = 'Open two models before comparing.';
    return () => {};
  }
  const panes = [...dialog.querySelectorAll('.comparison-pane')].map((pane, slot) => {
    const file = pane.querySelector('[data-compare-file]');
    entries.forEach((entry, index) => file.add(new Option(entry.file.name, String(index))));
    file.value = String(slot === 0 ? selected : (selected + 1) % entries.length);
    return {
      file, units: pane.querySelector('[data-compare-unit]'),
      unitRow: pane.querySelector('.compare-units'), viewportHost: pane.querySelector('.compare-canvas'),
      dimensions: pane.querySelector('.compare-dimensions'),
      stats: pane.querySelector('.compare-stats'),
    };
  });

  let controller;
  let disposed = false;
  let loading = false;
  function release(pane) {
    if (pane.object && pane.base) releaseModel(pane.object, pane.base);
    if (pane.base || pane.object) releaseModel(pane.base ?? pane.object);
  }

  function clearModels() {
    for (const pane of panes) {
      pane.viewer?.setModel(null);
      release(pane);
      pane.object = pane.base = null;
      pane.stats.replaceChildren();
    }
  }

  async function loadEntry(entry, signal) {
    const original = await loadModel(entry.file, entry.companions, { signal, detectedFormat: entry.format.toLowerCase() });
    if (!entry.repaired) return original;
    try {
      const { proposeRepair } = await import('./repair.js');
      const { variant } = await proposeRepair(original, signal);
      if (!variant) return original;
      return { ...variant, base: original.object };
    } catch (error) {
      releaseModel(original.object);
      throw error;
    }
  }

  function showStats(pane, rows) {
    pane.stats.replaceChildren(...rows.map(([label, value]) => {
      const row = document.createElement('div');
      const term = document.createElement('dt');
      const detail = document.createElement('dd');
      term.textContent = label;
      detail.textContent = value;
      row.append(term, detail);
      return row;
    }));
  }

  async function inspect(pane, model, transform, current) {
    showStats(pane, [['Statistics', 'Calculating…']]);
    const options = { signal: current.signal };
    const physical = printModelForExport(model, transform);
    const [surface, geometry] = await Promise.allSettled([
      analyzeGeometry(physical, { ...options, mode: 'surface-area' }),
      pane.entry.stats ?? analyzeGeometry(model.object, options),
    ]);
    if (disposed || current.signal.aborted || pane.object !== model.object) return;
    const triangles = surface.value?.triangles ?? geometry.value?.triangles;
    const volume = geometry.value?.volume;
    showStats(pane, [
      ['Triangles', triangles == null ? 'Unavailable' : count.format(triangles)],
      ['Surface area', surface.value ? formatArea(surface.value.area) : 'Unavailable'],
      ['Est. volume', volume == null ? 'Unavailable' : formatVolume(volume * physicalVolumeScale(transform))],
    ]);
  }

  async function refresh() {
    controller?.abort();
    loading = true;
    clearModels();
    const current = new AbortController();
    controller = current;
    const selection = panes.map(pane => entries[Number(pane.file.value)]);
    dialog.classList.toggle('has-unconfirmed-units', selection.some(entry => !entry.unit));
    const transforms = selection.map((entry, index) => {
      const pane = panes[index];
      const needsUnit = !entry.unit;
      if (pane.entry !== entry) pane.units.value = '';
      pane.entry = entry;
      pane.unitRow.hidden = !needsUnit;
      const unit = needsUnit ? factors[pane.units.value] : entry.transform.unit;
      pane.dimensions.textContent = unit ? 'Loading…' : 'Choose source units to compare.';
      return unit ? { ...entry.transform, unit } : null;
    });
    const results = await Promise.allSettled(selection.map((entry, index) =>
      transforms[index] ? loadEntry(entry, current.signal) : null));
    if (disposed || current.signal.aborted) {
      for (const result of results) if (result.status === 'fulfilled' && result.value) release(result.value);
      return;
    }
    const reference = comparisonDimensions(results.flatMap((result, index) =>
      result.status === 'fulfilled' && result.value ? [{ model: result.value, transform: transforms[index] }] : []));
    for (const [index, result] of results.entries()) {
      const pane = panes[index];
      if (result.status !== 'fulfilled') {
        pane.dimensions.textContent = result.reason.message;
        continue;
      }
      if (!result.value) continue;
      try {
        if (!pane.viewer) {
          pane.viewer = createViewport(pane.viewportHost, {
            onCameraPose: pose => {
              const other = panes[1 - index];
              if (!loading && link.checked && other.object) other.viewer?.setCameraPose(pose);
            },
          });
          pane.viewer.setLighting(document.documentElement.dataset.theme);
          pane.viewer.setQuality('performance');
          pane.viewer.setGrid(false);
          pane.viewer.setShadows(false);
          pane.viewer.setProjection('orthographic');
        }
        pane.viewer.setReferenceDimensions(reference);
        pane.viewer.setTransform(transforms[index]);
        const fit = pane.viewer.setModel(result.value.object, result.value.bounds);
        pane.dimensions.textContent = formatDimensions(fit.size);
        pane.object = result.value.object;
        pane.base = result.value.base;
        void inspect(pane, result.value, transforms[index], current).catch(() => {
          if (!disposed && !current.signal.aborted) showStats(pane, [['Statistics', 'Unavailable']]);
        });
      } catch {
        pane.viewer?.setModel(null);
        release(result.value);
        pane.dimensions.textContent = 'This preview could not be displayed.';
      }
    }
    const bothVisible = panes.every(pane => pane.object);
    if (bothVisible) {
      const aspect = ({ viewportHost }) => viewportHost.clientWidth / viewportHost.clientHeight;
      const from = aspect(panes[0]) <= aspect(panes[1]) ? 0 : 1;
      panes[1 - from].viewer.setCameraPose(panes[from].viewer.getCameraPose());
      panel.textContent = link.checked ? 'Same scale in both panes. Drag to rotate either model.' : 'Each view can orbit and zoom independently.';
    } else {
      panel.textContent = transforms.every(Boolean) ? 'Comparison needs two models that can be displayed.'
        : 'Choose the source units for each unitless model.';
    }
    loading = false;
  }

  const change = ({ target }) => {
    if (target === link) {
      if (panes.every(pane => pane.object)) {
        if (link.checked) panes[1].viewer?.setCameraPose(panes[0].viewer.getCameraPose());
        panel.textContent = link.checked ? 'Same scale in both panes. Drag to rotate either model.' : 'Each view can orbit and zoom independently.';
      }
    } else void refresh();
  };
  dialog.addEventListener('change', change);
  void refresh();
  return () => {
    disposed = true;
    controller?.abort();
    dialog.removeEventListener('change', change);
    clearModels();
    for (const pane of panes) {
      pane.viewer?.dispose();
      pane.file.replaceChildren();
      pane.unitRow.hidden = true;
      pane.dimensions.textContent = '';
    }
  };
}

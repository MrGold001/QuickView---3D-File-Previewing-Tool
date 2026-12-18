import { Vector3 } from 'three';
import { analyzeGeometry } from './geometry.js';
import { printModelForExport } from './coordinates.js';
import { alignmentOffsets, fitToPrinter } from './preparation.js';
import { validateExport } from './preflight.js';
import { measurementText } from './measurement-history.js';
import { downloadOriginal } from './handoff.js';

const viewKey = 'quicklook.view-favorites.v1';
const viewSettings = ['lighting', 'surfaceMode', 'projection', 'modelColor', 'customColor', 'filamentFinish'];
const count = new Intl.NumberFormat();
const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 });
const filename = entry => entry.file.name.replace(/\.[^.]+$/, '');
const canceled = signal => signal.reason?.name === 'AbortError';

export function mountPreparation({
  current, viewer, getPreferences, updatePreferences, getPrinter, chooseUnits, setTransform, openDialog,
  addDerivedFile, dimensions, dimension, area, metric, toast, setPickMode, getPickMode, syncTools,
  reportLines, cancelInspection,
}) {
  const $ = id => document.getElementById(id);
  const progress = $('prep-progress');
  const contactDock = $('contact-controls');
  const magnifierDock = $('magnifier-controls');
  const surfaceDock = $('surface-controls');
  const partSelect = $('export-part-choice');
  const frameButton = $('prep-selection-frame');
  const partExportButton = $('prep-selection-export');
  let contactEnabled = false;
  let contactTimer;
  let magnifierEnabled = false;
  let selectedPart = null;
  let parts;
  let partsEntry;
  let partRequest;
  let task;
  let fitDraft;
  let favoriteViews = [];

  function model({ units = true, viewport = false } = {}) {
    const entry = current();
    if (!entry?.viewModel) { toast('Open a 3D model first.'); return null; }
    if (units && !entry.unit) { chooseUnits(entry); return null; }
    if (viewport && !viewer()) { toast('This tool needs an available 3D viewport.'); return null; }
    return entry;
  }

  function readRows(container, entries) {
    container.replaceChildren(...entries.map(([key, value]) => {
      const row = document.createElement('div');
      const term = document.createElement('dt');
      const description = document.createElement('dd');
      term.textContent = key;
      description.textContent = value;
      row.append(term, description);
      return row;
    }));
  }

  function abortJob() {
    const pending = task;
    if (!pending) return false;
    task = null;
    pending.controller.abort();
    progress.hidden = true;
    return true;
  }

  async function runJob(entry, label, work, status) {
    abortJob();
    const controller = new AbortController();
    const { signal } = controller;
    if (status) status.textContent = label;
    const cancelButton = status?.closest('dialog')?.querySelector('[data-action="cancel-work"]');
    if (cancelButton) cancelButton.hidden = false;
    $('prep-progress-label').textContent = label;
    progress.hidden = false;
    task = { entry, controller, status };
    try {
      const result = await work(signal);
      if (current() === entry && !signal.aborted) return result;
    } catch (error) {
      if (!signal.aborted) {
        const message = error.message || 'This inspection could not finish.';
        if (status) status.textContent = message;
        else toast(message);
      }
    } finally {
      if (task?.controller === controller) {
        task = null;
        progress.hidden = true;
      }
      if (cancelButton && task?.status !== status) cancelButton.hidden = true;
      if (canceled(signal) && status?.textContent === label) status.textContent = 'Calculation canceled.';
    }
    return null;
  }

  const printObject = entry => printModelForExport(entry.viewModel, entry.transform);

  async function prepareParts(entry, status) {
    if (parts && partsEntry === entry) return parts;
    if (partRequest?.entry === entry && task?.parts) return partRequest.promise;
    const promise = runJob(entry, 'Identifying connected parts…', signal =>
      analyzeGeometry(printObject(entry), { mode: 'parts', signal }), status);
    if (task) task.parts = true;
    const request = { entry, promise };
    partRequest = request;
    const result = await promise;
    if (partRequest !== request) return null;
    partRequest = null;
    if (result) {
      parts = result;
      partsEntry = entry;
      viewer()?.setPartAnalysis(result);
    }
    return result;
  }

  async function showContact() {
    const entry = current();
    if (!entry?.unit || !contactEnabled) return;
    if (task) {
      contactTimer = setTimeout(showContact, 180);
      return;
    }
    contactDock.hidden = false;
    const label = $('contact-result');
    const result = await runJob(entry, 'Checking bed contact…', signal => analyzeGeometry(printObject(entry), {
      mode: 'bed-contact', bounds: entry.fit.bounds, signal,
    }), label);
    if (!contactEnabled || !result) return;
    viewer()?.setBedContact(result);
    label.textContent = result.contactFaces
      ? `Bed contact · ${area(result.contactArea)}${result.limited ? ' · Highlight limited on this mesh' : ''}`
      : 'No flat faces touch the plate within 0.02 mm.';
  }

  function setContact(enabled) {
    contactEnabled = enabled;
    clearTimeout(contactTimer);
    if (contactEnabled) void showContact();
    else {
      if (task?.status === $('contact-result')) abortJob();
      contactDock.hidden = true;
      viewer()?.setBedContact(null);
    }
    syncTools();
  }

  async function openFootprint() {
    const entry = model();
    if (!entry) return;
    const panel = $('footprint-dialog');
    const status = $('footprint-status');
    const stats = $('footprint-stats');
    stats.replaceChildren();
    openDialog(panel);
    const result = await runJob(entry, 'Estimating the projected footprint…', signal => analyzeGeometry(printObject(entry), {
      mode: 'footprint', bounds: entry.fit.bounds, signal,
    }), status);
    if (!result || !panel.open) return;
    const printer = getPrinter();
    const [width, depth] = printer.dimensions;
    readRows(stats, [
      ['Projected footprint', area(result.area)],
      ['Bounding rectangle', area(result.boxArea)],
      ['Share of nominal plate', percent.format(result.area / (width * depth))],
    ]);
    status.textContent = `The projected union is estimated on a ${dimension(result.cell[0])} × ${dimension(result.cell[1])} grid. It includes projected areas outside the plate.`;
  }

  function openFitPrinter() {
    const entry = model();
    if (!entry) return;
    const printer = getPrinter();
    const plan = fitToPrinter(entry.fit, entry.transform, printer.dimensions);
    fitDraft = { entry, plan, printer, previousFit: entry.fit };
    $('fit-printer-name').textContent = `${printer.name} · ${dimensions(printer.dimensions, 'mm')}`;
    readRows($('fit-printer-sizes'), [
      ['Current X × Y × Z', dimensions(entry.fit.size)],
      ['Proposed X × Y × Z', plan ? dimensions(plan.size) : 'Unavailable'],
      ['Uniform scale', plan ? percent.format(plan.scale) : '—'],
    ]);
    $('fit-printer-note').textContent = plan
      ? `${plan.capped ? 'The supported scale limit is smaller than the printer’s maximum. ' : ''}Applies proportional scaling, centers the model and places its lowest point on the build plate.`
      : 'The model cannot fit in this orientation within the supported scale range.';
    $('apply-fit-printer').disabled = !plan;
    openDialog($('fit-printer-dialog'));
  }

  function applyFitPrinter() {
    const { entry, plan, printer, previousFit } = fitDraft ?? {};
    if (!plan || current() !== entry) return;
    if (entry.fit !== previousFit || printer.dimensions.some((size, axis) => size !== getPrinter().dimensions[axis])) {
      openFitPrinter();
      return;
    }
    setTransform(entry, { scale: plan.scale, position: plan.position }, 'Fit to Printer');
    $('fit-printer-dialog').close();
    toast('Model placed at the proposed size.');
  }

  function refreshMagnifier() {
    magnifierDock.hidden = !magnifierEnabled;
    const { magnifierSize, magnifierZoom } = getPreferences();
    viewer()?.setMagnifier(magnifierEnabled ? { size: Number(magnifierSize), zoom: Number(magnifierZoom) } : null);
    $('magnifier-caption').textContent = `Magnifier ${magnifierZoom}× · Point or tap to inspect`;
  }

  function openSelection(kind = 'surface') {
    if (!model({ units: false, viewport: true })) return;
    $('surface-kind').value = kind;
    setPickMode(kind === 'part' ? 'part-selection' : 'surface-selection');
  }

  function pickModeChanged(mode) {
    const active = mode === 'surface-selection' || mode === 'part-selection';
    surfaceDock.hidden = !active;
    $('hole-controls').hidden = mode !== 'hole';
    if (active) {
      frameButton.disabled = true;
      partExportButton.hidden = true;
    }
  }

  async function onSurfacePick(slot) {
    if (getPickMode() === 'surface-selection') {
      frameButton.disabled = false;
      return;
    }
    const entry = model({ viewport: true });
    if (!entry || slot < 0) return;
    const result = await prepareParts(entry);
    if (getPickMode() !== 'part-selection' || !result) return;
    const index = result.membership[slot];
    if (index == null || index < 0) {
      toast('This face does not belong to a usable triangle component.');
      return;
    }
    showPart(index);
    frameButton.disabled = false;
    partExportButton.hidden = false;
  }

  function showPart(index) {
    selectedPart = index;
    const limited = viewer()?.highlightPart(index);
    if (limited) toast('The selected part is shown by its bounds.');
  }

  async function onComponentFocus(slot) {
    const entry = current();
    if (slot < 0 || !entry?.unit) return;
    const result = await prepareParts(entry);
    if (result && current() === entry) viewer()?.framePart(result.membership[slot]);
  }

  function fillParts(select, result, includeOrigin) {
    const options = result.parts.map((part, index) => {
      const size = part.min.map((value, axis) => part.max[axis] - value);
      return new Option(`Part ${index + 1} · ${dimensions(size)}`, String(index));
    });
    if (includeOrigin) options.push(new Option('Printer origin', '-1'));
    select.replaceChildren(...options);
    select.disabled = !options.length;
  }

  async function openPartExport() {
    const entry = model();
    if (!entry) return;
    const panel = $('part-export-dialog');
    const status = $('part-export-status');
    partSelect.disabled = $('download-part').disabled = true;
    partSelect.replaceChildren();
    openDialog(panel);
    const result = await prepareParts(entry, status);
    if (!result || !panel.open) return;
    fillParts(partSelect, result);
    if (result.parts[selectedPart]) partSelect.value = String(selectedPart);
    selectedPart = Number(partSelect.value);
    $('download-part').disabled = result.parts.length === 0;
    status.textContent = result.parts.length
      ? `${count.format(result.parts.length)} connected components. Exports triangle geometry in millimeters.${
        entry.viewModel.hasOriginalMaterial ? ' The exported part omits source materials and textures.' : ''}`
      : 'No non-degenerate triangles are available to export.';
    if (result.parts.length) showPart(selectedPart);
  }

  async function openAlignment() {
    const entry = model();
    if (!entry) return;
    const panel = $('align-parts-dialog');
    const status = $('align-status');
    const select = $('align-reference');
    select.disabled = $('apply-alignment').disabled = true;
    select.replaceChildren();
    openDialog(panel);
    const result = await prepareParts(entry, status);
    if (!result || !panel.open) return;
    fillParts(select, result, true);
    $('apply-alignment').disabled = result.parts.length < 2 || result.degenerateFaces > 0;
    status.textContent = result.parts.length < 2 ? 'Alignment needs at least two connected parts.'
      : result.degenerateFaces ? 'Clean up degenerate faces before aligning parts.'
        : 'Moves each part along one printer axis and opens a separate geometry-only 3MF copy. Check for overlaps after alignment.';
  }

  function derivedBounds(components, offsets) {
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    let triangles = 0;
    components.forEach((part, index) => {
      triangles += part.triangles;
      for (let axis = 0; axis < 3; axis += 1) {
        const offset = offsets?.[index][axis] ?? 0;
        min[axis] = Math.min(min[axis], part.min[axis] + offset);
        max[axis] = Math.max(max[axis], part.max[axis] + offset);
      }
    });
    return { bounds: { min, max }, size: min.map((value, axis) => max[axis] - value), triangles };
  }

  async function derive(alignment) {
    const entry = model();
    if (!entry || partsEntry !== entry) return;
    const button = $(alignment ? 'apply-alignment' : 'download-part');
    const status = $(alignment ? 'align-status' : 'part-export-status');
    const panel = $(alignment ? 'align-parts-dialog' : 'part-export-dialog');
    const data = parts;
    const selected = alignment ? undefined : Number(partSelect.value);
    if (!alignment && !data.parts[selected]) return;
    const offsets = alignment ? alignmentOffsets(data.parts, Number($('align-axis').value),
      $('align-relation').value, Number($('align-reference').value)) : undefined;
    const expected = derivedBounds(alignment ? data.parts : [data.parts[selected]], offsets);
    button.disabled = true;
    try {
      const file = await runJob(entry, 'Creating and validating 3MF…', async signal => {
        const { exportThreeMf } = await import('./export-3mf.js');
        signal.throwIfAborted();
        const object = printObject(entry);
        const bytes = await exportThreeMf(object, { membership: data.membership, selectedPart: selected, offsets, signal });
        signal.throwIfAborted();
        const name = `${filename(entry)}-${alignment ? 'aligned' : `part-${selected + 1}`}.3mf`;
        const file = new File([bytes], name, { type: 'model/3mf' });
        await validateExport(file, object, expected, { signal, expectedTriangles: expected.triangles });
        return file;
      }, status);
      if (!file || !panel.open) return;
      panel.close();
      if (alignment) {
        const { min, max } = expected.bounds;
        const position = [min[0] / 2 + max[0] / 2, min[1] / 2 + max[1] / 2, min[2]];
        await addDerivedFile(file, position);
      }
      else downloadOriginal(file);
      toast(alignment ? 'Opened the validated aligned copy.' : 'Part downloaded. Dimensions and triangle count checked.');
    } finally {
      button.disabled = false;
    }
  }

  function measurementLabel(record, entry, technical = false) {
    const size = measurementText(record, entry.transform, { dimension, metric });
    return technical ? `${record.kind === 'angle' ? 'Angle' : 'Distance'} · ${size}` : size;
  }

  async function exportImageOrReport(pdf) {
    const entry = model({ viewport: true });
    if (!entry) return;
    const button = $(pdf ? 'download-pdf' : 'download-labels');
    const panel = $(pdf ? 'inspection-report-dialog' : 'labeled-preview-dialog');
    const status = $(pdf ? 'inspection-report-status' : 'labeled-preview-status');
    button.disabled = true;
    try {
      const output = await runJob(entry, pdf ? 'Preparing the PDF…' : 'Rendering measurement labels…', async signal => {
        const viewport = viewer();
        const technical = getPreferences().measurementLabels === 'technical';
        const labels = entry.measurements.slice(-6).map(record => ({
          points: viewport.projectMeasurement(record.points), label: measurementLabel(record, entry, technical),
        }));
        const png = await viewport.capture({ maxEdge: 1380, transparent: true, background: '#eeeeee' });
        signal.throwIfAborted();
        const output = await import('./preparation-output.js');
        if (!pdf) {
          const label = `X × Y × Z  ·  ${dimensions(entry.fit.size)}`;
          const preview = await output.makeTechnicalPreview(png, label, labels, getPreferences().measurementLabels);
          return new File([preview], `${filename(entry)}-measurements.png`, { type: 'image/png' });
        }
        let stats = entry.stats;
        if (!stats) {
          try { stats = await analyzeGeometry(entry.viewModel.object, { signal }); }
          catch { signal.throwIfAborted(); }
        }
        const lines = reportLines(entry, stats).slice(1);
        const report = await output.makeInspectionPdf(png, lines);
        return new File([report], `${filename(entry)}-inspection.pdf`, { type: 'application/pdf' });
      }, status);
      if (!output || !panel.open) return;
      panel.close();
      downloadOriginal(output);
      toast(pdf ? 'Inspection report downloaded.' : 'Labeled preview downloaded.');
    } finally {
      button.disabled = false;
    }
  }

  function readFavorites() {
    try {
      const saved = JSON.parse(localStorage.getItem(viewKey));
      return Array.isArray(saved) ? saved.filter(favorite => typeof favorite?.name === 'string' &&
        Array.isArray(favorite.position) && Array.isArray(favorite.target) && favorite.position.length === 3 && favorite.target.length === 3
        && [...favorite.position, ...favorite.target, favorite.distance].every(value => Number.isFinite(value) && Math.abs(value) < 1e7)
        && favorite.distance > 0).slice(0, 24) : [];
    } catch { return []; }
  }

  function renderFavorites(selected = 0) {
    const picker = $('view-favorite');
    picker.replaceChildren(...favoriteViews.map((favorite, index) => new Option(favorite.name, String(index))));
    if (!favoriteViews.length) picker.add(new Option('No saved views', ''));
    else picker.value = String(selected);
    $('apply-view-favorite').disabled = $('delete-view-favorite').disabled = !favoriteViews.length;
  }

  function writeFavorites(next, message, index) {
    try {
      localStorage.setItem(viewKey, JSON.stringify(next));
      favoriteViews = next;
      renderFavorites(index);
      $('view-favorite-status').textContent = message;
    } catch {
      $('view-favorite-status').textContent = 'View favorites could not be saved in this browser.';
    }
  }

  const actions = {
    'fit-printer': openFitPrinter,
    'apply-fit-printer': applyFitPrinter,
    'print-footprint': openFootprint,
    'bed-contact': () => {
      if (contactEnabled || model({ viewport: true })) setContact(!contactEnabled);
    },
    magnifier: () => {
      if (!magnifierEnabled && !model({ units: false, viewport: true })) return;
      magnifierEnabled = !magnifierEnabled;
      refreshMagnifier();
      syncTools();
    },
    hole: () => {
      if (getPickMode() === 'hole') setPickMode(null);
      else if (model({ viewport: true })) setPickMode('hole');
    },
    'surface-select': () => {
      if (!surfaceDock.hidden) setPickMode(null);
      else openSelection();
    },
    'prep-frame': () => {
      if (getPickMode() === 'part-selection') viewer()?.framePart(selectedPart);
      else viewer()?.frameSelectedSurface();
    },
    'part-export': openPartExport,
    'pick-export-part': () => { $('part-export-dialog').close(); openSelection('part'); },
    'download-part': () => derive(false),
    'align-parts': openAlignment,
    'apply-alignment': () => derive(true),
    'cancel-work': () => { if (!abortJob()) cancelInspection(); },
    'measurement-labels': () => {
      if (model({ viewport: true })) {
        $('labeled-preview-status').textContent = '';
        openDialog($('labeled-preview-dialog'));
      }
    },
    'inspection-report': () => {
      if (model()) {
        $('inspection-report-status').textContent = '';
        openDialog($('inspection-report-dialog'));
      }
    },
    'download-labels': () => exportImageOrReport(false),
    'download-pdf': () => exportImageOrReport(true),
    'view-favorites': () => {
      if (!model({ units: false, viewport: true })) return;
      favoriteViews = readFavorites();
      $('view-favorite-status').textContent = 'Save lighting, material and camera together.';
      $('view-favorite-name').value = '';
      renderFavorites();
      openDialog($('view-favorites-dialog'));
    },
    'save-view-favorite': () => {
      const name = $('view-favorite-name').value.trim();
      const remaining = favoriteViews.filter(favorite => favorite.name !== name);
      if (!name || remaining.length >= 24) {
        $('view-favorite-status').textContent = 'Enter a name. Up to 24 views can be saved.';
        return;
      }
      const pose = viewer()?.getCameraPose();
      if (!pose) return;
      const values = Object.fromEntries(viewSettings.map(key => [key, getPreferences()[key]]));
      remaining.push({ name, position: pose.position.toArray(), target: pose.target.toArray(), distance: pose.distance, values });
      writeFavorites(remaining, 'View saved.', remaining.length - 1);
    },
    'apply-view-favorite': () => {
      const favorite = favoriteViews[Number($('view-favorite').value)];
      if (!favorite || !viewer()) return;
      const patch = Object.fromEntries(viewSettings.filter(key => Object.hasOwn(favorite.values ?? {}, key))
        .map(key => [key, favorite.values[key]]));
      updatePreferences(patch);
      viewer().setCameraPose({
        position: new Vector3().fromArray(favorite.position),
        target: new Vector3().fromArray(favorite.target), distance: favorite.distance,
      });
      $('view-favorite-status').textContent = 'View applied.';
      $('view-favorites-dialog').close();
    },
    'delete-view-favorite': () => {
      const index = Number($('view-favorite').value);
      if (favoriteViews[index]) writeFavorites(favoriteViews.filter((_, position) => position !== index), 'View removed.', 0);
    },
  };

  $('surface-kind').addEventListener('change', event => openSelection(event.target.value));
  partSelect.addEventListener('change', () => showPart(Number(partSelect.value)));
  for (const [dialog, status] of [
    ['footprint', 'footprint-status'], ['part-export', 'part-export-status'], ['align-parts', 'align-status'],
    ['labeled-preview', 'labeled-preview-status'], ['inspection-report', 'inspection-report-status'],
  ]) {
    $(`${dialog}-dialog`).addEventListener('close', () => {
      if (task?.status === $(status)) abortJob();
      if (dialog === 'part-export' && surfaceDock.hidden) viewer()?.clearSurfaceSelection();
    });
  }

  return {
    actions, pickModeChanged, onSurfacePick, onComponentFocus, refreshMagnifier,
    state() { return { contactEnabled, magnifierEnabled, surfaceEnabled: !surfaceDock.hidden }; },
    invalidate() {
      abortJob();
      clearTimeout(contactTimer);
      partRequest = partsEntry = parts = selectedPart = null;
      frameButton.disabled = true;
      partExportButton.hidden = true;
      viewer()?.setPartAnalysis(null);
      viewer()?.setBedContact(null);
      contactDock.hidden = true;
    },
    modelReady() {
      if (contactEnabled) contactTimer = setTimeout(showContact, 125);
    },
    escape() {
      if (abortJob()) return true;
      if (magnifierEnabled) { actions.magnifier(); return true; }
      if (contactEnabled) { setContact(false); return true; }
      return false;
    },
  };
}

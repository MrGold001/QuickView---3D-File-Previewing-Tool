import '@fontsource-variable/inter/wght.css';
import './styles.css';
import './theme.css';
import './settings.css';
import './studio.css';
import './preflight.css';
import './preparation.css';
import { icon } from './icons.js';
import { layout } from './layout.js';
import { loadModel, modelFormat, isModelFile, sampleFiles, releaseModel } from './models.js';
import { analyzeGeometry } from './geometry.js';
import { createViewport } from './viewport.js';
import { connectOrientation } from './orientation.js';
import { downloadOriginal, openInBambuStudio } from './handoff.js';
import { activePrinter, approvedDefaults, buildVolumeTolerance, filamentMaterials, metricUnits, normalizePreferences, readPreferences, savePreferences } from './preferences.js';
import { mountSettings } from './settings.js';
import { listRecent, recentId, removeRecent, saveRecent, setRecentStar } from './recent.js';
import { receiveFileLaunches } from './file-launch.js';
import { mountCrashReporting, reportCrash } from './crash-reports.js';
import { mountTools, shortcuts } from './tools.js';
import { isSupportedScale, modelFitWithoutViewport, physicalScales, physicalVolumeScale, printModelForExport, uniformAxes } from './coordinates.js';
import { recognizeModel } from './recognize.js';
import { annotationValue, compareScale, fingerprint, initializeHistory, recommend, recordVersion, restoreSnapshot, snapshot, toleranceEstimate, unitSuggestions, validateExport } from './preflight.js';
import { createDownloadWatch } from './watch.js';
import { aiProviders, readAiProvider, saveAiProvider } from './ai-providers.js';
import { aiEditInstructions, planAiTransform } from './ai-edit.js';
import { addMeasurement, readMeasurementHistory, renderMeasurementHistory } from './measurement-history.js';
import { mountInstall, registerServiceWorker } from './install.js';

document.querySelector('#app').innerHTML = layout;
mountCrashReporting();

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const windowElement = $('#preview-window');
const shell = $('#preview-shell');
const dashboard = $('#dashboard');
const fileInput = $('#file-input');
const transformForm = $('#transform-form');
const viewportMessage = $('#viewport-message');
const viewportElement = $('.viewport');
const resizeHandle = $('#resize-preview');
const updateOrientation = connectOrientation($('.cube-body'), $('#axis-key'));
const handoffDialog = $('#handoff-dialog');
const aiDialog = $('#ai-dialog');
const aiSelector = $('#ai-provider');
let reviewedAiEdit;
aiSelector.value = readAiProvider();
const settingsDialog = $('#settings-dialog');
const unitDialog = $('#unit-dialog');
const recentDialog = $('#recent-dialog');
const comparisonDialog = $('#comparison-dialog');
const filamentDialog = $('#filament-dialog');
const compactInspector = matchMedia('(max-width: 760px), (pointer: coarse) and (max-width: 824px)');
const touchInput = matchMedia('(pointer: coarse)');
const systemAppearance = matchMedia('(prefers-color-scheme: dark)');
const units = { ...metricUnits, m: { label: 'Meters', millimeters: 1000 } };
const countFormat = new Intl.NumberFormat();
const fileSizeFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const dimensionFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 4 });
const estimatedVolumeFormat = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 5 });
const scientificFormat = new Intl.NumberFormat(undefined, { notation: 'scientific', maximumSignificantDigits: 3 });
const newTransform = (unit = 1) => ({ rotation: [0, 0, 0], position: [0, 0, 0], scale: 1, unit, axisScale: [...uniformAxes], unlocked: false });
let preferences = readPreferences(approvedDefaults);
const files = sampleFiles().map((file) => entryFor(file, [], true));
const settings = { highlight: false };
let pickMode = null;
let snapMode = 'surface';
let dimensionGuide = false;
let diagnostics = null;
const thumbnailQueue = new Set();
const whenIdle = (callback) => {
  if ('requestIdleCallback' in window) window.requestIdleCallback(callback);
  else setTimeout(callback, 70);
};

let viewport;
let viewportError;
let selected = 0;
let opened = false;
let displayed;
let pendingEntry;
const inspectorByLayout = { mobile: false, desktop: true };
let inspectorVisible = !compactInspector.matches;
let compactPreview = compactInspector.matches;
let analysis;
let loadSequence = 0;
let previewCycle = 0;
let fullscreenPending = false;
let thumbnailScheduled = false;
let touchDepth = 0;
let toastTimer;
let handoffEntry;
let unitEntry;
let afterSettings;
let activeView = 'perspective';
let lastMeasurement = [];
let usageCounter = 0;
let sectionActive = false;
let sectionReverse = false;
let focused = false;
let focusTimer;
let recentRequest = 0;
let comparisonRequest = 0;
let stopComparison;
let recentStorageWarning = false;
let resizeDrag;
let importSequence = 0;
let pickedNote;
let savedMeasurement;
let wipe;
let wipeEntry;
let repairPreview;
let prep;
let prepLoading;
let comparisonRevision = 0;
let selectedIssue;
const exporting = new Set();
const downloadWatch = createDownloadWatch({
  update: message => { $('#watch-status').textContent = message; },
  offer: offerDownload,
});
const settingsPanel = mountSettings({
  getPreferences: () => preferences,
  update: (patch) => updatePreferences({ ...preferences, ...patch }),
  reset: () => updatePreferences(approvedDefaults),
});
const installPanel = mountInstall(openStudioDialog);
registerServiceWorker();
const toolbar = mountTools({
  getLayout: () => preferences.sidebarLayout,
  setLayout: sidebarLayout => updatePreferences({ ...preferences, sidebarLayout }),
  openDialog: openStudioDialog,
  syncStates: syncToolStates,
});
const preparationOptions = {
  current: () => opened && files[selected] === displayed ? displayed : null,
  viewer: () => viewport,
  getPreferences: () => preferences,
  updatePreferences: patch => updatePreferences({ ...preferences, ...patch }),
  getPrinter: () => activePrinter(preferences),
  chooseUnits: promptUnits,
  setTransform: (entry, patch, label) => {
    Object.assign(entry.transform, patch);
    syncTransformForm(entry);
    refreshTransform(entry);
    saveVersion(entry, label);
  },
  openDialog: openStudioDialog,
  addDerivedFile: (file, position) => addFiles([file], { initialPosition: position }),
  dimensions: dimensionsLabel,
  dimension: dimensionWithUnit,
  area: value => `${metric(value / metricUnits[preferences.displayUnit].millimeters ** 2)} ${preferences.displayUnit}²`,
  metric, toast, setPickMode,
  getPickMode: () => pickMode,
  syncTools: syncToolStates,
  reportLines: inspectionReportLines,
  cancelInspection: () => analysis?.abort(),
};

function ensurePreparation() {
  if (prep) return Promise.resolve(prep);
  prepLoading ??= import('./preparation-ui.js').then(({ mountPreparation }) => {
    prep = mountPreparation(preparationOptions);
    return prep;
  }).catch(() => {
    prepLoading = null;
    toast('This tool could not load. Try again.');
    return null;
  });
  return prepLoading;
}

function runPreparation(action, button) {
  if (prep) return prep.actions[action]?.(button);
  return ensurePreparation().then(controller => controller?.actions[action]?.(button));
}

function entryFor(file, companions = [], sample = false, detectedFormat = modelFormat(file), saved) {
  const format = detectedFormat.toUpperCase();
  const unitless = format === 'STL' || format === 'OBJ';
  const unit = sample || !unitless ? 'mm' : preferences.sourceUnit === 'ask' ? null : preferences.sourceUnit;
  const measurements = readMeasurementHistory(saved?.measurements);
  const entry = { file, companions, format, sample, transform: newTransform(units[unit]?.millimeters), unit, notes: [], measurements };
  if (Object.hasOwn(units, saved?.unit)) {
    entry.unit = saved.unit;
    entry.transform.unit = units[saved.unit].millimeters;
  }
  initializeHistory(entry, saved?.history);
  return entry;
}

const escape = (value) => String(value).replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[character]);

function sizeLabel(size) {
  if (size >= 1024 ** 2) return `${fileSizeFormat.format(size / 1024 ** 2)} MB`;
  if (size >= 1024) return `${fileSizeFormat.format(size / 1024)} KB`;
  return `${size} B`;
}

function metric(value) {
  if (!Number.isFinite(value)) return '—';
  const magnitude = Math.abs(value);
  return (magnitude !== 0 && (magnitude < 0.001 || magnitude >= 1e6) ? scientificFormat : dimensionFormat).format(value);
}

function displayMeasurement(millimeters) {
  return metric(millimeters / metricUnits[preferences.displayUnit].millimeters);
}

function dimensionWithUnit(millimeters) {
  return `${displayMeasurement(millimeters)} ${preferences.displayUnit}`;
}

async function copyDimensions() {
  const entry = ensureSelectedModel();
  if (!entry?.fit) return;
  if (!entry.unit) return promptUnits(entry);
  const label = dimensionsLabel(entry.fit.size);
  try {
    await navigator.clipboard.writeText(label);
    toast('Dimensions copied.');
  } catch {
    const field = document.createElement('textarea');
    field.value = label;
    field.className = 'sr-only';
    field.setAttribute('readonly', '');
    (document.fullscreenElement ?? document.body).append(field);
    const focus = document.activeElement;
    field.select();
    let copied = false;
    try { copied = document.execCommand('copy'); } catch {}
    field.remove();
    focus?.focus({ preventScroll: true });
    toast(copied ? 'Dimensions copied.' : `Dimensions · ${label}`);
  }
}

function syncMeasurementHistory(entry) {
  renderMeasurementHistory(entry, { metric, dimension: dimensionWithUnit });
}

function estimatedVolumeLabel(cubicMillimeters) {
  const { displayUnit } = preferences;
  const volume = cubicMillimeters / metricUnits[displayUnit].millimeters ** 3;
  if (!Number.isFinite(volume)) return '—';
  const format = volume >= 1e6 || volume > 0 && volume < 0.001 ? scientificFormat : estimatedVolumeFormat;
  return `${format.format(volume)} ${displayUnit}³`;
}

function dimensionsLabel(span, unit = preferences.displayUnit) {
  const factor = metricUnits[unit].millimeters;
  return `${span.map(value => metric(value / factor)).join(' × ')} ${unit}`;
}

function applyAppearance() {
  const root = document.documentElement;
  const theme = preferences.appearance === 'system' ? (systemAppearance.matches ? 'dark' : 'light') : preferences.appearance;
  const changed = root.dataset.theme !== theme;
  root.dataset.theme = theme;
  root.dataset.background = preferences.background;
  root.dataset.motion = preferences.animations;
  root.dataset.grid = preferences.grid ? 'visible' : 'hidden';
  const color = preferences.modelColor === 'custom' ? preferences.customColor : null;
  if (color) root.style.setProperty('--preview-model', color);
  else root.style.removeProperty('--preview-model');
  if (changed) viewport?.setLighting(theme, preferences.lighting);
}

function applyViewerPreferences(viewer, previous) {
  const changed = (key) => previous?.[key] !== preferences[key];
  if (changed('quality')) viewer.setQuality?.(preferences.quality);
  if (changed('projection')) viewer.setProjection?.(preferences.projection);
  if (changed('surfaceMode')) viewer.setMode(preferences.surfaceMode);
  if (changed('mouseControls')) viewer.setNavigation?.(preferences.mouseControls);
  if (changed('animations')) viewer.setMotion?.(preferences.animations);
  if (changed('modelColor') || changed('customColor') || changed('filamentFinish')) {
    viewer.setAppearance?.({ mode: preferences.modelColor, color: preferences.customColor, finish: preferences.filamentFinish });
  }
  if (changed('autoRotate')) viewer.setAutoRotate(preferences.autoRotate);
  if (changed('grid')) viewer.setGrid(preferences.grid);
  if (changed('axes')) viewer.setAxes(preferences.axes);
  if (changed('shadows')) viewer.setShadows(preferences.shadows);
  if (changed('buildPlate')) viewer.setPlate(preferences.buildPlate);
  if (changed('lighting')) viewer.setLighting(document.documentElement.dataset.theme, preferences.lighting);
  const printer = activePrinter(preferences);
  const previousPrinter = previous && activePrinter(previous);
  if (printer.dimensions.some((size, index) => size !== previousPrinter?.dimensions[index])) {
    const [width, depth, height] = printer.dimensions;
    const fit = viewer.setBuildVolume?.({ width, depth, height });
    if (displayed && fit) displayed.fit = fit;
  }
}

function applyInterfacePreferences() {
  applyAppearance();
  const sizeChanged = document.documentElement.dataset.textSize !== preferences.textSize;
  document.documentElement.dataset.textSize = preferences.textSize;
  toolbar.syncLayout();
  windowElement.dataset.sidebarSide = preferences.sidebarSide;
  windowElement.dataset.sidebarIcons = preferences.sidebarIcons;
  for (const control of $$('[data-projection]')) {
    control.setAttribute('aria-pressed', String(control.dataset.projection === preferences.projection));
  }
  syncToolStates();
  $('#axis-key').hidden = !preferences.axes;
  const printer = activePrinter(preferences);
  $('#printer-label').textContent = printer.name;
  $('#printer-volume').textContent = dimensionsLabel(printer.dimensions, 'mm');
  $('.viewport-unit').textContent = preferences.displayUnit;
  showView(activeView);
  showMeasurement(...lastMeasurement);
  prep?.refreshMagnifier();
  syncMeasurementHistory(displayed);
  if (sizeChanged) updateInspectorLayout();
}

function syncToolStates() {
  markAction('solid', preferences.surfaceMode === 'solid');
  markAction('clay', preferences.surfaceMode === 'clay');
  markAction('wireframe', preferences.surfaceMode === 'wireframe');
  markAction('xray', preferences.surfaceMode === 'transparent');
  markAction('silhouette', preferences.surfaceMode === 'silhouette');
  markAction('grid', preferences.grid);
  markAction('axes', preferences.axes);
  markAction('shadows', preferences.shadows);
  markAction('plate', preferences.buildPlate);
  markAction('rotate', preferences.autoRotate);
  markAction('measure', pickMode === 'distance');
  markAction('angle', pickMode === 'angle');
  markAction('hole', pickMode === 'hole');
  markAction('lay-flat', pickMode === 'lay-flat');
  markAction('snap', snapMode === 'vertex');
  markAction('frame-selected', pickMode === 'frame-selection');
  markAction('bounds', dimensionGuide);
  markAction('overhang', diagnostics === 'overhang');
  markAction('orientation', diagnostics === 'orientation');
  markAction('section', sectionActive);
  markAction('highlight', settings.highlight);
  markAction('focus', focused);
  const { contactEnabled, magnifierEnabled, surfaceEnabled } = prep?.state() ?? {};
  markAction('bed-contact', Boolean(contactEnabled));
  markAction('magnifier', Boolean(magnifierEnabled));
  markAction('surface-select', Boolean(surfaceEnabled));
  syncFullscreen();
}

function updatePreferences(value) {
  const previous = preferences;
  preferences = normalizePreferences(value, approvedDefaults);
  applyInterfacePreferences();
  if (viewport) applyViewerPreferences(viewport, previous);
  const entry = files[selected];
  if (previous.automaticInspection && !preferences.automaticInspection) analysis?.abort();
  if (!viewport && entry === displayed && entry.model) entry.fit = unrenderedDimensions(entry);
  if (opened) renderInspector(entry, previous.displayUnit !== preferences.displayUnit);
  if (!previous.automaticInspection && preferences.automaticInspection && opened && entry === displayed) void analyze(entry, loadSequence);
  if (!savePreferences(preferences)) toast('Settings apply for this session. Local storage is unavailable.');
}

function setViewportMessage(message) {
  viewportMessage.textContent = message ?? '';
  viewportMessage.hidden = !message;
}

function toast(message) {
  clearTimeout(toastTimer);
  const element = $('#toast');
  element.textContent = message;
  element.hidden = false;
  toastTimer = setTimeout(() => { element.hidden = true; }, 4000);
}

function ensureViewport() {
  if (viewport) return viewport;
  try {
    viewport = createViewport($('#render-host'), {
      onMeasure: showMeasurement,
      onSurfacePick: index => prep?.onSurfacePick(index),
      onComponentFocus: index => {
        const entry = displayed;
        if (prep) void prep.onComponentFocus(index);
        else void ensurePreparation().then(controller => {
          if (entry === displayed) return controller?.onComponentFocus(index);
        });
      },
      onFrameSelected: () => setPickMode(null),
      onAnnotate: point => {
        if (displayed !== files[selected]) return;
        pickedNote = { entry: displayed, point };
        setPickMode(null);
        $('#annotation-text').value = '';
        openStudioDialog($('#note-dialog'));
      },
      onLayFlat: (rotation) => {
        const entry = files[selected];
        if (entry !== displayed) return;
        entry.transform.rotation = rotation;
        entry.transform.position[2] = 0;
        syncTransformForm(entry);
        refreshTransform(entry);
        saveVersion(entry, 'Lay face flat');
        setPickMode(null);
        toast('Face aligned to the build plate.');
      },
      onCameraChange: showView,
      onCameraOrientation: updateOrientation,
      onError: (message, kind) => {
        if (kind) reportCrash(kind);
        viewportError = message;
        if (opened && !pendingEntry) setViewportMessage(message ?? files[selected]?.error);
        if (!message) scheduleThumbnails();
      },
    });
    viewportError = null;
    applyViewerPreferences(viewport);
    viewport.setMeasurement(pickMode);
    viewport.setSnap(snapMode);
    viewport.setDimensionGuide(dimensionGuide);
    viewport.setDiagnostics(diagnostics, Number($('#overhang-angle').value));
    viewport.setFocusMode(focused);
    applySection();
    viewport.setExceed(true);
  } catch {
    reportCrash('webgl-unavailable');
    viewportError = '3D rendering is unavailable. Try a browser with WebGL 2 support and hardware acceleration enabled.';
    setViewportMessage(viewportError);
  }
  return viewport;
}

function createFileCard(entry, index, location) {
  const name = escape(entry.file.name);
  return `<button type="button" class="file-card" data-index="${index}" data-location="${location}" aria-pressed="${index === selected}" title="${name}">
    <span class="thumb">${entry.thumbnail ? `<img alt="" src="${entry.thumbnail}">` : icon('cube', 21)}</span>
    <span class="file-card-text"><b>${name}</b><small>${entry.format} · ${sizeLabel(entry.file.size)}</small></span>
  </button>`;
}

function renderFileLists({ reveal = false, focus } = {}) {
  const fileList = $('#file-list');
  const libraryList = $('#library-list');
  for (const [location, list] of [['preview', fileList], ['library', libraryList]]) {
    const firstNewFile = list.children.length;
    if (firstNewFile < files.length) {
      list.insertAdjacentHTML('beforeend', files.slice(firstNewFile).map((entry, index) =>
        createFileCard(entry, firstNewFile + index, location)).join(''));
    }
    for (const card of list.children) {
      const index = Number(card.dataset.index);
      card.setAttribute('aria-pressed', String(index === selected));
      const thumbnail = files[index].thumbnail;
      const frame = card.querySelector('.thumb');
      if (thumbnail && !frame.querySelector('img')) {
        const image = new Image();
        image.alt = '';
        image.src = thumbnail;
        frame.replaceChildren(image);
      }
    }
  }
  $('#file-count').textContent = files.length;
  if (reveal) {
    const card = fileList.querySelector('[aria-pressed=true]');
    if (card) {
      const tray = fileList.getBoundingClientRect();
      const bounds = card.getBoundingClientRect();
      if (bounds.left < tray.left) fileList.scrollLeft += bounds.left - tray.left - 2;
      else if (bounds.right > tray.right) fileList.scrollLeft += bounds.right - tray.right + 2;
    }
  }
  if (focus) $([`[data-location="${focus}"]`, `[data-index="${selected}"]`].join(''))?.focus({ preventScroll: true });
  for (const button of $$('[data-action="previous"], [data-action="next"]')) button.disabled = files.length < 2;
}

function rows(items, extraClass = '') {
  return `<dl class="info-rows ${extraClass}">${items.map(([label, markup, attrs = '']) =>
    `<div class="info-row"><dt>${label}</dt><dd ${attrs}>${markup}</dd></div>`).join('')}</dl>`;
}

function renderInformation(entry) {
  const stats = entry.stats;
  const span = entry.fit?.size;
  const dimensions = span && entry.unit ? dimensionsLabel(span) : '—';
  const overlay = $('#bounds-overlay');
  overlay.textContent = dimensions;
  overlay.hidden = !dimensionGuide || dimensions === '—';
  const volume = stats?.volume == null || !entry.unit
    ? '—'
    : estimatedVolumeLabel(stats.volume * physicalVolumeScale(entry.transform));
  renderTransformDimensions(entry);
  const name = escape(entry.file.name);
  const values = [
    ['File name', name, `title="${name}"`],
    ['Format · Size', `${entry.format} · ${sizeLabel(entry.file.size)}`],
    ['Dimensions', `${dimensions}${dimensions === '—' ? '' : toolCopyDimensions()}`, `class="measurement-value" title="${escape(dimensions)} (X × Y × Z in print coordinates)"`],
    ['Triangles', stats ? countFormat.format(stats.triangles) : '—'],
    ['Vertices', stats ? countFormat.format(stats.vertices) : '—'],
    ['Est. volume', volume, 'title="Sum of enclosed shell volumes"'],
  ];
  if (entry.exportValidation) values.push(['Last export', escape(entry.exportValidation)]);
  if (!entry.sample && entry.format.toLowerCase() !== modelFormat(entry.file)) values.push(['Recognition', `Identified as ${entry.format} from file content`]);
  if (entry.duplicate) values.push(['Fingerprint match', escape(entry.duplicate)]);
  if (entry.model?.unitless) {
    values.push(['Source units', `<select id="unit-input" aria-label="Source units">
      ${entry.unit ? '' : '<option value="" selected disabled>Choose units</option>'}${Object.entries(units).map(([unit, { label }]) =>
      `<option value="${unit}" ${entry.unit === unit ? 'selected' : ''}>${label}</option>`).join('')}</select>`]);
  } else if (entry.model?.sourceUnit) values.push(['File units', escape(entry.model.sourceUnit)]);
  const element = $('#model-information');
  const restoreFocus = document.activeElement?.id === 'unit-input';
  element.innerHTML = rows(values);
  if (restoreFocus) $('#unit-input')?.focus({ preventScroll: true });
}

function toolCopyDimensions() {
  return `<button type="button" class="icon-button copy-dimensions" data-action="copy-dimensions" title="Copy dimensions" aria-label="Copy dimensions">${icon('copy', 13)}</button>`;
}

function renderGeometry(entry) {
  const geometry = $('#geometry-status');
  const restoreFocus = document.activeElement?.classList.contains('issue-link');
  const stats = entry.stats;
  if (!stats) {
    const checking = entry.checking && !entry.checking.signal.aborted;
    const message = entry.error || entry.analysisError || (checking ? 'Checking mesh…' : !entry.model ? 'Waiting for model…' : '');
    geometry.innerHTML = message
      ? `<div class="status-banner">${icon(entry.error || entry.analysisError ? 'alert' : 'scan', 15)} ${escape(message)}</div>`
      : '';
    if (checking) {
      geometry.insertAdjacentHTML('beforeend', '<button type="button" class="button inspect-button" data-action="cancel-inspection">Cancel geometry checks</button>');
    } else if (entry.model && !entry.error) {
      geometry.insertAdjacentHTML('beforeend', `<button type="button" class="button inspect-button" data-action="inspect">${icon('scan', 14)} Run geometry checks</button>`);
    }
    return;
  }
  const topologyIssues = stats.openEdges + stats.nonManifoldEdges + stats.nonManifoldVertices + stats.degenerateFaces + stats.windingErrors;
  const status = stats.watertight ? 'Watertight mesh' : 'Geometry needs attention';
  const issues = [
    ['Parts', countFormat.format(stats.parts)],
    ['Open edges', countFormat.format(stats.openEdges)],
  ];
  if (stats.boundaryLoops > 0) issues.push(['Closed boundary loops', countFormat.format(stats.boundaryLoops)]);
  if (stats.nonManifoldEdges || stats.nonManifoldVertices) issues.push(['Non-manifold edges / vertices', `${stats.nonManifoldEdges} / ${stats.nonManifoldVertices}`]);
  if (stats.degenerateFaces) issues.push(['Degenerate faces', countFormat.format(stats.degenerateFaces)]);
  if (stats.windingErrors) issues.push(['Inconsistent edge winding', countFormat.format(stats.windingErrors)]);
  const highlight = topologyIssues || stats.parts > 1
    ? `<button type="button" class="issue-link" data-action="highlight">${settings.highlight ? 'Hide geometry highlights' : 'Highlight geometry on model'}</button>`
    : '';
  const explanations = [];
  if (stats.openEdges) explanations.push('Open edges mark places where the surface has no neighboring face.');
  if (stats.nonManifoldEdges || stats.nonManifoldVertices) explanations.push('Non-manifold connections make the inside and outside ambiguous.');
  if (stats.degenerateFaces) explanations.push('Degenerate faces have little or no surface area.');
  if (stats.windingErrors) explanations.push('Some neighboring faces point in conflicting directions.');
  if (stats.parts > 1) explanations.push('The mesh contains separate surfaces.');
  geometry.innerHTML = `
    <div class="status-banner ${stats.watertight ? 'good' : 'warn'}">${icon(stats.watertight ? 'check-circle' : 'alert', 15)} ${status}</div>
    ${rows(issues, 'geometry-rows')}${highlight}
    ${explanations.length ? `<p class="geometry-note">${explanations.join(' ')}</p>` : ''}
    <p class="geometry-note">Preliminary checks do not guarantee printability.</p>`;
  if (restoreFocus) geometry.querySelector('.issue-link')?.focus({ preventScroll: true });
}

function renderFit(entry) {
  const element = $('#fit-status');
  const note = $('#fit-note');
  const fits = entry.unit ? entry.fit?.fits : undefined;
  const clearance = clearanceFor(entry);
  $('#clearance-readout').innerHTML = clearance ? rows(clearance.map(([axis, low, high]) => [
    axis, `${displayMeasurement(low)} / ${displayMeasurement(high)} ${preferences.displayUnit}`,
    'title="Lower boundary / upper boundary. Negative values are outside the build volume."',
  ])) + '<p class="geometry-note">Lower / upper boundary. Negative values are outside.</p>'
    : '<p class="geometry-note">Load a model with confirmed units to check clearance.</p>';
  element.innerHTML = fits === true
    ? `<span class="fit-badge">${icon('check', 11)} Fits</span>`
    : fits === false
      ? `<span class="fit-badge warn">${icon('alert', 11)} Outside</span>`
      : '<span class="fit-badge pending">—</span>';
  note.hidden = fits !== false;
  if (note.hidden || !entry.fit?.bounds) {
    note.textContent = '';
    return;
  }
  const overflow = clearance.flatMap(([axis, low, high, extent]) => {
    const excess = -Math.min(low, high);
    return excess > buildVolumeTolerance(extent)
      ? [`${axis} by ${displayMeasurement(excess)} ${preferences.displayUnit}`]
      : [];
  });
  note.textContent = overflow.length
    ? `Outside the build volume on ${overflow.join(', ')}.`
    : 'Highlighted areas lie outside the current build volume.';
}

function clearanceFor(entry) {
  if (!entry.unit || !entry.fit?.bounds) return null;
  const { min, max } = entry.fit.bounds;
  return activePrinter(preferences).dimensions.map((extent, index) => {
    const lower = index === 2 ? 0 : -extent / 2;
    const tolerance = buildVolumeTolerance(extent);
    const gap = value => Math.abs(value) <= tolerance ? 0 : value;
    return ['XYZ'[index], gap(min[index] - lower), gap(lower + extent - max[index]), extent];
  });
}

function renderInspector(entry, editFields = false) {
  renderInformation(entry);
  renderGeometry(entry);
  renderFit(entry);
  renderReadiness(entry);
  renderMaterial(entry);
  renderSectionPosition(entry);
  if ($('#tolerance-dialog').open) renderTolerance(entry);
  if (editFields) syncTransformForm(entry);
}

function renderReadiness(entry) {
  const { stats, fit, unit } = entry;
  const notes = [];
  if (unit && fit?.fits === false) notes.push(`Model exceeds the ${activePrinter(preferences).name} build volume in its current position or orientation.`);
  if (stats) {
    if (stats.openEdges) notes.push(`${countFormat.format(stats.openEdges)} open edges may indicate holes.`);
    if (stats.nonManifoldEdges || stats.nonManifoldVertices) notes.push('The mesh has non-manifold connections.');
    if (stats.degenerateFaces) notes.push('Some triangles have little or no surface area.');
    if (stats.windingErrors) notes.push('Some neighboring faces face in conflicting directions.');
    if (stats.parts > 1) notes.push(`The mesh has ${countFormat.format(stats.parts)} separate parts.`);
    if (!stats.watertight && !notes.length) notes.push('The mesh does not form a closed surface.');
  }
  const checking = entry.checking && !entry.checking.signal.aborted;
  const error = entry.error || entry.analysisError;
  const complete = stats && unit && fit?.fits === true;
  const suspicious = unitSuggestions(entry, activePrinter(preferences).dimensions).length > 0;
  const status = error ? 'Analysis unavailable' : unit && fit?.fits === false ? 'Outside build volume'
    : stats && !stats.watertight ? 'Geometry issue detected' : notes.length || suspicious ? 'Review recommended'
    : !unit ? 'Choose source units' : checking ? 'Checking geometry…' : complete ? 'No issues detected' : 'Checks pending';
  const tone = notes.length || error || suspicious ? 'warn' : complete ? 'good' : '';
  $('#readiness-indicator').textContent = tone === 'warn' ? 'Review' : complete ? 'Checked' : '';
  $('#readiness-indicator').dataset.status = tone;
  const messages = [...notes];
  if (error) messages.push(error);
  if (complete && !notes.length) messages.push('The mesh is closed and fits the selected printer.');
  if (!unit) messages.push('Confirm source units for an accurate build-volume check.');
  $('#readiness-status').innerHTML = `<div class="status-banner ${tone}">${icon(tone === 'good' ? 'check-circle' : tone === 'warn' ? 'alert' : 'scan', 15)} ${status}</div>
    ${messages.length ? `<ul class="readiness-notes">${messages.map(note => `<li>${escape(note)}</li>`).join('')}</ul>` : ''}
    ${entry.model && !stats && !checking ? '<button type="button" class="button inspect-button" data-action="inspect">Run geometry checks</button>' : ''}
    <p class="geometry-note">Preliminary checks do not guarantee printability.</p>`;
  const printer = activePrinter(preferences);
  const suggestions = unitSuggestions(entry, printer.dimensions);
  const quickActions = recommend(entry);
  if (suggestions.length) quickActions.unshift({ action: 'scale-issues', label: 'Review unusual model dimensions' });
  if (!entry.sample && entry.model && entry.format.toLowerCase() !== modelFormat(entry.file)) {
    quickActions.push({ action: 'recognized-download', label: `Save a copy with the .${entry.format.toLowerCase()} extension` });
  }
  if (entry.duplicate) quickActions.push({ action: 'recent', label: 'Review matching files in Recent' });
  $('#preflight-actions').innerHTML = quickActions.map(({ action, issue, label }) => `
    <div><button type="button" class="issue-link" data-action="${action ?? 'select-warning'}"${action || !issue ? '' : ` data-issue="${issue}"`}>${label}</button>
    ${action && issue ? `<button type="button" class="icon-button" data-action="select-warning" data-issue="${issue}" aria-label="Highlight ${label.toLowerCase()}">${icon('eye', 14)}</button>` : ''}</div>`).join('');
}

function renderMaterial(entry) {
  const { material, customDensity } = preferences;
  const density = material === 'custom' ? customDensity : filamentMaterials[material].density;
  const volume = entry.stats?.volume;
  const weight = entry.unit && entry.stats?.watertight && volume != null
    ? volume * physicalVolumeScale(entry.transform) / 1000 * density
    : null;
  $('#estimate-material').value = material;
  $('#estimate-density-row').hidden = material !== 'custom';
  const densityInput = $('#estimate-density');
  if (document.activeElement !== densityInput) densityInput.value = customDensity;
  $('#material-weight').textContent = Number.isFinite(weight) ? `${metric(weight)} g` : '—';
  $('#material-note').textContent = weight != null
    ? `Solid volume at ${metric(density)} g/cm³. Infill and supports are excluded.`
    : 'Confirm the source units and run geometry checks on a closed mesh to estimate solid weight.';
}

function syncTransformForm(entry) {
  const { label, millimeters } = metricUnits[preferences.displayUnit];
  ['X', 'Y', 'Z'].forEach((axis, index) => {
    transformForm.elements.namedItem(`r${axis}`).value = entry.transform.rotation[index];
    const position = transformForm.elements.namedItem(`p${axis}`);
    position.value = Number((entry.transform.position[index] / millimeters).toPrecision(15));
    position.setAttribute('aria-label', `Position ${axis} in ${label.toLowerCase()}`);
  });
  $('#position-label').textContent = `Position (${preferences.displayUnit})`;
  transformForm.elements.namedItem('scale').value = scalePercent(entry);
  $('#unlock-scale').checked = entry.transform.unlocked;
  $('#axis-scale-row').hidden = !entry.transform.unlocked;
  const axes = entry.transform.axisScale ?? uniformAxes;
  for (const [index, axis] of [...'XYZ'].entries()) {
    transformForm.elements.namedItem(`s${axis}`).value = Number((axes[index] * entry.transform.scale * 100).toPrecision(12));
  }
  for (const input of transformForm.querySelectorAll('input[aria-invalid]')) input.removeAttribute('aria-invalid');
}

function syncInspectorVisibility() {
  $('#inspector').hidden = !inspectorVisible;
  const button = $('.window-buttons [data-action="inspector"]');
  button.setAttribute('aria-pressed', String(inspectorVisible));
  button.setAttribute('aria-expanded', String(inspectorVisible));
  positionViewMenu();
}

function setInspectorVisibility(visible) {
  inspectorVisible = visible;
  inspectorByLayout[compactPreview ? 'mobile' : 'desktop'] = visible;
  syncInspectorVisibility();
}

function updateInspectorLayout() {
  const overlay = opened && getComputedStyle($('#inspector')).getPropertyValue('--inspector-overlay').trim() === '1';
  const compact = compactInspector.matches || overlay;
  if (compact === compactPreview) return;
  compactPreview = compact;
  inspectorVisible = inspectorByLayout[compact ? 'mobile' : 'desktop'];
  syncInspectorVisibility();
}

function showView(view) {
  activeView = view;
  const viewMenu = $('#view-menu');
  const label = viewMenu.querySelector(`[data-view="${view}"]`)?.textContent.trim() ??
    (preferences.projection === 'orthographic' ? 'Orthographic' : 'Perspective');
  $('#current-view').textContent = label;
  const shortLabels = { Perspective: 'Persp.', Orthographic: 'Ortho', Isometric: 'Iso' };
  $('#current-view-label').textContent = shortLabels[label] ?? label;
  for (const button of $$('[data-view]')) {
    button.classList.toggle('active', button.dataset.view === view);
    button.setAttribute('aria-pressed', String(button.dataset.view === view));
  }
}

function showMeasurement(value, pickedPoints = 0, delta, points, message) {
  lastMeasurement = [value, pickedPoints, delta, undefined, message];
  if (value != null && points && displayed && ['distance', 'angle'].includes(pickMode)) {
    savedMeasurement = { entry: displayed, kind: pickMode, points };
    addMeasurement(displayed, pickMode, points);
    syncMeasurementHistory(displayed);
    touchRecent(displayed);
  }
  if (value == null) savedMeasurement = null;
  $('#save-measurement').disabled = savedMeasurement?.entry !== displayed || !displayed;
  const hint = $('#measure-hint');
  hint.dataset.kind = pickMode ?? '';
  hint.hidden = !['distance', 'angle', 'hole'].includes(pickMode);
  if (message) {
    hint.textContent = message;
    return;
  }
  if (pickMode === 'hole') {
    const unit = preferences.displayUnit;
    hint.textContent = value ? [
      `Estimated diameter ${displayMeasurement(value.diameter)} ${unit}`,
      value.depth == null ? 'Select the bottom or far rim' : `Depth ${displayMeasurement(value.depth)} ${unit}`,
    ].join(' · ') : [
      'Pick three spaced points on the rim',
      'Select a second rim point',
      'Select a third rim point',
    ][pickedPoints] ?? 'Select a point for the hole depth';
  } else if (pickMode === 'angle') {
    hint.textContent = value != null ? `${metric(value)}° · Select to measure again`
      : (['Select three points for an angle', 'Select the angle vertex', 'Select the third point', 'Select three distinct points'][pickedPoints]);
  } else if (value != null) {
    hint.textContent = `${displayMeasurement(value)} ${preferences.displayUnit} · Select to measure again`;
    if (delta) {
      const readout = document.createElement('span');
      readout.className = 'measurement-deltas';
      readout.textContent = delta.map((component, axis) => `Δ${'XYZ'[axis]} ${displayMeasurement(component)}`).join(' · ');
      hint.append(readout);
    }
  } else hint.textContent = pickedPoints ? 'Select the second point' : 'Select two points on the model';
}

function setPickMode(mode) {
  pickMode = mode;
  if (mode && inspectorVisible && compactPreview) setInspectorVisibility(false);
  $('#annotation-pick').hidden = mode !== 'annotate';
  const measureActive = mode === 'distance' || mode === 'angle';
  $('#measurement-controls').hidden = !measureActive;
  if (measureActive) $('#measurement-mode').value = mode;
  $('#face-hint').hidden = mode !== 'lay-flat' && mode !== 'frame-selection';
  $('#face-hint').textContent = mode === 'frame-selection' ? 'Select a triangle to frame' : 'Select the face to place down';
  viewport?.setMeasurement(mode);
  prep?.pickModeChanged(mode);
  showMeasurement(null);
  syncToolStates();
}

function markAction(action, value) {
  for (const button of $$('[aria-pressed][data-action]')) {
    if (button.dataset.action === action) button.setAttribute('aria-pressed', String(value));
  }
}

function toggleSetting(action) {
  const key = { plate: 'buildPlate', grid: 'grid', axes: 'axes', shadows: 'shadows' }[action];
  if (key) {
    updatePreferences({ ...preferences, [key]: !preferences[key] });
    return;
  }
  const active = !settings[action];
  settings[action] = active;
  markAction(action, active);
  const entry = files[selected];
  if (action === 'highlight') {
    selectedIssue = null;
    if (entry === displayed) viewport?.setIssues(active ? entry.stats?.highlights : null, entry.stats?.highlightOrigin);
    renderGeometry(entry);
    if (active && entry.stats && !Object.values(entry.stats.highlights).some((array) => array.length)) {
      toast('This model has no geometry issues to highlight.');
    }
  }
}

function unrenderedDimensions(entry) {
  return modelFitWithoutViewport(entry.viewModel ?? entry.model, entry.transform, activePrinter(preferences).dimensions);
}

function refreshTransform(entry) {
  if (entry !== displayed) return;
  prep?.invalidate();
  entry.fit = viewport?.setTransform(entry.transform) ?? unrenderedDimensions(entry);
  renderInformation(entry);
  renderFit(entry);
  renderReadiness(entry);
  renderMaterial(entry);
  renderSectionPosition(entry);
  syncMeasurementHistory(entry);
  prep?.modelReady();
}

function renderTransformDimensions(entry) {
  const original = entry.model?.dimensions;
  const { unit } = entry.transform;
  $('#transform-original-size').textContent = original && entry.unit ? dimensionsLabel([original.x, original.z, original.y].map(value => value * unit)) : '—';
  $('#transform-current-size').textContent = entry.fit?.size && entry.unit ? dimensionsLabel(entry.fit.size) : '—';
}

function resizePreview(width, height) {
  const area = shell.getBoundingClientRect();
  const maximumWidth = Math.max(380, area.width - 24);
  const maximumHeight = Math.max(260, area.height - 44);
  windowElement.style.setProperty('--preview-width', `${Math.min(maximumWidth, Math.max(640, width))}px`);
  windowElement.style.setProperty('--preview-height', `${Math.min(maximumHeight, Math.max(300, height))}px`);
  windowElement.dataset.resized = 'true';
}

function resetPreviewSize() {
  delete windowElement.dataset.resized;
  windowElement.style.removeProperty('--preview-width');
  windowElement.style.removeProperty('--preview-height');
}

function scalePercent(entry) {
  return Number((entry.transform.scale * 100).toPrecision(15));
}

function applyTransformField({ target: input }) {
  if (!(input instanceof HTMLInputElement) || !input.name) return;
  const entry = files[selected];
  if (!entry?.model || !entry.unit) return;
  const [kind, axis] = input.name;
  const unitFactor = kind === 'p' ? metricUnits[preferences.displayUnit].millimeters : 1;
  const value = input.valueAsNumber * unitFactor;
  const outsideScale = input.name === 'scale' && !isSupportedScale(value / 100, entry.transform.axisScale);
  if (!Number.isFinite(value) || outsideScale || !input.validity.valid || (kind === 'p' && !Number.isFinite(Math.fround(value)))) {
    if (input.value || input.validity.badInput) input.setAttribute('aria-invalid', 'true');
    else input.removeAttribute('aria-invalid');
    return;
  }
  input.removeAttribute('aria-invalid');
  if (input.name === 'scale') {
    if (entry.transform.scale === value / 100) return;
    entry.transform.scale = value / 100;
  } else {
    const axisValues = entry.transform[kind === 's' ? 'axisScale' : kind === 'r' ? 'rotation' : 'position'];
    const index = 'XYZ'.indexOf(axis);
    const next = kind === 's' ? value / 100 / entry.transform.scale : value;
    if (axisValues[index] === next) return;
    axisValues[index] = next;
  }
  if (input.name === 'scale') for (const [index, axis] of [...'XYZ'].entries()) {
    transformForm.elements.namedItem(`s${axis}`).value = Number((entry.transform.axisScale[index] * entry.transform.scale * 100).toPrecision(12));
  }
  entry.fit = null;
  refreshTransform(entry);
}

function restoreInvalidTransform(input) {
  if (!(input instanceof HTMLInputElement) || !input.name || (input.value && input.validity.valid && input.getAttribute('aria-invalid') !== 'true')) return;
  const entry = files[selected];
  if (input.hasAttribute('aria-invalid')) {
    toast(input.name[0] === 's' ? 'Enter a scale that keeps each axis between 0.1% and 10,000%.' : 'Enter a valid number.');
  }
  if (input.name === 'scale') input.value = scalePercent(entry);
  else {
    const [kind, axis] = input.name;
    const index = 'XYZ'.indexOf(axis);
    if (kind === 's') input.value = Number((entry.transform.axisScale[index] * entry.transform.scale * 100).toPrecision(12));
    else {
      const value = entry.transform[kind === 'r' ? 'rotation' : 'position'][index];
      input.value = kind === 'r' ? value : Number((value / metricUnits[preferences.displayUnit].millimeters).toPrecision(15));
    }
  }
  input.removeAttribute('aria-invalid');
}

function ensureModel(entry) {
  entry.used = ++usageCounter;
  if (entry.model) return Promise.resolve(entry.model);
  if (entry.loading) return entry.loading.promise;
  const controller = new AbortController();
  const loading = { controller };
  entry.loading = loading;
  const started = performance.now();
  loading.promise = loadModel(entry.file, entry.companions, { signal: controller.signal, detectedFormat: entry.format.toLowerCase() }).then((model) => {
    if (entry.loading !== loading) {
      releaseModel(model.object);
      throw new DOMException('The model load was interrupted.', 'AbortError');
    }
    entry.model = model;
    entry.loadMs = performance.now() - started;
    entry.error = null;
    return model;
  }).finally(() => {
    if (entry.loading === loading) entry.loading = null;
  });
  return loading.promise;
}

function cancelModelLoad(entry) {
  if (!entry?.loading) return;
  const { controller } = entry.loading;
  entry.loading = null;
  controller.abort();
}

function cancelPendingLoad() {
  cancelModelLoad(pendingEntry);
  pendingEntry = null;
}

function trimCachedModels() {
  const active = opened ? files[selected] : null;
  const cached = files.filter((entry) => entry.model && entry !== displayed && entry !== active && entry !== wipeEntry).sort((a, b) => b.used - a.used);
  let byteBudget = 44 * 1024 * 1024;
  cached.forEach((entry, index) => {
    byteBudget -= Math.max(entry.file.size, entry.model.memoryBytes) + (entry.repair?.variant ? entry.model.memoryBytes : 0);
    if (index >= 2 || byteBudget < 0) {
      if (entry.repair?.variant) releaseModel(entry.repair.variant.object, entry.model.object);
      releaseModel(entry.model.object);
      entry.model = null;
      entry.repair = null;
      entry.viewModel = null;
    }
  });
}

function queueThumbnail(entry) {
  if (entry.thumbnail || !entry.model) return;
  thumbnailQueue.add(entry);
  scheduleThumbnails();
}

function scheduleThumbnails(delay = 0) {
  if (!opened || !viewport || viewportError || thumbnailScheduled || !thumbnailQueue.size) return;
  thumbnailScheduled = true;
  const drawThumbnail = async () => {
    thumbnailScheduled = false;
    if (!opened || !viewport || viewportError) return;
    if (viewport.isMoving() || windowElement.getAnimations().length) {
      scheduleThumbnails(70);
      return;
    }
    const entry = thumbnailQueue.values().next().value;
    if (!entry) return;
    thumbnailQueue.delete(entry);
    if (entry.model) {
      thumbnailScheduled = true;
      try {
        entry.thumbnail = await viewport.thumbnail(entry.model.object, entry.model.bounds);
        touchRecent(entry);
        if (opened) renderFileLists();
      } catch {
        // The file card keeps its format icon if a thumbnail is unavailable.
      } finally {
        thumbnailScheduled = false;
      }
    }
    scheduleThumbnails();
  };
  if (delay) setTimeout(() => whenIdle(drawThumbnail), delay);
  else whenIdle(drawThumbnail);
}

async function analyze(entry, sequence) {
  if (entry.stats || (entry.checking && !entry.checking.signal.aborted)) return;
  const controller = new AbortController();
  analysis = controller;
  entry.checking = controller;
  entry.analysisError = null;
  renderGeometry(entry);
  renderReadiness(entry);
  setFileProgress('Checking geometry…');
  const started = performance.now();
  try {
    const stats = await analyzeGeometry((entry.viewModel ?? entry.model).object, { signal: controller.signal });
    if (controller.signal.aborted) return;
    entry.stats = stats;
    entry.analysisMs = performance.now() - started;
  } catch (error) {
    if (controller.signal.aborted) return;
    entry.analysisError = error.message;
  } finally {
    if (analysis === controller) analysis = null;
    if (entry.checking === controller) {
      entry.checking = null;
      if (sequence === loadSequence && !pendingEntry) {
        setFileProgress('');
        if (opened && controller.signal.aborted && entry === displayed) renderInspector(entry);
      }
    }
  }
  if (sequence !== loadSequence || displayed !== entry) return;
  if (opened) renderInspector(entry);
  if (settings.highlight) viewport?.setIssues(entry.stats?.highlights, entry.stats?.highlightOrigin);
}

async function displaySelection() {
  const entry = files[selected];
  if (!entry || !opened || entry === pendingEntry) return;
  if (entry === displayed && !pendingEntry && !viewportError) {
    renderInspector(entry);
    promptUnits(entry);
    return;
  }
  const sequence = ++loadSequence;
  prep?.invalidate();
  selectedIssue = null;
  if (filamentDialog.open) filamentDialog.close();
  cancelPendingLoad();
  analysis?.abort();
  pendingEntry = entry;
  entry.error = null;
  entry.analysisError = null;
  $('#preview-title').textContent = entry.file.name;
  $('#preview-title').title = entry.file.name;
  $('#preview-subtitle').textContent = `${entry.format} model · ${sizeLabel(entry.file.size)}`;
  renderInspector(entry, true);
  viewportElement.classList.toggle('is-loading', !entry.model);
  setViewportMessage(entry.model ? viewportError : null);
  setFileProgress(entry.model ? '' : 'Reading model…');
  const renderer = ensureViewport();
  try {
    if (entry.model) entry.used = ++usageCounter;
    const original = entry.model ?? await ensureModel(entry);
    const repair = entry.repaired ? await obtainRepair(entry) : null;
    const model = repair?.variant ?? original;
    if (sequence !== loadSequence || !opened) {
      trimCachedModels();
      return;
    }
    if (entry !== displayed || entry.viewModel !== model) {
      renderer?.setModel(null);
      renderer?.setTransform(entry.transform);
      entry.viewModel = model;
      entry.fit = renderer?.setModel(model.object, model.bounds) ?? unrenderedDimensions(entry);
    }
    displayed = entry;
    syncMeasurementHistory(entry);
    prep?.modelReady();
    viewport?.setAnnotations(entry.notes);
    touchRecent(entry, true);
    void inspectFingerprint(entry);
    renderer?.setExceed(Boolean(entry.unit));
    viewportElement.classList.remove('is-loading');
    setViewportMessage(viewportError);
    setFileProgress('');
    renderInspector(entry, true);
    if (settings.highlight) renderer?.setIssues(entry.stats?.highlights, entry.stats?.highlightOrigin);
    queueThumbnail(entry);
    if (preferences.automaticInspection) void analyze(entry, sequence);
    promptUnits(entry);
    trimCachedModels();
  } catch (error) {
    if (sequence !== loadSequence || !opened) return;
    renderer?.setModel(null);
    displayed = null;
    entry.error = error.message;
    entry.fit = null;
    viewportElement.classList.remove('is-loading');
    setViewportMessage(entry.error);
    setFileProgress('');
    renderInspector(entry);
  } finally {
    if (sequence === loadSequence) pendingEntry = null;
  }
}

function openPreview({ focus = true } = {}) {
  const wasClosed = !opened;
  if (wasClosed) {
    ++previewCycle;
    opened = true;
    if (shell.hidden) {
      shell.hidden = false;
      // Establish the closed style before the first transition out of display:none.
      windowElement.getBoundingClientRect();
    }
    dashboard.inert = true;
    windowElement.inert = false;
    shell.classList.add('is-open');
  }
  syncInspectorVisibility();
  updateInspectorLayout();
  renderFileLists({ reveal: true });
  void displaySelection();
  scheduleThumbnails();
  if (wasClosed && focus) windowElement.focus({ preventScroll: true });
}

async function toggleFullscreen() {
  if (!opened || fullscreenPending) return;
  const cycle = previewCycle;
  fullscreenPending = true;
  try {
    if (document.fullscreenElement === windowElement) await document.exitFullscreen();
    else if (windowElement.classList.contains('fullscreen-fallback')) windowElement.classList.remove('fullscreen-fallback');
    else {
      await windowElement.requestFullscreen();
      if (!opened || previewCycle !== cycle) await document.exitFullscreen();
    }
  } catch {
    if (opened && previewCycle === cycle && document.fullscreenElement !== windowElement) {
      windowElement.classList.add('fullscreen-fallback');
    }
  } finally {
    fullscreenPending = false;
    syncFullscreen();
  }
}

function syncFullscreen() {
  markAction('fullscreen', document.fullscreenElement === windowElement || windowElement.classList.contains('fullscreen-fallback'));
}

function closePreview() {
  if (!opened) return;
  opened = false;
  prep?.invalidate();
  if (filamentDialog.open) filamentDialog.close();
  setFocus(false);
  toggleTools(false);
  if (unitDialog.open) unitDialog.close();
  const cycle = ++previewCycle;
  toggleViews(false);
  shell.classList.remove('is-open');
  windowElement.inert = true;
  dashboard.inert = false;
  renderFileLists({ focus: 'library' });
  const finishClose = () => {
    if (opened || cycle !== previewCycle) return;
    ++loadSequence;
    cancelPendingLoad();
    analysis?.abort();
    shell.hidden = true;
    viewportElement.classList.remove('is-loading');
    windowElement.classList.remove('fullscreen-fallback');
    if (document.fullscreenElement === windowElement) void document.exitFullscreen().catch(() => {});
    syncFullscreen();
    viewport?.setModel(null);
    displayed = null;
    trimCachedModels();
    if (viewportError && viewport) {
      viewport.dispose();
      viewport = null;
    }
  };
  const transitions = [windowElement, $('.scrim')].flatMap((element) => element.getAnimations());
  if (transitions.length) void Promise.allSettled(transitions.map((animation) => animation.finished)).then(finishClose);
  else finishClose();
}

function selectFile(index, { preview = opened, focus } = {}) {
  selected = (index + files.length) % files.length;
  if (unitDialog.open && unitEntry !== files[selected]) unitDialog.close();
  renderFileLists({ reveal: preview, focus });
  if (preview) openPreview();
}

async function addFiles(incoming, { initialPosition } = {}) {
  if (!incoming.length) return;
  const request = ++importSequence;
  const requestedEntry = files[selected];
  setFileProgress('Recognizing files…');
  const results = await Promise.all(incoming.map(async file => {
    try { return { file, format: await recognizeModel(file) }; }
    catch { return { file, format: modelFormat(file) }; }
  }));
  const newestRequest = request === importSequence;
  if (newestRequest) setFileProgress('');
  const models = results.filter(({ file, format }) => format && (format !== modelFormat(file) || isModelFile(file)));
  if (!models.length) {
    if (!newestRequest) return;
    const current = requestedEntry;
    if ((current?.format === 'GLTF' || current?.format === 'GLB') && !current.model) {
      const byPath = new Map([...current.companions, ...incoming].map((file) => [file.webkitRelativePath || file.name, file]));
      current.companions = [...byPath.values()];
      if (pendingEntry === current) cancelPendingLoad();
      else cancelModelLoad(current);
      if (files[selected] === current) openPreview();
      toast('Added companion files for this model.');
      return;
    }
    toast('Choose an STL, 3MF, OBJ, GLB or GLTF file.');
    return;
  }
  const first = files.length;
  const companions = results.filter(item => !models.includes(item)).map(item => item.file);
  files.push(...models.map(({ file, format }) => {
    const entry = entryFor(file, companions, false, format);
    if (initialPosition) {
      entry.transform.position = [...initialPosition];
      initializeHistory(entry);
    }
    return entry;
  }));
  if (newestRequest) selectFile(first, { preview: true });
  else renderFileLists({ reveal: opened });
}

function toggleViews(next) {
  const menu = $('#view-menu');
  const show = next ?? menu.hidden;
  if (show === !menu.hidden) return;
  const trigger = $('.view-menu-button');
  const restoreFocus = !show && menu.contains(document.activeElement);
  if (show) toggleTools(false);
  menu.hidden = !show;
  trigger.setAttribute('aria-expanded', String(show));
  if (show) {
    positionViewMenu();
    menu.scrollTop = 0;
  }
  if (restoreFocus) trigger.focus({ preventScroll: true });
}

function positionViewMenu() {
  const menu = $('#view-menu');
  if (menu.hidden) return;
  menu.style.removeProperty('--camera-menu-shift');
  const margin = windowElement.getBoundingClientRect().left + 6;
  const overflow = margin - menu.getBoundingClientRect().left;
  if (overflow > 0) menu.style.setProperty('--camera-menu-shift', `${overflow}px`);
}

function promptUnits(entry) {
  if (entry.unit || $('dialog[open]')) return;
  unitEntry = entry;
  $('#unit-file-name').textContent = entry.file.name;
  $('#unit-dialog-select').value = 'mm';
  if (document.fullscreenElement) document.fullscreenElement.append(unitDialog);
  unitDialog.showModal();
}

function chooseSourceUnit(entry, unit) {
  if (!Object.hasOwn(units, unit)) return;
  const first = !entry.unit && !entry.versions[0].unit;
  entry.unit = unit;
  entry.transform.unit = units[unit].millimeters;
  if (entry === displayed) viewport?.setExceed(true);
  refreshTransform(entry);
  if (first) entry.versions[0] = snapshot(entry, 'Original');
  else saveVersion(entry, 'Source units');
  touchRecent(entry);
}

async function openHandoff(entry) {
  const cycle = previewCycle;
  const sequence = loadSequence;
  if (entry === displayed && !entry.unit) return promptUnits(entry);
  const { position, rotation, scale, axisScale } = entry.transform;
  const hasChanges = position.some(Boolean) || rotation.some(angle => angle % 360) || scale !== 1
    || axisScale.some(factor => factor !== 1) || entry.repaired;
  const convertedUnits = entry.model?.unitless && entry.unit !== 'mm';
  const mismatchedFormat = modelFormat(entry.file) !== entry.format.toLowerCase();
  const usePreparedModel = Boolean(hasChanges || convertedUnits);
  const openedNatively = !usePreparedModel && !mismatchedFormat && await openInBambuStudio(entry.file);
  if (openedNatively || !opened || previewCycle !== cycle || loadSequence !== sequence || entry !== files[selected]) return;
  handoffEntry = entry;
  const canPrepare = entry === displayed && Boolean(entry.fit && entry.unit);
  let note = usePreparedModel && canPrepare
    ? 'Download the prepared 3MF to carry the size and placement you see here into Bambu Studio.'
    : 'Download a file, then import it in Bambu Studio.';
  if (convertedUnits && canPrepare) note += ' The 3MF records the dimensions in millimeters.';
  if (entry.format === 'GLTF') note += ' Keep any companion buffers and textures beside it.';
  if (entry.format === 'GLTF' || entry.format === 'GLB') {
    note += ` If your Bambu Studio version cannot open ${entry.format}, choose a transformed 3MF.`;
  }
  if (entry.model?.hasOriginalMaterial) note += ' Transformed exports contain geometry only. Download the original for its material data.';
  if (mismatchedFormat) note += ' This file’s extension differs from its detected format. The corrected copy keeps the original file data.';
  $('#handoff-note').textContent = note;
  $('#handoff-recognized').hidden = !mismatchedFormat;
  $('#handoff-recognized-label').textContent = `Download .${entry.format.toLowerCase()} copy`;
  const original = $('[data-action="handoff-download"]');
  const prepared = $('#handoff-transformed');
  prepared.hidden = !canPrepare;
  const preferred = usePreparedModel && canPrepare ? prepared : mismatchedFormat ? $('#handoff-recognized') : original;
  const options = $('#handoff-options');
  options.querySelector('.primary')?.classList.remove('primary');
  preferred.classList.add('primary');
  options.prepend(preferred);
  openStudioDialog(handoffDialog);
}

function downloadRecognizedCopy(entry) {
  const name = entry.file.name.replace(/\.[^.]+$/, '') || entry.file.name;
  downloadOriginal(new File([entry.file], `${name}.${entry.format.toLowerCase()}`, { type: entry.file.type }));
}

async function exportTransformed(entry, format = 'stl') {
  if (exporting.has(entry)) return;
  if (!entry.unit) {
    promptUnits(entry);
    return;
  }
  if (displayed !== entry || !entry.viewModel || !entry.fit?.size) {
    toast('Load a model before exporting.');
    return;
  }
  exporting.add(entry);
  try {
    const object = viewport?.exportObject() ?? printModelForExport(entry.viewModel, entry.transform);
    const expectedFit = entry.fit;
    const watertight = entry.stats?.watertight;
    toast('Creating and validating the export…');
    let data;
    if (format === '3mf') {
      const { exportThreeMf } = await import('./export-3mf.js');
      data = await exportThreeMf(object);
    } else {
      const { exportBinaryStl } = await import('./export.js');
      data = exportBinaryStl(object);
    }
    const name = entry.file.name.replace(/\.[^.]+$/, '');
    const file = new File([data], `${name}-transformed.${format}`, { type: format === '3mf' ? 'model/3mf' : 'model/stl' });
    const validated = await validateExport(file, object, expectedFit, { watertight });
    entry.exportValidation = validated.stats ? `${format.toUpperCase()} dimensions and geometry checked` : `${format.toUpperCase()} dimensions checked`;
    if (displayed === entry && files[selected] === entry) renderInformation(entry);
    downloadOriginal(file);
    toast(validated.stats ? `${format.toUpperCase()} exported. Dimensions and geometry checked.`
      : `${format.toUpperCase()} exported. Dimensions checked. ${validated.analysisError}`);
  } catch (error) {
    toast(error instanceof Error ? error.message : `The transformed ${format.toUpperCase()} could not be exported.`);
  } finally {
    exporting.delete(entry);
  }
}

function touchRecent(entry, markViewed = false) {
  if (entry.sample) return;
  if (markViewed) entry.viewed = Date.now();
  if (!entry.viewed) return;
  const companions = ['GLB', 'GLTF', 'OBJ'].includes(entry.format) ? entry.companions.filter(file => !isModelFile(file)) : [];
  void saveRecent({ ...entry, companions }).then(saved => {
    if (!saved && markViewed) toast('There is not enough space to keep this model in Recent files.');
  }).catch(() => {
    if (recentStorageWarning) return;
    recentStorageWarning = true;
    toast('Recent files could not be saved in this browser.');
  });
}

function openStudioDialog(dialog) {
  if (dialog.open) return;
  if (document.fullscreenElement) document.fullscreenElement.append(dialog);
  dialog.showModal();
}

const aiQuestions = {
  readiness: 'Explain these inspection results and give me a short list of checks before printing.',
  scale: 'Help me check the source units and decide whether the model fits the selected printer at its intended size.',
  handoff: 'Walk me through importing this model into Bambu Studio and keeping its intended physical dimensions.',
};

function renderAiProvider() {
  const provider = aiProviders[aiSelector.value];
  $('#ai-launch').href = provider.url;
  $('#ai-launch-label').textContent = `Open ${provider.name}`;
  $('#ai-status').hidden = true;
}

function renderAiQuestion() {
  const topic = $('#ai-topic').value;
  const editing = topic === 'edit';
  $('#ai-edit-request').hidden = !editing;
  $('#ai-edit').hidden = !editing;
  const entry = files[selected] === displayed ? displayed : null;
  const printer = activePrinter(preferences);
  const printerName = preferences.printer === 'custom' ? 'Custom printer' : printer.name;
  const question = editing ? $('#ai-request').value.trim() || 'Help me plan a placement or scale change.' : aiQuestions[topic];
  const lines = [question, '', `${printerName} build volume: ${dimensionsLabel(printer.dimensions, 'mm')}.`];
  if (entry?.model) {
    lines.push(`Model format: ${entry.format}.`);
    if (entry.unit && entry.fit) {
      lines.push(`Model dimensions (X × Y × Z): ${dimensionsLabel(entry.fit.size, 'mm')}.`);
      lines.push(entry.fit.fits ? 'The current placement fits the build volume.' : 'The current placement exceeds the build volume.');
      if (editing) {
        lines.push(`Current X, Y, Z rotation fields (degrees): ${entry.transform.rotation.join(', ')}.`,
          `Current X, Y, Z position (mm): ${entry.transform.position.join(', ')}. Z is the height of the lowest point.`);
      }
    } else if (entry.model.unitless) lines.push('The unitless model’s source units still need confirmation.');
    if (entry.stats) {
      const { triangles, parts, openEdges, nonManifoldEdges, nonManifoldVertices, degenerateFaces, windingErrors, watertight } = entry.stats;
      lines.push(`Geometry: ${countFormat.format(triangles)} triangles, ${countFormat.format(parts)} connected parts.`,
        `Open edges: ${openEdges}. Non-manifold edges: ${nonManifoldEdges}. Non-manifold vertices: ${nonManifoldVertices}.`,
        `Degenerate faces: ${degenerateFaces}. Inconsistent edge winding: ${windingErrors}.`,
        watertight ? 'The preliminary mesh check found a watertight surface.' : 'The preliminary mesh check found geometry issues.');
    } else lines.push('Geometry inspection results are unavailable.');
  }
  lines.push('', ...(editing ? aiEditInstructions : ['Keep recommendations preliminary and explain which checks I should run in the slicer.']));
  $('#ai-question').value = lines.join('\n');
  $('#ai-status').hidden = true;
}

async function copyAiQuestion() {
  const question = $('#ai-question');
  const status = $('#ai-status');
  const name = aiProviders[aiSelector.value].name;
  try {
    await navigator.clipboard.writeText(question.value);
    status.textContent = `Prompt copied. Paste it into ${name}.`;
  } catch {
    question.focus();
    question.select();
    status.textContent = 'Prompt selected. Use your device’s Copy command.';
  }
  status.hidden = false;
}

function showAiEditReview(lines = []) {
  const review = $('#ai-edit-review');
  review.replaceChildren(...lines.map(line => {
    const row = document.createElement('p');
    row.textContent = line;
    return row;
  }));
  review.hidden = lines.length === 0;
  $('[data-action="apply-ai-edit"]').disabled = !reviewedAiEdit;
}

function invalidateAiEdit() {
  reviewedAiEdit = null;
  showAiEditReview();
}

function reviewAiEdit() {
  invalidateAiEdit();
  const entry = displayed;
  if (!entry?.unit || entry !== files[selected] || !entry.viewModel) {
    showAiEditReview(['Open a model and confirm its source units before reviewing an edit.']);
    return;
  }
  try {
    const transform = planAiTransform($('#ai-response').value, entry.transform);
    const printer = activePrinter(preferences);
    const fit = modelFitWithoutViewport(entry.viewModel, transform, printer.dimensions);
    if (!fit.size.every(Number.isFinite)) throw new Error('The proposed dimensions exceed the supported range.');
    reviewedAiEdit = { entry, model: entry.viewModel, before: JSON.stringify(entry.transform), transform };
    const { rotation, position, scale } = transform;
    showAiEditReview([
      entry.file.name,
      `Dimensions: ${dimensionsLabel(entry.fit.size, 'mm')} → ${dimensionsLabel(fit.size, 'mm')}`,
      `Rotation: ${rotation.map(metric).join(' / ')}°`,
      `Position: ${dimensionsLabel(position, 'mm')}`,
      `Uniform scale: ${metric(scale * 100)}%`,
      fit.fits ? `Fits ${printer.name} at this placement.` : `Outside the ${printer.name} build volume.`,
    ]);
  } catch (error) {
    invalidateAiEdit();
    showAiEditReview([error.message]);
  }
}

function applyAiEdit() {
  const plan = reviewedAiEdit;
  if (!plan) return;
  const { entry, model, before, transform } = plan;
  invalidateAiEdit();
  if (entry !== displayed || entry !== files[selected] || entry.viewModel !== model ||
      before !== JSON.stringify(entry.transform)) {
    showAiEditReview(['The model changed. Review the edit again before applying it.']);
    return;
  }
  entry.transform = transform;
  syncTransformForm(entry);
  refreshTransform(entry);
  saveVersion(entry, 'AI placement edit');
  $('#ai-response').value = '';
  aiDialog.close();
  toast('Edit applied. Use Undo to restore the previous placement.');
}

async function showRecent({ focusStar } = {}) {
  openStudioDialog(recentDialog);
  const request = ++recentRequest;
  const list = $('#recent-list');
  const status = $('#recent-note');
  status.textContent = 'Star frequently used models to keep them at the top on this device.';
  list.textContent = 'Loading recent files…';
  try {
    const records = await listRecent();
    if (!recentDialog.open || request !== recentRequest) return;
    list.replaceChildren();
    if (!records.length) list.textContent = 'Models you open will appear here.';
    let activeSection;
    for (const record of records) {
      const section = record.starred ? 'Starred' : 'Recent';
      if (records[0].starred && activeSection !== section) {
        const heading = document.createElement('h3');
        heading.className = 'recent-section-heading';
        heading.textContent = activeSection ? 'Other recent files' : section;
        list.append(heading);
        activeSection = section;
      }
      const row = document.createElement('div');
      row.className = 'recent-row';
      row.innerHTML = `<button type="button" class="recent-file"><span class="recent-thumb">${icon('cube', 19)}</span><span class="recent-title"><strong></strong><small></small></span></button>
        <button type="button" class="icon-button recent-star" aria-pressed="${Boolean(record.starred)}">${icon('star', 17)}</button>
        <button type="button" class="icon-button recent-remove">${icon('x', 15)}</button>`;
      const open = row.querySelector('.recent-file');
      const star = row.querySelector('.recent-star');
      const remove = row.querySelector('.recent-remove');
      row.querySelector('strong').textContent = record.file.name;
      row.querySelector('small').textContent = `${record.format ?? modelFormat(record.file).toUpperCase()} · ${sizeLabel(record.file.size)}`;
      if (record.thumbnail) {
        const thumbnail = new Image();
        thumbnail.alt = '';
        thumbnail.src = record.thumbnail;
        row.querySelector('.recent-thumb').replaceChildren(thumbnail);
      }
      open.addEventListener('click', () => {
        let index = files.findIndex(entry => !entry.sample && recentId(entry.file) === record.id);
        if (index < 0) {
          const entry = entryFor(record.file, record.companions, false, record.format ?? modelFormat(record.file), record);
          entry.fingerprint = record.fingerprint;
          entry.thumbnail = record.thumbnail;
          index = files.push(entry) - 1;
        }
        const alreadyDisplayed = displayed === files[index];
        recentDialog.close();
        selectFile(index, { preview: true });
        if (alreadyDisplayed) touchRecent(displayed, true);
      });
      star.setAttribute('aria-label', `Star ${record.file.name}`);
      star.title = record.starred ? 'Remove star' : 'Star model';
      star.addEventListener('click', async () => {
        star.disabled = true;
        try {
          if (!await setRecentStar(record.id, !record.starred)) throw new Error();
          if (recentDialog.open) await showRecent({ focusStar: record.id });
        } catch {
          star.disabled = false;
          status.textContent = 'Could not change the star. Try again.';
        }
      });
      remove.setAttribute('aria-label', `Remove ${record.file.name} from recent files`);
      remove.addEventListener('click', async () => {
        remove.disabled = true;
        for (const entry of files) {
          if (!entry.sample && recentId(entry.file) === record.id) entry.viewed = null;
        }
        try {
          await removeRecent(record.id);
          if (recentDialog.open) void showRecent();
        } catch {
          remove.disabled = false;
          status.textContent = 'Could not remove the recent file. Try again.';
        }
      });
      list.append(row);
      if (record.id === focusStar) star.focus({ preventScroll: true });
    }
  } catch {
    if (recentDialog.open && request === recentRequest) list.textContent = 'Recent files are unavailable in this browser.';
  }
}

function toggleTools(next, focusSearch = true) {
  const menu = $('#tools-menu');
  const show = next ?? menu.hidden;
  if (show === !menu.hidden) return;
  const button = $('[data-action="tools"]');
  const restoreFocus = !show && menu.contains(document.activeElement);
  if (show) toggleViews(false);
  menu.hidden = !show;
  button.setAttribute('aria-expanded', String(show));
  if (show) toolbar.search(focusSearch);
  else if (restoreFocus) button.focus({ preventScroll: true });
}

function renderSectionPosition(entry) {
  if (!sectionActive) return;
  const input = $('#section-depth');
  const percent = Number(input.value);
  const axis = $('#section-axis').value;
  const index = 'xyz'.indexOf(axis);
  const bounds = entry?.unit && entry.fit?.bounds;
  const coordinate = bounds ? bounds.min[index] + percent / 100 * (bounds.max[index] - bounds.min[index]) : null;
  const value = coordinate === null ? `${percent}%` : `${displayMeasurement(coordinate)} ${preferences.displayUnit}`;
  $('#section-percent').textContent = value;
  input.setAttribute('aria-valuetext', `${axis.toUpperCase()} ${value}`);
}

function applySection() {
  renderSectionPosition(files[selected]);
  viewport?.setCrossSection(sectionActive ? {
    axis: $('#section-axis').value, fraction: Number($('#section-depth').value) / 100, reverse: sectionReverse,
  } : null);
}

function revealFocusExit() {
  if (!focused) return;
  windowElement.classList.add('show-focus-exit');
  clearTimeout(focusTimer);
  focusTimer = setTimeout(() => windowElement.classList.remove('show-focus-exit'), 3000);
}

function setFocus(enabled) {
  if (focused === enabled) return;
  focused = enabled;
  markAction('focus', enabled);
  viewport?.setFocusMode(enabled);
  document.body.classList.toggle('focus-preview', enabled);
  windowElement.classList.toggle('focus-mode', enabled);
  if (enabled) {
    if (filamentDialog.open) filamentDialog.close();
    windowElement.focus({ preventScroll: true });
    revealFocusExit();
  } else {
    clearTimeout(focusTimer);
    windowElement.classList.remove('show-focus-exit');
    if (opened) $('[data-action="tools"]').focus({ preventScroll: true });
  }
}

async function compareModels() {
  openStudioDialog(comparisonDialog);
  const request = ++comparisonRequest;
  try {
    const { openComparison } = await import('./comparison.js');
    if (comparisonDialog.open && request === comparisonRequest) {
      stopComparison?.();
      stopComparison = openComparison(comparisonDialog, [...files], selected, {
        formatDimensions: dimensionsLabel,
        formatVolume: estimatedVolumeLabel,
        formatArea: value => `${metric(value / metricUnits[preferences.displayUnit].millimeters ** 2)} ${preferences.displayUnit}²`,
      });
    }
  } catch {
    $('#compare-summary').textContent = 'Comparison could not load. Close this window and try again.';
  }
}

function syncFilament() {
  const color = preferences.modelColor === 'custom' ? preferences.customColor : '#a4a4a4';
  $('#filament-color').value = color;
  $('#filament-finish').value = preferences.filamentFinish;
  for (const button of $$('[data-filament-color]')) {
    button.setAttribute('aria-pressed', String(preferences.modelColor === 'custom' && button.dataset.filamentColor === color));
  }
}

function setFilament(patch) {
  updatePreferences({ ...preferences, modelColor: 'custom', customColor: $('#filament-color').value, ...patch });
  syncFilament();
}

async function exportScreenshot(event) {
  event.preventDefault();
  const entry = displayed;
  const button = event.submitter;
  const status = $('#screenshot-note');
  const dialog = $('#screenshot-dialog');
  if (button) button.disabled = true;
  status.textContent = 'Rendering PNG…';
  try {
    if (!entry || !viewport) throw new Error('Load a model before exporting a screenshot.');
    const blob = await viewport.capture({
      maxEdge: Number($('#screenshot-size').value),
      transparent: $('#screenshot-transparent').checked,
      background: getComputedStyle(document.documentElement).getPropertyValue('--viewport-solid').trim(),
    });
    downloadOriginal(new File([blob], `${entry.file.name.replace(/\.[^.]+$/, '')}-preview.png`, { type: 'image/png' }));
    dialog.close();
    toast('Screenshot exported.');
  } catch (error) {
    status.textContent = error.message || 'The screenshot could not be exported.';
  } finally {
    if (button) button.disabled = false;
  }
}

const actions = {
  files: () => fileInput.click(),
  settings: () => settingsPanel.open(),
  'settings-toolbar': () => openFromSettings(() => toolbar.open()),
  'settings-shortcuts': () => openFromSettings(() => toolbar.open('shortcuts')),
  'settings-watch': () => openFromSettings(() => openStudioDialog($('#watch-dialog'))),
  'settings-install': () => openFromSettings(() => installPanel.open()),
  'ask-ai': () => { invalidateAiEdit(); renderAiProvider(); renderAiQuestion(); openStudioDialog(aiDialog); },
  'copy-ai': copyAiQuestion,
  'preview-ai-edit': reviewAiEdit,
  'apply-ai-edit': applyAiEdit,
  recent: showRecent,
  tools: button => toggleTools(undefined, !button || !matchMedia('(pointer: coarse)').matches),
  'customize-tools': () => toolbar.open(),
  'cycle-sidebar': () => toolbar.cycle(),
  'confirm-units': () => promptUnits(files[selected]),
  'scale-issues': openScaleCheck,
  'apply-source-unit': button => {
    chooseSourceUnit(files[selected], button.dataset.unitChoice);
    $('#preflight-scale-dialog').close();
  },
  'select-warning': button => {
    const entry = files[selected];
    if (displayed !== entry || !entry.stats) return;
    const issue = button.dataset.issue;
    selectedIssue = selectedIssue === issue ? null : issue;
    settings.highlight = false;
    markAction('highlight', false);
    viewport?.setIssues(selectedIssue ? { [selectedIssue]: entry.stats.highlights[selectedIssue] } : null, entry.stats.highlightOrigin);
    toast(selectedIssue ? 'Geometry warning highlighted on the model.' : 'Geometry warning highlight cleared.');
  },
  'recognized-download': () => downloadRecognizedCopy(files[selected]),
  versions: () => {
    const entry = ensureSelectedModel();
    if (!entry) return;
    renderVersions(entry);
    openStudioDialog($('#versions-dialog'));
  },
  'restore-version': button => restoreVersion(Number(button.dataset.indexVersion)),
  'undo-model': () => restoreVersion(files[selected].version - 1),
  'redo-model': () => restoreVersion(files[selected].version + 1),
  'before-after': () => showWipe(),
  repair: () => showWipe(true),
  'apply-repair': applyRepair,
  'size-reference': () => {
    const entry = ensureSelectedModel();
    if (!entry?.fit?.size) return;
    if (!entry.unit) return promptUnits(entry);
    renderSizeReference(entry);
    openStudioDialog($('#size-reference-dialog'));
  },
  tolerance: () => {
    const entry = ensureSelectedModel();
    if (!entry) return;
    renderTolerance(entry);
    openStudioDialog($('#tolerance-dialog'));
    if (!entry.stats) void analyze(entry, loadSequence);
  },
  annotations: () => {
    const entry = ensureSelectedModel();
    if (!entry) return;
    renderAnnotationsList(entry);
    openStudioDialog($('#annotations-dialog'));
  },
  'pick-note': () => {
    $('#annotations-dialog').close();
    setPickMode('annotate');
  },
  'pin-measurement': () => {
    const entry = files[selected];
    if (savedMeasurement?.entry !== entry) return;
    const { points, kind } = savedMeasurement;
    if (addNote(entry, { points, kind, text: kind === 'angle' ? 'Angle' : 'Distance' })) savedMeasurement = null;
    $('#save-measurement').disabled = savedMeasurement?.entry !== entry;
    renderAnnotationsList(entry);
  },
  'show-note': button => {
    const entry = files[selected];
    viewport?.setAnnotations(entry.notes, Number(button.dataset.noteIndex));
    $('#annotations-dialog').close();
  },
  'remove-note': button => {
    const entry = files[selected];
    entry.notes.splice(Number(button.dataset.noteIndex), 1);
    viewport?.setAnnotations(entry.notes);
    saveVersion(entry, 'Remove annotation');
    renderAnnotationsList(entry);
  },
  watch: () => openStudioDialog($('#watch-dialog')),
  'choose-watch': () => downloadWatch.choose(),
  'stop-watch': () => downloadWatch.stop(),
  performance: viewPerformance,
  measure: () => setPickMode(pickMode === 'distance' ? null : 'distance'),
  angle: () => setPickMode(pickMode === 'angle' ? null : 'angle'),
  'clear-measurement': () => { viewport?.clearMeasurement(); showMeasurement(null); },
  'lay-flat': () => setPickMode(pickMode === 'lay-flat' ? null : 'lay-flat'),
  snap: () => {
    setSnap(snapMode === 'vertex' ? 'surface' : 'vertex');
  },
  rendering: () => {
    const controls = $('#render-modes');
    controls.hidden = !controls.hidden;
    markAction('rendering', !controls.hidden);
  },
  transform: () => {
    setInspectorVisibility(true);
    const panel = $('#model-transform');
    panel.open = true;
    panel.scrollIntoView({ block: 'nearest' });
  },
  'drop-plate': () => {
    const entry = ensureSelectedModel();
    if (!entry || entry.transform.position[2] === 0) return;
    entry.transform.position[2] = 0;
    syncTransformForm(entry);
    refreshTransform(entry);
    saveVersion(entry, 'Drop to build plate');
  },
  'transform-step': button => {
    const entry = ensureSelectedModel();
    if (!entry) return;
    const axis = 'XYZ'.indexOf($('#transform-axis').value);
    const field = button.dataset.kind === 'rotate' ? 'rotation' : 'position';
    const value = entry.transform[field][axis] + Number(button.dataset.amount);
    entry.transform[field][axis] = field === 'rotation' ? value % 360 : value;
    syncTransformForm(entry);
    refreshTransform(entry);
    saveVersion(entry, field === 'rotation' ? 'Rotate model' : 'Move model');
  },
  bounds: () => {
    dimensionGuide = !dimensionGuide;
    viewport?.setDimensionGuide(dimensionGuide);
    markAction('bounds', dimensionGuide);
    renderInformation(files[selected]);
  },
  clearance: () => {
    setInspectorVisibility(true);
    const section = $('#clearance-details');
    section.open = true;
    section.scrollIntoView({ block: 'nearest' });
  },
  'exact-scale': openExactScale,
  'copy-dimensions': copyDimensions,
  overhang: () => setDiagnostics(diagnostics === 'overhang' ? null : 'overhang'),
  orientation: () => setDiagnostics(diagnostics === 'orientation' ? null : 'orientation'),
  lighting: () => {
    $('#lighting-choice').value = preferences.lighting;
    openStudioDialog($('#lighting-dialog'));
  },
  report: () => runPreparation('inspection-report'),
  'report-text': downloadReport,
  solid: () => updatePreferences({ ...preferences, surfaceMode: 'solid' }),
  clay: () => updatePreferences({ ...preferences, surfaceMode: 'clay' }),
  wireframe: () => updatePreferences({ ...preferences, surfaceMode: 'wireframe' }),
  xray: () => updatePreferences({ ...preferences, surfaceMode: 'transparent' }),
  silhouette: () => updatePreferences({ ...preferences, surfaceMode: 'silhouette' }),
  compare: compareModels,
  section: () => {
    sectionActive = !sectionActive;
    $('#section-controls').hidden = !sectionActive;
    markAction('section', sectionActive);
    applySection();
  },
  'section-reverse': () => {
    sectionReverse = !sectionReverse;
    markAction('section-reverse', sectionReverse);
    applySection();
  },
  'section-reset': () => {
    sectionReverse = false;
    markAction('section-reverse', false);
    $('#section-axis').value = 'z';
    $('#section-depth').value = '50';
    applySection();
  },
  readiness: () => {
    setInspectorVisibility(true);
    const section = $('#readiness-details');
    section.open = true;
    section.scrollIntoView({ block: 'nearest' });
    if (displayed && files[selected] === displayed) void analyze(displayed, loadSequence);
  },
  filament: () => {
    syncFilament();
    if (filamentDialog.open) filamentDialog.close();
    else {
      $('.viewport-options').append(filamentDialog);
      filamentDialog.show();
    }
  },
  'filament-original': () => {
    updatePreferences({ ...preferences, modelColor: 'original', filamentFinish: 'matte' });
    syncFilament();
  },
  rotate: () => updatePreferences({ ...preferences, autoRotate: !preferences.autoRotate }),
  screenshot: () => {
    if (!displayed || displayed !== files[selected] || viewportError) {
      toast('Load a model before exporting a screenshot.');
      return;
    }
    $('#screenshot-note').textContent = 'Exports the current view as a PNG.';
    openStudioDialog($('#screenshot-dialog'));
  },
  focus: () => setFocus(!focused),
  inspect: () => {
    if (files[selected] === displayed) void analyze(displayed, loadSequence);
  },
  'cancel-inspection': () => analysis?.abort(),
  'cancel-units': closePreview,
  previous: () => selectFile(selected - 1),
  next: () => selectFile(selected + 1),
  close: closePreview,
  fullscreen: toggleFullscreen,
  inspector: () => {
    setInspectorVisibility(!inspectorVisible);
    if (!inspectorVisible) $('.window-buttons [data-action="inspector"]').focus({ preventScroll: true });
  },
  views: () => toggleViews(),
  'reset-camera': () => { toggleViews(false); viewport?.reset(); },
  'frame-model': () => {
    toggleViews(false);
    viewport?.frameModel();
  },
  'frame-selected': () => {
    toggleViews(false);
    if (!ensureSelectedModel()) return;
    if (!viewport) return toast('Selecting a surface requires an available 3D viewport.');
    if (!viewport.frameSelected()) setPickMode(pickMode === 'frame-selection' ? null : 'frame-selection');
  },
  'reset-transform': () => {
    const entry = ensureSelectedModel();
    if (!entry) return;
    entry.transform = newTransform(entry.transform.unit);
    entry.fit = null;
    syncTransformForm(entry);
    refreshTransform(entry);
    saveVersion(entry, 'Reset placement');
  },
  export: () => exportTransformed(files[selected]),
  'export-3mf': () => exportTransformed(files[selected], '3mf'),
  download: () => downloadOriginal(files[selected].file),
  bambu: () => openHandoff(files[selected]),
  'dismiss-handoff': () => handoffDialog.close(),
  'handoff-download': () => {
    if (handoffEntry) downloadOriginal(handoffEntry.file);
    handoffDialog.close();
  },
  'handoff-recognized': () => {
    if (handoffEntry) downloadRecognizedCopy(handoffEntry);
    handoffDialog.close();
  },
  'handoff-transformed': () => {
    const entry = handoffEntry;
    handoffDialog.close();
    if (entry) void exportTransformed(entry, '3mf');
  },
};
for (const id of [
  'fit-printer', 'apply-fit-printer', 'print-footprint', 'bed-contact', 'magnifier', 'hole', 'surface-select', 'prep-frame',
  'part-export', 'pick-export-part', 'download-part', 'align-parts', 'apply-alignment', 'cancel-work',
  'measurement-labels', 'download-labels', 'download-pdf', 'view-favorites', 'save-view-favorite',
  'apply-view-favorite', 'delete-view-favorite',
]) actions[id] = button => runPreparation(id, button);
Object.assign(actions, {
  'measurement-history': () => {
    setInspectorVisibility(true);
    const history = $('#measurement-history');
    history.open = true;
    history.scrollIntoView({ block: 'nearest' });
  },
  'remove-history-measurement': button => {
    const entry = ensureSelectedModel();
    if (!entry) return;
    entry.measurements.splice(Number(button.dataset.measurement), 1);
    viewport?.setAnnotations(entry.notes);
    syncMeasurementHistory(entry);
    touchRecent(entry);
    $('#measurement-history summary').focus({ preventScroll: true });
  },
  'show-history-measurement': button => {
    const entry = ensureSelectedModel();
    const record = entry?.measurements[Number(button.dataset.measurement)];
    if (record) viewport?.setAnnotations([...entry.notes, record], entry.notes.length);
  },
});
for (const key of ['grid', 'shadows', 'axes', 'plate', 'highlight']) actions[key] = () => toggleSetting(key);

function setSnap(mode) {
  snapMode = mode;
  $('#measurement-snap').value = mode;
  $('#hole-snap').value = mode;
  viewport?.setSnap(mode);
  markAction('snap', mode === 'vertex');
}

function setDiagnostics(mode) {
  diagnostics = mode;
  const angle = Number($('#overhang-angle').value);
  $('#overhang-overlay').hidden = mode !== 'overhang';
  $('#orientation-legend').hidden = mode !== 'orientation';
  $('#overhang-value').textContent = `${angle}°`;
  viewport?.setDiagnostics(mode, angle);
  syncToolStates();
}

function openFromSettings(open) {
  if (afterSettings) return;
  afterSettings = open;
  settingsPanel.close();
}

function setFileProgress(message) {
  const status = $('#file-progress');
  status.hidden = !message;
  status.textContent = message;
}

async function inspectFingerprint(entry) {
  if (entry.sample || entry.fingerprintPending || entry.fingerprintDone) return;
  entry.fingerprintPending = true;
  try {
    const companions = ['GLB', 'GLTF', 'OBJ'].includes(entry.format) ? entry.companions : [];
    entry.fingerprint ??= await fingerprint(entry.file, companions);
    if (!entry.fingerprint) return;
    const match = files.find(item => item !== entry && item.fingerprint === entry.fingerprint && item.file.name !== entry.file.name);
    entry.duplicate = match?.file.name;
    if (!entry.duplicate) {
      try {
        const matching = (await listRecent()).find(item => item.fingerprint === entry.fingerprint && item.file.name !== entry.file.name);
        entry.duplicate = matching?.file.name;
      } catch {
        // Matching open files still works if browser storage is unavailable.
      }
    }
    touchRecent(entry);
    if (displayed === entry && files[selected] === entry && opened) {
      renderInformation(entry);
      renderReadiness(entry);
    }
  } catch {
    // The preview and geometry check can continue without a fingerprint.
  } finally {
    entry.fingerprintPending = false;
    entry.fingerprintDone = true;
  }
}

function saveVersion(entry, label) {
  if (recordVersion(entry, label)) touchRecent(entry);
  if ($('#versions-dialog').open) renderVersions(entry);
}

function renderVersions(entry) {
  $('#version-list').innerHTML = entry.versions.map(({ label }, index) => `<li>
    <button class="button" type="button" data-action="restore-version" data-index-version="${index}"${entry.version === index ? ' aria-current="true"' : ''}>
    ${escape(label)}${entry.version === index ? ' · Current' : ''}</button></li>`).reverse().join('');
  $('#versions-dialog [data-action="undo-model"]').disabled = entry.version === 0;
  $('#versions-dialog [data-action="redo-model"]').disabled = entry.version === entry.versions.length - 1;
}

function restoreVersion(index) {
  const entry = files[selected];
  if (!entry?.versions[index] || index === entry.version) return;
  const wasRepaired = entry.repaired;
  entry.version = index;
  restoreSnapshot(entry, entry.versions[index]);
  touchRecent(entry);
  if (displayed === entry && wasRepaired !== entry.repaired) {
    entry.stats = null;
    displayed = null;
    void displaySelection();
  } else if (displayed === entry) {
    syncTransformForm(entry);
    refreshTransform(entry);
    viewport?.setAnnotations(entry.notes);
  }
  if ($('#versions-dialog').open) renderVersions(entry);
  if ($('#annotations-dialog').open) renderAnnotationsList(entry);
}

function ensureSelectedModel() {
  if (displayed?.model && displayed === files[selected]) return displayed;
  toast('Open a 3D model first.');
  return null;
}

async function obtainRepair(entry) {
  if (entry.repair) return entry.repair;
  if (!entry.repairJob) {
    const source = entry.model;
    entry.repairJob = import('./repair.js').then(({ proposeRepair }) => proposeRepair(source)).then(result => {
      if (source !== entry.model) {
        if (result.variant) releaseModel(result.variant.object, source.object);
        throw new Error('The model changed while the cleanup was prepared.');
      }
      entry.repair = result;
      return result;
    }).finally(() => { entry.repairJob = null; });
  }
  return entry.repairJob;
}

async function showWipe(isRepair = false) {
  const entry = ensureSelectedModel();
  if (!entry) return;
  if (!entry.unit) return promptUnits(entry);
  const base = entry.versions[0];
  const request = ++comparisonRevision;
  const modal = $('#before-after-dialog');
  const status = $('#wipe-status');
  const apply = $('#apply-repair');
  const versions = $('#versions-dialog');
  if (versions.open) versions.close();
  repairPreview = null;
  wipe?.dispose();
  wipe = null;
  wipeEntry = entry;
  apply.hidden = true;
  $('#wipe-after-label').textContent = isRepair ? 'Proposed cleanup' : 'Current';
  status.textContent = isRepair ? 'Finding exact duplicate and zero-area triangles…' : 'Preparing comparison…';
  openStudioDialog(modal);
  try {
    const repair = isRepair ? await obtainRepair(entry) : null;
    if (request !== comparisonRevision || !modal.open) return;
    if (isRepair && !repair.variant) {
      status.textContent = repair.duplicate || repair.degenerate
        ? 'Cleanup would remove every face. The model was left unchanged.'
        : 'No exact duplicate or zero-area faces were found.';
      return;
    }
    const { mountWipe } = await import('./wipe.js');
    if (request !== comparisonRevision || !modal.open) return;
    wipe = mountWipe(modal, {
      model: entry.model, transform: base.unit ? base.transform : { ...base.transform, unit: entry.transform.unit },
    }, {
      model: repair?.variant ?? entry.viewModel ?? entry.model, transform: entry.transform,
    }, dimensionsLabel, preferences);
    status.textContent = `Original ${wipe.sizes[0]} · ${isRepair ? 'Cleanup' : 'Current'} ${wipe.sizes[1]}`;
    if (repair) {
      status.textContent += ` · Remove ${repair.duplicate} duplicate and ${repair.degenerate} zero-area faces.`;
      repairPreview = entry;
      apply.hidden = entry.repaired;
    }
  } catch (error) {
    if (request === comparisonRevision && modal.open) status.textContent = error.message || 'The comparison could not be displayed.';
  }
}

function applyRepair() {
  const entry = repairPreview;
  if (!entry?.repair?.variant || entry.repaired || entry !== displayed || entry !== files[selected]) return;
  $('#before-after-dialog').close();
  entry.repaired = true;
  entry.stats = null;
  displayed = null;
  saveVersion(entry, 'Mesh cleanup');
  void displaySelection();
}

function openScaleCheck() {
  const entry = ensureSelectedModel();
  if (!entry) return;
  if (!entry.model.unitless) {
    toast('This file defines its physical units.');
    return;
  }
  if (!entry.unit) return promptUnits(entry);
  const options = unitSuggestions(entry, activePrinter(preferences).dimensions);
  $('#scale-suggestion-note').textContent = options.length
    ? 'The current size is unusual. Confirm the units from the source before applying a correction.'
    : 'Confirm the units used to create the source file.';
  $('#scale-options').innerHTML = Object.entries(units).map(([id, unit]) => {
    const dimensions = entry.fit.size.map(size => size * unit.millimeters / entry.transform.unit);
    return `<button class="button" data-action="apply-source-unit" data-unit-choice="${id}"${id === entry.unit ? ' aria-current="true"' : ''}>
      Use ${unit.label.toLowerCase()} · ${dimensionsLabel(dimensions)}${options.some(option => option.unit === id) ? ' · Fits by size' : ''}</button>`;
  }).join('');
  openStudioDialog($('#preflight-scale-dialog'));
}

function renderSizeReference(entry) {
  const reference = $('#reference-object').value;
  const size = compareScale(entry.fit.size, Number($('#reference-axis').value), reference, preferences.displayUnit);
  $('#size-reference-chart').innerHTML = `<p>Model · ${metric(size.modelLength)} ${preferences.displayUnit}</p>
    <div class="reference-bar" style="width:${size.modelPercent}%"></div>
    <p>${size.label}</p><div class="reference-bar ${reference}" style="width:${size.referencePercent}%"></div>`;
}

function renderTolerance(entry) {
  const container = $('#tolerance-result');
  const stats = entry.stats;
  const estimate = entry.unit && toleranceEstimate(stats?.componentBounds, Math.min(...physicalScales(entry.transform)));
  if (!estimate) {
    container.textContent = !entry.unit ? 'Confirm source units to compare physical clearances.' : !stats ? 'Geometry checks are required.'
      : stats.parts <= 1 ? 'The inspection found a single connected mesh.' : 'Clearance estimates support up to 128 components.';
    return;
  }
  const threshold = $('#tolerance-target').valueAsNumber;
  container.textContent = estimate.overlapping
    ? `${estimate.overlapping} component pairs have overlapping or touching boxes. Their surface clearance is unknown.`
    : `Closest component boxes: ${estimate.nearest.join(' and ')} · At least ${metric(estimate.minimum)} mm apart.${
      Number.isFinite(threshold) && estimate.minimum < threshold ? ' Verify this pair against the target clearance.' : ''}`;
}

function renderAnnotationsList(entry) {
  const wrapper = $('#annotation-list');
  wrapper.innerHTML = '';
  for (const [index, note] of entry.notes.entries()) {
    const item = document.createElement('li');
    const title = document.createElement('button');
    title.className = 'button';
    title.dataset.action = 'show-note';
    title.dataset.noteIndex = index;
    const value = annotationValue(note, entry.transform);
    title.textContent = value == null ? note.text : note.kind === 'angle' ? `${note.text} · ${metric(value)}°`
      : `${note.text} · ${displayMeasurement(value)} ${preferences.displayUnit}`;
    const remove = document.createElement('button');
    remove.className = 'icon-button';
    remove.dataset.action = 'remove-note';
    remove.dataset.noteIndex = index;
    remove.setAttribute('aria-label', 'Remove annotation');
    remove.innerHTML = icon('x', 14);
    item.append(title, remove);
    wrapper.append(item);
  }
  if (!entry.notes.length) wrapper.textContent = 'Select a model point or save a completed measurement.';
  $('#annotations-dialog [data-action="pin-measurement"]').disabled = savedMeasurement?.entry !== entry;
}

function addNote(entry, note) {
  if (entry.notes.length >= 32) {
    toast('This version already has 32 annotations.');
    return false;
  }
  entry.notes.push(note);
  viewport?.setAnnotations(entry.notes, entry.notes.length - 1);
  saveVersion(entry, 'Add annotation');
  renderAnnotationsList(entry);
  return true;
}

function offerDownload(file) {
  const row = document.createElement('button');
  row.className = 'button';
  row.type = 'button';
  row.textContent = `Preview ${file.name}`;
  row.addEventListener('click', () => {
    $('#watch-dialog').close();
    row.remove();
    void addFiles([file]);
  });
  const list = $('#watch-list');
  list.prepend(row);
  if (list.children.length > 10) list.lastElementChild.remove();
  toast(`New 3D file: ${file.name}. Open Watch Downloads to preview it.`);
}

function viewPerformance() {
  const entry = files[selected];
  const latest = viewport?.diagnostics();
  $('#performance-results').innerHTML = rows([
    ['Model decode', entry.loadMs == null ? '—' : `${metric(entry.loadMs)} ms`],
    ['Geometry checks', entry.analysisMs == null ? '—' : `${metric(entry.analysisMs)} ms`],
    ['Decoded geometry and textures', entry.model ? sizeLabel(entry.model.memoryBytes) : '—'],
    ['Last frame CPU', latest ? `${metric(latest.frameMs)} ms` : '—'],
    ['Draw calls / triangles', latest ? `${latest.drawCalls} / ${countFormat.format(latest.triangles)}` : '—'],
    ['Geometry / textures', latest ? `${latest.geometries} / ${latest.textures}` : '—'],
    ['Render pixel ratio', latest ? metric(latest.pixelRatio) : '—'],
  ]);
  openStudioDialog($('#performance-dialog'));
}

function openExactScale() {
  const entry = files[selected];
  if (entry !== displayed || !entry?.fit?.size) {
    toast('Load a model before scaling.');
    return;
  }
  if (!entry.unit) return promptUnits(entry);
  $('#scale-target-label').textContent = `Target size (${preferences.displayUnit})`;
  syncExactScale();
  openStudioDialog($('#exact-scale-dialog'));
}

function syncExactScale() {
  const axis = 'XYZ'.indexOf($('#scale-axis').value);
  const current = files[selected].fit?.size?.[axis];
  $('#scale-target').value = current ? Number((current / metricUnits[preferences.displayUnit].millimeters).toPrecision(12)) : '';
  $('#scale-target-note').textContent = current > 0
    ? 'Applies a uniform scale to all three axes.'
    : 'This axis has zero thickness. Select another axis.';
  previewExactScale();
}

function exactScalePlan(entry) {
  const fit = entry.fit;
  const current = fit?.size['XYZ'.indexOf($('#scale-axis').value)];
  const input = $('#scale-target').value.trim();
  if (!(current > 0) || !/^\+?(?:\d+(?:[.,]\d*)?|[.,]\d+)(?:e[+-]?\d+)?$/i.test(input)) return null;
  const target = Number(input.replace(',', '.')) * metricUnits[preferences.displayUnit].millimeters;
  const factor = target / current;
  const scale = factor * entry.transform.scale;
  return isSupportedScale(scale, entry.transform.axisScale) ? { scale, size: fit.size.map(value => value * factor) } : null;
}

function previewExactScale() {
  const plan = exactScalePlan(files[selected]);
  $('#scale-proposed').textContent = plan ? `Proposed X × Y × Z · ${dimensionsLabel(plan.size)}` : '';
}

function applyExactScale(event) {
  event.preventDefault();
  const entry = files[selected];
  if (entry !== displayed || !entry?.unit) return;
  const plan = exactScalePlan(entry);
  if (!plan) {
    $('#scale-target-note').textContent = 'Choose a nonzero axis and a target within the 0.1% to 10,000% scale range.';
    return;
  }
  entry.transform.scale = plan.scale;
  syncTransformForm(entry);
  refreshTransform(entry);
  saveVersion(entry, 'Scale to dimension');
  $('#exact-scale-dialog').close();
}

function inspectionReportLines(entry, stats = entry.stats) {
  const printer = activePrinter(preferences);
  const lines = [
    'QuickLook inspection report',
    entry.file.name,
    `Format: ${entry.format} · ${sizeLabel(entry.file.size)}`,
    `Dimensions: ${entry.unit && entry.fit ? dimensionsLabel(entry.fit.size) : 'Awaiting source units'}`,
    `Uniform scale: ${scalePercent(entry)}%`,
    `Axis scales: ${physicalScales(entry.transform).map(factor => `${metric(factor / entry.transform.unit * 100)}%`).join(' × ')}`,
    `Printer: ${printer.name} (${dimensionsLabel(printer.dimensions, 'mm')})`,
    `Fit: ${typeof entry.fit?.fits === 'boolean' && entry.unit ? (entry.fit.fits ? 'Fits' : 'Outside build volume') : 'Unavailable'}`,
  ];
  for (const [axis, low, high] of clearanceFor(entry) ?? []) {
    lines.push(`${axis} clearance, lower / upper: ${displayMeasurement(low)} / ${displayMeasurement(high)} ${preferences.displayUnit}`);
  }
  if (stats) {
    lines.push(`Watertight: ${stats.watertight ? 'Yes' : 'No'}`, `Triangles: ${stats.triangles}`, `Parts: ${stats.parts}`,
      `Open edges: ${stats.openEdges}`, `Non-manifold edges: ${stats.nonManifoldEdges}`,
      `Non-manifold vertices: ${stats.nonManifoldVertices}`, `Degenerate faces: ${stats.degenerateFaces}`,
      `Winding errors: ${stats.windingErrors}`);
    if (stats.volume != null && entry.unit) lines.push(`Estimated volume: ${estimatedVolumeLabel(stats.volume * physicalVolumeScale(entry.transform))}`);
  } else lines.push(`Geometry checks: ${entry.analysisError || 'No results yet'}`);
  const suggestions = unitSuggestions(entry, printer.dimensions);
  for (const suggestion of suggestions) lines.push(`Review ${units[suggestion.unit].label.toLowerCase()} as source units. Expected size ${dimensionsLabel(suggestion.dimensions)}.`);
  const recommended = recommend(stats === entry.stats ? entry : { ...entry, stats });
  if (recommended.length) lines.push('', 'Recommended actions', ...recommended.map(item => `- ${item.label}`));
  lines.push('Preliminary checks do not guarantee printability.');
  return lines;
}

function downloadReport() {
  const entry = ensureSelectedModel();
  if (!entry) return;
  const lines = inspectionReportLines(entry);
  downloadOriginal(new File([lines.join('\n') + '\n'], `${entry.file.name.replace(/\.[^.]+$/, '')}-inspection.txt`, { type: 'text/plain' }));
}

document.addEventListener('click', (event) => {
  const button = event.target.closest('button');
  if (!button?.closest('.orientation') && button?.dataset.action !== 'views') toggleViews(false);
  if (button?.dataset.action !== 'tools' && (button?.closest('#tools-menu') || !event.target.closest('#tools-menu'))) toggleTools(false);
  if (!button) return;
  if (button.hasAttribute('data-studio-close')) button.closest('dialog').close();
  if (button.dataset.filamentColor) setFilament({ customColor: button.dataset.filamentColor });
  const { action, view, projection, index, location } = button.dataset;
  if (action) {
    toolbar.recordAction(action);
    actions[action]?.(button);
  }
  if (view) {
    viewport?.setView(view);
    toggleViews(false);
  }
  if (projection) {
    updatePreferences({ ...preferences, projection });
    toggleViews(false);
  }
  if (index != null) {
    const open = location === 'preview' || compactInspector.matches || touchInput.matches || event.pointerType === 'touch';
    selectFile(Number(index), { preview: open });
  }
});

document.addEventListener('dblclick', (event) => {
  const card = event.target.closest('[data-location="library"]');
  if (card && !opened) selectFile(Number(card.dataset.index), { preview: true });
});

document.addEventListener('keydown', (event) => {
  if (event.defaultPrevented) return;
  const field = event.target.closest('input, select, textarea, [contenteditable=true]');
  const blockingDialog = $('dialog[open]:not(#versions-dialog):not(#filament-dialog)');
  if (opened && !field && !blockingDialog && (event.ctrlKey || event.metaKey) && !event.altKey) {
    const key = event.key.toLowerCase();
    if (key === 'z' || key === 'y') {
      event.preventDefault();
      restoreVersion(files[selected].version + (event.shiftKey || key === 'y' ? 1 : -1));
      return;
    }
  }
  if ($('dialog[open]:not(#filament-dialog)') || event.altKey || event.metaKey || event.ctrlKey) return;
  if (event.key === 'Escape' && opened) {
    event.preventDefault();
    if (filamentDialog.open) filamentDialog.close();
    else if (focused) setFocus(false);
    else if (!$('#tools-menu').hidden) {
      toggleTools(false);
      $('[data-action="tools"]').focus();
    } else if (!$('#view-menu').hidden) {
      toggleViews(false);
      $('.view-menu-button').focus();
    } else if (prep?.escape()) return;
    else if (pickMode) setPickMode(null);
    else if (sectionActive) actions.section();
    else if (!$('#render-modes').hidden) actions.rendering();
    else closePreview();
    return;
  }
  if (event.target.closest('input, select, textarea, [contenteditable=true]')) return;
  if (opened && !focused && !event.repeat && !event.shiftKey) {
    const command = event.key === '/' ? 'tools' : shortcuts.get(event.key.toLowerCase());
    if (command) {
      event.preventDefault();
      toolbar.recordAction(command);
      actions[command]?.();
      return;
    }
  }
  if (event.target.closest('#tools-menu, #tool-sidebar, .orientation')) return;
  if (event.code === 'Space' && !event.repeat && (!event.target.closest('button, summary') || !opened && event.target.matches('.file-card'))) {
    event.preventDefault();
    if (opened) closePreview();
    else openPreview();
  }
  if ((event.key === 'ArrowLeft' || event.key === 'ArrowRight') && !event.target.closest('summary')) {
    event.preventDefault();
    const focus = event.target.closest('.file-card')?.dataset.location;
    selectFile(selected + (event.key === 'ArrowLeft' ? -1 : 1), { focus });
  }
});

$('.orientation').addEventListener('keydown', (event) => {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
  const trigger = $('.view-menu-button');
  const menu = $('#view-menu');
  const buttons = [...menu.querySelectorAll('button')];
  if (event.target === trigger && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
    event.preventDefault();
    toggleViews(true);
    (event.key === 'ArrowDown' ? buttons[0] : buttons.at(-1)).focus();
    return;
  }
  if (!menu.contains(event.target)) return;
  event.preventDefault();
  const index = buttons.indexOf(event.target);
  if (event.key === 'Home') buttons[0].focus();
  else if (event.key === 'End') buttons.at(-1).focus();
  else if (event.key === 'ArrowUp' && index === 0) trigger.focus({ preventScroll: true });
  else buttons[index + (event.key === 'ArrowUp' ? -1 : 1)]?.focus();
});
window.addEventListener('resize', positionViewMenu);

fileInput.addEventListener('change', () => {
  addFiles([...fileInput.files]);
  fileInput.value = '';
});
$('#ai-request').addEventListener('input', renderAiQuestion);
$('#ai-response').addEventListener('input', invalidateAiEdit);
document.addEventListener('change', (event) => {
  const { id, value } = event.target;
  if (id === 'unit-input') chooseSourceUnit(files[selected], value);
  if (id === 'estimate-material') updatePreferences({ ...preferences, material: value });
  if (id === 'section-axis') applySection();
  if (id === 'ai-topic') renderAiQuestion();
  if (id === 'ai-provider') {
    saveAiProvider(value);
    renderAiProvider();
  }
  if (id === 'measurement-snap' || id === 'hole-snap') setSnap(value);
  if (id === 'measurement-mode') setPickMode(value);
  if (id === 'unlock-scale' && displayed && displayed === files[selected]) {
    displayed.transform.unlocked = event.target.checked;
    syncTransformForm(displayed);
    saveVersion(displayed, event.target.checked ? 'Unlock axis scale' : 'Lock axis scale');
  }
  if (id === 'filament-finish') setFilament({ filamentFinish: value });
  if (id === 'lighting-choice') updatePreferences({ ...preferences, lighting: value });
  if (id === 'scale-axis') syncExactScale();
  if ((id === 'reference-axis' || id === 'reference-object') && displayed) renderSizeReference(displayed);
});
$('#tolerance-target').addEventListener('input', () => { if (displayed) renderTolerance(displayed); });
$('#annotation-form').addEventListener('submit', event => {
  event.preventDefault();
  const text = $('#annotation-text').value.trim();
  if (text && pickedNote?.entry === displayed && displayed === files[selected]
    && addNote(displayed, { text, points: [pickedNote.point], kind: 'note' })) $('#note-dialog').close();
});
$('#exact-scale-form').addEventListener('submit', applyExactScale);
$('#scale-target').addEventListener('input', previewExactScale);
$('#overhang-angle').addEventListener('input', () => setDiagnostics(diagnostics));
handoffDialog.addEventListener('close', () => {
  if (handoffDialog.parentElement !== $('#app')) $('#app').append(handoffDialog);
});
$('#estimate-density').addEventListener('input', ({ target }) => {
  if (target.validity.valid && Number(target.value) > 0) updatePreferences({ ...preferences, customDensity: Number(target.value) });
});
$('#estimate-density').addEventListener('blur', () => renderMaterial(files[selected]));
$('#section-depth').addEventListener('input', applySection);
resizeHandle.addEventListener('pointerdown', event => {
  if (!event.isPrimary || event.button !== 0) return;
  const { width, height } = windowElement.getBoundingClientRect();
  resizeDrag = { id: event.pointerId, x: event.clientX, y: event.clientY, width, height };
  resizeHandle.setPointerCapture(event.pointerId);
});
resizeHandle.addEventListener('pointermove', event => {
  if (resizeDrag?.id !== event.pointerId) return;
  resizePreview(resizeDrag.width + 2 * (event.clientX - resizeDrag.x), resizeDrag.height + event.clientY - resizeDrag.y);
});
resizeHandle.addEventListener('lostpointercapture', () => { resizeDrag = null; });
resizeHandle.addEventListener('dblclick', resetPreviewSize);
resizeHandle.addEventListener('click', event => { if (!event.detail) resetPreviewSize(); });
resizeHandle.addEventListener('keydown', event => {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Enter'].includes(event.key)) return;
  event.preventDefault();
  event.stopPropagation();
  if (event.key === 'Enter') return resetPreviewSize();
  const { width, height } = windowElement.getBoundingClientRect();
  const step = event.shiftKey ? 48 : 16;
  const horizontal = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0;
  const vertical = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0;
  resizePreview(width + horizontal, height + vertical);
});
$('#filament-color').addEventListener('input', ({ target }) => {
  updatePreferences({ ...preferences, modelColor: 'custom', customColor: target.value });
  for (const button of $$('[data-filament-color]')) button.setAttribute('aria-pressed', String(button.dataset.filamentColor === target.value));
});
$('#screenshot-form').addEventListener('submit', exportScreenshot);
viewportElement.addEventListener('pointerdown', revealFocusExit);
for (const dialog of $$('.studio-dialog')) {
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    if (dialog === comparisonDialog) {
      ++comparisonRequest;
      stopComparison?.();
      stopComparison = null;
    }
    if (dialog.id === 'before-after-dialog') {
      ++comparisonRevision;
      wipe?.dispose();
      wipe = null;
      wipeEntry = null;
      repairPreview = null;
    }
    if (dialog.id === 'note-dialog') pickedNote = null;
    if (dialog.parentElement !== $('#app')) $('#app').append(dialog);
    if (opened && displayed && displayed === files[selected]) promptUnits(displayed);
  });
}
$('#unit-dialog-form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (unitEntry === files[selected]) chooseSourceUnit(unitEntry, $('#unit-dialog-select').value);
  unitDialog.close();
});
unitDialog.addEventListener('cancel', (event) => { event.preventDefault(); closePreview(); });
unitDialog.addEventListener('close', () => {
  if (unitDialog.open) return;
  unitEntry = null;
  if (unitDialog.parentElement !== $('#app')) $('#app').append(unitDialog);
});
settingsDialog.addEventListener('close', () => {
  const next = afterSettings;
  afterSettings = null;
  if (next) next();
  else if (opened && displayed === files[selected]) promptUnits(displayed);
});
systemAppearance.addEventListener('change', () => {
  if (preferences.appearance === 'system') applyAppearance();
});

const tooltip = $('#quicklook-tooltip');
let tooltipTarget;
let tooltipTimer;
function hideTooltip() {
  clearTimeout(tooltipTimer);
  tooltip.hidden = true;
  tooltipTarget = null;
}

function prepareTooltip(event) {
  const target = event.target.closest('button[title], button[data-tooltip]');
  if (!target || target.disabled || target === tooltipTarget) return;
  if (event.type === 'pointerover' && event.pointerType !== 'mouse') return;
  if (event.type === 'focusin' && !target.matches(':focus-visible')) return;
  hideTooltip();
  tooltipTarget = target;
  target.dataset.tooltip ??= target.title;
  target.removeAttribute('title');
  tooltipTimer = setTimeout(() => {
    if (!target.isConnected || !target.getClientRects().length) return;
    (target.closest('dialog[open]') ?? document.fullscreenElement ?? $('#app')).append(tooltip);
    tooltip.textContent = target.dataset.tooltip;
    tooltip.hidden = false;
    const anchor = target.getBoundingClientRect();
    const box = tooltip.getBoundingClientRect();
    const left = Math.max(8, Math.min(innerWidth - box.width - 8, (anchor.left + anchor.right - box.width) / 2));
    const above = anchor.top - box.height - 7;
    const top = above >= 8 ? above : Math.max(8, Math.min(innerHeight - box.height - 8, anchor.bottom + 7));
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${top}px`;
  }, 350);
}
document.addEventListener('pointerover', prepareTooltip);
document.addEventListener('focusin', prepareTooltip);
document.addEventListener('pointerout', ({ relatedTarget }) => {
  if (tooltipTarget && !tooltipTarget.contains(relatedTarget)) hideTooltip();
});
document.addEventListener('focusout', hideTooltip);
document.addEventListener('pointerdown', hideTooltip);
document.addEventListener('scroll', hideTooltip, true);
document.addEventListener('close', hideTooltip, true);
transformForm.addEventListener('input', applyTransformField);
transformForm.addEventListener('change', event => {
  if (!event.target.name) return;
  applyTransformField(event);
  if (files[selected]?.unit) saveVersion(files[selected], 'Transform model');
});
transformForm.addEventListener('focusout', (event) => restoreInvalidTransform(event.target));
transformForm.addEventListener('submit', (event) => {
  event.preventDefault();
  restoreInvalidTransform(document.activeElement);
});
document.addEventListener('fullscreenchange', syncFullscreen);
compactInspector.addEventListener('change', updateInspectorLayout);
if ('ResizeObserver' in window) new ResizeObserver(updateInspectorLayout).observe(windowElement);

const dragOverlay = $('#drag-overlay');
const fileDrag = (event) => Array.from(event.dataTransfer?.types ?? []).includes('Files');
document.addEventListener('dragenter', (event) => {
  if (!fileDrag(event)) return;
  event.preventDefault();
  touchDepth += 1;
  dragOverlay.hidden = false;
});
document.addEventListener('dragover', (event) => {
  if (!fileDrag(event)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
});
document.addEventListener('dragleave', (event) => {
  if (!fileDrag(event)) return;
  touchDepth = Math.max(0, touchDepth - 1);
  if (!touchDepth) dragOverlay.hidden = true;
});
document.addEventListener('drop', (event) => {
  if (!fileDrag(event)) return;
  event.preventDefault();
  touchDepth = 0;
  dragOverlay.hidden = true;
  addFiles([...event.dataTransfer.files]);
});
window.addEventListener('pagehide', (event) => {
  if (event.persisted) return;
  opened = false;
  ++previewCycle;
  ++loadSequence;
  thumbnailQueue.clear();
  analysis?.abort();
  downloadWatch.stop();
  stopComparison?.();
  wipe?.dispose();
  viewport?.dispose();
  for (const entry of files) {
    cancelModelLoad(entry);
    if (entry.repair?.variant) releaseModel(entry.repair.variant.object, entry.model?.object);
    if (entry.model) releaseModel(entry.model.object);
  }
});

applyInterfacePreferences();
openPreview({ focus: false });
receiveFileLaunches(addFiles, count => toast(count === 1
  ? 'QuickLook could not read a file from the file manager.'
  : `QuickLook could not read ${count} files from the file manager.`));

async function prepareSampleThumbnails() {
  for (const entry of files.slice(1, 3)) {
    try {
      await ensureModel(entry);
      queueThumbnail(entry);
    } catch {
      // Opening the file directly can still surface any parser error.
    }
  }
  trimCachedModels();
  renderFileLists();
}
whenIdle(() => void prepareSampleThumbnails());

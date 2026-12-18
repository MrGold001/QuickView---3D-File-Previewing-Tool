import { icon } from './icons.js';
import { preferenceChoices } from './preferences.js';

export function dialog(id, title, content, extraClass = '') {
  return `<dialog class="handoff-dialog studio-dialog ${extraClass}" id="${id}-dialog" aria-labelledby="${id}-title">
    <div class="studio-heading"><h2 id="${id}-title">${title}</h2><button type="button" class="icon-button" data-studio-close aria-label="Close ${title.toLowerCase()}">${icon('x', 17)}</button></div>
    ${content}
  </dialog>`;
}

function options(choices) {
  return Object.entries(choices).map(([id, label]) => `<option value="${id}">${label}</option>`).join('');
}

function comparisonPane(side, label) {
  return `<div class="comparison-pane" data-side="${side}">
    <label class="sr-only" for="compare-${side}">${label} model</label>
    <select id="compare-${side}" data-compare-file></select>
    <label class="compare-units" hidden>Source units <select data-compare-unit>
      <option value="">Choose units</option>
      ${options({ mm: 'Millimeters', cm: 'Centimeters', in: 'Inches', m: 'Meters' })}
    </select></label>
    <div class="compare-canvas" aria-label="${label} model preview"></div>
    <div class="compare-dimensions" role="status"></div>
    <dl class="compare-stats" aria-label="${label} model statistics"></dl>
  </div>`;
}

export const sectionMarkup = `<section class="section-controls" id="section-controls" aria-label="Cross-section" hidden>
  <div class="section-controls-head">
    <strong>Cross-section</strong>
    <select id="section-axis" aria-label="Cross-section axis"><option value="x">X</option><option value="y">Y</option><option value="z" selected>Z</option></select>
    <button class="icon-button" data-action="section-reverse" aria-pressed="false" title="Reverse section direction" aria-label="Reverse section direction">${icon('shuffle', 14)}</button>
    <button class="icon-button" data-action="section-reset" title="Reset cross-section" aria-label="Reset cross-section">${icon('rotate-ccw', 14)}</button>
    <button class="icon-button" data-action="section" title="Close cross-section" aria-label="Close cross-section">${icon('x', 14)}</button>
  </div>
  <label class="section-position" for="section-depth">
    <input type="range" id="section-depth" min="0" max="100" step="0.1" value="50" aria-label="Section position">
    <output id="section-percent" for="section-depth">50%</output>
  </label>
</section>`;

export const materialMarkup = `<details class="section" id="material-details">
  <summary>Material estimate ${icon('chevron-down', 14)}</summary>
  <label class="material-row" for="estimate-material"><span>Material</span><select id="estimate-material">${options(preferenceChoices.material)}</select></label>
  <label class="material-row" id="estimate-density-row" for="estimate-density" hidden><span>Density (g/cm³)</span><input id="estimate-density" type="number" min="0.001" step="any"></label>
  <div class="material-row"><span>Solid weight</span><strong id="material-weight">—</strong></div>
  <p class="geometry-note" id="material-note">Uses the volume of a closed mesh and the selected density. No infill or supports are included.</p>
</details>`;

export const studioMarkup = [
  dialog('recent', 'Recent files', `<div id="recent-list" class="recent-list" aria-live="polite"></div><p class="studio-note" id="recent-note" role="status">Up to 12 models are saved in this browser.</p>`),
  dialog('comparison', 'Compare models', `
    <label class="compare-link"><input type="checkbox" id="compare-link" checked> Link cameras</label>
    <p class="studio-note" id="compare-summary">Open both versions, then choose a model for each pane.</p>
    <div class="comparison-grid">${comparisonPane('left', 'Left')}${comparisonPane('right', 'Right')}</div>
  `, 'comparison-dialog'),
  dialog('filament', 'Filament preview', `
    <div class="studio-fields">
      <label for="filament-color">Color</label><input id="filament-color" type="color" value="#a4a4a4">
      <div class="filament-swatches" aria-label="Filament colors">
        ${[['#a4a4a4', 'Gray'], ['#ededed', 'White'], ['#242424', 'Black'], ['#cf6845', 'Terracotta'], ['#257d9e', 'Ocean'], ['#4f7950', 'Forest']].map(([color, name]) =>
          `<button type="button" data-filament-color="${color}" style="--swatch:${color}" title="${name}" aria-label="${name} filament" aria-pressed="false"></button>`
        ).join('')}
      </div>
      <label for="filament-finish">Finish</label><select id="filament-finish">${options(preferenceChoices.filamentFinish)}</select>
    </div>
    <div class="studio-footer">
      <button type="button" class="button" data-action="filament-original">Use original appearance</button>
      <button type="button" class="button primary" data-studio-close>Done</button>
    </div>
  `),
  dialog('screenshot', 'Export screenshot', `
    <form id="screenshot-form">
      <div class="studio-fields">
        <label for="screenshot-size">Longest edge</label>
        <select id="screenshot-size"><option value="1600">1600 pixels</option><option value="2400" selected>2400 pixels</option><option value="3200">3200 pixels</option></select>
        <label class="screenshot-alpha" for="screenshot-transparent"><input id="screenshot-transparent" type="checkbox"> Transparent background</label>
      </div>
      <p class="studio-note" id="screenshot-note" role="status">Exports the current view as a PNG.</p>
      <div class="studio-footer"><button type="submit" class="button primary">${icon('download', 16)} Download PNG</button></div>
    </form>
  `),
  dialog('exact-scale', 'Smart Resize', `
    <form id="exact-scale-form">
      <div class="studio-fields">
        <label for="scale-axis">Dimension</label><select id="scale-axis"><option value="X">Width (X)</option><option value="Y">Depth (Y)</option><option value="Z">Height (Z)</option></select>
        <label for="scale-target" id="scale-target-label">Target size</label><input id="scale-target" type="text" inputmode="decimal" autocomplete="off" required>
      </div>
      <p class="studio-note" id="scale-target-note" role="status">Applies a uniform scale to all three axes.</p>
      <output id="scale-proposed" for="scale-axis scale-target" class="studio-note"></output>
      <div class="studio-footer"><button type="submit" class="button primary">Apply scale</button></div>
    </form>
  `),
  dialog('lighting', 'Viewport lighting', `
    <label class="studio-fields" for="lighting-choice">Lighting preset<select id="lighting-choice">${options(preferenceChoices.lighting)}</select></label>
  `),
].join('');

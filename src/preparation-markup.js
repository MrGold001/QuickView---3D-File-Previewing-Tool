import { icon } from './icons.js';
import { dialog } from './studio.js';

const button = (action, label, glyph = '', attributes = '') =>
  `<button type="button" class="button" data-action="${action}" ${attributes}>${glyph ? icon(glyph, 15) : ''}${label}</button>`;

const closeTool = (action, name) =>
  `<button type="button" class="icon-button" data-action="${action}" title="Close ${name}" aria-label="Close ${name}">${icon('x', 15)}</button>`;

const axes = '<option value="0">X · Width</option><option value="1">Y · Depth</option><option value="2">Z · Height</option>';
const cancel = button('cancel-work', 'Cancel work', '', 'hidden');

export const preparationControls = `
  <div class="edge-controls prep-dock" id="magnifier-controls" hidden>
    <span id="magnifier-caption">Magnifier</span>${closeTool('magnifier', 'magnifier')}
  </div>
  <div class="edge-controls prep-dock" id="surface-controls" hidden>
    <label>Selection <select id="surface-kind" aria-label="Selection mode"><option value="surface">Triangle surface</option><option value="part">Connected part</option></select></label>
    ${button('prep-frame', 'Frame', '', 'id="prep-selection-frame" disabled')}
    ${button('part-export', 'Export part', 'download', 'id="prep-selection-export" hidden')}
    ${closeTool('surface-select', 'surface selection')}
  </div>
  <div class="edge-controls prep-dock" id="hole-controls" hidden>
    <label>Snap <select id="hole-snap" aria-label="Hole measurement snapping">
      <option value="surface">Surface</option><option value="edge">Triangle edge</option><option value="vertex">Vertex</option>
    </select></label>
    ${button('clear-measurement', 'Clear')}${closeTool('hole', 'hole inspector')}
  </div>
  <div class="edge-controls prep-dock" id="contact-controls" hidden>
    <span id="contact-result" role="status"></span>${closeTool('bed-contact', 'bed contact')}
  </div>
  <div class="edge-controls prep-dock" id="prep-progress" hidden>
    <span id="prep-progress-label" role="status"></span>${button('cancel-work', 'Cancel')}
  </div>`;

export const measurementHistoryMarkup = `<details class="section" id="measurement-history">
  <summary>Measurement history <small id="measurement-count"></small>${icon('chevron-down', 14)}</summary>
  <ol class="preflight-list" id="measurement-history-list"></ol>
  ${button('measurement-labels', 'Export labeled preview', 'download')}
</details>`;

export const preparationDialogs = [
  dialog('fit-printer', 'Fit to Printer', `
    <p class="studio-note" id="fit-printer-name"></p>
    <dl id="fit-printer-sizes" class="prep-stats"></dl>
    <p class="studio-note" id="fit-printer-note"></p>
    <div class="studio-footer">${button('apply-fit-printer', 'Apply size', 'maximize', 'id="apply-fit-printer"')}</div>`),
  dialog('footprint', 'Print Footprint', `
    <dl id="footprint-stats" class="prep-stats"></dl>
    <p class="studio-note" role="status" id="footprint-status"></p>
    <div class="studio-footer">${cancel}</div>`),
  dialog('part-export', 'Export a Part', `
    <label class="preflight-field">Component <select id="export-part-choice"></select></label>
    <p class="studio-note" role="status" id="part-export-status"></p>
    <div class="studio-footer">${cancel}${button('pick-export-part', 'Select on model', 'crosshair')}
      ${button('download-part', 'Download 3MF', 'download', 'id="download-part" disabled')}</div>`),
  dialog('align-parts', 'Align Parts', `
    <label class="preflight-field">Printer axis <select id="align-axis">${axes}</select></label>
    <label class="preflight-field">Align by <select id="align-relation"><option value="center">Center</option><option value="min">Minimum edge</option><option value="max">Maximum edge</option></select></label>
    <label class="preflight-field">Reference <select id="align-reference"></select></label>
    <p class="studio-note" role="status" id="align-status"></p>
    <div class="studio-footer">${cancel}${button('apply-alignment', 'Open aligned copy', 'move', 'id="apply-alignment" disabled')}</div>`),
  dialog('labeled-preview', 'Measurement Labels', `
    <p class="studio-note">Save a PNG with model dimensions and up to six recent measurements. Measurements inside the camera frame are marked on the image.</p>
    <p class="studio-note" id="labeled-preview-status" role="status"></p>
    <div class="studio-footer">${cancel}${button('download-labels', 'Download PNG', 'download', 'id="download-labels"')}</div>`),
  dialog('inspection-report', 'Inspection Report', `
    <p class="studio-note">Share the current model view, dimensions, geometry results and printer fit as a PDF.</p>
    <p class="studio-note" id="inspection-report-status" role="status"></p>
    <div class="studio-footer">${cancel}${button('report-text', 'Download text')}${button('download-pdf', 'Download PDF', 'download', 'id="download-pdf"')}</div>`),
  dialog('view-favorites', 'View Favorites', `
    <div class="preset-fields">
      <label for="view-favorite">Saved views</label>
      <div class="preset-row"><select id="view-favorite"></select>${button('apply-view-favorite', 'Apply', '', 'id="apply-view-favorite" disabled')}
        ${button('delete-view-favorite', 'Remove', '', 'id="delete-view-favorite" disabled')}</div>
      <label for="view-favorite-name">Favorite name</label>
      <div class="preset-row"><input id="view-favorite-name" maxlength="48" autocomplete="off" placeholder="Name"><button class="button" type="button" data-action="save-view-favorite">Save current</button></div>
    </div>
    <p class="studio-note" id="view-favorite-status" role="status"></p>`),
].join('');

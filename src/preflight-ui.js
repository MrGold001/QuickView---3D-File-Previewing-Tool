import { icon } from './icons.js';
import { dialog as baseDialog } from './studio.js';
import { references } from './preflight.js';

const dialog = (id, title, body, extraClass = '') => baseDialog(id, title, body, `preflight-dialog ${extraClass}`);

export const preflightMarkup = [
  dialog('versions', 'Version history', `
    <ol id="version-list" class="preflight-list"></ol>
    <div class="studio-footer">
      <button class="button" data-action="undo-model">Undo</button>
      <button class="button" data-action="redo-model">Redo</button>
      <button class="button primary" data-action="before-after">Compare with original</button>
    </div>`),
  dialog('before-after', 'Before and after', `
    <div class="wipe-stage"><div id="wipe-before"></div><div id="wipe-after"></div><span class="wipe-divider"></span>
      <span class="wipe-label before">Original</span><span class="wipe-label after" id="wipe-after-label">Current</span></div>
    <label class="preflight-field">Reveal current model <input id="wipe-slider" aria-label="Reveal current model" type="range" min="0" max="100" value="50"></label>
    <p class="studio-note" id="wipe-status" role="status"></p>
    <div class="studio-footer"><button class="button primary" id="apply-repair" data-action="apply-repair" hidden>Apply cleanup</button></div>`,
  'comparison-dialog'),
  dialog('preflight-scale', 'Check source units', `
    <p class="studio-note" id="scale-suggestion-note">Choose the units used by the source file.</p>
    <div id="scale-options" class="preflight-list"></div>`),
  dialog('size-reference', 'Size reference', `
    <label class="preflight-field">Model axis <select id="reference-axis"><option value="0">X</option><option value="1">Y</option><option value="2">Z</option></select></label>
    <label class="preflight-field">Compare with <select id="reference-object">${Object.entries(references).map(([id, { label }]) =>
      `<option value="${id}">${label}</option>`).join('')}</select></label>
    <div id="size-reference-chart" class="size-reference-chart" role="group" aria-label="Objects shown to the same scale"></div>
    <p class="studio-note">The objects use the same scale on screen.</p>`),
  dialog('tolerance', 'Component clearance', `
    <div id="tolerance-result" class="preflight-list" role="status"></div>
    <label class="preflight-field">Target clearance (mm) <input id="tolerance-target" type="number" min="0" step="0.05" value="0.3"></label>
    <p class="studio-note">This estimates a lower bound from component boxes. Overlapping boxes can surround separate surfaces. Verify mating surfaces directly for critical fits.</p>`),
  dialog('annotations', 'Model annotations', `
    <ol id="annotation-list" class="preflight-list"></ol>
    <div class="studio-footer"><button class="button" data-action="pin-measurement">Save measurement</button>
      <button class="button primary" data-action="pick-note">Place a note</button></div>`),
  dialog('note', 'Annotate location', `
    <form id="annotation-form"><label class="preflight-field">Note <textarea id="annotation-text" rows="3" maxlength="240" required></textarea></label>
    <div class="studio-footer"><button type="submit" class="button primary">Save note</button></div></form>`),
  dialog('watch', 'Watch Downloads', `
    <p class="studio-note" id="watch-status" role="status">Choose a local folder to check for new 3D files while QuickLook is open.</p>
    <div id="watch-list" class="preflight-list"></div>
    <div class="studio-footer"><button class="button" data-action="stop-watch">Stop watching</button>
      <button class="button primary" data-action="choose-watch">Choose folder</button></div>`),
  dialog('performance', 'Performance', `
    <div id="performance-results" class="preflight-list" role="status"></div>
    <p class="studio-note">Frame time covers CPU rendering work. The viewport draws on demand.</p>
    <div class="studio-footer"><button class="button" data-action="performance">Refresh readout</button></div>`),
].join('');

export const preflightQuickActions = `<div id="preflight-actions" class="preflight-list" aria-label="Recommended tools"></div>`;
export const modelToolsMarkup = `<div class="annotation-pick inspect-overlay" id="annotation-pick" hidden>Select a point to annotate</div>
  <div id="file-progress" class="file-progress" role="status" hidden></div>`;

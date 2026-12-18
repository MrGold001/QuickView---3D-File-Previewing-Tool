import { icon } from './icons.js';
import { settingsMarkup, unitPromptMarkup } from './settings.js';
import { materialMarkup, sectionMarkup, studioMarkup } from './studio.js';
import { customizeMarkup, sidebarMarkup, toolsMarkup } from './tools.js';
import { modelToolsMarkup, preflightMarkup, preflightQuickActions } from './preflight-ui.js';
import { aiProviders } from './ai-providers.js';
import { preparationControls, preparationDialogs, measurementHistoryMarkup } from './preparation-markup.js';
import { installMarkup } from './install.js';

export const toolButton = (action, glyph, label, options = '') => `
  <button type="button" class="icon-button" data-action="${action}" title="${label}" aria-label="${label}" ${options}>${icon(glyph, 17)}</button>`;

const views = [
  ['front', 'Front'], ['back', 'Back'], ['left', 'Left'], ['right', 'Right'],
  ['top', 'Top'], ['bottom', 'Bottom'], ['isometric', 'Isometric'],
];

export const layout = `
  <header class="app-header">
    <div class="brand"><div class="brand-icon">${icon('cube', 21)}</div><span>QuickLook</span></div>
    <div class="header-actions">
      <button type="button" class="button settings-launch" data-action="settings" aria-haspopup="dialog" aria-controls="settings-dialog">${icon('gear', 17)} <span>Settings</span></button>
      <button type="button" class="button open-button" data-action="files" aria-label="Open files">${icon('plus', 17)} <span class="open-label">Open files</span><span class="open-label-compact" aria-hidden="true">Open</span></button>
    </div>
  </header>
  <main class="dashboard" id="dashboard">
    <div class="dashboard-heading">
      <h1>Model library</h1>
      <button class="button" data-action="files">${icon('plus', 17)} Open files</button>
    </div>
    <div class="drop-area">
      <span class="drop-icon">${icon('upload', 28)}</span>
      <b>Drop 3D models here</b>
      <button type="button" class="button drop-open" data-action="files">Choose files</button>
      <small>STL · 3MF · OBJ · GLB · GLTF</small>
    </div>
    <div class="library-heading"><h2>Files</h2><button class="button" type="button" data-action="recent">${icon('folder', 15)} Recent files</button></div>
    <div class="library-list" id="library-list"></div>
    <footer class="privacy-note">
      We care about your privacy. Your models stay on this device. Crash reports contain app error details only and can be turned off in Settings.
    </footer>
  </main>

  <div class="preview-shell" id="preview-shell" hidden>
    <div class="scrim" aria-hidden="true"></div>
    <section class="preview-window" id="preview-window" role="dialog" tabindex="-1" aria-labelledby="preview-title">
      <header class="preview-header">
        <div class="preview-file-icon">${icon('cube', 23)}</div>
        <div class="file-heading">
          <h1 id="preview-title">Twist Study.stl</h1>
          <div class="preview-subtitle" id="preview-subtitle">STL model</div>
        </div>
        <div class="window-buttons">
          <div class="file-navigation">
            ${toolButton('previous', 'chevron-left', 'Previous file')}
            ${toolButton('next', 'chevron-right', 'Next file')}
          </div>
          <span class="divider"></span>
          ${toolButton('tools', 'menu', 'All Tools', 'aria-controls="tools-menu" aria-expanded="false" aria-keyshortcuts="/"')}
          <span class="window-settings">${toolButton('settings', 'gear', 'Settings', 'aria-haspopup="dialog" aria-controls="settings-dialog"')}</span>
          ${toolButton('inspector', 'sidebar', 'Toggle inspector', 'aria-controls="inspector" aria-pressed="true"')}
          ${toolButton('fullscreen', 'maximize', 'Fullscreen', 'aria-pressed="false"')}
          ${toolButton('close', 'x', 'Close preview (Esc)')}
        </div>
        ${toolsMarkup}
      </header>

      <div class="preview-body">
        ${sidebarMarkup}
        <div class="model-stage">
          <section class="viewport" aria-label="Interactive 3D model viewport">
            <div class="render-host" id="render-host"></div>
            <button type="button" class="button focus-exit" data-action="focus">${icon('minimize-window', 16)} Exit focus</button>
          </section>
          <div class="viewport-options" aria-label="Active tool controls and status">
            <div class="viewport-message" id="viewport-message" role="status" hidden></div>
            ${modelToolsMarkup}
            <div class="measure-hint" id="measure-hint" role="status" hidden></div>
            <div class="edge-controls" id="measurement-controls" aria-label="Measurement controls" hidden>
              <label>Snap <select id="measurement-snap" aria-label="Measurement snapping">
                <option value="surface">Surface</option><option value="edge">Triangle edge</option><option value="vertex">Vertex</option>
              </select></label>
              <label>Mode <select id="measurement-mode" aria-label="Measurement mode"><option value="distance">Distance</option><option value="angle">Angle</option></select></label>
              <button type="button" class="button" data-action="clear-measurement">Clear</button>
              <button type="button" class="button" data-action="pin-measurement" id="save-measurement" disabled>Save</button>
            </div>
            <div class="edge-controls" id="render-modes" role="group" aria-label="Rendering modes" hidden>
              ${[['solid', 'cube', 'Studio'], ['clay', 'blend', 'Clay'], ['wireframe', 'wireframe', 'Wireframe'], ['xray', 'layers', 'X-Ray'], ['silhouette', 'eye', 'Silhouette']]
                .map(([action, glyph, label]) => `<button class="button" data-action="${action}" aria-pressed="false">${icon(glyph, 15)} ${label}</button>`).join('')}
            </div>
            <div class="inspect-overlay" id="bounds-overlay" hidden></div>
            <div class="inspect-overlay" id="face-hint" role="status" hidden></div>
            <div class="inspect-overlay" id="orientation-legend" hidden>Blue front · Red back</div>
            <label class="inspect-overlay" id="overhang-overlay" hidden>Overhang from vertical <input type="range" min="5" max="85" value="45" id="overhang-angle" aria-label="Overhang angle from vertical"><output id="overhang-value">45°</output></label>
            ${sectionMarkup}
            ${preparationControls}
          </div>
        </div>

        <aside class="view-edge" aria-label="Model orientation and units">
          <div class="orientation">
            <div class="orientation-cube" role="group" aria-label="Orientation cube">
              <div class="cube-body">
                ${views.slice(0, 6).map(([name, label]) => `<button type="button" class="cube-face cube-${name}" data-view="${name}" title="${label} view" aria-label="${label} view"${['front', 'right', 'top'].includes(name) ? '' : ' hidden'}>${label}</button>`).join('')}
              </div>
            </div>
            <button type="button" class="view-menu-button" data-action="views" aria-label="Camera view" aria-describedby="current-view" aria-controls="view-menu" aria-expanded="false"><span class="sr-only" id="current-view">Perspective</span><span id="current-view-label" aria-hidden="true">Persp.</span>${icon('chevron-down', 10)}</button>
            <div class="view-menu" id="view-menu" role="region" aria-label="Camera view" hidden>
              <div class="camera-menu-group" role="group" aria-labelledby="projection-menu-title">
                <p id="projection-menu-title">Projection</p>
                <button type="button" data-projection="perspective" aria-pressed="true">Perspective ${icon('check', 13)}</button>
                <button type="button" data-projection="orthographic" aria-pressed="false">Orthographic ${icon('check', 13)}</button>
              </div>
              <div class="camera-menu-group" role="group" aria-labelledby="view-menu-title">
                <p id="view-menu-title">Direction</p>
                ${views.map(([name, label]) => `<button type="button" data-view="${name}" aria-pressed="false">${label} ${icon('check', 13)}</button>`).join('')}
              </div>
              <div class="camera-menu-group" role="group" aria-labelledby="framing-menu-title">
                <p id="framing-menu-title">Framing</p>
                <button type="button" data-action="frame-model">Frame model</button>
                <button type="button" data-action="frame-selected">Frame selected</button>
                <button type="button" data-action="reset-camera">Reset view</button>
              </div>
            </div>
          </div>

          <div class="view-readout">
            <div class="axis-key" id="axis-key" aria-hidden="true">
              <svg width="64" height="64" viewBox="0 0 64 64" fill="none">
                ${['x', 'y', 'z'].map(axis => `<g data-axis="${axis}">
                  <line x1="32" y1="32" x2="32" y2="32"/>
                  <circle cx="32" cy="32" r="1.7"/>
                  <text x="32" y="32">${axis.toUpperCase()}</text>
                </g>`).join('')}
                <circle cx="32" cy="32" r="2"/>
              </svg>
            </div>
            <div class="viewport-unit">mm</div>
          </div>
        </aside>

        <aside class="inspector" id="inspector" aria-label="Model inspector">
          <div class="inspector-heading">
            <div>${icon('shield', 17)}<h2>Smart Inspector</h2></div>
            ${toolButton('inspector', 'sidebar', 'Hide inspector')}
          </div>
          <div class="inspector-scroll">
            <details class="section" id="readiness-details">
              <summary>Print readiness <small id="readiness-indicator"></small>${icon('chevron-down', 14)}</summary>
              <div id="readiness-status" class="readiness-status" aria-live="polite"></div>
              ${preflightQuickActions}
            </details>
            <details class="section" id="build-volume-details" open>
              <summary>Build volume ${icon('chevron-down', 14)}</summary>
              <div class="printer">
                <div class="printer-icon">${icon('box', 18)}</div>
                <div><b id="printer-label">Bambu Lab A1 Mini</b><span id="printer-volume">180 × 180 × 180 mm</span></div>
                <div id="fit-status"></div>
              </div>
              <p class="fit-note" id="fit-note" hidden></p>
              <details id="clearance-details" class="transform">
                <summary>Build-volume clearance ${icon('chevron-down', 13)}</summary>
                <div id="clearance-readout"></div>
              </details>
              <details class="transform" id="model-transform">
                <summary>${icon('move', 14)} Transform model ${icon('chevron-down', 13)}</summary>
                <form id="transform-form">
                  <dl class="transform-size"><dt>Original</dt><dd id="transform-original-size">—</dd><dt>Current</dt><dd id="transform-current-size">—</dd></dl>
                  <div class="transform-row"><span>Rotation (°)</span>${['X','Y','Z'].map((axis) => `<input type="number" step="any" value="0" name="r${axis}" aria-label="Rotation ${axis} in degrees" title="Rotation ${axis}">`).join('')}</div>
                  <div class="transform-row"><span id="position-label">Position (mm)</span>${['X','Y','Z'].map((axis) => `<input type="number" step="any" value="0" name="p${axis}" aria-label="Position ${axis} in millimeters" title="Position ${axis}">`).join('')}</div>
                  <div class="transform-row scale-row"><label for="scale-input">Scale (%)</label><input id="scale-input" type="number" step="any" min="0.1" max="10000" value="100" name="scale"></div>
                  <label class="transform-unlock"><input id="unlock-scale" type="checkbox"> Unlock printer-axis scaling</label>
                  <div class="transform-row" id="axis-scale-row" hidden><span>Axis scale (%)</span>${['X','Y','Z'].map(axis => `<input type="number" min="0.1" max="10000" step="any" value="100" name="s${axis}" aria-label="Scale ${axis} percent" title="Scale ${axis} percent">`).join('')}</div>
                  <div class="transform-actions transform-steps">
                    <select id="transform-axis" aria-label="Transform step axis"><option>X</option><option>Y</option><option>Z</option></select>
                    <button type="button" class="text-button" data-action="transform-step" data-amount="-1" data-kind="move">−1 mm</button>
                    <button type="button" class="text-button" data-action="transform-step" data-amount="1" data-kind="move">+1 mm</button>
                    <button type="button" class="text-button" data-action="transform-step" data-amount="-90" data-kind="rotate">−90°</button>
                    <button type="button" class="text-button" data-action="transform-step" data-amount="90" data-kind="rotate">+90°</button>
                  </div>
                  <div class="transform-actions">
                    <button type="button" class="text-button" data-action="lay-flat" aria-pressed="false">Place on face</button>
                    <button type="button" class="text-button" data-action="drop-plate">Drop to plate</button>
                    <button type="button" class="text-button" data-action="reset-transform">Reset</button>
                    <button type="button" class="text-button" data-action="export">Export transformed STL</button>
                  </div>
                </form>
              </details>
            </details>
            <details class="section" open>
              <summary>Model information ${icon('chevron-down', 14)}</summary>
              <div id="model-information"></div>
            </details>
            <details class="section" open>
              <summary>Geometry ${icon('chevron-down', 14)}</summary>
              <div id="geometry-status" aria-live="polite"></div>
            </details>
            ${measurementHistoryMarkup}
            ${materialMarkup}
          </div>
          <div class="inspector-footer">
            <div class="handoff">
              <button class="button primary" data-action="bambu" aria-label="Open in Bambu Studio" title="Open in Bambu Studio">${icon('external', 16)}<span class="handoff-label">Open in Bambu Studio</span><span class="handoff-label-compact" aria-hidden="true">Bambu Studio</span></button>
              ${toolButton('download', 'download', 'Download original file')}
            </div>
          </div>
        </aside>
      </div>

      <footer class="file-tray">
        <button type="button" class="button tray-ai" data-action="ask-ai" aria-label="Ask AI" aria-haspopup="dialog" aria-controls="ai-dialog" title="Ask AI">${icon('chat', 16)} <span>Ask AI</span></button>
        <div class="file-list" id="file-list" role="group" aria-labelledby="tray-files-label"></div>
        <div class="tray-heading">
          <div class="tray-label"><h2 id="tray-files-label">Files</h2><span class="file-count" id="file-count">0</span></div>
          <div class="tray-actions">
            <button type="button" class="tray-add" data-action="recent" aria-label="Recent files" title="Recent files">${icon('folder', 15)} <span>Recent</span></button>
            <button type="button" class="tray-add" data-action="files" aria-label="Add files" title="Add files">${icon('plus', 15)} <span>Add</span></button>
          </div>
        </div>
      </footer>
      <button type="button" id="resize-preview" class="icon-button" title="Drag or use arrow keys to resize. Double-click to reset" aria-label="Resize preview">${icon('resize', 15)}</button>
    </section>
    <div class="shortcut-bar">
      <div class="shortcuts"><span><kbd>Space</kbd> Preview</span><span><kbd>Esc</kbd> Close</span><span class="switch-shortcut"><kbd>←</kbd><kbd>→</kbd> Switch files</span></div>
      <div class="privacy">${icon('lock', 13)} Models stay local · Crash reporting in Settings</div>
    </div>
  </div>

  <input type="file" id="file-input" multiple hidden>
  <div class="drag-overlay" id="drag-overlay" hidden>
    <div>${icon('upload', 35)}<strong>Drop to preview</strong><span>STL, 3MF, OBJ, GLB, or GLTF</span></div>
  </div>
  <div class="toast" id="toast" role="status" hidden></div>
  <dialog class="handoff-dialog" id="handoff-dialog" aria-labelledby="handoff-title">
    <div class="handoff-heading"><div class="preview-file-icon">${icon('external',21)}</div>${toolButton('dismiss-handoff', 'x', 'Close')}</div>
    <h2 id="handoff-title">Open in Bambu Studio</h2>
    <p id="handoff-note"></p>
    <div id="handoff-options">
      <button type="button" class="button primary" data-action="handoff-download">${icon('download', 16)} Download original</button>
      <button type="button" id="handoff-recognized" class="button" data-action="handoff-recognized" hidden>${icon('download', 16)} <span id="handoff-recognized-label"></span></button>
      <button type="button" id="handoff-transformed" class="button" data-action="handoff-transformed" hidden>${icon('download', 16)} Download prepared 3MF</button>
    </div>
  </dialog>
  <dialog class="handoff-dialog studio-dialog" id="ai-dialog" aria-labelledby="ai-title">
    <div class="studio-heading"><div class="settings-title"><span class="settings-icon">${icon('chat', 20)}</span><h2 id="ai-title">Ask AI</h2></div><button type="button" class="icon-button" data-studio-close aria-label="Close AI help">${icon('x', 17)}</button></div>
    <p>Open ChatGPT, Claude, or another assistant and paste the prompt. QuickLook keeps the model file on this device.</p>
    <label class="ai-field" for="ai-provider">AI assistant</label>
    <select id="ai-provider">
      ${Object.entries(aiProviders).map(([id, provider]) => `<option value="${id}">${provider.name}</option>`).join('')}
    </select>
    <label class="ai-field" for="ai-topic">Topic</label>
    <select id="ai-topic">
      <option value="readiness">Understand print readiness</option>
      <option value="scale">Check scale and printer fit</option>
      <option value="handoff">Prepare for Bambu Studio</option>
      <option value="edit">Edit model placement or scale</option>
    </select>
    <div id="ai-edit-request" hidden>
      <label class="ai-field" for="ai-request">What should change?</label>
      <textarea id="ai-request" rows="2" maxlength="800" placeholder="Rotate 90° around Z and drop onto the plate"></textarea>
    </div>
    <label class="ai-field" for="ai-question">Prompt to copy</label>
    <textarea id="ai-question" rows="7" readonly spellcheck="false"></textarea>
    <p class="studio-note" id="ai-status" role="status" hidden></p>
    <div class="studio-footer ai-actions">
      <button type="button" class="button" data-action="copy-ai">${icon('copy', 15)} Copy prompt</button>
      <a class="button primary" id="ai-launch" href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer"><span id="ai-launch-label">Open ChatGPT</span> ${icon('external', 14)}</a>
    </div>
    <details class="ai-edit" id="ai-edit" open hidden>
      <summary>Review an AI edit ${icon('chevron-down', 14)}</summary>
      <label class="ai-field" for="ai-response">Paste the JSON reply</label>
      <textarea id="ai-response" rows="3" maxlength="4096" spellcheck="false" autocapitalize="off" autocomplete="off"></textarea>
      <div class="ai-edit-review" id="ai-edit-review" role="status" hidden></div>
      <div class="studio-footer ai-actions">
        <button type="button" class="button" data-action="preview-ai-edit">Review edit</button>
        <button type="button" class="button primary" data-action="apply-ai-edit" disabled>Apply edit</button>
      </div>
    </details>
  </dialog>
  ${settingsMarkup}
  ${installMarkup}
  ${unitPromptMarkup}
  ${studioMarkup}
  ${customizeMarkup}
  ${preflightMarkup}
  ${preparationDialogs}
  <div class="quicklook-tooltip" id="quicklook-tooltip" aria-hidden="true" hidden></div>
`;

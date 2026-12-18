import { icon } from './icons.js';
import { approvedDefaults, isCustomPrinter, preferenceChoices } from './preferences.js';
import { builtInPresets, readPresets, writePresets } from './presets.js';

const categories = [
  ['general', 'General'],
  ['appearance', 'Appearance'],
  ['viewer', 'Viewer'],
  ['controls', 'Controls'],
];

function selectRow(name, label, description = '') {
  return `<label class="preference-row" for="setting-${name}">
    <span><b>${label}</b>${description ? `<small>${description}</small>` : ''}</span>
    <select name="${name}" id="setting-${name}">
      ${Object.entries(preferenceChoices[name]).map(([value, text]) => `<option value="${value}">${text}</option>`).join('')}
    </select>
  </label>`;
}

function toggleRow(name, label, description = '') {
  return `<label class="preference-row preference-toggle" for="setting-${name}">
    <span><b>${label}</b>${description ? `<small>${description}</small>` : ''}</span>
    <input type="checkbox" role="switch" name="${name}" id="setting-${name}">
  </label>`;
}

function settingsLink(action, glyph, label) {
  return `<button type="button" class="settings-link" data-action="${action}" aria-haspopup="dialog">
    ${icon(glyph, 17)} <span>${label}</span> ${icon('chevron-right', 14)}
  </button>`;
}

export const settingsMarkup = `
  <dialog class="settings-dialog" id="settings-dialog" aria-labelledby="settings-title">
    <div class="settings-header">
      <div class="settings-title"><span class="settings-icon">${icon('gear', 20)}</span><h2 id="settings-title">Settings</h2></div>
      <button type="button" class="icon-button" data-settings-close aria-label="Close settings">${icon('x', 18)}</button>
    </div>
    <div class="settings-tabs" role="tablist" aria-label="Settings categories">
      ${categories.map(([id, label], index) => `<button type="button" role="tab" id="settings-tab-${id}" data-settings-tab="${id}" aria-controls="settings-panel-${id}" aria-selected="${index === 0}" tabindex="${index === 0 ? 0 : -1}">${label}</button>`).join('')}
    </div>
    <form id="settings-form" class="settings-content">
      <div class="preference-group" role="tabpanel" id="settings-panel-general" aria-labelledby="settings-tab-general">
        ${selectRow('printer', 'Printer', 'Build plate and fit limits')}
        <fieldset class="custom-printer" id="custom-printer" hidden>
          <legend>Custom printer</legend>
          <label for="printer-name">Printer name</label>
          <input type="text" name="printerName" id="printer-name" placeholder="Printer name" autocomplete="off" maxlength="80">
          <div class="printer-dimensions">
            ${['Width', 'Depth', 'Height'].map((axis) => `<label>${axis} (mm)<input type="number" step="any" min="0" name="printer${axis}" aria-label="Build ${axis.toLowerCase()} in millimeters"></label>`).join('')}
          </div>
          <p id="custom-printer-note" class="settings-note" hidden>Enter a name and three positive dimensions to apply this printer.</p>
        </fieldset>
        ${selectRow('displayUnit', 'Display units', 'Dimensions, positions and measurements')}
        ${selectRow('sourceUnit', 'Unitless files', 'Source units for new STL and OBJ files')}
        ${toggleRow('automaticInspection', 'Automatic geometry inspection', 'Check the mesh when opening a model')}
        ${settingsLink('settings-install', 'download', 'Install QuickLook')}
        <label class="preference-row preference-toggle" for="crash-reporting">
          <span><b>Send crash reports</b><small>On by default. Reports contain only error types and app code locations. This browser remembers your choice.</small></span>
          <input type="checkbox" role="switch" id="crash-reporting">
        </label>
        <p class="settings-note" id="crash-reporting-status" role="status"></p>
        <section class="preset-fields" aria-label="Settings presets">
          <label for="settings-preset">Settings preset</label>
          <div class="preset-row">
            <select id="settings-preset"></select>
            <button type="button" class="button" data-preset="apply">Apply</button>
            <button type="button" class="icon-button" data-preset="remove" aria-label="Remove saved preset" hidden>${icon('x', 15)}</button>
          </div>
          <div class="preset-row">
            <input id="preset-name" type="text" placeholder="Preset name" maxlength="48" aria-label="Preset name" autocomplete="off">
            <button type="button" class="button" data-preset="save">Save preset</button>
          </div>
          <p class="settings-note" id="settings-preset-status" role="status"></p>
        </section>
        <details class="settings-individual-reset">
          <summary>Reset an individual setting</summary>
          <div class="preset-row"><select id="individual-setting" aria-label="Setting to reset"></select>
            <button type="button" class="button" data-restore-setting>Reset selected</button></div>
          <p class="settings-note" id="individual-setting-status" role="status"></p>
        </details>
      </div>
      <div class="preference-group" role="tabpanel" id="settings-panel-appearance" aria-labelledby="settings-tab-appearance" hidden>
        <div class="appearance-preview" aria-hidden="true"><div class="appearance-preview-grid"></div>${icon('cube', 44)}</div>
        ${selectRow('appearance', 'Appearance')}
        ${selectRow('textSize', 'Interface size', 'Scale text, controls and panels together')}
        ${selectRow('sidebarLayout', 'Tool sidebar')}
        ${selectRow('sidebarSide', 'Sidebar side')}
        ${selectRow('sidebarIcons', 'Sidebar icon size')}
        ${settingsLink('settings-toolbar', 'customize-sidebar', 'Customize sidebar')}
        ${selectRow('modelColor', 'Model color', 'Automatic adapts to the current appearance')}
        <label class="preference-row" id="custom-color-row" for="setting-customColor" hidden>
          <span><b>Custom color</b></span><input type="color" name="customColor" id="setting-customColor" value="#a4a4a4">
        </label>
        ${selectRow('filamentFinish', 'Filament finish', 'Surface finish for custom colors')}
        ${selectRow('background', 'Viewport background')}
      </div>
      <div class="preference-group" role="tabpanel" id="settings-panel-viewer" aria-labelledby="settings-tab-viewer" hidden>
        ${selectRow('quality', 'Rendering quality', 'Resolution and shadow detail')}
        ${selectRow('lighting', 'Lighting', 'Change the contrast and direction of the viewport lights')}
        ${selectRow('projection', 'Default camera', 'Perspective depth or parallel projection')}
        ${selectRow('surfaceMode', 'Display mode')}
        ${toggleRow('buildPlate', 'Build plate')}
        ${toggleRow('grid', 'Reference grid')}
        ${toggleRow('axes', 'Coordinate axes')}
        ${toggleRow('shadows', 'Shadows', 'Ground shadows in Studio and Clay')}
        ${toggleRow('autoRotate', 'Auto rotate')}
        ${selectRow('magnifierSize', 'Magnifier size')}
        ${selectRow('magnifierZoom', 'Magnifier zoom')}
        ${selectRow('measurementLabels', 'Measurement labels', 'Layout for exported model previews')}
      </div>
      <div class="preference-group" role="tabpanel" id="settings-panel-controls" aria-labelledby="settings-tab-controls" hidden>
        ${selectRow('mouseControls', 'Mouse controls')}
        <p class="settings-note" id="mouse-help"></p>
        <p class="settings-note touch-controls">Drag with one finger to orbit. Pinch to zoom or drag with two fingers to pan.</p>
        ${selectRow('animations', 'Animations')}
        <p class="settings-note">QuickLook follows your device’s reduced-motion preference.</p>
        <div class="settings-links">
          ${settingsLink('settings-shortcuts', 'keyboard', 'Keyboard shortcuts')}
          ${settingsLink('settings-watch', 'folder', 'Watch Downloads')}
        </div>
      </div>
    </form>
    <footer class="settings-footer">
      <button type="button" class="text-button settings-reset" data-settings-reset aria-label="Reset settings to defaults" title="Reset settings to defaults">${icon('rotate-ccw', 15)} Reset</button>
      <button type="button" class="button primary" data-settings-close>Done</button>
    </footer>
  </dialog>
`;

export const unitPromptMarkup = `
  <dialog class="handoff-dialog unit-dialog" id="unit-dialog" aria-labelledby="unit-dialog-title">
    <div class="preview-file-icon">${icon('ruler', 21)}</div>
    <h2 id="unit-dialog-title">Choose source units</h2>
    <p><b id="unit-file-name"></b> has no embedded unit. Choose the unit used to create the model so QuickLook can check its physical size.</p>
    <form id="unit-dialog-form">
      <label for="unit-dialog-select">Source units</label>
      <select id="unit-dialog-select" name="unit">
        <option value="mm">Millimeters (suggested)</option>
        <option value="cm">Centimeters</option>
        <option value="in">Inches</option>
        <option value="m">Meters</option>
      </select>
      <div class="unit-actions"><button type="button" class="button" data-action="cancel-units">Cancel</button><button type="submit" class="button primary">Use units</button></div>
    </form>
  </dialog>
`;

export function mountSettings({ getPreferences, update, reset }) {
  const panel = document.querySelector('#settings-dialog');
  const form = panel.querySelector('#settings-form');
  const tabs = [...panel.querySelectorAll('[data-settings-tab]')];
  const preset = panel.querySelector('#settings-preset');
  const presetName = panel.querySelector('#preset-name');
  const presetStatus = panel.querySelector('#settings-preset-status');
  const savePreset = panel.querySelector('[data-preset="save"]');
  const individualSetting = panel.querySelector('#individual-setting');
  const individualStatus = panel.querySelector('#individual-setting-status');
  let presets = readPresets();
  const { elements } = form;
  let closePending = false;
  let tab = 'general';
  for (const field of elements) {
    if (!field.name || !Object.hasOwn(approvedDefaults, field.name)) continue;
    const label = field.labels?.[0]?.querySelector('b')?.textContent;
    if (label) individualSetting.add(new Option(label, field.name));
  }

  function syncPresets(value = '') {
    preset.replaceChildren(new Option('Choose a preset', ''));
    for (const [id, entry] of Object.entries(builtInPresets)) preset.add(new Option(entry.name, id));
    presets.forEach((entry, index) => preset.add(new Option(entry.name, `saved-${index}`)));
    preset.value = value;
    syncPresetActions();
  }

  function syncPresetActions() {
    panel.querySelector('[data-preset="apply"]').disabled = !preset.value;
    panel.querySelector('[data-preset="remove"]').hidden = !preset.value.startsWith('saved-');
  }

  function updateRows() {
    panel.querySelector('#custom-printer').hidden = elements.printer.value !== 'custom';
    panel.querySelector('#custom-color-row').hidden = elements.modelColor.value !== 'custom';
    elements.filamentFinish.closest('label').hidden = elements.modelColor.value !== 'custom';
    panel.querySelector('#mouse-help').textContent = elements.mouseControls.value === 'blender'
      ? 'Middle-drag or Alt/Option-drag to orbit. Add Shift to pan. Scroll to zoom.'
      : 'Left-drag to orbit, right-drag to pan, and scroll to zoom.';
  }

  function sync() {
    const preferences = getPreferences();
    for (const [name, value] of Object.entries(preferences)) {
      const field = elements.namedItem(name);
      if (!field) continue;
      if (field.type === 'checkbox') field.checked = value;
      else if (value != null) field.value = value;
      else if (name === 'customColor') field.value = '#a4a4a4';
    }
    elements.printerName.value = preferences.customPrinter?.name ?? '';
    ['Width', 'Depth', 'Height'].forEach((axis, index) => {
      elements.namedItem(`printer${axis}`).value = preferences.customPrinter?.dimensions[index] ?? '';
    });
    panel.querySelector('#custom-printer-note').hidden = true;
    updateRows();
    if (panel.open) positionPanel();
  }

  function selectTab(next, focus = false) {
    tab = next;
    for (const button of tabs) {
      const active = button.dataset.settingsTab === tab;
      button.tabIndex = active ? 0 : -1;
      button.setAttribute('aria-selected', String(active));
      document.getElementById(button.getAttribute('aria-controls')).hidden = !active;
      if (active && focus) button.focus();
    }
    form.scrollTop = 0;
  }

  function open() {
    if (panel.open) return;
    if (document.fullscreenElement && document.fullscreenElement !== panel.parentElement) {
      document.fullscreenElement.append(panel);
    }
    sync();
    presets = readPresets();
    syncPresets();
    presetName.value = '';
    presetStatus.textContent = '';
    individualStatus.textContent = '';
    positionPanel();
    panel.showModal();
    selectTab(tab, true);
  }

  function positionPanel() {
    const fullscreen = document.fullscreenElement ?? document.querySelector('.fullscreen-fallback');
    const header = (fullscreen ?? document).querySelector(fullscreen ? '.preview-header' : '.app-header');
    const actions = header?.querySelector(fullscreen ? '.window-buttons' : '.header-actions');
    if (!header || !actions) return;
    panel.style.setProperty('--settings-top', `${Math.max(8, header.getBoundingClientRect().bottom + 10)}px`);
    panel.style.setProperty('--settings-right', `${Math.max(12, document.documentElement.clientWidth - actions.getBoundingClientRect().right)}px`);
  }

  window.addEventListener('resize', () => { if (panel.open) positionPanel(); });
  if ('ResizeObserver' in window) {
    const headerObserver = new ResizeObserver(() => { if (panel.open) positionPanel(); });
    for (const header of document.querySelectorAll('.app-header, .preview-header')) headerObserver.observe(header);
  }

  function close() {
    if (!panel.open || closePending) return;
    closePending = true;
    panel.classList.add('settings-closing');
    const finish = () => {
      panel.close();
      panel.classList.remove('settings-closing');
      if (panel.parentElement !== document.querySelector('#app')) document.querySelector('#app').append(panel);
      closePending = false;
    };
    const animations = panel.getAnimations();
    if (animations.length) void Promise.allSettled(animations.map(animation => animation.finished)).then(finish);
    else finish();
  }

  panel.addEventListener('click', (event) => {
    if (event.target === panel) {
      const { left, right, top, bottom } = panel.getBoundingClientRect();
      if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) close();
      return;
    }
    const button = event.target.closest('button');
    if (button?.hasAttribute('data-settings-close')) close();
    if (button?.hasAttribute('data-settings-reset')) { reset(); sync(); }
    if (button?.hasAttribute('data-restore-setting')) {
      const name = individualSetting.value;
      if (Object.hasOwn(approvedDefaults, name)) {
        update({ [name]: approvedDefaults[name] });
        sync();
        individualStatus.textContent = `${individualSetting.selectedOptions[0].textContent} reset.`;
      }
    }
    if (button?.dataset.settingsTab) selectTab(button.dataset.settingsTab);
    if (button?.dataset.preset) {
      const { preset: action } = button.dataset;
      const index = preset.value.startsWith('saved-') ? Number(preset.value.slice(6)) : -1;
      if (action === 'apply') {
        const entry = index < 0 ? builtInPresets[preset.value] : presets[index];
        if (entry) {
          update(entry.values);
          sync();
          presetStatus.textContent = `${entry.name} applied.`;
        }
      } else {
        const name = presetName.value.trim();
        if (action === 'save' && !name) {
          presetStatus.textContent = 'Name the preset first.';
          presetName.focus();
          return;
        }
        try {
          if (action === 'save') {
            const next = presets.filter(entry => entry.name !== name);
            next.push({ name, values: getPreferences() });
            writePresets(next);
            presets = next;
            syncPresets(`saved-${presets.length - 1}`);
            presetName.value = '';
            presetStatus.textContent = `${name} saved.`;
          } else if (index >= 0) {
            const next = presets.filter((entry, slot) => slot !== index);
            writePresets(next);
            presets = next;
            syncPresets();
            presetStatus.textContent = 'Preset removed.';
            preset.focus();
          }
        } catch {
          presetStatus.textContent = 'Preset storage is unavailable.';
        }
      }
    }
  });
  panel.addEventListener('cancel', (event) => { event.preventDefault(); close(); });
  panel.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target === presetName && !event.isComposing) {
      event.preventDefault();
      savePreset.click();
      return;
    }
    if (!tabs.includes(event.target) || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const index = tabs.indexOf(event.target);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1
      : (index + (event.key === 'ArrowLeft' ? -1 : 1) + tabs.length) % tabs.length;
    selectTab(tabs[next].dataset.settingsTab, true);
  });
  form.addEventListener('submit', (event) => event.preventDefault());
  preset.addEventListener('change', syncPresetActions);
  form.addEventListener('input', ({ target }) => {
    const { name, value, checked, type } = target;
    if (!name) return;
    updateRows();
    if (name.startsWith('printer')) {
      if (elements.printer.value !== 'custom') {
        update({ printer: elements.printer.value });
        return;
      }
      const customPrinter = {
        name: elements.printerName.value.trim(),
        dimensions: ['Width', 'Depth', 'Height'].map(axis => elements.namedItem(`printer${axis}`).valueAsNumber),
      };
      const valid = isCustomPrinter(customPrinter);
      panel.querySelector('#custom-printer-note').hidden = valid;
      if (valid) update({ printer: 'custom', customPrinter });
      return;
    }
    if (name === 'modelColor' && value === 'custom') {
      update({ modelColor: 'custom', customColor: elements.customColor.value });
      return;
    }
    update({ [name]: type === 'checkbox' ? checked : value });
  });

  return { open, close };
}

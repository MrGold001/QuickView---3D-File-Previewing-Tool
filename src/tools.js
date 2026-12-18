import { icon } from './icons.js';
import { preferenceChoices } from './preferences.js';

const catalog = [
  ['measure', 'ruler', 'Measure distance', 'M', true],
  ['angle', 'axes', 'Measure angle', 'A', true],
  ['snap', 'crosshair', 'Snap to vertices', '', true],
  ['frame-model', 'frame-model', 'Frame model', 'H'],
  ['frame-selected', 'crosshair', 'Frame selected', '', true],
  ['rendering', 'layers', 'Rendering modes', 'D', true],
  ['transform', 'move', 'Transform model', 'T'],
  ['drop-plate', 'plate', 'Drop to build plate'],
  ['section', 'section-cut', 'Cross-section', 'C', true],
  ['bounds', 'box', 'Bounding box', 'B', true],
  ['readiness', 'shield', 'Smart Inspector', 'I'],
  ['scale-issues', 'alert', 'Check source units'],
  ['size-reference', 'ruler', 'Real-world size reference'],
  ['tolerance', 'ruler', 'Component clearance'],
  ['repair', 'scan', 'Preview mesh cleanup'],
  ['before-after', 'sidebar', 'Before and after'],
  ['versions', 'layers', 'Version history'],
  ['undo-model', 'rotate-ccw', 'Undo model edit'],
  ['redo-model', 'rotate-ccw', 'Redo model edit'],
  ['annotations', 'pin', 'Model annotations'],
  ['watch', 'folder', 'Watch Downloads'],
  ['performance', 'info', 'Performance diagnostics'],
  ['clearance', 'grid', 'Build-volume clearance'],
  ['highlight', 'scan', 'Highlight geometry issues', '', true],
  ['overhang', 'layers', 'Overhang preview', '', true],
  ['orientation', 'eye', 'Face orientation', '', true],
  ['lay-flat', 'plate', 'Lay face flat', '', true],
  ['exact-scale', 'maximize', 'Smart Resize'],
  ['fit-printer', 'plate', 'Fit to Printer'],
  ['align-parts', 'move', 'Align Parts'],
  ['bed-contact', 'plate', 'Bed Contact', '', true],
  ['print-footprint', 'grid', 'Print Footprint'],
  ['hole', 'crosshair', 'Hole Inspector', '', true],
  ['part-export', 'download', 'Export a Part'],
  ['magnifier', 'search', 'Geometry Magnifier', '', true],
  ['surface-select', 'scan', 'Surface Selector', '', true],
  ['compare', 'sidebar', 'Compare models'],
  ['copy-dimensions', 'copy', 'Copy dimensions'],
  ['measurement-history', 'ruler', 'Measurement History'],
  ['measurement-labels', 'file', 'Measurement Labels'],
  ['view-favorites', 'eye', 'View Favorites'],
  ['filament', 'blend', 'Filament preview'],
  ['lighting', 'sun', 'Viewport lighting'],
  ['rotate', 'rotate-ccw', 'Auto rotate', '', true],
  ['screenshot', 'download', 'Export screenshot'],
  ['export', 'download', 'Export transformed STL'],
  ['export-3mf', 'download', 'Export transformed 3MF'],
  ['report', 'file', 'Inspection Report'],
  ['focus', 'maximize', 'Focus mode', 'F', true],
  ['reset-camera', 'rotate-ccw', 'Reset camera', 'R'],
  ['grid', 'grid', 'Toggle grid', 'G', true],
  ['axes', 'axes', 'Toggle axes', '', true],
  ['plate', 'plate', 'Toggle build plate', '', true],
  ['shadows', 'sun', 'Toggle shadows', '', true],
  ['solid', 'cube', 'Studio display', '', true],
  ['clay', 'blend', 'Clay display', '', true],
  ['wireframe', 'wireframe', 'Wireframe display', '', true],
  ['xray', 'layers', 'X-ray display', '', true],
  ['silhouette', 'eye', 'Silhouette', '', true],
  ['views', 'cube', 'Camera views', 'V'],
  ['inspector', 'sidebar', 'Toggle inspector'],
  ['fullscreen', 'maximize', 'Fullscreen', '', true],
  ['settings', 'gear', 'Settings'],
  ['recent', 'folder', 'Recent files'],
  ['files', 'plus', 'Open files'],
  ['ask-ai', 'chat', 'Ask AI', 'Q'],
  ['download', 'download', 'Download original file'],
  ['bambu', 'external', 'Open in Bambu Studio'],
];
const byAction = new Map(catalog.map(tool => [tool[0], tool]));
const defaults = { order: ['frame-model', 'reset-camera', 'measure', 'rendering', 'transform', 'section', 'readiness', 'settings'], pinned: ['frame-model', 'reset-camera'], width: 160 };
const key = 'quicklook.tools.v1';
const workspaceKey = 'quicklook.workspaces.v1';
const recentKey = 'quicklook.recent-tools.v1';
const originalShortcuts = Object.fromEntries(catalog.filter(tool => tool[3]).map(tool => [tool[0], tool[3].toLowerCase()]));
const addedShortcuts = ['frame-model', 'rendering', 'transform', 'section', 'readiness', 'grid', 'views', 'ask-ai'];
const shortcutRevision = 1;
export const shortcuts = new Map(catalog.filter(tool => tool[3]).map(tool => [tool[3].toLowerCase(), tool[0]]));
const builtInWorkspaces = {
  Review: { ...defaults, layout: 'icons' },
  Preflight: { ...defaults, order: ['readiness', 'measure', 'clearance', 'tolerance', 'versions'], pinned: ['readiness', 'measure'], layout: 'expanded', width: 176 },
  Presentation: { ...defaults, order: ['focus', 'filament', 'lighting', 'screenshot', 'rotate'], pinned: ['focus'], layout: 'collapsed' },
  'Print Prep': {
    ...defaults, layout: 'icons',
    order: ['exact-scale', 'bed-contact', 'magnifier', 'hole', 'measure', 'fit-printer', 'print-footprint', 'readiness', 'settings'],
    pinned: ['exact-scale', 'bed-contact', 'magnifier', 'hole', 'measure'],
    groups: [{ before: 'fit-printer', name: 'Print setup' }],
  },
};

function command([action, glyph, label, shortcut, toggle], inSidebar = false) {
  return `<button type="button" class="${inSidebar ? 'sidebar-command icon-button' : 'all-command'}" data-action="${action}"
    ${inSidebar ? `aria-label="${label}" title="${label}${shortcut ? ` · ${shortcut}` : ''}"` : ''}
    ${shortcut ? `aria-keyshortcuts="${shortcut}"` : ''} ${toggle ? 'aria-pressed="false"' : ''}>
    ${icon(glyph, 16)} <span>${label}</span>${!inSidebar && shortcut ? `<kbd>${shortcut}</kbd>` : ''}
  </button>`;
}

const customizeButton = (className = '') => `<button type="button" class="icon-button ${className}" data-action="customize-tools" aria-haspopup="dialog" aria-controls="customize-dialog" aria-label="Customize sidebar" title="Customize sidebar">${icon('customize-sidebar', 17)}</button>`;

export const toolsMarkup = `<div class="tools-menu" id="tools-menu" role="region" aria-labelledby="all-tools-title" hidden>
  <div class="all-tools-heading"><h2 id="all-tools-title">All Tools</h2>${customizeButton()}</div>
  <label class="all-tools-search" for="tool-query">${icon('search', 16)}<input type="search" placeholder="Search tools" aria-label="Search All Tools" id="tool-query" aria-controls="all-tools-results"></label>
  <div class="all-tools-results" id="all-tools-results"><div class="recent-tools" id="recent-tools" hidden></div>
    ${catalog.map(tool => command(tool)).join('')}<p id="tool-empty" role="status" hidden>No matching tools</p></div>
</div>`;

export const sidebarMarkup = `<nav id="tool-sidebar" class="tool-sidebar" aria-label="Tool sidebar">
  <button class="icon-button sidebar-layout" type="button" data-action="cycle-sidebar" aria-label="Change sidebar layout" title="Change sidebar layout">${icon('sidebar', 17)}</button>
  <div class="sidebar-scroll">
    <div id="sidebar-commands" role="group" aria-label="Favorite tools"></div>
  </div>
  <div class="sidebar-footer">${customizeButton('sidebar-customize')}</div>
</nav>`;

export const customizeMarkup = `<dialog class="handoff-dialog studio-dialog" id="customize-dialog" aria-labelledby="customize-title">
  <div class="studio-heading"><div class="settings-title"><span class="settings-icon">${icon('customize-sidebar', 20)}</span><h2 id="customize-title">Customize sidebar</h2></div><button type="button" class="icon-button" data-studio-close aria-label="Close customization">${icon('x', 17)}</button></div>
  <div class="customize-body">
    <label class="customize-layout">Layout <select id="customize-layout">${Object.entries(preferenceChoices.sidebarLayout)
      .map(([value, label]) => `<option value="${value}">${label}</option>`).join('')}</select></label>
    <label class="preflight-field" id="customize-width-row">Expanded width <input id="customize-width" type="range" min="112" max="248" step="4" value="160" aria-label="Expanded sidebar width"></label>
    <label class="customize-add-title" for="customize-add">Add a tool</label>
    <div class="customize-add"><select id="customize-add"></select><button class="button" type="button" data-sidebar-op="add">${icon('plus', 15)} Add</button></div>
    <p class="studio-note" id="customize-help">Drag a tool or use its arrows to move it. Pinned tools stay at the top.</p>
    <ol id="customize-order" aria-label="Sidebar tools" aria-describedby="customize-help"></ol>
    <p class="studio-note" id="customize-empty" hidden>No tools in the sidebar.</p>
    <p class="sr-only" id="sidebar-status" role="status"></p>
    <details class="toolbar-options">
      <summary>Groups and separators</summary>
      <p class="studio-note">Start a group before an unpinned tool. Leave its name blank for a separator.</p>
      <label class="preflight-field">Start before <select id="group-start"></select></label>
      <div class="customize-add"><input id="group-name" aria-label="Group name" placeholder="Group name" maxlength="36">
        <button type="button" class="button" data-sidebar-op="group-add">Add</button></div>
      <ul class="preflight-list" id="group-list"></ul>
    </details>
    <details class="toolbar-options" id="shortcut-options"><summary>Keyboard shortcuts</summary>
      <label class="preflight-field">Tool <select id="shortcut-tool"></select></label>
      <label class="preflight-field">Shortcut <input id="shortcut-key" maxlength="1" autocomplete="off" placeholder="Letter or number"></label>
      <div class="customize-add"><button class="button" data-sidebar-op="shortcut">Save shortcut</button><button class="button" data-sidebar-op="default-shortcuts">Reset shortcuts</button></div>
      <p class="studio-note" id="shortcut-status" role="status"></p>
      <dl class="shortcut-overview" id="shortcut-overview" aria-label="Active keyboard shortcuts"></dl>
    </details>
    <details class="toolbar-options"><summary>Workspace presets</summary>
      <div class="customize-add"><select id="workspace-choice" aria-label="Workspace preset"></select><button class="button" data-sidebar-op="workspace">Apply</button><button class="icon-button" data-sidebar-op="remove-workspace" aria-label="Remove saved workspace">${icon('x', 14)}</button></div>
      <div class="customize-add"><input id="workspace-name" placeholder="Workspace name" maxlength="48" aria-label="Workspace name"><button class="button" data-sidebar-op="save-workspace">Save current</button></div>
      <p class="studio-note" id="workspace-status" role="status"></p>
    </details>
  </div>
  <div class="studio-footer"><button class="button" type="button" data-sidebar-op="reset">Reset arrangement</button><button class="button primary" data-studio-close>Done</button></div>
</dialog>`;

export function mountTools({ getLayout, setLayout, syncStates, openDialog }) {
  const rail = document.querySelector('#tool-sidebar');
  const sidebar = document.querySelector('#sidebar-commands');
  const editor = document.querySelector('#customize-dialog');
  const editorList = editor.querySelector('ol');
  const sidebarStatus = editor.querySelector('#sidebar-status');
  const available = editor.querySelector('#customize-add');
  const layout = editor.querySelector('#customize-layout');
  const layoutButton = rail.querySelector('.sidebar-layout');
  const width = editor.querySelector('#customize-width');
  const workspace = editor.querySelector('#workspace-choice');
  const workspaceName = editor.querySelector('#workspace-name');
  const workspaceStatus = editor.querySelector('#workspace-status');
  const shortcutTool = editor.querySelector('#shortcut-tool');
  const shortcutKey = editor.querySelector('#shortcut-key');
  const shortcutStatus = editor.querySelector('#shortcut-status');
  const shortcutOverview = editor.querySelector('#shortcut-overview');
  const askButton = document.querySelector('.tray-ai');
  const query = document.querySelector('#tool-query');
  const toolResults = document.querySelector('#all-tools-results');
  const recentSection = document.querySelector('#recent-tools');
  const results = [...toolResults.querySelectorAll('.all-command')];
  const groupStart = editor.querySelector('#group-start');
  const groupName = editor.querySelector('#group-name');
  const groupList = editor.querySelector('#group-list');
  const validIds = ids => Array.isArray(ids) ? [...new Set(ids.filter(id => byAction.has(id)))] : [];
  const normalize = saved => {
    const order = Array.isArray(saved?.order) ? validIds(saved.order) : defaults.order;
    const keys = new Set();
    const bindings = {};
    for (const [id, key] of Object.entries(saved?.bindings ?? originalShortcuts)) {
      if (byAction.has(id) && typeof key === 'string' && /^[a-z0-9]$/.test(key) && !keys.has(key)) {
        bindings[id] = key;
        keys.add(key);
      }
    }
    if (saved?.bindings && saved.shortcutRevision !== shortcutRevision) {
      for (const id of addedShortcuts) {
        const key = originalShortcuts[id];
        if (bindings[id] || keys.has(key)) continue;
        bindings[id] = key;
        keys.add(key);
      }
    }
    const width = Number(saved?.width);
    const groups = Array.isArray(saved?.groups) ? [...new Map(saved.groups.filter(group =>
      order.includes(group?.before) && typeof group.name === 'string').map(group => [group.before, {
      before: group.before, name: group.name.slice(0, 36), collapsed: group.collapsed === true,
    }])).values()] : [];
    return {
      order, pinned: (saved?.pinned ? validIds(saved.pinned) : defaults.pinned).filter(id => order.includes(id)),
      bindings, groups, shortcutRevision, width: width >= 112 && width <= 248 ? width : defaults.width,
    };
  };
  let state = normalize(defaults);
  let workspaces = [];
  let recents = [];
  let drag;
  try {
    state = normalize(JSON.parse(localStorage.getItem(key)));
    const saved = JSON.parse(localStorage.getItem(workspaceKey));
    if (Array.isArray(saved)) workspaces = saved.filter(item => item && typeof item.name === 'string' && item.name.length <= 48).slice(0, 24);
    recents = validIds(JSON.parse(localStorage.getItem(recentKey))).slice(0, 5);
  } catch {
    // The sidebar remains usable when storage is disabled.
  }

  const ordered = () => [...state.pinned, ...state.order.filter(id => !state.pinned.includes(id))];
  for (const [id, , label] of catalog) shortcutTool.add(new Option(label, id));

  function renderRecentTools() {
    recentSection.hidden = !recents.length || Boolean(query.value.trim());
    recentSection.innerHTML = recents.length ? `<h3>Recently used</h3>${recents.map(id => {
      const [action, glyph, label, , toggle] = byAction.get(id);
      return command([action, glyph, label, state.bindings[id]?.toUpperCase(), toggle]);
    }).join('')}` : '';
  }

  function applyBindings() {
    shortcuts.clear();
    for (const [id, key] of Object.entries(state.bindings)) shortcuts.set(key, id);
    for (const result of results) {
      const key = state.bindings[result.dataset.action];
      result.querySelector('kbd')?.remove();
      if (key) {
        const label = document.createElement('kbd');
        label.textContent = key.toUpperCase();
        result.append(label);
        result.setAttribute('aria-keyshortcuts', key.toUpperCase());
      } else result.removeAttribute('aria-keyshortcuts');
    }
    const active = catalog.filter(([id]) => state.bindings[id]);
    shortcutOverview.innerHTML = [
      ['Toggle preview', 'Space'], ['Close tool or preview', 'Esc'], ['Switch files', '← / →'], ['All Tools', '/'],
      ...active.map(([id, , label]) => [label, state.bindings[id].toUpperCase()]),
    ].map(([label, key]) => `<div><dt>${label}</dt><dd><kbd>${key}</kbd></dd></div>`).join('');
    const askKey = state.bindings['ask-ai']?.toUpperCase();
    if (askKey) askButton.setAttribute('aria-keyshortcuts', askKey);
    else askButton.removeAttribute('aria-keyshortcuts');
    const askLabel = askKey ? `Ask AI · ${askKey}` : 'Ask AI';
    if (askButton.hasAttribute('data-tooltip')) askButton.dataset.tooltip = askLabel;
    else askButton.title = askLabel;
    renderRecentTools();
  }

  function renderWorkspace(selected = workspace.value) {
    workspace.replaceChildren(...Object.keys(builtInWorkspaces).map(name => new Option(name, name)),
      ...workspaces.map(({ name }, index) => new Option(name, `saved-${index}`)));
    if ([...workspace.options].some(option => option.value === selected)) workspace.value = selected;
    editor.querySelector('[data-sidebar-op="remove-workspace"]').disabled = !workspace.value.startsWith('saved-');
  }

  function syncShortcut() {
    shortcutKey.value = state.bindings[shortcutTool.value]?.toUpperCase() ?? '';
  }

  function renderSidebar() {
    const renderCommand = id => {
      const [action, glyph, label, , toggle] = byAction.get(id);
      return command([action, glyph, label, state.bindings[id]?.toUpperCase(), toggle], true);
    };
    sidebar.innerHTML = state.pinned.map(renderCommand).join('');
    let container = sidebar;
    for (const id of ordered().slice(state.pinned.length)) {
      const group = state.groups.find(item => item.before === id);
      if (group) {
        container = sidebar;
        if (!group.name) {
          const separator = document.createElement('hr');
          separator.className = 'sidebar-separator';
          sidebar.append(separator);
        } else {
          const section = document.createElement('div');
          section.className = 'sidebar-group';
          const toggle = document.createElement('button');
          toggle.type = 'button';
          toggle.className = 'sidebar-group-toggle';
          toggle.dataset.sidebarGroup = group.before;
          toggle.setAttribute('aria-expanded', String(!group.collapsed));
          toggle.setAttribute('aria-controls', `sidebar-group-${group.before}`);
          toggle.setAttribute('aria-label', group.name);
          toggle.title = group.name;
          const label = document.createElement('span');
          label.textContent = group.name;
          toggle.innerHTML = icon(group.collapsed ? 'chevron-right' : 'chevron-down', 13);
          toggle.append(label);
          container = document.createElement('div');
          container.id = `sidebar-group-${group.before}`;
          container.className = 'sidebar-group-tools';
          container.hidden = group.collapsed;
          section.append(toggle, container);
          sidebar.append(section);
        }
      }
      container.insertAdjacentHTML('beforeend', renderCommand(id));
    }
  }

  function renderGroups() {
    const starts = state.order.filter(id => !state.pinned.includes(id));
    const before = groupStart.value;
    groupStart.replaceChildren(...starts.map(id => new Option(byAction.get(id)[2], id)));
    if (starts.includes(before)) groupStart.value = before;
    groupStart.disabled = editor.querySelector('[data-sidebar-op="group-add"]').disabled = !starts.length;
    groupList.replaceChildren(...state.groups.map(group => {
      const item = document.createElement('li');
      item.className = 'sidebar-group-item';
      const label = document.createElement('span');
      label.textContent = `${group.name || 'Separator'} · before ${byAction.get(group.before)[2]}`;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'icon-button';
      remove.dataset.sidebarOp = 'group-remove';
      remove.dataset.id = group.before;
      remove.setAttribute('aria-label', `Remove ${group.name || 'separator'}`);
      remove.innerHTML = icon('x', 14);
      item.append(label, remove);
      return item;
    }));
  }

  function renderEditor() {
    const order = ordered();
    const active = document.activeElement;
    const focused = active?.dataset;
    const focusId = focused?.id;
    const focusOperation = focused?.sidebarOp;
    const focusIndex = [...editorList.children].indexOf(active?.closest('[data-tool-id]'));
    editorList.innerHTML = order.map((id, index) => {
      const [, glyph, label] = byAction.get(id);
      const pinned = state.pinned.includes(id);
      return `<li draggable="true" data-tool-id="${id}">
        <span class="drag-grip" aria-hidden="true">⠿</span>${icon(glyph, 15)}<span class="customize-name">${label}</span>
        <button class="icon-button" data-id="${id}" data-sidebar-op="up" aria-label="Move ${label} up" title="Move up" ${index && state.pinned.includes(order[index - 1]) === pinned ? '' : 'disabled'}>${icon('chevron-up', 14)}</button>
        <button class="icon-button" data-id="${id}" data-sidebar-op="down" aria-label="Move ${label} down" title="Move down" ${index + 1 < order.length && state.pinned.includes(order[index + 1]) === pinned ? '' : 'disabled'}>${icon('chevron-down', 14)}</button>
        <button class="icon-button" data-id="${id}" data-sidebar-op="pin" aria-label="Pin ${label}" aria-pressed="${pinned}" title="${pinned ? 'Unpin' : 'Pin'} tool">${icon('pin', 14)}</button>
        <button class="icon-button" data-id="${id}" data-sidebar-op="remove" aria-label="Remove ${label}" title="Remove tool">${icon('x', 14)}</button>
      </li>`;
    }).join('');
    const candidates = catalog.filter(([id]) => !state.order.includes(id)).map(([id, , label]) => new Option(label, id));
    available.replaceChildren(...(candidates.length ? candidates : [new Option('All tools added', '')]));
    available.disabled = editor.querySelector('[data-sidebar-op="add"]').disabled = !candidates.length;
    editor.querySelector('#customize-empty').hidden = order.length !== 0;
    renderGroups();
    if (focusOperation && focusId) {
      const row = editorList.querySelector(`[data-tool-id="${focusId}"]`) ?? editorList.children[Math.min(focusIndex, order.length - 1)];
      (row?.querySelector(`[data-sidebar-op="${focusOperation}"]:enabled`) ?? row?.querySelector('[data-sidebar-op="pin"]') ?? available).focus();
    }
  }

  function save() {
    const existing = new Map([...editorList.children].map(row => [row.dataset.toolId, row.getBoundingClientRect().top]));
    try { localStorage.setItem(key, JSON.stringify(state)); } catch {}
    renderSidebar();
    applyBindings();
    syncStates();
    if (editor.open) {
      renderEditor();
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches && document.documentElement.dataset.motion === 'smooth') {
        for (const row of editorList.children) {
          const previous = existing.get(row.dataset.toolId);
          if (previous == null) continue;
          const offset = previous - row.getBoundingClientRect().top;
          if (Math.abs(offset) > 0.5) row.animate?.([{ translate: `0 ${offset}px` }, { translate: '0 0' }], { duration: 150, easing: 'ease-out' });
        }
      }
    }
  }

  function syncLayout() {
    rail.dataset.layout = layout.value = getLayout();
    const label = `Change sidebar layout · ${preferenceChoices.sidebarLayout[layout.value]}`;
    layoutButton.setAttribute('aria-label', label);
    if (layoutButton.hasAttribute('data-tooltip')) layoutButton.dataset.tooltip = label;
    else layoutButton.title = label;
    editor.querySelector('#customize-width-row').hidden = layout.value !== 'expanded';
    rail.style.setProperty('--rail-width', state.width);
    width.value = state.width;
  }

  function move(id, target) {
    const group = state.pinned.includes(id) ? 'pinned' : 'order';
    if (!target || id === target || !state[group].includes(target)) return;
    const items = state[group].filter(value => value !== id);
    items.splice(state[group].indexOf(target), 0, id);
    state = { ...state, [group]: items };
    save();
    const order = ordered();
    sidebarStatus.textContent = `${byAction.get(id)[2]} moved to position ${order.indexOf(id) + 1} of ${order.length}.`;
  }

  rail.addEventListener('click', event => {
    const id = event.target.closest('[data-sidebar-group]')?.dataset.sidebarGroup;
    if (!id) return;
    state = { ...state, groups: state.groups.map(group =>
      group.before === id ? { ...group, collapsed: !group.collapsed } : group) };
    save();
    rail.querySelector(`[data-sidebar-group="${id}"]`)?.focus({ preventScroll: true });
  });

  editor.addEventListener('click', event => {
    const item = event.target.closest('[data-sidebar-op]');
    if (!item) return;
    const { sidebarOp: operation, id } = item.dataset;
    const { order, pinned } = state;
    if (operation === 'shortcut') {
      const binding = shortcutKey.value.toLowerCase();
      const conflict = shortcuts.get(binding);
      if ((binding && !/^[a-z0-9]$/.test(binding)) || (conflict && conflict !== shortcutTool.value)) {
        shortcutStatus.textContent = conflict ? `${binding.toUpperCase()} already opens ${byAction.get(conflict)[2]}.` : 'Use a letter or number.';
        return;
      }
      const bindings = { ...state.bindings };
      if (binding) bindings[shortcutTool.value] = binding;
      else delete bindings[shortcutTool.value];
      state = { ...state, bindings };
      shortcutStatus.textContent = binding ? 'Shortcut saved.' : 'Shortcut cleared.';
    } else if (operation === 'default-shortcuts') {
      state = { ...state, bindings: { ...originalShortcuts } };
      syncShortcut();
      shortcutStatus.textContent = 'Default shortcuts restored.';
    } else if (operation === 'save-workspace' || operation === 'remove-workspace') {
      const name = workspaceName.value.trim();
      if (operation === 'save-workspace' && (!name || workspaces.length >= 24 && !workspaces.some(item => item.name === name))) {
        workspaceStatus.textContent = 'Enter a workspace name. Up to 24 are saved.';
        return;
      }
      if (operation === 'remove-workspace') {
        workspaces = workspaces.filter((_, index) => workspace.value !== `saved-${index}`);
      } else {
        workspaces = [...workspaces.filter(item => item.name !== name), { ...state, layout: getLayout(), name }];
        workspaceName.value = '';
      }
      try {
        localStorage.setItem(workspaceKey, JSON.stringify(workspaces));
        workspaceStatus.textContent = operation === 'save-workspace' ? 'Workspace saved.' : 'Workspace removed.';
      } catch {
        workspaceStatus.textContent = 'Workspace settings could not be stored in this browser.';
      }
      renderWorkspace(operation === 'save-workspace' ? `saved-${workspaces.length - 1}` : '');
      return;
    } else if (operation === 'workspace') {
      const selected = workspace.value;
      const preset = selected.startsWith('saved-') ? workspaces[Number(selected.slice(6))] : builtInWorkspaces[selected];
      if (!preset) return;
      state = normalize(preset.bindings ? preset : { ...preset, bindings: state.bindings, shortcutRevision });
      if (['expanded', 'collapsed', 'icons'].includes(preset.layout)) setLayout(preset.layout);
      syncShortcut();
      workspaceStatus.textContent = 'Workspace applied.';
    }
    if (operation === 'reset') {
      state = { ...normalize(defaults), bindings: state.bindings };
      setLayout('icons');
      sidebarStatus.textContent = 'Default tool arrangement restored.';
    } else if (operation === 'add' && available.value) {
      state = { ...state, order: [...order, available.value] };
    } else if (operation === 'remove') {
      state = { ...state, order: order.filter(value => value !== id), pinned: pinned.filter(value => value !== id),
        groups: state.groups.filter(group => group.before !== id) };
    } else if (operation === 'group-add' && groupStart.value) {
      const before = groupStart.value;
      state = { ...state, groups: [...state.groups.filter(group => group.before !== before),
        { before, name: groupName.value.trim(), collapsed: false }] };
      groupName.value = '';
      sidebarStatus.textContent = 'Sidebar group updated.';
    } else if (operation === 'group-remove') {
      state = { ...state, groups: state.groups.filter(group => group.before !== id) };
      groupStart.focus();
    } else if (operation === 'pin') {
      state = { ...state, pinned: pinned.includes(id) ? pinned.filter(value => value !== id) : [...pinned, id] };
    } else if (operation === 'up' || operation === 'down') {
      const items = ordered();
      move(id, items[items.indexOf(id) + (operation === 'up' ? -1 : 1)]);
      return;
    }
    save();
    syncLayout();
  });
  editorList.addEventListener('dragstart', event => {
    const row = event.target.closest('[data-tool-id]');
    if (!row) return;
    drag = row.dataset.toolId;
    event.dataTransfer.setData('text/plain', drag);
    event.dataTransfer.effectAllowed = 'move';
    row.classList.add('is-dragging');
  });
  function clearDrag() {
    for (const row of editorList.children) row.classList.remove('is-dragging', 'drop-target', 'drop-after');
    drag = null;
  }
  editorList.addEventListener('dragover', event => {
    const target = event.target.closest('[data-tool-id]');
    const order = ordered();
    const from = order.indexOf(drag);
    for (const row of editorList.children) {
      const valid = row === target && from >= 0 && row.dataset.toolId !== drag
        && state.pinned.includes(row.dataset.toolId) === state.pinned.includes(drag);
      row.classList.toggle('drop-target', valid);
      row.classList.toggle('drop-after', valid && order.indexOf(row.dataset.toolId) > from);
    }
    if (target?.classList.contains('drop-target')) event.preventDefault();
  });
  editorList.addEventListener('drop', event => {
    const target = event.target.closest('.drop-target');
    if (drag && target) {
      event.preventDefault();
      move(drag, target.dataset.toolId);
    }
    clearDrag();
  });
  editorList.addEventListener('dragend', clearDrag);
  layout.addEventListener('change', () => setLayout(layout.value));
  width.addEventListener('input', () => {
    state = { ...state, width: Number(width.value) };
    syncLayout();
  });
  width.addEventListener('change', save);
  shortcutTool.addEventListener('change', syncShortcut);
  workspace.addEventListener('change', () => renderWorkspace());
  query.addEventListener('input', () => {
    const terms = query.value.toLowerCase().trim().split(/\s+/);
    for (const button of results) button.hidden = !terms.every(term => button.textContent.toLowerCase().includes(term));
    document.querySelector('#tool-empty').hidden = results.some(button => !button.hidden);
    recentSection.hidden = !recents.length || Boolean(query.value.trim());
  });
  query.addEventListener('keydown', event => {
    if (event.key !== 'Enter' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    const result = recentSection.hidden ? results.find(button => !button.hidden) : recentSection.querySelector('button');
    if (event.key === 'Enter') result?.click();
    else result?.focus();
  });
  toolResults.addEventListener('keydown', event => {
    if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    const visible = [...(recentSection.hidden ? [] : recentSection.querySelectorAll('button')), ...results.filter(button => !button.hidden)];
    const index = visible.indexOf(event.target);
    if (index < 0) return;
    event.preventDefault();
    if (event.key === 'ArrowUp' && index === 0) query.focus();
    else if (event.key === 'Home') visible[0].focus();
    else if (event.key === 'End') visible.at(-1).focus();
    else visible[index + (event.key === 'ArrowUp' ? -1 : 1)]?.focus();
  });
  renderSidebar();
  applyBindings();
  syncLayout();
  return {
    syncLayout,
    recordAction(action) {
      if (!byAction.has(action)) return;
      recents = [action, ...recents.filter(id => id !== action)].slice(0, 5);
      try { localStorage.setItem(recentKey, JSON.stringify(recents)); } catch {}
      renderRecentTools();
      syncStates();
    },
    open(section) {
      renderEditor();
      renderWorkspace();
      syncShortcut();
      openDialog(editor);
      const shortcutsSection = editor.querySelector('#shortcut-options');
      shortcutsSection.open = section === 'shortcuts';
      if (shortcutsSection.open) shortcutTool.focus();
      else editor.querySelector('.customize-body').scrollTop = 0;
    },
    cycle() {
      const modes = ['icons', 'expanded', 'collapsed'];
      setLayout(modes[(modes.indexOf(getLayout()) + 1) % modes.length]);
    },
    search(focus = true) {
      query.value = '';
      query.dispatchEvent(new Event('input'));
      toolResults.scrollTop = 0;
      if (focus) query.focus({ preventScroll: true });
    },
  };
}

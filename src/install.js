import { icon } from './icons.js';
import { dialog } from './studio.js';

const instructions = [
  ['Android', 'In Chrome, open the menu and choose <b>Install app</b> or <b>Add to Home screen</b>.'],
  ['iPhone and iPad', 'In Safari, tap <b>Share</b>, then <b>Add to Home Screen</b>.'],
  ['MacBook', 'In Safari on macOS Sonoma or newer, choose <b>File → Add to Dock</b>. In Chrome, use the install icon in the address bar.'],
  ['Windows, Linux and ChromeOS', 'In Chrome, use the install icon in the address bar. In Edge, choose <b>Menu → Apps → Install this site as an app</b>.'],
];

export const installMarkup = dialog('install', 'Install QuickLook', `
  <p>Open QuickLook from your Home Screen, Dock, or app list.</p>
  <dl class="install-devices">${instructions.map(([device, steps]) =>
    `<div><dt>${device}</dt><dd>${steps}</dd></div>`).join('')}</dl>
  <p class="studio-note">Supported desktop browsers can register QuickLook in your file manager’s <b>Open with</b> menu after installation.</p>
  <p id="install-status" class="studio-note" role="status" hidden></p>
  <div class="studio-footer">
    <button id="install-quicklook" type="button" class="button primary" hidden>${icon('download', 16)} Install QuickLook</button>
  </div>
`);

export function mountInstall(openDialog) {
  const panel = document.querySelector('#install-dialog');
  const button = panel.querySelector('#install-quicklook');
  const status = panel.querySelector('#install-status');
  const standalone = matchMedia('(display-mode: standalone)');
  let prompt;
  let installed = false;

  function showStatus(message) {
    status.hidden = !message;
    status.textContent = message;
  }

  function sync() {
    const inApp = installed || standalone.matches || navigator.standalone === true;
    button.hidden = inApp || !prompt;
    if (inApp) showStatus('QuickLook is installed on this device.');
  }

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    prompt = event;
    sync();
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    prompt = null;
    sync();
  });
  standalone.addEventListener('change', sync);

  button.addEventListener('click', async () => {
    const request = prompt;
    if (!request) return;
    prompt = null;
    button.disabled = true;
    try {
      const { outcome } = await request.prompt() ?? await request.userChoice;
      if (!installed && outcome === 'accepted') showStatus('Follow your browser’s prompt to finish installing.');
      else if (!installed) showStatus('');
    } catch {
      showStatus('Use your browser’s menu to install QuickLook.');
    } finally {
      button.disabled = false;
      sync();
    }
  });

  return {
    open() {
      showStatus('');
      sync();
      openDialog(panel);
    },
  };
}

export function registerServiceWorker() {
  if (!import.meta.env?.PROD || !window.isSecureContext || !('serviceWorker' in navigator)) return;
  const register = () => {
    navigator.serviceWorker.register('/service-worker.js', { updateViaCache: 'none' }).catch(() => {
      // The site can still be used online if the browser blocks offline storage.
    });
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register, { once: true });
}

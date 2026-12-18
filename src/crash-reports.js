const cookieName = 'quicklook_crash';
const preferenceKey = 'quicklook.crash-reporting';
const assetName = /^[a-zA-Z0-9_-]{1,90}\.js$/;
const sent = new Set();
const maxReports = 6;
let sessionChoice;

function savedChoice() {
  try {
    const stored = localStorage.getItem(preferenceKey);
    if (stored === 'enabled' || stored === 'disabled') return stored;
  } catch {
    // The preference cookie can still be available.
  }
  try {
    const cookies = document.cookie.split(/;\s*/);
    if (cookies.includes(`${cookieName}=disabled`)) return 'disabled';
    if (cookies.includes(`${cookieName}=enabled`)) return 'enabled';
  } catch {
    // Keep the choice in memory if this browser blocks storage.
  }
}

function reportingEnabled() {
  return (sessionChoice ?? savedChoice()) !== 'disabled';
}

function appScript(url) {
  try {
    const script = new URL(url, location.href);
    if (script.origin !== location.origin || !script.pathname.startsWith('/assets/')) return undefined;
    const name = script.pathname.slice('/assets/'.length);
    return assetName.test(name) ? name : undefined;
  } catch {
    return undefined;
  }
}

export function reportCrash(kind, filename, line, column) {
  if (!import.meta.env?.PROD || !reportingEnabled() || sent.size >= maxReports) return;
  const source = filename ? appScript(filename) : undefined;
  const build = appScript(import.meta.url);
  if (!build) return;
  const payload = {
    kind, build, source,
    line: source && Number.isSafeInteger(line) && line > 0 ? line : undefined,
    column: source && Number.isSafeInteger(column) && column > 0 ? column : undefined,
  };
  const body = JSON.stringify(payload);
  if (sent.has(body)) return;
  sent.add(body);
  void fetch('/api/crashes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: true,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  }).catch(() => {
    // Diagnostics should never interrupt the preview.
  });
}

export function mountCrashReporting() {
  const checkbox = document.querySelector('#crash-reporting');
  const status = document.querySelector('#crash-reporting-status');
  const sync = () => { checkbox.checked = reportingEnabled(); };
  sync();
  window.addEventListener('focus', sync);
  window.addEventListener('storage', event => {
    if (event.key === preferenceKey || event.key === null) sync();
  });
  function setReporting(enabled) {
    const value = enabled ? 'enabled' : 'disabled';
    try { localStorage.setItem(preferenceKey, value); } catch { /* The cookie may still be available. */ }
    try {
      document.cookie = `${cookieName}=${value}; Path=/; Max-Age=15552000; SameSite=Strict; Secure`;
    } catch {
      // Some browser settings block cookies.
    }
    const saved = savedChoice() === value;
    sessionChoice = saved ? undefined : value;
    sync();
    status.textContent = saved ? '' : 'This choice applies for this visit.';
  }
  checkbox.addEventListener('change', () => setReporting(checkbox.checked));
  window.addEventListener('error', event => {
    if (event.filename && appScript(event.filename)) {
      reportCrash('javascript-error', event.filename, event.lineno, event.colno);
    }
  });
  window.addEventListener('unhandledrejection', event => {
    if (event.reason instanceof Error && event.reason.name !== 'AbortError') {
      reportCrash('promise-rejection', event.reason.sourceURL, event.reason.line, event.reason.column);
    }
  });
}

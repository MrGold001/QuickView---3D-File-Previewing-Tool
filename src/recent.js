const maxRecent = 12;
const maxBytes = 256 * 1024 ** 2;
const storeName = 'files';
let database;

function openDatabase() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('quicklook.recent', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName, { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  }).catch(error => {
    database = null;
    throw error;
  });
  return database;
}

async function transaction(mode, action) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const result = action(tx.objectStore(storeName));
    tx.oncomplete = () => resolve(result.result);
    tx.onabort = () => reject(tx.error ?? new Error('Recent files could not be updated.'));
  });
}

export function recentId(file) {
  return JSON.stringify([file.name, file.size, file.lastModified, file.webkitRelativePath]);
}

export async function listRecent() {
  const records = await transaction('readonly', store => store.getAll());
  return records.sort((a, b) => Number(Boolean(b.starred)) - Number(Boolean(a.starred)) || b.viewed - a.viewed);
}

async function updateRecent(id, update) {
  let saved = false;
  await transaction('readwrite', store => {
    const records = store.getAll();
    records.onsuccess = () => {
      const previous = records.result.find(item => item.id === id);
      const next = update(previous);
      if (!next) return;

      const rest = records.result.filter(item => item.id !== id);
      let total = next.bytes + rest.reduce((bytes, item) => bytes + (item.starred ? item.bytes : 0), 0);
      if (total > maxBytes) return;

      store.put(next);
      let recentCount = next.starred ? 0 : 1;
      const unstarred = rest.filter(item => !item.starred).sort((a, b) => b.viewed - a.viewed);
      for (const item of unstarred) {
        if (recentCount === maxRecent || total + item.bytes > maxBytes) store.delete(item.id);
        else {
          total += item.bytes;
          recentCount += 1;
        }
      }
      saved = true;
    };
    return records;
  });
  return saved;
}

export async function saveRecent(entry) {
  const files = [entry.file, ...entry.companions.filter(file => file !== entry.file)];
  const bytes = files.reduce((total, file) => total + file.size, 0);
  if (bytes > maxBytes) return false;
  const record = {
    id: recentId(entry.file), file: entry.file, companions: files.slice(1), bytes,
    unit: entry.unit, thumbnail: entry.thumbnail, viewed: entry.viewed, format: entry.format,
    fingerprint: entry.fingerprint, history: { versions: entry.versions, version: entry.version },
    measurements: entry.measurements,
  };
  return updateRecent(record.id, previous => ({ ...record, starred: previous?.starred === true }));
}

export function setRecentStar(id, starred) {
  return updateRecent(id, previous => previous && ({ ...previous, starred }));
}

export function removeRecent(id) {
  return transaction('readwrite', store => store.delete(id));
}

import { recognizeModel } from './recognize.js';

export function createDownloadWatch({ update, offer }) {
  let active;
  const version = file => `${file.size}/${file.lastModified}`;

  async function inventory(session, callback) {
    for await (const item of session.handle.values()) {
      if (active !== session) return;
      if (item.kind !== 'file' || /\.(crdownload|part|download|tmp)$/i.test(item.name)) continue;
      try { await callback(await item.getFile()); }
      catch (error) { if (error.name !== 'NotFoundError') throw error; }
    }
  }

  async function check(session) {
    try {
      const pending = new Map();
      await inventory(session, async file => {
        if (active !== session) return;
        const signature = version(file);
        if (session.known.get(file.name) === signature) return;
        if (session.pending.get(file.name) !== signature) {
          pending.set(file.name, signature);
          return;
        }
        session.known.set(file.name, signature);
        if (await recognizeModel(file) && active === session) offer(file);
      });
      session.pending = pending;
    } catch (error) {
      if (active === session) {
        active = null;
        update(`Folder monitoring stopped. ${error.message}`);
      }
    } finally {
      if (active === session) session.timer = setTimeout(() => void check(session), 4000);
    }
  }

  function stop() {
    clearTimeout(active?.timer);
    active = null;
    update('Folder monitoring is off.');
  }

  async function choose() {
    if (typeof globalThis.showDirectoryPicker !== 'function') {
      update('This browser does not support watching local folders. Use Open files to preview a download.');
      return;
    }
    let session;
    try {
      const handle = await globalThis.showDirectoryPicker({ id: 'quicklook-downloads', startIn: 'downloads', mode: 'read' });
      stop();
      session = { handle, known: new Map(), pending: new Map() };
      active = session;
      update(`Reading ${handle.name}…`);
      await inventory(session, file => session.known.set(file.name, version(file)));
      if (active !== session) return;
      update(`Watching ${handle.name} while QuickLook is open.`);
      session.timer = setTimeout(() => void check(session), 4000);
    } catch (error) {
      if (session && active === session) active = null;
      if (error.name !== 'AbortError') update(`Could not watch that folder. ${error.message}`);
    }
  }

  return { choose, stop };
}

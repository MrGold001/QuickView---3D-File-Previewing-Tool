export function receiveFileLaunches(openFiles, unreadable) {
  const queue = window.launchQueue;
  if (typeof queue?.setConsumer !== 'function') return;

  let pending = Promise.resolve();
  queue.setConsumer(({ files: handles }) => {
    if (!handles?.length) return;
    pending = pending.then(async () => {
      const results = await Promise.allSettled(handles.map(async handle => handle.getFile()));
      const files = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : []);
      if (files.length < handles.length) unreadable(handles.length - files.length);
      if (files.length) await openFiles(files);
    }).catch(() => unreadable(handles.length));
  });
}

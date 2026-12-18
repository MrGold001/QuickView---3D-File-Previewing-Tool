// Browser File objects do not grant an external application access to a local path.
// A native host can provide this bridge and open the original file on the same device.
export async function openInBambuStudio(file) {
  const native = globalThis.quickLookNative;

  if (!file || typeof native?.openInBambuStudio !== 'function') {
    return false;
  }

  try {
    return (await native.openInBambuStudio(file)) === true;
  } catch {
    return false;
  }
}

export function downloadOriginal(file) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');

  link.href = url;
  link.download = file.name;
  link.hidden = true;
  document.body.append(link);

  try {
    link.click();
  } finally {
    link.remove();
    // Let the browser resolve the object URL before releasing its reference.
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}

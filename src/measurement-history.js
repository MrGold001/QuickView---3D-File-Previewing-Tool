import { annotationValue } from './preflight.js';
import { icon } from './icons.js';

const recordLimit = 64;

export function readMeasurementHistory(records) {
  if (!Array.isArray(records)) return [];
  return records.slice(-recordLimit).filter(record => {
    const count = { angle: 3, distance: 2 }[record?.kind];
    return count && Array.isArray(record.points) && record.points.length === count
      && record.points.every(point => Array.isArray(point) && point.length === 3 && point.every(Number.isFinite));
  });
}

export function addMeasurement(entry, kind, points) {
  entry.measurements.push({ kind, points });
  if (entry.measurements.length > recordLimit) entry.measurements.shift();
}

export function measurementText(record, transform, { dimension, metric }) {
  const value = annotationValue(record, transform);
  if (value == null) return 'Unavailable';
  return record.kind === 'angle' ? `${metric(value)}°` : dimension(value);
}

function historyButton(action, index, className) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.dataset.action = action;
  button.dataset.measurement = String(index);
  return button;
}

export function renderMeasurementHistory(entry, format) {
  const list = document.querySelector('#measurement-history-list');
  const records = entry?.measurements ?? [];
  document.querySelector('#measurement-count').textContent = records.length ? String(records.length) : '';
  const items = records.slice().reverse().map((record, reverseIndex) => {
    const index = records.length - 1 - reverseIndex;
    const row = document.createElement('li');
    row.className = 'history-entry';
    const show = historyButton('show-history-measurement', index, 'button history-measure');
    show.textContent = `${record.kind === 'angle' ? 'Angle' : 'Distance'} · ${measurementText(record, entry.transform, format)}`;
    const remove = historyButton('remove-history-measurement', index, 'icon-button');
    remove.setAttribute('aria-label', `Remove measurement ${index + 1}`);
    remove.innerHTML = icon('x', 14);
    row.append(show, remove);
    return row;
  });
  if (!items.length) {
    const empty = document.createElement('li');
    empty.className = 'studio-note';
    empty.textContent = 'Measurements you take on this model appear here.';
    items.push(empty);
  }
  list.replaceChildren(...items);
}

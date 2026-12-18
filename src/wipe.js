import { createViewport } from './viewport.js';
import { comparisonDimensions } from './coordinates.js';

export function mountWipe(dialog, before, after, formatDimensions, preferences) {
  const stage = dialog.querySelector('.wipe-stage');
  const slider = dialog.querySelector('#wipe-slider');
  const layers = ['#wipe-before', '#wipe-after'].map(selector => dialog.querySelector(selector));
  const referenceDimensions = comparisonDimensions([before, after]);
  const views = [];
  const updateWipe = () => stage.style.setProperty('--reveal', `${slider.value}%`);
  try {
    for (const [index, item] of [before, after].entries()) {
      const viewport = createViewport(layers[index], { referenceDimensions,
        onCameraPose: pose => views[1 - index]?.setCameraPose(pose),
      });
      views.push(viewport);
      viewport.setQuality('performance');
      viewport.setLighting(document.documentElement.dataset.theme, preferences.lighting);
      viewport.setGrid(false);
      viewport.setPlate(false);
      viewport.setAxes(false);
      viewport.setShadows(false);
      viewport.setProjection('orthographic');
      viewport.setTransform(item.transform);
      const fit = viewport.setModel(item.model.object, item.model.bounds);
      layers[index].dataset.dimensions = formatDimensions(fit.size);
    }
    views[1].setCameraPose(views[0].getCameraPose());
    slider.value = '50';
    updateWipe();
    slider.addEventListener('input', updateWipe);
    return {
      sizes: layers.map(layer => layer.dataset.dimensions),
      dispose() {
        slider.removeEventListener('input', updateWipe);
        for (const view of views) view.dispose();
      },
    };
  } catch (error) {
    for (const view of views) view.dispose();
    throw error;
  }
}

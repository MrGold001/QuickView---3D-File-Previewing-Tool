import { Matrix4, Quaternion } from 'three';

const faceNormals = {
  front: [10, 1],
  back: [10, -1],
  right: [2, 1],
  left: [2, -1],
  top: [6, 1],
  bottom: [6, -1],
};
const printAxes = { x: [0, 1], y: [8, -1], z: [4, 1] };
const center = 32;
const arm = 20;

export function connectOrientation(cube, axisKey) {
  const faces = [...cube.querySelectorAll('[data-view]')].map(button => ({
    button, normal: faceNormals[button.dataset.view],
  }));
  const axes = [...axisKey.querySelectorAll('[data-axis]')].map(group => ({
    direction: printAxes[group.dataset.axis],
    line: group.querySelector('line'),
    tip: group.querySelector('circle'),
    label: group.querySelector('text'),
  }));
  const inverse = new Quaternion();
  const rotation = new Matrix4();

  return (cameraRotation) => {
    const r = rotation.makeRotationFromQuaternion(inverse.copy(cameraRotation).invert()).elements;
    // CSS points down on Y; the viewer's camera coordinates point up.
    cube.style.transform = `matrix3d(${r[0]},${-r[1]},${r[2]},0,${-r[4]},${r[5]},${-r[6]},0,${r[8]},${-r[9]},${r[10]},0,0,0,0,1)`;
    for (const { button, normal: [offset, sign] } of faces) {
      button.hidden = r[offset] * sign <= 0.015;
    }

    for (const { direction: [offset, sign], line, tip, label } of axes) {
      const x = r[offset] * sign;
      const y = -r[offset + 1] * sign;
      const length = Math.hypot(x, y);
      const endX = (center + x * arm).toFixed(2);
      const endY = (center + y * arm).toFixed(2);
      line.setAttribute('x2', endX);
      line.setAttribute('y2', endY);
      tip.setAttribute('cx', endX);
      tip.setAttribute('cy', endY);
      const labelX = length > 0.18 ? center + x * (arm + 8 / length) : center + 9;
      const labelY = length > 0.18 ? center + y * (arm + 8 / length) : center + 9;
      label.setAttribute('x', labelX.toFixed(2));
      label.setAttribute('y', labelY.toFixed(2));
    }
  };
}

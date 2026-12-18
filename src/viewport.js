import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { forEachMeshInstance, getModelBounds, triangleBounds, triangleMeshes } from './geometry.js';
import { buildVolumeTolerance } from './preferences.js';
import { layFlatRotation, printFromYUp, rotationInYUp, scaleInYUp, snapOnTriangle } from './coordinates.js';

const plateSize = 180;
const previewSize = 80;
const shadowDirection = new THREE.Vector3(-0.65, 1.7, 0.9).normalize();
const shadowExtent = previewSize;
const shadowDistance = previewSize * 2.4;
const fieldOfView = 33;
const perspectiveSlope = Math.tan(THREE.MathUtils.degToRad(fieldOfView) / 2);
const nominalFrameMs = 1000 / 60;
const thumbnailSize = 128;
const qualityPresets = {
  adaptive: { pixelRatio: 1.75, movingPixelRatio: 1, pixels: 4_194_304, shadows: 1024 },
  performance: { pixelRatio: 1, pixels: 2_073_600, shadows: 512 },
  balanced: { pixelRatio: 1.75, pixels: 4_194_304, shadows: 1024 },
  high: { pixelRatio: 2, pixels: 8_294_400, shadows: 2048 },
};
const motionPresets = {
  smooth: { duration: 260, damping: 0.12 },
  minimal: { duration: 125, damping: 0.35 },
  disabled: { duration: 0, damping: 0 },
};
const lightThemes = {
  dark: { clay: 0xa4a4a4, sky: 0xeeeeee, ground: 0x686868, key: 0xf5f5f5, fill: 0xb8b8b8, rim: 0xe1e1e1 },
  light: { clay: 0x777777, sky: 0xf8f8f8, ground: 0x888888, key: 0xfafafa, fill: 0xc4c4c4, rim: 0xd8d8d8 },
};
const authoredLights = { sky: 0xffffff, ground: 0x777777, key: 0xffffff, fill: 0xffffff, rim: 0xffffff };
const filamentFinishes = {
  matte: { roughness: 0.84, metalness: 0 },
  glossy: { roughness: 0.18, metalness: 0.04 },
  metallic: { roughness: 0.29, metalness: 0.83 },
};
const sectionAxes = { x: [0, 1], y: [2, -1], z: [1, 1] };
const initialDirection = new THREE.Vector3(0.27, 0.33, 1).normalize();
const origin = new THREE.Vector3();
const cameraUp = new THREE.Vector3(0, 1, 0);
const emptyPreviewBox = new THREE.Box3(new THREE.Vector3(-40, -35, -40), new THREE.Vector3(40, 35, 40));
const issueColors = {
  openEdges: 0xffc782,
  nonManifoldEdges: 0xff617d,
  degenerateFaces: 0xffe26e,
  windingErrors: 0xff9f64,
  disconnectedParts: 0x79dcec,
};
const views = {
  front: [0, 0, 1],
  back: [0, 0, -1],
  left: [-1, 0, 0],
  right: [1, 0, 0],
  side: [1, 0, 0],
  top: [0, 1, 0.0001],
  bottom: [0, -1, 0.0001],
  isometric: [1, 1, 1],
};

function makeGrid() {
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      field: { value: 500 },
      spacing: { value: 10 },
      phase: { value: new THREE.Vector2() },
    },
    vertexShader: `
      varying vec2 uvPosition;
      void main() {
        uvPosition = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float field;
      uniform float spacing;
      uniform vec2 phase;
      varying vec2 uvPosition;
      float grid(vec2 coord) {
        vec2 width = fwidth(coord);
        vec2 edge = abs(fract(coord - 0.5) - 0.5) / max(width, vec2(0.0001));
        vec2 antialias = 1.0 - clamp(edge, 0.0, 1.0);
        return max(antialias.x, antialias.y) * (1.0 - smoothstep(0.34, 0.82, max(width.x, width.y)));
      }
      void main() {
        vec2 offset = uvPosition - 0.5;
        vec2 coordinates = offset * field / spacing + phase;
        float fade = 1.0 - smoothstep(0.11, 0.49, length(offset));
        float lines = grid(coordinates) * 0.13 + grid(coordinates / 5.0) * 0.12;
        gl_FragColor = vec4(0.47, 0.47, 0.47, fade * lines);
      }
    `,
  });
  const grid = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), material);
  grid.rotation.x = -Math.PI / 2;
  grid.renderOrder = 1;
  return grid;
}

function makeBuildPlate() {
  const plate = new THREE.Group();
  const base = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ color: 0x707070, transparent: true, opacity: 0.16, depthWrite: false }),
  );
  base.rotation.x = -Math.PI / 2;
  plate.add(base);
  const radius = 0.5;
  const corners = [
    new THREE.Vector3(-radius, 0, -radius),
    new THREE.Vector3(radius, 0, -radius),
    new THREE.Vector3(radius, 0, radius),
    new THREE.Vector3(-radius, 0, radius),
  ];
  const outline = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints(corners),
    new THREE.LineBasicMaterial({ color: 0xa8a8a8, transparent: true, opacity: 0.8 }),
  );
  outline.renderOrder = 2;
  plate.add(outline);
  plate.scale.set(plateSize, 1, plateSize);
  plate.visible = false;
  return plate;
}

function addLights(scene) {
  const hemisphere = new THREE.HemisphereLight(0xffffff, 0xffffff, 1.65);
  const key = new THREE.DirectionalLight(0xffffff, 2.15);
  const fill = new THREE.DirectionalLight(0xffffff, 1.05);
  fill.position.set(1, 0.2, 0.4);
  const rim = new THREE.DirectionalLight(0xffffff, 1.4);
  rim.position.set(0.65, 0.75, -1);
  scene.add(hemisphere, key, key.target, fill, rim);
  return { hemisphere, key, fill, rim };
}

function applyLightTheme(lights, theme) {
  lights.hemisphere.color.setHex(theme.sky);
  lights.hemisphere.groundColor.setHex(theme.ground);
  lights.key.color.setHex(theme.key);
  lights.fill.color.setHex(theme.fill);
  lights.rim.color.setHex(theme.rim);
}

function tintOutside(material, outsideEnabled, printerMin, printerMax, diagnostics) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.outsideEnabled = outsideEnabled;
    shader.uniforms.printerMin = printerMin;
    shader.uniforms.printerMax = printerMax;
    shader.uniforms.inspectionMode = diagnostics.mode;
    shader.uniforms.overhangCutoff = diagnostics.cutoff;
    shader.uniforms.sectionEnabled = diagnostics.section;
    shader.uniforms.cutPlane = diagnostics.plane;
    shader.uniforms.contactFloor = diagnostics.floor;
    shader.uniforms.contactAmount = diagnostics.contact;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 surfacePosition;')
      .replace('#include <worldpos_vertex>', `
        #include <worldpos_vertex>
        vec4 partPosition = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          partPosition = instanceMatrix * partPosition;
        #endif
        surfacePosition = (modelMatrix * partPosition).xyz;
      `);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `
        #include <common>
        varying vec3 surfacePosition;
        uniform bool outsideEnabled;
        uniform vec3 printerMin;
        uniform vec3 printerMax;
        uniform int inspectionMode;
        uniform float overhangCutoff;
        uniform bool sectionEnabled;
        uniform vec4 cutPlane;
        uniform float contactFloor;
        uniform float contactAmount;
      `)
      .replace('#include <color_fragment>', `
        #include <color_fragment>
        if (sectionEnabled) {
          float planeDistance = dot(surfacePosition, cutPlane.xyz) + cutPlane.w;
          float edgeWidth = clamp(fwidth(planeDistance) * 1.6, 0.035, 0.75);
          float rim = 1.0 - smoothstep(0.0, edgeWidth, abs(planeDistance));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.91, 0.56, 0.19), rim * 0.82);
        }
        if (inspectionMode == 1) {
          vec3 faceNormal = normalize(cross(dFdx(surfacePosition), dFdy(surfacePosition)));
          if (!gl_FrontFacing) faceNormal *= -1.0;
          if (faceNormal.y < -overhangCutoff) diffuseColor.rgb = vec3(0.95, 0.39, 0.08);
        }
        if (inspectionMode == 2) {
          diffuseColor.rgb = gl_FrontFacing ? vec3(0.12, 0.45, 0.87) : vec3(0.87, 0.08, 0.11);
        }
        if (outsideEnabled && (
          any(lessThan(surfacePosition, printerMin)) ||
          any(greaterThan(surfacePosition, printerMax))
        )) {
          diffuseColor.rgb = vec3(0.93, 0.17, 0.055);
        }
      `)
      .replace('#include <lights_fragment_end>', `
        #include <lights_fragment_end>
        float proximity = exp(-max(surfacePosition.y - contactFloor, 0.0) * 0.24);
        reflectedLight.indirectDiffuse *= 1.0 - proximity * contactAmount;
      `);
  };
  return material;
}

function disposeDisplayResources(object) {
  object.traverse((child) => {
    child.geometry?.dispose();
    child.material?.dispose();
  });
}

function prepareDisplay(source, selectMaterial) {
  const display = clone(source);
  display.traverse((child) => {
    if (child.isMesh) {
      child.material = selectMaterial(child);
      child.castShadow = false;
      child.receiveShadow = false;
    } else if (child.isLight || child.isCamera || child.isLine || child.isPoints) {
      child.visible = false;
    }
  });
  return display;
}

function releaseDisplay(display) {
  const skeletons = new Set();
  display?.traverse((child) => {
    if (child.isInstancedMesh) child.dispose();
    if (child.isSkinnedMesh) skeletons.add(child.skeleton);
  });
  for (const skeleton of skeletons) skeleton.dispose();
}

function cameraFit(camera, box, direction, widthUse = 0.82, heightUse = 0.80) {
  const target = box.getCenter(new THREE.Vector3());
  const halfSize = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  const right = new THREE.Vector3().crossVectors(cameraUp, direction).normalize();
  const up = new THREE.Vector3().crossVectors(direction, right).normalize();
  const extent = ({ x, y, z }) => halfSize.x * Math.abs(x) + halfSize.y * Math.abs(y) + halfSize.z * Math.abs(z);
  right.multiplyScalar(1 / (perspectiveSlope * camera.aspect * widthUse));
  up.multiplyScalar(1 / (perspectiveSlope * heightUse));
  if (camera.isOrthographicCamera) {
    return { target, distance: Math.max(0.01, extent(right), extent(up)) };
  }
  const directionToEdge = new THREE.Vector3();
  const distance = Math.max(
    extent(directionToEdge.copy(direction).add(right)),
    extent(directionToEdge.copy(direction).sub(right)),
    extent(directionToEdge.copy(direction).add(up)),
    extent(directionToEdge.copy(direction).sub(up)),
  );
  return { target, distance };
}

export function createViewport(element, {
  onMeasure, onLayFlat, onAnnotate, onFrameSelected, onCameraChange, onCameraOrientation, onCameraPose,
  onSurfacePick, onComponentFocus, onError, referenceDimensions,
} = {}) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
  } catch (error) {
    onError?.('QuickLook needs WebGL 2 to display 3D models. Enable hardware acceleration or try a different browser.');
    throw error;
  }
  const gl = renderer.getContext();
  const [maxViewportWidth, maxViewportHeight] = gl.getParameter(gl.MAX_VIEWPORT_DIMS);
  const maxRenderbufferSize = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE);
  const maxBufferWidth = Math.min(maxViewportWidth, maxRenderbufferSize);
  const maxBufferHeight = Math.min(maxViewportHeight, maxRenderbufferSize);
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.localClippingEnabled = true;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  renderer.domElement.setAttribute('aria-label', 'Interactive 3D model viewport');
  renderer.domElement.style.display = 'block';
  renderer.domElement.style.touchAction = 'none';
  element.append(renderer.domElement);

  const scene = new THREE.Scene();
  const perspectiveCamera = new THREE.PerspectiveCamera(fieldOfView, 1, 0.01, 10000);
  const orthographicCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 10000);
  let camera = perspectiveCamera;
  const controls = new OrbitControls(camera, renderer.domElement);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  controls.enableDamping = !reducedMotion.matches;
  controls.dampingFactor = motionPresets.smooth.damping;
  controls.rotateSpeed = 0.7;
  controls.zoomSpeed = 0.83;
  controls.panSpeed = 0.8;
  controls.zoomToCursor = true;
  controls.touches.ONE = THREE.TOUCH.ROTATE;
  controls.touches.TWO = THREE.TOUCH.DOLLY_PAN;

  const lights = addLights(scene);
  applyLightTheme(lights, lightThemes.dark);
  const { key } = lights;
  key.position.copy(shadowDirection).multiplyScalar(shadowDistance);
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.bias = -0.00005;
  key.shadow.normalBias = 0.1;
  key.shadow.radius = 5;
  key.shadow.intensity = 0.58;
  key.shadow.camera.left = key.shadow.camera.bottom = -shadowExtent;
  key.shadow.camera.right = key.shadow.camera.top = shadowExtent;
  key.shadow.camera.near = 1;
  const grid = makeGrid();
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.ShadowMaterial({ opacity: 0.35, depthWrite: false }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  ground.visible = false;
  ground.renderOrder = 2;

  const axes = new THREE.AxesHelper(1);
  axes.setColors(new THREE.Color(0xc8c8c8), new THREE.Color(0xededed), new THREE.Color(0xaaaaaa));
  axes.visible = false;
  const plate = makeBuildPlate();
  const world = new THREE.Group();
  const pose = new THREE.Group();
  pose.matrixAutoUpdate = false;
  const sourceFrame = new THREE.Group();
  const issues = new THREE.Group();
  const measurement = new THREE.Group();
  const annotations = new THREE.Group();
  const dimensionBox = new THREE.Box3();
  const dimensionGuide = new THREE.Box3Helper(dimensionBox, 0x929292);
  const dimensionFill = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshBasicMaterial({ color: 0x9c9c9c, transparent: true, opacity: 0.075, depthWrite: false }));
  const bedContact = new THREE.Group();
  const surfaceSelection = new THREE.Group();
  const partSelection = new THREE.Group();
  dimensionGuide.visible = false;
  dimensionFill.visible = false;
  pose.add(sourceFrame);
  sourceFrame.add(issues, partSelection);
  world.add(grid, axes, plate, pose);
  scene.add(world, ground, measurement, dimensionGuide, dimensionFill, annotations, bedContact, surfaceSelection);

  const outsideEnabled = { value: false };
  const printerMin = { value: new THREE.Vector3() };
  const printerMax = { value: new THREE.Vector3() };
  const printerBox = new THREE.Box3();
  const diagnostics = {
    mode: { value: 0 }, cutoff: { value: Math.SQRT1_2 },
    section: { value: false }, plane: { value: new THREE.Vector4() },
    floor: { value: 0 }, contact: { value: 0 },
  };
  const displayMaterial = tintOutside(new THREE.MeshStandardMaterial({
    color: lightThemes.dark.clay,
    roughness: 0.46,
    metalness: 0.07,
    side: THREE.DoubleSide,
  }), outsideEnabled, printerMin, printerMax, diagnostics);
  const thumbnailMaterial = displayMaterial.clone();
  const silhouetteMaterial = new THREE.MeshBasicMaterial({ color: 0xe9e9e9, side: THREE.DoubleSide, toneMapped: false });
  thumbnailMaterial.onBeforeCompile = (shader) => {
    shader.uniforms.toneMappingExposure = { value: renderer.toneMappingExposure };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n#include <tonemapping_pars_fragment>')
      .replace('#include <tonemapping_fragment>', 'gl_FragColor.rgb = ACESFilmicToneMapping(gl_FragColor.rgb);')
      .replace('#include <colorspace_fragment>', 'gl_FragColor = sRGBTransferOETF(gl_FragColor);');
  };
  const thumbnailTarget = new THREE.WebGLRenderTarget(thumbnailSize, thumbnailSize, { samples: 4 });
  const sectionPlane = new THREE.Plane();
  const sectionPlanes = [sectionPlane];
  const authoredMaterials = new Map();
  const originalSurfaces = new Map();
  const bounds = new THREE.Box3();
  const cameraBounds = new THREE.Box3();
  const sourceBounds = new THREE.Box3();
  const rotatedSourceBounds = new THREE.Box3();
  const poseRotation = new THREE.Matrix4();
  const modelScale = new THREE.Vector3();
  const modelCenter = new THREE.Vector3();
  const placement = new THREE.Vector3();
  const size = new THREE.Vector3();
  const displaySize = new THREE.Vector3();
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const pickedPoints = [];
  const animatedDirection = new THREE.Vector3();
  const animatedAngles = new THREE.Spherical(1);
  let display;
  let sourceModel;
  let entries = [];
  let surfaceMeshes = [];
  let faceOffsets = new Map();
  let partAnalysis;
  let selectedTriangle = null;
  let lens;
  let lensPoint;
  let lastRotation;
  let previewScale = 1;
  let frame = null;
  let drawing = false;
  let graphicsAvailable = true;
  let interacting = false;
  let lastDampingFrame = null;
  let transition;
  let measuring = null;
  let snapMode = 'surface';
  let startPointer;
  let shadows = true;
  let quality = qualityPresets.balanced;
  let qualityTimer;
  let pixelResolution;
  let pixelDensity = window.devicePixelRatio || 1;
  let navigatingQuality = false;
  let selectionBounds;
  let motion = motionPresets.smooth;
  let lighting = lightThemes.dark;
  let lightingPreset = 'neutral';
  let applyingCameraPose = false;
  let annotationsSource = [];
  let emphasizedNote = -1;
  let frameMs = 0;
  let appearance = { mode: 'automatic' };
  let finishEnvironment;
  let section = null;
  let focused = false;
  let autoRotate = false;
  let lastSpinFrame = null;
  let capturing = false;
  let renderingMode = 'solid';
  let navigation = 'standard';
  let checkOutside = false;
  let transform = { rotation: [0, 0, 0], position: [0, 0, 0], scale: 1, unit: 1 };
  let fits = true;
  const lastOrientation = new THREE.Quaternion(0, 0, 0, 0);

  function requestRender() {
    if (frame === null && !drawing && graphicsAvailable) frame = requestAnimationFrame(draw);
  }

  function draw(now) {
    const renderStarted = performance.now();
    frame = null;
    drawing = true;
    let moving = false;
    const spinning = autoRotate && display && (!measuring || focused) && !interacting;
    try {
      if (pixelDensity !== (window.devicePixelRatio || 1)) resize();
      if (transition) advanceTransition(now);
      else if (controls.enableDamping || spinning) {
        const elapsed = lastDampingFrame === null ? nominalFrameMs : now - lastDampingFrame;
        controls.dampingFactor = 1 - (1 - motion.damping) ** (Math.min(elapsed, 100) / nominalFrameMs);
        const spinElapsed = lastSpinFrame === null ? nominalFrameMs : Math.min(now - lastSpinFrame, 50);
        controls.autoRotate = Boolean(spinning);
        moving = controls.update(spinElapsed / 1000);
        controls.autoRotate = false;
        controls.dampingFactor = motion.damping;
        lastDampingFrame = moving ? now : null;
      }
      lastSpinFrame = spinning ? now : null;
      renderScene();
      paintMagnifier();
      if (onCameraOrientation && !camera.quaternion.equals(lastOrientation)) {
        lastOrientation.copy(camera.quaternion);
        onCameraOrientation(lastOrientation);
      }
    } finally {
      frameMs = performance.now() - renderStarted;
      drawing = false;
    }
    if (transition || moving || spinning) requestRender();
  }

  function renderScene() {
    if (renderingMode !== 'silhouette') {
      renderer.render(scene, camera);
      return;
    }
    const stage = [grid, axes, plate];
    const visibility = stage.map(object => object.visible);
    stage.forEach(object => { object.visible = false; });
    try { renderer.render(scene, camera); }
    finally { stage.forEach((object, index) => { object.visible = visibility[index]; }); }
  }

  function setMagnifier(value) {
    if (!value) {
      lens?.canvas.remove();
      lens = null;
      lensPoint = null;
      renderer.domElement.style.cursor = measuring ? 'crosshair' : '';
      return;
    }
    if (!lens) {
      const canvas = document.createElement('canvas');
      canvas.className = 'magnifier-lens';
      canvas.setAttribute('aria-hidden', 'true');
      canvas.hidden = true;
      element.append(canvas);
      lens = { canvas, context: canvas.getContext('2d') };
    }
    lens.zoom = value.zoom;
    lens.size = value.size;
    renderer.domElement.style.cursor = 'crosshair';
    requestRender();
  }

  function paintMagnifier() {
    if (!lens || !lensPoint || focused || !display) return;
    const source = renderer.domElement;
    const width = source.clientWidth;
    const height = source.clientHeight;
    if (width < 55 || height < 55) return;
    const size = Math.floor(Math.min(lens.size, width * 0.56, height * 0.56));
    const pixels = Math.floor(size * renderer.getPixelRatio());
    const { canvas, context } = lens;
    if (canvas.width !== pixels || canvas.height !== pixels) {
      canvas.width = canvas.height = pixels;
      canvas.style.width = canvas.style.height = `${size}px`;
    }
    const sampleWidth = size / lens.zoom * source.width / width;
    const sampleHeight = size / lens.zoom * source.height / height;
    const x = THREE.MathUtils.clamp(lensPoint.x * source.width / width - sampleWidth / 2, 0, source.width - sampleWidth);
    const y = THREE.MathUtils.clamp(lensPoint.y * source.height / height - sampleHeight / 2, 0, source.height - sampleHeight);
    const left = lensPoint.x + size + 22 < width ? lensPoint.x + 18 : lensPoint.x - size - 18;
    const top = lensPoint.y + size + 22 < height ? lensPoint.y + 18 : lensPoint.y - size - 18;
    canvas.style.left = `${THREE.MathUtils.clamp(left, 4, width - size - 4)}px`;
    canvas.style.top = `${THREE.MathUtils.clamp(top, 4, height - size - 4)}px`;
    context.clearRect(0, 0, pixels, pixels);
    context.drawImage(source, x, y, sampleWidth, sampleHeight, 0, 0, pixels, pixels);
    canvas.hidden = false;
  }

  function moveMagnifier(event) {
    if (!lens) return;
    const rect = renderer.domElement.getBoundingClientRect();
    lensPoint = { x: event.clientX - rect.left, y: event.clientY - rect.top };
    requestRender();
  }

  function leaveMagnifier(event) {
    if (!lens || event.pointerType === 'touch') return;
    lensPoint = null;
    lens.canvas.hidden = true;
  }

  function cancelTransition() {
    if (!transition) return;
    transition = undefined;
    const offset = camera.position.clone().sub(controls.target);
    const radius = viewedDistance();
    configureCamera(viewFit(offset.normalize()).distance, radius);
    if (camera.isOrthographicCamera) swingCamera(offset, radius);
    requestRender();
  }

  function beginInteraction() {
    interacting = true;
    cancelTransition();
    clearTimeout(qualityTimer);
    if (quality.movingPixelRatio && !navigatingQuality) {
      navigatingQuality = true;
      resize();
    }
  }

  function endInteraction() {
    interacting = false;
    if (navigatingQuality) {
      clearTimeout(qualityTimer);
      qualityTimer = setTimeout(() => {
        navigatingQuality = false;
        resize();
      }, 135);
    }
    if (autoRotate) requestRender();
  }

  function controlChange() {
    if (interacting && !drawing) cancelTransition();
    requestRender();
    if (!applyingCameraPose && !transition) onCameraPose?.(getCameraPose());
  }

  function getCameraPose() {
    return { position: camera.position.clone(), target: controls.target.clone(), distance: viewedDistance() };
  }

  function setCameraPose(next) {
    applyingCameraPose = true;
    try {
      transition = undefined;
      stopInertia();
      const direction = next.position.clone().sub(next.target).normalize();
      controls.target.copy(next.target);
      configureCamera(viewFit(direction).distance, next.distance);
      swingCamera(direction, next.distance);
      controls.update();
      requestRender();
    } finally {
      applyingCameraPose = false;
    }
  }

  function viewFit(direction) {
    return cameraFit(camera, display ? selectionBounds ?? cameraBounds : emptyPreviewBox, direction);
  }

  function configureCamera(distance, currentRadius = distance) {
    if (camera.isOrthographicCamera) {
      const span = distance * perspectiveSlope;
      camera.left = -span * camera.aspect;
      camera.right = span * camera.aspect;
      camera.top = span;
      camera.bottom = -span;
      camera.near = 0.01;
      camera.far = 10000;
      controls.minDistance = 0;
      controls.maxDistance = Infinity;
      controls.minZoom = Math.min(1 / 25, distance / currentRadius);
      controls.maxZoom = Math.max(80, distance / currentRadius);
      camera.updateProjectionMatrix();
      return;
    }
    camera.near = Math.min(distance, currentRadius) / 4000;
    camera.far = Math.max(distance, currentRadius) * 150;
    controls.minDistance = Math.min(distance / 80, currentRadius);
    const wholeDistance = selectionBounds ? cameraFit(camera, cameraBounds, new THREE.Vector3(0, 0, 1)).distance : distance;
    controls.maxDistance = Math.max(wholeDistance * 25, currentRadius);
    camera.updateProjectionMatrix();
  }

  function viewedDistance() {
    if (camera.isOrthographicCamera) return camera.top / camera.zoom / perspectiveSlope;
    return camera.position.distanceTo(controls.target);
  }

  function swingCamera(direction, distance) {
    const radius = camera.isOrthographicCamera ? 250 : distance;
    if (camera.isOrthographicCamera) {
      camera.zoom = camera.top / (distance * perspectiveSlope);
      camera.updateProjectionMatrix();
    }
    camera.position.copy(controls.target).addScaledVector(direction, radius);
    camera.lookAt(controls.target);
  }

  function stopInertia() {
    const position = camera.position.clone();
    const target = controls.target.clone();
    const zoom = camera.zoom;
    controls.enableDamping = false;
    controls.update();
    camera.position.copy(position);
    controls.target.copy(target);
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
    camera.lookAt(target);
    controls.enableDamping = !reducedMotion.matches && motion.damping > 0;
    controls.dampingFactor = motion.damping;
    lastDampingFrame = null;
  }

  function advanceTransition(now) {
    const { started, from, to, turn, fromTarget, fromZoom } = transition;
    const progress = THREE.MathUtils.clamp((now - started) / motion.duration, 0, 1);
    if (progress === 1) {
      const { target, distance } = viewFit(transition.direction);
      controls.target.copy(target);
      configureCamera(distance);
      swingCamera(transition.direction, distance);
      transition = undefined;
      return;
    }

    const ease = progress * progress * (3 - 2 * progress);
    animatedAngles.theta = from.theta + turn * ease;
    animatedAngles.phi = THREE.MathUtils.lerp(from.phi, to.phi, ease);
    animatedDirection.setFromSpherical(animatedAngles);
    const { target, distance } = viewFit(animatedDirection);
    controls.target.lerpVectors(fromTarget, target, ease);
    swingCamera(animatedDirection, distance * THREE.MathUtils.lerp(fromZoom, 1, ease));
  }

  function fit(direction, animate = false) {
    const shouldAnimate = animate && !reducedMotion.matches && motion.duration > 0;
    if (shouldAnimate && transition?.direction.equals(direction)) return;
    const { target, distance } = viewFit(direction);
    const offset = camera.position.clone().sub(controls.target);
    const radius = viewedDistance();
    const from = new THREE.Spherical().setFromVector3(offset);
    const to = new THREE.Spherical().setFromVector3(direction);
    stopInertia();
    if (shouldAnimate && offset.lengthSq() > 0) {
      const fromDirection = offset.normalize();
      const fromZoom = radius / viewFit(fromDirection).distance;
      const turn = THREE.MathUtils.euclideanModulo(to.theta - from.theta + Math.PI, 2 * Math.PI) - Math.PI;
      if (Math.abs(turn) + Math.abs(to.phi - from.phi) + Math.abs(fromZoom - 1) < 0.00001
        && controls.target.distanceToSquared(target) < 0.00001) {
        configureCamera(distance);
        controls.target.copy(target);
        swingCamera(direction, distance);
        transition = undefined;
      } else {
        configureCamera(distance, radius);
        transition = { started: performance.now(), from, to, turn, fromTarget: controls.target.clone(), fromZoom, direction };
      }
    } else {
      transition = undefined;
      configureCamera(distance);
      controls.target.copy(target);
      swingCamera(direction, distance);
    }
    requestRender();
  }

  function adjustFraming(previousFit, direction, previousRadius = viewedDistance()) {
    const { distance } = viewFit(direction);
    if (transition) {
      configureCamera(viewFit(transition.direction).distance, distance);
      return;
    }
    const radius = previousRadius * distance / previousFit;
    configureCamera(distance, radius);
    swingCamera(direction, radius);
  }

  function resize() {
    if (pixelDensity !== (window.devicePixelRatio || 1)) watchPixelResolution();
    const width = element.clientWidth;
    const height = element.clientHeight;
    if (!width || !height) return;
    const direction = camera.position.clone().sub(controls.target).normalize();
    const aspect = width / height;
    const previousFit = aspect !== camera.aspect && viewFit(direction).distance;
    const drawingSize = renderer.getSize(new THREE.Vector2());
    const targetRatio = navigatingQuality ? quality.movingPixelRatio ?? quality.pixelRatio : quality.pixelRatio;
    const pixelRatio = Math.min(pixelDensity, targetRatio, maxBufferWidth / width, maxBufferHeight / height,
      Math.sqrt(quality.pixels / (width * height)));
    if (drawingSize.x === width && drawingSize.y === height && aspect === camera.aspect
      && pixelRatio === renderer.getPixelRatio()) return;
    camera.aspect = aspect;
    renderer.setDrawingBufferSize(width, height, pixelRatio);
    if (previousFit) adjustFraming(previousFit, direction);
    else camera.updateProjectionMatrix();
    requestRender();
  }

  function watchPixelResolution() {
    pixelResolution?.removeEventListener('change', resize);
    pixelDensity = window.devicePixelRatio || 1;
    pixelResolution = window.matchMedia(`(resolution: ${pixelDensity}dppx)`);
    pixelResolution.addEventListener('change', resize);
  }

  function syncMotionPreference() {
    if (transition && (reducedMotion.matches || !motion.duration)) fit(transition.direction);
    else stopInertia();
    requestRender();
  }

  function updateGround() {
    const largestSide = Math.max(size.x, size.y, size.z);
    const approximateSpacing = largestSide / 8;
    const magnitude = 10 ** Math.floor(Math.log10(approximateSpacing));
    const spacing = [1, 2, 5, 10].find((factor) => approximateSpacing / magnitude <= factor * 1.4) * magnitude;
    const field = largestSide * 7.5;
    const offset = largestSide / 20000;
    grid.position.set(0, -placement.y - offset, 0);
    grid.scale.set(field, field, 1);
    grid.material.uniforms.field.value = field * previewScale;
    grid.material.uniforms.spacing.value = spacing * previewScale;
    grid.material.uniforms.phase.value.set((placement.x % (spacing * 5)) / spacing, (-placement.z % (spacing * 5)) / spacing);
    const axisLength = largestSide * 0.22;
    axes.scale.set(axisLength, axisLength, -axisLength);
    plate.position.copy(placement).negate();
    plate.children[0].position.y = -offset * 2;
    axes.position.copy(plate.position);
    axes.position.y += offset * 2;

    const floorY = world.position.y + grid.position.y * previewScale;
    const floorDepth = Math.max(0, -floorY) / shadowDirection.y;
    // The projected shadow travels with the model's height above the plate.
    ground.position.copy(shadowDirection).multiplyScalar(-floorDepth);
    ground.position.y = floorY;
    diagnostics.floor.value = floorY;
    ground.scale.set(field * previewScale, field * previewScale, 1);
    key.shadow.camera.far = shadowDistance + shadowExtent * 2 + floorDepth;
    key.shadow.camera.updateProjectionMatrix();
    renderer.shadowMap.needsUpdate = key.castShadow;
  }

  function clearMeasuredPoints(hint) {
    pickedPoints.length = 0;
    disposeDisplayResources(measurement);
    measurement.clear();
    onMeasure?.(null, 0, undefined, undefined, hint);
    requestRender();
  }

  function applyTransform() {
    if (!display) return null;
    if (!lastRotation || transform.rotation.some((angle, axis) => angle !== lastRotation[axis])) {
      rotationInYUp(transform.rotation, poseRotation);
      if (transform.rotation.some(angle => angle % 360)) {
        const frame = poseRotation.clone().multiply(
          new THREE.Matrix4().makeTranslation(-modelCenter.x, -modelCenter.y, -modelCenter.z),
        );
        triangleBounds(entries, rotatedSourceBounds, frame);
      } else {
        rotatedSourceBounds.copy(sourceBounds).translate(sourceFrame.position);
      }
      lastRotation = [...transform.rotation];
    }

    const scale = scaleInYUp(transform, modelScale);
    pose.matrix.makeScale(scale.x, scale.y, scale.z).multiply(poseRotation);
    pose.matrixWorldNeedsUpdate = true;
    bounds.min.copy(rotatedSourceBounds.min).multiply(scale);
    bounds.max.copy(rotatedSourceBounds.max).multiply(scale);
    bounds.getSize(size);
    const [x, y, z] = transform.position;
    placement.set(x, z - bounds.min.y, -y);

    // Keep the camera and rendering in a stable range while retaining the
    // original millimeter scale for fit checks, measurements and exports.
    previewScale = previewSize / Math.max(...(referenceDimensions ?? [size.x, size.y, size.z]));
    world.scale.setScalar(previewScale);
    world.position.copy(bounds.getCenter(new THREE.Vector3())).multiplyScalar(-previewScale);
    displaySize.copy(size).multiplyScalar(previewScale);
    cameraBounds.setFromCenterAndSize(origin, referenceDimensions
      ? modelScale.fromArray(referenceDimensions).multiplyScalar(previewScale) : displaySize);
    dimensionBox.setFromCenterAndSize(origin, displaySize);
    dimensionFill.scale.copy(displaySize);
    bounds.translate(placement);
    clearMeasuredPoints();
    updateSectionPlane();
    updateGround();
    renderAnnotations();
    return updateBuildFit();
  }

  function updateBuildFit() {
    if (!display) return null;
    printerMin.value.copy(printerBox.min).sub(placement).multiplyScalar(previewScale).add(world.position);
    printerMax.value.copy(printerBox.max).sub(placement).multiplyScalar(previewScale).add(world.position);
    fits = printerBox.containsBox(bounds);
    outsideEnabled.value = checkOutside && !fits;
    requestRender();
    return {
      fits,
      size: [size.x, size.z, size.y],
      bounds: {
        min: [bounds.min.x, -bounds.max.z, bounds.min.y],
        max: [bounds.max.x, -bounds.min.z, bounds.max.y],
      },
    };
  }

  function setIssues(highlights, highlightOrigin) {
    disposeDisplayResources(issues);
    issues.clear();
    if (highlightOrigin) issues.position.fromArray(highlightOrigin);
    else issues.position.copy(origin);
    for (const [type, color] of Object.entries(issueColors)) {
      const positions = highlights?.[type];
      if (!positions?.length) continue;
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
        color,
        depthTest: false,
        transparent: true,
        opacity: 0.90,
        toneMapped: false,
      }));
      setMaterialSection(lines.material);
      lines.renderOrder = 4;
      issues.add(lines);
    }
    requestRender();
  }

  function setModel(object, modelBounds) {
    if (display) {
      sourceFrame.remove(display);
      releaseDisplay(display);
    }
    display = undefined;
    sourceModel = undefined;
    originalSurfaces.clear();
    for (const material of authoredMaterials.values()) material.dispose();
    authoredMaterials.clear();
    entries = [];
    surfaceMeshes = [];
    faceOffsets.clear();
    setPartAnalysis(null);
    setBedContact(null);
    if (lens) { lensPoint = null; lens.canvas.hidden = true; }
    lastRotation = undefined;
    selectionBounds = null;
    setIssues(null);
    if (!object) {
      dimensionGuide.visible = dimensionFill.visible = false;
      renderAnnotations();
      cancelTransition();
      stopInertia();
      endInteraction();
      clearMeasuredPoints();
      updateShadows();
      return null;
    }
    const candidate = prepareDisplay(object, (mesh) => {
      originalSurfaces.set(mesh, mesh.material);
      return selectAppearanceMaterial(mesh.material);
    });
    entries = triangleMeshes(candidate);
    if (modelBounds?.isBox3) sourceBounds.copy(modelBounds);
    else triangleBounds(entries, sourceBounds);
    if (sourceBounds.isEmpty() || sourceBounds.min.equals(sourceBounds.max)) {
      releaseDisplay(candidate);
      entries = [];
      throw new Error('The model has no visible triangle surfaces with a measurable size.');
    }
    display = candidate;
    dimensionGuide.visible = dimensionFill.visible = showDimensions && !focused;
    sourceModel = object;
    surfaceMeshes = entries.map(({ mesh }) => mesh);
    let firstFace = 0;
    for (const entry of entries) {
      faceOffsets.set(entry.mesh, { ...entry, firstFace });
      firstFace += entry.count / 3 * entry.instances;
    }
    sourceBounds.getCenter(modelCenter);
    sourceFrame.position.copy(modelCenter).negate();
    sourceFrame.add(display);
    const data = applyTransform();
    updateShadows();
    fit(initialDirection);
    onCameraChange?.('perspective');
    return data;
  }

  function setTransform(next) {
    transform = { ...transform, ...next };
    if (!display) return null;
    const direction = camera.position.clone().sub(controls.target).normalize();
    const previousFit = viewFit(direction);
    const previousRadius = viewedDistance();
    if (selectionBounds && !transition) controls.target.sub(previousFit.target);
    selectionBounds = null;
    const result = applyTransform();
    adjustFraming(previousFit.distance, direction, previousRadius);
    return result;
  }

  function setView(view) {
    const coordinates = views[view];
    if (!coordinates) return;
    selectionBounds = null;
    fit(new THREE.Vector3(...coordinates).normalize(), true);
    onCameraChange?.(view);
  }

  function setMode(mode) {
    if (renderingMode === mode) return;
    renderingMode = mode;
    applyRenderingMode(displayMaterial);
    for (const [source, material] of authoredMaterials) applyRenderingMode(material, source);
    for (const [mesh, source] of originalSurfaces) mesh.material = selectAppearanceMaterial(source);
    updateClayColor();
    updateLighting();
    updateShadows();
  }

  function applyRenderingMode(material, source) {
    const transparentPreview = renderingMode === 'transparent';
    const opacity = transparentPreview ? 0.33 : 1;
    material.wireframe = renderingMode === 'wireframe';
    material.transparent = transparentPreview || (source?.transparent ?? false);
    material.opacity = opacity * (source?.opacity ?? 1);
    material.alphaTest = opacity * (source?.alphaTest ?? 0);
    material.depthWrite = !transparentPreview && (source?.depthWrite ?? true);
    material.needsUpdate = true;
  }

  function selectAppearanceMaterial(source) {
    if (renderingMode === 'silhouette') return silhouetteMaterial;
    if (diagnostics.mode.value || renderingMode === 'clay' || renderingMode === 'wireframe') return displayMaterial;
    if (appearance.mode !== 'original') return displayMaterial;
    if (Array.isArray(source)) return source.map(selectAppearanceMaterial);
    if (!source?.userData.quickLookAuthored) return displayMaterial;
    if (!authoredMaterials.has(source)) {
      const material = tintOutside(source.clone(), outsideEnabled, printerMin, printerMax, diagnostics);
      material.side = THREE.DoubleSide;
      if (material.isMeshBasicMaterial) material.toneMapped = false;
      applyRenderingMode(material, source);
      setMaterialSection(material);
      authoredMaterials.set(source, material);
    }
    return authoredMaterials.get(source);
  }

  function updateClayColor() {
    displayMaterial.color.set(appearance.mode === 'custom' && renderingMode !== 'clay' ? appearance.color : lighting.clay);
  }

  function setAppearance({ mode = 'automatic', color = '#a4a4a4', finish = 'matte' } = {}) {
    const changedMode = mode !== appearance.mode;
    const changedFinish = finish !== appearance.finish;
    appearance = { mode, color, finish };
    updateClayColor();
    if (changedMode || changedFinish) {
      if (mode === 'custom' && finish !== 'matte') {
        if (!finishEnvironment) {
          const room = new RoomEnvironment();
          const generator = new THREE.PMREMGenerator(renderer);
          try {
            finishEnvironment = generator.fromScene(room, 0.045, 0.1, 100, { size: 128 });
          } catch {
            // Direct lights still show the chosen finish on limited GPUs.
          } finally {
            room.dispose();
            generator.dispose();
          }
        }
        scene.environment = finishEnvironment?.texture ?? null;
      } else scene.environment = null;
      updateLighting();
    }
    if (changedMode) {
      for (const [mesh, source] of originalSurfaces) mesh.material = selectAppearanceMaterial(source);
      updateShadows();
    } else requestRender();
  }

  function setLighting(theme, preset = lightingPreset) {
    if (!Object.hasOwn(lightThemes, theme)) return;
    lighting = lightThemes[theme];
    lightingPreset = preset;
    silhouetteMaterial.color.setHex(theme === 'light' ? 0x222222 : 0xe9e9e9);
    updateLighting();
    updateClayColor();
    for (const object of measurement.children) object.material.color.setHex(measurementColor());
    requestRender();
  }

  function measurementColor() {
    return lighting === lightThemes.light ? 0x222222 : 0xf3f3f3;
  }

  function updateLighting() {
    applyLightTheme(lights, appearance.mode === 'original' && renderingMode !== 'clay' ? authoredLights : lighting);
    const intensities = renderingMode === 'clay' ? [0.85, 2.65, 0.55, 1.55] : lightingPreset === 'studio' ? [1.30, 2.45, 0.86, 1.80]
      : lightingPreset === 'soft' ? [2, 1.1, 0.8, 0.55] : [1.65, 2.15, 1.05, 1.4];
    Object.values(lights).forEach((light, index) => { light.intensity = intensities[index]; });
    const surface = appearance.mode === 'custom' && renderingMode !== 'clay' ? filamentFinishes[appearance.finish] : null;
    displayMaterial.roughness = surface?.roughness ?? (renderingMode === 'clay' ? 0.85 : 0.46);
    displayMaterial.metalness = surface?.metalness ?? (renderingMode === 'clay' ? 0 : 0.07);
    scene.environmentIntensity = renderingMode === 'clay' ? 0 : 0.75;
  }

  function setQuality(preset) {
    if (!Object.hasOwn(qualityPresets, preset) || quality === qualityPresets[preset]) return;
    quality = qualityPresets[preset];
    refreshContactShading();
    const shadowSize = Math.min(quality.shadows, renderer.capabilities.maxTextureSize);
    if (key.shadow.mapSize.x !== shadowSize) {
      key.shadow.dispose();
      key.shadow.map = null;
      key.shadow.mapSize.set(shadowSize, shadowSize);
      key.shadow.radius = 5 * shadowSize / qualityPresets.balanced.shadows;
      renderer.shadowMap.needsUpdate = true;
    }
    resize();
    requestRender();
  }

  function setBuildVolume({ width, depth, height }) {
    if (![width, depth, height].every((extent) => Number.isFinite(extent) && extent > 0)) return null;
    const halfWidth = width / 2 + buildVolumeTolerance(width);
    const halfDepth = depth / 2 + buildVolumeTolerance(depth);
    const heightTolerance = buildVolumeTolerance(height);
    printerBox.min.set(-halfWidth, -heightTolerance, -halfDepth);
    printerBox.max.set(halfWidth, height + heightTolerance, halfDepth);
    plate.scale.set(width, 1, depth);
    requestRender();
    return updateBuildFit();
  }

  function setProjection(projection) {
    if (projection !== 'orthographic' && projection !== 'perspective') return;
    const next = projection === 'orthographic' ? orthographicCamera : perspectiveCamera;
    if (next === camera) return;
    const destination = transition?.direction;
    transition = undefined;
    stopInertia();
    const direction = camera.position.clone().sub(controls.target).normalize();
    const radius = viewedDistance();
    next.aspect = camera.aspect;
    camera = next;
    controls.object = camera;
    configureCamera(viewFit(direction).distance, radius);
    swingCamera(direction, radius);
    if (destination) fit(destination, true);
    requestRender();
  }

  function setNavigation(preset) {
    if (preset !== 'standard' && preset !== 'blender') return;
    navigation = preset;
    controls.mouseButtons.LEFT = preset === 'blender' ? null : THREE.MOUSE.ROTATE;
    controls.mouseButtons.MIDDLE = preset === 'blender' ? THREE.MOUSE.ROTATE : THREE.MOUSE.DOLLY;
    controls.mouseButtons.RIGHT = preset === 'blender' ? null : THREE.MOUSE.PAN;
  }

  function setMotion(preset) {
    if (!Object.hasOwn(motionPresets, preset) || motion === motionPresets[preset]) return;
    motion = motionPresets[preset];
    syncMotionPreference();
  }

  function setShadows(enabled) {
    shadows = enabled;
    updateShadows();
  }

  function updateShadows() {
    const enabled = Boolean(display) && shadows && ['solid', 'clay'].includes(renderingMode);
    let hasCasters = false;
    display?.traverse((child) => {
      if (!child.isMesh) return;
      const materials = Array.isArray(child.material) ? child.material : [child.material];
      child.castShadow = enabled && materials.some(material =>
        material?.visible && (!material.transparent || material.opacity >= 1 || material.alphaTest > 0)
        && !material.transmission
      );
      child.receiveShadow = child.castShadow;
      hasCasters ||= child.castShadow;
    });
    key.castShadow = hasCasters;
    ground.visible = hasCasters && !focused;
    refreshContactShading();
    renderer.shadowMap.needsUpdate = hasCasters;
    requestRender();
  }

  function refreshContactShading() {
    diagnostics.contact.value = ground.visible && quality !== qualityPresets.performance ? 0.18 : 0;
  }

  function setMeasurement(mode) {
    measuring = mode === true ? 'distance' : mode;
    renderer.domElement.style.cursor = measuring || lens ? 'crosshair' : '';
    clearSurfaceSelection();
    clearMeasuredPoints();
    requestRender();
  }

  function setMaterialSection(material) {
    material.clippingPlanes = section ? sectionPlanes : null;
    material.clipShadows = Boolean(section);
    material.needsUpdate = true;
  }

  function updateSectionPlane() {
    if (!section) return;
    const [index, sign] = sectionAxes[section.axis];
    sectionPlane.normal.set(0, 0, 0).setComponent(index, -sign);
    sectionPlane.constant = (section.fraction - 0.5) * displaySize.getComponent(index);
    if (section.reverse) sectionPlane.negate();
    diagnostics.plane.value.set(sectionPlane.normal.x, sectionPlane.normal.y, sectionPlane.normal.z, sectionPlane.constant);
    renderer.shadowMap.needsUpdate = key.castShadow;
  }

  function setCrossSection(value) {
    const changed = Boolean(section) !== Boolean(value);
    section = value;
    diagnostics.section.value = Boolean(section);
    updateSectionPlane();
    if (changed) {
      setMaterialSection(displayMaterial);
      setMaterialSection(silhouetteMaterial);
      for (const material of authoredMaterials.values()) setMaterialSection(material);
      for (const lines of issues.children) setMaterialSection(lines.material);
      for (const object of annotations.children) setMaterialSection(object.material);
      for (const group of [surfaceSelection, partSelection, bedContact]) {
        for (const object of group.children) setMaterialSection(object.material);
      }
      renderer.shadowMap.needsUpdate = key.castShadow;
    }
    if (section && pickedPoints.some(point => !sectionContains(point))) {
      clearMeasuredPoints('The section hides a selected point. Start a new measurement.');
    }
    requestRender();
  }

  function sectionContains(point) {
    return !section || sectionPlane.distanceToPoint(point) >= -1e-8;
  }

  function setAutoRotate(enabled) {
    autoRotate = enabled;
    controls.autoRotateSpeed = 0.45;
    lastSpinFrame = null;
    requestRender();
  }

  let stageVisibility;
  function setFocusMode(enabled) {
    if (focused === enabled) return;
    focused = enabled;
    const stage = [grid, axes, plate, issues, measurement, annotations, bedContact, surfaceSelection, partSelection];
    if (enabled) {
      stageVisibility = stage.map(object => object.visible);
      for (const object of stage) object.visible = false;
    } else {
      stage.forEach((object, index) => { object.visible = stageVisibility[index]; });
      stageVisibility = null;
    }
    ground.visible = key.castShadow && !focused;
    refreshContactShading();
    dimensionGuide.visible = dimensionFill.visible = showDimensions && Boolean(display) && !focused;
    if (lens && focused) lens.canvas.hidden = true;
    requestRender();
  }

  let showDimensions = false;
  function setDimensionGuide(enabled) {
    showDimensions = enabled;
    dimensionGuide.visible = dimensionFill.visible = enabled && Boolean(display) && !focused;
    requestRender();
  }

  function setDiagnostics(mode, angle) {
    const value = mode === 'overhang' ? 1 : mode === 'orientation' ? 2 : 0;
    const changed = diagnostics.mode.value !== value;
    diagnostics.mode.value = value;
    diagnostics.cutoff.value = Math.sin(THREE.MathUtils.degToRad(angle));
    if (changed) {
      for (const [mesh, source] of originalSurfaces) mesh.material = selectAppearanceMaterial(source);
      updateShadows();
    }
    requestRender();
  }

  async function capture({ maxEdge, transparent, background }) {
    if (!display || !graphicsAvailable) throw new Error('Open a model before exporting a screenshot.');
    if (capturing) throw new Error('A screenshot is already being exported.');
    capturing = true;
    const oldSize = renderer.getSize(new THREE.Vector2());
    const pixelRatio = renderer.getPixelRatio();
    const clearColor = renderer.getClearColor(new THREE.Color());
    const clearAlpha = renderer.getClearAlpha();
    const stage = [grid, axes, plate, issues, measurement, ground, dimensionGuide, dimensionFill, annotations,
      bedContact, surfaceSelection, partSelection];
    const visibility = stage.map(object => object.visible);
    const largestSide = Math.max(oldSize.x, oldSize.y);
    if (!(largestSide > 0)) { capturing = false; throw new Error('The viewport is not visible.'); }
    const limit = Math.min(maxEdge, maxBufferWidth * largestSide / oldSize.x, maxBufferHeight * largestSide / oldSize.y);
    const width = Math.max(1, Math.round(oldSize.x * limit / largestSide));
    const height = Math.max(1, Math.round(oldSize.y * limit / largestSide));
    try {
      let output;
      try {
        if (transparent) for (const object of stage) object.visible = false;
        renderer.setDrawingBufferSize(width, height, 1);
        renderer.setClearColor(background, transparent ? 0 : 1);
        renderScene();
        output = new Promise((resolve, reject) => renderer.domElement.toBlob(blob =>
          blob ? resolve(blob) : reject(new Error('The browser could not create the PNG.')), 'image/png'));
      } finally {
        renderer.setDrawingBufferSize(oldSize.x, oldSize.y, pixelRatio);
        renderer.setClearColor(clearColor, clearAlpha);
        stage.forEach((object, index) => { object.visible = visibility[index]; });
        requestRender();
      }
      return await output;
    } finally {
      capturing = false;
    }
  }

  function recordPointer(event) {
    if (event.isPrimary && event.button === 0) moveMagnifier(event);
    startPointer = measuring && event.isPrimary && event.button === 0 && !(navigation === 'blender' && event.altKey)
      ? { x: event.clientX, y: event.clientY, id: event.pointerId } : null;
  }

  function trackPointer(event) {
    if (event.isPrimary) moveMagnifier(event);
    if (startPointer?.id === event.pointerId &&
      Math.hypot(event.clientX - startPointer.x, event.clientY - startPointer.y) > 5) startPointer = null;
  }

  function cancelPointer(event) {
    if (startPointer?.id === event.pointerId) startPointer = null;
  }

  function resolveNavigationButton(event) {
    if (navigation !== 'blender') return;
    if (event.button === 0) controls.mouseButtons.LEFT = event.altKey ? THREE.MOUSE.ROTATE : null;
    if (event.button === 1) {
      controls.mouseButtons.MIDDLE = event.ctrlKey && !event.shiftKey ? THREE.MOUSE.DOLLY : THREE.MOUSE.ROTATE;
    }
  }

  function modelHit(event) {
    const rect = renderer.domElement.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    pointer.set((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1);
    camera.updateMatrixWorld(true);
    world.updateMatrixWorld(true);
    raycaster.setFromCamera(pointer, camera);
    return raycaster.intersectObjects(surfaceMeshes, false).find(intersection => sectionContains(intersection.point));
  }

  function faceSlot(hit) {
    const entry = faceOffsets.get(hit.object);
    if (!entry || hit.faceIndex == null) return -1;
    return entry.firstFace + (hit.instanceId ?? 0) * entry.count / 3 + hit.faceIndex - Math.floor(entry.start / 3);
  }

  function frameComponent(event) {
    if (!onComponentFocus || focused || measuring || lens || !display || event.button !== 0 || event.altKey) return;
    const hit = modelHit(event);
    if (hit) onComponentFocus(faceSlot(hit));
  }

  function printPointToPreview(point) {
    return new THREE.Vector3(point[0], point[2], -point[1]).sub(placement).multiplyScalar(previewScale).add(world.position);
  }

  function partBox(part) {
    return new THREE.Box3().setFromPoints([printPointToPreview(part.min), printPointToPreview(part.max)]);
  }

  function framePart(index) {
    const part = partAnalysis?.parts[index];
    if (!part || !display) return false;
    const box = partBox(part);
    framePoints([box.min, box.max]);
    return true;
  }

  function removeOverlay(group) {
    disposeDisplayResources(group);
    group.clear();
  }

  function clearSurfaceSelection() {
    selectedTriangle = null;
    removeOverlay(partSelection);
    removeOverlay(surfaceSelection);
  }

  function selectionMesh(values, color, opacity) {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(values, 3));
    const material = new THREE.MeshBasicMaterial({
      color, opacity, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false,
    });
    setMaterialSection(material);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.renderOrder = 5;
    return mesh;
  }

  function setBedContact(result) {
    removeOverlay(bedContact);
    if (result?.positions.length) {
      const mesh = selectionMesh(result.positions, 0xf6b570, 0.58);
      mesh.material.depthTest = false;
      mesh.position.copy(printPointToPreview(result.origin));
      mesh.rotation.x = -Math.PI / 2;
      mesh.scale.setScalar(previewScale);
      bedContact.add(mesh);
    }
    requestRender();
  }

  function setPartAnalysis(result) {
    partAnalysis = result;
    clearSurfaceSelection();
    requestRender();
  }

  function highlightPart(index) {
    clearSurfaceSelection();
    const part = partAnalysis?.parts[index];
    if (!part) { requestRender(); return false; }
    // Bound the amount of additional GPU geometry needed for selection.
    if (part.triangles > 160_000) {
      const outline = new THREE.Box3Helper(partBox(part), 0x84b9d1);
      setMaterialSection(outline.material);
      surfaceSelection.add(outline);
      requestRender();
      return true;
    }
    const values = new Float32Array(part.triangles * 9);
    const point = new THREE.Vector3();
    let output = 0;
    let slot = 0;
    for (const entry of entries) {
      forEachMeshInstance(entry, (mesh, matrix) => {
        for (let source = entry.start; source < entry.start + entry.count; source += 3, slot += 1) {
          if (partAnalysis.membership[slot] !== index) continue;
          for (let offset = 0; offset < 3; offset += 1) {
            const vertex = entry.index?.getX(source + offset) ?? source + offset;
            mesh.getVertexPosition(vertex, point).applyMatrix4(matrix).toArray(values, output);
            output += 3;
          }
        }
      });
    }
    partSelection.add(selectionMesh(values.subarray(0, output), 0x84b9d1, 0.58));
    requestRender();
    return false;
  }

  function holeFromPoints(points, end) {
    const a = points[0];
    const u = points[1].clone().sub(a);
    const v = points[2].clone().sub(a);
    const n = u.clone().cross(v);
    const lengthSq = n.lengthSq();
    if (!lengthSq) return null;
    const radiusVector = v.clone().cross(n).multiplyScalar(u.lengthSq())
      .add(n.clone().cross(u).multiplyScalar(v.lengthSq())).divideScalar(2 * lengthSq);
    const radius = radiusVector.length();
    const longestChord = Math.max(u.length(), v.length(), u.distanceTo(v));
    if (radius > longestChord * 2 || !Number.isFinite(radius)) return null;
    if (!end) return { diameter: 2 * radius / previewScale };
    const normal = n.normalize();
    const delta = end.clone().sub(a).sub(radiusVector);
    const depth = delta.dot(normal);
    const radial = delta.addScaledVector(normal, -depth).length();
    return radial <= radius * 1.12 && Math.abs(depth) > radius * 1e-5
      ? { diameter: 2 * radius / previewScale, depth: Math.abs(depth) / previewScale } : null;
  }

  function measurePoint(event) {
    const start = startPointer;
    startPointer = null;
    if (focused || !measuring || !display || event.button > 0 || !start || start.id !== event.pointerId
      || Math.hypot(event.clientX - start.x, event.clientY - start.y) > 5) return;
    const hit = modelHit(event);
    if (!hit) return;
    if (measuring === 'surface-selection' || measuring === 'part-selection') {
      if (measuring === 'surface-selection') {
        clearSurfaceSelection();
        selectedTriangle = faceVertices(hit);
        surfaceSelection.add(selectionMesh(Float32Array.from(selectedTriangle.flatMap(point => point.toArray())), 0x84b9d1, 0.82));
        requestRender();
      }
      onSurfacePick?.(faceSlot(hit));
      return;
    }
    if (measuring === 'frame-selection') {
      framePoints(faceVertices(hit));
      onFrameSelected?.();
      return;
    }
    if (measuring === 'annotate') {
      onAnnotate?.(sourceFrame.worldToLocal(hit.point.clone()).toArray());
      return;
    }
    if (measuring === 'lay-flat') {
      const [a, b, c] = faceVertices(hit);
      const normal = b.sub(a).cross(c.sub(a)).normalize();
      if (!normal.lengthSq()) return;
      if (normal.dot(raycaster.ray.direction) > 0) normal.negate();
      onLayFlat?.(layFlatRotation(normal.multiply(scaleInYUp(transform)).normalize(), poseRotation));
      return;
    }
    const required = measuring === 'hole' ? 4 : measuring === 'angle' ? 3 : 2;
    if (pickedPoints.length >= required) clearMeasuredPoints();
    const point = snapMode === 'surface' ? hit.point : snapOnTriangle(snapMode, hit.point, faceVertices(hit), section ? sectionPlane : null);
    if (pickedPoints.some(picked => picked.distanceToSquared(point) <= (displaySize.length() * 1e-8) ** 2)) {
      onMeasure?.(null, pickedPoints.length, undefined, undefined, 'Select a different point.');
      return;
    }
    let hole;
    if (measuring === 'hole' && pickedPoints.length >= 2) {
      hole = pickedPoints.length === 2 ? holeFromPoints([...pickedPoints, point]) : holeFromPoints(pickedPoints, point);
      if (!hole) {
        onMeasure?.(null, pickedPoints.length, undefined, undefined, pickedPoints.length === 2
          ? 'Choose a rim point farther from the first two.' : 'Pick a point at the bottom of the hole or on its far rim.');
        return;
      }
    }
    pickedPoints.push(point.clone());
    const radius = displaySize.length() * 0.0065;
    const marker = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 12, 8),
      new THREE.MeshBasicMaterial({ color: measurementColor(), depthTest: false, toneMapped: false }),
    );
    marker.position.copy(point);
    marker.renderOrder = 6;
    measurement.add(marker);
    if (pickedPoints.length === 1) onMeasure?.(null, 1);
    if (pickedPoints.length >= 2) {
      const segment = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pickedPoints.slice(-2)),
        new THREE.LineBasicMaterial({ color: measurementColor(), depthTest: false, toneMapped: false }),
      );
      segment.renderOrder = 5;
      measurement.add(segment);
      if (measuring === 'hole') {
        onMeasure?.(hole ?? null, pickedPoints.length);
      } else if (measuring === 'distance') {
        const delta = pickedPoints[1].clone().sub(pickedPoints[0]).applyMatrix4(printFromYUp).divideScalar(previewScale);
        onMeasure?.(delta.length(), 2, delta.toArray(), sourcePoints());
      } else if (pickedPoints.length === 3) {
        const first = pickedPoints[0].clone().sub(pickedPoints[1]);
        const second = pickedPoints[2].clone().sub(pickedPoints[1]);
        onMeasure?.(first.lengthSq() && second.lengthSq() ? THREE.MathUtils.radToDeg(first.angleTo(second)) : null, 3, null, sourcePoints());
      } else onMeasure?.(null, 2);
    }
    requestRender();
  }

  function framePoints(points) {
    selectionBounds = new THREE.Box3().setFromPoints(points);
    const extent = selectionBounds.getSize(new THREE.Vector3()).length();
    selectionBounds.expandByScalar(Math.max(extent * 0.18, displaySize.length() * 0.05));
    fit(camera.position.clone().sub(controls.target).normalize(), true);
    onCameraChange?.('perspective');
  }

  function frameSelected() {
    if (!display) return false;
    const annotation = annotationsSource[emphasizedNote];
    const points = annotation
      ? annotation.points.map(point => sourceFrame.localToWorld(new THREE.Vector3().fromArray(point))).filter(sectionContains)
      : pickedPoints;
    if (!points.length) return false;
    framePoints(points);
    return true;
  }

  function sourcePoints() {
    return pickedPoints.map(point => sourceFrame.worldToLocal(point.clone()).toArray());
  }

  function renderAnnotations() {
    disposeDisplayResources(annotations);
    annotations.clear();
    if (!display || !annotationsSource.length) return;
    sourceFrame.updateWorldMatrix(true, false);
    annotationsSource.forEach((note, index) => {
      const points = note.points.map(point => sourceFrame.localToWorld(new THREE.Vector3().fromArray(point)));
      const color = index === emphasizedNote ? 0xffc267 : 0x8dc5e9;
      const radius = displaySize.length() * (index === emphasizedNote ? 0.01 : 0.005);
      for (const point of points) {
        const marker = new THREE.Mesh(new THREE.SphereGeometry(radius, 8, 6), new THREE.MeshBasicMaterial({ color, depthTest: false }));
        setMaterialSection(marker.material);
        marker.position.copy(point);
        marker.renderOrder = 8;
        annotations.add(marker);
      }
      if (points.length > 1) {
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points), new THREE.LineBasicMaterial({ color, depthTest: false }));
        setMaterialSection(line.material);
        line.renderOrder = 7;
        annotations.add(line);
      }
    });
  }

  function faceVertices(hit) {
    const { object, instanceId, face } = hit;
    const matrix = object.matrixWorld.clone();
    let mesh = object;
    if (instanceId != null) {
      const instance = new THREE.Matrix4();
      object.getMatrixAt(instanceId, instance);
      matrix.multiply(instance);
      if (object.morphTexture) {
        mesh = new THREE.Mesh(object.geometry, object.material);
        object.getMorphAt(instanceId, mesh);
      }
    }
    return [face.a, face.b, face.c].map(index => mesh.getVertexPosition(index, new THREE.Vector3()).applyMatrix4(matrix));
  }

  async function thumbnail(object, modelBounds) {
    if (!object || !graphicsAvailable) return '';
    const miniature = new THREE.Scene();
    const rendering = prepareDisplay(object, () => thumbnailMaterial);
    const objectBounds = modelBounds ?? (object === sourceModel ? sourceBounds : getModelBounds(rendering));
    const miniSize = objectBounds.getSize(new THREE.Vector3());
    const largestSide = Math.max(miniSize.x, miniSize.y, miniSize.z);
    if (!largestSide) {
      releaseDisplay(rendering);
      return '';
    }
    const miniatureScale = previewSize / largestSide;
    const miniBounds = new THREE.Box3().setFromCenterAndSize(origin, miniSize.multiplyScalar(miniatureScale));
    const frame = new THREE.Group();
    frame.scale.setScalar(miniatureScale);
    frame.position.copy(objectBounds.getCenter(new THREE.Vector3())).multiplyScalar(-miniatureScale);
    frame.add(rendering);
    miniature.add(frame);

    const miniCamera = new THREE.PerspectiveCamera(fieldOfView, 1, 0.01, 10000);
    const { target, distance } = cameraFit(miniCamera, miniBounds, initialDirection, 0.88, 0.83);
    miniCamera.near = Math.max(distance / 4000, 0.000001);
    miniCamera.far = Math.max(distance * 30, 1000);
    miniCamera.updateProjectionMatrix();
    miniCamera.position.copy(target).addScaledVector(initialDirection, distance);
    miniCamera.lookAt(target);
    const miniatureLights = addLights(miniature);
    applyLightTheme(miniatureLights, lightThemes.dark);
    const miniatureKey = miniatureLights.key;
    miniatureKey.position.copy(target).add(shadowDirection);
    miniatureKey.target.position.copy(target);

    try {
      const previousTarget = renderer.getRenderTarget();
      try {
        renderer.setRenderTarget(thumbnailTarget);
        renderer.render(miniature, miniCamera);
      } finally {
        renderer.setRenderTarget(previousTarget);
      }
      const pixels = await renderer.readRenderTargetPixelsAsync(
        thumbnailTarget, 0, 0, thumbnailSize, thumbnailSize, new Uint8Array(thumbnailSize ** 2 * 4),
      );
      if (!pixels) return '';
      return thumbnailDataUrl(pixels);
    } finally {
      releaseDisplay(rendering);
    }
  }

  function thumbnailDataUrl(pixels) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = thumbnailSize;
    const context = canvas.getContext('2d');
    const output = context.createImageData(thumbnailSize, thumbnailSize);
    for (let y = 0; y < thumbnailSize; y += 1) {
      for (let x = 0; x < thumbnailSize; x += 1) {
        const from = ((thumbnailSize - 1 - y) * thumbnailSize + x) * 4;
        const to = (y * thumbnailSize + x) * 4;
        const alpha = pixels[from + 3];
        if (!alpha) continue;
        output.data[to] = pixels[from] * 255 / alpha;
        output.data[to + 1] = pixels[from + 1] * 255 / alpha;
        output.data[to + 2] = pixels[from + 2] * 255 / alpha;
        output.data[to + 3] = alpha;
      }
    }
    context.putImageData(output, 0, 0);
    return canvas.toDataURL('image/png');
  }

  function exportObject() {
    if (!display) return null;
    const printSpace = new THREE.Group();
    printSpace.matrixAutoUpdate = false;
    printSpace.matrix.copy(printFromYUp);
    const transformed = pose.clone(false);
    transformed.matrix.setPosition(placement);
    const centered = sourceFrame.clone(false);
    centered.add(clone(display));
    transformed.add(centered);
    printSpace.add(transformed);
    printSpace.updateMatrixWorld(true);
    return printSpace;
  }

  function contextLost(event) {
    event.preventDefault();
    graphicsAvailable = false;
    cancelAnimationFrame(frame);
    frame = null;
    lastDampingFrame = null;
    onError?.('The 3D graphics context was interrupted. QuickLook will resume when it becomes available.', 'webgl-context-lost');
  }

  function contextRestored() {
    graphicsAvailable = true;
    renderer.shadowMap.needsUpdate = true;
    onError?.(null);
    requestRender();
  }

  const observer = new ResizeObserver(resize);
  observer.observe(element);
  window.addEventListener('resize', resize);
  controls.addEventListener('change', controlChange);
  controls.addEventListener('start', beginInteraction);
  controls.addEventListener('end', endInteraction);
  reducedMotion.addEventListener('change', syncMotionPreference);
  renderer.domElement.addEventListener('pointerdown', recordPointer);
  renderer.domElement.addEventListener('pointerdown', resolveNavigationButton, true);
  renderer.domElement.addEventListener('pointermove', trackPointer);
  renderer.domElement.addEventListener('pointerleave', leaveMagnifier);
  renderer.domElement.addEventListener('pointercancel', cancelPointer);
  renderer.domElement.addEventListener('pointerup', measurePoint);
  renderer.domElement.addEventListener('dblclick', frameComponent);
  renderer.domElement.addEventListener('webglcontextlost', contextLost);
  renderer.domElement.addEventListener('webglcontextrestored', contextRestored);
  setBuildVolume({ width: plateSize, depth: plateSize, height: plateSize });
  fit(initialDirection);
  watchPixelResolution();
  resize();

  return {
    setModel,
    setTransform,
    setView,
    setMode,
    setIssues,
    setMeasurement,
    setAnnotations(notes, active = -1) {
      annotationsSource = notes;
      emphasizedNote = active;
      renderAnnotations();
      requestRender();
    },
    diagnostics() {
      return {
        frameMs, triangles: renderer.info.render.triangles,
        drawCalls: renderer.info.render.calls, geometries: renderer.info.memory.geometries,
        textures: renderer.info.memory.textures, pixelRatio: renderer.getPixelRatio(),
      };
    },
    setShadows,
    setProjection,
    setQuality,
    setBuildVolume,
    setAppearance,
    setLighting,
    setDiagnostics,
    setDimensionGuide,
    setMagnifier,
    setBedContact,
    setPartAnalysis,
    highlightPart,
    framePart,
    frameSelectedSurface() {
      if (selectedTriangle) framePoints(selectedTriangle);
    },
    clearSurfaceSelection,
    projectMeasurement(points) {
      camera.updateMatrixWorld(true);
      return points.map(value => {
        const worldPoint = sourceFrame.localToWorld(new THREE.Vector3().fromArray(value));
        if (!sectionContains(worldPoint)) return null;
        const point = worldPoint.project(camera);
        return Math.abs(point.x) <= 1 && Math.abs(point.y) <= 1 && Math.abs(point.z) <= 1
          ? [(point.x + 1) / 2, (1 - point.y) / 2]
          : null;
      });
    },
    setSnap(mode) { snapMode = mode; clearMeasuredPoints(); },
    clearMeasurement: clearMeasuredPoints,
    frameSelected,
    frameModel() {
      selectionBounds = null;
      fit(camera.position.clone().sub(controls.target).normalize(), true);
      onCameraChange?.('perspective');
    },
    getCameraPose,
    setCameraPose,
    setNavigation,
    setMotion,
    setReferenceDimensions(value) { referenceDimensions = value; },
    setCrossSection,
    setAutoRotate,
    setFocusMode,
    capture,
    thumbnail,
    exportObject,
    isMoving() {
      return !graphicsAvailable || interacting || Boolean(transition) || (frame !== null && !autoRotate) || drawing;
    },
    setGrid(enabled) {
      grid.visible = enabled;
      requestRender();
    },
    setAxes(enabled) {
      axes.visible = enabled;
      requestRender();
    },
    setPlate(enabled) {
      plate.visible = enabled;
      requestRender();
    },
    setExceed(enabled) {
      checkOutside = enabled;
      outsideEnabled.value = enabled && !fits;
      requestRender();
    },
    reset() {
      selectionBounds = null;
      fit(initialDirection, true);
      onCameraChange?.('perspective');
    },
    dispose() {
      graphicsAvailable = false;
      clearTimeout(qualityTimer);
      observer.disconnect();
      window.removeEventListener('resize', resize);
      pixelResolution.removeEventListener('change', resize);
      reducedMotion.removeEventListener('change', syncMotionPreference);
      controls.dispose();
      cancelAnimationFrame(frame);
      renderer.domElement.removeEventListener('pointerdown', recordPointer);
      renderer.domElement.removeEventListener('pointerdown', resolveNavigationButton, true);
      renderer.domElement.removeEventListener('pointermove', trackPointer);
      renderer.domElement.removeEventListener('pointerleave', leaveMagnifier);
      renderer.domElement.removeEventListener('pointercancel', cancelPointer);
      renderer.domElement.removeEventListener('pointerup', measurePoint);
      renderer.domElement.removeEventListener('dblclick', frameComponent);
      renderer.domElement.removeEventListener('webglcontextlost', contextLost);
      renderer.domElement.removeEventListener('webglcontextrestored', contextRestored);
      lens?.canvas.remove();
      for (const object of [axes, grid, ground, plate, issues, measurement, dimensionGuide, dimensionFill, annotations,
        bedContact, surfaceSelection, partSelection]) disposeDisplayResources(object);
      releaseDisplay(display);
      for (const material of authoredMaterials.values()) material.dispose();
      displayMaterial.dispose();
      silhouetteMaterial.dispose();
      thumbnailMaterial.dispose();
      thumbnailTarget.dispose();
      finishEnvironment?.dispose();
      key.shadow.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}

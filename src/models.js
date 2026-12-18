import {
  BufferAttribute,
  BufferGeometry,
  Color,
  Curve,
  Float32BufferAttribute,
  Group,
  LoadingManager,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Uint16BufferAttribute,
  Vector3,
} from 'three';
import { strToU8, unzipSync, zipSync } from 'three/addons/libs/fflate.module.js';
import { getModelBounds } from './geometry.js';
import { modelFormat, recognizeModel, supportedFormats } from './recognize.js';

export { modelFormat, supportedFormats };
const unitScale = { micron: 0.001, micrometer: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };
const generatedSamples = new WeakMap();
const localResourceOrigin = 'https://quicklook.invalid';
const localResourceBase = `${localResourceOrigin}/`;
const productionNamespace = 'http://schemas.microsoft.com/3dmanufacturing/production/2015/06';
const materialNamespace = 'http://schemas.microsoft.com/3dmanufacturing/material/2015/02';
const decimal = '([+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[Ee][+-]?\\d+)?)';
const objVertex = new RegExp(`^([\\t ]*v[\\t ]+)${decimal}[\\t ]+${decimal}[\\t ]+${decimal}(?=[\\s#]|$)`, 'gm');
const stlVertex = new RegExp(`\\b(vertex\\s+)${[decimal, decimal, decimal].join('\\s+')}(?=\\s|$)`, 'g');

function authoredMaterial(material) {
  material.userData.quickLookAuthored = true;
  return material;
}

export function isModelFile(file) {
  return supportedFormats.includes(modelFormat(file));
}

function abortError() {
  return new DOMException('Model loading was canceled.', 'AbortError');
}

function checkAborted(signal) {
  if (signal?.aborted) throw abortError();
}

function readModelFile(file, signal, method = 'readAsArrayBuffer') {
  checkAborted(signal);
  if (!signal || typeof FileReader === 'undefined') {
    return method === 'readAsText' ? file.text() : file.arrayBuffer();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    const abort = () => reader.abort();
    const clear = () => signal.removeEventListener('abort', abort);
    reader.onload = () => { clear(); resolve(reader.result); };
    reader.onerror = () => { clear(); reject(reader.error); };
    reader.onabort = () => { clear(); reject(abortError()); };
    signal.addEventListener('abort', abort, { once: true });
    try {
      reader[method](file);
    } catch (error) {
      clear();
      reject(error);
    }
  });
}

async function waitForModel(promise, signal) {
  if (!signal) return promise;
  let abort;
  const canceled = new Promise((_, reject) => {
    abort = () => reject(abortError());
    if (signal.aborted) abort();
    else signal.addEventListener('abort', abort, { once: true });
  });
  try {
    return await Promise.race([promise, canceled]);
  } finally {
    signal.removeEventListener('abort', abort);
  }
}

function prepareModel(model, format, scale) {
  const object = new Group();
  object.add(model);
  if (format === 'glb' || format === 'gltf') {
    object.scale.setScalar(scale);
  } else {
    object.matrixAutoUpdate = false;
    // Printer coordinates are Z-up. Use exact cardinal axes to keep planar models planar.
    object.matrix.set(scale, 0, 0, 0,
      0, 0, scale, 0,
      0, -scale, 0, 0,
      0, 0, 0, 1);
  }
  object.updateMatrixWorld(true);
  return object;
}

function rebaseTextVertices(text, pattern) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const [, , x, y, z] of text.matchAll(pattern)) {
    [x, y, z].forEach((value, axis) => {
      const coordinate = Number(value);
      if (!Number.isFinite(coordinate)) throw new Error('The model contains an invalid vertex coordinate.');
      min[axis] = Math.min(min[axis], coordinate);
      max[axis] = Math.max(max[axis], coordinate);
    });
  }
  // Keep far-off origins out of the loader's Float32 vertex buffer, without
  // rebuilding the file text when precision is already relative to the model.
  const origin = min.map((low, axis) => {
    const high = max[axis];
    return Number.isFinite(low) && Math.max(Math.abs(low), Math.abs(high)) > 8 * (high - low) ? low : 0;
  });
  const localText = origin.some(Boolean) ? text.replace(pattern, (_, prefix, x, y, z) =>
    prefix + [x, y, z].map((value, axis) => origin[axis] ? Number(value) - origin[axis] : value).join(' ')) : text;
  return { localText, origin };
}

function parseStl(loader, data) {
  const declaredLength = data.byteLength >= 84 ? 84 + 50 * new DataView(data).getUint32(80, true) : Infinity;
  if (declaredLength === data.byteLength) return { geometry: loader.parse(data), origin: [0, 0, 0] };
  const decoder = new TextDecoder();
  const prefix = decoder.decode(data.slice(0, 256)).trimStart();
  if (/^solid(?:\s|$)/.test(prefix) && !/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(prefix)) {
    const { localText, origin } = rebaseTextVertices(decoder.decode(data).trimStart(), stlVertex);
    return { geometry: loader.parse(localText.padEnd(84, ' ')), origin };
  }
  if (declaredLength < data.byteLength) return { geometry: loader.parse(data.slice(0, declaredLength)), origin: [0, 0, 0] };
  throw new Error('The STL is incomplete or its binary triangle count does not match the file.');
}

function modelXml(data, name, element) {
  if (!data) throw new Error(`The 3MF archive is missing “${name}”.`);
  const root = new DOMParser().parseFromString(new TextDecoder().decode(data), 'application/xml').documentElement;
  if (root?.localName !== element) throw new Error(`The 3MF archive contains invalid ${element} XML in “${name}”.`);
  return root;
}

function childrenOf(node, name) {
  return [...(node?.children ?? [])].filter((child) => child.localName === name && child.namespaceURI === node.namespaceURI);
}

function childOf(node, name) {
  return childrenOf(node, name)[0];
}

function threeMfPartName(target) {
  if (!target || /^(?:[\w+.-]+:|[/\\]{2})/.test(target)) {
    throw new Error('A 3MF model must reference a local archive part.');
  }
  const url = new URL(target, localResourceBase);
  if (url.origin !== localResourceOrigin || url.search || url.hash) {
    throw new Error('A 3MF model must reference a local archive part.');
  }
  return url.pathname.slice(1);
}

function threeMfTransform(element, scale) {
  const matrix = new Matrix4().makeScale(scale, scale, scale);
  const transform = element.getAttribute('transform');
  if (transform === null) return matrix;
  const values = transform.trim().split(/\s+/).map(Number);
  if (values.length !== 12 || values.some((value) => !Number.isFinite(value))) {
    throw new Error('A 3MF placement contains an invalid transform.');
  }
  const [a, b, c, d, e, f, g, h, i, x, y, z] = values;
  return matrix.set(a * scale, d * scale, g * scale, x,
    b * scale, e * scale, h * scale, y,
    c * scale, f * scale, i * scale, z,
    0, 0, 0, 1);
}

function threeMfNumber(node, attribute) {
  const value = node.getAttribute(attribute)?.trim();
  return value ? Number(value) : NaN;
}

function threeMfColors(resources) {
  const palettes = new Map();
  for (const group of resources?.children ?? []) {
    const base = group.localName === 'basematerials' && group.namespaceURI === resources.namespaceURI;
    const color = group.localName === 'colorgroup' && group.namespaceURI === materialNamespace;
    if (!base && !color) continue;
    const values = childrenOf(group, base ? 'base' : 'color').map((entry) => {
      const value = entry.getAttribute(base ? 'displaycolor' : 'color')?.toLowerCase();
      return /^#(?:[\da-f]{6}|[\da-f]{8})$/.test(value) ? value : null;
    });
    if (values.some(Boolean)) palettes.set(threeMfNumber(group, 'id'), values);
  }
  return palettes;
}

function threeMfMesh(node, fallback, palettes, materialForColor) {
  const vertices = childOf(node, 'vertices')?.getElementsByTagNameNS(node.namespaceURI, 'vertex');
  const triangles = childOf(node, 'triangles')?.getElementsByTagNameNS(node.namespaceURI, 'triangle');
  if (!vertices?.length || !triangles?.length) throw new Error('A 3MF mesh contains no vertices or triangles.');
  const positions = new Float32Array(vertices.length * 3);
  const firstIndex = threeMfNumber(triangles[0], 'v1');
  if (!Number.isInteger(firstIndex) || firstIndex < 0 || firstIndex >= vertices.length) {
    throw new Error('A 3MF triangle references a missing vertex.');
  }
  // Keep the high-precision translation separate from the GPU vertex buffer.
  const anchor = [...'xyz'].map(axis => threeMfNumber(vertices[firstIndex], axis));
  const indices = vertices.length > 65_536 ? new Uint32Array(triangles.length * 3) : new Uint16Array(triangles.length * 3);
  const faceMaterials = palettes.size ? new Uint32Array(triangles.length) : null;
  const groups = new Map();
  const ordered = [];
  const objectPid = threeMfNumber(node.parentElement, 'pid');
  const objectColor = threeMfNumber(node.parentElement, 'pindex');
  for (let vertex = 0; vertex < vertices.length; vertex += 1) {
    const element = vertices[vertex];
    for (let axis = 0; axis < 3; axis += 1) {
      const coordinate = Math.fround(threeMfNumber(element, 'xyz'[axis]) - anchor[axis]);
      if (!Number.isFinite(coordinate)) throw new Error('A 3MF mesh contains an invalid vertex coordinate.');
      positions[vertex * 3 + axis] = coordinate;
    }
  }
  for (let face = 0; face < triangles.length; face += 1) {
    const element = triangles[face];
    if (faceMaterials) {
      const pid = element.hasAttribute('pid') ? threeMfNumber(element, 'pid') : objectPid;
      const index = element.hasAttribute('p1') ? threeMfNumber(element, 'p1') : objectColor;
      const color = palettes.get(pid)?.[index];
      const material = color ? materialForColor(color) : fallback;
      if (!groups.has(material)) {
        const group = { material, id: ordered.length, count: 0, offset: 0 };
        groups.set(material, group);
        ordered.push(group);
      }
      const group = groups.get(material);
      faceMaterials[face] = group.id;
      group.count += 3;
    }
    for (let vertex = 0; vertex < 3; vertex += 1) {
      const index = threeMfNumber(element, `v${vertex + 1}`);
      if (!Number.isInteger(index) || index < 0 || index >= vertices.length) {
        throw new Error('A 3MF triangle references a missing vertex.');
      }
      indices[face * 3 + vertex] = index;
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  let meshIndices = indices;
  if (ordered.length > 1) {
    meshIndices = new indices.constructor(indices.length);
    let offset = 0;
    for (const group of ordered) {
      group.offset = offset;
      geometry.addGroup(offset, group.count, group.id);
      offset += group.count;
    }
    for (let face = 0; face < triangles.length; face += 1) {
      const group = ordered[faceMaterials[face]];
      const start = face * 3;
      meshIndices[group.offset] = indices[start];
      meshIndices[group.offset + 1] = indices[start + 1];
      meshIndices[group.offset + 2] = indices[start + 2];
      group.offset += 3;
    }
  }
  geometry.setIndex(new BufferAttribute(meshIndices, 1));
  geometry.computeVertexNormals();
  const material = ordered.length > 1 ? ordered.map((group) => group.material) : ordered[0]?.material ?? fallback;
  const mesh = new Mesh(geometry, material);
  mesh.position.fromArray(anchor);
  return mesh;
}

function gltfDescription(data) {
  if (typeof data === 'string') return JSON.parse(data);
  const header = new DataView(data);
  if (header.byteLength < 20 || header.getUint32(0, true) !== 0x46546c67 || header.getUint32(16, true) !== 0x4e4f534a) {
    throw new Error('The GLB file is missing its model description.');
  }
  if (header.getUint32(4, true) !== 2) throw new Error('QuickLook supports GLB version 2.');
  if (header.getUint32(8, true) !== header.byteLength) throw new Error('The GLB file length does not match its header.');
  let binaryChunk = false;
  for (let offset = 12; offset < header.byteLength;) {
    if (header.byteLength - offset < 8) throw new Error('The GLB file contains an incomplete chunk header.');
    const length = header.getUint32(offset, true);
    const type = header.getUint32(offset + 4, true);
    if (length % 4 || length > header.byteLength - offset - 8) {
      throw new Error('The GLB file contains an invalid chunk length.');
    }
    if ((type === 0x4e4f534a && offset !== 12) || (type === 0x004e4942 && binaryChunk)) {
      throw new Error('The GLB file contains duplicate model data chunks.');
    }
    if (type === 0x004e4942) binaryChunk = true;
    offset += 8 + length;
  }
  const length = header.getUint32(12, true);
  return JSON.parse(new TextDecoder().decode(new Uint8Array(data, 20, length)));
}

function localPath(value) {
  const url = new URL(value, localResourceBase);
  if (url.origin !== localResourceOrigin || url.search || url.hash) return null;
  return decodeURIComponent(url.pathname.slice(1));
}

function localFileBase(file) {
  const folder = file.webkitRelativePath?.split('/').slice(0, -1) ?? [];
  return folder.length ? `${localResourceBase}${folder.map(encodeURIComponent).join('/')}/` : localResourceBase;
}

function localGltfResources(file, companions, description) {
  const manager = new LoadingManager();
  const localFiles = new Map();
  const declaredUrls = new Map();
  const base = localFileBase(file);
  for (const companion of companions) {
    const path = companion.webkitRelativePath || companion.name;
    localFiles.set(path, localFiles.has(path) ? null : companion);
  }
  const urls = new Map();
  const embeddedUrls = new Set();
  let disposed = false;
  const references = [
    ...(description.buffers ?? []).filter((buffer) => buffer.uri).map((buffer) => [buffer.uri, false]),
    ...(description.images ?? []).filter((image) => image.uri).map((image) => [image.uri, true]),
  ];
  for (const [uri, image] of references) {
    if (/^data:/i.test(uri)) {
      if (image && !/^data:image\/(?:png|jpeg|webp|avif|ktx2)[;,]/i.test(uri)) {
        throw new Error('glTF textures must use a supported local image format.');
      }
      declaredUrls.set(uri, uri);
      continue;
    }
    if (/^(?:[\w+.-]+:|[/\\])/i.test(uri)) {
      throw new Error('This glTF points to an external resource. Select local companion files or use a self-contained GLB.');
    }
    const path = localPath(new URL(uri, base).href);
    const basename = path?.split('/').pop();
    let companion = localFiles.get(path);
    if (!companion) {
      const matches = companions.filter((item) => item.name === basename);
      if (matches.length > 1) throw new Error(`More than one local file is named “${basename}”. Select the matching glTF companion.`);
      [companion] = matches;
    }
    if (!companion) throw new Error(`Missing glTF companion “${basename || uri}”. Select it together with the model.`);
    if (image && !/\.(?:png|jpe?g|webp|avif|ktx2)$/i.test(companion.name)) {
      throw new Error(`Unsupported glTF texture “${companion.name}”.`);
    }
    declaredUrls.set(uri, companion);
    declaredUrls.set(new URL(uri, base).href, companion);
    declaredUrls.set(`${base}${uri}`, companion);
  }
  manager.setURLModifier((url) => {
    if (url.startsWith('blob:')) {
      if (disposed) {
        URL.revokeObjectURL(url);
        throw abortError();
      }
      embeddedUrls.add(url);
      return url;
    }
    if (disposed) throw abortError();
    const resource = declaredUrls.get(url);
    if (typeof resource === 'string') return resource;
    if (!resource) throw new Error('QuickLook can only load model resources from local files.');
    if (!urls.has(resource)) urls.set(resource, URL.createObjectURL(resource));
    return urls.get(resource);
  });
  return {
    manager,
    base,
    dispose() {
      disposed = true;
      manager.abort();
      for (const url of urls.values()) URL.revokeObjectURL(url);
      for (const url of embeddedUrls) URL.revokeObjectURL(url);
      urls.clear();
      embeddedUrls.clear();
    },
  };
}

function optionalCompanion(file, reference, companions) {
  const relative = reference.replace(/^"(.+)"$/, '$1').replaceAll('\\', '/');
  if (!relative || /^(?:[\w+.-]+:|\/)/.test(relative)) return null;
  try {
    const path = localPath(new URL(relative, localFileBase(file)).href);
    if (!path) return null;
    const exact = companions.filter((candidate) => (candidate.webkitRelativePath || candidate.name) === path);
    if (exact.length === 1) return exact[0];
    const basename = path.split('/').pop();
    const matching = companions.filter((candidate) => candidate.name === basename);
    return matching.length === 1 ? matching[0] : null;
  } catch {
    return null;
  }
}

const objColorProperties = ['kd', 'ks', 'ke'];
const objScalarProperties = ['d', 'tr', 'ns'];
const objTextureProperties = ['map_kd', 'map_ks', 'map_ke', 'norm', 'map_bump', 'bump', 'disp', 'map_d'];

async function applyObjMaterials(object, file, companions, signal) {
  const sources = [...new Set(object.materialLibraries.flatMap((reference) => {
    const whole = optionalCompanion(file, reference, companions);
    return whole ? [whole] : reference.split(/\s+/).map((part) => optionalCompanion(file, part, companions)).filter(Boolean);
  }))].filter((source) => /\.mtl$/i.test(source.name));
  if (!sources.length) return;
  const { MTLLoader } = await import('three/addons/loaders/MTLLoader.js');
  const manager = new LoadingManager();
  const textures = new Map();
  const urls = new Map();
  const complete = new Promise((resolve) => { manager.onLoad = resolve; });
  manager.setURLModifier((url) => {
    const source = textures.get(url);
    if (!source) throw new Error('QuickLook can only load model textures from local files.');
    if (!urls.has(source)) urls.set(source, URL.createObjectURL(source));
    return urls.get(source);
  });
  const loader = new MTLLoader(manager);
  const definitions = new Map();
  const replacements = new Map();
  const discarded = new Group();
  const created = new Set();
  try {
    const texts = await Promise.all(sources.map((source) => readModelFile(source, signal, 'readAsText').catch(() => {
      checkAborted(signal);
      return '';
    })));
    checkAborted(signal);
    for (let index = 0; index < sources.length; index += 1) {
      const source = sources[index];
      const base = localFileBase(source);
      const creator = loader.parse(texts[index], base);
      for (const [name, info] of Object.entries(creator.materialsInfo)) {
        for (const key of objColorProperties) {
          if (info[key] && !info[key].every(Number.isFinite)) delete info[key];
        }
        for (const key of objScalarProperties) {
          if (info[key] && !Number.isFinite(Number(info[key]))) delete info[key];
        }
        for (const key of objTextureProperties) {
          if (!info[key]) continue;
          const { url } = creator.getTextureParams(info[key], {});
          const texture = optionalCompanion(source, url, companions);
          if (texture && /\.(?:png|jpe?g|webp|avif|gif|bmp)$/i.test(texture.name)) textures.set(`${base}${url}`, texture);
          else delete info[key];
        }
        const colored = [...objColorProperties, ...objScalarProperties].some((key) => info[key] !== undefined);
        if (colored || objTextureProperties.some((key) => info[key])) definitions.set(name, { creator, colored });
      }
    }
    object.traverse((part) => {
      if (!part.isMesh) return;
      for (const fallback of Array.isArray(part.material) ? part.material : [part.material]) {
        const definition = definitions.get(fallback.name);
        if (!definition || replacements.has(fallback)) continue;
        const source = definition.creator.create(fallback.name);
        if (!source?.isMaterial) continue;
        const material = source.clone();
        material.vertexColors = fallback.vertexColors;
        material.flatShading = fallback.flatShading;
        replacements.set(fallback, { material, colored: definition.colored });
        created.add(source);
        created.add(material);
      }
    });
    if (urls.size) await waitForModel(complete, signal);
    checkAborted(signal);
    object.traverse((part) => {
      if (!part.isMesh) return;
      const materialFor = (fallback) => {
        const replacement = replacements.get(fallback);
        if (!replacement) return fallback;
        const { material } = replacement;
        const hasTexture = Object.values(material).some((value) => value?.isTexture && value.image);
        if (!replacement.colored && !hasTexture) return fallback;
        for (const key of Object.keys(material)) {
          if (material[key]?.isTexture && !material[key].image) material[key] = null;
        }
        created.add(fallback);
        return authoredMaterial(material);
      };
      part.material = Array.isArray(part.material) ? part.material.map(materialFor) : materialFor(part.material);
    });
  } finally {
    manager.abort();
    for (const url of urls.values()) URL.revokeObjectURL(url);
    discarded.material = [...created];
    releaseModel(discarded, object);
  }
}

async function readObj(file, companions, signal) {
  const [{ OBJLoader }, data] = await Promise.all([import('three/addons/loaders/OBJLoader.js'), readModelFile(file, signal, 'readAsText')]);
  checkAborted(signal);
  const { localText, origin } = rebaseTextVertices(data.replace(/\\\r?\n/g, ''), objVertex);
  const object = new OBJLoader().parse(localText);
  object.position.fromArray(origin);
  try {
    if (companions.length) await applyObjMaterials(object, file, companions, signal);
    return prepareModel(object, 'obj', 1);
  } catch (error) {
    releaseModel(object);
    throw error;
  }
}

function releaseScenes(scenes, keep) {
  const discarded = new Group();
  for (const scene of scenes) if (scene !== keep) discarded.add(scene);
  releaseModel(discarded, keep);
}

function useGltfTextureFallbacks(json) {
  const extension = 'KHR_texture_basisu';
  const unsupported = new Set((json.textures ?? []).flatMap((texture, index) =>
    texture.extensions?.[extension] && texture.source === undefined ? [index] : []));
  json.extensionsRequired = json.extensionsRequired?.filter((name) => name !== extension);
  for (const material of json.materials ?? []) {
    const properties = [material, material.pbrMetallicRoughness, ...Object.values(material.extensions ?? {})];
    for (const group of properties) {
      for (const [key, value] of Object.entries(group ?? {})) {
        if (key.endsWith('Texture') && unsupported.has(value?.index)) delete group[key];
      }
    }
  }
}

async function readGltf(file, format, companions, signal) {
  const data = await readModelFile(file, signal, format === 'glb' ? 'readAsArrayBuffer' : 'readAsText');
  checkAborted(signal);
  const description = gltfDescription(data);
  if (!/^2\./.test(description?.asset?.version)) throw new Error('QuickLook supports glTF 2.0 models.');
  const resources = localGltfResources(file, companions, description);
  let draco;
  let parsed;
  try {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    const loader = new GLTFLoader(resources.manager);
    if (description.extensionsUsed?.some((extension) => ['EXT_meshopt_compression', 'KHR_meshopt_compression'].includes(extension))) {
      const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js');
      loader.setMeshoptDecoder(MeshoptDecoder);
    }
    if (description.extensionsUsed?.includes('KHR_draco_mesh_compression')) {
      const [{ DRACOLoader }, { default: wrapper }, { default: decoder }] = await Promise.all([
        import('three/addons/loaders/DRACOLoader.js'),
        import('three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js?url'),
        import('three/examples/jsm/libs/draco/gltf/draco_decoder.wasm?url'),
      ]);
      draco = new DRACOLoader().setDecoderPath({ js: wrapper, wasm: decoder }).setWorkerLimit(2);
      loader.setDRACOLoader(draco);
    }
    if (description.extensionsUsed?.includes('KHR_texture_basisu')) {
      loader.register((parser) => ({
        name: 'QuickLookTextureFallback',
        beforeRoot() { useGltfTextureFallbacks(parser.json); },
      }));
    }
    checkAborted(signal);
    parsed = loader.parseAsync(data, resources.base);
    const result = await waitForModel(parsed, signal);
    checkAborted(signal);
    result.scene.traverse((part) => {
      if (!part.isMesh) return;
      for (const material of Array.isArray(part.material) ? part.material : [part.material]) {
        const index = result.parser.associations.get(material)?.materials;
        const description = result.parser.json.materials?.[index];
        if (description && Object.keys(description).some((key) => key !== 'name' && key !== 'extras')) {
          authoredMaterial(material);
        }
      }
    });
    releaseScenes(result.scenes, result.scene);
    return result.scene;
  } catch (error) {
    if (signal?.aborted) void parsed?.then(({ scenes }) => releaseScenes(scenes), () => {});
    throw error;
  } finally {
    draco?.dispose();
    // Draco can begin fetching its decoder before the parse settles.
    if (draco?.decoderPending) void draco.decoderPending.then(() => draco.dispose(), () => {});
    resources.dispose();
  }
}

async function readThreeMf(file, signal) {
  const zip = new Uint8Array(await readModelFile(file, signal));
  checkAborted(signal);
  const relationships = unzipSync(zip, { filter: ({ name }) => name === '_rels/.rels' });
  const rootXml = modelXml(relationships['_rels/.rels'], '_rels/.rels', 'Relationships');
  const modelRelationship = childrenOf(rootXml, 'Relationship').find((entry) => entry.getAttribute('Type')?.endsWith('/3dmodel'));
  if (!modelRelationship || modelRelationship.getAttribute('TargetMode') === 'External') {
    throw new Error('The 3MF archive does not declare a local main model.');
  }
  const rootPath = threeMfPartName(modelRelationship.getAttribute('Target'));
  const files = new Map();
  unzipSync(zip, {
    filter: ({ name }) => {
      files.set(threeMfPartName(name), name);
      return false;
    },
  });
  const partCache = new Map();
  const active = new Set();
  const geometries = new Set();
  const material = new MeshStandardMaterial();
  const materials = new Map();

  function materialForColor(value) {
    if (!materials.has(value)) {
      const opacity = value.length === 9 ? Number.parseInt(value.slice(7), 16) / 255 : 1;
      materials.set(value, authoredMaterial(new MeshStandardMaterial({
        color: new Color(value.slice(0, 7)), opacity, transparent: opacity < 1,
      })));
    }
    return materials.get(value);
  }

  function partAt(path) {
    if (partCache.has(path)) return partCache.get(path);
    const name = files.get(path);
    const bytes = name && unzipSync(zip, { filter: (entry) => entry.name === name })[name];
    const xml = modelXml(bytes, path, 'model');
    const unit = xml.getAttribute('unit')?.trim().toLowerCase() || 'millimeter';
    if (!Object.hasOwn(unitScale, unit)) throw new Error(`The 3MF file specifies an unsupported unit: ${unit}.`);
    const resources = childOf(xml, 'resources');
    const objects = new Map(childrenOf(resources, 'object')
      .map((node) => [threeMfNumber(node, 'id'), node]));
    const part = { xml, unit, scale: unitScale[unit], objects, palettes: threeMfColors(resources), cache: new Map() };
    partCache.set(path, part);
    return part;
  }

  function buildObject(part, id) {
    if (part.cache.has(id)) return part.cache.get(id);
    const node = part.objects.get(id);
    if (!Number.isSafeInteger(id) || id < 1 || !node) throw new Error(`A 3MF placement references an unknown object (${id}).`);
    if (active.has(node)) throw new Error('The 3MF model contains a circular component reference.');
    active.add(node);
    const mesh = childOf(node, 'mesh');
    const components = childrenOf(childOf(node, 'components'), 'component');
    let object;
    if (mesh) {
      const surface = threeMfMesh(mesh, material, part.palettes, materialForColor);
      geometries.add(surface.geometry);
      object = new Group().add(surface);
    } else if (components.length) {
      object = new Group();
      for (const component of components) object.add(placeObject(part, component));
    } else {
      throw new Error(`3MF object ${id} does not contain a triangle mesh or components.`);
    }
    object.name = node.getAttribute('name') ?? '';
    active.delete(node);
    part.cache.set(id, object);
    return object;
  }

  function placeObject(part, node) {
    const path = node.getAttributeNS(productionNamespace, 'path');
    const source = path ? partAt(threeMfPartName(path)) : part;
    const object = buildObject(source, threeMfNumber(node, 'objectid')).clone();
    object.matrixAutoUpdate = false;
    object.matrix.copy(threeMfTransform(node, source.scale / part.scale));
    return object;
  }

  try {
    const root = partAt(rootPath);
    const model = new Group();
    for (const item of childrenOf(childOf(root.xml, 'build'), 'item')) model.add(placeObject(root, item));
    if (materials.size) {
      const used = collectResources(model).materials;
      if (!used.has(material)) material.dispose();
      for (const item of materials.values()) if (!used.has(item)) item.dispose();
    }
    return { object: prepareModel(model, '3mf', root.scale), sourceUnit: root.unit };
  } catch (error) {
    for (const geometry of geometries) geometry.dispose();
    material.dispose();
    for (const item of materials.values()) item.dispose();
    throw error;
  }
}

function preparePreview(object) {
  const helpers = [];
  let hasOriginalMaterial = false;
  object.traverse((part) => {
    if (part.isLine || part.isPoints || part.isLight || part.isCamera) helpers.push(part);
    if (part.isMesh && part.geometry?.attributes.position && !part.geometry.attributes.normal) {
      part.geometry.computeVertexNormals();
    }
    if (!part.isMesh) return;
    for (const material of Array.isArray(part.material) ? part.material : [part.material]) {
      if (part.geometry?.attributes.color && material.vertexColors) authoredMaterial(material);
      if (material.userData.quickLookAuthored) hasOriginalMaterial = true;
    }
  });
  const discarded = new Group();
  for (const helper of helpers) {
    const transform = new Group().copy(helper, false);
    helper.parent.add(transform);
    for (const child of [...helper.children]) transform.add(child);
    discarded.add(helper);
  }
  if (helpers.length) releaseModel(discarded, object);
  return hasOriginalMaterial;
}

export async function loadModel(file, companions = [], { signal, detectedFormat } = {}) {
  checkAborted(signal);
  const format = detectedFormat || (generatedSamples.has(file) ? modelFormat(file) : await recognizeModel(file));
  checkAborted(signal);
  if (!supportedFormats.includes(format)) throw new Error('Choose an STL, 3MF, OBJ, GLB or GLTF file.');
  if (!file.size) throw new Error('The selected file is empty.');
  const unitless = format === 'stl' || format === 'obj';
  let object;
  let sourceUnit;
  try {
    if (generatedSamples.has(file)) {
      object = new Mesh(generatedSamples.get(file)(), new MeshStandardMaterial());
      object.updateMatrixWorld(true);
      if (format === '3mf') sourceUnit = 'millimeter';
    } else if (format === 'stl') {
      const [{ STLLoader }, data] = await Promise.all([import('three/addons/loaders/STLLoader.js'), readModelFile(file, signal)]);
      checkAborted(signal);
      const { geometry, origin } = parseStl(new STLLoader(), data);
      const material = new MeshStandardMaterial();
      if (geometry.hasColors) {
        material.vertexColors = true;
        material.opacity = geometry.alpha ?? 1;
        material.transparent = material.opacity < 1;
      }
      const mesh = new Mesh(geometry, material);
      mesh.position.fromArray(origin);
      object = prepareModel(mesh, format, 1);
    } else if (format === 'obj') {
      object = await readObj(file, companions, signal);
    } else if (format === '3mf') {
      ({ object, sourceUnit } = await readThreeMf(file, signal));
    } else {
      object = prepareModel(await readGltf(file, format, companions, signal), format, 1000);
      sourceUnit = 'meter';
    }
    checkAborted(signal);
    const hasOriginalMaterial = preparePreview(object);
    const bounds = getModelBounds(object);
    if (bounds.isEmpty()) throw new Error('The file has no triangle surfaces to preview.');
    const dimensions = bounds.getSize(new Vector3());
    if (dimensions.toArray().some((size) => !Number.isFinite(size)) || dimensions.lengthSq() === 0) {
      throw new Error('The model contains invalid coordinates or has zero size.');
    }
    return { object, unitless, unit: 'mm', sourceUnit, dimensions, bounds, format, hasOriginalMaterial, memoryBytes: estimateMemory(object) };
  } catch (error) {
    if (object) releaseModel(object);
    checkAborted(signal);
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Could not preview ${file.name}. ${message}`, { cause: error });
  }
}

function collectResources(object) {
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set();
  const images = new Set();
  object?.traverse((part) => {
    if (part.geometry) geometries.add(part.geometry);
    const partMaterials = Array.isArray(part.material) ? part.material : [part.material];
    for (const material of partMaterials) {
      if (!material) continue;
      materials.add(material);
      for (const value of Object.values(material)) {
        if (!value?.isTexture) continue;
        textures.add(value);
        if (value.image?.close) images.add(value.image);
      }
    }
  });
  return { geometries, materials, textures, images };
}

function estimateMemory(object) {
  const { geometries, textures } = collectResources(object);
  const buffers = new Set();
  for (const geometry of geometries) {
    const attributes = [geometry.index, ...Object.values(geometry.attributes), ...Object.values(geometry.morphAttributes).flat()];
    for (const attribute of attributes) if (attribute?.array?.buffer) buffers.add(attribute.array.buffer);
  }
  const geometryBytes = [...buffers].reduce((sum, buffer) => sum + buffer.byteLength, 0);
  let textureBytes = 0;
  for (const texture of textures) {
    const { width, height, data } = texture.image ?? {};
    textureBytes += data?.byteLength ?? ((width || 0) * (height || 0) * 4);
  }
  return geometryBytes + textureBytes;
}

export function releaseModel(object, keep) {
  const resources = collectResources(object);
  const retained = collectResources(keep);
  for (const kind of ['geometries', 'materials', 'textures']) {
    for (const resource of resources[kind]) if (!retained[kind].has(resource)) resource.dispose();
  }
  for (const image of resources.images) if (!retained.images.has(image)) image.close();
}

class TwistCurve extends Curve {
  getPoint(fraction, result = new Vector3()) {
    const angle = fraction * Math.PI * 2;
    const sweep = 2 * angle + Math.PI * 0.46;
    const radius = 2.12 + Math.cos(3 * angle);
    return result.set(radius * Math.cos(sweep), radius * Math.sin(sweep), 0.98 * Math.sin(3 * angle));
  }
}

function twistGeometry() {
  const rings = 192;
  const sides = 48;
  const curve = new TwistCurve();
  const frames = curve.computeFrenetFrames(rings, true);
  const position = new Float32Array(rings * sides * 3);
  const faces = new Uint16Array(rings * sides * 6);
  const center = new Vector3();
  const point = new Vector3();
  for (let ring = 0; ring < rings; ring++) {
    const fraction = ring / rings;
    curve.getPointAt(fraction, center);
    const taper = 0.67 + 0.095 * Math.cos(fraction * 6 * Math.PI + 0.65);
    const twist = 0.23 * Math.sin(fraction * 6 * Math.PI);
    for (let side = 0; side < sides; side++) {
      const angle = (side / sides) * Math.PI * 2 + twist;
      const current = ring * sides + side;
      const adjacent = ring * sides + (side + 1) % sides;
      const next = ((ring + 1) % rings) * sides + side;
      const nextAdjacent = ((ring + 1) % rings) * sides + (side + 1) % sides;
      point.copy(center)
        .addScaledVector(frames.normals[ring], Math.cos(angle) * taper)
        .addScaledVector(frames.binormals[ring], Math.sin(angle) * taper * 0.89);
      point.toArray(position, current * 3);
      faces.set([current, adjacent, next, adjacent, nextAdjacent, next], current * 6);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(position, 3));
  geometry.setIndex(new Uint16BufferAttribute(faces, 1));
  geometry.computeBoundingBox();
  const size = geometry.boundingBox.getSize(new Vector3());
  geometry.center();
  geometry.scale(82 / size.x, 80 / size.y, 36 / size.z);
  geometry.computeVertexNormals();
  return geometry;
}

function twistStl() {
  const geometry = twistGeometry();
  const position = geometry.getAttribute('position');
  const data = new ArrayBuffer(84 + geometry.index.count / 3 * 50);
  const view = new DataView(data);
  view.setUint32(80, geometry.index.count / 3, true);
  const vertices = [new Vector3(), new Vector3(), new Vector3()];
  const normal = new Vector3();
  const side = new Vector3();
  for (let i = 0, offset = 84; i < geometry.index.count; i += 3, offset += 50) {
    for (let vertex = 0; vertex < 3; vertex++) {
      const point = vertices[vertex].fromBufferAttribute(position, geometry.index.getX(i + vertex));
      point.set(point.x, -point.z, point.y);
      for (let axis = 0; axis < 3; axis++) view.setFloat32(offset + 12 + vertex * 12 + axis * 4, point.getComponent(axis), true);
    }
    normal.subVectors(vertices[1], vertices[0]).cross(side.subVectors(vertices[2], vertices[0])).normalize();
    for (let axis = 0; axis < 3; axis++) view.setFloat32(offset + axis * 4, normal.getComponent(axis), true);
  }
  geometry.dispose();
  const file = new File([data], 'Twist Study.stl', { type: 'model/stl' });
  generatedSamples.set(file, twistGeometry);
  return file;
}

function calibrationCube() {
  const vertices = [[-10,-10,0],[10,-10,0],[10,10,0],[-10,10,0],[-10,-10,20],[10,-10,20],[10,10,20],[-10,10,20]];
  const faces = [[0,2,1],[0,3,2],[4,5,6],[4,6,7],[0,1,5],[0,5,4],[1,2,6],[1,6,5],[2,3,7],[2,7,6],[3,0,4],[3,4,7]];
  const vertexXml = vertices.map(([x, y, z]) => `<vertex x="${x}" y="${y}" z="${z}"/>`).join('');
  const triangleXml = faces.map(([a, b, c]) => `<triangle v1="${a}" v2="${b}" v3="${c}"/>`).join('');
  const model = `<?xml version="1.0" encoding="UTF-8"?>
    <model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
      <resources><object id="1" type="model"><mesh><vertices>${vertexXml}</vertices>
      <triangles>${triangleXml}</triangles></mesh></object></resources><build><item objectid="1"/></build>
    </model>`;
  const archive = zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>'),
    '_rels/.rels': strToU8('<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>'),
    '3D/3dmodel.model': strToU8(model),
  });
  return new File([archive], 'Calibration Cube.3mf', { type: 'model/3mf' });
}

function openShell() {
  const segments = 16;
  const rings = [[19, 0], [22.5, 2.7], [27, 24], [25.1, 25.4], [23.9, 23], [19, 4]];
  const lines = ['o Open_Shell'];
  for (const [radius, rise] of rings) {
    for (let i = 0; i < segments; i++) {
      const angle = i / segments * Math.PI * 2;
      const rim = 1.15 * Math.cos(angle * 4) * rise / 25;
      lines.push(`v ${(radius * Math.cos(angle)).toFixed(4)} ${(radius * Math.sin(angle)).toFixed(4)} ${(rise + rim).toFixed(4)}`);
    }
  }
  for (let ring = 0; ring < rings.length - 1; ring++) {
    for (let i = 0; i < segments; i++) {
      const next = (i + 1) % segments;
      lines.push(`f ${ring * segments + i + 1} ${ring * segments + next + 1} ${(ring + 1) * segments + next + 1} ${(ring + 1) * segments + i + 1}`);
    }
  }
  lines.push(`f ${Array.from({ length: segments }, (_, i) => segments - i).join(' ')}`);
  return new File([lines.join('\n')], 'Open Shell.obj', { type: 'model/obj' });
}

export function sampleFiles() {
  return [twistStl(), calibrationCube(), openShell()];
}

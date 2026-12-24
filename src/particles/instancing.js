// Instancing helper: one InstancedMesh per helper, capacity growth by doubling, matrix and
// per-instance attribute writes, pick ids in userData, a frustum-culling toggle and dispose.
import { InstancedBufferAttribute, InstancedMesh } from 'three';

const CAPS = { high: 65536, medium: 24576, low: 8192 };
const make = (Ctor, ...args) => new Ctor(...args);

const qualityOf = (tier) => {
  const value = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  if (value === 'medium' || value === 'low') return value;
  if (value === 'static' || value === 'paused' || value === 'unavailable') return 'low';
  return 'high';
};

const isValues = (value) => Array.isArray(value) || ArrayBuffer.isView(value);

/**
 * Create an instancing helper over `geometry` and `material`. `add(matrix, { attributes,
 * pickId })` writes the instance and returns its index; capacity doubles when the next
 * index outgrows it. `InstancedMesh` is an injectable seam for tests.
 */
export function createInstanced({
  geometry,
  material,
  capacity = 1,
  tier = 'high',
  InstancedMesh: MeshClass = InstancedMesh,
  AttributeClass = InstancedBufferAttribute,
  pickIdStart = 1,
  frustumCulled = false,
} = {}) {
  if (!geometry || !material) {
    throw new TypeError('createInstanced: geometry and material are required');
  }
  const quality = qualityOf(tier);
  const cap = CAPS[quality];
  let size = Math.max(1, Math.min(cap, Math.floor(Number(capacity) || 1)));
  const pickIds = [];
  const attributes = new Map();
  let count = 0;
  let disposed = false;

  let mesh = make(MeshClass, geometry, material, size);
  mesh.userData = mesh.userData ?? {};
  mesh.userData.pickIds = pickIds;
  mesh.frustumCulled = Boolean(frustumCulled);
  mesh.count = 0;

  function ensureAttribute(name, itemSize) {
    let spec = attributes.get(name);
    if (!spec) {
      const array = new Float32Array(size * itemSize);
      const attribute = make(AttributeClass, array, itemSize);
      geometry.setAttribute?.(name, attribute);
      spec = { itemSize, array, attribute };
      attributes.set(name, spec);
    } else if (spec.itemSize !== itemSize) {
      throw new TypeError(`createInstanced: attribute ${name} has itemSize ${spec.itemSize}, got ${itemSize}`);
    }
    return spec;
  }

  function grow() {
    const next = Math.min(cap, size * 2);
    if (next <= size) {
      throw new RangeError(`createInstanced: tier ${quality} capacity cap ${cap} reached`);
    }
    const old = mesh;
    const replacement = make(MeshClass, geometry, material, next);
    replacement.userData = old.userData ?? {};
    replacement.userData.pickIds = pickIds;
    replacement.frustumCulled = old.frustumCulled;
    const oldArray = old.instanceMatrix?.array;
    const newArray = replacement.instanceMatrix?.array;
    if (oldArray && newArray) {
      newArray.set(oldArray.subarray(0, Math.min(oldArray.length, newArray.length)));
    }
    if (replacement.instanceMatrix) replacement.instanceMatrix.needsUpdate = true;
    replacement.count = count;
    for (const [name, spec] of attributes) {
      const array = new Float32Array(next * spec.itemSize);
      array.set(spec.array.subarray(0, Math.min(spec.array.length, array.length)));
      const attribute = make(AttributeClass, array, spec.itemSize);
      geometry.setAttribute?.(name, attribute);
      attributes.set(name, { itemSize: spec.itemSize, array, attribute });
    }
    old.dispose?.();
    mesh = replacement;
    size = next;
  }

  function ensureCapacityFor(index) {
    if (disposed) throw new Error('createInstanced: helper is disposed');
    if (!Number.isInteger(index) || index < 0) {
      throw new TypeError(`createInstanced: index must be a non-negative integer, got ${index}`);
    }
    while (index >= size) grow();
  }

  function writeMatrix(index, matrix) {
    if (typeof mesh.setMatrixAt === 'function') {
      mesh.setMatrixAt(index, matrix);
    } else {
      const source = matrix?.elements ?? matrix;
      if (!source) throw new TypeError('createInstanced: matrix is required');
      mesh.instanceMatrix.array.set(source, index * 16);
    }
    if (mesh.instanceMatrix) mesh.instanceMatrix.needsUpdate = true;
  }

  function writeAttribute(index, name, values) {
    ensureCapacityFor(index);
    const itemSize = isValues(values) ? values.length : 1;
    const spec = ensureAttribute(name, itemSize);
    const offset = index * spec.itemSize;
    if (isValues(values)) {
      for (let i = 0; i < itemSize; i += 1) spec.array[offset + i] = Number(values[i]) || 0;
    } else {
      spec.array[offset] = Number(values) || 0;
    }
    spec.attribute.needsUpdate = true;
    return helper;
  }

  function setMatrix(index, matrix) {
    ensureCapacityFor(index);
    writeMatrix(index, matrix);
    if (index + 1 > count) {
      count = index + 1;
      mesh.count = count;
    }
    return helper;
  }

  function add(matrix, options = {}) {
    const index = count;
    ensureCapacityFor(index);
    writeMatrix(index, matrix);
    const extra = options.attributes;
    if (extra && typeof extra === 'object') {
      for (const name in extra) {
        if (Object.hasOwn(extra, name)) writeAttribute(index, name, extra[name]);
      }
    }
    pickIds[index] = options.pickId ?? (pickIdStart + index);
    count += 1;
    mesh.count = count;
    return index;
  }

  const helper = {
    tier: quality,
    cap,
    pickIds,
    get capacity() { return size; },
    get count() { return count; },
    get mesh() { return mesh; },
    get disposed() { return disposed; },
    get frustumCulled() { return mesh.frustumCulled; },
    add,
    setMatrix,
    writeAttribute,
    pickIdAt(index) { return pickIds[index]; },
    setFrustumCulled(value) {
      mesh.frustumCulled = Boolean(value);
      return helper;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const name of attributes.keys()) geometry.deleteAttribute?.(name);
      attributes.clear();
      pickIds.length = 0;
      count = 0;
      mesh.count = 0;
      mesh.dispose?.();
    },
  };
  return helper;
}

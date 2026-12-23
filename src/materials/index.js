// Opt-in materials module: a RawShaderMaterial factory over caller GLSL with in-place uniform
// binding, plus the environment/IBL helper. Three is the exact peer; nothing imports addons.
import * as THREE_NS from 'three';
import { NOISE_COMMIT, NOISE_GLSL, NOISE_SHA256, NOISE_SOURCE } from '../noise.js';

export { NOISE_COMMIT, NOISE_GLSL, NOISE_SHA256, NOISE_SOURCE };
export { createEnvironment, halfFloatTargets } from './environment.js';

const isSpec = (value) => value !== null && typeof value === 'object' && 'value' in value;

function makeUniform(T, spec) {
  const has = isSpec(spec);
  const raw = has ? spec.value : spec;
  const type = has ? spec.type : undefined;
  const kind = type ?? (Array.isArray(raw) ? `vec${raw.length}` : 'float');
  switch (kind) {
    case 'vec2':
      if (raw?.isVector2) return { value: raw };
      return { value: new T.Vector2(raw?.[0] ?? 0, raw?.[1] ?? 0) };
    case 'vec3':
      if (raw?.isVector3) return { value: raw };
      return { value: new T.Vector3(raw?.[0] ?? 0, raw?.[1] ?? 0, raw?.[2] ?? 0) };
    case 'vec4':
      if (raw?.isVector4) return { value: raw };
      return { value: new T.Vector4(raw?.[0] ?? 0, raw?.[1] ?? 0, raw?.[2] ?? 0, raw?.[3] ?? 0) };
    case 'color':
    case 'colour':
      if (raw?.isColor) return { value: raw };
      return { value: new T.Color(raw ?? 0xffffff) };
    case 'int':
      return { value: Number.isFinite(Number(raw)) ? Math.trunc(Number(raw)) : 0 };
    case 'bool':
      return { value: !!raw };
    default:
      if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) return { value: raw };
      return { value: Number.isFinite(Number(raw)) ? Number(raw) : 0 };
  }
}

/**
 * Build a THREE.RawShaderMaterial from caller GLSL and typed uniform specs.
 * `uniforms` accepts `{ value, type? }` specs or plain initial values; `type` is one of
 * float, int, bool, vec2, vec3, vec4, color, or a pass-through object (texture, matrix).
 * Pass `THREE` in options to substitute a seam in tests.
 */
export function shaderMaterial({
  vertex = '',
  fragment = '',
  uniforms = {},
  defines = {},
  side,
  transparent = false,
  THREE = THREE_NS,
} = {}) {
  if (typeof vertex !== 'string' || typeof fragment !== 'string') {
    throw new TypeError('shaderMaterial: vertex and fragment must be GLSL strings');
  }
  const built = {};
  for (const name in uniforms) {
    if (Object.hasOwn(uniforms, name)) built[name] = makeUniform(THREE, uniforms[name]);
  }
  const material = new THREE.RawShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    uniforms: built,
    defines: { ...defines },
    side: side ?? THREE.FrontSide ?? 0,
    transparent: !!transparent,
  });
  if (!material.uniforms) material.uniforms = built;
  return material;
}

function writeValue(entry, raw) {
  const current = entry.value;
  if (typeof current === 'number') {
    if (Number.isFinite(Number(raw))) entry.value = Number(raw);
    return;
  }
  if (typeof current === 'boolean') {
    entry.value = !!raw;
    return;
  }
  if (current !== null && typeof current === 'object') {
    if (Array.isArray(raw)) {
      if (current.isColor && typeof current.setRGB === 'function') current.setRGB(raw[0], raw[1], raw[2]);
      else if (typeof current.set === 'function') current.set(...raw);
      else {
        current.x = raw[0];
        if (raw.length > 1) current.y = raw[1];
        if (raw.length > 2) current.z = raw[2];
        if (raw.length > 3) current.w = raw[3];
      }
      return;
    }
    if (raw !== null && typeof raw === 'object') {
      if (typeof current.copy === 'function') current.copy(raw);
      else if (typeof current.set === 'function' && 'r' in raw) {
        current.setRGB?.(raw.r, raw.g, raw.b);
      } else if (typeof current.set === 'function' && 'x' in raw) {
        current.set(raw.x, raw.y ?? 0, raw.z ?? 0, raw.w ?? 1);
      }
      return;
    }
    if (typeof current.set === 'function') {
      if (current.isColor && typeof raw === 'number') current.setHex?.(raw) ?? current.set(raw);
      else current.set(raw);
      return;
    }
    entry.value = raw;
    return;
  }
  entry.value = raw;
}

/**
 * Write plain params into an existing material's uniforms in place: scalar numbers and
 * booleans assign, vectors and colours mutate through set/copy so no per-frame objects are
 * created and every uniform entry keeps its identity.
 */
export function bindUniforms(material, params) {
  if (!material || !params || typeof params !== 'object') return material;
  const uniforms = material.uniforms ?? {};
  for (const name in params) {
    if (!Object.hasOwn(params, name)) continue;
    const entry = uniforms[name];
    if (entry === undefined) continue;
    writeValue(entry, params[name]);
  }
  return material;
}

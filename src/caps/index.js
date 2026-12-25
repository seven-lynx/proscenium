// Opt-in capability probes: one extension matrix over float render targets,
// anisotropic filtering, parallel compile and compressed texture formats, plus
// the context limits that feed tier resolution. Plain data only: no three
// import, no scene objects and no DOM writes.
import { resolveTier } from '../tier.js';

const TYPE = (message) => new TypeError(message);

const MAX_TEXTURE_SIZE = 0x0d33;
const MAX_TEXTURE_UNITS = 0x8872;
const MAX_COMBINED_TEXTURE_UNITS = 0x8b4d;
const MAX_SAMPLES = 0x8d57;
const MAX_ANISOTROPY = 0x84ff;

/** Extension names grouped by the capability each group unlocks. */
export const CAP_EXTENSIONS = Object.freeze({
  float: Object.freeze(['EXT_color_buffer_float']),
  halfFloat: Object.freeze(['EXT_color_buffer_half_float']),
  floatLinear: Object.freeze(['OES_texture_float_linear']),
  anisotropic: Object.freeze([
    'EXT_texture_filter_anisotropic',
    'WEBKIT_EXT_texture_filter_anisotropic',
    'MOZ_EXT_texture_filter_anisotropic',
  ]),
  parallelCompile: Object.freeze(['KHR_parallel_shader_compile']),
  s3tc: Object.freeze(['WEBGL_compressed_texture_s3tc']),
  s3tcSrgb: Object.freeze(['WEBGL_compressed_texture_s3tc_srgb']),
  etc: Object.freeze(['WEBGL_compressed_texture_etc']),
  etc1: Object.freeze(['WEBGL_compressed_texture_etc1']),
  astc: Object.freeze(['WEBGL_compressed_texture_astc']),
  bptc: Object.freeze(['EXT_texture_compression_bptc']),
  pvrtc: Object.freeze(['WEBGL_compressed_texture_pvrtc']),
});

function hasExtension(gl, names) {
  if (gl === null || gl === undefined) return false;
  if (typeof gl.getExtension === 'function') {
    for (const name of names) {
      try {
        if (gl.getExtension(name)) return true;
      } catch {
        // keep probing the rest of the group; a lost context must not throw
      }
    }
    return false;
  }
  const extensions = gl.extensions;
  if (extensions && typeof extensions.has === 'function') {
    for (const name of names) {
      try {
        if (extensions.has(name)) return true;
      } catch {
        // keep probing
      }
    }
  }
  return false;
}

function limit(gl, codes, fallback, min, max) {
  if (gl === null || gl === undefined || typeof gl.getParameter !== 'function') return fallback;
  for (const code of codes) {
    let value;
    try {
      value = Number(gl.getParameter(code));
    } catch {
      continue;
    }
    if (Number.isFinite(value) && value >= min) {
      return Math.min(max, Math.floor(value));
    }
  }
  return fallback;
}

function capsOf(caps, name) {
  if (caps === null || typeof caps !== 'object' || Array.isArray(caps)) {
    throw TYPE(`${name}: caps must be an object`);
  }
  return caps;
}

const bounded = (value, fallback, max) => (
  typeof value === 'number' && Number.isFinite(value) && value >= 1
    ? Math.min(max, Math.floor(value))
    : fallback
);

/**
 * Probe one WebGL2 context-like object into an extension matrix: float render
 * targets, anisotropic filtering with its clamped maximum, parallel compile,
 * compressed texture formats and the context limits. A missing or throwing
 * object yields conservative defaults instead of throwing.
 */
export function probeCaps(gl) {
  if (gl !== null && gl !== undefined
    && (Array.isArray(gl) || (typeof gl !== 'object' && typeof gl !== 'function'))) {
    throw TYPE('probeCaps: gl must be an object');
  }
  const anisotropic = hasExtension(gl, CAP_EXTENSIONS.anisotropic);
  return {
    float: hasExtension(gl, CAP_EXTENSIONS.float),
    halfFloat: hasExtension(gl, CAP_EXTENSIONS.halfFloat),
    floatLinear: hasExtension(gl, CAP_EXTENSIONS.floatLinear),
    anisotropic,
    maxAnisotropy: anisotropic ? limit(gl, [MAX_ANISOTROPY], 1, 1, 16) : 1,
    parallelCompile: hasExtension(gl, CAP_EXTENSIONS.parallelCompile),
    compressed: {
      s3tc: hasExtension(gl, CAP_EXTENSIONS.s3tc),
      s3tcSrgb: hasExtension(gl, CAP_EXTENSIONS.s3tcSrgb),
      etc: hasExtension(gl, CAP_EXTENSIONS.etc),
      etc1: hasExtension(gl, CAP_EXTENSIONS.etc1),
      astc: hasExtension(gl, CAP_EXTENSIONS.astc),
      bptc: hasExtension(gl, CAP_EXTENSIONS.bptc),
      pvrtc: hasExtension(gl, CAP_EXTENSIONS.pvrtc),
    },
    maxTextureSize: limit(gl, [MAX_TEXTURE_SIZE], 2048, 1, 32768),
    maxTextureUnits: limit(gl, [MAX_TEXTURE_UNITS, MAX_COMBINED_TEXTURE_UNITS], 8, 1, 64),
    maxSamples: limit(gl, [MAX_SAMPLES], 0, 1, 32),
  };
}

/** Map a capability matrix to the limit signals resolveTier consumes. */
export function capsTierSignals(caps) {
  const matrix = capsOf(caps, 'capsTierSignals');
  return {
    maxTextureSize: bounded(matrix.maxTextureSize, 2048, 32768),
    maxTextureUnits: bounded(matrix.maxTextureUnits, 8, 64),
  };
}

/** Feed the capability limits into downgrade-only tier resolution. */
export function resolveCapsTier(caps, signals = {}) {
  if (signals === null || typeof signals !== 'object' || Array.isArray(signals)) {
    throw TYPE('resolveCapsTier: signals must be an object');
  }
  const fromCaps = capsTierSignals(caps);
  return resolveTier({ ...signals, ...fromCaps });
}

/** Pick the GPU path, compile mode, anisotropy and compression fallbacks. */
export function capsFallbacks(caps) {
  const matrix = capsOf(caps, 'capsFallbacks');
  const compressed = matrix.compressed !== null && typeof matrix.compressed === 'object'
    ? matrix.compressed
    : {};
  const compressedFormat = compressed.astc ? 'astc'
    : compressed.bptc ? 'bptc'
    : compressed.s3tc ? 's3tc'
    : compressed.etc ? 'etc'
    : compressed.etc1 ? 'etc1'
    : compressed.pvrtc ? 'pvrtc'
    : 'rgba';
  return {
    anisotropy: matrix.anisotropic ? bounded(matrix.maxAnisotropy, 1, 16) : 1,
    particleMode: matrix.float ? 'gpu' : matrix.halfFloat ? 'gpu-half' : 'cpu',
    compileMode: matrix.parallelCompile ? 'parallel' : 'sync',
    compressedFormat,
  };
}

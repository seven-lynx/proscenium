import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  CAP_EXTENSIONS,
  probeCaps,
  capsTierSignals,
  resolveCapsTier,
  capsFallbacks,
} from '../src/caps/index.js';
import * as defaultEntry from '../src/index.js';

const PARAM = {
  MAX_TEXTURE_SIZE: 0x0d33,
  MAX_TEXTURE_UNITS: 0x8872,
  MAX_COMBINED_TEXTURE_UNITS: 0x8b4d,
  MAX_SAMPLES: 0x8d57,
  MAX_ANISOTROPY: 0x84ff,
};

const COMPRESSED = {
  s3tc: false,
  s3tcSrgb: false,
  etc: false,
  etc1: false,
  astc: false,
  bptc: false,
  pvrtc: false,
};

test('probeCaps reads the extension matrix and context limits', () => {
  const names = [
    'EXT_color_buffer_float',
    'EXT_color_buffer_half_float',
    'OES_texture_float_linear',
    'EXT_texture_filter_anisotropic',
    'KHR_parallel_shader_compile',
    'WEBGL_compressed_texture_s3tc',
    'WEBGL_compressed_texture_etc',
    'WEBGL_compressed_texture_astc',
    'EXT_texture_compression_bptc',
  ];
  const gl = {
    getExtension: (name) => (names.includes(name) ? { name } : null),
    getParameter: (code) => ({
      [PARAM.MAX_TEXTURE_SIZE]: 16384,
      [PARAM.MAX_TEXTURE_UNITS]: 32,
      [PARAM.MAX_SAMPLES]: 4,
      [PARAM.MAX_ANISOTROPY]: 8,
    })[code],
  };
  assert.deepEqual(probeCaps(gl), {
    float: true,
    halfFloat: true,
    floatLinear: true,
    anisotropic: true,
    maxAnisotropy: 8,
    parallelCompile: true,
    compressed: {
      s3tc: true,
      s3tcSrgb: false,
      etc: true,
      etc1: false,
      astc: true,
      bptc: true,
      pvrtc: false,
    },
    maxTextureSize: 16384,
    maxTextureUnits: 32,
    maxSamples: 4,
  });
});

test('probeCaps returns conservative defaults for missing, partial and throwing gl', () => {
  const empty = {
    float: false,
    halfFloat: false,
    floatLinear: false,
    anisotropic: false,
    maxAnisotropy: 1,
    parallelCompile: false,
    compressed: { ...COMPRESSED },
    maxTextureSize: 2048,
    maxTextureUnits: 8,
    maxSamples: 0,
  };
  assert.deepEqual(probeCaps(null), empty);
  assert.deepEqual(probeCaps(undefined), empty);
  assert.deepEqual(probeCaps({}), empty);

  const throwing = {
    getExtension(name) {
      if (name === 'EXT_color_buffer_float') throw new Error('lost context');
      return name === 'KHR_parallel_shader_compile' ? { name } : null;
    },
    getParameter() {
      throw new Error('lost context');
    },
  };
  const probed = probeCaps(throwing);
  assert.equal(probed.float, false);
  assert.equal(probed.parallelCompile, true);
  assert.equal(probed.maxTextureSize, 2048);
  assert.equal(probed.maxTextureUnits, 8);
  assert.equal(probed.maxSamples, 0);

  const mapGl = {
    extensions: {
      has: (name) => name === 'EXT_color_buffer_float' || name === 'EXT_color_buffer_half_float',
    },
    getParameter: (code) => (code === PARAM.MAX_TEXTURE_SIZE ? 4096 : undefined),
  };
  const mapped = probeCaps(mapGl);
  assert.equal(mapped.float, true);
  assert.equal(mapped.halfFloat, true);
  assert.equal(mapped.maxTextureSize, 4096);

  const prefixed = {
    getExtension: (name) => (name === 'WEBKIT_EXT_texture_filter_anisotropic' ? {} : null),
  };
  const vendor = probeCaps(prefixed);
  assert.equal(vendor.anisotropic, true);
  assert.equal(vendor.maxAnisotropy, 1);
});

test('probeCaps clamps anisotropy and limit values', () => {
  const gl = {
    getExtension: (name) => (name === 'EXT_texture_filter_anisotropic' ? {} : null),
    getParameter: (code) => ({
      [PARAM.MAX_ANISOTROPY]: 64,
      [PARAM.MAX_TEXTURE_SIZE]: 99999,
      [PARAM.MAX_TEXTURE_UNITS]: 999,
      [PARAM.MAX_SAMPLES]: 99,
    })[code],
  };
  const caps = probeCaps(gl);
  assert.equal(caps.maxAnisotropy, 16);
  assert.equal(caps.maxTextureSize, 32768);
  assert.equal(caps.maxTextureUnits, 64);
  assert.equal(caps.maxSamples, 32);

  const combined = {
    getExtension: () => null,
    getParameter: (code) => (code === PARAM.MAX_COMBINED_TEXTURE_UNITS ? 16 : undefined),
  };
  assert.equal(probeCaps(combined).maxTextureUnits, 16);

  const unsupported = {
    getExtension: () => null,
    getParameter: (code) => (code === PARAM.MAX_ANISOTROPY ? 16 : undefined),
  };
  assert.equal(probeCaps(unsupported).maxAnisotropy, 1);

  const badValues = {
    getExtension: () => null,
    getParameter: () => 'not a number',
  };
  const fallback = probeCaps(badValues);
  assert.equal(fallback.maxTextureSize, 2048);
  assert.equal(fallback.maxTextureUnits, 8);
  assert.equal(fallback.maxSamples, 0);
});

test('capsTierSignals maps context limits with conservative defaults', () => {
  assert.deepEqual(capsTierSignals(probeCaps(null)), { maxTextureSize: 2048, maxTextureUnits: 8 });
  assert.deepEqual(
    capsTierSignals({ maxTextureSize: 8192, maxTextureUnits: 16 }),
    { maxTextureSize: 8192, maxTextureUnits: 16 },
  );
  assert.deepEqual(
    capsTierSignals({ maxTextureSize: 99999, maxTextureUnits: 999 }),
    { maxTextureSize: 32768, maxTextureUnits: 64 },
  );
  assert.deepEqual(
    capsTierSignals({ maxTextureSize: 0, maxTextureUnits: -2 }),
    { maxTextureSize: 2048, maxTextureUnits: 8 },
  );
  assert.deepEqual(capsTierSignals({}), { maxTextureSize: 2048, maxTextureUnits: 8 });
});

test('resolveCapsTier feeds caps limits into downgrade-only tier resolution', () => {
  const highCaps = { maxTextureSize: 8192, maxTextureUnits: 16 };
  const mediumCaps = { maxTextureSize: 2048, maxTextureUnits: 8 };
  const lowCaps = { maxTextureSize: 1024, maxTextureUnits: 4 };
  assert.deepEqual(
    resolveCapsTier(highCaps, { width: 1440, height: 900, dpr: 1.75 }),
    { tier: 'high', quality: 'high', dpr: 1.75 },
  );
  assert.equal(resolveCapsTier(mediumCaps, { width: 1440, height: 900 }).quality, 'medium');
  assert.equal(resolveCapsTier(lowCaps, { width: 1440, height: 900 }).quality, 'low');
  // caps limits override the limits the caller passes in signals
  assert.equal(resolveCapsTier(lowCaps, { maxTextureSize: 8192, maxTextureUnits: 32 }).quality, 'low');
  // downgrade only: a previous low tier never moves up
  assert.equal(resolveCapsTier(highCaps, { previous: { quality: 'low', dpr: 1 } }).quality, 'low');
  // reduced motion and pause still win
  assert.equal(resolveCapsTier(highCaps, { reducedMotion: true }).tier, 'static');
  assert.equal(resolveCapsTier(highCaps, { hidden: true }).tier, 'paused');
  assert.equal(resolveCapsTier(highCaps, { offscreen: true }).tier, 'paused');
  assert.equal(resolveCapsTier(highCaps, { paused: true }).tier, 'paused');
});

test('capsFallbacks chooses GPU paths, compile mode and compression fallbacks', () => {
  assert.deepEqual(capsFallbacks({}), {
    anisotropy: 1,
    particleMode: 'cpu',
    compileMode: 'sync',
    compressedFormat: 'rgba',
  });
  assert.deepEqual(capsFallbacks({
    float: true,
    halfFloat: true,
    parallelCompile: true,
    anisotropic: true,
    maxAnisotropy: 8,
    compressed: { astc: true, bptc: true, s3tc: true, etc: true, etc1: true, pvrtc: true },
  }), {
    anisotropy: 8,
    particleMode: 'gpu',
    compileMode: 'parallel',
    compressedFormat: 'astc',
  });
  assert.equal(capsFallbacks({ halfFloat: true }).particleMode, 'gpu-half');
  assert.equal(capsFallbacks({ compressed: { bptc: true, s3tc: true } }).compressedFormat, 'bptc');
  assert.equal(capsFallbacks({ compressed: { s3tc: true, etc: true } }).compressedFormat, 's3tc');
  assert.equal(capsFallbacks({ compressed: { etc: true, etc1: true } }).compressedFormat, 'etc');
  assert.equal(capsFallbacks({ compressed: { etc1: true, pvrtc: true } }).compressedFormat, 'etc1');
  assert.equal(capsFallbacks({ compressed: { pvrtc: true } }).compressedFormat, 'pvrtc');
  assert.equal(capsFallbacks({ anisotropic: true, maxAnisotropy: 99 }).anisotropy, 16);
  assert.equal(capsFallbacks({ anisotropic: true }).anisotropy, 1);
  assert.equal(capsFallbacks({ compressed: null }).compressedFormat, 'rgba');
});

test('the caps helpers throw TypeError on invalid input', () => {
  for (const bad of [5, 'x', [], true]) {
    assert.throws(() => probeCaps(bad), TypeError);
    assert.throws(() => capsTierSignals(bad), TypeError);
    assert.throws(() => capsFallbacks(bad), TypeError);
    assert.throws(() => resolveCapsTier(bad), TypeError);
  }
  for (const bad of [null, undefined]) {
    assert.throws(() => capsTierSignals(bad), TypeError);
    assert.throws(() => capsFallbacks(bad), TypeError);
    assert.throws(() => resolveCapsTier(bad), TypeError);
  }
  for (const bad of [null, [], 5, 'x']) {
    assert.throws(() => resolveCapsTier(probeCaps(null), bad), TypeError);
  }
  assert.deepEqual(resolveCapsTier(probeCaps(null), undefined), resolveCapsTier(probeCaps(null)));
});

test('the caps module exports its helpers, imports no three and writes no DOM', () => {
  const source = readFileSync(new URL('../src/caps/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(/);
  assert.doesNotMatch(source, /\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material|Renderer|WebGLRenderer)\b/);
  assert.doesNotMatch(source, /setAttribute|removeAttribute|innerHTML|textContent\s*=|appendChild|removeChild|createElement|\.style\b/);
  assert.match(source, /export const CAP_EXTENSIONS = Object\.freeze/);
  assert.match(source, /export function probeCaps/);
  assert.match(source, /export function capsTierSignals/);
  assert.match(source, /export function resolveCapsTier/);
  assert.match(source, /export function capsFallbacks/);
  assert.ok(Object.isFrozen(CAP_EXTENSIONS));
  for (const group of Object.values(CAP_EXTENSIONS)) assert.ok(Object.isFrozen(group));
  assert.equal(defaultEntry.probeCaps, undefined);
  assert.equal(defaultEntry.capsTierSignals, undefined);
  assert.equal(defaultEntry.resolveCapsTier, undefined);
  assert.equal(defaultEntry.capsFallbacks, undefined);
  const entry = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(entry, /caps/);
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import {
  COLOR_SPACES,
  TONE_MAPPINGS,
  colorOf,
  colorSettings,
  colorToHex,
  contrastRatio,
  contrastRow,
  contrastRows,
  exposureDescriptor,
  linearColorToSrgb,
  linearToSrgb,
  mergePalette,
  parseCssColor,
  relativeLuminance,
  resolveColorTier,
  srgbColorToLinear,
  srgbToLinear,
  toneMap,
} from '../src/color/index.js';

const close = (actual, expected, tolerance = 1e-5) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} should be within ${tolerance} of ${expected}`,
  );
};

test('resolveColorTier maps tiers to palette, stop and contrast-pair budgets', () => {
  assert.deepEqual(resolveColorTier(), {
    quality: 'high', maxPalette: 64, maxStops: 16, maxContrastPairs: 64, enabled: true,
  });
  assert.deepEqual(resolveColorTier('medium'), {
    quality: 'medium', maxPalette: 32, maxStops: 12, maxContrastPairs: 32, enabled: true,
  });
  assert.deepEqual(resolveColorTier('low'), {
    quality: 'low', maxPalette: 16, maxStops: 8, maxContrastPairs: 16, enabled: true,
  });
  assert.equal(resolveColorTier('static').quality, 'low');
  assert.equal(resolveColorTier('paused').quality, 'low');
  assert.equal(resolveColorTier('unavailable').quality, 'low');
  assert.equal(resolveColorTier('ultra').quality, 'high');
  assert.equal(resolveColorTier({ quality: 'medium' }).quality, 'medium');
  assert.equal(resolveColorTier({ tier: 'low' }).quality, 'low');
  assert.equal(resolveColorTier(null).quality, 'high');
});

test('colorSettings validates and clamps the color descriptor', () => {
  assert.deepEqual(colorSettings(), {
    space: 'srgb',
    exposure: 0,
    contrast: 1,
    saturation: 1,
    gamma: 1,
    toneMapping: 'aces',
    preserveAlpha: true,
    tokenPrefix: '--',
    strict: false,
  });
  assert.deepEqual(colorSettings({
    space: 'linear',
    exposure: 99,
    contrast: 9,
    saturation: -1,
    gamma: 0.01,
    toneMapping: 'reinhard',
    preserveAlpha: false,
    tokenPrefix: '--c-',
    strict: true,
  }), {
    space: 'linear',
    exposure: 8,
    contrast: 4,
    saturation: 0,
    gamma: 0.1,
    toneMapping: 'reinhard',
    preserveAlpha: false,
    tokenPrefix: '--c-',
    strict: true,
  });
  assert.equal(colorSettings({ exposure: -99 }).exposure, -8);
  assert.equal(colorSettings({ gamma: 99 }).gamma, 4);
  assert.deepEqual(COLOR_SPACES, ['srgb', 'linear']);
  assert.deepEqual(TONE_MAPPINGS, ['linear', 'reinhard', 'aces', 'filmic']);
  assert.ok(Object.isFrozen(COLOR_SPACES));
  assert.ok(Object.isFrozen(TONE_MAPPINGS));
  for (const bad of [null, 5, 'x', []]) {
    assert.throws(() => colorSettings(bad), TypeError);
  }
  assert.throws(() => colorSettings({ space: 'lab' }), TypeError);
  assert.throws(() => colorSettings({ toneMapping: 'none' }), TypeError);
  assert.throws(() => colorSettings({ tokenPrefix: '' }), TypeError);
  for (const key of ['exposure', 'contrast', 'saturation', 'gamma']) {
    for (const bad of ['1', NaN, Infinity, true]) {
      assert.throws(() => colorSettings({ [key]: bad }), TypeError, `${key} rejects ${String(bad)}`);
    }
  }
  for (const key of ['preserveAlpha', 'strict']) {
    assert.throws(() => colorSettings({ [key]: 1 }), TypeError);
  }
});

test('srgbToLinear and linearToSrgb invert each other and clamp to the unit range', () => {
  assert.equal(srgbToLinear(0), 0);
  assert.equal(srgbToLinear(1), 1);
  assert.equal(linearToSrgb(0), 0);
  assert.equal(linearToSrgb(1), 1);
  close(srgbToLinear(0.04045), 0.0031308, 1e-7);
  close(srgbToLinear(0.5), 0.21404114, 1e-7);
  close(linearToSrgb(0.5), 0.7353569, 1e-6);
  close(linearToSrgb(srgbToLinear(0.5)), 0.5, 1e-9);
  for (const value of [0, 0.02, 0.2, 0.45, 0.8, 1]) {
    close(linearToSrgb(srgbToLinear(value)), value, 1e-9);
  }
  assert.equal(srgbToLinear(-1), 0);
  assert.equal(srgbToLinear(2), 1);
  assert.equal(linearToSrgb(-1), 0);
  assert.equal(linearToSrgb(2), 1);
  for (const bad of ['0.5', null, NaN, Infinity]) {
    assert.throws(() => srgbToLinear(bad), TypeError);
    assert.throws(() => linearToSrgb(bad), TypeError);
  }

  const linear = srgbColorToLinear([0.5, 0, 1]);
  assert.equal(linear.length, 3);
  close(linear[0], 0.21404114, 1e-7);
  assert.equal(linear[1], 0);
  assert.equal(linear[2], 1);
  const back = linearColorToSrgb(linear);
  close(back[0], 0.5, 1e-9);
  close(back[1], 0, 1e-9);
  close(back[2], 1, 1e-9);
  for (const bad of [[0.5, 0], [0.5, 0, 1, 0.5], 'x', [0.5, 0, '1']]) {
    assert.throws(() => srgbColorToLinear(bad), TypeError);
    assert.throws(() => linearColorToSrgb(bad), TypeError);
  }
});

test('parseCssColor parses hex, rgb, hsl and transparent strings', () => {
  assert.deepEqual(parseCssColor('#fff'), { r: 255, g: 255, b: 255, a: 1 });
  assert.deepEqual(parseCssColor('#0a1b2c'), { r: 10, g: 27, b: 44, a: 1 });
  const long = parseCssColor('#0a1b2c80');
  assert.equal(long.r, 10);
  assert.equal(long.g, 27);
  assert.equal(long.b, 44);
  close(long.a, 128 / 255, 1e-7);
  const short = parseCssColor('#abcd');
  assert.deepEqual({ r: short.r, g: short.g, b: short.b }, { r: 170, g: 187, b: 204 });
  close(short.a, 221 / 255, 1e-7);
  assert.deepEqual(parseCssColor('rgb(10, 20, 30)'), { r: 10, g: 20, b: 30, a: 1 });
  assert.deepEqual(parseCssColor('rgba(10, 20, 30, 0.5)'), { r: 10, g: 20, b: 30, a: 0.5 });
  assert.deepEqual(parseCssColor('rgb(100%, 0%, 50%)'), { r: 255, g: 0, b: 128, a: 1 });
  assert.deepEqual(parseCssColor('rgb(10, 20, 30, 50%)'), { r: 10, g: 20, b: 30, a: 0.5 });
  assert.deepEqual(parseCssColor('hsl(0, 100%, 50%)'), { r: 255, g: 0, b: 0, a: 1 });
  assert.deepEqual(parseCssColor('hsl(120, 100%, 50%)'), { r: 0, g: 255, b: 0, a: 1 });
  assert.deepEqual(parseCssColor('hsla(240, 100%, 50%, 0.25)'), { r: 0, g: 0, b: 255, a: 0.25 });
  assert.deepEqual(parseCssColor('hsl(60deg, 100%, 50%)'), { r: 255, g: 255, b: 0, a: 1 });
  assert.deepEqual(parseCssColor('hsl(0, 0%, 50%)'), { r: 128, g: 128, b: 128, a: 1 });
  assert.deepEqual(parseCssColor(' TRANSPARENT '), { r: 0, g: 0, b: 0, a: 0 });
  for (const bad of ['', 'red', '#ggg', '#12', 'rgb(1, 2)', 'rgb(1, 2, 3, 4, 5)', 'rgb(a, b, c)', 'hsl(120, 50%)', 5, null]) {
    assert.throws(() => parseCssColor(bad), TypeError, `parseCssColor rejects ${String(bad)}`);
  }
});

test('colorOf normalizes inputs and colorToHex formats them', () => {
  assert.deepEqual(colorOf([10, 20, 30]), { r: 10, g: 20, b: 30, a: 1 });
  assert.deepEqual(colorOf([10, 20, 30, 0.5]), { r: 10, g: 20, b: 30, a: 0.5 });
  assert.deepEqual(colorOf({ r: 300, g: -5, b: 20.4, a: 2 }), { r: 255, g: 0, b: 20, a: 1 });
  assert.deepEqual(colorOf('#0a1b2c'), { r: 10, g: 27, b: 44, a: 1 });
  assert.equal(colorToHex('#0a1b2c'), '#0a1b2c');
  assert.equal(colorToHex([10, 27, 44]), '#0a1b2c');
  assert.equal(colorToHex([10, 27, 44, 0.5]), '#0a1b2c80');
  assert.equal(colorToHex([255, 255, 255, 1]), '#ffffff');
  for (const bad of [null, 5, [1, 2], [1, 2, '3'], { r: 1, g: 2 }, { r: '1', g: 2, b: 3 }, 'nope']) {
    assert.throws(() => colorOf(bad), TypeError, `colorOf rejects ${String(bad)}`);
  }
});

test('mergePalette merges CSS tokens over defaults and records sources', () => {
  const defaults = { bg: '#000000', fg: '#111111', muted: '#222222' };
  const tokens = {
    '--bg': '#0a1b2c',
    '--fg': 'rgb(255, 255, 255)',
    '--muted': 'not-a-color',
    '--accent': 'hsl(120, 100%, 50%)',
    'no-prefix': '#123456',
  };
  const merged = mergePalette(tokens, { defaults });
  assert.deepEqual(Object.keys(merged.palette), ['bg', 'fg', 'muted', 'accent']);
  assert.deepEqual(merged.palette.bg, {
    r: 10, g: 27, b: 44, a: 1, hex: '#0a1b2c', source: 'token',
  });
  assert.deepEqual(merged.palette.fg, {
    r: 255, g: 255, b: 255, a: 1, hex: '#ffffff', source: 'token',
  });
  assert.deepEqual(merged.palette.muted, {
    r: 34, g: 34, b: 34, a: 1, hex: '#222222', source: 'default',
  });
  assert.deepEqual(merged.palette.accent, {
    r: 0, g: 255, b: 0, a: 1, hex: '#00ff00', source: 'token',
  });
  assert.deepEqual(merged.used, ['bg', 'fg', 'accent']);
  assert.deepEqual(merged.missing, []);
  assert.deepEqual(merged.invalid, ['muted']);
  assert.equal(merged.count, 4);

  assert.throws(() => mergePalette(tokens, { defaults, strict: true }), TypeError);

  const prefixed = mergePalette({ '--c-bg': '#ffffff' }, { prefix: '--c-', defaults: { bg: '#000000' } });
  assert.equal(prefixed.palette.bg.hex, '#ffffff');
  assert.equal(prefixed.palette.bg.source, 'token');

  const missingOnly = mergePalette({}, { defaults: { bg: '#000000' } });
  assert.deepEqual(missingOnly.missing, ['bg']);
  assert.deepEqual(missingOnly.used, []);
  assert.equal(missingOnly.palette.bg.source, 'default');

  const tooMany = {};
  for (let index = 0; index < 17; index += 1) tooMany[`--c${index}`] = '#ffffff';
  assert.throws(() => mergePalette(tooMany, { tier: 'low' }), RangeError);
  assert.equal(mergePalette(tooMany, { tier: 'medium' }).count, 17);

  for (const bad of [null, 5, 'x', []]) {
    assert.throws(() => mergePalette(bad), TypeError);
    assert.throws(() => mergePalette({}, { defaults: bad }), TypeError);
  }
  assert.throws(() => mergePalette({}, { prefix: '' }), TypeError);
  assert.throws(() => mergePalette({}, { strict: 1 }), TypeError);
  assert.throws(() => mergePalette({}, null), TypeError);
  assert.throws(() => mergePalette({}, { defaults: { bg: 'nope' } }), TypeError);
});

test('exposureDescriptor returns the validated exposure and tone-mapping descriptor', () => {
  assert.deepEqual(exposureDescriptor(), {
    space: 'srgb',
    exposure: 0,
    contrast: 1,
    saturation: 1,
    gamma: 1,
    toneMapping: 'aces',
    exposureScale: 1,
  });
  assert.deepEqual(exposureDescriptor({ exposure: 1, space: 'linear', toneMapping: 'reinhard' }), {
    space: 'linear',
    exposure: 1,
    contrast: 1,
    saturation: 1,
    gamma: 1,
    toneMapping: 'reinhard',
    exposureScale: 2,
  });
  assert.equal(exposureDescriptor({ exposure: -1 }).exposureScale, 0.5);
  assert.throws(() => exposureDescriptor(null), TypeError);
});

test('toneMap applies exposure, contrast, saturation, gamma and the tone curves', () => {
  const flat = {
    space: 'linear', toneMapping: 'linear', exposure: 0, contrast: 1, saturation: 1, gamma: 1,
  };
  const direct = toneMap([0.5, 0.25, 0.75], flat);
  const expected = linearColorToSrgb([0.5, 0.25, 0.75]);
  for (let index = 0; index < 3; index += 1) close(direct[index], expected[index], 1e-9);

  const srgb = toneMap([0.5, 0.5, 0.5], { ...flat, space: 'srgb' });
  for (const entry of srgb) close(entry, 0.5, 1e-9);

  const brighter = toneMap([0.2, 0.2, 0.2], { ...flat, exposure: 1 });
  const base = toneMap([0.2, 0.2, 0.2], flat);
  assert.ok(brighter[0] > base[0]);
  close(brighter[0], linearToSrgb(0.4), 1e-9);

  const noContrast = toneMap([0.2, 0.8, 0.4], { ...flat, contrast: 0 });
  for (const entry of noContrast) close(entry, linearToSrgb(0.5), 1e-9);

  const gray = toneMap([1, 0, 0], { ...flat, saturation: 0 });
  close(gray[0], gray[1], 1e-9);
  close(gray[1], gray[2], 1e-9);
  close(gray[0], linearToSrgb(0.2126), 1e-9);

  const gamma = toneMap([0.25, 0.25, 0.25], { ...flat, gamma: 2 });
  for (const entry of gamma) close(entry, linearToSrgb(0.5), 1e-9);

  const bright = [4, 4, 4];
  const linear = toneMap(bright, { ...flat, toneMapping: 'linear' });
  const reinhard = toneMap(bright, { ...flat, toneMapping: 'reinhard' });
  const aces = toneMap(bright, { ...flat, toneMapping: 'aces' });
  const filmic = toneMap(bright, { ...flat, toneMapping: 'filmic' });
  for (const entry of linear) close(entry, 1, 1e-9);
  for (const entry of reinhard) close(entry, linearToSrgb(0.8), 1e-9);
  for (const entries of [aces, filmic]) {
    for (const entry of entries) {
      assert.ok(Number.isFinite(entry) && entry >= 0 && entry <= 1, `tone value ${entry} stays in range`);
    }
  }
  assert.ok(aces[0] > reinhard[0]);
  assert.ok(filmic[0] > 0 && filmic[0] < 1);
  const filmicLow = toneMap([0, 0, 0], { ...flat, toneMapping: 'filmic' });
  close(filmicLow[0], 0, 1e-9);
  const filmicHigh = toneMap([1, 1, 1], { ...flat, toneMapping: 'filmic' });
  assert.ok(filmicHigh[0] > filmicLow[0]);

  for (const bad of [[1, 2], ['a', 0, 0], null, 'x', [0, 0, NaN]]) {
    assert.throws(() => toneMap(bad, flat), TypeError);
  }
  assert.throws(() => toneMap([0, 0, 0], null), TypeError);
});

test('relativeLuminance and contrastRatio match WCAG values', () => {
  assert.equal(relativeLuminance('#000000'), 0);
  assert.equal(relativeLuminance('#ffffff'), 1);
  close(relativeLuminance('#808080'), 0.2158605, 1e-5);
  close(relativeLuminance([128, 128, 128]), 0.2158605, 1e-5);
  assert.equal(contrastRatio('#000000', '#ffffff'), 21);
  assert.equal(contrastRatio('#ffffff', '#000000'), 21);
  assert.equal(contrastRatio('#123456', '#123456'), 1);
  close(contrastRatio('#777777', '#ffffff'), 4.478089, 1e-5);
  for (const bad of [null, 'nope', [1, 2]]) {
    assert.throws(() => relativeLuminance(bad), TypeError);
    assert.throws(() => contrastRatio(bad, '#ffffff'), TypeError);
    assert.throws(() => contrastRatio('#ffffff', bad), TypeError);
  }
});

test('contrastRow reports deterministic AA and AAA rows for large and normal text', () => {
  const strong = contrastRow('#ffffff', '#000000', { label: 'hero-title' });
  assert.equal(strong.foreground, '#ffffff');
  assert.equal(strong.background, '#000000');
  assert.equal(strong.ratio, 21);
  assert.equal(strong.required, 4.5);
  assert.equal(strong.level, 'aa');
  assert.equal(strong.largeText, false);
  assert.equal(strong.pass, true);
  assert.equal(strong.row, 'contrast hero-title 21.00:1 aa normal pass');
  assert.deepEqual(contrastRow('#ffffff', '#000000', { label: 'hero-title' }), strong);

  const muted = contrastRow('#777777', '#ffffff', { label: 'muted' });
  assert.equal(muted.pass, false);
  assert.equal(muted.required, 4.5);
  assert.equal(muted.row, 'contrast muted 4.48:1 aa normal fail');
  const mutedLarge = contrastRow('#777777', '#ffffff', { label: 'muted', largeText: true });
  assert.equal(mutedLarge.required, 3);
  assert.equal(mutedLarge.pass, true);
  assert.equal(mutedLarge.row, 'contrast muted 4.48:1 aa large pass');

  const aaaNormal = contrastRow('#000000', '#ffffff', { label: 'body', level: 'aaa' });
  assert.equal(aaaNormal.required, 7);
  assert.equal(aaaNormal.pass, true);
  assert.equal(aaaNormal.row, 'contrast body 21.00:1 aaa normal pass');
  const aaaLarge = contrastRow('#767676', '#ffffff', { label: 'note', level: 'aaa', largeText: true });
  assert.equal(aaaLarge.required, 4.5);
  assert.equal(aaaLarge.pass, true);
  assert.equal(aaaLarge.row, 'contrast note 4.54:1 aaa large pass');

  assert.equal(contrastRow('#ffffff', '#000000').label, 'contrast');
  for (const bad of [null, 5, []]) {
    assert.throws(() => contrastRow('#fff', '#000', bad), TypeError);
  }
  assert.throws(() => contrastRow('#fff', '#000', { level: 'a' }), TypeError);
  assert.throws(() => contrastRow('#fff', '#000', { label: '' }), TypeError);
  assert.throws(() => contrastRow('#fff', '#000', { largeText: 'yes' }), TypeError);
  assert.throws(() => contrastRow('nope', '#000'), TypeError);
});

test('contrastRows builds rows for pairs and caps them at the tier budget', () => {
  const pairs = [
    { label: 'hero', foreground: '#ffffff', background: '#000000' },
    { label: 'muted', foreground: '#777777', background: '#ffffff', largeText: true },
    { label: 'aaa', foreground: '#000000', background: '#ffffff', level: 'aaa' },
    ['#ffffff', '#000000', 'array-pair'],
    ['#777777', '#ffffff', 'array-large', { largeText: true }],
  ];
  const rows = contrastRows(pairs);
  assert.equal(rows.length, 5);
  assert.equal(rows[0].row, 'contrast hero 21.00:1 aa normal pass');
  assert.equal(rows[1].pass, true);
  assert.equal(rows[2].level, 'aaa');
  assert.equal(rows[3].label, 'array-pair');
  assert.equal(rows[3].pass, true);
  assert.equal(rows[4].label, 'array-large');
  assert.equal(rows[4].pass, true);

  const withDefaults = contrastRows([{ foreground: '#000000', background: '#ffffff' }], { level: 'aaa' });
  assert.equal(withDefaults[0].level, 'aaa');
  assert.equal(withDefaults[0].required, 7);
  assert.equal(contrastRows([], {}).length, 0);

  const many = Array.from({ length: 17 }, () => ['#000000', '#ffffff']);
  assert.throws(() => contrastRows(many, { tier: 'low' }), RangeError);
  assert.equal(contrastRows(many, { tier: 'medium' }).length, 17);

  for (const bad of [null, 5, 'x', {}]) {
    assert.throws(() => contrastRows(bad), TypeError);
  }
  assert.throws(() => contrastRows([null]), TypeError);
  assert.throws(() => contrastRows([['#fff']]), TypeError);
  assert.throws(() => contrastRows([['#fff', '#000', 'x', null]]), TypeError);
  assert.throws(() => contrastRows([{ foreground: '#fff' }]), TypeError);
  assert.throws(() => contrastRows([], null), TypeError);
});

test('the color module exports its helpers, imports no three and writes no DOM', () => {
  const source = readFileSync(new URL('../src/color/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(/);
  assert.doesNotMatch(source, /\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material|Renderer|WebGLRenderer)\b/);
  assert.doesNotMatch(source, /setAttribute|removeAttribute|innerHTML|textContent\s*=|appendChild|removeChild|createElement|\.style\b|document\.|window\./);
  assert.match(source, /export const COLOR_SPACES = Object\.freeze/);
  assert.match(source, /export const TONE_MAPPINGS = Object\.freeze/);
  const names = [
    'resolveColorTier', 'colorSettings', 'srgbToLinear', 'linearToSrgb', 'srgbColorToLinear',
    'linearColorToSrgb', 'parseCssColor', 'colorOf', 'colorToHex', 'mergePalette',
    'exposureDescriptor', 'toneMap', 'relativeLuminance', 'contrastRatio', 'contrastRow', 'contrastRows',
  ];
  for (const name of names) {
    assert.equal(defaultEntry[name], undefined, `${name} stays off the default import`);
  }
  const entry = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(entry, /color/);
});

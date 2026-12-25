import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import * as defaultEntry from '../src/index.js';
import {
  TEXT_GLSL,
  TEXT_GLSL_SHA256,
  layoutText,
  mirrorText,
  msdfSnippet,
  parseAtlas,
  resolveTextTier,
  textFallback,
} from '../src/text/index.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEXT_FILE = /\.(md|js|mjs|json|yml|yaml|svg|html|css|txt)$/i;

function tracked() {
  const run = spawnSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'buffer' });
  assert.equal(run.status, 0, 'git ls-files succeeds');
  return run.stdout.toString('utf8').split('\0').filter(Boolean);
}

test('tracked text files carry no UTF-8 byte-order mark', () => {
  const files = tracked().filter((file) => TEXT_FILE.test(file));
  assert.ok(files.length > 0, 'the tracked tree has text files to scan');
  const offenders = [];
  for (const file of files) {
    const bytes = readFileSync(path.join(root, file));
    if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
      offenders.push(file);
    }
  }
  assert.deepEqual(offenders, [], `tracked text files must not start with a UTF-8 BOM: ${offenders.join(', ')}`);
});

const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} should be within ${tolerance} of ${expected}`,
  );
};

const ATLAS = {
  atlas: {
    type: 'msdf',
    distanceRange: 4,
    size: 32,
    width: 256,
    height: 128,
    yOrigin: 'bottom',
  },
  metrics: {
    emSize: 32,
    lineHeight: 40,
    ascender: 24,
    descender: -8,
    underlineY: -2,
    underlineThickness: 2,
  },
  glyphs: [
    { unicode: 32, advance: 16 },
    {
      unicode: 65,
      advance: 24,
      planeBounds: { left: 2, top: 24, right: 22, bottom: 0 },
      atlasBounds: { left: 10, top: 20, right: 50, bottom: 68 },
    },
    {
      unicode: 66,
      advance: 24,
      planeBounds: { left: 1, top: 24, right: 21, bottom: 0 },
      atlasBounds: { left: 60, top: 20, right: 100, bottom: 68 },
    },
    {
      unicode: 73,
      advance: 10,
      planeBounds: { left: 2, top: 24, right: 8, bottom: 0 },
      atlasBounds: { left: 110, top: 20, right: 122, bottom: 68 },
    },
  ],
  kerning: [
    { unicode1: 65, unicode2: 66, advance: -4 },
  ],
};

const cloneAtlas = () => JSON.parse(JSON.stringify(ATLAS));
const cloneJson = (value) => JSON.parse(JSON.stringify(value));

test('resolveTextTier maps tiers to glyph budgets', () => {
  assert.deepEqual(resolveTextTier(), {
    quality: 'high',
    maxGlyphs: 4096,
    enabled: true,
  });
  assert.deepEqual(resolveTextTier('medium'), {
    quality: 'medium',
    maxGlyphs: 1536,
    enabled: true,
  });
  assert.deepEqual(resolveTextTier('low'), {
    quality: 'low',
    maxGlyphs: 512,
    enabled: true,
  });
  assert.equal(resolveTextTier({ tier: 'medium' }).maxGlyphs, 1536);
  assert.equal(resolveTextTier({ quality: 'low' }).maxGlyphs, 512);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveTextTier(tier).quality, 'low');
    assert.equal(resolveTextTier(tier).maxGlyphs, 512);
  }
  assert.equal(resolveTextTier('unknown').quality, 'high');
  assert.equal(resolveTextTier(5).quality, 'high');
  assert.notEqual(resolveTextTier('high'), resolveTextTier('high'));
});

test('parseAtlas validates and normalizes an msdf-atlas-gen JSON atlas', () => {
  const parsed = parseAtlas(ATLAS);
  assert.deepEqual(parsed, {
    atlas: {
      type: 'msdf',
      distanceRange: 4,
      size: 32,
      width: 256,
      height: 128,
      yOrigin: 'bottom',
    },
    metrics: {
      emSize: 32,
      lineHeight: 40,
      ascender: 24,
      descender: -8,
      underlineY: -2,
      underlineThickness: 2,
    },
    glyphs: [
      { unicode: 32, advance: 16 },
      {
        unicode: 65,
        advance: 24,
        planeBounds: { left: 2, top: 24, right: 22, bottom: 0 },
        atlasBounds: { left: 10, top: 20, right: 50, bottom: 68 },
      },
      {
        unicode: 66,
        advance: 24,
        planeBounds: { left: 1, top: 24, right: 21, bottom: 0 },
        atlasBounds: { left: 60, top: 20, right: 100, bottom: 68 },
      },
      {
        unicode: 73,
        advance: 10,
        planeBounds: { left: 2, top: 24, right: 8, bottom: 0 },
        atlasBounds: { left: 110, top: 20, right: 122, bottom: 68 },
      },
    ],
    kerning: [{ unicode1: 65, unicode2: 66, advance: -4 }],
  });
  assert.deepEqual(parseAtlas(parsed), parsed);

  const minimal = {
    atlas: { width: 64, height: 64, distanceRange: 2 },
    metrics: { emSize: 16, lineHeight: 20, ascender: 12, descender: -4 },
    glyphs: [{ unicode: 63, advance: 8 }],
  };
  assert.deepEqual(parseAtlas(minimal), {
    atlas: {
      type: 'msdf',
      distanceRange: 2,
      size: 16,
      width: 64,
      height: 64,
      yOrigin: 'bottom',
    },
    metrics: {
      emSize: 16,
      lineHeight: 20,
      ascender: 12,
      descender: -4,
      underlineY: 0,
      underlineThickness: 0,
    },
    glyphs: [{ unicode: 63, advance: 8 }],
    kerning: [],
  });

  const copy = parseAtlas(ATLAS);
  copy.glyphs[1].advance = 999;
  copy.glyphs[1].planeBounds.left = 999;
  assert.deepEqual(ATLAS.glyphs[1].advance, 24);
  assert.equal(ATLAS.glyphs[1].planeBounds.left, 2);
});

test('parseAtlas throws TypeError on invalid atlas, metrics, glyph, bounds and kerning', () => {
  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => parseAtlas(bad), TypeError);
  }

  const cases = [];
  const add = (mutate) => {
    const value = cloneAtlas();
    mutate(value);
    cases.push(value);
  };
  add((a) => { delete a.atlas; });
  add((a) => { a.atlas = null; });
  add((a) => { a.atlas = []; });
  add((a) => { delete a.atlas.width; });
  add((a) => { a.atlas.width = 0; });
  add((a) => { a.atlas.width = -1; });
  add((a) => { a.atlas.width = 256.5; });
  add((a) => { a.atlas.width = '256'; });
  add((a) => { delete a.atlas.height; });
  add((a) => { a.atlas.height = 0; });
  add((a) => { a.atlas.height = -1; });
  add((a) => { a.atlas.distanceRange = 0; });
  add((a) => { a.atlas.distanceRange = -1; });
  add((a) => { a.atlas.distanceRange = '4'; });
  add((a) => { a.atlas.size = 0; });
  add((a) => { a.atlas.type = ''; });
  add((a) => { a.atlas.type = 5; });
  add((a) => { a.atlas.yOrigin = ''; });
  add((a) => { a.atlas.yOrigin = 5; });
  add((a) => { delete a.metrics; });
  add((a) => { a.metrics = []; });
  add((a) => { a.metrics.emSize = 0; });
  add((a) => { a.metrics.emSize = -1; });
  add((a) => { a.metrics.lineHeight = 0; });
  add((a) => { a.metrics.ascender = 'x'; });
  add((a) => { a.metrics.descender = Number.NaN; });
  add((a) => { a.metrics.ascender = -8; a.metrics.descender = -8; });
  add((a) => { a.metrics.underlineY = 'x'; });
  add((a) => { a.metrics.underlineThickness = -1; });
  add((a) => { delete a.glyphs; });
  add((a) => { a.glyphs = {}; });
  add((a) => { a.glyphs = []; });
  add((a) => { a.glyphs[1] = null; });
  add((a) => { a.glyphs[1] = []; });
  add((a) => { a.glyphs[1].unicode = -1; });
  add((a) => { a.glyphs[1].unicode = 65.5; });
  add((a) => { a.glyphs[1].unicode = '65'; });
  add((a) => { delete a.glyphs[1].unicode; });
  add((a) => { a.glyphs[2].unicode = 65; });
  add((a) => { a.glyphs[1].advance = -1; });
  add((a) => { a.glyphs[1].advance = 'x'; });
  add((a) => { delete a.glyphs[1].advance; });
  add((a) => { delete a.glyphs[1].atlasBounds; });
  add((a) => { delete a.glyphs[1].planeBounds; });
  add((a) => { a.glyphs[1].planeBounds = null; });
  add((a) => { delete a.glyphs[1].planeBounds.top; });
  add((a) => { a.glyphs[1].planeBounds.left = 'x'; });
  add((a) => { a.glyphs[1].planeBounds.right = 1; });
  add((a) => { a.glyphs[1].planeBounds.top = -1; a.glyphs[1].planeBounds.bottom = 0; });
  add((a) => { a.glyphs[1].atlasBounds = null; });
  add((a) => { delete a.glyphs[1].atlasBounds.bottom; });
  add((a) => { a.glyphs[1].atlasBounds.right = 1; });
  add((a) => { a.glyphs[1].atlasBounds.bottom = 10; a.glyphs[1].atlasBounds.top = 20; });
  add((a) => { a.glyphs[1].atlasBounds.left = -1; });
  add((a) => { a.glyphs[1].atlasBounds.top = -1; });
  add((a) => { a.glyphs[1].atlasBounds.right = 257; });
  add((a) => { a.glyphs[1].atlasBounds.bottom = 129; });
  add((a) => { delete a.kerning; a.kerning = {}; });
  add((a) => { a.kerning = [null]; });
  add((a) => { a.kerning[0].unicode1 = -1; });
  add((a) => { a.kerning[0].unicode2 = 1.5; });
  add((a) => { a.kerning[0].advance = 'x'; });
  add((a) => { a.kerning.push({ unicode1: 65, unicode2: 66, advance: 2 }); });

  for (const [index, value] of cases.entries()) {
    assert.throws(() => parseAtlas(value), TypeError, `invalid atlas case ${index} throws`);
  }
});

test('layoutText lays out deterministic kerning, spacing and pixel-space quads', () => {
  const layout = layoutText(ATLAS, 'AB', { size: 32 });
  assert.deepEqual(layout, layoutText(ATLAS, 'AB', { size: 32 }));
  assert.equal(layout.text, 'AB');
  assert.equal(layout.tier, 'high');
  assert.equal(layout.maxGlyphs, 4096);
  assert.equal(layout.size, 32);
  assert.equal(layout.scale, 1);
  assert.equal(layout.align, 'left');
  assert.equal(layout.maxWidth, null);
  assert.equal(layout.letterSpacing, 0);
  assert.equal(layout.lineHeight, 40);
  assert.equal(layout.lineCount, 1);
  assert.equal(layout.width, 44);
  assert.equal(layout.height, 40);
  assert.equal(layout.count, 2);
  assert.equal(layout.missing, 0);
  assert.equal(layout.truncated, false);
  assert.equal(layout.capped, false);
  assert.deepEqual(layout.lines, [{ index: 0, start: 0, end: 2, width: 44 }]);
  assert.deepEqual(layout.glyphs, [
    {
      char: 'A',
      x: 2,
      y: 0,
      w: 20,
      h: 24,
      u0: 10 / 256,
      v0: 1 - 68 / 128,
      u1: 50 / 256,
      v1: 1 - 20 / 128,
    },
    {
      char: 'B',
      x: 21,
      y: 0,
      w: 20,
      h: 24,
      u0: 60 / 256,
      v0: 1 - 68 / 128,
      u1: 100 / 256,
      v1: 1 - 20 / 128,
    },
  ]);

  const noKern = layoutText(ATLAS, 'AI', { size: 32 });
  assert.equal(noKern.width, 34);
  assert.equal(noKern.glyphs[1].x, 26);
  assert.equal(noKern.glyphs[1].w, 6);

  const spaced = layoutText(ATLAS, 'AB', { size: 32, letterSpacing: 2 });
  assert.equal(spaced.width, 46);
  assert.equal(spaced.letterSpacing, 2);
  assert.equal(spaced.glyphs[0].x, 2);
  assert.equal(spaced.glyphs[1].x, 23);

  const small = layoutText(ATLAS, 'A', { size: 16 });
  assert.equal(small.scale, 0.5);
  assert.equal(small.lineHeight, 20);
  assert.equal(small.width, 12);
  assert.equal(small.height, 20);
  assert.deepEqual(small.glyphs[0], {
    char: 'A',
    x: 1,
    y: 0,
    w: 10,
    h: 12,
    u0: 10 / 256,
    v0: 1 - 68 / 128,
    u1: 50 / 256,
    v1: 1 - 20 / 128,
  });

  assert.deepEqual(cloneJson(ATLAS), cloneAtlas());
});

test('layoutText wraps at maxWidth, aligns lines and spaces text without quads', () => {
  const wrapped = layoutText(ATLAS, 'AA AA', { size: 32, maxWidth: 70 });
  assert.equal(wrapped.lineCount, 2);
  assert.equal(wrapped.height, 80);
  assert.equal(wrapped.width, 48);
  assert.deepEqual(wrapped.lines, [
    { index: 0, start: 0, end: 2, width: 48 },
    { index: 1, start: 2, end: 4, width: 48 },
  ]);
  assert.deepEqual(wrapped.glyphs.map((glyph) => [glyph.char, glyph.x, glyph.y]), [
    ['A', 2, 0],
    ['A', 26, 0],
    ['A', 2, -40],
    ['A', 26, -40],
  ]);

  const uneven = layoutText(ATLAS, 'A AA', { size: 32, maxWidth: 70 });
  assert.deepEqual(uneven.lines, [
    { index: 0, start: 0, end: 1, width: 24 },
    { index: 1, start: 1, end: 3, width: 48 },
  ]);
  assert.equal(uneven.glyphs[0].x, 2);
  assert.equal(uneven.glyphs[1].x, 2);
  assert.equal(uneven.glyphs[1].y, -40);
  assert.equal(uneven.glyphs[2].x, 26);

  const hard = layoutText(ATLAS, 'AAA', { size: 32, maxWidth: 30 });
  assert.equal(hard.lineCount, 3);
  assert.deepEqual(hard.glyphs.map((glyph) => glyph.y), [0, -40, -80]);

  const centered = layoutText(ATLAS, 'AB', { size: 32, maxWidth: 100, align: 'center' });
  assert.equal(centered.width, 44);
  assert.equal(centered.glyphs[0].x, 30);
  assert.equal(centered.glyphs[1].x, 49);

  const right = layoutText(ATLAS, 'AB', { size: 32, maxWidth: 100, align: 'right' });
  assert.equal(right.glyphs[0].x, 58);
  assert.equal(right.glyphs[1].x, 77);

  const spaced = layoutText(ATLAS, 'A A', { size: 32 });
  assert.equal(spaced.lineCount, 1);
  assert.equal(spaced.width, 64);
  assert.equal(spaced.glyphs.length, 2);
  assert.deepEqual(spaced.glyphs.map((glyph) => glyph.x), [2, 42]);

  const missing = layoutText(ATLAS, 'AZ', { size: 32 });
  assert.equal(missing.glyphs.length, 1);
  assert.equal(missing.missing, 1);

  const multiline = layoutText(ATLAS, 'A\n\nA', { size: 32, lineHeight: 1.5 });
  assert.equal(multiline.lineHeight, 60);
  assert.equal(multiline.lineCount, 3);
  assert.equal(multiline.height, 180);
  assert.deepEqual(multiline.glyphs.map((glyph) => glyph.y), [0, -120]);
  assert.equal(layoutText(ATLAS, '', { size: 32 }).glyphs.length, 0);
  assert.equal(layoutText(ATLAS, 'A\r\nB', { size: 32 }).lineCount, 2);
});

test('layoutText truncates quads at the tier glyph cap', () => {
  const low = layoutText(ATLAS, 'A'.repeat(520), { size: 32, tier: 'low' });
  assert.equal(low.tier, 'low');
  assert.equal(low.maxGlyphs, 512);
  assert.equal(low.count, 512);
  assert.equal(low.glyphs.length, 512);
  assert.equal(low.truncated, true);
  assert.equal(low.capped, true);
  assert.equal(low.width, 520 * 24);
  assert.equal(low.lines[0].end, 512);

  const exact = layoutText(ATLAS, 'A'.repeat(512), { size: 32, tier: 'low' });
  assert.equal(exact.glyphs.length, 512);
  assert.equal(exact.truncated, false);
  assert.equal(exact.capped, false);

  const medium = layoutText(ATLAS, 'A'.repeat(1600), { size: 32, tier: 'medium' });
  assert.equal(medium.maxGlyphs, 1536);
  assert.equal(medium.glyphs.length, 1536);
  assert.equal(medium.truncated, true);

  const high = layoutText(ATLAS, 'A'.repeat(4100), { size: 32 });
  assert.equal(high.maxGlyphs, 4096);
  assert.equal(high.glyphs.length, 4096);
  assert.equal(high.truncated, true);
});

test('layoutText throws TypeError on invalid text or options', () => {
  for (const bad of [null, 3, [], {}, undefined]) {
    assert.throws(() => layoutText(ATLAS, bad), TypeError);
  }
  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => layoutText(ATLAS, 'A', bad), TypeError);
  }
  assert.throws(() => layoutText(ATLAS, 'A', { size: 0 }), TypeError);
  assert.throws(() => layoutText(ATLAS, 'A', { size: -1 }), TypeError);
  assert.throws(() => layoutText(ATLAS, 'A', { size: '32' }), TypeError);
  assert.throws(() => layoutText(ATLAS, 'A', { size: Number.NaN }), TypeError);
  assert.throws(() => layoutText(ATLAS, 'A', { maxWidth: 0 }), TypeError);
  assert.throws(() => layoutText(ATLAS, 'A', { maxWidth: -5 }), TypeError);
  assert.throws(() => layoutText(ATLAS, 'A', { maxWidth: 'x' }), TypeError);
  assert.throws(() => layoutText(ATLAS, 'A', { align: 'justify' }), TypeError);
  assert.throws(() => layoutText(ATLAS, 'A', { align: 5 }), TypeError);
  assert.throws(() => layoutText(ATLAS, 'A', { lineHeight: 0 }), TypeError);
  assert.throws(() => layoutText(ATLAS, 'A', { lineHeight: 'x' }), TypeError);
  assert.throws(() => layoutText(ATLAS, 'A', { letterSpacing: 'x' }), TypeError);
  assert.throws(() => layoutText(ATLAS, 'A', { letterSpacing: Number.NaN }), TypeError);
  assert.equal(layoutText(ATLAS, 'A', { tier: 5 }).tier, 'high');
  assert.throws(() => layoutText(null, 'A'), TypeError);
});

test('mirrorText keeps the DOM text real and sets aria-hidden pointer flags', () => {
  const mirror = mirrorText(ATLAS, 'AB', { size: 32 });
  const layout = layoutText(ATLAS, 'AB', { size: 32 });
  const { ariaHidden, pointerEvents, domTextKept, ...rest } = mirror;
  assert.equal(ariaHidden, true);
  assert.equal(pointerEvents, 'none');
  assert.equal(domTextKept, true);
  assert.deepEqual(rest, layout);
  assert.equal(mirror.domTextKept, true);
  assert.deepEqual(mirrorText(ATLAS, 'AB', { size: 32 }), mirror);
  assert.throws(() => mirrorText(ATLAS, 5), TypeError);
  assert.throws(() => mirrorText(null, 'A'), TypeError);
});

test('textFallback returns dom, mirror or static-mirror across tiers and reduced motion', () => {
  assert.equal(textFallback(), 'mirror');
  assert.equal(textFallback('high', false), 'mirror');
  assert.equal(textFallback('medium', false), 'mirror');
  assert.equal(textFallback('high', true), 'static-mirror');
  assert.equal(textFallback('medium', true), 'static-mirror');
  assert.equal(textFallback('low', false), 'dom');
  assert.equal(textFallback('low', true), 'dom');
  assert.equal(textFallback('static', false), 'dom');
  assert.equal(textFallback('paused', true), 'dom');
  assert.equal(textFallback('unavailable'), 'dom');
  assert.equal(textFallback('unknown', true), 'static-mirror');
  assert.equal(textFallback({ quality: 'medium' }, true), 'static-mirror');
  assert.equal(textFallback({ tier: 'low' }), 'dom');
  for (const bad of ['yes', 1, 0, null, {}]) {
    assert.throws(() => textFallback('high', bad), TypeError);
  }
});

test('msdfSnippet returns tier defines, uniforms, update and a pinned MIT hash', () => {
  const snippet = msdfSnippet();
  assert.equal(snippet.name, 'text');
  assert.equal(snippet.fragment, TEXT_GLSL);
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.maxGlyphs, 4096);
  assert.equal(snippet.size, 32);
  assert.equal(snippet.distanceRange, 4);
  assert.equal(snippet.atlasWidth, 512);
  assert.equal(snippet.atlasHeight, 512);
  assert.equal(snippet.opacity, 1);
  assert.equal(snippet.reducedMotion, false);
  assert.equal(snippet.enabled, true);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, TEXT_GLSL_SHA256);
  assert.deepEqual(snippet.defines, {
    TEXT_MAX_GLYPHS: 4096,
    TEXT_DISTANCE_RANGE: 4,
    TEXT_ATLAS_WIDTH: 512,
    TEXT_ATLAS_HEIGHT: 512,
    TEXT_FONT_SIZE: 32,
  });
  assert.deepEqual(snippet.uniforms.uAtlas, { value: null });
  assert.deepEqual(snippet.uniforms.uOpacity, { value: 1 });
  assert.deepEqual(snippet.uniforms.uReducedMotion, { value: 0 });

  const positioned = msdfSnippet({
    tier: 'low',
    reducedMotion: true,
    size: 16.5,
    distanceRange: 6,
    atlasWidth: 256,
    atlasHeight: 128,
    opacity: 2,
  });
  assert.equal(positioned.tier, 'low');
  assert.equal(positioned.maxGlyphs, 512);
  assert.equal(positioned.defines.TEXT_MAX_GLYPHS, 512);
  assert.equal(positioned.defines.TEXT_DISTANCE_RANGE, 6);
  assert.equal(positioned.defines.TEXT_ATLAS_WIDTH, 256);
  assert.equal(positioned.defines.TEXT_ATLAS_HEIGHT, 128);
  assert.equal(positioned.defines.TEXT_FONT_SIZE, 16.5);
  assert.deepEqual(positioned.uniforms.uOpacity, { value: 1 });
  assert.deepEqual(positioned.uniforms.uReducedMotion, { value: 1 });
  assert.equal(msdfSnippet({ opacity: -2 }).uniforms.uOpacity.value, 0);

  const updated = msdfSnippet();
  updated.update(0.05, { size: 48, opacity: 2, reducedMotion: true });
  assert.equal(updated.defines.TEXT_FONT_SIZE, 48);
  assert.equal(updated.uniforms.uOpacity.value, 1);
  assert.equal(updated.uniforms.uReducedMotion.value, 1);
  updated.update(0.05, null);
  updated.update(0.05);
  assert.throws(() => updated.update(-1, {}), TypeError);
  assert.throws(() => updated.update(Number.NaN, {}), TypeError);
  assert.throws(() => updated.update('0', {}), TypeError);
  assert.throws(() => updated.update(0.05, 5), TypeError);
  assert.throws(() => updated.update(0.05, []), TypeError);
  assert.throws(() => updated.update(0.05, { size: 0 }), TypeError);
  assert.throws(() => updated.update(0.05, { opacity: 'x' }), TypeError);
  assert.throws(() => updated.update(0.05, { reducedMotion: 'yes' }), TypeError);

  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => msdfSnippet(bad), TypeError);
    assert.throws(() => parseAtlas(bad), TypeError);
  }
  assert.throws(() => msdfSnippet({ reducedMotion: 1 }), TypeError);
  assert.throws(() => msdfSnippet({ size: 0 }), TypeError);
  assert.throws(() => msdfSnippet({ distanceRange: 0 }), TypeError);
  assert.throws(() => msdfSnippet({ atlasWidth: 0 }), TypeError);
  assert.throws(() => msdfSnippet({ atlasWidth: 12.5 }), TypeError);
  assert.throws(() => msdfSnippet({ atlasHeight: -1 }), TypeError);
  assert.throws(() => msdfSnippet({ opacity: 'x' }), TypeError);
});

test('the text snippet is MIT-marked, median-of-three and hash-pinned', () => {
  assert.equal(TEXT_GLSL_SHA256, createHash('sha256').update(TEXT_GLSL).digest('hex'));
  assert.match(TEXT_GLSL, /^\/\/ Proscenium text helper - MIT License/);
  assert.match(TEXT_GLSL, /textMedian/);
  assert.match(TEXT_GLSL, /max\(min\(a, b\), min\(max\(a, b\), c\)\)/);
  assert.match(TEXT_GLSL, /screenPxRange/);
  assert.match(TEXT_GLSL, /fwidth\(vUv\)/);
  assert.match(TEXT_GLSL, /TEXT_DISTANCE_RANGE/);
  assert.match(TEXT_GLSL, /TEXT_ATLAS_WIDTH/);
  assert.match(TEXT_GLSL, /TEXT_ATLAS_HEIGHT/);
  assert.match(TEXT_GLSL, /TEXT_MAX_GLYPHS/);
  assert.match(TEXT_GLSL, /uAtlas/);
  assert.match(TEXT_GLSL, /uOpacity/);
  assert.match(TEXT_GLSL, /uReducedMotion/);
});

test('the text module exports its helpers, imports no three and writes no DOM', () => {
  const source = readFileSync(new URL('../src/text/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(/);
  assert.doesNotMatch(source, /\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material|Renderer|WebGLRenderer)\b/);
  assert.doesNotMatch(source, /setAttribute|removeAttribute|innerHTML|textContent\s*=|appendChild|removeChild|createElement|\.style\b/);
  assert.match(source, /export function resolveTextTier/);
  assert.match(source, /export function parseAtlas/);
  assert.match(source, /export function layoutText/);
  assert.match(source, /export function mirrorText/);
  assert.match(source, /export function textFallback/);
  assert.match(source, /export function msdfSnippet/);
  assert.match(source, /export const TEXT_GLSL_SHA256/);
  assert.equal(defaultEntry.resolveTextTier, undefined);
  assert.equal(defaultEntry.parseAtlas, undefined);
  assert.equal(defaultEntry.layoutText, undefined);
  assert.equal(defaultEntry.mirrorText, undefined);
  assert.equal(defaultEntry.textFallback, undefined);
  assert.equal(defaultEntry.msdfSnippet, undefined);
  const entry = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(entry, /\.\/text|src\/text|from\s+['"][^'"]*text/);
});

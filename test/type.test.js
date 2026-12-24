import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  TYPE_GLSL,
  TYPE_GLSL_SHA256,
  createTypeRig,
  glyphStagger,
  layoutGlyphs,
  resolveTypeTier,
  typeSettings,
  typeSnippet,
} from '../src/type/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
};
const ease = (t) => 1 - Math.pow(1 - t, 3);

test('resolveTypeTier maps tiers to stable glyph, line, tracking and resolution budgets', () => {
  assert.deepEqual(resolveTypeTier(), {
    quality: 'high',
    maxGlyphs: 512,
    maxLines: 16,
    maxTracking: 0.5,
    resolution: 4096,
    enabled: true,
  });
  assert.deepEqual(resolveTypeTier('medium'), {
    quality: 'medium',
    maxGlyphs: 256,
    maxLines: 8,
    maxTracking: 0.35,
    resolution: 2048,
    enabled: true,
  });
  assert.deepEqual(resolveTypeTier('low'), {
    quality: 'low',
    maxGlyphs: 128,
    maxLines: 4,
    maxTracking: 0.2,
    resolution: 1024,
    enabled: true,
  });
  assert.equal(resolveTypeTier({ tier: 'medium' }).maxGlyphs, 256);
  assert.equal(resolveTypeTier({ quality: 'low' }).resolution, 1024);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveTypeTier(tier).quality, 'low');
    assert.equal(resolveTypeTier(tier).maxGlyphs, 128);
  }
  assert.equal(resolveTypeTier('unknown').quality, 'high');
  assert.notEqual(resolveTypeTier('high'), resolveTypeTier('high'));
});

test('typeSettings validates and clamps the type descriptor', () => {
  assert.deepEqual(typeSettings(), {
    size: 48,
    tracking: 0.05,
    lineHeight: 1.2,
    stagger: 0.05,
    duration: 0.6,
    offset: 24,
    speed: 1,
    amplitude: 1,
  });
  assert.deepEqual(typeSettings({
    size: -10,
    tracking: -9,
    lineHeight: 0,
    stagger: -1,
    duration: 0,
    offset: -5,
    speed: 0,
    amplitude: -1,
  }), {
    size: 8,
    tracking: -0.2,
    lineHeight: 0.5,
    stagger: 0,
    duration: 0.05,
    offset: 0,
    speed: 0.1,
    amplitude: 0,
  });
  assert.deepEqual(typeSettings({
    size: 999,
    tracking: 9,
    lineHeight: 99,
    stagger: 9,
    duration: 99,
    offset: 999,
    speed: 99,
    amplitude: 9,
  }), {
    size: 256,
    tracking: 2,
    lineHeight: 4,
    stagger: 2,
    duration: 10,
    offset: 512,
    speed: 8,
    amplitude: 4,
  });
  assert.deepEqual(typeSettings({
    size: 32,
    tracking: 0.1,
    lineHeight: 1.5,
    stagger: 0.08,
    duration: 0.4,
    offset: 12,
    speed: 2,
    amplitude: 0.5,
  }), {
    size: 32,
    tracking: 0.1,
    lineHeight: 1.5,
    stagger: 0.08,
    duration: 0.4,
    offset: 12,
    speed: 2,
    amplitude: 0.5,
  });
  assert.throws(() => typeSettings(null), TypeError);
  assert.throws(() => typeSettings([]), TypeError);
  assert.throws(() => typeSettings('fast'), TypeError);
  assert.throws(() => typeSettings({ size: '48' }), TypeError);
  assert.throws(() => typeSettings({ size: Number.NaN }), TypeError);
  assert.throws(() => typeSettings({ tracking: null }), TypeError);
  assert.throws(() => typeSettings({ lineHeight: Number.POSITIVE_INFINITY }), TypeError);
  assert.throws(() => typeSettings({ stagger: true }), TypeError);
  assert.throws(() => typeSettings({ duration: '0.6' }), TypeError);
  assert.throws(() => typeSettings({ offset: null }), TypeError);
  assert.throws(() => typeSettings({ speed: {} }), TypeError);
  assert.throws(() => typeSettings({ amplitude: '1' }), TypeError);
});

test('layoutGlyphs places lines deterministically with tracking, line height and budgets', () => {
  const advance = 48 * 0.65;
  const glyphWidth = 48 * 0.6;
  const lineHeightPx = 48 * 1.2;
  const two = layoutGlyphs('AB\nC');
  assert.equal(two.tier, 'high');
  assert.equal(two.size, 48);
  close(two.tracking, 0.05);
  assert.equal(two.lineHeight, 1.2);
  close(two.lineHeightPx, lineHeightPx);
  assert.equal(two.maxGlyphs, 512);
  assert.equal(two.maxLines, 16);
  assert.equal(two.maxTracking, 0.5);
  assert.equal(two.resolution, 4096);
  assert.equal(two.lineCount, 2);
  assert.equal(two.totalLines, 2);
  assert.equal(two.count, 3);
  assert.equal(two.total, 3);
  assert.equal(two.truncated, false);
  close(two.width, advance * 2);
  close(two.height, lineHeightPx * 2);
  assert.deepEqual(two.glyphs.map((glyph) => glyph.glyph), ['A', 'B', 'C']);
  assert.deepEqual(two.glyphs.map((glyph) => glyph.line), [0, 0, 1]);
  assert.deepEqual(two.glyphs.map((glyph) => glyph.index), [0, 1, 2]);
  close(two.glyphs[0].x, 0);
  close(two.glyphs[0].y, 0);
  close(two.glyphs[0].advance, advance);
  close(two.glyphs[0].width, glyphWidth);
  close(two.glyphs[1].x, advance);
  close(two.glyphs[1].y, 0);
  close(two.glyphs[2].x, 0);
  close(two.glyphs[2].y, lineHeightPx);

  assert.deepEqual(layoutGlyphs('AB\r\nC').glyphs, two.glyphs);
  assert.deepEqual(layoutGlyphs('AB\rC').glyphs, two.glyphs);
  const spaced = layoutGlyphs('AB CD');
  assert.deepEqual(spaced.glyphs.map((glyph) => glyph.glyph), ['A', 'B', 'C', 'D']);
  close(spaced.glyphs[2].x, advance * 3);
  close(spaced.glyphs[3].x, advance * 4);
  close(spaced.width, advance * 5);
  const blank = layoutGlyphs('A\n\nB');
  assert.equal(blank.lineCount, 3);
  close(blank.glyphs[1].y, lineHeightPx * 2);
  close(blank.height, lineHeightPx * 3);
  const empty = layoutGlyphs('');
  assert.equal(empty.count, 0);
  assert.equal(empty.total, 0);
  assert.equal(empty.width, 0);
  assert.equal(empty.lineCount, 1);
  assert.equal(empty.truncated, false);

  const low = layoutGlyphs('A'.repeat(200), { tier: 'low' });
  assert.equal(low.tier, 'low');
  assert.equal(low.maxGlyphs, 128);
  assert.equal(low.count, 128);
  assert.equal(low.total, 200);
  assert.equal(low.truncated, true);
  close(low.glyphs[127].x, advance * 127);
  const trimmed = layoutGlyphs('A'.repeat(200), { tier: 'medium' });
  assert.equal(trimmed.count, 200);
  assert.equal(trimmed.truncated, false);
  const lines = layoutGlyphs('A\nB\nC\nD\nE\nF', { tier: 'low' });
  assert.equal(lines.maxLines, 4);
  assert.equal(lines.lineCount, 4);
  assert.equal(lines.totalLines, 6);
  assert.equal(lines.count, 4);
  assert.equal(lines.total, 6);
  assert.equal(lines.truncated, true);
  close(lines.height, lineHeightPx * 4);

  const settings = layoutGlyphs('A', { tier: 'medium', settings: { size: 32, tracking: 0 } });
  assert.equal(settings.size, 32);
  assert.equal(settings.tracking, 0);
  close(settings.glyphs[0].advance, 32 * 0.6);
  close(settings.lineHeightPx, 32 * 1.2);
  const capped = layoutGlyphs('A', { tier: 'low', tracking: 1 });
  assert.equal(capped.maxTracking, 0.2);
  assert.equal(capped.tracking, 0.2);
  close(capped.glyphs[0].advance, 48 * 0.8);
  const high = layoutGlyphs('A', { tracking: 1 });
  assert.equal(high.maxTracking, 0.5);
  assert.equal(high.tracking, 0.5);
  close(high.glyphs[0].advance, 48 * 1.1);
  const direct = layoutGlyphs('A', { size: 24, tracking: 0.1 });
  assert.equal(direct.size, 24);
  close(direct.tracking, 0.1);
  const unicode = layoutGlyphs('é😀');
  assert.deepEqual(unicode.glyphs.map((glyph) => glyph.glyph), ['é', '😀']);
  assert.equal(unicode.total, 2);

  assert.throws(() => layoutGlyphs(), TypeError);
  assert.throws(() => layoutGlyphs(null), TypeError);
  assert.throws(() => layoutGlyphs(123), TypeError);
  assert.throws(() => layoutGlyphs(['A']), TypeError);
  assert.throws(() => layoutGlyphs('A', null), TypeError);
  assert.throws(() => layoutGlyphs('A', []), TypeError);
  assert.throws(() => layoutGlyphs('A', { size: '48' }), TypeError);
  assert.throws(() => layoutGlyphs('A', { tracking: Number.NaN }), TypeError);
  assert.throws(() => layoutGlyphs('A', { lineHeight: '1.2' }), TypeError);
  assert.throws(() => layoutGlyphs('A', { settings: null }), TypeError);
  assert.throws(() => layoutGlyphs('A', { settings: [] }), TypeError);
});

test('glyphStagger eases per-glyph progress and offsets with delay and reduced motion', () => {
  const layout = layoutGlyphs('AB');
  const start = glyphStagger(layout, 0);
  assert.equal(start.tier, 'high');
  assert.equal(start.elapsed, 0);
  assert.equal(start.reducedMotion, false);
  assert.equal(start.static, false);
  assert.equal(start.count, 2);
  assert.equal(start.complete, false);
  assert.equal(start.progress, 0);
  assert.equal(start.glyphs[0].delay, 0);
  close(start.glyphs[1].delay, 0.05);
  assert.equal(start.glyphs[0].progress, 0);
  assert.equal(start.glyphs[0].eased, 0);
  close(start.glyphs[0].dx, 0);
  close(start.glyphs[0].dy, 24);
  assert.equal(start.glyphs[0].opacity, 0);
  assert.equal(start.glyphs[1].progress, 0);
  assert.equal(start.glyphs[1].glyph, 'B');
  assert.equal(start.glyphs[1].line, 0);
  close(start.glyphs[1].x, 48 * 0.65);
  close(start.width, 96 * 0.65);
  close(start.height, 48 * 1.2);

  const mid = glyphStagger(layout, 0.05);
  const t0 = 0.05 / 0.6;
  const e0 = ease(t0);
  close(mid.glyphs[0].progress, t0);
  close(mid.glyphs[0].eased, e0);
  close(mid.glyphs[0].dy, 24 * (1 - e0));
  close(mid.glyphs[0].opacity, e0);
  assert.equal(mid.glyphs[1].progress, 0);
  assert.equal(mid.glyphs[1].eased, 0);
  close(mid.glyphs[1].dy, 24);
  assert.equal(mid.complete, false);
  close(mid.progress, e0 / 2);

  const done = glyphStagger(layout, 0.65);
  assert.equal(done.complete, true);
  assert.equal(done.progress, 1);
  for (const glyph of done.glyphs) {
    assert.equal(glyph.progress, 1);
    assert.equal(glyph.eased, 1);
    assert.equal(glyph.dy, 0);
    assert.equal(glyph.opacity, 1);
  }
  const later = glyphStagger(layout, 10);
  assert.equal(later.complete, true);
  assert.equal(later.progress, 1);

  const custom = glyphStagger(layout, 0.1, {
    stagger: 0.2,
    duration: 1,
    offset: 10,
    amplitude: 0.5,
  });
  const ct = 0.1;
  const ce = ease(ct);
  close(custom.glyphs[0].progress, ct);
  close(custom.glyphs[0].eased, ce);
  close(custom.glyphs[0].dy, 5 * (1 - ce));
  close(custom.glyphs[1].delay, 0.2);
  assert.equal(custom.glyphs[1].progress, 0);
  assert.equal(custom.glyphs[1].eased, 0);
  close(custom.glyphs[1].dy, 5);
  assert.equal(custom.glyphs[1].opacity, 0);

  const settingsForm = glyphStagger(layout, 0.1, {
    settings: { stagger: 0.2, duration: 1, offset: 10, amplitude: 0.5 },
  });
  assert.deepEqual(settingsForm.glyphs, custom.glyphs);

  const low = glyphStagger(layoutGlyphs('A', { tier: 'low' }), 0);
  assert.equal(low.tier, 'low');
  assert.equal(low.count, 1);

  const staticLine = glyphStagger(layout, 0.02, { reducedMotion: true });
  assert.equal(staticLine.reducedMotion, true);
  assert.equal(staticLine.static, true);
  assert.equal(staticLine.complete, true);
  assert.equal(staticLine.progress, 1);
  for (const glyph of staticLine.glyphs) {
    assert.equal(glyph.delay, 0);
    assert.equal(glyph.progress, 1);
    assert.equal(glyph.eased, 1);
    assert.equal(glyph.dx, 0);
    assert.equal(glyph.dy, 0);
    assert.equal(glyph.opacity, 1);
  }

  const empty = glyphStagger({ glyphs: [] }, 5);
  assert.equal(empty.count, 0);
  assert.equal(empty.complete, true);
  assert.equal(empty.progress, 1);
  assert.deepEqual(empty.glyphs, []);

  assert.throws(() => glyphStagger(), TypeError);
  assert.throws(() => glyphStagger(null, 0), TypeError);
  assert.throws(() => glyphStagger([], 0), TypeError);
  assert.throws(() => glyphStagger({}, 0), TypeError);
  assert.throws(() => glyphStagger({ glyphs: 'AB' }, 0), TypeError);
  assert.throws(() => glyphStagger({ glyphs: [null] }, 0), TypeError);
  assert.throws(() => glyphStagger({ glyphs: [{ glyph: 'A', x: 0 }] }, 0), TypeError);
  assert.throws(() => glyphStagger({ glyphs: [{ glyph: 1, x: 0, y: 0 }] }, 0), TypeError);
  assert.throws(() => glyphStagger(layout, '0'), TypeError);
  assert.throws(() => glyphStagger(layout, Number.NaN), TypeError);
  assert.throws(() => glyphStagger(layout, -1), TypeError);
  assert.throws(() => glyphStagger(layout, 0, null), TypeError);
  assert.throws(() => glyphStagger(layout, 0, []), TypeError);
  assert.throws(() => glyphStagger(layout, 0, { reducedMotion: 1 }), TypeError);
  assert.throws(() => glyphStagger(layout, 0, { stagger: '0' }), TypeError);
  assert.throws(() => glyphStagger(layout, 0, { settings: null }), TypeError);
  assert.throws(() => glyphStagger(layout, 0, { settings: { offset: '24' } }), TypeError);
});

test('createTypeRig eases stagger, offsets lines, freezes and switches tier and settings', () => {
  const rig = createTypeRig({
    text: 'AB\nCD',
    settings: { speed: 2 },
  });
  assert.equal(rig.tier, 'high');
  assert.equal(rig.maxGlyphs, 512);
  assert.equal(rig.maxLines, 16);
  assert.equal(rig.maxTracking, 0.5);
  assert.equal(rig.resolution, 4096);
  assert.equal(rig.text, 'AB\nCD');
  assert.equal(rig.elapsed, 0);
  assert.equal(rig.reducedMotion, false);
  assert.equal(rig.visible, true);
  assert.equal(rig.frozen, false);
  const layout = rig.layout();
  assert.equal(layout.count, 4);
  assert.equal(layout.lineCount, 2);
  layout.glyphs[0].x = 999;
  assert.equal(rig.layout().glyphs[0].x, 0);

  const start = rig.state();
  assert.equal(start.tier, 'high');
  assert.equal(start.size, 48);
  assert.equal(start.tracking, 0.05);
  assert.equal(start.lineHeight, 1.2);
  assert.equal(start.stagger, 0.05);
  assert.equal(start.duration, 0.6);
  assert.equal(start.offset, 24);
  assert.equal(start.speed, 2);
  assert.equal(start.amplitude, 1);
  assert.equal(start.text, 'AB\nCD');
  assert.equal(start.lineCount, 2);
  assert.equal(start.count, 4);
  assert.equal(start.total, 4);
  assert.equal(start.truncated, false);
  close(start.width, 96 * 0.65);
  close(start.height, 48 * 1.2 * 2);
  assert.equal(start.elapsed, 0);
  assert.equal(start.visible, true);
  assert.equal(start.reducedMotion, false);
  assert.equal(start.frozen, false);
  assert.equal(start.complete, false);
  assert.equal(start.progress, 0);
  assert.equal(start.glyphs.length, 4);
  assert.equal(start.lines.length, 2);
  close(start.glyphs[0].dy, 24);
  assert.equal(start.lines[0].count, 2);
  close(start.lines[0].y, 0);
  close(start.lines[0].dy, 24);
  close(start.lines[1].y, 48 * 1.2);
  close(start.lines[1].dy, 24);

  const stepped = rig.update(0.1);
  close(stepped.elapsed, 0.2);
  const progressAt = (index) => {
    const delay = index * 0.05;
    return (0.2 - delay) / 0.6;
  };
  close(stepped.glyphs[0].progress, progressAt(0));
  close(stepped.glyphs[1].progress, progressAt(1));
  close(stepped.glyphs[2].progress, progressAt(2));
  close(stepped.glyphs[3].progress, progressAt(3));
  close(stepped.glyphs[2].dy, 24 * (1 - ease(progressAt(2))));
  const line0 = (ease(progressAt(0)) + ease(progressAt(1))) / 2;
  const line1 = (ease(progressAt(2)) + ease(progressAt(3))) / 2;
  close(stepped.lines[0].eased, line0);
  close(stepped.lines[1].eased, line1);
  close(stepped.lines[0].dy, 24 * (1 - line0));
  close(stepped.lines[1].dy, 24 * (1 - line1));
  close(stepped.lines[0].opacity, line0);
  close(stepped.lines[1].opacity, line1);
  close(stepped.progress, (line0 + line1) / 2);
  assert.equal(stepped.complete, false);

  const hidden = rig.update(0.5, { visible: false });
  assert.equal(hidden.visible, false);
  assert.equal(hidden.frozen, true);
  close(hidden.elapsed, 0.2);
  const stillHidden = rig.update(0.5);
  close(stillHidden.elapsed, 0.2);
  assert.equal(stillHidden.visible, false);
  const shown = rig.update(0.1, { visible: true });
  assert.equal(shown.visible, true);
  assert.equal(shown.frozen, false);
  close(shown.elapsed, 0.4);

  const frozen = rig.update(0.1, { reducedMotion: true });
  assert.equal(frozen.reducedMotion, true);
  assert.equal(frozen.frozen, true);
  assert.equal(frozen.complete, true);
  assert.equal(frozen.progress, 1);
  for (const glyph of frozen.glyphs) {
    assert.equal(glyph.dy, 0);
    assert.equal(glyph.opacity, 1);
    assert.equal(glyph.progress, 1);
  }
  for (const line of frozen.lines) {
    assert.equal(line.dy, 0);
    assert.equal(line.opacity, 1);
    assert.equal(line.progress, 1);
  }
  const stillReduced = rig.update(0.5);
  close(stillReduced.elapsed, 0.4);
  const resumed = rig.update(0.4, { reducedMotion: false });
  assert.equal(resumed.reducedMotion, false);
  close(resumed.elapsed, 1.2);
  assert.equal(resumed.complete, true);
  for (const glyph of resumed.glyphs) {
    assert.equal(glyph.eased, 1);
    assert.equal(glyph.dy, 0);
    assert.equal(glyph.opacity, 1);
  }
  for (const line of resumed.lines) {
    assert.equal(line.eased, 1);
    assert.equal(line.dy, 0);
    assert.equal(line.opacity, 1);
  }

  const reset = rig.reset();
  assert.equal(reset.elapsed, 0);
  assert.equal(reset.complete, false);
  assert.equal(reset.progress, 0);
  close(reset.glyphs[0].dy, 24);
  close(reset.lines[0].dy, 24);

  const switched = rig.setTier('low');
  assert.equal(switched.quality, 'low');
  assert.equal(rig.tier, 'low');
  assert.equal(rig.maxGlyphs, 128);
  assert.equal(rig.maxLines, 4);
  assert.equal(rig.maxTracking, 0.2);
  assert.equal(rig.resolution, 1024);
  const many = rig.setText('A'.repeat(200));
  assert.equal(many.tier, 'low');
  assert.equal(many.count, 128);
  assert.equal(many.total, 200);
  assert.equal(many.truncated, true);
  assert.equal(many.maxGlyphs, 128);
  const medium = rig.update(0, { tier: 'medium', text: 'A\nB\nC\nD\nE\nF\nG\nH\nI' });
  assert.equal(medium.tier, 'medium');
  assert.equal(medium.maxLines, 8);
  assert.equal(medium.lineCount, 8);
  assert.equal(medium.totalLines, 9);
  assert.equal(medium.total, 9);
  assert.equal(medium.count, 8);
  assert.equal(medium.truncated, true);

  const retuned = rig.setSettings({ size: 32, tracking: 0.1, speed: 1, duration: 0.5 });
  assert.equal(retuned.size, 32);
  assert.equal(retuned.tracking, 0.1);
  assert.equal(rig.layout().size, 32);
  close(rig.layout().glyphs[0].advance, 32 * 0.7);
  const nextStep = rig.update(0.1);
  close(nextStep.elapsed, 0.1);
  const fromUpdate = rig.update(0.1, { settings: { size: 64 }, tier: 'high' });
  assert.equal(fromUpdate.tier, 'high');
  assert.equal(fromUpdate.size, 64);
  assert.equal(fromUpdate.tracking, 0.05);
  close(fromUpdate.elapsed, 0.2);

  const snippet = rig.snippet();
  assert.equal(snippet.name, 'type');
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.size, 64);
  const reducedSnippet = rig.snippet({ reducedMotion: true, size: 24 });
  assert.equal(reducedSnippet.size, 24);
  assert.equal(reducedSnippet.uniforms.uReducedMotion.value, 1);

  assert.throws(() => createTypeRig(null), TypeError);
  assert.throws(() => createTypeRig([]), TypeError);
  assert.throws(() => createTypeRig('text'), TypeError);
  assert.throws(() => createTypeRig({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => createTypeRig({ visible: 1 }), TypeError);
  assert.throws(() => createTypeRig({ text: 5 }), TypeError);
  assert.throws(() => createTypeRig({ text: null }), TypeError);
  assert.throws(() => createTypeRig({ settings: null }), TypeError);
  assert.throws(() => createTypeRig({ settings: { size: '48' } }), TypeError);
  assert.throws(() => createTypeRig({ settings: { speed: Number.NaN } }), TypeError);

  assert.throws(() => rig.update(-1), TypeError);
  assert.throws(() => rig.update(Number.NaN), TypeError);
  assert.throws(() => rig.update('0'), TypeError);
  assert.throws(() => rig.update(null), TypeError);
  assert.throws(() => rig.update(0, null), TypeError);
  assert.throws(() => rig.update(0, 'state'), TypeError);
  assert.throws(() => rig.update(0, { visible: 1 }), TypeError);
  assert.throws(() => rig.update(0, { reducedMotion: 'no' }), TypeError);
  assert.throws(() => rig.update(0, { text: 5 }), TypeError);
  assert.throws(() => rig.update(0, { settings: null }), TypeError);
  assert.throws(() => rig.update(0, { settings: { offset: '24' } }), TypeError);
  assert.throws(() => rig.setText(5), TypeError);
  assert.throws(() => rig.setText(null), TypeError);
  assert.throws(() => rig.setSettings(null), TypeError);
  assert.throws(() => rig.setSettings([]), TypeError);
  assert.throws(() => rig.setSettings({ duration: '0.6' }), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
  assert.throws(() => rig.snippet([]), TypeError);
  assert.throws(() => rig.snippet({ size: '24' }), TypeError);
});

test('typeSnippet pins the MIT shader hash and exposes tier defines and uniforms', () => {
  assert.equal(TYPE_GLSL_SHA256, hashOf(TYPE_GLSL));
  assert.match(TYPE_GLSL, /MIT License/);
  const snippet = typeSnippet();
  assert.equal(snippet.name, 'type');
  assert.equal(snippet.fragment, TYPE_GLSL);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, TYPE_GLSL_SHA256);
  assert.deepEqual(snippet.defines, {
    TYPE_MAX_GLYPHS: 512,
    TYPE_MAX_LINES: 16,
    TYPE_MAX_TRACKING: 0.5,
    TYPE_RESOLUTION: 4096,
    TYPE_SIZE: 48,
    TYPE_TRACKING: 0.05,
    TYPE_LINE_HEIGHT: 1.2,
    TYPE_STAGGER: 0.05,
    TYPE_DURATION: 0.6,
    TYPE_OFFSET: 24,
    TYPE_SPEED: 1,
    TYPE_AMPLITUDE: 1,
  });
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.maxGlyphs, 512);
  assert.equal(snippet.maxLines, 16);
  assert.equal(snippet.maxTracking, 0.5);
  assert.equal(snippet.resolution, 4096);
  assert.equal(snippet.size, 48);
  assert.equal(snippet.tracking, 0.05);
  assert.equal(snippet.lineHeight, 1.2);
  assert.equal(snippet.stagger, 0.05);
  assert.equal(snippet.duration, 0.6);
  assert.equal(snippet.offset, 24);
  assert.equal(snippet.speed, 1);
  assert.equal(snippet.amplitude, 1);
  assert.equal(snippet.reducedMotion, false);
  assert.equal(snippet.enabled, true);
  assert.equal(snippet.uniforms.uSize.value, 48);
  assert.equal(snippet.uniforms.uTracking.value, 0.05);
  assert.equal(snippet.uniforms.uLineHeight.value, 1.2);
  assert.equal(snippet.uniforms.uStagger.value, 0.05);
  assert.equal(snippet.uniforms.uDuration.value, 0.6);
  assert.equal(snippet.uniforms.uOffset.value, 24);
  assert.equal(snippet.uniforms.uSpeed.value, 1);
  assert.equal(snippet.uniforms.uAmplitude.value, 1);
  assert.equal(snippet.uniforms.uReducedMotion.value, 0);

  assert.match(snippet.fragment, /uniform float uSize;/);
  assert.match(snippet.fragment, /uniform float uTracking;/);
  assert.match(snippet.fragment, /uniform float uLineHeight;/);
  assert.match(snippet.fragment, /uniform float uStagger;/);
  assert.match(snippet.fragment, /uniform float uDuration;/);
  assert.match(snippet.fragment, /uniform float uOffset;/);
  assert.match(snippet.fragment, /uniform float uSpeed;/);
  assert.match(snippet.fragment, /uniform float uAmplitude;/);
  assert.match(snippet.fragment, /uniform float uReducedMotion;/);
  for (const name of [
    'TYPE_MAX_GLYPHS',
    'TYPE_MAX_LINES',
    'TYPE_MAX_TRACKING',
    'TYPE_RESOLUTION',
    'TYPE_SIZE',
    'TYPE_TRACKING',
    'TYPE_LINE_HEIGHT',
    'TYPE_STAGGER',
    'TYPE_DURATION',
    'TYPE_OFFSET',
    'TYPE_SPEED',
    'TYPE_AMPLITUDE',
  ]) {
    assert.match(snippet.fragment, new RegExp(name));
  }

  const custom = typeSnippet({
    tier: 'low',
    size: 32,
    tracking: 0.9,
    lineHeight: 2,
    stagger: 0.2,
    duration: 1.5,
    offset: 12,
    speed: 2,
    amplitude: 0.5,
    reducedMotion: true,
  });
  assert.deepEqual(custom.defines, {
    TYPE_MAX_GLYPHS: 128,
    TYPE_MAX_LINES: 4,
    TYPE_MAX_TRACKING: 0.2,
    TYPE_RESOLUTION: 1024,
    TYPE_SIZE: 32,
    TYPE_TRACKING: 0.2,
    TYPE_LINE_HEIGHT: 2,
    TYPE_STAGGER: 0.2,
    TYPE_DURATION: 1.5,
    TYPE_OFFSET: 12,
    TYPE_SPEED: 2,
    TYPE_AMPLITUDE: 0.5,
  });
  assert.equal(custom.tier, 'low');
  assert.equal(custom.maxGlyphs, 128);
  assert.equal(custom.maxLines, 4);
  assert.equal(custom.maxTracking, 0.2);
  assert.equal(custom.resolution, 1024);
  assert.equal(custom.size, 32);
  assert.equal(custom.tracking, 0.2);
  assert.equal(custom.lineHeight, 2);
  assert.equal(custom.stagger, 0.2);
  assert.equal(custom.duration, 1.5);
  assert.equal(custom.offset, 12);
  assert.equal(custom.speed, 2);
  assert.equal(custom.amplitude, 0.5);
  assert.equal(custom.reducedMotion, true);
  assert.equal(custom.uniforms.uSize.value, 32);
  assert.equal(custom.uniforms.uTracking.value, 0.2);
  assert.equal(custom.uniforms.uReducedMotion.value, 1);

  const updated = typeSnippet();
  updated.update(0.016, {
    size: 999,
    tracking: 9,
    lineHeight: 0,
    stagger: 9,
    duration: 0,
    offset: -5,
    speed: 99,
    amplitude: 9,
    reducedMotion: true,
  });
  assert.equal(updated.uniforms.uSize.value, 256);
  assert.equal(updated.uniforms.uTracking.value, 0.5);
  assert.equal(updated.uniforms.uLineHeight.value, 0.5);
  assert.equal(updated.uniforms.uStagger.value, 2);
  assert.equal(updated.uniforms.uDuration.value, 0.05);
  assert.equal(updated.uniforms.uOffset.value, 0);
  assert.equal(updated.uniforms.uSpeed.value, 8);
  assert.equal(updated.uniforms.uAmplitude.value, 4);
  assert.equal(updated.uniforms.uReducedMotion.value, 1);
  updated.update(0, {
    size: -5,
    tracking: -9,
    lineHeight: 99,
    stagger: -1,
    duration: 99,
    offset: 999,
    speed: 0,
    amplitude: -1,
    reducedMotion: false,
  });
  assert.equal(updated.uniforms.uSize.value, 8);
  assert.equal(updated.uniforms.uTracking.value, -0.2);
  assert.equal(updated.uniforms.uLineHeight.value, 4);
  assert.equal(updated.uniforms.uStagger.value, 0);
  assert.equal(updated.uniforms.uDuration.value, 10);
  assert.equal(updated.uniforms.uOffset.value, 512);
  assert.equal(updated.uniforms.uSpeed.value, 0.1);
  assert.equal(updated.uniforms.uAmplitude.value, 0);
  assert.equal(updated.uniforms.uReducedMotion.value, 0);
  updated.update(0, null);

  assert.throws(() => typeSnippet(null), TypeError);
  assert.throws(() => typeSnippet([]), TypeError);
  assert.throws(() => typeSnippet('type'), TypeError);
  assert.throws(() => typeSnippet({ size: '48' }), TypeError);
  assert.throws(() => typeSnippet({ size: Number.NaN }), TypeError);
  assert.throws(() => typeSnippet({ tracking: '0.05' }), TypeError);
  assert.throws(() => typeSnippet({ lineHeight: '1.2' }), TypeError);
  assert.throws(() => typeSnippet({ stagger: null }), TypeError);
  assert.throws(() => typeSnippet({ duration: true }), TypeError);
  assert.throws(() => typeSnippet({ offset: Number.POSITIVE_INFINITY }), TypeError);
  assert.throws(() => typeSnippet({ speed: '1' }), TypeError);
  assert.throws(() => typeSnippet({ amplitude: {} }), TypeError);
  assert.throws(() => typeSnippet({ reducedMotion: 1 }), TypeError);
  assert.throws(() => updated.update(-1, {}), TypeError);
  assert.throws(() => updated.update(Number.NaN, {}), TypeError);
  assert.throws(() => updated.update('0', {}), TypeError);
  assert.throws(() => updated.update(0, 'args'), TypeError);
  assert.throws(() => updated.update(0, []), TypeError);
  assert.throws(() => updated.update(0, { size: '48' }), TypeError);
  assert.throws(() => updated.update(0, { tracking: '0.05' }), TypeError);
  assert.throws(() => updated.update(0, { lineHeight: null }), TypeError);
  assert.throws(() => updated.update(0, { stagger: '0' }), TypeError);
  assert.throws(() => updated.update(0, { duration: '0.6' }), TypeError);
  assert.throws(() => updated.update(0, { offset: '24' }), TypeError);
  assert.throws(() => updated.update(0, { speed: '1' }), TypeError);
  assert.throws(() => updated.update(0, { amplitude: '1' }), TypeError);
  assert.throws(() => updated.update(0, { reducedMotion: 'no' }), TypeError);
});

test('the type module exports the documented helpers and imports no three', async () => {
  const namespace = await import('../src/type/index.js');
  for (const name of [
    'resolveTypeTier',
    'typeSettings',
    'layoutGlyphs',
    'glyphStagger',
    'createTypeRig',
    'typeSnippet',
  ]) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported`);
  }
  const source = readFileSync(new URL('../src/type/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(?\s*['"]three['"]/);
  assert.doesNotMatch(source, /new\s+THREE\./);
  assert.doesNotMatch(source, /\bnew\s+(Scene|Mesh|Material|WebGLRenderer)\b/);
  assert.doesNotMatch(source, /addEventListener|removeEventListener/);
});

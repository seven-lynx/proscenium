import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

import {
  counterBox,
  glyphQuads,
  isCrisp,
  layoutFor,
  missingPolicy,
  readAtlas,
  screenRange,
  texelRatio,
} from '../showcase/counterform/atlas.js';
import {
  FOCAL_Z,
  apparentScale,
  fieldDepth,
  fieldGlyphs,
  resolveAt,
} from '../showcase/counterform/stroke.js';
import {
  counterFan,
  counterPose,
  createCounter,
  occludedQuads,
  occludes,
} from '../showcase/counterform/counter.js';

const SITE = new URL('../showcase/counterform/', import.meta.url);
const atlasJson = JSON.parse(readFileSync(new URL('assets/atlas.json', SITE), 'utf8'));
const atlas = readAtlas(atlasJson);

test('the shipped atlas is a real build-time MSDF page, validated by src/text', () => {
  assert.equal(atlas.atlas.type, 'msdf');
  assert.equal(atlas.atlas.distanceRange, 5);
  assert.ok(atlas.atlas.width >= 512 && atlas.atlas.height >= 512);
  assert.equal(atlas.metrics.emSize, 88);
  assert.ok(atlas.glyphs.length >= 90, 'the printable subset is in the page');
  assert.equal(atlas.face.family, 'Cascadia Code');
  assert.match(atlas.face.license, /SIL Open Font License/);
  assert.ok(existsSync(new URL('assets/atlas.png', SITE)), 'the atlas page ships');
  assert.ok(existsSync(new URL('assets/atlas.LICENSE.txt', SITE)), 'the face licence ships with the field');
  assert.match(readFileSync(new URL('assets/atlas.LICENSE.txt', SITE), 'utf8'), /SIL Open Font License 1\.1/);
  const builder = readFileSync(new URL('../tools/build-atlas.mjs', import.meta.url), 'utf8');
  assert.match(builder, /msdf-bmfont-xml/, 'the atlas is generated, not hand-drawn');
  assert.match(builder, /fieldType: 'msdf'/);
});

test('a 40 px glyph stays crisp at DPR 1, 1.75 and 2', () => {
  for (const dpr of [1, 1.75, 2]) {
    const ratio = texelRatio(atlas, 40, dpr);
    assert.ok(ratio >= 1, `DPR ${dpr}: ${ratio} atlas texels per device pixel`);
    assert.equal(isCrisp(atlas, 40, dpr), true);
    const range = screenRange(atlas, 40, dpr);
    assert.ok(range > 0 && range < 0.25, `DPR ${dpr}: screen range ${range}`);
  }
  assert.ok(screenRange(atlas, 40, 2) > screenRange(atlas, 40, 1), 'the range grows with density');
  assert.equal(isCrisp(atlas, 40, 3), false, 'a 40 px glyph at DPR 3 is outside the atlas');
});

test('quads are laid out in CSS pixels so one world unit is one pixel at the focal plane', () => {
  const layout = layoutFor(atlas, 'Counterform', { size: 40 });
  assert.ok(layout.count > 8);
  const quads = glyphQuads(layout, { x: 100, y: 50, z: FOCAL_Z });
  assert.equal(quads.length, layout.count);
  const first = quads[0];
  assert.ok(first.w > 0 && first.h > 0);
  assert.equal(first.z, FOCAL_Z);
  assert.ok(first.u0 >= 0 && first.u1 <= 1 && first.v0 >= 0 && first.v1 <= 1);
  assert.equal(apparentScale(FOCAL_Z), 1, 'no scale at the focal plane');
  assert.ok(apparentScale(FOCAL_Z - 3000) > 1, 'a farther glyph grows to keep its apparent size');
  assert.throws(() => apparentScale(5000), RangeError);
});

test('a glyph absent from the atlas is skipped, never thrown and never a box', () => {
  const text = 'A\u0416B';
  const policy = missingPolicy(atlas, text);
  assert.equal(policy.absent, 1);
  assert.equal(policy.skipped, 1);
  assert.equal(policy.drawn, 2);
  assert.equal(policy.boxes, 0);
  const layout = layoutFor(atlas, text);
  assert.deepEqual(layout.glyphs.map((glyph) => glyph.char), ['A', 'B']);
  const quads = glyphQuads(layout);
  assert.equal(quads.length, 2);
  for (const quad of quads) {
    assert.ok(quad.w > 0 && quad.h > 0, 'a real glyph box, not a fallback square');
    assert.ok(Number.isFinite(quad.u0) && Number.isFinite(quad.v1));
  }
});

test('the field holds hundreds of glyph quads, deterministic, resolving outline to fill', () => {
  const quads = fieldGlyphs(atlas);
  const depth = fieldDepth();
  assert.ok(depth.count >= 70);
  assert.ok(quads.length >= 300, `the field has ${quads.length} glyph quads`);
  const again = fieldGlyphs(atlas);
  assert.deepEqual(again, quads, 'the field is deterministic');
  const near = resolveAt(depth.near);
  const far = resolveAt(depth.far);
  assert.equal(near, 1, 'the nearest glyph is filled');
  assert.equal(far, 0, 'the farthest glyph is an outline');
  for (const quad of quads) {
    assert.ok(quad.z <= depth.near && quad.z >= depth.far);
    assert.ok(quad.resolve >= 0 && quad.resolve <= 1);
    assert.ok(quad.w > 0 && quad.h > 0);
  }
  assert.ok(quads.some((quad) => quad.resolve === 1));
  assert.ok(quads.some((quad) => quad.resolve === 0));
});

test('the counter is a lit volume that occludes letterforms behind it', () => {
  const counter = createCounter();
  const pose = counterPose(counter, 0);
  const behind = { x: pose.center[0] - 20, y: pose.center[1] - 20, z: pose.center[2] - 800, w: 200, h: 240 };
  const outside = { x: pose.center[0] + 900, y: pose.center[1], z: pose.center[2] - 800, w: 200, h: 240 };
  const front = { x: pose.center[0], y: pose.center[1], z: pose.center[2] + 800, w: 200, h: 240 };
  assert.equal(occludes(counter, pose, behind), true);
  assert.equal(occludes(counter, pose, outside), false, 'a glyph beside the counter stays visible');
  assert.equal(occludes(counter, pose, front), false, 'a glyph in front is not occluded');
  const field = fieldGlyphs(atlas);
  assert.ok(occludedQuads(counter, pose, field) > 0, 'the wall behind the counter is occluded');
  assert.equal(counterFan(counter, pose, 24).length, 72);
  assert.ok(pose.light > 0 && pose.light <= 1);
  const quarter = counterPose(counter, counter.orbitMs / 4);
  assert.notDeepEqual(quarter.center, pose.center, 'the camera orbit changes the pose');
  const full = counterPose(counter, counter.orbitMs);
  assert.ok(Math.abs(full.center[0] - pose.center[0]) < 1e-9, 'the orbit comes back around');
});

test('the box of one glyph center is available to place the counter over it', () => {
  const layout = layoutFor(atlas, 'O', { size: 220 });
  const box = counterBox(layout, 'O', { x: -110, y: -160, z: -3320 });
  assert.ok(box);
  assert.equal(box.z, -3320);
  assert.ok(box.w > 100 && box.h > 100);
  assert.equal(counterBox(layout, 'Q', {}), null);
});

test('main draws the atlas through the median-of-three reconstruction and the field', () => {
  const source = readFileSync(new URL('main.js', SITE), 'utf8');
  assert.match(source, /from '\.\/atlas\.js'/);
  assert.match(source, /fieldGlyphs/);
  assert.match(source, /u_atlas/);
  assert.match(source, /median/, 'the pinned median-of-three reconstruction is in the shader');
  assert.match(source, /WEBGL_debug_renderer_info/);
  const text = readFileSync(new URL('../src/text/index.js', import.meta.url), 'utf8');
  assert.match(text, /median-of-three/);
});

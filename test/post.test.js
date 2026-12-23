import assert from 'node:assert/strict';
import test from 'node:test';
import { HalfFloatType, RGBAFormat, UnsignedByteType } from 'three';
import { createPost } from '../src/post/index.js';

function fakeRenderer(halfFloat = true) {
  const calls = [];
  const renderer = {
    calls,
    current: 'unset',
    extensions: {
      has(name) { return name === 'EXT_color_buffer_half_float' ? halfFloat : false; },
    },
    setRenderTarget(target) {
      renderer.current = target;
      calls.push({ kind: 'target', target });
    },
    render(scene) {
      const material = scene?.children?.[0]?.material;
      calls.push({
        kind: 'render',
        target: renderer.current,
        name: material?.name || scene?.name || 'scene',
      });
    },
  };
  return renderer;
}

const pass = (name) => ({
  name,
  fragment: 'precision highp float; varying vec2 vUv; uniform sampler2D tDiffuse; void main() { gl_FragColor = texture2D(tDiffuse, vUv); }',
  uniforms: {},
  update() {},
});

test('createPost picks RGBA16F targets when half-float is present and RGBA8 otherwise', () => {
  const hdr = createPost({ renderer: fakeRenderer(true), width: 640, height: 360 });
  assert.equal(hdr.targets.length, 2);
  for (const target of hdr.targets) {
    assert.equal(target.texture.type, HalfFloatType);
    assert.equal(target.texture.format, RGBAFormat);
  }
  hdr.dispose();

  const ldr = createPost({ renderer: fakeRenderer(false), width: 640, height: 360 });
  for (const target of ldr.targets) {
    assert.equal(target.texture.type, UnsignedByteType);
    assert.equal(target.texture.format, RGBAFormat);
  }
  ldr.dispose();
});

test('createPost scales targets from tier quality and dpr with a minimum', () => {
  const renderer = fakeRenderer(true);
  const post = createPost({ renderer, tier: { quality: 'medium', dpr: 2 }, width: 800, height: 600 });
  assert.equal(post.targets[0].width, Math.round(800 * 1.5));
  assert.equal(post.targets[0].height, Math.round(600 * 1.5));
  assert.equal(post.targets[1].width, post.targets[0].width);

  post.setTier('low');
  assert.equal(post.targets[0].width, 400);
  assert.equal(post.targets[0].height, 300);

  post.setTier({ quality: 'high', dpr: 0.25 });
  assert.equal(post.targets[0].width, 400, 'minimum scale 0.5');

  post.setSize(1000, 500);
  assert.equal(post.targets[0].width, 500);
  assert.equal(post.targets[0].height, 250);
  post.dispose();
});

test('render pings and pongs through the two targets and draws the last pass to screen', () => {
  const renderer = fakeRenderer(true);
  const passes = [pass('bloom'), pass('grain'), pass('grade')];
  const post = createPost({ renderer, tier: 'high', passes, width: 320, height: 180 });
  const scene = { name: 'scene' };
  const camera = { name: 'camera' };
  post.render(scene, camera);
  const targetsSet = renderer.calls
    .filter((entry) => entry.kind === 'target')
    .map((entry) => (entry.target === null ? 'screen'
      : entry.target === post.targets[0] ? 'a' : entry.target === post.targets[1] ? 'b' : 'other'));
  assert.deepEqual(targetsSet, ['a', 'b', 'a', 'screen'], 'scene to a, bloom a->b, grain b->a, grade a->screen');
  const rendered = renderer.calls
    .filter((entry) => entry.kind === 'render')
    .map((entry) => entry.name);
  assert.deepEqual(rendered, ['scene', 'bloom', 'grain', 'grade']);
  post.dispose();
});

test('dispose frees every target exactly once', () => {
  const renderer = fakeRenderer(true);
  const post = createPost({ renderer, tier: 'high', passes: [pass('grade')], width: 64, height: 64 });
  const disposed = [0, 0];
  post.targets.forEach((target, index) => {
    target.addEventListener('dispose', () => { disposed[index] += 1; });
  });
  post.dispose();
  post.dispose();
  assert.deepEqual(disposed, [1, 1]);
});

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createPost, passesFor } from '../src/post/index.js';
import {
  BLOOM_FRAGMENT_SHA256,
  bloomPass,
} from '../src/post/passes/bloom.js';
import {
  GRAIN_FRAGMENT_SHA256,
  grainVignettePass,
} from '../src/post/passes/grain.js';
import {
  GRADE_FRAGMENT_SHA256,
  gradePass,
} from '../src/post/passes/grade.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');

function fakeRenderer() {
  const calls = [];
  const renderer = {
    calls,
    extensions: { has: (name) => name === 'EXT_color_buffer_half_float' },
    setRenderTarget() {},
    render(scene) {
      const material = scene?.children?.[0]?.material;
      calls.push({ name: material?.name || scene?.name || 'scene', material });
    },
  };
  return renderer;
}

test('pass factories return the pass shape with wired uniforms and updates', () => {
  const bloom = bloomPass({ strength: 0.5, radius: 2, threshold: 0.3 });
  assert.equal(bloom.name, 'bloom');
  assert.equal(typeof bloom.fragment, 'string');
  assert.equal(typeof bloom.update, 'function');
  assert.equal(bloom.mipChain, true);
  assert.ok(bloom.mips > 1);
  assert.equal(bloom.uniforms.uStrength.value, 0.5);
  assert.equal(bloom.uniforms.uRadius.value, 2);
  assert.equal(bloom.uniforms.uThreshold.value, 0.3);
  const bloomEntry = bloom.uniforms.uStrength;
  bloom.update(0.016, { strength: 0.9, radius: 1, threshold: 0.7 });
  assert.equal(bloom.uniforms.uStrength, bloomEntry);
  assert.equal(bloom.uniforms.uStrength.value, 0.9);
  assert.equal(bloom.uniforms.uRadius.value, 1);
  assert.equal(bloom.uniforms.uThreshold.value, 0.7);

  const grain = grainVignettePass({ grain: 0.1, vignette: 0.4 });
  assert.equal(grain.name, 'grain');
  assert.equal(grain.uniforms.uGrain.value, 0.1);
  assert.equal(grain.uniforms.uVignette.value, 0.4);
  assert.equal(grain.uniforms.uTime.value, 0);
  const grainEntry = grain.uniforms.uGrain;
  grain.update(0.25, { grain: 0.2, vignette: 0.6 });
  assert.equal(grain.uniforms.uGrain, grainEntry);
  assert.equal(grain.uniforms.uGrain.value, 0.2);
  assert.equal(grain.uniforms.uVignette.value, 0.6);
  assert.equal(grain.uniforms.uTime.value, 0.25);

  const grade = gradePass({ lift: [0.1, 0.2, 0.3], gain: [1.1, 1.2, 1.3], saturation: 0.8 });
  assert.equal(grade.name, 'grade');
  assert.equal(grade.uniforms.uLift.value.x, 0.1);
  assert.equal(grade.uniforms.uGain.value.z, 1.3);
  assert.equal(grade.uniforms.uSaturation.value, 0.8);
  const liftEntry = grade.uniforms.uLift;
  const liftValue = grade.uniforms.uLift.value;
  grade.update(0.016, { lift: [0.4, 0.5, 0.6], gain: [1, 1, 1], saturation: 1 });
  assert.equal(grade.uniforms.uLift, liftEntry);
  assert.equal(grade.uniforms.uLift.value, liftValue);
  assert.equal(grade.uniforms.uLift.value.x, 0.4);
  assert.equal(grade.uniforms.uGain.value.y, 1);
  assert.equal(grade.uniforms.uSaturation.value, 1);
});

test('passesFor keeps bloom on high and medium and drops it on low', () => {
  const names = (tier) => passesFor(tier).map((pass) => pass.name);
  assert.deepEqual(names('high'), ['bloom', 'grain', 'grade']);
  assert.deepEqual(names('medium'), ['bloom', 'grain', 'grade']);
  assert.deepEqual(names({ quality: 'high', dpr: 1.75 }), ['bloom', 'grain', 'grade']);
  assert.deepEqual(names('low'), ['grain', 'grade']);
  assert.deepEqual(names({ quality: 'low' }), ['grain', 'grade']);
  assert.deepEqual(names('static'), ['grain', 'grade']);
});

test('createPost wires the tier pass order and each pass uniform into the material', () => {
  const renderer = fakeRenderer();
  const post = createPost({
    renderer,
    tier: 'high',
    passes: passesFor('high'),
    width: 64,
    height: 64,
  });
  post.render({ name: 'scene' }, { name: 'camera' });
  assert.deepEqual(renderer.calls.map((call) => call.name), ['scene', 'bloom', 'grain', 'grade']);
  const bloom = renderer.calls[1].material;
  assert.equal(bloom.uniforms.uStrength.value, 0.8);
  assert.equal(bloom.uniforms.tDiffuse.value, post.targets[0].texture);
  const grain = renderer.calls[2].material;
  assert.equal(grain.uniforms.tDiffuse.value, post.targets[1].texture);
  const grade = renderer.calls[3].material;
  assert.equal(grade.uniforms.tDiffuse.value, post.targets[0].texture);
  post.dispose();

  const lowRenderer = fakeRenderer();
  const low = createPost({
    renderer: lowRenderer,
    tier: 'low',
    passes: passesFor('low'),
    width: 64,
    height: 64,
  });
  low.render({ name: 'scene' }, { name: 'camera' });
  assert.deepEqual(lowRenderer.calls.map((call) => call.name), ['scene', 'grain', 'grade']);
  low.dispose();
});

test('each pass pins the SHA-256 of its fragment source and carries the MIT header', () => {
  const passes = [
    [bloomPass(), BLOOM_FRAGMENT_SHA256, 'src/post/passes/bloom.js'],
    [grainVignettePass(), GRAIN_FRAGMENT_SHA256, 'src/post/passes/grain.js'],
    [gradePass(), GRADE_FRAGMENT_SHA256, 'src/post/passes/grade.js'],
  ];
  for (const [pass, pinned, file] of passes) {
    const hash = hashOf(pass.fragment);
    assert.equal(hash, pinned, `${pass.name} fragment hash matches its pinned constant`);
    assert.equal(pass.sha256, pinned);
    assert.match(pinned, /^[0-9a-f]{64}$/);
    const drifted = hashOf(`${pass.fragment} `);
    assert.notEqual(drifted, pinned, `${pass.name} hash catches drift`);
    const text = readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.match(text, /MIT License/);
    assert.match(text, /Permission is hereby granted/);
    assert.equal(pass.license, 'MIT');
  }
  assert.notEqual(BLOOM_FRAGMENT_SHA256, GRAIN_FRAGMENT_SHA256);
  assert.notEqual(GRAIN_FRAGMENT_SHA256, GRADE_FRAGMENT_SHA256);
});

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { getShader, listShaders, resolveShaderDefaults } from '../src/shaders/index.js';

test('listShaders names the catalog without exposing the internal array', () => {
  const names = listShaders();
  assert.deepEqual(names, ['sdf', 'caustic', 'grain', 'gradient']);
  names.push('mutated');
  assert.deepEqual(listShaders(), ['sdf', 'caustic', 'grain', 'gradient']);
});

test('getShader returns frozen plain descriptors, MIT headers and rejects unknown names', () => {
  for (const name of listShaders()) {
    const shader = getShader(name);
    assert.equal(shader.id, name);
    assert.ok(shader.title.length > 0);
    assert.ok(shader.description.length > 0);
    assert.equal(shader.entry.startsWith('proscenium'), true);
    assert.ok(shader.uniforms.length > 0);
    assert.ok(shader.glsl.includes(shader.entry));
    assert.equal(shader.license, 'MIT');
    assert.equal(shader.source, 'src/shaders/index.js');
    assert.ok(shader.glsl.includes('// MIT License'));
    assert.ok(shader.glsl.includes('Copyright (c) 2026 seven-lynx'));
    assert.ok(Object.isFrozen(shader));
    assert.ok(Object.isFrozen(shader.uniforms));
    assert.ok(Object.isFrozen(shader.defaults));
    assert.ok(Object.isFrozen(shader.defaults.high));
    assert.ok(Object.isFrozen(shader.reducedMotion));
  }
  assert.throws(() => getShader('nope'), TypeError);
  assert.throws(() => getShader(''), TypeError);
  assert.throws(() => getShader(null), TypeError);
});

test('every shader granule matches its pinned SHA-256 and catches drift', () => {
  for (const name of listShaders()) {
    const shader = getShader(name);
    const hash = createHash('sha256').update(shader.glsl).digest('hex');
    assert.equal(hash, shader.sha256, `${name} matches its pinned hash`);
    const drifted = shader.glsl.replace('seven-lynx', 'seven-lynx-drift');
    assert.notEqual(drifted, shader.glsl);
    assert.notEqual(createHash('sha256').update(drifted).digest('hex'), shader.sha256);
  }
});

test('resolveShaderDefaults applies tier defaults and returns fresh plain objects', () => {
  const high = resolveShaderDefaults('grain', { tier: 'high' });
  const low = resolveShaderDefaults('grain', { tier: 'low' });
  assert.equal(high.amount, 0.08);
  assert.equal(low.amount, 0.04);
  assert.equal(low.animate, 0);
  assert.notEqual(high, low);
  high.amount = 99;
  assert.equal(getShader('grain').defaults.high.amount, 0.08);
  const medium = resolveShaderDefaults('caustic', { tier: 'medium' });
  assert.equal(medium.ring, 8);
  assert.equal(resolveShaderDefaults('sdf', { tier: 'static' }).softness, 0.06);
  assert.equal(resolveShaderDefaults('caustic', { tier: { tier: 'medium' } }).gain, 0.8);
});

test('resolveShaderDefaults maps reduced motion onto the static pose', () => {
  const moving = resolveShaderDefaults('caustic');
  const reduced = resolveShaderDefaults('caustic', { tier: 'high', reducedMotion: true });
  assert.equal(moving.ring, 12);
  assert.equal(reduced.ring, 6);
  assert.equal(reduced.gain, 0.5);
  assert.equal(resolveShaderDefaults('caustic', { reducedMotion: false }).ring, 12);
  assert.throws(() => resolveShaderDefaults('missing'), TypeError);
});

test('shader descriptors are JSON-serializable data with no scene-graph fields', () => {
  for (const name of listShaders()) {
    const shader = getShader(name);
    const roundTrip = JSON.parse(JSON.stringify(shader));
    assert.deepEqual(roundTrip, shader);
    const text = JSON.stringify(shader);
    assert.ok(!/isScene|isMesh|isMaterial|isObject3D|THREE\\./.test(text));
  }
});

test('the shaders module imports no three and no addons', () => {
  const source = readFileSync(new URL('../src/shaders/index.js', import.meta.url), 'utf8');
  assert.ok(!/\bfrom\s+['"]three/.test(source));
  assert.ok(!/three\/addons/.test(source));
});

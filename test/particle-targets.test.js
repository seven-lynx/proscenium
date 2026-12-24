import assert from 'node:assert/strict';
import test from 'node:test';
import { FloatType, HalfFloatType, RGBAFormat } from 'three';
import { createPingPongTargets, detectFloatTargets } from '../src/particles/targets.js';

function fakeGl({ float = false, halfFloat = false } = {}) {
  const asked = [];
  return {
    asked,
    getExtension(name) {
      asked.push(name);
      if (name === 'EXT_color_buffer_float') return float ? {} : null;
      if (name === 'EXT_color_buffer_half_float') return halfFloat ? {} : null;
      return null;
    },
  };
}

test('detectFloatTargets reports each colour-buffer extension and tolerates a missing gl', () => {
  const both = fakeGl({ float: true, halfFloat: true });
  assert.deepEqual(detectFloatTargets(both), { float: true, halfFloat: true });
  assert.deepEqual(both.asked, ['EXT_color_buffer_float', 'EXT_color_buffer_half_float']);
  assert.deepEqual(detectFloatTargets(fakeGl({ halfFloat: true })), { float: false, halfFloat: true });
  assert.deepEqual(detectFloatTargets(null), { float: false, halfFloat: false });
});

test('createPingPongTargets reports the CPU fallback when neither float extension exists', () => {
  const pair = createPingPongTargets({ gl: fakeGl(), width: 8, height: 8 });
  assert.equal(pair.cpu, true, 'no float extension drops callers to CPU points');
  assert.equal(pair.targets.length, 0);
  pair.resize(4, 4).swap();
  pair.dispose();
});

test('createPingPongTargets allocates two linear targets with the resolved float type', () => {
  const full = createPingPongTargets({ gl: fakeGl({ float: true }), width: 32, height: 16 });
  assert.equal(full.cpu, false);
  assert.equal(full.targets.length, 2);
  for (const target of full.targets) {
    assert.equal(target.width, 32);
    assert.equal(target.height, 16);
    assert.equal(target.texture.type, FloatType);
    assert.equal(target.texture.format, RGBAFormat);
  }
  full.dispose();

  const half = createPingPongTargets({ gl: fakeGl({ halfFloat: true }), width: 8, height: 8 });
  assert.equal(half.targets[0].texture.type, HalfFloatType);

  const downgraded = createPingPongTargets({
    gl: fakeGl({ halfFloat: true }),
    width: 8,
    height: 8,
    type: FloatType,
  });
  assert.equal(downgraded.targets[0].texture.type, HalfFloatType, 'float request falls back to half float');
  half.dispose();
  downgraded.dispose();
});

test('resize clamps both targets and swap alternates read and write', () => {
  const pair = createPingPongTargets({ gl: fakeGl({ float: true }), width: 32, height: 16 });
  assert.equal(pair.read, pair.targets[0]);
  assert.equal(pair.write, pair.targets[1]);
  pair.swap();
  assert.equal(pair.read, pair.targets[1]);
  assert.equal(pair.write, pair.targets[0]);
  pair.swap();
  assert.equal(pair.read, pair.targets[0]);

  pair.resize(100, 50);
  for (const target of pair.targets) {
    assert.equal(target.width, 100);
    assert.equal(target.height, 50);
  }
  pair.resize(0, -4);
  for (const target of pair.targets) {
    assert.equal(target.width, 1);
    assert.equal(target.height, 1);
  }
  pair.dispose();
});

test('dispose frees every target exactly once', () => {
  const pair = createPingPongTargets({ gl: fakeGl({ float: true }), width: 8, height: 8 });
  const disposed = [0, 0];
  pair.targets.forEach((target, index) => {
    target.addEventListener('dispose', () => { disposed[index] += 1; });
  });
  pair.dispose();
  pair.dispose();
  assert.deepEqual(disposed, [1, 1]);
});

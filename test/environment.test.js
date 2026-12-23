import assert from 'node:assert/strict';
import test from 'node:test';
import { createEnvironment, halfFloatTargets } from '../src/materials/environment.js';

function fakeRenderer(halfFloat = true) {
  const asked = [];
  return {
    asked,
    extensions: {
      has(name) {
        asked.push(name);
        return name === 'EXT_color_buffer_half_float' ? halfFloat : false;
      },
    },
  };
}

function fakeTexture(name = 'source') {
  return {
    name,
    disposed: 0,
    dispose() { this.disposed += 1; },
  };
}

function fakePMREMFactory(calls) {
  return class FakePMREM {
    constructor(renderer) {
      calls.push({ kind: 'construct', renderer });
      this.disposed = 0;
    }
    compileEquirectangularShader() { calls.push({ kind: 'compile' }); }
    fromEquirectangular(texture) {
      calls.push({ kind: 'fromEquirectangular', texture });
      const target = {
        texture: { isTexture: true, from: texture.name },
        disposed: 0,
        dispose() { this.disposed += 1; calls.push({ kind: 'targetDispose' }); },
      };
      calls.target = target;
      return target;
    }
    dispose() { this.disposed += 1; calls.push({ kind: 'pmremDispose' }); }
  };
}

test('createEnvironment resolves null when half-float targets are unavailable', async () => {
  const renderer = fakeRenderer(false);
  let constructed = 0;
  class Never {
    constructor() { constructed += 1; }
  }
  const env = await createEnvironment(renderer, {
    source: fakeTexture(),
    PMREMGenerator: Never,
  });
  assert.equal(env, null);
  assert.equal(constructed, 0);
  assert.deepEqual(renderer.asked, ['EXT_color_buffer_half_float']);
  assert.equal(halfFloatTargets(renderer), false);
  assert.equal(halfFloatTargets(fakeRenderer(true)), true);
});

test('createEnvironment runs PMREMGenerator.fromEquirectangular over a supplied texture', async () => {
  const calls = [];
  const source = fakeTexture('hdri');
  const env = await createEnvironment(fakeRenderer(true), {
    source,
    PMREMGenerator: fakePMREMFactory(calls),
  });
  assert.ok(env);
  assert.equal(env.texture.isTexture, true);
  assert.equal(env.texture.from, 'hdri');
  assert.ok(calls.some((entry) => entry.kind === 'compile'));
  const from = calls.find((entry) => entry.kind === 'fromEquirectangular');
  assert.equal(from.texture, source);
});

test('createEnvironment accepts a loader function and awaits it', async () => {
  const calls = [];
  const source = fakeTexture('loaded');
  let loaderCalls = 0;
  const env = await createEnvironment(fakeRenderer(true), {
    loader: async () => {
      loaderCalls += 1;
      return source;
    },
    PMREMGenerator: fakePMREMFactory(calls),
  });
  assert.ok(env);
  assert.equal(loaderCalls, 1);
  assert.equal(env.texture.from, 'loaded');
  assert.equal(calls.find((entry) => entry.kind === 'fromEquirectangular').texture, source);
});

test('dispose frees the PMREM target and the source texture, once', async () => {
  const calls = [];
  const source = fakeTexture('source');
  const env = await createEnvironment(fakeRenderer(true), {
    source,
    PMREMGenerator: fakePMREMFactory(calls),
  });
  const target = calls.target;
  env.dispose();
  env.dispose();
  assert.equal(target.disposed, 1);
  assert.equal(source.disposed, 1);
  const pmremDispose = calls.filter((entry) => entry.kind === 'pmremDispose');
  assert.equal(pmremDispose.length, 1);
  assert.ok(calls.indexOf(calls.find((entry) => entry.kind === 'targetDispose')) >= 0);
});

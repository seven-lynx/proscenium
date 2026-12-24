import assert from 'node:assert/strict';
import test from 'node:test';
import { createCrossFade } from '../src/scenes/crossfade.js';

const near = (actual, expected, tolerance = 1e-6) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} is within ${tolerance} of ${expected}`);
};

function fakeRenderer() {
  const calls = [];
  const renderer = {
    calls,
    current: 'unset',
    outputColorSpace: 'srgb',
    getDrawingBufferSize(vector) {
      vector.set(64, 32);
      return vector;
    },
    setRenderTarget(target) {
      renderer.current = target;
      calls.push({ kind: 'target', target: target === null ? 'screen' : 'target' });
    },
    render(scene, camera) {
      const material = scene?.children?.[0]?.material;
      calls.push({
        kind: 'render',
        scene: scene?.name ?? scene,
        camera: camera?.name ?? null,
        target: renderer.current === null ? 'screen' : 'target',
        mix: material?.uniforms?.uMix?.value,
      });
    },
  };
  return renderer;
}

function fakeTargetFactory() {
  const created = [];
  const create = (width, height) => {
    const target = {
      width,
      height,
      texture: { name: `texture-${created.length}` },
      disposed: 0,
      dispose() {
        target.disposed += 1;
      },
    };
    created.push(target);
    return target;
  };
  create.created = created;
  return create;
}

const outgoing = { scene: { name: 'outgoing' }, camera: { name: 'camera-out' } };
const incoming = { scene: { name: 'incoming' }, camera: { name: 'camera-in' } };

test('render orders outgoing to target, incoming to screen, then the full-screen blend', () => {
  const renderer = fakeRenderer();
  const createTarget = fakeTargetFactory();
  const fade = createCrossFade({ renderer, duration: 1, tier: 'high', createTarget });
  assert.equal(fade.duration, 1);

  const progress = fade.render(outgoing, incoming, 0.25);
  near(progress, 0.25);
  assert.equal(createTarget.created.length, 1);
  assert.equal(createTarget.created[0].width, 64);
  assert.equal(createTarget.created[0].height, 32);

  assert.deepEqual(renderer.calls, [
    { kind: 'target', target: 'target' },
    { kind: 'render', scene: 'outgoing', camera: 'camera-out', target: 'target', mix: undefined },
    { kind: 'target', target: 'screen' },
    { kind: 'render', scene: 'incoming', camera: 'camera-in', target: 'screen', mix: undefined },
    { kind: 'render', scene: 'crossfade', camera: '', target: 'screen', mix: 0.84375 },
  ]);
  fade.dispose();
});

test('the target is reused across frames and disposed once on completion', () => {
  const renderer = fakeRenderer();
  const createTarget = fakeTargetFactory();
  const fade = createCrossFade({ renderer, duration: 0.8, tier: 'medium', createTarget });

  const first = fade.render(outgoing, incoming, 0.2);
  const second = fade.render(outgoing, incoming, 0.2);
  assert.equal(createTarget.created.length, 1, 'one target for the whole fade');
  near(first, 0.25);
  near(second, 0.5);
  near(renderer.calls.at(-1).mix, 0.5, 1e-9);
  assert.equal(createTarget.created[0].disposed, 0);
  assert.equal(fade.active, true);

  const done = fade.render(outgoing, incoming, 0.4);
  assert.equal(done, 1);
  assert.equal(createTarget.created[0].disposed, 1);
  assert.equal(fade.target, null);
  assert.equal(fade.active, false);

  fade.render(outgoing, incoming, 1);
  fade.dispose();
  assert.equal(createTarget.created.length, 1, 'a completed fade does not allocate another target');
  assert.equal(createTarget.created[0].disposed, 1, 'completion and dispose never double-dispose');
});

test('duration 0 cuts directly to the incoming scene without a target or blend pass', () => {
  const renderer = fakeRenderer();
  const createTarget = fakeTargetFactory();
  const fade = createCrossFade({ renderer, duration: 0, tier: 'high', createTarget });
  assert.equal(fade.duration, 0);

  assert.equal(fade.render(outgoing, incoming, 0.1), 1);
  assert.equal(createTarget.created.length, 0);
  assert.deepEqual(renderer.calls, [
    { kind: 'target', target: 'screen' },
    { kind: 'render', scene: 'incoming', camera: 'camera-in', target: 'screen', mix: undefined },
  ]);
  fade.dispose();
});

test('static, paused and unavailable tiers cut immediately while quality tiers fade', () => {
  for (const tier of ['high', 'medium', 'low']) {
    const fade = createCrossFade({ renderer: fakeRenderer(), duration: 0.6, tier, createTarget: fakeTargetFactory() });
    assert.equal(fade.duration, 0.6, `${tier} fades for the base duration`);
    near(fade.render(outgoing, incoming, 0.3), 0.5);
    fade.dispose();
  }
  for (const tier of ['static', 'paused', 'unavailable']) {
    const renderer = fakeRenderer();
    const createTarget = fakeTargetFactory();
    const fade = createCrossFade({ renderer, duration: 0.6, tier, createTarget });
    assert.equal(fade.duration, 0, `${tier} cuts immediately`);
    assert.equal(fade.render(outgoing, incoming, 0.3), 1);
    assert.equal(createTarget.created.length, 0, `${tier} allocates no target`);
    assert.deepEqual(renderer.calls.map((call) => `${call.kind}:${call.scene ?? call.target}`), [
      'target:screen',
      'render:incoming',
    ]);
    fade.dispose();
  }
});

test('switching to a cut tier mid-fade disposes the target and cuts', () => {
  const renderer = fakeRenderer();
  const createTarget = fakeTargetFactory();
  const fade = createCrossFade({ renderer, duration: 1, tier: 'high', createTarget });
  fade.render(outgoing, incoming, 0.2);
  assert.equal(createTarget.created[0].disposed, 0);
  fade.setTier('static');
  assert.equal(fade.target, null);
  assert.equal(createTarget.created[0].disposed, 1);
  renderer.calls.length = 0;
  assert.equal(fade.render(outgoing, incoming, 0.1), 1);
  assert.deepEqual(renderer.calls.map((call) => `${call.kind}:${call.scene ?? call.target}`), [
    'target:screen',
    'render:incoming',
  ]);
  fade.dispose();
});

test('dispose frees a partial fade target exactly once and stops rendering', () => {
  const renderer = fakeRenderer();
  const createTarget = fakeTargetFactory();
  const fade = createCrossFade({ renderer, duration: 1, tier: 'high', createTarget });
  fade.render(outgoing, incoming, 0.4);
  const target = createTarget.created[0];
  fade.dispose();
  assert.equal(target.disposed, 1);
  const calls = renderer.calls.length;
  assert.equal(fade.render(outgoing, incoming, 0.2), 1);
  assert.equal(renderer.calls.length, calls, 'a disposed fade renders nothing');
  fade.dispose();
  assert.equal(target.disposed, 1);
});

test('reset starts a fresh fade and releases the previous target', () => {
  const renderer = fakeRenderer();
  const createTarget = fakeTargetFactory();
  const fade = createCrossFade({ renderer, duration: 1, tier: 'high', createTarget });
  fade.render(outgoing, incoming, 0.5);
  assert.equal(fade.progress, 0.5);
  fade.reset();
  assert.equal(fade.progress, 0);
  assert.equal(createTarget.created[0].disposed, 1);
  fade.render(outgoing, incoming, 0.25);
  assert.equal(createTarget.created.length, 2);
  near(fade.progress, 0.25);
  fade.dispose();
});

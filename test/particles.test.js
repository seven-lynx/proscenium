import assert from 'node:assert/strict';
import test from 'node:test';
import { NOISE_GLSL } from '../src/noise.js';
import { createParticles } from '../src/particles/particles.js';

function fakeGl({ float = true, halfFloat = true } = {}) {
  return {
    getExtension(name) {
      if (name === 'EXT_color_buffer_float') return float ? {} : null;
      if (name === 'EXT_color_buffer_half_float') return halfFloat ? {} : null;
      return null;
    },
  };
}

function fakeRenderer(gl) {
  const calls = [];
  let current = null;
  const renderer = {
    calls,
    getContext() { return gl; },
    getRenderTarget() { return current; },
    setRenderTarget(target) {
      current = target;
      calls.push({ kind: 'target', target });
    },
    render(scene) {
      const material = scene?.children?.[0]?.material;
      calls.push({ kind: 'render', material, target: current });
    },
  };
  return renderer;
}

test('count is capped by tier: high 65536, medium 24576, low 8192', () => {
  const renderer = fakeRenderer(fakeGl());
  const high = createParticles({ renderer, count: 100000, tier: 'high' });
  assert.equal(high.cap, 65536);
  assert.equal(high.count, 65536);
  assert.equal(high.tier, 'high');
  high.dispose();

  const medium = createParticles({ renderer, count: 100000, tier: { quality: 'medium' } });
  assert.equal(medium.cap, 24576);
  assert.equal(medium.count, 24576);
  medium.dispose();

  const low = createParticles({ renderer, count: 100000, tier: 'low' });
  assert.equal(low.cap, 8192);
  assert.equal(low.count, 8192);
  low.dispose();

  const requested = createParticles({ renderer, count: 500, tier: 'high' });
  assert.equal(requested.count, 500);
  requested.dispose();
});

test('CPU points are used when float targets are absent and update moves them', () => {
  const renderer = fakeRenderer(fakeGl({ float: false, halfFloat: false }));
  const particles = createParticles({ renderer, count: 64, tier: 'low' });
  assert.equal(particles.cpu, true);
  assert.equal(particles.points.material.sizeAttenuation, true);
  const positions = particles.points.geometry.attributes.position.array;
  const before = Array.from(positions.slice(0, 6));
  particles.update(0.05);
  const after = Array.from(positions.slice(0, 6));
  assert.notDeepEqual(after, before, 'CPU fallback advects points');

  const disposed = [0, 0];
  particles.points.geometry.addEventListener('dispose', () => { disposed[0] += 1; });
  particles.points.material.addEventListener('dispose', () => { disposed[1] += 1; });
  particles.dispose();
  particles.dispose();
  assert.deepEqual(disposed, [1, 1]);
});

test('uniform wiring carries dt, time, attractors and pointer into both passes', () => {
  const renderer = fakeRenderer(fakeGl());
  const particles = createParticles({
    renderer,
    count: 100,
    tier: 'high',
    attractors: [
      { position: { x: 1, y: 2, z: 3 }, strength: 2 },
      { x: -1, y: 0, z: 0, strength: 0.5 },
    ],
    pointer: { normalized: { x: 0.5, y: -0.5 } },
  });
  assert.equal(particles.uniforms.uAttractorCount.value, 2);
  assert.deepEqual(particles.uniforms.uAttractors.value[0].toArray(), [1, 2, 3, 2]);
  assert.deepEqual(particles.uniforms.uAttractors.value[1].toArray(), [-1, 0, 0, 0.5]);

  particles.update(0.016);
  assert.ok(Math.abs(particles.uniforms.uDt.value - 0.016) < 1e-9);
  assert.ok(Math.abs(particles.uniforms.uTime.value - 0.016) < 1e-9);
  assert.ok(Math.abs(particles.uniforms.uPointer.value.x - 1.25) < 1e-9);
  assert.ok(Math.abs(particles.uniforms.uPointer.value.y - -1.25) < 1e-9);

  const velocity = particles.materials.velocity;
  const position = particles.materials.position;
  assert.equal(velocity.uniforms.uDt, particles.uniforms.uDt);
  assert.equal(velocity.uniforms.uTime, particles.uniforms.uTime);
  assert.equal(velocity.uniforms.uPointer, particles.uniforms.uPointer);
  assert.equal(velocity.uniforms.uAttractors, particles.uniforms.uAttractors);
  assert.equal(velocity.uniforms.uAttractorCount, particles.uniforms.uAttractorCount);
  assert.equal(position.uniforms.uDt, particles.uniforms.uDt);
  assert.equal(position.uniforms.uVelocity.value, particles.targets.velocity.read.texture);
  assert.equal(particles.materials.points.uniforms.uPosition.value, particles.targets.position.read.texture);
  assert.ok(velocity.fragmentShader.includes(NOISE_GLSL), 'velocity pass embeds the vendored noise');
  assert.match(velocity.fragmentShader, /snoise\(/, 'curl noise advection samples snoise');

  const renders = renderer.calls.filter((call) => call.kind === 'render');
  assert.equal(renders.length, 2);
  assert.equal(renders[0].material, velocity);
  assert.equal(renders[1].material, position);
  assert.equal(renders[0].target, particles.targets.velocity.read, 'velocity swapped the freshly written target to read');
  assert.equal(renders[1].target, particles.targets.position.read, 'position swapped the freshly written target to read');
  particles.dispose();
});

test('dispose frees targets, materials and geometry exactly once and stops updates', () => {
  const renderer = fakeRenderer(fakeGl());
  const particles = createParticles({ renderer, count: 64, tier: 'high' });
  const counts = { position: [0, 0], velocity: [0, 0], geometry: 0, velocityMaterial: 0, positionMaterial: 0, pointsMaterial: 0 };
  particles.targets.position.targets.forEach((target, index) => {
    target.addEventListener('dispose', () => { counts.position[index] += 1; });
  });
  particles.targets.velocity.targets.forEach((target, index) => {
    target.addEventListener('dispose', () => { counts.velocity[index] += 1; });
  });
  particles.points.geometry.addEventListener('dispose', () => { counts.geometry += 1; });
  for (const name of ['velocity', 'position', 'points']) {
    const material = particles.materials[name];
    material.addEventListener('dispose', () => { counts[`${name}Material`] += 1; });
  }
  particles.update(0.016);
  particles.dispose();
  particles.dispose();
  assert.deepEqual(counts, {
    position: [1, 1],
    velocity: [1, 1],
    geometry: 1,
    velocityMaterial: 1,
    positionMaterial: 1,
    pointsMaterial: 1,
  });
  const rendersBefore = renderer.calls.filter((call) => call.kind === 'render').length;
  particles.update(0.016);
  assert.equal(renderer.calls.filter((call) => call.kind === 'render').length, rendersBefore);
});

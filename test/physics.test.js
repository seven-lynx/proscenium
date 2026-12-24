import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createSpring, createVerlet } from '../src/particles/physics.js';
import { createRapierWorldAdapter } from '../src/particles/rapier.js';

const REPO = fileURLToPath(new URL('..', import.meta.url));

test('spring energy decays over time and settles at the target', () => {
  const stiffness = 40;
  const mass = 1;
  const spring = createSpring({ stiffness, damping: 4, mass });
  const state = { position: 1, velocity: 0 };
  const energy = () => 0.5 * stiffness * state.position * state.position
    + 0.5 * mass * state.velocity * state.velocity;
  const initial = energy();
  for (let index = 0; index < 300; index += 1) spring.step(state, 0, 1 / 60);
  assert.ok(energy() < initial * 0.01, `energy ${energy()} decayed from ${initial}`);
  assert.ok(Math.abs(state.position) < 0.05, `position ${state.position} settled near 0`);
});

test('spring is deterministic for the same input sequence and mutates in place', () => {
  const sequence = [1 / 60, 1 / 30, 1 / 60, 0.05, 1 / 120, 1 / 60];
  const run = () => {
    const spring = createSpring({ stiffness: 30, damping: 2.5, mass: 2 });
    const position = { x: 1, y: 2, z: -1 };
    const velocity = { x: 0, y: -1, z: 0.5 };
    const state = { position, velocity };
    for (const dt of sequence) {
      const returned = spring.step(state, { x: 0, y: 0.5, z: 0 }, dt);
      assert.equal(returned, state, 'step mutates and returns the same state object');
      assert.equal(state.position, position, 'position object identity is reused');
      assert.equal(state.velocity, velocity, 'velocity object identity is reused');
    }
    return { x: position.x, y: position.y, z: position.z, vx: velocity.x, vy: velocity.y, vz: velocity.z };
  };
  const first = run();
  const second = run();
  assert.deepEqual(second, first, 'the same inputs produce the same final state');
});

test('verlet chain relaxes toward rest length and is deterministic', () => {
  const run = () => {
    const chain = createVerlet({
      count: 5,
      restLength: 0.5,
      iterations: 10,
      gravity: { x: 0, y: -9.8, z: 0 },
    });
    for (let index = 0; index < 30; index += 1) chain.step(1 / 60);
    return chain.nodes.map((node) => ({ x: node.x, y: node.y, z: node.z }));
  };
  const first = run();
  const second = run();
  assert.deepEqual(second, first, 'the chain integration is deterministic');
  assert.ok(Math.hypot(first[0].x, first[0].y, first[0].z) < 1e-9, 'the first node stays pinned');
  for (let index = 0; index < first.length - 1; index += 1) {
    const a = first[index];
    const b = first[index + 1];
    const distance = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    assert.ok(Math.abs(distance - 0.5) < 0.02, `segment ${index} length ${distance} stayed near 0.5`);
  }
});

test('rapier adapter only calls methods on the caller-supplied world', () => {
  const calls = [];
  const body = { id: 'body-1' };
  const world = {
    step(dt) { calls.push(['step', dt]); },
    addBody(value) { calls.push(['addBody', value]); },
    removeBody(value) { calls.push(['removeBody', value]); },
  };
  const adapter = createRapierWorldAdapter({ world });
  assert.equal(adapter.world, world);
  adapter.addBody(body);
  adapter.step(0.02);
  adapter.removeBody(body);
  assert.deepEqual(calls, [['addBody', body], ['step', 0.02], ['removeBody', body]]);
  assert.equal(adapter.disposed, false);
  adapter.dispose();
  assert.equal(adapter.disposed, true);
  assert.equal(adapter.step(0.02), false);
  assert.equal(calls.length, 3, 'disposed adapter leaves the world alone');
  assert.throws(() => createRapierWorldAdapter({}), TypeError);
});

function specifiers(text) {
  const found = [];
  for (const match of text.matchAll(/\bfrom\s+['"]([^'"]+)['"]/g)) found.push(match[1]);
  for (const match of text.matchAll(/\bimport\s*\(?\s*['"]([^'"]+)['"]/g)) found.push(match[1]);
  return found;
}

function importGraph(entry) {
  const seen = new Set();
  const files = [];
  const stack = [path.resolve(entry)];
  while (stack.length > 0) {
    const file = stack.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    files.push(file);
    for (const specifier of specifiers(readFileSync(file, 'utf8'))) {
      if (specifier.startsWith('.')) {
        const target = path.resolve(path.dirname(file), specifier);
        if (existsSync(target)) stack.push(target);
      } else {
        assert.ok(!/rapier/i.test(specifier), `${path.relative(REPO, file)} imports ${specifier}`);
      }
    }
  }
  return files;
}

test('rapier adapter is never imported from package entries and adds no dependency', () => {
  const pkg = JSON.parse(readFileSync(path.join(REPO, 'package.json'), 'utf8'));
  const deps = {
    ...(pkg.dependencies ?? {}),
    ...(pkg.devDependencies ?? {}),
    ...(pkg.peerDependencies ?? {}),
  };
  assert.deepEqual(Object.keys(deps).filter((name) => /rapier/i.test(name)), [], 'no rapier dependency');
  const adapterSource = readFileSync(path.join(REPO, 'src', 'particles', 'rapier.js'), 'utf8');
  assert.deepEqual(specifiers(adapterSource), [], 'the adapter imports nothing');
  const entries = [
    path.join(REPO, 'src', 'index.js'),
    path.join(REPO, 'src', 'particles', 'index.js'),
  ];
  for (const entry of entries) {
    const reachable = importGraph(entry);
    const offenders = reachable.filter((file) => path.basename(file) === 'rapier.js');
    assert.deepEqual(offenders, [], `${path.relative(REPO, entry)} cannot reach rapier.js`);
  }
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  applyLookAt,
  createCameraPath,
  createCameraRig,
  resolveParallax,
} from '../src/camera/index.js';

const KEYS = [
  { at: 0, position: { x: 0, y: 0, z: 4 }, target: { x: 0, y: 0, z: 0 } },
  { at: 2, position: { x: 2, y: 1, z: 2 }, target: { x: 1, y: 0, z: 0 }, ease: 'smooth' },
  { at: 4, position: { x: 4, y: 0, z: 0 }, target: { x: 2, y: 0, z: 0 } },
];

function fakeCamera() {
  const position = {
    x: 9,
    y: 9,
    z: 9,
    set(x, y, z) {
      this.x = x;
      this.y = y;
      this.z = z;
    },
  };
  const looks = [];
  return {
    position,
    looks,
    lookAt(x, y, z) {
      looks.push([x, y, z]);
    },
  };
}

test('createCameraPath samples clamped endpoints and linear segments', () => {
  const path = createCameraPath(KEYS);
  assert.equal(path.duration, 4);
  assert.equal(path.loop, false);
  assert.deepEqual(path.sample(-1).position, { x: 0, y: 0, z: 4 });
  assert.deepEqual(path.sample(0).target, { x: 0, y: 0, z: 0 });
  assert.deepEqual(path.sample(1).position, { x: 1, y: 0.5, z: 3 });
  assert.deepEqual(path.sample(3).position, { x: 3, y: 0.5, z: 1 });
  assert.deepEqual(path.sample(9).position, { x: 4, y: 0, z: 0 });
  assert.equal(path.sample(9).at, 4);
});

test('createCameraPath applies the outgoing ease and wraps looped time', () => {
  const path = createCameraPath(KEYS, { loop: true });
  assert.equal(path.loop, true);
  const middle = path.sample(1);
  assert.ok(Math.abs(middle.position.x - 1) < 1e-12);
  const eased = path.sample(0.5);
  assert.ok(Math.abs(eased.position.x - 0.5) < 1e-12);
  assert.ok(Math.abs(path.sample(5).position.x - 1) < 1e-12, 'loop wraps 5 to 1');
  assert.ok(Math.abs(path.sample(-1).position.x - 3) < 1e-12, 'loop wraps -1 to 3');
  const single = createCameraPath([{ at: 2, position: { x: 1, y: 2, z: 3 } }]);
  assert.equal(single.duration, 2);
  assert.deepEqual(single.sample(7), {
    position: { x: 1, y: 2, z: 3 },
    target: { x: 0, y: 0, z: 0 },
    at: 2,
  });
  const custom = createCameraPath([
    { at: 0, position: { x: 0, y: 0, z: 0 }, ease: (t) => t * t },
    { at: 2, position: { x: 2, y: 0, z: 0 } },
  ]);
  assert.equal(custom.sample(1).position.x, 0.5);
});

test('createCameraPath rejects invalid keys, options and sample times', () => {
  assert.throws(() => createCameraPath(), TypeError);
  assert.throws(() => createCameraPath([]), TypeError);
  assert.throws(() => createCameraPath('nope'), TypeError);
  assert.throws(() => createCameraPath(null), TypeError);
  assert.throws(() => createCameraPath(KEYS, null), TypeError);
  assert.throws(() => createCameraPath([null]), TypeError);
  assert.throws(() => createCameraPath([{ at: -1, position: { x: 0, y: 0, z: 0 } }]), TypeError);
  assert.throws(() => createCameraPath([{ at: Number.NaN, position: { x: 0, y: 0, z: 0 } }]), TypeError);
  assert.throws(() => createCameraPath([{ at: 0, position: { x: 0, y: 0 } }]), TypeError);
  assert.throws(() => createCameraPath([{ at: 0, position: { x: 0, y: 0, z: '0' } }]), TypeError);
  assert.throws(() => createCameraPath([{ at: 0, position: { x: 0, y: 0, z: 0 }, target: null }]), TypeError);
  assert.throws(() => createCameraPath([{ at: 0, position: { x: 0, y: 0, z: 0 }, ease: 'bounce' }]), TypeError);
  const path = createCameraPath(KEYS);
  assert.throws(() => path.sample('0'), TypeError);
  assert.throws(() => path.sample(Number.POSITIVE_INFINITY), TypeError);
});

test('applyLookAt writes the position and aim onto a caller camera', () => {
  const camera = fakeCamera();
  const returned = applyLookAt(camera, { x: 1, y: 2, z: 3 }, { x: 4, y: 5, z: 6 });
  assert.equal(returned, camera);
  assert.deepEqual({ x: camera.position.x, y: camera.position.y, z: camera.position.z }, { x: 1, y: 2, z: 3 });
  assert.deepEqual(camera.looks, [[4, 5, 6]]);

  const plain = { position: { x: 0, y: 0, z: 0 }, lookAt(x, y, z) { this.aim = { x, y, z }; } };
  applyLookAt(plain, { x: 7, y: 8, z: 9 }, { x: 0, y: 0, z: 0 });
  assert.deepEqual(plain.position, { x: 7, y: 8, z: 9 });
  assert.deepEqual(plain.aim, { x: 0, y: 0, z: 0 });

  const bare = { lookAt() {} };
  applyLookAt(bare, { x: 1, y: 1, z: 1 }, { x: 0, y: 0, z: 0 });
  assert.deepEqual(bare.position, { x: 1, y: 1, z: 1 });
});

test('applyLookAt rejects invalid cameras and vectors', () => {
  assert.throws(() => applyLookAt(null, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }), TypeError);
  assert.throws(() => applyLookAt({}, { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }), TypeError);
  assert.throws(() => applyLookAt(fakeCamera(), null, { x: 0, y: 0, z: 0 }), TypeError);
  assert.throws(() => applyLookAt(fakeCamera(), { x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: Number.NaN }), TypeError);
});

test('resolveParallax clamps the pointer and scales by amount', () => {
  assert.deepEqual(resolveParallax({ x: 1, y: -1 }, 0.5), { x: 0.5, y: -0.5, z: 0 });
  assert.deepEqual(resolveParallax({ x: 4, y: -9 }, 0.2), { x: 0.2, y: -0.2, z: 0 });
  assert.deepEqual(resolveParallax({}, 0.2), { x: 0, y: 0, z: 0 });
  assert.deepEqual(resolveParallax({ x: 0, y: 0 }), { x: 0, y: 0, z: 0 });
  assert.throws(() => resolveParallax(null), TypeError);
  assert.throws(() => resolveParallax({ x: '1', y: 0 }), TypeError);
  assert.throws(() => resolveParallax({ x: 0, y: Number.NaN }), TypeError);
  assert.throws(() => resolveParallax({ x: 0, y: 0 }, Number.NaN), TypeError);
});

test('createCameraRig samples the path with pointer parallax', () => {
  const rig = createCameraRig({ keys: KEYS, parallax: 0.5 });
  assert.equal(rig.parallax, 0.5);
  const frame = rig.sample(1, { pointer: { x: 1, y: -1 } });
  assert.deepEqual(frame.position, { x: 1 + 0.5, y: 0.5 - 0.5, z: 3 });
  assert.deepEqual(frame.target, { x: 0.5, y: 0, z: 0 });
  const plain = rig.sample(1);
  assert.deepEqual(plain.position, { x: 1, y: 0.5, z: 3 });
  const path = createCameraPath(KEYS);
  const fromPath = createCameraRig({ path, parallax: 0 });
  assert.deepEqual(fromPath.sample(2).position, path.sample(2).position);
  assert.equal(fromPath.path, path);
});

test('createCameraRig holds the static pose under reduced motion', () => {
  const staticPose = { position: { x: 5, y: 5, z: 5 }, target: { x: 1, y: 0, z: 0 } };
  const rig = createCameraRig({ keys: KEYS, staticPose, parallax: 1 });
  const held = rig.sample(3, { reducedMotion: true, pointer: { x: 1, y: 1 } });
  assert.deepEqual(held, staticPose);
  const fallback = createCameraRig({ keys: KEYS, parallax: 1 });
  assert.deepEqual(fallback.sample(3, { reducedMotion: true, pointer: { x: 1, y: 0 } }).position, { x: 0, y: 0, z: 4 });
  const camera = fakeCamera();
  rig.apply(camera, 3, { reducedMotion: true });
  assert.deepEqual({ x: camera.position.x, y: camera.position.y, z: camera.position.z }, { x: 5, y: 5, z: 5 });
  assert.deepEqual(camera.looks, [[1, 0, 0]]);
  const moved = rig.apply(camera, 1, { pointer: { x: 0, y: 0 } });
  assert.equal(moved, camera);
  assert.deepEqual(camera.looks[1], [0.5, 0, 0]);
});

test('createCameraRig rejects invalid options and state', () => {
  assert.throws(() => createCameraRig(null), TypeError);
  assert.throws(() => createCameraRig(), TypeError);
  assert.throws(() => createCameraRig({ keys: [] }), TypeError);
  assert.throws(() => createCameraRig({ keys: KEYS, staticPose: 'pose' }), TypeError);
  assert.throws(() => createCameraRig({ keys: KEYS, staticPose: { position: { x: 0, y: 0 } } }), TypeError);
  assert.throws(() => createCameraRig({ keys: KEYS, parallax: -1 }), TypeError);
  assert.throws(() => createCameraRig({ keys: KEYS, parallax: Number.NaN }), TypeError);
  const rig = createCameraRig({ keys: KEYS });
  assert.throws(() => rig.sample(0, null), TypeError);
});

test('the camera module imports no three and constructs no camera or scene objects', () => {
  const source = readFileSync(new URL('../src/camera/index.js', import.meta.url), 'utf8');
  assert.ok(!/from\s+['"]three/.test(source), 'no three import');
  assert.ok(!/\bnew\s+(?:THREE\.)?(?:PerspectiveCamera|OrthographicCamera|Camera|Scene|Mesh|Material)\b/.test(source),
    'no camera or scene construction');
});

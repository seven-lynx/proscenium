import assert from 'node:assert/strict';
import test from 'node:test';
import { createOrbitCamera } from '../src/input/orbit.js';

function fakeCamera() {
  return {
    position: { x: 0, y: 0, z: 0 },
    looked: null,
    lookAt(x, y, z) {
      this.looked = [x, y, z];
    },
  };
}

function fakePointer() {
  return {
    position: { x: 0, y: 0 },
    normalized: { x: 0, y: 0 },
    dragging: false,
    down: false,
    wheel: { deltaX: 0, deltaY: 0, deltaZ: 0 },
    pinch: 0,
  };
}

const radius = (camera, target = { x: 0, y: 0, z: 0 }) => Math.hypot(
  camera.position.x - target.x,
  camera.position.y - target.y,
  camera.position.z - target.z,
);

test('drag orbits the camera and damping is frame-normalized', () => {
  const camera = fakeCamera();
  const pointer = fakePointer();
  pointer.down = true;
  pointer.dragging = true;
  const orbit = createOrbitCamera({ camera, pointer, distance: 5 });
  orbit.update(1 / 60);
  const settled = { ...camera.position };
  assert.ok(Math.abs(radius(camera) - 5) < 1e-9);
  assert.deepEqual(camera.looked, [0, 0, 0]);

  pointer.position.x = 10;
  orbit.update(1 / 60);
  assert.notDeepEqual({ ...camera.position }, settled);
  assert.ok(Math.abs(radius(camera) - 5) < 1e-9);
  const afterDrag = { ...camera.position };
  orbit.update(1 / 60);
  assert.notDeepEqual({ ...camera.position }, afterDrag);

  const fastCamera = fakeCamera();
  const fastPointer = fakePointer();
  fastPointer.dragging = true;
  fastPointer.position.x = 10;
  createOrbitCamera({ camera: fastCamera, pointer: fastPointer, distance: 5 }).update(1 / 60);

  const slowCamera = fakeCamera();
  const slowPointer = fakePointer();
  slowPointer.dragging = true;
  slowPointer.position.x = 10;
  const slow = createOrbitCamera({ camera: slowCamera, pointer: slowPointer, distance: 5 });
  slow.update(1 / 120);
  slow.update(1 / 120);
  assert.ok(Math.abs(fastCamera.position.x - slowCamera.position.x) < 1e-12);
  assert.ok(Math.abs(fastCamera.position.z - slowCamera.position.z) < 1e-12);
});

test('wheel zoom is clamped to minDistance and maxDistance', () => {
  const camera = fakeCamera();
  const pointer = fakePointer();
  const orbit = createOrbitCamera({ camera, pointer, distance: 5, minDistance: 2, maxDistance: 8 });
  pointer.wheel.deltaY = -1e6;
  for (let index = 0; index < 200; index += 1) orbit.update(1 / 60);
  assert.ok(radius(camera) >= 2 - 1e-6, `radius ${radius(camera)} is clamped above minDistance`);
  assert.ok(radius(camera) < 2.001, 'zoom reaches the clamp');
  assert.equal(pointer.wheel.deltaY, 0, 'wheel delta is consumed');

  pointer.wheel.deltaY = 1e6;
  for (let index = 0; index < 200; index += 1) orbit.update(1 / 60);
  assert.ok(radius(camera) <= 8 + 1e-6, `radius ${radius(camera)} is clamped below maxDistance`);
  assert.ok(radius(camera) > 7.999, 'zoom reaches the upper clamp');
});

test('pinch zoom changes distance and clamps at the minimum', () => {
  const camera = fakeCamera();
  const pointer = fakePointer();
  const orbit = createOrbitCamera({ camera, pointer, distance: 5, minDistance: 2, maxDistance: 8 });
  pointer.pinch = 100;
  orbit.update(1 / 60);
  pointer.pinch = 200;
  for (let index = 0; index < 200; index += 1) orbit.update(1 / 60);
  assert.ok(Math.abs(radius(camera) - 2.5) < 1e-3);

  pointer.pinch = 100000;
  for (let index = 0; index < 200; index += 1) orbit.update(1 / 60);
  assert.ok(radius(camera) >= 2 - 1e-6, `pinch radius ${radius(camera)} is clamped above minDistance`);
  assert.ok(radius(camera) < 2.001);
});

test('the static and paused tiers freeze the controller', () => {
  for (const tier of ['static', 'paused']) {
    const camera = fakeCamera();
    const pointer = fakePointer();
    pointer.dragging = true;
    pointer.position.x = 50;
    pointer.wheel.deltaY = -500;
    const orbit = createOrbitCamera({ camera, pointer, tier });
    orbit.update(1 / 60);
    orbit.update(1 / 60);
    assert.deepEqual(camera.position, { x: 0, y: 0, z: 0 });
    assert.equal(camera.looked, null);
  }

  const pausedCamera = fakeCamera();
  const pausedPointer = fakePointer();
  pausedPointer.dragging = true;
  pausedPointer.position.x = 50;
  createOrbitCamera({ camera: pausedCamera, pointer: pausedPointer, tier: { paused: true } }).update(1 / 60);
  assert.deepEqual(pausedCamera.position, { x: 0, y: 0, z: 0 });
});

test('idle parallax shifts the view only when enabled', () => {
  const plainCamera = fakeCamera();
  const parallaxCamera = fakeCamera();
  const makePointer = () => {
    const pointer = fakePointer();
    pointer.normalized.x = 1;
    return pointer;
  };
  createOrbitCamera({ camera: plainCamera, pointer: makePointer(), distance: 5 }).update(1 / 60);
  createOrbitCamera({ camera: parallaxCamera, pointer: makePointer(), distance: 5, parallax: 0.5 }).update(1 / 60);
  assert.notEqual(parallaxCamera.position.x, plainCamera.position.x);
  assert.notEqual(parallaxCamera.position.z, plainCamera.position.z);
});

test('dispose stops further updates', () => {
  const camera = fakeCamera();
  const pointer = fakePointer();
  const orbit = createOrbitCamera({ camera, pointer, distance: 5 });
  orbit.update(1 / 60);
  const frozen = { ...camera.position };
  orbit.dispose();
  pointer.dragging = true;
  pointer.position.x = 100;
  pointer.wheel.deltaY = -100;
  orbit.update(1 / 60);
  assert.deepEqual({ ...camera.position }, frozen);
});

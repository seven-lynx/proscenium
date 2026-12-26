import assert from 'node:assert/strict';
import test from 'node:test';
import { createPointer } from '../src/input/index.js';

function fakeTarget(rect = { left: 10, top: 20, width: 200, height: 100 }) {
  const listeners = new Map();
  const captures = [];
  const releases = [];
  return {
    style: { pointerEvents: 'auto' },
    listeners,
    captures,
    releases,
    addEventListener(type, fn, options) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push({ fn, options });
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type) ?? [];
      listeners.set(type, list.filter((entry) => entry.fn !== fn));
    },
    dispatch(type, event) {
      for (const entry of listeners.get(type) ?? []) entry.fn(event);
    },
    getBoundingClientRect() {
      return rect;
    },
    setPointerCapture(id) {
      captures.push(id);
    },
    releasePointerCapture(id) {
      releases.push(id);
    },
  };
}

function event(pointerId, clientX, clientY, timeStamp) {
  let prevented = false;
  return {
    pointerId,
    clientX,
    clientY,
    timeStamp,
    preventDefault() {
      prevented = true;
    },
    get prevented() {
      return prevented;
    },
  };
}

test('pointer move reports target-local position, normalized pair, delta and velocity', () => {
  const target = fakeTarget();
  const pointer = createPointer(target);
  assert.deepEqual(pointer.position, { x: 0, y: 0 });
  assert.deepEqual(pointer.normalized, { x: 0, y: 0 });

  target.dispatch('pointerdown', event(1, 10, 20, 0));
  target.dispatch('pointermove', event(1, 110, 45, 100));
  assert.deepEqual({ ...pointer.position }, { x: 100, y: 25 });
  assert.deepEqual({ ...pointer.normalized }, { x: 0, y: 0.5 });
  assert.deepEqual({ ...pointer.delta }, { x: 100, y: 25 });
  assert.deepEqual({ ...pointer.velocity }, { x: 1000, y: 250 });

  target.dispatch('pointermove', event(1, 300, 120, 200));
  assert.deepEqual({ ...pointer.position }, { x: 290, y: 100 });
  assert.deepEqual({ ...pointer.normalized }, { x: 1, y: -1 });
  pointer.destroy();
});

test('pointer down captures, drag passes the threshold and up releases', () => {
  const target = fakeTarget();
  const pointer = createPointer(target);
  target.dispatch('pointerdown', event(7, 20, 30, 0));
  assert.equal(pointer.down, true);
  assert.equal(pointer.dragging, false);
  assert.deepEqual(target.captures, [7]);

  target.dispatch('pointermove', event(7, 22, 31, 10));
  assert.equal(pointer.dragging, false);
  target.dispatch('pointermove', event(7, 40, 31, 20));
  assert.equal(pointer.dragging, true);

  target.dispatch('pointerup', event(7, 40, 31, 30));
  assert.equal(pointer.down, false);
  assert.equal(pointer.dragging, false);
  assert.deepEqual(target.releases, [7]);
  pointer.destroy();
});

test('wheel normalizes delta modes to pixels on a passive listener without preventDefault', () => {
  const target = fakeTarget({ left: 0, top: 0, width: 200, height: 100 });
  const pointer = createPointer(target);
  const entry = target.listeners.get('wheel')?.[0];
  assert.ok(entry, 'wheel listener is registered');
  assert.equal(entry.options?.passive, true, 'wheel listener is passive');

  const pixel = { deltaMode: 0, deltaX: 2, deltaY: 5, deltaZ: 1, preventDefault() { this.prevented = true; } };
  target.dispatch('wheel', pixel);
  assert.deepEqual({ ...pointer.wheel }, { deltaX: 2, deltaY: 5, deltaZ: 1 });
  assert.notEqual(pixel.prevented, true, 'wheel never prevents default');

  const line = { deltaMode: 1, deltaX: 0, deltaY: 3, deltaZ: 0 };
  target.dispatch('wheel', line);
  assert.deepEqual({ ...pointer.wheel }, { deltaX: 0, deltaY: 120, deltaZ: 0 }, 'three lines at 40 px each');

  const page = { deltaMode: 2, deltaX: 0, deltaY: 2, deltaZ: 0 };
  target.dispatch('wheel', page);
  assert.deepEqual({ ...pointer.wheel }, { deltaX: 0, deltaY: 200, deltaZ: 0 });
  pointer.destroy();
});

test('two active pointers compute pinch distance and clear it on release', () => {
  const target = fakeTarget();
  const pointer = createPointer(target);
  target.dispatch('pointerdown', event(1, 10, 20, 0));
  target.dispatch('pointerdown', event(2, 40, 60, 10));
  assert.equal(pointer.pinch, 50);
  target.dispatch('pointermove', event(2, 10, 60, 20));
  assert.equal(pointer.pinch, 40);
  target.dispatch('pointerup', event(2, 10, 60, 30));
  assert.equal(pointer.pinch, 0);
  assert.equal(pointer.down, true);
  pointer.destroy();
});

test('pointer-events none makes the target ignore pointer and wheel events', () => {
  const target = fakeTarget();
  target.style.pointerEvents = 'none';
  const pointer = createPointer(target);
  target.dispatch('pointerdown', event(1, 50, 50, 0));
  target.dispatch('pointermove', event(1, 100, 80, 10));
  target.dispatch('wheel', { deltaMode: 0, deltaX: 0, deltaY: 10, deltaZ: 0 });
  assert.equal(pointer.down, false);
  assert.deepEqual({ ...pointer.position }, { x: 0, y: 0 });
  assert.equal(pointer.wheel.deltaY, 0);
  pointer.destroy();
});

test('destroy removes every listener, releases captures and is idempotent', () => {
  const target = fakeTarget();
  const pointer = createPointer(target);
  target.dispatch('pointerdown', event(1, 20, 20, 0));
  pointer.destroy();
  for (const list of target.listeners.values()) assert.equal(list.length, 0);
  assert.deepEqual(target.releases, [1]);
  assert.equal(pointer.down, false);
  target.dispatch('pointermove', event(1, 100, 80, 10));
  assert.deepEqual({ ...pointer.position }, { x: 10, y: 0 });
  pointer.destroy();
});

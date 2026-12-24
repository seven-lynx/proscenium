import assert from 'node:assert/strict';
import test from 'node:test';
import { bindHoverSelect, createIdPicker, pick } from '../src/input/pick.js';

test('pick raycasts from normalized pointer coordinates and returns the first stable id', () => {
  const calls = [];
  const camera = { name: 'camera' };
  const raycaster = {
    setFromCamera(point, cam) {
      calls.push({ point, cam });
    },
    intersectObjects(targets) {
      assert.equal(targets.length, 1);
      return [
        { object: { userData: {} } },
        { object: { userData: { pickId: 5 } } },
        { object: { userData: { pickId: 9 } } },
      ];
    },
  };
  const pointer = { normalized: { x: 0.5, y: -0.25 } };
  assert.equal(pick({ raycaster, targets: [{}], pointer, camera }), 5);
  assert.deepEqual(calls, [{ point: { x: 0.5, y: -0.25 }, cam: camera }]);
});

test('pick skips hits without a pickId and returns null when nothing is hit', () => {
  const raycaster = {
    setFromCamera() {},
    intersectObjects() {
      return [{ object: { userData: {} } }];
    },
  };
  assert.equal(pick({ raycaster, targets: [{}], pointer: { x: 0, y: 0 } }), null);
  raycaster.intersectObjects = () => [];
  assert.equal(pick({ raycaster, targets: [{}], pointer: { x: 0, y: 0 } }), null);
});

function fakeIdPickerScene() {
  const originals = [
    { material: { name: 'a' }, userData: { pickId: 3 } },
    { material: { name: 'b' }, userData: { pickId: 7 } },
  ];
  return {
    meshes: originals,
    scene: {
      traverse(fn) {
        for (const mesh of originals) fn(mesh);
      },
    },
  };
}

function fakeRenderer(scene) {
  let pixel = [0, 0, 0, 255];
  const stats = { renders: 0, reads: 0 };
  return {
    stats,
    setPixel(value) {
      pixel = value;
    },
    setRenderTarget() {},
    getRenderTarget() {
      return null;
    },
    render() {
      stats.renders += 1;
      let material = null;
      scene.traverse((object) => {
        if (!material && object.material?.color) material = object.material;
      });
      if (material) {
        const color = material.color;
        pixel = [
          Math.round(color.r * 255),
          Math.round(color.g * 255),
          Math.round(color.b * 255),
          255,
        ];
      }
    },
    readRenderTargetPixels(target, x, y, width, height, out) {
      stats.reads += 1;
      out.set(pixel);
    },
  };
}

test('id picker renders flat colours, reads back the pixel and restores materials', () => {
  const { meshes, scene } = fakeIdPickerScene();
  const renderer = fakeRenderer(scene);
  const picker = createIdPicker({ renderer, scene, camera: {}, size: { width: 8, height: 8 } });
  assert.equal(picker.pick({ x: 0, y: 0 }), 3);
  assert.equal(renderer.stats.renders, 1);
  assert.equal(renderer.stats.reads, 1);
  assert.deepEqual(meshes[0].material, { name: 'a' });
  assert.deepEqual(meshes[1].material, { name: 'b' });

  meshes[0].userData = {};
  meshes[1].userData = {};
  renderer.setPixel([0, 0, 0, 255]);
  assert.equal(picker.pick({ x: 0, y: 0 }), null);
  picker.dispose();
  assert.equal(picker.pick({ x: 0, y: 0 }), null);
});

test('id picker throttles move reads, reads immediately on click and skips the static tier', () => {
  const { scene } = fakeIdPickerScene();
  const renderer = fakeRenderer(scene);
  const picker = createIdPicker({ renderer, scene, camera: {}, size: 4, throttle: 100 });
  assert.equal(picker.pick({ x: 0, y: 0 }, { move: true, now: 1000 }), 3);
  assert.equal(picker.pick({ x: 0, y: 0 }, { move: true, now: 1050 }), null);
  assert.equal(renderer.stats.reads, 1);
  assert.equal(picker.pick({ x: 0, y: 0 }, { now: 1050 }), 3);
  assert.equal(renderer.stats.reads, 2);
  assert.equal(picker.pick({ x: 0, y: 0 }, { move: true, now: 1100 }), 3);

  const staticRenderer = fakeRenderer(scene);
  const frozen = createIdPicker({ renderer: staticRenderer, scene, camera: {}, size: 4, tier: 'static' });
  assert.equal(frozen.pick({ x: 0, y: 0 }), null);
  assert.equal(staticRenderer.stats.renders, 0);
});

function fakeProxy(id) {
  const attrs = {};
  return {
    dataset: { pickId: String(id) },
    attrs,
    getAttribute(name) {
      return name === 'data-pick-id' ? String(id) : attrs[name];
    },
    setAttribute(name, value) {
      attrs[name] = String(value);
    },
  };
}

function fakeRoot() {
  const listeners = new Map();
  const proxies = [];
  return {
    listeners,
    proxies,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      listeners.set(type, (listeners.get(type) ?? []).filter((entry) => entry !== fn));
    },
    dispatch(type, event) {
      for (const fn of [...(listeners.get(type) ?? [])]) fn(event);
    },
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 100, height: 100 };
    },
    querySelectorAll(selector) {
      return selector === '[data-pick-id]' ? proxies : [];
    },
    matches() {
      return false;
    },
  };
}

test('bindHoverSelect hovers, selects on click and keeps aria-pressed on proxies', () => {
  const root = fakeRoot();
  const first = fakeProxy(1);
  const second = fakeProxy(2);
  root.proxies.push(first, second);
  const hover = [];
  const selected = [];
  const calls = [];
  const picker = {
    pick(point, options) {
      calls.push({ point, options });
      return 2;
    },
  };
  const binding = bindHoverSelect({
    picker,
    root,
    onHover: (id) => hover.push(id),
    onSelect: (id) => selected.push(id),
  });

  root.dispatch('pointermove', { clientX: 75, clientY: 25 });
  root.dispatch('pointermove', { clientX: 76, clientY: 25 });
  assert.deepEqual(hover, [2]);
  assert.deepEqual(calls[0], { point: { x: 0.5, y: 0.5 }, options: { move: true } });

  root.dispatch('click', { clientX: 75, clientY: 25, target: root });
  assert.deepEqual(selected, [2]);
  assert.equal(first.attrs['aria-pressed'], 'false');
  assert.equal(second.attrs['aria-pressed'], 'true');
  binding.destroy();
});

test('bindHoverSelect selects focused proxies with Enter or Space and updates aria-pressed', () => {
  const root = fakeRoot();
  const first = fakeProxy(1);
  const second = fakeProxy(2);
  root.proxies.push(first, second);
  const selected = [];
  const binding = bindHoverSelect({
    picker: { pick: () => 2 },
    root,
    onSelect: (id) => selected.push(id),
  });

  let prevented = false;
  root.dispatch('keydown', {
    key: 'Enter',
    target: second,
    preventDefault() {
      prevented = true;
    },
  });
  assert.equal(prevented, true);
  assert.deepEqual(selected, ['2']);
  assert.equal(second.attrs['aria-pressed'], 'true');
  assert.equal(first.attrs['aria-pressed'], 'false');

  root.dispatch('keydown', { key: ' ', target: first });
  assert.deepEqual(selected, ['2', '1']);
  assert.equal(first.attrs['aria-pressed'], 'true');
  assert.equal(second.attrs['aria-pressed'], 'false');

  root.dispatch('keydown', { key: 'Tab', target: first });
  assert.deepEqual(selected, ['2', '1']);
  binding.destroy();
});

test('destroy removes hover, click and key listeners', () => {
  const root = fakeRoot();
  const proxy = fakeProxy(1);
  root.proxies.push(proxy);
  const hover = [];
  const selected = [];
  const binding = bindHoverSelect({
    picker: { pick: () => 1 },
    root,
    onHover: (id) => hover.push(id),
    onSelect: (id) => selected.push(id),
  });
  binding.destroy();
  for (const list of root.listeners.values()) assert.equal(list.length, 0);
  root.dispatch('pointermove', { clientX: 50, clientY: 50 });
  root.dispatch('click', { target: root });
  root.dispatch('keydown', { key: 'Enter', target: proxy });
  assert.deepEqual(hover, []);
  assert.deepEqual(selected, []);
});

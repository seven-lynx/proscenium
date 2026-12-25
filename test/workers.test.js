import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import {
  DECODE_FORMATS,
  WORKER_KINDS,
  createWorkerPool,
  decodeJob,
  decodePixels,
  resolveWorkersTier,
  serveWorker,
  simulationJob,
  simulateSteps,
  transferList,
  workersSettings,
} from '../src/workers/index.js';

const close = (actual, expected, tolerance = 1e-5) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} should be within ${tolerance} of ${expected}`,
  );
};

function createFakeWorker({ onPost } = {}) {
  const listeners = new Map();
  let terminated = false;
  const worker = {
    posted: [],
    terminated: 0,
    get isTerminated() {
      return terminated;
    },
    addEventListener(type, handler) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(handler);
    },
    removeEventListener(type, handler) {
      listeners.get(type)?.delete(handler);
    },
    postMessage(message, transfer) {
      worker.posted.push({ message, transfer });
      if (onPost) onPost(message, transfer, worker);
    },
    terminate() {
      if (!terminated) {
        terminated = true;
        worker.terminated += 1;
      }
    },
    emit(type, event) {
      for (const handler of [...(listeners.get(type) ?? [])]) handler(event);
    },
    respond(message, result) {
      worker.emit('message', { data: { id: message.id, result } });
    },
    respondError(message, text) {
      worker.emit('message', { data: { id: message.id, error: { message: text } } });
    },
    fail(text = 'boom') {
      worker.emit('error', { message: text });
    },
    failMessage(text = 'bad clone') {
      worker.emit('messageerror', { message: text });
    },
  };
  return worker;
}

function createScope() {
  const listeners = new Set();
  const sent = [];
  return {
    sent,
    postMessage(message, transfer) {
      sent.push({ message, transfer });
    },
    addEventListener(type, handler) {
      if (type === 'message') listeners.add(handler);
    },
    removeEventListener(type, handler) {
      if (type === 'message') listeners.delete(handler);
    },
    emitMessage(message) {
      for (const handler of [...listeners]) handler({ data: message });
    },
    listenerCount() {
      return listeners.size;
    },
  };
}

function createBridgedWorker() {
  const workerListeners = new Map();
  const scopeListeners = new Set();
  const sent = [];
  const worker = {
    sent,
    terminated: 0,
    addEventListener(type, handler) {
      if (!workerListeners.has(type)) workerListeners.set(type, new Set());
      workerListeners.get(type).add(handler);
    },
    removeEventListener(type, handler) {
      workerListeners.get(type)?.delete(handler);
    },
    postMessage(message, transfer) {
      sent.push({ message, transfer });
      for (const handler of [...scopeListeners]) handler({ data: message });
    },
    terminate() {
      worker.terminated += 1;
    },
    emitWorkerMessage(message) {
      for (const handler of [...(workerListeners.get('message') ?? [])]) {
        handler({ data: message });
      }
    },
  };
  const scope = {
    postMessage(message, transfer) {
      worker.emitWorkerMessage(message);
    },
    addEventListener(type, handler) {
      if (type === 'message') scopeListeners.add(handler);
    },
    removeEventListener(type, handler) {
      if (type === 'message') scopeListeners.delete(handler);
    },
  };
  return { worker, scope };
}

test('resolveWorkersTier maps tiers to stable worker budgets', () => {
  assert.deepEqual(resolveWorkersTier(), {
    quality: 'high',
    maxWorkers: 4,
    maxQueue: 32,
    maxDecodeBytes: 8_388_608,
    maxSimulationSteps: 4096,
    enabled: true,
  });
  assert.deepEqual(resolveWorkersTier('medium'), {
    quality: 'medium',
    maxWorkers: 2,
    maxQueue: 16,
    maxDecodeBytes: 2_097_152,
    maxSimulationSteps: 1024,
    enabled: true,
  });
  assert.deepEqual(resolveWorkersTier('low'), {
    quality: 'low',
    maxWorkers: 1,
    maxQueue: 8,
    maxDecodeBytes: 524_288,
    maxSimulationSteps: 256,
    enabled: true,
  });
  assert.equal(resolveWorkersTier({ tier: 'medium' }).maxWorkers, 2);
  assert.equal(resolveWorkersTier({ quality: 'low' }).maxQueue, 8);
  for (const tier of ['static', 'paused', 'unavailable', 'reduced']) {
    assert.equal(resolveWorkersTier(tier).quality, 'low');
    assert.equal(resolveWorkersTier(tier).maxWorkers, 1);
  }
  assert.equal(resolveWorkersTier('unknown').quality, 'high');
  assert.notEqual(resolveWorkersTier('high'), resolveWorkersTier('high'));
});

test('workersSettings validates and clamps the worker descriptor', () => {
  assert.deepEqual(workersSettings(), {
    enabled: true,
    poolSize: 2,
    maxQueue: 16,
    timeout: 5000,
    transfer: true,
    fallback: true,
  });
  assert.deepEqual(workersSettings({
    enabled: false,
    poolSize: 99,
    maxQueue: 100,
    timeout: 999_999,
    transfer: false,
    fallback: false,
  }), {
    enabled: false,
    poolSize: 8,
    maxQueue: 64,
    timeout: 60_000,
    transfer: false,
    fallback: false,
  });
  assert.deepEqual(workersSettings({
    poolSize: 0,
    maxQueue: -3,
    timeout: 0,
  }), {
    enabled: true,
    poolSize: 1,
    maxQueue: 1,
    timeout: 1,
    transfer: true,
    fallback: true,
  });
  assert.equal(workersSettings({ poolSize: 3.9 }).poolSize, 3);
  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => workersSettings(bad), TypeError);
  }
  for (const bad of ['yes', 1, null]) {
    assert.throws(() => workersSettings({ enabled: bad }), TypeError);
    assert.throws(() => workersSettings({ transfer: bad }), TypeError);
    assert.throws(() => workersSettings({ fallback: bad }), TypeError);
  }
  for (const bad of [null, '2', Number.NaN, Infinity]) {
    assert.throws(() => workersSettings({ poolSize: bad }), TypeError);
    assert.throws(() => workersSettings({ maxQueue: bad }), TypeError);
    assert.throws(() => workersSettings({ timeout: bad }), TypeError);
  }
});

test('transferList collects unique buffers in order and skips shared buffers', () => {
  const first = new ArrayBuffer(8);
  const second = new ArrayBuffer(4);
  const shared = new SharedArrayBuffer(8);
  const view = new Uint16Array(first, 2, 2);
  const otherView = new DataView(second);
  const nested = {
    a: view,
    b: [second, { c: otherView }, 'label', 7],
    d: new Map([['x', new Uint8Array(first)]]),
    e: new Set([new Uint8Array(second), new Uint8Array(shared)]),
    f: new Uint8Array(shared),
    g: null,
  };
  nested.self = nested;
  assert.deepEqual(transferList(nested), [first, second]);
  assert.deepEqual(transferList([shared, view, shared]), [first]);
  assert.deepEqual(transferList(first), [first]);
  assert.deepEqual(transferList(view), [first]);
  assert.deepEqual(transferList(shared), []);
  assert.deepEqual(transferList(null), []);
  assert.deepEqual(transferList(undefined), []);
  assert.throws(() => transferList('x'), TypeError);
  assert.throws(() => transferList(5), TypeError);
});

test('decodeJob validates input and carries an explicit transfer list', () => {
  const buffer = new ArrayBuffer(16);
  const view = new Uint8Array(buffer, 4, 8);
  const job = decodeJob(view, { width: 2, height: 1, format: ' RGBA8 ' });
  assert.deepEqual(job, {
    kind: 'decode',
    payload: {
      buffer,
      byteOffset: 4,
      byteLength: 8,
      width: 2,
      height: 1,
      format: 'rgba8',
    },
    transfer: [buffer],
  });
  assert.equal(job.payload.buffer, buffer);

  const raw = new Uint8Array(8);
  const defaultJob = decodeJob(raw, { width: 2, height: 1 });
  assert.equal(defaultJob.payload.format, 'rgba8');
  assert.equal(defaultJob.payload.byteOffset, 0);
  assert.equal(defaultJob.payload.byteLength, 8);
  assert.deepEqual(defaultJob.transfer, [raw.buffer]);

  const rgb = decodeJob(new ArrayBuffer(4), { width: 2, height: 1, format: 'rgb565' });
  assert.equal(rgb.payload.format, 'rgb565');
  const gray = decodeJob(new ArrayBuffer(6), { width: 2, height: 3, format: 'gray8' });
  assert.equal(gray.payload.format, 'gray8');

  assert.throws(() => decodeJob(new ArrayBuffer(4), { width: 2, height: 1 }), TypeError);
  assert.throws(() => decodeJob(new ArrayBuffer(8), { width: 2, height: 1, format: 'webp' }), TypeError);
  assert.throws(() => decodeJob(new ArrayBuffer(8), { width: 0, height: 1 }), TypeError);
  assert.throws(() => decodeJob(new ArrayBuffer(8), { width: 1, height: 1.5 }), TypeError);
  assert.throws(() => decodeJob(new ArrayBuffer(8)), TypeError);
  assert.throws(() => decodeJob(new SharedArrayBuffer(8), { width: 1, height: 1, format: 'gray8' }), TypeError);
  assert.throws(
    () => decodeJob(new Uint8Array(new SharedArrayBuffer(8)), { width: 1, height: 1, format: 'gray8' }),
    TypeError,
  );
  assert.throws(() => decodeJob('buffer', { width: 1, height: 1 }), TypeError);
  assert.throws(() => decodeJob(new ArrayBuffer(8), null), TypeError);

  const tooBig = new ArrayBuffer(524_289);
  assert.throws(
    () => decodeJob(tooBig, { width: 524_289, height: 1, format: 'gray8', tier: 'low' }),
    RangeError,
  );
  const fits = decodeJob(new ArrayBuffer(524_288), {
    width: 524_288,
    height: 1,
    format: 'gray8',
    tier: 'low',
  });
  assert.equal(fits.payload.byteLength, 524_288);
});

test('simulationJob validates state and carries a deduplicated transfer list', () => {
  const positions = new Float32Array([0, 0, 0, 1, 2, 3]);
  const velocities = new Float32Array(6);
  const job = simulationJob({ positions, velocities }, {
    steps: 3,
    dt: 0.25,
    gravity: [0, -9.8, 0],
    drag: 0.1,
    dimensions: 3,
    tier: 'high',
  });
  assert.equal(job.kind, 'simulation');
  assert.deepEqual(job.payload, {
    positions,
    velocities,
    dimensions: 3,
    dt: 0.25,
    steps: 3,
    gravity: [0, -9.8, 0],
    drag: 0.1,
  });
  assert.equal(job.payload.positions, positions);
  assert.equal(job.payload.velocities, velocities);
  assert.deepEqual(job.transfer, [positions.buffer, velocities.buffer]);

  const shared = new ArrayBuffer(24);
  const sharedPositions = new Float32Array(shared, 0, 3);
  const sharedVelocities = new Float32Array(shared, 12, 3);
  const sharedJob = simulationJob(
    { positions: sharedPositions, velocities: sharedVelocities },
    { dimensions: 3 },
  );
  assert.deepEqual(sharedJob.transfer, [shared]);
  assert.equal(sharedJob.payload.dt, 1 / 60);
  assert.deepEqual(sharedJob.payload.gravity, [0, 0, 0]);
  assert.equal(sharedJob.payload.drag, 0);
  assert.equal(sharedJob.payload.steps, 1);

  const double = simulationJob({
    positions: new Float64Array([1, 2, 3, 4]),
    velocities: new Float64Array(4),
  }, { dimensions: 2 });
  assert.equal(double.payload.dimensions, 2);

  assert.throws(() => simulationJob(null), TypeError);
  assert.throws(() => simulationJob({ positions: [0, 0, 0], velocities: new Float32Array(3) }), TypeError);
  assert.throws(() => simulationJob({
    positions,
    velocities: new Float64Array(3),
  }), TypeError);
  assert.throws(() => simulationJob({
    positions: new Float32Array(0),
    velocities: new Float32Array(0),
  }), TypeError);
  assert.throws(() => simulationJob({
    positions: new Float32Array(4),
    velocities: new Float32Array(4),
  }), TypeError);
  assert.throws(() => simulationJob({ positions, velocities }, { dimensions: 4 }), TypeError);
  assert.throws(() => simulationJob({ positions, velocities }, { dimensions: 1 }), TypeError);
  assert.throws(() => simulationJob({ positions, velocities }, { dt: 0 }), TypeError);
  assert.throws(() => simulationJob({ positions, velocities }, { dt: -1 }), TypeError);
  assert.throws(() => simulationJob({ positions, velocities }, { dt: Number.NaN }), TypeError);
  assert.throws(() => simulationJob({ positions, velocities }, { steps: 0 }), TypeError);
  assert.throws(() => simulationJob({ positions, velocities }, { steps: 1.5 }), TypeError);
  assert.throws(() => simulationJob({ positions, velocities }, { gravity: [0, 0] }), TypeError);
  assert.throws(() => simulationJob({ positions, velocities }, { gravity: [0, Number.NaN, 0] }), TypeError);
  assert.throws(() => simulationJob({ positions, velocities }, { drag: -1 }), TypeError);
  assert.throws(() => simulationJob({ positions, velocities }, { drag: Infinity }), TypeError);
  assert.throws(() => simulationJob({ positions, velocities }, null), TypeError);
  assert.throws(
    () => simulationJob({ positions, velocities }, { steps: 257, tier: 'low' }),
    RangeError,
  );
  assert.equal(
    simulationJob({ positions, velocities }, { steps: 256, tier: 'low' }).payload.steps,
    256,
  );
});

test('decodePixels expands rgba8, gray8 and rgb565 into fresh RGBA8 pixels', () => {
  const rgbaSource = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
  const rgba = decodePixels({ buffer: rgbaSource.buffer, width: 2, height: 1 });
  assert.deepEqual([...rgba.pixels], [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(rgba.width, 2);
  assert.equal(rgba.height, 1);
  assert.equal(rgba.format, 'rgba8');
  assert.notEqual(rgba.pixels.buffer, rgbaSource.buffer);
  rgba.pixels[0] = 99;
  assert.equal(rgbaSource[0], 1);

  const backing = new Uint8Array([9, 1, 2, 3, 4, 9]).buffer;
  const clipped = decodePixels({
    buffer: backing,
    byteOffset: 1,
    byteLength: 4,
    width: 1,
    height: 1,
    format: 'rgba8',
  });
  assert.deepEqual([...clipped.pixels], [1, 2, 3, 4]);

  const padded = decodePixels({
    buffer: new Uint8Array([1, 2, 3, 4, 250, 251]).buffer,
    width: 1,
    height: 1,
    format: 'rgba8',
  });
  assert.deepEqual([...padded.pixels], [1, 2, 3, 4]);

  const gray = decodePixels({
    buffer: new Uint8Array([10, 200]).buffer,
    width: 2,
    height: 1,
    format: 'gray8',
  });
  assert.deepEqual([...gray.pixels], [10, 10, 10, 255, 200, 200, 200, 255]);
  assert.equal(gray.format, 'gray8');

  const values = [0xf800, 0x07e0, 0x001f, 0x8410, 0x0000];
  const bytes = new Uint8Array(values.length * 2);
  values.forEach((value, index) => {
    bytes[index * 2] = value & 0xff;
    bytes[index * 2 + 1] = value >> 8;
  });
  const rgb = decodePixels({
    buffer: bytes.buffer,
    width: values.length,
    height: 1,
    format: 'rgb565',
  });
  assert.deepEqual([...rgb.pixels], [
    255, 0, 0, 255,
    0, 255, 0, 255,
    0, 0, 255, 255,
    132, 130, 132, 255,
    0, 0, 0, 255,
  ]);
  assert.equal(rgb.format, 'rgb565');

  assert.throws(() => decodePixels(null), TypeError);
  assert.throws(() => decodePixels({}), TypeError);
  assert.throws(() => decodePixels({ buffer: new ArrayBuffer(4), width: 1, height: 1, format: 'webp' }), TypeError);
  assert.throws(() => decodePixels({ buffer: new ArrayBuffer(4), width: 2, height: 1 }), TypeError);
  assert.throws(() => decodePixels({ buffer: new SharedArrayBuffer(4), width: 1, height: 1 }), TypeError);
  assert.throws(
    () => decodePixels({ buffer: new ArrayBuffer(4), width: 1, height: 1, byteOffset: 3, byteLength: 4 }),
    TypeError,
  );

  const detachable = new Uint8Array([1, 2, 3, 4]).buffer;
  structuredClone(detachable, { transfer: [detachable] });
  assert.throws(() => decodePixels({ buffer: detachable, width: 1, height: 1 }), TypeError);
});

test('simulateSteps integrates gravity and drag without mutating inputs', () => {
  const positions = new Float32Array([0, 0, 0]);
  const velocities = new Float32Array([1, 2, 3]);
  const payload = {
    positions,
    velocities,
    dt: 0.5,
    steps: 1,
    dimensions: 3,
    gravity: [0, -10, 0],
    drag: 1,
  };
  const result = simulateSteps(payload);
  close(result.positions[0], 0.25);
  close(result.positions[1], -2);
  close(result.positions[2], 0.75);
  close(result.velocities[0], 0.5);
  close(result.velocities[1], -4);
  close(result.velocities[2], 1.5);
  assert.equal(result.steps, 1);
  assert.equal(result.dt, 0.5);
  assert.equal(result.dimensions, 3);
  assert.deepEqual([...positions], [0, 0, 0]);
  assert.deepEqual([...velocities], [1, 2, 3]);
  assert.notEqual(result.positions, positions);
  assert.notEqual(result.positions.buffer, positions.buffer);
  assert.equal(result.positions.constructor, Float32Array);

  const again = simulateSteps(payload);
  assert.deepEqual([...again.positions], [...result.positions]);
  assert.deepEqual([...again.velocities], [...result.velocities]);

  const twoD = simulateSteps({
    positions: new Float64Array([0, 0, 1, 1]),
    velocities: new Float64Array([1, 0, 0, 1]),
    dimensions: 2,
    dt: 1,
    steps: 1,
  });
  assert.deepEqual([...twoD.positions], [1, 0, 1, 2]);
  assert.equal(twoD.positions.constructor, Float64Array);

  const defaults = simulateSteps({
    positions: new Float32Array([1, 2, 3]),
    velocities: new Float32Array([0, 0, 0]),
  });
  assert.deepEqual([...defaults.positions], [1, 2, 3]);
  assert.equal(defaults.dt, 1 / 60);
  assert.equal(defaults.steps, 1);

  for (const bad of [null, 'x', [], 3]) {
    assert.throws(() => simulateSteps(bad), TypeError);
  }
  assert.throws(() => simulateSteps({
    positions: new Float32Array(3),
    velocities: new Float32Array(2),
  }), TypeError);
  assert.throws(() => simulateSteps({
    positions: [0, 0, 0],
    velocities: [0, 0, 0],
  }), TypeError);
  assert.throws(() => simulateSteps({
    positions: new Float32Array([0, 0, 0]),
    velocities: new Float32Array([0, 0, 0]),
    steps: 0,
  }), TypeError);
  assert.throws(() => simulateSteps({
    positions: new Float32Array([0, 0, 0]),
    velocities: new Float32Array([0, 0, 0]),
    gravity: [0, 0, 0],
    drag: -1,
  }), TypeError);
});

test('serveWorker answers protocol jobs and transfers result buffers', () => {
  const scope = createScope();
  const server = serveWorker(scope);
  assert.equal(scope.listenerCount(), 1);

  const source = new Uint8Array([1, 2, 3, 4]);
  scope.emitMessage({ id: 7, kind: 'decode', payload: { buffer: source.buffer, width: 1, height: 1 } });
  assert.equal(scope.sent.length, 1);
  assert.equal(scope.sent[0].message.id, 7);
  assert.deepEqual([...scope.sent[0].message.result.pixels], [1, 2, 3, 4]);
  assert.equal(scope.sent[0].message.result.width, 1);
  assert.deepEqual(scope.sent[0].transfer, [scope.sent[0].message.result.pixels.buffer]);

  scope.emitMessage({
    id: 8,
    kind: 'simulation',
    payload: {
      positions: new Float32Array([0, 0, 0]),
      velocities: new Float32Array([1, 0, 0]),
      dt: 0.5,
      steps: 2,
      dimensions: 3,
    },
  });
  const simReply = scope.sent[1];
  assert.equal(simReply.message.id, 8);
  assert.deepEqual([...simReply.message.result.positions], [1, 0, 0]);
  assert.equal(simReply.message.result.steps, 2);
  assert.deepEqual(simReply.transfer, [
    simReply.message.result.positions.buffer,
    simReply.message.result.velocities.buffer,
  ]);

  scope.emitMessage({ id: 9, kind: 'render', payload: {} });
  assert.deepEqual(scope.sent[2].message, {
    id: 9,
    error: { message: 'serveWorker: unknown job kind render' },
  });
  assert.deepEqual(scope.sent[2].transfer, []);

  scope.emitMessage({ id: 10, kind: 'decode', payload: { buffer: new ArrayBuffer(4), width: 0, height: 1 } });
  assert.equal(scope.sent[3].message.id, 10);
  assert.match(scope.sent[3].message.error.message, /width must be a positive integer/);
  assert.deepEqual(scope.sent[3].transfer, []);

  scope.emitMessage({ kind: 'decode', payload: { width: 0 } });
  scope.emitMessage({ id: Number.NaN, kind: 'decode', payload: { width: 0 } });
  scope.emitMessage(null);
  assert.equal(scope.sent.length, 4);

  server.dispose();
  assert.equal(scope.listenerCount(), 0);

  const nodeScope = {
    posted: [],
    handler: null,
    on(type, handler) {
      if (type === 'message') nodeScope.handler = handler;
    },
    off(type, handler) {
      if (type === 'message' && nodeScope.handler === handler) nodeScope.handler = null;
    },
    postMessage(message, transfer) {
      nodeScope.posted.push({ message, transfer });
    },
  };
  const nodeServer = serveWorker(nodeScope);
  const bytes = new Uint8Array([10, 20, 30, 255]);
  nodeScope.handler({
    id: 'abc',
    kind: 'decode',
    payload: { buffer: bytes.buffer, width: 1, height: 1 },
  });
  assert.equal(nodeScope.posted[0].message.id, 'abc');
  assert.deepEqual([...nodeScope.posted[0].message.result.pixels], [10, 20, 30, 255]);
  nodeServer.dispose();
  assert.equal(nodeScope.handler, null);

  const propScope = {
    posted: [],
    onmessage: null,
    postMessage(message, transfer) {
      propScope.posted.push({ message, transfer });
    },
  };
  const propServer = serveWorker(propScope);
  assert.equal(typeof propScope.onmessage, 'function');
  propScope.onmessage({
    data: {
      id: 11,
      kind: 'decode',
      payload: { buffer: new Uint8Array([5, 6, 7, 8]).buffer, width: 1, height: 1 },
    },
  });
  assert.deepEqual([...propScope.posted[0].message.result.pixels], [5, 6, 7, 8]);
  propServer.dispose();
  assert.equal(propScope.onmessage, null);

  assert.throws(() => serveWorker(null), TypeError);
  assert.throws(() => serveWorker({}), TypeError);
  assert.throws(() => serveWorker('worker'), TypeError);
});

test('createWorkerPool round-trips decode and simulation through the worker protocol', async () => {
  const bridged = [];
  const pool = createWorkerPool({
    settings: { poolSize: 1, timeout: 1000 },
    createWorker: () => {
      const pair = createBridgedWorker();
      serveWorker(pair.scope);
      bridged.push(pair);
      return pair.worker;
    },
  });
  const pixels = await pool.decode(new Uint8Array([9, 8, 7, 255]).buffer, { width: 1, height: 1 });
  assert.deepEqual([...pixels.pixels], [9, 8, 7, 255]);
  assert.equal(pixels.format, 'rgba8');

  const positions = new Float32Array([0, 0, 0]);
  const velocities = new Float32Array([0, 0, 0]);
  const sim = await pool.simulate(
    { positions, velocities },
    { dt: 0.5, steps: 2, gravity: [0, -10, 0] },
  );
  assert.equal(sim.steps, 2);
  close(sim.positions[1], -7.5);
  assert.equal(sim.positions.constructor, Float32Array);

  const stats = pool.stats();
  assert.equal(stats.spawned, 1);
  assert.equal(stats.workers, 1);
  assert.equal(stats.completed, 2);
  assert.equal(stats.failed, 0);
  assert.equal(stats.fallbacks, 0);
  assert.equal(stats.active, 0);
  assert.equal(stats.queued, 0);
  assert.deepEqual(bridged[0].worker.sent.map((entry) => entry.message.id), [1, 2]);
  assert.equal(bridged[0].worker.sent[0].message.kind, 'decode');
  assert.equal(bridged[0].worker.sent[1].message.kind, 'simulation');
  pool.destroy();
});

test('createWorkerPool caps workers, queues the rest and reuses idle workers', async () => {
  const workers = [];
  const pool = createWorkerPool({
    settings: { poolSize: 2, timeout: 5000 },
    createWorker: () => {
      const worker = createFakeWorker();
      workers.push(worker);
      return worker;
    },
  });
  const buffers = [0, 1, 2].map((value) => new Uint8Array([value, value, value, 255]).buffer);
  const p1 = pool.decode(buffers[0], { width: 1, height: 1 });
  const p2 = pool.decode(buffers[1], { width: 1, height: 1 });
  const p3 = pool.decode(buffers[2], { width: 1, height: 1 });

  assert.equal(workers.length, 2);
  assert.equal(workers[0].posted.length, 1);
  assert.equal(workers[1].posted.length, 1);
  assert.deepEqual(pool.stats(), {
    quality: 'high',
    maxWorkers: 2,
    maxQueue: 16,
    workers: 2,
    active: 2,
    queued: 1,
    spawned: 2,
    completed: 0,
    failed: 0,
    fallbacks: 0,
    timeouts: 0,
    destroyed: false,
  });
  const firstJob = workers[0].posted[0];
  assert.equal(firstJob.message.kind, 'decode');
  assert.deepEqual(Object.keys(firstJob.message).sort(), ['id', 'kind', 'payload']);
  assert.equal(firstJob.message.payload.width, 1);
  assert.equal(firstJob.message.payload.height, 1);
  assert.equal(firstJob.message.payload.format, 'rgba8');
  assert.equal(firstJob.message.payload.buffer, buffers[0]);
  assert.deepEqual(firstJob.transfer, [buffers[0]]);
  assert.notEqual(workers[0].posted[0].message.id, workers[1].posted[0].message.id);

  const reply1 = { width: 1, height: 1, format: 'rgba8', pixels: new Uint8Array([0, 0, 0, 255]) };
  workers[0].respond(firstJob.message, reply1);
  assert.equal(workers[0].posted.length, 2);
  assert.equal(pool.stats().queued, 0);
  assert.equal(pool.stats().active, 2);
  await p1;

  const reply2 = { width: 1, height: 1, format: 'rgba8', pixels: new Uint8Array([1, 1, 1, 255]) };
  workers[1].respond(workers[1].posted[0].message, reply2);
  const reply3 = { width: 1, height: 1, format: 'rgba8', pixels: new Uint8Array([2, 2, 2, 255]) };
  workers[0].respond(workers[0].posted[1].message, reply3);
  const results = await Promise.all([p1, p2, p3]);
  assert.deepEqual(results.map((result) => [...result.pixels]), [
    [0, 0, 0, 255],
    [1, 1, 1, 255],
    [2, 2, 2, 255],
  ]);
  const stats = pool.stats();
  assert.equal(stats.spawned, 2);
  assert.equal(stats.workers, 2);
  assert.equal(stats.completed, 3);
  assert.equal(stats.active, 0);
  assert.equal(stats.queued, 0);
  pool.destroy();
});

test('createWorkerPool honours transfer:false and manual job transfer lists', async () => {
  const workers = [];
  const pool = createWorkerPool({
    settings: { poolSize: 1, transfer: false },
    createWorker: () => {
      const worker = createFakeWorker();
      workers.push(worker);
      return worker;
    },
  });
  const p1 = pool.decode(new ArrayBuffer(4), { width: 1, height: 1 });
  assert.deepEqual(workers[0].posted[0].transfer, []);
  workers[0].respond(workers[0].posted[0].message, {
    width: 1,
    height: 1,
    format: 'rgba8',
    pixels: new Uint8Array(4),
  });
  await p1;

  const buffer = new ArrayBuffer(4);
  const manual = {
    kind: 'decode',
    payload: { buffer, width: 1, height: 1 },
  };
  const p2 = pool.run(manual);
  assert.deepEqual(workers[0].posted[1].transfer, []);
  workers[0].respond(workers[0].posted[1].message, {
    width: 1,
    height: 1,
    format: 'rgba8',
    pixels: new Uint8Array(4),
  });
  await p2;
  pool.destroy();

  const dedupeWorkers = [];
  const dedupePool = createWorkerPool({
    settings: { poolSize: 1 },
    createWorker: () => {
      const worker = createFakeWorker();
      dedupeWorkers.push(worker);
      return worker;
    },
  });
  const second = new ArrayBuffer(4);
  const p3 = dedupePool.run({
    kind: 'decode',
    payload: { buffer: second, width: 1, height: 1 },
    transfer: [second, second],
  });
  assert.deepEqual(dedupeWorkers[0].posted[0].transfer, [second]);
  dedupeWorkers[0].respond(dedupeWorkers[0].posted[0].message, {
    width: 1,
    height: 1,
    format: 'rgba8',
    pixels: new Uint8Array(4),
  });
  await p3;
  dedupePool.destroy();
});

test('createWorkerPool caps workers and queue by the lower tier budget', async () => {
  const workers = [];
  const pool = createWorkerPool({
    tier: 'low',
    settings: { poolSize: 4, maxQueue: 99 },
    createWorker: () => {
      const worker = createFakeWorker();
      workers.push(worker);
      return worker;
    },
  });
  assert.equal(pool.stats().maxWorkers, 1);
  assert.equal(pool.stats().maxQueue, 8);
  assert.equal(pool.stats().quality, 'low');
  const jobs = [];
  for (let i = 0; i < 9; i += 1) {
    jobs.push(pool.decode(new Uint8Array([i, i, i, 255]).buffer, { width: 1, height: 1 }));
  }
  assert.equal(workers.length, 1);
  assert.equal(pool.stats().active, 1);
  assert.equal(pool.stats().queued, 8);
  assert.throws(
    () => pool.decode(new ArrayBuffer(4), { width: 1, height: 1 }),
    (error) => error instanceof RangeError && /queue is full/.test(error.message),
  );
  const settled = Promise.allSettled(jobs);
  pool.destroy();
  const outcomes = await settled;
  assert.equal(outcomes.length, 9);
  assert.ok(outcomes.every((outcome) => outcome.status === 'rejected'));
  assert.ok(outcomes.every((outcome) => outcome.reason.code === 'workers/destroyed'));
});

test('createWorkerPool falls back to the main thread when workers are unavailable', async () => {
  const noWorkerPool = createWorkerPool({});
  const decode = await noWorkerPool.decode(new Uint8Array([0, 255, 0, 255]).buffer, {
    width: 1,
    height: 1,
  });
  assert.deepEqual([...decode.pixels], [0, 255, 0, 255]);
  const sim = await noWorkerPool.simulate(
    { positions: new Float32Array([0, 0, 0]), velocities: new Float32Array([1, 0, 0]) },
    { dt: 0.5, steps: 2 },
  );
  assert.deepEqual([...sim.positions], [1, 0, 0]);
  assert.deepEqual(noWorkerPool.stats(), {
    quality: 'high',
    maxWorkers: 2,
    maxQueue: 16,
    workers: 0,
    active: 0,
    queued: 0,
    spawned: 0,
    completed: 2,
    failed: 0,
    fallbacks: 2,
    timeouts: 0,
    destroyed: false,
  });

  let factoryCalls = 0;
  const disabledPool = createWorkerPool({
    settings: { enabled: false },
    createWorker: () => {
      factoryCalls += 1;
      return createFakeWorker();
    },
  });
  const disabledDecode = await disabledPool.decode(new Uint8Array([1, 2, 3, 4]).buffer, {
    width: 1,
    height: 1,
  });
  assert.deepEqual([...disabledDecode.pixels], [1, 2, 3, 4]);
  assert.equal(factoryCalls, 0);
  assert.equal(disabledPool.stats().fallbacks, 1);
  assert.equal(disabledPool.stats().completed, 1);

  let spawnCalls = 0;
  const throwingPool = createWorkerPool({
    createWorker: () => {
      spawnCalls += 1;
      throw new Error('no worker here');
    },
  });
  const thrownDecode = await throwingPool.decode(new Uint8Array([4, 3, 2, 1]).buffer, {
    width: 1,
    height: 1,
  });
  assert.deepEqual([...thrownDecode.pixels], [4, 3, 2, 1]);
  assert.equal(spawnCalls, 1);
  assert.equal(throwingPool.stats().fallbacks, 1);
  assert.equal(throwingPool.stats().spawned, 0);
  assert.equal(throwingPool.stats().workers, 0);

  const invalidWorkerPool = createWorkerPool({
    createWorker: () => ({}),
  });
  const invalidDecode = await invalidWorkerPool.decode(new Uint8Array([8, 7, 6, 5]).buffer, {
    width: 1,
    height: 1,
  });
  assert.deepEqual([...invalidDecode.pixels], [8, 7, 6, 5]);
  assert.equal(invalidWorkerPool.stats().fallbacks, 1);

  const calls = [];
  const customPool = createWorkerPool({
    settings: { enabled: false },
    fallbacks: {
      decode: (payload) => {
        calls.push(payload);
        return { custom: true, width: payload.width };
      },
    },
  });
  const custom = await customPool.decode(new Uint8Array([1, 2, 3, 4]).buffer, { width: 1, height: 1 });
  assert.deepEqual(custom, { custom: true, width: 1 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].format, 'rgba8');
  assert.equal(calls[0].buffer.byteLength, 4);

  const defaultSimPool = createWorkerPool({
    settings: { enabled: false },
    fallbacks: { decode: (payload) => ({ width: payload.width }) },
  });
  const defaultSim = await defaultSimPool.simulate(
    { positions: new Float32Array([1, 2, 3]), velocities: new Float32Array([1, 0, 0]) },
    { steps: 1, dt: 1 },
  );
  assert.deepEqual([...defaultSim.positions], [2, 2, 3]);
});

test('createWorkerPool rejects jobs when fallback is disabled or a fallback throws', async () => {
  const noWorkerPool = createWorkerPool({ settings: { fallback: false } });
  await assert.rejects(
    noWorkerPool.decode(new ArrayBuffer(4), { width: 1, height: 1 }),
    (error) => error.code === 'workers/no-worker' && /no worker available/.test(error.message),
  );
  assert.equal(noWorkerPool.stats().failed, 1);

  const throwingPool = createWorkerPool({
    settings: { fallback: false },
    createWorker: () => {
      throw new Error('cannot spawn');
    },
  });
  await assert.rejects(
    throwingPool.decode(new ArrayBuffer(4), { width: 1, height: 1 }),
    (error) => error.code === 'workers/no-worker',
  );

  const disabledPool = createWorkerPool({
    settings: { enabled: false, fallback: false },
    createWorker: () => createFakeWorker(),
  });
  await assert.rejects(
    disabledPool.simulate({ positions: new Float32Array(3), velocities: new Float32Array(3) }),
    (error) => error.code === 'workers/no-worker',
  );

  const failingFallback = createWorkerPool({
    fallbacks: {
      simulation: () => {
        throw new Error('bad simulation');
      },
    },
  });
  await assert.rejects(
    failingFallback.simulate(
      { positions: new Float32Array(3), velocities: new Float32Array(3) },
      { steps: 1 },
    ),
    /bad simulation/,
  );
  assert.equal(failingFallback.stats().fallbacks, 1);
  assert.equal(failingFallback.stats().failed, 1);
  assert.equal(failingFallback.stats().completed, 0);

  assert.throws(() => createWorkerPool({ fallbacks: null }), TypeError);
  assert.throws(() => createWorkerPool({ fallbacks: { decode: 'nope' } }), TypeError);
  assert.throws(() => createWorkerPool({ fallbacks: { simulation: 5 } }), TypeError);
});

test('createWorkerPool times out hung jobs, terminates the worker and replaces it', async () => {
  const workers = [];
  const pool = createWorkerPool({
    settings: { timeout: 20, poolSize: 1 },
    createWorker: () => {
      const worker = createFakeWorker();
      workers.push(worker);
      return worker;
    },
  });
  await assert.rejects(
    pool.decode(new ArrayBuffer(4), { width: 1, height: 1 }),
    (error) => error.code === 'workers/timeout' && /timed out after 20 ms/.test(error.message),
  );
  assert.equal(workers[0].terminated, 1);
  assert.equal(workers[0].isTerminated, true);
  let stats = pool.stats();
  assert.equal(stats.timeouts, 1);
  assert.equal(stats.failed, 1);
  assert.equal(stats.workers, 0);
  assert.equal(stats.active, 0);

  const next = pool.decode(new ArrayBuffer(4), { width: 1, height: 1 });
  assert.equal(workers.length, 2);
  workers[1].respond(workers[1].posted[0].message, {
    width: 1,
    height: 1,
    format: 'rgba8',
    pixels: new Uint8Array([42, 42, 42, 255]),
  });
  const result = await next;
  assert.deepEqual([...result.pixels], [42, 42, 42, 255]);
  stats = pool.stats();
  assert.equal(stats.spawned, 2);
  assert.equal(stats.completed, 1);
  assert.equal(stats.failed, 1);
  assert.equal(stats.timeouts, 1);
  pool.destroy();

  const fastWorkers = [];
  const fastPool = createWorkerPool({
    settings: { timeout: 20, poolSize: 1 },
    createWorker: () => {
      const worker = createFakeWorker();
      fastWorkers.push(worker);
      return worker;
    },
  });
  const fast = fastPool.decode(new ArrayBuffer(4), { width: 1, height: 1 });
  fastWorkers[0].respond(fastWorkers[0].posted[0].message, {
    width: 1,
    height: 1,
    format: 'rgba8',
    pixels: new Uint8Array([7, 7, 7, 255]),
  });
  await fast;
  await new Promise((resolve) => setTimeout(resolve, 35));
  assert.equal(fastWorkers[0].terminated, 0);
  assert.equal(fastPool.stats().timeouts, 0);
  fastPool.destroy();
});

test('createWorkerPool rejects worker errors and replaces the worker', async () => {
  const workers = [];
  const pool = createWorkerPool({
    settings: { timeout: 1000, poolSize: 1 },
    createWorker: () => {
      const worker = createFakeWorker();
      workers.push(worker);
      return worker;
    },
  });
  const p1 = pool.decode(new ArrayBuffer(4), { width: 1, height: 1 });
  workers[0].fail('worker crashed');
  await assert.rejects(
    p1,
    (error) => error.code === 'workers/worker-error' && /worker crashed/.test(error.message),
  );
  assert.equal(workers[0].terminated, 1);
  assert.equal(pool.stats().workers, 0);
  assert.equal(pool.stats().failed, 1);

  const p2 = pool.decode(new ArrayBuffer(4), { width: 1, height: 1 });
  assert.equal(workers.length, 2);
  workers[1].failMessage('bad clone');
  await assert.rejects(
    p2,
    (error) => error.code === 'workers/message-error' && /bad clone/.test(error.message),
  );
  assert.equal(workers[1].terminated, 1);

  const p3 = pool.decode(new ArrayBuffer(4), { width: 1, height: 1 });
  assert.equal(workers.length, 3);
  workers[2].respondError(workers[2].posted[0].message, 'decode failed');
  await assert.rejects(
    p3,
    (error) => error.code === 'workers/task' && /decode failed/.test(error.message),
  );
  assert.equal(workers[2].terminated, 0);
  assert.equal(pool.stats().workers, 1);

  const p4 = pool.decode(new ArrayBuffer(4), { width: 1, height: 1 });
  assert.equal(workers.length, 3);
  workers[2].respond(workers[2].posted[1].message, {
    width: 1,
    height: 1,
    format: 'rgba8',
    pixels: new Uint8Array([1, 1, 1, 255]),
  });
  await p4;
  const stats = pool.stats();
  assert.equal(stats.spawned, 3);
  assert.equal(stats.failed, 3);
  assert.equal(stats.completed, 1);
  pool.destroy();
});

test('createWorkerPool reports postMessage failures and keeps the worker', async () => {
  let shouldThrow = true;
  const worker = createFakeWorker({
    onPost: () => {
      if (shouldThrow) {
        shouldThrow = false;
        throw new Error('data clone error');
      }
    },
  });
  const pool = createWorkerPool({
    settings: { timeout: 1000 },
    createWorker: () => worker,
  });
  await assert.rejects(
    pool.decode(new ArrayBuffer(4), { width: 1, height: 1 }),
    /data clone error/,
  );
  assert.equal(pool.stats().failed, 1);
  assert.equal(pool.stats().active, 0);
  const ok = pool.decode(new ArrayBuffer(4), { width: 1, height: 1 });
  worker.respond(worker.posted[1].message, {
    width: 1,
    height: 1,
    format: 'rgba8',
    pixels: new Uint8Array([3, 3, 3, 255]),
  });
  const result = await ok;
  assert.deepEqual([...result.pixels], [3, 3, 3, 255]);
  assert.equal(pool.stats().completed, 1);
  pool.destroy();
});

test('createWorkerPool validates jobs, budgets and destroys cleanly', async () => {
  assert.throws(() => createWorkerPool(null), TypeError);
  assert.throws(() => createWorkerPool([]), TypeError);
  assert.throws(() => createWorkerPool('pool'), TypeError);
  assert.throws(() => createWorkerPool({ createWorker: 'worker' }), TypeError);
  assert.throws(() => createWorkerPool({ settings: { poolSize: 'two' } }), TypeError);
  assert.throws(() => createWorkerPool({ settings: null }), TypeError);

  const workers = [];
  const pool = createWorkerPool({
    tier: 'low',
    settings: { timeout: 50 },
    createWorker: () => {
      const worker = createFakeWorker();
      workers.push(worker);
      return worker;
    },
  });
  assert.throws(() => pool.run(null), TypeError);
  assert.throws(() => pool.run({}), TypeError);
  assert.throws(() => pool.run({ kind: 'render', payload: {} }), TypeError);
  assert.throws(() => pool.run({ kind: 'decode', payload: null }), TypeError);
  assert.throws(() => pool.run({
    kind: 'decode',
    payload: { buffer: new ArrayBuffer(4), width: 0, height: 1 },
  }), TypeError);
  assert.throws(() => pool.run({
    kind: 'decode',
    payload: { buffer: new ArrayBuffer(4), width: 1, height: 1 },
    transfer: 'no',
  }), TypeError);
  assert.throws(() => pool.run({
    kind: 'decode',
    payload: { buffer: new ArrayBuffer(4), width: 1, height: 1 },
    transfer: ['no'],
  }), TypeError);
  assert.throws(() => pool.decode('not a buffer', { width: 1, height: 1 }), TypeError);
  assert.throws(() => pool.decode(new ArrayBuffer(4), null), TypeError);
  assert.throws(() => pool.decode(new ArrayBuffer(4), { width: 0, height: 1 }), TypeError);
  assert.throws(
    () => pool.decode(new ArrayBuffer(524_289), { width: 524_289, height: 1, format: 'gray8' }),
    RangeError,
  );
  assert.throws(
    () => pool.simulate(
      { positions: new Float32Array(3), velocities: new Float32Array(3) },
      { steps: 257 },
    ),
    RangeError,
  );
  assert.throws(() => pool.simulate(null), TypeError);
  assert.equal(workers.length, 0);

  const p1 = pool.decode(new ArrayBuffer(4), { width: 1, height: 1 });
  const p2 = pool.decode(new ArrayBuffer(4), { width: 1, height: 1 });
  const p3 = pool.decode(new ArrayBuffer(4), { width: 1, height: 1 });
  const settled = Promise.allSettled([p1, p2, p3]);
  assert.equal(pool.stats().active, 1);
  assert.equal(pool.stats().queued, 2);
  pool.destroy();
  const outcomes = await settled;
  assert.ok(outcomes.every((outcome) => outcome.status === 'rejected'));
  assert.ok(outcomes.every((outcome) => outcome.reason.code === 'workers/destroyed'));
  assert.equal(workers.length, 1);
  assert.equal(workers[0].terminated, 1);
  const stats = pool.stats();
  assert.equal(stats.destroyed, true);
  assert.equal(stats.workers, 0);
  assert.equal(stats.active, 0);
  assert.equal(stats.queued, 0);
  pool.destroy();
  await assert.rejects(
    pool.decode(new ArrayBuffer(4), { width: 1, height: 1 }),
    (error) => error.code === 'workers/destroyed' && /pool is destroyed/.test(error.message),
  );
  await new Promise((resolve) => setTimeout(resolve, 70));
  assert.equal(pool.stats().timeouts, 0);
});

test('createWorkerPool destroy rejects an in-flight main-thread fallback', async () => {
  const pool = createWorkerPool({
    settings: { enabled: false, fallback: true },
  });
  const pending = pool.decode(new ArrayBuffer(4), { width: 1, height: 1 });
  const settled = Promise.allSettled([pending]);
  pool.destroy();
  const [outcome] = await settled;
  assert.equal(outcome.status, 'rejected');
  assert.equal(outcome.reason.code, 'workers/destroyed');
  assert.equal(pool.stats().completed, 0);
  assert.equal(pool.stats().failed, 0);
});

test('the workers module exports its helpers, imports no three and writes no DOM', () => {
  const source = readFileSync(new URL('../src/workers/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(/);
  assert.doesNotMatch(source, /\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material|Renderer|WebGLRenderer)\b/);
  assert.doesNotMatch(
    source,
    /setAttribute|removeAttribute|innerHTML|textContent\s*=|appendChild|removeChild|createElement|\.style\b/,
  );
  assert.doesNotMatch(source, /\bdocument\b|\bwindow\b|\bself\b/);
  assert.doesNotMatch(source, /new\s+Worker\b/);
  assert.match(source, /export const WORKER_KINDS = Object\.freeze/);
  assert.match(source, /export const DECODE_FORMATS = Object\.freeze/);
  for (const name of [
    'resolveWorkersTier',
    'workersSettings',
    'transferList',
    'decodeJob',
    'simulationJob',
    'decodePixels',
    'simulateSteps',
    'serveWorker',
    'createWorkerPool',
  ]) {
    assert.match(source, new RegExp(`export function ${name}`), `${name} is exported`);
  }
  assert.ok(Object.isFrozen(WORKER_KINDS));
  assert.ok(Object.isFrozen(DECODE_FORMATS));
  assert.deepEqual([...WORKER_KINDS], ['decode', 'simulation']);
  assert.deepEqual(DECODE_FORMATS, { rgba8: 4, rgb565: 2, gray8: 1 });
  assert.equal(defaultEntry.resolveWorkersTier, undefined);
  assert.equal(defaultEntry.workersSettings, undefined);
  assert.equal(defaultEntry.transferList, undefined);
  assert.equal(defaultEntry.decodeJob, undefined);
  assert.equal(defaultEntry.simulationJob, undefined);
  assert.equal(defaultEntry.decodePixels, undefined);
  assert.equal(defaultEntry.simulateSteps, undefined);
  assert.equal(defaultEntry.serveWorker, undefined);
  assert.equal(defaultEntry.createWorkerPool, undefined);
  const entry = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(entry, /workers/);
});

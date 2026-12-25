// Opt-in worker offload module: a capped worker pool for decode and simulation
// jobs with explicit transfer lists and a main-thread fallback. Plain data and
// injected seams only: no three import, no scene objects, no DOM writes and no
// direct Worker global. The worker-side protocol lives in `serveWorker`.
//
// Job message:    { id, kind: 'decode' | 'simulation', payload }
// Reply message:  { id, result } or { id, error: { message } }

const TYPE = (message) => new TypeError(message);
const RANGE = (message) => new RangeError(message);
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export const WORKER_KINDS = Object.freeze(['decode', 'simulation']);

/** Bytes per pixel for each decode input format. */
export const DECODE_FORMATS = Object.freeze({
  rgba8: 4,
  rgb565: 2,
  gray8: 1,
});

const TIERS = {
  high: { maxWorkers: 4, maxQueue: 32, maxDecodeBytes: 8_388_608, maxSimulationSteps: 4096 },
  medium: { maxWorkers: 2, maxQueue: 16, maxDecodeBytes: 2_097_152, maxSimulationSteps: 1024 },
  low: { maxWorkers: 1, maxQueue: 8, maxDecodeBytes: 524_288, maxSimulationSteps: 256 },
};

function errorWithCode(message, code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

function objectOf(value, message) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw TYPE(message);
  }
  return value;
}

function optionsOf(value, name) {
  return objectOf(value, `${name}: options must be an object`);
}

function booleanOf(value, name) {
  if (typeof value !== 'boolean') throw TYPE(`${name} must be a boolean`);
  return value;
}

function number(value, name) {
  if (!finite(value)) throw TYPE(`${name} must be a finite number`);
  return value;
}

function positiveInteger(value, name) {
  if (!finite(value) || !Number.isInteger(value) || value <= 0) {
    throw TYPE(`${name} must be a positive integer`);
  }
  return value;
}

function clampedInteger(value, name, min, max) {
  const numeric = number(value, name);
  return clamp(Math.floor(numeric), min, max);
}

function qualityOf(tier) {
  const value = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  if (value === 'medium' || value === 'low') return value;
  if (value === 'static' || value === 'paused' || value === 'unavailable' || value === 'reduced') {
    return 'low';
  }
  return 'high';
}

function isSharedBuffer(value) {
  return typeof SharedArrayBuffer !== 'undefined' && value instanceof SharedArrayBuffer;
}

function isArrayBuffer(value) {
  if (value === null || typeof value !== 'object') return false;
  if (isSharedBuffer(value)) return false;
  return Object.prototype.toString.call(value) === '[object ArrayBuffer]';
}

/** Resolve worker budgets per tier; unknown tiers fall back to high and static states to low. */
export function resolveWorkersTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxWorkers, maxQueue, maxDecodeBytes, maxSimulationSteps } = TIERS[quality];
  return {
    quality,
    maxWorkers,
    maxQueue,
    maxDecodeBytes,
    maxSimulationSteps,
    enabled: true,
  };
}

/** Validated and clamped worker pool descriptor. */
export function workersSettings(options = {}) {
  const opts = optionsOf(options, 'workersSettings');
  return {
    enabled: opts.enabled === undefined
      ? true
      : booleanOf(opts.enabled, 'workersSettings: enabled'),
    poolSize: opts.poolSize === undefined
      ? 2
      : clampedInteger(opts.poolSize, 'workersSettings: poolSize', 1, 8),
    maxQueue: opts.maxQueue === undefined
      ? 16
      : clampedInteger(opts.maxQueue, 'workersSettings: maxQueue', 1, 64),
    timeout: opts.timeout === undefined
      ? 5000
      : clampedInteger(opts.timeout, 'workersSettings: timeout', 1, 60_000),
    transfer: opts.transfer === undefined
      ? true
      : booleanOf(opts.transfer, 'workersSettings: transfer'),
    fallback: opts.fallback === undefined
      ? true
      : booleanOf(opts.fallback, 'workersSettings: fallback'),
  };
}

/**
 * Collect unique transferable ArrayBuffers from a buffer, view, array, Map,
 * Set or plain object in encounter order. Shared buffers and non-buffer leaves
 * are skipped; cycles are safe. A primitive top-level input throws TypeError.
 */
export function transferList(value) {
  if (value === null || value === undefined) return [];
  if (typeof value !== 'object' && typeof value !== 'function') {
    throw TYPE('transferList: input must be an ArrayBuffer, view, array or object');
  }
  const buffers = [];
  const seenBuffers = new Set();
  const seenObjects = new WeakSet();

  const visit = (item) => {
    if (item === null || item === undefined) return;
    if (typeof item !== 'object' && typeof item !== 'function') return;
    if (isSharedBuffer(item)) return;
    if (isArrayBuffer(item)) {
      if (!seenBuffers.has(item)) {
        seenBuffers.add(item);
        buffers.push(item);
      }
      return;
    }
    if (ArrayBuffer.isView(item)) {
      visit(item.buffer);
      return;
    }
    if (seenObjects.has(item)) return;
    seenObjects.add(item);
    if (Array.isArray(item)) {
      for (const entry of item) visit(entry);
      return;
    }
    if (item instanceof Map) {
      for (const [key, entry] of item) {
        visit(key);
        visit(entry);
      }
      return;
    }
    if (item instanceof Set) {
      for (const entry of item) visit(entry);
      return;
    }
    if (typeof item === 'function') return;
    for (const entry of Object.values(item)) visit(entry);
  };

  visit(value);
  return buffers;
}

function formatOf(value, name) {
  if (typeof value !== 'string') {
    throw TYPE(`${name} must be rgba8, rgb565 or gray8`);
  }
  const normalized = value.trim().toLowerCase();
  if (!Object.prototype.hasOwnProperty.call(DECODE_FORMATS, normalized)) {
    throw TYPE(`${name} must be rgba8, rgb565 or gray8`);
  }
  return normalized;
}

function decodeSourceOf(source, name) {
  if (isSharedBuffer(source)) {
    throw TYPE(`${name} must not be a SharedArrayBuffer`);
  }
  if (isArrayBuffer(source)) {
    return { buffer: source, byteOffset: 0, byteLength: source.byteLength };
  }
  if (ArrayBuffer.isView(source)) {
    if (isSharedBuffer(source.buffer)) {
      throw TYPE(`${name} must not be a view over a SharedArrayBuffer`);
    }
    return { buffer: source.buffer, byteOffset: source.byteOffset, byteLength: source.byteLength };
  }
  throw TYPE(`${name} must be an ArrayBuffer or an ArrayBuffer view`);
}

function decodePayloadOf(payload, name) {
  const p = objectOf(payload, `${name} must be an object`);
  if (!isArrayBuffer(p.buffer)) {
    throw TYPE(`${name}.buffer must be an ArrayBuffer`);
  }
  const byteOffset = p.byteOffset === undefined ? 0 : p.byteOffset;
  if (!finite(byteOffset) || !Number.isInteger(byteOffset) || byteOffset < 0) {
    throw TYPE(`${name}.byteOffset must be a non-negative integer`);
  }
  if (byteOffset > p.buffer.byteLength) {
    throw TYPE(`${name}.byteOffset is past the buffer end`);
  }
  const byteLength = p.byteLength === undefined
    ? p.buffer.byteLength - byteOffset
    : p.byteLength;
  if (!finite(byteLength) || !Number.isInteger(byteLength) || byteLength < 0) {
    throw TYPE(`${name}.byteLength must be a non-negative integer`);
  }
  if (byteOffset + byteLength > p.buffer.byteLength) {
    throw TYPE(`${name}.byteLength runs past the buffer end`);
  }
  const width = positiveInteger(p.width, `${name}.width`);
  const height = positiveInteger(p.height, `${name}.height`);
  const format = p.format === undefined ? 'rgba8' : formatOf(p.format, `${name}.format`);
  const expected = width * height * DECODE_FORMATS[format];
  if (!Number.isSafeInteger(expected)) {
    throw RANGE(`${name} dimensions overflow`);
  }
  if (byteLength < expected) {
    throw TYPE(
      `${name}: buffer has ${byteLength} bytes but ${width}x${height} ${format} needs ${expected}`,
    );
  }
  return { buffer: p.buffer, byteOffset, byteLength, width, height, format, expected };
}

function floatArrayOf(value, name) {
  if (!(value instanceof Float32Array) && !(value instanceof Float64Array)) {
    throw TYPE(`${name} must be a Float32Array or Float64Array`);
  }
  return value;
}

function vectorOf(value, dimensions, name) {
  if (!Array.isArray(value) || value.length !== dimensions) {
    throw TYPE(`${name} must be an array of ${dimensions} finite numbers`);
  }
  return value.map((entry, index) => number(entry, `${name}[${index}]`));
}

function simulationPayloadOf(payload, name) {
  const p = objectOf(payload, `${name} must be an object`);
  const positions = floatArrayOf(p.positions, `${name}.positions`);
  const velocities = floatArrayOf(p.velocities, `${name}.velocities`);
  if (positions.length === 0) {
    throw TYPE(`${name}.positions must not be empty`);
  }
  const dimensions = p.dimensions === undefined ? 3 : p.dimensions;
  if (dimensions !== 2 && dimensions !== 3) {
    throw TYPE(`${name}.dimensions must be 2 or 3`);
  }
  if (positions.length % dimensions !== 0) {
    throw TYPE(`${name}.positions length ${positions.length} is not a multiple of ${dimensions}`);
  }
  if (velocities.length !== positions.length) {
    throw TYPE(`${name}.velocities length must match positions length`);
  }
  const dt = p.dt === undefined ? 1 / 60 : number(p.dt, `${name}.dt`);
  if (dt <= 0) throw TYPE(`${name}.dt must be greater than 0`);
  const steps = p.steps === undefined ? 1 : positiveInteger(p.steps, `${name}.steps`);
  const gravity = p.gravity === undefined
    ? new Array(dimensions).fill(0)
    : vectorOf(p.gravity, dimensions, `${name}.gravity`);
  const drag = p.drag === undefined ? 0 : number(p.drag, `${name}.drag`);
  if (drag < 0) throw TYPE(`${name}.drag must be at least 0`);
  return { positions, velocities, dimensions, dt, steps, gravity, drag };
}

/**
 * Build a validated decode job descriptor carrying its explicit transfer list.
 * `source` is an ArrayBuffer or an ArrayBuffer view (a view transfers its whole
 * backing buffer); `options` takes width, height, format and an optional tier.
 */
export function decodeJob(source, options = {}) {
  const opts = optionsOf(options, 'decodeJob');
  const view = decodeSourceOf(source, 'decodeJob: source');
  const normalized = decodePayloadOf({
    buffer: view.buffer,
    byteOffset: view.byteOffset,
    byteLength: view.byteLength,
    width: opts.width,
    height: opts.height,
    format: opts.format,
  }, 'decodeJob: payload');
  const tier = resolveWorkersTier(opts.tier);
  if (normalized.byteLength > tier.maxDecodeBytes) {
    throw RANGE(
      `decodeJob: ${normalized.byteLength} bytes exceed the ${tier.quality} budget of ${tier.maxDecodeBytes}`,
    );
  }
  return {
    kind: 'decode',
    payload: {
      buffer: normalized.buffer,
      byteOffset: normalized.byteOffset,
      byteLength: normalized.byteLength,
      width: normalized.width,
      height: normalized.height,
      format: normalized.format,
    },
    transfer: [normalized.buffer],
  };
}

/**
 * Build a validated simulation job descriptor from Float32Array or
 * Float64Array positions and velocities. `options` takes dimensions, dt,
 * steps, gravity, drag and an optional tier. The transfer list names each
 * backing buffer once.
 */
export function simulationJob(state, options = {}) {
  const opts = optionsOf(options, 'simulationJob');
  const source = objectOf(state, 'simulationJob: state must be an object');
  const normalized = simulationPayloadOf({
    positions: source.positions,
    velocities: source.velocities,
    dimensions: opts.dimensions,
    dt: opts.dt,
    steps: opts.steps,
    gravity: opts.gravity,
    drag: opts.drag,
  }, 'simulationJob: payload');
  const tier = resolveWorkersTier(opts.tier);
  if (normalized.steps > tier.maxSimulationSteps) {
    throw RANGE(
      `simulationJob: ${normalized.steps} steps exceed the ${tier.quality} budget of ${tier.maxSimulationSteps}`,
    );
  }
  const payload = {
    positions: normalized.positions,
    velocities: normalized.velocities,
    dimensions: normalized.dimensions,
    dt: normalized.dt,
    steps: normalized.steps,
    gravity: normalized.gravity,
    drag: normalized.drag,
  };
  return {
    kind: 'simulation',
    payload,
    transfer: transferList([payload.positions, payload.velocities]),
  };
}

/**
 * Main-thread decode fallback: expand an rgba8, gray8 or little-endian rgb565
 * buffer into a fresh RGBA8 Uint8Array. Returns `{ width, height, format,
 * pixels }` where `format` echoes the source format and pixels are always 4
 * bytes per pixel with alpha 255 for gray8 and rgb565.
 */
export function decodePixels(payload) {
  const p = decodePayloadOf(payload, 'decodePixels: payload');
  let bytes;
  try {
    bytes = new Uint8Array(p.buffer, p.byteOffset, p.expected);
  } catch {
    throw TYPE('decodePixels: buffer is detached or unreadable');
  }
  const count = p.width * p.height;
  const pixels = new Uint8Array(count * 4);
  if (p.format === 'rgba8') {
    pixels.set(bytes.subarray(0, p.expected));
  } else if (p.format === 'gray8') {
    for (let i = 0; i < count; i += 1) {
      const gray = bytes[i];
      const o = i * 4;
      pixels[o] = gray;
      pixels[o + 1] = gray;
      pixels[o + 2] = gray;
      pixels[o + 3] = 255;
    }
  } else {
    for (let i = 0; i < count; i += 1) {
      const value = bytes[i * 2] | (bytes[i * 2 + 1] << 8);
      const r = (value >> 11) & 0x1f;
      const g = (value >> 5) & 0x3f;
      const b = value & 0x1f;
      const o = i * 4;
      pixels[o] = (r << 3) | (r >> 2);
      pixels[o + 1] = (g << 2) | (g >> 4);
      pixels[o + 2] = (b << 3) | (b >> 2);
      pixels[o + 3] = 255;
    }
  }
  return { width: p.width, height: p.height, format: p.format, pixels };
}

/**
 * Main-thread simulation fallback: clone the Float32Array or Float64Array
 * state and run deterministic gravity and linear-drag Euler steps. Inputs are
 * never mutated; returns `{ positions, velocities, steps, dt, dimensions }`.
 */
export function simulateSteps(payload) {
  const p = simulationPayloadOf(payload, 'simulateSteps: payload');
  const positions = p.positions.slice();
  const velocities = p.velocities.slice();
  const { dimensions, dt, steps, gravity, drag } = p;
  for (let step = 0; step < steps; step += 1) {
    for (let i = 0; i < positions.length; i += 1) {
      const axis = i % dimensions;
      const v = velocities[i] + (gravity[axis] - velocities[i] * drag) * dt;
      velocities[i] = v;
      positions[i] += v * dt;
    }
  }
  return { positions, velocities, steps, dt, dimensions };
}

function subscribe(target, type, handler) {
  if (typeof target.addEventListener === 'function') {
    target.addEventListener(type, handler);
    return () => {
      if (typeof target.removeEventListener === 'function') {
        target.removeEventListener(type, handler);
      }
    };
  }
  if (typeof target.on === 'function') {
    target.on(type, handler);
    return () => {
      if (typeof target.off === 'function') target.off(type, handler);
      else if (typeof target.removeListener === 'function') target.removeListener(type, handler);
    };
  }
  const property = type === 'message' ? 'onmessage' : type === 'error' ? 'onerror' : 'onmessageerror';
  const previous = target[property];
  target[property] = handler;
  return () => {
    if (target[property] === handler) target[property] = previous ?? null;
  };
}

function messageDataOf(input) {
  if (input !== null && typeof input === 'object' && 'data' in input
    && !('id' in input) && !('result' in input) && !('error' in input)) {
    return input.data;
  }
  return input;
}

function errorDetailOf(event, fallback) {
  if (typeof event === 'string' && event.trim() !== '') return event;
  if (event !== null && event !== undefined && typeof event === 'object') {
    if (typeof event.message === 'string' && event.message.trim() !== '') return event.message;
    const nested = event.error;
    if (nested && typeof nested.message === 'string' && nested.message.trim() !== '') {
      return nested.message;
    }
  }
  return fallback;
}

/**
 * Worker-side message handler for the injected scope (a DedicatedWorkerGlobalScope
 * or a test fake): answers `{ id, kind, payload }` with `{ id, result }` and the
 * result transfer list, or `{ id, error: { message } }` when the task fails.
 * Returns `{ dispose() }` to unsubscribe.
 */
export function serveWorker(scope) {
  if ((typeof scope !== 'object' && typeof scope !== 'function')
    || scope === null || typeof scope.postMessage !== 'function') {
    throw TYPE('serveWorker: scope must provide postMessage');
  }
  const onMessage = (input) => {
    const message = messageDataOf(input);
    if (message === null || typeof message !== 'object') return;
    const id = message.id;
    const validId = typeof id === 'number'
      ? finite(id)
      : (typeof id === 'string' && id.trim() !== '');
    if (!validId) return;
    if (!WORKER_KINDS.includes(message.kind)) {
      scope.postMessage(
        { id, error: { message: `serveWorker: unknown job kind ${String(message.kind)}` } },
        [],
      );
      return;
    }
    try {
      if (message.kind === 'decode') {
        const result = decodePixels(message.payload);
        scope.postMessage({ id, result }, [result.pixels.buffer]);
      } else {
        const result = simulateSteps(message.payload);
        scope.postMessage({ id, result }, transferList(result));
      }
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      scope.postMessage({ id, error: { message: text } }, []);
    }
  };
  const unsubscribe = subscribe(scope, 'message', onMessage);
  return { dispose: unsubscribe };
}

function fallbacksOf(value) {
  if (value === undefined) return { decode: decodePixels, simulation: simulateSteps };
  const provided = objectOf(value, 'createWorkerPool: fallbacks must be an object');
  const handlers = { decode: decodePixels, simulation: simulateSteps };
  for (const kind of WORKER_KINDS) {
    if (provided[kind] !== undefined) {
      if (typeof provided[kind] !== 'function') {
        throw TYPE(`createWorkerPool: fallbacks.${kind} must be a function`);
      }
      handlers[kind] = provided[kind];
    }
  }
  return handlers;
}

function transferOf(value, fallback, name) {
  if (value === undefined) return fallback;
  if (!Array.isArray(value)) {
    throw TYPE(`${name}: transfer must be an array of ArrayBuffers`);
  }
  const out = [];
  const seen = new Set();
  for (const entry of value) {
    if (!isArrayBuffer(entry)) {
      throw TYPE(`${name}: transfer entries must be ArrayBuffers`);
    }
    if (!seen.has(entry)) {
      seen.add(entry);
      out.push(entry);
    }
  }
  return out;
}

function jobOf(job) {
  const name = 'createWorkerPool.run';
  const source = objectOf(job, `${name}: job must be an object`);
  if (!WORKER_KINDS.includes(source.kind)) {
    throw TYPE(`${name}: job kind must be decode or simulation`);
  }
  const payload = objectOf(source.payload, `${name}: job payload must be an object`);
  if (source.kind === 'decode') {
    const normalized = decodePayloadOf(payload, `${name}: decode payload`);
    const canonical = {
      buffer: normalized.buffer,
      byteOffset: normalized.byteOffset,
      byteLength: normalized.byteLength,
      width: normalized.width,
      height: normalized.height,
      format: normalized.format,
    };
    return {
      kind: 'decode',
      payload: canonical,
      transfer: transferOf(source.transfer, [canonical.buffer], name),
      budget: normalized.byteLength,
    };
  }
  const normalized = simulationPayloadOf(payload, `${name}: simulation payload`);
  const canonical = {
    positions: normalized.positions,
    velocities: normalized.velocities,
    dimensions: normalized.dimensions,
    dt: normalized.dt,
    steps: normalized.steps,
    gravity: normalized.gravity,
    drag: normalized.drag,
  };
  return {
    kind: 'simulation',
    payload: canonical,
    transfer: transferOf(
      source.transfer,
      transferList([canonical.positions, canonical.velocities]),
      name,
    ),
    budget: normalized.steps,
  };
}

function supportsEvents(worker) {
  return typeof worker.addEventListener === 'function'
    || typeof worker.on === 'function'
    || 'onmessage' in worker;
}

/**
 * Create a worker pool over an injected `createWorker(index)` factory. Spawns
 * are lazy and capped by the smaller of settings.poolSize and the tier's max
 * workers; pending work queues up to the smaller of settings.maxQueue and the
 * tier's max queue. When workers are disabled, absent or fail to spawn, jobs
 * run through the injected fallback handlers (or reject when fallback is off).
 */
export function createWorkerPool(options = {}) {
  const opts = objectOf(options, 'createWorkerPool: options must be an object');
  if (opts.createWorker !== undefined && opts.createWorker !== null
    && typeof opts.createWorker !== 'function') {
    throw TYPE('createWorkerPool: createWorker must be a function');
  }
  const createWorker = typeof opts.createWorker === 'function' ? opts.createWorker : null;
  const settings = workersSettings(opts.settings === undefined ? {} : opts.settings);
  const tier = resolveWorkersTier(opts.tier);
  const fallbacks = fallbacksOf(opts.fallbacks);
  const maxWorkers = Math.min(settings.poolSize, tier.maxWorkers);
  const maxQueue = Math.min(settings.maxQueue, tier.maxQueue);

  const records = [];
  const queue = [];
  const pending = new Set();
  const counters = { spawned: 0, completed: 0, failed: 0, fallbacks: 0, timeouts: 0 };
  let nextId = 1;
  let destroyed = false;

  function clearEntryTimer(entry) {
    if (entry.timer !== null) {
      clearTimeout(entry.timer);
      entry.timer = null;
    }
  }

  function finishResolve(entry, result) {
    if (entry.settled) return;
    entry.settled = true;
    pending.delete(entry);
    clearEntryTimer(entry);
    counters.completed += 1;
    entry.resolve(result);
  }

  function finishReject(entry, error, countFailed = true) {
    if (entry.settled) return;
    entry.settled = true;
    pending.delete(entry);
    clearEntryTimer(entry);
    if (countFailed) counters.failed += 1;
    entry.reject(error);
  }

  function retire(record) {
    if (record.retired) return;
    record.retired = true;
    const index = records.indexOf(record);
    if (index !== -1) records.splice(index, 1);
    for (const unsubscribe of record.unsubscribes) {
      try {
        unsubscribe();
      } catch {
        // a disposed scope may already be torn down
      }
    }
    record.unsubscribes.length = 0;
    try {
      record.worker.terminate?.();
    } catch {
      // terminate is best effort
    }
  }

  function runFallback(entry) {
    counters.fallbacks += 1;
    Promise.resolve()
      .then(() => {
        if (destroyed || entry.settled) return undefined;
        return fallbacks[entry.kind](entry.payload);
      })
      .then(
        (result) => {
          if (destroyed || entry.settled) return;
          finishResolve(entry, result);
        },
        (error) => {
          if (destroyed || entry.settled) return;
          finishReject(entry, error instanceof Error ? error : new Error(String(error)));
        },
      );
  }

  function handleTimeout(entry, record) {
    if (entry.settled) return;
    if (record && record.entry === entry) {
      record.entry = null;
      record.busy = false;
      entry.record = null;
      retire(record);
    }
    counters.timeouts += 1;
    finishReject(entry, errorWithCode(`workers: job timed out after ${settings.timeout} ms`, 'workers/timeout'));
    pump();
  }

  function send(entry, record) {
    record.busy = true;
    record.entry = entry;
    entry.record = record;
    const transfer = settings.transfer ? entry.transfer.slice() : [];
    try {
      record.worker.postMessage({ id: entry.id, kind: entry.kind, payload: entry.payload }, transfer);
    } catch (error) {
      record.busy = false;
      record.entry = null;
      entry.record = null;
      finishReject(entry, error instanceof Error ? error : new Error(String(error)));
      pump();
      return;
    }
    if (entry.settled) return;
    entry.timer = setTimeout(() => handleTimeout(entry, record), settings.timeout);
    entry.timer.unref?.();
  }

  function attach(record) {
    const { worker } = record;
    const onMessage = (input) => {
      if (record.retired) return;
      const data = messageDataOf(input);
      if (data === null || typeof data !== 'object') return;
      const entry = record.entry;
      if (!entry || data.id !== entry.id) return;
      record.busy = false;
      record.entry = null;
      entry.record = null;
      if (data.error !== undefined && data.error !== null) {
        const text = typeof data.error === 'string'
          ? data.error
          : (typeof data.error.message === 'string' && data.error.message !== ''
            ? data.error.message
            : 'worker task failed');
        finishReject(entry, errorWithCode(`workers: ${text}`, 'workers/task'));
      } else {
        finishResolve(entry, data.result);
      }
      pump();
    };
    const onError = (event) => {
      if (record.retired) return;
      const entry = record.entry;
      if (entry) {
        record.entry = null;
        record.busy = false;
        entry.record = null;
      }
      retire(record);
      if (entry) {
        finishReject(
          entry,
          errorWithCode(`workers: ${errorDetailOf(event, 'worker error')}`, 'workers/worker-error'),
        );
      }
      pump();
    };
    const onMessageError = (event) => {
      if (record.retired) return;
      const entry = record.entry;
      if (entry) {
        record.entry = null;
        record.busy = false;
        entry.record = null;
      }
      retire(record);
      if (entry) {
        finishReject(
          entry,
          errorWithCode(`workers: ${errorDetailOf(event, 'worker message error')}`, 'workers/message-error'),
        );
      }
      pump();
    };
    record.unsubscribes.push(
      subscribe(worker, 'message', onMessage),
      subscribe(worker, 'error', onError),
      subscribe(worker, 'messageerror', onMessageError),
    );
  }

  function trySpawn() {
    if (createWorker === null) return null;
    let worker;
    try {
      worker = createWorker(records.length);
    } catch {
      return null;
    }
    if (worker === null || typeof worker !== 'object'
      || typeof worker.postMessage !== 'function' || !supportsEvents(worker)) {
      return null;
    }
    const record = { worker, busy: false, entry: null, retired: false, unsubscribes: [] };
    records.push(record);
    counters.spawned += 1;
    attach(record);
    return record;
  }

  function pump() {
    if (destroyed) return;
    while (queue.length > 0) {
      const idle = records.find((record) => !record.busy && !record.retired);
      if (idle) {
        send(queue.shift(), idle);
        continue;
      }
      if (createWorker !== null && records.length < maxWorkers) {
        const record = trySpawn();
        if (record) {
          send(queue.shift(), record);
          continue;
        }
        const entry = queue.shift();
        if (settings.fallback) runFallback(entry);
        else {
          finishReject(
            entry,
            errorWithCode('workers: could not create a worker and fallback is disabled', 'workers/no-worker'),
          );
        }
        continue;
      }
      break;
    }
  }

  function run(job) {
    if (destroyed) {
      return Promise.reject(errorWithCode('workers: pool is destroyed', 'workers/destroyed'));
    }
    const prepared = jobOf(job);
    if (prepared.kind === 'decode' && prepared.budget > tier.maxDecodeBytes) {
      throw RANGE(
        `createWorkerPool.run: ${prepared.budget} decode bytes exceed the ${tier.quality} budget of ${tier.maxDecodeBytes}`,
      );
    }
    if (prepared.kind === 'simulation' && prepared.budget > tier.maxSimulationSteps) {
      throw RANGE(
        `createWorkerPool.run: ${prepared.budget} simulation steps exceed the ${tier.quality} budget of ${tier.maxSimulationSteps}`,
      );
    }
    const workersPossible = settings.enabled && createWorker !== null;
    if (workersPossible) {
      const idle = records.some((record) => !record.busy && !record.retired);
      if (!idle && records.length >= maxWorkers && queue.length >= maxQueue) {
        throw RANGE(`createWorkerPool.run: queue is full (maxQueue=${maxQueue})`);
      }
    }
    return new Promise((resolve, reject) => {
      const entry = {
        id: nextId,
        kind: prepared.kind,
        payload: prepared.payload,
        transfer: prepared.transfer,
        resolve,
        reject,
        settled: false,
        timer: null,
        record: null,
      };
      nextId += 1;
      pending.add(entry);
      if (!workersPossible) {
        if (settings.fallback) runFallback(entry);
        else {
          finishReject(
            entry,
            errorWithCode('workers: no worker available and fallback is disabled', 'workers/no-worker'),
          );
        }
        return;
      }
      if (queue.length > 0) {
        queue.push(entry);
        pump();
        return;
      }
      const idle = records.find((record) => !record.busy && !record.retired);
      if (idle) {
        send(entry, idle);
        return;
      }
      if (records.length < maxWorkers) {
        const record = trySpawn();
        if (record) {
          send(entry, record);
          return;
        }
        if (settings.fallback) {
          runFallback(entry);
          return;
        }
        finishReject(
          entry,
          errorWithCode('workers: could not create a worker and fallback is disabled', 'workers/no-worker'),
        );
        return;
      }
      queue.push(entry);
    });
  }

  function stats() {
    return {
      quality: tier.quality,
      maxWorkers,
      maxQueue,
      workers: records.length,
      active: records.filter((record) => record.busy && !record.retired).length,
      queued: queue.length,
      spawned: counters.spawned,
      completed: counters.completed,
      failed: counters.failed,
      fallbacks: counters.fallbacks,
      timeouts: counters.timeouts,
      destroyed,
    };
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    queue.length = 0;
    for (const record of records.slice()) {
      const entry = record.entry;
      record.entry = null;
      record.busy = false;
      if (entry) entry.record = null;
      retire(record);
    }
    const error = errorWithCode('workers: pool is destroyed', 'workers/destroyed');
    for (const entry of [...pending]) finishReject(entry, error, false);
  }

  return {
    run,
    decode(source, options = {}) {
      const opts = optionsOf(options, 'createWorkerPool.decode');
      return run(decodeJob(source, { ...opts, tier: opts.tier ?? tier.quality }));
    },
    simulate(state, options = {}) {
      const opts = optionsOf(options, 'createWorkerPool.simulate');
      return run(simulationJob(state, { ...opts, tier: opts.tier ?? tier.quality }));
    },
    stats,
    destroy,
  };
}

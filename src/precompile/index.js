// Opt-in shader precompile module: KHR_parallel_shader_compile completion
// polling, a mount-time warm-up with a timeout, a stable shader source hash
// manifest, a bounded GL error ring and a non-throwing per-call error watcher.
// Plain data only: no three import, no scene objects and no DOM writes.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const EXTENSION = 'KHR_parallel_shader_compile';

export const COMPLETION_STATUS_KHR = 0x91b1;

function number(value, name) {
  if (!finite(value)) {
    throw TYPE(`${name} must be a finite number`);
  }
  return value;
}

function nonNegative(value, name) {
  const numeric = number(value, name);
  if (numeric < 0) {
    throw TYPE(`${name} must be at least 0`);
  }
  return numeric;
}

function optionsOf(value, name) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw TYPE(`${name}: options must be an object`);
  }
  return value;
}

function programEntriesOf(programs) {
  const name = 'pollCompile: programs';
  if (programs === null || typeof programs !== 'object') {
    throw TYPE(`${name} must be an object, Map or array`);
  }
  const entries = [];
  const seen = new Set();
  const add = (id, program, label) => {
    if (typeof id !== 'string' || id.trim() === '') {
      throw TYPE(`${label}: id must be a non-empty string`);
    }
    if (seen.has(id)) {
      throw TYPE(`${name}: duplicate program id ${id}`);
    }
    if (program === null || program === undefined) {
      throw TYPE(`${label}: program is required`);
    }
    seen.add(id);
    entries.push({ id, program });
  };
  if (Array.isArray(programs)) {
    for (let index = 0; index < programs.length; index += 1) {
      const item = optionsOf(programs[index], `${name}[${index}]`);
      if (!Object.prototype.hasOwnProperty.call(item, 'program')) {
        throw TYPE(`${name}[${index}]: program is required`);
      }
      add(item.id, item.program, `${name}[${index}]`);
    }
    return entries;
  }
  if (programs instanceof Map) {
    for (const [id, program] of programs) {
      add(id, program, `${name}.get(${String(id)})`);
    }
    return entries;
  }
  for (const [id, program] of Object.entries(programs)) {
    add(id, program, `${name}.${id}`);
  }
  return entries;
}

/**
 * Poll KHR_parallel_shader_compile completion for a set of programs through
 * the injected GL object. Reports pending and done ids; without the extension
 * (or without a status reader) every program is reported done immediately.
 */
export function pollCompile(gl, programs) {
  if (gl !== null && gl !== undefined && typeof gl !== 'object' && typeof gl !== 'function') {
    throw TYPE('pollCompile: gl must be an object');
  }
  const entries = programEntriesOf(programs);
  const hasProgramParameter = gl !== null && gl !== undefined
    && typeof gl.getProgramParameter === 'function';
  const hasParameter = gl !== null && gl !== undefined && typeof gl.getParameter === 'function';
  let reader = null;
  if (hasProgramParameter) {
    reader = (program) => gl.getProgramParameter(program, COMPLETION_STATUS_KHR);
  } else if (hasParameter) {
    reader = (program) => {
      let value;
      try {
        value = gl.getParameter(COMPLETION_STATUS_KHR, program);
      } catch {
        value = undefined;
      }
      if (value !== undefined) return value;
      try {
        return gl.getParameter(program, COMPLETION_STATUS_KHR);
      } catch {
        return gl.getParameter(program);
      }
    };
  }
  let supported = false;
  if (gl !== null && gl !== undefined) {
    if (typeof gl.getExtension === 'function') {
      let extension;
      try {
        extension = gl.getExtension(EXTENSION);
      } catch {
        extension = null;
      }
      supported = Boolean(extension) && reader !== null;
    } else {
      supported = reader !== null;
    }
  }
  if (!supported) {
    return {
      supported: false,
      pending: [],
      done: entries.map((entry) => entry.id),
    };
  }
  const pending = [];
  const done = [];
  for (const entry of entries) {
    if (reader(entry.program)) {
      done.push(entry.id);
    } else {
      pending.push(entry.id);
    }
  }
  return { supported: true, pending, done };
}

function readyOf(result) {
  if (typeof result === 'boolean') return result;
  if (result === null || result === undefined) return false;
  if (Array.isArray(result)) return result.length === 0;
  if (typeof result === 'object') {
    if (Array.isArray(result.pending)) return result.pending.length === 0;
    if (typeof result.done === 'boolean') return result.done;
    if (typeof result.ready === 'boolean') return result.ready;
  }
  return Boolean(result);
}

function defaultNow() {
  if (typeof globalThis.performance?.now === 'function') {
    return globalThis.performance.now();
  }
  return Date.now();
}

function nextTick() {
  return new Promise((resolve) => {
    if (typeof globalThis.requestAnimationFrame === 'function') {
      globalThis.requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

/**
 * Mount-time shader warm-up: run compile() once, then poll() until every
 * program is ready or timeoutMs has elapsed. Resolves `{ done, timedOut, ms }`
 * where done is true only when every program became ready.
 */
export function warmup(options = {}) {
  const opts = optionsOf(options, 'warmup');
  if (typeof opts.compile !== 'function') {
    throw TYPE('warmup: compile must be a function');
  }
  if (typeof opts.poll !== 'function') {
    throw TYPE('warmup: poll must be a function');
  }
  const compile = opts.compile;
  const poll = opts.poll;
  const timeoutMs = opts.timeoutMs === undefined
    ? 500
    : nonNegative(opts.timeoutMs, 'warmup: timeoutMs');
  const clock = opts.now === undefined ? defaultNow : opts.now;
  if (typeof clock !== 'function') {
    throw TYPE('warmup: now must be a function');
  }
  const readClock = () => number(clock(), 'warmup: now()');
  const start = readClock();
  return (async () => {
    await compile();
    for (;;) {
      const ready = readyOf(await poll());
      const elapsed = Math.max(0, readClock() - start);
      if (ready) return { done: true, timedOut: false, ms: elapsed };
      if (elapsed >= timeoutMs) return { done: false, timedOut: true, ms: elapsed };
      await nextTick();
    }
  })();
}

function fnv1aHex(text) {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

/**
 * Stable manifest of shader sources: an object or Map of id to source string
 * returned as id-sorted `{ id, hash }` rows using a small pure FNV-1a hash.
 */
export function shaderManifest(sources) {
  if (sources === null || typeof sources !== 'object' || Array.isArray(sources)) {
    throw TYPE('shaderManifest: sources must be an object or Map');
  }
  const entries = sources instanceof Map ? [...sources.entries()] : Object.entries(sources);
  const seen = new Set();
  const rows = [];
  for (const [id, source] of entries) {
    if (typeof id !== 'string' || id.trim() === '') {
      throw TYPE('shaderManifest: ids must be non-empty strings');
    }
    if (seen.has(id)) {
      throw TYPE(`shaderManifest: duplicate id ${id}`);
    }
    seen.add(id);
    if (typeof source !== 'string') {
      throw TYPE(`shaderManifest: ${id} source must be a string`);
    }
    rows.push({ id, hash: fnv1aHex(source) });
  }
  rows.sort((left, right) => (left.id < right.id ? -1 : left.id > right.id ? 1 : 0));
  return rows;
}

/**
 * Bounded GL error ring: push(entry) appends and overwrites the oldest entry
 * when full, drain() returns chronological entries and empties it, snapshot()
 * returns the capacity, counts and chronological entry copy.
 */
export function createErrorRing(size) {
  if (!Number.isInteger(size) || size <= 0) {
    throw TYPE('createErrorRing: size must be a positive integer');
  }
  const capacity = size;
  let entries = [];
  let total = 0;
  let dropped = 0;
  function snapshot() {
    return {
      capacity,
      count: entries.length,
      total,
      dropped,
      entries: entries.slice(),
    };
  }
  function push(entry) {
    if (entry === undefined) {
      throw TYPE('createErrorRing.push: entry is required');
    }
    total += 1;
    if (entries.length === capacity) {
      entries.shift();
      dropped += 1;
    }
    entries.push(entry);
    return snapshot();
  }
  function drain() {
    const drained = entries.slice();
    entries = [];
    return drained;
  }
  return { push, drain, snapshot };
}

/**
 * Read gl.getError() once and push non-zero numeric error codes into the ring.
 * A throwing getError (or push) is swallowed and reported as null.
 */
export function watchGlErrors(gl, ring) {
  if (gl === null || typeof gl !== 'object' || typeof gl.getError !== 'function') {
    throw TYPE('watchGlErrors: gl.getError must be a function');
  }
  if (ring === null || typeof ring !== 'object' || typeof ring.push !== 'function') {
    throw TYPE('watchGlErrors: ring with push is required');
  }
  let code;
  try {
    code = gl.getError();
  } catch {
    return null;
  }
  if (typeof code !== 'number' || !Number.isFinite(code)) return null;
  if (code !== 0) {
    try {
      ring.push(code);
    } catch {
      return null;
    }
  }
  return code;
}

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import {
  COMPLETION_STATUS_KHR,
  createErrorRing,
  pollCompile,
  shaderManifest,
  warmup,
  watchGlErrors,
} from '../src/precompile/index.js';

test('pollCompile reads COMPLETION_STATUS_KHR through getProgramParameter', () => {
  assert.equal(COMPLETION_STATUS_KHR, 0x91b1);
  const extensionCalls = [];
  const parameterCalls = [];
  const programs = {
    vertex: { ready: true },
    fragment: { ready: false },
  };
  const gl = {
    getExtension(name) {
      extensionCalls.push(name);
      return { COMPLETION_STATUS_KHR };
    },
    getProgramParameter(program, pname) {
      parameterCalls.push({ program, pname });
      return program.ready;
    },
    getParameter() {
      throw new Error('getParameter should not be used');
    },
  };
  const result = pollCompile(gl, programs);
  assert.deepEqual(result, {
    supported: true,
    pending: ['fragment'],
    done: ['vertex'],
  });
  assert.deepEqual(extensionCalls, ['KHR_parallel_shader_compile']);
  assert.equal(parameterCalls.length, 2);
  assert.equal(parameterCalls[0].pname, 0x91b1);
  assert.equal(parameterCalls[1].pname, 0x91b1);
  assert.equal(parameterCalls[0].program, programs.vertex);
  assert.equal(parameterCalls[1].program, programs.fragment);
});

test('pollCompile reads pending and done ids through injected getParameter', () => {
  const calls = [];
  const gl = {
    getParameter(pname, program) {
      calls.push({ pname, program });
      return program.done;
    },
  };
  const programs = new Map([
    ['a', { done: true }],
    ['b', { done: false }],
    ['c', { done: 1 }],
  ]);
  const result = pollCompile(gl, programs);
  assert.deepEqual(result, {
    supported: true,
    pending: ['b'],
    done: ['a', 'c'],
  });
  assert.equal(calls.length, 3);
  for (const call of calls) {
    assert.equal(call.pname, 0x91b1);
    assert.equal(typeof call.program, 'object');
  }

  const listed = pollCompile({
    getParameter(pname, program) {
      assert.equal(pname, 0x91b1);
      return program.ready;
    },
  }, [
    { id: 'second', program: { ready: false } },
    { id: 'first', program: { ready: true } },
  ]);
  assert.deepEqual(listed, {
    supported: true,
    pending: ['second'],
    done: ['first'],
  });
});

test('pollCompile reports every program done without the extension', () => {
  const calls = [];
  const gl = {
    getExtension(name) {
      calls.push(name);
      return null;
    },
    getParameter() {
      throw new Error('status must not be read without the extension');
    },
  };
  const result = pollCompile(gl, { a: {}, b: {} });
  assert.deepEqual(result, {
    supported: false,
    pending: [],
    done: ['a', 'b'],
  });
  assert.deepEqual(calls, ['KHR_parallel_shader_compile']);

  const throwing = {
    getExtension() {
      throw new Error('extension lookup failed');
    },
    getParameter() {
      throw new Error('status must not be read after a failed lookup');
    },
  };
  assert.deepEqual(pollCompile(throwing, { a: {} }), {
    supported: false,
    pending: [],
    done: ['a'],
  });

  assert.deepEqual(pollCompile({}, { a: {}, b: {} }), {
    supported: false,
    pending: [],
    done: ['a', 'b'],
  });
  assert.deepEqual(pollCompile(null, { a: {} }), {
    supported: false,
    pending: [],
    done: ['a'],
  });
  assert.deepEqual(pollCompile(undefined, new Map([['a', {}]])), {
    supported: false,
    pending: [],
    done: ['a'],
  });
  assert.deepEqual(pollCompile({ getExtension: () => ({}) }, { a: {} }), {
    supported: false,
    pending: [],
    done: ['a'],
  });
  assert.deepEqual(pollCompile({
    getExtension: () => ({ COMPLETION_STATUS_KHR }),
    getProgramParameter: () => true,
  }, {}), {
    supported: true,
    pending: [],
    done: [],
  });
});

test('pollCompile throws TypeError on invalid gl and program inputs', () => {
  const gl = { getExtension: () => ({}), getProgramParameter: () => true };
  for (const bad of [5, 'x', true]) {
    assert.throws(() => pollCompile(bad, {}), TypeError);
  }
  for (const bad of [null, undefined, 'x', 5, true]) {
    assert.throws(() => pollCompile(gl, bad), TypeError);
  }
  assert.throws(() => pollCompile(gl, [null]), TypeError);
  assert.throws(() => pollCompile(gl, [[]]), TypeError);
  assert.throws(() => pollCompile(gl, [{ program: {} }]), TypeError);
  assert.throws(() => pollCompile(gl, [{ id: '', program: {} }]), TypeError);
  assert.throws(() => pollCompile(gl, [{ id: 'a' }]), TypeError);
  assert.throws(() => pollCompile(gl, [{ id: 'a', program: null }]), TypeError);
  assert.throws(() => pollCompile(gl, [
    { id: 'a', program: {} },
    { id: 'a', program: {} },
  ]), TypeError);
  assert.throws(() => pollCompile(gl, { '': {} }), TypeError);
  assert.throws(() => pollCompile(gl, { a: null }), TypeError);
  assert.throws(() => pollCompile(gl, { a: undefined }), TypeError);
  assert.throws(() => pollCompile(gl, new Map([[5, {}]])), TypeError);
  assert.throws(() => pollCompile(gl, new Map([['a', null]])), TypeError);
});

test('warmup resolves done immediately when poll reports ready', async () => {
  let compileCalls = 0;
  let pollCalls = 0;
  const times = [50, 62];
  let index = 0;
  const result = await warmup({
    compile() {
      compileCalls += 1;
    },
    poll() {
      pollCalls += 1;
      return { pending: [], done: ['a'] };
    },
    timeoutMs: 500,
    now: () => times[Math.min(index++, times.length - 1)],
  });
  assert.deepEqual(result, { done: true, timedOut: false, ms: 12 });
  assert.equal(compileCalls, 1);
  assert.equal(pollCalls, 1);

  const answers = [false, ['a'], true];
  let timedPolls = 0;
  let time = 0;
  const falseReady = await warmup({
    compile: async () => {},
    poll: async () => {
      timedPolls += 1;
      return answers.shift();
    },
    timeoutMs: 1000,
    now: () => {
      time += 10;
      return time;
    },
  });
  assert.equal(falseReady.done, true);
  assert.equal(falseReady.timedOut, false);
  assert.equal(falseReady.ms, 30);
  assert.equal(timedPolls, 3);
});

test('warmup polls until ready, times out and integrates with pollCompile', async () => {
  let polls = 0;
  const answers = [false, { done: false }, ['pending'], true];
  const times = [10, 20, 30, 40, 50];
  let timeIndex = 0;
  const result = await warmup({
    compile() {},
    poll() {
      polls += 1;
      return answers.shift();
    },
    timeoutMs: 100,
    now: () => times[Math.min(timeIndex++, times.length - 1)],
  });
  assert.deepEqual(result, { done: true, timedOut: false, ms: 40 });
  assert.equal(polls, 4);

  const timeoutTimes = [0, 40, 80, 120, 160];
  let timeoutIndex = 0;
  let pollCount = 0;
  const timedOut = await warmup({
    compile() {},
    poll() {
      pollCount += 1;
      return false;
    },
    timeoutMs: 100,
    now: () => timeoutTimes[Math.min(timeoutIndex++, timeoutTimes.length - 1)],
  });
  assert.deepEqual(timedOut, { done: false, timedOut: true, ms: 120 });
  assert.equal(pollCount, 3);

  const zero = await warmup({
    compile() {},
    poll: () => false,
    timeoutMs: 0,
    now: () => 7,
  });
  assert.deepEqual(zero, { done: false, timedOut: true, ms: 0 });

  let ready = false;
  let glPolls = 0;
  const gl = {
    getExtension: () => ({ COMPLETION_STATUS_KHR }),
    getProgramParameter(program, pname) {
      assert.equal(pname, 0x91b1);
      return ready;
    },
  };
  const integrated = await warmup({
    compile() {},
    poll() {
      glPolls += 1;
      if (glPolls >= 3) ready = true;
      return pollCompile(gl, { main: {} });
    },
    timeoutMs: 1000,
    now: (() => {
      let time = 0;
      return () => {
        time += 10;
        return time;
      };
    })(),
  });
  assert.deepEqual(integrated, { done: true, timedOut: false, ms: 30 });
  assert.equal(glPolls, 3);
});

test('warmup rejects compile errors and validates options synchronously', async () => {
  await assert.rejects(warmup({
    compile() {
      throw new Error('compile boom');
    },
    poll: () => true,
    now: () => 0,
  }), /compile boom/);

  await assert.rejects(warmup({
    compile: async () => {},
    poll() {
      throw new Error('poll boom');
    },
    now: () => 0,
  }), /poll boom/);

  assert.throws(() => warmup(), TypeError);
  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => warmup(bad), TypeError);
  }
  assert.throws(() => warmup({ poll: () => true }), TypeError);
  assert.throws(() => warmup({ compile: () => {}, poll: 'x' }), TypeError);
  assert.throws(() => warmup({ compile: 'x', poll: () => true }), TypeError);
  assert.throws(() => warmup({ compile: () => {}, poll: () => true, timeoutMs: -1 }), TypeError);
  assert.throws(() => warmup({ compile: () => {}, poll: () => true, timeoutMs: '10' }), TypeError);
  assert.throws(() => warmup({ compile: () => {}, poll: () => true, now: 'x' }), TypeError);
  assert.throws(() => warmup({ compile: () => {}, poll: () => true, now: () => 'x' }), TypeError);
  assert.throws(() => warmup({ compile: () => {}, poll: false }), TypeError);
});

test('shaderManifest returns stable id-sorted FNV-1a hash rows', () => {
  assert.deepEqual(shaderManifest({ b: 'b', a: 'a' }), [
    { id: 'a', hash: 'e40c292c' },
    { id: 'b', hash: 'e70c2de5' },
  ]);
  assert.deepEqual(shaderManifest({
    vert: 'void main(){}',
    frag: 'precision highp float;',
  }), [
    { id: 'frag', hash: '1396ac3a' },
    { id: 'vert', hash: 'a43b09cf' },
  ]);
  assert.deepEqual(shaderManifest(new Map([
    ['vert', 'void main(){}'],
    ['frag', 'precision highp float;'],
  ])), [
    { id: 'frag', hash: '1396ac3a' },
    { id: 'vert', hash: 'a43b09cf' },
  ]);
  assert.deepEqual(shaderManifest({ empty: '' }), [
    { id: 'empty', hash: '811c9dc5' },
  ]);
  assert.deepEqual(shaderManifest({}), []);
  assert.deepEqual(shaderManifest(new Map()), []);
  assert.deepEqual(shaderManifest({ a: 'a', b: 'b' }), shaderManifest({ b: 'b', a: 'a' }));
  assert.notEqual(
    shaderManifest({ a: 'a' })[0].hash,
    shaderManifest({ a: 'a ' })[0].hash,
  );

  for (const bad of [null, undefined, [], 'x', 5, true]) {
    assert.throws(() => shaderManifest(bad), TypeError);
  }
  assert.throws(() => shaderManifest({ '': 'x' }), TypeError);
  assert.throws(() => shaderManifest({ a: 5 }), TypeError);
  assert.throws(() => shaderManifest({ a: null }), TypeError);
  assert.throws(() => shaderManifest(new Map([[5, 'x']])), TypeError);
  assert.throws(() => shaderManifest(new Map([['a', null]])), TypeError);
});

test('createErrorRing wraps around, snapshots copies and drains chronologically', () => {
  const ring = createErrorRing(3);
  assert.deepEqual(ring.snapshot(), {
    capacity: 3,
    count: 0,
    total: 0,
    dropped: 0,
    entries: [],
  });
  assert.deepEqual(ring.push(1).entries, [1]);
  ring.push(2);
  ring.push(3);
  const full = ring.push(4);
  assert.deepEqual(full, {
    capacity: 3,
    count: 3,
    total: 4,
    dropped: 1,
    entries: [2, 3, 4],
  });
  ring.push(5);
  assert.deepEqual(ring.snapshot().entries, [3, 4, 5]);
  assert.equal(ring.snapshot().dropped, 2);
  const copy = ring.snapshot();
  copy.entries.push(99);
  assert.deepEqual(ring.snapshot().entries, [3, 4, 5]);
  assert.deepEqual(ring.drain(), [3, 4, 5]);
  assert.deepEqual(ring.snapshot(), {
    capacity: 3,
    count: 0,
    total: 5,
    dropped: 2,
    entries: [],
  });
  assert.deepEqual(ring.drain(), []);
  ring.push(6);
  assert.deepEqual(ring.snapshot().entries, [6]);
  assert.equal(ring.snapshot().count, 1);
  assert.equal(ring.snapshot().total, 6);

  const single = createErrorRing(1);
  single.push(null);
  single.push(0);
  single.push({ code: 1282 });
  assert.deepEqual(single.snapshot().entries, [{ code: 1282 }]);
  assert.equal(single.snapshot().dropped, 2);
  assert.equal(single.snapshot().total, 3);
  assert.throws(() => single.push(), TypeError);
  assert.throws(() => single.push(undefined), TypeError);

  for (const bad of [undefined, null, 0, -1, 1.5, '3', Number.NaN, Infinity]) {
    assert.throws(() => createErrorRing(bad), TypeError);
  }
});

test('watchGlErrors records non-zero codes once per call without throwing', () => {
  const codes = [0, 1282, 0, 1281, 1282];
  let calls = 0;
  const gl = {
    getError() {
      calls += 1;
      return codes.shift();
    },
  };
  const ring = createErrorRing(2);
  const results = [];
  for (let index = 0; index < 5; index += 1) {
    results.push(watchGlErrors(gl, ring));
  }
  assert.deepEqual(results, [0, 1282, 0, 1281, 1282]);
  assert.equal(calls, 5);
  assert.deepEqual(ring.snapshot(), {
    capacity: 2,
    count: 2,
    total: 3,
    dropped: 1,
    entries: [1281, 1282],
  });

  const throwingCalls = [];
  const throwing = {
    getError() {
      throwingCalls.push(true);
      throw new Error('lost context');
    },
  };
  assert.equal(watchGlErrors(throwing, ring), null);
  assert.equal(throwingCalls.length, 1);
  assert.deepEqual(ring.snapshot().entries, [1281, 1282]);

  assert.equal(watchGlErrors({ getError: () => 1282 }, {
    push() {
      throw new Error('ring refused');
    },
  }), null);
  assert.equal(watchGlErrors({ getError: () => 'bad' }, ring), null);
  assert.equal(watchGlErrors({ getError: () => Number.NaN }, ring), null);
  assert.deepEqual(ring.snapshot().entries, [1281, 1282]);

  for (const bad of [null, undefined, {}, 5, 'x']) {
    assert.throws(() => watchGlErrors(bad, ring), TypeError);
  }
  for (const bad of [null, undefined, {}, 5, 'x']) {
    assert.throws(() => watchGlErrors({ getError: () => 0 }, bad), TypeError);
  }
});

test('the precompile module exports its helpers, imports no three and writes no DOM', () => {
  const source = readFileSync(new URL('../src/precompile/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(/);
  assert.doesNotMatch(source, /\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material|Renderer|WebGLRenderer)\b/);
  assert.doesNotMatch(source, /setAttribute|removeAttribute|innerHTML|textContent\s*=|appendChild|removeChild|createElement|\.style\b/);
  assert.match(source, /export const COMPLETION_STATUS_KHR = 0x91b1/);
  assert.match(source, /export function pollCompile/);
  assert.match(source, /export function warmup/);
  assert.match(source, /export function shaderManifest/);
  assert.match(source, /export function createErrorRing/);
  assert.match(source, /export function watchGlErrors/);
  assert.equal(defaultEntry.pollCompile, undefined);
  assert.equal(defaultEntry.warmup, undefined);
  assert.equal(defaultEntry.shaderManifest, undefined);
  assert.equal(defaultEntry.createErrorRing, undefined);
  assert.equal(defaultEntry.watchGlErrors, undefined);
  const entry = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(entry, /precompile/);
});

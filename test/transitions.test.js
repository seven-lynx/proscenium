import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import {
  createTransitionMachine,
  createTransitionRouter,
  runViewTransition,
  sharedElementPairs,
  supportsViewTransitions,
} from '../src/transitions/index.js';

const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} should be within ${tolerance} of ${expected}`,
  );
};

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function fakeWindow() {
  const listeners = new Map();
  return {
    addEventListener(type, handler) {
      const list = listeners.get(type) ?? [];
      list.push(handler);
      listeners.set(type, list);
    },
    removeEventListener(type, handler) {
      const list = listeners.get(type) ?? [];
      listeners.set(type, list.filter((entry) => entry !== handler));
    },
    dispatch(type, event = {}) {
      for (const handler of [...(listeners.get(type) ?? [])]) handler(event);
    },
    count(type) {
      return (listeners.get(type) ?? []).length;
    },
  };
}

function fakeHistory(initial = 'a') {
  const calls = [];
  const win = fakeWindow();
  let current = initial;
  const history = {
    window: win,
    onNavigate: null,
    get route() {
      return current;
    },
    navigate(id, options) {
      calls.push({ id, options });
      history.onNavigate?.();
      current = id;
      return Promise.resolve(id);
    },
  };
  return { history, calls, win };
}

function viewDocument({ failStart = false, skipError = false } = {}) {
  const calls = { transitions: 0, callbacks: 0, skips: 0 };
  const doc = {
    calls,
    lastTransition: null,
    startViewTransition(update) {
      calls.transitions += 1;
      if (failStart) throw new Error('start failed');
      const updatePromise = Promise.resolve().then(() => {
        calls.callbacks += 1;
        return update();
      });
      const transition = {
        updateCallbackDone: updatePromise,
        ready: Promise.resolve(),
        finished: updatePromise.then(() => {}, () => {}),
        skipTransition() {
          calls.skips += 1;
          if (skipError) throw new Error('skip failed');
        },
      };
      doc.lastTransition = transition;
      return transition;
    },
  };
  return doc;
}

test('supportsViewTransitions probes the injected document', () => {
  assert.equal(supportsViewTransitions(viewDocument()), true);
  assert.equal(supportsViewTransitions({ startViewTransition: () => {} }), true);
  assert.equal(supportsViewTransitions({}), false);
  assert.equal(supportsViewTransitions({ startViewTransition: null }), false);
  assert.equal(supportsViewTransitions(null), false);
  assert.equal(supportsViewTransitions(undefined), false);
  assert.equal(supportsViewTransitions([]), false);
  for (const bad of [5, 'doc', true]) {
    assert.throws(() => supportsViewTransitions(bad), TypeError);
  }
});

test('createTransitionMachine validates options and durations', () => {
  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => createTransitionMachine(bad), TypeError);
  }
  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => createTransitionMachine({ durations: bad }), TypeError);
  }
  for (const key of ['leaving', 'loading', 'entering']) {
    assert.throws(() => createTransitionMachine({ durations: { [key]: -1 } }), TypeError);
    assert.throws(() => createTransitionMachine({ durations: { [key]: Number.NaN } }), TypeError);
    assert.throws(() => createTransitionMachine({ durations: { [key]: '10' } }), TypeError);
    assert.throws(() => createTransitionMachine({ durations: { [key]: Infinity } }), TypeError);
  }
  assert.throws(() => createTransitionMachine({ initialRoute: '' }), TypeError);
  assert.throws(() => createTransitionMachine({ initialRoute: 5 }), TypeError);
  assert.throws(() => createTransitionMachine({ route: null }), TypeError);
  assert.equal(createTransitionMachine({ initialRoute: 'a' }).active, 'a');
  assert.equal(createTransitionMachine().active, null);
});

test('createTransitionMachine walks leaving, loading, entering and idle with easing', () => {
  const machine = createTransitionMachine({
    initialRoute: 'a',
    durations: { leaving: 200, loading: 100, entering: 300 },
  });
  assert.deepEqual(machine.snapshot(), {
    state: 'idle',
    route: null,
    active: 'a',
    from: null,
    progress: 0,
    eased: 0,
    easing: 'linear',
    elapsed: 0,
    duration: 0,
    loaded: false,
    generation: 0,
  });
  assert.equal(machine.state, 'idle');
  assert.equal(machine.route, null);
  assert.equal(machine.progress, 0);
  assert.equal(machine.easing, 'linear');
  assert.equal(machine.generation, 0);

  const leaving = machine.start('b');
  assert.deepEqual(leaving, {
    state: 'leaving',
    route: 'b',
    active: 'a',
    from: 'a',
    progress: 0,
    eased: 0,
    easing: 'easeInCubic',
    elapsed: 0,
    duration: 200,
    loaded: false,
    generation: 1,
  });
  assert.equal(machine.state, 'leaving');
  assert.equal(machine.route, 'b');
  assert.equal(machine.active, 'a');

  const quarter = machine.tick(50);
  assert.equal(quarter.state, 'leaving');
  close(quarter.progress, 0.25);
  close(quarter.eased, 0.015625);
  assert.equal(quarter.elapsed, 50);
  assert.equal(machine.easing, 'easeInCubic');

  const threeQuarters = machine.tick(100);
  close(threeQuarters.progress, 0.75);
  close(threeQuarters.eased, 0.421875);
  assert.equal(threeQuarters.elapsed, 150);

  const loading = machine.tick(50);
  assert.deepEqual(loading, {
    state: 'loading',
    route: 'b',
    active: 'a',
    from: 'a',
    progress: 0,
    eased: 0,
    easing: 'linear',
    elapsed: 0,
    duration: 100,
    loaded: false,
    generation: 1,
  });
  assert.equal(machine.easing, 'linear');

  const ready = machine.loaded();
  assert.equal(ready.state, 'loading');
  assert.equal(ready.loaded, true);
  assert.equal(ready.progress, 0);
  const halfLoaded = machine.tick(50);
  assert.equal(halfLoaded.state, 'loading');
  close(halfLoaded.progress, 0.5);
  close(halfLoaded.eased, 0.5);

  const entering = machine.tick(50);
  assert.deepEqual(entering, {
    state: 'entering',
    route: 'b',
    active: 'a',
    from: 'a',
    progress: 0,
    eased: 0,
    easing: 'easeOutCubic',
    elapsed: 0,
    duration: 300,
    loaded: true,
    generation: 1,
  });
  assert.equal(machine.easing, 'easeOutCubic');

  const halfEnter = machine.tick(150);
  close(halfEnter.progress, 0.5);
  close(halfEnter.eased, 0.875);

  const finished = machine.tick(150);
  assert.deepEqual(finished, {
    state: 'idle',
    route: null,
    active: 'b',
    from: null,
    progress: 0,
    eased: 0,
    easing: 'linear',
    elapsed: 0,
    duration: 0,
    loaded: false,
    generation: 1,
  });
  assert.equal(machine.state, 'idle');
  assert.equal(machine.route, null);
  assert.equal(machine.active, 'b');
  assert.equal(machine.tick(100).state, 'idle');
});

test('createTransitionMachine interrupts latest-wins and handles early load, done and cancel', () => {
  const machine = createTransitionMachine({
    initialRoute: 'a',
    durations: { leaving: 100, loading: 50, entering: 100 },
  });
  machine.start('b');
  machine.tick(50);
  assert.equal(machine.progress, 0.5);
  const interrupted = machine.start('c');
  assert.equal(interrupted.state, 'leaving');
  assert.equal(interrupted.route, 'c');
  assert.equal(interrupted.active, 'a');
  assert.equal(interrupted.from, 'a');
  assert.equal(interrupted.progress, 0);
  assert.equal(interrupted.elapsed, 0);
  assert.equal(interrupted.generation, 2);
  assert.equal(interrupted.loaded, false);

  const early = machine.loaded();
  assert.equal(early.state, 'leaving');
  assert.equal(early.loaded, true);
  assert.equal(early.progress, 0);
  const afterLeave = machine.tick(100);
  assert.equal(afterLeave.state, 'loading');
  assert.equal(afterLeave.loaded, true);
  assert.equal(afterLeave.progress, 0);
  const loadingDone = machine.tick(50);
  assert.equal(loadingDone.state, 'entering');
  assert.equal(loadingDone.loaded, true);
  const done = machine.done();
  assert.equal(done.state, 'idle');
  assert.equal(done.active, 'c');
  assert.equal(done.route, null);
  assert.equal(done.from, null);
  assert.equal(done.generation, 2);

  const cancelled = createTransitionMachine({ initialRoute: 'a' });
  cancelled.start('b');
  cancelled.tick(100);
  const reset = cancelled.cancel();
  assert.equal(reset.state, 'idle');
  assert.equal(reset.active, 'a');
  assert.equal(reset.route, null);
  assert.equal(reset.generation, 1);
  assert.equal(reset.progress, 0);
  assert.deepEqual(cancelled.cancel(), reset);

  const force = createTransitionMachine();
  force.start('x');
  assert.equal(force.loaded().loaded, true);
  const finished = force.done();
  assert.equal(finished.state, 'idle');
  assert.equal(finished.active, 'x');
  assert.equal(finished.generation, 1);

  const zero = createTransitionMachine({
    initialRoute: 'a',
    durations: { leaving: 0, loading: 0, entering: 0 },
  });
  const zeroStart = zero.start('b');
  assert.equal(zeroStart.state, 'loading');
  assert.equal(zeroStart.loaded, false);
  const zeroDone = zero.loaded();
  assert.equal(zeroDone.state, 'idle');
  assert.equal(zeroDone.active, 'b');

  assert.throws(() => machine.start(''), TypeError);
  assert.throws(() => machine.start('  '), TypeError);
  assert.throws(() => machine.start(5), TypeError);
  assert.throws(() => machine.start(null), TypeError);
  assert.throws(() => machine.tick(-1), TypeError);
  assert.throws(() => machine.tick(Number.NaN), TypeError);
  assert.throws(() => machine.tick('10'), TypeError);
  assert.equal(machine.advance(0).state, 'idle');
});

test('runViewTransition uses the View Transitions API when supported and motion allowed', async () => {
  const doc = viewDocument();
  let calls = 0;
  const result = await runViewTransition(doc, () => {
    calls += 1;
    return 'swapped';
  });
  assert.equal(result.mode, 'view-transition');
  assert.equal(result.result, 'swapped');
  assert.equal(result.transition, doc.lastTransition);
  assert.equal(doc.calls.transitions, 1);
  assert.equal(doc.calls.callbacks, 1);
  assert.equal(calls, 1);

  const asyncDoc = viewDocument();
  const asyncResult = await runViewTransition(asyncDoc, async () => {
    await Promise.resolve();
    return 42;
  });
  assert.equal(asyncResult.mode, 'view-transition');
  assert.equal(asyncResult.result, 42);
  assert.equal(asyncDoc.calls.transitions, 1);
  assert.equal(asyncDoc.calls.callbacks, 1);

  const unsupported = {};
  let cutCalls = 0;
  const cut = await runViewTransition(unsupported, () => {
    cutCalls += 1;
    return 'cut-result';
  });
  assert.equal(cut.mode, 'cut');
  assert.equal(cut.transition, null);
  assert.equal(cut.result, 'cut-result');
  assert.equal(cutCalls, 1);

  const nullDoc = await runViewTransition(null, () => 'null-cut');
  assert.equal(nullDoc.mode, 'cut');
  assert.equal(nullDoc.result, 'null-cut');

  const reducedDoc = viewDocument();
  let reducedCalls = 0;
  const reduced = await runViewTransition(reducedDoc, () => {
    reducedCalls += 1;
    return 'reduced';
  }, { reducedMotion: true });
  assert.equal(reduced.mode, 'cut');
  assert.equal(reduced.result, 'reduced');
  assert.equal(reducedDoc.calls.transitions, 0);
  assert.equal(reducedCalls, 1);

  const fallback = viewDocument({ failStart: true });
  let fallbackCalls = 0;
  const fallbackResult = await runViewTransition(fallback, () => {
    fallbackCalls += 1;
    return 'fell-back';
  });
  assert.equal(fallbackResult.mode, 'cut');
  assert.equal(fallbackResult.result, 'fell-back');
  assert.equal(fallback.calls.transitions, 1);
  assert.equal(fallbackCalls, 1);
});

test('runViewTransition never hangs when update throws and skips the transition', async () => {
  const doc = viewDocument();
  await assert.rejects(
    runViewTransition(doc, () => { throw new Error('update boom'); }),
    /update boom/,
  );
  assert.equal(doc.calls.transitions, 1);
  assert.equal(doc.calls.callbacks, 1);
  assert.equal(doc.calls.skips, 1);

  const skipFails = viewDocument({ skipError: true });
  await assert.rejects(
    runViewTransition(skipFails, () => { throw new Error('update again'); }),
    /update again/,
  );
  assert.equal(skipFails.calls.skips, 1);

  const cut = {};
  await assert.rejects(
    runViewTransition(cut, () => { throw new Error('cut boom'); }),
    /cut boom/,
  );

  assert.throws(() => runViewTransition(5, () => {}), TypeError);
  assert.throws(() => runViewTransition({}, null), TypeError);
  assert.throws(() => runViewTransition({}, 'x'), TypeError);
  assert.throws(() => runViewTransition({}, () => {}, null), TypeError);
  assert.throws(() => runViewTransition({}, () => {}, []), TypeError);
  assert.throws(() => runViewTransition({}, () => {}, 'x'), TypeError);
  assert.throws(() => runViewTransition({}, () => {}, { reducedMotion: 'yes' }), TypeError);
});

test('sharedElementPairs matches ids and hands off normalized rects', () => {
  const prev = [
    { id: 'hero', left: 0, top: 0, width: 100, height: 50 },
    { id: 'gone', left: 10, top: 10, width: 10, height: 10 },
    { id: 'nested', rect: { left: 5, top: 6, width: 7, height: 8 } },
    { id: 'aliased', x: 1, y: 2, w: 3, h: 4 },
  ];
  const next = [
    { id: 'hero', left: 50, top: 20, width: 200, height: 100 },
    { id: 'fresh', left: 0, top: 0, width: 5, height: 5 },
    { id: 'nested', rect: { left: 9, top: 10, width: 11, height: 12 } },
    { id: 'aliased', left: 1, top: 2, right: 4, bottom: 6 },
  ];
  const pairs = sharedElementPairs(prev, next);
  assert.deepEqual(pairs, [
    {
      id: 'hero',
      from: { left: 0, top: 0, width: 100, height: 50 },
      to: { left: 50, top: 20, width: 200, height: 100 },
    },
    {
      id: 'nested',
      from: { left: 5, top: 6, width: 7, height: 8 },
      to: { left: 9, top: 10, width: 11, height: 12 },
    },
    {
      id: 'aliased',
      from: { left: 1, top: 2, width: 3, height: 4 },
      to: { left: 1, top: 2, width: 3, height: 4 },
    },
  ]);
  pairs[0].from.left = 999;
  pairs[0].to.left = 999;
  assert.equal(prev[0].left, 0);
  assert.equal(next[0].left, 50);

  const records = sharedElementPairs(
    {
      a: { left: 1, top: 2, width: 3, height: 4 },
      b: { left: 5, top: 6, width: 7, height: 8 },
    },
    {
      b: { left: 0, top: 0, width: 1, height: 1 },
      a: { rect: { left: 2, top: 3, width: 4, height: 5 } },
    },
  );
  assert.deepEqual(records, [
    {
      id: 'a',
      from: { left: 1, top: 2, width: 3, height: 4 },
      to: { left: 2, top: 3, width: 4, height: 5 },
    },
    {
      id: 'b',
      from: { left: 5, top: 6, width: 7, height: 8 },
      to: { left: 0, top: 0, width: 1, height: 1 },
    },
  ]);
  assert.deepEqual(sharedElementPairs([], next), []);
  assert.deepEqual(sharedElementPairs(prev, []), []);

  for (const bad of [null, undefined, 'x', 3, true]) {
    assert.throws(() => sharedElementPairs(bad, []), TypeError);
    assert.throws(() => sharedElementPairs([], bad), TypeError);
  }
  assert.throws(() => sharedElementPairs([null], []), TypeError);
  assert.throws(() => sharedElementPairs([{}], []), TypeError);
  assert.throws(() => sharedElementPairs([{ id: '', left: 0, top: 0, width: 1, height: 1 }], []), TypeError);
  assert.throws(() => sharedElementPairs([{ id: 5, left: 0, top: 0, width: 1, height: 1 }], []), TypeError);
  assert.throws(() => sharedElementPairs([
    { id: 'a', left: 0, top: 0, width: 1, height: 1 },
    { id: 'a', left: 2, top: 2, width: 1, height: 1 },
  ], []), TypeError);
  assert.throws(() => sharedElementPairs([{ id: 'a', left: 0, top: 0, width: -1, height: 1 }], []), TypeError);
  assert.throws(() => sharedElementPairs([{ id: 'a', left: 0, top: 0, width: 1 }], []), TypeError);
  assert.throws(() => sharedElementPairs([{ id: 'a', rect: null }], []), TypeError);
});

test('createTransitionRouter starts, loads, navigates and completes each route change', async () => {
  const machine = createTransitionMachine({
    initialRoute: 'a',
    durations: { leaving: 200, loading: 0, entering: 300 },
  });
  const { history, calls } = fakeHistory('a');
  const events = [];
  const machineStates = [];
  const router = createTransitionRouter({
    history,
    machine,
    load: async (id) => {
      events.push(`load:${id}:${machine.state}:${machine.snapshot().loaded}`);
      return `data:${id}`;
    },
  });
  history.onNavigate = () => {
    events.push(`navigate:${machine.state}:${machine.snapshot().loaded}`);
  };
  assert.equal(router.route, 'a');
  assert.equal(router.state, 'idle');
  assert.equal(router.history, history);

  const result = await router.navigate('b', { replace: true });
  assert.equal(result, 'b');
  assert.deepEqual(events, ['load:b:leaving:false', 'navigate:leaving:true']);
  assert.deepEqual(calls, [{ id: 'b', options: { replace: true } }]);
  assert.equal(router.route, 'b');
  assert.equal(router.state, 'idle');
  assert.deepEqual(machine.snapshot(), {
    state: 'idle',
    route: null,
    active: 'b',
    from: null,
    progress: 0,
    eased: 0,
    easing: 'linear',
    elapsed: 0,
    duration: 0,
    loaded: false,
    generation: 1,
  });
  machineStates.push(machine.state);

  const direct = await history.navigate('c', { replace: false });
  assert.equal(direct, 'c');
  assert.deepEqual(calls, [
    { id: 'b', options: { replace: true } },
    { id: 'c', options: { replace: false } },
  ]);
  assert.equal(router.route, 'c');
  assert.equal(machine.active, 'c');
  assert.equal(machine.generation, 2);
  assert.deepEqual(events, [
    'load:b:leaving:false',
    'navigate:leaving:true',
    'load:c:leaving:false',
    'navigate:leaving:true',
  ]);

  await assert.rejects(router.navigate(''), TypeError);
  await assert.rejects(router.navigate(5), TypeError);
});

test('createTransitionRouter cancels on load or navigation failure and keeps latest navigation', async () => {
  const failingLoad = fakeHistory('a');
  const loadMachine = createTransitionMachine({ initialRoute: 'a' });
  const loadRouter = createTransitionRouter({
    history: failingLoad.history,
    machine: loadMachine,
    load: async (id) => {
      if (id === 'bad') throw new Error('load failed');
      return id;
    },
  });
  await assert.rejects(loadRouter.navigate('bad'), /load failed/);
  assert.equal(failingLoad.calls.length, 0);
  assert.equal(loadMachine.state, 'idle');
  assert.equal(loadMachine.active, 'a');

  const failingRoute = fakeHistory('a');
  failingRoute.history.navigate = async () => {
    throw new Error('route failed');
  };
  const routeMachine = createTransitionMachine({ initialRoute: 'a' });
  const routeRouter = createTransitionRouter({
    history: failingRoute.history,
    machine: routeMachine,
    load: async (id) => id,
  });
  await assert.rejects(routeRouter.navigate('bad'), /route failed/);
  assert.equal(routeMachine.state, 'idle');
  assert.equal(routeMachine.active, 'a');

  const latest = fakeHistory('a');
  const latestMachine = createTransitionMachine({ initialRoute: 'a' });
  const loads = new Map();
  const latestRouter = createTransitionRouter({
    history: latest.history,
    machine: latestMachine,
    load: (id) => {
      const pending = deferred();
      loads.set(id, pending);
      return pending.promise;
    },
  });
  const first = latestRouter.navigate('b');
  const second = latestRouter.navigate('c');
  assert.equal(latestMachine.state, 'leaving');
  assert.equal(latestMachine.route, 'c');
  assert.equal(latestMachine.generation, 2);
  loads.get('c').resolve('data:c');
  loads.get('b').resolve('data:b');
  const [firstResult, secondResult] = await Promise.all([first, second]);
  assert.equal(firstResult, null);
  assert.equal(secondResult, 'c');
  assert.deepEqual(latest.calls, [{ id: 'c', options: undefined }]);
  assert.equal(latestMachine.state, 'idle');
  assert.equal(latestMachine.active, 'c');
  assert.equal(latestMachine.generation, 2);
  assert.equal(latestRouter.route, 'c');
});

test('createTransitionRouter resets to idle on a persisted pageshow and destroys cleanly', async () => {
  const { history, calls, win } = fakeHistory('a');
  const machine = createTransitionMachine({ initialRoute: 'a' });
  const pending = deferred();
  const router = createTransitionRouter({
    history,
    machine,
    load: () => pending.promise,
  });
  const navigating = router.navigate('b');
  assert.equal(machine.state, 'leaving');
  win.dispatch('pageshow', { persisted: false });
  assert.equal(machine.state, 'leaving');
  win.dispatch('pageshow', { persisted: true });
  assert.equal(machine.state, 'idle');
  assert.equal(machine.active, 'a');
  pending.resolve('data:b');
  assert.equal(await navigating, null);
  assert.equal(calls.length, 0);
  assert.equal(router.route, 'a');

  const second = fakeHistory('a');
  const secondMachine = createTransitionMachine({ initialRoute: 'a' });
  const original = second.history.navigate;
  const secondRouter = createTransitionRouter({
    history: second.history,
    machine: secondMachine,
    load: async (id) => id,
  });
  assert.notEqual(second.history.navigate, original);
  assert.equal(second.win.count('pageshow'), 1);
  secondMachine.start('x');
  secondRouter.destroy();
  assert.equal(second.history.navigate, original);
  assert.equal(second.win.count('pageshow'), 0);
  assert.equal(secondMachine.state, 'idle');
  assert.equal(secondMachine.active, 'a');
  await assert.rejects(secondRouter.navigate('b'), /destroyed/);
  second.win.dispatch('pageshow', { persisted: true });
  assert.equal(secondMachine.state, 'idle');
  secondRouter.destroy();

  const machineToCheck = createTransitionMachine();
  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => createTransitionRouter(bad), TypeError);
  }
  assert.throws(() => createTransitionRouter(), TypeError);
  assert.throws(() => createTransitionRouter({ history: null, machine: machineToCheck, load: () => {} }), TypeError);
  assert.throws(() => createTransitionRouter({ history: {}, machine: machineToCheck, load: () => {} }), TypeError);
  assert.throws(() => createTransitionRouter({ history: second.history, machine: {}, load: () => {} }), TypeError);
  assert.throws(() => createTransitionRouter({ history: second.history, machine: machineToCheck, load: 'x' }), TypeError);
  assert.throws(() => createTransitionRouter({
    history: second.history,
    machine: machineToCheck,
    load: () => {},
    window: 5,
  }), TypeError);
});

test('the transitions module exports its helpers, imports no three and writes no DOM', () => {
  const source = readFileSync(new URL('../src/transitions/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(/);
  assert.match(source, /from '\.\.\/scenes\/history\.js'/);
  assert.doesNotMatch(source, /\bnew\s+(?:THREE\.)?(?:Scene|Mesh|Material|Renderer|WebGLRenderer)\b/);
  assert.doesNotMatch(source, /setAttribute|removeAttribute|innerHTML|textContent\s*=|appendChild|removeChild|createElement|\.style\b/);
  assert.match(source, /export function supportsViewTransitions/);
  assert.match(source, /export function createTransitionMachine/);
  assert.match(source, /export function runViewTransition/);
  assert.match(source, /export function sharedElementPairs/);
  assert.match(source, /export function createTransitionRouter/);
  assert.equal(defaultEntry.supportsViewTransitions, undefined);
  assert.equal(defaultEntry.createTransitionMachine, undefined);
  assert.equal(defaultEntry.runViewTransition, undefined);
  assert.equal(defaultEntry.sharedElementPairs, undefined);
  assert.equal(defaultEntry.createTransitionRouter, undefined);
  const entry = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(entry, /transitions/);
});

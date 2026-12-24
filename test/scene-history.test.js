import assert from 'node:assert/strict';
import test from 'node:test';
import { createRouter } from '../src/scenes/index.js';
import { bindRouteHistory, createRouteHistory } from '../src/scenes/history.js';

function parseLocation(url) {
  const [before, hash = ''] = String(url).split('#');
  const [pathname, search = ''] = before.split('?');
  return {
    pathname: pathname || '/',
    search: search ? `?${search}` : '',
    hash: hash ? `#${hash}` : '',
    href: String(url),
  };
}

function fakeElement(name) {
  const element = {
    name,
    hidden: false,
    tabIndex: undefined,
    textContent: '',
    parentNode: null,
    children: [],
    attributes: {},
    focusCalls: [],
    setAttribute(key, value) {
      element.attributes[key] = value;
    },
    focus(options) {
      element.focusCalls.push(options);
    },
    appendChild(child) {
      child.parentNode = element;
      element.children.push(child);
      return child;
    },
    removeChild(child) {
      const index = element.children.indexOf(child);
      if (index >= 0) element.children.splice(index, 1);
      child.parentNode = null;
      return child;
    },
    remove() {
      if (element.parentNode?.removeChild) element.parentNode.removeChild(element);
    },
    querySelector(selector) {
      return element.queries?.[selector] ?? null;
    },
    queries: {},
  };
  return element;
}

function fakeWindow(url = '/') {
  const listeners = new Map();
  const historyCalls = [];
  const win = {
    location: parseLocation(url),
    scrollX: 0,
    scrollY: 0,
    scrollCalls: [],
    historyCalls,
    scrollTo(x, y) {
      win.scrollX = x;
      win.scrollY = y;
      win.scrollCalls.push([x, y]);
    },
    addEventListener(type, handler) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(handler);
    },
    removeEventListener(type, handler) {
      const list = listeners.get(type) ?? [];
      listeners.set(type, list.filter((entry) => entry !== handler));
    },
    listenerCount(type) {
      return (listeners.get(type) ?? []).length;
    },
    dispatch(type, event = {}) {
      for (const handler of [...(listeners.get(type) ?? [])]) handler(event);
    },
    history: {
      pushState(state, title, next) {
        historyCalls.push({ kind: 'push', state, title, url: next });
        if (next != null) win.location = parseLocation(next);
      },
      replaceState(state, title, next) {
        historyCalls.push({ kind: 'replace', state, title, url: next });
        if (next != null) win.location = parseLocation(next);
      },
    },
    performance: { now: () => 0 },
    requestAnimationFrame() {
      return 1;
    },
    cancelAnimationFrame() {},
  };
  return win;
}

function fakeDocument() {
  const heading = fakeElement('h1');
  const doc = {
    heading,
    queries: [],
    body: fakeElement('body'),
    documentElement: fakeElement('html'),
    querySelector(selector) {
      doc.queries.push(selector);
      if (selector.includes('h1')) return heading;
      return null;
    },
    createElement(tag) {
      return fakeElement(tag);
    },
  };
  return doc;
}

function fakeStage(win, tierState) {
  const canvas = fakeElement('canvas');
  const stage = {
    canvas,
    renderer: { name: 'renderer' },
    stats: () => ({ tier: tierState.tier, unavailable: tierState.tier === 'unavailable' }),
    revalidateCalls: [],
    revalidate(event) {
      stage.revalidateCalls.push(event);
    },
  };
  return stage;
}

function fakeScenes(log) {
  const make = (name) => ({
    mount() {
      log.push(`mount:${name}`);
    },
    update() {},
    dispose() {
      log.push(`dispose:${name}`);
    },
  });
  return { a: make('a'), b: make('b') };
}

function assertFocused(heading, count = 1) {
  assert.equal(heading.focusCalls.length, count);
  assert.equal(heading.tabIndex, -1, 'the heading is focusable before focus()');
  assert.deepEqual(heading.focusCalls.at(-1), { preventScroll: true });
}

test('pushState, navigate and popstate drive router.go, focus and per-route scroll', async () => {
  const win = fakeWindow('/a');
  const doc = fakeDocument();
  const log = [];
  const tierState = { tier: 'high' };
  const stage = fakeStage(win, tierState);
  const root = fakeElement('root');
  root.appendChild(stage.canvas);
  const router = createRouter({ stage, scenes: fakeScenes(log), window: win, initial: 'a' });
  const history = createRouteHistory({
    router,
    window: win,
    document: doc,
    stage,
    root,
    mode: 'path',
  });

  assert.equal(history.route, 'a');
  assertFocused(doc.heading);

  win.scrollY = 150;
  await history.navigate('b');
  assert.equal(router.current, 'b');
  assert.deepEqual(log, ['mount:a', 'dispose:a', 'mount:b']);
  assert.deepEqual(win.historyCalls.at(-1), { kind: 'push', state: { route: 'b' }, title: '', url: '/b' });
  assert.deepEqual(win.scrollCalls.at(-1), [0, 0], 'a new route starts at the top');
  assertFocused(doc.heading, 2);

  win.scrollY = 40;
  win.location = parseLocation('/a');
  win.dispatch('popstate', { state: null });
  assert.equal(router.current, 'a');
  assert.deepEqual(win.scrollCalls.at(-1), [0, 150], 'the previous route scroll is restored');
  assertFocused(doc.heading, 3);

  win.history.pushState({}, '', '/b');
  assert.equal(router.current, 'b', 'an external pushState goes to the route');
  assert.deepEqual(win.scrollCalls.at(-1), [0, 40], 'the route scroll is remembered');

  win.history.pushState({}, '', '/missing');
  assert.equal(router.current, 'b');
  await assert.rejects(history.navigate('missing'), /unknown route: missing/);
  history.destroy();
  router.destroy();
});

test('hash mode reads and writes hash routes', async () => {
  const win = fakeWindow('/#/a');
  const doc = fakeDocument();
  const log = [];
  const tierState = { tier: 'high' };
  const stage = fakeStage(win, tierState);
  const root = fakeElement('root');
  root.appendChild(stage.canvas);
  const router = createRouter({ stage, scenes: fakeScenes(log), window: win, initial: 'a' });
  const history = createRouteHistory({
    router,
    window: win,
    document: doc,
    stage,
    root,
    mode: 'hash',
  });

  await history.navigate('b');
  assert.equal(router.current, 'b');
  assert.equal(win.historyCalls.at(-1).url, '#/b');
  assert.equal(win.location.hash, '#/b');

  win.location = parseLocation('/#/a');
  win.dispatch('popstate', { state: { route: 'a' } });
  assert.equal(router.current, 'a');
  assertFocused(doc.heading, 3);
  history.destroy();
  router.destroy();
});

test('pageshow persisted re-validates the stage', async () => {
  const win = fakeWindow('/a');
  const doc = fakeDocument();
  const log = [];
  const tierState = { tier: 'high' };
  const stage = fakeStage(win, tierState);
  const root = fakeElement('root');
  root.appendChild(stage.canvas);
  const router = createRouter({ stage, scenes: fakeScenes(log), window: win, initial: 'a' });
  const history = createRouteHistory({
    router,
    window: win,
    document: doc,
    stage,
    root,
    mode: 'path',
  });

  const notPersisted = { persisted: false };
  win.dispatch('pageshow', notPersisted);
  assert.equal(stage.revalidateCalls.length, 0);
  const persisted = { persisted: true };
  win.dispatch('pageshow', persisted);
  assert.equal(stage.revalidateCalls.length, 1);
  assert.equal(stage.revalidateCalls[0], persisted);
  assert.equal(router.current, 'a');
  history.destroy();
  router.destroy();
});

test('unavailable tier mounts the DOM fallback and removes the canvas without mounting a scene', async () => {
  const win = fakeWindow('/a');
  const doc = fakeDocument();
  const log = [];
  const tierState = { tier: 'unavailable' };
  const stage = fakeStage(win, tierState);
  const root = fakeElement('root');
  root.appendChild(stage.canvas);
  const fallbackCalls = [];
  const fallbackNode = fakeElement('fallback');
  const router = createRouter({ stage, scenes: fakeScenes(log), window: win });
  const history = createRouteHistory({
    router,
    window: win,
    document: doc,
    stage,
    root,
    mode: 'path',
    fallback: (id, context) => {
      fallbackCalls.push({ id, context });
      return fallbackNode;
    },
  });

  assert.deepEqual(fallbackCalls.map((call) => call.id), ['a']);
  assert.equal(fallbackCalls[0].context.route, 'a');
  assert.deepEqual(log, [], 'the unavailable tier never mounts a scene');
  assert.equal(root.children.includes(fallbackNode), true, 'fallback content is mounted');
  assert.equal(history.fallbackNode, fallbackNode);
  assert.equal(root.children.includes(stage.canvas), false, 'the canvas is removed');
  assert.equal(stage.canvas.parentNode, null);
  assertFocused(doc.heading);

  tierState.tier = 'high';
  await history.navigate('b');
  assert.equal(router.current, 'b');
  assert.deepEqual(log, ['mount:b']);
  assert.equal(root.children.includes(fallbackNode), false, 'available tier removes the fallback');
  assert.equal(history.fallbackNode, null);
  history.destroy();
  router.destroy();
});

test('pageshow persisted with an unavailable tier mounts the fallback and removes the canvas', async () => {
  const win = fakeWindow('/a');
  const doc = fakeDocument();
  const log = [];
  const tierState = { tier: 'high' };
  const stage = fakeStage(win, tierState);
  const root = fakeElement('root');
  root.appendChild(stage.canvas);
  const fallbackCalls = [];
  const fallbackNode = fakeElement('fallback');
  const router = createRouter({ stage, scenes: fakeScenes(log), window: win, initial: 'a' });
  const history = createRouteHistory({
    router,
    window: win,
    document: doc,
    stage,
    root,
    mode: 'path',
    fallback: (id) => {
      fallbackCalls.push(id);
      return fallbackNode;
    },
  });

  tierState.tier = 'unavailable';
  win.dispatch('pageshow', { persisted: true });
  assert.equal(stage.revalidateCalls.length, 1);
  assert.deepEqual(fallbackCalls, ['a']);
  assert.equal(root.children.includes(fallbackNode), true);
  assert.equal(root.children.includes(stage.canvas), false);
  history.destroy();
  router.destroy();
});

test('destroy restores history methods, listeners and fallback', async () => {
  const win = fakeWindow('/a');
  const originalPush = win.history.pushState;
  const originalReplace = win.history.replaceState;
  const doc = fakeDocument();
  const log = [];
  const tierState = { tier: 'unavailable' };
  const stage = fakeStage(win, tierState);
  const root = fakeElement('root');
  root.appendChild(stage.canvas);
  const fallbackNode = fakeElement('fallback');
  const router = createRouter({ stage, scenes: fakeScenes(log), window: win });
  const history = bindRouteHistory({
    router,
    window: win,
    document: doc,
    stage,
    root,
    mode: 'path',
    fallback: () => fallbackNode,
  });
  assert.equal(win.listenerCount('popstate'), 1);
  assert.equal(win.listenerCount('pageshow'), 1);
  assert.notEqual(win.history.pushState, originalPush);

  history.destroy();
  assert.equal(win.history.pushState, originalPush);
  assert.equal(win.history.replaceState, originalReplace);
  assert.equal(win.listenerCount('popstate'), 0);
  assert.equal(win.listenerCount('pageshow'), 0);
  assert.equal(root.children.includes(fallbackNode), false);
  assert.equal(history.fallbackNode, null);

  tierState.tier = 'high';
  win.history.pushState({}, '', '/b');
  assert.deepEqual(log, [], 'destroyed history no longer drives the router');
  history.destroy();
  router.destroy();
});

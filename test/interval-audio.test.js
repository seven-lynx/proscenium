import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { createSound, SOUND_PREF } from '../showcase/interval/audio.js';
import { bedFor, nextTick, stateWord, storedChoice } from '../showcase/interval/sound-plan.js';
import { renderStation } from '../showcase/interval/model.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const AUDIO = readFileSync(path.join(ROOT, 'showcase', 'interval', 'audio.js'), 'utf8');
const DATA = JSON.parse(readFileSync(path.join(ROOT, 'showcase', 'interval', 'content', 'readings.json'), 'utf8'));
const RENDERED = new Map(DATA.stations.map((station) => [station.id, renderStation(station)]));

class FakeParam {
  constructor(value) { this.value = value; }
  setValueAtTime(value) { this.value = value; return this; }
  linearRampToValueAtTime(value) { this.value = value; return this; }
  exponentialRampToValueAtTime(value) { this.value = value; return this; }
  setTargetAtTime(value) { this.value = value; return this; }
  cancelScheduledValues() { return this; }
}

class FakeNode {
  constructor() { this.connections = []; }
  connect(target) { this.connections.push(target); return target; }
  disconnect() { this.connections = []; }
  start() { this.started = true; }
  stop() { this.stopped = true; }
}

class FakeGain extends FakeNode {
  constructor() { super(); this.gain = new FakeParam(1); }
}

class FakeOsc extends FakeNode {
  constructor() { super(); this.frequency = new FakeParam(440); this.type = 'sine'; }
}

class FakeFilter extends FakeNode {
  constructor() { super(); this.frequency = new FakeParam(1000); this.type = 'lowpass'; }
}

class FakeBufferSource extends FakeNode {
  constructor() { super(); this.buffer = null; this.loop = false; }
}

class FakeAudioContext {
  static instances = 0;
  constructor() {
    FakeAudioContext.instances += 1;
    this.state = 'suspended';
    this.currentTime = 0;
    this.sampleRate = 48000;
    this.destination = new FakeNode();
  }
  createGain() { return new FakeGain(); }
  createOscillator() { return new FakeOsc(); }
  createBiquadFilter() { return new FakeFilter(); }
  createBufferSource() { return new FakeBufferSource(); }
  createBuffer(channels, frames) {
    return { getChannelData: () => new Float32Array(frames) };
  }
  resume() { this.state = 'running'; return Promise.resolve(); }
  suspend() { this.state = 'suspended'; return Promise.resolve(); }
  close() { this.state = 'closed'; return Promise.resolve(); }
}

function fakeEnvironment({ stored = null, hidden = false } = {}) {
  const store = new Map();
  if (stored) store.set(SOUND_PREF, stored);
  const listeners = new Map();
  const win = {
    AudioContext: FakeAudioContext,
    addEventListener(type, handler) { listeners.set(type, handler); },
    removeEventListener(type) { listeners.delete(type); },
  };
  const doc = { visibilityState: hidden ? 'hidden' : 'visible', addEventListener(type, handler) { listeners.set(type, handler); } };
  const storage = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => store.set(key, value),
  };
  return { win, doc, storage, store, listeners };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 5));

test('each station bed is made of the card numbers, not of taste', () => {
  const one = bedFor(RENDERED.get('one'));
  assert.equal(one.tone, 196);
  assert.equal(one.detuneStart, 0.2);
  assert.equal(one.detuneEnd, 0.44);
  assert.equal(one.tickMs, 1000);
  const two = bedFor(RENDERED.get('two'));
  assert.ok(Math.abs(two.tremoloHz - 0.027377) < 1e-5);
  const three = bedFor(RENDERED.get('three'));
  assert.equal(three.tremoloHz, null);
  assert.equal(three.detuneStart, null);
  const four = bedFor(RENDERED.get('four'));
  assert.ok(Math.abs(four.tremoloHz - 0.017344) < 1e-5);
  assert.ok(four.noise > 0);
  assert.equal(bedFor(null).tickMs, 0);
});

test('the tick is the signal period and the stored choice is one of three states', () => {
  assert.equal(nextTick(0), 1);
  assert.equal(nextTick(0.2), 1);
  assert.equal(nextTick(1), 2);
  assert.equal(storedChoice('on'), 'on');
  assert.equal(storedChoice('off'), 'off');
  assert.equal(storedChoice(null), 'unset');
  assert.equal(stateWord(true), 'on');
  assert.equal(stateWord(false), 'off');
});

test('no context exists before a gesture; one context is reused across presses and routes', async (t) => {
  FakeAudioContext.instances = 0;
  const env = fakeEnvironment();
  let station = 'one';
  const sound = createSound({ rendered: RENDERED, currentStation: () => station, win: env.win, doc: env.doc, storage: env.storage });
  t.after(() => sound.destroy());
  assert.equal(sound.state.contexts, 0);
  assert.equal(sound.state.on, false);
  assert.equal(sound.state.gain, 0);

  sound.toggle();
  await flush();
  assert.equal(sound.state.contexts, 1);
  assert.equal(sound.state.on, true);
  assert.equal(sound.state.running, true);
  assert.ok(sound.state.gain > 0.05);
  assert.equal(sound.state.clockSource, 'audio');

  station = 'two';
  sound.setStation();
  assert.equal(sound.state.contexts, 1, 'a route change reuses the context');

  sound.toggle();
  assert.equal(sound.state.on, false);
  assert.equal(sound.state.gain, 0);
  assert.equal(sound.state.word, 'off');
  assert.equal(sound.state.contexts, 1, 'muting keeps the context');

  sound.toggle();
  await flush();
  assert.equal(sound.state.contexts, 1, 'turning it back on does not create a second context');
  sound.destroy();
});

test('a remembered on arms one gesture and never autoplays', async (t) => {
  FakeAudioContext.instances = 0;
  const env = fakeEnvironment({ stored: 'on' });
  const sound = createSound({ rendered: RENDERED, currentStation: () => 'three', win: env.win, doc: env.doc, storage: env.storage });
  t.after(() => sound.destroy());
  assert.equal(sound.state.contexts, 0);
  assert.equal(sound.state.on, false);
  env.listeners.get('pointerdown')?.({ target: { closest: () => null } });
  await flush();
  assert.equal(sound.state.contexts, 1);
  assert.equal(sound.state.on, true);
  const soundClick = () => ({ target: { closest: (selector) => (selector === '.sound' ? {} : null) } });
  assert.ok(soundClick().target.closest('.sound'));
  sound.destroy();
});

test('a hidden tab suspends and zeroes the gain, and returning resumes', async (t) => {
  const env = fakeEnvironment();
  const sound = createSound({ rendered: RENDERED, currentStation: () => 'four', win: env.win, doc: env.doc, storage: env.storage });
  t.after(() => sound.destroy());
  sound.toggle();
  await flush();
  assert.ok(sound.state.gain > 0);
  env.doc.visibilityState = 'hidden';
  env.listeners.get('visibilitychange')?.();
  assert.equal(sound.state.gain, 0);
  env.doc.visibilityState = 'visible';
  env.listeners.get('visibilitychange')?.();
  assert.ok(sound.state.gain > 0.05);
  sound.destroy();
});

test('the source creates no media element, requests no file and keeps the default silent', () => {
  assert.equal(/new Audio\(|<audio|HTMLAudioElement|fetch\(|\.mp3|\.wav|\.ogg/.test(AUDIO), false);
  assert.match(AUDIO, /master\.gain\.value = 0/);
  assert.match(AUDIO, /SOUND_PREF/);
  assert.match(AUDIO, /new Ctor\(\)/);
});

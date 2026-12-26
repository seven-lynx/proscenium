import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import * as degradeModule from '../src/degrade/index.js';
import {
  caveatProbe,
  createDegrade,
  degradeSettings,
  dprLadder,
  fallbackPlan,
  reserveDescriptor,
  resolveDegradeTier,
} from '../src/degrade/index.js';

const source = () => readFileSync(new URL('../src/degrade/index.js', import.meta.url), 'utf8');

test('resolveDegradeTier maps tiers to memory, draw-call and DPR ceilings', () => {
  assert.deepEqual(resolveDegradeTier(), {
    quality: 'high', maxMemoryMb: 512, maxDrawCalls: 900, maxDpr: 2,
  });
  assert.deepEqual(resolveDegradeTier('medium'), {
    quality: 'medium', maxMemoryMb: 256, maxDrawCalls: 400, maxDpr: 1.5,
  });
  assert.deepEqual(resolveDegradeTier('low'), {
    quality: 'low', maxMemoryMb: 96, maxDrawCalls: 120, maxDpr: 1,
  });
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.deepEqual(resolveDegradeTier(tier), {
      quality: 'low', maxMemoryMb: 96, maxDrawCalls: 120, maxDpr: 1,
    });
  }
  assert.equal(resolveDegradeTier({ quality: 'medium' }).maxDrawCalls, 400);
  assert.equal(resolveDegradeTier({ tier: 'low' }).maxDpr, 1);
  assert.equal(resolveDegradeTier('unknown').quality, 'high');
  assert.equal(resolveDegradeTier(null).quality, 'high');
  assert.notEqual(resolveDegradeTier('high'), resolveDegradeTier('high'));
});

test('degradeSettings validates and clamps the downgrade settings under the tier cap', () => {
  assert.deepEqual(degradeSettings(), {
    dprCap: 2,
    aspect: 16 / 9,
    minHeight: 240,
    format: 'webgl2',
    fallbackText: 'This scene needs WebGL. Its content is still readable below.',
    background: '#0b0d10',
    reducedMotion: false,
    tier: 'high',
  });
  assert.equal(degradeSettings({ tier: 'low' }).dprCap, 1);
  assert.equal(degradeSettings({ dprCap: 1.5, tier: 'low' }).dprCap, 1);
  assert.equal(degradeSettings({ dprCap: 9, tier: 'medium' }).dprCap, 1.5);
  assert.equal(degradeSettings({ dprCap: 0.1 }).dprCap, 0.5);
  assert.equal(degradeSettings({ aspect: 99 }).aspect, 4);
  assert.equal(degradeSettings({ aspect: 0.01 }).aspect, 0.25);
  assert.equal(degradeSettings({ minHeight: 1 }).minHeight, 120);
  assert.equal(degradeSettings({ minHeight: 9999 }).minHeight, 720);
  assert.equal(degradeSettings({ format: 'webgl1' }).format, 'webgl1');
  assert.equal(degradeSettings({ reducedMotion: true }).reducedMotion, true);
  assert.equal(degradeSettings({ fallbackText: 'No WebGL here.' }).fallbackText, 'No WebGL here.');
  assert.equal(degradeSettings({ background: '#000' }).background, '#000');
  assert.equal(degradeSettings(degradeSettings()).dprCap, 2);

  for (const bad of [
    null,
    [],
    'settings',
    { dprCap: '2' },
    { aspect: 'wide' },
    { minHeight: 'tall' },
    { format: 'webgpu' },
    { format: 4 },
    { fallbackText: '' },
    { fallbackText: 4 },
    { background: '' },
    { reducedMotion: 'yes' },
  ]) {
    assert.throws(() => degradeSettings(bad), TypeError);
  }
});

test('caveatProbe carries the context attribute and decides software from the probe', () => {
  const plain = caveatProbe();
  assert.deepEqual(plain.attributes, {
    failIfMajorPerformanceCaveat: true, powerPreference: 'default', antialias: true,
  });
  assert.equal(plain.requested, true);
  assert.equal(plain.caveat, null);
  assert.equal(plain.renderer, '');
  assert.equal(plain.software, false);
  assert.equal(plain.reason, 'unprobed');

  const off = caveatProbe({
    failIfMajorPerformanceCaveat: false, powerPreference: 'high-performance', antialias: false,
  });
  assert.deepEqual(off.attributes, {
    failIfMajorPerformanceCaveat: false, powerPreference: 'high-performance', antialias: false,
  });
  assert.equal(off.requested, false);

  const caught = caveatProbe({}, { caveat: true, renderer: 'ANGLE (NVIDIA GeForce RTX 3060)' });
  assert.equal(caught.caveat, true);
  assert.equal(caught.software, true);
  assert.equal(caught.reason, 'caveat');

  for (const renderer of [
    'Google SwiftShader',
    'llvmpipe (LLVM 15.0.7, 256 bits)',
    'Microsoft Basic Render Driver',
    'Apple Software Renderer',
  ]) {
    const probe = caveatProbe({}, { renderer });
    assert.equal(probe.software, true, `${renderer} reads as software`);
    assert.equal(probe.reason, 'renderer');
  }

  const fine = caveatProbe({}, { caveat: false, renderer: 'ANGLE (NVIDIA GeForce RTX 3060 Direct3D11)' });
  assert.equal(fine.software, false);
  assert.equal(fine.reason, 'none');

  for (const bad of [null, [], 'attributes']) assert.throws(() => caveatProbe(bad), TypeError);
  for (const bad of [
    { failIfMajorPerformanceCaveat: 'yes' },
    { antialias: 1 },
    { powerPreference: 'fast' },
    { powerPreference: '' },
  ]) {
    assert.throws(() => caveatProbe(bad), TypeError);
  }
  for (const bad of [null, [], 'probe', { caveat: 'yes' }, { renderer: 4 }]) {
    assert.throws(() => caveatProbe({}, bad), TypeError);
  }
});

test('dprLadder walks down from the tier cap to its floor', () => {
  const high = dprLadder({ tier: 'high' });
  assert.equal(high.tier, 'high');
  assert.equal(high.cap, 2);
  assert.equal(high.floor, 0.5);
  assert.deepEqual(high.rungs, [2, 1.75, 1.5, 1.25, 1, 0.75, 0.5]);
  assert.equal(high.next, 1.75);
  assert.equal(high.atFloor, false);

  const low = dprLadder({ tier: 'low' });
  assert.deepEqual(low.rungs, [1, 0.75, 0.5]);
  assert.equal(low.next, 0.75);

  const capped = dprLadder({ tier: 'high', dprCap: 1.25 });
  assert.deepEqual(capped.rungs, [1.25, 1, 0.75, 0.5]);
  assert.equal(capped.cap, 1.25);
  assert.equal(capped.next, 1);

  const floored = dprLadder({ tier: 'high', dprCap: 0.5 });
  assert.deepEqual(floored.rungs, [0.5]);
  assert.equal(floored.next, 0.5);
  assert.equal(floored.atFloor, true);

  assert.equal(dprLadder(2).cap, 2);
  assert.deepEqual(dprLadder(1.9).rungs, [1.9, 1.75, 1.5, 1.25, 1, 0.75, 0.5]);
  assert.deepEqual(dprLadder({ dprCap: 2, floor: 1 }).rungs, [2, 1.75, 1.5, 1.25, 1]);
  assert.deepEqual(dprLadder({ dprCap: 2, floor: 1.5 }).rungs, [2, 1.75, 1.5]);
  assert.equal(dprLadder({ dprCap: 9 }).cap, 2);

  for (const bad of [null, 'cap', { dprCap: '2' }, { floor: 'low' }]) {
    assert.throws(() => dprLadder(bad), TypeError);
  }
});

test('reserveDescriptor reserves the canvas box so the placeholder never collapses', () => {
  const reserve = reserveDescriptor();
  assert.ok(Math.abs(reserve.aspect - 16 / 9) < 1e-3);
  assert.equal(reserve.aspectRatio, '16 / 9');
  assert.equal(reserve.width, '100%');
  assert.equal(reserve.height, 'auto');
  assert.equal(reserve.minHeight, '240px');
  assert.equal(reserve.background, '#0b0d10');
  assert.match(reserve.style, /min-height: 240px/);
  assert.match(reserve.style, /aspect-ratio: 16 \/ 9/);
  assert.match(reserve.style, /background: #0b0d10/);
  assert.equal(reserve.placeholder.text, 'This scene needs WebGL. Its content is still readable below.');
  assert.equal(reserve.placeholder.display, 'block');
  assert.equal(reserve.placeholder.minHeight, '240px');
  assert.equal(reserve.placeholder.hidden, false);
  assert.equal(reserve.placeholder.collapse, false);
  assert.equal(reserve.static, false);
  assert.equal(reserve.animated, true);

  const square = reserveDescriptor({ aspect: 1, minHeight: 320 });
  assert.equal(square.aspectRatio, '1');
  assert.equal(square.minHeight, '320px');
  assert.match(square.style, /aspect-ratio: 1;/);

  const still = reserveDescriptor({ reducedMotion: true });
  assert.equal(still.static, true);
  assert.equal(still.animated, false);
  assert.equal(still.minHeight, '240px');
  assert.equal(still.placeholder.collapse, false);

  for (const bad of [null, [], { aspect: 'wide' }, { minHeight: 'tall' }]) {
    assert.throws(() => reserveDescriptor(bad), TypeError);
  }
});

test('fallbackPlan keeps the reserved box and the mount in place', () => {
  const plan = fallbackPlan();
  assert.equal(plan.mount, 'scene');
  assert.equal(plan.keepMount, true);
  assert.equal(plan.eject, false);
  assert.equal(plan.role, 'status');
  assert.equal(plan.ariaLive, 'polite');
  assert.equal(plan.text, 'This scene needs WebGL. Its content is still readable below.');
  assert.equal(plan.reserve.minHeight, '240px');
  assert.match(plan.style, /min-height: 240px/);
  assert.match(plan.style, /transition: background 120ms linear/);

  const named = fallbackPlan({ mount: 'stage', minHeight: 300, reducedMotion: true });
  assert.equal(named.mount, 'stage');
  assert.equal(named.reserve.minHeight, '300px');
  assert.equal(named.reserve.static, true);
  assert.match(named.style, /transition: none/);

  for (const bad of [null, [], { mount: '' }, { mount: 4 }]) {
    assert.throws(() => fallbackPlan(bad), TypeError);
  }
});

test('the degrade module probes the caveat and reserves the canvas box', () => {
  const degrade = createDegrade({ tier: 'medium' });
  const start = degrade.snapshot();
  assert.equal(start.state, 'active');
  assert.equal(start.tier.quality, 'medium');
  assert.equal(start.tier.maxDrawCalls, 400);
  assert.equal(start.settings.dprCap, 1.5);
  assert.deepEqual(start.ladder.rungs, [1.5, 1.25, 1, 0.75, 0.5]);
  assert.equal(start.reserve.minHeight, '240px');
  assert.equal(start.fallback.mount, 'scene');
  assert.equal(start.probe.reason, 'unprobed');

  const probed = degrade.probe({ caveat: true });
  assert.equal(probed.probe.software, true);
  assert.equal(probed.probe.reason, 'caveat');
  assert.equal(degrade.snapshot().probe.software, true);
  assert.deepEqual(degrade.ladder(), probed.ladder);
  assert.deepEqual(degrade.reserve(), probed.reserve);
  assert.deepEqual(degrade.fallback(), probed.fallback);

  const lowered = degrade.setTier('low');
  assert.equal(lowered.tier.quality, 'low');
  assert.equal(lowered.settings.dprCap, 1);
  assert.deepEqual(lowered.ladder.rungs, [1, 0.75, 0.5]);
  assert.equal(lowered.probe.software, true, 'the probe survives a tier switch');

  const raised = degrade.setTier('high');
  assert.equal(raised.settings.dprCap, 1, 'a raised tier keeps the cap the lower tier set');
  assert.deepEqual(raised.ladder.rungs, [1, 0.75, 0.5]);
  assert.equal(raised.tier.maxMemoryMb, 512);

  const tuned = degrade.setSettings({ dprCap: 1.5, minHeight: 360, fallbackText: 'WebGL is off.' });
  assert.equal(tuned.settings.dprCap, 1.5);
  assert.equal(tuned.reserve.minHeight, '360px');
  assert.equal(tuned.fallback.text, 'WebGL is off.');
  assert.equal(tuned.fallback.reserve.minHeight, '360px');
  assert.deepEqual(tuned.ladder.rungs, [1.5, 1.25, 1, 0.75, 0.5]);

  const injected = createDegrade({
    tier: 'low',
    attributes: { failIfMajorPerformanceCaveat: false, powerPreference: 'low-power' },
    probe: { caveat: false, renderer: 'ANGLE (Intel UHD Graphics 620)' },
    mount: 'stage',
  });
  const seen = injected.snapshot();
  assert.equal(seen.probe.requested, false);
  assert.equal(seen.probe.software, false);
  assert.equal(seen.probe.attributes.powerPreference, 'low-power');
  assert.equal(seen.fallback.mount, 'stage');

  assert.throws(() => degrade.probe('result'), TypeError);
  assert.throws(() => degrade.setTier(42), TypeError);
  assert.throws(() => degrade.setSettings({ dprCap: '2' }), TypeError);
  assert.throws(() => createDegrade(null), TypeError);
  assert.throws(() => createDegrade({ settings: 'fast' }), TypeError);
  assert.throws(() => createDegrade({ attributes: 'webgl' }), TypeError);
  assert.throws(() => createDegrade({ probe: 'probe' }), TypeError);
  assert.throws(() => createDegrade({ mount: '' }), TypeError);

  const disposed = degrade.dispose();
  assert.equal(disposed.state, 'disposed');
  assert.equal(disposed.reserve.minHeight, '360px');
  assert.equal(degrade.dispose().state, 'disposed');
  assert.equal(degrade.setTier('low').state, 'disposed');
  assert.equal(degrade.setSettings({ dprCap: 1 }).state, 'disposed');
  assert.equal(degrade.probe({ caveat: true }).state, 'disposed');
  assert.equal(degrade.ladder().atFloor, false);
});

test('reduced motion holds a static reserve and the helpers stay off the default import', () => {
  const still = createDegrade({ reducedMotion: true, tier: 'low' });
  const shot = still.snapshot();
  assert.equal(shot.static, true);
  assert.equal(shot.settings.reducedMotion, true);
  assert.equal(shot.reserve.static, true);
  assert.equal(shot.reserve.animated, false);
  assert.equal(shot.reserve.placeholder.collapse, false);
  assert.match(shot.fallback.style, /transition: none/);
  assert.equal(shot.ladder.cap, 1);

  const quiet = still.setSettings({ reducedMotion: false });
  assert.equal(quiet.static, false);
  assert.equal(quiet.reserve.animated, true);

  for (const name of [
    'resolveDegradeTier',
    'degradeSettings',
    'caveatProbe',
    'dprLadder',
    'reserveDescriptor',
    'fallbackPlan',
    'createDegrade',
  ]) {
    assert.equal(typeof degradeModule[name], 'function', `${name} is exported`);
    assert.equal(Object.hasOwn(defaultEntry, name), false, `${name} stays off the default import`);
  }
  assert.equal('default' in degradeModule, false);

  const text = source();
  assert.doesNotMatch(text, /from ['"]three['"]/);
  assert.doesNotMatch(text, /\b(document|window)\b|addEventListener|querySelector|getContext/);
  assert.doesNotMatch(text, /require\(/);
});

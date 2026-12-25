import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  MYCELIUM_GLSL,
  MYCELIUM_GLSL_SHA256,
  branchNodes,
  createMyceliumRig,
  hyphalTips,
  myceliumRamp,
  myceliumSettings,
  myceliumSnippet,
  resolveMyceliumTier,
} from '../src/mycelium/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${actual} should be within ${tolerance} of ${expected}`,
  );
};

test('resolveMyceliumTier maps tiers to stable hypha, node and resolution budgets', () => {
  assert.deepEqual(resolveMyceliumTier(), {
    quality: 'high',
    maxHyphae: 96,
    maxNodes: 160,
    resolution: 1024,
    enabled: true,
  });
  assert.deepEqual(resolveMyceliumTier('medium'), {
    quality: 'medium',
    maxHyphae: 64,
    maxNodes: 104,
    resolution: 512,
    enabled: true,
  });
  assert.deepEqual(resolveMyceliumTier('low'), {
    quality: 'low',
    maxHyphae: 36,
    maxNodes: 60,
    resolution: 256,
    enabled: true,
  });
  assert.equal(resolveMyceliumTier({ tier: 'medium' }).maxNodes, 104);
  assert.equal(resolveMyceliumTier({ quality: 'low' }).maxHyphae, 36);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveMyceliumTier(tier).quality, 'low');
    assert.equal(resolveMyceliumTier(tier).maxNodes, 60);
  }
  assert.equal(resolveMyceliumTier('unknown').quality, 'high');
  assert.notEqual(resolveMyceliumTier('high'), resolveMyceliumTier('high'));
});

test('myceliumSettings validates and clamps the mycelium descriptors', () => {
  assert.deepEqual(myceliumSettings(), {
    spread: 0.55,
    branch: 0.5,
    fusion: 0.45,
    glow: 0.6,
    seed: 1,
  });
  assert.deepEqual(myceliumSettings({
    spread: 0.8,
    branch: 0.7,
    fusion: 0.5,
    glow: 0.9,
    seed: 42,
  }), {
    spread: 0.8,
    branch: 0.7,
    fusion: 0.5,
    glow: 0.9,
    seed: 42,
  });
  assert.equal(myceliumSettings({ spread: -1 }).spread, 0);
  assert.equal(myceliumSettings({ spread: 99 }).spread, 1);
  assert.equal(myceliumSettings({ branch: -1 }).branch, 0);
  assert.equal(myceliumSettings({ branch: 99 }).branch, 1);
  assert.equal(myceliumSettings({ fusion: -1 }).fusion, 0);
  assert.equal(myceliumSettings({ fusion: 99 }).fusion, 1);
  assert.equal(myceliumSettings({ glow: -1 }).glow, 0);
  assert.equal(myceliumSettings({ glow: 99 }).glow, 1);
  assert.equal(myceliumSettings({ seed: -5 }).seed, 0);
  assert.equal(myceliumSettings({ seed: 3.7 }).seed, 3);
  assert.equal(myceliumSettings({ seed: 1e12 }).seed, 4294967295);

  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => myceliumSettings(bad), TypeError);
  }
  for (const key of ['spread', 'branch', 'fusion', 'glow', 'seed']) {
    assert.throws(() => myceliumSettings({ [key]: '1' }), TypeError);
    assert.throws(() => myceliumSettings({ [key]: Number.NaN }), TypeError);
    assert.throws(() => myceliumSettings({ [key]: Infinity }), TypeError);
  }
});

test('hyphalTips seeds a deterministic growth field capped by the tier hypha budget', () => {
  const field = hyphalTips();
  assert.equal(field.tier, 'high');
  assert.equal(field.seed, 1);
  assert.equal(field.time, 0);
  assert.equal(field.requested, 48);
  assert.equal(field.count, 48);
  assert.equal(field.capped, false);
  assert.equal(field.maxHyphae, 96);
  assert.equal(field.maxNodes, 160);
  assert.equal(field.resolution, 1024);
  assert.equal(field.spread, 0.55);
  assert.equal(field.branch, 0.5);
  assert.equal(field.fusion, 0.45);
  assert.equal(field.glow, 0.6);
  assert.equal(field.columns, 7);
  assert.equal(field.rows, 7);
  close(field.spacing, 0.775);
  assert.equal(field.tips.length, 48);
  close(field.meanLength, 0.7682092752801761);
  close(field.meanThickness, 0.038256323113545654);
  close(field.meanCurvature, 0.025735427648275327);
  close(field.meanGrowth, 0.37042310524792144);
  close(field.meanFusion, 0.2738463209076328);
  close(field.meanGlow, 0.2667046357785035);
  assert.deepEqual(hyphalTips(), field);

  let lengthSum = 0;
  let thicknessSum = 0;
  let curvatureSum = 0;
  let growthSum = 0;
  let fusionSum = 0;
  let glowSum = 0;
  for (const [index, tip] of field.tips.entries()) {
    assert.equal(tip.index, index);
    assert.equal(tip.col, index % 7);
    assert.equal(tip.row, Math.floor(index / 7));
    assert.ok(tip.x > -3 && tip.x < 3);
    assert.ok(tip.y > -3 && tip.y < 3);
    assert.ok(tip.angle >= 0 && tip.angle < Math.PI * 2);
    assert.ok(tip.length >= 0.25 && tip.length <= 1.05);
    assert.ok(tip.thickness >= 0.01 && tip.thickness <= 0.06);
    assert.ok(tip.curvature >= -1 && tip.curvature <= 1);
    assert.ok(tip.growth >= 0 && tip.growth <= 1);
    assert.ok(tip.fusion >= 0 && tip.fusion <= 1);
    assert.ok(tip.glow >= 0 && tip.glow <= 1);
    assert.ok(tip.phase >= 0 && tip.phase < Math.PI * 2);
    lengthSum += tip.length;
    thicknessSum += tip.thickness;
    curvatureSum += tip.curvature;
    growthSum += tip.growth;
    fusionSum += tip.fusion;
    glowSum += tip.glow;
  }
  close(field.meanLength, lengthSum / 48);
  close(field.meanThickness, thicknessSum / 48);
  close(field.meanCurvature, curvatureSum / 48);
  close(field.meanGrowth, growthSum / 48);
  close(field.meanFusion, fusionSum / 48);
  close(field.meanGlow, glowSum / 48);

  const first = field.tips[0];
  close(first.x, -2.24523012994146);
  close(first.y, -2.4047698700585403);
  close(first.angle, 0.2887510469772687);
  close(first.length, 0.8683988661169774);
  close(first.thickness, 0.03590307519673369);
  close(first.curvature, -0.33006775821559126);
  close(first.growth, 0.48338914430290914);
  close(first.fusion, 0.29661954686153746);
  close(first.glow, 0.34804018389809455);

  const capped = hyphalTips({ tier: 'low', count: 500 });
  assert.equal(capped.tier, 'low');
  assert.equal(capped.requested, 500);
  assert.equal(capped.count, 36);
  assert.equal(capped.capped, true);
  assert.equal(capped.maxHyphae, 36);
  assert.equal(capped.maxNodes, 60);
  assert.equal(capped.resolution, 256);
  assert.equal(capped.tips.length, 36);

  const highCapped = hyphalTips({ count: 200 });
  assert.equal(highCapped.requested, 200);
  assert.equal(highCapped.count, 96);
  assert.equal(highCapped.capped, true);
  assert.equal(highCapped.columns, 10);
  assert.equal(highCapped.rows, 10);

  const empty = hyphalTips({ count: 0 });
  assert.equal(empty.count, 0);
  assert.equal(empty.columns, 0);
  assert.equal(empty.rows, 0);
  assert.equal(empty.meanLength, 0);
  assert.equal(empty.meanThickness, 0);
  assert.deepEqual(empty.tips, []);

  const later = hyphalTips({ time: 1 });
  assert.notEqual(later.tips[0].angle, field.tips[0].angle);
  assert.notEqual(later.meanGrowth, field.meanGrowth);
  assert.notDeepEqual(hyphalTips({ seed: 2 }).tips, field.tips);

  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => hyphalTips(bad), TypeError);
  }
  assert.throws(() => hyphalTips({ count: 'x' }), TypeError);
  assert.throws(() => hyphalTips({ count: -1 }), TypeError);
  assert.throws(() => hyphalTips({ time: 'x' }), TypeError);
  assert.throws(() => hyphalTips({ spread: 'x' }), TypeError);
  assert.equal(hyphalTips({ tier: 5 }).tier, 'high');
});

test('branchNodes spreads branch nodes capped by the tier node budget', () => {
  const set = branchNodes();
  assert.equal(set.tier, 'high');
  assert.equal(set.seed, 1);
  assert.equal(set.time, 0);
  assert.equal(set.spread, 0.55);
  assert.equal(set.branch, 0.5);
  assert.equal(set.fusion, 0.45);
  assert.equal(set.glow, 0.6);
  assert.equal(set.requested, 48);
  assert.equal(set.count, 48);
  assert.equal(set.capped, false);
  assert.equal(set.maxHyphae, 96);
  assert.equal(set.maxNodes, 160);
  assert.equal(set.resolution, 1024);
  assert.equal(set.columns, 7);
  assert.equal(set.rows, 7);
  assert.equal(set.nodes.length, 96);
  close(set.meanRadius, 0.0701434136162638);
  close(set.meanNodeFusion, 0.28332941707236764);
  close(set.meanNodeGlow, 0.22049379521398993);
  close(set.meanDistance, 0.47271144049514996);
  assert.deepEqual(branchNodes(), set);

  let radiusSum = 0;
  let fusionSum = 0;
  let glowSum = 0;
  let distanceSum = 0;
  for (const [index, node] of set.nodes.entries()) {
    assert.equal(node.index, index);
    assert.equal(node.tip, Math.floor(index / 2));
    assert.equal(node.slot, index % 2);
    assert.ok(node.x > -4 && node.x < 4);
    assert.ok(node.y > -4 && node.y < 4);
    assert.ok(node.angle >= 0 && node.angle < Math.PI * 2);
    assert.ok(node.distance >= 0.1 && node.distance <= 1.1);
    assert.ok(node.radius >= 0.005 && node.radius <= 0.09);
    assert.ok(node.pulse >= 0 && node.pulse <= 1);
    assert.ok(node.fusion >= 0 && node.fusion <= 1);
    assert.ok(node.glow >= 0 && node.glow <= 1);
    assert.ok(node.phase >= 0 && node.phase < Math.PI * 2);
    radiusSum += node.radius;
    fusionSum += node.fusion;
    glowSum += node.glow;
    distanceSum += node.distance;
  }
  close(set.meanRadius, radiusSum / 96);
  close(set.meanNodeFusion, fusionSum / 96);
  close(set.meanNodeGlow, glowSum / 96);
  close(set.meanDistance, distanceSum / 96);

  const first = set.nodes[0];
  close(first.x, -1.9322662124303065);
  close(first.y, -1.9636377751115852);
  close(first.angle, 0.9537520462305125);
  close(first.distance, 0.5408733112811331);
  close(first.radius, 0.07775112900250747);
  close(first.pulse, 0.502428167848228);
  close(first.fusion, 0.28164309901641044);
  close(first.glow, 0.3068280500275871);

  const low = branchNodes({ tier: 'low' });
  assert.equal(low.tier, 'low');
  assert.equal(low.count, 36);
  assert.equal(low.capped, false);
  assert.equal(low.maxHyphae, 36);
  assert.equal(low.maxNodes, 60);
  assert.equal(low.nodes.length, 60);
  const lowCapped = branchNodes({ tier: 'low', count: 100 });
  assert.equal(lowCapped.requested, 100);
  assert.equal(lowCapped.count, 36);
  assert.equal(lowCapped.capped, true);
  assert.equal(lowCapped.nodes.length, 60);

  const highCapped = branchNodes({ count: 200 });
  assert.equal(highCapped.count, 96);
  assert.equal(highCapped.capped, true);
  assert.equal(highCapped.nodes.length, 160);

  const moved = branchNodes({ time: 1 });
  assert.equal(moved.time, 1);
  assert.notEqual(moved.nodes[0].pulse, set.nodes[0].pulse);

  for (const bad of [null, [], 'x', 3]) {
    assert.throws(() => branchNodes(bad), TypeError);
  }
  assert.throws(() => branchNodes({ count: 'x' }), TypeError);
  assert.throws(() => branchNodes({ count: -1 }), TypeError);
  assert.throws(() => branchNodes({ time: 'x' }), TypeError);
});

test('myceliumRamp interpolates spore, hypha, moss and glow stops', () => {
  assert.deepEqual(myceliumRamp(0), {
    value: 0,
    r: 0.93,
    g: 0.9,
    b: 0.8,
    a: 1,
    color: [0.93, 0.9, 0.8],
    stage: 'spore',
    stop: 0,
    next: 0.35,
  });
  const hypha = myceliumRamp(0.35);
  assert.equal(hypha.stage, 'hypha');
  assert.equal(hypha.stop, 0);
  close(hypha.r, 0.8);
  close(hypha.g, 0.84);
  close(hypha.b, 0.68);
  close(hypha.a, 0.95);
  const moss = myceliumRamp(0.7);
  assert.equal(moss.stage, 'moss');
  assert.equal(moss.stop, 1);
  close(moss.r, 0.4);
  close(moss.g, 0.62);
  close(moss.b, 0.42);
  close(moss.a, 0.9);
  const glow = myceliumRamp(1);
  assert.equal(glow.stage, 'glow');
  assert.equal(glow.stop, 2);
  assert.equal(glow.next, 1);
  close(glow.r, 0.13);
  close(glow.g, 0.78);
  close(glow.b, 0.66);
  close(glow.a, 0);
  const mid = myceliumRamp(0.5);
  assert.equal(mid.stage, 'moss');
  assert.equal(mid.stop, 1);
  assert.equal(mid.next, 0.7);
  close(mid.r, 0.6285714285714286);
  close(mid.g, 0.7457142857142857);
  close(mid.b, 0.5685714285714286);
  close(mid.a, 0.9285714285714286);
  assert.deepEqual(mid.color, [mid.r, mid.g, mid.b]);
  const low = myceliumRamp(-3);
  assert.equal(low.value, 0);
  assert.equal(low.stage, 'spore');
  const high = myceliumRamp(7);
  assert.equal(high.value, 1);
  assert.equal(high.stage, 'glow');
  assert.throws(() => myceliumRamp('0.5'), TypeError);
  assert.throws(() => myceliumRamp(Number.NaN), TypeError);
});

test('createMyceliumRig advances the hyphae and branch nodes', () => {
  const rig = createMyceliumRig();
  assert.equal(rig.tier, 'high');
  assert.equal(rig.maxHyphae, 96);
  assert.equal(rig.maxNodes, 160);
  assert.equal(rig.resolution, 1024);
  assert.equal(rig.spread, 0.55);
  assert.equal(rig.branch, 0.5);
  assert.equal(rig.fusion, 0.45);
  assert.equal(rig.glow, 0.6);
  assert.equal(rig.seed, 1);
  assert.equal(rig.time, 0);
  assert.equal(rig.updates, 0);
  assert.equal(rig.frozen, false);

  const initial = rig.snapshot();
  const field = hyphalTips();
  const nodes = branchNodes();
  assert.equal(initial.hyphae, 48);
  assert.equal(initial.nodes, 96);
  assert.equal(initial.columns, field.columns);
  assert.equal(initial.rows, field.rows);
  close(initial.meanLength, field.meanLength);
  close(initial.meanThickness, field.meanThickness);
  close(initial.meanCurvature, field.meanCurvature);
  close(initial.meanGrowth, field.meanGrowth);
  close(initial.meanFusion, field.meanFusion);
  close(initial.meanGlow, field.meanGlow);
  close(initial.meanNodeRadius, nodes.meanRadius);
  close(initial.meanNodeFusion, nodes.meanNodeFusion);
  close(initial.meanNodeGlow, nodes.meanNodeGlow);
  close(initial.meanDistance, nodes.meanDistance);
  assert.deepEqual(rig.state(), initial);

  const moved = rig.update(0.05, {});
  const movedField = hyphalTips({ time: 0.05 });
  assert.equal(moved.updates, 1);
  close(moved.time, 0.05);
  close(moved.meanGrowth, movedField.meanGrowth);
  close(moved.meanFusion, movedField.meanFusion);
  close(moved.meanGlow, movedField.meanGlow);
  assert.equal(moved.hyphae, 48);
  assert.equal(moved.nodes, 96);

  const capped = rig.update(1, {});
  close(capped.time, 0.1);
  assert.equal(rig.updates, 2);

  const low = createMyceliumRig({ tier: 'low' });
  assert.equal(low.snapshot().hyphae, 36);
  assert.equal(low.snapshot().nodes, 60);

  assert.throws(() => createMyceliumRig(null), TypeError);
  assert.equal(createMyceliumRig({ tier: 5 }).tier, 'high');
  assert.throws(() => createMyceliumRig({ settings: 'x' }), TypeError);
  assert.throws(() => createMyceliumRig({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => createMyceliumRig({ visible: 1 }), TypeError);
  assert.throws(() => rig.update(-1, {}), TypeError);
  assert.throws(() => rig.update(0.05, null), TypeError);
  assert.throws(() => rig.update(0.05, { settings: { spread: 'x' } }), TypeError);
  assert.throws(() => rig.update(0.05, { visible: 'yes' }), TypeError);
});

test('createMyceliumRig holds a static network under reduced motion and while hidden', () => {
  const still = createMyceliumRig({ tier: 'low', reducedMotion: true });
  const field = still.snapshot();
  assert.equal(field.reducedMotion, true);
  assert.equal(field.frozen, true);
  assert.equal(field.time, 0);
  assert.equal(field.updates, 0);

  const frozen = still.update(0.05, {});
  assert.deepEqual(frozen, field);
  assert.equal(still.frozen, true);
  assert.equal(still.time, 0);

  const awake = still.update(0.05, { reducedMotion: false });
  assert.equal(awake.reducedMotion, false);
  assert.equal(awake.frozen, false);
  assert.equal(awake.updates, 1);
  close(awake.time, 0.05);

  const hidden = createMyceliumRig({ tier: 'low', visible: false });
  const before = hidden.snapshot();
  const paused = hidden.update(0.05, {});
  assert.deepEqual(paused, before);
  assert.equal(paused.visible, false);
  assert.equal(paused.frozen, true);
  assert.equal(paused.updates, 0);

  const resumed = hidden.update(0.05, { visible: true });
  assert.equal(resumed.visible, true);
  assert.equal(resumed.frozen, false);
  assert.equal(resumed.updates, 1);
  close(resumed.time, 0.05);
});

test('createMyceliumRig switches tier and settings, resets and caps fields', () => {
  const rig = createMyceliumRig();
  rig.update(0.05, {});
  rig.update(0.05, {});
  assert.equal(rig.updates, 2);

  const low = rig.setTier('low');
  assert.deepEqual(low, {
    quality: 'low',
    maxHyphae: 36,
    maxNodes: 60,
    resolution: 256,
    enabled: true,
  });
  assert.equal(rig.tier, 'low');
  assert.equal(rig.maxHyphae, 36);
  assert.equal(rig.maxNodes, 60);
  assert.equal(rig.resolution, 256);
  assert.equal(rig.snapshot().hyphae, 36);
  assert.equal(rig.snapshot().nodes, 60);

  const settings = rig.setSettings({
    seed: 7,
    spread: 1,
    branch: 1,
    fusion: 0.8,
    glow: 0.9,
  });
  assert.equal(settings.seed, 7);
  assert.equal(rig.seed, 7);
  assert.equal(rig.spread, 1);
  assert.equal(rig.branch, 1);
  assert.equal(rig.fusion, 0.8);
  assert.equal(rig.glow, 0.9);

  const field = rig.hyphae();
  assert.equal(field.tier, 'low');
  assert.equal(field.seed, 7);
  assert.equal(field.requested, 36);
  assert.equal(field.count, 36);
  assert.equal(field.capped, false);
  assert.equal(field.maxHyphae, 36);
  assert.equal(field.maxNodes, 60);
  assert.equal(field.resolution, 256);

  const nodes = rig.branchNodes();
  assert.equal(nodes.tier, 'low');
  assert.equal(nodes.seed, 7);
  assert.equal(nodes.spread, 1);
  assert.equal(nodes.branch, 1);
  assert.equal(nodes.fusion, 0.8);
  assert.equal(nodes.glow, 0.9);
  assert.equal(nodes.requested, 36);
  assert.equal(nodes.count, 36);
  assert.equal(nodes.capped, false);
  assert.equal(nodes.nodes.length, 60);

  const cappedNodes = rig.branchNodes({ count: 200 });
  assert.equal(cappedNodes.requested, 200);
  assert.equal(cappedNodes.count, 36);
  assert.equal(cappedNodes.capped, true);
  assert.equal(cappedNodes.nodes.length, 60);

  assert.equal(rig.setTier({ quality: 'medium' }).quality, 'medium');
  assert.equal(rig.maxHyphae, 64);
  assert.equal(rig.maxNodes, 104);
  assert.equal(rig.setTier('unknown').quality, 'high');

  const reset = rig.reset();
  assert.equal(reset.time, 0);
  assert.equal(reset.updates, 0);
  assert.equal(rig.time, 0);
  assert.equal(rig.updates, 0);

  assert.equal(rig.update(0.05, {
    tier: 'low',
    settings: { seed: 9, spread: 0.25, branch: 0.25, fusion: 0.25, glow: 0.25 },
  }).tier, 'low');
  assert.equal(rig.maxHyphae, 36);
  assert.equal(rig.seed, 9);
  assert.equal(rig.spread, 0.25);
  assert.equal(rig.branch, 0.25);
  assert.equal(rig.fusion, 0.25);
  assert.equal(rig.glow, 0.25);
  assert.equal(rig.update(0.05, { time: 2 }).time, 2.05);
  assert.equal(rig.update(0.05, { reducedMotion: true }).frozen, true);
  assert.equal(rig.snapshot().nodes, 60);

  assert.throws(() => rig.setSettings(null), TypeError);
  assert.equal(rig.setTier({ quality: 'medium' }).quality, 'medium');
  assert.equal(rig.seed, 9);
  assert.equal(rig.branch, 0.25);
  assert.throws(() => rig.branchNodes(null), TypeError);
  assert.throws(() => rig.branchNodes({ count: 'x' }), TypeError);
  assert.throws(() => rig.branchNodes({ count: -1 }), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
});

test('myceliumSnippet returns tier defines, uniforms, update and a pinned MIT shader hash', () => {
  const snippet = myceliumSnippet();
  assert.equal(snippet.name, 'mycelium');
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.maxHyphae, 96);
  assert.equal(snippet.maxNodes, 160);
  assert.equal(snippet.resolution, 1024);
  assert.equal(snippet.spread, 0.55);
  assert.equal(snippet.branch, 0.5);
  assert.equal(snippet.fusion, 0.45);
  assert.equal(snippet.glow, 0.6);
  assert.equal(snippet.seed, 1);
  assert.equal(snippet.reducedMotion, false);
  assert.equal(snippet.time, 0);
  assert.equal(snippet.enabled, true);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, MYCELIUM_GLSL_SHA256);
  assert.deepEqual(snippet.defines, {
    MYCELIUM_MAX_HYPHAE: 96,
    MYCELIUM_MAX_NODES: 160,
    MYCELIUM_RESOLUTION: 1024,
    MYCELIUM_SPREAD: 0.55,
    MYCELIUM_BRANCH: 0.5,
    MYCELIUM_FUSION: 0.45,
    MYCELIUM_GLOW: 0.6,
    MYCELIUM_SEED: 1,
  });
  assert.deepEqual(snippet.uniforms.uSeed, { value: 1 });
  assert.deepEqual(snippet.uniforms.uTime, { value: 0 });
  assert.deepEqual(snippet.uniforms.uSpread, { value: 0.55 });
  assert.deepEqual(snippet.uniforms.uBranch, { value: 0.5 });
  assert.deepEqual(snippet.uniforms.uFusion, { value: 0.45 });
  assert.deepEqual(snippet.uniforms.uGlow, { value: 0.6 });
  assert.deepEqual(snippet.uniforms.uReducedMotion, { value: 0 });
  assert.equal(snippet.fragment, MYCELIUM_GLSL);

  const positioned = myceliumSnippet({
    tier: 'low',
    seed: 42,
    reducedMotion: true,
    time: 3,
  });
  assert.deepEqual(positioned.uniforms.uSeed, { value: 42 });
  assert.deepEqual(positioned.uniforms.uReducedMotion, { value: 1 });
  assert.deepEqual(positioned.uniforms.uTime, { value: 3 });
  assert.equal(positioned.defines.MYCELIUM_MAX_HYPHAE, 36);
  assert.equal(positioned.defines.MYCELIUM_MAX_NODES, 60);
  assert.equal(positioned.defines.MYCELIUM_RESOLUTION, 256);
  assert.equal(positioned.defines.MYCELIUM_SEED, 42);

  const updated = myceliumSnippet();
  updated.update(0.05, {
    seed: 2.9,
    spread: 99,
    branch: 99,
    fusion: 99,
    glow: -99,
    time: 4,
    reducedMotion: true,
  });
  assert.equal(updated.uniforms.uSeed.value, 2);
  assert.equal(updated.uniforms.uSpread.value, 1);
  assert.equal(updated.uniforms.uBranch.value, 1);
  assert.equal(updated.uniforms.uFusion.value, 1);
  assert.equal(updated.uniforms.uGlow.value, 0);
  assert.equal(updated.uniforms.uTime.value, 4);
  assert.equal(updated.uniforms.uReducedMotion.value, 1);

  assert.throws(() => myceliumSnippet({ reducedMotion: 1 }), TypeError);
  assert.throws(() => myceliumSnippet({ time: 'x' }), TypeError);
  assert.throws(() => myceliumSnippet({ seed: 'x' }), TypeError);
  assert.throws(() => myceliumSnippet({ spread: 'x' }), TypeError);
  assert.throws(() => updated.update(-1, {}), TypeError);
  assert.throws(() => updated.update(0.05, 5), TypeError);
  assert.throws(() => updated.update(0.05, { spread: 'x' }), TypeError);
});

test('the mycelium snippet is MIT-marked and hash-pinned', () => {
  assert.equal(MYCELIUM_GLSL_SHA256, hashOf(MYCELIUM_GLSL));
  assert.match(MYCELIUM_GLSL, /^\/\/ Proscenium mycelium helper - MIT License/);
  assert.match(MYCELIUM_GLSL, /MYCELIUM_MAX_HYPHAE/);
  assert.match(MYCELIUM_GLSL, /MYCELIUM_MAX_NODES/);
  assert.match(MYCELIUM_GLSL, /MYCELIUM_RESOLUTION/);
  assert.match(MYCELIUM_GLSL, /uSeed/);
  assert.match(MYCELIUM_GLSL, /uSpread/);
  assert.match(MYCELIUM_GLSL, /uBranch/);
  assert.match(MYCELIUM_GLSL, /uFusion/);
  assert.match(MYCELIUM_GLSL, /uGlow/);
  assert.match(MYCELIUM_GLSL, /uReducedMotion/);
});

test('the mycelium module exports the documented helpers and imports no three', () => {
  const source = readFileSync(new URL('../src/mycelium/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(/);
  assert.match(source, /export function resolveMyceliumTier/);
  assert.match(source, /export function myceliumSettings/);
  assert.match(source, /export function hyphalTips/);
  assert.match(source, /export function branchNodes/);
  assert.match(source, /export function myceliumRamp/);
  assert.match(source, /export function createMyceliumRig/);
  assert.match(source, /export function myceliumSnippet/);
  assert.match(source, /export const MYCELIUM_GLSL_SHA256/);
});

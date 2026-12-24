import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  DATAVIZ_GLSL,
  DATAVIZ_GLSL_SHA256,
  barMarks,
  createDatavizRig,
  datavizSettings,
  datavizSnippet,
  nodeLinkMarks,
  resolveDatavizTier,
  seriesMarks,
} from '../src/dataviz/index.js';

const close = (actual, expected, epsilon = 1e-9) => {
  assert.ok(
    Math.abs(actual - expected) <= epsilon,
    `${actual} is within ${epsilon} of ${expected}`,
  );
};

const hashOf = (text) => createHash('sha256').update(text).digest('hex');

test('resolveDatavizTier maps tiers to stable mark, series, node, link and resolution budgets', () => {
  assert.deepEqual(resolveDatavizTier(), {
    quality: 'high',
    maxMarks: 4096,
    maxSeries: 32,
    maxNodes: 512,
    maxLinks: 1024,
    resolution: 2048,
    enabled: true,
  });
  assert.deepEqual(resolveDatavizTier('medium'), {
    quality: 'medium',
    maxMarks: 1024,
    maxSeries: 16,
    maxNodes: 256,
    maxLinks: 512,
    resolution: 1024,
    enabled: true,
  });
  assert.deepEqual(resolveDatavizTier('low'), {
    quality: 'low',
    maxMarks: 256,
    maxSeries: 8,
    maxNodes: 64,
    maxLinks: 128,
    resolution: 512,
    enabled: true,
  });
  assert.equal(resolveDatavizTier({ tier: 'medium' }).maxMarks, 1024);
  assert.equal(resolveDatavizTier({ quality: 'low' }).resolution, 512);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveDatavizTier(tier).quality, 'low');
    assert.equal(resolveDatavizTier(tier).maxMarks, 256);
  }
  assert.equal(resolveDatavizTier('unknown').quality, 'high');
  assert.notEqual(resolveDatavizTier('high'), resolveDatavizTier('high'));
});

test('datavizSettings validates and clamps the dataviz descriptor', () => {
  assert.deepEqual(datavizSettings(), {
    gap: 0.2,
    padding: 0.1,
    height: 0.8,
    baseline: 0,
    width: 0.8,
    linkCurve: 0.5,
    curved: true,
  });
  assert.deepEqual(datavizSettings({
    gap: -1,
    padding: -1,
    height: 0,
    baseline: -1,
    width: 0,
    linkCurve: -1,
    curved: false,
  }), {
    gap: 0,
    padding: 0,
    height: 0.05,
    baseline: 0,
    width: 0.05,
    linkCurve: 0,
    curved: false,
  });
  assert.deepEqual(datavizSettings({
    gap: 5,
    padding: 5,
    height: 5,
    baseline: 5,
    width: 5,
    linkCurve: 5,
  }), {
    gap: 0.9,
    padding: 0.4,
    height: 1,
    baseline: 1,
    width: 1,
    linkCurve: 1,
    curved: true,
  });
  assert.throws(() => datavizSettings(null), TypeError);
  assert.throws(() => datavizSettings([]), TypeError);
  assert.throws(() => datavizSettings('x'), TypeError);
  assert.throws(() => datavizSettings({ gap: '0.2' }), TypeError);
  assert.throws(() => datavizSettings({ padding: Number.NaN }), TypeError);
  assert.throws(() => datavizSettings({ height: Infinity }), TypeError);
  assert.throws(() => datavizSettings({ baseline: null }), TypeError);
  assert.throws(() => datavizSettings({ width: '0.8' }), TypeError);
  assert.throws(() => datavizSettings({ linkCurve: '0.5' }), TypeError);
  assert.throws(() => datavizSettings({ curved: 1 }), TypeError);
});

test('barMarks maps values into padded bars around the zero baseline', () => {
  assert.throws(() => barMarks('1,2,3'), TypeError);
  assert.throws(() => barMarks(null), TypeError);
  assert.throws(() => barMarks([1, '2']), TypeError);
  assert.throws(() => barMarks([1, Number.NaN]), TypeError);
  assert.throws(() => barMarks([1], null), TypeError);
  assert.deepEqual(barMarks([]), {
    tier: 'high',
    maxMarks: 4096,
    resolution: 2048,
    capped: false,
    padding: 0.1,
    gap: 0.2,
    height: 0.8,
    baseline: 0,
    width: 0.8,
    count: 0,
    min: 0,
    max: 0,
    slot: 0,
    zero: 0,
    bars: [],
  });
  const input = [0, 5, 10];
  const result = barMarks(input);
  assert.deepEqual(input, [0, 5, 10]);
  assert.equal(result.tier, 'high');
  assert.equal(result.count, 3);
  assert.equal(result.capped, false);
  assert.equal(result.min, 0);
  assert.equal(result.max, 10);
  assert.equal(result.padding, 0.1);
  assert.equal(result.height, 0.8);
  assert.equal(result.zero, 0);
  close(result.slot, 0.8 / 3);
  assert.equal(result.bars.length, 3);
  const [zero, half, full] = result.bars;
  assert.equal(zero.index, 0);
  assert.equal(zero.value, 0);
  close(zero.fraction, 0);
  close(zero.top, 0);
  close(zero.y, 0.1);
  close(zero.h, 0);
  assert.equal(half.index, 1);
  close(half.top, 0.5);
  close(half.y, 0.1);
  close(half.h, 0.4);
  close(half.fraction, 0.5);
  assert.equal(full.index, 2);
  close(full.top, 1);
  close(full.y, 0.1);
  close(full.h, 0.8);
  close(full.fraction, 1);
  const barWidth = result.slot * 0.8;
  for (const bar of result.bars) {
    close(bar.w, barWidth);
    assert.ok(bar.x >= result.padding - 1e-9);
    assert.ok(bar.x + bar.w <= 1 - result.padding + 1e-9);
    assert.ok(bar.y >= result.padding - 1e-9);
    assert.ok(bar.y + bar.h <= result.padding + result.height + 1e-9);
  }
  close(zero.x, 0.1 + (result.slot - barWidth) / 2);
  close(half.x, 0.1 + result.slot + (result.slot - barWidth) / 2);
  close(full.x, 0.1 + 2 * result.slot + (result.slot - barWidth) / 2);
});

test('barMarks handles negative values, baseline, gap and width settings', () => {
  const result = barMarks([-10, 0, 10], { baseline: 0.2, gap: 0.5, width: 1 });
  assert.equal(result.min, -10);
  assert.equal(result.max, 10);
  assert.equal(result.baseline, 0.2);
  assert.equal(result.gap, 0.5);
  assert.equal(result.width, 1);
  close(result.slot, 0.8 / 3);
  const [negative, zero, positive] = result.bars;
  close(negative.top, 0);
  close(negative.y, 0.1);
  close(negative.h, 0.16);
  close(negative.fraction, 0);
  close(zero.top, 0.2);
  close(zero.y, 0.26);
  close(zero.h, 0);
  close(zero.fraction, 0.5);
  close(positive.top, 1);
  close(positive.y, 0.26);
  close(positive.h, 0.64);
  close(positive.fraction, 1);
  assert.ok(negative.y + negative.h <= zero.y + 1e-9);
  close(negative.w, result.slot * 0.5);
  assert.equal(barMarks([1, 2], { tier: 'low' }).maxMarks, 256);
  assert.equal(barMarks([1], { settings: { gap: 0.4 } }).gap, 0.4);
});

test('barMarks caps values by the tier mark budget', () => {
  const many = Array.from({ length: 300 }, (_, index) => index % 7);
  const result = barMarks(many, { tier: 'low' });
  assert.equal(result.tier, 'low');
  assert.equal(result.maxMarks, 256);
  assert.equal(result.count, 256);
  assert.equal(result.capped, true);
  assert.equal(result.bars.length, 256);
  assert.equal(result.bars[255].index, 255);
  const medium = barMarks(Array.from({ length: 1025 }, () => 1), { tier: 'medium' });
  assert.equal(medium.count, 1024);
  assert.equal(medium.capped, true);
});

test('seriesMarks normalizes polyline series with a shared point budget', () => {
  assert.throws(() => seriesMarks('x'), TypeError);
  assert.throws(() => seriesMarks([1]), TypeError);
  assert.throws(() => seriesMarks([{ values: 'x' }]), TypeError);
  assert.throws(() => seriesMarks([{ name: 1, values: [1] }]), TypeError);
  assert.throws(() => seriesMarks([[1, '2']]), TypeError);
  assert.deepEqual(seriesMarks([]), {
    tier: 'high',
    maxSeries: 32,
    maxMarks: 4096,
    resolution: 2048,
    seriesCapped: false,
    padding: 0.1,
    height: 0.8,
    count: 0,
    pointCount: 0,
    capped: false,
    min: 0,
    max: 0,
    series: [],
  });
  const input = [[0, 10]];
  const result = seriesMarks(input);
  assert.deepEqual(input, [[0, 10]]);
  assert.equal(result.count, 1);
  assert.equal(result.pointCount, 2);
  assert.equal(result.min, 0);
  assert.equal(result.max, 10);
  assert.equal(result.capped, false);
  const [entry] = result.series;
  assert.equal(entry.index, 0);
  assert.equal(entry.name, '');
  assert.equal(entry.count, 2);
  assert.equal(entry.capped, false);
  close(entry.points[0].x, 0.1);
  close(entry.points[0].y, 0.1);
  close(entry.points[1].x, 0.9);
  close(entry.points[1].y, 0.9);
  const single = seriesMarks([[5]]);
  close(single.series[0].points[0].x, 0.5);
  close(single.series[0].points[0].y, 0.1);
  const named = seriesMarks([
    { name: 'alpha', values: [1, 2] },
    { name: 'beta', values: [3] },
  ]);
  assert.equal(named.count, 2);
  assert.equal(named.pointCount, 3);
  assert.equal(named.series[0].name, 'alpha');
  assert.equal(named.series[1].name, 'beta');
  assert.equal(named.min, 1);
  assert.equal(named.max, 3);
  const many = Array.from({ length: 8 }, (_, index) => (
    Array.from({ length: 40 }, (_, point) => index + point)
  ));
  const capped = seriesMarks(many, { tier: 'low' });
  assert.equal(capped.tier, 'low');
  assert.equal(capped.maxMarks, 256);
  assert.equal(capped.maxSeries, 8);
  assert.equal(capped.count, 8);
  assert.equal(capped.pointCount, 256);
  assert.equal(capped.capped, true);
  for (const entry of capped.series) {
    assert.equal(entry.count, 32);
    assert.equal(entry.capped, true);
    assert.equal(entry.points.length, 32);
  }
  const extraSeries = seriesMarks(Array.from({ length: 10 }, () => [1, 2]), { tier: 'low' });
  assert.equal(extraSeries.count, 8);
  assert.equal(extraSeries.seriesCapped, true);
  assert.equal(extraSeries.capped, true);
});

test('nodeLinkMarks lays out nodes deterministically and validates links', () => {
  assert.throws(() => nodeLinkMarks('x'), TypeError);
  assert.throws(() => nodeLinkMarks([], 'x'), TypeError);
  assert.throws(() => nodeLinkMarks([null]), TypeError);
  assert.throws(() => nodeLinkMarks([{}]), TypeError);
  assert.throws(() => nodeLinkMarks([{ id: '' }]), TypeError);
  assert.throws(() => nodeLinkMarks([{ id: 1 }, { id: 1 }]), TypeError);
  assert.throws(() => nodeLinkMarks([{ id: 'a', x: 0.5 }]), TypeError);
  assert.throws(() => nodeLinkMarks([{ id: 'a', x: '0.5', y: 0.5 }]), TypeError);
  assert.throws(() => nodeLinkMarks([{ id: 'a' }], [null]), TypeError);
  assert.throws(() => nodeLinkMarks([{ id: 'a' }], [{ source: 'a', target: 'b' }]), TypeError);
  assert.throws(() => nodeLinkMarks([{ id: 'a' }], [{ source: 'b', target: 'a' }]), TypeError);

  const nodes = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
  const first = nodeLinkMarks(nodes);
  const second = nodeLinkMarks(nodes);
  assert.deepEqual(first, second);
  assert.equal(first.count, 4);
  assert.equal(first.linkCount, 0);
  assert.equal(first.nodesCapped, false);
  assert.equal(first.linksCapped, false);
  assert.equal(first.capped, false);
  const [a, b, c, d] = first.nodes;
  close(a.x, 0.85);
  close(a.y, 0.5);
  close(b.x, 0.5);
  close(b.y, 0.85);
  close(c.x, 0.15);
  close(c.y, 0.5);
  close(d.x, 0.5);
  close(d.y, 0.15);
  assert.deepEqual(first.nodes.map((node) => node.id), ['a', 'b', 'c', 'd']);
  assert.ok(first.nodes.every((node) => node.degree === 0));

  const clamped = nodeLinkMarks([
    { id: 'a', x: 2, y: -1 },
    { id: 'b', x: 0, y: 0 },
    { id: 'c', x: 1, y: 0 },
  ], []);
  assert.equal(clamped.nodes[0].x, 1);
  assert.equal(clamped.nodes[0].y, 0);
  assert.equal(clamped.nodes[1].x, 0);
  assert.equal(clamped.nodes[1].y, 0);
  assert.equal(clamped.nodes[2].x, 1);
  assert.equal(clamped.nodes[2].y, 0);

  const graph = nodeLinkMarks([
    { id: 'a', x: 0, y: 0 },
    { id: 'b', x: 1, y: 0 },
    { id: 'c', x: 0, y: 1 },
  ], [
    { source: 'a', target: 'b' },
    { source: 'b', target: 'c' },
    { source: 'a', target: 'c' },
  ]);
  assert.equal(graph.linkCount, 3);
  assert.deepEqual(graph.nodes.map((node) => node.degree), [2, 2, 2]);
  const [ab, bc, ac] = graph.links;
  assert.equal(ab.index, 0);
  assert.equal(ab.source, 'a');
  assert.equal(ab.target, 'b');
  assert.equal(ab.sourceIndex, 0);
  assert.equal(ab.targetIndex, 1);
  close(ab.cx, 0.5);
  close(ab.cy, 0.075);
  assert.equal(bc.sourceIndex, 1);
  assert.equal(bc.targetIndex, 2);
  assert.equal(ac.sourceIndex, 0);
  assert.equal(ac.targetIndex, 2);
  const straight = nodeLinkMarks([
    { id: 'a', x: 0, y: 0 },
    { id: 'b', x: 1, y: 0 },
  ], [{ source: 'a', target: 'b' }], { curved: false });
  close(straight.links[0].cx, 0.5);
  close(straight.links[0].cy, 0);
  assert.equal(straight.curved, false);
  const self = nodeLinkMarks([{ id: 'a', x: 0.5, y: 0.5 }], [{ source: 'a', target: 'a' }]);
  assert.equal(self.linkCount, 1);
  assert.equal(self.nodes[0].degree, 2);
  close(self.links[0].cx, 0.5);
  close(self.links[0].cy, 0.5);
});

test('nodeLinkMarks caps nodes and links by the tier budgets', () => {
  const nodes = Array.from({ length: 70 }, (_, index) => ({ id: `n${index}` }));
  const links = [];
  for (let index = 0; index < 130; index += 1) {
    links.push({ source: 'n0', target: 'n1' });
  }
  const cappedLinks = nodeLinkMarks([{ id: 'n0' }, { id: 'n1' }], links, { tier: 'low' });
  assert.equal(cappedLinks.tier, 'low');
  assert.equal(cappedLinks.maxLinks, 128);
  assert.equal(cappedLinks.linkCount, 128);
  assert.equal(cappedLinks.linksCapped, true);
  assert.equal(cappedLinks.capped, true);
  assert.deepEqual(cappedLinks.nodes.map((node) => node.degree), [128, 128]);

  const cappedNodes = nodeLinkMarks(nodes, [
    { source: 'n0', target: 'n1' },
    { source: 'n0', target: 'n65' },
  ], { tier: 'low' });
  assert.equal(cappedNodes.maxNodes, 64);
  assert.equal(cappedNodes.count, 64);
  assert.equal(cappedNodes.nodesCapped, true);
  assert.equal(cappedNodes.linkCount, 1);
  assert.equal(cappedNodes.linksCapped, true);
  assert.equal(cappedNodes.capped, true);
  assert.equal(cappedNodes.nodes[0].degree, 1);
  assert.equal(cappedNodes.nodes[1].degree, 1);
});

test('createDatavizRig eases progress, holds static reduced motion and freezes when hidden', () => {
  assert.throws(() => createDatavizRig(null), TypeError);
  assert.throws(() => createDatavizRig({ settings: 'x' }), TypeError);
  assert.throws(() => createDatavizRig({ reducedMotion: 1 }), TypeError);
  assert.throws(() => createDatavizRig({ visible: 'yes' }), TypeError);
  assert.throws(() => createDatavizRig({ speed: 'x' }), TypeError);
  assert.throws(() => createDatavizRig({ progress: 'x' }), TypeError);
  assert.throws(() => createDatavizRig({ bars: 'x' }), TypeError);
  assert.throws(() => createDatavizRig({ series: 'x' }), TypeError);
  assert.throws(() => createDatavizRig({ nodes: 'x' }), TypeError);
  assert.throws(() => createDatavizRig({ links: 'x' }), TypeError);

  const rig = createDatavizRig({
    bars: [0, 5, 10],
    series: [[1, 2, 3]],
    nodes: [{ id: 'a' }, { id: 'b' }],
    links: [{ source: 'a', target: 'b' }],
  });
  const initial = rig.snapshot();
  assert.equal(initial.tier, 'high');
  assert.equal(initial.maxMarks, 4096);
  assert.equal(initial.maxSeries, 32);
  assert.equal(initial.maxNodes, 512);
  assert.equal(initial.maxLinks, 1024);
  assert.equal(initial.resolution, 2048);
  assert.equal(initial.gap, 0.2);
  assert.equal(initial.padding, 0.1);
  assert.equal(initial.height, 0.8);
  assert.equal(initial.baseline, 0);
  assert.equal(initial.width, 0.8);
  assert.equal(initial.linkCurve, 0.5);
  assert.equal(initial.curved, true);
  assert.equal(initial.progress, 0);
  assert.equal(initial.reducedMotion, false);
  assert.equal(initial.visible, true);
  assert.equal(initial.frozen, false);
  assert.equal(initial.updates, 0);
  assert.equal(initial.bars.count, 3);
  assert.equal(initial.series.count, 1);
  assert.equal(initial.graph.linkCount, 1);
  assert.equal(initial.graph.nodes.length, 2);

  const stepped = rig.update(0.05);
  close(stepped.progress, 1 - Math.exp(-0.2));
  assert.equal(stepped.updates, 1);
  assert.equal(stepped.frozen, false);
  const more = rig.update(0.05);
  assert.ok(more.progress > stepped.progress);
  assert.equal(more.updates, 2);
  for (let index = 0; index < 200; index += 1) rig.update(0.05);
  assert.equal(rig.progress, 1);

  const hiddenRig = createDatavizRig({ speed: 8 });
  hiddenRig.update(0.05);
  const beforeHide = hiddenRig.progress;
  const beforeUpdates = hiddenRig.updates;
  const hidden = hiddenRig.update(0.05, { visible: false });
  assert.equal(hidden.visible, false);
  assert.equal(hidden.frozen, true);
  assert.equal(hidden.progress, beforeHide);
  assert.equal(hidden.updates, beforeUpdates);
  const stillHidden = hiddenRig.update(0.05, { visible: false });
  assert.equal(stillHidden.progress, beforeHide);
  const shown = hiddenRig.update(0.05, { visible: true });
  assert.ok(shown.progress > beforeHide);
  assert.equal(shown.frozen, false);

  const reducedRig = createDatavizRig({ bars: [1, 2, 3] });
  const reduced = reducedRig.update(0.05, { reducedMotion: true });
  assert.equal(reduced.reducedMotion, true);
  assert.equal(reduced.frozen, true);
  assert.equal(reduced.progress, 1);
  assert.equal(reduced.updates, 0);
  assert.equal(reduced.bars.count, 3);
  const held = reducedRig.update(0.05, { reducedMotion: true });
  assert.equal(held.progress, 1);
  assert.equal(held.updates, 0);

  const resetRig = createDatavizRig();
  resetRig.update(0.05);
  const reset = resetRig.reset();
  assert.equal(reset.progress, 0);
  assert.equal(reset.updates, 0);
  assert.equal(resetRig.state().progress, 0);
  const reducedReset = createDatavizRig({ reducedMotion: true });
  assert.equal(reducedReset.reset().progress, 1);
});

test('createDatavizRig switches tier, settings and data on update', () => {
  const rig = createDatavizRig();
  const switched = rig.setTier('low');
  assert.equal(switched.quality, 'low');
  assert.equal(rig.maxMarks, 256);
  assert.equal(rig.snapshot().maxNodes, 64);
  assert.equal(rig.setSettings({ gap: 0.5, curved: false }).gap, 0.5);
  assert.equal(rig.snapshot().curved, false);
  const updated = rig.update(0.05, {
    tier: 'medium',
    settings: { gap: 0.5, padding: 0.2, height: 0.5, curved: false },
    bars: [1, 2],
    series: [[1, 2, 3]],
    nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    links: [{ source: 'a', target: 'b' }],
  });
  assert.equal(updated.tier, 'medium');
  assert.equal(updated.maxMarks, 1024);
  assert.equal(updated.padding, 0.2);
  assert.equal(updated.height, 0.5);
  assert.equal(updated.bars.count, 2);
  assert.equal(updated.series.count, 1);
  assert.equal(updated.graph.linkCount, 1);
  assert.equal(updated.graph.nodes.length, 3);

  const snippet = rig.snippet();
  assert.equal(snippet.name, 'dataviz');
  assert.equal(snippet.tier, 'medium');
  assert.equal(snippet.gap, 0.5);
  assert.equal(snippet.padding, 0.2);
  assert.equal(snippet.height, 0.5);
  assert.ok(snippet.progress > 0);

  assert.throws(() => rig.update(-1), TypeError);
  assert.throws(() => rig.update(Number.NaN), TypeError);
  assert.throws(() => rig.update('0.1'), TypeError);
  assert.throws(() => rig.update(0.1, 'state'), TypeError);
  assert.throws(() => rig.update(0.1, { bars: 'x' }), TypeError);
  assert.throws(() => rig.update(0.1, { series: 'x' }), TypeError);
  assert.throws(() => rig.update(0.1, { nodes: 'x' }), TypeError);
  assert.throws(() => rig.update(0.1, { links: 'x' }), TypeError);
  assert.throws(() => rig.update(0.1, { settings: 'x' }), TypeError);
  assert.throws(() => rig.update(0.1, { reducedMotion: 'no' }), TypeError);
  assert.throws(() => rig.update(0.1, { visible: 1 }), TypeError);
  assert.throws(() => rig.setSettings('x'), TypeError);
  assert.throws(() => rig.snippet('x'), TypeError);

  const first = rig.snapshot();
  first.bars.bars[0].value = 99;
  assert.notEqual(rig.snapshot().bars.bars[0].value, 99);
});

test('datavizSnippet returns tier defines, uniforms and a pinned MIT shader hash', () => {
  assert.throws(() => datavizSnippet(null), TypeError);
  assert.throws(() => datavizSnippet([]), TypeError);
  assert.throws(() => datavizSnippet({ gap: '0.2' }), TypeError);
  assert.throws(() => datavizSnippet({ curved: 1 }), TypeError);
  assert.throws(() => datavizSnippet({ reducedMotion: 'no' }), TypeError);
  assert.throws(() => datavizSnippet({ progress: '0.5' }), TypeError);

  const snippet = datavizSnippet();
  assert.equal(snippet.name, 'dataviz');
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.enabled, true);
  assert.equal(snippet.fragment, DATAVIZ_GLSL);
  assert.equal(snippet.sha256, DATAVIZ_GLSL_SHA256);
  assert.equal(snippet.maxMarks, 4096);
  assert.equal(snippet.maxSeries, 32);
  assert.equal(snippet.maxNodes, 512);
  assert.equal(snippet.maxLinks, 1024);
  assert.equal(snippet.resolution, 2048);
  assert.equal(snippet.gap, 0.2);
  assert.equal(snippet.padding, 0.1);
  assert.equal(snippet.height, 0.8);
  assert.equal(snippet.baseline, 0);
  assert.equal(snippet.width, 0.8);
  assert.equal(snippet.linkCurve, 0.5);
  assert.equal(snippet.curved, true);
  assert.equal(snippet.reducedMotion, false);
  assert.equal(snippet.progress, 0);
  assert.deepEqual(snippet.defines, {
    DATAVIZ_MAX_MARKS: 4096,
    DATAVIZ_MAX_SERIES: 32,
    DATAVIZ_MAX_NODES: 512,
    DATAVIZ_MAX_LINKS: 1024,
    DATAVIZ_RESOLUTION: 2048,
    DATAVIZ_GAP: 0.2,
    DATAVIZ_PADDING: 0.1,
    DATAVIZ_HEIGHT: 0.8,
    DATAVIZ_BASELINE: 0,
    DATAVIZ_WIDTH: 0.8,
    DATAVIZ_LINK_CURVE: 0.5,
  });
  assert.equal(snippet.uniforms.uProgress.value, 0);
  assert.equal(snippet.uniforms.uGap.value, 0.2);
  assert.equal(snippet.uniforms.uPadding.value, 0.1);
  assert.equal(snippet.uniforms.uHeight.value, 0.8);
  assert.equal(snippet.uniforms.uBaseline.value, 0);
  assert.equal(snippet.uniforms.uWidth.value, 0.8);
  assert.equal(snippet.uniforms.uLinkCurve.value, 0.5);
  assert.equal(snippet.uniforms.uReducedMotion.value, 0);

  const low = datavizSnippet({
    tier: 'low',
    gap: 0.5,
    padding: 0.2,
    height: 0.5,
    baseline: 0.25,
    width: 0.6,
    linkCurve: 0.3,
    reducedMotion: true,
    progress: 0.75,
  });
  assert.equal(low.tier, 'low');
  assert.equal(low.maxMarks, 256);
  assert.equal(low.maxSeries, 8);
  assert.equal(low.maxNodes, 64);
  assert.equal(low.maxLinks, 128);
  assert.equal(low.resolution, 512);
  assert.equal(low.defines.DATAVIZ_MAX_MARKS, 256);
  assert.equal(low.defines.DATAVIZ_GAP, 0.5);
  assert.equal(low.defines.DATAVIZ_PADDING, 0.2);
  assert.equal(low.defines.DATAVIZ_HEIGHT, 0.5);
  assert.equal(low.defines.DATAVIZ_BASELINE, 0.25);
  assert.equal(low.defines.DATAVIZ_WIDTH, 0.6);
  assert.equal(low.defines.DATAVIZ_LINK_CURVE, 0.3);
  assert.equal(low.uniforms.uProgress.value, 0.75);
  assert.equal(low.uniforms.uReducedMotion.value, 1);
  assert.equal(low.reducedMotion, true);
  assert.equal(low.progress, 0.75);

  const updated = datavizSnippet();
  updated.update(0.016, {
    gap: 5,
    padding: 5,
    height: 5,
    baseline: 5,
    width: 5,
    linkCurve: 5,
    progress: 5,
    reducedMotion: true,
  });
  assert.equal(updated.uniforms.uGap.value, 0.9);
  assert.equal(updated.uniforms.uPadding.value, 0.4);
  assert.equal(updated.uniforms.uHeight.value, 1);
  assert.equal(updated.uniforms.uBaseline.value, 1);
  assert.equal(updated.uniforms.uWidth.value, 1);
  assert.equal(updated.uniforms.uLinkCurve.value, 1);
  assert.equal(updated.uniforms.uProgress.value, 1);
  assert.equal(updated.uniforms.uReducedMotion.value, 1);
  updated.update(0.016, { gap: -1, padding: -1, height: 0, baseline: -1, width: 0, linkCurve: -1, progress: -1, reducedMotion: false });
  assert.equal(updated.uniforms.uGap.value, 0);
  assert.equal(updated.uniforms.uPadding.value, 0);
  assert.equal(updated.uniforms.uHeight.value, 0.05);
  assert.equal(updated.uniforms.uBaseline.value, 0);
  assert.equal(updated.uniforms.uWidth.value, 0.05);
  assert.equal(updated.uniforms.uLinkCurve.value, 0);
  assert.equal(updated.uniforms.uProgress.value, 0);
  assert.equal(updated.uniforms.uReducedMotion.value, 0);
  updated.update(0.016, null);
  assert.throws(() => updated.update(-1, {}), TypeError);
  assert.throws(() => updated.update(Number.NaN, {}), TypeError);
  assert.throws(() => updated.update('0', {}), TypeError);
  assert.throws(() => updated.update(0, 'args'), TypeError);
  assert.throws(() => updated.update(0, []), TypeError);
  assert.throws(() => updated.update(0, { gap: '0.2' }), TypeError);
  assert.throws(() => updated.update(0, { padding: null }), TypeError);
  assert.throws(() => updated.update(0, { height: '0.5' }), TypeError);
  assert.throws(() => updated.update(0, { baseline: '0.1' }), TypeError);
  assert.throws(() => updated.update(0, { width: '0.5' }), TypeError);
  assert.throws(() => updated.update(0, { linkCurve: '0.5' }), TypeError);
  assert.throws(() => updated.update(0, { progress: '0.5' }), TypeError);
  assert.throws(() => updated.update(0, { reducedMotion: 'no' }), TypeError);
});

test('the dataviz snippet is MIT-marked and hash-pinned', () => {
  assert.match(DATAVIZ_GLSL, /^\/\/ Proscenium dataviz helper - MIT License/);
  assert.match(DATAVIZ_GLSL, /precision highp float;/);
  assert.match(DATAVIZ_GLSL, /DATAVIZ_MAX_MARKS/);
  assert.equal(hashOf(DATAVIZ_GLSL), DATAVIZ_GLSL_SHA256);
  assert.match(DATAVIZ_GLSL_SHA256, /^[0-9a-f]{64}$/);
  assert.equal(datavizSnippet().sha256, hashOf(datavizSnippet().fragment));
});

test('the dataviz module exports the documented helpers and imports no three', async () => {
  const namespace = await import('../src/dataviz/index.js');
  for (const name of [
    'resolveDatavizTier',
    'datavizSettings',
    'barMarks',
    'seriesMarks',
    'nodeLinkMarks',
    'createDatavizRig',
    'datavizSnippet',
  ]) {
    assert.equal(typeof namespace[name], 'function', `${name} is exported`);
  }
  assert.equal(typeof namespace.DATAVIZ_GLSL, 'string');
  assert.equal(typeof namespace.DATAVIZ_GLSL_SHA256, 'string');
  const source = readFileSync(new URL('../src/dataviz/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(?\s*['"]three['"]/);
  assert.doesNotMatch(source, /new\s+THREE\./);
  assert.doesNotMatch(source, /\bnew\s+(Scene|Mesh|Material|WebGLRenderer)\b/);
  assert.doesNotMatch(source, /addEventListener|removeEventListener/);
});

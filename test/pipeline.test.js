import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import * as pipelineModule from '../src/pipeline/index.js';
import {
  createPipeline,
  drawQueue,
  materialDedupe,
  pipelineSettings,
  programKey,
  resolvePipelineTier,
} from '../src/pipeline/index.js';

const source = () => readFileSync(new URL('../src/pipeline/index.js', import.meta.url), 'utf8');

test('resolvePipelineTier maps tiers to draw-call, program and instance budgets', () => {
  assert.deepEqual(resolvePipelineTier(), {
    quality: 'high', maxDrawCalls: 900, maxPrograms: 64, maxInstances: 1024,
  });
  assert.deepEqual(resolvePipelineTier('medium'), {
    quality: 'medium', maxDrawCalls: 400, maxPrograms: 32, maxInstances: 512,
  });
  assert.deepEqual(resolvePipelineTier('low'), {
    quality: 'low', maxDrawCalls: 120, maxPrograms: 8, maxInstances: 128,
  });
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.deepEqual(resolvePipelineTier(tier), {
      quality: 'low', maxDrawCalls: 120, maxPrograms: 8, maxInstances: 128,
    });
  }
  assert.equal(resolvePipelineTier({ quality: 'medium' }).maxDrawCalls, 400);
  assert.equal(resolvePipelineTier({ tier: 'low' }).maxInstances, 128);
  assert.equal(resolvePipelineTier('unknown').quality, 'high');
  assert.equal(resolvePipelineTier(null).quality, 'high');
  assert.notEqual(resolvePipelineTier('high'), resolvePipelineTier('high'));
});

test('pipelineSettings validates and clamps the budgets under the tier caps', () => {
  assert.deepEqual(pipelineSettings(), {
    maxDrawCalls: 900,
    maxPrograms: 64,
    maxBatches: 64,
    maxInstances: 1024,
    depthTest: true,
    depthWrite: true,
    blend: 'opaque',
    reducedMotion: false,
    tier: 'high',
  });
  assert.equal(pipelineSettings({ tier: 'low' }).maxDrawCalls, 120);
  assert.equal(pipelineSettings({ tier: 'low' }).maxInstances, 128);
  assert.equal(pipelineSettings({ maxDrawCalls: 5000 }).maxDrawCalls, 900);
  assert.equal(pipelineSettings({ maxDrawCalls: 10, tier: 'low' }).maxDrawCalls, 10);
  assert.equal(pipelineSettings({ maxPrograms: 999, tier: 'medium' }).maxPrograms, 32);
  assert.equal(pipelineSettings({ maxInstances: 9999, tier: 'low' }).maxInstances, 128);
  assert.equal(pipelineSettings({ maxBatches: 999 }).maxBatches, 64);
  assert.equal(pipelineSettings({ maxPrograms: 4 }).maxBatches, 4);
  assert.equal(pipelineSettings({ maxPrograms: 8, maxBatches: 2 }).maxBatches, 2);
  assert.equal(pipelineSettings({ maxBatches: 2, tier: 'low' }).maxBatches, 2);

  for (const blend of ['opaque', 'alpha', 'additive', 'multiply', 'premultiplied']) {
    assert.equal(pipelineSettings({ blend }).blend, blend);
  }
  assert.equal(pipelineSettings({ depthTest: false }).depthTest, false);
  assert.equal(pipelineSettings({ depthWrite: false }).depthWrite, false);
  assert.equal(pipelineSettings({ reducedMotion: true }).reducedMotion, true);
  assert.deepEqual(pipelineSettings(pipelineSettings()), pipelineSettings());

  for (const bad of [
    null,
    [],
    'settings',
    { maxDrawCalls: 'many' },
    { maxDrawCalls: 0 },
    { maxPrograms: 'many' },
    { maxPrograms: 0 },
    { maxBatches: 'many' },
    { maxBatches: 0 },
    { maxInstances: 'many' },
    { maxInstances: 1.5 },
    { depthTest: 'yes' },
    { depthWrite: 1 },
    { blend: 'screen' },
    { blend: 4 },
    { reducedMotion: 'yes' },
  ]) {
    assert.throws(() => pipelineSettings(bad), TypeError);
  }
});

test('the pipeline module keys programs and batches draws', () => {
  const base = { source: 'void main(){}', defines: { USE_FOG: true, STEPS: 4 }, blend: 'opaque' };
  assert.equal(programKey(base), programKey(base));
  assert.equal(programKey(base), programKey({ ...base, defines: { STEPS: 4, USE_FOG: true } }));
  assert.equal(programKey({ source: 'x' }), programKey({ source: 'x', defines: {}, blend: 'opaque' }));
  assert.match(programKey(base), /^pk:\d+:[0-9a-f]{8}:[0-9a-f]{8}:opaque$/);

  assert.notEqual(programKey(base), programKey({ ...base, source: 'void main(){ }' }));
  assert.notEqual(programKey(base), programKey({ ...base, defines: { ...base.defines, STEPS: 5 } }));
  assert.notEqual(programKey(base), programKey({ ...base, defines: {} }));
  assert.notEqual(programKey(base), programKey({ ...base, blend: 'alpha' }));

  for (const bad of [
    undefined,
    null,
    'program',
    [],
    { source: '' },
    { source: '   ' },
    { source: 4 },
    { source: 'x', defines: null },
    { source: 'x', defines: [] },
    { source: 'x', defines: { A: null } },
    { source: 'x', defines: { A: () => 1 } },
    { source: 'x', blend: 'screen' },
    { source: 'x', blend: false },
  ]) {
    assert.throws(() => programKey(bad), TypeError);
  }
});

test('materialDedupe keeps the first row per program key and counts the duplicates it folded', () => {
  const rows = [
    { name: 'stone', source: 's1', defines: { LOD: 1 }, blend: 'opaque' },
    { name: 'glass', source: 's2', defines: {}, blend: 'alpha' },
    { name: 'stone-copy', source: 's1', defines: { LOD: 1 }, blend: 'opaque' },
    { name: 'stone-lod', source: 's1', defines: { LOD: 2 }, blend: 'opaque' },
  ];
  const dedupe = materialDedupe(rows);
  assert.equal(dedupe.count, 3);
  assert.equal(dedupe.folded, 1);
  assert.deepEqual(dedupe.rows.map((row) => row.name), ['stone', 'glass', 'stone-lod']);
  assert.equal(dedupe.rows[0].key, programKey(rows[0]));
  assert.equal(dedupe.rows[0].blend, 'opaque');
  assert.equal(dedupe.rows[0].duplicates, 1);
  assert.equal(dedupe.rows[1].duplicates, 0);
  assert.equal(dedupe.rows[2].key, programKey(rows[3]));
  assert.notEqual(dedupe.rows[0].key, dedupe.rows[2].key);
  assert.equal(rows[0].key, undefined, 'the input rows are not mutated');
  assert.deepEqual(materialDedupe([]), { rows: [], folded: 0, count: 0 });

  for (const bad of [
    undefined,
    null,
    'rows',
    [null],
    [{ source: 's' }],
    [{ name: 'x' }],
    [{ name: '', source: 's' }],
  ]) {
    assert.throws(() => materialDedupe(bad), TypeError);
  }
});

test('drawQueue keeps one instanced batch per program key under the instance cap', () => {
  const items = [
    { name: 'wood', source: 'a', blend: 'opaque', instances: 2 },
    { name: 'stone', source: 'b', blend: 'opaque', instances: 1 },
    { name: 'wood-copy', source: 'a', blend: 'opaque', instances: 3 },
  ];
  const queue = drawQueue(items, { maxInstances: 4 });
  assert.equal(queue.batches.length, 2);
  assert.equal(queue.static, false);
  assert.equal(queue.tier, 'high');
  assert.equal(queue.batches[0].key, programKey(items[0]));
  assert.equal(queue.batches[1].key, programKey(items[1]));
  assert.equal(queue.batches[0].draws, 2);
  assert.deepEqual(queue.batches[0].materials, ['wood', 'wood-copy']);
  assert.equal(queue.batches[0].capacity, 4);
  assert.equal(queue.batches[0].instances, 4);
  assert.equal(queue.batches[0].overflow, 1);
  assert.equal(queue.batches[1].instances, 1);
  assert.equal(queue.draws, 3);
  assert.equal(queue.instances, 5);
  assert.equal(queue.overflow, 1);
  assert.equal(queue.programs, 2);
  assert.equal(queue.dropped, 0);
  assert.equal(queue.withinBudget, false);

  const capped = drawQueue([items[0], items[2], items[1]], { maxDrawCalls: 2 });
  assert.equal(capped.draws, 2);
  assert.equal(capped.dropped, 1);
  assert.equal(capped.batches.length, 1);
  assert.equal(capped.batches[0].draws, 2);

  const limited = drawQueue(
    [{ name: 'a', source: 'a' }, { name: 'b', source: 'b' }],
    { maxBatches: 1 },
  );
  assert.equal(limited.batches.length, 1);
  assert.equal(limited.dropped, 1);
  assert.equal(limited.withinBudget, false);

  const blendSplit = drawQueue([
    { name: 'a', source: 'a', blend: 'opaque' },
    { name: 'b', source: 'a', blend: 'alpha' },
  ]);
  assert.equal(blendSplit.batches.length, 2, 'a blend difference splits the batch too');

  const still = drawQueue(items, { reducedMotion: true, maxInstances: 4 });
  assert.equal(still.static, true);
  assert.equal(still.batches.length, 1);
  assert.equal(still.batches[0].key, 'static');
  assert.equal(still.batches[0].static, true);
  assert.deepEqual(still.batches[0].materials, ['wood', 'stone', 'wood-copy']);
  assert.equal(still.batches[0].draws, 3);
  assert.equal(still.batches[0].instances, 4);
  assert.equal(still.batches[0].overflow, 2);
  assert.equal(still.programs, 1);
  assert.deepEqual(drawQueue([]), {
    tier: 'high',
    static: false,
    batches: [],
    draws: 0,
    instances: 0,
    overflow: 0,
    dropped: 0,
    programs: 0,
    withinBudget: true,
  });

  for (const bad of [
    [null],
    [{ source: 'a' }],
    [{ name: 'a' }],
    [{ name: '', source: 'a' }],
    [{ name: 'a', source: 'a', instances: 0 }],
    [{ name: 'a', source: 'a', instances: 1.5 }],
    [{ name: 'a', source: 'a', blend: 'screen' }],
  ]) {
    assert.throws(() => drawQueue(bad), TypeError);
  }
  assert.throws(() => drawQueue(), TypeError);
  assert.throws(() => drawQueue('items'), TypeError);
  assert.throws(() => drawQueue(items, null), TypeError);
});

test('createPipeline caches programs, dedupes materials and flushes batches', () => {
  const pipeline = createPipeline({ maxDrawCalls: 8, maxInstances: 4 });
  const woodProgram = { source: 'a', defines: { LOD: 1 }, blend: 'opaque' };
  const first = pipeline.program(woodProgram);
  assert.equal(first.key, programKey(woodProgram));
  assert.equal(first.blend, 'opaque');
  assert.equal(first.uses, 1);
  const second = pipeline.program({ ...woodProgram, defines: { LOD: 1 } });
  assert.equal(second.key, first.key);
  assert.equal(second.uses, 2);

  const stone = pipeline.material('stone', { source: 'b', blend: 'opaque' });
  assert.deepEqual(stone, {
    name: 'stone', key: programKey({ source: 'b' }), blend: 'opaque', duplicate: false,
  });
  const wood = pipeline.material('wood', { source: 'c' });
  assert.equal(wood.duplicate, false);
  assert.equal(pipeline.material('stone', { source: 'b' }).duplicate, true);
  assert.equal(pipeline.snapshot().folded, 1);
  assert.equal(pipeline.snapshot().materials, 2);
  assert.equal(pipeline.snapshot().programs, 3);

  pipeline.enqueue('wood', 2);
  pipeline.enqueue('stone');
  pipeline.enqueue('wood', 3);
  assert.equal(pipeline.snapshot().pending, 3);
  const batches = pipeline.flush();
  assert.equal(batches.length, 2);
  assert.equal(batches[0].materials[0], 'wood');
  assert.equal(batches[0].draws, 2);
  assert.equal(batches[0].instances, 4);
  assert.equal(batches[0].overflow, 1);
  assert.equal(pipeline.batches().length, 2);
  assert.equal(pipeline.snapshot().pending, 0);
  assert.equal(pipeline.snapshot().draws, 3);
  assert.equal(pipeline.snapshot().instances, 5);
  assert.equal(pipeline.snapshot().dropped, 0);

  const copy = pipeline.batches();
  copy[0].materials.push('nope');
  assert.deepEqual(pipeline.batches()[0].materials, ['wood']);

  const low = pipeline.setTier('low');
  assert.equal(low.tier.quality, 'low');
  assert.equal(low.settings.maxDrawCalls, 8);
  assert.equal(low.settings.maxInstances, 4);
  for (let i = 0; i < 9; i += 1) pipeline.enqueue('stone');
  const capped = pipeline.flush();
  assert.equal(capped.length, 1);
  assert.equal(capped[0].draws, 8);
  assert.equal(pipeline.snapshot().dropped, 1);

  const raised = pipeline.setSettings({ maxInstances: 8, blend: 'alpha' });
  assert.equal(raised.settings.maxInstances, 8);
  assert.equal(raised.settings.blend, 'alpha');
  assert.equal(raised.tier.quality, 'low');

  const still = createPipeline({ reducedMotion: true });
  still.material('a', { source: 'a' });
  still.material('b', { source: 'b' });
  still.enqueue('a', 2);
  still.enqueue('b');
  const staticBatches = still.flush();
  assert.equal(staticBatches.length, 1);
  assert.equal(staticBatches[0].static, true);
  assert.deepEqual(staticBatches[0].materials, ['a', 'b']);
  assert.equal(still.snapshot().static, true);

  assert.throws(() => pipeline.material('stone', { source: 'other' }), TypeError);
  assert.throws(() => pipeline.material('', { source: 'x' }), TypeError);
  assert.throws(() => pipeline.program(null), TypeError);
  assert.throws(() => pipeline.enqueue('missing'), TypeError);
  assert.throws(() => pipeline.enqueue('stone', 0), TypeError);
  assert.throws(() => pipeline.setTier(42), TypeError);
  assert.throws(() => pipeline.setSettings(null), TypeError);

  const disposed = pipeline.dispose();
  assert.equal(disposed.state, 'disposed');
  assert.equal(disposed.programs, 0);
  assert.equal(disposed.materials, 0);
  assert.equal(disposed.pending, 0);
  assert.deepEqual(disposed.batches, []);
  assert.equal(pipeline.dispose().state, 'disposed');
  assert.equal(pipeline.program({ source: 'x' }).state, 'disposed');
  assert.equal(pipeline.material('x', { source: 'x' }).state, 'disposed');
  assert.equal(pipeline.enqueue('x').state, 'disposed');
  assert.deepEqual(pipeline.flush(), []);
  assert.deepEqual(pipeline.batches(), []);
  assert.equal(pipeline.setTier('high').state, 'disposed');
  assert.equal(pipeline.setSettings({ maxDrawCalls: 1 }).state, 'disposed');
});

test('the pipeline helpers stay off the default import and reach no three or DOM', () => {
  const names = [
    'resolvePipelineTier',
    'pipelineSettings',
    'programKey',
    'materialDedupe',
    'drawQueue',
    'createPipeline',
  ];
  for (const name of names) {
    assert.equal(typeof pipelineModule[name], 'function', `${name} is exported`);
    assert.equal(Object.hasOwn(defaultEntry, name), false, `${name} stays off the default import`);
  }
  assert.equal('default' in pipelineModule, false);

  const text = source();
  assert.doesNotMatch(text, /from ['"]three['"]/);
  assert.doesNotMatch(text, /\b(document|window)\b|addEventListener|querySelector|getContext/);
  assert.doesNotMatch(text, /require\(/);
});

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import {
  contentHash,
  createPacker,
  packAtlas,
  packerAudit,
  packerManifest,
  packerSettings,
  resolvePackerTier,
} from '../src/packer/index.js';

const source = () => readFileSync(new URL('../src/packer/index.js', import.meta.url), 'utf8');

test('resolvePackerTier maps tiers to page, asset and byte budgets', () => {
  assert.deepEqual(resolvePackerTier(), {
    quality: 'high',
    maxPages: 4,
    maxPageSize: 4096,
    maxAssets: 128,
    maxAtlasBytes: 16 * 1024 * 1024,
  });
  assert.deepEqual(resolvePackerTier('medium'), {
    quality: 'medium',
    maxPages: 2,
    maxPageSize: 2048,
    maxAssets: 64,
    maxAtlasBytes: 8 * 1024 * 1024,
  });
  assert.deepEqual(resolvePackerTier('low'), {
    quality: 'low',
    maxPages: 1,
    maxPageSize: 1024,
    maxAssets: 32,
    maxAtlasBytes: 2 * 1024 * 1024,
  });
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolvePackerTier(tier).quality, 'low');
    assert.equal(resolvePackerTier(tier).maxAssets, 32);
  }
  assert.equal(resolvePackerTier({ quality: 'medium' }).maxPages, 2);
  assert.equal(resolvePackerTier({ tier: 'low' }).maxPageSize, 1024);
  assert.equal(resolvePackerTier('unknown').quality, 'high');
  assert.equal(resolvePackerTier(null).quality, 'high');
  assert.notEqual(resolvePackerTier('high'), resolvePackerTier('high'));
});

test('packerSettings validates and clamps the packer descriptor', () => {
  assert.deepEqual(packerSettings(), {
    padding: 2,
    bleed: 1,
    powerOfTwo: true,
    rotate: false,
    maxPageSize: 4096,
    maxPages: 4,
    maxAssets: 128,
    maxAtlasBytes: 16 * 1024 * 1024,
    reducedMotion: false,
    tier: 'high',
  });
  const low = packerSettings({
    tier: 'low',
    padding: 99,
    bleed: 99,
    powerOfTwo: false,
    rotate: true,
    maxPageSize: 99999,
    maxPages: 99,
    maxAssets: 9999,
    maxAtlasBytes: 1e12,
    reducedMotion: true,
  });
  assert.deepEqual(low, {
    padding: 16,
    bleed: 8,
    powerOfTwo: false,
    rotate: true,
    maxPageSize: 1024,
    maxPages: 1,
    maxAssets: 32,
    maxAtlasBytes: 2 * 1024 * 1024,
    reducedMotion: true,
    tier: 'low',
  });
  assert.equal(packerSettings({ maxAtlasBytes: 1 }).maxAtlasBytes, 1024);
  assert.equal(packerSettings({ maxPageSize: 1 }).maxPageSize, 64);
  assert.equal(packerSettings({ tier: 'static' }).tier, 'low');
  for (const bad of [
    { padding: 'x' },
    { bleed: 'x' },
    { powerOfTwo: 'yes' },
    { rotate: 1 },
    { reducedMotion: 'yes' },
  ]) {
    assert.throws(() => packerSettings(bad), TypeError);
  }
});

test('contentHash is a deterministic FNV-1a fingerprint over strings and bytes', () => {
  assert.equal(contentHash('a'), 'e40c292c');
  assert.equal(contentHash('foobar'), 'bf9cf968');
  assert.equal(contentHash('proscenium'), contentHash('proscenium'));
  assert.equal(contentHash(new TextEncoder().encode('proscenium')), contentHash('proscenium'));
  assert.equal(contentHash(new Uint8Array([])), '811c9dc5');
  assert.notEqual(contentHash('proscenium'), contentHash('proscenium!'));
  for (const bad of [null, undefined, 42, {}, ['a']]) {
    assert.throws(() => contentHash(bad), TypeError);
  }
});

test('packAtlas shelf-packs items with padding, bleed and power-of-two pages', () => {
  const empty = packAtlas([]);
  assert.deepEqual(empty.pages, []);
  assert.equal(empty.pagesUsed, 0);
  assert.equal(empty.placed, 0);
  assert.equal(empty.bytes, 0);
  assert.equal(empty.withinByteBudget, true);
  assert.equal(empty.allowed, true);
  assert.equal(empty.static, false);

  const single = packAtlas([{ id: 'tile', width: 2, height: 3 }], { padding: 2, bleed: 1 });
  assert.equal(single.pages.length, 1);
  assert.equal(single.pages[0].width, 4096);
  assert.equal(single.pages[0].height, 8);
  assert.equal(single.pages[0].bytes, 4096 * 8 * 4);
  assert.deepEqual(single.pages[0].placements, [
    { id: 'tile', x: 1, y: 1, w: 2, h: 3, rotated: false },
  ]);
  assert.equal(single.bytes, 4096 * 8 * 4);
  assert.equal(single.placed, 1);
  assert.equal(single.withinByteBudget, true);
  assert.equal(single.allowed, true);

  const tight = packAtlas([{ id: 'tile', width: 2, height: 3 }], {
    padding: 0, bleed: 0, powerOfTwo: false, maxPageSize: 64,
  });
  assert.equal(tight.pages[0].width, 64);
  assert.equal(tight.pages[0].height, 3);
  assert.deepEqual(tight.pages[0].placements, [
    { id: 'tile', x: 0, y: 0, w: 2, h: 3, rotated: false },
  ]);
  assert.equal(tight.bytes, 64 * 3 * 4);

  const rotated = packAtlas([{ id: 'tall', width: 2, height: 8 }], { rotate: true });
  assert.deepEqual(rotated.pages[0].placements, [
    { id: 'tall', x: 1, y: 1, w: 8, h: 2, rotated: true },
  ]);
  const unrotated = packAtlas([{ id: 'tall', width: 2, height: 8 }]);
  assert.equal(unrotated.pages[0].placements[0].rotated, false);
  assert.equal(unrotated.pages[0].placements[0].w, 2);
});

test('packAtlas wraps shelves, orders deterministically and reports unplaced items', () => {
  const items = [
    { id: 'a', width: 40, height: 10 },
    { id: 'b', width: 40, height: 10 },
    { id: 'c', width: 10, height: 10 },
  ];
  const opts = { maxPageSize: 64, padding: 0, bleed: 0 };
  const shelf = packAtlas(items, opts);
  assert.equal(shelf.pages.length, 1);
  assert.deepEqual(shelf.pages[0].placements, [
    { id: 'a', x: 0, y: 0, w: 40, h: 10, rotated: false },
    { id: 'b', x: 0, y: 10, w: 40, h: 10, rotated: false },
    { id: 'c', x: 40, y: 10, w: 10, h: 10, rotated: false },
  ]);
  assert.equal(shelf.pages[0].height, 32);
  assert.deepEqual(packAtlas([...items].reverse(), opts), shelf);

  const limited = packAtlas([
    { id: 'a', width: 40, height: 40 },
    { id: 'b', width: 40, height: 40 },
    { id: 'c', width: 40, height: 40 },
  ], { tier: 'low', maxPageSize: 64, padding: 0, bleed: 0 });
  assert.equal(limited.pagesUsed, 1);
  assert.equal(limited.placed, 1);
  assert.deepEqual(limited.unplaced, [
    { id: 'b', reason: 'pages' },
    { id: 'c', reason: 'pages' },
  ]);
  assert.equal(limited.allowed, false);

  const oversize = packAtlas([{ id: 'big', width: 100, height: 10 }], {
    tier: 'low', maxPageSize: 64, padding: 0, bleed: 0,
  });
  assert.deepEqual(oversize.unplaced, [{ id: 'big', reason: 'oversize' }]);
  assert.equal(oversize.placed, 0);
  assert.equal(oversize.allowed, false);

  const many = Array.from({ length: 40 }, (_, index) => ({
    id: `t${String(index).padStart(2, '0')}`, width: 4, height: 4,
  }));
  const capped = packAtlas(many, { tier: 'low' });
  assert.equal(capped.placed, 32);
  assert.equal(capped.overflow, 8);
  assert.equal(capped.pages[0].placements.length, 32);

  const tightBytes = packAtlas([{ id: 'one', width: 1, height: 1 }], {
    tier: 'low', padding: 0, bleed: 0, powerOfTwo: false, maxAtlasBytes: 1024,
  });
  assert.equal(tightBytes.bytes, 1024 * 4);
  assert.equal(tightBytes.withinByteBudget, false);
  assert.equal(tightBytes.allowed, false);

  const still = packAtlas(items, { ...opts, reducedMotion: true });
  assert.equal(still.static, true);
  assert.deepEqual(still.pages[0].placements, shelf.pages[0].placements);

  for (const bad of [
    null,
    'items',
    [{ id: 'x', width: 0, height: 1 }],
    [{ id: 'x', width: 1.5, height: 1 }],
    [{ id: 'x', width: '1', height: 1 }],
    [{ width: 1, height: 1 }],
    [{ id: 'x', width: 1, height: 1 }, { id: 'x', width: 2, height: 2 }],
  ]) {
    assert.throws(() => packAtlas(bad), TypeError);
  }
});

test('packerManifest emits deterministic content-hash rows and atlas coordinates', () => {
  const items = [
    { id: 'hero', path: 'img/hero.jpg', width: 8, height: 4, data: 'hero-bytes' },
    { id: 'b', path: 'img/b.jpg', width: 4, height: 4, bytes: 100 },
    { id: 'a', path: 'img/a.jpg', width: 4, height: 4, hash: 'ABCD1234' },
  ];
  const m = packerManifest(items, { maxPageSize: 64, padding: 0, bleed: 0 });
  assert.deepEqual(m.rows.map((row) => row.path), ['img/a.jpg', 'img/b.jpg', 'img/hero.jpg']);
  const [a, b, hero] = m.rows;
  assert.equal(a.hash, 'abcd1234');
  assert.equal(a.bytes, 0);
  assert.equal(a.placed, true);
  assert.equal(a.atlas.page, 0);
  assert.equal(b.bytes, 100);
  assert.equal(b.placed, true);
  assert.equal(hero.bytes, 10);
  assert.equal(hero.hash, contentHash('hero-bytes'));
  assert.equal(hero.placed, true);
  assert.equal(m.placed, 3);
  assert.equal(m.pages.length, 1);
  assert.deepEqual(m.pages.map((page) => page.index), [0]);
  assert.equal(m.bytes, 110);
  assert.equal(m.withinByteBudget, true);
  assert.equal(m.overflow, 0);
  assert.equal(m.static, false);
  assert.equal(m.tier, 'high');

  const changed = packerManifest([{ ...items[0], data: 'other-bytes' }], { maxPageSize: 64 });
  assert.notEqual(changed.rows[0].hash, hero.hash);
  assert.equal(packerManifest(items, { maxPageSize: 64, padding: 0, bleed: 0 }).rows[0].hash, a.hash);

  const limited = packerManifest([
    { id: 'a', width: 40, height: 40 },
    { id: 'b', width: 40, height: 40 },
    { id: 'c', width: 40, height: 40 },
  ], { tier: 'low', maxPageSize: 64, padding: 0, bleed: 0 });
  assert.equal(limited.placed, 1);
  assert.equal(limited.unplaced.length, 2);
  const unplacedRows = limited.rows.filter((row) => !row.placed);
  assert.deepEqual(unplacedRows.map((row) => row.path), ['b', 'c']);
  assert.ok(unplacedRows.every((row) => row.atlas === null && row.reason === 'pages'));

  const still = packerManifest(items, { reducedMotion: true });
  assert.equal(still.static, true);

  for (const bad of [
    null,
    [{ id: 'x', width: 1, height: 1, hash: 'zz' }],
    [{ id: 'x', width: 1, height: 1, hash: '12' }],
    [{ id: 'x', width: 1, height: 1, data: 42 }],
    [{ id: 'x', width: 1, height: 1, bytes: 'many' }],
    [{ id: 'x', width: 1, height: 1 }, { id: 'x', width: 2, height: 2 }],
  ]) {
    assert.throws(() => packerManifest(bad), TypeError);
  }
});

test('packerAudit reports orphans, unlisted paths, unplaced rows and budgets', () => {
  const items = [
    { id: 'a', path: 'a.png', width: 2, height: 2, data: 'A' },
    { id: 'b', path: 'b.png', width: 2, height: 2, data: 'B' },
  ];
  const m = packerManifest(items, { padding: 0, bleed: 0 });
  const clean = packerAudit(m, ['a.png', 'b.png']);
  assert.deepEqual(clean, {
    orphans: [],
    unlisted: [],
    unplaced: [],
    bytes: 2,
    maxBytes: 16 * 1024 * 1024,
    withinByteBudget: true,
    violations: [],
    allowed: true,
    static: false,
    tier: 'high',
  });
  assert.equal(packerAudit(m.rows, ['a.png', 'b.png']).allowed, true);

  const missing = packerAudit(m, ['a.png', 'gone.png']);
  assert.deepEqual(missing.orphans, ['b.png']);
  assert.deepEqual(missing.unlisted, ['gone.png']);
  assert.deepEqual(missing.violations, [
    { path: 'b.png', reason: 'orphan' },
    { path: 'gone.png', reason: 'unlisted' },
  ]);
  assert.equal(missing.allowed, false);

  const limited = packerManifest([
    { id: 'a', width: 40, height: 40 },
    { id: 'b', width: 40, height: 40 },
    { id: 'c', width: 40, height: 40 },
  ], { tier: 'low', maxPageSize: 64, padding: 0, bleed: 0 });
  const unplaced = packerAudit(limited, ['a', 'b', 'c']);
  assert.deepEqual(unplaced.unplaced, ['b', 'c']);
  assert.deepEqual(unplaced.violations, [
    { path: 'b', reason: 'unplaced' },
    { path: 'c', reason: 'unplaced' },
  ]);
  assert.equal(unplaced.allowed, false);

  const big = packerManifest([
    { id: 'a', path: 'a.png', width: 2, height: 2, bytes: 2000 },
    { id: 'b', path: 'b.png', width: 2, height: 2, bytes: 2000 },
  ]);
  const overBudget = packerAudit(big, ['a.png', 'b.png'], { tier: 'low', maxAtlasBytes: 1024 });
  assert.equal(overBudget.withinByteBudget, false);
  assert.equal(overBudget.bytes, 4000);
  assert.equal(overBudget.maxBytes, 1024);
  assert.deepEqual(overBudget.violations, [{ path: '*', reason: 'budget' }]);
  assert.equal(overBudget.allowed, false);
  assert.equal(packerAudit(m, ['a.png', 'b.png'], { reducedMotion: true }).static, true);

  assert.throws(() => packerAudit(null, []), TypeError);
  assert.throws(() => packerAudit(m, 'a.png'), TypeError);
  assert.throws(() => packerAudit(m, [42]), TypeError);
  assert.throws(() => packerAudit([{ path: 'a.png', hash: 'nope' }], []), TypeError);
});

test('createPacker tracks entries, packs, manifests, audits, switches tier and settings and disposes', () => {
  const p = createPacker({ tier: 'medium', padding: 0, bleed: 0, maxPageSize: 64, powerOfTwo: false });
  p.add({ id: 'a', width: 10, height: 10, path: 'a.png' });
  const snap = p.add({ id: 'b', width: 10, height: 10, path: 'b.png' });
  assert.equal(snap.state, 'active');
  assert.equal(snap.count, 2);
  assert.equal(snap.tier.quality, 'medium');
  assert.equal(snap.settings.maxPageSize, 64);
  assert.equal(snap.static, false);

  const packed = p.pack();
  assert.equal(packed.placed, 2);
  assert.equal(packed.pagesUsed, 1);
  assert.equal(packed.tier, 'medium');
  assert.equal(p.snapshot().pack.placed, 2);

  const manifest = p.manifest();
  assert.equal(manifest.rows.length, 2);
  assert.equal(manifest.placed, 2);
  assert.equal(manifest.static, false);
  const audit = p.audit(['a.png', 'b.png']);
  assert.equal(audit.allowed, true);
  p.add({ id: 'c', width: 10, height: 10, path: 'c.png' });
  assert.equal(p.audit(['a.png', 'b.png']).allowed, false);
  assert.equal(p.audit(['a.png', 'b.png', 'c.png']).allowed, true);

  const reduced = p.setSettings({ reducedMotion: true });
  assert.equal(reduced.static, true);
  assert.equal(reduced.settings.reducedMotion, true);
  assert.equal(reduced.settings.padding, 0);
  assert.equal(reduced.pack, null);
  assert.equal(reduced.manifest, null);
  assert.equal(p.manifest().static, true);

  const low = p.setTier('low');
  assert.equal(low.tier.quality, 'low');
  assert.equal(low.settings.maxPages, 1);
  assert.equal(low.settings.maxAssets, 32);
  assert.equal(low.pack, null);
  assert.equal(low.manifest, null);

  const many = createPacker({ tier: 'low' });
  for (let i = 0; i < 40; i += 1) many.add({ id: `t${i}`, width: 4, height: 4 });
  assert.equal(many.snapshot().count, 32);

  assert.equal(p.snapshot().state, 'active');
  assert.throws(() => p.add({ id: 'bad' }), TypeError);
  const disposed = p.dispose();
  assert.equal(disposed.state, 'disposed');
  assert.equal(disposed.count, 0);
  assert.equal(disposed.pack, null);
  assert.equal(disposed.manifest, null);
  const again = p.dispose();
  assert.equal(again.state, 'disposed');
  assert.equal(p.add({ id: 'x', width: 1, height: 1 }).count, 0);
  assert.equal(p.setTier('high').state, 'disposed');
  assert.equal(p.setSettings({ padding: 4 }).state, 'disposed');
});

test('the packer helpers stay off the default import and the module stays build-time only', () => {
  for (const name of [
    'resolvePackerTier', 'packerSettings', 'packAtlas', 'contentHash',
    'packerManifest', 'packerAudit', 'createPacker',
  ]) {
    assert.equal(Object.hasOwn(defaultEntry, name), false, `${name} stays off the default import`);
  }
  const text = source();
  assert.doesNotMatch(text, /from ['"]three['"]/);
  assert.doesNotMatch(text, /\b(document|window)\b|addEventListener|querySelector|getContext/);
});

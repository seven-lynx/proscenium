import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as defaultEntry from '../src/index.js';
import {
  VIEWNAME_SCOPES,
  createViewname,
  resolveViewnameTier,
  viewnameApply,
  viewnamePairs,
  viewnameRegistry,
  viewnameSettings,
} from '../src/viewname/index.js';

const source = () => readFileSync(new URL('../src/viewname/index.js', import.meta.url), 'utf8');

test('resolveViewnameTier maps tiers to entry, class and scope budgets', () => {
  assert.deepEqual(VIEWNAME_SCOPES, ['document', 'route']);
  assert.ok(Object.isFrozen(VIEWNAME_SCOPES));
  assert.deepEqual(resolveViewnameTier(), {
    quality: 'high',
    maxEntries: 64,
    maxClasses: 8,
    maxScopes: 2,
    enabled: true,
  });
  assert.deepEqual(resolveViewnameTier('medium'), {
    quality: 'medium',
    maxEntries: 32,
    maxClasses: 4,
    maxScopes: 2,
    enabled: true,
  });
  assert.deepEqual(resolveViewnameTier('low'), {
    quality: 'low',
    maxEntries: 16,
    maxClasses: 2,
    maxScopes: 1,
    enabled: true,
  });
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveViewnameTier(tier).quality, 'low');
    assert.equal(resolveViewnameTier(tier).maxEntries, 16);
    assert.equal(resolveViewnameTier(tier).maxScopes, 1);
  }
  assert.equal(resolveViewnameTier({ quality: 'medium' }).maxClasses, 4);
  assert.equal(resolveViewnameTier({ tier: 'low' }).maxEntries, 16);
  assert.equal(resolveViewnameTier('unknown').quality, 'high');
  assert.equal(resolveViewnameTier(null).quality, 'high');
  assert.notEqual(resolveViewnameTier('high'), resolveViewnameTier('high'));
});

test('viewnameSettings validates and clamps the viewname descriptor', () => {
  assert.deepEqual(viewnameSettings(), {
    scope: 'document',
    classPrefix: 'vt',
    duplicatePolicy: 'suffix',
    maxEntries: 64,
    maxClasses: 8,
    reducedMotion: false,
    reducedMotionMs: 120,
    durationMs: 240,
    tier: 'high',
  });
  assert.deepEqual(viewnameSettings({
    scope: 'route',
    classPrefix: 'Route View!',
    duplicatePolicy: 'replace',
    maxEntries: 999,
    maxClasses: 99,
    reducedMotion: true,
    reducedMotionMs: 4000,
    durationMs: 99999,
    tier: 'medium',
  }), {
    scope: 'route',
    classPrefix: 'route-view',
    duplicatePolicy: 'replace',
    maxEntries: 32,
    maxClasses: 4,
    reducedMotion: true,
    reducedMotionMs: 1000,
    durationMs: 2000,
    tier: 'medium',
  });
  const negative = viewnameSettings({
    maxEntries: 0, maxClasses: -5, reducedMotionMs: -1, durationMs: -1,
  });
  assert.equal(negative.maxEntries, 1);
  assert.equal(negative.maxClasses, 0);
  assert.equal(negative.reducedMotionMs, 0);
  assert.equal(negative.durationMs, 0);
  const low = viewnameSettings({ tier: 'low', maxEntries: 999, maxClasses: 99 });
  assert.equal(low.tier, 'low');
  assert.equal(low.maxEntries, 16);
  assert.equal(low.maxClasses, 2);
  assert.equal(viewnameSettings({ classPrefix: 'none' }).classPrefix, 'vt-none');
  assert.equal(viewnameSettings({ duplicatePolicy: 'SKIP' }).duplicatePolicy, 'skip');
  assert.throws(() => viewnameSettings(null), TypeError);
  assert.throws(() => viewnameSettings([]), TypeError);
  assert.throws(() => viewnameSettings('route'), TypeError);
  assert.throws(() => viewnameSettings({ scope: 'global' }), TypeError);
  assert.throws(() => viewnameSettings({ classPrefix: '   ' }), TypeError);
  assert.throws(() => viewnameSettings({ classPrefix: 5 }), TypeError);
  assert.throws(() => viewnameSettings({ duplicatePolicy: 'merge' }), TypeError);
  assert.throws(() => viewnameSettings({ maxEntries: 'many' }), TypeError);
  assert.throws(() => viewnameSettings({ maxClasses: Number.NaN }), TypeError);
  assert.throws(() => viewnameSettings({ reducedMotion: 1 }), TypeError);
  assert.throws(() => viewnameSettings({ reducedMotionMs: 'slow' }), TypeError);
  assert.throws(() => viewnameSettings({ durationMs: 'long' }), TypeError);
});

test('viewnameRegistry sanitizes names and resolves conflict policy deterministically', () => {
  const out = viewnameRegistry([{ id: 'hero' }, { id: 'hero-card', name: 'hero' }]);
  assert.deepEqual(out, {
    scope: 'document',
    entries: [
      {
        id: 'hero', name: 'hero', className: null, scope: 'document',
        order: 0, conflict: false, classCapped: false, scopeCapped: false,
      },
      {
        id: 'hero-card', name: 'hero-2', className: null, scope: 'document',
        order: 1, conflict: true, classCapped: false, scopeCapped: false,
      },
    ],
    names: ['hero', 'hero-2'],
    classes: [],
    scopes: ['document'],
    total: 2,
    overflow: 0,
    conflicts: 1,
    classOverflow: 0,
    skipped: [],
    replaced: [],
    tier: 'high',
  });

  const sanitized = viewnameRegistry([
    { id: 'Hero Card!', className: 'Title Card' },
    { id: '2024', className: 'none' },
    { id: 'hero card' },
    { id: 'none' },
    'plain id',
  ]);
  assert.deepEqual(sanitized.names, ['hero-card', 'vt-2024', 'hero-card-2', 'vt-none', 'plain-id']);
  assert.deepEqual(sanitized.classes, ['vt-title-card', 'vt-none']);
  assert.equal(sanitized.entries[0].className, 'vt-title-card');
  assert.equal(sanitized.entries[2].conflict, true);
  assert.equal(sanitized.conflicts, 1);

  const suffix = viewnameRegistry([
    { id: 'a' }, { id: 'b', name: 'a' }, { id: 'c', name: 'a' }, { id: 'd', name: 'a-2' },
  ]);
  assert.deepEqual(suffix.names, ['a', 'a-2', 'a-3', 'a-2-2']);
  assert.equal(suffix.conflicts, 3);

  const skip = viewnameRegistry(
    [{ id: 'a' }, { id: 'b', name: 'a' }, { id: 'c' }],
    { duplicatePolicy: 'skip' },
  );
  assert.deepEqual(skip.entries.map((row) => row.id), ['a', 'c']);
  assert.deepEqual(skip.entries.map((row) => row.order), [0, 1]);
  assert.deepEqual(skip.skipped, ['b']);
  assert.deepEqual(skip.names, ['a', 'c']);
  assert.equal(skip.conflicts, 1);

  const replace = viewnameRegistry(
    [{ id: 'a' }, { id: 'b', name: 'a' }, { id: 'c' }],
    { duplicatePolicy: 'replace' },
  );
  assert.deepEqual(replace.entries.map((row) => row.id), ['b', 'c']);
  assert.deepEqual(replace.entries.map((row) => row.order), [0, 1]);
  assert.deepEqual(replace.replaced, ['a']);
  assert.deepEqual(replace.names, ['a', 'c']);
  assert.equal(replace.entries[0].conflict, true);
  assert.equal(replace.conflicts, 1);

  const overflow = viewnameRegistry(
    [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }],
    { maxEntries: 2 },
  );
  assert.deepEqual(overflow.entries.map((row) => row.id), ['a', 'b']);
  assert.equal(overflow.total, 4);
  assert.equal(overflow.overflow, 2);

  assert.deepEqual(viewnameRegistry([{ id: 'a' }, 'b'], { duplicatePolicy: 'replace' }).names, ['a', 'b']);
  assert.throws(() => viewnameRegistry('hero'), TypeError);
  assert.throws(() => viewnameRegistry(null), TypeError);
  assert.throws(() => viewnameRegistry([null]), TypeError);
  assert.throws(() => viewnameRegistry([{}]), TypeError);
  assert.throws(() => viewnameRegistry([{ id: '   ' }]), TypeError);
  assert.throws(() => viewnameRegistry([{ id: 'a' }, { id: 'a' }]), TypeError);
  assert.throws(() => viewnameRegistry([{ id: 'a', scope: 'global' }]), TypeError);
  assert.throws(() => viewnameRegistry([{ id: 'a' }], null), TypeError);
});

test('viewnameRegistry enforces class and scope budgets per tier', () => {
  const classes = viewnameRegistry([
    { id: 'a', className: 'hero' },
    { id: 'b', className: 'hero' },
    { id: 'c', className: 'title' },
    { id: 'd', className: 'third' },
  ], { tier: 'medium', maxClasses: 2 });
  assert.deepEqual(classes.classes, ['vt-hero', 'vt-title']);
  assert.equal(classes.entries[0].className, 'vt-hero');
  assert.equal(classes.entries[1].className, 'vt-hero');
  assert.equal(classes.entries[3].className, null);
  assert.equal(classes.entries[3].classCapped, true);
  assert.equal(classes.classOverflow, 1);

  const low = viewnameRegistry([
    { id: 'a', scope: 'route' },
    { id: 'b', scope: 'document' },
  ], { tier: 'low' });
  assert.deepEqual(low.scopes, ['document']);
  assert.equal(low.entries[0].scope, 'document');
  assert.equal(low.entries[0].scopeCapped, true);
  assert.equal(low.entries[1].scopeCapped, false);

  const high = viewnameRegistry([
    { id: 'a', scope: 'route' },
    { id: 'b', scope: 'document' },
  ]);
  assert.deepEqual(high.scopes, ['route', 'document']);
  assert.equal(high.entries[0].scopeCapped, false);

  const routed = viewnameRegistry([{ id: 'a', scope: 'document' }], { tier: 'low', scope: 'route' });
  assert.equal(routed.scope, 'route');
  assert.equal(routed.entries[0].scope, 'route');
  assert.equal(routed.entries[0].scopeCapped, true);
  assert.deepEqual(routed.scopes, ['route']);
});

test('viewnamePairs maps shared elements by id in outgoing order', () => {
  const pairs = viewnamePairs(
    [{ id: 'hero' }, { id: 'title', className: 'heading' }, { id: 'gone' }],
    [{ id: 'title', className: 'heading' }, { id: 'hero' }, { id: 'extra' }],
  );
  assert.deepEqual(pairs, [
    {
      id: 'hero',
      order: 0,
      shared: true,
      from: { name: 'hero', className: null, scope: 'document' },
      to: { name: 'hero', className: null, scope: 'document' },
    },
    {
      id: 'title',
      order: 1,
      shared: true,
      from: { name: 'title', className: 'vt-heading', scope: 'document' },
      to: { name: 'title', className: 'vt-heading', scope: 'document' },
    },
    {
      id: 'gone',
      order: 2,
      shared: false,
      from: { name: 'gone', className: null, scope: 'document' },
      to: null,
    },
  ]);
  const plain = viewnamePairs(['a', 'b'], ['b']);
  assert.deepEqual(plain.map((row) => [row.id, row.shared]), [['a', false], ['b', true]]);
  assert.throws(() => viewnamePairs('a', []), TypeError);
  assert.throws(() => viewnamePairs([], null), TypeError);
  assert.throws(() => viewnamePairs([{ id: 'a' }], [{ id: 'a' }], { scope: 'global' }), TypeError);
});

test('viewnameApply builds DOM style descriptors and cleanup output', () => {
  const resolved = viewnameApply({ id: 'hero', name: 'hero-2', className: 'vt-title', scope: 'route' });
  assert.equal(resolved.id, 'hero');
  assert.equal(resolved.name, 'hero-2');
  assert.equal(resolved.className, 'vt-title');
  assert.equal(resolved.scope, 'route');
  assert.deepEqual(resolved.styles, {
    'view-transition-name': 'hero-2',
    'view-transition-class': 'vt-title',
    'view-transition-scope': 'route',
  });

  const defaults = viewnameApply({ id: 'Hero Card!' });
  assert.equal(defaults.name, 'hero-card');
  assert.equal(defaults.className, 'none');
  assert.equal(defaults.scope, 'document');
  assert.deepEqual(defaults.styles, {
    'view-transition-name': 'hero-card',
    'view-transition-class': 'none',
    'view-transition-scope': 'document',
  });

  const rawClass = viewnameApply({ id: 'x', class: 'Title Card' });
  assert.equal(rawClass.className, 'vt-title-card');
  const capped = viewnameApply({ id: 'x', scope: 'route' }, { tier: 'low' });
  assert.equal(capped.scope, 'document');

  const written = [];
  const style = {
    setProperty(key, value) { written.push([key, value]); },
    removeProperty(key) { written.push(['remove', key]); },
  };
  assert.deepEqual(resolved.apply({ style }), {
    id: 'hero',
    applied: ['view-transition-name', 'view-transition-class', 'view-transition-scope'],
  });
  assert.deepEqual(written, [
    ['view-transition-name', 'hero-2'],
    ['view-transition-class', 'vt-title'],
    ['view-transition-scope', 'route'],
  ]);
  written.length = 0;
  assert.deepEqual(resolved.cleanup({ style }), {
    id: 'hero',
    removed: ['view-transition-name', 'view-transition-class', 'view-transition-scope'],
  });
  assert.deepEqual(written, [
    ['remove', 'view-transition-name'],
    ['remove', 'view-transition-class'],
    ['remove', 'view-transition-scope'],
  ]);
  const direct = { setProperty() {}, removeProperty() {} };
  assert.equal(defaults.apply(direct).id, 'Hero Card!');

  assert.throws(() => viewnameApply(null), TypeError);
  assert.throws(() => viewnameApply({}), TypeError);
  assert.throws(() => viewnameApply({ id: 'x', scope: 'global' }), TypeError);
  assert.throws(() => viewnameApply({ id: 'x', className: '' }), TypeError);
  assert.throws(() => resolved.apply(null), TypeError);
  assert.throws(() => resolved.apply({}), TypeError);
  assert.throws(() => resolved.cleanup('style'), TypeError);
});

test('createViewname exposes the snapshot and registers, resolves and pairs', () => {
  const view = createViewname();
  const start = view.snapshot();
  assert.deepEqual(start.entries, []);
  assert.deepEqual(start.resolved.entries, []);
  assert.deepEqual(start.resolved.names, []);
  assert.deepEqual(start.resolved.cut, { instant: false, mode: 'smooth', durationMs: 240, reducedMotionMs: 120 });
  assert.equal(start.tier.quality, 'high');
  assert.equal(start.settings.scope, 'document');
  assert.equal(start.revision, 0);
  assert.equal(start.disposed, false);

  const hero = view.register({ id: 'hero' });
  assert.equal(hero.revision, 1);
  assert.deepEqual(hero.entries, [{ id: 'hero' }]);
  assert.deepEqual(hero.resolved.names, ['hero']);

  const title = view.register({ id: 'title', className: 'heading' });
  assert.equal(title.revision, 2);
  assert.equal(title.resolved.entries[1].className, 'vt-heading');

  const renamed = view.register({ id: 'hero', name: 'hero-hero' });
  assert.deepEqual(renamed.entries, [
    { id: 'hero', name: 'hero-hero' },
    { id: 'title', className: 'heading' },
  ]);
  assert.deepEqual(renamed.resolved.names, ['hero-hero', 'title']);
  assert.equal(renamed.revision, 3);

  const pairs = view.pairs([{ id: 'title' }, { id: 'hero' }]);
  assert.deepEqual(pairs.map((row) => [row.id, row.shared]), [['hero', true], ['title', true]]);
  assert.equal(pairs[0].from.name, 'hero-hero');

  const removed = view.unregister('title');
  assert.equal(removed.revision, 4);
  assert.deepEqual(removed.entries, [{ id: 'hero', name: 'hero-hero' }]);
  assert.deepEqual(view.unregister('missing').entries, removed.entries);

  const initial = createViewname({ entries: [{ id: 'a' }, 'b'] });
  assert.deepEqual(initial.snapshot().resolved.names, ['a', 'b']);
  assert.equal(initial.snapshot().revision, 0);
  assert.throws(() => view.register(null), TypeError);
  assert.throws(() => view.register({}), TypeError);
  assert.throws(() => view.register({ id: 'x', scope: 'global' }), TypeError);
  assert.throws(() => view.unregister(''), TypeError);
  assert.throws(() => view.pairs('hero'), TypeError);
  assert.throws(() => createViewname({ entries: 'hero' }), TypeError);
});

test('createViewname switches settings and tiers and caps the registry budgets', () => {
  const view = createViewname();
  view.register({ id: 'hero' });
  const skipped = view.setSettings({ duplicatePolicy: 'skip', classPrefix: 'Route View', scope: 'route' });
  assert.equal(skipped.settings.duplicatePolicy, 'skip');
  assert.equal(skipped.settings.classPrefix, 'route-view');
  assert.equal(skipped.settings.scope, 'route');
  assert.equal(skipped.revision, 2);
  const conflict = view.register({ id: 'hero-2', name: 'hero' });
  assert.deepEqual(conflict.resolved.names, ['hero']);
  assert.deepEqual(conflict.resolved.skipped, ['hero-2']);
  assert.equal(conflict.resolved.conflicts, 1);

  const replaced = view.setSettings({ duplicatePolicy: 'replace' });
  assert.deepEqual(replaced.resolved.names, ['hero']);
  assert.equal(replaced.resolved.entries[0].id, 'hero-2');
  assert.deepEqual(replaced.resolved.replaced, ['hero']);

  const capped = view.setSettings({ maxEntries: 9999, maxClasses: 9999 });
  assert.equal(capped.settings.maxEntries, 64);
  assert.equal(capped.settings.maxClasses, 8);
  const low = view.setTier('low');
  assert.equal(low.tier.quality, 'low');
  assert.equal(low.settings.tier, 'low');
  assert.equal(low.settings.maxEntries, 16);
  assert.equal(low.settings.maxClasses, 2);
  assert.equal(low.resolved.tier, 'low');

  const tiny = createViewname({ maxEntries: 2 });
  tiny.register({ id: 'a' });
  tiny.register({ id: 'b' });
  assert.throws(() => tiny.register({ id: 'c' }), RangeError);
  assert.equal(tiny.register({ id: 'a', name: 'again' }).resolved.names[0], 'again');
  assert.throws(() => view.setSettings(null), TypeError);
  assert.throws(() => view.setSettings({ duplicatePolicy: 'merge' }), TypeError);
  assert.throws(() => view.setSettings({ scope: 'global' }), TypeError);
  assert.equal(createViewname({ tier: 'low', maxEntries: 999 }).snapshot().settings.maxEntries, 16);
});

test('createViewname cuts instantly under reduced motion', () => {
  const smooth = createViewname();
  assert.deepEqual(smooth.resolve().cut, {
    instant: false, mode: 'smooth', durationMs: 240, reducedMotionMs: 120,
  });
  const cut = createViewname({ reducedMotion: true, durationMs: 400, reducedMotionMs: 90 });
  assert.deepEqual(cut.resolve().cut, {
    instant: true, mode: 'cut', durationMs: 0, reducedMotionMs: 90,
  });
  assert.deepEqual(cut.snapshot().resolved.cut, cut.resolve().cut);
  const toggled = smooth.setSettings({ reducedMotion: true });
  assert.equal(toggled.resolved.cut.instant, true);
  assert.equal(toggled.resolved.cut.mode, 'cut');
  assert.equal(toggled.resolved.cut.durationMs, 0);
  assert.equal(smooth.setSettings({ reducedMotion: false }).resolved.cut.mode, 'smooth');
  assert.throws(() => createViewname({ reducedMotion: 'yes' }), TypeError);
});

test('createViewname disposes idempotently and keeps a frozen snapshot afterwards', () => {
  const view = createViewname({ entries: [{ id: 'hero' }] });
  view.register({ id: 'title' });
  const before = view.snapshot();
  assert.equal(before.revision, 1);
  const disposed = view.dispose();
  assert.equal(disposed.disposed, true);
  assert.equal(disposed.revision, before.revision + 1);
  assert.deepEqual(disposed.entries, []);
  assert.deepEqual(disposed.resolved.entries, []);
  assert.deepEqual(disposed.resolved.names, []);
  const once = view.dispose();
  assert.equal(once.revision, disposed.revision);
  assert.equal(view.register({ id: 'later' }).revision, once.revision);
  assert.equal(view.unregister('hero').revision, once.revision);
  assert.equal(view.setTier('low').revision, once.revision);
  assert.equal(view.setSettings({ scope: 'route' }).revision, once.revision);
  assert.deepEqual(view.pairs([]), []);
  assert.equal(view.snapshot().disposed, true);
  assert.equal(view.resolve().entries.length, 0);
});

test('the viewname helpers stay off the default import and out of three', () => {
  const names = [
    'VIEWNAME_SCOPES',
    'resolveViewnameTier',
    'viewnameSettings',
    'viewnameRegistry',
    'viewnamePairs',
    'viewnameApply',
    'createViewname',
  ];
  for (const name of names) {
    assert.equal(defaultEntry[name], undefined, `${name} stays off the default import`);
  }
  const entry = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(entry, /viewname/);
  assert.doesNotMatch(source(), /from\s+['"]three['"]/);
  assert.doesNotMatch(source(), /globalThis|ownerDocument|defaultView|querySelector|getElementById|createElement|addEventListener/);
});

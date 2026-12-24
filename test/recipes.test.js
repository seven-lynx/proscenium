import assert from 'node:assert/strict';
import test from 'node:test';
import { getRecipe, listRecipes, resolveRecipePose } from '../src/recipes/index.js';

test('listRecipes names the catalog without exposing the internal array', () => {
  const names = listRecipes();
  assert.deepEqual(names, ['bench', 'field', 'heliostat']);
  names.push('mutated');
  assert.deepEqual(listRecipes(), ['bench', 'field', 'heliostat']);
});

test('getRecipe returns frozen plain descriptors and rejects unknown names', () => {
  for (const name of listRecipes()) {
    const recipe = getRecipe(name);
    assert.equal(recipe.id, name);
    assert.ok(recipe.title.includes(' '));
    assert.ok(Object.isFrozen(recipe));
    assert.ok(Object.isFrozen(recipe.params));
    assert.ok(Object.isFrozen(recipe.tierHints));
    assert.equal(typeof recipe.params.speed, 'number');
    assert.equal(typeof recipe.reducedMotion.speed, 'number');
  }
  assert.throws(() => getRecipe('nope'), TypeError);
  assert.throws(() => getRecipe(''), TypeError);
  assert.throws(() => getRecipe(null), TypeError);
});

test('resolveRecipePose applies tier hints and returns fresh plain objects', () => {
  const high = resolveRecipePose('bench', { tier: 'high' });
  const low = resolveRecipePose('bench', { tier: 'low' });
  assert.equal(high.detail, 64);
  assert.equal(low.detail, 16);
  assert.equal(low.density, 0.3);
  assert.ok(high.detail > low.detail);
  assert.notEqual(high, low);
  high.speed = 99;
  assert.equal(getRecipe('bench').params.speed, 0.4);
  assert.equal(resolveRecipePose('bench', { tier: 'static' }).detail, 16);
  assert.equal(resolveRecipePose('field', { tier: { tier: 'medium' } }).detail, 64);
});

test('resolveRecipePose maps reduced motion onto the static pose', () => {
  const moving = resolveRecipePose('heliostat');
  const reduced = resolveRecipePose('heliostat', { tier: 'static', reducedMotion: true });
  assert.equal(moving.speed, 0.6);
  assert.equal(reduced.speed, 0);
  assert.equal(reduced.intensity, 0.5);
  assert.equal(reduced.aperture, 0.3);
  assert.equal(resolveRecipePose('heliostat', { reducedMotion: false }).speed, 0.6);
  assert.throws(() => resolveRecipePose('missing'), TypeError);
});

test('recipe descriptors are JSON-serializable data with no scene-graph fields', () => {
  for (const name of listRecipes()) {
    const recipe = getRecipe(name);
    const roundTrip = JSON.parse(JSON.stringify(recipe));
    assert.deepEqual(roundTrip, recipe);
    const text = JSON.stringify(recipe);
    assert.ok(!/isScene|isMesh|isMaterial|isObject3D/.test(text));
  }
});

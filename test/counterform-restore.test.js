import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import {
  REBUILD_STEPS,
  attemptFromStorage,
  cardFor,
  createBoundary,
  handleError,
  restored,
  retry,
} from '../showcase/counterform/restore.js';

const SITE = new URL('../showcase/counterform/', import.meta.url);
const html = readFileSync(new URL('index.html', SITE), 'utf8');
const main = readFileSync(new URL('main.js', SITE), 'utf8');

test('the boundary keeps the chapter and shows a readable card with a retry', () => {
  const boundary = createBoundary();
  assert.equal(boundary.phase, 'running');
  handleError(boundary, { kind: 'context', chapter: 3, message: 'lost' });
  assert.equal(boundary.phase, 'lost');
  assert.equal(boundary.chapter, 3);
  assert.equal(boundary.terminal, false);
  const card = cardFor(boundary);
  assert.equal(card.title, 'The view stopped');
  assert.match(card.body, /graphics context stopped/);
  assert.match(card.body, /Chapter 4 is kept/);
  assert.equal(card.retry, true);
  assert.equal(card.read, true);
  assert.equal(card.terminal, false);
});

test('retry rebuilds every stage and lands on the same chapter', () => {
  const boundary = createBoundary();
  handleError(boundary, { kind: 'context', chapter: 3 });
  const action = retry(boundary);
  assert.deepEqual(action.steps, [...REBUILD_STEPS]);
  assert.deepEqual([...REBUILD_STEPS], ['renderer', 'programs', 'textures', 'targets', 'first-frame']);
  assert.equal(action.chapter, 3);
  assert.equal(action.href, '#chapter-4');
  assert.equal(boundary.attempt, 1);
  assert.equal(boundary.phase, 'restoring');
  const state = restored(boundary, action.chapter);
  assert.equal(state.phase, 'running');
  assert.equal(state.chapter, 3, 'the restored page is the chapter that was lost');
  assert.equal(cardFor(boundary), null, 'no card while running');
});

test('a second loss does not loop: the card offers the reading page only', () => {
  const boundary = createBoundary({ attempt: 1 });
  handleError(boundary, { kind: 'context', chapter: 2 });
  assert.equal(boundary.terminal, true);
  const card = cardFor(boundary);
  assert.equal(card.title, 'The view stopped again');
  assert.equal(card.retry, false);
  assert.equal(card.read, true);
  assert.match(card.body, /would loop/);
  assert.equal(retry(boundary), null);
  assert.equal(boundary.phase, 'lost');
});

test('setup and asset failures go through the same boundary, never a throw', () => {
  const setup = createBoundary();
  handleError(setup, { kind: 'setup', chapter: 0, message: 'link failed' });
  assert.match(cardFor(setup).body, /WebGL setup failed/);
  const asset = createBoundary();
  handleError(asset, { kind: 'asset', chapter: 1, message: 'atlas 404' });
  assert.match(cardFor(asset).body, /type atlas did not load/);
  assert.throws(() => handleError(createBoundary(), { kind: 'nonsense' }), TypeError);
  assert.equal(attemptFromStorage('2'), 2);
  assert.equal(attemptFromStorage('x'), 0);
  assert.equal(attemptFromStorage('-3'), 0);
  assert.equal(attemptFromStorage('99'), 9);
});

test('the page owns a real card, a forced-loss hook and no uncaught throw', () => {
  assert.match(html, /id="context-card"/);
  assert.match(html, /id="card-title"/);
  assert.match(html, /id="card-retry"/);
  assert.match(html, /id="card-read"/);
  assert.match(html, /role="alertdialog"/);
  assert.match(main, /webglcontextlost/);
  assert.match(main, /preventDefault\(\)/);
  assert.match(main, /handleError/);
  assert.match(main, /cardFor/);
  assert.match(main, /sessionStorage/);
  assert.match(main, /LOSE_CONTEXT|loseContext/);
  assert.match(main, /location\.reload/, 'retry rebuilds the same chapter URL');
  assert.match(main, /commitChapter\(window\.history, action\.chapter/);
  assert.equal(/addEventListener\('webglcontextlost'[\s\S]{0,200}throw/.test(main), false, 'the loss handler never throws');
});

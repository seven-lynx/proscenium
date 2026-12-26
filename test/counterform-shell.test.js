import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { CHAPTERS } from '../showcase/counterform/journey.js';
import {
  announcementFor,
  createAnnouncer,
  inSync,
  mirrorState,
  shellTopics,
} from '../showcase/counterform/shell.js';
import {
  chapterFromState,
  commitChapter,
  deepLink,
  hrefFor,
  initialChapter,
  parseChapter,
} from '../showcase/counterform/links.js';

const SITE = new URL('../showcase/counterform/', import.meta.url);
const html = readFileSync(new URL('index.html', SITE), 'utf8');
const main = readFileSync(new URL('main.js', SITE), 'utf8');

function fakeHistory() {
  const entries = [{ chapter: 0, url: 'index.html' }];
  return {
    entries,
    pushState(state, title, url) { entries.push({ ...state, url }); },
    replaceState(state, title, url) { entries[entries.length - 1] = { ...state, url }; },
  };
}

test('the live region announces each chapter once, politely', () => {
  assert.match(html, /aria-live="polite"/);
  assert.match(html, /aria-atomic="true"/);
  const announcer = createAnnouncer();
  const first = announcer.announce(0);
  assert.equal(first, 'Chapter 1 of 5, The sheet.');
  assert.equal(announcer.announce(0), '', 'the same chapter is not announced twice');
  assert.equal(announcer.announce(0, 'something else'), '');
  const second = announcer.announce(2);
  assert.equal(second, 'Chapter 3 of 5, Weight.');
  assert.equal(announcer.last, 2);
  announcer.reset();
  assert.equal(announcer.announce(2), second, 'a reset allows the same chapter again');
  assert.equal(announcementFor(4), 'Chapter 5 of 5, Direction.');
  assert.match(main, /createAnnouncer/);
  assert.match(main, /live\.textContent/);
});

test('the mirror copies the chapter and the focused control', () => {
  const mirror = mirrorState({ chapter: 2, focus: 3 });
  assert.equal(mirror.chapter, 2);
  assert.equal(mirror.focus, 3);
  assert.equal(mirror.ariaCurrent, 2);
  assert.equal(mirror.title, 'Weight');
  assert.match(mirror.label, /^Counterform, specimen 01: the counter of Newsreader, in five chapters\. Chapter 3 of 5, Weight\.$/);
  assert.equal(inSync({ chapter: 2, focus: 3 }, mirror), true);
  assert.equal(inSync({ chapter: 2, focus: 1 }, mirror), false, 'a moved focus breaks sync');
  assert.equal(inSync({ chapter: 3, focus: 3 }, mirror), false, 'a moved chapter breaks sync');
  assert.equal(mirrorState({ chapter: 9 }).chapter, 4, 'the mirror clamps');
  assert.match(main, /mirrorState/);
  assert.match(main, /aria-current/);
});

test('a chapter URL opens at that chapter and normalizes to itself', () => {
  for (let index = 0; index < 5; index += 1) {
    assert.equal(parseChapter(hrefFor(index)), index);
    assert.equal(initialChapter(hrefFor(index)), index);
    assert.deepEqual(deepLink(hrefFor(index)), { chapter: index, href: hrefFor(index), fromHash: true });
  }
  assert.equal(parseChapter(''), null);
  assert.equal(parseChapter('#chapter-0'), null);
  assert.equal(parseChapter('#chapter-6'), null);
  assert.equal(parseChapter('#other'), null);
  assert.equal(initialChapter('#chapter-0'), 0, 'a bad hash falls back to the first chapter');
  assert.equal(initialChapter(''), 0);
  assert.equal(deepLink('').fromHash, false);
  assert.throws(() => hrefFor(-1), RangeError);
  assert.throws(() => hrefFor(5), RangeError);
  assert.throws(() => hrefFor(1.5), RangeError);
  assert.match(main, /initialChapter|deepLink/);
});

test('history moves both ways without a reload', () => {
  const history = fakeHistory();
  commitChapter(history, 1);
  commitChapter(history, 3);
  assert.deepEqual(history.entries.map((entry) => entry.url), ['index.html', '#chapter-2', '#chapter-4']);
  assert.deepEqual(history.entries.map((entry) => entry.chapter), [0, 1, 3]);
  const back = chapterFromState(history.entries[1], history.entries[1].url);
  assert.equal(back, 1, 'back lands on the chapter that entry recorded');
  const forward = chapterFromState(history.entries[2], history.entries[2].url);
  assert.equal(forward, 3);
  assert.equal(chapterFromState(null, '#chapter-5'), 4, 'a fresh entry reads its URL');
  commitChapter(history, 2, 5, { replace: true });
  assert.equal(history.entries.length, 3, 'replace does not add an entry');
  assert.equal(history.entries[2].url, '#chapter-3');
  assert.throws(() => commitChapter({}, 1), TypeError);
  assert.match(main, /commitChapter/);
  assert.match(main, /popstate/);
  assert.equal((main.match(/location\.reload/g) ?? []).length, 1, 'only the restore retry reloads the page');
  assert.match(main, /retryBoundary[\s\S]{0,800}location\.reload/, 'the reload belongs to the context retry');
});

test('the shell carries the five section headings the twin must match', () => {
  const fake = {
    querySelectorAll() {
      return CHAPTERS.map((chapter) => ({ textContent: chapter.title }));
    },
  };
  assert.deepEqual(shellTopics(fake), CHAPTERS.map((chapter) => chapter.title));
  assert.throws(() => shellTopics(null), TypeError);
  const shellRegion = /<main[^>]*data-shell-text[^>]*>([\s\S]*?)<\/main>/.exec(html)?.[1] ?? '';
  const twinRegion = /<div data-twin-text>([\s\S]*?)<\/div>\s*<\/div>\s*<p id="live"/.exec(html)?.[1] ?? '';
  assert.ok(shellRegion.length > 0 && twinRegion.length > 0);
  const normalize = (text) => text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  assert.equal(normalize(shellRegion), normalize(twinRegion), 'the shipped shell and twin already agree');
});

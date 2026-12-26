// Counterform M10: a chapter URL opens at that chapter, and back and forward
// return to it without a reload.
//
// One parse, one href, one commit. A chapter change pushes one entry; a popstate
// reads the entry's own chapter and never pushes again, so back and forward walk
// the chapters a reader actually visited.

import { CHAPTERS } from './journey.js';

export function hrefFor(index, count = CHAPTERS.length) {
  const chapter = Number(index);
  if (!Number.isInteger(chapter) || chapter < 0 || chapter >= count) {
    throw new RangeError(`hrefFor: ${index} is not a chapter`);
  }
  return `#chapter-${chapter + 1}`;
}

export function parseChapter(hash, count = CHAPTERS.length) {
  const match = /^#chapter-([1-9]\d*)$/.exec(String(hash ?? ''));
  if (!match) return null;
  const chapter = Number(match[1]) - 1;
  return chapter >= 0 && chapter < count ? chapter : null;
}

/** The chapter a cold load of this URL opens at. */
export function initialChapter(hash, count = CHAPTERS.length) {
  return parseChapter(hash, count) ?? 0;
}

/** The chapter carried by a history entry, or by the URL when it carries none. */
export function chapterFromState(state, hash, count = CHAPTERS.length) {
  if (state && Number.isInteger(state.chapter) && state.chapter >= 0 && state.chapter < count) {
    return state.chapter;
  }
  return parseChapter(hash, count) ?? 0;
}

/**
 * Record one chapter visit. `replace` is for the cold-load normalisation and for
 * a popstate target, where a new entry would make back a trap.
 */
export function commitChapter(history, index, count = CHAPTERS.length, { replace = false } = {}) {
  if (!history || typeof history.pushState !== 'function' || typeof history.replaceState !== 'function') {
    throw new TypeError('commitChapter: a History object is required');
  }
  const url = hrefFor(index, count);
  const entry = { chapter: Number(index) };
  if (replace) history.replaceState(entry, '', url);
  else history.pushState(entry, '', url);
  return { url, entry, replace };
}

/** A chapter URL's open-at target, with the canonical URL the page should hold. */
export function deepLink(hash, count = CHAPTERS.length) {
  const chapter = initialChapter(hash, count);
  return { chapter, href: hrefFor(chapter, count), fromHash: parseChapter(hash, count) !== null };
}

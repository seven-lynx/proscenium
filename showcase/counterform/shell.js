// Counterform M9 and M10: the semantic shell is the content source of truth.
//
// A chapter change is announced once, politely, to the live region; the hidden
// document mirrors the current chapter and the focused control. The canvas is
// never asked what the text is: every announcement and label is read from the
// same chapter table and the same shell, which is R-20261225-05 stated as code.

import { CHAPTERS } from './journey.js';

const clampIndex = (index) => {
  const value = Math.round(Number(index));
  if (!Number.isFinite(value)) throw new TypeError('chapter index must be a number');
  return Math.min(CHAPTERS.length - 1, Math.max(0, value));
};

/** The one sentence a chapter change says. */
export function announcementFor(index, title = CHAPTERS[clampIndex(index)].title) {
  const chapter = clampIndex(index);
  return `Chapter ${chapter + 1} of ${CHAPTERS.length}, ${title}.`;
}

/**
 * Announce each chapter once. Re-announcing the same chapter returns an empty
 * string, so the live region is not made to repeat itself.
 */
export function createAnnouncer() {
  let last = -1;
  return {
    announce(index, title) {
      const chapter = clampIndex(index);
      if (chapter === last) return '';
      last = chapter;
      return announcementFor(chapter, title);
    },
    get last() {
      return last;
    },
    reset() {
      last = -1;
    },
  };
}

/** The hidden document's state for a canvas state: chapter, focus, aria-current, label. */
export function mirrorState({ chapter, focus = chapter }) {
  const index = clampIndex(chapter);
  const focused = Math.min(CHAPTERS.length - 1, Math.max(0, Math.round(Number(focus))));
  return {
    chapter: index,
    focus: focused,
    ariaCurrent: index,
    title: CHAPTERS[index].title,
    label: `Counterform, specimen 01: the counter of Newsreader, in five chapters. Chapter ${index + 1} of ${CHAPTERS.length}, ${CHAPTERS[index].title}.`,
  };
}

/** Whether the mirror says exactly what the canvas is doing. */
export function inSync(canvas, mirror) {
  return canvas.chapter === mirror.chapter
    && canvas.focus === mirror.focus
    && mirror.ariaCurrent === mirror.chapter;
}

/** The shell's five section headings, the text the twin must match. */
export function shellTopics(root) {
  if (!root || typeof root.querySelectorAll !== 'function') {
    throw new TypeError('shellTopics: a root element is required');
  }
  return [...root.querySelectorAll('section h2')].map((heading) => heading.textContent.trim());
}

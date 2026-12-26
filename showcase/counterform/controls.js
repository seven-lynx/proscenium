// Counterform M8: five GL-drawn chapter labels that take a pointer pick, a
// keyboard walk and one visible focus ring.
//
// The labels are layout boxes; the pick is a rectangle test. The real controls
// behind them are the shell's five chapter links, so focus, Enter and Space are
// the document's and a screen reader sees ordinary links. This module owns the
// boxes, the walk order and the contrast rule for the ring.

import { CHAPTERS } from './journey.js';

export const INK = Object.freeze([8, 9, 12]);
export const PAPER = Object.freeze([242, 239, 230]);
export const SIGNAL = Object.freeze([255, 90, 60]);

export const LABELS = Object.freeze(CHAPTERS.map((chapter, index) => Object.freeze({
  index,
  id: `chapter-${index + 1}`,
  title: chapter.title,
})));

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/**
 * Five boxes down the left margin, each at least 44 by 44 CSS px, in the same
 * order as the chapters and the document.
 */
export function controlsLayout({ left = 28, top = 132, gap = 14, min = 44, width = 152 } = {}) {
  return CHAPTERS.map((chapter, index) => ({
    index,
    id: `chapter-${index + 1}`,
    title: chapter.title,
    x: left,
    y: top + index * (min + gap),
    w: width,
    h: Math.max(min, 44),
  }));
}

/** The label under a point, or -1. */
export function pick(boxes, x, y) {
  for (const box of boxes) {
    if (x >= box.x && x <= box.x + box.w && y >= box.y && y <= box.y + box.h) return box.index;
  }
  return -1;
}

/** One step in the keyboard walk, wrapping at both ends. */
export function focusStep(current, delta, count = CHAPTERS.length) {
  const size = Math.max(1, count);
  return ((current + delta) % size + size) % size;
}

/** What Enter or Space on a label does: the chapter and its URL. */
export function activation(index) {
  const clamped = clamp(Math.round(index), 0, CHAPTERS.length - 1);
  return { chapter: clamped, hash: `#chapter-${clamped + 1}`, label: LABELS[clamped].title };
}

function channel(value) {
  const normalized = value / 255;
  return normalized <= 0.03928 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
}

export function luminance(rgb) {
  return 0.2126 * channel(rgb[0]) + 0.7152 * channel(rgb[1]) + 0.0722 * channel(rgb[2]);
}

/** WCAG contrast ratio between two RGB triples. */
export function contrastRatio(a, b) {
  const la = luminance(a);
  const lb = luminance(b);
  const light = Math.max(la, lb);
  const dark = Math.min(la, lb);
  return (light + 0.05) / (dark + 0.05);
}

/**
 * The one focus ring: a 3 px signal outline with a 3 px offset, around the
 * focused label. Its contrast against the ink is the non-text threshold.
 */
export function focusRing(box, color = SIGNAL, offset = 3, width = 3) {
  return {
    x: box.x - offset - width,
    y: box.y - offset - width,
    w: box.w + (offset + width) * 2,
    h: box.h + (offset + width) * 2,
    color,
    width,
    contrast: contrastRatio(color, INK),
    meets: contrastRatio(color, INK) >= 3,
  };
}

/** Whether every box is a pointer target big enough for the bar. */
export function targets44(boxes) {
  return boxes.every((box) => box.w >= 44 && box.h >= 44);
}

/** The document order of the five links, as focus sees it. */
export function walk(boxes, steps) {
  const order = [];
  let index = 0;
  for (let step = 0; step < steps; step += 1) {
    order.push(index);
    index = focusStep(index, 1, boxes.length);
  }
  return order;
}

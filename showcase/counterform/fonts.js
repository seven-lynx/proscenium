// The type system, as eight baked atlases and the manifest that records them.
//
// v3 bakes an instance per master and per cut (W6), so nothing on the page shifts
// a distance field to fake a weight: a line names its cut, and the cut is a file.
// This module is the page's index of those files and the only place a chapter's
// atlas is chosen. The licence texts and the manifest rows ship beside the pages,
// so credits cannot drift from what is drawn.

import { readAtlas } from './atlas.js';

export const MASTERS = Object.freeze({
  display: { id: 'atlas', label: 'display', opsz: 72, maxSize: 112 },
  text: { id: 'atlas-text', label: 'text', opsz: 11, maxSize: 22 },
});

export const CUTS = Object.freeze([200, 300, 400, 600, 800]);

/** The atlas id that draws one cut, and the size band the chapter sets it in. */
export function cutAtlas(cut) {
  if (!CUTS.includes(Number(cut))) throw new RangeError(`cutAtlas: no baked cut ${cut}`);
  return { id: `atlas-cut-${cut}`, label: 'display', opsz: 72, cut: Number(cut), minSize: 44, maxSize: 76 };
}

export const HEBREW = Object.freeze({ id: 'atlas-hebrew', label: 'text', family: 'Frank Ruhl Libre' });

/** Every atlas a chapter needs, in paging order: the first one blocks the frame. */
export function atlasesFor(chapter) {
  switch (chapter) {
    case 0: return [MASTERS.display.id];
    case 1: return [MASTERS.display.id, MASTERS.text.id];
    case 2: return [...CUTS.map((cut) => cutAtlas(cut).id), MASTERS.text.id];
    case 3: return [MASTERS.text.id];
    case 4: return [HEBREW.id, MASTERS.text.id];
    default: return [MASTERS.display.id];
  }
}

/** The first chapter's page is the only one fetched before the first drawn frame. */
export function firstFrameAtlas() {
  return atlasesFor(0);
}

/**
 * The shipped subset, as a manifest rather than a hope: the face, the licence, the two axes the
 * variable file carries, the ranges the Latin page covers, and the page it is baked into.
 * `assets/manifest.json` is the per-file record; this is the one-face summary the shell reads.
 */
export const SUBSET = Object.freeze({
  family: 'Newsreader',
  license: 'SIL Open Font License 1.1',
  source: 'Newsreader[opsz,wght].ttf',
  variable: true,
  axes: Object.freeze({
    opsz: Object.freeze({ min: 6, max: 72, default: 18 }),
    wght: Object.freeze({ min: 200, max: 800, default: 400 }),
  }),
  ranges: Object.freeze([[0x20, 0x7e]]),
  hebrew: Object.freeze({ family: 'Frank Ruhl Libre', license: 'SIL Open Font License 1.1', ranges: Object.freeze([[0x0590, 0x05ff]]) }),
  atlas: Object.freeze({ file: 'assets/atlas.png', metrics: 'assets/atlas.json', emSize: 96, page: [1024, 1024] }),
  fallback: Object.freeze({
    family: 'Georgia',
    unitsPerEm: 2048,
    ascender: 1878,
    descender: -449,
    lineGap: 0,
  }),
});

/**
 * The line box of a face at a size. Height is what a layout shift is measured
 * in; ascent is what keeps the first baseline where it was.
 */
export function lineBox(metrics, size) {
  const scale = size / metrics.unitsPerEm;
  return {
    ascent: metrics.ascender * scale,
    descent: -metrics.descender * scale,
    height: (metrics.ascender - metrics.descender + (metrics.lineGap ?? 0)) * scale,
  };
}

/**
 * size-adjust percentage that makes the fallback face fill exactly the same
 * line box as the subset face at the same font-size.
 */
export function fallbackAdjust(faceMetrics, fallback = SUBSET.fallback) {
  const face = lineBox(faceMetrics, 100);
  const base = lineBox(fallback, 100);
  return (face.height / base.height) * 100;
}

/**
 * The fallback metrics after size-adjust and the ascent/descent overrides:
 * size-adjust scales the outlines, and the overrides pin the line box and the
 * baseline to the subset face's ratios. This is the state that cannot shift.
 */
export function adjustedFallback(faceMetrics, fallback = SUBSET.fallback) {
  const em = faceMetrics.unitsPerEm;
  const total = faceMetrics.ascender - faceMetrics.descender + (faceMetrics.lineGap ?? 0);
  return {
    ...fallback,
    unitsPerEm: 1000,
    ascender: (faceMetrics.ascender / em) * 1000,
    descender: (faceMetrics.descender / em) * 1000,
    lineGap: ((total - faceMetrics.ascender + faceMetrics.descender) / em) * 1000,
  };
}

/**
 * A zero-shift check: the adjusted fallback line box equals the subset face's
 * line box at every size, so swapping faces moves nothing.
 */
export function zeroShift(faceMetrics, sizes = [13, 15, 40], fallback = SUBSET.fallback) {
  const adjusted = adjustedFallback(faceMetrics, fallback);
  return sizes.map((size) => {
    const face = lineBox(faceMetrics, size);
    const swap = lineBox(adjusted, size);
    return {
      size,
      heightDelta: Math.abs(face.height - swap.height),
      ascentDelta: Math.abs(face.ascent - swap.ascent),
    };
  });
}

/** The CSS a fallback face needs so it never shifts a line. */
export function fallbackCss(faceMetrics, fallback = SUBSET.fallback) {
  const face = lineBox(faceMetrics, 100);
  const adjust = fallbackAdjust(faceMetrics, fallback);
  const ascent = (face.ascent / face.height) * 100;
  const descent = (face.descent / face.height) * 100;
  return '@font-face{font-family:"Counterform Fallback";src:local("' + fallback.family + '");'
    + `size-adjust:${adjust.toFixed(3)}%;`
    + `ascent-override:${ascent.toFixed(3)}%;`
    + `descent-override:${descent.toFixed(3)}%;`
    + 'line-gap-override:0%}';
}

/** Whether a code point is inside the shipped subset ranges. */
export function inSubset(codePoint) {
  return SUBSET.ranges.some(([start, end]) => codePoint >= start && codePoint <= end)
    || SUBSET.hebrew.ranges.some(([start, end]) => codePoint >= start && codePoint <= end);
}

/**
 * A small loader: one record per atlas id, decoded through the same validator the
 * layout uses. `layout(id, text, options)` returns glyph quads in atlas pixels
 * with y up from the baseline, which is what `src/text` already emits.
 */
export function createAtlasSet(loadText) {
  const loaded = new Map();
  const pending = new Map();
  return {
    has(id) {
      return loaded.has(id);
    },
    get(id) {
      return loaded.get(id) ?? null;
    },
    ids() {
      return [...loaded.keys()];
    },
    async load(id, { jsonUrl, imageUrl, decode }) {
      if (loaded.has(id)) return loaded.get(id);
      if (pending.has(id)) return pending.get(id);
      const task = (async () => {
        const response = await fetch(jsonUrl);
        if (!response.ok) throw new Error(`${id}.json ${response.status}`);
        const json = await response.json();
        const atlas = readAtlas(json);
        const image = new Image();
        image.src = imageUrl;
        await image.decode();
        const texture = decode(image, atlas);
        const entry = { id, atlas, texture, json, bytes: Number(response.headers.get('content-length')) || 0 };
        loaded.set(id, entry);
        pending.delete(id);
        return entry;
      })();
      pending.set(id, task);
      return task;
    },
    layout(id, text, options = {}) {
      const entry = loaded.get(id);
      // A page that has not arrived draws nothing: the chapter flows as if the line were there, so
      // the composition does not jump when it lands, and the shell text covers the gap.
      if (!entry) return null;
      return loadText(entry.atlas, text, options);
    },
  };
}

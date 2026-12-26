// Dry Lake track: the chapter ranges of one native-scroll document, the anchor
// targets inside it, and the one-rect-read-per-element rule that keeps a sticky
// canvas from shifting a line of text.
//
// Nothing here touches the DOM. `createTrackSync` takes a `read(i)` function that
// returns { top, height } for chapter i, so a test can count how many rects a
// sync reads. The stage height is set once before paint (a pixel value in the
// head script) and is never re-read from the address bar: a visualViewport
// resize changes the canvas backing store, not the document's geometry.

export const CHAPTER_IDS = Object.freeze(['horizon', 'crust', 'pan', 'mirage', 'survey']);

function finite(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError(`track: ${name} must be a finite number`);
  }
  return value;
}

/** Ranges from measured chapter boxes, sorted by document order. */
export function chapterRanges(list) {
  if (!Array.isArray(list) || list.length === 0) throw new TypeError('track: chapterRanges needs chapters');
  const boxes = list.map((box) => ({
    id: String(box.id),
    top: finite(box.top, 'top'),
    height: finite(box.height, 'height'),
  })).sort((a, b) => a.top - b.top);
  if (boxes[0].top < 0) throw new RangeError('track: a chapter starts above the document');
  return boxes.map((box, index) => {
    const end = box.top + box.height;
    const next = boxes[index + 1];
    if (next && next.top < end) throw new RangeError(`track: ${box.id} overlaps ${next.id}`);
    return {
      id: box.id,
      index,
      start: box.top,
      end,
      // The reading line is the top third of the viewport, never the box edge.
      mid: box.top + Math.min(box.height * 0.35, 320),
    };
  });
}

/** The chapter containing a document offset; the first and last ranges clamp. */
export function chapterAt(ranges, offset) {
  const y = finite(offset, 'offset');
  if (!Array.isArray(ranges) || ranges.length === 0) throw new TypeError('track: no ranges');
  for (const range of ranges) {
    if (y < range.end) return range.index;
  }
  return ranges[ranges.length - 1].index;
}

/**
 * Continuous chapter progress: the fraction from one chapter's top to the next
 * chapter's top, so a chapter owns all of the scroll before the next heading.
 * 0 at the top of the first chapter, 4 at the top of the fifth, 5 past the last.
 */
export function progressAt(ranges, offset) {
  const y = finite(offset, 'offset');
  if (!Array.isArray(ranges) || ranges.length === 0) throw new TypeError('track: no ranges');
  if (y <= ranges[0].start) return 0;
  for (let index = 0; index < ranges.length; index += 1) {
    const range = ranges[index];
    const nextStart = index + 1 < ranges.length ? ranges[index + 1].start : range.end;
    if (y < nextStart) {
      const span = Math.max(1, nextStart - range.start);
      return index + Math.min(1, Math.max(0, (y - range.start) / span));
    }
  }
  return ranges.length;
}

/** Anchor id to document offset, so a hash can be resolved against cached ranges. */
export function anchorTargets(ranges) {
  if (!Array.isArray(ranges) || ranges.length === 0) throw new TypeError('track: no ranges');
  const map = {};
  for (const range of ranges) map[range.id] = range.start;
  return map;
}

export function anchorAt(ranges, id) {
  const targets = anchorTargets(ranges);
  return Object.prototype.hasOwnProperty.call(targets, id) ? targets[id] : -1;
}

/**
 * The sync. A sync reads each chapter box once, and only when something that
 * changes layout has fired (a ResizeObserver, a font load, a content change).
 * A scroll never calls it. A visualViewport height change calls `setStageHeight`
 * and reads nothing.
 */
export function createTrackSync({ read, ids = CHAPTER_IDS, stageHeight = 0 } = {}) {
  if (typeof read !== 'function') throw new TypeError('track: read must be a function');
  if (!Array.isArray(ids) || ids.length === 0) throw new TypeError('track: ids must be a list');
  let ranges = null;
  let stage = Math.max(0, Number(stageHeight) || 0);
  let reads = 0;

  const measure = () => {
    const boxes = [];
    for (let index = 0; index < ids.length; index += 1) {
      const box = read(index);
      reads += 1;
      boxes.push({ id: ids[index], top: box.top, height: box.height });
    }
    ranges = chapterRanges(boxes);
    return ranges;
  };

  return {
    sync(force = false) {
      if (ranges === null || force) measure();
      return ranges;
    },
    invalidate() {
      ranges = null;
    },
    setStageHeight(height) {
      stage = Math.max(0, Number(height) || 0);
      return stage;
    },
    get stageHeight() {
      return stage;
    },
    get ranges() {
      return ranges;
    },
    get reads() {
      return reads;
    },
  };
}

/**
 * Scroll velocity in pixels per second, low-passed by the caller. A sample
 * with no elapsed time is zero, never an infinity.
 */
export function velocityBetween(previous, next) {
  if (!previous || !next) return 0;
  const dt = (finite(next.t, 't') - finite(previous.t, 't')) / 1000;
  if (dt <= 0) return 0;
  return (finite(next.y, 'y') - finite(previous.y, 'y')) / dt;
}

/** Decay a velocity toward rest; used when no scroll event has arrived. */
export function decayVelocity(velocity, dt, halfLife = 0.12) {
  const v = finite(velocity, 'velocity');
  const h = finite(dt, 'dt');
  const life = finite(halfLife, 'halfLife');
  if (h <= 0 || life <= 0) return v;
  return v * Math.pow(0.5, h / life);
}

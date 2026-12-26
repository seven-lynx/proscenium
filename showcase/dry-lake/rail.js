// Dry Lake rail: a margin progress rail with the current chapter and a readable
// value. It is DOM, not a canvas bar: links for the five chapters, aria-current
// on one of them, and a percent that is written only when the integer changes.
// Ordinary scrolling never moves focus; a link activation does, on purpose.

export const RAIL_TITLES = Object.freeze(['Horizon', 'Crust', 'Pan', 'Mirage', 'Survey end']);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/** Chapter index and percent from continuous progress 0..5. */
export function railState(progress) {
  const value = Number(progress);
  const p = clamp(Number.isFinite(value) ? value : 0, 0, RAIL_TITLES.length);
  const index = Math.min(RAIL_TITLES.length - 1, Math.floor(p));
  const percent = Math.round((p / RAIL_TITLES.length) * 100);
  return {
    index,
    percent,
    title: RAIL_TITLES[index],
    label: `Chapter ${index + 1} of ${RAIL_TITLES.length}: ${RAIL_TITLES[index]}`,
  };
}

export function railText(state) {
  return `${state.percent}% read, ${state.label.toLowerCase()}`;
}

/**
 * The rail writes only what changed: one text write per whole percent and one
 * aria-current per chapter. A scroll that stays inside one percent writes
 * nothing, so a long read cannot become a reflow storm.
 */
export function createRailModel({ setValue, setCurrent } = {}) {
  let percent = -1;
  let index = -1;
  let writes = 0;

  const write = (progress) => {
    const state = railState(progress);
    if (state.percent !== percent) {
      percent = state.percent;
      if (typeof setValue === 'function') setValue(`${state.percent}%`);
      writes += 1;
    }
    if (state.index !== index) {
      index = state.index;
      if (typeof setCurrent === 'function') setCurrent(state.index, state);
      writes += 1;
    }
    return state;
  };

  return {
    update: write,
    get writes() {
      return writes;
    },
    get state() {
      return railState(index < 0 ? 0 : index);
    },
  };
}

/**
 * Which navigation moves focus. A scroll does not; a chapter link does; a hash
 * on load does not, because taking focus on load steals it from the reader.
 */
export function focusIntent(source) {
  if (source === 'link') return 'heading';
  return null;
}

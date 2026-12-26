// Counterform M13: context loss mid-journey tells the reader what happened,
// keeps the chapter, and offers a way back through the setup, asset and context
// error boundary instead of an uncaught throw.
//
// The boundary is a small state machine so a test can force every transition:
// running, lost, restoring, running again. One retry is allowed; a second loss
// is terminal and the card says so, which is what stops a loss-retry loop.

import { hrefFor } from './links.js';

export const REBUILD_STEPS = Object.freeze(['renderer', 'programs', 'textures', 'targets', 'first-frame']);

export function createBoundary({ attempt = 0, maxRetries = 1 } = {}) {
  return {
    phase: 'running',
    chapter: 0,
    attempt: Math.max(0, Math.round(Number(attempt) || 0)),
    maxRetries: Math.max(0, Math.round(Number(maxRetries) || 0)),
    terminal: false,
    kind: '',
    message: '',
  };
}

/**
 * Record a failure without throwing. The chapter is kept exactly as it was when
 * the context went away, and the card offers a retry only while one is left.
 */
export function handleError(state, { kind = 'context', chapter = state.chapter, message = '' } = {}) {
  const allowed = new Set(['setup', 'asset', 'context']);
  if (!allowed.has(kind)) throw new TypeError(`handleError: unknown kind ${kind}`);
  state.phase = 'lost';
  state.kind = kind;
  state.chapter = Math.max(0, Math.round(Number(chapter) || 0));
  state.message = String(message);
  state.terminal = state.attempt >= state.maxRetries;
  return state;
}

/** The readable card: what happened, what is kept, and what can be done. */
export function cardFor(state) {
  if (state.phase === 'running') return null;
  const kept = `Chapter ${state.chapter + 1} is kept.`;
  const what = state.kind === 'context'
    ? 'The graphics context stopped, so the canvas can no longer draw.'
    : state.kind === 'asset'
      ? 'The type atlas did not load, so the canvas has nothing to draw with.'
      : 'The WebGL setup failed, so the canvas could not start.';
  const title = state.terminal ? 'The view stopped again' : 'The view stopped';
  const body = state.terminal
    ? `${what} ${kept} Retrying this session would loop, so this time the static reading page is the way on.`
    : `${what} ${kept} You can try once more, or read the same content on the static page.`;
  return {
    title,
    body,
    kept,
    retry: state.phase === 'lost' && !state.terminal,
    read: true,
    chapter: state.chapter,
    kind: state.kind,
    terminal: state.terminal,
  };
}

/**
 * The retry: the same chapter URL, rebuilt from scratch. Renderer, programs,
 * textures and targets are all recreated by the cold boot, and the first frame
 * is the deterministic one for that chapter.
 */
export function retry(state) {
  if (state.phase !== 'lost') return null;
  if (state.terminal) return null;
  state.phase = 'restoring';
  state.attempt += 1;
  return {
    chapter: state.chapter,
    href: hrefFor(state.chapter),
    steps: [...REBUILD_STEPS],
  };
}

/** A successful restore lands on the same chapter, not a default one. */
export function restored(state, chapter = state.chapter) {
  if (state.phase !== 'restoring') throw new Error('restored: nothing is restoring');
  state.phase = 'running';
  state.chapter = Math.max(0, Math.round(Number(chapter) || 0));
  state.kind = '';
  state.message = '';
  return state;
}

/** The attempt count that should survive a reload, in one small value. */
export function attemptFromStorage(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.min(9, Math.round(parsed)) : 0;
}

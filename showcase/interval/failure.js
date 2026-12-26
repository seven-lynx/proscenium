// Failure, retry and the two honest unknowns: a figure that did not arrive, and a reading the
// log cannot check. Pure so the route code and the test read the same budget.

export const RETRY_LIMIT = 3;

export function retryState(used, limit = RETRY_LIMIT) {
  const count = Math.max(0, Math.floor(Number(used) || 0));
  const remaining = Math.max(0, limit - count);
  return {
    used: count,
    remaining,
    canRetry: remaining > 0,
    showRetry: remaining > 0,
    exhausted: remaining === 0,
  };
}

/** A row that cannot be checked is printed as unknown, never omitted: a log with a gap is a log. */
export function signatureCell(signature) {
  return typeof signature === 'string' && signature.trim() !== '' ? signature : 'unknown';
}

/** What the field shows when a scene is missing: the backdrop's layer count, not a colour. */
export function backdropLayers(stationId) {
  const layers = {
    one: 3,
    two: 3,
    three: 3,
    four: 4,
    log: 4,
  };
  return layers[stationId] ?? 3;
}

/** A forced failure's stages, so the card is exercised in the same order a real one arrives. */
export function failureStage({ contextLost = false, programFailed = false, noContext = false } = {}) {
  if (noContext) return 'backdrop';
  if (contextLost) return 'restore';
  if (programFailed) return 'retry';
  return 'none';
}

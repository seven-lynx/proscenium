// Counterform's ladder, as docs/site-parity.md rules it: downgrade tier by tier,
// and with no usable context serve the shipped static twin at the same URL.
// Never redirect. The cheapest levers go first: the device pixel ratio, then the
// glyph budget, then the post stages, then ambient motion. The twin is the last
// rung and it is a page, not an error.

export const LADDER = Object.freeze(['high', 'medium', 'low', 'twin']);

export const LEVERS = Object.freeze(['dprCap', 'glyphBudget', 'postStages', 'ambient']);

export const PLANS = Object.freeze({
  high: Object.freeze({ tier: 'high', dprCap: 2.5, fieldColumns: 10, postStages: 2, ambient: true, canvas: true }),
  medium: Object.freeze({ tier: 'medium', dprCap: 1.75, fieldColumns: 8, postStages: 1, ambient: true, canvas: true }),
  low: Object.freeze({ tier: 'low', dprCap: 1.25, fieldColumns: 6, postStages: 0, ambient: false, canvas: true }),
  twin: Object.freeze({ tier: 'twin', dprCap: 1, fieldColumns: 0, postStages: 0, ambient: false, canvas: false }),
});

export function planFor(tier) {
  const plan = PLANS[tier];
  if (!plan) throw new RangeError(`planFor: unknown tier ${tier}`);
  return plan;
}

/** The next rung down, or the same tier at the bottom. */
export function degrade(tier) {
  const index = LADDER.indexOf(tier);
  if (index < 0) throw new RangeError(`degrade: unknown tier ${tier}`);
  return LADDER[Math.min(LADDER.length - 1, index + 1)];
}

/**
 * Pick the starting tier from the context the page actually got. A software
 * renderer is not a tier: it is the twin, because a software frame is never a
 * performance number and the page must still be readable.
 */
export function chooseTier({ maxTextureSize = 0, renderer = '', software = false } = {}) {
  if (software || /swiftshader|llvmpipe|software|warp/i.test(String(renderer))) return 'twin';
  if (!(maxTextureSize >= 1024)) return 'twin';
  if (maxTextureSize < 2048) return 'low';
  if (maxTextureSize < 4096) return 'medium';
  return 'high';
}

/** Every rung from a starting tier down, ending at the twin. */
export function ladderFrom(tier) {
  const index = LADDER.indexOf(tier);
  if (index < 0) throw new RangeError(`ladderFrom: unknown tier ${tier}`);
  return LADDER.slice(index);
}

/** Whether a rung draws a canvas at all. */
export function usesCanvas(tier) {
  return planFor(tier).canvas === true;
}

/** The tier the page starts at, with the reason a test can print. */
export function startTier(caps) {
  const tier = chooseTier(caps);
  return { tier, plan: planFor(tier), ladder: ladderFrom(tier), reason: caps?.software ? 'software-renderer' : 'context-limits' };
}

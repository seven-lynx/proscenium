// Dry Lake v2 tiers: the raymarch's step budget and the passes it may run.
//
// The direction's order is 96 steps and a soft shadow high, 64 and analytic contact darkening mid,
// 40 with no shadow and no grain low, and the line plate when there is no usable GL context. The
// step counts are the direction's; epsilon and the AO taps are the toolkit's (`./sdf`, `./ao`), and
// `./post` says which passes exist. This module maps a device to one rung and states what it runs.

import { resolveSdfTier } from '../../src/sdf/index.js';
import { resolveAoTier } from '../../src/ao/index.js';
import { passesFor } from '../../src/post/index.js';

export const ORDER = Object.freeze(['high', 'mid', 'low']);

/** A renderer string that is software is no renderer: the line plate, never a raymarch. */
export const SOFTWARE = /swiftshader|llvmpipe|softpipe|software rasterizer|microsoft basic render|warp/i;

/**
 * Pick a rung. A software renderer gets `none`; less than a 4096 texture or a device pixel ratio
 * over 2 gets `low`; everything else on the pinned GPU gets `high`. There is no redirect: the page
 * is the same document on every rung.
 */
export function pickTier({ renderer = '', maxTexture = 16384, dpr = 1 } = {}) {
  if (!renderer || SOFTWARE.test(renderer)) return 'none';
  if (!(maxTexture >= 4096) || !(dpr > 0) || dpr > 2) return 'low';
  return 'high';
}

/** The plan one rung runs, with every number taken from the toolkit that owns it. */
export function tierPlan(tier = 'high') {
  const rung = ORDER.includes(tier) ? tier : 'low';
  const sdf = resolveSdfTier(rung === 'high' ? 'high' : rung === 'mid' ? 'medium' : 'low');
  const ao = resolveAoTier(rung === 'high' ? 'high' : rung === 'mid' ? 'medium' : 'low');
  const passes = passesFor(rung === 'high' ? 'high' : rung === 'mid' ? 'medium' : 'low');
  return {
    tier: rung,
    steps: rung === 'high' ? 96 : rung === 'mid' ? 64 : 40,
    epsilon: sdf.epsilon,
    maxDistance: sdf.maxDistance,
    aoTaps: ao.taps ?? 0,
    shadow: rung === 'high',
    grain: rung === 'high',
    passes: Array.isArray(passes) ? passes.length : 0,
    dprCap: rung === 'high' ? 1.75 : rung === 'mid' ? 1.5 : 1.25,
  };
}

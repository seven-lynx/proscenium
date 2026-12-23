// Proscenium tier resolution: downgrade-only quality, DPR caps and context limits as pure
// functions over signals, so node:test proves them without a browser or renderer.

const RANK = { low: 0, medium: 1, high: 2 };
export const HYSTERESIS = 30;
const FRAME_MEDIUM_MS = 12, FRAME_LOW_MS = 22, PIXEL_BUDGET = 4_000_000;
const MAX_TEXTURE_SIZE = 0x0d33, MAX_TEXTURE_UNITS = 0x8872, MAX_COMBINED_TEXTURE_UNITS = 0x8b4d;
const lower = (a, b) => (RANK[a] <= RANK[b] ? a : b);
const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
const pos = (v, fallback) => (num(v, 0) > 0 ? num(v, 0) : fallback);

/** Read context limits; a missing context yields conservative defaults. */
export function contextLimits(gl) {
  const read = (c) => { try { return pos(gl?.getParameter?.(c), 0); } catch { return 0; } };
  return {
    maxTextureSize: read(MAX_TEXTURE_SIZE) || 2048,
    maxTextureUnits: read(MAX_TEXTURE_UNITS) || read(MAX_COMBINED_TEXTURE_UNITS) || 8,
  };
}

/** Downgrade-only tier resolution with frame-cost hysteresis. */
export function resolveTier(signals = {}) {
  const previous = signals.previous ?? {};
  const prevQuality = RANK[previous.quality] !== undefined ? previous.quality : 'high';
  const requestedDpr = Math.max(1, num(signals.dpr, 1));
  const prevDpr = Math.max(1, num(previous.dpr, requestedDpr));
  const maxTextureSize = pos(signals.maxTextureSize, 8192);
  const maxTextureUnits = pos(signals.maxTextureUnits, 16);
  let cap = 'high';
  if (maxTextureSize < 2048 || maxTextureUnits < 8) cap = 'low';
  else if (maxTextureSize < 4096 || maxTextureUnits < 16) cap = 'medium';
  const width = Math.max(1, num(signals.width, 1280));
  const height = Math.max(1, num(signals.height, 720));
  if (width < 480 || height < 320) cap = lower(cap, 'low');
  else if (width <= 1024 || height <= 640) cap = lower(cap, 'medium');
  const area = width * height;
  let dprCap = requestedDpr;
  if (area * requestedDpr * requestedDpr > PIXEL_BUDGET) {
    dprCap = Math.max(1, Math.floor(Math.sqrt(PIXEL_BUDGET / area) * 10) / 10);
  }
  if (Math.max(0, num(signals.frameSamples, 0)) >= HYSTERESIS) {
    const ms = num(signals.avgFrameMs, 0);
    if (ms > FRAME_LOW_MS) cap = lower(cap, 'low');
    else if (ms > FRAME_MEDIUM_MS) cap = lower(cap, 'medium');
  }
  const quality = lower(prevQuality, cap);
  const dpr = Math.min(prevDpr, dprCap);
  const tier = signals.reducedMotion ? 'static'
    : signals.hidden || signals.offscreen || signals.paused ? 'paused' : quality;
  return { tier, quality, dpr };
}

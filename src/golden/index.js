// Opt-in visual regression: golden-frame capture, tolerance compare and
// deterministic diff reports. Plain data only: no three import, no scene
// objects and no DOM writes.

const TYPE = (message) => new TypeError(message);
const RANGE = (message) => new RangeError(message);
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export const GOLDEN_CHANNELS = Object.freeze(['rgb', 'rgba']);

const TIERS = {
  high: { maxWidth: 1920, maxHeight: 1080, maxPixels: 2073600, maxFrames: 24 },
  medium: { maxWidth: 1280, maxHeight: 720, maxPixels: 921600, maxFrames: 12 },
  low: { maxWidth: 640, maxHeight: 360, maxPixels: 230400, maxFrames: 6 },
};

function optionsOf(value, name) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw TYPE(`${name}: options must be an object`);
  }
  return value;
}

function booleanOf(value, name) {
  if (typeof value !== 'boolean') {
    throw TYPE(`${name} must be a boolean`);
  }
  return value;
}

function number(value, name) {
  if (!finite(value)) {
    throw TYPE(`${name} must be a finite number`);
  }
  return value;
}

function positiveInteger(value, name) {
  if (!Number.isInteger(value) || value <= 0) {
    throw TYPE(`${name} must be a positive integer`);
  }
  return value;
}

function bytesOf(value, name) {
  if (value instanceof Uint8Array || value instanceof Uint8ClampedArray) {
    return new Uint8Array(value);
  }
  if (Array.isArray(value)) {
    const out = new Uint8Array(value.length);
    for (let i = 0; i < value.length; i += 1) {
      const byte = value[i];
      if (!Number.isInteger(byte) || byte < 0 || byte > 255) {
        throw TYPE(`${name} must hold integers from 0 to 255`);
      }
      out[i] = byte;
    }
    return out;
  }
  throw TYPE(`${name} must be a Uint8Array, Uint8ClampedArray or an array of bytes`);
}

function viewOf(value, name) {
  if (value instanceof Uint8Array || value instanceof Uint8ClampedArray) return value;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const byte = value[i];
      if (!Number.isInteger(byte) || byte < 0 || byte > 255) {
        throw TYPE(`${name} must hold integers from 0 to 255`);
      }
    }
    return Uint8Array.from(value);
  }
  throw TYPE(`${name} must be a Uint8Array, Uint8ClampedArray or an array of bytes`);
}

function qualityOf(tier) {
  const value = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  if (value === 'medium' || value === 'low') return value;
  if (value === 'static' || value === 'paused' || value === 'unavailable') return 'low';
  return 'high';
}

function hashBytes(width, height, channels, pixels) {
  let hash = 0x811c9dc5;
  const mix = (byte) => {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  };
  mix(width & 255);
  mix((width >>> 8) & 255);
  mix(height & 255);
  mix((height >>> 8) & 255);
  mix(channels === 'rgba' ? 4 : 3);
  for (let i = 0; i < pixels.length; i += 1) mix(pixels[i]);
  return hash.toString(16).padStart(8, '0');
}

function frameOf(value, name) {
  const frame = optionsOf(value, name);
  const width = positiveInteger(frame.width, `${name}.width`);
  const height = positiveInteger(frame.height, `${name}.height`);
  const pixels = viewOf(frame.pixels, `${name}.pixels`);
  const total = width * height;
  const inferred = pixels.length === total * 4 ? 'rgba' : pixels.length === total * 3 ? 'rgb' : '';
  if (frame.channels === undefined) {
    if (inferred === '') {
      throw RANGE(`${name}.pixels length ${pixels.length} must be ${total} pixels in rgb or rgba`);
    }
    return { width, height, channels: inferred, pixels };
  }
  if (!GOLDEN_CHANNELS.includes(frame.channels)) {
    throw TYPE(`${name}.channels must be rgb or rgba`);
  }
  const expected = total * (frame.channels === 'rgba' ? 4 : 3);
  if (pixels.length !== expected) {
    throw RANGE(`${name}.pixels length ${pixels.length} must be ${expected} for ${frame.channels}`);
  }
  return { width, height, channels: frame.channels, pixels };
}

/** Resolve tier budgets for golden frames and their count; unknown tiers fall back to high. */
export function resolveGoldenTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxWidth, maxHeight, maxPixels, maxFrames } = TIERS[quality];
  return { quality, maxWidth, maxHeight, maxPixels, maxFrames, enabled: true };
}

/** Validated and clamped visual-regression descriptor: tolerance, ratio and pixel budgets. */
export function goldenSettings(options = {}) {
  const opts = optionsOf(options, 'goldenSettings');
  return {
    tolerance: opts.tolerance === undefined
      ? 2
      : Math.floor(clamp(number(opts.tolerance, 'goldenSettings: tolerance'), 0, 255)),
    maxRatio: opts.maxRatio === undefined
      ? 0
      : clamp(number(opts.maxRatio, 'goldenSettings: maxRatio'), 0, 1),
    maxDiffPixels: opts.maxDiffPixels === undefined || opts.maxDiffPixels === null
      ? null
      : Math.max(0, Math.floor(number(opts.maxDiffPixels, 'goldenSettings: maxDiffPixels'))),
    includeAlpha: opts.includeAlpha === undefined
      ? true
      : booleanOf(opts.includeAlpha, 'goldenSettings: includeAlpha'),
    diffMask: opts.diffMask === undefined
      ? true
      : booleanOf(opts.diffMask, 'goldenSettings: diffMask'),
  };
}

/** Capture one frame as a golden record: dimensions, channels, bytes, hash and a pixels copy. */
export function captureFrame(pixels, width, height, options = {}) {
  const opts = optionsOf(options, 'captureFrame');
  const w = positiveInteger(width, 'captureFrame: width');
  const h = positiveInteger(height, 'captureFrame: height');
  const tier = resolveGoldenTier(opts.tier);
  if (w > tier.maxWidth || h > tier.maxHeight || w * h > tier.maxPixels) {
    throw RANGE(
      `captureFrame: ${w}x${h} exceeds the ${tier.quality} tier budget `
      + `${tier.maxWidth}x${tier.maxHeight} and ${tier.maxPixels} pixels`,
    );
  }
  const data = bytesOf(pixels, 'captureFrame: pixels');
  const total = w * h;
  const channels = data.length === total * 4 ? 'rgba' : data.length === total * 3 ? 'rgb' : '';
  if (channels === '') {
    throw RANGE(`captureFrame: pixels length ${data.length} must be ${total} pixels in rgb or rgba`);
  }
  return {
    width: w,
    height: h,
    channels,
    bytes: data.length,
    hash: hashBytes(w, h, channels, data),
    pixels: data,
  };
}

/** One deterministic golden row for a verify or measure output line. */
export function goldenRow(frame) {
  const f = frameOf(frame, 'goldenRow');
  const hash = hashBytes(f.width, f.height, f.channels, f.pixels);
  return `golden ${f.width}x${f.height} ${f.channels} ${f.pixels.length} B hash ${hash}`;
}

/** Compare an actual frame against an expected golden frame within tolerance budgets. */
export function compareGolden(actual, expected, options = {}) {
  const a = frameOf(actual, 'compareGolden: actual');
  const e = frameOf(expected, 'compareGolden: expected');
  const settings = goldenSettings(options);
  const total = a.width * a.height;
  const base = {
    width: a.width,
    height: a.height,
    channels: a.channels,
    expectedWidth: e.width,
    expectedHeight: e.height,
    expectedChannels: e.channels,
    tolerance: settings.tolerance,
    maxRatio: settings.maxRatio,
    maxDiffPixels: settings.maxDiffPixels,
    includeAlpha: settings.includeAlpha,
  };
  if (a.width !== e.width || a.height !== e.height || a.channels !== e.channels) {
    return {
      ...base,
      pass: false,
      shapeMismatch: true,
      totalPixels: total,
      changedPixels: total,
      ratio: 1,
      maxDelta: 255,
      meanDelta: 255,
      bbox: null,
      diffMask: null,
    };
  }
  const stride = a.channels === 'rgba' ? 4 : 3;
  const compared = settings.includeAlpha ? stride : 3;
  const mask = settings.diffMask ? new Uint8Array(total) : null;
  let changed = 0;
  let maxDelta = 0;
  let totalDelta = 0;
  let minX = a.width;
  let minY = a.height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < a.height; y += 1) {
    for (let x = 0; x < a.width; x += 1) {
      const pixel = y * a.width + x;
      let pixelMax = 0;
      for (let c = 0; c < compared; c += 1) {
        const index = pixel * stride + c;
        const delta = Math.abs(a.pixels[index] - e.pixels[index]);
        totalDelta += delta;
        if (delta > pixelMax) pixelMax = delta;
      }
      if (pixelMax > maxDelta) maxDelta = pixelMax;
      if (pixelMax > settings.tolerance) {
        changed += 1;
        if (mask !== null) mask[pixel] = 1;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  const ratio = changed / total;
  const withinPixels = settings.maxDiffPixels === null || changed <= settings.maxDiffPixels;
  return {
    ...base,
    pass: withinPixels && ratio <= settings.maxRatio,
    shapeMismatch: false,
    totalPixels: total,
    changedPixels: changed,
    ratio,
    maxDelta,
    meanDelta: totalDelta / (total * compared),
    bbox: changed === 0 ? null : { minX, minY, maxX, maxY },
    diffMask: mask,
  };
}

/** Deterministic diff report: one row, stable report lines and the compare result. */
export function diffReport(actual, expected, options = {}) {
  const result = compareGolden(actual, expected, options);
  const bboxText = result.bbox === null
    ? 'none'
    : `${result.bbox.minX},${result.bbox.minY}-${result.bbox.maxX},${result.bbox.maxY}`;
  const row = `golden diff ${result.changedPixels}/${result.totalPixels} ratio ${result.ratio.toFixed(6)}`
    + ` maxDelta ${result.maxDelta} meanDelta ${result.meanDelta.toFixed(3)} bbox ${bboxText}`
    + ` ${result.pass ? 'pass' : 'fail'}`;
  const pixelsBudget = result.maxDiffPixels === null ? 'none' : result.maxDiffPixels;
  const lines = [
    `frame actual ${result.width}x${result.height} ${result.channels}`
      + ` vs expected ${result.expectedWidth}x${result.expectedHeight} ${result.expectedChannels}`,
    `settings tolerance ${result.tolerance} maxRatio ${result.maxRatio}`
      + ` maxDiffPixels ${pixelsBudget} includeAlpha ${result.includeAlpha}`,
    `changed ${result.changedPixels}/${result.totalPixels} ratio ${result.ratio.toFixed(6)}`,
    `deltas max ${result.maxDelta} mean ${result.meanDelta.toFixed(3)}`,
    `bbox ${bboxText}`,
    `verdict ${result.pass ? 'pass' : 'fail'}${result.shapeMismatch ? ' shape-mismatch' : ''}`,
  ];
  return { pass: result.pass, row, lines, text: lines.join('\n'), result };
}

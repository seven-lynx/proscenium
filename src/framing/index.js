// Opt-in responsive framing module: aspect-ratio focal points, crop anchors and
// DOM safe-area descriptors with tier resolution budgets and reduced-motion
// static framing for callers that own their camera. Plain data only: no three
// import, no camera wrapper and no DOM access.

const TYPE = (message) => new TypeError(message);
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export const FRAMING_ANCHORS = Object.freeze(['center', 'top', 'bottom', 'left', 'right', 'focal']);

const TIERS = {
  high: { maxAspects: 8, maxSafeAreas: 16, maxInsetPx: 48, resolution: 3840 },
  medium: { maxAspects: 4, maxSafeAreas: 8, maxInsetPx: 32, resolution: 2560 },
  low: { maxAspects: 2, maxSafeAreas: 4, maxInsetPx: 16, resolution: 1920 },
};

function optionsOf(value, name) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw TYPE(`${name}: options must be an object`);
  }
  return value;
}

function number(value, name) {
  if (!finite(value)) throw TYPE(`${name} must be a finite number`);
  return value;
}

function positive(value, name) {
  const numeric = number(value, name);
  if (numeric <= 0) throw TYPE(`${name} must be a finite number greater than 0`);
  return numeric;
}

function boolean(value, name) {
  if (typeof value !== 'boolean') throw TYPE(`${name} must be a boolean`);
  return value;
}

function sizeOf(value, name) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw TYPE(`${name} must be an object with width and height`);
  }
  return {
    width: positive(value.width, `${name}.width`),
    height: positive(value.height, `${name}.height`),
  };
}

function qualityOf(tier) {
  const value = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  if (value === 'medium' || value === 'low') return value;
  if (value === 'static' || value === 'paused' || value === 'unavailable') return 'low';
  return 'high';
}

function settingsOf(options, name) {
  const raw = options.settings === undefined
    ? options
    : optionsOf(options.settings, `${name}: settings`);
  return framingSettings(raw);
}

/** Resolve tier budgets for responsive framing; unknown tiers fall back to high. */
export function resolveFramingTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxAspects, maxSafeAreas, maxInsetPx, resolution } = TIERS[quality];
  return { quality, maxAspects, maxSafeAreas, maxInsetPx, resolution, enabled: true };
}

/**
 * Parse an aspect ratio: a positive number, a numeric string, or a "W:H", "W/H"
 * or "WxH" pair. Returns the width divided by height.
 */
export function parseAspect(value, name = 'parseAspect: aspect') {
  if (typeof value === 'number') return positive(value, name);
  if (typeof value !== 'string') {
    throw TYPE(`${name} must be a positive number or an aspect string`);
  }
  const text = value.trim();
  const pair = text.match(/^(\d*\.?\d+)\s*[:/xX]\s*(\d*\.?\d+)$/);
  if (pair) {
    return positive(Number(pair[1]), name) / positive(Number(pair[2]), name);
  }
  if (/^\d*\.?\d+$/.test(text)) return positive(Number(text), name);
  throw TYPE(`${name} must be a positive number or a W:H, W/H or WxH string`);
}

/**
 * Validated and clamped framing descriptor: aspect ratio, focal point, crop
 * anchor, zoom, safe-area inset and minimum DOM target size. Numeric fields
 * clamp to safe ranges and non-number values throw.
 */
export function framingSettings(options = {}) {
  const opts = optionsOf(options, 'framingSettings');
  const rawAspect = opts.aspect === undefined ? 16 / 9 : parseAspect(opts.aspect, 'framingSettings: aspect');
  const anchor = opts.anchor === undefined ? 'focal' : opts.anchor;
  if (!FRAMING_ANCHORS.includes(anchor)) {
    throw TYPE(`framingSettings: anchor must be one of ${FRAMING_ANCHORS.join(', ')}`);
  }
  return {
    aspect: clamp(rawAspect, 0.2, 5),
    focalX: clamp(opts.focalX === undefined ? 0.5 : number(opts.focalX, 'framingSettings: focalX'), 0, 1),
    focalY: clamp(opts.focalY === undefined ? 0.5 : number(opts.focalY, 'framingSettings: focalY'), 0, 1),
    anchor,
    zoom: clamp(opts.zoom === undefined ? 1 : number(opts.zoom, 'framingSettings: zoom'), 1, 4),
    safeInset: clamp(opts.safeInset === undefined ? 0 : number(opts.safeInset, 'framingSettings: safeInset'), 0, 96),
    minTargetPx: clamp(opts.minTargetPx === undefined ? 44 : number(opts.minTargetPx, 'framingSettings: minTargetPx'), 0, 96),
  };
}

/**
 * Cover-crop `source` ({ width, height }) to the configured aspect around the
 * focal point or anchor, with zoom and bounds clamping. Returns the crop window
 * in source pixels.
 */
export function cropRect(source, options = {}) {
  const size = sizeOf(source, 'cropRect: source');
  const opts = optionsOf(options, 'cropRect');
  const cfg = settingsOf(opts, 'cropRect');
  const sourceAspect = size.width / size.height;
  let width;
  let height;
  if (sourceAspect >= cfg.aspect) {
    height = size.height;
    width = size.height * cfg.aspect;
  } else {
    width = size.width;
    height = size.width / cfg.aspect;
  }
  width /= cfg.zoom;
  height /= cfg.zoom;
  let centreX;
  let centreY;
  if (cfg.anchor === 'top') {
    centreX = size.width / 2;
    centreY = height / 2;
  } else if (cfg.anchor === 'bottom') {
    centreX = size.width / 2;
    centreY = size.height - height / 2;
  } else if (cfg.anchor === 'left') {
    centreX = width / 2;
    centreY = size.height / 2;
  } else if (cfg.anchor === 'right') {
    centreX = size.width - width / 2;
    centreY = size.height / 2;
  } else if (cfg.anchor === 'center') {
    centreX = size.width / 2;
    centreY = size.height / 2;
  } else {
    centreX = cfg.focalX * size.width;
    centreY = cfg.focalY * size.height;
  }
  return {
    x: clamp(centreX - width / 2, 0, size.width - width),
    y: clamp(centreY - height / 2, 0, size.height - height),
    width,
    height,
    aspect: cfg.aspect,
    sourceWidth: size.width,
    sourceHeight: size.height,
    anchor: cfg.anchor,
    focalX: cfg.focalX,
    focalY: cfg.focalY,
    zoom: cfg.zoom,
  };
}

function insetsOf(value, cfg, cap, name) {
  const raw = value === undefined ? {} : value;
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw TYPE(`${name} must be an object`);
  }
  const sides = {};
  let capped = false;
  for (const key of ['top', 'right', 'bottom', 'left']) {
    const requested = raw[key] === undefined ? cfg.safeInset : raw[key];
    if (!finite(requested)) throw TYPE(`${name}.${key} must be a finite number`);
    if (requested > cap) capped = true;
    sides[key] = clamp(requested, 0, cap);
  }
  return { ...sides, capped };
}

/**
 * DOM safe-area rect from a viewport ({ width, height }) and per-side insets,
 * each capped by the tier inset budget. Reports the capped flag, area and
 * whether the area still meets the minimum DOM target size.
 */
export function safeArea(viewport, insets = {}, options = {}) {
  const size = sizeOf(viewport, 'safeArea: viewport');
  const opts = optionsOf(options, 'safeArea');
  const tier = resolveFramingTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'safeArea');
  const edges = insetsOf(insets, cfg, tier.maxInsetPx, 'safeArea: insets');
  const width = Math.max(0, size.width - edges.left - edges.right);
  const height = Math.max(0, size.height - edges.top - edges.bottom);
  return {
    x: edges.left,
    y: edges.top,
    width,
    height,
    top: edges.top,
    right: edges.right,
    bottom: edges.bottom,
    left: edges.left,
    viewportWidth: size.width,
    viewportHeight: size.height,
    area: width * height,
    maxInsetPx: tier.maxInsetPx,
    capped: edges.capped,
    minTargetPx: cfg.minTargetPx,
    meetsTarget: width >= cfg.minTargetPx && height >= cfg.minTargetPx,
    tier: tier.quality,
  };
}

/**
 * Fit a target box ({ width, height }) into the crop window at vertical
 * `fov` degrees: returns the fit axis, horizontal FOV, camera distance, crop and
 * safe area and the tier resolution budget.
 */
export function frameCamera(viewport, target, options = {}) {
  const size = sizeOf(viewport, 'frameCamera: viewport');
  const box = sizeOf(target, 'frameCamera: target');
  const opts = optionsOf(options, 'frameCamera');
  const tier = resolveFramingTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'frameCamera');
  const fov = clamp(
    opts.fov === undefined ? 45 : number(opts.fov, 'frameCamera: fov'),
    1,
    179,
  );
  const crop = cropRect(size, {
    aspect: cfg.aspect,
    focalX: cfg.focalX,
    focalY: cfg.focalY,
    anchor: cfg.anchor,
    zoom: cfg.zoom,
  });
  const safe = safeArea(size, opts.insets, {
    tier: tier.quality,
    safeInset: cfg.safeInset,
    minTargetPx: cfg.minTargetPx,
  });
  const viewAspect = crop.width / crop.height;
  const targetAspect = box.width / box.height;
  const fit = targetAspect >= viewAspect ? 'width' : 'height';
  const tanVertical = Math.tan((fov * Math.PI) / 360);
  const tanHorizontal = tanVertical * viewAspect;
  const distance = fit === 'width'
    ? (box.width / 2) / tanHorizontal
    : (box.height / 2) / tanVertical;
  return {
    tier: tier.quality,
    aspect: cfg.aspect,
    viewAspect,
    targetAspect,
    fit,
    fov,
    hfov: (Math.atan(tanHorizontal) * 360) / Math.PI,
    distance,
    crop,
    safe,
    focalX: cfg.focalX,
    focalY: cfg.focalY,
    anchor: cfg.anchor,
    zoom: cfg.zoom,
    resolution: tier.resolution,
  };
}

/**
 * Deterministic verify row for a viewport: tier, aspect, anchor and focal
 * point, crop and safe-area geometry, minimum-target pass flag and, when a
 * `target` box is given, the fit axis, FOV and camera distance.
 */
export function framingRow(viewport, options = {}) {
  const size = sizeOf(viewport, 'framingRow: viewport');
  const opts = optionsOf(options, 'framingRow');
  const tier = resolveFramingTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'framingRow');
  const crop = cropRect(size, opts);
  const safe = safeArea(size, opts.insets, opts);
  const row = {
    tier: tier.quality,
    aspect: cfg.aspect,
    anchor: cfg.anchor,
    focalX: cfg.focalX,
    focalY: cfg.focalY,
    cropX: crop.x,
    cropY: crop.y,
    cropWidth: crop.width,
    cropHeight: crop.height,
    safeX: safe.x,
    safeY: safe.y,
    safeWidth: safe.width,
    safeHeight: safe.height,
    meetsTarget: safe.meetsTarget,
    ok: safe.meetsTarget,
  };
  if (opts.target !== undefined) {
    const camera = frameCamera(size, opts.target, opts);
    row.fit = camera.fit;
    row.fov = camera.fov;
    row.distance = camera.distance;
  }
  return row;
}

/**
 * Framing rig: holds the current crop, safe area and optional camera frame for
 * a viewport, follows tier, settings, viewport and target changes, holds a
 * static framing under reduced motion, freezes while hidden, and exposes
 * setTier, setSettings, reset, update, snapshot and frame copies.
 */
export function createFramingRig(options = {}) {
  const opts = optionsOf(options, 'createFramingRig');
  let tier = resolveFramingTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = settingsOf(opts, 'createFramingRig');
  let viewport = opts.viewport === undefined
    ? { width: 1440, height: 900 }
    : sizeOf(opts.viewport, 'createFramingRig: viewport');
  let target = opts.target === undefined
    ? null
    : sizeOf(opts.target, 'createFramingRig: target');
  let insets = {};
  if (opts.insets !== undefined) {
    insetsOf(opts.insets, cfg, tier.maxInsetPx, 'createFramingRig: insets');
    insets = { ...opts.insets };
  }
  let fov = clamp(
    opts.fov === undefined ? 45 : number(opts.fov, 'createFramingRig: fov'),
    1,
    179,
  );
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : boolean(opts.reducedMotion, 'createFramingRig: reducedMotion');
  let visible = opts.visible === undefined
    ? true
    : boolean(opts.visible, 'createFramingRig: visible');
  let time = opts.time === undefined ? 0 : number(opts.time, 'createFramingRig: time');
  let updates = 0;

  function compute() {
    const crop = cropRect(viewport, cfg);
    const safe = safeArea(viewport, insets, {
      tier: tier.quality,
      safeInset: cfg.safeInset,
      minTargetPx: cfg.minTargetPx,
    });
    const camera = target === null
      ? null
      : frameCamera(viewport, target, {
        tier: tier.quality,
        aspect: cfg.aspect,
        focalX: cfg.focalX,
        focalY: cfg.focalY,
        anchor: cfg.anchor,
        zoom: cfg.zoom,
        safeInset: cfg.safeInset,
        minTargetPx: cfg.minTargetPx,
        fov,
        insets,
      });
    return { crop, safe, camera };
  }

  function copyFrame() {
    return {
      crop: { ...frame.crop },
      safe: { ...frame.safe },
      camera: frame.camera === null ? null : { ...frame.camera },
    };
  }

  let frame = compute();

  function snapshot() {
    return {
      tier: tier.quality,
      maxAspects: tier.maxAspects,
      maxSafeAreas: tier.maxSafeAreas,
      maxInsetPx: tier.maxInsetPx,
      resolution: tier.resolution,
      aspect: cfg.aspect,
      focalX: cfg.focalX,
      focalY: cfg.focalY,
      anchor: cfg.anchor,
      zoom: cfg.zoom,
      safeInset: cfg.safeInset,
      minTargetPx: cfg.minTargetPx,
      viewport: { width: viewport.width, height: viewport.height },
      target: target === null ? null : { width: target.width, height: target.height },
      fov,
      reducedMotion,
      visible,
      frozen: reducedMotion || !visible,
      time,
      updates,
      frame: copyFrame(),
    };
  }

  function setTier(nextTier) {
    tier = resolveFramingTier(nextTier);
    frame = compute();
    return { ...tier };
  }

  function setSettings(next) {
    cfg = framingSettings(optionsOf(next, 'createFramingRig.setSettings'));
    frame = compute();
    return { ...cfg };
  }

  function reset() {
    time = 0;
    updates = 0;
    frame = compute();
    return snapshot();
  }

  function update(dt, state = {}) {
    const seconds = number(dt, 'createFramingRig.update: dt');
    if (seconds < 0) throw TYPE('createFramingRig.update: dt must be at least 0');
    const states = optionsOf(state, 'createFramingRig.update');
    if (states.tier !== undefined) tier = resolveFramingTier(states.tier);
    if (states.settings !== undefined) {
      cfg = framingSettings(optionsOf(states.settings, 'createFramingRig.update: settings'));
    }
    if (states.reducedMotion !== undefined) {
      reducedMotion = boolean(states.reducedMotion, 'createFramingRig.update: reducedMotion');
    }
    if (states.visible !== undefined) {
      visible = boolean(states.visible, 'createFramingRig.update: visible');
    }
    if (states.viewport !== undefined) {
      viewport = sizeOf(states.viewport, 'createFramingRig.update: viewport');
    }
    if (states.target !== undefined) {
      target = states.target === null
        ? null
        : sizeOf(states.target, 'createFramingRig.update: target');
    }
    if (states.insets !== undefined) {
      insetsOf(states.insets, cfg, tier.maxInsetPx, 'createFramingRig.update: insets');
      insets = { ...states.insets };
    }
    if (states.fov !== undefined) {
      fov = clamp(number(states.fov, 'createFramingRig.update: fov'), 1, 179);
    }
    if (reducedMotion) {
      time = 0;
      if (visible) frame = compute();
    } else if (visible) {
      time += Math.min(seconds, 0.05);
      updates += 1;
      frame = compute();
    }
    return snapshot();
  }

  return {
    setTier,
    setSettings,
    reset,
    update,
    state: snapshot,
    snapshot,
    frame: copyFrame,
    get tier() { return tier.quality; },
    get maxAspects() { return tier.maxAspects; },
    get maxInsetPx() { return tier.maxInsetPx; },
    get resolution() { return tier.resolution; },
    get aspect() { return cfg.aspect; },
    get anchor() { return cfg.anchor; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get frozen() { return reducedMotion || !visible; },
    get time() { return time; },
    get updates() { return updates; },
  };
}

// Opt-in DOM-to-WebGL bridge: tier plane and cadence budgets, clamped overscan
// and smoothing, centered y-up rect projection, pixel-true camera distance,
// CSS-token to uniform parsing and a tracked-element bridge whose sync reads
// each element's rect once, culls outside the viewport plus overscan and caps
// planes nearest to center first. Plain data only: no three import, no scene
// objects and no DOM writes, so the DOM stays readable.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const TIERS = {
  high: { maxPlanes: 64, syncCadence: 1 },
  medium: { maxPlanes: 32, syncCadence: 1 },
  low: { maxPlanes: 12, syncCadence: 2 },
};

function qualityOf(tier) {
  const value = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  if (value === 'medium' || value === 'low') return value;
  if (value === 'static' || value === 'paused' || value === 'unavailable') return 'low';
  return 'high';
}

function number(value, name) {
  if (!finite(value)) {
    throw TYPE(`${name} must be a finite number`);
  }
  return value;
}

function booleanOf(value, name) {
  if (typeof value !== 'boolean') {
    throw TYPE(`${name} must be a boolean`);
  }
  return value;
}

function optionsOf(value, name) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw TYPE(`${name}: options must be an object`);
  }
  return value;
}

function bounded(value, fallback, min, max, name) {
  return value === undefined ? fallback : clamp(number(value, name), min, max);
}

function viewportOf(value, name) {
  const viewport = optionsOf(value, name);
  const width = number(viewport.width, `${name}: width`);
  const height = number(viewport.height, `${name}: height`);
  if (!(width > 0)) {
    throw TYPE(`${name}: width must be greater than 0`);
  }
  if (!(height > 0)) {
    throw TYPE(`${name}: height must be greater than 0`);
  }
  return { width, height };
}

function rectOf(value, name) {
  const rect = optionsOf(value, name);
  const left = rect.left === undefined ? rect.x : rect.left;
  const top = rect.top === undefined ? rect.y : rect.top;
  const rawWidth = rect.width === undefined ? rect.w : rect.width;
  const rawHeight = rect.height === undefined ? rect.h : rect.height;
  const width = rawWidth === undefined && rect.right !== undefined ? rect.right - left : rawWidth;
  const height = rawHeight === undefined && rect.bottom !== undefined ? rect.bottom - top : rawHeight;
  const l = number(left, `${name}: left`);
  const t = number(top, `${name}: top`);
  const w = number(width, `${name}: width`);
  const h = number(height, `${name}: height`);
  if (w < 0) {
    throw TYPE(`${name}: width must be at least 0`);
  }
  if (h < 0) {
    throw TYPE(`${name}: height must be at least 0`);
  }
  return { left: l, top: t, width: w, height: h };
}

/** Resolve tier budgets for the bridge module; unknown tiers fall back to high. */
export function resolveBridgeTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxPlanes, syncCadence } = TIERS[quality];
  return {
    quality,
    maxPlanes,
    syncCadence,
    enabled: true,
  };
}

/**
 * Validated and clamped bridge settings: overscan is a viewport fraction added
 * around every edge before culling, smoothing is the retained previous share
 * (0 = exact target each sync, 1 = hold the first projection).
 */
export function bridgeSettings(options = {}) {
  const opts = optionsOf(options, 'bridgeSettings');
  return {
    overscan: bounded(opts.overscan, 0.25, 0, 1, 'bridgeSettings: overscan'),
    smoothing: bounded(opts.smoothing, 0, 0, 1, 'bridgeSettings: smoothing'),
  };
}

/**
 * Project a DOM rect into centered y-up CSS pixel space: x grows right, y
 * grows up, the viewport center is the origin.
 */
export function projectRect(rect, viewport) {
  const r = rectOf(rect, 'projectRect: rect');
  const v = viewportOf(viewport, 'projectRect: viewport');
  return {
    cx: r.left + r.width / 2 - v.width / 2,
    cy: v.height / 2 - (r.top + r.height / 2),
    w: r.width,
    h: r.height,
  };
}

/**
 * Camera distance at which one world unit equals one CSS pixel at z = 0 for a
 * vertical field of view and viewport height.
 */
export function fitCameraDistance(viewportHeight, fovDeg) {
  const height = number(viewportHeight, 'fitCameraDistance: viewportHeight');
  if (!(height > 0)) {
    throw TYPE('fitCameraDistance: viewportHeight must be greater than 0');
  }
  const fov = number(fovDeg, 'fitCameraDistance: fovDeg');
  if (!(fov > 0 && fov < 180)) {
    throw TYPE('fitCameraDistance: fovDeg must be greater than 0 and less than 180');
  }
  const half = (fov * Math.PI) / 360;
  return height / (2 * Math.tan(half));
}

function parseNumberToken(text) {
  if (text.endsWith('%')) {
    const percent = Number(text.slice(0, -1));
    return Number.isFinite(percent) ? percent / 100 : null;
  }
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

const toLinear = (channel) => (
  channel <= 0.04045
    ? channel / 12.92
    : ((channel + 0.055) / 1.055) ** 2.4
);

function parseChannel(part) {
  const text = part.trim();
  if (text === '') return null;
  if (text.endsWith('%')) {
    const percent = Number(text.slice(0, -1));
    if (!Number.isFinite(percent)) return null;
    return clamp(percent / 100, 0, 1);
  }
  const value = Number(text);
  if (!Number.isFinite(value)) return null;
  return clamp(value / 255, 0, 1);
}

function parseColorToken(text) {
  if (text.startsWith('#')) {
    const hex = text.slice(1);
    if (!/^[0-9a-f]+$/i.test(hex)) return null;
    if (hex.length === 3 || hex.length === 4) {
      return [0, 1, 2].map((index) => toLinear(
        Number.parseInt(hex[index] + hex[index], 16) / 255,
      ));
    }
    if (hex.length === 6 || hex.length === 8) {
      return [0, 2, 4].map((index) => toLinear(
        Number.parseInt(hex.slice(index, index + 2), 16) / 255,
      ));
    }
    return null;
  }
  const match = /^rgba?\(([^)]*)\)$/i.exec(text);
  if (!match) return null;
  const parts = match[1].split('/');
  if (parts.length > 2) return null;
  const head = parts[0].trim();
  if (parts.length === 2 && parts[1].trim() === '') return null;
  let channels;
  if (head.includes(',')) {
    channels = head.split(',').map((part) => part.trim());
    if (channels.length === 4) channels = channels.slice(0, 3);
  } else {
    channels = head.split(/\s+/).filter((part) => part !== '');
  }
  if (channels.length !== 3) return null;
  const parsed = channels.map(parseChannel);
  if (parsed.some((channel) => channel === null)) return null;
  return parsed.map(toLinear);
}

function readerOf(read) {
  if (typeof read === 'function') {
    return (token) => read(token);
  }
  if (read !== null && typeof read === 'object' && !Array.isArray(read)) {
    if (typeof read.getPropertyValue === 'function') {
      return (token) => read.getPropertyValue(token);
    }
    return (token) => read[token];
  }
  throw TYPE('tokenUniforms: read must be a function or an object');
}

function uniformSpecOf(uniform, spec) {
  if (typeof uniform !== 'string' || uniform.trim() === '') {
    throw TYPE('tokenUniforms: map keys must be non-empty uniform names');
  }
  const raw = typeof spec === 'string'
    ? { token: spec }
    : optionsOf(spec, `tokenUniforms: ${uniform}`);
  const tokenRaw = raw.token === undefined ? raw.css : raw.token;
  if (typeof tokenRaw !== 'string' || tokenRaw.trim() === '') {
    throw TYPE(`tokenUniforms: ${uniform}: token must be a non-empty string`);
  }
  const token = tokenRaw.startsWith('--') ? tokenRaw : `--${tokenRaw}`;
  let type = raw.type;
  if (type === undefined) {
    type = Array.isArray(raw.fallback) ? 'color' : 'number';
  }
  if (type !== 'number' && type !== 'color' && type !== 'rgb') {
    throw TYPE(`tokenUniforms: ${uniform}: type must be number or color`);
  }
  const kind = type === 'number' ? 'number' : 'color';
  let fallback;
  if (raw.fallback !== undefined) {
    if (kind === 'number') {
      fallback = number(raw.fallback, `tokenUniforms: ${uniform}: fallback`);
    } else {
      if (!Array.isArray(raw.fallback) || raw.fallback.length !== 3) {
        throw TYPE(`tokenUniforms: ${uniform}: color fallback must be a 3-number array`);
      }
      fallback = raw.fallback.map((channel, index) => {
        const value = number(channel, `tokenUniforms: ${uniform}: fallback[${index}]`);
        if (value < 0 || value > 1) {
          throw TYPE(`tokenUniforms: ${uniform}: color fallback must be within 0..1`);
        }
        return value;
      });
    }
  }
  return { token, kind, fallback };
}

/**
 * Bind CSS custom properties to uniform values through an injected reader and
 * a uniform map. Each map entry is `{ token, type, fallback? }` where type is
 * `number` or `color` (`rgb` is an alias); colour values become linear rgb
 * triples. Missing tokens use the fallback, or 0 / [0, 0, 0] without one.
 */
export function tokenUniforms(read, map = {}) {
  const readToken = readerOf(read);
  const specs = optionsOf(map, 'tokenUniforms: map');
  const result = {};
  for (const [uniform, spec] of Object.entries(specs)) {
    const { token, kind, fallback } = uniformSpecOf(uniform, spec);
    const raw = readToken(token);
    const text = raw === undefined || raw === null ? '' : String(raw).trim();
    let value;
    if (text === '') {
      value = fallback === undefined ? (kind === 'number' ? 0 : [0, 0, 0]) : fallback;
    } else if (kind === 'number') {
      const parsed = parseNumberToken(text);
      if (parsed === null) {
        if (fallback === undefined) {
          throw TYPE(`tokenUniforms: ${uniform}: token ${token} is not a finite number`);
        }
        value = fallback;
      } else {
        value = parsed;
      }
    } else {
      const parsed = parseColorToken(text);
      if (parsed === null) {
        if (fallback === undefined) {
          throw TYPE(`tokenUniforms: ${uniform}: token ${token} is not a colour`);
        }
        value = fallback;
      } else {
        value = parsed;
      }
    }
    Object.defineProperty(result, uniform, {
      value: Array.isArray(value) ? [...value] : value,
      enumerable: true,
      configurable: true,
      writable: true,
    });
  }
  return result;
}

const copyPlane = (plane) => ({ ...plane });

const copyPlanes = (planes) => planes.map(copyPlane);

/**
 * Tracked DOM-to-WebGL bridge. `track(id, el)` registers a DOM element without
 * writing to it; `sync()` reads every tracked element's rect exactly once in a
 * batch, projects the readable rects to centered y-up pixel space, culls rects
 * outside the viewport plus overscan and returns at most the tier's max planes
 * nearest to center first. `freeze()` holds the last planes for reduced motion
 * and `refresh()` performs one explicit sync even while frozen. `resize`,
 * `setTier`, `snapshot()` and `destroy()` keep the caller in control of when
 * the expensive read happens.
 */
export function createBridge(options = {}) {
  const opts = optionsOf(options, 'createBridge');
  let view = viewportOf(opts.viewport, 'createBridge: viewport');
  let tier = resolveBridgeTier(opts.tier === undefined ? 'high' : opts.tier);
  if (typeof opts.readRect !== 'function') {
    throw TYPE('createBridge: readRect must be a function');
  }
  const readRect = opts.readRect;
  const settingsSource = opts.settings === undefined
    ? { overscan: opts.overscan, smoothing: opts.smoothing }
    : opts.settings;
  const cfg = bridgeSettings(settingsSource);
  let frozen = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createBridge: reducedMotion');
  let destroyed = false;
  let order = 0;
  let reads = 0;
  let syncs = 0;
  let pending = 0;
  let lastVisible = 0;
  let lastCapped = false;
  let planes = [];
  const tracked = new Map();
  let smoothed = new Map();

  function live(name) {
    if (destroyed) {
      throw TYPE(`createBridge.${name}: bridge has been destroyed`);
    }
  }

  function snapshot() {
    return {
      tier: tier.quality,
      maxPlanes: tier.maxPlanes,
      syncCadence: tier.syncCadence,
      viewport: { ...view },
      overscan: cfg.overscan,
      smoothing: cfg.smoothing,
      frozen,
      destroyed,
      tracked: tracked.size,
      visible: lastVisible,
      capped: lastCapped,
      planes: copyPlanes(planes),
      reads,
      syncs,
    };
  }

  function readPass() {
    const batch = [];
    for (const [id, entry] of tracked) {
      const raw = readRect(entry.el, id);
      reads += 1;
      batch.push({ id, order: entry.order, rect: raw });
    }
    const marginX = cfg.overscan * view.width;
    const marginY = cfg.overscan * view.height;
    const halfW = view.width / 2 + marginX;
    const halfH = view.height / 2 + marginY;
    const candidates = [];
    for (const item of batch) {
      const rect = rectOf(item.rect, `createBridge: readRect(${item.id})`);
      const projected = projectRect(rect, view);
      const visible = projected.cx + projected.w / 2 >= -halfW
        && projected.cx - projected.w / 2 <= halfW
        && projected.cy + projected.h / 2 >= -halfH
        && projected.cy - projected.h / 2 <= halfH;
      if (!visible) continue;
      const distanceSq = projected.cx * projected.cx + projected.cy * projected.cy;
      candidates.push({ id: item.id, order: item.order, projected, distanceSq });
    }
    candidates.sort((left, right) => (
      left.distanceSq - right.distanceSq || left.order - right.order
    ));
    lastVisible = candidates.length;
    lastCapped = candidates.length > tier.maxPlanes;
    const factor = 1 - cfg.smoothing;
    const next = [];
    const nextSmoothed = new Map();
    for (const candidate of candidates.slice(0, tier.maxPlanes)) {
      const target = candidate.projected;
      const previous = smoothed.get(candidate.id);
      const value = cfg.smoothing > 0 && previous !== undefined
        ? {
          cx: previous.cx + (target.cx - previous.cx) * factor,
          cy: previous.cy + (target.cy - previous.cy) * factor,
          w: previous.w + (target.w - previous.w) * factor,
          h: previous.h + (target.h - previous.h) * factor,
        }
        : target;
      nextSmoothed.set(candidate.id, { ...value });
      next.push({
        id: candidate.id,
        cx: value.cx,
        cy: value.cy,
        w: value.w,
        h: value.h,
        distance: Math.sqrt(candidate.distanceSq),
      });
    }
    smoothed = nextSmoothed;
    planes = next;
    pending = tier.syncCadence - 1;
    syncs += 1;
  }

  function track(id, el) {
    live('track');
    if (typeof id !== 'string' || id.trim() === '') {
      throw TYPE('createBridge.track: id must be a non-empty string');
    }
    if (el === null || (typeof el !== 'object' && typeof el !== 'function')) {
      throw TYPE('createBridge.track: element must be an object');
    }
    const existing = tracked.get(id);
    if (existing === undefined) {
      tracked.set(id, { el, order });
      order += 1;
    } else {
      existing.el = el;
    }
    smoothed.delete(id);
    pending = 0;
    return snapshot();
  }

  function untrack(id) {
    live('untrack');
    if (typeof id !== 'string' || id.trim() === '') {
      throw TYPE('createBridge.untrack: id must be a non-empty string');
    }
    if (tracked.delete(id)) {
      smoothed.delete(id);
      planes = planes.filter((plane) => plane.id !== id);
      lastVisible = Math.min(lastVisible, tracked.size);
      lastCapped = lastVisible > tier.maxPlanes;
      pending = 0;
    }
    return snapshot();
  }

  function sync() {
    live('sync');
    if (!frozen) {
      if (pending > 0) {
        pending -= 1;
      } else {
        readPass();
      }
    }
    return copyPlanes(planes);
  }

  function refresh() {
    live('refresh');
    readPass();
    return copyPlanes(planes);
  }

  function resize(viewport) {
    live('resize');
    view = viewportOf(viewport, 'createBridge.resize: viewport');
    smoothed = new Map();
    pending = 0;
    return snapshot();
  }

  function setTier(nextTier) {
    live('setTier');
    tier = resolveBridgeTier(nextTier);
    pending = 0;
    if (planes.length > tier.maxPlanes) {
      planes = planes.slice(0, tier.maxPlanes);
    }
    lastCapped = lastVisible > tier.maxPlanes;
    return { ...tier };
  }

  function freeze(state = true) {
    live('freeze');
    frozen = booleanOf(state, 'createBridge.freeze: frozen');
    pending = 0;
    return snapshot();
  }

  function destroy() {
    if (destroyed) return snapshot();
    destroyed = true;
    tracked.clear();
    smoothed = new Map();
    planes = [];
    lastVisible = 0;
    lastCapped = false;
    pending = 0;
    return snapshot();
  }

  return {
    track,
    untrack,
    sync,
    refresh,
    resize,
    setTier,
    freeze,
    snapshot,
    destroy,
    get tier() { return tier.quality; },
    get maxPlanes() { return tier.maxPlanes; },
    get syncCadence() { return tier.syncCadence; },
    get viewport() { return { ...view }; },
    get overscan() { return cfg.overscan; },
    get smoothing() { return cfg.smoothing; },
    get frozen() { return frozen; },
    get destroyed() { return destroyed; },
  };
}

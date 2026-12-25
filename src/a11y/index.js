// Opt-in accessibility and posters module: a reduced-motion static poster
// descriptor per scene plus focus and pause lifecycle audit helpers. Plain
// data only: no three import, no scene objects and no DOM writes.

const TYPE = (message) => new TypeError(message);
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export const POSTER_FORMATS = Object.freeze(['image/webp', 'image/png', 'image/jpeg']);

const TIERS = {
  high: { maxPosterWidth: 1280, maxPosterHeight: 720, maxPosters: 16, maxFocusStops: 64 },
  medium: { maxPosterWidth: 960, maxPosterHeight: 540, maxPosters: 8, maxFocusStops: 32 },
  low: { maxPosterWidth: 640, maxPosterHeight: 360, maxPosters: 4, maxFocusStops: 16 },
};

const INTERACTIVE = new Set(['a', 'button', 'input', 'select', 'textarea', 'summary']);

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

function nonNegative(value, name) {
  const numeric = number(value, name);
  if (numeric < 0) {
    throw TYPE(`${name} must be a finite number at least 0`);
  }
  return numeric;
}

function positive(value, name) {
  const numeric = number(value, name);
  if (numeric <= 0) {
    throw TYPE(`${name} must be a positive finite number`);
  }
  return numeric;
}

function formatOf(value, name) {
  if (typeof value !== 'string') {
    throw TYPE(`${name} must be a poster format string`);
  }
  const normalized = value.trim().toLowerCase();
  if (!POSTER_FORMATS.includes(normalized)) {
    throw TYPE(`${name} must be image/webp, image/png or image/jpeg`);
  }
  return normalized;
}

function qualityOf(tier) {
  const value = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  if (value === 'medium' || value === 'low') return value;
  if (value === 'static' || value === 'paused' || value === 'unavailable') return 'low';
  return 'high';
}

/** Resolve tier budgets for posters and focus audits; unknown tiers fall back to high. */
export function resolveA11yTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxPosterWidth, maxPosterHeight, maxPosters, maxFocusStops } = TIERS[quality];
  return {
    quality,
    maxPosterWidth,
    maxPosterHeight,
    maxPosters,
    maxFocusStops,
    enabled: true,
  };
}

/** Validated and clamped accessibility descriptor: reduced-motion poster and audit settings. */
export function a11ySettings(options = {}) {
  const opts = optionsOf(options, 'a11ySettings');
  return {
    reducedMotion: opts.reducedMotion === undefined
      ? false
      : booleanOf(opts.reducedMotion, 'a11ySettings: reducedMotion'),
    poster: opts.poster === undefined
      ? true
      : booleanOf(opts.poster, 'a11ySettings: poster'),
    format: opts.format === undefined
      ? 'image/webp'
      : formatOf(opts.format, 'a11ySettings: format'),
    quality: opts.quality === undefined
      ? 0.8
      : clamp(number(opts.quality, 'a11ySettings: quality'), 0, 1),
    scale: opts.scale === undefined
      ? 1
      : clamp(number(opts.scale, 'a11ySettings: scale'), 0.25, 2),
    focusRing: opts.focusRing === undefined
      ? true
      : booleanOf(opts.focusRing, 'a11ySettings: focusRing'),
    auditPaused: opts.auditPaused === undefined
      ? true
      : booleanOf(opts.auditPaused, 'a11ySettings: auditPaused'),
  };
}

/** Aspect-fit, even-pixel static poster dimensions within the tier poster budget. */
export function posterSize(viewport, options = {}) {
  const vp = optionsOf(viewport, 'posterSize: viewport');
  const width = positive(vp.width, 'posterSize: viewport.width');
  const height = positive(vp.height, 'posterSize: viewport.height');
  const opts = optionsOf(options, 'posterSize');
  const tier = resolveA11yTier(opts.tier);
  const scale = opts.scale === undefined
    ? 1
    : clamp(number(opts.scale, 'posterSize: scale'), 0.25, 2);
  const fit = Math.min(tier.maxPosterWidth / width, tier.maxPosterHeight / height, 1) * scale;
  const even = (value, max) => {
    const limit = max - (max % 2);
    return Math.max(2, Math.min(limit, 2 * Math.floor(value / 2)));
  };
  return {
    width: even(width * fit, tier.maxPosterWidth),
    height: even(height * fit, tier.maxPosterHeight),
    scale: fit,
    maxWidth: tier.maxPosterWidth,
    maxHeight: tier.maxPosterHeight,
    quality: tier.quality,
  };
}

/** One reduced-motion static poster descriptor per scene, decorative and unfocusable. */
export function posterDescriptor(sceneId, viewport, options = {}) {
  if (typeof sceneId !== 'string' || sceneId.trim() === '') {
    throw TYPE('posterDescriptor: sceneId must be a non-empty string');
  }
  const opts = optionsOf(options, 'posterDescriptor');
  if (opts.label !== undefined && (typeof opts.label !== 'string' || opts.label.trim() === '')) {
    throw TYPE('posterDescriptor: label must be a non-empty string');
  }
  const settings = a11ySettings(opts);
  const size = posterSize(viewport, { tier: opts.tier, scale: settings.scale });
  return {
    sceneId,
    kind: 'poster',
    label: opts.label === undefined ? `Static poster for ${sceneId}` : opts.label,
    static: true,
    frozen: true,
    reducedMotion: settings.reducedMotion,
    ariaHidden: true,
    pointerEvents: 'none',
    tabIndex: -1,
    width: size.width,
    height: size.height,
    format: settings.format,
    quality: settings.quality,
  };
}

/** Audit DOM focus descriptors: canvas out of the tab order, labels, order and budget. */
export function focusAudit(elements, options = {}) {
  if (!Array.isArray(elements)) {
    throw TYPE('focusAudit: elements must be an array');
  }
  const opts = optionsOf(options, 'focusAudit');
  const tier = resolveA11yTier(opts.tier);
  let activeId = null;
  if (opts.activeId !== undefined && opts.activeId !== null) {
    if (typeof opts.activeId !== 'string' || opts.activeId.trim() === '') {
      throw TYPE('focusAudit: activeId must be a non-empty string');
    }
    activeId = opts.activeId;
  }
  const requireFocusable = opts.requireFocusable === undefined
    ? false
    : booleanOf(opts.requireFocusable, 'focusAudit: requireFocusable');
  const issues = [];
  const issue = (code, id) => {
    issues.push(id === undefined ? { code } : { code, id });
  };
  const list = elements.map((element, index) => {
    const item = optionsOf(element, `focusAudit: elements[${index}]`);
    if (typeof item.id !== 'string' || item.id.trim() === '') {
      throw TYPE(`focusAudit: elements[${index}].id must be a non-empty string`);
    }
    const tag = item.tag === undefined ? 'div' : item.tag;
    if (typeof tag !== 'string' || tag.trim() === '') {
      throw TYPE(`focusAudit: elements[${index}].tag must be a non-empty string`);
    }
    const lower = tag.trim().toLowerCase();
    const hidden = item.hidden === undefined
      ? false
      : booleanOf(item.hidden, `focusAudit: elements[${index}].hidden`);
    const disabled = item.disabled === undefined
      ? false
      : booleanOf(item.disabled, `focusAudit: elements[${index}].disabled`);
    const ariaHidden = item.ariaHidden === undefined
      ? false
      : booleanOf(item.ariaHidden, `focusAudit: elements[${index}].ariaHidden`);
    const label = item.label === undefined ? '' : item.label;
    if (typeof label !== 'string') {
      throw TYPE(`focusAudit: elements[${index}].label must be a string`);
    }
    let tabIndex;
    if (item.tabIndex === undefined) {
      tabIndex = INTERACTIVE.has(lower) ? 0 : -1;
    } else if (!Number.isInteger(item.tabIndex)) {
      throw TYPE(`focusAudit: elements[${index}].tabIndex must be an integer`);
    } else {
      tabIndex = item.tabIndex;
    }
    return { id: item.id, tag: lower, hidden, disabled, ariaHidden, label, tabIndex, index };
  });

  const counts = new Map();
  for (const item of list) counts.set(item.id, (counts.get(item.id) ?? 0) + 1);
  for (const [id, count] of counts) {
    if (count > 1) issue('duplicate-id', id);
  }

  const focusable = list.filter(
    (item) => !item.hidden && !item.disabled && item.tabIndex >= 0,
  );
  const positives = focusable
    .filter((item) => item.tabIndex > 0)
    .sort((a, b) => a.tabIndex - b.tabIndex || a.index - b.index);
  const zeros = focusable.filter((item) => item.tabIndex === 0);
  const ordered = [...positives, ...zeros];
  const tabOrder = ordered.map((item) => item.id);

  for (const item of list) {
    if (item.tag === 'canvas') {
      if (item.tabIndex >= 0) issue('canvas-focusable', item.id);
      if (!item.ariaHidden) issue('canvas-exposed', item.id);
    }
    if (item.ariaHidden && !item.hidden && !item.disabled && item.tabIndex >= 0) {
      issue('aria-hidden-focusable', item.id);
    }
  }
  for (const item of focusable) {
    if (INTERACTIVE.has(item.tag) && item.label.trim() === '') {
      issue('unlabeled-control', item.id);
    }
  }
  if (activeId !== null && !tabOrder.includes(activeId)) {
    issue('active-not-focusable', activeId);
  }
  if (requireFocusable && ordered.length === 0) {
    issue('no-focusable');
  }
  const overflow = Math.max(0, ordered.length - tier.maxFocusStops);
  if (overflow > 0) issue('focus-budget-overflow');

  return {
    ok: issues.length === 0,
    issues,
    tabOrder,
    count: ordered.length,
    overflow,
    quality: tier.quality,
  };
}

/** Audit a stats-like pause snapshot: stopped frames, aria-pressed sync, canvas and delta. */
export function pauseAudit(state) {
  const s = optionsOf(state, 'pauseAudit');
  const bool = (key) => (s[key] === undefined ? false : booleanOf(s[key], `pauseAudit: ${key}`));
  const paused = bool('paused');
  const hidden = bool('hidden');
  const reducedMotion = bool('reducedMotion');
  const contextLost = bool('contextLost');
  const framesDelta = s.framesDelta === undefined
    ? 0
    : nonNegative(s.framesDelta, 'pauseAudit: framesDelta');
  const pausePressed = s.pausePressed === undefined
    ? undefined
    : booleanOf(s.pausePressed, 'pauseAudit: pausePressed');
  const issues = [];
  const issue = (code) => issues.push({ code });
  const stopped = paused || hidden || reducedMotion || contextLost;
  if (stopped && framesDelta > 0) issue('frames-advanced-while-stopped');
  if (pausePressed !== undefined && pausePressed !== paused) issue('pause-control-desync');
  if (s.canvas !== undefined) {
    const canvas = optionsOf(s.canvas, 'pauseAudit: canvas');
    const ariaHidden = canvas.ariaHidden === undefined
      ? true
      : booleanOf(canvas.ariaHidden, 'pauseAudit: canvas.ariaHidden');
    const tabIndex = canvas.tabIndex === undefined
      ? -1
      : canvas.tabIndex;
    if (!Number.isInteger(tabIndex)) {
      throw TYPE('pauseAudit: canvas.tabIndex must be an integer');
    }
    if (!ariaHidden) issue('canvas-exposed');
    if (tabIndex !== -1) issue('canvas-focusable');
  }
  if (s.lastDelta !== undefined) {
    if (!finite(s.lastDelta) || s.lastDelta < 0) issue('delta-invalid');
    else if (s.lastDelta > 0.05) issue('delta-unclamped');
  }
  return {
    ok: issues.length === 0,
    issues,
    stopped,
    framesDelta,
  };
}

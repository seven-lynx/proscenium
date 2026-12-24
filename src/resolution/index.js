// Opt-in adaptive resolution scaling module: tier scale caps, frame-time,
// window, step and pixel budgets; validated and clamped scale bounds, target
// and max frame time, hysteresis and step descriptors; frame-time budget
// classification with headroom; hysteretic scale step-down and step-up clamped
// to the bounds; scale-aware pixel sizes capped by max pixels; an eased scale
// rig with a reduced-motion locked scale and tier switching; and a hash-pinned
// MIT resolution GLSL snippet. Plain data only: no three import and no scene
// objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const TIERS = {
  high: { minScale: 0.5, maxScale: 1, targetMs: 8, maxMs: 12, window: 30, step: 0.1, maxPixels: 4000000 },
  medium: { minScale: 0.35, maxScale: 0.75, targetMs: 10, maxMs: 15, window: 24, step: 0.1, maxPixels: 2500000 },
  low: { minScale: 0.25, maxScale: 0.5, targetMs: 12, maxMs: 18, window: 16, step: 0.125, maxPixels: 1200000 },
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

function positive(value, name) {
  if (!finite(value) || value <= 0) {
    throw TYPE(`${name} must be a finite number above 0`);
  }
  return value;
}

function nonNegative(value, name) {
  if (!finite(value) || value < 0) {
    throw TYPE(`${name} must be a finite number at least 0`);
  }
  return value;
}

function range(value, min, max, name) {
  return clamp(number(value, name), min, max);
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

function vector2(value, name) {
  if (!Array.isArray(value) || value.length !== 2) {
    throw TYPE(`${name} must be a two-number array`);
  }
  return value.map((entry, index) => positive(entry, `${name}[${index}]`));
}

function boundsOf(tier, settings) {
  const lo = Math.max(tier.minScale, settings.minScale);
  const hi = Math.min(tier.maxScale, settings.maxScale);
  return lo <= hi ? [lo, hi] : [tier.minScale, tier.maxScale];
}

/** Resolve tier budgets for adaptive resolution; unknown tiers fall back to high. */
export function resolveResolutionTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { minScale, maxScale, targetMs, maxMs, window, step, maxPixels } = TIERS[quality];
  return {
    quality,
    minScale,
    maxScale,
    targetMs,
    maxMs,
    window,
    step,
    maxPixels,
    resolutionScale: maxScale,
    enabled: true,
  };
}

/**
 * Validated resolution descriptor: scale bounds, target and max frame time,
 * hysteresis band and scale step. Numeric fields clamp to a safe range and the
 * bounds are sorted; non-finite or non-number values throw.
 */
export function resolutionSettings(options = {}) {
  const opts = optionsOf(options, 'resolutionSettings');
  const low = opts.minScale === undefined ? 0.25 : range(opts.minScale, 0.1, 1, 'resolutionSettings: minScale');
  const high = opts.maxScale === undefined ? 1 : range(opts.maxScale, 0.1, 1, 'resolutionSettings: maxScale');
  const minScale = Math.min(low, high);
  const maxScale = Math.max(low, high);
  const targetMs = opts.targetMs === undefined ? 8 : range(opts.targetMs, 1, 50, 'resolutionSettings: targetMs');
  const requestedMax = opts.maxMs === undefined ? 12 : range(opts.maxMs, 1, 100, 'resolutionSettings: maxMs');
  const maxMs = Math.max(targetMs, requestedMax);
  const hysteresis = opts.hysteresis === undefined ? 0.1 : range(opts.hysteresis, 0, 0.5, 'resolutionSettings: hysteresis');
  const step = opts.step === undefined ? 0.1 : range(opts.step, 0.01, 0.5, 'resolutionSettings: step');
  return { minScale, maxScale, targetMs, maxMs, hysteresis, step };
}

/**
 * Frame-time budget classification: a frame above maxMs is over, a frame below
 * targetMs less the hysteresis band is under, and everything between holds.
 * Headroom is the normalised margin to the target, clamped to [-1, 1].
 */
export function frameBudget(frameMs, options = {}) {
  const ms = nonNegative(frameMs, 'frameBudget: frameMs');
  const cfg = resolutionSettings(options);
  const under = cfg.targetMs * (1 - cfg.hysteresis);
  const status = ms > cfg.maxMs ? 'over' : ms < under ? 'under' : 'ok';
  const headroom = clamp((cfg.targetMs - ms) / cfg.targetMs, -1, 1);
  return { frameMs: ms, targetMs: cfg.targetMs, maxMs: cfg.maxMs, status, headroom };
}

/**
 * One governor step: an over-budget frame lowers the scale by the step, an
 * under-budget frame raises it, and an in-band frame holds. The result is
 * clamped to the descriptor bounds.
 */
export function adaptScale(scale, frameMs, options = {}) {
  const current = nonNegative(scale, 'adaptScale: scale');
  const budget = frameBudget(frameMs, options);
  const cfg = resolutionSettings(options);
  if (budget.status === 'over') return clamp(current - cfg.step, cfg.minScale, cfg.maxScale);
  if (budget.status === 'under') return clamp(current + cfg.step, cfg.minScale, cfg.maxScale);
  return clamp(current, cfg.minScale, cfg.maxScale);
}

/**
 * Scale-aware render size in whole pixels, capped by maxPixels. Both
 * dimensions stay at least 1 even for a tiny scale or pixel cap.
 */
export function scaledSize(width, height, scale = 1, options = {}) {
  const opts = optionsOf(options, 'scaledSize');
  const w = positive(width, 'scaledSize: width');
  const h = positive(height, 'scaledSize: height');
  const factor = positive(scale, 'scaledSize: scale');
  const requested = opts.maxPixels === undefined
    ? 4000000
    : positive(opts.maxPixels, 'scaledSize: maxPixels');
  const maxPixels = Math.max(1, requested);
  let outW = Math.max(1, Math.round(w * factor));
  let outH = Math.max(1, Math.round(h * factor));
  if (outW * outH > maxPixels) {
    const shrink = Math.sqrt(maxPixels / (outW * outH));
    outW = Math.max(1, Math.floor(outW * shrink));
    outH = Math.max(1, Math.floor(outH * shrink));
    while (outW * outH > maxPixels) {
      if (outW >= outH) outW -= 1;
      else outH -= 1;
    }
  }
  return [outW, outH];
}

export const RESOLUTION_GLSL_SHA256 = 'e345cf5f2f84f5b55599511e1584b152092e52fba15f99c5ec02c11d78cb21d4';

export const RESOLUTION_GLSL = String.raw`// Proscenium resolution helper - MIT License
// Adaptive resolution scaling: clamped render scale and frame-time budget bands.
precision highp float;
uniform sampler2D uScene;
uniform float uScale;
uniform float uTargetMs;
uniform float uMaxMs;
uniform float uFrameMs;
uniform vec2 uTexel;
varying vec2 vUv;
float resolutionBand(float frameMs, float targetMs, float maxMs) {
  float span = max(maxMs - targetMs, 0.0001);
  return clamp((frameMs - targetMs) / span, 0.0, 1.0);
}
void main() {
  float scale = clamp(uScale, RESOLUTION_MIN_SCALE, RESOLUTION_MAX_SCALE);
  vec2 centered = (vUv - 0.5) * scale + 0.5;
  vec2 stepUv = uTexel / max(scale, 0.0001);
  vec3 color = texture2D(uScene, centered).rgb;
  color += texture2D(uScene, centered + vec2(stepUv.x, 0.0)).rgb;
  color += texture2D(uScene, centered - vec2(stepUv.x, 0.0)).rgb;
  color += texture2D(uScene, centered + vec2(0.0, stepUv.y)).rgb;
  color += texture2D(uScene, centered - vec2(0.0, stepUv.y)).rgb;
  color /= 5.0;
  float band = resolutionBand(uFrameMs, uTargetMs, uMaxMs);
  float window = float(RESOLUTION_WINDOW);
  float sharpness = clamp(1.0 - band / window * 2.0, 0.0, 1.0);
  gl_FragColor = vec4(clamp(color * sharpness, 0.0, 1.0), 1.0);
}`;

/**
 * Resolution snippet descriptor: tier and descriptor defines and uniforms,
 * clamped scale, frame-time budget, texel step and a pinned MIT shader hash.
 * No three import.
 */
export function resolutionSnippet(options = {}) {
  const opts = optionsOf(options, 'resolutionSnippet');
  const tier = resolveResolutionTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = resolutionSettings({
    minScale: opts.minScale,
    maxScale: opts.maxScale,
    targetMs: opts.targetMs,
    maxMs: opts.maxMs,
    hysteresis: opts.hysteresis,
    step: opts.step,
  });
  const bounds = boundsOf(tier, cfg);
  const scale = opts.scale === undefined
    ? bounds[1]
    : clamp(range(opts.scale, 0.05, 1, 'resolutionSnippet: scale'), bounds[0], bounds[1]);
  const frameMs = opts.frameMs === undefined ? 0 : nonNegative(opts.frameMs, 'resolutionSnippet: frameMs');
  const scene = opts.scene === undefined ? null : opts.scene;
  if (scene !== null && typeof scene !== 'object' && typeof scene !== 'function') {
    throw TYPE('resolutionSnippet: scene must be a texture, null or undefined');
  }
  const texel = opts.texel === undefined
    ? [0.001, 0.001]
    : vector2(opts.texel, 'resolutionSnippet: texel');
  const uniforms = {
    uScene: { value: scene },
    uScale: { value: scale },
    uTargetMs: { value: cfg.targetMs },
    uMaxMs: { value: cfg.maxMs },
    uFrameMs: { value: frameMs },
    uTexel: { value: [...texel] },
  };
  return {
    name: 'resolution',
    fragment: RESOLUTION_GLSL,
    uniforms,
    defines: {
      RESOLUTION_MIN_SCALE: bounds[0],
      RESOLUTION_MAX_SCALE: bounds[1],
      RESOLUTION_WINDOW: tier.window,
      RESOLUTION_MAX_PIXELS: tier.maxPixels,
    },
    minScale: bounds[0],
    maxScale: bounds[1],
    targetMs: cfg.targetMs,
    maxMs: cfg.maxMs,
    hysteresis: cfg.hysteresis,
    step: cfg.step,
    scale,
    frameMs,
    texel,
    window: tier.window,
    maxPixels: tier.maxPixels,
    resolutionScale: tier.resolutionScale,
    enabled: tier.enabled,
    license: 'MIT',
    sha256: RESOLUTION_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('resolutionSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'resolutionSnippet.update');
      if (values.scene !== undefined) {
        if (values.scene !== null && typeof values.scene !== 'object' && typeof values.scene !== 'function') {
          throw TYPE('resolutionSnippet.update: scene must be a texture, null or undefined');
        }
        uniforms.uScene.value = values.scene;
      }
      if (values.scale !== undefined) {
        const next = range(values.scale, 0.05, 1, 'resolutionSnippet.update: scale');
        uniforms.uScale.value = clamp(next, bounds[0], bounds[1]);
      }
      if (values.targetMs !== undefined) {
        uniforms.uTargetMs.value = range(values.targetMs, 1, 50, 'resolutionSnippet.update: targetMs');
      }
      if (values.maxMs !== undefined) {
        const next = range(values.maxMs, 1, 100, 'resolutionSnippet.update: maxMs');
        uniforms.uMaxMs.value = Math.max(uniforms.uTargetMs.value, next);
      }
      if (values.frameMs !== undefined) {
        uniforms.uFrameMs.value = nonNegative(values.frameMs, 'resolutionSnippet.update: frameMs');
      }
      if (values.texel !== undefined) {
        uniforms.uTexel.value = vector2(values.texel, 'resolutionSnippet.update: texel');
      }
    },
  };
}

/**
 * Resolution rig: eased scale toward the governed target, fixed locked scale
 * under reduced motion, tier switching, mutable settings and tier-aware
 * budget, sample, size and snippet helpers.
 */
export function createResolutionRig(options = {}) {
  const opts = optionsOf(options, 'createResolutionRig');
  let tier = resolveResolutionTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = resolutionSettings(opts.settings === undefined ? {} : opts.settings);
  const ease = opts.ease === undefined ? 6 : positive(opts.ease, 'createResolutionRig: ease');
  let bounds = boundsOf(tier, cfg);
  let scale = opts.scale === undefined
    ? bounds[1]
    : range(opts.scale, bounds[0], bounds[1], 'createResolutionRig: scale');
  let target = scale;
  const staticInput = opts.staticScale === undefined || opts.staticScale === null
    ? scale
    : range(opts.staticScale, 0.05, 1, 'createResolutionRig: staticScale');
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createResolutionRig: reducedMotion');
  let frameMs = 0;
  let samples = 0;

  function refresh() {
    bounds = boundsOf(tier, cfg);
    scale = clamp(scale, bounds[0], bounds[1]);
    target = clamp(target, bounds[0], bounds[1]);
  }

  function tuned() {
    return { ...cfg, minScale: bounds[0], maxScale: bounds[1] };
  }

  function lockedScale() {
    return clamp(staticInput, bounds[0], bounds[1]);
  }

  function setTier(nextTier) {
    tier = resolveResolutionTier(nextTier);
    refresh();
    return { ...tier };
  }

  function setTarget(value) {
    const wanted = range(value, 0.05, 1, 'createResolutionRig.setTarget: scale');
    target = clamp(wanted, bounds[0], bounds[1]);
    return target;
  }

  function setSettings(next) {
    cfg = resolutionSettings(next);
    refresh();
    return { ...cfg };
  }

  function settingsView() {
    return { ...cfg };
  }

  function budget(sampleMs) {
    return frameBudget(sampleMs, tuned());
  }

  function sample(sampleMs) {
    const budgeted = budget(sampleMs);
    frameMs = budgeted.frameMs;
    samples += 1;
    if (budgeted.status === 'over') target = clamp(target - cfg.step, bounds[0], bounds[1]);
    else if (budgeted.status === 'under') target = clamp(target + cfg.step, bounds[0], bounds[1]);
    return target;
  }

  function update(dt, sampleMs, state = {}) {
    if (!finite(dt) || dt < 0) {
      throw TYPE('createResolutionRig.update: dt must be a finite number at least 0');
    }
    const states = optionsOf(state, 'createResolutionRig.update');
    if (states.tier !== undefined) setTier(states.tier);
    if (states.settings !== undefined) setSettings(states.settings);
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(states.reducedMotion, 'createResolutionRig.update: reducedMotion');
    }
    if (sampleMs !== undefined && sampleMs !== null) {
      if (reducedMotion) frameMs = nonNegative(sampleMs, 'createResolutionRig.update: frameMs');
      else sample(sampleMs);
    }
    if (reducedMotion) {
      target = lockedScale();
      scale = target;
      return scale;
    }
    const delta = Math.min(dt, 0.05);
    const alpha = 1 - Math.exp(-ease * delta);
    scale = clamp(scale + (target - scale) * alpha, bounds[0], bounds[1]);
    return scale;
  }

  function size(width, height) {
    return scaledSize(width, height, scale, { maxPixels: tier.maxPixels });
  }

  function snippet(overrides = {}) {
    const extra = optionsOf(overrides, 'createResolutionRig.snippet');
    return resolutionSnippet({
      tier: tier.quality,
      ...cfg,
      scale,
      frameMs,
      ...extra,
    });
  }

  return {
    setTier,
    setTarget,
    setSettings,
    settings: settingsView,
    budget,
    sample,
    update,
    size,
    snippet,
    get scale() { return scale; },
    get target() { return target; },
    get staticScale() { return lockedScale(); },
    get ease() { return ease; },
    get tier() { return tier.quality; },
    get minScale() { return bounds[0]; },
    get maxScale() { return bounds[1]; },
    get targetMs() { return cfg.targetMs; },
    get maxMs() { return cfg.maxMs; },
    get hysteresis() { return cfg.hysteresis; },
    get step() { return cfg.step; },
    get window() { return tier.window; },
    get maxPixels() { return tier.maxPixels; },
    get resolutionScale() { return tier.resolutionScale; },
    get enabled() { return tier.enabled; },
    get frameMs() { return frameMs; },
    get samples() { return samples; },
    get reducedMotion() { return reducedMotion; },
  };
}

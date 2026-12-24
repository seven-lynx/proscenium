// Opt-in focus module: focus-distance and aperture descriptors, clamped circle-of-confusion
// math, an eased focus rig with reduced-motion fixed focus, and a tiered depth-of-field post
// pass descriptor. Plain data only: no three import and no scene or camera objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp01 = (value) => Math.min(1, Math.max(0, value));

const TIERS = {
  high: { taps: 16, maxBlur: 8 },
  medium: { taps: 8, maxBlur: 5 },
  low: { taps: 4, maxBlur: 2.5 },
};

function qualityOf(tier) {
  const value = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  if (value === 'medium' || value === 'low') return value;
  if (value === 'static' || value === 'paused' || value === 'unavailable') return 'low';
  return 'high';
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

function optionsOf(value, name) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw TYPE(`${name}: options must be an object`);
  }
  return value;
}

/** Resolve tier budgets for the depth-of-field pass; unknown tiers fall back to high. */
export function resolveFocusTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { taps, maxBlur } = TIERS[quality];
  return { quality, taps, maxBlur, enabled: true };
}

/**
 * Clamped circle-of-confusion factor in [0, 1] for a depth sample relative to the focus
 * distance, scaled by aperture and normalised by the focus range.
 */
export function circleOfConfusion(depth, focusDistance = 1, aperture = 1, range = 1) {
  nonNegative(depth, 'circleOfConfusion: depth');
  positive(focusDistance, 'circleOfConfusion: focusDistance');
  nonNegative(aperture, 'circleOfConfusion: aperture');
  positive(range, 'circleOfConfusion: range');
  return clamp01((Math.abs(depth - focusDistance) / range) * aperture);
}

export const FOCUS_FRAGMENT_SHA256 = '49736d57475f5672070377a7580a1579b70ee59091dbba96d6b1683676d15c85';

export const FOCUS_FRAGMENT = String.raw`precision highp float;
uniform sampler2D tDiffuse;
uniform sampler2D tDepth;
uniform vec2 uResolution;
uniform float uFocus;
uniform float uRange;
uniform float uAperture;
uniform float uMaxBlur;
varying vec2 vUv;
void main() {
  vec4 base = texture2D(tDiffuse, vUv);
  float depth = texture2D(tDepth, vUv).x;
  float coc = clamp(abs(depth - uFocus) / max(uRange, 0.0001) * uAperture, 0.0, 1.0);
  float radius = coc * uMaxBlur;
  vec3 sum = base.rgb;
  float total = 1.0;
  for (int i = 0; i < TAPS; i++) {
    float a = float(i) * 2.399963;
    float r = sqrt((float(i) + 0.5) / float(TAPS));
    vec2 off = vec2(cos(a), sin(a)) * r * radius / max(uResolution, vec2(1.0));
    sum += texture2D(tDiffuse, vUv + off).rgb;
    total += 1.0;
  }
  gl_FragColor = vec4(sum / total, base.a);
}`;

/**
 * Depth-of-field post pass descriptor: tier defines TAPS, focus/aperture/range uniforms, and
 * a caller-supplied depth texture uniform. The pass is MIT, hash-pinned and imports no three.
 */
export function dofPass({
  tier = 'high',
  focusDistance = 1,
  aperture = 1,
  range = 1,
  maxBlur,
  depthTexture = null,
} = {}) {
  const settings = resolveFocusTier(tier);
  positive(focusDistance, 'dofPass: focusDistance');
  nonNegative(aperture, 'dofPass: aperture');
  positive(range, 'dofPass: range');
  const blur = maxBlur === undefined
    ? settings.maxBlur
    : nonNegative(maxBlur, 'dofPass: maxBlur');
  const uniforms = {
    tDepth: { value: depthTexture },
    uFocus: { value: focusDistance },
    uRange: { value: range },
    uAperture: { value: aperture },
    uMaxBlur: { value: blur },
  };
  return {
    name: 'dof',
    fragment: FOCUS_FRAGMENT,
    uniforms,
    defines: { TAPS: settings.taps },
    taps: settings.taps,
    maxBlur: blur,
    requiresDepth: true,
    license: 'MIT',
    sha256: FOCUS_FRAGMENT_SHA256,
    update(dt, params) {
      if (!params) return;
      if (params.focusDistance !== undefined) {
        uniforms.uFocus.value = positive(params.focusDistance, 'dofPass.update: focusDistance');
      }
      if (params.aperture !== undefined) {
        uniforms.uAperture.value = nonNegative(params.aperture, 'dofPass.update: aperture');
      }
      if (params.range !== undefined) {
        uniforms.uRange.value = positive(params.range, 'dofPass.update: range');
      }
      if (params.maxBlur !== undefined) {
        uniforms.uMaxBlur.value = nonNegative(params.maxBlur, 'dofPass.update: maxBlur');
      }
    },
  };
}

/**
 * Focus rig: eased focus distance toward a target, tier budgets, a fixed focus for reduced
 * motion and per-depth blur samples. `update(dt, target, { reducedMotion })` returns the focus
 * distance; `sample(depth)` returns `{ coc, blur }`; `pass()` returns the matching dof pass.
 */
export function createFocusRig(options = {}) {
  const opts = optionsOf(options, 'createFocusRig');
  positive(opts.focusDistance ?? 1, 'createFocusRig: focusDistance');
  nonNegative(opts.aperture ?? 1, 'createFocusRig: aperture');
  positive(opts.range ?? 1, 'createFocusRig: range');
  positive(opts.speed ?? 4, 'createFocusRig: speed');
  let settings = resolveFocusTier(opts.tier ?? 'high');
  const focusStart = opts.focusDistance ?? 1;
  let focus = focusStart;
  let targetFocus = focusStart;
  const aperture = opts.aperture ?? 1;
  const range = opts.range ?? 1;
  const speed = opts.speed ?? 4;
  let fixedFocus = opts.staticFocus === undefined || opts.staticFocus === null
    ? focusStart
    : positive(opts.staticFocus, 'createFocusRig: staticFocus');

  function setTier(tier) {
    settings = resolveFocusTier(tier);
    return { ...settings };
  }

  function setTarget(distance) {
    targetFocus = positive(distance, 'createFocusRig.setTarget: distance');
    return targetFocus;
  }

  function update(dt, target, state = {}) {
    if (!finite(dt) || dt < 0) {
      throw TYPE('createFocusRig.update: dt must be a finite number at least 0');
    }
    optionsOf(state, 'createFocusRig.update');
    if (target !== undefined && target !== null) setTarget(target);
    if (state.tier !== undefined) setTier(state.tier);
    if (state.reducedMotion) {
      focus = fixedFocus;
      return focus;
    }
    const step = Math.min(dt, 0.05);
    const alpha = 1 - Math.exp(-speed * step);
    focus += (targetFocus - focus) * alpha;
    return focus;
  }

  function sample(depth) {
    const coc = circleOfConfusion(depth, focus, aperture, range);
    return { coc, blur: coc * settings.maxBlur };
  }

  function pass(passOptions = {}) {
    return dofPass({
      tier: settings.quality,
      focusDistance: focus,
      aperture,
      range,
      ...passOptions,
    });
  }

  return {
    setTier,
    setTarget,
    update,
    sample,
    pass,
    get focus() { return focus; },
    get targetFocus() { return targetFocus; },
    get aperture() { return aperture; },
    get range() { return range; },
    get tier() { return settings.quality; },
    get taps() { return settings.taps; },
    get maxBlur() { return settings.maxBlur; },
    get staticFocus() { return fixedFocus; },
  };
}

// Opt-in drag and gesture input module: tier sample, pointer and wheel-scale
// budgets; validated and clamped pointer drag, pinch, wheel and inertia
// descriptors; thresholded drag deltas; two-pointer pinch scale; tier-scaled
// wheel deltas; exponential inertia decay with a stop threshold; a capped-
// sample gesture rig with reduced-motion static state, visibility freeze and
// tier switching; and a hash-pinned MIT gesture GLSL snippet. Plain data only:
// no three import and no DOM listeners.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const TIERS = {
  high: { sampleCap: 60, maxPointers: 8, wheelScale: 1 },
  medium: { sampleCap: 30, maxPointers: 5, wheelScale: 0.75 },
  low: { sampleCap: 15, maxPointers: 2, wheelScale: 0.5 },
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

function pointOf(value, name) {
  if (Array.isArray(value)) {
    if (value.length !== 2) throw TYPE(`${name} must be a point`);
    return { x: number(value[0], `${name}[0]`), y: number(value[1], `${name}[1]`) };
  }
  if (value !== null && typeof value === 'object') {
    return { x: number(value.x, `${name}.x`), y: number(value.y, `${name}.y`) };
  }
  throw TYPE(`${name} must be a point`);
}

function pairOf(value, name) {
  if (!Array.isArray(value) || value.length !== 2) {
    throw TYPE(`${name} must be a pair of points`);
  }
  return [pointOf(value[0], `${name}[0]`), pointOf(value[1], `${name}[1]`)];
}

function distanceOf(a, b) {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function sizeOf(value, name) {
  if (!Array.isArray(value) || value.length !== 2) {
    throw TYPE(`${name} must be a two-number array`);
  }
  return value.map((entry, index) => positive(entry, `${name}[${index}]`));
}

/** Resolve tier budgets for gesture sampling; unknown tiers fall back to high. */
export function resolveGestureTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { sampleCap, maxPointers, wheelScale } = TIERS[quality];
  return { quality, sampleCap, maxPointers, wheelScale, enabled: true };
}

/**
 * Validated gesture descriptor: drag threshold and gain, pinch threshold and
 * gain, wheel step and gain, inertia decay and stop threshold, and drag, pinch
 * and wheel enable flags. Numeric fields clamp to a safe range and boolean
 * fields throw on non-boolean values.
 */
export function gestureSettings(options = {}) {
  const opts = optionsOf(options, 'gestureSettings');
  const dragThreshold = opts.dragThreshold === undefined
    ? 4
    : range(opts.dragThreshold, 0, 64, 'gestureSettings: dragThreshold');
  const dragGain = opts.dragGain === undefined ? 1 : range(opts.dragGain, 0.05, 4, 'gestureSettings: dragGain');
  const pinchThreshold = opts.pinchThreshold === undefined
    ? 0.02
    : range(opts.pinchThreshold, 0, 1, 'gestureSettings: pinchThreshold');
  const pinchGain = opts.pinchGain === undefined ? 1 : range(opts.pinchGain, 0.05, 4, 'gestureSettings: pinchGain');
  const wheelStep = opts.wheelStep === undefined
    ? 0.002
    : range(opts.wheelStep, 0.0001, 0.5, 'gestureSettings: wheelStep');
  const wheelGain = opts.wheelGain === undefined ? 1 : range(opts.wheelGain, 0.05, 4, 'gestureSettings: wheelGain');
  const inertiaDecay = opts.inertiaDecay === undefined
    ? 0.92
    : range(opts.inertiaDecay, 0.5, 0.999, 'gestureSettings: inertiaDecay');
  const inertiaMin = opts.inertiaMin === undefined
    ? 0.02
    : range(opts.inertiaMin, 0, 1, 'gestureSettings: inertiaMin');
  const drag = opts.drag === undefined ? true : booleanOf(opts.drag, 'gestureSettings: drag');
  const pinch = opts.pinch === undefined ? true : booleanOf(opts.pinch, 'gestureSettings: pinch');
  const wheel = opts.wheel === undefined ? true : booleanOf(opts.wheel, 'gestureSettings: wheel');
  return {
    dragThreshold,
    dragGain,
    pinchThreshold,
    pinchGain,
    wheelStep,
    wheelGain,
    inertiaDecay,
    inertiaMin,
    drag,
    pinch,
    wheel,
  };
}

/**
 * Thresholded pointer-drag descriptor: raw and gained delta from one pointer
 * point to the next, active only past the drag threshold when drag is enabled.
 */
export function dragDelta(from, to, options = {}) {
  const a = pointOf(from, 'dragDelta: from');
  const b = pointOf(to, 'dragDelta: to');
  const cfg = gestureSettings(options);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const distance = Math.hypot(dx, dy);
  const dragging = cfg.drag && distance >= cfg.dragThreshold;
  const deltaX = dragging ? dx * cfg.dragGain : 0;
  const deltaY = dragging ? dy * cfg.dragGain : 0;
  return { dx, dy, distance, deltaX, deltaY, dragging };
}

/**
 * Two-pointer pinch descriptor: distance ratio and gained scale factor from
 * one pointer pair to the next, active only past the pinch threshold.
 */
export function pinchScale(from, to, options = {}) {
  const a = pairOf(from, 'pinchScale: from');
  const b = pairOf(to, 'pinchScale: to');
  const cfg = gestureSettings(options);
  const fromDistance = distanceOf(a[0], a[1]);
  const toDistance = distanceOf(b[0], b[1]);
  const scale = fromDistance > 0 && toDistance > 0 ? toDistance / fromDistance : 1;
  const delta = scale - 1;
  const pinching = cfg.pinch
    && fromDistance > 0
    && toDistance > 0
    && Math.abs(delta) >= cfg.pinchThreshold;
  const scaled = pinching ? clamp(1 + delta * cfg.pinchGain, 0.1, 10) : 1;
  return { fromDistance, toDistance, scale, delta, scaled, pinching };
}

/**
 * Wheel descriptor: a clamped wheel delta scaled by the wheel step, gain and
 * tier wheel scale; zero when wheel gestures are disabled.
 */
export function wheelDelta(deltaY, options = {}) {
  const opts = optionsOf(options, 'wheelDelta');
  const cfg = gestureSettings(opts);
  const tier = resolveGestureTier(opts.tier === undefined ? 'high' : opts.tier);
  const raw = number(deltaY, 'wheelDelta: deltaY');
  const clamped = clamp(raw, -2400, 2400);
  const delta = cfg.wheel ? clamped * cfg.wheelStep * cfg.wheelGain * tier.wheelScale : 0;
  return { raw, clamped, delta, wheel: cfg.wheel, tier: tier.quality, wheelScale: tier.wheelScale };
}

/**
 * Inertia step: exponential velocity decay per 60 Hz-normalized second, a stop
 * threshold below inertiaMin, and the integrated offset over dt.
 */
export function inertiaStep(velocity, dt, options = {}) {
  const opts = optionsOf(options, 'inertiaStep');
  const cfg = gestureSettings(opts);
  const tier = resolveGestureTier(opts.tier === undefined ? 'high' : opts.tier);
  const v = pointOf(velocity, 'inertiaStep: velocity');
  const seconds = nonNegative(dt, 'inertiaStep: dt');
  const factor = Math.pow(cfg.inertiaDecay, seconds * 60);
  let vx = v.x * factor;
  let vy = v.y * factor;
  if (Math.hypot(vx, vy) < cfg.inertiaMin) {
    vx = 0;
    vy = 0;
  }
  return {
    vx,
    vy,
    dx: vx * seconds,
    dy: vy * seconds,
    speed: Math.hypot(vx, vy),
    factor,
    stopped: vx === 0 && vy === 0,
    tier: tier.quality,
    sampleCap: tier.sampleCap,
  };
}

export const GESTURE_GLSL_SHA256 = '03ea13a98efdd4a5b13cdc6bb6a024aebc188efa513bdcdaf7c203bbff5be070';

export const GESTURE_GLSL = String.raw`// Proscenium gesture helper - MIT License
// Pointer drag, pinch and wheel offsets applied to a stage coordinate.
precision highp float;
uniform vec2 uOffset;
uniform vec2 uVelocity;
uniform vec2 uBounds;
uniform float uScale;
uniform float uWheel;
uniform float uReducedMotion;
varying vec2 vUv;
void main() {
  vec2 bounds = max(uBounds, vec2(1.0));
  float staticMode = clamp(step(0.5, uReducedMotion), 0.0, 1.0);
  float dragGain = clamp(float(GESTURE_DRAG_GAIN), 0.05, 4.0);
  float cap = max(float(GESTURE_SAMPLE_CAP), 1.0);
  float maxPointers = max(float(GESTURE_MAX_POINTERS), 1.0);
  float wheelScale = clamp(float(GESTURE_WHEEL_SCALE), 0.0, 1.0);
  float decay = clamp(float(GESTURE_INERTIA_DECAY), 0.0, 1.0);
  vec2 offset = uOffset * dragGain / bounds;
  vec2 sway = clamp(uVelocity / (cap * 60.0 * maxPointers), vec2(-2.0), vec2(2.0));
  vec2 shifted = vUv + mix(offset + sway * decay, vec2(0.0), staticMode);
  float scale = mix(clamp(uScale, 0.1, 10.0), 1.0, staticMode);
  shifted = (shifted - 0.5) / max(scale, 0.1) + 0.5;
  shifted.y += mix(clamp(uWheel * wheelScale, -1.0, 1.0) * 0.05, 0.0, staticMode);
  gl_FragColor = vec4(clamp(shifted, 0.0, 1.0), 0.0, 1.0);
}`;

/**
 * Gesture snippet descriptor: tier defines GESTURE_SAMPLE_CAP,
 * GESTURE_MAX_POINTERS, GESTURE_WHEEL_SCALE, GESTURE_INERTIA_DECAY and
 * GESTURE_DRAG_GAIN, uniforms for offset, velocity, bounds, scale, wheel and
 * reduced motion, and a pinned MIT shader hash. No three import.
 */
export function gestureSnippet(options = {}) {
  const opts = optionsOf(options, 'gestureSnippet');
  const tier = resolveGestureTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = gestureSettings({
    dragThreshold: opts.dragThreshold,
    dragGain: opts.dragGain,
    pinchThreshold: opts.pinchThreshold,
    pinchGain: opts.pinchGain,
    wheelStep: opts.wheelStep,
    wheelGain: opts.wheelGain,
    inertiaDecay: opts.inertiaDecay,
    inertiaMin: opts.inertiaMin,
  });
  const offset = opts.offset === undefined ? { x: 0, y: 0 } : pointOf(opts.offset, 'gestureSnippet: offset');
  const velocity = opts.velocity === undefined
    ? { x: 0, y: 0 }
    : pointOf(opts.velocity, 'gestureSnippet: velocity');
  const scale = opts.scale === undefined ? 1 : range(opts.scale, 0.1, 10, 'gestureSnippet: scale');
  const wheel = opts.wheel === undefined ? 0 : range(opts.wheel, -1, 1, 'gestureSnippet: wheel');
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'gestureSnippet: reducedMotion');
  const bounds = opts.bounds === undefined ? [1920, 1080] : sizeOf(opts.bounds, 'gestureSnippet: bounds');
  const uniforms = {
    uOffset: { value: [offset.x, offset.y] },
    uVelocity: { value: [velocity.x, velocity.y] },
    uBounds: { value: [...bounds] },
    uScale: { value: scale },
    uWheel: { value: wheel },
    uReducedMotion: { value: reducedMotion ? 1 : 0 },
  };
  return {
    name: 'gesture',
    fragment: GESTURE_GLSL,
    uniforms,
    defines: {
      GESTURE_SAMPLE_CAP: tier.sampleCap,
      GESTURE_MAX_POINTERS: tier.maxPointers,
      GESTURE_WHEEL_SCALE: tier.wheelScale,
      GESTURE_INERTIA_DECAY: cfg.inertiaDecay,
      GESTURE_DRAG_GAIN: cfg.dragGain,
    },
    tier: tier.quality,
    sampleCap: tier.sampleCap,
    maxPointers: tier.maxPointers,
    wheelScale: tier.wheelScale,
    offset: [offset.x, offset.y],
    velocity: [velocity.x, velocity.y],
    bounds,
    scale,
    wheel,
    dragThreshold: cfg.dragThreshold,
    dragGain: cfg.dragGain,
    pinchThreshold: cfg.pinchThreshold,
    pinchGain: cfg.pinchGain,
    wheelStep: cfg.wheelStep,
    wheelGain: cfg.wheelGain,
    inertiaDecay: cfg.inertiaDecay,
    inertiaMin: cfg.inertiaMin,
    reducedMotion,
    enabled: tier.enabled,
    license: 'MIT',
    sha256: GESTURE_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('gestureSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'gestureSnippet.update');
      if (values.offset !== undefined) {
        const point = pointOf(values.offset, 'gestureSnippet.update: offset');
        uniforms.uOffset.value = [point.x, point.y];
      }
      if (values.velocity !== undefined) {
        const point = pointOf(values.velocity, 'gestureSnippet.update: velocity');
        uniforms.uVelocity.value = [point.x, point.y];
      }
      if (values.scale !== undefined) {
        uniforms.uScale.value = range(values.scale, 0.1, 10, 'gestureSnippet.update: scale');
      }
      if (values.wheel !== undefined) {
        uniforms.uWheel.value = range(values.wheel, -1, 1, 'gestureSnippet.update: wheel');
      }
      if (values.reducedMotion !== undefined) {
        uniforms.uReducedMotion.value = booleanOf(values.reducedMotion, 'gestureSnippet.update: reducedMotion') ? 1 : 0;
      }
      if (values.bounds !== undefined) {
        uniforms.uBounds.value = sizeOf(values.bounds, 'gestureSnippet.update: bounds');
      }
    },
  };
}

/**
 * Gesture rig: capped pointer samples per tier, thresholded drag offset and
 * velocity, multiplicative pinch scale, tier-scaled wheel deltas, inertia
 * decay after release, reduced-motion static state, visibility freeze, tier
 * switching, settings, reset and snippet helpers. DOM listeners stay with the
 * caller; this rig consumes plain pointer points.
 */
export function createGestureRig(options = {}) {
  const opts = optionsOf(options, 'createGestureRig');
  let tier = resolveGestureTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = gestureSettings(opts.settings === undefined ? {} : opts.settings);
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createGestureRig: reducedMotion');
  let visible = opts.visible === undefined ? true : booleanOf(opts.visible, 'createGestureRig: visible');
  let offset = opts.offset === undefined ? { x: 0, y: 0 } : pointOf(opts.offset, 'createGestureRig: offset');
  let scale = opts.scale === undefined ? 1 : range(opts.scale, 0.1, 10, 'createGestureRig: scale');
  let velocity = opts.velocity === undefined
    ? { x: 0, y: 0 }
    : pointOf(opts.velocity, 'createGestureRig: velocity');
  let wheelTotal = 0;
  let wheel = 0;
  let samples = [];
  let lastPoint = null;
  let lastPinch = null;
  let dragging = false;
  let pinching = false;
  let delta = { x: 0, y: 0 };

  function trimSamples() {
    if (samples.length > tier.sampleCap) {
      samples = samples.slice(-tier.sampleCap);
    }
  }

  function setTier(nextTier) {
    tier = resolveGestureTier(nextTier);
    trimSamples();
    return { ...tier };
  }

  function setSettings(next) {
    cfg = gestureSettings(next);
    return { ...cfg };
  }

  function settingsView() {
    return { ...cfg };
  }

  function speedOf() {
    return Math.hypot(velocity.x, velocity.y);
  }

  function reset() {
    offset = { x: 0, y: 0 };
    scale = 1;
    velocity = { x: 0, y: 0 };
    wheelTotal = 0;
    wheel = 0;
    samples = [];
    lastPoint = null;
    lastPinch = null;
    dragging = false;
    pinching = false;
    delta = { x: 0, y: 0 };
    return snapshot();
  }

  function snapshot() {
    const speed = speedOf();
    const reason = reducedMotion
      ? 'reduced-motion'
      : !visible
        ? 'hidden'
        : dragging
          ? 'drag'
          : pinching
            ? 'pinch'
            : speed > 0
              ? 'inertia'
              : 'idle';
    return {
      tier: tier.quality,
      sampleCap: tier.sampleCap,
      maxPointers: tier.maxPointers,
      wheelScale: tier.wheelScale,
      offsetX: offset.x,
      offsetY: offset.y,
      deltaX: delta.x,
      deltaY: delta.y,
      scale,
      velocityX: velocity.x,
      velocityY: velocity.y,
      speed,
      dragging,
      pinching,
      inertia: !reducedMotion && visible && !dragging && speed > 0,
      wheel,
      wheelTotal,
      samples: samples.length,
      reducedMotion,
      visible,
      reason,
      enabled: tier.enabled,
    };
  }

  function update(dt, state = {}) {
    if (!finite(dt) || dt < 0) {
      throw TYPE('createGestureRig.update: dt must be a finite number at least 0');
    }
    const states = optionsOf(state, 'createGestureRig.update');
    if (states.tier !== undefined) setTier(states.tier);
    if (states.settings !== undefined) setSettings(states.settings);
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(states.reducedMotion, 'createGestureRig.update: reducedMotion');
    }
    if (states.visible !== undefined) {
      visible = booleanOf(states.visible, 'createGestureRig.update: visible');
    }
    delta = { x: 0, y: 0 };
    wheel = 0;
    if (reducedMotion || !visible) {
      velocity = { x: 0, y: 0 };
      dragging = false;
      pinching = false;
      lastPoint = null;
      lastPinch = null;
      samples = [];
      return snapshot();
    }

    if (states.pinch !== undefined && states.pinch !== null) {
      const pair = pairOf(states.pinch, 'createGestureRig.update: pinch');
      if (lastPinch) {
        const result = pinchScale(lastPinch, pair, cfg);
        if (result.pinching) {
          scale = clamp(scale * result.scaled, 0.1, 10);
        }
        pinching = result.pinching;
      } else {
        pinching = false;
      }
      lastPinch = pair;
    } else {
      pinching = false;
      lastPinch = null;
    }

    if (states.drag !== undefined && states.drag !== null) {
      const point = pointOf(states.drag, 'createGestureRig.update: drag');
      if (lastPoint) {
        const result = dragDelta(lastPoint, point, cfg);
        if (result.dragging) {
          delta = { x: result.deltaX, y: result.deltaY };
          offset.x += result.deltaX;
          offset.y += result.deltaY;
          const step = Math.max(dt, 1 / 60);
          velocity = { x: result.deltaX / step, y: result.deltaY / step };
        } else {
          velocity = { x: 0, y: 0 };
        }
      } else {
        velocity = { x: 0, y: 0 };
      }
      lastPoint = point;
      dragging = true;
      samples.push(point);
      trimSamples();
    } else {
      dragging = false;
      lastPoint = null;
      samples = [];
    }

    if (states.wheel !== undefined) {
      const result = wheelDelta(states.wheel, { ...cfg, tier: tier.quality });
      wheel = result.delta;
      wheelTotal += result.delta;
    }

    if (!dragging) {
      const step = inertiaStep(velocity, dt, { ...cfg, tier: tier.quality });
      velocity = { x: step.vx, y: step.vy };
      offset.x += step.dx;
      offset.y += step.dy;
    }
    return snapshot();
  }

  function snippet(overrides = {}) {
    const extra = optionsOf(overrides, 'createGestureRig.snippet');
    return gestureSnippet({
      tier: tier.quality,
      ...cfg,
      offset: [offset.x, offset.y],
      velocity: [velocity.x, velocity.y],
      scale,
      wheel: clamp(wheel, -1, 1),
      reducedMotion,
      ...extra,
    });
  }

  return {
    setTier,
    setSettings,
    settings: settingsView,
    reset,
    update,
    state: snapshot,
    snippet,
    get tier() { return tier.quality; },
    get sampleCap() { return tier.sampleCap; },
    get maxPointers() { return tier.maxPointers; },
    get wheelScale() { return tier.wheelScale; },
    get offsetX() { return offset.x; },
    get offsetY() { return offset.y; },
    get scale() { return scale; },
    get velocityX() { return velocity.x; },
    get velocityY() { return velocity.y; },
    get speed() { return speedOf(); },
    get dragging() { return dragging; },
    get pinching() { return pinching; },
    get inertia() { return !reducedMotion && visible && !dragging && speedOf() > 0; },
    get wheel() { return wheel; },
    get wheelTotal() { return wheelTotal; },
    get samples() { return samples.length; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get enabled() { return tier.enabled; },
  };
}

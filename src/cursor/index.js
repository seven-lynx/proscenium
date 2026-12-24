// Opt-in spotlight cursor and magnetic fields module: tier sample, magnet and
// resolution budgets; validated and clamped radius, strength, damping, trail
// and snap descriptors; a nearest-magnet pull resolver capped by the tier
// magnet budget; a capped trail sample list with fade weights; a pointer rig
// with eased follow, reduced-motion static pose, visibility freeze, tier and
// settings switching, reset, pull and trail helpers, and snapshot; and a
// hash-pinned MIT cursor GLSL snippet. Plain data only: no three import and
// no DOM access.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const EPSILON = 1e-6;

const TIERS = {
  high: { maxSamples: 64, maxMagnets: 16, resolution: 2048 },
  medium: { maxSamples: 32, maxMagnets: 8, resolution: 1024 },
  low: { maxSamples: 16, maxMagnets: 4, resolution: 512 },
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
    throw TYPE(`${name} must be a finite number greater than 0`);
  }
  return numeric;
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

function settingsOf(options, name) {
  const raw = options.settings === undefined
    ? options
    : optionsOf(options.settings, `${name}: settings`);
  return cursorSettings(raw);
}

function pointOf(point, name) {
  if (Array.isArray(point)) {
    if (point.length < 2) {
      throw TYPE(`${name} must have an x and a y`);
    }
    return {
      x: number(point[0], `${name}[0]`),
      y: number(point[1], `${name}[1]`),
    };
  }
  if (point === null || typeof point !== 'object') {
    throw TYPE(`${name} must be an [x, y] pair or an object with x and y`);
  }
  return {
    x: number(point.x, `${name}.x`),
    y: number(point.y, `${name}.y`),
  };
}

function magnetOf(magnet, name) {
  if (Array.isArray(magnet)) {
    if (magnet.length < 2) {
      throw TYPE(`${name} must have an x and a y`);
    }
    return {
      x: number(magnet[0], `${name}[0]`),
      y: number(magnet[1], `${name}[1]`),
      strength: magnet.length > 2 ? nonNegative(magnet[2], `${name}[2]`) : 1,
      radius: magnet.length > 3 ? positive(magnet[3], `${name}[3]`) : 1,
    };
  }
  if (magnet === null || typeof magnet !== 'object') {
    throw TYPE(`${name} must be an [x, y] pair or an object with x and y`);
  }
  return {
    x: number(magnet.x, `${name}.x`),
    y: number(magnet.y, `${name}.y`),
    strength: magnet.strength === undefined
      ? 1
      : nonNegative(magnet.strength, `${name}.strength`),
    radius: magnet.radius === undefined ? 1 : positive(magnet.radius, `${name}.radius`),
  };
}

function magnetsOf(value, name) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw TYPE(`${name} must be an array`);
  }
  return value.map((magnet, index) => magnetOf(magnet, `${name}[${index}]`));
}

/** Resolve tier budgets for the cursor module; unknown tiers fall back to high. */
export function resolveCursorTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxSamples, maxMagnets, resolution } = TIERS[quality];
  return {
    quality,
    maxSamples,
    maxMagnets,
    resolution,
    enabled: true,
  };
}

/**
 * Validated and clamped cursor descriptor: spotlight radius, pull strength,
 * pointer damping time constant, trail fade and magnet snap threshold.
 * Numeric fields clamp to safe ranges and non-number values throw.
 */
export function cursorSettings(options = {}) {
  const opts = optionsOf(options, 'cursorSettings');
  return {
    radius: bounded(opts.radius, 0.25, 0.02, 1, 'cursorSettings: radius'),
    strength: bounded(opts.strength, 1, 0, 4, 'cursorSettings: strength'),
    damping: bounded(opts.damping, 0.18, 0.02, 2, 'cursorSettings: damping'),
    trail: bounded(opts.trail, 0.35, 0, 1, 'cursorSettings: trail'),
    snap: bounded(opts.snap, 0.35, 0, 1, 'cursorSettings: snap'),
  };
}

/**
 * Resolve the strongest active magnet for one pointer point. Each magnet is an
 * [x, y] pair or an object with x and y plus optional strength and radius
 * multiplier; magnets are capped by the tier magnet budget. A magnet's
 * influence is strength * reach^2 / (d^2 + reach^2) with reach = radius *
 * magnet radius; the strongest magnet at or above the snap threshold is
 * reported with its distance, influence, strength and clamped pull vector.
 */
export function magneticPull(point, magnetsInput, options = {}) {
  if (!Array.isArray(magnetsInput)) {
    throw TYPE('magneticPull: magnets must be an array');
  }
  const opts = optionsOf(options, 'magneticPull');
  const tier = resolveCursorTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'magneticPull');
  const p = pointOf(point, 'magneticPull: point');
  const count = Math.min(magnetsInput.length, tier.maxMagnets);
  const magnets = magnetsInput
    .slice(0, count)
    .map((magnet, index) => magnetOf(magnet, `magneticPull: magnets[${index}]`));
  let best = null;
  for (let index = 0; index < magnets.length; index += 1) {
    const magnet = magnets[index];
    const dx = magnet.x - p.x;
    const dy = magnet.y - p.y;
    const distance = Math.sqrt(dx * dx + dy * dy);
    const reach = cfg.radius * magnet.radius;
    const influence = (magnet.strength * reach * reach)
      / (distance * distance + reach * reach);
    if (influence >= cfg.snap && (best === null || influence > best.influence)) {
      best = { index, distance, influence, dx, dy };
    }
  }
  const capped = magnetsInput.length > tier.maxMagnets;
  if (best === null) {
    return {
      tier: tier.quality,
      x: p.x,
      y: p.y,
      active: false,
      magnet: -1,
      distance: null,
      influence: 0,
      strength: 0,
      dx: 0,
      dy: 0,
      pullX: 0,
      pullY: 0,
      count,
      requested: magnetsInput.length,
      capped,
      maxMagnets: tier.maxMagnets,
      threshold: cfg.snap,
    };
  }
  const strength = clamp(best.influence, 0, 1) * cfg.strength;
  const unit = best.distance > EPSILON ? 1 / best.distance : 0;
  return {
    tier: tier.quality,
    x: p.x,
    y: p.y,
    active: true,
    magnet: best.index,
    distance: best.distance,
    influence: best.influence,
    strength,
    dx: best.dx,
    dy: best.dy,
    pullX: unit * best.dx * strength,
    pullY: unit * best.dy * strength,
    count,
    requested: magnetsInput.length,
    capped,
    maxMagnets: tier.maxMagnets,
    threshold: cfg.snap,
  };
}

/**
 * Keep the newest trail samples up to the tier sample budget and assign fade
 * weights: the oldest kept sample weighs 1 - trail and the newest weighs 1.
 * Points are [x, y] pairs or objects with x and y; extra samples are dropped
 * with capped set.
 */
export function cursorTrail(pointsInput, options = {}) {
  if (!Array.isArray(pointsInput)) {
    throw TYPE('cursorTrail: points must be an array');
  }
  const opts = optionsOf(options, 'cursorTrail');
  const tier = resolveCursorTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'cursorTrail');
  const parsed = pointsInput.map((point, index) => pointOf(point, `cursorTrail: points[${index}]`));
  const capped = parsed.length > tier.maxSamples;
  const kept = capped ? parsed.slice(parsed.length - tier.maxSamples) : parsed;
  const count = kept.length;
  const samples = kept.map((point, index) => {
    const along = count > 1 ? index / (count - 1) : 1;
    return {
      x: point.x,
      y: point.y,
      weight: (1 - cfg.trail) + cfg.trail * along,
    };
  });
  return {
    tier: tier.quality,
    maxSamples: tier.maxSamples,
    requested: parsed.length,
    count,
    capped,
    trail: cfg.trail,
    samples,
  };
}

/**
 * Cursor rig: follows a pointer target with exponential damping, keeps a
 * capped trail history, holds the pointer on the target as a static pose under
 * reduced motion, freezes while hidden, switches tier and settings, and
 * exposes reset, pull, trailSamples, snapshot and a cursor snippet.
 */
export function createCursorRig(options = {}) {
  const opts = optionsOf(options, 'createCursorRig');
  let tier = resolveCursorTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = cursorSettings(opts.settings === undefined
    ? {}
    : optionsOf(opts.settings, 'createCursorRig: settings'));
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createCursorRig: reducedMotion');
  let visible = opts.visible === undefined
    ? true
    : booleanOf(opts.visible, 'createCursorRig: visible');
  let time = opts.time === undefined ? 0 : number(opts.time, 'createCursorRig: time');
  let magnets = magnetsOf(opts.magnets, 'createCursorRig: magnets');
  const target = opts.pointer === undefined
    ? { x: 0, y: 0 }
    : pointOf(opts.pointer, 'createCursorRig: pointer');
  let targetX = target.x;
  let targetY = target.y;
  let x = targetX;
  let y = targetY;
  let history = [{ x, y }];
  let updates = 0;

  function pushHistory() {
    history.push({ x, y });
    if (history.length > tier.maxSamples) {
      history = history.slice(history.length - tier.maxSamples);
    }
  }

  function snapshot() {
    return {
      tier: tier.quality,
      maxSamples: tier.maxSamples,
      maxMagnets: tier.maxMagnets,
      resolution: tier.resolution,
      radius: cfg.radius,
      strength: cfg.strength,
      damping: cfg.damping,
      trail: cfg.trail,
      snap: cfg.snap,
      x,
      y,
      targetX,
      targetY,
      offset: Math.sqrt((targetX - x) * (targetX - x) + (targetY - y) * (targetY - y)),
      time,
      reducedMotion,
      visible,
      frozen: reducedMotion || !visible,
      updates,
      magnets: Math.min(magnets.length, tier.maxMagnets),
      requestedMagnets: magnets.length,
      magnetsCapped: magnets.length > tier.maxMagnets,
      history: history.length,
    };
  }

  function setTier(nextTier) {
    tier = resolveCursorTier(nextTier);
    if (history.length > tier.maxSamples) {
      history = history.slice(history.length - tier.maxSamples);
    }
    return { ...tier };
  }

  function setSettings(next) {
    cfg = cursorSettings(next);
    if (reducedMotion) time = 0;
    return { ...cfg };
  }

  function reset() {
    time = 0;
    updates = 0;
    x = targetX;
    y = targetY;
    history = [{ x, y }];
    return snapshot();
  }

  function update(dt, state = {}) {
    const seconds = nonNegative(dt, 'createCursorRig.update: dt');
    const states = optionsOf(state, 'createCursorRig.update');
    if (states.tier !== undefined) {
      tier = resolveCursorTier(states.tier);
      if (history.length > tier.maxSamples) {
        history = history.slice(history.length - tier.maxSamples);
      }
    }
    if (states.settings !== undefined) {
      cfg = cursorSettings(optionsOf(states.settings, 'createCursorRig.update: settings'));
    }
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(
        states.reducedMotion,
        'createCursorRig.update: reducedMotion',
      );
    }
    if (states.visible !== undefined) {
      visible = booleanOf(states.visible, 'createCursorRig.update: visible');
    }
    if (states.pointer !== undefined) {
      const pointer = pointOf(states.pointer, 'createCursorRig.update: pointer');
      targetX = pointer.x;
      targetY = pointer.y;
    }
    if (states.magnets !== undefined) {
      magnets = magnetsOf(states.magnets, 'createCursorRig.update: magnets');
    }
    if (states.time !== undefined) {
      time = number(states.time, 'createCursorRig.update: time');
    }
    if (reducedMotion) {
      time = 0;
      x = targetX;
      y = targetY;
      history = [{ x, y }];
    } else if (visible) {
      const step = Math.min(seconds, 0.05);
      const blend = 1 - Math.exp(-step / cfg.damping);
      x += (targetX - x) * blend;
      y += (targetY - y) * blend;
      time += step;
      updates += 1;
      pushHistory();
    }
    return snapshot();
  }

  function pull(point, overrides = {}) {
    const extra = optionsOf(overrides, 'createCursorRig.pull');
    return magneticPull(point, magnets, {
      tier: tier.quality,
      settings: cfg,
      ...extra,
    });
  }

  function trailSamples(overrides = {}) {
    const extra = optionsOf(overrides, 'createCursorRig.trailSamples');
    return cursorTrail(history, {
      tier: tier.quality,
      settings: cfg,
      ...extra,
    });
  }

  function snippet(overrides = {}) {
    const extra = optionsOf(overrides, 'createCursorRig.snippet');
    return cursorSnippet({
      tier: tier.quality,
      ...cfg,
      x,
      y,
      reducedMotion,
      time,
      ...extra,
    });
  }

  return {
    setTier,
    setSettings,
    reset,
    update,
    pull,
    trailSamples,
    state: snapshot,
    snapshot,
    snippet,
    get tier() { return tier.quality; },
    get maxSamples() { return tier.maxSamples; },
    get maxMagnets() { return tier.maxMagnets; },
    get resolution() { return tier.resolution; },
    get radius() { return cfg.radius; },
    get strength() { return cfg.strength; },
    get damping() { return cfg.damping; },
    get trail() { return cfg.trail; },
    get snap() { return cfg.snap; },
    get x() { return x; },
    get y() { return y; },
    get targetX() { return targetX; },
    get targetY() { return targetY; },
    get time() { return time; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get frozen() { return reducedMotion || !visible; },
    get updates() { return updates; },
    get magnets() { return Math.min(magnets.length, tier.maxMagnets); },
  };
}

export const CURSOR_GLSL_SHA256 = '099a298e0ed033011014a98d7d074c04b1a3b21e8718137a67270086d40665c2';

export const CURSOR_GLSL = String.raw`// Proscenium cursor helper - MIT License
// Spotlight halo, magnetic pull and capped trail samples with tier budgets.
precision highp float;
uniform vec2 uPointer;
uniform float uRadius;
uniform float uStrength;
uniform float uDamping;
uniform float uTrail;
uniform float uSnap;
uniform float uTime;
uniform float uReducedMotion;
varying vec2 vUv;
float cursorHash(float n) {
  return fract(sin(n * 127.1) * 43758.5453123);
}
float cursorHalo(vec2 p, vec2 center, float radius, float strength) {
  float d = distance(p, center) / max(radius, 0.02);
  float falloff = clamp(1.0 - d, 0.0, 1.0);
  return clamp(falloff * falloff * clamp(strength, 0.0, 4.0) * 0.5, 0.0, 1.0);
}
void main() {
  float staticFrame = clamp(uReducedMotion, 0.0, 1.0);
  float time = mix(uTime, 0.0, staticFrame);
  vec2 center = clamp(uPointer, vec2(0.0), vec2(1.0));
  float halo = cursorHalo(vUv, center, clamp(uRadius, 0.02, 1.0), uStrength);
  float samples = max(float(CURSOR_MAX_SAMPLES), 1.0);
  float index = floor(vUv.x * samples);
  float along = fract(vUv.x * samples);
  float angle = index * 0.37 + time * 0.6 * (1.0 - staticFrame);
  vec2 trail = center + vec2(cos(angle), sin(angle)) * 0.08 * (1.0 - along);
  float trailWeight = mix(1.0 - clamp(uTrail, 0.0, 1.0), 1.0, along);
  float trailMask = smoothstep(0.02, 0.0, distance(vUv, trail)) * trailWeight;
  float snapMask = step(clamp(uSnap, 0.0, 1.0), halo + trailMask);
  float damping = clamp(uDamping, 0.02, 2.0);
  float grain = cursorHash(floor(vUv.y * max(float(CURSOR_RESOLUTION), 1.0))) * 0.004;
  float magnets = float(CURSOR_MAX_MAGNETS);
  float pull = clamp(1.0 / (1.0 + damping * samples), 0.0, 1.0) * step(1.0, magnets) * snapMask;
  float alpha = clamp(max(halo, trailMask), 0.0, 1.0);
  gl_FragColor = vec4(alpha, pull, trailWeight * (1.0 - staticFrame) + grain, 1.0);
}`;

/**
 * Cursor snippet descriptor: tier defines CURSOR_MAX_SAMPLES, CURSOR_MAX_MAGNETS
 * and CURSOR_RESOLUTION plus the effective settings defines CURSOR_RADIUS,
 * CURSOR_STRENGTH, CURSOR_DAMPING, CURSOR_TRAIL and CURSOR_SNAP, matching
 * uniforms and a pinned MIT shader hash.
 */
export function cursorSnippet(options = {}) {
  const opts = optionsOf(options, 'cursorSnippet');
  const tier = resolveCursorTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'cursorSnippet');
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'cursorSnippet: reducedMotion');
  const time = opts.time === undefined
    ? 0
    : number(opts.time, 'cursorSnippet: time');
  let px = 0;
  let py = 0;
  if (opts.pointer !== undefined) {
    const pointer = pointOf(opts.pointer, 'cursorSnippet: pointer');
    px = pointer.x;
    py = pointer.y;
  }
  if (opts.x !== undefined) px = number(opts.x, 'cursorSnippet: x');
  if (opts.y !== undefined) py = number(opts.y, 'cursorSnippet: y');
  const uniforms = {
    uPointer: { value: [px, py] },
    uRadius: { value: cfg.radius },
    uStrength: { value: cfg.strength },
    uDamping: { value: cfg.damping },
    uTrail: { value: cfg.trail },
    uSnap: { value: cfg.snap },
    uTime: { value: time },
    uReducedMotion: { value: reducedMotion ? 1 : 0 },
  };
  return {
    name: 'cursor',
    fragment: CURSOR_GLSL,
    uniforms,
    defines: {
      CURSOR_MAX_SAMPLES: tier.maxSamples,
      CURSOR_MAX_MAGNETS: tier.maxMagnets,
      CURSOR_RESOLUTION: tier.resolution,
      CURSOR_RADIUS: cfg.radius,
      CURSOR_STRENGTH: cfg.strength,
      CURSOR_DAMPING: cfg.damping,
      CURSOR_TRAIL: cfg.trail,
      CURSOR_SNAP: cfg.snap,
    },
    tier: tier.quality,
    maxSamples: tier.maxSamples,
    maxMagnets: tier.maxMagnets,
    resolution: tier.resolution,
    radius: cfg.radius,
    strength: cfg.strength,
    damping: cfg.damping,
    trail: cfg.trail,
    snap: cfg.snap,
    pointer: [px, py],
    reducedMotion,
    time,
    enabled: tier.enabled,
    license: 'MIT',
    sha256: CURSOR_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('cursorSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'cursorSnippet.update');
      if (values.pointer !== undefined) {
        const pointer = pointOf(values.pointer, 'cursorSnippet.update: pointer');
        uniforms.uPointer.value = [pointer.x, pointer.y];
      }
      if (values.x !== undefined) {
        uniforms.uPointer.value = [
          number(values.x, 'cursorSnippet.update: x'),
          uniforms.uPointer.value[1],
        ];
      }
      if (values.y !== undefined) {
        uniforms.uPointer.value = [
          uniforms.uPointer.value[0],
          number(values.y, 'cursorSnippet.update: y'),
        ];
      }
      if (values.radius !== undefined) {
        uniforms.uRadius.value = clamp(
          number(values.radius, 'cursorSnippet.update: radius'),
          0.02,
          1,
        );
      }
      if (values.strength !== undefined) {
        uniforms.uStrength.value = clamp(
          number(values.strength, 'cursorSnippet.update: strength'),
          0,
          4,
        );
      }
      if (values.damping !== undefined) {
        uniforms.uDamping.value = clamp(
          number(values.damping, 'cursorSnippet.update: damping'),
          0.02,
          2,
        );
      }
      if (values.trail !== undefined) {
        uniforms.uTrail.value = clamp(
          number(values.trail, 'cursorSnippet.update: trail'),
          0,
          1,
        );
      }
      if (values.snap !== undefined) {
        uniforms.uSnap.value = clamp(
          number(values.snap, 'cursorSnippet.update: snap'),
          0,
          1,
        );
      }
      if (values.time !== undefined) {
        uniforms.uTime.value = number(values.time, 'cursorSnippet.update: time');
      }
      if (values.reducedMotion !== undefined) {
        uniforms.uReducedMotion.value = booleanOf(
          values.reducedMotion,
          'cursorSnippet.update: reducedMotion',
        ) ? 1 : 0;
      }
    },
  };
}

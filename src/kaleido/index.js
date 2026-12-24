// Opt-in kaleidoscope symmetry folding module: tier sector, segment and
// resolution budgets; validated and clamped sector, rotation, spin, zoom,
// center, twist and mirror descriptors; fundamental-wedge mirror folding with
// radial twist; folded polyline point sets capped by the tier segment budget;
// a rig with reduced-motion static frame, visibility freeze, spin animation,
// tier and settings switching, reset and snapshot; and a hash-pinned MIT
// kaleido GLSL snippet. Plain data only: no three import and no scene objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const RAD = Math.PI / 180;

const TIERS = {
  high: { maxSectors: 48, maxSegments: 4096, resolution: 2048 },
  medium: { maxSectors: 24, maxSegments: 2048, resolution: 1024 },
  low: { maxSectors: 12, maxSegments: 1024, resolution: 512 },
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

function sectorCount(value, fallback, name, max = 64) {
  if (value === undefined) return fallback;
  const rounded = Math.round(number(value, name));
  if (rounded < 2 || rounded > max) {
    return clamp(rounded, 2, max);
  }
  return rounded;
}

function settingsOf(options, name) {
  const raw = options.settings === undefined
    ? options
    : optionsOf(options.settings, `${name}: settings`);
  return kaleidoSettings(raw);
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

function effectiveSectors(cfg, tier) {
  return Math.max(2, Math.min(cfg.sectors, tier.maxSectors));
}

function wrapDegrees(value) {
  const wrapped = ((value % 360) + 360) % 360;
  return wrapped === 0 ? 0 : wrapped;
}

/** Resolve tier budgets for kaleido folding; unknown tiers fall back to high. */
export function resolveKaleidoTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxSectors, maxSegments, resolution } = TIERS[quality];
  return {
    quality,
    maxSectors,
    maxSegments,
    resolution,
    enabled: true,
  };
}

/**
 * Validated and clamped kaleido descriptor: integer symmetry sectors, initial
 * rotation in degrees, spin in degrees per second, zoom factor, normalized
 * fold center, radial twist and mirror flag. Numeric fields clamp to safe
 * ranges and non-number values throw; sectors round to the nearest integer.
 */
export function kaleidoSettings(options = {}) {
  const opts = optionsOf(options, 'kaleidoSettings');
  return {
    sectors: sectorCount(opts.sectors, 8, 'kaleidoSettings: sectors'),
    rotation: bounded(opts.rotation, 0, -360, 360, 'kaleidoSettings: rotation'),
    spin: bounded(opts.spin, 12, -180, 180, 'kaleidoSettings: spin'),
    zoom: bounded(opts.zoom, 1, 0.2, 8, 'kaleidoSettings: zoom'),
    centerX: bounded(opts.centerX, 0.5, 0, 1, 'kaleidoSettings: centerX'),
    centerY: bounded(opts.centerY, 0.5, 0, 1, 'kaleidoSettings: centerY'),
    twist: bounded(opts.twist, 0, 0, 1, 'kaleidoSettings: twist'),
    mirror: opts.mirror === undefined
      ? true
      : booleanOf(opts.mirror, 'kaleidoSettings: mirror'),
  };
}

/**
 * Fold one point into the fundamental wedge. The point is shifted by the
 * normalized fold center, scaled by zoom, rotated by rotation degrees and
 * mapped into a wedge of 2*PI/sectors radians. When mirror is set, points past
 * half the wedge reflect into the first half and report mirrored. Radial twist
 * adds twist * radius radians to the folded angle. The effective sector count
 * is capped by the tier sector budget.
 */
export function mirrorFold(point, options = {}) {
  const opts = optionsOf(options, 'mirrorFold');
  const tier = resolveKaleidoTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'mirrorFold');
  const { x, y } = pointOf(point, 'mirrorFold: point');
  const sectors = effectiveSectors(cfg, tier);
  const dx = (x - cfg.centerX) * 2 * cfg.zoom;
  const dy = (y - cfg.centerY) * 2 * cfg.zoom;
  const r = Math.hypot(dx, dy);
  const theta = Math.atan2(dy, dx) - cfg.rotation * RAD;
  const wedge = (Math.PI * 2) / sectors;
  const turns = theta / wedge;
  const base = Math.floor(turns);
  const sector = ((base % sectors) + sectors) % sectors;
  let angle = (turns - base) * wedge;
  let mirrored = false;
  if (cfg.mirror && angle > wedge / 2) {
    angle = wedge - angle;
    mirrored = true;
  }
  const foldedAngle = angle + cfg.twist * r;
  return {
    tier: tier.quality,
    sectors,
    wedge,
    x: Math.cos(foldedAngle) * r,
    y: Math.sin(foldedAngle) * r,
    r,
    angle: foldedAngle,
    local: angle,
    sector,
    mirrored,
    zoom: cfg.zoom,
    twist: cfg.twist,
  };
}

/**
 * Fold a polyline point list into the fundamental wedge. Each point is an
 * [x, y] pair or an { x, y } object; the list is capped by the tier segment
 * budget and every kept point is folded with mirrorFold using the shared tier
 * and settings. Source coordinates are preserved beside the folded result and
 * the input array is never mutated.
 */
export function foldPoints(points, options = {}) {
  if (!Array.isArray(points)) {
    throw TYPE('foldPoints: points must be an array');
  }
  const opts = optionsOf(options, 'foldPoints');
  const tier = resolveKaleidoTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'foldPoints');
  const capped = points.length > tier.maxSegments;
  const kept = points.slice(0, tier.maxSegments).map((point, index) => {
    const source = pointOf(point, `foldPoints: points[${index}]`);
    const folded = mirrorFold(source, { tier: tier.quality, settings: cfg });
    return {
      index,
      sourceX: source.x,
      sourceY: source.y,
      ...folded,
    };
  });
  const sectors = effectiveSectors(cfg, tier);
  return {
    tier: tier.quality,
    maxSectors: tier.maxSectors,
    maxSegments: tier.maxSegments,
    resolution: tier.resolution,
    sectors,
    requestedSectors: cfg.sectors,
    sectorsCapped: cfg.sectors > tier.maxSectors,
    capped,
    count: kept.length,
    points: kept,
  };
}

/**
 * Kaleido rig: holds folding settings and tier for the current frame, advances
 * the rotation angle by spin while visible, holds the static rotation frame
 * under reduced motion, freezes while hidden, switches tier and settings,
 * and exposes reset, snapshot and a kaleido snippet.
 */
export function createKaleidoRig(options = {}) {
  const opts = optionsOf(options, 'createKaleidoRig');
  let tier = resolveKaleidoTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = kaleidoSettings(opts.settings === undefined
    ? {}
    : optionsOf(opts.settings, 'createKaleidoRig: settings'));
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createKaleidoRig: reducedMotion');
  let visible = opts.visible === undefined
    ? true
    : booleanOf(opts.visible, 'createKaleidoRig: visible');
  let angle = opts.angle === undefined
    ? cfg.rotation
    : number(opts.angle, 'createKaleidoRig: angle');
  let updates = 0;

  function snapshot() {
    const sectors = effectiveSectors(cfg, tier);
    return {
      tier: tier.quality,
      maxSectors: tier.maxSectors,
      maxSegments: tier.maxSegments,
      resolution: tier.resolution,
      sectors,
      requestedSectors: cfg.sectors,
      sectorsCapped: cfg.sectors > tier.maxSectors,
      wedge: (Math.PI * 2) / sectors,
      rotation: cfg.rotation,
      spin: cfg.spin,
      zoom: cfg.zoom,
      centerX: cfg.centerX,
      centerY: cfg.centerY,
      twist: cfg.twist,
      mirror: cfg.mirror,
      angle,
      reducedMotion,
      visible,
      frozen: reducedMotion || !visible,
      updates,
    };
  }

  function setTier(nextTier) {
    tier = resolveKaleidoTier(nextTier);
    return { ...tier };
  }

  function setSettings(next) {
    cfg = kaleidoSettings(next);
    if (reducedMotion) angle = cfg.rotation;
    return { ...cfg };
  }

  function reset() {
    angle = cfg.rotation;
    updates = 0;
    return snapshot();
  }

  function update(dt, state = {}) {
    const seconds = nonNegative(dt, 'createKaleidoRig.update: dt');
    const states = optionsOf(state, 'createKaleidoRig.update');
    if (states.tier !== undefined) {
      tier = resolveKaleidoTier(states.tier);
    }
    if (states.settings !== undefined) {
      cfg = kaleidoSettings(
        optionsOf(states.settings, 'createKaleidoRig.update: settings'),
      );
    }
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(
        states.reducedMotion,
        'createKaleidoRig.update: reducedMotion',
      );
    }
    if (states.visible !== undefined) {
      visible = booleanOf(states.visible, 'createKaleidoRig.update: visible');
    }
    if (states.angle !== undefined) {
      angle = number(states.angle, 'createKaleidoRig.update: angle');
    }
    if (reducedMotion) {
      angle = cfg.rotation;
    } else if (visible) {
      const step = Math.min(seconds, 0.05);
      angle = wrapDegrees(angle + cfg.spin * step);
      updates += 1;
    }
    return snapshot();
  }

  function snippet(overrides = {}) {
    const extra = optionsOf(overrides, 'createKaleidoRig.snippet');
    return kaleidoSnippet({
      tier: tier.quality,
      ...cfg,
      reducedMotion,
      angle,
      ...extra,
    });
  }

  return {
    setTier,
    setSettings,
    reset,
    update,
    state: snapshot,
    snapshot,
    snippet,
    get tier() { return tier.quality; },
    get maxSectors() { return tier.maxSectors; },
    get maxSegments() { return tier.maxSegments; },
    get resolution() { return tier.resolution; },
    get sectors() { return effectiveSectors(cfg, tier); },
    get requestedSectors() { return cfg.sectors; },
    get sectorsCapped() { return cfg.sectors > tier.maxSectors; },
    get wedge() { return (Math.PI * 2) / effectiveSectors(cfg, tier); },
    get rotation() { return cfg.rotation; },
    get spin() { return cfg.spin; },
    get zoom() { return cfg.zoom; },
    get centerX() { return cfg.centerX; },
    get centerY() { return cfg.centerY; },
    get twist() { return cfg.twist; },
    get mirror() { return cfg.mirror; },
    get angle() { return angle; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get frozen() { return reducedMotion || !visible; },
    get updates() { return updates; },
  };
}

export const KALEIDO_GLSL_SHA256 = '9d31f7be2f28dd474b6356ee988acec417870a73b3446f6638c0c2eb26f877ff';

export const KALEIDO_GLSL = String.raw`// Proscenium kaleido helper - MIT License
// Mirror-folded kaleidoscope wedge sampling with tier sector and resolution budgets.
precision highp float;
uniform float uSectors;
uniform float uRotation;
uniform float uSpin;
uniform float uZoom;
uniform float uCenterX;
uniform float uCenterY;
uniform float uTwist;
uniform float uMirror;
uniform float uAngle;
uniform float uReducedMotion;
varying vec2 vUv;
vec2 kaleidoFold(vec2 p, float sectors, float rotation, float twist, float mirrorOn) {
  float wedge = 6.283185307179586 / max(sectors, 2.0);
  float theta = atan(p.y, p.x) - rotation;
  float turns = theta / wedge;
  float base = floor(turns);
  float sector = mod(base, sectors);
  float angle = (turns - base) * wedge;
  float flipped = step(wedge * 0.5, angle) * mirrorOn;
  angle = mix(angle, wedge - angle, flipped);
  angle += twist * length(p);
  return vec2(cos(angle), sin(angle)) * length(p) + vec2(0.0, 0.0) * sector;
}
void main() {
  float sectors = clamp(min(float(KALEIDO_SECTORS), float(KALEIDO_MAX_SECTORS)), 2.0, 64.0);
  float maxSectors = max(float(KALEIDO_MAX_SECTORS), 2.0);
  float maxSegments = max(float(KALEIDO_MAX_SEGMENTS), 1.0);
  float resolution = max(float(KALEIDO_RESOLUTION), 1.0);
  float rotation = (float(KALEIDO_ROTATION) + uRotation) * 0.017453292519943295;
  float angle = mix(float(KALEIDO_ROTATION), uAngle, step(0.000001, abs(uAngle))) * 0.017453292519943295;
  float zoom = clamp(mix(float(KALEIDO_ZOOM), uZoom, step(0.000001, uZoom)), 0.2, 8.0);
  float centerX = clamp(mix(float(KALEIDO_CENTER_X), uCenterX, step(0.000001, uCenterX)), 0.0, 1.0);
  float centerY = clamp(mix(float(KALEIDO_CENTER_Y), uCenterY, step(0.000001, uCenterY)), 0.0, 1.0);
  float twist = clamp(mix(float(KALEIDO_TWIST), uTwist, step(0.000001, uTwist)), 0.0, 1.0);
  float mirrorOn = step(0.5, mix(float(KALEIDO_MIRROR), uMirror, step(0.000001, uMirror)));
  float staticFrame = clamp(uReducedMotion, 0.0, 1.0);
  float turn = mix(angle, rotation, 1.0 - staticFrame);
  float usedSectors = clamp(min(sectors, maxSectors), 2.0, 64.0);
  vec2 p = (vUv - vec2(centerX, centerY)) * 2.0 * zoom;
  vec2 folded = kaleidoFold(p, usedSectors, turn, twist, mirrorOn);
  float stepSize = max(1.0 / resolution, 1.0 / maxSegments);
  float ring = smoothstep(0.0, stepSize, 1.0 - abs(length(folded) - 0.8));
  gl_FragColor = vec4(vec3(abs(folded.x), abs(folded.y), ring * (1.0 - staticFrame)), 1.0);
}`;

/**
 * Kaleido snippet descriptor: tier defines KALEIDO_MAX_SECTORS,
 * KALEIDO_MAX_SEGMENTS and KALEIDO_RESOLUTION plus the effective settings
 * defines KALEIDO_SECTORS, KALEIDO_ROTATION, KALEIDO_SPIN, KALEIDO_ZOOM,
 * KALEIDO_CENTER_X, KALEIDO_CENTER_Y, KALEIDO_TWIST and KALEIDO_MIRROR,
 * matching uniforms and a pinned MIT shader hash.
 */
export function kaleidoSnippet(options = {}) {
  const opts = optionsOf(options, 'kaleidoSnippet');
  const tier = resolveKaleidoTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'kaleidoSnippet');
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'kaleidoSnippet: reducedMotion');
  const angle = opts.angle === undefined
    ? cfg.rotation
    : number(opts.angle, 'kaleidoSnippet: angle');
  const sectors = effectiveSectors(cfg, tier);
  const wedge = (Math.PI * 2) / sectors;
  const uniforms = {
    uSectors: { value: sectors },
    uRotation: { value: cfg.rotation },
    uSpin: { value: cfg.spin },
    uZoom: { value: cfg.zoom },
    uCenterX: { value: cfg.centerX },
    uCenterY: { value: cfg.centerY },
    uTwist: { value: cfg.twist },
    uMirror: { value: cfg.mirror ? 1 : 0 },
    uAngle: { value: angle },
    uReducedMotion: { value: reducedMotion ? 1 : 0 },
  };
  return {
    name: 'kaleido',
    fragment: KALEIDO_GLSL,
    uniforms,
    defines: {
      KALEIDO_MAX_SECTORS: tier.maxSectors,
      KALEIDO_MAX_SEGMENTS: tier.maxSegments,
      KALEIDO_RESOLUTION: tier.resolution,
      KALEIDO_SECTORS: sectors,
      KALEIDO_ROTATION: cfg.rotation,
      KALEIDO_SPIN: cfg.spin,
      KALEIDO_ZOOM: cfg.zoom,
      KALEIDO_CENTER_X: cfg.centerX,
      KALEIDO_CENTER_Y: cfg.centerY,
      KALEIDO_TWIST: cfg.twist,
      KALEIDO_MIRROR: cfg.mirror ? 1 : 0,
    },
    tier: tier.quality,
    maxSectors: tier.maxSectors,
    maxSegments: tier.maxSegments,
    resolution: tier.resolution,
    sectors,
    requestedSectors: cfg.sectors,
    sectorsCapped: cfg.sectors > tier.maxSectors,
    wedge,
    rotation: cfg.rotation,
    spin: cfg.spin,
    zoom: cfg.zoom,
    centerX: cfg.centerX,
    centerY: cfg.centerY,
    twist: cfg.twist,
    mirror: cfg.mirror,
    reducedMotion,
    angle,
    enabled: tier.enabled,
    license: 'MIT',
    sha256: KALEIDO_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('kaleidoSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'kaleidoSnippet.update');
      if (values.sectors !== undefined) {
        const rounded = Math.round(
          number(values.sectors, 'kaleidoSnippet.update: sectors'),
        );
        uniforms.uSectors.value = Math.min(
          tier.maxSectors,
          clamp(rounded, 2, 64),
        );
      }
      if (values.rotation !== undefined) {
        uniforms.uRotation.value = clamp(
          number(values.rotation, 'kaleidoSnippet.update: rotation'),
          -360,
          360,
        );
      }
      if (values.spin !== undefined) {
        uniforms.uSpin.value = clamp(
          number(values.spin, 'kaleidoSnippet.update: spin'),
          -180,
          180,
        );
      }
      if (values.zoom !== undefined) {
        uniforms.uZoom.value = clamp(
          number(values.zoom, 'kaleidoSnippet.update: zoom'),
          0.2,
          8,
        );
      }
      if (values.centerX !== undefined) {
        uniforms.uCenterX.value = clamp(
          number(values.centerX, 'kaleidoSnippet.update: centerX'),
          0,
          1,
        );
      }
      if (values.centerY !== undefined) {
        uniforms.uCenterY.value = clamp(
          number(values.centerY, 'kaleidoSnippet.update: centerY'),
          0,
          1,
        );
      }
      if (values.twist !== undefined) {
        uniforms.uTwist.value = clamp(
          number(values.twist, 'kaleidoSnippet.update: twist'),
          0,
          1,
        );
      }
      if (values.mirror !== undefined) {
        uniforms.uMirror.value = booleanOf(
          values.mirror,
          'kaleidoSnippet.update: mirror',
        ) ? 1 : 0;
      }
      if (values.angle !== undefined) {
        uniforms.uAngle.value = number(values.angle, 'kaleidoSnippet.update: angle');
      }
      if (values.reducedMotion !== undefined) {
        uniforms.uReducedMotion.value = booleanOf(
          values.reducedMotion,
          'kaleidoSnippet.update: reducedMotion',
        ) ? 1 : 0;
      }
    },
  };
}

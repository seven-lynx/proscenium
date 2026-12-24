// Opt-in panoramic and 360 viewing module: tier width, height, pixel and
// hotspot budgets; validated and clamped yaw, pitch, fov and inertia
// descriptors; aspect-fit tier resolutions; equirectangular UV and direction
// projection; bearing hotspot projection into the view frustum; exponential
// angular inertia decay with a stop threshold; a capped-hotspot rig with
// reduced-motion static view, visibility freeze and tier switching; and a
// hash-pinned MIT panorama GLSL snippet. Plain data only: no three import and
// no DOM listeners.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const RAD = Math.PI / 180;

const TIERS = {
  high: { maxWidth: 3840, maxHeight: 1920, maxPixels: 7372800, hotspotCap: 256 },
  medium: { maxWidth: 2560, maxHeight: 1280, maxPixels: 3276800, hotspotCap: 128 },
  low: { maxWidth: 1280, maxHeight: 640, maxPixels: 819200, hotspotCap: 64 },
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

function wrapYaw(value) {
  const wrapped = ((((value + 180) % 360) + 360) % 360) - 180;
  return wrapped;
}

function bearingOf(value, name) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw TYPE(`${name} must be a hotspot with yaw and pitch`);
  }
  return {
    yaw: number(value.yaw, `${name}.yaw`),
    pitch: number(value.pitch, `${name}.pitch`),
  };
}

function angularOf(value, name) {
  if (Array.isArray(value)) {
    if (value.length !== 2) throw TYPE(`${name} must be an angular velocity`);
    return { yaw: number(value[0], `${name}[0]`), pitch: number(value[1], `${name}[1]`) };
  }
  if (value !== null && typeof value === 'object') {
    const yaw = value.yaw ?? value.x;
    const pitch = value.pitch ?? value.y;
    return { yaw: number(yaw, `${name}.yaw`), pitch: number(pitch, `${name}.pitch`) };
  }
  throw TYPE(`${name} must be an angular velocity`);
}

function deltaOf(value, name) {
  if (Array.isArray(value)) {
    if (value.length !== 2) throw TYPE(`${name} must be a drag delta`);
    return { dx: number(value[0], `${name}[0]`), dy: number(value[1], `${name}[1]`) };
  }
  if (value !== null && typeof value === 'object') {
    const dx = value.dx ?? value.x;
    const dy = value.dy ?? value.y;
    return { dx: number(dx, `${name}.dx`), dy: number(dy, `${name}.dy`) };
  }
  throw TYPE(`${name} must be a drag delta`);
}

function viewOf(value, name) {
  const opts = value === undefined ? {} : optionsOf(value, name);
  return {
    yaw: opts.yaw === undefined ? 0 : wrapYaw(number(opts.yaw, `${name}.yaw`)),
    pitch: opts.pitch === undefined ? 0 : range(opts.pitch, -85, 85, `${name}.pitch`),
    fov: opts.fov === undefined ? 75 : range(opts.fov, 30, 110, `${name}.fov`),
    aspect: opts.aspect === undefined ? 16 / 9 : positive(opts.aspect, `${name}.aspect`),
  };
}

/** Resolve tier budgets for panoramic viewing; unknown tiers fall back to high. */
export function resolvePanoramaTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxWidth, maxHeight, maxPixels, hotspotCap } = TIERS[quality];
  return { quality, maxWidth, maxHeight, maxPixels, hotspotCap, enabled: true };
}

/**
 * Validated panorama descriptor: yaw, pitch and fov view defaults, inertia
 * decay and stop threshold, and pointer drag yaw and pitch gains. Numeric
 * fields clamp to a safe range and non-numeric values throw.
 */
export function panoramaSettings(options = {}) {
  const opts = optionsOf(options, 'panoramaSettings');
  return {
    yaw: opts.yaw === undefined ? 0 : range(opts.yaw, -180, 180, 'panoramaSettings: yaw'),
    pitch: opts.pitch === undefined ? 0 : range(opts.pitch, -85, 85, 'panoramaSettings: pitch'),
    fov: opts.fov === undefined ? 75 : range(opts.fov, 30, 110, 'panoramaSettings: fov'),
    inertiaDecay: opts.inertiaDecay === undefined
      ? 0.93
      : range(opts.inertiaDecay, 0.5, 0.999, 'panoramaSettings: inertiaDecay'),
    inertiaMin: opts.inertiaMin === undefined
      ? 0.02
      : range(opts.inertiaMin, 0, 1, 'panoramaSettings: inertiaMin'),
    yawGain: opts.yawGain === undefined ? 1 : range(opts.yawGain, 0.05, 4, 'panoramaSettings: yawGain'),
    pitchGain: opts.pitchGain === undefined ? 1 : range(opts.pitchGain, 0.05, 4, 'panoramaSettings: pitchGain'),
  };
}

/**
 * Aspect-fit tier resolution: width starts at the tier max width, height is
 * derived from the aspect, then both are capped by the tier max height, with
 * a minimum of one pixel per axis.
 */
export function panoramaSize(tier = 'high', aspect = 2) {
  const resolved = resolvePanoramaTier(tier);
  const ratio = positive(aspect, 'panoramaSize: aspect');
  let width = resolved.maxWidth;
  let height = Math.max(1, Math.round(width / ratio));
  if (height > resolved.maxHeight) {
    height = resolved.maxHeight;
    width = Math.max(1, Math.round(height * ratio));
  }
  if (width > resolved.maxWidth) {
    width = resolved.maxWidth;
    height = Math.max(1, Math.round(width / ratio));
  }
  const pixels = width * height;
  return {
    tier: resolved.quality,
    aspect: ratio,
    width,
    height,
    pixels,
    maxWidth: resolved.maxWidth,
    maxHeight: resolved.maxHeight,
    maxPixels: resolved.maxPixels,
  };
}

/**
 * Equirectangular projection: wrapped yaw and clamped pitch to UV in [0, 1]
 * and a unit direction on the viewing sphere (yaw 0, pitch 0 looks down -z).
 */
export function equirectUV(yaw, pitch) {
  const yawValue = wrapYaw(number(yaw, 'equirectUV: yaw'));
  const pitchValue = clamp(number(pitch, 'equirectUV: pitch'), -90, 90);
  const yawRad = yawValue * RAD;
  const pitchRad = pitchValue * RAD;
  const u = yawValue / 360 + 0.5;
  const v = 0.5 - pitchValue / 180;
  const direction = [
    Math.sin(yawRad) * Math.cos(pitchRad),
    Math.sin(pitchRad),
    -Math.cos(yawRad) * Math.cos(pitchRad),
  ];
  return { yaw: yawValue, pitch: pitchValue, u, v, direction };
}

/**
 * Project a bearing hotspot (yaw, pitch in degrees) into the current view
 * frustum (yaw, pitch, fov and aspect). Returns NDC x and y, screen UV, depth,
 * wrapped delta yaw and pitch, and behind/visible flags. A point behind the
 * view has visible false, behind true and zeroed NDC with centered UV.
 */
export function hotspotBearing(hotspot, view = {}) {
  const h = bearingOf(hotspot, 'hotspotBearing: hotspot');
  const v = viewOf(view, 'hotspotBearing: view');
  const yaw = wrapYaw(h.yaw);
  const pitch = clamp(h.pitch, -90, 90);
  const yawRad = yaw * RAD;
  const pitchRad = pitch * RAD;
  const dx = Math.sin(yawRad) * Math.cos(pitchRad);
  const dy = Math.sin(pitchRad);
  const dz = -Math.cos(yawRad) * Math.cos(pitchRad);
  const yawView = v.yaw * RAD;
  const pitchView = v.pitch * RAD;
  const x1 = dx * Math.cos(yawView) + dz * Math.sin(yawView);
  const z1 = -dx * Math.sin(yawView) + dz * Math.cos(yawView);
  const cosPitch = Math.cos(-pitchView);
  const sinPitch = Math.sin(-pitchView);
  const y2 = dy * cosPitch - z1 * sinPitch;
  const z2 = dy * sinPitch + z1 * cosPitch;
  const depth = -z2;
  const behind = depth <= 1e-9;
  const focal = 1 / Math.tan((v.fov * RAD) / 2);
  const x = behind ? 0 : (x1 * focal / v.aspect) / depth;
  const y = behind ? 0 : (y2 * focal) / depth;
  const visible = !behind && Math.abs(x) <= 1 && Math.abs(y) <= 1;
  return {
    yaw,
    pitch,
    deltaYaw: wrapYaw(yaw - v.yaw),
    deltaPitch: pitch - v.pitch,
    x,
    y,
    u: x / 2 + 0.5,
    v: 0.5 - y / 2,
    depth,
    fov: v.fov,
    aspect: v.aspect,
    behind,
    visible,
  };
}

/**
 * Angular inertia step: exponential yaw and pitch velocity decay per
 * 60 Hz-normalized second, a stop threshold below inertiaMin, and the
 * integrated angular offset over dt.
 */
export function panoramaInertia(velocity, dt, options = {}) {
  const opts = optionsOf(options, 'panoramaInertia');
  const cfg = panoramaSettings(opts);
  const tier = resolvePanoramaTier(opts.tier === undefined ? 'high' : opts.tier);
  const v = angularOf(velocity, 'panoramaInertia: velocity');
  const seconds = nonNegative(dt, 'panoramaInertia: dt');
  const factor = Math.pow(cfg.inertiaDecay, seconds * 60);
  let yaw = v.yaw * factor;
  let pitch = v.pitch * factor;
  if (Math.hypot(yaw, pitch) < cfg.inertiaMin) {
    yaw = 0;
    pitch = 0;
  }
  return {
    yaw,
    pitch,
    dyaw: yaw * seconds,
    dpitch: pitch * seconds,
    speed: Math.hypot(yaw, pitch),
    factor,
    stopped: yaw === 0 && pitch === 0,
    tier: tier.quality,
  };
}

export const PANORAMA_GLSL_SHA256 = '6acb9cb681353d9e6d1abb5b804038c33af6a165fb2d3944896d97cb9cf26ae2';

export const PANORAMA_GLSL = String.raw`// Proscenium panorama helper - MIT License
// Equirectangular direction and sampling helper for a 360 view.
precision highp float;
uniform float uYaw;
uniform float uPitch;
uniform float uFov;
uniform float uAspect;
uniform float uReducedMotion;
varying vec2 vUv;
const float PANORAMA_PI = 3.141592653589793;
vec3 panoramaDirection(float yaw, float pitch) {
  float sy = sin(yaw);
  float cy = cos(yaw);
  float sp = sin(pitch);
  float cp = cos(pitch);
  return vec3(sy * cp, sp, -cy * cp);
}
void main() {
  float maxWidth = max(float(PANORAMA_MAX_WIDTH), 1.0);
  float maxHeight = max(float(PANORAMA_MAX_HEIGHT), 1.0);
  float hotspotCap = max(float(PANORAMA_HOTSPOT_CAP), 1.0);
  float staticMode = clamp(step(0.5, uReducedMotion), 0.0, 1.0);
  float baseFov = clamp(float(PANORAMA_FOV), 30.0, 110.0);
  float decay = mix(clamp(float(PANORAMA_INERTIA_DECAY), 0.0, 0.999), 0.0, staticMode);
  float yaw = radians(mix(uYaw, 0.0, staticMode));
  float pitch = radians(mix(clamp(uPitch, -85.0, 85.0), 0.0, staticMode));
  float fov = clamp(mix(uFov, baseFov, staticMode), 30.0, 110.0);
  float aspect = clamp(uAspect, 0.001, maxWidth / maxHeight);
  vec2 ndc = vUv * 2.0 - 1.0;
  float focal = 1.0 / tan(radians(fov) * 0.5);
  vec3 ray = normalize(vec3(ndc.x * aspect / focal, ndc.y / focal, -1.0));
  float cy = cos(yaw);
  float sy = sin(yaw);
  float cp = cos(pitch);
  float sp = sin(pitch);
  vec3 panned = vec3(ray.x * cy + ray.z * sy, ray.y, -ray.x * sy + ray.z * cy);
  ray = normalize(vec3(panned.x, panned.y * cp - panned.z * sp, panned.y * sp + panned.z * cp));
  float lon = atan(ray.x, -ray.z);
  float lat = asin(clamp(ray.y, -1.0, 1.0));
  vec2 uv = vec2(lon / (2.0 * PANORAMA_PI) + 0.5, 0.5 - lat / PANORAMA_PI);
  float hotspotWeight = clamp(float(PANORAMA_HOTSPOT_CAP) / hotspotCap, 0.0, 1.0) * 0.0;
  gl_FragColor = vec4(clamp(uv, 0.0, 1.0), clamp(fov / 180.0, 0.0, 1.0), clamp(decay + hotspotWeight, 0.0, 1.0));
}`;

/**
 * Panorama snippet descriptor: tier defines PANORAMA_MAX_WIDTH,
 * PANORAMA_MAX_HEIGHT, PANORAMA_HOTSPOT_CAP, PANORAMA_INERTIA_DECAY and
 * PANORAMA_FOV, uniforms for yaw, pitch, fov, aspect and reduced motion, and a
 * pinned MIT shader hash. No three import.
 */
export function panoramaSnippet(options = {}) {
  const opts = optionsOf(options, 'panoramaSnippet');
  const tier = resolvePanoramaTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = panoramaSettings(opts);
  const yaw = opts.yaw === undefined ? cfg.yaw : wrapYaw(number(opts.yaw, 'panoramaSnippet: yaw'));
  const pitch = opts.pitch === undefined ? cfg.pitch : range(opts.pitch, -85, 85, 'panoramaSnippet: pitch');
  const fov = opts.fov === undefined ? cfg.fov : range(opts.fov, 30, 110, 'panoramaSnippet: fov');
  const aspect = opts.aspect === undefined ? 16 / 9 : positive(opts.aspect, 'panoramaSnippet: aspect');
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'panoramaSnippet: reducedMotion');
  const uniforms = {
    uYaw: { value: yaw },
    uPitch: { value: pitch },
    uFov: { value: fov },
    uAspect: { value: aspect },
    uReducedMotion: { value: reducedMotion ? 1 : 0 },
  };
  return {
    name: 'panorama',
    fragment: PANORAMA_GLSL,
    uniforms,
    defines: {
      PANORAMA_MAX_WIDTH: tier.maxWidth,
      PANORAMA_MAX_HEIGHT: tier.maxHeight,
      PANORAMA_HOTSPOT_CAP: tier.hotspotCap,
      PANORAMA_INERTIA_DECAY: cfg.inertiaDecay,
      PANORAMA_FOV: cfg.fov,
    },
    tier: tier.quality,
    maxWidth: tier.maxWidth,
    maxHeight: tier.maxHeight,
    maxPixels: tier.maxPixels,
    hotspotCap: tier.hotspotCap,
    yaw,
    pitch,
    fov,
    aspect,
    inertiaDecay: cfg.inertiaDecay,
    inertiaMin: cfg.inertiaMin,
    yawGain: cfg.yawGain,
    pitchGain: cfg.pitchGain,
    reducedMotion,
    enabled: tier.enabled,
    license: 'MIT',
    sha256: PANORAMA_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('panoramaSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'panoramaSnippet.update');
      if (values.yaw !== undefined) {
        uniforms.uYaw.value = wrapYaw(number(values.yaw, 'panoramaSnippet.update: yaw'));
      }
      if (values.pitch !== undefined) {
        uniforms.uPitch.value = range(values.pitch, -85, 85, 'panoramaSnippet.update: pitch');
      }
      if (values.fov !== undefined) {
        uniforms.uFov.value = range(values.fov, 30, 110, 'panoramaSnippet.update: fov');
      }
      if (values.aspect !== undefined) {
        uniforms.uAspect.value = positive(values.aspect, 'panoramaSnippet.update: aspect');
      }
      if (values.reducedMotion !== undefined) {
        uniforms.uReducedMotion.value = booleanOf(values.reducedMotion, 'panoramaSnippet.update: reducedMotion') ? 1 : 0;
      }
    },
  };
}

/**
 * Panorama rig: drag-driven yaw and pitch, angular velocity and inertia decay
 * after release, capped hotspot projection, fov changes, reduced-motion static
 * view, visibility freeze, tier and settings switching, reset and snippet
 * helpers. DOM listeners stay with the caller; this rig consumes plain drag
 * deltas.
 */
export function createPanoramaRig(options = {}) {
  const opts = optionsOf(options, 'createPanoramaRig');
  let tier = resolvePanoramaTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = panoramaSettings(opts.settings === undefined ? {} : opts.settings);
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createPanoramaRig: reducedMotion');
  let visible = opts.visible === undefined ? true : booleanOf(opts.visible, 'createPanoramaRig: visible');
  let aspect = opts.aspect === undefined ? 2 : positive(opts.aspect, 'createPanoramaRig: aspect');
  let yaw = opts.yaw === undefined ? cfg.yaw : wrapYaw(number(opts.yaw, 'createPanoramaRig: yaw'));
  let pitch = opts.pitch === undefined ? cfg.pitch : range(opts.pitch, -85, 85, 'createPanoramaRig: pitch');
  let fov = opts.fov === undefined ? cfg.fov : range(opts.fov, 30, 110, 'createPanoramaRig: fov');
  let velocity = opts.velocity === undefined
    ? { yaw: 0, pitch: 0 }
    : angularOf(opts.velocity, 'createPanoramaRig: velocity');
  let dragging = false;

  function setTier(nextTier) {
    tier = resolvePanoramaTier(nextTier);
    return { ...tier };
  }

  function setSettings(next) {
    cfg = panoramaSettings(next);
    return { ...cfg };
  }

  function settingsView() {
    return { ...cfg };
  }

  function speedOf() {
    return Math.hypot(velocity.yaw, velocity.pitch);
  }

  function reset() {
    yaw = cfg.yaw;
    pitch = cfg.pitch;
    fov = cfg.fov;
    velocity = { yaw: 0, pitch: 0 };
    dragging = false;
    return snapshot();
  }

  function snapshot() {
    const speed = speedOf();
    const size = panoramaSize(tier.quality, aspect);
    const reason = reducedMotion
      ? 'reduced-motion'
      : !visible
        ? 'hidden'
        : dragging
          ? 'drag'
          : speed > 0
            ? 'inertia'
            : 'idle';
    return {
      tier: tier.quality,
      maxWidth: tier.maxWidth,
      maxHeight: tier.maxHeight,
      maxPixels: tier.maxPixels,
      hotspotCap: tier.hotspotCap,
      yaw,
      pitch,
      fov,
      aspect,
      width: size.width,
      height: size.height,
      pixels: size.pixels,
      velocityYaw: velocity.yaw,
      velocityPitch: velocity.pitch,
      speed,
      dragging,
      inertia: !reducedMotion && visible && !dragging && speed > 0,
      reducedMotion,
      visible,
      reason,
      enabled: tier.enabled,
    };
  }

  function projectHotspot(hotspot) {
    const projected = hotspotBearing(hotspot, { yaw, pitch, fov, aspect });
    return { ...projected, tier: tier.quality, cap: tier.hotspotCap };
  }

  function projectHotspots(hotspots = []) {
    if (!Array.isArray(hotspots)) {
      throw TYPE('createPanoramaRig.projectHotspots: hotspots must be an array');
    }
    const sliced = hotspots.slice(0, tier.hotspotCap);
    const projected = sliced.map((entry) => {
      const h = bearingOf(entry, 'createPanoramaRig.projectHotspots');
      const extra = entry !== null && typeof entry === 'object' ? entry : {};
      const result = hotspotBearing(h, { yaw, pitch, fov, aspect });
      return { ...extra, ...result, tier: tier.quality, cap: tier.hotspotCap };
    });
    return {
      tier: tier.quality,
      cap: tier.hotspotCap,
      count: projected.length,
      total: hotspots.length,
      truncated: hotspots.length > projected.length,
      hotspots: projected,
    };
  }

  function update(dt, state = {}) {
    if (!finite(dt) || dt < 0) {
      throw TYPE('createPanoramaRig.update: dt must be a finite number at least 0');
    }
    const states = optionsOf(state, 'createPanoramaRig.update');
    if (states.tier !== undefined) setTier(states.tier);
    if (states.settings !== undefined) setSettings(states.settings);
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(states.reducedMotion, 'createPanoramaRig.update: reducedMotion');
    }
    if (states.visible !== undefined) {
      visible = booleanOf(states.visible, 'createPanoramaRig.update: visible');
    }
    if (states.aspect !== undefined) {
      aspect = positive(states.aspect, 'createPanoramaRig.update: aspect');
    }
    if (states.fov !== undefined) {
      fov = range(states.fov, 30, 110, 'createPanoramaRig.update: fov');
    }
    const drag = states.drag === undefined || states.drag === null
      ? null
      : deltaOf(states.drag, 'createPanoramaRig.update: drag');

    if (reducedMotion || !visible) {
      velocity = { yaw: 0, pitch: 0 };
      dragging = false;
      return snapshot();
    }

    if (drag) {
      const yawDelta = -drag.dx * cfg.yawGain * 0.1;
      const pitchDelta = drag.dy * cfg.pitchGain * 0.1;
      yaw = wrapYaw(yaw + yawDelta);
      pitch = clamp(pitch + pitchDelta, -85, 85);
      const step = Math.max(dt, 1 / 60);
      velocity = { yaw: yawDelta / step, pitch: pitchDelta / step };
      dragging = true;
    } else {
      dragging = false;
      const step = panoramaInertia(velocity, dt, {
        inertiaDecay: cfg.inertiaDecay,
        inertiaMin: cfg.inertiaMin,
        tier: tier.quality,
      });
      velocity = { yaw: step.yaw, pitch: step.pitch };
      yaw = wrapYaw(yaw + step.dyaw);
      const nextPitch = clamp(pitch + step.dpitch, -85, 85);
      if (nextPitch === 85 || nextPitch === -85) {
        velocity.pitch = 0;
      }
      pitch = nextPitch;
    }
    return snapshot();
  }

  function snippet(overrides = {}) {
    const extra = optionsOf(overrides, 'createPanoramaRig.snippet');
    return panoramaSnippet({
      tier: tier.quality,
      ...cfg,
      yaw,
      pitch,
      fov,
      aspect,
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
    projectHotspot,
    projectHotspots,
    get tier() { return tier.quality; },
    get maxWidth() { return tier.maxWidth; },
    get maxHeight() { return tier.maxHeight; },
    get maxPixels() { return tier.maxPixels; },
    get hotspotCap() { return tier.hotspotCap; },
    get yaw() { return yaw; },
    get pitch() { return pitch; },
    get fov() { return fov; },
    get aspect() { return aspect; },
    get velocityYaw() { return velocity.yaw; },
    get velocityPitch() { return velocity.pitch; },
    get speed() { return speedOf(); },
    get dragging() { return dragging; },
    get inertia() { return !reducedMotion && visible && !dragging && speedOf() > 0; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get enabled() { return tier.enabled; },
  };
}

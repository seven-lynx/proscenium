// Opt-in weather module: tier drop, streak, wind-scale and resolution budgets; clamped
// rain and snow mix by intensity and temperature; deterministic bounded gust envelope;
// an eased intensity rig with a reduced-motion static intensity, wind drift and tier
// switching; and a hash-pinned MIT precipitation GLSL snippet.
// Plain data only: no three import and no scene objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp01 = (value) => Math.min(1, Math.max(0, value));

const TIERS = {
  high: { drops: 4000, streak: 1.0, windScale: 1.0, resolutionScale: 0.5 },
  medium: { drops: 1500, streak: 0.75, windScale: 0.75, resolutionScale: 0.375 },
  low: { drops: 500, streak: 0.5, windScale: 0.5, resolutionScale: 0.25 },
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

function unit(value, name) {
  return clamp01(nonNegative(value, name));
}

function optionsOf(value, name) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw TYPE(`${name}: options must be an object`);
  }
  return value;
}

function vector(value, name, length) {
  if (!Array.isArray(value) || value.length !== length) {
    throw TYPE(`${name} must be a ${length}-number array`);
  }
  return value;
}

function vector2(value, name) {
  return vector(value, name, 2).map((entry, index) => positive(entry, `${name}[${index}]`));
}

function vector3(value, name) {
  return vector(value, name, 3).map((entry, index) => number(entry, `${name}[${index}]`));
}

function unitVector3(value, name) {
  return vector(value, name, 3).map((entry, index) => unit(entry, `${name}[${index}]`));
}

/** Resolve tier budgets for weather; unknown tiers fall back to high. */
export function resolveWeatherTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { drops, streak, windScale, resolutionScale } = TIERS[quality];
  return { quality, drops, streak, windScale, resolutionScale, enabled: true };
}

/**
 * Rain and snow weights for an intensity in [0, 1] and a temperature in Celsius:
 * snow share ramps from 0 at 2 C to 1 at -4 C and the two weights sum to intensity.
 */
export function precipitationMix(intensity = 1, temperature = 0) {
  const amount = unit(intensity, 'precipitationMix: intensity');
  const temp = number(temperature, 'precipitationMix: temperature');
  const snowShare = clamp01((2 - temp) / 6);
  return {
    rain: amount * (1 - snowShare),
    snow: amount * snowShare,
    snowShare,
  };
}

/**
 * Deterministic bounded gust envelope in [0, 1]: `base` plus `amplitude` times two
 * detuned sine waves at `frequency` Hz, phase-offset by `phase`.
 */
export function gustAt(time = 0, options = {}) {
  const t = number(time, 'gustAt: time');
  const opts = optionsOf(options, 'gustAt');
  const base = opts.base === undefined ? 0.5 : unit(opts.base, 'gustAt: base');
  const amplitude = opts.amplitude === undefined
    ? 0.25
    : unit(opts.amplitude, 'gustAt: amplitude');
  const frequency = opts.frequency === undefined
    ? 0.25
    : positive(opts.frequency, 'gustAt: frequency');
  const phase = opts.phase === undefined ? 0 : number(opts.phase, 'gustAt: phase');
  const wave = 0.6 * Math.sin(Math.PI * 2 * frequency * t + phase)
    + 0.4 * Math.sin(Math.PI * 2 * frequency * 2.3 * t + phase * 1.7 + 1.3);
  return clamp01(base + amplitude * wave);
}

export const WEATHER_GLSL_SHA256 = 'e9fd5b59e7b03bbd8857525e282e7aa7e75f04e97ebcb7859cd3cc6c7f5434d0';

export const WEATHER_GLSL = String.raw`// Proscenium weather helper - MIT License
// Procedural precipitation overlay: DROPS layers, wind drift and rain/snow mix by temperature.
precision highp float;
uniform float uTime;
uniform float uIntensity;
uniform float uTemperature;
uniform vec3 uWind;
uniform float uGust;
uniform float uFallSpeed;
uniform float uStreak;
uniform vec2 uResolution;
uniform vec3 uRainColor;
uniform vec3 uSnowColor;
uniform float uOpacity;
varying vec2 vUv;
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float snowShare(float temperature) {
  return clamp((2.0 - temperature) / 6.0, 0.0, 1.0);
}
float streakMask(vec2 uv, vec2 centre, float streak, float snow, vec2 aspect) {
  vec2 delta = (uv - centre) * aspect;
  float width = mix(0.0025, 0.006, snow);
  float length = mix(0.025, 0.06, snow) * streak;
  float across = smoothstep(width, 0.0, abs(delta.x));
  float along = smoothstep(length, length * 0.5, abs(delta.y));
  return across * along;
}
void main() {
  float snow = snowShare(uTemperature);
  float fall = mix(0.55, 0.12, snow) * uFallSpeed;
  vec2 aspect = vec2(uResolution.x / max(uResolution.y, 1.0), 1.0);
  float cover = 0.0;
  for (int i = 0; i < DROPS; i += 1) {
    float fi = float(i) + 1.0;
    vec2 seed = vec2(hash21(vec2(fi, 1.7)), hash21(vec2(fi, 9.3)));
    float visible = step(hash21(vec2(fi, 3.1)), uIntensity);
    vec2 drift = uWind.xz * (0.5 + uGust) * uTime;
    vec2 centre = fract(seed + vec2(drift.x, drift.y + uTime * fall));
    cover = max(cover, visible * streakMask(vUv, centre, uStreak, snow, aspect));
  }
  if (cover <= 0.001) discard;
  vec3 color = mix(uRainColor, uSnowColor, snow);
  gl_FragColor = vec4(color, cover * uOpacity);
}`;

/**
 * Weather snippet descriptor: tier define DROPS, time, intensity, temperature, wind, gust,
 * fall speed, streak, resolution, rain and snow colour and opacity uniforms, and a pinned
 * MIT shader hash. No three import.
 */
export function weatherSnippet(options = {}) {
  const opts = optionsOf(options, 'weatherSnippet');
  const settings = resolveWeatherTier(opts.tier ?? 'high');
  const time = opts.time === undefined ? 0 : number(opts.time, 'weatherSnippet: time');
  const intensity = opts.intensity === undefined
    ? 0.5
    : unit(opts.intensity, 'weatherSnippet: intensity');
  const temperature = opts.temperature === undefined
    ? 0
    : number(opts.temperature, 'weatherSnippet: temperature');
  const wind = opts.wind === undefined
    ? [1, 0, 0]
    : vector3(opts.wind, 'weatherSnippet: wind');
  const gust = opts.gust === undefined
    ? 0.5
    : unit(opts.gust, 'weatherSnippet: gust');
  const fallSpeed = opts.fallSpeed === undefined
    ? 1
    : positive(opts.fallSpeed, 'weatherSnippet: fallSpeed');
  const streak = opts.streak === undefined
    ? settings.streak
    : positive(opts.streak, 'weatherSnippet: streak');
  const resolution = opts.resolution === undefined
    ? [1280, 720]
    : vector2(opts.resolution, 'weatherSnippet: resolution');
  const rainColor = opts.rainColor === undefined
    ? [0.65, 0.8, 1]
    : unitVector3(opts.rainColor, 'weatherSnippet: rainColor');
  const snowColor = opts.snowColor === undefined
    ? [1, 1, 1]
    : unitVector3(opts.snowColor, 'weatherSnippet: snowColor');
  const opacity = opts.opacity === undefined
    ? 1
    : unit(opts.opacity, 'weatherSnippet: opacity');
  const uniforms = {
    uTime: { value: time },
    uIntensity: { value: intensity },
    uTemperature: { value: temperature },
    uWind: { value: wind },
    uGust: { value: gust },
    uFallSpeed: { value: fallSpeed },
    uStreak: { value: streak },
    uResolution: { value: resolution },
    uRainColor: { value: rainColor },
    uSnowColor: { value: snowColor },
    uOpacity: { value: opacity },
  };
  return {
    name: 'weather',
    fragment: WEATHER_GLSL,
    uniforms,
    defines: { DROPS: settings.drops },
    drops: settings.drops,
    streak,
    resolutionScale: settings.resolutionScale,
    license: 'MIT',
    sha256: WEATHER_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('weatherSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'weatherSnippet.update');
      if (values.time !== undefined) {
        uniforms.uTime.value = number(values.time, 'weatherSnippet.update: time');
      }
      if (values.intensity !== undefined) {
        uniforms.uIntensity.value = unit(values.intensity, 'weatherSnippet.update: intensity');
      }
      if (values.temperature !== undefined) {
        uniforms.uTemperature.value = number(values.temperature, 'weatherSnippet.update: temperature');
      }
      if (values.wind !== undefined) {
        uniforms.uWind.value = vector3(values.wind, 'weatherSnippet.update: wind');
      }
      if (values.gust !== undefined) {
        uniforms.uGust.value = unit(values.gust, 'weatherSnippet.update: gust');
      }
      if (values.fallSpeed !== undefined) {
        uniforms.uFallSpeed.value = positive(values.fallSpeed, 'weatherSnippet.update: fallSpeed');
      }
      if (values.streak !== undefined) {
        uniforms.uStreak.value = positive(values.streak, 'weatherSnippet.update: streak');
      }
      if (values.resolution !== undefined) {
        uniforms.uResolution.value = vector2(values.resolution, 'weatherSnippet.update: resolution');
      }
      if (values.rainColor !== undefined) {
        uniforms.uRainColor.value = unitVector3(values.rainColor, 'weatherSnippet.update: rainColor');
      }
      if (values.snowColor !== undefined) {
        uniforms.uSnowColor.value = unitVector3(values.snowColor, 'weatherSnippet.update: snowColor');
      }
      if (values.opacity !== undefined) {
        uniforms.uOpacity.value = unit(values.opacity, 'weatherSnippet.update: opacity');
      }
    },
  };
}

/**
 * Weather rig: eased intensity toward a target, fixed static intensity under reduced motion,
 * wind drift, tier switching, and tier-aware mix, gust and snippet helpers.
 */
export function createWeatherRig(options = {}) {
  const opts = optionsOf(options, 'createWeatherRig');
  let settings = resolveWeatherTier(opts.tier ?? 'high');
  const initial = opts.intensity === undefined
    ? 0.5
    : unit(opts.intensity, 'createWeatherRig: intensity');
  const staticIntensity = opts.staticIntensity === undefined || opts.staticIntensity === null
    ? initial
    : unit(opts.staticIntensity, 'createWeatherRig: staticIntensity');
  const speed = opts.speed === undefined ? 4 : positive(opts.speed, 'createWeatherRig: speed');
  let temperature = opts.temperature === undefined
    ? 0
    : number(opts.temperature, 'createWeatherRig: temperature');
  let wind = opts.wind === undefined
    ? [1, 0, 0]
    : vector3(opts.wind, 'createWeatherRig: wind');
  let intensity = initial;
  let target = initial;

  function setTier(tier) {
    settings = resolveWeatherTier(tier);
    return { ...settings };
  }

  function setTarget(value) {
    target = unit(value, 'createWeatherRig.setTarget: intensity');
    return target;
  }

  function update(dt, nextTarget, state = {}) {
    if (!finite(dt) || dt < 0) {
      throw TYPE('createWeatherRig.update: dt must be a finite number at least 0');
    }
    optionsOf(state, 'createWeatherRig.update');
    if (nextTarget !== undefined && nextTarget !== null) setTarget(nextTarget);
    if (state.tier !== undefined) setTier(state.tier);
    if (state.temperature !== undefined) {
      temperature = number(state.temperature, 'createWeatherRig.update: temperature');
    }
    if (state.wind !== undefined) {
      wind = vector3(state.wind, 'createWeatherRig.update: wind');
    }
    if (state.reducedMotion) {
      intensity = staticIntensity;
      return intensity;
    }
    const step = Math.min(dt, 0.05);
    const alpha = 1 - Math.exp(-speed * step);
    intensity += (target - intensity) * alpha;
    return intensity;
  }

  function mix() {
    return precipitationMix(intensity, temperature);
  }

  function gust(time, gustOptions = {}) {
    return gustAt(time, gustOptions);
  }

  function drift(time, gustOptions = {}) {
    const value = gustAt(time, gustOptions);
    const scale = settings.windScale * value;
    return wind.map((component) => component * scale);
  }

  function snippet(snippetOptions = {}) {
    const extra = optionsOf(snippetOptions, 'createWeatherRig.snippet');
    return weatherSnippet({
      tier: settings.quality,
      intensity,
      temperature,
      wind: [...wind],
      ...extra,
    });
  }

  return {
    setTier,
    setTarget,
    update,
    mix,
    gust,
    drift,
    snippet,
    get intensity() { return intensity; },
    get target() { return target; },
    get staticIntensity() { return staticIntensity; },
    get speed() { return speed; },
    get temperature() { return temperature; },
    get wind() { return [...wind]; },
    get tier() { return settings.quality; },
    get drops() { return settings.drops; },
    get streak() { return settings.streak; },
    get windScale() { return settings.windScale; },
    get resolutionScale() { return settings.resolutionScale; },
    get enabled() { return settings.enabled; },
  };
}

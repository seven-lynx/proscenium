// Opt-in shader library module: a frozen catalog of project-authored MIT-licensed GLSL
// granules with MIT headers, pinned SHA-256 hashes, tier-safe defaults and no three import.
// Plain data only: no scene-graph wrapper and no runtime dependency.

const freeze = (value) => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const inner of Object.values(value)) freeze(inner);
    Object.freeze(value);
  }
  return value;
};

const SHADERS = freeze({
  sdf: {
    id: 'sdf',
    title: '2D signed-distance shapes',
    description: 'Circle and box distance fields with a smooth union for masks and outlines.',
    entry: 'prosceniumSdCircle',
    uniforms: ['uRadius'],
    glsl: `// MIT License
// Copyright (c) 2026 seven-lynx
// Project-authored GLSL granule: 2D signed-distance shapes (circle, box, smooth union).

float prosceniumSdCircle(vec2 p, float r) {
  return length(p) - r;
}

float prosceniumSdBox(vec2 p, vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
}

float prosceniumSmoothUnion(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / max(k, 0.0001), 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
`,
    sha256: 'c0dfb4bd00cc589ae8de12c5b2bc3ded962475afa0fac3d705db420b41f12d77',
    license: 'MIT',
    source: 'src/shaders/index.js',
    defaults: {
      high: { radius: 0.45, softness: 0.02 },
      medium: { radius: 0.45, softness: 0.04 },
      low: { radius: 0.45, softness: 0.06 },
    },
    reducedMotion: { radius: 0.45, softness: 0.02 },
  },
  caustic: {
    id: 'caustic',
    title: 'Single-ring caustic shimmer',
    description: 'Crossed warped sines for a quiet caustic accent under a hero surface.',
    entry: 'prosceniumCaustic',
    uniforms: ['uTime', 'uRing'],
    glsl: `// MIT License
// Copyright (c) 2026 seven-lynx
// Project-authored GLSL granule: single-ring caustic shimmer (crossed warped sines).

float prosceniumCaustic(vec2 uv, float time, float ring) {
  vec2 p = uv * 2.0 - 1.0;
  float r = length(p);
  float wave = sin(r * ring - time) + sin(p.x * 5.0 + time * 0.7) * sin(p.y * 4.0 - time * 0.5);
  return pow(clamp(0.5 + 0.5 * wave, 0.0, 1.0), 3.0);
}
`,
    sha256: '0f2ce62a35e6d85c565a4e433f4b9a0f20ea808fa76ce977efa594c0474a8fee',
    license: 'MIT',
    source: 'src/shaders/index.js',
    defaults: {
      high: { ring: 12, gain: 1 },
      medium: { ring: 8, gain: 0.8 },
      low: { ring: 6, gain: 0.6 },
    },
    reducedMotion: { ring: 6, gain: 0.5 },
  },
  grain: {
    id: 'grain',
    title: 'Film grain',
    description: 'Hash-based grain without a texture lookup, for 8-bit dark gradient dithering.',
    entry: 'prosceniumGrain',
    uniforms: ['uTime', 'uAmount'],
    glsl: `// MIT License
// Copyright (c) 2026 seven-lynx
// Project-authored GLSL granule: hash-based film grain (no texture lookup).

float prosceniumHash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float prosceniumGrain(vec2 fragCoord, float time, float amount) {
  float n = prosceniumHash12(fragCoord + floor(time * 24.0));
  return (n - 0.5) * amount;
}
`,
    sha256: '058ffb8418d2f7e2c4569f4b5550178117525d594e4efab6736532f6030190ae',
    license: 'MIT',
    source: 'src/shaders/index.js',
    defaults: {
      high: { amount: 0.08, animate: 1 },
      medium: { amount: 0.06, animate: 1 },
      low: { amount: 0.04, animate: 0 },
    },
    reducedMotion: { amount: 0.02, animate: 0 },
  },
  gradient: {
    id: 'gradient',
    title: 'Duotone gradient ramp',
    description: 'Clamped two-colour ramp with a mix offset, for backdrops and vignette bases.',
    entry: 'prosceniumGradient',
    uniforms: ['uMix'],
    glsl: `// MIT License
// Copyright (c) 2026 seven-lynx
// Project-authored GLSL granule: duotone gradient ramp with a clamped mix offset.

vec3 prosceniumGradient(vec2 uv, vec3 a, vec3 b, float t) {
  float k = clamp(uv.y * 0.5 + 0.5 + (t - 0.5) * 0.2, 0.0, 1.0);
  return mix(a, b, k);
}
`,
    sha256: 'fccb61ace8de964f99e4f227b7d3918d0630c4f5e6fe74bdefda70114fbbe926',
    license: 'MIT',
    source: 'src/shaders/index.js',
    defaults: {
      high: { mix: 0.5, bands: 64 },
      medium: { mix: 0.5, bands: 32 },
      low: { mix: 0.5, bands: 16 },
    },
    reducedMotion: { mix: 0.5, bands: 8 },
  },
});

const NAMES = Object.freeze(Object.keys(SHADERS));

const qualityOf = (tier) => {
  const value = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  if (value === 'medium' || value === 'low') return value;
  if (value === 'static' || value === 'paused' || value === 'unavailable') return 'low';
  return 'high';
};

/** List the shader granule ids in catalog order. Returns a fresh mutable array. */
export function listShaders() {
  return [...NAMES];
}

/** Return the frozen plain descriptor for a known shader; unknown names throw TypeError. */
export function getShader(name) {
  if (typeof name !== 'string' || name.trim() === '') {
    throw new TypeError('getShader: shader name must be a non-empty string');
  }
  const shader = SHADERS[name];
  if (!shader) throw new TypeError(`getShader: unknown shader "${name}"`);
  return shader;
}

/**
 * Resolve a shader's tier-safe default uniforms into a fresh plain object: the tier's
 * defaults, then the reduced-motion overrides when `reducedMotion` is true.
 */
export function resolveShaderDefaults(name, { tier = 'high', reducedMotion = false } = {}) {
  const shader = getShader(name);
  const quality = qualityOf(tier);
  const defaults = { ...shader.defaults[quality] };
  if (reducedMotion === true) Object.assign(defaults, shader.reducedMotion);
  return defaults;
}

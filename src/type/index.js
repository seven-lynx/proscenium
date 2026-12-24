// Opt-in kinetic type and glyph stagger module: tier glyph, line, tracking and
// resolution budgets; validated and clamped size, tracking, lineHeight, stagger,
// duration, offset, speed and amplitude descriptors; deterministic glyph
// placement for lines of text with tracking and line height, capped by the tier
// glyph budget; per-glyph eased stagger progress and positional and opacity
// offsets with a static line under reduced motion; a capped-glyph rig with
// reduced-motion static line, visibility freeze, tier and settings switching,
// reset and snapshot; and a hash-pinned MIT type GLSL snippet. Plain data only:
// no three import and no scene objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const clamp01 = (value) => clamp(value, 0, 1);

const TIERS = {
  high: { maxGlyphs: 512, maxLines: 16, maxTracking: 0.5, resolution: 4096 },
  medium: { maxGlyphs: 256, maxLines: 8, maxTracking: 0.35, resolution: 2048 },
  low: { maxGlyphs: 128, maxLines: 4, maxTracking: 0.2, resolution: 1024 },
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
  if (!finite(value) || value < 0) {
    throw TYPE(`${name} must be a finite number at least 0`);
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

function textOf(value, name) {
  if (typeof value !== 'string') {
    throw TYPE(`${name} must be a string`);
  }
  return value;
}

function bounded(value, fallback, min, max, name) {
  return value === undefined ? fallback : clamp(number(value, name), min, max);
}

/** Resolve tier budgets for kinetic type; unknown tiers fall back to high. */
export function resolveTypeTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxGlyphs, maxLines, maxTracking, resolution } = TIERS[quality];
  return { quality, maxGlyphs, maxLines, maxTracking, resolution, enabled: true };
}

/**
 * Validated and clamped type descriptor: em size, tracking, line height,
 * per-glyph stagger delay, base duration, positional offset, playback speed and
 * offset amplitude. Numeric fields clamp to a safe range and non-numeric values
 * throw.
 */
export function typeSettings(options = {}) {
  const opts = optionsOf(options, 'typeSettings');
  return {
    size: bounded(opts.size, 48, 8, 256, 'typeSettings: size'),
    tracking: bounded(opts.tracking, 0.05, -0.2, 2, 'typeSettings: tracking'),
    lineHeight: bounded(opts.lineHeight, 1.2, 0.5, 4, 'typeSettings: lineHeight'),
    stagger: bounded(opts.stagger, 0.05, 0, 2, 'typeSettings: stagger'),
    duration: bounded(opts.duration, 0.6, 0.05, 10, 'typeSettings: duration'),
    offset: bounded(opts.offset, 24, 0, 512, 'typeSettings: offset'),
    speed: bounded(opts.speed, 1, 0.1, 8, 'typeSettings: speed'),
    amplitude: bounded(opts.amplitude, 1, 0, 4, 'typeSettings: amplitude'),
  };
}

/**
 * Deterministic glyph placement for lines of text: splits on newlines (and
 * treats \r\n or \r as newlines), advances each character by size * (0.6 +
 * tracking), places baselines by line height, skips whitespace glyphs while
 * still advancing, and caps placed lines and glyphs by the tier budgets.
 * Returns each glyph with its line, x, y, advance and width plus layout size,
 * counts and truncation flag.
 */
export function layoutGlyphs(text, options = {}) {
  const value = textOf(text, 'layoutGlyphs: text');
  const opts = optionsOf(options, 'layoutGlyphs');
  const tier = resolveTypeTier(opts.tier === undefined ? 'high' : opts.tier);
  const raw = opts.settings === undefined
    ? opts
    : optionsOf(opts.settings, 'layoutGlyphs: settings');
  const cfg = typeSettings(raw);
  const tracking = clamp(cfg.tracking, -0.2, tier.maxTracking);
  const advance = cfg.size * (0.6 + tracking);
  const glyphWidth = cfg.size * 0.6;
  const lineHeightPx = cfg.size * cfg.lineHeight;
  const sourceLines = value.replace(/\r\n?/g, '\n').split('\n');
  const lineCount = Math.min(sourceLines.length, tier.maxLines);
  const glyphs = [];
  let total = 0;
  let width = 0;
  for (let line = 0; line < sourceLines.length; line += 1) {
    let x = 0;
    for (const char of sourceLines[line]) {
      if (/\s/.test(char)) {
        if (line < lineCount) x += advance;
        continue;
      }
      total += 1;
      if (line < lineCount && glyphs.length < tier.maxGlyphs) {
        glyphs.push({
          glyph: char,
          line,
          index: glyphs.length,
          x,
          y: line * lineHeightPx,
          advance,
          width: glyphWidth,
        });
        x += advance;
        if (x > width) width = x;
      }
    }
  }
  return {
    tier: tier.quality,
    size: cfg.size,
    tracking,
    lineHeight: cfg.lineHeight,
    lineHeightPx,
    maxGlyphs: tier.maxGlyphs,
    maxLines: tier.maxLines,
    maxTracking: tier.maxTracking,
    resolution: tier.resolution,
    lineCount,
    totalLines: sourceLines.length,
    count: glyphs.length,
    total,
    truncated: glyphs.length < total,
    width,
    height: lineCount * lineHeightPx,
    glyphs,
  };
}

function glyphList(layout, name) {
  if (layout === null || typeof layout !== 'object' || Array.isArray(layout)
    || !Array.isArray(layout.glyphs)) {
    throw TYPE(`${name}: layout must carry a glyphs array`);
  }
  for (const entry of layout.glyphs) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)
      || typeof entry.glyph !== 'string' || !finite(entry.x) || !finite(entry.y)) {
      throw TYPE(`${name}: each glyph must carry glyph, x and y`);
    }
  }
  return layout.glyphs;
}

/**
 * Per-glyph eased stagger: each glyph waits index * stagger seconds, runs for
 * the duration and eases out cubically. Returns progress, eased progress, a
 * positional dy offset and an opacity offset scale; under reduced motion every
 * glyph is a static, fully visible line with zero offsets.
 */
export function glyphStagger(layout, elapsed = 0, options = {}) {
  const entries = glyphList(layout, 'glyphStagger');
  const seconds = nonNegative(elapsed, 'glyphStagger: elapsed');
  const opts = optionsOf(options, 'glyphStagger');
  const tier = resolveTypeTier(opts.tier === undefined ? layout.tier ?? 'high' : opts.tier);
  const raw = opts.settings === undefined
    ? opts
    : optionsOf(opts.settings, 'glyphStagger: settings');
  const cfg = typeSettings(raw);
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'glyphStagger: reducedMotion');
  let sum = 0;
  let complete = true;
  const glyphs = entries.map((entry, position) => {
    const index = finite(entry.index) ? entry.index : position;
    const delay = reducedMotion ? 0 : index * cfg.stagger;
    const progress = reducedMotion ? 1 : clamp01((seconds - delay) / cfg.duration);
    const eased = 1 - Math.pow(1 - progress, 3);
    sum += eased;
    if (eased < 1) complete = false;
    return {
      ...entry,
      index,
      delay,
      progress,
      eased,
      dx: 0,
      dy: reducedMotion ? 0 : cfg.offset * cfg.amplitude * (1 - eased),
      opacity: clamp01(eased),
    };
  });
  return {
    tier: tier.quality,
    elapsed: seconds,
    reducedMotion,
    static: reducedMotion,
    count: glyphs.length,
    progress: glyphs.length === 0 ? 1 : sum / glyphs.length,
    complete,
    width: finite(layout.width) ? layout.width : 0,
    height: finite(layout.height) ? layout.height : 0,
    glyphs,
  };
}

export const TYPE_GLSL_SHA256 = '0c278d06814bc079ea502440e29057d64611b8b063a448e4176e194aecf34d2c';

export const TYPE_GLSL = String.raw`// Proscenium kinetic type helper - MIT License
// Glyph stagger offsets for a kinetic type line.
precision highp float;
uniform float uSize;
uniform float uTracking;
uniform float uLineHeight;
uniform float uStagger;
uniform float uDuration;
uniform float uOffset;
uniform float uSpeed;
uniform float uAmplitude;
uniform float uReducedMotion;
varying vec2 vUv;
float typeEase(float t) {
  float inv = 1.0 - clamp(t, 0.0, 1.0);
  return 1.0 - inv * inv * inv;
}
void main() {
  float maxGlyphs = max(float(TYPE_MAX_GLYPHS), 1.0);
  float maxLines = max(float(TYPE_MAX_LINES), 1.0);
  float maxTracking = max(float(TYPE_MAX_TRACKING), 0.01);
  float resolution = max(float(TYPE_RESOLUTION), 1.0);
  float size = clamp(mix(float(TYPE_SIZE), uSize, step(0.0, uSize)), 8.0, 256.0);
  float tracking = clamp(mix(float(TYPE_TRACKING), uTracking, step(-0.2, uTracking)), -0.2, maxTracking);
  float lineHeight = clamp(mix(float(TYPE_LINE_HEIGHT), uLineHeight, step(0.0, uLineHeight)), 0.5, 4.0);
  float stagger = clamp(mix(float(TYPE_STAGGER), uStagger, step(0.0, uStagger)), 0.0, 2.0);
  float duration = max(mix(float(TYPE_DURATION), uDuration, step(0.0, uDuration)), 0.05);
  float offset = clamp(mix(float(TYPE_OFFSET), uOffset, step(0.0, uOffset)), 0.0, 512.0);
  float speed = clamp(mix(float(TYPE_SPEED), uSpeed, step(0.0, uSpeed)), 0.1, 8.0);
  float amplitude = clamp(mix(float(TYPE_AMPLITUDE), uAmplitude, step(0.0, uAmplitude)), 0.0, 4.0);
  float staticMode = clamp(step(0.5, uReducedMotion), 0.0, 1.0);
  float advance = max(size * (0.6 + tracking), 0.001);
  float glyphIndex = floor(vUv.x * maxGlyphs);
  float delay = glyphIndex * stagger;
  float progress = clamp((vUv.x * resolution / advance * speed - delay) / duration, 0.0, 1.0);
  progress = mix(1.0, progress, 1.0 - staticMode);
  float eased = typeEase(progress);
  float rise = offset * amplitude * (1.0 - eased) * (1.0 - staticMode);
  vec2 uv = vec2(fract(vUv.x * advance), vUv.y + rise / max(size * lineHeight, 1.0));
  float opacity = clamp(eased, 0.0, 1.0);
  gl_FragColor = vec4(clamp(uv, 0.0, 1.0), opacity, clamp(maxLines / maxGlyphs, 0.0, 1.0));
}`;

/**
 * Kinetic type snippet descriptor: tier defines TYPE_MAX_GLYPHS, TYPE_MAX_LINES,
 * TYPE_MAX_TRACKING and TYPE_RESOLUTION plus the settings defines TYPE_SIZE,
 * TYPE_TRACKING, TYPE_LINE_HEIGHT, TYPE_STAGGER, TYPE_DURATION, TYPE_OFFSET,
 * TYPE_SPEED and TYPE_AMPLITUDE, matching uniforms and a pinned MIT shader hash.
 */
export function typeSnippet(options = {}) {
  const opts = optionsOf(options, 'typeSnippet');
  const tier = resolveTypeTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = typeSettings(opts);
  const tracking = clamp(cfg.tracking, -0.2, tier.maxTracking);
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'typeSnippet: reducedMotion');
  const uniforms = {
    uSize: { value: cfg.size },
    uTracking: { value: tracking },
    uLineHeight: { value: cfg.lineHeight },
    uStagger: { value: cfg.stagger },
    uDuration: { value: cfg.duration },
    uOffset: { value: cfg.offset },
    uSpeed: { value: cfg.speed },
    uAmplitude: { value: cfg.amplitude },
    uReducedMotion: { value: reducedMotion ? 1 : 0 },
  };
  return {
    name: 'type',
    fragment: TYPE_GLSL,
    uniforms,
    defines: {
      TYPE_MAX_GLYPHS: tier.maxGlyphs,
      TYPE_MAX_LINES: tier.maxLines,
      TYPE_MAX_TRACKING: tier.maxTracking,
      TYPE_RESOLUTION: tier.resolution,
      TYPE_SIZE: cfg.size,
      TYPE_TRACKING: tracking,
      TYPE_LINE_HEIGHT: cfg.lineHeight,
      TYPE_STAGGER: cfg.stagger,
      TYPE_DURATION: cfg.duration,
      TYPE_OFFSET: cfg.offset,
      TYPE_SPEED: cfg.speed,
      TYPE_AMPLITUDE: cfg.amplitude,
    },
    tier: tier.quality,
    maxGlyphs: tier.maxGlyphs,
    maxLines: tier.maxLines,
    maxTracking: tier.maxTracking,
    resolution: tier.resolution,
    size: cfg.size,
    tracking,
    lineHeight: cfg.lineHeight,
    stagger: cfg.stagger,
    duration: cfg.duration,
    offset: cfg.offset,
    speed: cfg.speed,
    amplitude: cfg.amplitude,
    reducedMotion,
    enabled: tier.enabled,
    license: 'MIT',
    sha256: TYPE_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('typeSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'typeSnippet.update');
      if (values.size !== undefined) {
        uniforms.uSize.value = clamp(number(values.size, 'typeSnippet.update: size'), 8, 256);
      }
      if (values.tracking !== undefined) {
        uniforms.uTracking.value = clamp(
          number(values.tracking, 'typeSnippet.update: tracking'),
          -0.2,
          tier.maxTracking,
        );
      }
      if (values.lineHeight !== undefined) {
        uniforms.uLineHeight.value = clamp(
          number(values.lineHeight, 'typeSnippet.update: lineHeight'),
          0.5,
          4,
        );
      }
      if (values.stagger !== undefined) {
        uniforms.uStagger.value = clamp(number(values.stagger, 'typeSnippet.update: stagger'), 0, 2);
      }
      if (values.duration !== undefined) {
        uniforms.uDuration.value = clamp(
          number(values.duration, 'typeSnippet.update: duration'),
          0.05,
          10,
        );
      }
      if (values.offset !== undefined) {
        uniforms.uOffset.value = clamp(number(values.offset, 'typeSnippet.update: offset'), 0, 512);
      }
      if (values.speed !== undefined) {
        uniforms.uSpeed.value = clamp(number(values.speed, 'typeSnippet.update: speed'), 0.1, 8);
      }
      if (values.amplitude !== undefined) {
        uniforms.uAmplitude.value = clamp(
          number(values.amplitude, 'typeSnippet.update: amplitude'),
          0,
          4,
        );
      }
      if (values.reducedMotion !== undefined) {
        uniforms.uReducedMotion.value = booleanOf(
          values.reducedMotion,
          'typeSnippet.update: reducedMotion',
        ) ? 1 : 0;
      }
    },
  };
}

function lineOffsets(glyphs, cfg, reducedMotion, lineCount) {
  const lines = [];
  for (let line = 0; line < lineCount; line += 1) {
    const members = glyphs.filter((glyph) => glyph.line === line);
    let progress = 1;
    let eased = 1;
    if (members.length > 0) {
      progress = members.reduce((sum, glyph) => sum + glyph.progress, 0) / members.length;
      eased = members.reduce((sum, glyph) => sum + glyph.eased, 0) / members.length;
    }
    lines.push({
      line,
      y: line * cfg.size * cfg.lineHeight,
      count: members.length,
      progress,
      eased,
      dy: reducedMotion ? 0 : cfg.offset * cfg.amplitude * (1 - eased),
      opacity: clamp01(eased),
    });
  }
  return lines;
}

/**
 * Type rig: accumulates stagger time, lays out capped glyphs for the current
 * tier and settings, and exposes eased glyph and line offsets. Reduced motion
 * holds a static line, visibility freezes elapsed time, and tier, settings and
 * text switch on update or through setters.
 */
export function createTypeRig(options = {}) {
  const opts = optionsOf(options, 'createTypeRig');
  let tier = resolveTypeTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = typeSettings(opts.settings === undefined
    ? {}
    : optionsOf(opts.settings, 'createTypeRig: settings'));
  let text = opts.text === undefined ? '' : textOf(opts.text, 'createTypeRig: text');
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createTypeRig: reducedMotion');
  let visible = opts.visible === undefined ? true : booleanOf(opts.visible, 'createTypeRig: visible');
  let elapsed = 0;
  let layout = layoutGlyphs(text, { tier: tier.quality, settings: cfg });

  function relayout() {
    layout = layoutGlyphs(text, { tier: tier.quality, settings: cfg });
  }

  function setTier(nextTier) {
    tier = resolveTypeTier(nextTier);
    relayout();
    return { ...tier };
  }

  function setSettings(next) {
    cfg = typeSettings(next);
    relayout();
    return { ...cfg };
  }

  function setText(next) {
    text = textOf(next, 'createTypeRig.setText: text');
    relayout();
    return snapshot();
  }

  function reset() {
    elapsed = 0;
    return snapshot();
  }

  function stagger() {
    return glyphStagger(layout, elapsed, { tier: tier.quality, settings: cfg, reducedMotion });
  }

  function snapshot() {
    const result = stagger();
    return {
      tier: tier.quality,
      maxGlyphs: tier.maxGlyphs,
      maxLines: tier.maxLines,
      maxTracking: tier.maxTracking,
      resolution: tier.resolution,
      size: cfg.size,
      tracking: layout.tracking,
      lineHeight: cfg.lineHeight,
      stagger: cfg.stagger,
      duration: cfg.duration,
      offset: cfg.offset,
      speed: cfg.speed,
      amplitude: cfg.amplitude,
      text,
      lineCount: layout.lineCount,
      totalLines: layout.totalLines,
      count: layout.count,
      total: layout.total,
      truncated: layout.truncated,
      width: layout.width,
      height: layout.height,
      elapsed,
      reducedMotion,
      visible,
      frozen: reducedMotion || !visible,
      complete: result.complete,
      progress: result.progress,
      glyphs: result.glyphs,
      lines: lineOffsets(result.glyphs, cfg, reducedMotion, layout.lineCount),
    };
  }

  function update(dt, state = {}) {
    const seconds = nonNegative(dt, 'createTypeRig.update: dt');
    const states = optionsOf(state, 'createTypeRig.update');
    if (states.tier !== undefined) tier = resolveTypeTier(states.tier);
    if (states.settings !== undefined) cfg = typeSettings(states.settings);
    if (states.text !== undefined) text = textOf(states.text, 'createTypeRig.update: text');
    if (states.tier !== undefined || states.settings !== undefined || states.text !== undefined) {
      relayout();
    }
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(states.reducedMotion, 'createTypeRig.update: reducedMotion');
    }
    if (states.visible !== undefined) {
      visible = booleanOf(states.visible, 'createTypeRig.update: visible');
    }
    if (!reducedMotion && visible) {
      elapsed += seconds * cfg.speed;
    }
    return snapshot();
  }

  function snippet(overrides = {}) {
    const extra = optionsOf(overrides, 'createTypeRig.snippet');
    return typeSnippet({
      tier: tier.quality,
      ...cfg,
      reducedMotion,
      ...extra,
    });
  }

  return {
    setTier,
    setSettings,
    setText,
    reset,
    update,
    state: snapshot,
    snapshot,
    layout: () => ({ ...layout, glyphs: layout.glyphs.map((glyph) => ({ ...glyph })) }),
    stagger,
    snippet,
    get tier() { return tier.quality; },
    get maxGlyphs() { return tier.maxGlyphs; },
    get maxLines() { return tier.maxLines; },
    get maxTracking() { return tier.maxTracking; },
    get resolution() { return tier.resolution; },
    get text() { return text; },
    get elapsed() { return elapsed; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get frozen() { return reducedMotion || !visible; },
  };
}


// Opt-in color and contrast module: sRGB/linear conversion, CSS-token palette
// merge, validated exposure and tone-mapping descriptors, and WCAG contrast
// checks and rows for DOM-on-canvas pairs. Plain data only: no three import,
// no scene objects, no DOM writes and no default-import cost.

const TYPE = (message) => new TypeError(message);
const RANGE = (message) => new RangeError(message);
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

export const COLOR_SPACES = Object.freeze(['srgb', 'linear']);
export const TONE_MAPPINGS = Object.freeze(['linear', 'reinhard', 'aces', 'filmic']);

const TIERS = {
  high: { maxPalette: 64, maxStops: 16, maxContrastPairs: 64 },
  medium: { maxPalette: 32, maxStops: 12, maxContrastPairs: 32 },
  low: { maxPalette: 16, maxStops: 8, maxContrastPairs: 16 },
};

function optionsOf(value, name) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw TYPE(`${name}: options must be an object`);
  }
  return value;
}

function number(value, name) {
  if (!finite(value)) throw TYPE(`${name} must be a finite number`);
  return value;
}

function boolean(value, name) {
  if (typeof value !== 'boolean') throw TYPE(`${name} must be a boolean`);
  return value;
}

function text(value, name) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw TYPE(`${name} must be a non-empty string`);
  }
  return value;
}

function qualityOf(tier) {
  const value = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  if (value === 'medium' || value === 'low') return value;
  if (value === 'static' || value === 'paused' || value === 'unavailable') return 'low';
  return 'high';
}

function parseNumber(raw, name) {
  const value = String(raw).trim();
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:deg)?$/.test(value)) {
    throw TYPE(`${name} must be a number`);
  }
  return Number(value.replace(/deg$/, ''));
}

function scaleOf(raw, name, max) {
  const value = String(raw).trim();
  if (value.endsWith('%')) {
    return clamp(parseNumber(value.slice(0, -1), name) / 100 * max, 0, max);
  }
  return clamp(parseNumber(value, name), 0, max);
}

function channel(value, name) {
  return Math.round(clamp(number(value, name), 0, 255));
}

function alphaOf(value, name) {
  return clamp(number(value, name), 0, 1);
}

function hslToRgb(hue, saturation, lightness) {
  const s = saturation / 100;
  const l = lightness / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = (((hue % 360) + 360) % 360) / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let rgb;
  if (hp < 1) rgb = [c, x, 0];
  else if (hp < 2) rgb = [x, c, 0];
  else if (hp < 3) rgb = [0, c, x];
  else if (hp < 4) rgb = [0, x, c];
  else if (hp < 5) rgb = [x, 0, c];
  else rgb = [c, 0, x];
  const m = l - c / 2;
  return rgb.map((value) => Math.round((value + m) * 255));
}

function hexToColor(hex) {
  const value = hex.replace(/^#/, '');
  if (![3, 4, 6, 8].includes(value.length) || !/^[0-9a-f]+$/i.test(value)) {
    throw TYPE(`parseCssColor: ${hex} is not a hex color`);
  }
  const full = value.length <= 4 ? [...value].map((digit) => digit + digit).join('') : value;
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
    a: full.length === 8 ? parseInt(full.slice(6, 8), 16) / 255 : 1,
  };
}

/** Resolve tier budgets for color and contrast work; unknown tiers fall back to high. */
export function resolveColorTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxPalette, maxStops, maxContrastPairs } = TIERS[quality];
  return { quality, maxPalette, maxStops, maxContrastPairs, enabled: true };
}

/** Validated and clamped color descriptor: space, exposure, contrast, saturation, gamma and tone mapping. */
export function colorSettings(options = {}) {
  const opts = optionsOf(options, 'colorSettings');
  const space = opts.space === undefined ? 'srgb' : opts.space;
  if (!COLOR_SPACES.includes(space)) throw TYPE('colorSettings: space must be srgb or linear');
  const toneMapping = opts.toneMapping === undefined ? 'aces' : opts.toneMapping;
  if (!TONE_MAPPINGS.includes(toneMapping)) {
    throw TYPE(`colorSettings: toneMapping must be one of ${TONE_MAPPINGS.join(', ')}`);
  }
  const tokenPrefix = opts.tokenPrefix === undefined ? '--' : opts.tokenPrefix;
  if (typeof tokenPrefix !== 'string' || tokenPrefix === '') {
    throw TYPE('colorSettings: tokenPrefix must be a non-empty string');
  }
  const exposure = opts.exposure === undefined ? 0 : number(opts.exposure, 'colorSettings: exposure');
  const contrast = opts.contrast === undefined ? 1 : number(opts.contrast, 'colorSettings: contrast');
  const saturation = opts.saturation === undefined ? 1 : number(opts.saturation, 'colorSettings: saturation');
  const gamma = opts.gamma === undefined ? 1 : number(opts.gamma, 'colorSettings: gamma');
  return {
    space,
    exposure: clamp(exposure, -8, 8),
    contrast: clamp(contrast, 0, 4),
    saturation: clamp(saturation, 0, 4),
    gamma: clamp(gamma, 0.1, 4),
    toneMapping,
    preserveAlpha: opts.preserveAlpha === undefined
      ? true
      : boolean(opts.preserveAlpha, 'colorSettings: preserveAlpha'),
    tokenPrefix,
    strict: opts.strict === undefined ? false : boolean(opts.strict, 'colorSettings: strict'),
  };
}

/** Convert one sRGB channel (0-1) to linear light. */
export function srgbToLinear(channelValue) {
  const c = clamp(number(channelValue, 'srgbToLinear: channel'), 0, 1);
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** Convert one linear-light channel (0-1) to sRGB. */
export function linearToSrgb(channelValue) {
  const c = clamp(number(channelValue, 'linearToSrgb: channel'), 0, 1);
  if (c === 0 || c === 1) return c;
  return c <= 0.0031308 ? c * 12.92 : 1.055 * (c ** (1 / 2.4)) - 0.055;
}

function tripleOf(value, name) {
  if (!Array.isArray(value) || value.length !== 3) {
    throw TYPE(`${name}: color must be a three-number array`);
  }
  return value.map((entry, index) => clamp(number(entry, `${name}: color[${index}]`), 0, 1));
}

/** Convert an sRGB triple (0-1) to a linear-light triple. */
export function srgbColorToLinear(rgb) {
  return tripleOf(rgb, 'srgbColorToLinear').map(srgbToLinear);
}

/** Convert a linear-light triple (0-1) to an sRGB triple. */
export function linearColorToSrgb(rgb) {
  return tripleOf(rgb, 'linearColorToSrgb').map(linearToSrgb);
}

/** Parse a CSS color string (hex, rgb/rgba, hsl/hsla or transparent) into r/g/b 0-255 and a 0-1. */
export function parseCssColor(value) {
  if (typeof value !== 'string') throw TYPE('parseCssColor: value must be a string');
  const input = value.trim().toLowerCase();
  if (input === '') throw TYPE('parseCssColor: value must not be empty');
  if (input === 'transparent') return { r: 0, g: 0, b: 0, a: 0 };
  if (input.startsWith('#')) return hexToColor(input);
  const fn = input.match(/^(rgba?|hsla?)\(([^)]*)\)$/);
  if (!fn) throw TYPE(`parseCssColor: unsupported color ${value}`);
  const parts = fn[2].split(',').map((part) => part.trim());
  const hueBased = fn[1].startsWith('hsl');
  if (parts.length !== 3 && parts.length !== 4) {
    throw TYPE(`parseCssColor: ${value} has the wrong number of channels`);
  }
  const alpha = parts[3] === undefined ? 1 : scaleOf(parts[3], 'parseCssColor: alpha', 1);
  if (hueBased) {
    const hue = parseNumber(parts[0], 'parseCssColor: hue');
    const saturation = scaleOf(parts[1], 'parseCssColor: saturation', 100);
    const lightness = scaleOf(parts[2], 'parseCssColor: lightness', 100);
    const [r, g, b] = hslToRgb(hue, saturation, lightness);
    return { r, g, b, a: alpha };
  }
  return {
    r: Math.round(scaleOf(parts[0], 'parseCssColor: red', 255)),
    g: Math.round(scaleOf(parts[1], 'parseCssColor: green', 255)),
    b: Math.round(scaleOf(parts[2], 'parseCssColor: blue', 255)),
    a: alpha,
  };
}

/** Normalize a hex string, [r, g, b(, a)] array or { r, g, b, a } object to a color record. */
export function colorOf(value, name = 'colorOf: color') {
  if (typeof value === 'string') return parseCssColor(value);
  if (Array.isArray(value)) {
    if (value.length !== 3 && value.length !== 4) {
      throw TYPE(`${name} must be a three- or four-number array`);
    }
    return {
      r: channel(value[0], `${name}[0]`),
      g: channel(value[1], `${name}[1]`),
      b: channel(value[2], `${name}[2]`),
      a: value[3] === undefined ? 1 : alphaOf(value[3], `${name}[3]`),
    };
  }
  if (value !== null && typeof value === 'object') {
    return {
      r: channel(value.r, `${name}.r`),
      g: channel(value.g, `${name}.g`),
      b: channel(value.b, `${name}.b`),
      a: value.a === undefined ? 1 : alphaOf(value.a, `${name}.a`),
    };
  }
  throw TYPE(`${name} must be a hex string, array or { r, g, b, a } object`);
}

/** Format a color as #rrggbb, or #rrggbbaa when its alpha is below 1. */
export function colorToHex(value) {
  const color = colorOf(value);
  const byte = (entry) => Math.round(clamp(entry, 0, 255)).toString(16).padStart(2, '0');
  const rgb = `#${byte(color.r)}${byte(color.g)}${byte(color.b)}`;
  return color.a < 1 ? `${rgb}${byte(color.a * 255)}` : rgb;
}

/**
 * Merge CSS custom-property tokens over a default palette. Token keys use the
 * prefix; invalid token values fall back to the default unless strict is set.
 * The merged palette is capped by the tier palette budget.
 */
export function mergePalette(tokens, options = {}) {
  if (tokens === null || typeof tokens !== 'object' || Array.isArray(tokens)) {
    throw TYPE('mergePalette: tokens must be an object');
  }
  const opts = optionsOf(options, 'mergePalette');
  const defaults = opts.defaults === undefined ? {} : opts.defaults;
  if (defaults === null || typeof defaults !== 'object' || Array.isArray(defaults)) {
    throw TYPE('mergePalette: defaults must be an object');
  }
  const prefix = opts.prefix === undefined ? '--' : opts.prefix;
  if (typeof prefix !== 'string' || prefix === '') {
    throw TYPE('mergePalette: prefix must be a non-empty string');
  }
  const tier = resolveColorTier(opts.tier);
  const strict = opts.strict === undefined ? false : boolean(opts.strict, 'mergePalette: strict');
  const names = [];
  const seen = new Set();
  const addName = (name) => {
    if (!seen.has(name)) {
      seen.add(name);
      names.push(name);
    }
  };
  for (const name of Object.keys(defaults)) addName(name);
  for (const key of Object.keys(tokens)) {
    if (key.startsWith(prefix) && key.length > prefix.length) addName(key.slice(prefix.length));
  }
  if (names.length > tier.maxPalette) {
    throw RANGE(`mergePalette: ${names.length} entries exceed the ${tier.quality} tier palette budget ${tier.maxPalette}`);
  }
  const palette = {};
  const invalid = [];
  const missing = [];
  const used = [];
  for (const name of names) {
    const defaultColor = defaults[name] === undefined
      ? null
      : colorOf(defaults[name], `mergePalette: defaults.${name}`);
    const key = `${prefix}${name}`;
    const raw = tokens[key];
    let chosen = defaultColor;
    let source = defaultColor === null ? 'missing' : 'default';
    if (raw === undefined) {
      missing.push(name);
    } else {
      try {
        chosen = colorOf(raw, `mergePalette: ${key}`);
        source = 'token';
        used.push(name);
      } catch (error) {
        if (strict) throw error;
        invalid.push(name);
      }
    }
    if (chosen !== null) {
      palette[name] = { ...chosen, hex: colorToHex(chosen), source };
    }
  }
  return { palette, used, missing, invalid, count: Object.keys(palette).length };
}

/** Validated exposure and tone-mapping descriptor with its linear exposure scale. */
export function exposureDescriptor(options = {}) {
  const settings = colorSettings(options);
  return {
    space: settings.space,
    exposure: settings.exposure,
    contrast: settings.contrast,
    saturation: settings.saturation,
    gamma: settings.gamma,
    toneMapping: settings.toneMapping,
    exposureScale: 2 ** settings.exposure,
  };
}

const hable = (x) => {
  const a = 0.15;
  const b = 0.5;
  const c = 0.1;
  const d = 0.2;
  const e = 0.02;
  const f = 0.3;
  return (x * (a * x + c * b) + d * e) / (x * (a * x + b) + d * f);
};
const HABLE_ZERO = hable(0);
const HABLE_WHITE = hable(11.2) - HABLE_ZERO;

/** Apply exposure, contrast, saturation, gamma and a tone-mapping curve; returns display sRGB 0-1. */
export function toneMap(rgb, options = {}) {
  if (!Array.isArray(rgb) || rgb.length !== 3) {
    throw TYPE('toneMap: color must be a three-number array');
  }
  const settings = colorSettings(options);
  const input = rgb.map((entry, index) => number(entry, `toneMap: color[${index}]`));
  let channels = settings.space === 'srgb'
    ? input.map((entry) => srgbToLinear(clamp(entry, 0, 1)))
    : input.map((entry) => Math.max(0, entry));
  const scale = 2 ** settings.exposure;
  channels = channels.map((entry) => {
    const exposed = entry * scale;
    return Math.max(0, (exposed - 0.5) * settings.contrast + 0.5);
  });
  const luminance = 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  channels = channels.map((entry) => Math.max(0, luminance + (entry - luminance) * settings.saturation));
  const curve = (entry) => {
    if (settings.toneMapping === 'linear') return clamp(entry, 0, 1);
    if (settings.toneMapping === 'reinhard') return clamp(entry / (1 + entry), 0, 1);
    if (settings.toneMapping === 'aces') {
      return clamp((entry * (2.51 * entry + 0.03)) / (entry * (2.43 * entry + 0.59) + 0.14), 0, 1);
    }
    return clamp((hable(entry) - HABLE_ZERO) / HABLE_WHITE, 0, 1);
  };
  return channels
    .map(curve)
    .map((entry) => clamp(entry, 0, 1) ** (1 / settings.gamma))
    .map(linearToSrgb);
}

/** WCAG relative luminance of a color in the sRGB space. */
export function relativeLuminance(value) {
  const color = colorOf(value, 'relativeLuminance: color');
  return 0.2126 * srgbToLinear(color.r / 255)
    + 0.7152 * srgbToLinear(color.g / 255)
    + 0.0722 * srgbToLinear(color.b / 255);
}

/** WCAG 2.x contrast ratio between two colors, from 1 to 21. */
export function contrastRatio(foreground, background) {
  const a = relativeLuminance(foreground);
  const b = relativeLuminance(background);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

/** One deterministic WCAG contrast row with AA or AAA and normal or large-text thresholds. */
export function contrastRow(foreground, background, options = {}) {
  const opts = optionsOf(options, 'contrastRow');
  const label = opts.label === undefined ? 'contrast' : text(opts.label, 'contrastRow: label');
  const level = opts.level === undefined ? 'aa' : opts.level;
  if (level !== 'aa' && level !== 'aaa') throw TYPE('contrastRow: level must be aa or aaa');
  const largeText = opts.largeText === undefined
    ? false
    : boolean(opts.largeText, 'contrastRow: largeText');
  const required = level === 'aaa' ? (largeText ? 4.5 : 7) : (largeText ? 3 : 4.5);
  const ratio = contrastRatio(foreground, background);
  const pass = ratio >= required;
  const fg = colorOf(foreground, 'contrastRow: foreground');
  const bg = colorOf(background, 'contrastRow: background');
  const ratioText = ratio.toFixed(2);
  const row = `contrast ${label} ${ratioText}:1 ${level} ${largeText ? 'large' : 'normal'} ${pass ? 'pass' : 'fail'}`;
  return {
    label,
    foreground: colorToHex(fg),
    background: colorToHex(bg),
    ratio,
    required,
    level,
    largeText,
    pass,
    row,
  };
}

/** Contrast rows for a list of DOM-on-canvas pairs, capped by the tier contrast-pair budget. */
export function contrastRows(pairs, options = {}) {
  if (!Array.isArray(pairs)) throw TYPE('contrastRows: pairs must be an array');
  const opts = optionsOf(options, 'contrastRows');
  const tier = resolveColorTier(opts.tier);
  if (pairs.length > tier.maxContrastPairs) {
    throw RANGE(`contrastRows: ${pairs.length} pairs exceed the ${tier.quality} tier contrast-pair budget ${tier.maxContrastPairs}`);
  }
  return pairs.map((pair, index) => {
    if (Array.isArray(pair)) {
      if (pair.length < 2 || pair.length > 4) {
        throw TYPE(`contrastRows: pairs[${index}] must hold foreground, background, an optional label and options`);
      }
      const pairOptions = pair[3] === undefined
        ? {}
        : optionsOf(pair[3], `contrastRows: pairs[${index}] options`);
      const merged = { ...opts, ...pairOptions, tier: undefined };
      return contrastRow(pair[0], pair[1], {
        ...merged,
        label: pair[2] ?? pairOptions.label ?? opts.label,
      });
    }
    if (pair === null || typeof pair !== 'object') {
      throw TYPE(`contrastRows: pairs[${index}] must be an object or array`);
    }
    const rowOptions = { ...opts, tier: undefined };
    return contrastRow(pair.foreground, pair.background, {
      ...rowOptions,
      label: pair.label ?? rowOptions.label,
      level: pair.level ?? rowOptions.level,
      largeText: pair.largeText ?? rowOptions.largeText,
    });
  });
}

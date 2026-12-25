// Opt-in in-world text mirror: tier glyph caps, msdf-atlas-gen JSON validation,
// deterministic kerning and word-wrapped quad layout, mirror flags that keep the
// DOM text real, a tier/reduced-motion fallback matrix and a hash-pinned MIT
// MSDF fragment snippet with median-of-three reconstruction and screen-pixel
// range anti-aliasing. Plain data only: no three import, no scene objects and
// no DOM writes.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const TIERS = {
  high: { maxGlyphs: 4096 },
  medium: { maxGlyphs: 1536 },
  low: { maxGlyphs: 512 },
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
  const numeric = number(value, name);
  if (!(numeric > 0)) {
    throw TYPE(`${name} must be greater than 0`);
  }
  return numeric;
}

function nonNegative(value, name) {
  const numeric = number(value, name);
  if (numeric < 0) {
    throw TYPE(`${name} must be at least 0`);
  }
  return numeric;
}

function integer(value, name) {
  if (!Number.isInteger(value) || value < 0) {
    throw TYPE(`${name} must be a non-negative integer`);
  }
  return value;
}

function positiveInteger(value, name) {
  if (!Number.isInteger(value) || value <= 0) {
    throw TYPE(`${name} must be a positive integer`);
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

/** Resolve tier glyph budgets for the text module; unknown tiers fall back to high. */
export function resolveTextTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxGlyphs } = TIERS[quality];
  return {
    quality,
    maxGlyphs,
    enabled: true,
  };
}

function boundsOf(value, name, plane, atlasSize) {
  const bounds = optionsOf(value, name);
  const left = number(bounds.left, `${name}: left`);
  const top = number(bounds.top, `${name}: top`);
  const right = number(bounds.right, `${name}: right`);
  const bottom = number(bounds.bottom, `${name}: bottom`);
  if (right < left) {
    throw TYPE(`${name}: right must be at least left`);
  }
  if (plane) {
    if (top < bottom) {
      throw TYPE(`${name}: top must be at least bottom`);
    }
  } else {
    if (bottom < top) {
      throw TYPE(`${name}: bottom must be at least top`);
    }
    if (left < 0 || top < 0 || right > atlasSize.width || bottom > atlasSize.height) {
      throw TYPE(`${name} must lie within the atlas`);
    }
  }
  return { left, top, right, bottom };
}

/**
 * Validate an msdf-atlas-gen JSON object: atlas size and distance range,
 * metrics, each glyph's advance plus plane and atlas bounds (whitespace glyphs
 * may omit both bounds) and optional kerning. Returns a normalized plain copy.
 */
export function parseAtlas(input) {
  const raw = optionsOf(input, 'parseAtlas');
  const atlasRaw = optionsOf(raw.atlas, 'parseAtlas: atlas');
  const width = positiveInteger(atlasRaw.width, 'parseAtlas: atlas.width');
  const height = positiveInteger(atlasRaw.height, 'parseAtlas: atlas.height');
  const distanceRange = positive(atlasRaw.distanceRange, 'parseAtlas: atlas.distanceRange');
  const type = atlasRaw.type === undefined ? 'msdf' : atlasRaw.type;
  if (typeof type !== 'string' || type.trim() === '') {
    throw TYPE('parseAtlas: atlas.type must be a non-empty string');
  }
  const yOrigin = atlasRaw.yOrigin === undefined ? 'bottom' : atlasRaw.yOrigin;
  if (typeof yOrigin !== 'string' || yOrigin.trim() === '') {
    throw TYPE('parseAtlas: atlas.yOrigin must be a non-empty string');
  }

  const metricsRaw = optionsOf(raw.metrics, 'parseAtlas: metrics');
  const emSize = positive(metricsRaw.emSize, 'parseAtlas: metrics.emSize');
  const lineHeight = positive(metricsRaw.lineHeight, 'parseAtlas: metrics.lineHeight');
  const ascender = number(metricsRaw.ascender, 'parseAtlas: metrics.ascender');
  const descender = number(metricsRaw.descender, 'parseAtlas: metrics.descender');
  if (!(ascender > descender)) {
    throw TYPE('parseAtlas: metrics.ascender must be greater than descender');
  }
  const underlineY = metricsRaw.underlineY === undefined
    ? 0
    : number(metricsRaw.underlineY, 'parseAtlas: metrics.underlineY');
  const underlineThickness = metricsRaw.underlineThickness === undefined
    ? 0
    : nonNegative(metricsRaw.underlineThickness, 'parseAtlas: metrics.underlineThickness');
  const size = atlasRaw.size === undefined
    ? emSize
    : positive(atlasRaw.size, 'parseAtlas: atlas.size');

  if (!Array.isArray(raw.glyphs) || raw.glyphs.length === 0) {
    throw TYPE('parseAtlas: glyphs must be a non-empty array');
  }
  const seen = new Set();
  const glyphs = raw.glyphs.map((glyphRaw, index) => {
    const glyph = optionsOf(glyphRaw, `parseAtlas: glyphs[${index}]`);
    const unicode = integer(glyph.unicode, `parseAtlas: glyphs[${index}].unicode`);
    if (seen.has(unicode)) {
      throw TYPE(`parseAtlas: duplicate glyph unicode ${unicode}`);
    }
    seen.add(unicode);
    const advance = nonNegative(glyph.advance, `parseAtlas: glyphs[${index}].advance`);
    const hasPlane = glyph.planeBounds !== undefined;
    const hasAtlas = glyph.atlasBounds !== undefined;
    if (hasPlane !== hasAtlas) {
      throw TYPE(`parseAtlas: glyphs[${index}] must carry both planeBounds and atlasBounds or neither`);
    }
    const out = { unicode, advance };
    if (hasPlane) {
      out.planeBounds = boundsOf(
        glyph.planeBounds,
        `parseAtlas: glyphs[${index}].planeBounds`,
        true,
        null,
      );
      out.atlasBounds = boundsOf(
        glyph.atlasBounds,
        `parseAtlas: glyphs[${index}].atlasBounds`,
        false,
        { width, height },
      );
    }
    return out;
  });

  const kerningRaw = raw.kerning === undefined ? [] : raw.kerning;
  if (!Array.isArray(kerningRaw)) {
    throw TYPE('parseAtlas: kerning must be an array');
  }
  const pairs = new Set();
  const kerning = kerningRaw.map((kernRaw, index) => {
    const kern = optionsOf(kernRaw, `parseAtlas: kerning[${index}]`);
    const unicode1 = integer(kern.unicode1, `parseAtlas: kerning[${index}].unicode1`);
    const unicode2 = integer(kern.unicode2, `parseAtlas: kerning[${index}].unicode2`);
    const advance = number(kern.advance, `parseAtlas: kerning[${index}].advance`);
    const key = `${unicode1}:${unicode2}`;
    if (pairs.has(key)) {
      throw TYPE(`parseAtlas: duplicate kerning pair ${key}`);
    }
    pairs.add(key);
    return { unicode1, unicode2, advance };
  });

  return {
    atlas: { type, distanceRange, size, width, height, yOrigin },
    metrics: { emSize, lineHeight, ascender, descender, underlineY, underlineThickness },
    glyphs,
    kerning,
  };
}

function layoutOptionsOf(options) {
  const opts = optionsOf(options, 'layoutText');
  const size = opts.size === undefined ? 32 : positive(opts.size, 'layoutText: size');
  const maxWidth = opts.maxWidth === undefined || opts.maxWidth === null
    ? null
    : positive(opts.maxWidth, 'layoutText: maxWidth');
  const align = opts.align === undefined ? 'left' : opts.align;
  if (align !== 'left' && align !== 'center' && align !== 'right') {
    throw TYPE('layoutText: align must be left, center or right');
  }
  const lineHeight = opts.lineHeight === undefined
    ? 1
    : positive(opts.lineHeight, 'layoutText: lineHeight');
  const letterSpacing = opts.letterSpacing === undefined
    ? 0
    : number(opts.letterSpacing, 'layoutText: letterSpacing');
  const tier = resolveTextTier(opts.tier === undefined ? 'high' : opts.tier);
  return { size, maxWidth, align, lineHeight, letterSpacing, tier };
}

function lineWidthOf(entries, scale, kerning, letterSpacing) {
  let pen = 0;
  let previous = null;
  for (let index = 0; index < entries.length; index += 1) {
    const entry = entries[index];
    if (previous !== null) {
      pen += (kerning.get(`${previous}:${entry.code}`) ?? 0) * scale;
    }
    pen += entry.glyph.advance * scale;
    if (index < entries.length - 1) {
      pen += letterSpacing;
    }
    previous = entry.code;
  }
  return pen;
}

function trimTrailingSpaces(entries) {
  const trimmed = entries.slice();
  while (trimmed.length > 0 && trimmed[trimmed.length - 1].char === ' ') {
    trimmed.pop();
  }
  return trimmed;
}

function wrapEntries(entries, maxWidth, scale, kerning, letterSpacing) {
  if (maxWidth === null) return [trimTrailingSpaces(entries)];
  const within = (line) => lineWidthOf(line, scale, kerning, letterSpacing) <= maxWidth + 1e-9;
  const lines = [];
  let current = [];
  for (const entry of entries) {
    current.push(entry);
    if (entry.char === ' ') continue;
    while (current.length > 1 && !within(trimTrailingSpaces(current))) {
      let split = -1;
      for (let index = current.length - 2; index >= 0; index -= 1) {
        if (current[index].char === ' ') {
          split = index;
          break;
        }
      }
      if (split > 0) {
        const head = trimTrailingSpaces(current.slice(0, split));
        const tail = current.slice(split + 1);
        if (head.length > 0) {
          lines.push(head);
          current = tail;
          continue;
        }
      }
      const last = current.pop();
      const head = trimTrailingSpaces(current);
      if (head.length === 0) {
        current = [last];
        break;
      }
      lines.push(head);
      current = [last];
    }
  }
  lines.push(trimTrailingSpaces(current));
  return lines;
}

/**
 * Lay out text against a parsed atlas: deterministic glyph quads in y-up pixel
 * space with kerning, greedy word wrapping at maxWidth, per-line alignment and
 * the tier glyph cap. The text itself is never mutated or written to the DOM.
 */
export function layoutText(atlas, text, options = {}) {
  const parsed = parseAtlas(atlas);
  if (typeof text !== 'string') {
    throw TYPE('layoutText: text must be a string');
  }
  const opts = layoutOptionsOf(options);
  const scale = opts.size / parsed.metrics.emSize;
  const lineHeight = parsed.metrics.lineHeight * scale * opts.lineHeight;
  const glyphMap = new Map(parsed.glyphs.map((glyph) => [glyph.unicode, glyph]));
  const kerning = new Map(parsed.kerning.map((kern) => [
    `${kern.unicode1}:${kern.unicode2}`,
    kern.advance,
  ]));

  const normalized = text.replace(/\r\n?/g, '\n');
  const paragraphs = normalized.split('\n');
  const linesEntries = [];
  let missing = 0;
  for (const paragraph of paragraphs) {
    const entries = [];
    for (const char of paragraph) {
      const code = char.codePointAt(0);
      const glyph = glyphMap.get(code);
      if (glyph === undefined) {
        missing += 1;
        continue;
      }
      entries.push({ char, code, glyph });
    }
    for (const line of wrapEntries(entries, opts.maxWidth, scale, kerning, opts.letterSpacing)) {
      linesEntries.push(line);
    }
  }

  const widths = linesEntries.map((entries) => (
    lineWidthOf(entries, scale, kerning, opts.letterSpacing)
  ));
  const maxLineWidth = widths.length === 0 ? 0 : Math.max(...widths);
  const boxWidth = opts.maxWidth === null ? maxLineWidth : opts.maxWidth;
  const glyphs = [];
  const lines = [];
  let truncated = false;

  for (let lineIndex = 0; lineIndex < linesEntries.length; lineIndex += 1) {
    const entries = linesEntries[lineIndex];
    const lineWidth = widths[lineIndex];
    const offset = opts.align === 'center'
      ? (boxWidth - lineWidth) / 2
      : opts.align === 'right'
        ? boxWidth - lineWidth
        : 0;
    const baseline = -lineIndex * lineHeight;
    const start = glyphs.length;
    let pen = 0;
    let previous = null;
    for (let index = 0; index < entries.length; index += 1) {
      const entry = entries[index];
      const kern = previous === null
        ? 0
        : (kerning.get(`${previous}:${entry.code}`) ?? 0) * scale;
      const x = pen + kern;
      const advance = entry.glyph.advance * scale;
      if (entry.glyph.planeBounds !== undefined) {
        if (glyphs.length < opts.tier.maxGlyphs) {
          const plane = entry.glyph.planeBounds;
          const bounds = entry.glyph.atlasBounds;
          const left = plane.left * scale;
          const right = plane.right * scale;
          const bottom = plane.bottom * scale;
          const top = plane.top * scale;
          glyphs.push({
            char: entry.char,
            x: offset + x + left,
            y: baseline + bottom,
            w: right - left,
            h: top - bottom,
            u0: bounds.left / parsed.atlas.width,
            v0: 1 - bounds.bottom / parsed.atlas.height,
            u1: bounds.right / parsed.atlas.width,
            v1: 1 - bounds.top / parsed.atlas.height,
          });
        } else {
          truncated = true;
        }
      }
      pen = x + advance;
      if (index < entries.length - 1) {
        pen += opts.letterSpacing;
      }
      previous = entry.code;
    }
    lines.push({
      index: lineIndex,
      start,
      end: glyphs.length,
      width: lineWidth,
    });
  }

  return {
    text,
    tier: opts.tier.quality,
    maxGlyphs: opts.tier.maxGlyphs,
    size: opts.size,
    scale,
    align: opts.align,
    maxWidth: opts.maxWidth,
    letterSpacing: opts.letterSpacing,
    lineHeight,
    glyphs,
    lines,
    lineCount: lines.length,
    width: maxLineWidth,
    height: lines.length * lineHeight,
    count: glyphs.length,
    missing,
    truncated,
    capped: truncated,
  };
}

/**
 * Decorative GL mirror of real DOM text: the layout quads plus the flags that
 * keep the DOM text real, selectable and free of pointer events.
 */
export function mirrorText(atlas, text, options = {}) {
  const layout = layoutText(atlas, text, options);
  return {
    ...layout,
    ariaHidden: true,
    pointerEvents: 'none',
    domTextKept: true,
  };
}

/**
 * Fallback decision for a tier and reduced-motion state: low tiers stay plain
 * DOM, reduced motion renders one static mirror, and everything else mirrors.
 */
export function textFallback(tier = 'high', reducedMotion = false) {
  const resolved = resolveTextTier(tier);
  const still = booleanOf(reducedMotion, 'textFallback: reducedMotion');
  if (resolved.quality === 'low') return 'dom';
  return still ? 'static-mirror' : 'mirror';
}

export const TEXT_GLSL_SHA256 = 'caa0cdc399737d5a7b890048d3dcb0f7a98c7aa6f86ae8bfdd0e96344f7dfc1a';

export const TEXT_GLSL = String.raw`// Proscenium text helper - MIT License
// MSDF glyph mirror: median-of-three reconstruction and screen-pixel-range anti-aliasing.
// TEXT_MAX_GLYPHS is the host-side quad cap enforced by layoutText.
precision highp float;
uniform sampler2D uAtlas;
uniform float uOpacity;
uniform float uReducedMotion;
varying vec2 vUv;
float textMedian(float a, float b, float c) {
  return max(min(a, b), min(max(a, b), c));
}
void main() {
  vec3 msd = texture2D(uAtlas, vUv).rgb;
  float sd = textMedian(msd.r, msd.g, msd.b);
  vec2 unitRange = vec2(max(float(TEXT_DISTANCE_RANGE), 1.0))
    / max(vec2(float(TEXT_ATLAS_WIDTH), float(TEXT_ATLAS_HEIGHT)), vec2(1.0));
  vec2 screenTexSize = vec2(1.0) / max(fwidth(vUv), vec2(0.000001));
  float screenPxRange = max(0.5 * dot(unitRange, screenTexSize), 1.0);
  float alpha = clamp(screenPxRange * (sd - 0.5) + 0.5, 0.0, 1.0);
  float staticFrame = clamp(uReducedMotion, 0.0, 1.0);
  alpha = mix(alpha, step(0.5, alpha), staticFrame);
  alpha *= clamp(uOpacity, 0.0, 1.0);
  if (alpha <= 0.001) discard;
  gl_FragColor = vec4(vec3(1.0), alpha);
}`;

/**
 * MSDF snippet descriptor: tier define TEXT_MAX_GLYPHS, atlas defines
 * TEXT_ATLAS_WIDTH, TEXT_ATLAS_HEIGHT, TEXT_DISTANCE_RANGE and
 * TEXT_FONT_SIZE, matching uniforms, a hash-pinned MIT fragment with
 * median-of-three reconstruction and screen-pixel-range anti-aliasing and an
 * update path for size, opacity and reduced motion.
 */
export function msdfSnippet(options = {}) {
  const opts = optionsOf(options, 'msdfSnippet');
  const tier = resolveTextTier(opts.tier === undefined ? 'high' : opts.tier);
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'msdfSnippet: reducedMotion');
  const size = opts.size === undefined ? 32 : positive(opts.size, 'msdfSnippet: size');
  const distanceRange = opts.distanceRange === undefined
    ? 4
    : positive(opts.distanceRange, 'msdfSnippet: distanceRange');
  const atlasWidth = opts.atlasWidth === undefined
    ? 512
    : positiveInteger(opts.atlasWidth, 'msdfSnippet: atlasWidth');
  const atlasHeight = opts.atlasHeight === undefined
    ? 512
    : positiveInteger(opts.atlasHeight, 'msdfSnippet: atlasHeight');
  const opacity = opts.opacity === undefined
    ? 1
    : clamp(number(opts.opacity, 'msdfSnippet: opacity'), 0, 1);
  const uniforms = {
    uAtlas: { value: null },
    uOpacity: { value: opacity },
    uReducedMotion: { value: reducedMotion ? 1 : 0 },
  };
  const defines = {
    TEXT_MAX_GLYPHS: tier.maxGlyphs,
    TEXT_DISTANCE_RANGE: distanceRange,
    TEXT_ATLAS_WIDTH: atlasWidth,
    TEXT_ATLAS_HEIGHT: atlasHeight,
    TEXT_FONT_SIZE: size,
  };
  return {
    name: 'text',
    fragment: TEXT_GLSL,
    uniforms,
    defines,
    tier: tier.quality,
    maxGlyphs: tier.maxGlyphs,
    size,
    distanceRange,
    atlasWidth,
    atlasHeight,
    opacity,
    reducedMotion,
    enabled: tier.enabled,
    license: 'MIT',
    sha256: TEXT_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('msdfSnippet.update: dt must be a finite number at least 0');
      }
      if (params === undefined || params === null) return;
      const values = optionsOf(params, 'msdfSnippet.update');
      if (values.size !== undefined) {
        const next = positive(values.size, 'msdfSnippet.update: size');
        defines.TEXT_FONT_SIZE = next;
      }
      if (values.opacity !== undefined) {
        uniforms.uOpacity.value = clamp(number(values.opacity, 'msdfSnippet.update: opacity'), 0, 1);
      }
      if (values.reducedMotion !== undefined) {
        uniforms.uReducedMotion.value = booleanOf(
          values.reducedMotion,
          'msdfSnippet.update: reducedMotion',
        ) ? 1 : 0;
      }
    },
  };
}

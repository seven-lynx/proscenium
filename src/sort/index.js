// Opt-in GPU sort and draw ordering module: tier key, pass, radix and
// resolution budgets; validated and clamped key bits, radix, passes, depth
// range, stable and frontToBack descriptors; deterministic depth-and-tie key
// packing; a stable LSD radix sort capped by the tier key budget; depth-ordered
// transparent draw lists with a stable reduced-motion order; a rig with
// visibility freeze, reduced motion and tier switching, reset and snapshot;
// and a hash-pinned MIT sort GLSL snippet. Plain data only: no three import
// and no scene objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const TIERS = {
  high: { maxKeys: 65536, maxPasses: 4, radix: 256, resolution: 2048 },
  medium: { maxKeys: 16384, maxPasses: 3, radix: 256, resolution: 1024 },
  low: { maxKeys: 4096, maxPasses: 2, radix: 256, resolution: 512 },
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

function boundedInteger(value, fallback, min, max, name) {
  return value === undefined ? fallback : Math.round(clamp(number(value, name), min, max));
}

function settingsOf(options, name) {
  const raw = options.settings === undefined
    ? options
    : optionsOf(options.settings, `${name}: settings`);
  return sortSettings(raw);
}

/** Resolve tier budgets for a sort; unknown tiers fall back to high. */
export function resolveSortTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxKeys, maxPasses, radix, resolution } = TIERS[quality];
  return { quality, maxKeys, maxPasses, radix, resolution, enabled: true };
}

/**
 * Validated and clamped sort descriptor: packed key bit width, radix base,
 * LSD pass count, depth normalization range, stable tie-break flag and
 * back-to-front or front-to-back draw direction. Numeric fields clamp to safe
 * ranges, key bits, radix and passes round to whole values, and non-number
 * values throw.
 */
export function sortSettings(options = {}) {
  const opts = optionsOf(options, 'sortSettings');
  return {
    keyBits: boundedInteger(opts.keyBits, 24, 8, 32, 'sortSettings: keyBits'),
    radix: boundedInteger(opts.radix, 256, 2, 256, 'sortSettings: radix'),
    passes: boundedInteger(opts.passes, 4, 1, 8, 'sortSettings: passes'),
    depthRange: bounded(opts.depthRange, 100, 0.001, 1000, 'sortSettings: depthRange'),
    stable: opts.stable === undefined
      ? true
      : booleanOf(opts.stable, 'sortSettings: stable'),
    frontToBack: opts.frontToBack === undefined
      ? false
      : booleanOf(opts.frontToBack, 'sortSettings: frontToBack'),
  };
}

/**
 * Pack a depth and tie-break index into one non-negative integer key.
 *
 * Depth is normalized by depthRange and clamped to 0..1, then quantized into
 * the depth bits. The default back-to-front order maps far depths to small
 * keys so they draw first; frontToBack maps near depths to small keys. With
 * stable set, the low tie bits carry the input index so equal depths keep
 * their input order; the key is always at most keyBits bits wide.
 */
export function packSortKey(depth, index = 0, options = {}) {
  const distance = number(depth, 'packSortKey: depth');
  if (!finite(index) || index < 0 || Math.floor(index) !== index) {
    throw TYPE('packSortKey: index must be a non-negative integer');
  }
  const opts = optionsOf(options, 'packSortKey');
  const cfg = settingsOf(opts, 'packSortKey');
  const tieBits = cfg.keyBits >= 16 ? 8 : 0;
  const depthBits = cfg.keyBits - tieBits;
  const maxDepth = 2 ** depthBits - 1;
  const normalized = clamp(distance / cfg.depthRange, 0, 1);
  const quantized = Math.round(normalized * maxDepth);
  const depthPart = cfg.frontToBack ? quantized : maxDepth - quantized;
  const tie = cfg.stable && tieBits > 0 ? index % 2 ** tieBits : 0;
  return depthPart * 2 ** tieBits + tie;
}

function entryOf(item, index, name) {
  let key;
  let value;
  if (typeof item === 'number') {
    key = number(item, `${name}: items[${index}]`);
    value = item;
  } else if (item !== null && typeof item === 'object' && !Array.isArray(item)) {
    key = number(item.key, `${name}: items[${index}].key`);
    value = item;
  } else {
    throw TYPE(`${name}: items[${index}] must be a number or an object with a numeric key`);
  }
  if (key < 0 || Math.floor(key) !== key) {
    throw TYPE(`${name}: items[${index}].key must be a non-negative integer`);
  }
  return { index, key, value };
}

/**
 * Stable LSD radix sort over non-negative integer keys or objects carrying a
 * key. Input keys are capped by the tier key budget, radix and passes are
 * capped by the tier budgets, descending reverses the bucket order while
 * keeping equal keys in input order, and the input is never mutated.
 */
export function radixSort(items, options = {}) {
  if (!Array.isArray(items)) {
    throw TYPE('radixSort: items must be an array');
  }
  const opts = optionsOf(options, 'radixSort');
  const tier = resolveSortTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'radixSort');
  const descending = opts.descending === undefined
    ? false
    : booleanOf(opts.descending, 'radixSort: descending');
  const radix = Math.min(cfg.radix, tier.radix);
  const passes = Math.min(cfg.passes, tier.maxPasses);
  const capped = items.length > tier.maxKeys;
  const list = items.slice(0, tier.maxKeys).map((item, index) => entryOf(item, index, 'radixSort'));
  let order = list;
  for (let pass = 0; pass < passes; pass += 1) {
    const place = radix ** pass;
    const buckets = Array.from({ length: radix }, () => []);
    for (const item of order) {
      const digit = Math.floor(item.key / place) % radix;
      buckets[digit].push(item);
    }
    order = [];
    if (descending) {
      for (let digit = radix - 1; digit >= 0; digit -= 1) order.push(...buckets[digit]);
    } else {
      for (let digit = 0; digit < radix; digit += 1) order.push(...buckets[digit]);
    }
  }
  return {
    tier: tier.quality,
    maxKeys: tier.maxKeys,
    maxPasses: tier.maxPasses,
    tierRadix: tier.radix,
    resolution: tier.resolution,
    keyBits: cfg.keyBits,
    radix,
    passes,
    descending,
    stable: cfg.stable,
    count: order.length,
    capped,
    order: order.map((item) => ({ index: item.index, key: item.key, value: item.value })),
  };
}

/**
 * Build a transparent draw list from instances carrying a depth and optional
 * id. Depths are packed with packSortKey and sorted by radixSort, so equal
 * depths keep input order and the tier key cap applies. Under reduced motion
 * the list keeps the input order as a stable static order; the input is never
 * mutated.
 */
export function drawOrder(instances, options = {}) {
  if (!Array.isArray(instances)) {
    throw TYPE('drawOrder: instances must be an array');
  }
  const opts = optionsOf(options, 'drawOrder');
  const tier = resolveSortTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'drawOrder');
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'drawOrder: reducedMotion');
  const capped = instances.length > tier.maxKeys;
  const effectiveRadix = Math.min(cfg.radix, tier.radix);
  const effectivePasses = Math.min(cfg.passes, tier.maxPasses);
  const coveredBits = Math.max(8, Math.min(32, Math.floor(effectivePasses * Math.log2(effectiveRadix))));
  const keyBits = Math.min(cfg.keyBits, coveredBits);
  const packed = { ...cfg, keyBits };
  const list = instances.slice(0, tier.maxKeys).map((entry, index) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw TYPE(`drawOrder: instances[${index}] must be an object`);
    }
    const depth = number(entry.depth, `drawOrder: instances[${index}].depth`);
    const key = packSortKey(depth, index, { settings: packed });
    const id = entry.id === undefined ? index : entry.id;
    return { index, id, depth, key };
  });
  let ordered;
  if (reducedMotion) {
    ordered = list;
  } else {
    const sorted = radixSort(
      list.map((entry) => ({ key: entry.key, entry })),
      { tier: tier.quality, settings: cfg },    );
    ordered = sorted.order.map((item) => item.value.entry);
  }
  return {
    tier: tier.quality,
    maxKeys: tier.maxKeys,
    maxPasses: tier.maxPasses,
    resolution: tier.resolution,
    keyBits,
    radix: effectiveRadix,
    passes: effectivePasses,
    depthRange: cfg.depthRange,
    stable: cfg.stable,
    frontToBack: cfg.frontToBack,
    count: ordered.length,
    capped,
    reducedMotion,
    sorted: !reducedMotion,
    order: ordered.map((entry, position) => ({
      position,
      index: entry.index,
      id: entry.id,
      depth: entry.depth,
      key: entry.key,
    })),
  };
}

export const SORT_GLSL_SHA256 = '3113133ef63307e5a31a13d96579edd1d5915b6eaec04c0cfade83d42a4657f8';

export const SORT_GLSL = String.raw`// Proscenium sort helper - MIT License
// Packed radix key decode with depth quantization and stable tie ordering.
precision highp float;
uniform float uKeyBits;
uniform float uRadix;
uniform float uPasses;
uniform float uDepthRange;
uniform float uStable;
uniform float uFrontToBack;
uniform float uReducedMotion;
varying vec2 vUv;
float sortDigit(float key, float place, float radix) {
  return mod(floor(key / max(place, 1.0)), max(radix, 2.0));
}
void main() {
  float maxKeys = max(float(SORT_MAX_KEYS), 1.0);
  float maxPasses = max(float(SORT_MAX_PASSES), 1.0);
  float tierRadix = max(float(SORT_RADIX), 2.0);
  float resolution = max(float(SORT_RESOLUTION), 1.0);
  float keyBits = clamp(mix(float(SORT_KEY_BITS), uKeyBits, step(0.5, uKeyBits)), 8.0, 32.0);
  float radix = clamp(mix(tierRadix, uRadix, step(1.5, uRadix)), 2.0, tierRadix);
  float passes = clamp(mix(float(SORT_PASSES), uPasses, step(0.5, uPasses)), 1.0, maxPasses);
  float depthRange = clamp(mix(float(SORT_DEPTH_RANGE), uDepthRange, step(0.000001, uDepthRange)), 0.001, 1000.0);
  float staticMode = clamp(step(0.5, uReducedMotion), 0.0, 1.0);
  float depth = clamp(vUv.x * depthRange, 0.0, depthRange) / depthRange;
  float front = step(0.5, uFrontToBack);
  float quantized = mix(1.0 - depth, depth, front);
  float key = floor(quantized * (pow(2.0, max(keyBits - 8.0, 0.0)) - 1.0));
  float place = pow(radix, min(passes - 1.0, 3.0));
  float digit = sortDigit(key, place, radix);
  gl_FragColor = vec4(key / maxKeys, digit / radix, passes / maxPasses, 1.0 - staticMode);
}`;

/**
 * Sort snippet descriptor: tier defines SORT_MAX_KEYS, SORT_MAX_PASSES,
 * SORT_RADIX and SORT_RESOLUTION plus the effective settings defines
 * SORT_KEY_BITS, SORT_PASSES, SORT_DEPTH_RANGE, SORT_STABLE and
 * SORT_FRONT_TO_BACK, matching uniforms and a pinned MIT shader hash.
 */
export function sortSnippet(options = {}) {
  const opts = optionsOf(options, 'sortSnippet');
  const tier = resolveSortTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'sortSnippet');
  const radix = Math.min(cfg.radix, tier.radix);
  const passes = Math.min(cfg.passes, tier.maxPasses);
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'sortSnippet: reducedMotion');
  const uniforms = {
    uKeyBits: { value: cfg.keyBits },
    uRadix: { value: radix },
    uPasses: { value: passes },
    uDepthRange: { value: cfg.depthRange },
    uStable: { value: cfg.stable ? 1 : 0 },
    uFrontToBack: { value: cfg.frontToBack ? 1 : 0 },
    uReducedMotion: { value: reducedMotion ? 1 : 0 },
  };
  return {
    name: 'sort',
    fragment: SORT_GLSL,
    uniforms,
    defines: {
      SORT_MAX_KEYS: tier.maxKeys,
      SORT_MAX_PASSES: tier.maxPasses,
      SORT_RADIX: tier.radix,
      SORT_RESOLUTION: tier.resolution,
      SORT_KEY_BITS: cfg.keyBits,
      SORT_PASSES: passes,
      SORT_DEPTH_RANGE: cfg.depthRange,
      SORT_STABLE: cfg.stable ? 1 : 0,
      SORT_FRONT_TO_BACK: cfg.frontToBack ? 1 : 0,
    },
    tier: tier.quality,
    maxKeys: tier.maxKeys,
    maxPasses: tier.maxPasses,
    resolution: tier.resolution,
    keyBits: cfg.keyBits,
    radix,
    passes,
    depthRange: cfg.depthRange,
    stable: cfg.stable,
    frontToBack: cfg.frontToBack,
    reducedMotion,
    enabled: tier.enabled,
    license: 'MIT',
    sha256: SORT_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('sortSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'sortSnippet.update');
      if (values.keyBits !== undefined) {
        uniforms.uKeyBits.value = Math.round(clamp(
          number(values.keyBits, 'sortSnippet.update: keyBits'),
          8,
          32,
        ));
      }
      if (values.radix !== undefined) {
        uniforms.uRadix.value = Math.round(clamp(
          number(values.radix, 'sortSnippet.update: radix'),
          2,
          tier.radix,
        ));
      }
      if (values.passes !== undefined) {
        uniforms.uPasses.value = Math.round(clamp(
          number(values.passes, 'sortSnippet.update: passes'),
          1,
          tier.maxPasses,
        ));
      }
      if (values.depthRange !== undefined) {
        uniforms.uDepthRange.value = clamp(
          number(values.depthRange, 'sortSnippet.update: depthRange'),
          0.001,
          1000,
        );
      }
      if (values.stable !== undefined) {
        uniforms.uStable.value = booleanOf(values.stable, 'sortSnippet.update: stable') ? 1 : 0;
      }
      if (values.frontToBack !== undefined) {
        uniforms.uFrontToBack.value = booleanOf(
          values.frontToBack,
          'sortSnippet.update: frontToBack',
        ) ? 1 : 0;
      }
      if (values.reducedMotion !== undefined) {
        uniforms.uReducedMotion.value = booleanOf(
          values.reducedMotion,
          'sortSnippet.update: reducedMotion',
        ) ? 1 : 0;
      }
    },
  };
}

/**
 * Sort rig: holds the draw order for the current tier and settings, re-sorts
 * on update while visible and not under reduced motion, keeps the input order
 * under reduced motion, freezes the last order while hidden, switches tier and
 * settings on update or through setters, and exposes reset, snapshot and a
 * sort snippet.
 */
export function createSortRig(options = {}) {
  const opts = optionsOf(options, 'createSortRig');
  let tier = resolveSortTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = sortSettings(opts.settings === undefined
    ? {}
    : optionsOf(opts.settings, 'createSortRig: settings'));
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createSortRig: reducedMotion');
  let visible = opts.visible === undefined
    ? true
    : booleanOf(opts.visible, 'createSortRig: visible');
  let last = null;
  let updates = 0;

  function compute(instances) {
    return drawOrder(instances, {
      tier: tier.quality,
      settings: cfg,
      reducedMotion,
    });
  }

  function snapshot() {
    const base = last ?? {
      count: 0,
      capped: false,
      sorted: !reducedMotion,
      order: [],
    };
    return {
      tier: tier.quality,
      maxKeys: tier.maxKeys,
      maxPasses: tier.maxPasses,
      radix: Math.min(cfg.radix, tier.radix),
      resolution: tier.resolution,
      keyBits: cfg.keyBits,
      passes: Math.min(cfg.passes, tier.maxPasses),
      depthRange: cfg.depthRange,
      stable: cfg.stable,
      frontToBack: cfg.frontToBack,
      reducedMotion,
      visible,
      frozen: reducedMotion || !visible,
      updates,
      count: base.count,
      capped: base.capped,
      sorted: base.sorted,
      order: base.order.map((entry) => ({ ...entry })),
    };
  }

  function setTier(nextTier) {
    tier = resolveSortTier(nextTier);
    refresh();
    return { ...tier };
  }

  function setSettings(next) {
    cfg = sortSettings(next);
    refresh();
    return { ...cfg };
  }

  function refresh() {
    if (last !== null) {
      const instances = last.order.map((entry) => ({ id: entry.id, depth: entry.depth }));
      last = compute(instances);
    }
  }

  function reset() {
    last = null;
    updates = 0;
    return snapshot();
  }

  function update(instances, state = {}) {
    if (!Array.isArray(instances)) {
      throw TYPE('createSortRig.update: instances must be an array');
    }
    const states = optionsOf(state, 'createSortRig.update');
    if (states.tier !== undefined) tier = resolveSortTier(states.tier);
    if (states.settings !== undefined) {
      cfg = sortSettings(optionsOf(states.settings, 'createSortRig.update: settings'));
    }
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(states.reducedMotion, 'createSortRig.update: reducedMotion');
    }
    if (states.visible !== undefined) {
      visible = booleanOf(states.visible, 'createSortRig.update: visible');
    }
    if (reducedMotion) {
      last = compute(instances);
      return snapshot();
    }
    if (!visible && last !== null) {
      return snapshot();
    }
    last = compute(instances);
    updates += 1;
    return snapshot();
  }

  function snippet(overrides = {}) {
    const extra = optionsOf(overrides, 'createSortRig.snippet');
    return sortSnippet({
      tier: tier.quality,
      ...cfg,
      reducedMotion,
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
    get maxKeys() { return tier.maxKeys; },
    get maxPasses() { return tier.maxPasses; },
    get radix() { return Math.min(cfg.radix, tier.radix); },
    get resolution() { return tier.resolution; },
    get keyBits() { return cfg.keyBits; },
    get passes() { return Math.min(cfg.passes, tier.maxPasses); },
    get depthRange() { return cfg.depthRange; },
    get stable() { return cfg.stable; },
    get frontToBack() { return cfg.frontToBack; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get frozen() { return reducedMotion || !visible; },
    get updates() { return updates; },
  };
}

// Opt-in data-visualization layers module: tier mark, series, node, link and
// resolution budgets; validated and clamped gap, padding, height, baseline,
// width, link curve and curved descriptors; normalized bar marks with baseline,
// gap and width; shared-budget polyline series with global normalization;
// deterministic circular node-link marks with degree counts and validated
// links; a rig with reduced-motion static chart, visibility freeze, eased
// progress, tier switching, reset and snapshot; and a hash-pinned MIT dataviz
// GLSL snippet. Plain data only: no three import and no scene objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const TIERS = {
  high: { maxMarks: 4096, maxSeries: 32, maxNodes: 512, maxLinks: 1024, resolution: 2048 },
  medium: { maxMarks: 1024, maxSeries: 16, maxNodes: 256, maxLinks: 512, resolution: 1024 },
  low: { maxMarks: 256, maxSeries: 8, maxNodes: 64, maxLinks: 128, resolution: 512 },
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

function settingsOf(options, name) {
  const raw = options.settings === undefined
    ? options
    : optionsOf(options.settings, `${name}: settings`);
  return datavizSettings(raw);
}

/** Resolve tier budgets for the dataviz marks; unknown tiers fall back to high. */
export function resolveDatavizTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { maxMarks, maxSeries, maxNodes, maxLinks, resolution } = TIERS[quality];
  return {
    quality,
    maxMarks,
    maxSeries,
    maxNodes,
    maxLinks,
    resolution,
    enabled: true,
  };
}

/**
 * Validated and clamped dataviz descriptor: bar gap ratio, chart padding,
 * chart height, zero baseline fraction, bar width fraction, link curve strength
 * and curved-link flag. Numeric fields clamp to safe ranges and non-number
 * values throw.
 */
export function datavizSettings(options = {}) {
  const opts = optionsOf(options, 'datavizSettings');
  return {
    gap: bounded(opts.gap, 0.2, 0, 0.9, 'datavizSettings: gap'),
    padding: bounded(opts.padding, 0.1, 0, 0.4, 'datavizSettings: padding'),
    height: bounded(opts.height, 0.8, 0.05, 1, 'datavizSettings: height'),
    baseline: bounded(opts.baseline, 0, 0, 1, 'datavizSettings: baseline'),
    width: bounded(opts.width, 0.8, 0.05, 1, 'datavizSettings: width'),
    linkCurve: bounded(opts.linkCurve, 0.5, 0, 1, 'datavizSettings: linkCurve'),
    curved: opts.curved === undefined
      ? true
      : booleanOf(opts.curved, 'datavizSettings: curved'),
  };
}

/**
 * Build normalized bar marks from a numeric value list. Values are validated,
 * capped by the tier mark budget, and mapped into the padded chart area around
 * the zero baseline: positive values rise above it, negative values fall below
 * it. Gap and width scale each bar inside its slot, and the input is never
 * mutated.
 */
export function barMarks(values, options = {}) {
  if (!Array.isArray(values)) {
    throw TYPE('barMarks: values must be an array');
  }
  const opts = optionsOf(options, 'barMarks');
  const tier = resolveDatavizTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'barMarks');
  const capped = values.length > tier.maxMarks;
  const list = values.slice(0, tier.maxMarks).map((value, index) => (
    number(value, `barMarks: values[${index}]`)
  ));
  const padding = cfg.padding;
  const usable = Math.min(cfg.height, 1 - 2 * padding);
  const innerLeft = padding;
  const innerWidth = 1 - 2 * padding;
  const innerBottom = padding;
  const zero = cfg.baseline;
  const base = {
    tier: tier.quality,
    maxMarks: tier.maxMarks,
    resolution: tier.resolution,
    capped,
    padding,
    gap: cfg.gap,
    height: usable,
    baseline: zero,
    width: cfg.width,
  };
  if (list.length === 0) {
    return {
      ...base,
      count: 0,
      min: 0,
      max: 0,
      slot: 0,
      zero,
      bars: [],
    };
  }
  const dataMax = Math.max(0, ...list);
  const dataMin = Math.min(0, ...list);
  const span = dataMax - dataMin || 1;
  const slot = innerWidth / list.length;
  const barWidth = slot * Math.min(cfg.width, 1 - cfg.gap);
  const bars = list.map((value, index) => {
    const fraction = (value - dataMin) / span;
    let top;
    if (value >= 0) {
      const rising = dataMax > 0 ? value / dataMax : 0;
      top = zero + rising * (1 - zero);
    } else {
      const falling = dataMin < 0 ? value / dataMin : 0;
      top = zero - falling * zero;
    }
    const y0 = innerBottom + zero * usable;
    const y1 = innerBottom + top * usable;
    return {
      index,
      value,
      x: innerLeft + slot * index + (slot - barWidth) / 2,
      y: Math.min(y0, y1),
      w: barWidth,
      h: Math.abs(y1 - y0),
      top,
      fraction,
    };
  });
  return {
    ...base,
    count: list.length,
    min: dataMin,
    max: dataMax,
    slot,
    zero,
    bars,
  };
}

function seriesEntry(entry, index) {
  let values;
  let name = '';
  if (Array.isArray(entry)) {
    values = entry;
  } else if (entry !== null && typeof entry === 'object') {
    if (entry.name !== undefined && typeof entry.name !== 'string') {
      throw TYPE(`seriesMarks: series[${index}].name must be a string`);
    }
    name = entry.name === undefined ? '' : entry.name;
    if (!Array.isArray(entry.values)) {
      throw TYPE(`seriesMarks: series[${index}].values must be an array`);
    }
    values = entry.values;
  } else {
    throw TYPE(`seriesMarks: series[${index}] must be an array or an object with values`);
  }
  return {
    name,
    values: values.map((value, point) => (
      number(value, `seriesMarks: series[${index}].values[${point}]`)
    )),
  };
}

/**
 * Build normalized polyline series. Each series is a numeric value array or a
 * named { name, values } entry; series count is capped by the tier series
 * budget and the point budget is the tier mark budget shared across the kept
 * series, so deterministic truncation is reported. All kept points share one
 * global min and max for y normalization, and x spans the padded chart width.
 */
export function seriesMarks(series, options = {}) {
  if (!Array.isArray(series)) {
    throw TYPE('seriesMarks: series must be an array');
  }
  const opts = optionsOf(options, 'seriesMarks');
  const tier = resolveDatavizTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'seriesMarks');
  const seriesCapped = series.length > tier.maxSeries;
  const parsed = series.slice(0, tier.maxSeries).map(seriesEntry);
  const padding = cfg.padding;
  const usable = Math.min(cfg.height, 1 - 2 * padding);
  const innerLeft = padding;
  const innerWidth = 1 - 2 * padding;
  const innerBottom = padding;
  const base = {
    tier: tier.quality,
    maxSeries: tier.maxSeries,
    maxMarks: tier.maxMarks,
    resolution: tier.resolution,
    seriesCapped,
    padding,
    height: usable,
  };
  if (parsed.length === 0) {
    return {
      ...base,
      count: 0,
      pointCount: 0,
      capped: seriesCapped,
      min: 0,
      max: 0,
      series: [],
    };
  }
  const perSeries = Math.max(1, Math.floor(tier.maxMarks / parsed.length));
  let truncated = false;
  const kept = parsed.map((entry, index) => {
    const capped = entry.values.length > perSeries;
    if (capped) truncated = true;
    return {
      index,
      name: entry.name,
      values: entry.values.slice(0, perSeries),
      capped,
    };
  });
  let dataMin = Infinity;
  let dataMax = -Infinity;
  let pointCount = 0;
  for (const entry of kept) {
    for (const value of entry.values) {
      if (value < dataMin) dataMin = value;
      if (value > dataMax) dataMax = value;
      pointCount += 1;
    }
  }
  if (pointCount === 0) {
    dataMin = 0;
    dataMax = 0;
  }
  const span = dataMax - dataMin || 1;
  const seriesOut = kept.map((entry) => {
    const count = entry.values.length;
    const points = entry.values.map((value, index) => ({
      index,
      value,
      x: count === 1
        ? innerLeft + innerWidth / 2
        : innerLeft + (index / (count - 1)) * innerWidth,
      y: innerBottom + ((value - dataMin) / span) * usable,
    }));
    return {
      index: entry.index,
      name: entry.name,
      count,
      capped: entry.capped,
      points,
    };
  });
  return {
    ...base,
    count: kept.length,
    pointCount,
    capped: seriesCapped || truncated,
    min: dataMin,
    max: dataMax,
    series: seriesOut,
  };
}

function nodeId(value, name) {
  if (typeof value === 'string' && value !== '') return value;
  if (finite(value)) return value;
  throw TYPE(`${name} must be a non-empty string or a finite number`);
}

function nodePosition(node, index, count, name) {
  const hasX = node.x !== undefined;
  const hasY = node.y !== undefined;
  if (hasX !== hasY) {
    throw TYPE(`${name} must provide both x and y or neither`);
  }
  if (hasX) {
    return {
      x: clamp(number(node.x, `${name}.x`), 0, 1),
      y: clamp(number(node.y, `${name}.y`), 0, 1),
    };
  }
  const angle = (index / Math.max(count, 1)) * Math.PI * 2;
  return {
    x: 0.5 + Math.cos(angle) * 0.35,
    y: 0.5 + Math.sin(angle) * 0.35,
  };
}

/**
 * Build deterministic node-link marks. Nodes carry a unique id and optional
 * x and y in 0..1; nodes without coordinates are placed on a deterministic
 * unit circle in input order. Links reference node ids, are validated against
 * the node set, capped by the tier link budget, and their quadratic control
 * point is offset by linkCurve. Nodes are capped by the tier node budget and
 * degree counts reflect the kept links. Neither input is mutated.
 */
export function nodeLinkMarks(nodes, links = [], options = {}) {
  if (!Array.isArray(nodes)) {
    throw TYPE('nodeLinkMarks: nodes must be an array');
  }
  if (!Array.isArray(links)) {
    throw TYPE('nodeLinkMarks: links must be an array');
  }
  const opts = optionsOf(options, 'nodeLinkMarks');
  const tier = resolveDatavizTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'nodeLinkMarks');
  const all = nodes.map((node, index) => {
    const name = `nodeLinkMarks: nodes[${index}]`;
    if (node === null || typeof node !== 'object' || Array.isArray(node)) {
      throw TYPE(`${name} must be an object`);
    }
    const id = nodeId(node.id, `${name}.id`);
    return { id, node, name };
  });
  const allIds = new Map();
  for (const entry of all) {
    if (allIds.has(entry.id)) {
      throw TYPE(`nodeLinkMarks: duplicate node id ${JSON.stringify(entry.id)}`);
    }
    allIds.set(entry.id, true);
  }
  const nodesCapped = all.length > tier.maxNodes;
  const kept = all.slice(0, tier.maxNodes).map((entry, index) => {
    const position = nodePosition(entry.node, index, all.length, entry.name);
    return {
      index,
      id: entry.id,
      x: position.x,
      y: position.y,
      degree: 0,
    };
  });
  const keptIds = new Map(kept.map((node) => [node.id, node]));
  const validLinks = [];
  let dropped = 0;
  links.forEach((link, index) => {
    const name = `nodeLinkMarks: links[${index}]`;
    if (link === null || typeof link !== 'object' || Array.isArray(link)) {
      throw TYPE(`${name} must be an object`);
    }
    const source = link.source;
    const target = link.target;
    if (!allIds.has(source)) {
      throw TYPE(`${name}.source must reference a node id`);
    }
    if (!allIds.has(target)) {
      throw TYPE(`${name}.target must reference a node id`);
    }
    const from = keptIds.get(source);
    const to = keptIds.get(target);
    if (from === undefined || to === undefined) {
      dropped += 1;
      return;
    }
    validLinks.push({ index, source, target, from, to });
  });
  const linksCapped = validLinks.length > tier.maxLinks;
  const keptLinks = validLinks.slice(0, tier.maxLinks).map((link, index) => {
    link.from.degree += 1;
    link.to.degree += 1;
    let cx = (link.from.x + link.to.x) / 2;
    let cy = (link.from.y + link.to.y) / 2;
    if (cfg.curved) {
      const dx = link.to.x - link.from.x;
      const dy = link.to.y - link.from.y;
      const length = Math.hypot(dx, dy);
      if (length > 0) {
        const offset = cfg.linkCurve * 0.15;
        cx += (-dy / length) * offset;
        cy += (dx / length) * offset;
      }
    }
    return {
      index,
      source: link.source,
      target: link.target,
      sourceIndex: link.from.index,
      targetIndex: link.to.index,
      cx,
      cy,
    };
  });
  return {
    tier: tier.quality,
    maxNodes: tier.maxNodes,
    maxLinks: tier.maxLinks,
    resolution: tier.resolution,
    count: kept.length,
    linkCount: keptLinks.length,
    capped: nodesCapped || linksCapped || dropped > 0,
    nodesCapped,
    linksCapped: linksCapped || dropped > 0,
    linkCurve: cfg.linkCurve,
    curved: cfg.curved,
    nodes: kept.map((node) => ({ ...node })),
    links: keptLinks,
  };
}

function cloneBars(result) {
  if (result === null) return null;
  return {
    ...result,
    bars: result.bars.map((bar) => ({ ...bar })),
  };
}

function cloneSeries(result) {
  if (result === null) return null;
  return {
    ...result,
    series: result.series.map((entry) => ({
      ...entry,
      points: entry.points.map((point) => ({ ...point })),
    })),
  };
}

function cloneGraph(result) {
  if (result === null) return null;
  return {
    ...result,
    nodes: result.nodes.map((node) => ({ ...node })),
    links: result.links.map((link) => ({ ...link })),
  };
}

function dataOf(options, name) {
  const opts = optionsOf(options, name);
  const data = {};
  if (opts.bars !== undefined) {
    if (!Array.isArray(opts.bars)) throw TYPE(`${name}: bars must be an array`);
    data.bars = opts.bars.slice();
  }
  if (opts.series !== undefined) {
    if (!Array.isArray(opts.series)) throw TYPE(`${name}: series must be an array`);
    data.series = opts.series.slice();
  }
  if (opts.nodes !== undefined) {
    if (!Array.isArray(opts.nodes)) throw TYPE(`${name}: nodes must be an array`);
    data.nodes = opts.nodes.slice();
  }
  if (opts.links !== undefined) {
    if (!Array.isArray(opts.links)) throw TYPE(`${name}: links must be an array`);
    data.links = opts.links.slice();
  }
  return data;
}

/**
 * Dataviz rig: holds bar, series and node-link marks for the current tier and
 * settings, eases a shared progress value on update while visible, holds a
 * static complete chart under reduced motion, freezes while hidden, switches
 * tier and settings, and exposes reset, snapshot and a dataviz snippet.
 */
export function createDatavizRig(options = {}) {
  const opts = optionsOf(options, 'createDatavizRig');
  let tier = resolveDatavizTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = datavizSettings(opts.settings === undefined
    ? {}
    : optionsOf(opts.settings, 'createDatavizRig: settings'));
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createDatavizRig: reducedMotion');
  let visible = opts.visible === undefined
    ? true
    : booleanOf(opts.visible, 'createDatavizRig: visible');
  const speed = bounded(opts.speed, 4, 0.01, 60, 'createDatavizRig: speed');
  let progress = opts.progress === undefined
    ? 0
    : clamp(number(opts.progress, 'createDatavizRig: progress'), 0, 1);
  let data = dataOf(opts, 'createDatavizRig');
  let bars = null;
  let series = null;
  let graph = null;
  let updates = 0;

  function compute() {
    const shared = { tier: tier.quality, settings: cfg };
    bars = data.bars === undefined ? null : barMarks(data.bars, shared);
    series = data.series === undefined ? null : seriesMarks(data.series, shared);
    graph = data.nodes === undefined
      ? null
      : nodeLinkMarks(data.nodes, data.links ?? [], shared);
  }

  function snapshot() {
    return {
      tier: tier.quality,
      maxMarks: tier.maxMarks,
      maxSeries: tier.maxSeries,
      maxNodes: tier.maxNodes,
      maxLinks: tier.maxLinks,
      resolution: tier.resolution,
      gap: cfg.gap,
      padding: cfg.padding,
      height: cfg.height,
      baseline: cfg.baseline,
      width: cfg.width,
      linkCurve: cfg.linkCurve,
      curved: cfg.curved,
      progress,
      reducedMotion,
      visible,
      frozen: reducedMotion || !visible,
      updates,
      bars: cloneBars(bars),
      series: cloneSeries(series),
      graph: cloneGraph(graph),
    };
  }

  function setTier(nextTier) {
    tier = resolveDatavizTier(nextTier);
    compute();
    return { ...tier };
  }

  function setSettings(next) {
    cfg = datavizSettings(next);
    compute();
    return { ...cfg };
  }

  function reset() {
    progress = reducedMotion ? 1 : 0;
    updates = 0;
    compute();
    return snapshot();
  }

  function update(dt, state = {}) {
    const seconds = nonNegative(dt, 'createDatavizRig.update: dt');
    const states = optionsOf(state, 'createDatavizRig.update');
    let changed = false;
    if (states.tier !== undefined) {
      tier = resolveDatavizTier(states.tier);
      changed = true;
    }
    if (states.settings !== undefined) {
      cfg = datavizSettings(optionsOf(states.settings, 'createDatavizRig.update: settings'));
      changed = true;
    }
    if (states.bars !== undefined) {
      if (!Array.isArray(states.bars)) {
        throw TYPE('createDatavizRig.update: bars must be an array');
      }
      data = { ...data, bars: states.bars.slice() };
      changed = true;
    }
    if (states.series !== undefined) {
      if (!Array.isArray(states.series)) {
        throw TYPE('createDatavizRig.update: series must be an array');
      }
      data = { ...data, series: states.series.slice() };
      changed = true;
    }
    if (states.nodes !== undefined) {
      if (!Array.isArray(states.nodes)) {
        throw TYPE('createDatavizRig.update: nodes must be an array');
      }
      data = { ...data, nodes: states.nodes.slice() };
      changed = true;
    }
    if (states.links !== undefined) {
      if (!Array.isArray(states.links)) {
        throw TYPE('createDatavizRig.update: links must be an array');
      }
      data = { ...data, links: states.links.slice() };
      changed = true;
    }
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(states.reducedMotion, 'createDatavizRig.update: reducedMotion');
      if (reducedMotion) progress = 1;
    }
    if (states.visible !== undefined) {
      visible = booleanOf(states.visible, 'createDatavizRig.update: visible');
    }
    if (changed) compute();
    if (reducedMotion) {
      progress = 1;
    } else if (visible) {
      const step = Math.min(seconds, 0.05);
      const alpha = 1 - Math.exp(-speed * step);
      progress += (1 - progress) * alpha;
      if (progress >= 1 - 1e-9) progress = 1;
      updates += 1;
    }
    return snapshot();
  }

  function snippet(overrides = {}) {
    const extra = optionsOf(overrides, 'createDatavizRig.snippet');
    return datavizSnippet({
      tier: tier.quality,
      ...cfg,
      reducedMotion,
      progress,
      ...extra,
    });
  }

  compute();

  return {
    setTier,
    setSettings,
    reset,
    update,
    state: snapshot,
    snapshot,
    snippet,
    get tier() { return tier.quality; },
    get maxMarks() { return tier.maxMarks; },
    get maxSeries() { return tier.maxSeries; },
    get maxNodes() { return tier.maxNodes; },
    get maxLinks() { return tier.maxLinks; },
    get resolution() { return tier.resolution; },
    get gap() { return cfg.gap; },
    get padding() { return cfg.padding; },
    get height() { return cfg.height; },
    get baseline() { return cfg.baseline; },
    get width() { return cfg.width; },
    get linkCurve() { return cfg.linkCurve; },
    get curved() { return cfg.curved; },
    get progress() { return progress; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get frozen() { return reducedMotion || !visible; },
    get updates() { return updates; },
  };
}

export const DATAVIZ_GLSL_SHA256 = 'a7777af72192ae7c39c2b9f70d6d67e4a6b72b0ef0c28581a5be3680c4679e22';

export const DATAVIZ_GLSL = String.raw`// Proscenium dataviz helper - MIT License
// Normalized bar and series mark mapping with tier mark budgets.
precision highp float;
uniform float uProgress;
uniform float uGap;
uniform float uPadding;
uniform float uHeight;
uniform float uBaseline;
uniform float uWidth;
uniform float uLinkCurve;
uniform float uReducedMotion;
varying vec2 vUv;
float datavizSlot(float index, float count) {
  return clamp((index + 0.5) / max(count, 1.0), 0.0, 1.0);
}
void main() {
  float maxMarks = max(float(DATAVIZ_MAX_MARKS), 1.0);
  float maxSeries = max(float(DATAVIZ_MAX_SERIES), 1.0);
  float maxNodes = max(float(DATAVIZ_MAX_NODES), 1.0);
  float maxLinks = max(float(DATAVIZ_MAX_LINKS), 1.0);
  float resolution = max(float(DATAVIZ_RESOLUTION), 1.0);
  float gap = clamp(mix(float(DATAVIZ_GAP), uGap, step(0.000001, uGap)), 0.0, 0.9);
  float padding = clamp(mix(float(DATAVIZ_PADDING), uPadding, step(0.000001, uPadding)), 0.0, 0.4);
  float height = clamp(mix(float(DATAVIZ_HEIGHT), uHeight, step(0.000001, uHeight)), 0.05, 1.0);
  float baseline = clamp(mix(float(DATAVIZ_BASELINE), uBaseline, step(0.000001, uBaseline)), 0.0, 1.0);
  float width = clamp(mix(float(DATAVIZ_WIDTH), uWidth, step(0.000001, uWidth)), 0.05, 1.0);
  float linkCurve = clamp(mix(float(DATAVIZ_LINK_CURVE), uLinkCurve, step(0.000001, uLinkCurve)), 0.0, 1.0);
  float progress = clamp(uProgress, 0.0, 1.0);
  float staticChart = clamp(step(0.5, uReducedMotion), 0.0, 1.0);
  float inner = max(1.0 - 2.0 * padding, 0.05);
  float x = padding + inner * clamp(vUv.x, 0.0, 1.0);
  float slot = inner / max(maxMarks, 1.0);
  float barWidth = slot * min(width, 1.0 - gap);
  float zero = padding + min(height, inner) * baseline;
  float mark = smoothstep(0.0, 1.0, clamp((vUv.y - zero) / max(min(height, inner), 0.0001), 0.0, 1.0));
  gl_FragColor = vec4(x, mark * progress, slot / max(barWidth, 0.0001), 1.0 - staticChart);
}`;

/**
 * Dataviz snippet descriptor: tier defines DATAVIZ_MAX_MARKS,
 * DATAVIZ_MAX_SERIES, DATAVIZ_MAX_NODES, DATAVIZ_MAX_LINKS and
 * DATAVIZ_RESOLUTION plus the effective settings defines DATAVIZ_GAP,
 * DATAVIZ_PADDING, DATAVIZ_HEIGHT, DATAVIZ_BASELINE, DATAVIZ_WIDTH and
 * DATAVIZ_LINK_CURVE, matching uniforms and a pinned MIT shader hash.
 */
export function datavizSnippet(options = {}) {
  const opts = optionsOf(options, 'datavizSnippet');
  const tier = resolveDatavizTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = settingsOf(opts, 'datavizSnippet');
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'datavizSnippet: reducedMotion');
  const progress = opts.progress === undefined
    ? 0
    : clamp(number(opts.progress, 'datavizSnippet: progress'), 0, 1);
  const uniforms = {
    uProgress: { value: progress },
    uGap: { value: cfg.gap },
    uPadding: { value: cfg.padding },
    uHeight: { value: cfg.height },
    uBaseline: { value: cfg.baseline },
    uWidth: { value: cfg.width },
    uLinkCurve: { value: cfg.linkCurve },
    uReducedMotion: { value: reducedMotion ? 1 : 0 },
  };
  return {
    name: 'dataviz',
    fragment: DATAVIZ_GLSL,
    uniforms,
    defines: {
      DATAVIZ_MAX_MARKS: tier.maxMarks,
      DATAVIZ_MAX_SERIES: tier.maxSeries,
      DATAVIZ_MAX_NODES: tier.maxNodes,
      DATAVIZ_MAX_LINKS: tier.maxLinks,
      DATAVIZ_RESOLUTION: tier.resolution,
      DATAVIZ_GAP: cfg.gap,
      DATAVIZ_PADDING: cfg.padding,
      DATAVIZ_HEIGHT: cfg.height,
      DATAVIZ_BASELINE: cfg.baseline,
      DATAVIZ_WIDTH: cfg.width,
      DATAVIZ_LINK_CURVE: cfg.linkCurve,
    },
    tier: tier.quality,
    maxMarks: tier.maxMarks,
    maxSeries: tier.maxSeries,
    maxNodes: tier.maxNodes,
    maxLinks: tier.maxLinks,
    resolution: tier.resolution,
    gap: cfg.gap,
    padding: cfg.padding,
    height: cfg.height,
    baseline: cfg.baseline,
    width: cfg.width,
    linkCurve: cfg.linkCurve,
    curved: cfg.curved,
    reducedMotion,
    progress,
    enabled: tier.enabled,
    license: 'MIT',
    sha256: DATAVIZ_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('datavizSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'datavizSnippet.update');
      if (values.gap !== undefined) {
        uniforms.uGap.value = clamp(number(values.gap, 'datavizSnippet.update: gap'), 0, 0.9);
      }
      if (values.padding !== undefined) {
        uniforms.uPadding.value = clamp(
          number(values.padding, 'datavizSnippet.update: padding'),
          0,
          0.4,
        );
      }
      if (values.height !== undefined) {
        uniforms.uHeight.value = clamp(
          number(values.height, 'datavizSnippet.update: height'),
          0.05,
          1,
        );
      }
      if (values.baseline !== undefined) {
        uniforms.uBaseline.value = clamp(
          number(values.baseline, 'datavizSnippet.update: baseline'),
          0,
          1,
        );
      }
      if (values.width !== undefined) {
        uniforms.uWidth.value = clamp(number(values.width, 'datavizSnippet.update: width'), 0.05, 1);
      }
      if (values.linkCurve !== undefined) {
        uniforms.uLinkCurve.value = clamp(
          number(values.linkCurve, 'datavizSnippet.update: linkCurve'),
          0,
          1,
        );
      }
      if (values.progress !== undefined) {
        uniforms.uProgress.value = clamp(
          number(values.progress, 'datavizSnippet.update: progress'),
          0,
          1,
        );
      }
      if (values.reducedMotion !== undefined) {
        uniforms.uReducedMotion.value = booleanOf(
          values.reducedMotion,
          'datavizSnippet.update: reducedMotion',
        ) ? 1 : 0;
      }
    },
  };
}

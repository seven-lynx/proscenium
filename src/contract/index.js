// DOM-first accessibility contract probes. Plain data only: no three import,
// no DOM access and no DOM writes.

const T = (message) => { throw new TypeError(message); };
const O = (value) => {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) T('object expected');
  return value;
};
const N = (value) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) T('finite number expected');
  return value;
};
const P = (value) => {
  const numeric = N(value);
  if (numeric <= 0) T('positive number expected');
  return numeric;
};
const W = (value) => {
  if (!Number.isInteger(value) || value < 0) T('whole number expected');
  return value;
};
const B = (value) => {
  if (typeof value !== 'boolean') T('boolean expected');
  return value;
};
const S = (value) => {
  if (typeof value !== 'string') T('string expected');
  return value;
};
const I = (value) => {
  const text = S(value);
  if (text.trim() === '') T('non-empty string expected');
  return text;
};
const dN = (value, fallback) => (value === undefined ? fallback : N(value));
const dB = (value, fallback) => (value === undefined ? fallback : B(value));
const C = (value, min, max) => Math.min(max, Math.max(min, value));
const add = (list, code, id) => list.push(id === undefined ? { code } : { code, id });
const Q = (tier) => {
  const value = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  if (value === 'medium' || value === 'low') return value;
  if (value === 'static' || value === 'paused' || value === 'unavailable') return 'low';
  return 'high';
};

export const CONTRACT_CHECKS = Object.freeze([
  'canvas', 'focus', 'text', 'live', 'motion', 'fallback',
]);

const TIERS = {
  high: { maxElements: 256, maxTargets: 128, maxViolations: 64 },
  medium: { maxElements: 128, maxTargets: 64, maxViolations: 32 },
  low: { maxElements: 64, maxTargets: 32, maxViolations: 16 },
};
const INTERACTIVE = new Set(['a', 'button', 'input', 'select', 'textarea', 'summary', 'details']);

export function resolveContractTier(tier = 'high') {
  const quality = Q(tier);
  const { maxElements, maxTargets, maxViolations } = TIERS[quality];
  return { quality, maxElements, maxTargets, maxViolations, minTargetPx: 44, enabled: true };
}

export function contractSettings(options = {}) {
  const opts = O(options);
  return {
    minTargetPx: C(dN(opts.minTargetPx, 44), 24, 64),
    reducedMotion: dB(opts.reducedMotion, false),
  };
}

export function auditCanvas(canvas) {
  const item = O(canvas);
  const issues = [];
  const ariaHidden = dB(item.ariaHidden, false);
  const tabIndex = item.tabIndex === undefined ? 0 : item.tabIndex;
  if (!Number.isInteger(tabIndex)) T('integer tabIndex expected');
  const pointerEvents = item.pointerEvents === undefined ? 'auto' : S(item.pointerEvents);
  const width = item.width === undefined ? 0 : P(item.width);
  const height = item.height === undefined ? 0 : P(item.height);
  if (!ariaHidden) add(issues, 'canvas-exposed');
  if (tabIndex >= 0) add(issues, 'canvas-focusable');
  if (pointerEvents !== 'none') add(issues, 'canvas-pointer-events');
  if (width <= 0 || height <= 0) add(issues, 'canvas-size-missing');
  return { ok: issues.length === 0, issues };
}

export function auditFocus(elements, options = {}) {
  if (!Array.isArray(elements)) T('array expected');
  const opts = O(options);
  const minTargetPx = C(dN(opts.minTargetPx, 44), 24, 64);
  const maxTargets = opts.maxTargets === undefined ? 128 : P(opts.maxTargets);
  if (!Number.isInteger(maxTargets)) T('maxTargets must be an integer');
  const issues = [];
  const list = elements.map((element) => {
    const item = O(element);
    const id = I(item.id);
    const tag = (item.tag === undefined ? 'div' : I(item.tag)).toLowerCase();
    let tabIndex = item.tabIndex;
    if (tabIndex === undefined) tabIndex = INTERACTIVE.has(tag) ? 0 : -1;
    if (!Number.isInteger(tabIndex)) T('integer tabIndex expected');
    let target = null;
    if (item.target !== undefined) {
      const raw = O(item.target);
      target = { width: P(raw.width), height: P(raw.height) };
    }
    return {
      id,
      tag,
      hidden: dB(item.hidden, false),
      disabled: dB(item.disabled, false),
      ariaHidden: dB(item.ariaHidden, false),
      label: item.label === undefined ? '' : S(item.label),
      tabIndex,
      target,
    };
  });

  const focusable = list.filter((item) => !item.hidden && !item.disabled && item.tabIndex >= 0);
  const positives = focusable
    .filter((item) => item.tabIndex > 0)
    .map((item, index) => ({ item, index }))
    .sort((a, b) => a.item.tabIndex - b.item.tabIndex || a.index - b.index)
    .map(({ item }) => item);
  const tabOrder = [...positives, ...focusable.filter((item) => item.tabIndex === 0)]
    .map((item) => item.id);

  for (const item of list) {
    if (item.ariaHidden && !item.hidden && !item.disabled && item.tabIndex >= 0) {
      add(issues, 'aria-hidden-focusable', item.id);
    }
  }
  for (const item of focusable) {
    if (INTERACTIVE.has(item.tag) && item.label.trim() === '') add(issues, 'unlabeled-control', item.id);
    if (item.target === null) add(issues, 'target-missing', item.id);
    else if (item.target.width < minTargetPx || item.target.height < minTargetPx) {
      add(issues, 'target-too-small', item.id);
    }
  }
  const overflow = Math.max(0, focusable.length - maxTargets);
  if (overflow > 0) add(issues, 'target-budget-overflow');
  return { ok: issues.length === 0, issues, tabOrder, count: focusable.length, overflow };
}

export function auditLiveRegions(regions, options = {}) {
  if (!Array.isArray(regions)) T('array expected');
  O(options);
  const issues = [];
  if (regions.length === 0) add(issues, 'live-region-missing');
  if (regions.length > 1) add(issues, 'live-region-too-many');
  regions.forEach((region, index) => {
    const item = O(region);
    const id = item.id === undefined ? `live-region-${index}` : I(item.id);
    const ariaLive = (item.ariaLive === undefined ? 'polite' : I(item.ariaLive)).toLowerCase();
    if (ariaLive !== 'polite') add(issues, 'live-region-not-polite', id);
    if (!dB(item.atomic, false)) add(issues, 'live-region-not-atomic', id);
  });
  return { ok: issues.length === 0, issues, count: regions.length };
}

export function auditText(text) {
  const item = O(text);
  const chars = W(item.chars);
  const issues = [];
  if (chars === 0) add(issues, 'text-empty');
  if (dB(item.hidden, false)) add(issues, 'text-hidden');
  if (!dB(item.selectable, false)) add(issues, 'text-not-selectable');
  return { ok: issues.length === 0, issues, chars };
}

export function auditFallback(fallback) {
  const item = O(fallback);
  const flag = (key, fallbackValue) => dB(item[key], fallbackValue);
  const webgl2 = flag('webgl2', true);
  const contextLost = flag('contextLost', false);
  const canvasPresent = flag('canvasPresent', false);
  const domTextPresent = flag('domTextPresent', true);
  const issues = [];
  if (flag('redirected', false)) add(issues, 'fallback-redirected');
  if (flag('threw', false)) add(issues, 'fallback-threw');
  if (!domTextPresent) add(issues, 'fallback-dom-missing');
  if ((!webgl2 || contextLost) && canvasPresent) add(issues, 'fallback-canvas-retained');
  return { ok: issues.length === 0, issues };
}

export function auditMotion(motion, options = {}) {
  const item = O(motion);
  const opts = O(options);
  const idleFrames = item.idleFrames === undefined ? 0 : W(item.idleFrames);
  const selectionFrames = item.selectionFrames === undefined ? 0 : W(item.selectionFrames);
  const rAFActive = dB(item.rAFActive, false);
  const transitionMs = dN(item.transitionMs, 0);
  if (transitionMs < 0) T('transitionMs must be 0 or more');
  const reducedMotion = (opts.reducedMotion !== undefined && B(opts.reducedMotion))
    || dB(item.reducedMotion, false);
  const issues = [];
  if (!reducedMotion) return { ok: true, issues, reduced: false };
  if (idleFrames > 0) add(issues, 'reduced-motion-idle-frames');
  if (selectionFrames > 1) add(issues, 'reduced-motion-selection-frames');
  if (rAFActive) add(issues, 'reduced-motion-raf-active');
  if (transitionMs > 0) add(issues, 'reduced-motion-transition');
  return { ok: issues.length === 0, issues, reduced: true, idleFrames, selectionFrames };
}

export function contractAudit(snapshot, options = {}) {
  const snap = O(snapshot);
  const opts = O(options);
  const id = snap.id === undefined ? 'page' : I(snap.id);
  const tier = resolveContractTier(opts.tier);
  const settings = contractSettings(
    opts.settings === undefined ? opts : O(opts.settings),
  );
  const issues = [];
  const record = (scope, result) => {
    for (const issue of result.issues) issues.push({ scope, ...issue });
    return result;
  };

  const canvas = snap.canvas === undefined || snap.canvas === null
    ? { ok: false, issues: [{ code: 'canvas-missing' }] }
    : auditCanvas(snap.canvas);
  record('canvas', canvas);

  const focus = auditFocus(snap.focusables === undefined ? [] : snap.focusables, {
    minTargetPx: settings.minTargetPx,
    maxTargets: tier.maxTargets,
  });
  record('focus', focus);

  const text = snap.text === undefined
    ? { ok: false, issues: [{ code: 'text-missing' }] }
    : auditText(snap.text);
  record('text', text);

  const live = auditLiveRegions(
    snap.liveRegions === undefined ? [] : snap.liveRegions,
  );
  record('live', live);

  const motion = snap.motion === undefined
    ? (settings.reducedMotion ? auditMotion({}, settings) : { ok: true, issues: [], reduced: false })
    : auditMotion(snap.motion, settings);
  record('motion', motion);

  const fallback = snap.fallback === undefined ? { ok: true, issues: [] } : auditFallback(snap.fallback);
  record('fallback', fallback);

  const elements = focus.count + live.count + (snap.canvas ? 1 : 0) + (snap.text ? 1 : 0);
  if (elements > tier.maxElements) issues.push({ scope: 'budget', code: 'element-budget-overflow' });
  if (issues.length > tier.maxViolations) issues.push({ scope: 'budget', code: 'violation-budget-overflow' });
  return {
    id,
    ok: issues.length === 0,
    quality: tier.quality,
    tier,
    settings,
    issues,
    checks: { canvas, focus, text, live, motion, fallback },
    tabOrder: focus.tabOrder,
    counts: {
      elements,
      focusables: focus.count,
      liveRegions: live.count,
      violations: issues.length,
    },
    overflow: {
      elements: Math.max(0, elements - tier.maxElements),
      targets: focus.overflow,
      violations: Math.max(0, issues.length - tier.maxViolations),
    },
  };
}

function rowOf(report) {
  return {
    id: report.id,
    check: 'dom-contract',
    ok: report.ok,
    quality: report.quality,
    tabOrder: report.tabOrder,
    issues: report.issues.map((issue) => issue.code),
    counts: {
      focusables: report.counts.focusables,
      liveRegions: report.counts.liveRegions,
      violations: report.counts.violations,
    },
    overflow: report.overflow,
  };
}

export function contractRow(snapshot, options = {}) {
  return rowOf(contractAudit(snapshot, options));
}

export function contractRows(snapshots, options = {}) {
  if (!Array.isArray(snapshots)) T('array expected');
  return snapshots.map((snapshot) => contractRow(snapshot, options));
}

export function createContractProbe(options = {}) {
  const opts = O(options);
  const routeId = opts.routeId === undefined ? 'page' : I(opts.routeId);
  let tierValue = opts.tier;
  let settings = contractSettings(opts.settings === undefined ? opts : O(opts.settings));
  let last = null;

  return {
    audit(snapshot) {
      const snap = O(snapshot);
      const report = contractAudit(
        { ...snap, id: snap.id === undefined ? routeId : snap.id },
        { tier: tierValue, settings },
      );
      last = rowOf(report);
      return report;
    },
    row() {
      if (last === null) T('row() needs an audit first');
      return last;
    },
    reset() {
      last = null;
    },
    setTier(tier) {
      tierValue = tier;
      return resolveContractTier(tier);
    },
    setSettings(next) {
      const patch = O(next);
      settings = contractSettings({ ...settings, ...patch });
      return { ...settings };
    },
    snapshot() {
      return {
        routeId,
        tier: resolveContractTier(tierValue),
        settings: { ...settings },
        row: last,
      };
    },
  };
}

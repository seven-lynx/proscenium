// Opt-in preference matrix: normalized user-preference and device-environment
// descriptors, downgrade-only tier hints and an injected change watcher.
// Plain data only: no three import and no DOM access.

const T = (m) => { throw new TypeError(m); };
const O = (v) => { if (v === null || typeof v !== 'object' || Array.isArray(v)) T('object'); return v; };
const N = (v) => { if (typeof v !== 'number' || !Number.isFinite(v)) T('number'); return v; };
const A = (v) => { const x = N(v); if (x < 0) T('nonnegative'); return x; };
const B = (v) => { if (typeof v !== 'boolean') T('boolean'); return v; };
const I = (v) => { if (typeof v !== 'string' || v.trim() === '') T('string'); return v; };
const C = (v, a, b) => Math.min(b, Math.max(a, v));
const RANK = { low: 0, medium: 1, high: 2 };
const CONTRASTS = ['no-preference', 'more', 'less'];
const FORCED = ['none', 'active'];
const CONNECTIONS = ['slow-2g', '2g', '3g', '4g'];
const TIERS = {
  high: { maxSignals: 12, maxSubscriptions: 4, maxOverrides: 8 },
  medium: { maxSignals: 8, maxSubscriptions: 2, maxOverrides: 4 },
  low: { maxSignals: 4, maxSubscriptions: 1, maxOverrides: 2 },
};
const lower = (a, b) => (RANK[a] <= RANK[b] ? a : b);

export const PREF_KEYS = Object.freeze([
  'reducedMotion', 'reducedTransparency', 'contrast', 'forcedColors', 'saveData',
  'deviceMemoryGB', 'hardwareConcurrency', 'battery', 'connection',
]);

export function resolvePrefsTier(tier = 'high') {
  const v = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  const quality = v === 'medium' || v === 'low' ? v
    : ['static', 'paused', 'unavailable'].includes(v) ? 'low' : 'high';
  return { quality, ...TIERS[quality], enabled: true };
}

export function prefsSettings(options = {}) {
  const o = O(options);
  const bool = (k, d) => (o[k] === undefined ? d : B(o[k]));
  const num = (k, d, a, b) => (o[k] === undefined ? d : C(N(o[k]), a, b));
  return {
    reducedMotion: bool('reducedMotion', false),
    saveData: bool('saveData', false),
    lowBattery: num('lowBattery', 0.2, 0, 1),
    minMemoryGB: num('minMemoryGB', 2, 0, 64),
    minCores: num('minCores', 2, 1, 64),
    respectSaveData: bool('respectSaveData', true),
    staticOnReducedMotion: bool('staticOnReducedMotion', true),
  };
}

export function readPrefs(source = {}) {
  const o = O(source);
  const bool = (k, d = false) => (o[k] === undefined ? d : B(o[k]));
  const contrast = o.contrast === undefined ? 'no-preference' : I(o.contrast);
  if (!CONTRASTS.includes(contrast)) T('contrast');
  let forcedColors = 'none';
  if (o.forcedColors !== undefined) {
    if (typeof o.forcedColors === 'boolean') forcedColors = o.forcedColors ? 'active' : 'none';
    else { forcedColors = I(o.forcedColors); if (!FORCED.includes(forcedColors)) T('forcedColors'); }
  }
  let battery = null;
  if (o.battery !== undefined && o.battery !== null) {
    const b = O(o.battery);
    battery = {
      charging: b.charging === undefined ? false : B(b.charging),
      level: b.level === undefined ? 1 : C(N(b.level), 0, 1),
    };
  }
  let connection = null;
  if (o.connection !== undefined && o.connection !== null) {
    const c = O(o.connection);
    const effectiveType = c.effectiveType === undefined ? '4g' : I(c.effectiveType);
    if (!CONNECTIONS.includes(effectiveType)) T('effectiveType');
    connection = {
      effectiveType,
      saveData: c.saveData === undefined ? false : B(c.saveData),
    };
  }
  return {
    reducedMotion: bool('reducedMotion'),
    reducedTransparency: bool('reducedTransparency'),
    contrast,
    forcedColors,
    saveData: bool('saveData'),
    deviceMemoryGB: o.deviceMemoryGB === undefined ? 0 : A(o.deviceMemoryGB),
    hardwareConcurrency: o.hardwareConcurrency === undefined ? 0 : Math.floor(A(o.hardwareConcurrency)),
    battery,
    connection,
  };
}

export function prefsSignals(prefs, options = {}) {
  const p = O(prefs);
  const o = O(options);
  const tier = resolvePrefsTier(o.tier);
  const settings = prefsSettings(o.settings === undefined ? {} : o.settings);
  const baseQuality = resolvePrefsTier(o.baseTier === undefined ? 'high' : o.baseTier).quality;
  const reasons = [];
  const add = (id) => { if (!reasons.includes(id)) reasons.push(id); };
  const reducedMotion = p.reducedMotion === true || settings.reducedMotion === true;
  if (p.reducedMotion === true) add('reduced-motion');
  if (settings.reducedMotion === true) add('app-reduced-motion');
  const saveData = p.saveData === true || (settings.respectSaveData && settings.saveData === true);
  if (p.saveData === true) add('save-data');
  if (settings.respectSaveData && settings.saveData === true) add('app-save-data');
  const memory = Number(p.deviceMemoryGB);
  const memoryLow = Number.isFinite(memory) && memory > 0 && memory < settings.minMemoryGB;
  if (memoryLow) add('memory');
  const cores = Number(p.hardwareConcurrency);
  const coresLow = Number.isFinite(cores) && cores > 0 && cores < settings.minCores;
  if (coresLow) add('cores');
  const battery = p.battery && typeof p.battery === 'object' ? p.battery : null;
  const lowBattery = battery !== null && battery.charging === false
    && Number.isFinite(Number(battery.level)) && Number(battery.level) <= settings.lowBattery;
  if (lowBattery) add('battery');
  const type = p.connection && typeof p.connection === 'object' ? p.connection.effectiveType : '';
  const slow = type === 'slow-2g' || type === '2g';
  const medium = type === '3g';
  if (slow) add('connection');
  if (medium) add('connection-medium');
  const staticMotion = reducedMotion && settings.staticOnReducedMotion;
  let hint = 'high';
  if (saveData || slow || memoryLow || coresLow || staticMotion) hint = 'low';
  else if (lowBattery || medium) hint = 'medium';
  const quality = lower(baseQuality, hint);
  return {
    static: staticMotion,
    quality,
    tier: staticMotion ? 'static' : quality,
    downgrade: RANK[quality] < RANK[baseQuality],
    contrast: p.contrast === 'more' || p.forcedColors === 'active' ? 'more'
      : (p.contrast === 'less' ? 'less' : 'no-preference'),
    forcedColors: p.forcedColors === 'active',
    reducedTransparency: p.reducedTransparency === true,
    saveData,
    batteryLow: lowBattery,
    reasons: reasons.slice(0, tier.maxSignals),
    overflow: Math.max(0, reasons.length - tier.maxSignals),
  };
}

export function createPrefsWatcher(options = {}) {
  const o = O(options);
  let tierValue = o.tier === undefined ? 'high' : o.tier;
  let baseTier = o.baseTier === undefined ? 'high' : o.baseTier;
  let settings = prefsSettings(o.settings === undefined ? {} : o.settings);
  let source = o.source === undefined ? {} : O(o.source);
  if (o.subscribe !== undefined && typeof o.subscribe !== 'function') T('subscribe');
  if (o.onChange !== undefined && typeof o.onChange !== 'function') T('onChange');
  let prefs = readPrefs(source);
  let signals = prefsSignals(prefs, { baseTier, tier: tierValue, settings });
  let revision = 0;
  let destroyed = false;
  let subscribed = false;
  let unsubscribe = null;

  const snapshot = () => ({
    prefs: {
      ...prefs,
      battery: prefs.battery === null ? null : { ...prefs.battery },
      connection: prefs.connection === null ? null : { ...prefs.connection },
    },
    settings: { ...settings },
    signals: { ...signals, reasons: [...signals.reasons] },
    tierBudget: resolvePrefsTier(tierValue),
    revision,
    subscribed,
    destroyed,
  });
  const recompute = () => {
    prefs = readPrefs(source);
    signals = prefsSignals(prefs, { baseTier, tier: tierValue, settings });
    revision += 1;
  };
  const refresh = (next) => {
    if (destroyed) return snapshot();
    if (next !== undefined) source = O(next);
    recompute();
    const snap = snapshot();
    if (typeof o.onChange === 'function') o.onChange(snap);
    return snap;
  };
  const watcher = {
    refresh,
    setTier(tier) { tierValue = tier; return refresh(); },
    setBaseTier(tier) { baseTier = tier; return refresh(); },
    setSettings(next) { settings = prefsSettings({ ...settings, ...O(next) }); return refresh(); },
    snapshot,
    destroy() {
      if (destroyed) return snapshot();
      destroyed = true;
      if (typeof unsubscribe === 'function') {
        try { unsubscribe(); } catch { /* an unsubscribe that throws cannot undo the destroy */ }
      }
      unsubscribe = null;
      subscribed = false;
      return snapshot();
    },
  };
  if (typeof o.subscribe === 'function') {
    const off = o.subscribe(() => watcher.refresh());
    unsubscribe = typeof off === 'function' ? off : null;
    subscribed = true;
  }
  return watcher;
}

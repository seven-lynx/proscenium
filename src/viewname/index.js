// Opt-in DOM view-transition name registry contract: validated, sanitized and
// unique view-transition-name assignment, view-transition-class and
// view-transition-scope descriptors, shared-element pair mapping, tier entry
// budgets and an instant reduced-motion cut.
// Plain data only: no three import and no DOM access.

const T = (m) => { throw new TypeError(m); };
const O = (v) => { if (v === null || typeof v !== 'object' || Array.isArray(v)) T('object'); return v; };
const N = (v) => { if (typeof v !== 'number' || !Number.isFinite(v)) T('number'); return v; };
const B = (v) => { if (typeof v !== 'boolean') T('boolean'); return v; };
const S = (v) => { if (typeof v !== 'string' || v.trim() === '') T('string'); return v; };
const C = (v, a, b) => Math.min(b, Math.max(a, v));

const SCOPES = ['document', 'route'];
const POLICIES = ['suffix', 'skip', 'replace'];
const RESERVED = new Set([
  'none', 'auto', 'match-element', 'default', 'initial', 'inherit', 'unset', 'revert', 'revert-layer',
]);
const TIERS = {
  high: { maxEntries: 64, maxClasses: 8, maxScopes: 2 },
  medium: { maxEntries: 32, maxClasses: 4, maxScopes: 2 },
  low: { maxEntries: 16, maxClasses: 2, maxScopes: 1 },
};
const KEYS = [
  'scope', 'classPrefix', 'duplicatePolicy', 'maxEntries', 'maxClasses',
  'reducedMotion', 'reducedMotionMs', 'durationMs',
];

export const VIEWNAME_SCOPES = Object.freeze([...SCOPES]);

export function resolveViewnameTier(tier = 'high') {
  const v = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  const quality = v === 'medium' || v === 'low' ? v
    : ['static', 'paused', 'unavailable'].includes(v) ? 'low' : 'high';
  return { quality, ...TIERS[quality], enabled: true };
}

function scopeOf(v) {
  const s = S(v).toLowerCase();
  if (!SCOPES.includes(s)) T('scope');
  return s;
}

function policyOf(v) {
  const p = S(v).toLowerCase();
  if (!POLICIES.includes(p)) T('policy');
  return p;
}

function sanitizeIdent(value, fallback = 'vt') {
  let out = S(value).trim().toLowerCase().replace(/[^a-z0-9_-]+/g, '-').replace(/-+/g, '-');
  out = out.replace(/^[-_]+|[-_]+$/g, '');
  if (/^[0-9]/.test(out)) out = `${fallback}-${out}`;
  if (out.length > 64) out = out.slice(0, 64).replace(/[-_]+$/g, '');
  if (out === '') out = fallback;
  if (RESERVED.has(out)) out = `${fallback}-${out}`;
  if (out.length > 64) out = out.slice(0, 64).replace(/[-_]+$/g, '');
  return out;
}

function entryOf(raw) {
  if (typeof raw === 'string') return { id: S(raw), name: undefined, className: undefined, scope: undefined };
  const e = O(raw);
  const id = S(e.id);
  const name = e.name === undefined || e.name === null ? undefined : S(e.name);
  const cls = e.className ?? e.class;
  const className = cls === undefined || cls === null ? undefined : S(cls);
  const scope = e.scope === undefined || e.scope === null ? undefined : scopeOf(e.scope);
  return { id, name, className, scope };
}

function storedEntry(raw) {
  const e = entryOf(raw);
  const out = { id: e.id };
  if (e.name !== undefined) out.name = e.name;
  if (e.className !== undefined) out.className = e.className;
  if (e.scope !== undefined) out.scope = e.scope;
  return out;
}

export function viewnameSettings(options = {}) {
  const o = O(options);
  const budget = resolveViewnameTier(o.tier === undefined ? 'high' : o.tier);
  const bool = (k, d) => (o[k] === undefined ? d : B(o[k]));
  const num = (k, d, a, b) => (o[k] === undefined ? d : C(N(o[k]), a, b));
  return {
    scope: o.scope === undefined ? 'document' : scopeOf(o.scope),
    classPrefix: o.classPrefix === undefined ? 'vt' : sanitizeIdent(o.classPrefix, 'vt'),
    duplicatePolicy: o.duplicatePolicy === undefined ? 'suffix' : policyOf(o.duplicatePolicy),
    maxEntries: Math.round(num('maxEntries', budget.maxEntries, 1, budget.maxEntries)),
    maxClasses: Math.round(num('maxClasses', budget.maxClasses, 0, budget.maxClasses)),
    reducedMotion: bool('reducedMotion', false),
    reducedMotionMs: Math.round(num('reducedMotionMs', 120, 0, 1000)),
    durationMs: Math.round(num('durationMs', 240, 0, 2000)),
    tier: budget.quality,
  };
}

export function viewnameRegistry(entries, options = {}) {
  if (!Array.isArray(entries)) T('entries');
  const s = viewnameSettings(options);
  const maxScopes = resolveViewnameTier(s.tier).maxScopes;
  const all = entries.map(entryOf);
  const ids = new Set();
  for (const e of all) {
    if (ids.has(e.id)) T('duplicate id');
    ids.add(e.id);
  }
  const overflow = Math.max(0, all.length - s.maxEntries);
  const items = all.slice(0, s.maxEntries);
  const result = [];
  const used = new Map();
  const classes = [];
  const skipped = [];
  const replaced = [];
  let conflicts = 0;
  let classOverflow = 0;

  for (const e of items) {
    const desired = sanitizeIdent(e.name ?? e.id, s.classPrefix);
    let name = desired;
    let conflict = false;
    if (used.has(desired)) {
      conflict = true;
      conflicts += 1;
      if (s.duplicatePolicy === 'skip') {
        skipped.push(e.id);
        continue;
      }
      if (s.duplicatePolicy === 'replace') {
        const idx = used.get(desired);
        const removed = result.splice(idx, 1)[0];
        replaced.push(removed.id);
        used.clear();
        result.forEach((row, i) => { used.set(row.name, i); });
      } else {
        let n = 2;
        while (used.has(`${desired}-${n}`)) n += 1;
        name = `${desired}-${n}`;
      }
    }

    let className = null;
    let classCapped = false;
    if (e.className !== undefined) {
      const cls = sanitizeIdent(`${s.classPrefix}-${e.className}`, s.classPrefix);
      if (classes.includes(cls)) className = cls;
      else if (classes.length < s.maxClasses) {
        classes.push(cls);
        className = cls;
      } else {
        classCapped = true;
        classOverflow += 1;
      }
    }

    let scope = e.scope ?? s.scope;
    let scopeCapped = false;
    if (scope !== s.scope && maxScopes < 2) {
      scope = s.scope;
      scopeCapped = true;
    }

    const row = { id: e.id, name, className, scope, order: result.length, conflict, classCapped, scopeCapped };
    used.set(name, result.length);
    result.push(row);
  }
  result.forEach((row, i) => { row.order = i; });

  return {
    scope: s.scope,
    entries: result,
    names: result.map((row) => row.name),
    classes,
    scopes: [...new Set(result.map((row) => row.scope))],
    total: all.length,
    overflow,
    conflicts,
    classOverflow,
    skipped,
    replaced,
    tier: s.tier,
  };
}

export function viewnamePairs(from, to, options = {}) {
  if (!Array.isArray(from)) T('from');
  if (!Array.isArray(to)) T('to');
  const s = viewnameSettings(options);
  const outgoing = viewnameRegistry(from, s);
  const incoming = viewnameRegistry(to, s);
  const byId = new Map(incoming.entries.map((row) => [row.id, row]));
  return outgoing.entries.map((row, i) => {
    const match = byId.get(row.id) ?? null;
    return {
      id: row.id,
      order: i,
      shared: Boolean(match),
      from: { name: row.name, className: row.className, scope: row.scope },
      to: match ? { name: match.name, className: match.className, scope: match.scope } : null,
    };
  });
}

export function viewnameApply(entry, options = {}) {
  const e = O(entry);
  const s = viewnameSettings(options);
  const maxScopes = resolveViewnameTier(s.tier).maxScopes;
  const id = S(e.id);
  const name = e.name === undefined || e.name === null
    ? sanitizeIdent(id, s.classPrefix)
    : sanitizeIdent(e.name, s.classPrefix);
  let className = 'none';
  if (e.className !== undefined && e.className !== null) {
    className = sanitizeIdent(e.className, s.classPrefix);
  } else if (e.class !== undefined && e.class !== null) {
    className = sanitizeIdent(`${s.classPrefix}-${e.class}`, s.classPrefix);
  }
  let scope = e.scope === undefined || e.scope === null ? s.scope : scopeOf(e.scope);
  if (scope !== s.scope && maxScopes < 2) scope = s.scope;
  const styles = {
    'view-transition-name': name,
    'view-transition-class': className,
    'view-transition-scope': scope,
  };
  const styleOf = (target) => {
    const t = O(target);
    const style = t.style !== null && typeof t.style === 'object' ? t.style : t;
    if (typeof style.setProperty !== 'function' || typeof style.removeProperty !== 'function') T('style');
    return style;
  };
  return {
    id,
    name,
    className,
    scope,
    styles,
    apply(target) {
      const style = styleOf(target);
      for (const [key, value] of Object.entries(styles)) style.setProperty(key, value);
      return { id, applied: Object.keys(styles) };
    },
    cleanup(target) {
      const style = styleOf(target);
      for (const key of Object.keys(styles)) style.removeProperty(key);
      return { id, removed: Object.keys(styles) };
    },
  };
}

export function createViewname(options = {}) {
  const o = O(options);
  const rawSettings = o.settings === undefined ? {} : O(o.settings);
  const top = {};
  for (const key of KEYS) if (o[key] !== undefined) top[key] = o[key];
  let tier = o.tier === undefined ? 'high' : o.tier;
  let settings = viewnameSettings({ ...rawSettings, ...top, tier });
  let entries = [];
  let revision = 0;
  let disposed = false;

  const cutOf = () => ({
    instant: settings.reducedMotion,
    mode: settings.reducedMotion ? 'cut' : 'smooth',
    durationMs: settings.reducedMotion ? 0 : settings.durationMs,
    reducedMotionMs: settings.reducedMotionMs,
  });
  const resolution = () => ({ ...viewnameRegistry(entries, settings), cut: cutOf() });
  const snapshot = () => ({
    entries: entries.map((e) => ({ ...e })),
    resolved: resolution(),
    tier: resolveViewnameTier(tier),
    settings: { ...settings },
    revision,
    disposed,
  });
  const bump = () => { revision += 1; return snapshot(); };
  const add = (raw) => {
    const next = storedEntry(raw);
    const idx = entries.findIndex((e) => e.id === next.id);
    if (idx >= 0) entries[idx] = next;
    else {
      if (entries.length >= settings.maxEntries) throw new RangeError('entry budget');
      entries.push(next);
    }
  };

  if (o.entries !== undefined) {
    if (!Array.isArray(o.entries)) T('entries');
    for (const raw of o.entries) add(raw);
  }

  return {
    register(raw) {
      if (disposed) return snapshot();
      add(raw);
      return bump();
    },
    unregister(id) {
      if (disposed) return snapshot();
      const key = S(id);
      entries = entries.filter((e) => e.id !== key);
      return bump();
    },
    resolve() {
      return resolution();
    },
    pairs(to) {
      if (disposed) return [];
      return viewnamePairs(entries, to, settings);
    },
    setTier(next) {
      if (disposed) return snapshot();
      tier = next;
      settings = viewnameSettings({ ...settings, tier });
      return bump();
    },
    setSettings(next) {
      if (disposed) return snapshot();
      const n = O(next);
      settings = viewnameSettings({ ...settings, ...n, tier });
      return bump();
    },
    snapshot,
    dispose() {
      if (disposed) return snapshot();
      disposed = true;
      entries = [];
      return bump();
    },
  };
}

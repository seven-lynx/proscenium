// Opt-in shader program cache and batch queue for phase 275: tier draw-call, program and
// instance budgets, validated and clamped pipeline settings carrying depth and blend state
// keys and reduced-motion caps, a deterministic FNV-1a program key over shader source,
// sorted defines and blend state, ordered material dedupe by program key with the folded
// count, a same-program draw queue that keeps one instanced batch per program key with a
// per-batch instance cap, and a controller with a program cache, material and draw
// registration, flush, batches, tier and settings switching, snapshot and dispose. Plain
// injected data only: no three import and no browser object access.

const T = (m) => { throw new TypeError(m); };
const O = (v) => { if (v === null || typeof v !== 'object' || Array.isArray(v)) T('object'); return v; };
const S = (v) => { if (typeof v !== 'string' || v.trim() === '') T('string'); return v; };
const B = (v) => { if (typeof v !== 'boolean') T('boolean'); return v; };
const I = (v) => { if (!Number.isInteger(v) || v < 1) T('integer'); return v; };
const A = (v) => { if (!Array.isArray(v)) T('array'); return v; };
const C = (v, a, b) => Math.min(b, Math.max(a, v));

const TIERS = {
  high: { maxDrawCalls: 900, maxPrograms: 64, maxInstances: 1024 },
  medium: { maxDrawCalls: 400, maxPrograms: 32, maxInstances: 512 },
  low: { maxDrawCalls: 120, maxPrograms: 8, maxInstances: 128 },
};

const BLENDS = ['opaque', 'alpha', 'additive', 'multiply', 'premultiplied'];

export function resolvePipelineTier(tier = 'high') {
  const v = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  const quality = v === 'medium' || v === 'low' ? v
    : ['static', 'paused', 'unavailable'].includes(v) ? 'low' : 'high';
  return { quality, ...TIERS[quality] };
}

export function pipelineSettings(options = {}) {
  const o = O(options);
  const tier = resolvePipelineTier(o.tier === undefined ? 'high' : o.tier);
  const budget = (key, cap) => (o[key] === undefined ? cap : C(I(o[key]), 1, cap));
  const maxDrawCalls = budget('maxDrawCalls', tier.maxDrawCalls);
  const maxPrograms = budget('maxPrograms', tier.maxPrograms);
  const maxInstances = budget('maxInstances', tier.maxInstances);
  const maxBatches = o.maxBatches === undefined
    ? maxPrograms : C(I(o.maxBatches), 1, maxPrograms);
  const depthTest = o.depthTest === undefined ? true : B(o.depthTest);
  const depthWrite = o.depthWrite === undefined ? true : B(o.depthWrite);
  return {
    maxDrawCalls,
    maxPrograms,
    maxBatches,
    maxInstances,
    depthTest,
    depthWrite,
    blend: blendName(o.blend),
    reducedMotion: o.reducedMotion === undefined ? false : B(o.reducedMotion),
    tier: tier.quality,
  };
}

function blendName(value) {
  const blend = value === undefined ? 'opaque' : S(value);
  if (!BLENDS.includes(blend)) T('blend');
  return blend;
}

// FNV-1a over the UTF-16 units: the same source, the same 32-bit key on every host, and no
// crypto import for a cache that only needs to agree with itself.
function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

// Defines are sorted, so two materials that list the same flags in another order share the
// program they would have compiled to anyway.
function definesText(value) {
  const defines = O(value);
  const parts = [];
  for (const key of Object.keys(defines).sort()) {
    const v = defines[key];
    const text = typeof v === 'boolean' || typeof v === 'string' ? String(v)
      : typeof v === 'number' && Number.isFinite(v) ? String(v) : T('define');
    parts.push(`${key}=${text}`);
  }
  return parts.join(';');
}

export function programKey(program) {
  const p = O(program);
  const source = S(p.source);
  const defines = p.defines === undefined ? '' : definesText(p.defines);
  return `pk:${source.length}:${hash(source)}:${hash(defines)}:${blendName(p.blend)}`;
}

export function materialDedupe(materials) {
  const rows = A(materials);
  const kept = new Map();
  const out = [];
  for (const row of rows) {
    const r = O(row);
    const name = S(r.name);
    const key = programKey(r);
    const blend = blendName(r.blend);
    if (kept.has(key)) {
      kept.get(key).duplicates += 1;
      continue;
    }
    const record = { ...r, name, key, blend, duplicates: 0 };
    kept.set(key, record);
    out.push(record);
  }
  return { rows: out, folded: out.reduce((n, row) => n + row.duplicates, 0), count: out.length };
}

function staticBatch(list, settings) {
  const materials = [];
  let total = 0;
  for (const item of list) {
    const row = O(item);
    materials.push(S(row.name));
    total += row.instances === undefined ? 1 : I(row.instances);
  }
  const instances = Math.min(total, settings.maxInstances);
  return {
    tier: settings.tier,
    static: true,
    batches: [{
      key: 'static',
      blend: settings.blend,
      static: true,
      materials: [...new Set(materials)],
      draws: list.length,
      instances,
      capacity: settings.maxInstances,
      overflow: total - instances,
    }],
    draws: list.length,
    instances,
    overflow: total - instances,
    dropped: 0,
    programs: 1,
    withinBudget: total <= settings.maxInstances,
  };
}

export function drawQueue(items, options = {}) {
  const list = A(items);
  const settings = pipelineSettings(options);
  // Reduced motion renders the queue in one static batch: the ordering the batches would
  // have encoded is time, and there is no time left to encode.
  if (settings.reducedMotion) return staticBatch(list, settings);

  const batches = [];
  const byKey = new Map();
  const total = { draws: 0, instances: 0, overflow: 0, dropped: 0 };
  for (const item of list) {
    const row = O(item);
    const name = S(row.name);
    const key = programKey(row);
    const count = row.instances === undefined ? 1 : I(row.instances);
    if (total.draws >= settings.maxDrawCalls) {
      total.dropped += 1;
      continue;
    }
    let batch = byKey.get(key);
    if (batch === undefined) {
      if (batches.length >= settings.maxBatches) {
        total.dropped += 1;
        continue;
      }
      batch = {
        key,
        blend: blendName(row.blend),
        materials: [],
        draws: 0,
        instances: 0,
        capacity: settings.maxInstances,
        overflow: 0,
      };
      byKey.set(key, batch);
      batches.push(batch);
    }
    batch.draws += 1;
    total.draws += 1;
    if (!batch.materials.includes(name)) batch.materials.push(name);
    const used = Math.min(batch.capacity - batch.instances, count);
    batch.instances += used;
    batch.overflow += count - used;
    total.instances += used;
    total.overflow += count - used;
  }
  return {
    tier: settings.tier,
    static: false,
    batches,
    draws: total.draws,
    instances: total.instances,
    overflow: total.overflow,
    dropped: total.dropped,
    programs: batches.length,
    withinBudget: total.dropped === 0 && total.overflow === 0,
  };
}

export function createPipeline(options = {}) {
  const o = O(options);
  const raw = o.settings === undefined ? {} : O(o.settings);
  let tier = o.tier === undefined ? 'high' : o.tier;
  let settings = pipelineSettings({ ...raw, ...o, tier });
  const programs = new Map();
  const materials = new Map();
  let pending = [];
  let batches = [];
  let stats = { draws: 0, instances: 0, overflow: 0, dropped: 0 };
  let folded = 0;
  let disposed = false;

  const trim = () => {
    while (programs.size > settings.maxPrograms) programs.delete(programs.keys().next().value);
  };
  const register = (spec) => {
    const p = O(spec);
    const key = programKey(p);
    const found = programs.get(key);
    if (found !== undefined) {
      found.uses += 1;
      programs.delete(key);
      programs.set(key, found);
      return found;
    }
    const record = {
      key,
      blend: blendName(p.blend),
      source: S(p.source),
      defines: { ...(p.defines === undefined ? {} : O(p.defines)) },
      uses: 1,
    };
    programs.set(key, record);
    trim();
    return record;
  };
  const copyBatches = () => batches.map((batch) => ({ ...batch, materials: [...batch.materials] }));
  const snapshot = () => ({
    state: disposed ? 'disposed' : 'active',
    tier: resolvePipelineTier(tier),
    settings: { ...settings },
    programs: programs.size,
    materials: materials.size,
    pending: pending.length,
    batches: copyBatches(),
    draws: stats.draws,
    instances: stats.instances,
    overflow: stats.overflow,
    dropped: stats.dropped,
    folded,
    static: settings.reducedMotion,
  });

  return {
    program(spec) {
      const p = O(spec);
      if (disposed) return snapshot();
      const { key, blend, source, defines, uses } = register(p);
      return { key, blend, source, defines: { ...defines }, uses };
    },
    material(name, spec) {
      const id = S(name);
      if (disposed) return snapshot();
      const record = register(O(spec));
      const found = materials.get(id);
      if (found !== undefined) {
        if (found.key !== record.key) T('material');
        folded += 1;
        return { name: id, key: record.key, blend: record.blend, duplicate: true };
      }
      materials.set(id, {
        name: id,
        key: record.key,
        blend: record.blend,
        source: record.source,
        defines: { ...record.defines },
      });
      return { name: id, key: record.key, blend: record.blend, duplicate: false };
    },
    enqueue(name, instances = 1) {
      const id = S(name);
      const count = I(instances);
      if (disposed) return snapshot();
      if (!materials.has(id)) T('name');
      pending.push({ name: id, instances: count });
      return snapshot();
    },
    flush() {
      if (disposed) return [];
      const items = pending.map((row) => ({
        ...materials.get(row.name),
        defines: { ...materials.get(row.name).defines },
        instances: row.instances,
      }));
      const result = drawQueue(items, settings);
      batches = result.batches;
      stats = {
        draws: result.draws,
        instances: result.instances,
        overflow: result.overflow,
        dropped: result.dropped,
      };
      pending = [];
      return copyBatches();
    },
    batches() {
      return copyBatches();
    },
    setTier(next) {
      if (typeof next !== 'string'
        && (next === null || typeof next !== 'object' || Array.isArray(next))) T('tier');
      if (disposed) return snapshot();
      tier = next;
      const ceiling = resolvePipelineTier(tier);
      // A tier switch caps each budget at the new ceiling, so a raise never restores a
      // budget the lower tier refused.
      settings = pipelineSettings({
        ...settings,
        maxDrawCalls: Math.min(settings.maxDrawCalls, ceiling.maxDrawCalls),
        maxPrograms: Math.min(settings.maxPrograms, ceiling.maxPrograms),
        maxBatches: Math.min(settings.maxBatches, ceiling.maxPrograms),
        maxInstances: Math.min(settings.maxInstances, ceiling.maxInstances),
        tier,
      });
      trim();
      return snapshot();
    },
    setSettings(next) {
      const patch = O(next);
      if (disposed) return snapshot();
      settings = pipelineSettings({ ...settings, ...patch, tier });
      trim();
      return snapshot();
    },
    snapshot,
    dispose() {
      if (disposed) return snapshot();
      disposed = true;
      programs.clear();
      materials.clear();
      pending = [];
      batches = [];
      stats = { draws: 0, instances: 0, overflow: 0, dropped: 0 };
      return snapshot();
    },
  };
}

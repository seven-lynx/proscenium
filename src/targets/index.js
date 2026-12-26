// Opt-in transient render targets for phase 276: tier memory and resolution budgets, a
// validated pool descriptor carrying name, size, format, mip levels and bytes, a halving
// bloom mip chain down to one pixel, and a transient pool with acquire, release, size
// reuse, a dispose ledger, snapshot, tier and settings switching and idempotent dispose.
// Descriptors are plain numbers and strings measured in bytes, so the same budgets apply
// to WebGLRenderTarget, a half-float bloom target or a depth buffer without importing
// three; the test injects its own sizes. A released target keeps its allocation on the
// free list for a same-size acquire and only counts as disposed when the pool disposes
// it or the budget evicts it. Pure data only: no three import and no DOM access.

const T = (m) => { throw new TypeError(m); };
const O = (v) => { if (v === null || typeof v !== 'object' || Array.isArray(v)) T('object'); return v; };
const N = (v) => { if (typeof v !== 'number' || !Number.isFinite(v)) T('number'); return v; };
const B = (v) => { if (typeof v !== 'boolean') T('boolean'); return v; };
const S = (v) => { if (typeof v !== 'string' || v.trim() === '') T('string'); return v; };
const I = (v) => { if (!Number.isInteger(v) || v < 1) T('integer'); return v; };
const I0 = (v) => { if (!Number.isInteger(v) || v < 0) T('integer'); return v; };
const C = (v, a, b) => Math.min(b, Math.max(a, v));

const KIB = 1024;
const MIB = KIB * KIB;
const MEMORY_MIN = 64 * KIB;
const RESOLUTION_MIN = 16;

const BYTES_PER_PIXEL = {
  rgba8: 4,
  rgba16f: 8,
  depth24: 4,
  depth32f: 4,
};

const TIERS = {
  high: {
    memoryBytes: 64 * MIB,
    maxResolution: 2048,
    maxTargets: 16,
    maxMipLevels: 12,
    maxSamples: 4,
    formats: ['rgba8', 'rgba16f', 'depth24', 'depth32f'],
  },
  medium: {
    memoryBytes: 32 * MIB,
    maxResolution: 1024,
    maxTargets: 8,
    maxMipLevels: 10,
    maxSamples: 2,
    formats: ['rgba8', 'rgba16f', 'depth24'],
  },
  low: {
    memoryBytes: 16 * MIB,
    maxResolution: 512,
    maxTargets: 4,
    maxMipLevels: 8,
    maxSamples: 1,
    formats: ['rgba8', 'depth24'],
  },
};

export function resolveTargetsTier(tier = 'high') {
  const v = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  const quality = v === 'medium' || v === 'low' ? v
    : ['static', 'paused', 'unavailable'].includes(v) ? 'low' : 'high';
  const budget = TIERS[quality];
  return {
    quality,
    memoryBytes: budget.memoryBytes,
    maxResolution: budget.maxResolution,
    maxTargets: budget.maxTargets,
    maxMipLevels: budget.maxMipLevels,
    maxSamples: budget.maxSamples,
  };
}

export function targetsSettings(options = {}) {
  const o = O(options);
  const budget = resolveTargetsTier(o.tier === undefined ? 'high' : o.tier);
  const cap = TIERS[budget.quality];
  const num = (k, d, a, b) => (o[k] === undefined ? d : C(N(o[k]), a, b));
  const memoryBytes = num('memoryBytes', cap.memoryBytes, MEMORY_MIN, cap.memoryBytes);
  const maxResolution = num('maxResolution', cap.maxResolution, RESOLUTION_MIN, cap.maxResolution);
  const maxTargets = C(o.maxTargets === undefined ? cap.maxTargets : I0(o.maxTargets), 1, cap.maxTargets);
  const mipLevels = C(o.mipLevels === undefined ? cap.maxMipLevels : I0(o.mipLevels), 1, cap.maxMipLevels);
  const samples = C(o.samples === undefined ? 1 : I0(o.samples), 1, cap.maxSamples);
  const format = o.format === undefined ? 'rgba8' : S(o.format);
  if (!Object.hasOwn(BYTES_PER_PIXEL, format)) T('format');
  const reducedMotion = o.reducedMotion === undefined ? false : B(o.reducedMotion);
  return {
    memoryBytes,
    maxResolution,
    maxTargets,
    mipLevels,
    samples,
    format: cap.formats.includes(format) ? format : 'rgba8',
    reducedMotion,
    tier: budget.quality,
  };
}

// A mipped target pays for every halved level down to one pixel in each axis, which is
// exactly the chain mipChain reports for a bloom pyramid.
function levelBytes(width, height, mips, format, samples) {
  const bpp = BYTES_PER_PIXEL[format] * samples;
  let total = 0;
  for (let i = 0; i < mips; i += 1) {
    total += Math.max(1, width >> i) * Math.max(1, height >> i) * bpp;
  }
  return total;
}

function descriptorFrom(spec, settings) {
  const s = O(spec);
  const name = S(s.name);
  const width = C(I(s.width), 1, settings.maxResolution);
  const height = C(I(s.height), 1, settings.maxResolution);
  const rawFormat = s.format === undefined ? settings.format : S(s.format);
  if (!Object.hasOwn(BYTES_PER_PIXEL, rawFormat)) T('format');
  const format = TIERS[settings.tier].formats.includes(rawFormat) ? rawFormat : settings.format;
  const mips = C(s.mips === undefined ? 1 : I(s.mips), 1, settings.mipLevels);
  return { name, width, height, format, mips, bytes: levelBytes(width, height, mips, format, settings.samples) };
}

export function targetDescriptor(specs, settings = {}) {
  const set = targetsSettings(settings);
  const single = (spec) => {
    const descriptor = descriptorFrom(spec, set);
    if (descriptor.bytes > set.memoryBytes) throw new RangeError('memory');
    return descriptor;
  };
  if (!Array.isArray(specs)) return single(specs);
  if (specs.length === 0) T('descriptors');
  const descriptors = [];
  const dropped = [];
  const seen = new Set();
  let bytes = 0;
  for (const spec of specs) {
    const descriptor = descriptorFrom(spec, set);
    if (seen.has(descriptor.name)) T('name');
    seen.add(descriptor.name);
    if (bytes + descriptor.bytes > set.memoryBytes) {
      dropped.push(descriptor.name);
      continue;
    }
    bytes += descriptor.bytes;
    descriptors.push(descriptor);
  }
  return { descriptors, bytes, dropped, withinBudget: dropped.length === 0 };
}

export function mipChain(base, settings = {}) {
  const set = targetsSettings(settings);
  const spec = typeof base === 'number' ? { width: base, height: base } : O(base);
  const width = C(I(spec.width), 1, set.maxResolution);
  const height = C(I(spec.height), 1, set.maxResolution);
  const bpp = BYTES_PER_PIXEL[set.format] * set.samples;
  const levels = [];
  let bytes = 0;
  let truncated = false;
  let w = width;
  let h = height;
  for (let level = 0; ; level += 1) {
    const levelSize = w * h * bpp;
    if (level === 0 && levelSize > set.memoryBytes) throw new RangeError('memory');
    if (bytes + levelSize > set.memoryBytes) {
      truncated = true;
      break;
    }
    levels.push({ level, width: w, height: h, bytes: levelSize });
    bytes += levelSize;
    if (w === 1 && h === 1) break;
    w = Math.max(1, Math.floor(w / 2));
    h = Math.max(1, Math.floor(h / 2));
  }
  return { levels, bytes, count: levels.length, format: set.format, samples: set.samples, truncated };
}

const sizeKey = (target) => `${target.width}x${target.height}:${target.format}:${target.mips}`;

export function createTargetPool(options = {}) {
  const o = O(options);
  let tier = o.tier === undefined ? 'high' : o.tier;
  const initial = o.settings === undefined ? {} : O(o.settings);
  let settings = targetsSettings({ ...initial, ...o, tier });
  const active = new Map();
  const free = new Map();
  const ledger = { created: 0, reused: 0, resized: 0, released: 0, disposed: 0 };
  let disposed = false;

  const allocated = () => [...active.values(), ...[...free.values()].flat()];
  const bytesNow = () => allocated().reduce((sum, item) => sum + item.bytes, 0);

  const snapshot = () => {
    const targets = [...active.values()].map((item) => ({ ...item }));
    const released = [...free.values()].flat().map((item) => ({ ...item }));
    return {
      state: disposed ? 'disposed' : 'active',
      tier: resolveTargetsTier(tier),
      settings: { ...settings },
      static: settings.reducedMotion,
      active: targets.length,
      free: released.length,
      bytes: bytesNow(),
      targets,
      released,
      ledger: { ...ledger, live: ledger.created - ledger.disposed },
    };
  };

  // Free entries are the only ones a budget change may destroy: a live target keeps its
  // allocation until its owner releases it, and reduced motion never resizes one.
  const trimFree = () => {
    for (const [key, list] of [...free]) {
      const keep = [];
      for (const item of list) {
        const oversized = item.width > settings.maxResolution || item.height > settings.maxResolution;
        const overMips = item.mips > settings.mipLevels;
        const format = TIERS[settings.tier].formats.includes(item.format);
        if (oversized || overMips || !format) {
          ledger.disposed += 1;
          continue;
        }
        keep.push(item);
      }
      if (keep.length === 0) free.delete(key);
      else free.set(key, keep);
    }
    while (bytesNow() > settings.memoryBytes) {
      const head = free.keys().next();
      if (head.done) break;
      const list = free.get(head.value);
      list.shift();
      ledger.disposed += 1;
      if (list.length === 0) free.delete(head.value);
    }
  };

  const evict = (extra) => {
    while (bytesNow() + extra > settings.memoryBytes) {
      const head = free.keys().next();
      if (head.done) break;
      const list = free.get(head.value);
      list.shift();
      ledger.disposed += 1;
      if (list.length === 0) free.delete(head.value);
    }
  };

  return {
    acquire(name, spec) {
      const key = S(name);
      const raw = spec === undefined ? {} : O(spec);
      if (disposed) return snapshot();
      let wanted = targetDescriptor({ ...raw, name: key }, settings);
      if (settings.reducedMotion && active.size > 0) {
        const plan = active.values().next().value;
        wanted = targetDescriptor({
          name: key, width: plan.width, height: plan.height, format: plan.format, mips: plan.mips,
        }, settings);
      }

      const existing = active.get(key);
      if (existing) {
        if (settings.reducedMotion || sizeKey(existing) === sizeKey(wanted)) return snapshot();
        evict(wanted.bytes - existing.bytes);
        if (bytesNow() - existing.bytes + wanted.bytes > settings.memoryBytes) {
          throw new RangeError('memory');
        }
        ledger.disposed += 1;
        ledger.created += 1;
        ledger.resized += 1;
        active.set(key, wanted);
        return snapshot();
      }

      if (active.size + 1 > settings.maxTargets) throw new RangeError('targets');
      const key2 = sizeKey(wanted);
      const list = free.get(key2);
      if (list && list.length > 0) {
        const item = list.pop();
        if (list.length === 0) free.delete(key2);
        ledger.reused += 1;
        active.set(key, { ...wanted, bytes: item.bytes });
        return snapshot();
      }
      if (bytesNow() + wanted.bytes > settings.memoryBytes) evict(wanted.bytes);
      if (bytesNow() + wanted.bytes > settings.memoryBytes) throw new RangeError('memory');
      ledger.created += 1;
      active.set(key, wanted);
      return snapshot();
    },
    release(name) {
      const key = S(name);
      if (disposed) return snapshot();
      const target = active.get(key);
      if (!target) T('id');
      active.delete(key);
      const key2 = sizeKey(target);
      if (!free.has(key2)) free.set(key2, []);
      free.get(key2).push(target);
      ledger.released += 1;
      return snapshot();
    },
    setTier(next) {
      if (typeof next !== 'string'
        && (next === null || typeof next !== 'object' || Array.isArray(next))) T('tier');
      if (disposed) return snapshot();
      tier = next;
      // A tier switch restores that tier's budgets and keeps the pool knobs as they are.
      settings = targetsSettings({ ...settings, tier });
      trimFree();
      return snapshot();
    },
    setSettings(next) {
      const patch = O(next);
      if (disposed) return snapshot();
      settings = targetsSettings({ ...settings, ...patch, tier });
      trimFree();
      return snapshot();
    },
    snapshot,
    dispose() {
      if (disposed) return snapshot();
      ledger.disposed += active.size + [...free.values()].reduce((n, list) => n + list.length, 0);
      active.clear();
      free.clear();
      disposed = true;
      return snapshot();
    },
  };
}

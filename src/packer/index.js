// Opt-in build-time texture atlas packing and content-hash asset manifest:
// shelf-packed atlas descriptors with padding, bleed, power-of-two pages and
// optional rotation, deterministic content-hash manifest rows, orphan and
// unlisted-asset audit, tier page, asset and byte budgets and a reduced-motion
// static manifest. Build-time only: no three import and no DOM access.

const T = (m) => { throw new TypeError(m); };
const O = (v) => { if (v === null || typeof v !== 'object' || Array.isArray(v)) T('object'); return v; };
const N = (v) => { if (typeof v !== 'number' || !Number.isFinite(v)) T('number'); return v; };
const B = (v) => { if (typeof v !== 'boolean') T('boolean'); return v; };
const S = (v) => { if (typeof v !== 'string' || v.trim() === '') T('string'); return v; };
const I = (v) => { if (!Number.isInteger(v) || v < 1) T('integer'); return v; };
const C = (v, a, b) => Math.min(b, Math.max(a, v));
const H = (v) => {
  const s = S(v);
  if (!/^[0-9a-fA-F]{4,64}$/.test(s)) T('hash');
  return s.toLowerCase();
};

const TIERS = {
  high: { maxPages: 4, maxPageSize: 4096, maxAssets: 128, maxAtlasBytes: 16 * 1024 * 1024 },
  medium: { maxPages: 2, maxPageSize: 2048, maxAssets: 64, maxAtlasBytes: 8 * 1024 * 1024 },
  low: { maxPages: 1, maxPageSize: 1024, maxAssets: 32, maxAtlasBytes: 2 * 1024 * 1024 },
};

export function resolvePackerTier(tier = 'high') {
  const v = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  const quality = v === 'medium' || v === 'low' ? v
    : ['static', 'paused', 'unavailable'].includes(v) ? 'low' : 'high';
  return { quality, ...TIERS[quality] };
}

function nextPow2(n) {
  return n <= 1 ? 1 : 2 ** Math.ceil(Math.log2(n));
}

export function packerSettings(options = {}) {
  const o = O(options);
  const budget = resolvePackerTier(o.tier === undefined ? 'high' : o.tier);
  const bool = (k, d) => (o[k] === undefined ? d : B(o[k]));
  const num = (k, d, a, b) => (o[k] === undefined ? d : C(N(o[k]), a, b));
  return {
    padding: Math.round(num('padding', 2, 0, 16)),
    bleed: Math.round(num('bleed', 1, 0, 8)),
    powerOfTwo: bool('powerOfTwo', true),
    rotate: bool('rotate', false),
    maxPageSize: Math.round(num('maxPageSize', budget.maxPageSize, 64, budget.maxPageSize)),
    maxPages: Math.round(num('maxPages', budget.maxPages, 1, budget.maxPages)),
    maxAssets: Math.round(num('maxAssets', budget.maxAssets, 1, budget.maxAssets)),
    maxAtlasBytes: Math.round(num('maxAtlasBytes', budget.maxAtlasBytes, 1024, budget.maxAtlasBytes)),
    reducedMotion: bool('reducedMotion', false),
    tier: budget.quality,
  };
}

function itemOf(raw) {
  const e = O(raw);
  const id = S(e.id);
  const data = e.data === undefined ? undefined
    : typeof e.data === 'string' || e.data instanceof Uint8Array ? e.data : T('data');
  return {
    id,
    width: I(e.width),
    height: I(e.height),
    path: e.path === undefined ? id : S(e.path),
    data,
    hash: e.hash === undefined ? undefined : H(e.hash),
    bytes: e.bytes === undefined ? undefined : Math.round(C(Math.max(0, N(e.bytes)), 0, 1e12)),
  };
}

function byteLengthOf(data) {
  if (data === undefined) return 0;
  return typeof data === 'string' ? new TextEncoder().encode(data).length : data.byteLength;
}

export function contentHash(data) {
  let bytes;
  if (typeof data === 'string') bytes = new TextEncoder().encode(data);
  else if (data instanceof Uint8Array) bytes = data;
  else T('data');
  let hash = 0x811c9dc5;
  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= bytes[i];
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function checkedItems(items) {
  if (!Array.isArray(items)) T('items');
  const all = items.map(itemOf);
  const seen = new Set();
  for (const item of all) {
    if (seen.has(item.id)) T('duplicate id');
    seen.add(item.id);
  }
  return all;
}

export function packAtlas(items, options = {}) {
  const s = packerSettings(options);
  const all = checkedItems(items);
  const overflow = Math.max(0, all.length - s.maxAssets);
  const ordered = [...all].sort((a, b) => (b.width * b.height - a.width * a.height)
    || (b.height - a.height) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const kept = ordered.slice(0, s.maxAssets);
  const limit = s.powerOfTwo
    ? Math.max(16, 2 ** Math.floor(Math.log2(s.maxPageSize))) : s.maxPageSize;
  const pages = [];
  const unplaced = [];
  let page = null;

  const newPage = () => {
    page = { width: limit, height: 0, placements: [], usedH: 0, x: 0, rowY: 0, rowH: 0 };
    pages.push(page);
  };

  for (const item of kept) {
    let w = item.width;
    let h = item.height;
    const rotated = s.rotate && h > w;
    if (rotated) { w = item.height; h = item.width; }
    const slotW = w + 2 * s.bleed + s.padding;
    const slotH = h + 2 * s.bleed + s.padding;
    if (slotW > limit || slotH > limit) {
      unplaced.push({ id: item.id, reason: 'oversize' });
      continue;
    }
    if (page === null) newPage();
    if (page.x + slotW > limit && page.x > 0) {
      page.rowY += page.rowH;
      page.x = 0;
      page.rowH = 0;
    }
    if (page.rowY + slotH > limit) {
      if (pages.length >= s.maxPages) {
        unplaced.push({ id: item.id, reason: 'pages' });
        continue;
      }
      newPage();
    }
    page.placements.push({
      id: item.id, x: page.x + s.bleed, y: page.rowY + s.bleed, w, h, rotated,
    });
    page.x += slotW;
    page.rowH = Math.max(page.rowH, slotH);
    page.usedH = Math.max(page.usedH, page.rowY + slotH);
  }

  const finished = pages.map((p, index) => {
    const height = s.powerOfTwo ? nextPow2(p.usedH) : p.usedH;
    return { index, width: p.width, height, bytes: p.width * height * 4, placements: p.placements };
  });
  const bytes = finished.reduce((sum, p) => sum + p.bytes, 0);
  const withinByteBudget = bytes <= s.maxAtlasBytes;
  return {
    pages: finished,
    pagesUsed: finished.length,
    placed: kept.length - unplaced.length,
    unplaced,
    overflow,
    bytes,
    maxBytes: s.maxAtlasBytes,
    withinByteBudget,
    allowed: withinByteBudget && unplaced.length === 0,
    static: s.reducedMotion,
    tier: s.tier,
  };
}

export function packerManifest(items, options = {}) {
  const s = packerSettings(options);
  const all = checkedItems(items);
  const packed = packAtlas(items, options);
  const placed = new Map();
  const reasons = new Map();
  for (const page of packed.pages) {
    for (const p of page.placements) {
      placed.set(p.id, {
        page: page.index, x: p.x, y: p.y, w: p.w, h: p.h, rotated: p.rotated,
      });
    }
  }
  for (const entry of packed.unplaced) reasons.set(entry.id, entry.reason);
  const rows = all
    .filter((item) => placed.has(item.id) || reasons.has(item.id))
    .map((item) => {
      const bytes = item.bytes === undefined ? byteLengthOf(item.data) : item.bytes;
      const hash = (item.hash ?? contentHash(item.data
        ?? `${item.id}\0${item.path}\0${item.width}x${item.height}\0${bytes}`)).slice(0, 8);
      const atlas = placed.get(item.id) ?? null;
      return {
        id: item.id, path: item.path, hash, bytes, width: item.width, height: item.height,
        placed: atlas !== null, atlas, ...(reasons.has(item.id) ? { reason: reasons.get(item.id) } : {}),
      };
    })
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return {
    rows,
    placed: rows.filter((row) => row.placed).length,
    unplaced: packed.unplaced,
    overflow: packed.overflow,
    pages: packed.pages.map((p) => ({ index: p.index, width: p.width, height: p.height, bytes: p.bytes })),
    bytes: rows.reduce((sum, row) => sum + row.bytes, 0),
    maxBytes: packed.maxBytes,
    withinByteBudget: packed.withinByteBudget,
    static: s.reducedMotion,
    tier: s.tier,
  };
}

export function packerAudit(manifest, used = [], options = {}) {
  if (!Array.isArray(used)) T('used');
  const raw = Array.isArray(manifest) ? manifest : O(manifest).rows;
  if (!Array.isArray(raw)) T('manifest');
  const s = packerSettings(options);
  const rows = raw.map((entry) => {
    const r = O(entry);
    return {
      path: S(r.path), hash: H(r.hash),
      bytes: Math.max(0, N(r.bytes === undefined ? 0 : r.bytes)), placed: r.placed !== false,
    };
  });
  const paths = new Set(rows.map((row) => row.path));
  const usedSet = new Set(used.map((value) => S(value)));
  const orphans = rows.filter((row) => !usedSet.has(row.path)).map((row) => row.path);
  const unlisted = [...usedSet].filter((path) => !paths.has(path));
  const unplaced = rows.filter((row) => !row.placed).map((row) => row.path);
  const bytes = rows.reduce((sum, row) => sum + row.bytes, 0);
  const withinByteBudget = bytes <= s.maxAtlasBytes;
  const violations = [
    ...orphans.map((path) => ({ path, reason: 'orphan' })),
    ...unlisted.map((path) => ({ path, reason: 'unlisted' })),
    ...unplaced.map((path) => ({ path, reason: 'unplaced' })),
    ...(withinByteBudget ? [] : [{ path: '*', reason: 'budget' }]),
  ];
  return {
    orphans, unlisted, unplaced, bytes, maxBytes: s.maxAtlasBytes, withinByteBudget,
    violations, allowed: violations.length === 0, static: s.reducedMotion, tier: s.tier,
  };
}

export function createPacker(options = {}) {
  const o = O(options);
  const raw = o.settings === undefined ? {} : O(o.settings);
  let tier = o.tier === undefined ? 'high' : o.tier;
  let settings = packerSettings({ ...raw, ...o, tier });
  let entries = [];
  let lastPack = null;
  let lastManifest = null;
  let disposed = false;

  const snapshot = () => ({
    state: disposed ? 'disposed' : 'active',
    tier: resolvePackerTier(tier),
    settings: { ...settings },
    count: entries.length,
    pack: lastPack,
    manifest: lastManifest,
    static: settings.reducedMotion,
  });

  return {
    add(item) {
      if (disposed) return snapshot();
      entries.push(itemOf(item));
      if (entries.length > settings.maxAssets) entries = entries.slice(0, settings.maxAssets);
      lastPack = null;
      lastManifest = null;
      return snapshot();
    },
    pack() {
      lastPack = packAtlas(entries, settings);
      return lastPack;
    },
    manifest() {
      lastManifest = packerManifest(entries, settings);
      return lastManifest;
    },
    audit(usedPaths = []) {
      if (!Array.isArray(usedPaths)) T('used');
      if (lastManifest === null) lastManifest = packerManifest(entries, settings);
      return packerAudit(lastManifest, usedPaths.map((value) => S(value)), settings);
    },
    setTier(next) {
      if (disposed) return snapshot();
      tier = next;
      settings = packerSettings({ ...settings, tier });
      lastPack = null;
      lastManifest = null;
      return snapshot();
    },
    setSettings(next) {
      if (disposed) return snapshot();
      settings = packerSettings({ ...settings, ...O(next), tier });
      lastPack = null;
      lastManifest = null;
      return snapshot();
    },
    snapshot,
    dispose() {
      if (disposed) return snapshot();
      disposed = true;
      entries = [];
      lastPack = null;
      lastManifest = null;
      return snapshot();
    },
  };
}

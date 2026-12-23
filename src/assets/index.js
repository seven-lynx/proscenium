// Opt-in assets module: named resource registry with tier variants, progress, abort and
// disposal. Codecs stay caller-supplied; this file imports neither three nor addon loaders.

const RANK = { low: 0, medium: 1, high: 2 };
const ORDER = ['low', 'medium', 'high'];

function qualityOf(tier) {
  const value = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  if (RANK[value] !== undefined) return value;
  if (value === 'static' || value === 'paused' || value === 'unavailable') return 'low';
  return 'high';
}

function variantUrl(entry, quality) {
  if (!entry) return null;
  if (entry.url != null) return entry.url;
  const variants = entry.variants ?? {};
  const start = RANK[quality];
  for (let i = start; i >= 0; i -= 1) {
    if (variants[ORDER[i]] != null) return variants[ORDER[i]];
  }
  for (let i = start + 1; i < ORDER.length; i += 1) {
    if (variants[ORDER[i]] != null) return variants[ORDER[i]];
  }
  return null;
}

/** Create a resource registry bound to a caller-supplied async loader. */
export function createAssetRegistry({ loader, tier = 'high', signal } = {}) {
  const specs = new Map();
  const handles = new Map();
  const failed = new Set();
  const seen = new Set();
  const inflight = new Map();
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener?.('abort', onExternalAbort, { once: true });
  let quality = qualityOf(tier);
  let disposed = false;

  const callDispose = (handle) => {
    try {
      handle?.dispose?.();
    } catch {
      // A handle that fails to dispose must not break the stage.
    }
  };

  const load = (key, entry) => {
    if (disposed || key == null) return Promise.resolve(null);
    const id = String(key);
    if (inflight.has(id)) return inflight.get(id);
    const previous = handles.get(id);
    if (previous !== undefined) {
      handles.delete(id);
      callDispose(previous);
    }
    specs.set(id, entry);
    seen.add(id);
    const abortSignal = controller.signal;
    let finished = false;
    let cleanup = () => {};
    const promise = new Promise((resolve) => {
      const done = (value) => {
        if (finished) return;
        finished = true;
        cleanup();
        inflight.delete(id);
        resolve(value);
      };
      const onAbort = () => done(null);
      if (abortSignal.aborted) {
        done(null);
        return;
      }
      abortSignal.addEventListener('abort', onAbort, { once: true });
      cleanup = () => abortSignal.removeEventListener('abort', onAbort);

      const url = variantUrl(entry, quality);
      if (url == null || typeof loader !== 'function') {
        failed.add(id);
        done(null);
        return;
      }
      const cancelled = () => abortSignal.aborted || disposed || finished;
      Promise.resolve()
        .then(() => loader(url, { key: id, signal: abortSignal, tier: quality, entry }))
        .then(async (raw) => {
          if (cancelled()) {
            callDispose(raw);
            done(null);
            return;
          }
          const handle = typeof entry?.parse === 'function'
            ? await entry.parse(raw, { key: id, url, tier: quality, signal: abortSignal })
            : raw;
          if (cancelled()) {
            callDispose(handle);
            done(null);
            return;
          }
          const old = handles.get(id);
          if (old !== undefined && old !== handle) callDispose(old);
          handles.set(id, handle);
          failed.delete(id);
          done(handle);
        })
        .catch((error) => {
          if (cancelled() || error?.name === 'AbortError') {
            done(null);
            return;
          }
          failed.add(id);
          done(null);
        });
    });
    if (!finished) inflight.set(id, promise);
    return promise;
  };

  const loadAll = (entries) => {
    const pairs = Array.isArray(entries)
      ? entries.map((item) => (Array.isArray(item) ? item : [item?.key, item]))
      : entries instanceof Map
        ? [...entries]
        : entries && typeof entries === 'object' ? Object.entries(entries) : [];
    const results = {};
    return Promise.all(pairs.map(([key, entry]) => load(key, entry).then((handle) => {
      results[key] = handle;
      return handle;
    }))).then(() => results);
  };

  const progress = () => ({
    loaded: handles.size,
    failed: failed.size,
    total: seen.size,
    pending: inflight.size,
  });

  const evict = (key) => {
    const id = String(key);
    const handle = handles.get(id);
    specs.delete(id);
    failed.delete(id);
    if (handle === undefined) return false;
    handles.delete(id);
    callDispose(handle);
    return true;
  };

  const release = () => {
    if (disposed) return;
    for (const handle of handles.values()) callDispose(handle);
    handles.clear();
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    controller.abort();
    signal?.removeEventListener?.('abort', onExternalAbort);
    for (const handle of handles.values()) callDispose(handle);
    handles.clear();
    specs.clear();
    failed.clear();
    inflight.clear();
    seen.clear();
  };

  const reload = () => {
    if (disposed) return Promise.resolve({});
    for (const handle of handles.values()) callDispose(handle);
    handles.clear();
    failed.clear();
    return loadAll(new Map(specs));
  };

  const setTier = (next) => {
    quality = qualityOf(next);
    return quality;
  };

  return {
    load,
    loadAll,
    progress,
    evict,
    dispose,
    keys: () => [...handles.keys()],
    release,
    reload,
    setTier,
  };
}

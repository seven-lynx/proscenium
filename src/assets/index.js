// Opt-in assets module: named resource registry with tier variants, progress, abort,
// timeout, retry and disposal. Codecs stay caller-supplied; this file imports neither three
// nor addon loaders.

export {
  createLoaderAdapter,
  prepareDracoLoader,
  prepareGLTFLoader,
  prepareKTX2Loader,
} from './adapters.js';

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

const nonNegative = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : fallback;
};

/** Create a resource registry bound to a caller-supplied async loader. */
export function createAssetRegistry({
  loader,
  tier = 'high',
  signal,
  timeout = 0,
  retries = 0,
  onProgress,
} = {}) {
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
  const defaultTimeout = nonNegative(timeout, 0);
  const defaultRetries = Math.floor(nonNegative(retries, 0));

  const callDispose = (handle) => {
    try {
      handle?.dispose?.();
    } catch {
      // A handle that fails to dispose must not break the stage.
    }
  };

  const snapshot = () => ({
    loaded: handles.size,
    failed: failed.size,
    total: seen.size,
    pending: inflight.size,
  });

  const notify = (phase, id, extra = {}) => {
    if (typeof onProgress !== 'function') return;
    try {
      onProgress({ key: id, phase, ...snapshot(), ...extra });
    } catch {
      // A progress observer that throws must not break the load.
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
    const url = variantUrl(entry, quality);
    const timeoutMs = nonNegative(entry?.timeout, defaultTimeout);
    const retryLimit = Math.floor(nonNegative(entry?.retries, defaultRetries));
    if (url == null || typeof loader !== 'function') {
      failed.add(id);
      notify('failed', id, { url, reason: 'no-loader-or-url' });
      return Promise.resolve(null);
    }
    let finished = false;
    const promise = new Promise((resolve) => {
      const done = (value, phase, extra) => {
        if (finished) return;
        finished = true;
        inflight.delete(id);
        if (phase) notify(phase, id, { url, ...extra });
        resolve(value);
      };
      const cancelled = () => controller.signal.aborted || disposed || finished;

      const once = (attemptIndex) => new Promise((resolveAttempt) => {
        let settled = false;
        let timedOut = false;
        let timer = null;
        const abort = new AbortController();
        const cleanup = () => {
          if (timer !== null) clearTimeout(timer);
          controller.signal.removeEventListener('abort', onAbort);
        };
        const settle = (result) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolveAttempt(result);
        };
        const onAbort = () => {
          abort.abort();
          settle({ cancelled: true });
        };
        if (controller.signal.aborted) abort.abort();
        else controller.signal.addEventListener('abort', onAbort, { once: true });
        if (timeoutMs > 0) {
          timer = setTimeout(() => {
            timedOut = true;
            abort.abort();
            settle({ ok: false, reason: 'timeout' });
          }, timeoutMs);
        }
        if (cancelled()) {
          settle({ cancelled: true });
          return;
        }
        Promise.resolve()
          .then(() => loader(url, {
            key: id,
            signal: abort.signal,
            tier: quality,
            entry,
            attempt: attemptIndex + 1,
          }))
          .then(async (raw) => {
            if (disposed || controller.signal.aborted || timedOut) {
              callDispose(raw);
              settle(disposed || controller.signal.aborted
                ? { cancelled: true }
                : { ok: false, reason: 'timeout' });
              return;
            }
            let handle = raw;
            if (typeof entry?.parse === 'function') {
              handle = await entry.parse(raw, {
                key: id,
                url,
                tier: quality,
                signal: abort.signal,
                attempt: attemptIndex + 1,
              });
            }
            if (disposed || controller.signal.aborted || timedOut) {
              callDispose(handle);
              settle(disposed || controller.signal.aborted
                ? { cancelled: true }
                : { ok: false, reason: 'timeout' });
              return;
            }
            settle({ ok: true, handle });
          })
          .catch((error) => {
            if (disposed || controller.signal.aborted) {
              settle({ cancelled: true });
              return;
            }
            if (timedOut || error?.name === 'AbortError') {
              settle({ ok: false, reason: 'timeout' });
              return;
            }
            settle({ ok: false, reason: error?.message ?? String(error) });
          });
      });

      const run = async () => {
        for (let attempt = 0; attempt <= retryLimit; attempt += 1) {
          if (cancelled()) {
            done(null, null);
            return;
          }
          const result = await once(attempt);
          if (result.cancelled || cancelled()) {
            callDispose(result.handle);
            done(null, null);
            return;
          }
          if (result.ok) {
            const old = handles.get(id);
            if (old !== undefined && old !== result.handle) callDispose(old);
            handles.set(id, result.handle);
            failed.delete(id);
            done(result.handle, 'loaded');
            return;
          }
          if (attempt < retryLimit) {
            notify('retry', id, { url, attempt: attempt + 2, reason: result.reason });
            continue;
          }
          failed.add(id);
          done(null, 'failed', { reason: result.reason });
        }
      };
      Promise.resolve().then(run);
    });
    inflight.set(id, promise);
    notify('start', id, { url });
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

  const progress = () => snapshot();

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

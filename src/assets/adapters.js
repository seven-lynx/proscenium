// Caller-supplied loader adapter seams for KTX2, glTF, Draco and meshopt. No three addon
// imports live here: the app constructs the three loaders and hands them in.

/** Wrap a caller-supplied three loader instance as a registry `(url, context) => Promise` loader. */
export function createLoaderAdapter(loader, { onProgress } = {}) {
  if (!loader || typeof loader !== 'object') {
    throw new TypeError('createLoaderAdapter: a three loader instance is required');
  }
  if (typeof loader.loadAsync === 'function') {
    return (url, context = {}) => {
      const progress = typeof context.onProgress === 'function' ? context.onProgress : onProgress;
      return loader.loadAsync(url, progress);
    };
  }
  if (typeof loader.load === 'function') {
    return (url, context = {}) => new Promise((resolve, reject) => {
      const progress = typeof context.onProgress === 'function' ? context.onProgress : onProgress;
      loader.load(url, resolve, progress, reject);
    });
  }
  throw new TypeError('createLoaderAdapter: loader must provide loadAsync or load');
}

/** Configure a caller-supplied KTX2 loader: transcoder path, renderer support and worker limit. */
export function prepareKTX2Loader(loader, { transcoderPath, renderer, workerLimit } = {}) {
  if (!loader || typeof loader !== 'object') {
    throw new TypeError('prepareKTX2Loader: a KTX2 loader instance is required');
  }
  if (transcoderPath != null) loader.setTranscoderPath?.(String(transcoderPath));
  if (renderer != null) loader.detectSupport?.(renderer);
  if (workerLimit != null && Number.isFinite(Number(workerLimit))) {
    const limit = Math.max(0, Math.floor(Number(workerLimit)));
    loader.setWorkerLimit?.(limit);
  }
  return loader;
}

/** Configure a caller-supplied Draco loader: decoder path and worker limit. */
export function prepareDracoLoader(loader, { decoderPath, workerLimit } = {}) {
  if (!loader || typeof loader !== 'object') {
    throw new TypeError('prepareDracoLoader: a Draco loader instance is required');
  }
  if (decoderPath != null) loader.setDecoderPath?.(String(decoderPath));
  if (workerLimit != null && Number.isFinite(Number(workerLimit))) {
    const limit = Math.max(0, Math.floor(Number(workerLimit)));
    loader.setWorkerLimit?.(limit);
  }
  return loader;
}

/** Wire optional KTX2, Draco and meshopt decoders into a caller-supplied glTF loader. */
export function prepareGLTFLoader(loader, { ktx2 = null, draco = null, meshopt = null } = {}) {
  if (!loader || typeof loader !== 'object') {
    throw new TypeError('prepareGLTFLoader: a glTF loader instance is required');
  }
  if (ktx2 != null) loader.setKTX2Loader?.(ktx2);
  if (draco != null) loader.setDRACOLoader?.(draco);
  if (meshopt != null) loader.setMeshoptDecoder?.(meshopt);
  return loader;
}

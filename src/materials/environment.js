// Environment/IBL helper: turns a caller-supplied equirect/HDR texture (or a loader
// function) into a PMREM texture. No addons; the app owns any HDR/EXR codec.
import { PMREMGenerator } from 'three';

const HALF_FLOAT = 'EXT_color_buffer_half_float';

/** Whether the renderer can render to half-float targets. */
export function halfFloatTargets(renderer) {
  const ext = renderer?.extensions;
  if (typeof ext?.has === 'function') return !!ext.has(HALF_FLOAT);
  if (typeof ext?.get === 'function') return !!ext.get(HALF_FLOAT);
  return false;
}

/**
 * Build a PMREM environment from an equirect/HDR texture or a loader function.
 * Resolves `{ texture, dispose() }`, or null when the renderer lacks half-float targets so
 * the caller keeps its procedural light. `dispose()` frees the PMREM target and the source.
 */
export async function createEnvironment(renderer, {
  loader,
  source,
  format = 'equirect',
  size = 256,
  PMREMGenerator: PMREM = PMREMGenerator,
} = {}) {
  if (!halfFloatTargets(renderer)) return null;
  let texture = source;
  if (typeof texture === 'function') {
    loader = texture;
    texture = undefined;
  }
  if (!texture && typeof loader === 'function') texture = await loader();
  else if ((texture === undefined || texture === null || typeof texture !== 'object')
    && typeof loader === 'function') texture = await loader(source);
  if (!texture) return null;

  const pmrem = new PMREM(renderer);
  pmrem.compileEquirectangularShader?.();
  let target;
  if (format === 'cubemap' && typeof pmrem.fromCubemap === 'function') target = pmrem.fromCubemap(texture);
  else target = pmrem.fromEquirectangular(texture);

  const env = target?.texture ?? target;
  let disposed = false;
  return {
    texture: env,
    size,
    dispose() {
      if (disposed) return;
      disposed = true;
      try { target?.dispose?.(); } catch { /* target may already be released */ }
      try { texture?.dispose?.(); } catch { /* source may already be released */ }
      try { pmrem.dispose?.(); } catch { /* compiler may already be released */ }
    },
  };
}

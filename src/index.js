// Proscenium's public surface: the lifecycle stage, CSS tokens and the scene director.
// Three is a peer dependency; nothing exported here imports or bundles it.

export { mountStage, resolveTier, contextLimits } from './stage.js';
export { readCssTokens } from './tokens.js';
export {
  createDirector,
  clampDelta,
  lerpAlpha,
  stepParams,
  MAX_DELTA,
  FRAME_HZ,
  SMOOTHING,
} from './director.js';

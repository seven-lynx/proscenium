// Opt-in scene recipes module: a frozen catalog of proven scene descriptors with tier hints
// and reduced-motion poses. Plain data only: no three imports and no scene-graph wrapper.

const freeze = (value) => {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const inner of Object.values(value)) freeze(inner);
    Object.freeze(value);
  }
  return value;
};

const RECIPES = freeze({
  bench: {
    id: 'bench',
    title: 'Ambient procedural bench',
    description: 'One shipped point-field baseline that never runs away.',
    params: { speed: 0.4, density: 1, glow: 0.6, grain: 0.15 },
    tierHints: {
      high: { detail: 64, density: 1 },
      medium: { detail: 32, density: 0.6 },
      low: { detail: 16, density: 0.3 },
    },
    reducedMotion: { speed: 0, glow: 0.35, grain: 0 },
  },
  field: {
    id: 'field',
    title: 'Displaced field',
    description: 'Noise-driven plane for quiet hero backdrops.',
    params: { speed: 0.25, amplitude: 0.35, density: 1, glow: 0.4 },
    tierHints: {
      high: { detail: 128, density: 1 },
      medium: { detail: 64, density: 0.7 },
      low: { detail: 32, density: 0.4 },
    },
    reducedMotion: { speed: 0, amplitude: 0.2 },
  },
  heliostat: {
    id: 'heliostat',
    title: 'Anechoic heliostat',
    description: 'Signature scene recipe for one hero moment with a static pose.',
    params: { speed: 0.6, intensity: 0.8, density: 1, aperture: 0.45 },
    tierHints: {
      high: { detail: 96, density: 1 },
      medium: { detail: 48, density: 0.65 },
      low: { detail: 24, density: 0.35 },
    },
    reducedMotion: { speed: 0, intensity: 0.5, aperture: 0.3 },
  },
});

const NAMES = Object.freeze(Object.keys(RECIPES));

const qualityOf = (tier) => {
  const value = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  if (value === 'medium' || value === 'low') return value;
  if (value === 'static' || value === 'paused' || value === 'unavailable') return 'low';
  return 'high';
};

/** List the recipe ids in catalog order. Returns a fresh mutable array. */
export function listRecipes() {
  return [...NAMES];
}

/** Return the frozen plain descriptor for a known recipe; unknown names throw TypeError. */
export function getRecipe(name) {
  if (typeof name !== 'string' || name.trim() === '') {
    throw new TypeError('getRecipe: recipe name must be a non-empty string');
  }
  const recipe = RECIPES[name];
  if (!recipe) throw new TypeError(`getRecipe: unknown recipe "${name}"`);
  return recipe;
}

/**
 * Resolve a recipe into a fresh plain pose object: base params, then the tier's detail hint,
 * then the reduced-motion overrides when `reducedMotion` is true.
 */
export function resolveRecipePose(name, { tier = 'high', reducedMotion = false } = {}) {
  const recipe = getRecipe(name);
  const quality = qualityOf(tier);
  const pose = {
    ...recipe.params,
    ...recipe.tierHints[quality],
  };
  if (reducedMotion === true) Object.assign(pose, recipe.reducedMotion);
  return pose;
}

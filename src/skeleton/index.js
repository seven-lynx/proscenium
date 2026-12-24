// Opt-in skeleton module: tier joint, morph and weight budgets; skin-weight normalisation;
// morph weight blending; joint palette packing; an eased morph rig with reduced-motion static
// weights; and a hash-pinned MIT skinning GLSL snippet. Plain data only: no three import and
// no scene objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp01 = (value) => Math.min(1, Math.max(0, value));

const TIERS = {
  high: { bones: 128, morphTargets: 8, weights: 4 },
  medium: { bones: 64, morphTargets: 4, weights: 4 },
  low: { bones: 32, morphTargets: 2, weights: 2 },
};

function qualityOf(tier) {
  const value = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  if (value === 'medium' || value === 'low') return value;
  if (value === 'static' || value === 'paused' || value === 'unavailable') return 'low';
  return 'high';
}

function number(value, name) {
  if (!finite(value)) {
    throw TYPE(`${name} must be a finite number`);
  }
  return value;
}

function positive(value, name) {
  if (!finite(value) || value <= 0) {
    throw TYPE(`${name} must be a finite number above 0`);
  }
  return value;
}

function nonNegative(value, name) {
  if (!finite(value) || value < 0) {
    throw TYPE(`${name} must be a finite number at least 0`);
  }
  return value;
}

function unit(value, name) {
  const result = number(value, name);
  if (result < 0 || result > 1) {
    throw TYPE(`${name} must be between 0 and 1`);
  }
  return result;
}

function integer(value, name, minimum = 0) {
  if (!Number.isInteger(value) || value < minimum) {
    throw TYPE(`${name} must be an integer at least ${minimum}`);
  }
  return value;
}

function optionsOf(value, name) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw TYPE(`${name}: options must be an object`);
  }
  return value;
}

function morphValues(value, name) {
  if (!Array.isArray(value)) {
    throw TYPE(`${name} must be an array of numbers`);
  }
  return value.map((entry, index) => unit(entry, `${name}[${index}]`));
}

/** Resolve tier budgets for skinning and morph targets; unknown tiers fall back to high. */
export function resolveSkeletonTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { bones, morphTargets, weights } = TIERS[quality];
  return { quality, bones, morphTargets, weights, enabled: true };
}

/**
 * Normalise one to four non-negative skin weights to a four-weight linear blend that sums to
 * one, padding unused slots with zero.
 */
export function normalizeSkinWeights(weights) {
  if (!Array.isArray(weights) || weights.length < 1 || weights.length > 4) {
    throw TYPE('normalizeSkinWeights: weights must be an array of 1 to 4 numbers');
  }
  let total = 0;
  const values = weights.map((value, index) => {
    const weight = nonNegative(value, `normalizeSkinWeights: weights[${index}]`);
    total += weight;
    return weight;
  });
  if (total <= 0) {
    throw TYPE('normalizeSkinWeights: weights must sum above 0');
  }
  const normalized = [0, 0, 0, 0];
  for (let index = 0; index < values.length; index += 1) {
    normalized[index] = values[index] / total;
  }
  return normalized;
}

/** Clamp morph weights to [0, 1] and cap them to the tier's morph target count. */
export function blendMorphWeights(weights, tier = 'high') {
  if (!Array.isArray(weights)) {
    throw TYPE('blendMorphWeights: weights must be an array of numbers');
  }
  const settings = resolveSkeletonTier(tier);
  const capped = weights.slice(0, settings.morphTargets);
  return capped.map((entry, index) => clamp01(number(entry, `blendMorphWeights: weights[${index}]`)));
}

/**
 * Blend morph target deltas onto a base numeric vector: `base + sum(weight[i] * target[i])`.
 * Returns a fresh array and never mutates the inputs.
 */
export function blendMorphTargets(base, targets, weights) {
  if (!Array.isArray(base) || base.length < 1) {
    throw TYPE('blendMorphTargets: base must be a non-empty number array');
  }
  const baseValues = base.map((value, index) => number(value, `blendMorphTargets: base[${index}]`));
  if (!Array.isArray(targets)) {
    throw TYPE('blendMorphTargets: targets must be an array of number arrays');
  }
  if (!Array.isArray(weights)) {
    throw TYPE('blendMorphTargets: weights must be an array of numbers');
  }
  if (weights.length > targets.length) {
    throw TYPE('blendMorphTargets: weights cannot outnumber targets');
  }
  const weightValues = weights.map((value, index) => number(value, `blendMorphTargets: weights[${index}]`));
  targets.forEach((target, targetIndex) => {
    if (!Array.isArray(target) || target.length !== baseValues.length) {
      throw TYPE(`blendMorphTargets: targets[${targetIndex}] must match the base length`);
    }
    target.forEach((value, index) => {
      number(value, `blendMorphTargets: targets[${targetIndex}][${index}]`);
    });
  });
  return baseValues.map((value, index) => {
    let total = value;
    for (let targetIndex = 0; targetIndex < weightValues.length; targetIndex += 1) {
      total += weightValues[targetIndex] * targets[targetIndex][index];
    }
    return total;
  });
}

/**
 * Pack up to the tier's bone cap of column-major 16-number joint matrices into palette rows.
 * `width` is the tier bone count and each joint spans four texels horizontally.
 */
export function packJointPalette(matrices, tier = 'high') {
  if (!Array.isArray(matrices) || matrices.length === 0) {
    throw TYPE('packJointPalette: matrices must be a non-empty array');
  }
  const settings = resolveSkeletonTier(tier);
  const count = Math.min(matrices.length, settings.bones);
  const palette = [];
  matrices.forEach((matrix, index) => {
    if (!Array.isArray(matrix) || matrix.length !== 16) {
      throw TYPE(`packJointPalette: matrices[${index}] must be a 16-number array`);
    }
    const values = matrix.map((value, entry) => number(value, `packJointPalette: matrices[${index}][${entry}]`));
    if (index < count) palette.push(values);
  });
  const width = Math.min(32, settings.bones);
  const rows = Math.ceil(count / width);
  return { count, width, rows, columns: width * 4, matrices: palette };
}

/**
 * Skeleton rig: eased morph weights toward a target, tier caps, fixed weights under reduced
 * motion and a morph-target applicator. `update(dt, target, { reducedMotion, tier })` returns
 * a fresh weight array.
 */
export function createSkeletonRig(options = {}) {
  const opts = optionsOf(options, 'createSkeletonRig');
  let settings = resolveSkeletonTier(opts.tier ?? 'high');
  const initial = morphValues(opts.weights ?? [], 'createSkeletonRig: weights');
  const staticSource = opts.staticWeights === undefined || opts.staticWeights === null
    ? initial.slice()
    : morphValues(opts.staticWeights, 'createSkeletonRig: staticWeights');
  if (staticSource.length !== initial.length) {
    throw TYPE('createSkeletonRig: staticWeights must match weights length');
  }
  const speed = opts.speed === undefined ? 3 : positive(opts.speed, 'createSkeletonRig: speed');
  let currentWeights = initial.slice(0, settings.morphTargets);
  let targetWeights = currentWeights.slice();

  function setTier(tier) {
    settings = resolveSkeletonTier(tier);
    currentWeights = currentWeights.slice(0, settings.morphTargets);
    targetWeights = targetWeights.slice(0, settings.morphTargets);
    return { ...settings };
  }

  function setTarget(weights) {
    const next = morphValues(weights, 'createSkeletonRig.setTarget: weights');
    if (next.length !== currentWeights.length) {
      throw TYPE('createSkeletonRig.setTarget: weights must match the current weight count');
    }
    targetWeights = next;
    return targetWeights.slice();
  }

  function update(dt, nextTarget, state = {}) {
    if (!finite(dt) || dt < 0) {
      throw TYPE('createSkeletonRig.update: dt must be a finite number at least 0');
    }
    optionsOf(state, 'createSkeletonRig.update');
    if (nextTarget !== undefined && nextTarget !== null) setTarget(nextTarget);
    if (state.tier !== undefined) setTier(state.tier);
    if (state.reducedMotion) {
      currentWeights = staticSource.slice(0, currentWeights.length);
      return currentWeights.slice();
    }
    const step = Math.min(dt, 0.05);
    const alpha = 1 - Math.exp(-speed * step);
    for (let index = 0; index < currentWeights.length; index += 1) {
      currentWeights[index] += (targetWeights[index] - currentWeights[index]) * alpha;
    }
    return currentWeights.slice();
  }

  function apply(base, targets) {
    return blendMorphTargets(base, targets, currentWeights);
  }

  return {
    setTier,
    setTarget,
    update,
    apply,
    get weights() { return currentWeights.slice(); },
    get target() { return targetWeights.slice(); },
    get staticWeights() { return staticSource.slice(); },
    get speed() { return speed; },
    get tier() { return settings.quality; },
    get bones() { return settings.bones; },
    get morphTargets() { return settings.morphTargets; },
  };
}

export const SKINNING_GLSL_SHA256 = '674ce8ace0a76705670648e22066fea40c063b675ffdc1eea3e428b80afe1628';

export const SKINNING_GLSL = String.raw`// Proscenium skeleton helper - MIT License
// Linear-blend skinning and morph target support for a caller vertex shader.
uniform sampler2D uBoneTexture;
uniform float uBoneWidth;
uniform float uBoneRows;
uniform float uMorphWeights[8];
attribute vec4 skinIndex;
attribute vec4 skinWeight;
vec3 morphOffset(vec3 basePosition, vec3 t0, vec3 t1, vec3 t2, vec3 t3) {
  return basePosition
    + t0 * uMorphWeights[0]
    + t1 * uMorphWeights[1]
    + t2 * uMorphWeights[2]
    + t3 * uMorphWeights[3];
}
mat4 jointMatrix(float joint) {
  float row = floor(joint / uBoneWidth);
  float col = joint - row * uBoneWidth;
  float u = (col * 4.0 + 0.5) / (uBoneWidth * 4.0);
  float v = (row + 0.5) / uBoneRows;
  return mat4(
    texture2D(uBoneTexture, vec2(u, v)),
    texture2D(uBoneTexture, vec2(u + 1.0 / (uBoneWidth * 4.0), v)),
    texture2D(uBoneTexture, vec2(u + 2.0 / (uBoneWidth * 4.0), v)),
    texture2D(uBoneTexture, vec2(u + 3.0 / (uBoneWidth * 4.0), v))
  );
}
vec4 skinPosition(vec4 position) {
  vec4 skinned = vec4(0.0);
  float total = 0.0;
  for (int i = 0; i < SKIN_WEIGHTS; i++) {
    float weight = skinWeight[i];
    skinned += (jointMatrix(skinIndex[i]) * position) * weight;
    total += weight;
  }
  return total > 0.0 ? skinned / total : position;
}`;

/**
 * Skinning snippet descriptor: tier defines, bone-palette uniforms, morph weight array and
 * a pinned MIT shader hash. No three import and no scene objects.
 */
export function skinningSnippet({ tier = 'high', boneCount = 1, morphCount = 0 } = {}) {
  const settings = resolveSkeletonTier(tier);
  const bones = integer(boneCount, 'skinningSnippet: boneCount', 1);
  if (bones > settings.bones) {
    throw TYPE(`skinningSnippet: boneCount must be at most ${settings.bones} for ${settings.quality}`);
  }
  const morphs = integer(morphCount, 'skinningSnippet: morphCount', 0);
  if (morphs > settings.morphTargets) {
    throw TYPE(`skinningSnippet: morphCount must be at most ${settings.morphTargets} for ${settings.quality}`);
  }
  const width = Math.min(32, settings.bones);
  const rows = Math.ceil(bones / width);
  return {
    name: 'skinning',
    vertex: SKINNING_GLSL,
    uniforms: {
      uBoneTexture: { value: null },
      uBoneWidth: { value: width },
      uBoneRows: { value: rows },
      uMorphWeights: { value: new Array(morphs).fill(0) },
    },
    defines: {
      SKIN_WEIGHTS: settings.weights,
      MORPH_CAP: settings.morphTargets,
      BONE_COUNT: bones,
    },
    bones,
    morphTargets: morphs,
    maxBones: settings.bones,
    license: 'MIT',
    sha256: SKINNING_GLSL_SHA256,
  };
}

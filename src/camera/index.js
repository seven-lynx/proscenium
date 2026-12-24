// Opt-in camera module: keyframed camera path, look-at framing, pointer parallax and
// reduced-motion static framing over plain numeric poses. No three import and no camera
// wrapper: applyLookAt writes onto the caller's camera and leaves ownership there.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp01 = (value) => Math.min(1, Math.max(0, value));

const clampUnit = (value) => Math.min(1, Math.max(-1, value));

function vectorOf(value, name) {
  if (!value || typeof value !== 'object') {
    throw TYPE(`${name} must be an object with x, y and z`);
  }
  if (!finite(value.x) || !finite(value.y) || !finite(value.z)) {
    throw TYPE(`${name} must carry finite x, y and z`);
  }
  return { x: value.x, y: value.y, z: value.z };
}

const EASES = {
  linear: (t) => t,
  smooth: (t) => t * t * (3 - 2 * t),
};

function easeOf(value) {
  if (value === undefined) return EASES.linear;
  if (typeof value === 'function') return value;
  if (typeof value === 'string' && EASES[value]) return EASES[value];
  throw TYPE('createCameraPath: key ease must be "linear", "smooth" or a function');
}

const lerp = (from, to, t) => from + (to - from) * t;

function mixPose(from, to, t) {
  return {
    position: {
      x: lerp(from.position.x, to.position.x, t),
      y: lerp(from.position.y, to.position.y, t),
      z: lerp(from.position.z, to.position.z, t),
    },
    target: {
      x: lerp(from.target.x, to.target.x, t),
      y: lerp(from.target.y, to.target.y, t),
      z: lerp(from.target.z, to.target.z, t),
    },
  };
}

/**
 * Create a keyframed camera path from `{ at, position, target?, ease? }` keys.
 * `sample(time)` clamps to [0, duration] or wraps when `loop` is true, interpolating
 * position and target between the surrounding keys with the outgoing key's ease.
 */
export function createCameraPath(keys, options = {}) {
  if (!Array.isArray(keys) || keys.length === 0) {
    throw TYPE('createCameraPath: keys must be a non-empty array');
  }
  if (options === null || typeof options !== 'object') {
    throw TYPE('createCameraPath: options must be an object');
  }
  const loop = Boolean(options.loop);
  const normalised = keys.map((key, index) => {
    if (!key || typeof key !== 'object') {
      throw TYPE(`createCameraPath: key ${index} must be an object`);
    }
    if (!finite(key.at) || key.at < 0) {
      throw TYPE(`createCameraPath: key ${index} at must be a finite number >= 0`);
    }
    return {
      at: key.at,
      position: vectorOf(key.position, `createCameraPath: key ${index} position`),
      target: key.target === undefined
        ? { x: 0, y: 0, z: 0 }
        : vectorOf(key.target, `createCameraPath: key ${index} target`),
      ease: easeOf(key.ease),
    };
  }).sort((left, right) => left.at - right.at);
  const duration = normalised[normalised.length - 1].at;

  function sample(time = 0) {
    if (!finite(time)) throw TYPE('createCameraPath sample: time must be a finite number');
    let at = time;
    if (loop && duration > 0) {
      at = ((at % duration) + duration) % duration;
    } else {
      at = Math.min(duration, Math.max(0, at));
    }
    let index = 0;
    while (index < normalised.length - 1 && normalised[index + 1].at <= at) index += 1;
    const from = normalised[index];
    const to = normalised[Math.min(index + 1, normalised.length - 1)];
    const span = to.at - from.at;
    const t = span > 0 ? clamp01((at - from.at) / span) : 0;
    const pose = mixPose(from, to, from.ease(t));
    return { position: pose.position, target: pose.target, at };
  }

  return { duration, loop, sample };
}

/**
 * Write `position` and aim at `target` on a duck-typed camera that provides `lookAt`;
 * the camera object is owned by the caller and is returned unchanged. No camera is created.
 */
export function applyLookAt(camera, position, target) {
  if (!camera || typeof camera !== 'object' || typeof camera.lookAt !== 'function') {
    throw TYPE('applyLookAt: camera must be an object with a lookAt function');
  }
  const pos = vectorOf(position, 'applyLookAt: position');
  const aim = vectorOf(target, 'applyLookAt: target');
  const holder = camera.position;
  if (holder && typeof holder.set === 'function') {
    holder.set(pos.x, pos.y, pos.z);
  } else if (holder && typeof holder === 'object') {
    holder.x = pos.x;
    holder.y = pos.y;
    holder.z = pos.z;
  } else {
    camera.position = { x: pos.x, y: pos.y, z: pos.z };
  }
  camera.lookAt(aim.x, aim.y, aim.z);
  return camera;
}

/**
 * Convert a normalized pointer pair into a clamped parallax offset scaled by `amount`.
 */
export function resolveParallax(pointer, amount = 0.15) {
  if (!pointer || typeof pointer !== 'object') {
    throw TYPE('resolveParallax: pointer must be an object with x and y');
  }
  if (!finite(amount)) {
    throw TYPE('resolveParallax: amount must be a finite number');
  }
  const x = pointer.x === undefined ? 0 : pointer.x;
  const y = pointer.y === undefined ? 0 : pointer.y;
  if (!finite(x) || !finite(y)) {
    throw TYPE('resolveParallax: pointer x and y must be finite numbers');
  }
  return { x: clampUnit(x) * amount, y: clampUnit(y) * amount, z: 0 };
}

function staticPoseOf(options) {
  if (options.staticPose === undefined) return null;
  const pose = options.staticPose;
  if (!pose || typeof pose !== 'object') {
    throw TYPE('createCameraRig: staticPose must be an object');
  }
  return {
    position: vectorOf(pose.position, 'createCameraRig: staticPose position'),
    target: pose.target === undefined
      ? { x: 0, y: 0, z: 0 }
      : vectorOf(pose.target, 'createCameraRig: staticPose target'),
  };
}

/**
 * Compose a camera path with pointer parallax and reduced-motion static framing.
 * `sample(time, { pointer, reducedMotion })` returns a fresh `{ position, target }` frame;
 * reduced motion holds the static pose (or the first key) and never applies parallax.
 * `apply(camera, time, state)` writes that frame with `applyLookAt` and returns the camera.
 */
export function createCameraRig(options = {}) {
  if (options === null || typeof options !== 'object') {
    throw TYPE('createCameraRig: options must be an object');
  }
  const path = options.path && typeof options.path.sample === 'function'
    ? options.path
    : createCameraPath(options.keys, options.pathOptions ?? {});
  const staticPose = staticPoseOf(options);
  const parallax = options.parallax === undefined ? 0.15 : options.parallax;
  if (!finite(parallax) || parallax < 0) {
    throw TYPE('createCameraRig: parallax must be a finite number >= 0');
  }

  function sample(time = 0, state = {}) {
    if (state === null || typeof state !== 'object') {
      throw TYPE('createCameraRig sample: state must be an object');
    }
    const reducedMotion = Boolean(state.reducedMotion);
    const base = reducedMotion
      ? (staticPose ?? path.sample(0))
      : path.sample(time);
    const position = { ...base.position };
    const target = { ...base.target };
    if (!reducedMotion && state.pointer !== undefined && state.pointer !== null) {
      const offset = resolveParallax(state.pointer, parallax);
      position.x += offset.x;
      position.y += offset.y;
      position.z += offset.z;
    }
    return { position, target };
  }

  function apply(camera, time = 0, state = {}) {
    const frame = sample(time, state);
    return applyLookAt(camera, frame.position, frame.target);
  }

  return { path, staticPose, parallax, sample, apply };
}

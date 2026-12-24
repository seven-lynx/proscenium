// Orbit camera controller: damped drag orbit, optional idle parallax and clamped wheel/pinch
// zoom. Frozen in the static and paused tiers; update mutates state in place and allocates nothing.

const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

/**
 * Create an orbit controller over `pointer` and `camera`, returning { update(dt), dispose() }.
 * `damping` is frame-normalized: the same total time settles the same at any frame rate.
 */
export function createOrbitCamera({
  camera,
  pointer,
  target = { x: 0, y: 0, z: 0 },
  damping = 0.12,
  parallax = 0,
  distance = 5,
  minDistance = 1,
  maxDistance = 20,
  tier = "high",
} = {}) {
  const tx = target.x || 0;
  const ty = target.y || 0;
  const tz = target.z || 0;
  const minD = minDistance || 1;
  const maxD = maxDistance || 20;
  let azimuthNow = 0.6;
  let azimuthTarget = 0.6;
  let polarNow = 1.1;
  let polarTarget = 1.1;
  let zoomNow = clamp(distance || 5, minD, maxD);
  let zoomTarget = zoomNow;
  let lastX = pointer.position?.x || 0;
  let lastY = pointer.position?.y || 0;
  let lastPinch = 0;
  const name = typeof tier === "string" ? tier : tier?.quality ?? tier?.tier;
  let frozen = name === "static" || name === "paused" || tier?.paused === true;

  function update(dt) {
    if (frozen) return;
    const step = dt || 0;
    const position = pointer.position;
    if (position) {
      if (pointer.dragging) {
        azimuthTarget -= (position.x - lastX) * 0.005;
        polarTarget = clamp(polarTarget - (position.y - lastY) * 0.005, 0.15, Math.PI - 0.15);
      }
      lastX = position.x;
      lastY = position.y;
    }
    const wheel = pointer.wheel;
    const deltaY = wheel?.deltaY || 0;
    if (deltaY !== 0) {
      zoomTarget = clamp(zoomTarget * Math.exp(deltaY * 0.001), minD, maxD);
      wheel.deltaY = 0;
    }
    const pinch = pointer.pinch || 0;
    if (pinch > 0 && lastPinch > 0 && pinch !== lastPinch) {
      zoomTarget = clamp(zoomTarget * (lastPinch / pinch), minD, maxD);
    }
    lastPinch = pinch;

    const alpha = 1 - Math.pow(1 - clamp(damping || 0, 0, 1), step * 60);
    azimuthNow += (azimuthTarget - azimuthNow) * alpha;
    polarNow += (polarTarget - polarNow) * alpha;
    zoomNow += (zoomTarget - zoomNow) * alpha;

    const par = parallax || 0;
    const az = azimuthNow - (pointer.normalized?.x || 0) * par * 0.2;
    const po = clamp(polarNow - (pointer.normalized?.y || 0) * par * 0.1, 0.15, Math.PI - 0.15);
    const sin = Math.sin(po);
    camera.position.x = tx + zoomNow * sin * Math.sin(az);
    camera.position.y = ty + zoomNow * Math.cos(po);
    camera.position.z = tz + zoomNow * sin * Math.cos(az);
    camera.lookAt(tx, ty, tz);
  }

  function dispose() {
    frozen = true;
  }

  return { update, dispose };
}

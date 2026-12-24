// Opt-in procedural geometry module: curve, tube, ribbon and noise-displaced plane builders
// over three's BufferGeometry, with tier detail caps and deterministic disposal. No addons.
import {
  BufferGeometry,
  CatmullRomCurve3,
  Float32BufferAttribute,
  PlaneGeometry,
  TubeGeometry,
  Vector3,
} from 'three';

const CAPS = {
  high: { radial: 64, tubular: 256, samples: 512, plane: 256 },
  medium: { radial: 16, tubular: 96, samples: 192, plane: 96 },
  low: { radial: 8, tubular: 48, samples: 96, plane: 48 },
};

const qualityOf = (tier) => {
  const value = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  if (value === 'medium' || value === 'low') return value;
  if (value === 'static' || value === 'paused' || value === 'unavailable') return 'low';
  return 'high';
};

const detail = (tier) => CAPS[qualityOf(tier)];

function segmentCount(value, name, max) {
  const number = Math.floor(Number(value));
  if (!Number.isFinite(number) || number < 1) {
    throw new TypeError(`createGeometry: ${name} must be a positive integer`);
  }
  return Math.min(number, max);
}

function positive(value, name) {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) {
    throw new TypeError(`createGeometry: ${name} must be a positive number`);
  }
  return number;
}

function toVector(point, index) {
  if (Array.isArray(point) || ArrayBuffer.isView(point)) {
    if (point.length < 2) throw new TypeError(`createCurve: point ${index} needs x and y`);
    return new Vector3(Number(point[0]) || 0, Number(point[1]) || 0, Number(point[2]) || 0);
  }
  if (point && typeof point === 'object') {
    return new Vector3(Number(point.x) || 0, Number(point.y) || 0, Number(point.z) || 0);
  }
  throw new TypeError(`createCurve: point ${index} must be an array or { x, y, z }`);
}

/**
 * Build a Catmull-Rom curve through two or more points. Points accept `[x, y, z]` arrays or
 * `{ x, y, z }` objects. Returns a `THREE.CatmullRomCurve3`.
 */
export function createCurve(points, { closed = false, tension = 0.5 } = {}) {
  if (!Array.isArray(points) || points.length < 2) {
    throw new TypeError('createCurve: at least two points are required');
  }
  const vectors = points.map((point, index) => toVector(point, index));
  const curve = new CatmullRomCurve3(vectors, Boolean(closed), 'catmullrom', Number(tension) || 0.5);
  return curve;
}

/**
 * Build a tube geometry along a curve or point list. Radial and tubular segments are capped
 * by tier (high 64/256, medium 16/96, low 8/48) so low tiers stay cheap.
 */
export function createTube({
  curve,
  points,
  radius = 1,
  radialSegments = 8,
  tubularSegments = 64,
  closed = false,
  tier = 'high',
} = {}) {
  const path = curve ?? (points ? createCurve(points, { closed }) : null);
  if (!path || typeof path.getPointAt !== 'function') {
    throw new TypeError('createTube: curve or points are required');
  }
  const caps = detail(tier);
  const radial = segmentCount(radialSegments, 'radialSegments', caps.radial);
  const tubular = segmentCount(tubularSegments, 'tubularSegments', caps.tubular);
  return new TubeGeometry(path, tubular, positive(radius, 'radius'), radial, Boolean(closed));
}

/**
 * Build a ribbon strip of width `width` along a curve or point list. Every sample produces a
 * left/right vertex pair (2 * (segments + 1) vertices) with uv and normals; segments are
 * capped by tier.
 */
export function createRibbon({
  curve,
  points,
  width = 1,
  segments = 64,
  closed = false,
  tier = 'high',
} = {}) {
  const path = curve ?? (points ? createCurve(points, { closed }) : null);
  if (!path || typeof path.getPoints !== 'function') {
    throw new TypeError('createRibbon: curve or points are required');
  }
  const caps = detail(tier);
  const steps = segmentCount(segments, 'segments', caps.samples);
  const half = positive(width, 'width') / 2;
  const samples = path.getPoints(steps);
  const positions = [];
  const uvs = [];
  const indices = [];
  const up = new Vector3(0, 0, 1);
  const side = new Vector3();
  const tangent = new Vector3();
  for (let i = 0; i < samples.length; i += 1) {
    const point = samples[i];
    const next = samples[Math.min(i + 1, samples.length - 1)];
    const prev = samples[Math.max(i - 1, 0)];
    tangent.copy(next).sub(prev);
    side.copy(tangent).cross(up);
    if (side.lengthSq() < 1e-12) side.set(1, 0, 0);
    side.normalize().multiplyScalar(half);
    positions.push(point.x + side.x, point.y + side.y, point.z + side.z);
    positions.push(point.x - side.x, point.y - side.y, point.z - side.z);
    uvs.push(i / steps, 1, i / steps, 0);
    if (i < samples.length - 1) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Build a plane geometry with z displaced by `displace(x, y, index)` (returning the z offset)
 * and recomputed normals. Width and height segments are capped by tier.
 */
export function createDisplacedPlane({
  width = 1,
  height = 1,
  widthSegments = 16,
  heightSegments = 16,
  displace = () => 0,
  tier = 'high',
} = {}) {
  if (typeof displace !== 'function') {
    throw new TypeError('createDisplacedPlane: displace must be a function');
  }
  const caps = detail(tier);
  const ws = segmentCount(widthSegments, 'widthSegments', caps.plane);
  const hs = segmentCount(heightSegments, 'heightSegments', caps.plane);
  const geometry = new PlaneGeometry(
    positive(width, 'width'),
    positive(height, 'height'),
    ws,
    hs,
  );
  const position = geometry.getAttribute('position');
  for (let i = 0; i < position.count; i += 1) {
    const offset = Number(displace(position.getX(i), position.getY(i), i));
    position.setZ(i, position.getZ(i) + (Number.isFinite(offset) ? offset : 0));
  }
  position.needsUpdate = true;
  geometry.computeVertexNormals();
  return geometry;
}

/** Dispose a geometry deterministically; throws a TypeError when it has no dispose(). */
export function disposeGeometry(geometry) {
  if (!geometry || typeof geometry.dispose !== 'function') {
    throw new TypeError('disposeGeometry: a geometry with dispose() is required');
  }
  geometry.dispose();
  return true;
}

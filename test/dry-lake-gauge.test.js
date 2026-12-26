import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

// The drawing is a shader source string in a tracked file, so its mechanical properties are
// readable in the tracked-only clone. These are not a picture: the picture is the capture set.
const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const SOURCE = readFileSync(path.join(ROOT, 'showcase', 'dry-lake', 'gauge.js'), 'utf8');
const BUNDLE = readFileSync(path.join(ROOT, 'showcase', 'dry-lake', 'dist', 'dry-lake.js'), 'utf8');

test('the key travels with each view, so the rear plate is lit like the front', () => {
  assert.match(SOURCE, /const light = normalize3\(\[/);
  assert.match(SOURCE, /-0\.42 \* right\[0\] \+ 0\.55 \* up\[0\] - 0\.72 \* forward\[0\]/);
  assert.match(SOURCE, /gl\.uniform3f\(uniforms\.light/);
});

test('the cast face has an edge term and a material variation', () => {
  assert.match(SOURCE, /float fresnel = pow\(1\.0 - max\(dot\(n, viewDir\), 0\.0\), 3\.0\)/);
  assert.match(SOURCE, /colour \+= albedo \* fresnel/);
  assert.match(SOURCE, /float variation = 0\.5 \* hash/);
  assert.match(SOURCE, /0\.90 \+ 0\.18 \* variation/);
});

test('both faces carry a cast frame and the rear carries bosses and a seam', () => {
  assert.match(SOURCE, /float ring2\(vec2 q, vec2 outer, vec2 inner\)/);
  assert.match(SOURCE, /float backFrame = max\(/);
  assert.match(SOURCE, /The rear bosses that carry the thread/);
  assert.match(SOURCE, /sdBox\(p - vec3\(0\.0, -0\.175, halfDepth \+ 0\.0012\)/);
});

test('the shipped bundle carries the same drawing, so the capture is not of an older source', () => {
  for (const marker of ['float ring2(', 'float fresnel = pow(', 'The rear bosses that carry the thread', 'float variation = 0.5 * hash']) {
    assert.ok(BUNDLE.includes(marker), `the built bundle is older than gauge.js: missing ${marker}`);
  }
});

test('the bezel ring is painted iron, and the lifted patches are the only bare metal', () => {
  assert.match(SOURCE, /res = opU\(res, vec2\(ring, 1\.0\)\);/);
  assert.match(SOURCE, /const vec3 PATCH = vec3\(0\.225/);
});

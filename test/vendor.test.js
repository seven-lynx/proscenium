import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { NOISE_COMMIT, NOISE_GLSL, NOISE_SHA256, NOISE_SOURCE } from '../src/noise.js';

const PINNED_SHA256 = 'bf18982b8edd25218b5096cba6f7838a0508416be51acd1fd88d0ba8acb5169e';
const PINNED_COMMIT = '6abed1e77ed1e18b181627c35f688eb30c9fe75e';
const SRC = fileURLToPath(new URL('../src', import.meta.url));

function sourceFiles(dir) {
  const found = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) found.push(...sourceFiles(full));
    else if (entry.isFile() && entry.name.endsWith('.js')) found.push(full);
  }
  return found;
}

test('vendored noise matches its pinned commit and SHA-256', () => {
  const hash = createHash('sha256').update(NOISE_GLSL).digest('hex');
  assert.equal(hash, PINNED_SHA256);
  assert.equal(NOISE_SHA256, PINNED_SHA256);
  assert.equal(NOISE_COMMIT, PINNED_COMMIT);
  assert.equal(NOISE_SOURCE, 'src/noise3D.glsl');
  assert.match(NOISE_GLSL, /float snoise\(vec3 v\)/);
  assert.match(NOISE_GLSL, /Copyright \(C\) 2011 Ashima Arts/);
  assert.match(NOISE_GLSL, /Distributed under the MIT License/);
});

test('the pinned hash catches GLSL content drift', () => {
  const drifted = NOISE_GLSL.replace('0.142857142857', '0.142857142858');
  assert.notEqual(drifted, NOISE_GLSL);
  const hash = createHash('sha256').update(drifted).digest('hex');
  assert.notEqual(hash, PINNED_SHA256);
});

test('src/noise.js carries the MIT header', () => {
  const text = readFileSync(new URL('../src/noise.js', import.meta.url), 'utf8');
  assert.match(text, /Copyright \(C\) 2011 by Ashima Arts/);
  assert.match(text, /Permission is hereby granted, free of charge/);
  assert.match(text, /THE SOFTWARE IS PROVIDED "AS IS"/);
});

test('src imports no three/addons and no codec loaders', () => {
  const offenders = [];
  const loaderPattern = /\b(?:GLTFLoader|DRACOLoader|KTX2Loader|MeshoptDecoder|BasisTextureLoader|OBJLoader|FBXLoader|STLLoader|PLYLoader|ColladaLoader|RGBELoader|EXRLoader)\b/;
  for (const file of sourceFiles(SRC)) {
    const text = readFileSync(file, 'utf8');
    const name = path.relative(SRC, file);
    if (/three\/addons/.test(text)) offenders.push(`${name}: three/addons`);
    const loader = text.match(loaderPattern);
    if (loader) offenders.push(`${name}: ${loader[0]}`);
  }
  assert.deepEqual(offenders, []);
});

test('README documents RawShaderMaterial as the default shader path', () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8');
  assert.match(readme, /RawShaderMaterial/);
  assert.match(readme, /ShaderChunk/);
});

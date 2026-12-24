import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');

test('package.json is the standalone MIT package with an exact three peer', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.name, '@seven-lynx/proscenium');
  assert.equal(pkg.version, '0.2.0');
  assert.equal(pkg.private, true);
  assert.equal(pkg.license, 'MIT');
  assert.equal(pkg.type, 'module');
  assert.equal(pkg.sideEffects, false);
  assert.equal(pkg.peerDependencies?.three, '0.188.0');
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.scripts?.test, 'node --test');
  assert.ok(pkg.scripts?.test);
});

test('LICENSE is MIT for seven-lynx', () => {
  const license = read('LICENSE');
  assert.match(license, /^MIT License/);
  assert.match(license, /Copyright \(c\) 2026 seven-lynx/);
  assert.match(license, /THE SOFTWARE IS PROVIDED "AS IS"/);
});

test('README states the product boundaries', () => {
  const readme = read('README.md');
  assert.match(readme, /standalone WebGL2 lifecycle harness/i);
  assert.match(readme, /standalone only, never imported into the seven-lynx-dot-com 25 KB shell/i);
  assert.match(readme, /WebGL2 only/i);
  assert.match(readme, /No WebGL2 = no canvas, DOM stays readable/i);
  assert.match(readme, /118,050 B brotli/i);
  assert.match(readme, /caustic bench/i);
  assert.match(readme, /<= 4\.5 KB brotli/i);
  assert.match(readme, /procedural-first/i);
  assert.match(readme, /loaders stay app-side/i);
  assert.match(readme, /three\/addons\/loaders\/\*/i);
  assert.match(readme, /reduced-motion is a first-class tier/i);
});

test('README records the built demo bytes', () => {
  const readme = read('README.md');
  assert.match(readme, /120,416 B \(WebGL\)/);
  assert.match(readme, /2,679 B \(2D\)/);
  assert.match(readme, /3,530 B brotli/);
  assert.match(readme, /135,289 B brotli/);
  assert.match(readme, /123,099 B brotli/);
  assert.match(readme, /119,766 B brotli/);
  assert.match(readme, /24 checks/);
  assert.match(readme, /\?arm=assets/);
  assert.match(readme, /\?arm=particles/);
});

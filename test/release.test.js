import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const read = (name) => readFileSync(new URL(`../${name}`, import.meta.url), 'utf8');
const pkg = JSON.parse(read('package.json'));
const changelog = read('CHANGELOG.md');
const flat = changelog.replace(/\s+/g, ' ');
const readme = read('README.md');

test('CHANGELOG.md records the package version with a date', () => {
  assert.equal(pkg.version, '0.2.0');
  assert.match(changelog, /^# Changelog$/m);
  assert.match(changelog, /^## \[0\.2\.0\] - 2026-12-23$/m);
  assert.match(changelog, /^## \[0\.1\.0\] - 2026-12-23$/m);
});

test('CHANGELOG.md states the 0.1.0 boundaries', () => {
  assert.match(flat, /not published to npm/i);
  assert.match(flat, /WebGL2 only/i);
  assert.match(flat, /exact peer `three@0\.188\.0`/);
  assert.match(flat, /zero runtime dependencies/i);
  assert.match(flat, /MIT licence/i);
  assert.match(flat, /seven-lynx-dot-com 25 KB shell/);
});

test('CHANGELOG.md records the measured numbers without overstating the GPU', () => {
  assert.match(flat, /123,046 B brotli/);
  assert.match(flat, /3,440 B\s*brotli/);
  assert.match(flat, /118,050 B brotli/);
  assert.match(flat, /11 correctness checks/);
  assert.match(flat, /integrated GPU frame cost is\s*unknown/i);
});

test('CHANGELOG.md 0.2.0 records the current demo bench bytes and check count', () => {
  assert.match(flat, /WebGL 120,416 B, 2D 2,679 B \(total 123,095 B brotli <= 150 KB\)/);
  assert.match(flat, /3,530 B brotli <= 4\.5 KB/);
  assert.match(flat, /assets 135,289 B, post 123,099 B, particles 119,766 B/);
  assert.match(flat, /verify-demo\.mjs --check --headless` passes 24 checks/);
});

test('README links the changelog and names the current version', () => {
  assert.match(readme, /^## Release and version$/m);
  assert.match(readme, /\[CHANGELOG\.md\]\(CHANGELOG\.md\)/);
  assert.match(readme, /`0\.2\.0`/);
  assert.match(readme, /not published to npm in this slice/i);
});

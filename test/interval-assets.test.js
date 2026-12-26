import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const SITE = path.join(ROOT, 'showcase', 'interval');
const ASSETS = path.join(SITE, 'assets');
const MANIFEST = JSON.parse(readFileSync(path.join(ASSETS, 'manifest.json'), 'utf8'));
const DATA = JSON.parse(readFileSync(path.join(SITE, 'content', 'readings.json'), 'utf8'));
const CSS = readFileSync(path.join(SITE, 'styles.css'), 'utf8');

test('two rows, one per asset, and every row names a file that exists at its stated size and hash', () => {
  assert.equal(MANIFEST.site, 'interval');
  assert.equal(MANIFEST.assets.length, 2);
  const required = ['id', 'path', 'sha256', 'bytes', 'type', 'sourceUrl', 'author', 'title',
    'licenseId', 'licenseVersion', 'licenseUrl', 'licenseTextPath', 'retrieved',
    'modifications', 'tool', 'attributionText', 'placement', 'review', 'family'];
  for (const row of MANIFEST.assets) {
    for (const field of required) assert.ok(row[field], `${row.id} has no ${field}`);
    const file = path.join(ROOT, row.path.split('/').join(path.sep));
    const bytes = readFileSync(file);
    assert.equal(bytes.length, row.bytes, `${row.id} byte count`);
    assert.equal(createHash('sha256').update(bytes).digest('hex'), row.sha256, `${row.id} hash`);
    assert.equal(row.type, 'font/woff2');
    assert.equal(row.licenseId, 'OFL-1.1');
    assert.ok(bytes.length < 100000, `${row.id} is over 100 KB`);
  }
});

test('both licences are on disk, are OFL 1.1, and declare no reserved name', () => {
  for (const row of MANIFEST.assets) {
    const text = readFileSync(path.join(ROOT, row.licenseTextPath.split('/').join(path.sep)), 'utf8');
    assert.match(text, /SIL Open Font License, Version 1\.1/);
    assert.equal(/with Reserved Font Name/.test(text), false, `${row.id} declares a reserved name`);
  }
});

test('the colophon licence line is the manifest attribution, so credits cannot drift from assets', () => {
  const expected = MANIFEST.assets.map((row) => row.attributionText).join(' ');
  assert.equal(DATA.log.colophon.licences, expected);
});

test('every file in assets has a row, and the two faces are the whole binary payload', () => {
  const listed = new Set([
    ...MANIFEST.assets.map((row) => row.path.split('/').pop()),
    ...MANIFEST.assets.map((row) => row.licenseTextPath.split('/').pop()),
    'manifest.json',
  ]);
  const onDisk = readdirSync(ASSETS).filter((name) => statSync(path.join(ASSETS, name)).isFile());
  assert.deepEqual(onDisk.sort(), [...listed].sort());
  assert.equal(onDisk.some((name) => /\.(png|jpg|mp3|wav|ogg|hdr|glb)$/i.test(name)), false);
});

test('the stylesheet loads the two subsets with a swap and the axes the design sets', () => {
  assert.match(CSS, /font-family: "Archivo Interval";\s*src: url\("\.\/assets\/archivo-var-subset\.woff2"\)/);
  assert.match(CSS, /font-family: "RobotoMono Interval";\s*src: url\("\.\/assets\/robotomono-var-subset\.woff2"\)/);
  assert.equal((CSS.match(/font-display: swap/g) ?? []).length, 2);
  assert.match(CSS, /font-stretch: 62% 125%/);
  assert.match(CSS, /font-weight: 100 900/);
  assert.match(CSS, /font-stretch: 75%/);
});

test('the two faces are the direction names and not a reserved-name face', () => {
  assert.deepEqual(MANIFEST.assets.map((row) => row.family), ['Archivo Interval', 'RobotoMono Interval']);
  assert.equal(JSON.stringify(MANIFEST).includes('Plex'), false);
});

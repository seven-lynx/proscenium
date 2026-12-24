import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import * as api from '../src/index.js';

const guide = () => readFileSync(new URL('../docs/user-guide.md', import.meta.url), 'utf8');
const readme = () => readFileSync(new URL('../README.md', import.meta.url), 'utf8');

const SECTIONS = [
  'Install',
  'Quick start',
  'Mounting a scene',
  'Lifecycle and tiers',
  'CSS tokens',
  'Director',
  'Demo and verification',
  'Release and boundaries',
];

test('the user guide is in the repository with the required sections', () => {
  const text = guide();
  assert.match(text, /^# Proscenium user guide$/m);
  const lines = text.replace(/\r\n|\r/g, '\n').split('\n');
  for (const heading of SECTIONS) {
    assert.ok(lines.includes(`## ${heading}`), `docs/user-guide.md keeps the ## ${heading} section`);
  }
});

test('the user guide documents every public export', () => {
  const text = guide();
  for (const name of Object.keys(api)) {
    assert.ok(text.includes(name), `docs/user-guide.md documents ${name}`);
  }
});

test('README links the user guide', () => {
  const text = readme();
  const lines = text.replace(/\r\n|\r/g, '\n').split('\n');
  assert.ok(lines.includes('## User guide'), 'README keeps the ## User guide section');
  assert.match(text, /\[user guide\]\(docs\/user-guide\.md\)/i);
});

test('the user guide records the current demo bytes and arms', () => {
  const text = guide();
  assert.match(text, /120,416 B brotli/);
  assert.match(text, /2,679 B\s*brotli/);
  assert.match(text, /123,095 B <= 150 KB/);
  assert.match(text, /3,530 B brotli <= 4\.5 KB/);
  assert.match(text, /135,289 B/);
  assert.match(text, /123,099 B/);
  assert.match(text, /119,766 B/);
  assert.match(text, /24 checks/);
  assert.match(text, /\?arm=assets/);
  assert.match(text, /\?arm=particles/);
});

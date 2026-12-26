import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { renderShell } from '../tools/build-interval.mjs';
import {
  ROUTE_IDS,
  baseFor,
  liveText,
  logRows,
  neighbour,
  pathFor,
  routeFromPath,
  statusText,
} from '../showcase/interval/routes.js';
import { renderStation } from '../showcase/interval/model.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const SITE = path.join(ROOT, 'showcase', 'interval');
const DATA = JSON.parse(readFileSync(path.join(SITE, 'content', 'readings.json'), 'utf8'));
const HTML = readFileSync(path.join(SITE, 'index.html'), 'utf8');
const MAIN = readFileSync(path.join(SITE, 'main.js'), 'utf8');
const CSS = readFileSync(path.join(SITE, 'styles.css'), 'utf8');
const RENDERED = new Map(DATA.stations.map((station) => [station.id, renderStation(station)]));

test('the generated index matches shell.html plus the data file, and carries its title and meta', () => {
  const { html } = renderShell();
  assert.equal(HTML, html);
  assert.match(HTML, new RegExp(`<title>${DATA.title}</title>`));
  assert.match(HTML, new RegExp(`<meta name="description" content="${DATA.meta}">`));
  assert.match(HTML, /<a class="skip" href="#main">Skip to the log<\/a>/);
  assert.match(HTML, /<canvas id="field-canvas" class="field-surface" aria-hidden="true"><\/canvas>/);
  assert.match(HTML, /<div id="live" class="live" role="status" aria-live="polite"><\/div>/);
  for (const station of DATA.stations) {
    assert.equal(HTML.includes(station.headline), false, 'station copy lives in the bundle, not the HTML');
    assert.equal(HTML.includes(station.deck), false);
  }
});

test('five paths resolve, with the log at both ends and the unknown path landing on the log', () => {
  assert.deepEqual(ROUTE_IDS, ['log', 'one', 'two', 'three', 'four']);
  assert.equal(baseFor('/interval/one'), '/interval');
  assert.equal(baseFor('/showcase/interval/index.html'), '/showcase/interval');
  assert.equal(routeFromPath('/interval/', '/interval'), 'log');
  assert.equal(routeFromPath('/interval/one', '/interval'), 'one');
  assert.equal(routeFromPath('/interval/four/', '/interval'), 'four');
  assert.equal(routeFromPath('/interval/nine', '/interval'), 'unknown');
  assert.equal(routeFromPath('/showcase/interval/index.html', '/showcase/interval'), 'log');
  assert.equal(pathFor('/interval', 'log'), '/interval/');
  assert.equal(pathFor('/interval', 'two'), '/interval/two');
  assert.deepEqual(neighbour('one', 'previous', '/interval'), { id: 'log', path: '/interval/' });
  assert.deepEqual(neighbour('one', 'next', '/interval'), { id: 'two', path: '/interval/two' });
  assert.deepEqual(neighbour('four', 'next', '/interval'), { id: 'log', path: '/interval/' });
  assert.deepEqual(neighbour('log', 'next', '/interval'), { id: 'one', path: '/interval/one' });
});

test('the strip prints the station index and hour, never Ready or Skip, and the live region matches', () => {
  assert.equal(statusText(DATA, 'log'), 'Interval / the log');
  assert.equal(statusText(DATA, 'one'), 'Interval / 01 of 04');
  assert.equal(statusText(DATA, 'three'), 'Interval / 03 of 04');
  assert.equal(liveText(DATA, 'two'), 'Station 2 of 4, 10 MHz, the sky.');
  for (const id of ROUTE_IDS) {
    const text = statusText(DATA, id);
    assert.equal(/Ready|Skip/.test(text), false);
  }
});

test('the log rows carry the rendered signature, digit for digit, and link each station', () => {
  const rows = logRows(DATA, RENDERED);
  assert.equal(rows.length, 4);
  assert.deepEqual(rows.map((row) => row.signature), DATA.stations.map((station) => RENDERED.get(station.id).signature));
  assert.deepEqual(rows.map((row) => row.frequency), ['5.000 MHz', '10.000 MHz', '15.000 MHz', '20.000 MHz']);
  assert.deepEqual(rows.map((row) => row.hour), ['05:00', '11:00', '17:00', '23:00']);
});

test('the document routes from one place and moves focus on settle', () => {
  assert.match(MAIN, /history\.pushState/);
  assert.match(MAIN, /history\.replaceState/);
  assert.match(MAIN, /addEventListener\('popstate'/);
  assert.match(MAIN, /function handoff\(node\) \{[^}]*node\.focus\(\{ preventScroll: true \}\)/s);
  assert.match(MAIN, /handoff\(main\.querySelector\('h1'\)\)/);
  assert.match(MAIN, /live\.textContent = liveText/);
  assert.match(MAIN, /prefers-reduced-motion/);
  assert.match(MAIN, /sampleClock/);
  assert.match(MAIN, /body\.classList\.add\('moment'\)/);
});

test('the frame reserves the field box and every control reaches 44 px', () => {
  assert.match(CSS, /--field-left: 488px/);
  assert.match(CSS, /--field-right: 336px/);
  assert.match(CSS, /min-height: 44px/);
  assert.match(CSS, /\.sound \{[^}]*min-width: 88px;/s);
  assert.match(CSS, /\.plate-left \{[^}]*width: 424px;/s);
  assert.match(CSS, /@media \(max-width: 899px\)/);
  assert.match(CSS, /outline: 2px solid var\(--amber\)/);
});

test('the built site is under the byte ceiling and regenerates its index', () => {
  const result = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'build-interval.mjs'), '--check'], {
    cwd: ROOT,
    encoding: 'utf8',
    windowsHide: true,
  });
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
  const total = Number((result.stdout.match(/total brotli (\d+) B/) ?? [])[1]);
  assert.ok(total > 1000 && total < 250000, `total brotli ${total}`);
  assert.match(result.stdout, /index unchanged/);
});

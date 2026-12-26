#!/usr/bin/env node
// The field's behaviour, on the real GPU: the moment opens full-bleed on a first arrival, the
// settled still is a still (two captures 600 ms apart, byte-identical), an idle station issues
// zero animation frames, reduced motion has no moment, and the log's composite draws.
// Writes evidence PNGs under .rundown/evidence/interval/look/.

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { launch } from './lib/browser.mjs';
import { startServer } from './serve-interval.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const OUT = path.join(ROOT, '.rundown', 'evidence', 'interval', 'look');
mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const hash = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

const { server, port } = await startServer(0);
const base = `http://127.0.0.1:${port}`;
const browser = await launch({ width: 1440, height: 900, dpr: 1.75 });
const results = {};
let code = 0;

try {
  // First arrival at station one: the moment runs, then the still holds.
  await browser.navigate(`${base}/interval/one`, { waitFor: 'Boolean(window.__IV__ && window.__IV__.ready)' });
  await sleep(2800);
  results.renderer = await browser.cdp.evaluate('window.__IV__.renderer');
  results.momentRuns = await browser.cdp.evaluate('window.__IV__.momentRuns');
  results.focusAfterLoad = await browser.cdp.evaluate('document.activeElement && document.activeElement.tagName + "#" + document.activeElement.id');
  const framesBefore = await browser.cdp.evaluate('window.__IV__.frames');
  await sleep(1500);
  const framesAfter = await browser.cdp.evaluate('window.__IV__.frames');
  results.idleFrames = framesAfter - framesBefore;
  results.stillA = await browser.screenshot(path.join(OUT, 'one-still-a.png'));
  await sleep(600);
  results.stillB = await browser.screenshot(path.join(OUT, 'one-still-b.png'));
  results.stillEqual = hash(results.stillA) === hash(results.stillB);

  // The ground reaches the plate: the still's own pixels are read back from the drawing buffer,
  // so a column darker than the cab under the figure is a band the eye reads as a layout gap.
  // Station one's echo loop wrote NaN there (0 * Inf) and the GPU painted it black.
  results.ground = await browser.cdp.evaluate(`(() => {
    const canvas = document.getElementById('field-canvas');
    const gl = canvas.getContext('webgl2');
    const row = new Uint8Array(canvas.width * 4);
    gl.readPixels(0, Math.floor(canvas.height * 0.5), canvas.width, 1, gl.RGBA, gl.UNSIGNED_BYTE, row);
    let dark = 0;
    let darkest = null;
    for (let x = 0; x < canvas.width; x += 1) {
      const sum = row[x * 4] + row[x * 4 + 1] + row[x * 4 + 2];
      if (sum < 29) dark += 1;
      if (darkest === null || sum < darkest.sum) darkest = { x, sum };
    }
    return { width: canvas.width, dark, darkest };
  })()`);

  // A repeat arrival is the short tune with no moment.
  const runsBefore = await browser.cdp.evaluate('window.__IV__.momentRuns');
  await browser.cdp.evaluate('window.__IV__.navigate("two")');
  await sleep(2500);
  results.twoRuns = (await browser.cdp.evaluate('window.__IV__.momentRuns')) - runsBefore;
  await browser.screenshot(path.join(OUT, 'two-still.png'));
  const beforeRepeat = await browser.cdp.evaluate('window.__IV__.momentRuns');
  await browser.cdp.evaluate('window.__IV__.navigate("one")');
  await sleep(500);
  results.repeatShowsMoment = await browser.cdp.evaluate('document.body.classList.contains("moment")');
  await sleep(400);
  results.repeatRuns = (await browser.cdp.evaluate('window.__IV__.momentRuns')) - beforeRepeat;

  // A first arrival at three, caught inside the moment: full-bleed field, no plate.
  await browser.cdp.evaluate('window.__IV__.clearVisits(); window.__IV__.navigate("three")');
  await sleep(800);
  results.momentOpen = await browser.cdp.evaluate('document.body.classList.contains("moment")');
  results.momentRect = await browser.cdp.evaluate(`(() => {
    const r = document.getElementById('field-canvas').getBoundingClientRect();
    return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)];
  })()`);
  results.momentPlateOpacity = await browser.cdp.evaluate(`getComputedStyle(document.querySelector('.plate-left')).opacity`);
  await browser.screenshot(path.join(OUT, 'three-moment.png'));
  await sleep(1700);
  await browser.screenshot(path.join(OUT, 'three-still.png'));

  // Reduced motion: no moment, no travel, the still is the only frame.
  await browser.cdp.send('Emulation.setEmulatedMedia', {
    features: [{ name: 'prefers-reduced-motion', value: 'reduce' }],
  });
  const four = await browser.cdp.evaluate('window.__IV__ ? "loaded" : "reload"');
  await browser.navigate(`${base}/interval/four`, { waitFor: 'Boolean(window.__IV__ && window.__IV__.ready)' });
  await sleep(900);
  results.reduced = await browser.cdp.evaluate('window.__IV__.reduced');
  results.reducedMoments = await browser.cdp.evaluate('window.__IV__.momentRuns');
  const reducedFramesBefore = await browser.cdp.evaluate('window.__IV__.frames');
  await sleep(1200);
  results.reducedIdleFrames = (await browser.cdp.evaluate('window.__IV__.frames')) - reducedFramesBefore;
  results.reducedFour = four;
  await browser.screenshot(path.join(OUT, 'four-reduced.png'));
  await browser.cdp.send('Emulation.setEmulatedMedia', { features: [] });

  // The log composite.
  await browser.navigate(`${base}/interval/`, { waitFor: 'Boolean(window.__IV__ && window.__IV__.ready)' });
  await sleep(600);
  results.logRect = await browser.cdp.evaluate(`(() => {
    const r = document.getElementById('field-canvas').getBoundingClientRect();
    return [Math.round(r.width), Math.round(r.height)];
  })()`);
  await browser.screenshot(path.join(OUT, 'log.png'));

  results.consoleErrors = browser.consoleErrors;

  console.log(`check-interval-field  renderer ${results.renderer}`);
  console.log(`  first arrival: moment runs ${results.momentRuns}, focus on load ${results.focusAfterLoad}`);
  console.log(`  idle frames over 1500 ms after settle: ${results.idleFrames}`);
  console.log(`  still: two captures 600 ms apart equal ${results.stillEqual}`);
  console.log(`  ground: ${results.ground.dark} pixel(s) darker than the cab across ${results.ground.width}, darkest ${JSON.stringify(results.ground.darkest)}`);
  console.log(`  repeat arrival: moment shown ${results.repeatShowsMoment}, runs added ${results.repeatRuns}`);
  console.log(`  moment open: ${results.momentOpen}, canvas rect ${JSON.stringify(results.momentRect)}, plate opacity ${results.momentPlateOpacity}`);
  console.log(`  reduced motion: ${results.reduced}, moments ${results.reducedMoments}, idle frames ${results.reducedIdleFrames}`);
  console.log(`  log field ${JSON.stringify(results.logRect)}`);
  console.log(`  evidence ${path.relative(ROOT, OUT)}`);

  const required = {
    'moment runs on first arrival': results.momentRuns === 1,
    'idle frames are zero': results.idleFrames === 0,
    'still is still': results.stillEqual === true,
    'the ground reaches the plate edge': results.ground.dark === 0,
    'a first arrival at two runs its moment once': results.twoRuns === 1,
    'repeat has no moment': results.repeatShowsMoment === false && results.repeatRuns === 0,
    'moment is full bleed': results.momentOpen === true
      && results.momentRect[0] === 0 && results.momentRect[1] === 0
      && results.momentRect[2] === 1440 && results.momentRect[3] === 900,
    'reduced motion has no moment': results.reduced === true && results.reducedMoments === 0 && results.reducedIdleFrames === 0,
    'no console error': results.consoleErrors.length === 0,
  };
  for (const [name, ok] of Object.entries(required)) {
    console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}`);
    if (!ok) code = 1;
  }
} finally {
  await browser.close();
  server.close();
}
process.exitCode = code;

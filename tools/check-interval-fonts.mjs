#!/usr/bin/env node
// Prove the two subset faces load and are the faces the page sets: document.fonts.check for
// both family names after the copy is on screen, plus the used family and stretch of one
// station name and one ledger value. Refuses a software renderer only for the timing rows;
// this probe has no timing row, so it records the renderer and continues.

import { launch } from './lib/browser.mjs';
import { startServer } from './serve-interval.mjs';

const { server, port } = await startServer(0);
const browser = await launch({ width: 1440, height: 900, dpr: 1.75 });
let code = 0;
try {
  await browser.navigate(`http://127.0.0.1:${port}/interval/two`, {
    waitFor: 'Boolean(window.__IV__ && window.__IV__.ready)',
  });
  await browser.cdp.evaluate('window.__IV__.visit("two"); window.__IV__.navigate("two")');
  await new Promise((resolve) => setTimeout(resolve, 900));
  const result = await browser.cdp.evaluate(`(async () => {
    await document.fonts.ready;
    const kicker = document.querySelector('.kicker');
    const value = document.querySelector('.ledger dd');
    const kickerStyle = getComputedStyle(kicker);
    const valueStyle = getComputedStyle(value);
    return {
      archivo: document.fonts.check('600 13px "Archivo Interval"'),
      mono: document.fonts.check('400 13px "RobotoMono Interval"'),
      loaded: [...document.fonts].map((face) => face.family + ' ' + face.status),
      kickerFamily: kickerStyle.fontFamily,
      kickerStretch: kickerStyle.fontStretch,
      valueFamily: valueStyle.fontFamily,
      renderer: window.__IV__.renderer,
      errors: [],
    };
  })()`);
  console.log(`check-interval-fonts  renderer ${result.renderer}`);
  console.log(`  Archivo Interval loaded: ${result.archivo}`);
  console.log(`  RobotoMono Interval loaded: ${result.mono}`);
  console.log(`  faces: ${result.loaded.join(', ')}`);
  console.log(`  station name: ${result.kickerFamily} at stretch ${result.kickerStretch}`);
  console.log(`  ledger value: ${result.valueFamily}`);
  if (!result.archivo || !result.mono) code = 1;
  if (!/Archivo Interval/.test(result.kickerFamily) || !/RobotoMono Interval/.test(result.valueFamily)) code = 1;
  if (browser.consoleErrors.length) {
    console.log(`  console errors: ${browser.consoleErrors.join(' | ')}`);
    code = 1;
  }
} finally {
  await browser.close();
  server.close();
}
process.exitCode = code;

#!/usr/bin/env node
// The sound gate, in real Chrome: no AudioContext before a gesture, exactly one after the press,
// the second press silences it with aria-pressed false and a visible off, a route change keeps
// the one context, a stored on starts on the first page gesture and never on load, and no
// request for a media file is made. The renderer string is recorded.

import { launch } from './lib/browser.mjs';
import { startServer } from './serve-interval.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const { server, port } = await startServer(0);
const base = `http://127.0.0.1:${port}`;
const browser = await launch({ width: 1440, height: 900, dpr: 1 });
const results = {};
let code = 0;

async function press(selector) {
  const rect = await browser.cdp.evaluate(`(() => {
    const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  })()`);
  await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
  await browser.cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
}

try {
  await browser.cdp.send('Network.enable');
  const media = [];
  browser.cdp.on('Network.requestWillBeSent', ({ request }) => {
    if (/\.(mp3|wav|ogg|m4a|flac|aac)$/i.test(request.url)) media.push(request.url);
  });
  await browser.cdp.evaluate(`localStorage.removeItem('interval.sound')`);

  await browser.navigate(`${base}/interval/one`, { waitFor: 'Boolean(window.__IV__ && window.__IV__.ready)' });
  await sleep(2600);
  results.renderer = await browser.cdp.evaluate('window.__IV__.renderer');
  results.before = await browser.cdp.evaluate('window.__IV__.sound');
  results.beforePressed = await browser.cdp.evaluate(`document.querySelector('.sound').getAttribute('aria-pressed')`);

  await press('.sound');
  await sleep(500);
  results.after = await browser.cdp.evaluate('window.__IV__.sound');
  results.afterPressed = await browser.cdp.evaluate(`document.querySelector('.sound').getAttribute('aria-pressed')`);
  results.afterWord = await browser.cdp.evaluate(`document.querySelector('.sound .state').textContent`);

  await press('.sound');
  await sleep(300);
  results.muted = await browser.cdp.evaluate('window.__IV__.sound');
  results.mutedWord = await browser.cdp.evaluate(`document.querySelector('.sound .state').textContent`);

  await press('.sound');
  await sleep(300);
  results.back = await browser.cdp.evaluate('window.__IV__.sound');

  await browser.cdp.evaluate('window.__IV__.navigate("two")');
  await sleep(2600);
  results.routed = await browser.cdp.evaluate('window.__IV__.sound');
  results.routedPressed = await browser.cdp.evaluate(`document.querySelector('.sound').getAttribute('aria-pressed')`);

  // A stored on: no context on load, one on the first page gesture, never autoplay.
  await browser.cdp.evaluate(`localStorage.setItem('interval.sound', 'on')`);
  await browser.navigate(`${base}/interval/three`, { waitFor: 'Boolean(window.__IV__ && window.__IV__.ready)' });
  await sleep(900);
  results.storedBefore = await browser.cdp.evaluate('window.__IV__.sound');
  await browser.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16 });
  await browser.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16 });
  await sleep(500);
  results.storedAfter = await browser.cdp.evaluate('window.__IV__.sound');

  results.media = media;
  results.errors = browser.consoleErrors;

  console.log(`check-interval-audio  renderer ${results.renderer}`);
  console.log(`  before gesture: contexts ${results.before.contexts}, pressed ${results.beforePressed}, gain ${results.before.gain}`);
  console.log(`  after press: contexts ${results.after.contexts}, running ${results.after.running}, gain ${results.after.gain}, pressed ${results.afterPressed}, word ${results.afterWord}`);
  console.log(`  after second press: gain ${results.muted.gain}, pressed ${results.muted.pressed}, word ${results.mutedWord}`);
  console.log(`  after third press: contexts ${results.back.contexts}, on ${results.back.on}`);
  console.log(`  after route change: contexts ${results.routed.contexts}, station ${results.routed.station}, pressed ${results.routedPressed}`);
  console.log(`  stored on: contexts ${results.storedBefore.contexts} before gesture, ${results.storedAfter.contexts} after, on ${results.storedAfter.on}`);
  console.log(`  media requests: ${results.media.length}`);
  const required = {
    'silent before any gesture': results.before.contexts === 0 && results.before.on === false && results.before.gain === 0,
    'pressed false on load': results.beforePressed === 'false',
    'one context after the press': results.after.contexts === 1 && results.after.running === true && results.after.gain > 0.05,
    'pressed true with the visible word on': results.afterPressed === 'true' && results.afterWord === 'on',
    'second press silences and says off': results.muted.gain === 0 && results.muted.pressed === false && results.mutedWord === 'off',
    'context reused across presses': results.back.contexts === 1,
    'context reused across routes': results.routed.contexts === 1 && results.routed.on === true,
    'stored on never starts before a gesture': results.storedBefore.contexts === 0 && results.storedBefore.on === false,
    'first gesture starts a stored on': results.storedAfter.contexts === 1 && results.storedAfter.on === true,
    'no media request': results.media.length === 0,
    'no console error': results.errors.length === 0,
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

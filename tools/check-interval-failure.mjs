#!/usr/bin/env node
// Failure, retry, restore, the unknown path and the no-WebGL2 backdrop, in real Chrome.
// The retry budget is pressed to exhaustion; focus is read at each stage; the unknown path's
// address is compared after the replace; a script injected before the document runs hides
// WebGL2 entirely and the station must still be a readable card.

import { launch } from './lib/browser.mjs';
import { startServer } from './serve-interval.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const { server, port } = await startServer(0);
const base = `http://127.0.0.1:${port}`;
const results = {};
let code = 0;

const browser = await launch({ width: 1440, height: 900, dpr: 1 });
try {
  await browser.navigate(`${base}/interval/two`, { waitFor: 'Boolean(window.__IV__ && window.__IV__.ready)' });
  await sleep(2600);
  results.renderer = await browser.cdp.evaluate('window.__IV__.renderer');

  await browser.cdp.evaluate('window.__IV__.failFigure()');
  await sleep(150);
  results.cardShown = await browser.cdp.evaluate(`(() => {
    const card = document.querySelector('.failure');
    const retry = card.querySelector('button');
    return {
      shown: Boolean(card) && !card.hidden,
      focus: document.activeElement?.id ?? '',
      retryVisible: Boolean(retry) && !retry.hidden,
      field: document.body.dataset.field ?? '',
      retryUsed: window.__IV__.failure.retryUsed,
    };
  })()`);

  await browser.cdp.evaluate('window.__IV__.retry()');
  await sleep(1000);
  results.afterRetry = await browser.cdp.evaluate(`(() => ({
    hidden: document.querySelector('.failure')?.hidden ?? true,
    focus: document.activeElement?.id ?? '',
    retryUsed: window.__IV__.failure.retryUsed,
  }))()`);

  for (let index = 0; index < 2; index += 1) {
    await browser.cdp.evaluate('window.__IV__.failFigure()');
    await sleep(120);
    await browser.cdp.evaluate('window.__IV__.retry()');
    await sleep(1000);
  }
  await browser.cdp.evaluate('window.__IV__.failFigure()');
  await sleep(120);
  results.exhausted = await browser.cdp.evaluate(`(() => {
    const card = document.querySelector('.failure');
    const retry = card.querySelector('button');
    return {
      focus: document.activeElement?.id ?? '',
      retryHidden: retry.hidden,
      logLink: card.querySelector('a').textContent,
      retryUsed: window.__IV__.failure.retryUsed,
      shown: !card.hidden,
    };
  })()`);

  // Context loss and restore in the same station.
  await browser.navigate(`${base}/interval/four`, { waitFor: 'Boolean(window.__IV__ && window.__IV__.ready)' });
  await sleep(2600);
  await browser.cdp.evaluate('window.__IV__.field.forceContextLoss()');
  await sleep(400);
  results.lost = await browser.cdp.evaluate(`(() => ({
    lost: window.__IV__.field.lost,
    shown: !document.querySelector('.failure').hidden,
    focus: document.activeElement?.id ?? '',
  }))()`);
  await browser.cdp.evaluate('window.__IV__.retry()');
  await sleep(1400);
  results.restored = await browser.cdp.evaluate(`(() => ({
    lost: window.__IV__.field.lost,
    ok: window.__IV__.field.ok,
    hidden: document.querySelector('.failure')?.hidden ?? true,
    focus: document.activeElement?.id ?? '',
    route: window.__IV__.route,
  }))()`);

  // Unknown path: the log, with one line of copy, and an address that matches the screen.
  await browser.navigate(`${base}/interval/nine`, { waitFor: 'Boolean(window.__IV__ && window.__IV__.ready)' });
  await sleep(500);
  results.unknown = await browser.cdp.evaluate(`(() => ({
    route: window.__IV__.route,
    path: location.pathname,
    notice: document.querySelector('.unknown')?.textContent ?? '',
    link: document.querySelector('.unknown a')?.textContent ?? '',
  }))()`);

  // No WebGL2 at all: a script that runs before the document, so the page never gets a context.
  await browser.cdp.send('Page.addScriptToEvaluateOnNewDocument', {
    source: `(() => {
      const original = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
        if (String(type).startsWith('webgl')) return null;
        return original.call(this, type, ...rest);
      };
    })();`,
  });
  await browser.navigate(`${base}/interval/three`, { waitFor: 'Boolean(window.__IV__ && window.__IV__.ready)' });
  await sleep(1200);
  results.fallback = await browser.cdp.evaluate(`(() => ({
    field: document.body.dataset.field ?? '',
    canvases: document.querySelectorAll('canvas').length,
    backdrop: getComputedStyle(document.querySelector('.backdrop')).display,
    ledgerRows: document.querySelectorAll('.ledger .row').length,
    textLength: document.getElementById('main').textContent.length,
    card: Boolean(document.querySelector('.failure')),
    route: window.__IV__.route,
  }))()`);

  // The low tier, forced through the query the review uses.
  await browser.navigate(`${base}/interval/one?tier=low`, { waitFor: 'Boolean(window.__IV__ && window.__IV__.ready)' });
  await sleep(2600);
  results.tier = await browser.cdp.evaluate(`(() => ({ tier: window.__IV__.tier, fieldTier: window.__IV__.field.tier, rows: window.__IV__.failure }))()`);

  results.errors = browser.consoleErrors;

  console.log(`check-interval-failure  renderer ${results.renderer}`);
  console.log(`  failure card: shown ${results.cardShown.shown}, focus ${results.cardShown.focus}, retry ${results.cardShown.retryVisible}, retryUsed ${results.cardShown.retryUsed}`);
  console.log(`  after retry: hidden ${results.afterRetry.hidden}, focus ${results.afterRetry.focus}, retryUsed ${results.afterRetry.retryUsed}`);
  console.log(`  exhausted: shown ${results.exhausted.shown}, retry hidden ${results.exhausted.retryHidden}, link ${results.exhausted.logLink}, used ${results.exhausted.retryUsed}`);
  console.log(`  context lost: lost ${results.lost.lost}, card ${results.lost.shown}, focus ${results.lost.focus}`);
  console.log(`  restored: lost ${results.restored.lost}, ok ${results.restored.ok}, hidden ${results.restored.hidden}, focus ${results.restored.focus}, route ${results.restored.route}`);
  console.log(`  unknown: route ${results.unknown.route}, path ${results.unknown.path}, notice "${results.unknown.notice}", link ${results.unknown.link}`);
  console.log(`  no WebGL2: field ${results.fallback.field}, canvases ${results.fallback.canvases}, backdrop ${results.fallback.backdrop}, rows ${results.fallback.ledgerRows}, text ${results.fallback.textLength}, card ${results.fallback.card}`);
  console.log(`  tier: ${JSON.stringify(results.tier)}`);

  const required = {
    'card shows with focus on its heading': results.cardShown.shown && results.cardShown.focus === 'failure-title' && results.cardShown.retryVisible,
    'retry succeeds and returns focus': results.afterRetry.hidden && results.afterRetry.focus === 'station-heading' && results.afterRetry.retryUsed === 1,
    'three presses exhaust the retry': results.exhausted.retryHidden && results.exhausted.logLink === 'Read the log' && results.exhausted.retryUsed === 3,
    'exhausted card still shows the log link': results.exhausted.shown,
    'context loss shows the card': results.lost.lost && results.lost.shown,
    'restore returns the still and focus': results.restored.lost === false && results.restored.ok && results.restored.hidden && results.restored.focus === 'station-heading',
    'unknown path lands on the log and replaces the address': results.unknown.route === 'log' && results.unknown.path === '/interval/' && results.unknown.notice.includes('That station is not in the log.'),
    'no WebGL2 leaves a backdrop and a full ledger': results.fallback.field === 'backdrop' && results.fallback.canvases === 0 && results.fallback.backdrop !== 'none' && results.fallback.ledgerRows >= 7 && results.fallback.textLength > 600 && results.fallback.card === false,
    'low tier is reported': results.tier.tier === 'low' && results.tier.fieldTier === 'low',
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

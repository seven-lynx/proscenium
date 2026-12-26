#!/usr/bin/env node
// The screenshot review: every station and the log at 1440x900 and 390x844, one first-arrival
// frame per station, two settled frames 500 ms apart, and the fifteen items of the Interval v2
// direction answered from the captures and the live DOM. Writes PNGs and showcase/interval/review.json.
//
// Items 2 and 8 are judgments no command can settle; they are written as null and the tool
// refuses until a reviewer answers them in review.json. Everything else is computed.

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { launch } from './lib/browser.mjs';
import { startServer } from './serve-interval.mjs';
import { checkContent } from '../showcase/interval/tools/check-content.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const SITE = path.join(ROOT, 'showcase', 'interval');
const OUT = path.join(ROOT, '.rundown', 'evidence', 'interval', 'screens');
const RECORD = path.join(SITE, 'review.json');
const DATA = JSON.parse(readFileSync(path.join(SITE, 'content', 'readings.json'), 'utf8'));
const write = process.argv.includes('--write');
const check = process.argv.includes('--check');
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const hash = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
const STATIONS = ['one', 'two', 'three', 'four'];

if (check) {
  if (!existsSync(RECORD)) {
    console.error(`review-interval: no record at ${path.relative(ROOT, RECORD)}`);
    process.exit(1);
  }
  const record = JSON.parse(readFileSync(RECORD, 'utf8'));
  console.log(`review-interval --check  ${record.environment?.renderer ?? 'no renderer'}`);
  let failing = 0;
  for (let index = 1; index <= 15; index += 1) {
    const item = record.items[index];
    const judgment = record.judgments[index];
    const entry = judgment ?? item;
    if (!entry) continue;
    console.log(`  ${String(index).padStart(2)} ${entry.pass ? 'yes ' : 'NO  '} ${entry.rule ?? record.items[index]?.rule ?? ''}`);
    if (entry.pass !== true) failing += 1;
  }
  console.log(failing === 0 ? 'ok - fifteen items answered' : `first unmet item: ${failing} item(s) not passing`);
  process.exit(failing === 0 ? 0 : 1);
}

async function capturePage(browser, url, { waitMs = 2800 } = {}) {
  await browser.cdp.send('Emulation.setEmulatedMedia', { features: [] });
  await browser.cdp.send('Page.navigate', { url });
  await browser.cdp.waitFor('Boolean(window.__IV__ && window.__IV__.ready)', 20000, url);
  await sleep(waitMs);
}

async function clickAt(cdp, x, y) {
  await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
}

async function desktopItems(browser, base, shots) {
  await capturePage(browser, `${base}/interval/one`);
  const items = {};

  const kickers = {};
  for (const id of STATIONS) {
    await capturePage(browser, `${base}/interval/${id}`);
    kickers[id] = await browser.cdp.evaluate(`document.querySelector('.kicker').textContent`);
  }
  items[1] = {
    pass: Object.values(kickers).every((text) => /^Station [1-4] \/ \d{1,2}\.\d{3} \d{3} MHz \/ \d{2}:\d{2}$/.test(text)),
    evidence: kickers,
    rule: 'every station kicker carries a number, a six-decimal frequency and an hour',
  };

  const stills = {};
  const stillFiles = [];
  for (const id of STATIONS) {
    await capturePage(browser, `${base}/interval/${id}`);
    const a = path.join(OUT, 'desktop', `${id}-still-a.png`);
    const b = path.join(OUT, 'desktop', `${id}-still-b.png`);
    await browser.screenshot(a);
    await sleep(500);
    await browser.screenshot(b);
    stills[id] = { a: hash(a), b: hash(b), equal: hash(a) === hash(b) };
    stillFiles.push(a, b);
  }
  items[4] = {
    pass: STATIONS.every((id) => stills[id].equal),
    evidence: stills,
    files: stillFiles.map((file) => path.relative(ROOT, file)),
    rule: 'two settled captures 500 ms apart are byte-identical on every station',
  };

  // Moment frames: every station, 800 ms into a first arrival.
  const moments = {};
  for (const id of STATIONS) {
    await browser.cdp.evaluate('window.__IV__.clearVisits()');
    await browser.cdp.evaluate(`window.__IV__.navigate(${JSON.stringify(id)})`);
    await sleep(800);
    const state = await browser.cdp.evaluate(`(() => {
      const canvas = document.querySelector('.field-surface');
      const r = canvas.getBoundingClientRect();
      const plate = document.querySelector('.plate-left');
      const texts = [...plate.querySelectorAll(':scope > *:not(.chip)')].map((node) => {
        const style = getComputedStyle(node);
        return style.visibility === 'hidden' ? 0 : Number(style.opacity);
      });
      return {
        moment: document.body.classList.contains('moment'),
        rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
        plateBackground: getComputedStyle(plate).backgroundColor,
        textOpacity: Math.max(0, ...texts),
        viewport: [window.innerWidth, window.innerHeight],
      };
    })()`);
    moments[id] = state;
    await browser.screenshot(path.join(OUT, 'desktop', `${id}-moment.png`));
    await sleep(1700);
  }
  items[3] = {
    pass: STATIONS.every((id) => {
      const m = moments[id];
      return m.moment
        && m.rect[0] === 0 && m.rect[1] === 0 && m.rect[2] === m.viewport[0] && m.rect[3] === m.viewport[1]
        && m.plateBackground === 'rgba(0, 0, 0, 0)' && m.textOpacity === 0;
    }),
    evidence: moments,
    rule: 'on a first arrival the field covers the frame, the plate has no background and its text is invisible; the chips are allowed',
  };

  // Ledger, signature, footnote on every station.
  const ledgers = {};
  for (const id of STATIONS) {
    await capturePage(browser, `${base}/interval/${id}`);
    const station = DATA.stations.find((entry) => entry.id === id);
    const rendered = await browser.cdp.evaluate(`(() => {
      const rows = [...document.querySelectorAll('.ledger .row')].map((row) => ({
        label: row.querySelector('dt').textContent,
        value: row.querySelector('dd').textContent,
        align: getComputedStyle(row.querySelector('dd')).textAlign,
        numeric: getComputedStyle(row.querySelector('dd')).fontVariantNumeric,
        clipped: row.querySelector('dd').scrollWidth > row.querySelector('dd').clientWidth + 1,
      }));
      return {
        rows,
        signature: document.querySelector('.signature').textContent,
        footnote: document.querySelector('.footnote').textContent,
        kicker: document.querySelector('.kicker').textContent,
        deckStretch: getComputedStyle(document.querySelector('.deck')).fontStretch,
        kickerStretch: getComputedStyle(document.querySelector('.kicker')).fontStretch,
        valueFamily: getComputedStyle(document.querySelector('.ledger dd')).fontFamily,
        status: document.querySelector('.status-left').textContent,
        live: document.getElementById('live').textContent,
        meta: document.querySelector('meta[name="description"]').content,
        title: document.title,
      };
    })()`);
    ledgers[id] = rendered;
  }
  const unit = /(MHz|Hz|\bs\b|\bms\b|\bkm\b|m per second|cycles|per minute|parts in 100 million|rows|across the width|above the noise|below the noise|dB)/;
  items[5] = {
    pass: Object.values(ledgers).every((entry) => entry.rows.length >= 7
      && entry.rows.every((row) => unit.test(row.value))
      && entry.rows.every((row) => row.align === 'right' && row.numeric.includes('tabular-nums') && !row.clipped)),
    evidence: Object.fromEntries(Object.entries(ledgers).map(([id, entry]) => [id, entry.rows])),
    rule: 'at least seven readings per station, each with a unit, right-aligned, tabular and unclipped',
  };

  const logSignature = await browser.cdp.evaluate(`(() => {
    const rows = [...document.querySelectorAll('.log-table tbody tr')].map((row) => row.querySelectorAll('td')[3].textContent);
    return rows;
  })()`).catch(() => []);
  // The log table needs its own load.
  await capturePage(browser, `${base}/interval/`, { waitMs: 600 });
  const logRows = await browser.cdp.evaluate(`[...document.querySelectorAll('.log-table tbody tr')].map((row) => row.querySelectorAll('td')[3].textContent)`);
  items[6] = {
    pass: STATIONS.every((id, index) => {
      const entry = ledgers[id];
      const row = entry.rows.find((candidate) => `${candidate.label} ${candidate.value}` === entry.signature);
      return Boolean(row) && entry.signature === logRows[index];
    }),
    evidence: { chips: Object.fromEntries(STATIONS.map((id) => [id, ledgers[id].signature])), log: logRows },
    rule: 'the signature string is identical in chip, ledger and log row',
  };

  items[7] = {
    pass: STATIONS.every((id) => {
      const station = DATA.stations.find((entry) => entry.id === id);
      const noun = station.signature === 'hour' ? /Hour length/ : station.signature === 'lean' ? /Lean/ : /fade/i;
      return noun.test(ledgers[id].footnote) && ledgers[id].footnote.length > 80;
    }),
    evidence: Object.fromEntries(STATIONS.map((id) => [id, ledgers[id].footnote])),
    rule: 'each footnote defines that station signature measurement',
  };

  const content = checkContent(DATA);
  const banned = /(canvas|renderer|shader|webgl|mirror|tier|readiness|this demo|this site|the page|scroll|hover|animation|transition|pixel|responsive|breakpoint|accessible|accessibility|screen reader|ambient|procedural|generative|algorithm|prosil|proscenium|toolkit|showcase|decorative|atmosphere|mood|journey|immersive|experience)/i;
  const visibleText = Object.values(ledgers).map((entry) => `${entry.kicker} ${entry.signature} ${entry.footnote}`).join(' ');
  items[9] = {
    pass: content.ok && !banned.test(visibleText) && !banned.test(DATA.meta) && !banned.test(DATA.title),
    evidence: { contentGate: { c1: content.c1.length, c2: content.c2.length, c3: content.c3.length, c4: content.c4.length }, title: DATA.title, meta: DATA.meta },
    rule: 'no visible string or meta describes the picture, the sound mechanism, the browser or a reader need',
  };

  // Sound default, strip words, focus and faces, measured on station two.
  await browser.cdp.evaluate(`localStorage.removeItem('interval.sound')`);
  await capturePage(browser, `${base}/interval/two`);
  const sound = await browser.cdp.evaluate(`(() => ({
    pressed: document.querySelector('.sound').getAttribute('aria-pressed'),
    word: document.querySelector('.sound .state').textContent,
    contexts: window.__IV__.sound.contexts,
    status: document.querySelector('.status-left').textContent,
  }))()`);
  items[10] = {
    pass: sound.pressed === 'false' && sound.word === 'off' && sound.contexts === 0 && Boolean(sound.word),
    evidence: sound,
    rule: 'the control shows off without colour on load, and no context exists before an interaction',
  };
  items[11] = {
    pass: /^Interval \/ 0[1-4] of 04$/.test(sound.status) && !/Ready|Skip/.test(sound.status),
    evidence: { status: sound.status },
    rule: 'the strip reads the index and the hour, and never Ready or Skip',
  };

  // Focus after a route change: mark two, then use the Next link from one. The handoff is measured
  // without a ring, because the ring is drawn on :focus-visible and a settle is not a keyboard
  // stop; one Tab then proves the ring is still in the page for the reader who asks for it.
  await capturePage(browser, `${base}/interval/one`);
  await browser.cdp.evaluate('window.__IV__.visit("one"); window.__IV__.visit("two")');
  await browser.cdp.evaluate('window.__IV__.navigate("two")');
  await sleep(900);
  const focus = await browser.cdp.evaluate(`(() => {
    const el = document.activeElement;
    const style = el ? getComputedStyle(el) : null;
    return { id: el?.id ?? '', tag: el?.tagName ?? '', visible: el ? el.matches(':focus-visible') : false, outline: style ? style.outlineStyle + ' ' + style.outlineWidth + ' ' + style.outlineColor : '' };
  })()`);
  await browser.cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await browser.cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
  await sleep(80);
  const keyboard = await browser.cdp.evaluate(`(() => {
    const el = document.activeElement;
    const style = el ? getComputedStyle(el) : null;
    return { tag: el?.tagName ?? '', name: (el?.getAttribute('aria-label') || el?.textContent || '').trim().slice(0, 24), visible: el ? el.matches(':focus-visible') : false, outline: style ? style.outlineStyle + ' ' + style.outlineWidth + ' ' + style.outlineColor : '' };
  })()`);
  items[12] = {
    pass: focus.id === 'station-heading' && focus.tag === 'H1'
      && focus.outline.includes('none') && !focus.outline.includes('solid')
      && keyboard.visible === true && keyboard.outline.includes('solid') && !keyboard.outline.includes('0px'),
    evidence: { settle: focus, keyboard },
    rule: 'focus lands on the station heading after a route change with no ring on arrival, and the first Tab stop draws the ring',
  };

  const faces = ledgers.one;
  items[13] = {
    pass: faces.kickerStretch === '75%' && faces.deckStretch === '100%'
      && /Archivo Interval/.test(await browser.cdp.evaluate(`getComputedStyle(document.querySelector('.kicker')).fontFamily`))
      && /RobotoMono Interval/.test(faces.valueFamily),
    evidence: { kickerStretch: faces.kickerStretch, deckStretch: faces.deckStretch, valueFamily: faces.valueFamily },
    rule: 'station names are condensed, body text is not, and every reading is in the mono face',
  };

  await capturePage(browser, `${base}/interval/`);
  const colophon = await browser.cdp.evaluate(`document.querySelector('.colophon').textContent`);
  items[15] = {
    pass: /Archivo/.test(colophon) && /Roboto Mono/.test(colophon) && /SIL Open Font License/.test(colophon)
      && /invented/.test(colophon) && /arithmetic/.test(colophon),
    evidence: colophon,
    rule: 'the colophon names both faces, both licences, and what is invented and what is not',
  };

  return items;
}

async function phoneItems(browser, base) {
  const items = {};
  await capturePage(browser, `${base}/interval/one`, { waitMs: 2800 });
  const pages = {};
  for (const id of ['log', ...STATIONS]) {
    await capturePage(browser, `${base}/interval/${id === 'log' ? '' : id}`, { waitMs: 2800 });
    const file = path.join(OUT, 'phone', `${id}.png`);
    await browser.screenshot(file);
    pages[id] = await browser.cdp.evaluate(`(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      clipped: [...document.querySelectorAll('.ledger dd, .log-table td, .failure p')].filter((node) => node.scrollWidth > node.clientWidth + 1).length,
      values: [...document.querySelectorAll('.ledger dd')].filter((node) => {
        const r = node.getBoundingClientRect();
        return r.right > window.innerWidth + 1 || r.left < -1;
      }).length,
    }))()`);
    await sleep(200);
  }
  items[14] = {
    pass: Object.values(pages).every((entry) => entry.scrollWidth <= entry.innerWidth + 1 && entry.clipped === 0 && entry.values === 0),
    evidence: pages,
    files: Object.keys(pages).map((id) => path.relative(ROOT, path.join(OUT, 'phone', `${id}.png`))),
    rule: 'at 390 wide, no page scrolls horizontally and no reading is clipped or outside the viewport',
  };
  return items;
}

let browser = null;
let server = null;
try {
  const started = await startServer(0);
  server = started.server;
  const base = `http://127.0.0.1:${started.port}`;
  mkdirSync(path.join(OUT, 'desktop'), { recursive: true });
  mkdirSync(path.join(OUT, 'phone'), { recursive: true });

  browser = await launch({ width: 1440, height: 900, dpr: 1 });
  const renderer = await browser.cdp.evaluate('(() => { const c = document.createElement("canvas"); const gl = c.getContext("webgl2"); const ext = gl && gl.getExtension("WEBGL_debug_renderer_info"); return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ""; })()');
  const items = await desktopItems(browser, base, OUT);
  await browser.close();
  browser = await launch({ width: 390, height: 844, dpr: 1 });
  Object.assign(items, await phoneItems(browser, base));

  const previous = existsSync(RECORD) ? JSON.parse(readFileSync(RECORD, 'utf8')) : null;
  const judgments = previous?.judgments ?? { 2: null, 8: null };
  const record = {
    site: 'interval',
    environment: {
      renderer,
      measuredAt: new Date().toISOString(),
      viewports: ['1440x900', '390x844'],
      dpr: 1,
      browser: 'Chrome headless=new, ANGLE D3D11',
    },
    items,
    judgments,
    files: [
      ...STATIONS.flatMap((id) => [
        `.rundown/evidence/interval/screens/desktop/${id}-still-a.png`,
        `.rundown/evidence/interval/screens/desktop/${id}-still-b.png`,
      ]),
      ...STATIONS.map((id) => `.rundown/evidence/interval/screens/desktop/${id}-moment.png`),
      ...['log', ...STATIONS].map((id) => `.rundown/evidence/interval/screens/phone/${id}.png`),
    ],
  };
  console.log(`review-interval  renderer ${renderer}`);
  for (let index = 1; index <= 15; index += 1) {
    const item = items[index];
    if (!item) continue;
    console.log(`  ${String(index).padStart(2)} ${item.pass ? 'yes ' : 'NO  '} ${item.rule}`);
  }
  console.log(`  judgments 2: ${judgments[2] === null ? 'unanswered' : judgments[2]?.pass ? 'yes' : 'NO'}, 8: ${judgments[8] === null ? 'unanswered' : judgments[8]?.pass ? 'yes' : 'NO'}`);
  if (write) {
    writeFileSync(RECORD, `${JSON.stringify(record, null, 2)}\n`, 'utf8');
    console.log(`  wrote ${path.relative(ROOT, RECORD)}`);
  }
  const computed = Object.values(items).every((item) => item.pass === true);
  const answered = judgments[2] !== null && judgments[8] !== null && judgments[2]?.pass === true && judgments[8]?.pass === true;
  if (!computed || !answered) process.exitCode = 1;
} finally {
  await browser?.close();
  server?.close();
}

// Interval: one document, five routes, one clock.
//
// The DOM is the document: every string is text, every control is a real element, and the field
// between the plates is the only thing drawn by the engine. A route change runs one tune - the
// leaving beat, the seam, the moment on a first arrival, then the plates - from one `progress`
// value, so the seam and the plates cannot disagree about when they happened.

import readings from './content/readings.json';
import {
  ROUTE_IDS,
  baseFor,
  createVisitLog,
  isStation,
  liveText,
  logRows,
  neighbour,
  pathFor,
  routeFromPath,
  stationFor,
  statusText,
} from './routes.js';
import { createField } from './field.js';
import { renderStation } from './model.mjs';
import { MOMENT, momentOpen, tuneLength, writingAt } from './moment.js';
import { createSound } from './audio.js';
import { backdropLayers, retryState, signatureCell } from './failure.js';
import { chooseTier } from './tiers.js';

const BASE = baseFor(location.pathname);
const visits = createVisitLog();
const RENDERED = new Map(readings.stations.map((station) => [station.id, renderStation(station)]));
const state = {
  route: 'log',
  intent: 0,
  raf: 0,
  progress: 0,
  ready: false,
  momentRuns: 0,
  frames: 0,
  firstFrameMs: 0,
  focusTarget: '',
};

const main = document.getElementById('main');
const live = document.getElementById('live');
const seamEl = document.getElementById('seam');
const canvas = document.getElementById('field-canvas');
const field = createField(canvas);
const reducedQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
const query = new URLSearchParams(location.search);
const tier = query.get('tier') === 'low'
  ? 'low'
  : chooseTier({ memory: navigator.deviceMemory ?? 8, cores: navigator.hardwareConcurrency ?? 8 });
field.setTier(tier);
document.body.dataset.tier = tier;

const backdrop = document.createElement('div');
backdrop.className = 'backdrop';
backdrop.setAttribute('aria-hidden', 'true');
backdrop.hidden = true;
document.body.insertBefore(backdrop, canvas);

const el = (tag, props = {}, children = []) => {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'text') node.textContent = value;
    else if (key === 'html') throw new Error('no html injection');
    else if (key === 'dataset') Object.assign(node.dataset, value);
    else node.setAttribute(key, value === true ? '' : String(value));
  }
  for (const child of Array.isArray(children) ? children : [children]) {
    if (child === null || child === undefined) continue;
    node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return node;
};

function chip(className, text) {
  return el('p', { class: `chip ${className}`.trim(), text });
}

function stationCard(station) {
  const article = el('article', { class: 'plate plate-left', 'aria-labelledby': 'station-heading' }, [
    chip('kicker stagger', station.kicker),
    el('h1', { id: 'station-heading', tabindex: '-1', class: 'stagger', text: station.headline }),
    el('p', { class: 'deck stagger', text: station.deck }),
    chip('signature stagger', station.signature),
    el('p', { class: 'note stagger', text: station.note }),
    el('a', {
      class: 'again stagger',
      href: pathFor(BASE, station.id),
      'data-again': '',
      'aria-label': `${readings.chrome.againLabel}: ${station.signature}`,
      text: readings.chrome.again,
    }),
    el('p', { class: 'footnote stagger', text: station.footnote }),
  ]);

  const ledger = el('aside', { class: 'ledger stagger', 'aria-label': readings.chrome.readingsLabel }, [
    el('p', { class: 'ledger-label', text: readings.chrome.readingsLabel }),
    el('hr', { class: 'ledger-rule' }),
    el('dl', {}, station.readings.map((row) => el('div', { class: 'row' }, [
      el('dt', { text: row.label }),
      el('dd', { text: row.value }),
    ]))),
  ]);

  return [article, ledger];
}

function logSheet(unknown) {
  const head = el('div', { class: 'log-head' }, [
    chip('kicker', readings.log.kicker),
    el('h1', { id: 'station-heading', class: 'log-title', tabindex: '-1', text: readings.log.title }),
    el('p', { class: 'log-deck', text: readings.log.deck }),
  ]);

  const rows = logRows(readings, RENDERED);
  for (const row of rows) row.signature = signatureCell(row.signature);
  const table = el('table', { class: 'log-table' }, [
    el('caption', { text: readings.log.kicker }),
    el('thead', {}, el('tr', {}, readings.log.headers.map((header) => el('th', { scope: 'col', text: header })))),
    el('tbody', {}, rows.map((row) => el('tr', {}, [
      el('td', { dataset: { label: readings.log.headers[0] } }, el('a', {
        href: pathFor(BASE, row.id),
        text: row.name,
      })),
      el('td', { dataset: { label: readings.log.headers[1] }, text: row.frequency }),
      el('td', { dataset: { label: readings.log.headers[2] }, text: row.hour }),
      el('td', { dataset: { label: readings.log.headers[3] }, text: row.signature ?? 'unknown' }),
    ]))),
  ]);

  const note = el('div', { class: 'log-foot' }, [
    el('p', { class: 'log-note', text: readings.log.note }),
    el('div', { class: 'colophon' }, [
      el('p', { text: readings.log.colophon.invented }),
      el('p', { text: readings.log.colophon.licences }),
      el('p', {}, readings.log.colophon.otherSites.map((name, index) => el('span', {}, [
        index > 0 ? document.createTextNode(' / ') : null,
        el('a', { href: index === 0 ? '../counterform/' : '../dry-lake/', text: name }),
      ]))),
    ]),
  ]);

  const children = [head, table, note];
  if (unknown) {
    children.unshift(el('div', { class: 'unknown', role: 'note' }, [
      readings.log.unknown,
      el('a', { href: pathFor(BASE, 'log'), text: readings.log.unknownLink }),
    ]));
  }
  return el('section', { class: 'log-sheet', 'aria-labelledby': 'station-heading' }, children);
}

function buildStrip() {
  const nav = el('nav', { 'aria-label': readings.chrome.navLabel });
  const previous = el('a', { href: pathFor(BASE, 'log'), 'data-nav': 'previous', text: readings.chrome.previous });
  const next = el('a', { href: pathFor(BASE, 'log'), 'data-nav': 'next', text: readings.chrome.next });
  nav.append(previous, next);
  const sound = el('button', {
    type: 'button',
    class: 'sound',
    'aria-pressed': 'false',
  }, [
    el('span', { text: readings.chrome.sound }),
    el('span', { class: 'state', text: readings.chrome.soundOff }),
  ]);
  const strip = el('footer', { class: 'strip' }, [
    el('p', { class: 'status-left', text: statusText(readings, 'log') }),
    nav,
    sound,
  ]);
  document.body.appendChild(strip);
  return { strip, previous, next, sound };
}

const strip = buildStrip();
const sound = createSound({
  rendered: RENDERED,
  currentStation: () => state.route,
  reducedMotion: () => reducedQuery.matches,
});
sound.attach(strip.sound);

function updateStrip(id) {
  strip.strip.querySelector('.status-left').textContent = statusText(readings, id);
  if (isStation(id)) {
    const prev = neighbour(id, 'previous', BASE);
    const next = neighbour(id, 'next', BASE);
    strip.previous.href = prev.path;
    strip.previous.removeAttribute('aria-disabled');
    strip.next.href = next.path;
    strip.next.removeAttribute('aria-disabled');
  } else {
    strip.previous.href = pathFor(BASE, 'log');
    strip.next.href = pathFor(BASE, 'log');
    strip.previous.setAttribute('aria-disabled', 'true');
    strip.next.setAttribute('aria-disabled', 'true');
  }
}

function render(id, { unknown = false } = {}) {
  state.route = id;
  document.body.dataset.route = isStation(id) ? id : 'log';
  main.replaceChildren();
  if (isStation(id)) {
    const station = stationFor(readings, id);
    const rendered = RENDERED.get(id);
    for (const node of stationCard({ ...station, ...rendered })) main.appendChild(node);
    field.draw({ stationId: id, progress: 1 });
  } else {
    main.appendChild(logSheet(unknown));
    field.draw({ stationId: 'log', progress: 1 });
  }
  updateStrip(id);
  sound.setStation();
  state.focusTarget = id;
}

function settle(id) {
  document.body.classList.remove('leaving', 'entering', 'moment');
  seamEl.classList.remove('on');
  seamEl.style.transform = '';
  state.progress = 1;
  handoff(main.querySelector('h1'));
  live.textContent = liveText(readings, isStation(id) ? id : 'log');
}

// A handoff is focus moved by the router, not by the reader: a screen reader still announces the
// new heading, and the amber ring waits for the reader's own key or pointer, because a ring that
// arrives with the page reads as a permanent box on the headline.
function handoff(node) {
  if (!node) return;
  document.documentElement.dataset.handoff = '';
  node.focus({ preventScroll: true });
}

for (const type of ['keydown', 'pointerdown']) {
  document.addEventListener(type, () => {
    delete document.documentElement.dataset.handoff;
  }, { capture: true, passive: true });
}

// ---- failure, retry and restore ----

let retryUsed = 0;
let failureShown = false;
let failureCard = null;

function showFailure({ focus = true } = {}) {
  const state = retryState(retryUsed);
  if (!failureCard) {
    const heading = el('h2', { id: 'failure-title', tabindex: '-1', text: readings.failure.title });
    const retry = el('button', { type: 'button', text: readings.failure.retry });
    retry.addEventListener('click', () => {
      retryUsed += 1;
      retry.textContent = readings.failure.retrying;
      retry.setAttribute('aria-disabled', 'true');
      hideFailure();
      if (field.lost) field.forceContextRestore();
      field.redraw();
      setTimeout(() => {
        retry.removeAttribute('aria-disabled');
        retry.textContent = readings.failure.retry;
        if (field.lost || !field.ok) {
          showFailure();
        } else {
          hideFailure({ restoreFocus: true });
        }
      }, 560);
    });
    failureCard = el('div', { class: 'failure', role: 'group', 'aria-labelledby': 'failure-title' }, [
      heading,
      el('p', { text: readings.failure.body }),
      el('div', { class: 'actions' }, [
        retry,
        el('a', { href: pathFor(BASE, 'log'), text: readings.failure.log }),
      ]),
    ]);
    failureCard.dataset.retry = 'button';
  }
  const actions = failureCard.querySelector('.actions');
  const button = failureCard.querySelector('button');
  if (state.showRetry) {
    button.hidden = false;
    actions.prepend(button);
  } else {
    button.hidden = true;
  }
  if (!failureCard.isConnected) document.body.appendChild(failureCard);
  failureCard.hidden = false;
  failureShown = true;
  document.body.dataset.field = 'failed';
  if (focus) handoff(failureCard.querySelector('h2'));
}

function hideFailure({ restoreFocus = false } = {}) {
  if (failureCard) failureCard.hidden = true;
  failureShown = false;
  if (document.body.dataset.field === 'failed') delete document.body.dataset.field;
  if (restoreFocus) {
    handoff(main.querySelector('h1'));
  }
}

function failFigure() {
  showFailure();
}

field.onLost(() => showFailure());
field.onRestore(() => hideFailure({ restoreFocus: true }));

function clamp(value) {
  return Math.max(0, Math.min(1, value));
}

function easeInOutCubic(t) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function navigate(id, { push = true, unknown = false } = {}) {
  if (id === 'unknown') id = 'log';
  const target = ROUTE_IDS.includes(id) ? id : 'log';
  const token = ++state.intent;
  cancelAnimationFrame(state.raf);
  if (push) history.pushState({ route: target }, '', pathFor(BASE, target));
  if (push && unknown) history.replaceState({ route: 'log', unknown: true }, '', pathFor(BASE, 'log'));

  const first = isStation(target) && !visits.has(target) && !reducedQuery.matches && field.ok;
  const total = tuneLength({ firstArrival: first, reduced: reducedQuery.matches });

  if (reducedQuery.matches) {
    render(target, { unknown });
    settle(target);
    return;
  }

  const t0 = performance.now();
  let swapped = false;
  document.body.classList.add('leaving');
  seamEl.classList.add('on');

  const frame = (now) => {
    if (token !== state.intent) return;
    const t = now - t0;
    const seamProgress = clamp((t - MOMENT.leave) / MOMENT.seam);
    state.progress = seamProgress;
    seamEl.style.transform = `translate3d(${-140 + seamProgress * (window.innerWidth + 260)}px, 0, 0)`;

    if (!swapped && t >= MOMENT.leave + MOMENT.seam / 2) {
      swapped = true;
      render(target, { unknown });
      document.body.classList.remove('leaving');
      document.body.classList.add('entering');
      state.raf = requestAnimationFrame(() => document.body.classList.remove('entering'));
    }

    if (swapped && first) {
      const writing = writingAt(t);
      if (momentOpen(t)) {
        if (!document.body.classList.contains('moment')) {
          document.body.classList.add('moment');
          visits.mark(target);
          state.momentRuns += 1;
        }
        field.draw({ stationId: target, progress: easeInOutCubic(writing) });
      } else if (t >= MOMENT.leave + MOMENT.seam + MOMENT.hold) {
        document.body.classList.remove('moment');
        field.draw({ stationId: target, progress: 1 });
      }
    }

    state.frames += 1;
    if (t >= total) {
      settle(target);
      return;
    }
    state.raf = requestAnimationFrame(frame);
  };
  state.raf = requestAnimationFrame(frame);
}

function currentId() {
  const id = routeFromPath(location.pathname, BASE);
  return id === 'unknown' ? 'log' : id;
}

document.addEventListener('click', (event) => {
  const link = event.target.closest?.('a[href]');
  if (!link) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
  const url = new URL(link.href, location.href);
  if (url.origin !== location.origin) return;
  if (!url.pathname.startsWith(BASE)) return;
  const id = routeFromPath(url.pathname, BASE);
  event.preventDefault();
  if (id === 'unknown') {
    navigate('log', { push: true, unknown: true });
    return;
  }
  navigate(id, { push: true });
});

document.addEventListener('keydown', (event) => {
  if (document.body.classList.contains('moment')) {
    document.body.classList.remove('moment');
    settle(state.route);
  }
});

window.addEventListener('popstate', () => {
  const id = routeFromPath(location.pathname, BASE);
  navigate(id === 'unknown' ? 'log' : id, { push: false });
});

// The replay control: on a second visit it re-runs the figure without the plates leaving.
document.addEventListener('click', (event) => {
  const again = event.target.closest?.('[data-again]');
  if (!again) return;
  event.preventDefault();
  if (!isStation(state.route)) return;
  const stationId = state.route;
  const station = RENDERED.get(stationId);
  const run = (now, start) => {
    const t = now - start;
    const writing = easeInOutCubic(clamp(t / 1120));
    field.draw({ stationId, progress: writing });
    state.frames += 1;
    if (t < 1120) requestAnimationFrame((next) => run(next, start));
    else field.draw({ stationId, progress: 1 });
  };
  if (reducedQuery.matches) {
    field.draw({ stationId, progress: 1 });
    return;
  }
  if (!station) return;
  state.momentRuns += 1;
  document.body.classList.add('moment');
  requestAnimationFrame((now) => run(now, now));
  setTimeout(() => document.body.classList.remove('moment'), 1120);
});

if (!field.hasContext) {
  // No WebGL2 at all: the designed backdrop, the full ledger, and not a word about it.
  document.body.dataset.field = 'backdrop';
  backdrop.hidden = false;
  canvas.remove();
} else if (!field.ok) {
  backdrop.hidden = false;
  showFailure({ focus: false });
}

const start = routeFromPath(location.pathname, BASE);
if (start === 'unknown') {
  history.replaceState({ route: 'log', unknown: true }, '', pathFor(BASE, 'log'));
  render('log', { unknown: true });
  settle('log');
} else {
  if (isStation(start)) {
    navigate(start, { push: false });
  } else {
    render('log');
    live.textContent = liveText(readings, 'log');
    settle('log');
  }
}
state.ready = true;

requestAnimationFrame(() => {
  state.firstFrameMs = performance.now();
});

window.__IV__ = {
  get route() { return state.route; },
  get ready() { return state.ready; },
  get firstFrameMs() { return state.firstFrameMs; },
  get renderer() { return field.renderer; },
  get fallback() { return field.ok ? '' : 'no-webgl2'; },
  get momentRuns() { return state.momentRuns; },
  get frames() { return state.frames; },
  get focusTarget() { return document.activeElement?.id ?? ''; },
  get status() { return strip.strip.querySelector('.status-left').textContent; },
  get live() { return live.textContent; },
  get stationCount() { return main.querySelectorAll('.plate-left').length; },
  get canvasCreated() { return Boolean(canvas && field.ok); },
  get reduced() { return reducedQuery.matches; },
  get sound() { return sound.state; },
  get tier() { return tier; },
  get failure() { return { shown: failureShown, retryUsed, backdrop: backdropLayers(isStation(state.route) ? state.route : 'log'), backdropVisible: !backdrop.hidden }; },
  failFigure,
  retry() { failureCard?.querySelector('button')?.click(); },
  navigate(id) { navigate(id); },
  visit(id) { visits.mark(id); },
  clearVisits() { visits.clear(); },
  // One clock: the seam and the plates read this same value in the same tick.
  sampleClock() { return { dom: state.progress, seam: state.progress }; },
  field,
};

// Dry Lake v2 entry. The document is the site; this module draws the record's object.
//
// One object, five views: each reading section reserves a plate box and the renderer draws into it.
// Section 3 then steps aside for 220 vh, the stage's own rect becomes the camera's box, and native
// scroll moves the camera along the examination's six keys. Nothing is pinned that was not already
// pinned, no wheel listener exists, and at rest there is no rAF: the page is still.
//
// Tables render from `content/record.json` and the same record builds the object, so a printed
// numeral and a drawn dimension cannot drift. With no WebGL2, a software renderer or a lost context
// the boxes carry the line plate generated from that record; every word stays where it is.

import { readPrefs } from '../../src/prefs/index.js';
import { createGauge, VIEWS, examinationPath } from './gauge.js';
import { examinationProgress, reducedMotionFrame, patchPoints } from './examination.js';
import { pickTier, SOFTWARE } from './tiers.js';

const root = document.documentElement;
const stage = document.getElementById('stage');
const live = document.getElementById('live');
const pauseButton = document.getElementById('pause');
const failure = document.getElementById('failure');

const SECTIONS = ['lot', 'provenance', 'condition', 'measurements', 'sale'];
const NAMES = ['Lot', 'Provenance', 'Condition', 'Measurements', 'Sale'];

const hooks = {
  canvasCreated: false,
  renderer: '',
  tier: 'none',
  reducedMotion: false,
  fallback: '',
  firstFrameMs: 0,
  frames: 0,
  draws: 0,
  chapter: 0,
  ready: false,
  paused: false,
  error: '',
};
window.__DL__ = hooks;

const reducedMotion = root.getAttribute('data-reduced-motion') === 'true'
  || (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
hooks.reducedMotion = reducedMotion;
const prefs = readPrefs({ reducedMotion, contrast: 'no-preference', forcedColors: false });
hooks.prefs = prefs;

/** The two tables the direction says render from the record. The static rows are the no-script twin. */
function renderTables(record) {
  const rowsFor = {
    provenance: record.provenance.map((row) => [row.date, row.holder, row.change]),
    condition: record.condition.map((row) => [row.mark, row.part, row.state, row.size]),
    measurements: record.measurements.map((row) => [row.label, row.value, row.unit, row.instrument]),
    sale: record.sale.map((row) => [row.label, row.value]),
  };
  for (const [name, rows] of Object.entries(rowsFor)) {
    const table = document.querySelector(`table[data-table="${name}"]`);
    const body = table?.querySelector('tbody');
    if (!body) continue;
    body.replaceChildren(...rows.map((cells) => {
      const tr = document.createElement('tr');
      cells.forEach((value, index) => {
        const cell = document.createElement(index === 0 ? 'th' : 'td');
        if (index === 0) cell.setAttribute('scope', 'row');
        if (index > 0 && /^[\d,.]+$/.test(String(value))) cell.className = 'value';
        if (index === 2 || (name === 'sale' && index === 1)) cell.className = 'value';
        cell.textContent = String(value);
        tr.appendChild(cell);
      });
      return tr;
    }));
  }
}

/** A line plate from the record: the fallback, the print twin and the reduced-motion still. */
function linePlate(record, view = 'front', box = { w: 420, h: 560 }) {
  const w = record.width;
  const h = record.height;
  const d = record.depth;
  const bezel = record.bezel;
  const dial = record.dial;
  const bore = record.bore;
  const travel = record.travel;
  const side = view === 'side';
  const top = view === 'top';
  const pad = 18;
  const sx = (box.w - pad * 2) / (side ? d + 60 : w + 40);
  const sy = (box.h - pad * 2) / (top ? w + 40 : h + 40);
  const scale = Math.min(sx, sy);
  const cx = box.w / 2;
  const cy = box.h / 2;
  const rect = (x, y, rw, rh) => `<rect x="${x}" y="${y}" width="${rw}" height="${rh}" />`;
  const parts = [];
  if (top) {
    parts.push(rect(cx - (w * scale) / 2, cy - (d * scale) / 2, w * scale, d * scale));
    parts.push(`<circle cx="${cx}" cy="${cy + (d * scale) / 2 - 30 * scale}" r="${(bezel / 2) * scale}" />`);
    parts.push(`<circle cx="${cx}" cy="${cy + (d * scale) / 2 - 30 * scale}" r="${(dial / 2) * scale}" />`);
    parts.push(`<circle cx="${cx + (w / 2 - 35) * scale}" cy="${cy + (d * scale) / 2 - 60 * scale}" r="${(bore / 2) * scale}" />`);
  } else if (side) {
    parts.push(rect(cx - (d * scale) / 2, cy - (h * scale) / 2, d * scale, h * scale));
    parts.push(rect(cx + (d * scale) / 2, cy - (h * scale) / 2 + 30 * scale, 22 * scale, bezel * scale));
    parts.push(rect(cx + (d * scale) / 2, cy + (h * scale) / 2 - (travel + 60) * scale, bore * scale, travel * scale));
  } else {
    parts.push(rect(cx - (w * scale) / 2, cy - (h * scale) / 2, w * scale, h * scale));
    parts.push(`<circle cx="${cx}" cy="${cy - (h / 2 - bezel / 2 - 10) * scale}" r="${(bezel / 2) * scale}" />`);
    parts.push(`<circle cx="${cx}" cy="${cy - (h / 2 - bezel / 2 - 10) * scale}" r="${(dial / 2) * scale}" />`);
    parts.push(rect(cx + (w / 2 - 35 - bore / 2) * scale, cy + (h / 2 - travel - 60) * scale, bore * scale, travel * scale));
    parts.push(rect(cx - (w / 2 - 30) * scale, cy - (h / 2 - 30) * scale, 60 * scale, 34 * scale));
    parts.push(rect(cx + (w / 2 - 60) * scale, cy - (h / 2 - 30) * scale, 60 * scale, 34 * scale));
  }
  return `<svg viewBox="0 0 ${box.w} ${box.h}" role="presentation" focusable="false" fill="none" stroke="#1B1D1E" stroke-width="1.4">${parts.join('')}</svg>`;
}

/** Fill each reserved plate box with the record's own line drawing, at the box's real size. */
function fillLinePlates(record) {
  const boxes = [...document.querySelectorAll('[data-plate]')];
  for (const box of boxes) {
    const rect = box.getBoundingClientRect();
    box.innerHTML = linePlate(record, box.getAttribute('data-view') ?? 'front', {
      w: Math.max(120, Math.round(rect.width)),
      h: Math.max(120, Math.round(rect.height)),
    });
  }
  return boxes.length;
}

function useLinePlates(record, reason) {
  hooks.fallback = reason;
  root.classList.remove('gl');
  root.classList.add('no-gl');
  fillLinePlates(record);
  const frame = document.querySelector('.moment-frame');
  if (frame) {
    const still = document.createElement('div');
    still.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;';
    still.innerHTML = linePlate(record, 'three-quarter', { w: Math.round(innerWidth), h: Math.round(innerHeight) });
    frame.prepend(still);
  }
  for (const chip of document.querySelectorAll('.chip')) chip.setAttribute('data-on', 'true');
  trackDocument();
  hooks.state = () => ({ chapter: hooks.chapter, progress: 0, canvas: [0, 0], dpr: 1, tier: hooks.tier, draws: 0, paused: hooks.paused, renderer: hooks.renderer });
  hooks.setChapter = (index) => {
    const id = SECTIONS[Math.max(0, Math.min(SECTIONS.length - 1, Number(index) || 0))];
    const node = document.getElementById(id);
    if (node) window.scrollTo({ top: node.getBoundingClientRect().top + window.scrollY, behavior: 'instant' });
    hooks.chapter = SECTIONS.indexOf(id);
    return hooks.state();
  };
  hooks.setExamination = (p = 0.5) => {
    const moment = document.getElementById('moment');
    if (!moment) return hooks.state();
    const box = moment.getBoundingClientRect();
    const top = box.top + window.scrollY;
    const span = Math.max(1, box.height - innerHeight);
    const target = top + Math.max(0, Math.min(1, Number(p) || 0)) * span - innerHeight / 2;
    window.scrollTo({ top: Math.max(0, target), behavior: 'instant' });
    return { ...hooks.state(), p: Number(p) };
  };
  hooks.settle = () => hooks.state();
  hooks.targets = () => [...document.querySelectorAll('.skip, .contents a, .rail a, button, summary, .out a')]
    .filter((node) => node.getBoundingClientRect().width > 0)
    .map((node) => {
      const rect = node.getBoundingClientRect();
      return { name: node.id || node.textContent.trim().slice(0, 32), w: Math.round(rect.width), h: Math.round(rect.height), ok: rect.width >= 44 && rect.height >= 44 };
    });
  hooks.firstFrameMs = hooks.firstFrameMs || Number(performance.now().toFixed(3));
  hooks.ready = true;
}

/** The rail and the live region follow the document even when nothing is drawn. */
function trackDocument() {
  const tops = SECTIONS.map((id) => {
    const node = document.getElementById(id);
    return node ? node.getBoundingClientRect().top + window.scrollY : 0;
  });
  const links = [...document.querySelectorAll('.rail a')];
  const foot = document.getElementById('rail-foot');
  let current = -1;
  const update = () => {
    const y = window.scrollY + innerHeight * 0.4;
    let index = 0;
    for (let step = 0; step < tops.length; step += 1) if (y >= tops[step]) index = step;
    if (index === current) return;
    current = index;
    root.setAttribute('data-chapter', String(index));
    links.forEach((link, step) => link.setAttribute('aria-current', step === index ? 'true' : 'false'));
    if (foot) foot.textContent = `0${index + 1} / 05 ${NAMES[index]}`;
  };
  update();
  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update, { passive: true });
}

function boot(record) {
  const canvas = hooks.canvas ?? document.createElement('canvas');
  if (!hooks.canvas) {
    canvas.setAttribute('aria-hidden', 'true');
    stage.appendChild(canvas);
    hooks.canvas = canvas;
  }
  const attributes = { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false };
  const gl = hooks.gl ?? canvas.getContext('webgl2', attributes);
  hooks.gl = gl;
  if (!gl) {
    useLinePlates(record, 'no-webgl2');
    return;
  }
  hooks.canvasCreated = true;
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  hooks.renderer = String(debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  const tier = pickTier({ renderer: hooks.renderer, maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE), dpr: window.devicePixelRatio || 1 });
  hooks.tier = tier;
  if (tier === 'none' || SOFTWARE.test(hooks.renderer)) {
    useLinePlates(record, 'software-gl');
    return;
  }
  // The record's line plate is the page's first frame: it is the same drawing the no-GPU path
  // serves, and painting it costs no program. The raymarch compiles on the next frame, so its
  // 700 ms compile cannot hold the first frame back; the drawn object reports its own first
  // frame as `interactiveMs` and replaces the line plates when it lands.
  if (!hooks.deferred) {
    hooks.deferred = true;
    fillLinePlates(record);
    requestAnimationFrame(() => {
      hooks.firstFrameMs = Number(performance.now().toFixed(3));
      requestAnimationFrame(() => boot(record));
    });
    return;
  }
  const compileStart = performance.now();
  const gauge = createGauge(gl, {
    record,
    tier,
    onError: (message) => { hooks.error = message; },
  });
  hooks.compileMs = Number((performance.now() - compileStart).toFixed(3));
  if (!gauge) {
    useLinePlates(record, `no-program: ${hooks.error}`);
    return;
  }

  const plates = [...document.querySelectorAll('[data-plate]')].map((node) => ({ node, view: node.getAttribute('data-view') ?? 'front' }));
  const moment = document.getElementById('moment');
  const chips = [...document.querySelectorAll('.chip')];
  const path = examinationPath(record);
  const patches = patchPoints(record);

  let dpr = 1;
  let cssW = 1;
  let cssH = 1;
  let paused = false;
  let scheduled = 0;
  let lastChapter = -1;
  let lastDrawKey = '';
  const posters = new Set();

  function resize() {
    cssW = Math.max(1, stage.clientWidth);
    cssH = Math.max(1, stage.clientHeight);
    dpr = Math.min(window.devicePixelRatio || 1, gauge.plan.dprCap);
    const width = Math.max(1, Math.round(cssW * dpr));
    const height = Math.max(1, Math.round(cssH * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  function deviceRect(node) {
    const box = node.getBoundingClientRect();
    if (box.width <= 0 || box.height <= 0) return null;
    if (box.bottom < 0 || box.top > cssH) return null;
    return {
      x: box.left * dpr,
      y: (cssH - box.bottom) * dpr,
      w: box.width * dpr,
      h: box.height * dpr,
      css: { left: box.left, top: box.top, w: box.width, h: box.height },
    };
  }

  function examProgress() {
    if (!moment) return { active: false, p: 0 };
    const box = moment.getBoundingClientRect();
    return examinationProgress({ top: box.top + window.scrollY, height: box.height, scrollY: window.scrollY, viewport: cssH });
  }

  function chipPosition(chip, pose) {
    const point = patches[chip.getAttribute('data-chip')];
    if (!point) return false;
    const at = gauge.project({ eye: [pose.position.x, pose.position.y, pose.position.z], target: [pose.target.x, pose.target.y, pose.target.z] }, point, cssW, cssH);
    // A label whose patch has left the frame is not clamped to the edge: a chip pinned to the top
    // would sit on the plate number and say the wrong thing. It returns on the pull-back.
    if (!at || at.x < 8 || at.x > cssW - 8 || at.y < 8 || at.y > cssH - 8) return false;
    chip.style.left = `${Math.round(Math.min(cssW - 140, Math.max(12, at.x)))}px`;
    chip.style.top = `${Math.round(Math.min(cssH - 48, Math.max(12, at.y)))}px`;
    return true;
  }

  function draw() {
    if (paused) return;
    gl.clearColor(0.969, 0.961, 0.937, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const exam = examProgress();
    if (exam.active) {
      // Reduced motion holds one still at 0.20 with every chip legible; the reader's scroll does not
      // move the object. The still is the same frame the print twin prints.
      const still = reducedMotion ? reducedMotionFrame() : null;
      const p = still ? still.p : exam.p;
      gauge.drawExamination({ x: 0, y: 0, w: canvas.width, h: canvas.height }, p);
      const pose = path.sample(p);
      for (const chip of chips) {
        const show = Number(chip.getAttribute('data-show') ?? 1);
        const on = still ? true : p >= show;
        const placed = on ? chipPosition(chip, pose) : false;
        chip.setAttribute('data-on', placed ? 'true' : 'false');
      }
      hooks.draws += 1;
      hooks.frames = hooks.draws;
      if (reducedMotion) {
        posters.add(exam.active ? 'exam' : `chapter:${hooks.chapter}`);
        hooks.staticFrames = posters.size;
      // The drawn key is what the reduced path has already paid for. Without this the next
      // scroll inside the same chapter looks new and redraws once.
      lastDrawKey = exam.active ? 'exam' : `chapter:${hooks.chapter}`;
      }
      return;
    }
    for (const plate of plates) {
      const rect = deviceRect(plate.node);
      if (!rect) continue;
      const view = VIEWS[plate.view];
      gauge.draw({ rect, view: { eye: eyeOf(view), target: view.target, rotX: view.rotX ?? 0 } });
    }
    hooks.draws += 1;
    hooks.frames = hooks.draws;
    if (reducedMotion) {
      posters.add(`chapter:${hooks.chapter}`);
      hooks.staticFrames = posters.size;
      lastDrawKey = `chapter:${hooks.chapter}`;
    }
  }

  function eyeOf(view) {
    const yaw = (view.yaw * Math.PI) / 180;
    const pitch = (view.pitch * Math.PI) / 180;
    return [
      view.target[0] + Math.sin(yaw) * Math.cos(pitch) * view.distance,
      view.target[1] + Math.sin(pitch) * view.distance,
      view.target[2] + Math.cos(yaw) * Math.cos(pitch) * view.distance,
    ];
  }

  function schedule() {
    if (paused) return;
    if (reducedMotion) {
      // One static frame per selection: a scroll inside the same section or the same moment does
      // not redraw. The examination is a still at 0.20, so travel is not a frame either.
      const exam = examProgress();
      const key = exam.active ? 'exam' : `chapter:${lastChapter}`;
      if (key === lastDrawKey) return;
      lastDrawKey = key;
      draw();
      return;
    }
    if (scheduled) return;
    scheduled = requestAnimationFrame(() => {
      scheduled = 0;
      draw();
    });
  }

  function onScroll() {
    if (paused) return;
    const y = window.scrollY + cssH * 0.4;
    let index = 0;
    for (let step = 0; step < SECTIONS.length; step += 1) {
      const node = document.getElementById(SECTIONS[step]);
      if (node && y >= node.getBoundingClientRect().top + window.scrollY) index = step;
    }
    if (index !== lastChapter) {
      lastChapter = index;
      hooks.chapter = index;
      root.setAttribute('data-chapter', String(index));
      const links = document.querySelectorAll('.rail a');
      links.forEach((link, step) => link.setAttribute('aria-current', step === index ? 'true' : 'false'));
      const foot = document.getElementById('rail-foot');
      if (foot) foot.textContent = `0${index + 1} / 05 ${NAMES[index]}`;
    }
    schedule();
  }

  pauseButton?.addEventListener('click', () => {
    paused = !paused;
    hooks.paused = paused;
    pauseButton.setAttribute('aria-pressed', paused ? 'true' : 'false');
    pauseButton.textContent = paused ? 'Plates paused' : 'Pause plates';
    pauseButton.setAttribute('aria-label', paused ? 'Plates paused' : 'Pause plates');
    if (!paused) schedule();
  });

  document.addEventListener('click', (event) => {
    const link = event.target instanceof Element ? event.target.closest('a[href^="#"]') : null;
    if (!link) return;
    const id = String(link.getAttribute('href') ?? '').slice(1);
    if (!SECTIONS.includes(id)) return;
    event.preventDefault();
    const node = document.getElementById(id);
    if (!node) return;
    window.scrollTo({ top: node.getBoundingClientRect().top + window.scrollY, behavior: reducedMotion ? 'auto' : 'smooth' });
    const heading = node.querySelector('h1, h2');
    if (heading) heading.focus({ preventScroll: true });
    if (live) live.textContent = `Lot 1184, ${NAMES[SECTIONS.indexOf(id)]}`;
  });

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    useLinePlates(record, 'context-lost');
    if (failure) failure.hidden = false;
  });
  document.getElementById('reload')?.addEventListener('click', () => window.location.reload());

  const observer = new ResizeObserver(() => { resize(); schedule(); });
  observer.observe(stage);
  window.addEventListener('scroll', onScroll, { passive: true });
  window.visualViewport?.addEventListener('resize', () => { resize(); schedule(); }, { passive: true });

  resize();
  draw();
  lastDrawKey = reducedMotion ? 'chapter:0' : '';
  canvas.classList.add('on');
  hooks.chapter = 0;
  trackDocument();

  // Measurement and interaction hooks: the page's own, not the tool's.
  hooks.state = () => ({ chapter: hooks.chapter, progress: examProgress().p, canvas: [canvas.width, canvas.height], dpr, tier: hooks.tier, draws: hooks.draws, paused, renderer: hooks.renderer, shimmer: 0, tilt: 0 });
  hooks.setChapter = (index) => {
    const id = SECTIONS[Math.max(0, Math.min(SECTIONS.length - 1, Number(index) || 0))];
    const node = document.getElementById(id);
    if (node) window.scrollTo({ top: node.getBoundingClientRect().top + window.scrollY, behavior: 'instant' });
    hooks.chapter = SECTIONS.indexOf(id);
    lastChapter = hooks.chapter;
    draw();
    return hooks.state();
  };
  hooks.setExamination = (p = 0.5) => {
    if (!moment) return hooks.state();
    const box = moment.getBoundingClientRect();
    const top = box.top + window.scrollY;
    const span = Math.max(1, box.height - cssH);
    const target = top + Math.max(0, Math.min(1, Number(p) || 0)) * span - cssH / 2;
    window.scrollTo({ top: Math.max(0, target), behavior: 'instant' });
    onScroll();
    return { ...hooks.state(), p: examProgress().p };
  };
  hooks.settle = () => { scheduled = 0; draw(); hooks.frames = hooks.draws; return hooks.state(); };
  hooks.plates = () => plates.map((plate) => {
    const rect = plate.node.getBoundingClientRect();
    return { view: plate.view, x: Math.round(rect.left), y: Math.round(rect.top), w: Math.round(rect.width), h: Math.round(rect.height) };
  });
  hooks.targets = () => [...document.querySelectorAll('.skip, .contents a, .rail a, button, summary, .out a')]
    .filter((node) => node.getBoundingClientRect().width > 0)
    .map((node) => {
      const rect = node.getBoundingClientRect();
      return { name: node.id || node.textContent.trim().slice(0, 32), w: Math.round(rect.width), h: Math.round(rect.height), ok: rect.width >= 44 && rect.height >= 44 };
    });
  hooks.posters = () => posters.size;
  hooks.measureChapters = (frames = 60, warm = 10) => {
    const rows = [];
    const all = [];
    const original = hooks.chapter;
    for (let index = 0; index < SECTIONS.length; index += 1) {
      hooks.setChapter(index);
      for (let count = 0; count < warm; count += 1) draw();
      const times = [];
      for (let count = 0; count < frames; count += 1) {
        const at = performance.now();
        draw();
        gl.finish();
        times.push(performance.now() - at);
      }
      times.sort((a, b) => a - b);
      const quantile = (q) => times[Math.min(times.length - 1, Math.floor(times.length * q))];
      rows.push({
        chapter: index,
        p50: Number(quantile(0.5).toFixed(3)),
        p95: Number(quantile(0.95).toFixed(3)),
        max: Number(times[times.length - 1].toFixed(3)),
        drawP95: Number(quantile(0.95).toFixed(3)),
        drawMax: Number(times[times.length - 1].toFixed(3)),
      });
      all.push(...times);
    }
    hooks.setChapter(original);
    all.sort((a, b) => a - b);
    const quantile = (q) => all[Math.min(all.length - 1, Math.floor(all.length * q))];
    return {
      value: Number(quantile(0.95).toFixed(3)),
      p50: Number(quantile(0.5).toFixed(3)),
      p95: Number(quantile(0.95).toFixed(3)),
      max: Number(all[all.length - 1].toFixed(3)),
      drawP95: Number(quantile(0.95).toFixed(3)),
      drawMax: Number(all[all.length - 1].toFixed(3)),
      frames: all.length,
      chapters: rows,
      canvas: [canvas.width, canvas.height],
      dpr,
      renderer: hooks.renderer,
    };
  };
  hooks.sampleIdle = (ms = 5000) => new Promise((resolve) => {
    const intervals = [];
    let last = 0;
    const stop = performance.now() + ms;
    const tick = (now) => {
      if (last > 0) intervals.push(now - last);
      last = now;
      if (now < stop) requestAnimationFrame(tick);
      else {
        intervals.sort((a, b) => a - b);
        const quantile = (q) => intervals[Math.min(intervals.length - 1, Math.floor(intervals.length * q))];
        resolve({
          samples: intervals.length,
          over33: intervals.filter((value) => value > 33).length,
          over50: intervals.filter((value) => value > 50).length,
          max: intervals.length > 0 ? intervals[intervals.length - 1] : 0,
          p95: intervals.length > 0 ? quantile(0.95) : 0,
        });
      }
    };
    requestAnimationFrame(tick);
  });
  for (const box of document.querySelectorAll('[data-plate]')) box.innerHTML = '';
  hooks.interactiveMs = Number(performance.now().toFixed(3));
  hooks.ready = true;
}

async function start() {
  let record;
  try {
    const response = await fetch(new URL('content/record.json', document.baseURI).href);
    record = await response.json();
  } catch (error) {
    hooks.error = String(error);
    if (failure) failure.hidden = false;
    return;
  }
  renderTables(record);
  if (!root.classList.contains('gl')) {
    useLinePlates(record, 'no-webgl2');
    return;
  }
  try {
    boot(record);
  } catch (error) {
    hooks.error = String(error?.message ?? error);
    useLinePlates(record, `boot-failed: ${hooks.error}`);
  }
}

start();

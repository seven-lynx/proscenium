// The 2D canvas control arm: the same bench DOM, select events, pause button, hidden-tab and
// reduced-motion contract as the WebGL arm, drawn as a seeded 500-point flow field on a 2D
// canvas. It exists as the baseline the WebGL arm is compared against, not as a library path.

import { clampDelta } from '../src/director.js';

const COLORS = {
  vermilion: '#b23a1d',
  teal: '#12575a',
  cobalt: '#1f3f8f',
  ochre: '#7a4a00',
};
const FALLBACK = '#ff5a2e';
const TAU = Math.PI * 2;
const POINT_COUNT = 500;

function colorOf(name) {
  return COLORS[String(name ?? '')] ?? FALLBACK;
}

function clampNumber(value, low, high) {
  return Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : 0;
}

function summarize(samples) {
  const values = samples.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (values.length === 0) return { count: 0, p50: 0, p95: 0, mean: 0, max: 0 };
  const at = (ratio) => values[Math.min(values.length - 1, Math.floor((values.length - 1) * ratio))];
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return { count: values.length, p50: at(0.5), p95: at(0.95), mean, max: values[values.length - 1] };
}

const root = typeof document !== 'undefined' ? document.querySelector('[data-stage-root]') : null;
if (root) boot(root);

export function boot(stageRoot) {
  const doc = stageRoot.ownerDocument ?? document;
  const win = doc.defaultView ?? window;
  const status = doc.querySelector('[data-bench-status]');
  const pauseButton = doc.querySelector('[data-stage-pause]');
  const selectButtons = [...doc.querySelectorAll('[data-select]')];
  const items = selectButtons.length > 0
    ? selectButtons.map((button, index) => ({
        id: button.dataset?.select || String(index),
        color: colorOf(button.dataset?.accent),
        label: (button.textContent ?? '').trim(),
      }))
    : Object.entries(COLORS).map(([id, color]) => ({ id, color, label: id }));

  const canvas = doc.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.setAttribute('tabindex', '-1');
  const ctx = canvas.getContext?.('2d', { alpha: false });
  if (!ctx) {
    if (status) status.textContent = '2D canvas is unavailable; the bench DOM stays readable.';
    return null;
  }
  stageRoot.appendChild(canvas);

  let seed = 0x5eed1a7;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  const points = Array.from({ length: POINT_COUNT }, () => ({
    angle: rnd() * TAU,
    radius: 0.1 + rnd() * 0.8,
    depth: rnd(),
    speed: 0.5 + rnd() * 1.8,
  }));

  const media = typeof win.matchMedia === 'function'
    ? win.matchMedia('(prefers-reduced-motion: reduce)')
    : null;
  let reduced = Boolean(media?.matches);
  let paused = false;
  let hidden = !!doc.hidden;
  let offscreen = false;
  let running = false;
  let raf = 0;
  let last = null;
  let frames = 0;
  let time = 0;
  let width = 800;
  let height = 450;
  let dpr = 1;
  let selected = 0;
  let accent = items[0]?.color ?? FALLBACK;
  let targetSlide = 0;
  let slide = 0;
  let targetAz = 0.5585;
  let targetPx = 0;
  let targetPy = 0;
  let px = 0;
  let py = 0;
  let lastDelta = 0;
  const workSamples = [];

  const syncStatus = () => {
    if (!status) return;
    if (reduced) status.textContent = '2D canvas / static poster frame';
    else if (paused) status.textContent = '2D canvas / paused';
    else status.textContent = `2D canvas / ${POINT_COUNT} points / DPR ${dpr.toFixed(2)}`;
  };

  const resize = () => {
    const rect = stageRoot.getBoundingClientRect?.() ?? { width: 800, height: 450 };
    const nextWidth = Math.max(1, Math.round(rect.width || 800));
    const nextHeight = Math.max(1, Math.round(rect.height || Math.round((nextWidth * 9) / 16)));
    const cap = nextWidth < 768 ? 1.25 : 1.75;
    const nextDpr = Math.min(Math.max(1, Number(win.devicePixelRatio) || 1), cap);
    if (nextWidth === width && nextHeight === height && nextDpr === dpr
      && canvas.width === Math.round(nextWidth * nextDpr)
      && canvas.height === Math.round(nextHeight * nextDpr)) return;
    width = nextWidth;
    height = nextHeight;
    dpr = nextDpr;
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    syncStatus();
  };

  const draw = () => {
    const unit = Math.min(width, height);
    const cx = width * 0.5 + px * width * 0.06;
    const cy = height * 0.5 + py * height * 0.06;
    ctx.fillStyle = '#07090b';
    ctx.fillRect(0, 0, width, height);

    // 500 seeded points on a polar flow, leaning with the pointer.
    ctx.globalAlpha = 0.52;
    ctx.fillStyle = '#8cebff';
    for (const point of points) {
      const angle = point.angle + time * 0.045 * point.speed + targetAz * 0.55;
      const radius = point.radius * unit * 0.62 + Math.sin(time * 0.35 + point.angle * 3) * unit * 0.012;
      ctx.fillRect(
        cx + Math.cos(angle) * radius,
        cy + Math.sin(angle) * radius * 0.72,
        0.8 + point.depth * 1.4,
        0.8 + point.depth * 1.4,
      );
    }
    ctx.globalAlpha = 1;

    // One ring, the accent notch and the specimen plate: the same bench shapes as the WebGL arm.
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(targetAz * 0.65);
    ctx.scale(1, 0.74 + 0.08 * Math.sin(targetAz));
    const ring = unit * 0.31;
    ctx.lineWidth = Math.max(2, unit * 0.022);
    ctx.strokeStyle = 'rgba(240,233,219,.72)';
    ctx.beginPath();
    ctx.arc(0, 0, ring, 0, TAU);
    ctx.stroke();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(140,235,255,.62)';
    ctx.beginPath();
    ctx.arc(0, 0, ring * 0.84, 0, TAU);
    ctx.stroke();
    ctx.lineWidth = 3;
    ctx.strokeStyle = accent;
    ctx.beginPath();
    ctx.moveTo(ring - unit * 0.03, 0);
    ctx.lineTo(ring + unit * 0.045, 0);
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.translate(width * 0.74, height * 0.68 + (slide - 0.5) * height * 0.04);
    ctx.rotate(-0.22);
    const boxW = width * 0.16;
    const boxH = height * 0.16;
    ctx.fillStyle = 'rgba(24,34,44,.62)';
    ctx.fillRect(-boxW / 2, -boxH / 2, boxW, boxH);
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(255,90,46,.55)';
    ctx.strokeRect(-boxW / 2 - 2, -boxH / 2, boxW, boxH);
    ctx.strokeStyle = 'rgba(140,235,255,.55)';
    ctx.strokeRect(-boxW / 2 + 2, -boxH / 2, boxW, boxH);
    ctx.strokeStyle = 'rgba(240,233,219,.35)';
    ctx.strokeRect(-boxW / 2, -boxH / 2, boxW, boxH);
    ctx.restore();
  };

  const paint = (delta = 0) => {
    const started = performance.now();
    const step = clampDelta(delta);
    lastDelta = step;
    time += step;
    if (reduced) {
      slide = targetSlide;
      px = targetPx;
      py = targetPy;
    } else {
      const alpha = 1 - Math.pow(1 - 0.18, step * 60);
      slide += (targetSlide - slide) * alpha;
      px += (targetPx - px) * alpha;
      py += (targetPy - py) * alpha;
    }
    draw();
    frames += 1;
    const elapsed = performance.now() - started;
    if (Number.isFinite(elapsed) && elapsed >= 0) {
      workSamples.push(elapsed);
      if (workSamples.length > 600) workSamples.shift();
    }
  };

  const loop = (timestamp) => {
    raf = 0;
    if (!running || paused || hidden || offscreen || reduced) return;
    const at = Number.isFinite(timestamp) ? timestamp : performance.now();
    const delta = last === null ? 0 : (at - last) / 1000;
    last = at;
    paint(delta);
    if (running && !paused && !hidden && !offscreen && !reduced) raf = win.requestAnimationFrame(loop);
  };

  const start = () => {
    if (running || paused || hidden || offscreen || reduced) return;
    running = true;
    last = null;
    raf = win.requestAnimationFrame(loop);
  };

  const stop = () => {
    running = false;
    if (raf) win.cancelAnimationFrame(raf);
    raf = 0;
  };

  const syncPause = () => {
    if (pauseButton) pauseButton.setAttribute?.('aria-pressed', String(paused));
    syncStatus();
  };

  const applySelection = (index) => {
    const count = Math.max(1, items.length);
    const next = Number(index);
    selected = Number.isFinite(next) ? Math.min(count - 1, Math.max(0, Math.round(next))) : 0;
    const item = items[selected] ?? items[0];
    accent = item?.color ?? FALLBACK;
    targetSlide = count > 1 ? selected / (count - 1) : 0;
  };

  const onSelect = (event) => {
    const detail = event?.detail ?? {};
    if (detail.index !== undefined) applySelection(detail.index);
    else if (detail.id !== undefined) applySelection(items.findIndex((item) => item.id === detail.id));
    if (status) status.textContent = `${items[selected]?.label || items[selected]?.id || 'item'} selected (2D)`;
    if (reduced && !paused && !hidden && !offscreen) paint(0);
  };
  stageRoot.addEventListener('ns:select', onSelect);

  const onButtonClick = (event) => {
    const button = event.currentTarget;
    const index = selectButtons.indexOf(button);
    const detail = { index, id: items[index]?.id };
    stageRoot.dispatchEvent(new CustomEvent('ns:select', { detail, bubbles: true }));
  };
  for (const button of selectButtons) button.addEventListener('click', onButtonClick);

  const onPointer = (event) => {
    const rect = stageRoot.getBoundingClientRect?.();
    if (!rect || !rect.width || !rect.height) return;
    targetPx = clampNumber(((event.clientX - rect.left) / rect.width - 0.5) * 1.2, -0.6, 0.6);
    targetPy = clampNumber(((event.clientY - rect.top) / rect.height - 0.5) * 0.8, -0.4, 0.4);
    targetAz = 0.5585 + targetPx * 0.7;
  };
  stageRoot.addEventListener('pointermove', onPointer);

  const onPauseClick = () => {
    paused = !paused;
    syncPause();
    if (paused) stop();
    else {
      last = null;
      start();
    }
  };
  pauseButton?.addEventListener('click', onPauseClick);

  const onVisibility = () => {
    const nextHidden = !!doc.hidden;
    if (nextHidden === hidden) return;
    hidden = nextHidden;
    if (hidden) stop();
    else {
      last = null;
      if (!reduced) start();
      else if (!paused && !offscreen) paint(0);
    }
    syncStatus();
  };
  doc.addEventListener('visibilitychange', onVisibility);

  const onMotionChange = (event) => {
    reduced = Boolean(event?.matches);
    if (reduced) {
      stop();
      paint(0);
    } else {
      last = null;
      start();
    }
    syncStatus();
  };
  media?.addEventListener?.('change', onMotionChange);

  const IO = win.IntersectionObserver ?? globalThis.IntersectionObserver;
  let intersection = null;
  if (typeof IO === 'function') {
    intersection = new IO((entries) => {
      const entry = entries?.[entries.length - 1];
      if (!entry) return;
      const nextOffscreen = entry.isIntersecting === false;
      if (nextOffscreen === offscreen) return;
      offscreen = nextOffscreen;
      if (offscreen) stop();
      else if (!reduced) {
        last = null;
        start();
      } else if (!paused && !hidden) paint(0);
      syncStatus();
    }, { threshold: 0 });
    intersection.observe?.(stageRoot);
  }

  const onResize = () => resize();
  win.addEventListener?.('resize', onResize);

  resize();
  applySelection(0);
  syncPause();
  if (reduced) paint(0);
  else start();

  const stats = () => {
    const work = summarize(workSamples);
    return {
      tier: reduced ? 'static' : (paused || hidden || offscreen) ? 'paused' : 'high',
      quality: reduced ? 'static' : 'high',
      dpr,
      paused,
      hidden,
      offscreen,
      reducedMotion: reduced,
      frames,
      framesRendered: frames,
      frameMsP50: work.p50,
      frameMsP95: work.p95,
      drawCalls: 1,
      passes: 1,
      mode: '2d',
      lastDelta,
      contextLost: false,
      destroyed: false,
      reason: '',
    };
  };
  try {
    Object.defineProperty(win, '__PROSCENIUM_STATS__', { configurable: true, get: stats });
  } catch {
    win.__PROSCENIUM_STATS__ = stats();
  }
  win.__PROSCENIUM_BENCH__ = () => ({ mode: '2d', drawCalls: 1, passes: 1, canvas: [canvas.width, canvas.height], dpr });

  const destroy = () => {
    stop();
    stageRoot.removeEventListener('ns:select', onSelect);
    stageRoot.removeEventListener('pointermove', onPointer);
    pauseButton?.removeEventListener('click', onPauseClick);
    doc.removeEventListener('visibilitychange', onVisibility);
    media?.removeEventListener?.('change', onMotionChange);
    win.removeEventListener?.('resize', onResize);
    intersection?.disconnect?.();
    for (const button of selectButtons) button.removeEventListener('click', onButtonClick);
    try { canvas.parentNode?.removeChild?.(canvas); } catch { /* already detached */ }
  };

  return { canvas, stats, destroy };
}

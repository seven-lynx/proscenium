// The post demo arm: the existing procedural point-field shader runs through the
// createPost pass chain with passesFor(tier). High tier runs bloom/grain/grade; low and
// reduced-motion static drop bloom. Exposes pass counts and post frame count for verify-demo.

import {
  WebGLRenderer,
  Scene,
  OrthographicCamera,
  Mesh,
  BufferGeometry,
  BufferAttribute,
  RawShaderMaterial,
  Vector2,
  Vector3,
} from 'three';
import { mountStage } from '../src/stage.js';
import { createDirector, clampDelta } from '../src/director.js';
import { createPost, passesFor } from '../src/post/index.js';
import { VERTEX_SHADER, BACK_FRAGMENT, benchSceneFor } from './bench.js';

const search = new URLSearchParams(location.search);
const root = document.querySelector('[data-stage-root]');
const status = document.querySelector('[data-bench-status]');
const line = document.querySelector('[data-assets-progress]');
const win = window;

const forced = ['high', 'medium', 'low'].includes(search.get('tier')) ? search.get('tier') : null;
let effectiveTier = forced ?? 'high';
let postInfo = { names: [], passCount: 0, gpu: 'WebGL2' };
let postFrames = 0;
let drawCalls = 0;
let disposed = 0;
let stageHandle = null;
let shared = null;

function summarize(samples) {
  const values = samples.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (values.length === 0) return { count: 0, p50: 0, p95: 0, mean: 0, max: 0 };
  const at = (ratio) => values[Math.min(values.length - 1, Math.floor((values.length - 1) * ratio))];
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return { count: values.length, p50: at(0.5), p95: at(0.95), mean, max: values[values.length - 1] };
}

if (root) {
  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  stageHandle = mountStage(root, {
    sceneFor: () => ({ scene, camera }),
    selectEvent: 'ns:select',
    createRenderer: ({ canvas, gl }) => new WebGLRenderer({
      canvas,
      context: gl,
      alpha: false,
      antialias: false,
      powerPreference: 'high-performance',
    }),
    setup: ({ tier, renderer, gl }) => {
      effectiveTier = forced ?? tier;
      const passes = passesFor(effectiveTier);
      const names = passes.map((pass) => pass.name);
      const debugInfo = gl?.getExtension?.('WEBGL_debug_renderer_info');
      const gpu = debugInfo && gl
        ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL))
        : 'WebGL2';

      shared = {
        uRes: { value: new Vector2(1, 1) },
        uTime: { value: 0 },
        uAzimuth: { value: 0.5585 },
        uElevation: { value: 0 },
        uVelocity: { value: 0 },
        uSlide: { value: 0 },
        uPoints: { value: 500 },
        uAccent: { value: new Vector3(0.70, 0.23, 0.11) },
      };
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 3, -1, -1, 3]), 2));
      geometry.boundingSphere = null;
      const material = new RawShaderMaterial({
        vertexShader: VERTEX_SHADER,
        fragmentShader: BACK_FRAGMENT,
        uniforms: {
          uRes: shared.uRes,
          uTime: shared.uTime,
          uAzimuth: shared.uAzimuth,
          uElevation: shared.uElevation,
          uVelocity: shared.uVelocity,
          uSlide: shared.uSlide,
          uPoints: shared.uPoints,
          uAccent: shared.uAccent,
        },
        depthTest: false,
        depthWrite: false,
      });
      const mesh = new Mesh(geometry, material);
      mesh.frustumCulled = false;
      scene.add(mesh);

      renderer.setClearColor(0x07090b, 1);
      renderer.info.autoReset = false;
      const post = createPost({
        renderer,
        tier: { quality: effectiveTier, dpr: 1 },
        passes,
        width: 1,
        height: 1,
      });
      postInfo = { names, passCount: names.length, gpu };
      if (line) line.textContent = `Post arm / ${effectiveTier} / ${names.length} passes`;

      let pixelRatio = 1;
      let lastWidth = 0;
      let lastHeight = 0;
      const resize = () => {
        const rect = root.getBoundingClientRect?.() ?? { width: 800, height: 450 };
        const width = Math.max(1, Math.round(rect.width || 800));
        const height = Math.max(1, Math.round(rect.height || Math.round((width * 9) / 16)));
        const cap = width < 768 ? 1.25 : 1.75;
        const dpr = Math.min(Math.max(1, Number(win.devicePixelRatio) || 1), cap);
        if (dpr === pixelRatio && width === lastWidth && height === lastHeight
          && post.size.width > 1) return;
        pixelRatio = dpr;
        lastWidth = width;
        lastHeight = height;
        renderer.setPixelRatio(dpr);
        renderer.setSize(width, height, false);
        post.setTier({ quality: effectiveTier, dpr });
        post.setSize(width, height);
        shared.uRes.value.set(post.size.width, post.size.height);
        if (status) {
          status.textContent = `Post arm / ${effectiveTier} / ${names.length} passes / DPR ${dpr.toFixed(2)}`;
        }
      };
      resize();
      win.addEventListener?.('resize', resize);

      const director = createDirector({
        sceneFor: benchSceneFor,
        tier: effectiveTier,
        data: { selected: 0, items: [], pointer: { x: 0, y: 0 } },
      });
      let time = 0;
      let velocity = 0;
      let previousSlide = 0;
      let lastDelta = 0;
      let measure = null;
      win.__PROSCENIUM_MEASURE_INNER__ = (frames = 300, warmup = 30) => new Promise((resolve) => {
        const need = Math.max(1, Math.floor(Number(frames) || 300));
        const warm = Math.max(0, Math.floor(Number(warmup) || 0));
        measure = { samples: [], need, warmup: warm, resolve };
      });

      const update = (delta) => {
        const step = clampDelta(delta);
        lastDelta = step;
        time += step;
        const params = effectiveTier === 'static' ? director.snap() : director.update(step);
        velocity += (Math.abs((params.slide ?? 0) - previousSlide) * 12 - velocity) * Math.min(1, step * 8);
        previousSlide = params.slide ?? 0;
        shared.uTime.value = time;
        shared.uAzimuth.value = params.azimuth ?? 0;
        shared.uElevation.value = params.elevation ?? 0;
        shared.uVelocity.value = velocity;
        shared.uSlide.value = params.slide ?? 0;
        shared.uPoints.value = params.points ?? 500;
        shared.uAccent.value.set(params.accentR ?? 0.7, params.accentG ?? 0.23, params.accentB ?? 0.11);
      };

      const render = () => {
        if (!post) return;
        const started = measure ? performance.now() : 0;
        renderer.info.reset();
        post.render(scene, camera, lastDelta);
        drawCalls = Number(renderer.info.render.calls) || (1 + names.length);
        postFrames += 1;
        if (measure) {
          gl?.finish?.();
          const elapsed = performance.now() - started;
          if (measure.warmup > 0) measure.warmup -= 1;
          else {
            measure.samples.push(elapsed);
            if (measure.samples.length >= measure.need) {
              const done = measure;
              measure = null;
              done.resolve({
                arm: 'post',
                mode: 'post',
                frames: done.samples.length,
                workMs: summarize(done.samples),
                drawCalls,
                passes: names.length,
                passNames: names,
                renderer: gpu,
                canvas: [renderer.domElement?.width ?? 0, renderer.domElement?.height ?? 0],
                dpr: pixelRatio,
                tier: effectiveTier,
                reducedMotion: effectiveTier === 'static',
              });
            }
          }
        }
      };

      const dispose = () => {
        win.removeEventListener?.('resize', resize);
        post.dispose();
        geometry.dispose();
        material.dispose();
        disposed += 1;
      };
      return { update, render, dispose };
    },
  });
}

const stats = () => {
  const base = stageHandle?.stats?.() ?? {
    tier: effectiveTier,
    framesRendered: 0,
    drawCalls: 0,
    contextLost: true,
    destroyed: true,
    paused: false,
    hidden: false,
    reducedMotion: effectiveTier === 'static',
  };
  return {
    ...base,
    mode: 'post',
    tier: effectiveTier,
    passes: postInfo.passCount,
    passNames: [...postInfo.names],
    postFrames,
    drawCalls: base.drawCalls || drawCalls,
  };
};

const api = {
  get tier() { return effectiveTier; },
  get passes() { return [...postInfo.names]; },
  get passCount() { return postInfo.passCount; },
  get postFrames() { return postFrames; },
  get drawCalls() { return drawCalls; },
  get gpu() { return postInfo.gpu; },
  get disposed() { return disposed; },
  destroy() { stageHandle?.destroy?.(); },
  stats,
};
win.__PROSCENIUM_POST__ = api;
try {
  Object.defineProperty(win, '__PROSCENIUM_STATS__', { configurable: true, get: stats });
} catch {
  win.__PROSCENIUM_STATS__ = stats();
}
win.__PROSCENIUM_MEASURE__ = (frames = 300, warmup = 30) => new Promise((resolve) => {
  if (typeof win.__PROSCENIUM_MEASURE_INNER__ !== 'function') {
    resolve(null);
    return;
  }
  win.__PROSCENIUM_MEASURE_INNER__(frames, warmup).then(resolve);
});

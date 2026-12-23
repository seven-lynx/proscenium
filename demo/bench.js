// The WebGL2 demo arm: a procedural point field drawn in three full-screen passes with
// RawShaderMaterial only, stepped by the Proscenium director and mounted through mountStage.
// The DOM page is the readable bench; the canvas is decorative and never owns focus.

import {
  WebGLRenderer,
  Scene,
  OrthographicCamera,
  Mesh,
  BufferGeometry,
  BufferAttribute,
  RawShaderMaterial,
  WebGLRenderTarget,
  Vector2,
  Vector3,
  LinearFilter,
  RGBAFormat,
  UnsignedByteType,
} from 'three';
import { mountStage } from '../src/stage.js';
import { createDirector, clampDelta } from '../src/director.js';
import { NOISE_GLSL } from '../src/noise.js';

export const PASS_COUNT = 3;

const ACCENTS = {
  vermilion: [0.70, 0.23, 0.11],
  teal: [0.07, 0.34, 0.35],
  cobalt: [0.12, 0.25, 0.56],
  ochre: [0.48, 0.29, 0.0],
};
const FALLBACK = ACCENTS.vermilion;

function accentOf(name) {
  return ACCENTS[String(name ?? '')] ?? FALLBACK;
}

function clampNumber(value, low, high) {
  return Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : 0;
}

/** Pure scene contract: bench data and tier in, plain target params out. */
export function benchSceneFor(data = {}, tier = 'high') {
  const items = Array.isArray(data.items) && data.items.length > 0 ? data.items : null;
  const list = items ?? Object.entries(ACCENTS).map(([id, accent]) => ({ id, accent }));
  const count = Math.max(1, list.length);
  const requested = Number(data.selected);
  const index = Math.min(count - 1, Math.max(0, Number.isFinite(requested) ? Math.round(requested) : 0));
  const item = list[index] ?? list[0];
  const accent = Array.isArray(item?.accent) ? item.accent : FALLBACK;
  const pointer = data.pointer && typeof data.pointer === 'object' ? data.pointer : {};
  const px = clampNumber(Number(pointer.x), -0.6, 0.6);
  const py = clampNumber(Number(pointer.y), -0.4, 0.4);
  const staticTier = tier === 'static' || tier === 'reduced';
  const lowTier = tier === 'low';
  return {
    index,
    azimuth: 0.5585 + px * 0.7,
    elevation: py * 0.9,
    accentR: clampNumber(Number(accent[0]), 0, 1),
    accentG: clampNumber(Number(accent[1]), 0, 1),
    accentB: clampNumber(Number(accent[2]), 0, 1),
    spread: staticTier ? 0.006 : lowTier ? 0.013 : 0.008,
    slide: count > 1 ? index / (count - 1) : 0,
    points: staticTier ? 320 : lowTier ? 240 : 500,
  };
}

export const VERTEX_SHADER = `
precision highp float;
attribute vec2 position;
varying vec2 vUv;
void main() {
  vUv = position * 0.5 + 0.5;
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

export const BACK_FRAGMENT = `
precision highp float;
varying vec2 vUv;
uniform vec2 uRes;
uniform float uTime;
uniform float uAzimuth;
uniform float uElevation;
uniform float uVelocity;
uniform float uSlide;
uniform float uPoints;
uniform vec3 uAccent;
${NOISE_GLSL}
mat2 rot(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}
float hash21(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
void main() {
  float aspect = uRes.x / max(1.0, uRes.y);
  vec2 p = (vUv - 0.5) * vec2(aspect, 1.0);
  vec3 col = vec3(0.027, 0.035, 0.043);

  vec2 g = abs(fract(p * vec2(18.0, 18.0)) - 0.5);
  float grid = smoothstep(0.485, 0.5, max(g.x, g.y));
  col += vec3(0.28, 0.24, 0.19) * grid * 0.10;
  col += vec3(0.012, 0.016, 0.020) * snoise(vec3(p * 3.0, 0.0));

  vec2 c = vec2(-0.04, 0.02 + uElevation * 0.05);
  vec2 q = rot(uAzimuth) * (p - c);
  float R = 0.31;
  float halfT = 0.045;
  float r = length(q);
  float ang = atan(q.y, q.x);
  float ring = smoothstep(0.004, -0.004, abs(r - R) - halfT);
  float lit = clamp(dot(normalize(q + 1e-5), normalize(vec2(-0.68, 0.73))), -1.0, 1.0);
  float brush = 0.5 + 0.5 * sin(ang * 170.0 + snoise(vec3(q * 5.0, uTime * 0.12)) * 1.8);
  vec3 steel = mix(vec3(0.030, 0.040, 0.052), vec3(0.30, 0.25, 0.19), 0.28 + 0.42 * max(lit, 0.0));
  steel *= 0.72 + 0.28 * brush;
  steel += vec3(0.055, 0.070, 0.085) * smoothstep(halfT, 0.0, abs(r - R));
  col = mix(col, steel, ring);

  float cell = abs(fract(ang / 6.28318530718 * 72.0) - 0.5);
  float tick = smoothstep(0.465, 0.5, cell);
  float band = smoothstep(R + halfT * 0.28, R + halfT * 0.62, r)
    * smoothstep(R + halfT * 1.02, R + halfT * 0.82, r);
  col += vec3(0.62, 0.55, 0.44) * tick * band * ring * 0.55;
  float notch = exp(-pow(ang / 0.055, 2.0)) * band * ring;
  col += uAccent * notch * 1.8;
  float inner = exp(-pow((r - (R - halfT)) / 0.006, 2.0)) * ring;
  col += vec3(0.42, 0.86, 1.0) * inner * 0.55;

  // Procedural point field inside the ring: one jittered, twinkling point per grid cell.
  float inside = smoothstep(R - halfT, R - halfT - 0.012, r);
  vec2 field = rot(-uAzimuth * 0.6) * (p - c);
  float spacing = 0.62 / max(8.0, sqrt(uPoints));
  vec2 cellP = field / spacing;
  vec2 base = floor(cellP);
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 cc = base + vec2(float(i), float(j));
      float s1 = hash21(cc);
      float s2 = hash21(cc + 19.19);
      vec2 center = cc + 0.5 + (vec2(s1, s2) - 0.5) * 0.7;
      vec2 off = rot(uTime * (0.12 + s1 * 0.22) + uSlide * 0.8) * (cellP - center);
      float glow = smoothstep(0.11 + 0.07 * s2, 0.0, length(off));
      float twinkle = 0.45 + 0.55 * sin(uTime * (0.7 + s1 * 1.3) + s2 * 6.28);
      vec3 tint = mix(vec3(0.55, 0.85, 1.0), uAccent, 0.35 + 0.35 * s1);
      col += tint * glow * twinkle * 0.55 * inside;
    }
  }

  // A focused caustic under the ring and a soft beam so the field has depth.
  vec2 cp = p - (c + vec2(0.24 + uSlide * 0.10, -0.16));
  float focus = exp(-dot(cp, cp) * 60.0);
  float arcs = pow(0.5 + 0.5 * sin(length(cp) * 70.0 - uTime * 0.9
    + snoise(vec3(cp * 7.5, uTime * 0.15)) * 4.0), 6.0);
  col += (vec3(0.45, 0.78, 0.95) * 0.70 + uAccent * 0.22) * focus * (0.35 + 0.65 * arcs);
  vec2 beamDir = normalize(vec2(0.92 + uElevation * 0.35, -0.58));
  vec2 beamN = vec2(-beamDir.y, beamDir.x);
  float beam = exp(-pow(abs(dot(p, beamN)) * 7.5, 2.0));
  col += vec3(0.62, 0.78, 0.90) * beam * (0.05 + min(0.15, abs(uVelocity) * 0.08));

  col *= 1.0 - 0.18 * dot(vUv - 0.5, vUv - 0.5);
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
`;

export const REFRACT_FRAGMENT = `
precision highp float;
varying vec2 vUv;
uniform sampler2D tBack;
uniform vec2 uRes;
uniform float uTime;
uniform float uVelocity;
uniform float uSlide;
uniform vec3 uAccent;
mat2 rot(float a) {
  float c = cos(a);
  float s = sin(a);
  return mat2(c, -s, s, c);
}
float sdRoundBox(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
vec3 sampleBack(vec2 uv) {
  return texture2D(tBack, clamp(uv, vec2(0.002), vec2(0.998))).rgb;
}
void main() {
  float aspect = uRes.x / max(1.0, uRes.y);
  vec2 p = (vUv - 0.5) * vec2(aspect, 1.0);
  vec3 base = sampleBack(vUv);

  // One glass specimen plate sliding along the bench as the selected item changes.
  vec2 pc = vec2(0.17 * aspect, -0.145 + (uSlide - 0.5) * 0.055);
  vec2 q = rot(-0.22) * (p - pc);
  vec2 halfSize = vec2(0.165, 0.098);
  float d = sdRoundBox(q, halfSize, 0.010);
  float inside = smoothstep(0.004, -0.004, d);
  float edge = smoothstep(-0.05, 0.0, d);

  vec2 n2 = normalize(vec2(0.38, 0.92) + q * vec2(1.2, 2.4));
  vec2 off = n2 * (0.022 + 0.050 * edge);
  vec2 offUv = vec2(off.x / aspect, off.y);
  vec2 chroma = offUv * (0.35 + uSlide * 0.25 + min(0.8, abs(uVelocity) * 0.35));
  vec3 refr = vec3(
    sampleBack(vUv + offUv + chroma).r,
    sampleBack(vUv + offUv).g,
    sampleBack(vUv + offUv - chroma).b
  );

  float fres = pow(edge, 2.4);
  vec3 glass = refr * vec3(0.90, 0.98, 1.02) + vec3(0.10, 0.15, 0.18) * fres;
  float glint = exp(-pow((q.y + halfSize.y * 0.55) * 42.0, 2.0)) * 0.20;
  glass += vec3(0.75, 0.86, 0.92) * glint;
  glass += uAccent * edge * 0.16 * (0.5 + 0.5 * sin(uTime * 0.7 + q.x * 30.0));

  vec3 col = mix(base, glass, inside);
  float border = smoothstep(0.012, 0.0, abs(d + 0.007));
  col = mix(col, vec3(0.055, 0.070, 0.085), border * 0.85);
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
`;

export const POST_FRAGMENT = `
precision highp float;
varying vec2 vUv;
uniform sampler2D tGlass;
uniform vec2 uRes;
uniform float uTime;
uniform float uVelocity;
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
}
vec3 sampleScene(vec2 uv) {
  return texture2D(tGlass, clamp(uv, vec2(0.002), vec2(0.998))).rgb;
}
void main() {
  vec2 c = vUv - 0.5;
  float ab = 0.0022 + min(0.009, abs(uVelocity) * 0.012);
  vec3 col = vec3(
    sampleScene(vUv + c * ab).r,
    sampleScene(vUv).g,
    sampleScene(vUv - c * ab).b
  );

  vec2 px = 1.0 / max(uRes, vec2(1.0));
  vec3 bloom = sampleScene(vUv + vec2(3.5, 2.0) * px)
    + sampleScene(vUv + vec2(-3.0, 2.5) * px)
    + sampleScene(vUv + vec2(2.0, -3.5) * px)
    + sampleScene(vUv + vec2(-2.5, -2.0) * px);
  bloom *= 0.25;
  col += max(bloom - 0.26, 0.0) * 1.35;

  col *= 1.0 - dot(c, c) * 0.62;
  col += (hash(gl_FragCoord.xy + fract(uTime) * 91.7) - 0.5) * 0.012;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
`;

function summarize(samples) {
  const values = samples.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (values.length === 0) return { count: 0, p50: 0, p95: 0, mean: 0, max: 0 };
  const at = (ratio) => values[Math.min(values.length - 1, Math.floor((values.length - 1) * ratio))];
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  return { count: values.length, p50: at(0.5), p95: at(0.95), mean, max: values[values.length - 1] };
}

function readItems(doc) {
  const buttons = [...doc.querySelectorAll('[data-select]')];
  if (buttons.length === 0) {
    return Object.entries(ACCENTS).map(([id, accent]) => ({ id, accent, label: id }));
  }
  return buttons.map((button, index) => ({
    id: button.dataset?.select || String(index),
    accent: accentOf(button.dataset?.accent),
    label: (button.textContent ?? '').trim(),
  }));
}

const root = typeof document !== 'undefined' ? document.querySelector('[data-stage-root]') : null;
const requestedArm = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('arm') : null;
if (root && requestedArm !== 'post') boot(root);

export function boot(stageRoot) {
  const doc = stageRoot.ownerDocument ?? document;
  const win = doc.defaultView ?? window;
  const status = doc.querySelector('[data-bench-status]');
  const selectButtons = [...doc.querySelectorAll('[data-select]')];
  const items = readItems(doc);
  let selected = 0;
  let pointer = { x: 0, y: 0 };
  let director = null;
  let measure = null;
  let drawCalls = 0;
  let mode = 'webgl';

  const data = () => ({ selected, items, pointer });
  const setSelected = (index) => {
    const next = Number(index);
    selected = Number.isFinite(next) ? Math.min(items.length - 1, Math.max(0, Math.round(next))) : 0;
    if (director) director.select(data());
  };
  const onSelect = (event) => {
    const detail = event?.detail ?? {};
    if (detail.index !== undefined) setSelected(detail.index);
    else if (detail.id !== undefined) setSelected(items.findIndex((item) => item.id === detail.id));
    if (status) status.textContent = `${items[selected]?.label || items[selected]?.id || 'item'} selected`;
  };
  stageRoot.addEventListener('ns:select', onSelect, true);

  const onPointer = (event) => {
    const rect = stageRoot.getBoundingClientRect?.();
    if (!rect || !rect.width || !rect.height) return;
    pointer = {
      x: clampNumber(((event.clientX - rect.left) / rect.width - 0.5) * 1.2, -0.6, 0.6),
      y: clampNumber(((event.clientY - rect.top) / rect.height - 0.5) * 0.8, -0.4, 0.4),
    };
    if (director) director.select(data());
  };
  stageRoot.addEventListener('pointermove', onPointer);

  const onButtonClick = (event) => {
    const button = event.currentTarget;
    const index = selectButtons.indexOf(button);
    const detail = { index, id: items[index]?.id };
    stageRoot.dispatchEvent(new CustomEvent('ns:select', { detail, bubbles: true }));
  };
  for (const button of selectButtons) button.addEventListener('click', onButtonClick);

  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const handle = mountStage(stageRoot, {
    createRenderer: ({ canvas, gl }) => new WebGLRenderer({
      canvas,
      context: gl,
      alpha: false,
      antialias: false,
      powerPreference: 'high-performance',
    }),
    sceneFor: () => ({ scene, camera }),
    initialParams: {},
    selectEvent: 'ns:select',
    setup: ({ tier, renderer, gl }) => {
      const canvas = renderer?.domElement;
      const staticTier = tier === 'static';
      const debugInfo = gl?.getExtension?.('WEBGL_debug_renderer_info');
      const gpuName = debugInfo && gl
        ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL))
        : 'WebGL2';
      const shared = {
        uRes: { value: new Vector2(1, 1) },
        uTime: { value: 0 },
        uAzimuth: { value: 0 },
        uElevation: { value: 0 },
        uVelocity: { value: 0 },
        uSlide: { value: 0 },
        uPoints: { value: 500 },
        uAccent: { value: new Vector3(0.70, 0.23, 0.11) },
      };
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 3, -1, -1, 3]), 2));
      geometry.boundingSphere = null;
      const tBack = new WebGLRenderTarget(1, 1, {
        minFilter: LinearFilter,
        magFilter: LinearFilter,
        format: RGBAFormat,
        type: UnsignedByteType,
        depthBuffer: false,
        stencilBuffer: false,
      });
      const tGlass = tBack.clone();
      const backMaterial = new RawShaderMaterial({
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
      const refractMaterial = new RawShaderMaterial({
        vertexShader: VERTEX_SHADER,
        fragmentShader: REFRACT_FRAGMENT,
        uniforms: {
          tBack: { value: tBack.texture },
          uRes: shared.uRes,
          uTime: shared.uTime,
          uVelocity: shared.uVelocity,
          uSlide: shared.uSlide,
          uAccent: shared.uAccent,
        },
        depthTest: false,
        depthWrite: false,
      });
      const postMaterial = new RawShaderMaterial({
        vertexShader: VERTEX_SHADER,
        fragmentShader: POST_FRAGMENT,
        uniforms: {
          tGlass: { value: tGlass.texture },
          uRes: shared.uRes,
          uTime: shared.uTime,
          uVelocity: shared.uVelocity,
        },
        depthTest: false,
        depthWrite: false,
      });
      const mesh = new Mesh(geometry, backMaterial);
      mesh.frustumCulled = false;
      scene.add(mesh);

      renderer.setClearColor(0x07090b, 1);
      renderer.info.autoReset = false;
      let pixelRatio = 1;
      const resize = () => {
        const rect = stageRoot.getBoundingClientRect?.() ?? { width: 800, height: 450 };
        const width = Math.max(1, Math.round(rect.width || 800));
        const height = Math.max(1, Math.round(rect.height || Math.round((width * 9) / 16)));
        const cap = width < 768 ? 1.25 : 1.75;
        const dpr = Math.min(Math.max(1, Number(win.devicePixelRatio) || 1), cap);
        if (dpr === pixelRatio && canvas && canvas.width === Math.round(width * dpr)
          && canvas.height === Math.round(height * dpr)) return;
        pixelRatio = dpr;
        renderer.setPixelRatio(dpr);
        renderer.setSize(width, height, false);
        const bufferWidth = Math.max(1, Math.round(width * dpr));
        const bufferHeight = Math.max(1, Math.round(height * dpr));
        tBack.setSize(bufferWidth, bufferHeight);
        tGlass.setSize(bufferWidth, bufferHeight);
        shared.uRes.value.set(bufferWidth, bufferHeight);
        if (status) status.textContent = `WebGL2 / ${PASS_COUNT} passes / DPR ${dpr.toFixed(2)}`;
      };
      resize();
      win.addEventListener?.('resize', resize);

      director = createDirector({ sceneFor: benchSceneFor, tier, data: data() });
      let time = 0;
      let velocity = 0;
      let previousSlide = director.params().slide ?? 0;

      const update = (delta) => {
        const step = clampDelta(delta);
        time += step;
        const params = staticTier ? director.snap() : director.update(step);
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
        const started = measure ? performance.now() : 0;
        renderer.info.reset();
        mesh.material = backMaterial;
        renderer.setRenderTarget(tBack);
        renderer.render(scene, camera);
        mesh.material = refractMaterial;
        renderer.setRenderTarget(tGlass);
        renderer.render(scene, camera);
        mesh.material = postMaterial;
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
        drawCalls = Number(renderer.info.render.calls) || PASS_COUNT;
        if (measure) {
          if (gl) gl.finish();
          const elapsed = performance.now() - started;
          if (measure.warmup > 0) measure.warmup -= 1;
          else {
            measure.samples.push(elapsed);
            if (measure.samples.length >= measure.need) {
              const done = measure;
              measure = null;
              done.resolve({
                arm: 'webgl',
                mode: 'webgl',
                frames: done.samples.length,
                workMs: summarize(done.samples),
                drawCalls,
                passes: PASS_COUNT,
                renderer: gpuName,
                canvas: canvas ? [canvas.width, canvas.height] : [0, 0],
                dpr: pixelRatio,
                tier,
                reducedMotion: staticTier,
              });
            }
          }
        }
      };

      const dispose = () => {
        win.removeEventListener?.('resize', resize);
        geometry.dispose();
        backMaterial.dispose();
        refractMaterial.dispose();
        postMaterial.dispose();
        tBack.dispose();
        tGlass.dispose();
      };
      return { update, render, dispose };
    },
  });

  if (!handle || !handle.renderer) {
    if (status) status.textContent = 'WebGL2 is unavailable; the bench DOM stays readable.';
    return handle;
  }
  mode = 'webgl';

  const stats = () => {
    const base = handle.stats();
    return { ...base, mode, drawCalls: base.drawCalls || drawCalls, passes: PASS_COUNT };
  };
  try {
    Object.defineProperty(win, '__PROSCENIUM_STATS__', { configurable: true, get: stats });
  } catch {
    win.__PROSCENIUM_STATS__ = stats();
  }
  win.__PROSCENIUM_BENCH__ = () => ({ mode, drawCalls, passes: PASS_COUNT });
  win.__PROSCENIUM_MEASURE__ = (frames = 300, warmup = 30) => new Promise((resolve) => {
    const need = Math.max(1, Math.floor(Number(frames) || 300));
    const warm = Math.max(0, Math.floor(Number(warmup) || 0));
    measure = { samples: [], need, warmup: warm, resolve };
  });

  const cleanup = () => {
    stageRoot.removeEventListener('ns:select', onSelect, true);
    stageRoot.removeEventListener('pointermove', onPointer);
    for (const button of selectButtons) button.removeEventListener('click', onButtonClick);
    try { delete win.__PROSCENIUM_STATS__; } catch { /* the property may be fixed */ }
  };
  const destroy = handle.destroy;
  if (typeof destroy === 'function') {
    handle.destroy = () => {
      cleanup();
      destroy();
    };
  }
  return handle;
}

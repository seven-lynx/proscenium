// The particles demo arm: a GPGPU particle field advected by curl noise through ping-pong
// position/velocity targets, with a CPU point fallback when float targets are absent.
// Reports count, tier cap, cpu fallback and frames for verify-demo.

import { PerspectiveCamera, Scene, WebGLRenderer } from 'three';
import { mountStage } from '../src/stage.js';
import { createParticles } from '../src/particles/particles.js';

const search = new URLSearchParams(location.search);
const root = document.querySelector('[data-stage-root]');
const status = document.querySelector('[data-bench-status]');
const line = document.querySelector('[data-assets-progress]');
const win = window;

const forced = ['high', 'medium', 'low'].includes(search.get('tier')) ? search.get('tier') : null;
const requestedCount = Number(search.get('count')) > 0 ? Number(search.get('count')) : 4096;
let effectiveTier = forced ?? 'high';
let info = { cpu: false, count: 0, cap: 0, textureSize: 0 };
let frames = 0;
let drawCalls = 0;
let disposed = 0;
let stageHandle = null;

if (root) {
  const scene = new Scene();
  const camera = new PerspectiveCamera(50, 1, 0.1, 100);
  camera.position.set(0, 0, 3.6);
  camera.lookAt(0, 0, 0);
  const pointer = { normalized: { x: 0, y: 0 } };

  const onPointer = (event) => {
    const rect = root.getBoundingClientRect?.() ?? { left: 0, top: 0, width: 1, height: 1 };
    pointer.normalized.x = rect.width > 0 ? ((Number(event.clientX) - rect.left) / rect.width) * 2 - 1 : 0;
    pointer.normalized.y = rect.height > 0 ? 1 - ((Number(event.clientY) - rect.top) / rect.height) * 2 : 0;
  };
  root.addEventListener('pointermove', onPointer, { passive: true });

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
    setup: ({ tier, renderer }) => {
      effectiveTier = forced ?? tier;
      const particles = createParticles({
        renderer,
        count: requestedCount,
        tier: effectiveTier,
        attractors: [
          { position: { x: 0, y: 0, z: 0 }, strength: 0.8 },
          { position: { x: -1.1, y: 0.6, z: 0.2 }, strength: 0.35 },
        ],
        pointer,
      });
      particles.uniforms.uSize.value = 0.045;
      scene.add(particles.points);
      renderer.setClearColor(0x07090b, 1);
      info = {
        cpu: particles.cpu,
        count: particles.count,
        cap: particles.cap,
        textureSize: particles.textureSize,
      };
      if (line) {
        line.textContent = `Particles arm / ${effectiveTier} / ${particles.count} ${particles.cpu ? 'CPU' : 'GPU'}`;
      }

      const resize = () => {
        const rect = root.getBoundingClientRect?.() ?? { width: 800, height: 450 };
        const width = Math.max(1, Math.round(rect.width || 800));
        const height = Math.max(1, Math.round(rect.height || Math.round((width * 9) / 16)));
        const cap = width < 768 ? 1.25 : 1.75;
        const dpr = Math.min(Math.max(1, Number(win.devicePixelRatio) || 1), cap);
        renderer.setPixelRatio(dpr);
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        particles.uniforms.uHeight.value = renderer.domElement?.height || Math.round(height * dpr);
        if (status) status.textContent = `Particles arm / ${effectiveTier} / ${particles.count}`;
      };
      resize();
      win.addEventListener?.('resize', resize);

      const update = (delta) => {
        particles.update(delta);
      };
      const render = () => {
        renderer.render(scene, camera);
        drawCalls = Number(renderer.info.render.calls) || 1;
        frames += 1;
      };
      const dispose = () => {
        win.removeEventListener?.('resize', resize);
        root.removeEventListener?.('pointermove', onPointer);
        particles.dispose();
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
    mode: 'particles',
    tier: effectiveTier,
    particlesCpu: info.cpu,
    particlesCount: info.count,
    particlesCap: info.cap,
    particlesFrames: frames,
    drawCalls: base.drawCalls || drawCalls,
  };
};

const api = {
  get tier() { return effectiveTier; },
  get cpu() { return info.cpu; },
  get count() { return info.count; },
  get cap() { return info.cap; },
  get textureSize() { return info.textureSize; },
  get frames() { return frames; },
  get disposed() { return disposed; },
  destroy() { stageHandle?.destroy?.(); },
  stats,
};
win.__PROSCENIUM_PARTICLES__ = api;
try {
  Object.defineProperty(win, '__PROSCENIUM_STATS__', { configurable: true, get: stats });
} catch {
  win.__PROSCENIUM_STATS__ = stats();
}

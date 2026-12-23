import assert from 'node:assert/strict';
import test from 'node:test';
import { contextLimits, resolveTier } from '../src/stage.js';

test('contextLimits reads MAX_TEXTURE_SIZE and texture units', () => {
  const gl = {
    getParameter(p) {
      if (p === 0x0d33) return 4096;
      if (p === 0x8872) return 12;
      return 0;
    },
  };
  assert.deepEqual(contextLimits(gl), { maxTextureSize: 4096, maxTextureUnits: 12 });
  assert.deepEqual(contextLimits(null), { maxTextureSize: 2048, maxTextureUnits: 8 });
});

test('context limits cap quality', () => {
  assert.equal(resolveTier({ maxTextureSize: 1024, maxTextureUnits: 16 }).quality, 'low');
  assert.equal(resolveTier({ maxTextureSize: 8192, maxTextureUnits: 4 }).quality, 'low');
  assert.equal(resolveTier({ maxTextureSize: 2048, maxTextureUnits: 8 }).quality, 'medium');
  assert.equal(resolveTier({ maxTextureSize: 4096, maxTextureUnits: 16 }).quality, 'high');
});

test('viewport caps quality and DPR by a pixel budget', () => {
  assert.equal(resolveTier({ width: 400, height: 300, dpr: 1 }).quality, 'low');
  assert.equal(resolveTier({ width: 800, height: 600, dpr: 1 }).quality, 'medium');
  const large = resolveTier({ width: 1440, height: 900, dpr: 2 });
  assert.equal(large.quality, 'high');
  assert.equal(large.dpr, 1.7);
  assert.equal(resolveTier({ width: 100, height: 100, dpr: 1 }).dpr, 1);
});

test('quality and DPR only downgrade', () => {
  const previous = { quality: 'medium', dpr: 1 };
  const next = resolveTier({
    previous,
    width: 2560,
    height: 1440,
    dpr: 2,
    maxTextureSize: 8192,
    maxTextureUnits: 16,
  });
  assert.equal(next.quality, 'medium');
  assert.equal(next.dpr, 1);
  const stuckLow = resolveTier({
    previous: { quality: 'low', dpr: 1 },
    width: 2560,
    height: 1440,
    dpr: 2,
    maxTextureSize: 16384,
    maxTextureUnits: 32,
  });
  assert.equal(stuckLow.quality, 'low');
  assert.equal(stuckLow.dpr, 1);
});

test('frame cost downgrades only after hysteresis', () => {
  const slow = { width: 1440, height: 900, dpr: 1, avgFrameMs: 40 };
  assert.equal(resolveTier({ ...slow, frameSamples: 29 }).quality, 'high');
  assert.equal(resolveTier({ ...slow, frameSamples: 30 }).quality, 'low');
  assert.equal(resolveTier({ ...slow, avgFrameMs: 15, frameSamples: 30 }).quality, 'medium');
  assert.equal(resolveTier({ ...slow, avgFrameMs: 5, frameSamples: 30 }).quality, 'high');
});

test('reduced-motion, hidden, offscreen and pause take priority', () => {
  assert.equal(resolveTier({ reducedMotion: true, hidden: true }).tier, 'static');
  assert.equal(resolveTier({ hidden: true }).tier, 'paused');
  assert.equal(resolveTier({ offscreen: true }).tier, 'paused');
  assert.equal(resolveTier({ paused: true }).tier, 'paused');
  assert.equal(resolveTier({ reducedMotion: true }).tier, 'static');
});

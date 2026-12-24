import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  VIDEO_GLSL,
  VIDEO_GLSL_SHA256,
  createVideoRig,
  playbackState,
  posterFrame,
  resolveVideoTier,
  videoSettings,
  videoSnippet,
} from '../src/video/index.js';

const hashOf = (text) => createHash('sha256').update(text).digest('hex');
const close = (actual, expected, tolerance = 1e-9) => {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} should be within ${tolerance} of ${expected}`);
};

test('resolveVideoTier maps tiers to stable frame, dimension and rate budgets', () => {
  assert.deepEqual(resolveVideoTier(), {
    quality: 'high',
    frameCap: 60,
    maxDimension: 1920,
    posterDimension: 1920,
    playbackRate: 1,
    enabled: true,
  });
  assert.deepEqual(resolveVideoTier('medium'), {
    quality: 'medium',
    frameCap: 30,
    maxDimension: 1280,
    posterDimension: 1280,
    playbackRate: 0.75,
    enabled: true,
  });
  assert.deepEqual(resolveVideoTier('low'), {
    quality: 'low',
    frameCap: 15,
    maxDimension: 720,
    posterDimension: 720,
    playbackRate: 0.5,
    enabled: true,
  });
  assert.equal(resolveVideoTier({ tier: 'medium' }).frameCap, 30);
  assert.equal(resolveVideoTier({ quality: 'low' }).maxDimension, 720);
  for (const tier of ['static', 'paused', 'unavailable']) {
    assert.equal(resolveVideoTier(tier).quality, 'low');
    assert.equal(resolveVideoTier(tier).frameCap, 15);
  }
  assert.equal(resolveVideoTier('unknown').quality, 'high');
  assert.notEqual(resolveVideoTier('high'), resolveVideoTier('high'));
});

test('videoSettings validates and clamps the playback descriptor', () => {
  assert.deepEqual(videoSettings(), {
    playbackRate: 1,
    posterTime: 0,
    loop: true,
    muted: true,
    playsInline: true,
    autoplay: true,
  });
  assert.deepEqual(videoSettings({
    playbackRate: 0,
    posterTime: -5,
    loop: false,
    muted: false,
    playsInline: false,
    autoplay: false,
  }), {
    playbackRate: 0.1,
    posterTime: 0,
    loop: false,
    muted: false,
    playsInline: false,
    autoplay: false,
  });
  assert.deepEqual(videoSettings({
    playbackRate: 99,
    posterTime: 99999,
  }), {
    playbackRate: 4,
    posterTime: 3600,
    loop: true,
    muted: true,
    playsInline: true,
    autoplay: true,
  });
  assert.equal(videoSettings({ playbackRate: 2.5 }).playbackRate, 2.5);
  assert.equal(videoSettings({ posterTime: 12 }).posterTime, 12);

  assert.throws(() => videoSettings(null), TypeError);
  assert.throws(() => videoSettings([]), TypeError);
  assert.throws(() => videoSettings({ playbackRate: '1' }), TypeError);
  assert.throws(() => videoSettings({ playbackRate: Number.NaN }), TypeError);
  assert.throws(() => videoSettings({ posterTime: Number.POSITIVE_INFINITY }), TypeError);
  assert.throws(() => videoSettings({ posterTime: '0' }), TypeError);
  assert.throws(() => videoSettings({ loop: 'yes' }), TypeError);
  assert.throws(() => videoSettings({ muted: 1 }), TypeError);
  assert.throws(() => videoSettings({ playsInline: null }), TypeError);
  assert.throws(() => videoSettings({ autoplay: 0 }), TypeError);
});

test('posterFrame clamps the poster time and maps it to a deterministic frame', () => {
  assert.deepEqual(posterFrame(4, 2), {
    time: 2,
    frame: 60,
    totalFrames: 120,
    normalized: 0.5,
    fps: 30,
  });
  assert.deepEqual(posterFrame(2.5, 10, { fps: 24 }), {
    time: 2.5,
    frame: 59,
    totalFrames: 60,
    normalized: 1,
    fps: 24,
  });
  assert.deepEqual(posterFrame(4, 1.5, { fps: 10 }), {
    time: 1.5,
    frame: 15,
    totalFrames: 40,
    normalized: 0.375,
    fps: 10,
  });
  assert.deepEqual(posterFrame(0, 2), {
    time: 0,
    frame: 0,
    totalFrames: 1,
    normalized: 0,
    fps: 30,
  });
  assert.equal(posterFrame(4, 0).frame, 0);
  assert.equal(posterFrame(1, 1, { fps: 24 }).frame, 23);
  assert.equal(posterFrame(1 / 3, 1 / 3, { fps: 30 }).frame, 9);

  const custom = posterFrame(1.05, 0.5, { fps: 30 });
  assert.equal(custom.totalFrames, 32);
  assert.equal(custom.frame, 15);
  close(custom.normalized, 0.5 / 1.05);

  assert.throws(() => posterFrame(-1, 0), TypeError);
  assert.throws(() => posterFrame('4', 0), TypeError);
  assert.throws(() => posterFrame(4, -1), TypeError);
  assert.throws(() => posterFrame(4, Number.NaN), TypeError);
  assert.throws(() => posterFrame(4, '2'), TypeError);
  assert.throws(() => posterFrame(4, 0, null), TypeError);
  assert.throws(() => posterFrame(4, 0, []), TypeError);
  assert.throws(() => posterFrame(4, 0, { fps: 0 }), TypeError);
  assert.throws(() => posterFrame(4, 0, { fps: '30' }), TypeError);
});

test('playbackState decides play, poster and rate across tier, visibility, readiness and reduced motion', () => {
  assert.deepEqual(playbackState(), {
    play: true,
    upload: true,
    poster: false,
    pause: false,
    visible: true,
    hidden: false,
    reducedMotion: false,
    ready: true,
    tier: 'high',
    frameCap: 60,
    maxDimension: 1920,
    playbackRate: 1,
    reason: 'playing',
  });

  const hidden = playbackState({ hidden: true });
  assert.equal(hidden.play, false);
  assert.equal(hidden.upload, false);
  assert.equal(hidden.pause, true);
  assert.equal(hidden.poster, false);
  assert.equal(hidden.reason, 'hidden');

  const offscreen = playbackState({ visible: false });
  assert.equal(offscreen.play, false);
  assert.equal(offscreen.pause, true);
  assert.equal(offscreen.reason, 'offscreen');

  const reduced = playbackState({ reducedMotion: true });
  assert.equal(reduced.play, false);
  assert.equal(reduced.upload, false);
  assert.equal(reduced.poster, true);
  assert.equal(reduced.pause, true);
  assert.equal(reduced.reason, 'reduced-motion');

  const notReady = playbackState({ ready: false });
  assert.equal(notReady.play, false);
  assert.equal(notReady.poster, true);
  assert.equal(notReady.reason, 'not-ready');

  const both = playbackState({ reducedMotion: true, hidden: true });
  assert.equal(both.reason, 'reduced-motion');
  assert.equal(both.poster, true);

  assert.equal(playbackState({ tier: 'medium' }).playbackRate, 0.75);
  assert.equal(playbackState({ tier: 'low' }).playbackRate, 0.5);
  assert.equal(playbackState({ tier: 'low', playbackRate: 2 }).playbackRate, 1);
  assert.equal(playbackState({ tier: 'low', playbackRate: 8 }).playbackRate, 2);
  assert.equal(playbackState({ tier: 'high', playbackRate: 2 }).playbackRate, 2);
  assert.equal(playbackState({ tier: { quality: 'medium' } }).frameCap, 30);

  assert.throws(() => playbackState(null), TypeError);
  assert.throws(() => playbackState([]), TypeError);
  assert.throws(() => playbackState({ visible: 'yes' }), TypeError);
  assert.throws(() => playbackState({ hidden: 1 }), TypeError);
  assert.throws(() => playbackState({ reducedMotion: 'no' }), TypeError);
  assert.throws(() => playbackState({ ready: null }), TypeError);
  assert.throws(() => playbackState({ playbackRate: Number.NaN }), TypeError);
  assert.throws(() => playbackState({ playbackRate: '1' }), TypeError);
});

test('createVideoRig advances tier-synced playback and eases the poster blend', () => {
  const rig = createVideoRig({ duration: 4, fps: 30, time: 1, ease: 6 });
  assert.equal(rig.tier, 'high');
  assert.equal(rig.frameCap, 60);
  assert.equal(rig.maxDimension, 1920);
  assert.equal(rig.posterDimension, 1920);
  assert.equal(rig.playbackRate, 1);
  assert.equal(rig.ease, 6);
  assert.equal(rig.duration, 4);
  assert.equal(rig.fps, 30);
  assert.equal(rig.time, 1);
  assert.equal(rig.frame, 30);
  assert.equal(rig.posterTime, 0);
  assert.equal(rig.posterFrame, 0);
  assert.equal(rig.totalFrames, 120);
  assert.equal(rig.blend, 0);
  assert.equal(rig.reducedMotion, false);
  assert.equal(rig.visible, true);
  assert.equal(rig.hidden, false);
  assert.equal(rig.ready, true);
  assert.equal(rig.playing, true);
  assert.equal(rig.posterMode, false);
  assert.equal(rig.enabled, true);
  assert.deepEqual(rig.settings(), videoSettings());
  assert.deepEqual(rig.poster(), { time: 0, frame: 0, totalFrames: 120, normalized: 0, fps: 30 });
  assert.equal(rig.state().play, true);
  assert.equal(rig.state().upload, true);
  assert.equal(rig.state().reason, 'playing');

  const alpha = 1 - Math.exp(-6 * 0.05);
  const first = rig.update(0.1);
  close(rig.time, 1.1);
  assert.equal(first.frame, 33);
  close(first.blend, alpha);
  close(rig.blend, alpha);
  assert.equal(first.loop, true);
  assert.equal(first.muted, true);
  assert.equal(first.playsInline, true);
  assert.equal(first.autoplay, true);

  const second = rig.update(0.1, { settings: { playbackRate: 2 } });
  close(rig.time, 1.3);
  assert.equal(second.frame, 39);
  assert.equal(rig.playbackRate, 2);
  close(second.blend, alpha + (1 - alpha) * alpha);

  const tiered = rig.update(0, { tier: 'low' });
  assert.equal(rig.tier, 'low');
  assert.equal(rig.frameCap, 15);
  assert.equal(rig.maxDimension, 720);
  assert.equal(rig.posterDimension, 720);
  assert.equal(rig.playbackRate, 1);
  assert.equal(tiered.tier, 'low');
  assert.equal(tiered.frameCap, 15);

  const low = createVideoRig({ tier: 'low', duration: 2, fps: 4, time: 1.5 });
  low.update(0.5);
  close(low.time, 1.75);
  assert.equal(low.frame, 7);

  const clipped = createVideoRig({ duration: 2, fps: 4, time: 1.5, settings: { loop: false } });
  clipped.update(1);
  assert.equal(clipped.time, 2);
  assert.equal(clipped.frame, 7);

  const looping = createVideoRig({ duration: 2, fps: 4, time: 1.5 });
  looping.update(0.75);
  close(looping.time, 0.25);
  assert.equal(looping.frame, 1);

  const hidden = createVideoRig({ duration: 4, fps: 30, time: 1, blend: 1 });
  const paused = hidden.update(0.5, { hidden: true });
  assert.equal(hidden.time, 1);
  assert.equal(paused.frame, 30);
  assert.equal(paused.play, false);
  assert.equal(paused.pause, true);
  assert.equal(paused.poster, false);
  assert.equal(paused.reason, 'hidden');
  close(paused.blend, 1 - alpha);

  const offscreen = createVideoRig({ duration: 4, fps: 30, time: 1, blend: 1 });
  const away = offscreen.update(0.5, { visible: false });
  assert.equal(offscreen.time, 1);
  assert.equal(away.reason, 'offscreen');

  const unready = createVideoRig({ duration: 4, fps: 30, time: 1 });
  const waiting = unready.update(0.5, { ready: false });
  assert.equal(unready.time, 0);
  assert.equal(waiting.frame, 0);
  assert.equal(waiting.poster, true);
  assert.equal(waiting.reason, 'not-ready');

  assert.equal(rig.setTime(9), 4);
  assert.equal(rig.setTime(1.5), 1.5);
  assert.equal(rig.setTime(2), 2);
});

test('createVideoRig holds the reduced-motion poster frame and switches tiers and settings', () => {
  const rig = createVideoRig({
    tier: 'medium',
    duration: 4,
    fps: 30,
    time: 2,
    settings: { posterTime: 1.5, playbackRate: 1.5 },
    reducedMotion: true,
    ease: 6,
  });
  assert.equal(rig.tier, 'medium');
  assert.equal(rig.frameCap, 30);
  assert.equal(rig.maxDimension, 1280);
  assert.equal(rig.posterDimension, 1280);
  assert.equal(rig.playbackRate, 1.125);
  assert.equal(rig.posterTime, 1.5);
  assert.equal(rig.posterFrame, 45);
  assert.equal(rig.totalFrames, 120);
  assert.equal(rig.frame, 45);
  assert.equal(rig.reducedMotion, true);
  assert.equal(rig.playing, false);
  assert.equal(rig.posterMode, true);

  const held = rig.update(0.1);
  assert.equal(rig.time, 1.5);
  assert.equal(held.frame, 45);
  assert.equal(held.blend, 0);
  assert.equal(held.poster, true);
  assert.equal(held.reason, 'reduced-motion');

  const live = rig.update(0.1, { reducedMotion: false });
  close(rig.time, 1.6125);
  assert.equal(live.frame, 48);
  assert.equal(live.play, true);
  assert.equal(live.reason, 'playing');
  const alpha = 1 - Math.exp(-6 * 0.05);
  close(live.blend, alpha);

  const poster = rig.update(0.1, { reducedMotion: true, settings: { posterTime: 2, playbackRate: 1 } });
  assert.equal(rig.time, 2);
  assert.equal(poster.frame, 60);
  assert.equal(poster.blend, 0);
  assert.equal(rig.posterTime, 2);
  assert.equal(rig.posterFrame, 60);

  assert.deepEqual(rig.setTier('low'), {
    quality: 'low',
    frameCap: 15,
    maxDimension: 720,
    posterDimension: 720,
    playbackRate: 0.5,
    enabled: true,
  });
  assert.equal(rig.tier, 'low');
  assert.equal(rig.playbackRate, 0.5);
  assert.deepEqual(rig.setSettings({
    playbackRate: 2,
    posterTime: 9,
    loop: false,
    muted: false,
    playsInline: false,
    autoplay: false,
  }), {
    playbackRate: 2,
    posterTime: 9,
    loop: false,
    muted: false,
    playsInline: false,
    autoplay: false,
  });
  assert.equal(rig.playbackRate, 1);
  assert.equal(rig.posterTime, 4);
  assert.equal(rig.posterFrame, 119);
  assert.deepEqual(rig.settings(), {
    playbackRate: 2,
    posterTime: 9,
    loop: false,
    muted: false,
    playsInline: false,
    autoplay: false,
  });

  const state = rig.state();
  assert.equal(state.loop, false);
  assert.equal(state.muted, false);
  assert.equal(state.playsInline, false);
  assert.equal(state.autoplay, false);
  assert.equal(state.duration, 4);
  assert.equal(state.fps, 30);
  assert.equal(state.posterTime, 4);
  assert.equal(state.tier, 'low');

  const snippet = rig.snippet();
  assert.equal(snippet.name, 'video');
  assert.equal(snippet.tier, 'low');
  assert.equal(snippet.frameCap, 15);
  assert.equal(snippet.muted, false);
  assert.equal(snippet.loop, false);
  assert.equal(snippet.playsInline, false);
  assert.equal(snippet.autoplay, false);
  assert.equal(snippet.posterTime, 4);
  assert.equal(snippet.uniforms.uMuted.value, 0);
  assert.equal(snippet.uniforms.uBlend.value, 0);

  const overridden = rig.snippet({ tier: 'high', time: 1, blend: 0.5 });
  assert.equal(overridden.frameCap, 60);
  assert.equal(overridden.uniforms.uTime.value, 1);
  assert.equal(overridden.uniforms.uBlend.value, 0.5);

  const defaults = createVideoRig({ duration: 4, settings: { posterTime: 9 } });
  defaults.update(0, { reducedMotion: true });
  assert.equal(defaults.posterTime, 4);
  assert.equal(defaults.posterFrame, 119);

  assert.throws(() => createVideoRig(null), TypeError);
  assert.throws(() => createVideoRig([]), TypeError);
  assert.throws(() => createVideoRig({ duration: -1 }), TypeError);
  assert.throws(() => createVideoRig({ fps: 0 }), TypeError);
  assert.throws(() => createVideoRig({ time: -1 }), TypeError);
  assert.throws(() => createVideoRig({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => createVideoRig({ visible: 1 }), TypeError);
  assert.throws(() => createVideoRig({ hidden: 0 }), TypeError);
  assert.throws(() => createVideoRig({ ready: 'yes' }), TypeError);
  assert.throws(() => createVideoRig({ blend: '1' }), TypeError);
  assert.throws(() => createVideoRig({ ease: 0 }), TypeError);
  assert.throws(() => createVideoRig({ settings: null }), TypeError);
  assert.throws(() => rig.update(-1), TypeError);
  assert.throws(() => rig.update(0.1, 'fast'), TypeError);
  assert.throws(() => rig.update(0.1, null), TypeError);
  assert.throws(() => rig.update(0.1, { visible: 1 }), TypeError);
  assert.throws(() => rig.update(0.1, { hidden: 'yes' }), TypeError);
  assert.throws(() => rig.update(0.1, { ready: 1 }), TypeError);
  assert.throws(() => rig.update(0.1, { reducedMotion: 1 }), TypeError);
  assert.throws(() => rig.update(0.1, { duration: -1 }), TypeError);
  assert.throws(() => rig.update(0.1, { fps: 0 }), TypeError);
  assert.throws(() => rig.update(0.1, { time: '1' }), TypeError);
  assert.throws(() => rig.setTime('1'), TypeError);
  assert.throws(() => rig.setTime(Number.NaN), TypeError);
  assert.throws(() => rig.setSettings(null), TypeError);
  assert.throws(() => rig.snippet(null), TypeError);
});

test('videoSnippet pins the MIT shader hash and exposes tier defines and uniforms', () => {
  assert.equal(VIDEO_GLSL_SHA256, hashOf(VIDEO_GLSL));
  assert.match(VIDEO_GLSL, /MIT License/);
  const snippet = videoSnippet();
  assert.equal(snippet.name, 'video');
  assert.equal(snippet.fragment, VIDEO_GLSL);
  assert.equal(snippet.license, 'MIT');
  assert.equal(snippet.sha256, VIDEO_GLSL_SHA256);
  assert.deepEqual(snippet.defines, {
    VIDEO_FRAME_CAP: 60,
    VIDEO_MAX_DIMENSION: 1920,
    VIDEO_POSTER_DIMENSION: 1920,
    VIDEO_MIN_RATE: 0.1,
    VIDEO_MAX_RATE: 4,
  });
  assert.equal(snippet.tier, 'high');
  assert.equal(snippet.frameCap, 60);
  assert.equal(snippet.maxDimension, 1920);
  assert.equal(snippet.posterDimension, 1920);
  assert.equal(snippet.playbackRate, 1);
  assert.equal(snippet.duration, 0);
  assert.equal(snippet.fps, 30);
  assert.equal(snippet.time, 0);
  assert.equal(snippet.posterTime, 0);
  assert.equal(snippet.posterFrame, 0);
  assert.equal(snippet.totalFrames, 1);
  assert.equal(snippet.muted, true);
  assert.equal(snippet.loop, true);
  assert.equal(snippet.playsInline, true);
  assert.equal(snippet.autoplay, true);
  assert.equal(snippet.blend, 1);
  assert.deepEqual(snippet.size, [1920, 1080]);
  assert.equal(snippet.reducedMotion, false);
  assert.equal(snippet.enabled, true);
  assert.equal(snippet.uniforms.uVideo.value, null);
  assert.equal(snippet.uniforms.uPoster.value, null);
  assert.equal(snippet.uniforms.uTime.value, 0);
  assert.equal(snippet.uniforms.uPosterTime.value, 0);
  assert.equal(snippet.uniforms.uPlaybackRate.value, 1);
  assert.equal(snippet.uniforms.uMuted.value, 1);
  assert.equal(snippet.uniforms.uBlend.value, 1);
  assert.deepEqual(snippet.uniforms.uSize.value, [1920, 1080]);

  assert.match(snippet.fragment, /uniform sampler2D uVideo;/);
  assert.match(snippet.fragment, /uniform sampler2D uPoster;/);
  assert.match(snippet.fragment, /uniform float uTime;/);
  assert.match(snippet.fragment, /uniform float uPosterTime;/);
  assert.match(snippet.fragment, /uniform float uPlaybackRate;/);
  assert.match(snippet.fragment, /uniform float uMuted;/);
  assert.match(snippet.fragment, /uniform float uBlend;/);
  assert.match(snippet.fragment, /uniform vec2 uSize;/);

  const videoTexture = {};
  const posterTexture = {};
  const custom = videoSnippet({
    tier: 'low',
    playbackRate: 2,
    posterTime: 2,
    duration: 4,
    fps: 24,
    time: 9,
    muted: false,
    loop: false,
    playsInline: false,
    autoplay: false,
    blend: 0.5,
    size: [640, 360],
    video: videoTexture,
    poster: posterTexture,
  });
  assert.deepEqual(custom.defines, {
    VIDEO_FRAME_CAP: 15,
    VIDEO_MAX_DIMENSION: 720,
    VIDEO_POSTER_DIMENSION: 720,
    VIDEO_MIN_RATE: 0.1,
    VIDEO_MAX_RATE: 4,
  });
  assert.equal(custom.tier, 'low');
  assert.equal(custom.playbackRate, 1);
  assert.equal(custom.time, 4);
  assert.equal(custom.posterTime, 2);
  assert.equal(custom.posterFrame, 48);
  assert.equal(custom.totalFrames, 96);
  assert.equal(custom.muted, false);
  assert.equal(custom.loop, false);
  assert.equal(custom.playsInline, false);
  assert.equal(custom.autoplay, false);
  assert.equal(custom.blend, 0.5);
  assert.deepEqual(custom.size, [640, 360]);
  assert.equal(custom.uniforms.uVideo.value, videoTexture);
  assert.equal(custom.uniforms.uPoster.value, posterTexture);
  assert.equal(custom.uniforms.uTime.value, 4);
  assert.equal(custom.uniforms.uPosterTime.value, 2);
  assert.equal(custom.uniforms.uPlaybackRate.value, 1);
  assert.equal(custom.uniforms.uMuted.value, 0);
  assert.equal(custom.uniforms.uBlend.value, 0.5);
  assert.deepEqual(custom.uniforms.uSize.value, [640, 360]);

  const posterOnly = videoSnippet({
    duration: 2,
    posterTime: 0.5,
    fps: 10,
    reducedMotion: true,
  });
  assert.equal(posterOnly.blend, 0);
  assert.equal(posterOnly.posterTime, 0.5);
  assert.equal(posterOnly.posterFrame, 5);
  assert.equal(posterOnly.totalFrames, 20);
  assert.equal(posterOnly.uniforms.uBlend.value, 0);

  const updated = videoSnippet({ duration: 4, fps: 10 });
  updated.update(0.016, {
    video: videoTexture,
    poster: posterTexture,
    time: 10,
    posterTime: -1,
    playbackRate: 8,
    muted: false,
    blend: 2,
    size: [320, 180],
    reducedMotion: true,
  });
  assert.equal(updated.uniforms.uVideo.value, videoTexture);
  assert.equal(updated.uniforms.uPoster.value, posterTexture);
  assert.equal(updated.uniforms.uTime.value, 4);
  assert.equal(updated.uniforms.uPosterTime.value, 0);
  assert.equal(updated.uniforms.uPlaybackRate.value, 4);
  assert.equal(updated.uniforms.uMuted.value, 0);
  assert.equal(updated.uniforms.uBlend.value, 0);
  assert.deepEqual(updated.uniforms.uSize.value, [320, 180]);
  updated.update(0, { playbackRate: 0.5, reducedMotion: false, blend: 0.25 });
  assert.equal(updated.uniforms.uPlaybackRate.value, 0.5);
  assert.equal(updated.uniforms.uBlend.value, 0.25);
  updated.update(0, null);

  assert.throws(() => videoSnippet(null), TypeError);
  assert.throws(() => videoSnippet([]), TypeError);
  assert.throws(() => videoSnippet({ playbackRate: '1' }), TypeError);
  assert.throws(() => videoSnippet({ playbackRate: Number.NaN }), TypeError);
  assert.throws(() => videoSnippet({ posterTime: '0' }), TypeError);
  assert.throws(() => videoSnippet({ posterTime: Number.NaN }), TypeError);
  assert.throws(() => videoSnippet({ duration: -1 }), TypeError);
  assert.throws(() => videoSnippet({ duration: '4' }), TypeError);
  assert.throws(() => videoSnippet({ fps: 0 }), TypeError);
  assert.throws(() => videoSnippet({ fps: '30' }), TypeError);
  assert.throws(() => videoSnippet({ time: -1 }), TypeError);
  assert.throws(() => videoSnippet({ video: 'canvas' }), TypeError);
  assert.throws(() => videoSnippet({ poster: 1 }), TypeError);
  assert.throws(() => videoSnippet({ reducedMotion: 'yes' }), TypeError);
  assert.throws(() => videoSnippet({ blend: '0.5' }), TypeError);
  assert.throws(() => videoSnippet({ blend: Number.NaN }), TypeError);
  assert.throws(() => videoSnippet({ size: 'fit' }), TypeError);
  assert.throws(() => videoSnippet({ size: [1] }), TypeError);
  assert.throws(() => videoSnippet({ size: [1, '0'] }), TypeError);
  assert.throws(() => videoSnippet({ size: [1, 0] }), TypeError);
  assert.throws(() => videoSnippet({ loop: 'yes' }), TypeError);
  assert.throws(() => videoSnippet({ muted: 1 }), TypeError);
  assert.throws(() => videoSnippet({ playsInline: 'yes' }), TypeError);
  assert.throws(() => videoSnippet({ autoplay: 0 }), TypeError);
  assert.throws(() => updated.update(-1, {}), TypeError);
  assert.throws(() => updated.update(0, 'args'), TypeError);
  assert.throws(() => updated.update(0, { video: 'canvas' }), TypeError);
  assert.throws(() => updated.update(0, { poster: 1 }), TypeError);
  assert.throws(() => updated.update(0, { time: '0' }), TypeError);
  assert.throws(() => updated.update(0, { time: -1 }), TypeError);
  assert.throws(() => updated.update(0, { posterTime: '0' }), TypeError);
  assert.throws(() => updated.update(0, { posterTime: Number.NaN }), TypeError);
  assert.throws(() => updated.update(0, { playbackRate: '1' }), TypeError);
  assert.throws(() => updated.update(0, { playbackRate: Number.NaN }), TypeError);
  assert.throws(() => updated.update(0, { muted: 1 }), TypeError);
  assert.throws(() => updated.update(0, { blend: '0.5' }), TypeError);
  assert.throws(() => updated.update(0, { reducedMotion: 'no' }), TypeError);
  assert.throws(() => updated.update(0, { size: 'grid' }), TypeError);
  assert.throws(() => updated.update(0, { size: [1] }), TypeError);
  assert.throws(() => updated.update(0, { size: [1, 0] }), TypeError);
});

test('the video module imports no three and constructs no scene objects', () => {
  const source = readFileSync(new URL('../src/video/index.js', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /from\s+['"]three['"]/);
  assert.doesNotMatch(source, /import\s*\(?\s*['"]three['"]/);
  assert.doesNotMatch(source, /new\s+THREE\./);
  assert.doesNotMatch(source, /\bnew\s+(Scene|Mesh|Material|WebGLRenderer)\b/);
});

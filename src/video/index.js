// Opt-in video texture playback module: tier frame, dimension, poster-
// dimension and playback-rate budgets; validated and clamped playback
// descriptors; a deterministic clamped poster frame; a pure playback decision
// across tier, visibility, hidden tab, readiness and reduced motion; an eased
// poster-to-video rig with tier-synced playback, reduced-motion poster hold,
// visibility pause and tier switching; and a hash-pinned MIT video GLSL
// snippet. Plain data only: no three import and no scene objects.

const TYPE = (message) => new TypeError(message);

const finite = (value) => typeof value === 'number' && Number.isFinite(value);

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

const clamp01 = (value) => clamp(value, 0, 1);

const TIERS = {
  high: { frameCap: 60, maxDimension: 1920, posterDimension: 1920, playbackRate: 1 },
  medium: { frameCap: 30, maxDimension: 1280, posterDimension: 1280, playbackRate: 0.75 },
  low: { frameCap: 15, maxDimension: 720, posterDimension: 720, playbackRate: 0.5 },
};

function qualityOf(tier) {
  const value = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  if (value === 'medium' || value === 'low') return value;
  if (value === 'static' || value === 'paused' || value === 'unavailable') return 'low';
  return 'high';
}

function number(value, name) {
  if (!finite(value)) {
    throw TYPE(`${name} must be a finite number`);
  }
  return value;
}

function positive(value, name) {
  if (!finite(value) || value <= 0) {
    throw TYPE(`${name} must be a finite number above 0`);
  }
  return value;
}

function nonNegative(value, name) {
  if (!finite(value) || value < 0) {
    throw TYPE(`${name} must be a finite number at least 0`);
  }
  return value;
}

function range(value, min, max, name) {
  return clamp(number(value, name), min, max);
}

function booleanOf(value, name) {
  if (typeof value !== 'boolean') {
    throw TYPE(`${name} must be a boolean`);
  }
  return value;
}

function optionsOf(value, name) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw TYPE(`${name}: options must be an object`);
  }
  return value;
}

function textureOf(value, name) {
  if (value !== null && typeof value !== 'object' && typeof value !== 'function') {
    throw TYPE(`${name} must be a texture, null or undefined`);
  }
  return value;
}

function sizeOf(value, name) {
  if (!Array.isArray(value) || value.length !== 2) {
    throw TYPE(`${name} must be a two-number array`);
  }
  return value.map((entry, index) => positive(entry, `${name}[${index}]`));
}

function totalFramesOf(duration, fps) {
  return Math.max(1, Math.round(duration * fps));
}

function frameAt(value, duration, fps) {
  if (duration <= 0) return 0;
  const total = totalFramesOf(duration, fps);
  const index = Math.floor(value * fps + 1e-9);
  return Math.min(total - 1, Math.max(0, index));
}

/** Resolve tier budgets for video playback; unknown tiers fall back to high. */
export function resolveVideoTier(tier = 'high') {
  const quality = qualityOf(tier);
  const { frameCap, maxDimension, posterDimension, playbackRate } = TIERS[quality];
  return { quality, frameCap, maxDimension, posterDimension, playbackRate, enabled: true };
}

/**
 * Validated video descriptor: playback rate, poster time, loop, muted,
 * playsInline and autoplay. Numeric fields clamp to a safe range and boolean
 * fields throw on non-boolean values.
 */
export function videoSettings(options = {}) {
  const opts = optionsOf(options, 'videoSettings');
  const playbackRate = opts.playbackRate === undefined ? 1 : range(opts.playbackRate, 0.1, 4, 'videoSettings: playbackRate');
  const posterTime = opts.posterTime === undefined ? 0 : range(opts.posterTime, 0, 3600, 'videoSettings: posterTime');
  const loop = opts.loop === undefined ? true : booleanOf(opts.loop, 'videoSettings: loop');
  const muted = opts.muted === undefined ? true : booleanOf(opts.muted, 'videoSettings: muted');
  const playsInline = opts.playsInline === undefined ? true : booleanOf(opts.playsInline, 'videoSettings: playsInline');
  const autoplay = opts.autoplay === undefined ? true : booleanOf(opts.autoplay, 'videoSettings: autoplay');
  return { playbackRate, posterTime, loop, muted, playsInline, autoplay };
}

/**
 * Deterministic poster frame: the poster time clamps to the duration and maps
 * to a clamped frame index, total frame count and normalised position.
 */
export function posterFrame(duration, posterTime, options = {}) {
  const seconds = nonNegative(duration, 'posterFrame: duration');
  const offset = nonNegative(posterTime, 'posterFrame: posterTime');
  const opts = optionsOf(options, 'posterFrame');
  const fps = opts.fps === undefined ? 30 : positive(opts.fps, 'posterFrame: fps');
  const time = seconds > 0 ? Math.min(offset, seconds) : 0;
  const totalFrames = totalFramesOf(seconds, fps);
  const frame = frameAt(time, seconds, fps);
  const normalized = seconds > 0 ? time / seconds : 0;
  return { time, frame, totalFrames, normalized, fps };
}

/**
 * Pure playback decision across tier, visibility, hidden tab, readiness and
 * reduced motion. Playback and frame upload only when visible, ready and
 * motion is allowed; the poster holds under reduced motion or before ready;
 * the playback rate is tier-synced and clamped.
 */
export function playbackState(input = {}) {
  const state = optionsOf(input, 'playbackState');
  const tier = resolveVideoTier(state.tier === undefined ? 'high' : state.tier);
  const visible = state.visible === undefined ? true : booleanOf(state.visible, 'playbackState: visible');
  const hidden = state.hidden === undefined ? false : booleanOf(state.hidden, 'playbackState: hidden');
  const reducedMotion = state.reducedMotion === undefined
    ? false
    : booleanOf(state.reducedMotion, 'playbackState: reducedMotion');
  const ready = state.ready === undefined ? true : booleanOf(state.ready, 'playbackState: ready');
  const baseRate = state.playbackRate === undefined
    ? 1
    : range(state.playbackRate, 0.1, 4, 'playbackState: playbackRate');
  const playbackRate = clamp(tier.playbackRate * baseRate, 0.1, 4);
  const play = visible && !hidden && ready && !reducedMotion;
  const poster = reducedMotion || !ready;
  const reason = reducedMotion
    ? 'reduced-motion'
    : !ready
      ? 'not-ready'
      : hidden
        ? 'hidden'
        : !visible
          ? 'offscreen'
          : 'playing';
  return {
    play,
    upload: play,
    poster,
    pause: !play,
    visible,
    hidden,
    reducedMotion,
    ready,
    tier: tier.quality,
    frameCap: tier.frameCap,
    maxDimension: tier.maxDimension,
    playbackRate,
    reason,
  };
}

export const VIDEO_GLSL_SHA256 = '7242e21fe70a7d8f6c9f3a94f70b48f4a8c10382ebfcee45cfd8b3549e683ce8';

export const VIDEO_GLSL = String.raw`// Proscenium video helper - MIT License
// Video texture playback: frame-capped live sample blended over a poster frame.
precision highp float;
uniform sampler2D uVideo;
uniform sampler2D uPoster;
uniform float uTime;
uniform float uPosterTime;
uniform float uPlaybackRate;
uniform float uMuted;
uniform float uBlend;
uniform vec2 uSize;
varying vec2 vUv;
void main() {
  vec2 uv = clamp(vUv, 0.0, 1.0);
  vec3 live = texture2D(uVideo, uv).rgb;
  vec3 poster = texture2D(uPoster, uv).rgb;
  float span = max(uTime - uPosterTime, 0.0);
  float rate = clamp(uPlaybackRate, VIDEO_MIN_RATE, VIDEO_MAX_RATE);
  float cap = max(float(VIDEO_FRAME_CAP), 1.0);
  float gate = clamp(span * rate * cap / max(float(VIDEO_MAX_DIMENSION), 1.0), 0.0, 1.0);
  vec3 color = mix(poster, live, clamp(uBlend, 0.0, 1.0) * gate);
  float level = mix(0.85, 1.0, step(0.5, uMuted));
  vec2 fitted = clamp(uSize / max(float(VIDEO_MAX_DIMENSION), 1.0), 0.0, 1.0);
  gl_FragColor = vec4(clamp(color * level * mix(0.95, 1.0, fitted.x), 0.0, 1.0), 1.0);
}`;

/**
 * Video snippet descriptor: tier defines VIDEO_FRAME_CAP, VIDEO_MAX_DIMENSION,
 * VIDEO_POSTER_DIMENSION, VIDEO_MIN_RATE and VIDEO_MAX_RATE, uniforms for the
 * live and poster textures, time, poster time, playback rate, mute, blend and
 * size, and a pinned MIT shader hash. No three import.
 */
export function videoSnippet(options = {}) {
  const opts = optionsOf(options, 'videoSnippet');
  const tier = resolveVideoTier(opts.tier === undefined ? 'high' : opts.tier);
  const cfg = videoSettings({
    playbackRate: opts.playbackRate,
    posterTime: opts.posterTime,
    loop: opts.loop,
    muted: opts.muted,
    playsInline: opts.playsInline,
    autoplay: opts.autoplay,
  });
  const duration = opts.duration === undefined ? 0 : nonNegative(opts.duration, 'videoSnippet: duration');
  const fps = opts.fps === undefined ? 30 : positive(opts.fps, 'videoSnippet: fps');
  const requestedTime = opts.time === undefined ? 0 : nonNegative(opts.time, 'videoSnippet: time');
  const time = duration > 0 ? Math.min(requestedTime, duration) : requestedTime;
  const posterTime = duration > 0 ? Math.min(cfg.posterTime, duration) : cfg.posterTime;
  const poster = posterFrame(duration, posterTime, { fps });
  const rate = clamp(tier.playbackRate * cfg.playbackRate, 0.1, 4);
  const video = opts.video === undefined ? null : textureOf(opts.video, 'videoSnippet: video');
  const posterTexture = opts.poster === undefined ? null : textureOf(opts.poster, 'videoSnippet: poster');
  const reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'videoSnippet: reducedMotion');
  const blend = opts.blend === undefined
    ? (reducedMotion ? 0 : 1)
    : range(opts.blend, 0, 1, 'videoSnippet: blend');
  const size = opts.size === undefined ? [1920, 1080] : sizeOf(opts.size, 'videoSnippet: size');
  const uniforms = {
    uVideo: { value: video },
    uPoster: { value: posterTexture },
    uTime: { value: time },
    uPosterTime: { value: posterTime },
    uPlaybackRate: { value: rate },
    uMuted: { value: cfg.muted ? 1 : 0 },
    uBlend: { value: blend },
    uSize: { value: [...size] },
  };
  return {
    name: 'video',
    fragment: VIDEO_GLSL,
    uniforms,
    defines: {
      VIDEO_FRAME_CAP: tier.frameCap,
      VIDEO_MAX_DIMENSION: tier.maxDimension,
      VIDEO_POSTER_DIMENSION: tier.posterDimension,
      VIDEO_MIN_RATE: 0.1,
      VIDEO_MAX_RATE: 4,
    },
    tier: tier.quality,
    frameCap: tier.frameCap,
    maxDimension: tier.maxDimension,
    posterDimension: tier.posterDimension,
    playbackRate: rate,
    duration,
    fps,
    time,
    posterTime,
    posterFrame: poster.frame,
    totalFrames: poster.totalFrames,
    muted: cfg.muted,
    loop: cfg.loop,
    playsInline: cfg.playsInline,
    autoplay: cfg.autoplay,
    blend,
    size,
    reducedMotion,
    enabled: tier.enabled,
    license: 'MIT',
    sha256: VIDEO_GLSL_SHA256,
    update(dt, params) {
      if (!finite(dt) || dt < 0) {
        throw TYPE('videoSnippet.update: dt must be a finite number at least 0');
      }
      if (!params) return;
      const values = optionsOf(params, 'videoSnippet.update');
      if (values.video !== undefined) {
        uniforms.uVideo.value = textureOf(values.video, 'videoSnippet.update: video');
      }
      if (values.poster !== undefined) {
        uniforms.uPoster.value = textureOf(values.poster, 'videoSnippet.update: poster');
      }
      if (values.time !== undefined) {
        const next = nonNegative(values.time, 'videoSnippet.update: time');
        uniforms.uTime.value = duration > 0 ? Math.min(next, duration) : next;
      }
      if (values.posterTime !== undefined) {
        const next = range(values.posterTime, 0, 3600, 'videoSnippet.update: posterTime');
        uniforms.uPosterTime.value = duration > 0 ? Math.min(next, duration) : next;
      }
      if (values.playbackRate !== undefined) {
        const next = range(values.playbackRate, 0.1, 4, 'videoSnippet.update: playbackRate');
        uniforms.uPlaybackRate.value = clamp(tier.playbackRate * next, 0.1, 4);
      }
      if (values.muted !== undefined) {
        uniforms.uMuted.value = booleanOf(values.muted, 'videoSnippet.update: muted') ? 1 : 0;
      }
      if (values.blend !== undefined) {
        uniforms.uBlend.value = range(values.blend, 0, 1, 'videoSnippet.update: blend');
      }
      if (values.reducedMotion !== undefined) {
        if (booleanOf(values.reducedMotion, 'videoSnippet.update: reducedMotion')) {
          uniforms.uBlend.value = 0;
        }
      }
      if (values.size !== undefined) {
        uniforms.uSize.value = sizeOf(values.size, 'videoSnippet.update: size');
      }
    },
  };
}

/**
 * Video rig: aligned playback time, poster-to-video eased blend, tier-synced
 * playback rate, poster hold under reduced motion and before ready, pause when
 * hidden or offscreen, tier switching, settings, poster, state and snippet
 * helpers.
 */
export function createVideoRig(options = {}) {
  const opts = optionsOf(options, 'createVideoRig');
  let tier = resolveVideoTier(opts.tier === undefined ? 'high' : opts.tier);
  let cfg = videoSettings(opts.settings === undefined ? {} : opts.settings);
  const ease = opts.ease === undefined ? 6 : positive(opts.ease, 'createVideoRig: ease');
  let duration = opts.duration === undefined ? 0 : nonNegative(opts.duration, 'createVideoRig: duration');
  let fps = opts.fps === undefined ? 30 : positive(opts.fps, 'createVideoRig: fps');
  let time = opts.time === undefined ? 0 : nonNegative(opts.time, 'createVideoRig: time');
  let reducedMotion = opts.reducedMotion === undefined
    ? false
    : booleanOf(opts.reducedMotion, 'createVideoRig: reducedMotion');
  let visible = opts.visible === undefined ? true : booleanOf(opts.visible, 'createVideoRig: visible');
  let hidden = opts.hidden === undefined ? false : booleanOf(opts.hidden, 'createVideoRig: hidden');
  let ready = opts.ready === undefined ? true : booleanOf(opts.ready, 'createVideoRig: ready');
  let blend = opts.blend === undefined ? 0 : range(opts.blend, 0, 1, 'createVideoRig: blend');

  function clampTime() {
    if (duration > 0) time = Math.min(time, duration);
  }
  clampTime();

  function setTier(nextTier) {
    tier = resolveVideoTier(nextTier);
    return { ...tier };
  }

  function setSettings(next) {
    cfg = videoSettings(next);
    return { ...cfg };
  }

  function settingsView() {
    return { ...cfg };
  }

  function posterTimeOf() {
    return duration > 0 ? Math.min(cfg.posterTime, duration) : cfg.posterTime;
  }

  function posterOf() {
    return posterFrame(duration, cfg.posterTime, { fps });
  }

  function rawState() {
    return playbackState({
      tier: tier.quality,
      visible,
      hidden,
      reducedMotion,
      ready,
      playbackRate: cfg.playbackRate,
    });
  }

  function setTime(value) {
    const requested = nonNegative(value, 'createVideoRig.setTime: time');
    time = duration > 0 ? Math.min(requested, duration) : requested;
    return time;
  }

  function snapshot() {
    const state = rawState();
    const poster = posterOf();
    const frame = state.poster ? poster.frame : frameAt(time, duration, fps);
    return {
      ...state,
      time,
      frame,
      fps,
      duration,
      posterTime: posterTimeOf(),
      loop: cfg.loop,
      muted: cfg.muted,
      playsInline: cfg.playsInline,
      autoplay: cfg.autoplay,
      blend,
    };
  }

  function update(dt, state = {}) {
    if (!finite(dt) || dt < 0) {
      throw TYPE('createVideoRig.update: dt must be a finite number at least 0');
    }
    const states = optionsOf(state, 'createVideoRig.update');
    if (states.tier !== undefined) setTier(states.tier);
    if (states.settings !== undefined) setSettings(states.settings);
    if (states.reducedMotion !== undefined) {
      reducedMotion = booleanOf(states.reducedMotion, 'createVideoRig.update: reducedMotion');
    }
    if (states.visible !== undefined) visible = booleanOf(states.visible, 'createVideoRig.update: visible');
    if (states.hidden !== undefined) hidden = booleanOf(states.hidden, 'createVideoRig.update: hidden');
    if (states.ready !== undefined) ready = booleanOf(states.ready, 'createVideoRig.update: ready');
    if (states.duration !== undefined) {
      duration = nonNegative(states.duration, 'createVideoRig.update: duration');
      clampTime();
    }
    if (states.fps !== undefined) fps = positive(states.fps, 'createVideoRig.update: fps');
    if (states.time !== undefined) setTime(states.time);
    const live = rawState();
    if (live.play) {
      if (duration > 0) {
        time += dt * live.playbackRate;
        if (cfg.loop) {
          time %= duration;
        } else {
          time = Math.min(time, duration);
        }
      }
    } else if (live.poster) {
      time = posterTimeOf();
    }
    const targetBlend = live.play ? 1 : 0;
    if (reducedMotion) {
      blend = 0;
    } else {
      const step = Math.min(dt, 0.05);
      const alpha = 1 - Math.exp(-ease * step);
      blend = clamp01(blend + (targetBlend - blend) * alpha);
    }
    return snapshot();
  }

  function snippet(overrides = {}) {
    const extra = optionsOf(overrides, 'createVideoRig.snippet');
    return videoSnippet({
      tier: tier.quality,
      ...cfg,
      duration,
      fps,
      time,
      blend,
      reducedMotion,
      ...extra,
    });
  }

  return {
    setTier,
    setSettings,
    settings: settingsView,
    poster: posterOf,
    setTime,
    update,
    state: snapshot,
    snippet,
    get tier() { return tier.quality; },
    get frameCap() { return tier.frameCap; },
    get maxDimension() { return tier.maxDimension; },
    get posterDimension() { return tier.posterDimension; },
    get playbackRate() { return rawState().playbackRate; },
    get ease() { return ease; },
    get duration() { return duration; },
    get fps() { return fps; },
    get time() { return time; },
    get frame() { return snapshot().frame; },
    get posterTime() { return posterTimeOf(); },
    get posterFrame() { return posterOf().frame; },
    get totalFrames() { return posterOf().totalFrames; },
    get blend() { return blend; },
    get reducedMotion() { return reducedMotion; },
    get visible() { return visible; },
    get hidden() { return hidden; },
    get ready() { return ready; },
    get playing() { return rawState().play; },
    get posterMode() { return rawState().poster; },
    get enabled() { return tier.enabled; },
  };
}

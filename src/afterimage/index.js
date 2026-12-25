// Opt-in afterimage core contract: one core that morphs between a threaded
// spindle and a luminous cloud along chapter progress, with deterministic
// golden-angle strand offsets, a residual afterimage echo, tier strand,
// particle and resolution budgets and a static reduced-motion core.
// Plain data only: no three import and no DOM access.

const T = (m) => { throw new TypeError(m); };
const O = (v) => { if (v === null || typeof v !== 'object' || Array.isArray(v)) T('object'); return v; };
const N = (v) => { if (typeof v !== 'number' || !Number.isFinite(v)) T('number'); return v; };
const B = (v) => { if (typeof v !== 'boolean') T('boolean'); return v; };
const S = (v) => { if (typeof v !== 'string' || v.trim() === '') T('string'); return v; };
const C = (v, a, b) => Math.min(b, Math.max(a, v));
const R = (v) => Number(v.toFixed(4));
const CHAPTERS = ['signal', 'drift', 'fracture', 'return'];
const POSES = {
  signal: { morph: 0.05, spread: 0.12, echo: 0.00 },
  drift: { morph: 0.45, spread: 0.42, echo: 0.15 },
  fracture: { morph: 0.80, spread: 0.78, echo: 0.22 },
  return: { morph: 0.18, spread: 0.08, echo: 0.65 },
};
const TIERS = {
  high: { maxStrands: 24, maxParticles: 2048, maxResolution: 2, maxEchoMs: 900 },
  medium: { maxStrands: 14, maxParticles: 1024, maxResolution: 1.5, maxEchoMs: 600 },
  low: { maxStrands: 6, maxParticles: 256, maxResolution: 1, maxEchoMs: 200 },
};
const GOLDEN = 2.399963229728653;
const TAU = Math.PI * 2;

export const AFTERIMAGE_CHAPTERS = Object.freeze([...CHAPTERS]);

export function resolveAfterimageTier(tier = 'high') {
  const v = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  const quality = v === 'medium' || v === 'low' ? v
    : ['static', 'paused', 'unavailable'].includes(v) ? 'low' : 'high';
  return { quality, ...TIERS[quality], enabled: true };
}

function chapterOf(v) {
  const c = S(v);
  if (!CHAPTERS.includes(c)) T('chapter');
  return c;
}

export function afterimageSettings(options = {}) {
  const o = O(options);
  const budget = resolveAfterimageTier(o.tier === undefined ? 'high' : o.tier);
  const bool = (k, d) => (o[k] === undefined ? d : B(o[k]));
  const num = (k, d, a, b) => (o[k] === undefined ? d : C(N(o[k]), a, b));
  return {
    chapter: o.chapter === undefined ? 'signal' : chapterOf(o.chapter),
    progress: num('progress', 0, 0, 1),
    strands: Math.floor(num('strands', Math.min(12, budget.maxStrands), 0, budget.maxStrands)),
    particles: Math.floor(num('particles', Math.min(256, budget.maxParticles), 0, budget.maxParticles)),
    resolution: num('resolution', Math.min(1.5, budget.maxResolution), 0.5, budget.maxResolution),
    echoMs: Math.round(num('echoMs', Math.min(450, budget.maxEchoMs), 0, budget.maxEchoMs)),
    reducedMotion: bool('reducedMotion', false),
    reducedMotionMs: Math.round(num('reducedMotionMs', 120, 0, 1000)),
    tier: budget.quality,
  };
}

export function afterimagePose(chapter = 'signal') {
  const c = chapterOf(chapter);
  const pose = POSES[c];
  return { chapter: c, index: CHAPTERS.indexOf(c), morph: pose.morph, spread: pose.spread, echo: pose.echo };
}

export function afterimageCore(progress, options = {}) {
  const o = O(options);
  const raw = progress === undefined ? (o.progress === undefined ? 0 : o.progress) : progress;
  const s = afterimageSettings({ ...o, progress: raw });
  const pose = POSES[s.chapter];
  const drift = s.reducedMotion ? 0 : (s.progress - 0.5) * 0.24;
  const sweep = s.reducedMotion ? 0 : (s.progress - 0.5) * 0.16;
  const morph = R(C(pose.morph + drift, 0, 1));
  return {
    chapter: s.chapter,
    progress: s.progress,
    morph,
    spindleWeight: R(1 - morph),
    cloudWeight: morph,
    spread: R(C(pose.spread + sweep, 0, 1)),
    radius: R(0.5 + 0.5 * morph),
    static: s.reducedMotion,
    tier: s.tier,
  };
}

export function afterimageStrands(options = {}) {
  const s = afterimageSettings(options);
  const core = afterimageCore(s.progress, s);
  const rows = [];
  for (let i = 0; i < s.strands; i += 1) {
    const t = s.strands <= 1 ? 0 : i / (s.strands - 1);
    rows.push({
      index: i,
      angle: R((i * GOLDEN) % TAU),
      offset: R(core.spread * (0.25 + 0.75 * t)),
      twist: R(0.5 + 0.5 * Math.sin(i * 1.7)),
      weight: R(1 - 0.5 * t),
    });
  }
  return rows;
}

export function afterimageEcho(options = {}) {
  const s = afterimageSettings(options);
  const pose = POSES[s.chapter];
  const strength = R(C(pose.echo + (s.reducedMotion ? 0 : s.progress * 0.08), 0, 1));
  const decayMs = s.reducedMotion || strength === 0 ? 0 : Math.round(s.echoMs * strength);
  return {
    chapter: s.chapter,
    strength,
    decayMs,
    enabled: strength > 0,
    fading: !s.reducedMotion && decayMs > 0,
    static: s.reducedMotion,
    tier: s.tier,
  };
}

export function createAfterimage(options = {}) {
  const o = O(options);
  const rawSettings = o.settings === undefined ? {} : O(o.settings);
  let tier = o.tier === undefined ? 'high' : o.tier;
  let settings = afterimageSettings({
    ...rawSettings,
    ...(o.chapter === undefined ? {} : { chapter: chapterOf(o.chapter) }),
    ...(o.progress === undefined ? {} : { progress: o.progress }),
    tier,
  });
  let elapsedMs = 0;
  let echoElapsedMs = 0;
  let pulseStrength = 0;
  let revision = 0;
  let destroyed = false;

  const echoNow = () => {
    const base = afterimageEcho(settings);
    if (pulseStrength <= 0) return { ...base, pulse: 0, remainingMs: 0 };
    const total = settings.reducedMotion ? 0 : settings.echoMs * pulseStrength;
    const remaining = settings.reducedMotion ? 0 : Math.max(0, total - echoElapsedMs);
    return { ...base, pulse: R(pulseStrength), remainingMs: Math.round(remaining), fading: remaining > 0 };
  };
  const snapshot = () => ({
    chapter: settings.chapter,
    progress: settings.progress,
    core: afterimageCore(settings.progress, settings),
    strands: afterimageStrands(settings),
    echo: echoNow(),
    elapsedMs,
    tier: resolveAfterimageTier(tier),
    settings: { ...settings },
    revision,
    destroyed,
  });
  const bump = () => { revision += 1; return snapshot(); };

  return {
    setChapter(chapter, next = {}) {
      if (destroyed) return snapshot();
      const c = chapterOf(chapter);
      const n = next === undefined ? {} : O(next);
      settings = afterimageSettings({ ...settings, ...n, chapter: c });
      return bump();
    },
    setProgress(progress) {
      if (destroyed) return snapshot();
      settings = afterimageSettings({ ...settings, progress });
      return bump();
    },
    pulse(strength = 1) {
      if (destroyed) return snapshot();
      pulseStrength = C(N(strength), 0, 1);
      echoElapsedMs = 0;
      return bump();
    },
    tick(dt) {
      const d = N(dt);
      if (d < 0) T('nonnegative');
      if (destroyed) return snapshot();
      elapsedMs += d;
      if (pulseStrength > 0 && !settings.reducedMotion) {
        echoElapsedMs += d;
        if (echoElapsedMs >= settings.echoMs * pulseStrength) {
          pulseStrength = 0;
          echoElapsedMs = 0;
        }
      }
      return bump();
    },
    setTier(next) {
      if (destroyed) return snapshot();
      tier = next;
      settings = afterimageSettings({ ...settings, tier });
      return bump();
    },
    setSettings(next) {
      if (destroyed) return snapshot();
      const n = O(next);
      settings = afterimageSettings({ ...settings, ...n, tier });
      return bump();
    },
    snapshot,
    destroy() {
      if (destroyed) return snapshot();
      destroyed = true;
      return bump();
    },
  };
}

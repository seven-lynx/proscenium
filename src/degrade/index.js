// Opt-in software-GL downgrade and canvas reserve for phase 271: tier memory, draw-call and
// DPR ceilings, validated and clamped downgrade settings, a failIfMajorPerformanceCaveat
// probe with a software decision from an injected result and renderer string, a DPR rung
// ladder from the tier cap down to a floor, a CSS canvas-box reserve whose placeholder can
// never collapse, a readable DOM fallback that keeps the mount in place rather than
// ejecting it, and a controller with a reduced-motion static reserve. Plain data only: no
// three import and no browser object access.

const T = (m) => { throw new TypeError(m); };
const O = (v) => { if (v === null || typeof v !== 'object' || Array.isArray(v)) T('object'); return v; };
const N = (v) => { if (typeof v !== 'number' || !Number.isFinite(v)) T('number'); return v; };
const B = (v) => { if (typeof v !== 'boolean') T('boolean'); return v; };
const S = (v) => { if (typeof v !== 'string' || v.trim() === '') T('string'); return v; };
const C = (v, a, b) => Math.min(b, Math.max(a, v));

const TIERS = {
  high: { maxMemoryMb: 512, maxDrawCalls: 900, maxDpr: 2 },
  medium: { maxMemoryMb: 256, maxDrawCalls: 400, maxDpr: 1.5 },
  low: { maxMemoryMb: 96, maxDrawCalls: 120, maxDpr: 1 },
};

const RUNGS = [3, 2.5, 2, 1.75, 1.5, 1.25, 1, 0.75, 0.5];
const FLOOR = 0.5;
const ASPECT_MIN = 0.25;
const ASPECT_MAX = 4;
const HEIGHT_MIN = 120;
const HEIGHT_MAX = 720;
const FORMATS = ['webgl2', 'webgl1'];
const POWER = ['default', 'high-performance', 'low-power'];
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i;
const TEXT = 'This scene needs WebGL. Its content is still readable below.';
const BACKGROUND = '#0b0d10';

export function resolveDegradeTier(tier = 'high') {
  const v = typeof tier === 'string' ? tier : tier?.quality ?? tier?.tier;
  const quality = v === 'medium' || v === 'low' ? v
    : ['static', 'paused', 'unavailable'].includes(v) ? 'low' : 'high';
  return { quality, ...TIERS[quality] };
}

export function degradeSettings(options = {}) {
  const o = O(options);
  const tier = resolveDegradeTier(o.tier === undefined ? 'high' : o.tier);
  const dprCap = o.dprCap === undefined ? tier.maxDpr : C(N(o.dprCap), FLOOR, tier.maxDpr);
  const aspect = o.aspect === undefined ? 16 / 9 : C(N(o.aspect), ASPECT_MIN, ASPECT_MAX);
  const minHeight = o.minHeight === undefined ? 240 : C(N(o.minHeight), HEIGHT_MIN, HEIGHT_MAX);
  const format = o.format === undefined ? 'webgl2' : S(o.format);
  if (!FORMATS.includes(format)) T('format');
  const fallbackText = o.fallbackText === undefined ? TEXT : S(o.fallbackText);
  const background = o.background === undefined ? BACKGROUND : S(o.background);
  const reducedMotion = o.reducedMotion === undefined ? false : B(o.reducedMotion);
  return { dprCap, aspect, minHeight, format, fallbackText, background, reducedMotion, tier: tier.quality };
}

export function caveatProbe(attributes = {}, probe = {}) {
  const a = O(attributes);
  const p = O(probe);
  const failIfMajorPerformanceCaveat = a.failIfMajorPerformanceCaveat === undefined
    ? true : B(a.failIfMajorPerformanceCaveat);
  const antialias = a.antialias === undefined ? true : B(a.antialias);
  const powerPreference = a.powerPreference === undefined ? 'default' : S(a.powerPreference);
  if (!POWER.includes(powerPreference)) T('powerPreference');
  const caveat = p.caveat === undefined || p.caveat === null ? null : B(p.caveat);
  const renderer = p.renderer === undefined ? ''
    : typeof p.renderer === 'string' ? p.renderer : T('renderer');
  const software = caveat === true || SOFTWARE.test(renderer);
  const reason = SOFTWARE.test(renderer) ? 'renderer'
    : caveat === true ? 'caveat' : caveat === false ? 'none' : 'unprobed';
  return {
    attributes: { failIfMajorPerformanceCaveat, powerPreference, antialias },
    requested: failIfMajorPerformanceCaveat,
    caveat,
    renderer,
    software,
    reason,
  };
}

// The ladder descends a fixed rung list, so two runs over one cap pick the same next step:
// a DPR chosen by eye is a resolution nobody can reproduce.
export function dprLadder(options = 2) {
  const o = typeof options === 'number' ? { dprCap: options } : O(options);
  const tier = resolveDegradeTier(o.tier === undefined ? 'high' : o.tier);
  const cap = C(o.dprCap === undefined ? tier.maxDpr : N(o.dprCap), FLOOR, tier.maxDpr);
  const floor = C(o.floor === undefined ? FLOOR : N(o.floor), FLOOR, cap);
  const rungs = RUNGS.filter((rung) => rung <= cap && rung >= floor);
  if (!rungs.includes(cap)) rungs.unshift(cap);
  return {
    tier: tier.quality,
    cap,
    floor,
    rungs,
    next: rungs.length > 1 ? rungs[1] : floor,
    atFloor: rungs.length <= 1,
  };
}

// The reserved box is the readable fallback: an aspect ratio and a minimum height hold the
// space a canvas would have taken, so a failed context does not collapse the page under the
// reader - and the placeholder carries the same minimum, because a placeholder that shrinks
// to its text is the collapse this descriptor exists to prevent.
export function reserveDescriptor(options = {}) {
  const settings = degradeSettings(options);
  const aspect = Number(settings.aspect.toFixed(4));
  const aspectRatio = settings.aspect === 16 / 9 ? '16 / 9' : String(aspect);
  const minHeight = `${settings.minHeight}px`;
  const style = [
    'display: block',
    'position: relative',
    'width: 100%',
    'height: auto',
    `min-height: ${minHeight}`,
    `aspect-ratio: ${aspectRatio}`,
    `background: ${settings.background}`,
  ].join('; ');
  return {
    aspect,
    aspectRatio,
    width: '100%',
    height: 'auto',
    minHeight,
    background: settings.background,
    style: `${style};`,
    placeholder: {
      text: settings.fallbackText,
      role: 'status',
      display: 'block',
      minHeight,
      hidden: false,
      collapse: false,
    },
    reducedMotion: settings.reducedMotion,
    static: settings.reducedMotion,
    animated: !settings.reducedMotion,
  };
}

// A fallback that ejects the mount also throws away the element the scene would have
// attached to, so the plan keeps it and writes the readable copy inside the reserved box.
export function fallbackPlan(options = {}) {
  const o = O(options);
  const settings = degradeSettings(o);
  const mount = o.mount === undefined ? 'scene' : S(o.mount);
  const reserve = reserveDescriptor(o);
  const style = [
    'display: flex',
    'align-items: center',
    'justify-content: center',
    'padding: 1.5rem',
    `min-height: ${reserve.minHeight}`,
    `background: ${settings.background}`,
    'color: #e6e9ef',
    'font: 500 1rem/1.5 system-ui, sans-serif',
    `transition: ${settings.reducedMotion ? 'none' : 'background 120ms linear'}`,
  ].join('; ');
  return {
    mount,
    text: settings.fallbackText,
    keepMount: true,
    eject: false,
    role: 'status',
    ariaLive: 'polite',
    reserve,
    style: `${style};`,
  };
}

export function createDegrade(options = {}) {
  const o = O(options);
  const mount = o.mount === undefined ? 'scene' : S(o.mount);
  const attributes = o.attributes === undefined ? {} : O(o.attributes);
  const raw = o.settings === undefined ? {} : O(o.settings);
  let tier = o.tier === undefined ? 'high' : o.tier;
  let settings = degradeSettings({ ...raw, ...o, tier });
  let probeInput = o.probe === undefined ? {} : O(o.probe);
  let disposed = false;

  const build = () => ({
    tier: resolveDegradeTier(tier),
    settings: { ...settings },
    probe: caveatProbe(attributes, probeInput),
    ladder: dprLadder({ dprCap: settings.dprCap, tier }),
    reserve: reserveDescriptor(settings),
    fallback: fallbackPlan({ ...settings, mount }),
  });
  const snapshot = () => ({
    state: disposed ? 'disposed' : 'active',
    ...build(),
    static: settings.reducedMotion,
  });

  return {
    probe(next) {
      if (next !== undefined) probeInput = O(next);
      return snapshot();
    },
    ladder() {
      return snapshot().ladder;
    },
    reserve() {
      return snapshot().reserve;
    },
    fallback() {
      return snapshot().fallback;
    },
    setTier(next) {
      if (typeof next !== 'string'
        && (next === null || typeof next !== 'object' || Array.isArray(next))) T('tier');
      if (disposed) return snapshot();
      tier = next;
      // A tier switch caps the DPR at the new ceiling and keeps the reserve and fallback
      // knobs as they are, so a raise never restores a resolution the lower tier refused.
      settings = degradeSettings({
        ...settings, dprCap: Math.min(settings.dprCap, resolveDegradeTier(tier).maxDpr), tier,
      });
      return snapshot();
    },
    setSettings(next) {
      const patch = O(next);
      if (disposed) return snapshot();
      settings = degradeSettings({ ...settings, ...patch, tier });
      return snapshot();
    },
    snapshot,
    dispose() {
      if (disposed) return snapshot();
      disposed = true;
      return snapshot();
    },
  };
}

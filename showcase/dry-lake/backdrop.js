// Dry Lake backdrop: with no WebGL2 the page keeps every word, and the surface
// behind the column is designed from the same tokens as the canvas. Five
// compositions, one per chapter, built only from gradients: no image, no
// network, nothing that can fail to load.

import { contrastRatio } from '../../src/color/index.js';

export const TOKENS = Object.freeze({
  chalk: '#F7F5EF',
  salt: '#8E9BA0',
  water: '#C8D6D8',
  ink: '#1B1D1E',
  rust: '#B4602F',
  link: '#964B22',
  muted: '#565F63',
});

const TOKEN_ORDER = ['chalk', 'salt', 'water', 'ink', 'rust', 'link', 'muted'];

function line(at, color, weight = 1) {
  return `linear-gradient(to bottom, transparent calc(${at}% - ${weight}px), ${color} calc(${at}% - ${weight}px), ${color} ${at}%, transparent ${at}%)`;
}

/** The five compositions. Water grey is chapter four only, as on the canvas. */
export function backdropFor(index) {
  const chapter = Math.min(4, Math.max(0, Math.floor(Number(index) || 0)));
  const chalk = TOKENS.chalk;
  const salt = TOKENS.salt;
  const layers = {
    0: [
      `linear-gradient(to bottom, ${chalk} 0%, ${chalk} 52%, rgba(142, 155, 160, .18) 52%, rgba(142, 155, 160, .34) 100%)`,
      line(52, TOKENS.ink, 1),
      `linear-gradient(to bottom, transparent 82%, rgba(142, 155, 160, .22) 82%, transparent 82.2%)`,
    ],
    1: [
      `linear-gradient(to bottom, ${chalk} 0%, ${chalk} 52%, rgba(142, 155, 160, .16) 52%, rgba(142, 155, 160, .30) 100%)`,
      line(52, TOKENS.ink, 1),
      `repeating-linear-gradient(118deg, transparent 0 18px, rgba(142, 155, 160, .10) 18px 19px)`,
      `repeating-linear-gradient(32deg, transparent 0 27px, rgba(142, 155, 160, .08) 27px 28px)`,
    ],
    2: [
      `linear-gradient(to bottom, ${chalk} 0%, ${chalk} 62%, rgba(142, 155, 160, .20) 62%, rgba(142, 155, 160, .38) 100%)`,
      line(62, TOKENS.ink, 1),
      `repeating-linear-gradient(to bottom, transparent 0 26px, rgba(142, 155, 160, .09) 26px 28px)`,
      `linear-gradient(to bottom, transparent 52%, rgba(200, 214, 216, .18) 58%, transparent 64%)`,
    ],
    3: [
      `linear-gradient(to bottom, ${chalk} 0%, ${chalk} 40%, ${TOKENS.water} 40%, ${TOKENS.water} 52%, ${chalk} 52%)`,
      line(40, TOKENS.salt, 1),
      line(52, TOKENS.ink, 1),
      `linear-gradient(to bottom, transparent 52%, rgba(142, 155, 160, .22) 52%, rgba(142, 155, 160, .30) 100%)`,
    ],
    4: [
      `linear-gradient(to bottom, ${chalk} 0%, ${chalk} 52%, rgba(247, 245, 239, .92) 52%, rgba(247, 245, 239, .98) 100%)`,
      line(52, TOKENS.salt, 1),
      `linear-gradient(to bottom, transparent 70%, rgba(142, 155, 160, .08) 100%)`,
    ],
  }[chapter];
  return {
    chapter,
    layers,
    horizon: chapter === 2 ? 62 : 52,
    backgroundImage: layers.join(', '),
    water: chapter === 3,
  };
}

export function backdropCss(index) {
  return backdropFor(index).backgroundImage;
}

/**
 * The text pairs the page actually ships. Normal text is at or above 4.5:1 on
 * chalk; rust is a mark and a focus ring, so it is held to 3:1 and used on
 * large text only. Water grey is decoration and carries no text.
 */
export function contrastPairs() {
  const pairs = [
    { name: 'ink on chalk', fg: TOKENS.ink, bg: TOKENS.chalk, min: 7 },
    { name: 'muted on chalk', fg: TOKENS.muted, bg: TOKENS.chalk, min: 4.5 },
    { name: 'link on chalk', fg: TOKENS.link, bg: TOKENS.chalk, min: 4.5 },
    { name: 'rust mark on chalk', fg: TOKENS.rust, bg: TOKENS.chalk, min: 3 },
    { name: 'ink on sheet', fg: TOKENS.ink, bg: TOKENS.chalk, min: 7 },
  ];
  return pairs.map((pair) => {
    const ratio = Number(contrastRatio(pair.fg, pair.bg).toFixed(2));
    return { ...pair, ratio, ok: ratio >= pair.min };
  });
}

export function pairText(pair) {
  return `${pair.name}: ${pair.ratio}:1 (min ${pair.min}:1) ${pair.ok ? 'ok' : 'fail'}`;
}

export const tokenLine = () => TOKEN_ORDER.map((key) => `${key} ${TOKENS[key]}`).join(' ');

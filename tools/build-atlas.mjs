#!/usr/bin/env node
// Build the Counterform MSDF atlas at build time from a self-hosted face.
//
// msdf-bmfont-xml rasterizes an MSDF page from Cascadia Code (SIL OFL 1.1); the
// BMFont JSON is converted here into the msdf-atlas-gen shape that src/text
// validates and lays out, so the page and the tests read one atlas format.
// Nothing is fetched at runtime: the page ships the two files this writes.

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import generateBMFont from 'msdf-bmfont-xml';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const OUT = path.join(ROOT, 'showcase', 'counterform', 'assets');
const FACE = process.env.CASCADIA_PATH ?? 'C:\\Windows\\Fonts\\CascadiaCode.ttf';
const FONT_SIZE = 88;
const ATLAS_SIZE = 1024;
const DISTANCE_RANGE = 5;
// Printable ASCII, the whole corpus the specimen and the reading twin use.
const CHARSET = Array.from({ length: 95 }, (_, index) => String.fromCharCode(32 + index)).join('');

mkdirSync(OUT, { recursive: true });

const generated = await new Promise((resolve, reject) => {
  generateBMFont(FACE, {
    outputType: 'json',
    fontType: 'ttf',
    charset: CHARSET,
    fontSize: FONT_SIZE,
    textureSize: [ATLAS_SIZE, ATLAS_SIZE],
    texturePadding: 4,
    fieldType: 'msdf',
    distanceRange: DISTANCE_RANGE,
    roundDecimal: 3,
  }, (error, textures, font) => {
    if (error) reject(error);
    else resolve({ textures, font });
  });
});

const bmfont = typeof generated.font === 'string' ? JSON.parse(generated.font) : JSON.parse(generated.font.data);
const base = bmfont.common.base;
const lineHeight = bmfont.common.lineHeight;
const width = bmfont.common.scaleW;
const height = bmfont.common.scaleH;

const glyphs = bmfont.chars.map((glyph) => {
  const entry = { unicode: glyph.id, advance: glyph.xadvance };
  // Whitespace carries an advance and no bitmap; parseAtlas expects exactly
  // that shape, and the layout needs the advance or words run together.
  if (glyph.width > 0 && glyph.height > 0) {
    entry.planeBounds = {
      left: glyph.xoffset,
      bottom: base - glyph.yoffset - glyph.height,
      right: glyph.xoffset + glyph.width,
      top: base - glyph.yoffset,
    };
    entry.atlasBounds = {
      left: glyph.x,
      top: glyph.y,
      right: glyph.x + glyph.width,
      bottom: glyph.y + glyph.height,
    };
  }
  return entry;
});

const atlas = {
  atlas: {
    type: 'msdf',
    distanceRange: DISTANCE_RANGE,
    size: FONT_SIZE,
    width,
    height,
    yOrigin: 'bottom',
  },
  metrics: {
    emSize: FONT_SIZE,
    lineHeight,
    ascender: base,
    descender: base - lineHeight,
    underlineY: 0,
    underlineThickness: 0,
  },
  glyphs,
  kerning: [],
  face: {
    family: 'Cascadia Code',
    license: 'SIL Open Font License 1.1',
    source: 'CascadiaCode.ttf',
  },
};

writeFileSync(path.join(OUT, 'atlas.json'), `${JSON.stringify(atlas)}\n`, 'utf8');
writeFileSync(path.join(OUT, 'atlas.png'), generated.textures[0].texture);
writeFileSync(path.join(OUT, 'atlas.LICENSE.txt'), [
  'The atlas page assets/atlas.png is a rasterized MSDF subset of Cascadia Code.',
  'Cascadia Code is Copyright (c) Microsoft Corporation and is licensed under the',
  'SIL Open Font License 1.1: https://github.com/microsoft/cascadia-code/blob/main/LICENSE',
  'The glyphs are embedded as a distance field; the font file itself is not shipped.',
  '',
].join('\n'), 'utf8');

console.log(`build-atlas  Cascadia Code ${FONT_SIZE}px em, distance range ${DISTANCE_RANGE}, ${width}x${height}`);
console.log(`  glyphs ${glyphs.length}  atlas.png ${generated.textures[0].texture.length} B  atlas.json ${atlas.glyphs.length} glyphs`);

#!/usr/bin/env node
// Counterform v3 W6: bake the type system from the two variable files.
//
// Eight atlas files, all instanced before the bake so nothing is shifted at draw time:
//
//   atlas.json/png          display master, opsz 72 wght 400   (the cover, headlines, decks)
//   atlas-text.json/png     text master, opsz 11 wght 400      (body, captions, labels)
//   atlas-cut-200..800.png  five cut instances, opsz 72        (the weight ladder)
//   atlas-hebrew.json/png   Frank Ruhl Libre, wght 400         (the Hebrew column)
//
// The bake is two steps because msdf-bmfont-xml reads a static font: fontTools
// varLib.instancer pins the axes into a temporary TTF, then the MSDF page is
// rasterized from that instance and its metadata records the instance it came
// from. A bake that cannot instance the file fails here rather than baking a
// default instance and calling it a cut.
//
// Every shipped atlas gets a licence text (the full OFL plus its modification
// record) and a manifest row with a hash, so credits are generated from the
// files rather than typed beside them.

import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import generateBMFont from 'msdf-bmfont-xml';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const OUT = path.join(ROOT, 'showcase', 'counterform', 'assets');
const CACHE = path.join(ROOT, 'tools', '.fonts');
const FONTS = path.join(CACHE, '..', '.fonts');
const RETRIEVED = '2026-12-26';
const TOOL = 'msdf-bmfont-xml';
const TOOL_VERSION = JSON.parse(
  readFileSync(path.join(ROOT, 'node_modules', 'msdf-bmfont-xml', 'package.json'), 'utf8'),
).version;

const FACES = {
  newsreader: {
    family: 'Newsreader',
    title: 'Newsreader',
    author: 'The Newsreader Project Authors',
    source: path.join(FONTS, 'Newsreader-VF.ttf'),
    licenseText: path.join(FONTS, 'Newsreader-OFL.txt'),
    licenseUrl: 'https://raw.githubusercontent.com/google/fonts/main/ofl/newsreader/OFL.txt',
    sourceUrl: 'https://raw.githubusercontent.com/google/fonts/main/ofl/newsreader/Newsreader%5Bopsz,wght%5D.ttf',
    axes: { opsz: 72, wght: 400 },
  },
  frankruhl: {
    family: 'Frank Ruhl Libre',
    title: 'Frank Ruhl Libre',
    author: 'The Frank Ruhl Libre Project Authors',
    source: path.join(FONTS, 'FrankRuhlLibre-VF.ttf'),
    licenseText: path.join(FONTS, 'FrankRuhlLibre-OFL.txt'),
    licenseUrl: 'https://raw.githubusercontent.com/google/fonts/main/ofl/frankruhllibre/OFL.txt',
    sourceUrl: 'https://raw.githubusercontent.com/google/fonts/main/ofl/frankruhllibre/FrankRuhlLibre%5Bwght%5D.ttf',
    axes: { wght: 400 },
  },
};

const LATIN = Array.from({ length: 95 }, (_, index) => String.fromCharCode(32 + index)).join('');
const HEBREW = [...new Set([
  '\u05d4\u05de\u05e7\u05d5\u05dd \u05d4\u05e8\u05d9\u05e7 \u05e9\u05d1\u05ea\u05d5\u05da \u05d4\u05d0\u05d5\u05ea \u05d0\u05d9\u05e0\u05d5 \u05e8\u05d9\u05e7; \u05d4\u05d5\u05d0 \u05de\u05d4 \u05e9\u05d4\u05d0\u05d5\u05ea \u05e9\u05d5\u05de\u05e8\u05ea.',
].join(''))].join('');

// The five cut instances carry the word the ladder sets. Nothing else is drawn from them, and a
// eight-glyph page is what keeps five files worth paging in.
const LADDER = 'aperture';

const SPECS = [
  { id: 'atlas', face: 'newsreader', opsz: 72, wght: 400, charset: LATIN, fontSize: 96, texture: [1024, 1024], placement: 'cover', role: 'display master' },
  { id: 'atlas-text', face: 'newsreader', opsz: 11, wght: 400, charset: LATIN, fontSize: 88, texture: [1024, 1024], placement: 'chapters 2 to 5, labels, chrome', role: 'text master' },
  ...[200, 300, 400, 600, 800].map((wght) => ({
    id: `atlas-cut-${wght}`,
    face: 'newsreader',
    opsz: 72,
    wght,
    charset: LADDER,
    fontSize: 96,
    texture: [512, 512],
    placement: `weight chapter, row ${wght}`,
    role: `cut ${wght}`,
  })),
  { id: 'atlas-hebrew', face: 'frankruhl', wght: 400, charset: HEBREW, fontSize: 76, texture: [512, 512], placement: 'direction chapter', role: 'Hebrew text master' },
];

function run(command, args) {
  const result = spawnSync(command, args, { stdio: 'pipe', encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')}\n${result.stderr || result.stdout}`);
  }
  return result.stdout;
}

/** Pin the axes with fontTools and return the static instance's path and its exact command. */
function instance(spec) {
  const face = FACES[spec.face];
  const name = `${spec.face}-${spec.opsz ?? 'x'}-${spec.wght}`;
  const target = path.join(CACHE, `${name}.ttf`);
  const axes = [`wght=${spec.wght}`];
  if (spec.opsz !== undefined) axes.unshift(`opsz=${spec.opsz}`);
  if (!existsSync(target)) {
    run('python', ['-m', 'fontTools.varLib.instancer', face.source, ...axes, '-o', target]);
  }
  return { path: target, command: `python -m fontTools.varLib.instancer ${path.basename(face.source)} ${axes.join(' ')}` };
}

function bake(spec) {
  const instanceFont = instance(spec);
  return new Promise((resolve, reject) => {
    generateBMFont(instanceFont.path, {
      outputType: 'json',
      fontType: 'ttf',
      charset: spec.charset,
      fontSize: spec.fontSize,
      textureSize: spec.texture,
      texturePadding: 4,
      fieldType: 'msdf',
      distanceRange: 5,
      roundDecimal: 3,
    }, (error, textures, font) => {
      if (error) reject(error);
      else resolve({ textures, font, instanceFont });
    });
  });
}

function atlasOf(spec, bmfont, texture) {
  const base = bmfont.common.base;
  const lineHeight = bmfont.common.lineHeight;
  const glyphs = bmfont.chars.filter((glyph) => glyph.id >= 32 || spec.charset.includes(String.fromCharCode(glyph.id))).map((glyph) => {
    const entry = { unicode: glyph.id, advance: glyph.xadvance };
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
  const face = FACES[spec.face];
  return {
    atlas: {
      type: 'msdf',
      distanceRange: 5,
      size: spec.fontSize,
      width: bmfont.common.scaleW,
      height: bmfont.common.scaleH,
      yOrigin: 'bottom',
    },
    metrics: {
      emSize: spec.fontSize,
      lineHeight,
      ascender: base,
      descender: base - lineHeight,
      underlineY: 0,
      underlineThickness: 0,
    },
    glyphs,
    kerning: [],
    face: {
      family: face.family,
      license: 'SIL Open Font License 1.1',
      source: `${path.basename(face.source)} instanced at ${spec.opsz === undefined ? '' : `opsz ${spec.opsz}, `}wght ${spec.wght}`,
      instance: { opsz: spec.opsz ?? null, wght: spec.wght },
      subset: spec.charset.length,
      role: spec.role,
    },
    texture: { width: texture.width, height: texture.height },
  };
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

function licenseTextFor(spec, atlas, instanceCommand, pngBytes) {
  const face = FACES[spec.face];
  const ofl = readFileSync(face.licenseText, 'utf8');
  const record = [
    'Counterform atlas modification record',
    '',
    `file:         assets/${spec.id}.png and assets/${spec.id}.json`,
    `face:         ${face.family}`,
    `source file:  ${path.basename(face.source)} (sha256 ${sha256(readFileSync(face.source)).slice(0, 16)})`,
    `retrieved:    ${RETRIEVED} from ${face.sourceUrl}`,
    `instance:     ${spec.opsz === undefined ? '' : `opsz ${spec.opsz}, `}wght ${spec.wght} (${instanceCommand})`,
    `subset:       ${spec.charset.length} characters: ${JSON.stringify(spec.charset)}`,
    `bake:         ${TOOL} ${TOOL_VERSION}, MSDF, distance range 5, ${atlas.atlas.width}x${atlas.atlas.height} page`,
    `format:       rasterized multi-channel signed distance field, ${pngBytes.length} bytes`,
    `role:         ${spec.role}`,
    '',
    'This file is a Modified Version of the face named above: glyph outlines were',
    'instanced, subset and rasterized into a distance field, so the file is not the',
    'font and must not be presented as it. The licence below is the original text.',
    '',
    ofl.trimEnd(),
    '',
  ].join('\n');
  return record;
}

const manifest = {
  site: 'counterform',
  generated: RETRIEVED,
  tool: `${TOOL} ${TOOL_VERSION}`,
  note: 'One row per shipped atlas. The credits block and the licence files are generated from this record.',
  assets: [],
};

mkdirSync(OUT, { recursive: true });
mkdirSync(CACHE, { recursive: true });

for (const spec of SPECS) {
  const { textures, font, instanceFont } = await bake(spec);
  const bmfont = typeof font === 'string' ? JSON.parse(font) : JSON.parse(font.data);
  const texture = textures[0];
  const atlas = atlasOf(spec, bmfont, texture);
  if (atlas.atlas.width !== spec.texture[0] || atlas.atlas.height !== spec.texture[1]) {
    throw new Error(`${spec.id}: the bake needs ${atlas.atlas.width}x${atlas.atlas.height}, the plan says ${spec.texture.join('x')}`);
  }
  const png = texture.texture;
  writeFileSync(path.join(OUT, `${spec.id}.png`), png);
  writeFileSync(path.join(OUT, `${spec.id}.json`), `${JSON.stringify(atlas)}\n`, 'utf8');
  const license = licenseTextFor(spec, atlas, instanceFont.command, png);
  writeFileSync(path.join(OUT, `${spec.id}.LICENSE.txt`), license, 'utf8');
  const face = FACES[spec.face];
  manifest.assets.push({
    id: spec.id,
    path: `showcase/counterform/assets/${spec.id}.png`,
    metrics: `showcase/counterform/assets/${spec.id}.json`,
    sha256: sha256(png),
    bytes: png.length,
    type: 'image/png',
    sourceUrl: face.sourceUrl,
    author: face.author,
    title: face.title,
    licenseId: 'OFL-1.1',
    licenseVersion: '1.1',
    licenseUrl: face.licenseUrl,
    licenseTextPath: `showcase/counterform/assets/${spec.id}.LICENSE.txt`,
    retrieved: RETRIEVED,
    modifications: `instanced at ${spec.opsz === undefined ? '' : `opsz ${spec.opsz}, `}wght ${spec.wght}; subset to ${spec.charset.length} characters; rasterized MSDF page ${atlas.atlas.width}x${atlas.atlas.height}`,
    tool: TOOL,
    toolVersion: TOOL_VERSION,
    attributionText: `${face.title}, ${face.author}, SIL Open Font License 1.1. A subset atlas, not the font.`,
    placement: spec.placement,
    review: 'atlas.LICENSE.txt ships beside the page',
    glyphs: atlas.glyphs.length,
    instance: atlas.face.instance,
    emSize: atlas.metrics.emSize,
  });
  console.log(`build-atlas  ${spec.id}  ${face.family} ${spec.opsz === undefined ? '' : `opsz ${spec.opsz} `}wght ${spec.wght}  ${atlas.atlas.width}x${atlas.atlas.height}  em ${spec.fontSize}  glyphs ${atlas.glyphs.length}  ${png.length} B`);
}

writeFileSync(path.join(OUT, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
const total = manifest.assets.reduce((sum, asset) => sum + asset.bytes, 0);
console.log(`manifest  ${manifest.assets.length} atlases  ${total} B  showcase/counterform/assets/manifest.json`);

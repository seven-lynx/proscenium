#!/usr/bin/env node
// Build Counterform: the shell and the twin from the content file, one esbuild bundle, then the raw
// and brotli bytes of everything the page ships. `--check` exits 1 when the page has drifted from
// its content file or the bundle is over the site's own ceiling.

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync } from 'node:zlib';
import { build } from 'esbuild';
import { applyTwin } from '../showcase/counterform/twin.mjs';
import { applyShell } from '../showcase/counterform/shell.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const SITE = path.join(ROOT, 'showcase', 'counterform');
const OUT = path.join(SITE, 'dist');
const CEILING = 260000;

mkdirSync(OUT, { recursive: true });

const pageFile = path.join(SITE, 'index.html');
const data = JSON.parse(readFileSync(path.join(SITE, 'content', 'specimen.json'), 'utf8'));
const page = readFileSync(pageFile, 'utf8');
const withShell = applyShell(page, data);
const rebuiltPage = applyTwin(withShell);
if (rebuiltPage !== page) {
  if (process.argv.includes('--check')) {
    console.error('build-counterform: the shell or the twin drifted from content/specimen.json; rerun the build');
    process.exit(1);
  }
  writeFileSync(pageFile, rebuiltPage, 'utf8');
  console.log('  shell and twin regenerated from content/specimen.json');
}

await build({
  absWorkingDir: ROOT,
  entryPoints: ['showcase/counterform/main.js'],
  outfile: 'showcase/counterform/dist/counterform.js',
  bundle: true,
  minify: true,
  format: 'esm',
  target: ['es2022'],
  sourcemap: false,
  legalComments: 'none',
  logLevel: 'warning',
});

const manifest = JSON.parse(readFileSync(path.join(SITE, 'assets', 'manifest.json'), 'utf8'));
const names = [
  'index.html',
  'dist/counterform.js',
  'content/specimen.json',
  'counters.json',
  ...manifest.assets.flatMap((asset) => [asset.metrics.replace('showcase/counterform/', ''), asset.path.replace('showcase/counterform/', '')]),
];
const files = names.map((name) => {
  const bytes = readFileSync(path.join(SITE, name));
  return { name, raw: bytes.length, brotli: brotliCompressSync(bytes).length };
});
const code = files.filter((file) => /\.(html|js|json)$/.test(file.name) && !file.name.startsWith('assets/atlas'));
const codeTotal = code.reduce((sum, file) => sum + file.brotli, 0);
const atlasTotal = files.filter((file) => file.name.startsWith('assets/atlas') && file.name.endsWith('.png'))
  .reduce((sum, file) => sum + file.raw, 0);

console.log('build-counterform  esbuild');
for (const file of code) {
  console.log(`  showcase/counterform/${file.name.padEnd(28)} ${String(file.raw).padStart(8)} raw  ${String(file.brotli).padStart(7)} br`);
}
console.log(`  code total brotli ${codeTotal} B  ceiling ${CEILING} B`);
console.log(`  atlases ${manifest.assets.length} files  ${atlasTotal} B encoded`);

if (process.argv.includes('--check')) {
  if (codeTotal > CEILING) {
    console.error(`build-counterform: ${codeTotal} B brotli over the ${CEILING} B ceiling`);
    process.exit(1);
  }
  for (const file of files) {
    const filePath = path.join(SITE, file.name);
    if (!existsSync(filePath) || statSync(filePath).size === 0) {
      console.error(`build-counterform: ${file.name} is missing or empty`);
      process.exit(1);
    }
  }
}

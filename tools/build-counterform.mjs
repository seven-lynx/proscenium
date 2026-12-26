#!/usr/bin/env node
// Build Counterform: one esbuild bundle from showcase/counterform/main.js, then
// print raw and brotli bytes so the parity budget is visible at build time.
// `--check` exits 1 when the bundle is over the site's own byte ceiling.

import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync } from 'node:zlib';
import { build } from 'esbuild';
import { applyTwin } from '../showcase/counterform/twin.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const SITE = path.join(ROOT, 'showcase', 'counterform');
const OUT = path.join(SITE, 'dist');
const CEILING = 260000;

mkdirSync(OUT, { recursive: true });

// The twin is emitted from the shell, never maintained by hand. A stale twin is
// a build failure under --check and a rewrite otherwise.
const pageFile = path.join(SITE, 'index.html');
const page = readFileSync(pageFile, 'utf8');
const rebuiltPage = applyTwin(page);
if (rebuiltPage !== page) {
  if (process.argv.includes('--check')) {
    console.error('build-counterform: the twin drifted from the shell; rerun the build');
    process.exit(1);
  }
  writeFileSync(pageFile, rebuiltPage, 'utf8');
  console.log('  twin regenerated from the shell');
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

const files = ['index.html', 'dist/counterform.js', 'assets/atlas.json', 'assets/atlas.png', 'assets/atlas.LICENSE.txt'].map((name) => {
  const file = path.join(SITE, name);
  const bytes = readFileSync(file);
  return { name, raw: bytes.length, brotli: brotliCompressSync(bytes).length };
});
const total = files.reduce((sum, file) => sum + file.brotli, 0);

console.log('build-counterform  esbuild');
for (const file of files) {
  console.log(`  showcase/counterform/${file.name.padEnd(22)} ${String(file.raw).padStart(8)} raw  ${String(file.brotli).padStart(7)} br`);
}
console.log(`  total brotli ${total} B  ceiling ${CEILING} B`);

if (process.argv.includes('--check')) {
  if (total > CEILING) {
    console.error(`build-counterform: ${total} B brotli over the ${CEILING} B ceiling`);
    process.exit(1);
  }
  for (const file of files) {
    const file_path = path.join(SITE, file.name);
    if (!existsSync(file_path) || statSync(file_path).size === 0) {
      console.error(`build-counterform: ${file.name} is missing or empty`);
      process.exit(1);
    }
  }
}

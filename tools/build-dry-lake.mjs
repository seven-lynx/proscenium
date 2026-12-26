#!/usr/bin/env node
// Build Dry Lake: one esbuild bundle from showcase/dry-lake/main.js, then print
// raw and brotli bytes so the parity budget is visible at build time.
// `--check` exits 1 when the bundle is over the site's own byte ceiling.

import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync } from 'node:zlib';
import { build } from 'esbuild';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const SITE = path.join(ROOT, 'showcase', 'dry-lake');
const OUT = path.join(SITE, 'dist');
const CEILING = 250000;

mkdirSync(OUT, { recursive: true });

await build({
  absWorkingDir: ROOT,
  entryPoints: ['showcase/dry-lake/main.js'],
  outfile: 'showcase/dry-lake/dist/dry-lake.js',
  bundle: true,
  minify: true,
  format: 'esm',
  target: ['es2022'],
  sourcemap: false,
  legalComments: 'none',
  logLevel: 'warning',
});

const files = ['index.html', 'dist/dry-lake.js'].map((name) => {
  const file = path.join(SITE, name);
  const bytes = readFileSync(file);
  return { name, raw: bytes.length, brotli: brotliCompressSync(bytes).length };
});
const total = files.reduce((sum, file) => sum + file.brotli, 0);

console.log('build-dry-lake  esbuild');
for (const file of files) {
  console.log(`  showcase/dry-lake/${file.name.padEnd(22)} ${String(file.raw).padStart(8)} raw  ${String(file.brotli).padStart(7)} br`);
}
console.log(`  total brotli ${total} B  ceiling ${CEILING} B`);

if (process.argv.includes('--check')) {
  if (total > CEILING) {
    console.error(`build-dry-lake: ${total} B brotli over the ${CEILING} B ceiling`);
    process.exit(1);
  }
  for (const file of files) {
    const full = path.join(SITE, file.name);
    if (!existsSync(full) || statSync(full).size === 0) {
      console.error(`build-dry-lake: ${file.name} is missing or empty`);
      process.exit(1);
    }
  }
}

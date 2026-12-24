// Build the showcase page with esbuild. Three and the app-side GLTFLoader are bundled only
// into showcase/dist/showcase.js; the shipped HTML and hero asset are counted with it in
// the 250 KB brotli budget. `--check` exits 1 over budget (the build always reports the
// same table).

import { mkdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync } from 'node:zlib';
import { build } from 'esbuild';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const OUT = path.join(ROOT, 'showcase', 'dist');
const LIMIT = 250 * 1024;
const CHECK = process.argv.includes('--check');
mkdirSync(OUT, { recursive: true });

await build({
  bundle: true,
  minify: true,
  format: 'esm',
  target: ['es2022'],
  sourcemap: false,
  legalComments: 'none',
  logLevel: 'warning',
  absWorkingDir: ROOT,
  entryPoints: ['showcase/main.js'],
  outfile: 'showcase/dist/showcase.js',
  platform: 'browser',
  treeShaking: true,
});

const files = [
  'showcase/index.html',
  'showcase/dist/showcase.js',
  'showcase/assets/hero.gltf',
];

const rows = files.map((file) => {
  const bytes = readFileSync(path.join(ROOT, file));
  const exists = statSync(path.join(ROOT, file));
  return {
    file,
    raw: exists.size,
    brotli: brotliCompressSync(bytes).length,
  };
});
const totalRaw = rows.reduce((sum, row) => sum + row.raw, 0);
const totalBrotli = rows.reduce((sum, row) => sum + row.brotli, 0);

console.log('build-showcase  esbuild');
for (const row of rows) {
  console.log(`  ${row.file.padEnd(30)} ${String(row.raw).padStart(8)} raw  ${String(row.brotli).padStart(7)} br`);
}
console.log(`  ${'total'.padEnd(30)} ${String(totalRaw).padStart(8)} raw  ${String(totalBrotli).padStart(7)} br`);

if (totalBrotli > LIMIT) {
  console.error(`FAIL build-showcase: total ${totalBrotli} B brotli > ${LIMIT} B (250 KB)`);
  process.exit(1);
}
console.log(`ok   build-showcase total ${totalBrotli} B brotli <= ${LIMIT} B (250 KB)${CHECK ? ' [--check]' : ''}`);

// Build the demo bench with esbuild. Three is bundled only into the demo arms (tree-shaken);
// the library glue build imports src/index.js and stays free of three. Writes demo/dist/*.js
// and prints raw + brotli bytes so the budgets are visible at build time.

import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync } from 'node:zlib';
import { build } from 'esbuild';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const OUT = path.join(ROOT, 'demo', 'dist');
mkdirSync(OUT, { recursive: true });

const shared = {
  bundle: true,
  minify: true,
  format: 'esm',
  target: ['es2022'],
  sourcemap: false,
  legalComments: 'none',
  logLevel: 'warning',
};

await build({
  ...shared,
  absWorkingDir: ROOT,
  entryPoints: ['demo/bench.js', 'demo/bench-2d.js', 'demo/assets.js', 'demo/post.js', 'demo/particles.js'],
  outbase: 'demo',
  outdir: 'demo/dist',
  platform: 'browser',
  treeShaking: true,
});

await build({
  ...shared,
  absWorkingDir: ROOT,
  entryPoints: ['src/index.js'],
  outfile: 'demo/dist/proscenium.js',
  platform: 'neutral',
  treeShaking: true,
});

const rows = ['bench.js', 'bench-2d.js', 'proscenium.js', 'assets.js', 'post.js', 'particles.js'].map((name) => {
  const bytes = readFileSync(path.join(OUT, name));
  return {
    file: `demo/dist/${name}`,
    raw: bytes.length,
    brotli: brotliCompressSync(bytes).length,
  };
});

console.log('build-demo  esbuild');
for (const row of rows) {
  console.log(`  ${row.file.padEnd(26)} ${String(row.raw).padStart(8)} raw  ${String(row.brotli).padStart(7)} br`);
}

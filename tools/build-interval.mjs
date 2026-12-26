#!/usr/bin/env node
// Build Interval: inject the title, the meta description and the skip link from the one data file
// into showcase/interval/index.html, then bundle main.js to showcase/interval/dist/interval.js and
// print raw and brotli bytes. `--check` exits 1 when the bundle is over the site's byte ceiling or
// a generated file is missing.

import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync } from 'node:zlib';
import { build } from 'esbuild';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const SITE = path.join(ROOT, 'showcase', 'interval');
const OUT = path.join(SITE, 'dist');
const CEILING = 250000;

export function renderShell() {
  const shell = readFileSync(path.join(SITE, 'shell.html'), 'utf8');
  const readings = JSON.parse(readFileSync(path.join(SITE, 'content', 'readings.json'), 'utf8'));
  const replace = (text, token, value) => text.split(token).join(value);
  let html = shell;
  html = replace(html, '{{TITLE}}', readings.title);
  html = replace(html, '{{META}}', readings.meta);
  html = replace(html, '{{SKIP}}', readings.chrome.skipToLog);
  return { html, readings };
}

export async function bundle() {
  mkdirSync(OUT, { recursive: true });
  await build({
    absWorkingDir: ROOT,
    entryPoints: ['showcase/interval/main.js'],
    outfile: 'showcase/interval/dist/interval.js',
    bundle: true,
    minify: true,
    format: 'esm',
    target: ['es2022'],
    sourcemap: false,
    legalComments: 'none',
    logLevel: 'warning',
  });
}

const invoked = process.argv[1] ? path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) : false;
if (invoked) {
  const { html, readings } = renderShell();
  const index = path.join(SITE, 'index.html');
  const previous = existsSync(index) ? readFileSync(index, 'utf8') : '';
  const { writeFileSync } = await import('node:fs');
  writeFileSync(index, html, 'utf8');
  await bundle();

  const assets = ['assets/archivo-var-subset.woff2', 'assets/robotomono-var-subset.woff2']
    .filter((name) => existsSync(path.join(SITE, name)));
  const files = ['index.html', 'dist/interval.js', ...assets].map((name) => {
    const bytes = readFileSync(path.join(SITE, name));
    return { name, raw: bytes.length, brotli: brotliCompressSync(bytes).length };
  });
  const total = files.reduce((sum, file) => sum + file.brotli, 0);
  console.log(`build-interval  ${previous === html ? 'index unchanged' : 'index written from shell.html + readings.json'}`);
  for (const file of files) {
    console.log(`  showcase/interval/${file.name.padEnd(22)} ${String(file.raw).padStart(8)} raw  ${String(file.brotli).padStart(7)} br`);
  }
  console.log(`  total brotli ${total} B  ceiling ${CEILING} B`);
  console.log(`  title: ${readings.title}`);

  if (process.argv.includes('--check')) {
    if (total > CEILING) {
      console.error(`build-interval: ${total} B brotli over the ${CEILING} B ceiling`);
      process.exit(1);
    }
    for (const file of files) {
      if (!existsSync(path.join(SITE, file.name))) {
        console.error(`build-interval: ${file.name} is missing`);
        process.exit(1);
      }
    }
  }
}

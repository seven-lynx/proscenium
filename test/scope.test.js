import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const doc = () => readFileSync(new URL('../docs/full-toolkit-scope.md', import.meta.url), 'utf8');
const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

const AREAS = [
  'Assets',
  'Materials and post',
  'Animation and timeline',
  'Interaction and input',
  'Particles and physics',
  'Multi-scene handoff',
  'Showcase',
];

const BUDGETS = [
  ['harness', '<= 4.5 KB'],
  ['assets', '<= 3 KB'],
  ['materials', '<= 3 KB'],
  ['post', '<= 6 KB'],
  ['timeline', '<= 3 KB'],
  ['input', '<= 3 KB'],
  ['particles', '<= 5 KB'],
  ['scenes', '<= 3 KB'],
  ['showcase', '<= 250 KB total'],
];

const PHASES = [
  'Phase 11',
  'Phase 12',
  'Phase 13',
  'Phase 14',
  'Phase 15',
  'Phase 16',
  'Phase 17',
  'Phase 18',
];

function moduleMap(text) {
  const start = text.indexOf('## Module map');
  assert.notEqual(start, -1, 'docs/full-toolkit-scope.md keeps the ## Module map section');
  const rest = text.slice(start);
  const next = rest.indexOf('\n## ', 1);
  return next === -1 ? rest : rest.slice(0, next);
}

function mapRows(text) {
  return moduleMap(text)
    .replace(/\r\n|\r/g, '\n')
    .split('\n')
    .filter((line) => line.startsWith('|') && !/^\|\s*[-: ]+\|/.test(line));
}

test('the full toolkit scope doc is in the repository', () => {
  const text = doc();
  assert.match(text, /^# \S/m, 'the scope doc opens with a title');
});

test('the scope doc names every capability area', () => {
  const text = doc();
  for (const area of AREAS) {
    assert.ok(text.includes(area), `docs/full-toolkit-scope.md names ${area}`);
  }
});

test('the module map gives every exported subpath a budget row', () => {
  const rows = mapRows(doc());
  for (const subpath of Object.keys(pkg.exports ?? {})) {
    const token = subpath === '.' ? '`.`' : subpath;
    const row = rows.find((line) => line.includes(token));
    assert.ok(row, `the module map has a row for exported subpath ${subpath}`);
    assert.ok(row.includes('<= ') && row.includes('KB'), `the ${subpath} row carries a budget`);
  }
});

test('the module map holds every module budget target', () => {
  const rows = mapRows(doc());
  for (const [module, target] of BUDGETS) {
    const row = rows.find((line) => line.includes(module) && line.includes(target));
    assert.ok(row, `the module map has ${module} ${target}`);
  }
});

test('the module map carries the phase 21 bridge budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./bridge`'));
  assert.ok(row, 'the module map has a ./bridge row');
  assert.match(row, /^\|\s*bridge\s*\|\s*`\.\/bridge`\s*\|/, 'the bridge row is named bridge and uses ./bridge');
  assert.ok(row.includes('<= 3 KB brotli'), 'the bridge row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./bridge'], './src/bridge/index.js', 'package.json exports ./bridge to the bridge module');
});

test('the module map carries the phase 24 text budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./text`'));
  assert.ok(row, 'the module map has a ./text row');
  assert.match(row, /^\|\s*text\s*\|\s*`\.\/text`\s*\|/, 'the text row is named text and uses ./text');
  assert.ok(row.includes('<= 3 KB brotli'), 'the text row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./text'], './src/text/index.js', 'package.json exports ./text to the text module');
});

test('the module map carries the phase 33 transitions budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./transitions`'));
  assert.ok(row, 'the module map has a ./transitions row');
  assert.match(row, /^\|\s*transitions\s*\|\s*`\.\/transitions`\s*\|/, 'the transitions row is named transitions and uses ./transitions');
  assert.ok(row.includes('<= 3 KB brotli'), 'the transitions row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./transitions'], './src/transitions/index.js', 'package.json exports ./transitions to the transitions module');
});

test('the module map carries the phase 197 intro budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./intro`'));
  assert.ok(row, 'the module map has a ./intro row');
  assert.match(row, /^\|\s*intro\s*\|\s*`\.\/intro`\s*\|/, 'the intro row is named intro and uses ./intro');
  assert.ok(row.includes('<= 3 KB brotli'), 'the intro row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./intro'], './src/intro/index.js', 'package.json exports ./intro to the intro module');
});

test('the module map carries the phase 44 precompile budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./precompile`'));
  assert.ok(row, 'the module map has a ./precompile row');
  assert.match(row, /^\|\s*precompile\s*\|\s*`\.\/precompile`\s*\|/, 'the precompile row is named precompile and uses ./precompile');
  assert.ok(row.includes('<= 3 KB brotli'), 'the precompile row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./precompile'], './src/precompile/index.js', 'package.json exports ./precompile to the precompile module');
});

test('the module map carries the phase 28 caps budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./caps`'));
  assert.ok(row, 'the module map has a ./caps row');
  assert.match(row, /^\|\s*caps\s*\|\s*`\.\/caps`\s*\|/, 'the caps row is named caps and uses ./caps');
  assert.ok(row.includes('<= 3 KB brotli'), 'the caps row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./caps'], './src/caps/index.js', 'package.json exports ./caps to the caps module');
});

test('the module map carries the phase 22 devtools budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./devtools`'));
  assert.ok(row, 'the module map has a ./devtools row');
  assert.match(row, /^\|\s*devtools\s*\|\s*`\.\/devtools`\s*\|/, 'the devtools row is named devtools and uses ./devtools');
  assert.ok(row.includes('<= 3 KB brotli'), 'the devtools row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./devtools'], './src/devtools/index.js', 'package.json exports ./devtools to the devtools module');
});

test('the module map carries the phase 25 a11y budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./a11y`'));
  assert.ok(row, 'the module map has a ./a11y row');
  assert.match(row, /^\|\s*a11y\s*\|\s*`\.\/a11y`\s*\|/, 'the a11y row is named a11y and uses ./a11y');
  assert.ok(row.includes('<= 3 KB brotli'), 'the a11y row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./a11y'], './src/a11y/index.js', 'package.json exports ./a11y to the a11y module');
});

test('the module map carries the phase 32 workers budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./workers`'));
  assert.ok(row, 'the module map has a ./workers row');
  assert.match(row, /^\|\s*workers\s*\|\s*`\.\/workers`\s*\|/, 'the workers row is named workers and uses ./workers');
  assert.ok(row.includes('<= 3 KB brotli'), 'the workers row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./workers'], './src/workers/index.js', 'package.json exports ./workers to the workers module');
});

test('the module map carries the phase 34 golden budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./golden`'));
  assert.ok(row, 'the module map has a ./golden row');
  assert.match(row, /^\|\s*golden\s*\|\s*`\.\/golden`\s*\|/, 'the golden row is named golden and uses ./golden');
  assert.ok(row.includes('<= 3 KB brotli'), 'the golden row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./golden'], './src/golden/index.js', 'package.json exports ./golden to the golden module');
});

test('the module map carries the phase 43 color budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./color`'));
  assert.ok(row, 'the module map has a ./color row');
  assert.match(row, /^\|\s*color\s*\|\s*`\.\/color`\s*\|/, 'the color row is named color and uses ./color');
  assert.ok(row.includes('<= 3 KB brotli'), 'the color row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./color'], './src/color/index.js', 'package.json exports ./color to the color module');
});

test('the module map carries the phase 178 framing budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./framing`'));
  assert.ok(row, 'the module map has a ./framing row');
  assert.match(row, /^\|\s*framing\s*\|\s*`\.\/framing`\s*\|/, 'the framing row is named framing and uses ./framing');
  assert.ok(row.includes('<= 3 KB brotli'), 'the framing row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./framing'], './src/framing/index.js', 'package.json exports ./framing to the framing module');
});

test('the module map carries the phase 273 contract budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./contract`'));
  assert.ok(row, 'the module map has a ./contract row');
  assert.match(row, /^\|\s*contract\s*\|\s*`\.\/contract`\s*\|/, 'the contract row is named contract and uses ./contract');
  assert.ok(row.includes('<= 3 KB brotli'), 'the contract row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./contract'], './src/contract/index.js', 'package.json exports ./contract to the contract module');
});

test('the module map carries the phase 278 staged budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./staged`'));
  assert.ok(row, 'the module map has a ./staged row');
  assert.match(row, /^\|\s*staged\s*\|\s*`\.\/staged`\s*\|/, 'the staged row is named staged and uses ./staged');
  assert.ok(row.includes('<= 3 KB brotli'), 'the staged row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./staged'], './src/staged/index.js', 'package.json exports ./staged to the staged module');
});

test('the module map carries the phase 283 prefs budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./prefs`'));
  assert.ok(row, 'the module map has a ./prefs row');
  assert.match(row, /^\|\s*prefs\s*\|\s*`\.\/prefs`\s*\|/, 'the prefs row is named prefs and uses ./prefs');
  assert.ok(row.includes('<= 3 KB brotli'), 'the prefs row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./prefs'], './src/prefs/index.js', 'package.json exports ./prefs to the prefs module');
});

test('the module map carries the phase 288 seek budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./seek`'));
  assert.ok(row, 'the module map has a ./seek row');
  assert.match(row, /^\|\s*seek\s*\|\s*`\.\/seek`\s*\|/, 'the seek row is named seek and uses ./seek');
  assert.ok(row.includes('<= 3 KB brotli'), 'the seek row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./seek'], './src/seek/index.js', 'package.json exports ./seek to the seek module');
});

test('the module map carries the phase 293 seam budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./seam`'));
  assert.ok(row, 'the module map has a ./seam row');
  assert.match(row, /^\|\s*seam\s*\|\s*`\.\/seam`\s*\|/, 'the seam row is named seam and uses ./seam');
  assert.ok(row.includes('<= 3 KB brotli'), 'the seam row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./seam'], './src/seam/index.js', 'package.json exports ./seam to the seam module');
});

test('the module map carries the phase 298 afterimage budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./afterimage`'));
  assert.ok(row, 'the module map has a ./afterimage row');
  assert.match(row, /^\|\s*afterimage\s*\|\s*`\.\/afterimage`\s*\|/, 'the afterimage row is named afterimage and uses ./afterimage');
  assert.ok(row.includes('<= 3 KB brotli'), 'the afterimage row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./afterimage'], './src/afterimage/index.js', 'package.json exports ./afterimage to the afterimage module');
});

test('the module map carries the phase 303 warp budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./warp`'));
  assert.ok(row, 'the module map has a ./warp row');
  assert.match(row, /^\|\s*warp\s*\|\s*`\.\/warp`\s*\|/, 'the warp row is named warp and uses ./warp');
  assert.ok(row.includes('<= 3 KB brotli'), 'the warp row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./warp'], './src/warp/index.js', 'package.json exports ./warp to the warp module');
});

test('the module map carries the phase 308 viewname budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./viewname`'));
  assert.ok(row, 'the module map has a ./viewname row');
  assert.match(row, /^\|\s*viewname\s*\|\s*`\.\/viewname`\s*\|/, 'the viewname row is named viewname and uses ./viewname');
  assert.ok(row.includes('<= 3 KB brotli'), 'the viewname row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./viewname'], './src/viewname/index.js', 'package.json exports ./viewname to the viewname module');
});

test('the module map carries the phase 313 workerrender budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./workerrender`'));
  assert.ok(row, 'the module map has a ./workerrender row');
  assert.match(row, /^\|\s*workerrender\s*\|\s*`\.\/workerrender`\s*\|/, 'the workerrender row is named workerrender and uses ./workerrender');
  assert.ok(row.includes('<= 3 KB brotli'), 'the workerrender row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./workerrender'], './src/workerrender/index.js', 'package.json exports ./workerrender to the workerrender module');
});

test('the module map carries the phase 318 passive budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./passive`'));
  assert.ok(row, 'the module map has a ./passive row');
  assert.match(row, /^\|\s*passive\s*\|\s*`\.\/passive`\s*\|/, 'the passive row is named passive and uses ./passive');
  assert.ok(row.includes('<= 3 KB brotli'), 'the passive row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./passive'], './src/passive/index.js', 'package.json exports ./passive to the passive module');
});

test('the module map carries the phase 323 packer budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./packer`'));
  assert.ok(row, 'the module map has a ./packer row');
  assert.match(row, /^\|\s*packer\s*\|\s*`\.\/packer`\s*\|/, 'the packer row is named packer and uses ./packer');
  assert.ok(row.includes('<= 3 KB brotli'), 'the packer row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./packer'], './src/packer/index.js', 'package.json exports ./packer to the packer module');
});

test('the module map carries the phase 268 spring budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./spring`'));
  assert.ok(row, 'the module map has a ./spring row');
  assert.match(row, /^\|\s*spring\s*\|\s*`\.\/spring`\s*\|/, 'the spring row is named spring and uses ./spring');
  assert.ok(row.includes('<= 3 KB brotli'), 'the spring row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./spring'], './src/spring/index.js', 'package.json exports ./spring to the spring module');
});

test('the module map carries the phase 269 scrollpath budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./scrollpath`'));
  assert.ok(row, 'the module map has a ./scrollpath row');
  assert.match(row, /^\|\s*scrollpath\s*\|\s*`\.\/scrollpath`\s*\|/, 'the scrollpath row is named scrollpath and uses ./scrollpath');
  assert.ok(row.includes('<= 3 KB brotli'), 'the scrollpath row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./scrollpath'], './src/scrollpath/index.js', 'package.json exports ./scrollpath to the scrollpath module');
});

test('the module map carries the phase 270 authoring budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./authoring`'));
  assert.ok(row, 'the module map has a ./authoring row');
  assert.match(row, /^\|\s*authoring\s*\|\s*`\.\/authoring`\s*\|/, 'the authoring row is named authoring and uses ./authoring');
  assert.ok(row.includes('<= 3 KB brotli'), 'the authoring row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./authoring'], './src/authoring/index.js', 'package.json exports ./authoring to the authoring module');
});

test('the module map carries the phase 271 degrade budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./degrade`'));
  assert.ok(row, 'the module map has a ./degrade row');
  assert.match(row, /^\|\s*degrade\s*\|\s*`\.\/degrade`\s*\|/, 'the degrade row is named degrade and uses ./degrade');
  assert.ok(row.includes('<= 3 KB brotli'), 'the degrade row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./degrade'], './src/degrade/index.js', 'package.json exports ./degrade to the degrade module');
});

test('the module map carries the phase 275 pipeline budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./pipeline`'));
  assert.ok(row, 'the module map has a ./pipeline row');
  assert.match(row, /^\|\s*pipeline\s*\|\s*`\.\/pipeline`\s*\|/, 'the pipeline row is named pipeline and uses ./pipeline');
  assert.ok(row.includes('<= 3 KB brotli'), 'the pipeline row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./pipeline'], './src/pipeline/index.js', 'package.json exports ./pipeline to the pipeline module');
});

test('the module map carries the phase 276 targets budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./targets`'));
  assert.ok(row, 'the module map has a ./targets row');
  assert.match(row, /^\|\s*targets\s*\|\s*`\.\/targets`\s*\|/, 'the targets row is named targets and uses ./targets');
  assert.ok(row.includes('<= 3 KB brotli'), 'the targets row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./targets'], './src/targets/index.js', 'package.json exports ./targets to the targets module');
});

test('the module map carries the phase 203 cymatics budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./cymatics`'));
  assert.ok(row, 'the module map has a ./cymatics row');
  assert.match(row, /^\|\s*cymatics\s*\|\s*`\.\/cymatics`\s*\|/, 'the cymatics row is named cymatics and uses ./cymatics');
  assert.ok(row.includes('<= 3 KB brotli'), 'the cymatics row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./cymatics'], './src/cymatics/index.js', 'package.json exports ./cymatics to the cymatics module');
});

test('the module map carries the phase 205 lensing budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./lensing`'));
  assert.ok(row, 'the module map has a ./lensing row');
  assert.match(row, /^\|\s*lensing\s*\|\s*`\.\/lensing`\s*\|/, 'the lensing row is named lensing and uses ./lensing');
  assert.ok(row.includes('<= 3 KB brotli'), 'the lensing row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./lensing'], './src/lensing/index.js', 'package.json exports ./lensing to the lensing module');
});

test('the module map carries the phase 206 surf budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./surf`'));
  assert.ok(row, 'the module map has a ./surf row');
  assert.match(row, /^\|\s*surf\s*\|\s*`\.\/surf`\s*\|/, 'the surf row is named surf and uses ./surf');
  assert.ok(row.includes('<= 3 KB brotli'), 'the surf row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./surf'], './src/surf/index.js', 'package.json exports ./surf to the surf module');
});

test('the module map carries the phase 204 starfield budget row and export', () => {
  const rows = mapRows(doc());
  const row = rows.find((line) => line.includes('`./starfield`'));
  assert.ok(row, 'the module map has a ./starfield row');
  assert.match(row, /^\|\s*starfield\s*\|\s*`\.\/starfield`\s*\|/, 'the starfield row is named starfield and uses ./starfield');
  assert.ok(row.includes('<= 3 KB brotli'), 'the starfield row carries its <= 3 KB brotli budget');
  assert.equal(pkg.exports?.['./starfield'], './src/starfield/index.js', 'package.json exports ./starfield to the starfield module');
});

function boundaries(text) {
  const start = text.indexOf('## Boundaries that stay');
  assert.notEqual(start, -1, 'docs/full-toolkit-scope.md keeps the ## Boundaries that stay section');
  const rest = text.slice(start);
  const next = rest.indexOf('\n## ', 1);
  return next === -1 ? rest : rest.slice(0, next);
}

test('the boundaries allow a decorative GL mirror of DOM content', () => {
  const section = boundaries(doc()).replace(/\s+/g, ' ');
  assert.match(section, /DOM stays the source of truth for text, UI, focus and links/, 'the DOM stays the source of truth');
  assert.match(section, /owner 2026-12-24/, 'the boundary records the owner ruling date');
  assert.match(section, /no focus or link hijacking/, 'the boundary still names no focus or link hijacking');
  assert.doesNotMatch(section, /no WebGL text, UI or focus hijacking/, 'the blanket WebGL text ban is replaced');
  assert.match(section, /decorative mirror of DOM content \(image planes, MSDF text replicas\)/, 'the GL layer may draw a decorative mirror of DOM content');
  assert.match(section, /aria-hidden/, 'the mirror is aria-hidden');
  assert.match(section, /never takes focus or pointer events from the DOM element/, 'the mirror never takes focus or pointer events');
  assert.match(section, /leaves the DOM text real and selectable/, 'the DOM text stays real and selectable');
  assert.match(section, /falls back to the plain DOM on low tiers and under reduced motion/, 'the mirror falls back on low tiers and under reduced motion');
});

test('the scope doc lists phases 11-18', () => {
  const text = doc();
  for (const phase of PHASES) {
    assert.ok(text.includes(phase), `docs/full-toolkit-scope.md lists ${phase}`);
  }
});

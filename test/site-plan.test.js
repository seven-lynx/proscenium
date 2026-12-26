import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const parity = () => readFileSync(new URL('../docs/site-parity.md', import.meta.url), 'utf8');
const order = () => readFileSync(new URL('../docs/site-build-order.md', import.meta.url), 'utf8');

const ascii = (text) => text.replace(/[^\x00-\x7f]/g, '');

function orderRows() {
  return [...order().matchAll(/^\| (\d+) \| (\d+) \| `([A-Za-z0-9]+)` [^|]*\| (\d+|MISSING) \| (both|full-canvas|hybrid) \|/gm)]
    .map(([, rank, moments, capability, phase, shape]) => ({
      rank: Number(rank), moments: Number(moments), capability, phase, shape,
    }));
}

test('the parity page states the bar with a full-canvas column', () => {
  const text = parity();
  assert.match(text, /^# Proscenium site parity$/m);
  assert.match(text, /\| Target \| Dry Lake and Interval \(hybrid\) \| Counterform \(full-canvas\) \| Source or basis \|/);
  for (const row of ['First interactive frame', 'LCP', 'CLS', 'INP', 'Bundle, brotli', 'Reduced motion', 'Tier fallback']) {
    assert.ok(text.includes(`| ${row}`), `the bar carries a ${row} row`);
  }
});

test('the parity page names the three sites and what each proves', () => {
  const text = parity();
  for (const site of ['Counterform', 'Dry Lake', 'Interval']) {
    assert.ok(text.includes(site), `the parity page names ${site}`);
  }
  assert.match(text, /\| Counterform \| Full-canvas/);
  assert.match(text, /\| Dry Lake \| Hybrid/);
  assert.match(text, /\| Interval \| Hybrid/);
  assert.match(text, /What it proves/);
});

test('the parity page states the finish rule and defers every unneeded phase', () => {
  const text = parity().replace(/\s+/g, ' ');
  assert.match(text, /Proscenium is done when the three sites are built and meet the bar/);
  assert.match(text, /Every phase that no site needs is deferred to after that/);
  assert.match(text, /lowest-numbered module-map walk is retired/);
});

test('the three open owner rulings are provisional and say what would change', () => {
  const text = parity();
  assert.equal((text.match(/PROVISIONAL/g) ?? []).length >= 3, true, 'each open ruling is marked PROVISIONAL');
  assert.match(text, /Reduced motion for Counterform/);
  assert.match(text, /static twin satisfy downgrade-never-eject/);
  assert.match(text, /visually hidden semantic shell plus a live mirror/);
  assert.match(text, /If the owner rules \(b\)/);
  assert.match(text, /If the owner says no/);
});

test('the parity page keeps the three contradicted decisions visible', () => {
  const text = parity().replace(/\s+/g, ' ');
  assert.match(text, /2026-12-25-proscenium-research-02-gl-text-mirror\.md/);
  assert.match(text, /2026-12-25-proscenium-research-10-a11y-resilience\.md/);
  assert.match(text, /2026-12-23-proscenium-research-synthesis\.md/);
  assert.match(text, /Owner ruling 2026-12-25 supersedes for this one site/);
});

test('the site build order lists 43 gaps in descending dependent-moment counts', () => {
  const rows = orderRows();
  assert.equal(rows.length, 43, 'the order lists 43 gaps');
  assert.equal(rows[0].capability, 'choreo', 'the top row is choreo at four moments');
  assert.equal(rows[0].moments, 4);
  for (const [index, row] of rows.entries()) {
    if (index > 0) {
      assert.ok(row.moments <= rows[index - 1].moments, `row ${row.rank} does not outrank row ${rows[index - 1].rank}`);
    }
    assert.ok(['both', 'full-canvas', 'hybrid'].includes(row.shape), `row ${row.rank} carries a shape tag`);
  }
  const distinct = new Set(rows.map((row) => row.capability));
  assert.equal(distinct.size, 43, 'each capability appears once');
});

test('the six full-canvas capabilities have one phase row each and a full-canvas tag', () => {
  const scope = readFileSync(new URL('../docs/full-toolkit-scope.md', import.meta.url), 'utf8');
  const rows = orderRows();
  const fullCanvas = rows.filter((row) => ['GLUI', 'A11YMIRROR', 'AXIS', 'FOCUSMODEL', 'GLSELECT', 'SEOTWIN']
    .includes(row.capability));
  assert.deepEqual(fullCanvas.map((row) => row.phase), ['328', '329', '330', '331', '332', '333']);
  for (const row of fullCanvas) {
    assert.equal(row.shape, 'full-canvas', `${row.capability} is on the full-canvas bar`);
    const subpath = `./${row.capability.toLowerCase()}`;
    const pattern = new RegExp(`^- Phase ${row.phase} [^:]+: opt-in \`${subpath}\` [^\\n]*; proof \`test/[a-z0-9]+\\*\\.test\\.js\``, 'm');
    assert.match(scope, pattern, `docs/full-toolkit-scope.md carries the phase ${row.phase} row for ${subpath}`);
  }
});

test('the two new docs stay ASCII so a Windows shell can print them', () => {
  assert.equal(ascii(parity()), parity(), 'docs/site-parity.md is ASCII');
  assert.equal(ascii(order()), order(), 'docs/site-build-order.md is ASCII');
});

test('the build order names the three carved site segments and the next one', () => {
  const text = order();
  for (const segment of ['114-site-counterform', '115-site-dry-lake', '116-site-interval']) {
    assert.ok(text.includes(segment), `the order names ${segment}`);
  }
  assert.match(text, /The next segment is `114-site-counterform`/);
  assert.match(text, /red until that site meets the bar/);
});

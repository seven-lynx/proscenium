import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const RECORD = path.join(ROOT, 'showcase', 'interval', 'review.json');
// The captures are written under .rundown/, which is git-ignored: a clone has the record and no
// PNGs, and only a real-GPU run can produce them. The two tests below read those files, so they
// skip with this reason when the directory is absent and still run for real when it is present;
// `node tools/review-interval.mjs --check` is the gate for the claims they make.
const EVIDENCE = path.join(ROOT, '.rundown', 'evidence', 'interval', 'screens');
const NO_EVIDENCE = 'the captures are git-ignored local evidence; run tools/review-interval.mjs --write on the pinned GPU';
const noEvidence = () => !existsSync(EVIDENCE);

function pngSize(file) {
  const bytes = readFileSync(file);
  assert.equal(bytes.toString('ascii', 1, 4), 'PNG', `${file} is a PNG`);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

test('the review record answers all fifteen items, with two named judgments', () => {
  assert.ok(existsSync(RECORD), 'run tools/review-interval.mjs --write first');
  const record = JSON.parse(readFileSync(RECORD, 'utf8'));
  assert.equal(record.site, 'interval');
  assert.ok(record.environment.renderer.length > 10);
  assert.deepEqual(record.environment.viewports, ['1440x900', '390x844']);
  for (const index of [1, 3, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 15]) {
    assert.ok(record.items[index], `item ${index} is present`);
    assert.equal(record.items[index].pass, true, `item ${index}: ${record.items[index].rule}`);
  }
  for (const index of [2, 8]) {
    assert.ok(record.judgments[index], `judgment ${index} is answered`);
    assert.equal(record.judgments[index].pass, true, `judgment ${index}`);
    assert.ok(record.judgments[index].note.length > 40);
  }
});

test('the station headline draws its ring for a keyboard stop, not for the handoff', () => {
  const css = readFileSync(path.join(ROOT, 'showcase', 'interval', 'styles.css'), 'utf8');
  const main = readFileSync(path.join(ROOT, 'showcase', 'interval', 'main.js'), 'utf8');
  assert.match(
    css,
    /h1:focus-visible \{ outline: 2px solid var\(--amber\); outline-offset: 6px; \}/,
    'the headline ring is drawn for :focus-visible',
  );
  assert.match(
    css,
    /html\[data-handoff\] h1:focus-visible \{ outline: none; \}/,
    'the router\'s handoff suppresses the ring, because Chrome counts a load-time focus as :focus-visible',
  );
  assert.equal(
    /(^|\n)h1:focus \{/.test(css),
    false,
    'a bare h1:focus draws the ring on the router\'s programmatic focus and never takes it away',
  );
  assert.match(main, /function handoff\(node\)/, 'one helper moves focus by handoff');
  assert.match(main, /document\.documentElement\.dataset\.handoff = ''/, 'the handoff marks the document');
  assert.match(main, /for \(const type of \['keydown', 'pointerdown'\]\)/, 'the reader\'s first key or pointer clears it');
});

test('the phone type column is type: the field panel sits outside it, with a gutter inside it', () => {
  // Row A judges the rect the states file crops to (.plate-left, or .log-sheet). On the phone that
  // rect used to hold the field canvas as a full-bleed slab, so the row read the plot's gold band as
  // a 613 px run and its edges as 8270 px of frame ink. The fix is where the panel is drawn and
  // where the type sits inside its own rect, not a threshold and not a skipped sub-check.
  const css = readFileSync(path.join(ROOT, 'showcase', 'interval', 'styles.css'), 'utf8');
  const at = css.indexOf('@media (max-width: 899px)');
  assert.ok(at > 0, 'the phone query is in the sheet');
  const phone = css.slice(at);
  assert.doesNotMatch(phone, /\.field-surface[^{}]*\{[^}]*width: 100%/, 'the field is not painted to the frame edge');
  assert.match(phone, /\.field-surface[^{}]*\{[^}]*width: calc\(100% - 2 \* var\(--margin\)\)/, 'the field is a panel inside the margin, on every route');
  assert.match(phone, /#main \{[^}]*padding-top:/, 'the sheet and the plate start under the field panel');
  assert.match(phone, /\.plate \{[^}]*padding: 16px/, 'the type keeps a gutter inside the rect that row A crops to');
  assert.doesNotMatch(phone, /\.plate-left \{ padding-top: 300px/, 'the plate reserves no band for a plot inside its own rect');
  assert.doesNotMatch(phone, /\.plate-left \.kicker \{ position: absolute/, 'the kicker is type in the column, not a label laid over the plot');
  assert.doesNotMatch(phone, /\.plate-left \.signature \{ position: absolute/, 'the signature is type in the column too');
  assert.match(phone, /\.strip \{[^}]*padding: 0 calc\(var\(--margin\) \+ 16px\)/, 'the fixed strip lines up with the type gutter rather than the frame edge');
  assert.equal(/#main \{ padding-top:/.test(css.slice(0, at)), false, 'the desktop sheet starts at the top of the viewport');
});

test('every capture named by the record exists at its stated viewport', { skip: noEvidence() && NO_EVIDENCE }, () => {
  const record = JSON.parse(readFileSync(RECORD, 'utf8'));
  for (const file of record.files) {
    const full = path.join(ROOT, file.split('/').join(path.sep));
    assert.ok(existsSync(full), file);
    const size = pngSize(full);
    if (file.includes('/phone/')) {
      assert.deepEqual(size, { width: 390, height: 844 }, file);
    } else {
      assert.deepEqual(size, { width: 1440, height: 900 }, file);
    }
  }
});

test('the two settled captures are byte-identical, so the still is a still', { skip: noEvidence() && NO_EVIDENCE }, () => {
  const a = path.join(ROOT, '.rundown', 'evidence', 'interval', 'screens', 'desktop', 'one-still-a.png');
  const b = path.join(ROOT, '.rundown', 'evidence', 'interval', 'screens', 'desktop', 'one-still-b.png');
  const hash = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');
  assert.equal(hash(a), hash(b));
});

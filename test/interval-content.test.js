import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { checkContent, DATA_PATH, numeralsIn } from '../showcase/interval/tools/check-content.mjs';
import { C_LIGHT_KM_S, computeStation, renderStation, truncOne } from '../showcase/interval/model.mjs';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const TOOL = path.join(ROOT, 'showcase', 'interval', 'tools', 'check-content.mjs');
const DATA = JSON.parse(readFileSync(DATA_PATH, 'utf8'));

test('the gate is green on the copy as it stands and prints ASCII', () => {
  const result = spawnSync(process.execPath, [TOOL], { cwd: ROOT, encoding: 'utf8', windowsHide: true });
  assert.equal(result.status, 0, `${result.stdout}${result.stderr}`);
  assert.match(result.stdout, /strings scanned 62/);
  assert.match(result.stdout, /C1 hits 0/);
  assert.match(result.stdout, /C2 hits 0/);
  assert.match(result.stdout, /C3 hits 0/);
  assert.match(result.stdout, /C4 hits 0/);
  assert.equal(result.stdout.replace(/[^\x00-\x7f]/g, ''), result.stdout);
});

test('every printed reading is recomputed from the station inputs, at its printed precision', () => {
  for (const station of DATA.stations) {
    const computed = computeStation(station);
    const rendered = renderStation(station);
    // Independent arithmetic: the model's formulas written out again, not the model's helpers.
    const delta1 = station.delta0 + station.drift * 60;
    const hourErrorMs = ((station.delta0 / (station.f * 1e6) + delta1 / (station.f * 1e6)) / 2) * 3600 * 1000;
    assert.ok(Math.abs(computed.hourErrorMs - hourErrorMs) < 1e-9);
    if (station.distance) {
      const d = station.distance;
      const h = station.height;
      const sky = Math.sqrt(d * d + 4 * h * h);
      const delayMs = ((sky - d) / C_LIGHT_KM_S) * 1000;
      const phaseHz = ((station.f * 1e6) / (C_LIGHT_KM_S * 1000)) * ((4 * h) / sky) * station.rise;
      assert.ok(Math.abs(computed.delayMs - delayMs) < 1e-9);
      assert.ok(Math.abs(computed.phaseHz - phaseHz) < 1e-12);
      assert.equal(truncOne(1 / phaseHz), rendered.signature.match(/Fade period ([\d.]+) s/)[1]);
    }
    if (station.signature === 'hour') {
      assert.equal(rendered.signature, `Hour length ${(3600 + computed.hourErrorMs / 1000).toFixed(5).replace(/(\d{3})(\d{2})$/, '$1 $2')} s`);
    }
    if (station.signature === 'lean') {
      assert.equal(rendered.signature, `Lean ${(Math.abs(delta1 - station.delta0)).toFixed(2)} Hz`);
    }
    assert.ok(rendered.readings.length >= 7, `${station.id} prints fewer than seven readings`);
    assert.ok(rendered.readings.every((row) => row.value.trim() !== ''));
    assert.ok(rendered.readings.some((row) => `${row.label} ${row.value}` === rendered.signature), `${station.id} signature absent from its ledger`);
  }
});

test('the four signatures are the four values the direction asks a card to defend', () => {
  const signatures = DATA.stations.map((station) => renderStation(station).signature);
  assert.deepEqual(signatures, [
    'Hour length 3600.000 23 s',
    'Fade period 36.5 s',
    'Lean 0.09 Hz',
    'Fade period 57.6 s',
  ]);
});

test('C2 rejects a planted numeral that no computation produced', () => {
  const planted = structuredClone(DATA);
  planted.stations[3].headline = planted.stations[3].headline.replace('57.6', '57.7');
  const result = checkContent(planted);
  assert.equal(result.ok, false);
  assert.ok(result.c2.some((hit) => hit.startsWith('57.7')), result.c2.join('\n'));
});

test('C3 rejects a six-word sequence shared between two station notes', () => {
  const planted = structuredClone(DATA);
  planted.stations[2].note = `${planted.stations[2].note} We kept the reading we could defend.`;
  const result = checkContent(planted);
  assert.equal(result.ok, false);
  assert.ok(result.c3.some((hit) => hit.toLowerCase().includes('we kept the reading')), result.c3.join('\n'));
});

test('C1 rejects machinery in prose and allows it in the failure card', () => {
  const planted = structuredClone(DATA);
  planted.stations[0].deck = 'This site draws the hour on a canvas.';
  const result = checkContent(planted);
  assert.equal(result.ok, false);
  assert.ok(result.c1.some((hit) => hit.startsWith('canvas')));
  const allowed = structuredClone(DATA);
  allowed.failure.body = 'The readings are complete and the card is unchanged.';
  assert.equal(checkContent(allowed).c1.length, 0);
});

test('C4 rejects filler and a prose block repeated verbatim', () => {
  const filler = structuredClone(DATA);
  filler.log.note = 'Lorem ipsum dolor sit amet.';
  assert.ok(checkContent(filler).c4.some((hit) => hit.includes('lorem')));
  const repeat = structuredClone(DATA);
  repeat.stations[3].footnote = repeat.stations[0].footnote;
  assert.ok(checkContent(repeat).c4.some((hit) => hit.includes('repeated prose')));
});

test('every station card carries a kicker with six decimals and an hour, and a defining footnote', () => {
  for (const station of DATA.stations) {
    assert.match(station.kicker, /^Station [1-4] \/ \d{1,2}\.\d{3} \d{3} MHz \/ \d{2}:\d{2}$/);
    assert.ok(station.footnote.length > 80, 'the footnote defines the measurement');
    assert.ok(station.note.length > 80, 'the note records what the numbers do not');
  }
});

test('the numeral tokenizer keeps clock times and groups, and splits lists', () => {
  assert.deepEqual(numeralsIn('Station 2 / 10.000 MHz / 11:00'), ['2', '10.000', '11:00']);
  assert.deepEqual(numeralsIn('5, 10, 15 and 20 MHz'), ['5', '10', '15', '20']);
  assert.deepEqual(numeralsIn('Hour length 3600.000 23 s'), ['3600.000 23']);
  assert.deepEqual(numeralsIn('1 450 km'), ['1 450']);
});

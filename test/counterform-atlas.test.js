import assert from 'node:assert/strict';
import test from 'node:test';

import { GRID, contentBox, scissorFor } from '../showcase/counterform/atlas.js';

test('the content box is the layout box at three viewports', () => {
  const desktop = contentBox({ width: 1440, height: 900 });
  assert.deepEqual(desktop, { x: 320, y: 0, w: 1440 - 320 - 24, h: 900 });
  assert.equal(desktop.x, GRID.desktop.rail, 'the content starts where the rail ends');

  const narrow = contentBox({ width: 1200, height: 750 });
  assert.deepEqual(narrow, { x: 320, y: 0, w: 1200 - 320 - 24, h: 750 }, 'a 1200 wide frame keeps the same left edge');
  assert.ok(narrow.w > 0);

  const phone = contentBox({ width: 390, height: 844 });
  assert.deepEqual(phone, { x: 88, y: 0, w: 390 - 88 - 20, h: 844 }, 'the phone composition has its own rail');
});

test('the box never goes negative and never starts left of the rail', () => {
  const tiny = contentBox({ width: 100, height: 100 });
  assert.equal(tiny.w, 0);
  assert.equal(tiny.x, 88);
  assert.throws(() => contentBox({ width: 0, height: 900 }), /positive/);
});

test('the scissor is the box in device pixels with the origin at the bottom left', () => {
  const box = contentBox({ width: 1440, height: 900 });
  const rect = scissorFor(box, 900, 1.75);
  assert.deepEqual(rect, {
    x: Math.round(320 * 1.75),
    y: Math.round((900 - 0 - 900) * 1.75),
    w: Math.round((1440 - 344) * 1.75),
    h: Math.round(900 * 1.75),
  });
  assert.equal(rect.y, 0, 'a full-height box starts at the bottom in GL units');

  const box2 = contentBox({ width: 1440, height: 900 });
  const shifted = { ...box2, y: 100, h: 400 };
  assert.deepEqual(scissorFor(shifted, 900, 1), { x: 320, y: 400, w: 1096, h: 400 });
  assert.throws(() => scissorFor(box, 0, 1), /positive/);
});

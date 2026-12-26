#!/usr/bin/env node
// Counterform v3 W10, the contour step: the `a` at 200, as the exact path.
//
// The beat extrudes one letter. Tracing the MSDF atlas would give a 49 x 56 px
// silhouette, and a 200-weight stem is thin enough that the trace rounds it. So
// the path is read from the instanced TTF the cut atlas was baked from, with
// fontTools, flattened to a tolerance fine enough that the silhouette has no
// visible faceting, and stored in em units (y up, the baseline at 0) beside the
// atlas. The bake record already names the instance, so the contour and the
// atlas cannot come from different fonts.
//
// The path is one closed contour: TrueType merges a counter into its outer
// contour through a doubled edge, and the extrusion below walls both. The
// front and back caps are the atlas glyph itself, so the counter is the hole the
// texture already carries.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const FONT = path.join(ROOT, 'tools', '.fonts', 'newsreader-72-200.ttf');
const OUT = path.join(ROOT, 'showcase', 'counterform', 'assets', 'a-200.contour.json');
const STEPS = 12;

const PYTHON = `
import json, sys
from fontTools.ttLib import TTFont
from fontTools.pens.recordingPen import RecordingPen

path, name, steps = sys.argv[1], sys.argv[2], int(sys.argv[3])
font = TTFont(path)
upm = font['head'].unitsPerEm
pen = RecordingPen()
font.getGlyphSet()[name].draw(pen)

points = []
start = None
current = None
def line(p):
    global current
    points.append((p[0], p[1]))
    current = p
def quad(control, end):
    global current
    for k in range(1, steps + 1):
        t = k / float(steps)
        mt = 1 - t
        x = mt * mt * current[0] + 2 * mt * t * control[0] + t * t * end[0]
        y = mt * mt * current[1] + 2 * mt * t * control[1] + t * t * end[1]
        points.append((x, y))
    current = end
for op, args in pen.value:
    if op == 'moveTo':
        start = args[0]; current = start; points.append(start)
    elif op == 'lineTo':
        line(args[0])
    elif op == 'qCurveTo':
        # TrueType quadratic: every control point followed by its end, except the last
        controls = list(args[:-1]); end = args[-1]
        for index, control in enumerate(controls):
            if index + 1 < len(controls):
                nxt = controls[index + 1]
                mid = ((control[0] + nxt[0]) / 2.0, (control[1] + nxt[1]) / 2.0)
                quad(control, mid)
            else:
                quad(control, end)
    elif op == 'curveTo':
        # Cubic: flatten with the same step count.
        c1, c2, end = args
        for k in range(1, steps + 1):
            t = k / float(steps); mt = 1 - t
            x = mt**3*current[0] + 3*mt*mt*t*c1[0] + 3*mt*t*t*c2[0] + t**3*end[0]
            y = mt**3*current[1] + 3*mt*mt*t*c1[1] + 3*mt*t*t*c2[1] + t**3*end[1]
            points.append((x, y))
        current = end
    elif op == 'closePath':
        if points and start and (points[-1][0] != start[0] or points[-1][1] != start[1]):
            points.append(start)

# Drop the closing duplicate, then convert to em units.
if len(points) > 1 and points[0] == points[-1]:
    points = points[:-1]
print(json.dumps({
    'face': 'Newsreader',
    'instance': {'opsz': 72, 'wght': 200},
    'glyph': name,
    'unitsPerEm': upm,
    'steps': steps,
    'path': [[round(x / upm, 6), round(y / upm, 6)] for x, y in points],
}))
`;

if (!existsSync(FONT)) {
  console.error(`build-glyph: no instance at ${FONT}; run node tools/build-atlas.mjs first`);
  process.exit(2);
}
const result = spawnSync('python', ['-c', PYTHON, FONT, 'a', String(STEPS)], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
if (result.status !== 0) {
  console.error(result.stderr || result.stdout);
  process.exit(1);
}
const data = JSON.parse(result.stdout);
writeFileSync(OUT, `${JSON.stringify(data)}\n`, 'utf8');
const xs = data.path.map((p) => p[0]);
const ys = data.path.map((p) => p[1]);
console.log(`build-glyph  ${data.glyph} at opsz 72 wght 200  points ${data.path.length}  box ${Math.min(...xs).toFixed(3)}..${Math.max(...xs).toFixed(3)} x ${Math.min(...ys).toFixed(3)}..${Math.max(...ys).toFixed(3)} em  ${readFileSync(OUT).length} B`);

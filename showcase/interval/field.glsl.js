// The field's two programs. One full-screen triangle, one fragment shader that draws the four
// station figures and the log's four-band composite. Everything is procedural: no texture, no
// glyph, no image. `uProgress` writes a figure; at 1 it is the still the page keeps.

export const VERTEX = `#version 300 es
precision highp float;
const vec2 POS[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
void main() {
  gl_Position = vec4(POS[gl_VertexID], 0.0, 1.0);
}`;

export const FRAGMENT = `#version 300 es
precision highp float;

uniform vec2 uRes;
uniform int uStation;    // 0 one, 1 two, 2 three, 3 four, 4 log
uniform float uProgress; // 0 to 1: writing; 1 is the still
uniform float uTier;     // 1.0 high, 0.5 low

out vec4 outColor;

const vec3 CAB = vec3(0.0235, 0.0353, 0.0549);
const vec3 PHOS = vec3(0.9098, 0.9216, 0.8941);
const vec3 AMBER = vec3(0.9490, 0.7020, 0.2980);
const vec3 CARRIER = vec3(0.4353, 0.8275, 0.9098);
const vec3 RULE = vec3(0.1333, 0.1882, 0.2275);

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float line1(float d, float px) {
  return 1.0 - smoothstep(0.0, px * 1.35, abs(d));
}

// Station 1: sixty hairlines, one per second of the minute before the hour, brightest at the
// leading edge, each with a decaying echo so the last three are still bright when the last lands.
vec3 stationOne(vec2 p) {
  float px = 1.0 / uRes.x;
  float base = 0.31;
  vec3 col = CAB;
  float reveal = uProgress * 60.0;
  float echoes = mix(2.0, 4.0, uTier);
  // Only the three bars whose ink can reach this pixel, not all sixty; the grille is a screen
  // of 1 px lines and the neighbours are far outside the anti-aliased edge.
  float centre = floor(p.x * 60.0 - 0.5);
  for (int i = -1; i <= 1; i++) {
    float fi = clamp(centre + float(i), 0.0, 59.0);
    if (fi > reveal) break;
    float x = (fi + 0.5) / 60.0;
    float h = 0.05 + 0.21 * (0.32 + 0.68 * abs(sin(fi * 1.71 + 2.13)));
    float above = step(0.0, p.y - base) * step(p.y - base, h);
    float age = fi / 59.0;
    float body = line1(p.x - x, px) * above;
    col += AMBER * body * (0.34 + 0.6 * age);
  }
  // Only the last few lines still carry an echo when the last one lands, and only to their right.
  for (int k = 0; k < 4; k++) {
    float fi = 59.0 - float(k);
    if (fi > reveal) continue;
    if (float(k) > echoes - 1.0) break;
    float x = (fi + 0.5) / 60.0;
    float h = 0.05 + 0.21 * (0.32 + 0.68 * abs(sin(fi * 1.71 + 2.13)));
    float above = step(0.0, p.y - base) * step(p.y - base, h);
    // Clamped at zero, because exp(-dx * 95.0) overflows float32 past dx = -0.94 and 0 * Inf is
    // NaN, which the GPU writes as black: station one's left 35 px was that band, not a margin.
    float dx = max(0.0, p.x - x);
    col += AMBER * exp(-dx * 95.0) * above * 0.42;
  }
  col = mix(col, RULE, line1(p.y - base, 1.0 / uRes.y) * 0.85 * step(0.002, uProgress));
  col += AMBER * line1(p.y - base, 1.0 / uRes.y) * 0.16 * step(0.002, uProgress);
  return col;
}

// Station 2: a shallow sheet in three-quarter view, two swell systems crossing at eight
// degrees, and the crescent where they cancel. One raking light, from the left.
vec3 stationTwo(vec2 p) {
  float horizon = 0.22;
  if (p.y < horizon) return CAB;
  float v = (p.y - horizon) / (1.0 - horizon);
  // Two swells crossing at eight degrees in a shallow sheet; the crossing is compressed toward
  // the horizon so the crest spacing reads as distance.
  vec2 q = vec2((p.x - 0.5) * (0.7 + 1.9 * v), v * 3.2);
  float lift = smoothstep(0.0, 1.0, uProgress);
  vec2 d1 = vec2(cos(0.07), sin(0.07));
  vec2 d2 = vec2(cos(-0.07), sin(-0.07));
  float a = sin(dot(q, d1) * 9.0 + 1.2) * (0.3 + 0.7 * lift);
  float b = sin(dot(q, d2) * 9.0 - 0.4) * lift;
  float h = a + b;
  float slope = a - b;
  float lam = clamp(0.5 + 0.35 * slope, 0.0, 1.0);
  vec3 water = mix(CAB * 1.7, CARRIER * 0.46, (0.14 + 0.5 * lam) * (0.35 + 0.65 * v));
  float spec = pow(clamp(1.0 - abs(h) * 0.9, 0.0, 1.0), 9.0);
  water += CARRIER * spec * 0.16;
  float crest = smoothstep(0.86, 1.0, abs(h));
  water += CARRIER * crest * 0.22 * (0.4 + 0.6 * v);
  // The crescent: a curved lane where the two swells cancel, darkest at its middle.
  vec2 c = vec2((p.x - 0.52) * 1.55, (p.y - 0.5) * 1.05);
  float arc = abs(length(c) - 0.36);
  float crescent = exp(-pow(arc / 0.055, 2.0)) * smoothstep(0.3, 0.6, p.y) * (1.0 - v * 0.4);
  water = mix(water, CAB * 0.42, crescent * 0.92);
  water *= smoothstep(horizon, horizon + 0.18, p.y) * 0.96;
  water += CARRIER * (1.0 - smoothstep(0.0, 0.0016, abs(p.y - horizon))) * 0.22;
  return water;
}

// Station 3: the hour's spectrum, one row per second, oldest at the top, 0.5 Hz across the width,
// the trace leaning 0.09 Hz to the left over the hour. One colour; no accent.
vec3 stationThree(vec2 p) {
  float rows = mix(1800.0, 3600.0, uTier);
  float row = floor((1.0 - p.y) * rows);
  if (row > uProgress * rows) return CAB;
  float lean = 0.18;
  float jitter = (hash(vec2(row, 3.0)) - 0.5) * 0.006;
  float x0 = 0.53 - lean * (1.0 - p.y) + jitter;
  float sigma = 0.0018 + 0.0035 * p.y;
  float amp = exp(-pow((p.x - x0) / sigma, 2.0));
  float speck = 0.45 + 0.55 * hash(vec2(row, 11.0));
  float rowGap = 0.82 + 0.18 * step(0.5, fract((1.0 - p.y) * rows * 0.5));
  vec3 col = CAB + PHOS * amp * speck * rowGap;
  col += PHOS * exp(-pow((p.x - x0) / (sigma * 3.0), 2.0)) * 0.08;
  return col;
}

// Station 4: a field of grain, and a carrier line a third of the way in whose brightness varies
// along its height by the fade: brightest at the top, gone at the middle, back at the bottom.
vec3 stationFour(vec2 p) {
  float lineX = 1.0 / 3.0;
  vec2 grainP = p * uRes;
  grainP = floor(grainP / uTier) * uTier;
  float grain = hash(grainP);
  float g = smoothstep(0.55, 0.98, grain) * 0.42;
  float fade = 0.5 + 0.5 * cos((p.y - 0.5) * 6.28318);
  fade = pow(fade, 0.8);
  float integrated = clamp(uProgress * 1.35, 0.0, 1.0);
  vec3 col = CAB;
  float right = 0.3 + 0.7 * smoothstep(0.3, 0.45, p.x);
  col += CARRIER * g * right * 0.45 * (1.0 - 0.4 * integrated);
  col += CARRIER * g * right * fade * 0.22;
  float line = line1(p.x - lineX, 2.0 / uRes.x);
  col += CARRIER * line * fade * (0.15 + 0.95 * integrated);
  col += CARRIER * exp(-abs(p.x - lineX) * 42.0) * 0.05 * fade;
  return col;
}

// The log: four bands, each a settled figure at forty percent, so the index shows the four
// stations without pretending to be one of them.
vec3 logField(vec2 p) {
  float band = floor((1.0 - p.y) * 4.0);
  float local = fract((1.0 - p.y) * 4.0);
  vec2 q = vec2(p.x, 1.0 - local);
  vec3 col = CAB;
  if (band < 0.5) col = stationOne(q) * 0.4;
  else if (band < 1.5) col = stationTwo(q) * 0.4;
  else if (band < 2.5) col = stationThree(q) * 0.4;
  else col = stationFour(q) * 0.4;
  float edge = line1(p.y - (1.0 - band / 4.0), 1.0 / uRes.y);
  col = mix(col, RULE, edge * 0.8);
  return col;
}

void main() {
  vec2 p = gl_FragCoord.xy / uRes;
  vec3 col = CAB;
  if (uStation == 0) col = stationOne(p);
  else if (uStation == 1) col = stationTwo(p);
  else if (uStation == 2) col = stationThree(p);
  else if (uStation == 3) col = stationFour(p);
  else col = logField(p);
  outColor = vec4(col, 1.0);
}`;

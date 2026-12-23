// MIT License
// Copyright (c) 2026 seven-lynx
// Permission is hereby granted, free of charge, to any person obtaining a copy of this
// software and associated documentation files (the "Software"), to deal in the Software
// without restriction, including without limitation the rights to use, copy, modify, merge,
// publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons
// to whom the Software is furnished to do so, subject to the following conditions: the above
// copyright notice and this permission notice shall be included in all copies or substantial
// portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
// EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
// COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN
// ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
// SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

export const GRAIN_FRAGMENT_SHA256 = '6bf5479ce9ed48e59765afe9c804dd01af23afe543f4c94d36f5e7b03ba4824e';

export const GRAIN_FRAGMENT = String.raw`precision highp float;
uniform sampler2D tDiffuse;
uniform vec2 uResolution;
uniform float uGrain;
uniform float uVignette;
uniform float uTime;
varying vec2 vUv;
float hash21(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
void main() {
  vec4 color = texture2D(tDiffuse, vUv);
  vec2 centered = vUv - 0.5;
  float vignette = 1.0 - uVignette * dot(centered, centered) * 2.0;
  float grain = (hash21(gl_FragCoord.xy / max(uResolution, vec2(1.0)) + floor(uTime * 24.0)) - 0.5) * uGrain;
  gl_FragColor = vec4(color.rgb * vignette + grain, color.a);
}`;

/** Film grain and vignette pass. */
export function grainVignettePass({ grain = 0.08, vignette = 0.35 } = {}) {
  const uniforms = {
    uGrain: { value: grain },
    uVignette: { value: vignette },
    uTime: { value: 0 },
  };
  return {
    name: 'grain',
    fragment: GRAIN_FRAGMENT,
    uniforms,
    license: 'MIT',
    sha256: GRAIN_FRAGMENT_SHA256,
    update(dt, params) {
      const delta = Number.isFinite(dt) ? dt : 0;
      uniforms.uTime.value += delta;
      if (!params) return;
      if (params.grain !== undefined) uniforms.uGrain.value = Number(params.grain);
      if (params.vignette !== undefined) uniforms.uVignette.value = Number(params.vignette);
    },
  };
}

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

export const BLOOM_FRAGMENT_SHA256 = '18474d6edd33c2a8515d12f7362c8f936fdd683088268956ffc0cfb0d1435f80';

export const BLOOM_FRAGMENT = String.raw`precision highp float;
uniform sampler2D tDiffuse;
uniform vec2 uResolution;
uniform float uStrength;
uniform float uRadius;
uniform float uThreshold;
varying vec2 vUv;
void main() {
  vec3 base = texture2D(tDiffuse, vUv).rgb;
  vec2 radius = uRadius / max(uResolution, vec2(1.0));
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 12; i++) {
    float dist = float(i + 1) / 12.0;
    float angle = float(i) * 2.399963;
    vec2 offset = vec2(cos(angle), sin(angle)) * radius * dist * 4.0;
    sum += max(texture2D(tDiffuse, vUv + offset).rgb - uThreshold, vec3(0.0));
  }
  gl_FragColor = vec4(base + sum * (uStrength / 12.0), 1.0);
}`;

/** Bloom pass with a 4-level mip chain and thresholded radial taps. */
export function bloomPass({ strength = 0.8, radius = 1.5, threshold = 0.6 } = {}) {
  const uniforms = {
    uStrength: { value: strength },
    uRadius: { value: radius },
    uThreshold: { value: threshold },
  };
  return {
    name: 'bloom',
    fragment: BLOOM_FRAGMENT,
    uniforms,
    mipChain: true,
    mips: 4,
    license: 'MIT',
    sha256: BLOOM_FRAGMENT_SHA256,
    update(dt, params) {
      if (!params) return;
      if (params.strength !== undefined) uniforms.uStrength.value = Number(params.strength);
      if (params.radius !== undefined) uniforms.uRadius.value = Number(params.radius);
      if (params.threshold !== undefined) uniforms.uThreshold.value = Number(params.threshold);
    },
  };
}

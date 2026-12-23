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

import { Vector3 } from 'three';

export const GRADE_FRAGMENT_SHA256 = '2fb478c34ebb047b2cadab7b92413c7941b727c96153fb90eea14630e244670c';

export const GRADE_FRAGMENT = String.raw`precision highp float;
uniform sampler2D tDiffuse;
uniform vec3 uLift;
uniform vec3 uGain;
uniform float uSaturation;
varying vec2 vUv;
void main() {
  vec4 color = texture2D(tDiffuse, vUv);
  vec3 graded = color.rgb * uGain + uLift;
  float luma = dot(graded, vec3(0.2126, 0.7152, 0.0722));
  graded = mix(vec3(luma), graded, uSaturation);
  gl_FragColor = vec4(graded, color.a);
}`;

const setVector = (target, value) => {
  if (Array.isArray(value)) target.set(value[0] ?? 0, value[1] ?? 0, value[2] ?? 0);
  else if (value !== null && typeof value === 'object') target.set(value.x ?? 0, value.y ?? 0, value.z ?? 0);
  else if (value !== undefined) target.set(Number(value), Number(value), Number(value));
};

/** Colour-grade pass: lift, gain and saturation. */
export function gradePass({
  lift = [0, 0, 0],
  gain = [1, 1, 1],
  saturation = 1,
} = {}) {
  const uniforms = {
    uLift: { value: new Vector3() },
    uGain: { value: new Vector3(1, 1, 1) },
    uSaturation: { value: saturation },
  };
  setVector(uniforms.uLift.value, lift);
  setVector(uniforms.uGain.value, gain);
  return {
    name: 'grade',
    fragment: GRADE_FRAGMENT,
    uniforms,
    license: 'MIT',
    sha256: GRADE_FRAGMENT_SHA256,
    update(dt, params) {
      if (!params) return;
      if (params.lift !== undefined) setVector(uniforms.uLift.value, params.lift);
      if (params.gain !== undefined) setVector(uniforms.uGain.value, params.gain);
      if (params.saturation !== undefined) uniforms.uSaturation.value = Number(params.saturation);
    },
  };
}

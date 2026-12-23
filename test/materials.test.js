import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { NOISE_GLSL as SOURCE_NOISE } from '../src/noise.js';
import { bindUniforms, NOISE_GLSL, shaderMaterial } from '../src/materials/index.js';

const counters = { vector: 0, color: 0, material: 0 };

class FakeRawShaderMaterial {
  constructor(parameters) {
    counters.material += 1;
    this.parameters = parameters;
    this.vertexShader = parameters.vertexShader;
    this.fragmentShader = parameters.fragmentShader;
    this.uniforms = parameters.uniforms;
    this.defines = parameters.defines;
    this.side = parameters.side;
    this.transparent = parameters.transparent;
  }
}

function vectorClass(size) {
  return class FakeVector {
    constructor(...parts) {
      counters.vector += 1;
      this.n = size;
      for (let i = 0; i < size; i += 1) this[['x', 'y', 'z', 'w'][i]] = parts[i] ?? 0;
    }
    set(...parts) {
      for (let i = 0; i < size; i += 1) this[['x', 'y', 'z', 'w'][i]] = parts[i] ?? 0;
      return this;
    }
    copy(other) {
      return this.set(other.x, other.y, other.z, other.w);
    }
  };
}

class FakeColor {
  constructor(value) {
    counters.color += 1;
    this.isColor = true;
    this.r = 1;
    this.g = 1;
    this.b = 1;
    this.set(value ?? 0xffffff);
  }
  set(value) {
    if (typeof value === 'string' && value.startsWith('#')) {
      const n = Number.parseInt(value.slice(1), 16);
      this.r = ((n >> 16) & 255) / 255;
      this.g = ((n >> 8) & 255) / 255;
      this.b = (n & 255) / 255;
    } else if (typeof value === 'number') {
      this.r = ((value >> 16) & 255) / 255;
      this.g = ((value >> 8) & 255) / 255;
      this.b = (value & 255) / 255;
    }
    return this;
  }
  setHex(value) {
    return this.set(value);
  }
  setRGB(r, g, b) {
    this.r = r;
    this.g = g;
    this.b = b;
    return this;
  }
}

const fakeTHREE = {
  RawShaderMaterial: FakeRawShaderMaterial,
  Vector2: vectorClass(2),
  Vector3: vectorClass(3),
  Vector4: vectorClass(4),
  Color: FakeColor,
  FrontSide: 0,
};

test('shaderMaterial builds a RawShaderMaterial with caller GLSL, defines and flags', () => {
  counters.material = 0;
  const material = shaderMaterial({
    THREE: fakeTHREE,
    vertex: 'void main() { gl_Position = vec4(0.0); }',
    fragment: 'void main() { gl_FragColor = vec4(1.0); }',
    defines: { USE_NOISE: 1 },
    side: 2,
    transparent: true,
  });
  assert.ok(material instanceof FakeRawShaderMaterial);
  assert.equal(counters.material, 1);
  assert.match(material.vertexShader, /gl_Position/);
  assert.match(material.fragmentShader, /gl_FragColor/);
  assert.deepEqual(material.defines, { USE_NOISE: 1 });
  assert.equal(material.side, 2);
  assert.equal(material.transparent, true);
});

test('shaderMaterial keeps every uniform name and builds the declared type', () => {
  const material = shaderMaterial({
    THREE: fakeTHREE,
    vertex: 'void main() {}',
    fragment: 'void main() {}',
    uniforms: {
      uTime: { value: 0, type: 'float' },
      uFrame: { value: 0, type: 'int' },
      uOn: { value: true, type: 'bool' },
      uPointer: { value: [0, 0], type: 'vec2' },
      uDirection: { value: [0, 1, 0], type: 'vec3' },
      uBounds: { value: [0, 0, 1, 1], type: 'vec4' },
      uTint: { value: '#ff0000', type: 'color' },
    },
  });
  assert.deepEqual(Object.keys(material.uniforms).sort(), [
    'uBounds', 'uDirection', 'uFrame', 'uOn', 'uPointer', 'uTime', 'uTint',
  ]);
  assert.equal(material.uniforms.uTime.value, 0);
  assert.equal(material.uniforms.uFrame.value, 0);
  assert.equal(material.uniforms.uOn.value, true);
  assert.ok(material.uniforms.uPointer.value instanceof fakeTHREE.Vector2);
  assert.ok(material.uniforms.uDirection.value instanceof fakeTHREE.Vector3);
  assert.ok(material.uniforms.uBounds.value instanceof fakeTHREE.Vector4);
  assert.ok(material.uniforms.uTint.value.isColor);
  assert.equal(material.uniforms.uTint.value.r, 1);
  assert.equal(material.uniforms.uTint.value.g, 0);
});

test('bindUniforms writes scalars, vectors and colours and a second bind reuses the objects', () => {
  const material = shaderMaterial({
    THREE: fakeTHREE,
    vertex: 'void main() {}',
    fragment: 'void main() {}',
    uniforms: {
      uTime: { value: 0, type: 'float' },
      uPointer: { value: [0, 0], type: 'vec2' },
      uTint: { value: '#000000', type: 'color' },
    },
  });
  const frozen = {
    entry: material.uniforms.uTime,
    pointer: material.uniforms.uPointer,
    pointerValue: material.uniforms.uPointer.value,
    tint: material.uniforms.uTint,
    tintValue: material.uniforms.uTint.value,
  };
  const created = { ...counters };
  bindUniforms(material, { uTime: 1.25, uPointer: [0.5, 0.25], uTint: '#00ff00' });
  assert.equal(material.uniforms.uTime.value, 1.25);
  assert.equal(material.uniforms.uPointer.value.x, 0.5);
  assert.equal(material.uniforms.uPointer.value.y, 0.25);
  assert.equal(material.uniforms.uTint.value.g, 1);
  assert.equal(material.uniforms.uTint.value.r, 0);

  bindUniforms(material, { uTime: 2.5, uPointer: [0.75, 0.5], uTint: [0, 0, 1] });
  assert.equal(material.uniforms.uTime.value, 2.5);
  assert.equal(material.uniforms.uPointer.value.x, 0.75);
  assert.equal(material.uniforms.uPointer.value.y, 0.5);
  assert.equal(material.uniforms.uTint.value.b, 1);
  assert.equal(material.uniforms.uTint.value.g, 0);
  assert.equal(material.uniforms.uTime, frozen.entry);
  assert.equal(material.uniforms.uPointer, frozen.pointer);
  assert.equal(material.uniforms.uPointer.value, frozen.pointerValue);
  assert.equal(material.uniforms.uTint, frozen.tint);
  assert.equal(material.uniforms.uTint.value, frozen.tintValue);
  assert.deepEqual(counters, created, 'bindUniforms allocates no vectors, colours or materials');
});

test('materials re-exports the vendored noise and imports no three/addons or ShaderChunk', () => {
  assert.equal(NOISE_GLSL, SOURCE_NOISE);
  const text = readFileSync(new URL('../src/materials/index.js', import.meta.url), 'utf8');
  assert.ok(!/three\/addons/.test(text));
  assert.ok(!/ShaderChunk/.test(text));
  assert.match(text, /from '\.\.\/noise\.js'/);
});

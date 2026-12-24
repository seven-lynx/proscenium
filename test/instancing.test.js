import assert from 'node:assert/strict';
import test from 'node:test';
import { Matrix4 } from 'three';
import { createInstanced } from '../src/particles/instancing.js';

function fakeGeometry() {
  const attrs = new Map();
  return {
    attrs,
    setAttribute(name, attribute) { attrs.set(name, attribute); },
    getAttribute(name) { return attrs.get(name); },
    deleteAttribute(name) { attrs.delete(name); },
  };
}

function fakeMeshClass() {
  const instances = [];
  class FakeMesh {
    constructor(geometry, material, count) {
      this.geometry = geometry;
      this.material = material;
      this.capacity = count;
      this.count = 0;
      this.instanceMatrix = { array: new Float32Array(count * 16), needsUpdate: false };
      this.userData = {};
      this.frustumCulled = true;
      this.disposed = 0;
      instances.push(this);
    }
    setMatrixAt(index, matrix) {
      this.instanceMatrix.array.set(matrix.elements, index * 16);
    }
    dispose() { this.disposed += 1; }
  }
  return { FakeMesh, instances };
}

const translation = (x, y, z) => new Matrix4().makeTranslation(x, y, z);

test('capacity grows by doubling and copies matrices, attributes and pick ids', () => {
  const { FakeMesh, instances } = fakeMeshClass();
  const geometry = fakeGeometry();
  const material = { name: 'mat' };
  const instanced = createInstanced({
    geometry,
    material,
    capacity: 1,
    tier: 'high',
    InstancedMesh: FakeMesh,
  });
  assert.equal(instanced.cap, 65536);
  assert.equal(instanced.capacity, 1);
  assert.equal(instanced.mesh, instances[0]);

  const first = instanced.add(translation(1, 2, 3), {
    attributes: { aTint: [0.5, 0.25] },
    pickId: 7,
  });
  assert.equal(first, 0);
  assert.equal(instanced.count, 1);
  assert.equal(instanced.mesh.count, 1);
  assert.equal(instanced.pickIds[0], 7);
  assert.equal(instanced.mesh.userData.pickIds, instanced.pickIds);
  assert.equal(instanced.mesh.userData.pickIds[0], 7);
  assert.deepEqual(Array.from(geometry.getAttribute('aTint').array), [0.5, 0.25]);
  assert.ok(geometry.getAttribute('aTint').version > 0, 'attribute marks an upload');

  const second = instanced.add(translation(4, 5, 6));
  assert.equal(second, 1);
  assert.equal(instanced.capacity, 2, 'capacity doubled from 1 to 2');
  assert.equal(instances.length, 2);
  assert.equal(instances[0].disposed, 1, 'the replaced mesh was disposed');
  assert.notEqual(instanced.mesh, instances[0]);
  assert.equal(instanced.mesh.userData.pickIds, instanced.pickIds);
  assert.equal(instanced.mesh.userData.pickIds[0], 7);
  assert.equal(instanced.mesh.userData.pickIds[1], 2, 'default pick id follows pickIdStart + index');
  assert.equal(instanced.mesh.instanceMatrix.array[12], 1, 'old matrix copied on growth');
  assert.equal(instanced.mesh.instanceMatrix.array[16 + 12], 4, 'new matrix written at index 1');
  assert.equal(geometry.getAttribute('aTint').array.length, 4, 'attribute array grew with capacity');
  assert.deepEqual(Array.from(geometry.getAttribute('aTint').array.slice(0, 2)), [0.5, 0.25]);

  instanced.add(translation(7, 8, 9));
  assert.equal(instanced.capacity, 4, 'capacity doubled again to 4');
  instanced.add(translation(0, 1, 0));
  instanced.add(translation(0, 2, 0));
  assert.equal(instanced.capacity, 8, 'capacity doubled to hold index 4');
  assert.equal(instanced.count, 5);
  instanced.dispose();
});

test('per-instance attribute writes, pick ids and the frustum toggle work', () => {
  const { FakeMesh } = fakeMeshClass();
  const geometry = fakeGeometry();
  const instanced = createInstanced({
    geometry,
    material: {},
    capacity: 2,
    tier: 'medium',
    InstancedMesh: FakeMesh,
  });
  assert.equal(instanced.mesh.frustumCulled, false, 'frustum culling starts off');
  instanced.setFrustumCulled(true);
  assert.equal(instanced.mesh.frustumCulled, true);
  assert.equal(instanced.frustumCulled, true);
  instanced.setFrustumCulled(false);
  assert.equal(instanced.frustumCulled, false);

  instanced.add(translation(0, 0, 0), {
    attributes: { aFoo: [1, 2, 3] },
    pickId: 'hero',
  });
  const attribute = geometry.getAttribute('aFoo');
  assert.equal(attribute.itemSize, 3);
  const versionBefore = attribute.version;
  instanced.writeAttribute(0, 'aFoo', [4, 5, 6]);
  assert.deepEqual(Array.from(attribute.array).slice(0, 3), [4, 5, 6]);
  assert.ok(attribute.version > versionBefore, 'attribute marks an upload');
  assert.equal(instanced.pickIdAt(0), 'hero');
  assert.throws(() => instanced.writeAttribute(0, 'aFoo', [1, 2]), TypeError);

  instanced.setMatrix(1, translation(1, 1, 1));
  assert.equal(instanced.count, 2);
  instanced.dispose();
});

test('dispose frees the mesh and attributes once, is idempotent and refuses further writes', () => {
  const { FakeMesh, instances } = fakeMeshClass();
  const geometry = fakeGeometry();
  const instanced = createInstanced({
    geometry,
    material: {},
    capacity: 1,
    InstancedMesh: FakeMesh,
  });
  instanced.add(translation(0, 0, 0), { attributes: { aFoo: [1] } });
  instanced.add(translation(1, 0, 0), { attributes: { aFoo: [2] } });
  const live = instanced.mesh;
  instanced.dispose();
  instanced.dispose();
  assert.equal(live.disposed, 1, 'current mesh disposed exactly once');
  assert.equal(instanced.disposed, true);
  assert.equal(geometry.getAttribute('aFoo'), undefined, 'instance attributes removed');
  assert.equal(instanced.count, 0);
  assert.throws(() => instanced.add(translation(0, 0, 0)), /disposed/);
  for (const mesh of instances) assert.ok(mesh.disposed <= 1);
});

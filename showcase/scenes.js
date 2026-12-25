// The showcase route scenes: a hero scene with a PBR hero mesh and a procedural shader
// backdrop, and a lighter project route. The app owns the GLTFLoader; this file only builds
// scenes, cameras and materials and never imports three/addons.

import {
  AmbientLight,
  DirectionalLight,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  RawShaderMaterial,
  Scene,
  TorusGeometry,
  Vector2,
} from 'three';
import { NOISE_GLSL } from '../src/noise.js';

export const ROUTES = ['home', 'work', 'project', 'about'];

const BACKDROP_VERTEX = `precision highp float;
uniform mat4 modelViewMatrix;
uniform mat4 projectionMatrix;
attribute vec3 position;
attribute vec2 uv;
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

function backdropFragment(palette) {
  return `precision highp float;
uniform float uTime;
uniform float uShift;
uniform vec2 uRes;
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  vec2 uv = vUv + vec2(uShift * 0.12, 0.0);
  float n = snoise(vec3(uv * vec2(2.1, 1.4), uTime * 0.07));
  float n2 = snoise(vec3(uv * 4.5 + n * 0.35, uTime * 0.05 + 1.7));
  vec3 deep = vec3(${palette.deep.join(', ')});
  vec3 mid = vec3(${palette.mid.join(', ')});
  vec3 glow = vec3(${palette.glow.join(', ')});
  vec3 color = mix(deep, mid, smoothstep(-0.25, 0.75, n));
  color += glow * smoothstep(0.5, 0.95, n2) * 0.38;
  float vignette = smoothstep(1.05, 0.25, length(vUv - 0.5));
  gl_FragColor = vec4(color * (0.52 + 0.48 * vignette), 1.0);
}`;
}

function makeBackdrop(palette, width = 12, height = 7) {
  const uniforms = {
    uTime: { value: 0 },
    uShift: { value: 0 },
    uRes: { value: new Vector2(width, height) },
  };
  const geometry = new PlaneGeometry(width, height);
  const material = new RawShaderMaterial({
    name: 'showcase-backdrop',
    vertexShader: BACKDROP_VERTEX,
    fragmentShader: backdropFragment(palette),
    uniforms,
    depthWrite: false,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = 'backdrop';
  mesh.position.set(0, 0, -2.4);
  mesh.userData.pickId = 'hero-backdrop';
  return { mesh, geometry, material, uniforms };
}

function addLights(scene) {
  const ambient = new AmbientLight(0x8899cc, 0.65);
  const key = new DirectionalLight(0xffd9a0, 2.2);
  key.position.set(2.4, 3.1, 3.6);
  const rim = new DirectionalLight(0x4cc9f0, 1.5);
  rim.position.set(-3.0, -1.2, -2.0);
  scene.add(ambient, key, rim);
  return { ambient, key, rim };
}

export function createHeroScene() {
  const scene = new Scene();
  scene.name = 'hero';
  const camera = new PerspectiveCamera(42, 1, 0.1, 60);
  camera.position.set(0, 0.18, 4.2);
  camera.lookAt(0, 0, 0);

  const backdrop = makeBackdrop({
    deep: [0.035, 0.055, 0.11],
    mid: [0.24, 0.14, 0.30],
    glow: [0.95, 0.70, 0.36],
  });
  scene.add(backdrop.mesh);

  const modelRoot = new Group();
  modelRoot.name = 'hero-model-root';
  scene.add(modelRoot);
  const lights = addLights(scene);

  const pose = { cameraX: 0, cameraY: 0.18, cameraZ: 4.2, modelYaw: 0, backdropShift: 0 };
  let time = 0;
  let model = null;

  const applyPose = (next = {}) => {
    for (const key of Object.keys(pose)) {
      if (Number.isFinite(Number(next[key]))) pose[key] = Number(next[key]);
    }
    camera.position.set(pose.cameraX, pose.cameraY, pose.cameraZ);
    camera.lookAt(0, 0.02, 0);
    modelRoot.rotation.y = pose.modelYaw;
    backdrop.uniforms.uShift.value = pose.backdropShift;
  };

  return {
    name: 'hero',
    scene,
    camera,
    backdrop,
    backdropMaterial: backdrop.material,
    backdropUniforms: backdrop.uniforms,
    modelRoot,
    lights,
    pose,
    applyPose,
    setModel(gltfScene) {
      if (model) modelRoot.remove(model);
      model = gltfScene;
      model.name = 'hero-body';
      model.traverse((child) => {
        if (!child) return;
        if (child.material) child.userData.pickId = 'hero-body';
      });
      modelRoot.add(model);
      return model;
    },
    get model() {
      return model;
    },
    get time() {
      return time;
    },
    update(dt = 0) {
      const step = Number.isFinite(Number(dt)) ? Number(dt) : 0;
      time += step;
      backdrop.uniforms.uTime.value = time;
      backdrop.uniforms.uShift.value = pose.backdropShift + Math.sin(time * 0.18) * 0.05;
    },
    resize(width, height) {
      camera.aspect = width > 0 && height > 0 ? width / height : 1;
      camera.updateProjectionMatrix();
      backdrop.uniforms.uRes.value.set(width, height);
    },
    dispose() {
      backdrop.geometry.dispose();
      backdrop.material.dispose();
      if (model) {
        model.traverse?.((child) => {
          child.geometry?.dispose?.();
          const materials = Array.isArray(child.material) ? child.material : [child.material];
          for (const material of materials) material?.dispose?.();
        });
      }
    },
  };
}

export function createWorkScene() {
  const scene = new Scene();
  scene.name = 'work';
  const camera = new PerspectiveCamera(40, 1, 0.1, 60);
  camera.position.set(0, 0.25, 4.5);
  camera.lookAt(0, 0, 0);

  const backdrop = makeBackdrop({
    deep: [0.03, 0.06, 0.08],
    mid: [0.10, 0.22, 0.24],
    glow: [0.95, 0.72, 0.36],
  });
  scene.add(backdrop.mesh);

  const colors = [0xe0b45c, 0x4cc9f0, 0xc97b9b];
  const forms = [-1.15, 0, 1.15].map((x, index) => {
    const geometry = new IcosahedronGeometry(0.34, 0);
    const material = new MeshStandardMaterial({
      name: `work-form-${index}`,
      color: colors[index],
      metalness: 0.55,
      roughness: 0.35,
      flatShading: true,
    });
    const mesh = new Mesh(geometry, material);
    mesh.name = `work-form-${index}`;
    mesh.position.set(x, index === 1 ? 0.16 : -0.08, 0);
    mesh.userData.pickId = `work-form-${index}`;
    scene.add(mesh);
    return { mesh, geometry, material, phase: index * 1.7 };
  });
  const lights = addLights(scene);
  let time = 0;

  return {
    name: 'work',
    scene,
    camera,
    backdrop,
    backdropMaterial: backdrop.material,
    backdropUniforms: backdrop.uniforms,
    forms,
    lights,
    update(dt = 0) {
      const step = Number.isFinite(Number(dt)) ? Number(dt) : 0;
      time += step;
      for (const form of forms) {
        form.mesh.rotation.y = time * 0.4 + form.phase;
        form.mesh.position.y = (form.phase === 0 ? -0.08 : 0.16)
          + Math.sin(time * 0.8 + form.phase) * 0.08;
      }
      backdrop.uniforms.uTime.value = time;
    },
    resize(width, height) {
      camera.aspect = width > 0 && height > 0 ? width / height : 1;
      camera.updateProjectionMatrix();
      backdrop.uniforms.uRes.value.set(width, height);
    },
    dispose() {
      backdrop.geometry.dispose();
      backdrop.material.dispose();
      for (const form of forms) {
        form.geometry.dispose();
        form.material.dispose();
      }
    },
  };
}

export function createProjectScene() {
  const scene = new Scene();
  scene.name = 'project';
  const camera = new PerspectiveCamera(40, 1, 0.1, 60);
  camera.position.set(0.6, 0.35, 4.4);
  camera.lookAt(0, 0, 0);

  const backdrop = makeBackdrop({
    deep: [0.025, 0.07, 0.10],
    mid: [0.07, 0.26, 0.30],
    glow: [0.42, 0.82, 0.95],
  });
  scene.add(backdrop.mesh);

  const geometry = new IcosahedronGeometry(1.05, 1);
  const material = new MeshStandardMaterial({
    name: 'project-ice',
    color: 0x9ad9e8,
    metalness: 0.72,
    roughness: 0.28,
    flatShading: true,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = 'project-form';
  mesh.userData.pickId = 'project-form';
  scene.add(mesh);
  const lights = addLights(scene);

  let time = 0;
  return {
    name: 'project',
    scene,
    camera,
    backdrop,
    backdropMaterial: backdrop.material,
    backdropUniforms: backdrop.uniforms,
    mesh,
    lights,
    update(dt = 0) {
      const step = Number.isFinite(Number(dt)) ? Number(dt) : 0;
      time += step;
      mesh.rotation.y = time * 0.24;
      mesh.rotation.x = Math.sin(time * 0.22) * 0.25;
      backdrop.uniforms.uTime.value = time;
    },
    resize(width, height) {
      camera.aspect = width > 0 && height > 0 ? width / height : 1;
      camera.updateProjectionMatrix();
      backdrop.uniforms.uRes.value.set(width, height);
    },
    dispose() {
      backdrop.geometry.dispose();
      backdrop.material.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}

export function createAboutScene() {
  const scene = new Scene();
  scene.name = 'about';
  const camera = new PerspectiveCamera(40, 1, 0.1, 60);
  camera.position.set(0, 0.15, 4.1);
  camera.lookAt(0, 0, 0);

  const backdrop = makeBackdrop({
    deep: [0.04, 0.04, 0.09],
    mid: [0.22, 0.16, 0.30],
    glow: [0.78, 0.64, 0.92],
  });
  scene.add(backdrop.mesh);

  const geometry = new TorusGeometry(0.7, 0.24, 24, 64);
  const material = new MeshStandardMaterial({
    name: 'about-form',
    color: 0xc8b6ff,
    metalness: 0.45,
    roughness: 0.3,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = 'about-form';
  mesh.rotation.x = 0.55;
  mesh.userData.pickId = 'about-form';
  scene.add(mesh);
  const lights = addLights(scene);
  let time = 0;

  return {
    name: 'about',
    scene,
    camera,
    backdrop,
    backdropMaterial: backdrop.material,
    backdropUniforms: backdrop.uniforms,
    mesh,
    lights,
    update(dt = 0) {
      const step = Number.isFinite(Number(dt)) ? Number(dt) : 0;
      time += step;
      mesh.rotation.y = time * 0.32;
      mesh.rotation.z = Math.sin(time * 0.25) * 0.18;
      backdrop.uniforms.uTime.value = time;
    },
    resize(width, height) {
      camera.aspect = width > 0 && height > 0 ? width / height : 1;
      camera.updateProjectionMatrix();
      backdrop.uniforms.uRes.value.set(width, height);
    },
    dispose() {
      backdrop.geometry.dispose();
      backdrop.material.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}

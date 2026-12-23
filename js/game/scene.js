// Look of the world: sky dome with drifting clouds, sun and sky light, soft
// shadows that follow the camera, cloud shadows that sweep over land and sea,
// a cloud layer seen from high up, tone mapping and the sky reflections used
// by terrain, water and models. How much of it runs depends on the graphics
// quality (gfx.js).

import * as THREE from 'three';
import { GFX } from './gfx.js';

export const SKY = {
  zenith: new THREE.Color('#3a72ad'),
  horizon: new THREE.Color('#cbdbe4'),
  ground: new THREE.Color('#8faabb'),
  sunDir: new THREE.Vector3(0.55, 0.62, 0.32).normalize(),
};

// Kept for older callers: real shadows or ground markers under units.
export const QUALITY = {
  get mobile() { return GFX.mobile; },
  get shadows() { return GFX.p.shadows > 0; },
};

const CLOUD_HEIGHT = 210;

// A tiling cloud texture made once at start: soft value-noise in four octaves.
function cloudTexture(size = 256) {
  const rnd = (x, y, s) => {
    const h = Math.sin(((x % s) + s) % s * 127.1 + (((y % s) + s) % s) * 311.7 + s * 17.3) * 43758.5453;
    return h - Math.floor(h);
  };
  const data = new Uint8Array(size * size * 4);
  const octaves = [[8, 0.5], [16, 0.25], [32, 0.15], [64, 0.1]];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0;
      for (const [cells, amp] of octaves) {
        const fx = (x / size) * cells, fy = (y / size) * cells;
        const ix = Math.floor(fx), iy = Math.floor(fy);
        const tx = fx - ix, ty = fy - iy;
        const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
        const a = rnd(ix, iy, cells), b = rnd(ix + 1, iy, cells), c = rnd(ix, iy + 1, cells), d = rnd(ix + 1, iy + 1, cells);
        v += amp * (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy);
      }
      const k = (y * size + x) * 4;
      const byte = Math.max(0, Math.min(255, Math.round(v * 255)));
      data[k] = byte; data[k + 1] = byte; data[k + 2] = byte; data[k + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

// Uniforms shared by every shader that shows clouds or their shadows.
export const ATMOS = {
  uAtmosT: { value: 0 },
  uCloudTex: { value: cloudTexture() },
  uCloudK: { value: 1 },
  uCloudShift: { value: new THREE.Vector2(SKY.sunDir.x / SKY.sunDir.y * CLOUD_HEIGHT, SKY.sunDir.z / SKY.sunDir.y * CLOUD_HEIGHT) },
};

// GLSL: cloud cover at a ground point, and the light left under it.
export const CLOUD_GLSL = `
uniform sampler2D uCloudTex;
uniform float uCloudK;
uniform float uAtmosT;
uniform vec2 uCloudShift;
float cloudCover(vec2 p) {
  vec2 uv = p * 0.0021 + vec2(uAtmosT * 0.0042, uAtmosT * 0.0017);
  float n = texture2D(uCloudTex, uv).r * 0.7 + texture2D(uCloudTex, uv * 2.7 + vec2(0.37, 0.61)).r * 0.3;
  return smoothstep(0.5, 0.7, n);
}
float cloudShade(vec3 w) {
  if (uCloudK <= 0.0) return 1.0;
  return 1.0 - cloudCover(w.xz + uCloudShift * (1.0 - w.y / ${CLOUD_HEIGHT.toFixed(1)})) * 0.4 * uCloudK;
}
`;

// Adds cloud shadows to a built-in lit material (standard or Lambert).
export function withCloudShade(shader, worldVar = 'vCloudW') {
  shader.uniforms.uCloudTex = ATMOS.uCloudTex;
  shader.uniforms.uCloudK = ATMOS.uCloudK;
  shader.uniforms.uAtmosT = ATMOS.uAtmosT;
  shader.uniforms.uCloudShift = ATMOS.uCloudShift;
  if (worldVar === 'vCloudW') {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCloudW;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        { vec4 cw = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            cw = instanceMatrix * cw;
          #endif
          vCloudW = (modelMatrix * cw).xyz; }`);
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vCloudW;');
  }
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${CLOUD_GLSL}`)
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      { float cs = cloudShade(${worldVar}); reflectedLight.directDiffuse *= cs; reflectedLight.directSpecular *= cs; }`);
}

function skyMaterial(sun = 1, clouds = true) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      zenith: { value: SKY.zenith }, horizon: { value: SKY.horizon }, ground: { value: SKY.ground }, sunDir: { value: SKY.sunDir }, sunK: { value: sun },
      uCloudTex: ATMOS.uCloudTex, uAtmosT: ATMOS.uAtmosT, uSkyClouds: { value: clouds ? 1 : 0 }, uCloudK: ATMOS.uCloudK,
    },
    vertexShader: `varying vec3 vDir;
      void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }`,
    fragmentShader: `uniform vec3 zenith; uniform vec3 horizon; uniform vec3 ground; uniform vec3 sunDir; uniform float sunK;
      uniform sampler2D uCloudTex; uniform float uAtmosT; uniform float uSkyClouds; uniform float uCloudK;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = h > 0.0 ? mix(horizon, zenith, pow(smoothstep(0.0, 0.75, h), 0.8)) : mix(horizon, ground, smoothstep(0.0, -0.25, h));
        float s = max(0.0, dot(d, sunDir));
        vec3 glow = vec3(1.0, 0.86, 0.62) * (pow(s, 30.0) * 0.35 + pow(s, 4.0) * 0.08);
        vec3 disc = vec3(1.0, 0.86, 0.62) * pow(s, 600.0) * 6.0 * sunK;
        if (uSkyClouds > 0.5 && uCloudK > 0.0 && h > 0.0) {
          vec2 uv = d.xz / (h + 0.12) * 0.32 + vec2(uAtmosT * 0.0035, uAtmosT * 0.0012);
          float n = texture2D(uCloudTex, uv).r * 0.7 + texture2D(uCloudTex, uv * 2.6 + 0.3).r * 0.3;
          float c = smoothstep(0.46, 0.74, n) * smoothstep(0.0, 0.18, h) * uCloudK;
          float lit = 0.75 + 0.25 * texture2D(uCloudTex, uv + sunDir.xz * 0.02).r + pow(s, 8.0) * 0.6;
          vec3 cloud = mix(vec3(0.68, 0.73, 0.8), vec3(1.04, 1.02, 0.98), clamp(lit - n * 0.35, 0.0, 1.0));
          col = mix(col, cloud, c * 0.9);
          disc *= 1.0 - c;
        }
        col += glow + disc;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

// The cloud layer: seen only from high up, fading as the camera comes down.
function cloudLayerMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: { uCloudTex: ATMOS.uCloudTex, uAtmosT: ATMOS.uAtmosT, uCloudK: ATMOS.uCloudK, uFade: { value: 0 }, sunDir: { value: SKY.sunDir } },
    vertexShader: `varying vec3 vW;
      void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform sampler2D uCloudTex; uniform float uAtmosT; uniform float uCloudK; uniform float uFade; uniform vec3 sunDir; varying vec3 vW;
      void main() {
        vec2 uv = vW.xz * 0.0021 + vec2(uAtmosT * 0.0042, uAtmosT * 0.0017);
        float n = texture2D(uCloudTex, uv).r * 0.7 + texture2D(uCloudTex, uv * 2.7 + vec2(0.37, 0.61)).r * 0.3;
        float c = smoothstep(0.5, 0.72, n);
        float lit = texture2D(uCloudTex, uv - sunDir.xz * 0.012).r;
        vec3 col = mix(vec3(0.72, 0.77, 0.84), vec3(1.08, 1.06, 1.02), clamp(0.55 + (n - lit) * 3.0, 0.0, 1.0));
        float edge = 1.0 - smoothstep(900.0, 1500.0, length(vW.xz - cameraPosition.xz));
        gl_FragColor = vec4(col, c * 0.62 * uFade * uCloudK * edge);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

export function setupScene(renderer, scene) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const sky = new THREE.Mesh(new THREE.SphereGeometry(2600, 48, 24), skyMaterial());
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);
  scene.background = SKY.horizon.clone();
  scene.fog = new THREE.Fog(SKY.horizon.clone(), 760, 2300);

  const layer = new THREE.Mesh(new THREE.PlaneGeometry(3200, 3200).rotateX(-Math.PI / 2), cloudLayerMaterial());
  layer.position.y = CLOUD_HEIGHT;
  layer.renderOrder = 20;
  layer.frustumCulled = false;
  layer.visible = false;
  layer.name = 'clouds';
  scene.add(layer);

  // Sky reflections for terrain, water and models (image-based light).
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMaterial(0, false))); // the sun's glint comes from the light itself
  const env = pmrem.fromScene(envScene, 0.02);
  scene.environment = env.texture;
  scene.environmentIntensity = 0.6;
  pmrem.dispose();

  const hemi = new THREE.HemisphereLight('#d6e6f5', '#665c4a', 1.35);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#ffe8c8', 2.75);
  sun.position.copy(SKY.sunDir).multiplyScalar(400);
  scene.add(sun, sun.target);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.5;
  sun.shadow.camera.near = 20;
  sun.shadow.camera.far = 1100;

  // Graphics quality: shadows on or off and their sharpness, clouds.
  const quality = () => {
    const p = GFX.p;
    const size = p.shadows;
    const want = size > 0;
    const changed = renderer.shadowMap.enabled !== want;
    renderer.shadowMap.enabled = want;
    sun.castShadow = want;
    if (want && sun.shadow.mapSize.x !== size) {
      sun.shadow.mapSize.set(size, size);
      sun.shadow.map?.dispose();
      sun.shadow.map = null;
    }
    ATMOS.uCloudK.value = p.clouds;
    layer.visible = p.cloudLayer;
    return changed;
  };
  quality();

  const target = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  return {
    sun, hemi, sky, layer, quality,
    update(dt, camera) {
      ATMOS.uAtmosT.value += dt;
      sky.position.copy(camera.position);
      // the cloud layer shows from high up only
      if (layer.visible) {
        layer.material.uniforms.uFade.value = THREE.MathUtils.smoothstep(camera.position.y, 290, 420);
        layer.position.x = camera.position.x;
        layer.position.z = camera.position.z;
      }
      // shadows cover the area in view, sized to the camera distance
      camera.getWorldDirection(fwd);
      const t = fwd.y < -0.05 ? camera.position.y / -fwd.y : 300;
      target.copy(camera.position).addScaledVector(fwd, Math.min(t, 900));
      target.y = 0;
      const half = THREE.MathUtils.clamp(camera.position.y * 1.1, 110, 460);
      const snap = (half * 2) / (sun.shadow.mapSize.x || 2048); // move in whole shadow texels to avoid shimmer
      target.x = Math.round(target.x / snap) * snap;
      target.z = Math.round(target.z / snap) * snap;
      sun.target.position.copy(target);
      sun.position.copy(target).addScaledVector(SKY.sunDir, 500);
      if (sun.castShadow) {
        const cam = sun.shadow.camera;
        if (cam.right !== half) {
          cam.left = -half; cam.right = half; cam.top = half; cam.bottom = -half;
          cam.updateProjectionMatrix();
        }
      }
    },
  };
}

// Look of the world: sky dome, sun and sky light, soft shadows that follow
// the camera, tone mapping and the sky reflections used by terrain and water.

import * as THREE from 'three';

export const SKY = {
  zenith: new THREE.Color('#3f78b0'),
  horizon: new THREE.Color('#c9dbe6'),
  ground: new THREE.Color('#8faabb'),
  sunDir: new THREE.Vector3(0.55, 0.62, 0.32).normalize(),
};

export const QUALITY = {
  mobile: matchMedia('(pointer: coarse)').matches,
  get shadows() { return !this.mobile; },
};

function skyMaterial(sun = 1) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      zenith: { value: SKY.zenith }, horizon: { value: SKY.horizon }, ground: { value: SKY.ground }, sunDir: { value: SKY.sunDir }, sunK: { value: sun },
    },
    vertexShader: `varying vec3 vDir;
      void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position.z = gl_Position.w; }`,
    fragmentShader: `uniform vec3 zenith; uniform vec3 horizon; uniform vec3 ground; uniform vec3 sunDir; uniform float sunK; varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col = h > 0.0 ? mix(horizon, zenith, pow(smoothstep(0.0, 0.75, h), 0.8)) : mix(horizon, ground, smoothstep(0.0, -0.25, h));
        float s = max(0.0, dot(d, sunDir));
        col += vec3(1.0, 0.86, 0.62) * (pow(s, 600.0) * 6.0 * sunK + pow(s, 30.0) * 0.35 + pow(s, 4.0) * 0.08);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

export function setupScene(renderer, scene) {
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  if (QUALITY.shadows) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
  }

  const sky = new THREE.Mesh(new THREE.SphereGeometry(2600, 32, 16), skyMaterial());
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);
  scene.background = SKY.horizon.clone();
  scene.fog = new THREE.Fog(SKY.horizon.clone(), 760, 2300);

  // Sky reflections for terrain and water (image-based light).
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), skyMaterial(0))); // the sun's glint comes from the light itself
  const env = pmrem.fromScene(envScene, 0.02);
  scene.environment = env.texture;
  scene.environmentIntensity = 0.55;
  pmrem.dispose();

  const hemi = new THREE.HemisphereLight('#dceaf6', '#6a604e', 1.6);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff0d6', 2.3);
  sun.position.copy(SKY.sunDir).multiplyScalar(400);
  scene.add(sun, sun.target);
  if (QUALITY.shadows) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.5;
    const cam = sun.shadow.camera;
    cam.near = 20; cam.far = 1100;
  }

  const target = new THREE.Vector3();
  const fwd = new THREE.Vector3();
  return {
    sun, hemi, sky,
    update(dt, camera) {
      sky.position.copy(camera.position);
      // shadows cover the area in view, sized to the camera distance
      camera.getWorldDirection(fwd);
      const t = fwd.y < -0.05 ? camera.position.y / -fwd.y : 300;
      target.copy(camera.position).addScaledVector(fwd, Math.min(t, 900));
      target.y = 0;
      const half = THREE.MathUtils.clamp(camera.position.y * 1.1, 110, 460);
      const snap = (half * 2) / 2048; // move in whole shadow texels to avoid shimmer
      target.x = Math.round(target.x / snap) * snap;
      target.z = Math.round(target.z / snap) * snap;
      sun.target.position.copy(target);
      sun.position.copy(target).addScaledVector(SKY.sunDir, 500);
      if (QUALITY.shadows) {
        const cam = sun.shadow.camera;
        if (cam.right !== half) {
          cam.left = -half; cam.right = half; cam.top = half; cam.bottom = -half;
          cam.updateProjectionMatrix();
        }
      }
    },
  };
}

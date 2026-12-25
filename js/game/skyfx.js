// Rain and snow around the camera. The drops live in a box that moves with
// the view and wraps around, so a few thousand of them fill any battlefield.

import * as THREE from 'three';
import { GFX } from './gfx.js';
import { ATMOS } from './scene.js';

const COUNT = { low: 900, medium: 2600, high: 4200, ultra: 6000 };

export class SkyFx {
  constructor(scene, weather) {
    this.scene = scene;
    this.weather = weather;
    this.rain = 0; this.snow = 0; this.fall = new THREE.Vector3(); this.shift = new THREE.Vector3();
    const n = COUNT.ultra, seed = new Float32Array(n * 4);
    for (let i = 0; i < n * 4; i++) seed[i] = Math.random();
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 4));
    g.instanceCount = 0;
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uShift: { value: this.shift }, uVel: { value: this.fall }, uBox: { value: 80 }, uSnowy: { value: 0 }, uK: { value: 0 }, uT: ATMOS.uAtmosT, uFlash: ATMOS.uFlash },
      vertexShader: `attribute vec4 seed; uniform vec3 uShift; uniform vec3 uVel; uniform float uBox; uniform float uSnowy; uniform float uK; uniform float uT; varying vec2 vP; varying float vA;
        void main() {
          vec3 size = vec3(uBox, uBox * 0.7, uBox);
          vec3 p = fract(seed.xyz + (uShift * (0.85 + 0.3 * seed.w) - cameraPosition) / size) * size - size * 0.5 + cameraPosition;
          p.xz += uSnowy * vec2(sin(uT * (0.7 + seed.w) + seed.x * 40.0), cos(uT * (0.6 + seed.y) + seed.z * 40.0)) * uBox * 0.012;
          vec4 a = viewMatrix * vec4(p, 1.0);
          float w = max(-a.z, 1.0);
          if (uSnowy > 0.5) a.xy += vec2(position.x, position.y * 2.0 - 1.0) * (uBox * 0.0016 * (0.6 + seed.w) + w * 0.0009);
          else {
            vec3 d = (viewMatrix * vec4(uVel, 0.0)).xyz * 0.011 * (uBox / 80.0);
            vec2 nrm = normalize(vec2(-d.y, d.x) + 1e-5);
            a.xyz -= d * position.y;
            a.xy += nrm * position.x * (0.012 * uBox / 80.0 + w * 0.0005);
          }
          vP = vec2(position.x, position.y);
          vA = uK * smoothstep(uBox * 0.5, uBox * 0.3, w) * smoothstep(2.0, uBox * 0.09, w) * (0.5 + 0.5 * seed.w);
          gl_Position = projectionMatrix * a;
        }`,
      fragmentShader: `uniform float uSnowy; uniform float uFlash; varying vec2 vP; varying float vA;
        void main() {
          float a = uSnowy > 0.5 ? smoothstep(1.0, 0.35, length(vec2(vP.x, vP.y * 2.0 - 1.0))) * 0.95 : (1.0 - abs(vP.x)) * smoothstep(1.0, 0.1, vP.y) * 0.6;
          gl_FragColor = vec4(mix(vec3(0.72, 0.8, 0.88), vec3(0.97), uSnowy) * (1.0 + uFlash), clamp(a * vA, 0.0, 1.0));
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 25;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  update(dt, camera) {
    const w = this.weather, k = w.on ? w.k : 0;
    const rain = w.kind === 'rain' ? 0.65 * k : w.kind === 'storm' ? k : 0, snow = w.kind === 'snow' ? 0.6 * k : w.kind === 'blizzard' ? k : 0;
    this.rain = rain; this.snow = snow;
    const u = this.mesh.material.uniforms, on = Math.max(rain, snow);
    this.mesh.visible = on > 0.02;
    if (!this.mesh.visible) return;
    const snowy = snow > rain, wild = w.kind === 'storm' || w.kind === 'blizzard';
    const box = THREE.MathUtils.clamp(camera.position.y * 0.75, 46, 200);
    u.uBox.value = box; u.uSnowy.value = snowy ? 1 : 0; u.uK.value = Math.min(1, on * 1.6);
    if (snowy) this.fall.set(wild ? 34 : 4, wild ? -13 : -6.5, wild ? 9 : 2); else this.fall.set(wild ? 26 : 7, -95, wild ? 9 : 3);
    this.shift.addScaledVector(this.fall, dt * box / 80);
    this.mesh.geometry.instanceCount = Math.round(COUNT[GFX.level] * Math.min(1, 0.25 + on * 0.75));
  }

  dispose() { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}

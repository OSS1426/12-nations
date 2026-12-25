// Visual effects: explosions on the ground, on water and in the air, muzzle
// flashes, tracers, launch clouds, exhaust trails, fires, wrecks, splashes
// and the nuclear blast. Smoke, fire and debris are batched (particles.js),
// so hundreds of particles cost three draw calls.

import * as THREE from 'three';
import { Particles, Chunks, LIGHTS } from './particles.js';
import { ATMOS } from './scene.js';
import { makeRubble } from './models.js';

const domeGeo = new THREE.SphereGeometry(1, 36, 14, 0, Math.PI * 2, 0, Math.PI / 2);
const quadGeo = new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2);
const discGeo = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
const rockGeo = new THREE.DodecahedronGeometry(1, 0);
const rockMat = new THREE.MeshLambertMaterial({ color: '#5f564c' });

function glowTexture(inner, outer) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, inner);
  grd.addColorStop(0.7, outer);
  grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}


// Burnt ground: a dark, ragged star with ash around it.
function scorchTexture() {
  const S = 128, d = new Uint8Array(S * S * 4);
  const rays = Array.from({ length: 40 }, () => 0.55 + Math.random() * 0.45);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = (x / S) * 2 - 1, v = (y / S) * 2 - 1, r = Math.hypot(u, v);
    const a = ((Math.atan2(v, u) / 6.2832 + 1) % 1) * 40, i = Math.floor(a), f = a - i;
    const reach = rays[i % 40] * (1 - f) + rays[(i + 1) % 40] * f;
    const k = Math.max(0, 1 - r / reach), n = 0.8 + Math.random() * 0.2, o = (y * S + x) * 4;
    const ash = Math.max(0, 1 - Math.abs(r - 0.42) * 5) * 46;
    d[o] = 24 + ash; d[o + 1] = 20 + ash * 0.9; d[o + 2] = 17 + ash * 0.8;
    d[o + 3] = Math.min(1, k * 2.1) * n * 225;
  }
  const t = new THREE.DataTexture(d, S, S, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

// It darkens the ground instead of covering it, so a crater keeps its shape.
const scorchMaterial = () => new THREE.ShaderMaterial({
  uniforms: { map: { value: SCORCH }, k: { value: 0.9 } },
  vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: 'uniform sampler2D map; uniform float k; varying vec2 vUv; void main() { vec4 c = texture2D(map, vUv); gl_FragColor = vec4(mix(vec3(1.0), vec3(0.2, 0.18, 0.17) + c.rgb * 1.3, c.a * k), 1.0); }',
  transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
  blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendEquation: THREE.AddEquation,
});

// A pressure wave seen from above: sharp in front, fading behind.
function ringTexture(front, back) {
  const S = 256, c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  grd.addColorStop(0, 'rgba(255,255,255,0)');
  grd.addColorStop(back, 'rgba(255,255,255,0)');
  grd.addColorStop(front, 'rgba(255,255,255,1)');
  grd.addColorStop(Math.min(0.995, front + 0.045), 'rgba(255,255,255,0.25)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, S, S);
  return new THREE.CanvasTexture(c);
}

// A thin glowing shell: bright at its rim (a blast wave) or in its middle.
const shell = (color, rim) => new THREE.ShaderMaterial({
  uniforms: { color: { value: new THREE.Color(color) }, opacity: { value: 0 }, rim: { value: rim ? 1 : 0 } },
  transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  vertexShader: `varying float vN; varying float vY;
    void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz))); vY = position.y; gl_Position = projectionMatrix * mv; }`,
  fragmentShader: `uniform vec3 color; uniform float opacity; uniform float rim; varying float vN; varying float vY;
    void main() {
      float a = mix(smoothstep(0.0, 0.9, vN), pow(clamp(1.0 - vN, 0.0, 1.0), 3.0), rim) * smoothstep(0.0, 0.12, vY);
      gl_FragColor = vec4(color, a * opacity);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

// A ribbon that always faces the camera and never gets thinner than a pixel or two.
const boltMaterial = () => new THREE.ShaderMaterial({
  uniforms: { k: { value: 1 } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  vertexShader: `attribute vec3 along; attribute float side; varying float vS;
    void main() {
      vec4 mv = viewMatrix * vec4(position, 1.0);
      vec3 d = (viewMatrix * vec4(along, 0.0)).xyz;
      vec2 n = normalize(vec2(-d.y, d.x) + 1e-5);
      vS = sign(side);
      mv.xy += n * side * max(0.9, -mv.z * 0.0045);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `uniform float k; varying float vS;
    void main() { float a = 1.0 - abs(vS); gl_FragColor = vec4((vec3(0.45, 0.6, 1.0) * a + vec3(1.6) * smoothstep(0.55, 0.9, a)) * k * 1.15, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

let SCORCH = null, RADGLOW = null, RING = null, FOAM = null;
// Effects defined in other files (superfx.js): name => (effects, ...args).
export const ACTS = {};

const rnd = (a, b) => a + Math.random() * (b - a);
const FLAME = [[1, 0.72, 0.28], [0.95, 0.24, 0.04]];
const SPARK = [[1, 0.86, 0.5], [1, 0.36, 0.08]];
const LIGHT = [0.8, 0.79, 0.77], MID = [0.62, 0.61, 0.59];
const FOAMC = [0.8, 0.86, 0.9];
const _v = new THREE.Vector3(), _c = new THREE.Color();

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.items = [];
    this.extra = []; // { t, life, update(t), dispose() }
    this.trails = [];
    this.smoke = new Particles(scene, 5600, false);
    this.fire = new Particles(scene, 3400, true);
    this.chunks = new Chunks(scene);
    this.scorches = [];
    this.burners = []; // lasting fires: { x, y, z, size, t, life, acc }
    this.wrecks = []; // sinking ships, burning hulks, falling aircraft, fallen buildings
    this.emitters = []; // nuclear cloud, radiation and launch pad smoke
    this.rubbles = [];
    this.later = []; // { t, fn }: things to do a moment from now
    // hooks set by the match and the app
    this.modelFor = null; // (defId, owner) => Object3D
    this.onShake = null; // (x, z, strength, seconds) => camera shake
    this.onShock = null; // (x, z, radius, strength) => rattle aircraft
    this.onCrater = null; // (x, z, radius) => dig the terrain
    this.onFlash = null; // (strength) => screen flash
    this.record = null; // host: (name, args) => void
    this.onFx = null; // sound: (name, x, y, z, size, kind) => void
    this.soilAt = null; // (x, z) => [r, g, b] of the dust there
    this.quality = 1;
  }

  // The match tells how high the ground is.
  set heightAt(fn) { this._h = fn; this.smoke.heightAt = this.fire.heightAt = fn; }
  get heightAt() { return this._h; }

  _fx(name, x, y, z, size, kind) { this.onFx?.(name, x, y, z, size, kind); }
  _ground(x, z) { return this.heightAt ? this.heightAt(x, z) : 0; }
  _wet(x, z) { return this.depthAt ? this.depthAt(x, z) < 0 : false; }

  // Bright sparks and tracers of shrapnel flying off in all directions.
  _sparks(x, y, z, n, speed, up = 0.6, life = 1) {
    const floor = this._ground(x, z) + 0.1;
    for (let i = 0; i < n * this.quality; i++) {
      const a = Math.random() * 6.28, s = speed * rnd(0.4, 1.25), v = rnd(up - 0.6, up + 0.6);
      this.fire.add({ x, y, z, vx: Math.cos(a) * s, vy: v * s, vz: Math.sin(a) * s, life: rnd(0.35, 1) * life, s0: rnd(0.14, 0.3), s1: 0.06, c0: SPARK[0], c1: SPARK[1], grav: 22, drag: 0.7, streak: 0.05, floor, fin: 0 });
    }
  }

  // The size runs from 1.5 (a shell) to 12 (a ballistic warhead). What it
  // looks like depends on where it goes off: earth thrown up on land, a ball
  // of fire and black smoke in the air.
  explosion(x, y, z, size = 3, color = '#ffb347') {
    this.record?.('explosion', [x, y, z, size, color]);
    this._fx('explosion', x, y, z, size);
    const q = this.quality;
    const gy = this._ground(x, z);
    const wet = this._wet(x, z);
    const high = y - gy > 5 + size * 0.5;
    const soil = this.soilAt?.(x, z) || [0.42, 0.36, 0.28];
    LIGHTS.flash(x, y + size * 0.8, z, size * 9, 1.6, 0.35 + size * 0.05);
    // white-hot flash
    const fc = _c.set(color);
    this.fire.add({ x, y: y + size * 0.2, z, life: 0.09 + size * 0.01, s0: size * 3, s1: size * 4, c0: [1, fc.g * 0.9 + 0.1, fc.b], soft: true, a: 1, fin: 0 });
    this.fire.add({ x, y: y + size * 0.2, z, life: 0.45 + size * 0.05, s0: size * 6, s1: size * 4, c0: [0.75, 0.4, 0.14], c1: [0.5, 0.14, 0.03], soft: true, a: 0.32, fin: 0 });
    // the fireball: billows that glow from inside and cool to black smoke
    const nBall = Math.min(26, 6 + size * 1.7) * q;
    for (let i = 0; i < nBall; i++) {
      const a = Math.random() * 6.28, e = high ? rnd(-1, 1) : rnd(0, 1), sp = size * rnd(1.6, 4.2), c = Math.sqrt(1 - e * e);
      const sh = rnd(0.07, 0.15);
      this.smoke.add({ x: x + Math.cos(a) * size * 0.15, y: y + size * 0.2, z: z + Math.sin(a) * size * 0.15, vx: Math.cos(a) * c * sp, vy: e * sp * 1.05 + size * 0.5, vz: Math.sin(a) * c * sp, life: rnd(1.1, 2) + size * 0.13, s0: size * rnd(0.5, 0.9), s1: size * rnd(1.7, 2.7), c0: [sh, sh * 0.95, sh * 0.9], c1: [sh + 0.16, sh + 0.15, sh + 0.14], a: 0.95, heat: rnd(0.75, 1), cool: rnd(0.5, 0.95) + size * 0.07, drag: 3.4, fin: 0 });
    }
    for (let i = 0; i < Math.min(12, 3 + size) * q; i++) {
      const a = Math.random() * 6.28, sp = size * rnd(0.8, 2.4);
      this.fire.add({ x, y: y + size * 0.15, z, vx: Math.cos(a) * sp, vy: rnd(0.2, 1.2) * sp, vz: Math.sin(a) * sp, life: rnd(0.25, 0.6), s0: size * rnd(0.6, 1), s1: size * rnd(1.3, 2.1), c0: FLAME[0], c1: FLAME[1], a: 0.5, drag: 3, fin: 0 });
    }
    this._sparks(x, y + size * 0.2, z, Math.min(34, 7 + size * 2.4), 6 + size * 2.6, high ? 0.1 : 0.75, 0.7 + size * 0.06);
    // smoke that hangs over the spot
    for (let i = 0; i < Math.min(14, 2 + size * 1.1) * q; i++) {
      const a = Math.random() * 6.28, d = Math.random() * size * 0.7, sh = rnd(0.13, 0.26);
      this.smoke.add({ x: x + Math.cos(a) * d, y: y + rnd(0.2, 0.9) * size, z: z + Math.sin(a) * d, vx: Math.cos(a) * size * 0.2, vy: high ? rnd(-0.4, 1) : rnd(1.4, 3.4) + size * 0.22, vz: Math.sin(a) * size * 0.2, life: rnd(3, 5.4) + size * 0.2, s0: size * rnd(0.8, 1.2), s1: size * rnd(2.6, 4), c0: [sh, sh * 0.96, sh * 0.92], c1: [sh + 0.22, sh + 0.21, sh + 0.2], a: 0.62, heat: 0.35, cool: 0.7 + size * 0.06, drag: 0.7, fin: 0.12 });
    }
    if (high) return;
    if (wet) { this._column(x, z, size * 0.8); this.match?.swell.ring(x, z, size * 0.8); return; }
    // earth thrown up in a fan, a skirt of dust along the ground, chunks
    for (let i = 0; i < Math.min(18, 5 + size * 1.6) * q; i++) {
      const a = Math.random() * 6.28, up = (5.5 + size * 1.5) * rnd(0.6, 1.25), sp = up * rnd(0.1, 0.42), k = rnd(0.55, 0.95);
      this.smoke.add({ x, y: gy + 0.3, z, vx: Math.cos(a) * sp, vy: up, vz: Math.sin(a) * sp, life: rnd(0.9, 1.6) + size * 0.06, s0: size * 0.28, s1: size * rnd(0.9, 1.6), c0: [soil[0] * k, soil[1] * k, soil[2] * k], c1: soil, a: 0.85, grav: 13, drag: 0.55, fin: 0, wind: 0.3 });
    }
    for (let i = 0; i < Math.min(30, 9 + size * 1.7) * q; i++) {
      const a = (i / 12) * 6.28 + Math.random(), sp = size * rnd(2.6, 4.4);
      this.smoke.add({ x: x + Math.cos(a) * size * 0.3, y: gy + 0.4, z: z + Math.sin(a) * size * 0.3, vx: Math.cos(a) * sp, vy: rnd(0.1, 0.9), vz: Math.sin(a) * sp, life: rnd(1.3, 2.6) + size * 0.1, s0: size * 0.35, s1: size * rnd(1.1, 1.9), c0: soil, c1: [soil[0] * 1.15, soil[1] * 1.15, soil[2] * 1.15], a: 0.42, drag: 2.8, fin: 0 });
    }
    if (size >= 2) {
      const n = Math.min(16, size * 1.5) * q;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.28, sp = rnd(3, 8) + size * 0.7, k = rnd(0.5, 1);
        this.chunks.add(x, gy + 0.6, z, Math.cos(a) * sp, rnd(7, 13) + size * 0.7, Math.sin(a) * sp, rnd(0.18, 0.4) + size * 0.03, new THREE.Color(soil[0] * 0.55 * k, soil[1] * 0.5 * k, soil[2] * 0.45 * k), size > 3 && i % 4 === 0);
      }
    }
    if (size > 5) this._ring(x, gy + 0.6, z, size * 3.4, 0.55, '#fff0d8', 0.42);
    if (size >= 2) this.scorch(x, z, size * (size > 4 ? 1.5 : 1.15));
  }

  // A ring that spreads over the ground or the water.
  _ring(x, y, z, size, life, color, alpha, foam = false, delay = 0) {
    RING ||= ringTexture(0.93, 0.55);
    FOAM ||= ringTexture(0.86, 0.6);
    const ring = new THREE.Mesh(quadGeo, new THREE.MeshBasicMaterial({ map: foam ? FOAM : RING, color, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: foam ? THREE.NormalBlending : THREE.AdditiveBlending }));
    ring.position.set(x, y, z);
    ring.renderOrder = 2;
    ring.visible = false;
    this.scene.add(ring);
    this.items.push({ obj: ring, t: -delay, life, kind: 'ring', size, alpha });
  }

  // Burnt ground: the mark of a shell stays for a minute, that of a big
  // warhead for five.
  scorch(x, z, r) {
    SCORCH ||= scorchTexture();
    if (this._wet(x, z)) return;
    if (this.scorches.length > (this.quality < 0.8 ? 50 : 90)) { const old = this.scorches.splice(this.scorches.reduce((b, q, i, l) => (q.life - q.t < l[b].life - l[b].t ? i : b), 0), 1)[0]; this.scene.remove(old.obj); old.obj.material.dispose(); old.obj.geometry.dispose(); }
    // a small sheet that follows the ground
    const n = Math.max(3, Math.min(20, Math.ceil(r * 0.9))), geo = new THREE.PlaneGeometry(2, 2, n, n).rotateX(-Math.PI / 2);
    const p = geo.attributes.position, R = r * 1.25, a = Math.random() * 6.28, c = Math.cos(a) * R, s = Math.sin(a) * R, gy = this._ground(x, z);
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i), v = p.getZ(i), px = u * c - v * s, pz = u * s + v * c;
      p.setXYZ(i, px, this._ground(x + px, z + pz) - gy, pz);
    }
    const m = new THREE.Mesh(geo, scorchMaterial());
    m.position.set(x, gy + 0.08, z);
    m.renderOrder = 1;
    m.userData.ground = true;
    this.scene.add(m);
    this.scorches.push({ obj: m, t: 0, life: Math.min(300, 40 + r * 17) });
  }

  // Nuclear blast: flash, rising fireball, mushroom cloud with a rolling cap,
  // condensation ring, ground shockwave and dust surge, burning debris,
  // earthquake, a crater with rubble, and a radiation zone for 10 seconds.
  nuke(x, y, z, radius) {
    this.record?.('nuke', [x, y, z, radius]);
    this._nuke(x, y, z, radius, 1);
  }

  // Hydrogen bomb: the nuclear blast at twice the size, then wave after
  // wave of shockwaves, secondary flashes and a longer radiation zone.
  hbomb(x, y, z, radius) {
    this.record?.('hbomb', [x, y, z, radius]);
    this._nuke(x, y, z, radius, 2);
    const g = Math.max(0, y);
    const waves = [[0.7, '#ffe9b8', 4.6], [1.5, '#ffd0a0', 5.4], [2.4, '#f3e6d0', 6.2], [3.4, '#d8f0ff', 7]];
    for (const [delay, col, mul] of waves) {
      this._ring(x, g + 1, z, radius * mul * 0.6, 3.2, col, 0.85, false, delay);
      const dome = new THREE.Mesh(domeGeo, shell(col, true));
      dome.position.set(x, g, z);
      this.scene.add(dome);
      this.items.push({ obj: dome, t: -delay, life: 1.6, kind: 'shockdome', size: radius * mul * 0.4 });
      this.later.push({ t: delay, fn: () => { this.onShock?.(x, z, radius * mul * 0.55, 0.8); this.onShake?.(x, z, 0.8, 1.5); this.onFlash?.(0.45); this._fx('explosion', x, g, z, 12); } });
    }
    // a second fireball flash and a ring of fires further out
    this.later.push({ t: 0.35, fn: () => this._glare(x, g + radius * 0.35, z, radius * 1.4) });
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * 6.28 + Math.random() * 0.4, r = radius * rnd(0.9, 1.4);
      const fx = x + Math.cos(a) * r, fz = z + Math.sin(a) * r;
      this._burn(fx, (this.heightAt ? this.heightAt(fx, fz) : 0) + 0.5, fz, rnd(2.5, 4.5), 16);
    }
  }

  // Gas bubbling up through the sea (a field nobody has drilled yet).
  bubbles(x, z) {
    for (let i = 0; i < 3; i++) {
      const a = Math.random() * 6.28, r = Math.random() * 5;
      this.smoke.add({ x: x + Math.cos(a) * r, y: 0.15, z: z + Math.sin(a) * r, vy: rnd(0.3, 0.9), life: rnd(0.8, 1.6), s0: rnd(0.4, 0.8), s1: rnd(1, 1.8), c0: [0.88, 0.97, 1], a: 0.85, drag: 0.4, wind: 0 });
    }
  }

  _nuke(x, y, z, radius, k = 1) {
    this._fx('nuke', x, y, z, radius);
    const q = this.quality;
    const g = Math.max(0, y);
    const ground = this.soilAt?.(x, z) || [0.5, 0.44, 0.36];
    const soil = [ground[0] * 0.4 + 0.27, ground[1] * 0.4 + 0.225, ground[2] * 0.4 + 0.18];
    this.onFlash?.(1);
    this.onShake?.(x, z, 1, 4 * k);
    this.onShock?.(x, z, radius * 3.2, 1);
    LIGHTS.flash(x, g + radius * 0.7, z, radius * 5, 2.4, 3.2, '#ffc27a');
    // blinding flash, then a ball of fire that rises and darkens into the cap
    this._glare(x, g + radius * 0.25, z, radius * 1.2);
    for (let i = 0; i < 70 * q; i++) {
      const a = Math.random() * 6.28, e = rnd(-0.2, 1), c = Math.sqrt(Math.max(0, 1 - e * e)), sp = radius * rnd(0.5, 1.15);
      this.smoke.add({ x, y: g + radius * 0.15, z, vx: Math.cos(a) * c * sp, vy: e * sp + radius * 0.5, vz: Math.sin(a) * c * sp, life: rnd(2.4, 4), s0: radius * 0.16, s1: radius * rnd(0.4, 0.6), c0: [0.4, 0.3, 0.22], c1: [0.5, 0.44, 0.38], a: 0.9, heat: 0.98, cool: rnd(1.6, 2.8), drag: 1.7, fin: 0, wind: 0 });
    }
    // condensation (Wilson) rings: thin white cloud that snaps outwards
    for (const [h, r0, delay] of [[0.75, 0.5, 0.5], [1.15, 0.36, 1]]) this.later.push({ t: delay, fn: () => {
      for (let i = 0; i < 46 * q; i++) { const a = (i / (46 * q)) * 6.28 + rnd(-0.05, 0.05), sp = radius * rnd(0.72, 0.85); this.smoke.add({ x: x + Math.cos(a) * radius * r0, y: g + radius * h + rnd(-0.6, 0.6), z: z + Math.sin(a) * radius * r0, vx: Math.cos(a) * sp, vy: rnd(1, 2), vz: Math.sin(a) * sp, life: rnd(1.6, 2.8), s0: radius * 0.05, s1: radius * 0.22, c0: LIGHT, a: 0.5, drag: 1.2, fin: 0.1, wind: 0 }); }
    } });
    // ground shockwave rings
    this._ring(x, g + 0.8, z, radius * 4.4, 2.4, '#fff5d6', 0.9);
    this._ring(x, g + 0.9, z, radius * 3.3, 3.2, '#d9c7a8', 0.7, false, 0.25);
    // base surge: dust racing out along the ground
    for (let i = 0; i < 170 * q; i++) {
      const a = Math.random() * 6.28, sp = rnd(25, 80), s = rnd(0.8, 1.15);
      this.smoke.add({ x: x + Math.cos(a) * radius * 0.2, y: g + rnd(0.5, 4), z: z + Math.sin(a) * radius * 0.2, vx: Math.cos(a) * sp, vy: rnd(0, 3.4), vz: Math.sin(a) * sp, life: rnd(5, 9.5), s0: radius * 0.16, s1: radius * rnd(0.5, 0.85), c0: [soil[0] * s, soil[1] * s, soil[2] * s], c1: [0.5 * s, 0.47 * s, 0.43 * s], a: 0.62, heat: Math.random() < 0.4 ? 0.7 : 0, drag: 0.85, fin: 0.01, wind: 0.2 });
    }
    this._sparks(x, g + radius * 0.2, z, 60, radius * 1.4, 0.8, 2.2);
    for (let i = 0; i < 40 * q; i++) { const a = Math.random() * 6.28, sp = rnd(14, 34); this.chunks.add(x + Math.cos(a) * 3, g + 1, z + Math.sin(a) * 3, Math.cos(a) * sp, rnd(14, 32), Math.sin(a) * sp, rnd(0.5, 1.3), new THREE.Color(0.2, 0.17, 0.14), i % 2 === 0); }
    // the mushroom cloud: a particle source that feeds the stem and the rolling cap
    this.emitters.push({ kind: 'mushroom', x, z, g, radius, soil, t: 0, life: 7.5, acc: 0 });
    // burning debris and fires across the blast zone
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * 6.28, r = rnd(0.25, 0.9) * radius;
      const fx = x + Math.cos(a) * r, fz = z + Math.sin(a) * r;
      if (!this._wet(fx, fz)) this._burn(fx, this._ground(fx, fz) + 0.5, fz, rnd(2, 4), 10);
    }
    this.scorch(x, z, radius * 1.6);
    // crater and rubble, then the lingering radiation
    this.onCrater?.(x, z, radius * 0.45);
    if (!this._wet(x, z)) this._rubble(x, z, radius * 0.45, 90 * k);
    else ACTS.seablast(this, x, z, radius * 0.55, 12);
    this._radiation(x, z, radius * 1.3, 10 * k);
  }

  // Light too bright to look at.
  _glare(x, y, z, r) {
    this.fire.add({ x, y, z, life: 1.3, s0: r * 3.4, s1: r * 5, c0: [1, 0.97, 0.88], c1: [1, 0.75, 0.42], soft: true, a: 1, fin: 0 });
    this.fire.add({ x, y, z, life: 0.7, s0: r * 2, s1: r * 3.4, c0: [1, 1, 0.96], soft: true, a: 1, fin: 0 });
    this.fire.add({ x, y, z, life: 2.8, s0: r * 6, s1: r * 3, c0: [1, 0.7, 0.4], c1: [0.6, 0.16, 0.03], soft: true, a: 0.7, fin: 0 });
  }

  // Part of a mountain comes down: rock tumbling and rolling dust.
  // One of the effects in ACTS.
  act(name, ...a) {
    this.record?.(name, a);
    ACTS[name](this, ...a);
  }
  // A super weapon was launched (supers.js).
  super(...a) {
    this.record?.('super', a);
    this.onSuper?.(...a);
  }

  // A tsunami starts (tsunami.js draws the wave).
  tsunami(x, z, E, t0, by) {
    this.record?.('tsunami', [x, z, E, t0, by]);
    for (let i = 0; i < 5; i++) this.later.push({ t: i * 0.12, fn: () => { this._column(x + rnd(-14, 14), z + rnd(-14, 14), 6 + E * 0.35); } });
    this.onShake?.(x, z, 0.6, 1.2);
    this.onTsunami?.(x, z, E, t0, by);
  }
  // Spray thrown up where a wave breaks.
  surf(x, y, z, size) {
    for (let i = 0; i < 3; i++) {
      const k = rnd(0.9, 1.1);
      this.smoke.add({ x: x + rnd(-3, 3), y: y + rnd(0, 0.8), z: z + rnd(-3, 3), vx: rnd(-3, 3), vy: rnd(3, 5 + size), vz: rnd(-3, 3), life: rnd(0.9, 1.9), s0: rnd(1.2, 2.2), s1: rnd(4, 6.5), c0: [0.86 * k, 0.92 * k, 0.95 * k], c1: FOAMC, a: 0.55, grav: 9, drag: 0.5, fin: 0.05, wind: 0.5 });
    }
  }

  // Lightning from the clouds to (x, y, z), with side branches.
  bolt(x, y, z, top = 200) {
    this.record?.('bolt', [x, y, z]);
    this._fx('thunder', x, y, z, 1);
    const pos = [], along = [], side = [], idx = [];
    const branch = (ax, ay, az, bx, by, bz, w, depth) => {
      const n = Math.max(4, Math.round(Math.hypot(bx - ax, by - ay, bz - az) / 9));
      let px = ax, py = ay, pz = az;
      for (let i = 1; i <= n; i++) {
        const k = i / n, j = i === n ? 0 : 7 * (1 - depth * 0.3);
        const qx = ax + (bx - ax) * k + rnd(-j, j), qy = ay + (by - ay) * k + rnd(-2, 2) * (i < n), qz = az + (bz - az) * k + rnd(-j, j), o = pos.length / 3;
        for (const [vx, vy, vz] of [[px, py, pz], [qx, qy, qz]]) for (const sd of [-1, 1]) { pos.push(vx, vy, vz); along.push(qx - px, qy - py, qz - pz); side.push(sd * w); }
        idx.push(o, o + 1, o + 2, o + 2, o + 1, o + 3);
        if (depth < 2 && i > 1 && i < n - 1 && Math.random() < 0.2) branch(qx, qy, qz, qx + rnd(-45, 45), qy - rnd(20, 60), qz + rnd(-45, 45), w * 0.5, depth + 1);
        px = qx; py = qy; pz = qz;
      }
    };
    branch(x + rnd(-40, 40), top, z + rnd(-40, 40), x, y, z, 1, 0);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('along', new THREE.Float32BufferAttribute(along, 3));
    g.setAttribute('side', new THREE.Float32BufferAttribute(side, 1));
    g.setIndex(idx);
    const o = new THREE.Mesh(g, boltMaterial());
    o.frustumCulled = false; o.renderOrder = 30;
    this.scene.add(o);
    this.items.push({ obj: o, kind: 'bolt', t: 0, life: 0.42 });
    // one bolt lights up the land; in a row of bolts each adds only a little
    const now = performance.now(), k = Math.max(0.12, Math.min(1, (now - (this.lastBolt || 0)) / 4000));
    this.lastBolt = now;
    ATMOS.uFlash.value = Math.max(ATMOS.uFlash.value, k);
    if (k > 0.13) LIGHTS.flash(x, y + 6, z, 60, 0.3 + 0.5 * k, 0.3, '#bcd0ff');
    for (let i = 0; i < 14 * this.quality; i++) this.fire.add({ x, y: y + 0.6, z, vx: rnd(-16, 16), vy: rnd(5, 20), vz: rnd(-16, 16), life: rnd(0.3, 0.8), s0: 0.3, s1: 0.08, c0: [0.75, 0.85, 1], c1: [0.3, 0.45, 1], grav: 22, drag: 0.6, streak: 0.06, floor: y, fin: 0 });
    this.fire.add({ x, y: y + 2, z, life: 0.3, s0: 15, s1: 8, c0: [0.5, 0.62, 1], soft: true, a: 0.5, fin: 0 });
    this.smoke.add({ x, y: y + 1, z, vx: 0, vy: 2.5, vz: 0, life: 2.4, s0: 2, s1: 6, c0: [0.4, 0.4, 0.42], c1: [0.6, 0.6, 0.62], a: 0.4, drag: 0.6, fin: 0.05, wind: 1 });
  }

  landslide(x, y, z, size) {
    this.record?.('landslide', [x, y, z, size]);
    this._fx('landslide', x, y, z, size);
    const soil = this.soilAt?.(x, z) || [0.42, 0.38, 0.33], q = this.quality;
    for (let i = 0; i < 26 * q; i++) {
      const a = Math.random() * 6.28, d = rnd(0.1, 1.5) * size, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d, gy = this._ground(px, pz);
      // dust rolls the way the slope falls
      const gx = this._ground(px - 2, pz) - this._ground(px + 2, pz), gz = this._ground(px, pz - 2) - this._ground(px, pz + 2), k = rnd(0.75, 1.15);
      this.later.push({ t: Math.random() * 1.1, fn: () => {
        this.smoke.add({ x: px, y: gy + 1, z: pz, vx: gx * 1.6 + Math.cos(a) * 2, vy: rnd(0.6, 2.4), vz: gz * 1.6 + Math.sin(a) * 2, life: rnd(2.6, 5), s0: size * 0.5, s1: size * rnd(1.2, 2), c0: [soil[0] * k * 0.8, soil[1] * k * 0.8, soil[2] * k * 0.8], c1: [0.56 * k, 0.53 * k, 0.49 * k], a: 0.6, drag: 0.9, fin: 0.05, wind: 0.3 });
        if (i % 2) this.chunks.add(px, gy + 1.5, pz, gx * 1.4 + rnd(-3, 3), rnd(2, 7), gz * 1.4 + rnd(-3, 3), rnd(0.4, 1.3), new THREE.Color(0.17 * k, 0.155 * k, 0.14 * k), false);
      } });
    }
  }

  // Conventional heavy blast (ballistic, MIRV, HPM): a jolt and a pressure wave.
  quake(x, z, strength, radius) {
    this.record?.('quake', [x, z, strength, radius]);
    this.onShake?.(x, z, strength, 0.8 + strength * 2);
    this.onShock?.(x, z, radius, strength);
    this._ring(x, this._ground(x, z) + 0.7, z, radius * 0.8, 0.9, '#f2e2c4', 0.5);
  }

  _radiation(x, z, r, life) {
    RADGLOW ||= glowTexture('rgba(150,255,90,0.85)', 'rgba(70,200,40,0.3)');
    const gy = (this.heightAt ? this.heightAt(x, z) : 0) + 1;
    const disc = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ map: RADGLOW, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    disc.position.set(x, gy, z);
    disc.scale.setScalar(r);
    disc.renderOrder = 1;
    const dome = new THREE.Mesh(domeGeo, shell('#7dff5a', true));
    dome.position.set(x, gy - 1, z);
    dome.scale.set(r, r * 0.45, r);
    this.scene.add(disc, dome);
    this.items.push({ obj: disc, t: 0, life, kind: 'rad', size: r });
    this.items.push({ obj: dome, t: 0, life, kind: 'raddome', size: r });
    this.emitters.push({ kind: 'rad', x, z, g: gy, radius: r, t: 0, life, acc: 0 });
  }

  _rubble(x, z, r, n) {
    const inst = new THREE.InstancedMesh(rockGeo, rockMat, n);
    const m = new THREE.Matrix4(), qt = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
    for (let i = 0; i < n; i++) {
      const a = Math.random() * 6.28, d = r * rnd(0.75, 1.7);
      const rx = x + Math.cos(a) * d, rz = z + Math.sin(a) * d;
      const size = rnd(0.5, 1.9) * (d < r * 1.2 ? 1.3 : 0.8);
      ps.set(rx, this._ground(rx, rz) + size * 0.3, rz);
      qt.setFromEuler(e.set(Math.random() * 3, Math.random() * 3, Math.random() * 3));
      sc.set(size, size * rnd(0.5, 1), size * rnd(0.7, 1.2));
      inst.setMatrixAt(i, m.compose(ps, qt, sc));
    }
    inst.castShadow = true;
    this.scene.add(inst);
    this.rubbles.push(inst);
    if (this.rubbles.length > 14) { const old = this.rubbles.shift(); this.scene.remove(old); old.dispose(); }
  }

  // A fire that keeps burning (wrecks, buildings, crash sites).
  burn(x, y, z, size = 3, life = 10) {
    this.record?.('burn', [x, y, z, size, life]);
    this._burn(x, y, z, size, life);
  }

  _burn(x, y, z, size, life) {
    if (this.burners.length > 60) this.burners.shift();
    this.burners.push({ x, y, z, size, t: 0, life, acc: 0 });
  }

  // Destroyed units and buildings: 'sink' (ships go down), 'burn' (vehicles
  // burn for 10 s, some lose their turret), 'collapse' (buildings crumble into
  // burning rubble), 'fall' (aircraft spin down trailing fire until they hit
  // the ground or the sea). speed < 0: no rubble (a demolition leaves its own).
  wreck(kind, x, y, z, heading, bank, size, defId, owner, speed = 0) {
    this.record?.('wreck', [kind, x, y, z, heading, bank, size, defId, owner, speed]);
    const model = this.modelFor?.(defId, owner);
    if (!model) { if (kind !== 'fall') this._burn(x, y, z, size, 10); return; }
    const root = new THREE.Group();
    root.position.set(x, y, z);
    model.rotation.y = -heading;
    root.add(model);
    this.scene.add(root);
    const w = { kind, root, model, t: 0, x, y, z, heading, size, speed, vy: 0, roll: bank || 0, spin: rnd(1.5, 3) * (Math.random() < 0.5 ? -1 : 1), acc: 0, list: rnd(-1, 1), tall: model.tpl ? model.tpl.height * model.tpl.scale : 6 };
    const st = model.state;
    w.life = kind === 'sink' ? 11 : kind === 'fall' ? 12 : kind === 'collapse' ? 14 : 12;
    if (kind === 'burn') {
      st.damage = 2;
      const gun = model.part.turret;
      model.rotation.z = rnd(-0.05, 0.05);
      model.rotation.x = rnd(-0.09, 0.09);
      if (gun && Math.random() < 0.7) w.turret = { n: gun, vx: rnd(-1.4, 1.4), vy: rnd(5, 8), vz: rnd(-1.4, 1.4), rx: rnd(-4, 4), rz: rnd(-4, 4) };
      this._burn(x, y + 0.8, z, size * 0.62, 10);
    } else if (kind === 'collapse') {
      st.damage = 1.1;
      if (speed >= 0) {
        this._burn(x, y + 1, z, size * 0.5, 11);
        for (let i = 0; i < 2; i++) { const a = Math.random() * 6.28; this._burn(x + Math.cos(a) * size * 0.55, y + 0.6, z + Math.sin(a) * size * 0.55, size * rnd(0.2, 0.35), rnd(6, 11)); }
        w.pile = makeRubble(size, Math.floor(Math.abs(x * 7 + z * 3)));
        w.pile.children[0].state.damage = 1.2;
        w.pile.scale.setScalar(0.01);
        root.add(w.pile);
      }
      this._dustFall(x, y, z, size, w.tall);
    } else st.damage = kind === 'fall' ? 1 : 0.9;
    this.wrecks.push(w);
    if (this.wrecks.length > 50) { const old = this.wrecks.shift(); this.scene.remove(old.root); }
  }

  // A building coming down: dust rolls out along the streets, bricks fly.
  _dustFall(x, y, z, size, tall) {
    const q = this.quality;
    for (let i = 0; i < 34 * q; i++) {
      const a = Math.random() * 6.28, sp = size * rnd(0.7, 1.8), s = rnd(0.5, 0.68);
      this.smoke.add({ x: x + Math.cos(a) * size * 0.6, y: y + rnd(0.3, 2), z: z + Math.sin(a) * size * 0.6, vx: Math.cos(a) * sp, vy: rnd(0.2, 1.4), vz: Math.sin(a) * sp, life: rnd(3.5, 6.5), s0: size * 0.35, s1: size * rnd(1.2, 2), c0: [s, s * 0.96, s * 0.9], a: 0.72, drag: 1.3, fin: 0.03 });
    }
    for (let i = 0; i < 26 * q; i++) {
      const a = Math.random() * 6.28, d = size * Math.random() * 0.8, sp = rnd(2, 8), c = Math.random();
      this.chunks.add(x + Math.cos(a) * d, y + rnd(0.3, 0.9) * tall, z + Math.sin(a) * d, Math.cos(a) * sp, rnd(1, 9), Math.sin(a) * sp, rnd(0.25, 0.75), c < 0.3 ? '#7d4a38' : c < 0.7 ? '#8b8780' : '#4b4844', i % 7 === 0);
    }
  }

  _updateWreck(w, dt) {
    w.t += dt;
    const k = w.t / w.life;
    const m = w.model;
    if (w.kind === 'sink') {
      // lists over, one end rises, then slides under in a ring of foam and oil
      const sinkK = Math.max(0, (w.t - 1.6) / (w.life - 1.6));
      w.root.position.y = -sinkK * sinkK * (w.tall + w.size * 2.6);
      m.rotation.x = w.list * Math.min(1, w.t / 4) * 0.55;
      m.rotation.z = Math.min(1, w.t / 6) ** 1.5 * 0.5 * (w.list > 0 ? 1 : -1);
      w.acc += dt;
      if (w.acc > 0.1) {
        w.acc = 0;
        const ox = w.x + rnd(-1, 1) * w.size, oz = w.z + rnd(-1, 1) * w.size;
        this.smoke.add({ x: ox, y: 0.3, z: oz, vx: rnd(-0.5, 0.5), vy: rnd(0.6, 2.4), vz: rnd(-0.5, 0.5), life: rnd(0.9, 1.8), s0: w.size * 0.22, s1: w.size * 0.7, c0: FOAMC, a: 0.7, drag: 1, grav: 1.6, wind: 0 });
        if (Math.random() < 0.12) this._ring(ox, 0.2, oz, w.size * rnd(0.8, 1.5), 2.2, '#eaf6ff', 0.4, true);
        if (w.t < 6.5 && w.root.position.y > -w.tall * 0.75) {
          const h = Math.max(0.6, 2.5 + w.root.position.y * 0.5);
          this.smoke.add({ x: ox, y: h, z: oz, vy: rnd(2, 4), life: rnd(3.5, 6.5), s0: w.size * 0.45, s1: w.size * 2.2, c0: [0.07, 0.065, 0.06], c1: [0.25, 0.24, 0.23], a: 0.75, heat: 0.5, cool: 0.8, drag: 0.3 });
          this.fire.add({ x: ox, y: h - 0.6, z: oz, vy: rnd(1.5, 3.5), life: rnd(0.4, 0.8), s0: w.size * 0.45, s1: w.size * 0.8, c0: FLAME[0], c1: FLAME[1], a: 0.85 });
        }
        if (w.t < 5 && Math.random() < 0.05) { const rec = this.record; this.record = null; this.explosion(ox, 2, oz, w.size * 0.35); this.record = rec; }
      }
    } else if (w.kind === 'fall') {
      // keeps flying forward, nose drops, spins and burns until impact
      const p = w.root.position;
      const ground = this._ground(p.x, p.z);
      const sp = Math.max(8, w.speed * 0.8);
      w.vy -= 16 * dt;
      p.x += Math.cos(w.heading) * sp * dt;
      p.z += Math.sin(w.heading) * sp * dt;
      p.y += w.vy * dt;
      w.roll += w.spin * dt;
      m.rotation.x = w.roll;
      m.rotation.z = Math.max(-1.1, w.vy / 30);
      w.acc += dt;
      const gone = Math.hypot(sp, w.vy) * dt;
      if (w.acc > 0.02) {
        w.acc = 0;
        for (let i = 1, n = Math.min(6, Math.floor(gone / 0.8)); i <= n; i++) { const f = i / (n + 1); this.smoke.add({ x: p.x - Math.cos(w.heading) * sp * dt * f, y: p.y - w.vy * dt * f, z: p.z - Math.sin(w.heading) * sp * dt * f, vx: rnd(-0.6, 0.6), vy: rnd(0.2, 1), vz: rnd(-0.6, 0.6), life: rnd(2.6, 4.6), s0: 1.6 + w.size * 0.1, s1: 5.4, c0: [0.06, 0.055, 0.05], c1: [0.27, 0.26, 0.25], a: 0.7, heat: 0.9, cool: 0.6, drag: 0.4, fin: 0 }); }
        this.fire.add({ x: p.x, y: p.y, z: p.z, vx: rnd(-1, 1), vy: rnd(0, 1), vz: rnd(-1, 1), life: rnd(0.25, 0.5), s0: w.size * 0.5 + 1, s1: w.size * 0.3 + 0.6, c0: FLAME[0], c1: FLAME[1], a: 0.9, fin: 0 });
        this.smoke.add({ x: p.x, y: p.y, z: p.z, vx: rnd(-0.6, 0.6), vy: rnd(0.2, 1), vz: rnd(-0.6, 0.6), life: rnd(2.8, 5), s0: 1.4 + w.size * 0.1, s1: 5.5, c0: [0.06, 0.055, 0.05], c1: [0.27, 0.26, 0.25], a: 0.85, heat: 0.95, cool: 0.7, drag: 0.4, fin: 0 });
        if (Math.random() < 0.12) this.chunks.add(p.x, p.y, p.z, rnd(-5, 5), rnd(-1, 5), rnd(-5, 5), rnd(0.2, 0.5), '#4a4d50', true);
      }
      if (p.y <= Math.max(0, ground) + 0.5 || w.t > w.life - 0.1) {
        const rec = this.record; this.record = null;
        if (this._wet(p.x, p.z)) { this.splash(p.x, p.z, 4.5); this.explosion(p.x, 1, p.z, 2.5); }
        else { this.explosion(p.x, ground + 1, p.z, 4.5); this._burn(p.x, ground + 0.5, p.z, 2.8, 10); }
        this.record = rec;
        w.t = w.life;
      }
    } else if (w.kind === 'collapse') {
      // crumbles from the top down while the rubble piles up underneath
      const c = Math.min(1, w.t / 1.5), e = c * c;
      m.state.cut = w.y + w.tall * (1 - e) + 0.05;
      m.position.y = -e * Math.min(1.5, w.tall * 0.2);
      m.rotation.z = c * 0.05 * w.list;
      if (c >= 1) m.visible = false;
      if (c < 1 && Math.random() < dt * 40 * this.quality) { const a = Math.random() * 6.28, d = Math.random() * w.size * 0.8, s = rnd(0.45, 0.62); this.smoke.add({ x: w.x + Math.cos(a) * d, y: m.state.cut, z: w.z + Math.sin(a) * d, vx: Math.cos(a) * 2, vy: rnd(-1, 1), vz: Math.sin(a) * 2, life: rnd(2, 4), s0: w.size * 0.3, s1: w.size * 1.2, c0: [s, s * 0.95, s * 0.9], a: 0.8, drag: 1 }); }
      if (w.pile) { w.pile.scale.setScalar(Math.max(0.01, 1 - (1 - c) ** 3)); w.pile.children[0].state.damage = Math.max(1, 1.5 - w.t * 0.06); }
      if (w.t > w.life - 2.5) w.root.position.y = w.y - (w.t - (w.life - 2.5)) * 1.1;
    } else {
      // burning hulk, cooling, then settling into the ground at the end
      m.state.damage = Math.max(1.35, 2 - w.t * 0.09);
      const g = w.turret;
      if (g && !g.done) {
        g.vy -= 13 * dt;
        g.n.position.x += g.vx * dt; g.n.position.y += g.vy * dt; g.n.position.z += g.vz * dt;
        g.n.rotation.x += g.rx * dt; g.n.rotation.z += g.rz * dt;
        if (g.vy < 0 && g.n.position.y < (g.n.rest?.p.y ?? 1) * 0.55) {
          // comes down on the hull or beside it
          g.done = true;
          g.n.position.y = Math.abs(g.n.position.x) + Math.abs(g.n.position.z) > 1.7 ? 0.25 : (g.n.rest?.p.y ?? 1);
          g.n.rotation.x = Math.round(g.n.rotation.x / Math.PI) * Math.PI + rnd(-0.25, 0.25);
          g.n.rotation.z = rnd(-0.2, 0.2);
          if (Math.abs(Math.round(g.n.rotation.x / Math.PI)) % 2) g.n.position.y += 0.8;
        }
      }
      if (w.t > w.life - 1.8) w.root.position.y = w.y - (w.t - (w.life - 1.8)) * w.size * 0.6;
    }
    return k >= 1;
  }

  _updateEmitter(em, dt) {
    em.t += dt;
    em.acc += dt;
    const q = this.quality;
    const R = em.radius;
    if (em.kind === 'mushroom') {
      if (em.acc < 0.05) return em.t >= em.life;
      em.acc = 0;
      const top = em.g + R * 1.6 * (1 - Math.exp(-em.t / 1.6));
      const capR = R * (0.2 + 0.46 * (1 - Math.exp(-em.t / 2.2)));
      const hot = Math.max(0, 1 - em.t / 4.6);
      // rolling cap: a torus of billows that turns from fire to dust
      for (let i = 0; i < 24 * q; i++) {
        const a = Math.random() * 6.28, b = Math.random() * 6.28;
        const tube = capR * 0.5;
        const rr = capR * 0.86 + Math.cos(b) * tube;
        const px = em.x + Math.cos(a) * rr, pz = em.z + Math.sin(a) * rr, py = top + Math.sin(b) * tube * 0.75;
        // it goes on climbing and spreading with the cloud, rolling up through
        // the middle and out and down at the rim
        const out = R * 0.21 * Math.exp(-em.t / 2.2) + Math.sin(b) * 3, up = R * Math.exp(-em.t / 1.6);
        const sh = rnd(0.42, 0.6);
        this.smoke.add({ x: px, y: py, z: pz, vx: Math.cos(a) * out, vy: up + rnd(0.6, 1.4) - Math.cos(b) * 2.4, vz: Math.sin(a) * out, life: rnd(7, 11.5), s0: R * 0.2, s1: R * rnd(0.42, 0.66), c0: [sh * 0.8, sh * 0.66, sh * 0.54], c1: [sh + 0.1, sh + 0.05, sh], a: 0.85, heat: hot * rnd(0.6, 1), cool: rnd(1.5, 3), drag: 0.6, fin: 0.03, wind: 0.12 });
      }
      // glowing heart of the cap while it is hot
      if (hot > 0) for (let i = 0; i < 4 * q; i++) this.fire.add({ x: em.x + rnd(-1, 1) * capR * 0.6, y: top + rnd(-0.3, 0.3) * capR * 0.4, z: em.z + rnd(-1, 1) * capR * 0.6, vy: rnd(0, 2), life: rnd(0.6, 1.2), s0: R * 0.35, s1: R * 0.55, c0: [1, 0.6, 0.22], c1: [0.8, 0.2, 0.05], a: 0.32 * hot });
      // the stem: dust and smoke sucked up from the ground
      for (let i = 0; i < 13 * q; i++) {
        const h = Math.random();
        const sr = R * (0.08 + 0.17 * (1 - h) ** 2 + 0.05 * h);
        const a = Math.random() * 6.28, s = rnd(0.85, 1.1);
        this.smoke.add({ x: em.x + Math.cos(a) * sr, y: em.g + h * (top - em.g) * 0.95, z: em.z + Math.sin(a) * sr, vx: -Math.cos(a) * 0.6, vy: h * R * Math.exp(-em.t / 1.6) + rnd(2, 5), vz: -Math.sin(a) * 0.6, life: rnd(4.5, 7.5), s0: R * 0.1, s1: R * 0.27, c0: [em.soil[0] * s, em.soil[1] * s, em.soil[2] * s], c1: [0.52 * s, 0.49 * s, 0.45 * s], a: 0.72, heat: hot > 0.35 ? hot * (h > 0.6 ? 0.8 : 0.4) : 0, cool: 1.6, drag: 0.55, fin: 0.05, wind: 0.1 });
      }
    } else if (em.kind === 'rad') {
      if (em.acc < 0.08) return em.t >= em.life;
      em.acc = 0;
      const fade = Math.min(1, (em.life - em.t) / 2);
      for (let i = 0; i < 6 * q; i++) {
        const a = Math.random() * 6.28, d = Math.sqrt(Math.random()) * R;
        this.fire.add({ x: em.x + Math.cos(a) * d, y: em.g + rnd(0, 3), z: em.z + Math.sin(a) * d, vy: rnd(1.5, 4), life: rnd(1, 2), s0: rnd(0.8, 1.6), s1: 0.3, c0: [0.5, 1, 0.3], c1: [0.2, 0.7, 0.1], soft: true, a: 0.8 * fade });
      }
    } else if (em.kind === 'pad') {
      // exhaust pouring over the launch site while the missile climbs away
      if (em.acc < 0.04) return em.t >= em.life;
      em.acc = 0;
      const f = 1 - em.t / em.life, s = em.size;
      for (let i = 0; i < 3 * q; i++) {
        const a = Math.random() * 6.28, sp = rnd(3, 8) * s * (0.4 + f * 0.6);
        this.smoke.add({ x: em.x + Math.cos(a) * s * 0.4, y: em.g + rnd(0.2, 1), z: em.z + Math.sin(a) * s * 0.4, vx: Math.cos(a) * sp, vy: rnd(0.4, 2.2), vz: Math.sin(a) * sp, life: rnd(3, 5.5), s0: s * 0.9, s1: s * rnd(3, 4.8), c0: LIGHT, c1: MID, a: 0.75 * (0.4 + f * 0.6), heat: f > 0.6 ? 0.85 : 0, cool: 0.9, drag: 1.2, fin: 0 });
      }
    }
    return em.t >= em.life;
  }

  _updateBurner(b, dt) {
    b.t += dt;
    b.acc += dt;
    if (b.acc > 0.075) {
      b.acc = 0;
      const fade = Math.min(1, (b.life - b.t) / 2.5), s = b.size, grow = Math.min(1, 0.4 + b.t);
      this.fire.add({ x: b.x + rnd(-0.45, 0.45) * s, y: b.y + s * 0.15, z: b.z + rnd(-0.45, 0.45) * s, vx: rnd(-0.4, 0.4), vy: rnd(1.6, 3.4) * (0.5 + s * 0.24), vz: rnd(-0.4, 0.4), life: rnd(0.45, 0.95), s0: s * rnd(0.7, 1.1) * grow, s1: s * 0.35, c0: FLAME[0], c1: FLAME[1], a: 0.9 * fade, drag: 0.8, wind: 0.4 });
      if (Math.random() < 0.62) this.smoke.add({ x: b.x + rnd(-0.3, 0.3) * s, y: b.y + s * 0.6, z: b.z + rnd(-0.3, 0.3) * s, vx: rnd(-0.4, 0.4), vy: rnd(2.6, 4.6), vz: rnd(-0.4, 0.4), life: rnd(3.4, 6), s0: s * 0.6, s1: s * 2.9, c0: [0.06, 0.055, 0.05], c1: [0.27, 0.26, 0.25], a: 0.75 * fade, heat: 0.8 * fade, cool: 0.7, drag: 0.25, fin: 0.05 });
      if (Math.random() < 0.3) this.fire.add({ x: b.x + rnd(-0.3, 0.3) * s, y: b.y + s * 0.4, z: b.z + rnd(-0.3, 0.3) * s, vx: rnd(-1.4, 1.4), vy: rnd(3, 7), vz: rnd(-1.4, 1.4), life: rnd(0.8, 1.8), s0: 0.12, s1: 0.05, c0: SPARK[0], c1: SPARK[1], a: 0.9 * fade, grav: -0.6, drag: 0.5, streak: 0.045, wind: 1 });
      if (Math.random() < 0.16) this.fire.add({ x: b.x, y: b.y + s * 0.4, z: b.z, life: 0.3, s0: s * 4.5, s1: s * 4, c0: [0.5, 0.17, 0.03], soft: true, a: 0.3 * fade, fin: 0.3 });
    }
    return b.t >= b.life;
  }

  // Smoke, and then flames, from something badly damaged but still in use.
  // k: how damaged (0 to 1); sea and air pass their own height.
  smoulder(x, y, z, size, k) {
    this.smoke.add({ x, y, z, vx: rnd(-0.3, 0.3), vy: rnd(1.8, 3.2), vz: rnd(-0.3, 0.3), life: rnd(2.2, 4), s0: size * 0.45, s1: size * 1.9, c0: k > 0.65 ? [0.07, 0.065, 0.06] : [0.3, 0.29, 0.28], c1: [0.36, 0.35, 0.34], a: 0.3 + k * 0.4, heat: k > 0.65 ? 0.7 : 0, cool: 0.6, drag: 0.3 });
    if (k > 0.65 && Math.random() < 0.8) this.fire.add({ x: x + rnd(-0.3, 0.3) * size, y, z: z + rnd(-0.3, 0.3) * size, vy: rnd(1.5, 3), life: rnd(0.35, 0.7), s0: size * rnd(0.5, 0.8), s1: size * 0.25, c0: FLAME[0], c1: FLAME[1], a: 0.85 });
  }

  // Steam from cooling towers and smoke from stacks.
  chimney(x, y, z, r, steam) {
    this.smoke.add({ x: x + rnd(-0.2, 0.2) * r, y, z: z + rnd(-0.2, 0.2) * r, vy: rnd(1.6, 2.6), life: rnd(3.5, 5.5), s0: r * 1.5, s1: r * rnd(4, 5.5), c0: steam ? [0.9, 0.92, 0.94] : [0.5, 0.49, 0.48], c1: steam ? [0.95, 0.96, 0.98] : [0.62, 0.62, 0.62], a: steam ? 0.5 : 0.4, drag: 0.25, fin: 0.15 });
  }

  // Dust thrown up by wheels, tracks and helicopter rotors.
  dust(x, y, z, size, k = 1) {
    const c = this._wet(x, z) ? FOAMC : this.soilAt?.(x, z) || [0.5, 0.45, 0.36];
    this.smoke.add({ x, y: y + 0.2, z, vx: rnd(-0.6, 0.6), vy: rnd(0.3, 1), vz: rnd(-0.6, 0.6), life: rnd(0.9, 1.9), s0: size * 0.5, s1: size * rnd(1.4, 2.2), c0: c, a: 0.26 * k, drag: 1.2, wind: 0.5 });
  }

  // Bullets: bright streaks that fly from the barrel to the target, with
  // sparks and a puff where they strike. Ship guns fire a dense stream.
  tracer(from, to, color = '#ffe08a', kind = 'gun') {
    this.record?.('tracer', [from.x, from.y, from.z, to.x, to.y, to.z, color, kind]);
    this._tracer(from, to, color, kind);
  }

  _tracer(from, to, color, kind) {
    this._fx('gun', from.x, from.y, from.z, 1, kind);
    const d = _v.copy(to).sub(from), dist = d.length() || 1;
    d.divideScalar(dist);
    const c = _c.set(color), c0 = [c.r, c.g * 0.9, c.b * 0.7];
    const flak = kind === 'flak', n = kind === 'ciws' ? 7 : flak ? 2 : 3;
    const speed = flak ? 150 : 190, T = Math.min(0.55, dist / speed), v = dist / T;
    const jit = Math.min(2.4, dist * 0.022);
    const F = { x: from.x, y: from.y, z: from.z }, D = { x: d.x, y: d.y, z: d.z }, E = { x: to.x, y: to.y, z: to.z };
    LIGHTS.flash(F.x, F.y, F.z, flak ? 14 : 9, 0.7, 0.09);
    for (let i = 0; i < n; i++) {
      const shot = () => {
        const jx = rnd(-jit, jit), jy = rnd(-jit, jit) * 0.6, jz = rnd(-jit, jit);
        this._flash(F, D, flak ? 0.75 : 0.42);
        this.fire.add({ ...F, vx: D.x * v + jx / T, vy: D.y * v + jy / T, vz: D.z * v + jz / T, life: T, s0: flak ? 0.34 : 0.2, s1: flak ? 0.3 : 0.18, c0, a: 1, streak: flak ? 0.05 : 0.036, fin: 0 });
        this.later.push({ t: T, fn: () => {
          const x = E.x + jx, y = E.y + jy, z = E.z + jz;
          if (flak) this._burst(x, y, z);
          else if (i % 2 === 0) {
            for (let j = 0; j < 3; j++) this.fire.add({ x, y, z, vx: rnd(-6, 6) - D.x * 5, vy: rnd(0, 7), vz: rnd(-6, 6) - D.z * 5, life: rnd(0.15, 0.35), s0: 0.13, s1: 0.05, c0: SPARK[0], c1: SPARK[1], grav: 16, streak: 0.04, fin: 0 });
            const s = this.soilAt?.(x, z) || [0.5, 0.46, 0.4];
            if (y < 1.5 && this._wet(x, z)) this.smoke.add({ x, y: 0.2, z, vx: rnd(-0.4, 0.4), vy: rnd(3, 5.5), vz: rnd(-0.4, 0.4), life: rnd(0.4, 0.7), s0: 0.3, s1: 1.1, c0: FOAMC, a: 0.75, grav: 10, fin: 0, wind: 0 }); // a little spout
            else if (kind !== 'ciws') this.smoke.add({ x, y, z, vy: 1.8, life: rnd(0.5, 0.9), s0: 0.4, s1: 1.5, c0: s, a: 0.5, fin: 0 });
          }
        } });
      };
      if (i) this.later.push({ t: i * (kind === 'ciws' ? 0.035 : 0.07), fn: shot }); else shot();
    }
  }

  // An anti-aircraft shell bursting in the sky.
  _burst(x, y, z) {
    this.fire.add({ x, y, z, life: 0.1, s0: 4, s1: 5, c0: [1, 0.75, 0.4], soft: true, a: 0.9 });
    for (let i = 0; i < 4 * this.quality; i++) this.smoke.add({ x, y, z, vx: rnd(-4, 4), vy: rnd(-3, 3), vz: rnd(-4, 4), life: rnd(1.4, 2.6), s0: 0.7, s1: rnd(2, 3), c0: [0.1, 0.1, 0.1], c1: [0.3, 0.3, 0.3], a: 0.75, heat: 0.7, drag: 3, fin: 0 });
    this._sparks(x, y, z, 5, 15, 0, 0.4);
  }

  // Fire leaving a barrel: a bright tongue ahead and a star to the sides.
  _flash(p, d, s) {
    this.fire.add({ x: p.x + d.x * s, y: p.y + d.y * s, z: p.z + d.z * s, life: 0.06, s0: s * 3, s1: s * 3.6, c0: [1, 0.72, 0.34], soft: true, a: 1, fin: 0 });
    this.fire.add({ x: p.x + d.x * s * 3.4, y: p.y + d.y * s * 3.4, z: p.z + d.z * s * 3.4, vx: d.x * 40, vy: d.y * 40, vz: d.z * 40, life: 0.07, s0: s * 1.1, s1: s * 0.7, c0: [1, 0.66, 0.26], streak: s * 0.085, a: 1, fin: 0 });
  }

  // A heavy gun: flash, smoke driven out of the barrel and a dust ring.
  muzzle(p, size = 0.8, kind = 'shell', dx = 0, dy = 0, dz = 0) {
    this.record?.('muzzle', [p.x, p.y, p.z, size, kind, dx, dy, dz]);
    this._fx('cannon', p.x, p.y, p.z, size, kind);
    const d = { x: dx, y: dy, z: dz }, q = this.quality;
    if (!dx && !dz) d.y = 1;
    LIGHTS.flash(p.x + dx * 2, p.y + 1, p.z + dz * 2, 24 * size, 1.5, 0.14);
    this._flash(p, d, size * 0.95);
    // the brake throws fire to both sides
    for (const s of [-1, 1]) this.fire.add({ x: p.x - d.z * s * size * 0.7, y: p.y, z: p.z + d.x * s * size * 0.7, vx: -d.z * s * 26, vz: d.x * s * 26, life: 0.07, s0: size * 0.7, s1: size * 0.4, c0: [1, 0.6, 0.22], streak: size * 0.06, a: 0.9, fin: 0 });
    for (let i = 0; i < 9 * q; i++) {
      const sp = rnd(3, 13) * size, s = rnd(0.6, 0.78);
      this.smoke.add({ x: p.x, y: p.y, z: p.z, vx: d.x * sp + rnd(-1, 1), vy: d.y * sp + rnd(-0.2, 1), vz: d.z * sp + rnd(-1, 1), life: rnd(0.9, 2), s0: size * 0.55, s1: size * rnd(2, 3.4), c0: [s, s, s * 0.97], a: 0.6, heat: i < 4 ? 0.95 : 0, drag: 3, fin: 0 });
    }
    const g = this._ground(p.x, p.z);
    if (p.y - g < 5 && !this._wet(p.x, p.z)) for (let i = 0; i < 7 * q; i++) { const a = Math.random() * 6.28; this.dust(p.x + Math.cos(a) * 1.2, g, p.z + Math.sin(a) * 1.2, size * 1.9, 1.4); }
  }

  // Launch: blast of fire and a rolling cloud of exhaust smoke. dir: which way
  // it leaves; the back-blast goes the other way.
  launch(from, kind, nuclear = false, dir = null) {
    const big = kind === 'ballistic' || kind === 'mirv' || kind === 'hpm';
    this._fx('launch', from.x, from.y, from.z, big ? 3 : kind === 'cruise' ? 2 : 1, nuclear ? 'nuclear' : kind);
    const q = this.quality, g = this._ground(from.x, from.z);
    const low = from.y - g < 14; // aircraft don't leave a cloud on the ground
    const s = big ? 1.9 : kind === 'cruise' ? 1.2 : kind === 'sam' || kind === 'abm' ? 0.85 : 0.6;
    LIGHTS.flash(from.x, from.y + 1.5, from.z, big ? 50 : 24 * s + 6, 0.8, big ? 1.6 : 0.45);
    this.fire.add({ x: from.x, y: from.y, z: from.z, life: big ? 0.7 : 0.22, s0: s * 5, s1: s * 6, c0: [1, 0.6, 0.25], c1: [0.7, 0.2, 0.04], soft: true, a: 0.7, fin: 0 });
    const b = dir ? { x: -dir.x, y: -dir.y, z: -dir.z } : { x: 0, y: -1, z: 0 };
    const n = big ? 26 : kind === 'cruise' ? 12 : kind === 'sam' || kind === 'abm' ? 10 : 5;
    for (let i = 0; i < n * q; i++) {
      // back along the rail, then along the ground if there is one
      const a = Math.random() * 6.28, sp = rnd(4, 13) * s;
      const flat = low && (big || b.y < -0.5);
      const vx = flat ? Math.cos(a) * sp : b.x * sp + rnd(-1.6, 1.6), vz = flat ? Math.sin(a) * sp : b.z * sp + rnd(-1.6, 1.6);
      this.smoke.add({ x: from.x + b.x * s, y: flat ? Math.max(g + 0.4, from.y - 2.4 * s) + rnd(0, 0.8) : from.y + b.y * s, z: from.z + b.z * s, vx, vy: flat ? rnd(0.2, 2.6) : b.y * sp + rnd(0, 1.4), vz, life: rnd(2.2, big ? 6.5 : 3.6), s0: s * 0.8, s1: s * rnd(2.8, 4.6), c0: LIGHT, c1: MID, a: 0.75, heat: i % 3 === 0 ? 0.95 : 0, cool: 0.8, drag: 1.9, fin: 0 });
    }
    this._sparks(from.x, from.y, from.z, big ? 18 : 5, big ? 16 : 9, 0.3, 0.6);
    if (big && low) this.emitters.push({ kind: 'pad', x: from.x, z: from.z, g: Math.max(g, from.y - 5), size: s * 1.25, t: 0, life: 1.7, acc: 0 });
  }

  // A missile breaking out of the sea.
  burstOut(x, z) {
    this._column(x, z, 2.6);
    for (let i = 0; i < 14 * this.quality; i++) { const a = Math.random() * 6.28, sp = rnd(1, 4); this.smoke.add({ x, y: 0.4, z, vx: Math.cos(a) * sp, vy: rnd(3, 11), vz: Math.sin(a) * sp, life: rnd(2, 4), s0: 1, s1: rnd(3, 5), c0: [0.94, 0.96, 0.98], a: 0.75, drag: 1.4, fin: 0 }); }
  }

  // Smoke trail that follows a projectile's object, from its tail.
  trail(obj, kind = 'missile', nuclear = false) {
    const heavy = kind === 'ballistic' || kind === 'mirv';
    const foam = kind === 'torpedo';
    const tr = {
      obj, kind, foam, alive: true, visible: true, acc: 0, t: 0, k: 1,
      tail: obj.tpl ? obj.tpl.box.min.x * obj.scale.x * 0.95 : 0,
      size: heavy ? 1.4 : kind === 'cruise' ? 0.6 : kind === 'warhead' ? 0.7 : kind === 'hpm' ? 0.9 : foam ? 0.9 : kind === 'rocket' ? 0.45 : 0.4,
      life: heavy ? 7 : kind === 'cruise' ? 2.4 : kind === 'hpm' ? 2.6 : kind === 'warhead' ? 2.4 : foam ? 2.8 : 2.4,
      color: nuclear ? [0.95, 0.92, 0.84] : kind === 'rocket' ? [0.74, 0.71, 0.67] : kind === 'hpm' ? [0.85, 0.9, 1] : kind === 'cruise' ? [0.7, 0.7, 0.71] : LIGHT,
      heat: kind === 'cruise' || foam ? 0 : kind === 'warhead' ? 1 : 0.9, a: kind === 'cruise' ? 0.3 : 0.62,
    };
    tr.last = this._tailOf(tr, new THREE.Vector3());
    this.trails.push(tr);
    return tr;
  }

  _tailOf(tr, out) { return out.set(tr.tail, 0, 0).applyQuaternion(tr.obj.quaternion).add(tr.obj.position); }

  _emitTrail(tr, dt) {
    const p = this._tailOf(tr, _v);
    tr.t += dt;
    if (tr.visible && tr.k > 0.02) {
      const s = tr.size, k = tr.k;
      // Spread puffs evenly along the path flown since the last frame, so a fast
      // missile at a low frame rate still leaves a continuous trail.
      const dx = p.x - tr.last.x, dy = p.y - tr.last.y, dz = p.z - tr.last.z;
      const dist = Math.hypot(dx, dy, dz);
      if (tr.foam) {
        const n = Math.min(6, Math.ceil(dist / 0.9));
        for (let j = 1; j <= n; j++) this.smoke.add({ x: tr.last.x + (dx * j) / n + rnd(-0.2, 0.2), y: 0.16, z: tr.last.z + (dz * j) / n + rnd(-0.2, 0.2), life: tr.life * rnd(0.7, 1.1), s0: 0.5, s1: rnd(1.4, 2.2), c0: FOAMC, a: 0.5, fin: 0, wind: 0 });
        tr.last.copy(p);
        return;
      }
      this.fire.add({ x: p.x, y: p.y, z: p.z, life: 0.07, s0: s * 4.4 * k, s1: s * 3.4 * k, c0: tr.kind === 'hpm' ? [0.75, 0.62, 1] : [1, 0.55, 0.2], soft: true, a: 0.8 * k, fin: 0 });
      tr.acc += dist;
      const step = s * (0.5 + Math.max(0, 1 - this.quality) * 0.8);
      let n = Math.floor(tr.acc / step);
      tr.acc -= n * step;
      n = Math.min(26, n);
      for (let j = 1; j <= n; j++) {
        const f = j / n, c = tr.color;
        this.smoke.add({
          x: tr.last.x + dx * f + rnd(-0.12, 0.12) * s, y: tr.last.y + dy * f, z: tr.last.z + dz * f + rnd(-0.12, 0.12) * s,
          vx: rnd(-0.35, 0.35) - dx * 1.4, vy: rnd(-0.1, 0.4) - dy * 1.4, vz: rnd(-0.35, 0.35) - dz * 1.4, life: tr.life * rnd(0.75, 1.2) * (0.5 + 0.5 * k), s0: s, s1: s * rnd(2.6, 4.2),
          c0: c, c1: [c[0] * 0.9, c[1] * 0.9, c[2] * 0.92], a: tr.a * (0.35 + 0.65 * k), heat: tr.heat * k, cool: 0.32 + s * 0.22, drag: 1.6, fin: 0, wind: 0.6,
        });
      }
    }
    tr.last.copy(p);
  }

  flares(x, y, z) {
    this.record?.('flares', [x, y, z]);
    this._fx('flares', x, y, z, 1);
    LIGHTS.flash(x, y, z, 50, 0.8, 1.2, '#ffe2b0');
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * 6.28 + rnd(-0.2, 0.2), sp = rnd(7, 14), vy = rnd(-3, 4), life = rnd(1.7, 2.6);
      const o = { x, y, z, vx: Math.cos(a) * sp, vy, vz: Math.sin(a) * sp, grav: 5, drag: 0.7 };
      this.fire.add({ ...o, life, s0: 4.4, s1: 1.6, c0: [1, 0.9, 0.68], c1: [1, 0.5, 0.18], soft: true, a: 1 });
      this.fire.add({ ...o, life, s0: 0.4, s1: 0.2, c0: [1, 0.96, 0.85], streak: 0.1 });
      // each flare draws its own ribbon of smoke
      for (let k = 1; k < 9; k++) this.later.push({ t: k * 0.13, fn: () => {
        const t = k * 0.13, d = Math.exp(-0.7 * t), m = (1 - d) / 0.7;
        this.smoke.add({ x: x + o.vx * m, y: y + vy * m - 2.2 * t * t, z: z + o.vz * m, vy: -0.4, life: rnd(1.8, 2.8), s0: 0.5, s1: rnd(1.6, 2.4), c0: [0.92, 0.92, 0.92], a: 0.5, drag: 1, fin: 0 });
      } });
    }
  }

  puff(x, y, z, size = 2) {
    this.record?.('puff', [x, y, z, size]);
    for (let i = 0; i < 12 * this.quality; i++) this.smoke.add({ x, y, z, vx: rnd(-2.4, 2.4) * (0.6 + size * 0.2), vy: rnd(-0.5, 1.8), vz: rnd(-2.4, 2.4) * (0.6 + size * 0.2), life: rnd(1.5, 3.2), s0: size * 0.7, s1: size * rnd(2, 3), c0: LIGHT, c1: MID, a: 0.6, drag: 1.2 });
    this.fire.add({ x, y, z, life: 0.15, s0: size * 3, s1: size * 4, c0: [1, 0.85, 0.6], soft: true, a: 0.7 });
  }

  // Water thrown up in a column that falls back as spray: jets of droplets
  // with mist around them, and foam spreading on the surface.
  _column(x, z, size) {
    const q = this.quality;
    for (let i = 0; i < (26 + size * 9) * q; i++) {
      const a = Math.random() * 6.28, t = Math.random(), up = (7.5 + size * 2.7) * (0.35 + 0.75 * t), sp = up * rnd(0.02, 0.1 + 0.34 * (1 - t));
      this.fire.add({ x: x + Math.cos(a) * size * 0.25, y: 0.2, z: z + Math.sin(a) * size * 0.25, vx: Math.cos(a) * sp, vy: up, vz: Math.sin(a) * sp, life: rnd(0.8, 1.5) + size * 0.04, s0: size * rnd(0.05, 0.12), s1: size * 0.04, c0: [0.62, 0.7, 0.76], c1: [0.5, 0.6, 0.68], a: 0.55, grav: 15, drag: 0.15, streak: 0.1, fin: 0 });
    }
    for (let i = 0; i < (9 + size * 3) * q; i++) {
      const a = Math.random() * 6.28, up = (6 + size * 2.3) * rnd(0.3, 1.1), sp = up * rnd(0, 0.16);
      this.smoke.add({ x: x + Math.cos(a) * size * 0.2, y: 0.4, z: z + Math.sin(a) * size * 0.2, vx: Math.cos(a) * sp, vy: up, vz: Math.sin(a) * sp, life: rnd(1.1, 2) + size * 0.05, s0: size * 0.4, s1: size * rnd(1, 1.7), c0: FOAMC, a: 0.4, grav: 12, drag: 0.3, fin: 0, wind: 0.4 });
    }
    // spray rolling outwards on the surface
    for (let i = 0; i < (8 + size * 2) * q; i++) { const a = Math.random() * 6.28, sp = size * rnd(1.4, 3); this.smoke.add({ x, y: 0.35, z, vx: Math.cos(a) * sp, vy: 0.3, vz: Math.sin(a) * sp, life: rnd(1, 2), s0: size * 0.35, s1: size * 1.1, c0: FOAMC, a: 0.4, drag: 2.4, fin: 0, wind: 0 }); }
    this._ring(x, 0.22, z, size * 2.6, 1.7, '#dfeef6', 0.6, true);
    this._ring(x, 0.24, z, size * 4, 2.8, '#cfe4f0', 0.35, true, 0.2);
  }

  splash(x, z, size = 2) {
    this.record?.('splash', [x, z, size]);
    this._fx('splash', x, 0, z, size);
    this._column(x, z, size);
    this.match?.swell.ring(x, z, size);
  }

  drip(x, z, size) {
    for (let i = 0; i < 3; i++) this.smoke.add({ x, y: 0.2, z, vx: rnd(-0.6, 0.6), vy: rnd(2, 4), vz: rnd(-0.6, 0.6), life: rnd(0.5, 0.8), s0: size * 0.8, s1: size * 2, c0: FOAMC, a: 0.7, grav: 9, wind: 0, fin: 0 });
    this._ring(x, 0.2, z, size * 3.5, 1, '#eef8ff', 0.4, true);
  }

  sink(x, z, size) {
    this.record?.('sink', [x, z, size]);
    this._fx('sink', x, 0, z, size);
    const rec = this.record; this.record = null;
    this.explosion(x, 2, z, size);
    this.record = rec;
    for (let i = 0; i < 10; i++) { const a = Math.random() * 6.28, sp = rnd(4, 11); this.chunks.add(x, 2, z, Math.cos(a) * sp, rnd(8, 17), Math.sin(a) * sp, rnd(0.3, 0.7), '#5b636b', i % 3 === 0); }
    for (let i = 0; i < 14; i++) this.smoke.add({ x: x + rnd(-3, 3), y: 1.4, z: z + rnd(-3, 3), vy: rnd(2, 4.5), life: rnd(5, 9), s0: size * 0.55, s1: size * 2.5, c0: [0.07, 0.065, 0.06], c1: [0.28, 0.27, 0.26], a: 0.75, heat: 0.7, cool: 1, drag: 0.2 });
  }

  wake(x, z, size) {
    this.smoke.add({ x, y: 0.18, z, vx: rnd(-0.5, 0.5), vz: rnd(-0.5, 0.5), life: rnd(1.4, 2.4), s0: size * 0.7, s1: size * 2, c0: FOAMC, a: 0.34, drag: 0.5, wind: 0 });
  }

  // Replay effects that the Rivals host sent.
  replay(name, a) {
    const V = THREE.Vector3;
    switch (name) {
      case 'explosion': this.explosion(a[0], a[1], a[2], a[3], a[4]); break;
      case 'nuke': this.nuke(a[0], a[1], a[2], a[3]); break;
      case 'hbomb': this.hbomb(a[0], a[1], a[2], a[3]); break;
      case 'tracer': this._tracer(new V(a[0], a[1], a[2]), new V(a[3], a[4], a[5]), a[6], a[7]); break;
      case 'muzzle': this.muzzle(new V(a[0], a[1], a[2]), a[3], a[4], a[5] || 0, a[6] || 0, a[7] || 0); break;
      case 'flares': this.flares(a[0], a[1], a[2]); break;
      case 'puff': this.puff(a[0], a[1], a[2], a[3]); break;
      case 'splash': this.splash(a[0], a[1], a[2]); break;
      case 'sink': this.sink(a[0], a[1], a[2]); break;
      case 'burn': this._burn(a[0], a[1], a[2], a[3], a[4]); break;
      case 'wreck': this.wreck(a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7], a[8], a[9]); break;
      case 'quake': this.quake(a[0], a[1], a[2], a[3]); break;
      case 'bolt': this.bolt(a[0], a[1], a[2]); break;
      case 'tsunami': this.onTsunami?.(...a); break;
      case 'super': this.onSuper?.(...a); break;
      case 'landslide': this.landslide(a[0], a[1], a[2], a[3]); break;
      default: ACTS[name]?.(this, ...a);
    }
  }

  update(dt) {
    for (let i = this.later.length - 1; i >= 0; i--) {
      const l = this.later[i];
      l.t -= dt;
      if (l.t <= 0) { this.later.splice(i, 1); l.fn(); }
    }
    for (let i = this.extra.length - 1; i >= 0; i--) {
      const x = this.extra[i];
      x.t += dt;
      if (x.t < x.life) x.update(x.t); else { x.dispose(); this.extra.splice(i, 1); }
    }
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.t += dt;
      const k = it.t / it.life;
      if (k >= 1) {
        this.scene.remove(it.obj);
        it.obj.material.dispose();
        if (it.kind === 'bolt') it.obj.geometry.dispose();
        this.items.splice(i, 1);
        continue;
      }
      const o = it.obj;
      if (it.t < 0) { o.visible = false; continue; }
      o.visible = true;
      switch (it.kind) {
        case 'bolt': o.material.uniforms.k.value = (1 - k) ** 1.5 * (0.55 + 0.45 * Math.sin(it.t * 95)); break;
        case 'ring': o.scale.setScalar(it.size * (0.12 + (1 - (1 - k) ** 2.4) * 0.88)); o.material.opacity = it.alpha * (1 - k) ** 1.4; break;
        case 'shockdome': { const s = it.size * (0.1 + (1 - (1 - k) ** 2) * 0.9); o.scale.set(s, s * 0.6, s); o.material.uniforms.opacity.value = 0.55 * (1 - k); break; }
        case 'rad': o.material.opacity = 0.55 * Math.min(1, it.t) * Math.min(1, (it.life - it.t) / 2) * (0.75 + 0.25 * Math.sin(it.t * 6)); break;
        case 'raddome': o.material.uniforms.opacity.value = 0.5 * Math.min(1, it.t) * Math.min(1, (it.life - it.t) / 2) * (0.7 + 0.3 * Math.sin(it.t * 4)); break;
      }
    }
    for (let i = this.wrecks.length - 1; i >= 0; i--) {
      const w = this.wrecks[i];
      if (this._updateWreck(w, dt)) { this.scene.remove(w.root); this.wrecks.splice(i, 1); }
    }
    for (let i = this.burners.length - 1; i >= 0; i--) if (this._updateBurner(this.burners[i], dt)) this.burners.splice(i, 1);
    for (let i = this.emitters.length - 1; i >= 0; i--) if (this._updateEmitter(this.emitters[i], dt)) this.emitters.splice(i, 1);
    for (let i = this.trails.length - 1; i >= 0; i--) {
      const tr = this.trails[i];
      if (!tr.alive) { this.trails.splice(i, 1); continue; }
      this._emitTrail(tr, dt);
    }
    for (let i = this.scorches.length - 1; i >= 0; i--) {
      const s = this.scorches[i];
      s.t += dt;
      if (s.t > s.life) { this.scene.remove(s.obj); s.obj.material.dispose(); s.obj.geometry.dispose(); this.scorches.splice(i, 1); continue; }
      s.obj.material.uniforms.k.value = 0.9 * Math.min(1, (s.life - s.t) / 12);
    }
    this.chunks.update(dt, this);
    this.smoke.update(dt);
    this.fire.update(dt);
    LIGHTS.update(dt);
  }

  dispose() {
    for (const it of this.items) this.scene.remove(it.obj);
    for (const x of this.extra) x.dispose();
    this.extra = [];
    for (const s of this.scorches) this.scene.remove(s.obj);
    for (const w of this.wrecks) this.scene.remove(w.root);
    for (const r of this.rubbles) { this.scene.remove(r); r.dispose(); }
    this.wrecks = []; this.burners = []; this.emitters = []; this.rubbles = []; this.later = [];
    this.smoke.dispose(this.scene);
    this.fire.dispose(this.scene);
    this.chunks.dispose(this.scene);
    LIGHTS.clear();
    this.items = []; this.trails = []; this.scorches = [];
  }
}

// What a heavy hit leaves around its crater: clods and rock, small fires and
// smoke that rises from the hole for a while.
ACTS.crater = (fx, x, z, r) => {
  if (fx._wet(x, z)) return;
  fx._rubble(x, z, r * 0.95, Math.round((6 + r * 1.6) * Math.min(1, fx.quality)));
  for (let i = 0; i < 1 + r / 4; i++) {
    const a = Math.random() * 6.28, d = r * rnd(0.2, 1.3), bx = x + Math.cos(a) * d, bz = z + Math.sin(a) * d;
    if (!fx._wet(bx, bz)) fx._burn(bx, fx._ground(bx, bz) + 0.3, bz, rnd(0.7, 1.1) + r * 0.05, rnd(9, 16));
  }
};

// Repairs at work: green sparks rise from the unit, with a welder's flash.
ACTS.mend = (fx, x, y, z, r) => {
  for (let i = 0; i < 5 * fx.quality; i++) {
    const a = Math.random() * 6.28, d = r * rnd(0.15, 0.6);
    fx.fire.add({ x: x + Math.cos(a) * d, y: Math.max(0.3, y) + rnd(0.6, 2), z: z + Math.sin(a) * d, vy: rnd(1.6, 3.2), life: rnd(0.7, 1.2), s0: 0.42, s1: 0.12, c0: [0.35, 1, 0.45], c1: [0.1, 0.7, 0.3], a: 0.9, drag: 0.6, fin: 0.1 });
  }
  const a = Math.random() * 6.28, wx = x + Math.cos(a) * r * 0.35, wz = z + Math.sin(a) * r * 0.35, wy = Math.max(0.3, y) + 1.6;
  fx.fire.add({ x: wx, y: wy, z: wz, life: 0.12, s0: 1.1, s1: 0.7, c0: [0.75, 0.9, 1], soft: true, a: 0.9, fin: 0 });
  for (let i = 0; i < 3; i++) fx.fire.add({ x: wx, y: wy, z: wz, vx: rnd(-3, 3), vy: rnd(1, 4), vz: rnd(-3, 3), life: rnd(0.25, 0.5), s0: 0.13, s1: 0.05, c0: SPARK[0], c1: SPARK[1], grav: 14, streak: 0.04, fin: 0 });
};

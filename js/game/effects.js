// Visual effects: explosions with fire, sparks and smoke, missile launch
// clouds, billowing smoke trails, flares, water splashes, ship wakes, tracers
// and the nuclear blast. Particles are camera-facing quads drawn in two
// instanced batches (smoke and glowing fire), so hundreds cost two draw calls.

import * as THREE from 'three';

const flashGeo = new THREE.SphereGeometry(1, 12, 8);
const ballGeo = new THREE.SphereGeometry(1, 24, 16);
const domeGeo = new THREE.SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2);
const ringGeo = new THREE.RingGeometry(0.8, 1, 48).rotateX(-Math.PI / 2);
const thinRingGeo = new THREE.RingGeometry(0.93, 1, 64).rotateX(-Math.PI / 2);
const torusGeo = new THREE.TorusGeometry(1, 0.08, 8, 48).rotateX(Math.PI / 2);
const scorchGeo = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);
const discGeo = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
const rockGeo = new THREE.DodecahedronGeometry(1, 0);
const rockMat = new THREE.MeshLambertMaterial({ color: '#5f564c' });
const charMat = new THREE.MeshLambertMaterial({ color: '#2b2622' });

function softTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.35, 'rgba(255,255,255,0.75)');
  grd.addColorStop(0.7, 'rgba(255,255,255,0.22)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  // a little lumpiness so smoke doesn't look like perfect discs
  for (let i = 0; i < 26; i++) {
    const a = Math.random() * Math.PI * 2, r = 8 + Math.random() * 14;
    const x = 32 + Math.cos(a) * r, y = 32 + Math.sin(a) * r;
    const gg = g.createRadialGradient(x, y, 0, x, y, 9);
    gg.addColorStop(0, 'rgba(255,255,255,0.18)');
    gg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gg;
    g.fillRect(x - 9, y - 9, 18, 18);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function scorchTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(20,16,12,0.85)');
  grd.addColorStop(0.6, 'rgba(30,24,18,0.5)');
  grd.addColorStop(1, 'rgba(30,24,18,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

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

let SOFT = null, SCORCH = null, RADGLOW = null;

// One batch of billboard particles.
class Batch {
  constructor(scene, cap, additive) {
    SOFT ||= softTexture();
    this.cap = cap;
    this.n = 0;
    const N = cap;
    this.px = new Float32Array(N); this.py = new Float32Array(N); this.pz = new Float32Array(N);
    this.vx = new Float32Array(N); this.vy = new Float32Array(N); this.vz = new Float32Array(N);
    this.age = new Float32Array(N); this.life = new Float32Array(N);
    this.s0 = new Float32Array(N); this.s1 = new Float32Array(N);
    this.a0 = new Float32Array(N); this.fin = new Float32Array(N); this.drag = new Float32Array(N); this.grav = new Float32Array(N);
    this.r = new Float32Array(N); this.g = new Float32Array(N); this.b = new Float32Array(N);
    this.r1 = new Float32Array(N); this.g1 = new Float32Array(N); this.b1 = new Float32Array(N);
    this.rot = new Float32Array(N); this.vrot = new Float32Array(N);
    const geo = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    geo.index = quad.index;
    geo.setAttribute('position', quad.attributes.position);
    geo.setAttribute('uv', quad.attributes.uv);
    this.iPos = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.iCol = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.iSR = new THREE.InstancedBufferAttribute(new Float32Array(N * 2), 2).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iPos', this.iPos);
    geo.setAttribute('iCol', this.iCol);
    geo.setAttribute('iSR', this.iSR);
    geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: SOFT } },
      vertexShader: `
        attribute vec3 iPos; attribute vec4 iCol; attribute vec2 iSR;
        varying vec2 vUv; varying vec4 vCol;
        void main() {
          vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
          float s = sin(iSR.y), c = cos(iSR.y);
          vec2 p = position.xy;
          mv.xy += vec2(p.x * c - p.y * s, p.x * s + p.y * c) * iSR.x;
          gl_Position = projectionMatrix * mv;
          vUv = uv; vCol = iCol;
        }`,
      fragmentShader: `
        uniform sampler2D uMap; varying vec2 vUv; varying vec4 vCol;
        void main() {
          vec4 t = texture2D(uMap, vUv);
          float a = t.a * vCol.a;
          if (a < 0.004) discard;
          gl_FragColor = vec4(vCol.rgb * t.rgb, a);
        }`,
      transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 3 : 2;
    this.geo = geo;
    scene.add(this.mesh);
  }

  // o: { x,y,z, vx,vy,vz, life, s0, s1, a, c0:[r,g,b], c1, drag, grav, rot }
  add(o) {
    let i = this.n;
    if (i >= this.cap) i = Math.floor(Math.random() * this.cap); // overwrite a random old one
    else this.n++;
    this.px[i] = o.x; this.py[i] = o.y; this.pz[i] = o.z;
    this.vx[i] = o.vx || 0; this.vy[i] = o.vy || 0; this.vz[i] = o.vz || 0;
    this.age[i] = -1; this.life[i] = o.life; // -1: new, shown for at least one frame
    this.s0[i] = o.s0; this.s1[i] = o.s1 ?? o.s0;
    this.a0[i] = o.a ?? 1; this.fin[i] = o.fin ?? (o.life < 0.4 ? 0 : 0.1); // short flashes start fully visible
    this.drag[i] = o.drag ?? 0; this.grav[i] = o.grav ?? 0;
    const c0 = o.c0 || [1, 1, 1], c1 = o.c1 || c0;
    this.r[i] = c0[0]; this.g[i] = c0[1]; this.b[i] = c0[2];
    this.r1[i] = c1[0]; this.g1[i] = c1[1]; this.b1[i] = c1[2];
    this.rot[i] = o.rot ?? Math.random() * 6.28; this.vrot[i] = o.vrot ?? (Math.random() - 0.5) * 0.6;
  }

  _copy(d, s) {
    for (const a of ['px', 'py', 'pz', 'vx', 'vy', 'vz', 'age', 'life', 's0', 's1', 'a0', 'fin', 'drag', 'grav', 'r', 'g', 'b', 'r1', 'g1', 'b1', 'rot', 'vrot']) this[a][d] = this[a][s];
  }

  update(dt) {
    const P = this.iPos.array, C = this.iCol.array, S = this.iSR.array;
    for (let i = 0; i < this.n; i++) {
      this.age[i] = this.age[i] < 0 ? 0 : this.age[i] + dt;
      if (this.age[i] >= this.life[i]) { this.n--; if (i !== this.n) this._copy(i, this.n); i--; continue; }
      const k = this.age[i] / this.life[i];
      const dr = Math.max(0, 1 - this.drag[i] * dt);
      this.vx[i] *= dr; this.vz[i] *= dr; this.vy[i] = this.vy[i] * dr - this.grav[i] * dt;
      this.px[i] += this.vx[i] * dt; this.py[i] += this.vy[i] * dt; this.pz[i] += this.vz[i] * dt;
      this.rot[i] += this.vrot[i] * dt;
      P[i * 3] = this.px[i]; P[i * 3 + 1] = this.py[i]; P[i * 3 + 2] = this.pz[i];
      const f = this.fin[i];
      const fade = k < f ? k / f : 1 - (k - f) / (1 - f);
      C[i * 4] = this.r[i] + (this.r1[i] - this.r[i]) * k;
      C[i * 4 + 1] = this.g[i] + (this.g1[i] - this.g[i]) * k;
      C[i * 4 + 2] = this.b[i] + (this.b1[i] - this.b[i]) * k;
      C[i * 4 + 3] = this.a0[i] * fade;
      S[i * 2] = this.s0[i] + (this.s1[i] - this.s0[i]) * Math.sqrt(k);
      S[i * 2 + 1] = this.rot[i];
    }
    this.geo.instanceCount = this.n;
    for (const [att, w] of [[this.iPos, 3], [this.iCol, 4], [this.iSR, 2]]) {
      att.clearUpdateRanges();
      att.addUpdateRange(0, Math.max(1, this.n) * w);
      att.needsUpdate = true;
    }
  }

  dispose(scene) { scene.remove(this.mesh); this.geo.dispose(); this.mesh.material.dispose(); }
}

const rnd = (a, b) => a + Math.random() * (b - a);
const FIRE = [[1, 0.85, 0.45], [0.9, 0.3, 0.06]];
const SMOKE_DARK = [0.2, 0.19, 0.18];
const SMOKE_LIGHT = [0.86, 0.85, 0.83];

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.items = [];
    this.trails = [];
    this.smoke = new Batch(scene, 5200, false);
    this.fire = new Batch(scene, 3200, true);
    this.scorches = [];
    this.burners = []; // lasting fires: { x, y, z, size, t, life, acc }
    this.wrecks = []; // sinking ships, burning hulks, falling aircraft
    this.emitters = []; // nuclear cloud and radiation particle sources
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
    this.quality = 1;
  }

  _fx(name, x, y, z, size, kind) { this.onFx?.(name, x, y, z, size, kind); }

  explosion(x, y, z, size = 3, color = '#ffb347') {
    this.record?.('explosion', [x, y, z, size, color]);
    this._fx('explosion', x, y, z, size);
    const flash = new THREE.Mesh(flashGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
    flash.position.set(x, y, z);
    flash.scale.setScalar(size * 0.3);
    this.scene.add(flash);
    this.items.push({ obj: flash, t: 0, life: 0.25 + size * 0.02, kind: 'flash', size });
    const q = this.quality;
    const nFire = Math.min(28, 5 + size * 2.4) * q;
    for (let i = 0; i < nFire; i++) {
      const a = Math.random() * 6.28, up = Math.random();
      const sp = rnd(0.6, 1.6) * size;
      this.fire.add({ x, y: y + size * 0.1, z, vx: Math.cos(a) * sp * (1 - up * 0.5), vy: up * sp * 1.1, vz: Math.sin(a) * sp * (1 - up * 0.5), life: rnd(0.35, 0.8), s0: size * rnd(0.5, 0.9), s1: size * rnd(1.1, 1.8), c0: FIRE[0], c1: FIRE[1], a: 0.9, drag: 2.5 });
    }
    const nSpark = Math.min(24, 4 + size * 2) * q;
    for (let i = 0; i < nSpark; i++) {
      const a = Math.random() * 6.28, sp = rnd(1.5, 3.5) * size;
      this.fire.add({ x, y, z, vx: Math.cos(a) * sp, vy: rnd(0.5, 1.6) * sp, vz: Math.sin(a) * sp, life: rnd(0.4, 1.1), s0: rnd(0.25, 0.5) + size * 0.04, s1: 0.1, c0: [1, 0.9, 0.6], c1: [1, 0.4, 0.1], grav: 26, drag: 0.6 });
    }
    const nSmoke = Math.min(22, 4 + size * 1.8) * q;
    for (let i = 0; i < nSmoke; i++) {
      const a = Math.random() * 6.28, sp = rnd(0.15, 0.55) * size;
      const shade = rnd(0.12, 0.3);
      this.smoke.add({ x: x + Math.cos(a) * size * 0.3, y: y + rnd(0, size * 0.4), z: z + Math.sin(a) * size * 0.3, vx: Math.cos(a) * sp, vy: rnd(1.5, 4) + size * 0.25, vz: Math.sin(a) * sp, life: rnd(2.2, 4.5) + size * 0.12, s0: size * rnd(0.6, 1), s1: size * rnd(2.2, 3.4), c0: [shade + 0.1, shade + 0.08, shade + 0.05], c1: [shade + 0.25, shade + 0.24, shade + 0.22], a: 0.75, drag: 0.8 });
    }
    if (size > 5) {
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#ffe2b0', transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }));
      ring.position.set(x, Math.max(y - size * 0.3, 0.3) + 0.3, z);
      this.scene.add(ring);
      this.items.push({ obj: ring, t: 0, life: 0.8, kind: 'ring', size });
    }
    if (y < 30 && size >= 2.5) this.scorch(x, z, size * 0.8);
  }

  scorch(x, z, r) {
    SCORCH ||= scorchTexture();
    if (this.scorches.length > 60) { const old = this.scorches.shift(); this.scene.remove(old.obj); old.obj.material.dispose(); }
    const m = new THREE.Mesh(scorchGeo, new THREE.MeshBasicMaterial({ map: SCORCH, transparent: true, opacity: 0.8, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
    m.position.set(x, (this.heightAt ? this.heightAt(x, z) : 0) + 0.25, z);
    m.scale.setScalar(r);
    m.renderOrder = 1;
    m.userData.ground = true;
    this.scene.add(m);
    this.scorches.push({ obj: m, t: 0, life: 40 });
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
      const ring = new THREE.Mesh(thinRingGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
      ring.position.set(x, g + 1, z);
      this.scene.add(ring);
      this.items.push({ obj: ring, t: -delay, life: 3.2, kind: 'shock', size: radius * mul * 0.55 });
      const dome = new THREE.Mesh(domeGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
      dome.position.set(x, g, z);
      this.scene.add(dome);
      this.items.push({ obj: dome, t: -delay, life: 1.6, kind: 'shockdome', size: radius * mul * 0.4 });
      this.later.push({ t: delay, fn: () => { this.onShock?.(x, z, radius * mul * 0.55, 0.8); this.onShake?.(x, z, 0.8, 1.5); this.onFlash?.(0.45); this._fx('explosion', x, g, z, 12); } });
    }
    // a second fireball flash and a ring of fires further out
    const flash2 = new THREE.Mesh(ballGeo, new THREE.MeshBasicMaterial({ color: '#fff1c4', transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending }));
    flash2.position.set(x, g + radius * 0.35, z);
    this.scene.add(flash2);
    this.items.push({ obj: flash2, t: -0.35, life: 1.4, kind: 'nflash', size: radius * 1.3 });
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
      this.smoke.add({ x: x + Math.cos(a) * r, y: 0.15, z: z + Math.sin(a) * r, vy: rnd(0.3, 0.9), life: rnd(0.8, 1.6), s0: rnd(0.4, 0.8), s1: rnd(1, 1.8), c0: [0.88, 0.97, 1], a: 0.85, drag: 0.4 });
    }
  }

  _nuke(x, y, z, radius, k = 1) {
    this._fx('nuke', x, y, z, radius);
    const q = this.quality;
    const g = Math.max(0, y);
    this.onFlash?.(1);
    this.onShake?.(x, z, 1, 4 * k);
    this.onShock?.(x, z, radius * 3.2, 1);
    // blinding flash
    const flash = new THREE.Mesh(ballGeo, new THREE.MeshBasicMaterial({ color: '#fffbe8', transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending }));
    flash.position.set(x, g + radius * 0.2, z);
    this.scene.add(flash);
    this.items.push({ obj: flash, t: 0, life: 1.1, kind: 'nflash', size: radius });
    // fireball that rises and darkens into the cap
    const ball = new THREE.Mesh(ballGeo, new THREE.MeshBasicMaterial({ color: '#ffd27a', transparent: true, opacity: 1, depthWrite: false, blending: THREE.AdditiveBlending }));
    ball.position.set(x, g + radius * 0.25, z);
    this.scene.add(ball);
    this.items.push({ obj: ball, t: 0, life: 5, kind: 'fireball', size: radius, base: g });
    // solid body of the cap and stem under the particles
    const capMat = new THREE.MeshLambertMaterial({ color: '#8a6a52', emissive: '#c2531a', transparent: true, opacity: 0.85, depthWrite: false });
    const cap = new THREE.Mesh(ballGeo, capMat);
    cap.position.set(x, g, z);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.1, radius * 0.2, 1, 16, 1, true), new THREE.MeshLambertMaterial({ color: '#9b7c62', emissive: '#7a3a12', transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide }));
    stem.position.set(x, g, z);
    this.scene.add(stem, cap);
    this.items.push({ obj: stem, t: 0, life: 14, kind: 'stem', radius, base: g });
    this.items.push({ obj: cap, t: 0, life: 14, kind: 'cap', radius, base: g });
    // condensation (Wilson) ring around the stem
    const wilson = new THREE.Mesh(torusGeo, new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0, depthWrite: false }));
    wilson.position.set(x, g + radius * 0.6, z);
    this.scene.add(wilson);
    this.items.push({ obj: wilson, t: 0, life: 4.5, kind: 'wilson', size: radius, base: g });
    // ground shockwave rings
    for (const [delay, life, mul, col] of [[0, 2.4, 4.2, '#fff5d6'], [0.25, 3.2, 3.2, '#d9c7a8']]) {
      const ring = new THREE.Mesh(thinRingGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }));
      ring.position.set(x, g + 0.8, z);
      this.scene.add(ring);
      this.items.push({ obj: ring, t: -delay, life, kind: 'shock', size: radius * mul });
    }
    // base surge: dust racing out along the ground
    for (let i = 0; i < 160 * q; i++) {
      const a = Math.random() * 6.28, sp = rnd(25, 75);
      const shade = rnd(0.42, 0.6);
      this.smoke.add({ x: x + Math.cos(a) * radius * 0.2, y: g + rnd(0.5, 4), z: z + Math.sin(a) * radius * 0.2, vx: Math.cos(a) * sp, vy: rnd(0, 3), vz: Math.sin(a) * sp, life: rnd(5, 9), s0: radius * 0.18, s1: radius * rnd(0.55, 0.85), c0: [shade + 0.1, shade, shade - 0.08], c1: [shade - 0.05, shade - 0.06, shade - 0.08], a: 0.55, drag: 0.85, fin: 0.02 });
    }
    // the mushroom cloud: a particle source that feeds the stem and the rolling cap
    this.emitters.push({ kind: 'mushroom', x, z, g, radius, t: 0, life: 7, acc: 0 });
    // burning debris and fires across the blast zone
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * 6.28, r = rnd(0.25, 0.9) * radius;
      const fx = x + Math.cos(a) * r, fz = z + Math.sin(a) * r;
      this._burn(fx, (this.heightAt ? this.heightAt(fx, fz) : 0) + 0.5, fz, rnd(2, 4), 10);
    }
    this.scorch(x, z, radius * 1.6);
    // crater and rubble, then the lingering radiation
    this.onCrater?.(x, z, radius * 0.45);
    this._rubble(x, z, radius * 0.45, 90 * k);
    this._radiation(x, z, radius * 1.3, 10 * k);
  }

  // Conventional heavy blast (ballistic, MIRV, HPM): a jolt and a pressure wave.
  quake(x, z, strength, radius) {
    this.record?.('quake', [x, z, strength, radius]);
    this.onShake?.(x, z, strength, 0.8 + strength * 2);
    this.onShock?.(x, z, radius, strength);
  }

  _radiation(x, z, r, life) {
    RADGLOW ||= glowTexture('rgba(150,255,90,0.85)', 'rgba(70,200,40,0.3)');
    const gy = (this.heightAt ? this.heightAt(x, z) : 0) + 1;
    const disc = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ map: RADGLOW, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    disc.position.set(x, gy, z);
    disc.scale.setScalar(r);
    disc.renderOrder = 1;
    const dome = new THREE.Mesh(domeGeo, new THREE.MeshBasicMaterial({ color: '#7dff5a', transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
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
      ps.set(rx, (this.heightAt ? this.heightAt(rx, rz) : 0) + size * 0.3, rz);
      qt.setFromEuler(e.set(Math.random() * 3, Math.random() * 3, Math.random() * 3));
      sc.set(size, size * rnd(0.5, 1), size * rnd(0.7, 1.2));
      inst.setMatrixAt(i, m.compose(ps, qt, sc));
    }
    inst.castShadow = true;
    this.scene.add(inst);
    this.rubbles.push(inst);
    if (this.rubbles.length > 6) { const old = this.rubbles.shift(); this.scene.remove(old); old.dispose(); }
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
  // burn for 10 s), 'collapse' (buildings fall in and burn), 'fall' (aircraft
  // spin down trailing fire until they hit the ground or the sea).
  wreck(kind, x, y, z, heading, bank, size, defId, owner, speed = 0) {
    this.record?.('wreck', [kind, x, y, z, heading, bank, size, defId, owner, speed]);
    const model = this.modelFor?.(defId, owner);
    if (!model) { if (kind !== 'fall') this._burn(x, y, z, size, 10); return; }
    if (kind === 'burn' || kind === 'collapse') model.traverse((o) => { if (o.isMesh) o.material = charMat; });
    const root = new THREE.Group();
    root.position.set(x, y, z);
    model.rotation.y = -heading;
    root.add(model);
    this.scene.add(root);
    const w = { kind, root, model, t: 0, x, y, z, heading, size, speed, vy: 0, roll: bank || 0, spin: rnd(1.5, 3) * (Math.random() < 0.5 ? -1 : 1), acc: 0, list: rnd(-1, 1) };
    w.life = kind === 'sink' ? 9 : kind === 'fall' ? 12 : kind === 'collapse' ? 12 : 10.5;
    if (kind === 'burn' || kind === 'collapse') this._burn(x, y + (kind === 'collapse' ? 1.5 : 0.8), z, kind === 'collapse' ? size * 0.55 : size * 0.6, 10);
    this.wrecks.push(w);
    if (this.wrecks.length > 50) { const old = this.wrecks.shift(); this.scene.remove(old.root); }
  }

  _updateWreck(w, dt) {
    w.t += dt;
    const k = w.t / w.life;
    const m = w.model;
    if (w.kind === 'sink') {
      // lists over, bow rises, then slides under in a ring of foam and oil
      const sinkK = Math.max(0, (w.t - 1.2) / (w.life - 1.2));
      w.root.position.y = -sinkK * sinkK * w.size * 3.2;
      m.rotation.x = w.list * Math.min(1, w.t / 3) * 0.5;
      m.rotation.z = Math.min(1, w.t / 5) * 0.45;
      w.acc += dt;
      if (w.acc > 0.12) {
        w.acc = 0;
        const ox = w.x + rnd(-1, 1) * w.size, oz = w.z + rnd(-1, 1) * w.size;
        this.smoke.add({ x: ox, y: 0.4, z: oz, vx: rnd(-0.5, 0.5), vy: rnd(0.8, 2), vz: rnd(-0.5, 0.5), life: rnd(1, 2), s0: w.size * 0.3, s1: w.size * 0.8, c0: [0.95, 0.98, 1], a: 0.6, drag: 1 });
        if (w.t < 5) {
          this.smoke.add({ x: ox, y: 2, z: oz, vy: rnd(2, 4), life: rnd(3, 6), s0: w.size * 0.5, s1: w.size * 2, c0: [0.12, 0.11, 0.1], c1: [0.3, 0.29, 0.28], a: 0.6, drag: 0.3 });
          this.fire.add({ x: ox, y: 1.5, z: oz, vy: rnd(1, 3), life: rnd(0.4, 0.8), s0: w.size * 0.4, s1: w.size * 0.7, c0: FIRE[0], c1: FIRE[1], a: 0.85 });
        }
      }
    } else if (w.kind === 'fall') {
      // keeps flying forward, nose drops, spins and burns until impact
      const ground = this.heightAt ? this.heightAt(w.root.position.x, w.root.position.z) : 0;
      const sp = Math.max(8, w.speed * 0.8);
      w.vy -= 16 * dt;
      w.root.position.x += Math.cos(w.heading) * sp * dt;
      w.root.position.z += Math.sin(w.heading) * sp * dt;
      w.root.position.y += w.vy * dt;
      w.roll += w.spin * dt;
      m.rotation.x = w.roll;
      m.rotation.z = Math.max(-1.1, w.vy / 30);
      w.acc += dt;
      const p = w.root.position;
      if (w.acc > 0.03) {
        w.acc = 0;
        this.fire.add({ x: p.x, y: p.y, z: p.z, vx: rnd(-1, 1), vy: rnd(0, 1), vz: rnd(-1, 1), life: rnd(0.3, 0.6), s0: w.size * 0.5 + 1, s1: w.size * 0.3 + 0.6, c0: FIRE[0], c1: FIRE[1], a: 0.9, fin: 0 });
        this.smoke.add({ x: p.x, y: p.y, z: p.z, vx: rnd(-0.6, 0.6), vy: rnd(0.2, 1), vz: rnd(-0.6, 0.6), life: rnd(2.5, 4.5), s0: 1.2, s1: 4.5, c0: [0.1, 0.09, 0.09], c1: [0.32, 0.3, 0.29], a: 0.7, drag: 0.4, fin: 0 });
      }
      if (p.y <= Math.max(0, ground) + 0.5 || w.t > w.life - 0.1) {
        const rec = this.record; this.record = null;
        if (ground < 0) this.splash(p.x, p.z, 3.5);
        else { this.explosion(p.x, ground + 1, p.z, 4); this._burn(p.x, ground + 0.5, p.z, 2.6, 10); }
        this.record = rec;
        w.t = w.life;
      }
    } else if (w.kind === 'collapse') {
      const c = Math.min(1, w.t / 1.6);
      m.scale.y = 1 - c * 0.78;
      m.rotation.z = c * 0.08 * w.list;
      if (w.t > w.life - 2) w.root.position.y = w.y - (w.t - (w.life - 2)) * 1.5;
    } else {
      // burning hulk, settling into the ground at the end
      if (w.t > w.life - 1.5) w.root.position.y = w.y - (w.t - (w.life - 1.5)) * w.size * 0.6;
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
      const top = em.g + R * 1.5 * (1 - Math.exp(-em.t / 1.6));
      const capR = R * (0.25 + 0.4 * (1 - Math.exp(-em.t / 2.2)));
      const hot = Math.max(0, 1 - em.t / 4);
      // rolling cap: a torus of billows that turns from fire to dust
      for (let i = 0; i < 26 * q; i++) {
        const a = Math.random() * 6.28, b = Math.random() * 6.28;
        const tube = capR * 0.45;
        const rr = capR + Math.cos(b) * tube;
        const px = em.x + Math.cos(a) * rr, pz = em.z + Math.sin(a) * rr, py = top + Math.sin(b) * tube * 0.7;
        const out = rnd(0.5, 2);
        const c0 = hot > 0.3 ? [1, 0.55 + hot * 0.3, 0.25] : [0.62, 0.5, 0.4];
        const shade = rnd(0.34, 0.5);
        this.smoke.add({ x: px, y: py, z: pz, vx: Math.cos(a) * out, vy: rnd(0.5, 2) + Math.sin(b) * 1.5, vz: Math.sin(a) * out, life: rnd(7, 11), s0: R * 0.22, s1: R * rnd(0.45, 0.7), c0, c1: [shade + 0.08, shade, shade - 0.06], a: 0.7, drag: 0.4, fin: 0.04 });
      }
      // glowing heart of the cap while it is hot
      if (hot > 0) for (let i = 0; i < 6 * q; i++) this.fire.add({ x: em.x + rnd(-1, 1) * capR * 0.6, y: top + rnd(-0.3, 0.3) * capR * 0.4, z: em.z + rnd(-1, 1) * capR * 0.6, vy: rnd(0, 2), life: rnd(0.6, 1.2), s0: R * 0.25, s1: R * 0.4, c0: [1, 0.7, 0.3], c1: [0.8, 0.2, 0.05], a: 0.5 * hot });
      // the stem: dust and smoke sucked up from the ground
      for (let i = 0; i < 12 * q; i++) {
        const h = Math.random();
        const sr = R * (0.08 + 0.12 * (1 - h));
        const a = Math.random() * 6.28;
        const shade = rnd(0.4, 0.55);
        this.smoke.add({ x: em.x + Math.cos(a) * sr, y: em.g + h * (top - em.g) * 0.95, z: em.z + Math.sin(a) * sr, vx: -Math.cos(a) * 0.6, vy: rnd(3, 7), vz: -Math.sin(a) * 0.6, life: rnd(4, 7), s0: R * 0.12, s1: R * 0.3, c0: hot > 0.5 && h < 0.3 ? [1, 0.6, 0.3] : [shade + 0.1, shade + 0.04, shade - 0.04], c1: [shade, shade - 0.02, shade - 0.05], a: 0.55, drag: 0.4, fin: 0.05 });
      }
    } else if (em.kind === 'rad') {
      if (em.acc < 0.08) return em.t >= em.life;
      em.acc = 0;
      const fade = Math.min(1, (em.life - em.t) / 2);
      for (let i = 0; i < 6 * q; i++) {
        const a = Math.random() * 6.28, d = Math.sqrt(Math.random()) * R;
        this.fire.add({ x: em.x + Math.cos(a) * d, y: em.g + rnd(0, 3), z: em.z + Math.sin(a) * d, vy: rnd(1.5, 4), life: rnd(1, 2), s0: rnd(0.8, 1.6), s1: 0.3, c0: [0.5, 1, 0.3], c1: [0.2, 0.7, 0.1], a: 0.8 * fade });
      }
    }
    return em.t >= em.life;
  }

  _updateBurner(b, dt) {
    b.t += dt;
    b.acc += dt;
    if (b.acc > 0.07) {
      b.acc = 0;
      const fade = Math.min(1, (b.life - b.t) / 2.5);
      const s = b.size;
      this.fire.add({ x: b.x + rnd(-0.4, 0.4) * s, y: b.y, z: b.z + rnd(-0.4, 0.4) * s, vx: rnd(-0.5, 0.5), vy: rnd(1.5, 3.5) * (0.5 + s * 0.2), vz: rnd(-0.5, 0.5), life: rnd(0.4, 0.9), s0: s * rnd(0.6, 1), s1: s * 0.3, c0: [1, 0.78, 0.35], c1: [0.95, 0.25, 0.05], a: 0.9 * fade, drag: 1 });
      if (Math.random() < 0.6) this.smoke.add({ x: b.x + rnd(-0.3, 0.3) * s, y: b.y + s * 0.8, z: b.z + rnd(-0.3, 0.3) * s, vx: rnd(-0.4, 0.4) + 0.6, vy: rnd(2, 4), vz: rnd(-0.4, 0.4), life: rnd(3, 5), s0: s * 0.7, s1: s * 2.6, c0: [0.14, 0.13, 0.12], c1: [0.34, 0.33, 0.32], a: 0.55 * fade, drag: 0.3 });
      if (Math.random() < 0.15) this.fire.add({ x: b.x, y: b.y + s * 0.3, z: b.z, vx: rnd(-3, 3), vy: rnd(3, 7), vz: rnd(-3, 3), life: rnd(0.6, 1.2), s0: 0.35, s1: 0.1, c0: [1, 0.9, 0.6], c1: [1, 0.4, 0.1], grav: 12 });
    }
    return b.t >= b.life;
  }

  tracer(from, to, color = '#ffe08a', kind = 'gun') {
    this.record?.('tracer', [from.x, from.y, from.z, to.x, to.y, to.z, color, kind]);
    this._tracer(from, to, color, kind);
  }

  _tracer(from, to, color, kind) {
    if (kind === 'ciws') {
      // radar-guided close-in gun: a stream of rounds
      this._fx('gun', from.x, from.y, from.z, 1.4, 'ciws');
      for (let i = 0; i < 3; i++) {
        const t = to.clone().add(new THREE.Vector3(rnd(-1.5, 1.5), rnd(-1, 1), rnd(-1.5, 1.5)));
        const g = new THREE.BufferGeometry().setFromPoints([from.clone(), t]);
        const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: '#ffd9a0', transparent: true, opacity: 0.95 }));
        this.scene.add(l);
        this.items.push({ obj: l, t: -i * 0.03, life: 0.1, kind: 'line' });
      }
      this.fire.add({ x: from.x, y: from.y, z: from.z, life: 0.08, s0: 1.8, s1: 1, c0: [1, 0.85, 0.5], a: 1 });
      this.fire.add({ x: to.x, y: to.y, z: to.z, life: 0.2, s0: 1.2, s1: 2, c0: [1, 0.8, 0.45], c1: [0.5, 0.3, 0.2], a: 0.7 });
      return;
    }
    this._fx(kind === 'flak' ? 'flak' : 'gun', from.x, from.y, from.z, 1, kind);
    const g = new THREE.BufferGeometry().setFromPoints([from.clone(), to.clone()]);
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 }));
    this.scene.add(l);
    this.items.push({ obj: l, t: 0, life: 0.09, kind: 'line' });
    this.fire.add({ x: from.x, y: from.y, z: from.z, life: 0.07, s0: 1.4, s1: 0.8, c0: [1, 0.9, 0.55], a: 0.9 });
    if (kind === 'flak') this.fire.add({ x: to.x, y: to.y, z: to.z, life: 0.25, s0: 1.6, s1: 2.4, c0: [1, 0.8, 0.5], c1: [0.4, 0.3, 0.25], a: 0.7 });
    else if (Math.random() < 0.5) this.smoke.add({ x: to.x, y: to.y, z: to.z, vy: 1.5, life: 0.7, s0: 0.8, s1: 2, c0: [0.55, 0.5, 0.45], a: 0.5 });
  }

  muzzle(p, size = 0.8, kind = 'shell') {
    this.record?.('muzzle', [p.x, p.y, p.z, size, kind]);
    this._fx('cannon', p.x, p.y, p.z, size, kind);
    this.fire.add({ x: p.x, y: p.y, z: p.z, life: 0.12, s0: size * 2.5, s1: size * 3.5, c0: [1, 0.85, 0.5], c1: [1, 0.4, 0.1], a: 1 });
    for (let i = 0; i < 4; i++) this.smoke.add({ x: p.x, y: p.y, z: p.z, vx: rnd(-1.5, 1.5), vy: rnd(0.5, 2), vz: rnd(-1.5, 1.5), life: rnd(0.8, 1.6), s0: size, s1: size * 3, c0: SMOKE_LIGHT, c1: [0.6, 0.6, 0.58], a: 0.45, drag: 1.5 });
  }

  // Launch: blast of fire and a rolling cloud of exhaust smoke.
  launch(from, kind, nuclear = false) {
    const big = kind === 'ballistic' || kind === 'mirv' || kind === 'hpm';
    this._fx('launch', from.x, from.y, from.z, big ? 3 : kind === 'cruise' ? 2 : 1, nuclear ? 'nuclear' : kind);
    const n = big ? 34 : kind === 'cruise' ? 16 : kind === 'sam' || kind === 'abm' ? 12 : 5;
    const sz = big ? 4 : kind === 'cruise' ? 2.6 : 1.6;
    const gy = Math.max(0, from.y - 3);
    for (let i = 0; i < n * this.quality; i++) {
      const a = Math.random() * 6.28, sp = rnd(2, 9) * (big ? 1.4 : 0.8);
      this.smoke.add({ x: from.x, y: gy + rnd(0, 1.5), z: from.z, vx: Math.cos(a) * sp, vy: rnd(0.3, 2.5), vz: Math.sin(a) * sp, life: rnd(3, big ? 7 : 4), s0: sz, s1: sz * rnd(3, 4.5), c0: SMOKE_LIGHT, c1: [0.7, 0.69, 0.67], a: 0.7, drag: 0.9 });
    }
    for (let i = 0; i < (big ? 12 : 5); i++) this.fire.add({ x: from.x, y: gy + 1, z: from.z, vx: rnd(-3, 3), vy: rnd(0, 6), vz: rnd(-3, 3), life: rnd(0.25, 0.5), s0: sz * 1.2, s1: sz * 2, c0: FIRE[0], c1: FIRE[1], a: 0.9, drag: 2 });
  }

  // Smoke trail that follows a projectile's object, with a bright exhaust.
  trail(obj, kind = 'missile', nuclear = false) {
    const heavy = kind === 'ballistic' || kind === 'mirv';
    const tr = {
      obj, kind, alive: true, visible: true, acc: 0, last: obj.position.clone(),
      every: heavy ? 0.022 : kind === 'cruise' ? 0.035 : kind === 'warhead' ? 0.03 : 0.03,
      size: heavy ? 1.8 : kind === 'cruise' ? 1.1 : kind === 'warhead' ? 0.9 : kind === 'hpm' ? 0.9 : 0.7,
      life: heavy ? 6 : kind === 'cruise' ? 3 : kind === 'hpm' ? 1.6 : 2.2,
      color: nuclear ? [0.95, 0.93, 0.85] : kind === 'rocket' ? [0.75, 0.72, 0.68] : kind === 'hpm' ? [0.85, 0.88, 1] : SMOKE_LIGHT,
    };
    this.trails.push(tr);
    return tr;
  }

  _emitTrail(tr, dt) {
    const p = tr.obj.position;
    tr.acc += dt;
    if (tr.visible) {
      // exhaust flame at the tail
      this.fire.add({ x: p.x, y: p.y, z: p.z, life: 0.08, s0: tr.size * 1.8, s1: tr.size * 0.8, c0: [1, 0.85, 0.5], c1: [1, 0.45, 0.1], a: 0.95 });
      // Spread puffs evenly along the path flown since the last frame, so a fast
      // missile at a low frame rate still leaves a continuous trail.
      const dx = p.x - tr.last.x, dy = p.y - tr.last.y, dz = p.z - tr.last.z;
      const dist = Math.hypot(dx, dy, dz);
      const byTime = Math.floor(tr.acc / tr.every);
      const n = Math.min(12, Math.max(byTime, Math.ceil(dist / (tr.size * 0.9))));
      if (n > 0) tr.acc -= byTime * tr.every;
      for (let j = 1; j <= n; j++) {
        const k = j / n;
        this.smoke.add({
          x: tr.last.x + dx * k + rnd(-0.2, 0.2), y: tr.last.y + dy * k, z: tr.last.z + dz * k + rnd(-0.2, 0.2),
          vx: rnd(-0.4, 0.4), vy: rnd(0.1, 0.6), vz: rnd(-0.4, 0.4), life: tr.life * rnd(0.8, 1.2), s0: tr.size, s1: tr.size * rnd(3.5, 5),
          c0: tr.color, c1: [tr.color[0] * 0.85, tr.color[1] * 0.85, tr.color[2] * 0.85], a: 0.55, drag: 0.5, fin: 0,
        });
      }
      if (dist > 0.01) this.fire.add({ x: p.x - dx * 0.25, y: p.y - dy * 0.25, z: p.z - dz * 0.25, life: 0.1, s0: tr.size * 1.3, s1: tr.size * 0.5, c0: [1, 0.7, 0.3], c1: [1, 0.35, 0.05], a: 0.8 });
    }
    tr.acc = Math.min(tr.acc, tr.every);
    tr.last.copy(p);
  }

  flares(x, y, z) {
    this.record?.('flares', [x, y, z]);
    this._fx('flares', x, y, z, 1);
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * 6.28;
      this.fire.add({ x, y, z, vx: Math.cos(a) * rnd(4, 9), vy: rnd(-2, 3), vz: Math.sin(a) * rnd(4, 9), life: rnd(1.6, 2.4), s0: 2.4, s1: 1.2, c0: [1, 0.95, 0.8], c1: [1, 0.55, 0.2], grav: 5, drag: 0.8 });
      for (let k = 0; k < 3; k++) this.smoke.add({ x: x + rnd(-2, 2), y: y - k, z: z + rnd(-2, 2), vy: -1, life: 2.5, s0: 0.8, s1: 2.5, c0: [0.9, 0.9, 0.9], a: 0.35 });
    }
  }

  puff(x, y, z, size = 2) {
    this.record?.('puff', [x, y, z, size]);
    for (let i = 0; i < 8; i++) this.smoke.add({ x, y, z, vx: rnd(-2, 2), vy: rnd(-0.5, 1.5), vz: rnd(-2, 2), life: rnd(1.5, 3), s0: size, s1: size * 3, c0: SMOKE_LIGHT, a: 0.6, drag: 1 });
    this.fire.add({ x, y, z, life: 0.15, s0: size * 2, s1: size * 3, c0: [1, 0.9, 0.6], a: 0.9 });
  }

  splash(x, z, size = 2) {
    this.record?.('splash', [x, z, size]);
    this._fx('splash', x, 0, z, size);
    for (let i = 0; i < 14 + size * 2; i++) {
      const a = Math.random() * 6.28, sp = rnd(0.5, 2) * size;
      this.smoke.add({ x, y: 0.3, z, vx: Math.cos(a) * sp * 0.4, vy: rnd(2, 5) * size * 0.8, vz: Math.sin(a) * sp * 0.4, life: rnd(0.8, 1.6), s0: size * 0.5, s1: size * 1.4, c0: [0.92, 0.96, 1], a: 0.8, grav: 18 + size * 3, drag: 0.3 });
    }
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#e6f6ff', transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }));
    ring.position.set(x, 0.25, z);
    this.scene.add(ring);
    this.items.push({ obj: ring, t: 0, life: 1.2, kind: 'ring', size: size * 1.2 });
  }

  sink(x, z, size) {
    this.record?.('sink', [x, z, size]);
    this._fx('sink', x, 0, z, size);
    const rec = this.record; this.record = null;
    this.explosion(x, 2, z, size);
    this.splash(x, z, size * 0.8);
    this.record = rec;
    for (let i = 0; i < 16; i++) this.smoke.add({ x: x + rnd(-3, 3), y: 1, z: z + rnd(-3, 3), vy: rnd(2, 4), life: rnd(5, 9), s0: size * 0.6, s1: size * 2.5, c0: [0.15, 0.14, 0.13], c1: [0.35, 0.34, 0.33], a: 0.6, drag: 0.2 });
  }

  wake(x, z, size) {
    this.smoke.add({ x, y: 0.25, z, vx: rnd(-0.6, 0.6), vz: rnd(-0.6, 0.6), life: rnd(1.6, 2.6), s0: size, s1: size * 2.6, c0: [0.95, 0.98, 1], a: 0.45, drag: 0.5 });
  }

  // Replay effects that the Rivals host sent.
  replay(name, a) {
    const V = THREE.Vector3;
    switch (name) {
      case 'explosion': this.explosion(a[0], a[1], a[2], a[3], a[4]); break;
      case 'nuke': this.nuke(a[0], a[1], a[2], a[3]); break;
      case 'hbomb': this.hbomb(a[0], a[1], a[2], a[3]); break;
      case 'tracer': this._tracer(new V(a[0], a[1], a[2]), new V(a[3], a[4], a[5]), a[6], a[7]); break;
      case 'muzzle': this.muzzle(new V(a[0], a[1], a[2]), a[3], a[4]); break;
      case 'flares': this.flares(a[0], a[1], a[2]); break;
      case 'puff': this.puff(a[0], a[1], a[2], a[3]); break;
      case 'splash': this.splash(a[0], a[1], a[2]); break;
      case 'sink': this.sink(a[0], a[1], a[2]); break;
      case 'burn': this._burn(a[0], a[1], a[2], a[3], a[4]); break;
      case 'wreck': this.wreck(a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7], a[8], a[9]); break;
      case 'quake': this.quake(a[0], a[1], a[2], a[3]); break;
    }
  }

  update(dt) {
    for (let i = this.later.length - 1; i >= 0; i--) {
      const l = this.later[i];
      l.t -= dt;
      if (l.t <= 0) { this.later.splice(i, 1); l.fn(); }
    }
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.t += dt;
      const k = it.t / it.life;
      if (k >= 1) {
        this.scene.remove(it.obj);
        if (it.obj.material) it.obj.material.dispose();
        if (it.kind === 'line' || it.kind === 'stem') it.obj.geometry.dispose();
        this.items.splice(i, 1);
        continue;
      }
      const o = it.obj;
      if (it.t < 0) { o.visible = false; continue; }
      o.visible = true;
      switch (it.kind) {
        case 'flash': o.scale.setScalar(it.size * (0.3 + k * 0.9)); o.material.opacity = 0.9 * (1 - k); break;
        case 'ring': o.scale.setScalar(it.size * (0.2 + k * 1.8)); o.material.opacity = 0.7 * (1 - k); break;
        case 'line': o.material.opacity = 0.9 * (1 - k); break;
        case 'stem': {
          const top = it.radius * 1.5 * (1 - Math.exp(-it.t / 1.6));
          o.scale.set(1, Math.max(0.1, top), 1); o.position.y = it.base + top / 2;
          o.material.opacity = 0.75 * (1 - k * k) * Math.min(1, it.t * 2);
          o.material.emissive.setRGB(0.48 * Math.max(0, 1 - it.t / 3), 0.23 * Math.max(0, 1 - it.t / 3), 0.07 * Math.max(0, 1 - it.t / 3));
          break;
        }
        case 'cap': {
          const top = it.radius * 1.5 * (1 - Math.exp(-it.t / 1.6));
          const r = it.radius * (0.22 + 0.36 * (1 - Math.exp(-it.t / 2.2)));
          o.position.y = it.base + top; o.scale.set(r, r * 0.5, r);
          o.material.opacity = 0.85 * (1 - k * k) * Math.min(1, it.t * 1.5);
          const hot = Math.max(0, 1 - it.t / 3.5);
          o.material.emissive.setRGB(0.76 * hot, 0.33 * hot, 0.1 * hot);
          break;
        }
        case 'nflash': o.scale.setScalar(it.size * (0.3 + Math.min(1, k * 4) * 0.9)); o.material.opacity = k < 0.15 ? 1 : Math.max(0, 1 - (k - 0.15) / 0.85); break;
        case 'fireball': {
          const r = it.size * (0.25 + 0.2 * Math.min(1, it.t * 1.5));
          o.scale.setScalar(r);
          o.position.y = it.base + r + it.size * 0.9 * (1 - Math.exp(-it.t / 1.4));
          o.material.color.setRGB(1, 0.85 - k * 0.5, 0.5 - k * 0.45);
          o.material.opacity = Math.max(0, 1 - k * 1.1);
          break;
        }
        case 'wilson': {
          const a = Math.min(1, it.t / 0.8) * Math.max(0, 1 - (it.t - 1) / 3.5);
          o.scale.setScalar(it.size * (0.3 + k * 1.1));
          o.position.y = it.base + it.size * (0.55 + k * 0.4);
          o.material.opacity = 0.75 * a;
          break;
        }
        case 'shock': o.scale.setScalar(it.size * (0.05 + (1 - (1 - k) ** 2) * 0.95)); o.material.opacity = 0.85 * (1 - k); break;
        case 'shockdome': { const s = it.size * (0.1 + (1 - (1 - k) ** 2) * 0.9); o.scale.set(s, s * 0.35, s); o.material.opacity = 0.32 * (1 - k); break; }
        case 'rad': o.material.opacity = 0.55 * Math.min(1, it.t) * Math.min(1, (it.life - it.t) / 2) * (0.75 + 0.25 * Math.sin(it.t * 6)); break;
        case 'raddome': o.material.opacity = 0.12 * Math.min(1, it.t) * Math.min(1, (it.life - it.t) / 2) * (0.7 + 0.3 * Math.sin(it.t * 4)); break;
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
      if (s.t > s.life) { this.scene.remove(s.obj); s.obj.material.dispose(); this.scorches.splice(i, 1); continue; }
      s.obj.material.opacity = 0.8 * Math.min(1, (s.life - s.t) / 8);
    }
    this.smoke.update(dt);
    this.fire.update(dt);
  }

  dispose() {
    for (const it of this.items) this.scene.remove(it.obj);
    for (const s of this.scorches) this.scene.remove(s.obj);
    for (const w of this.wrecks) this.scene.remove(w.root);
    for (const r of this.rubbles) { this.scene.remove(r); r.dispose(); }
    this.wrecks = []; this.burners = []; this.emitters = []; this.rubbles = []; this.later = [];
    this.smoke.dispose(this.scene);
    this.fire.dispose(this.scene);
    this.items = []; this.trails = []; this.scorches = [];
  }
}

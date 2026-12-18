// Visual effects: explosions with fire, sparks and smoke, missile launch
// clouds, billowing smoke trails, flares, water splashes, ship wakes, tracers
// and the nuclear blast. Particles are camera-facing quads drawn in two
// instanced batches (smoke and glowing fire), so hundreds cost two draw calls.

import * as THREE from 'three';

const flashGeo = new THREE.SphereGeometry(1, 12, 8);
const ringGeo = new THREE.RingGeometry(0.8, 1, 48).rotateX(-Math.PI / 2);
const scorchGeo = new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2);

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

let SOFT = null, SCORCH = null;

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
    this.a0[i] = o.a ?? 1; this.fin[i] = o.fin ?? (o.life < 0.4 ? 0 : 0.1); // short flashes start fully visible this.drag[i] = o.drag ?? 0; this.grav[i] = o.grav ?? 0;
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
    this.smoke = new Batch(scene, 3200, false);
    this.fire = new Batch(scene, 2200, true);
    this.scorches = [];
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

  nuke(x, y, z, radius) {
    this.record?.('nuke', [x, y, z, radius]);
    this._fx('nuke', x, y, z, radius);
    this.explosion(x, y + 4, z, radius * 0.6, '#fff1c1');
    const stemMat = new THREE.MeshLambertMaterial({ color: '#d9b18a', emissive: '#7a3a12', transparent: true, opacity: 0.9, depthWrite: false });
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.12, radius * 0.22, 1, 14), stemMat);
    stem.position.set(x, y, z);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.45, 18, 12), stemMat.clone());
    cap.scale.y = 0.55;
    cap.position.set(x, y, z);
    this.scene.add(stem, cap);
    this.items.push({ obj: stem, t: 0, life: 9, kind: 'stem', radius, base: y });
    this.items.push({ obj: cap, t: 0, life: 9, kind: 'cap', radius, base: y });
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#fff5d6', transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }));
    ring.position.set(x, Math.max(0.5, y + 0.5), z);
    this.scene.add(ring);
    this.items.push({ obj: ring, t: 0, life: 2.6, kind: 'ring', size: radius * 2.6 });
    for (let i = 0; i < 90; i++) {
      const a = Math.random() * 6.28, sp = rnd(10, 40);
      this.smoke.add({ x, y: y + 2, z, vx: Math.cos(a) * sp, vy: rnd(0, 4), vz: Math.sin(a) * sp, life: rnd(4, 8), s0: radius * 0.3, s1: radius * rnd(0.7, 1.1), c0: [0.55, 0.45, 0.35], c1: [0.35, 0.32, 0.3], a: 0.6, drag: 0.9 });
    }
    for (let i = 0; i < 60; i++) {
      const h = rnd(0, radius * 1.3);
      this.smoke.add({ x: x + rnd(-4, 4), y: y + h, z: z + rnd(-4, 4), vx: rnd(-1, 1), vy: rnd(2, 6), vz: rnd(-1, 1), life: rnd(6, 10), s0: radius * 0.25, s1: radius * 0.6, c0: [0.7, 0.5, 0.35], c1: [0.4, 0.37, 0.35], a: 0.5, drag: 0.3 });
    }
    this.scorch(x, z, radius * 1.4);
  }

  tracer(from, to, color = '#ffe08a', kind = 'gun') {
    this.record?.('tracer', [from.x, from.y, from.z, to.x, to.y, to.z, color, kind]);
    this._tracer(from, to, color, kind);
  }

  _tracer(from, to, color, kind) {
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
    const big = kind === 'ballistic' || kind === 'mirv';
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
      size: heavy ? 1.8 : kind === 'cruise' ? 1.1 : kind === 'warhead' ? 0.9 : 0.7,
      life: heavy ? 6 : kind === 'cruise' ? 3 : 2.2,
      color: nuclear ? [0.95, 0.93, 0.85] : kind === 'rocket' ? [0.75, 0.72, 0.68] : SMOKE_LIGHT,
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
      case 'tracer': this._tracer(new V(a[0], a[1], a[2]), new V(a[3], a[4], a[5]), a[6], a[7]); break;
      case 'muzzle': this.muzzle(new V(a[0], a[1], a[2]), a[3], a[4]); break;
      case 'flares': this.flares(a[0], a[1], a[2]); break;
      case 'puff': this.puff(a[0], a[1], a[2], a[3]); break;
      case 'splash': this.splash(a[0], a[1], a[2]); break;
      case 'sink': this.sink(a[0], a[1], a[2]); break;
    }
  }

  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.t += dt;
      const k = it.t / it.life;
      if (k >= 1) {
        this.scene.remove(it.obj);
        if (it.obj.material) it.obj.material.dispose();
        if (it.kind === 'line' || it.kind === 'stem' || it.kind === 'cap') it.obj.geometry.dispose();
        this.items.splice(i, 1);
        continue;
      }
      const o = it.obj;
      switch (it.kind) {
        case 'flash': o.scale.setScalar(it.size * (0.3 + k * 0.9)); o.material.opacity = 0.9 * (1 - k); break;
        case 'ring': o.scale.setScalar(it.size * (0.2 + k * 1.8)); o.material.opacity = 0.7 * (1 - k); break;
        case 'line': o.material.opacity = 0.9 * (1 - k); break;
        case 'stem': o.scale.set(1, Math.min(1, k * 3) * it.radius * 1.3, 1); o.position.y = it.base + o.scale.y / 2; o.material.opacity = 0.9 * (1 - k * k); break;
        case 'cap': o.position.y = it.base + Math.min(1, k * 3) * it.radius * 1.3; o.scale.setScalar(0.4 + Math.min(1, k * 2)); o.scale.y *= 0.55; o.material.opacity = 0.9 * (1 - k * k); break;
      }
    }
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
    this.smoke.dispose(this.scene);
    this.fire.dispose(this.scene);
    this.items = []; this.trails = []; this.scorches = [];
  }
}

// How the super weapons look: one view per weapon, driven by its age, plus
// the short effects that the host sends to everyone (ACTS, see effects.js).

import * as THREE from 'three';
import { ACTS } from './effects.js';
import { ATMOS, SKY } from './scene.js';
import { LIGHTS } from './particles.js';
import { dragonAt, tornadoAt } from './supers.js';

const rnd = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const rgb = (c) => { const q = new THREE.Color(c); return [q.r, q.g, q.b]; };
const TAIL = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';
// colour is added to the picture; alpha hides what is behind it
const BLEND = { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
const NOISE = 'uniform sampler2D uTex; float N(vec2 p) { return smoothstep(0.25, 0.75, texture2D(uTex, p).r); }';

// ------------------------------------------------------------------- pieces
// A round sheet that lies on the ground. frag sets `col` (light) and `al`
// (cover) from vP (-1 to 1 across), r (0 to 1), ang and uT.
class Patch {
  constructor(m, x, z, R, frag, uniforms = {}, seg = 56, rings = 26) {
    Object.assign(this, { m, x, z, R });
    const pos = [], at = [], idx = [];
    for (let j = 0; j <= rings; j++) for (let i = 0; i <= seg; i++) {
      const r = j / rings, a = (i / seg) * Math.PI * 2;
      at.push(Math.cos(a) * r, Math.sin(a) * r);
      pos.push(Math.cos(a) * r * R, 0, Math.sin(a) * r * R);
      if (j && i < seg) { const p = j * (seg + 1) + i, q = p - seg - 1; idx.push(q, q + 1, p, p, q + 1, p + 1); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('at', new THREE.Float32BufferAttribute(at, 2));
    g.setIndex(idx);
    this.u = { uT: ATMOS.uAtmosT, uTex: ATMOS.uCloudTex, uAge: { value: 0 }, uK: { value: 1 }, uR: { value: R } };
    for (const [k, v] of Object.entries(uniforms)) this.u[k] = { value: typeof v === 'string' ? new THREE.Color(v) : v };
    const decl = Object.entries(uniforms).map(([k, v]) => `uniform ${typeof v === 'string' ? 'vec3' : 'float'} ${k};`).join('');
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      ...BLEND, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3, uniforms: this.u,
      vertexShader: 'attribute vec2 at; varying vec2 vP; varying vec3 vW; void main() { vP = at; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `varying vec2 vP; varying vec3 vW; uniform float uT; uniform float uAge; uniform float uK; uniform float uR; ${NOISE} ${decl}
        void main() { float r = length(vP); float ang = atan(vP.y, vP.x); vec3 col = vec3(0.0); float al = 0.0;
          ${frag}
          float e = smoothstep(1.0, 0.94, r) * uK; gl_FragColor = vec4(col * e, clamp(al * e, 0.0, 1.0)); ${TAIL} }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 4;
    this.place(x, z);
    m.scene.add(this.mesh);
  }
  place(x, z) {
    const p = this.mesh.geometry.attributes.position, W = this.m.world;
    this.x = x; this.z = z;
    this.mesh.position.set(x, 0, z);
    for (let i = 0; i < p.count; i++) p.setY(i, Math.max(0.1, W.height(x + p.getX(i), z + p.getZ(i))) + 0.35);
    p.needsUpdate = true;
  }
  dispose() { this.m.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}

// A standing or falling column of light.
const beamGeo = new THREE.CylinderGeometry(1, 1, 1, 28, 1, true).translate(0, 0.5, 0);
class Beam {
  constructor(m, color, core = '#ffffff', flow = 3) {
    this.m = m;
    this.u = { uT: ATMOS.uAtmosT, uTex: ATMOS.uCloudTex, uCol: { value: new THREE.Color(color) }, uCore: { value: new THREE.Color(core) }, uK: { value: 0 }, uFlow: { value: flow }, uLen: { value: 1 } };
    this.mesh = new THREE.Mesh(beamGeo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: this.u,
      vertexShader: 'varying float vN; varying vec2 vU; void main() { vU = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vec3 n = normalize(normalMatrix * vec3(normal.x, 0.0, normal.z)); vN = abs(dot(n, normalize(-mv.xyz))); gl_Position = projectionMatrix * mv; }',
      fragmentShader: `varying float vN; varying vec2 vU; uniform float uT; uniform vec3 uCol; uniform vec3 uCore; uniform float uK; uniform float uFlow; uniform float uLen; ${NOISE}
        void main() { float n = N(vec2(vU.x * 2.0, vU.y * uLen * 0.012 + uT * uFlow * 0.3)); float c = clamp(vN, 0.0, 1.0);
          vec3 col = uCol * pow(c, 1.6) * (0.55 + 0.7 * n) + uCore * pow(c, 7.0) * 1.7; float up = smoothstep(1.0, 0.75, vU.y);
          gl_FragColor = vec4(col * uK * up * 0.6, 1.0); ${TAIL} }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 12;
    this.mesh.visible = false;
    m.scene.add(this.mesh);
  }
  set(x, y, z, r, len, k) { this.mesh.visible = k > 0.005; this.mesh.position.set(x, y, z); this.mesh.scale.set(r, len, r); this.u.uK.value = k; this.u.uLen.value = len; }
  dispose() { this.m.scene.remove(this.mesh); this.mesh.material.dispose(); }
}

// The circle that shows everyone where it is going to hit.
const AIM = `float a2 = ang + uT * 0.5; float ring = smoothstep(0.012, 0.0, abs(r - 0.955)) + smoothstep(0.006, 0.0, abs(r - 0.7)) * 0.6;
  float ticks = step(0.86, fract(a2 * 5.7296)) * smoothstep(0.9, 0.91, r) * smoothstep(0.95, 0.94, r);
  float arcs = step(fract(ang * 0.6366 - uT * 0.7), 0.35) * smoothstep(0.02, 0.0, abs(r - 0.8));
  float close = smoothstep(0.02, 0.0, abs(r - (1.0 - uAge) * 0.95)); // closes in as the time runs out
  float k = ring + ticks * 0.8 + arcs + close * 0.8 + 0.05 * (0.5 + 0.5 * sin(uT * 9.0));
  col = uCol * k * 1.5; al = k * 0.25;`;

// A cloud of small shapes moved in the vertex shader.
function swarm(m, geo, n, head, move, frag, uniforms, opts = {}) {
  const g = new THREE.InstancedBufferGeometry();
  g.index = geo.index;
  g.setAttribute('position', geo.attributes.position);
  g.setAttribute('normal', geo.attributes.normal);
  g.setAttribute('uv', geo.attributes.uv);
  const seed = new Float32Array(n * 4);
  for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
  g.setAttribute('seed', new THREE.InstancedBufferAttribute(seed, 4));
  g.instanceCount = n;
  const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
    side: THREE.DoubleSide, transparent: true, depthWrite: false, ...opts, uniforms: { uT: ATMOS.uAtmosT, uAge: { value: 0 }, uK: { value: 1 }, uSun: { value: SKY.sunDir }, ...uniforms },
    vertexShader: `attribute vec4 seed; varying vec2 vU; varying vec3 vN; varying vec4 vS; uniform float uT; uniform float uAge; uniform float uK; ${head}
      mat3 spin(vec3 a) { vec3 s = sin(a), c = cos(a); return mat3(c.y * c.z, c.y * s.z, -s.y, s.x * s.y * c.z - c.x * s.z, s.x * s.y * s.z + c.x * c.z, s.x * c.y, c.x * s.y * c.z + s.x * s.z, c.x * s.y * s.z - s.x * c.z, c.x * c.y); }
      void main() { vU = uv; vS = seed; vec3 at = vec3(0.0); mat3 rot = mat3(1.0); float size = 1.0; ${move}
        vN = rot * normal; gl_Position = projectionMatrix * viewMatrix * vec4(at + rot * position * size, 1.0); }`,
    fragmentShader: `varying vec2 vU; varying vec3 vN; varying vec4 vS; uniform float uT; uniform float uAge; uniform float uK; uniform vec3 uSun; void main() { vec3 n = normalize(vN); float lit = 0.45 + 0.55 * abs(dot(n, uSun)); ${frag} ${TAIL} }`,
  }));
  mesh.frustumCulled = false;
  mesh.renderOrder = 9;
  m.scene.add(mesh);
  return { mesh, u: mesh.material.uniforms, dispose() { m.scene.remove(mesh); g.dispose(); mesh.material.dispose(); } };
}

// A rock with a broken surface.
function rockGeo(detail) {
  const g = new THREE.IcosahedronGeometry(1, detail), p = g.attributes.position, v = new THREE.Vector3();
  const w = (a, b, c) => Math.sin(a * 2.1 + b * 1.3) * Math.cos(b * 2.7 - c * 1.9) * Math.sin(c * 2.3 + a * 0.7);
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const k = 1 + w(v.x * 1.4 + 1, v.y * 1.4, v.z * 1.4) * 0.34 + w(v.x * 4, v.y * 4 + 2, v.z * 4) * 0.12 + w(v.x * 9, v.y * 9, v.z * 9 + 1) * 0.05;
    p.setXYZ(i, v.x * k, v.y * k, v.z * k);
  }
  g.computeVertexNormals();
  return g;
}

const groundAt = (m, x, z) => Math.max(0, m.world.height(x, z));
const seen = (e) => e.obj?.visible !== false && !e.dead && !e.carrier;

// -------------------------------------------------------------------- views
class View {
  constructor(m, s) {
    this.m = m; this.s = s; this.fx = m.effects; this.parts = [];
    this.aim = this.add(new Patch(m, s.x, s.z, s.def.r, AIM, { uCol: s.def.color }));
    this.y = groundAt(m, s.x, s.z);
    this.build();
  }
  add(p) { this.parts.push(p); return p; }
  build() {}
  update(age, dt) {
    const L = this.s.def.lead;
    this.aim.u.uAge.value = clamp(age / L, 0, 1);
    this.aim.u.uK.value = clamp(age * 3, 0, 1) * (1 - smooth(L, L + 0.6, age));
    this.aim.mesh.visible = age < L + 0.6;
    this.tick(age, age - L, dt, L);
  }
  tick() {}
  dispose() { for (const p of this.parts) p.dispose(); }
}

const VIEWS = {
  rods: class extends View {},

  sunray: class extends View {
    build() {
      const { m, s } = this;
      this.outer = this.add(new Beam(m, '#ff9a2a', '#ffd27a', 2)); this.inner = this.add(new Beam(m, '#ffe2a0', '#ffffff', 5));
      this.glow = this.add(new Patch(m, s.x, s.z, 24, 'float n = N(vP * 0.9 + uT * 0.12); float k = pow(1.0 - r, 2.2); col = mix(vec3(1.0, 0.36, 0.06), vec3(1.0, 0.86, 0.5), k) * k * (0.7 + 0.8 * n) * 1.8; al = k * 0.3;', {}, 40, 14));
      this.x = s.x; this.z = s.z;
    }
    tick(age, t, dt, L) {
      const { s, m } = this, on = smooth(L - 0.5, L, age) * (1 - smooth(5, 5.7, t));
      const k = 1 - Math.exp(-dt * 14);
      this.x += (s.px - this.x) * k; this.z += (s.pz - this.z) * k;
      const y = groundAt(m, this.x, this.z), pre = smooth(0.3, L, age) * (1 - on) * (t < 0 ? 0.25 : 0);
      this.outer.set(this.x, y - 2, this.z, 9 + Math.sin(age * 23) * 0.4, 520, on * 0.7 + pre);
      this.inner.set(this.x, y - 2, this.z, 3.6 + Math.sin(age * 31) * 0.3, 520, on * 1.3);
      this.glow.u.uK.value = on; this.glow.mesh.visible = on > 0.01;
      if (on > 0.01) this.glow.place(this.x, this.z);
      if (on > 0.3) {
        LIGHTS.flash(this.x, y + 9, this.z, 60, 1.1, 0.12, '#ffc36a');
        for (let i = 0; i < 3; i++) this.fx.fire.add({ x: this.x + rnd(-3, 3), y: y + 0.6, z: this.z + rnd(-3, 3), vx: rnd(-14, 14), vy: rnd(6, 22), vz: rnd(-14, 14), life: rnd(0.4, 0.9), s0: 0.3, s1: 0.08, c0: [1, 0.85, 0.5], c1: [1, 0.3, 0.05], grav: 20, drag: 0.6, streak: 0.06, floor: y, fin: 0 });
        if (Math.random() < dt * 22) this.fx.smoke.add({ x: this.x + rnd(-5, 5), y: y + 1, z: this.z + rnd(-5, 5), vy: rnd(5, 9), life: rnd(1.8, 3.4), s0: 3, s1: 10, c0: [0.3, 0.27, 0.24], c1: [0.55, 0.53, 0.5], a: 0.5, drag: 0.5, heat: 0.8, cool: 0.7 });
      }
    }
  },

  zero: class extends View {
    build() {
      const { m, s } = this;
      this.cold = this.add(new Beam(m, '#9fdcff', '#ffffff', -3));
      this.ice = this.add(new Patch(m, s.x, s.z, s.def.r, `
        float grow = uAge * 1.02; float n = N(vW.xz * 0.013), f = N(vW.xz * 0.071 + n * 0.3), v = abs(N(vW.xz * 0.031 + 0.3) - N(vW.zx * 0.037)); float edge = smoothstep(grow, grow - 0.1, r + (n - 0.5) * 0.3 + (N(vP * 1.7) - 0.5) * 0.2 + (f - 0.5) * 0.08);
        float vein = smoothstep(0.05, 0.0, v); vec3 ice = mix(vec3(0.42, 0.62, 0.78), vec3(0.82, 0.92, 0.98), f * 0.6 + n * 0.35) + vein * vec3(0.3, 0.42, 0.5);
        float gl = pow(N(vW.xz * 0.31 + uT * 0.01) * N(vW.zx * 0.43 - uT * 0.013), 7.0) * 2.6; al = edge * 0.82; col = (ice * 0.72 + gl) * al;`));
      const cone = new THREE.ConeGeometry(0.5, 1, 5, 1).translate(0, 0.5, 0);
      const list = [];
      for (let i = 0; i < 170; i++) { const r = Math.sqrt(Math.random()) * s.def.r * 0.96, a = Math.random() * 6.28; list.push([s.x + Math.cos(a) * r, s.z + Math.sin(a) * r, rnd(1, 3.6) * (Math.random() < 0.12 ? 2 : 1), r]); }
      for (const e of m.entities.values()) if (seen(e) && !(e.domain === 'air' && !e.landed) && m.foes(e.owner, s.by) && Math.hypot(e.x - s.x, e.z - s.z) < s.def.r && list.length < 330) for (let i = 0; i < (e.kind === 'building' ? 9 : 5); i++) { const a = Math.random() * 6.28, r = e.radius * (e.kind === 'building' ? 0.95 : 0.55); list.push([e.x + Math.cos(a) * r, e.z + Math.sin(a) * r, e.kind === 'building' ? rnd(3, 8) : rnd(2, 4.5), Math.hypot(e.x - s.x, e.z - s.z)]); }
      this.list = list;
      this.mat = new THREE.MeshStandardMaterial({ color: '#bfe6fb', roughness: 0.12, metalness: 0.1, transparent: true, opacity: 0.86, flatShading: true, emissive: '#2a6f9a', emissiveIntensity: 0.35 });
      this.spikes = new THREE.InstancedMesh(cone, this.mat, list.length);
      this.spikes.frustumCulled = false; this.spikes.castShadow = true;
      this.rot = list.map(() => new THREE.Quaternion().setFromEuler(new THREE.Euler(rnd(-0.45, 0.45), rnd(0, 6), rnd(-0.45, 0.45))));
      m.scene.add(this.spikes);
      this.last = -1;
    }
    tick(age, t, dt, L) {
      const { s, fx } = this, fall = smooth(L - 0.8, L, age) * (1 - smooth(0.6, 2.2, t));
      this.cold.set(s.x, this.y - 2, s.z, 14 + smooth(-0.2, 1, t) * 22, 460, fall * 0.8);
      this.ice.u.uAge.value = smooth(-0.1, 1.5, t); this.ice.u.uK.value = 1 - smooth(20, 23, t); this.ice.mesh.visible = t > -0.1;
      const g = t < 20 ? t : 100;
      this.spikes.visible = t > 0 && t < 20;
      if (this.spikes.visible && (t < 2.6 || this.last < 0)) {
        this.last = g;
        const m4 = new THREE.Matrix4(), p = new THREE.Vector3(), q = new THREE.Vector3();
        this.list.forEach(([x, z, h, r], i) => { const k = smooth(0, 0.7, t - (r / s.def.r) * 1.4); m4.compose(p.set(x, groundAt(this.m, x, z) - 0.3, z), this.rot[i], q.set(h * 0.42, h * k + 0.001, h * 0.42)); this.spikes.setMatrixAt(i, m4); });
        this.spikes.instanceMatrix.needsUpdate = true;
      }
      if (t > 0 && t < 20 && Math.random() < dt * 24) { const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * s.def.r, x = s.x + Math.cos(a) * r, z = s.z + Math.sin(a) * r; fx.smoke.add({ x, y: groundAt(this.m, x, z) + 1, z, vx: Math.cos(a) * 2, vy: 0.5, vz: Math.sin(a) * 2, life: rnd(2, 4), s0: 4, s1: 10, c0: [0.75, 0.86, 0.95], a: 0.22, drag: 0.4 }); }
      if (t > 0 && t < 1.2) for (let i = 0; i < 4; i++) { const a = Math.random() * 6.28, r = t * s.def.r * 0.8; fx.smoke.add({ x: s.x + Math.cos(a) * r, y: this.y + 2, z: s.z + Math.sin(a) * r, vx: Math.cos(a) * 26, vy: rnd(1, 6), vz: Math.sin(a) * 26, life: rnd(1, 2), s0: 5, s1: 15, c0: [0.8, 0.9, 1], a: 0.5, drag: 1.2, fin: 0.05 }); }
    }
    dispose() { super.dispose(); this.m.scene.remove(this.spikes); this.spikes.geometry.dispose(); this.spikes.dispose(); this.mat.dispose(); }
  },

  dragon: class extends View {
    build() {
      const { m, s } = this, N = this.n = 200;
      const g = new THREE.ConeGeometry(0.62, 3, 4, 1).rotateX(Math.PI / 2);
      g.scale(1.7, 0.5, 1);
      this.mat = new THREE.MeshStandardMaterial({ color: '#30343a', roughness: 0.45, metalness: 0.6, emissive: '#ff4a1c', emissiveIntensity: 0.9 });
      this.mesh = new THREE.InstancedMesh(g, this.mat, N);
      this.mesh.frustumCulled = false; this.mesh.castShadow = true;
      m.scene.add(this.mesh);
      this.o = new THREE.Object3D(); this.sp = 0;
    }
    tick(age, t, dt, L) {
      const { s, fx, mesh, o } = this, left = t < 0 ? this.n : Math.max(0, this.n - Math.floor(t / 0.085) * (this.n / 120));
      for (let i = 0; i < this.n; i++) {
        if (i >= left || age < 0.1) { o.scale.setScalar(0.0001); o.position.set(s.x, -50, s.z); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix); continue; }
        // the spine, and a body that is thick behind the head and thin at the tail
        const u = i / this.n, lag = u * 3.1, p = dragonAt(s, Math.max(0.02, age - lag)), q = dragonAt(s, Math.max(0.05, age - lag + 0.12));
        const w = u < 0.07 ? 3.4 - Math.abs(u - 0.035) * 40 : 5.2 * (1 - u) ** 0.7 * (0.75 + 0.25 * Math.sin(u * 60)), a = i * 2.4 + age * 1.6;
        const dx = q.x - p.x, dy = q.y - p.y, dz = q.z - p.z, l = Math.hypot(dx, dz) || 1;
        o.position.set(p.x - (dz / l) * Math.cos(a) * w, p.y + Math.sin(a) * w * 0.8, p.z + (dx / l) * Math.cos(a) * w);
        o.scale.setScalar(u < 0.07 ? 1.5 : 1);
        o.lookAt(o.position.x + dx, o.position.y + dy, o.position.z + dz);
        o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      if (left < 4) return;
      this.sp -= dt;
      if (this.sp <= 0) {
        this.sp = 0.03;
        const h = dragonAt(s, age);
        fx.fire.add({ x: h.x, y: h.y, z: h.z, life: 0.22, s0: 10, s1: 6, c0: [1, 0.45, 0.14], c1: [0.8, 0.12, 0.02], soft: true, a: 0.7, fin: 0 });
        for (let i = 0; i < 2; i++) { const p = dragonAt(s, Math.max(0, age - Math.random() * 3 * (left / this.n))); fx.fire.add({ x: p.x + rnd(-3, 3), y: p.y + rnd(-3, 3), z: p.z + rnd(-3, 3), vy: -2, life: rnd(0.5, 1.1), s0: 0.5, s1: 0.1, c0: [1, 0.7, 0.3], c1: [1, 0.2, 0.05], fin: 0 }); }
        if (t > 0.3 && Math.random() < 0.12) { const d = dragonAt(s, age + 0.1), v = 26; for (let i = 0; i < 8; i++) fx.fire.add({ x: h.x, y: h.y, z: h.z, vx: (d.x - h.x) * 8 + rnd(-3, 3), vy: -v + rnd(-3, 3), vz: (d.z - h.z) * 8 + rnd(-3, 3), life: rnd(0.7, 1.2), s0: 1.2, s1: 5, c0: [1, 0.8, 0.3], c1: [0.9, 0.2, 0.03], a: 0.8, drag: 0.5, fin: 0 }); }
      }
    }
    dispose() { super.dispose(); this.m.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mesh.dispose(); this.mat.dispose(); }
  },

  monsoon: class extends View {
    build() {
      const { m } = this;
      const funnel = (R, k, dark) => {
        const g = new THREE.CylinderGeometry(1, 1, 1, 44, 40, true).translate(0, 0.5, 0);
        const u = { uT: ATMOS.uAtmosT, uTex: ATMOS.uCloudTex, uK: { value: 0 }, uR: { value: R }, uSpin: { value: k }, uDark: { value: dark }, uBend: { value: new THREE.Vector2() }, uFlash: ATMOS.uFlash };
        const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: u,
          vertexShader: `uniform float uT; uniform float uR; uniform float uK; uniform vec2 uBend; varying vec2 vU; varying float vN; varying float vH;
            void main() { vU = uv; float h = position.y; vH = h; float r = uR * (0.16 + 0.12 * exp(-h * 14.0) * 3.0 + 1.25 * pow(h, 2.1) + 0.22 * h) * (0.4 + 0.6 * uK);
              vec3 p = vec3(position.x * r, h * 118.0, position.z * r); float w = h * (1.0 - h * 0.4); p.x += sin(uT * 1.1 + h * 4.5) * 9.0 * w + uBend.x * h * h; p.z += cos(uT * 0.9 + h * 4.0) * 9.0 * w + uBend.y * h * h;
              vec4 mv = modelViewMatrix * vec4(p, 1.0); vec3 n = normalize(normalMatrix * vec3(position.x, 0.0, position.z)); vN = abs(dot(n, normalize(-mv.xyz))); gl_Position = projectionMatrix * mv; }`,
          fragmentShader: `uniform float uT; uniform float uK; uniform float uSpin; uniform float uDark; uniform float uFlash; varying vec2 vU; varying float vN; varying float vH; ${NOISE}
            void main() { float tw = vU.x - uT * uSpin + vH * 1.4; float n = N(vec2(tw * 2.0, vH * 1.3 - uT * 0.35)) * 0.6 + N(vec2(tw * 5.0, vH * 3.1 - uT * 0.8)) * 0.4;
              float a = smoothstep(0.24, 0.72, n + vN * 0.32) * smoothstep(0.0, 0.5, vN) * smoothstep(1.0, 0.8, vH); vec3 c = mix(vec3(0.13, 0.14, 0.16), vec3(0.5, 0.52, 0.55), n * (0.45 + 0.55 * vN)) * uDark + vec3(0.5, 0.6, 0.9) * uFlash * n * 0.5;
              gl_FragColor = vec4(c, a * 0.9 * uK); ${TAIL} }`,
        }));
        mesh.frustumCulled = false; mesh.renderOrder = 8;
        m.scene.add(mesh);
        this.parts.push({ dispose: () => { m.scene.remove(mesh); g.dispose(); mesh.material.dispose(); } });
        return { mesh, u };
      };
      this.a = funnel(22, 0.85, 1); this.b = funnel(30, 0.5, 0.85);
      // the wall cloud above, and things carried round
      this.roof = this.add(new Patch(m, this.s.x, this.s.z, 120, 'float sw = ang * 0.9549 + 5.0 * r - uT * 0.5; float n = N(vec2(sw * 0.33, r * 0.8)) * 0.55 + N(vP * 0.7 + uT * 0.02) * 0.45; al = smoothstep(1.0, 0.35, r) * smoothstep(0.2, 0.7, n + (1.0 - r) * 0.3) * 0.9; col = mix(vec3(0.05, 0.06, 0.08), vec3(0.3, 0.33, 0.38), n) * al;', {}, 48, 12));
      this.roof.place = () => {};
      this.roof.mesh.geometry.attributes.position.array.forEach((_, i, arr) => { if (i % 3 === 1) arr[i] = 0; });
      this.junk = swarm(m, new THREE.BoxGeometry(1.7, 0.4, 1.1), 90, 'uniform vec2 uAt; uniform float uY;', `
        float h = pow(seed.x, 1.5), a = seed.y * 6.283 + uT * (4.2 - h * 2.0), r = 5.0 + 3.0 * seed.z + 26.0 * pow(h, 1.8); at = vec3(uAt.x + cos(a) * r, uY + 2.0 + h * 78.0 + sin(uT * 2.0 + seed.w * 9.0) * 3.0, uAt.y + sin(a) * r); rot = spin(vec3(uT * 5.0 * seed.z, uT * 4.0 * seed.w, seed.x * 6.0)); size = (0.5 + seed.w * 1.3) * uK;`,
      'gl_FragColor = vec4(mix(vec3(0.16, 0.13, 0.1), vec3(0.34, 0.34, 0.33), vS.w) * lit, 1.0);', { uAt: { value: new THREE.Vector2() }, uY: { value: 0 } }, { transparent: false, depthWrite: true });
      this.gloom = 0;
    }
    tick(age, t, dt, L) {
      const { s, m, fx } = this, c = tornadoAt(s, Math.max(L, age)), y = groundAt(m, c.x, c.z), k = smooth(-1.6, 0.4, t) * (1 - smooth(13.2, 15.4, t));
      for (const f of [this.a, this.b]) { f.mesh.position.set(c.x, y - 1, c.z); f.u.uK.value = k; f.mesh.visible = k > 0.01; f.u.uBend.value.set((s.x - c.x) * 0.5, (s.z - c.z) * 0.5); }
      this.roof.mesh.position.set(c.x + (s.x - c.x) * 0.5, y + 114, c.z + (s.z - c.z) * 0.5); this.roof.u.uK.value = smooth(0, 2.4, age) * (1 - smooth(13.5, 16.5, t));
      this.junk.u.uAt.value.set(c.x, c.z); this.junk.u.uY.value = y; this.junk.u.uK.value = k; this.junk.mesh.visible = k > 0.02;
      if (k < 0.2) return;
      const soil = m.world.isSea(c.x, c.z) ? [0.8, 0.86, 0.9] : m.world.soilAt(c.x, c.z);
      for (let i = 0; i < 2; i++) { const a = Math.random() * 6.28, r = rnd(4, 13); fx.smoke.add({ x: c.x + Math.cos(a) * r, y: y + rnd(0.5, 3), z: c.z + Math.sin(a) * r, vx: -Math.sin(a) * 20 - Math.cos(a) * 4, vy: rnd(2, 9), vz: Math.cos(a) * 20 - Math.sin(a) * 4, life: rnd(0.8, 1.7), s0: 3, s1: 9, c0: [soil[0] * 0.8, soil[1] * 0.8, soil[2] * 0.8], c1: [0.5, 0.49, 0.47], a: 0.5, drag: 0.7, fin: 0.1 }); }
      if (fx.quality > 0.4 && Math.random() < dt * 5) fx._fx('surge', c.x, y, c.z, 3);
    }
  },

  pulse: class extends View {
    build() {
      const { m, s } = this;
      this.beam = this.add(new Beam(m, '#4fe8ff', '#ffffff', 6));
      const g = new THREE.SphereGeometry(1, 64, 24, 0, Math.PI * 2, 0, Math.PI / 2);
      this.u = { uT: ATMOS.uAtmosT, uTex: ATMOS.uCloudTex, uK: { value: 0 } };
      this.dome = new THREE.Mesh(g, new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: this.u,
        vertexShader: 'varying vec3 vP; varying float vN; void main() { vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz))); gl_Position = projectionMatrix * mv; }',
        fragmentShader: `varying vec3 vP; varying float vN; uniform float uT; uniform float uK; ${NOISE}
          float hex(vec2 p) { p.x *= 1.1547; p.y += mod(floor(p.x), 2.0) * 0.5; p = abs(fract(p) - 0.5); return abs(max(p.x * 1.5 + p.y, p.y * 2.0) - 1.0); }
          void main() { float a = atan(vP.z, vP.x) * 7.0, e = asin(clamp(vP.y, 0.0, 1.0)) * 9.0; float h = 1.0 - smoothstep(0.0, 0.11, hex(vec2(a, e))); float rim = pow(clamp(1.0 - vN, 0.0, 1.0), 2.5);
            float arc = smoothstep(0.06, 0.0, abs(N(vec2(a * 0.06 + uT * 0.4, e * 0.06)) - N(vec2(e * 0.08 - uT * 0.5, a * 0.05)))); float low = smoothstep(0.35, 0.0, vP.y);
            gl_FragColor = vec4((vec3(0.2, 0.85, 1.0) * (h * 0.55 + rim * 0.9 + low * 0.5) + vec3(0.8, 1.0, 1.0) * arc * 0.9) * uK, 1.0); ${TAIL} }`,
      }));
      this.dome.frustumCulled = false; this.dome.renderOrder = 11; this.dome.visible = false;
      m.scene.add(this.dome);
      this.parts.push({ dispose: () => { m.scene.remove(this.dome); g.dispose(); this.dome.material.dispose(); } });
      this.grid = this.add(new Patch(m, s.x, s.z, s.def.r, `
        float f = uAge; float w = smoothstep(f + 0.01, f, r) * smoothstep(f - 0.5, f, r); vec2 q = vW.xz * 0.09; vec2 g2 = abs(fract(q) - 0.5); float line = smoothstep(0.46, 0.49, max(g2.x, g2.y)); float n = N(vW.xz * 0.03 + uT * 0.05); float node = step(0.93, fract(sin(dot(floor(q), vec2(12.9, 78.2))) * 43758.5)) * step(0.5, fract(uT * 3.0 + q.x));
        float after = smoothstep(f, f - 0.1, r) * 0.3; col = vec3(0.2, 0.85, 1.0) * (line * (w + after * n) + w * 0.35 + node * after) * 1.4 + vec3(0.9, 1.0, 1.0) * smoothstep(0.03, 0.0, abs(r - f)) * 1.5; al = w * 0.15;`));
      this.hitList = null;
    }
    tick(age, t, dt, L) {
      const { s, m, fx } = this;
      const k = smooth(0, 1.3, t);
      this.beam.set(s.x, this.y, s.z, 3 + smooth(-1, 0, t) * 5, 480, smooth(L - 1.2, L, age) * (1 - smooth(0.1, 0.8, t)) * 1.1);
      this.dome.visible = t > 0 && t < 2.4;
      this.dome.position.set(s.x, this.y, s.z); this.dome.scale.set(s.def.r * k + 0.1, s.def.r * 0.62 * k + 0.1, s.def.r * k + 0.1); this.u.uK.value = 1 - smooth(1, 2.4, t);
      this.grid.u.uAge.value = k; this.grid.u.uK.value = 1 - smooth(4.6, 6.8, t); this.grid.mesh.visible = t > 0;
      if (t > 0 && !this.lit) { this.lit = true; ATMOS.uFlash.value = 1; fx.onFlash?.(0.5); LIGHTS.flash(s.x, this.y + 14, s.z, 160, 1.4, 0.6, '#7df3ff'); fx._fx('zap', s.x, this.y, s.z, 5); this.hitList = [...m.entities.values()].filter((e) => seen(e) && m.foes(e.owner, s.by) && Math.hypot(e.x - s.x, e.z - s.z) < s.def.r); }
      if (this.hitList?.length && t < 6.5) for (let i = 0; i < 2; i++) if (Math.random() < dt * 30) {
        const e = this.hitList[Math.floor(Math.random() * this.hitList.length)];
        if (!e.dead) for (let j = 0; j < 4; j++) fx.fire.add({ x: e.x + rnd(-1, 1) * e.radius * 0.5, y: e.y + rnd(1, 4), z: e.z + rnd(-1, 1) * e.radius * 0.5, vx: rnd(-9, 9), vy: rnd(2, 11), vz: rnd(-9, 9), life: rnd(0.15, 0.5), s0: 0.22, s1: 0.06, c0: [0.7, 1, 1], c1: [0.1, 0.6, 1], grav: 12, streak: 0.06, fin: 0 });
      }
    }
  },

  resonance: class extends View {
    build() {
      const { m, s } = this;
      this.rings = this.add(new Patch(m, s.x, s.z, s.def.r * 1.12, `
        float sum = 0.0; for (int i = 0; i < 6; i++) { float t = uAge - float(i) * 1.25; if (t < 0.0) continue; float f = t * 0.92; float d = r - f; float amp = smoothstep(1.15, 0.3, f); sum += (sin(d * 90.0) * 0.5 + 0.5) * exp(-d * d * 260.0) * amp + exp(-d * d * 2600.0) * amp; }
        float n = N(vW.xz * 0.05 + uT * 0.03); col = mix(vec3(0.5, 0.3, 1.0), vec3(1.0, 0.92, 1.0), clamp(sum, 0.0, 1.0)) * sum * (0.75 + 0.5 * n); al = sum * 0.22;`, {}, 80, 40));
      this.walls = [];
      for (let i = 0; i < 6; i++) {
        const mat = new THREE.ShaderMaterial({
          transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uK: { value: 0 }, uT: ATMOS.uAtmosT },
          vertexShader: 'varying vec2 vU; varying float vN; uniform float uT; void main() { vU = uv; vec3 p = position; float w = 1.0 + 0.035 * sin(p.y * 26.0 - uT * 22.0); p.xz *= w; vec4 mv = modelViewMatrix * vec4(p, 1.0); vN = abs(dot(normalize(normalMatrix * vec3(normal.x, 0.0, normal.z)), normalize(-mv.xyz))); gl_Position = projectionMatrix * mv; }',
          fragmentShader: `varying vec2 vU; varying float vN; uniform float uK; uniform float uT; void main() { float b = 0.5 + 0.5 * sin(vU.y * 40.0 - uT * 22.0); float a = pow(clamp(1.0 - vN, 0.0, 1.0), 1.5) * 0.8 + 0.12; gl_FragColor = vec4(mix(vec3(0.45, 0.25, 1.0), vec3(1.0, 0.85, 1.0), b) * a * smoothstep(1.0, 0.15, vU.y) * (0.4 + 0.6 * b) * uK, 1.0); ${TAIL} }`,
        });
        const w = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 1, 72, 16, true).translate(0, 0.5, 0), mat);
        w.frustumCulled = false; w.renderOrder = 10; w.visible = false;
        m.scene.add(w); this.walls.push(w);
        this.parts.push({ dispose: () => { m.scene.remove(w); w.geometry.dispose(); mat.dispose(); } });
      }
      this.beam = this.add(new Beam(m, '#a37bff', '#ffffff', 8)); this.n = 0;
    }
    tick(age, t, dt, L) {
      const { s, fx } = this;
      this.rings.u.uAge.value = t; this.rings.mesh.visible = t > 0;
      this.beam.set(s.x, this.y, s.z, 2.6 + Math.sin(age * 40) * 0.5, 460, smooth(L - 1.5, L, age) * (1 - smooth(7, 8, t)) * (0.5 + 0.4 * Math.sin(age * 50)));
      this.walls.forEach((w, i) => { const q = t - i * 1.25, f = q * 0.92; w.visible = q > 0 && f < 1.1; if (!w.visible) return; w.position.set(s.x, this.y - 1, s.z); w.scale.set(Math.max(0.5, f * s.def.r * 1.12), 34 * (1 - f * 0.45), Math.max(0.5, f * s.def.r * 1.12)); w.material.uniforms.uK.value = (1 - smooth(0.4, 1.1, f)) * 1.1; });
      while (this.n < 6 && t > this.n * 1.25) { this.n++; fx._fx('hum', s.x, this.y, s.z, this.n); fx.onShake?.(s.x, s.z, 0.25 + this.n * 0.05, 0.9); }
    }
  },

  blossom: class extends View {
    build() {
      const { m, s } = this;
      const g = new THREE.PlaneGeometry(1, 1.25, 1, 1);
      this.petals = swarm(m, g, Math.round(1500 * clamp(this.fx.quality, 0.4, 1)), 'uniform vec2 uAt; uniform float uY;', `
        float a = seed.y * 6.283 + uT * (0.9 + 1.5 * (1.0 - seed.x)), r = 3.0 + 47.0 * pow(seed.x, 0.6) + sin(uT * 1.7 + seed.w * 30.0) * 3.5, h = seed.z * (9.0 + 20.0 * (1.0 - seed.x)) + sin(uT * (1.2 + seed.w) + seed.x * 40.0) * 2.5;
        float fall = 1.0 - uK; at = vec3(uAt.x + cos(a) * r, uY + 1.2 + max(0.0, h) + fall * (60.0 + seed.w * 90.0), uAt.y + sin(a) * r); rot = spin(vec3(uT * (2.0 + seed.w * 3.0), uT * 1.7 + seed.z * 9.0, seed.x * 12.0 + uT)); size = (0.55 + seed.w * 0.8) * smoothstep(0.0, 0.25, uK);`,
      `vec2 q = vU * 2.0 - 1.0; float w = 0.92 * sqrt(max(0.0, 1.0 - q.y * q.y)) * (0.72 - 0.3 * q.y); if (abs(q.x) > w || (q.y > 0.82 - abs(q.x) * 0.9 && q.y > 0.7)) discard;
        vec3 c = mix(vec3(1.0, 0.36, 0.56), vec3(1.0, 0.82, 0.88), smoothstep(-0.8, 0.7, q.y) * 0.8 + vS.z * 0.2); gl_FragColor = vec4(c * (0.5 + 0.65 * lit) + vec3(0.3, 0.08, 0.16) * 0.4, 1.0);`, { uAt: { value: new THREE.Vector2(s.x, s.z) }, uY: { value: this.y } }, { transparent: false, depthWrite: true });
      this.glow = this.add(new Patch(m, s.x, s.z, 50, 'float sw = ang * 0.9549 - uT * 0.35 + r * 1.6; float n = N(vec2(sw * 0.33, r * 0.9 - uT * 0.03)) * 0.6 + N(vP * 1.4) * 0.4; float k = smoothstep(1.0, 0.4, r) * smoothstep(0.25, 0.75, n); col = vec3(1.0, 0.36, 0.58) * k * 0.5; al = k * 0.28;'));
      this.parts.push(this.petals); this.x = s.x; this.z = s.z;
    }
    tick(age, t, dt, L) {
      const { s, m, fx } = this;
      if (t > 0 && m.role === 'client') { // the host sends no path for the cloud: follow the same rule
        let best = null, d0 = Infinity;
        for (const e of m.entities.values()) if (!e.dead && !e.carrier && !e.def.infantry && m.foes(e.owner, s.by)) { const d = Math.hypot(e.x - s.px, e.z - s.pz); if (d < d0 && Math.hypot(e.x - s.x, e.z - s.z) < 60) { d0 = d; best = e; } }
        if (best && d0 > 3) { s.px += ((best.x - s.px) / d0) * 6 * dt; s.pz += ((best.z - s.pz) / d0) * 6 * dt; }
      }
      const k = smooth(0.4, L + 0.3, age) * (1 - smooth(11, 14, t));
      this.x += (s.px - this.x) * Math.min(1, dt * 3); this.z += (s.pz - this.z) * Math.min(1, dt * 3);
      const y = groundAt(m, this.x, this.z);
      this.petals.u.uAt.value.set(this.x, this.z); this.petals.u.uY.value += (y - this.petals.u.uY.value) * Math.min(1, dt * 2); this.petals.u.uK.value = t > 11 ? 1 : smooth(0.4, L + 0.3, age); this.petals.mesh.visible = k > 0.01;
      if (t > 11) this.petals.u.uY.value += dt * 26; // the petals fly home
      if (k > 0.05 && Math.hypot(this.glow.x - this.x, this.glow.z - this.z) > 0.8) this.glow.place(this.x, this.z);
      this.glow.u.uK.value = k * smooth(-0.5, 0.5, t);
      if (t > 0 && t < 11) for (const e of m.entities.values()) { if (!seen(e) || e.def.infantry || !m.foes(e.owner, s.by) || Math.hypot(e.x - s.px, e.z - s.pz) > 48 || Math.random() > dt * 9) continue; fx.fire.add({ x: e.x + rnd(-1, 1) * e.radius * 0.5, y: e.y + rnd(0.5, 3), z: e.z + rnd(-1, 1) * e.radius * 0.5, vx: rnd(-2, 2), vy: rnd(5, 12), vz: rnd(-2, 2), life: rnd(0.8, 1.6), s0: 0.5, s1: 0.1, c0: [1, 0.55, 0.75], c1: [1, 0.85, 0.5], fin: 0 }); }
    }
  },

  excalibur: class extends View {
    build() {
      const { m, s } = this, R = s.def.r;
      const g = new THREE.Group(), bladeG = new THREE.CylinderGeometry(3.4, 0.05, 120, 4, 1).translate(0, 60, 0), mk = (geo, x, y, z, k = 1) => { const q = new THREE.Mesh(geo, this.mat); q.position.set(x, y, z); q.renderOrder = 13; q.frustumCulled = false; if (k !== 1) q.scale.setScalar(k); g.add(q); return q; };
      this.u = { uK: { value: 0 }, uT: ATMOS.uAtmosT, uTex: ATMOS.uCloudTex };
      this.mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: this.u,
        vertexShader: 'varying float vN; varying vec3 vP; void main() { vP = position; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz))); gl_Position = projectionMatrix * mv; }',
        fragmentShader: `varying float vN; varying vec3 vP; uniform float uK; uniform float uT; ${NOISE} void main() { float n = N(vec2(vP.x * 0.1 + vP.z * 0.1, vP.y * 0.02 + uT * 0.9)); gl_FragColor = vec4((vec3(1.0, 0.72, 0.28) * (0.5 + 0.8 * n) + vec3(1.0, 0.95, 0.8) * (0.35 + 0.8 * pow(vN, 2.0))) * uK * 0.8, 1.0); ${TAIL} }` });
      bladeG.scale(1, 1, 0.32);
      mk(bladeG, 0, 0, 0); mk(new THREE.BoxGeometry(26, 3, 3.2), 0, 121, 0); mk(new THREE.CylinderGeometry(1.5, 1.8, 20, 10), 0, 132, 0); mk(new THREE.OctahedronGeometry(3.4), 0, 144, 0); mk(new THREE.OctahedronGeometry(2.4), 13.5, 121, 0); mk(new THREE.OctahedronGeometry(2.4), -13.5, 121, 0);
      this.sword = g; g.visible = false; m.scene.add(g);
      this.parts.push({ dispose: () => { m.scene.remove(g); g.traverse((q) => q.geometry?.dispose()); this.mat.dispose(); } });
      this.cut = this.add(new Patch(m, s.x, s.z, R * 1.05, `
        float c = cos(uA), q = sin(uA); float al1 = (vP.x * c + vP.y * q) * 1.05, of = (vP.y * c - vP.x * q) * uR; of += (N(vec2(al1 * 0.8, 0.3)) - 0.5) * 3.0; float on = smoothstep(uAge, uAge - 0.06, al1) * smoothstep(-1.02, -0.96, al1) * smoothstep(1.02, 0.96, al1);
        float n = N(vW.xz * 0.12 - uT * 0.04); float w = 2.2 + 2.0 * n; float line = smoothstep(w, w * 0.2, abs(of)) * on; float warm = smoothstep(16.0, 0.0, abs(of)) * on;
        col = mix(vec3(1.0, 0.32, 0.04), vec3(1.0, 0.95, 0.7), line * uHot) * (line * 1.7 + warm * 0.35 * uHot); al = line * 0.5; float sight = smoothstep(0.8, 0.2, abs(of)) * uAim * (0.5 + 0.5 * sin(al1 * 60.0 - uT * 12.0)); col += vec3(1.0, 0.85, 0.4) * sight;`, { uA: s.a, uHot: 1, uAim: 0 }, 72, 44));
    }
    tick(age, t, dt, L) {
      const { s, m, fx } = this, R = s.def.r, c = Math.cos(s.a), q = Math.sin(s.a), k = clamp(t / 1.3, 0, 1), e = smooth(0, 1, k), at = -R + 2 * R * e;
      const x = s.x + c * at, z = s.z + q * at, y = groundAt(m, x, z), fall = 1 - smooth(L - 1.6, L - 0.05, age), up = smooth(1.5, 3, t);
      this.sword.visible = age > L - 1.7 && t < 3.1;
      this.sword.position.set(x, y - 6 + fall * 380 + up * 260, z);
      this.sword.rotation.set(0, -s.a, 0); this.sword.rotateZ(0.34 - 0.68 * e * (t > 0 ? 1 : 0));
      this.u.uK.value = smooth(L - 1.7, L - 0.6, age) * (1 - up);
      this.cut.u.uAge.value = t > 0 ? at / R + 0.04 : -2; this.cut.u.uHot.value = 1 - smooth(1.5, 7, t) * 0.9; this.cut.u.uAim.value = 1 - smooth(L - 0.4, L, age); this.cut.u.uK.value = 1 - smooth(5, 7.8, t);
      if (t > 0 && !this.lit) { this.lit = true; fx.onFlash?.(0.35); fx.onShake?.(s.x, s.z, 0.7, 2); fx._fx('blade', s.x, y, s.z, 5); }
      if (t > 1.6 && !this.fit) { this.fit = true; this.cut.place(s.x, s.z); }
      if (t > 0 && t < 1.35) { LIGHTS.flash(x, y + 10, z, 70, 1.2, 0.15, '#ffd98a'); for (let i = 0; i < 9; i++) fx.fire.add({ x: x + rnd(-2, 2), y: y + 1, z: z + rnd(-2, 2), vx: q * rnd(-24, 24) - c * 9, vy: rnd(8, 30), vz: -c * rnd(-24, 24) - q * 9, life: rnd(0.5, 1.2), s0: 0.4, s1: 0.1, c0: [1, 0.95, 0.7], c1: [1, 0.4, 0.05], grav: 24, drag: 0.5, streak: 0.07, floor: y, fin: 0 }); }
    }
  },

  moonfall: class extends View {
    build() {
      const { m } = this;
      this.mat = new THREE.MeshStandardMaterial({ color: '#6b6058', roughness: 0.95, metalness: 0.05, emissive: '#ff5a1c', emissiveIntensity: 0.25 });
      this.rock = new THREE.Mesh(rockGeo(5), this.mat);
      this.rock.scale.setScalar(13); this.rock.visible = false; this.rock.castShadow = true; this.rock.frustumCulled = false;
      m.scene.add(this.rock);
      this.parts.push({ dispose: () => { m.scene.remove(this.rock); this.rock.geometry.dispose(); this.mat.dispose(); } });
      this.heat = this.add(new Patch(m, this.s.x, this.s.z, 34, 'float n = N(vW.xz * 0.05 + uT * 0.01), f = N(vW.xz * 0.17); float cr = smoothstep(0.09, 0.0, abs(n - f)); float k = smoothstep(1.0, 0.2, r); col = vec3(1.0, 0.3, 0.05) * (cr * 1.5 + 0.25 * n) * k; al = k * 0.35;', {}, 48, 18));
      this.heat.mesh.visible = false;
    }
    tick(age, t, dt, L) {
      const { s, fx } = this, k = clamp((age - (L - 4.2)) / 4.2, 0, 1), d = 1 - k;
      this.rock.visible = k > 0 && t < 0;
      if (this.rock.visible) {
        const q = d ** 0.92, p = this.rock.position.set(s.x + 330 * q, this.y + 6 + 470 * q, s.z + 210 * q);
        this.rock.rotation.set(age * 0.9, age * 0.6, 0);
        this.mat.emissiveIntensity = 0.3 + 2.4 * k;
        const n = fx.quality > 0.5 ? 5 : 2;
        for (let i = 0; i < n; i++) {
          const a = rnd(-9, 9), b = rnd(-9, 9), c = rnd(-9, 9);
          fx.fire.add({ x: p.x + a, y: p.y + b, z: p.z + c, vx: 26, vy: 40, vz: 16, life: rnd(0.4, 1), s0: rnd(9, 15), s1: 4, c0: [1, 0.72, 0.3], c1: [1, 0.2, 0.03], a: 0.7, fin: 0 });
          if (i < 2) fx.smoke.add({ x: p.x + a + 6, y: p.y + b + 8, z: p.z + c + 4, vx: 6, vy: 9, vz: 4, life: rnd(2.5, 4.5), s0: 9, s1: 26, c0: [0.34, 0.31, 0.29], c1: [0.6, 0.58, 0.56], a: 0.55, heat: 0.9, cool: 0.8, drag: 0.4 });
        }
        if (k > 0.05 && Math.random() < dt * 6) fx._fx('surge', p.x, this.y, p.z, 5);
        if (k > 0.5) fx.onShake?.(s.x, s.z, 0.12 + 0.2 * k, 0.2);
      }
      if (t > 0.3 && !this.fit && this.m.world.height(s.x, s.z) > 0) { this.fit = true; this.heat.place(s.x, s.z); this.heat.mesh.visible = true; }
      this.heat.u.uK.value = 1 - smooth(4, 12, t);
    }
  },

  quake: class extends View {
    build() {
      const { m, s } = this;
      this.crack = this.add(new Patch(m, s.x, s.z, s.def.r, `
        vec2 g = vW.xz / 19.0 + 0.2 * sin(vW.zx * 0.13 + vec2(1.0, 4.0)) + 0.055 * sin(vW.zx * vec2(0.61, 0.53) + vW.xz * 0.2) + 0.02 * sin(vW.zx * vec2(1.9, 2.3)), c0 = floor(g); float f1 = 9.0, f2 = 9.0;
        for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) { vec2 c = c0 + vec2(float(i), float(j)); vec2 h = fract(sin(vec2(dot(c, vec2(127.1, 311.7)), dot(c, vec2(269.5, 183.3)))) * 4375.85); float d = length(c + h - g); if (d < f1) { f2 = f1; f1 = d; } else if (d < f2) f2 = d; }
        float wide = 0.025 + 0.085 * (0.5 + 0.5 * sin(vW.x * 0.07 + vW.z * 0.05)) * (1.15 - r); float web = smoothstep(wide * 1.5, wide * 0.7, f2 - f1), deep = smoothstep(wide * 0.8, 0.0, f2 - f1); float grow = smoothstep(uAge, uAge - 0.15, r); float wave = 0.0;
        for (int i = 0; i < 3; i++) { float q = fract(uT * 0.55 + float(i) / 3.0); wave += exp(-pow((r - q) * 16.0, 2.0)) * (1.0 - q); }
        al = web * grow * 0.9 + wave * 0.3 * uShake; col = vec3(0.06, 0.046, 0.036) * web * grow + vec3(0.66, 0.53, 0.36) * wave * 0.42 * uShake + vec3(1.0, 0.34, 0.05) * deep * grow * (0.25 + pow(N(vW.xz * 0.09 + uT * 0.02), 2.0)) * 1.3 * uShake;`, { uShake: 1 }, 72, 36));
    }
    tick(age, t, dt, L) {
      const { s, m, fx } = this, on = smooth(-0.4, 0.4, t) * (1 - smooth(9.4, 10.6, t));
      this.crack.u.uAge.value = smooth(-0.2, 6, t) * 1.2; this.crack.u.uShake.value = on; this.crack.u.uK.value = 1 - smooth(11.5, 14, t); this.crack.mesh.visible = t > -0.2;
      if (on < 0.1) return;
      if (Math.random() < dt * 34) { const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * s.def.r, x = s.x + Math.cos(a) * r, z = s.z + Math.sin(a) * r; if (m.world.isLand(x, z)) { const c = m.world.soilAt(x, z), y = groundAt(m, x, z); fx.smoke.add({ x, y: y + 0.6, z, vy: rnd(2, 6), life: rnd(1.2, 2.6), s0: 2.5, s1: rnd(6, 12), c0: [c[0] * 0.8, c[1] * 0.8, c[2] * 0.8], c1: c, a: 0.55, drag: 0.8, fin: 0.05 }); if (Math.random() < 0.4) fx.chunks.add(x, y + 1, z, rnd(-3, 3), rnd(5, 11), rnd(-3, 3), rnd(0.4, 1.2), new THREE.Color(0.17, 0.15, 0.13), false); } }
      if (Math.random() < dt * 2.4) fx._fx('landslide', s.x, this.y, s.z, 8);
    }
  },

  volcano: class extends View {
    build() {
      const { m, s } = this;
      this.lava = this.add(new Patch(m, s.x, s.z, 40, `
        float sw = ang + (N(vP * 0.8) - 0.5) * 1.6; float ch = N(vec2(sw * 0.62, r * 0.35 + 0.2)); float flow = N(vec2(sw * 0.9, r * 1.5 - uT * 0.09)) * 0.6 + N(vW.xz * 0.12 - vP * uT * 0.05) * 0.4; float reach = smoothstep(uAge, uAge - 0.12, r + (ch - 0.5) * 0.7);
        float arm = smoothstep(0.42, 0.62, ch + (1.0 - r) * 0.34) * reach; float crust = smoothstep(0.42, 0.66, flow); float hot = arm * (1.0 - crust * 0.85) * uHot; float bowl = smoothstep(0.13, 0.07, r);
        col = mix(vec3(0.9, 0.13, 0.01), vec3(1.0, 0.72, 0.2), smoothstep(0.1, 0.8, 1.0 - flow)) * (hot * 1.9 + bowl * 2.4 * uHot) + vec3(0.03, 0.026, 0.025) * arm; al = max(arm * 0.93, bowl);`, { uHot: 1 }, 72, 34));
      this.n = 0; this.ash = 0;
    }
    tick(age, t, dt, L) {
      const { s, m, fx } = this, on = smooth(1.8, 3, t) * (1 - smooth(16.5, 19, t));
      while (this.n < 6 && t > this.n * 0.7 + 0.15) { this.n++; this.lava.place(s.x, s.z); }
      this.lava.mesh.visible = t > 1; this.lava.u.uAge.value = smooth(1.5, 13, t) * 1.3; this.lava.u.uHot.value = 1 - smooth(15, 23, t) * 0.96; this.lava.u.uK.value = 1 - smooth(22.6, 24, t);
      const y = m.world.height(s.x, s.z) + 1;
      if (t > -0.3 && t < 3) for (let i = 0; i < 3; i++) { const a = Math.random() * 6.28, r = rnd(4, 26), c = m.world.soilAt(s.x, s.z), x = s.x + Math.cos(a) * r, z = s.z + Math.sin(a) * r; fx.smoke.add({ x, y: groundAt(m, x, z) + 1, z, vx: Math.cos(a) * 9, vy: rnd(3, 9), vz: Math.sin(a) * 9, life: rnd(1.4, 3), s0: 4, s1: 13, c0: [c[0] * 0.7, c[1] * 0.7, c[2] * 0.7], c1: [0.5, 0.47, 0.44], a: 0.6, drag: 0.8, fin: 0.05 }); }
      if (on < 0.05) return;
      for (let i = 0; i < 3; i++) { const a = Math.random() * 6.28, v = rnd(2, 10); fx.fire.add({ x: s.x + rnd(-2, 2), y, z: s.z + rnd(-2, 2), vx: Math.cos(a) * v, vy: rnd(18, 38) * on, vz: Math.sin(a) * v, life: rnd(1, 2), s0: rnd(0.6, 1.5), s1: 0.3, c0: [1, 0.75, 0.3], c1: [1, 0.16, 0.02], grav: 22, streak: 0.05, fin: 0 }); }
      this.ash -= dt;
      if (this.ash <= 0) { this.ash = fx.quality > 0.5 ? 0.06 : 0.14; fx.smoke.add({ x: s.x + rnd(-3, 3), y: y + 2, z: s.z + rnd(-3, 3), vx: rnd(-3, 3), vy: rnd(20, 32), vz: rnd(-3, 3), life: rnd(4.5, 7.5), s0: 7, s1: rnd(26, 42), c0: [0.16, 0.14, 0.135], c1: [0.36, 0.34, 0.33], a: 0.78, heat: 0.9, cool: 1, drag: 0.42, wind: 1, fin: 0.03 }); LIGHTS.flash(s.x, y + 8, s.z, 80, 0.9, 0.2, '#ff8a3a'); }
      if (Math.random() < dt * 1.6) { fx._fx('landslide', s.x, y, s.z, 8); fx.onShake?.(s.x, s.z, 0.3, 0.6); }
    }
  },
};

export function superView(m, s) { return new (VIEWS[s.def.id] || View)(m, s); }

// ------------------------------------------------- short effects, for everyone
// A rod: a needle of white heat from the sky, and the air it leaves glowing.
ACTS.rod = (fx, x, y, z) => {
  const m = { scene: fx.scene }, b = new Beam(m, '#6fb8ff', '#ffffff', 9);
  fx._fx('rod', x, y, z, 6);
  fx.extra.push({ t: 0, life: 1.9, update(t) { const k = Math.min(1, t / 0.45); b.set(x, y + 620 * (1 - k), z, t < 0.45 ? 1.1 : 1.1 + (t - 0.45) * 1.4, 620, t < 0.45 ? 1.6 : 1.4 * (1 - (t - 0.45) / 1.45) ** 2); }, dispose: () => b.dispose() });
  fx.later.push({ t: 0.44, fn: () => { fx.onFlash?.(0.18); LIGHTS.flash(x, y + 8, z, 90, 1.4, 0.35, '#cfe6ff'); for (let i = 0; i < 26 * fx.quality; i++) { const a = Math.random() * 6.28, v = rnd(18, 42); fx.fire.add({ x, y: y + 1, z, vx: Math.cos(a) * v, vy: rnd(6, 26), vz: Math.sin(a) * v, life: rnd(0.4, 1), s0: 0.4, s1: 0.1, c0: [1, 1, 1], c1: [1, 0.5, 0.15], grav: 26, drag: 0.7, streak: 0.06, floor: y, fin: 0 }); } } });
};
ACTS.ray = (fx, by, x, z) => { fx.onRay?.(by, x, z); if (Math.random() < 0.5) fx._fx('burnray', x, 1, z, 3); };
ACTS.dart = (fx, x0, y0, z0, x, y, z) => {
  const T = 0.55;
  for (let i = 0; i < 8; i++) { const k = i / 8; fx.later.push({ t: k * T, fn: () => fx.fire.add({ x: x0 + (x - x0) * k, y: y0 + (y - y0) * k * k, z: z0 + (z - z0) * k, vx: (x - x0) / T, vy: ((y - y0) * 2 * k) / T, vz: (z - z0) / T, life: 0.16, s0: 0.6, s1: 0.3, c0: [1, 0.72, 0.3], c1: [1, 0.2, 0.04], streak: 0.07, fin: 0 }) }); }
  if (Math.random() < 0.35) fx._fx('launch', x0, y0, z0, 1);
};
ACTS.crumble = (fx, x, y, z, r) => {
  for (let i = 0; i < 7 * fx.quality + 2; i++) {
    const a = Math.random() * 6.28, d = r * rnd(0.3, 0.9), g = rnd(0.45, 0.62);
    fx.smoke.add({ x: x + Math.cos(a) * d, y: y + rnd(0.5, 4), z: z + Math.sin(a) * d, vx: Math.cos(a) * 3, vy: rnd(0.5, 2.5), vz: Math.sin(a) * 3, life: rnd(1.2, 2.4), s0: 2, s1: 6, c0: [g, g * 0.97, g * 0.92], a: 0.5, drag: 0.8, fin: 0.05 });
    if (i % 2) fx.chunks.add(x + Math.cos(a) * d, y + rnd(3, 7), z + Math.sin(a) * d, Math.cos(a) * 5, rnd(1, 6), Math.sin(a) * 5, rnd(0.4, 1.1), new THREE.Color(g * 0.5, g * 0.48, g * 0.45), false);
  }
};
ACTS.shatter = (fx, x, z, R) => {
  fx._fx('shatter', x, 1, z, 6); fx.onShake?.(x, z, 0.4, 0.8); fx.onFlash?.(0.15);
  for (let i = 0; i < 110 * fx.quality; i++) { const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * R, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, y = fx._ground(px, pz); fx.chunks.add(px, y + 1.5, pz, rnd(-7, 7), rnd(5, 16), rnd(-7, 7), rnd(0.4, 1.4), new THREE.Color(0.6, 0.82, 0.95), false); if (i % 3 === 0) fx.smoke.add({ x: px, y: y + 1, z: pz, vy: rnd(1, 4), life: rnd(1, 2), s0: 3, s1: 9, c0: [0.82, 0.92, 1], a: 0.45, drag: 0.8, fin: 0.03 }); }
};
// The asteroid lands.
ACTS.impact = (fx, x, y, z, R) => {
  fx._fx('nuke', x, y, z, 12); fx.onFlash?.(1); fx.onShake?.(x, z, 1, 4); fx.onShock?.(x, z, R * 3, 1);
  fx._glare(x, y + 12, z, 34); LIGHTS.flash(x, y + 24, z, 240, 2, 1.2, '#ffb36a');
  for (const [d, k, life] of [[0, 1.6, 1.6], [0.35, 2.4, 2.4], [0.9, 3.2, 3.2]]) fx._ring(x, y + 2, z, R * k, life, '#ffe0b8', 0.8, false, d);
  const c = fx.soilAt?.(x, z) || [0.45, 0.4, 0.34], q = fx.quality;
  for (let i = 0; i < 90 * q; i++) {
    const a = Math.random() * 6.28, v = rnd(16, 62);
    fx.smoke.add({ x: x + Math.cos(a) * 12, y: y + 2, z: z + Math.sin(a) * 12, vx: Math.cos(a) * v, vy: rnd(2, 12), vz: Math.sin(a) * v, life: rnd(2.6, 5.5), s0: 8, s1: rnd(18, 34), c0: [c[0] * 0.75, c[1] * 0.75, c[2] * 0.75], c1: [0.55, 0.52, 0.48], a: 0.75, drag: 1.1, fin: 0.02, heat: i % 3 ? 0 : 0.85, cool: 1.2 });
    if (i % 2) fx.smoke.add({ x: x + rnd(-10, 10), y: y + 4, z: z + rnd(-10, 10), vx: rnd(-8, 8), vy: rnd(24, 62), vz: rnd(-8, 8), life: rnd(4, 8), s0: 10, s1: rnd(24, 40), c0: [0.3, 0.26, 0.23], c1: [0.5, 0.47, 0.44], a: 0.8, drag: 0.8, heat: 0.95, cool: 1.8, fin: 0.02 });
    const u = rnd(20, 48); fx.chunks.add(x, y + 4, z, Math.cos(a) * u, rnd(18, 46), Math.sin(a) * u, rnd(0.8, 3), new THREE.Color(0.2, 0.17, 0.15), i % 2 === 0);
  }
  for (let i = 0; i < 9; i++) { const a = Math.random() * 6.28, r = rnd(26, R * 0.9), px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; if ((fx.depthAt?.(px, pz) ?? 1) > 0) fx._burn(px, fx._ground(px, pz) + 0.4, pz, rnd(2.5, 4.5), 16); }
};
// The ground tears open along a line; embers glow in the depth.
ACTS.crack = (fx, x, z, R, deg) => {
  const m = fx.match, a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  fx._fx('landslide', x, 1, z, 9); fx._fx('explosion', x, 1, z, 11); fx.onShake?.(x, z, 0.9, 1.4);
  for (let i = 0; i < 40 * fx.quality; i++) { const k = rnd(-R, R), px = x + c * k + rnd(-3, 3), pz = z + s * k + rnd(-3, 3), y = fx._ground(px, pz), so = fx.soilAt?.(px, pz) || [0.45, 0.4, 0.34]; fx.smoke.add({ x: px, y: y + 1, z: pz, vx: -s * rnd(-7, 7), vy: rnd(4, 13), vz: c * rnd(-7, 7), life: rnd(1.5, 3.2), s0: 3.5, s1: 11, c0: [so[0] * 0.75, so[1] * 0.75, so[2] * 0.75], c1: so, a: 0.65, drag: 0.9, fin: 0.03 }); if (i % 2) fx.chunks.add(px, y + 1, pz, -s * rnd(-8, 8), rnd(8, 20), c * rnd(-8, 8), rnd(0.6, 1.8), new THREE.Color(0.2, 0.17, 0.14), false); }
  if (!m) return;
  let p = null;
  fx.extra.push({ t: 0, life: 7, update(t) {
    if (t > 0.35 && !p) p = new Patch(m, x, z, R, 'float c = cos(uA), q = sin(uA); float al1 = vP.x * c + vP.y * q, of = (vP.y * c - vP.x * q) * uR + (N(vec2(al1 * 0.6 + 0.2, 0.7)) - 0.5) * 7.0; float w = 3.4 * (1.0 - al1 * al1); float k = smoothstep(w, 0.0, abs(of)); float n = N(vW.xz * 0.1 - uT * 0.03); col = mix(vec3(0.8, 0.1, 0.01), vec3(1.0, 0.65, 0.2), k * n) * k * (0.35 + 1.2 * n) * 1.5; al = k * 0.4;', { uA: a }, 56, 30);
    if (p) p.u.uK.value = Math.min(1, (t - 0.35) * 2) * (1 - smooth(4, 7, t));
  }, dispose: () => p?.dispose() });
};
// A burning rock thrown from (x0, y0, z0) to (x, y, z) in T seconds.
ACTS.lava = (fx, x0, y0, z0, x, y, z, T) => {
  const G = 26, vy = (y - y0) / T + (G * T) / 2, n = Math.round(T * 22);
  for (let i = 0; i < n; i++) { const t = (i / n) * T; fx.later.push({ t, fn: () => {
    const px = x0 + (x - x0) * (t / T), py = y0 + vy * t - (G * t * t) / 2, pz = z0 + (z - z0) * (t / T);
    fx.fire.add({ x: px, y: py, z: pz, life: 0.35, s0: 2.6, s1: 0.8, c0: [1, 0.72, 0.28], c1: [1, 0.15, 0.02], a: 0.95, fin: 0 });
    if (i % 2) fx.smoke.add({ x: px, y: py, z: pz, vy: 1, life: rnd(1, 1.9), s0: 1.2, s1: 4, c0: [0.2, 0.18, 0.17], c1: [0.42, 0.4, 0.39], a: 0.45, heat: 0.7, cool: 0.35, drag: 0.4 });
  } }); }
  fx._fx('cannon', x0, y0, z0, 3);
};

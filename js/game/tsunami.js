// Tsunamis. Heavy weapons that hit the sea add up; enough of them within a
// short time and place raise a wave. It spreads round islands and headlands,
// grows in the shallows and runs up low coasts. The host decides the damage;
// every player works out the same wave from where and how strong it started.

import * as THREE from 'three';
import { CELL, GRID, HALF, WORLD_SIZE } from './grid.js';
import { ATMOS, SKY } from './scene.js';

// How much each weapon stirs the sea.
const STIR = { cruise: 0.7, tomahawk: 0.7, bomb: 0.6, warhead: 1.7, hpm: 2.4, ballistic: 2.5, slbm: 2.5 };
const NEAR = 120, WINDOW = 30; // metres and seconds within which impacts add up
export const ENOUGH = 5; // two ballistic missiles
const REST = 40; // seconds before ordinary missiles can raise the next one
const SEA_SPEED = 15, LAND_SPEED = 8; // metres a second
const SWELL = 3; // seconds in which the wave gathers
const STEPS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1], [2, 1], [2, -1], [-2, 1], [-2, -1], [1, 2], [1, -2], [-1, 2], [-1, -2]];

export class Tsunamis {
  constructor(match) {
    this.m = match;
    this.hits = [];
    this.waves = [];
    this.last = -99;
  }

  // Host: a weapon went off at sea.
  hit(x, z, pr) {
    const m = this.m;
    if (m.role === 'client' || !m.world.hasSea || m.world.height(x, z) > -2.5 || !m.world.isSea(x, z)) return;
    const E = pr.nuclear ? (pr.hbomb ? 20 : pr.atomic ? 14 : 10) : STIR[pr.kind];
    if (!E) return;
    this.hits = this.hits.filter((h) => m.time - h.t < WINDOW);
    this.hits.push({ x, z, t: m.time, E });
    const near = this.hits.filter((h) => Math.hypot(h.x - x, h.z - z) < NEAR);
    const sum = near.reduce((s, h) => s + h.E, 0);
    if (sum < ENOUGH || (!pr.nuclear && m.time - this.last < REST)) return;
    this.hits = this.hits.filter((h) => !near.includes(h));
    const cx = near.reduce((s, h) => s + h.x * h.E, 0) / sum, cz = near.reduce((s, h) => s + h.z * h.E, 0) / sum;
    const at = m.world.isSea(cx, cz) ? { x: cx, z: cz } : { x, z };
    this.raise(at.x, at.z, Math.min(24, sum), pr.owner);
  }

  // Host: raise a wave of energy E there.
  raise(x, z, E, by = -1) {
    const m = this.m;
    this.last = m.time;
    m.effects.tsunami(Math.round(x), Math.round(z), Math.round(E * 10) / 10, Math.round(m.time * 10) / 10, by);
  }

  // Everyone: the wave starts at (x, z) at time t0.
  start(x, z, E, t0, by) {
    const m = this.m;
    const w = spread(m.world, x, z, E);
    if (!w) return;
    Object.assign(w, { t0, by, id: `${x},${z},${t0}`, done: new Set(), next: 0, spray: 0 });
    // when it reaches each nation's shore, and how high it stands there
    w.coast = m.players.map(() => null);
    for (const k of w.order) {
      const o = m.world.cellOwner[k];
      if (o < 0 || w.A[k] < 0.9) continue;
      const c = w.coast[o];
      if (!c) w.coast[o] = { k, T: w.T[k], A: w.A[k] }; else if (w.A[k] > c.A) c.A = w.A[k];
    }
    w.view = new WaveView(m, w);
    this.waves.push(w);
    const mine = w.coast[m.local.index];
    const p = mine ? m.world.cellCentre(mine.k % GRID, Math.floor(mine.k / GRID)) : { x, z };
    m.dispatchEvent(new CustomEvent('tsunami', { detail: { wave: w, danger: !!mine, x: p.x, z: p.z } }));
  }

  // Seconds until the next wave reaches this nation's land, with its height.
  threat(index) {
    let best = null;
    for (const w of this.waves) {
      const c = w.coast[index];
      if (!c) continue;
      const left = w.t0 + c.T - this.m.time;
      if (left > -9 && (!best || left < best.left)) best = { left, height: c.A, ...this.m.world.cellCentre(c.k % GRID, Math.floor(c.k / GRID)) };
    }
    return best;
  }

  update(dt) {
    const m = this.m;
    for (let i = this.waves.length - 1; i >= 0; i--) {
      const w = this.waves[i], age = m.time - w.t0;
      if (age > w.end + 12) { w.view.dispose(); this.waves.splice(i, 1); continue; }
      w.view.update(age);
      w.next -= dt;
      if (w.next > 0) continue;
      w.next = 0.2;
      if (m.role !== 'client') this._strike(w, age);
      this._spray(w, age);
    }
  }

  // Whatever the front has reached is hit once: by the depth of the water on
  // land, by its height at sea.
  _strike(w, age) {
    const m = this.m, W = m.world;
    for (const e of [...m.entities.values()]) {
      if (e.dead || e.carrier || e.drop || w.done.has(e.id) || (e.domain === 'air' && !e.landed)) continue;
      const { i, j } = W.cellOf(e.x, e.z), k = j * GRID + i;
      if (w.T[k] > age) continue; // not reached (yet)
      w.done.add(e.id);
      const h = W.height(e.x, e.z), deep = w.A[k] - Math.max(0, h);
      if (deep < 0.3) continue;
      const by = w.by >= 0 && m.foes(e.owner, w.by) ? w.by : null;
      if (e.domain === 'sea') m.damage(e, deep * (e.dived ? 25 : 70), by);
      else if (e.kind === 'building') m.damage(e, e.def.sea ? deep * 90 : 90 + deep * 190, by);
      else m.damage(e, 60 + deep * 150, by);
    }
    m.mines = m.mines.filter((mn) => { const { i, j } = W.cellOf(mn.x, mn.z), k = j * GRID + i; return !(w.T[k] <= age && w.A[k] > 2.5); });
  }

  // Spray and roar where the front breaks on the shore.
  _spray(w, age) {
    const m = this.m, L = w.order;
    while (w.spray < L.length && w.T[L[w.spray]] < age - 0.9) w.spray++;
    let end = w.spray;
    while (end < L.length && w.T[L[end]] < age + 0.3) end++;
    if (end === w.spray) return;
    const n = Math.min(7, end - w.spray) * m.effects.quality;
    let loud = null;
    for (let i = 0; i < n; i++) {
      const k = L[w.spray + Math.floor(Math.random() * (end - w.spray))], c = m.world.cellCentre(k % GRID, Math.floor(k / GRID));
      const h = m.world.height(c.x, c.z);
      if (h < -7 || w.A[k] < Math.max(0.4, h)) continue;
      loud = c;
      m.effects.surf(c.x, Math.max(h, w.A[k] * 0.8), c.z, w.A[k]);
    }
    if (loud) m.effects._fx('surge', loud.x, 1, loud.z, 3);
  }

  dispose() { for (const w of this.waves) w.view.dispose(); this.waves = []; }
}

// How the wave travels: arrival time T and height A for every cell it reaches.
function spread(world, x, z, E) {
  const N = GRID * GRID, T = new Float32Array(N).fill(Infinity), A = new Float32Array(N), run = new Float32Array(N);
  const ox = new Float32Array(N), oz = new Float32Array(N), oT = new Float32Array(N); // where the front seems to come from
  const seen = new Uint8Array(N), order = [], H = world.cellH;
  const A0 = Math.min(9.5, 1.95 * Math.sqrt(E)), R = 170 + E * 24;
  const { i, j } = world.cellOf(x, z), s = j * GRID + i;
  if (H[s] > 0) return null;
  T[s] = SWELL; oT[s] = SWELL; A[s] = A0; ox[s] = x; oz[s] = z;
  // buckets of a tenth of a second instead of a heap
  const B = 10, buckets = [];
  buckets[SWELL * B] = [s];
  const put = (k) => { const b = Math.floor(T[k] * B); (buckets[b] ||= []).push(k); };
  for (let b = 0; b < buckets.length; b++) {
    const list = buckets[b];
    if (!list) continue;
    for (let q = 0; q < list.length; q++) {
      const k = list[q];
      if (seen[k] || Math.floor(T[k] * B) < b) continue;
      seen[k] = 1;
      order.push(k);
      const ci = k % GRID, cj = (k - ci) / GRID, dry = H[k] > 0;
      for (const [di, dj] of STEPS) {
        const ni = ci + di, nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= GRID || nj >= GRID) continue;
        const n = nj * GRID + ni;
        if (seen[n]) continue;
        if (Math.abs(di) + Math.abs(dj) === 3 && (H[cj * GRID + ci + Math.sign(di)] > 0 || H[(cj + Math.sign(dj)) * GRID + ci] > 0)) continue; // no leaps over a headland
        const step = Math.hypot(di, dj) * CELL, px = -HALF + (ni + 0.5) * CELL, pz = -HALF + (nj + 0.5) * CELL, h = H[n];
        if (dry || h > 0) {
          // running up the land: slower, and lower with every metre
          const far = run[k] + step, base = dry ? A[k] : A[k] * 1.2, a = base - step * 0.055;
          const t = T[k] + step / LAND_SPEED;
          if (a < 0.35 || a <= h) continue; // too high for the water
          if (h <= 0 && far > 60) continue;
          if (t < T[n]) { T[n] = t; A[n] = a; run[n] = far; ox[n] = px; oz[n] = pz; oT[n] = t; put(n); }
          continue;
        }
        const d0 = Math.hypot(-HALF + (ci + 0.5) * CELL - ox[k], -HALF + (cj + 0.5) * CELL - oz[k]), d1 = Math.hypot(px - ox[k], pz - oz[k]);
        let t = oT[k] + d1 / SEA_SPEED, from = k, bent = false;
        if (d1 - d0 < step * 0.35 && k !== s) { t = T[k] + step / SEA_SPEED; bent = true; } // round a corner
        const total = (t - SWELL) * SEA_SPEED;
        if (total > R) continue;
        if (t < T[n] - 1e-4 && t >= T[k]) {
          T[n] = t;
          if (bent) { ox[n] = -HALF + (ci + 0.5) * CELL; oz[n] = -HALF + (cj + 0.5) * CELL; oT[n] = T[k]; } else { ox[n] = ox[from]; oz[n] = oz[from]; oT[n] = oT[from]; }
          const fade = Math.sqrt(1 - total / R), shoal = h > -10 ? 0.72 + 0.28 * (1 + h / 10) : 0.72;
          A[n] = A0 * fade * shoal * (bent ? 0.96 : 1);
          put(n);
        }
      }
    }
  }
  return { x, z, E, A0, T, A, order, end: order.length ? T[order[order.length - 1]] : 0 };
}

const VERT = `
attribute vec2 aWave; // arrival time, height
uniform float uAge; uniform float uGo;
varying vec3 vW; varying float vS; varying float vA;
float rise(float s) { return smoothstep(-1.5, 0.0, s) * (exp(-max(s, 0.0) * 0.62) + 0.34 * exp(-max(s - 2.6, 0.0) * 0.5) * smoothstep(1.4, 2.6, s)) ; }
void main() {
  vS = uAge - aWave.x;
  vA = aWave.y;
  vec3 p = position;
  float roll = sin(p.x * 0.21 + p.z * 0.13 + uGo * 2.0) * 0.1 + sin(p.z * 0.33 - p.x * 0.09 - uGo * 2.7) * 0.07;
  p.y = 0.04 + aWave.y * rise(vS) * (1.0 + roll);
  vW = p;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const FRAG = `
uniform float uGo; uniform sampler2D uCloudTex; uniform vec3 uSun; uniform float uGloom; uniform sampler2D uFow; uniform float uHalf;
varying vec3 vW; varying float vS; varying float vA;
void main() {
  float up = vW.y / max(vA, 0.1);
  vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));
  if (n.y < 0.0) n = -n;
  float n1 = texture2D(uCloudTex, vW.xz * 0.045 + vec2(uGo * 0.03, -uGo * 0.02)).r, n2 = texture2D(uCloudTex, vW.zx * 0.16 - uGo * 0.05).r;
  n = normalize(n + vec3(n1 - 0.5, 0.0, n2 - 0.5) * 0.7);
  vec3 V = normalize(cameraPosition - vW);
  float lit = 0.35 + 0.65 * max(0.0, dot(n, uSun));
  float fr = pow(1.0 - max(0.0, dot(n, V)), 3.0);
  // water lifted from the floor: greener and thinner toward the crest, muddy as it falls back
  vec3 col = mix(vec3(0.02, 0.13, 0.2), vec3(0.09, 0.42, 0.42), smoothstep(0.25, 1.0, up));
  col = mix(col, vec3(0.2, 0.19, 0.14), smoothstep(1.5, 5.0, vS) * 0.45);
  col = col * lit * (1.25 - 0.5 * uGloom) + vec3(0.6, 0.72, 0.82) * fr * 0.45 * (1.0 - 0.5 * uGloom);
  col += vec3(1.0, 0.92, 0.75) * pow(max(0.0, dot(reflect(-V, n), uSun)), 90.0) * 1.4 * (1.0 - uGloom);
  // foam: a white crest that breaks in front, lace on its back
  float crest = smoothstep(-0.95, -0.3, vS) * smoothstep(0.75, 0.05, vS);
  float fine = texture2D(uCloudTex, vW.xz * 0.31 - vec2(uGo * 0.09, 0.0)).r;
  float lace = smoothstep(0.02, 0.16, n1 * 0.45 + n2 * 0.35 + fine * 0.35 - 0.56 - smoothstep(0.4, 5.0, vS) * 0.12);
  float streak = smoothstep(0.35, 0.75, fine) * smoothstep(-0.95, -0.5, vS) * smoothstep(0.1, -0.5, vS) * 0.5; // water falling down the face
  float foam = clamp(crest * (0.3 + 0.8 * lace) + streak + lace * smoothstep(5.5, 0.4, vS) * step(0.0, vS) * 0.5, 0.0, 0.95) * smoothstep(0.25, 1.6, vA);
  col = mix(col, vec3(0.8, 0.86, 0.9) * (0.5 + 0.45 * lit) * (1.0 - 0.3 * uGloom), foam);
  float a = smoothstep(0.06, 0.5, vW.y) * smoothstep(-1.5, -1.0, vS);
  float fow = texture2D(uFow, (vW.xz + uHalf) / (uHalf * 2.0)).r;
  col = mix(vec3(0.035, 0.05, 0.075), col, 0.16 + 0.84 * fow);
  gl_FragColor = vec4(col, clamp(a * (0.8 + foam * 0.2), 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// The moving water: one mesh over the cells the wave reaches, shaped in the
// vertex shader from each point's arrival time.
class WaveView {
  constructor(m, w) {
    this.m = m;
    const pos = [], dat = [], idx = [], id = new Map(), H = m.world.cellH;
    const vert = (i, j) => {
      const k = j * GRID + i;
      if (id.has(k)) return id.get(k);
      let T = w.T[k], A = w.A[k];
      if (!Number.isFinite(T)) {
        // just past the flood's edge: the neighbours' level, so the ground hides the seam
        let n = 0, st = 0, sa = 0;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
          const q = (j + dj) * GRID + i + di;
          if (i + di < 0 || j + dj < 0 || i + di >= GRID || j + dj >= GRID || !Number.isFinite(w.T[q])) continue;
          n++; st += w.T[q]; sa += w.A[q];
        }
        if (!n) return -1;
        T = st / n + 0.4; A = (sa / n) * (H[k] > 0 ? 0.85 : 0.3);
      }
      const v = pos.length / 3;
      pos.push(-HALF + (i + 0.5) * CELL, 0, -HALF + (j + 0.5) * CELL);
      dat.push(T, A);
      id.set(k, v);
      return v;
    };
    const quad = new Set();
    for (const k of w.order) {
      const i = k % GRID, j = (k - i) / GRID;
      for (const [a, b] of [[i, j], [i - 1, j], [i, j - 1], [i - 1, j - 1]]) {
        if (a < 0 || b < 0 || a >= GRID - 1 || b >= GRID - 1) continue;
        const q = b * GRID + a;
        if (quad.has(q)) continue;
        quad.add(q);
        const p0 = vert(a, b), p1 = vert(a + 1, b), p2 = vert(a, b + 1), p3 = vert(a + 1, b + 1);
        if (p0 < 0 || p1 < 0 || p2 < 0 || p3 < 0) continue;
        if ((a + b) % 2) idx.push(p0, p2, p1, p1, p2, p3); else idx.push(p0, p2, p3, p0, p3, p1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aWave', new THREE.Float32BufferAttribute(dat, 2));
    g.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, side: THREE.DoubleSide,
      uniforms: { uAge: { value: 0 }, uGo: ATMOS.uAtmosT, uCloudTex: ATMOS.uCloudTex, uGloom: ATMOS.uGloom, uSun: { value: SKY.sunDir }, uFow: { value: m.fog.texture }, uHalf: { value: WORLD_SIZE / 2 } },
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    m.scene.add(this.mesh);
  }
  update(age) { this.mat.uniforms.uAge.value = age; }
  dispose() { this.m.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mat.dispose(); }
}

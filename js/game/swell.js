// The sea in motion. Explosions at sea send rings of waves outwards, and a
// tsunami lifts everything in its way. Ships ride both: they rise, pitch and
// roll with the water under them (every player works that out alone) and slide
// along with it (the host moves them).

import * as THREE from 'three';
import { CELL, GRID, HALF } from './grid.js';
import { ACTS } from './effects.js';

export const MAX_RINGS = 6; // rings the water shader can show at once
const SPEED = 12, LONG = 15, LIFE = 9; // metres a second, metres from crest to crest, seconds
const K = (Math.PI * 2) / LONG;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// The water a tsunami lifts, s seconds after its front arrives (as in its shader).
const rise = (s) => smooth(-1.5, 0, s) * (Math.exp(-Math.max(s, 0) * 0.62) + 0.34 * Math.exp(-Math.max(s - 2.6, 0) * 0.5) * smooth(1.4, 2.6, s));
// Which way it drags: forward with the front, then back as it runs out.
const drag = (s) => (s < 1.8 ? smooth(-1.1, -0.1, s) * (1 - smooth(0.9, 1.8, s)) : -0.3 * smooth(1.8, 3, s) * (1 - smooth(5, 8.5, s)));

export class Swell {
  constructor(match) {
    this.m = match;
    this.rings = []; // { x, z, t0, a: height in metres, r: radius of the churned water }
    // for the water shader: x, z, age, height, and the churned patch
    this.view = Array.from({ length: MAX_RINGS }, () => new THREE.Vector4(0, 0, 0, 0));
    this.churn = Array.from({ length: MAX_RINGS }, () => new THREE.Vector2(0, 1));
    this.count = { value: 0 };
  }

  // Something of this size (as in Effects.explosion) went off in the water.
  ring(x, z, size) {
    const a = Math.min(4.2, 0.16 * size ** 1.08);
    if (a < 0.25) return;
    this.rings.push({ x, z, t0: this.m.time, a, r: Math.min(46, 2.5 + size * 1.5) });
    if (this.rings.length > 14) this.rings.shift();
  }

  update() {
    const t = this.m.time, stay = 22; // the churned patch outlives the rings
    this.rings = this.rings.filter((q) => t - q.t0 < stay && q.t0 <= t + 1);
    const list = [...this.rings].sort((p, q) => q.a * (stay - (t - q.t0)) - p.a * (stay - (t - p.t0))).slice(0, MAX_RINGS);
    this.count.value = list.length;
    list.forEach((q, i) => {
      const age = t - q.t0;
      this.view[i].set(q.x, q.z, age, q.a * Math.max(0, 1 - age / LIFE));
      this.churn[i].set(q.r * (0.55 + 0.45 * Math.min(1, age / 2.5)), Math.min(1, age * 3) * (1 - smooth(9, stay, age)));
    });
  }

  // How far the water stands above calm sea at (x, z).
  level(x, z) {
    const t = this.m.time;
    let h = 0;
    for (const q of this.rings) {
      const age = t - q.t0;
      if (age > LIFE) continue;
      const d = Math.hypot(x - q.x, z - q.z), s = d - SPEED * age;
      if (Math.abs(s) > LONG * 2) continue;
      h += q.a * (1 - age / LIFE) * Math.exp(-((s / LONG) ** 2)) * Math.cos(K * s) / (1 + d / 55);
    }
    for (const w of this.m.tsunamis.waves) {
      const f = front(w, x, z);
      if (f) h += f.A * rise(t - w.t0 - f.T);
    }
    return h;
  }

  // The speed the moving water gives a ship, in metres a second.
  flow(x, z) {
    const t = this.m.time;
    let vx = 0, vz = 0;
    for (const q of this.rings) {
      const age = t - q.t0;
      if (age > LIFE) continue;
      const dx = x - q.x, dz = z - q.z, d = Math.hypot(dx, dz) || 1, s = d - SPEED * age;
      if (Math.abs(s) > LONG * 1.4) continue;
      const v = (q.a * 1.7 * (1 - age / LIFE) * Math.exp(-((s / LONG) ** 2)) * (0.35 + 0.65 * Math.cos(K * s))) / (1 + d / 45);
      vx += (dx / d) * v; vz += (dz / d) * v;
    }
    for (const w of this.m.tsunamis.waves) {
      const f = front(w, x, z);
      if (!f) continue;
      const s = t - w.t0 - f.T;
      if (s < -1.2 || s > 8.5) continue;
      const v = Math.min(9, f.A * 1.7) * drag(s);
      vx += f.gx * v; vz += f.gz * v;
    }
    return { vx, vz };
  }

  // Host, every step: the water takes ships along and turns their bows.
  carry(dt) {
    const m = this.m;
    if (!this.rings.length && !m.tsunamis.waves.length) return;
    for (const e of m.entities.values()) {
      if (e.dead || e.kind !== 'unit' || e.domain !== 'sea' || e.carrier) continue;
      const { vx, vz } = this.flow(e.x, e.z), v = Math.hypot(vx, vz);
      if (v < 0.05) continue;
      const k = (e.dived ? 0.25 : 1) * (1.35 - Math.min(0.75, (e.def.size || 1) * 0.28)); // big hulls move less
      m.helm.slide(e, vx * k * dt, vz * k * dt);
      // a wave from the side swings the ship round, bow or stern to it
      const side = Math.atan2(vz, vx) - e.heading;
      e.heading += -Math.sin(side * 2) * Math.min(0.5, v * 0.05) * k * dt;
      e.tossed = m.time;
    }
  }

  // Every frame: how a ship lies in the water. Returns height, pitch and roll
  // on top of the ordinary swell.
  ride(e, dt) {
    const r = e.ride || (e.ride = { y: 0, pitch: 0, roll: 0, sway: 0, vy: 0 });
    const busy = this.rings.length || this.m.tsunamis.waves.length;
    if (!busy && r.sway < 0.004 && Math.abs(r.y) < 0.02) { r.y = r.pitch = r.roll = r.sway = 0; return r; }
    const k = e.dived ? 0.22 : 1, l = Math.max(3, e.radius * 0.62), b = Math.max(1.6, e.radius * 0.24);
    let y = 0, pitch = 0, roll = 0;
    if (busy) {
      const c = Math.cos(e.heading), s = Math.sin(e.heading);
      const bow = this.level(e.x + c * l, e.z + s * l), stern = this.level(e.x - c * l, e.z - s * l);
      const port = this.level(e.x + s * b * 2, e.z - c * b * 2), star = this.level(e.x - s * b * 2, e.z + c * b * 2);
      y = (bow + stern + port + star) / 4;
      pitch = Math.atan2(bow - stern, l * 2);
      roll = Math.atan2(star - port, b * 4);
    }
    const f = Math.min(1, dt * 7), was = r.y;
    r.y += (y * k - r.y) * f;
    r.pitch += (clamp(pitch, -0.5, 0.5) * k - r.pitch) * f;
    r.roll += (clamp(-roll * 1.25, -0.55, 0.55) * k - r.roll) * f;
    // it keeps rocking after the wave has passed
    r.sway = Math.max(r.sway * Math.exp(-dt * 0.3), Math.min(0.2, Math.abs(r.y - was) / Math.max(dt, 0.005) * 0.04 * k));
    return r;
  }
}

// The front of a tsunami at a point: arrival time T, height A and the way it
// runs (gx, gz), from the cells around it.
function front(w, x, z) {
  const fx = clamp((x + HALF) / CELL - 0.5, 0, GRID - 1.001), fz = clamp((z + HALF) / CELL - 0.5, 0, GRID - 1.001);
  const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, k = j * GRID + i, T = w.T;
  const a = T[k], b = T[k + 1], c = T[k + GRID], d = T[k + GRID + 1];
  if (!(a < 1e6 && b < 1e6 && c < 1e6 && d < 1e6)) {
    const n = Math.round(fz) * GRID + Math.round(fx);
    return T[n] < 1e6 ? { T: T[n], A: w.A[n], gx: 0, gz: 0 } : null;
  }
  const A = w.A, t = (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
  let gx = b - a + (d - c), gz = c - a + (d - b);
  const n = Math.hypot(gx, gz) || 1;
  gx /= n; gz /= n;
  return { T: t, A: (A[k] * (1 - u) + A[k + 1] * u) * (1 - v) + (A[k + GRID] * (1 - u) + A[k + GRID + 1] * u) * v, gx, gz };
}

// Water thrown up by a heavy weapon: a tall white column with a skirt of
// spray, a second burst when it falls back, and the ring of waves. `floor`:
// how deep the sea is there; from the shallows it brings up mud.
const rnd = (a, b) => a + Math.random() * (b - a);
const SPRAY = [0.88, 0.94, 0.97], MUD = [0.42, 0.38, 0.3];
ACTS.seablast = (fx, x, z, size, floor) => {
  const q = fx.quality, mud = clamp(1 - floor / 7, 0, 1), up = 9 + size * 2.1;
  const tint = (k) => SPRAY.map((v, i) => (v * (1 - mud * 0.55) + MUD[i] * mud * 0.55) * k);
  fx._fx('splash', x, 0, z, size);
  fx.match?.swell.ring(x, z, size);
  fx._column(x, z, size);
  // the core of the column
  for (let i = 0; i < (10 + size * 2.4) * q; i++) {
    const a = Math.random() * 6.28, t = Math.random(), sp = up * rnd(0, 0.09 + 0.12 * (1 - t));
    fx.smoke.add({ x: x + Math.cos(a) * size * 0.3, y: 0.5, z: z + Math.sin(a) * size * 0.3, vx: Math.cos(a) * sp, vy: up * (0.45 + 0.75 * t), vz: Math.sin(a) * sp, life: rnd(1.6, 2.6) + size * 0.07, s0: size * 0.34, s1: size * rnd(0.8, 1.35), c0: tint(rnd(0.9, 1.05)), c1: SPRAY, a: 0.72, grav: 12.5, drag: 0.25, fin: 0.02, wind: 0.3 });
  }
  // a skirt of spray running out over the water
  for (let i = 0; i < (12 + size * 2) * q; i++) {
    const a = Math.random() * 6.28, sp = size * rnd(1.6, 2.8);
    fx.smoke.add({ x: x + Math.cos(a) * size * 0.5, y: rnd(0.4, 1.4), z: z + Math.sin(a) * size * 0.5, vx: Math.cos(a) * sp, vy: rnd(0.6, 2.6), vz: Math.sin(a) * sp, life: rnd(1.8, 3.2), s0: size * 0.4, s1: size * rnd(1.2, 2), c0: tint(rnd(0.9, 1.02)), c1: SPRAY, a: 0.5, drag: 1.8, fin: 0.05, wind: 0.5 });
  }
  fx._ring(x, 0.26, z, size * 6.5, 3.6, '#d6eaf4', 0.3, true, 0.35);
  // it falls back: the hole in the sea closes with a second, thinner jet
  fx.later.push({ t: 1.5 + size * 0.05, fn: () => {
    fx._column(x + rnd(-1, 1), z + rnd(-1, 1), size * 0.55);
    fx._ring(x, 0.24, z, size * 3.6, 2.4, '#e4f2f8', 0.4, true);
  } });
  if (size > 7) for (let i = 0; i < 3; i++) fx.later.push({ t: 3 + i * 1.2, fn: () => { for (let j = 0; j < 5 * q; j++) { const a = Math.random() * 6.28, d = Math.random() * size; fx.smoke.add({ x: x + Math.cos(a) * d, y: 0.3, z: z + Math.sin(a) * d, vy: rnd(0.5, 1.6), life: rnd(1.6, 2.8), s0: size * 0.2, s1: size * 0.55, c0: SPRAY, a: 0.3, drag: 0.6, wind: 0.4 }); } } });
};

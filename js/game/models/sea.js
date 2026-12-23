// The navy. y = 0 is the waterline; hulls reach below it because the sea is
// clear near the surface. The bow points to +X.

import { P, SHAPES } from './palette.js';

const lerp = (a, b, t) => a + (b - a) * t;

// ------------------------------------------------------------ shared parts
// Hull through stations from stern to bow: x, w deck half width, wl waterline
// half width, y deck height, d draft, rk how far the stem leans forward.
function hull(k, st, { p = P.hull, boot = P.boot2, anti = P.anti, deck = P.deck, wall = 0 } = {}) {
  const row = (s) => {
    const all = s.y + s.d, at = (y, z) => [s.x - (s.rk || 0) * (1 - (y + s.d) / all) ** 1.3, y, z];
    const r = [at(s.y, s.w), at(s.y * 0.5, lerp(s.w, s.wl, 0.66)), at(0.16, s.wl), at(-0.04, s.wl * 0.99), at(-s.d * 0.55, s.wl * 0.9), at(-s.d * 0.92, s.wl * 0.5), at(-s.d, 0)];
    return k.hi ? r : [r[0], r[2], r[3], r[6]];
  };
  const paints = k.hi ? [p, p, boot, anti, anti, anti] : [p, boot, anti];
  const R = st.map(row), T = [], Q = [];
  for (const side of [1, -1]) {
    const f = (v) => [v[0], v[1], v[2] * side];
    for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < R[i].length - 1; j++) {
      const a = f(R[i][j]), b = f(R[i + 1][j]), c = f(R[i + 1][j + 1]), d = f(R[i][j + 1]);
      if (side > 0) k._quad(T, a, d, c, b); else k._quad(T, a, b, c, d);
      Q.push(paints[j], paints[j]);
    }
    // transom
    for (let j = 0; j < R[0].length - 1; j++) {
      const a = f(R[0][j]), d = f(R[0][j + 1]), m = [a[0], a[1], 0], n = [d[0], d[1], 0];
      if (side > 0) k._quad(T, m, n, d, a); else k._quad(T, a, d, n, m);
      Q.push(paints[j], paints[j]);
    }
  }
  k.meta.mud = false;
  k._emit(T, (t) => Q[t], 32);
  const D = [], W = [], dy = wall;
  for (let i = 0; i < st.length - 1; i++) {
    const a = R[i][0], b = R[i + 1][0];
    k._quad(D, [a[0], a[1] - dy, a[2]], [b[0], b[1] - dy, b[2]], [b[0], b[1] - dy, -b[2]], [a[0], a[1] - dy, -a[2]]);
    if (dy) for (const s of [1, -1]) { // bulwark, seen from inside
      const A = [a[0], a[1], a[2] * s], B = [b[0], b[1], b[2] * s], C = [b[0], b[1] - dy, b[2] * s], E = [a[0], a[1] - dy, a[2] * s];
      if (s > 0) k._quad(W, A, B, C, E); else k._quad(W, B, A, E, C);
    }
  }
  k._emit(D, deck, 20);
  if (dy) k._emit(W, p, 30);
}

function wake(k, bow, len, half) {
  const L = len / 0.34, W = (half * 2.15) / 0.17;
  k.fx('wake', 'wake', SHAPES.wake, [bow - L / 2, 0.14, 0], [L, 1, W]);
}

// A painted line on a deck between two points.
function line(k, x0, z0, x1, z1, w, p, y) {
  const l = Math.hypot(x1 - x0, z1 - z0) || 1, nx = (-(z1 - z0) / l) * w / 2, nz = ((x1 - x0) / l) * w / 2;
  k.mark([[x0 + nx, -(z0 + nz)], [x1 + nx, -(z1 + nz)], [x1 - nx, -(z1 - nz)], [x0 - nx, -(z0 - nz)]], p, [0, y, 0], 'y', 1);
}
function ring(k, r, w, p, x, y, z, n = 20) {
  n = k.hi ? n : 10;
  for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832, b = ((i + 1) / n) * 6.2832; k.mark([[Math.cos(a) * r, Math.sin(a) * r], [Math.cos(b) * r, Math.sin(b) * r], [Math.cos(b) * (r - w), Math.sin(b) * (r - w)], [Math.cos(a) * (r - w), Math.sin(a) * (r - w)]], p, [x, y, z], 'y', 1); }
}
function helipad(k, x, y, z, r) {
  ring(k, r, r * 0.09, P.line, x, y, z);
  line(k, x - r * 0.4, z - r * 0.3, x + r * 0.4, z - r * 0.3, r * 0.13, P.line, y);
  line(k, x - r * 0.4, z + r * 0.3, x + r * 0.4, z + r * 0.3, r * 0.13, P.line, y);
  line(k, x, z - r * 0.3, x, z + r * 0.3, r * 0.13, P.line, y);
}

// Row of bridge windows around a block.
function windows(k, x, y, z, w, d, h = 0.2) {
  k.box(0.03, h, d * 0.94, P.glass, x + w / 2, y, z, { flat: true });
  k.box(w * 0.9, h, 0.03, P.glass, x, y, z + d / 2, { flat: true });
  k.box(w * 0.9, h, 0.03, P.glass, x, y, z - d / 2, { flat: true });
  if (k.hi) { const n = Math.max(2, Math.round(d / 0.34)); for (let i = 1; i < n; i++) k.box(0.04, h, 0.035, P.sup, x + w / 2 + 0.008, y, z - d * 0.47 + (d * 0.94 * i) / n, { flat: true }); }
}

function navGun(k, s = 1, { stealth = true, name = 'turret', pos }) {
  k.part(name, pos, {}, () => k.at([0, 0, 0], [0, 0, 0], () => {
    k.cyl(0.62, 0.12, P.supDk, 0, 0, 0, { seg: 16, flat: true });
    if (stealth) k.slab([[0.82, 0.26], [0.2, 0.56], [-0.62, 0.52], [-0.78, 0.3], [-0.78, -0.3], [-0.62, -0.52], [0.2, -0.56], [0.82, -0.26]], 0.68, P.sup, 0.1, { top: [0.62, 0.55], shift: [-0.12, 0] });
    else k.ball(0.58, P.sup, 0, 0.12, 0, { half: true, s: [1.1, 1.15, 0.95] });
    k.box(0.4, 0.03, 0.5, P.team, -0.24, 0.785, 0, { flat: true });
  }, s));
  // the gun follows the turret
  const t = k.parts.find((q) => q.name === name), cur = k.cur;
  k.cur = t;
  k.part('gun', [0.42 * s, 0.42 * s, 0], { elMax: 0.7 }, () => k.at([0, 0, 0], [0, 0, 0], () => {
    k.box(0.36, 0.26, 0.26, P.supDk, 0.02, -0.13, 0, { b: 0.04 });
    k.pipe([[0.1, 0, 0], [1.75, 0, 0]], [0.085, 0.06], P.gun, { seg: 8 });
    k.cyl(0.085, 0.16, P.gun, 1.74, 0, 0, { axis: 'x', seg: 8 });
  }, s));
  k.cur = cur;
}

// Close-in gun: white dome, black barrels.
function ciws(k, x, y, z, yaw = 0, s = 1) {
  k.at([x, y, z], [0, yaw, 0], () => {
    k.cyl(0.26, 0.2, P.supDk, 0, 0, 0, { seg: 10 });
    k.box(0.4, 0.34, 0.36, P.sup, 0, 0.18, 0, { b: 0.05 });
    k.cyl(0.17, 0.46, P.whiteS, -0.02, 0.48, 0, { seg: 10 });
    k.ball(0.17, P.whiteS, -0.02, 0.94, 0, { half: true });
    k.pipe([[0.15, 0.36, 0], [0.72, 0.4, 0]], 0.055, P.gun, { seg: 6 });
  }, s);
}

function vls(k, x, y, z, nx, nz, c = 0.24) {
  const w = nx * c + 0.12, d = nz * c + 0.12;
  k.box(w, 0.07, d, P.supDk, x, y, z, { b: 0.02 });
  if (!k.hi) return;
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) k.box(c * 0.82, 0.03, c * 0.82, P.sup, x - w / 2 + 0.06 + c * (i + 0.5), y + 0.07, z - d / 2 + 0.06 + c * (j + 0.5), { flat: true });
}

function boat(k, x, y, z, s = 1) {
  k.at([x, y, z], [0, 0, 0], () => {
    k.loft([{ x: -0.55, w: 0.2, h: 0.1, e: 3 }, { x: 0.2, w: 0.2, h: 0.1, e: 3 }, { x: 0.6, y: 0.04, w: 0.03, h: 0.05 }], P.orange, { seg: 8 });
    if (k.hi) k.box(0.5, 0.05, 0.2, P.dark, -0.1, 0.08, 0, { flat: true });
  }, s);
}

function mastRadar(k, name, pos, w, spin = 1.6, flat = false) {
  k.part(name, pos, { spin }, () => {
    k.cyl(0.07, 0.14, P.supDk, 0, 0, 0, { seg: 8 });
    if (flat) k.box(0.1, w * 0.42, w, P.paleM, 0.04, 0.1, 0, { r: [0, 0, 10], b: 0.02 });
    else { k.box(0.13, 0.16, w, P.paleM, 0, 0.12, 0, { b: 0.03 }); k.box(0.135, 0.05, w * 1.01, P.team, 0, 0.12, 0, { flat: true }); }
  });
}

function jet(k, x, y, z, yaw, s = 0.42) {
  k.at([x, y, z], [0, yaw, 0], () => {
    k.loft([{ x: -2.3, y: 0.5, w: 0.3, h: 0.24, e: 3 }, { x: -0.6, y: 0.5, w: 0.46, h: 0.3, e: 3 }, { x: 0.9, y: 0.55, w: 0.3, h: 0.3 }, { x: 2.0, y: 0.5, w: 0.18, h: 0.2 }, { x: 3.0, y: 0.44, w: 0.02, h: 0.02 }], P.airLt, { seg: 8 });
    k.ball(0.28, P.canopy, 1.1, 0.72, 0, { s: [2, 1, 0.75], half: true });
    k.mir(() => {
      k.wing({ root: [0.6, 0.46, 0.3], tip: [-0.7, 0.46, 1.5], rc: 2.1, tc: 0.7, th: 0.05, p: P.airLt, sharp: true });
      k.wing({ root: [-1.5, 0.48, 0.25], tip: [-2.2, 0.48, 1.1], rc: 0.9, tc: 0.4, th: 0.05, p: P.airLt, sharp: true });
      k.wing({ root: [-1.0, 0.7, 0.3], tip: [-1.8, 1.7, 0.6], rc: 1.1, tc: 0.5, th: 0.06, p: P.team, sharp: true });
      if (k.hi) k.pipe([[-0.7, 0.4, 0.4], [-0.7, 0, 0.5]], 0.07, P.gun);
    });
    if (k.hi) { k.pipe([[1.7, 0.4, 0], [1.7, 0, 0]], 0.06, P.gun); k.cyl(0.2, 0.06, P.black, -2.33, 0.5, 0, { axis: 'x', seg: 8, flat: true }); }
  }, s);
}

const rails = (k, st, h = 0.34) => { if (k.hi) k.mir(() => k.rail(st, h, P.paleM, { t: 0.026, gap: 0.62 })); };

// --------------------------------------------------------------------- ships
export const SEA = {
  carrier(k) {
    hull(k, [
      { x: -11.4, w: 1.9, wl: 1.75, y: 1.35, d: 1.0 }, { x: -9, w: 2.25, wl: 2.1, y: 1.35, d: 1.2 }, { x: 4, w: 2.35, wl: 2.15, y: 1.35, d: 1.25 },
      { x: 9, w: 2.0, wl: 1.35, y: 1.35, d: 1.2 }, { x: 12.2, w: 1.35, wl: 0.45, y: 1.35, d: 1.1, rk: 0.9 }, { x: 13.4, w: 0.7, wl: 0.05, y: 1.35, d: 1.0, rk: 1.3 },
    ]);
    // flight deck with the angled landing strip, overhanging the hull
    const foot = [[13.5, 1.55], [13.5, -1.4], [8.2, -1.9], [5.2, -3.45], [-5.8, -3.6], [-9.2, -2.7], [-12.2, -2.4], [-12.2, 2.4], [-8.6, 3.4], [2.6, 3.45], [6.6, 2.5], [10.4, 2.2]];
    k.slab(foot.map(([x, z]) => [x, z]), 0.36, P.hullDk, 1.36, { roof: P.deck, under: true, b: 0.06 });
    const y = 1.735;
    // sponsons, catwalk lights and gallery openings under the deck edge
    k.mir((s) => {
      k.prism([[-0.9, 0], [0.9, 0], [1.2, 0.75], [-1.2, 0.75]], 0.9, P.hullDk, { at: [s > 0 ? -5.5 : 2.2, 0.62, 2.72] });
      k.prism([[-0.7, 0], [0.7, 0], [1.0, 0.7], [-1.0, 0.7]], 0.7, P.hullDk, { at: [-10.4, 0.66, 2.1] });
      if (k.hi) for (let i = 0; i < 9; i++) k.box(0.9, 0.26, 0.04, P.black, -8 + i * 1.7, 0.82, 2.3, { flat: true });
      k.box(2.2, 0.42, 0.04, P.team, 9.5, 0.8, 1.93, { r: [14, 9.5, 0], flat: true });
      if (k.hi) k.digits('12', 0.8, P.line, [7.4, 0.36, 2.03], 'z', s);
    });
    // deck markings
    line(k, -11.6, 0.95, 5.6, -2.75, 0.14, P.line, y); line(k, -12, -0.05, 4.4, -3.2, 0.06, P.line, y); line(k, -11.2, 1.9, 7.0, -2.0, 0.06, P.line, y);
    line(k, 1.4, 1.6, 13.1, 0.95, 0.07, P.line, y); line(k, 3.0, -0.2, 13.1, -0.55, 0.07, P.line, y);
    if (k.hi) {
      for (let i = 0; i < 4; i++) line(k, -8.4 + i * 0.9 - 0.5, -2.2 + 0.35, -8.4 + i * 0.9 + 0.35, 1.7 - i * 0.12, 0.05, P.dark, y + 0.004);
      for (let i = 0; i < 14; i++) line(k, -10.6 + i * 1.12, 0.98 - i * 0.24, -10.6 + i * 1.12 + 0.55, 0.98 - (i + 0.5) * 0.24, 0.16, P.lineY, y + 0.005);
      k.mark([[-0.9, -1.0], [0.9, -1.0], [0.9, 1.0], [-0.9, 1.0]], P.deckG, [3.6, y, 2.0], 'y'); k.mark([[-1, -0.9], [1, -0.9], [1, 0.9], [-1, 0.9]], P.deckG, [-7.3, y, 2.35], 'y');
      for (const [ex, ez] of [[3.6, 2.0], [-7.3, 2.35]]) { line(k, ex - 0.95, ez - 1, ex + 0.95, ez - 1, 0.05, P.lineY, y + 0.004); line(k, ex - 0.95, ez + 1, ex + 0.95, ez + 1, 0.05, P.lineY, y + 0.004); }
      for (const [bx, bz] of [[2.9, 1.52], [4.4, -0.24]]) k.box(0.08, 0.6, 1.2, P.supDk, bx - 0.6, 1.8, bz, { r: [0, 0, 32], b: 0.02 }); // blast deflectors
      k.digits('12', 1.5, P.line, [11.6, y, 0.1], 'y', 1);
    }
    // island
    k.at([-1.6, 1.72, 2.72], [0, 0, 0], () => {
      k.box(3.5, 1.15, 1.25, P.sup, 0, 0, 0, { b: 0.06, top: [0.94, 0.94] });
      k.box(2.7, 0.85, 1.3, P.sup, 0.1, 1.1, 0, { b: 0.06, top: [0.95, 1.02] });
      windows(k, 0.12, 1.5, 0, 2.62, 1.31, 0.24);
      k.box(1.8, 0.55, 1.1, P.sup, 0.3, 1.92, 0, { b: 0.05 });
      windows(k, 0.3, 2.1, 0, 1.8, 1.1, 0.22);
      k.box(2.74, 0.14, 1.36, P.team, 0.1, 1.86, 0, { b: 0.03 });
      k.box(1.1, 1.2, 0.9, P.supDk, -1.05, 1.3, 0, { top: [0.8, 0.8] }); k.box(0.8, 0.12, 0.66, P.black, -1.05, 2.5, 0, { flat: true });
      k.mir(() => k.box(0.9, 0.75, 0.05, P.supDk, 1.0, 0.25, 0.63, { flat: true }));
      k.truss([0.2, 2.45, 0], [0.2, 4.3, 0], 0.5, 0.05, P.supDk, { w2: 0.18 });
      k.box(0.14, 0.06, 1.7, P.supDk, 0.2, 3.5, 0); k.box(0.1, 0.05, 1.2, P.supDk, 0.2, 3.95, 0);
      k.ball(0.2, P.paleM, 0.2, 3.62, 0.8); k.ball(0.2, P.paleM, 0.2, 3.62, -0.8); k.ball(0.26, P.paleM, 0.95, 2.6, 0.2);
      if (k.hi) { k.digits('12', 0.62, P.line, [-0.2, 0.32, 0.66], 'z', 1); k.digits('12', 0.62, P.line, [-0.2, 0.32, -0.66], 'z', -1); k.light(0.2, 4.36, 0, P.red); k.antenna(-1.4, 2.6, 0.3, 1.5, P.supDk); k.antenna(-0.7, 2.6, -0.3, 1.2, P.supDk); }
    });
    mastRadar(k, 'radar', [-1.0, 4.2, 2.72], 1.25, 1.2, true);
    // aircraft on deck
    jet(k, 8.6, 1.73, 1.2, 6); jet(k, 6.6, 1.73, 1.55, -8);
    jet(k, -10.6, 1.73, 1.6, 35); jet(k, -9.5, 1.73, 2.35, 35); jet(k, 1.5, 1.73, 2.75, -62); jet(k, 6.5, 1.73, -1.55, 20);
    if (k.tier >= 2) { jet(k, 0.55, 1.73, 2.8, -62); jet(k, -5.0, 1.73, 2.75, -58); }
    ciws(k, 11.9, 1.0, 1.62, 60, 0.7); ciws(k, -11.4, 1.0, -2.1, 200, 0.7); ciws(k, -5.5, 1.36, 3.62, 90, 0.7);
    vls(k, -11.2, 1.72, 2.0, 3, 2, 0.2);
    if (k.hi) { k.box(0.5, 0.35, 0.3, P.yellow, -4, 1.73, 1.7, { b: 0.05 }); k.box(0.5, 0.35, 0.3, P.yellow, 0.4, 1.73, 1.2, { b: 0.05 }); }
    k.muzzle('missile', [['body', -11.2, 2.0, 2.0], ['body', -11.0, 2.0, 1.8]]);
    k.muzzle('ciws', [['body', 12.3, 1.5, 1.7], ['body', -5.5, 1.9, 4.0]]);
    k.spot('deck', [6, 1.75, 0]);
    wake(k, 13.2, 24.5, 2.2);
  },

  destroyer(k) {
    const st = [
      { x: -7.0, w: 1.08, wl: 1.0, y: 0.95, d: 0.7 }, { x: -4.2, w: 1.24, wl: 1.12, y: 0.95, d: 0.85 }, { x: -3.95, w: 1.25, wl: 1.12, y: 1.28, d: 0.85 }, { x: 1.4, w: 1.25, wl: 1.05, y: 1.28, d: 0.95 },
      { x: 4.6, w: 1.02, wl: 0.62, y: 1.36, d: 0.9 }, { x: 6.8, w: 0.6, wl: 0.22, y: 1.52, d: 0.85, rk: 0.7 }, { x: 8.1, w: 0.05, wl: 0.02, y: 1.72, d: 0.8, rk: 1.35 },
    ];
    hull(k, st);
    k.mir((s) => {
      k.box(1.3, 0.36, 0.03, P.team, 4.5, 0.86, 0.94, { r: [17, 8, 0], flat: true });
      if (k.hi) k.digits('74', 0.56, P.line, [2.9, 0.52, 1.125], 'z', s);
    });
    rails(k, [[-6.9, 0.95, 1.05], [-4.3, 0.95, 1.22]]); rails(k, [[4.4, 1.36, 1.02], [6.7, 1.52, 0.62], [7.9, 1.7, 0.1]]);
    // flight deck and hangar
    helipad(k, -5.6, 0.957, 0, 0.92);
    k.slab([[-0.9, 1.12], [-3.9, 1.12], [-3.9, -1.12], [-0.9, -1.12]], 1.05, P.sup, 1.26, { top: [0.98, 0.86] });
    k.box(0.04, 0.82, 1.5, P.supDk, -3.92, 1.3, 0, { flat: true });
    k.box(1.5, 0.03, 0.9, P.team, -2.6, 2.32, 0, { flat: true });
    // forward superstructure with sloped sides
    k.slab([[3.0, 0.7], [2.3, 1.2], [-0.95, 1.2], [-0.95, -1.2], [2.3, -1.2], [3.0, -0.7]], 1.2, P.sup, 1.27, { top: [0.9, 0.84] });
    k.slab([[2.45, 0.55], [1.9, 0.98], [-0.1, 0.98], [-0.4, 0.7], [-0.4, -0.7], [-0.1, -0.98], [1.9, -0.98], [2.45, -0.55]], 0.95, P.sup, 2.45, { top: [0.86, 0.84] });
    // bridge windows all around the upper block
    k.slab([[2.36, 0.53], [1.86, 0.94], [0.5, 0.94], [0.5, -0.94], [1.86, -0.94], [2.36, -0.53]], 0.22, P.glass, 2.92, { top: [0.97, 0.96], b: 0 });
    k.slab([[2.26, 0.5], [1.76, 0.88], [-0.1, 0.88], [-0.35, 0.62], [-0.35, -0.62], [-0.1, -0.88], [1.76, -0.88], [2.26, -0.5]], 0.12, P.team, 3.36, { b: 0.03 });
    // phased-array faces
    k.mir(() => {
      const oct = Array.from({ length: 8 }, (_, i) => [Math.cos(i * 0.7854 + 0.39) * 0.42, Math.sin(i * 0.7854 + 0.39) * 0.42]);
      k.at([2.6, 1.98, 0.88], [0, -46, 0], () => k.at([0, 0, 0.02], [-11, 90, 0], () => k.mark(oct, P.paleM, [0, 0, 0.05], 'z', 1)));
      k.at([-0.4, 1.98, 1.13], [-9, 0, 0], () => k.mark(oct, P.paleM, [0, 0, 0.03], 'z', 1));
      boat(k, -1.7, 1.62, 1.3, 0.85); k.box(0.7, 0.28, 0.12, P.supDk, 0.6, 1.5, 1.15, { flat: true });
      if (k.hi) { k.box(1.2, 0.04, 0.24, P.supDk, 1.0, 2.44, 1.1, { flat: true }); k.rail([[-3.8, 2.3, 0.9], [-1.0, 2.3, 0.9]], 0.26, P.paleM, { rows: [1], t: 0.024 }); }
    });
    // funnel, mast
    k.slab([[-0.7, 0.52], [-1.9, 0.46], [-1.9, -0.46], [-0.7, -0.52]], 1.25, P.sup, 2.28, { top: [0.72, 0.8], shift: [-0.12, 0] });
    k.box(0.75, 0.05, 0.62, P.black, -1.4, 3.52, 0, { flat: true }); k.slab([[-0.78, 0.47], [-1.86, 0.42], [-1.86, -0.42], [-0.78, -0.47]], 0.24, P.team, 3.08, { top: [0.93, 0.95], shift: [-0.02, 0], b: 0 });
    k.slab([[0.9, 0.34], [0.05, 0.34], [0.05, -0.34], [0.9, -0.34]], 1.7, P.sup, 3.4, { top: [0.34, 0.42], shift: [-0.15, 0] });
    k.box(0.12, 0.07, 1.5, P.supDk, 0.36, 4.55, 0); k.box(0.7, 0.06, 0.5, P.supDk, 0.46, 4.1, 0);
    k.ball(0.17, P.paleM, 0.36, 4.7, 0.62); k.ball(0.17, P.paleM, 0.36, 4.7, -0.62); k.ball(0.3, P.paleM, 1.5, 3.62, 0.0);
    if (k.hi) { k.pipe([[0.36, 5.0, 0], [0.36, 5.9, 0]], 0.035, P.supDk); k.light(0.36, 5.92, 0, P.red, 0.07); k.antenna(-0.1, 3.5, 0.6, 1.4, P.supDk, { lean: -0.2 }); k.antenna(-0.1, 3.5, -0.6, 1.4, P.supDk, { lean: -0.2 }); }
    mastRadar(k, 'radar', [0.36, 5.0, 0], 1.3, 1.9);
    navGun(k, 0.92, { pos: [5.15, 1.36, 0] });
    vls(k, 3.55, 1.31, 0, 4, 4, 0.24); vls(k, -3.1, 2.32, 0, 3, 3, 0.22);
    ciws(k, 2.55, 2.46, 0, 0, 0.62); ciws(k, -3.6, 2.3, 0.5, 180, 0.62);
    if (k.tier >= 2) k.mir(() => { for (const x of [-0.95, -0.72]) k.at([x, 2.42, 0.62], [0, 0, 0], () => k.cyl(0.1, 0.95, P.sup, 0, 0.2, 0.05, { axis: 'z', seg: 8 })); });
    k.muzzle('shell', [['gun', 1.75, 0, 0]]);
    k.muzzle('missile', [['body', 3.3, 1.45, 0.2], ['body', 3.8, 1.45, -0.2], ['body', -3.1, 2.45, 0.1]]);
    k.muzzle('sam', [['body', 3.55, 1.45, 0], ['body', -3.1, 2.45, -0.1]]);
    wake(k, 7.4, 14, 1.1);
  },

  submarine(k) { subBody(k, { L: 1, r: 0.92, x0: -6.9, x1: 5.6, sail: 1.6 }); },
  ssbn(k) { subBody(k, { L: 1.4, r: 1.22, x0: -10.4, x1: 8.6, sail: 4.0, missiles: true }); },

  supply_ship(k) {
    hull(k, [
      { x: -6.6, w: 1.4, wl: 1.2, y: 1.35, d: 0.85 }, { x: -5, w: 1.52, wl: 1.42, y: 1.35, d: 0.95 }, { x: 4.4, w: 1.52, wl: 1.35, y: 1.3, d: 1.0 },
      { x: 6.6, w: 1.1, wl: 0.55, y: 1.55, d: 0.95, rk: 0.4 }, { x: 8.3, w: 0.08, wl: 0.03, y: 1.85, d: 0.9, rk: 0.9 },
    ], { deck: P.deckG });
    k.mir((s) => { k.box(1.7, 0.4, 0.03, P.team, 5.3, 0.86, 1.28, { r: [11, 14, 0], flat: true }); if (k.hi) { k.digits('301', 0.55, P.line, [2.6, 0.55, 1.475], 'z', s); k.rail([[-6.4, 1.35, 1.38], [-5, 1.35, 1.5], [4.4, 1.3, 1.5], [6.6, 1.55, 1.08]], 0.3, P.paleM, { t: 0.026 }); } });
    // accommodation block aft
    k.box(2.7, 1.3, 2.6, P.whiteP, -4.7, 1.3, 0, { b: 0.06 }); k.box(2.3, 0.95, 2.4, P.whiteP, -4.7, 2.6, 0, { b: 0.06 });
    k.box(1.7, 0.72, 2.9, P.whiteP, -4.45, 3.55, 0, { b: 0.06 }); windows(k, -4.45, 3.82, 0, 1.7, 2.9, 0.26);
    k.box(1.8, 0.16, 2.96, P.team, -4.45, 4.27, 0, { b: 0.04 });
    if (k.hi) k.mir(() => { for (let r = 0; r < 2; r++) for (let i = 0; i < 6; i++) k.cyl(0.085, 0.03, P.glass, -5.7 + i * 0.4, 1.95 + r * 1.05, r ? 1.21 : 1.31, { axis: 'z', seg: 8, flat: true }); boat(k, -5.3, 2.9, 1.42, 1.1); });
    k.slab([[-5.4, 0.45], [-6.1, 0.4], [-6.1, -0.4], [-5.4, -0.45]], 1.5, P.sup, 3.5, { top: [0.85, 0.85] }); k.slab([[-5.42, 0.44], [-6.08, 0.39], [-6.08, -0.39], [-5.42, -0.44]], 0.3, P.team, 4.35, { b: 0 }); k.cyl(0.2, 0.2, P.black, -5.75, 5.0, 0, { seg: 10 });
    k.pipe([[-4.2, 4.4, 0], [-4.2, 5.9, 0]], 0.06, P.supDk); mastRadar(k, 'radar', [-4.2, 5.4, 0], 1.0, 2.2);
    // containers and hatch covers
    const col = [P.sheetT, P.rust, P.sheetB, P.sheetG];
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) for (let l = 0; l < ((i * 7 + j * 5) % 3 ? 2 : 1); l++) {
      if (!k.hi && j === 1 && l === 0) continue;
      k.box(1.12, 0.52, 0.76, col[(i + j * 2 + l * 3) % 4], [-2.45, -1.25, 1.35, 2.55][i], 1.32 + l * 0.54, -0.82 + j * 0.82, { b: 0.02 });
    }
    // replenishment masts and crane
    for (const x of [0.05, 3.85]) { k.mir(() => { k.pipe([[x, 1.3, 1.0], [x, 4.1, 0.75]], 0.1, P.yellow); if (k.hi) k.pipe([[x, 3.9, 0.76], [x + 0.2, 3.2, 1.7], [x + 0.35, 2.9, 1.9]], 0.03, P.dark); }); k.box(0.2, 0.24, 1.9, P.yellow, x, 4.0, 0, { b: 0.04 }); if (k.hi) k.truss([x, 2.7, -0.86], [x, 2.7, 0.86], 0.18, 0.04, P.yellow); }
    k.part('arm', [0.05, 4.24, 0], { sway: 0.5 }, () => { k.cyl(0.16, 0.2, P.yellow, 0, 0, 0); k.truss([0, 0.25, 0], [2.8, 0.75, 0], 0.24, 0.045, P.yellow, { w2: 0.14 }); k.pipe([[2.75, 0.7, 0], [2.75, -0.8, 0]], 0.02, P.gun); k.box(0.12, 0.16, 0.12, P.orange, 2.75, -0.9, 0); });
    if (k.hi) { k.cyl(0.16, 0.3, P.gun, 6.4, 1.52, 0.35, { axis: 'z' }); k.cyl(0.16, 0.3, P.gun, 6.4, 1.52, -0.35, { axis: 'z' }); }
    wake(k, 7.7, 14, 1.4);
  },

  landing_ship(k) {
    hull(k, [
      { x: -5.0, w: 1.62, wl: 1.5, y: 1.25, d: 0.6 }, { x: 2.8, w: 1.68, wl: 1.52, y: 1.25, d: 0.6 }, { x: 4.4, w: 1.55, wl: 1.35, y: 1.45, d: 0.5, rk: 0.1 }, { x: 5.0, w: 1.4, wl: 1.0, y: 1.5, d: 0.35, rk: 0.4 },
    ], { wall: 0.55, deck: P.deck });
    k.mir((s) => { k.box(1.6, 0.42, 0.03, P.team, 2.0, 0.6, 1.63, { r: [4, 0, 0], flat: true }); if (k.hi) k.digits('48', 0.56, P.line, [0.1, 0.4, 1.645], 'z', s); k.box(6.4, 0.08, 0.16, P.hullDk, 0.2, 1.24, 1.66, { flat: true }); });
    // bow ramp
    k.part('ramp', [4.95, 0.62, 0], {}, () => { k.box(0.16, 1.35, 2.5, P.hullDk, 0.16, -0.12, 0, { r: [0, 0, -14], b: 0.03 }); if (k.hi) for (let i = 0; i < 4; i++) k.box(0.05, 0.1, 2.2, P.hull, 0.05 + i * 0.07, 0.1 + i * 0.28, 0, { r: [0, 0, -14], flat: true }); k.box(0.06, 0.1, 2.3, P.hazard, 0.36, 1.18, 0, { flat: true }); });
    // bridge aft
    k.box(2.4, 1.3, 2.9, P.sup, -3.7, 0.7, 0, { b: 0.06, top: [0.94, 0.94] }); k.box(1.7, 0.85, 2.2, P.sup, -3.6, 1.98, 0, { b: 0.06, top: [0.9, 0.92] });
    windows(k, -3.62, 2.3, 0, 1.6, 2.12, 0.26); k.box(1.6, 0.13, 2.1, P.team, -3.6, 2.82, 0, { b: 0.03 });
    k.pipe([[-3.9, 2.9, 0], [-3.9, 4.4, 0]], 0.06, P.supDk); k.box(0.08, 0.05, 1.0, P.supDk, -3.9, 3.9, 0); mastRadar(k, 'radar', [-3.9, 3.5, 0], 0.9, 2.3);
    k.mir(() => { k.box(0.6, 0.7, 0.5, P.supDk, -4.5, 1.98, 0.95, { b: 0.04 }); k.box(0.4, 0.05, 0.34, P.black, -4.5, 2.68, 0.95, { flat: true }); });
    machine(k, -2.6, 2.0, 0.85); machine(k, -2.6, 2.0, -0.85);
    // vehicles in the well deck
    for (const [x, z, a] of [[3.0, 0.62, 0], [3.0, -0.62, 1], [1.2, 0.62, 1], [1.2, -0.62, 0], [-0.7, 0.6, 0], [-0.7, -0.6, 1]]) k.at([x, 0.71, z], [0, 0, 0], () => {
      k.box(1.4, 0.22, 0.78, P.belt, 0, 0, 0, { flat: true }); k.prism([[-0.7, 0.16], [0.62, 0.14], [0.76, 0.28], [0.4, 0.42], [-0.7, 0.42]], 0.72, P.camo, { b: 0.03 });
      if (a) { k.box(0.6, 0.2, 0.5, P.camoDk, -0.1, 0.42, 0, { b: 0.04 }); k.pipe([[0.15, 0.53, 0], [0.95, 0.55, 0]], 0.035, P.gun); } else k.box(0.86, 0.3, 0.66, P.camo, -0.22, 0.4, 0, { b: 0.05 });
    });
    if (k.hi) k.mir(() => { boat(k, -4.6, 1.5, 1.75, 0.8); });
    wake(k, 4.7, 9.6, 1.5);
  },

  drone_boat(k) {
    // low, faceted and unmanned
    hull(k, [{ x: -2.5, w: 0.66, wl: 0.6, y: 0.42, d: 0.34 }, { x: 0.8, w: 0.7, wl: 0.58, y: 0.44, d: 0.4 }, { x: 2.4, w: 0.44, wl: 0.22, y: 0.5, d: 0.36, rk: 0.3 }, { x: 3.4, w: 0.04, wl: 0.02, y: 0.58, d: 0.3, rk: 0.7 }], { p: P.stealth, anti: P.stealthDk, deck: P.subDk });
    k.slab([[1.5, 0.18], [0.7, 0.5], [-1.5, 0.52], [-1.9, 0.4], [-1.9, -0.4], [-1.5, -0.52], [0.7, -0.5], [1.5, -0.18]], 0.5, P.stealth, 0.42, { top: [0.72, 0.62], shift: [-0.1, 0], b: 0.04 });
    k.slab([[1.2, 0.14], [0.6, 0.34], [-0.2, 0.36], [-0.2, -0.36], [0.6, -0.34], [1.2, -0.14]], 0.14, P.glass, 0.68, { top: [0.7, 0.8], b: 0.02 });
    k.box(0.9, 0.03, 0.5, P.team, -0.75, 0.93, 0, { flat: true });
    k.mir((s) => { k.box(1.3, 0.14, 0.02, P.team, 0.2, 0.22, 0.665, { r: [12, 0, 0], flat: true }); k.box(1.0, 0.2, 0.22, P.stealthDk, -1.1, 0.5, 0.56, { b: 0.04 }); if (k.hi) k.cyl(0.07, 0.02, P.black, -0.59, 0.6, 0.56, { axis: 'x', seg: 8, flat: true }); });
    k.pipe([[-1.35, 0.9, 0.22], [-1.5, 1.5, 0]], 0.03, P.supDk); k.pipe([[-1.35, 0.9, -0.22], [-1.5, 1.5, 0]], 0.03, P.supDk); k.pipe([[-1.5, 1.4, 0], [-1.5, 1.95, 0]], 0.03, P.supDk);
    k.ball(0.15, P.gun, -1.5, 2.02, 0); if (k.hi) { k.ball(0.06, P.amberGlass, -1.37, 2.02, 0); k.antenna(-1.8, 0.8, 0.3, 1.0, P.supDk); k.antenna(-1.8, 0.8, -0.3, 1.0, P.supDk); }
    mastRadar(k, 'radar', [-1.5, 1.5, 0], 0.55, 3.4);
    k.part('turret', [0.05, 0.86, 0], {}, () => { k.cyl(0.18, 0.1, P.gun, 0, 0, 0, { seg: 10 }); k.box(0.34, 0.2, 0.26, P.stealthDk, 0, 0.08, 0, { b: 0.03 }); k.part('gun', [0.1, 0.2, 0], {}, () => { k.pipe([[0, 0, 0], [0.75, 0, 0]], 0.032, P.gun); k.muzzle('gun', [['gun', 0.8, 0, 0]]); }); });
    k.muzzle('missile', [['body', -0.5, 0.75, 0.56], ['body', -0.5, 0.75, -0.56]]);
    wake(k, 3.0, 5.5, 0.62);
  },

  gas_ship(k) {
    hull(k, [
      { x: -7.2, w: 1.35, wl: 1.15, y: 1.1, d: 0.85 }, { x: -5.6, w: 1.55, wl: 1.45, y: 1.1, d: 1.0 }, { x: 5.6, w: 1.55, wl: 1.38, y: 1.1, d: 1.05 },
      { x: 7.6, w: 1.0, wl: 0.45, y: 1.4, d: 1.0, rk: 0.4 }, { x: 9.0, w: 0.06, wl: 0.03, y: 1.6, d: 0.95, rk: 0.8 },
    ], { p: P.gasHull, deck: P.deckRed });
    k.mir((s) => { k.box(10.6, 0.14, 0.03, P.line, 0, 0.86, 1.545, { r: [3, 0, 0], flat: true }); k.box(1.9, 0.4, 0.03, P.team, 4.2, 0.38, 1.5, { r: [5, 1, 0], flat: true }); if (k.hi) k.rail([[-5.4, 1.1, 1.5], [5.6, 1.1, 1.5], [7.5, 1.38, 0.98]], 0.28, P.paleM, { t: 0.026, gap: 0.9 }); });
    // four round tanks on skirts, with a catwalk over the top
    for (let i = 0; i < 4; i++) {
      const x = 4.5 - i * 2.72;
      k.cyl(1.24, 0.6, P.whiteP, x, 1.08, 0, { seg: 24, r2: 1.2 });
      k.ball(1.24, P.whiteS, x, 1.62, 0, { half: true, s: [1, 0.98, 1], pick: (r) => (k.hi && r === 2 ? P.team : P.whiteS) });
      k.cyl(0.24, 0.26, P.paleM, x, 2.76, 0, { seg: 12 });
      if (k.hi) k.ladder([x + 0.85, 1.7, 0.9], [x + 0.28, 2.8, 0.3], 0.2, P.paleM);
    }
    k.box(9.6, 0.07, 0.4, P.paleM, 0.35, 3.0, 0, { b: 0.02 }); k.mir(() => k.pipe([[-4.2, 3.1, 0.12], [5.1, 3.1, 0.12]], 0.045, P.yellow));
    if (k.hi) k.mir(() => k.rail([[-4.4, 3.06, 0.2], [5.1, 3.06, 0.2]], 0.24, P.paleM, { rows: [1], t: 0.022, gap: 1.1 }));
    k.box(2.0, 1.5, 2.8, P.whiteP, -6.0, 1.08, 0, { b: 0.06 }); k.box(1.7, 1.1, 2.5, P.whiteP, -6.0, 2.56, 0, { b: 0.06 }); k.box(1.4, 0.66, 3.1, P.whiteP, -5.8, 3.64, 0, { b: 0.06 });
    windows(k, -5.8, 3.88, 0, 1.4, 3.1, 0.26); k.box(1.5, 0.15, 3.16, P.team, -5.8, 4.3, 0, { b: 0.04 });
    if (k.hi) k.mir(() => { for (let r = 0; r < 2; r++) for (let i = 0; i < 4; i++) k.cyl(0.085, 0.03, P.glass, -6.6 + i * 0.4, 1.9 + r * 1.1, r ? 1.26 : 1.41, { axis: 'z', seg: 8, flat: true }); boat(k, -6.8, 2.8, 1.5, 1.1); });
    k.cyl(0.42, 1.5, P.team, -6.7, 3.6, 0, { seg: 14 }); k.cyl(0.43, 0.3, P.black, -6.7, 4.85, 0, { seg: 14 });
    k.pipe([[-5.6, 4.4, 0], [-5.6, 5.7, 0]], 0.055, P.supDk); mastRadar(k, 'radar', [-5.6, 5.2, 0], 1.0, 2.0);
    wake(k, 8.4, 15.6, 1.45);
  },

  minesweeper(k) {
    hull(k, [
      { x: -3.9, w: 0.95, wl: 0.88, y: 0.7, d: 0.55 }, { x: -1.0, w: 1.05, wl: 0.95, y: 0.72, d: 0.65 }, { x: 0.2, w: 1.05, wl: 0.9, y: 0.95, d: 0.65 }, { x: 2.6, w: 0.86, wl: 0.5, y: 1.05, d: 0.6 },
      { x: 4.2, w: 0.42, wl: 0.12, y: 1.22, d: 0.55, rk: 0.4 }, { x: 5.1, w: 0.04, wl: 0.02, y: 1.36, d: 0.5, rk: 0.8 },
    ], { deck: P.deckRed });
    k.mir((s) => { k.box(0.9, 0.3, 0.03, P.team, 2.3, 0.62, 0.8, { r: [15, 9, 0], flat: true }); if (k.hi) { k.digits('19', 0.44, P.line, [0.9, 0.36, 0.955], 'z', s); k.rail([[-3.8, 0.7, 0.92], [-1.1, 0.72, 1.02]], 0.28, P.paleM, { t: 0.024 }); k.rail([[2.4, 1.05, 0.86], [4.2, 1.22, 0.42], [4.9, 1.33, 0.1]], 0.28, P.paleM, { t: 0.024 }); } });
    k.box(2.7, 0.95, 1.7, P.sup, 0.7, 0.92, 0, { b: 0.06, top: [0.94, 0.94] }); k.box(1.6, 0.72, 1.45, P.sup, 1.0, 1.84, 0, { b: 0.06, top: [0.88, 0.92] });
    windows(k, 0.98, 2.1, 0, 1.5, 1.4, 0.23); k.box(1.45, 0.12, 1.36, P.team, 0.98, 2.54, 0, { b: 0.03 });
    k.cyl(0.26, 0.85, P.sup, -0.35, 1.82, 0, { seg: 12, r2: 0.2 }); k.cyl(0.21, 0.16, P.black, -0.35, 2.62, 0, { seg: 12 });
    k.truss([0.7, 2.65, 0], [0.7, 4.2, 0], 0.32, 0.04, P.supDk, { w2: 0.12 }); mastRadar(k, 'radar', [0.7, 3.5, 0], 0.8, 2.4); if (k.hi) { for (const y of [3.95, 4.08, 4.21]) k.light(0.7, y, 0, P.green, 0.055); k.box(0.06, 0.04, 0.9, P.supDk, 0.7, 3.95, 0); }
    // sweep gear: paravanes, cable drum and stern crane
    k.mir(() => { k.loft([{ x: -3.4, y: 0.98, z: 0.62, w: 0.02, h: 0.02 }, { x: -3.1, y: 0.98, z: 0.62, w: 0.17, h: 0.17 }, { x: -2.2, y: 0.98, z: 0.62, w: 0.17, h: 0.17 }, { x: -1.95, y: 0.98, z: 0.62, w: 0.05, h: 0.05 }], P.orange, { seg: 10 }); k.box(0.3, 0.05, 0.6, P.orange, -3.2, 0.95, 0.62); });
    k.cyl(0.34, 0.7, P.belt, -1.5, 1.08, 0, { axis: 'z', seg: 14 }); k.mir(() => k.cyl(0.44, 0.06, P.yellow, -1.5, 1.08, 0.37, { axis: 'z', seg: 14 }));
    k.part('arm', [-2.75, 0.72, 0], { sway: 0.6 }, () => { k.cyl(0.2, 0.5, P.yellow, 0, 0, 0); k.box(2.0, 0.17, 0.17, P.yellow, -0.75, 0.85, 0, { r: [0, 0, -32], b: 0.03 }); k.pipe([[-0.1, 0.4, 0], [-0.8, 0.95, 0]], 0.05, P.steel); k.pipe([[-1.6, 1.4, 0], [-1.6, 0.6, 0]], 0.016, P.gun); });
    k.part('turret', [3.1, 1.08, 0], {}, () => { k.cyl(0.24, 0.12, P.supDk, 0, 0, 0, { seg: 10 }); k.box(0.42, 0.3, 0.36, P.sup, 0, 0.1, 0, { b: 0.05 }); k.part('gun', [0.15, 0.27, 0], {}, () => { k.pipe([[0, 0, 0], [0.95, 0, 0]], 0.042, P.gun); k.muzzle('gun', [['gun', 1, 0, 0]]); }); });
    wake(k, 4.7, 8.4, 0.9);
  },

  corvette(k) {
    hull(k, [
      { x: -4.3, w: 0.84, wl: 0.76, y: 0.78, d: 0.5 }, { x: -0.5, w: 0.98, wl: 0.82, y: 0.8, d: 0.62 }, { x: 2.2, w: 0.8, wl: 0.48, y: 0.9, d: 0.6 }, { x: 4.2, w: 0.42, wl: 0.13, y: 1.08, d: 0.55, rk: 0.5 }, { x: 5.4, w: 0.03, wl: 0.02, y: 1.26, d: 0.5, rk: 1.0 },
    ]);
    k.mir((s) => { k.box(0.95, 0.27, 0.03, P.team, 2.55, 0.52, 0.71, { r: [20, 10, 0], flat: true }); if (k.hi) { k.digits('63', 0.42, P.line, [1.2, 0.28, 0.79], 'z', s); k.rail([[2.0, 0.89, 0.8], [4.2, 1.08, 0.42], [5.2, 1.22, 0.08]], 0.26, P.paleM, { t: 0.022 }); k.rail([[-4.2, 0.78, 0.82], [-2.6, 0.79, 0.9]], 0.26, P.paleM, { t: 0.022 }); } });
    // one faceted block from side to side
    k.slab([[1.75, 0.4], [1.1, 0.86], [-2.3, 0.9], [-2.5, 0.75], [-2.5, -0.75], [-2.3, -0.9], [1.1, -0.86], [1.75, -0.4]], 0.92, P.sup, 0.78, { top: [0.9, 0.78] });
    k.slab([[1.35, 0.3], [0.85, 0.66], [-0.7, 0.66], [-0.95, 0.45], [-0.95, -0.45], [-0.7, -0.66], [0.85, -0.66], [1.35, -0.3]], 0.7, P.sup, 1.68, { top: [0.82, 0.8] });
    k.slab([[1.27, 0.29], [0.8, 0.63], [-0.1, 0.63], [-0.1, -0.63], [0.8, -0.63], [1.27, -0.29]], 0.18, P.glass, 1.98, { top: [0.95, 0.94], b: 0 });
    k.slab([[1.15, 0.26], [0.72, 0.56], [-0.62, 0.56], [-0.84, 0.38], [-0.84, -0.38], [-0.62, -0.56], [0.72, -0.56], [1.15, -0.26]], 0.1, P.team, 2.36, { b: 0.02 });
    k.slab([[0.3, 0.24], [-0.4, 0.24], [-0.4, -0.24], [0.3, -0.24]], 1.2, P.sup, 2.44, { top: [0.36, 0.4] });
    k.box(0.08, 0.05, 1.0, P.supDk, -0.05, 3.4, 0); if (k.hi) { k.pipe([[-0.05, 3.6, 0], [-0.05, 4.4, 0]], 0.028, P.supDk); k.light(-0.05, 4.42, 0, P.red, 0.06); }
    mastRadar(k, 'radar', [-0.05, 3.62, 0], 0.85, 2.4);
    k.ball(0.2, P.paleM, 0.75, 2.48, 0);
    // missile canisters, mine rails with mines, stern gun
    k.mir((s) => { k.at([-1.6, 1.84, 0.3], [0, s > 0 ? 24 : 24, 0], () => k.at([0, 0, 0], [0, 0, 14], () => { for (const z of [0, 0.26]) k.cyl(0.12, 1.15, P.supDk, 0, 0.08, z - 0.12, { axis: 'x', seg: 8 }); })); k.box(1.8, 0.05, 0.05, P.steel, -3.4, 0.8, 0.56, { flat: true }); k.box(1.8, 0.05, 0.05, P.steel, -3.4, 0.8, 0.26, { flat: true }); for (let i = 0; i < 4; i++) { k.ball(0.17, P.dark, -2.75 - i * 0.42, 1.0, 0.41); if (k.hi) k.light(-2.75 - i * 0.42, 1.18, 0.41, P.brass, 0.045); } });
    navGun(k, 0.68, { pos: [2.65, 0.92, 0] });
    ciws(k, -2.05, 1.7, 0, 180, 0.55);
    k.muzzle('shell', [['gun', 1.75 * 0.68, 0, 0]]); k.muzzle('missile', [['body', -1.0, 2.1, 0.4], ['body', -1.0, 2.1, -0.4]]);
    k.spot('mines', [-4.3, 0.8, 0]);
    wake(k, 5.0, 9.2, 0.82);
  },
};

function machine(k, x, y, z) {
  k.at([x, y, z], [0, 0, 0], () => { k.cyl(0.05, 0.3, P.gun, 0, 0, 0, { seg: 6 }); k.box(0.36, 0.12, 0.1, P.gun, 0.04, 0.28, 0); k.pipe([[0.2, 0.35, 0], [0.8, 0.38, 0]], 0.026, P.gun); if (k.hi) k.box(0.04, 0.34, 0.4, P.sup, 0.2, 0.2, 0); });
}

function subBody(k, { L, r, x0, x1, sail, missiles }) {
  k.meta.ground = false;
  const y = -0.28;
  const len = x1 - x0;
  k.loft([
    { x: x0, y: y, w: 0.05, h: 0.05 }, { x: x0 + 0.7 * L, y, w: r * 0.3, h: r * 0.3 }, { x: x0 + 2.0 * L, y, w: r * 0.72, h: r * 0.72 }, { x: x0 + 3.4 * L, y, w: r * 0.97, h: r * 0.97 },
    { x: x1 - 2.4 * L, y, w: r, h: r }, { x: x1 - 1.0 * L, y, w: r * 0.93, h: r * 0.93 }, { x: x1 - 0.35 * L, y, w: r * 0.7, h: r * 0.7 }, { x: x1 - 0.06, y, w: r * 0.32, h: r * 0.32 }, { x: x1, y, w: 0.05, h: 0.05 },
  ], P.sub, { seg: 22, crease: 60 });
  // flat walkway along the top
  k.prism([[x0 + 3.0 * L, y + r * 0.88], [x1 - 1.3 * L, y + r * 0.92], [x1 - 1.9 * L, y + r + 0.05], [x0 + 3.8 * L, y + r + 0.05]], r * 0.56, P.subDk, { b: 0.03 });
  const top = y + r;
  if (missiles) {
    // missile deck behind the sail with two rows of hatches
    k.prism([[-6.6, top - 0.15], [2.0, top - 0.15], [1.5, top + 0.42], [-5.4, top + 0.42]], r * 1.3, P.sub, { b: 0.06, taper: (x, yy) => (yy > top ? 0.72 : 1) });
    k.meta.muzzles.ballistic = [];
    for (let i = 0; i < 8; i++) for (const s of [1, -1]) {
      const x = 1.0 - i * 0.86;
      k.cyl(0.29, 0.05, P.subDk, x, top + 0.41, s * 0.33, { seg: 14 });
      if (k.hi) { k.cyl(0.24, 0.025, i % 4 ? P.sub : P.teamDk, x, top + 0.455, s * 0.33, { seg: 14, flat: true }); k.box(0.1, 0.05, 0.12, P.gun, x - 0.28, top + 0.44, s * 0.33, { flat: true }); }
      k.meta.muzzles.ballistic.push(['body', x, top + 0.7, s * 0.33]);
    }
  } else k.meta.muzzles.missile = [['body', x1 - 2.2, top + 0.3, 0.2], ['body', x1 - 2.6, top + 0.3, -0.2]];
  if (k.hi && !missiles) for (let i = 0; i < 6; i++) k.mir(() => k.cyl(0.12, 0.03, P.sub, x1 - 1.9 - i * 0.34, top + 0.05, 0.13, { seg: 10 }));
  // sail with diving planes, masts and a team band
  const h = missiles ? 1.85 : 1.45, sl = missiles ? 2.7 : 2.1;
  const foil = (s) => { const a = [[1, 0], [0.86, 0.17], [0.6, 0.27], [0.2, 0.28], [-0.3, 0.22], [-0.72, 0.1], [-1, 0.0]]; const q = k.hi ? a : [a[0], a[2], a[4], a[6]]; const up = q.map(([x, z]) => [sail + x * sl * 0.5 * s, z * s * (missiles ? 1.35 : 1.05)]); return [...up, ...up.slice(1, -1).reverse().map(([x, z]) => [x, -z])]; };
  k.slab(foil(1), h, P.sub, top - 0.12, { top: [0.93, 0.9], b: 0.07 });
  k.slab(foil(0.965), 0.2, P.team, top + h * 0.62, { top: [0.995, 0.99], b: 0 });
  k.mir(() => { k.wing({ root: [sail + 0.42, top + h * 0.42, 0.2], tip: [sail + 0.22, top + h * 0.42, missiles ? 1.75 : 1.3], rc: 0.86, tc: 0.56, th: 0.13, p: P.sub }); });
  const mt = top - 0.12 + h;
  k.pipe([[sail + 0.35, mt - 0.1, 0.05], [sail + 0.35, mt + 0.95, 0.05]], 0.055, P.steel); k.pipe([[sail + 0.05, mt - 0.1, -0.07], [sail + 0.05, mt + 0.65, -0.07]], 0.05, P.gun); k.cyl(0.09, 0.2, P.gun, sail + 0.35, mt + 0.9, 0.05, { seg: 8 });
  if (k.hi) { k.pipe([[sail - 0.25, mt - 0.1, 0.06], [sail - 0.25, mt + 1.25, 0.06]], 0.028, P.steel); k.box(0.24, 0.13, 0.14, P.gun, sail + 0.05, mt + 0.62, -0.07); k.box(0.36, 0.05, 0.3, P.subDk, sail + 0.62, mt - 0.02, 0, { flat: true }); k.box(0.02, 0.1, 0.24, P.glass, sail + sl * 0.44, mt - 0.32, 0, { flat: true }); k.mir((s) => k.digits(missiles ? '41' : '27', 0.4, P.paleM, [sail - 0.15, top + 0.2, missiles ? 0.385 : 0.3], 'z', s)); }
  // tail: cross-shaped planes and the screw inside a duct
  const tx = x0 + 1.25 * L;
  k.mir(() => k.wing({ root: [tx + 0.5, y, r * 0.3], tip: [tx + 0.1, y, r * 1.35], rc: 0.95 * L, tc: 0.62 * L, th: 0.12, p: P.sub }));
  k.wing({ root: [tx + 0.5, y + r * 0.3, 0], tip: [tx + 0.1, y + r * 1.42, 0], rc: 0.95 * L, tc: 0.62 * L, th: 0.12, p: P.teamDk }); k.wing({ root: [tx + 0.5, y - r * 0.3, 0], tip: [tx + 0.1, y - r * 1.25, 0], rc: 0.95 * L, tc: 0.62 * L, th: 0.12, p: P.sub });
  k.lathe([[r * 0.42, 0], [r * 0.46, 0.18], [r * 0.4, 0.42]], P.subDk, x0 + 0.02, y, 0, { axis: 'x', seg: 18, double: true });
  k.part('screw', [x0 + 0.14, y, 0], { roll: 1 }, () => { for (let i = 0; i < 7; i++) k.at([0, 0, 0], [i * 51.4, 0, 0], () => k.box(0.05, r * 0.36, 0.13, P.brass, 0, 0.04, 0, { r: [0, 34, 0], flat: true })); k.cyl(0.08, 0.2, P.brass, 0, 0, 0, { axis: 'x' }); });
  k.muzzle('torpedo', [['body', x1 + 0.1, y - 0.1, 0.25], ['body', x1 + 0.1, y - 0.1, -0.25]]);
  k.spot('sail', [sail, mt, 0]);
  wake(k, x1, len, r * 0.8);
}

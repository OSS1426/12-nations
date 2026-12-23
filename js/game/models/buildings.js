// Every building. y = 0 is the ground; pads go below it to cover slopes.
// spots.steam and spots.smoke tell the game where vapour and exhaust rise.

import { P, SHAPES } from './palette.js';
import { circle } from './kit.js';

// ------------------------------------------------------------ shared parts
const pad = (k, w, d, p = P.conc, h = 0.3, x = 0, z = 0) => k.box(w, h + 0.9, d, p, x, -0.9, z, { b: 0.05 });

function tree(k, x, z, h = 1.6, y = 0.2) {
  const s = h / 1.6;
  k.pipe([[x, y, z], [x + 0.03, y + h * 0.5, z]], 0.075 * s, P.wood, { seg: 5 });
  if (k.hi) { k.ball(0.46 * s, P.leaf, x, y + h * 0.66, z, { seg: 8, s: [1, 0.95, 1] }); k.ball(0.34 * s, P.leafLt, x + 0.22 * s, y + h * 0.86, z + 0.1 * s, { seg: 7 }); k.ball(0.3 * s, P.leaf, x - 0.24 * s, y + h * 0.8, z - 0.12 * s, { seg: 7 }); } else k.ball(0.5 * s, P.leaf, x, y + h * 0.7, z, { seg: 6 });
}
function bush(k, x, z, w, d, h = 0.32, y = 0.25) { k.box(w, h, d, P.leaf, x, y, z, { b: 0.1 }); }
function lampPost(k, x, z, h = 1.8, y = 0.3) { if (!k.hi) return; k.pipe([[x, y, z], [x, y + h, z], [x + 0.25, y + h + 0.08, z]], 0.035, P.dark, { seg: 5 }); k.box(0.24, 0.05, 0.12, P.lamp, x + 0.3, y + h + 0.02, z, { flat: true }); }
function fence(k, pts, h = 0.7, y = 0.3) { if (k.hi) k.rail(pts.map(([x, z]) => [x, y, z]), h, P.steel, { t: 0.026, gap: 1.1, rows: [1, 0.66, 0.33] }); }

function car(k, x, y, z, yaw, p = P.team, s = 1) {
  k.at([x, y, z], [0, yaw, 0], () => {
    k.box(1.0, 0.2, 0.46, p, 0, 0.1, 0, { b: 0.05 }); k.box(0.56, 0.17, 0.42, P.glass, -0.04, 0.29, 0, { b: 0.04, top: [0.72, 0.86] });
    if (k.hi) { k.box(0.38, 0.03, 0.34, p, -0.04, 0.455, 0, { flat: true }); k.mir(() => { for (const q of [-0.3, 0.3]) k.cyl(0.1, 0.07, P.tyre, q, 0.1, 0.21, { axis: 'z', seg: 9 }); }); }
  }, s);
}
function lorry(k, x, y, z, yaw, p = P.camo, s = 1) {
  k.at([x, y, z], [0, yaw, 0], () => {
    k.box(1.9, 0.12, 0.6, P.dark, 0, 0.22, 0, { flat: true }); k.box(0.55, 0.58, 0.72, p, 0.72, 0.26, 0, { b: 0.05, top: [0.8, 0.94], shift: [-0.04, 0] }); k.box(0.03, 0.24, 0.6, P.glass, 0.97, 0.52, 0, { r: [0, 0, 10], flat: true });
    k.box(1.25, 0.6, 0.74, P.tarp, -0.32, 0.34, 0, { b: 0.1 });
    k.mir(() => { for (const q of [-0.65, -0.3, 0.66]) k.cyl(0.18, 0.12, P.tyre, q, 0.18, 0.31, { axis: 'z', seg: 10 }); });
  }, s);
}

// Roof with parapet, vents, ducts and a hatch.
function flatRoof(k, w, d, x, y, z, { p = P.roof, rim = P.conc, seed = 1, busy = 1 } = {}) {
  k.box(w - 0.1, 0.05, d - 0.1, p, x, y, z, { flat: true });
  const t = 0.12;
  const W = w + 0.07, D = d + 0.07;
  for (const s of [1, -1]) { k.box(W, 0.26, t, rim, x, y - 0.06, z + s * (D / 2 - t / 2), { b: 0.02 }); k.box(t, 0.26, D - t * 2, rim, x + s * (W / 2 - t / 2), y - 0.06, z, { b: 0.02 }); }
  if (!k.hi) return;
  let s = seed * 7.13; const r = () => { s = (s * 16.807 + 0.37) % 1; return s; };
  for (let i = 0; i < busy * 3; i++) {
    const px = x + (r() - 0.5) * (w - 1.1), pz = z + (r() - 0.5) * (d - 1.1), t2 = r();
    if (t2 < 0.45) { k.box(0.62, 0.34, 0.46, P.paleM, px, y + 0.05, pz, { b: 0.03 }); k.cyl(0.16, 0.03, P.dark, px, y + 0.39, pz, { seg: 10, flat: true }); } else if (t2 < 0.75) { k.cyl(0.09, 0.4, P.steel, px, y, pz); k.cyl(0.14, 0.07, P.steel, px, y + 0.4, pz); } else k.box(0.8, 0.16, 0.2, P.steel, px, y + 0.12, pz, { b: 0.03 });
  }
}

// Building block with a window front on every side.
function block(k, w, h, d, p, x, y, z, o = {}) {
  k.box(w, h, d, p, x, y, z, { b: 0.05 });
  if (o.base !== false) k.box(w + 0.08, 0.36, d + 0.08, o.base || P.concDk, x, y, z, { b: 0.03 });
  if (o.band) k.box(w + 0.1, 0.24, d + 0.1, o.band, x, y + h - 0.42, z, { b: 0.03 });
  flatRoof(k, w, d, x, y + h, z, o);
}

function door(k, x, y, z, w, h, yaw = 0, p = P.dark) { k.at([x, y, z], [0, yaw, 0], () => { k.box(0.06, h, w, p, 0, 0, 0, { flat: true }); if (k.hi) k.box(0.1, 0.07, w + 0.16, P.concLt, 0.01, h, 0, { flat: true }); }); }

function flagPole(k, x, z, h, y = 0.3) { k.cyl(0.24, 0.22, P.conc, x, y - 0.05, z); k.pipe([[x, y, z], [x, y + h, z]], [0.07, 0.04], P.paleM, { seg: 6 }); if (k.hi) k.ball(0.09, P.gold, x, y + h + 0.05, z); k.spot('flag', [x, y + h, z]); }

function tank(k, r, h, x, z, { p = P.whiteP, y = 0.3, dome = true, band = P.team } = {}) {
  k.cyl(r, h, p, x, y, z, { seg: 22 }); if (dome) k.ball(r * 0.99, p, x, y + h - 0.02, z, { half: true, s: [1, 0.26, 1], seg: 22 });
  k.cyl(r * 1.012, 0.24, band, x, y + h * 0.72, z, { seg: 22, flat: true });
  if (k.hi) { k.ladder([x + r + 0.05, y, z], [x + r + 0.05, y + h, z], 0.24, P.steel); k.rail(circle(r * 0.94, 10).concat([[r * 0.94, 0]]).map(([a, b]) => [x + a, y + h, z + b]), 0.24, P.steel, { t: 0.022, rows: [1], gap: 2 }); }
}

function crates(k, x, y, z, n = 4) { const L = [[0, 0, 0], [0.62, 0, 0.1], [0.1, 0, 0.66], [0.3, 0.5, 0.3], [0.8, 0, 0.75]]; for (let i = 0; i < n; i++) k.box(0.52, 0.48, 0.52, i % 2 ? P.crate : P.camoDk, x + L[i][0], y + L[i][1], z + L[i][2], { b: 0.03 }); }

function stack(k, x, z, h, r, y = 0.3) {
  k.lathe([[r * 1.25, 0], [r * 1.05, h * 0.3], [r * 0.9, h], [r * 0.7, h]], P.concLt, x, y, z, { seg: 16, crease: 50 });
  k.lathe([[r * 0.955, 0], [r * 0.94, h * 0.12]], P.tail0, x, y + h * 0.86, z, { seg: 16 }); k.lathe([[r * 0.995, 0], [r * 0.98, h * 0.1]], P.tail0, x, y + h * 0.64, z, { seg: 16 });
  k.cyl(r * 0.72, 0.03, P.black, x, y + h - 0.02, z, { seg: 12, flat: true });
  if (k.hi) { k.light(x + r * 0.9, y + h, z, P.red, 0.09); k.light(x - r * 0.9, y + h, z, P.red, 0.09); k.ladder([x + r * 1.18, y, z], [x + r * 0.95, y + h, z], 0.2, P.steel); }
  (k.meta.spots.smoke ||= []).push([x, y + h + 0.1, z, r]);
}

function sandbags(k, pts, y = 0.02, rows = 2) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b] = [pts[i], pts[i + 1]], len = Math.hypot(b[0] - a[0], b[1] - a[1]), yaw = (-Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
    k.at([(a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2], [0, yaw, 0], () => {
      if (!k.hi) { k.box(len, 0.24 * rows, 0.42, P.sand, 0, 0, 0); return; }
      const n = Math.max(1, Math.round(len / 0.55));
      for (let r = 0; r < rows; r++) for (let j = 0; j < n; j++) k.box(len / n - 0.02, 0.24, 0.42 - r * 0.05, P.sand, -len / 2 + (len / n) * (j + 0.5 + (r % 2 ? 0.18 : 0)), r * 0.22, 0, { b: 0.09 });
    });
  }
}

// Half-round hangar or barrack hut along X.
function quonset(k, len, r, x, y, z, p, yaw = 0, o = {}) {
  k.at([x, y, z], [0, yaw, 0], () => {
    const n = k.hi ? 14 : 7, prof = [];
    for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI; prof.push([Math.cos(a) * r, Math.sin(a) * r * (o.sy || 1)]); }
    // skin: a lathe-like arch extruded along the hut
    k.at([0, 0, 0], [0, 90, 0], () => k.prism(prof, len, o.end || P.sheetB, { side: p, b: 0.03, crease: 60 }));
    if (o.ribs !== false && k.hi) for (let i = 0; i <= 4; i++) k.at([-len / 2 + (len * i) / 4, 0, 0], [0, 90, 0], () => { const q = prof.map(([a, b]) => [a * 1.03, b * 1.03]); k.prism([...q, ...[...prof].reverse()], 0.14, P.steel, { b: 0 }); });
    if (o.band) k.at([o.band === true ? 0 : o.band, 0, 0], [0, 90, 0], () => k.prism(prof.map(([a, b]) => [a * 1.012, b * 1.012]), len * 0.16, P.team, { b: 0, crease: 60 }));
  });
}

const headframe = (k, x, z, h, y = 0.2, wheelP = P.gun) => {
  for (const s of [1, -1]) { k.truss([x + 0.2, y, z + s * 0.75], [x, y + h, z + s * 0.45], 0.34, 0.06, P.steel, { w2: 0.24 }); k.truss([x - 2.4, y, z + s * 0.75], [x - 0.2, y + h * 0.94, z + s * 0.42], 0.28, 0.055, P.steel, { w2: 0.2 }); }
  k.box(1.0, 0.12, 1.5, P.steelP, x, y + h, z, { b: 0.03 }); k.box(1.05, 0.22, 1.56, P.team, x, y + h - 0.2, z, { b: 0.03 });
  k.part('wheel', [x, y + h + 0.78, z], { spin: 2.2, axis: 'z' }, () => { k.lathe([[0.68, -0.07], [0.78, -0.1], [0.78, 0.1], [0.68, 0.07], [0.68, -0.07]], wheelP, 0, 0, 0, { axis: 'z', seg: 22 }); for (let i = 0; i < 3; i++) k.at([0, 0, 0], [0, 0, i * 60], () => k.box(1.42, 0.07, 0.05, wheelP, 0, 0, 0, { mid: true, flat: true })); k.cyl(0.13, 0.3, P.steel, 0, 0, 0, { axis: 'z' }); });
  for (const s of [1, -1]) k.pipe([[x - 0.3, y + h, z + s * 0.26], [x, y + h + 0.8, z + s * 0.22], [x + 0.3, y + h, z + s * 0.26]], 0.05, P.steel);
  if (k.hi) { k.pipe([[x + 0.74, y + h + 0.7, z], [x + 0.72, y, z]], 0.022, P.gun); k.pipe([[x - 0.7, y + h + 1.0, z], [x - 3.6, y + 0.8, z]], 0.022, P.gun); k.light(x, y + h + 1.7, z, P.red, 0.08); }
};

const hazardSign = (k, x, y, z, s = 0.8, n = 'z', sign = 1) => {
  k.mark(circle(s * 0.62, 3, Math.PI / 2), P.black, [x, y, z], n, sign);
  const off = 0.012 * sign; const at = n === 'z' ? [x, y, z + off] : [x + off, y, z];
  k.mark(circle(s * 0.54, 3, Math.PI / 2), P.lineY, at, n, sign);
  const at2 = n === 'z' ? [x, y, z + off * 2] : [x + off * 2, y, z];
  if (k.hi) for (let i = 0; i < 3; i++) { const a = Math.PI / 2 + i * 2.094; k.mark([[Math.cos(a - 0.5) * s * 0.07, Math.sin(a - 0.5) * s * 0.07], [Math.cos(a - 0.5) * s * 0.24, Math.sin(a - 0.5) * s * 0.24], [Math.cos(a + 0.5) * s * 0.24, Math.sin(a + 0.5) * s * 0.24], [Math.cos(a + 0.5) * s * 0.07, Math.sin(a + 0.5) * s * 0.07]], P.black, at2, n, sign); }
};

// ----------------------------------------------------------------- buildings
export const BUILD = {
  capitol(k) {
    pad(k, 13.6, 12, P.stone, 0.3);
    for (let i = 0; i < 4; i++) k.box(11.4 - i * 0.36, 0.2, 8.2 - i * 0.36, P.marble, -0.5, 0.3 + i * 0.18, 0, { b: 0.03 });
    // wings and centre
    k.box(4.4, 3.4, 6.9, P.facadeS, -0.7, 1.0, 0, { b: 0.05 });
    k.mir(() => { k.box(5.4, 2.7, 1.9, P.facadeS, -0.7, 1.0, 2.95, { b: 0.05 }); k.box(5.6, 0.26, 2.1, P.marble, -0.7, 3.68, 2.95, { b: 0.05 }); flatRoof(k, 5.3, 1.8, -0.7, 3.92, 2.95, { rim: P.marble, p: P.roof, busy: 0 }); k.box(5.46, 0.2, 0.06, P.team, -0.7, 3.46, 3.92, { flat: true }); k.box(0.06, 0.2, 1.96, P.team, 2.02, 3.46, 2.95, { flat: true }); });
    k.box(4.7, 0.34, 6.4, P.marble, -0.7, 4.38, 0, { b: 0.06 }); k.box(4.3, 0.5, 4.2, P.marble, -0.7, 4.7, 0, { b: 0.05 });
    // portico: columns, entablature and pediment facing +X
    k.box(1.5, 0.12, 4.9, P.marble, 2.2, 0.98, 0, { b: 0.03 });
    for (let i = 0; i < 6; i++) { const z = -2.0 + i * 0.8; k.lathe([[0.26, 0], [0.26, 0.1], [0.19, 0.18], [0.175, 1.2], [0.155, 2.5], [0.25, 2.62], [0.25, 2.72]], P.marble, 2.68, 1.08, z, { seg: 12, crease: 50 }); }
    k.box(1.7, 0.42, 4.9, P.marble, 2.1, 3.8, 0, { b: 0.04 }); k.box(0.06, 0.2, 4.4, P.team, 2.97, 3.9, 0, { flat: true });
    k.prism([[-2.55, 0], [2.55, 0], [0, 1.12]], 1.75, P.marble, { at: [2.1, 4.22, 0], r: [0, 90, 0], b: 0.06 }); if (k.hi) k.prism([[-1.9, 0.12], [1.9, 0.12], [0, 0.95]], 0.04, P.team, { at: [2.995, 4.22, 0], r: [0, 90, 0], b: 0 });
    door(k, 1.52, 1.1, 0, 0.9, 1.9, 0, P.wood); k.mir(() => door(k, 1.52, 1.1, 1.5, 0.6, 1.5, 0, P.glass));
    // steps
    for (let i = 0; i < 5; i++) k.box(0.4, 0.98 - i * 0.18, 4.6 + i * 0.12, P.marble, 3.2 + i * 0.36, 0.1, 0, { b: 0.02 });
    // drum and dome
    k.cyl(1.75, 0.5, P.marble, -0.7, 5.15, 0, { seg: 28 }); k.cyl(1.32, 1.35, P.facadeS, -0.7, 5.6, 0, { seg: 24, flat: true });
    const nC = k.hi ? 16 : 8; for (let i = 0; i < nC; i++) { const a = (i / nC) * 6.283; k.cyl(0.1, 1.25, P.marble, -0.7 + Math.cos(a) * 1.55, 5.62, Math.sin(a) * 1.55, { seg: 8, flat: true }); }
    k.cyl(1.8, 0.22, P.marble, -0.7, 6.86, 0, { seg: 28 }); k.lathe([[1.62, 0], [1.6, 0.2], [1.46, 0.72], [1.16, 1.2], [0.72, 1.52], [0.34, 1.62]], P.copperD, -0.7, 7.05, 0, { seg: 26, crease: 60 });
    if (k.hi) for (let i = 0; i < 12; i++) { const a = (i / 12) * 6.283, c = Math.cos(a), s = Math.sin(a); k.pipe([[1.64, 0.02], [1.62, 0.22], [1.48, 0.74], [1.18, 1.22], [0.74, 1.54]].map(([r, h]) => [-0.7 + c * r, 7.05 + h, s * r]), 0.035, P.gold, { seg: 4 }); }
    k.cyl(0.42, 0.12, P.marble, -0.7, 8.62, 0, { seg: 14 }); k.cyl(0.26, 0.6, P.glass, -0.7, 8.72, 0, { seg: 10 }); for (let i = 0; i < 6; i++) k.cyl(0.05, 0.62, P.marble, -0.7 + Math.cos(i * 1.047) * 0.33, 8.72, Math.sin(i * 1.047) * 0.33, { seg: 5, flat: true }); k.lathe([[0.42, 0], [0.3, 0.2], [0.08, 0.34], [0.03, 0.95]], P.gold, -0.7, 9.32, 0, { seg: 12 });
    // grounds
    k.box(3.0, 0.06, 1.7, P.grass, 4.6, 0.28, 4.0, { flat: true }); k.box(3.0, 0.06, 1.7, P.grass, 4.6, 0.28, -4.0, { flat: true }); k.mir(() => { bush(k, 4.6, 3.15, 2.8, 0.24); tree(k, 4.1, 4.2, 1.5, 0.3); tree(k, 5.5, 4.3, 1.3, 0.3); tree(k, -5.6, 4.9, 1.7, 0.3); tree(k, -5.7, 2.4, 1.5, 0.3); lampPost(k, 3.1, 3.1); lampPost(k, 5.9, 2.4); });
    k.cyl(0.95, 0.24, P.marble, 5.55, 0.28, 0, { seg: 20 }); k.cyl(0.82, 0.03, P.water, 5.55, 0.5, 0, { seg: 20, flat: true }); k.cyl(0.12, 0.6, P.marble, 5.55, 0.4, 0); k.ball(0.3, P.waterFoam, 5.55, 1.05, 0, { half: true, s: [1, 0.5, 1] });
    flagPole(k, -5.9, 0, 7.6);
  },

  power_plant(k) {
    pad(k, 12.6, 10.6, P.conc, 0.3);
    const cool = (x, z, s) => {
      const prof = []; for (let i = 0; i <= 12; i++) { const t = i / 12; prof.push([(1.32 + 1.0 * Math.pow(Math.abs(t - 0.74) / 0.74, 1.75)) * s, t * 6.9 * s]); }
      k.lathe(prof, P.concLt, x, 0.85, z, { seg: 30, crease: 50, double: true, inner: P.concDk });
      const n = k.hi ? 18 : 8; for (let i = 0; i < n; i++) { const a = (i / n) * 6.283, b = ((i + 1) / n) * 6.283; k.pipe([[x + Math.cos(a) * 2.42 * s, 0.25, z + Math.sin(a) * 2.42 * s], [x + Math.cos(b) * 2.28 * s, 0.9, z + Math.sin(b) * 2.28 * s]], 0.06, P.conc, { seg: 4 }); }
      k.cyl(2.5 * s, 0.24, P.conc, x, 0.25, z, { seg: 26 }); k.cyl(1.4 * s, 0.05, P.waterFoam, x, 0.85 + 5.6 * s, z, { seg: 20, flat: true });
      k.lathe([[1.42 * s, 0], [1.39 * s, 0.3]], P.team, x, 0.85 + 6.0 * s, z, { seg: 30 });
      if (k.hi) for (let i = 0; i < 4; i++) k.light(x + Math.cos(i * 1.57) * 1.46 * s, 0.9 + 6.9 * s, z + Math.sin(i * 1.57) * 1.46 * s, P.red, 0.08);
      (k.meta.spots.steam ||= []).push([x, 0.85 + 6.9 * s, z, 1.3 * s]);
    };
    cool(-3.4, 2.3, 1); cool(-3.6, -2.6, 0.9);
    // turbine hall
    k.box(5.4, 2.9, 3.6, P.sheetB, 2.9, 0.3, -2.4, { b: 0.05 }); k.box(5.46, 0.5, 3.66, P.facade, 2.9, 2.0, -2.4, { b: 0.02 }); k.box(5.5, 0.3, 3.7, P.team, 2.9, 2.85, -2.4, { b: 0.04 }); flatRoof(k, 5.4, 3.6, 2.9, 3.2, -2.4, { busy: 1, seed: 3 });
    for (let i = 0; i < 4; i++) { k.cyl(0.26, 0.42, P.steel, 1.1 + i * 1.2, 3.2, -3.4); k.cyl(0.36, 0.12, P.steel, 1.1 + i * 1.2, 3.6, -3.4); }
    door(k, 5.62, 0.3, -2.4, 1.5, 1.7); k.box(2.0, 4.6, 2.2, P.sheetB, 0.35, 0.3, 0.55, { b: 0.05 }); k.box(2.06, 0.24, 2.26, P.team, 0.35, 4.3, 0.55, { b: 0.03 }); flatRoof(k, 2.0, 2.2, 0.35, 4.9, 0.55, { busy: 1 });
    stack(k, 1.9, 1.3, 8.6, 0.46);
    // pipework between boiler, hall and towers
    for (const [y, r] of [[1.0, 0.2], [1.45, 0.14]]) { k.pipe([[-1.3, y, 1.6], [-0.5, y, 1.6], [-0.5, y, 0.9]], r, P.steel); k.pipe([[1.35, y + 0.6, 0.2], [2.2, y + 0.6, 0.2], [2.2, y + 0.6, -0.7]], r, P.paleM); }
    // transformer yard with pylon
    k.box(3.0, 0.08, 2.8, P.gravel, 4.4, 0.28, 2.6, { flat: true }); fence(k, [[2.95, 1.2], [5.9, 1.2], [5.9, 4.0], [2.95, 4.0], [2.95, 1.2]]);
    for (let i = 0; i < 3; i++) { const x = 3.6 + i * 0.85; k.box(0.55, 0.62, 0.7, P.supDk, x, 0.34, 2.0, { b: 0.04 }); if (k.hi) for (const s of [-0.2, 0, 0.2]) k.lathe([[0.05, 0], [0.09, 0.05], [0.05, 0.1], [0.09, 0.15], [0.05, 0.2], [0.03, 0.32]], P.brown, x, 0.96, 2.0 + s, { seg: 7 }); k.box(0.62, 0.42, 0.1, P.grille, x, 0.42, 2.42, { flat: true }); }
    k.truss([4.6, 0.3, 3.4], [4.6, 5.0, 3.4], 0.62, 0.05, P.steel, { w2: 0.16 }); for (const [y, w] of [[3.5, 1.9], [4.2, 1.4]]) { k.box(0.08, 0.08, w, P.steel, 4.6, y, 3.4); k.box(w, 0.08, 0.08, P.steel, 4.6, y, 3.4); if (k.hi) for (const s of [-1, 1]) k.cyl(0.05, 0.3, P.brown, 4.6 + (s * w) / 2, y - 0.3, 3.4, { seg: 6 }); }
    if (k.hi) for (const s of [-0.95, 0.95]) k.pipe([[4.6 + s, 3.2, 3.4], [4.0 + s * 0.6, 1.9, 2.8], [4.45 + s * 0.8, 1.3, 2.0]], 0.014, P.gun, { seg: 3 });
    lampPost(k, -0.6, 4.4); lampPost(k, 5.8, -4.6); car(k, 5.7, 0.3, 0.4, 90, P.whiteS, 0.9);
  },

  farm_water(k) {
    k.box(12.6, 0.9, 11, P.soil, 0, -0.82, 0, { b: 0.05 });
    const F = [[-3.8, -3.2, 4.6, 4.0, P.crop], [-3.8, 1.4, 4.6, 4.4, P.cropG], [0.7, -3.9, 3.6, 2.6, P.cropG], [0.6, 3.7, 3.4, 2.6, P.crop]];
    for (const [x, z, w, d, p] of F) k.box(w, 0.3, d, p, x, 0.0, z, { b: 0.08 });
    // barn
    k.prism([[-1.25, 0], [1.25, 0], [1.25, 1.5], [0.72, 2.25], [0, 2.55], [-0.72, 2.25], [-1.25, 1.5]], 2.9, P.barn, { at: [1.0, 0.1, 0.2], b: 0.04 }); k.at([1.0, 0.1, 0.2], [0, 0, 0], () => { for (const s of [1, -1]) { k.at([s * 1.0, 1.92, 0], [0, 0, s * -54.8], () => k.box(1.04, 0.1, 3.14, P.roofTeam, 0, 0, 0, { b: 0.03 })); k.at([s * 0.37, 2.46, 0], [0, 0, s * -22.5], () => k.box(0.86, 0.1, 3.14, P.roofTeam, 0, 0, 0, { b: 0.03 })); } k.box(1.15, 1.35, 0.06, P.whiteS, 0, 0.02, 1.47, { flat: true }); k.box(1.0, 1.24, 0.08, P.barn, 0, 0.04, 1.47, { flat: true }); if (k.hi) { k.box(1.5, 0.07, 0.1, P.whiteS, 0, 0.62, 1.47, { r: [0, 0, 51], flat: true }); k.box(0.42, 0.42, 0.08, P.whiteS, 0, 1.75, 1.45, { flat: true }); } });
    // grain silos
    for (const [x, z, h] of [[2.95, -0.6, 2.7], [2.95, 0.75, 2.3]]) { k.cyl(0.6, h, P.sheet, x, 0.1, z, { seg: 18 }); k.lathe([[0.64, 0], [0.12, 0.5], [0.1, 0.62], [0, 0.63]], P.steel, x, 0.1 + h, z, { seg: 18 }); k.cyl(0.612, 0.2, P.team, x, h * 0.75, z, { seg: 18, flat: true }); if (k.hi) k.ladder([x + 0.64, 0.1, z], [x + 0.64, h, z], 0.2, P.steel); }
    // water tower
    for (let i = 0; i < 4; i++) { const a = i * 1.571 + 0.785; k.pipe([[4.7 + Math.cos(a) * 1.05, 0, -3.3 + Math.sin(a) * 1.05], [4.7 + Math.cos(a) * 0.8, 3.3, -3.3 + Math.sin(a) * 0.8]], 0.075, P.steel); if (k.hi) { const b = a + 1.571; k.bar([4.7 + Math.cos(a) * 1.0, 0.4, -3.3 + Math.sin(a) * 1.0], [4.7 + Math.cos(b) * 0.88, 2.2, -3.3 + Math.sin(b) * 0.88], 0.045, P.steel); k.bar([4.7 + Math.cos(b) * 1.0, 0.4, -3.3 + Math.sin(b) * 1.0], [4.7 + Math.cos(a) * 0.88, 2.2, -3.3 + Math.sin(a) * 0.88], 0.045, P.steel); } }
    k.cyl(0.12, 3.4, P.steel, 4.7, 0, -3.3); k.lathe([[0.3, 0], [1.1, 0.45], [1.18, 0.7], [1.18, 1.75], [1.24, 1.8], [0.1, 2.35], [0, 2.4]], P.whiteP, 4.7, 3.1, -3.3, { seg: 22, pick: (i) => (i === 2 ? P.whiteP : i > 3 ? P.team : P.whiteP) }); k.cyl(1.2, 0.34, P.team, 4.7, 4.1, -3.3, { seg: 22, flat: true });
    // reservoir with a pump house
    k.cyl(1.75, 0.5, P.conc, 4.5, 0, 2.5, { seg: 26 }); k.cyl(1.58, 0.04, P.water, 4.5, 0.47, 2.5, { seg: 26, flat: true }); k.box(0.24, 0.12, 2.4, P.steelP, 4.5, 0.6, 2.5, { b: 0.02 }); k.cyl(0.2, 0.5, P.team, 4.5, 0.45, 2.5); k.box(0.9, 0.8, 0.8, P.brick, 2.6, 0.1, 3.0, { b: 0.03 }); k.box(1.0, 0.09, 0.9, P.roofTeam, 2.6, 0.9, 3.0, { b: 0.02 }); k.pipe([[3.0, 0.35, 3.0], [3.4, 0.35, 2.9], [3.4, 0.2, 2.8]], 0.08, P.steel);
    // wind pump
    k.truss([-0.9, 0.1, -1.6], [-0.9, 3.4, -1.6], 0.6, 0.045, P.steel, { w2: 0.14 }); k.part('fan', [-0.72, 3.55, -1.6], { spin: 2.6, axis: 'x' }, () => { for (let i = 0; i < 12; i++) k.at([0, 0, 0], [i * 30, 0, 0], () => k.box(0.03, 0.56, 0.2, i % 3 ? P.paleM : P.team, 0, 0.2, 0, { r: [0, 24, 0], flat: true })); k.cyl(0.09, 0.12, P.gun, 0, 0, 0, { axis: 'x' }); }); k.box(0.7, 0.3, 0.02, P.team, -1.4, 3.42, -1.6, { flat: true });
    // sprinkler boom and tractor
    k.pipe([[-5.8, 0.75, -3.2], [-1.7, 0.75, -3.2]], 0.045, P.steel); for (const x of [-5.6, -3.75, -1.9]) { k.pipe([[x, 0.2, -3.45], [x, 0.78, -3.2], [x, 0.2, -2.95]], 0.035, P.steel); }
    k.at([-3.4, 0.26, 1.6], [0, 0, 0], () => { k.box(0.8, 0.28, 0.4, P.team, 0.1, 0.24, 0, { b: 0.05 }); k.box(0.42, 0.42, 0.44, P.glassLt, -0.28, 0.46, 0, { b: 0.04 }); k.box(0.48, 0.05, 0.5, P.team, -0.28, 0.88, 0); k.mir(() => { k.cyl(0.29, 0.16, P.tyre, -0.3, 0.29, 0.32, { axis: 'z', seg: 12 }); k.cyl(0.16, 0.12, P.tyre, 0.38, 0.16, 0.26, { axis: 'z', seg: 10 }); }); });
    tree(k, 5.7, 0.3, 1.6, 0.05); tree(k, 5.6, -0.8, 1.3, 0.05); tree(k, 5.6, 4.7, 1.4, 0.05); if (k.hi) k.rail([[-6.1, 0.1, 5.2], [6.1, 0.1, 5.2]], 0.5, P.wood, { t: 0.05, gap: 1.2 });
  },

  oil_derrick(k) {
    k.box(10.6, 0.9, 9.6, P.gravel, 0, -0.75, 0, { b: 0.05 });
    // drilling tower
    k.box(3.0, 0.7, 3.0, P.steelP, -2.6, 0.15, -1.4, { b: 0.05 }); k.box(3.1, 0.1, 3.1, P.yellow, -2.6, 0.85, -1.4, { b: 0.02 }); k.truss([-2.6, 0.95, -1.4], [-2.6, 9.4, -1.4], 2.0, 0.09, P.steel, { w2: 0.62 }); k.box(0.95, 0.22, 0.95, P.team, -2.6, 9.4, -1.4, { b: 0.04 }); k.cyl(0.28, 0.2, P.gun, -2.6, 9.78, -1.4, { axis: 'z' });
    k.pipe([[-2.6, 9.4, -1.4], [-2.6, 0.9, -1.4]], 0.07, P.gun); k.box(0.34, 0.7, 0.34, P.yellow, -2.6, 5.2, -1.4, { b: 0.05 }); if (k.hi) { k.box(1.6, 0.06, 1.6, P.steelP, -2.6, 6.6, -1.4); k.rail([[-3.4, 6.65, -2.2], [-1.8, 6.65, -2.2], [-1.8, 6.65, -0.6], [-3.4, 6.65, -0.6], [-3.4, 6.65, -2.2]], 0.34, P.yellow, { rows: [1] }); k.rail([[-4.1, 0.95, -2.9], [-1.1, 0.95, -2.9], [-1.1, 0.95, 0.1], [-4.1, 0.95, 0.1]], 0.4, P.yellow); k.light(-2.6, 10.1, -1.4, P.red, 0.1); k.box(0.9, 0.9, 0.7, P.sheetT, -3.4, 0.95, -0.4, { b: 0.03 }); for (let i = 0; i < 5; i++) k.pipe([[-1.6 + i * 0.12, 0.95, -2.5], [-2.2 + i * 0.05, 6.5, -2.0]], 0.03, P.rust); }
    // pump jack: the beam nods
    k.box(3.0, 0.2, 0.9, P.concDk, 2.2, 0.12, 2.3, { b: 0.03 }); for (const s of [1, -1]) { k.pipe([[1.7, 0.3, 2.3 + s * 0.36], [2.2, 2.5, 2.3 + s * 0.12], [2.7, 0.3, 2.3 + s * 0.36]], 0.07, P.team); k.cyl(0.42, 0.12, P.gun, 1.05, 0.95, 2.3 + s * 0.3, { axis: 'z', seg: 14 }); } k.box(0.7, 0.55, 0.5, P.dark, 1.05, 0.32, 2.3, { b: 0.04 });
    k.part('beam', [2.2, 2.55, 2.3], { pump: 1 }, () => { k.box(3.3, 0.24, 0.17, P.team, 0.0, -0.12, 0, { b: 0.04 }); k.prism([[0, -0.75], [0.26, -0.68], [0.4, -0.2], [0.4, 0.2], [0.22, 0.5], [0, 0.42]], 0.26, P.yellow, { at: [1.62, 0, 0], b: 0.03 }); k.box(0.5, 0.42, 0.3, P.gun, -1.5, -0.2, 0, { b: 0.04 }); }); k.pipe([[4.18, 2.1, 2.3], [4.18, 0.2, 2.3]], 0.035, P.steel); k.cyl(0.18, 0.5, P.team, 4.18, 0.1, 2.3);
    tank(k, 1.15, 2.4, 2.1, -2.9, { y: 0.15 }); tank(k, 0.95, 1.9, 4.2, -1.2, { y: 0.15, p: P.paleM });
    k.pipe([[-1.1, 0.5, -1.4], [0.4, 0.5, -1.4], [0.4, 0.5, -2.7], [1.0, 0.5, -2.8]], 0.12, P.steel); k.pipe([[4.18, 0.5, 2.1], [4.18, 0.5, -0.3]], 0.1, P.steel); k.pipe([[3.2, 0.4, -2.6], [3.7, 0.4, -2.1]], 0.1, P.steel); if (k.hi) for (const [x, z] of [[0.4, -2.0], [4.18, 1.0]]) { k.cyl(0.17, 0.05, P.tail0, x, 0.78, z, { seg: 10 }); k.cyl(0.04, 0.25, P.steel, x, 0.55, z); }
    // flare stack
    k.pipe([[-4.5, 0.1, 3.3], [-4.5, 5.2, 3.3]], 0.1, P.steel); k.cyl(0.17, 0.4, P.burnt, -4.5, 5.1, 3.3); k.at([0, 0, 0], [0, 0, 0], () => k.fx('flare', 'plume', SHAPES.plume, [-4.5, 5.45, 3.3], [1.5, 0.26, 0.26], { rot: [0, 0, -Math.PI / 2], power: 0.8, hue: 0 })); for (let i = 0; i < 3; i++) k.bar([-4.5, 3.2, 3.3], [-4.5 + Math.cos(i * 2.09) * 1.3, 0.1, 3.3 + Math.sin(i * 2.09) * 1.3], 0.03, P.gun);
    for (let i = 0; i < 6; i++) k.cyl(0.2, 0.5, i % 3 ? P.rust : P.team, -1.6 + (i % 3) * 0.45, 0.13, 3.2 + (i > 2 ? 0.45 : 0), { seg: 10 }); lorry(k, 0.4, 0.13, 0.7, 24, P.yellow, 0.95); lampPost(k, 4.9, 4.2, 2, 0.1);
  },

  mine(k) { minePit(k, false); },
  uranium_mine(k) { minePit(k, true); },

  enrichment(k) {
    pad(k, 12.8, 10.8, P.conc, 0.3);
    // long cascade hall
    k.box(10.4, 3.1, 4.4, P.whiteP, -0.7, 0.3, -2.6, { b: 0.06 }); k.box(10.5, 0.5, 4.5, P.concDk, -0.7, 0.3, -2.6, { b: 0.04 }); k.box(10.48, 0.34, 4.48, P.team, -0.7, 2.85, -2.6, { b: 0.04 }); k.box(10.44, 0.42, 4.44, P.glass, -0.7, 2.2, -2.6, { b: 0.02 });
    if (k.hi) for (let i = 0; i < 12; i++) k.box(0.12, 2.0, 0.1, P.paleM, -5.6 + i * 0.89, 0.8, -0.37, { b: 0.02 });
    flatRoof(k, 10.4, 4.4, -0.7, 3.4, -2.6, { busy: 0 }); for (let i = 0; i < 5; i++) { k.box(1.35, 0.6, 1.5, P.paleM, -4.8 + i * 2.0, 3.45, -3.2, { b: 0.05 }); k.cyl(0.5, 0.1, P.dark, -4.8 + i * 2.0, 4.04, -3.2, { seg: 16 }); if (k.hi) k.cyl(0.2, 0.05, P.steel, -4.8 + i * 2.0, 4.13, -3.2, { seg: 10 }); k.pipe([[-4.8 + i * 2.0, 3.6, -2.45], [-4.8 + i * 2.0, 3.6, -1.6], [-4.8 + i * 2.0, 3.4, -1.2]], 0.12, P.steel); }
    hazardSign(k, -0.7, 1.55, -0.36, 1.5); door(k, 4.52, 0.3, -2.6, 1.5, 1.8, 0, P.hazard);
    // centrifuge cascade in the open bay
    k.box(8.6, 0.12, 3.6, P.concDk, -1.6, 0.28, 2.4, { flat: true }); for (let i = 0; i < 7; i++) for (let r = 0; r < 3; r++) { const x = -5.2 + i * 1.18, z = 1.2 + r * 1.15; k.cyl(0.29, 2.3, P.whiteS, x, 0.4, z, { seg: 14 }); k.cyl(0.33, 0.14, P.steel, x, 0.4, z, { seg: 12 }); k.cyl(0.3, 0.16, i === 3 ? P.uranium : P.team, x, 2.1, z, { seg: 14, flat: true }); k.lathe([[0.29, 0], [0.1, 0.16], [0.07, 0.4]], P.steel, x, 2.7, z, { seg: 10 }); }
    for (let r = 0; r < 3; r++) { const z = 1.2 + r * 1.15; k.pipe([[-5.6, 3.1, z], [2.4, 3.1, z]], 0.075, P.yellow); if (k.hi) k.pipe([[-5.6, 2.92, z + 0.16], [2.4, 2.92, z + 0.16]], 0.045, P.steel); } k.pipe([[-5.6, 3.1, 1.2], [-5.6, 3.1, 3.5]], 0.075, P.yellow); k.pipe([[2.4, 3.1, 3.5], [2.4, 3.1, -0.3]], 0.1, P.yellow);
    stack(k, 5.2, -3.4, 7.2, 0.42); 
    // UF6 cylinders on cradles
    for (let i = 0; i < 3; i++) { k.cyl(0.42, 1.7, P.supDk, 4.6, 0.86, 1.0 + i * 1.15, { axis: 'x', seg: 14, b: 0.12 }); k.cyl(0.43, 0.2, P.lineY, 4.6, 0.86, 1.0 + i * 1.15, { axis: 'x', seg: 14, flat: true }); for (const s of [-0.5, 0.5]) k.box(0.14, 0.5, 0.8, P.yellow, 4.6 + s, 0.3, 1.0 + i * 1.15, { b: 0.02 }); }
    k.spot('glow', [-1.6, 1.6, 2.4]); fence(k, [[-6.2, 5.2], [6.2, 5.2], [6.2, -5.2], [-6.2, -5.2], [-6.2, 5.2]], 0.9); lampPost(k, 3.0, 4.6); lampPost(k, -6.0, 0.3);
  },

  gas_rig(k) {
    k.meta.ground = false;
    // legs, bracing and platform
    for (const x of [-3.1, 3.1]) for (const z of [-3.1, 3.1]) { k.cyl(0.52, 6.6, P.steelP, x, -5, z, { seg: 14, r2: 0.44 }); k.cyl(0.62, 0.5, P.hazard, x, -0.05, z, { seg: 14, flat: true }); }
    for (const [a, b] of [[[-3.1, -3.1], [3.1, -3.1]], [[3.1, -3.1], [3.1, 3.1]], [[3.1, 3.1], [-3.1, 3.1]], [[-3.1, 3.1], [-3.1, -3.1]]]) { k.pipe([[a[0], -2.6, a[1]], [b[0], 1.2, b[1]]], 0.14, P.yellow); k.pipe([[b[0], -2.6, b[1]], [a[0], 1.2, a[1]]], 0.14, P.yellow); k.pipe([[a[0], 0.55, a[1]], [b[0], 0.55, b[1]]], 0.12, P.yellow); }
    k.box(8.6, 0.5, 8.6, P.steelP, 0, 1.3, 0, { b: 0.06 }); k.box(8.7, 0.14, 8.7, P.yellow, 0, 1.76, 0, { b: 0.03 }); k.box(8.4, 0.05, 8.4, P.deckG, 0, 1.87, 0, { flat: true }); const y = 1.9;
    if (k.hi) k.rail([[-4.25, y, -4.25], [4.25, y, -4.25], [4.25, y, 4.25], [-4.25, y, 4.25], [-4.25, y, -4.25]], 0.46, P.yellow, { t: 0.036, gap: 0.95 });
    // living quarters with helideck
    k.box(3.3, 1.2, 3.0, P.whiteP, -2.3, y, -2.4, { b: 0.05 }); k.box(3.1, 1.1, 2.8, P.whiteP, -2.3, y + 1.2, -2.4, { b: 0.05 }); k.box(3.36, 0.2, 3.06, P.team, -2.3, y + 1.08, -2.4, { b: 0.03 }); if (k.hi) for (let r = 0; r < 2; r++) for (let i = 0; i < 5; i++) { k.box(0.34, 0.28, 0.04, P.glass, -3.5 + i * 0.6, y + 0.5 + r * 1.15, -0.88 - r * 0.1, { flat: true }); k.box(0.04, 0.28, 0.34, P.glass, -0.64 - r * 0.1, y + 0.5 + r * 1.15, -3.5 + i * 0.55, { flat: true }); }
    k.cyl(2.05, 0.16, P.supDk, -2.5, y + 2.6, -2.7, { seg: 8, flat: true }); for (const a of [0, 1.57, 3.14, 4.71]) k.bar([-2.5 + Math.cos(a) * 1.7, y + 2.62, -2.7 + Math.sin(a) * 1.7], [-2.5 + Math.cos(a) * 0.9, y + 1.9, -2.7 + Math.sin(a) * 0.9], 0.07, P.steel); ringMark(k, 1.3, 0.14, P.lineY, -2.5, y + 2.775, -2.7); hMark(k, -2.5, y + 2.775, -2.7, 0.7);
    // derrick over the drill floor
    k.box(2.6, 0.9, 2.6, P.steelP, 1.9, y, 1.7, { b: 0.05 }); k.truss([1.9, y + 0.9, 1.7], [1.9, y + 7.2, 1.7], 1.7, 0.085, P.yellow, { w2: 0.55 }); k.box(0.86, 0.24, 0.86, P.team, 1.9, y + 7.2, 1.7, { b: 0.03 }); k.pipe([[1.9, y + 7.2, 1.7], [1.9, -4, 1.7]], 0.09, P.gun); k.light(1.9, y + 7.6, 1.7, P.red, 0.11);
    // process modules, tanks and pipes
    for (let i = 0; i < 3; i++) { k.cyl(0.42, 1.9, i === 1 ? P.team : P.paleM, 1.0 + i * 1.15, y, -2.9, { seg: 14 }); k.ball(0.42, P.paleM, 1.0 + i * 1.15, y + 1.88, -2.9, { half: true, s: [1, 0.5, 1] }); } k.pipe([[1.0, y + 1.3, -2.45], [1.0, y + 1.3, -1.8], [3.6, y + 1.3, -1.8], [3.6, y + 0.4, -1.8], [3.6, y + 0.4, 0.4]], 0.12, P.steel); k.pipe([[2.15, y + 0.7, -2.45], [2.15, y + 0.7, -1.5], [2.15, y + 0.7, 0.4]], 0.1, P.orange); k.box(1.3, 0.9, 1.0, P.sheetT, 3.3, y, -0.9, { b: 0.03 });
    // crane
    k.part('arm', [-3.4, y, 0.6], { sway: 0.8 }, () => { k.cyl(0.32, 1.5, P.yellow, 0, 0, 0); k.box(0.8, 0.62, 0.7, P.team, -0.05, 1.5, 0, { b: 0.05 }); k.truss([0.2, 1.9, 0], [3.4, 4.0, 0], 0.32, 0.05, P.yellow, { w2: 0.14 }); k.pipe([[3.35, 3.95, 0], [3.35, 1.6, 0]], 0.02, P.gun); k.box(0.14, 0.2, 0.14, P.gun, 3.35, 1.42, 0); k.pipe([[-0.3, 2.6, 0], [3.3, 4.05, 0]], 0.02, P.gun); });
    // flare boom
    k.truss([-3.6, y, 3.6], [-6.4, y + 3.2, 6.4], 0.45, 0.055, P.steel, { w2: 0.2 }); k.pipe([[-3.6, y + 0.2, 3.6], [-6.4, y + 3.4, 6.4]], 0.07, P.rust); k.fx('flare', 'plume', SHAPES.plume, [-6.5, y + 3.5, 6.5], [2.2, 0.42, 0.42], { rot: [0, 0, -Math.PI / 2], power: 1, hue: 0 });
    if (k.hi) { k.mir(() => k.loft([{ x: 2.6, y: 1.0, z: 4.6, w: 0.05, h: 0.05 }, { x: 2.9, y: 1.0, z: 4.6, w: 0.26, h: 0.24 }, { x: 3.9, y: 1.0, z: 4.6, w: 0.26, h: 0.24 }, { x: 4.2, y: 1.0, z: 4.6, w: 0.05, h: 0.05 }], P.orange, { seg: 8 })); k.ladder([4.36, 1.8, 0], [4.36, -0.8, 0], 0.4, P.yellow); }
    crates(k, 0.2, y, 2.9, 4);
  },

  house(k) {
    k.box(5.6, 0.95, 5.6, P.grass, 0, -0.85, 0, { b: 0.05 }); k.box(1.1, 0.05, 2.4, P.conc, 1.55, 0.09, 1.6, { flat: true }); k.box(0.6, 0.05, 1.5, P.conc, -0.3, 0.09, 2.0, { flat: true });
    k.box(3.3, 1.75, 2.3, P.plaster, -0.3, 0.05, -0.35, { b: 0.04 }); k.box(3.38, 0.24, 2.38, P.brick, -0.3, 0.05, -0.35, { b: 0.02 });
    const roof = (w, d, h, x, y, z, yaw = 0) => k.at([x, y, z], [0, yaw, 0], () => { k.prism([[-d / 2, 0], [d / 2, 0], [0, h]], w - 0.2, P.plaster, { r: [0, 90, 0], b: 0 }); const a = (Math.atan2(h, d / 2) * 180) / Math.PI, l = Math.hypot(h, d / 2) + 0.24; for (const s of [1, -1]) k.at([0, h / 2 - 0.05, (s * d) / 4 + s * 0.05], [s * a, 0, 0], () => k.box(w + 0.24, 0.11, l, P.roofTeam, 0, 0, 0, { b: 0.03 })); k.box(w + 0.26, 0.1, 0.16, P.teamDk, 0, h, 0, { b: 0.03 }); });
    roof(3.3, 2.3, 1.05, -0.3, 1.8, -0.35); k.box(1.5, 1.4, 1.7, P.plaster, 1.45, 0.05, 0.1, { b: 0.04 }); roof(1.7, 1.5, 0.7, 1.45, 1.45, 0.1, 90); k.box(1.05, 0.95, 0.05, P.whiteS, 1.5, 0.1, 0.96, { flat: true }); if (k.hi) for (let i = 1; i < 4; i++) k.box(1.0, 0.025, 0.06, P.concDk, 1.5, 0.1 + i * 0.24, 0.965, { flat: true });
    k.box(0.42, 1.5, 0.42, P.brick, -1.35, 1.9, -0.75, { b: 0.03 }); k.box(0.5, 0.1, 0.5, P.concDk, -1.35, 3.36, -0.75); k.spot('smoke', [[-1.35, 3.5, -0.75, 0.14]]);
    // porch, door, windows with frames and shutters
    k.box(0.52, 1.05, 0.05, P.wood, -0.3, 0.12, 0.82, { flat: true }); k.box(1.3, 0.1, 0.7, P.roofTeam, -0.3, 1.36, 1.12, { r: [9, 0, 0], b: 0.02 }); for (const s of [-0.55, 0.55]) k.cyl(0.045, 1.25, P.whiteS, -0.3 + s, 0.1, 1.38, { seg: 6 }); k.box(1.4, 0.1, 0.8, P.conc, -0.3, 0.06, 1.15);
    const win = (x, y, z, n) => { const nz = n === 'z'; k.box(nz ? 0.56 : 0.05, 0.56, nz ? 0.05 : 0.56, P.whiteS, x, y, z, { flat: true }); k.box(nz ? 0.46 : 0.07, 0.46, nz ? 0.07 : 0.46, P.glass, x, y + 0.05, z, { flat: true }); if (k.hi) { for (const s of [-0.38, 0.38]) k.box(nz ? 0.16 : 0.05, 0.56, nz ? 0.05 : 0.16, P.team, x + (nz ? s : 0), y, z + (nz ? 0 : s), { flat: true }); k.box(nz ? 0.46 : 0.08, 0.03, nz ? 0.08 : 0.46, P.whiteS, x, y + 0.27, z, { flat: true }); } };
    win(-1.35, 0.7, 0.82, 'z'); win(0.6, 0.7, 0.82, 'z'); win(-1.96, 0.7, -0.4, 'x'); win(-1.2, 0.7, -1.52, 'z'); win(0.4, 0.7, -1.52, 'z'); if (k.hi) k.cyl(0.2, 0.05, P.glass, 1.37, 2.1, -0.35, { axis: 'x', seg: 12, flat: true });
    // garden
    bush(k, -1.5, 2.45, 1.7, 0.26, 0.3, 0.05); bush(k, 2.55, -0.9, 0.26, 2.2, 0.3, 0.05); tree(k, -2.2, 1.6, 1.8, 0.05); tree(k, 2.2, -2.2, 1.9, 0.05); tree(k, -2.3, -2.2, 1.5, 0.05); car(k, 1.55, 0.13, 1.95, 90, P.team, 0.95); k.box(1.5, 0.05, 0.85, P.water, -0.3, 0.1, -2.15, { flat: true }); if (k.hi) { k.box(1.7, 0.05, 1.05, P.concLt, -0.3, 0.075, -2.15, { flat: true }); k.rail([[-2.7, 0.05, 2.7], [-0.75, 0.05, 2.7]], 0.36, P.whiteS, { t: 0.05, gap: 0.26 }); k.pipe([[-0.95, 2.4, -0.35], [-0.95, 3.5, -0.35]], 0.018, P.gun); k.box(0.4, 0.02, 0.02, P.gun, -0.95, 3.4, -0.35); }
  },

  complex(k) {
    pad(k, 12.4, 12.4, P.conc, 0.3);
    const tower = (x, z, h, w, d, p, seed) => {
      k.box(w + 0.5, 1.0, d + 0.5, P.concDk, x, 0.3, z, { b: 0.05 }); k.box(w + 0.54, 0.5, d + 0.54, P.glass, x, 0.55, z, { b: 0.02 }); k.box(w, h, d, p, x, 1.3, z, { b: 0.06 });
      // balconies up the long sides and a lift core
      const floors = Math.floor((h - 0.8) / 1.16); if (k.hi) for (let i = 0; i < floors; i++) [1, -1].forEach((s) => { k.box(w * 0.3, 0.07, 0.42, P.whiteS, x - w * 0.26, 1.95 + i * 1.16, z + s * (d / 2 + 0.2), { flat: true }); k.box(w * 0.3, 0.3, 0.035, i % 3 ? P.glassLt : P.team, x - w * 0.26, 2.0 + i * 1.16, z + s * (d / 2 + 0.4), { flat: true }); k.box(w * 0.3, 0.07, 0.42, P.whiteS, x + w * 0.24, 1.95 + i * 1.16, z + s * (d / 2 + 0.2), { flat: true }); k.box(w * 0.3, 0.3, 0.035, P.glassLt, x + w * 0.24, 2.0 + i * 1.16, z + s * (d / 2 + 0.4), { flat: true }); });
      k.box(0.5, h + 0.7, 0.9, P.concLt, x - w / 2 - 0.12, 1.0, z, { b: 0.04 }); k.box(w + 0.12, 0.42, d + 0.12, P.team, x, 1.3 + h - 0.5, z, { b: 0.04 }); flatRoof(k, w, d, x, 1.3 + h, z, { busy: 1, seed }); k.box(1.0, 0.75, 1.0, P.concLt, x - 0.4, 1.35 + h, z, { b: 0.04 }); if (k.hi) { k.cyl(0.36, 0.62, P.paleM, x + 0.8, 1.35 + h, z + 0.6, { seg: 12 }); k.antenna(x - 0.4, 2.1 + h, z, 1.3, P.steel); k.light(x - 0.4, 3.42 + h, z, P.red, 0.08); k.at([x + 0.7, 1.4 + h, z - 0.6], [0, 0, 24], () => k.box(0.9, 0.04, 0.8, P.solar, 0, 0.2, 0, { flat: true })); }
    };
    tower(-3.4, -3.3, 13.4, 3.3, 3.3, P.facadeW, 1); tower(3.3, -3.5, 9.4, 3.5, 3.0, P.facade, 2); tower(-3.5, 3.4, 7.4, 3.0, 3.5, P.facadeB, 3); tower(3.4, 3.3, 11.4, 3.2, 3.2, P.facadeW, 4);
    // courtyard with trees, pool and paths
    k.box(3.0, 0.07, 11.6, P.asphalt, 0, 0.28, 0, { flat: true }); k.box(2.4, 0.1, 2.4, P.grass, 0, 0.3, 0, { b: 0.03 }); k.cyl(0.75, 0.2, P.marble, 0, 0.34, 0, { seg: 18 }); k.cyl(0.64, 0.03, P.water, 0, 0.53, 0, { seg: 18, flat: true }); for (const [x, z] of [[-0.9, -0.9], [0.9, 0.9], [-0.9, 0.9], [0.9, -0.9]]) tree(k, x, z, 1.4, 0.36); for (const [x, z] of [[-5.6, 0], [5.6, 0], [5.7, 0.9], [-5.7, -0.8]]) tree(k, x, z, 1.7, 0.3); car(k, 0.7, 0.35, 3.0, 90, P.whiteS); car(k, -0.7, 0.35, 4.4, -90, P.tail0); car(k, 0.7, 0.35, -3.6, 90, P.team); lampPost(k, 1.6, 1.8, 2.2); lampPost(k, -1.6, -1.8, 2.2); if (k.hi) for (let i = 0; i < 5; i++) k.box(0.1, 0.01, 0.6, P.line, 0, 0.355, -5 + i * 0.95 + (i > 1 ? 5.4 : 0), { flat: true });
  },

  army_base(k) {
    pad(k, 13.6, 11.6, P.soilL, 0.24); k.box(3.4, 0.06, 11.4, P.asphalt, 2.6, 0.22, 0, { flat: true }); k.box(5.4, 0.06, 3.0, P.conc, -3.2, 0.22, 4.0, { flat: true });
    // barrack huts
    for (const z of [-3.6, -0.6]) { quonset(k, 6.0, 1.3, -3.0, 0.2, z, P.sheetG, 0, { band: 1.9, sy: 1.02 }); door(k, 0.02, 0.2, z, 0.7, 1.4); k.box(0.05, 0.4, 0.4, P.glass, 0.02, 1.15, z + 0.72, { flat: true }); k.box(0.05, 0.4, 0.4, P.glass, 0.02, 1.15, z - 0.72, { flat: true }); if (k.hi) for (let i = 0; i < 4; i++) k.at([-5 + i * 1.3, 0.2, z], [0, 0, 0], () => { k.cyl(0.12, 0.35, P.steel, 0, 1.28, 0); k.cyl(0.18, 0.06, P.steel, 0, 1.62, 0); }); }
    // command building with aerials
    k.box(2.6, 1.7, 2.2, P.conc, -4.7, 0.2, 3.7, { b: 0.06 }); k.box(2.64, 0.36, 2.24, P.glass, -4.7, 1.2, 3.7, { b: 0.02 }); k.box(2.7, 0.24, 2.3, P.team, -4.7, 1.72, 3.7, { b: 0.04 }); flatRoof(k, 2.6, 2.2, -4.7, 1.9, 3.7, { busy: 0 }); k.at([-4.4, 2.35, 3.5], [0, 30, 38], () => k.lathe([[0.05, 0], [0.4, 0.09], [0.62, 0.26]], P.paleM, 0, 0, 0, { axis: 'x', seg: 16, double: true })); k.cyl(0.07, 0.4, P.steel, -4.45, 1.95, 3.5); k.antenna(-5.6, 1.9, 4.4, 2.4, P.steel); k.antenna(-5.6, 1.9, 3.0, 2.0, P.steel);
    // walls, gate, corner towers
    const W = [[[-6.6, 5.6], [0.9, 5.6]], [[4.4, 5.6], [6.6, 5.6]], [[6.6, 5.6], [6.6, -5.6]], [[6.6, -5.6], [-6.6, -5.6]], [[-6.6, -5.6], [-6.6, 5.6]]];
    for (const [a, b] of W) { const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(len / 1.5)), yaw = (-Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI; k.at([(a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2], [0, yaw, 0], () => { if (k.hi) for (let i = 0; i < n; i++) k.prism([[-0.3, 0], [0.3, 0], [0.12, 0.35], [0.08, 1.3], [-0.08, 1.3], [-0.12, 0.35]], len / n - 0.05, P.conc, { at: [-len / 2 + (len / n) * (i + 0.5), 0.05, 0], r: [0, 90, 0], b: 0.02 }); else k.box(len, 1.3, 0.2, P.conc, 0, 0.05, 0); if (k.hi) k.pipe([[-len / 2, 1.5, 0], [len / 2, 1.5, 0]], 0.02, P.gun, { seg: 3 }); }); }
    for (const [x, z] of [[1.0, 5.6], [4.3, 5.6]]) { k.box(0.4, 1.9, 0.5, P.conc, x, 0.05, z, { b: 0.04 }); k.box(0.46, 0.2, 0.56, P.team, x, 1.8, z, { b: 0.03 }); } k.box(3.0, 0.1, 0.1, P.hazard, 2.65, 1.1, 5.6, { flat: true });
    const tower = (x, z) => { for (const a of [-1, 1]) for (const b of [-1, 1]) k.pipe([[x + a * 0.62, 0.1, z + b * 0.62], [x + a * 0.45, 3.4, z + b * 0.45]], 0.075, P.wood); if (k.hi) for (const s of [-1, 1]) { k.bar([x - 0.6, 0.5, z + s * 0.6], [x + 0.5, 2.9, z + s * 0.48], 0.05, P.wood); k.bar([x + s * 0.6, 0.5, z - 0.6], [x + s * 0.48, 2.9, z + 0.5], 0.05, P.wood); } k.box(1.5, 0.12, 1.5, P.wood, x, 3.35, z, { b: 0.02 }); for (const s of [-1, 1]) { k.box(1.5, 0.55, 0.07, P.sheetG, x, 3.45, z + s * 0.72, { flat: true }); k.box(0.07, 0.55, 1.5, P.sheetG, x + s * 0.72, 3.45, z, { flat: true }); for (const t of [-1, 1]) k.box(0.08, 1.3, 0.08, P.wood, x + s * 0.7, 3.45, z + t * 0.7, { flat: true }); } k.lathe([[1.15, 0], [0.1, 0.6], [0, 0.61]], P.roofTeam, x, 4.7, z, { seg: 4, a0: 0.785, crease: 10 }); k.box(0.24, 0.2, 0.24, P.lens, x + 0.82, 4.05, z, { b: 0.03 }); };
    tower(5.6, 4.4); tower(-5.7, -4.7);
    // vehicle park and supplies
    lorry(k, 5.2, 0.2, 0.6, 90); lorry(k, 5.2, 0.2, -1.4, 90); lorry(k, 5.2, 0.2, -3.6, 90); crates(k, 0.6, 0.2, -4.7, 5); crates(k, 0.5, 0.2, 2.4, 4); sandbags(k, [[0.8, 4.6], [0.8, 3.4], [-0.6, 3.4]], 0.2, 3); sandbags(k, [[4.5, 4.7], [4.5, 3.3]], 0.2, 2);
    k.prism([[-1.0, 0], [1.0, 0], [0, 0.95]], 2.0, P.tarp, { at: [-1.7, 0.2, 3.9], r: [0, 90, 0], b: 0.03 }); if (k.hi) for (let i = 0; i < 6; i++) k.box(0.1, 0.01, 0.8, P.line, 2.6, 0.285, -4.6 + i * 1.7, { flat: true });
    flagPole(k, 0.55, 1.6, 5.2, 0.2);
  },

  factory(k) {
    pad(k, 14.4, 11.6, P.conc, 0.3);
    // main hall with saw-tooth skylights
    k.box(10.6, 3.5, 7.4, P.sheetB, -1.1, 0.3, -1.3, { b: 0.06 }); k.box(10.7, 0.9, 7.5, P.brick, -1.1, 0.3, -1.3, { b: 0.04 }); k.box(10.68, 0.46, 7.48, P.team, -1.1, 3.05, -1.3, { b: 0.04 }); k.box(10.66, 0.5, 7.46, P.facade, -1.1, 2.2, -1.3, { b: 0.02 });
    for (let i = 0; i < 5; i++) { const x = -6.4 + i * 2.12; k.prism([[0, 0], [2.12, 0], [0, 1.35]], 7.3, P.sheetB, { at: [x, 3.78, -1.3], side: P.sheet, sideOf: (e) => (e === 2 ? P.glass : P.sheet), b: 0.03 }); k.box(0.1, 0.12, 7.4, P.steel, x + 0.02, 5.1, -1.3); if (k.hi) for (let j = 0; j < 8; j++) k.box(0.05, 1.2, 0.07, P.steel, x - 0.01, 3.86, -4.7 + j * 0.97, { flat: true }); }
    // big doors with a tank rolling out
    for (const z of [-2.9, 0.3]) { k.box(0.1, 2.5, 2.5, P.dark, 4.2, 0.3, z, { flat: true }); k.box(0.16, 0.7, 2.5, P.sheetT, 4.22, 2.1, z, { b: 0.02 }); k.box(0.14, 2.6, 0.16, P.hazard, 4.24, 0.3, z - 1.32, { flat: true }); k.box(0.14, 2.6, 0.16, P.hazard, 4.24, 0.3, z + 1.32, { flat: true }); k.box(2.2, 0.03, 2.4, P.asphalt, 5.3, 0.3, z, { flat: true }); }
    k.at([5.1, 0.32, 0.3], [0, 0, 0], () => { k.mir(() => k.track({ x0: -1.1, x1: 1.1, h: 0.5, z: 0.52, w: 0.3, r: 0.2, slope: 0.3, belt: P.belt })); k.prism([[-1.1, 0.3], [0.9, 0.28], [1.15, 0.46], [0.6, 0.66], [-1.1, 0.66]], 1.3, P.camo, { b: 0.03 }); k.slab([[0.6, 0.2], [0.3, 0.45], [-0.6, 0.45], [-0.6, -0.45], [0.3, -0.45], [0.6, -0.2]], 0.3, P.camo, 0.66, { top: [0.84, 0.8] }); k.pipe([[0.5, 0.8, 0], [1.75, 0.84, 0]], 0.05, P.camoDk); });
    stack(k, -5.8, 3.5, 7.6, 0.42); stack(k, -4.4, 3.5, 6.8, 0.38);
    // side building, silo, pipes, crane rail
    block(k, 4.2, 2.4, 2.2, P.facadeB, 0.2, 0.3, 3.9, { band: P.team, seed: 5, busy: 1 }); tank(k, 0.8, 2.8, 3.7, 4.1); tank(k, 0.8, 2.4, 5.5, 4.1, { p: P.paleM }); k.pipe([[3.7, 2.2, 3.3], [3.7, 2.2, 2.3], [2.6, 2.2, 2.3], [2.6, 2.2, 2.45]], 0.12, P.steel); k.pipe([[-4.4, 1.6, 3.1], [-4.4, 1.6, 2.4]], 0.24, P.steel); k.pipe([[-5.8, 1.6, 3.1], [-5.8, 1.6, 2.4]], 0.24, P.steel); k.pipe([[-3.0, 0.9, 2.55], [-3.0, 2.8, 2.55], [-2.1, 2.8, 2.55]], 0.1, P.orange);
    crates(k, 5.6, 0.3, -5.2, 5); lorry(k, 6.0, 0.3, 2.4, 160, P.team); if (k.hi) for (let i = 0; i < 4; i++) k.cyl(0.24, 0.9, P.rust, 5.0 + (i % 2) * 0.1, 0.55 + (i > 1 ? 0.44 : 0), -4.4 + i * 0.02 + (i % 2) * 0.5, { axis: 'x', seg: 10 }); lampPost(k, 6.8, -1.3, 2.4); lampPost(k, 6.8, 5.2, 2.4);
  },

  shipyard(k) {
    pad(k, 14.4, 11.6, P.conc, 0.6);
    // dry dock with a ship on the blocks
    k.box(12.2, 0.12, 4.0, P.concDk, 0.6, 0.56, -2.8, { flat: true }); k.box(12.2, 0.9, 0.34, P.conc, 0.6, 0.55, -0.7, { b: 0.04 }); k.box(12.2, 0.9, 0.34, P.conc, 0.6, 0.55, -4.9, { b: 0.04 }); k.box(12.3, 0.1, 0.38, P.hazard, 0.6, 1.42, -0.7, { flat: true }); k.box(12.3, 0.1, 0.38, P.hazard, 0.6, 1.42, -4.9, { flat: true });
    const st = [{ x: -4.2, w: 0.85, h: 0.6 }, { x: -1.5, w: 1.0, h: 0.72 }, { x: 2.0, w: 0.98, h: 0.74 }, { x: 4.4, w: 0.55, h: 0.8 }, { x: 5.8, w: 0.06, h: 0.86 }];
    k.loft(st.map((s) => ({ x: s.x, y: 1.75, z: -2.8, w: s.w, up: 0.06, dn: s.h, e: 3 })), P.hull, { seg: 14, pick: (i, u) => (u > 0.6 && u < 0.9 ? P.anti : i > 1 && u < 0.5 ? P.deck : i < 2 && u < 0.5 ? P.rust : null) });
    for (let i = 0; i < 6; i++) k.box(0.3, 0.45, 1.0, P.wood, -3.6 + i * 1.5, 0.62, -2.8, { b: 0.02 }); k.box(1.8, 0.8, 1.2, P.sup, 0.3, 1.78, -2.8, { b: 0.05 }); k.box(1.0, 0.55, 1.0, P.supDk, 0.2, 2.56, -2.8, { b: 0.05 }); if (k.hi) for (let i = 0; i < 6; i++) { const x = -4.0 + i * 0.5; k.pipe([[x, 1.8, -3.7], [x, 2.4, -3.72]], 0.03, P.rust); k.pipe([[x, 1.8, -1.9], [x, 2.4, -1.88]], 0.03, P.rust); }
    if (k.hi) for (const z of [-1.45, -4.15]) k.truss([-4.5, 2.2, z], [3.5, 2.2, z], 0.34, 0.035, P.yellow);
    // travelling gantry crane
    k.part('crane', [0, 0.6, -2.8], { slide: 3.2 }, () => { k.mir(() => { for (const x of [-0.9, 0.9]) k.truss([x, 0.3, 2.45], [x * 0.7, 6.6, 2.45], 0.34, 0.06, P.teamP); k.box(2.5, 0.35, 0.45, P.yellow, 0, 0, 2.45, { b: 0.04 }); if (k.hi) for (const x of [-0.9, 0.9]) k.cyl(0.15, 0.3, P.gun, x, 0.05, 2.45, { axis: 'z', seg: 10 }); }); k.truss([0, 6.9, -3.4], [0, 6.9, 3.4], 0.7, 0.07, P.teamP); k.box(0.8, 0.5, 0.9, P.yellow, 0, 6.2, 0.8, { b: 0.05 }); k.pipe([[0, 6.2, 0.8], [0, 3.6, 0.8]], 0.025, P.gun); k.box(0.9, 0.12, 0.9, P.steelP, 0, 3.45, 0.8, { b: 0.02 }); k.light(0, 7.4, 3.4, P.red, 0.1); k.box(0.9, 0.75, 0.8, P.glass, 0.1, 5.6, -2.0, { b: 0.05 }); });
    // assembly shed, office, stores
    k.box(5.4, 3.2, 3.9, P.sheetB, -3.9, 0.6, 2.9, { b: 0.05 }); k.prism([[-2.0, 0], [2.0, 0], [0, 0.85]], 5.5, P.sheetT, { at: [-3.9, 3.8, 2.9], r: [0, 90, 0], b: 0.04 }); k.box(0.08, 2.4, 2.4, P.dark, -1.17, 0.6, 2.9, { flat: true }); k.box(5.46, 0.4, 3.96, P.facade, -3.9, 2.8, 2.9, { b: 0.02 }); block(k, 2.6, 2.4, 2.2, P.facadeW, 1.2, 0.6, 3.8, { band: P.team, seed: 8 });
    const col = [P.sheetT, P.rust, P.sheetG]; for (let i = 0; i < 3; i++) for (let l = 0; l < 2 - (i % 2); l++) k.box(1.9, 0.72, 0.8, col[(i + l) % 3], 5.0, 0.6 + l * 0.74, 1.4 + i * 0.95, { b: 0.02 }); for (let i = 0; i < 4; i++) k.box(1.8, 0.07, 0.9, P.rust, 5.1, 0.6 + i * 0.08, 4.8, { r: [0, i * 5, 0], flat: true });
    if (k.hi) for (let i = 0; i < 5; i++) { k.cyl(0.13, 0.34, P.gun, -6.2 + i * 2.9, 0.6, -5.45); k.cyl(0.18, 0.08, P.gun, -6.2 + i * 2.9, 0.94, -5.45); } lampPost(k, 2.9, 0.4, 2.6, 0.6); lampPost(k, -6.8, 0.4, 2.6, 0.6);
  },

  airbase(k) {
    // runway with threshold bars, centre line and edge lights
    k.box(22.4, 0.9, 3.8, P.asphalt, 0, -0.76, -3.2, { b: 0.04 }); const y = 0.147; k.box(17.6, 0.88, 6.2, P.conc, 0.4, -0.76, 1.9, { b: 0.04 });
    const L = (x, z, w, d, p = P.line) => k.box(w, 0.012, d, p, x, y, z, { flat: true });
    for (let i = 0; i < 8; i++) L(-7.9 + i * 2.25, -3.2, 1.2, 0.13); for (const s of [1, -1]) { for (let i = 0; i < 6; i++) L(s * 10.3, -4.6 + i * 0.56, 1.1, 0.28); L(s * 8.9, -4.2, 0.8, 0.5); L(s * 8.9, -2.2, 0.8, 0.5); } L(0, -4.95, 22, 0.08); L(0, -1.45, 22, 0.08); L(-6.3, 0.2, 0.1, 3.0, P.lineY); L(5.8, 0.2, 0.1, 3.0, P.lineY); L(-0.2, 0.3, 12, 0.1, P.lineY);
    if (k.hi) { k.digits('09', 1.1, P.line, [-9.6 + 1.6, y + 0.02, -3.2 - 0.0], 'y', 1); for (let i = 0; i < 12; i++) for (const z of [-5.02, -1.38]) k.ball(0.07, P.lamp, -10.8 + i * 1.96, 0.17, z, { seg: 5 }); }
    // two arched hangars with open doors and a jet inside
    for (const x of [-5.0, -0.4]) { quonset(k, 4.2, 1.95, x, 0.1, 3.0, P.sheetG, 90, { sy: 0.98, end: P.sheetB, band: 1.2 }); k.prism(Array.from({ length: 13 }, (_, i) => [Math.cos((i / 12) * Math.PI) * 1.6, Math.sin((i / 12) * Math.PI) * 1.58]), 0.06, P.black, { at: [x, 0.12, 0.89], b: 0 }); k.at([x, 0.12, 0.85], [0, 0, 0], () => { for (const s of [1, -1]) k.box(0.7, 1.35, 0.08, P.sheet, s * 1.62, 0, -0.05, { b: 0.02 }); }); k.box(1.4, 0.3, 0.05, P.team, x, 1.72, 0.84, { flat: true }); }
    parked(k, -5.0, 0.14, 0.4, -90, 0.42); parked(k, 2.7, 0.14, 1.1, -120, 0.42); parked(k, 4.4, 0.14, 1.1, -120, 0.42);
    // control tower
    k.box(2.4, 1.3, 2.2, P.facadeW, 7.4, 0.1, 3.4, { b: 0.05 }); flatRoof(k, 2.4, 2.2, 7.4, 1.4, 3.4, { busy: 0 }); k.lathe([[0.72, 0], [0.56, 1.2], [0.56, 3.6], [1.0, 4.3]], P.concLt, 7.4, 1.2, 3.4, { seg: 16, crease: 30 }); k.lathe([[0.98, 0], [1.24, 0.82]], P.glass, 7.4, 5.55, 3.4, { seg: 10, crease: 10 }); if (k.hi) for (let i = 0; i < 10; i++) { const a = (i / 10) * 6.283; k.pipe([[7.4 + Math.cos(a) * 1.0, 5.55, 3.4 - Math.sin(a) * 1.0], [7.4 + Math.cos(a) * 1.26, 6.38, 3.4 - Math.sin(a) * 1.26]], 0.035, P.whiteS); } k.cyl(1.02, 0.16, P.whiteS, 7.4, 5.42, 3.4, { seg: 16 }); k.cyl(1.36, 0.2, P.team, 7.4, 6.36, 3.4, { seg: 16 }); k.cyl(0.9, 0.14, P.whiteS, 7.4, 6.55, 3.4, { seg: 14 }); k.antenna(7.0, 6.6, 3.0, 1.2, P.steel); k.light(7.0, 7.85, 3.0, P.red, 0.09); k.part('radar', [7.6, 6.75, 3.6], { spin: 1.6 }, () => { k.cyl(0.07, 0.3, P.steel, 0, 0, 0); k.box(0.1, 0.4, 1.3, P.orange, 0.05, 0.26, 0, { b: 0.02, r: [0, 0, 10] }); });
    tank(k, 0.75, 1.1, 5.2, 4.1, { y: 0.1 }); tank(k, 0.75, 1.1, 3.4, 4.1, { y: 0.1 }); lorry(k, 1.6, 0.13, 3.8, 90, P.yellow, 0.85); k.pipe([[9.8, 0.1, 0.5], [9.8, 2.3, 0.5]], 0.04, P.steel); k.at([9.8, 2.2, 0.5], [0, 30, -6], () => k.lathe([[0.2, 0], [0.12, 0.9]], P.orange, 0, 0, 0, { axis: 'x', seg: 8, double: true })); k.spot('deck', [0, 0.15, -3.2]);
  },

  radar(k) {
    pad(k, 7.2, 7.2, P.conc, 0.3); block(k, 3.2, 1.7, 2.6, P.conc, -1.2, 0.3, -1.6, { band: P.team, seed: 4 }); door(k, 0.42, 0.3, -1.6, 0.6, 1.2); k.box(1.4, 0.95, 0.9, P.sheetG, 2.2, 0.3, -2.4, { b: 0.04 }); k.cyl(0.07, 0.6, P.burnt, 2.6, 1.25, -2.4); 
    // tapering tower
    k.truss([0.6, 0.3, 0.9], [0.6, 5.6, 0.9], 2.1, 0.09, P.steel, { w2: 1.25 }); k.box(2.3, 0.18, 2.3, P.steelP, 0.6, 5.6, 0.9, { b: 0.03 }); k.box(2.36, 0.2, 2.36, P.team, 0.6, 5.42, 0.9, { b: 0.03 }); if (k.hi) k.rail([[-0.5, 5.78, -0.2], [1.7, 5.78, -0.2], [1.7, 5.78, 2.0], [-0.5, 5.78, 2.0], [-0.5, 5.78, -0.2]], 0.4, P.yellow); k.ladder([1.75, 0.3, 0.9], [1.3, 5.6, 0.9], 0.3, P.yellow);
    k.cyl(0.42, 0.55, P.supDk, 0.6, 5.78, 0.9, { seg: 14 });
    // big curved antenna with ribs and feed horn
    k.part('spin', [0.6, 6.35, 0.9], { spin: 0.9 }, () => {
      k.box(0.8, 0.5, 0.9, P.supDk, -0.1, 0, 0, { b: 0.06 }); const T = [], n = k.hi ? 16 : 8, m = k.hi ? 5 : 2; const pt = (i, j) => { const u = (i / n) * 2 - 1, v = (j / m) * 2 - 1; return [0.9 - (1 - u * u) * 0.75 - (1 - v * v) * 0.2, 1.45 + v * 1.05 * (1 - 0.18 * u * u), u * 2.9]; }; for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) k._quad(T, pt(i, j), pt(i, j + 1), pt(i + 1, j + 1), pt(i + 1, j)); k._emit(T, P.paleM, 50); const B = []; for (let t = 0; t < T.length; t += 9) B.push(T[t], T[t + 1], T[t + 2], T[t + 6], T[t + 7], T[t + 8], T[t + 3], T[t + 4], T[t + 5]); k.at([-0.03, 0, 0], [0, 0, 0], () => k._emit(B, P.supDk, 50));
      if (k.hi) { for (let i = 1; i < n; i += 2) k.pipe([pt(i, 0), pt(i, 2), pt(i, m)].map(([x, y, z]) => [x - 0.14, y, z]), 0.03, P.steel, { seg: 4 }); k.pipe([0, 4, 8, 12, 16].map((i) => pt(i, 0)), 0.045, P.team, { seg: 5 }); k.pipe([0, 4, 8, 12, 16].map((i) => pt(i, m)), 0.045, P.team, { seg: 5 }); }
      for (const s of [1, -1]) k.pipe([[-0.2, 0.4, s * 0.3], [-0.05, 1.3, s * 0.9]], 0.06, P.steel); k.pipe([[0.1, 0.3, 0], [1.9, 0.85, 0]], 0.055, P.steel); k.box(0.3, 0.3, 0.5, P.gun, 1.9, 0.8, 0, { b: 0.04 }); k.box(2.2, 0.16, 0.16, P.supDk, 0.0, 2.72, 0); });
    k.at([-2.4, 0.3, 1.9], [0, 0, 0], () => { k.cyl(0.6, 0.3, P.conc, 0, 0, 0, { seg: 16 }); k.ball(0.82, P.whiteS, 0, 0.75, 0, { seg: 16 }); if (k.hi) for (let i = 0; i < 6; i++) k.at([0, 0.75, 0], [0, i * 30, 0], () => k.lathe([[0.826, -0.012], [0.826, 0.012]], P.supDk, 0, 0, 0, { axis: 'z', seg: 20 })); }); fence(k, [[-3.5, 3.5], [3.5, 3.5], [3.5, -3.5], [-3.5, -3.5], [-3.5, 3.5]], 0.8); lampPost(k, 3.1, 2.9); k.light(0.6, 5.0, 2.1, P.red, 0.08);
  },

  camo_tower(k) {
    k.cyl(2.45, 1.2, P.conc, 0, -0.85, 0, { seg: 16 }); k.cyl(2.1, 0.06, P.steelP, 0, 0.34, 0, { seg: 16, flat: true });
    k.truss([0, 0.35, 0], [0, 9.0, 0], 1.7, 0.09, P.supDk, { w2: 0.5, sides: 3 }); for (const [y, r] of [[2.7, 0.95], [5.1, 0.75], [7.3, 0.56]]) { k.lathe([[r, 0], [r, 0.13]], P.team, 0, y, 0, { seg: 12, double: true }); k.cyl(r * 0.98, 0.05, P.steelP, 0, y + 0.04, 0, { seg: 12, flat: true }); } k.cyl(0.13, 8.8, P.steel, 0, 0.3, 0, { seg: 8 });
    if (k.hi) { for (let i = 0; i < 3; i++) { const a = i * 2.094 + 0.5; k.pipe([[Math.cos(a) * 0.12, 0.4, Math.sin(a) * 0.12], [Math.cos(a) * 0.14, 8.9, Math.sin(a) * 0.14]], 0.04, i ? P.gun : P.glow); } for (let i = 0; i < 3; i++) { const a = i * 2.094; k.bar([Math.cos(a) * 0.4, 8.2, Math.sin(a) * 0.4], [Math.cos(a) * 2.3, 0.3, Math.sin(a) * 2.3], 0.028, P.gun); } }
    k.lathe([[0.42, 0], [0.62, 0.2], [0.62, 0.5], [0.3, 0.75]], P.teamP, 0, 8.95, 0, { seg: 14 });
    // field emitter: glowing core inside turning petals and rings
    k.part('spin', [0, 10.35, 0], { spin: 1.5 }, () => { k.ball(0.42, P.glow, 0, 0, 0, { seg: 14 }); const R = 1.28, n = k.hi ? 28 : 12; const ring = []; for (let i = 0; i <= n; i++) { const a = (i / n) * 6.2832; ring.push([Math.cos(a) * R, 0, Math.sin(a) * R]); } k.pipe(ring, 0.085, P.supDk, { seg: 6, caps: false }); k.pipe(ring.map(([x, y, z]) => [x * 0.93, 0.1, z * 0.93]), 0.035, P.glow, { seg: 5, caps: false }); for (let i = 0; i < 6; i++) k.at([0, 0, 0], [0, i * 60, 0], () => { k.prism([[0.62, -0.55], [1.02, -0.38], [1.1, 0.2], [0.86, 0.7], [0.66, 0.2]], 0.07, i % 2 ? P.whiteP : P.teamP, { b: 0.02 }); k.box(0.7, 0.05, 0.07, P.steel, 0.7, -0.02, 0, { flat: true }); }); });
    k.lathe([[0.5, 0], [0.7, 0.12], [0.5, 0.2]], P.glow, 0, 9.55, 0, { seg: 14 });
    // backup generator with exhaust and cables
    k.box(1.5, 0.95, 0.95, P.sheetG, 1.35, 0.36, 1.15, { b: 0.05 }); k.box(1.54, 0.16, 0.99, P.team, 1.35, 1.1, 1.15, { b: 0.03 }); k.box(0.03, 0.55, 0.7, P.grille, 2.11, 0.5, 1.15, { flat: true }); k.pipe([[1.0, 1.25, 1.2], [1.0, 1.75, 1.2], [0.9, 1.85, 1.2]], 0.06, P.burnt); k.cyl(0.2, 0.7, P.orange, -1.3, 0.36, 1.2); k.pipe([[1.0, 0.45, 0.7], [0.6, 0.42, 0.4], [0.2, 0.45, 0.15]], 0.05, P.black); k.spot('generator', [1.0, 1.9, 1.2]);
  },

  sam_site(k) {
    pad(k, 7.4, 7.4, P.soilL, 0.18); k.cyl(2.3, 0.12, P.conc, 0.4, 0.14, 0, { seg: 24 });
    const bags = []; for (let i = 0; i <= 9; i++) { const a = 0.7 + (i / 9) * 4.9; bags.push([0.4 + Math.cos(a) * 3.0, Math.sin(a) * 3.0]); } sandbags(k, bags, 0.16, 3);
    // turning launcher with four missile canisters
    for (let i = 0; i < 4; i++) { const a = i * 1.571 + 0.785; k.box(1.7, 0.16, 0.24, P.camoDk, 0.4 + Math.cos(a) * 1.0, 0.26, Math.sin(a) * 1.0, { r: [0, -i * 90 - 45, 0] }); k.cyl(0.2, 0.1, P.steel, 0.4 + Math.cos(a) * 1.8, 0.24, Math.sin(a) * 1.8, { seg: 10 }); }
    k.part('turret', [0.4, 0.34, 0], {}, () => { k.cyl(0.78, 0.3, P.gun, 0, 0, 0, { seg: 18 }); k.box(1.7, 0.4, 1.3, P.camo, -0.1, 0.26, 0, { b: 0.05 }); k.mir(() => k.prism([[-0.7, 0], [0.3, 0], [-0.1, 0.72], [-0.55, 0.72]], 0.14, P.camoDk, { at: [0, 0.6, 0.72] })); k.box(0.5, 0.45, 0.4, P.camoDk, 0.55, 0.62, 0.36, { b: 0.04 });
      k.part('gun', [-0.36, 1.22, 0], { rest: 0.72, el: 0.72, elMax: 1.2 }, () => { const m = []; for (const y of [0, 0.72]) for (const z of [-0.38, 0.38]) { k.box(3.5, 0.62, 0.66, P.camo, 1.15, y - 0.3, z, { b: 0.05 }); if (k.hi) for (const x of [-0.3, 0.9, 2.1]) k.box(0.1, 0.67, 0.71, P.camoDk, x, y - 0.325, z, { b: 0.02 }); k.box(0.06, 0.52, 0.56, P.tail0, 2.91, y - 0.26, z, { b: 0.02 }); k.box(0.7, 0.03, 0.67, P.team, 1.5, y + 0.315, z, { flat: true }); m.push(['gun', 3.1, y, z]); } k.mir(() => { k.box(0.7, 0.4, 0.03, P.team, 1.5, 0.55, 0.725, { flat: true }); k.box(0.7, 0.4, 0.03, P.team, 1.5, -0.2, 0.725, { flat: true }); k.pipe([[0.7, -0.4, 0.5], [0.3, -0.95, 0.5]], 0.07, P.steel); }); k.box(0.2, 1.35, 1.5, P.camoDk, -0.55, -0.3, 0, { b: 0.04 }); k.muzzle('sam', m); }); });
    // engagement radar on a trailer
    k.at([-2.3, 0.16, 2.2], [0, 40, 0], () => { k.box(1.8, 0.24, 1.0, P.camoDk, 0, 0.3, 0, { b: 0.04 }); k.mir(() => { for (const x of [-0.5, 0.4]) k.wheel(0.26, 0.2, x, 0.26, 0.5, P.tyre, P.camoDk, { bolts: 4 }); }); k.box(0.7, 0.7, 0.8, P.camo, -0.5, 0.54, 0, { b: 0.05 }); k.part('radar', [-2.0, 0.9, 1.98], { spin: 1.3 }, () => { k.cyl(0.1, 0.5, P.gun, 0, -0.1, 0); k.at([0.06, 0.95, 0], [0, 0, 12], () => { k.box(0.16, 1.2, 1.35, P.paleM, 0, -0.55, 0, { b: 0.04 }); k.box(0.17, 0.12, 1.37, P.team, 0, 0.5, 0, { flat: true }); if (k.hi) for (let i = 0; i < 5; i++) k.box(0.02, 1.0, 0.03, P.supDk, 0.085, -0.5, -0.45 + i * 0.225, { flat: true }); }); }); });
    // command cabin, reload pallets
    k.at([-2.2, 0.16, -2.2], [0, -30, 0], () => { k.box(1.9, 1.0, 1.0, P.camo, 0, 0.3, 0, { b: 0.05 }); k.box(1.94, 0.16, 1.04, P.team, 0, 1.1, 0, { b: 0.02 }); k.box(0.04, 0.7, 0.4, P.dark, 0.96, 0.36, 0, { flat: true }); k.antenna(-0.7, 1.3, 0.3, 1.8, P.gun); k.antenna(-0.7, 1.3, -0.3, 1.8, P.gun); for (const x of [-0.6, 0.6]) k.box(0.2, 0.3, 1.05, P.dark, x, 0, 0); }); for (let i = 0; i < 2; i++) k.cyl(0.18, 2.2, P.whiteP, 2.7, 0.42 + 0.0, -2.4 + i * 0.45, { axis: 'x', seg: 10 }); k.box(1.6, 0.14, 1.0, P.crate, 2.7, 0.16, -2.2); crates(k, 2.6, 0.17, 2.4, 3);
  },

  abm_site(k) {
    pad(k, 9.6, 8.6, P.conc, 0.3);
    // truncated pyramid with big phased-array faces
    k.slab([[0.5, 2.7], [-4.3, 2.7], [-4.3, -2.7], [0.5, -2.7]], 4.9, P.concLt, 0.3, { top: [0.56, 0.6], shift: [-0.25, 0], b: 0.08 }); k.slab([[-0.62, 1.5], [-3.6, 1.5], [-3.6, -1.5], [-0.62, -1.5]], 0.34, P.team, 5.15, { b: 0.05, top: [0.96, 0.96] });
    const face = (at, r) => k.at(at, r, () => { k.cyl(1.42, 0.12, P.paleM, 0, 0, 0, { axis: 'z', seg: 32 }); k.cyl(1.28, 0.05, P.array, 0, 0, 0.08, { axis: 'z', seg: 32, flat: true }); if (k.hi) for (let i = 0; i < 12; i++) k.box(0.1, 0.1, 0.05, P.gun, Math.cos(i * 0.5236) * 1.35, Math.sin(i * 0.5236) * 1.35, 0.06, { mid: true, flat: true }); });
    k.at([-0.62, 2.55, 0], [0, 0, 13.5], () => face([0, 0, 0], [0, 90, 0])); k.meta.spots.array = [0, 2.6, 0];
    for (const s of [1, -1]) k.at([-2.05, 2.55, s * 2.22], [s * -12.4, 0, 0], () => k.at([0, 0, 0], [0, s > 0 ? 0 : 180, 0], () => { k.cyl(1.32, 0.12, P.paleM, 0, 0, 0, { axis: 'z', seg: 32 }); k.cyl(1.18, 0.05, P.array, 0, 0, 0.08, { axis: 'z', seg: 32, flat: true }); }));
    // interceptors standing in cradles
    const m = []; for (let i = 0; i < 3; i++) { const z = -2.5 + i * 2.5; k.cyl(0.72, 0.24, P.concDk, 3.0, 0.28, z, { seg: 18 }); k.cyl(0.66, 0.05, P.hazard, 3.0, 0.5, z, { seg: 18, flat: true }); k.truss([2.35, 0.5, z], [2.35, 5.0, z], 0.4, 0.045, P.yellow); for (const y of [1.6, 3.6]) k.box(0.5, 0.12, 0.74, P.yellow, 2.62, y, z, { b: 0.02 });
      k.lathe([[0.18, 0], [0.25, 0.2], [0.33, 0.28], [0.33, 2.7], [0.27, 2.85], [0.27, 4.1], [0.22, 4.5], [0.1, 5.1], [0, 5.3]], P.whiteS, 3.0, 0.55, z, { seg: 18, crease: 34, pick: (r) => (r === 0 ? P.burnt : r === 3 ? P.dark : r >= 5 ? P.team : null) }); k.cyl(0.338, 0.2, P.team, 3.0, 1.9, z, { seg: 18, flat: true }); for (let f = 0; f < 4; f++) k.at([3.0, 0.95, z], [0, f * 90 + 45, 0], () => k.prism([[0.3, -0.1], [0.72, -0.25], [0.72, 0.15], [0.3, 0.75]], 0.05, P.dark, { b: 0.01 })); m.push(['body', 3.0, 1.2, z]); }
    k.muzzle('abm', m); k.box(1.4, 1.2, 1.4, P.conc, -3.8, 0.3, -3.4, { b: 0.05 }); k.box(1.46, 0.14, 1.46, P.team, -3.8, 1.42, -3.4, { b: 0.03 }); k.pipe([[2.35, 0.42, -2.5], [2.0, 0.42, -2.5], [2.0, 0.42, 2.5], [2.35, 0.42, 2.5]], 0.07, P.steel); k.pipe([[2.0, 0.42, 0], [0.4, 0.42, 0]], 0.09, P.steel); lampPost(k, 4.4, 1.2, 2.4); lampPost(k, 4.4, -1.2, 2.4); fence(k, [[-4.7, 4.2], [4.7, 4.2], [4.7, -4.2], [-4.7, -4.2], [-4.7, 4.2]], 0.9); if (k.hi) k.light(-2.1, 5.6, 0, P.red, 0.11); door(k, -4.05, 0.3, 1.7, 0.8, 1.3, 180);
  },

  missile_base(k) {
    // grassed bunker with a silo that opens for launch
    k.lathe([[6.3, -0.7], [5.9, 0.12], [4.6, 1.15], [3.2, 1.65], [0, 1.82]], P.camoG, 0, 0, 0, { seg: 26, crease: 60 });
    k.cyl(2.0, 0.75, P.conc, 2.2, 1.0, 0, { seg: 28 }); k.lathe([[1.55, 0], [1.75, 0], [1.75, 0.06], [1.55, 0.06]], P.hazard, 2.2, 1.74, 0, { seg: 28 }); k.cyl(1.35, 0.05, P.black, 2.2, 1.73, 0, { seg: 24, flat: true });
    k.part('missile', [2.2, -3.2, 0], { hideRest: true, noOcc: true }, () => { k.lathe([[0.4, 0], [0.55, 0.3], [0.55, 2.9], [0.42, 3.4], [0.12, 4.3], [0, 4.4]], P.whiteS, 0, 0, 0, { seg: 16, pick: (i) => (i >= 2 ? P.team : null) }); });
    for (const s of [1, -1]) k.part(s > 0 ? 'doorA' : 'doorB', [2.2, 1.8, s * 1.45], { silo: s }, () => { const n = k.hi ? 14 : 7, pts = []; for (let i = 0; i <= n; i++) { const a = (i / n) * Math.PI; pts.push([Math.cos(a) * 1.5, s * (Math.sin(a) * -1.5 + 1.5) - s * 1.45]); } const foot = pts.map(([x, z]) => [x, s > 0 ? -1.45 + (Math.sin(Math.acos(Math.max(-1, Math.min(1, x / 1.5)))) * 1.5) : 1.45 - (Math.sin(Math.acos(Math.max(-1, Math.min(1, x / 1.5)))) * 1.5)]); k.slab(foot, 0.3, P.steelP, 0, { b: 0.05, under: true }); k.box(2.3, 0.03, 0.2, P.team, 0, 0.3, -s * 0.9, { flat: true }); k.box(0.5, 0.14, 0.3, P.yellow, 0, 0.28, -s * 0.2, { b: 0.03 }); if (k.hi) for (const x of [-0.7, 0.7]) k.box(0.18, 0.12, 0.5, P.gun, x, 0.28, -s * 0.15, { b: 0.03 }); });
    // entrance tunnel with blast door
    k.prism([[-1.5, 0], [1.5, 0], [1.3, 1.7], [-1.3, 1.7]], 2.6, P.conc, { at: [-4.4, 0, 0], r: [0, 90, 0], b: 0.06 }); k.box(0.1, 1.3, 1.7, P.hazard, -5.72, 0.02, 0, { flat: true }); k.box(0.14, 1.18, 1.5, P.steelP, -5.74, 0.02, 0, { b: 0.03 }); k.box(0.2, 0.2, 2.5, P.team, -5.68, 1.4, 0, { b: 0.03 }); for (const s of [1, -1]) k.prism([[0, 0], [1.4, 0], [1.4, 1.3], [0.1, 0.3]], 0.24, P.conc, { at: [-7.0, 0, s * 1.5], b: 0.03 });
    // vents, periscope mast, dish, netting over a truck
    for (const [x, z] of [[-1.6, 2.4], [-0.4, 2.9], [-1.4, -2.6]]) { k.cyl(0.3, 0.6, P.steel, x, 1.0, z, { seg: 12 }); k.lathe([[0.42, 0], [0.42, 0.12], [0.1, 0.34], [0, 0.35]], P.camoDk, x, 1.6, z, { seg: 12 }); } k.pipe([[-1.2, 1.6, 0.2], [-1.2, 4.6, 0.2]], [0.07, 0.03], P.steel); if (k.hi) { for (const y of [3.0, 3.6, 4.1]) k.box(0.9, 0.03, 0.03, P.steel, -1.2, y, 0.2); k.light(-1.2, 4.65, 0.2, P.red, 0.08); } k.at([-2.4, 2.0, -0.9], [0, 200, 40], () => k.lathe([[0.05, 0], [0.42, 0.1], [0.66, 0.28]], P.camoLt, 0, 0, 0, { axis: 'x', seg: 16, double: true })); k.cyl(0.08, 0.5, P.steel, -2.4, 1.55, -0.9);
    for (const [x, z, h] of [[-3.4, 3.4, 1.7], [0.6, 4.2, 1.5], [-3.6, -3.4, 1.8], [1.2, -4.2, 1.6], [4.6, 2.8, 1.5], [4.9, -2.5, 1.4], [-0.2, -4.6, 1.3]]) tree(k, x, z, h, 0.45); k.muzzle('ballistic', [['body', 2.2, 2.2, 0]]); k.spot('silo', [2.2, 1.8, 0]);
  },

  hospital(k) {
    pad(k, 10.8, 9.8, P.conc, 0.3);
    block(k, 6.8, 5.2, 3.6, P.facadeW, -1.2, 0.3, -2.0, { band: P.team, seed: 6, busy: 0 }); block(k, 3.6, 3.0, 5.2, P.facadeW, 2.9, 0.3, 0.6, { band: P.team, seed: 7, busy: 1 }); k.box(3.2, 5.6, 0.3, P.glassLt, -1.2, 0.35, -0.12, { b: 0.03 }); if (k.hi) for (let i = 0; i <= 4; i++) { k.box(0.06, 5.5, 0.08, P.whiteS, -2.75 + i * 0.775, 0.35, 0.05, { flat: true }); k.box(3.2, 0.06, 0.08, P.whiteS, -1.2, 1.2 + i * 1.0, 0.05, { flat: true }); }
    // crosses
    const cross = (x, y, z, s, n) => { if (n === 'z') { k.box(s, s * 0.32, 0.09, P.medicG, x, y, z, { mid: true, flat: true }); k.box(s * 0.32, s, 0.1, P.medicG, x, y, z, { mid: true, flat: true }); } else { k.box(0.09, s * 0.32, s, P.medicG, x, y, z, { mid: true, flat: true }); k.box(0.1, s, s * 0.32, P.medicG, x, y, z, { mid: true, flat: true }); } }; k.box(1.9, 1.9, 0.12, P.whiteS, -3.9, 4.0, -0.18, { mid: true, b: 0.05 }); cross(-3.9, 4.0, -0.1, 1.35, 'z'); k.box(0.12, 1.5, 1.5, P.whiteS, 4.74, 2.3, 0.6, { mid: true, b: 0.05 }); cross(4.82, 2.3, 0.6, 1.05, 'x');
    // roof helipad
    k.cyl(1.55, 0.18, P.supDk, -2.4, 5.62, -2.0, { seg: 24 }); ringMark(k, 1.35, 0.12, P.line, -2.4, 5.815, -2.0); hMark(k, -2.4, 5.815, -2.0, 0.85); if (k.hi) for (let i = 0; i < 8; i++) k.light(-2.4 + Math.cos(i * 0.785) * 1.52, 5.84, -2.0 + Math.sin(i * 0.785) * 1.52, P.green, 0.06); k.box(1.2, 0.8, 1.1, P.concLt, 1.2, 5.5, -2.1, { b: 0.04 }); k.box(0.7, 0.5, 0.6, P.paleM, -0.1, 5.5, -3.0, { b: 0.04 });
    // emergency entrance with canopy and ambulances
    k.box(3.4, 0.16, 1.9, P.team, -1.2, 2.0, 0.95, { b: 0.04 }); for (const x of [-2.7, 0.3]) k.cyl(0.08, 1.7, P.whiteS, x, 0.3, 1.7, { seg: 8 }); door(k, -1.2, 0.3, 0.06, 1.5, 1.4, -90, P.glass); const amb = (x, z, yaw) => k.at([x, 0.3, z], [0, yaw, 0], () => { k.box(1.0, 0.62, 0.6, P.whiteS, -0.18, 0.16, 0, { b: 0.05 }); k.box(0.46, 0.44, 0.58, P.whiteS, 0.5, 0.16, 0, { b: 0.05, top: [0.7, 0.94], shift: [-0.06, 0] }); k.box(1.02, 0.1, 0.62, P.medicG, -0.18, 0.36, 0, { flat: true }); k.box(0.24, 0.16, 0.54, P.glass, 0.6, 0.38, 0, { r: [0, 0, 30], flat: true }); k.box(0.14, 0.09, 0.4, P.red, 0.18, 0.78, 0, { b: 0.02 }); k.mir(() => { for (const q of [-0.42, 0.48]) k.cyl(0.14, 0.1, P.tyre, q, 0.14, 0.27, { axis: 'z', seg: 10 }); }); }); amb(-1.0, 1.3, 0); amb(-2.9, 3.4, 90); amb(-1.7, 3.4, 90);
    k.box(6.0, 0.05, 2.0, P.asphalt, -1.9, 0.29, 3.5, { flat: true }); if (k.hi) for (let i = 0; i < 6; i++) k.box(0.05, 0.01, 1.5, P.line, -4.6 + i * 1.18, 0.345, 3.5, { flat: true }); car(k, -4.1, 0.34, 3.4, 90, P.team); k.box(2.2, 0.08, 1.4, P.grass, 3.4, 0.28, 4.0, { flat: true }); tree(k, 2.8, 4.0, 1.6, 0.3); tree(k, 4.0, 4.0, 1.4, 0.3); tree(k, 4.7, -2.9, 1.7, 0.3); tree(k, 3.4, -3.3, 1.5, 0.3); lampPost(k, 1.2, 2.9, 2);
  },

  university(k) {
    pad(k, 10.8, 9.4, P.grass, 0.24); k.box(2.0, 0.05, 4.0, P.concLt, 0, 0.23, 2.7, { flat: true }); k.box(9.4, 0.05, 1.0, P.concLt, 0, 0.23, 2.2, { flat: true });
    for (let i = 0; i < 3; i++) k.box(8.8 - i * 0.3, 0.16, 5.4 - i * 0.3, P.marble, 0, 0.24 + i * 0.15, -1.5, { b: 0.02 });
    k.box(8.0, 3.2, 3.6, P.facadeS, 0, 0.7, -1.9, { b: 0.05 }); k.box(8.2, 0.3, 3.8, P.marble, 0, 3.85, -1.9, { b: 0.05 }); k.box(8.24, 0.12, 3.84, P.team, 0, 3.72, -1.9, { b: 0.02 });
    for (const s of [1, -1]) { k.box(1.7, 3.5, 4.4, P.brick, s * 3.6, 0.7, -1.7, { b: 0.05 }); k.box(1.74, 2.2, 3.4, P.facadeS, s * 3.6, 1.2, -1.7, { b: 0.02 }); k.prism([[-0.98, 0], [0.98, 0], [0, 0.85]], 4.7, P.brick, { at: [s * 3.6, 4.2, -1.7], b: 0 }); for (const q of [1, -1]) k.at([s * 3.6 + q * 0.52, 4.62, -1.7], [0, 0, -q * 41], () => k.box(1.42, 0.1, 4.9, P.roofTeam, 0, 0, 0, { b: 0.02 })); }
    // portico
    for (let i = 0; i < 6; i++) k.lathe([[0.27, 0], [0.27, 0.1], [0.2, 0.18], [0.185, 1.1], [0.16, 2.6], [0.26, 2.74], [0.26, 2.85]], P.marble, -2.1 + i * 0.84, 0.7, 0.62, { seg: 12, crease: 50 }); k.box(5.0, 0.4, 1.4, P.marble, 0, 3.55, 0.3, { b: 0.04 }); k.box(4.6, 0.16, 0.05, P.team, 0, 3.66, 1.02, { flat: true }); k.prism([[-2.65, 0], [2.65, 0], [0, 1.15]], 1.5, P.marble, { at: [0, 3.95, 0.3], b: 0.06 }); if (k.hi) k.cyl(0.3, 0.06, P.gold, 0, 4.42, 1.07, { axis: 'z', seg: 18 }); door(k, 0, 0.7, -0.06, 0.9, 1.9, -90, P.wood); for (let i = 0; i < 4; i++) k.box(4.6 + i * 0.3, 0.5 - i * 0.13, 0.32, P.marble, 0, 0.18, 1.25 + i * 0.3, { b: 0.02 });
    // clock tower
    k.box(1.5, 2.6, 1.5, P.brick, 0, 4.1, -2.1, { b: 0.05 }); k.box(1.66, 0.2, 1.66, P.marble, 0, 6.6, -2.1, { b: 0.04 }); for (const [x, z, n, s] of [[0, -1.33, 'z', 1], [0, -2.87, 'z', -1], [0.77, -2.1, 'x', 1], [-0.77, -2.1, 'x', -1]]) { k.mark(circle(0.5, k.hi ? 20 : 10), P.lamp, [x, 5.85, z], n, s); if (k.hi) { const o = 0.012 * s, at = n === 'z' ? [x, 5.85, z + o] : [x + o, 5.85, z]; k.mark([[-0.03, 0], [0.03, 0], [0.03, 0.38], [-0.03, 0.38]], P.black, at, n, s); k.mark([[0, -0.03], [0.27, -0.03], [0.27, 0.03], [0, 0.03]], P.black, at, n, s); } } for (const a of [-1, 1]) for (const b of [-1, 1]) k.box(0.2, 0.9, 0.2, P.marble, a * 0.62, 6.8, -2.1 + b * 0.62, { b: 0.02 }); k.ball(0.26, P.brassB, 0, 7.15, -2.1); k.lathe([[1.18, 0], [0.14, 1.5], [0, 1.75]], P.roofTeam, 0, 7.7, -2.1, { seg: 4, a0: 0.785, crease: 10 }); k.pipe([[0, 9.3, -2.1], [0, 9.9, -2.1]], 0.03, P.gold);
    // lawn, trees, statue
    for (const [x, z, h] of [[-4.2, 3.5, 1.7], [-2.4, 3.9, 1.4], [2.4, 3.9, 1.4], [4.2, 3.5, 1.7], [-4.7, 1.4, 1.5], [4.7, 1.4, 1.5]]) tree(k, x, z, h, 0.24); bush(k, -2.6, 2.95, 2.4, 0.24, 0.26, 0.24); bush(k, 2.6, 2.95, 2.4, 0.24, 0.26, 0.24); k.box(0.5, 0.6, 0.5, P.marble, 0, 0.24, 3.9, { b: 0.04 }); k.lathe([[0.17, 0], [0.12, 0.3], [0.16, 0.55], [0.06, 0.68], [0.1, 0.78], [0, 0.9]], P.copper, 0, 0.84, 3.9, { seg: 10 }); lampPost(k, -1.3, 3.4); lampPost(k, 1.3, 3.4);
  },

  stadium(k) {
    k.at([0, 0, 0], [0, 0, 0], () => {
      k.cyl(6.7, 1.1, P.conc, 0, -0.86, 0, { seg: 40 });
      // seating bowl in two tiers
      k.lathe([[5.9, 0.2], [6.15, 0.4], [6.25, 2.9], [6.05, 3.2], [5.55, 3.2]], P.concLt, 0, 0, 0, { seg: 44, crease: 30 }); k.lathe([[5.55, 3.2], [4.95, 2.15], [4.9, 1.9], [4.75, 1.85], [3.75, 0.62], [3.7, 0.3]], P.seats, 0, 0, 0, { seg: 44, crease: 20, pick: (i, j) => (i === 0 ? ((j / 4) | 0) % 2 ? P.seatsT : P.seatsW : i === 3 ? ((j / 4) | 0) % 2 ? P.seatsW : P.seatsT : P.concLt) });
      const n = k.hi ? 30 : 12; for (let i = 0; i < n; i++) { const a = (i / n) * 6.283; k.at([0, 0, 0], [0, (a * 180) / Math.PI, 0], () => { k.prism([[6.1, 0.2], [6.75, 0.2], [6.5, 2.2], [7.0, 4.1], [6.82, 4.15], [6.2, 2.4]], 0.16, P.whiteS, { b: 0.02 }); if (k.hi) k.pipe([[6.9, 4.15, 0], [5.0, 4.62, 0]], 0.05, P.whiteS); }); }
      // ring roof
      k.lathe([[7.05, 4.1], [6.98, 4.3], [4.9, 4.72], [4.85, 4.62], [7.05, 4.1]], P.whiteP, 0, 0, 0, { seg: 44, crease: 24, pick: (i, j) => (i === 1 && ((j / 2) | 0) % 6 === 0 ? P.team : null) }); k.lathe([[7.07, 4.02], [7.1, 4.32], [6.99, 4.34]], P.team, 0, 0, 0, { seg: 44 }); k.lathe([[4.82, 4.5], [4.8, 4.74], [4.92, 4.78]], P.team, 0, 0, 0, { seg: 44, double: true });
      k.lathe([[6.22, 0.5], [6.27, 1.5]], P.glass, 0, 0, 0, { seg: 44 });
      // pitch
      k.cyl(3.75, 0.05, P.grass, 0, 0.24, 0, { seg: 36, flat: true }); const y = 0.3, q = (x, z, w, d, p = P.line) => k.box(w, 0.012, d, p, x, y, z, { flat: true });
      if (k.hi) for (let i = 0; i < 8; i++) if (i % 2) q(-2.45 + i * 0.7, 0, 0.7, 3.6, P.grassLt); for (const s of [1, -1]) { q(0, s * 1.8, 5.6, 0.06); q(s * 2.8, 0, 0.06, 3.6); q(s * 2.2, 0.8, 1.2, 0.05); q(s * 2.2, -0.8, 1.2, 0.05); q(s * 1.6, 0, 0.05, 1.6); k.box(0.05, 0.36, 0.7, P.whiteS, s * 2.86, y, 0, { flat: true }); } q(0, 0, 0.06, 3.6); ringMark(k, 0.6, 0.06, P.line, 0, y + 0.02, 0);
    }, [1, 1, 0.8]);
    // floodlights and scoreboard
    for (const [x, z] of [[5.4, 4.2], [-5.4, 4.2], [5.4, -4.2], [-5.4, -4.2]]) { k.truss([x, 0.1, z], [x, 7.0, z], 0.4, 0.05, P.steel, { w2: 0.26 }); k.at([x, 7.3, z], [0, (Math.atan2(z, -x) * 180) / Math.PI, 0], () => k.at([0, 0, 0], [0, 0, -20], () => { k.box(0.12, 0.9, 1.5, P.dark, 0, -0.4, 0, { b: 0.03 }); for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) k.box(0.05, 0.3, 0.28, P.lamp, 0.08, -0.32 + r * 0.4, -0.54 + c * 0.36, { flat: true }); })); }
    k.box(0.16, 1.0, 2.0, P.dark, -4.75, 3.3, 0, { b: 0.03 }); k.box(0.05, 0.8, 1.8, P.screen, -4.65, 3.4, 0, { flat: true }); for (const [x, z] of [[6.3, 0], [-6.9, 2.2], [-6.9, -2.2], [6.6, 1.2]]) tree(k, x, z * 1.2, 1.2, 0.05);
  },

  transit_hub(k) {
    pad(k, 14.4, 9.8, P.conc, 0.3);
    // station hall with arched glass roof
    k.box(6.4, 2.3, 3.2, P.facadeW, -3.2, 0.3, -2.6, { b: 0.05 }); k.box(6.5, 0.5, 3.3, P.stone, -3.2, 0.3, -2.6, { b: 0.03 }); k.box(6.5, 0.28, 3.3, P.team, -3.2, 2.45, -2.6, { b: 0.04 }); const n = k.hi ? 12 : 6, arch = Array.from({ length: n + 1 }, (_, i) => [Math.cos((i / n) * Math.PI) * 1.6, Math.sin((i / n) * Math.PI) * 1.25]); k.prism(arch, 6.3, P.glassLt, { at: [-3.2, 2.72, -2.6], r: [0, 90, 0], b: 0, crease: 50 }); if (k.hi) for (let i = 0; i <= 7; i++) k.pipe(arch.map(([a, b]) => [-6.35 + i * 0.9, 2.72 + b * 1.02, -2.6 + a * 1.02]), 0.045, P.whiteS, { seg: 5 }); door(k, -3.2, 0.3, -0.98, 1.8, 1.5, -90, P.glass); k.box(1.0, 3.6, 1.0, P.stone, 0.6, 0.3, -1.9, { b: 0.05 }); k.box(1.16, 0.16, 1.16, P.marble, 0.6, 3.9, -1.9, { b: 0.03 }); k.lathe([[0.8, 0], [0, 0.8]], P.roofTeam, 0.6, 4.05, -1.9, { seg: 4, a0: 0.785, crease: 10 }); for (const [x, z, ax, s] of [[0.6, -1.38, 'z', 1], [1.12, -1.9, 'x', 1], [0.08, -1.9, 'x', -1], [0.6, -2.42, 'z', -1]]) { k.mark(circle(0.34, k.hi ? 16 : 8), P.lamp, [x, 3.35, z], ax, s); if (k.hi) k.mark([[-0.02, -0.02], [0.02, -0.02], [0.02, 0.26], [-0.02, 0.26]], P.black, ax === 'z' ? [x, 3.35, z + 0.01 * s] : [x + 0.01 * s, 3.35, z], ax, s); }
    // two tracks, platform with canopy
    k.box(14.2, 0.12, 3.2, P.gravel, 0, 0.24, 3.1, { flat: true }); for (const z of [2.4, 3.9]) { const m = k.hi ? 26 : 8; for (let i = 0; i < m; i++) k.box(0.2, 0.07, 1.05, P.wood, -6.9 + (13.8 * i) / (m - 1), 0.34, z, { flat: true }); for (const s of [-0.34, 0.34]) k.box(14.2, 0.08, 0.07, P.steel, 0, 0.4, z + s, { flat: true }); }
    k.box(11.0, 0.42, 1.5, P.concLt, -1.2, 0.3, 0.75, { b: 0.04 }); k.box(11.0, 0.02, 0.12, P.lineY, -1.2, 0.72, 1.36, { flat: true }); for (let i = 0; i < 5; i++) { const x = -5.6 + i * 2.2; k.pipe([[x, 0.7, 0.6], [x, 2.2, 0.6]], 0.06, P.team); k.pipe([[x, 1.9, 0.6], [x, 2.35, 1.2]], 0.045, P.team); } k.at([-1.2, 2.32, 0.85], [-5, 0, 0], () => k.box(10.2, 0.08, 1.7, P.whiteP, 0, 0, 0, { b: 0.02 })); k.box(10.3, 0.12, 0.07, P.team, -1.2, 2.34, 1.72, { flat: true });
    // streamlined train
    const T = (x0, z, cars) => { for (let c = 0; c < cars; c++) { const x = x0 - c * 3.7, lead = c === 0; const e = 3.4; const s = [{ x: x - 1.75, y: 1.15, z, w: 0.46, h: 0.58, e }, { x: x + (lead ? 0.6 : 1.75), y: 1.15, z, w: 0.46, h: 0.58, e }]; if (lead) s.push({ x: x + 1.5, y: 1.05, z, w: 0.42, h: 0.46, e: 2.8 }, { x: x + 2.2, y: 0.88, z, w: 0.28, h: 0.26, e: 2.4 }, { x: x + 2.5, y: 0.78, z, w: 0.06, h: 0.08 }); k.loft(s, P.whiteS, { seg: 14, crease: 40, pick: (i, u) => (lead && i === 1 && u > 0.12 && u < 0.38 ? P.glass : null) }); k.box(lead ? 2.3 : 3.4, 0.28, 0.94, P.glass, x + (lead ? -0.55 : 0), 1.2, z, { flat: true }); k.box(lead ? 2.4 : 3.5, 0.13, 0.95, P.team, x + (lead ? -0.5 : 0), 0.86, z, { flat: true }); k.box(3.0, 0.24, 0.7, P.dark, x, 0.46, z, { flat: true }); if (k.hi) { k.box(1.0, 0.12, 0.5, P.paleM, x - 0.4, 1.7, z, { b: 0.03 }); } } }; T(4.0, 2.4, 3); if (k.hi) k.pipe([[1.0, 1.75, 2.4], [0.7, 2.25, 2.4], [1.0, 2.6, 2.4]], 0.025, P.gun);
    // overhead line
    for (const x of [-6.6, 0, 6.6]) { k.pipe([[x, 0.3, 4.7], [x, 3.3, 4.7], [x, 3.3, 1.9]], 0.055, P.steel); } if (k.hi) for (const z of [2.4, 3.9]) k.pipe([[-7, 2.75, z], [7, 2.75, z]], 0.014, P.gun, { seg: 3 });
    // bus bays
    k.box(5.4, 0.05, 3.6, P.asphalt, 4.3, 0.29, -2.7, { flat: true }); const bus = (x, z) => k.at([x, 0.33, z], [0, 0, 0], () => { k.box(2.5, 0.78, 0.76, P.teamP, 0, 0.14, 0, { b: 0.07 }); k.box(2.4, 0.3, 0.79, P.glass, 0.02, 0.5, 0, { b: 0.02 }); k.box(0.03, 0.42, 0.66, P.glass, 1.25, 0.4, 0, { flat: true }); k.box(1.2, 0.1, 0.5, P.whiteS, -0.3, 0.92, 0, { b: 0.03 }); k.mir(() => { for (const q of [-0.75, 0.8]) k.cyl(0.17, 0.1, P.tyre, q, 0.17, 0.35, { axis: 'z', seg: 10 }); }); }); bus(4.4, -1.7); bus(4.8, -3.3); if (k.hi) for (let i = 0; i < 3; i++) k.box(4.6, 0.012, 0.07, P.line, 4.3, 0.345, -4.2 + i * 1.7, { flat: true }); lampPost(k, 1.5, -3.8, 2.4); lampPost(k, 6.9, -0.6, 2.4); tree(k, -6.7, -0.4, 1.5, 0.3); tree(k, 2.0, -4.4, 1.4, 0.3); for (let i = 0; i < 3; i++) k.box(0.7, 0.2, 0.26, P.wood, -4.5 + i * 2.2, 0.72, 0.35, { b: 0.03 });
  },
};

function ringMark(k, r, w, p, x, y, z) { const n = k.hi ? 24 : 10; for (let i = 0; i < n; i++) { const a = (i / n) * 6.2832, b = ((i + 1) / n) * 6.2832; k.mark([[Math.cos(a) * r, Math.sin(a) * r], [Math.cos(b) * r, Math.sin(b) * r], [Math.cos(b) * (r - w), Math.sin(b) * (r - w)], [Math.cos(a) * (r - w), Math.sin(a) * (r - w)]], p, [x, y, z], 'y', 1); } }
function hMark(k, x, y, z, s) { for (const [a, b, w, h] of [[-0.35, 0, 0.2, 1], [0.35, 0, 0.2, 1], [0, 0, 0.7, 0.2]]) k.mark([[(a - w / 2) * s, (b - h / 2) * s], [(a + w / 2) * s, (b - h / 2) * s], [(a + w / 2) * s, (b + h / 2) * s], [(a - w / 2) * s, (b + h / 2) * s]], P.line, [x, y, z], 'y', 1); }

function parked(k, x, y, z, yaw, s) {
  k.at([x, y, z], [0, yaw, 0], () => {
    k.loft([{ x: -2.3, y: 0.5, w: 0.3, h: 0.24, e: 3 }, { x: -0.6, y: 0.5, w: 0.46, h: 0.3, e: 3 }, { x: 0.9, y: 0.55, w: 0.3, h: 0.3 }, { x: 2.0, y: 0.5, w: 0.18, h: 0.2 }, { x: 3.0, y: 0.44, w: 0.02, h: 0.02 }], P.airLt, { seg: 8 }); k.ball(0.28, P.canopy, 1.1, 0.72, 0, { s: [2, 1, 0.75], half: true });
    k.mir(() => { k.wing({ root: [0.6, 0.46, 0.3], tip: [-0.7, 0.46, 2.2], rc: 2.1, tc: 0.6, th: 0.05, p: P.airLt, sharp: true }); k.wing({ root: [-1.5, 0.48, 0.25], tip: [-2.2, 0.48, 1.1], rc: 0.9, tc: 0.4, th: 0.05, p: P.airLt, sharp: true }); k.wing({ root: [-1.0, 0.7, 0.3], tip: [-1.8, 1.7, 0.6], rc: 1.1, tc: 0.5, th: 0.06, p: P.team, sharp: true }); k.pipe([[-0.7, 0.4, 0.4], [-0.7, 0, 0.5]], 0.07, P.gun); }); k.pipe([[1.7, 0.4, 0], [1.7, 0, 0]], 0.06, P.gun);
  }, s);
}

// Open pit with terraces, headframe, conveyor and ore piles.
function minePit(k, hot) {
  k.box(10.8, 0.9, 9.8, hot ? P.gravel : P.soilL, 0, -0.85, 0, { b: 0.05 });
  // terraced crater rim built above ground so it works on any terrain
  k.lathe([[4.3, 0.0], [3.9, 0.55], [3.35, 0.72], [3.05, 0.4], [2.6, 0.38], [2.35, 0.12], [1.8, 0.1], [0, 0.07]], P.soil, -1.7, 0.02, 0.4, { seg: 26, crease: 30, pick: (i) => (i >= 4 ? P.soilDk : i === 3 ? P.gravel : null) });
  const pile = (x, z, r, h, p) => k.lathe([[r, 0], [r * 0.72, h * 0.42], [r * 0.3, h * 0.86], [0, h]], p, x, 0.05, z, { seg: 11, crease: 20 });
  if (hot) { pile(-1.9, 0.6, 1.25, 0.9, P.uranium); pile(-0.6, 0.0, 0.7, 0.5, P.uranium); } else { pile(-1.9, 0.6, 1.3, 0.95, P.ore); pile(-0.6, 0.0, 0.75, 0.5, P.ore); }
  // excavator in the pit
  k.at([-2.5, 0.12, -0.9], [0, 40, 0], () => { k.mir(() => k.track({ x0: -0.6, x1: 0.6, h: 0.3, z: 0.34, w: 0.22, r: 0.14, slope: 0.16, belt: P.belt })); k.box(1.0, 0.44, 0.76, P.yellow, -0.08, 0.32, 0, { b: 0.05 }); k.box(0.36, 0.42, 0.34, P.glass, 0.24, 0.6, 0.2, { b: 0.03 }); k.pipe([[0.3, 0.6, -0.14], [0.95, 1.25, -0.14], [1.5, 0.7, -0.14], [1.4, 0.35, -0.14]], [0.09, 0.08, 0.07, 0.06], P.yellow); k.box(0.3, 0.26, 0.34, P.gun, 1.4, 0.12, -0.14, { b: 0.04 }); });
  headframe(k, 2.9, -2.6, hot ? 6.0 : 5.2, 0.05); k.box(1.9, 1.5, 1.7, hot ? P.conc : P.sheetB, 2.9, 0.05, -2.6, { b: 0.05 }); k.box(1.96, 0.2, 1.76, P.team, 2.9, 1.42, -2.6, { b: 0.03 });
  // conveyor from the pit to the hopper
  k.truss([-0.2, 0.55, 2.3], [3.9, 3.0, 2.3], 0.42, 0.045, P.steel); k.at([1.85, 2.03, 2.3], [0, 0, 30.8], () => { k.box(4.9, 0.07, 0.56, P.tyre, 0, 0, 0, { flat: true }); if (k.hi) for (let i = 0; i < 9; i++) k.box(0.3, 0.16, 0.34, hot ? P.uranium : P.ore, -2.2 + i * 0.54, 0.06, (i % 2) * 0.08 - 0.04, { b: 0.06, r: [0, i * 31, 0] }); }); for (const x of [1.4, 3.4]) { const y = 0.55 + ((x + 0.2) / 4.1) * 2.45; for (const s of [-0.3, 0.3]) k.pipe([[x, 0.05, 2.3 + s * 1.4], [x, y, 2.3 + s * 0.6]], 0.055, P.steel); }
  k.lathe([[0.22, 0], [0.85, 0.9], [0.9, 1.6]], P.sheetT, 4.35, 1.2, 2.3, { seg: 4, a0: 0.785, crease: 10, double: true }); for (const a of [-1, 1]) for (const b of [-1, 1]) k.pipe([[4.35 + a * 0.55, 0.05, 2.3 + b * 0.55], [4.35 + a * 0.5, 2.0, 2.3 + b * 0.5]], 0.06, P.steel); pile(4.35, 2.3, 0.62, 0.55, hot ? P.uranium : P.ore);
  // tipper truck
  k.at([1.2, 0.05, 4.0], [0, 12, 0], () => { k.box(1.9, 0.16, 0.7, P.dark, 0, 0.32, 0, { flat: true }); k.box(0.5, 0.66, 0.8, P.yellow, 0.72, 0.44, 0, { b: 0.06 }); k.box(0.04, 0.28, 0.64, P.glass, 0.98, 0.72, 0, { flat: true }); k.prism([[-0.95, 0.1], [0.3, 0.0], [0.62, 0.72], [-1.1, 0.62]], 0.98, P.yellow, { at: [-0.1, 0.46, 0], b: 0.04 }); k.ball(0.5, hot ? P.uranium : P.ore, -0.32, 1.02, 0, { half: true, s: [1.3, 0.5, 0.8], seg: 8 }); k.mir(() => { for (const q of [-0.55, 0.62]) k.cyl(0.32, 0.24, P.tyre, q, 0.32, 0.42, { axis: 'z', seg: 12 }); }); });
  if (hot) { k.box(2.0, 1.5, 1.6, P.conc, 4.0, 0.05, -0.3, { b: 0.06 }); hazardSign(k, 5.01, 0.95, -0.3, 1.0, 'x', 1); k.box(2.06, 0.18, 1.66, P.team, 4.0, 1.44, -0.3, { b: 0.03 }); for (let i = 0; i < 6; i++) { const x = -4.6 + (i % 3) * 0.62, z = 3.7 + ((i / 3) | 0) * 0.62; k.cyl(0.26, 0.66, P.lineYD, x, 0.05, z, { seg: 12 }); k.cyl(0.265, 0.1, P.black, x, 0.32, z, { seg: 12, flat: true }); } fence(k, [[-5.2, 4.7], [5.2, 4.7], [5.2, -4.7], [-5.2, -4.7], [-5.2, 4.7]], 0.8, 0.05); k.spot('glow', [-1.9, 1.0, 0.6]); } else { k.box(1.6, 1.1, 1.2, P.sheetG, 4.3, 0.05, -0.3, { b: 0.05 }); k.box(1.66, 0.14, 1.26, P.team, 4.3, 1.08, -0.3, { b: 0.03 }); pile(-4.2, 3.7, 0.9, 0.7, P.gravel); pile(-4.3, -3.6, 1.0, 0.8, P.ore); if (k.hi) for (let i = 0; i < 5; i++) k.box(0.9, 0.12, 0.14, P.wood, -0.6, 0.05 + ((i / 2) | 0) * 0.13, -4.2 + (i % 2) * 0.2, { flat: true }); }
  lampPost(k, 0.8, -4.3, 2.4, 0.05); lampPost(k, -4.9, 0.4, 2.4, 0.05);
}

export { tree as treeShape };

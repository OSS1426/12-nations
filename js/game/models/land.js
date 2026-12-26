// Ground forces. Sizes are in model units (a tank hull is 4.6 long); the game
// draws them a little larger than life. k.tier 1 to 3 changes the design.

import { P } from './palette.js';

// ------------------------------------------------------------ shared parts
function runningGear(k, { x0, x1, z, w = 0.62, h = 0.92, r = 0.33, n = 6, up = 3 }) {
  k.mir(() => {
    k.track({ x0, x1, h, z, w, r: 0.4, slope: 0.72, belt: P.belt });
    const a = x0 + 0.72, b = x1 - 0.72;
    for (let i = 0; i < n; i++) {
      const x = a + ((b - a) * i) / (n - 1);
      k.wheel(r, w * 0.8, x, r + 0.09, z, P.tyre, P.camoDk, { bolts: 5, dish: 0.1 });
    }
    // drive sprocket at the back, idler at the front
    k.wheel(0.3, w * 0.72, x0 + 0.42, h - 0.42, z, P.gun, P.steel, { bolts: 8, dish: 0.06 });
    k.wheel(0.28, w * 0.72, x1 - 0.42, h - 0.42, z, P.gun, P.camoDk, { bolts: 5, dish: 0.08 });
    if (k.hi) for (let i = 0; i < up; i++) k.cyl(0.1, w * 0.6, P.gun, a + ((b - a) * (i + 0.5)) / up, h - 0.17, z, { axis: 'z' });
  });
}

function truckWheels(k, xs, z, r, w = 0.4) {
  k.mir(() => {
    for (const x of xs) {
      k.wheel(r, w, x, r, z, P.tyre, P.camoDk, { bolts: 8, dish: 0.16 });
      if (k.hi) k.pipe([[x, r, 0], [x, r, z]], 0.09, P.dark);
    }
  });
}

function headlights(k, x, y, z, s = 0.09) {
  k.mir(() => { k.cyl(s * 1.35, 0.1, P.gun, x - 0.03, y, z, { axis: 'x', seg: 10 }); k.cyl(s, 0.03, P.lens, x + 0.03, y, z, { axis: 'x', seg: 10, flat: true }); });
}
function taillights(k, x, y, z) { k.mir(() => k.box(0.04, 0.09, 0.2, P.tail, x, y, z, { flat: true })); }

function machineGun(k, x, y, z, s = 1) {
  k.at([x, y, z], [0, 0, 0], () => {
    k.cyl(0.05, 0.2, P.gun, 0, 0, 0, { seg: 6 });
    k.box(0.46, 0.13, 0.11, P.gun, 0.05, 0.18, 0);
    k.pipe([[0.26, 0.26, 0], [0.98, 0.27, 0]], 0.028, P.gun);
    k.box(0.2, 0.17, 0.12, P.camoDk, 0.02, 0.15, 0.13);
    if (k.hi) k.box(0.04, 0.32, 0.34, P.camo, 0.3, 0.12, 0, { r: [0, 0, 12] });
  }, s);
}

function smokeTubes(k, x, y, z, n = 4) {
  if (!k.hi) return;
  for (let i = 0; i < n; i++) k.at([x + (i % 2) * 0.17, y + (i >> 1) * 0.15, z], [0, -38 - i * 4, 24], () => k.cyl(0.062, 0.24, P.gun, 0, 0, 0, { axis: 'x', seg: 8 }));
}

function stowage(k, x, y, z, w = 0.6) {
  if (!k.hi) return;
  k.box(0.34, 0.24, w * 0.55, P.tarp, x, y, z - w * 0.2, { b: 0.08 });
  k.cyl(0.13, w * 0.5, P.tarp, x + 0.02, y + 0.14, z + w * 0.28, { axis: 'z', seg: 9, b: 0.04 });
}

const cannon = (k, { len, r, y = 0, z = 0, sleeve = true, brake = false, evac = 0.42 }) => {
  k.cyl(r * 1.55, len * 0.16, P.camoDk, len * 0.08, y, z, { axis: 'x', seg: 12 });
  k.cyl(r, len * 0.86, sleeve ? P.camoLt : P.gun, len * 0.57, y, z, { axis: 'x', seg: 12, r2: r * 0.9 });
  if (evac) k.lathe([[r, 0], [r * 1.62, 0.07], [r * 1.62, 0.4], [r, 0.47]], P.camoDk, len * evac, y, z, { axis: 'x', seg: 12 });
  if (sleeve && k.hi) for (const t of [0.3, 0.62, 0.78, 0.9]) k.cyl(r * 1.12, 0.05, P.camoDk, len * t, y, z, { axis: 'x', seg: 12, flat: true });
  if (brake) { k.box(0.34, r * 2.3, r * 3.1, P.gun, len * 1.0, y, z, { mid: true, b: 0.03 }); if (k.hi) for (const s of [-0.07, 0.07]) k.box(0.06, r * 1.4, r * 3.3, P.black, len * 1.0 + s, y, z, { mid: true, flat: true }); }
  k.cyl(r * 1.08, 0.1, P.gun, len * 1.0 + (brake ? 0.18 : 0), y, z, { axis: 'x', seg: 12 });
  k.cyl(r * 0.62, 0.02, P.black, len * 1.0 + (brake ? 0.235 : 0.055), y, z, { axis: 'x', seg: 10, flat: true });
};

// ------------------------------------------------------------------- units
export const LAND = {
  tank(k) {
    const t = k.tier;
    runningGear(k, { x0: -2.4, x1: 2.35, z: 1.16, n: t === 1 ? 5 : 6, r: t === 1 ? 0.38 : 0.33 });
    // hull: sloped glacis, flat engine deck, cut-away tail
    k.prism([[-2.32, 0.42], [1.75, 0.36], [2.42, 0.78], [1.3, 1.2], [-1.1, 1.22], [-2.38, 1.14]], 1.72, P.camo, { b: 0.05 });
    // sponsons over the tracks
    k.mir(() => {
      k.prism([[-2.42, 0.93], [2.05, 0.93], [2.12, 0.98], [1.42, 1.2], [-2.36, 1.2]], 0.7, P.camo, { at: [0, 0, 1.16], b: 0.04 });
      if (k.hi) { k.box(0.5, 0.05, 0.62, P.camoDk, 2.08, 0.88, 1.16, { r: [0, 0, -38], flat: true }); k.box(0.42, 0.04, 0.62, P.camoDk, -2.46, 0.84, 1.16, { r: [0, 0, 32], flat: true }); }
      // side skirts
      if (t >= 2) {
        const n = t === 3 ? 7 : 5;
        for (let i = 0; i < n; i++) {
          const L = 4.2 / n, x = -2.12 + L * (i + 0.5);
          k.box(L - 0.05, t === 3 ? 0.62 : 0.5, 0.06, i % 3 === 1 && t === 3 ? P.camoDk : P.camo, x, t === 3 ? 0.5 : 0.62, 1.53, { b: 0.02 });
          if (t === 3 && k.hi) for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) k.box(L * 0.42, 0.24, 0.1, P.camoLt, x - L * 0.22 + c * L * 0.45, 0.56 + r * 0.28, 1.6, { b: 0.025 });
        }
      } else if (k.hi) { k.box(1.1, 0.26, 0.24, P.camoDk, -0.3, 1.2, 1.24); k.box(0.7, 0.2, 0.26, P.tarp, 0.8, 1.2, 1.24, { b: 0.07 }); }
    });
    headlights(k, 1.95, 1.02, 0.72);
    taillights(k, -2.42, 0.98, 1.15);
    if (k.hi) {
      // driver's hatch and periscopes, tow hooks, engine deck
      k.cyl(0.3, 0.06, P.camoDk, 0.98, 1.24, 0, { seg: 14 });
      for (const z of [-0.2, 0, 0.2]) k.box(0.09, 0.09, 0.14, P.glass, 1.34, 1.18, z, { flat: true });
      k.mir(() => { k.box(0.16, 0.14, 0.09, P.gun, 2.28, 0.62, 0.55); k.box(0.16, 0.14, 0.09, P.gun, -2.42, 0.5, 0.6); });
      k.box(0.78, 0.04, 1.3, P.grille, -1.75, 1.18, 0, { flat: true });
      k.box(0.4, 0.04, 1.3, P.grille, -1.08, 1.21, 0, { flat: true });
      k.pipe([[-2.2, 1.24, -0.75], [-1.2, 1.27, -0.8], [-0.7, 1.26, -0.76]], 0.03, P.steel);
      k.mir(() => k.box(0.12, 0.16, 0.42, P.burnt, -2.4, 0.86, 0.45, { flat: true }));
    }
    if (t === 1) k.mir(() => k.cyl(0.24, 0.9, P.camoDk, -2.55, 1.02, 0.55, { axis: 'z', seg: 12 }));

    k.part('turret', [-0.3, 1.2, 0], {}, () => {
      k.cyl(0.98, 0.1, P.gun, 0, -0.02, 0, { seg: 22, flat: true });
      const gy = 0.36;
      if (t === 1) {
        // cast round turret
        k.lathe([[1.12, 0.04], [1.2, 0.2], [1.05, 0.48], [0.72, 0.68], [0.3, 0.75], [0, 0.76]], P.camo, 0, 0, 0, { seg: 22, crease: 60 });
        k.box(0.7, 0.4, 0.62, P.camo, 0.88, 0.16, 0, { b: 0.1, top: [0.8, 0.8] });
        k.mir(() => k.cyl(0.1, 0.6, P.steel, -0.55, 0.45, 0.92, { axis: 'x', seg: 8 }));
      } else {
        const w = t === 3 ? 1.24 : 1.08;
        const foot = t === 3
          ? [[1.5, 0.34], [0.7, w], [-1.0, w], [-1.55, 0.95], [-1.55, -0.95], [-1.0, -w], [0.7, -w], [1.5, -0.34]]
          : [[1.12, 0.45], [0.72, w], [-0.95, w], [-1.35, 0.85], [-1.35, -0.85], [-0.95, -w], [0.72, -w], [1.12, -0.45]];
        k.slab(foot, 0.68, P.camo, 0.05, { top: [0.86, 0.82], shift: [-0.06, 0], b: 0.05 });
        // bustle rack with crew stowage
        k.box(0.5, 0.36, 1.66, P.camoDk, -1.62, 0.14, 0, { b: 0.04 });
        stowage(k, -1.64, 0.46, 0, 1.5);
        if (k.hi) for (const y of [0.52, 0.66]) k.pipe([[-1.4, y, 0.86], [-1.92, y, 0.8], [-1.92, y, -0.8], [-1.4, y, -0.86]], 0.022, P.gun);
        if (t === 3) k.mir(() => { // spaced armour wedges and reactive blocks
          k.at([0.92, 0.2, 0.74], [0, 37, 0], () => { k.box(1.05, 0.44, 0.16, P.camoLt, 0, 0, 0.05, { b: 0.03, top: [1, 0.6] }); if (k.hi) for (let i = 0; i < 3; i++) k.box(0.28, 0.17, 0.07, P.camoDk, -0.34 + i * 0.33, 0.14, 0.14, { b: 0.02 }); });
          if (k.hi) for (let i = 0; i < 4; i++) k.box(0.36, 0.3, 0.1, P.camoLt, -0.86 + i * 0.4, 0.16, 1.2, { b: 0.03 });
        });
      }
      // team panels on the turret roof and sides
      k.box(0.62, 0.03, t === 1 ? 0.9 : 1.5, P.team, -0.72, t === 1 ? 0.6 : 0.725, 0, { flat: true, b: 0 });
      k.mir((s) => { if (t > 1) k.box(0.62, 0.22, 0.03, P.team, -0.45, 0.26, t === 3 ? 1.27 : 1.06, { flat: true, r: [t === 3 ? -9 : -15, 0, 0] }); });
      // commander's cupola and gun, loader's hatch, sights
      k.cyl(0.32, 0.16, P.camoDk, -0.28, 0.68, 0.42, { seg: 14 });
      k.cyl(0.24, 0.05, P.camoLt, -0.28, 0.84, 0.42, { seg: 12 });
      if (k.hi) {
        for (let i = 0; i < 8; i++) { const a = i * 0.785; k.box(0.07, 0.08, 0.11, P.glass, -0.28 + Math.cos(a) * 0.3, 0.75, 0.42 + Math.sin(a) * 0.3, { r: [0, -a * 57.3, 0], flat: true }); }
        k.cyl(0.26, 0.05, P.camoLt, -0.3, 0.71, -0.42, { seg: 12 });
        k.box(0.3, 0.26, 0.28, P.camoDk, 0.42, 0.7, -0.48, { b: 0.03 }); k.box(0.02, 0.15, 0.18, P.amberGlass, 0.58, 0.76, -0.48, { flat: true });
        if (t === 3) { k.cyl(0.17, 0.3, P.camoLt, 0.36, 0.72, 0.5, { seg: 12 }); k.box(0.04, 0.15, 0.16, P.glass, 0.52, 0.86, 0.5, { flat: true }); }
        smokeTubes(k, 0.42, 0.3, 1.02); k.mir((s) => { if (s < 0) smokeTubes(k, 0.42, 0.3, 1.02); });
        k.antenna(-1.2, 0.72, 0.6, 1.9, P.gun, { lean: -0.22 }); k.antenna(-1.2, 0.72, -0.6, 1.5, P.gun, { lean: -0.16 });
      }
      machineGun(k, -0.05, 0.84, 0.42, 0.9);
      k.part('gun', [0.95, gy, 0], {}, () => {
        k.box(0.52, 0.46, t === 1 ? 0.5 : 0.72, P.camoDk, 0.1, -0.23, 0, { b: 0.06, top: [0.75, 0.92] });
        cannon(k, { len: t === 3 ? 3.25 : t === 2 ? 2.85 : 2.6, r: t === 3 ? 0.115 : 0.105, brake: t === 1 });
        k.muzzle('shell', [['gun', t === 3 ? 3.4 : 2.95, 0, 0]]);
      });
    });
  },

  aa_gun(k) {
    const t = k.tier;
    runningGear(k, { x0: -2.2, x1: 2.2, z: 1.08, n: 6, r: 0.32 });
    k.prism([[-2.1, 0.42], [1.6, 0.36], [2.28, 0.76], [1.25, 1.2], [-2.18, 1.24]], 1.6, P.camo, { b: 0.05 });
    k.mir(() => {
      k.prism([[-2.22, 0.92], [1.95, 0.92], [1.35, 1.2], [-2.18, 1.22]], 0.66, P.camo, { at: [0, 0, 1.08] });
      for (let i = 0; i < 4; i++) k.box(0.98, 0.42, 0.05, P.camo, -1.6 + i * 1.03, 0.68, 1.42, { b: 0.02 });
      if (k.hi) k.box(0.9, 0.2, 0.3, P.camoDk, -1.5, 1.22, 1.1);
    });
    headlights(k, 1.86, 1.0, 0.66);
    taillights(k, -2.24, 1.0, 1.0);
    if (k.hi) { k.cyl(0.27, 0.06, P.camoDk, 1.0, 1.22, 0.4, { seg: 12 }); k.box(0.8, 0.04, 1.2, P.grille, -1.6, 1.23, 0, { flat: true }); }
    k.part('turret', [-0.25, 1.24, 0], {}, () => {
      k.cyl(0.88, 0.1, P.gun, 0, -0.02, 0, { seg: 20, flat: true });
      k.slab([[0.95, 0.5], [0.6, 0.78], [-1.0, 0.78], [-1.25, 0.55], [-1.25, -0.55], [-1.0, -0.78], [0.6, -0.78], [0.95, -0.5]], 0.98, P.camo, 0.05, { top: [0.82, 0.84], shift: [-0.08, 0] });
      k.box(0.66, 0.03, 1.12, P.team, -0.35, 1.04, 0, { flat: true });
      k.mir(() => k.box(0.8, 0.26, 0.03, P.team, -0.5, 0.42, 0.75, { r: [-7, 0, 0], flat: true }));
      // tracking radar on the turret front
      k.box(0.18, 0.2, 0.3, P.camoDk, 0.72, 0.86, 0, { b: 0.03 });
      k.at([0.86, 1.2, 0], [0, 0, 10], () => k.lathe([[0.06, 0.03], [0.24, 0.05], [0.34, 0.14]], P.paleM, 0, 0, 0, { axis: 'x', seg: 16, double: true, inner: P.airLt }));
      if (k.hi) { k.pipe([[0.86, 1.2, 0], [1.12, 1.25, 0]], 0.02, P.gun); k.box(0.24, 0.24, 0.24, P.camoDk, 0.3, 1.0, 0.36); k.box(0.02, 0.14, 0.16, P.amberGlass, 0.43, 1.05, 0.36, { flat: true }); k.cyl(0.22, 0.05, P.camoLt, -0.1, 1.03, -0.36, { seg: 12 }); }
      // search radar turns at the back
      k.cyl(0.09, 0.5, P.gun, -0.98, 1.0, 0);
      k.part('radar', [-0.98, 1.52, 0], { spin: 2.4 }, () => {
        k.cyl(0.13, 0.12, P.camoDk, 0, -0.04, 0);
        k.at([0.05, 0.3, 0], [0, 0, 8], () => {
          k.box(0.1, 0.42, 1.5, P.paleM, 0, -0.2, 0, { b: 0.03, top: [1, 0.86] });
          k.box(0.12, 0.08, 1.52, P.team, 0.005, -0.22, 0, { flat: true });
          if (k.hi) for (let i = -3; i <= 3; i++) k.box(0.05, 0.34, 0.03, P.supDk, -0.08, -0.16, i * 0.2, { flat: true });
        });
      });
      // twin guns on each side, raised together
      k.part('gun', [0.12, 0.62, 0], { el: 0.62 }, () => {
        k.mir(() => {
          k.box(1.2, 0.5, 0.34, P.camoLt, 0, -0.24, 0.98, { b: 0.05, top: [0.9, 0.9] });
          k.box(0.42, 0.34, 0.2, P.camoDk, -0.3, -0.5, 1.0);
          for (const y of [0.09, -0.1]) {
            k.pipe([[0.55, y, 0.98], [2.42, y, 0.98]], [0.055, 0.042], P.gun);
            k.cyl(0.075, 0.24, P.gun, 2.42, y, 0.98, { axis: 'x', seg: 8 });
            k.cyl(0.075, 0.42, P.steel, 0.78, y, 0.98, { axis: 'x', seg: 8 });
          }
          if (t >= 2) { k.box(1.1, 0.26, 0.26, P.camoDk, 0.05, 0.3, 0.98, { b: 0.03 }); if (k.hi) for (const z of [0.91, 1.05]) k.cyl(0.05, 0.02, P.black, 0.61, 0.43, z, { axis: 'x', seg: 8, flat: true }); }
        });
        k.muzzle('flak', [['gun', 2.55, 0, 0.98], ['gun', 2.55, 0, -0.98]]);
      });
      if (k.hi) k.antenna(-1.1, 1.0, 0.5, 1.5, P.gun, { lean: -0.2 });
    });
  },

  sam_launcher(k) {
    const t = k.tier;
    truckWheels(k, [-2.05, -0.95, 1.85], 1.02, 0.54, 0.4);
    k.box(5.3, 0.24, 0.92, P.dark, -0.1, 0.64, 0);
    // armoured cab with the crew in front of the launcher
    k.prism([[1.18, 0.8], [2.74, 0.74], [2.92, 1.22], [2.5, 1.98], [1.34, 2.06], [1.18, 1.88]], 2.12, P.camo, { b: 0.06, taper: (x, y) => (y > 1.25 ? 1 - (y - 1.25) * 0.16 : 1) });
    k.at([2.72, 1.6, 0], [0, 0, 29], () => k.mir(() => k.box(0.04, 0.58, 0.82, P.glass, 0, -0.3, 0.46, { flat: true })));
    k.mir(() => {
      k.box(0.72, 0.4, 0.04, P.glass, 1.84, 1.4, 1.02, { r: [-6, 0, 0], flat: true });
      k.box(1.0, 0.06, 0.44, P.camoDk, 1.86, 1.12, 1.02, { b: 0.02 });
      for (const x of [-2.05, -0.95]) k.box(1.04, 0.05, 0.44, P.camoDk, x, 1.12, 1.02, { b: 0.02 });
      k.box(0.86, 0.46, 0.36, P.camoDk, 0.48, 0.52, 0.92, { b: 0.04 });
      // stabilisers, folded up on the road
      k.box(0.2, 0.6, 0.2, P.steel, -2.72, 0.34, 0.8); k.cyl(0.21, 0.06, P.steel, -2.72, 0.3, 0.8, { seg: 10 });
      if (k.hi) { k.pipe([[2.6, 1.78, 1.0], [2.78, 1.84, 1.24]], 0.02, P.gun); k.box(0.06, 0.3, 0.16, P.gun, 2.78, 1.56, 1.27, { flat: true }); k.box(0.46, 0.05, 0.3, P.steel, 1.36, 0.6, 1.02, { flat: true }); k.box(0.7, 0.14, 0.2, P.tarp, 0.5, 1.02, 0.96, { b: 0.05 }); }
    });
    k.box(0.1, 0.34, 1.96, P.camoDk, 2.92, 0.62, 0, { b: 0.03 }); if (k.hi) k.box(0.06, 0.2, 1.0, P.grille, 2.93, 1.0, 0, { r: [0, 0, -18], flat: true });
    headlights(k, 2.98, 0.8, 0.76); taillights(k, -2.8, 0.78, 0.84);
    k.box(0.96, 0.035, 1.5, P.team, 1.86, 2.03, 0, { flat: true, r: [0, 0, -4] });
    if (k.hi) { k.box(0.2, 0.12, 0.3, P.beacon, 1.5, 2.06, 0.7, { b: 0.03 }); k.antenna(1.28, 1.98, -0.9, 1.7, P.gun, { lean: -0.25 }); smokeTubes(k, 2.3, 1.98, 0.75); }
    k.box(3.8, 0.13, 2.0, P.camoDk, -0.95, 0.94, 0);
    // tracking radar: a flat array on a folding mast behind the cab
    k.box(0.5, 0.55, 1.1, P.camo, 0.72, 1.06, 0, { b: 0.05 });
    k.cyl(0.1, 0.95, P.gun, 0.72, 1.6, 0);
    k.part('radar', [0.72, 2.6, 0], { spin: 1.9 }, () => {
      k.cyl(0.15, 0.14, P.camoDk, 0, -0.06, 0);
      k.at([0.05, 0.42, 0], [0, 0, 12], () => {
        k.box(0.13, 0.72, 1.24, P.paleM, 0, -0.34, 0, { b: 0.04 });
        k.box(0.02, 0.54, 1.04, P.array, 0.075, -0.25, 0, { flat: true });
        k.box(0.15, 0.09, 1.26, P.team, 0, 0.3, 0, { flat: true });
        if (k.hi) for (let i = -3; i <= 3; i++) k.box(0.05, 0.6, 0.03, P.supDk, -0.09, -0.28, i * 0.16, { flat: true });
      });
    });
    // turntable with two packs of missile canisters
    k.part('turret', [-1.35, 1.08, 0], {}, () => {
      k.cyl(0.8, 0.18, P.gun, 0, 0, 0, { seg: 20 });
      k.box(1.1, 0.42, 0.62, P.camo, -0.05, 0.16, 0, { b: 0.05 });
      if (k.hi) { k.box(0.34, 0.24, 0.3, P.camoDk, 0.55, 0.36, 0, { b: 0.03 }); k.box(0.02, 0.15, 0.18, P.amberGlass, 0.73, 0.4, 0, { flat: true }); }
      k.mir(() => k.prism([[-0.6, 0], [0.45, 0], [0.05, 0.86], [-0.45, 0.86]], 0.13, P.camoDk, { at: [0, 0.14, 0.36] }));
      k.part('gun', [-0.2, 0.86, 0], { rest: 0.5, el: 0.6, elMax: 1.2 }, () => {
        const m = [], n = t >= 3 ? 3 : 2, L = 2.7, w = 0.34, h = 0.4, H = n * h;
        k.cyl(0.13, 1.3, P.steel, 0, 0, 0, { axis: 'z', seg: 10 });
        k.mir((s) => {
          for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) {
            const y = (i - (n - 1) / 2) * h, z = 0.5 + j * (w + 0.03);
            k.box(L, h - 0.04, w, P.camo, 0.42, y - h / 2 + 0.02, z, { b: 0.04 });
            k.box(0.05, h - 0.1, w - 0.06, P.tail0, 0.42 + L / 2 + 0.01, y - h / 2 + 0.05, z, { b: 0.02 });
            if (k.hi) { k.cyl(0.09, 0.02, P.whiteP, 0.42 + L / 2 + 0.05, y, z, { axis: 'x', seg: 10, flat: true }); k.cyl(0.11, 0.05, P.black, 0.42 - L / 2 - 0.01, y, z, { axis: 'x', seg: 10, flat: true }); }
            m.push(['gun', 0.42 + L / 2 + 0.2, y, z * s]);
          }
          for (const x of [-0.6, 0.35, 1.3]) k.box(0.1, H + 0.07, 0.78, P.camoDk, x, -H / 2 - 0.035, 0.685, { b: 0.02 });
          k.box(0.6, 0.03, 0.74, P.team, 0.84, H / 2, 0.685, { flat: true });
          k.box(0.6, H * 0.5, 0.03, P.team, 0.84, -H * 0.25, 1.06, { flat: true });
          k.pipe([[0.9, -H / 2, 0.45], [0.5, -H / 2 - 0.42, 0.4]], 0.06, P.steel);
        });
        // both sides take turns
        const half = m.length / 2;
        k.muzzle('sam', m.map((_, i) => m[(i >> 1) + (i % 2) * half]));
      });
    });
  },

  apc(k) {
    const t = k.tier;
    truckWheels(k, [-1.72, -0.62, 0.62, 1.68], 1.05, 0.47, 0.36);
    // boat-shaped armoured hull
    k.prism([[-2.42, 0.62], [1.75, 0.52], [2.62, 1.12], [2.5, 1.26], [1.2, 1.78], [-2.3, 1.84], [-2.5, 1.5]], 2.2, P.camo, { b: 0.06, taper: (x, y) => (y > 1.2 ? 1 - (y - 1.2) * 0.28 : 0.72 + Math.min(1, (y - 0.5) / 0.55) * 0.28) });
    k.mir(() => {
      // wheel arches, side boxes, team band
      for (const x of [-1.72, -0.62, 0.62, 1.68]) k.box(0.98, 0.06, 0.24, P.camoDk, x, 0.98, 1.08, { b: 0.02 });
      k.box(1.5, 0.36, 0.13, P.camoLt, -1.35, 1.2, 1.06, { b: 0.03, r: [-9, 0, 0] });
      k.box(0.9, 0.2, 0.03, P.team, 0.35, 1.36, 1.075, { r: [-9, 0, 0], flat: true });
      if (k.hi) { k.box(1.1, 0.16, 0.2, P.tarp, -1.1, 1.62, 0.98, { b: 0.06 }); for (let i = 0; i < 3; i++) k.box(0.14, 0.1, 0.04, P.glass, -1.9 + i * 0.5, 1.63, 0.98, { flat: true }); k.pipe([[0.8, 1.55, 1.0], [0.8, 1.72, 1.18], [1.0, 1.75, 1.18]], 0.02, P.gun); k.box(0.05, 0.18, 0.14, P.gun, 1.02, 1.68, 1.18, { flat: true }); }
    });
    headlights(k, 2.35, 1.27, 0.75);
    taillights(k, -2.5, 1.4, 0.92);
    k.box(0.06, 0.95, 1.5, P.camoDk, -2.46, 0.66, 0, { r: [0, 0, -6], b: 0.03 }); // rear ramp
    if (k.hi) {
      for (const z of [0.52, 0.2, 0.84]) k.box(0.1, 0.12, 0.24, P.glass, 1.62, 1.6, z - 0.1, { r: [0, 0, -24], flat: true });
      k.cyl(0.27, 0.06, P.camoLt, 1.05, 1.76, 0.5, { seg: 12 });
      k.box(0.9, 0.05, 0.62, P.camoDk, -1.6, 1.82, 0.32, { b: 0.02 }); k.box(0.9, 0.05, 0.62, P.camoDk, -1.6, 1.82, -0.36, { b: 0.02 });
      k.box(0.8, 0.05, 0.5, P.grille, 1.1, 1.72, -0.5, { r: [0, 0, -2], flat: true });
      k.mir(() => k.box(0.2, 0.12, 0.08, P.gun, 2.42, 0.82, 0.6, { flat: true }));
      k.antenna(-2.1, 1.82, 0.8, 1.8, P.gun, { lean: -0.2 });
    }
    k.box(1.0, 0.035, 1.3, P.team, -0.62, 1.82, 0, { flat: true });
    k.part('turret', [0.32, 1.8, 0], {}, () => {
      k.cyl(0.62, 0.08, P.gun, 0, 0, 0, { seg: 18, flat: true });
      k.slab([[0.72, 0.3], [0.4, 0.6], [-0.6, 0.6], [-0.85, 0.4], [-0.85, -0.4], [-0.6, -0.6], [0.4, -0.6], [0.72, -0.3]], 0.46, P.camo, 0.06, { top: [0.8, 0.78], shift: [-0.05, 0] });
      if (k.hi) { k.cyl(0.2, 0.05, P.camoLt, -0.35, 0.52, 0.18, { seg: 12 }); k.box(0.26, 0.22, 0.22, P.camoDk, 0.16, 0.5, -0.3); k.box(0.02, 0.13, 0.15, P.amberGlass, 0.3, 0.55, -0.3, { flat: true }); smokeTubes(k, 0.2, 0.2, 0.58); }
      k.part('gun', [0.5, 0.3, 0], {}, () => {
        k.box(0.3, 0.26, 0.3, P.camoDk, 0.05, -0.13, 0, { b: 0.04 });
        k.pipe([[0.15, 0, 0], [1.72, 0, 0]], [0.06, 0.042], P.gun);
        k.cyl(0.07, 0.24, P.gun, 1.74, 0, 0, { axis: 'x', seg: 8 });
        if (t >= 2) k.mir(() => { k.box(0.9, 0.24, 0.2, P.camoLt, -0.42, 0.0, 0.76, { b: 0.03 }); if (k.hi) k.cyl(0.07, 0.02, P.black, 0.045, 0.12, 0.76, { axis: 'x', seg: 8, flat: true }); });
        k.muzzle('gun', [['gun', 1.9, 0, 0]]);
      });
    });
  },

  rocket_artillery(k) {
    truckWheels(k, [-1.85, -0.75, 1.72], 1.0, 0.52, 0.38);
    // chassis rails, cab-over armoured cab
    k.box(5.0, 0.22, 0.9, P.dark, -0.1, 0.62, 0);
    k.prism([[1.0, 0.78], [2.62, 0.72], [2.72, 1.25], [2.36, 2.02], [1.12, 2.08], [1.0, 1.9]], 2.1, P.camo, { b: 0.06, taper: (x, y) => (y > 1.3 ? 1 - (y - 1.3) * 0.12 : 1) });
    k.mir(() => {
      k.box(0.78, 0.42, 0.04, P.glass, 1.62, 1.42, 1.02, { r: [-4, 0, 0], flat: true });
      k.box(0.16, 0.3, 0.2, P.camoDk, 1.02, 0.72, 0.92); k.box(0.92, 0.5, 0.36, P.camoDk, 0.42, 0.5, 0.9, { b: 0.04 });
      k.box(0.95, 0.06, 0.42, P.camoDk, 1.72, 1.1, 1.0, { b: 0.02 });
      for (const x of [-1.85, -0.75]) k.box(1.0, 0.05, 0.42, P.camoDk, x, 1.1, 1.0, { b: 0.02 });
      if (k.hi) { k.pipe([[2.45, 1.8, 0.98], [2.62, 1.86, 1.2]], 0.02, P.gun); k.box(0.06, 0.3, 0.16, P.gun, 2.62, 1.6, 1.24, { flat: true }); k.box(0.5, 0.05, 0.3, P.steel, 1.2, 0.6, 1.0, { flat: true }); }
    });
    k.at([2.56, 1.62, 0], [0, 0, 25], () => k.mir(() => k.box(0.04, 0.6, 0.86, P.glass, 0, -0.3, 0.48, { flat: true })));
    k.box(0.1, 0.32, 1.9, P.camoDk, 2.7, 0.62, 0, { b: 0.03 }); if (k.hi) k.box(0.06, 0.22, 1.0, P.grille, 2.72, 1.0, 0, { r: [0, 0, -8], flat: true });
    headlights(k, 2.76, 0.78, 0.74); taillights(k, -2.6, 0.72, 0.8);
    k.box(1.15, 0.035, 1.5, P.team, 1.62, 2.045, 0, { flat: true });
    if (k.hi) { k.box(0.2, 0.12, 0.3, P.beacon, 1.3, 2.08, 0.7, { b: 0.03 }); k.cyl(0.24, 0.05, P.camoLt, 1.75, 2.07, -0.4, { seg: 12 }); k.antenna(1.1, 2.0, -0.9, 1.6, P.gun, { lean: -0.25 }); }
    k.box(3.2, 0.12, 1.9, P.camoDk, -1.05, 0.92, 0);
    // outriggers
    k.mir(() => { k.box(0.2, 0.55, 0.2, P.steel, -2.48, 0.28, 0.72); k.cyl(0.2, 0.06, P.steel, -2.48, 0.24, 0.72, { seg: 10 }); });
    // turntable and rocket pod
    k.part('turret', [-1.15, 1.04, 0], {}, () => {
      k.cyl(0.72, 0.16, P.gun, 0, 0, 0, { seg: 18 });
      k.mir(() => k.prism([[-0.75, 0.1], [0.55, 0.1], [0.2, 0.62], [-0.55, 0.72]], 0.14, P.camoDk, { at: [0, 0, 0.7] }));
      k.part('gun', [-0.62, 0.62, 0], { el: 0.45, elMax: 0.95 }, () => {
        const tubes = k.tier >= 3 ? [2, 3] : [3, 4], [rows, cols] = tubes;
        const W = 1.86, H = 0.98, L = 2.9;
        k.box(L, H, W, P.camo, L / 2 - 0.62, -0.18, 0, { b: 0.05 });
        for (const x of [-0.3, 0.7, 1.7]) k.box(0.1, H + 0.08, W + 0.08, P.camoDk, x, -0.22, 0, { b: 0.02 });
        k.box(0.62, 0.03, W + 0.02, P.team, 1.2, H - 0.19, 0, { flat: true });
        k.mir(() => k.box(0.62, 0.36, 0.03, P.team, 1.2, 0.12, W / 2 + 0.005, { flat: true }));
        const x1 = L - 0.62, r = Math.min(H / rows, W / cols) * 0.4;
        for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
          const y = -0.18 + H * ((i + 0.5) / rows), z = -W / 2 + W * ((j + 0.5) / cols);
          k.cyl(r * 1.16, 0.06, P.gun, x1 + 0.02, y, z, { axis: 'x', seg: 12, flat: true });
          k.cyl(r, 0.02, P.black, x1 + 0.06, y, z, { axis: 'x', seg: 12, flat: true });
          if (k.hi) { k.lathe([[r * 0.72, 0], [r * 0.4, 0.1], [0, 0.16]], (i + j) % 3 ? P.orange : P.paleM, x1 + 0.02, y, z, { axis: 'x', seg: 8 }); k.cyl(r, 0.03, P.black, -0.64, y, z, { axis: 'x', seg: 10, flat: true }); }
        }
        k.mir(() => k.pipe([[0.55, -0.2, 0.55], [0.3, -0.66, 0.55]], 0.07, P.steel));
        const m = [];
        for (let i = 0; i < 4; i++) m.push(['gun', x1 + 0.3, -0.18 + H * ((1 + (i >> 1)) / 3), W * ((i % 2) * 0.4 - 0.2)]);
        k.muzzle('rocket', m);
      });
    });
  },

  missile_launcher(k) {
    truckWheels(k, [-2.5, -1.3, 0.85, 2.05], 1.12, 0.6, 0.44);
    k.box(6.9, 0.3, 1.0, P.dark, -0.1, 0.72, 0);
    k.prism([[-3.4, 0.9], [2.0, 0.9], [2.0, 1.3], [-3.4, 1.3]], 2.3, P.camo, { b: 0.05 });
    // split cab: two crew cabins with the missile's nose between them
    k.mir(() => {
      k.prism([[2.0, 0.78], [3.52, 0.76], [3.62, 1.3], [3.3, 2.0], [2.06, 2.08], [1.95, 1.9]], 0.72, P.camo, { at: [0, 0, 0.82], b: 0.06 });
      k.at([3.48, 1.64, 0.82], [0, 0, 24], () => k.box(0.04, 0.5, 0.58, P.glass, 0, -0.25, 0, { flat: true }));
      k.box(0.7, 0.4, 0.04, P.glass, 2.72, 1.46, 1.19, { flat: true });
      k.box(0.8, 0.035, 0.6, P.team, 2.62, 2.05, 0.82, { flat: true, r: [0, 0, -3] });
      for (const x of [-2.5, -1.3, 0.85, 2.05]) k.box(1.12, 0.05, 0.44, P.camoDk, x, 1.24, 1.12, { b: 0.02 });
      k.box(0.95, 0.5, 0.4, P.camoDk, -0.22, 0.6, 1.0, { b: 0.05 });
      if (k.hi) { k.pipe([[3.4, 1.75, 1.18], [3.6, 1.85, 1.4]], 0.02, P.gun); k.box(0.06, 0.32, 0.18, P.gun, 3.6, 1.55, 1.42, { flat: true }); k.cyl(0.18, 0.7, P.steel, -0.2, 1.45, 1.06, { axis: 'x', seg: 10 }); k.box(0.7, 0.12, 0.2, P.tarp, 0.8, 1.32, 1.0, { b: 0.05 }); }
      // stabiliser jacks
      k.box(0.26, 0.62, 0.26, P.steel, -3.15, 0.42, 0.95); k.cyl(0.26, 0.07, P.steel, -3.15, 0.36, 0.95, { seg: 10 });
      k.box(0.22, 0.5, 0.22, P.steel, 1.45, 0.5, 1.0);
    });
    k.box(0.12, 0.36, 2.2, P.camoDk, 3.62, 0.66, 0, { b: 0.03 });
    k.box(1.5, 0.5, 0.86, P.camoDk, 2.6, 0.9, 0, { b: 0.05 });
    headlights(k, 3.7, 0.84, 0.86); taillights(k, -3.44, 1.06, 0.95);
    if (k.hi) { k.box(0.22, 0.12, 0.3, P.beacon, 2.2, 2.08, 0.82, { b: 0.03 }); k.antenna(2.05, 2.0, -1.0, 1.9, P.gun, { lean: -0.3 }); k.rail([[-3.3, 1.3, 1.1], [-1.2, 1.3, 1.1]], 0.35, P.gun, { rows: [1] }); k.rail([[-3.3, 1.3, -1.1], [-1.2, 1.3, -1.1]], 0.35, P.gun, { rows: [1] }); }
    // erector: raises the missile for launch
    k.part('rail', [-3.0, 1.42, 0], { erect: 1.06 }, () => {
      k.mir(() => { k.box(5.0, 0.16, 0.14, P.camoDk, 2.3, -0.08, 0.36); k.pipe([[1.7, 0, 0.36], [1.2, -0.5, 0.36]], 0.08, P.steel); });
      for (let i = 0; i < 6; i++) k.box(0.12, 0.12, 0.8, P.camoDk, 0.1 + i * 0.86, -0.05, 0);
      for (const x of [0.6, 2.6, 4.2]) k.prism([[-0.5, 0], [0.5, 0], [0.52, 0.42], [0.36, 0.3], [0.2, 0.14], [-0.2, 0.14], [-0.36, 0.3], [-0.52, 0.42]], 0.16, P.camoLt, { at: [x, 0.02, 0], r: [0, 90, 0] });
      k.box(0.14, 0.95, 1.0, P.gun, -0.12, -0.1, 0, { b: 0.03 });
      k.part('missile', [0.1, 0.56, 0], {}, () => {
        const r = 0.4, body = k.tier >= 3 ? P.camoLt : P.whiteP;
        k.cyl(r * 0.72, 0.22, P.burnt, 0.02, 0, 0, { axis: 'x', r2: r * 0.86, seg: 16 });
        k.cyl(r, 3.5, body, 1.85, 0, 0, { axis: 'x', seg: 18 });
        k.lathe([[r, 0], [r * 0.93, 0.35], [r * 0.7, 0.95], [r * 0.38, 1.45], [r * 0.1, 1.76], [0, 1.82]], P.teamP, 3.6, 0, 0, { axis: 'x', seg: 18 });
        k.cyl(r * 1.02, 0.14, P.team, 2.8, 0, 0, { axis: 'x', seg: 18, flat: true });
        k.cyl(r * 1.02, 0.07, P.dark, 1.3, 0, 0, { axis: 'x', seg: 18, flat: true });
        if (k.hi) { k.box(3.2, 0.07, 0.1, P.paleM, 1.9, r - 0.01, 0, { flat: true }); k.mark([[-0.5, -0.06], [0.5, -0.06], [0.5, 0.06], [-0.5, 0.06]], P.dark, [2.1, 0.0, r + 0.005], 'z', 1); }
        for (let i = 0; i < 4; i++) k.at([0.3, 0, 0], [i * 90 + 45, 0, 0], () => k.wing({ root: [0.5, 0, 0.3], tip: [0.12, 0, 0.82], rc: 0.62, tc: 0.32, th: 0.07, p: P.dark, sharp: true }));
      });
    });
    k.muzzle('ballistic', [['rail', 3.0, 0.56, 0]]);
  },

  repair_medic(k) {
    truckWheels(k, [-1.45, 1.42], 1.0, 0.52, 0.38);
    k.box(4.4, 0.24, 0.9, P.dark, 0, 0.6, 0);
    k.prism([[0.72, 0.76], [2.18, 0.7], [2.42, 1.02], [2.32, 1.3], [1.72, 1.42], [1.34, 2.06], [0.72, 2.1]], 1.96, P.camo, { b: 0.06 });
    k.at([1.58, 1.74, 0], [0, 0, 32], () => k.mir(() => k.box(0.04, 0.62, 0.8, P.glass, 0, -0.3, 0.44, { flat: true })));
    // armoured treatment and workshop box
    k.prism([[-2.3, 0.84], [0.68, 0.84], [0.68, 2.5], [-2.2, 2.5], [-2.34, 2.3]], 2.04, P.whiteP, { b: 0.07 });
    k.box(2.98, 0.3, 2.08, P.teamP, -0.82, 2.02, 0, { b: 0.02 });
    k.mir(() => {
      k.box(0.5, 0.42, 0.04, P.glass, 1.12, 1.42, 0.98, { flat: true });
      for (const [w, h] of [[0.86, 0.28], [0.28, 0.86]]) k.box(w, h, 0.03, P.medic, -0.85, 1.46, 1.035, { mid: true, flat: true });
      k.box(1.02, 0.05, 0.4, P.camoDk, 1.42, 1.1, 0.98); k.box(1.02, 0.05, 0.4, P.camoDk, -1.45, 1.1, 1.0);
      k.box(0.75, 0.36, 0.3, P.camoDk, 0.0, 0.5, 0.92, { b: 0.04 });
      if (k.hi) { k.pipe([[1.6, 1.5, 0.95], [1.78, 1.6, 1.16]], 0.02, P.gun); k.box(0.05, 0.24, 0.16, P.gun, 1.78, 1.46, 1.18, { flat: true }); k.box(0.26, 0.12, 0.16, P.beacon, 0.98, 2.1, 0.6, { b: 0.03 }); k.rail([[-2.1, 2.5, 0.9], [0.5, 2.5, 0.9]], 0.18, P.gun, { rows: [1] }); }
    });
    for (const [w, d] of [[1.0, 0.32], [0.32, 1.0]]) k.box(w, 0.03, d, P.medic, -1.1, 2.505, 0, { flat: true });
    headlights(k, 2.42, 0.96, 0.68); taillights(k, -2.38, 0.95, 0.85);
    k.box(0.12, 0.26, 1.8, P.camoDk, 2.42, 0.6, 0, { b: 0.03 });
    if (k.hi) { k.box(0.5, 0.05, 0.9, P.grille, 1.95, 1.36, 0, { r: [0, 0, -12], flat: true }); k.box(0.05, 1.3, 0.78, P.whiteS, -2.36, 1.0, 0.42, { b: 0.02 }); k.box(0.05, 1.3, 0.78, P.whiteS, -2.36, 1.0, -0.42, { b: 0.02 }); }
    // repair crane folded over the roof
    k.part('arm', [0.35, 2.52, -0.55], { sway: 0.5 }, () => {
      k.cyl(0.18, 0.26, P.yellow, 0, 0, 0, { seg: 12 });
      k.box(2.1, 0.17, 0.17, P.yellow, -0.95, 0.3, 0, { r: [0, 0, -7], b: 0.03 });
      k.pipe([[-0.1, 0.18, 0], [-0.9, 0.36, 0]], 0.045, P.steel);
      k.pipe([[-1.98, 0.38, 0], [-1.98, 0.08, 0]], 0.015, P.gun); k.box(0.1, 0.12, 0.08, P.gun, -1.98, 0.0, 0);
    });
  },

  builder(k) {
    // tracked combat engineer: dozer blade in front, digging arm on a turning cab
    runningGear(k, { x0: -1.9, x1: 1.75, z: 0.98, w: 0.6, h: 0.86, n: 5, r: 0.29, up: 2 });
    k.box(3.1, 0.5, 1.34, P.dark, -0.05, 0.42, 0, { b: 0.05 });
    k.mir(() => { k.box(3.5, 0.08, 0.66, P.yellow, -0.05, 0.9, 0.98, { b: 0.02 }); k.box(1.5, 0.16, 0.16, P.yellow, 1.75, 0.4, 0.7, { b: 0.03 }); k.pipe([[1.0, 0.8, 0.52], [2.1, 0.52, 0.52]], 0.07, P.steel); });
    k.prism([[0.05, 0.02], [0.2, 0.0], [0.06, 0.3], [0.03, 0.62], [0.12, 0.92], [0.02, 0.9], [-0.1, 0.62], [-0.08, 0.3]], 2.8, P.steelP, { at: [2.42, 0.04, 0], b: 0.02 });
    k.box(0.1, 0.07, 2.8, P.hazard, 2.45, 0.92, 0, { flat: true });
    k.part('turret', [-0.35, 0.96, 0], {}, () => {
      k.cyl(0.66, 0.12, P.gun, 0, 0, 0, { seg: 18 });
      k.box(2.5, 0.2, 1.86, P.yellow, -0.12, 0.12, 0, { b: 0.05 });
      // engine housing and counterweight
      k.box(1.1, 0.78, 1.8, P.yellow, -0.92, 0.3, 0, { b: 0.09, top: [0.92, 0.96] });
      k.lathe([[0.93, 0], [0.93, 0.8]], P.dark, -1.0, 0.24, 0, { a0: Math.PI * 0.72, arc: Math.PI * 0.56, seg: 10, double: true });
      k.box(0.62, 0.03, 1.5, P.team, -0.9, 1.085, 0, { flat: true });
      k.mir(() => { k.box(0.6, 0.4, 0.03, P.grille, -0.95, 0.46, 0.905, { flat: true }); });
      k.pipe([[-0.7, 1.05, -0.62], [-0.7, 1.45, -0.62], [-0.78, 1.52, -0.62]], 0.055, P.burnt);
      // cab with big windows
      k.prism([[-0.3, 0.3], [0.98, 0.3], [1.12, 0.86], [0.86, 1.64], [-0.28, 1.64]], 0.86, P.glassLt, { at: [0, 0, 0.46], b: 0.03 });
      for (const [x, y, w, h, r] of [[-0.28, 0.3, 0.09, 1.34, 0], [0.98, 0.86, 0.09, 0.86, 18], [0.4, 0.3, 0.07, 1.34, 0]]) k.mir((s) => { if (s > 0) for (const z of [0.045, 0.875]) k.box(w, h, 0.05, P.yellow, x + (r ? -0.02 : 0), y, z, { r: [0, 0, r], flat: true }); });
      k.box(1.3, 0.09, 0.96, P.yellow, 0.28, 1.63, 0.46, { b: 0.03 }); k.box(1.36, 0.34, 0.9, P.yellow, 0.34, 0.24, 0.46, { b: 0.04 });
      if (k.hi) { k.box(0.24, 0.14, 0.2, P.beacon, 0.0, 1.72, 0.46, { b: 0.03 }); k.box(0.1, 0.12, 0.6, P.lens, 0.92, 1.62, 0.46, { flat: true }); }
      k.box(1.2, 0.03, 0.6, P.team, 0.24, 1.725, 0.46, { flat: true });
      // digging arm
      k.part('arm', [0.75, 0.42, -0.42], { sway: 0.55 }, () => {
        k.at([0, 0, 0], [0, 0, 52], () => { k.box(1.7, 0.28, 0.24, P.yellow, 0.8, -0.14, 0, { b: 0.05, top: [0.85, 1] }); k.pipe([[0.15, -0.28, 0.0], [1.0, -0.2, 0]], 0.05, P.steel); });
        k.at([1.02, 1.3, 0], [0, 0, -26], () => { k.box(1.5, 0.24, 0.22, P.yellow, 0.68, -0.12, 0, { b: 0.05 }); k.pipe([[-0.3, 0.16, 0], [0.6, 0.2, 0]], 0.045, P.steel); });
        k.at([2.24, 0.72, 0], [0, 0, -88], () => { k.box(0.62, 0.2, 0.18, P.yellow, 0.24, -0.1, 0, { b: 0.04 }); });
        k.prism([[-0.12, 0.02], [0.32, 0.12], [0.42, -0.22], [0.2, -0.5], [-0.14, -0.44], [-0.3, -0.16]], 0.6, P.steelP, { at: [2.16, 0.12, 0], b: 0.03 });
        if (k.hi) for (let i = 0; i < 4; i++) k.box(0.16, 0.07, 0.08, P.gun, 2.02, -0.32, -0.22 + i * 0.15, { r: [0, 0, 24], flat: true });
      });
    });
    headlights(k, 1.55, 0.78, 0.5, 0.08);
  },

  soldiers(k) {
    // a fire team: rifles, a machine gunner, a rocket launcher and the leader
    const team = [[1.0, 0.15, 0, 'rifle'], [0.1, 1.0, -14, 'mg'], [-0.05, -0.95, 12, 'rifle'], [-1.0, 0.45, -6, 'launcher'], [-1.15, -0.6, 8, 'rifle']];
    const n = k.tier === 1 ? 4 : 5;
    k.meta.muzzles.gun = [];
    team.slice(0, n).forEach(([x, z, yaw, kind], i) => k.at([x, 0, z], [0, yaw, 0], () => {
      for (const s of [1, -1]) k.swing(0, 0.68, (s > 0 ? 0 : 1) + (i % 2 ? 1 : 0), () => {
        k.pipe([[0, 0.72, s * 0.09], [0.035, 0.4, s * 0.1], [0, 0.12, s * 0.105]], [0.098, 0.082, 0.062], P.cloth, { seg: 7 });
        k.box(0.26, 0.12, 0.12, P.boot, 0.045, 0, s * 0.105, { b: 0.03 });
        if (k.hi) k.box(0.09, 0.1, 0.12, P.vest, 0.07, 0.36, s * 0.1, { b: 0.03 });
      });
      // torso, armour vest, pouches, pack
      k.box(0.26, 0.24, 0.34, P.cloth, 0, 0.64, 0, { b: 0.06 });
      k.box(0.31, 0.46, 0.42, P.vest, 0.01, 0.8, 0, { b: 0.08, top: [0.9, 1.08] });
      k.box(0.2, 0.42, 0.34, P.tarp, -0.23, 0.82, 0, { b: 0.07 });
      if (k.hi) { for (const q of [-0.12, 0, 0.12]) k.box(0.09, 0.14, 0.1, P.camoDk, 0.18, 0.84, q, { b: 0.02 }); k.cyl(0.07, 0.36, P.tarp, -0.23, 1.28, 0, { axis: 'z', seg: 8 }); }
      // team shoulder patches and helmet band
      k.mir(() => k.box(0.17, 0.14, 0.05, P.team, 0, 1.08, 0.25, { b: 0.02 }));
      k.ball(0.115, P.skin, 0.02, 1.42, 0, { s: [1, 1.15, 0.92] });
      k.ball(0.165, P.cloth, -0.005, 1.44, 0, { s: [1.12, 0.98, 1], half: true });
      k.cyl(0.182, 0.05, P.team, -0.005, 1.425, 0, { seg: 12, flat: true });
      if (k.hi) k.box(0.05, 0.07, 0.17, P.glass, 0.115, 1.38, 0, { b: 0.02 });
      // arms hold the weapon
      k.pipe([[0, 1.14, 0.25], [0.16, 0.94, 0.27], [0.36, 1.0, 0.13]], [0.068, 0.06, 0.046], P.cloth, { seg: 6 });
      k.pipe([[0, 1.14, -0.25], [0.1, 0.92, -0.24], [0.22, 0.97, 0.0]], [0.068, 0.06, 0.046], P.cloth, { seg: 6 });
      const gy = 1.04;
      if (kind === 'launcher') {
        k.cyl(0.075, 1.3, P.camoDk, 0.06, 1.33, 0.2, { axis: 'x', seg: 10 });
        k.cyl(0.1, 0.18, P.gun, -0.62, 1.33, 0.2, { axis: 'x', seg: 10, r2: 0.07 });
        k.lathe([[0.075, 0], [0.11, 0.1], [0.03, 0.34], [0, 0.36]], P.orange, 0.7, 1.33, 0.2, { axis: 'x', seg: 10 });
        k.box(0.1, 0.16, 0.05, P.gun, 0.2, 1.14, 0.2);
      } else {
        const long = kind === 'mg';
        k.box(0.4, 0.1, 0.055, P.gun, 0.28, gy - 0.05, 0.07, { b: 0.015 });
        k.box(0.22, 0.12, 0.045, P.dark, 0.02, gy - 0.08, 0.07, { b: 0.015 });
        k.pipe([[0.46, gy, 0.07], [long ? 0.98 : 0.82, gy, 0.07]], long ? 0.028 : 0.02, P.gun);
        k.box(0.06, 0.17, 0.045, P.gun, 0.24, gy - 0.2, 0.07, { r: [0, 0, 12], flat: true });
        if (k.hi) { k.box(0.13, 0.06, 0.04, P.gun, 0.24, gy + 0.05, 0.07, { flat: true }); if (long) k.box(0.13, 0.14, 0.13, P.camoDk, 0.3, gy - 0.18, 0.14, { b: 0.03 }); }
        k.meta.muzzles.gun.push(['body', x + Math.cos(-yaw / 57.3) * 0.9, gy, z + Math.sin(-yaw / 57.3) * 0.9]);
      }
      if (i === 0 && k.hi) k.antenna(-0.3, 1.2, 0.12, 0.9, P.gun, { lean: -0.1, t: 0.014 });
    }, 1.08));
  },
};

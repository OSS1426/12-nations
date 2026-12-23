// Aircraft. y = 0 is the middle of the fuselage; they fly nose to +X.

import { P, SHAPES } from './palette.js';

const plume = (k, name, x, y, z, r, len, hue = 1, power = 0.5) => k.fx(name, 'plume', SHAPES.plume, [x, y, z], [len, r, r], { power, hue, jet: true });

// Turbofan in a round pod, hung from the wing. x is the front lip.
function podEngine(k, x, y, z, r, len, { p = P.airLt, band = P.team, pylon = 0.4 } = {}) {
  k.lathe([[r * 0.72, 0], [r * 0.98, len * 0.32], [r * 1.02, len * 0.62], [r * 0.93, len * 0.94], [r * 0.86, len]], p, x - len, y, z, { axis: 'x', seg: 18 });
  k.lathe([[r * 0.86, 0], [r * 0.93, 0.035], [r * 0.86, 0.06], [r * 0.78, 0.0]], P.steel, x - 0.01, y, z, { axis: 'x', seg: 18 });
  k.cyl(r * 0.8, 0.03, P.black, x - 0.06, y, z, { axis: 'x', seg: 14, flat: true });
  if (k.hi) { for (let i = 0; i < 10; i++) k.at([x - 0.03, y, z], [i * 36, 0, 0], () => k.box(0.03, r * 0.72, 0.045, P.gun, 0, 0.02, 0, { r: [0, 28, 0], flat: true })); k.lathe([[r * 0.24, 0], [r * 0.14, 0.09], [0, 0.13]], P.paleM, x - 0.04, y, z, { axis: 'x', seg: 10 }); }
  k.cyl(r * 0.52, 0.3, P.burnt, x - len - 0.08, y, z, { axis: 'x', seg: 12, r2: r * 0.68 }); k.lathe([[0.01, 0], [r * 0.3, 0.26]], P.burnt, x - len - 0.32, y, z, { axis: 'x', seg: 10 });
  k.cyl(r * 1.03, 0.1, band, x - len * 0.32, y, z, { axis: 'x', seg: 18, flat: true });
  if (pylon) k.prism([[-len * 1.0, 0], [-len * 0.2, 0], [-len * 0.55, pylon], [-len * 1.25, pylon]], 0.1, p, { at: [x, y + r * 0.85, z], b: 0.02 });
}

const navLights = (k, x, y, z) => { if (k.hi) { k.ball(0.055, P.red, x, y, z, { seg: 6 }); k.ball(0.055, P.green, x, y, -z, { seg: 6 }); } };

function airMissile(k, x, y, z, len = 1.1, r = 0.055, nose = P.paleM) {
  k.cyl(r, len, P.whiteS, x, y, z, { axis: 'x', seg: 8 });
  k.lathe([[r, 0], [r * 0.6, r * 2], [0, r * 3.4]], nose, x + len / 2, y, z, { axis: 'x', seg: 8 });
  if (k.hi) for (let i = 0; i < 4; i++) k.at([x, y, z], [45 + i * 90, 0, 0], () => { k.box(0.16, 0.13, 0.015, P.airDk, -len * 0.4, r * 0.8, 0, { flat: true }); k.box(0.09, 0.1, 0.015, P.airDk, len * 0.22, r * 0.8, 0, { flat: true }); });
}

function airliner(k, { r, x0, x1, p, belly, nose = 1 }) {
  // smooth tube with a tucked-up tail and rounded nose
  k.loft([
    { x: x0, y: r * 0.55, w: 0.05, h: 0.05 }, { x: x0 + 0.9, y: r * 0.4, w: r * 0.36, h: r * 0.38 }, { x: x0 + 2.1, y: r * 0.14, w: r * 0.8, h: r * 0.82 }, { x: x0 + 3.1, y: 0, w: r, h: r },
    { x: x1 - 1.35 * nose, y: 0, w: r, h: r }, { x: x1 - 0.86 * nose, y: -r * 0.05, w: r * 0.91, h: r * 0.9 }, { x: x1 - 0.6 * nose, y: -r * 0.1, w: r * 0.8, h: r * 0.78 }, { x: x1 - 0.28 * nose, y: -r * 0.17, w: r * 0.6, h: r * 0.56 }, { x: x1 - 0.06, y: -r * 0.26, w: r * 0.27, h: r * 0.25 }, { x: x1, y: -r * 0.28, w: 0.03, h: 0.03 },
  ], p, { seg: 22, crease: 60, pick: (i, u) => (i === 5 && u > 0.07 && u < 0.41 && !(k.hi && Math.abs(u - 0.227) < 0.02) ? P.glass : belly && u > 0.56 && u < 0.94 ? belly : null) });
}

export const AIR = {
  fighter(k) {
    const t = k.tier, main = t === 3 ? P.airDk : P.air;
    k.meta.ground = false;
    // blended fuselage: flat-sided with intakes at the shoulders
    k.loft([
      { x: -2.35, y: 0, w: t === 1 ? 0.32 : 0.5, h: 0.24, e: 3 }, { x: -1.5, y: 0.02, w: t === 1 ? 0.4 : 0.58, h: 0.3, e: 3 }, { x: -0.2, y: 0.02, w: 0.56, h: 0.33, e: 3 }, { x: 0.8, y: 0.04, w: 0.42, h: 0.34, e: 2.6 },
      { x: 1.7, y: 0.05, w: 0.29, h: 0.31 }, { x: 2.5, y: 0.02, w: 0.2, h: 0.21 }, { x: 3.25, y: -0.02, w: 0.1, h: 0.1 }, { x: 3.75, y: -0.04, w: 0.015, h: 0.015 },
    ], main, { seg: 16, crease: 48, pick: (i, u, y, x) => (x > 2.7 ? P.stealthDk : null) });
    // canopy
    k.loft([{ x: 0.35, y: 0.3, w: 0.03, h: 0.02 }, { x: 0.75, y: 0.3, w: 0.19, h: 0.2 }, { x: 1.35, y: 0.28, w: 0.215, h: 0.27 }, { x: 1.95, y: 0.22, w: 0.17, h: 0.2 }, { x: 2.35, y: 0.18, w: 0.03, h: 0.03 }], P.canopy, { seg: 14, crease: 60 });
    if (k.hi) { k.pipe([[1.62, 0.28, 0.2], [1.6, 0.5, 0.1], [1.6, 0.525, 0], [1.6, 0.5, -0.1], [1.62, 0.28, -0.2]], 0.018, main); k.pipe([[3.75, -0.04, 0], [4.05, -0.045, 0]], 0.014, P.steel); }
    k.mir(() => {
      // intakes, wings, tails
      k.prism([[-0.6, -0.22], [1.05, -0.2], [0.86, 0.2], [-0.6, 0.2]], 0.3, main, { at: [0, 0, 0.5], b: 0.03 }); k.box(0.03, 0.34, 0.22, P.black, 0.955, -0.18, 0.5, { r: [0, 0, 25], flat: true });
      k.wing({ root: [1.15, 0.06, 0.5], tip: [0.55, 0.06, 0.95], rc: 2.6, tc: 1.9, th: 0.045, p: main, sharp: true });
      k.wing({ root: [0.75, 0.05, 0.55], tip: [-1.05, 0.04, 2.7], rc: 2.5, tc: 0.62, th: 0.055, tth: 0.05, p: main, le: P.airLt, te: P.airDk, sharp: true });
      // team colour panels across the wings
      k.at([0, 0.012, 0], [0, 0, 0], () => k.mark([[-1.05, -1.42], [-0.32, -1.42], [-0.86, -2.06], [-1.32, -2.06]], P.team, [0, 0.115, 0], 'y', 1));
      if (t >= 3) k.wing({ root: [2.0, 0.12, 0.26], tip: [1.4, 0.16, 1.02], rc: 0.78, tc: 0.32, th: 0.06, p: main, sharp: true });
      k.wing({ root: [-1.35, 0.0, 0.5], tip: [-2.15, -0.02, 1.55], rc: 1.15, tc: 0.45, th: 0.05, p: main, sharp: true });
      if (t >= 2) { k.at([-0.95, 0.2, 0.44], [t === 3 ? 24 : 14, 0, 0], () => { k.wing({ root: [0, 0, 0], tip: [-0.95, 1.15, 0], rc: 1.35, tc: 0.55, th: 0.055, p: main, sharp: true }); k.wing({ root: [-0.62, 0.75, 0], tip: [-0.955, 1.155, 0], rc: 0.84, tc: 0.56, th: 0.075, p: P.team, sharp: true }); }); }
      // weapons
      airMissile(k, -1.22, 0.05, 2.76, 1.05, 0.045); airMissile(k, -0.72, -0.17, 1.9, 1.15, 0.055); if (t >= 2) airMissile(k, -0.42, -0.19, 1.32, 1.3, 0.065, P.gun);
      if (k.hi) for (const [x, z] of [[-0.8, 1.9], [-0.5, 1.32]]) k.box(0.5, 0.12, 0.05, main, x, -0.12, z, { flat: true });
      // nozzles
      if (t >= 2) { k.lathe([[0.17, 0], [0.215, 0.2], [0.23, 0.42]], P.burnt, -2.68, 0, 0.255, { axis: 'x', seg: 14, double: true, inner: P.black }); k.cyl(0.14, 0.02, P.hot, -2.36, 0, 0.255, { axis: 'x', seg: 10, flat: true }); }
    });
    navLights(k, -1.0, 0.05, 2.62);
    if (t === 1) { k.fin({ x: -0.85, y: 0.25, h: 1.35, rc: 1.45, tc: 0.6, sweep: 0.95, th: 0.06, p: main, tipP: P.team }); k.lathe([[0.22, 0], [0.27, 0.2], [0.3, 0.45]], P.burnt, -2.72, 0, 0, { axis: 'x', seg: 14, double: true, inner: P.black }); plume(k, 'plume1', -2.6, 0, 0, 0.2, 1.9); } else { plume(k, 'plume1', -2.6, 0, 0.255, 0.16, 1.7); plume(k, 'plume2', -2.6, 0, -0.255, 0.16, 1.7); }
    k.box(1.0, 0.02, 0.24, P.team, -0.6, 0.345, 0, { flat: true });
    k.muzzle('missile', [['body', 0.2, -0.3, 1.85], ['body', 0.2, -0.3, -1.85], ['body', 0.5, -0.3, 1.3], ['body', 0.5, -0.3, -1.3]]); k.muzzle('gun', [['body', 2.6, 0.12, 0.2]]);
    k.spot('trails', [[-1.6, 0.05, 2.7], [-1.6, 0.05, -2.7]]);
  },

  tanker(k) {
    k.meta.ground = false;
    airliner(k, { r: 0.68, x0: -5.4, x1: 5.5, p: P.airW, belly: P.airLt });
    k.box(6.4, 0.11, 0.02, P.team, 0.6, 0.12, 0.672, { flat: true }); k.box(6.4, 0.11, 0.02, P.team, 0.6, 0.12, -0.672, { flat: true });
    k.mir((s) => {
      k.wing({ root: [1.55, -0.32, 0.4], tip: [-1.7, 0.12, 5.4], rc: 2.5, tc: 0.75, th: 0.12, tth: 0.1, p: P.airLt, le: P.steel, te: P.air }); k.wing({ root: [-1.72, 0.12, 5.38], tip: [-2.25, 0.62, 5.62], rc: 0.72, tc: 0.32, th: 0.1, p: P.team });
      k.prism([[1.9, -0.6], [1.2, -0.2], [-1.3, -0.2], [-1.7, -0.58]], 0.5, P.airLt, { at: [0, 0, 0.36], b: 0.08 });
      podEngine(k, 1.5, -0.72, 1.85, 0.32, 1.35); podEngine(k, 0.45, -0.52, 3.35, 0.32, 1.35);
      k.wing({ root: [-3.7, 0.3, 0.2], tip: [-4.75, 0.46, 2.0], rc: 1.3, tc: 0.52, th: 0.1, p: P.airLt });
      // hose pods under the wing tips
      k.cyl(0.13, 0.95, P.airDk, -1.2, -0.12, 4.6, { axis: 'x', seg: 10 }); k.lathe([[0.13, 0], [0, 0.24]], P.airDk, -0.72, -0.12, 4.6, { axis: 'x', seg: 10 }); if (k.hi) k.lathe([[0.16, 0], [0.05, 0.16]], P.paleM, -1.86, -0.12, 4.6, { axis: 'x', seg: 10, double: true });
      if (k.hi) for (let i = 0; i < 9; i++) k.box(0.13, 0.1, 0.02, P.glass, 3.4 - i * 0.34, 0.26, 0.655, { flat: true, r: [-20, 0, 0] });
      k.roundel(0.3, [-1.0, 0.16, 2.9 * 1], 'y', 1, P.team, P.whiteS);
    });
    navLights(k, -2.2, 0.62, 5.62);
    k.fin({ x: -3.1, y: 0.5, h: 1.95, rc: 1.9, tc: 0.75, sweep: 1.35, p: P.airW, tipP: P.team });
    // refuelling boom, hinged below the tail
    k.part('boom', [-3.6, -0.42, 0], { boom: 1 }, () => { k.at([0, 0, 0], [0, 0, 17], () => { k.box(2.3, 0.13, 0.13, P.airDk, -1.15, -0.06, 0, { b: 0.03 }); k.pipe([[-2.2, 0, 0], [-3.0, 0, 0]], 0.035, P.yellow); k.mir(() => k.wing({ root: [-1.5, 0, 0.05], tip: [-1.7, 0.18, 0.5], rc: 0.36, tc: 0.26, th: 0.1, p: P.team })); }); });
    k.spot('boom', [-6.4, -1.3, 0]);
  },

  aewc(k) {
    k.meta.ground = false;
    airliner(k, { r: 0.64, x0: -5.1, x1: 5.1, p: P.air, belly: P.airLt });
    k.mir(() => {
      k.wing({ root: [1.4, -0.3, 0.38], tip: [-1.35, 0.14, 5.0], rc: 2.3, tc: 0.72, th: 0.12, tth: 0.1, p: P.air, le: P.steel, te: P.airDk });
      k.prism([[1.7, -0.56], [1.1, -0.18], [-1.2, -0.18], [-1.6, -0.54]], 0.48, P.air, { at: [0, 0, 0.34], b: 0.08 });
      podEngine(k, 1.55, -0.74, 1.95, 0.38, 1.5, { p: P.airLt });
      k.wing({ root: [-3.45, 0.28, 0.2], tip: [-4.4, 0.42, 1.85], rc: 1.2, tc: 0.5, th: 0.1, p: P.air });
      k.box(5.0, 0.09, 0.02, P.team, 0.5, 0.1, 0.632, { flat: true });
      if (k.hi) { for (let i = 0; i < 5; i++) k.box(0.13, 0.1, 0.02, P.glass, 2.6 - i * 0.6, 0.27, 0.61, { flat: true, r: [-22, 0, 0] }); k.box(1.4, 0.24, 0.1, P.paleM, 2.0, -0.32, 0.56, { b: 0.04, r: [24, 0, 0] }); k.antenna(1.2, 0.6, 0, 0.4, P.airDk); }
      k.roundel(0.3, [-0.7, 0.15, 2.9], 'y', 1, P.team, P.whiteS);
    });
    navLights(k, -1.6, 0.16, 5.0);
    k.fin({ x: -2.9, y: 0.48, h: 1.85, rc: 1.8, tc: 0.75, sweep: 1.25, p: P.air, tipP: P.team });
    // pylons and turning radar disc
    k.mir(() => k.at([-0.75, 0.5, 0.26], [-14, 0, 0], () => k.prism([[-0.35, 0], [0.4, 0], [0.2, 0.92], [-0.35, 0.92]], 0.1, P.airDk, { b: 0.02 })));
    k.part('dome', [-0.8, 1.52, 0], { spin: 1.1 }, () => {
      k.lathe([[0, -0.2], [1.0, -0.19], [1.7, -0.11], [1.95, 0.0], [1.7, 0.12], [1.0, 0.2], [0, 0.22]], P.airDk, 0, 0, 0, { seg: 30, crease: 50 });
      k.box(3.72, 0.03, 0.52, P.whiteS, 0, 0.165, 0, { flat: true }); k.box(1.0, 0.035, 0.53, P.team, 0, 0.17, 0, { flat: true });
      k.lathe([[1.78, -0.075], [1.975, 0.0], [1.78, 0.085]], P.whiteS, 0, 0, 0, { seg: 30, a0: -0.35, arc: 0.7 }); k.lathe([[1.78, -0.075], [1.975, 0.0], [1.78, 0.085]], P.whiteS, 0, 0, 0, { seg: 30, a0: 2.79, arc: 0.7 });
    });
  },

  airlifter(k) {
    k.meta.ground = false;
    const p = P.airDk;
    // deep cargo body with an upswept rear ramp
    k.loft([
      { x: -5.2, y: 0.62, w: 0.12, h: 0.16 }, { x: -4.2, y: 0.5, w: 0.42, h: 0.4 }, { x: -2.6, y: 0.14, w: 0.84, h: 0.78, e: 2.4 }, { x: -1.4, y: 0, w: 0.98, h: 0.93, e: 2.4 }, { x: 2.9, y: 0, w: 0.98, h: 0.93, e: 2.4 },
      { x: 3.9, y: -0.06, w: 0.88, h: 0.8, e: 2.2 }, { x: 4.32, y: -0.11, w: 0.76, h: 0.68, e: 2.1 }, { x: 4.7, y: -0.2, w: 0.6, h: 0.54 }, { x: 5.12, y: -0.3, w: 0.3, h: 0.28 }, { x: 5.28, y: -0.32, w: 0.03, h: 0.03 },
    ], p, { seg: 20, crease: 55, pick: (i, u) => (i === 5 && u > 0.05 && u < 0.44 && !(k.hi && Math.abs(u - 0.25) < 0.02) ? P.glass : null) });
    k.mir(() => {
      k.prism([[1.9, -0.86], [1.4, -0.38], [-1.4, -0.38], [-1.9, -0.84]], 0.42, P.air, { at: [0, 0, 0.98], b: 0.1 }); // wheel fairing
      k.wing({ root: [1.75, 0.84, 0.1], tip: [-0.75, 0.6, 5.6], rc: 2.3, tc: 0.85, th: 0.13, tth: 0.1, p, le: P.steel, te: P.air });
      k.box(1.0, 0.03, 0.9, P.team, -0.36, 0.93, 3.3, { r: [-2.6, 24, 0], flat: true });
      for (const [x, z] of [[1.75, 1.75], [1.0, 3.45]]) { k.lathe([[0.12, 0], [0.24, 0.35], [0.27, 1.0], [0.2, 1.42]], P.air, x - 0.9, 0.62, z, { axis: 'x', seg: 14 }); k.lathe([[0.2, 0], [0.12, 0.2], [0, 0.3]], P.steel, x + 0.54, 0.62, z, { axis: 'x', seg: 12 }); k.cyl(0.1, 0.14, P.burnt, x - 0.94, 0.56, z, { axis: 'x', seg: 8 }); k.fx(`prop${z < 2 ? 1 : 2}${k.flip ? 'b' : 'a'}`, 'disc', SHAPES.prop, [x + 0.6, 0.62, z * (k.flip ? -1 : 1)], [1, 0.95, 0.95], { power: 1, hue: 6 }); if (k.hi) for (let i = 0; i < 6; i++) k.at([x + 0.6, 0.62, z], [i * 60, 0, 0], () => k.box(0.03, 0.86, 0.1, P.dark, 0, 0.08, 0, { r: [0, 30, 0], flat: true })); }
      k.wing({ root: [-3.8, 2.5, 0.05], tip: [-4.75, 2.6, 2.1], rc: 1.25, tc: 0.6, th: 0.1, p });
      if (k.hi) { k.box(0.5, 1.0, 0.03, P.airDk, 2.6, -0.5, 0.985, { flat: true }); for (let i = 0; i < 4; i++) k.cyl(0.09, 0.03, P.glass, 1.8 - i * 0.7, 0.32, 0.96, { axis: 'z', seg: 8, flat: true }); }
      k.box(3.8, 0.12, 0.02, P.team, 0.7, 0.02, 0.985, { flat: true });
    });
    navLights(k, -1.2, 0.62, 5.6);
    k.fin({ x: -2.7, y: 0.7, h: 1.9, rc: 1.95, tc: 1.2, sweep: 1.1, p, tipP: P.team }); k.lathe([[0.02, 0], [0.16, 0.5], [0.05, 1.5]], p, -5.05, 2.56, 0, { axis: 'x', seg: 10 });
    k.box(1.7, 0.05, 1.1, P.hazard, -3.35, -0.3, 0, { r: [0, 0, -24], flat: true });
    k.spot('ramp', [-3.6, -0.6, 0]);
  },

  drone(k) {
    k.meta.ground = false;
    k.loft([{ x: -1.55, y: 0.03, w: 0.12, h: 0.13 }, { x: -0.6, y: 0.02, w: 0.2, h: 0.2 }, { x: 0.7, y: 0.02, w: 0.21, h: 0.22 }, { x: 1.25, y: 0.1, w: 0.25, h: 0.27 }, { x: 1.75, y: 0.07, w: 0.18, h: 0.2 }, { x: 2.0, y: 0.03, w: 0.03, h: 0.03 }], P.airLt, { seg: 14, crease: 60 });
    k.mir(() => {
      k.wing({ root: [0.42, 0.1, 0.12], tip: [0.14, 0.22, 3.7], rc: 0.78, tc: 0.32, th: 0.12, p: P.airLt, te: P.air }); k.box(0.42, 0.02, 0.55, P.team, -0.03, 0.205, 2.35, { r: [-2, 4, 0], flat: true });
      k.at([-1.15, 0.05, 0.08], [48, 0, 0], () => k.wing({ root: [0.1, 0, 0], tip: [-0.3, 0.98, 0], rc: 0.62, tc: 0.34, th: 0.1, p: P.airLt })); k.at([-1.35, 0.5, 0.58], [48, 0, 0], () => k.wing({ root: [0.02, 0, 0], tip: [-0.1, 0.32, 0], rc: 0.46, tc: 0.35, th: 0.13, p: P.team }));
      airMissile(k, 0.22, -0.13, 0.95, 0.82, 0.055, P.gun); airMissile(k, 0.18, -0.11, 1.35, 0.82, 0.055, P.gun); if (k.hi) { k.box(0.3, 0.16, 0.04, P.airDk, 0.18, -0.08, 0.95, { flat: true }); k.box(0.3, 0.16, 0.04, P.airDk, 0.14, -0.06, 1.35, { flat: true }); k.pipe([[0.5, -0.1, 0.12], [0.4, -0.55, 0.42]], 0.02, P.steel); k.wheel(0.09, 0.06, 0.4, -0.56, 0.44, P.tyre, P.steel, { bolts: 0 }); }
    });
    k.at([-1.15, -0.1, 0], [0, 0, 0], () => k.wing({ root: [0.1, 0, 0], tip: [-0.22, -0.62, 0], rc: 0.5, tc: 0.28, th: 0.1, p: P.airLt }));
    // camera ball
    k.cyl(0.1, 0.1, P.airDk, 1.28, -0.26, 0); k.part('sensor', [1.28, -0.32, 0], { spin: 0.4 }, () => { k.ball(0.16, P.gun, 0, 0, 0); k.cyl(0.075, 0.05, P.amberGlass, 0.13, -0.03, 0, { axis: 'x', seg: 10 }); });
    k.cyl(0.09, 0.16, P.gun, -1.62, 0.03, 0, { axis: 'x' }); k.fx('prop', 'disc', SHAPES.prop, [-1.72, 0.03, 0], [1, 0.58, 0.58], { power: 1, hue: 3 }); if (k.hi) for (let i = 0; i < 3; i++) k.at([-1.72, 0.03, 0], [i * 120, 0, 0], () => k.box(0.02, 0.55, 0.08, P.dark, 0, 0, 0, { r: [0, 30, 0], flat: true }));
    navLights(k, 0.0, 0.22, 3.7); if (k.hi) k.antenna(0.0, 0.2, 0, 0.35, P.airDk);
    k.muzzle('missile', [['body', 0.6, -0.25, 0.95], ['body', 0.6, -0.25, -0.95], ['body', 0.6, -0.25, 1.35], ['body', 0.6, -0.25, -1.35]]);
  },

  helicopter(k) {
    k.meta.ground = false;
    const t = k.tier;
    // slim two-seat gunship: stepped canopy, stub wings, chin gun
    k.loft([
      { x: -4.6, y: 0.42, w: 0.1, h: 0.14 }, { x: -2.6, y: 0.3, w: 0.2, h: 0.24 }, { x: -1.25, y: 0.12, w: 0.46, h: 0.52, e: 2.6 }, { x: 0.3, y: 0.02, w: 0.56, h: 0.62, e: 2.8 }, { x: 1.3, y: -0.08, w: 0.5, h: 0.52, e: 2.6 },
      { x: 2.3, y: -0.22, w: 0.4, h: 0.36, e: 2.4 }, { x: 3.0, y: -0.3, w: 0.22, h: 0.2 }, { x: 3.25, y: -0.32, w: 0.03, h: 0.03 },
    ], P.camo, { seg: 16, crease: 46 });
    // two stepped cockpits with frames
    k.prism([[0.55, 0.3], [1.55, 0.18], [1.5, 0.66], [1.05, 0.88], [0.55, 0.84]], 0.62, P.canopy, { b: 0.06, taper: (x, y) => (y > 0.5 ? 0.72 : 1) }); k.prism([[1.5, -0.02], [2.62, -0.18], [2.3, 0.22], [1.95, 0.42], [1.5, 0.44]], 0.58, P.canopy, { b: 0.06, taper: (x, y) => (y > 0.2 ? 0.7 : 1) });
    if (k.hi) k.mir(() => { for (const [a, b] of [[[1.52, 0.18, 0.31], [1.48, 0.66, 0.23]], [[1.03, 0.25, 0.315], [1.04, 0.87, 0.225]], [[1.96, 0.02, 0.295], [1.95, 0.42, 0.21]]]) k.pipe([a, b], 0.026, P.camoDk); });
    // engines on the shoulders, exhausts, gearbox
    k.mir(() => {
      k.loft([{ x: -1.35, y: 0.6, z: 0.42, w: 0.12, h: 0.13 }, { x: -0.9, y: 0.6, z: 0.4, w: 0.22, h: 0.22, e: 3 }, { x: 0.35, y: 0.62, z: 0.38, w: 0.23, h: 0.23, e: 3 }, { x: 0.55, y: 0.62, z: 0.38, w: 0.18, h: 0.18 }], P.camoDk, { seg: 12 });
      k.cyl(0.13, 0.03, P.black, 0.56, 0.62, 0.38, { axis: 'x', seg: 10, flat: true }); k.at([-1.32, 0.64, 0.5], [0, 28, 8], () => k.cyl(0.12, 0.4, P.burnt, -0.12, 0, 0, { axis: 'x', seg: 10 }));
      // stub wing with rocket pods and guided missiles
      k.wing({ root: [0.5, -0.02, 0.45], tip: [0.32, -0.12, 1.75], rc: 0.95, tc: 0.6, th: 0.12, p: P.camo }); k.box(0.6, 0.12, 0.05, P.team, 0.02, -0.18, 1.78, { b: 0.02 });
      k.cyl(0.19, 1.05, P.camoDk, 0.08, -0.38, 0.98, { axis: 'x', seg: 12 }); if (k.hi) for (let i = 0; i < 7; i++) { const a = i * 1.047, q = i ? 0.11 : 0; k.cyl(0.036, 0.02, P.black, 0.62, -0.38 + Math.cos(a) * q, 0.98 + Math.sin(a) * q, { axis: 'x', seg: 6, flat: true }); }
      for (const [y, z] of t === 1 ? [[-0.34, 1.5]] : [[-0.32, 1.4], [-0.32, 1.6], [-0.5, 1.4], [-0.5, 1.6]]) airMissile(k, 0.1, y, z, 0.85, 0.06, P.gun);
      k.box(0.5, 0.12, 0.06, P.camoDk, 0.06, -0.24, 0.98, { flat: true }); k.box(0.5, 0.1, 0.06, P.camoDk, 0.06, -0.24, 1.5, { flat: true });
      // main wheels
      k.pipe([[0.75, -0.42, 0.42], [0.95, -0.85, 0.78]], 0.05, P.gun); k.wheel(0.2, 0.13, 0.98, -0.88, 0.82, P.tyre, P.camoDk, { bolts: 4, dish: 0.05 });
      k.wing({ root: [-3.75, 0.4, 0.1], tip: [-4.0, 0.42, 1.1], rc: 0.6, tc: 0.42, th: 0.1, p: P.camo }); k.box(1.2, 0.16, 0.02, P.team, -2.6, 0.24, 0.24, { r: [0, -5, 0], flat: true });
    });
    k.fin({ x: -3.95, y: 0.4, h: 1.15, rc: 0.85, tc: 0.5, sweep: 0.62, th: 0.12, p: P.camo, tipP: P.team }); k.pipe([[-4.2, 0.3, 0], [-4.35, -0.12, 0]], 0.04, P.gun); k.wheel(0.12, 0.08, -4.38, -0.14, 0, P.tyre, P.camoDk, { bolts: 0 });
    // chin turret, sensor ball, chain gun
    k.ball(0.17, P.gun, 3.02, -0.36, 0); if (k.hi) { k.box(0.03, 0.12, 0.15, P.amberGlass, 3.17, -0.42, 0, { flat: true }); k.antenna(-1.6, 0.6, 0, 0.45, P.gun); }
    k.part('turret', [2.0, -0.56, 0], {}, () => { k.cyl(0.17, 0.14, P.gun, 0, -0.08, 0); k.part('gun', [0.08, -0.14, 0], { elMin: -0.6 }, () => { k.box(0.4, 0.13, 0.14, P.gun, -0.05, -0.06, 0); k.pipe([[0.1, 0, 0], [1.0, 0, 0]], 0.034, P.gun); k.muzzle('gun', [['gun', 1.05, 0, 0]]); }); });
    // rotor: mast, hub, blades and motion blur
    k.cyl(0.17, 0.5, P.gun, -0.1, 0.66, 0, { r2: 0.1 }); k.box(1.4, 0.22, 0.44, P.camoDk, -0.3, 0.62, 0, { b: 0.08, top: [0.7, 0.7] });
    k.part('rotor', [-0.1, 1.22, 0], { spin: 26, noOcc: true }, () => {
      k.cyl(0.2, 0.12, P.gun, 0, -0.05, 0, { seg: 10 }); if (t === 3) { k.cyl(0.1, 0.2, P.gun, 0, 0.05, 0); k.ball(0.28, P.camoDk, 0, 0.36, 0, { s: [1, 0.62, 1] }); }
      for (let i = 0; i < (t === 1 ? 2 : 4); i++) k.at([0, 0, 0], [0, i * (t === 1 ? 180 : 90), 0], () => { k.box(0.55, 0.05, 0.12, P.gun, 0.42, -0.02, 0, { flat: true }); k.box(3.7, 0.035, 0.3, P.dark, 2.5, 0.0, 0.02, { r: [6, 0, 0], flat: true }); k.box(0.3, 0.04, 0.31, P.lineY, 4.25, 0.0, 0.02, { r: [6, 0, 0], flat: true }); });
    });
    k.fx('rotorfx', 'disc', SHAPES.rotor, [-0.1, 1.24, 0], [4.4, 1, 4.4], { power: 1, hue: 4 });
    k.part('tailrotor', [-4.42, 0.98, 0.14], { spin: 34, axis: 'z', noOcc: true }, () => { k.cyl(0.07, 0.12, P.gun, 0, 0, 0, { axis: 'z' }); for (let i = 0; i < 4; i++) k.at([0, 0, 0], [0, 0, i * 90], () => k.box(0.1, 0.72, 0.03, P.dark, 0, 0.05, 0, { flat: true })); });
    k.muzzle('missile', [['body', 0.8, -0.4, 1.5], ['body', 0.8, -0.4, -1.5]]); k.muzzle('rocket', [['body', 0.8, -0.38, 0.98], ['body', 0.8, -0.38, -0.98]]);
  },

  stealth_bomber(k) {
    k.meta.ground = false;
    const p = P.stealth;
    // flying wing: centre body swelling out of a thin wing, saw-tooth trailing edge
    const Z = [0, 0.7, 1.3, 2.0, 3.2, 4.6, 5.8], lead = (z) => 2.75 - z * 0.72, trail = (z) => (z < 1.3 ? -1.95 + z * 0.62 : z < 2.4 ? -1.14 - (z - 1.3) * 0.62 : z < 3.6 ? -1.82 + (z - 2.4) * 0.3 : -1.46 - (z - 3.6) * 0.32), fat = (z) => (z < 0.8 ? 0.5 : z < 1.4 ? 0.42 : z < 2.1 ? 0.2 : Math.max(0.03, 0.2 - (z - 2.1) * 0.045));
    const sec = [[0, 0], [0.07, 0.55], [0.25, 0.95], [0.5, 1], [0.78, 0.62], [1, 0.02]];
    const T = [];
    const pt = (z, i, up) => { const l = lead(z), c = l - trail(z), [u, v] = sec[i]; return [l - u * c, v * fat(z) * (up ? 1 : -0.52), z]; };
    k.mir(() => {
      T.length = 0;
      for (let a = 0; a < Z.length - 1; a++) for (let i = 0; i < sec.length - 1; i++) { k._quad(T, pt(Z[a], i, 1), pt(Z[a + 1], i, 1), pt(Z[a + 1], i + 1, 1), pt(Z[a], i + 1, 1)); k._quad(T, pt(Z[a], i, 0), pt(Z[a], i + 1, 0), pt(Z[a + 1], i + 1, 0), pt(Z[a + 1], i, 0)); }
      for (let t = 0; t < T.length; t += 9) for (let q = 0; q < 3; q++) { const s = T[t + 3 + q]; T[t + 3 + q] = T[t + 6 + q]; T[t + 6 + q] = s; }
      k._emit(T, p, 34);
      // engine humps with recessed intakes and flat exhausts
      k.loft([{ x: -1.3, y: 0.16, z: 1.12, w: 0.3, h: 0.1, e: 3 }, { x: -0.7, y: 0.18, z: 1.12, w: 0.4, h: 0.3, e: 2.6 }, { x: 0.1, y: 0.2, z: 1.12, w: 0.42, h: 0.4, e: 2.6 }, { x: 0.75, y: 0.18, z: 1.12, w: 0.38, h: 0.34, e: 2.8 }, { x: 1.0, y: 0.14, z: 1.12, w: 0.3, h: 0.2, e: 3 }], p, { seg: 16, crease: 50, capF: P.black });
      k.box(0.36, 0.02, 0.5, P.burnt, -1.32, 0.2, 1.12, { r: [0, 0, 16], flat: true });
      // team marks on the outer wings
      k.mark([[0, 0], [0.5, 0], [0.06, 0.62], [-0.32, 0.62]].map(([a, b]) => [a - 0.98, -(b + 3.75)]), P.teamDk, [0, 0.142, 0], 'y', 1);
      if (k.hi) k.mark([[-1.42, -5.55], [-0.95, -4.55], [-1.1, -4.5], [-1.6, -5.5]], P.stealthDk, [0, 0.075, 0], 'y', 1);
      navLights(k, -1.35, 0.03, 5.7);
    });
    // cockpit
    k.loft([{ x: 0.1, y: 0.42, w: 0.05, h: 0.05 }, { x: 0.7, y: 0.42, w: 0.36, h: 0.24 }, { x: 1.35, y: 0.36, w: 0.36, h: 0.22 }, { x: 1.95, y: 0.24, w: 0.1, h: 0.08 }], p, { seg: 14, crease: 55 });
    k.mir(() => { k.at([1.5, 0.5, 0.15], [0, 14, 48], () => k.box(0.04, 0.3, 0.24, P.glass, 0, -0.13, 0, { flat: true })); k.at([1.16, 0.5, 0.31], [46, 6, 0], () => k.box(0.4, 0.17, 0.04, P.glass, 0, -0.1, 0, { flat: true })); });
    k.box(0.62, 0.02, 0.4, P.team, -0.45, 0.485, 0, { r: [0, 0, 8], flat: true });
    if (k.hi) k.mir(() => k.box(2.0, 0.02, 0.5, P.stealthDk, 0.2, -0.27, 0.42, { flat: true }));
    k.muzzle('bomb', [['body', 0.2, -0.5, 0.3], ['body', 0.2, -0.5, -0.3]]); k.muzzle('missile', [['body', 0.6, -0.5, 0.3], ['body', 0.6, -0.5, -0.3]]);
  },
};

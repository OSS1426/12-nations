// Rubble, ruins and the parachute.

import { P, SHAPES } from './palette.js';

export const DEBRIS = {
  // a mound of broken concrete, brick, beams and bent steel for a radius of 5
  rubble(k, v = 0) {
    let s = 0.37 + v * 0.311;
    const r = () => { s = (s * 97.13 + 0.7123) % 1; return s; };
    k.lathe([[5.2, -0.35], [4.6, 0.12], [3.2, 0.45], [1.6, 0.8], [0, 1.0]], P.dust, 0, 0, 0, { seg: 15, crease: 14 });
    const M = [P.conc, P.concLt, P.concDk, P.brick, P.conc, P.plaster];
    const n = k.hi ? 46 : 20;
    for (let i = 0; i < n; i++) {
      const a = r() * 6.283, d = Math.sqrt(r()) * 4.5, big = r() < 0.3, sz = big ? 1.1 + r() * 1.3 : 0.35 + r() * 0.6;
      const y = 0.95 * (1 - d / 5) + 0.02;
      k.box(sz * (1 + r() * 0.7), big ? 0.24 + r() * 0.12 : sz * (0.45 + r() * 0.5), sz * (0.7 + r() * 0.4), M[(r() * M.length) | 0], Math.cos(a) * d, y, Math.sin(a) * d, { r: [(r() - 0.5) * 62, r() * 360, (r() - 0.5) * 62], b: 0.03 });
    }
    // broken wall corner still standing
    k.at([-1.4 + v, 0.2, -1.2], [2, 25 + v * 60, -3], () => { k.prism([[0, 0], [2.6, 0], [2.5, 0.9], [2.0, 1.1], [1.7, 1.9], [1.1, 1.6], [0.7, 2.5], [0, 2.7]], 0.22, P.brick, { b: 0.02 }); k.at([0, 0, 0], [0, 90, 0], () => k.prism([[0, 0], [2.0, 0], [1.8, 0.7], [1.2, 1.2], [0.8, 1.9], [0, 2.6]], 0.22, P.conc, { b: 0.02 })); });
    // twisted steel
    for (let i = 0; i < (k.hi ? 9 : 4); i++) { const a = r() * 6.283, d = r() * 3.2, x = Math.cos(a) * d, z = Math.sin(a) * d, h = 0.9 + r() * 1.5; k.pipe([[x, 0.2, z], [x + (r() - 0.5) * 0.8, h * 0.6, z + (r() - 0.5) * 0.8], [x + (r() - 0.5) * 2.2, h, z + (r() - 0.5) * 2.2]], i % 3 ? 0.035 : 0.1, i % 3 ? P.rust : P.steel); }
  },

  // Poles, planks and nets around a building site of radius 5, 5 high.
  scaffold(k) {
    const R = 4.1, H = 5, n = 4;
    for (const [ax, az, bx, bz] of [[-R, -R, R, -R], [R, -R, R, R], [R, R, -R, R], [-R, R, -R, -R]]) {
      const dx = (bx - ax) / n, dz = (bz - az) / n, out = [Math.sign(dz) * 0.5, -Math.sign(dx) * 0.5];
      for (let i = 0; i <= n; i++) {
        const x = ax + dx * i, z = az + dz * i;
        k.bar([x, 0, z], [x, H, z], 0.07, P.steel);
        if (k.hi) k.bar([x + out[0], 0, z + out[1]], [x + out[0], H, z + out[1]], 0.07, P.steel);
      }
      for (let f = 1; f <= 3; f++) {
        const y = (f * H) / 3 - 0.2, len = Math.hypot(bx - ax, bz - az);
        k.box(Math.abs(dx) > 0 ? len : 0.5, 0.05, Math.abs(dz) > 0 ? len : 0.5, P.wood, (ax + bx) / 2 + out[0] * 0.5, y, (az + bz) / 2 + out[1] * 0.5, { flat: true });
        k.bar([ax + out[0], y + 0.45, az + out[1]], [bx + out[0], y + 0.45, bz + out[1]], 0.05, P.yellow);
      }
      if (k.hi) for (let i = 0; i < n; i += 2) k.bar([ax + dx * i, 0, az + dz * i], [ax + dx * (i + 1), H / 3, az + dz * (i + 1)], 0.05, P.steel);
    }
    // stacks of blocks and beams, a site hut
    k.box(1.1, 0.5, 0.8, P.brick, R + 1.2, 0, -1.6, { b: 0.02 }); k.box(0.9, 0.35, 0.7, P.concLt, R + 1.3, 0, -0.4, { b: 0.02 });
    for (let i = 0; i < 4; i++) k.box(0.14, 0.14, 2.6, P.rust, R + 0.8 + i * 0.2, 0, 1.7, { flat: true });
  },

  // A tower crane, 9 high; the jib turns.
  tower(k) {
    k.box(1.7, 0.4, 1.7, P.conc, 0, 0, 0, { b: 0.05 });
    k.truss([0, 0.4, 0], [0, 8.6, 0], 0.62, 0.06, P.yellow);
    k.part('jib', [0, 8.6, 0], { sway: 1 }, () => {
      k.cyl(0.4, 0.22, P.gun, 0, 0, 0); k.box(0.6, 0.62, 0.55, P.team, 0.45, 0.2, 0.55, { b: 0.05 });
      k.truss([-0.2, 0.55, 0], [6.6, 0.55, 0], 0.46, 0.05, P.yellow, { w2: 0.3 }); k.truss([0, 0.55, 0], [-2.7, 0.55, 0], 0.46, 0.05, P.yellow);
      k.box(0.9, 0.8, 0.7, P.concDk, -2.4, 0.0, 0, { b: 0.05 }); k.truss([0, 0.6, 0], [0, 2.1, 0], 0.42, 0.05, P.yellow, { w2: 0.12 });
      k.bar([0, 2.1, 0], [5.2, 0.8, 0], 0.04, P.gun); k.bar([0, 2.1, 0], [-2.5, 0.8, 0], 0.04, P.gun); k.light(0, 2.2, 0, P.red, 0.1); k.light(6.6, 0.85, 0, P.red, 0.08);
      k.box(0.4, 0.16, 0.42, P.gun, 4.3, 0.2, 0); k.bar([4.3, 0.2, 0], [4.3, -3.6, 0], 0.03, P.black); k.box(1.5, 0.12, 0.5, P.rust, 4.3, -3.85, 0, { flat: true }); k.box(0.14, 0.22, 0.14, P.yellow, 4.3, -3.65, 0);
    });
  },

  parachute(k) {
    k.meta.ground = false;
    const R = 3.3, n = k.hi ? 16 : 8;
    // scalloped canopy in alternating gores
    const T = { a: [], b: [] };
    const pt = (i, j, seg) => { const u = (i / seg) * 6.2832, q = (j / 5) * 1.32, sc = 1 - 0.07 * (0.5 + 0.5 * Math.cos(u * n)) * (j / 5); return [Math.cos(u) * Math.sin(q) * R * sc, Math.cos(q) * R * 0.78 - (j === 5 ? 0.1 * (0.5 + 0.5 * Math.cos(u * n)) : 0) + 0.4, Math.sin(u) * Math.sin(q) * R * sc]; };
    const seg = n * 2;
    for (let i = 0; i < seg; i++) for (let j = 0; j < 5; j++) k._quad(((i / 2) | 0) % 2 ? T.a : T.b, pt(i, j, seg), pt(i, j + 1, seg), pt(i + 1, j + 1, seg), pt(i + 1, j, seg));
    for (const [q, p] of [[T.a, P.teamCloth], [T.b, P.canvas]]) { const F = []; for (let t = 0; t < q.length; t += 9) F.push(q[t], q[t + 1], q[t + 2], q[t + 6], q[t + 7], q[t + 8], q[t + 3], q[t + 4], q[t + 5]); k._emit(q, p, 40); k._emit(F, p, 40); }
    for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.2832; k.pipe([[Math.cos(a) * R * 0.95, 1.02, Math.sin(a) * R * 0.95], [Math.cos(a) * 0.12, -3.4, Math.sin(a) * 0.12]], 0.018, P.dark, { seg: 3 }); }
  },
};

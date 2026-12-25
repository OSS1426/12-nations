// Rockets, missiles, bombs and shells. They point to +X with the middle of
// the body at the origin; the flame part sits at the nozzle.

import { P, SHAPES } from './palette.js';

const fins = (k, n, x, r, rc, tc, h, sweep, p, { th = 0.05, turn = 45 } = {}) => { for (let i = 0; i < n; i++) k.at([x, 0, 0], [turn + (i * 360) / n, 0, 0], () => k.wing({ root: [rc / 2, 0, r * 0.88], tip: [rc / 2 - sweep, 0, r + h], rc, tc, th: th / rc, tth: (th * 0.6) / tc, p, sharp: true })); };
const nose = (k, r, len, p, x, { blunt = 0.12, seg = 20 } = {}) => { const prof = [], n = k.hi ? 8 : 4; for (let i = 0; i <= n; i++) { const t = i / n; prof.push([r * Math.sqrt(Math.max(0, 1 - Math.pow(t, 1.7))) * (1 - blunt * t * 0.0), t * len]); } k.lathe(prof, p, x, 0, 0, { axis: 'x', seg, crease: 60 }); };
const band = (k, r, w, p, x, seg = 20) => k.cyl(r * 1.015, w, p, x, 0, 0, { axis: 'x', seg, flat: true });
const flame = (k, x, r, len, { hue = 0, power = 1, y = 0, z = 0, name = 'plume' } = {}) => k.fx(name, 'plume', SHAPES.plume, [x, y, z], [len, r, r], { power, hue, jet: true });
function nozzle(k, x, r, len = 0.36, y = 0, z = 0) { k.lathe([[r * 0.98, 0], [r * 0.82, len * 0.35], [r * 0.6, len]], P.burnt, x - len, y, z, { axis: 'x', seg: 14, double: true, inner: P.black }); k.cyl(r * 0.62, 0.02, P.hot, x - len * 0.25, y, z, { axis: 'x', seg: 10, flat: true }); }
const letters = (k, r, x) => { if (k.hi) for (const s of [1, -1]) k.box(0.7, r * 0.22, 0.012, P.dark, x, -r * 0.11, s * (r + 0.004), { flat: true }); };

export const ROCKETS = {
  shell(k) {
    k.meta.ground = false;
    k.cyl(0.11, 0.34, P.brassB, -0.12, 0, 0, { axis: 'x', seg: 10 });
    nose(k, 0.11, 0.36, P.hotShell, 0.04, { seg: 10 });
    flame(k, -0.24, 0.13, 2.4, { power: 0.9 });
  },
  rocket(k) {
    k.meta.ground = false;
    const r = 0.13;
    k.cyl(r, 1.7, P.whiteS, -0.1, 0, 0, { axis: 'x', seg: 12 }); nose(k, r, 0.5, P.orange, 0.75, { seg: 12 }); band(k, r, 0.1, P.team, 0.5, 12); band(k, r, 0.05, P.dark, -0.2, 12);
    fins(k, 4, -0.75, r, 0.34, 0.2, 0.2, 0.22, P.dark, { th: 0.03 }); nozzle(k, -0.93, r * 0.8, 0.12); flame(k, -1.0, 0.17, 2.4);
  },
  torpedo(k) {
    k.meta.ground = false;
    const r = 0.2;
    k.cyl(r, 2.1, P.sub, 0, 0, 0, { axis: 'x', seg: 14 }); nose(k, r, 0.34, P.tail0, 1.05, { seg: 14 }); k.lathe([[r * 0.3, 0], [r * 0.75, 0.28], [r, 0.5]], P.subDk, -1.55, 0, 0, { axis: 'x', seg: 14 }); band(k, r, 0.1, P.team, 0.7, 14);
    fins(k, 4, -1.25, r * 0.8, 0.26, 0.2, 0.12, 0.08, P.steel, { th: 0.03 }); k.part('screw', [-1.6, 0, 0], { spin: 30, axis: 'x' }, () => { for (let i = 0; i < 5; i++) k.at([0, 0, 0], [i * 72, 0, 0], () => k.box(0.03, 0.17, 0.08, P.brass, 0, 0.02, 0, { r: [0, 34, 0], flat: true })); });
  },
  bomb(k) {
    k.meta.ground = false;
    const r = 0.27;
    k.lathe([[0.06, 0], [r * 0.62, 0.42], [r * 0.98, 0.95], [r, 1.35], [r * 0.86, 1.75], [r * 0.45, 2.08], [0, 2.2]], P.supDk, -1.1, 0, 0, { axis: 'x', seg: 18, crease: 55 }); band(k, r * 0.985, 0.09, P.lineY, 0.42, 18); fins(k, 4, -0.95, r * 0.4, 0.6, 0.36, 0.28, 0.24, P.airDk, { th: 0.04 }); k.cyl(0.07, 0.16, P.steel, 1.12, 0, 0, { axis: 'x', seg: 8 });
    if (k.hi) for (const x of [-0.05, 0.3]) k.box(0.12, 0.09, 0.05, P.steel, x, r * 0.94, 0, { flat: true });
  },
  // short-range ballistic missile
  ballistic(k) {
    k.meta.ground = false;
    const r = 0.44;
    k.cyl(r, 3.7, P.whiteS, -0.2, 0, 0, { axis: 'x', seg: 22 }); nose(k, r, 1.9, P.teamP, 1.65, { seg: 22 }); k.cyl(r * 1.02, 0.5, P.camoDk, -1.8, 0, 0, { axis: 'x', seg: 22, b: 0.03 }); band(k, r, 0.16, P.team, 0.9); band(k, r, 0.07, P.dark, 0.1); band(k, r, 0.07, P.dark, 1.62); letters(k, r, -0.6);
    if (k.hi) { k.box(3.0, 0.06, 0.12, P.paleM, -0.2, r - 0.02, 0, { b: 0.01 }); for (let i = 0; i < 12; i++) k.at([0.1, 0, 0], [i * 30, 0, 0], () => k.box(0.05, 0.03, 0.03, P.steel, 0.07, r - 0.005, 0, { flat: true })); }
    fins(k, 4, -1.7, r, 0.9, 0.42, 0.5, 0.42, P.dark); nozzle(k, -2.02, r * 0.84, 0.4); flame(k, -2.3, r * 0.92, 5.2);
  },
  // heavy multi-warhead missile in two stages
  mirv(k) {
    k.meta.ground = false;
    const r = 0.58;
    k.cyl(r, 2.7, P.whiteS, -1.35, 0, 0, { axis: 'x', seg: 24 }); k.lathe([[r, 0], [r * 0.84, 0.3]], P.dark, 0.0, 0, 0, { axis: 'x', seg: 24 }); k.cyl(r * 0.84, 1.55, P.whiteS, 1.07, 0, 0, { axis: 'x', seg: 24 }); k.lathe([[r * 0.84, 0], [r * 0.98, 0.18], [r * 0.98, 0.7]], P.team, 1.82, 0, 0, { axis: 'x', seg: 24 }); nose(k, r * 0.98, 1.5, P.dark, 2.5, { seg: 24 }); band(k, r, 0.14, P.team, -0.6); band(k, r, 0.08, P.dark, -2.0); letters(k, r, -1.3);
    if (k.hi) { k.box(4.2, 0.07, 0.14, P.paleM, -0.5, r * 0.86, 0.2, { b: 0.01 }); for (let i = 0; i < 16; i++) k.at([-0.02, 0, 0], [i * 22.5, 0, 0], () => k.box(0.08, 0.04, 0.03, P.steel, 0, r - 0.01, 0, { flat: true })); }
    for (let i = 0; i < 3; i++) { const a = i * 2.094; nozzle(k, -2.7, r * 0.4, 0.36, Math.cos(a) * r * 0.46, Math.sin(a) * r * 0.46); } fins(k, 4, -2.35, r, 0.62, 0.4, 0.3, 0.22, P.dark); flame(k, -2.95, r * 1.0, 6.4);
  },
  // re-entry body, glowing from the air it hits
  warhead(k) {
    k.meta.ground = false;
    k.lathe([[0.42, 0], [0.36, 0.3], [0.05, 1.7], [0, 1.74]], P.stealthDk, -0.7, 0, 0, { axis: 'x', seg: 16, crease: 40, pick: (i) => (i >= 2 ? P.hotNose : null) }); band(k, 0.375, 0.08, P.team, -0.45, 16); flame(k, 0.6, 0.5, 4.2, { power: 0.85 });
  },
  nuclear(k) {
    k.meta.ground = false;
    const r = 0.6;
    k.cyl(r, 2.8, P.whiteS, -1.3, 0, 0, { axis: 'x', seg: 24 }); k.lathe([[r, 0], [r * 0.86, 0.3]], P.dark, 0.1, 0, 0, { axis: 'x', seg: 24 }); k.cyl(r * 0.86, 1.5, P.whiteS, 1.12, 0, 0, { axis: 'x', seg: 24 }); k.lathe([[r * 0.86, 0], [r * 0.9, 0.2]], P.dark, 1.86, 0, 0, { axis: 'x', seg: 24 }); nose(k, r * 0.9, 1.75, P.lineY, 2.04, { seg: 24 }); band(k, r, 0.42, P.hazard, -0.35, 24); band(k, r, 0.12, P.team, -1.05); band(k, r * 0.87, 0.1, P.team, 1.3); letters(k, r, -1.7);
    for (const s of [1, -1]) { k.mark(Array.from({ length: 16 }, (_, i) => [Math.cos(i * 0.3927) * 0.32, Math.sin(i * 0.3927) * 0.32]), P.lineY, [0.95, 0, s * (r * 0.87 + 0.01)], 'z', s); for (let i = 0; i < 3; i++) { const a = Math.PI / 2 + i * 2.094; k.mark([[Math.cos(a - 0.5) * 0.07, Math.sin(a - 0.5) * 0.07], [Math.cos(a - 0.5) * 0.26, Math.sin(a - 0.5) * 0.26], [Math.cos(a + 0.5) * 0.26, Math.sin(a + 0.5) * 0.26], [Math.cos(a + 0.5) * 0.07, Math.sin(a + 0.5) * 0.07]], P.black, [0.95, 0, s * (r * 0.87 + 0.022)], 'z', s); } }
    if (k.hi) for (let i = 0; i < 16; i++) k.at([0.08, 0, 0], [i * 22.5, 0, 0], () => k.box(0.08, 0.04, 0.03, P.steel, 0, r - 0.01, 0, { flat: true }));
    for (let i = 0; i < 4; i++) { const a = i * 1.571 + 0.785; nozzle(k, -2.7, r * 0.36, 0.36, Math.cos(a) * r * 0.5, Math.sin(a) * r * 0.5); } fins(k, 4, -2.3, r, 0.8, 0.5, 0.42, 0.3, P.dark, { turn: 0 }); flame(k, -2.95, r * 1.05, 7.0);
  },
  // free-fall thermonuclear bomb with a braking chute can
  hbomb(k) {
    k.meta.ground = false;
    const r = 0.78;
    k.lathe([[r * 0.5, 0], [r * 0.7, 0.6], [r * 0.97, 1.35], [r, 1.7], [r, 3.1], [r * 0.93, 3.6], [r * 0.7, 4.1], [r * 0.34, 4.45], [0, 4.56]], P.supDk, -2.2, 0, 0, { axis: 'x', seg: 26, crease: 55 }); band(k, r, 0.4, P.hazard, 0.75, 26); band(k, r, 0.1, P.team, 0.1, 26); band(k, r, 0.05, P.dark, -0.5, 26);
    fins(k, 4, -1.7, r * 0.66, 1.15, 0.8, 0.72, 0.42, P.dark, { th: 0.07 }); k.lathe([[r * 1.38, 0], [r * 1.42, 0.42]], P.dark, -2.35, 0, 0, { axis: 'x', seg: 26, double: true }); k.cyl(r * 0.42, 0.3, P.steel, -2.25, 0, 0, { axis: 'x', seg: 14 });
    if (k.hi) { for (const x of [-0.35, 0.5]) k.box(0.22, 0.14, 0.1, P.steel, x, r * 0.97, 0, { b: 0.02 }); k.digits('83', 0.42, P.lineY, [-0.9 + 0.4, -0.2, r + 0.01], 'z', 1); }
  },
  // free-fall atomic bomb: a round, riveted casing with a boxed tail
  abomb(k) {
    k.meta.ground = false;
    const r = 0.84;
    k.lathe([[r * 0.3, 0], [r * 0.62, 0.5], [r * 0.92, 1.0], [r, 1.55], [r * 0.98, 2.1], [r * 0.82, 2.65], [r * 0.5, 3.02], [0, 3.16]], P.supDk, -1.3, 0, 0, { axis: 'x', seg: 26, crease: 55 }); band(k, r, 0.3, P.lineY, 0.1, 26); band(k, r, 0.08, P.team, 0.52, 26); band(k, r * 0.93, 0.05, P.dark, -0.32, 26);
    fins(k, 4, -1.35, r * 0.4, 0.95, 0.85, 0.62, 0.2, P.dark, { th: 0.07 }); k.at([-1.75, 0, 0], [45, 0, 0], () => { for (const s of [1, -1]) { k.box(0.6, 0.05, 1.3, P.dark, 0, s * 0.65, 0, { b: 0.01 }); k.box(0.6, 1.3, 0.05, P.dark, 0, 0, s * 0.65, { b: 0.01 }); } });
    if (k.hi) for (let i = 0; i < 14; i++) k.at([0.75, 0, 0], [i * 25.7, 0, 0], () => k.box(0.07, 0.05, 0.05, P.steel, 0, r * 0.97, 0, { flat: true }));
  },
  // hypersonic glider
  hpm(k) {
    k.meta.ground = false;
    k.loft([{ x: -2.0, y: 0.05, w: 0.72, up: 0.3, dn: 0.12, e: 3 }, { x: -0.6, y: 0.03, w: 0.55, up: 0.32, dn: 0.13, e: 2.6 }, { x: 1.0, y: 0, w: 0.3, up: 0.2, dn: 0.1 }, { x: 2.1, y: -0.02, w: 0.12, up: 0.08, dn: 0.06 }, { x: 2.9, y: -0.03, w: 0.015, h: 0.015 }], P.stealth, { seg: 14, crease: 40, pick: (i) => (i >= 2 ? P.hotNose : null) });
    k.mir(() => { k.wing({ root: [0.7, -0.03, 0.3], tip: [-1.75, -0.03, 1.02], rc: 2.6, tc: 0.35, th: 0.04, p: P.stealthDk, le: P.hotEdge, sharp: true }); k.at([-1.5, 0.12, 0.55], [18, 0, 0], () => k.wing({ root: [0.1, 0, 0], tip: [-0.5, 0.62, 0], rc: 0.72, tc: 0.34, th: 0.07, p: P.team, sharp: true })); }); k.box(1.2, 0.03, 0.3, P.team, -1.1, 0.345, 0, { flat: true });
    k.box(0.12, 0.26, 0.9, P.burnt, -2.02, -0.02, 0, { flat: true }); flame(k, -2.05, 0.36, 6.2, { hue: 1, power: 1 });
  },
  // sea- or air-launched cruise missile
  cruise(k) {
    k.meta.ground = false;
    const r = 0.23;
    k.cyl(r, 2.8, P.airLt, -0.1, 0, 0, { axis: 'x', seg: 16 }); nose(k, r, 0.55, P.airDk, 1.3, { seg: 16 }); band(k, r, 0.14, P.team, 0.75, 16); band(k, r, 0.05, P.dark, -0.6, 16); k.mir(() => k.wing({ root: [0.35, 0.02, 0.18], tip: [0.05, 0.05, 1.5], rc: 0.46, tc: 0.3, th: 0.09, p: P.airLt })); fins(k, 4, -1.3, r, 0.34, 0.22, 0.34, 0.16, P.airDk, { th: 0.035 });
    k.prism([[-1.0, 0], [-0.2, 0], [-0.12, -0.14], [-0.3, -0.24], [-1.1, -0.2]], 0.24, P.airDk, { at: [-0.1, -0.16, 0], b: 0.03 }); k.box(0.03, 0.12, 0.18, P.black, -0.26, -0.36, 0, { flat: true }); nozzle(k, -1.5, r * 0.6, 0.16); flame(k, -1.6, 0.16, 1.7, { hue: 1, power: 0.8 });
  },
  missile(k) { smallMissile(k, { r: 0.12, len: 1.7, nose: P.paleM, wings: true }); },
  sam(k) { smallMissile(k, { r: 0.17, len: 2.4, nose: P.dark, wings: true }); },
  abm(k) {
    k.meta.ground = false;
    const r = 0.27;
    k.cyl(r, 2.2, P.whiteS, -0.75, 0, 0, { axis: 'x', seg: 18 }); k.lathe([[r, 0], [r * 0.72, 0.2]], P.dark, 0.35, 0, 0, { axis: 'x', seg: 18 }); k.cyl(r * 0.72, 1.1, P.whiteS, 1.08, 0, 0, { axis: 'x', seg: 16 }); nose(k, r * 0.72, 0.85, P.team, 1.62, { seg: 16 }); band(k, r, 0.16, P.team, -0.2, 18); fins(k, 4, -1.5, r, 0.6, 0.3, 0.34, 0.3, P.dark); fins(k, 4, 1.0, r * 0.72, 0.24, 0.14, 0.16, 0.1, P.dark, { th: 0.03 }); nozzle(k, -1.83, r * 0.8, 0.26); flame(k, -2.0, r * 0.95, 4.2);
  },
};

function smallMissile(k, { r, len, nose: np, wings }) {
  k.meta.ground = false;
  k.cyl(r, len, P.whiteS, -0.1, 0, 0, { axis: 'x', seg: 14 }); nose(k, r, r * 3.6, np, len / 2 - 0.1, { seg: 14 }); band(k, r, 0.1, P.team, len * 0.22, 14); band(k, r, 0.05, P.dark, -len * 0.15, 14);
  fins(k, 4, -len / 2 + 0.12, r, 0.34, 0.18, r * 1.7, 0.2, P.dark, { th: 0.03 }); if (wings) fins(k, 4, len * 0.12, r, 0.3, 0.1, r * 1.3, 0.2, P.airDk, { th: 0.025 }); nozzle(k, -len / 2 - 0.1, r * 0.8, 0.12); flame(k, -len / 2 - 0.18, r * 1.25, 2.6);
}

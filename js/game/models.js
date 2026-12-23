// Procedural low-poly 3D models for every unit, building and projectile.
// No external assets: shapes are assembled from primitives, so every nation
// gets its own colours and, in Real Mode, tier-based detail (tier 3 nations
// get heavier, more detailed designs than tier 1).
//
// Convention: models face +X. Ground sits at y = 0 of the model.

import * as THREE from 'three';
import { mergeGeometries } from '../lib/BufferGeometryUtils.js';
import { GFX } from './gfx.js';
import { withCloudShade } from './scene.js';

const geoCache = new Map();
const matCache = new Map();

function geo(key, make) {
  if (!geoCache.has(key)) geoCache.set(key, make());
  return geoCache.get(key);
}
export function mat(color, opts = {}) {
  const key = `${color}|${JSON.stringify(opts)}`;
  if (!matCache.has(key)) matCache.set(key, new THREE.MeshLambertMaterial({ color, ...opts }));
  return matCache.get(key);
}

const C = {
  dark: '#2f3439', metal: '#5f666d', light: '#c9ced3', white: '#eef0f1', glass: '#8fc6e8',
  naval: '#7b858e', navalDark: '#4a535c', deck: '#5d646b', air: '#a3acb5', airDark: '#59616a',
  stealth: '#2a2e33', stone: '#d8d2c4', roof: '#59606a', concrete: '#a9a9a2', field: '#7fa34a',
  crop: '#c9b458', water: '#3d8fb3', yellow: '#e8b923', earth: '#6b5a45', tarmac: '#3b3f44',
};
const CAMO = { temperate: '#5e6b3c', monsoon: '#56683a', boreal: '#c9cec7', desert: '#b79c6a', arid: '#8e8552' };

function box(g, w, h, d, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo(`b${w},${h},${d}`, () => new THREE.BoxGeometry(w, h, d)), material);
  m.position.set(x, y + h / 2, z);
  g.add(m);
  return m;
}
function cyl(g, rt, rb, h, material, x = 0, y = 0, z = 0, seg = 10) {
  const m = new THREE.Mesh(geo(`c${rt},${rb},${h},${seg}`, () => new THREE.CylinderGeometry(rt, rb, h, seg)), material);
  m.position.set(x, y + h / 2, z);
  g.add(m);
  return m;
}
// Cylinder lying along X (fuselages, barrels, hulls). x is the centre.
function tube(g, r, len, material, x = 0, y = 0, z = 0, seg = 10, rEnd = r) {
  const m = new THREE.Mesh(geo(`t${r},${rEnd},${len},${seg}`, () => new THREE.CylinderGeometry(rEnd, r, len, seg).rotateZ(-Math.PI / 2)), material);
  m.position.set(x, y, z);
  g.add(m);
  return m;
}
function nose(g, r, len, material, x, y = 0, z = 0, seg = 10) {
  const m = new THREE.Mesh(geo(`n${r},${len},${seg}`, () => new THREE.ConeGeometry(r, len, seg).rotateZ(-Math.PI / 2)), material);
  m.position.set(x, y, z);
  g.add(m);
  return m;
}
function sphere(g, r, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo(`s${r}`, () => new THREE.SphereGeometry(r, 10, 8)), material);
  m.position.set(x, y, z);
  g.add(m);
  return m;
}
// Flat polygon in the XZ plane, extruded slightly (wings, flying wings).
function plate(g, key, pts, thick, material, y = 0) {
  const m = new THREE.Mesh(geo(`p${key}`, () => {
    const s = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, z)));
    const eg = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false });
    eg.rotateX(Math.PI / 2);
    eg.translate(0, thick / 2, 0);
    return eg;
  }), material);
  m.position.y = y;
  g.add(m);
  return m;
}

// --------------------------------------------------------------- ground
function wheels(g, count, len, z, r, y = r) {
  for (let i = 0; i < count; i++) {
    const x = -len / 2 + (len * (i + 0.5)) / count;
    const w = new THREE.Mesh(geo(`w${r}`, () => new THREE.CylinderGeometry(r, r, 0.35, 10).rotateX(Math.PI / 2)), mat(C.dark));
    w.position.set(x, y, z);
    g.add(w);
  }
}

const UNIT_BUILDERS = {
  builder(g, o) {
    wheels(g, 2, 3.4, 1, 0.5); wheels(g, 2, 3.4, -1, 0.5);
    box(g, 3.8, 0.9, 1.9, mat(C.yellow), 0, 0.5);
    box(g, 1.3, 1.1, 1.8, mat(C.yellow), 1.3, 1.4);
    box(g, 0.2, 0.6, 1.5, mat(C.glass), 1.96, 1.8);
    const boom = box(g, 3.6, 0.3, 0.3, mat(C.yellow), 0, 0, 0);
    boom.position.set(-0.4, 2.6, 0); boom.rotation.z = 0.5;
    box(g, 0.8, 0.5, 1.9, mat(o.team), -1.4, 1.4);
  },
  soldiers(g, o) {
    const spots = [[0.9, 0], [-0.4, 0.9], [-0.4, -0.9], [-1.4, 0.2]];
    spots.slice(0, o.tier >= 2 ? 4 : 3).forEach(([x, z]) => {
      cyl(g, 0.3, 0.36, 1.1, mat(o.camo), x, 0, z, 7);
      sphere(g, 0.27, mat('#c99b76'), x, 1.35, z);
      const helm = sphere(g, 0.3, mat(o.camo), x, 1.45, z); helm.scale.y = 0.6;
      box(g, 0.12, 0.2, 0.42, mat(o.team), x, 0.75, z);
      const rifle = box(g, 1, 0.1, 0.1, mat(C.dark), x + 0.45, 0.75, z + 0.15); rifle.rotation.z = 0.3;
    });
  },
  tank(g, o) {
    box(g, 4.6, 0.9, 0.65, mat(C.dark), 0, 0, 1.2); box(g, 4.6, 0.9, 0.65, mat(C.dark), 0, 0, -1.2);
    box(g, 4.4, 0.9, 2.2, mat(o.camo), 0, 0.5);
    if (o.tier >= 3) { box(g, 3.6, 0.5, 0.2, mat(o.camo), -0.1, 0.8, 1.55); box(g, 3.6, 0.5, 0.2, mat(o.camo), -0.1, 0.8, -1.55); }
    const turret = new THREE.Group(); turret.position.set(-0.3, 1.4, 0); g.add(turret);
    if (o.tier === 1) { const t = cyl(turret, 0.9, 1.05, 0.75, mat(o.camo), 0, 0, 0, 10); t.scale.z = 0.9; }
    else box(turret, 2.1, 0.75, 1.8, mat(o.camo));
    box(turret, 0.9, 0.12, 1.82, mat(o.team), -0.3, 0.76);
    tube(turret, 0.13, o.tier >= 3 ? 3.6 : 3, mat(C.dark), 2.2, 0.4, 0, 8);
    g.userData.turret = turret;
  },
  aa_gun(g, o) {
    box(g, 4.2, 0.8, 0.6, mat(C.dark), 0, 0, 1.1); box(g, 4.2, 0.8, 0.6, mat(C.dark), 0, 0, -1.1);
    box(g, 4, 0.9, 2, mat(o.camo), 0, 0.45);
    const turret = new THREE.Group(); turret.position.set(-0.3, 1.35, 0); g.add(turret);
    box(turret, 1.8, 0.9, 1.6, mat(o.camo));
    box(turret, 0.6, 0.12, 1.62, mat(o.team), -0.5, 0.9);
    for (const z of [0.55, -0.55]) { const b = tube(turret, 0.08, 2.6, mat(C.dark), 1.3, 1.2, z, 6); b.rotation.z = 0.7; }
    const dish = cyl(turret, 0.7, 0.7, 0.1, mat(C.light), -0.6, 1.2, 0, 12); dish.rotation.x = Math.PI / 2;
    g.userData.turret = turret;
  },
  apc(g, o) {
    wheels(g, 4, 4, 1.15, 0.5); wheels(g, 4, 4, -1.15, 0.5);
    box(g, 4.6, 1.4, 2.2, mat(o.camo), 0, 0.6);
    const front = box(g, 1, 1, 2.2, mat(o.camo), 2.4, 0.75); front.rotation.z = 0.6;
    box(g, 1.2, 0.15, 2.22, mat(o.team), -0.8, 2);
    const turret = new THREE.Group(); turret.position.set(0.4, 2.1, 0); g.add(turret);
    cyl(turret, 0.45, 0.5, 0.45, mat(o.camo)); tube(turret, 0.07, 1.6, mat(C.dark), 0.9, 0.25, 0, 6);
    g.userData.turret = turret;
  },
  rocket_artillery(g, o) {
    wheels(g, 3, 4.6, 1.1, 0.55); wheels(g, 3, 4.6, -1.1, 0.55);
    box(g, 5, 0.6, 2.1, mat(o.camo), 0, 0.6);
    box(g, 1.3, 1.2, 2.1, mat(o.camo), 1.9, 1.2);
    box(g, 0.15, 0.6, 1.8, mat(C.glass), 2.56, 1.6);
    const pod = new THREE.Group(); pod.position.set(-0.8, 1.5, 0); pod.rotation.z = 0.45; g.add(pod);
    box(pod, 2.8, 1, 1.8, mat(o.camo));
    box(pod, 0.08, 0.85, 1.6, mat(C.dark), 1.42, 0.08);
    box(pod, 0.8, 0.12, 1.82, mat(o.team), -0.6, 1.0);
    g.userData.turret = pod;
  },
  repair_medic(g, o) {
    wheels(g, 2, 3.6, 1.05, 0.5); wheels(g, 2, 3.6, -1.05, 0.5);
    box(g, 4.2, 0.6, 2, mat(o.camo), 0, 0.5);
    box(g, 1.2, 1.1, 2, mat(o.camo), 1.5, 1.1);
    box(g, 2.6, 1.8, 2, mat(C.white), -0.7, 1.1);
    box(g, 2.62, 0.35, 2.02, mat(o.team), -0.7, 2.2);
    box(g, 0.25, 0.9, 0.25, mat('#2fb36b'), -0.7, 1.55, 1.02); box(g, 0.25, 0.25, 0.9, mat('#2fb36b'), -0.7, 1.87, 1.02);
  },
  missile_launcher(g, o) {
    wheels(g, 4, 5.6, 1.2, 0.6); wheels(g, 4, 5.6, -1.2, 0.6);
    box(g, 6.4, 0.7, 2.3, mat(o.camo), 0, 0.7);
    box(g, 1.4, 1.3, 2.3, mat(o.camo), 2.7, 1.3);
    const rail = new THREE.Group(); rail.position.set(-0.6, 1.9, 0); rail.rotation.z = 0.08; g.add(rail);
    tube(rail, 0.42, 5, mat(C.light), 0, 0.4, 0, 12);
    nose(rail, 0.42, 1.2, mat(o.team), 3.1, 0.4, 0, 12);
    box(rail, 0.6, 0.06, 1.4, mat(C.dark), -2.2, 0.4, 0);
    if (o.tier >= 3) tube(rail, 0.45, 0.4, mat(o.team), -1, 0.4, 0, 12);
    g.userData.turret = rail;
  },

  // ------------------------------------------------------------- naval
  carrier(g, o) {
    box(g, 22, 2.4, 4.6, mat(C.navalDark), 0, -1);
    nose(g, 2.3, 3, mat(C.navalDark), 12.4, 0.2, 0, 4).scale.set(1, 0.55, 1);
    box(g, 25, 0.35, 6.4, mat(C.deck), 0.4, 1.4, 0.3);
    box(g, 23, 0.02, 0.15, mat(C.white), 0.4, 1.76, 0.3);
    const strip = box(g, 12, 0.02, 0.12, mat(C.yellow), -2, 1.76, -1); strip.rotation.y = 0.12;
    box(g, 3.2, 3.4, 1.4, mat(C.naval), -2, 1.75, 2.6);
    box(g, 3.3, 0.4, 1.45, mat(o.team), -2, 4.2, 2.6);
    cyl(g, 0.1, 0.1, 2, mat(C.dark), -2, 5.1, 2.6);
    for (const [x, z] of [[-7, -1.5], [-9.5, -1.5], [-7, 1], [5, -1.8]]) {
      const jet = new THREE.Group(); jet.position.set(x, 1.8, z); jet.scale.setScalar(0.45); g.add(jet);
      UNIT_BUILDERS.fighter(jet, { ...o, tier: 2 });
    }
  },
  destroyer(g, o) {
    box(g, 11, 1.8, 2.4, mat(C.naval), -0.5, -0.8);
    nose(g, 1.2, 3, mat(C.naval), 6.4, 0.1, 0, 4).scale.set(1, 0.75, 1);
    box(g, 4, 1.8, 2, mat(C.naval), -0.6, 1);
    box(g, 2.2, 1.4, 1.6, mat(C.naval), -0.6, 2.8);
    if (o.tier >= 3) { box(g, 0.1, 1, 1.2, mat(C.navalDark), 0.56, 2.9, 0); }
    box(g, 2.3, 0.3, 1.65, mat(o.team), -0.6, 4.2);
    cyl(g, 0.12, 0.12, 2.6, mat(C.dark), -0.6, 4.5);
    box(g, 1.6, 0.3, 1.4, mat(C.navalDark), 2.6, 1);
    const turret = new THREE.Group(); turret.position.set(4.3, 1.1, 0); g.add(turret);
    box(turret, 1.1, 0.6, 1, mat(C.naval)); tube(turret, 0.1, 1.8, mat(C.dark), 1.2, 0.3, 0, 6);
    g.userData.turret = turret;
    box(g, 2.2, 0.8, 1.5, mat(C.naval), -4, 1);
  },
  submarine(g, o) {
    tube(g, 0.9, 9, mat(C.stealth), 0, -0.2, 0, 14);
    sphere(g, 0.9, mat(C.stealth), 4.5, -0.2, 0);
    nose(g, 0.9, 2.2, mat(C.stealth), -5.6, -0.2, 0, 14).rotation.z = Math.PI / 2;
    box(g, 1.8, 1.6, 0.55, mat(C.stealth), 1.5, 0.4);
    box(g, 1.82, 0.25, 0.57, mat(o.team), 1.5, 1.7);
    box(g, 0.6, 1.4, 0.1, mat(C.stealth), -6.2, -0.9);
    box(g, 0.6, 0.1, 2, mat(C.stealth), -6.2, -0.25);
  },
  // ballistic-missile submarine: longer, wider hull with a missile deck behind the sail
  ssbn(g, o) {
    tube(g, 1.25, 14, mat(C.stealth), 0, -0.25, 0, 16);
    sphere(g, 1.25, mat(C.stealth), 7, -0.25, 0).scale.set(1.3, 1, 1);
    nose(g, 1.25, 3.2, mat(C.stealth), -8.6, -0.25, 0, 16).rotation.z = Math.PI / 2;
    box(g, 2.4, 2, 0.7, mat(C.stealth), 3.6, 0.5);
    box(g, 2.42, 0.3, 0.72, mat(o.team), 3.6, 2.5);
    box(g, 3.4, 0.1, 0.5, mat(C.stealth), 3.6, 1.7);
    box(g, 7.2, 0.5, 1.5, mat('#24282c'), -1.8, 0.75);
    for (let i = 0; i < 6; i++) for (const z of [-0.4, 0.4]) cyl(g, 0.26, 0.26, 0.06, mat(C.metal), -4.6 + i * 1.12, 1.25, z, 8);
    box(g, 0.8, 1.8, 0.12, mat(C.stealth), -9.4, -1.1);
    box(g, 0.8, 0.12, 2.6, mat(C.stealth), -9.4, -0.3);
  },
  supply_ship(g, o) {
    box(g, 12, 2, 3, mat(C.naval), 0, -0.8);
    nose(g, 1.5, 2.6, mat(C.naval), 7.2, 0.2, 0, 4).scale.set(1, 0.75, 1);
    box(g, 2.6, 2.6, 2.6, mat(C.white), -4.4, 1.2);
    box(g, 2.62, 0.3, 2.62, mat(o.team), -4.4, 3.8);
    const cols = ['#b5482f', '#2f6fa5', '#c49a2c', o.team];
    for (let i = 0; i < 4; i++) box(g, 1.7, 1, 2.4, mat(cols[i]), 2.8 - i * 1.9, 1.2);
    cyl(g, 0.12, 0.12, 3.2, mat(C.dark), 0.9, 1.2, 0);
    const arm = box(g, 3, 0.15, 0.15, mat(C.yellow), 0.9, 4.2, 0); arm.rotation.z = -0.3;
  },
  landing_ship(g, o) {
    box(g, 9, 1.4, 3.2, mat(C.naval), -0.3, -0.7);
    box(g, 1.2, 1.2, 3.2, mat(C.navalDark), 4.7, -0.6).rotation.z = 0.25;
    box(g, 6.4, 0.2, 2.8, mat(C.deck), 0.6, 0.7);
    for (const z of [1.45, -1.45]) box(g, 6.8, 0.8, 0.2, mat(C.naval), 0.6, 0.7, z);
    box(g, 2.2, 2.2, 2.6, mat(C.naval), -3.6, 0.7);
    box(g, 2.25, 0.3, 2.65, mat(o.team), -3.6, 2.9);
    cyl(g, 0.1, 0.1, 1.8, mat(C.dark), -3.6, 3.2);
    for (let i = 0; i < 3; i++) box(g, 1.3, 0.7, 0.9, mat(o.camo), 2.4 - i * 1.6, 0.9, 0.5 - (i % 2));
  },
  // unmanned fast boat: low dark hull, sensor mast and a missile pod
  drone_boat(g, o) {
    box(g, 4.4, 0.7, 1.3, mat('#3c444c'), -0.2, -0.35);
    nose(g, 0.65, 1.4, mat('#3c444c'), 2.7, 0, 0, 4).scale.set(1, 0.55, 1);
    box(g, 1.4, 0.5, 1, mat(C.navalDark), -0.4, 0.35);
    box(g, 1.42, 0.12, 1.02, mat(o.team), -0.4, 0.85);
    cyl(g, 0.05, 0.05, 1.2, mat(C.dark), -0.6, 0.95);
    sphere(g, 0.22, mat(C.light), -0.6, 2.2, 0);
    box(g, 0.9, 0.35, 0.7, mat(C.light), 1.1, 0.35);
  },
  // gas carrier: long hull with four spherical tanks
  gas_ship(g, o) {
    box(g, 13, 1.8, 3, mat('#9a3b2f'), 0, -0.9);
    box(g, 13, 0.6, 3.05, mat(C.navalDark), 0, -1.4);
    nose(g, 1.5, 2.6, mat('#9a3b2f'), 7.8, 0, 0, 4).scale.set(1, 0.7, 1);
    box(g, 12, 0.2, 2.8, mat(C.deck), 0.2, 0.9);
    for (let i = 0; i < 4; i++) sphere(g, 1.25, mat(C.white), 4 - i * 2.7, 1.9, 0);
    box(g, 2, 2.6, 2.6, mat(C.white), -5.6, 0.9);
    box(g, 2.02, 0.3, 2.62, mat(o.team), -5.6, 3.5);
    cyl(g, 0.1, 0.1, 1.6, mat(C.dark), -5.6, 3.8);
  },
  // minesweeper: small hull, sweep gear and a crane at the stern
  minesweeper(g, o) {
    box(g, 7, 1.3, 2, mat(C.naval), -0.2, -0.6);
    nose(g, 1, 2, mat(C.naval), 4.2, 0.05, 0, 4).scale.set(1, 0.75, 1);
    box(g, 2.4, 1.6, 1.6, mat(C.naval), 0.8, 0.7);
    box(g, 2.42, 0.25, 1.62, mat(o.team), 0.8, 2.3);
    cyl(g, 0.08, 0.08, 2.2, mat(C.dark), 0.6, 2.5);
    box(g, 2, 0.35, 0.35, mat(C.yellow), -2.6, 1.6).rotation.z = 0.5;
    cyl(g, 0.45, 0.45, 0.7, mat('#e8742a'), -3, 0.7, 0.7, 10);
    cyl(g, 0.45, 0.45, 0.7, mat('#e8742a'), -3, 0.7, -0.7, 10);
  },
  corvette(g, o) {
    box(g, 7.5, 1.3, 1.8, mat(C.naval), -0.3, -0.6);
    nose(g, 0.9, 2.2, mat(C.naval), 4.5, 0.05, 0, 4).scale.set(1, 0.75, 1);
    box(g, 2.6, 1.4, 1.5, mat(C.naval), -0.5, 0.7);
    box(g, 2.62, 0.25, 1.52, mat(o.team), -0.5, 2.1);
    cyl(g, 0.08, 0.08, 1.6, mat(C.dark), -0.6, 2.3);
    const turret = new THREE.Group(); turret.position.set(2.3, 0.7, 0); g.add(turret);
    box(turret, 0.8, 0.45, 0.7, mat(C.naval)); tube(turret, 0.07, 1.3, mat(C.dark), 0.9, 0.22, 0, 6);
    g.userData.turret = turret;
  },

  // --------------------------------------------------------------- air
  fighter(g, o) {
    tube(g, 0.35, 4, mat(C.air), 0, 0, 0, 10, 0.3);
    nose(g, 0.35, 1.4, mat(C.air), 2.7, 0, 0, 10);
    box(g, 0.8, 0.3, 0.45, mat(C.glass), 1.3, 0.2, 0);
    plate(g, 'fwing', [[1, 0], [-1.6, 2.6], [-2, 2.6], [-1.7, 0], [-2, -2.6], [-1.6, -2.6]], 0.08, mat(C.air), -0.05);
    if (o.tier >= 3) {
      plate(g, 'canard', [[1.9, 0], [1.3, 0.9], [1.1, 0.9], [1.2, 0], [1.1, -0.9], [1.3, -0.9]], 0.06, mat(C.air), 0);
      for (const z of [0.4, -0.4]) { const f = box(g, 1.1, 1, 0.07, mat(o.team), -1.6, 0.15, z); f.rotation.x = z > 0 ? -0.25 : 0.25; }
    } else box(g, 1.1, 1.1, 0.08, mat(o.team), -1.6, 0.15, 0);
    box(g, 0.4, 0.25, 0.5, mat(C.dark), -2.15, -0.12, 0);
  },
  tanker(g, o) {
    tube(g, 0.65, 8, mat(C.white), 0, 0, 0, 12);
    nose(g, 0.65, 1.4, mat(C.white), 4.7, 0, 0, 12);
    box(g, 1.3, 0.12, 10, mat(C.light), 0.3, -0.1);
    for (const z of [2.2, -2.2, 3.8, -3.8]) tube(g, 0.25, 1.2, mat(C.metal), 0.8, -0.5, z, 8);
    box(g, 1, 1.4, 0.1, mat(o.team), -3.6, 0.4);
    box(g, 0.8, 0.1, 3, mat(C.light), -3.7, 1.7);
    const boom = tube(g, 0.08, 2.4, mat(C.dark), -4.6, -0.6, 0, 6); boom.rotation.z = -0.35 - Math.PI / 2 + Math.PI / 2;
  },
  aewc(g, o) {
    tube(g, 0.62, 7.6, mat(C.air), 0, 0, 0, 12);
    nose(g, 0.62, 1.3, mat(C.air), 4.45, 0, 0, 12);
    box(g, 1.2, 0.12, 9.4, mat(C.air), 0.3, -0.1);
    for (const z of [2.3, -2.3]) tube(g, 0.28, 1.2, mat(C.metal), 0.9, -0.5, z, 8);
    box(g, 1, 1.4, 0.1, mat(o.team), -3.4, 0.4);
    box(g, 0.2, 0.9, 0.2, mat(C.airDark), -0.8, 0.4); box(g, 0.2, 0.9, 0.2, mat(C.airDark), 0.2, 0.4);
    const dome = cyl(g, 1.8, 1.8, 0.35, mat(C.light), -0.3, 1.2, 0, 20);
    box(g, 3.62, 0.37, 0.12, mat(o.team), -0.3, 1.2);
    g.userData.spin = dome;
  },
  airlifter(g, o) {
    tube(g, 0.9, 7.6, mat(C.airDark), 0, 0, 0, 12);
    nose(g, 0.9, 1.3, mat(C.airDark), 4.45, 0, 0, 12);
    box(g, 1.5, 0.14, 10, mat(C.airDark), 0.6, 0.75);
    for (const z of [2, -2, 3.6, -3.6]) tube(g, 0.25, 1.1, mat(C.metal), 1.1, 0.45, z, 8);
    box(g, 1.2, 1.8, 0.12, mat(C.airDark), -3.6, 0.6);
    box(g, 0.9, 0.12, 3.4, mat(o.team), -3.9, 2.4);
  },
  drone(g, o) {
    tube(g, 0.2, 2.6, mat(C.light), 0, 0, 0, 8);
    sphere(g, 0.3, mat(C.light), 1.3, 0.08, 0);
    box(g, 0.45, 0.05, 6, mat(C.light), 0.1, 0);
    for (const z of [0.35, -0.35]) { const v = box(g, 0.5, 0.55, 0.05, mat(o.team), -1.2, 0, z); v.rotation.x = z > 0 ? -0.6 : 0.6; }
    const prop = box(g, 0.05, 0.9, 0.08, mat(C.dark), -1.4, -0.45, 0);
    g.userData.spin = prop; g.userData.spinAxis = 'x';
  },
  helicopter(g, o) {
    const body = mat(o.camo);
    tube(g, 0.75, 3.2, body, 0.4, 0, 0, 10, 0.6);
    sphere(g, 0.78, body, 2, 0, 0).scale.set(1.2, 0.9, 0.9);
    box(g, 1.1, 0.55, 0.62, mat(C.glass), 2.2, 0.1, 0);
    tube(g, 0.28, 3.6, body, -2.6, 0.25, 0, 8, 0.16);
    box(g, 0.7, 1.1, 0.08, mat(o.team), -4.3, 0.3, 0);
    box(g, 0.5, 0.06, 1.5, body, -4.1, 0.25, 0);
    for (const z of [0.95, -0.95]) {
      box(g, 0.9, 0.08, 0.9, mat(C.airDark), 0.3, -0.1, z * 0.9);
      tube(g, 0.16, 1.1, mat(C.dark), 0.4, -0.3, z * 1.25, 8);
      tube(g, 0.1, 0.9, mat(C.light), 0.5, -0.05, z * 1.4, 6);
    }
    for (const z of [0.55, -0.55]) box(g, 2.6, 0.08, 0.08, mat(C.dark), 0.3, -1.05, z);
    tube(g, 0.06, 0.9, mat(C.dark), 2.8, -0.55, 0, 6);
    cyl(g, 0.12, 0.12, 0.6, mat(C.dark), 0.4, 0.55, 0, 6);
    const rotor = new THREE.Group(); rotor.position.set(0.4, 1.25, 0); g.add(rotor);
    for (let i = 0; i < 4; i++) { const b = box(rotor, 4.6, 0.04, 0.3, mat(C.dark), 2.3, 0, 0); b.geometry = b.geometry; const piv = new THREE.Group(); piv.rotation.y = (i * Math.PI) / 2; rotor.remove(b); piv.add(b); rotor.add(piv); }
    g.userData.spin = rotor;
    const tail = new THREE.Group(); tail.position.set(-4.35, 0.6, 0.12); g.add(tail);
    for (let i = 0; i < 2; i++) { const piv = new THREE.Group(); piv.rotation.z = (i * Math.PI) / 2; box(piv, 0.08, 1.4, 0.06, mat(C.dark), 0, -0.7, 0); tail.add(piv); }
    g.userData.spin2 = tail;
  },
  stealth_bomber(g, o) {
    plate(g, 'bomber', [[2.4, 0], [-1.2, 5.4], [-1.9, 4.6], [-1.2, 3.2], [-2, 1.8], [-1.4, 0], [-2, -1.8], [-1.2, -3.2], [-1.9, -4.6], [-1.2, -5.4]], 0.35, mat(C.stealth), -0.17);
    box(g, 1.2, 0.35, 1.6, mat(C.stealth), 0.6, 0.15);
    box(g, 0.6, 0.12, 0.9, mat(C.glass), 1.2, 0.4);
    box(g, 0.4, 0.04, 2.8, mat(o.team), -0.6, 0.19);
  },
};

function buildUnit(defId, opts) {
  const g = new THREE.Group();
  const o = { team: opts.team, tier: opts.tier ?? 2, camo: CAMO[opts.biome] || CAMO.temperate };
  (UNIT_BUILDERS[defId] || UNIT_BUILDERS.tank)(g, o);
  // Units are drawn larger than life (as in most strategy games) so they
  // stay readable next to buildings from a strategic camera height.
  const domainScale = opts.domain === 'air' ? 1.7 : opts.domain === 'sea' ? 1.25 : 1.55;
  const scale = (opts.tier === 3 ? 1.06 : opts.tier === 1 ? 0.94 : 1) * domainScale;
  return bake(g, scale, opts.domain === 'air' ? 0 : 0.9);
}

const templates = new Map();
// Returns a fresh instance (shared geometry) of a unit model.
export function getUnitModel(defId, opts) {
  const key = `u:${defId}:${opts.team}:${opts.tier}:${opts.biome}`;
  if (!templates.has(key)) templates.set(key, buildUnit(defId, opts));
  return instance(templates.get(key));
}

// ------------------------------------------------------------- buildings
const BUILDING_BUILDERS = {
  capitol(g, o) {
    box(g, 13, 1, 11, mat(C.stone));
    box(g, 9, 4, 6, mat(C.white), 0, 1);
    box(g, 9.1, 0.5, 6.1, mat(o.team), 0, 5);
    cyl(g, 2.2, 2.4, 1.6, mat(C.white), 0, 5.5, 0, 16);
    const dome = sphere(g, 2.3, mat(C.light), 0, 7.1, 0); dome.scale.y = 0.9;
    cyl(g, 0.25, 0.3, 1.2, mat(C.white), 0, 9, 0, 8);
    for (let i = 0; i < 6; i++) cyl(g, 0.3, 0.3, 3.6, mat(C.white), 4.9, 1, -2.5 + i, 8);
    box(g, 1.2, 0.6, 6.4, mat(C.white), 4.9, 4.6);
    flag(g, o, -5.5, 1, 4);
  },
  power_plant(g, o) {
    box(g, 12, 0.5, 10, mat(C.concrete));
    const tower = new THREE.Mesh(geo('cool', () => {
      const pts = [];
      for (let i = 0; i <= 10; i++) { const t = i / 10; pts.push(new THREE.Vector2(2.8 - Math.sin(t * Math.PI * 0.8) * 1.1 + t * 0.2, t * 8)); }
      return new THREE.LatheGeometry(pts, 18);
    }), mat(C.light, { side: THREE.DoubleSide }));
    tower.position.set(-2.5, 0.5, 1.5); g.add(tower);
    box(g, 5, 3.5, 4, mat(C.metal), 3, 0.5, -1.5);
    cyl(g, 0.5, 0.6, 9, mat(C.light), 4.5, 0.5, 2.5, 8);
    cyl(g, 0.52, 0.52, 0.8, mat(o.team), 4.5, 8.2, 2.5, 8);
  },
  farm_water(g, o) {
    for (let i = 0; i < 4; i++) box(g, 4.4, 0.25, 3, mat(i % 2 ? C.field : C.crop), -3 + (i % 2) * 4.6, 0, -2 + Math.floor(i / 2) * 3.4);
    cyl(g, 2.2, 2.2, 0.6, mat(C.concrete), 4.4, 0, 2.2, 16);
    cyl(g, 2, 2, 0.62, mat(C.water), 4.4, 0.02, 2.2, 16);
    for (const [x, z] of [[3.8, -3], [5, -3], [3.8, -1.8], [5, -1.8]]) cyl(g, 0.12, 0.12, 4, mat(C.metal), x, 0, z, 5);
    cyl(g, 1.2, 1.2, 1.8, mat(o.team), 4.4, 4, -2.4, 12);
  },
  oil_derrick(g, o) {
    box(g, 10, 0.4, 9, mat(C.earth));
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const leg = box(g, 0.2, 9, 0.2, mat(C.metal), -2.5 + x * 0.9, 0.4, -1 + z * 0.9); leg.rotation.set(z * 0.08, 0, -x * 0.08); }
    box(g, 0.7, 0.4, 0.7, mat(o.team), -2.5, 9.2, -1);
    box(g, 4, 0.4, 0.4, mat(C.dark), 2.2, 2.8, 2).rotation.z = 0.2;
    box(g, 0.5, 2.6, 0.5, mat(C.dark), 2.2, 0.4, 2);
    box(g, 0.8, 1.2, 0.6, mat(o.team), 4.1, 2.6, 2);
    cyl(g, 1.3, 1.3, 2.6, mat(C.light), 2.5, 0.4, -2.5, 14);
  },
  mine(g, o) {
    cyl(g, 3.5, 2.5, 0.4, mat('#4a4038'), -1, 0, 0, 14);
    box(g, 0.3, 6, 0.3, mat(C.metal), 2, 0, -1.5); box(g, 0.3, 6, 0.3, mat(C.metal), 3.4, 0, -1.5);
    box(g, 2, 0.4, 0.4, mat(o.team), 2.7, 6, -1.5);
    cyl(g, 0.8, 0.8, 0.3, mat(C.dark), 2.7, 6.4, -1.5, 12).rotation.x = Math.PI / 2;
    const belt = box(g, 6, 0.3, 0.8, mat(C.dark), 2, 1.8, 2.2); belt.rotation.z = 0.35;
    const pile = new THREE.Mesh(geo('pile', () => new THREE.ConeGeometry(1.8, 1.8, 7)), mat('#8a7a68')); pile.position.set(-1, 0.9, 0); g.add(pile);
  },
  uranium_mine(g, o) {
    cyl(g, 4, 3, 0.5, mat('#55503f'), -0.5, 0, 0, 14);
    box(g, 0.35, 7, 0.35, mat(C.metal), 2.2, 0, -1.6); box(g, 0.35, 7, 0.35, mat(C.metal), 3.6, 0, -1.6);
    box(g, 2, 0.4, 0.4, mat(o.team), 2.9, 7, -1.6);
    const pile = new THREE.Mesh(geo('upile', () => new THREE.ConeGeometry(1.6, 1.6, 7)), mat('#b7c43a', { emissive: '#2f3a00' })); pile.position.set(-1, 0.8, 0.4); g.add(pile);
    for (let i = 0; i < 3; i++) cyl(g, 0.45, 0.45, 1, mat('#e8c21c'), -3 + i * 1.1, 0.5, 2.8, 10);
    box(g, 2.8, 1.8, 2.2, mat(C.concrete), 2.8, 0.5, 2);
    box(g, 0.9, 0.9, 0.05, mat('#e8c21c'), 2.8, 1.2, 3.12);
  },
  enrichment(g, o) {
    box(g, 12, 0.3, 10, mat(C.concrete));
    box(g, 10, 3.2, 5, mat('#c9c6bc'), -0.5, 0.3, -1.8);
    box(g, 10.1, 0.4, 5.1, mat(o.team), -0.5, 3.5, -1.8);
    for (let i = 0; i < 6; i++) for (let r = 0; r < 2; r++) cyl(g, 0.38, 0.38, 3, mat(C.light), -4.2 + i * 1.5, 0.3, 2 + r * 1.4, 10);
    cyl(g, 0.55, 0.7, 7, mat(C.light), 4.6, 0.3, -3.6, 10);
    box(g, 1, 1, 0.06, mat('#e8c21c'), -0.5, 1.6, 0.73);
  },
  // offshore gas rig: legs into the sea, platform, derrick and a flare stack
  gas_rig(g, o) {
    for (const [x, z] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) cyl(g, 0.45, 0.55, 5, mat(C.metal), x, -4, z, 8);
    box(g, 8.4, 0.7, 8.4, mat(C.concrete), 0, 1);
    box(g, 3.2, 2.2, 3, mat(C.white), -2, 1.7, -2);
    box(g, 3.22, 0.3, 3.02, mat(o.team), -2, 3.9, -2);
    for (const [x, z] of [[1, 0.5], [3, 0.5], [1, 2.5], [3, 2.5]]) { const leg = box(g, 0.2, 7, 0.2, mat(C.yellow), x, 1.7, z); leg.rotation.set((z - 1.5) * -0.06, 0, (x - 2) * 0.06); }
    box(g, 0.8, 0.4, 0.8, mat(o.team), 2, 8.6, 1.5);
    const stack = box(g, 0.3, 0.3, 5, mat(C.metal), -3.2, 4.5, 2.6); stack.rotation.x = 0.9;
    sphere(g, 0.5, mat('#ffb347', { emissive: '#ff7a1a' }), -3.2, 6.5, 4.6);
    cyl(g, 1.3, 1.3, 0.2, mat('#3d6a3a'), 2.3, 1.7, -2.6, 12);
  },
  house(g, o) {
    box(g, 5, 0.25, 5, mat(C.field));
    box(g, 3.4, 2.2, 2.8, mat('#e7dcc5'), 0, 0.25);
    const roof = new THREE.Mesh(geo('hroof', () => new THREE.CylinderGeometry(0, 2.6, 1.6, 4, 1).rotateY(Math.PI / 4)), mat(o.team));
    roof.scale.set(1, 1, 0.85); roof.position.set(0, 3.25, 0); g.add(roof);
    box(g, 0.7, 1.2, 0.08, mat('#6b4a2f'), 0.5, 0.25, 1.42);
    box(g, 0.6, 0.6, 0.08, mat(C.glass), -0.9, 1.1, 1.42);
    box(g, 0.4, 1.2, 0.4, mat(C.roof), -1, 3, -0.6);
  },
  complex(g, o) {
    box(g, 12, 0.3, 12, mat(C.concrete));
    const towers = [[-3, -3, 14], [3, -2.5, 10], [-2.5, 3, 8], [3, 3, 12]];
    for (const [x, z, h] of towers) {
      box(g, 3.6, h, 3.6, mat('#d9d4c8'), x, 0.3, z);
      for (let y = 1.4; y < h - 0.5; y += 1.4) box(g, 3.64, 0.45, 3.64, mat(C.glass), x, 0.3 + y, z);
      box(g, 3.7, 0.4, 3.7, mat(o.team), x, 0.3 + h, z);
    }
    box(g, 4, 0.1, 4, mat(C.field), 0, 0.3, 0);
  },
  army_base(g, o) {
    box(g, 13, 0.3, 11, mat(C.concrete));
    for (const z of [-3, 1]) { box(g, 8, 2, 2.6, mat('#7d806a'), -1, 0.3, z); box(g, 8.1, 0.3, 2.7, mat(o.team), -1, 2.3, z); }
    for (const [x, z, w, d] of [[0, 5.3, 13, 0.3], [0, -5.3, 13, 0.3], [6.3, 0, 0.3, 10.6], [-6.3, 0, 0.3, 10.6]]) box(g, w, 1, d, mat(C.concrete), x, 0, z);
    box(g, 1.2, 5, 1.2, mat(C.metal), 5, 0, 4.2);
    box(g, 1.8, 0.8, 1.8, mat(C.metal), 5, 5, 4.2);
    flag(g, o, 4.2, 0.3, -4.2, 0.6);
  },
  factory(g, o) {
    box(g, 14, 0.3, 11, mat(C.concrete));
    box(g, 11, 4, 8, mat('#8e8a80'), -0.5, 0.3);
    for (let i = 0; i < 4; i++) { const s = box(g, 2.6, 1.6, 8, mat(C.roof), -4.4 + i * 2.6, 4.2, 0); s.rotation.z = 0.55; }
    box(g, 11.1, 0.5, 0.2, mat(o.team), -0.5, 2.8, 4.05);
    cyl(g, 0.45, 0.55, 8, mat(C.light), 5.6, 0.3, -3, 8);
    box(g, 0.2, 3, 3.6, mat(C.dark), 5.05, 0.3, 1);
  },
  shipyard(g, o) {
    box(g, 14, 1, 11, mat(C.concrete), 0, -0.4);
    box(g, 12, 0.2, 3.4, mat('#3a5562'), 0, 0.5, -2.5);
    for (const x of [-5, 5]) box(g, 0.6, 8, 0.6, mat(o.team), x, 0.6, -4.6);
    box(g, 11, 0.8, 0.8, mat(o.team), 0, 8.6, -4.6);
    box(g, 0.4, 2, 0.4, mat(C.dark), 1, 6.6, -4.6);
    box(g, 5, 3.6, 4, mat('#8e8a80'), -3.5, 0.6, 3);
    box(g, 4, 2.6, 3, mat(C.roof), 3.5, 0.6, 3.4);
  },
  airbase(g, o) {
    box(g, 22, 0.2, 3.4, mat(C.tarmac), 0, 0, -3);
    for (let i = 0; i < 6; i++) box(g, 1.6, 0.02, 0.25, mat(C.white), -9 + i * 3.6, 0.21, -3);
    const hangar = new THREE.Mesh(geo('hangar', () => new THREE.CylinderGeometry(2.8, 2.8, 6, 14, 1, false, 0, Math.PI).rotateZ(Math.PI / 2).rotateY(Math.PI / 2)), mat(C.metal, { side: THREE.DoubleSide }));
    hangar.position.set(-3, 0, 3.4); g.add(hangar);
    box(g, 4, 0.2, 6, mat(C.concrete), 3, 0, 3.4);
    box(g, 1.4, 5, 1.4, mat(C.light), 7.5, 0, 3.5);
    box(g, 2.2, 1.3, 2.2, mat(C.glass), 7.5, 5, 3.5);
    box(g, 2.3, 0.3, 2.3, mat(o.team), 7.5, 6.3, 3.5);
  },
  radar(g, o) {
    box(g, 6, 0.3, 6, mat(C.concrete));
    for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(g, 0.25, 6, 0.25, mat(C.metal), x, 0.3, z);
    box(g, 2.4, 0.3, 2.4, mat(o.team), 0, 6.2, 0);
    const head = new THREE.Group(); head.position.set(0, 7, 0); g.add(head);
    const dish = box(head, 0.3, 2.2, 5, mat(C.light), 0.4, -0.6, 0); dish.rotation.z = -0.3;
    box(head, 0.6, 0.6, 0.6, mat(C.dark), -0.2, -0.6, 0);
    g.userData.spin = head; g.userData.spinAxis = 'y';
  },
  camo_tower(g, o) {
    // a slim lattice mast with a spinning field emitter on top and a small generator shed
    cyl(g, 2.3, 2.5, 0.35, mat(C.concrete), 0, 0, 0, 12);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      const leg = box(g, 0.22, 9.4, 0.22, mat(C.metal), Math.cos(a) * 1.05, 0.3, Math.sin(a) * 1.05);
      leg.rotation.set(Math.sin(a) * 0.1, 0, -Math.cos(a) * 0.1);
    }
    for (const y of [2.6, 5, 7.2]) cyl(g, 0.95 - y * 0.06, 0.95 - y * 0.06, 0.12, mat(C.metal), 0, y, 0, 6);
    cyl(g, 0.55, 0.55, 0.5, mat(o.team), 0, 9.3, 0, 10);
    const head = new THREE.Group(); head.position.set(0, 10.3, 0); g.add(head);
    const ring = new THREE.Mesh(geo('camoring', () => new THREE.TorusGeometry(1.25, 0.16, 6, 20).rotateX(Math.PI / 2)), mat('#7ff5d6', { emissive: '#21b38f' }));
    head.add(ring);
    for (let i = 0; i < 3; i++) { const fin = box(head, 0.12, 1.1, 0.9, mat(C.light), 0, -0.4, 0); fin.rotation.y = (i / 3) * Math.PI * 2; fin.position.set(Math.cos((i / 3) * Math.PI * 2) * 0.7, -0.4, Math.sin((i / 3) * Math.PI * 2) * 0.7); }
    sphere(head, 0.42, mat('#9ffbe3', { emissive: '#2fd9b0' }), 0, 0.2, 0);
    g.userData.spin = head; g.userData.spinAxis = 'y';
    box(g, 1.5, 1.1, 1.1, mat('#6e7356'), 1.6, 0.35, 1.2);
    cyl(g, 0.12, 0.12, 0.8, mat(C.dark), 2.1, 1.45, 1.4, 6);
  },
  sam_site(g, o) {
    box(g, 7, 0.3, 7, mat(C.concrete));
    const launcher = new THREE.Group(); launcher.position.set(0, 1, 0); g.add(launcher);
    box(launcher, 1.4, 0.8, 1.4, mat(C.metal), 0, 0, 0);
    const rack = new THREE.Group(); rack.position.set(0, 1, 0); rack.rotation.z = 0.7; launcher.add(rack);
    for (const [y, z] of [[0, 0.5], [0, -0.5], [0.8, 0.5], [0.8, -0.5]]) tube(rack, 0.35, 3.6, mat(o.camo || '#69704f'), 0, y, z, 8);
    box(g, 1.6, 2.4, 0.3, mat(C.light), -2.5, 0.3, 2.5);
    box(g, 1.6, 0.3, 0.32, mat(o.team), -2.5, 2.7, 2.5);
    g.userData.turret = launcher;
  },
  abm_site(g, o) {
    box(g, 9, 0.3, 8, mat(C.concrete));
    const face = box(g, 4.5, 5, 3, mat(C.light), -2, 0.3, 0); face.rotation.z = 0.3;
    box(g, 2, 2, 2.2, mat(o.team), -1.4, 2, 0);
    for (let i = 0; i < 3; i++) { cyl(g, 0.35, 0.35, 5, mat(C.white), 2.6, 0.3, -2 + i * 2, 8); const n = new THREE.Mesh(geo('abmn', () => new THREE.ConeGeometry(0.35, 1, 8)), mat(o.team)); n.position.set(2.6, 5.8, -2 + i * 2); g.add(n); }
  },
  missile_base(g, o) {
    const mound = sphere(g, 5, mat(o.camo || '#5e6b3c'), 0, 0, 0); mound.scale.set(1.3, 0.35, 1.1);
    cyl(g, 1.6, 1.6, 0.35, mat(C.concrete), 2.8, 1.1, 0, 14);
    const door = box(g, 2.6, 0.2, 1.4, mat(C.dark), 2.8, 1.45, 0.7); door.rotation.x = -0.3;
    box(g, 2.6, 0.2, 0.2, mat(o.team), 2.8, 1.5, -0.8);
  },
  hospital(g, o) {
    box(g, 10, 0.3, 9, mat(C.concrete));
    box(g, 7, 5, 4, mat(C.white), -0.5, 0.3, -1);
    box(g, 3, 3, 3, mat(C.white), 3.2, 0.3, 2);
    box(g, 7.05, 0.5, 4.05, mat(o.team), -0.5, 4, -1);
    box(g, 0.4, 1.4, 0.1, mat('#2fb36b'), -0.5, 2.2, 1.06); box(g, 1.4, 0.4, 0.1, mat('#2fb36b'), -0.5, 2.7, 1.06);
    cyl(g, 1.3, 1.3, 0.1, mat(C.dark), -0.5, 5.3, -1, 14);
  },
  university(g, o) {
    box(g, 10, 0.6, 8, mat(C.stone));
    box(g, 8, 4, 5, mat(C.stone), 0, 0.6, -0.5);
    for (let i = 0; i < 6; i++) cyl(g, 0.28, 0.28, 3.4, mat(C.white), -2.5 + i, 0.6, 2.4, 8);
    const ped = new THREE.Mesh(geo('ped', () => new THREE.CylinderGeometry(0, 3.6, 1.4, 3).rotateX(Math.PI / 2).rotateY(Math.PI / 2)), mat(o.team));
    ped.scale.set(1, 1, 0.3); ped.position.set(0, 4.9, 2.4); g.add(ped);
    box(g, 8.1, 0.4, 5.1, mat(C.roof), 0, 4.6, -0.5);
  },
  stadium(g, o) {
    const bowl = new THREE.Mesh(geo('bowl', () => new THREE.CylinderGeometry(6, 5, 3, 24, 1, true)), mat(C.light, { side: THREE.DoubleSide }));
    bowl.position.y = 1.5; bowl.scale.z = 0.75; g.add(bowl);
    const ring = new THREE.Mesh(geo('ring', () => new THREE.TorusGeometry(6, 0.25, 6, 24).rotateX(Math.PI / 2)), mat(o.team));
    ring.position.y = 3; ring.scale.z = 0.75; g.add(ring);
    const pitch = cyl(g, 4.6, 4.6, 0.3, mat(C.field), 0, 0, 0, 20); pitch.scale.z = 0.75;
  },
  transit_hub(g, o) {
    box(g, 14, 0.3, 9, mat(C.concrete));
    box(g, 6, 3, 4, mat(C.stone), -3, 0.3, -2);
    box(g, 6.1, 0.4, 4.1, mat(o.team), -3, 3.3, -2);
    for (const z of [2.2, 3.4]) box(g, 14, 0.15, 0.15, mat(C.metal), 0, 0.3, z);
    box(g, 6, 1.6, 1.2, mat(o.team), 2.5, 0.5, 2.8);
    box(g, 2, 1.4, 1.2, mat(C.white), 6.2, 0.5, 2.8);
  },
};

function flag(g, o, x, y, z, s = 1) {
  cyl(g, 0.12, 0.12, 9 * s, mat(C.light), x, y, z, 6);
  if (!o.flagTexture) return;
  const f = new THREE.Mesh(geo('flag', () => new THREE.PlaneGeometry(3.2, 2)), new THREE.MeshLambertMaterial({ map: o.flagTexture, side: THREE.DoubleSide }));
  f.scale.setScalar(s);
  f.position.set(x + 1.65 * s, y + 9 * s - 1.1 * s, z);
  g.add(f);
  g.userData.flag = f;
}

export function getBuildingModel(defId, opts) {
  const key = `b:${defId}:${opts.team}:${opts.biome}:${opts.flagKey || ''}`;
  if (!templates.has(key)) {
    const g = new THREE.Group();
    const o = { team: opts.team, flagTexture: opts.flagTexture, camo: CAMO[opts.biome] };
    (BUILDING_BUILDERS[defId] || BUILDING_BUILDERS.army_base)(g, o);
    templates.set(key, bake(g, 1, 2.2));
  }
  return instance(templates.get(key));
}

// ------------------------------------------------------------------ baking
// Each model is assembled from many primitives. To keep draw calls low on
// phones, all static parts are merged into one vertex-coloured mesh; parts
// that move (turrets, radar dishes, propellers) are merged separately.
// Each vertex also carries its glow (lights, hot noses) and its surface:
// glass and metal shine, concrete stays matt. Parts near the ground are
// darkened a little, as real contact shadow would do.
const DYNAMIC = ['turret', 'spin', 'spin2', 'flag'];
const SURF = new Map([
  [C.glass, [0.12, 0.1]], [C.water, [0.1, 0]],
  [C.metal, [0.42, 0.5]], [C.light, [0.4, 0.42]], [C.white, [0.5, 0.15]], [C.dark, [0.55, 0.3]],
  [C.naval, [0.5, 0.35]], [C.navalDark, [0.5, 0.35]], [C.deck, [0.8, 0.1]], [C.air, [0.38, 0.45]], [C.airDark, [0.42, 0.4]],
  [C.stealth, [0.55, 0.25]], [C.stone, [0.9, 0]], [C.concrete, [0.92, 0]], [C.tarmac, [0.95, 0]], [C.earth, [1, 0]],
  [C.field, [1, 0]], [C.crop, [1, 0]], [C.roof, [0.7, 0.2]],
].map(([hex, v]) => [new THREE.Color(hex).getHexString(), v]));
const SURF_DEFAULT = [0.7, 0.06];
// Light walls of buildings get rows of windows (drawn by the shader).
const FACADE = new Set([C.white, '#d9d4c8', '#8e8a80'].map((hex) => new THREE.Color(hex).getHexString()));

function bakedLook(material) {
  material.onBeforeCompile = (shader) => {
    withCloudShade(shader);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 emis;\nattribute vec2 surf;\nattribute vec2 fac;\nvarying vec3 vEmis;\nvarying vec2 vSurf;\nvarying vec2 vFac;\nvarying vec3 vFacN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvEmis = emis;\nvSurf = surf;\nvFac = fac;\nvFacN = normalize(mat3(modelMatrix) * objectNormal);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEmis;\nvarying vec2 vSurf;\nvarying vec2 vFac;\nvarying vec3 vFacN;\nfloat gWin = 0.0;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          // light weathering so surfaces don't look like plastic
          vec2 a = vec2(vCloudW.x + vCloudW.z, vCloudW.y * 1.7) * 0.13;
          float w1 = texture2D(uCloudTex, a).r;
          float w2 = texture2D(uCloudTex, vCloudW.xz * 0.21 + vCloudW.y * 0.07).r;
          diffuseColor.rgb *= 0.86 + 0.24 * (w1 * 0.5 + w2 * 0.5);
          // windows on building walls, fading to a soft tint far away
          vec3 fn = normalize(vFacN);
          if (vFac.y > 0.0 && abs(fn.y) < 0.3) {
            float u = abs(fn.x) > abs(fn.z) ? vCloudW.z : vCloudW.x;
            float y = vFac.x;
            float rows = step(0.9, y) * step(y, vFac.y - 0.55);
            float cx = fract(u * 0.62 + 0.1), cy = fract((y - 0.9) * 0.71);
            float win = rows * step(0.22, cx) * step(cx, 0.74) * step(0.3, cy) * step(cy, 0.82);
            float far = smoothstep(110.0, 260.0, length(cameraPosition - vCloudW));
            gWin = mix(win, rows * 0.3, far);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.07, 0.1, 0.14), gWin * 0.85);
          }
        }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vEmis * 2.2;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(vSurf.x, 0.1, gWin);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(vSurf.y, 0.6, gWin);');
  };
  material.customProgramCacheKey = () => `baked-${material.type}-v4`;
  return material;
}
const BAKED = {
  standard: bakedLook(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.7, metalness: 0.06, envMapIntensity: 0.85 })),
  simple: bakedLook(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })),
};
let bakedMaterial = GFX.p.standard ? BAKED.standard : BAKED.simple;

// Graphics quality: models use full shading (sky reflections, shine) or
// simple shading. Swaps the material on templates and on what is in the scene.
export function setModelLook(standard, scene) {
  const next = standard ? BAKED.standard : BAKED.simple;
  if (next === bakedMaterial) return;
  const prev = bakedMaterial;
  bakedMaterial = next;
  const swap = (o) => { if (o.material === prev) o.material = next; };
  for (const t of templates.values()) t.traverse(swap);
  scene?.traverse(swap);
}

function collect(node, rootInv, skip, out, reach, building) {
  if (skip.has(node)) return;
  if (node.isMesh && !node.material.map) {
    const src = node.geometry.index ? node.geometry.toNonIndexed() : node.geometry;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', src.attributes.position.clone());
    g.setAttribute('normal', src.attributes.normal.clone());
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(rootInv, node.matrixWorld));
    const col = node.material.color;
    const em = node.material.emissive || BLACK;
    const [rough, metal] = SURF.get(col.getHexString()) || SURF_DEFAULT;
    const n = g.attributes.position.count;
    const arr = new Float32Array(n * 3), emis = new Float32Array(n * 3), surf = new Float32Array(n * 2), fac = new Float32Array(n * 2).fill(-1);
    const pos = g.attributes.position;
    if (building && node.geometry.type === 'BoxGeometry' && FACADE.has(col.getHexString())) {
      g.computeBoundingBox();
      const b = g.boundingBox, h = b.max.y - b.min.y;
      if (h >= 2.6 && Math.max(b.max.x - b.min.x, b.max.z - b.min.z) >= 2.8) {
        for (let i = 0; i < n; i++) { fac[i * 2] = pos.getY(i) - b.min.y; fac[i * 2 + 1] = h; }
      }
    }
    for (let i = 0; i < n; i++) {
      let ao = 1;
      if (reach > 0) { const t = Math.min(1, Math.max(0, pos.getY(i) / reach)); ao = 0.6 + 0.4 * t * t * (3 - 2 * t); }
      arr[i * 3] = col.r * ao; arr[i * 3 + 1] = col.g * ao; arr[i * 3 + 2] = col.b * ao;
      emis[i * 3] = em.r; emis[i * 3 + 1] = em.g; emis[i * 3 + 2] = em.b;
      surf[i * 2] = rough; surf[i * 2 + 1] = metal;
    }
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    g.setAttribute('emis', new THREE.BufferAttribute(emis, 3));
    g.setAttribute('surf', new THREE.BufferAttribute(surf, 2));
    g.setAttribute('fac', new THREE.BufferAttribute(fac, 2));
    out.push(g);
  }
  for (const c of node.children) collect(c, rootInv, skip, out, reach, building);
}
const BLACK = new THREE.Color(0, 0, 0);

function bakeNode(node, skip, reach = 0) {
  node.updateMatrixWorld(true);
  const parts = [];
  collect(node, new THREE.Matrix4().copy(node.matrixWorld).invert(), skip, parts, reach, reach > 2);
  if (!parts.length) return null;
  const mesh = new THREE.Mesh(mergeGeometries(parts), bakedMaterial);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function bake(g, scale, reach = 0) {
  const dyn = {};
  for (const k of DYNAMIC) if (g.userData[k]) dyn[k] = g.userData[k];
  const spinAxis = g.userData.spinAxis;
  g.userData = {};
  const skip = new Set(Object.values(dyn));
  const root = new THREE.Group();
  const body = bakeNode(g, skip, reach);
  if (body) root.add(body);
  for (const [k, node] of Object.entries(dyn)) {
    let holder;
    if (k === 'flag') { holder = node; node.parent.remove(node); }
    else {
      holder = new THREE.Group();
      holder.position.copy(node.position); holder.rotation.copy(node.rotation); holder.scale.copy(node.scale);
      const savedP = node.position.clone(), savedR = node.rotation.clone(), savedS = node.scale.clone();
      node.position.set(0, 0, 0); node.rotation.set(0, 0, 0); node.scale.set(1, 1, 1);
      const m = bakeNode(node, new Set());
      node.position.copy(savedP); node.rotation.copy(savedR); node.scale.copy(savedS);
      if (m) holder.add(m);
    }
    holder.name = k;
    root.add(holder);
  }
  root.scale.setScalar(scale);
  root.userData.spinAxis = spinAxis || 'y';
  return root;
}

function instance(template) {
  const m = template.clone(true);
  for (const k of DYNAMIC) { const n = m.getObjectByName(k); if (n) m.userData[k] = n; }
  return m;
}

// ----------------------------------------------------------- projectiles
export function makeProjectileModel(kind, team) {
  const g = new THREE.Group();
  const glow = mat('#ffd27a', { emissive: '#ffb347' });
  switch (kind) {
    case 'shell': sphere(g, 0.3, glow); break;
    case 'rocket': tube(g, 0.15, 1.2, mat(C.light), 0, 0, 0, 6); nose(g, 0.15, 0.4, mat(C.dark), 0.8); break;
    case 'torpedo': tube(g, 0.2, 1.6, mat(C.dark), 0, 0, 0, 6); break;
    case 'bomb': tube(g, 0.35, 1.4, mat(C.dark), 0, 0, 0, 8); nose(g, 0.35, 0.5, mat(C.dark), 0.95); break;
    case 'ballistic':
      tube(g, 0.5, 4, mat(C.white), 0, 0, 0, 10); nose(g, 0.5, 1.4, mat(team || C.dark), 2.7, 0, 0, 10);
      box(g, 0.8, 0.05, 1.6, mat(C.dark), -1.7, -0.02); break;
    case 'mirv':
      tube(g, 0.6, 4.6, mat(C.white), 0, 0, 0, 10); nose(g, 0.6, 1.4, mat(C.dark), 3.0, 0, 0, 10);
      tube(g, 0.62, 0.5, mat(team || C.dark), 1.6, 0, 0, 10);
      box(g, 0.9, 0.05, 1.8, mat(C.dark), -2, -0.02); break;
    case 'warhead':
      nose(g, 0.32, 1.3, mat(C.dark), 0.2, 0, 0, 8); tube(g, 0.32, 0.4, mat(C.metal), -0.6, 0, 0, 8); break;
    case 'nuclear':
      tube(g, 0.6, 4.6, mat(C.white), 0, 0, 0, 10); nose(g, 0.6, 1.6, mat('#f2c230'), 3.1, 0, 0, 10);
      box(g, 0.9, 0.05, 1.8, mat(C.dark), -2, -0.02); break;
    case 'hbomb': // fat gravity bomb with a yellow band and tail fins
      tube(g, 0.8, 3.2, mat('#3a3f45'), 0, 0, 0, 12); nose(g, 0.8, 1.2, mat('#3a3f45'), 2.2, 0, 0, 12);
      tube(g, 0.82, 0.5, mat('#f2c230'), 0.9, 0, 0, 12);
      box(g, 0.8, 0.06, 2.2, mat(C.dark), -1.8, 0); box(g, 0.8, 2.2, 0.06, mat(C.dark), -1.8, -1.1); break;
    case 'hpm': // hypersonic glide vehicle: dark wedge with a glowing hot nose
      tube(g, 0.34, 3.2, mat('#2b2f36'), 0, 0, 0, 8); nose(g, 0.34, 1.4, mat('#ff9b4a', { emissive: '#ff6a1a' }), 2.3, 0, 0, 8);
      box(g, 1.6, 0.05, 1.5, mat('#2b2f36'), -0.6, -0.1); box(g, 0.5, 0.5, 0.05, mat(team || C.dark), -1.3, 0.25); break;
    case 'cruise':
      tube(g, 0.25, 2.2, mat(C.light), 0, 0, 0, 8); nose(g, 0.25, 0.6, mat(C.dark), 1.4);
      box(g, 0.4, 0.04, 1.8, mat(C.light), 0, 0); break;
    default: // missile, sam, abm
      tube(g, 0.16, 1.8, mat(C.white), 0, 0, 0, 6); nose(g, 0.16, 0.5, mat(kind === 'abm' ? '#3b7dd8' : C.dark), 1.15, 0, 0, 6);
  }
  return g;
}

// Rubble left by a demolished building: broken slabs and blocks.
const rubbleGeo = new THREE.BoxGeometry(1, 1, 1);
const rubbleMats = ['#8d877c', '#a29b8f', '#6f6a62', '#b3a690'].map((c) => new THREE.MeshLambertMaterial({ color: c }));
export function makeRubble(r, seed = 1) {
  const g = new THREE.Group();
  let s = (seed * 9301 + 49297) % 233280;
  const rand = () => { s = (s * 9301 + 49297) % 233280; return s / 233280; };
  const n = Math.round(10 + r * 2.5);
  for (let i = 0; i < n; i++) {
    const a = rand() * 6.28, d = Math.sqrt(rand()) * r * 0.95;
    const m = new THREE.Mesh(rubbleGeo, rubbleMats[i % rubbleMats.length]);
    const sz = 0.6 + rand() * 1.6;
    m.scale.set(sz * (1 + rand()), sz * (0.4 + rand() * 0.6), sz);
    m.position.set(Math.cos(a) * d, sz * 0.25, Math.sin(a) * d);
    m.rotation.set(rand() * 0.8, rand() * 3, rand() * 0.8);
    m.castShadow = true;
    g.add(m);
  }
  const base = new THREE.Mesh(new THREE.CircleGeometry(r * 1.05, 18).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: '#6a6157' }));
  base.position.y = 0.08;
  g.add(base);
  return g;
}

// Parachute canopy for paratroopers (sits above the unit).
export function makeParachute(team) {
  const g = new THREE.Group();
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(3.2, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2.4), mat('#e9e4d4', { side: THREE.DoubleSide }));
  canopy.scale.y = 0.6;
  canopy.position.y = 2;
  g.add(canopy);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.75, 0.5, 14, 1, true), mat(team, { side: THREE.DoubleSide }));
  band.position.y = 2.3;
  g.add(band);
  const lineMat = new THREE.LineBasicMaterial({ color: '#333' });
  const pts = [];
  for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; pts.push(new THREE.Vector3(0, -3.5, 0), new THREE.Vector3(Math.cos(a) * 2.7, 2.1, Math.sin(a) * 2.7)); }
  g.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), lineMat));
  return g;
}

export const MODEL_COLOURS = C;

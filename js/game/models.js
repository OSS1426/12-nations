// Every 3D model in the game: units, buildings, missiles, rubble and
// parachutes. The shapes are in models/; this file hands out copies and moves
// their parts (turrets, guns, rotors, radars, cranes, doors, wheels, flames).

import * as THREE from 'three';
import { Kit } from './models/kit.js';
import { FLEET, Template, Model, ghostOf } from './models/fleet.js';
import { CAMO_INDEX } from './models/surface.js';
import { ATMOS } from './scene.js';
import { LAND } from './models/land.js';
import { SEA } from './models/sea.js';
import { AIR } from './models/air.js';
import { BUILD } from './models/buildings.js';
import { ROCKETS } from './models/rockets.js';
import { DEBRIS } from './models/debris.js';

const UNIT_SHAPES = { ...LAND, ...SEA, ...AIR };
const templates = new Map();

function template(key, shape, tier, scale) {
  let t = templates.get(key);
  if (!t) {
    t = new Template((lod) => { const k = new Kit({ lod, tier }); shape(k); return k.finish(); }, scale);
    templates.set(key, t);
  }
  return t;
}

// Units are drawn larger than life (as in most strategy games) so they stay
// readable next to buildings from a strategic camera height.
function unitTemplate(defId, tier = 2) {
  const id = UNIT_SHAPES[defId] ? defId : 'tank';
  const domain = AIR[id] ? 1.7 : SEA[id] ? 1.25 : 1.55;
  return template(`u:${id}:${tier}`, UNIT_SHAPES[id], tier, domain * (tier === 3 ? 1.06 : tier === 1 ? 0.94 : 1));
}
const buildingTemplate = (defId) => template(`b:${defId}`, BUILD[defId] || BUILD.army_base, 2, 1);
const rocketTemplate = (kind) => template(`p:${kind}`, ROCKETS[kind] || ROCKETS.missile, 2, 1);

export function getUnitModel(defId, { team, tier = 2, biome } = {}) {
  return new Model(unitTemplate(defId, tier), { team, camo: CAMO_INDEX[biome] || 0 });
}

export function getBuildingModel(defId, { team, biome, flagTexture } = {}) {
  const m = new Model(buildingTemplate(defId), { team, camo: CAMO_INDEX[biome] || 0 });
  const at = m.spots.flag;
  if (at && flagTexture) {
    const f = new THREE.Mesh(flagGeo, flagMaterial(flagTexture));
    f.position.set(at[0], at[1] - 0.12, at[2]);
    f.castShadow = true;
    m.add(f);
    m.userData.flag = f;
  }
  return m;
}

export function getGhost(defId, material) { return ghostOf(buildingTemplate(defId), material); }

export function makeProjectileModel(kind, team) {
  const m = new Model(rocketTemplate(kind), { team });
  m.rotation.order = 'XYZ';
  return m;
}

// Rubble left by a demolished building, and the ruin of a destroyed one.
export function makeRubble(r, seed = 1) {
  const v = Math.abs(seed) % 3;
  const m = new Model(template(`r:${v}`, (k) => DEBRIS.rubble(k, v), 2, 1), { team: '#8d8a84', seed: (seed * 0.317) % 1 });
  m.scale.set(r / 5, Math.min(1.25, 0.55 + r / 9), r / 5);
  m.rotation.y = (seed * 1.7) % 6.28;
  const g = new THREE.Group();
  g.add(m);
  return g;
}

// Scaffolding and a tower crane for a building site.
export function makeScaffold(r, height, team) {
  const g = new THREE.Group();
  const s = new Model(template('scaffold', DEBRIS.scaffold, 2, 1), { team });
  s.scale.set(r / 5, Math.max(0.5, height / 5.2), r / 5);
  const c = new Model(template('tower', DEBRIS.tower, 2, 1), { team });
  c.scale.setScalar(Math.max(0.55, Math.min(1.5, r / 7)) * Math.max(1, height / 9));
  c.position.set(-r * 0.98, 0, r * 0.98);
  g.add(s, c);
  g.userData.jib = c.part.jib;
  return g;
}

// Parachute canopy for paratroopers (sits above the unit).
export function makeParachute(team) { return new Model(template('chute', DEBRIS.parachute, 2, 1), { team }); }

export function setModelLook(standard) { FLEET.setLook(standard); }

// Makes the light versions of what a battle needs while the player is still in
// the menus, a few milliseconds at a time.
let warming = null;
export function warmModels() {
  if (warming) return;
  const todo = [
    ...Object.keys(BUILD).map((id) => () => buildingTemplate(id)),
    ...Object.keys(UNIT_SHAPES).map((id) => () => unitTemplate(id, 2)),
    ...Object.keys(ROCKETS).map((id) => () => rocketTemplate(id)),
  ];
  const idle = window.requestIdleCallback || ((fn) => setTimeout(() => fn({ timeRemaining: () => 8 }), 60));
  warming = (d) => {
    do { const f = todo.shift(); if (!f) return; f(); } while (d.timeRemaining() > 12);
    idle(warming);
  };
  idle(warming);
}

// ------------------------------------------------------------------- flags
const flagGeo = new THREE.PlaneGeometry(3.0, 1.9, 14, 4).translate(1.56, -0.95, 0);
const flagMats = new Map();
function flagMaterial(map) {
  let m = flagMats.get(map);
  if (m) return m;
  m = new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, roughness: 0.85, metalness: 0 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uT = ATMOS.uAtmosT;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT;')
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        float fk = clamp(position.x / 3.0, 0.0, 1.0), fp = position.x * 2.3 - uT * 6.0 + position.y * 0.6;
        objectNormal = normalize(vec3(-cos(fp) * 0.62 * fk, 0.0, 1.0));`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed.z += sin(fp) * 0.27 * fk; transformed.y -= fk * fk * 0.18 + sin(fp * 0.7) * 0.05 * fk;`);
  };
  flagMats.set(map, m);
  return m;
}

// ----------------------------------------------------------- moving parts
const near = (a, b, step) => (Math.abs(b - a) <= step ? b : a + Math.sign(b - a) * step);
const wrap = (a) => { a = (a + Math.PI) % (Math.PI * 2); return a < 0 ? a + Math.PI : a - Math.PI; };

// Which way a gun or launcher points: turret turn and barrel height.
function aimAt(e, node, opts, scale) {
  const a = e.aim;
  const dist = Math.hypot(a.x - e.x, a.z - e.z) || 1;
  const yaw = wrap(-(Math.atan2(a.z - e.z, a.x - e.x) - e.heading));
  let el = opts?.el ?? Math.atan2((a.y ?? 0) - (e.y + (node ? 1.6 * scale : 0)), dist);
  if (opts?.el != null && a.y > e.y + 6) el = Math.max(el, Math.atan2(a.y - e.y, dist));
  return { yaw, el: Math.max(opts?.elMin ?? -0.12, Math.min(opts?.elMax ?? 1.25, el)) };
}

// Moves the parts of a unit or building for this frame. t: match time.
export function animateModel(e, dt, t) {
  const m = e.model, st = m.state, parts = m.tpl.parts;
  if (!parts) return;
  const scale = m.scale.x;
  const unit = e.kind === 'unit';
  const busy = !unit && !e.constructed;
  // wheels, tracks and legs turn with the ground covered
  if (unit && e.domain === 'ground') {
    if (e._rx !== undefined) {
      const dx = e.x - e._rx, dz = e.z - e._rz, d = Math.hypot(dx, dz);
      if (d < 6) st.roll += ((dx * Math.cos(e.heading) + dz * Math.sin(e.heading) < 0 ? -d : d) / scale) * (e.defId === 'soldiers' ? 1.25 : 1);
      if (st.roll > 1e4) st.roll -= 1e4;
    }
    e._rx = e.x; e._rz = e.z;
  }
  const k = 1 - Math.max(0, e.hp) / (e.maxHp || 1);
  st.damage = busy ? 0 : Math.max(0, Math.min(1, (k - 0.12) * (unit ? 1 : 0.72)));
  e.recoil = Math.max(0, (e.recoil || 0) - dt * 3.2);
  e.launchT = Math.max(0, (e.launchT || 0) - dt);
  const aiming = e.targetId != null || e.targetProjId != null || e.launchT > 0;
  for (let i = 1; i < parts.length; i++) {
    const o = parts[i].opts, n = m.nodes[i], name = parts[i].name;
    if (n.fx) {
      if (o.jet) n.power = near(n.power, e.landed ? 0 : o.power * (e.moving === false && e.def.hover ? 0.4 : 1), dt * 0.8);
      else if (n.fx === 'wake') n.power = near(n.power, e.moving && !e.dived ? 1 : 0, dt * 0.7);
      else if (n.fx === 'disc') n.power = near(n.power, e.landed ? 0 : 1, dt * 0.5);
      else n.power = busy ? 0 : o.power;
      continue;
    }
    if (busy) continue;
    if (o.spin) {
      n.speed = near(n.speed ?? 1, (unit && e.landed && o.spin > 5) || e.off ? 0 : 1, dt * 0.4);
      n.rotation[o.axis || 'y'] += o.spin * n.speed * dt;
    } else if (name === 'turret') {
      const a = aiming && e.aim ? aimAt(e, n, null, scale).yaw : unit ? 0 : n.rotation.y;
      const d = wrap(a - n.rotation.y);
      n.rotation.y += Math.max(-dt * 4, Math.min(dt * 4, d));
    } else if (name === 'gun') {
      const rest = o.rest || 0;
      n.rotation.z = near(n.rotation.z, aiming && e.aim ? aimAt(e, n, o, scale).el : rest, dt * 1.6);
      n.position.x = n.rest.p.x - e.recoil * e.recoil * 0.32;
    } else if (o.erect) {
      n.rotation.z = near(n.rotation.z, aiming ? o.erect : 0, dt * 1.1);
    } else if (name === 'missile') {
      n.visible = !o.hideRest && !(e.firedAt && t - e.firedAt < 5 && t >= e.firedAt);
    } else if (o.sway) {
      const on = e.working || !unit;
      e.armT = (e.armT || 0) + (on ? dt : 0) * 0.5;
      if (e.defId === 'builder') n.rotation.z = near(n.rotation.z, on ? (Math.sin(t * 2.2) - 0.35) * 0.32 : 0, dt * 1.5);
      else n.rotation.y = Math.sin((unit ? t * 1.1 : t * 0.24) + (unit ? 0 : e.id)) * o.sway * (on ? 1 : 0.02);
    } else if (o.pump) n.rotation.z = Math.sin(t * 1.7 + e.id) * 0.24;
    else if (o.slide) n.position.x = Math.sin(t * 0.16 + e.id) * o.slide;
    else if (o.silo) {
      const open = e.launchT > 0 ? 1 : 0;
      n.position.z = near(n.position.z, n.rest.p.z + o.silo * open * 1.25, dt * 2.6);
    } else if (o.roll) n.rotation.x += dt * (e.moving ? 14 : 0);
  }
}

// Where a shot leaves the model: the next barrel, tube, rail or hatch.
const SAME = { flak: ['gun'], gun: ['flak', 'shell'], shell: ['gun'], missile: ['sam', 'rocket', 'ballistic'], sam: ['missile', 'abm'], abm: ['sam', 'missile'], cruise: ['missile', 'ballistic'], hpm: ['ballistic', 'missile'], mirv: ['ballistic'], ballistic: ['missile'], rocket: ['missile'], ciws: ['gun'], bomb: ['missile'], torpedo: ['missile'] };
const _v = new THREE.Vector3();
export function muzzlePoint(e, kind, out = new THREE.Vector3()) {
  const m = e.model, M = m.muzzles || {};
  const key = M[kind]?.length ? kind : (SAME[kind] || []).find((q) => M[q]?.length);
  if (!key) return null;
  const list = M[key], tube = (e.tube = ((e.tube ?? -1) + 1)) % list.length;
  const [part, x, y, z] = list[tube];
  e.obj.position.set(e.x, e.landed ? e.obj.position.y : e.y, e.z);
  m.rotation.y = -e.heading;
  // aim the gun first, so the shot starts at the barrel's tip
  if (e.aim && (part === 'gun' || part === 'rail')) {
    const scale = m.scale.x;
    if (m.part.turret) m.part.turret.rotation.y = aimAt(e, m.part.turret, null, scale).yaw;
    if (part === 'gun') m.part.gun.rotation.z = aimAt(e, m.part.gun, m.tpl.parts.find((q) => q.name === 'gun').opts, scale).el;
  }
  if (part === 'rail') m.part.rail.rotation.z = m.tpl.parts.find((q) => q.name === 'rail').opts.erect;
  m.updateWorldMatrix(true, true);
  return (m.part[part] || m.part.body).localToWorld(out.copy(_v.set(x, y, z)));
}

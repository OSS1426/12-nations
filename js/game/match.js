// The match: game state, simulation and scene objects for one battle.
// Everything costs something: units, buildings, every shot and launch, unit
// upkeep and civil services all drain the national stockpiles.
//
// role: 'solo' (vs computer), 'host' (Rivals: runs the simulation for every
// player) or 'client' (Rivals: shows the host's simulation; see net/sync.js).

import * as THREE from 'three';
import { UNITS, PROJECTILES, weaponsOf, abilitiesOf } from '../data/units.js';
import { BUILDINGS, STARTING_BUILDINGS, RESEARCH, researchCost, researchTime, MAX_BUILDINGS, MAX_POPULATION, MAX_CAPITOLS, CAPITOL_SPACING, MINES, GAS, CAMO, NUKE_SHIELD } from '../data/buildings.js';
import { NATION_BY_ID, nationProfile } from '../data/nations.js';
import { Weather } from './weather.js';
import { Tsunamis } from './tsunami.js';
import { Swell } from './swell.js';
import { Evac, SPRINT, clearOf } from './evac.js';
import { Supers } from './supers.js';
import { strikeGround, groundMoved, holeOf } from './ground.js';
import { World, WORLD_SIZE, GRID, HALF, applyFogOfWar } from './world.js';
import { getUnitModel, getBuildingModel, makeProjectileModel, makeParachute, makeRubble, makeScaffold, animateModel, muzzlePoint } from './models.js';
import { GFX } from './gfx.js';
import { drawFlag } from '../flags.js';
import { Effects } from './effects.js';
import { QUALITY } from './scene.js';
import { FogOfWar } from './fog.js';
import { makeRng } from '../util/rng.js';
import { MARKET, TRADE_LOT } from '../data/resources.js';
import { restoreInto } from './save.js';
import { Helm } from './naval.js';
import { Diplomacy } from './diplomacy.js';

export const AIR_ALT = { fighter: 30, tanker: 38, aewc: 42, airlifter: 32, drone: 24, stealth_bomber: 40, helicopter: 13 };
const TURN = { ground: 4, air: 1.4 };
// Building sites: the most the ground may differ across the site, and rise just beyond it.
const SITE = { range: 6.5, over: 8 };
export const STOCK_KEYS = ['treasury', 'water', 'food', 'oil', 'minerals'];
// Uranium ore and enriched uranium only matter for nuclear weapons: no alerts or shortages.
export const ALL_STOCKS = [...STOCK_KEYS, 'uranium', 'enriched'];
const STOCK_NAMES = { treasury: 'Money', water: 'Water', food: 'Food', oil: 'Oil', minerals: 'Minerals', uranium: 'Uranium ore', enriched: 'Enriched uranium' };
// Alert levels by amount, on top of the time-until-empty warnings.
// What a nation starts with instead of its ships on a map without a sea.
// a computer nation earns and hits this much of what a player's does
export const AI_HAND = 0.92;
const LAND_START = { destroyer: ['rocket_artillery', 'aa_gun'], submarine: ['rocket_artillery', 'tank'], corvette: ['apc'] };
const LOW_STOCK = { treasury: 500, water: 120, food: 120, oil: 120, minerals: 100 };
const CRIT_STOCK = { treasury: 120, water: 35, food: 35, oil: 35, minerals: 25 };
const TRACKED = new Set(['ballistic', 'cruise', 'mirv', 'warhead']);

const ringGeo = new THREE.RingGeometry(0.85, 1, 32).rotateX(-Math.PI / 2);
const shadowGeo = new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2);
const shadowMat = new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.22, depthWrite: false });
const proxyGeo = new THREE.SphereGeometry(1, 8, 6);
const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
// Retaining wall of stone blocks under a building on a slope.
const plinthMat = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#6f6b63'; g.fillRect(0, 0, 256, 256);
  let s = 5; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (let j = 0; j < 8; j++) for (let i = -1; i < 4; i++) {
    const x = i * 64 + (j % 2) * 32 + 1.5, y = j * 32 + 1.5, v = 142 + r() * 34, w = 61, h = 29;
    for (const q of [0, 256]) {
      g.fillStyle = `rgb(${v},${v * 0.98},${v * 0.93})`; g.fillRect(x + q, y, w, h);
      g.fillStyle = 'rgba(255,255,255,0.14)'; g.fillRect(x + q, y, w, 3);
      g.fillStyle = 'rgba(0,0,0,0.16)'; g.fillRect(x + q, y + h - 4, w, 4);
    }
  }
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '40,36,30' : '220,216,205'},${r() * 0.12})`; const q = 1 + r() * 7; g.fillRect(r() * 256, r() * 256, q, q * 0.7); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return new THREE.MeshLambertMaterial({ map: t });
})();
function plinthBox(w, h) {
  const g = new THREE.BoxGeometry(w, h, w), uv = g.attributes.uv, n = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 8, (1 - uv.getY(i)) * (Math.abs(n.getY(i)) > 0.5 ? w : h) / -8);
  return g;
}
const blipGeo = new THREE.SphereGeometry(1, 16, 10);
const blipMat = new THREE.MeshBasicMaterial({ color: '#ff4d3d', transparent: true, opacity: 0.22, depthWrite: false });
// hacked power plants and air defences: a flickering wire cage
const glitchGeo = new THREE.IcosahedronGeometry(1, 1);
const glitchMat = new THREE.MeshBasicMaterial({ color: '#c64dff', wireframe: true, transparent: true, opacity: 0.7, depthWrite: false });
const glitchMat2 = new THREE.MeshBasicMaterial({ color: '#3ee6ff', wireframe: true, transparent: true, opacity: 0.5, depthWrite: false });
export const hackable = (e) => e.kind === 'building' && (e.def.power > 0 || !!e.def.radar || e.weapons.some((w) => /[amb]/.test(w.targets)));

let nextId = 1;
const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;

// Convex hull of points (monotone chain), counter-clockwise.
export function convexHull(pts) {
  const p = pts.map((q) => ({ x: q.x, z: q.z })).sort((a, b) => a.x - b.x || a.z - b.z);
  if (p.length < 3) return p;
  const cross = (o, a, b) => (a.x - o.x) * (b.z - o.z) - (a.z - o.z) * (b.x - o.x);
  const lo = [], hi = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q); }
  return lo.slice(0, -1).concat(hi.slice(0, -1));
}

// The hull pushed out by `d` from its centre (so the towers stand inside it).
function grow(poly, d) {
  const cx = poly.reduce((a, q) => a + q.x, 0) / poly.length, cz = poly.reduce((a, q) => a + q.z, 0) / poly.length;
  return poly.map((q) => { const l = Math.hypot(q.x - cx, q.z - cz) || 1; return { x: q.x + ((q.x - cx) / l) * d, z: q.z + ((q.z - cz) / l) * d }; });
}

export function inPolygon(poly, x, z) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

// A smooth curve (Catmull-Rom) through the points the player tapped.
export function smoothCourse(pts) {
  if (pts.length < 3) return pts.map((q) => ({ x: q.x, z: q.z }));
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let k = 0; k < 8; k++) {
      const t = k / 8, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), z: f(p0.z, p1.z, p2.z, p3.z) });
    }
  }
  out.push({ x: pts[pts.length - 1].x, z: pts[pts.length - 1].z });
  return out;
}

// Points every `step` along a line through `pts`, starting at the first.
export function resample(pts, step) {
  if (!pts.length) return [];
  const out = [{ x: pts[0].x, z: pts[0].z }];
  let carry = step;
  for (let i = 1; i < pts.length; i++) {
    let ax = pts[i - 1].x, az = pts[i - 1].z;
    const bx = pts[i].x, bz = pts[i].z;
    let seg = Math.hypot(bx - ax, bz - az);
    while (seg >= carry && seg > 1e-6) {
      const t = carry / seg;
      ax += (bx - ax) * t; az += (bz - az) * t;
      out.push({ x: ax, z: az });
      seg -= carry;
      carry = step;
    }
    carry -= seg;
  }
  return out;
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const effectsQuality = () => ({ low: 0.45, medium: 0.75, high: 1, ultra: 1.15 })[GFX.level] * (GFX.mobile ? 0.8 : 1);
// Missiles that climb straight up first, then lean over towards the target.
const LOFTED = new Set(['ballistic', 'mirv', 'hpm']);
const climb = (t) => (t < 0.24 ? (t * t) / 0.48 : t - 0.12) / 0.88;
const _mp = new THREE.Vector3(), _dir = new THREE.Vector3(), _side = new THREE.Vector3(), _top = new THREE.Vector3(), _basis = new THREE.Matrix4();
// Nose along dir, right way up.
function pointAlong(obj, dir) {
  _side.set(-dir.z, 0, dir.x);
  if (_side.lengthSq() < 1e-5) _side.set(0, 0, 1);
  _side.normalize();
  obj.quaternion.setFromRotationMatrix(_basis.makeBasis(dir, _top.crossVectors(_side, dir), _side));
}
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };

const fmtTime = (sec) => { const s = Math.max(0, Math.ceil(sec)); return s >= 90 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s}s`; };
export function scaleCost(cost = {}, n = 1) { return Object.fromEntries(Object.entries(cost).map(([k, v]) => [k, v * n])); }

export function targetLetter(t) {
  if (t.kind === 'building' || t.domain === 'ground') return 'g';
  return t.domain === 'sea' ? 's' : 'a';
}

// Orders that send units somewhere (used for destination pins).
export const MOVE_ORDERS = new Set(['move', 'amove', 'patrol', 'attack', 'unload', 'airdrop', 'board', 'strike', 'hbomb', 'salvage']);
// Abilities that can strike a target, in the order a unit picks them by default.
export const STRIKE_ABILITIES = ['ballistic', 'slbm', 'bm_salvo', 'cruise', 'tomahawk', 'hpm', 'mirv', 'torpedo', 'nuclear', 'abomb', 'hbomb'];
// Strike abilities Full Attack never fires on its own: the expensive and the nuclear ones.
const HIGH = 130, CLIMB = 17; // a nuclear bomb is dropped from this height; metres a second up or down
const CHUTE = 19; // metres a second at which it falls
const NOT_BASIC = new Set(['hpm', 'mirv', 'nuclear', 'abomb', 'hbomb']);
const NUCLEAR = new Set(['nuclear', 'abomb', 'hbomb']);
// The camouflage field as its owner sees it: a shimmering curtain along its edge.
const camoMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide,
  uniforms: { time: { value: 0 }, color: { value: new THREE.Color('#5ff2cf') }, alpha: { value: 0.55 } },
  vertexShader: `attribute float h; varying float vH; varying vec3 vP;
    void main() { vH = h; vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform float time; uniform vec3 color; uniform float alpha; varying float vH; varying vec3 vP;
    void main() {
      float band = 0.5 + 0.5 * sin(vH * 9.0 - time * 3.0 + (vP.x + vP.z) * 0.15);
      float hex = 0.5 + 0.5 * sin((vP.x - vP.z) * 0.9 + time * 1.3) * sin(vH * 14.0);
      float a = alpha * (1.0 - vH) * (0.35 + 0.45 * band + 0.2 * hex) + alpha * 0.6 * smoothstep(0.08, 0.0, vH);
      gl_FragColor = vec4(color * (1.0 + 0.4 * band), a);
    }`,
});
const mineGeo = new THREE.SphereGeometry(1.2, 8, 6);
const mineOwnMat = new THREE.MeshBasicMaterial({ color: '#ff2a1a', transparent: true, opacity: 0.2, depthWrite: false });
const mineSeenMat = new THREE.MeshBasicMaterial({ color: '#ffd43b', transparent: true, opacity: 0.85, depthWrite: false });
const gasRingGeo = new THREE.RingGeometry(7.2, 8.4, 40).rotateX(-Math.PI / 2);
const gasRingMat = new THREE.MeshBasicMaterial({ color: '#7fe3ff', transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide });

export class Match extends EventTarget {
  // players: [{ nationId, ai, local, remote, name }]
  // restore: a checkpoint (see save.js) to continue instead of a fresh start
  // map, layout: see World
  constructor({ scene, mode, players, seed, localIndex = 0, role = 'solo', tutorial = false, restore = null, map = undefined, layout = null }) {
    super();
    this.scene = scene;
    this.mode = mode;
    this.seed = seed;
    this.role = role;
    this.tutorial = tutorial;
    this.time = 0;
    this.over = false;
    this.winner = null;
    this.winners = []; // the winner, or both of an allied team of two
    this.paused = false;
    this.held = null; // Rivals host: why the battle waits (a lost connection)
    this.rng = makeRng(`match:${seed}`);
    this.players = players.map((p, i) => this._makePlayer(p, i));
    this.dip = new Diplomacy(this);
    this.world = new World({ players: this.players.map((p) => ({ nation: p.nation, profile: p.profile })), seed, mode, map, layout });
    this.helm = new Helm(this);
    this.sites = this.world.nations.map((nat) => this._capitolSite(nat)); // where each nation's capitol stands
    this.local = this.players[localIndex];
    this.entities = new Map();
    this.projectiles = [];
    this.pickables = [];
    this.hotspots = new Map();
    this.effects = new Effects(scene);
    this.effects.heightAt = (x, z) => Math.max(0, this.world.height(x, z));
    this.effects.depthAt = (x, z) => this.world.height(x, z);
    this.effects.soilAt = (x, z) => this.world.soilAt(x, z);
    this.effects.modelFor = (defId, owner) => {
      const p = this.players[owner];
      if (!p) return null;
      if (UNITS[defId]) return getUnitModel(defId, { team: p.color, tier: 2, biome: p.profile.biome, domain: UNITS[defId].domain });
      if (BUILDINGS[defId]) return getBuildingModel(defId, { team: p.color, biome: p.profile.biome });
      return null;
    };
    this.effects.quality = effectsQuality();
    this.craters = []; // every change to the terrain, in order (see World.dig)
    // the host decides what the ground looks like and tells the other players
    this.effects.onCrater = (x, z, r) => strikeGround(this, x, z, r * 1.1, 1);
    this.world.onChange = (info) => groundMoved(this, info);
    this.effects.onShock = (x, z, r, strength) => this._shockwave(x, z, r, strength);
    this.radZones = [];
    this.mines = [];   // sea mines: { id, owner, x, z, layer, seen: Set of players who spotted it }
    this.rubble = [];  // demolished buildings: { id, owner, x, z, r, defId, value, work }
    this.eye = null; // where the camera is, set every frame by the app
    this.weather = new Weather(this);
    this.tsunamis = new Tsunamis(this);
    this.supers = new Supers(this);
    this.swell = new Swell(this);
    this.evac = new Evac(this);
    this.effects.match = this;
    this.effects.onSuper = (...a) => this.supers.start(...a);
    this.effects.onRay = (by, x, z) => { if (this.role === 'client') this.supers.moved(by, x, z); };
    this.effects.onTsunami = (...a) => this.tsunamis.start(...a);
    this._setupGas();
    this.fog = new FogOfWar();
    this.root = new THREE.Group();
    scene.add(this.root);
    this.root.add(this.world.buildMesh());
    this.world.setSwell(this.swell);
    this.mineMeshes = [new THREE.InstancedMesh(mineGeo, mineOwnMat, 300), new THREE.InstancedMesh(mineGeo, mineSeenMat, 300)];
    for (const im of this.mineMeshes) { im.count = 0; im.frustumCulled = false; this.root.add(im); }
    this.gasMarks = new Map();
    this.world.decorate?.(this.root);
    applyFogOfWar(this.world.terrainMaterial, this.fog.texture);
    applyFogOfWar(this.world.waterMaterial, this.fog.texture);
    for (const mt of this.world.decorMaterials || []) applyFogOfWar(mt, this.fog.texture);
    this._sensorTimer = 0;
    this._econTimer = 0;
    this._sepTimer = 0;
    this.outbox = null; // host: (seat, note) => void, set by net/sync.js
    if (role !== 'client' && restore) {
      restoreInto(this, restore);
    } else if (role !== 'client') {
      this._setupStart();
      for (const p of this.players) this._economyTick(p, 0);
    } else {
      for (const p of this.players) p.home = { ...this.homeOf(p.index) };
    }
    this._updateSensors();
  }

  get multiplayer() { return this.role !== 'solo'; }
  get maxUnits() { return MAX_POPULATION; }
  unitDef(defId) { return UNITS[defId] || null; }

  // Alliances (Rivals): foes may attack each other; allies share what they see.
  foes(a, b) { return a !== b && !this.dip.peace(a, b); }
  allied(a, b) { return this.dip.allied(a, b); }
  allyOffer(seat, spec) { return this.dip.offer(seat, spec); }
  allyAnswer(seat, id, reply) { return this.dip.answer(seat, id, reply); }
  allyWithdraw(seat, id) { return this.dip.withdraw(seat, id); }
  allyBreak(seat) { return this.dip.break(seat); }

  _makePlayer(p, i) {
    const nation = NATION_BY_ID[p.nationId];
    const profile = nationProfile(nation, this.mode);
    const flag = drawFlag(nation, 128);
    const flagTex = new THREE.CanvasTexture(flag.canvas);
    flagTex.colorSpace = THREE.SRGBColorSpace;
    return {
      index: i, nation, profile, name: p.name || nation.name, ai: !!p.ai, local: !!p.local, remote: !!p.remote, alive: true, hand: p.ai ? AI_HAND : 1,
      color: nation.color, flag, flagTex,
      stocks: { uranium: 0, enriched: 0, ...profile.startStocks }, indices: { ...profile.indices }, indexTarget: { ...profile.indices },
      population: profile.population, stability: 70, housing: profile.population, frustration: 0, hackedUntil: 0, hack: null, hackAt: 0,
      power: { supply: 0, demand: 0, ratio: 1 }, shortages: new Set(), rates: {}, low: {},
      mods: { build: 1, speed: 1, accuracy: 0.85, heal: 1, eff: 1, produce: 1 },
      upgrades: Object.fromEntries(Object.keys(RESEARCH).map((k) => [k, 0])),
      sensors: [], detected: new Set(), known: new Map(), weariness: 0, outrage: 0,
      stats: { built: 0, lost: 0, unitsLost: 0, kills: 0, launched: 0, gas: 0 }, noteCd: {},
      gasFound: new Set(), gas: 0, rigs: 0, headless: false, fightOn: false, met: new Set(),
      camo: null, camoGen: 0, // camouflage field { poly, on, gen } and backup generator end time
    };
  }

  // Change the terrain: a crater, or level ground for a building.
  dig(d) {
    const q = { ...d };
    for (const k of ['x', 'z', 'r', 'y']) if (q[k] != null) q[k] = Math.round(q[k] * 10) / 10;
    if (q.a != null) q.a = Math.round(q.a * 1000) / 1000;
    this.world.dig(q);
    this.craters.push(q);
    this.dispatchEvent(new CustomEvent('dig', { detail: q }));
  }

  // The next free id, stored with a checkpoint so ids are never used twice.
  get lastId() { return nextId - 1; }

  // ----------------------------------------------------------- setup
  _setupStart() {
    for (const p of this.players) {
      const nat = this.world.nations[p.index];
      const rng = makeRng(this.mode === 'equal' ? `start:${this.seed}` : `start:${this.seed}:${p.index}`);
      const home = this.sites[p.index];
      this.world.clearDecor?.(home.x, home.z, 22); // keep the capital square open
      const capitol = this.spawnBuilding(p.index, 'capitol', home.x, home.z, { constructed: true });
      p.capitolId = capitol.id;
      p.home = { x: home.x, z: home.z };
      STARTING_BUILDINGS.slice(1).forEach((id, k) => {
        const ang = nat.toCentre + Math.PI + (k - 1.5) * 0.9 * (this.mode === 'equal' && p.index % 2 ? -1 : 1);
        const spot = this.findBuildSpot(p.index, id, home, 20, 40, rng, ang);
        if (spot) this.spawnBuilding(p.index, id, spot.x, spot.z, { constructed: true });
      });
      // without a sea, the starting ships arrive as armour
      const units = this.world.hasSea ? p.profile.startUnits : p.profile.startUnits.flatMap((uid) => LAND_START[uid] || [uid]);
      units.forEach((uid, k) => {
        const def = UNITS[uid];
        let pos;
        if (def.domain === 'sea') {
          const towards = { x: home.x + Math.cos(nat.toCentre) * 60, z: home.z + Math.sin(nat.toCentre) * 60 };
          pos = this.world.coastNear(towards.x, towards.z) || this.world.coastNear(home.x, home.z);
          if (pos) pos = this.helm.berth(pos.x + Math.cos(nat.toCentre) * 14, pos.z + Math.sin(nat.toCentre) * 14, (def.size || 1) * 7.5) || pos;
        } else if (def.domain === 'air') {
          pos = { x: home.x + Math.cos(nat.toCentre) * 25, z: home.z + Math.sin(nat.toCentre) * 25 };
        } else {
          const ang = nat.toCentre + (k - 2) * 0.45;
          pos = this.world.nearestPassable(home.x + Math.cos(ang) * 16, home.z + Math.sin(ang) * 16, 'ground');
        }
        if (pos) this.spawnUnit(p.index, uid, pos.x, pos.z, { heading: nat.toCentre, starting: true });
      });
    }
  }

  // The flattest ground near the middle of a nation's land, clear of the mountains.
  _capitolSite(nat) {
    const w = this.world, mid = w.nearestPassable(nat.home.x, nat.home.z, 'ground') || nat.home;
    let best = mid, score = Infinity;
    for (let r = 0; r <= 45; r += 5) {
      for (let a = 0; a < (r ? 18 : 1); a++) {
        const x = mid.x + Math.cos(a * 0.349) * r, z = mid.z + Math.sin(a * 0.349) * r;
        if (![[0, 0], [12, 0], [-12, 0], [0, 12], [0, -12]].every(([dx, dz]) => w.isLand(x + dx, z + dz))) continue;
        const q = w.siteSlope(x, z, BUILDINGS.capitol.radius + 3), v = q.range + q.over * 0.8 + r * 0.05;
        if (v < score) { score = v; best = { x, z }; }
      }
    }
    return best;
  }

  homeOf(index) {
    const p = this.players[index];
    return p.home || this.sites[index];
  }

  findBuildSpot(owner, defId, near, minR, maxR, rng = this.rng, preferAngle = null) {
    for (let t = 0; t < 120; t++) {
      const ang = preferAngle != null && t < 40 ? preferAngle + (rng.next() - 0.5) * (0.6 + t * 0.05) : rng.next() * Math.PI * 2;
      const r = minR + (maxR - minR) * rng.next() + (t > 60 ? t * 0.3 : 0);
      const x = near.x + Math.cos(ang) * r, z = near.z + Math.sin(ang) * r;
      if (this.canPlace(owner, defId, x, z).ok) return { x, z };
    }
    return null;
  }

  canPlace(owner, defId, x, z) {
    const def = BUILDINGS[defId];
    const r = def.radius;
    if (!this.world.inBounds(x, z)) return { ok: false, reason: 'Outside the map' };
    if (def.coastal && !this.world.hasSea) return { ok: false, reason: 'There is no sea on this map' };
    if (def.sea) {
      // gas rigs: only on a gas field this nation has found, one rig per field
      const f = this.gasFieldAt(x, z, 14);
      if (!f || !this.players[owner].gasFound.has(f.id)) return { ok: false, reason: 'Gas rigs go on a gas field you have found' };
      if (this.rigOn(f)) return { ok: false, reason: 'This gas field already has a rig' };
      if (this.buildingCount(owner) >= MAX_BUILDINGS) return { ok: false, reason: `Limit reached: ${MAX_BUILDINGS} buildings per nation` };
      return { ok: true, x: f.x, z: f.z };
    }
    for (let a = 0; a <= 8; a++) {
      const px = a === 8 ? x : x + Math.cos((a / 8) * Math.PI * 2) * r * 0.85;
      const pz = a === 8 ? z : z + Math.sin((a / 8) * Math.PI * 2) * r * 0.85;
      if (!this.world.isLand(px, pz)) return { ok: false, reason: 'Needs solid land' };
    }
    if (this.world.ownerAt(x, z) !== owner) return { ok: false, reason: 'Only inside your own territory' };
    const site = this.world.siteSlope(x, z, r);
    if (site.range > SITE.range || site.over > SITE.over) return { ok: false, reason: 'Too steep: pick flatter ground, away from the mountains' };
    if (def.coastal && !this.world.isCoastal(x, z, r)) return { ok: false, reason: 'Must touch the sea' };
    if (this.buildingCount(owner) >= MAX_BUILDINGS) return { ok: false, reason: `Limit reached: ${MAX_BUILDINGS} buildings per nation` };
    if (def.camo) {
      const towers = this.camoTowers(owner, true);
      if (towers.length >= CAMO.max) return { ok: false, reason: `Up to ${CAMO.max} camouflage towers per nation` };
      if (towers.some((t) => Math.hypot(t.x - x, t.z - z) > CAMO.span)) return { ok: false, reason: `Camouflage towers must stand within ${CAMO.span} of each other` };
    }
    if (defId === 'capitol') {
      const caps = this.capitols(owner, true);
      if (caps.length >= MAX_CAPITOLS) return { ok: false, reason: `Up to ${MAX_CAPITOLS} capitols per nation` };
      if (caps.some((c) => Math.hypot(c.x - x, c.z - z) < CAPITOL_SPACING)) return { ok: false, reason: `Too close to another capitol: keep them ${CAPITOL_SPACING} apart` };
    }
    for (const e of this.entities.values()) {
      if (e.kind !== 'building') continue;
      if (Math.hypot(e.x - x, e.z - z) < r + e.radius + 2) return { ok: false, reason: 'Too close to another building' };
    }
    for (const rb of this.rubble) if (Math.hypot(rb.x - x, rb.z - z) < r + rb.r + 1) return { ok: false, reason: 'Clear the rubble first' };
    return { ok: true };
  }

  // A nation's camouflage towers (with sites still being built, if `sites`).
  camoTowers(owner, sites = false) {
    const out = [];
    for (const e of this.entities.values()) if (e.owner === owner && e.def.camo && !e.dead && (sites || e.constructed)) out.push(e);
    return out;
  }

  // A nation's capitols (with sites still being built, if `sites`).
  capitols(owner, sites = false) {
    const out = [];
    for (const e of this.entities.values()) if (e.owner === owner && e.defId === 'capitol' && !e.dead && (sites || e.constructed)) out.push(e);
    return out;
  }

  // Every unit is part of the population and takes one home: the capitol,
  // houses and complexes provide homes, up to MAX_POPULATION.
  unitCount(owner) {
    let n = 0;
    for (const e of this.entities.values()) if (e.owner === owner && e.kind === 'unit') n++;
    return n;
  }
  queuedUnits(owner) {
    let n = 0;
    for (const e of this.entities.values()) if (e.owner === owner && e.queue?.length) for (const q of e.queue) if (q.defId) n++;
    return n;
  }
  unitCap(owner) { return Math.min(MAX_POPULATION, Math.max(12, Math.round(this.players[owner]?.housing || 0))); }
  _capReason(owner, extra = 1) {
    const cap = this.unitCap(owner);
    if (this.unitCount(owner) + this.queuedUnits(owner) + extra > cap) return cap >= MAX_POPULATION ? `Population limit reached: ${MAX_POPULATION}` : `Population limit ${cap} reached: build houses (+10) or residential complexes (+40)`;
    return null;
  }

  buildingCount(owner) {
    let n = 0;
    for (const e of this.entities.values()) if (e.kind === 'building' && e.owner === owner) n++;
    return n;
  }

  // ------------------------------------------------------- entities
  unitCost(owner, defId) {
    const def = UNITS[defId];
    const p = this.players[owner];
    const m = def.fixed ? 1 : p.profile.domainPower(def.domain, def.cat === 'Strategic').cost;
    const out = {};
    for (const [k, v] of Object.entries(def.cost)) out[k] = Math.round(v * m);
    return out;
  }

  canAfford(p, cost = {}) {
    return Object.entries(cost).every(([k, v]) => (p.stocks[k] ?? 0) >= v);
  }

  missing(p, cost = {}) {
    const k = Object.entries(cost).find(([key, v]) => (p.stocks[key] ?? 0) < v);
    return k ? (STOCK_NAMES[k[0]] || k[0]).toLowerCase() : null;
  }

  pay(p, cost = {}) {
    for (const [k, v] of Object.entries(cost)) p.stocks[k] -= v;
  }

  _takeId(opts) {
    if (opts.id != null) { nextId = Math.max(nextId, opts.id + 1); return opts.id; }
    return nextId++;
  }

  spawnUnit(owner, defId, x, z, opts = {}) {
    const def = UNITS[defId];
    const p = this.players[owner];
    const dp = p.profile.domainPower(def.domain, def.cat === 'Strategic');
    const tier = this.mode === 'equal' || def.fixed ? 2 : dp.tier;
    const e = {
      id: this._takeId(opts), owner, kind: 'unit', defId, def, domain: def.domain,
      x, z, y: 0, heading: opts.heading ?? 0, bank: 0,
      maxHp: Math.round(def.hp * (def.fixed ? 1 : dp.hp)), armor: def.armor, speed: def.speed,
      vision: def.vision, radar: def.radar || 0, stealth: def.stealth ?? 1,
      dmgMult: (def.fixed ? 1 : dp.dmg) * p.profile.tech * p.hand, tier,
      weapons: weaponsOf(def).map((w) => ({ ...w, cd: Math.random() })),
      abilities: abilitiesOf(def).map((a) => ({ ...a, cd: 0 })),
      fuel: def.fuel || 0, maxFuel: def.fuel || 0, alt: AIR_ALT[defId] || 0,
      flares: def.flares || 0, maxFlares: def.flares || 0,
      order: null, path: null, targetId: null, targetProjId: null, retarget: Math.random() * 0.4,
      queue: def.airbase ? [] : null, jobs: def.builder || def.seaBuilder ? [] : null,
      cargo: def.cargo ? [] : null, cargoCap: def.cargo || 0, carrier: null,
      radius: (def.size || 1) * (def.domain === 'sea' ? 7.5 : def.domain === 'air' ? 6 : 4),
    };
    e.weapon = e.weapons[0] || null;
    if (def.nuclear && p.profile.nuclear) e.abilities.push({ ...def.nuclear, cd: 0 });
    if (def.bombs && p.profile.nuclear) for (const b of def.bombs) e.abilities.push({ ...b, cd: 0 });
    if (e.cargo) e.abilities.push({ id: 'unload', name: 'Land troops', targeted: true, land: true, range: 2100, cost: {}, cooldown: 2, cd: 0, desc: 'Sail to the shore and put the troops ashore' });
    e.hp = e.maxHp;
    if (e.domain === 'air') e.y = Math.max(0, this.world.height(x, z)) + e.alt;
    else if (e.domain === 'sea') e.y = 0;
    else e.y = this.world.height(x, z);

    const obj = new THREE.Group();
    const model = getUnitModel(defId, { team: p.color, tier, biome: p.profile.biome, domain: def.domain });
    obj.add(model);
    e.model = model;
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: p.local ? '#ffffff' : '#ff5a4a', transparent: true, opacity: 0.9, depthWrite: false }));
    ring.scale.setScalar(e.radius * 1.1);
    ring.position.y = 0.4;
    ring.visible = false;
    obj.add(ring);
    e.ring = ring;
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.scale.setScalar(e.radius * 0.7);
    shadow.visible = def.domain === 'air' || !QUALITY.shadows; // real shadows on desktop; aircraft keep a ground marker
    obj.add(shadow);
    e.shadow = shadow;
    const proxy = new THREE.Mesh(proxyGeo, proxyMat);
    proxy.scale.setScalar(Math.max(3.2, e.radius * 1.05));
    proxy.position.y = 1.5;
    proxy.userData.entityId = e.id;
    obj.add(proxy);
    this.pickables.push(proxy);
    e.proxy = proxy;
    e.obj = obj;
    this.root.add(obj);
    this.entities.set(e.id, e);
    if (!opts.starting) p.stats.built++;
    if (opts.dropFrom != null) this._startDrop(e, opts.dropFrom);
    this._place(e);
    return e;
  }

  spawnBuilding(owner, defId, x, z, opts = {}) {
    const def = BUILDINGS[defId];
    const p = this.players[owner];
    let h = 0, n = 0, lo = Infinity;
    for (let a = 0; a < 8; a++) {
      const hh = this.world.height(x + Math.cos(a * 0.785) * def.radius * 0.7, z + Math.sin(a * 0.785) * def.radius * 0.7);
      h += hh; n++; lo = Math.min(lo, hh);
    }
    h = def.sea ? 0 : Math.max(h / n, this.world.height(x, z));
    // the site is levelled, so no slope runs through the walls (saved battles
    // and the other players get the levelled ground from the host)
    if (!def.sea && opts.id == null) {
      h = Math.max(1, h / 2 + this.world.height(x, z) / 2);
      this.dig({ k: 'pad', x, z, r: def.radius, y: h });
      lo = Infinity;
      for (let a = 0; a < 8; a++) lo = Math.min(lo, this.world.height(x + Math.cos(a * 0.785) * def.radius * 1.2, z + Math.sin(a * 0.785) * def.radius * 1.2));
    }
    const abilities = abilitiesOf(def).map((a) => ({ ...a, cd: 0 }));
    if (def.nuclear && p.profile.nuclear) abilities.push({ ...def.nuclear, cd: 0 });
    const e = {
      id: this._takeId(opts), owner, kind: 'building', defId, def, domain: 'ground',
      x, z, y: h, heading: 0,
      maxHp: def.hp, hp: opts.constructed ? def.hp : def.hp * 0.2, armor: def.armor, vision: def.vision, radar: def.radar || 0, stealth: 1,
      dmgMult: p.profile.tech * p.hand,
      weapons: weaponsOf(def).map((w) => ({ ...w, cd: 0 })),
      abilities,
      constructed: !!opts.constructed, progress: opts.constructed ? 1 : 0, queue: [], rally: null,
      radius: def.radius, hidden: !!def.hidden, targetId: null, targetProjId: null, retarget: Math.random() * 0.4,
      paid: opts.paid || null,
    };
    e.weapon = e.weapons[0] || null;
    e.heading = Math.atan2(-z, -x);
    const obj = new THREE.Group();
    const model = getBuildingModel(defId, { team: p.color, biome: p.profile.biome, flagTexture: p.flagTex, flagKey: p.nation.id });
    obj.add(model);
    e.model = model;
    if (!def.sea) {
      const depth = Math.max(1.5, h - lo + 1.5);
      const plinth = new THREE.Mesh(plinthBox(def.radius * 2 + 1, depth), plinthMat);
      plinth.receiveShadow = true;
      plinth.position.y = -depth / 2 + 0.05;
      plinth.rotation.y = -e.heading;
      obj.add(plinth);
    }
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: p.local ? '#ffffff' : '#ff5a4a', transparent: true, opacity: 0.9, depthWrite: false }));
    ring.scale.setScalar(def.radius * 1.35);
    ring.position.y = 0.5;
    ring.visible = false;
    obj.add(ring);
    e.ring = ring;
    const proxy = new THREE.Mesh(proxyGeo, proxyMat);
    proxy.scale.setScalar(def.radius * 1.1);
    proxy.position.y = 2;
    proxy.userData.entityId = e.id;
    obj.add(proxy);
    this.pickables.push(proxy);
    e.proxy = proxy;
    e.obj = obj;
    this.root.add(obj);
    this.entities.set(e.id, e);
    this.world.clearDecor?.(x, z, def.radius + 3);
    this._place(e);
    return e;
  }

  _place(e) {
    e.obj.position.set(e.x, e.y, e.z);
    e.model.rotation.y = -e.heading;
    if (e.kind === 'building') this._rising(e);
  }

  // A building going up: finished from the ground to the line the builders
  // have reached, with scaffolding and a tower crane around it.
  _rising(e) {
    const m = e.model;
    if (e.constructed) {
      m.state.cut = 1e5;
      if (e.scaffold) { e.obj.remove(e.scaffold); e.scaffold = null; }
      if (m.userData.flag) m.userData.flag.visible = true;
      return;
    }
    if (!e.scaffold) {
      e.scaffold = makeScaffold(e.radius, m.tpl.height, this.players[e.owner].color);
      e.obj.add(e.scaffold);
      if (m.userData.flag) m.userData.flag.visible = false;
    }
    e.scaffold.rotation.y = -e.heading;
    m.state.cut = e.y + 0.35 + m.tpl.height * e.progress;
    e.scaffold.userData.jib.rotation.y = Math.sin(this.time * 0.35 + e.id) * 1.3 - 0.8;
  }

  get(id) { return this.entities.get(id); }
  entitiesOf(owner) { return [...this.entities.values()].filter((e) => e.owner === owner); }

  // Weapon stats after research.
  rangeOf(e, w = e.weapon) {
    if (!w) return 0;
    return w.range * (1 + 0.1 * (this.players[e.owner]?.upgrades.guidance || 0));
  }
  maxRange(e) { return e.weapons?.length ? Math.max(...e.weapons.map((w) => this.rangeOf(e, w))) : 0; }
  dmgOf(e, w = e.weapon) {
    return w.dmg * e.dmgMult * (1 + 0.15 * (this.players[e.owner]?.upgrades.munitions || 0));
  }

  // ------------------------------------------------------- orders
  // The units a player order applies to; a new order replaces any order saved for after refuelling.
  _units(ids) {
    // (a unit that is fleeing from a blast obeys the player, but a computer nation lets it run)
    const list = ids.map((id) => this.entities.get(id)).filter((e) => e && e.kind === 'unit' && !e.carrier && !e.drop && !(e.fled && this.players[e.owner].ai));
    for (const e of list) { e.resume = null; if (e.fled) { e.fled = null; e.defy = this.time + 25; } }
    return list;
  }

  // Move (or attack-move with type 'amove') in a loose formation.
  orderMove(ids, x, z, type = 'move') {
    const units = this._units(ids);
    const cols = Math.ceil(Math.sqrt(units.length));
    let failed = 0;
    // ships each get their own water near the spot
    const berths = units.some((e) => e.domain === 'sea') ? this.helm.berths(units.filter((e) => e.domain === 'sea'), x, z) : null;
    let ashore = 0;
    units.forEach((e, k) => {
      if (e.domain === 'sea') {
        const b = berths.get(e.id);
        e.order = { type, x: b.x, z: b.z };
        if (!this._routeTo(e, b.x, b.z)) { e.order = null; failed++; } else ashore = Math.max(ashore, Math.hypot(b.x - x, b.z - z) - berths.size * 5);
        return;
      }
      const spacing = e.domain === 'air' ? 12 : 6;
      const ox = units.length > 1 ? ((k % cols) - (cols - 1) / 2) * spacing : 0;
      const oz = units.length > 1 ? (Math.floor(k / cols) - (cols - 1) / 2) * spacing : 0;
      const tx = clamp(x + ox, -HALF + 5, HALF - 5), tz = clamp(z + oz, -HALF + 5, HALF - 5);
      this._takeOff(e);
      e.order = { type, x: tx, z: tz };
      if (!this._routeTo(e, tx, tz)) { e.order = null; failed++; }
    });
    if (failed && units[0]) this._notify(units[0].owner, `${failed > 1 ? `${failed} units` : units[0].def.name} can't reach that spot`, 'warn', 'path');
    else if (ashore > 25 && !this.world.isSea(x, z)) this._notify(units[0].owner, 'That spot is on land: the ships sail to the nearest water', 'info', 'ashore', null, 8);
    return { ok: failed < units.length || !units.length };
  }

  // Attack an area. Units that can only strike with missiles (launchers,
  // submarines when picked) fire at the spot; the rest fight their way there.
  orderAttackMove(ids, x, z, weapon = null) {
    const point = { x, z };
    const movers = [];
    let strikes = 0;
    for (const e of this._units(ids)) {
      const ab = this._pickStrike(e, null, point, weapon);
      if (ab) { this._orderStrike(e, ab, null, point, weapon === ab.id && ab.salvo ? ab.salvo : 1); strikes++; } else movers.push(e.id);
    }
    const r = movers.length ? this.orderMove(movers, x, z, 'amove') : { ok: true };
    return { ...r, ok: r.ok || strikes > 0, strikes };
  }

  // Strike abilities this unit could use on a target or spot (torpedoes only at sea).
  strikeAbilities(e, target = null, point = null) {
    const atSea = target ? target.domain === 'sea' : point ? this.world.isSea(point.x, point.z) : false;
    const list = (e.abilities || []).filter((a) => STRIKE_ABILITIES.includes(a.id) && !a.locked && (a.id !== 'torpedo' || atSea));
    return list.sort((a, b) => STRIKE_ABILITIES.indexOf(a.id) - STRIKE_ABILITIES.indexOf(b.id));
  }

  // The strike ability to use instead of guns, or null to use guns.
  // weapon: null (automatic), 'guns', or an ability id the player picked.
  _pickStrike(e, target, point, weapon) {
    const list = this.strikeAbilities(e, target, point);
    if (weapon && weapon !== 'guns') { const ab = list.find((a) => a.id === weapon); if (ab) return ab; }
    const guns = target ? e.weapons.some((w) => w.targets.includes(targetLetter(target))) : e.weapons.length > 0;
    if (guns) return null;
    return list.find((a) => !a.nuke) || null;
  }

  // count: missiles to fire when the launcher is in range (salvo abilities).
  _orderStrike(e, ab, target, point, count = 1) {
    e.order = {
      type: 'strike', abilityId: ab.id, targetId: target?.id ?? null, x: target ? target.x : point.x, z: target ? target.z : point.z,
      lx: target ? target.x : point.x, lz: target ? target.z : point.z, salvo: ab.salvo ? Math.max(1, Math.min(ab.salvo, count)) : 1,
    };
    this._takeOff(e);
    e.path = null; e.chase = null; e.repath = 0; e.waitNote = 0;
  }

  orderPatrol(ids, x, z) {
    const r = this.orderMove(ids, x, z, 'patrol');
    for (const e of this._units(ids)) if (e.order?.type === 'patrol') Object.assign(e.order, { ax: e.x, az: e.z, bx: e.order.x, bz: e.order.z, leg: 1 });
    return r;
  }

  // Full attack: every unit with guns attacks the target (or the area), and
  // launchers, submarines, carriers and missile bases fire their basic
  // missiles at it, cheapest first, as many as the budget allows: up to 70%
  // of the money above a $1,500 reserve. Hypersonic, MIRV and nuclear weapons
  // are never fired automatically.
  fullAttack(index, x, z, targetId = null) {
    const p = this.players[index];
    if (!p?.alive) return { ok: false };
    let t = targetId != null ? this.entities.get(targetId) : null;
    if (t && (!this.foes(index, t.owner) || !this.isVisibleTo(p, t))) t = null;
    const point = t ? { x: t.x, z: t.z } : { x, z };
    const fighters = [], strikers = [];
    const price = (a) => (a.cost?.treasury || 0) + (a.cost?.minerals || 0) * 2 + (a.cost?.oil || 0) * 3;
    for (const e of [...this.entities.values()]) {
      if (e.owner !== index || e.carrier || e.drop || e.def.builder || e.def.hauler) continue;
      if (e.kind === 'building' && !e.constructed) continue;
      if (e.kind === 'unit' && e.weapons.length) { fighters.push(e.id); continue; }
      const ab = this.strikeAbilities(e, t, point).filter((a) => !NOT_BASIC.has(a.id) && !a.nuke).sort((a, b) => price(a) - price(b))[0];
      if (ab) strikers.push({ e, ab });
    }
    strikers.sort((a, b) => price(a.ab) - price(b.ab));
    let budget = Math.max(0, p.stocks.treasury - 1500) * 0.7;
    let launched = 0, striking = 0, held = 0;
    for (const { e, ab } of strikers) {
      const each = Math.max(1, ab.cost.treasury || 0);
      const n = Math.min(ab.salvo || 1, Math.floor(budget / each));
      if (n < 1 || !this.canAfford(p, ab.cost)) { held++; continue; }
      const d = Math.hypot(point.x - e.x, point.z - e.z);
      if (d <= ab.range && ab.cd <= 0 && !(ab.surfaced && e.dived) && !e.salvoQ?.length) {
        const pts = Array.from({ length: n }, () => ({ x: point.x + (this.rng.next() - 0.5) * 6, z: point.z + (this.rng.next() - 0.5) * 6 }));
        const r = this.useAbility(e.id, ab.id, ab.salvo ? pts : pts[0]);
        if (r.ok) { launched += r.salvo || 1; budget -= each * (r.salvo || 1); }
      } else if (e.kind === 'unit') { this._orderStrike(e, ab, t, point, n); striking++; budget -= each * n; }
    }
    if (fighters.length) {
      if (t) this.orderAttack(fighters, t.id); else this.orderAttackMove(fighters, point.x, point.z);
    }
    const parts = [];
    if (fighters.length) parts.push(`${fighters.length} unit${fighters.length > 1 ? 's' : ''} attacking`);
    if (launched) parts.push(`${launched} missile${launched > 1 ? 's' : ''} launched`);
    if (striking) parts.push(`${striking} launcher${striking > 1 ? 's' : ''} moving into range`);
    if (held) parts.push(`${held} launcher${held > 1 ? 's' : ''} held back to save money`);
    this._notify(index, parts.length ? `Full attack: ${parts.join(', ')}` : 'Full attack: nothing can reach that target', fighters.length || launched || striking ? 'good' : 'warn', 'full-attack');
    return { ok: true, fighters: fighters.length, launched, striking, held };
  }

  // Off the runway or the deck.
  _takeOff(e) {
    if (e.landed) e.y = Math.max(0, this.world.height(e.x, e.z)) + 2;
    e.landed = false; e.onDeck = false;
  }

  // Our aircraft parked on this airbase, carrier or capitol.
  parkedAt(base) {
    return [...this.entities.values()].filter((e) => e.landed && e.owner === base.owner && !e.dead && Math.hypot(e.x - base.x, e.z - base.z) < 6);
  }

  // Parked aircraft take off again and circle over their base, ready for
  // orders (no ids: all of them). Those still refuelling follow on their own.
  deployAir(index, ids = [], { quiet = false, force = false } = {}) {
    const own = (e) => e && e.owner === index && e.domain === 'air' && !e.dead && (e.landed || (e.order?.type === 'rtb' && !e.order.dash));
    const list = ids?.length ? ids.map((id) => this.entities.get(id)).filter(own) : quiet ? [] : [...this.entities.values()].filter(own);
    const up = [];
    let later = 0;
    for (const e of list) {
      if (e.landed && !force && e.fuel < e.maxFuel * 0.35) { e.order = { ...e.order, stay: false }; later++; continue; }
      if (!e.landed && e.fuel < e.maxFuel * 0.25) { if (e.order) e.order.stay = false; later++; continue; }
      const ang = (up.length * 2.4) % (Math.PI * 2), r = 26 + (up.length % 4) * 9;
      if (e.landed) {
        this._takeOff(e);
        e.order = { type: 'move', x: clamp(e.x + Math.cos(ang) * r, -HALF + 8, HALF - 8), z: clamp(e.z + Math.sin(ang) * r, -HALF + 8, HALF - 8) };
        e.path = [{ x: e.order.x, z: e.order.z }];
      } else { e.order = null; e.path = null; }
      e.resume = null;
      up.push(e.id);
    }
    if (quiet) return { ok: true, n: up.length, ids: up };
    if (!list.length) return { ok: false, reason: 'No parked aircraft' };
    const parts = [];
    if (up.length) parts.push(`${up.length} aircraft taking off: tap where to send them`);
    if (later) parts.push(`${later} will take off once refuelled`);
    this._notify(index, parts.join(', '), 'good', 'deploy-air');
    return { ok: true, n: up.length, later, ids: up };
  }

  // Aircraft fly back to the nearest airbase or carrier with room, and stay
  // parked there (saving fuel) until given a new order.
  recallAir(index, ids = []) {
    const own = (e) => e && e.owner === index && e.domain === 'air' && e.kind === 'unit' && !e.carrier && !e.drop;
    const list = ids?.length ? ids.map((id) => this.entities.get(id)).filter(own) : [...this.entities.values()].filter(own);
    let n = 0, none = 0;
    for (const e of list) {
      e.resume = null;
      if (e.landed) { if (e.order) e.order.stay = true; n++; continue; }
      const base = this._nearestAirbase(e);
      if (!base) { none++; continue; }
      e.order = { type: 'rtb', baseId: base.id, stay: true };
      e.path = null; e.targetId = null;
      n++;
    }
    if (list.length) this._notify(index, n ? `${n} aircraft returning to base${none ? `, ${none} with nowhere to land` : ''}` : 'No airbase or carrier with room', n ? 'info' : 'warn', 'recall');
    return { ok: n > 0 || !list.length, n };
  }

  // An airbase or carrier about to be lost: every aircraft on it takes off.
  _scramble(base) {
    let n = 0;
    for (const e of this.entities.values()) {
      if (e.domain !== 'air' || e.owner !== base.owner || e.order?.type !== 'rtb' || e.order.baseId !== base.id) continue;
      this._takeOff(e);
      if (e.homeId === base.id) e.homeId = null;
      const other = this._nearestAirbase(e, base.id);
      const ang = this.rng.next() * Math.PI * 2;
      if (other) e.order = { type: 'rtb', baseId: other.id };
      else { e.order = { type: 'move', x: clamp(base.x + Math.cos(ang) * 60, -HALF + 8, HALF - 8), z: clamp(base.z + Math.sin(ang) * 60, -HALF + 8, HALF - 8) }; e.path = [{ x: e.order.x, z: e.order.z }]; }
      n++;
    }
    if (n) this._notify(base.owner, `${base.def.name} badly damaged: ${n} aircraft scrambled`, 'alert', `scramble-${base.id}`, base, 10);
  }

  _routeTo(e, x, z) {
    e.stuck = 0;
    if (e.domain === 'air') { e.path = [{ x, z }]; return true; }
    e.path = this.world.findPath(e, { x, z }, e.domain);
    return !!e.path;
  }

  // Why `seat` may not attack `other` right now (allies, or a truce).
  spared(seat, other) {
    if (seat == null || seat === other || !this.dip.peace(seat, other)) return null;
    return this.dip.allied(seat, other) ? `${this.players[other].name} is your ally. Break the alliance first` : `Truce with ${this.players[other].name}: no attacks for a few seconds`;
  }

  orderAttack(ids, targetId, weapon = null) {
    const t = this.entities.get(targetId);
    if (!t) return { ok: false };
    const no = ids.length && this.spared(this.entities.get(ids[0])?.owner, t.owner);
    if (no) return { ok: false, reason: no };
    for (const e of this._units(ids)) {
      if (!this.foes(e.owner, t.owner)) continue;
      // missiles when the guns can't hit it (or the player picked them)
      const ab = this._pickStrike(e, t, null, weapon);
      if (ab) { this._orderStrike(e, ab, t, null, weapon === ab.id); continue; }
      if (!e.weapons.length) { this.orderMove([e.id], t.x, t.z); continue; }
      if (!e.weapons.some((w) => w.targets.includes(targetLetter(t)))) {
        // Can't hit this type: advance on its position and fight what's there.
        this.orderMove([e.id], t.x, t.z, 'amove');
        this._notify(e.owner, `${e.def.name} can't hit a ${t.def.name.toLowerCase()}: advancing to attack what it can`, 'warn', 'cant-hit');
        continue;
      }
      e.order = { type: 'attack', targetId, lx: t.x, lz: t.z, x: t.x, z: t.z };
      this._takeOff(e);
      e.path = null;
      e.repath = 0;
    }
    return { ok: true };
  }

  // Builders keep a list of jobs: a new site joins the list while they work.
  orderBuild(builderId, defId, x, z) {
    const b = this.entities.get(builderId);
    const sea = !!BUILDINGS[defId]?.sea;
    if (!b || b.carrier || !BUILDINGS[defId] || !(sea ? b.def.seaBuilder : b.def.builder)) return { ok: false, reason: sea ? 'Select a supply ship' : 'Select a builder' };
    const p = this.players[b.owner];
    const check = this.canPlace(b.owner, defId, x, z);
    if (!check.ok) return check;
    if (check.x != null) { x = check.x; z = check.z; }
    const cost = BUILDINGS[defId].cost;
    if (!this.canAfford(p, cost)) return { ok: false, reason: `Not enough ${this.missing(p, cost)}` };
    this.pay(p, cost);
    const site = this.spawnBuilding(b.owner, defId, x, z, { constructed: false, paid: cost });
    const queued = this._assignJob(b, site.id, true);
    return { ok: true, site, queued };
  }

  orderRepair(builderId, buildingId, append = false) {
    const b = this.entities.get(builderId);
    const t = this.entities.get(buildingId);
    if (!b || !t || t.owner !== b.owner || t.kind !== 'building' || !this._worksOn(b, t)) return { ok: false };
    this._assignJob(b, t.id, append);
    return { ok: true };
  }

  _busy(b) { return b.order && (b.order.type === 'build' || b.order.type === 'repair' || b.order.type === 'salvage'); }

  // Builders work on land, supply ships on gas rigs at sea.
  _worksOn(u, t) { return t.def.sea ? !!u.def.seaBuilder : !!u.def.builder; }
  // How close a builder (or supply ship) has to be to work on a building.
  _reach(u, t) { return t.radius + (u.domain === 'sea' ? u.radius + 7 : 5); }

  _assignJob(b, buildingId, append) {
    if (b.fled) { if (this.players[b.owner].ai) { (b.fled.jobs ||= []).push(buildingId); return true; } b.fled = null; b.defy = this.time + 25; b.order = null; }
    if (append && this._busy(b) && b.order.buildingId !== buildingId) {
      if (!b.jobs.includes(buildingId)) b.jobs.push(buildingId);
      return true;
    }
    const t = this.entities.get(buildingId);
    b.order = { type: t.constructed ? 'repair' : 'build', buildingId, x: t.x, z: t.z };
    b.jobs = b.jobs.filter((id) => id !== buildingId);
    b.path = this.world.findPath(b, t, b.domain);
    b.stuck = 0;
    return false;
  }

  // Next job for a builder: its own list first, then unfinished or damaged
  // buildings nearby that nobody is working on.
  _nextJob(b) {
    b.order = null;
    b.working = false;
    while (b.jobs.length) {
      const id = b.jobs.shift();
      const t = this.entities.get(id);
      if (t && !t.dead && t.owner === b.owner && this._worksOn(b, t) && (!t.constructed || t.hp < t.maxHp)) { this._assignJob(b, id, false); return; }
      const rb = this.rubbleById(id);
      if (rb && rb.owner === b.owner && b.def.builder) { this._assignSalvage(b, rb); return; }
    }
    const taken = new Set();
    for (const u of this.entities.values()) if (u !== b && (u.def.builder || u.def.seaBuilder) && u.owner === b.owner && u.order) taken.add(u.order.buildingId ?? u.order.rubbleId);
    let best = null, bd = 260 * 260;
    for (const t of this.entities.values()) {
      if (t.owner !== b.owner || t.kind !== 'building' || taken.has(t.id) || !this._worksOn(b, t)) continue;
      if (t.constructed && t.hp >= t.maxHp * 0.92) continue;
      const d = dist2(b, t) * (t.constructed ? 1.3 : 1);
      if (d < bd) { bd = d; best = t; }
    }
    if (best) { this._assignJob(b, best.id, false); return; }
    // nothing to build or repair: clear our rubble nearby
    if (!b.def.builder) return;
    let rbest = null, rd = 200 * 200;
    for (const rb of this.rubble) {
      if (rb.owner !== b.owner || taken.has(rb.id)) continue;
      const d = dist2(b, rb);
      if (d < rd) { rd = d; rbest = rb; }
    }
    if (rbest) this._assignSalvage(b, rbest);
  }

  // Cancel a construction site: most of the money comes back.
  cancelBuilding(buildingId) {
    const t = this.entities.get(buildingId);
    if (!t || t.kind !== 'building' || t.constructed) return { ok: false, reason: 'Only sites still under construction can be cancelled' };
    const p = this.players[t.owner];
    const share = t.progress < 0.02 ? 1 : 1 - 0.5 * t.progress;
    for (const [k, v] of Object.entries(t.paid || t.def.cost)) p.stocks[k] += v * share;
    for (const u of this.entities.values()) {
      if (!u.def.builder || u.owner !== t.owner) continue;
      u.jobs = u.jobs.filter((id) => id !== t.id);
      if (u.order?.buildingId === t.id) this._nextJob(u);
    }
    this._remove(t);
    this._notify(t.owner, `${t.def.name} cancelled, ${Math.round(share * 100)}% refunded`, 'info', 'cancel-site');
    return { ok: true, refund: share };
  }

  stop(ids) {
    for (const id of ids) {
      const e = this.entities.get(id);
      if (!e) continue;
      e.order = null; e.path = null; e.targetId = null; e.chase = null;
      if (e.jobs) e.jobs = [];
      e.working = false;
    }
    return { ok: true };
  }

  setRally(buildingId, x, z) {
    const b = this.entities.get(buildingId);
    if (!b) return { ok: false };
    b.rally = { x, z };
    return { ok: true };
  }

  canProduce(b, defId) {
    if (b.kind === 'building') return !!b.def.produces?.includes(defId);
    return !!b.def.launches?.includes(defId);
  }

  queueUnit(producerId, defId) {
    const b = this.entities.get(producerId);
    if (!b) return { ok: false };
    const def = UNITS[defId];
    const p = this.players[b.owner];
    if (!def || !this.canProduce(b, defId)) return { ok: false, reason: 'This site cannot build that' };
    if (b.kind === 'building' && !b.constructed) return { ok: false, reason: 'Still under construction' };
    if (b.queue.length >= 5) return { ok: false, reason: 'Queue is full' };
    const limit = this.unitLimit(b, defId);
    if (limit) return { ok: false, reason: limit };
    const cost = this.unitCost(b.owner, defId);
    if (!this.canAfford(p, cost)) return { ok: false, reason: `Not enough ${this.missing(p, cost)}` };
    this.pay(p, cost);
    b.queue.push({ defId, t: 0, total: def.build, cost });
    return { ok: true };
  }

  // Why this unit can't be ordered here, or null: the unit limit from homes,
  // one-per-nation units, gas carriers (3) and full carrier decks.
  unitLimit(b, defId) {
    const def = UNITS[defId];
    const cap = this._capReason(b.owner);
    if (cap) return cap;
    if (def.unique || def.max) {
      let n = 0;
      for (const e of this.entities.values()) {
        if (e.owner !== b.owner) continue;
        if (e.defId === defId) n++;
        if (e.queue) for (const q of e.queue) if (q.defId === defId) n++;
      }
      if (def.unique && n) return `Only one ${def.name.toLowerCase()} per nation`;
      if (def.max && n >= def.max) return `Up to ${def.max} ${def.name.toLowerCase()}s per nation`;
    }
    if (b.kind === 'unit' && b.def.airCap && def.domain === 'air') {
      const n = this.airOnBoard(b) + b.queue.filter((q) => UNITS[q.defId]?.domain === 'air').length;
      if (n >= b.def.airCap) return `${b.def.name} is full (${b.def.airCap} aircraft)`;
    }
    return null;
  }

  // Aircraft based on a carrier: on deck, or flying from it and due back.
  airOnBoard(c) {
    let n = 0;
    for (const e of this.entities.values()) if (e.domain === 'air' && e.owner === c.owner && e.homeId === c.id) n++;
    return n;
  }

  queueResearch(buildingId, rid) {
    const b = this.entities.get(buildingId);
    const R = RESEARCH[rid];
    if (!b || !R || !b.def.research?.includes(rid)) return { ok: false, reason: 'Research that at a ' + (R?.at || 'university') };
    if (!b.constructed) return { ok: false, reason: 'Still under construction' };
    const p = this.players[b.owner];
    const level = p.upgrades[rid];
    if (level >= R.max) return { ok: false, reason: 'Fully researched' };
    for (const e of this.entities.values()) if (e.owner === b.owner && e.queue?.some((q) => q.research === rid)) return { ok: false, reason: 'Already being researched' };
    if (b.queue.length >= 3) return { ok: false, reason: 'Queue is full' };
    const cost = researchCost(rid, level);
    if (!this.canAfford(p, cost)) return { ok: false, reason: `Not enough ${this.missing(p, cost)}` };
    this.pay(p, cost);
    b.queue.push({ research: rid, t: 0, total: researchTime(rid, level), cost });
    return { ok: true };
  }

  // Cancel a queued unit or research: full refund if it hasn't started.
  cancelQueued(producerId, index) {
    const b = this.entities.get(producerId);
    if (!b || !b.queue?.[index]) return { ok: false };
    const [q] = b.queue.splice(index, 1);
    const p = this.players[b.owner];
    const share = q.t <= 0 ? 1 : 0.8;
    for (const [k, v] of Object.entries(q.cost)) p.stocks[k] += v * share;
    return { ok: true, refund: share };
  }

  // Ground units walk to the shore and board a transport ship.
  boardTransport(ids, shipId) {
    const ship = this.entities.get(shipId);
    if (!ship || !ship.cargo) return { ok: false, reason: 'Not a transport' };
    let n = 0;
    for (const e of this._units(ids)) {
      if (e.domain !== 'ground' || e.owner !== ship.owner) continue;
      e.order = { type: 'board', shipId, x: ship.x, z: ship.z };
      e.path = null; e.repath = 0;
      n++;
    }
    if (!n) return { ok: false, reason: 'Only ground units can board' };
    return { ok: true };
  }

  abilityFor(e, abilityId) {
    return e?.abilities?.find((a) => a.id === abilityId) || null;
  }

  // point: one target, or for salvo abilities a list of up to `salvo` targets
  // (the same spot may appear more than once). Each missile is paid for.
  useAbility(entityId, abilityId, point) {
    const e = this.entities.get(entityId);
    if (!e) return { ok: false };
    const ab = this.abilityFor(e, abilityId);
    const p = this.players[e.owner];
    if (!ab || ab.locked) return { ok: false, reason: 'Not available' };
    if (e.kind === 'building' && !e.constructed) return { ok: false, reason: 'Still under construction' };
    if (e.stun > this.time) return { ok: false, reason: `${e.def.name} does not respond for another ${fmtTime(e.stun - this.time)}` };
    if (ab.id === 'hack' && p.hackAt > this.time) ab.cd = p.hackAt - this.time; // one hack per nation, not per university
    if (ab.cd > 0) return { ok: false, reason: `Ready in ${fmtTime(ab.cd)}` };
    if (e.salvoQ?.length) return { ok: false, reason: 'Still firing the last salvo' };
    let pts = (Array.isArray(point) ? point : point ? [point] : []).filter((q) => q && Number.isFinite(q.x) && Number.isFinite(q.z));
    if (ab.course) return this._planMines(e, ab, pts.slice(0, 16));
    if (ab.spawns) { const cap = this._capReason(e.owner, ab.count || 1); if (cap) return { ok: false, reason: cap }; }
    pts = pts.slice(0, ab.salvo || 1).map((q) => ({ x: q.x, z: q.z }));
    const n = ab.salvo ? Math.max(1, pts.length) : 1;
    const cost = n > 1 ? scaleCost(ab.cost, n) : ab.cost;
    if (!this.canAfford(p, cost)) return { ok: false, reason: `Not enough ${this.missing(p, cost)}` };
    if (ab.surfaced && e.dived) return { ok: false, reason: 'Surface first to launch missiles' };
    if (ab.targeted) {
      if (!pts.length) return { ok: false, reason: 'Pick a target' };
      for (let i = 0; i < pts.length; i++) {
        const q = pts[i];
        if (Math.hypot(q.x - e.x, q.z - e.z) > ab.range) return { ok: false, reason: 'Out of range' };
        const land = this.world.ownerAt(q.x, q.z);
        if ((ab.nuke || NUCLEAR.has(ab.id)) && land >= 0) { const no = this.spared(e.owner, land); if (no) return { ok: false, reason: no }; }
        if (ab.land && !this.world.isLand(q.x, q.z)) {
          const near = this.world.nearestPassable(q.x, q.z, 'ground', 8);
          if (!near) return { ok: false, reason: 'Pick a spot on land' };
          pts[i] = near;
        }
        if (ab.sea && !this.world.isSea(q.x, q.z)) return { ok: false, reason: 'Torpedoes need a target at sea' };
      }
    }
    if (ab.spawns) { const cap = this._capReason(e.owner, ab.count || 1); if (cap) return { ok: false, reason: cap }; }
    if (ab.id === 'unload' && !e.cargo.length) return { ok: false, reason: 'No troops on board' };
    if (ab.id === 'generator' && this.camoTowers(e.owner).length < CAMO.min) return { ok: false, reason: `Needs at least ${CAMO.min} camouflage towers` };
    if (ab.id === 'generator' && p.camoGen > this.time) return { ok: false, reason: 'The backup generator is already running' };
    if (ab.id === 'hack' && p.hack) return { ok: false, reason: 'Answer the open hack question first' };
    if (ab.id === 'hack' && !this.players.some((q) => q.alive && this.foes(q.index, p.index))) return { ok: false, reason: 'No rival to hack' };
    this.pay(p, cost);
    ab.cd = ab.cooldown || 0;
    if (ab.id === 'hack') p.hackAt = this.time + ab.cd;
    if (ab.salvo) {
      // the first missile now, the rest one after another
      const first = this._launchOne(e, ab, pts[0]);
      e.salvoQ = pts.slice(1).map((q) => ({ ab: ab.id, x: q.x, z: q.z }));
      e.salvoT = ab.interval || 0.2;
      if (n > 1) this._notify(e.owner, `${ab.name}: ${n} missiles away`, 'info', `salvo-${e.id}`);
      return { ok: true, projectile: first, salvo: n };
    }
    return this._abilityAction(e, ab, pts[0], p);
  }

  // One missile of a launch or salvo.
  _launchOne(e, ab, point) {
    const p = this.players[e.owner];
    const id = ab.id;
    const ground = new THREE.Vector3(point.x, Math.max(0, this.world.height(point.x, point.z)), point.z);
    const from = new THREE.Vector3(e.x, e.y + 3, e.z);
    const under = e.domain === 'sea' && (e.dived || ab.underwater);
    if (id !== 'torpedo') {
      // out of the silo, tube or hatch whose turn it is; from under the sea, at the surface above it
      e.aim = { x: point.x, y: ground.y, z: point.z };
      if (muzzlePoint(e, { cruise: 'cruise', tomahawk: 'cruise', hpm: 'hpm', mirv: 'mirv' }[id] || 'ballistic', _mp)) from.copy(_mp);
      if (under) from.y = 0;
    }
    p.stats.launched++;
    if (id === 'cruise' || id === 'tomahawk') {
      return this.spawnProjectile({ kind: 'cruise', owner: e.owner, from, to: ground, dmg: ab.dmg * e.dmgMult, splash: ab.splash, sourceId: e.id });
    }
    if (id === 'hpm') return this.spawnProjectile({ kind: 'hpm', owner: e.owner, from, to: ground, dmg: ab.dmg * e.dmgMult, splash: ab.splash, sourceId: e.id });
    if (id === 'torpedo') {
      let target = null, bd = 30 * 30;
      for (const t of this.entities.values()) {
        if (!this.foes(t.owner, e.owner) || t.domain !== 'sea' || !this.isVisibleTo(p, t)) continue;
        const d = (t.x - point.x) ** 2 + (t.z - point.z) ** 2;
        if (d < bd) { bd = d; target = t; }
      }
      return this.spawnProjectile({
        kind: 'torpedo', owner: e.owner, from: new THREE.Vector3(e.x, -0.6, e.z), to: new THREE.Vector3(point.x, -0.6, point.z),
        targetId: target?.id ?? null, dmg: ab.dmg * e.dmgMult, splash: ab.splash, sourceId: e.id, heavy: true,
      });
    }
    // ballistic family: conventional, submarine-launched, MIRV and nuclear
    const nuclear = !!ab.nuke;
    const pr = this.spawnProjectile({
      kind: id === 'mirv' ? 'mirv' : 'ballistic', owner: e.owner, from, to: ground,
      dmg: ab.dmg * (nuclear ? 1 : e.dmgMult), splash: ab.splash, nuclear, sourceId: e.id, warheads: ab.warheads, spread: ab.spread,
    });
    if (nuclear) {
      p.outrage += ab.stabilityHit || 25;
      for (const o of this.players) if (o !== p) o.outrage += 8;
      this._notifyAll(`${p.nation.name} launched a nuclear missile`, 'alert');
      this.evac.warn({ x: point.x, z: point.z, r: clearOf(ab.splash), air: ab.splash * 2.9, until: this.time + pr.T + 2, by: e.owner, key: `n${e.id}` });
    } else if (!ab.salvo) this._notify(e.owner, id === 'mirv' ? 'MIRV missile launched: 6 warheads' : 'Ballistic missile launched', 'info');
    return pr;
  }

  _abilityAction(e, ab, point, p) {
    switch (ab.id) {
      case 'ballistic': case 'slbm': case 'nuclear': case 'mirv': case 'cruise': case 'tomahawk': case 'hpm': case 'torpedo': case 'bm_salvo':
        return { ok: true, projectile: this._launchOne(e, ab, point) };
      case 'dive':
        e.dived = !e.dived;
        e.stealth = e.dived ? (e.def.stealth ?? 1) * 0.3 : (e.def.stealth ?? 1);
        this._notify(e.owner, e.dived ? `${e.def.name} dived: running silent` : `${e.def.name} surfaced`, 'info', 'dive');
        return { ok: true };
      case 'slbm_refit': {
        const slbm = this.abilityFor(e, 'slbm');
        if (slbm) slbm.locked = false;
        e.abilities = e.abilities.filter((a) => a !== ab);
        this._notify(e.owner, `${e.def.name} refitted with ballistic missiles`, 'good', 'refit');
        return { ok: true };
      }
      case 'deploy': {
        for (let i = 0; i < ab.count; i++) {
          const spot = this.world.nearestPassable(e.x + (i - 0.5) * 6, e.z + 4, 'ground');
          if (spot) this.spawnUnit(e.owner, ab.spawns, spot.x, spot.z, { heading: e.heading });
        }
        return { ok: true };
      }
      case 'airdrop':
        e.order = { type: 'airdrop', x: point.x, z: point.z, count: ab.count, spawns: ab.spawns };
        e.path = [{ x: point.x, z: point.z }];
        this._takeOff(e);
        this._notify(e.owner, `${e.def.name} heading for the drop zone`, 'info', 'airdrop');
        return { ok: true };
      case 'unload': {
        const shore = this.world.coastNear(point.x, point.z);
        if (!shore) { ab.cd = 0; return { ok: false, reason: 'No shore near that spot' }; }
        e.order = { type: 'unload', x: point.x, z: point.z, sx: shore.x, sz: shore.z };
        if (!this._routeTo(e, shore.x, shore.z)) { e.order = null; return { ok: false, reason: "The ship can't reach that shore" }; }
        return { ok: true };
      }
      case 'hack': return this._startHack(p);
      case 'generator': this._startGenerator(p, false); return { ok: true };
      case 'abomb':
      case 'hbomb':
        // the bomber flies over the target and drops the bomb (see _move)
        e.order = { type: 'hbomb', bomb: ab.id, x: point.x, z: point.z };
        e.path = [{ x: point.x, z: point.z }];
        this._takeOff(e); e.resume = null;
        this._notify(e.owner, ab.id === 'abomb' ? `${e.def.name} is flying the atomic bomb to the target` : `${e.def.name} is flying the hydrogen bomb to the target`, 'warn', 'hbomb-out', e);
        return { ok: true, pending: true };
    }
    return { ok: true };
  }

  // ---- atomic and hydrogen bombs: dropped over the target, fall, and detonate
  _dropHbomb(e, o) {
    const p = this.players[e.owner];
    const id = o.bomb || 'hbomb', atomic = id === 'abomb';
    const ab = this.abilityFor(e, id) || e.def.bombs.find((b) => b.id === id);
    const to = new THREE.Vector3(o.x, Math.max(0, this.world.height(o.x, o.z)), o.z);
    const from = new THREE.Vector3(e.x, e.y - 1.5, e.z);
    const pr = this.spawnProjectile({ kind: 'bomb', owner: e.owner, from, to, dmg: ab.dmg, splash: ab.splash, nuclear: true, hbomb: !atomic, atomic, sourceId: e.id });
    pr.T = (from.y - to.y) / CHUTE + 0.4; // it falls on a parachute, which gives the bomber time to get away
    p.stats.launched++;
    p.outrage += ab.stabilityHit || 40;
    for (const q of this.players) if (q !== p) q.outrage += 12;
    this._notifyAll(atomic ? `${p.nation.name} dropped an atomic bomb` : `${p.nation.name} dropped a hydrogen bomb`, 'alert');
    this.evac.warn({ x: o.x, z: o.z, r: clearOf(ab.splash), air: ab.splash * 2.9, until: this.time + pr.T + 2, by: e.owner, key: `n${e.id}` });
    // full speed home, by a way that leads straight out of the blast
    const base = this._nearestAirbase(e), far = ab.splash * 2.9 + 70;
    let a = base && Math.hypot(base.x - o.x, base.z - o.z) > 30 ? Math.atan2(base.z - o.z, base.x - o.x) : e.heading;
    const out = (q) => ({ ax: o.x + Math.cos(q) * far, az: o.z + Math.sin(q) * far });
    for (let i = 0; i < 12 && !this.world.inBounds(out(a).ax, out(a).az); i++) a += 0.55 * (i % 2 ? i : -i);
    e.order = base ? { type: 'rtb', baseId: base.id, dash: true, ...out(a) } : { type: 'move', x: clamp(out(a).ax, -HALF + 8, HALF - 8), z: clamp(out(a).az, -HALF + 8, HALF - 8), dash: true };
    e.path = null;
    this.dispatchEvent(new CustomEvent('strike', { detail: { unit: e, projectile: pr } }));
    return pr;
  }

  // ---- sea mines: the corvette sails the course and drops a mine every
  // MINES.spacing (half a cargo ship's width), paying $200 for each.
  _planMines(e, ab, pts) {
    if (pts.length < 2) return { ok: false, reason: 'Set a course: tap a start point and an end point on the sea' };
    const out = resample(smoothCourse(pts), MINES.spacing)
      .filter((q) => this.world.isSea(q.x, q.z) && this.world.inBounds(q.x, q.z))
      .map((q) => ({ x: Math.round(q.x * 10) / 10, z: Math.round(q.z * 10) / 10 }));
    if (!out.length) return { ok: false, reason: 'Set the course on open sea' };
    const own = this.mines.filter((m) => m.owner === e.owner).length;
    const room = MINES.max - own;
    if (room <= 0) return { ok: false, reason: `Mine limit reached (${MINES.max})` };
    const p = this.players[e.owner];
    const afford = Math.floor(p.stocks.treasury / MINES.cost.treasury);
    if (afford < 1) return { ok: false, reason: 'Not enough money' };
    const list = out.slice(0, Math.min(room, afford));
    e.layQ = list;
    e.order = { type: 'mines', n: list.length };
    e.path = null; e.layTo = null;
    ab.cd = ab.cooldown || 0;
    this._notify(e.owner, `${e.def.name} laying ${list.length} sea mine${list.length > 1 ? 's' : ''} ($${list.length * MINES.cost.treasury})${list.length < out.length ? `: ${out.length - list.length} fewer than the course needs` : ''}`, 'info', `mines-${e.id}`);
    return { ok: true, mines: list.length, course: list };
  }

  _dropMine(e, q) {
    const p = this.players[e.owner];
    if (!this.canAfford(p, MINES.cost)) { this._notify(e.owner, 'Not enough money to lay more mines', 'warn', 'mine-money', e, 10); return false; }
    if (this.mines.filter((m) => m.owner === e.owner).length >= MINES.max) return false;
    this.pay(p, MINES.cost);
    this.mines.push({ id: nextId++, owner: e.owner, x: q.x, z: q.z, layer: e.id, seen: new Set() });
    return true;
  }

  mineVisibleTo(mn, index) { return mn.owner === index || mn.seen.has(index) || this.allied(mn.owner, index); }

  // Enemy ships that sail onto a mine set it off; the corvette that laid it
  // goes back to lay a new one when it has nothing else to do.
  _updateMines() {
    if (!this.mines.length) return;
    const ships = [];
    for (const e of this.entities.values()) if (e.kind === 'unit' && e.domain === 'sea' && !e.carrier && !e.dived) ships.push(e);
    if (!ships.length) return;
    for (const mn of [...this.mines]) {
      for (const s of ships) {
        if (!this.foes(s.owner, mn.owner) || s.dead || s.def.sweeper) continue;
        if ((s.x - mn.x) ** 2 + (s.z - mn.z) ** 2 > (MINES.trigger + s.radius * 0.4) ** 2) continue;
        this._explodeMine(mn, s);
        break;
      }
    }
  }

  _explodeMine(mn, victim = null) {
    this.mines = this.mines.filter((m) => m !== mn);
    for (const t of [...this.entities.values()]) {
      if (t.dead || t.carrier || t.domain !== 'sea' || !this.foes(t.owner, mn.owner)) continue;
      const d = Math.hypot(t.x - mn.x, t.z - mn.z);
      const reach = MINES.splash + t.radius * 0.5;
      if (d < reach) this.damage(t, MINES.dmg * (1 - 0.5 * (d / reach)), mn.owner);
    }
    this.effects.splash(mn.x, mn.z, 7);
    this.effects.explosion(mn.x, 0.6, mn.z, 4, '#ffd27a');
    if (victim) {
      this._notify(victim.owner, `Our ${victim.def.name.toLowerCase()} hit a sea mine!`, 'alert', 'mine-hit', victim, 3);
      this._notify(mn.owner, `A sea mine hit an enemy ${victim.def.name.toLowerCase()}`, 'good', 'mine-kill', victim, 3);
    }
    const layer = this.entities.get(mn.layer);
    if (layer && !layer.dead) (layer.relay ||= []).push({ x: mn.x, z: mn.z });
  }

  // Minesweepers spot enemy mines nearby and clear them one by one, $400 each.
  _sweep(e, dt, p) {
    const r2 = MINES.sweepRange ** 2;
    let target = null, bd = r2;
    for (const mn of this.mines) {
      if (!this.foes(mn.owner, e.owner)) continue;
      const d = (mn.x - e.x) ** 2 + (mn.z - e.z) ** 2;
      if (d > r2) continue;
      if (!mn.seen.has(e.owner)) { mn.seen.add(e.owner); this._notify(e.owner, 'Minesweeper found enemy sea mines', 'warn', 'mines-found', e, 20); }
      if (d < bd) { bd = d; target = mn; }
    }
    if (!target) { e.sweepT = 0; e.sweeping = null; return; }
    if (e.sweeping !== target.id) { e.sweeping = target.id; e.sweepT = 0; }
    if (!this.canAfford(p, MINES.sweepCost)) { this._notify(e.owner, 'Not enough money to clear mines ($400 each)', 'warn', 'sweep-money', e, 15); return; }
    e.sweepT += dt;
    if (e.sweepT < MINES.sweepTime) return;
    this.pay(p, MINES.sweepCost);
    e.sweepT = 0; e.sweeping = null;
    this.mines = this.mines.filter((m) => m !== target);
    this.effects.splash(target.x, target.z, 4);
    this._notify(e.owner, 'Sea mine cleared', 'good', 'mine-cleared', e, 4);
  }

  // ---- natural gas
  _setupGas() {
    const rng = makeRng(`gas:${this.seed}`);
    const want = this.world.hasSea ? this.players.length * GAS.fieldsPerPlayer : 0;
    const out = [];
    const span = WORLD_SIZE - 70;
    const homes = this.world.nations.map((n) => n.home);
    for (let t = 0; t < 6000 && want && out.length < want; t++) {
      const x = (rng.next() - 0.5) * span, z = (rng.next() - 0.5) * span;
      if (!this.world.isSea(x, z)) continue;
      let shore = false;
      for (let a = 0; a < 8 && !shore; a++) if (this.world.isLand(x + Math.cos(a * 0.785) * 16, z + Math.sin(a * 0.785) * 16)) shore = true;
      if (shore) continue;
      const spread = t < 3000 ? 110 : 60;
      if (out.some((f) => Math.hypot(f.x - x, f.z - z) < spread)) continue;
      if (homes.some((h) => Math.hypot(h.x - x, h.z - z) < 55)) continue;
      out.push({ id: out.length + 1, x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10 });
    }
    this.gasFields = out;
  }

  gasFieldAt(x, z, r = 10) { return this.gasFields.find((f) => (f.x - x) ** 2 + (f.z - z) ** 2 < r * r) || null; }
  rigOn(f) {
    for (const e of this.entities.values()) if (e.defId === 'gas_rig' && (e.x - f.x) ** 2 + (e.z - f.z) ** 2 < 4) return e;
    return null;
  }

  // Gas carriers: load at a rig, sail to the nearest shipyard, sell for $5,000.
  _haul(e, dt, p) {
    const o = e.order;
    if (o && o.type !== 'haul') { e.haulIdle = 0; return; }
    if (!o) {
      e.haulIdle = (e.haulIdle || 0) + dt;
      if (e.haulIdle < 2) return;
      e.haulIdle = 0;
      const own = (b) => b.owner === e.owner && b.constructed && !b.dead;
      if (e.load) {
        let yard = null, yd = Infinity;
        for (const b of this.entities.values()) if (b.defId === 'shipyard' && own(b)) { const d = dist2(e, b); if (d < yd) { yd = d; yard = b; } }
        if (!yard) { this._notify(e.owner, 'Gas carrier needs a shipyard to unload', 'warn', 'gas-noyard', e, 60); return; }
        const dock = this.world.coastNear(yard.x, yard.z) || yard;
        e.order = { type: 'haul', stage: 'unload', baseId: yard.id, x: dock.x, z: dock.z };
      } else {
        let rig = null, score = -Infinity;
        for (const b of this.entities.values()) {
          if (b.defId !== 'gas_rig' || !own(b)) continue;
          const s = (b.gas || 0) * 400 - Math.sqrt(dist2(e, b));
          if (s > score) { score = s; rig = b; }
        }
        if (!rig) return;
        e.order = { type: 'haul', stage: 'load', baseId: rig.id, x: rig.x, z: rig.z };
      }
      e.loading = 0;
      if (!this._routeTo(e, e.order.x, e.order.z)) { e.path = [{ x: e.order.x, z: e.order.z }]; }
      return;
    }
    const b = this.entities.get(o.baseId);
    if (!b || b.dead || b.owner !== e.owner) { e.order = null; return; }
    const there = Math.hypot(o.x - e.x, o.z - e.z) < (o.stage === 'load' ? b.radius + e.radius + 5 : 14) || (e.path && !e.path.length && Math.hypot(o.x - e.x, o.z - e.z) < 30);
    if (!there) { e.loading = 0; return; }
    e.path = [];
    e.loading = (e.loading || 0) + dt;
    if (o.stage === 'load') {
      if ((b.gas || 0) < 1) { e.loading = 0; e.waitGas = (e.waitGas || 0) + dt; if (e.waitGas > 25) { e.waitGas = 0; e.order = null; } return; }
      if (e.loading < GAS.loadTime) return;
      b.gas -= 1;
      e.load = 1;
    } else {
      if (e.loading < 3) return;
      e.load = 0;
      p.stocks.treasury += GAS.payout;
      p.stats.gas = (p.stats.gas || 0) + 1;
      this._notify(e.owner, `Gas delivered: +$${GAS.payout.toLocaleString('en-US')}`, 'good', 'gas-sold', e, 1);
      this.dispatchEvent(new CustomEvent('gas-sold', { detail: { owner: e.owner, ship: e } }));
    }
    e.order = null; e.path = null; e.loading = 0; e.waitGas = 0; e.haulIdle = 2;
  }

  // ---- demolition: the building comes down and leaves rubble that builders
  // can clear to recover 70% of its cost.
  demolish(buildingId) {
    const t = this.entities.get(buildingId);
    if (!t || t.kind !== 'building' || t.dead) return { ok: false };
    if (!t.constructed) return this.cancelBuilding(buildingId);
    if (t.defId === 'capitol') return { ok: false, reason: 'A capitol cannot be demolished' };
    const p = this.players[t.owner];
    for (const q of t.queue || []) for (const [k, v] of Object.entries(q.cost || {})) p.stocks[k] += v;
    if (t.def.airbase) this._scramble(t);
    for (const u of this.entities.values()) {
      if (u.owner === t.owner && u.jobs) { u.jobs = u.jobs.filter((id) => id !== t.id); if (u.order?.buildingId === t.id) this._nextJob(u); }
    }
    this._remove(t);
    this.effects.wreck('collapse', t.x, t.y, t.z, t.heading, 0, t.radius, t.defId, t.owner, -1);
    this.effects.puff(t.x, t.y + 2, t.z, t.radius * 0.8);
    const rb = this.addRubble({ owner: t.owner, x: t.x, z: t.z, r: t.radius, defId: t.defId, value: Object.fromEntries(Object.entries(scaleCost(t.paid || t.def.cost, 0.7)).map(([k, v]) => [k, Math.round(v)])), work: Math.max(5, Math.round(t.def.build * 0.3)) });
    this._notify(t.owner, `${t.def.name} demolished: builders can clear the rubble for 70% of its cost`, 'info', 'demolished', rb);
    this.dispatchEvent(new CustomEvent('demolished', { detail: t }));
    this._callSalvage(rb);
    return { ok: true, rubble: rb };
  }

  addRubble(d) {
    const rb = { id: d.id ?? nextId++, owner: d.owner, x: d.x, z: d.z, r: d.r, defId: d.defId, value: d.value || {}, work: d.work || 6, progress: d.progress || 0 };
    if (d.id != null) nextId = Math.max(nextId, d.id + 1);
    const obj = makeRubble(rb.r, rb.id);
    obj.position.set(rb.x, Math.max(0, this.world.height(rb.x, rb.z)), rb.z);
    const proxy = new THREE.Mesh(proxyGeo, proxyMat);
    proxy.scale.setScalar(rb.r * 1.1);
    proxy.position.y = 1;
    proxy.userData.rubbleId = rb.id;
    obj.add(proxy);
    rb.obj = obj; rb.proxy = proxy;
    this.root.add(obj);
    this.rubble.push(rb);
    return rb;
  }

  rubbleById(id) { return this.rubble.find((r) => r.id === id) || null; }

  removeRubble(rb) {
    this.rubble = this.rubble.filter((r) => r !== rb);
    this.root.remove(rb.obj);
    rb.gone = true;
  }

  orderSalvage(builderId, rubbleId, append = false) {
    const b = this.entities.get(builderId);
    const rb = this.rubbleById(rubbleId);
    if (!b || !rb || !b.def.builder || rb.owner !== b.owner) return { ok: false, reason: 'Builders clear their own rubble' };
    if (append && this._busy(b)) { if (!b.jobs.includes(rb.id)) b.jobs.push(rb.id); return { ok: true, queued: true }; }
    this._assignSalvage(b, rb);
    return { ok: true };
  }

  _assignSalvage(b, rb) {
    b.order = { type: 'salvage', rubbleId: rb.id, x: rb.x, z: rb.z };
    b.jobs = b.jobs.filter((id) => id !== rb.id);
    b.path = this.world.findPath(b, rb, 'ground');
    b.stuck = 0;
  }

  _callSalvage(rb) {
    let best = null, bd = 320 * 320;
    for (const u of this.entities.values()) {
      if (!u.def.builder || u.owner !== rb.owner || u.carrier) continue;
      const d = dist2(u, rb) * (this._busy(u) ? 2.5 : 1);
      if (d < bd) { bd = d; best = u; }
    }
    if (!best) return;
    if (this._busy(best)) best.jobs.push(rb.id); else this._assignSalvage(best, rb);
  }

  // ---- capitols: losing one moves the government to another; losing the
  // last lets the player surrender or fight on to the last unit.
  _capitolLost(e) {
    const p = this.players[e.owner];
    if (!p?.alive) return;
    const next = this.capitols(e.owner).filter((c) => c !== e)[0];
    if (next) {
      p.capitolId = next.id;
      p.home = { x: next.x, z: next.z };
      this._notify(e.owner, 'A capitol has fallen. The government moved to our other capitol', 'alert', 'capitol-moved', next);
      return;
    }
    p.capitolId = null;
    p.headless = true;
    this._notifyAll(`${p.nation.name}'s last capitol has fallen`, 'alert');
    if (p.local && !this.multiplayer) this.paused = true;
    if (p.local) this.dispatchEvent(new CustomEvent('last-capitol', { detail: { owner: p.index } }));
    this._checkFallen(p);
  }

  // The player chose to fight on after losing the last capitol.
  fightOn(index) {
    const p = this.players[index];
    if (!p?.alive || !p.headless) return { ok: false };
    p.fightOn = true;
    this._notify(index, 'Fighting on: the nation falls with its last unit. Build a new capitol to restore the government', 'warn', 'fight-on');
    return { ok: true };
  }

  // Without a capitol a nation lives on while it has units (or units in production).
  _checkFallen(p) {
    if (!p.alive || !p.headless) return;
    for (const e of this.entities.values()) {
      if (e.owner !== p.index) continue;
      if (e.kind === 'unit') return;
      if (e.queue?.some((q) => q.defId)) return;
    }
    this._eliminate(p.index, null, 'capitol');
  }

  // Salvo missiles still to fire, one every `interval` seconds.
  _updateSalvo(e, dt) {
    e.salvoT -= dt;
    if (e.salvoT > 0) return;
    const s = e.salvoQ.shift();
    const ab = this.abilityFor(e, s.ab);
    if (ab && !(e.kind === 'unit' && e.dived && ab.surfaced)) this._launchOne(e, ab, s);
    e.salvoT = ab?.interval || 0.2;
    if (!e.salvoQ.length) e.salvoQ = null;
  }

  // ---- university hack: answer a question about a rival correctly to cut
  // their power plants and blind their air defence for a minute.
  _startHack(p) {
    const rivals = this.players.filter((q) => q.alive && this.foes(q.index, p.index));
    if (!rivals.length) return { ok: false, reason: 'No rival left to hack' };
    const t = rivals[Math.floor(this.rng.next() * rivals.length)];
    const subjects = [
      ['airbases', (e) => e.defId === 'airbase'], ['power plants', (e) => e.defId === 'power_plant'], ['army bases', (e) => e.defId === 'army_base'],
      ['war factories', (e) => e.defId === 'factory'], ['radar stations', (e) => e.defId === 'radar'], ['SAM batteries', (e) => e.defId === 'sam_site'],
      ['tanks', (e) => e.defId === 'tank'], ['fighter jets', (e) => e.defId === 'fighter'], ['warships', (e) => e.kind === 'unit' && e.domain === 'sea'],
      ['aircraft', (e) => e.kind === 'unit' && e.domain === 'air'], ['builders', (e) => e.defId === 'builder'], ['soldier squads', (e) => e.defId === 'soldiers'],
      ['farms and waterworks', (e) => e.defId === 'farm_water'], ['mines', (e) => e.defId === 'mine'], ['houses', (e) => e.defId === 'house'],
    ];
    const [label, test] = subjects[Math.floor(this.rng.next() * subjects.length)];
    let answer = 0;
    for (const e of this.entities.values()) if (e.owner === t.index && !e.carrier && (e.kind === 'unit' || e.constructed) && test(e)) answer++;
    const opts = new Set([answer]);
    while (opts.size < 3) {
      const v = answer + Math.round((this.rng.next() - 0.5) * 6);
      if (v >= 0 && v !== answer) opts.add(v);
    }
    const options = [...opts].sort((a, b) => a - b);
    p.hack = { target: t.index, q: `How many ${label} does ${t.nation.name} have right now?`, options, answer, until: this.time + 30 };
    this._notify(p.index, `Hackers are in ${t.nation.name}'s network: answer the question`, 'info', 'hack');
    this.dispatchEvent(new CustomEvent('hack', { detail: { owner: p.index } }));
    return { ok: true, hack: true };
  }

  hackAnswer(index, choice) {
    const p = this.players[index];
    const h = p?.hack;
    if (!h) return { ok: false, reason: 'No hack in progress' };
    p.hack = null;
    const t = this.players[h.target];
    if (this.time > h.until) { this._notify(index, 'The hack timed out', 'warn', 'hack-fail'); return { ok: false, reason: 'Too late: the connection closed' }; }
    if (+choice !== h.answer || !t?.alive) {
      this._notify(index, `Wrong answer (it was ${h.answer}). The hack failed`, 'warn', 'hack-fail');
      if (t) this._notify(t.index, 'Cyber attack on our grid blocked', 'info', 'hack-blocked');
      return { ok: true, success: false, answer: h.answer };
    }
    t.hackedUntil = this.time + 60;
    this._notify(index, `Hack succeeded: ${t.nation.name}'s power plants are down and their air defence is blind for 1 minute`, 'good', 'hack-ok');
    this._notify(t.index, 'Cyber attack! Our power plants are down and air defence is blind for 1 minute', 'alert', 'hacked');
    for (const e of this.entities.values()) if (e.owner === t.index && e.kind === 'building' && e.constructed) this._economyTick(t, 0);
    return { ok: true, success: true };
  }

  isHacked(index) { return (this.players[index]?.hackedUntil || 0) > this.time; }

  // Sell (lots > 0) or buy (lots < 0) a resource on the world market.
  trade(index, resource, lots) {
    const p = this.players[index];
    const price = MARKET[resource];
    if (!price || !p.alive || !Number.isFinite(lots)) return { ok: false };
    const qty = Math.abs(lots) * TRADE_LOT;
    if (lots > 0) {
      if (p.stocks[resource] < qty) return { ok: false, reason: `Not enough ${resource} to sell` };
      p.stocks[resource] -= qty;
      p.stocks.treasury += qty * price.sell;
    } else {
      const cost = qty * price.buy;
      if (p.stocks.treasury < cost) return { ok: false, reason: 'Not enough money' };
      p.stocks.treasury -= cost;
      p.stocks[resource] += qty;
    }
    p.stats.trades = (p.stats.trades || 0) + 1;
    return { ok: true };
  }

  // The nation's super weapon: once in a match (supers.js).
  superWeapon(index, x, z, a = null) { return this.supers.fire(index, x, z, a); }
  superSteer(index, x, z) { return this.supers.steer(index, x, z); }

  surrender(index) {
    this._eliminate(index, null, 'surrendered');
    return { ok: true };
  }

  // ------------------------------------------------------- projectiles
  spawnProjectile({ kind, owner, from, to, targetId = null, targetProjId = null, dmg, splash = 0, nuclear = false, hbomb = false, atomic = false, sourceId = null, warheads = 0, spread = 0, heavy = false, id = null }) {
    const spec = PROJECTILES[kind];
    const p = this.players[owner];
    const obj = makeProjectileModel(atomic ? 'abomb' : hbomb ? 'hbomb' : nuclear ? 'nuclear' : kind === 'mirv' ? 'mirv' : kind, p.color);
    obj.position.copy(from);
    this.root.add(obj);
    const dist = from.distanceTo(to);
    const slow = kind === 'ballistic' || kind === 'mirv' ? 0.7 : 1;
    const pr = {
      id: id ?? nextId++, owner, kind, nuclear, hbomb, atomic, obj, alive: true, sourceId, warheads, spread, heavy,
      from: from.clone(), to: to.clone(), pos: from.clone(), prev: from.clone(),
      targetId, targetProjId, dmg, splash, speed: spec.speed * slow,
      t: 0, T: Math.max(0.25, dist / spec.speed / slow), arcH: dist * (spec.arc || 0),
      interceptable: spec.interceptable || null, interceptor: !!spec.interceptor, camera: !!spec.camera,
      seenBy: new Set([owner]), track: new Map([[owner, 2]]), vy: 0, born: this.time,
      jx: (Math.random() - 0.5) * 40, jz: (Math.random() - 0.5) * 40,
      name: atomic ? 'Atomic bomb' : hbomb ? 'Hydrogen bomb' : nuclear ? 'Nuclear missile' : { ballistic: 'Ballistic missile', mirv: 'MIRV missile', warhead: 'Warhead', cruise: 'Cruise missile', hpm: 'HPM hypersonic missile', sam: 'SAM', abm: 'ABM interceptor', torpedo: heavy ? 'Heavy torpedo' : 'Torpedo', bomb: 'Bomb', rocket: 'Rocket', missile: 'Missile', shell: 'Shell' }[kind],
    };
    if (id != null) nextId = Math.max(nextId, id + 1);
    const dir = LOFTED.has(kind) ? _dir.set(0, 1, 0) : _dir.copy(to).sub(from).normalize();
    if (kind === 'cruise') _dir.y = 0.25;
    if (kind === 'rocket' || kind === 'shell') { _dir.y += 4 * (spec.arc || 0); _dir.normalize(); }
    if (kind === 'bomb') { const s = this.entities.get(sourceId); if (s) _dir.set(Math.cos(s.heading), 0, Math.sin(s.heading)); }
    pointAlong(obj, dir);
    if (['missile', 'ballistic', 'mirv', 'cruise', 'sam', 'abm', 'rocket', 'warhead', 'hpm', 'torpedo'].includes(kind)) {
      pr.trail = this.effects.trail(obj, kind, nuclear);
    }
    const src = sourceId != null && kind !== 'warhead' ? this.entities.get(sourceId) : null;
    if (['ballistic', 'mirv', 'cruise', 'sam', 'abm', 'missile', 'rocket', 'hpm'].includes(kind)) {
      this.effects.launch(from, kind, nuclear, dir);
      if (LOFTED.has(kind) && from.y < 0.5 && this.world.height(from.x, from.z) < 0) this.effects.burstOut(from.x, from.z); // out of the sea
    }
    if (src) {
      // hatches open, rails go up, guns kick back
      if (kind === 'shell') src.recoil = 1;
      else if (LOFTED.has(kind) || kind === 'cruise') { src.launchT = 2.6; src.firedAt = this.time; }
    }
    if (kind === 'hpm') { pr.weave = (this.rng.next() - 0.5) * 2; pr.wfreq = 2.5 + this.rng.next() * 1.5; }
    if (kind === 'bomb') this.effects._fx('bomb', from.x, from.y, from.z, 1);
    if (kind === 'bomb' && nuclear) {
      const chute = makeParachute(p.color);
      chute.rotation.z = Math.PI / 2; // behind its tail
      chute.position.x = -4.6;
      chute.scale.multiplyScalar(1.25);
      obj.add(chute);
    }
    this.projectiles.push(pr);
    if (pr.interceptable) this._trackProjectile(pr);
    this.dispatchEvent(new CustomEvent('projectile', { detail: pr }));
    return pr;
  }

  _targetPos(pr) {
    if (pr.targetProjId) {
      const t = this.projectiles.find((q) => q.id === pr.targetProjId && q.alive);
      return t ? t.pos : null;
    }
    if (pr.targetId) {
      const t = this.entities.get(pr.targetId);
      if (!t || t.dead || t.carrier) return null;
      return new THREE.Vector3(t.x, (t.landed ? Math.max(0, this.world.height(t.x, t.z)) + 2 : t.y) + (t.kind === 'building' ? 2 : 1), t.z);
    }
    return null;
  }

  _updateProjectiles(dt) {
    const client = this.role === 'client';
    for (const pr of this.projectiles) {
      if (!pr.alive) continue;
      pr.prev.copy(pr.pos);
      const spec = PROJECTILES[pr.kind];
      if (spec.homing) {
        const tp = this._targetPos(pr);
        if (tp) pr.to.copy(tp);
        const d = pr.to.clone().sub(pr.pos);
        const step = pr.speed * dt;
        // aircraft drop flares at missiles closing in
        if (!client && !pr.flareChecked && pr.targetId && (pr.kind === 'missile' || pr.kind === 'sam') && d.length() < 34) this._flareCheck(pr);
        if (d.length() <= Math.max(1.5, step)) { pr.pos.copy(pr.to); this._impact(pr); continue; }
        pr.pos.add(d.normalize().multiplyScalar(step));
        if (spec.underwater) pr.pos.y = -0.6;
        pr.t += dt;
        if (pr.t > (pr.heavy ? 18 : 12)) { this._impact(pr); continue; }
      } else if (spec.cruise) {
        const d = new THREE.Vector3(pr.to.x - pr.pos.x, 0, pr.to.z - pr.pos.z);
        const len = d.length();
        const step = pr.speed * dt;
        if (len <= step) { pr.pos.copy(pr.to); this._impact(pr); continue; }
        pr.pos.add(d.normalize().multiplyScalar(step));
        const ground = Math.max(0, this.world.height(pr.pos.x, pr.pos.z));
        const cruiseAlt = len < 14 ? ground + 6 * (len / 14) : ground + 6;
        pr.pos.y += (cruiseAlt - pr.pos.y) * Math.min(1, dt * 4);
      } else if (spec.drop) {
        pr.vy = Math.max(pr.vy - 30 * dt, pr.nuclear ? -CHUTE : -400);
        const d = new THREE.Vector3(pr.to.x - pr.pos.x, 0, pr.to.z - pr.pos.z);
        if (pr.nuclear) {
          pr.t = Math.min(1, pr.t + dt / pr.T);
          pr.pos.addScaledVector(d, Math.min(1, (dt * CHUTE) / Math.max(1, pr.pos.y - pr.to.y)));
        } else if (d.length() > 0.5) pr.pos.add(d.normalize().multiplyScalar(Math.min(d.length(), pr.speed * 0.6 * dt)));
        pr.pos.y += pr.vy * dt;
        if (pr.pos.y <= Math.max(0, this.world.height(pr.pos.x, pr.pos.z))) { this._impact(pr); continue; }
      } else if (spec.hpm) {
        // boost, then a weaving glide, then a steep dive onto the target
        pr.t += dt / pr.T;
        const t = Math.min(1, pr.t);
        pr.pos.lerpVectors(pr.from, pr.to, climb(t));
        pr.pos.y += 4 * pr.arcH * t * (1 - t);
        const dx = pr.to.x - pr.from.x, dz = pr.to.z - pr.from.z, len = Math.hypot(dx, dz) || 1;
        const sway = Math.sin(t * Math.PI) * Math.min(16, len * 0.05) * Math.sin(t * Math.PI * pr.wfreq + pr.weave * 3);
        pr.pos.x += (-dz / len) * sway; pr.pos.z += (dx / len) * sway;
        if (pr.t >= 1) { pr.pos.copy(pr.to); this._impact(pr); continue; }
      } else {
        pr.t += dt / pr.T;
        const t = Math.min(1, pr.t);
        pr.pos.lerpVectors(pr.from, pr.to, LOFTED.has(pr.kind) ? climb(t) : t);
        pr.pos.y += 4 * pr.arcH * t * (1 - t);
        if (LOFTED.has(pr.kind)) this._burnOut(pr, t);
        if (pr.kind === 'mirv' && pr.t >= 0.74 && !client) { this._splitMirv(pr); continue; }
        if (pr.t >= 1) { this._impact(pr); continue; }
      }
      const dir = pr.pos.clone().sub(pr.prev);
      pr.obj.position.copy(pr.pos);
      if (dir.lengthSq() > 1e-6) {
        dir.normalize();
        pointAlong(pr.obj, dir);
      }
    }
    this.projectiles = this.projectiles.filter((p) => p.alive);
  }

  // The engine burns out after the climb; the missile coasts over the top.
  _burnOut(pr, t) {
    const k = clamp(1 - (t - 0.42) / 0.12, 0, 1);
    if (pr.trail) pr.trail.k = Math.max(0.22, k);
    for (const n of pr.obj.nodes) if (n.fx === 'plume') n.power = k * 1;
  }

  _flareCheck(pr) {
    pr.flareChecked = true;
    const t = this.entities.get(pr.targetId);
    if (!t || t.domain !== 'air' || t.flares <= 0) return;
    t.flares--;
    const at = new THREE.Vector3(t.x - Math.cos(t.heading) * 6, t.y - 3, t.z - Math.sin(t.heading) * 6);
    this.effects.flares(at.x, at.y, at.z);
    this._notify(t.owner, `${t.def.name} fired flares (${t.flares} left)`, 'info', `flares-${t.id}`, t, 2);
    if (this.rng.chance(0.75)) {
      pr.targetId = null;
      pr.to.copy(at);
      pr.decoyed = true;
    }
  }

  // ---- nuclear missiles: one ABM is not enough. The batteries in range wait
  // until three interceptors can leave together; the third one to arrive
  // destroys the missile. With fewer than three, they fire at the last moment
  // and the missile gets through.
  _nukeDefence() {
    for (const pr of this.projectiles) {
      if (!pr.alive || !pr.nuclear || !pr.interceptable) continue;
      for (const p of this.players) {
        if (!p.alive || !this.foes(p.index, pr.owner) || !((pr.track.get(p.index) || 0) >= 1) || this.isHacked(p.index)) continue;
        if (this.projectiles.some((q) => q.alive && q.targetProjId === pr.id && q.owner === p.index)) continue; // a volley is on its way
        const ready = [];
        for (const e of this.entities.values()) {
          if (e.owner !== p.index || e.dead || e.carrier || !e.weapons.length || (e.kind === 'building' && !e.constructed)) continue;
          for (const w of e.weapons) {
            if (w.kind !== 'abm' || w.cd > 0) continue;
            const d = Math.hypot(pr.pos.x - e.x, pr.pos.z - e.z);
            // high above the ground a nuclear missile can be met from further away
            const far = { ...w, range: w.range * NUKE_SHIELD.reach };
            if (d <= this.rangeOf(e, far)) ready.push({ e, w, far, d, n: w.multi || 1 });
          }
        }
        if (!ready.length) continue;
        ready.sort((a, b) => a.d - b.d);
        const total = ready.reduce((s, r) => s + r.n, 0), need = NUKE_SHIELD.abms;
        const left = (1 - pr.t) * pr.T; // seconds to impact
        if (total < need && (left > 1.8 || pr.lastTry?.has(p.index))) continue;
        let fired = 0;
        for (let round = 0; round < 4 && fired < need; round++) {
          for (const r of ready) {
            if (fired >= need || r.n <= round) continue;
            if (this._shoot(r.e, r.far, pr.id, null)) { fired++; r.w.cd = 1 / r.w.rof; }
          }
        }
        if (!fired) continue;
        if (fired >= need) this._notify(p.index, `${need} ABMs launched together at the nuclear missile`, 'info', `volley-${pr.id}`, null, 2, pr);
        else {
          (pr.lastTry ||= new Set()).add(p.index);
          this._notify(p.index, `Only ${fired} ABM${fired > 1 ? 's' : ''} in range: it takes ${need} launched together to stop a nuclear missile`, 'alert', `volley-${pr.id}`, null, 2, pr);
        }
      }
    }
  }

  // An ABM reached a nuclear missile. Hits count together only when their
  // interceptors were launched within NUKE_SHIELD.window seconds.
  _hitShield(nuke, abm) {
    const hits = (nuke.shield ||= []).filter((h) => h.owner === abm.owner && Math.abs(h.at - abm.born) <= NUKE_SHIELD.window);
    hits.push({ owner: abm.owner, at: abm.born });
    nuke.shield = [...nuke.shield.filter((h) => h.owner !== abm.owner), ...hits];
    const p = nuke.pos;
    if (hits.length < NUKE_SHIELD.abms) {
      this.effects.explosion(p.x, p.y, p.z, 3, '#ffd27a');
      this._notify(abm.owner, `ABM hit ${hits.length} of ${NUKE_SHIELD.abms} on the nuclear missile`, 'info', `shield-${nuke.id}`, null, 0, nuke);
      return;
    }
    this._removeProjectile(nuke);
    this.effects.explosion(p.x, p.y, p.z, 11, '#ffe2a6');
    this._notify(abm.owner, 'Nuclear missile destroyed by the third ABM', 'good', 'intercept');
    this._notify(nuke.owner, 'Our nuclear missile was shot down by three ABMs', 'warn', 'intercepted');
  }

  _splitMirv(pr) {
    this._removeProjectile(pr);
    this.effects.puff(pr.pos.x, pr.pos.y, pr.pos.z, 4);
    const n = pr.warheads || 6;
    for (let i = 0; i < n; i++) {
      const ang = (i / n) * Math.PI * 2 + 0.3;
      const r = i === 0 ? 0 : pr.spread * (0.55 + 0.45 * ((i % 2) ? 1 : 0.6));
      const tx = pr.to.x + Math.cos(ang) * r, tz = pr.to.z + Math.sin(ang) * r;
      const w = this.spawnProjectile({
        kind: 'warhead', owner: pr.owner, from: pr.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 3, 0, (Math.random() - 0.5) * 3)),
        to: new THREE.Vector3(tx, Math.max(0, this.world.height(tx, tz)), tz), dmg: pr.dmg, splash: pr.splash, sourceId: pr.sourceId,
      });
      for (const [k, v] of pr.track) w.track.set(k, v);
      for (const k of pr.seenBy) w.seenBy.add(k);
    }
    this.dispatchEvent(new CustomEvent('mirv-split', { detail: pr }));
  }

  _removeProjectile(pr) {
    pr.alive = false;
    this.root.remove(pr.obj);
    if (pr.trail) pr.trail.alive = false;
    if (pr.nuclear) this.evac.cancel(`n${pr.sourceId}`); // shot down: all clear (after a hit, the radiation sets a new zone)
    if (pr.blip) { this.root.remove(pr.blip); pr.blip = null; }
    this.dispatchEvent(new CustomEvent('projectile-end', { detail: pr }));
  }

  _impact(pr) {
    this._removeProjectile(pr);
    if (this.role === 'client') return; // the host decides what was hit
    const owner = this.players[pr.owner];
    if (pr.interceptor) {
      const tProj = pr.targetProjId ? this.projectiles.find((q) => q.id === pr.targetProjId && q.alive) : null;
      if (tProj?.nuclear) { this._hitShield(tProj, pr); return; }
      if (tProj) {
        const q = tProj.track.get(pr.owner) || 0;
        const chance = (pr.kind === 'abm' ? 0.6 : 0.75) * owner.profile.tech * (0.8 + owner.mods.accuracy * 0.25) * (q >= 2 ? 1 : 0.6);
        if (tProj.pos.distanceTo(pr.pos) < 10 && this.rng.chance(chance)) {
          this._removeProjectile(tProj);
          this.effects.explosion(tProj.pos.x, tProj.pos.y, tProj.pos.z, TRACKED.has(tProj.kind) ? 7 : 3, '#ffe2a6');
          this._notify(pr.owner, `${tProj.name} intercepted`, 'good', 'intercept');
          this._notify(tProj.owner, `Our ${tProj.name.toLowerCase()} was intercepted`, 'warn', 'intercepted');
        } else {
          this.effects.explosion(pr.pos.x, pr.pos.y, pr.pos.z, 1.5, '#ffd27a');
        }
        return;
      }
      const t = pr.targetId && this.entities.get(pr.targetId);
      if (t && !t.dead && this.foes(t.owner, pr.owner) && pr.pos.distanceTo(new THREE.Vector3(t.x, t.y, t.z)) < 8) this.damage(t, pr.dmg, pr.owner);
      this.effects.explosion(pr.pos.x, pr.pos.y, pr.pos.z, 2, '#ffd27a');
      return;
    }
    const p = pr.pos;
    if (pr.decoyed) { this.effects.explosion(p.x, Math.max(0.5, p.y), p.z, 2, '#ffd27a'); return; }
    if (pr.nuclear) {
      // A nuclear blast spares nobody: every unit, ship, aircraft and building
      // in the area is hit, our own included.
      // Only the bomber that dropped it is safe: it was high up and is well away.
      for (const t of [...this.entities.values()]) {
        if (t.dead || t.carrier || (t.id === pr.sourceId && t.domain === 'air')) continue;
        const d = Math.hypot(t.x - p.x, t.z - p.z);
        const reach = pr.splash + (t.radius || 2) * 0.6;
        if (d < reach) this.damage(t, pr.dmg * (1 - 0.55 * (d / reach)), pr.owner, true);
        else if (d < reach * 1.6) this.damage(t, pr.dmg * 0.08, pr.owner, true);
      }
      // the shockwave swats aircraft out of the sky well beyond the fireball
      for (const t of [...this.entities.values()]) {
        if (t.dead || t.carrier || t.domain !== 'air' || t.landed || t.id === pr.sourceId) continue;
        const d = Math.hypot(t.x - p.x, t.z - p.z);
        const reach = pr.splash * 2.8;
        if (d < pr.splash * 1.7) this.damage(t, t.maxHp * 2, pr.owner, true);
        else if (d < reach) this.damage(t, t.maxHp * 0.55 * (1 - d / reach) + 20, pr.owner, true);
      }
      if (pr.hbomb) this.effects.hbomb(p.x, Math.max(0, p.y), p.z, pr.splash);
      else this.effects.nuke(p.x, Math.max(0, p.y), p.z, pr.splash);
      this._heat(p.x, p.z, pr.hbomb ? 8000 : pr.atomic ? 6000 : 4000, pr.owner, null);
      const hot = pr.hbomb ? 20 : pr.atomic ? 15 : 10; // seconds of radiation
      this.radZones.push({ x: p.x, z: p.z, r: pr.splash * 1.3, until: this.time + hot, owner: pr.owner });
      this.evac.warn({ x: p.x, z: p.z, r: pr.splash * 1.3 + 8, air: 0, until: this.time + hot + 0.5, by: pr.owner, key: `n${pr.sourceId}` });
      this.tsunamis.hit(p.x, p.z, pr);
      return;
    }
    const heavy = TRACKED.has(pr.kind) || pr.kind === 'hpm';
    if (pr.splash) {
      for (const t of [...this.entities.values()]) {
        if (t.dead || t.carrier || !this.foes(t.owner, pr.owner)) continue;
        const d = Math.hypot(t.x - p.x, t.z - p.z);
        if (t.domain === 'air') {
          // heavy warheads rattle and damage low aircraft in the blast
          if (heavy && !t.landed && d < pr.splash * 1.5) this.damage(t, pr.dmg * 0.25 * (1 - d / (pr.splash * 1.5)), pr.owner);
          continue;
        }
        const reach = pr.splash + (t.radius || 2) * 0.6;
        if (d < reach) this.damage(t, pr.dmg * (1 - 0.6 * (d / reach)), pr.owner);
      }
    } else if (pr.targetId) {
      const t = this.entities.get(pr.targetId);
      if (t && !t.dead && this.foes(t.owner, pr.owner) && Math.hypot(t.x - p.x, t.z - p.z) < 4 + (t.radius || 2)) this.damage(t, pr.dmg, pr.owner);
    }
    this._mark(pr, clamp(1.5 + pr.dmg / 70, 1.5, 12.5));
    if (p.y < 6) this.tsunamis.hit(p.x, p.z, pr);
    if (heavy && pr.splash) this.effects.quake(p.x, p.z, clamp(pr.dmg / 1500, 0.15, 0.45), pr.splash * 2.5);
  }

  // What the hit does to the land and the sea, by the power of the weapon:
  // small arms scorch and splash, bombs and missiles dig craters, bite into the
  // shore, throw up columns of water and send waves over the sea.
  _mark(pr, size) {
    const p = pr.pos, w = this.world, h = w.height(p.x, p.z), hole = holeOf(pr.kind, pr.dmg);
    const low = p.y < Math.max(0, h) + 6;
    if (hole && low) strikeGround(this, p.x, p.z, hole.r, hole.p);
    if (h < 0 && p.y < 1.6) {
      if (size < 4) this.effects.splash(p.x, p.z, size);
      else this.effects.act('seablast', p.x, p.z, size, -h);
      if (p.y > 0.6) this.effects.explosion(p.x, p.y, p.z, size * 0.6); // it hit a ship, not only the water
      return;
    }
    this.effects.explosion(p.x, Math.max(0.5, p.y), p.z, size);
    if (!hole || !low || h < 0) return;
    this.effects.act('crater', p.x, p.z, hole.r);
    // at the water's edge the sea is hit as well
    for (let a = 0; a < 8; a++) {
      const x = p.x + Math.cos(a * 0.785) * hole.r * 1.3, z = p.z + Math.sin(a * 0.785) * hole.r * 1.3;
      if (w.isSea(x, z)) { this.effects.act('seablast', x, z, size * 0.6, -w.height(x, z)); break; }
    }
  }

  // Visual jolt for aircraft caught in a blast wave (gameplay damage is in _impact).
  _shockwave(x, z, r, strength) {
    for (const e of this.entities.values()) {
      if (e.domain !== 'air' || e.landed || e.carrier) continue;
      const d = Math.hypot(e.x - x, e.z - z);
      if (d < r) e.rattle = Math.max(e.rattle || 0, 0.6 + 2 * strength * (1 - d / r));
    }
  }

  // Radiation after a nuclear blast: units left in the zone keep taking damage for 10 s.
  _radiationTick() {
    this.radZones = this.radZones.filter((z) => z.until > this.time);
    for (const zn of this.radZones) {
      for (const t of [...this.entities.values()]) {
        if (t.dead || t.kind !== 'unit' || t.carrier || (t.domain === 'air' && !t.landed && t.y > 20)) continue;
        if (Math.hypot(t.x - zn.x, t.z - zn.z) < zn.r) this.damage(t, t.maxHp * 0.04 + 6, zn.owner, true);
      }
    }
  }

  // ------------------------------------------------------- combat
  damage(t, amount, by, nuclear = false) {
    if (t.dead) return;
    let dealt = amount * (1 - t.armor);
    if (t.kind === 'unit') dealt *= 1 - 0.1 * (this.players[t.owner]?.upgrades.armor || 0);
    t.hp -= dealt;
    t.lastHit = this.time;
    this._heat(t.x, t.z, dealt, by, t.owner);
    this.dip.hurt(t.owner, by, dealt);
    if (!nuclear || t.owner !== by) this._notify(t.owner, t.kind === 'building' ? `${t.def.name} under attack` : 'Our forces are under attack', 'warn', `attacked-${t.kind}`, t, 8);
    if (t.def.airbase && !t.scrambled && t.hp < t.maxHp * 0.2) { t.scrambled = true; this._scramble(t); }
    if (t.hp <= 0) { this.kill(t, by); return; }
    if (t.kind === 'building' && t.constructed) this._callRepair(t);
  }

  // The builder nearest to a damaged building heads over to repair it.
  _callRepair(t) {
    if (t.repairCall && this.time - t.repairCall < 6) return;
    t.repairCall = this.time;
    let best = null, bd = 320 * 320;
    for (const u of this.entities.values()) {
      if (!u.def.builder || u.owner !== t.owner || u.carrier || u.fled) continue;
      if (u.order?.buildingId === t.id || u.jobs.includes(t.id)) return;
      const d = dist2(u, t) * (this._busy(u) ? 2.5 : 1);
      if (d < bd) { bd = d; best = u; }
    }
    if (!best) return;
    if (this._busy(best)) best.jobs.push(t.id);
    else {
      this._assignJob(best, t.id, false);
      this._notify(t.owner, `Builder heading to repair the ${t.def.name.toLowerCase()}`, 'info', `repair-${t.id}`, t, 20);
    }
  }

  kill(e, by = null) {
    if (e.dead) return;
    const size = e.kind === 'building' ? 8 : e.domain === 'sea' ? 6 : 3.5;
    if (e.domain === 'sea' && e.kind === 'unit') this.effects.sink(e.x, e.z, size);
    else this.effects.explosion(e.x, e.y + 1, e.z, size);
    // what is left: a sinking hull, a falling aircraft, a burning wreck or ruin
    if (!e.carrier && !e.onDeck) {
      const air = e.domain === 'air' && !e.landed;
      const kind = e.kind === 'building' ? 'collapse' : e.domain === 'sea' ? 'sink' : air ? 'fall' : 'burn';
      const y = e.landed ? Math.max(0, this.world.height(e.x, e.z)) + 2 : e.y;
      this.effects.wreck(kind, e.x, y, e.z, e.heading, e.bank || 0, kind === 'collapse' ? e.radius : e.radius * 0.6, e.defId, e.owner, air ? e.speed : 0);
    }
    if (e.cargo) for (const id of e.cargo) { const c = this.entities.get(id); if (c) this.kill(c, by); }
    this._remove(e);
    if (by != null && this.players[by] && by !== e.owner) this.players[by].stats.kills++;
    const owner = this.players[e.owner];
    owner.stats.lost++;
    if (e.kind === 'unit') owner.stats.unitsLost = (owner.stats.unitsLost || 0) + 1;
    owner.weariness += e.kind === 'building' ? 4 : 1.5;
    if (e.def.homes && e.constructed) {
      owner.frustration = Math.min(100, owner.frustration + (e.def.housing >= 40 ? 30 : 10));
      this._notify(e.owner, `${e.def.name} destroyed: the people are frustrated. Morale and new units suffer`, 'alert', 'homes-lost', e, 10);
    }
    this.dispatchEvent(new CustomEvent('death', { detail: e }));
    if (e.defId === 'capitol' && e.constructed) this._capitolLost(e);
  }

  // A unit changes hands (alliance payments): same place and condition, new flag.
  transferUnit(e, to) {
    const from = e.owner, keep = { hp: e.hp / e.maxHp, fuel: e.fuel, flares: e.flares, landed: e.landed, dived: e.dived, stealth: e.stealth, y: e.y, cds: e.abilities.map((a) => [a.id, a.cd]) };
    this._remove(e);
    const u = this.spawnUnit(to, e.defId, e.x, e.z, { id: e.id, heading: e.heading, starting: true });
    Object.assign(u, { fuel: keep.fuel, flares: keep.flares, landed: keep.landed, dived: keep.dived, stealth: keep.stealth, y: keep.y });
    u.hp = Math.max(1, Math.round(u.maxHp * keep.hp));
    for (const [id, cd] of keep.cds) { const ab = this.abilityFor(u, id); if (ab) ab.cd = cd; }
    this._place(u);
    this.dispatchEvent(new CustomEvent('transferred', { detail: { unit: u, from } }));
    return u;
  }

  // Take an entity out of the world (no explosion, no statistics).
  _remove(e) {
    e.dead = true;
    this.root.remove(e.obj);
    this.entities.delete(e.id);
    this.pickables = this.pickables.filter((p) => p !== e.proxy);
    for (const p of this.players) p.known.delete(e.id);
    if (e.carrier) { const s = this.entities.get(e.carrier); if (s) s.cargo = s.cargo.filter((id) => id !== e.id); }
  }

  _eliminate(index, by, reason) {
    const p = this.players[index];
    if (!p.alive) return;
    p.alive = false;
    p.fallen = reason;
    p.headless = false;
    for (const e of [...this.entities.values()]) if (e.owner === index) this.kill(e, null);
    this.mines = this.mines.filter((mn) => mn.owner !== index);
    for (const rb of this.rubble.filter((r) => r.owner === index)) this.removeRubble(rb);
    const msg = reason === 'surrendered' ? `${p.nation.name} surrendered` : `${p.nation.name} has fallen`;
    this._notifyAll(msg, 'alert');
    this.dip.fallen(index);
    const alive = this.players.filter((q) => q.alive);
    const winners = this.dip.winners(alive);
    if (!alive.length || winners || (this.role === 'solo' && !this.local.alive)) {
      this.over = true;
      this.winners = winners || [];
      this.winner = this.winners[0] || null;
      this.fog.revealAll = true;
      this.dispatchEvent(new CustomEvent('end', { detail: { winner: this.winner, winners: this.winners, localWon: this.winners.includes(this.local), reason } }));
    } else if (index === this.local.index) {
      this.dispatchEvent(new CustomEvent('defeated', { detail: { reason } }));
    }
  }

  canHit(e, t) {
    return e.weapons.some((w) => w.targets.includes(targetLetter(t)));
  }

  isVisibleTo(p, t) {
    if (t.owner === p.index) return true;
    if (t.carrier) return false;
    if (this.dip.allied(t.owner, p.index)) return true;
    if (t.kind === 'building') return p.known.has(t.id);
    return p.detected.has(t.id);
  }

  _acquire(e) {
    const p = this.players[e.owner];
    e.targetProjId = null;
    // interceptor weapons: incoming missiles first
    // a hacked nation's air defence is blind: no missiles, no aircraft
    const blind = this.isHacked(e.owner);
    const icpt = e.weapons.filter((w) => w.targets.includes('m') || w.targets.includes('b'));
    for (const w of icpt) {
      const range = this.rangeOf(e, w);
      const cand = [];
      if (!blind) {
        for (const pr of this.projectiles) {
          if (!pr.alive || !this.foes(pr.owner, e.owner) || !pr.interceptable || !w.targets.includes(pr.interceptable) || !(pr.track.get(e.owner) >= 1)) continue;
          if (pr.nuclear) continue; // only a volley of three ABMs stops these (see _nukeDefence)
          if (!w.ciws && this.projectiles.some((q) => q.alive && q.targetProjId === pr.id && q.owner === e.owner)) continue; // already engaged
          const d = (pr.pos.x - e.x) ** 2 + (pr.pos.z - e.z) ** 2 + (pr.pos.y - e.y) ** 2 * 0.3;
          if (d < range * range) cand.push({ pr, d });
        }
      }
      cand.sort((a, b) => a.d - b.d);
      w.pid = cand[0]?.pr.id ?? null;
      // multi-target launchers (carrier SAM and ABM) engage several at once
      w.pids = w.multi ? cand.slice(0, w.multi).map((c) => c.pr.id) : null;
      if (w.pid) e.targetProjId = w.pid;
    }
    // ordered target
    let ordered = null;
    if (e.order?.type === 'attack') {
      const t = this.entities.get(e.order.targetId);
      if (!t || t.dead) { e.order = null; }
      else if (!this.foes(e.owner, t.owner)) e.order = null;
      else if (this.isVisibleTo(p, t)) { ordered = t; e.order.lx = t.x; e.order.lz = t.z; }
    }
    const idle = (!e.order || e.order.type === 'amove' || e.order.type === 'patrol') && e.kind === 'unit';
    const reach = idle ? Math.max(this.maxRange(e), e.vision * 1.2) : this.maxRange(e) * 1.05;
    let best = null, bd = reach * reach;
    const perWeapon = e.weapons.map(() => ({ t: null, d: Infinity }));
    const multiList = e.weapons.map((w) => (w.multi ? [] : null));
    for (const t of this.entities.values()) {
      if (t.dead || t.carrier || !this.foes(t.owner, e.owner) || !this.isVisibleTo(p, t)) continue;
      const letter = targetLetter(t);
      if (blind && letter === 'a') continue;
      let d = dist2(e, t);
      if (t.kind === 'building') d *= 1.4; // prefer units
      let any = false;
      e.weapons.forEach((w, i) => {
        if (!w.targets.includes(letter)) return;
        any = true;
        const r = this.rangeOf(e, w) + (t.radius || 0) * 0.5;
        if (d < r * r * 1.4) {
          if (d < perWeapon[i].d) perWeapon[i] = { t, d };
          multiList[i]?.push({ t, d });
        }
      });
      if (any && d < bd) { bd = d; best = t; }
    }
    e.weapons.forEach((w, i) => {
      w.tid = ordered && w.targets.includes(targetLetter(ordered)) ? ordered.id : perWeapon[i].t?.id ?? null;
      if (w.multi) w.tids = multiList[i].sort((a, b) => a.d - b.d).slice(0, w.multi).map((x) => x.t.id);
    });
    e.targetId = ordered ? ordered.id : best ? best.id : null;
  }

  _fireAll(e, dt) {
    for (const w of e.weapons) this._fire(e, w, dt);
  }

  _fire(e, w, dt) {
    w.cd -= dt;
    if (w.cd > 0) return;
    if (e.dived && w.kind !== 'torpedo') return;
    if (w.multi && ((w.pids?.length || 0) + (w.tids?.length || 0)) > 1) {
      // several targets at once: missiles first, then aircraft, up to `multi`
      const list = [...(w.pids || []).map((pid) => ({ pid })), ...(w.tids || []).map((tid) => ({ tid }))].slice(0, w.multi);
      let fired = 0;
      for (const t of list) if (this._shoot(e, w, t.pid || null, t.tid || null)) fired++;
      if (fired) w.cd = 1 / w.rof;
      return;
    }
    if (this._shoot(e, w, w.pid, w.tid)) w.cd = Math.max(w.cd, 1 / w.rof);
  }

  // One shot (or salvo) of a weapon at a missile or an entity. True if fired.
  _shoot(e, w, pid, tid) {
    const p = this.players[e.owner];
    let tp = null, tEnt = null, tProj = null;
    if (pid) {
      tProj = this.projectiles.find((q) => q.id === pid && q.alive);
      if (tProj) tp = tProj.pos;
    }
    if (!tp && tid) {
      tEnt = this.entities.get(tid);
      if (tEnt && !tEnt.dead && !tEnt.carrier) tp = new THREE.Vector3(tEnt.x, (tEnt.landed ? Math.max(0, this.world.height(tEnt.x, tEnt.z)) + 2 : tEnt.y) + 1, tEnt.z);
      else tEnt = null;
    }
    if (!tp) return false;
    const range = this.rangeOf(e, w);
    const horiz = Math.hypot(tp.x - e.x, tp.z - e.z);
    if (horiz > range + (tEnt?.radius || 0) * 0.5 || (w.minRange && horiz < w.minRange)) return false;
    e.aim = tp;
    if (!this.canAfford(p, w.shotCost)) {
      w.cd = 1.5;
      this._notify(e.owner, 'Treasury empty: weapons are holding fire', 'warn', 'ammo', null, 12);
      return false;
    }
    this.pay(p, w.shotCost);
    const spec = PROJECTILES[w.kind];
    // the barrel, rail or tube whose turn it is
    const from = () => muzzlePoint(e, w.ciws ? 'ciws' : w.kind) || new THREE.Vector3(e.x, e.y + (e.domain === 'air' ? 0 : e.domain === 'sea' ? 2.5 : 1.8), e.z);
    const muzzle = from();
    const dmg = this.dmgOf(e, w);
    if (spec.hitscan) {
      const vsAir = tEnt && tEnt.domain === 'air';
      const acc = p.mods.accuracy * (1 + 0.05 * p.upgrades.guidance);
      const chance = acc * (vsAir ? (w.kind === 'flak' ? 0.8 : 0.45) : 0.95);
      const hitPoint = tp.clone();
      if (this.rng.chance(chance)) {
        if (tEnt) this.damage(tEnt, dmg, e.owner);
        else if (tProj && this.rng.chance(w.ciws ? 0.22 : 0.35)) {
          this._removeProjectile(tProj);
          this.effects.explosion(tProj.pos.x, tProj.pos.y, tProj.pos.z, 2.5);
          if (w.ciws) this._notify(e.owner, `${e.def.name} shot down a ${tProj.name.toLowerCase()}`, 'good', 'ciws');
        }
      } else hitPoint.add(new THREE.Vector3((Math.random() - 0.5) * 6, Math.random() * 2, (Math.random() - 0.5) * 6));
      e.recoil = 0.45;
      this.effects.tracer(muzzle, hitPoint, w.kind === 'flak' ? '#ffc078' : '#ffe08a', w.ciws ? 'ciws' : w.kind);
      return true;
    }
    if (w.stick) {
      // a stick of bombs in a row along the flight path, centred on the target
      const dx = Math.cos(e.heading), dz = Math.sin(e.heading);
      e.stick = { left: w.stick, t: 0, dmg, splash: w.splash || 0, pts: [] };
      for (let k = 0; k < w.stick; k++) e.stick.pts.push({ x: tp.x + dx * (k - (w.stick - 1) / 2) * 7, z: tp.z + dz * (k - (w.stick - 1) / 2) * 7 });
      return true;
    }
    const salvo = w.salvo || 1;
    for (let i = 0; i < salvo; i++) {
      const to = tp.clone();
      if (salvo > 1 && w.kind === 'rocket') to.add(new THREE.Vector3((Math.random() - 0.5) * 8, 0, (Math.random() - 0.5) * 8));
      if (w.kind === 'bomb') muzzle.y = e.y - 1;
      this.spawnProjectile({
        kind: w.kind, owner: e.owner, from: i ? from() : muzzle.clone(), to,
        targetId: tEnt ? tEnt.id : null, targetProjId: tProj ? tProj.id : null,
        dmg, splash: w.splash || 0, sourceId: e.id,
      });
    }
    if (w.kind === 'shell') {
      const d = _dir.copy(tp).sub(muzzle).normalize();
      this.effects.muzzle(muzzle, e.domain === 'sea' ? 1.25 : 1, 'shell', d.x, d.y + 0.2, d.z);
    }
    return true;
  }

  _updateStick(e, dt) {
    const s = e.stick;
    s.t -= dt;
    if (s.t > 0) return;
    s.t = 0.15;
    const pt = s.pts[s.pts.length - s.left];
    s.left--;
    this.spawnProjectile({
      kind: 'bomb', owner: e.owner, from: new THREE.Vector3(e.x, e.y - 1, e.z),
      to: new THREE.Vector3(pt.x, Math.max(0, this.world.height(pt.x, pt.z)), pt.z), dmg: s.dmg, splash: s.splash, sourceId: e.id,
    });
    if (s.left <= 0) e.stick = null;
  }

  // ------------------------------------------------------- per-frame
  update(dt) {
    dt = Math.min(dt, 0.1);
    if (this.role === 'client') { this._clientUpdate(dt); this.effects.update(dt); return; }
    if (this.over || this.paused || this.held) { this._updateVisuals(dt); this.effects.update(dt); return; }
    this.time += dt;
    this.weather.update(dt);
    this.tsunamis.update(dt);
    this.supers.update(dt);
    this.evac.update(dt);
    this._sensorTimer -= dt;
    if (this._sensorTimer <= 0) { this._sensorTimer = 0.25; this._updateSensors(); }
    this._econTimer += dt;
    while (this._econTimer >= 1) {
      this._econTimer -= 1;
      for (const p of this.players) if (p.alive) this._economyTick(p, 1);
      if (this.radZones.length) this._radiationTick();
      this.weather.tick();
      this.dip.update();
      for (const p of this.players) if (p.hack && this.time > p.hack.until) { p.hack = null; this._notify(p.index, 'The hack timed out', 'warn', 'hack-fail'); }
    }
    this.helm.begin();
    for (const e of [...this.entities.values()]) {
      if (e.dead) continue;
      if (e.kind === 'building') this._updateBuilding(e, dt);
      else this._updateUnit(e, dt);
    }
    this._sepTimer -= dt;
    if (this._sepTimer <= 0) { this._sepTimer = 0.1; this._separate(); this.helm.apart(0.1); this._updateMines(); }
    this.swell.update();
    this.swell.carry(dt);
    this._updateProjectiles(dt);
    this._updateHotspots(dt);
    this._updateVisuals(dt);
    this.effects.update(dt); // last, so trails start at this frame's positions
  }

  // Rivals client: positions come from the host; only visuals run here.
  _clientUpdate(dt) {
    this.net?.update(dt);
    if (!this.over && !this.held) { this.time += dt; this.weather.update(dt); this.tsunamis.update(dt); this.supers.update(dt); this.swell.update(); }
    this._sensorTimer -= dt;
    if (this._sensorTimer <= 0) { this._sensorTimer = 0.25; this._updateSensors(); }
    for (const e of this.entities.values()) if (e.drop) this._dropVisual(e, dt);
    this._updateProjectiles(dt);
    this._updateHotspots(dt);
    this._updateVisuals(dt);
  }

  _tickAbilities(e, dt) {
    for (const a of e.abilities) if (a.cd > 0) a.cd = Math.max(0, a.cd - dt);
    if (e.salvoQ?.length) this._updateSalvo(e, dt);
  }

  _updateBuilding(e, dt) {
    if (!e.constructed || e.stun > this.time) return;
    if (e.scrambled && e.hp > e.maxHp * 0.4) e.scrambled = false;
    const p = this.players[e.owner];
    this._tickAbilities(e, dt);
    if (e.queue.length) this._produce(e, dt, p);
    if (e.weapons.length) {
      e.retarget -= dt;
      if (e.retarget <= 0) { e.retarget = 0.3; this._acquire(e); }
      this._fireAll(e, dt);
    }
    if (e.defId === 'hospital' && p.upgrades.medicine) this._hospitalCare(e, dt, p);
    if (e.defId === 'gas_rig') e.gas = Math.min(GAS.rigCap, (e.gas || 0) + GAS.rigRate * dt);
  }

  _hospitalCare(e, dt, p) {
    const r2 = 45 * 45, rate = 4 * p.upgrades.medicine * p.mods.heal;
    for (const t of this.entities.values()) {
      if (t.owner !== e.owner || t.kind !== 'unit' || t.domain !== 'ground' || t.hp >= t.maxHp) continue;
      if (dist2(e, t) < r2) t.hp = Math.min(t.maxHp, t.hp + rate * dt);
    }
  }

  _produce(e, dt, p) {
    const q = e.queue[0];
    q.t += dt * (q.research ? 0.6 + 0.4 * p.mods.build : p.mods.build * (p.mods.produce ?? 1));
    if (q.t < q.total) return;
    e.queue.shift();
    if (q.research) {
      p.upgrades[q.research] = Math.min(RESEARCH[q.research].max, p.upgrades[q.research] + 1);
      this._notify(e.owner, `Research complete: ${RESEARCH[q.research].name} level ${p.upgrades[q.research]}`, 'good', `res-${q.research}`, e, 1);
      this.dispatchEvent(new CustomEvent('researched', { detail: { owner: e.owner, id: q.research } }));
      return;
    }
    const def = UNITS[q.defId];
    let pos;
    if (def.domain === 'sea') { const c = this.world.coastNear(e.x, e.z); pos = c && this.helm.berth(c.x, c.z, (def.size || 1) * 7.5); }
    else if (def.domain === 'air') pos = { x: e.x, z: e.z };
    else pos = this.world.nearestPassable(e.x + Math.cos(e.heading) * (e.radius + 4), e.z + Math.sin(e.heading) * (e.radius + 4), 'ground');
    if (!pos) return;
    const u = this.spawnUnit(e.owner, q.defId, pos.x, pos.z, { heading: e.heading });
    if (e.kind === 'unit' && e.def.airCap && def.domain === 'air') u.homeId = e.id;
    if (e.rally) this.orderMove([u.id], e.rally.x, e.rally.z);
    this.dispatchEvent(new CustomEvent('produced', { detail: u }));
    this._notify(e.owner, `${def.name} ready`, 'good', 'ready', u, 5);
  }

  _updateUnit(e, dt) {
    if (e.carrier) return;
    if (e.stun > this.time && (e.domain !== 'air' || e.landed)) { e.moving = false; return; } // frozen, or its electronics are dead
    const p = this.players[e.owner];
    if (e.drop) { this._updateDrop(e, dt); return; }
    this._tickAbilities(e, dt);
    if (e.queue && e.queue.length) this._produce(e, dt, p);
    if (e.def.builder || e.def.seaBuilder) this._updateBuilder(e, dt, p);
    if (e.def.hauler) this._haul(e, dt, p);
    if (e.def.sweeper) this._sweep(e, dt, p);
    if (e.relay?.length && !e.order && !e.layQ?.length) { e.layQ = e.relay.splice(0, e.relay.length); e.order = { type: 'mines', n: e.layQ.length, relay: true }; e.path = null; e.layTo = null; }
    if (e.domain === 'air' && !this._updateFuel(e, dt, p)) return;
    if (e.def.heal) this._heal(e, dt, p);
    if (e.def.refuel) this._refuelOthers(e, dt, p);
    if (p.upgrades.medicine && e.hp < e.maxHp && this.time - (e.lastHit || -99) > 6) e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.004 * p.upgrades.medicine * dt);
    if (e.def.kamikaze && !e.kamikaze && e.hp < e.maxHp * e.def.kamikaze.below) this._startKamikaze(e);
    if (e.stick) this._updateStick(e, dt);
    if (e.weapons.length && e.order?.type !== 'kamikaze') {
      e.retarget -= dt;
      if (e.retarget <= 0) { e.retarget = 0.35; this._acquire(e); }
    }
    this._move(e, dt, p);
    if (e.dead) return;
    if (e.weapons.length && e.order?.type !== 'kamikaze' && !e.landed) this._fireAll(e, dt);
  }

  _updateBuilder(e, dt, p) {
    const o = e.order;
    if (o?.type === 'salvage') { this._salvage(e, dt, p, o); return; }
    if (!o || (o.type !== 'build' && o.type !== 'repair')) { e.working = false; return; }
    const b = this.entities.get(o.buildingId);
    if (!b || b.dead) { this._nextJob(e); return; }
    const d = Math.hypot(b.x - e.x, b.z - e.z);
    if (d > this._reach(e, b)) { e.working = false; return; } // _move walks there
    e.path = null;
    e.working = true;
    if (o.type === 'build') {
      if (b.constructed) { this._nextJob(e); return; }
      b.progress = Math.min(1, b.progress + (dt / b.def.build) * p.mods.build);
      b.hp = Math.max(b.hp, b.maxHp * (0.2 + 0.8 * b.progress));
      if (b.progress >= 1) { this.completeBuilding(b); this._nextJob(e); }
    } else {
      if (b.hp >= b.maxHp || p.stocks.treasury < 1) { this._nextJob(e); return; }
      b.hp = Math.min(b.maxHp, b.hp + 30 * dt * p.mods.build * (1 + 0.4 * p.upgrades.repair));
      p.stocks.treasury -= 1.2 * dt;
    }
  }

  completeBuilding(b) {
    const p = this.players[b.owner];
    b.progress = 1;
    b.constructed = true;
    b.hp = b.maxHp;
    this._rising(b);
    this.dispatchEvent(new CustomEvent('constructed', { detail: b }));
    this._notify(b.owner, `${b.def.name} complete`, 'good', `built-${b.defId}`, b, 1);
    if (b.defId === 'capitol' && p.headless) {
      // a new seat of government: the nation is whole again
      p.headless = false; p.fightOn = false; p.capitolId = b.id; p.home = { x: b.x, z: b.z };
      this._notify(b.owner, 'New capitol complete: the government is restored', 'good', 'capitol-restored', b);
    }
  }

  // Clearing rubble: when the work is done, 70% of the building's cost comes back.
  _salvage(e, dt, p, o) {
    const rb = this.rubbleById(o.rubbleId);
    if (!rb) { this._nextJob(e); return; }
    if (Math.hypot(rb.x - e.x, rb.z - e.z) > rb.r + 5) { e.working = false; return; }
    e.path = null;
    e.working = true;
    rb.progress += (dt / rb.work) * p.mods.build;
    if (rb.progress < 1) return;
    for (const [k, v] of Object.entries(rb.value)) p.stocks[k] = (p.stocks[k] || 0) + v;
    this.removeRubble(rb);
    this.effects.puff(rb.x, Math.max(0, this.world.height(rb.x, rb.z)) + 1, rb.z, rb.r * 0.6);
    this._notify(e.owner, `Rubble cleared: ${Object.entries(rb.value).map(([k, v]) => (k === 'treasury' ? `$${Math.round(v)}` : `${Math.round(v)} ${STOCK_NAMES[k].toLowerCase()}`)).join(', ')} recovered`, 'good', 'salvaged', e, 1);
    this._nextJob(e);
  }

  _updateFuel(e, dt, p) {
    if (e.landed) {
      const base = this.entities.get(e.order?.baseId) || this._nearestAirbase(e);
      if (!base || base.dead) { this._takeOff(e); e.order = null; return true; }
      e.x = base.x; e.z = base.z;
      {
        // out of oil: the last reserves still fill the tanks, five times slower
        const dry = p.stocks.oil <= 0, fast = (1 + 0.35 * p.upgrades.repair) * (dry ? 0.2 : 1);
        e.fuel = Math.min(e.maxFuel, e.fuel + (e.maxFuel / 6) * dt * fast);
        if (!dry) p.stocks.oil -= 0.6 * dt;
        e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.05 * dt * fast);
      }
      if (e.fuel >= e.maxFuel) {
        e.flares = e.maxFlares;
        if (!e.order?.stay) { this._takeOff(e); e.order = e.resume || null; e.resume = null; }
      }
      return true;
    }
    e.fuel -= dt * this.weather.mult('fuel', p);
    if (e.fuel <= 0) {
      this._notify(e.owner, `${e.def.name} ran out of fuel and crashed`, 'warn', 'crash');
      this.kill(e, null);
      return false;
    }
    if (e.fuel < e.maxFuel * 0.22 && e.order?.type !== 'rtb' && e.order?.type !== 'kamikaze') {
      const base = this._nearestAirbase(e);
      if (base) {
        // a patrol or attack run picks up again once refuelled
        if (e.order && ['patrol', 'amove', 'move', 'attack', 'hbomb'].includes(e.order.type)) e.resume = { ...e.order };
        e.order = { type: 'rtb', baseId: base.id };
        this._notify(e.owner, `${e.def.name} low on fuel, returning to base`, 'info', 'rtb', e, 6);
      }
    }
    return true;
  }

  _nearestAirbase(e, except = null) {
    let best = null, bd = Infinity;
    for (const b of this.entities.values()) {
      if (b.owner !== e.owner || !b.def.airbase || b.carrier || b.id === except || (b.kind === 'building' && !b.constructed)) continue;
      if (b.hp < b.maxHp * 0.2) continue; // too damaged to land on
      if (b.kind === 'unit' && e.defId !== 'fighter' && e.defId !== 'helicopter' && e.defId !== 'drone') continue;
      if (b.kind === 'unit' && b.def.airCap && e.homeId !== b.id && this.airOnBoard(b) >= b.def.airCap) continue;
      const d = dist2(e, b);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  // Medics and supply ships repair everything damaged around them, on their
  // own. With nothing to do, they go to damaged units farther off as well.
  _heal(e, dt, p) {
    const h = e.def.heal, boost = 1 + 0.3 * p.upgrades.medicine;
    let any = 0;
    e.mendT = (e.mendT ?? Math.random()) - dt;
    if (e.order && e.order.type !== 'tend') e.post = null; // it has work to do
    const show = e.mendT <= 0;
    if (show) e.mendT = 0.9;
    for (const t of this.entities.values()) {
      if (t.owner !== e.owner || t === e || t.kind !== 'unit' || t.domain !== h.domains || t.hp >= t.maxHp || t.carrier) continue;
      if (dist2(e, t) > h.radius * h.radius) continue;
      t.hp = Math.min(t.maxHp, t.hp + h.rate * dt * p.mods.heal * boost);
      any++;
      if (show && any <= 5) this.effects.act('mend', t.x, t.y, t.z, t.radius);
    }
    if (any) { p.stocks.treasury -= 0.4 * dt; return; }
    e.tendT = (e.tendT ?? Math.random() * 1.5) - dt;
    if (e.tendT > 0 || e.order) return;
    e.tendT = 1.5;
    e.post ||= { x: e.x, z: e.z }; // where the player left it: it comes back here
    const t = this._patient(e, h);
    if (t) { e.order = { type: 'tend', targetId: t.id, x: t.x, z: t.z }; e.path = null; e.chase = null; e.repath = 0; }
    else if (Math.hypot(e.x - e.post.x, e.z - e.post.z) > 12) { const q = e.post; e.order = { type: 'tend', x: q.x, z: q.z }; if (!this._routeTo(e, q.x, q.z)) { e.order = null; e.post = null; } }
  }

  // The damaged unit an idle medic should go to: near its post, badly hurt
  // first, and not under the guns of an enemy we can see.
  _patient(e, h) {
    const far = h.radius * 2.6, p = this.players[e.owner];
    let best = null, top = 0;
    for (const t of this.entities.values()) {
      if (t.owner !== e.owner || t === e || t.kind !== 'unit' || t.domain !== h.domains || t.carrier || t.drop || t.hp > t.maxHp * 0.92) continue;
      const d = Math.hypot(t.x - e.post.x, t.z - e.post.z);
      if (d > far) continue;
      const v = (1 - t.hp / t.maxHp) * (1.3 - d / far);
      if (v <= top) continue;
      let hot = false;
      for (const q of this.entities.values()) if (q.weapons.length && this.foes(q.owner, e.owner) && this.isVisibleTo(p, q) && dist2(q, t) < (this.maxRange(q) + 6) ** 2 && q.weapons.some((w) => w.targets.includes(targetLetter(e)))) { hot = true; break; }
      if (!hot) { best = t; top = v; }
    }
    return best;
  }

  _refuelOthers(e, dt, p) {
    for (const t of this.entities.values()) {
      if (t.owner !== e.owner || t === e || t.domain !== 'air' || t.fuel >= t.maxFuel) continue;
      if (dist2(e, t) > e.def.refuel.radius ** 2) continue;
      t.fuel = Math.min(t.maxFuel, t.fuel + e.def.refuel.rate * dt);
      if (t.fuel >= t.maxFuel) t.flares = t.maxFlares;
      if (t.order?.type === 'rtb' && !t.order.stay && !t.order.dash && t.fuel > t.maxFuel * 0.5) { t.order = t.resume || null; t.resume = null; }
    }
    e.fuel = Math.max(1, e.fuel - dt * 0.2);
  }

  // ---- paratroopers
  _startDrop(e, fromY) {
    e.drop = { vy: -7 };
    e.y = fromY;
    const chute = makeParachute(this.players[e.owner].color);
    chute.position.y = 4.8;
    e.obj.add(chute);
    e.chute = chute;
  }

  _updateDrop(e, dt) {
    this._dropVisual(e, dt);
    const g = this.world.height(e.x, e.z);
    if (e.y <= g + 0.05) this._land(e);
  }

  _dropVisual(e, dt) {
    const g = this.world.height(e.x, e.z);
    e.y = Math.max(g, e.y + e.drop.vy * dt);
    e.heading += dt * 0.3;
    if (e.chute) e.chute.rotation.z = Math.sin(this.time * 2 + e.id) * 0.12;
  }

  _land(e) {
    e.drop = null;
    e.y = this.world.height(e.x, e.z);
    if (e.chute) { e.obj.remove(e.chute); e.chute = null; }
    if (!this.world.isLand(e.x, e.z)) {
      this._notify(e.owner, 'A paratrooper squad landed in the sea', 'warn', 'para-sea');
      this.kill(e, null);
    }
  }

  // ---- drones: when badly hit they dive into the nearest enemy
  _startKamikaze(e) {
    const p = this.players[e.owner];
    let best = null, bd = 170 * 170;
    const boat = e.domain === 'sea';
    for (const t of this.entities.values()) {
      if (!this.foes(t.owner, e.owner) || t.dead || t.carrier || t.domain === 'air' || !this.isVisibleTo(p, t)) continue;
      if (boat && t.domain !== 'sea') continue; // drone boats ram ships
      const d = dist2(e, t);
      if (d < bd) { bd = d; best = t; }
    }
    if (!best) return;
    e.kamikaze = true;
    e.order = { type: 'kamikaze', targetId: best.id, x: best.x, z: best.z };
    this._notify(e.owner, boat ? `Damaged drone boat ramming the enemy ${best.def.name.toLowerCase()}` : `Damaged drone diving into the enemy ${best.def.name.toLowerCase()}`, 'info', 'kamikaze', e, 4);
  }

  _kamikazeHit(e) {
    const k = e.def.kamikaze;
    for (const t of [...this.entities.values()]) {
      if (t.dead || !this.foes(t.owner, e.owner) || t.domain === 'air' || t.carrier) continue;
      const d = Math.hypot(t.x - e.x, t.z - e.z);
      const reach = k.splash + (t.radius || 2) * 0.6;
      if (d < reach) this.damage(t, k.dmg * e.dmgMult * (1 - 0.5 * (d / reach)), e.owner);
    }
    this.effects.explosion(e.x, Math.max(0.5, this.world.height(e.x, e.z)) + 1, e.z, 6);
    this.kill(e, null);
  }

  // ---- movement
  _move(e, dt, p) {
    const o = e.order;
    let dest = null;
    const target = e.targetId ? this.entities.get(e.targetId) : null;
    const air = e.domain === 'air';
    const weaponRange = this.maxRange(e);
    switch (o?.type) {
      case 'move':
      case 'amove':
      case 'patrol': {
        // fight what we meet when attack-moving or patrolling
        if (o.type !== 'move' && target && e.weapons.length) {
          const d = Math.hypot(target.x - e.x, target.z - e.z);
          const range = weaponRange * 0.9 + (target.radius || 0) * 0.5;
          if (air && !e.def.hover) { dest = { x: target.x, z: target.z }; break; }
          if (d <= range) { dest = null; e.detour = true; break; }
          if (d < e.vision * 1.3) { dest = this._chase(e, target, dt); e.detour = true; break; }
        }
        if (e.detour && !air) { e.detour = false; e.path = null; }
        if (air) { dest = { x: o.x, z: o.z }; break; }
        if (!e.path && !this._routeTo(e, o.x, o.z)) {
          // a patrol whose end can't be reached turns round instead of stopping
          if (o.type !== 'patrol' || (o.turns = (o.turns || 0) + 1) > 3) { e.order = null; break; }
          this._arrived(e);
          break;
        }
        if (e.path.length) dest = e.path[0];
        else this._arrived(e);
        break;
      }
      case 'attack': {
        const t = this.entities.get(o.targetId);
        if (!t || t.dead) { e.order = null; break; }
        const visible = this.isVisibleTo(p, t);
        const tx = visible ? t.x : o.lx, tz = visible ? t.z : o.lz;
        if (air && !e.def.hover) { dest = { x: tx, z: tz }; break; }
        const range = weaponRange * 0.85 + (t.radius || 0) * 0.5;
        const d = Math.hypot(tx - e.x, tz - e.z);
        if (visible && d <= range) break;
        if (!visible && d < 8) { e.order = null; this._notify(e.owner, 'Lost sight of the target', 'info', 'lost-target', e, 6); break; }
        dest = this._chase(e, { x: tx, z: tz }, dt);
        break;
      }
      case 'strike': {
        dest = this._strikeMove(e, o, p, dt);
        break;
      }
      case 'evac': {
        // out of a blast zone (evac.js), then wait there
        if (o.wait) break;
        if (air) { dest = { x: o.x, z: o.z }; if (Math.hypot(o.x - e.x, o.z - e.z) < 16) { o.wait = true; dest = null; } break; }
        if (!e.path && !this._routeTo(e, o.x, o.z)) { o.wait = true; break; }
        if (e.path.length) dest = e.path[0]; else o.wait = true;
        break;
      }
      case 'tend': {
        // a medic or supply ship on its way to a damaged unit, or back to its post
        if (!o.targetId) { if (e.path?.length) dest = e.path[0]; else this._arrived(e); break; }
        const t = this.entities.get(o.targetId);
        if (!t || t.dead || t.carrier || t.hp >= t.maxHp) { e.order = null; e.chase = null; break; }
        o.x = t.x; o.z = t.z;
        if (Math.hypot(t.x - e.x, t.z - e.z) > e.def.heal.radius * 0.6 + e.radius) dest = this._chase(e, t, dt);
        break;
      }
      case 'rtb': {
        const b = this.entities.get(o.baseId);
        if (!b || b.dead) { e.order = null; break; }
        if (o.ax != null) {
          // away from the bomb first
          dest = { x: o.ax, z: o.az };
          if (Math.hypot(o.ax - e.x, o.az - e.z) < 30) o.ax = o.az = null;
          break;
        }
        dest = { x: b.x, z: b.z };
        if (Math.hypot(b.x - e.x, b.z - e.z) < 8) {
          e.landed = true;
          e.onDeck = b.kind === 'unit'; // parked below deck on a carrier
          if (b.kind === 'unit') e.homeId = b.id;
          e.order = { type: 'rtb', baseId: b.id, stay: !!o.stay };
          return;
        }
        break;
      }
      case 'build':
      case 'repair': {
        const b = this.entities.get(o.buildingId);
        if (b && Math.hypot(b.x - e.x, b.z - e.z) > this._reach(e, b)) {
          if (!e.path || !e.path.length) e.path = this.world.findPath(e, b, e.domain) || [];
          dest = e.path[0];
          if (!dest) { if (e.domain === 'sea') dest = { x: b.x, z: b.z }; else this._nextJob(e); }
        }
        break;
      }
      case 'salvage': {
        const rb = this.rubbleById(o.rubbleId);
        if (rb && Math.hypot(rb.x - e.x, rb.z - e.z) > rb.r + 5) {
          if (!e.path || !e.path.length) e.path = this.world.findPath(e, rb, 'ground') || [];
          dest = e.path[0];
          if (!dest) this._nextJob(e);
        }
        break;
      }
      case 'hbomb': {
        // climb on the way, drop from high up; still too low near the target:
        // fly out toward home and come back at the right height
        const d = Math.hypot(o.x - e.x, o.z - e.z), up = e.y - Math.max(0, this.world.height(e.x, e.z));
        if (!o.out && up < HIGH * 0.85 && d < ((HIGH * 0.88 - up) / CLIMB) * e.speed + 45) o.out = true;
        if (o.out && up > HIGH * 0.88 && d > 120) o.out = false;
        if (o.out) {
          const h = this.homeOf(e.owner), a = Math.hypot(h.x - o.x, h.z - o.z) > 60 ? Math.atan2(h.z - o.z, h.x - o.x) : Math.atan2(-o.z, -o.x);
          dest = { x: o.x + Math.cos(a) * 230, z: o.z + Math.sin(a) * 230 };
          break;
        }
        dest = { x: o.x, z: o.z };
        if (d < 36) { this._dropHbomb(e, o); return; }
        break;
      }
      case 'mines': {
        const q = e.layQ?.[0];
        if (!q) { e.order = null; e.layQ = null; break; }
        const d = Math.hypot(q.x - e.x, q.z - e.z);
        if (d < 6.5) {
          e.layQ.shift();
          if (!this._dropMine(e, q)) { e.layQ = null; e.order = null; break; }
          e.path = null;
          if (!e.layQ.length) { e.order = null; e.layQ = null; this._notify(e.owner, `${e.def.name} finished laying mines`, 'info', `mines-done-${e.id}`, e, 5); }
          break;
        }
        // sail to the course; along it, straight from mine to mine
        if (d > 25) {
          if (e.layTo !== q) { e.layTo = q; e.path = this.world.findPath(e, q, 'sea') || [{ x: q.x, z: q.z }]; }
          dest = e.path?.[0] || q;
        } else dest = q;
        break;
      }
      case 'haul': {
        if (!e.path) { if (!this._routeTo(e, o.x, o.z)) e.path = [{ x: o.x, z: o.z }]; }
        dest = e.path?.[0] || null;
        break;
      }
      case 'board': {
        const ship = this.entities.get(o.shipId);
        if (!ship || ship.dead || ship.carrier) { e.order = null; break; }
        const d = Math.hypot(ship.x - e.x, ship.z - e.z);
        if (d < ship.radius + 14 || (d < ship.radius + 40 && (!e.path || !e.path.length) && e.boardWait > 0.5)) { this._board(e, ship); return; }
        e.repath = (e.repath || 0) - dt;
        if (!e.path || e.repath <= 0) {
          const shore = this.world.nearestPassable(ship.x, ship.z, 'ground', 20);
          e.path = shore ? this.world.findPath(e, shore, 'ground') || [] : [];
          e.repath = 2;
        }
        dest = e.path[0];
        e.boardWait = dest ? 0 : (e.boardWait || 0) + dt;
        if (!dest && d > ship.radius + 40 && e.boardWait > 6) { e.order = null; this._notify(e.owner, 'Bring the ship closer to the shore to board', 'warn', 'board-far', ship, 6); }
        break;
      }
      case 'unload': {
        const nearLand = this._landNear(e, 4);
        if (nearLand) { this._unload(e, o); break; }
        if (!e.path) this._routeTo(e, o.sx, o.sz);
        if (e.path?.length) dest = e.path[0];
        else { this._unload(e, o); }
        break;
      }
      case 'airdrop': {
        dest = { x: o.x, z: o.z };
        if (Math.hypot(o.x - e.x, o.z - e.z) < 10) { this._airdrop(e, o); dest = null; }
        break;
      }
      case 'kamikaze': {
        const t = this.entities.get(o.targetId);
        if (!t || t.dead) { e.kamikaze = false; e.order = null; break; }
        dest = { x: t.x, z: t.z };
        const d = Math.hypot(t.x - e.x, t.z - e.z);
        if (air) e.alt = Math.max(1, Math.min(AIR_ALT[e.defId], d * 0.35));
        if (d < (air ? 6 : 4 + (t.radius || 0) * 0.6)) { this._kamikazeHit(e); return; }
        break;
      }
      default: {
        if (!o && target && e.kind === 'unit' && e.weapons.length) {
          // idle units close in on targets they can see but not yet reach
          if (air && !e.def.hover) { dest = { x: target.x, z: target.z }; break; }
          const d = Math.hypot(target.x - e.x, target.z - e.z);
          if (d > weaponRange * 0.9) dest = this._chase(e, target, dt);
        }
      }
    }

    const oilShort = p.shortages.has('oil') && e.def.oilUse;
    let speed = e.speed * p.mods.speed * (oilShort ? 0.5 : 1) * this.weather.speed(e, p);
    if (e.dived) speed *= 0.7;
    if (o?.type === 'evac') speed = Math.max(speed, e.speed) * SPRINT[e.domain];
    if (o?.dash) speed *= 2.3;
    e.moving = false;

    if (air) return e.def.hover ? this._hover(e, dt, dest, speed) : this._fly(e, dt, dest, speed, e.order);
    if (e.domain === 'sea') { this._sail(e, dest, dt, speed, o); this._settle(e); return; }
    if (!dest) { this._settle(e); return; }
    const dist = Math.hypot(dest.x - e.x, dest.z - e.z);
    if (dist < 1.6) {
      const list = e.chasing ? e.chase : e.path;
      if (list && list.length) list.shift();
      if (o && !e.chasing && e.path && !e.path.length && ['move', 'amove', 'patrol'].includes(o.type)) this._arrived(e);
      this._settle(e);
      return;
    }
    if (this._steer(e, dest, dt, speed)) { e.stuck = 0; e.moving = true; }
    else {
      e.stuck = (e.stuck || 0) + dt;
      if (e.stuck > 0.7) {
        // blocked: plan a fresh route from where we are
        e.stuck = 0;
        e.blocked = (e.blocked || 0) + 1;
        if (e.chasing) e.chase = null;
        else if (o?.x != null) {
          e.path = this.world.findPath(e, { x: o.x, z: o.z }, e.domain);
          if (o.type === 'patrol' && (!e.path || e.blocked > 6)) { e.blocked = 0; this._arrived(e); }
          else if (!e.path || e.blocked > 6) { this._notify(e.owner, `${e.def.name} is blocked`, 'warn', 'blocked', e, 8); e.order = null; e.path = null; e.blocked = 0; }
        } else e.path = null;
      }
    }
    this._settle(e);
  }

  // Ships: follow the route with the helm; when stuck, plan another way round.
  _sail(e, dest, dt, speed, o) {
    if (!dest) { e.moving = this.helm.drift(e, dt); return; }
    const list = e.path?.length && e.path[0] === dest ? e.path : e.chase?.length && e.chase[0] === dest ? e.chase : null;
    const onRoute = !!list;
    e.chasing = onRoute && list === e.chase;
    const ram = o?.type === 'kamikaze';
    const near = o && ['haul', 'build', 'repair', 'attack', 'strike'].includes(o.type) ? this.entities.get(o.baseId || o.buildingId || o.targetId) : null;
    const r = this.helm.sail(e, onRoute ? list : [dest], dt, speed, { stop: !ram, target: ram ? this.entities.get(o.targetId) : near, ram });
    const nav = e.nav;
    e.moving = nav.v > 0.3;
    if (r === 'there') {
      if (onRoute) list.length = 0;
      if (o && !e.chasing && ['move', 'amove', 'patrol'].includes(o.type)) this._arrived(e);
    } else if (r === 'lost') {
      if (e.chasing) { e.chase = null; e.repath = 0; return; }
      if (o?.x == null) { e.path = null; return; }
      const end = o.type === 'unload' ? { x: o.sx, z: o.sz } : { x: o.x, z: o.z };
      // crowded out close to the goal: near enough; a patrol turns round
      const left = Math.hypot(end.x - e.x, end.z - e.z);
      if (['move', 'amove', 'patrol'].includes(o.type) && ((nav.jam >= 2 && left < 45) || (o.type === 'patrol' && nav.jam >= 4))) { nav.jam = 0; this._arrived(e); return; }
      e.path = this.helm.route(e, end, this.helm.inTheWay(e)) || this.helm.route(e, end);
    }
  }

  // Strike order: close in until the target is in missile range, surface if
  // needed, wait for the launcher to be ready, then fire.
  _strikeMove(e, o, p, dt) {
    const t = o.targetId ? this.entities.get(o.targetId) : null;
    if (o.targetId && (!t || t.dead)) { e.order = null; return null; }
    if (t && this.isVisibleTo(p, t)) { o.lx = t.x; o.lz = t.z; }
    const tx = o.lx, tz = o.lz;
    const ab = this.abilityFor(e, o.abilityId);
    if (!ab || ab.locked) { e.order = null; return null; }
    const d = Math.hypot(tx - e.x, tz - e.z);
    if (d > ab.range * 0.95) return e.domain === 'air' ? { x: tx, z: tz } : this._chase(e, { x: tx, z: tz }, dt);
    e.chasing = false;
    if (ab.surfaced && e.dived) {
      const dive = this.abilityFor(e, 'dive');
      if (dive && dive.cd <= 0) this.useAbility(e.id, 'dive');
      return null;
    }
    if (ab.cd > 0 || e.salvoQ?.length) {
      if (this.time > (e.waitNote || 0)) { e.waitNote = this.time + 30; this._notify(e.owner, `${e.def.name} in range: ${ab.name} ready in ${fmtTime(ab.cd)}`, 'info', `reload-${e.id}`, e, 10); }
      return null;
    }
    const n = Math.max(1, o.salvo || 1);
    const pts = [];
    for (let i = 0; i < n; i++) pts.push({ x: tx + (n > 1 ? (this.rng.next() - 0.5) * 5 : 0), z: tz + (n > 1 ? (this.rng.next() - 0.5) * 5 : 0) });
    const r = this.useAbility(e.id, ab.id, ab.salvo ? pts : pts[0]);
    e.order = null;
    if (!r.ok) this._notify(e.owner, `${e.def.name}: ${r.reason}`, 'warn', `strike-fail-${e.id}`, e, 5);
    else this.dispatchEvent(new CustomEvent('strike', { detail: { unit: e, projectile: r.projectile } }));
    return null;
  }

  // Head for a target, re-planning the route every so often.
  _chase(e, t, dt) {
    e.chasing = true;
    e.repath = (e.repath || 0) - dt;
    const moved = e.chaseGoal ? Math.hypot(e.chaseGoal.x - t.x, e.chaseGoal.z - t.z) : Infinity;
    if (!e.chase || e.repath <= 0 || moved > 12) {
      e.chase = this.world.findPath(e, t, e.domain) || [];
      e.chaseGoal = { x: t.x, z: t.z };
      e.repath = 1.5;
    }
    return e.chase[0] || null;
  }

  _arrived(e) {
    const o = e.order;
    e.chasing = false;
    if (o?.type === 'patrol') {
      if (e.path && !e.path.length) o.turns = 0;
      o.leg = o.leg ? 0 : 1;
      o.x = o.leg ? o.bx : o.ax; o.z = o.leg ? o.bz : o.az;
      this._routeTo(e, o.x, o.z);
      return;
    }
    e.order = null;
    e.path = null;
  }

  // Try to move along a heading; slide along obstacles instead of stopping.
  _steer(e, dest, dt, speed) {
    e.chasing = e.chasing && !!e.chase;
    const dx = dest.x - e.x, dz = dest.z - e.z;
    const dist = Math.hypot(dx, dz);
    const desired = Math.atan2(dz, dx);
    const diff = angDiff(e.heading, desired);
    const turn = TURN[e.domain] * dt;
    e.heading += clamp(diff, -turn, turn);
    const facing = Math.cos(angDiff(e.heading, desired));
    let v = speed * dt * (facing > 0.5 ? 1 : 0.15);
    v = Math.min(v, dist);
    const pass = this.world.passable(e.domain);
    const tryMove = (ang) => {
      const nx = e.x + Math.cos(ang) * v, nz = e.z + Math.sin(ang) * v;
      const { i, j } = this.world.cellOf(nx, nz);
      if (!pass[j * GRID + i]) return false;
      e.x = nx; e.z = nz;
      return true;
    };
    if (tryMove(e.heading)) return true;
    if (tryMove(desired)) return true;
    for (const off of [0.5, -0.5, 1.0, -1.0, 1.5, -1.5]) {
      if (tryMove(desired + off)) return true;
    }
    return false;
  }

  _settle(e) {
    if (e.domain === 'ground') e.y = this.world.height(e.x, e.z);
    else if (e.domain === 'sea') e.y = (e.dived ? -1.6 : 0) + Math.sin(this.time * 1.3 + e.id) * 0.15;
  }

  _fly(e, dt, dest, speed, o) {
    const turnRate = TURN.air * (e.defId === 'fighter' || e.defId === 'drone' ? 1.3 : 0.8) * (o?.dash ? 1.7 : 1);
    let desired, tight = 1;
    if (dest) {
      const dx = dest.x - e.x, dz = dest.z - e.z;
      const dist = Math.hypot(dx, dz);
      // coming in to land: slower and in a tighter turn, or it would circle the runway for ever
      if (o?.type === 'rtb' && o.ax == null && dist < 70) { const k = clamp(dist / 70, 0.4, 1); speed *= k; tight = 1 + (1 - k) * 2.4; }
      if ((o?.type === 'move' || o?.type === 'amove') && dist < 14) e.order = null;
      if (o?.type === 'patrol' && dist < 14) this._arrived(e);
      desired = Math.atan2(dz, dx);
      if (dist < 6 && o?.type === 'attack') desired = e.heading + 0.6; // overshoot, then come round
    } else {
      desired = e.heading + 0.9; // loiter in a circle
    }
    const diff = angDiff(e.heading, desired);
    const turn = clamp(diff, -turnRate * tight * dt, turnRate * tight * dt);
    e.heading += turn;
    e.bank += ((-turn / (turnRate * tight * dt || 1)) * 0.5 - e.bank) * Math.min(1, dt * 3);
    e.x = clamp(e.x + Math.cos(e.heading) * speed * dt, -HALF + 4, HALF - 4);
    e.z = clamp(e.z + Math.sin(e.heading) * speed * dt, -HALF + 4, HALF - 4);
    const bomb = o?.type === 'hbomb', want = Math.max(0, this.world.height(e.x, e.z)) + (bomb ? HIGH : e.alt);
    const dy = (want - e.y) * Math.min(1, dt * (e.order?.type === 'kamikaze' ? 3 : 1.5)), most = (bomb || o?.dash ? CLIMB : 70) * dt;
    e.y += clamp(dy, -most, most);
    e.moving = true;
  }

  // Helicopters fly straight to a point and hover there.
  _hover(e, dt, dest, speed) {
    const o = e.order;
    if (dest) {
      const dx = dest.x - e.x, dz = dest.z - e.z;
      const dist = Math.hypot(dx, dz);
      const desired = Math.atan2(dz, dx);
      const diff = angDiff(e.heading, desired);
      const turn = clamp(diff, -2.2 * dt, 2.2 * dt);
      e.heading += turn;
      e.bank += ((-turn / (2.2 * dt || 1)) * 0.25 - e.bank) * Math.min(1, dt * 3);
      const v = Math.min(dist, speed * dt * (Math.cos(diff) > 0.3 ? 1 : 0.3));
      e.x = clamp(e.x + Math.cos(e.heading) * v, -HALF + 4, HALF - 4);
      e.z = clamp(e.z + Math.sin(e.heading) * v, -HALF + 4, HALF - 4);
      if (dist < 3) {
        if (o?.type === 'move' || o?.type === 'amove') e.order = null;
        else if (o?.type === 'patrol') this._arrived(e);
      }
      e.moving = dist > 3;
    } else {
      e.bank *= 0.9;
      const t = e.targetId ? this.entities.get(e.targetId) : null;
      if (t) e.heading += clamp(angDiff(e.heading, Math.atan2(t.z - e.z, t.x - e.x)), -2 * dt, 2 * dt);
    }
    const want = Math.max(0, this.world.height(e.x, e.z)) + e.alt + Math.sin(this.time * 1.7 + e.id) * 0.4;
    e.y += (want - e.y) * Math.min(1, dt * 2);
  }

  // ---- transports
  _board(e, ship) {
    if (ship.cargo.length >= ship.cargoCap) {
      e.order = null;
      this._notify(e.owner, `${ship.def.name} is full (${ship.cargoCap} units)`, 'warn', 'full', ship, 4);
      return;
    }
    ship.cargo.push(e.id);
    e.carrier = ship.id;
    e.order = null; e.path = null; e.targetId = null;
    e.obj.visible = false;
    this.dispatchEvent(new CustomEvent('boarded', { detail: { unit: e, ship } }));
    this._notify(e.owner, `${e.def.name} boarded the ${ship.def.name.toLowerCase()} (${ship.cargo.length}/${ship.cargoCap})`, 'info', `board-${ship.id}`, ship, 1);
  }

  _landNear(e, cells) {
    for (let r = 1; r <= cells; r++) {
      for (let a = 0; a < 12; a++) {
        const ang = (a / 12) * Math.PI * 2;
        const x = e.x + Math.cos(ang) * r * 5, z = e.z + Math.sin(ang) * r * 5;
        if (this.world.isLand(x, z)) return { x, z };
      }
    }
    return null;
  }

  _unload(ship, o) {
    const land = this._landNear(ship, 6);
    ship.order = null; ship.path = null;
    if (!land) { this._notify(ship.owner, 'No shore close enough to land troops', 'warn', 'unload-far', ship, 4); return; }
    const out = [...ship.cargo];
    ship.cargo = [];
    out.forEach((id, k) => {
      const u = this.entities.get(id);
      if (!u) return;
      const ang = (k / Math.max(1, out.length)) * Math.PI * 2;
      const spot = this.world.nearestPassable(land.x + Math.cos(ang) * 4, land.z + Math.sin(ang) * 4, 'ground', 12) || land;
      u.carrier = null;
      u.x = spot.x; u.z = spot.z; u.y = this.world.height(spot.x, spot.z);
      u.obj.visible = true;
    });
    this.orderMove(out, o.x, o.z, 'amove');
    this._notify(ship.owner, `${out.length} unit${out.length > 1 ? 's' : ''} landed ashore`, 'good', 'landed', ship, 2);
  }

  _airdrop(e, o) {
    const fromY = e.y - 2;
    for (let i = 0; i < o.count; i++) {
      const ang = e.heading + Math.PI / 2 + (i - (o.count - 1) / 2) * 0.9;
      const x = e.x + Math.cos(ang) * (i - (o.count - 1) / 2) * 5, z = e.z + Math.sin(ang) * (i - (o.count - 1) / 2) * 5;
      this.spawnUnit(e.owner, o.spawns, x, z, { heading: e.heading, dropFrom: fromY });
    }
    this.effects.puff(e.x, e.y - 1, e.z, 2);
    this._notify(e.owner, 'Paratroopers away! Airlifter returning to base', 'good', 'para', e, 2);
    const base = this._nearestAirbase(e);
    e.order = base ? { type: 'rtb', baseId: base.id } : null;
  }

  _separate() {
    const list = [...this.entities.values()].filter((e) => e.kind === 'unit' && e.domain === 'ground' && !e.carrier && !e.drop);
    for (let a = 0; a < list.length; a++) {
      const A = list[a];
      for (let b = a + 1; b < list.length; b++) {
        const B = list[b];
        const min = (A.radius + B.radius) * 0.6;
        const dx = B.x - A.x, dz = B.z - A.z;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min || d2 < 1e-6) continue;
        const d = Math.sqrt(d2), push = (min - d) * 0.25;
        const ux = dx / d, uz = dz / d;
        this._nudge(A, -ux * push, -uz * push);
        this._nudge(B, ux * push, uz * push);
      }
      // keep units off building footprints
      for (const b of this.entities.values()) {
        if (b.kind !== 'building') continue;
        const dx = A.x - b.x, dz = A.z - b.z, d = Math.hypot(dx, dz), min = b.radius + 1.5;
        if (d < min && d > 1e-3 && !(A.order?.buildingId === b.id)) this._nudge(A, (dx / d) * (min - d) * 0.3, (dz / d) * (min - d) * 0.3);
      }
    }
  }

  _nudge(e, dx, dz) {
    const nx = e.x + dx, nz = e.z + dz;
    const pass = this.world.passable(e.domain);
    const { i, j } = this.world.cellOf(nx, nz);
    if (pass && pass[j * GRID + i]) { e.x = nx; e.z = nz; }
  }

  // ------------------------------------------------------- sensing
  // ---- camouflage fields: the shape 3+ towers make hides what stands inside
  _startGenerator(p, auto) {
    p.camoGen = this.time + CAMO.genTime;
    for (const t of this.camoTowers(p.index)) { const g = this.abilityFor(t, 'generator'); if (g) g.cd = g.cooldown || 0; }
    this._notify(p.index, auto ? `Power lost: the backup generator keeps the camouflage up for ${CAMO.genTime} s` : `Backup generator on: camouflage up for ${CAMO.genTime} s without power`, auto ? 'warn' : 'good', 'camo-gen');
  }

  _updateCamo() {
    for (const p of this.players) {
      if (this.role !== 'client') {
        const towers = p.alive ? this.camoTowers(p.index) : [];
        if (towers.length < CAMO.min) {
          if (p.camo?.on) this._notify(p.index, `Camouflage down: it needs ${CAMO.min} towers`, 'warn', 'camo-off');
          p.camo = null;
        } else {
          const powered = !(p.hackedUntil > this.time) && (p.power?.ratio ?? 1) >= CAMO.minPower;
          if (!powered && !(p.camoGen > this.time)) {
            // the backup generator starts by itself when it is ready and there is oil for it
            const t = towers.find((x) => { const g = this.abilityFor(x, 'generator'); return g && g.cd <= 0; });
            const g = t && this.abilityFor(t, 'generator');
            if (g && this.canAfford(p, g.cost)) { this.pay(p, g.cost); this._startGenerator(p, true); }
          }
          const gen = p.camoGen > this.time;
          const on = powered || gen;
          const key = towers.map((t) => `${t.id}:${Math.round(t.x)}:${Math.round(t.z)}`).join('|');
          const poly = p.camo?.key === key ? p.camo.poly : grow(convexHull(towers), CAMO.margin);
          if (on && !p.camo?.on) this._notify(p.index, gen && !powered ? 'Camouflage up on the backup generator' : 'Camouflage up: the enemy cannot see inside the field', 'good', 'camo-on');
          if (!on && p.camo?.on) this._notify(p.index, 'Camouflage down: no electricity. Build power plants or use the backup generator', 'warn', 'camo-off');
          p.camo = { key, poly, on, gen };
        }
      }
      // what the field hides: every unit inside, the towers, and up to 10 buildings nearest its centre
      const c = p.camo;
      const mine = [];
      for (const e of this.entities.values()) if (e.owner === p.index) mine.push(e);
      if (!c || !c.on || !c.poly?.length) { for (const e of mine) e.camo = false; continue; }
      const cx = c.poly.reduce((a, q) => a + q.x, 0) / c.poly.length, cz = c.poly.reduce((a, q) => a + q.z, 0) / c.poly.length;
      const inside = [];
      for (const e of mine) {
        e.camo = false;
        if (e.carrier || !inPolygon(c.poly, e.x, e.z)) continue;
        if (e.kind === 'unit' || e.def.camo) e.camo = true;
        else inside.push(e);
      }
      inside.sort((a, b) => ((a.x - cx) ** 2 + (a.z - cz) ** 2) - ((b.x - cx) ** 2 + (b.z - cz) ** 2) || a.id - b.id);
      for (let i = 0; i < Math.min(CAMO.buildings, inside.length); i++) inside[i].camo = true;
      c.hidden = Math.min(CAMO.buildings, inside.length);
      c.over = Math.max(0, inside.length - CAMO.buildings);
    }
  }

  _updateSensors() {
    this._updateCamo();
    // practice targets of a drill are always in sight (see drills.js)
    const see = this.weather.mult('vision');
    const shown = (this.practice || []).map((q) => this.entities.get(q.id)).filter(Boolean);
    for (const p of this.players) {
      if (!p.alive) { p.sensors = []; continue; }
      if (this.role === 'client' && p !== this.local) continue;
      p.sensors = [];
      const hacked = this.isHacked(p.index);
      for (const e of this.entities.values()) {
        if ((e.owner !== p.index && !this.dip.allied(e.owner, p.index)) || e.carrier || (e.kind === 'building' && !e.constructed)) continue;
        p.sensors.push({ x: e.x, z: e.z, v: e.vision * see, r: e.dived || hacked || e.stun > this.time ? 0 : e.radar, scout: !!e.def.scout, finder: e.kind === 'unit' && e.domain !== 'ground' });
      }
      if (p === this.local) for (const e of shown) p.sensors.push({ x: e.x, z: e.z, v: 26, r: 0 });
      // whoever fires a super weapon watches it from orbit
      for (const s of this.supers?.live || []) if (s.by === p.index || this.dip.allied(s.by, p.index)) p.sensors.push({ x: s.px, z: s.pz, v: Math.max(55, s.def.r * 1.2), r: 0 });
      // gas bubbles on the water: aircraft and ships find the fields
      if (this.role !== 'client') {
        for (const f of this.gasFields) {
          if (p.gasFound.has(f.id)) continue;
          for (const s of p.sensors) {
            if (!s.finder || (s.x - f.x) ** 2 + (s.z - f.z) ** 2 > (s.v * GAS.findRange) ** 2) continue;
            p.gasFound.add(f.id);
            this._notify(p.index, 'Gas bubbles spotted at sea: a natural gas field. A supply ship can build a rig on it', 'good', `gas-${f.id}`, { x: f.x, z: f.z });
            this.dispatchEvent(new CustomEvent('gas-found', { detail: { owner: p.index, field: f } }));
            break;
          }
        }
      }
      p.detected.clear();
      for (const e of this.entities.values()) {
        if (e.owner === p.index || e.carrier) continue;
        if (this.dip.allied(e.owner, p.index)) { p.detected.add(e.id); if (e.kind === 'building') p.known.set(e.id, { x: e.x, z: e.z, defId: e.defId, owner: e.owner }); continue; }
        const seen = this._detects(p, e);
        // a camouflage field blinds the enemy: buildings inside drop off their maps
        if (!seen && e.camo && e.kind === 'building' && p.known.has(e.id)) p.known.delete(e.id);
        if (seen) {
          p.detected.add(e.id);
          if (e.kind === 'building' && !p.known.has(e.id)) {
            p.known.set(e.id, { x: e.x, z: e.z, defId: e.defId, owner: e.owner });
            if (e.hidden) this._notify(p.index, 'Scouts found a secret missile base', 'good', `found-${e.id}`, e);
          }
        }
      }
    }
    for (const pr of this.projectiles) if (pr.alive && pr.interceptable) this._trackProjectile(pr);
    if (this.role !== 'client') this._nukeDefence();
    this.fog.update(this.local.sensors);
    if ((this._meetN = (this._meetN || 0) + 1) % 4 === 1 && !this.fog.revealAll) this._meet();
  }

  // A rival's land comes out of the fog: from now on we know who rules it.
  _meet() {
    const L = this.local;
    this._lands ||= this.players.map((p) => {
      const out = [];
      for (let k = 0; k < GRID * GRID; k++) if (this.world.cellOwner[k] === p.index && this.world.passGround[k]) out.push(k);
      return out;
    });
    for (const p of this.players) {
      if (p === L || L.met.has(p.index)) continue;
      let n = 0;
      for (const k of this._lands[p.index]) if (this.fog.explored[k] && ++n >= 12) break;
      if (n < 12) continue;
      L.met.add(p.index);
      if (this.time > 1) this.dispatchEvent(new CustomEvent('met', { detail: p }));
    }
  }

  _detects(p, e) {
    if (e.camo) {
      // inside a camouflage field only eyes right next to it see anything
      for (const s of p.sensors) if ((s.x - e.x) ** 2 + (s.z - e.z) ** 2 < CAMO.close ** 2) return true;
      return false;
    }
    if (e.kind === 'building' && e.hidden) {
      for (const s of p.sensors) if ((s.x - e.x) ** 2 + (s.z - e.z) ** 2 < (s.scout ? 28 : 12) ** 2) return true;
      return false;
    }
    const st = e.stealth ?? 1;
    const underwater = e.defId === 'submarine' || e.defId === 'ssbn';
    for (const s of p.sensors) {
      const d2 = (s.x - e.x) ** 2 + (s.z - e.z) ** 2;
      const v = s.v * st;
      if (d2 < v * v) return true;
      if (s.r && !underwater && e.domain !== 'ground') { const r = s.r * st; if (d2 < r * r) return true; }
    }
    return false;
  }

  // Missile tracking: eyesight or two radars give a precise track, a single
  // radar only a rough one, and without radar missiles stay unseen until close.
  _trackProjectile(pr) {
    for (const p of this.players) {
      if (!p.alive || !this.foes(p.index, pr.owner)) continue;
      if (this.role === 'client' && p !== this.local) continue;
      let q = 0, radars = 0;
      for (const s of p.sensors) {
        const d2 = (s.x - pr.pos.x) ** 2 + (s.z - pr.pos.z) ** 2;
        if (d2 < s.v * s.v) { q = 2; break; }
        if (s.r && pr.pos.y > 3 && d2 < s.r * s.r) radars++;
      }
      if (!q) q = radars >= 2 ? 2 : radars;
      const before = pr.track.get(p.index) || 0;
      pr.track.set(p.index, q);
      if (q >= 1) pr.seenBy.add(p.index); else pr.seenBy.delete(p.index);
      if (q >= 1 && !pr.warned?.has(p.index) && TRACKED.has(pr.kind) && pr.kind !== 'warhead') {
        (pr.warned ||= new Set()).add(p.index);
        this._notify(p.index, `Incoming ${pr.name.toLowerCase()}!${q < 2 ? ' Rough radar track only' : ''}`, 'alert', `incoming-${pr.id}`, null, 0, pr);
      }
      if (before && !q) pr.lost = true;
    }
  }

  trackOf(pr, p = this.local) { return pr.owner === p.index || this.dip.allied(pr.owner, p.index) ? 2 : pr.track.get(p.index) || 0; }

  // ------------------------------------------------------- economy
  _economyTick(p, dt) {
    const prof = p.profile;
    let supply = 0, demand = 0;
    const mine = [];
    for (const e of this.entities.values()) if (e.owner === p.index) mine.push(e);
    const buildings = mine.filter((e) => e.kind === 'building' && e.constructed);
    const hasOil = p.stocks.oil > 1;
    const hacked = p.hackedUntil > this.time; // a successful hack shuts the power plants down
    let housing = 0;
    for (const b of buildings) {
      if (b.def.power > 0) supply += hacked ? 0 : b.def.power * (hasOil ? 1 : 0.35);
      else demand -= b.def.power || 0;
      housing += b.def.housing || 0;
    }
    p.housing = Math.min(MAX_POPULATION, housing);
    const ratio = demand ? Math.min(1, supply / demand) : 1;
    p.power = { supply: Math.round(supply), demand: Math.round(demand), ratio };
    const eff = 0.35 + 0.65 * ratio;
    const delta = { treasury: 0, water: 0, food: 0, oil: 0, minerals: 0, uranium: 0, enriched: 0 };
    const bonus = { infrastructure: 0, education: 0, health: 0, entertainment: 0, logistics: 0 };
    for (const b of buildings) {
      if (b.def.produce) for (const [k, v] of Object.entries(b.def.produce)) delta[k] += v * (prof.output[k] ?? 1) * eff * p.hand * this.weather.output(k, p);
      if (b.def.upkeep) for (const [k, v] of Object.entries(b.def.upkeep)) if (k !== 'oil' || hasOil) delta[k] -= v;
      if (b.def.index) for (const [k, v] of Object.entries(b.def.index)) bonus[k] += v * (bonus[k] > 20 ? 0.5 : 1) * eff;
    }
    // enrichment plants turn uranium ore into weapons-grade uranium, as far as the ore lasts
    let ore = p.stocks.uranium + Math.max(0, delta.uranium);
    for (const b of buildings) {
      const cv = b.def.convert;
      if (!cv) continue;
      const k = eff * Math.min(1, ore / cv.from.uranium);
      ore -= cv.from.uranium * k;
      delta.uranium -= cv.from.uranium * k;
      delta.enriched += cv.to.enriched * k;
    }
    const stab = p.stability / 100;
    // without a capitol the government barely collects taxes
    delta.treasury += 18 * prof.taxRate * (p.population / 40) * (0.5 + stab) * (0.6 + 0.4 * eff) * (p.headless ? 0.35 : 1) * p.hand;
    delta.water -= p.population * 0.055 * this.weather.mult('thirst', p);
    delta.food -= p.population * 0.05;
    const upkeepMult = 1.15 - 0.3 * (p.indices.logistics / 100);
    for (const u of mine) {
      if (u.kind !== 'unit') continue;
      if (u.def.upkeep) for (const [k, v] of Object.entries(u.def.upkeep)) delta[k] -= v * upkeepMult;
      if (u.moving && u.def.oilUse) delta.oil -= u.def.oilUse * this.weather.mult('oil', p);
    }
    p.shortages.clear();
    for (const k of ALL_STOCKS) {
      p.stocks[k] = (p.stocks[k] || 0) + delta[k] * dt;
      if (p.stocks[k] <= 0 && dt > 0) { p.stocks[k] = 0; if (delta[k] < 0 && k in LOW_STOCK) p.shortages.add(k); }
    }
    p.rates = delta;
    if (dt > 0 && !p.ai) this._resourceAlerts(p, delta, ratio);

    // national indices drift toward targets set by buildings and hardship
    const T = {};
    for (const k of Object.keys(bonus)) T[k] = prof.indices[k] * 0.85 + bonus[k];
    if (p.shortages.has('water') || p.shortages.has('food')) { T.health -= 25; T.entertainment -= 20; }
    if (p.shortages.has('treasury')) { T.infrastructure -= 15; T.entertainment -= 10; }
    if (p.shortages.has('oil')) { T.logistics -= 20; }
    if (ratio < 0.7) { T.infrastructure -= 20; T.entertainment -= 10; }
    T.entertainment -= Math.min(30, p.weariness) + p.outrage + p.frustration * 0.6;
    for (const k of Object.keys(T)) {
      T[k] = clamp(T[k], 0, 100);
      p.indices[k] += (T[k] - p.indices[k]) * (dt ? 0.05 : 1);
    }
    p.indexTarget = T;
    p.weariness = Math.max(0, p.weariness - 0.12 * dt);
    p.outrage = Math.max(0, p.outrage - 0.04 * dt);
    p.frustration = Math.max(0, p.frustration - 0.08 * dt);
    const I = p.indices;
    const shortPenalty = p.shortages.size * 6;
    p.stability = clamp(0.4 * I.entertainment + 0.3 * I.health + 0.15 * I.education + 0.15 * I.infrastructure - shortPenalty - p.frustration * 0.2, 0, 100);
    // People move into free homes (faster when healthy and content) and leave when homes are lost.
    const room = Math.max(6, p.housing) - p.population;
    let growth = room > 0 ? (0.06 + room * 0.015) * (0.4 + I.health / 100) * (1 - Math.min(0.8, p.frustration / 100)) : room * 0.06;
    if (p.shortages.has('food') || p.shortages.has('water')) growth = Math.min(growth, 0) - 0.16;
    if (room > 0) growth = Math.min(growth, room);
    p.population = clamp(p.population + growth * dt, 6, MAX_POPULATION);
    p.mods = {
      eff,
      build: (0.7 + 0.6 * (I.education * 0.4 + I.infrastructure * 0.6) / 100) * (0.5 + 0.5 * eff) * (p.stability < 25 ? 0.6 : 1),
      speed: 0.85 + 0.3 * (I.logistics / 100),
      accuracy: 0.72 + 0.28 * (I.education / 100),
      heal: 0.6 + 0.8 * (I.health / 100),
      // frustrated people (homes destroyed) work and enlist slower
      produce: 1 - Math.min(0.5, p.frustration / 120),
    };
    p.military = Math.round(mine.filter((u) => u.kind === 'unit' && u.weapons.length).reduce((s, u) => s + (u.def.cost.treasury || 0) * (u.hp / u.maxHp), 0) / 100);
    // gas on hand: in the rigs and aboard the carriers (loads of $5,000)
    let gas = 0, rigs = 0;
    for (const e of mine) {
      if (e.defId === 'gas_rig' && e.constructed) { rigs++; gas += e.gas || 0; }
      if (e.load) gas += e.load;
    }
    p.gas = gas; p.rigs = rigs;
    if (dt > 0 && p.headless) this._checkFallen(p);
  }

  // Warn early when a stockpile is running low, and loudly when it's critical.
  _resourceAlerts(p, delta, ratio) {
    for (const k of STOCK_KEYS) {
      const rate = delta[k], stock = p.stocks[k];
      let level = null, text = null;
      const name = STOCK_NAMES[k];
      const left = rate < -0.05 ? stock / -rate : Infinity;
      const amount = Math.max(0, Math.round(stock));
      if (stock <= 1 && rate <= 0) { level = 'crit'; text = `${name} has run out! ${k === 'oil' ? 'Power and vehicles are failing.' : k === 'treasury' ? 'Weapons and repairs stop.' : 'The people are suffering.'}`; }
      else if (left < 45) { level = 'crit'; text = `${name} critical: about ${Math.max(1, Math.round(left))}s left`; }
      else if (stock < CRIT_STOCK[k]) { level = 'crit'; text = `${name} critical: only ${amount} left`; }
      else if (left < 120) { level = 'low'; text = `${name} running low: about ${Math.round(left / 10) * 10}s left`; }
      else if (stock < LOW_STOCK[k]) { level = 'low'; text = `${name} is scarce: ${amount} left`; }
      const before = p.low[k];
      p.low[k] = level;
      if (text && (level !== before || level === 'crit')) {
        this._notify(p.index, text, level === 'crit' ? 'alert' : 'warn', `res-${k}-${level}`, null, level === 'crit' ? 30 : 60);
        this.dispatchEvent(new CustomEvent('resource-alert', { detail: { owner: p.index, key: k, level } }));
      }
    }
    const pw = ratio < 0.7 ? 'crit' : ratio < 1 ? 'low' : null;
    if (pw && pw !== p.low.power) this._notify(p.index, pw === 'crit' ? 'Power critical: build power plants or factories stall' : 'Power shortage: demand is higher than supply', pw === 'crit' ? 'alert' : 'warn', `power-${pw}`, null, 45);
    p.low.power = pw;
  }

  // ------------------------------------------------------- hotspots
  _heat(x, z, amount, a, b) {
    const key = `${Math.floor((x + HALF) / 70)},${Math.floor((z + HALF) / 70)}`;
    let h = this.hotspots.get(key);
    if (!h) { h = { key, x, z, heat: 0, parties: new Set(), since: this.time }; this.hotspots.set(key, h); }
    h.x += (x - h.x) * 0.2; h.z += (z - h.z) * 0.2;
    h.heat += amount;
    h.last = this.time;
    if (a != null) h.parties.add(a);
    if (b != null) h.parties.add(b);
  }

  _updateHotspots(dt) {
    for (const [k, h] of this.hotspots) {
      h.heat *= Math.exp(-dt / 8);
      if (h.heat < 3) this.hotspots.delete(k);
    }
  }

  getHotspots(forPlayer = this.local) {
    return [...this.hotspots.values()]
      .filter((h) => h.heat > 15 && (h.parties.has(forPlayer.index) || this.fog.isVisible(h.x, h.z)))
      .sort((a, b) => b.heat - a.heat)
      .slice(0, 5);
  }

  // ------------------------------------------------------- visuals
  _updateVisuals(dt) {
    const L = this.local;
    const reveal = this.fog.revealAll;
    const hacked = this.players.map((p) => p.hackedUntil > this.time);
    glitchMat.opacity = 0.35 + Math.random() * 0.55;
    glitchMat2.opacity = Math.random() < 0.3 ? 0.8 : 0.15;
    for (const e of this.entities.values()) {
      const vis = !e.carrier && !(e.landed && e.onDeck) && (reveal || this.isVisibleTo(L, e));
      e.obj.visible = vis;
      if (e.kind === 'building') this._glitch(e, vis && hacked[e.owner] && e.constructed && hackable(e));
      if (!vis) continue;
      e.obj.position.set(e.x, e.landed ? Math.max(0, this.world.height(e.x, e.z)) + 2 : e.y, e.z);
      const m = e.model;
      m.rotation.y = -e.heading;
      if (e.kind === 'building') { if (!e.constructed) this._rising(e); } else if (e.domain === 'air') {
        m.rotation.x = -e.bank * 1.25;
        // helicopters lean into the way they fly; planes lift the nose as they climb
        const pitch = e.landed ? 0 : e.def.hover ? (e.moving ? -0.16 : 0) : clamp((e.y - (e._vy ?? e.y)) / Math.max(dt, 0.01) * 0.02, -0.3, 0.3);
        e._vy = e.y;
        e.pitch = (e.pitch || 0) + (pitch - (e.pitch || 0)) * Math.min(1, dt * 2.5);
        m.rotation.z = e.pitch;
        e.shadow.position.y = Math.max(0, this.world.height(e.x, e.z)) - e.y + 0.3;
        if (e.rattle > 0) {
          e.rattle -= dt;
          const a = Math.min(1, e.rattle) * 0.35;
          m.rotation.x += (Math.random() - 0.5) * a * 2;
          m.rotation.z += (Math.random() - 0.5) * a;
          e.obj.position.y += (Math.random() - 0.5) * a * 6;
        }
      } else if (e.domain === 'sea') {
        // rides the swell, leans in turns, slides under when diving
        const t = this.time + e.id * 1.7, k = e.dived ? 0.1 : 1.6 / (2 + e.radius * 0.35);
        const turn = angDiff(e._hd ?? e.heading, e.heading) / Math.max(dt, 0.01);
        e._hd = e.heading;
        e.lean = (e.lean || 0) + (clamp(turn * 0.1, -0.1, 0.1) - (e.lean || 0)) * Math.min(1, dt * 1.5);
        // waves from explosions and tsunamis lift it, tip it and leave it rocking
        const r = this.swell.ride(e, dt);
        m.rotation.x = Math.sin(t * 0.9) * 0.045 * k - e.lean + r.roll + Math.sin(t * 1.9) * r.sway * 1.3;
        m.rotation.z = Math.sin(t * 0.63) * 0.022 * k + r.pitch + Math.sin(t * 1.45 + 1) * r.sway * 0.55;
        e.obj.position.y += r.y;
        e.depth = (e.depth || 0) + ((e.dived ? -1.8 : 0) - (e.depth || 0)) * Math.min(1, dt * 1.2);
        m.position.y = e.depth + Math.sin(t * 0.75) * 0.1 * k;
      } else this._onSlope(e, dt);
      animateModel(e, dt, this.time);
      this._exhaust(e, dt);
    }
    for (const pr of this.projectiles) {
      const q = reveal ? 2 : this.trackOf(pr, L);
      const eyes = this.fog.isVisible(pr.pos.x, pr.pos.z);
      pr.obj.visible = q >= 2 || eyes;
      if (pr.trail) pr.trail.visible = pr.obj.visible;
      // a single radar gives only a rough position: show an uncertainty bubble
      const rough = !pr.obj.visible && q === 1;
      if (rough) {
        if (!pr.blip) { pr.blip = new THREE.Mesh(blipGeo, blipMat); this.root.add(pr.blip); }
        pr.jx += (Math.random() - 0.5) * dt * 8; pr.jz += (Math.random() - 0.5) * dt * 8;
        pr.blip.position.set(pr.pos.x + pr.jx, pr.pos.y, pr.pos.z + pr.jz);
        pr.blip.scale.setScalar(18 + Math.sin(this.time * 6) * 2);
      } else if (pr.blip) { this.root.remove(pr.blip); pr.blip = null; }
    }
    this._seaVisuals(dt, reveal);
    this._camoVisuals();
  }

  // Ground units lie along the slope they stand on.
  _onSlope(e, dt) {
    const m = e.model;
    if (e.drop) { m.rotation.x = m.rotation.z = 0; e._sx = null; return; }
    if (e._sx == null || Math.abs(e.x - e._sx) + Math.abs(e.z - e._sz) > 0.35 || e._sh !== e.heading) {
      e._sx = e.x; e._sz = e.z; e._sh = e.heading;
      const c = Math.cos(e.heading), s = Math.sin(e.heading), l = 2.1, w = 1.5, H = this.world;
      e._pitch = Math.atan2(H.height(e.x + c * l, e.z + s * l) - H.height(e.x - c * l, e.z - s * l), l * 2);
      e._roll = -Math.atan2(H.height(e.x - s * w, e.z + c * w) - H.height(e.x + s * w, e.z - c * w), w * 2);
    }
    const k = Math.min(1, dt * 7), f = e.defId === 'soldiers' ? 0.6 : 1;
    m.rotation.z += (clamp(e._pitch, -0.6, 0.6) * f - m.rotation.z) * k;
    m.rotation.x += (clamp(e._roll, -0.6, 0.6) * f - m.rotation.x) * k;
  }

  // Dust, wakes, chimney smoke, and smoke from damage. Only for what the
  // camera is close enough to show.
  _exhaust(e, dt) {
    const cam = this.eye;
    const d = cam ? Math.hypot(cam.x - e.x, cam.y - e.y, cam.z - e.z) : 200;
    if (d > 420) return;
    const fx = this.effects, k = fx.quality * (d < 160 ? 1 : 0.5), m = e.model;
    const at = (p) => m.localToWorld(_mp.set(p[0], p[1], p[2]));
    const hurt = 1 - e.hp / e.maxHp;
    if (hurt > 0.45 && (e.kind === 'unit' || e.constructed) && !e.dived && Math.random() < dt * 9 * k) {
      const s = e.kind === 'building' ? e.radius * 0.26 : e.domain === 'ground' ? 1.1 : 1.6;
      if (e.kind === 'building') {
        // up to three spots on the roof burn
        const n = 1 + (hurt > 0.6) + (hurt > 0.75), i = (Math.random() * n) | 0, T = m.tpl.tops, v = at(T[(e.id * 7 + i * 31) % T.length]);
        fx.smoulder(v.x, v.y + 0.2, v.z, s, hurt);
      } else fx.smoulder(e.x, e.obj.position.y + (e.domain === 'air' ? 0 : m.tpl.height * m.scale.y * 0.4), e.z, s, hurt);
    }
    if (e.kind === 'building') {
      if (!e.constructed || d > 300) return;
      const sm = m.spots?.smoke, st = m.spots?.steam;
      for (const [list, steam] of [[sm, false], [st, true]]) if (list) for (const p of list) if (Math.random() < dt * 2.6 * k) { const v = at(p); fx.chimney(v.x, v.y, v.z, p[3] || 0.5, steam); }
      return;
    }
    if (!e.moving) return;
    if (e.domain === 'ground') {
      if (!e.drop && d < 260 && e.defId !== 'soldiers' && Math.random() < dt * 11 * k) {
        const s = Math.random() < 0.5 ? 1 : -1, c = Math.cos(e.heading), n = Math.sin(e.heading);
        fx.dust(e.x - c * 2.6 - n * s * 1.3, e.y, e.z - n * 2.6 + c * s * 1.3, 1.35);
      }
    } else if (e.domain === 'sea') {
      if (!e.dived && Math.random() < dt * 5 * k) fx.wake(e.x - Math.cos(e.heading) * e.radius * 0.7, e.z - Math.sin(e.heading) * e.radius * 0.7, e.radius * 0.3);
    } else if (e.def.hover && Math.random() < dt * 12 * k) {
      // rotor wash
      const g = Math.max(0, this.world.height(e.x, e.z));
      if (e.y - g < 16) { const a = Math.random() * 6.28; fx.dust(e.x + Math.cos(a) * 3.5, g, e.z + Math.sin(a) * 3.5, 1.7, 0.8); }
    }
  }

  _camoVisuals() {
    const c = this.local.alive || this.local.fightOn ? this.local.camo : null;
    const key = c ? c.poly.map((q) => `${Math.round(q.x)},${Math.round(q.z)}`).join(';') : '';
    if (key !== this.camoKey) {
      this.camoKey = key;
      if (this.camoMesh) { this.root.remove(this.camoMesh); this.camoMesh.geometry.dispose(); this.camoMesh = null; }
      if (c && c.poly.length >= 3) {
        const pos = [], hs = [], idx = [];
        const H = 9;
        for (let i = 0; i < c.poly.length; i++) {
          const a = c.poly[i], b = c.poly[(i + 1) % c.poly.length];
          const n = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 3));
          for (let k = 0; k <= n; k++) {
            const x = a.x + ((b.x - a.x) * k) / n, z = a.z + ((b.z - a.z) * k) / n;
            const y = Math.max(0, this.world.height(x, z));
            const v = pos.length / 3;
            pos.push(x, y - 0.5, z, x, y + H, z);
            hs.push(0, 1);
            if (k < n) idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
          }
        }
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
        g.setAttribute('h', new THREE.Float32BufferAttribute(hs, 1));
        g.setIndex(idx);
        this.camoMesh = new THREE.Mesh(g, camoMat);
        this.camoMesh.frustumCulled = false;
        this.camoMesh.renderOrder = 5;
        this.root.add(this.camoMesh);
      }
    }
    if (!this.camoMesh) return;
    camoMat.uniforms.time.value = this.time;
    camoMat.uniforms.color.value.set(!c.on ? '#9aa3ab' : c.gen ? '#ffc04d' : '#5ff2cf');
    camoMat.uniforms.alpha.value = c.on ? 0.5 : 0.18;
  }

  // Mines (ours as faint red flashes, enemy mines our sweepers found in
  // yellow), gas bubbles and found gas fields, and rubble.
  _seaVisuals(dt, reveal) {
    const L = this.local;
    const [own, seen] = this.mineMeshes;
    const M = new THREE.Matrix4();
    let a = 0, b = 0;
    const bob = Math.sin(this.time * 2) * 0.15;
    for (const mn of this.mines) {
      M.makeTranslation(mn.x, 0.35 + bob, mn.z);
      if (mn.owner === L.index || this.allied(mn.owner, L.index)) { if (a < 300) own.setMatrixAt(a++, M); } else if (reveal || mn.seen.has(L.index)) { if (b < 300) seen.setMatrixAt(b++, M); }
    }
    own.count = a; seen.count = b;
    own.instanceMatrix.needsUpdate = true; seen.instanceMatrix.needsUpdate = true;
    // barely visible: a slow red flicker
    const ph = (this.time * 1.4) % 1;
    mineOwnMat.opacity = ph < 0.18 ? 0.42 : 0.1;
    for (const f of this.gasFields) {
      const found = L.gasFound.has(f.id) || reveal;
      let mk = this.gasMarks.get(f.id);
      if (found && !mk) { mk = new THREE.Mesh(gasRingGeo, gasRingMat); mk.position.set(f.x, 0.5, f.z); this.root.add(mk); this.gasMarks.set(f.id, mk); }
      if (mk) mk.visible = found && !this.rigOn(f);
      if ((found || this.fog.isVisible(f.x, f.z)) && Math.random() < dt * 7) this.effects.bubbles(f.x, f.z);
    }
    gasRingMat.opacity = 0.45 + 0.3 * Math.sin(this.time * 3);
    for (const rb of this.rubble) rb.obj.visible = rb.owner === L.index || reveal || this.fog.isVisible(rb.x, rb.z);
  }

  _glitch(e, on) {
    if (!on) { if (e.glitch) { e.obj.remove(e.glitch); e.glitch = null; } return; }
    if (!e.glitch) {
      const g = new THREE.Group();
      g.add(new THREE.Mesh(glitchGeo, glitchMat), new THREE.Mesh(glitchGeo, glitchMat2));
      g.children[1].scale.setScalar(1.08);
      e.obj.add(g);
      e.glitch = g;
    }
    const r = e.radius * 1.35;
    const j = Math.random() < 0.15 ? 1 + (Math.random() - 0.5) * 0.25 : 1;
    e.glitch.scale.set(r * j, r * 0.75, r / j);
    e.glitch.position.y = r * 0.3;
    e.glitch.rotation.y += 0.04;
    if (Math.random() < 0.05) this.effects.fire.add({ x: e.x + (Math.random() - 0.5) * r, y: e.y + Math.random() * r, z: e.z + (Math.random() - 0.5) * r, life: 0.15, s0: 1.4, s1: 0.4, c0: [0.7, 0.4, 1], a: 0.9 });
  }

  // ------------------------------------------------------- notices
  // A notice for one player: shown here if it's ours, or sent to a remote
  // player by the host.
  _notify(owner, text, kind = 'info', key = text, entity = null, cooldown = 3, projectile = null) {
    const p = this.players[owner];
    if (!p || p.ai) return;
    if (this.role === 'client' && owner !== this.local.index) return;
    const now = this.time;
    if (p.noteCd[key] != null && now - p.noteCd[key] < cooldown) return;
    p.noteCd[key] = now;
    if (owner === this.local.index) this.dispatchEvent(new CustomEvent('notify', { detail: { text, kind, entity, projectile } }));
    else if (this.role === 'host') this.outbox?.(owner, { text, kind, entityId: entity?.id ?? null });
  }

  _notifyAll(text, kind) {
    this.dispatchEvent(new CustomEvent('notify', { detail: { text, kind } }));
    if (this.role === 'host') for (const p of this.players) if (p !== this.local && !p.ai) this.outbox?.(p.index, { text, kind });
  }

  // Graphics quality changed: ground markers stand in for real shadows when those are off.
  applyQuality() {
    this.effects.quality = effectsQuality();
    this.world.setQuality?.();
    for (const e of this.entities.values()) {
      if (e.kind === 'unit' && e.shadow) e.shadow.visible = e.domain === 'air' || !QUALITY.shadows;
    }
  }

  dispose() {
    this.scene.remove(this.root);
    this.tsunamis.dispose();
    this.supers.dispose();
    this.effects.dispose();
  }
}

// The match: game state, simulation and scene objects for one battle.
// Everything costs something: units, buildings, every shot and launch, unit
// upkeep and civil services all drain the national stockpiles.
//
// role: 'solo' (vs computer), 'host' (Rivals: runs the simulation for every
// player) or 'client' (Rivals: shows the host's simulation; see net/sync.js).

import * as THREE from 'three';
import { UNITS, PROJECTILES, weaponsOf, abilitiesOf } from '../data/units.js';
import { BUILDINGS, STARTING_BUILDINGS, RESEARCH, researchCost, researchTime } from '../data/buildings.js';
import { NATION_BY_ID, nationProfile } from '../data/nations.js';
import { World, WORLD_SIZE, GRID, applyFogOfWar } from './world.js';
import { getUnitModel, getBuildingModel, makeProjectileModel, makeParachute } from './models.js';
import { drawFlag } from '../flags.js';
import { Effects } from './effects.js';
import { QUALITY } from './scene.js';
import { FogOfWar } from './fog.js';
import { makeRng } from '../util/rng.js';
import { MARKET, TRADE_LOT } from '../data/resources.js';

export const AIR_ALT = { fighter: 30, tanker: 38, aewc: 42, airlifter: 32, drone: 24, stealth_bomber: 40, helicopter: 13 };
const TURN = { ground: 4, sea: 0.9, air: 1.4 };
const HALF = WORLD_SIZE / 2;
export const STOCK_KEYS = ['treasury', 'water', 'food', 'oil', 'minerals'];
const STOCK_NAMES = { treasury: 'Money', water: 'Water', food: 'Food', oil: 'Oil', minerals: 'Minerals' };
// Alert levels by amount, on top of the time-until-empty warnings.
const LOW_STOCK = { treasury: 500, water: 120, food: 120, oil: 120, minerals: 100 };
const CRIT_STOCK = { treasury: 120, water: 35, food: 35, oil: 35, minerals: 25 };
const TRACKED = new Set(['ballistic', 'cruise', 'mirv', 'warhead']);

const ringGeo = new THREE.RingGeometry(0.85, 1, 32).rotateX(-Math.PI / 2);
const shadowGeo = new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2);
const shadowMat = new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.22, depthWrite: false });
const proxyGeo = new THREE.SphereGeometry(1, 8, 6);
const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
const plinthGeo = new THREE.BoxGeometry(1, 1, 1);
const plinthMat = new THREE.MeshLambertMaterial({ color: '#9a978e' });
const blipGeo = new THREE.SphereGeometry(1, 16, 10);
const blipMat = new THREE.MeshBasicMaterial({ color: '#ff4d3d', transparent: true, opacity: 0.22, depthWrite: false });

let nextId = 1;
const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };

export function targetLetter(t) {
  if (t.kind === 'building' || t.domain === 'ground') return 'g';
  return t.domain === 'sea' ? 's' : 'a';
}

// Orders that send units somewhere (used for destination pins).
export const MOVE_ORDERS = new Set(['move', 'amove', 'patrol', 'attack', 'unload', 'airdrop', 'board']);

export class Match extends EventTarget {
  // players: [{ nationId, ai, local, remote, name }]
  constructor({ scene, mode, players, seed, localIndex = 0, role = 'solo', tutorial = false }) {
    super();
    this.scene = scene;
    this.mode = mode;
    this.seed = seed;
    this.role = role;
    this.tutorial = tutorial;
    this.time = 0;
    this.over = false;
    this.winner = null;
    this.paused = false;
    this.rng = makeRng(`match:${seed}`);
    this.players = players.map((p, i) => this._makePlayer(p, i));
    this.world = new World({ players: this.players.map((p) => ({ nation: p.nation, profile: p.profile })), seed, mode });
    this.local = this.players[localIndex];
    this.entities = new Map();
    this.projectiles = [];
    this.pickables = [];
    this.hotspots = new Map();
    this.effects = new Effects(scene);
    this.effects.heightAt = (x, z) => Math.max(0, this.world.height(x, z));
    this.fog = new FogOfWar();
    this.root = new THREE.Group();
    scene.add(this.root);
    this.root.add(this.world.buildMesh());
    this.world.decorate?.(this.root);
    applyFogOfWar(this.world.terrainMaterial, this.fog.texture);
    applyFogOfWar(this.world.waterMaterial, this.fog.texture);
    for (const mt of this.world.decorMaterials || []) applyFogOfWar(mt, this.fog.texture);
    this._sensorTimer = 0;
    this._econTimer = 0;
    this._sepTimer = 0;
    this.outbox = null; // host: (seat, note) => void, set by net/sync.js
    if (role !== 'client') {
      this._setupStart();
      for (const p of this.players) this._economyTick(p, 0);
    } else {
      for (const p of this.players) p.home = { ...this.homeOf(p.index) };
    }
    this._updateSensors();
  }

  get multiplayer() { return this.role !== 'solo'; }

  _makePlayer(p, i) {
    const nation = NATION_BY_ID[p.nationId];
    const profile = nationProfile(nation, this.mode);
    const flag = drawFlag(nation, 128);
    const flagTex = new THREE.CanvasTexture(flag.canvas);
    flagTex.colorSpace = THREE.SRGBColorSpace;
    return {
      index: i, nation, profile, name: p.name || nation.name, ai: !!p.ai, local: !!p.local, remote: !!p.remote, alive: true,
      color: nation.color, flag, flagTex,
      stocks: { ...profile.startStocks }, indices: { ...profile.indices }, indexTarget: { ...profile.indices },
      population: profile.population, stability: 70,
      power: { supply: 0, demand: 0, ratio: 1 }, shortages: new Set(), rates: {}, low: {},
      mods: { build: 1, speed: 1, accuracy: 0.85, heal: 1, eff: 1 },
      upgrades: Object.fromEntries(Object.keys(RESEARCH).map((k) => [k, 0])),
      sensors: [], detected: new Set(), known: new Map(), weariness: 0, outrage: 0,
      stats: { built: 0, lost: 0, kills: 0, launched: 0 }, noteCd: {},
    };
  }

  // ----------------------------------------------------------- setup
  _setupStart() {
    for (const p of this.players) {
      const nat = this.world.nations[p.index];
      const rng = makeRng(this.mode === 'equal' ? `start:${this.seed}` : `start:${this.seed}:${p.index}`);
      const home = this.world.nearestPassable(nat.home.x, nat.home.z, 'ground') || nat.home;
      const capitol = this.spawnBuilding(p.index, 'capitol', home.x, home.z, { constructed: true });
      p.capitolId = capitol.id;
      p.home = { x: home.x, z: home.z };
      STARTING_BUILDINGS.slice(1).forEach((id, k) => {
        const ang = nat.toCentre + Math.PI + (k - 1.5) * 0.9 * (this.mode === 'equal' && p.index % 2 ? -1 : 1);
        const spot = this.findBuildSpot(p.index, id, home, 20, 40, rng, ang);
        if (spot) this.spawnBuilding(p.index, id, spot.x, spot.z, { constructed: true });
      });
      p.profile.startUnits.forEach((uid, k) => {
        const def = UNITS[uid];
        let pos;
        if (def.domain === 'sea') {
          const towards = { x: home.x + Math.cos(nat.toCentre) * 60, z: home.z + Math.sin(nat.toCentre) * 60 };
          pos = this.world.coastNear(towards.x, towards.z) || this.world.coastNear(home.x, home.z);
          if (pos) pos = this.world.nearestPassable(pos.x + Math.cos(nat.toCentre) * 8, pos.z + Math.sin(nat.toCentre) * 8, 'sea') || pos;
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

  homeOf(index) {
    const p = this.players[index];
    if (p.home) return p.home;
    const nat = this.world.nations[index];
    return this.world.nearestPassable(nat.home.x, nat.home.z, 'ground') || nat.home;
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
    for (let a = 0; a <= 8; a++) {
      const px = a === 8 ? x : x + Math.cos((a / 8) * Math.PI * 2) * r * 0.85;
      const pz = a === 8 ? z : z + Math.sin((a / 8) * Math.PI * 2) * r * 0.85;
      if (!this.world.isLand(px, pz)) return { ok: false, reason: 'Needs solid land' };
    }
    if (this.world.ownerAt(x, z) !== owner) return { ok: false, reason: 'Only inside your own territory' };
    if (def.coastal && !this.world.isCoastal(x, z, r)) return { ok: false, reason: 'Must touch the sea' };
    for (const e of this.entities.values()) {
      if (e.kind !== 'building') continue;
      if (Math.hypot(e.x - x, e.z - z) < r + e.radius + 2) return { ok: false, reason: 'Too close to another building' };
    }
    return { ok: true };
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
      dmgMult: (def.fixed ? 1 : dp.dmg) * p.profile.tech, tier,
      weapons: weaponsOf(def).map((w) => ({ ...w, cd: Math.random() })),
      abilities: abilitiesOf(def).map((a) => ({ ...a, cd: 0 })),
      fuel: def.fuel || 0, maxFuel: def.fuel || 0, alt: AIR_ALT[defId] || 0,
      flares: def.flares || 0, maxFlares: def.flares || 0,
      order: null, path: null, targetId: null, targetProjId: null, retarget: Math.random() * 0.4,
      queue: def.airbase ? [] : null, jobs: def.builder ? [] : null,
      cargo: def.cargo ? [] : null, cargoCap: def.cargo || 0, carrier: null,
      radius: (def.size || 1) * (def.domain === 'sea' ? 7.5 : def.domain === 'air' ? 6 : 4),
    };
    e.weapon = e.weapons[0] || null;
    if (e.cargo) e.abilities.push({ id: 'unload', name: 'Land troops', targeted: true, land: true, range: 900, cost: {}, cooldown: 2, cd: 0, desc: 'Sail to the shore and put the troops ashore' });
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
    h = Math.max(h / n, this.world.height(x, z));
    const abilities = abilitiesOf(def).map((a) => ({ ...a, cd: 0 }));
    if (def.nuclear && p.profile.nuclear) abilities.push({ ...def.nuclear, cd: 0 });
    const e = {
      id: this._takeId(opts), owner, kind: 'building', defId, def, domain: 'ground',
      x, z, y: h, heading: 0,
      maxHp: def.hp, hp: opts.constructed ? def.hp : def.hp * 0.2, armor: def.armor, vision: def.vision, radar: def.radar || 0, stealth: 1,
      dmgMult: p.profile.tech,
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
    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    const depth = Math.max(1.5, h - lo + 1.5);
    plinth.scale.set(def.radius * 2 + 1, depth, def.radius * 2 + 1);
    plinth.position.y = -depth / 2 + 0.05;
    obj.add(plinth);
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
    if (e.kind === 'building' && !e.constructed) e.model.scale.y = 0.12 + 0.88 * e.progress;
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
  _units(ids) {
    return ids.map((id) => this.entities.get(id)).filter((e) => e && e.kind === 'unit' && !e.carrier && !e.drop);
  }

  // Move (or attack-move with type 'amove') in a loose formation.
  orderMove(ids, x, z, type = 'move') {
    const units = this._units(ids);
    const cols = Math.ceil(Math.sqrt(units.length));
    let failed = 0;
    units.forEach((e, k) => {
      const spacing = e.domain === 'air' ? 12 : e.domain === 'sea' ? 14 : 6;
      const ox = units.length > 1 ? ((k % cols) - (cols - 1) / 2) * spacing : 0;
      const oz = units.length > 1 ? (Math.floor(k / cols) - (cols - 1) / 2) * spacing : 0;
      const tx = clamp(x + ox, -HALF + 5, HALF - 5), tz = clamp(z + oz, -HALF + 5, HALF - 5);
      e.landed = false;
      e.order = { type, x: tx, z: tz };
      if (!this._routeTo(e, tx, tz)) { e.order = null; failed++; }
    });
    if (failed && units[0]) this._notify(units[0].owner, `${failed > 1 ? `${failed} units` : units[0].def.name} can't reach that spot`, 'warn', 'path');
    return { ok: failed < units.length || !units.length };
  }

  orderAttackMove(ids, x, z) { return this.orderMove(ids, x, z, 'amove'); }

  orderPatrol(ids, x, z) {
    const r = this.orderMove(ids, x, z, 'patrol');
    for (const e of this._units(ids)) if (e.order?.type === 'patrol') Object.assign(e.order, { ax: e.x, az: e.z, bx: e.order.x, bz: e.order.z, leg: 1 });
    return r;
  }

  _routeTo(e, x, z) {
    e.stuck = 0;
    if (e.domain === 'air') { e.path = [{ x, z }]; return true; }
    e.path = this.world.findPath(e, { x, z }, e.domain);
    return !!e.path;
  }

  orderAttack(ids, targetId) {
    const t = this.entities.get(targetId);
    if (!t) return { ok: false };
    for (const e of this._units(ids)) {
      if (e.owner === t.owner) continue;
      if (!e.weapons.length) { this.orderMove([e.id], t.x, t.z); continue; }
      if (!e.weapons.some((w) => w.targets.includes(targetLetter(t)))) {
        // Can't hit this type: advance on its position and fight what's there.
        this.orderMove([e.id], t.x, t.z, 'amove');
        this._notify(e.owner, `${e.def.name} can't hit a ${t.def.name.toLowerCase()}: advancing to attack what it can`, 'warn', 'cant-hit');
        continue;
      }
      e.order = { type: 'attack', targetId, lx: t.x, lz: t.z, x: t.x, z: t.z };
      e.landed = false;
      e.path = null;
      e.repath = 0;
    }
    return { ok: true };
  }

  // Builders keep a list of jobs: a new site joins the list while they work.
  orderBuild(builderId, defId, x, z) {
    const b = this.entities.get(builderId);
    if (!b || !b.def.builder || b.carrier) return { ok: false, reason: 'Select a builder' };
    const p = this.players[b.owner];
    const check = this.canPlace(b.owner, defId, x, z);
    if (!check.ok) return check;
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
    if (!b || !t || !b.def.builder || t.owner !== b.owner || t.kind !== 'building') return { ok: false };
    this._assignJob(b, t.id, append);
    return { ok: true };
  }

  _busy(b) { return b.order && (b.order.type === 'build' || b.order.type === 'repair'); }

  _assignJob(b, buildingId, append) {
    if (append && this._busy(b) && b.order.buildingId !== buildingId) {
      if (!b.jobs.includes(buildingId)) b.jobs.push(buildingId);
      return true;
    }
    const t = this.entities.get(buildingId);
    b.order = { type: t.constructed ? 'repair' : 'build', buildingId, x: t.x, z: t.z };
    b.jobs = b.jobs.filter((id) => id !== buildingId);
    b.path = this.world.findPath(b, t, 'ground');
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
      if (t && !t.dead && t.owner === b.owner && (!t.constructed || t.hp < t.maxHp)) { this._assignJob(b, id, false); return; }
    }
    const taken = new Set();
    for (const u of this.entities.values()) if (u !== b && u.def.builder && u.owner === b.owner && u.order?.buildingId) taken.add(u.order.buildingId);
    let best = null, bd = 260 * 260;
    for (const t of this.entities.values()) {
      if (t.owner !== b.owner || t.kind !== 'building' || taken.has(t.id)) continue;
      if (t.constructed && t.hp >= t.maxHp * 0.92) continue;
      const d = dist2(b, t) * (t.constructed ? 1.3 : 1);
      if (d < bd) { bd = d; best = t; }
    }
    if (best) this._assignJob(b, best.id, false);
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
    const cost = this.unitCost(b.owner, defId);
    if (!this.canAfford(p, cost)) return { ok: false, reason: `Not enough ${this.missing(p, cost)}` };
    this.pay(p, cost);
    b.queue.push({ defId, t: 0, total: def.build, cost });
    return { ok: true };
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

  useAbility(entityId, abilityId, point) {
    const e = this.entities.get(entityId);
    if (!e) return { ok: false };
    const ab = this.abilityFor(e, abilityId);
    const p = this.players[e.owner];
    if (!ab || ab.locked) return { ok: false, reason: 'Not available' };
    if (e.kind === 'building' && !e.constructed) return { ok: false, reason: 'Still under construction' };
    if (ab.cd > 0) return { ok: false, reason: `Ready in ${Math.ceil(ab.cd)}s` };
    if (!this.canAfford(p, ab.cost)) return { ok: false, reason: `Not enough ${this.missing(p, ab.cost)}` };
    if (ab.surfaced && e.dived) return { ok: false, reason: 'Surface first to launch missiles' };
    if (ab.targeted) {
      if (!point) return { ok: false, reason: 'Pick a target' };
      if (Math.hypot(point.x - e.x, point.z - e.z) > ab.range) return { ok: false, reason: 'Out of range' };
      if (ab.land && !this.world.isLand(point.x, point.z)) {
        const near = this.world.nearestPassable(point.x, point.z, 'ground', 8);
        if (!near) return { ok: false, reason: 'Pick a spot on land' };
        point = near;
      }
      if (ab.sea && !this.world.isSea(point.x, point.z)) return { ok: false, reason: 'Torpedoes need a target at sea' };
    }
    if (ab.id === 'unload' && !e.cargo.length) return { ok: false, reason: 'No troops on board' };
    this.pay(p, ab.cost);
    ab.cd = ab.cooldown || 0;
    const from = new THREE.Vector3(e.x, e.y + 3, e.z);
    const ground = (pt) => new THREE.Vector3(pt.x, Math.max(0, this.world.height(pt.x, pt.z)), pt.z);
    switch (ab.id) {
      case 'ballistic':
      case 'slbm':
      case 'nuclear':
      case 'mirv': {
        if (ab.id === 'slbm') from.y = 0;
        const pr = this.spawnProjectile({
          kind: ab.id === 'mirv' ? 'mirv' : 'ballistic', owner: e.owner, from, to: ground(point),
          dmg: ab.dmg * (ab.id === 'nuclear' ? 1 : e.dmgMult), splash: ab.splash, nuclear: ab.id === 'nuclear', sourceId: e.id,
          warheads: ab.warheads, spread: ab.spread,
        });
        p.stats.launched++;
        if (ab.id === 'nuclear') {
          p.outrage += ab.stabilityHit;
          for (const o of this.players) if (o !== p) o.outrage += 8;
          this._notifyAll(`${p.nation.name} launched a nuclear missile`, 'alert');
          this._evacuate(e.owner, point, ab.splash);
        } else this._notify(e.owner, ab.id === 'mirv' ? 'MIRV missile launched: 6 warheads' : 'Ballistic missile launched', 'info');
        return { ok: true, projectile: pr };
      }
      case 'cruise': {
        const pr = this.spawnProjectile({
          kind: 'cruise', owner: e.owner, from: new THREE.Vector3(e.x, 1, e.z), to: ground(point),
          dmg: ab.dmg * e.dmgMult, splash: ab.splash, sourceId: e.id,
        });
        return { ok: true, projectile: pr };
      }
      case 'torpedo': {
        let target = null, bd = 30 * 30;
        for (const t of this.entities.values()) {
          if (t.owner === e.owner || t.domain !== 'sea' || !this.isVisibleTo(p, t)) continue;
          const d = (t.x - point.x) ** 2 + (t.z - point.z) ** 2;
          if (d < bd) { bd = d; target = t; }
        }
        const pr = this.spawnProjectile({
          kind: 'torpedo', owner: e.owner, from: new THREE.Vector3(e.x, -0.6, e.z), to: new THREE.Vector3(point.x, -0.6, point.z),
          targetId: target?.id ?? null, dmg: ab.dmg * e.dmgMult, splash: ab.splash, sourceId: e.id, heavy: true,
        });
        return { ok: true, projectile: pr };
      }
      case 'dive':
        e.dived = !e.dived;
        e.stealth = e.dived ? 0.1 : (e.def.stealth ?? 1);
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
        e.landed = false;
        this._notify(e.owner, `${e.def.name} heading for the drop zone`, 'info', 'airdrop');
        return { ok: true };
      case 'unload': {
        const shore = this.world.coastNear(point.x, point.z);
        if (!shore) { ab.cd = 0; return { ok: false, reason: 'No shore near that spot' }; }
        e.order = { type: 'unload', x: point.x, z: point.z, sx: shore.x, sz: shore.z };
        if (!this._routeTo(e, shore.x, shore.z)) { e.order = null; return { ok: false, reason: "The ship can't reach that shore" }; }
        return { ok: true };
      }
    }
    return { ok: true };
  }

  // Our own units leave the blast zone of our nuclear strike.
  _evacuate(owner, point, radius) {
    const safe = radius * 1.5 + 25;
    let n = 0;
    for (const u of this.entities.values()) {
      if (u.owner !== owner || u.kind !== 'unit' || u.carrier) continue;
      const dx = u.x - point.x, dz = u.z - point.z, d = Math.hypot(dx, dz);
      if (d > radius * 1.35) continue;
      const ang = d > 1 ? Math.atan2(dz, dx) : this.rng.next() * Math.PI * 2;
      let tx = point.x + Math.cos(ang) * safe, tz = point.z + Math.sin(ang) * safe;
      if (u.domain !== 'air') {
        const spot = this.world.nearestPassable(tx, tz, u.domain, 30);
        if (spot) { tx = spot.x; tz = spot.z; }
      }
      u.order = { type: 'move', x: tx, z: tz, evac: true };
      if (!this._routeTo(u, tx, tz)) { u.order = { type: 'move', x: tx, z: tz, evac: true }; u.path = [{ x: tx, z: tz }]; }
      n++;
    }
    if (n) this._notify(owner, `${n} of our units are clearing the blast zone`, 'warn', 'evac');
  }

  // Sell (lots > 0) or buy (lots < 0) a resource on the world market.
  trade(index, resource, lots) {
    const p = this.players[index];
    const price = MARKET[resource];
    if (!price || !p.alive) return { ok: false };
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
    return { ok: true };
  }

  surrender(index) {
    this._eliminate(index, null, 'surrendered');
    return { ok: true };
  }

  // ------------------------------------------------------- projectiles
  spawnProjectile({ kind, owner, from, to, targetId = null, targetProjId = null, dmg, splash = 0, nuclear = false, sourceId = null, warheads = 0, spread = 0, heavy = false, id = null }) {
    const spec = PROJECTILES[kind];
    const p = this.players[owner];
    const obj = makeProjectileModel(nuclear ? 'nuclear' : kind === 'mirv' ? 'mirv' : kind, p.color);
    obj.position.copy(from);
    this.root.add(obj);
    const dist = from.distanceTo(to);
    const slow = kind === 'ballistic' || kind === 'mirv' ? 0.7 : 1;
    const pr = {
      id: id ?? nextId++, owner, kind, nuclear, obj, alive: true, sourceId, warheads, spread, heavy,
      from: from.clone(), to: to.clone(), pos: from.clone(), prev: from.clone(),
      targetId, targetProjId, dmg, splash, speed: spec.speed * slow,
      t: 0, T: Math.max(0.25, dist / spec.speed / slow), arcH: dist * (spec.arc || 0),
      interceptable: spec.interceptable || null, interceptor: !!spec.interceptor, camera: !!spec.camera,
      seenBy: new Set([owner]), track: new Map([[owner, 2]]), vy: 0,
      jx: (Math.random() - 0.5) * 40, jz: (Math.random() - 0.5) * 40,
      name: nuclear ? 'Nuclear missile' : { ballistic: 'Ballistic missile', mirv: 'MIRV missile', warhead: 'Warhead', cruise: 'Cruise missile', sam: 'SAM', abm: 'ABM interceptor', torpedo: heavy ? 'Heavy torpedo' : 'Torpedo', bomb: 'Bomb', rocket: 'Rocket', missile: 'Missile', shell: 'Shell' }[kind],
    };
    if (id != null) nextId = Math.max(nextId, id + 1);
    if (['missile', 'ballistic', 'mirv', 'cruise', 'sam', 'abm', 'rocket', 'warhead'].includes(kind)) {
      pr.trail = this.effects.trail(obj, kind, nuclear);
    }
    if (['ballistic', 'mirv', 'cruise', 'sam', 'abm', 'missile', 'rocket'].includes(kind)) this.effects.launch(from, kind, nuclear);
    if (kind === 'bomb') this.effects._fx('bomb', from.x, from.y, from.z, 1);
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
        pr.vy -= 30 * dt;
        const d = new THREE.Vector3(pr.to.x - pr.pos.x, 0, pr.to.z - pr.pos.z);
        if (d.length() > 0.5) pr.pos.add(d.normalize().multiplyScalar(Math.min(d.length(), pr.speed * 0.6 * dt)));
        pr.pos.y += pr.vy * dt;
        if (pr.pos.y <= Math.max(0, this.world.height(pr.pos.x, pr.pos.z))) { this._impact(pr); continue; }
      } else {
        pr.t += dt / pr.T;
        const t = Math.min(1, pr.t);
        pr.pos.lerpVectors(pr.from, pr.to, t);
        pr.pos.y += 4 * pr.arcH * t * (1 - t);
        if (pr.kind === 'mirv' && pr.t >= 0.74 && !client) { this._splitMirv(pr); continue; }
        if (pr.t >= 1) { this._impact(pr); continue; }
      }
      const dir = pr.pos.clone().sub(pr.prev);
      pr.obj.position.copy(pr.pos);
      if (dir.lengthSq() > 1e-6) {
        dir.normalize();
        pr.obj.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), dir);
      }
    }
    this.projectiles = this.projectiles.filter((p) => p.alive);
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
    if (pr.blip) { this.root.remove(pr.blip); pr.blip = null; }
    this.dispatchEvent(new CustomEvent('projectile-end', { detail: pr }));
  }

  _impact(pr) {
    this._removeProjectile(pr);
    if (this.role === 'client') return; // the host decides what was hit
    const owner = this.players[pr.owner];
    if (pr.interceptor) {
      const tProj = pr.targetProjId ? this.projectiles.find((q) => q.id === pr.targetProjId && q.alive) : null;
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
      if (t && !t.dead && pr.pos.distanceTo(new THREE.Vector3(t.x, t.y, t.z)) < 8) this.damage(t, pr.dmg, pr.owner);
      this.effects.explosion(pr.pos.x, pr.pos.y, pr.pos.z, 2, '#ffd27a');
      return;
    }
    const p = pr.pos;
    if (pr.decoyed) { this.effects.explosion(p.x, Math.max(0.5, p.y), p.z, 2, '#ffd27a'); return; }
    if (pr.nuclear) {
      // A nuclear blast spares nobody: every unit, ship, aircraft and building
      // in the area is hit, our own included.
      for (const t of [...this.entities.values()]) {
        if (t.dead || t.carrier) continue;
        const d = Math.hypot(t.x - p.x, t.z - p.z);
        const reach = pr.splash + (t.radius || 2) * 0.6;
        if (d < reach) this.damage(t, pr.dmg * (1 - 0.55 * (d / reach)), pr.owner, true);
        else if (d < reach * 1.6) this.damage(t, pr.dmg * 0.08, pr.owner, true);
      }
      this.effects.nuke(p.x, Math.max(0, p.y), p.z, pr.splash);
      this._heat(p.x, p.z, 4000, pr.owner, null);
      return;
    }
    if (pr.splash) {
      for (const t of [...this.entities.values()]) {
        if (t.dead || t.domain === 'air' || t.carrier) continue;
        if (t.owner === pr.owner) continue;
        const d = Math.hypot(t.x - p.x, t.z - p.z);
        const reach = pr.splash + (t.radius || 2) * 0.6;
        if (d < reach) this.damage(t, pr.dmg * (1 - 0.6 * (d / reach)), pr.owner);
      }
    } else if (pr.targetId) {
      const t = this.entities.get(pr.targetId);
      if (t && !t.dead && Math.hypot(t.x - p.x, t.z - p.z) < 4 + (t.radius || 2)) this.damage(t, pr.dmg, pr.owner);
    }
    const size = clamp(1.5 + pr.dmg / 70, 1.5, 12);
    if (p.y < 0.6 && this.world.height(p.x, p.z) < 0) this.effects.splash(p.x, p.z, size);
    else this.effects.explosion(p.x, Math.max(0.5, p.y), p.z, size);
  }

  // ------------------------------------------------------- combat
  damage(t, amount, by, nuclear = false) {
    if (t.dead) return;
    let dealt = amount * (1 - t.armor);
    if (t.kind === 'unit') dealt *= 1 - 0.1 * (this.players[t.owner]?.upgrades.armor || 0);
    t.hp -= dealt;
    t.lastHit = this.time;
    this._heat(t.x, t.z, dealt, by, t.owner);
    if (!nuclear || t.owner !== by) this._notify(t.owner, t.kind === 'building' ? `${t.def.name} under attack` : 'Our forces are under attack', 'warn', `attacked-${t.kind}`, t, 8);
    if (t.hp <= 0) { this.kill(t, by); return; }
    if (t.kind === 'building' && t.constructed) this._callRepair(t);
  }

  // The builder nearest to a damaged building heads over to repair it.
  _callRepair(t) {
    if (t.repairCall && this.time - t.repairCall < 6) return;
    t.repairCall = this.time;
    let best = null, bd = 320 * 320;
    for (const u of this.entities.values()) {
      if (!u.def.builder || u.owner !== t.owner || u.carrier) continue;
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
    if (e.cargo) for (const id of e.cargo) { const c = this.entities.get(id); if (c) this.kill(c, by); }
    this._remove(e);
    if (by != null && this.players[by] && by !== e.owner) this.players[by].stats.kills++;
    const owner = this.players[e.owner];
    owner.stats.lost++;
    owner.weariness += e.kind === 'building' ? 4 : 1.5;
    this.dispatchEvent(new CustomEvent('death', { detail: e }));
    if (e.defId === 'capitol') this._eliminate(e.owner, by, 'capitol');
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
    for (const e of [...this.entities.values()]) if (e.owner === index) this.kill(e, null);
    const msg = reason === 'surrendered' ? `${p.nation.name} surrendered` : `${p.nation.name} has fallen`;
    this._notifyAll(msg, 'alert');
    const alive = this.players.filter((q) => q.alive);
    if (alive.length <= 1 || (this.role === 'solo' && !this.local.alive)) {
      this.over = true;
      this.winner = alive.length === 1 ? alive[0] : null;
      this.fog.revealAll = true;
      this.dispatchEvent(new CustomEvent('end', { detail: { winner: this.winner, localWon: this.winner === this.local, reason } }));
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
    if (t.kind === 'building') return p.known.has(t.id);
    return p.detected.has(t.id);
  }

  _acquire(e) {
    const p = this.players[e.owner];
    e.targetProjId = null;
    // interceptor weapons: incoming missiles first
    const icpt = e.weapons.filter((w) => w.targets.includes('m') || w.targets.includes('b'));
    for (const w of icpt) {
      const range = this.rangeOf(e, w);
      let best = null, bd = range * range;
      for (const pr of this.projectiles) {
        if (!pr.alive || pr.owner === e.owner || !pr.interceptable || !w.targets.includes(pr.interceptable) || !(pr.track.get(e.owner) >= 1)) continue;
        if (!w.ciws && this.projectiles.some((q) => q.alive && q.targetProjId === pr.id && q.owner === e.owner)) continue; // already engaged
        const d = (pr.pos.x - e.x) ** 2 + (pr.pos.z - e.z) ** 2 + (pr.pos.y - e.y) ** 2 * 0.3;
        if (d < bd) { bd = d; best = pr; }
      }
      w.pid = best ? best.id : null;
      if (best) e.targetProjId = best.id;
    }
    // ordered target
    let ordered = null;
    if (e.order?.type === 'attack') {
      const t = this.entities.get(e.order.targetId);
      if (!t || t.dead) { e.order = null; }
      else if (this.isVisibleTo(p, t)) { ordered = t; e.order.lx = t.x; e.order.lz = t.z; }
    }
    const idle = (!e.order || e.order.type === 'amove' || e.order.type === 'patrol') && e.kind === 'unit';
    const reach = idle ? Math.max(this.maxRange(e), e.vision * 1.2) : this.maxRange(e) * 1.05;
    let best = null, bd = reach * reach;
    const perWeapon = e.weapons.map(() => ({ t: null, d: Infinity }));
    for (const t of this.entities.values()) {
      if (t.owner === e.owner || t.dead || t.carrier || !this.isVisibleTo(p, t)) continue;
      const letter = targetLetter(t);
      let d = dist2(e, t);
      if (t.kind === 'building') d *= 1.4; // prefer units
      let any = false;
      e.weapons.forEach((w, i) => {
        if (!w.targets.includes(letter)) return;
        any = true;
        const r = this.rangeOf(e, w) + (t.radius || 0) * 0.5;
        if (d < r * r * 1.4 && d < perWeapon[i].d) perWeapon[i] = { t, d };
      });
      if (any && d < bd) { bd = d; best = t; }
    }
    e.weapons.forEach((w, i) => {
      w.tid = ordered && w.targets.includes(targetLetter(ordered)) ? ordered.id : perWeapon[i].t?.id ?? null;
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
    const p = this.players[e.owner];
    let tp = null, tEnt = null, tProj = null;
    if (w.pid) {
      tProj = this.projectiles.find((q) => q.id === w.pid && q.alive);
      if (tProj) tp = tProj.pos;
    }
    if (!tp && w.tid) {
      tEnt = this.entities.get(w.tid);
      if (tEnt && !tEnt.dead && !tEnt.carrier) tp = new THREE.Vector3(tEnt.x, (tEnt.landed ? Math.max(0, this.world.height(tEnt.x, tEnt.z)) + 2 : tEnt.y) + 1, tEnt.z);
      else tEnt = null;
    }
    if (!tp) return;
    const range = this.rangeOf(e, w);
    const horiz = Math.hypot(tp.x - e.x, tp.z - e.z);
    if (horiz > range + (tEnt?.radius || 0) * 0.5 || (w.minRange && horiz < w.minRange)) return;
    e.aim = tp;
    if (!this.canAfford(p, w.shotCost)) {
      w.cd = 1.5;
      this._notify(e.owner, 'Treasury empty: weapons are holding fire', 'warn', 'ammo', null, 12);
      return;
    }
    this.pay(p, w.shotCost);
    w.cd = 1 / w.rof;
    const spec = PROJECTILES[w.kind];
    const muzzle = new THREE.Vector3(e.x, e.y + (e.domain === 'air' ? 0 : e.domain === 'sea' ? 2.5 : 1.8), e.z);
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
      this.effects.tracer(muzzle, hitPoint, w.kind === 'flak' ? '#ffc078' : '#ffe08a', w.kind);
      return;
    }
    if (w.stick) {
      // a stick of bombs in a row along the flight path, centred on the target
      const dx = Math.cos(e.heading), dz = Math.sin(e.heading);
      e.stick = { left: w.stick, t: 0, dmg, splash: w.splash || 0, pts: [] };
      for (let k = 0; k < w.stick; k++) e.stick.pts.push({ x: tp.x + dx * (k - (w.stick - 1) / 2) * 7, z: tp.z + dz * (k - (w.stick - 1) / 2) * 7 });
      return;
    }
    const salvo = w.salvo || 1;
    for (let i = 0; i < salvo; i++) {
      const to = tp.clone();
      if (salvo > 1 && w.kind === 'rocket') to.add(new THREE.Vector3((Math.random() - 0.5) * 8, 0, (Math.random() - 0.5) * 8));
      if (w.kind === 'bomb') muzzle.y = e.y - 1;
      this.spawnProjectile({
        kind: w.kind, owner: e.owner, from: muzzle.clone().add(new THREE.Vector3(0, i * 0.4, (i - (salvo - 1) / 2) * 0.8)), to,
        targetId: tEnt ? tEnt.id : null, targetProjId: tProj ? tProj.id : null,
        dmg, splash: w.splash || 0, sourceId: e.id,
      });
    }
    if (w.kind === 'shell') this.effects.muzzle(muzzle, 1, 'shell');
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
    if (this.over || this.paused) { this._updateVisuals(dt); this.effects.update(dt); return; }
    this.time += dt;
    this._sensorTimer -= dt;
    if (this._sensorTimer <= 0) { this._sensorTimer = 0.25; this._updateSensors(); }
    this._econTimer += dt;
    while (this._econTimer >= 1) {
      this._econTimer -= 1;
      for (const p of this.players) if (p.alive) this._economyTick(p, 1);
    }
    for (const e of [...this.entities.values()]) {
      if (e.dead) continue;
      if (e.kind === 'building') this._updateBuilding(e, dt);
      else this._updateUnit(e, dt);
    }
    this._sepTimer -= dt;
    if (this._sepTimer <= 0) { this._sepTimer = 0.1; this._separate(); }
    this._updateProjectiles(dt);
    this._updateHotspots(dt);
    this._updateVisuals(dt);
    this.effects.update(dt); // last, so trails start at this frame's positions
  }

  // Rivals client: positions come from the host; only visuals run here.
  _clientUpdate(dt) {
    this.net?.update(dt);
    if (!this.over) this.time += dt;
    this._sensorTimer -= dt;
    if (this._sensorTimer <= 0) { this._sensorTimer = 0.25; this._updateSensors(); }
    for (const e of this.entities.values()) if (e.drop) this._dropVisual(e, dt);
    this._updateProjectiles(dt);
    this._updateHotspots(dt);
    this._updateVisuals(dt);
  }

  _tickAbilities(e, dt) {
    for (const a of e.abilities) if (a.cd > 0) a.cd = Math.max(0, a.cd - dt);
  }

  _updateBuilding(e, dt) {
    if (!e.constructed) return;
    const p = this.players[e.owner];
    this._tickAbilities(e, dt);
    if (e.queue.length) this._produce(e, dt, p);
    if (e.weapons.length) {
      e.retarget -= dt;
      if (e.retarget <= 0) { e.retarget = 0.3; this._acquire(e); }
      this._fireAll(e, dt);
    }
    if (e.defId === 'hospital' && p.upgrades.medicine) this._hospitalCare(e, dt, p);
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
    q.t += dt * (q.research ? 0.6 + 0.4 * p.mods.build : p.mods.build);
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
    if (def.domain === 'sea') pos = this.world.coastNear(e.x, e.z);
    else if (def.domain === 'air') pos = { x: e.x, z: e.z };
    else pos = this.world.nearestPassable(e.x + Math.cos(e.heading) * (e.radius + 4), e.z + Math.sin(e.heading) * (e.radius + 4), 'ground');
    if (!pos) return;
    const u = this.spawnUnit(e.owner, q.defId, pos.x, pos.z, { heading: e.heading });
    if (e.rally) this.orderMove([u.id], e.rally.x, e.rally.z);
    this.dispatchEvent(new CustomEvent('produced', { detail: u }));
    this._notify(e.owner, `${def.name} ready`, 'good', 'ready', u, 5);
  }

  _updateUnit(e, dt) {
    if (e.carrier) return;
    const p = this.players[e.owner];
    if (e.drop) { this._updateDrop(e, dt); return; }
    this._tickAbilities(e, dt);
    if (e.queue && e.queue.length) this._produce(e, dt, p);
    if (e.def.builder) this._updateBuilder(e, dt, p);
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
    if (!o || (o.type !== 'build' && o.type !== 'repair')) { e.working = false; return; }
    const b = this.entities.get(o.buildingId);
    if (!b || b.dead) { this._nextJob(e); return; }
    const d = Math.hypot(b.x - e.x, b.z - e.z);
    if (d > b.radius + 5) { e.working = false; return; } // _move walks there
    e.path = null;
    e.working = true;
    if (o.type === 'build') {
      b.progress = Math.min(1, b.progress + (dt / b.def.build) * p.mods.build);
      b.hp = Math.max(b.hp, b.maxHp * (0.2 + 0.8 * b.progress));
      if (b.progress >= 1) {
        b.constructed = true;
        b.hp = b.maxHp;
        b.model.scale.y = 1;
        this.dispatchEvent(new CustomEvent('constructed', { detail: b }));
        this._notify(e.owner, `${b.def.name} complete`, 'good', `built-${b.defId}`, b, 1);
        this._nextJob(e);
      }
    } else {
      if (b.hp >= b.maxHp || p.stocks.treasury < 1) { this._nextJob(e); return; }
      b.hp = Math.min(b.maxHp, b.hp + 30 * dt * p.mods.build * (1 + 0.4 * p.upgrades.repair));
      p.stocks.treasury -= 1.2 * dt;
    }
  }

  _updateFuel(e, dt, p) {
    if (e.landed) {
      const base = this._nearestAirbase(e);
      if (base) { e.x = base.x; e.z = base.z; }
      if (p.stocks.oil > 0) {
        const fast = 1 + 0.35 * p.upgrades.repair;
        e.fuel = Math.min(e.maxFuel, e.fuel + (e.maxFuel / 6) * dt * fast);
        p.stocks.oil -= 0.6 * dt;
        e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.05 * dt * fast);
      }
      if (e.fuel >= e.maxFuel) { e.landed = false; e.order = null; e.flares = e.maxFlares; }
      return true;
    }
    e.fuel -= dt;
    if (e.fuel <= 0) {
      this._notify(e.owner, `${e.def.name} ran out of fuel and crashed`, 'warn', 'crash');
      this.kill(e, null);
      return false;
    }
    if (e.fuel < e.maxFuel * 0.22 && e.order?.type !== 'rtb' && e.order?.type !== 'kamikaze') {
      const base = this._nearestAirbase(e);
      if (base) {
        e.order = { type: 'rtb', baseId: base.id };
        this._notify(e.owner, `${e.def.name} low on fuel, returning to base`, 'info', 'rtb', e, 6);
      }
    }
    return true;
  }

  _nearestAirbase(e) {
    let best = null, bd = Infinity;
    for (const b of this.entities.values()) {
      if (b.owner !== e.owner || !b.def.airbase || b.carrier || (b.kind === 'building' && !b.constructed)) continue;
      if (b.kind === 'unit' && e.defId !== 'fighter' && e.defId !== 'helicopter' && e.defId !== 'drone') continue;
      const d = dist2(e, b);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  _heal(e, dt, p) {
    const h = e.def.heal;
    let any = false;
    const boost = 1 + 0.3 * p.upgrades.medicine;
    for (const t of this.entities.values()) {
      if (t.owner !== e.owner || t === e || t.kind !== 'unit' || t.domain !== h.domains || t.hp >= t.maxHp || t.carrier) continue;
      if (dist2(e, t) > h.radius * h.radius) continue;
      t.hp = Math.min(t.maxHp, t.hp + h.rate * dt * p.mods.heal * boost);
      any = true;
    }
    if (any) p.stocks.treasury -= 0.4 * dt;
  }

  _refuelOthers(e, dt, p) {
    for (const t of this.entities.values()) {
      if (t.owner !== e.owner || t === e || t.domain !== 'air' || t.fuel >= t.maxFuel) continue;
      if (dist2(e, t) > e.def.refuel.radius ** 2) continue;
      t.fuel = Math.min(t.maxFuel, t.fuel + e.def.refuel.rate * dt);
      if (t.fuel >= t.maxFuel) t.flares = t.maxFlares;
      if (t.order?.type === 'rtb' && t.fuel > t.maxFuel * 0.5) t.order = null;
    }
    e.fuel = Math.max(1, e.fuel - dt * 0.2);
  }

  // ---- paratroopers
  _startDrop(e, fromY) {
    e.drop = { vy: -7 };
    e.y = fromY;
    const chute = makeParachute(this.players[e.owner].color);
    chute.position.y = 4.5;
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
    for (const t of this.entities.values()) {
      if (t.owner === e.owner || t.dead || t.carrier || t.domain === 'air' || !this.isVisibleTo(p, t)) continue;
      const d = dist2(e, t);
      if (d < bd) { bd = d; best = t; }
    }
    if (!best) return;
    e.kamikaze = true;
    e.order = { type: 'kamikaze', targetId: best.id, x: best.x, z: best.z };
    this._notify(e.owner, `Damaged drone diving into the enemy ${best.def.name.toLowerCase()}`, 'info', 'kamikaze', e, 4);
  }

  _kamikazeHit(e) {
    const k = e.def.kamikaze;
    for (const t of [...this.entities.values()]) {
      if (t.dead || t.owner === e.owner || t.domain === 'air' || t.carrier) continue;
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
        if (!e.path) { if (!this._routeTo(e, o.x, o.z)) { e.order = null; break; } }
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
      case 'rtb': {
        const b = this.entities.get(o.baseId);
        if (!b || b.dead) { e.order = null; break; }
        dest = { x: b.x, z: b.z };
        if (Math.hypot(b.x - e.x, b.z - e.z) < 8) { e.landed = true; e.order = { type: 'rtb', baseId: b.id }; return; }
        break;
      }
      case 'build':
      case 'repair': {
        const b = this.entities.get(o.buildingId);
        if (b && Math.hypot(b.x - e.x, b.z - e.z) > b.radius + 5) {
          if (!e.path || !e.path.length) e.path = this.world.findPath(e, b, 'ground') || [];
          dest = e.path[0];
          if (!dest) this._nextJob(e);
        }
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
        e.alt = Math.max(1, Math.min(AIR_ALT[e.defId], d * 0.35));
        if (d < 6) { this._kamikazeHit(e); return; }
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
    let speed = e.speed * p.mods.speed * (oilShort ? 0.5 : 1);
    if (e.dived) speed *= 0.7;
    e.moving = false;

    if (air) return e.def.hover ? this._hover(e, dt, dest, speed) : this._fly(e, dt, dest, speed, e.order);
    if (!dest) { this._settle(e); return; }
    const dist = Math.hypot(dest.x - e.x, dest.z - e.z);
    const arrive = e.domain === 'sea' ? 5 : 1.6;
    if (dist < arrive) {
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
          const end = o.type === 'unload' ? { x: o.sx, z: o.sz } : { x: o.x, z: o.z };
          e.path = this.world.findPath(e, end, e.domain);
          if (!e.path || e.blocked > 6) { this._notify(e.owner, `${e.def.name} is blocked`, 'warn', 'blocked', e, 8); e.order = null; e.path = null; e.blocked = 0; }
        } else e.path = null;
      }
    }
    this._settle(e);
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
    let v = speed * dt * (e.domain === 'sea' ? 0.35 + 0.65 * Math.max(0, facing) : facing > 0.5 ? 1 : 0.15);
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
      if (tryMove(desired + off)) { if (e.domain === 'sea') e.heading += clamp(angDiff(e.heading, desired + off), -turn, turn); return true; }
    }
    return false;
  }

  _settle(e) {
    if (e.domain === 'ground') e.y = this.world.height(e.x, e.z);
    else if (e.domain === 'sea') e.y = (e.dived ? -1.6 : 0) + Math.sin(this.time * 1.3 + e.id) * 0.15;
  }

  _fly(e, dt, dest, speed, o) {
    const turnRate = TURN.air * (e.defId === 'fighter' || e.defId === 'drone' ? 1.3 : 0.8);
    let desired;
    if (dest) {
      const dx = dest.x - e.x, dz = dest.z - e.z;
      const dist = Math.hypot(dx, dz);
      if ((o?.type === 'move' || o?.type === 'amove') && dist < 14) e.order = null;
      if (o?.type === 'patrol' && dist < 14) this._arrived(e);
      desired = Math.atan2(dz, dx);
      if (dist < 6 && o?.type === 'attack') desired = e.heading + 0.6; // overshoot, then come round
    } else {
      desired = e.heading + 0.9; // loiter in a circle
    }
    const diff = angDiff(e.heading, desired);
    const turn = clamp(diff, -turnRate * dt, turnRate * dt);
    e.heading += turn;
    e.bank += ((-turn / (turnRate * dt || 1)) * 0.5 - e.bank) * Math.min(1, dt * 3);
    e.x = clamp(e.x + Math.cos(e.heading) * speed * dt, -HALF + 4, HALF - 4);
    e.z = clamp(e.z + Math.sin(e.heading) * speed * dt, -HALF + 4, HALF - 4);
    const want = Math.max(0, this.world.height(e.x, e.z)) + e.alt;
    e.y += (want - e.y) * Math.min(1, dt * (e.order?.type === 'kamikaze' ? 3 : 1.5));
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
    const list = [...this.entities.values()].filter((e) => e.kind === 'unit' && e.domain !== 'air' && !e.carrier && !e.drop);
    for (let a = 0; a < list.length; a++) {
      const A = list[a];
      for (let b = a + 1; b < list.length; b++) {
        const B = list[b];
        if (A.domain !== B.domain) continue;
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
      if (A.domain === 'ground') {
        for (const b of this.entities.values()) {
          if (b.kind !== 'building') continue;
          const dx = A.x - b.x, dz = A.z - b.z, d = Math.hypot(dx, dz), min = b.radius + 1.5;
          if (d < min && d > 1e-3 && !(A.order?.buildingId === b.id)) this._nudge(A, (dx / d) * (min - d) * 0.3, (dz / d) * (min - d) * 0.3);
        }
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
  _updateSensors() {
    for (const p of this.players) {
      if (!p.alive) { p.sensors = []; continue; }
      if (this.role === 'client' && p !== this.local) continue;
      p.sensors = [];
      for (const e of this.entities.values()) {
        if (e.owner !== p.index || e.carrier || (e.kind === 'building' && !e.constructed)) continue;
        p.sensors.push({ x: e.x, z: e.z, v: e.vision, r: e.dived ? 0 : e.radar, scout: !!e.def.scout });
      }
      p.detected.clear();
      for (const e of this.entities.values()) {
        if (e.owner === p.index || e.carrier) continue;
        if (this._detects(p, e)) {
          p.detected.add(e.id);
          if (e.kind === 'building' && !p.known.has(e.id)) {
            p.known.set(e.id, { x: e.x, z: e.z, defId: e.defId, owner: e.owner });
            if (e.hidden) this._notify(p.index, 'Scouts found a secret missile base', 'good', `found-${e.id}`, e);
          }
        }
      }
    }
    for (const pr of this.projectiles) if (pr.alive && pr.interceptable) this._trackProjectile(pr);
    this.fog.update(this.local.sensors);
  }

  _detects(p, e) {
    if (e.kind === 'building' && e.hidden) {
      for (const s of p.sensors) if ((s.x - e.x) ** 2 + (s.z - e.z) ** 2 < (s.scout ? 28 : 12) ** 2) return true;
      return false;
    }
    const st = e.stealth ?? 1;
    const underwater = e.defId === 'submarine';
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
      if (!p.alive || p.index === pr.owner) continue;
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

  trackOf(pr, p = this.local) { return pr.owner === p.index ? 2 : pr.track.get(p.index) || 0; }

  // ------------------------------------------------------- economy
  _economyTick(p, dt) {
    const prof = p.profile;
    let supply = 0, demand = 0;
    const mine = [];
    for (const e of this.entities.values()) if (e.owner === p.index) mine.push(e);
    const buildings = mine.filter((e) => e.kind === 'building' && e.constructed);
    const hasOil = p.stocks.oil > 1;
    for (const b of buildings) {
      if (b.def.power > 0) supply += b.def.power * (hasOil ? 1 : 0.35);
      else demand -= b.def.power || 0;
    }
    const ratio = demand ? Math.min(1, supply / demand) : 1;
    p.power = { supply: Math.round(supply), demand: Math.round(demand), ratio };
    const eff = 0.35 + 0.65 * ratio;
    const delta = { treasury: 0, water: 0, food: 0, oil: 0, minerals: 0 };
    const bonus = { infrastructure: 0, education: 0, health: 0, entertainment: 0, logistics: 0 };
    for (const b of buildings) {
      if (b.def.produce) for (const [k, v] of Object.entries(b.def.produce)) delta[k] += v * (prof.output[k] ?? 1) * eff;
      if (b.def.upkeep) for (const [k, v] of Object.entries(b.def.upkeep)) if (k !== 'oil' || hasOil) delta[k] -= v;
      if (b.def.index) for (const [k, v] of Object.entries(b.def.index)) bonus[k] += v * (bonus[k] > 20 ? 0.5 : 1) * eff;
    }
    const stab = p.stability / 100;
    delta.treasury += 18 * prof.taxRate * (p.population / 100) * (0.5 + stab) * (0.6 + 0.4 * eff);
    delta.water -= p.population * 0.022;
    delta.food -= p.population * 0.02;
    const upkeepMult = 1.15 - 0.3 * (p.indices.logistics / 100);
    for (const u of mine) {
      if (u.kind !== 'unit') continue;
      if (u.def.upkeep) for (const [k, v] of Object.entries(u.def.upkeep)) delta[k] -= v * upkeepMult;
      if (u.moving && u.def.oilUse) delta.oil -= u.def.oilUse;
    }
    p.shortages.clear();
    for (const k of STOCK_KEYS) {
      p.stocks[k] += delta[k] * dt;
      if (p.stocks[k] <= 0 && dt > 0) { p.stocks[k] = 0; if (delta[k] < 0) p.shortages.add(k); }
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
    T.entertainment -= Math.min(30, p.weariness) + p.outrage;
    for (const k of Object.keys(T)) {
      T[k] = clamp(T[k], 0, 100);
      p.indices[k] += (T[k] - p.indices[k]) * (dt ? 0.05 : 1);
    }
    p.indexTarget = T;
    p.weariness = Math.max(0, p.weariness - 0.12 * dt);
    p.outrage = Math.max(0, p.outrage - 0.04 * dt);
    const I = p.indices;
    const shortPenalty = p.shortages.size * 6;
    p.stability = clamp(0.4 * I.entertainment + 0.3 * I.health + 0.15 * I.education + 0.15 * I.infrastructure - shortPenalty, 0, 100);
    const growth = ((I.health - 50) / 100) * 0.06 - (p.shortages.has('food') || p.shortages.has('water') ? 0.4 : 0);
    p.population = clamp(p.population + growth * dt, 15, 240);
    p.mods = {
      eff,
      build: (0.7 + 0.6 * (I.education * 0.4 + I.infrastructure * 0.6) / 100) * (0.5 + 0.5 * eff) * (p.stability < 25 ? 0.6 : 1),
      speed: 0.85 + 0.3 * (I.logistics / 100),
      accuracy: 0.72 + 0.28 * (I.education / 100),
      heal: 0.6 + 0.8 * (I.health / 100),
    };
    p.military = Math.round(mine.filter((u) => u.kind === 'unit' && u.weapons.length).reduce((s, u) => s + (u.def.cost.treasury || 0) * (u.hp / u.maxHp), 0) / 100);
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
    for (const e of this.entities.values()) {
      const vis = !e.carrier && (reveal || this.isVisibleTo(L, e));
      e.obj.visible = vis;
      if (!vis) continue;
      e.obj.position.set(e.x, e.landed ? Math.max(0, this.world.height(e.x, e.z)) + 2 : e.y, e.z);
      e.model.rotation.y = -e.heading;
      if (e.domain === 'air') {
        e.model.rotation.x = e.bank;
        e.shadow.position.y = Math.max(0, this.world.height(e.x, e.z)) - e.y + 0.3;
      }
      if (e.kind === 'building' && !e.constructed) e.model.scale.y = 0.12 + 0.88 * e.progress;
      const turret = e.model.userData.turret;
      if (turret && e.aim && e.targetId != null) {
        const yaw = Math.atan2(e.aim.z - e.z, e.aim.x - e.x);
        turret.rotation.y = -(yaw - e.heading);
      } else if (turret && e.kind === 'unit') turret.rotation.y *= 0.95;
      const spin = e.model.userData.spin;
      if (spin) spin.rotation[e.model.userData.spinAxis || 'y'] += dt * (e.defId === 'drone' ? 25 : e.defId === 'helicopter' ? 30 : 1.5);
      const spin2 = e.model.userData.spin2;
      if (spin2) spin2.rotation.z += dt * 40;
      const flag = e.model.userData.flag;
      if (flag) flag.rotation.y = Math.sin(this.time * 2 + e.id) * 0.15;
      if (e.domain === 'sea' && e.kind === 'unit') {
        e.model.position.y = e.dived ? -1.8 : 0;
        if (e.moving && Math.random() < dt * 6) this.effects.wake(e.x - Math.cos(e.heading) * e.radius * 0.6, e.z - Math.sin(e.heading) * e.radius * 0.6, e.radius * 0.35);
      }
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

  dispose() {
    this.scene.remove(this.root);
    this.effects.dispose();
  }
}

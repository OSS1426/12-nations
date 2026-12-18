// The match: game state, simulation and scene objects for one battle.
// Everything costs something: units, buildings, every shot and launch, unit
// upkeep and civil services all drain the national stockpiles.

import * as THREE from 'three';
import { UNITS, PROJECTILES } from '../data/units.js';
import { BUILDINGS, STARTING_BUILDINGS } from '../data/buildings.js';
import { NATION_BY_ID, nationProfile } from '../data/nations.js';
import { World, WORLD_SIZE, applyFogOfWar } from './world.js';
import { getUnitModel, getBuildingModel, makeProjectileModel } from './models.js';
import { drawFlag } from '../flags.js';
import { Effects } from './effects.js';
import { FogOfWar } from './fog.js';
import { makeRng } from '../util/rng.js';
import { MARKET, TRADE_LOT } from '../data/resources.js';

const AIR_ALT = { fighter: 30, tanker: 38, aewc: 42, airlifter: 32, drone: 24, stealth_bomber: 40 };
const TURN = { ground: 4, sea: 0.9, air: 1.4 };
const HALF = WORLD_SIZE / 2;
const STOCK_KEYS = ['treasury', 'water', 'food', 'oil', 'minerals'];

const ringGeo = new THREE.RingGeometry(0.85, 1, 32).rotateX(-Math.PI / 2);
const shadowGeo = new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2);
const shadowMat = new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.22, depthWrite: false });
const proxyGeo = new THREE.SphereGeometry(1, 8, 6);
const proxyMat = new THREE.MeshBasicMaterial({ visible: false });
const plinthGeo = new THREE.BoxGeometry(1, 1, 1);
const plinthMat = new THREE.MeshLambertMaterial({ color: '#9a978e' });

let nextId = 1;
const dist2 = (a, b) => (a.x - b.x) ** 2 + (a.z - b.z) ** 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return d; };

export function targetLetter(t) {
  if (t.kind === 'building' || t.domain === 'ground') return 'g';
  return t.domain === 'sea' ? 's' : 'a';
}

export class Match extends EventTarget {
  // players: [{ nationId, ai, local, name }]
  constructor({ scene, mode, players, seed, localIndex = 0 }) {
    super();
    this.scene = scene;
    this.mode = mode;
    this.seed = seed;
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
    this.fog = new FogOfWar();
    this.root = new THREE.Group();
    scene.add(this.root);
    this.root.add(this.world.buildMesh());
    applyFogOfWar(this.world.terrainMaterial, this.fog.texture);
    applyFogOfWar(this.world.waterMaterial, this.fog.texture);
    this._sensorTimer = 0;
    this._econTimer = 0;
    this._sepTimer = 0;
    this._notifyCooldown = {};
    this._setupStart();
    this._updateSensors();
    for (const p of this.players) this._economyTick(p, 0);
  }

  _makePlayer(p, i) {
    const nation = NATION_BY_ID[p.nationId];
    const profile = nationProfile(nation, this.mode);
    const flag = drawFlag(nation, 128);
    const flagTex = new THREE.CanvasTexture(flag.canvas);
    flagTex.colorSpace = THREE.SRGBColorSpace;
    return {
      index: i, nation, profile, name: p.name || nation.name, ai: !!p.ai, local: !!p.local, alive: true,
      color: nation.color, flag, flagTex,
      stocks: { ...profile.startStocks }, indices: { ...profile.indices }, indexTarget: { ...profile.indices },
      population: profile.population, stability: 70,
      power: { supply: 0, demand: 0, ratio: 1 }, shortages: new Set(), rates: {},
      mods: { build: 1, speed: 1, accuracy: 0.85, heal: 1, eff: 1 },
      sensors: [], detected: new Set(), known: new Map(), weariness: 0, outrage: 0,
      stats: { built: 0, lost: 0, kills: 0, launched: 0 },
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
      // the other four essentials in a ring around the capitol
      STARTING_BUILDINGS.slice(1).forEach((id, k) => {
        const ang = nat.toCentre + Math.PI + (k - 1.5) * 0.9 * (this.mode === 'equal' && p.index % 2 ? -1 : 1);
        const spot = this.findBuildSpot(p.index, id, home, 20, 40, rng, ang);
        if (spot) this.spawnBuilding(p.index, id, spot.x, spot.z, { constructed: true });
      });
      // starting units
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
    return k ? k[0] : null;
  }

  pay(p, cost = {}) {
    for (const [k, v] of Object.entries(cost)) p.stocks[k] -= v;
  }

  spawnUnit(owner, defId, x, z, opts = {}) {
    const def = UNITS[defId];
    const p = this.players[owner];
    const dp = p.profile.domainPower(def.domain, def.cat === 'Strategic');
    const tier = this.mode === 'equal' || def.fixed ? 2 : dp.tier;
    const e = {
      id: nextId++, owner, kind: 'unit', defId, def, domain: def.domain,
      x, z, y: 0, heading: opts.heading ?? 0, bank: 0,
      maxHp: Math.round(def.hp * (def.fixed ? 1 : dp.hp)), armor: def.armor, speed: def.speed,
      vision: def.vision, radar: def.radar || 0, stealth: def.stealth ?? 1,
      dmgMult: (def.fixed ? 1 : dp.dmg) * p.profile.tech, tier,
      weapon: def.weapon ? { ...def.weapon, cd: Math.random() } : null,
      ability: def.ability ? { ...def.ability, cd: 0 } : null,
      fuel: def.fuel || 0, maxFuel: def.fuel || 0, alt: AIR_ALT[defId] || 0,
      order: null, path: null, targetId: null, targetProjId: null, retarget: Math.random() * 0.4,
      queue: def.airbase ? [] : null, radius: (def.size || 1) * (def.domain === 'sea' ? 7.5 : def.domain === 'air' ? 6 : 4),
    };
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
    const e = {
      id: nextId++, owner, kind: 'building', defId, def, domain: 'ground',
      x, z, y: h, heading: 0,
      maxHp: def.hp, hp: opts.constructed ? def.hp : def.hp * 0.2, armor: def.armor, vision: def.vision, radar: def.radar || 0, stealth: 1,
      dmgMult: p.profile.tech,
      weapon: def.weapon ? { ...def.weapon, cd: 0 } : null,
      ability: def.ability ? { ...def.ability, cd: 0 } : null,
      nuke: def.nuclear && p.profile.nuclear ? { ...def.nuclear, cd: 0 } : null,
      constructed: !!opts.constructed, progress: opts.constructed ? 1 : 0, queue: [], rally: null,
      radius: def.radius, hidden: !!def.hidden, targetId: null, targetProjId: null, retarget: Math.random() * 0.4,
    };
    // face the map centre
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

  // ------------------------------------------------------- orders
  orderMove(ids, x, z) {
    const units = ids.map((id) => this.entities.get(id)).filter((e) => e && e.kind === 'unit');
    const cols = Math.ceil(Math.sqrt(units.length));
    units.forEach((e, k) => {
      const spacing = e.domain === 'air' ? 12 : e.domain === 'sea' ? 14 : 6;
      const ox = ((k % cols) - (cols - 1) / 2) * spacing;
      const oz = (Math.floor(k / cols) - (cols - 1) / 2) * spacing;
      const tx = clamp(x + ox, -HALF + 5, HALF - 5), tz = clamp(z + oz, -HALF + 5, HALF - 5);
      e.order = { type: 'move', x: tx, z: tz };
      e.landed = false;
      e.path = e.domain === 'air' ? [{ x: tx, z: tz }] : this.world.findPath(e, { x: tx, z: tz }, e.domain);
      if (!e.path) { e.order = null; this._notifyLocal(e.owner, `${e.def.name} can't reach that spot`, 'warn', 'path'); }
    });
  }

  orderAttack(ids, targetId) {
    const t = this.entities.get(targetId);
    if (!t) return;
    for (const id of ids) {
      const e = this.entities.get(id);
      if (!e || e.kind !== 'unit') continue;
      if (!e.weapon) { this.orderMove([id], t.x, t.z); continue; }
      if (!e.weapon.targets.includes(targetLetter(t))) {
        this._notifyLocal(e.owner, `${e.def.name} can't hit that target`, 'warn', 'cant-hit');
        continue;
      }
      e.order = { type: 'attack', targetId };
      e.landed = false;
      e.path = null;
      e.repath = 0;
    }
  }

  orderBuild(builderId, defId, x, z) {
    const b = this.entities.get(builderId);
    if (!b || !b.def.builder) return { ok: false, reason: 'Select a builder' };
    const p = this.players[b.owner];
    const check = this.canPlace(b.owner, defId, x, z);
    if (!check.ok) return check;
    const cost = BUILDINGS[defId].cost;
    if (!this.canAfford(p, cost)) return { ok: false, reason: `Not enough ${this.missing(p, cost)}` };
    this.pay(p, cost);
    const site = this.spawnBuilding(b.owner, defId, x, z, { constructed: false });
    b.order = { type: 'build', buildingId: site.id };
    b.path = this.world.findPath(b, site, 'ground');
    return { ok: true, site };
  }

  orderRepair(builderId, buildingId) {
    const b = this.entities.get(builderId);
    const t = this.entities.get(buildingId);
    if (!b || !t || !b.def.builder || t.owner !== b.owner || t.kind !== 'building') return;
    b.order = { type: t.constructed ? 'repair' : 'build', buildingId };
    b.path = this.world.findPath(b, t, 'ground');
  }

  stop(ids) {
    for (const id of ids) {
      const e = this.entities.get(id);
      if (e) { e.order = null; e.path = null; e.targetId = null; }
    }
  }

  queueUnit(producerId, defId) {
    const b = this.entities.get(producerId);
    if (!b) return { ok: false };
    const def = UNITS[defId];
    const p = this.players[b.owner];
    const canMake = b.kind === 'building' ? b.def.produces?.includes(defId) : b.def.airbase && defId === 'fighter';
    if (!canMake) return { ok: false, reason: 'This site cannot build that' };
    if (b.kind === 'building' && !b.constructed) return { ok: false, reason: 'Still under construction' };
    if (b.queue.length >= 5) return { ok: false, reason: 'Queue is full' };
    const cost = this.unitCost(b.owner, defId);
    if (!this.canAfford(p, cost)) return { ok: false, reason: `Not enough ${this.missing(p, cost)}` };
    this.pay(p, cost);
    b.queue.push({ defId, t: 0, total: def.build, cost });
    return { ok: true };
  }

  cancelQueued(producerId, index) {
    const b = this.entities.get(producerId);
    if (!b || !b.queue[index]) return;
    const [q] = b.queue.splice(index, 1);
    const p = this.players[b.owner];
    for (const [k, v] of Object.entries(q.cost)) p.stocks[k] += v * 0.8;
  }

  abilityFor(e, abilityId) {
    if (abilityId === 'nuclear') return e.nuke;
    return e.ability && e.ability.id === abilityId ? e.ability : null;
  }

  useAbility(entityId, abilityId, point) {
    const e = this.entities.get(entityId);
    if (!e) return { ok: false };
    const ab = this.abilityFor(e, abilityId);
    const p = this.players[e.owner];
    if (!ab) return { ok: false, reason: 'Not available' };
    if (e.kind === 'building' && !e.constructed) return { ok: false, reason: 'Still under construction' };
    if (ab.cd > 0) return { ok: false, reason: `Ready in ${Math.ceil(ab.cd)}s` };
    if (!this.canAfford(p, ab.cost)) return { ok: false, reason: `Not enough ${this.missing(p, ab.cost)}` };
    if (ab.targeted) {
      if (!point) return { ok: false, reason: 'Pick a target' };
      if (Math.hypot(point.x - e.x, point.z - e.z) > ab.range) return { ok: false, reason: 'Out of range' };
    }
    if (ab.id === 'airdrop' && !this.world.isLand(e.x, e.z)) return { ok: false, reason: 'Fly over land to drop troops' };
    this.pay(p, ab.cost);
    ab.cd = ab.cooldown;
    const from = new THREE.Vector3(e.x, e.y + 3, e.z);
    switch (ab.id) {
      case 'ballistic':
      case 'nuclear': {
        const pr = this.spawnProjectile({
          kind: 'ballistic', owner: e.owner, from, to: new THREE.Vector3(point.x, Math.max(0, this.world.height(point.x, point.z)), point.z),
          dmg: ab.dmg * (ab.id === 'nuclear' ? 1 : e.dmgMult), splash: ab.splash, nuclear: ab.id === 'nuclear', sourceId: e.id,
        });
        p.stats.launched++;
        if (ab.id === 'nuclear') {
          p.outrage += ab.stabilityHit;
          for (const o of this.players) if (o !== p) o.outrage += 8;
          this._notifyAll(`${p.nation.name} launched a nuclear missile`, 'alert');
        } else this._notifyLocal(e.owner, 'Ballistic missile launched', 'info');
        return { ok: true, projectile: pr };
      }
      case 'cruise': {
        const pr = this.spawnProjectile({
          kind: 'cruise', owner: e.owner, from: new THREE.Vector3(e.x, 1, e.z), to: new THREE.Vector3(point.x, Math.max(0, this.world.height(point.x, point.z)), point.z),
          dmg: ab.dmg * e.dmgMult, splash: ab.splash, sourceId: e.id,
        });
        return { ok: true, projectile: pr };
      }
      case 'deploy':
      case 'airdrop': {
        for (let i = 0; i < ab.count; i++) {
          const spot = this.world.nearestPassable(e.x + (i - 0.5) * 6, e.z + 4, 'ground');
          if (spot) this.spawnUnit(e.owner, ab.spawns, spot.x, spot.z, { heading: e.heading });
        }
        return { ok: true };
      }
    }
    return { ok: true };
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
  }

  // ------------------------------------------------------- projectiles
  spawnProjectile({ kind, owner, from, to, targetId = null, targetProjId = null, dmg, splash = 0, nuclear = false, sourceId = null }) {
    const spec = PROJECTILES[kind];
    const p = this.players[owner];
    const obj = makeProjectileModel(nuclear ? 'nuclear' : kind, p.color);
    obj.position.copy(from);
    this.root.add(obj);
    const dist = from.distanceTo(to);
    const pr = {
      id: nextId++, owner, kind, nuclear, obj, alive: true, sourceId,
      from: from.clone(), to: to.clone(), pos: from.clone(), prev: from.clone(),
      targetId, targetProjId, dmg, splash, speed: spec.speed * (kind === 'ballistic' ? 0.7 : 1),
      t: 0, T: Math.max(0.25, dist / spec.speed / (kind === 'ballistic' ? 0.7 : 1)), arcH: dist * (spec.arc || 0),
      interceptable: spec.interceptable || null, interceptor: !!spec.interceptor, camera: !!spec.camera,
      seenBy: new Set([owner]), vy: 0,
      name: nuclear ? 'Nuclear missile' : { ballistic: 'Ballistic missile', cruise: 'Cruise missile', sam: 'SAM', abm: 'ABM interceptor', torpedo: 'Torpedo', bomb: 'Bomb', rocket: 'Rocket', missile: 'Missile', shell: 'Shell' }[kind],
    };
    if (['missile', 'ballistic', 'cruise', 'sam', 'abm', 'rocket'].includes(kind)) {
      pr.trail = this.effects.trail(obj, kind === 'ballistic' ? '#f2efe8' : '#d0d0d0', kind === 'ballistic' ? 60 : 24);
    }
    this.projectiles.push(pr);
    if (pr.interceptable) this._detectProjectile(pr);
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
      return t && !t.dead ? new THREE.Vector3(t.x, t.y + (t.kind === 'building' ? 2 : 1), t.z) : null;
    }
    return null;
  }

  _updateProjectiles(dt) {
    for (const pr of this.projectiles) {
      if (!pr.alive) continue;
      pr.prev.copy(pr.pos);
      const spec = PROJECTILES[pr.kind];
      if (spec.homing) {
        const tp = this._targetPos(pr);
        if (tp) pr.to.copy(tp);
        const d = pr.to.clone().sub(pr.pos);
        const step = pr.speed * dt;
        if (d.length() <= Math.max(1.5, step)) { pr.pos.copy(pr.to); this._impact(pr); continue; }
        pr.pos.add(d.normalize().multiplyScalar(step));
        if (spec.underwater) pr.pos.y = -0.6;
        pr.t += dt;
        if (pr.t > 12) { this._impact(pr); continue; }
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

  _removeProjectile(pr) {
    pr.alive = false;
    this.root.remove(pr.obj);
    if (pr.trail) pr.trail.alive = false;
    this.dispatchEvent(new CustomEvent('projectile-end', { detail: pr }));
  }

  _impact(pr) {
    this._removeProjectile(pr);
    const owner = this.players[pr.owner];
    if (pr.interceptor) {
      const tProj = pr.targetProjId ? this.projectiles.find((q) => q.id === pr.targetProjId && q.alive) : null;
      if (tProj) {
        const chance = (pr.kind === 'abm' ? 0.6 : 0.75) * owner.profile.tech * (0.8 + owner.mods.accuracy * 0.25);
        if (tProj.pos.distanceTo(pr.pos) < 10 && this.rng.chance(chance)) {
          this._removeProjectile(tProj);
          this.effects.explosion(tProj.pos.x, tProj.pos.y, tProj.pos.z, tProj.kind === 'ballistic' ? 7 : 3, '#ffe2a6');
          this._notifyLocal(pr.owner, `${tProj.name} intercepted`, 'good', 'intercept');
          this._notifyLocal(tProj.owner, `Our ${tProj.name.toLowerCase()} was intercepted`, 'warn', 'intercepted');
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
    if (pr.splash) {
      for (const t of [...this.entities.values()]) {
        if (t.dead || t.domain === 'air') continue;
        if (t.owner === pr.owner && !pr.nuclear) continue;
        const d = Math.hypot(t.x - p.x, t.z - p.z);
        const reach = pr.splash + (t.radius || 2) * 0.6;
        if (d < reach) this.damage(t, pr.dmg * (1 - 0.6 * (d / reach)), pr.owner);
      }
    } else if (pr.targetId) {
      const t = this.entities.get(pr.targetId);
      if (t && !t.dead && Math.hypot(t.x - p.x, t.z - p.z) < 4 + (t.radius || 2)) this.damage(t, pr.dmg, pr.owner);
    }
    if (pr.nuclear) this.effects.nuke(p.x, Math.max(0, p.y), p.z, pr.splash);
    else this.effects.explosion(p.x, Math.max(0.5, p.y), p.z, clamp(1.5 + pr.dmg / 70, 1.5, 12));
  }

  // ------------------------------------------------------- combat
  damage(t, amount, by) {
    if (t.dead) return;
    const dealt = amount * (1 - t.armor);
    t.hp -= dealt;
    t.lastHit = this.time;
    this._heat(t.x, t.z, dealt, by, t.owner);
    if (t.owner === this.local.index) this._notifyLocal(t.owner, t.kind === 'building' ? `${t.def.name} under attack` : 'Our forces are under attack', 'warn', `attacked-${t.kind}`, t, 8);
    if (t.hp <= 0) this.kill(t, by);
  }

  kill(e, by = null) {
    if (e.dead) return;
    e.dead = true;
    const size = e.kind === 'building' ? 8 : e.domain === 'sea' ? 6 : 3.5;
    this.effects.explosion(e.x, e.y + 1, e.z, size);
    this.root.remove(e.obj);
    this.entities.delete(e.id);
    this.pickables = this.pickables.filter((p) => p !== e.proxy);
    if (by != null && this.players[by]) this.players[by].stats.kills++;
    const owner = this.players[e.owner];
    owner.stats.lost++;
    owner.weariness += e.kind === 'building' ? 4 : 1.5;
    for (const p of this.players) p.known.delete(e.id);
    this.dispatchEvent(new CustomEvent('death', { detail: e }));
    if (e.defId === 'capitol') this._eliminate(e.owner, by, 'capitol');
  }

  _eliminate(index, by, reason) {
    const p = this.players[index];
    if (!p.alive) return;
    p.alive = false;
    for (const e of [...this.entities.values()]) if (e.owner === index) this.kill(e, null);
    const msg = reason === 'surrendered' ? `${p.nation.name} surrendered` : `${p.nation.name} has fallen`;
    this._notifyAll(msg, 'alert');
    const alive = this.players.filter((q) => q.alive);
    if (alive.length <= 1 || !this.local.alive) {
      this.over = true;
      this.winner = alive.length === 1 ? alive[0] : null;
      this.fog.revealAll = true;
      this.dispatchEvent(new CustomEvent('end', { detail: { winner: this.winner, localWon: this.winner === this.local, reason } }));
    }
  }

  canHit(e, t) {
    return !!e.weapon && e.weapon.targets.includes(targetLetter(t));
  }

  isVisibleTo(p, t) {
    if (t.owner === p.index) return true;
    if (t.kind === 'building') return p.known.has(t.id);
    return p.detected.has(t.id);
  }

  _acquire(e) {
    const p = this.players[e.owner];
    const w = e.weapon;
    e.targetProjId = null;
    // interceptors: incoming missiles first
    if (w.targets.includes('m') || w.targets.includes('b')) {
      let best = null, bd = w.range * w.range;
      for (const pr of this.projectiles) {
        if (!pr.alive || pr.owner === e.owner || !pr.interceptable || !w.targets.includes(pr.interceptable) || !pr.seenBy.has(e.owner)) continue;
        if (this.projectiles.some((q) => q.alive && q.targetProjId === pr.id && q.owner === e.owner)) continue; // already engaged
        const d = (pr.pos.x - e.x) ** 2 + (pr.pos.z - e.z) ** 2 + (pr.pos.y - e.y) ** 2 * 0.3;
        if (d < bd) { bd = d; best = pr; }
      }
      if (best) { e.targetProjId = best.id; e.targetId = null; return; }
    }
    if (e.order?.type === 'attack') {
      const t = this.entities.get(e.order.targetId);
      if (!t || t.dead || !this.isVisibleTo(p, t)) { e.order = null; e.targetId = null; }
      else { e.targetId = t.id; return; }
    }
    const idle = !e.order && e.kind === 'unit';
    const reach = idle ? Math.max(w.range, e.vision * 1.2) : w.range;
    let best = null, bd = reach * reach;
    for (const t of this.entities.values()) {
      if (t.owner === e.owner || t.dead || !this.canHit(e, t) || !this.isVisibleTo(p, t)) continue;
      let d = dist2(e, t);
      if (t.kind === 'building') d *= 1.4; // prefer units
      if (d < bd) { bd = d; best = t; }
    }
    e.targetId = best ? best.id : null;
  }

  _fire(e, dt) {
    const w = e.weapon;
    if (!w) return;
    w.cd -= dt;
    if (w.cd > 0) return;
    const p = this.players[e.owner];
    let tp = null, tEnt = null, tProj = null;
    if (e.targetProjId) {
      tProj = this.projectiles.find((q) => q.id === e.targetProjId && q.alive);
      if (tProj) tp = tProj.pos;
    }
    if (!tp && e.targetId) {
      tEnt = this.entities.get(e.targetId);
      if (tEnt && !tEnt.dead) tp = new THREE.Vector3(tEnt.x, tEnt.y + 1, tEnt.z);
    }
    if (!tp) return;
    const horiz = Math.hypot(tp.x - e.x, tp.z - e.z);
    if (horiz > w.range + (tEnt?.radius || 0) * 0.5 || (w.minRange && horiz < w.minRange)) return;
    e.aim = tp;
    if (!this.canAfford(p, w.shotCost)) {
      w.cd = 1.5;
      this._notifyLocal(e.owner, 'Treasury empty: weapons are holding fire', 'warn', 'ammo', null, 12);
      return;
    }
    this.pay(p, w.shotCost);
    w.cd = 1 / w.rof;
    const spec = PROJECTILES[w.kind];
    const muzzle = new THREE.Vector3(e.x, e.y + (e.domain === 'air' ? 0 : e.domain === 'sea' ? 2.5 : 1.8), e.z);
    const dmg = w.dmg * e.dmgMult;
    if (spec.hitscan) {
      const vsAir = tEnt && tEnt.domain === 'air';
      const chance = p.mods.accuracy * (vsAir ? (w.kind === 'flak' ? 0.8 : 0.45) : 0.95);
      const hitPoint = tp.clone();
      if (this.rng.chance(chance)) {
        if (tEnt) this.damage(tEnt, dmg, e.owner);
        else if (tProj && this.rng.chance(0.35)) {
          this._removeProjectile(tProj);
          this.effects.explosion(tProj.pos.x, tProj.pos.y, tProj.pos.z, 2.5);
        }
      } else hitPoint.add(new THREE.Vector3((Math.random() - 0.5) * 6, Math.random() * 2, (Math.random() - 0.5) * 6));
      if (this._onScreenish(e)) this.effects.tracer(muzzle, hitPoint, w.kind === 'flak' ? '#ffc078' : '#ffe08a');
      return;
    }
    const salvo = w.salvo || 1;
    for (let i = 0; i < salvo; i++) {
      const to = tp.clone();
      if (salvo > 1) to.add(new THREE.Vector3((Math.random() - 0.5) * 8, 0, (Math.random() - 0.5) * 8));
      if (w.kind === 'bomb') muzzle.y = e.y - 1;
      this.spawnProjectile({
        kind: w.kind, owner: e.owner, from: muzzle.clone().add(new THREE.Vector3(0, i * 0.4, 0)), to,
        targetId: tEnt ? tEnt.id : null, targetProjId: tProj ? tProj.id : null,
        dmg: salvo > 1 ? dmg : dmg, splash: w.splash || 0, sourceId: e.id,
      });
    }
    if (w.kind === 'shell' && this._onScreenish(e)) this.effects.muzzle(muzzle, 1);
  }

  _onScreenish() { return true; }

  // ------------------------------------------------------- per-frame
  update(dt) {
    dt = Math.min(dt, 0.1);
    this.effects.update(dt);
    if (this.over || this.paused) { this._updateVisuals(dt); return; }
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
  }

  _updateBuilding(e, dt) {
    if (!e.constructed) return;
    const p = this.players[e.owner];
    if (e.ability) e.ability.cd = Math.max(0, e.ability.cd - dt);
    if (e.nuke) e.nuke.cd = Math.max(0, e.nuke.cd - dt);
    if (e.queue.length) this._produce(e, dt, p);
    if (e.weapon) {
      e.retarget -= dt;
      if (e.retarget <= 0) { e.retarget = 0.3; this._acquire(e); }
      this._fire(e, dt);
    }
  }

  _produce(e, dt, p) {
    const q = e.queue[0];
    q.t += dt * p.mods.build;
    if (q.t < q.total) return;
    e.queue.shift();
    const def = UNITS[q.defId];
    let pos;
    if (def.domain === 'sea') pos = this.world.coastNear(e.x, e.z);
    else if (def.domain === 'air') pos = { x: e.x, z: e.z };
    else pos = this.world.nearestPassable(e.x + Math.cos(e.heading) * (e.radius + 4), e.z + Math.sin(e.heading) * (e.radius + 4), 'ground');
    if (!pos) return;
    const u = this.spawnUnit(e.owner, q.defId, pos.x, pos.z, { heading: e.heading });
    if (e.rally) this.orderMove([u.id], e.rally.x, e.rally.z);
    this.dispatchEvent(new CustomEvent('produced', { detail: u }));
    if (p === this.local) this._notifyLocal(e.owner, `${def.name} ready`, 'good', 'ready', u, 5);
  }

  _updateUnit(e, dt) {
    const p = this.players[e.owner];
    if (e.ability) e.ability.cd = Math.max(0, e.ability.cd - dt);
    if (e.queue && e.queue.length) this._produce(e, dt, p);
    if (e.def.builder) this._updateBuilder(e, dt, p);
    if (e.domain === 'air' && !this._updateFuel(e, dt, p)) return;
    if (e.def.heal) this._heal(e, dt, p);
    if (e.def.refuel) this._refuelOthers(e, dt, p);
    if (e.weapon) {
      e.retarget -= dt;
      if (e.retarget <= 0) { e.retarget = 0.35; this._acquire(e); }
    }
    this._move(e, dt, p);
    if (e.weapon) this._fire(e, dt);
  }

  _updateBuilder(e, dt, p) {
    const o = e.order;
    if (!o || (o.type !== 'build' && o.type !== 'repair')) return;
    const b = this.entities.get(o.buildingId);
    if (!b || b.dead) { e.order = null; return; }
    const d = Math.hypot(b.x - e.x, b.z - e.z);
    if (d > b.radius + 5) return; // _move walks there
    e.path = null;
    e.working = true;
    if (o.type === 'build') {
      b.progress = Math.min(1, b.progress + (dt / b.def.build) * p.mods.build);
      b.hp = Math.max(b.hp, b.maxHp * (0.2 + 0.8 * b.progress));
      if (b.progress >= 1) {
        b.constructed = true;
        b.hp = b.maxHp;
        e.order = null;
        e.working = false;
        b.model.scale.y = 1;
        this.dispatchEvent(new CustomEvent('constructed', { detail: b }));
        this._notifyLocal(e.owner, `${b.def.name} complete`, 'good', `built-${b.defId}`, b, 1);
      }
    } else {
      if (b.hp >= b.maxHp || p.stocks.treasury < 1) { e.order = null; e.working = false; return; }
      b.hp = Math.min(b.maxHp, b.hp + 30 * dt * p.mods.build);
      p.stocks.treasury -= 1.2 * dt;
    }
  }

  _updateFuel(e, dt, p) {
    if (e.landed) {
      const base = this._nearestAirbase(e);
      if (base) { e.x = base.x; e.z = base.z; }
      if (p.stocks.oil > 0) {
        e.fuel = Math.min(e.maxFuel, e.fuel + (e.maxFuel / 6) * dt);
        p.stocks.oil -= 0.6 * dt;
        e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.05 * dt);
      }
      if (e.fuel >= e.maxFuel) { e.landed = false; e.order = null; }
      return true;
    }
    e.fuel -= dt;
    if (e.fuel <= 0) {
      this._notifyLocal(e.owner, `${e.def.name} ran out of fuel and crashed`, 'warn', 'crash');
      this.kill(e, null);
      return false;
    }
    if (e.fuel < e.maxFuel * 0.22 && e.order?.type !== 'rtb') {
      const base = this._nearestAirbase(e);
      if (base) {
        e.order = { type: 'rtb', baseId: base.id };
        this._notifyLocal(e.owner, `${e.def.name} low on fuel, returning to base`, 'info', 'rtb', e, 6);
      }
    }
    return true;
  }

  _nearestAirbase(e) {
    let best = null, bd = Infinity;
    for (const b of this.entities.values()) {
      if (b.owner !== e.owner || !b.def.airbase || (b.kind === 'building' && !b.constructed)) continue;
      const d = dist2(e, b);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  }

  _heal(e, dt, p) {
    const h = e.def.heal;
    let any = false;
    for (const t of this.entities.values()) {
      if (t.owner !== e.owner || t === e || t.kind !== 'unit' || t.domain !== h.domains || t.hp >= t.maxHp) continue;
      if (dist2(e, t) > h.radius * h.radius) continue;
      t.hp = Math.min(t.maxHp, t.hp + h.rate * dt * p.mods.heal);
      any = true;
    }
    if (any) p.stocks.treasury -= 0.4 * dt;
  }

  _refuelOthers(e, dt, p) {
    for (const t of this.entities.values()) {
      if (t.owner !== e.owner || t === e || t.domain !== 'air' || t.fuel >= t.maxFuel) continue;
      if (dist2(e, t) > e.def.refuel.radius ** 2) continue;
      t.fuel = Math.min(t.maxFuel, t.fuel + e.def.refuel.rate * dt);
      if (t.order?.type === 'rtb' && t.fuel > t.maxFuel * 0.5) t.order = null;
    }
    e.fuel = Math.max(1, e.fuel - dt * 0.2);
  }

  _move(e, dt, p) {
    const o = e.order;
    let dest = null, stopWithin = 0;
    const target = e.targetId ? this.entities.get(e.targetId) : null;
    if (o?.type === 'move') {
      if (e.domain === 'air') dest = { x: o.x, z: o.z };
      else if (e.path && e.path.length) dest = e.path[0];
      else { e.order = null; }
    } else if (o?.type === 'attack') {
      const t = this.entities.get(o.targetId);
      if (t && !t.dead) {
        const range = e.weapon.range * 0.85 + (t.radius || 0) * 0.5;
        if (e.domain === 'air') dest = { x: t.x, z: t.z };
        else if (Math.hypot(t.x - e.x, t.z - e.z) > range) {
          e.repath = (e.repath || 0) - dt;
          if (!e.path || e.repath <= 0) { e.path = this.world.findPath(e, t, e.domain) || []; e.repath = 1.5; }
          dest = e.path[0];
        }
      }
    } else if (o?.type === 'rtb') {
      const b = this.entities.get(o.baseId);
      if (!b || b.dead) e.order = null;
      else {
        dest = { x: b.x, z: b.z };
        if (Math.hypot(b.x - e.x, b.z - e.z) < 8) { e.landed = true; return; }
      }
    } else if (o?.type === 'build' || o?.type === 'repair') {
      const b = this.entities.get(o.buildingId);
      if (b && Math.hypot(b.x - e.x, b.z - e.z) > b.radius + 5) {
        if (!e.path || !e.path.length) e.path = this.world.findPath(e, b, 'ground') || [];
        dest = e.path[0];
      }
    } else if (!o && target && e.kind === 'unit' && e.domain !== 'air') {
      // idle units close in on targets they can see but not yet reach
      const d = Math.hypot(target.x - e.x, target.z - e.z);
      if (d > e.weapon.range * 0.9) {
        e.repath = (e.repath || 0) - dt;
        if (!e.chase || e.repath <= 0) { e.chase = this.world.findPath(e, target, e.domain) || []; e.repath = 2; }
        dest = e.chase[0];
      }
    } else if (!o && target && e.domain === 'air') {
      dest = { x: target.x, z: target.z };
    }

    const oilShort = p.shortages.has('oil') && e.def.oilUse;
    const speed = e.speed * p.mods.speed * (oilShort ? 0.5 : 1);
    e.moving = false;

    if (e.domain === 'air') return this._fly(e, dt, dest, speed, o);
    if (!dest) { this._settle(e); return; }
    const dx = dest.x - e.x, dz = dest.z - e.z;
    const dist = Math.hypot(dx, dz);
    const arrive = e.domain === 'sea' ? 5 : 1.6;
    if (dist < arrive) {
      const list = o?.type === 'move' || o?.type === 'attack' || o?.type === 'build' || o?.type === 'repair' ? e.path : e.chase;
      if (list && list.length) list.shift();
      if (o?.type === 'move' && (!e.path || !e.path.length)) e.order = null;
      this._settle(e);
      return;
    }
    const desired = Math.atan2(dz, dx);
    const diff = angDiff(e.heading, desired);
    const turn = TURN[e.domain] * dt;
    e.heading += clamp(diff, -turn, turn);
    const facing = Math.cos(diff);
    const v = speed * dt * (e.domain === 'sea' ? 0.35 + 0.65 * Math.max(0, facing) : facing > 0.5 ? 1 : 0.15);
    const nx = e.x + Math.cos(e.heading) * v, nz = e.z + Math.sin(e.heading) * v;
    const pass = this.world.passable(e.domain);
    const { i, j } = this.world.cellOf(nx, nz);
    if (pass[j * 128 + i]) { e.x = nx; e.z = nz; }
    else {
      const ux = e.x + (dx / dist) * v, uz = e.z + (dz / dist) * v;
      const c = this.world.cellOf(ux, uz);
      if (pass[c.j * 128 + c.i]) { e.x = ux; e.z = uz; } else if (o) e.path = null;
    }
    e.moving = true;
    this._settle(e);
  }

  _settle(e) {
    if (e.domain === 'ground') e.y = this.world.height(e.x, e.z);
    else e.y = Math.sin(this.time * 1.3 + e.id) * 0.15;
  }

  _fly(e, dt, dest, speed, o) {
    const turnRate = TURN.air * (e.defId === 'fighter' || e.defId === 'drone' ? 1.3 : 0.8);
    let desired;
    if (dest) {
      const dx = dest.x - e.x, dz = dest.z - e.z;
      const dist = Math.hypot(dx, dz);
      if (o?.type === 'move' && dist < 14) e.order = null;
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
    e.y += (want - e.y) * Math.min(1, dt * 1.5);
    e.moving = true;
  }

  _separate() {
    const list = [...this.entities.values()].filter((e) => e.kind === 'unit' && e.domain !== 'air');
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
    if (pass && pass[j * 128 + i]) { e.x = nx; e.z = nz; }
  }

  // ------------------------------------------------------- sensing
  _updateSensors() {
    for (const p of this.players) {
      if (!p.alive) { p.sensors = []; continue; }
      p.sensors = [];
      for (const e of this.entities.values()) {
        if (e.owner !== p.index || (e.kind === 'building' && !e.constructed)) continue;
        p.sensors.push({ x: e.x, z: e.z, v: e.vision, r: e.radar, scout: !!e.def.scout });
      }
      p.detected.clear();
      for (const e of this.entities.values()) {
        if (e.owner === p.index) continue;
        if (this._detects(p, e)) {
          p.detected.add(e.id);
          if (e.kind === 'building' && !p.known.has(e.id)) {
            p.known.set(e.id, { x: e.x, z: e.z, defId: e.defId, owner: e.owner });
            if (p === this.local && e.hidden) this._notifyLocal(p.index, 'Scouts found a secret missile base', 'good', `found-${e.id}`, e);
          }
        }
      }
    }
    for (const pr of this.projectiles) if (pr.alive) this._detectProjectile(pr);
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

  _detectProjectile(pr) {
    for (const p of this.players) {
      if (!p.alive || pr.seenBy.has(p.index)) continue;
      for (const s of p.sensors) {
        const d2 = (s.x - pr.pos.x) ** 2 + (s.z - pr.pos.z) ** 2;
        if (d2 < s.v * s.v || (s.r && pr.pos.y > 3 && d2 < s.r * s.r)) {
          pr.seenBy.add(p.index);
          if (p === this.local && (pr.kind === 'ballistic' || pr.kind === 'cruise')) {
            this._notifyLocal(p.index, `Incoming ${pr.name.toLowerCase()}!`, 'alert', `incoming-${pr.id}`, null, 0, pr);
          }
          break;
        }
      }
    }
  }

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
    p.military = Math.round(mine.filter((u) => u.kind === 'unit' && u.weapon).reduce((s, u) => s + (u.def.cost.treasury || 0) * (u.hp / u.maxHp), 0) / 100);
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
      const vis = reveal || this.isVisibleTo(L, e);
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
      if (spin) spin.rotation[e.model.userData.spinAxis || 'y'] += dt * (e.defId === 'drone' ? 25 : 1.5);
      const flag = e.model.userData.flag;
      if (flag) flag.rotation.y = Math.sin(this.time * 2 + e.id) * 0.15;
    }
    for (const pr of this.projectiles) {
      pr.obj.visible = reveal || pr.seenBy.has(L.index) || this.fog.isVisible(pr.pos.x, pr.pos.z);
      if (pr.trail) pr.trail.line.visible = pr.obj.visible;
    }
  }

  // ------------------------------------------------------- notices
  _notifyLocal(owner, text, kind = 'info', key = text, entity = null, cooldown = 3, projectile = null) {
    if (owner !== this.local.index) return;
    const now = this.time;
    if (this._notifyCooldown[key] && now - this._notifyCooldown[key] < cooldown) return;
    this._notifyCooldown[key] = now;
    this.dispatchEvent(new CustomEvent('notify', { detail: { text, kind, entity, projectile } }));
  }

  _notifyAll(text, kind) {
    this.dispatchEvent(new CustomEvent('notify', { detail: { text, kind } }));
  }

  dispose() {
    this.scene.remove(this.root);
    for (const tr of this.effects.trails) this.scene.remove(tr.line);
    for (const it of this.effects.items) this.scene.remove(it.obj);
  }
}

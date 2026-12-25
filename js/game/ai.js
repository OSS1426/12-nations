// Computer opponent for Solo Mode. It plays by the same rules and economy as
// the player: it builds to its nation's strengths, keeps its people fed and
// content, researches, scouts, defends its homeland and sends attack waves.
// passive (the Tutorial): it builds and defends but never attacks.
//
// Solo difficulty:
//   easy   - land and air attacks; the navy stays home to defend
//   normal - also attacks by sea: warships, submarine and carrier missiles
//   hard   - every means: earlier, bigger waves, missile salvos, hypersonic
//            and nuclear strikes, hacking, paratroopers and full attacks
//
// Every level: more homes when units near the limit, gas fields searched at
// sea and tapped with rigs, a second capitol (normal, hard: a third), and a
// surrender when the last capitol is gone and the army with it.

import { UNITS } from '../data/units.js';
import { BUILDINGS, MAX_POPULATION, MAX_CAPITOLS, CAPITOL_SPACING } from '../data/buildings.js';
import { makeRng } from '../util/rng.js';
import { MARKET } from '../data/resources.js';
import { SUPER_COST } from '../data/supers.js';

export const LEVELS = {
  easy: { naval: false, firstWave: 300, waveGap: 150, waveValue: 5500, think: 1.2, nuke: 0.15, strikes: ['nuclear', 'mirv', 'ballistic', 'slbm', 'cruise'] },
  normal: { naval: true, firstWave: 270, waveGap: 135, waveValue: 5000, think: 1.1, nuke: 0.2, strikes: ['nuclear', 'mirv', 'ballistic', 'slbm', 'bm_salvo', 'cruise', 'tomahawk'] },
  hard: { naval: true, firstWave: 210, waveGap: 105, waveValue: 4200, think: 0.9, nuke: 0.45, all: true, strikes: ['hbomb', 'abomb', 'nuclear', 'hpm', 'mirv', 'bm_salvo', 'ballistic', 'slbm', 'tomahawk', 'cruise'] },
};

export class AIController {
  constructor(match, index, { passive = false, level = 'easy', state = null } = {}) {
    this.m = match;
    this.passive = passive;
    this.level = LEVELS[level] ? level : 'easy';
    this.L = LEVELS[this.level];
    this.p = match.players[index];
    this.index = index;
    this.t = 0;
    this.rng = makeRng(`ai:${match.seed}:${index}:${match.time | 0}`);
    this.nextWave = this.L.firstWave;
    this.nextScout = 25;
    this.nextNaval = this.L.firstWave + 60;
    this.nextGasScout = 90;
    this.nextMines = 400;
    this.waves = 0;
    if (state) Object.assign(this, state);
  }

  // What a checkpoint needs to carry on.
  state() { return { nextWave: this.nextWave, nextScout: this.nextScout, nextNaval: this.nextNaval, nextGasScout: this.nextGasScout, nextMines: this.nextMines, waves: this.waves }; }

  update(dt) {
    this.t += dt;
    if (this.t < this.L.think) return;
    this.t = 0;
    if (!this.p.alive || this.m.over) return;
    this.think();
  }

  enemies() { return this.m.players.filter((q) => q.alive && q !== this.p); }

  // The super weapon goes where the most valuable targets we know of stand together.
  superStrike() {
    const m = this.m, p = this.p, R = m.supers.def(p.index).r * 0.75;
    const known = [...p.known.values()].filter((k) => m.foes(k.owner, p.index) && m.players[k.owner].alive);
    let best = null, top = 0;
    for (const a of known) {
      let v = 0;
      for (const b of known) if (Math.hypot(a.x - b.x, a.z - b.z) < R) v += b.defId === 'capitol' ? 9000 : BUILDINGS[b.defId]?.cost?.treasury || 500;
      if (v > top && m.supers.check(p.index, a.x, a.z).ok) { top = v; best = a; }
    }
    if (best && top > 5000) m.superWeapon(p.index, best.x, best.z);
  }

  think() {
    const m = this.m, p = this.p;
    const mine = m.entitiesOf(p.index);
    const count = (id) => mine.filter((e) => e.defId === id).length;
    const s = p.profile.stats;
    const enemy = this.enemies()[0];
    if (!enemy) return;
    const time = m.time;

    // ---- the last capitol has fallen: surrender when there is little left
    // to fight with, otherwise fight on and raise a new capitol
    if (p.headless) {
      const fighters = mine.filter((e) => e.kind === 'unit' && e.weapon).length;
      const canRebuild = mine.some((e) => e.def.builder) && p.stocks.treasury > (BUILDINGS.capitol.cost.treasury || 0) * 0.8;
      if (!this.passive && fighters < 4 && !canRebuild && this.rng.chance(0.25)) { m.surrender(p.index); return; }
      if (!p.fightOn) m.fightOn(p.index);
    }

    // ---- world market: turn surpluses into money, cover shortfalls
    for (const k of Object.keys(MARKET)) {
      // normal and hard: later on, save up for the super weapon
      const goal = SUPER_COST[k] && this.L.naval && !p.superUsed && !this.passive && time > (this.L.all ? 600 : 900) ? SUPER_COST[k] + 150 : 0;
      const floor = Math.max(goal, k === 'oil' || k === 'minerals' ? 900 : 700);
      if (p.stocks[k] > floor + 200) m.trade(p.index, k, Math.min(3, Math.floor((p.stocks[k] - floor) / 100)));
      else if (p.shortages.has(k) && p.stocks.treasury > 1500) m.trade(p.index, k, -1);
      else if (p.stocks[k] < 350 && p.stocks.treasury > 2600) m.trade(p.index, k, -2);
      else if (goal && p.stocks[k] < goal && p.stocks.treasury > (this.L.all ? 7000 : 10000)) m.trade(p.index, k, -3);
    }
    if (!this.passive && m.supers.ready(p.index)) this.superStrike();

    // ---- construction: urgent needs first, then the nation's build-up plan
    const urgent = [];
    if (p.power.supply < p.power.demand * 1.15 + 10) urgent.push('power_plant');
    if (p.rates.food < 0.6 || p.rates.water < 0.6) urgent.push('farm_water');
    if (p.rates.oil < 0.4 && count('oil_derrick') < 3) urgent.push('oil_derrick');
    if (p.rates.minerals < 1.5 && count('mine') < 3) urgent.push('mine');
    if (p.indices.entertainment < 40 && count('stadium') < 2) urgent.push('stadium');
    if (p.indices.health < 40 && count('hospital') < 2) urgent.push('hospital');
    // grow the population: homes when they are nearly full
    if (p.population > (p.housing || 0) * 0.85 && (p.housing || 0) < MAX_POPULATION && p.rates.food > 1 && p.rates.water > 1) urgent.push(p.stocks.treasury > 9000 ? 'complex' : 'house');
    // homes also set the unit limit
    const units = m.unitCount(p.index) + m.queuedUnits(p.index), ucap = m.unitCap(p.index);
    if (!this.passive && units >= ucap - 4 && ucap < MAX_POPULATION && !urgent.includes('house') && !urgent.includes('complex')) urgent.push(p.stocks.treasury > 7000 ? 'complex' : 'house');
    // no capitol: raise a new one first
    if (p.headless) urgent.unshift('capitol');
    const plan = [
      ['mine', 1], ['factory', 1], ['radar', 1],
      [s.naval >= 55 ? 'shipyard' : 'sam_site', 1],
      [s.air >= 55 ? 'airbase' : 'sam_site', 1],
      ['sam_site', time > 160 ? 1 : 0],
      ['mine', time > 150 ? 2 : 1],
      ['airbase', time > 260 ? 1 : 0],
      ['abm_site', time > 300 ? 1 : 0],
      ['shipyard', time > 360 && s.naval >= 40 ? 1 : 0],
      ['missile_base', time > 330 && s.missile >= 60 ? 1 : 0],
      ['sam_site', time > 420 ? 2 : 0],
      ['university', time > 420 && p.indices.education < 75 ? 1 : 0],
      ['transit_hub', time > 480 && p.indices.logistics < 70 ? 1 : 0],
      ['factory', time > 540 ? 2 : 0],
      // a navy for attacks by sea
      ['shipyard', this.L.naval && time > 240 && s.naval >= 30 ? 1 : 0],
      // hard: the uranium chain for nuclear strikes, and more launchers
      ['missile_base', this.L.all && time > 260 ? 1 : 0],
      ['uranium_mine', this.L.all && p.profile.nuclear && time > 420 ? 1 : 0],
      ['enrichment', this.L.all && p.profile.nuclear && time > 480 ? 1 : 0],
      ['university', this.L.all && time > 300 ? 1 : 0],
      // hard: a camouflage field over the capitol (3 towers around it)
      ['camo_tower', this.L.all && !this.passive && time > 380 && p.stocks.treasury > 9000 ? 3 : 0],
      // spread the government out: a second capitol (and a third on hard)
      ['capitol', !this.passive && this.L.naval && time > 540 && p.stocks.treasury > 11000 ? Math.min(MAX_CAPITOLS, this.L.all ? 3 : 2) : 0],
    ];
    if (!m.world.hasSea) for (const row of plan) if (row[0] === 'shipyard') row[0] = s.air >= 55 ? 'sam_site' : 'airbase';
    const building = (id) => mine.some((e) => e.defId === id && !e.constructed);
    const wanted = [...urgent.filter((id) => !building(id)).map((id) => [id, count(id) + 1]), ...plan].filter(([id, n]) => count(id) < n);
    this.saving = wanted.length ? BUILDINGS[wanted[0][0]].cost : null;
    const idleBuilders = mine.filter((e) => e.def.builder && !e.order);
    const reserve = 350;
    for (const b of idleBuilders) {
      const unfinished = mine.find((e) => e.kind === 'building' && !e.constructed && !mine.some((u) => u.order?.buildingId === e.id));
      if (unfinished) { m.orderRepair(b.id, unfinished.id); continue; }
      const damaged = mine.find((e) => e.kind === 'building' && e.constructed && e.hp < e.maxHp * 0.7 && !mine.some((u) => u.order?.buildingId === e.id));
      if (damaged) { m.orderRepair(b.id, damaged.id); continue; }
      for (const [id, n] of wanted) {
        if (count(id) >= n) continue;
        const cost = BUILDINGS[id].cost;
        if ((p.stocks.treasury - (cost.treasury || 0)) < reserve || !m.canAfford(p, cost)) continue;
        const spot = id === 'capitol' && count('capitol') ? m.findBuildSpot(p.index, id, p.home, CAPITOL_SPACING + 4, CAPITOL_SPACING + 70, this.rng)
          : id === 'camo_tower' ? m.findBuildSpot(p.index, id, m.get(p.capitolId) || p.home, 14, 27, this.rng)
            : m.findBuildSpot(p.index, id, p.home, 16, 75, this.rng);
        if (!spot) continue;
        const r = m.orderBuild(b.id, id, spot.x, spot.z);
        if (r.ok) { mine.push(r.site); break; }
      }
    }

    // ---- production
    if (count('builder') < 2 && p.stocks.treasury > 600) {
      // without a capitol, an army base trains builders
      const cap = m.get(p.capitolId) || mine.find((e) => e.defId === 'army_base' && e.constructed);
      if (cap && !cap.queue.length) m.queueUnit(cap.id, 'builder');
    }
    const weights = {
      soldiers: s.ground * 0.5, tank: s.ground, aa_gun: 25, apc: s.ground * 0.3, rocket_artillery: s.ground * 0.5, repair_medic: 10,
      missile_launcher: time > 240 ? s.missile * 0.4 : 0,
      corvette: s.naval * 0.6, destroyer: s.naval, submarine: s.naval * 0.6, supply_ship: 8, carrier: time > 480 ? s.naval * 0.3 : 0, landing_ship: 0,
      ssbn: this.L.all && time > 600 ? s.naval * 0.3 : 0,
      fighter: s.air, helicopter: s.air * 0.5, drone: 25, tanker: 6, aewc: 10, airlifter: this.L.all ? 10 : 4, stealth_bomber: time > (this.L.all ? 300 : 420) ? s.air * 0.3 : 0,
      drone_boat: 8 + s.naval * 0.15,
      // sweepers once enemy mines show up (hard keeps one anyway)
      minesweeper: m.mines.some((mn) => mn.owner !== p.index && mn.seen.has(p.index)) ? 30 : this.L.all && time > 400 && count('minesweeper') < 1 ? 6 : 0,
      // a gas carrier for each rig
      gas_ship: (p.rigs || 0) > count('gas_ship') ? 60 : 0,
      // a supply ship to build rigs once gas is found
      supply_ship: 8 + (p.gasFound?.size && !count('supply_ship') ? 60 : 0),
    };
    if (this.L.naval) { weights.destroyer *= 1.4; weights.submarine *= 1.5; weights.carrier *= 1.5; }
    if (this.passive) for (const k of Object.keys(weights)) if (!['soldiers', 'aa_gun', 'tank'].includes(k)) weights[k] = 0;
    // keep money aside for a strike when a launcher is ready and targets are known
    const launcherReady = p.known.size && mine.some((e) => ['ballistic', 'cruise'].some((a) => { const ab = m.abilityFor(e, a); return ab && ab.cd <= 0 && (e.kind === 'unit' || e.constructed); }));
    if (launcherReady) this.saving = { treasury: (this.saving?.treasury || 0) + 1600, minerals: (this.saving?.minerals || 0) + 200 };
    const unitCap = this.passive ? 8 : Infinity;
    for (const b of mine) {
      if (mine.filter((e) => e.kind === 'unit').length >= unitCap) break;
      if (b.kind !== 'building' || !b.constructed || !b.def.produces || b.defId === 'capitol' || b.queue.length >= 2) continue;
      const options = b.def.produces.filter((u) => u !== 'builder' && weights[u] > 0 && !m.unitLimit(b, u));
      const pick = this.weighted(options, weights);
      if (!pick) continue;
      const cost = m.unitCost(p.index, pick);
      const keep = { treasury: reserve * 2, minerals: 0 };
      if (this.saving) { keep.treasury += this.saving.treasury || 0; keep.minerals += this.saving.minerals || 0; }
      if (p.stocks.treasury - (cost.treasury || 0) < keep.treasury || p.stocks.minerals - (cost.minerals || 0) < keep.minerals * 0.6) continue;
      if (m.queueUnit(b.id, pick).ok) {
        const toward = this.staging(enemy);
        b.rally = toward;
      }
    }

    // ---- research: better weapons, armour, medicine and repairs
    if (!this.passive && time > 360 && p.stocks.treasury > 5200 && p.stocks.minerals > 700) {
      for (const b of mine) {
        if (b.kind !== 'building' || !b.constructed || !b.def.research || b.queue.length) continue;
        const rid = this.rng.pick(b.def.research);
        if (m.queueResearch(b.id, rid).ok) break;
      }
    }

    const army = mine.filter((e) => e.kind === 'unit' && e.weapon);
    if (this.passive) {
      // Tutorial: only answer threats near home.
      const near = [...p.detected].map((id) => m.get(id)).filter((e) => e && Math.hypot(e.x - p.home.x, e.z - p.home.z) < 90);
      for (const u of army) if (!u.order) { const t = near.find((th) => m.canHit(u, th)); if (t) m.orderAttack([u.id], t.id); }
      return;
    }

    // ---- defend the homeland
    const threats = [...p.detected].map((id) => m.get(id)).filter((e) => e && Math.hypot(e.x - p.home.x, e.z - p.home.z) < 110);
    if (threats.length) {
      for (const u of army) {
        if (u.order?.type === 'attack' || Math.hypot(u.x - p.home.x, u.z - p.home.z) > 150) continue;
        const t = threats.find((th) => m.canHit(u, th));
        if (t) m.orderAttack([u.id], t.id);
      }
    }

    // ---- gas: search the sea for bubbles, then build a rig with a supply ship
    if (!this.passive && m.gasFields.length && time > this.nextGasScout && (p.gasFound?.size || 0) < 2) {
      this.nextGasScout = time + 60;
      const scout = mine.find((e) => e.kind === 'unit' && !e.order && (e.defId === 'drone_boat' || e.defId === 'drone' || e.defId === 'corvette' || e.defId === 'aewc'));
      if (scout) {
        for (let t = 0; t < 30; t++) {
          const a = this.rng.next() * Math.PI * 2, r = 70 + this.rng.next() * 190;
          const x = p.home.x + Math.cos(a) * r, z = p.home.z + Math.sin(a) * r;
          if (m.world.inBounds(x, z) && m.world.isSea(x, z)) { m.orderMove([scout.id], x, z); break; }
        }
      }
    }
    if (!this.passive && p.gasFound?.size) {
      const ship = mine.find((e) => e.def.seaBuilder && !e.order);
      if (ship && m.canAfford(p, BUILDINGS.gas_rig.cost) && p.stocks.treasury > (BUILDINGS.gas_rig.cost.treasury || 0) + reserve) {
        for (const id of p.gasFound) {
          const f = m.gasFields.find((g) => g.id === id);
          if (!f || m.rigOn(f)) continue;
          if (m.orderBuild(ship.id, 'gas_rig', f.x, f.z).ok) break;
        }
      }
    }

    // ---- hard: a corvette lays a mine line off the home coast, facing the enemy
    if (this.L.all && time > this.nextMines) {
      this.nextMines = time + 300;
      const cv = mine.find((e) => e.defId === 'corvette' && !e.order);
      const c = cv && m.world.coastNear(p.home.x + (enemy.home.x - p.home.x) * 0.25, p.home.z + (enemy.home.z - p.home.z) * 0.25);
      if (c && p.stocks.treasury > 4000) {
        const dx = enemy.home.x - p.home.x, dz = enemy.home.z - p.home.z, d = Math.hypot(dx, dz) || 1;
        const ox = c.x + (dx / d) * 16, oz = c.z + (dz / d) * 16;
        const px = -dz / d, pz = dx / d;
        const pts = [-1, 0, 1].map((k) => ({ x: ox + px * k * 30, z: oz + pz * k * 30 }));
        m.useAbility(cv.id, 'mines', pts);
      }
    }

    // ---- scouting
    if (time > this.nextScout) {
      this.nextScout = time + 70;
      const drone = mine.find((e) => e.defId === 'drone' && !e.order);
      if (drone) {
        const known = [...p.known.values()];
        const target = known.length && this.rng.chance(0.4) ? this.rng.pick(known) : this.jitter(enemy.home, 60);
        m.orderMove([drone.id], target.x, target.z);
      }
    }

    // ---- strategic strikes
    const targets = [...p.known.entries()].map(([id, k]) => ({ id, ...k })).filter((k) => m.get(k.id));
    if (targets.length) {
      const value = (k) => ({ capitol: 10, factory: 6, airbase: 6, shipyard: 5, missile_base: 8, power_plant: 5, abm_site: 4 })[k.defId] || 2;
      targets.sort((a, b) => value(b) - value(a));
      for (const e of mine) {
        if (e.salvoQ?.length) continue;
        for (const abId of this.L.strikes) {
          const ab = m.abilityFor(e, abId);
          if (!ab || ab.cd > 0 || ab.locked) continue;
          if (abId === 'nuclear' && (time < (this.L.all ? 600 : 900) || p.stability < 50 || !this.rng.chance(this.L.nuke * 0.2))) continue;
          if (abId === 'mirv' && (time < 600 || this.rng.chance(0.5))) continue;
          if ((abId === 'hbomb' || abId === 'abomb') && (time < 900 || p.stability < 50 || !this.rng.chance(this.L.nuke * 0.1))) continue;
          if (e.kind === 'building' && !e.constructed) continue;
          if (ab.surfaced && e.dived) continue;
          const t = targets.find((k) => Math.hypot(k.x - e.x, k.z - e.z) < ab.range);
          if (!t) continue;
          // salvos: as many missiles as the treasury allows, spread over the best targets
          const n = ab.salvo ? Math.max(1, Math.min(ab.salvo, Math.floor((p.stocks.treasury - reserve) / Math.max(1, ab.cost.treasury || 1)))) : 1;
          if (p.stocks.treasury - (ab.cost.treasury || 0) * n < reserve || !m.canAfford(p, ab.cost)) continue;
          const inRange = targets.filter((k) => Math.hypot(k.x - e.x, k.z - e.z) < ab.range);
          const pts = Array.from({ length: n }, (_, i) => this.jitter(inRange[i % inRange.length], 4));
          if (m.useAbility(e.id, abId, ab.salvo ? pts : pts[0]).ok) break;
        }
      }
    }

    // ---- hard: hack the rival's grid before a wave, and paratroopers
    if (this.L.all) {
      for (const u of mine) {
        const ab = m.abilityFor(u, 'hack');
        if (!ab || ab.cd > 0 || !u.constructed || p.stocks.treasury < 4000) continue;
        if (m.useAbility(u.id, 'hack').ok && p.hack) m.hackAnswer(p.index, this.rng.chance(0.6) ? p.hack.answer : p.hack.options.find((v) => v !== p.hack.answer));
        break;
      }
      const lifter = mine.find((e) => e.defId === 'airlifter' && !e.order && !e.landed);
      const drop = lifter && targets.find((k) => k.defId !== 'capitol' && Math.hypot(k.x - lifter.x, k.z - lifter.z) < 400);
      if (drop) m.useAbility(lifter.id, 'airdrop', this.jitter(drop, 20));
    }

    // ---- naval strikes (normal and hard): the fleet sails on the enemy coast,
    // submarines and carriers fire missiles at what they know
    if (this.L.naval && time > this.nextNaval) {
      const fleet = mine.filter((u) => u.kind === 'unit' && u.domain === 'sea' && !u.order && !u.cargo && u.defId !== 'supply_ship');
      if (fleet.length >= (this.L.all ? 2 : 3)) {
        this.nextNaval = time + this.L.waveGap;
        const coast = m.world.coastNear(enemy.home.x, enemy.home.z);
        const known = targets.filter((k) => m.get(k.id));
        for (const u of fleet) {
          const strike = m.strikeAbilities(u).find((a) => a.id !== 'nuclear' && a.id !== 'torpedo');
          const t = known.find((k) => strike && Math.hypot(k.x - u.x, k.z - u.z) < strike.range * 1.6);
          if (t && strike) m.orderAttack([u.id], t.id, strike.id);
        }
        const rest = fleet.filter((u) => !u.order).map((u) => u.id);
        if (coast && rest.length) {
          const off = m.world.nearestPassable(coast.x + (p.home.x - coast.x) * 0.08, coast.z + (p.home.z - coast.z) * 0.08, 'sea') || coast;
          m.orderAttackMove(rest, off.x, off.z);
        }
      }
    }

    // ---- attack waves
    const idle = army.filter((u) => !u.order && u.defId !== 'aa_gun' && Math.hypot(u.x - p.home.x, u.z - p.home.z) < 160);
    const value = idle.reduce((sum, u) => sum + (UNITS[u.defId].cost.treasury || 0), 0);
    if (time > this.nextWave && (value > this.L.waveValue + this.waves * 2000 || (time > this.nextWave + this.L.waveGap && idle.length >= 6))) {
      this.waves++;
      this.nextWave = time + this.L.waveGap;
      const cap = enemy.capitolId && p.known.has(enemy.capitolId) ? m.get(enemy.capitolId) : null;
      const ground = idle.filter((u) => u.domain === 'ground');
      // easy keeps the navy at home; normal and hard send it along
      const sea = this.L.naval ? idle.filter((u) => u.domain === 'sea') : [];
      const air = idle.filter((u) => u.domain === 'air');
      if (this.L.all && cap && this.waves % 2 === 0) { m.fullAttack(p.index, cap.x, cap.z, cap.id); return; }
      if (ground.length) {
        const path = m.world.findPath(p.home, enemy.home, 'ground');
        // attack-move: fight whatever they meet on the way
        if (path) cap ? m.orderAttack(ground.map((u) => u.id), cap.id) : m.orderAttackMove(ground.map((u) => u.id), enemy.home.x, enemy.home.z);
      }
      if (sea.length) {
        const coast = m.world.coastNear(enemy.home.x, enemy.home.z);
        if (coast) {
          const off = m.world.nearestPassable(coast.x + (p.home.x - coast.x) * 0.08, coast.z + (p.home.z - coast.z) * 0.08, 'sea') || coast;
          m.orderAttackMove(sea.map((u) => u.id), off.x, off.z);
        }
      }
      if (air.length) {
        const t = targets[0];
        if (t) {
          const hit = air.filter((u) => m.canHit(u, m.get(t.id)));
          m.orderAttack(hit.map((u) => u.id), t.id);
          m.orderAttackMove(air.filter((u) => !hit.includes(u)).map((u) => u.id), t.x, t.z);
        } else m.orderAttackMove(air.map((u) => u.id), enemy.home.x, enemy.home.z);
      }
    }
  }

  staging(enemy) {
    const p = this.p;
    const dx = enemy.home.x - p.home.x, dz = enemy.home.z - p.home.z, d = Math.hypot(dx, dz);
    const spot = { x: p.home.x + (dx / d) * 35, z: p.home.z + (dz / d) * 35 };
    return this.m.world.nearestPassable(spot.x, spot.z, 'ground') || p.home;
  }

  jitter(pt, r) { return { x: pt.x + (this.rng.next() - 0.5) * r, z: pt.z + (this.rng.next() - 0.5) * r }; }

  weighted(options, w) {
    const total = options.reduce((s, o) => s + (w[o] || 0), 0);
    if (!total) return null;
    let r = this.rng.next() * total;
    for (const o of options) { r -= w[o] || 0; if (r <= 0) return o; }
    return options[options.length - 1];
  }
}

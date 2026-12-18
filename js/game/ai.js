// Computer opponent for Solo Mode. It plays by the same rules and economy as
// the player: it builds to its nation's strengths, keeps its people fed and
// content, researches, scouts, defends its homeland and sends attack waves.
// passive (the Tutorial): it builds and defends but never attacks.

import { UNITS } from '../data/units.js';
import { BUILDINGS } from '../data/buildings.js';
import { makeRng } from '../util/rng.js';
import { MARKET } from '../data/resources.js';

export class AIController {
  constructor(match, index, { passive = false } = {}) {
    this.m = match;
    this.passive = passive;
    this.p = match.players[index];
    this.index = index;
    this.t = 0;
    this.rng = makeRng(`ai:${match.seed}:${index}`);
    this.nextWave = 300;
    this.nextScout = 25;
    this.waves = 0;
  }

  update(dt) {
    this.t += dt;
    if (this.t < 1.2) return;
    this.t = 0;
    if (!this.p.alive || this.m.over) return;
    this.think();
  }

  enemies() { return this.m.players.filter((q) => q.alive && q !== this.p); }

  think() {
    const m = this.m, p = this.p;
    const mine = m.entitiesOf(p.index);
    const count = (id) => mine.filter((e) => e.defId === id).length;
    const s = p.profile.stats;
    const enemy = this.enemies()[0];
    if (!enemy) return;
    const time = m.time;

    // ---- world market: turn surpluses into money, cover shortfalls
    for (const k of Object.keys(MARKET)) {
      const floor = k === 'oil' || k === 'minerals' ? 900 : 700;
      if (p.stocks[k] > floor + 200) m.trade(p.index, k, Math.min(3, Math.floor((p.stocks[k] - floor) / 100)));
      else if (p.shortages.has(k) && p.stocks.treasury > 1500) m.trade(p.index, k, -1);
      else if (p.stocks[k] < 350 && p.stocks.treasury > 2600) m.trade(p.index, k, -2);
    }

    // ---- construction: urgent needs first, then the nation's build-up plan
    const urgent = [];
    if (p.power.supply < p.power.demand * 1.15 + 10) urgent.push('power_plant');
    if (p.rates.food < 0.6 || p.rates.water < 0.6) urgent.push('farm_water');
    if (p.rates.oil < 0.4 && count('oil_derrick') < 3) urgent.push('oil_derrick');
    if (p.rates.minerals < 1.5 && count('mine') < 3) urgent.push('mine');
    if (p.indices.entertainment < 40 && count('stadium') < 2) urgent.push('stadium');
    if (p.indices.health < 40 && count('hospital') < 2) urgent.push('hospital');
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
    ];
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
        const spot = m.findBuildSpot(p.index, id, p.home, 16, 75, this.rng);
        if (!spot) continue;
        const r = m.orderBuild(b.id, id, spot.x, spot.z);
        if (r.ok) { mine.push(r.site); break; }
      }
    }

    // ---- production
    if (count('builder') < 2 && p.stocks.treasury > 600) {
      const cap = m.get(p.capitolId);
      if (cap && !cap.queue.length) m.queueUnit(cap.id, 'builder');
    }
    const weights = {
      soldiers: s.ground * 0.5, tank: s.ground, aa_gun: 25, apc: s.ground * 0.3, rocket_artillery: s.ground * 0.5, repair_medic: 10,
      missile_launcher: time > 240 ? s.missile * 0.4 : 0,
      corvette: s.naval * 0.6, destroyer: s.naval, submarine: s.naval * 0.6, supply_ship: 8, carrier: time > 480 ? s.naval * 0.3 : 0, landing_ship: 0,
      fighter: s.air, helicopter: s.air * 0.5, drone: 25, tanker: 6, aewc: 10, airlifter: 4, stealth_bomber: time > 420 ? s.air * 0.3 : 0,
    };
    if (this.passive) for (const k of Object.keys(weights)) if (!['soldiers', 'aa_gun', 'tank'].includes(k)) weights[k] = 0;
    // keep money aside for a strike when a launcher is ready and targets are known
    const launcherReady = p.known.size && mine.some((e) => ['ballistic', 'cruise'].some((a) => { const ab = m.abilityFor(e, a); return ab && ab.cd <= 0 && (e.kind === 'unit' || e.constructed); }));
    if (launcherReady) this.saving = { treasury: (this.saving?.treasury || 0) + 1600, minerals: (this.saving?.minerals || 0) + 200 };
    const unitCap = this.passive ? 8 : Infinity;
    for (const b of mine) {
      if (mine.filter((e) => e.kind === 'unit').length >= unitCap) break;
      if (b.kind !== 'building' || !b.constructed || !b.def.produces || b.defId === 'capitol' || b.queue.length >= 2) continue;
      const options = b.def.produces.filter((u) => u !== 'builder' && weights[u] > 0);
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
        for (const abId of ['nuclear', 'mirv', 'ballistic', 'slbm', 'cruise']) {
          const ab = m.abilityFor(e, abId);
          if (!ab || ab.cd > 0 || ab.locked) continue;
          if (abId === 'nuclear' && (time < 900 || p.stability < 50 || this.rng.chance(0.85))) continue;
          if (abId === 'mirv' && (time < 600 || this.rng.chance(0.5))) continue;
          if (e.kind === 'building' && !e.constructed) continue;
          if (p.stocks.treasury - (ab.cost.treasury || 0) < reserve) continue;
          const t = targets.find((k) => Math.hypot(k.x - e.x, k.z - e.z) < ab.range);
          if (t) { m.useAbility(e.id, abId, this.jitter(t, 4)); break; }
        }
      }
    }

    // ---- attack waves
    const idle = army.filter((u) => !u.order && u.defId !== 'aa_gun' && Math.hypot(u.x - p.home.x, u.z - p.home.z) < 160);
    const value = idle.reduce((sum, u) => sum + (UNITS[u.defId].cost.treasury || 0), 0);
    if (time > this.nextWave && (value > 5500 + this.waves * 2000 || (time > this.nextWave + 150 && idle.length >= 6))) {
      this.waves++;
      this.nextWave = time + 150;
      const cap = enemy.capitolId && p.known.has(enemy.capitolId) ? m.get(enemy.capitolId) : null;
      const ground = idle.filter((u) => u.domain === 'ground');
      const sea = idle.filter((u) => u.domain === 'sea');
      const air = idle.filter((u) => u.domain === 'air');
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

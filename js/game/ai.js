// The computer nations of Solo Mode. They play by the same rules, prices and
// limits as the player: what rises from Easy to Hard is how well they think.
//
//   look      what do we have, what have we seen of the enemy, what did we lose
//   economy   market, homes, and farms, derricks and mines that pay for the war
//   build     urgent needs, then what was destroyed, then the nation's plan
//   produce   the army the plan and the enemy's army call for
//   defend    enough units against every attack, no more
//   war       operations by land, sea and air, landings, raids and missiles
//             (ai-war.js), several at once at the higher levels
//
//   easy    one attack at a time by land or air, slow to grow, no backups early
//   normal  a navy and landings too, answers what the enemy builds, a second
//           capitol, rebuilds what it loses, pulls beaten units back to heal
//   hard    a war economy, three capitols, layered missile defence, attacks from
//           several sides together with missile volleys, nuclear weapons; hit
//           hard, it strikes back at once while it rebuilds
//
// At every level it starts calm and turns more aggressive as the battle goes on
// (`heat`, 0 to 1): first small raids on outlying places with a small army and
// no missiles, then bigger waves, missiles, and at last everything it has.
// It also earns and hits a little less than a player's nation (AI_HAND).
//
// passive (the Tutorial): it builds and defends but never attacks.

import { UNITS } from '../data/units.js';
import { BUILDINGS, MAX_POPULATION, MAX_CAPITOLS, CAPITOL_SPACING } from '../data/buildings.js';
import { makeRng } from '../util/rng.js';
import { MARKET } from '../data/resources.js';
import { SUPER_COST } from '../data/supers.js';
import { War } from './ai-war.js';

// calm: seconds until its temper starts to rise; full: when it holds nothing
// back; army: how much army (in money) it keeps when calm and when furious;
// nukeHeat, superHeat: how angry it must be for the worst weapons.
export const LEVELS = {
  easy: {
    rank: 0, think: 1.2, builders: 2, eco: [4, 150, 9], homes: 120, pace: 1.35, capitols: [[2, 900]], counter: 0, queue: 1, sites: 1,
    ops: 1, firstWave: 300, waveGap: 150, waveValue: 5500, kinds: { land: 1, air: 0.7 }, retreat: 0, scouts: [1, 70],
    strikes: ['nuclear', 'mirv', 'ballistic', 'slbm', 'cruise'], nuke: 0.15, nukeTime: 900, fund: 0,
    calm: 300, full: 2700, army: [8000, 26000], nukeHeat: 0.6, superHeat: 0.75,
  },
  normal: {
    rank: 1, think: 1, builders: 3, eco: [6, 60, 16], homes: 170, pace: 1, capitols: [[2, 480]], counter: 0.6, queue: 2, sites: 2,
    ops: 2, firstWave: 240, waveGap: 100, waveValue: 4500, kinds: { land: 1, air: 0.8, sea: 0.9, landing: 0.7, raid: 0.4 }, retreat: 0.3, scouts: [1, 45],
    strikes: ['nuclear', 'mirv', 'ballistic', 'slbm', 'bm_salvo', 'cruise', 'tomahawk'], nuke: 0.25, nukeTime: 840, fund: 0.15,
    calm: 240, full: 1800, army: [11000, 50000], nukeHeat: 0.55, superHeat: 0.65,
  },
  hard: {
    rank: 2, think: 0.6, builders: 5, eco: [9, 24, 26], homes: 200, pace: 0.62, capitols: [[2, 270], [3, 540]], counter: 1, queue: 3, sites: 4,
    ops: 4, firstWave: 170, waveGap: 55, waveValue: 3600, kinds: { land: 1, air: 1, sea: 1, landing: 1, raid: 0.8 }, retreat: 0.45, scouts: [2, 28],
    strikes: ['hbomb', 'abomb', 'nuclear', 'hpm', 'mirv', 'bm_salvo', 'ballistic', 'slbm', 'tomahawk', 'cruise'], nuke: 1, nukeTime: 540, fund: 0.3,
    calm: 170, full: 1080, army: [15000, 160000], nukeHeat: 0.6, superHeat: 0.7,
  },
};

export const price = (c = {}) => (c.treasury || 0) + (c.minerals || 0) * 3 + (c.oil || 0) * 4;
export const valueOf = (e) => price((UNITS[e.defId] || BUILDINGS[e.defId])?.cost);
export const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const ECO = ['farm_water', 'oil_derrick', 'mine'];
const SHIPS = ['destroyer', 'corvette', 'submarine', 'drone_boat', 'carrier', 'ssbn'];
// What kind of enemy a unit is, to choose the right answer to it.
const CLASS = {
  soldiers: 'inf', apc: 'armor', tank: 'armor', rocket_artillery: 'gun', missile_launcher: 'gun', aa_gun: 'aa', sam_launcher: 'aa',
  fighter: 'air', helicopter: 'air', drone: 'air', stealth_bomber: 'air', aewc: 'air', airlifter: 'air', tanker: 'air',
  submarine: 'sub', ssbn: 'sub', destroyer: 'sea', corvette: 'sea', carrier: 'sea', drone_boat: 'sea', landing_ship: 'sea', minesweeper: 'sea', supply_ship: 'sea', gas_ship: 'sea',
};
// kept in a checkpoint
const KEEP = ['nextScout', 'nextGasScout', 'nextMines', 'lossT', 'bruise', 'best', 'purse', 'chest', 'foeId', 'hits', 'angle'];

export class AIController {
  constructor(match, index, { passive = false, level = 'easy', state = null } = {}) {
    this.m = match;
    this.passive = passive;
    this.level = LEVELS[level] ? level : 'easy';
    this.L = LEVELS[this.level];
    this.p = match.players[index];
    this.index = index;
    this.t = this.L.think * ((index * 0.37) % 1); // several computer nations take turns to think
    this.rng = makeRng(`ai:${match.seed}:${index}:${match.time | 0}`);
    this.nextScout = 20;
    this.nextGasScout = 90;
    this.nextMines = 400;
    this.seen = new Map(); // enemy units we have seen: id -> { d, o, x, z, t }
    this.best = {}; // the most of each building we ever had: what is missing was destroyed
    this.bruise = 0; // the value we lost lately (halves every 45 s)
    this.lossT = 0;
    this.chest = 0; // what the super weapon's war chest should hold by now
    this.purse = { build: 0, army: 0, shells: 0, big: 0 };
    this.fund = 0; // the last of them, for short
    this.next = 0; // price of the building that comes next
    this.threat = 0;
    this.hits = {}; // what the enemy strikes us with
    this.angle = null; // where the last attack came from
    this.hurt = new Map(); // units sent back to heal: id -> until
    this.noRoom = {}; // buildings we found no place for: look again at this time
    this.store = {};
    this.short = {}; // materials to buy for the next building
    this.needs = {}; // units an operation is waiting for
    this.war = new War(this);
    if (state) { for (const k of KEEP) if (state[k] !== undefined) this[k] = state[k]; this.war.load(state.war); }
  }

  // What a checkpoint needs to carry on.
  state() { return { ...Object.fromEntries(KEEP.map((k) => [k, this[k]])), war: this.war.state() }; }

  update(dt) {
    this.t += dt;
    if (this.t < this.L.think) return;
    const step = this.t;
    this.t = 0;
    if (!this.p.alive || this.m.over) return;
    this.think(step);
  }

  // How aggressive it is by now, 0 to 1. Who hits it hard makes it angry.
  get heat() {
    const { calm, full } = this.L, h = (this.m.time - calm) / (full - calm);
    return Math.max(0, Math.min(1, h + (this.reeling && h > 0.1 ? 0.15 : 0)));
  }

  // The army it wants by now: grows with its temper, and never less than what
  // it has seen of the enemy's.
  get armyGoal() { const [a, b] = this.L.army; return Math.max(a + (b - a) * this.heat ** 1.3, this.foePower * 1.1); }

  enemies() { return this.m.players.filter((q) => q.alive && q !== this.p); }

  think(dt) {
    const foes = this.enemies();
    if (!foes.length) return;
    this._look(dt);
    this.foe = this._pickFoe(foes);
    if (this.p.headless && this._lastStand()) return;
    const T = this.p.stocks, came = this.end == null ? 0 : T.treasury - this.end, before = T.treasury;
    this._market();
    this._share(came + T.treasury - before);
    this._build();
    this._produce();
    if (this.passive) { this._guardHome(); return; }
    this._research();
    this._scout();
    this._atSea();
    this._defend();
    this.war.update(dt);
    this._tricks();
    this.end = T.treasury;
  }

  // Money comes in four purses: buildings, the army, its missiles, and one big
  // thing that takes saving up (a backup capitol, a nuclear weapon).
  _share(gain) {
    const { L } = this, P = this.purse, T = Math.max(0, this.p.stocks.treasury), t = this.m.time / L.pace;
    const danger = this.danger = this.reeling || this.threat > this.power * 0.5;
    let army = this.passive ? 0.3 : L.rank === 0 ? 0.5 : L.rank === 1 ? (t < 160 ? 0.12 : t < 330 ? 0.35 : 0.55) : t < 280 ? 0.1 : t < 520 ? 0.35 : 0.5;
    if (danger) army = this.p.headless ? 0.3 : 0.75;
    const big = this.goal && !danger ? this.goal.share * (this.goal.id === 'capitol' ? 1 : t > 900 ? 1 : 0.6) : 0;
    const shells = this.passive || t < 300 ? 0 : 0.16 + L.rank * 0.05, rest = gain * (1 - big);
    P.big += gain * big; P.army += rest * army * (1 - shells); P.shells += rest * army * shells; P.build += rest * (1 - army);
    // nothing to save for, or enough of it: the rest goes where it is needed
    if (!this.goal) { P.build += P.big; P.big = 0; } else if (P.big > this.goal.cost) { P.army += P.big - this.goal.cost; P.big = this.goal.cost; }
    const room = this.next ? Math.max(L.rank ? 1600 : 900, this.next * 1.25) : 400;
    if (P.build > room && t > 120) { P.army += P.build - room; P.build = room; }
    if (P.shells > 14000) { P.army += P.shells - 14000; P.shells = 14000; }
    // hit hard: the capitol comes before missiles, and army money that no factory
    // can use at the moment rebuilds the factories
    if (this.p.headless) { P.big += P.shells; P.shells = 0; }
    if (danger && L.rank && P.army > 2500) { P.build += (P.army - 2500) * 0.5; P.army -= (P.army - 2500) * 0.5; }
    if (P.army > 9000 && P.build < 6000) { P.build += (P.army - 9000) * 0.5; P.army -= (P.army - 9000) * 0.5; }
    for (const k of Object.keys(P)) P[k] = Math.max(0, P[k]);
    const sum = P.big + P.army + P.build + P.shells, f = sum > 0 ? T / sum : 0;
    if (sum > 0) for (const k of Object.keys(P)) P[k] *= f; else P.build = T;
    this.fund = P.big;
  }

  // ------------------------------------------------------------------ look
  _look(dt) {
    this.step = dt;
    const m = this.m, p = this.p, now = m.time;
    this.mine = m.entitiesOf(p.index);
    this.by = {};
    this.n = {}; // finished and unfinished
    for (const e of this.mine) { (this.by[e.defId] ||= []).push(e); this.n[e.defId] = (this.n[e.defId] || 0) + 1; }
    this.units = this.mine.filter((e) => e.kind === 'unit');
    this.army = this.units.filter((e) => e.weapon && !e.carrier && !e.drop);
    this.sites = this.mine.filter((e) => e.kind === 'building');
    for (const e of this.sites) if (e.constructed) this.best[e.defId] = Math.max(this.best[e.defId] || 0, this.by[e.defId].filter((q) => q.constructed).length);
    this.power = this.army.reduce((s, e) => s + valueOf(e) * (0.4 + 0.6 * e.hp / e.maxHp), 0);
    // what we lost since the last look
    const ids = new Map(this.mine.map((e) => [e.id, valueOf(e)]));
    let lost = 0;
    if (this.had) for (const [id, v] of this.had) if (!ids.has(id)) lost += v;
    this.had = ids;
    this.bruise = this.bruise * 0.5 ** (dt / 45) + lost;
    this.reeling = this.bruise > 1800 + 0.4 * (this.power + this.bruise) || p.headless;
    // what of the enemy's fell since then (the operations count it as theirs)
    this.fallen = [];
    for (const k of this.known || []) if (!m.get(k.id)) this.fallen.push({ x: k.x, z: k.z, v: price(BUILDINGS[k.defId].cost) });
    for (const [id, s] of this.seen) if (!m.get(id)) this.fallen.push({ x: s.x, z: s.z, v: price(UNITS[s.d].cost) });
    // enemy units in sight, and those seen lately
    for (const id of p.detected) {
      const e = m.get(id);
      if (e && e.kind === 'unit' && m.foes(e.owner, p.index)) this.seen.set(id, { d: e.defId, o: e.owner, x: e.x, z: e.z, t: now });
    }
    for (const [id, s] of this.seen) if (now - s.t > 160 || !m.get(id)) this.seen.delete(id);
    this.foeMix = { inf: 0, armor: 0, gun: 0, aa: 0, air: 0, sea: 0, sub: 0 };
    let sum = 0;
    for (const s of this.seen.values()) { const v = price(UNITS[s.d].cost); this.foeMix[CLASS[s.d]] += v; sum += v; }
    this.foePower = sum;
    for (const k of Object.keys(this.foeMix)) this.foeMix[k] /= Math.max(4000, sum);
    // missiles and bombs on their way to us tell what to defend against
    for (const pr of m.projectiles) {
      if (!pr.alive || pr.aiSeen === p.index || !m.foes(pr.owner, p.index) || !pr.seenBy?.has(p.index)) continue;
      if (!['ballistic', 'mirv', 'cruise', 'hpm', 'bomb'].includes(pr.kind)) continue;
      pr.aiSeen = p.index;
      this.hits[pr.nuclear ? 'nuke' : pr.kind] = (this.hits[pr.nuclear ? 'nuke' : pr.kind] || 0) + 1;
    }
    this.known = [...p.known.entries()].map(([id, k]) => ({ id, ...k })).filter((k) => m.get(k.id) && m.foes(k.owner, p.index) && m.players[k.owner].alive);
    const r = p.rates || {};
    this.income = (r.treasury || 0) + Object.keys(MARKET).reduce((s, k) => s + Math.max(0, r[k] || 0) * MARKET[k].sell, 0);
  }

  has(id, n = 1) { return (this.by[id] || []).filter((e) => e.constructed !== false).length >= n; }
  count(id) { return this.n[id] || 0; }

  // Several opponents: the one we know best, that is near and weak, and that hurts us.
  _pickFoe(foes) {
    if (foes.length === 1) return foes[0];
    const m = this.m, cur = foes.find((q) => q.index === this.foeId);
    if (cur && m.time < (this.foeT || 0)) return cur;
    this.foeT = m.time + 50;
    const open = foes.filter((q) => m.foes(q.index, this.p.index));
    if (!open.length) return foes[0];
    if (!this.L.rank) { const q = open.find((x) => x.index === this.foeId) || this.rng.pick(open); this.foeId = q.index; return q; }
    const score = (q) => {
      const near = 1 - Math.min(1, dist(q.home || this.p.home, this.p.home) / (m.world.half() * 2));
      const known = this.known.filter((k) => k.owner === q.index).length, close = [...this.seen.values()].filter((s) => s.o === q.index && this._nearest(this.sites, s, 90)).length;
      return near * 2 + Math.min(1.5, known * 0.1) + close * 0.4 + (q === cur ? 0.8 : 0) + this.rng.next() * 0.3;
    };
    const pick = open.sort((a, b) => score(b) - score(a))[0];
    this.foeId = pick.index;
    return pick;
  }

  _nearest(list, at, maxD = Infinity) {
    let best = null, bd = maxD;
    for (const e of list) { const d = Math.hypot(e.x - at.x, e.z - at.z); if (d < bd) { bd = d; best = e; } }
    return best;
  }

  // The last capitol has fallen. Hard never gives up while it can still build
  // or fight; the others surrender when there is little left.
  _lastStand() {
    const m = this.m, p = this.p;
    const fighters = this.units.filter((e) => e.weapon).length, builder = this.units.some((e) => e.def.builder);
    const worth = p.stocks.treasury + Object.keys(MARKET).reduce((s, k) => s + (p.stocks[k] || 0) * MARKET[k].sell, 0);
    const makes = this.sites.some((e) => e.constructed && e.def.produces && e.defId !== 'capitol');
    const canRebuild = (builder || (makes && this.has('army_base'))) && worth > (BUILDINGS.capitol.cost.treasury || 0) * (this.L.rank ? 0.35 : 0.8);
    const done = this.L.rank === 2 ? !fighters && !builder && !makes : fighters < (this.L.rank ? 2 : 4) && !canRebuild;
    if (!this.passive && done && this.rng.chance(0.25)) { m.surrender(p.index); return true; }
    if (!p.fightOn) m.fightOn(p.index);
    return false;
  }

  // --------------------------------------------------------------- economy
  // World market: surpluses become money, shortfalls are covered.
  _market() {
    const m = this.m, p = this.p, L = this.L, S = p.stocks;
    const tight = this.reeling && L.rank === 2, early = L.rank && m.time < 200; // at first every coin goes into growth
    // later on, part of the income goes into the war chest of the super weapon
    const saving = !this.passive && L.rank && !p.superUsed && m.time > (L.rank === 2 ? 420 : 840) && this.income > 80;
    if (saving && !tight) this.chest = Math.min(5150, this.chest + (this.income * (L.rank === 2 ? 0.24 : 0.15) * this.step) / 10.5);
    for (const k of Object.keys(MARKET)) {
      const goal = saving && SUPER_COST[k] ? this.chest : 0;
      const floor = Math.max(goal, (this.short[k] || 0) + 120, (this.store[k] || 0) + 120, k === 'minerals' ? (L.rank ? 1100 : 900) : k === 'oil' ? 800 : 450);
      if (S[k] > floor + 200) m.trade(p.index, k, Math.min(L.rank === 2 ? 6 : 3, Math.floor((S[k] - floor) / 100)));
      else if (p.shortages.has(k) && S.treasury > (L.rank ? 700 : 1500)) m.trade(p.index, k, -1);
      else if (S[k] < (this.short[k] || 0) + 60 && S.treasury > 700) m.trade(p.index, k, -Math.min(L.rank === 2 ? 5 : 2, Math.ceil(((this.short[k] || 0) + 60 - S[k]) / 100)));
      else if (S[k] < (early ? 130 : 350) && S.treasury > 2600) m.trade(p.index, k, -2);
      else if (L.rank && k === 'oil' && S[k] < 260 && S.treasury > 800) m.trade(p.index, k, -2);
      else if (L.rank && !early && k === 'minerals' && S[k] < 700 && S.treasury - this.fund > 1500) m.trade(p.index, k, -3);
      else if (goal && S[k] < goal && S.treasury - this.fund > (L.rank === 2 ? 6000 : 10000)) m.trade(p.index, k, -3);
    }
    // the capitol is gone: everything goes into a new one
    if (p.headless && S.treasury < BUILDINGS.capitol.cost.treasury) for (const k of Object.keys(MARKET)) { const keep = k === 'minerals' ? 1700 : k === 'oil' ? 350 : 120; if (S[k] > keep + 100) m.trade(p.index, k, Math.floor((S[k] - keep) / 100)); }
    else if (p.headless && S.minerals < 1500 && S.treasury > 10500) m.trade(p.index, 'minerals', -4);
  }

  // The farm, derrick or mine that brings in most for this nation, with an
  // eye on what is running short.
  _ecoPick() {
    const p = this.p, out = p.profile.output, W = this.m.weather, o = (k) => (out[k] ?? 1) * (W.output?.(k, p) ?? 1);
    const worth = {
      farm_water: (3.2 * o('food') * MARKET.food.sell + 3.6 * o('water') * MARKET.water.sell) * (Math.min(p.stocks.food, p.stocks.water) < 250 ? 2 : 1),
      oil_derrick: 2.6 * o('oil') * MARKET.oil.sell * (p.stocks.oil < 400 ? 2.5 : 1),
      mine: 2.6 * o('minerals') * MARKET.minerals.sell * (p.stocks.minerals < 700 ? 2 : 1.15),
    };
    return ECO.map((id) => ({ id, v: worth[id] / (1 + this.count(id) * 0.09) })).sort((a, b) => b.v - a.v)[0].id;
  }

  // --------------------------------------------------------------- building
  _wanted() {
    const m = this.m, p = this.p, L = this.L, time = m.time, s = p.profile.stats, n = (id) => this.count(id);
    const list = [], room = (id) => !(this.noRoom[id] > time), add = (id, k, o = {}) => { if (n(id) < k && room(id)) list.push({ id, n: k, ...o }); };
    const pend = (id) => this.sites.some((e) => e.defId === id && !e.constructed);
    const need = (id, o) => { if (!pend(id) && room(id)) list.push({ id, n: n(id) + 1, ...o }); };
    // ---- without it nothing works
    if (p.headless) add('capitol', n('capitol') + (pend('capitol') ? 0 : 1), { must: true });
    if (p.power.supply < p.power.demand * 1.12 + (L.rank ? 22 : 10)) need('power_plant');
    if ((p.rates.food || 0) < 0.6 || (p.rates.water || 0) < 0.6) need('farm_water');
    if ((p.rates.oil || 0) < 0.4 && n('oil_derrick') < 3 + L.rank * 2) need('oil_derrick');
    if ((p.rates.minerals || 0) < 1.5 && n('mine') < 3) need('mine');
    if (p.indices.entertainment < 40 + L.rank * 4 && n('stadium') < 2 + L.rank) need('stadium');
    if (p.indices.health < 40 + L.rank * 3 && n('hospital') < 2) need('hospital');
    // homes: for more citizens (they pay the taxes) and more units
    const home = () => (p.stocks.treasury - this.fund > (L.rank === 2 ? 6500 : 9000) && (p.housing || 0) <= 160 ? 'complex' : 'house');
    const units = m.unitCount(p.index) + m.queuedUnits(p.index), ucap = m.unitCap(p.index);
    const homesDue = (p.population > (p.housing || 0) * (L.rank === 2 ? 0.8 : 0.85) && (p.housing || 0) < (this.passive ? 100 : L.homes)) || (!this.passive && units >= ucap - 4 && ucap < MAX_POPULATION);
    // ---- what was destroyed goes up again (easy: only what its plan asks for)
    if (L.rank) for (const id of REBUILD) { const k = Math.min(this.best[id] || 0, id === 'capitol' ? MAX_CAPITOLS : 9); if (id !== 'house' && n(id) < k && (L.rank === 2 || MAIN.has(id))) add(id, k, { again: true }); }
    // ---- farms, derricks and mines that pay for everything else, then the
    // first places to build units
    const eco = ECO.reduce((q, id) => q + n(id), 0), [e0, per, top] = L.eco, sea = m.world.hasSea;
    const navy = sea && (s.naval >= 55 || (L.rank && s.naval >= 30) || (L.rank && !this.war.byLand));
    if (L.rank && !this.passive && (eco >= e0 - 1 || time > 170 || this.danger)) { add('factory', 1); add(!navy || s.air > s.naval ? 'airbase' : 'shipyard', time > 300 * L.pace ? 1 : 0); }
    if (homesDue && !pend('house') && !pend('complex')) need(home());
    if (!this.passive && eco < Math.min(top, e0 + time / per) && this.sites.filter((e) => ECO.includes(e.defId) && !e.constructed).length < 1 + L.rank) { const id = this._ecoPick(); list.push({ id, n: n(id) + 1, eco: true }); }
    // ---- the nation's plan; the higher the level, the sooner
    const t = time / L.pace;
    add('mine', 1); add('factory', 1); add('radar', 1);
    if (navy && s.naval >= 55) add('shipyard', 1);
    if (s.air >= 55 || (L.rank && !this.war.byLand)) add('airbase', 1);
    add('sam_site', 1);
    for (const [k, at] of L.capitols) if (!this.passive && time > at && (L.rank ? n('factory') && (this.income > 110 || time > at * 2) : p.stocks.treasury > 11000)) add('capitol', Math.min(MAX_CAPITOLS, k), { big: true });
    if (t > 260) { add('airbase', 1); if (navy) add('shipyard', 1); }
    if (t > 300) add('abm_site', 1);
    if (t > 330 && (s.missile >= 60 || L.rank)) add('missile_base', 1);
    if (t > 420) { add('sam_site', 2); if (L.rank || p.indices.education < 75) add('university', 1); }
    if (t > 480 && (L.rank || p.indices.logistics < 70)) add('transit_hub', 1);
    if (t > 520 && L.rank) { add('hospital', 1); add('army_base', 1); }
    if (t > 540) add('factory', 2);
    if (L.rank && p.profile.nuclear && t > (L.rank === 2 ? 480 : 780)) { add('uranium_mine', 1); add('enrichment', 1); }
    if (L.rank) {
      if (t > 560) { add('abm_site', 2); add('sam_site', 3); }
      if (t > 700) { add('airbase', 2); if (navy) add('shipyard', 2); add('missile_base', 2); }
      if (t > 860) { add('abm_site', 3); add('sam_site', 4); }
    }
    if (L.rank === 2) {
      if (t > 1000) { add('abm_site', 5); add('sam_site', 6); add('missile_base', 3); add('factory', 3); add('army_base', 2); }
      if (t > 640 && p.profile.nuclear) add('uranium_mine', 2);
      if (t > 620 && p.stocks.treasury > 9000) add('camo_tower', 3);
      if (t > 1200 && p.profile.nuclear) add('enrichment', 2);
    }
    // ---- answers to what the enemy does
    if (L.rank) {
      const x = this.foeMix, h = this.hits;
      if (x.air > 0.25) add('sam_site', 2 + L.rank + (x.air > 0.5 ? 1 : 0));
      if ((h.ballistic || 0) + (h.mirv || 0) >= 2) add('abm_site', 1 + L.rank);
      if (h.nuke || this.known.some((k) => k.defId === 'enrichment')) add('abm_site', 3);
      // money lies idle: more places to build units
      const rich = p.stocks.treasury - this.fund > (L.rank === 2 ? 4500 : 7000);
      if (rich && time > 200) {
        const kinds = this.war.byLand ? ['factory', 'airbase', navy && 'shipyard', 'army_base'] : [navy && 'shipyard', 'airbase', 'factory'];
        for (const id of kinds) if (id && n(id) < L.sites && !pend(id) && (this.by[id] || []).every((b) => b.queue.length >= Math.min(2, L.queue))) { need(id); break; }
      }
    }
    if (!sea) for (const w of list) if (w.id === 'shipyard') w.id = 'factory';
    return list;
  }

  _build() {
    const m = this.m, p = this.p, L = this.L, S = p.stocks, time = m.time;
    const wanted = this._wanted(), free = this.units.filter((e) => e.def.builder && !e.order && !e.fled && !e.carrier);
    // one big thing at a time gets its own savings: a backup capitol, then the bomb
    const cap = wanted.find((w) => w.id === 'capitol' && !w.must && S.minerals > 500), warhead = L.nuke >= 1 && S.enriched >= 100 && m.time > L.nukeTime && this.war.nukeReady();
    this.goal = cap ? { id: 'capitol', cost: BUILDINGS.capitol.cost.treasury, share: 0.42 } : warhead ? { id: 'nuke', cost: warhead, share: L.fund } : null;
    this.short = {};
    this.next = wanted.length ? BUILDINGS[(wanted.find((w) => !w.big) || wanted[0]).id].cost.treasury || 0 : 0;
    const P = this.purse;
    this.store = L.rank && cap ? BUILDINGS.capitol.cost : {}; // what the market may not sell
    if (L.rank && cap && this.fund > 7600) for (const k of ['minerals', 'oil']) this.short[k] = BUILDINGS.capitol.cost[k] || 0;
    const working = new Set(this.units.map((u) => u.order?.buildingId).filter(Boolean));
    const spent = [];
    for (const b of free) {
      const near = (list) => this._nearest(list, b);
      const unfinished = near(this.sites.filter((e) => !e.constructed && !working.has(e.id) && !e.def.sea));
      if (unfinished) { m.orderRepair(b.id, unfinished.id); working.add(unfinished.id); continue; }
      const damaged = near(this.sites.filter((e) => e.constructed && e.hp < e.maxHp * (L.rank ? 0.85 : 0.7) && !working.has(e.id) && !e.def.sea && !this._underFire(e)));
      if (damaged && (!this.reeling || damaged.def.weapon || MAIN.has(damaged.defId))) { m.orderRepair(b.id, damaged.id); working.add(damaged.id); continue; }
      let hold = 0, done = false;
      for (const w of wanted) {
        if (this.count(w.id) >= w.n) continue;
        const cost = BUILDINGS[w.id].cost, own = w.must ? P.big + P.army : w.id === 'capitol' ? P.big : 0;
        const money = P.build + own - (w.eco && time < 360 ? 0 : hold);
        if (w.big && this.fund < cost.treasury * 0.85) continue; // its own purse is still filling
        if (money < (cost.treasury || 0) || !m.canAfford(p, cost)) {
          // wait for the important things, but let cheap ones that earn money pass
          if (!hold) hold = Math.min(cost.treasury || 0, 2500) * (w.eco ? 0.4 : 0.8);
          if (L.rank && money >= (cost.treasury || 0)) for (const k of ['minerals', 'oil']) if ((cost[k] || 0) > S[k]) this.short[k] = Math.max(this.short[k] || 0, cost[k]);
          if (w.must) break;
          continue;
        }
        const spot = this._spot(w);
        if (!spot) { this.noRoom[w.id] = m.time + 90; continue; }
        const r = m.orderBuild(b.id, w.id, spot.x, spot.z);
        if (r.ok) {
          this.sites.push(r.site); this.mine.push(r.site); (this.by[w.id] ||= []).push(r.site); this.n[w.id] = this.count(w.id) + 1;
          working.add(r.site.id); spent.push(w.id); done = true;
          let c = cost.treasury || 0;
          for (const k of w.id === 'capitol' ? ['big', 'build', 'army'] : ['build', 'army']) { const x = Math.min(P[k], c); P[k] -= x; c -= x; }
          this.fund = P.big;
          break;
        }
      }
      if (done || this.passive) continue;
      // nothing to build: clear rubble, which also brings some material back
      if (L.rank) { const rb = this._nearest(m.rubble.filter((r) => r.owner === p.index && !this.units.some((u) => u.order?.rubbleId === r.id)), b, 160); if (rb) m.orderSalvage(b.id, rb.id); }
    }
  }

  _underFire(e) { return this.m.time - (e.lastHit ?? -99) < 4 && [...this.seen.values()].some((s) => this.m.time - s.t < 3 && Math.hypot(s.x - e.x, s.z - e.z) < 60 && UNITS[s.d].weapon); }

  // Where a building goes: defences towards the danger and next to what they
  // protect, the economy behind it, backup capitols far from the first one.
  _spot(w) {
    const m = this.m, p = this.p, id = w.id, rng = this.rng, rank = this.L.rank;
    const home = m.get(p.capitolId) || p.home, foe = this.foe.home || { x: 0, z: 0 };
    const front = this.angle ?? Math.atan2(foe.z - home.z, foe.x - home.x), rear = front + Math.PI;
    if (id === 'capitol') {
      const caps = m.capitols(p.index, true);
      if (!caps.length) return m.findBuildSpot(p.index, id, p.home, 16, 120, rng, rank ? rear : null);
      for (const [a, b] of rank ? [[60, 130], [4, 70]] : [[4, 70]]) { const q = m.findBuildSpot(p.index, id, home, CAPITOL_SPACING + a, CAPITOL_SPACING + b, rng, rank ? rear + (rng.next() - 0.5) : null); if (q) return q; }
      return null;
    }
    if (id === 'camo_tower') return m.findBuildSpot(p.index, id, home, 14, 27, rng);
    if (!rank) return m.findBuildSpot(p.index, id, home, 16, 75, rng);
    if (id === 'sam_site' || id === 'abm_site') {
      // the capitol with the least cover first
      const caps = m.capitols(p.index), cover = (c) => (this.by[id] || []).filter((e) => dist(e, c) < 70).length;
      const at = caps.sort((a, b) => cover(a) - cover(b))[0] || home;
      return m.findBuildSpot(p.index, id, at, 14, 48, rng, front + (rng.next() - 0.5) * 1.6);
    }
    // on hard, a second factory, airbase or missile base stands by another
    // capitol: one bomb should not take them all
    const caps = m.capitols(p.index), spread = rank === 2 && caps.length > 1 && this.count(id) % 2 === 1 && !BUILDINGS[id].coastal;
    const at = spread ? caps.find((c) => c.id !== p.capitolId) || home : home, far = rank === 2 ? 105 : 85;
    if (BUILDINGS[id].coastal) { for (const [a, b] of [[16, 90], [70, 170], [140, 300]]) { const q = m.findBuildSpot(p.index, id, home, a, b, rng); if (q) return q; } return null; }
    const back = ECO.includes(id) || ['house', 'complex', 'power_plant', 'enrichment', 'uranium_mine', 'missile_base', 'hospital', 'university', 'stadium'].includes(id);
    return m.findBuildSpot(p.index, id, at, 16, far, rng, back ? rear + (rng.next() - 0.5) * 2 : null);
  }

  // ------------------------------------------------------------- production
  _weights() {
    const p = this.p, s = p.profile.stats, L = this.L, time = this.m.time, x = this.foeMix, c = L.counter, land = this.war.byLand;
    const t = time / L.pace, g = land ? 1 : L.rank ? 0.3 : 1, sea = land ? 1 : 1.5, air = land ? 1 : 1.35;
    const w = {
      soldiers: s.ground * (L.rank === 2 ? 0.22 : 0.5), tank: s.ground, apc: s.ground * (L.rank === 2 ? 0.12 : 0.3), rocket_artillery: s.ground * 0.5, aa_gun: 16, sam_launcher: t > 260 ? 6 + L.rank * 2 : 0,
      missile_launcher: t > 240 ? s.missile * (0.3 + L.rank * 0.1) : 0,
      corvette: s.naval * 0.5, destroyer: s.naval * (L.rank ? 1.3 : 1), submarine: s.naval * 0.7, carrier: t > 560 ? s.naval * 0.5 : 0, ssbn: L.rank === 2 && t > 900 && this.income > 90 ? s.naval * 0.5 : 0, drone_boat: 8 + s.naval * 0.1,
      fighter: s.air, helicopter: s.air * 0.6, drone: L.rank ? 9 * (this.war.skill.raid ?? 1) : 14, stealth_bomber: t > (L.rank === 2 ? 420 : 460) ? s.air * (0.25 + L.rank * 0.12) : 0,
    };
    for (const k of ['soldiers', 'tank', 'apc', 'rocket_artillery']) w[k] *= g;
    for (const k of SHIPS) w[k] *= this.m.world.hasSea ? sea : 0;
    for (const k of ['fighter', 'helicopter', 'stealth_bomber']) w[k] *= air;
    if (c) {
      // the right answer to what the enemy fields
      w.aa_gun += x.air * 75 * c; w.sam_launcher += x.air * 60 * c; w.fighter += x.air * 90 * c;
      w.helicopter += x.armor * 90 * c; w.tank += (x.inf + x.gun) * 50 * c * g; w.rocket_artillery += (x.inf + x.aa) * 60 * c * g;
      if (this.m.world.hasSea) { w.submarine += x.sea * 110 * c; w.destroyer += (x.sub + x.sea * 0.5) * 100 * c; w.corvette += x.sub * 60 * c; }
      if (x.aa + (this.known.filter((k) => k.defId === 'sam_site').length * 0.08) > 0.3) { w.fighter *= 0.6; w.helicopter *= 0.6; w.missile_launcher *= 1.5; w.rocket_artillery *= 1.2; }
    }
    return w;
  }

  // Helpers every army needs: medics, supply ships, tankers, scouts, landing ships.
  _support() {
    const m = this.m, p = this.p, L = this.L, time = m.time, n = (id) => this.count(id) + this.sites.reduce((k, b) => k + (b.queue || []).filter((q) => q.defId === id).length, 0);
    const out = [], want = (id, k) => { if (k > 0 && n(id) < k) out.push(id); };
    const of = (d) => this.army.filter((e) => e.domain === d).length;
    if (p.gasFound?.size && L.rank < 3) want('supply_ship', 1);
    want('supply_ship', Math.min(1 + (L.rank === 2 ? 1 : 0), Math.floor(of('sea') / 3)));
    want('gas_ship', Math.min(3, p.rigs || 0));
    want('repair_medic', Math.min(1 + L.rank * 2, Math.floor(of('ground') / (L.rank === 2 ? 6 : 8))));
    if (time > (this.droneT || 0)) want('drone', L.scouts[0]); // one that was shot down is not replaced at once
    if (time > 420) want('aewc', L.rank ? 1 : 0);
    if (of('air') >= 6 && time > 500) want('tanker', L.rank ? 1 : 0);
    if (L.rank === 2 && time > 420) want('airlifter', 1);
    if (m.mines.some((mn) => mn.owner !== p.index && mn.seen.has(p.index))) want('minesweeper', 1);
    for (const [id, k] of Object.entries(this.needs)) want(id, k);
    return out;
  }

  _produce() {
    const m = this.m, p = this.p, L = this.L, S = p.stocks, P = this.purse, danger = this.danger;
    // builders come first: without them nothing else happens
    const builders = this.count('builder') + this.sites.reduce((k, b) => k + (b.queue || []).filter((q) => q.defId === 'builder').length, 0);
    const wantB = this.passive ? 2 : Math.min(L.builders, 2 + Math.floor(m.time / (L.rank === 2 ? 60 : 150)));
    if (builders < wantB && S.treasury > 450) {
      const from = this.sites.filter((e) => e.constructed && e.def.produces?.includes('builder') && e.queue.length < 2);
      const at = from.find((e) => e.id === p.capitolId) || from[0];
      if (at && m.queueUnit(at.id, 'builder').ok) P.build = Math.max(0, P.build - 300);
    }
    if (this.passive) {
      if (this.units.length >= 8) return;
      for (const b of this.sites) if (b.constructed && b.def.produces && b.defId !== 'capitol' && !b.queue.length && S.treasury > 1600) { const o = b.def.produces.filter((u) => ['soldiers', 'aa_gun', 'tank'].includes(u)); if (o.length && m.queueUnit(b.id, this.rng.pick(o)).ok) return; }
      return;
    }
    const w = this._weights(), support = this._support(), full = !danger && this.power > this.armyGoal;
    const have = {}; let all = 1;
    for (const e of this.army) { const v = valueOf(e); have[e.defId] = (have[e.defId] || 0) + v; all += v; }
    for (const b of this.sites) for (const q of b.queue || []) if (q.defId) { const v = price(UNITS[q.defId].cost); have[q.defId] = (have[q.defId] || 0) + v; all += v; }
    const total = Object.values(w).reduce((a, b) => a + b, 0) || 1;
    // materials the next building waits for stay in the store
    const keepM = danger ? 0 : Math.min(600, (this.short.minerals || 0) * 0.5);
    const makers = this.sites.filter((b) => b.constructed && b.def.produces && b.defId !== 'capitol' && b.queue.length < L.queue && !(b.stun > m.time)).sort((a, b) => a.queue.length - b.queue.length);
    for (const b of makers) {
      const opts = b.def.produces.filter((u) => u !== 'builder');
      let pick = opts.find((u) => support.includes(u) && !m.unitLimit(b, u));
      if (pick) support.splice(support.indexOf(pick), 1);
      else if (full) continue; // army enough for now
      else {
        // the kind we are furthest behind on
        const gap = (u) => (w[u] || 0) / total - (have[u] || 0) / all;
        const list = opts.filter((u) => w[u] > 0 && !m.unitLimit(b, u)).map((u) => ({ u, g: gap(u) + (L.rank === 2 ? 0 : this.rng.next() * (L.rank ? 0.06 : 0.25)) })).sort((x, y) => y.g - x.g);
        if (!list.length) continue;
        pick = list[0].u;
        // in danger: whatever we can pay for now
        const pay = (q) => P.army >= (m.unitCost(p.index, q.u).treasury || 0) && m.canAfford(p, m.unitCost(p.index, q.u));
        if (danger || !L.rank) {
          const q = list.find(pay); pick = (q || list[0]).u;
          if (!q && L.rank) { const c = m.unitCost(p.index, pick); for (const k of ['minerals', 'oil']) if ((c[k] || 0) > S[k]) this.short[k] = Math.max(this.short[k] || 0, c[k]); }
        }
        // otherwise nothing we have more than enough of: the money is for better things
        else { const q = list.find((x) => (x.g > 0 || P.army > 6000) && pay(x));
          if (!q) { const f = list.find((x) => x.g > 0 && P.army >= (m.unitCost(p.index, x.u).treasury || 0)); if (f) for (const k of ['minerals', 'oil']) this.short[k] = Math.max(this.short[k] || 0, (m.unitCost(p.index, f.u)[k] || 0)); continue; }
          pick = q.u; }
      }
      const cost = m.unitCost(p.index, pick);
      if (P.army < (cost.treasury || 0) || (S.minerals || 0) - (cost.minerals || 0) < keepM) continue;
      if (!m.queueUnit(b.id, pick).ok) continue;
      if (pick === 'drone') this.droneT = m.time + (L.rank === 2 ? 70 : 100);
      P.army -= cost.treasury || 0;
      const v = price(UNITS[pick].cost);
      have[pick] = (have[pick] || 0) + v; all += v;
      b.rally = this.war.staging(UNITS[pick].domain);
    }
  }

  _research() {
    const m = this.m, p = this.p, L = this.L;
    if (m.time < 360 * L.pace || p.stocks.treasury - this.fund < (L.rank === 2 ? 3200 : 5200) || p.stocks.minerals < 600) return;
    const first = this.L.rank === 2 ? ['munitions', 'armor', 'medicine', 'guidance', 'repair'] : null;
    for (const b of this.sites) {
      if (!b.constructed || !b.def.research || b.queue.length) continue;
      const list = first ? first.filter((r) => b.def.research.includes(r)) : [this.rng.pick(b.def.research)];
      list.sort((a, c) => (p.upgrades[a] || 0) - (p.upgrades[c] || 0));
      for (const rid of list) if (m.queueResearch(b.id, rid).ok) return;
    }
  }

  // --------------------------------------------------------------- scouting
  _scout() {
    const m = this.m, p = this.p, L = this.L, [n, gap] = L.scouts;
    if (m.time < this.nextScout) return;
    this.nextScout = m.time + gap;
    const free = this.units.filter((e) => ['drone', 'aewc'].includes(e.defId) && (!e.order || e.landed) && !this.war.busy(e) && e.fuel > e.maxFuel * 0.4).slice(0, n);
    for (const d of free) {
      const mine = this.known.filter((k) => k.owner === this.foe.index);
      // look again at what we know, or where we have not been yet
      const at = mine.length && this.rng.chance(0.4) ? this.rng.pick(mine) : this.foe.home;
      const h = m.world.half() - 12, c = (v) => Math.max(-h, Math.min(h, v));
      let to = null;
      for (let i = 0; i < (L.rank ? 6 : 1); i++) {
        const a = this.rng.next() * Math.PI * 2, r = 20 + this.rng.next() * (L.rank ? 130 : 60);
        to = { x: c(at.x + Math.cos(a) * r), z: c(at.z + Math.sin(a) * r) };
        if (this.war.danger(to, 60, true) < 1500) break; // out of reach of the missiles we know of
      }
      m.orderMove([d.id], to.x, to.z);
    }
  }

  // Gas fields, rigs, and (hard) a mine line off the home coast.
  _atSea() {
    const m = this.m, p = this.p, L = this.L, time = m.time;
    if (m.gasFields.length && time > this.nextGasScout && (p.gasFound?.size || 0) < 2) {
      this.nextGasScout = time + 60;
      const s = this.units.find((e) => !e.order && !this.war.busy(e) && ['drone_boat', 'drone', 'corvette', 'aewc'].includes(e.defId));
      if (s) for (let t = 0; t < 30; t++) {
        const a = this.rng.next() * Math.PI * 2, r = 70 + this.rng.next() * 190, x = p.home.x + Math.cos(a) * r, z = p.home.z + Math.sin(a) * r;
        if (m.world.inBounds(x, z) && m.world.isSea(x, z)) { m.orderMove([s.id], x, z); break; }
      }
    }
    if (p.gasFound?.size) {
      const ship = this.units.find((e) => e.def.seaBuilder && !e.order), cost = BUILDINGS.gas_rig.cost;
      if (ship && m.canAfford(p, cost) && p.stocks.treasury - this.fund > (cost.treasury || 0) + 350) for (const id of p.gasFound) {
        const f = m.gasFields.find((g) => g.id === id);
        if (f && !m.rigOn(f) && m.orderBuild(ship.id, 'gas_rig', f.x, f.z).ok) break;
      }
    }
    if (L.rank === 2 && time > this.nextMines && p.stocks.treasury - this.fund > 3500) {
      this.nextMines = time + 300;
      const cv = this.units.find((e) => e.defId === 'corvette' && !this.war.busy(e)), H = this.foe.home;
      const c = cv && m.world.coastNear(p.home.x + (H.x - p.home.x) * 0.25, p.home.z + (H.z - p.home.z) * 0.25);
      if (c) {
        const dx = H.x - p.home.x, dz = H.z - p.home.z, d = Math.hypot(dx, dz) || 1, ox = c.x + (dx / d) * 16, oz = c.z + (dz / d) * 16;
        m.useAbility(cv.id, 'mines', [-1, 0, 1].map((k) => ({ x: ox - (dz / d) * k * 30, z: oz + (dx / d) * k * 30 })));
      }
    }
  }

  // ---------------------------------------------------------------- defence
  // Tutorial: only answer threats near home.
  _guardHome() {
    const m = this.m, H = this.p.home, near = [...this.p.detected].map((id) => m.get(id)).filter((e) => e && m.foes(e.owner, this.index) && dist(e, H) < 90);
    for (const u of this.army) if (!u.order) { const t = near.find((th) => m.canHit(u, th)); if (t) m.orderAttack([u.id], t.id); }
  }

  // Every attacker near one of our buildings gets an answer of the right size.
  _defend() {
    const m = this.m, p = this.p, L = this.L, H = p.home;
    const list = [];
    for (const id of p.detected) {
      const e = m.get(id);
      if (!e || e.kind !== 'unit' || !m.foes(e.owner, p.index)) continue;
      const by = L.rank ? this._nearest(this.sites, e, e.domain === 'air' ? 60 : 80) : dist(e, H) < 110 ? H : null;
      if (by) list.push({ e, by, d: dist(e, m.get(p.capitolId) || H), v: valueOf(e) * (UNITS[e.defId].weapon ? 1 : 0.4) });
    }
    this.threat = list.reduce((s, t) => s + t.v, 0);
    if (!list.length) return;
    const a = list.reduce((s, t) => [s[0] + t.e.x * t.v, s[1] + t.e.z * t.v, s[2] + t.v], [0, 0, 1e-6]);
    this.angle = Math.atan2(a[1] / a[2] - H.z, a[0] / a[2] - H.x);
    if (!L.rank) {
      for (const u of this.army) {
        if (u.order?.type === 'attack' || dist(u, H) > 150) continue;
        const t = list.find((q) => m.canHit(u, q.e));
        if (t) m.orderAttack([u.id], t.e.id);
      }
      return;
    }
    // closest to the capitol first; units that are already on it count
    list.sort((x, y) => x.d - y.d || y.v - x.v);
    const grave = this.threat > this.power * 0.45 || list[0].d < 55; // the heart of the country is in danger
    const pool = this.army.filter((u) => !this.hurt.has(u.id) && !u.fled && u.hp > u.maxHp * 0.25 && (!this.war.busy(u) || (grave && this.war.canSpare(u))));
    const on = new Map();
    for (const u of pool) if (u.order?.type === 'attack' && u.order.targetId) on.set(u.order.targetId, (on.get(u.order.targetId) || 0) + valueOf(u));
    const used = new Set();
    for (const t of list) {
      let need = t.v * (L.rank === 2 ? 1.8 : 1.3) - (on.get(t.e.id) || 0);
      if (need <= 0) continue;
      const near = pool.filter((u) => !used.has(u.id) && u.order?.type !== 'attack' && m.canHit(u, t.e) && dist(u, t.e) < (u.domain === 'air' ? 420 : 210)).sort((x, y) => dist(x, t.e) / (x.def.speed || 5) - dist(y, t.e) / (y.def.speed || 5));
      const send = [];
      for (const u of near) { if (need <= 0) break; send.push(u.id); used.add(u.id); this.war.release(u); need -= valueOf(u); }
      if (send.length) m.orderAttack(send, t.e.id);
    }
  }

  jitter(pt, r) { return { x: pt.x + (this.rng.next() - 0.5) * r, z: pt.z + (this.rng.next() - 0.5) * r }; }

  // Hacking the enemy's grid (hard), and paratroopers behind the lines.
  _tricks() {
    const m = this.m, p = this.p;
    if (this.L.rank < 2 || p.stocks.treasury - this.fund < 3500) return;
    for (const u of this.by.university || []) {
      const ab = m.abilityFor(u, 'hack');
      if (!ab || ab.cd > 0 || !u.constructed) continue;
      if (m.useAbility(u.id, 'hack').ok && p.hack) m.hackAnswer(p.index, this.rng.chance(0.6) ? p.hack.answer : p.hack.options.find((v) => v !== p.hack.answer));
      break;
    }
    const lifter = (this.by.airlifter || []).find((e) => (!e.order || e.landed) && e.fuel > e.maxFuel * 0.6);
    const drop = lifter && this.known.filter((k) => k.defId !== 'capitol' && dist(k, lifter) < 700 && this.war.danger(k, 80, true) < 2000).sort((a, b) => this.war.danger(a, 60) - this.war.danger(b, 60))[0];
    if (drop) m.useAbility(lifter.id, 'airdrop', this.jitter(drop, 20));
  }

  // For tests: what it is up to, in one line.
  brief() { return `[${this.reeling ? 'REELING ' : ''}inc${Math.round(this.income || 0)} ${Object.values(this.purse).map(Math.round).join('/')} L${this.war.byLand ? 1 : 0} ops:${this.war.ops.map((o) => `${o.kind}/${o.phase}${o.ids.length}`).join(',')} done:${JSON.stringify(this.war.tally)}]`; }
}

// What goes up again first after an attack.
const REBUILD = ['capitol', 'power_plant', 'factory', 'sam_site', 'farm_water', 'oil_derrick', 'mine', 'airbase', 'shipyard', 'abm_site', 'missile_base', 'radar', 'army_base', 'enrichment', 'uranium_mine', 'university', 'hospital', 'stadium', 'transit_hub'];
const MAIN = new Set(['capitol', 'power_plant', 'factory', 'sam_site', 'farm_water', 'airbase', 'shipyard', 'radar', 'abm_site']);

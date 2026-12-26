// How a computer nation makes war (see ai.js). It runs several operations side
// by side, each with its own units, target and way there:
//
//   land     gathers, advances in stages so nobody arrives alone, then takes
//            the enemy's base apart; on hard with a second group from the side
//   air      fighters, helicopters and bombers against the best target that is
//            weakly covered
//   raid     drones against what feeds the enemy: power, oil, farms, mines
//   sea      the fleet against ships, the coast and whatever its missiles reach
//   landing  troops cross the sea on landing ships and carry on as `land`
//
// It remembers how each kind went and does more of what worked. Missiles, the
// nuclear weapons and the super weapon follow at the end.

import { UNITS } from '../data/units.js';
import { BUILDINGS } from '../data/buildings.js';
import { price, valueOf, dist } from './ai.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const WORTH = {
  capitol: 10, missile_base: 8, enrichment: 8, factory: 7, airbase: 6.5, shipyard: 6, power_plant: 5.5, abm_site: 5, army_base: 4.5, sam_site: 4, gas_rig: 4,
  oil_derrick: 3.6, farm_water: 3.6, mine: 3.4, uranium_mine: 4, complex: 3, radar: 3.4, university: 2.4, hospital: 2.4, transit_hub: 2, stadium: 2, house: 1.4, camo_tower: 3,
};
const FEEDS = { power_plant: 6, oil_derrick: 5, farm_water: 5, mine: 4.5, gas_rig: 5, uranium_mine: 4.5, enrichment: 6, radar: 3 }; // what a raid is after
const FLEET = new Set(['destroyer', 'corvette', 'submarine', 'drone_boat', 'carrier', 'ssbn']);
const WINGS = new Set(['fighter', 'helicopter', 'stealth_bomber', 'drone']);
const AIRGUNS = new Set(['aa_gun', 'sam_launcher']);
const NUKES = new Set(['nuclear', 'abomb', 'hbomb']);

export class War {
  constructor(ai) {
    this.ai = ai;
    this.ops = [];
    this.next = ai.L.firstWave * 1.4;
    this.waves = 0;
    this.skill = {}; // how well each kind of operation went so far
    this.tally = {};
    this.id = 0;
    this.byLand = true; // can our troops walk to the enemy?
    this.reachT = -1;
    this.volleyT = 0;
    this.where = {};
  }

  state() { return { ops: this.ops.map((o) => ({ ...o })), next: this.next, waves: this.waves, skill: this.skill, id: this.id, byLand: this.byLand, volleyT: this.volleyT }; }
  load(s) { if (s) for (const k of ['ops', 'next', 'waves', 'skill', 'id', 'byLand', 'volleyT']) if (s[k] !== undefined) this[k] = s[k]; }

  // ------------------------------------------------------------- who is where
  opOf(e) { return this.ops.find((o) => o.ids.includes(e.id) || o.ships?.includes(e.id)); }
  busy(e) { return !!this.opOf(e); }
  // May the defence take this unit? Not when it is about to strike.
  canSpare(e) {
    const o = this.opOf(e), H = this.ai.p.home;
    return !o || o.phase === 'gather' || e.domain === 'air' || dist(e, H) < dist(e, o.to) * 0.8;
  }
  release(e) { for (const o of this.ops) o.ids = o.ids.filter((id) => id !== e.id); }
  free(test) { const { ai } = this; return ai.units.filter((e) => test(e) && !e.carrier && !e.drop && !e.fled && !e.kamikaze && !ai.hurt.has(e.id) && !this.busy(e) && e.order?.type !== 'attack' && e.order?.type !== 'hbomb' && !e.order?.dash); }

  // Where new units gather: in front of the base, in home waters.
  staging(domain) {
    const { ai } = this, w = this.where[domain], now = ai.m.time;
    if (w && now < w.t) return w;
    const H = ai.p.home, F = ai.foe.home, d = dist(H, F) || 1, W = ai.m.world, ux = (F.x - H.x) / d, uz = (F.z - H.z) / d;
    let at = H;
    if (domain === 'sea') at = W.coastNear(H.x + ux * 60, H.z + uz * 60) || W.coastNear(H.x, H.z) || H;
    else if (domain === 'ground') at = W.nearestPassable(H.x + ux * 38, H.z + uz * 38, 'ground') || H;
    return (this.where[domain] = { x: at.x, z: at.z, t: now + 40 });
  }

  _mid(list) { let x = 0, z = 0; for (const e of list) { x += e.x; z += e.z; } return { x: x / list.length, z: z / list.length }; }
  _force(list) { return list.reduce((s, e) => s + valueOf(e) * (0.3 + 0.7 * e.hp / e.maxHp), 0); }

  // The enemy's strength around a point: units seen lately and armed buildings.
  danger(at, r, air = false) {
    const { ai } = this, now = ai.m.time;
    let v = 0;
    for (const s of ai.seen.values()) if (now - s.t < 25 && UNITS[s.d].weapon && Math.hypot(s.x - at.x, s.z - at.z) < r && (!air || ['aa_gun', 'sam_launcher', 'fighter', 'destroyer', 'corvette', 'carrier'].includes(s.d))) v += price(UNITS[s.d].cost);
    if (air) for (const k of ai.known) if (k.defId === 'sam_site' && Math.hypot(k.x - at.x, k.z - at.z) < 85) v += 2200;
    return v;
  }

  // ------------------------------------------------------------------ update
  update(dt) {
    const { ai } = this, now = ai.m.time;
    if (now > this.reachT) {
      this.reachT = now + 45;
      const H = ai.p.home, F = ai.foe.home;
      this.byLand = !!ai.m.world.findPath(H, F, 'ground');
    }
    this._mend();
    for (const o of [...this.ops]) this._step(o, dt);
    this._launch();
    this._rest();
    if (ai.known.length) { this._strikes(); this._nuke(); }
    this._super();
  }

  _end(o, why) {
    this.ops = this.ops.filter((q) => q !== o);
    const left = o.ids.map((id) => this.ai.m.get(id)).filter(Boolean), lost = Math.max(0, o.v0 - left.reduce((s, e) => s + valueOf(e), 0));
    const k = clamp((o.gain + 300) / (lost + 900), 0.15, 2.2);
    this.skill[o.as] = (this.skill[o.as] ?? 1) * 0.65 + k * 0.35;
    const t = (this.tally[o.as] ||= [0, 0, 0]);
    t[0]++; t[1] += Math.round(o.gain / 100); t[2] += Math.round(lost / 100);
    o.over = why;
  }

  // -------------------------------------------------------------- launching
  _launch() {
    const { ai } = this, { L } = ai, now = ai.m.time;
    // together is better: when one operation strikes, the air force joins in
    const joint = L.rank === 2 && ai.heat > 0.5 && this.ops.some((o) => o.phase === 'fight' && now - o.t < 12) && !this.ops.some((o) => o.as === 'air' || o.as === 'raid');
    const back = L.rank === 2 && ai.heat > 0.3 && ai.reeling && !this.riposte; // hit hard: strike back at once
    if (!ai.reeling) this.riposte = false;
    const calm = 1 - ai.heat;
    if ((now < this.next && !joint && !back) || this.ops.length >= 1 + Math.round((L.ops - 1) * (1 - calm))) return;
    const late = now > this.next + L.waveGap * 1.6;
    const list = Object.entries(L.kinds).map(([k, w]) => {
      const same = this.ops.filter((o) => o.as === k).length;
      return { k, v: w * (this.skill[k] ?? 1) * (0.55 + ai.rng.next() * 0.9) * (same ? 0.2 : 1) * (joint && k !== 'air' && k !== 'raid' ? 0 : 1) * (back && (k === 'air' || k === 'raid') ? 2.5 : 1) };
    }).filter((q) => q.v > 0).sort((a, b) => b.v - a.v);
    for (const { k } of list) {
      const o = this[`_${k}Op`](late || back);
      if (!o) continue;
      this.waves++;
      if (back) this.riposte = true;
      if (!joint) this.next = now + L.waveGap * (ai.foePower * 1.5 < ai.power ? 0.6 + calm * 0.6 : 1) * (1 + calm * 1.2);
      return;
    }
    if (now > this.next + 12) this.next = Math.max(this.next, now - L.waveGap * 1.7); // try again soon
  }

  _new(as, units, to, o = {}) {
    const op = { id: ++this.id, as, kind: as, ids: units.map((e) => e.id), to: { x: to.x, z: to.z, id: to.id ?? null }, phase: 'go', t: this.ai.m.time, t0: this.ai.m.time, v0: units.reduce((s, e) => s + valueOf(e), 0), n0: units.length, gain: 0, hits: 0, ...o };
    this.ops.push(op);
    return op;
  }

  // The most it sends out at once: a small part of the army at first, all of it
  // when its temper is up.
  _most() { const { ai } = this, h = ai.heat; return h > 0.92 ? Infinity : ai.L.waveValue * (0.8 + h * 3) + ai.power * h * 0.7; }
  _few(pool) {
    let v = 0;
    const most = this._most();
    return most === Infinity ? pool : pool.filter((e, i) => (i < 3 || v < most) && ((v += valueOf(e)), true));
  }

  // How much an attack should weigh: more than what waits there, but never so
  // much that it never comes.
  _enough(v, n, late) {
    const { ai } = this, { L } = ai;
    if (v >= this._most() * 0.9) return true; // all it dares to send by now
    const need = L.rank ? clamp(ai.foePower * (0.45 + L.rank * 0.15), L.waveValue * (1 + Math.min(this.waves, 8) * 0.12), 26000) : L.waveValue + Math.min(this.waves, 5) * 1800;
    return v >= need || (late && n >= (L.rank === 2 ? 5 : 6));
  }

  // The best target of a kind of operation: worth, distance and danger.
  _goal(from, worth, { air = false, coast = false, near = 0 } = {}) {
    const { ai } = this, m = ai.m;
    let best = null, top = 0;
    for (const k of ai.known) {
      if (coast && !m.world.nearestPassable(k.x, k.z, 'sea', 50)) continue;
      const d = dist(k, from);
      if (near && d > near) continue;
      const e = m.get(k.id), w = worth[k.defId] ?? 1;
      let v = w * (k.owner === ai.foe.index ? 1.3 : 1) / (1 + d / 420);
      if (ai.L.rank) v *= (1.4 - 0.6 * (e.hp / e.maxHp)) / (1 + this.danger(k, 70, air) / (air ? 3500 : 9000));
      if (v > top) { top = v; best = k; }
    }
    return best;
  }

  _landOp(late) {
    const { ai } = this, { L } = ai, m = ai.m;
    if (!this.byLand) return null;
    const H = ai.p.home;
    let pool = this.free((e) => e.weapon && e.domain === 'ground' && dist(e, H) < 190);
    // some anti-aircraft guns stay, and part of the army on the higher levels
    const guns = pool.filter((e) => AIRGUNS.has(e.defId)).slice(0, 1 + L.rank);
    pool = pool.filter((e) => !guns.includes(e));
    if (L.rank && ai.foePower > ai.power * 0.7 && !late) pool = pool.sort((a, b) => valueOf(b) - valueOf(a)).slice(0, Math.ceil(pool.length * 0.85));
    pool = this._few(pool);
    if (!this._enough(pool.reduce((s, e) => s + valueOf(e), 0), pool.length, late)) return null;
    const cap = ai.known.filter((k) => k.defId === 'capitol' && k.owner === ai.foe.index).sort((a, b) => this.danger(a, 80) - this.danger(b, 80))[0];
    const to = (ai.heat < 0.35 ? this._goal(H, FEEDS) : this.waves % 3 === 2 && L.rank ? this._goal(H, WORTH) : cap) || cap || (L.rank ? this._goal(H, WORTH) : null) || ai.foe.home;
    // a second group comes from the side
    if (L.rank === 2 && pool.length >= 9 && ai.rng.chance(0.65) && this.ops.length + 1 < L.ops) {
      const S = this.staging('ground'), d = dist(S, to) || 1, side = ai.rng.chance(0.5) ? 1 : -1, off = Math.min(150, d * 0.45);
      const via = m.world.nearestPassable(to.x + (S.x - to.x) / d * 60 - ((S.z - to.z) / d) * off * side, to.z + (S.z - to.z) / d * 60 + ((S.x - to.x) / d) * off * side, 'ground', 30);
      const fast = pool.filter((e) => ['tank', 'apc'].includes(e.defId)).slice(0, Math.floor(pool.length * 0.35));
      if (via && fast.length >= 3 && m.world.findPath(S, via, 'ground')) { pool = pool.filter((e) => !fast.includes(e)); this._gather(this._new('land', fast, to, { via: { x: via.x, z: via.z } })); }
    }
    const medics = L.rank ? this.free((e) => e.defId === 'repair_medic').slice(0, 1 + Math.floor(pool.length / 8)) : [];
    return this._gather(this._new('land', [...pool, ...medics], to));
  }

  _gather(o) {
    const S = this.staging('ground');
    o.phase = 'gather'; o.at = { x: S.x, z: S.z };
    this.ai.m.orderMove(o.ids, S.x, S.z);
    return o;
  }

  _airOp(late) {
    const { ai } = this, { L } = ai;
    const pool = this.free((e) => WINGS.has(e.defId) && e.fuel > e.maxFuel * 0.55 && e.hp > e.maxHp * 0.5 && (e.defId !== 'drone' || !L.rank));
    if (pool.length < (L.rank === 2 ? 3 : 4) - (late ? 1 : 0)) return null;
    const to = this._goal(ai.p.home, WORTH, { air: true });
    if (!to) return null;
    // a few fighters stay to guard the sky at home
    const guard = L.rank && ai.foeMix.air > 0.2 ? pool.filter((e) => e.defId === 'fighter').slice(0, Math.floor(pool.length / 4)) : [];
    return this._new('air', this._few(pool.filter((e) => !guard.includes(e))), to);
  }

  _raidOp() {
    const { ai } = this;
    const pool = this.free((e) => (e.defId === 'drone' || e.defId === 'helicopter') && e.fuel > e.maxFuel * 0.55);
    if (pool.length < 3 + (ai.L.rank === 2 ? 0 : 1)) return null;
    const to = this._goal(ai.p.home, FEEDS, { air: true });
    if (!to || ((this.skill.raid ?? 1) < 0.6 && this.danger(to, 70, true) > 1500)) return null;
    return this._new('raid', this._few(pool), to);
  }

  _seaOp(late) {
    const { ai } = this, { L } = ai, m = ai.m;
    if (!m.world.hasSea) return null;
    let pool = this.free((e) => FLEET.has(e.defId));
    if (pool.length > 5 && L.rank) pool = pool.slice(0, Math.ceil(pool.length * 0.85)); // a guard for the home coast
    if (pool.length < (L.rank === 2 ? 3 : 4) - (late ? 1 : 0)) return null;
    pool = this._few(pool);
    const ship = L.rank && this._nearestSeen(this._mid(pool), ['sea', 'sub'], 380);
    const goal = ship || this._goal(ai.p.home, WORTH, { coast: true }) || ai.foe.home;
    const at = this._offshore(goal, this._mid(pool));
    return at && this._new('sea', pool, goal, { at });
  }

  // Water near a target, on the side we come from.
  _offshore(t, from) {
    const W = this.ai.m.world, d = dist(t, from) || 1;
    const c = W.nearestPassable(t.x + (from.x - t.x) / d * 24, t.z + (from.z - t.z) / d * 24, 'sea', 90) || W.coastNear(t.x, t.z);
    return c && { x: c.x, z: c.z };
  }

  _nearestSeen(at, kinds, r) {
    const { ai } = this;
    let best = null, bd = r;
    for (const [id, s] of ai.seen) {
      if (ai.m.time - s.t > 30 || !kinds.includes(UNITS[s.d].domain === 'sea' ? 'sea' : UNITS[s.d].domain)) continue;
      const d = Math.hypot(s.x - at.x, s.z - at.z);
      if (d < bd) { bd = d; best = { id, x: s.x, z: s.z }; }
    }
    return best;
  }

  _landingOp(late) {
    const { ai } = this, { L } = ai, m = ai.m;
    if (!m.world.hasSea || (this.byLand && (L.rank < 2 || ai.m.time < 500))) return null;
    const H = ai.p.home;
    let troops = this.free((e) => e.weapon && e.domain === 'ground' && dist(e, H) < 220);
    const guns = troops.filter((e) => AIRGUNS.has(e.defId)).slice(0, 1 + L.rank);
    troops = this._few(troops.filter((e) => !guns.includes(e)).sort((a, b) => valueOf(b) - valueOf(a)));
    const ships = this.free((e) => e.defId === 'landing_ship' && e.cargo && !e.cargo.length);
    ai.needs.landing_ship = this.byLand ? 1 : Math.min(L.rank * 3, Math.max(1, Math.ceil(troops.length / 5)));
    if (!ships.length || troops.length < 5) return null;
    if (ships.length < Math.min(ai.needs.landing_ship, 1 + L.rank) && !late) return null;
    if (ai.m.time < (this.beachT || 0)) return null;
    const goals = [this._goal(H, WORTH), ...ai.known.filter((k) => k.defId === 'capitol'), ai.foe.home].filter(Boolean);
    let to = null, beach = null;
    for (const g of goals) if ((beach = this._beach(g))) { to = g; break; }
    if (!beach) { this.beachT = ai.m.time + 60; return null; }
    const aboard = troops.slice(0, ships.reduce((s, e) => s + (e.cargoCap || 5), 0));
    const o = this._new('landing', aboard, to, { ships: ships.map((e) => e.id), beach, phase: 'load' });
    // each ship comes to the shore nearest to its troops
    let i = 0;
    for (const s of ships) {
      const mine = aboard.slice(i, i += s.cargoCap || 5);
      if (!mine.length) break;
      const c = m.world.coastNear(this._mid(mine).x, this._mid(mine).z);
      if (c && dist(c, s) > 25) m.orderMove([s.id], c.x, c.z);
      m.boardTransport(mine.map((e) => e.id), s.id);
    }
    return o;
  }

  // A stretch of coast near the target that is lightly guarded and from where
  // troops can walk on.
  _beach(to) {
    const { ai } = this, W = ai.m.world, list = [];
    for (let i = 0; i < 36; i++) {
      const a = ai.rng.next() * Math.PI * 2, r = 30 + ai.rng.next() * 170, x = to.x + Math.cos(a) * r, z = to.z + Math.sin(a) * r;
      if (!W.inBounds(x, z) || !W.isLand(x, z)) continue;
      const c = W.nearestPassable(x, z, 'sea', 22);
      if (!c) continue;
      const guard = this.danger({ x, z }, 65) / 1500 + ai.known.filter((k) => Math.hypot(k.x - x, k.z - z) < 40).length * 0.4;
      list.push({ x, z, v: guard + r / 90 });
    }
    list.sort((a, b) => a.v - b.v);
    for (const q of list.slice(0, 6)) if (W.findPath(q, to, 'ground')) return { x: q.x, z: q.z };
    return null;
  }

  // ------------------------------------------------------------- step by step
  _step(o, dt) {
    const { ai } = this, m = ai.m, now = m.time;
    o.ids = o.ids.filter((id) => { const e = m.get(id); return e && !e.dead && e.owner === ai.index; });
    if (o.ships) o.ships = o.ships.filter((id) => m.get(id));
    const all = o.ids.map((id) => m.get(id)), us = all.filter((e) => !e.carrier && !e.fled);
    if (!all.length) { this._end(o, 'lost'); return; }
    if (us.length) {
      const c = o.c = this._mid(us);
      for (const f of ai.fallen) if (Math.hypot(f.x - c.x, f.z - c.z) < 110) o.gain += f.v;
    }
    if (o.kind === 'landing') this._stepLanding(o, all);
    else if (!us.length) return;
    else if (o.kind === 'land') this._stepLand(o, us);
    else if (o.kind === 'sea') this._stepSea(o, us);
    else this._stepAir(o, us);
    if (now - o.t0 > 900) this._end(o, 'old');
  }

  _phase(o, p) { o.phase = p; o.t = this.ai.m.time; o.sent = 0; }

  _stepLand(o, us) {
    const { ai } = this, { L } = ai, m = ai.m, now = m.time, near = (p, r) => us.filter((e) => dist(e, p) < r).length;
    if (o.phase === 'gather') {
      if (near(o.at, 34) >= us.length * 0.75 || now - o.t > 32) { o.legs = this._legs(this._mid(us), o); this._phase(o, 'go'); }
      return;
    }
    if (o.phase === 'back') {
      if (near(this.staging('ground'), 60) >= us.length * 0.6 || now - o.t > 60) this._end(o, 'back');
      return;
    }
    if (this._shouldLeave(o, us)) { const S = this.staging('ground'); m.orderMove(o.ids, S.x, S.z); this._phase(o, 'back'); return; }
    if (o.phase === 'go') {
      const leg = o.legs[0];
      if (!leg) { this._phase(o, 'fight'); return; }
      const idle = us.filter((e) => !e.order && dist(e, leg) > 26);
      if (!o.sent) { m.orderAttackMove(o.ids, leg.x, leg.z); o.sent = now; o.eta = now + dist(o.c, leg) / 4.2 + 14; } else if (idle.length) m.orderAttackMove(idle.map((e) => e.id), leg.x, leg.z);
      // wait for the slower ones (easy just walks on)
      if (near(leg, 34) >= us.length * (L.rank ? 0.6 : 0.3) || now > o.eta) { o.legs.shift(); o.sent = 0; }
      return;
    }
    // ---- in the enemy's base
    const at = o.c, foes = this._around(at, 75);
    if (!foes.length) {
      const next = this._nextGoal(o, at);
      if (!next) { if (now - o.t > 45) this._end(o, 'done'); else if (!o.sent) { const a = ai.rng.next() * 6.28, q = m.world.nearestPassable(ai.foe.home.x + Math.cos(a) * 70, ai.foe.home.z + Math.sin(a) * 70, 'ground'); if (q) m.orderAttackMove(o.ids, q.x, q.z); o.sent = now; } return; }
      o.to = { x: next.x, z: next.z, id: next.id }; o.legs = this._legs(at, o);
      this._phase(o, 'go'); return;
    }
    const fresh = us.filter((e) => e.order?.type !== 'attack' || !m.get(e.order.targetId));
    if (!fresh.length) return;
    if (L.rank < 2) { const t = foes[0]; m.orderAttackMove(fresh.map((e) => e.id), t.x, t.z); return; }
    this._focus(fresh, foes);
  }

  // Everything hostile we can see around a point, the best to shoot at first.
  _around(at, r) {
    const { ai } = this, m = ai.m, out = [];
    const add = (e) => { const d = dist(e, at); if (d < r) out.push({ e, x: e.x, z: e.z, id: e.id, d }); };
    for (const id of ai.p.detected) { const e = m.get(id); if (e && e.kind === 'unit' && m.foes(e.owner, ai.index)) add(e); }
    for (const k of ai.known) { const e = m.get(k.id); if (e) add(e); }
    const v = (q) => (q.e.kind === 'unit' ? (q.e.weapon ? 7 : 3) : (q.e.weapon ? 6 : 0) + (WORTH[q.e.defId] ?? 1) * 0.8) * (1.5 - 0.8 * q.e.hp / q.e.maxHp) / (1 + q.d / 45);
    return out.sort((a, b) => v(b) - v(a));
  }

  // Everyone shoots at the best target they can hit, but not all at the same one.
  _focus(units, foes) {
    const m = this.ai.m, load = new Map();
    for (const u of units) {
      let best = null, top = 0;
      for (let i = 0; i < Math.min(foes.length, 14); i++) {
        const { e } = foes[i];
        if (e.dead || !m.canHit(u, e)) continue;
        const v = (14 - i) / (1 + dist(u, e) / 40) / (1 + (load.get(e.id) || 0) / (e.hp + 60));
        if (v > top) { top = v; best = e; }
      }
      if (best) { load.set(best.id, (load.get(best.id) || 0) + (u.weapon?.dmg || 30) * 4); m.orderAttack([u.id], best.id); }
      else if (!u.order) m.orderMove([u.id], this.ai.rng.range(-8, 8) + foes[0].x * 0.25 + u.x * 0.75, foes[0].z * 0.25 + u.z * 0.75);
    }
  }

  _nextGoal(o, at) {
    const { ai } = this;
    if (o.kind === 'land') {
      // only what we can walk to
      const W = ai.m.world, v = (k) => (WORTH[k.defId] ?? 1) / (1 + dist(k, at) / 120);
      return [...ai.known].sort((a, b) => v(b) - v(a)).slice(0, 6).find((k) => W.findPath(at, k, 'ground')) || null;
    }
    return this._goal(at, WORTH, { near: 300, coast: o.kind === 'sea', air: o.as === 'air' || o.as === 'raid' }) || this._goal(at, WORTH, { coast: o.kind === 'sea', air: o.as === 'air' || o.as === 'raid' });
  }

  // The way there in stages of about 85 m.
  _legs(from, o) {
    const W = this.ai.m.world, out = [];
    let at = from;
    for (const to of [o.via, o.to].filter(Boolean)) {
      const path = W.findPath(at, to, 'ground') || [to];
      let d = 0, q = at;
      for (const p of path) { d += dist(p, q); q = p; if (d > 85 && dist(p, to) > 45) { out.push({ x: p.x, z: p.z }); d = 0; } }
      // stop short of the target: the guns reach the rest
      if (to === o.via) out.push({ x: to.x, z: to.z }); else { const k = Math.min(1, 22 / (dist(q, at) || 1)); out.push({ x: to.x + (at.x - to.x) * k, z: to.z + (at.z - to.z) * k }); }
      at = to;
    }
    o.via = null;
    return out;
  }

  // Beaten? Then save what is left for the next attempt, unless we are about to win.
  _shouldLeave(o, us) {
    const { ai } = this, { L } = ai;
    if (!L.retreat || o.phase === 'gather') return false;
    const own = this._force(us), foe = this.danger(o.c, 80);
    if (own > foe * L.retreat || foe < 900) return false;
    const cap = ai.known.find((k) => k.defId === 'capitol' && dist(k, o.c) < 80), c = cap && ai.m.get(cap.id);
    return !(c && c.hp < c.maxHp * 0.35);
  }

  _stepAir(o, us) {
    const { ai } = this, { L } = ai, m = ai.m, now = m.time;
    const up = us.filter((e) => !e.landed && e.order?.type !== 'rtb');
    if (L.rank && (this._force(us) < o.v0 * 0.45 || now - o.t0 > 170 || o.hits > (o.as === 'raid' ? 3 : 5))) { m.recallAir(o.ids); this._end(o, 'home'); return; }
    if (!L.rank && now - o.t0 > 240) { this._end(o, 'done'); return; }
    let t = o.to.id && m.get(o.to.id);
    if (!t) {
      o.hits++;
      const next = this._nextGoal(o, o.c || ai.p.home);
      if (!next) { m.recallAir(o.ids); this._end(o, 'done'); return; }
      o.to = { x: next.x, z: next.z, id: next.id }; t = m.get(next.id);
    }
    // enemy aircraft around: the fighters see to them first
    const hot = L.rank && [...ai.p.detected].map((id) => m.get(id)).filter((e) => e && e.domain === 'air' && !e.landed && m.foes(e.owner, ai.index) && dist(e, o.c) < 90);
    for (const u of up) {
      if (u.order?.type === 'attack' && m.get(u.order.targetId)) continue;
      const foe = hot?.length && u.defId === 'fighter' ? ai._nearest(hot, u) : null;
      if (foe) m.orderAttack([u.id], foe.id); else if (m.canHit(u, t)) m.orderAttack([u.id], t.id); else m.orderAttackMove([u.id], t.x, t.z);
    }
    if (us.every((e) => e.landed) && us.every((e) => e.fuel > e.maxFuel * 0.9)) for (const u of us) m.orderAttack([u.id], t.id);
    if (o.c && dist(o.c, t) < 70 && o.phase !== 'fight') this._phase(o, 'fight');
  }

  _stepSea(o, us) {
    const { ai } = this, { L } = ai, m = ai.m, now = m.time;
    if (o.phase === 'back') { if (now - o.t > 70 || dist(o.c, this.staging('sea')) < 60) this._end(o, 'back'); return; }
    if (this._shouldLeave(o, us) || (o.phase === 'fight' && now - o.t > 220)) { const S = this.staging('sea'); m.orderMove(o.ids, S.x, S.z); this._phase(o, 'back'); return; }
    const foes = this._around(o.c, 105).filter((q) => q.e.kind === 'unit' || m.world.nearestPassable(q.x, q.z, 'sea', 60));
    const idle = us.filter((e) => !e.order || (e.order.type === 'attack' && !m.get(e.order.targetId)));
    if (o.phase === 'go') {
      if (!o.sent) { m.orderAttackMove(o.ids, o.at.x, o.at.z); o.sent = now; } else if (idle.length) m.orderAttackMove(idle.map((e) => e.id), o.at.x, o.at.z);
      if (us.filter((e) => dist(e, o.at) < 60).length >= us.length * 0.5 || (foes.length && now - o.sent > 8 && foes.some((q) => q.d < 60)) || now - o.t > dist(o.c, o.at) / 4 + 120) this._phase(o, 'fight');
      return;
    }
    if (foes.length) {
      const can = idle.filter((u) => foes.some((q) => m.canHit(u, q.e)));
      if (L.rank === 2 && can.length) this._focus(can, foes); else if (can.length) m.orderAttackMove(can.map((e) => e.id), foes[0].x, foes[0].z);
      // guns can't reach it, missiles can
      for (const u of idle.filter((q) => !can.includes(q))) { const t = foes.find((q) => q.e.kind === 'building') || foes[0], ab = m.strikeAbilities(u, t.e).find((a) => !a.nuke); if (ab) m.orderAttack([u.id], t.id, ab.id); }
      return;
    }
    if (idle.length < us.length * 0.6) return;
    const next = (L.rank && this._nearestSeen(o.c, ['sea'], 260)) || this._nextGoal(o, o.c), at = next && this._offshore(next, o.c);
    if (!at || ++o.hits > 6) { const S = this.staging('sea'); m.orderMove(o.ids, S.x, S.z); this._phase(o, 'back'); return; }
    o.to = { x: next.x, z: next.z, id: next.id }; o.at = at; this._phase(o, 'go');
  }

  _stepLanding(o, all) {
    const { ai } = this, m = ai.m, now = m.time, ships = (o.ships || []).map((id) => m.get(id)).filter(Boolean);
    const aboard = all.filter((e) => e.carrier);
    if (o.phase === 'load') {
      if (!ships.length) { this._end(o, 'no ships'); return; }
      const all2 = all.length && aboard.length >= all.length;
      if (!all2 && now - o.t < 75) return;
      if (aboard.length < 3) { for (const s of ships) if (s.cargo?.length) m.useAbility(s.id, 'unload', { x: ai.p.home.x, z: ai.p.home.z }); this._end(o, 'nobody'); return; }
      o.ids = aboard.map((e) => e.id);
      for (const s of ships) if (s.cargo.length) m.useAbility(s.id, 'unload', o.beach);
      // warships go ahead
      const escort = this.free((e) => ['destroyer', 'corvette'].includes(e.defId)).slice(0, 4), at = m.world.coastNear(o.beach.x, o.beach.z);
      if (escort.length && at) m.orderAttackMove(escort.map((e) => e.id), at.x, at.z);
      this._phase(o, 'sail');
      return;
    }
    // under way: a ship that lost its course gets it again
    for (const s of ships) if (s.cargo?.length && !s.order && !s.fled) m.useAbility(s.id, 'unload', o.beach);
    if (aboard.length && now - o.t < 400) return;
    for (const s of ships) if (!s.cargo?.length) { const S = this.staging('sea'); m.orderMove([s.id], S.x, S.z); }
    const ashore = all.filter((e) => !e.carrier);
    if (!ashore.length) { this._end(o, 'lost'); return; }
    o.ships = null; o.kind = 'land'; o.legs = this._legs(this._mid(ashore), o);
    this._phase(o, 'go');
  }

  // --------------------------------------------------- the wounded and the idle
  _mend() {
    const { ai } = this, { L } = ai, m = ai.m, now = m.time;
    for (const [id, until] of ai.hurt) { const e = m.get(id); if (!e || now > until || e.hp > e.maxHp * 0.82) ai.hurt.delete(id); }
    if (!L.rank) return;
    const low = L.rank === 2 ? 0.4 : 0.28;
    for (const e of ai.army) {
      if (e.hp > e.maxHp * low || ai.hurt.has(e.id) || e.fled || e.kamikaze || e.landed || valueOf(e) < 600 || e.order?.type === 'hbomb' || e.order?.dash) continue;
      const o = this.opOf(e);
      if (!o && now - (e.lastHit ?? -99) > 12) continue;
      if (ai.reeling && dist(e, ai.p.home) < 90) continue; // here we stand
      ai.hurt.set(e.id, now + 75);
      this.release(e);
      if (e.domain === 'air') { m.recallAir([e.id]); continue; }
      const help = ai._nearest(ai.units.filter((q) => q.def.heal?.domains === e.domain && !ai.hurt.has(q.id)), e, 260) || (e.domain === 'ground' && ai._nearest(ai.by.hospital || [], e, 260)) || this.staging(e.domain);
      m.orderMove([e.id], help.x + ai.rng.range(-6, 6), help.z + ai.rng.range(-6, 6));
    }
  }

  // Units without work: aircraft wait on the ground, ships guard the coast,
  // troops stand in front of the base.
  _rest() {
    const { ai } = this, { L } = ai, m = ai.m;
    if (!L.rank || m.time < (this.restT || 0)) return;
    this.restT = m.time + 4;
    const idle = this.free((e) => !e.order && !e.landed && !e.def.builder && !e.def.hauler);
    const air = idle.filter((e) => e.domain === 'air');
    const G = this.staging('ground'), S = m.world.hasSea && this.staging('sea');
    // one pair of fighters stays up over the capitol
    const up = L.rank === 2 && ai.foeMix.air > 0.1 ? air.filter((e) => e.defId === 'fighter' && e.fuel > e.maxFuel * 0.6).slice(0, 2) : [];
    for (const [i, e] of up.entries()) { const H = ai.p.home, a = m.time * 0.02 + i * Math.PI; m.orderPatrol([e.id], H.x + Math.cos(a) * 55, H.z + Math.sin(a) * 55); }
    const park = air.filter((e) => !up.includes(e));
    if (park.length && (ai.has('airbase') || ai.p.capitolId)) m.recallAir(park.map((e) => e.id));
    const walk = idle.filter((e) => e.domain === 'ground' && dist(e, G) > 95), sail = S && idle.filter((e) => e.domain === 'sea' && dist(e, S) > 90);
    if (walk.length) m.orderMove(walk.map((e) => e.id), G.x, G.z, 'amove');
    if (sail?.length) m.orderMove(sail.map((e) => e.id), S.x, S.z, 'amove');
  }

  // ---------------------------------------------------------------- missiles
  _ready(ids) {
    const { ai } = this, m = ai.m, out = [];
    for (const e of ai.mine) {
      if (e.salvoQ?.length || e.stun > m.time || e.carrier || (e.kind === 'building' && !e.constructed)) continue;
      for (const id of ids) {
        const ab = m.abilityFor(e, id);
        if (ab && !ab.locked && ab.cd <= 0 && !(ab.surfaced && e.dived) && m.canAfford(ai.p, ab.cost)) { out.push({ e, ab, id }); if (!NUKES.has(id)) break; }
      }
    }
    return out;
  }

  _strikes() {
    const { ai } = this, { L } = ai, m = ai.m, S = ai.p.stocks, now = m.time;
    const ids = L.strikes.filter((id) => !NUKES.has(id) && !(id === 'mirv' && now < 600 * L.pace));
    const heat = ai.heat;
    if (heat < 0.12) return; // no missiles in the first minutes
    let ready = this._ready(ids);
    if (!ready.length) return;
    const spare = () => Math.min(S.treasury - ai.fund, ai.purse.shells + (ai.reeling && L.rank === 2 ? ai.purse.army * 0.5 : 0));
    const fire = (q, t, n = 1) => {
      n = Math.max(1, Math.min(q.ab.salvo || 1, n, Math.floor(spare() / Math.max(1, q.ab.cost.treasury || 1))));
      const pts = Array.from({ length: n }, () => ai.jitter(t, 4));
      const r = m.useAbility(q.e.id, q.id, q.ab.salvo ? pts : pts[0]);
      if (r.ok) { const c = (q.ab.cost.treasury || 0) * n, x = Math.min(c, ai.purse.shells); ai.purse.shells -= x; ai.purse.army -= c - x; }
      return r.ok ? n : 0;
    };
    const reach = (q, k) => dist(q.e, k) < q.ab.range;
    if (L.rank < 2) {
      for (const q of ready) {
        if (spare() < (q.ab.cost.treasury || 0) || ai.rng.chance(0.96 - heat * 0.46)) continue;
        const t = ai.known.filter((k) => reach(q, k)).sort((a, b) => (WORTH[b.defId] ?? 1) - (WORTH[a.defId] ?? 1))[ai.rng.chance(0.7) ? 0 : 1];
        if (t) { fire(q, t, 1 + Math.round(heat * (L.rank ? 2 : 1))); return; }
      }
      return;
    }
    // hard: all launchers together, so that the defence can't stop them all;
    // the target is what this volley can bring down
    if (now - this.volleyT < 150 * (1 - heat)) return;
    ready = ready.slice(0, Math.ceil(ready.length * (0.25 + 0.75 * heat)));
    const fight = this.ops.some((o) => o.phase === 'fight'), big = ready.reduce((s, q) => s + q.ab.dmg * (q.ab.salvo || 1) * (q.ab.warheads ? 2.5 : 1), 0);
    if (!fight && !ai.reeling && now - this.volleyT < 40 && big < 2400) return;
    const abm = (k) => ai.known.filter((a) => a.defId === 'abm_site' && dist(a, k) < 130).length;
    const best = ai.known.map((k) => {
      const e = m.get(k.id), hit = ready.filter((q) => reach(q, k)), dmg = hit.reduce((s, q) => s + q.ab.dmg * (q.ab.salvo || 1) * (1 - (e.armor || 0)) * (q.id === 'hpm' ? 1 : 1 / (1 + abm(k) * 0.35)), 0);
      return { k, e, v: (WORTH[k.defId] ?? 1) * Math.min(1, dmg / Math.max(1, e.hp)) * (k.owner === ai.foe.index ? 1.2 : 1) };
    }).sort((a, b) => b.v - a.v);
    let left = best[0]?.e.hp * 1.25, i = 0, shots = 0;
    for (const q of ready.sort((a, b) => (b.ab.dmg / (price(b.ab.cost) || 1)) - (a.ab.dmg / (price(a.ab.cost) || 1)))) {
      while (left <= 0 && best[++i]) left = best[i].e.hp * 1.25;
      const t = best[i]; if (!t || i > 4) break;
      if (!reach(q, t.k) || spare() < (q.ab.cost.treasury || 0)) continue;
      const each = q.ab.dmg * (1 - (t.e.armor || 0)) * (q.ab.warheads ? 2.5 : 1), n = fire(q, t.k, Math.ceil(left / each));
      left -= each * n * (q.id === 'hpm' ? 1 : 1 / (1 + abm(t.k) * 0.35)); shots += n;
    }
    if (shots) this.volleyT = now;
    // launchers out of range drive up to the best target
    for (const e of this.free((q) => q.defId === 'missile_launcher' && !q.order)) {
      const ab = m.strikeAbilities(e)[0], t = best[0]?.k;
      if (ab && t && ab.cd <= 0 && spare() > (ab.cost.treasury || 0) && dist(e, t) > ab.range && dist(e, t) < ab.range + 220 && (this.byLand || dist(e, t) < ab.range + 60)) m.orderAttack([e.id], t.id, ab.id);
    }
  }

  // Money needed for a nuclear strike we could launch now, or 0.
  nukeReady() {
    const { ai } = this, m = ai.m;
    let least = 0;
    for (const e of ai.mine) for (const id of ai.L.strikes) {
      if (!NUKES.has(id)) continue;
      const ab = m.abilityFor(e, id);
      if (!ab || ab.locked || ab.cd > 0 || (e.kind === 'building' && !e.constructed) || (ab.cost.enriched || 0) > ai.p.stocks.enriched) continue;
      least = least ? Math.min(least, ab.cost.treasury) : ab.cost.treasury;
    }
    return least;
  }

  // The spot where most of what we know stands together.
  _cluster(R, ok = () => true) {
    const { ai } = this;
    let best = null, top = 0;
    for (const a of ai.known) {
      let v = 0;
      for (const b of ai.known) if (Math.hypot(a.x - b.x, a.z - b.z) < R) v += b.defId === 'capitol' ? 9000 : BUILDINGS[b.defId]?.cost?.treasury || 500;
      if (v > top && ok(a)) { top = v; best = a; }
    }
    return best && { ...best, v: top };
  }

  _nuke() {
    const { ai } = this, { L } = ai, m = ai.m, p = ai.p;
    if (m.time < L.nukeTime || ai.heat < L.nukeHeat || p.stability < (L.rank === 2 ? 34 : 50) || (L.rank < 2 && !ai.rng.chance(L.nuke * 0.2))) return;
    const ready = this._ready(L.strikes.filter((id) => NUKES.has(id)));
    if (!ready.length) return;
    // never where our own people are
    const safe = (k, r) => !ai.sites.some((e) => dist(e, k) < r) && (L.rank < 2 || ai.army.filter((e) => dist(e, k) < r && e.domain !== 'air').length < 4);
    for (const q of ready.sort((a, b) => b.ab.dmg - a.ab.dmg)) {
      const t = this._cluster(q.ab.splash * 1.1, (k) => dist(q.e, k) < q.ab.range && safe(k, q.ab.splash * 1.6) && (L.rank < 2
        || (q.id === 'nuclear' ? ai.known.filter((a) => a.defId === 'abm_site' && dist(a, k) < 130).length < 3 : ai.known.filter((a) => a.defId === 'sam_site' && dist(a, k) < 80).length < 3)));
      if (!t || t.v < (L.rank === 2 ? 7000 : 5000)) continue;
      if (m.useAbility(q.e.id, q.id, { x: t.x, z: t.z }).ok) { ai.purse.big = ai.fund = 0; this.release(q.e); return; }
    }
  }

  _super() {
    const { ai } = this, m = ai.m, i = ai.index;
    const live = m.supers.live.find((s) => s.by === i && s.def.aim === 'steer');
    if (live) { const t = ai.known.filter((k) => dist(k, { x: live.px, z: live.pz }) > 9).sort((a, b) => dist(a, { x: live.px, z: live.pz }) - dist(b, { x: live.px, z: live.pz }))[0]; if (t) m.superSteer(i, t.x, t.z); }
    if (!m.supers.ready(i) || !ai.known.length || ai.heat < ai.L.superHeat) return;
    const def = m.supers.def(i), t = this._cluster(Math.max(30, def.r * 0.75), (k) => m.supers.check(i, k.x, k.z).ok);
    if (t && t.v > 5000) m.superWeapon(i, t.x, t.z);
  }
}

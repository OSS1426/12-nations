// Clearing the area before a very big blast. As soon as a nuclear weapon or a
// super weapon is on its way, units and ships in danger leave by the quickest
// way out, as fast as they can, and go back to what they were doing once it
// is safe. An order from the player always comes first.

import { CELL, GRID, HALF } from './grid.js';

const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
export const SPRINT = { ground: 1.7, sea: 1.6, air: 1.5 }; // running for their lives
const BOMBER = 30; // seconds before a bomber arrives at which the attacker's own side starts to clear

export class Evac {
  constructor(match) {
    this.m = match;
    this.zones = []; // { x, z, r, air, until, all, by, told: Set, ways }
    this.t = 0;
  }

  // r: everything closer than this has to go. until: match time at which it is
  // safe to come back. all: every side is warned, not only the attacker's.
  // key: the weapon it belongs to, so a later warning replaces the first.
  // air: the same for aircraft, which the shock wave throws about from farther away.
  warn({ x, z, r, air = r, until, by, all = true, key = null }) {
    let zn = key != null ? this.zones.find((q) => q.key === key) : null;
    if (zn) { const moved = Math.hypot(zn.x - x, zn.z - z) > 2 || zn.r !== r; Object.assign(zn, { x, z, r, air, until, all: zn.all || all }); if (moved) zn.ways = {}; } else {
      zn = { x, z, r, air, until, all, by, key, told: new Set(), ways: {} };
      this.zones.push(zn);
    }
    this._clear(zn);
    return zn;
  }

  cancel(key) { this.zones = this.zones.filter((q) => q.key !== key); }

  update(dt) {
    this.t -= dt;
    if (this.t > 0) return;
    this.t = 0.4;
    const m = this.m;
    this._bombers();
    this.zones = this.zones.filter((q) => q.until > m.time);
    for (const zn of this.zones) this._clear(zn);
    for (const e of m.entities.values()) if (e.fled && !this._inDanger(e.fled.x, e.fled.z) && m.time > e.fled.until) this._back(e);
  }

  // A stealth bomber on its way with a nuclear bomb: its own side clears the target.
  _bombers() {
    const m = this.m;
    for (const e of m.entities.values()) {
      if (e.order?.type !== 'hbomb' || e.landed) continue;
      const o = e.order, eta = Math.hypot(o.x - e.x, o.z - e.z) / Math.max(1, e.speed);
      if (eta > BOMBER) continue;
      const splash = e.def.bombs.find((b) => b.id === (o.bomb || 'hbomb')).splash;
      this.warn({ x: o.x, z: o.z, r: clearOf(splash), air: splash * 2.9, until: m.time + eta + 14, by: e.owner, all: false, key: `n${e.id}` });
    }
  }

  _inDanger(x, z) { return this.zones.some((q) => Math.hypot(q.x - x, q.z - z) < q.r); }

  _clear(zn) {
    const m = this.m, count = new Map();
    for (const e of [...m.entities.values()]) {
      if (e.dead || e.carrier || e.drop || (!zn.all && !(e.owner === zn.by || m.allied(e.owner, zn.by)))) continue;
      const d = Math.hypot(e.x - zn.x, e.z - zn.z);
      if (d > (e.domain === 'air' && !e.landed ? zn.air : zn.r)) continue;
      // a base in the blast: whatever is parked there takes off
      if (e.def.airbase && !zn.told.has(e.id)) { zn.told.add(e.id); m.deployAir(e.owner, m.parkedAt(e).map((a) => a.id), { quiet: true, force: true }); }
      if (e.kind !== 'unit' || e.landed || e.kamikaze || e.order?.type === 'evac' || e.stun > m.time) continue;
      if (e.defy > m.time) continue; // the player told it to stay or go elsewhere
      if (e.order?.type === 'hbomb' || e.order?.dash) continue; // the bomber looks after itself
      if (this._send(zn, e, d)) count.set(e.owner, (count.get(e.owner) || 0) + 1);
    }
    for (const [owner, n] of count) m._notify(owner, n === 1 ? 'A unit is clearing the blast zone' : `${n} of our units are clearing the blast zone`, 'warn', 'evac', { x: zn.x, z: zn.z }, 6);
  }

  _send(zn, e, d) {
    const m = this.m;
    const path = e.domain === 'air' ? this._fly(zn, e, d) : this._way(zn, e);
    if (!path?.length) return false;
    if (!e.fled) e.fled = { order: keepable(e.order) ? e.order : null, jobs: e.jobs ? [...e.jobs] : null, x: e.x, z: e.z, until: zn.until };
    e.fled.until = Math.max(e.fled.until, zn.until + Math.random() * 1.5);
    const to = path[path.length - 1];
    e.order = { type: 'evac', x: to.x, z: to.z };
    e.path = path;
    e.chase = null; e.working = false; e.stuck = 0; e.blocked = 0; e.repath = 0;
    return true;
  }

  // Aircraft simply turn away from it.
  _fly(zn, e, d) {
    const a = d > 2 ? Math.atan2(e.z - zn.z, e.x - zn.x) : e.heading, r = Math.max(zn.r, zn.air) * 1.1 + 20;
    const lim = HALF - 8, c = (v) => Math.max(-lim, Math.min(lim, v));
    return [{ x: c(zn.x + Math.cos(a) * r), z: c(zn.z + Math.sin(a) * r) }];
  }

  // The quickest way out over land or sea, for every cell of the zone at once:
  // a flood that starts outside it and runs inwards.
  _field(zn, domain) {
    if (zn.ways[domain]) return zn.ways[domain];
    const W = this.m.world, pass = domain === 'sea' ? W.passSea : W.passGround;
    const R = Math.ceil(zn.r / CELL) + 3, c = W.cellOf(zn.x, zn.z), n = R * 2 + 1;
    const cost = new Float32Array(n * n).fill(Infinity), next = new Int32Array(n * n).fill(-1);
    const world = (q) => { const i = c.i - R + (q % n), j = c.j - R + Math.floor(q / n); return i < 0 || j < 0 || i >= GRID || j >= GRID ? -1 : j * GRID + i; };
    const buckets = [];
    const put = (q, v) => { cost[q] = v; (buckets[Math.floor(v)] ||= []).push(q); };
    for (let q = 0; q < n * n; q++) {
      const k = world(q);
      if (k < 0 || !pass[k]) continue;
      const di = (q % n) - R, dj = Math.floor(q / n) - R, d = Math.hypot(di, dj) * CELL;
      if (d >= zn.r && d < zn.r + CELL * 2.5) put(q, 0);
    }
    for (let b = 0; b < buckets.length; b++) for (let s = 0; buckets[b] && s < buckets[b].length; s++) {
      const q = buckets[b][s], i = q % n, j = Math.floor(q / n);
      if (Math.floor(cost[q]) < b) continue;
      for (const [di, dj] of DIRS) {
        const ni = i + di, nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= n || nj >= n) continue;
        const nq = nj * n + ni, k = world(nq);
        if (k < 0 || !pass[k]) continue;
        if (di && dj && (!pass[world(j * n + ni)] || !pass[world(nj * n + i)])) continue;
        const v = cost[q] + (di && dj ? 1.414 : 1) + (Math.hypot(ni - R, nj - R) * CELL < zn.r ? 0 : 1);
        if (v < cost[nq] - 1e-3) { next[nq] = q; put(nq, v); }
      }
    }
    return (zn.ways[domain] = { R, n, c, cost, next, world });
  }

  _way(zn, e) {
    const W = this.m.world, f = this._field(zn, e.domain), at = W.cellOf(e.x, e.z);
    let q = (at.j - f.c.j + f.R) * f.n + (at.i - f.c.i + f.R);
    if (!(f.cost[q] < Infinity)) {
      // it stands on a cell of its own (a pier, a cliff edge): the next one will do
      let best = Infinity, bq = -1;
      for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) { const p = q + dj * f.n + di; if (f.cost[p] < best) { best = f.cost[p]; bq = p; } }
      if (bq < 0) return this._corner(zn, e); // an island or a lake inside the zone
      q = bq;
    }
    const pts = [];
    for (let g = 0; q >= 0 && g < 400; g++) { const k = f.world(q); pts.push(W.cellCentre(k % GRID, Math.floor(k / GRID))); q = f.next[q]; }
    // keep the corners only, and end a little apart from the others
    const out = pts.filter((p, i) => i === pts.length - 1 || i === 0 || Math.abs((p.x - pts[i - 1].x) * (pts[i + 1].z - p.z) - (p.z - pts[i - 1].z) * (pts[i + 1].x - p.x)) > 0.1);
    const end = out[out.length - 1], a = Math.atan2(end.z - zn.z, end.x - zn.x) + (Math.random() - 0.5) * 0.5, s = 6 + Math.random() * 16;
    const spot = W.nearestPassable(end.x + Math.cos(a) * s, end.z + Math.sin(a) * s, e.domain, 3);
    if (spot) out.push(spot);
    if (out.length > 1) out.shift(); // the cell it already stands on
    return out;
  }

  // No way out: as far from the middle as it can get.
  _corner(zn, e) {
    const W = this.m.world;
    let best = null, bd = Math.hypot(e.x - zn.x, e.z - zn.z) + 4;
    for (let a = 0; a < 16; a++) for (const d of [15, 30, 50]) {
      const x = e.x + Math.cos(a * 0.3927) * d, z = e.z + Math.sin(a * 0.3927) * d;
      if (!W.inBounds(x, z) || !(e.domain === 'sea' ? W.isSea(x, z) : W.isLand(x, z))) continue;
      const v = Math.hypot(x - zn.x, z - zn.z);
      if (v > bd) { bd = v; best = { x, z }; }
    }
    return best && this.m.world.findPath(e, best, e.domain);
  }

  // Safe again: carry on with the old order, or go back to the old post.
  _back(e) {
    const m = this.m, f = e.fled;
    e.fled = null;
    if (e.order && e.order.type !== 'evac') return; // it has new orders
    e.order = null; e.path = null;
    if (f.jobs) e.jobs = f.jobs.filter((id) => m.get(id));
    const o = f.order;
    if (o && !(o.targetId && !m.get(o.targetId)) && !(o.buildingId && !m.get(o.buildingId)) && !(o.baseId && !m.get(o.baseId))) { e.order = o; e.repath = 0; return; }
    if (e.jobs?.length) { m._nextJob(e); return; }
    if (e.domain === 'air' || Math.hypot(e.x - f.x, e.z - f.z) < 8) return;
    const spot = m.world.nearestPassable(f.x, f.z, e.domain, 12);
    if (!spot) return;
    e.order = { type: 'amove', x: spot.x, z: spot.z };
    if (!m._routeTo(e, spot.x, spot.z)) e.order = null;
  }
}

// How far from a nuclear blast it is safe: beyond the fire, the wave and the radiation.
export const clearOf = (splash) => splash * 1.65 + 8;
const keepable = (o) => o && !['evac', 'kamikaze', 'hbomb'].includes(o.type);

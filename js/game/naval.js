// Ships: the sea chart (depth from the shore, connected waters, routes) and
// the helm that steers every ship round land and round other ships.
import { GRID, CELL, HALF } from './grid.js';

const TAU = Math.PI * 2;
const TURN = 0.95; // the fastest a ship turns, radians per second
const OFFS = [0, 0.18, -0.18, 0.38, -0.38, 0.62, -0.62, 0.9, -0.9, 1.25, -1.25, 1.65, -1.65, 2.2, -2.2, 2.9];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const angDiff = (a, b) => { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };

// Half the length and half the width of a ship, from its model.
export function hullOf(e) {
  if (e.hull) return e.hull;
  const box = e.model?.tpl?.box, s = e.model?.scale?.x || 1;
  const l = box ? Math.max(box.max.x, -box.min.x) * s : e.radius;
  const w = box ? Math.max(box.max.z, -box.min.z) * s : e.radius * 0.25;
  e.hull = { l: Math.max(l, 3), w: Math.max(w, 0.8) };
  return e.hull;
}

// The smallest distance between two hulls (below 0: they touch), each taken as
// a rounded bar along its heading. Also gives the direction from a to b.
export function hullGap(a, b) {
  const ha = hullOf(a), hb = hullOf(b);
  const la = ha.l - ha.w, lb = hb.l - hb.w;
  const ax = Math.cos(a.heading), az = Math.sin(a.heading), bx = Math.cos(b.heading), bz = Math.sin(b.heading);
  const rx = a.x - b.x, rz = a.z - b.z;
  // closest points of two segments centred on the ships
  const k = ax * bx + az * bz, c = ax * rx + az * rz, f = bx * rx + bz * rz;
  const den = 1 - k * k;
  let s = den > 1e-4 ? clamp((k * f - c) / den, -la, la) : clamp(-c, -la, la);
  let t = clamp(k * s + f, -lb, lb);
  s = clamp(k * t - c, -la, la);
  t = clamp(k * s + f, -lb, lb);
  const dx = b.x + bx * t - (a.x + ax * s), dz = b.z + bz * t - (a.z + az * s);
  const d = Math.hypot(dx, dz);
  return { gap: d - ha.w - hb.w, dx: d > 1e-4 ? dx / d : -az, dz: d > 1e-4 ? dz / d : ax };
}

// ------------------------------------------------------------------- chart
export class SeaChart {
  constructor(world) {
    this.world = world;
    this.refresh();
  }

  // Rebuild after the coast changed.
  refresh() {
    const pass = this.world.passSea, N = GRID * GRID;
    this.pass = pass;
    // exact distance from every cell to the nearest cell that is not open sea
    const INF = 1e9, f = new Float64Array(N);
    for (let k = 0; k < N; k++) f[k] = pass[k] ? INF : 0;
    const line = new Float64Array(GRID), out = new Float64Array(GRID), v = new Int32Array(GRID), z = new Float64Array(GRID + 1);
    const dt1 = () => {
      let k = 0;
      v[0] = 0; z[0] = -INF; z[1] = INF;
      for (let q = 1; q < GRID; q++) {
        let s;
        do { s = (line[q] + q * q - line[v[k]] - v[k] * v[k]) / (2 * q - 2 * v[k]); } while (s <= z[k] && --k >= 0);
        k++;
        v[k] = q; z[k] = s; z[k + 1] = INF;
      }
      k = 0;
      for (let q = 0; q < GRID; q++) { while (z[k + 1] < q) k++; out[q] = (q - v[k]) * (q - v[k]) + line[v[k]]; }
    };
    for (let i = 0; i < GRID; i++) { for (let j = 0; j < GRID; j++) line[j] = f[j * GRID + i]; dt1(); for (let j = 0; j < GRID; j++) f[j * GRID + i] = out[j]; }
    for (let j = 0; j < GRID; j++) { for (let i = 0; i < GRID; i++) line[i] = f[j * GRID + i]; dt1(); for (let i = 0; i < GRID; i++) f[j * GRID + i] = out[i]; }
    this.dist = new Float32Array(N);
    for (let k = 0; k < N; k++) this.dist[k] = pass[k] ? Math.sqrt(f[k]) * CELL - CELL / 2 : -CELL / 2;
    // waters that are connected to each other
    this.region = new Int16Array(N);
    this.regionSize = [0];
    const stack = [];
    for (let k0 = 0; k0 < N; k0++) {
      if (!pass[k0] || this.region[k0]) continue;
      const id = this.regionSize.length;
      let n = 0;
      this.region[k0] = id; stack.push(k0);
      while (stack.length) {
        const k = stack.pop(), i = k % GRID, j = (k / GRID) | 0;
        n++;
        if (i > 0 && pass[k - 1] && !this.region[k - 1]) { this.region[k - 1] = id; stack.push(k - 1); }
        if (i < GRID - 1 && pass[k + 1] && !this.region[k + 1]) { this.region[k + 1] = id; stack.push(k + 1); }
        if (j > 0 && pass[k - GRID] && !this.region[k - GRID]) { this.region[k - GRID] = id; stack.push(k - GRID); }
        if (j < GRID - 1 && pass[k + GRID] && !this.region[k + GRID]) { this.region[k + GRID] = id; stack.push(k + GRID); }
      }
      this.regionSize.push(n);
    }
    this.version = (this.version || 0) + 1;
  }

  // Smooth distance to the shore at any point (metres of open water).
  at(x, z) {
    const fx = clamp((x + HALF) / CELL - 0.5, 0, GRID - 1.001), fz = clamp((z + HALF) / CELL - 0.5, 0, GRID - 1.001);
    const i = fx | 0, j = fz | 0, u = fx - i, w = fz - j, k = j * GRID + i, d = this.dist;
    return (d[k] * (1 - u) + d[k + 1] * u) * (1 - w) + (d[k + GRID] * (1 - u) + d[k + GRID + 1] * u) * w;
  }

  // The way to deeper water.
  away(x, z) {
    const gx = this.at(x + 4, z) - this.at(x - 4, z), gz = this.at(x, z + 4) - this.at(x, z - 4), l = Math.hypot(gx, gz);
    return l > 1e-3 ? { x: gx / l, z: gz / l } : null;
  }

  regionAt(x, z) { const { i, j } = this.world.cellOf(x, z); return this.region[j * GRID + i]; }

  // Nearest sea cell to a point: at least `need` from the shore, in `region` if given.
  nearest(x, z, need = 0, region = 0, maxR = GRID) {
    const { i, j } = this.world.cellOf(x, z), k0 = j * GRID + i;
    const fits = (k) => this.pass[k] && this.dist[k] >= need && (!region || this.region[k] === region);
    if (fits(k0) && this.at(x, z) >= need) return { x, z };
    let best = null, bestD = Infinity;
    for (let r = 0; r < maxR; r++) {
      if (best && (r - 1) * CELL > Math.sqrt(bestD)) break;
      for (let dj = -r; dj <= r; dj++) {
        const jj = j + dj;
        if (jj < 0 || jj >= GRID) continue;
        const edge = Math.abs(dj) === r;
        for (let di = -r; di <= r; di += edge || !r ? 1 : 2 * r) {
          const ii = i + di;
          if (ii < 0 || ii >= GRID || !fits(jj * GRID + ii)) continue;
          const c = this.world.cellCentre(ii, jj), d = (c.x - x) ** 2 + (c.z - z) ** 2;
          if (d < bestD) { bestD = d; best = c; }
        }
      }
    }
    return best;
  }

  // The waters a ship is in (or beside).
  waters(e) {
    const r = this.regionAt(e.x, e.z);
    if (r) return r;
    const p = this.nearest(e.x, e.z, 0, 0, 16);
    return p ? this.regionAt(p.x, p.z) : 0;
  }

  // Is the straight line from a to b open water for a ship that needs `need`?
  // Near the ends it may be as tight as the ends themselves.
  open(a, b, need) {
    const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
    if (len < 0.01) return true;
    const na = Math.max(0.4, Math.min(need, this.at(a.x, a.z) - 0.4)), nb = Math.max(0.4, Math.min(need, this.at(b.x, b.z) - 0.4));
    for (let s = 1.5; s < len;) {
      const d = this.at(a.x + (dx * s) / len, a.z + (dz * s) / len);
      if (d < Math.min(need, na + s * 0.6, nb + (len - s) * 0.6)) return false;
      s += Math.max(1.5, (d - need) * 0.8);
    }
    return true;
  }

  // A route by sea: points to sail through, or null when there is no water near
  // the ship. A goal on land or in other waters becomes the nearest water the
  // ship can reach; `route.moved` says how far that is from the goal.
  // avoid: ships in the way, [{x, z, r}].
  route(from, to, { need = 3.5, avoid = null } = {}) {
    const region = this.waters(from);
    if (!region) return null;
    for (const n of need > 2.4 ? [need, 2.4, 0] : [need, 0]) {
      const start = this.nearest(from.x, from.z, n, region, 12);
      const goal = start && this.nearest(to.x, to.z, n, region);
      if (!start || !goal) continue;
      const out = this._plan(from, start, goal, n, region, avoid);
      if (out) { out.moved = Math.hypot(goal.x - to.x, goal.z - to.z); return out; }
    }
    return null;
  }

  _plan(from, start, goal, need, region, avoid) {
    if (!avoid && this.open(from, goal, need)) return [goal];
    const { world, dist } = this;
    const s = world.cellOf(start.x, start.z), g = world.cellOf(goal.x, goal.z);
    const sk = s.j * GRID + s.i, gk = g.j * GRID + g.i;
    const wide = need + 9; // routes keep this far out where there is room
    const N = GRID * GRID;
    const extra = new Float32Array(avoid ? N : 0);
    if (avoid) {
      for (const a of avoid) {
        const r = a.r + need, R = Math.ceil(r / CELL), c = world.cellOf(a.x, a.z);
        for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) {
          const i = c.i + di, j = c.j + dj;
          if (i < 0 || j < 0 || i >= GRID || j >= GRID) continue;
          const d = Math.hypot(di, dj) * CELL;
          if (d < r) extra[j * GRID + i] += 8 * (1.2 - d / r);
        }
      }
    }
    const cost = new Float32Array(N).fill(Infinity), came = new Int32Array(N).fill(-1), closed = new Uint8Array(N);
    const hk = [], hf = [];
    const push = (k, f) => {
      let c = hk.length;
      hk.push(k); hf.push(f);
      while (c > 0) { const p = (c - 1) >> 1; if (hf[p] <= f) break; hk[c] = hk[p]; hf[c] = hf[p]; c = p; }
      hk[c] = k; hf[c] = f;
    };
    const pop = () => {
      const top = hk[0], k = hk.pop(), f = hf.pop(), n = hk.length;
      if (n) {
        let c = 0;
        for (;;) {
          let m = 2 * c + 1;
          if (m >= n) break;
          if (m + 1 < n && hf[m + 1] < hf[m]) m++;
          if (hf[m] >= f) break;
          hk[c] = hk[m]; hf[c] = hf[m]; c = m;
        }
        hk[c] = k; hf[c] = f;
      }
      return top;
    };
    const h = (k) => { const dx = Math.abs((k % GRID) - g.i), dz = Math.abs(((k / GRID) | 0) - g.j); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
    cost[sk] = 0; push(sk, h(sk));
    let found = sk === gk;
    while (hk.length && !found) {
      const k = pop();
      if (k === gk) { found = true; break; }
      if (closed[k]) continue;
      closed[k] = 1;
      const ci = k % GRID, cj = (k / GRID) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const i = ci + di, j = cj + dj;
        if (i < 0 || j < 0 || i >= GRID || j >= GRID) continue;
        const nk = j * GRID + i;
        if (closed[nk] || this.region[nk] !== region || (dist[nk] < need && nk !== gk)) continue;
        if (di && dj && (!this.pass[cj * GRID + i] || !this.pass[j * GRID + ci])) continue;
        const tight = dist[nk] < wide ? (wide - dist[nk]) / wide : 0;
        const c = cost[k] + (di && dj ? 1.414 : 1) * (1 + tight * tight * 2.6) + (avoid ? extra[nk] : 0);
        if (c < cost[nk]) { cost[nk] = c; came[nk] = k; push(nk, c + h(nk)); }
      }
    }
    if (!found) return null;
    const cells = [];
    for (let k = gk; k !== -1 && k !== sk; k = came[k]) cells.push(world.cellCentre(k % GRID, (k / GRID) | 0));
    cells.reverse();
    if (cells.length) cells[cells.length - 1] = goal; else cells.push(goal);
    if (avoid) return cells.filter((c, i) => i % 3 === 2 || i === cells.length - 1); // keep the way round the ships
    // take the longest straight legs that stay in open water
    const out = [];
    let at = from, idx = 0;
    while (idx < cells.length) {
      let far = idx;
      for (let t = cells.length - 1; t > idx; t--) if (this.open(at, cells[t], Math.min(wide, need + 4))) { far = t; break; }
      out.push(cells[far]);
      at = cells[far];
      idx = far + 1;
    }
    return out;
  }
}

// -------------------------------------------------------------------- helm
export class Helm {
  constructor(match) {
    this.m = match;
    this.chart = match.world.chart;
    this.ships = [];
    this.rigs = [];
  }

  // Water a ship wants under it: its own width and a little more.
  need(e) { return hullOf(e).w + 2; }

  // Once per step, before any ship moves.
  begin() {
    this.ships.length = 0;
    this.rigs.length = 0;
    for (const e of this.m.entities.values()) {
      if (e.dead) continue;
      if (e.kind === 'unit') { if (e.domain === 'sea' && !e.carrier) this.ships.push(e); } else if (e.def.sea) this.rigs.push(e);
    }
  }

  nav(e) { return e.nav || (e.nav = { v: 0, w: 0, aim: null, look: 0, jam: 0, mark: null, wait: 0, pick: null, choice: null }); }

  route(e, to, avoid = null) { return this.chart.route(e, to, { need: this.need(e), avoid }); }

  // Places for ships ordered to one spot: every ship gets its own water, clear
  // of the shore, of the others and of ships already lying there.
  berths(units, x, z) {
    const chart = this.chart, picked = new Set(units), taken = [];
    for (const s of this.m.entities.values()) if (s.kind === 'unit' && s.domain === 'sea' && !s.dead && !s.carrier && !picked.has(s) && !(s.nav?.v > 1)) taken.push({ x: s.x, z: s.z, r: hullOf(s).l });
    const slots = [];
    for (const e of [...units].sort((a, b) => hullOf(b).l - hullOf(a).l)) {
      const r = hullOf(e).l, need = this.need(e) + 1, region = chart.waters(e);
      const c = chart.nearest(x, z, need, region) || chart.nearest(x, z, 0, region) || { x, z };
      let spot = null;
      // off the shore by the ship's own length where there is room, else anywhere it floats
      for (const [room, rings] of [[Math.max(need, r * 0.85), 7], [need, 26]]) {
        for (let ring = 0; ring < rings && !spot; ring++) {
          const n = ring ? Math.max(6, ring * 5) : 1;
          for (let a = 0; a < n; a++) {
            const ang = (a / n) * TAU + ring * 0.7, px = c.x + Math.cos(ang) * ring * 6, pz = c.z + Math.sin(ang) * ring * 6;
            if (Math.abs(px) > HALF - 12 || Math.abs(pz) > HALF - 12) continue;
            if (chart.at(px, pz) < room || (region && chart.regionAt(px, pz) !== region)) continue;
            if (taken.some((t) => Math.hypot(t.x - px, t.z - pz) < (t.r + r) * 0.92)) continue;
            spot = { x: px, z: pz };
            break;
          }
        }
      }
      spot = spot || c;
      taken.push({ ...spot, r });
      slots.push({ e, ...spot, r });
    }
    // ships of the same size swap berths when that shortens the way
    for (let pass = 0; pass < 4; pass++) {
      let swapped = false;
      for (let a = 0; a < slots.length; a++) for (let b = a + 1; b < slots.length; b++) {
        const A = slots[a], B = slots[b];
        if (Math.abs(A.r - B.r) > 1.5) continue;
        const d = (s, t) => Math.hypot(s.e.x - t.x, s.e.z - t.z);
        if (d(A, B) + d(B, A) + 0.5 < d(A, A) + d(B, B)) { const e = A.e; A.e = B.e; B.e = e; swapped = true; }
      }
      if (!swapped) break;
    }
    return new Map(slots.map((s) => [s.e.id, { x: s.x, z: s.z }]));
  }

  // Free water for one new ship near a point.
  berth(x, z, r = 9) {
    const chart = this.chart, near = chart.nearest(x, z, 3);
    if (!near) return null;
    const region = chart.regionAt(near.x, near.z);
    const others = [...this.m.entities.values()].filter((s) => s.kind === 'unit' && s.domain === 'sea' && !s.dead && !s.carrier);
    for (let ring = 0; ring < 14; ring++) {
      const n = ring ? ring * 6 : 1;
      let best = null, bd = Infinity;
      for (let a = 0; a < n; a++) {
        const ang = (a / n) * TAU, px = near.x + Math.cos(ang) * ring * 6, pz = near.z + Math.sin(ang) * ring * 6;
        if (chart.at(px, pz) < 4.5 || chart.regionAt(px, pz) !== region) continue;
        if (others.some((s) => Math.hypot(s.x - px, s.z - pz) < (hullOf(s).l + r) * 0.9)) continue;
        const d = Math.hypot(px - x, pz - z);
        if (d < bd) { bd = d; best = { x: px, z: pz }; }
      }
      if (best) return best;
    }
    return near;
  }

  // The furthest point of the route the ship can steer straight for. Passing
  // this point along the route turns its corners into curves.
  _aim(e, list) {
    const need = this.need(e), chart = this.chart;
    while (list.length > 1 && chart.open(e, list[1], need)) list.shift();
    const a = list[0], b = list[1];
    if (!b) return a;
    if (Math.hypot(a.x - e.x, a.z - e.z) > 45) return a;
    for (const t of [0.75, 0.5, 0.3, 0.15]) {
      const p = { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
      if (chart.open(e, p, need)) return p;
    }
    if (Math.hypot(a.x - e.x, a.z - e.z) < 6) { list.shift(); return b; }
    return a;
  }

  // Sail one step along `list` (its last point is the goal). Returns 'there' when
  // the ship has arrived, 'lost' when it needs a new route, otherwise null.
  sail(e, list, dt, speed, { stop = true, target = null, ram = false } = {}) {
    const nav = this.nav(e), chart = this.chart, hull = hullOf(e), goal = list[list.length - 1];
    nav.live = this.m.time;
    nav.look -= dt;
    if (nav.look <= 0 || nav.goal !== goal || !nav.aim) {
      nav.look = 0.25;
      nav.goal = goal;
      nav.aim = this._aim(e, list);
    }
    const aim = nav.aim, dx = aim.x - e.x, dz = aim.z - e.z, dist = Math.hypot(dx, dz);
    let left = dist;
    for (let i = 0, p = aim; i < list.length; i++) { left += i || p !== list[0] ? Math.hypot(list[i].x - p.x, list[i].z - p.z) : 0; p = list[i]; }
    const toGoal = Math.hypot(goal.x - e.x, goal.z - e.z);
    if (toGoal < 4) { nav.jam = 0; nav.mark = null; return 'there'; }

    // pick the heading: towards the aim, clear of land and of other ships
    const want = Math.atan2(dz, dx), v = Math.max(nav.v, speed * 0.5), near = [];
    const reach = 34 + hull.l + v * 5;
    for (const s of this.ships) {
      if (s === e || s.dead || (ram && s === target)) continue;
      const px = s.x - e.x, pz = s.z - e.z;
      if (px * px + pz * pz > reach * reach) continue;
      const sn = s.nav, h = hullOf(s);
      const moving = sn && sn.v > 0.6 && this.m.time - (sn.live || 0) < 0.5;
      // two ships side by side need less room than bow to bow
      near.push({ px, pz, vx: moving ? Math.cos(s.heading) * sn.v : 0, vz: moving ? Math.sin(s.heading) * sn.v : 0, r: hull.w + h.w + 2.5 + (hull.l + h.l) * (moving ? 0.42 : 0.5), soft: !moving && s.owner === e.owner });
    }
    for (const b of this.rigs) {
      if (b === target || b.dead) continue;
      const px = b.x - e.x, pz = b.z - e.z;
      if (px * px + pz * pz < reach * reach && Math.hypot(goal.x - b.x, goal.z - b.z) > b.radius + 3) near.push({ px, pz, vx: 0, vz: 0, r: b.radius + hull.w + 3, soft: false });
    }
    let best = Infinity, head = want, danger = 0, last = nav.choice ?? want;
    const water = hull.w + 1.6;
    for (const off of OFFS) {
      const a = want + off, cx = Math.cos(a), cz = Math.sin(a);
      let c = (1 - Math.cos(off)) * 1.1 + Math.abs(angDiff(e.heading, a)) * 0.1 + Math.abs(angDiff(last, a)) * 0.2;
      let land = 0;
      for (let k = 1; k <= 4; k++) {
        let d = (hull.l * 0.8 + v * 2.4) * (k / 4) * 1.15;
        if (Math.abs(off) < 0.3 && d > dist) d = dist;
        const w = chart.at(e.x + cx * d, e.z + cz * d);
        if (w < water) land = Math.max(land, ((water - w) / water) * (1.5 - k * 0.2));
      }
      c += land * 3;
      let ship = 0;
      for (const s of near) {
        const wx = cx * v - s.vx, wz = cz * v - s.vz, ww = wx * wx + wz * wz;
        const t = ww > 0.01 ? clamp((s.px * wx + s.pz * wz) / ww, 0, 9) : 0;
        if (Math.abs(off) < 0.3 && !s.vx && !s.vz && t * v > left + 2) continue; // it lies beyond the goal
        const gap = Math.hypot(s.px - wx * t, s.pz - wz * t);
        if (gap < s.r) ship = Math.max(ship, (1 - gap / s.r) * (1.15 - t / 9) * (s.soft ? 1.4 : 2.6) + (off < 0 ? 0.12 : 0)); // pass on the right when both sides are open
      }
      c += ship;
      if (c < best) { best = c; head = a; danger = Math.max(land, ship * 0.6); }
    }
    nav.choice = head;
    // ease from one heading to the next, quicker when something is close
    nav.pick = nav.pick == null ? head : nav.pick + angDiff(nav.pick, head) * Math.min(1, dt * (danger > 0.5 ? 9 : 3.5));
    head = nav.pick;

    // turn like a ship: the rudder builds up and eases off
    const diff = angDiff(e.heading, head);
    const rate = TURN * clamp(1.25 - hull.l * 0.025, 0.75, 1.15);
    nav.w += (clamp(diff * 2.2, -rate, rate) - nav.w) * Math.min(1, dt * 5);
    if (Math.abs(nav.w * dt) > Math.abs(diff) && nav.w * diff > 0) nav.w = diff / dt;
    e.heading += nav.w * dt;

    // speed: ease off for turns, danger ahead and the end of the way
    const face = Math.max(0, Math.cos(diff));
    let goalV = speed * (0.3 + 0.7 * face);
    const cx = Math.cos(e.heading), cz = Math.sin(e.heading);
    const ahead = chart.at(e.x + cx * (hull.l * 0.75 + nav.v), e.z + cz * (hull.l * 0.75 + nav.v));
    if (ahead < hull.w) goalV *= clamp(0.18 + (ahead / hull.w) * 0.6, 0.18, 1);
    for (const s of near) {
      const wx = cx * nav.v - s.vx, wz = cz * nav.v - s.vz, ww = wx * wx + wz * wz;
      const t = ww > 0.01 ? (s.px * wx + s.pz * wz) / ww : -1;
      if (t <= 0 || t > 3.2) continue;
      const gap = Math.hypot(s.px - wx * t, s.pz - wz * t);
      if (gap < s.r * 0.6) goalV = Math.min(goalV, speed * (0.2 + (t / 3.2) * 0.6));
    }
    if (stop) goalV = Math.min(goalV, Math.max(speed * 0.22, left * 0.55));
    nav.v += clamp(goalV - nav.v, -speed * 1.6 * dt, speed * 0.7 * dt);

    const step = Math.min(nav.v * dt, Math.max(toGoal, 0.01) + 2);
    if (!this._shift(e, cx * step, cz * step)) {
      // the bow is against the shore: let the current carry it to open water while it turns
      nav.v *= 0.6;
      const out = chart.away(e.x, e.z);
      if (out) this._shift(e, out.x * speed * 0.35 * dt, out.z * speed * 0.35 * dt);
    } else if (chart.at(e.x, e.z) < hull.w) {
      const out = chart.away(e.x, e.z);
      if (out) this._shift(e, out.x * speed * 0.2 * dt, out.z * speed * 0.2 * dt);
    }

    // is it getting anywhere?
    nav.wait += dt;
    if (!nav.mark || nav.mark.goal !== goal) { nav.mark = { left, goal }; nav.wait = 0; }
    if (nav.wait > 3) {
      nav.wait = 0;
      const gained = nav.mark.left - left;
      nav.mark.left = left;
      if (gained > speed * 0.35) nav.jam = 0;
      else {
        nav.jam++;
        // someone is lying on the spot: this is as close as it gets
        if (toGoal < hull.l + 16 && near.some((s) => Math.hypot(goal.x - e.x - s.px, goal.z - e.z - s.pz) < s.r)) { nav.jam = 0; return 'there'; }
        return 'lost';
      }
    }
    return null;
  }

  // Ships lying still on the way, for a route round them.
  inTheWay(e) {
    return this.ships.filter((s) => s !== e && !(s.nav?.v > 1.5)).map((s) => ({ x: s.x, z: s.z, r: hullOf(s).l * 0.8 }));
  }

  // A ship without a course slows down over its last few lengths.
  drift(e, dt) {
    const nav = e.nav;
    if (!nav || (nav.v < 0.05 && Math.abs(nav.w) < 0.01)) return false;
    nav.v = Math.max(0, nav.v - (e.speed * 0.8 + 1) * dt);
    nav.w *= Math.max(0, 1 - dt * 3);
    nav.aim = null; nav.pick = nav.choice = null; nav.mark = null; nav.jam = 0;
    e.heading += nav.w * dt;
    if (!this._shift(e, Math.cos(e.heading) * nav.v * dt, Math.sin(e.heading) * nav.v * dt)) nav.v = 0;
    return nav.v > 0.3;
  }

  // Pushed by the water (swell.js): along the shore where it can't go straight.
  slide(e, dx, dz) { return this._shift(e, dx, dz) || this._shift(e, dx, 0) || this._shift(e, 0, dz); }

  _shift(e, dx, dz) {
    const x = e.x + dx, z = e.z + dz, w = this.m.world, { i, j } = w.cellOf(x, z);
    if (!w.passSea[j * GRID + i]) return false;
    const now = this.chart.at(e.x, e.z), next = this.chart.at(x, z);
    if (next < 1 && next < now) return false;
    e.x = x; e.z = z;
    return true;
  }

  // Keeps hulls apart: ships at rest make way for ships that are sailing.
  // Runs ten times a second.
  apart(dt) {
    const ships = this.ships;
    for (let a = 0; a < ships.length; a++) {
      const A = ships[a], ha = hullOf(A);
      for (let b = a + 1; b < ships.length; b++) {
        const B = ships[b], hb = hullOf(B);
        const dx = B.x - A.x, dz = B.z - A.z, far = ha.l + hb.l + 34;
        if (dx * dx + dz * dz > far * far) continue;
        const va = A.nav?.v || 0, vb = B.nav?.v || 0, ma = va > 0.8, mb = vb > 0.8;
        const g = hullGap(A, B);
        const room = 2.2;
        if (g.gap < room) {
          const deep = room - g.gap, push = Math.min(9, 1.2 + deep * 2.4) * dt;
          const wa = ma === mb ? hb.l / (ha.l + hb.l) : ma ? 0.25 : 0.75;
          this._ease(A, -g.dx * push * wa, -g.dz * push * wa);
          this._ease(B, g.dx * push * (1 - wa), g.dz * push * (1 - wa));
        }
        // a sailing ship heads for one at rest of the same side: it gives way in time
        if (ma !== mb && A.owner === B.owner) {
          const S = ma ? A : B, R = ma ? B : A;
          if (R.order && !['move', 'amove'].includes(R.order.type)) continue;
          const sx = Math.cos(S.heading), sz = Math.sin(S.heading), px = R.x - S.x, pz = R.z - S.z;
          const along = px * sx + pz * sz, side = -px * sz + pz * sx;
          const lane = ha.w + hb.w + 3 + hullOf(R).l * 0.55;
          if (along > 0 && along < S.nav.v * 6 + hullOf(S).l && Math.abs(side) < lane) {
            const s = side >= 0 ? 1 : -1, pull = Math.min(4.5, 1.5 + (lane - Math.abs(side)) * 0.5) * dt;
            if (!this._ease(R, -sz * s * pull, sx * s * pull)) this._ease(R, sz * s * pull, -sx * s * pull);
          }
        }
      }
    }
  }

  _ease(e, dx, dz) {
    const at = this.chart.at(e.x + dx, e.z + dz), h = hullOf(e);
    if (at < (e.nav?.v > 0.8 ? h.w : h.l * 0.8) && at < this.chart.at(e.x, e.z)) return false;
    return this._shift(e, dx, dz);
  }
}

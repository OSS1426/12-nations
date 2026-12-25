// Procedural world: one territory per nation (continent, peninsula, island
// or archipelago, shaped by Real Mode stats), seas between them, optional land
// bridges, plus the grids used for path-finding, ownership and fog of war.

import * as THREE from 'three';
import { makeNoise, makeRng } from '../util/rng.js';
import { GFX } from './gfx.js';
import { ATMOS, SKY, withCloudShade } from './scene.js';
import { decorShape } from './decor.js';
import { WORLD_SIZE, GRID, CELL, HALF, VERTS, TILE, setWorldSize } from './grid.js';
import { SeaChart, hullOf } from './naval.js';
import { MapPlan, MAP_VERSION } from './mapgen.js';

export { WORLD_SIZE, GRID, CELL, HALF };

const BIOMES = {
  temperate: { beach: '#d9c793', low: '#6c9a45', mid: '#4b7a33', high: '#7d776a', peak: '#dfe3e6', hills: 1 },
  boreal: { beach: '#b8b6a2', low: '#5b7a5c', mid: '#3e5f48', high: '#8d968c', peak: '#e6eaec', hills: 1.2, snowline: 9 },
  desert: { beach: '#ead39b', low: '#dcbc7c', mid: '#cfa565', high: '#a87a4f', peak: '#c9a27a', hills: 0.6 },
  arid: { beach: '#dccb9a', low: '#a7a25a', mid: '#8b8a4a', high: '#8a6f55', peak: '#d9d4cc', hills: 0.9 },
  monsoon: { beach: '#d9c793', low: '#4f9a3f', mid: '#357a32', high: '#6c6a58', peak: '#e9ece8', hills: 0.85 },
};
const SEA_FLOOR = new THREE.Color('#2c5966');
const _c1 = new THREE.Color(), _c2 = new THREE.Color();
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const heightByte = (h) => Math.round(clamp((h + 24) / 64, 0, 1) * 255);

const LAND_LINKED = new Set(['continental', 'boreal', 'desert']);

export class World {
  // players: [{ nation, profile }]
  // map: the generator's version (1: the maps of builds 1 to 9, for old saves,
  // the intro and the training); layout: a fixed layout instead of a random one
  constructor({ players, seed, mode, map = MAP_VERSION, layout = null }) {
    this.seed = seed;
    this.mode = mode;
    this.version = map;
    this.noise = makeNoise(`terrain:${seed}`);
    if (map >= 2) {
      this.plan = new MapPlan({ players, seed, mode, layout });
      this.layout = this.plan.layout;
      this.hasSea = this.plan.info.sea;
      setWorldSize(this.plan.size);
      this.nations = this.plan.nations;
      this.nations.forEach((nat, i) => { nat.biome = BIOMES[players[i].profile.biome] || BIOMES.temperate; });
      this.biomes = this.nations.map((nat) => nat.biome);
      this._buildHeights();
      this._buildGrids();
      return;
    }
    this.layout = 'classic';
    this.hasSea = true;
    setWorldSize(640);
    const rng = makeRng(`world:${seed}`);
    const n = players.length;

    // In Equal Mode every nation gets the same mirrored terrain type.
    const equalTerrain = rng.pick(['island', 'continental', 'archipelago', 'peninsula']);
    this.equalLayout = mode === 'equal' ? equalTerrain : null;

    const homeRadius = WORLD_SIZE * (n <= 2 ? 0.3 : 0.34);
    this.nations = players.map((p, i) => {
      const angle = Math.PI + (i / n) * Math.PI * 2; // player 0 on the west
      const home = { x: Math.cos(angle) * homeRadius, z: Math.sin(angle) * homeRadius };
      const stats = p.profile.stats;
      const terrain = mode === 'equal' ? equalTerrain : p.profile.terrain;
      const radius = (n <= 2 ? 72 : 52) + stats.land * (n <= 2 ? 0.55 : 0.35);
      const toCentre = Math.atan2(-home.z, -home.x);
      return { index: i, home, terrain, radius, toCentre, biome: BIOMES[p.profile.biome] || BIOMES.temperate, rngSeed: rng.int(1, 1e9) };
    });

    // Satellite islands for island / archipelago nations.
    for (const nat of this.nations) {
      const r = makeRng(mode === 'equal' ? `sat:${seed}` : `sat:${seed}:${nat.index}`);
      nat.blobs = [];
      const dir = nat.toCentre;
      const add = (ang, dist, rad) => nat.blobs.push({
        x: nat.home.x + Math.cos(dir + ang) * dist, z: nat.home.z + Math.sin(dir + ang) * dist, r: rad,
      });
      if (nat.terrain === 'archipelago') {
        nat.mainScale = 0.72;
        for (let k = 0; k < 3; k++) add(r.range(-2.2, 2.2), nat.radius * r.range(0.95, 1.2), nat.radius * r.range(0.3, 0.42));
      } else if (nat.terrain === 'island') {
        nat.mainScale = 0.86;
        add(r.range(1.2, 2.4) * (r.chance(0.5) ? 1 : -1), nat.radius * 1.02, nat.radius * 0.36);
      } else if (nat.terrain === 'peninsula') {
        nat.mainScale = 0.8;
        add(r.range(-0.35, 0.35), nat.radius * 0.85, nat.radius * 0.5);
        add(r.range(-0.3, 0.3), nat.radius * 1.25, nat.radius * 0.36);
      } else {
        nat.mainScale = 1;
      }
    }

    // Land bridges between neighbouring nations whose terrain is land-linked.
    this.bridges = [];
    if (n === 2) {
      const [a, b] = this.nations;
      if (LAND_LINKED.has(a.terrain) && LAND_LINKED.has(b.terrain)) this.bridges.push([a.home, b.home]);
    } else {
      for (let i = 0; i < n; i++) {
        const a = this.nations[i], b = this.nations[(i + 1) % n];
        if (LAND_LINKED.has(a.terrain) && LAND_LINKED.has(b.terrain)) this.bridges.push([a.home, b.home]);
      }
    }

    this._buildHeights();
    this._buildGrids();
  }

  // Raw land value for nation `nat` at (x, z): > 0 is land.
  _landValue(nat, x, z) {
    const nx = this.mode === 'equal' ? Math.abs(x) : x; // mirror for fairness
    const wob = this.noise.fbm(nx * 0.011 + nat.index * 17.3 * (this.mode === 'equal' ? 0 : 1), z * 0.011, 3) * 0.42;
    const d = Math.hypot(x - nat.home.x, z - nat.home.z) / (nat.radius * nat.mainScale);
    let v = 1 - d + wob;
    for (const b of nat.blobs) {
      const db = Math.hypot(x - b.x, z - b.z) / b.r;
      v = Math.max(v, 1 - db + wob * 0.8);
    }
    return v;
  }

  _bridgeValue(x, z) {
    let best = -9;
    const nx = this.mode === 'equal' ? Math.abs(x) : x;
    for (const [a, b] of this.bridges) {
      const abx = b.x - a.x, abz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * abx + (z - a.z) * abz) / (abx * abx + abz * abz)));
      const px = a.x + abx * t, pz = a.z + abz * t;
      const d = Math.hypot(x - px, z - pz);
      const width = 22 + this.noise.noise(nx * 0.02, z * 0.02) * 10;
      best = Math.max(best, 0.28 - d / width / 2.2);
    }
    return best;
  }

  _sample(x, z) {
    if (this.plan) return this.plan.sample(x, z, this.biomes);
    let land = -9, owner = -1;
    for (const nat of this.nations) {
      const v = this._landValue(nat, x, z);
      if (v > land) { land = v; owner = nat.index; }
    }
    const bridge = this._bridgeValue(x, z);
    if (bridge > land) land = bridge;
    // keep the map edge as open sea
    const edge = Math.max(Math.abs(x), Math.abs(z)) / HALF;
    if (edge > 0.82) land -= (edge - 0.82) * 4;
    const nat = this.nations[owner];
    const nx = this.mode === 'equal' ? Math.abs(x) : x;
    let h;
    if (land > 0) {
      const hills = nat.biome.hills;
      const ridge = 1 - Math.abs(this.noise.noise(nx * 0.018 + 40, z * 0.018 + 40));
      h = 1.2 + Math.min(land, 0.9) * 10 * hills + this.noise.fbm(nx * 0.035, z * 0.035, 4) * 5 * hills * Math.min(1, land * 3)
        + Math.max(0, ridge - 0.72) * 60 * hills * Math.min(1, land * 2);
    } else {
      h = Math.max(-22, land * 40 - 1);
    }
    return { h, owner: land > 0 ? owner : -1, land };
  }

  _buildHeights() {
    this.vHeights = new Float32Array(VERTS * VERTS);
    this.vOwner = new Int8Array(VERTS * VERTS);
    this.vOther = new Int8Array(VERTS * VERTS).fill(-1); // whose land comes next, and
    this.vMix = new Float32Array(VERTS * VERTS); // how far the two blend here (0 to 0.5)
    for (let j = 0; j < VERTS; j++) {
      for (let i = 0; i < VERTS; i++) {
        const x = -HALF + (i / (VERTS - 1)) * WORLD_SIZE;
        const z = -HALF + (j / (VERTS - 1)) * WORLD_SIZE;
        const s = this._sample(x, z);
        this.vHeights[j * VERTS + i] = s.h;
        this.vOwner[j * VERTS + i] = s.owner;
        if (s.mix) { this.vOther[j * VERTS + i] = s.other; this.vMix[j * VERTS + i] = s.mix; }
      }
    }
    if (this.plan) this._softShore();
  }

  // The land steps down to the water here: ease that step over a few metres,
  // so the shore runs in curves and not along the triangles of the ground.
  _softShore() {
    const H = this.vHeights;
    for (let pass = 0; pass < 2; pass++) {
      const from = H.slice();
      for (let j = 1; j < VERTS - 1; j++) for (let i = 1; i < VERTS - 1; i++) {
        const k = j * VERTS + i, h = from[k];
        if (h > 2.6 || h < -4) continue;
        const a = from[k - 1], b = from[k + 1], c = from[k - VERTS], d = from[k + VERTS];
        const e = from[k - VERTS - 1], f = from[k - VERTS + 1], g = from[k + VERTS - 1], l = from[k + VERTS + 1];
        const up = Math.max(a, b, c, d, e, f, g, l, h), low = Math.min(a, b, c, d, e, f, g, l, h);
        if (up < 0 || low > 0) continue;
        H[k] = (h * 4 + (a + b + c + d) * 2 + e + f + g + l) / 16;
      }
    }
  }

  // Bilinear terrain height (sea floor is negative; water surface is y = 0).
  height(x, z) {
    const fx = ((x + HALF) / WORLD_SIZE) * (VERTS - 1);
    const fz = ((z + HALF) / WORLD_SIZE) * (VERTS - 1);
    const i = Math.max(0, Math.min(VERTS - 2, Math.floor(fx)));
    const j = Math.max(0, Math.min(VERTS - 2, Math.floor(fz)));
    const u = Math.max(0, Math.min(1, fx - i)), v = Math.max(0, Math.min(1, fz - j));
    const H = this.vHeights;
    const a = H[j * VERTS + i], b = H[j * VERTS + i + 1];
    const c = H[(j + 1) * VERTS + i], d = H[(j + 1) * VERTS + i + 1];
    return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
  }

  _buildGrids() {
    const N = GRID * GRID;
    this.cellH = new Float32Array(N);
    this.cellOwner = new Int8Array(N);
    this.passGround = new Uint8Array(N);
    this.passSea = new Uint8Array(N);
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const { x, z } = this.cellCentre(i, j);
        const h = this.height(x, z);
        const k = j * GRID + i;
        this.cellH[k] = h;
        const s = this._sample(x, z);
        this.cellOwner[k] = s.owner;
        this.passGround[k] = h > 0.7 ? 1 : 0;
        this.passSea[k] = this._shipsAt(h, x, z) ? 1 : 0;
      }
    }
    if (this.chart) this.chart.refresh(); else this.chart = new SeaChart(this);
    // lakes and closed-off bays are too small for ships
    if (this.plan) {
      const { region, regionSize } = this.chart, min = this.hasSea ? 420 : Infinity;
      let cut = false;
      for (let k = 0; k < N; k++) if (region[k] && regionSize[region[k]] < min) { this.passSea[k] = 0; cut = true; }
      if (cut) this.chart.refresh();
    }
  }

  // Deep enough for ships, and not at the very edge of the map.
  _shipsAt(h, x, z) { return this.hasSea && h < -1.5 && Math.max(Math.abs(x), Math.abs(z)) < HALF - 6; }

  cellCentre(i, j) { return { x: -HALF + (i + 0.5) * CELL, z: -HALF + (j + 0.5) * CELL }; }
  cellOf(x, z) {
    return {
      i: Math.max(0, Math.min(GRID - 1, Math.floor((x + HALF) / CELL))),
      j: Math.max(0, Math.min(GRID - 1, Math.floor((z + HALF) / CELL))),
    };
  }
  half() { return HALF; }
  inBounds(x, z) { return Math.abs(x) < HALF - 2 && Math.abs(z) < HALF - 2; }
  isLand(x, z) { const { i, j } = this.cellOf(x, z); return this.passGround[j * GRID + i] === 1; }
  isSea(x, z) { const { i, j } = this.cellOf(x, z); return this.passSea[j * GRID + i] === 1; }
  ownerAt(x, z) { const { i, j } = this.cellOf(x, z); return this.cellOwner[j * GRID + i]; }

  passable(domain) { return domain === 'sea' ? this.passSea : domain === 'ground' ? this.passGround : null; }

  // Nearest passable cell centre for a domain, searching outward.
  nearestPassable(x, z, domain, maxR = 40) {
    const pass = this.passable(domain);
    if (!pass) return { x, z };
    const { i, j } = this.cellOf(x, z);
    if (pass[j * GRID + i]) return { x, z };
    for (let r = 1; r < maxR; r++) {
      let best = null, bestD = Infinity;
      for (let dj = -r; dj <= r; dj++) {
        for (let di = -r; di <= r; di++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
          const ii = i + di, jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= GRID || jj >= GRID || !pass[jj * GRID + ii]) continue;
          const c = this.cellCentre(ii, jj);
          const d = (c.x - x) ** 2 + (c.z - z) ** 2;
          if (d < bestD) { bestD = d; best = c; }
        }
      }
      if (best) return best;
    }
    return null;
  }

  // Grid line-of-sight for a domain (used to straighten paths).
  _clear(pass, a, b) {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.ceil(len / (CELL * 0.5));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const { i, j } = this.cellOf(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
      if (!pass[j * GRID + i]) return false;
    }
    return true;
  }

  // True when a straight move from a to b stays on passable cells.
  lineClear(a, b, domain) {
    const pass = this.passable(domain);
    return !pass || this._clear(pass, a, b);
  }

  // A* path for ground or sea units. Returns world-space waypoints or null.
  findPath(from, to, domain) {
    const pass = this.passable(domain);
    if (!pass) return [{ x: to.x, z: to.z }];
    if (domain === 'sea') return this.chart.route(from, to, { need: from.kind === 'unit' ? hullOf(from).w + 2 : 3.5 });
    const goal = this.nearestPassable(to.x, to.z, domain);
    const start = this.nearestPassable(from.x, from.z, domain, 10);
    if (!goal || !start) return null;
    if (this._clear(pass, start, goal)) return [goal];
    const s = this.cellOf(start.x, start.z), g = this.cellOf(goal.x, goal.z);
    const sk = s.j * GRID + s.i, gk = g.j * GRID + g.i;
    const N = GRID * GRID;
    const gScore = new Float32Array(N).fill(Infinity);
    const came = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    const heap = [];
    const push = (k, f) => {
      heap.push([f, k]);
      let c = heap.length - 1;
      while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; }
    };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last; let c = 0;
        for (;;) {
          const l = 2 * c + 1, r = l + 1; let m = c;
          if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
          if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
          if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m;
        }
      }
      return top;
    };
    const hfn = (k) => { const dx = Math.abs((k % GRID) - g.i), dz = Math.abs(((k / GRID) | 0) - g.j); return Math.max(dx, dz) + 0.414 * Math.min(dx, dz); };
    gScore[sk] = 0; push(sk, hfn(sk));
    let found = false, iter = 0;
    while (heap.length && iter++ < GRID * GRID) {
      const [, k] = pop();
      if (k === gk) { found = true; break; }
      if (closed[k]) continue;
      closed[k] = 1;
      const ci = k % GRID, cj = (k / GRID) | 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = ci + di, nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= GRID || nj >= GRID) continue;
        const nk = nj * GRID + ni;
        if (!pass[nk] || closed[nk]) continue;
        if (di && dj && (!pass[cj * GRID + ni] || !pass[nj * GRID + ci])) continue; // no corner cutting
        const cost = gScore[k] + (di && dj ? 1.414 : 1);
        if (cost < gScore[nk]) { gScore[nk] = cost; came[nk] = k; push(nk, cost + hfn(nk)); }
      }
    }
    if (!found) return null;
    const cells = [];
    for (let k = gk; k !== -1 && k !== sk; k = came[k]) cells.push(this.cellCentre(k % GRID, (k / GRID) | 0));
    cells.reverse();
    cells[cells.length - 1] = goal;
    // string-pull
    const out = [];
    let anchor = start, idx = 0;
    while (idx < cells.length) {
      let far = idx;
      for (let t = cells.length - 1; t > idx; t--) if (this._clear(pass, anchor, cells[t])) { far = t; break; }
      out.push(cells[far]);
      anchor = cells[far];
      idx = far + 1;
    }
    return out;
  }

  // Sea cell nearest to a point, preferring the side facing the map centre.
  coastNear(x, z) { return this.nearestPassable(x, z, 'sea', 60); }

  isCoastal(x, z, radius) {
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      if (this.isSea(x + Math.cos(ang) * (radius + 5), z + Math.sin(ang) * (radius + 5))) return true;
    }
    return false;
  }

  // ---- changes to the terrain during a battle. `d` is plain data, so the
  // host can send it to the other players and a checkpoint can store it:
  //   { x, z, r }            a nuclear crater (battles saved before build 10)
  //   { k: 'pad', x, z, r, y } the ground levelled for a building
  //   { k: 'blast', x, z, r, p, keep } a missile or bomb: p is its power, 0 to 1.
  //       It digs a crater with a raised rim and throws the earth out in rays,
  //       mountains slump toward their foot a little more with every hit, and
  //       near the shore the sea takes the hole. `keep`: [x, z, r, ...] of
  //       buildings that still stand
  //   { k: 'hit', ... } the same, smaller and flatter (build 10)
  //   { k: 'cone', x, z, r, y } a volcano grows, y high
  //   { k: 'rift', x, z, r, a, y } a crack in the ground, r long each way, y wide
  dig(d, refresh = true) {
    const hit = d.k === 'hit' || d.k === 'blast', blast = d.k === 'blast';
    const reach = d.k === 'pad' ? d.r * 1.9 + 1 : hit ? this._slump(d) : d.k === 'cone' || d.k === 'rift' ? d.r * 1.15 : d.r * 1.6;
    const step = 2.5, H = this.vHeights;
    const i0 = Math.max(0, Math.floor((d.x - reach + HALF) / step)), i1 = Math.min(VERTS - 1, Math.ceil((d.x + reach + HALF) / step));
    const j0 = Math.max(0, Math.floor((d.z - reach + HALF) / step)), j1 = Math.min(VERTS - 1, Math.ceil((d.z + reach + HALF) / step));
    const col = this.ground?.color;
    const foot = hit ? this._foot(d.x, d.z, reach) : null;
    let changed = false;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const x = -HALF + i * step, z = -HALF + j * step, dist = Math.hypot(x - d.x, z - d.z);
        if (dist > reach) continue;
        const k = j * VERTS + i, h = H[k];
        let nh = h, dark = 1;
        if (hit) {
          let free = 1;
          for (let q = 0; d.keep && q < d.keep.length; q += 3) free = Math.min(free, clamp((Math.hypot(x - d.keep[q], z - d.keep[q + 1]) - d.keep[q + 2] - 1.5) / 4, 0, 1));
          if (!free) continue;
          const f = (1 - (dist / reach) ** 2) ** 2;
          // the slope comes down toward the foot of the mountain
          if (h > foot.y + 1.5) nh -= (h - foot.y) * f * (0.12 + 0.5 * d.p) * free;
          const rough = this.noise.noise(x * 0.31, z * 0.31);
          if (blast) {
            // a bowl, a lip of thrown-up earth around it, and rays of burnt soil
            const u = dist / d.r, ray = this.noise.noise(Math.cos(Math.atan2(z - d.z, x - d.x)) * 4.2 + d.x, Math.sin(Math.atan2(z - d.z, x - d.x)) * 4.2 + d.z);
            if (u < 1) {
              nh -= d.r * (0.25 + 0.14 * d.p) * Math.sqrt(1 - u * u) * (1 + rough * 0.2) * free;
              dark = 0.26 + 0.34 * u * u;
            } else dark = Math.min(1, 0.55 + 0.45 * ((u - 1) / (0.85 + ray * 0.55)) + rough * 0.08);
            if (h > 0.8 && u > 0.72 && u < 1.75) nh += d.r * 0.17 * Math.sin((Math.PI * (u - 0.72)) / 1.03) ** 2 * (1 + ray * 0.35) * free;
            dark = 1 - (1 - dark) * free;
          } else if (dist < d.r) {
            nh -= d.r * (0.2 + 0.13 * d.p) * Math.sqrt(1 - (dist / d.r) ** 2) * (1 + rough * 0.25) * free;
            dark = 0.4 + 0.25 * (dist / d.r);
          } else {
            if (h > 0.8 && dist < d.r * 1.7) nh += d.r * 0.09 * (1 - (dist - d.r) / (d.r * 0.7)) * free; // the rim
            dark = Math.min(1, 0.62 + 0.42 * ((dist - d.r) / Math.max(1, d.r * 1.1)) + rough * 0.1);
          }
          if (h > 0.9 && !foot.wet) nh = Math.max(0.78, nh); // inland, a crater stays dry
          else nh = Math.max(Math.min(h, (blast ? -1.6 : -1) - (blast ? 6.5 : 5.5) * d.p), nh);
        } else if (d.k === 'cone') {
          const t = 1 - dist / d.r;
          if (t <= 0) continue;
          nh = Math.max(h, Math.max(h, 0.95) + d.y * (t ** 1.6) * (1 + 0.12 * this.noise.noise(x * 0.2, z * 0.2)) - (t > 0.84 ? (t - 0.84) * d.y * 1.6 : 0));
          dark = 0.4 + 0.45 * (1 - t);
        } else if (d.k === 'rift') {
          const c = Math.cos(d.a), s = Math.sin(d.a), along = (x - d.x) * c + (z - d.z) * s;
          const off = Math.abs((z - d.z) * c - (x - d.x) * s + this.noise.noise(along * 0.09, d.x) * 7);
          // wide enough for the grid (2.5 m); toward the ends it gets shallow, not thin
          const end = 1 - Math.min(1, Math.abs(along) / d.r) ** 2, w = d.y * (1.1 + 0.5 * end);
          if (off > w * 2.2 || h <= 0.9 || end < 0.02) continue;
          nh = off < w ? Math.max(0.78, h - 6.4 * end * (1 - (off / w) ** 2) ** 2) : h + 0.7 * end * Math.sin((Math.PI * (off - w)) / (w * 1.2));
          dark = 1 - end * (off < w ? 0.25 + 0.5 * (1 - off / w) : 0.25 * (1 - (off - w) / (w * 1.2)));
        } else if (h <= 0.9) continue;
        else if (d.k === 'pad') {
          const flat = d.r + 1.5;
          const t = Math.min(1, Math.max(0, (dist - flat) / (reach - flat)));
          nh = Math.max(0.92, d.y + (h - d.y) * t * t * (3 - 2 * t));
        } else if (dist < d.r) {
          nh = Math.max(0.78, h - d.r * 0.32 * Math.sqrt(1 - (dist / d.r) ** 2));
          dark = 0.42 + 0.18 * (dist / d.r);
        } else {
          const t = (dist - d.r) / (reach - d.r);
          nh = h + d.r * 0.1 * Math.sin(Math.PI * Math.min(1, t * 1.4)) * (1 - t);
          dark = 0.6 + 0.4 * t;
        }
        H[k] = nh;
        if (col && dark < 1) {
          // a lowered summit loses its snow: the bare rock takes its place
          const lift = hit && h > 9 ? 0.5 * (1 - dark) : 0;
          // and a crater shows the earth under the grass
          const bare = blast && h > 0.4 ? clamp((1 - dark) * 1.25, 0, 0.9) : 0, sh = 0.75 + 0.5 * dark;
          const c = (v, e) => Math.max(0.02, (v * dark - lift * 0.1) * (1 - bare) + e * sh * bare);
          col.setXYZ(k, c(col.getX(k), 0.135), c(col.getY(k), 0.1), c(col.getZ(k), 0.07));
        }
        changed = true;
      }
    }
    if (!changed) return;
    if (refresh) { this._refresh(i0, i1, j0, j1); if (d.k !== 'pad' && d.k) this._recoast(i0, i1, j0, j1); }
    if (d.k !== 'pad') this.clearDecor?.(d.x, d.z, hit ? d.r * (blast ? 1.35 : 1.5) : d.k === 'rift' ? d.y * 3 : reach);
  }

  // How far around a hit the ground gives way: farther up in the mountains.
  _slump(d) {
    const up = clamp((this.height(d.x, d.z) - 6) / 8, 0, 1);
    return d.k === 'blast' ? d.r * (1.9 + up * 0.9) : d.r * (1.7 + up * 1.7);
  }

  // The level a mountain slumps to, and whether the sea is near enough to fill a crater.
  _foot(x, z, reach) {
    const list = [];
    let wet = this.height(x, z) < 0.3;
    for (let a = 0; a < 16; a++) {
      const c = Math.cos(a * 0.3927), s = Math.sin(a * 0.3927), h = this.height(x + c * reach * 1.1, z + s * reach * 1.1);
      if (h < -0.4 || this.height(x + c * reach * 0.6, z + s * reach * 0.6) < -0.4) wet = true;
      list.push(Math.max(1, h));
    }
    list.sort((p, q) => p - q);
    return { y: Math.max(2, (list[2] + list[4] + list[6]) / 3), wet };
  }

  // Many changes at once (a restored battle): the mesh is refreshed a single time.
  digAll(list) {
    if (!list.length) return;
    for (const d of list) this.dig(d, false);
    this._refresh(0, VERTS - 1, 0, VERTS - 1);
    this._recoast(0, VERTS - 1, 0, VERTS - 1);
  }

  // The shoreline after the ground changed: where the sea came in or land rose
  // out of it, units, ships, maps and the water itself follow.
  _recoast(i0, i1, j0, j1) {
    const a = this.cellOf(-HALF + i0 * 2.5, -HALF + j0 * 2.5), b = this.cellOf(-HALF + i1 * 2.5, -HALF + j1 * 2.5);
    let coast = false;
    const pool = [];
    for (let j = a.j; j <= b.j; j++) for (let i = a.i; i <= b.i; i++) {
      const k = j * GRID + i, h = this.cellH[k], land = h > 0.7 ? 1 : 0, c = this.cellCentre(i, j);
      if (this.passGround[k] !== land) { this.passGround[k] = land; coast = true; if (land && this.cellOwner[k] < 0) this.cellOwner[k] = this._nearestNation(c.x, c.z); }
      const deep = this._shipsAt(h, c.x, c.z);
      if (this.passSea[k] && !deep) { this.passSea[k] = 0; coast = true; } else if (!this.passSea[k] && deep) pool.push(k);
    }
    // new water joins the sea only where it touches it
    for (let grew = true; grew && pool.length;) {
      grew = false;
      for (let n = pool.length - 1; n >= 0; n--) {
        const k = pool[n], i = k % GRID;
        if (!((i > 0 && this.passSea[k - 1]) || (i < GRID - 1 && this.passSea[k + 1]) || this.passSea[k - GRID] || this.passSea[k + GRID])) continue;
        this.passSea[k] = 1; pool.splice(n, 1); grew = true; coast = true;
      }
    }
    if (this.heightTexture) {
      const px = this.heightTexture.image.data;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * VERTS + i; px[k * 4] = heightByte(this.vHeights[k]); }
      this.heightTexture.needsUpdate = true;
    }
    if (coast) this.chart.refresh();
    this.onChange?.({ coast, x0: -HALF + i0 * 2.5, x1: -HALF + i1 * 2.5, z0: -HALF + j0 * 2.5, z1: -HALF + j1 * 2.5 });
  }

  // Mesh, normals and grid heights after the heights changed in a block of vertices.
  _refresh(i0, i1, j0, j1) {
    if (this.ground) {
      const { position, color, normal } = this.ground;
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) position.setY(j * VERTS + i, this.vHeights[j * VERTS + i]);
      const a = Math.max(0, j0 - 1), b = Math.min(VERTS - 1, j1 + 1);
      this._normals(i0 - 1, i1 + 1, a, b);
      for (const at of [position, color, normal]) { at.addUpdateRange(a * VERTS * 3, (b - a + 1) * VERTS * 3); at.needsUpdate = true; }
    }
    const step = WORLD_SIZE / (VERTS - 1);
    const a = this.cellOf(-HALF + i0 * step, -HALF + j0 * step), b = this.cellOf(-HALF + i1 * step, -HALF + j1 * step);
    for (let j = a.j; j <= b.j; j++) for (let i = a.i; i <= b.i; i++) {
      const c = this.cellCentre(i, j);
      this.cellH[j * GRID + i] = this.height(c.x, c.z);
    }
  }

  // Smooth normals straight from the height field.
  _normals(i0, i1, j0, j1) {
    const H = this.vHeights, nor = this.ground.normal, s2 = (2 * WORLD_SIZE) / (VERTS - 1), M = VERTS - 1;
    for (let j = Math.max(0, j0); j <= Math.min(M, j1); j++) {
      for (let i = Math.max(0, i0); i <= Math.min(M, i1); i++) {
        const k = j * VERTS + i;
        const nx = H[i > 0 ? k - 1 : k] - H[i < M ? k + 1 : k], nz = H[j > 0 ? k - VERTS : k] - H[j < M ? k + VERTS : k];
        const l = 1 / Math.hypot(nx, s2, nz);
        nor.setXYZ(k, nx * l, s2 * l, nz * l);
      }
    }
  }

  // How uneven the ground is where a building would stand: the difference in
  // height across its site, and the steepest rise just outside the walls
  // (the foot of a mountain leaning over the building).
  siteSlope(x, z, r) {
    let lo = Infinity, hi = -Infinity, over = 0;
    const mid = this.height(x, z);
    for (const k of [0.45, 0.9, 1.25]) {
      for (let a = 0; a < 12; a++) {
        const c = Math.cos(a * 0.5236), s = Math.sin(a * 0.5236);
        const h = Math.max(0.7, this.height(x + c * r * k, z + s * r * k));
        lo = Math.min(lo, h); hi = Math.max(hi, h);
      }
    }
    for (let a = 0; a < 12; a++) {
      const c = Math.cos(a * 0.5236), s = Math.sin(a * 0.5236);
      over = Math.max(over, this.height(x + c * (r + 5), z + s * (r + 5)) - mid);
    }
    return { range: Math.max(hi, mid) - Math.min(lo, mid), over };
  }

  // ---------------------------------------------------------------- render
  buildMesh() {
    const group = new THREE.Group();
    const count = VERTS * VERTS;
    const positions = new Float32Array(count * 3), colors = new Float32Array(count * 3);
    const c = new THREE.Color();
    for (let j = 0, k = 0; j < VERTS; j++) {
      for (let i = 0; i < VERTS; i++, k++) {
        const x = -HALF + i * 2.5, z = -HALF + j * 2.5, h = this.vHeights[k];
        positions[k * 3] = x; positions[k * 3 + 1] = h; positions[k * 3 + 2] = z;
        this._tint(c, h, x, z, this.vOwner[k], this.vOther[k], this.vMix[k]);
        colors[k * 3] = c.r; colors[k * 3 + 1] = c.g; colors[k * 3 + 2] = c.b;
      }
    }
    this.ground = {
      position: new THREE.BufferAttribute(positions, 3), color: new THREE.BufferAttribute(colors, 3),
      normal: new THREE.BufferAttribute(new Float32Array(count * 3), 3),
    };
    this._normals(0, VERTS - 1, 0, VERTS - 1);
    this.terrainMaterial = terrainMaterial();
    // tiles over one set of vertices, so ground out of view costs nothing
    const terrain = new THREE.Group();
    terrain.name = 'terrain';
    const T = TILE / 2.5, tiles = (VERTS - 1) / T;
    for (let tj = 0; tj < tiles; tj++) {
      for (let ti = 0; ti < tiles; ti++) {
        const index = new Uint32Array(T * T * 6);
        let n = 0;
        for (let j = tj * T; j < (tj + 1) * T; j++) {
          for (let i = ti * T; i < (ti + 1) * T; i++) {
            const a = j * VERTS + i, b = a + VERTS;
            index[n++] = a; index[n++] = b; index[n++] = a + 1;
            index[n++] = b; index[n++] = b + 1; index[n++] = a + 1;
          }
        }
        const geo = new THREE.BufferGeometry();
        for (const [name, at] of Object.entries(this.ground)) geo.setAttribute(name, at);
        geo.setIndex(new THREE.BufferAttribute(index, 1));
        geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(-HALF + (ti + 0.5) * TILE, 6, -HALF + (tj + 0.5) * TILE), TILE * 0.7072 + 14);
        const mesh = new THREE.Mesh(geo, this.terrainMaterial);
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        terrain.add(mesh);
      }
    }
    group.add(terrain);
    this.terrainMesh = terrain;
    if (this.plan?.info.closed) group.add(this._horizon());

    // Water: depth-tinted, animated, with surf along the coasts.
    this.heightTexture = this._heightTexture();
    const waterGeo = new THREE.PlaneGeometry(WORLD_SIZE * 10, WORLD_SIZE * 10, 1, 1); // reaches past the fog's far end
    waterGeo.rotateX(-Math.PI / 2);
    this.waterMaterial = waterMaterial(this.heightTexture);
    const water = new THREE.Mesh(waterGeo, this.waterMaterial);
    water.name = 'water';
    water.position.y = 0;
    water.receiveShadow = true;
    group.add(water);
    this.waterMesh = water;
    return group;
  }

  // Land beyond the edge of the map: coarse hills out to where the haze takes over.
  _horizon() {
    const lines = [];
    for (let v = HALF + 1500, d = 260; v > HALF; v -= d, d = Math.max(20, d * 0.72)) lines.push(-v);
    lines.push(-HALF, -HALF + 10);
    for (let v = -HALF + 20; v < HALF - 10; v += 10) lines.push(v);
    lines.push(...lines.filter((v) => v <= -HALF + 10).map((v) => -v).reverse());
    const M = lines.length, pos = new Float32Array(M * M * 3), col = new Float32Array(M * M * 3), index = [], c = new THREE.Color();
    for (let j = 0, k = 0; j < M; j++) {
      for (let i = 0; i < M; i++, k++) {
        const x = lines[i], z = lines[j], e = Math.max(Math.abs(x), Math.abs(z));
        if (e < HALF - 11) continue;
        const s = this.plan.sample(x, z, this.biomes);
        // tucked under the map's own ground where the two meet
        pos[k * 3] = x; pos[k * 3 + 1] = s.h - (e < HALF ? 3 : e < HALF + 1 ? 0.4 : 0); pos[k * 3 + 2] = z;
        this._tint(c, s.h, x, z, s.owner, s.other, s.mix);
        col[k * 3] = c.r; col[k * 3 + 1] = c.g; col[k * 3 + 2] = c.b;
        if (i < M - 1 && j < M - 1 && Math.max(Math.abs(lines[i + 1] + x), Math.abs(lines[j + 1] + z)) / 2 > HALF - 9) index.push(k, k + M, k + 1, k + M, k + M + 1, k + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setIndex(index);
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, this.terrainMaterial);
    mesh.name = 'horizon';
    return mesh;
  }

  // Heights packed in a texture for the water shader (depth colour and surf).
  _heightTexture() {
    const data = new Uint8Array(VERTS * VERTS * 4);
    for (let k = 0; k < VERTS * VERTS; k++) {
      data[k * 4] = heightByte(this.vHeights[k]);
      data[k * 4 + 3] = 255;
    }
    const tex = new THREE.DataTexture(data, VERTS, VERTS, THREE.RGBAFormat);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  }

  // Trees and rocks, placed by biome; buildings clear the spot they stand on.
  decorate(root, { density = GFX.p.decor } = {}) {
    const rng = makeRng(`decor:${this.seed}`);
    const kinds = { conifer: [], broad: [], palm: [], rock: [] };
    const tries = Math.floor(16000 * density * (WORLD_SIZE / 640) ** 2);
    let left = this.plan ? Math.floor(5200 * density * (WORLD_SIZE / 960)) : Infinity; // enough for a forest, not too many for a phone
    for (let n = 0; n < tries && left > 0; n++) {
      const x = rng.range(-HALF + 4, HALF - 4), z = rng.range(-HALF + 4, HALF - 4);
      const h = this.height(x, z);
      if (h < 2.4) continue;
      const own = this.ownerAt(x, z);
      const nat = this.nations[own] || this.nations[this._nearestNation(x, z)];
      const b = nat.biome;
      const slope = Math.hypot(this.height(x + 1.5, z) - h, this.height(x, z + 1.5) - h) / 1.5;
      if (Math.hypot(x - nat.home.x, z - nat.home.z) < 26) continue; // keep the capital square open
      const forest = this.noise.fbm(x * 0.022 + 7, z * 0.022 - 3, 3);
      if (slope > 0.7 || h > (b.snowline ?? 20) + 1) {
        if (rng.chance(0.12)) { left--; kinds.rock.push(x, h, z, rng.range(0.6, 2.2), rng.next() * 6.28); }
        continue;
      }
      if (rng.chance(0.03)) { left--; kinds.rock.push(x, h, z, rng.range(0.4, 1.4), rng.next() * 6.28); continue; }
      const dense = b === BIOMES.monsoon ? 0.02 : b === BIOMES.desert ? 0.34 : b === BIOMES.arid ? 0.22 : 0.08;
      if (forest < dense) continue;
      let kind;
      if (b === BIOMES.boreal) kind = 'conifer';
      else if (b === BIOMES.desert) { if (h > 4 || !rng.chance(0.5)) continue; kind = 'palm'; }
      else if (b === BIOMES.arid) kind = rng.chance(0.3) ? 'palm' : 'broad';
      else if (b === BIOMES.monsoon) kind = h < 3.4 && rng.chance(0.4) ? 'palm' : 'broad';
      else kind = h > 8 || rng.chance(0.35) ? 'conifer' : 'broad';
      left--;
      kinds[kind].push(x, h, z, rng.range(0.75, 1.35), rng.next() * 6.28);
    }
    this.decor = [];
    this.decorMaterials = [];
    const add = (kind, jitter) => {
      const list = kinds[kind], count = list.length / 5;
      if (!count) return;
      const leafy = kind !== 'rock';
      const material = new THREE.MeshLambertMaterial({ color: '#ffffff', vertexColors: true });
      material.onBeforeCompile = (shader) => {
        // mottled leaves, and crowns that stir in the wind
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uAtmosT;\nuniform float uStorm;\nvarying vec2 vLeaf;')
          .replace('#include <begin_vertex>', `#include <begin_vertex>
            { vec3 at = instanceMatrix[3].xyz; vLeaf = vec2(normalize(mat3(instanceMatrix) * normal).y, fract(sin(dot(at.xz, vec2(12.9898, 78.233))) * 43758.5453)); }
            ${leafy ? 'float wk = max(0.0, position.y - 1.2) * (0.02 + 0.05 * uStorm); vec3 wp = instanceMatrix[3].xyz; transformed.x += (sin(uAtmosT * 1.7 + wp.x * 0.12 + position.y) + uStorm * 0.8 * (1.0 + sin(uAtmosT * 5.3 + wp.x * 0.3))) * wk; transformed.z += cos(uAtmosT * 1.3 + wp.z * 0.15 + position.x) * wk;' : ''}`);
        shader.uniforms.uAtmosT = ATMOS.uAtmosT;
        withCloudShade(shader);
        shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vLeaf;').replace('#include <color_fragment>', `#include <color_fragment>
          ${kind === 'broad' ? LEAVES : ''}
          diffuseColor.rgb *= ${leafy ? '0.42 + 0.95' : '0.7 + 0.5'} * smoothstep(0.25, 0.75, texture2D(uCloudTex, vCloudW.xz * 0.62 + vCloudW.y * vec2(0.46, 0.34)).r * 0.6 + texture2D(uCloudTex, vCloudW.zx * 0.21 - vCloudW.y * 0.17).r * 0.4);
          ${kind === 'palm' ? '' : 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.68, 0.73, 0.8), smoothstep(0.3, 0.85, vLeaf.x) * smoothstep(1.15 - uSeason.x, 1.35 - uSeason.x, texture2D(uCloudTex, vCloudW.xz * 0.21 + vCloudW.y * 0.13).r + 0.18));'}`);
      };
      material.customProgramCacheKey = () => `decor-v4-${kind}`;
      this.decorMaterials.push(material);
      // one mesh per tile of the map, so forests out of view cost nothing
      const TILES = Math.round(WORLD_SIZE / 128), tiles = new Map();
      for (let k = 0; k < count; k++) {
        const key = Math.floor((list[k * 5] / WORLD_SIZE + 0.5) * TILES) * TILES + Math.floor((list[k * 5 + 2] / WORLD_SIZE + 0.5) * TILES);
        if (!tiles.has(key)) tiles.set(key, []);
        tiles.get(key).push(k);
      }
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), col = new THREE.Color();
      for (const ids of tiles.values()) {
        const mesh = new THREE.InstancedMesh(decorShape(kind, GFX.p.decor < 0.6 ? 1 : 0), material, ids.length);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const own = [];
        ids.forEach((k, i) => {
          const s = list[k * 5 + 3];
          for (let n = 0; n < 5; n++) own.push(list[k * 5 + n]);
          ps.set(list[k * 5], list[k * 5 + 1] - 0.2, list[k * 5 + 2]);
          q.setFromAxisAngle(UP, list[k * 5 + 4]);
          sc.set(s, s * (0.9 + ((k * 37) % 10) / 40), s);
          mesh.setMatrixAt(i, m4.compose(ps, q, sc));
          const j = (((k * 53) % 17) / 17 - 0.5) * jitter;
          mesh.setColorAt(i, col.setRGB(1 + j * 1.4, 1 + j * 0.8, 1 + j * 0.3));
        });
        mesh.instanceMatrix.needsUpdate = true;
        mesh.computeBoundingSphere();
        root.add(mesh);
        this.decor.push({ mesh, list: own, kind });
      }
    };
    add('conifer', 0.5); add('broad', 0.6); add('palm', 0.4); add('rock', 0.35);
  }

  // Far forests use the light shapes, and the farthest cast no shadow. Checked
  // a few times a second.
  decorDetail(camera) {
    if (!this.decor || GFX.p.decor < 0.6 || (this._decorN = (this._decorN || 0) + 1) % 12 !== 1) return;
    const near = 30 + GFX.p.decor * 30 + (GFX.p.post ? 40 : 0);
    for (const d of this.decor) {
      const s = d.mesh.boundingSphere, gap = s.center.distanceTo(camera.position) - s.radius, lod = gap > (d.lod ? near - 12 : near) ? 1 : 0;
      if (lod !== (d.lod || 0)) { d.lod = lod; d.mesh.geometry = decorShape(d.kind, lod); }
      d.mesh.castShadow = gap < 300;
    }
  }

  // Remove trees and rocks around a new building.
  clearDecor(x, z, r) {
    if (!this.decor) return;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (const { mesh, list } of this.decor) {
      let hit = false;
      for (let k = 0; k < list.length / 5; k++) {
        const size = list[k * 5 + 3];
        if (size > 0 && Math.hypot(list[k * 5] - x, list[k * 5 + 2] - z) < r + Math.min(7, size * 1.3)) {
          mesh.setMatrixAt(k, zero);
          hit = true;
        }
      }
      if (hit) mesh.instanceMatrix.needsUpdate = true;
    }
  }

  // The rings of waves the water shader draws (swell.js).
  setSwell(swell) {
    if (!this.waterMaterial) return;
    this.waterMaterial.userData.swell = swell;
    this.waterMaterial.needsUpdate = true;
  }

  update(dt) {
    if (this.waterMaterial?.userData.time) this.waterMaterial.userData.time.value += dt;
  }

  // Graphics quality changed: terrain and water rebuild with more or less detail.
  setQuality() {
    if (this.terrainMaterial) this.terrainMaterial.needsUpdate = true;
    if (this.waterMaterial) this.waterMaterial.needsUpdate = true;
  }

  dispose() {
    this.heightTexture?.dispose();
    for (const m of this.decorMaterials || []) m.dispose();
    this.terrainMaterial?.dispose();
    this.waterMaterial?.dispose();
  }

  _nearestNation(x, z) {
    let best = 0, bd = Infinity;
    for (const n of this.nations) { const d = (n.home.x - x) ** 2 + (n.home.z - z) ** 2; if (d < bd) { bd = d; best = n.index; } }
    return best;
  }

  // Ground colour at a height, blended with the neighbour's near a border.
  _tint(out, h, x, z, owner, other = -1, mix = 0) {
    const nat = this.nations[owner] || this.nations[this._nearestNation(x, z)];
    this._colour(out, _c1, h, nat.biome, x, z);
    if (other < 0 || this.nations[other].biome === nat.biome) return;
    const m = Math.max(0, Math.min(1, mix * 1.25 - 0.12 + this.noise.noise(x * 0.09, z * 0.09) * 0.3 * Math.min(1, mix * 4)));
    if (m > 0.01) { this._colour(_c2, _c1, h, this.nations[other].biome, x, z); out.lerp(_c2, m); }
  }

  _colour(out, tmp, h, b, x, z) {
    if (h < 0) {
      out.copy(SEA_FLOOR).lerp(tmp.set(b.beach), Math.max(0, 1 + h / 4) * 0.6);
      return;
    }
    const jitter = this.noise.noise(x * 0.15, z * 0.15) * 0.06;
    const snow = b.snowline ?? 20;
    if (h < 2.2) out.set(b.beach);
    else if (h < 7) out.set(b.low).lerp(tmp.set(b.mid), (h - 2.2) / 4.8);
    else if (h < snow) out.set(b.mid).lerp(tmp.set(b.high), Math.min(1, (h - 7) / (snow - 7)));
    else out.set(b.high).lerp(tmp.set(b.peak), Math.min(1, (h - snow) / 4));
    out.offsetHSL(0, 0, jitter);
  }

  // Colour of the dust there: a paler version of the ground (0 to 1 each).
  soilAt(x, z) {
    const h = this.height(x, z);
    const b = (this.nations[this.ownerAt(x, z)] || this.nations[this._nearestNation(x, z)]).biome;
    b.dust ||= {};
    const key = h < 2.2 ? 'beach' : h > (b.snowline ?? 20) ? 'peak' : 'low';
    return (b.dust[key] ||= (() => {
      const c = new THREE.Color(b[key]).lerp(new THREE.Color('#8d7355'), key === 'low' ? 0.82 : 0.25);
      return [c.r * 0.9 + 0.1, c.g * 0.9 + 0.1, c.b * 0.9 + 0.1];
    })());
  }

  // Small top-down image of the map for the Target Map.
  minimapImage(size = 128) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(size, size);
    const c = new THREE.Color(), tmp = new THREE.Color();
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const x = -HALF + ((i + 0.5) / size) * WORLD_SIZE, z = -HALF + ((j + 0.5) / size) * WORLD_SIZE;
      const h = this.height(x, z);
      if (h < 0) c.set('#1c5a70').lerp(tmp.set('#2f7f98'), Math.max(0, 1 + h / 6));
      else {
        const k = Math.round((z + HALF) / 2.5) * VERTS + Math.round((x + HALF) / 2.5);
        this._tint(c, h, x, z, this.vOwner[k], this.vOther[k], this.vMix[k]);
      }
      const k = (j * size + i) * 4;
      img.data[k] = c.r * 255; img.data[k + 1] = c.g * 255; img.data[k + 2] = c.b * 255; img.data[k + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    return canvas;
  }
}

// Patch a material so the fog-of-war texture darkens unexplored and unseen
// areas. The texture's red channel: 0 unexplored, ~0.5 explored, 1 visible.
export function applyFogOfWar(material, fogTexture) {
  const before = material.onBeforeCompile, beforeKey = Object.hasOwn(material, 'customProgramCacheKey') ? material.customProgramCacheKey : null;
  material.onBeforeCompile = (shader, renderer) => {
    if (before) before.call(material, shader, renderer);
    shader.uniforms.fowMap = { value: fogTexture };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFowUv;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec4 fowWorld = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        #else
          vec4 fowWorld = modelMatrix * vec4(transformed, 1.0);
        #endif
        vFowUv = (fowWorld.xz + ${HALF.toFixed(1)}) / ${WORLD_SIZE.toFixed(1)};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D fowMap;\nvarying vec2 vFowUv;')
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        // past the map's edge the open sea fades from the edge's state to a light haze
        vec2 fowEdge = clamp(vFowUv, 0.0, 1.0);
        float fowOut = length(vFowUv - fowEdge);
        float fowAt = texture2D(fowMap, fowEdge).r;
        float fow = mix(fowAt, max(fowAt, 0.6), smoothstep(0.0, 0.15, fowOut));
        vec3 fowTint = vec3(0.035, 0.05, 0.075);
        gl_FragColor.rgb = mix(fowTint, gl_FragColor.rgb, 0.16 + 0.84 * fow);`);
  };
  material.customProgramCacheKey = () => `fow-${WORLD_SIZE}-${material.type}-${beforeKey ? beforeKey() : before ? 'x' : 'o'}`;
  material.needsUpdate = true;
}

// ------------------------------------------------------------------ materials
const UP = new THREE.Vector3(0, 1, 0);

// Broad-leaved trees turn gold, orange and red in autumn, each in its own time.
const LEAVES = `{
            float gr = smoothstep(0.0, 0.05, diffuseColor.g - max(diffuseColor.r, diffuseColor.b));
            vec3 turned = mix(mix(vec3(0.62, 0.36, 0.05), vec3(0.52, 0.17, 0.04), smoothstep(0.3, 0.6, vLeaf.y)), vec3(0.4, 0.07, 0.04), smoothstep(0.75, 0.95, vLeaf.y));
            diffuseColor.rgb = mix(diffuseColor.rgb, turned * (0.5 + diffuseColor.g * 2.2), gr * uSeason.y * smoothstep(0.05, 0.2, vLeaf.y));
          }`;

const NOISE_GLSL = `
  float tHash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float tNoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(tHash(i), tHash(i + vec2(1.0, 0.0)), u.x), mix(tHash(i + vec2(0.0, 1.0)), tHash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float tFbm(vec2 p) { float v = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { v += a * tNoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return v; }
`;

// Terrain: vertex colours from the biomes, with patchy ground, dry and lush
// patches, layered rock on steep slopes, soft snow, wet sand at the waterline,
// light ripples (caustics) on the shallow sea floor, fine bumps and the
// shadows of passing clouds, all computed per pixel. Low quality skips the
// bumps.
function terrainMaterial() {
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0, envMapIntensity: 0.5 });
  material.onBeforeCompile = (shader) => {
    const detail = GFX.p.water > 1; // bump detail costs three noise sums a pixel: High and Ultra only
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vTerrWorld;\nvarying vec3 vTerrN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTerrWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvTerrN = normalize(mat3(modelMatrix) * objectNormal);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${detail ? '#define TERRAIN_DETAIL 1' : ''}\nvarying vec3 vTerrWorld;\nvarying vec3 vTerrN;\nfloat gPuddle = 0.0;\n${NOISE_GLSL}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(roughness - 0.25 * uSeason.w, 0.08, gPuddle);')
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          float h = vTerrWorld.y;
          vec2 p = vTerrWorld.xz;
          float slope = 1.0 - clamp(normalize(vTerrN).y, 0.0, 1.0);
          float n1 = tFbm(p * 0.045);
          float n2 = tNoise(p * 0.55);
          float n3 = tNoise(p * 3.1);
          float m1 = texture2D(uCloudTex, p * 0.0033 + vec2(0.5, 0.21)).r;
          float m2 = texture2D(uCloudTex, p * 0.017 + vec2(0.13, 0.77)).r;
          vec3 col = diffuseColor.rgb;
          if (h > 0.0) {
            col *= 0.8 + 0.4 * n1;
            // dry and lush patches
            col *= mix(vec3(1.1, 1.03, 0.82), vec3(0.86, 1.0, 0.9), smoothstep(0.3, 0.7, m1));
            col *= 0.9 + 0.2 * m2;
            col = mix(col, col * vec3(1.12, 1.03, 0.82), smoothstep(0.55, 0.8, tNoise(p * 0.11 + 3.0)) * 0.55);
            vec3 rock = mix(vec3(0.085, 0.075, 0.065), vec3(0.2, 0.18, 0.155), n2) * (0.8 + 0.4 * n3);
            rock *= 0.84 + 0.16 * sin(h * 2.3 + n2 * 2.5 + m2 * 4.0);
            float snowy = smoothstep(0.45, 0.7, dot(col, vec3(0.3, 0.5, 0.2)));
            float rk = max(smoothstep(0.16, 0.36, slope + (n2 - 0.5) * 0.16), snowy * smoothstep(0.07, 0.2, slope + (n2 - 0.5) * 0.1)) * smoothstep(1.4, 2.4, h);
            col = mix(col, col * vec3(0.8, 0.84, 0.9), snowy * (1.0 - rk));
            col = mix(col, mix(rock, col, 0.35), snowy * (1.0 - smoothstep(0.32, 0.6, m2 + n2 * 0.3)) * 0.6);
            col = mix(col, rock, rk);
            col = mix(vec3(dot(col, vec3(0.3, 0.59, 0.11))), col, 0.88);
            // the season: russet and gold in autumn, straw in a drought
            float green = smoothstep(0.0, 0.06, col.g - max(col.r * 0.96, col.b)) * (1.0 - rk);
            vec3 russet = mix(vec3(0.32, 0.17, 0.06), vec3(0.4, 0.29, 0.08), n2) * (0.7 + 0.6 * n1);
            col = mix(col, russet, uSeason.y * green * smoothstep(0.35, 0.62, m2 + (n1 - 0.5) * 0.5) * 0.75);
            col = mix(col, vec3(0.42, 0.34, 0.17) * (0.65 + 0.7 * n1), uSeason.z * smoothstep(0.0, 0.05, col.g - col.b) * (1.0 - rk) * smoothstep(0.7, 0.35, m2) * 0.7);
            // snow settles on flat ground first, less on warm sand
            float sand = smoothstep(0.1, 0.24, diffuseColor.r - diffuseColor.b);
            float lies = uSeason.x * (1.0 - sand * 0.55) + clamp(h - 8.0, 0.0, 12.0) * 0.02 * uSeason.x;
            float white = smoothstep(1.02 - lies, 1.2 - lies, m2 * 0.55 + n1 * 0.35 + n2 * 0.12 + 0.12) * (1.0 - smoothstep(0.2, 0.42, slope)) * smoothstep(0.5, 1.6, h);
            col = mix(col, vec3(0.66, 0.71, 0.78) * (0.92 + 0.12 * n3), white * 0.95);
            // rain darkens the ground and stands in puddles
            float soak = uSeason.w * (1.0 - white);
            gPuddle = soak * smoothstep(0.7, 0.9, tNoise(p * 0.34 + 9.0) + (n2 - 0.5) * 0.35 + (m2 - 0.5) * 0.3) * (1.0 - smoothstep(0.015, 0.05, slope)) * smoothstep(1.2, 2.0, h);
            col *= 1.0 - 0.32 * soak;
            col = mix(col, col * 0.4 + vec3(0.05, 0.065, 0.08), gPuddle * 0.8);
            col = mix(col, col * 0.62, (1.0 - smoothstep(0.0, 1.1, h)) * 0.7);
          } else {
            col *= 0.75 + 0.35 * n2;
            // sunlight rippling on the shallow sea floor
            float t = uAtmosT;
            float c1 = texture2D(uCloudTex, p * 0.045 + vec2(t * 0.011, t * 0.007)).r;
            float c2 = texture2D(uCloudTex, p * 0.052 - vec2(t * 0.009, -t * 0.012)).r;
            float caust = 1.0 - smoothstep(0.0, 0.07, abs(c1 - c2));
            col += vec3(0.55, 0.75, 0.7) * caust * 0.22 * smoothstep(-7.0, -0.6, h) * (1.0 - smoothstep(-0.6, 0.0, h)) * cloudShade(vTerrWorld);
          }
          col *= 0.95 + 0.1 * n3;
          diffuseColor.rgb = col;
        }`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        #ifdef TERRAIN_DETAIL
        {
          vec2 p = vTerrWorld.xz * 0.26;
          float e = 0.12;
          float b0 = tFbm(p);
          vec2 g = vec2(tFbm(p + vec2(e, 0.0)) - b0, tFbm(p + vec2(0.0, e)) - b0) / e;
          float amp = 0.32 * smoothstep(-0.5, 1.5, vTerrWorld.y) * (1.0 - gPuddle);
          vec3 nW = normalize(normalize(vTerrN) - vec3(g.x, 0.0, g.y) * amp);
          normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
        }
        #endif`);
    withCloudShade(shader, 'vTerrWorld');
  };
  material.customProgramCacheKey = () => `terrain-v5-${GFX.p.water > 1 ? 1 : 0}`;
  return material;
}

// Water: deep blue offshore, turquoise in the shallows, waves that move,
// sky reflections, glittering sun, whitecaps out at sea, lacy surf along the
// shore and the shadows of passing clouds. Low quality skips the fine detail.
function waterMaterial(heightTex) {
  const material = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.1, metalness: 0.02, transparent: true, envMapIntensity: 1.1 });
  const time = { value: 0 };
  material.userData.time = time;
  material.onBeforeCompile = (shader) => {
    const detail = GFX.p.water;
    shader.uniforms.uTime = time;
    shader.uniforms.uHeight = { value: heightTex };
    shader.uniforms.uSunDir = { value: SKY.sunDir };
    const swell = material.userData.swell;
    shader.uniforms.uRing = { value: swell?.view || Array.from({ length: 6 }, () => new THREE.Vector4()) };
    shader.uniforms.uChurn = { value: swell?.churn || Array.from({ length: 6 }, () => new THREE.Vector2(0, 1)) };
    shader.uniforms.uRings = swell?.count || { value: 0 };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWaterWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWaterWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n#define WATER_DETAIL ${detail}\nvarying vec3 vWaterWorld;\nuniform float uTime;\nuniform sampler2D uHeight;\nuniform vec3 uSunDir;\nuniform vec4 uRing[6];\nuniform vec2 uChurn[6];\nuniform int uRings;\nvec2 gRing = vec2(0.0);\nvec3 gWaterN = vec3(0.0, 1.0, 0.0);\n${NOISE_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 wUv = (vWaterWorld.xz + ${HALF.toFixed(1)}) / ${WORLD_SIZE.toFixed(1)};
        float inside = step(0.0, wUv.x) * step(wUv.x, 1.0) * step(0.0, wUv.y) * step(wUv.y, 1.0);
        float floorH = mix(-24.0, texture2D(uHeight, clamp(wUv, 0.0, 1.0)).r * 64.0 - 24.0, inside);
        float depth = max(0.0, -floorH);
        float shallow = 1.0 - smoothstep(0.0, 9.0, depth);
        vec3 deep = vec3(0.012, 0.095, 0.19);
        vec3 mid = vec3(0.03, 0.27, 0.36);
        vec3 lagoon = vec3(0.12, 0.56, 0.55);
        vec3 wcol = mix(deep, mid, smoothstep(0.0, 0.7, shallow));
        wcol = mix(wcol, lagoon, smoothstep(0.55, 1.0, shallow));
        float fn = tNoise(vWaterWorld.xz * 0.35 + vec2(uTime * 0.6, uTime * 0.25));
        float band = sin(depth * 5.5 - uTime * 2.2 + fn * 5.0) * 0.5 + 0.5;
        float surf = (1.0 - smoothstep(0.0, 1.4, depth)) * (0.45 + 0.55 * band) * step(0.02, depth + 0.02);
        float foam = 0.0;
        float near = 1.0 - smoothstep(140.0, 380.0, length(cameraPosition - vWaterWorld));
        #if WATER_DETAIL > 0
          // lacy surf and whitecaps out at sea
          float lace = texture2D(uCloudTex, vWaterWorld.xz * 0.06 + vec2(uTime * 0.012, -uTime * 0.008)).r;
          surf *= smoothstep(0.25, 0.6, lace + band * 0.25);
          float caps = smoothstep(0.72 - 0.2 * uStorm, 0.86 - 0.12 * uStorm, texture2D(uCloudTex, vWaterWorld.xz * 0.009 + vec2(uTime * 0.0045, -uTime * 0.003)).r);
          float broken = mix(0.35, smoothstep(0.55, 0.8, tNoise(vWaterWorld.xz * 0.3 + vec2(uTime * 0.5, uTime * 0.3))), near);
          broken = mix(broken, smoothstep(0.5, 0.62, texture2D(uCloudTex, vec2(dot(vWaterWorld.xz, vec2(0.94, 0.33)) * 0.05 - uTime * 0.03, dot(vWaterWorld.xz, vec2(-0.33, 0.94)) * 0.014)).r), uStorm); // crests torn off by the wind
          foam = caps * broken * (1.0 - shallow) * mix(0.18 + 0.2 * uStorm, 0.4 + 0.05 * uStorm, near) * mix(1.0, 0.35 + 0.9 * tNoise(vWaterWorld.xz * 0.9 + uTime * 0.7), uStorm);
        #endif
        // rings of waves from explosions, with foam on their crests, and the
        // white, churned water where they went off
        float torn = 0.0;
        for (int i = 0; i < 6; i++) {
          if (i >= uRings) break;
          vec2 off = vWaterWorld.xz - uRing[i].xy;
          float d = length(off) + 0.01, s = d - 12.0 * uRing[i].z, env = exp(-s * s / 225.0) * uRing[i].w / (1.0 + d / 55.0);
          gRing -= off / d * sin(s * 0.4189) * env * 0.42;
          torn += smoothstep(0.35, 1.5, env * cos(s * 0.4189)) * (0.3 + 0.7 * smoothstep(0.3, 0.7, tNoise(vWaterWorld.xz * 0.62 + uTime * 0.4) * 0.5 + tNoise(vWaterWorld.xz * 1.9) * 0.5)) * 0.7;
          float edge = d + (tNoise(vWaterWorld.xz * 0.23 + float(i) * 7.0) - 0.5) * uChurn[i].x * 0.9;
          float inner = 1.0 - smoothstep(uChurn[i].x * 0.35, max(0.1, uChurn[i].x), edge);
          torn += inner * uChurn[i].y * smoothstep(0.66 - 0.36 * uChurn[i].y, 0.86, tNoise(vWaterWorld.xz * 1.5 + vec2(uTime * 0.25, float(i))) * 0.55 + tNoise(vWaterWorld.xz * 0.3 - uTime * 0.08) * 0.5) * 0.8;
          wcol = mix(wcol, vec3(0.27, 0.25, 0.18), inner * uChurn[i].y * smoothstep(0.35, 1.0, shallow) * 0.6);
          wcol = mix(wcol, vec3(0.16, 0.47, 0.5), inner * uChurn[i].y * (1.0 - shallow) * 0.5);
        }
        foam += min(torn, 0.95);
        wcol = mix(wcol, vec3(dot(wcol, vec3(0.3, 0.5, 0.2))) * vec3(0.72, 0.86, 0.92), uGloom * 0.55);
        wcol *= 0.92 + 0.16 * tFbm(vWaterWorld.xz * 0.02 + vec2(uTime * 0.01, 0.0));
        diffuseColor.rgb = mix(wcol, vec3(0.95, 0.97, 1.0), clamp(surf * 0.85 + foam, 0.0, 1.0));
        diffuseColor.a = mix(1.0, 0.5, shallow) + surf * 0.4 + foam;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        {
          // a few travelling swells plus fine ripples
          vec2 p = vWaterWorld.xz;
          float t = uTime;
          vec2 g = vec2(0.0);
          vec2 d1 = normalize(vec2(1.0, 0.35)), d2 = normalize(vec2(-0.45, 1.0)), d3 = normalize(vec2(0.8, -0.6)), d4 = normalize(vec2(-1.0, -0.2));
          // bent and strengthened by slow noise so they never line up as a grid;
          // each swell fades out where it would be finer than a pixel
          float w1 = tNoise(p * 0.011 + vec2(t * 0.012, 0.0)), w2 = tNoise(p * 0.019 - vec2(0.0, t * 0.015));
          vec4 ph = vec4(dot(d1, p) * 0.16 + w1 * 9.0 - t * 1.1, dot(d2, p) * 0.23 + w2 * 10.0 - t * 1.4, dot(d3, p) * 0.41 + w1 * 14.0 - t * 1.9, dot(d4, p) * 0.67 + w2 * 16.0 - t * 2.5);
          vec4 amp = vec4(0.0352, 0.0368, 0.0328, 0.0335) * (1.0 - smoothstep(vec4(0.35), vec4(1.5), fwidth(ph)));
          amp *= vec4(w2, w1, w2, w1) * 1.5 + 0.2;
          vec4 sw = cos(ph) * amp * (1.0 + 1.4 * uStorm);
          g += d1 * sw.x + d2 * sw.y + d3 * sw.z + d4 * sw.w;
          float nearW = 1.0 - smoothstep(140.0, 380.0, length(cameraPosition - vWaterWorld));
          #if WATER_DETAIL > 0
            float e = 0.3;
            vec2 q = p * 0.55 + vec2(t * 0.35, -t * 0.22);
            float a0 = tNoise(q);
            g += vec2(tNoise(q + vec2(e, 0.0)) - a0, tNoise(q + vec2(0.0, e)) - a0) / e * 0.06 * (0.35 + 0.65 * nearW);
          #endif
          #if WATER_DETAIL > 1
            vec2 q2 = p * 1.7 + vec2(-t * 0.6, t * 0.45);
            float b0 = tNoise(q2);
            g += vec2(tNoise(q2 + vec2(0.2, 0.0)) - b0, tNoise(q2 + vec2(0.0, 0.2)) - b0) / 0.2 * 0.025 * nearW;
          #endif
            g += gRing;
            vec3 nW = normalize(vec3(-g.x, 1.0, -g.y));
          gWaterN = nW;
          normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
        }`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if WATER_DETAIL > 0
        {
          // glitter where the sun's reflection meets the ripples
          vec3 V = normalize(cameraPosition - vWaterWorld);
          vec3 R = reflect(-V, gWaterN);
          float sp = pow(max(dot(R, uSunDir), 0.0), mix(260.0, 900.0, near));
          reflectedLight.directSpecular += vec3(1.0, 0.9, 0.72) * sp * (1.0 - uGloom) * mix(1.5, 6.0, near) * (1.0 - clamp(surf + foam, 0.0, 1.0));
        }
        #endif`);
    withCloudShade(shader, 'vWaterWorld');
  };
  material.customProgramCacheKey = () => `water-v8-${WORLD_SIZE}-${GFX.p.water}`;
  return material;
}

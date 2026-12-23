// Procedural world: one territory per nation (continent, peninsula, island
// or archipelago, shaped by Real Mode stats), seas between them, optional land
// bridges, plus the grids used for path-finding, ownership and fog of war.

import * as THREE from 'three';
import { makeNoise, makeRng } from '../util/rng.js';
import { GFX } from './gfx.js';
import { ATMOS, SKY, withCloudShade } from './scene.js';
import { decorShape } from './decor.js';

export const WORLD_SIZE = 640;
export const GRID = 128; // path-finding / fog grid
export const CELL = WORLD_SIZE / GRID;
const VERTS = 257; // terrain mesh resolution (2.5 m between vertices)
const HALF = WORLD_SIZE / 2;

const BIOMES = {
  temperate: { beach: '#d9c793', low: '#6c9a45', mid: '#4b7a33', high: '#7d776a', peak: '#dfe3e6', hills: 1 },
  boreal: { beach: '#b8b6a2', low: '#5b7a5c', mid: '#3e5f48', high: '#8d968c', peak: '#e6eaec', hills: 1.2, snowline: 9 },
  desert: { beach: '#ead39b', low: '#dcbc7c', mid: '#cfa565', high: '#a87a4f', peak: '#c9a27a', hills: 0.6 },
  arid: { beach: '#dccb9a', low: '#a7a25a', mid: '#8b8a4a', high: '#8a6f55', peak: '#d9d4cc', hills: 0.9 },
  monsoon: { beach: '#d9c793', low: '#4f9a3f', mid: '#357a32', high: '#6c6a58', peak: '#e9ece8', hills: 0.85 },
};
const SEA_FLOOR = new THREE.Color('#2c5966');

const LAND_LINKED = new Set(['continental', 'boreal', 'desert']);

export class World {
  // players: [{ nation, profile }]
  constructor({ players, seed, mode }) {
    this.seed = seed;
    this.mode = mode;
    const rng = makeRng(`world:${seed}`);
    this.noise = makeNoise(`terrain:${seed}`);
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
    for (let j = 0; j < VERTS; j++) {
      for (let i = 0; i < VERTS; i++) {
        const x = -HALF + (i / (VERTS - 1)) * WORLD_SIZE;
        const z = -HALF + (j / (VERTS - 1)) * WORLD_SIZE;
        const s = this._sample(x, z);
        this.vHeights[j * VERTS + i] = s.h;
        this.vOwner[j * VERTS + i] = s.owner;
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
        this.passSea[k] = h < -1.5 && Math.max(Math.abs(x), Math.abs(z)) < HALF - 6 ? 1 : 0;
      }
    }
    // Distance (in cells) from every sea cell to the nearest non-sea cell.
    // Ships plan routes through open water and keep clear of headlands.
    this.seaClear = new Uint8Array(N);
    const queue = new Int32Array(N);
    let head = 0, tail = 0;
    for (let k = 0; k < N; k++) {
      if (!this.passSea[k]) { this.seaClear[k] = 0; queue[tail++] = k; } else this.seaClear[k] = 255;
    }
    while (head < tail) {
      const k = queue[head++];
      const ci = k % GRID, cj = (k / GRID) | 0, d = this.seaClear[k] + 1;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        const ni = ci + di, nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= GRID || nj >= GRID) continue;
        const nk = nj * GRID + ni;
        if (this.seaClear[nk] > d) { this.seaClear[nk] = d; queue[tail++] = nk; }
      }
    }
    this.seaWide = new Uint8Array(N);
    for (let k = 0; k < N; k++) this.seaWide[k] = this.seaClear[k] >= 3 ? 1 : 0;
  }

  cellCentre(i, j) { return { x: -HALF + (i + 0.5) * CELL, z: -HALF + (j + 0.5) * CELL }; }
  cellOf(x, z) {
    return {
      i: Math.max(0, Math.min(GRID - 1, Math.floor((x + HALF) / CELL))),
      j: Math.max(0, Math.min(GRID - 1, Math.floor((z + HALF) / CELL))),
    };
  }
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

  // Grid line-of-sight for a domain (used to straighten paths). With `wide`,
  // the middle of the segment must also stay in open water, so ships don't
  // cut across headlands; the ends may touch the coast.
  _clear(pass, a, b, wide = null) {
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.ceil(len / (CELL * 0.5));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const { i, j } = this.cellOf(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
      const k = j * GRID + i;
      if (!pass[k]) return false;
      if (wide && !wide[k] && t * len > CELL * 3 && (1 - t) * len > CELL * 3) return false;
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
    const sea = domain === 'sea';
    const wide = sea ? this.seaWide : null;
    const goal = this.nearestPassable(to.x, to.z, domain);
    const start = this.nearestPassable(from.x, from.z, domain, 10);
    if (!goal || !start) return null;
    if (this._clear(pass, start, goal, wide)) return [goal];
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
    while (heap.length && iter++ < 40000) {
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
        let cost = gScore[k] + (di && dj ? 1.414 : 1);
        if (sea) { const c = this.seaClear[nk]; if (c <= 1) cost += 2.5; else if (c === 2) cost += 0.8; }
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
      for (let t = cells.length - 1; t > idx; t--) if (this._clear(pass, anchor, cells[t], wide)) { far = t; break; }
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

  // A nuclear crater: a round bowl with a raised, scorched rim. Land stays
  // land (the bowl never dips below the waterline), so routes are unchanged.
  crater(x, z, r) {
    const geo = this.terrainMesh?.geometry;
    const pos = geo?.attributes.position, col = geo?.attributes.color;
    const step = WORLD_SIZE / (VERTS - 1);
    const reach = r * 1.6;
    const i0 = Math.max(0, Math.floor((x - reach + HALF) / step)), i1 = Math.min(VERTS - 1, Math.ceil((x + reach + HALF) / step));
    const j0 = Math.max(0, Math.floor((z - reach + HALF) / step)), j1 = Math.min(VERTS - 1, Math.ceil((z + reach + HALF) / step));
    let changed = false;
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const vx = -HALF + i * step, vz = -HALF + j * step;
        const d = Math.hypot(vx - x, vz - z);
        if (d > reach) continue;
        const k = j * VERTS + i;
        const h = this.vHeights[k];
        if (h <= 0.9) continue;
        let nh, dark;
        if (d < r) {
          const bowl = Math.sqrt(1 - (d / r) ** 2);
          nh = Math.max(0.78, h - r * 0.32 * bowl);
          dark = 0.42 + 0.18 * (d / r);
        } else {
          const t = (d - r) / (reach - r);
          nh = h + r * 0.1 * Math.sin(Math.PI * Math.min(1, t * 1.4)) * (1 - t);
          dark = 0.6 + 0.4 * t;
        }
        this.vHeights[k] = nh;
        if (pos) { pos.setY(k, nh); col.setXYZ(k, col.getX(k) * dark, col.getY(k) * dark, col.getZ(k) * dark); }
        changed = true;
      }
    }
    if (!changed) return;
    if (pos) { pos.needsUpdate = true; col.needsUpdate = true; geo.computeVertexNormals(); geo.computeBoundingSphere(); }
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
      const c = this.cellCentre(i, j);
      if (Math.abs(c.x - x) < reach + CELL && Math.abs(c.z - z) < reach + CELL) this.cellH[j * GRID + i] = this.height(c.x, c.z);
    }
    this.clearDecor?.(x, z, reach);
  }

  // ---------------------------------------------------------------- render
  buildMesh() {
    const group = new THREE.Group();
    const geo = new THREE.PlaneGeometry(WORLD_SIZE, WORLD_SIZE, VERTS - 1, VERTS - 1);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    const tmp = new THREE.Color();
    for (let k = 0; k < pos.count; k++) {
      const i = k % VERTS, j = Math.floor(k / VERTS);
      const h = this.vHeights[j * VERTS + i];
      pos.setY(k, h);
      const own = this.vOwner[j * VERTS + i];
      const biome = (this.nations[own] || this.nations[this._nearestNation(pos.getX(k), pos.getZ(k))]).biome;
      this._colour(c, tmp, h, biome, pos.getX(k), pos.getZ(k));
      colors[k * 3] = c.r; colors[k * 3 + 1] = c.g; colors[k * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    this.terrainMaterial = terrainMaterial();
    const terrain = new THREE.Mesh(geo, this.terrainMaterial);
    terrain.name = 'terrain';
    terrain.receiveShadow = true;
    group.add(terrain);
    this.terrainMesh = terrain;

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

  // Heights packed in a texture for the water shader (depth colour and surf).
  _heightTexture() {
    const data = new Uint8Array(VERTS * VERTS * 4);
    for (let k = 0; k < VERTS * VERTS; k++) {
      const h = this.vHeights[k];
      data[k * 4] = Math.round(Math.max(0, Math.min(1, (h + 24) / 64)) * 255);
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
    const tries = Math.floor(16000 * density);
    for (let n = 0; n < tries; n++) {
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
        if (rng.chance(0.12)) kinds.rock.push(x, h, z, rng.range(0.6, 2.2), rng.next() * 6.28);
        continue;
      }
      if (rng.chance(0.03)) { kinds.rock.push(x, h, z, rng.range(0.4, 1.4), rng.next() * 6.28); continue; }
      const dense = b === BIOMES.monsoon ? 0.02 : b === BIOMES.desert ? 0.34 : b === BIOMES.arid ? 0.22 : 0.08;
      if (forest < dense) continue;
      let kind;
      if (b === BIOMES.boreal) kind = 'conifer';
      else if (b === BIOMES.desert) { if (h > 4 || !rng.chance(0.5)) continue; kind = 'palm'; }
      else if (b === BIOMES.arid) kind = rng.chance(0.3) ? 'palm' : 'broad';
      else if (b === BIOMES.monsoon) kind = h < 3.4 && rng.chance(0.4) ? 'palm' : 'broad';
      else kind = h > 8 || rng.chance(0.35) ? 'conifer' : 'broad';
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
        shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uAtmosT;')
          .replace('#include <begin_vertex>', `#include <begin_vertex>
            ${leafy ? 'float wk = max(0.0, position.y - 1.2) * 0.02; vec3 wp = instanceMatrix[3].xyz; transformed.x += sin(uAtmosT * 1.7 + wp.x * 0.12 + position.y) * wk; transformed.z += cos(uAtmosT * 1.3 + wp.z * 0.15 + position.x) * wk;' : ''}`);
        shader.uniforms.uAtmosT = ATMOS.uAtmosT;
        withCloudShade(shader);
        shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
          diffuseColor.rgb *= ${leafy ? '0.42 + 0.95' : '0.7 + 0.5'} * smoothstep(0.25, 0.75, texture2D(uCloudTex, vCloudW.xz * 0.62 + vCloudW.y * vec2(0.46, 0.34)).r * 0.6 + texture2D(uCloudTex, vCloudW.zx * 0.21 - vCloudW.y * 0.17).r * 0.4);`);
      };
      material.customProgramCacheKey = () => `decor-v3-${leafy}`;
      this.decorMaterials.push(material);
      // one mesh per tile of the map, so forests out of view cost nothing
      const TILES = 5, tiles = new Map();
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
        this.decor.push({ mesh, list: own });
      }
    };
    add('conifer', 0.5); add('broad', 0.6); add('palm', 0.4); add('rock', 0.35);
  }

  // Remove trees and rocks around a new building.
  clearDecor(x, z, r) {
    if (!this.decor) return;
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    const r2 = r * r;
    for (const { mesh, list } of this.decor) {
      let hit = false;
      for (let k = 0; k < list.length / 5; k++) {
        if ((list[k * 5] - x) ** 2 + (list[k * 5 + 2] - z) ** 2 < r2 && list[k * 5 + 3] > 0) {
          mesh.setMatrixAt(k, zero);
          hit = true;
        }
      }
      if (hit) mesh.instanceMatrix.needsUpdate = true;
    }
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
        const own = this.ownerAt(x, z);
        this._colour(c, tmp, h, (this.nations[own] || this.nations[this._nearestNation(x, z)]).biome, x, z);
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
  const before = material.onBeforeCompile;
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
  material.customProgramCacheKey = () => `fow-${material.type}-${before ? 'x' : 'o'}`;
  material.needsUpdate = true;
}

// ------------------------------------------------------------------ materials
const UP = new THREE.Vector3(0, 1, 0);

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
      .replace('#include <common>', `#include <common>\n${detail ? '#define TERRAIN_DETAIL 1' : ''}\nvarying vec3 vTerrWorld;\nvarying vec3 vTerrN;\n${NOISE_GLSL}`)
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
          float amp = 0.32 * smoothstep(-0.5, 1.5, vTerrWorld.y);
          vec3 nW = normalize(normalize(vTerrN) - vec3(g.x, 0.0, g.y) * amp);
          normal = normalize((viewMatrix * vec4(nW, 0.0)).xyz);
        }
        #endif`);
    withCloudShade(shader, 'vTerrWorld');
  };
  material.customProgramCacheKey = () => `terrain-v4-${GFX.p.water > 1 ? 1 : 0}`;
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
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWaterWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWaterWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n#define WATER_DETAIL ${detail}\nvarying vec3 vWaterWorld;\nuniform float uTime;\nuniform sampler2D uHeight;\nuniform vec3 uSunDir;\nvec3 gWaterN = vec3(0.0, 1.0, 0.0);\n${NOISE_GLSL}`)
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
          float caps = smoothstep(0.72, 0.86, texture2D(uCloudTex, vWaterWorld.xz * 0.009 + vec2(uTime * 0.0045, -uTime * 0.003)).r);
          float broken = mix(0.35, smoothstep(0.55, 0.8, tNoise(vWaterWorld.xz * 0.3 + vec2(uTime * 0.5, uTime * 0.3))), near);
          foam = caps * broken * (1.0 - shallow) * mix(0.18, 0.4, near);
        #endif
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
          vec4 sw = cos(ph) * amp;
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
          reflectedLight.directSpecular += vec3(1.0, 0.9, 0.72) * sp * mix(1.5, 6.0, near) * (1.0 - clamp(surf + foam, 0.0, 1.0));
        }
        #endif`);
    withCloudShade(shader, 'vWaterWorld');
  };
  material.customProgramCacheKey = () => `water-v6-${GFX.p.water}`;
  return material;
}

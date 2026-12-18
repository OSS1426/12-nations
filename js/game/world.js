// Procedural world: one territory per nation (continent, peninsula, island
// or archipelago, shaped by Real Mode stats), seas between them, optional land
// bridges, plus the grids used for path-finding, ownership and fog of war.

import * as THREE from 'three';
import { makeNoise, makeRng } from '../util/rng.js';

export const WORLD_SIZE = 640;
export const GRID = 128; // path-finding / fog grid
export const CELL = WORLD_SIZE / GRID;
const VERTS = 161; // terrain mesh resolution
const HALF = WORLD_SIZE / 2;

const BIOMES = {
  temperate: { beach: '#d9c793', low: '#6c9a45', mid: '#4b7a33', high: '#7d776a', peak: '#eef2f4', hills: 1 },
  boreal: { beach: '#b8b6a2', low: '#5b7a5c', mid: '#3e5f48', high: '#9aa59a', peak: '#f4f7f9', hills: 1.2, snowline: 9 },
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

  // Grid line-of-sight for a domain (used to straighten paths).
  _clear(pass, a, b) {
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (CELL * 0.5));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const { i, j } = this.cellOf(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
      if (!pass[j * GRID + i]) return false;
    }
    return true;
  }

  // A* path for ground or sea units. Returns world-space waypoints or null.
  findPath(from, to, domain) {
    const pass = this.passable(domain);
    if (!pass) return [{ x: to.x, z: to.z }];
    const goal = this.nearestPassable(to.x, to.z, domain);
    const start = this.nearestPassable(from.x, from.z, domain, 6);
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
    while (heap.length && iter++ < 20000) {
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
    this.terrainMaterial = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
    const terrain = new THREE.Mesh(geo, this.terrainMaterial);
    terrain.name = 'terrain';
    terrain.receiveShadow = true;
    group.add(terrain);
    this.terrainMesh = terrain;

    const waterGeo = new THREE.PlaneGeometry(WORLD_SIZE * 4, WORLD_SIZE * 4, 1, 1);
    waterGeo.rotateX(-Math.PI / 2);
    this.waterMaterial = new THREE.MeshPhongMaterial({ color: '#1f6f8b', transparent: true, opacity: 0.82, shininess: 80, specular: '#9fd3e6' });
    const water = new THREE.Mesh(waterGeo, this.waterMaterial);
    water.name = 'water';
    water.position.y = 0;
    group.add(water);
    this.waterMesh = water;
    return group;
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
  material.onBeforeCompile = (shader) => {
    shader.uniforms.fowMap = { value: fogTexture };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vFowUv;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvec4 fowWorld = modelMatrix * vec4(transformed, 1.0);\nvFowUv = (fowWorld.xz + ${HALF.toFixed(1)}) / ${WORLD_SIZE.toFixed(1)};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D fowMap;\nvarying vec2 vFowUv;')
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        float fowInside = step(0.0, vFowUv.x) * step(vFowUv.x, 1.0) * step(0.0, vFowUv.y) * step(vFowUv.y, 1.0);
        float fow = mix(0.0, texture2D(fowMap, vFowUv).r, fowInside);
        vec3 fowTint = vec3(0.05, 0.07, 0.10);
        gl_FragColor.rgb = mix(fowTint, gl_FragColor.rgb, 0.18 + 0.82 * fow);`);
  };
  material.needsUpdate = true;
}

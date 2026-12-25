// Battlefield generator. Every match draws its own map from the seed: how big
// it is, how land and sea are laid out, where the nations stand and whose land
// is whose. The same seed gives the same map on every device.
//
// Layouts:
//   seas       each nation on its own land (shaped by its Real Mode terrain),
//              land bridges between some neighbours
//   islands    every nation on an island or an archipelago
//   continent  one shared land with open sea all around it
//   inland     one shared land around an inland sea
//   strait     two lands, a winding strait between them (even player counts)
//   land       one shared land and no sea at all, only lakes: no navy

import { makeNoise, makeRng } from '../util/rng.js';

export const MAP_VERSION = 2; // 1: the 640 m maps of builds 1 to 9 (old saves, the intro, training)

export const LAYOUTS = {
  seas: { name: 'Lands across the sea', text: 'Every nation has its own land. Ships and aircraft carry the war across.', sea: true },
  islands: { name: 'Island chains', text: 'Islands everywhere: whoever rules the sea rules the war.', sea: true },
  continent: { name: 'The great continent', text: 'One shared land with open sea all around it.', sea: true, shared: true },
  inland: { name: 'The inland sea', text: 'One shared land around an inland sea.', sea: true, shared: true, closed: true },
  strait: { name: 'The strait', text: 'Two lands, divided by a winding strait.', sea: true, shared: true, closed: true },
  land: { name: 'One shared land', text: 'No sea at all: armour, aircraft and missiles decide this war.', sea: false, shared: true, closed: true },
};
const WEIGHTS = { seas: 3, islands: 1.5, continent: 2, inland: 1.6, strait: 1.6, land: 2.6 };

const LAND_LINKED = new Set(['continental', 'boreal', 'desert']);
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ss = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export function mapSize(n) { return n <= 3 ? 960 : n <= 5 ? 1120 : n <= 8 ? 1280 : 1440; }

export function pickLayout(seed, n) {
  const rng = makeRng(`layout:${seed}`);
  const list = Object.keys(WEIGHTS).filter((id) => id !== 'strait' || n % 2 === 0);
  let r = rng.next() * list.reduce((s, id) => s + WEIGHTS[id], 0);
  for (const id of list) { r -= WEIGHTS[id]; if (r <= 0) return id; }
  return 'seas';
}

export class MapPlan {
  // players: [{ profile }]
  constructor({ players, seed, mode, layout = null }) {
    const n = players.length;
    this.n = n;
    this.seed = seed;
    this.equal = mode === 'equal';
    this.layout = LAYOUTS[layout] ? layout : pickLayout(seed, n);
    this.info = LAYOUTS[this.layout];
    this.size = mapSize(n);
    this.half = this.size / 2;
    this.noise = makeNoise(`map2:${seed}`);
    const rng = makeRng(`map2:${seed}`);
    this.turn = rng.next() * TAU; // which way round the nations sit
    const k = this.size / 640;
    const L = this.layout, H = this.half;
    const ring = { seas: n <= 2 ? 0.58 : 0.66, islands: n <= 2 ? 0.58 : 0.66, continent: n <= 2 ? 0.48 : 0.56, inland: 0.69, strait: n <= 2 ? 0.5 : 0.6, land: n <= 2 ? 0.56 : 0.66 }[L] * H;
    const equalTerrain = L === 'islands' ? rng.pick(['island', 'archipelago']) : rng.pick(['island', 'continental', 'archipelago', 'peninsula']);
    this.nations = players.map((p, i) => {
      const angle = this.turn + Math.PI + (i / n) * TAU;
      // the edge of the map is square: homes on the diagonals may stand farther out
      const out = Math.min(1.12, 1 / Math.max(Math.abs(Math.cos(angle)), Math.abs(Math.sin(angle))));
      const R = ring * (this.equal ? 1 : 0.94 + (out - 1) * 0.9 + rng.range(-0.03, 0.03));
      const home = { x: Math.cos(angle) * R, z: Math.sin(angle) * R };
      const land = p.profile.stats.land;
      let terrain = this.equal ? equalTerrain : p.profile.terrain;
      if (L === 'islands' && !this.equal && terrain !== 'archipelago') terrain = rng.chance(0.5) ? 'island' : 'archipelago';
      return {
        index: i, home, terrain, toCentre: Math.atan2(-home.z, -home.x),
        radius: ((n <= 2 ? 72 : n <= 6 ? 54 : 46) + land * (n <= 2 ? 0.5 : 0.3)) * k * (L === 'islands' ? 1.06 : 1.2),
        pull: this.equal ? 1 : 0.86 + land * 0.0028, // how far its borders reach on shared land
        rngSeed: rng.int(1, 1e9),
      };
    });
    for (const nat of this.nations) this._coast(nat);

    this.bridges = [];
    if (L === 'seas') {
      const link = (a, b) => { if (LAND_LINKED.has(a.terrain) && LAND_LINKED.has(b.terrain)) this.bridges.push([a.home, b.home]); };
      if (n === 2) link(this.nations[0], this.nations[1]);
      else for (let i = 0; i < n; i++) link(this.nations[i], this.nations[(i + 1) % n]);
    }
    // the strait runs between two groups of neighbours
    this.cut = this.turn + Math.PI + (n / 2 - 0.5) / n * TAU;
    this.cutWidth = rng.range(46, 62) * Math.sqrt(k);
    this.seaR = rng.range(0.34, 0.42);
    this.lakes = rng.range(-0.62, -0.5);
  }

  // Extra pieces of land for islands, archipelagos and peninsulas.
  _coast(nat) {
    const r = makeRng(this.equal ? `sat2:${this.seed}` : `sat2:${this.seed}:${nat.index}`);
    nat.blobs = [];
    const add = (ang, dist, rad) => nat.blobs.push({ x: nat.home.x + Math.cos(nat.toCentre + ang) * dist, z: nat.home.z + Math.sin(nat.toCentre + ang) * dist, r: rad });
    if (nat.terrain === 'archipelago') {
      nat.mainScale = 0.78;
      for (let k = 0; k < 4; k++) add(-2.2 + k * 1.45 + r.range(-0.4, 0.4), nat.radius * r.range(0.98, 1.2), nat.radius * r.range(0.3, 0.44));
    } else if (nat.terrain === 'island') {
      nat.mainScale = 0.9;
      add(r.range(1.2, 2.4) * (r.chance(0.5) ? 1 : -1), nat.radius * 1.08, nat.radius * 0.38);
    } else if (nat.terrain === 'peninsula') {
      nat.mainScale = 0.84;
      add(r.range(-0.35, 0.35), nat.radius * 0.85, nat.radius * 0.5);
      add(r.range(-0.3, 0.3), nat.radius * 1.2, nat.radius * 0.34);
    } else nat.mainScale = 1;
  }

  // Equal Mode: the noise is read in a folded frame, so every nation gets the
  // same land, mirrored or turned.
  _fold(x, z) {
    if (!this.equal) return [x, z];
    const c = Math.cos(this.turn), s = Math.sin(this.turn);
    const u = x * c + z * s, v = z * c - x * s;
    if (this.n <= 2) return [Math.abs(u), v];
    const sector = TAU / this.n, r = Math.hypot(u, v);
    let a = (Math.atan2(v, u) - Math.PI) % sector;
    if (a < 0) a += sector;
    a = Math.min(a, sector - a);
    return [r * Math.cos(a), r * Math.sin(a)];
  }

  // -> { h, owner, other, mix, land }: height, whose land (-1 at sea), the
  // next nearest nation and how much of its look shows here (0 to 0.5).
  sample(x, z, biomes) {
    const N = this.noise, H = this.half, L = this.layout;
    const [fx, fz] = this._fold(x, z);
    // bent coordinates, so nothing lines up with the axes of the noise
    const nx = fx * 0.94 + fz * 0.34 + N.noise(fx * 0.012 + 5, fz * 0.012) * 24, nz = fz * 0.94 - fx * 0.34 + N.noise(fx * 0.012, fz * 0.012 + 9) * 24;
    const wob = N.fbm(nx * 0.0085, nz * 0.0085, 3);
    // the two nearest nations (by the reach of their borders)
    let a = null, b = null, da = Infinity, db = Infinity;
    for (const nat of this.nations) {
      const d = Math.hypot(x - nat.home.x, z - nat.home.z) / nat.pull;
      if (d < da) { b = a; db = da; a = nat; da = d; } else if (d < db) { b = nat; db = d; }
    }
    const edge = this.equal && this.n > 2 ? Math.hypot(x, z) / H : Math.max(Math.abs(x), Math.abs(z)) / H;
    let land, owner = a.index;
    if (L === 'seas' || L === 'islands') {
      land = -9;
      for (const nat of this.nations) {
        const own = this.equal ? 0 : nat.index * 17.3;
        const reach = nat.radius * 2.2;
        if (Math.abs(x - nat.home.x) > reach || Math.abs(z - nat.home.z) > reach) continue;
        const w = (own ? N.fbm(nx * 0.0085 + own, nz * 0.0085, 3) : wob) * 0.42;
        let v = 1 - Math.hypot(x - nat.home.x, z - nat.home.z) / (nat.radius * nat.mainScale) + w;
        for (const q of nat.blobs) v = Math.max(v, 1 - Math.hypot(x - q.x, z - q.z) / q.r + w * 0.8);
        if (v > land) { land = v; owner = nat.index; }
      }
      if (land < -1.2) land = -1.2 + wob * 0.2;
      for (const [p, q] of this.bridges) {
        const abx = q.x - p.x, abz = q.z - p.z;
        const t = clamp(((x - p.x) * abx + (z - p.z) * abz) / (abx * abx + abz * abz), 0, 1);
        const d = Math.hypot(x - p.x - abx * t + wob * 26 * Math.sin(t * Math.PI), z - p.z - abz * t);
        const v = 0.3 - d / ((30 + N.noise(nx * 0.015, nz * 0.015) * 12) * 2.2);
        if (v > land) { land = v; owner = a.index; }
      }
      // loose islands out at sea
      if (land < 0) { const isle = N.noise(nx * 0.011 + 90, nz * 0.011 - 40) - 0.76; if (isle > 0 && land < -0.35) { const v = isle * 3; if (v > 0) { land = v; owner = a.index; } } }
      if (edge > 0.84) land -= (edge - 0.84) * 4.5;
    } else if (L === 'continent') {
      const r = (Math.abs(x) ** 2.8 + Math.abs(z) ** 2.8) ** (1 / 2.8) / H;
      land = (0.795 - r) * 3.6 + wob * 0.42;
      if (edge > 0.88) land -= (edge - 0.88) * 6;
      const isle = N.noise(nx * 0.014 + 90, nz * 0.014 - 40) - 0.72;
      if (land < -0.3 && isle > 0 && edge < 0.93) land = isle * 2.5;
    } else if (L === 'inland') {
      land = (Math.hypot(x, z) / H - this.seaR) * 3.4 + wob * 0.4;
      const isle = N.noise(nx * 0.015 + 90, nz * 0.015 - 40) - 0.6;
      if (land < -0.4 && isle > 0) land = isle * 2;
    } else if (L === 'strait') {
      const c = Math.cos(this.cut), s = Math.sin(this.cut);
      const along = x * c + z * s, across = z * c - x * s;
      const bend = this.equal ? 0 : N.fbm(along * 0.006, 7.5, 2) * 70;
      const wide = 1 + 0.35 * N.noise(Math.abs(along) * 0.008, 31.5);
      land = (Math.abs(across - bend) - this.cutWidth * wide) / 80 + wob * 0.3;
    } else {
      land = 0.75 + wob * 0.3;
    }
    if (this.info.closed && land > 0) {
      // lakes, away from the capitals
      const lake = N.fbm(nx * 0.0078 - 60, nz * 0.0078 + 25, 2) - this.lakes;
      let far = Infinity;
      for (const q of this.nations) far = Math.min(far, Math.hypot(x - q.home.x, z - q.home.z));
      if (lake < 0 && far > 105 && edge < 0.93) land = Math.min(land, lake * 2.6 * ss(105, 150, far));
      else if (lake < 0.14 && far > 105) land = Math.min(land, 0.05 + lake * 5);
    }

    const A = this.nations[owner], ba = biomes[owner];
    const shared = this.info.shared;
    // near a border the two countries blend into each other
    let mix = 0, other = -1;
    if (b && shared) {
      const gap = (db - da) + N.fbm(x * 0.03 + 11, z * 0.03, 2) * 40;
      mix = 0.5 * (1 - ss(-10, 70, gap)); other = b.index;
    }
    if (land <= 0) {
      return { h: Math.max(-22, land * 40 - 1), owner: -1, other: -1, mix: 0, land };
    }
    const hills = ba.hills * (1 - mix) + (mix ? biomes[other].hills * mix : 0);
    const dHome = Math.hypot(x - A.home.x, z - A.home.z);
    const calm = ss(34, 96, dHome); // room to build round the capitol
    const range = ss(-0.02, 0.4, N.fbm(nx * 0.0052 + 31, nz * 0.0052 - 12, 2)); // where the mountain ranges are
    // rounded foothills rising to broken crests
    const ridge = 1 - Math.abs(N.fbm(nx * 0.0088 + 40, nz * 0.0088 + 40, 2));
    const rise = ss(0.5, 1, ridge) * range * calm * Math.min(1, land * 2);
    let crest = 0;
    if (rise > 0.01) crest = rise * (17 + 17 * rise + 15 * (1 - Math.abs(N.noise(nx * 0.031 - 7, nz * 0.031 + 3)) * 1.7) + 13 * N.fbm(nx * 0.06, nz * 0.06 + 21, 3));
    let h = 1.25 + Math.min(land, 0.9) * (shared ? 5.4 : 7) * hills
      + N.fbm(nx * 0.03, nz * 0.03, 4) * 4.4 * hills * Math.min(1, land * 3) * (0.45 + 0.55 * calm) + Math.max(0, crest) * 0.72 * hills;
    if (this.info.closed && edge > 0.9) { // mountains close the horizon
      const rim = ss(0.9, 1.03, edge) * Math.min(1, land * 2) * (1 - 0.6 * ss(1.3, 2, edge));
      h += rim * (13 + 12 * N.fbm(x * 0.021, z * 0.021, 3) + 9 * (1 - Math.abs(N.noise(x * 0.033, z * 0.033)) * 1.6));
    }
    if (h > 27) h = 27 + (h - 27) * 0.42; // aircraft clear every summit
    return { h: Math.max(0.95, h), owner, other, mix, land };
  }
}

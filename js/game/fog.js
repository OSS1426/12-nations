// Fog of war for one player. "visible" is recomputed from what that player's
// units and buildings can see; "explored" persists and is the basis of the
// Target Map. Radar does not lift fog: it only reveals contacts.

import * as THREE from 'three';
import { GRID, CELL, WORLD_SIZE } from './world.js';

const HALF = WORLD_SIZE / 2;

export class FogOfWar {
  constructor() {
    this.visible = new Uint8Array(GRID * GRID);
    this.explored = new Uint8Array(GRID * GRID);
    this.data = new Uint8Array(GRID * GRID * 4);
    this.texture = new THREE.DataTexture(this.data, GRID, GRID, THREE.RGBAFormat);
    this.texture.magFilter = THREE.LinearFilter;
    this.texture.minFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
    this.revealAll = false;
  }

  // sensors: [{x, z, v}] (v = eyesight radius)
  update(sensors) {
    const vis = this.visible;
    vis.fill(0);
    for (const s of sensors) {
      const r = s.v / CELL;
      const ci = (s.x + HALF) / CELL, cj = (s.z + HALF) / CELL;
      const i0 = Math.max(0, Math.floor(ci - r)), i1 = Math.min(GRID - 1, Math.ceil(ci + r));
      const j0 = Math.max(0, Math.floor(cj - r)), j1 = Math.min(GRID - 1, Math.ceil(cj + r));
      const r2 = r * r;
      for (let j = j0; j <= j1; j++) {
        const dj = j + 0.5 - cj;
        for (let i = i0; i <= i1; i++) {
          const di = i + 0.5 - ci;
          if (di * di + dj * dj <= r2) vis[j * GRID + i] = 1;
        }
      }
    }
    const ex = this.explored;
    const raw = this.raw || (this.raw = new Float32Array(GRID * GRID));
    for (let k = 0; k < vis.length; k++) {
      if (vis[k]) ex[k] = 1;
      raw[k] = this.revealAll ? 255 : vis[k] ? 255 : ex[k] ? 120 : 0;
    }
    // soften the cell edges with a small blur so the fog reads as haze
    const d = this.data;
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        let sum = 0, n = 0;
        for (let dj = -1; dj <= 1; dj++) {
          const jj = j + dj;
          if (jj < 0 || jj >= GRID) continue;
          for (let di = -1; di <= 1; di++) {
            const ii = i + di;
            if (ii < 0 || ii >= GRID) continue;
            const w = di || dj ? 1 : 2;
            sum += raw[jj * GRID + ii] * w; n += w;
          }
        }
        const v = sum / n, k = (j * GRID + i) * 4;
        d[k] = v; d[k + 1] = v; d[k + 2] = v; d[k + 3] = 255;
      }
    }
    this.texture.needsUpdate = true;
  }

  isVisible(x, z) {
    if (this.revealAll) return true;
    const i = Math.floor((x + HALF) / CELL), j = Math.floor((z + HALF) / CELL);
    if (i < 0 || j < 0 || i >= GRID || j >= GRID) return false;
    return this.visible[j * GRID + i] === 1;
  }

  isExplored(x, z) {
    const i = Math.floor((x + HALF) / CELL), j = Math.floor((z + HALF) / CELL);
    if (i < 0 || j < 0 || i >= GRID || j >= GRID) return false;
    return this.explored[j * GRID + i] === 1;
  }
}

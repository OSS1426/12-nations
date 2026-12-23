// Trees and rocks scattered over the land. One mesh per kind, with colours
// painted on the shape: bark, leaves darker inside the crown and lighter at
// the tips. lod 0: full shapes, 1: light shapes for low graphics.

import * as THREE from 'three';

function rng(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }
const mix = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const rgb = (hex) => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };

class Shape {
  constructor() { this.p = []; this.n = []; this.c = []; this.i = []; }
  v(p, n, c) { const l = Math.hypot(n[0], n[1], n[2]) || 1; this.p.push(...p); this.n.push(n[0] / l, n[1] / l, n[2] / l); this.c.push(...c); return this.p.length / 3 - 1; }
  tri(a, b, c) { this.i.push(a, b, c); }
  // a tapering, bending stem through the points [x, y, z, r]
  stem(pts, sides, lo, hi) {
    let prev = null;
    pts.forEach(([x, y, z, r], k) => {
      const ring = [];
      for (let i = 0; i < sides; i++) { const a = (i / sides) * 6.2832, c = Math.cos(a), s = Math.sin(a); ring.push(this.v([x + c * r, y, z + s * r], [c, 0.15, s], mix(lo, hi, k / (pts.length - 1)))); }
      if (prev) for (let i = 0; i < sides; i++) { const j = (i + 1) % sides; this.tri(prev[i], ring[i], prev[j]); this.tri(prev[j], ring[i], ring[j]); }
      prev = ring;
    });
  }
  // a lumpy ball; normals lean away from the middle of the whole crown
  blob(x, y, z, r, detail, rand, centre, dark, light, squash = 0.85, rough = 0.34) {
    const g = new THREE.IcosahedronGeometry(1, detail), q = g.attributes.position, seen = new Map();
    for (let t = 0; t < q.count; t += 3) {
      const f = [];
      for (let k = 0; k < 3; k++) {
        const key = `${q.getX(t + k).toFixed(3)},${q.getY(t + k).toFixed(3)},${q.getZ(t + k).toFixed(3)}`;
        if (!seen.has(key)) {
          const m = 1 - rough / 2 + rand() * rough, px = x + q.getX(t + k) * r * m, py = y + q.getY(t + k) * r * m * squash, pz = z + q.getZ(t + k) * r * m;
          const n = [q.getX(t + k) + (px - centre[0]) * 0.35, q.getY(t + k) + (py - centre[1]) * 0.35 + 0.25, q.getZ(t + k) + (pz - centre[2]) * 0.35];
          const up = Math.max(0, Math.min(1, (py - centre[1]) / centre[3] * 0.5 + 0.5 + q.getY(t + k) * 0.22));
          seen.set(key, this.v([px, py, pz], n, mix(dark, light, up * (0.8 + rand() * 0.2))));
        }
        f.push(seen.get(key));
      }
      this.tri(...f);
    }
    g.dispose();
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    return g;
  }
}

function conifer(lod) {
  const s = new Shape(), r = rng(11), tiers = lod ? 4 : 6, pts = lod ? 6 : 9;
  const dark = rgb('#142f1f'), mid = rgb('#2f6238'), tip = rgb('#5b8c4c');
  s.stem([[0, -0.3, 0, 0.3], [0, 1.6, 0, 0.2]], 5, rgb('#4a3524'), rgb('#5d452f'));
  for (let i = 0; i < tiers; i++) {
    const k = i / (tiers - 1), y = 1.0 + k * 3.9, R = 1.75 * (1 - k) ** 0.8 + 0.42, h = 1.45 - k * 0.35, turn = r() * 6;
    const top = s.v([0, y + h, 0], [0, 1, 0], mix(dark, mid, 0.35 + k * 0.5));
    const ring = [];
    for (let j = 0; j < pts * 2; j++) {
      const a = turn + (j / (pts * 2)) * 6.2832, out = j % 2 === 0, q = R * (out ? 0.92 + r() * 0.2 : 0.6 + r() * 0.08);
      ring.push(s.v([Math.cos(a) * q, y + (out ? -0.12 - r() * 0.16 : 0.2), Math.sin(a) * q], [Math.cos(a), 0.75, Math.sin(a)], out ? mix(mid, tip, 0.55 + r() * 0.45) : mix(dark, mid, 0.3)));
    }
    for (let j = 0; j < ring.length; j++) s.tri(top, ring[(j + 1) % ring.length], ring[j]);
  }
  return s.build();
}

function broad(lod) {
  const s = new Shape(), r = rng(23), dark = rgb('#1d3d18'), light = rgb('#84a850'), c = [0.1, 3.5, 0, 1.9];
  s.stem([[0, -0.3, 0, 0.36], [0.05, 1.1, 0, 0.22], [0.1, 2.6, 0.05, 0.15]], 5, rgb('#4b3826'), rgb('#6a5138'));
  const B = lod ? [[0, 3.3, 0, 1.6, 1], [0.7, 4.2, 0.3, 1.0, 0]] : [[0, 3.2, 0, 1.45, 1], [0.95, 3.5, 0.35, 0.98, 1], [-0.8, 3.55, 0.5, 0.95, 1], [-0.15, 3.35, -0.95, 0.95, 1], [0.2, 4.45, 0.05, 1.05, 1]];
  for (const [x, y, z, q, d] of B) s.blob(x, y, z, q, d, r, c, dark, light);
  return s.build();
}

function palm(lod) {
  const s = new Shape(), r = rng(37), n = lod ? 6 : 9, seg = lod ? 3 : 5, dark = rgb('#3a6524'), light = rgb('#94bb57');
  s.stem([[0, -0.3, 0, 0.28], [0.1, 1.2, 0, 0.19], [0.34, 2.7, 0, 0.16], [0.72, 4.3, 0, 0.14]], 5, rgb('#6f583f'), rgb('#a58a63'));
  if (!lod) s.blob(0.75, 4.2, 0, 0.26, 0, r, [0.75, 4.2, 0, 1], rgb('#5b3c20'), rgb('#7d5a30'));
  for (let f = 0; f < n; f++) {
    const a = (f / n) * 6.2832 + r() * 0.3, len = 2.1 + r() * 0.5, rise = 0.35 + r() * 0.5, c = Math.cos(a), q = Math.sin(a);
    let p = null;
    for (let k = 0; k <= seg; k++) {
      const u = k / seg, d = u * len, y = 4.35 + rise * Math.sin(u * 2.1) - u * u * 1.75, w = 0.36 * Math.sin(Math.min(1, u * 1.15 + 0.14) * 2.9) + 0.03, col = mix(dark, light, 0.35 + u * 0.6);
      const x = 0.74 + c * d, z = q * d, e = [];
      // both faces of the leaf, folded along the middle
      for (const side of [-1, 0, 1]) e.push(s.v([x - q * w * side, y - Math.abs(side) * w * 0.55, z + c * w * side], [-q * side * 0.6 + c * 0.2, 1, c * side * 0.6 + q * 0.2], side ? col : mix(dark, light, 0.75)));
      if (p) for (const [i, j] of [[0, 1], [1, 2]]) { s.tri(p[i], p[j], e[i]); s.tri(p[j], e[j], e[i]); s.tri(p[i], e[i], p[j]); s.tri(p[j], e[i], e[j]); }
      p = e;
    }
  }
  return s.build();
}

function rock(lod) {
  const s = new Shape(), r = rng(53);
  s.blob(0, 0.25, 0, 1, lod ? 0 : 1, r, [0, 0.2, 0, 0.8], rgb('#5c574f'), rgb('#a8a196'), 0.68, 0.42);
  if (!lod) s.blob(0.85, 0.05, 0.45, 0.42, 0, r, [0.85, 0, 0.45, 0.5], rgb('#5c574f'), rgb('#9b948a'), 0.7, 0.4);
  const g = s.build().toNonIndexed(); // hard edges
  g.computeVertexNormals();
  return g;
}

const cache = new Map();
export function decorShape(kind, lod) {
  const key = kind + lod;
  if (!cache.has(key)) cache.set(key, { conifer, broad, palm, rock }[kind](lod));
  return cache.get(key);
}

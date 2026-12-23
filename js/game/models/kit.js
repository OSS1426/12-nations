// Modelling kit: builds detailed meshes in code from bevelled boxes, extruded
// profiles, lofted hulls and fuselages, airfoil wings, lathes, pipes, wheels
// and lattice work. No files to download: a whole tank is a few hundred bytes
// of code, and every nation gets its own colours from one shared mesh.
//
// Models face +X, Y is up, and y = 0 is the ground (or the waterline).
// Every model is built twice: LOD 0 for close views and a light LOD 1.

import * as THREE from 'three';

const V3 = THREE.Vector3;
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new V3(1, 1, 1), _p = new V3();
const RAD = Math.PI / 180;

// ------------------------------------------------------------------- paint
// What a surface is made of. kind: 0 its own colour, 1 team colour, 2 camouflage
// pattern, 3 plain base tone of the camouflage. det: surface detail drawn by
// the shader (see surface.js).
export const DET = { none: 0, panel: 1, plates: 2, concrete: 3, brick: 4, ribs: 5, track: 6, windows: 7, soil: 8, wood: 9, asphalt: 10, hazard: 11, solar: 12, crops: 13, tiles: 14 };
const paints = new Map();
export function paint(hex, { rough = 0.6, metal = 0.1, kind = 0, det = 0, emis = 0, blink = 0, wear = 1 } = {}) {
  const key = `${hex}|${rough}|${metal}|${kind}|${det}|${emis}|${blink}|${wear}`;
  let p = paints.get(key);
  if (!p) {
    const c = new THREE.Color(hex);
    const srgb = c.getHex(THREE.SRGBColorSpace);
    p = { id: paints.size, r: (srgb >> 16) & 255, g: (srgb >> 8) & 255, b: srgb & 255, rough, metal, kind, det, emis, blink, wear };
    paints.set(key, p);
  }
  return p;
}

// ---------------------------------------------------------------- polygons
const area2 = (pts) => { let a = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; };
function inset(pts, d) {
  const n = pts.length, out = [];
  for (let i = 0; i < n; i++) {
    const a = pts[(i + n - 1) % n], b = pts[i], c = pts[(i + 1) % n];
    let e1x = b[0] - a[0], e1y = b[1] - a[1], e2x = c[0] - b[0], e2y = c[1] - b[1];
    const l1 = Math.hypot(e1x, e1y) || 1, l2 = Math.hypot(e2x, e2y) || 1;
    e1x /= l1; e1y /= l1; e2x /= l2; e2y /= l2;
    // inward normals of a counter-clockwise polygon
    let nx = -e1y - e2y, ny = e1x + e2x;
    const l = Math.hypot(nx, ny) || 1;
    nx /= l; ny /= l;
    const k = Math.max(0.35, nx * -e1y + ny * e1x);
    const m = Math.min(d / k, Math.min(l1, l2) * 0.48);
    out.push([b[0] + nx * m, b[1] + ny * m]);
  }
  return out;
}
export const circle = (r, n, phase = 0) => Array.from({ length: n }, (_, i) => [Math.cos(phase + (i / n) * Math.PI * 2) * r, Math.sin(phase + (i / n) * Math.PI * 2) * r]);

// ------------------------------------------------------------- mesh buffer
// Triangle soup with a paint and flags per triangle; welded at the end.
class Buffer {
  constructor() { this.pos = []; this.nor = []; this.pnt = []; this.edge = []; this.piv = []; this.uv = []; this.hasPiv = false; }
}

export class Kit {
  constructor({ lod = 0, tier = 2 } = {}) {
    this.lod = lod;
    this.hi = lod === 0;
    this.tier = tier;
    this.parts = [];
    this.meta = { muzzles: {}, spots: {}, ground: true, mud: true };
    this.m = new THREE.Matrix4();
    this.flip = false;
    this.wheelAt = null;
    this.uvAt = null;
    this._open('body', [0, 0, 0], [0, 0, 0], null, {});
  }

  _open(name, pos, rot, parent, opts) {
    const part = { name, pos, rot, parent, opts, buf: new Buffer(), cls: opts.cls || 'solid' };
    this.parts.push(part);
    this.cur = part;
    return part;
  }

  // A part that moves on its own: turret, gun, rotor, dish...
  part(name, pos, opts, fn) {
    const saveCur = this.cur, saveM = this.m, saveF = this.flip;
    const parent = opts.parent || (saveCur.name === 'body' ? null : saveCur.name);
    this._open(name, pos, opts.rot || [0, 0, 0], parent, opts);
    this.m = new THREE.Matrix4();
    this.flip = false;
    fn(this);
    this.cur = saveCur; this.m = saveM; this.flip = saveF;
    return this;
  }

  // Work in a moved, turned or scaled frame.
  at(pos, rot, fn, scale = null) {
    const save = this.m, sf = this.flip;
    _e.set((rot?.[0] || 0) * RAD, (rot?.[1] || 0) * RAD, (rot?.[2] || 0) * RAD);
    _q.setFromEuler(_e);
    if (scale == null) _s.set(1, 1, 1); else if (typeof scale === 'number') _s.setScalar(scale); else _s.set(...scale);
    this.m = save.clone().multiply(_m.compose(_p.set(...pos), _q, _s));
    this.flip = this.m.determinant() < 0;
    fn(this);
    this.m = save; this.flip = sf;
    return this;
  }

  // The same thing on both sides (mirrored across the centre line).
  mir(fn) {
    fn(1);
    const save = this.m, sf = this.flip;
    this.m = save.clone().scale(new V3(1, 1, -1));
    this.flip = !sf;
    fn(-1);
    this.m = save; this.flip = sf;
    return this;
  }

  // ---- triangles in, with smooth normals where the angle is below `crease`
  _emit(tris, paintOf, crease = 40, edges = null) {
    const n = tris.length / 9;
    if (!n) return;
    const fn = new Float32Array(n * 3), key = new Array(n * 3);
    const map = new Map();
    for (let t = 0; t < n; t++) {
      const o = t * 9;
      const ax = tris[o + 3] - tris[o], ay = tris[o + 4] - tris[o + 1], az = tris[o + 5] - tris[o + 2];
      const bx = tris[o + 6] - tris[o], by = tris[o + 7] - tris[o + 1], bz = tris[o + 8] - tris[o + 2];
      fn[t * 3] = ay * bz - az * by; fn[t * 3 + 1] = az * bx - ax * bz; fn[t * 3 + 2] = ax * by - ay * bx;
      for (let v = 0; v < 3; v++) {
        const k = `${Math.round(tris[o + v * 3] * 2000)},${Math.round(tris[o + v * 3 + 1] * 2000)},${Math.round(tris[o + v * 3 + 2] * 2000)}`;
        key[t * 3 + v] = k;
        const l = map.get(k);
        if (l) l.push(t); else map.set(k, [t]);
      }
    }
    const cos = Math.cos(crease * RAD);
    const B = this.cur.buf, M = this.m.elements, flip = this.flip;
    const nm = new THREE.Matrix3().getNormalMatrix(this.m).elements;
    const order = flip ? [0, 2, 1] : [0, 1, 2];
    for (let t = 0; t < n; t++) {
      const fx = fn[t * 3], fy = fn[t * 3 + 1], fz = fn[t * 3 + 2];
      const fl = Math.hypot(fx, fy, fz);
      if (fl < 1e-9) continue; // sliver
      const p = typeof paintOf === 'function' ? paintOf(t, tris, t * 9) : paintOf;
      if (!p) continue;
      for (const v of order) {
        const o = t * 9 + v * 3;
        const x = tris[o], y = tris[o + 1], z = tris[o + 2];
        let nx = 0, ny = 0, nz = 0;
        for (const q of map.get(key[t * 3 + v])) {
          const qx = fn[q * 3], qy = fn[q * 3 + 1], qz = fn[q * 3 + 2];
          const ql = Math.hypot(qx, qy, qz);
          if (ql < 1e-9) continue;
          if ((qx * fx + qy * fy + qz * fz) / (ql * fl) >= cos) { nx += qx; ny += qy; nz += qz; }
        }
        const X = M[0] * x + M[4] * y + M[8] * z + M[12], Y = M[1] * x + M[5] * y + M[9] * z + M[13], Z = M[2] * x + M[6] * y + M[10] * z + M[14];
        let NX = nm[0] * nx + nm[3] * ny + nm[6] * nz, NY = nm[1] * nx + nm[4] * ny + nm[7] * nz, NZ = nm[2] * nx + nm[5] * ny + nm[8] * nz;
        const nl = Math.hypot(NX, NY, NZ) || 1;
        B.pos.push(X, Y, Z); B.nor.push(NX / nl, NY / nl, NZ / nl);
        if (this.wheelAt) { B.hasPiv = true; B.piv.push(...this.wheelAt); } else B.piv.push(0, 0, 0);
        if (this.uvAt) { const uv = this.uvAt(x, y, z); B.piv[B.piv.length - 3] = uv[0]; B.piv[B.piv.length - 2] = uv[1]; B.piv[B.piv.length - 1] = -1; B.hasPiv = true; }
      }
      B.pnt.push(p);
      B.edge.push(edges ? edges[t] : 0);
    }
  }

  _quad(T, a, b, c, d) { T.push(...a, ...b, ...c, ...a, ...c, ...d); }

  // ---- shapes
  // Bevelled box standing on y. o: r rotation, b bevel, top [sx, sz] taper of the
  // top, shift [dx, dz] of the top, mid: y is the centre.
  box(w, h, d, p, x = 0, y = 0, z = 0, o = {}) {
    if (o.r || o.mid) return this.at([x, y + (o.mid ? 0 : h / 2), z], o.r || [0, 0, 0], () => this._box(w, h, d, p, 0, 0, 0, o));
    return this._box(w, h, d, p, x, y + h / 2, z, o);
  }
  _box(w, h, d, p, x, y, z, o) {
    const hw = w / 2, hh = h / 2, hd = d / 2;
    const [tx, tz] = o.top || [1, 1], [sx, sz] = o.shift || [0, 0];
    const b = this.hi && !o.flat ? Math.min(o.b ?? 0.05, Math.min(w, h, d) * 0.3) : 0;
    const warp = (a) => {
      const k = (a[1] + hh) / h;
      return [a[0] * (1 + (tx - 1) * k) + sx * k + x, a[1] + y, a[2] * (1 + (tz - 1) * k) + sz * k + z];
    };
    const T = [], E = [];
    const add = (a, b2, c, e) => {
      const ux = b2[0] - a[0], uy = b2[1] - a[1], uz = b2[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      const m = [a[0] + b2[0] + c[0], a[1] + b2[1] + c[1], a[2] + b2[2] + c[2]];
      const out = n[0] * m[0] + n[1] * m[1] + n[2] * m[2] > 0;
      T.push(...warp(a), ...warp(out ? b2 : c), ...warp(out ? c : b2)); E.push(e);
    };
    const quad = (a, b2, c, d2, e) => { add(a, b2, c, e); add(a, c, d2, e); };
    if (b < 0.004) {
      const c = (i, j, k) => [i * hw, j * hh, k * hd];
      for (const s of [1, -1]) {
        quad(c(s, -1, -1), c(s, 1, -1), c(s, 1, 1), c(s, -1, 1), 0);
        if (!(s < 0 && o.open)) quad(c(-1, s, -1), c(1, s, -1), c(1, s, 1), c(-1, s, 1), 0);
        quad(c(-1, -1, s), c(1, -1, s), c(1, 1, s), c(-1, 1, s), 0);
      }
      return this._emit(T, p, 20, E), this;
    }
    const X = (i, j, k) => [i * hw, j * (hh - b), k * (hd - b)], Y = (i, j, k) => [i * (hw - b), j * hh, k * (hd - b)], Z = (i, j, k) => [i * (hw - b), j * (hh - b), k * hd];
    for (const s of [1, -1]) {
      quad(X(s, -1, -1), X(s, 1, -1), X(s, 1, 1), X(s, -1, 1), 0);
      quad(Y(-1, s, -1), Y(1, s, -1), Y(1, s, 1), Y(-1, s, 1), 0);
      quad(Z(-1, -1, s), Z(1, -1, s), Z(1, 1, s), Z(-1, 1, s), 0);
      for (const t of [1, -1]) {
        quad(X(s, t, -1), X(s, t, 1), Y(s, t, 1), Y(s, t, -1), 1);
        quad(X(s, -1, t), X(s, 1, t), Z(s, 1, t), Z(s, -1, t), 1);
        quad(Y(-1, s, t), Y(1, s, t), Z(1, s, t), Z(-1, s, t), 1);
        for (const u of [1, -1]) add(X(s, t, u), Y(s, t, u), Z(s, t, u), 1);
      }
    }
    this._emit(T, p, o.crease ?? 50, E);
    return this;
  }

  // A profile in the XY plane, extruded across Z and centred. o: b bevel,
  // taper (x, y) => scale of the width there, r/at frame, crease.
  prism(profile, width, p, o = {}) {
    if (o.at || o.r) { const { at, r, ...rest } = o; return this.at(at || [0, 0, 0], r || [0, 0, 0], () => this.prism(profile, width, p, rest)); }
    let pts = profile;
    if (area2(pts) < 0) pts = [...pts].reverse();
    const n = pts.length, hw = width / 2;
    const b = this.hi ? Math.min(o.b ?? 0.05, hw * 0.6) : 0;
    const inn = b > 0.004 ? inset(pts, b) : pts;
    const warp = (q, z) => [q[0], q[1], z * (o.taper ? o.taper(q[0], q[1]) : 1)];
    const T = [], E = [], P = [];
    const side = o.side || p;
    const faces = THREE.ShapeUtils.triangulateShape(inn.map(([x, y]) => new THREE.Vector2(x, y)), []);
    for (const s of [1, -1]) {
      for (const f of faces) {
        const [i, j, k] = s > 0 ? f : [f[0], f[2], f[1]];
        T.push(...warp(inn[i], s * hw), ...warp(inn[j], s * hw), ...warp(inn[k], s * hw)); E.push(0); P.push(p);
      }
      if (b > 0.004) for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, z0 = s * (hw - b), z1 = s * hw;
        const A = warp(pts[i], z0), B2 = warp(pts[j], z0), C = warp(inn[j], z1), D = warp(inn[i], z1);
        if (s > 0) this._quad(T, A, B2, C, D); else this._quad(T, B2, A, D, C);
        E.push(1, 1); P.push(p, p);
      }
    }
    const z0 = b > 0.004 ? hw - b : hw;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this._quad(T, warp(pts[i], -z0), warp(pts[j], -z0), warp(pts[j], z0), warp(pts[i], z0));
      const q = o.sideOf ? o.sideOf(i) || side : side;
      E.push(0, 0); P.push(q, q);
    }
    this._emit(T, (t) => P[t], o.crease ?? 50, E);
    return this;
  }

  // A footprint in the XZ plane, extruded up from y. o: top scale, shift [dx, dz],
  // b bevel, roof paint.
  slab(foot, h, p, y = 0, o = {}) {
    let pts = foot.map(([x, z]) => [x, -z]);
    if (area2(pts) < 0) pts = pts.reverse();
    const n = pts.length;
    const b = this.hi ? Math.min(o.b ?? 0.05, h * 0.4) : 0;
    const [tx, tz] = Array.isArray(o.top) ? o.top : [o.top ?? 1, o.top ?? 1], [sx, sz] = o.shift || [0, 0];
    let cx = 0, cz = 0;
    for (const q of pts) { cx += q[0] / n; cz += q[1] / n; }
    const warp = (q, k) => { const t = k / h; return [cx + (q[0] - cx) * (1 + (tx - 1) * t) + sx * t, y + k, -(cz + (q[1] - cz) * (1 + (tz - 1) * t)) + sz * t]; };
    const T = [], E = [], P = [];
    const roof = o.roof || p;
    const inn = b > 0.004 ? inset(pts, b) : pts;
    const faces = THREE.ShapeUtils.triangulateShape(inn.map(([x, z]) => new THREE.Vector2(x, z)), []);
    for (const f of faces) {
      T.push(...warp(inn[f[0]], h), ...warp(inn[f[1]], h), ...warp(inn[f[2]], h)); E.push(0); P.push(roof);
      if (o.under) { T.push(...warp(pts[f[0]], 0), ...warp(pts[f[2]], 0), ...warp(pts[f[1]], 0)); E.push(0); P.push(p); }
    }
    const h0 = b > 0.004 ? h - b : h;
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this._quad(T, warp(pts[i], 0), warp(pts[j], 0), warp(pts[j], h0), warp(pts[i], h0));
      E.push(0, 0); const q = o.sideOf ? o.sideOf(i) || p : p; P.push(q, q);
      if (b > 0.004) { this._quad(T, warp(pts[i], h0), warp(pts[j], h0), warp(inn[j], h), warp(inn[i], h)); E.push(1, 1); P.push(p, p); }
    }
    this._emit(T, (t) => P[t], o.crease ?? 50, E);
    return this;
  }

  // Lofted body along X. st: [{ x, y, w, h, up, dn, e }] with half width w, half
  // height h (or separate up and dn), and e the squareness (2 round, 4+ boxy).
  loft(st, p, o = {}) {
    const seg = Math.max(6, Math.round((o.seg || 16) * (this.hi ? 1 : 0.5) / 2) * 2);
    const ring = (s) => {
      const out = [];
      const e = 2 / (s.e || 2);
      for (let j = 0; j < seg; j++) {
        const a = (j / seg) * Math.PI * 2 + (o.phase || 0);
        const c = Math.cos(a), q = Math.sin(a);
        const z = Math.sign(c) * Math.abs(c) ** e * s.w;
        const y = Math.sign(q) * Math.abs(q) ** e * (q > 0 ? s.up ?? s.h : s.dn ?? s.h);
        out.push([s.x, (s.y || 0) + y, (s.z || 0) + z]);
      }
      return out;
    };
    const R = st.map(ring);
    const T = [], P = [];
    const pick = o.pick;
    for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < seg; j++) {
      const k = (j + 1) % seg;
      const a = R[i][j], b = R[i][k], c = R[i + 1][k], d = R[i + 1][j];
      this._quad(T, a, b, c, d);
      const q = pick ? pick(i, j / seg, (a[1] + c[1]) / 2, (a[0] + c[0]) / 2) || p : p;
      P.push(q, q);
    }
    const cap = (r, front) => {
      const c = [r[0][0], 0, 0];
      for (const q of r) { c[1] += q[1] / seg; c[2] += q[2] / seg; }
      for (let j = 0; j < seg; j++) {
        const k = (j + 1) % seg;
        if (front) T.push(...c, ...r[j], ...r[k]); else T.push(...c, ...r[k], ...r[j]);
        P.push(front ? o.capF || p : o.capB || p);
      }
    };
    if (!o.openB && st[0].w > 0.001) cap(R[0], false);
    if (!o.openF && st[st.length - 1].w > 0.001) cap(R[R.length - 1], true);
    // rings run counter-clockwise seen from +X; flip so faces look outward
    const F = [];
    for (let t = 0; t < T.length; t += 9) F.push(T[t], T[t + 1], T[t + 2], T[t + 6], T[t + 7], T[t + 8], T[t + 3], T[t + 4], T[t + 5]);
    this._emit(o.flipIn ? T : F, (t) => P[t], o.crease ?? 42);
    return this;
  }

  // Cylinder. axis 'y' (standing on y), 'x' or 'z' (centred). r2: end radius.
  cyl(r, h, p, x = 0, y = 0, z = 0, o = {}) {
    const r2 = o.r2 ?? r;
    const b = this.hi && !o.flat ? Math.min(o.b ?? 0.04, h * 0.25, Math.max(r, r2) * 0.35) : 0;
    const prof = b > 0.004 && r2 > 0.01
      ? [[Math.max(0, r - b), 0], [r, b], [r2, h - b], [Math.max(0, r2 - b), h]]
      : [[r, 0], [r2, h]];
    return this.lathe(prof, p, x, y, z, { ...o, caps: o.caps ?? true, mid: o.axis && o.axis !== 'y', len: h });
  }

  // Turned shape: profile of [radius, height]. axis as for cyl.
  lathe(prof, p, x = 0, y = 0, z = 0, o = {}) {
    const max = Math.max(...prof.map((q) => q[0]));
    let seg = o.seg || (max > 2 ? 28 : max > 0.8 ? 20 : max > 0.3 ? 14 : max > 0.12 ? 10 : 6);
    if (!this.hi) seg = Math.max(max > 2 ? 12 : 5, Math.round(seg * 0.5));
    const axis = o.axis || 'y', len = o.len || 0;
    const T = [], P = [];
    const arc = o.arc ?? Math.PI * 2, a0 = o.a0 || 0;
    const closed = arc > 6.28;
    const place = (r, h, a) => {
      const c = Math.cos(a) * r, s = Math.sin(a) * r;
      const k = h - (o.mid ? len / 2 : 0);
      if (axis === 'y') return [x + c, y + h, z - s];
      if (axis === 'x') return [x + k, y + c, z + s];
      return [x + c, y + s, z + k];
    };
    for (let i = 0; i < prof.length - 1; i++) for (let j = 0; j < seg; j++) {
      const a = a0 + (j / seg) * arc, b = a0 + ((j + 1) / seg) * arc;
      const A = place(prof[i][0], prof[i][1], a), B = place(prof[i][0], prof[i][1], b), C = place(prof[i + 1][0], prof[i + 1][1], b), D = place(prof[i + 1][0], prof[i + 1][1], a);
      this._quad(T, A, B, C, D);
      const q = o.pick ? o.pick(i, j) || p : p;
      P.push(q, q);
    }
    if (o.caps && closed) {
      for (const [i, up] of [[0, false], [prof.length - 1, true]]) {
        const [r, h] = prof[i];
        if (r < 0.005) continue;
        const c = place(0, h, 0);
        for (let j = 0; j < seg; j++) {
          const A = place(r, h, (j / seg) * arc), B = place(r, h, ((j + 1) / seg) * arc);
          if (up) T.push(...c, ...A, ...B); else T.push(...c, ...B, ...A);
          P.push(up ? o.capT || p : o.capU || p);
        }
      }
    }
    if (o.double) {
      const n = T.length;
      for (let t = 0; t < n; t += 9) { T.push(T[t], T[t + 1], T[t + 2], T[t + 6], T[t + 7], T[t + 8], T[t + 3], T[t + 4], T[t + 5]); }
      P.push(...P);
      // inner and outer skins must not share normals
      this._emit(T.slice(0, n), (t) => P[t], o.crease ?? 38);
      this._emit(T.slice(n), (t) => o.inner || P[t], o.crease ?? 38);
      return this;
    }
    this._emit(T, (t) => P[t], o.crease ?? 38);
    return this;
  }

  ball(r, p, x = 0, y = 0, z = 0, o = {}) {
    const s = o.s || [1, 1, 1];
    const n = this.hi ? (r > 1.5 ? 12 : r > 0.5 ? 8 : 5) : (r > 1.5 ? 6 : 4);
    const from = o.half ? 0 : -Math.PI / 2, prof = [];
    for (let i = 0; i <= n; i++) { const a = from + (i / n) * (Math.PI / 2 - from); prof.push([Math.max(0, Math.cos(a) * r), Math.sin(a) * r]); }
    return this.at([x, y, z], o.r || [0, 0, 0], () => this.lathe(prof, p, 0, 0, 0, { seg: o.seg || (r > 1.5 ? 28 : r > 0.5 ? 18 : 10), crease: 60, arc: o.arc, a0: o.a0, pick: o.pick }), s);
  }

  // Round tube through points.
  pipe(pts, r, p, o = {}) {
    const seg = this.hi ? o.seg || (r > 0.15 ? 8 : r > 0.05 ? 6 : 4) : r > 0.12 ? 5 : 3;
    const P0 = pts.map((q) => new V3(...q));
    const T = [];
    let prev = null;
    const up = new V3();
    for (let i = 0; i < P0.length; i++) {
      const d = new V3();
      if (i < P0.length - 1) d.add(P0[i + 1]).sub(P0[i]).normalize();
      if (i > 0) d.add(P0[i].clone().sub(P0[i - 1]).normalize());
      d.normalize();
      if (!prev) up.set(0, 1, 0).addScaledVector(d, -d.y);
      else up.addScaledVector(d, -up.dot(d));
      if (up.lengthSq() < 1e-4) up.set(1, 0, 0).addScaledVector(d, -d.x);
      up.normalize();
      const s = d.clone().cross(up);
      const rr = Array.isArray(r) ? r[i] : r;
      const ring = [];
      for (let j = 0; j < seg; j++) { const a = (j / seg) * Math.PI * 2; ring.push(P0[i].clone().addScaledVector(up, Math.cos(a) * rr).addScaledVector(s, Math.sin(a) * rr).toArray()); }
      if (prev) for (let j = 0; j < seg; j++) { const k = (j + 1) % seg; this._quad(T, prev[j], prev[k], ring[k], ring[j]); }
      if (o.caps !== false && (i === 0 || i === P0.length - 1)) for (let j = 1; j < seg - 1; j++) { if (i === 0) T.push(...ring[0], ...ring[j + 1], ...ring[j]); else T.push(...ring[0], ...ring[j], ...ring[j + 1]); }
      prev = ring;
    }
    this._emit(T, p, 60);
    return this;
  }
  bar(a, b, t, p) { return this.hi ? this.pipe([a, b], t * 0.62, p, { seg: 4, caps: false }) : this.pipe([a, b], t * 0.62, p, { caps: false }); }

  // Airfoil surface from root to tip (leading-edge points), chords and thickness.
  wing({ root, tip, rc, tc, th = 0.12, tth, p, le, te, twist = 0, sharp = false }) {
    const sec = sharp ? [[0, 0], [0.35, 0.5], [0.7, 0.42], [1, 0]] : [[0, 0], [0.04, 0.3], [0.16, 0.5], [0.45, 0.47], [0.78, 0.2], [1, 0.02]];
    const loop = [...sec.map(([u, v]) => [u, v]), ...sec.slice(1, -1).reverse().map(([u, v]) => [u, -v * 0.75])];
    const n = loop.length;
    const steps = 1;
    const T = [], P = [];
    const at = (k, q) => {
      const c = rc + (tc - rc) * k, t = c * (th + ((tth ?? th) - th) * k);
      return [root[0] + (tip[0] - root[0]) * k - q[0] * c, root[1] + (tip[1] - root[1]) * k + q[1] * t + twist * k * q[0], root[2] + (tip[2] - root[2]) * k];
    };
    const face = [];
    for (let s = 0; s < steps; s++) for (let i = 0; i < n; i++) {
      const j = (i + 1) % n, a = at(s / steps, loop[i]), b = at(s / steps, loop[j]), c = at((s + 1) / steps, loop[j]), d = at((s + 1) / steps, loop[i]);
      this._quad(face, a, b, c, d);
      const u = (loop[i][0] + loop[j][0]) / 2;
      const q = le && u < 0.12 ? le : te && u > 0.78 ? te : p;
      P.push(q, q);
    }
    for (let i = 1; i < n - 1; i++) { face.push(...at(1, loop[0]), ...at(1, loop[i]), ...at(1, loop[i + 1])); P.push(p); }
    // orient outward whichever way the wing runs
    const span = new V3(tip[0] - root[0], tip[1] - root[1], tip[2] - root[2]);
    const a = new V3(...at(0, loop[2])).sub(new V3(...at(0, loop[1]))), nn = a.cross(span);
    const upv = new V3(0, 1, 0);
    if (Math.abs(span.y) > Math.hypot(span.z, 0)) upv.set(0, 0, span.y > 0 ? -1 : 1);
    const good = nn.dot(upv) > 0;
    for (let t = 0; t < face.length; t += 9) {
      if (good) T.push(...face.slice(t, t + 9)); else T.push(face[t], face[t + 1], face[t + 2], face[t + 6], face[t + 7], face[t + 8], face[t + 3], face[t + 4], face[t + 5]);
    }
    this._emit(T, (t) => P[t], 38);
    return this;
  }

  // Vertical or canted fin: a wing whose thickness is sideways.
  fin({ x, y, z = 0, h, rc, tc, sweep, th = 0.09, cant = 0, p, le, te, tipP }) {
    return this.at([x, y, z], [90 + cant, 0, 0], () => {
      // in this frame the span runs along -Z ... which is up in the parent
      this.wing({ root: [0, 0, 0], tip: [-sweep, 0, -h], rc, tc, th, p, le, te });
      if (tipP) this.wing({ root: [-sweep * 0.78, 0, -h * 0.78], tip: [-sweep * 1.005, 0, -h * 1.005], rc: rc + (tc - rc) * 0.78 + 0.02, tc: tc + 0.02, th: th * 1.12, p: tipP });
    });
  }

  // Road wheel or truck wheel. Turns with the distance driven (shader).
  wheel(r, w, x, y, z, tyre, rim, o = {}) {
    // pivot in the final frame of the part
    const c = new V3(x, y, z).applyMatrix4(this.m);
    this.wheelAt = [c.x, c.y, r];
    const s = z < 0 ? -1 : 1;
    this.at([x, y, z], [0, 0, 0], () => {
      const t = this.hi ? [[r * 0.62, -w / 2], [r * 0.92, -w / 2], [r, -w * 0.32], [r, w * 0.32], [r * 0.92, w / 2], [r * 0.62, w / 2]] : [[r, -w / 2], [r, w / 2]];
      this.lathe(t.map(([a, h]) => [a, h]), tyre, 0, 0, 0, { axis: 'z', seg: this.hi ? 16 : 10, crease: 35, caps: !this.hi });
      if (this.hi) {
        const d = o.dish ?? 0.12;
        const f = s > 0 ? [[0, w / 2 - d * 0.2], [r * 0.2, w / 2 - d * 0.2], [r * 0.24, w / 2 - d], [r * 0.5, w / 2 - d], [r * 0.64, w / 2]] : null;
        const prof = f || [[0, w / 2 - d * 0.2], [r * 0.2, w / 2 - d * 0.2], [r * 0.24, w / 2 - d], [r * 0.5, w / 2 - d], [r * 0.64, w / 2]];
        this.at([0, 0, 0], [0, s > 0 ? 0 : 180, 0], () => {
          this.lathe([...prof].reverse(), rim, 0, 0, 0, { axis: 'z', seg: 12, crease: 25 });
          for (let i = 0; i < (o.bolts ?? 6); i++) { const a = (i / (o.bolts ?? 6)) * 6.283; this.box(0.07, 0.07, 0.05, rim, Math.cos(a) * r * 0.37, Math.sin(a) * r * 0.37, w / 2 - d + 0.02, { mid: true, flat: true }); }
        });
      }
    });
    this.wheelAt = null;
    return this;
  }

  // Something that swings from a hip or hinge as the model walks (shader).
  swing(x, y, phase, fn) {
    const c = new V3(x, y, 0).applyMatrix4(this.m);
    this.wheelAt = [c.x, c.y, -2 - phase];
    fn(this);
    this.wheelAt = null;
    return this;
  }

  // See-through extras: spinning rotor discs, exhaust flames, wakes.
  fx(name, cls, geometry, pos, size, o = {}) {
    const parent = o.parent || (this.cur.name === 'body' ? null : this.cur.name);
    this.parts.push({ name, pos, rot: o.rot || [0, 0, 0], parent, cls, opts: { ...o, geometry, size }, buf: new Buffer() });
    return this;
  }

  // Tank track: a belt around the road wheels. The links run in the shader.
  track({ x0, x1, y0 = 0, h, z, w, r = 0.42, slope = 0.5, belt, thick = 0.09 }) {
    // outline of the belt, counter-clockwise from the front bottom
    const pts = [];
    const arc = (cx, cy, rad, a, b, n) => { for (let i = 0; i <= n; i++) { const t = a + ((b - a) * i) / n; pts.push([cx + Math.cos(t) * rad, cy + Math.sin(t) * rad]); } };
    const n = this.hi ? 6 : 3;
    const top = y0 + h, rr = r;
    pts.push([x1 - slope, y0]);
    arc(x1 - rr, top - rr, rr, -Math.PI / 3.2, Math.PI / 2, n);
    arc(x0 + rr, top - rr, rr, Math.PI / 2, Math.PI + Math.PI / 3.2, n);
    pts.push([x0 + slope, y0]);
    let len = 0;
    const L = pts.map((q, i) => { if (i) len += Math.hypot(q[0] - pts[i - 1][0], q[1] - pts[i - 1][1]); return len; });
    const total = len + Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]);
    const inn = inset(pts, thick);
    const T = [], UV = [];
    const hw = w / 2;
    for (let i = 0; i < pts.length; i++) {
      const j = (i + 1) % pts.length, u0 = L[i], u1 = j ? L[j] : total;
      const A = pts[i], B = pts[j], a = inn[i], b = inn[j];
      const q = (p1, p2, p3, p4, us) => { this._quad(T, p1, p2, p3, p4); UV.push(us[0], us[1], us[2], us[0], us[2], us[3]); };
      q([A[0], A[1], z - hw], [B[0], B[1], z - hw], [B[0], B[1], z + hw], [A[0], A[1], z + hw], [u0, u1, u1, u0]);
      q([b[0], b[1], z - hw], [a[0], a[1], z - hw], [a[0], a[1], z + hw], [b[0], b[1], z + hw], [u1, u0, u0, u1]);
      q([A[0], A[1], z + hw], [B[0], B[1], z + hw], [b[0], b[1], z + hw], [a[0], a[1], z + hw], [u0, u1, u1, u0]);
      q([B[0], B[1], z - hw], [A[0], A[1], z - hw], [a[0], a[1], z - hw], [b[0], b[1], z - hw], [u1, u0, u0, u1]);
    }
    const B = this.cur.buf, start = B.piv.length;
    this._emit(T, belt, 35);
    // belt distance per vertex (the shader scrolls the links along it)
    const order = this.flip ? [0, 2, 1] : [0, 1, 2];
    let o = start;
    for (let t = 0; t < UV.length / 3 && o < B.piv.length; t++) for (const v of order) { B.piv[o] = UV[t * 3 + v]; B.piv[o + 1] = 0; B.piv[o + 2] = -1; o += 3; }
    B.hasPiv = true;
    return this;
  }

  // Lattice mast between two points.
  truss(a, b, w, t, p, o = {}) {
    const A = new V3(...a), B = new V3(...b), d = B.clone().sub(A), len = d.length();
    d.normalize();
    const up = Math.abs(d.y) > 0.9 ? new V3(1, 0, 0) : new V3(0, 1, 0);
    const s = d.clone().cross(up).normalize(), u = s.clone().cross(d).normalize();
    const w2 = o.w2 ?? w;
    const n = Math.max(1, Math.round(len / ((w + w2) * (this.hi ? 0.62 : 1.4))));
    const C = [[1, 1], [1, -1], [-1, -1], [-1, 1]].slice(0, o.sides || 4);
    const at = (k, c) => { const ww = (w + (w2 - w) * k) / 2; return A.clone().addScaledVector(d, len * k).addScaledVector(s, c[0] * ww).addScaledVector(u, c[1] * ww).toArray(); };
    for (const c of C) this.bar(at(0, c), at(1, c), t, p);
    for (let i = 0; i < n; i++) for (let j = 0; j < C.length; j++) {
      const c = C[j], e = C[(j + 1) % C.length];
      const flip = (i + j) % 2;
      this.bar(at(i / n, flip ? c : e), at((i + 1) / n, flip ? e : c), t * 0.6, p);
      if (this.hi && i) this.bar(at(i / n, c), at(i / n, e), t * 0.6, p);
    }
    return this;
  }

  // Guard rail along points (close view only).
  rail(pts, h, p, o = {}) {
    if (!this.hi) return this;
    const t = o.t || 0.035;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      for (const k of o.rows || [1, 0.5]) this.bar([a[0], a[1] + h * k, a[2]], [b[0], b[1] + h * k, b[2]], t, p);
      const n = Math.max(1, Math.round(len / (o.gap || 0.8)));
      for (let j = 0; j <= n; j++) { const k = j / n; const x = a[0] + (b[0] - a[0]) * k, y = a[1] + (b[1] - a[1]) * k, z = a[2] + (b[2] - a[2]) * k; this.bar([x, y, z], [x, y + h, z], t, p); }
    }
    return this;
  }

  ladder(a, b, w, p, side = [0, 0, 1]) {
    if (!this.hi) return this;
    const off = side.map((v) => (v * w) / 2);
    const A = a.map((v, i) => v - off[i]), B = b.map((v, i) => v - off[i]), C = a.map((v, i) => v + off[i]), D = b.map((v, i) => v + off[i]);
    this.bar(A, B, 0.05, p); this.bar(C, D, 0.05, p);
    const n = Math.max(2, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / 0.3));
    for (let i = 1; i < n; i++) { const k = i / n; this.bar(A.map((v, j) => v + (B[j] - v) * k), C.map((v, j) => v + (D[j] - v) * k), 0.04, p); }
    return this;
  }

  antenna(x, y, z, h, p, o = {}) {
    return this.pipe([[x, y, z], [x + (o.lean || 0), y + h, z]], [o.t || 0.035, 0.012], p, { seg: 4 });
  }

  light(x, y, z, p, s = 0.09) { return this.hi ? this.ball(s, p, x, y, z, { seg: 6 }) : this; }

  // Flat disc, ring or polygon marking just above a surface. n: 'y', 'x' or 'z' facing.
  mark(pts, p, at, n = 'y', sign = 1) {
    const faces = THREE.ShapeUtils.triangulateShape(pts.map(([a, b]) => new THREE.Vector2(a, b)), []);
    const ccw = area2(pts) > 0;
    const T = [];
    const put = ([a, b]) => (n === 'y' ? [at[0] + a, at[1], at[2] - b * sign] : n === 'z' ? [at[0] + a * sign, at[1] + b, at[2]] : [at[0], at[1] + b, at[2] - a * sign]);
    for (const f of faces) { const [i, j, k] = ccw ? f : [f[0], f[2], f[1]]; T.push(...put(pts[i]), ...put(pts[j]), ...put(pts[k])); }
    this._emit(T, p, 10);
    return this;
  }
  // Air-force style roundel in the team colour with a pale ring.
  roundel(r, at, n, sign, team, pale) {
    const s = this.hi ? 16 : 8, e = 0.006;
    const off = (k) => [at[0] + (n === 'x' ? k * sign : 0), at[1] + (n === 'y' ? k * sign : 0), at[2] + (n === 'z' ? k * sign : 0)];
    this.mark(circle(r, s), pale, off(0), n, sign);
    this.mark(circle(r * 0.76, s), team, off(e), n, sign);
    return this.mark(circle(r * 0.26, s), pale, off(e * 2), n, sign);
  }
  // Block numbers painted on hulls and decks.
  digits(str, h, p, at, n = 'z', sign = 1, slant = 0) {
    const SEG = { 0: 'abcdef', 1: 'bc', 2: 'abged', 3: 'abgcd', 4: 'fgbc', 5: 'afgcd', 6: 'afgedc', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg' };
    const w = h * 0.55, t = h * 0.17;
    const R = { a: [0, h - t, w, h], b: [w - t, h / 2, w, h], c: [w - t, 0, w, h / 2], d: [0, 0, w, t], e: [0, 0, t, h / 2], f: [0, h / 2, t, h], g: [0, h / 2 - t / 2, w, h / 2 + t / 2] };
    const total = str.length * w + (str.length - 1) * h * 0.2;
    [...str].forEach((ch, i) => {
      const ox = i * (w + h * 0.2) - total / 2;
      for (const s of SEG[ch] || '') { const [a, b, c, d] = R[s]; this.mark([[ox + a + b * slant, b], [ox + c + b * slant, b], [ox + c + d * slant, d], [ox + a + d * slant, d]], p, at, n, sign); }
    });
    return this;
  }

  muzzle(name, list) { this.meta.muzzles[name] = list; return this; }
  spot(name, v) { this.meta.spots[name] = v; return this; }

  // ----------------------------------------------------------------- finish
  // Occlusion (contact shadows baked per vertex) from a voxel copy of the model,
  // then welded, compact geometry for each part.
  finish() {
    const rest = new Map();
    for (const part of this.parts) {
      const m = new THREE.Matrix4().compose(new V3(...part.pos), new THREE.Quaternion().setFromEuler(new THREE.Euler(...part.rot)), new V3(1, 1, 1));
      const up = part.parent && rest.get(part.parent);
      rest.set(part.name, up ? up.clone().multiply(m) : m);
    }
    const solid = this.parts.filter((q) => q.cls === 'solid');
    const box = new THREE.Box3(), v = new V3();
    const world = new Map();
    for (const part of solid) {
      const src = part.buf.pos, out = new Float32Array(src.length), M = rest.get(part.name);
      for (let i = 0; i < src.length; i += 3) { v.set(src[i], src[i + 1], src[i + 2]).applyMatrix4(M); out[i] = v.x; out[i + 1] = v.y; out[i + 2] = v.z; box.expandByPoint(v); }
      world.set(part, out);
    }
    const ao = new Occlusion(box, this.hi ? 44 : 26, this.meta.ground);
    for (const part of solid) if (!part.opts.noOcc) ao.add(world.get(part));
    const out = {
      parts: this.parts.map((part) => ({
        name: part.name, parent: part.parent, pos: part.pos, rot: part.rot, cls: part.cls, opts: part.opts,
        geometry: part.cls === 'solid' ? this._weld(part, ao, world.get(part), rest.get(part.name)) : null,
      })),
      meta: this.meta, box,
    };
    return out;
  }

  _weld(part, ao, wpos, rest) {
    const B = part.buf, n = B.pos.length / 3;
    if (!n) return null;
    const map = new Map(), index = new Uint32Array(n);
    const pos = [], nor = [], col = [], dat = [], da2 = [], piv = [];
    const nv = new V3(), rot = new THREE.Matrix3().getNormalMatrix(rest);
    let count = 0;
    for (let i = 0; i < n; i++) {
      const t = (i / 3) | 0, p = B.pnt[t], e = B.edge[t], o = i * 3;
      const k = `${Math.round(B.pos[o] * 1000)},${Math.round(B.pos[o + 1] * 1000)},${Math.round(B.pos[o + 2] * 1000)},${Math.round(B.nor[o] * 50)},${Math.round(B.nor[o + 1] * 50)},${Math.round(B.nor[o + 2] * 50)},${p.id},${e},${B.hasPiv ? `${Math.round(B.piv[o] * 500)},${Math.round(B.piv[o + 1] * 500)}` : ''}`;
      let id = map.get(k);
      if (id === undefined) {
        id = count++;
        map.set(k, id);
        pos.push(B.pos[o], B.pos[o + 1], B.pos[o + 2]);
        nor.push(B.nor[o] * 127, B.nor[o + 1] * 127, B.nor[o + 2] * 127, 0);
        nv.set(B.nor[o], B.nor[o + 1], B.nor[o + 2]).applyMatrix3(rot).normalize();
        const a = p.emis ? 1 : ao.at(wpos[o], wpos[o + 1], wpos[o + 2], nv.x, nv.y, nv.z, this.hi ? 14 : 8);
        col.push(p.r, p.g, p.b, Math.round(a * 255));
        dat.push(p.kind, Math.round(p.rough * 255), Math.round(p.metal * 255), p.det);
        da2.push(Math.round(Math.min(1, p.emis) * 255), Math.round(e * p.wear * 255), p.blink, this.meta.mud && this.meta.ground ? 1 : 0);
        if (B.hasPiv) piv.push(B.piv[o], B.piv[o + 1], B.piv[o + 2]);
      }
      index[i] = id;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(nor), 4, true));
    g.setAttribute('aCol', new THREE.BufferAttribute(new Uint8Array(col), 4, true));
    g.setAttribute('aDat', new THREE.BufferAttribute(new Uint8Array(dat), 4, false));
    g.setAttribute('aDa2', new THREE.BufferAttribute(new Uint8Array(da2), 4, false));
    if (B.hasPiv) g.setAttribute('aPiv', new THREE.BufferAttribute(new Float32Array(piv), 3));
    g.setIndex(new THREE.BufferAttribute(count > 65535 ? index : new Uint16Array(index), 1));
    g.computeBoundingSphere();
    return g;
  }
}

// Ambient occlusion from a coarse voxel grid: for each point, how much of the
// sky it sees. Fast enough to run while the game loads.
const DIRS = [];
for (let i = 0; i < 26; i++) { const y = 1 - ((i + 0.5) / 26) * 2, r = Math.sqrt(1 - y * y), a = i * 2.39996; DIRS.push([Math.cos(a) * r, y, Math.sin(a) * r]); }
class Occlusion {
  constructor(box, res, ground) {
    const s = box.getSize(new V3());
    this.cell = Math.max(s.x, s.y, s.z, 1) / res;
    this.o = [box.min.x - this.cell * 2, box.min.y - this.cell * 2, box.min.z - this.cell * 2];
    this.n = [Math.ceil(s.x / this.cell) + 5, Math.ceil(s.y / this.cell) + 5, Math.ceil(s.z / this.cell) + 5];
    this.g = new Uint8Array(this.n[0] * this.n[1] * this.n[2]);
    this.ground = ground;
    this.max = Math.max(3, Math.round(res * 0.24));
  }
  add(p) {
    const c = this.cell, [nx, ny] = this.n, o = this.o;
    for (let i = 0; i < p.length; i += 9) {
      const ax = p[i], ay = p[i + 1], az = p[i + 2], bx = p[i + 3] - ax, by = p[i + 4] - ay, bz = p[i + 5] - az, cx = p[i + 6] - ax, cy = p[i + 7] - ay, cz = p[i + 8] - az;
      const n = Math.min(60, Math.ceil(Math.max(Math.hypot(bx, by, bz), Math.hypot(cx, cy, cz), Math.hypot(bx - cx, by - cy, bz - cz)) / c * 1.3) + 1);
      for (let u = 0; u <= n; u++) for (let v = 0; v <= n - u; v++) {
        const s = u / n, t = v / n;
        const x = ((ax + bx * s + cx * t - o[0]) / c) | 0, y = ((ay + by * s + cy * t - o[1]) / c) | 0, z = ((az + bz * s + cz * t - o[2]) / c) | 0;
        this.g[x + nx * (y + ny * z)] = 1;
      }
    }
  }
  at(x, y, z, nx, ny, nz, rays) {
    const c = this.cell, o = this.o, [sx, sy, sz] = this.n;
    const X = (x - o[0]) / c + nx * 1.45, Y = (y - o[1]) / c + ny * 1.45, Z = (z - o[2]) / c + nz * 1.45;
    const gy = -o[1] / c;
    let open = 0, sum = 0;
    const step = DIRS.length / rays;
    for (let r = 0; r < rays; r++) {
      const d = DIRS[(r * step) | 0];
      const dot = d[0] * nx + d[1] * ny + d[2] * nz;
      if (dot < 0.12) continue;
      const w = dot * (d[1] > 0 ? 1 : 0.55);
      sum += w;
      let hit = 0;
      for (let k = 0.6; k <= this.max; k++) {
        const px = X + d[0] * k, py = Y + d[1] * k, pz = Z + d[2] * k;
        if (this.ground && py < gy) { hit = 0.75; break; }
        if (px < 0 || py < 0 || pz < 0 || px >= sx || py >= sy || pz >= sz) break;
        if (this.g[(px | 0) + sx * ((py | 0) + sy * (pz | 0))]) { hit = 1 - (k / this.max) * 0.45; break; }
      }
      open += w * (1 - hit);
    }
    return sum ? Math.max(0.12, Math.min(1, open / sum)) : 1;
  }
}

// Draws every model in the battle in as few calls as possible: all tanks of
// both sides are one instanced draw, all turrets another, and so on. Models
// far from the camera switch to a light version, and models off screen are
// skipped. The game still moves each model as an ordinary Object3D.

import * as THREE from 'three';
import { GFX } from '../gfx.js';
import { SKIN, DISC, PLUME, WAKE } from './surface.js';

const FX = { disc: DISC, plume: PLUME, wake: WAKE };
const _s = new THREE.Vector3();
const _sph = new THREE.Sphere(), _f = new THREE.Frustum(), _pv = new THREE.Matrix4();

// One moving piece of one model at one level of detail, for all its copies.
class Batch {
  constructor(geometry, material, fx) {
    this.src = geometry;
    this.fx = fx;
    this.cap = 0;
    this.n = 0;
    this.material = material;
    this.mesh = null;
    this._grow(8);
  }

  _grow(cap) {
    const old = this.mesh;
    const g = new THREE.InstancedBufferGeometry();
    g.index = this.src.index;
    for (const [k, a] of Object.entries(this.src.attributes)) g.setAttribute(k, a);
    g.boundingSphere = this.src.boundingSphere;
    const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    const b = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
    if (this.a) { a.array.set(this.a.array); b.array.set(this.b.array); }
    g.setAttribute('iA', a);
    g.setAttribute('iB', b);
    const mesh = new THREE.InstancedMesh(g, this.material, cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    mesh.castShadow = mesh.receiveShadow = !this.fx;
    if (this.fx) mesh.renderOrder = this.fx === 'wake' ? 1 : 4;
    mesh.name = 'fleet';
    if (old) { mesh.instanceMatrix.array.set(old.instanceMatrix.array); const p = old.parent; p?.remove(old); p?.add(mesh); old.dispose(); }
    this.mesh = mesh; this.a = a; this.b = b; this.cap = cap;
  }

  push(m, st, part) {
    if (this.n >= this.cap) this._grow(this.cap * 2);
    const i = this.n++;
    m.toArray(this.mesh.instanceMatrix.array, i * 16);
    const A = this.a.array, B = this.b.array, k = i * 4;
    if (this.fx) {
      A[k] = part.power ?? 0; A[k + 1] = part.hue ?? 0; A[k + 2] = part.stretch ?? 1; A[k + 3] = st.seed;
      B[k] = B[k + 1] = B[k + 2] = B[k + 3] = 0;
      return;
    }
    A[k] = st.roll; A[k + 1] = st.camo; A[k + 2] = st.damage; A[k + 3] = st.seed;
    B[k] = st.team.r; B[k + 1] = st.team.g; B[k + 2] = st.team.b; B[k + 3] = st.cut;
  }

  flush() {
    const n = this.n;
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n) for (const [att, w] of [[this.mesh.instanceMatrix, 16], [this.a, 4], [this.b, 4]]) {
      att.clearUpdateRanges();
      att.addUpdateRange(0, n * w);
      att.needsUpdate = true;
    }
  }
}

export class Fleet {
  constructor() {
    this.models = new Set();
    this.batches = new Map();
    this.root = new THREE.Group();
    this.root.name = 'fleet-root';
    this.root.matrixWorldAutoUpdate = true;
    this.skin = GFX.p.standard ? SKIN.standard : SKIN.simple;
    this.stats = { models: 0, drawn: 0, near: 0 };
  }

  attach(scene) { this.scene = scene; if (this.root.parent !== scene) scene.add(this.root); }

  setLook(standard) {
    const next = standard ? SKIN.standard : SKIN.simple;
    next.needsUpdate = true; // surface relief depends on the quality level
    this.skin = next;
    for (const b of this.batches.values()) if (!b.fx) { b.material = next; b.mesh.material = next; }
  }

  _batch(tpl, i, lod) {
    const key = tpl.key + i * 2 + lod;
    let b = this.batches.get(key);
    if (b === undefined) {
      const part = tpl.parts[i];
      const g = part.geo[lod];
      if (!g) { this.batches.set(key, null); return null; }
      b = new Batch(g, part.cls === 'solid' ? this.skin : FX[part.cls], part.cls === 'solid' ? null : part.cls);
      this.batches.set(key, b);
      this.root.add(b.mesh);
    }
    return b;
  }

  // Called once a frame, after everything has moved and before drawing.
  update(camera, height = 800) {
    if (!this.scene) return;
    for (const b of this.batches.values()) if (b) b.n = 0;
    camera.updateMatrixWorld();
    _f.setFromProjectionMatrix(_pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const focal = (height / 2) / Math.tan((camera.fov * Math.PI) / 360);
    const p = GFX.p;
    const nearPx = p.modelPx ?? 40;
    let drawn = 0, near = 0, build = null, want = 0;
    for (const m of this.models) {
      // is it in the scene, and is everything above it visible?
      let o = m, vis = true;
      while (o.parent) { if (!o.visible) vis = false; o = o.parent; }
      if (o !== this.scene) { if (++m.lost > 120) this.models.delete(m); continue; }
      m.lost = 0;
      if (!vis || !o.visible) continue;
      m.updateWorldMatrix(true, false);
      const e = m.matrixWorld.elements;
      const scale = Math.hypot(e[0], e[1], e[2]);
      const r = m.tpl.radius * scale;
      _sph.center.set(e[12], e[13] + m.tpl.height * scale * 0.4, e[14]);
      _sph.radius = r + 22;
      // keep a margin so shadows of models just outside still fall into view
      if (!_f.intersectsSphere(_sph)) continue;
      const px = (r * focal) / Math.max(1, _sph.center.distanceTo(camera.position));
      if (px < 0.8) continue;
      let lod = px > nearPx ? 0 : 1;
      if (!lod && !m.tpl.ready) { // the detailed version is made when first seen up close
        lod = 1;
        if (px > want) { want = px; build = m.tpl; }
      }
      for (const c of m.children) c.updateWorldMatrix(false, true);
      drawn++; if (!lod) near++;
      const st = m.state;
      for (let i = 0; i < m.nodes.length; i++) {
        const node = m.nodes[i];
        if (!node || !node.visible) continue;
        if (node.fx && !(node.power > 0.01)) continue;
        const b = this._batch(m.tpl, i, lod);
        if (b) b.push(node.matrixWorld, st, node);
      }
    }
    for (const b of this.batches.values()) if (b) b.flush();
    if (build) build.detail();
    this.stats.models = this.models.size; this.stats.drawn = drawn; this.stats.near = near;
  }
}

export const FLEET = new Fleet();

let tplCount = 0;
// A model's shapes at two levels of detail, shared by all its copies. The light
// version is made at once, the detailed one when it is first needed.
export class Template {
  constructor(make, scale = 1) {
    const lo = make(1);
    this.key = ++tplCount * 1000;
    this.make = make;
    this.scale = scale;
    this.meta = lo.meta;
    this.box = lo.box;
    this.height = lo.box.max.y;
    const size = lo.box.getSize(_s);
    this.radius = Math.max(size.x, size.z, size.y) * 0.5 + 0.01;
    this.ready = false;
    this.parts = lo.parts.map((q) => ({ name: q.name, parent: q.parent, pos: q.pos, rot: q.rot, cls: q.cls, opts: q.opts, geo: q.cls === 'solid' ? [null, q.geometry] : [q.opts.geometry, q.opts.geometry] }));
  }

  // Points on the roof, for smoke and fire to come out of.
  get tops() {
    if (this._tops) return this._tops;
    const g = this.parts[0].geo[1], out = [];
    if (g) {
      const p = g.attributes.position, n = g.attributes.normal;
      for (let i = 0; i < p.count; i += 3) if (n.getY(i) > 0.85 && p.getY(i) > this.height * 0.28) out.push([p.getX(i) * 0.85, p.getY(i), p.getZ(i) * 0.85]);
    }
    return (this._tops = out.length ? out : [[0, this.height * 0.5, 0]]);
  }

  detail() {
    if (this.ready) return;
    this.ready = true;
    const by = new Map(this.make(0).parts.map((q) => [q.name, q]));
    for (const q of this.parts) if (q.cls === 'solid') q.geo[0] = by.get(q.name)?.geometry || q.geo[1];
  }
}

// A copy of a model in the world. Move it like any Object3D; `state` holds what
// the shader needs, and userData holds its moving parts by name.
export class Model extends THREE.Group {
  constructor(tpl, { team, camo = 0, seed = Math.random() } = {}) {
    super();
    this.tpl = tpl;
    this.lost = 0;
    this.scale.setScalar(tpl.scale);
    this.state = { roll: 0, camo, damage: 0, seed, team: new THREE.Color(team || '#888888'), cut: 1e5 };
    const byName = {};
    this.nodes = tpl.parts.map((q) => {
      const n = new THREE.Object3D();
      n.position.set(...q.pos);
      n.rotation.set(...q.rot);
      n.fx = q.cls !== 'solid' ? q.cls : null;
      if (q.opts.size) n.scale.set(...q.opts.size);
      if (n.fx) { n.power = q.opts.power ?? 0; n.hue = q.opts.hue ?? 0; n.stretch = q.opts.stretch ?? 1; }
      n.rest = { p: n.position.clone(), r: n.rotation.clone() };
      byName[q.name] = n;
      (q.parent ? byName[q.parent] : this).add(n);
      if (q.name !== 'body') this.userData[q.name] = n;
      return n;
    });
    this.part = byName;
    this.muzzles = tpl.meta.muzzles;
    this.spots = tpl.meta.spots;
    this.rotation.order = 'YXZ'; // heading first, then pitch and bank
    this.addEventListener('added', () => { this.lost = 0; FLEET.models.add(this); });
    this.addEventListener('removed', () => FLEET.models.delete(this));
  }

  // The fleet moves the parts itself just before drawing.
  updateMatrixWorld(force) { if (!FLEET.models.has(this)) super.updateMatrixWorld(force); }

  // World position of a point on a part (barrel tip, launch tube, nozzle).
  pointOf(partName, v, out = new THREE.Vector3()) {
    const n = this.part[partName] || this.part.body;
    this.updateWorldMatrix(true, true);
    return n.localToWorld(out.set(v[0], v[1], v[2]));
  }
}

// Plain meshes of a model with one material: placement ghosts.
export function ghostOf(tpl, material) {
  const g = new THREE.Group();
  g.scale.setScalar(tpl.scale);
  const by = {};
  for (const q of tpl.parts) {
    if (q.cls !== 'solid') continue;
    if (q.opts.hideRest) continue;
    const geo = q.geo[1];
    const n = geo ? new THREE.Mesh(geo, material) : new THREE.Object3D();
    n.position.set(...q.pos);
    n.rotation.set(...q.rot);
    by[q.name] = n;
    (q.parent && by[q.parent] ? by[q.parent] : g).add(n);
  }
  return g;
}

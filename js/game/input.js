// Turns taps and clicks into selections and orders. Works the same with a
// finger or a mouse: tap a unit to select it, tap the ground to move there,
// tap an enemy to attack it. Right-click also gives orders on desktop.

import * as THREE from 'three';
import { getBuildingModel } from './models.js';
import { BUILDINGS } from '../data/buildings.js';

const ghostOk = new THREE.MeshBasicMaterial({ color: '#69db7c', transparent: true, opacity: 0.45, depthWrite: false });
const ghostBad = new THREE.MeshBasicMaterial({ color: '#ff6b6b', transparent: true, opacity: 0.45, depthWrite: false });

export class Controller extends EventTarget {
  constructor({ match, rig, camera, dom, planner }) {
    super();
    this.m = match;
    this.rig = rig;
    this.camera = camera;
    this.dom = dom;
    this.planner = planner;
    this.selection = new Set();
    this.mode = null;
    this.multi = false;
    this.ray = new THREE.Raycaster();
    this.pointers = new Map();
    this.lastTap = { t: 0, id: null };
    this._on = {
      down: (e) => this._down(e),
      up: (e) => this._up(e),
      move: (e) => this._move(e),
      ctx: (e) => { e.preventDefault(); },
      key: (e) => this._key(e),
    };
    dom.addEventListener('pointerdown', this._on.down);
    window.addEventListener('pointerup', this._on.up);
    dom.addEventListener('pointermove', this._on.move);
    dom.addEventListener('contextmenu', this._on.ctx);
    window.addEventListener('keydown', this._on.key);
  }

  dispose() {
    this.dom.removeEventListener('pointerdown', this._on.down);
    window.removeEventListener('pointerup', this._on.up);
    this.dom.removeEventListener('pointermove', this._on.move);
    this.dom.removeEventListener('contextmenu', this._on.ctx);
    window.removeEventListener('keydown', this._on.key);
    this.cancelMode();
  }

  _down(e) {
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now(), button: e.button, moved: false });
    if (this.pointers.size > 1) for (const p of this.pointers.values()) p.moved = true;
  }

  _move(e) {
    const p = this.pointers.get(e.pointerId);
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 9) p.moved = true;
    if (this.mode && e.pointerType === 'mouse') {
      const g = this.pickGround(this.ndc(e));
      if (g) this._hover(g);
    }
  }

  _up(e) {
    const p = this.pointers.get(e.pointerId);
    this.pointers.delete(e.pointerId);
    if (!p || p.moved || performance.now() - p.t > 500) return;
    if (e.target !== this.dom) return;
    this.tap(this.ndc(e), { right: p.button === 2, shift: e.shiftKey });
  }

  _key(e) {
    if (e.target.closest?.('input,textarea')) return;
    if (e.key === 'Escape') {
      if (this.mode) this.cancelMode();
      else if (this.rig.follow) this.rig.stopFollow();
      else this.clearSelection();
    }
    if (e.key === 'Delete' || e.key === 'x') { if (this.selection.size && !e.ctrlKey) this.m.stop([...this.selection]); }
  }

  ndc(e) {
    const r = this.dom.getBoundingClientRect();
    return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  }

  pickEntity(ndc) {
    this.ray.setFromCamera(ndc, this.camera);
    const hits = this.ray.intersectObjects(this.m.pickables, false);
    for (const h of hits) {
      const e = this.m.get(h.object.userData.entityId);
      if (e && e.obj.visible) return e;
    }
    return null;
  }

  pickGround(ndc) {
    this.ray.setFromCamera(ndc, this.camera);
    const hits = this.ray.intersectObjects([this.m.world.terrainMesh, this.m.world.waterMesh], false);
    if (!hits.length) return null;
    const p = hits[0].point;
    return { x: p.x, z: p.z };
  }

  // ------------------------------------------------------------ taps
  tap(ndc, { right = false, shift = false } = {}) {
    if (this.mode) {
      const ent = this.mode.type === 'ability' ? this.pickEntity(ndc) : null;
      const g = ent ? { x: ent.x, z: ent.z } : this.pickGround(ndc);
      if (g) this.confirmMode(g);
      return;
    }
    const ent = this.pickEntity(ndc);
    const own = this.ownSelected();
    const L = this.m.local.index;
    if (ent) {
      if (ent.owner === L) {
        const builders = own.filter((u) => u.def.builder);
        if (!right && builders.length && builders.length === own.length && ent.kind === 'building' && (!ent.constructed || ent.hp < ent.maxHp)) {
          for (const b of builders) this.m.orderRepair(b.id, ent.id);
          this.emit('toast', { text: ent.constructed ? 'Repairing' : 'Resuming construction', kind: 'info' });
          return;
        }
        if (right && own.length) { this.command({ x: ent.x, z: ent.z }); return; }
        const now = performance.now();
        if (now - this.lastTap.t < 380 && this.lastTap.id === ent.id && ent.kind === 'unit') {
          const same = [...this.m.entities.values()].filter((u) => u.owner === L && u.defId === ent.defId && Math.hypot(u.x - ent.x, u.z - ent.z) < 160);
          this.select(same.map((u) => u.id));
        } else {
          this.select([ent.id], this.multi || shift);
        }
        this.lastTap = { t: now, id: ent.id };
        return;
      }
      if (own.length) { this.command({ x: ent.x, z: ent.z }, ent); return; }
      this.select([ent.id]);
      return;
    }
    const g = this.pickGround(ndc);
    if (!g) return;
    if (own.some((u) => u.kind === 'unit')) this.command(g);
    else if (own.length === 1 && own[0].kind === 'building' && own[0].def.produces) {
      own[0].rally = g;
      this.emit('toast', { text: 'Rally point set', kind: 'info' });
    } else this.clearSelection();
  }

  command(point, target = null) {
    const units = this.ownSelected().filter((u) => u.kind === 'unit');
    if (!units.length) return;
    const ids = units.map((u) => u.id);
    if (this.planner.active) {
      const step = target
        ? { unitIds: ids, type: 'attack', targetId: target.id, x: target.x, z: target.z, label: `Attack ${target.def.name}` }
        : { unitIds: ids, type: 'move', x: point.x, z: point.z, label: 'Move' };
      step.units = summarize(units);
      this.planner.add(step);
      this.emit('toast', { text: `Step added to plan: ${step.label}`, kind: 'info' });
      return;
    }
    if (target) this.m.orderAttack(ids, target.id);
    else this.m.orderMove(ids, point.x, point.z);
    this.emit('order', { type: target ? 'attack' : 'move', point });
  }

  // ------------------------------------------------------------ selection
  select(ids, add = false) {
    if (!add) this.selection.clear();
    for (const id of ids) {
      if (add && this.selection.has(id) && ids.length === 1) this.selection.delete(id);
      else this.selection.add(id);
    }
    // never mix own and enemy
    const L = this.m.local.index;
    const ents = this.selected();
    if (ents.some((e) => e.owner === L) && ents.some((e) => e.owner !== L)) {
      for (const e of ents) if (e.owner !== L) this.selection.delete(e.id);
    }
    this.emit('selection');
  }

  clearSelection() {
    if (!this.selection.size) return;
    this.selection.clear();
    this.emit('selection');
  }

  selected() { return [...this.selection].map((id) => this.m.get(id)).filter((e) => e && !e.dead); }
  ownSelected() { return this.selected().filter((e) => e.owner === this.m.local.index); }

  selectArmy(filter = (u) => u.weapon) {
    const L = this.m.local.index;
    this.select([...this.m.entities.values()].filter((u) => u.owner === L && u.kind === 'unit' && filter(u)).map((u) => u.id));
  }

  // ------------------------------------------------------------ modes
  beginPlacement(defId, builderId) {
    this.cancelMode();
    const ghost = getBuildingModel(defId, { team: '#ffffff', biome: 'temperate' });
    ghost.traverse((o) => { if (o.isMesh) o.material = ghostOk; });
    ghost.visible = false;
    this.m.root.add(ghost);
    this.mode = { type: 'place', defId, builderId, ghost };
    this.emit('mode');
  }

  beginAbility(entityId, abilityId) {
    this.cancelMode();
    const e = this.m.get(entityId);
    const ab = this.m.abilityFor(e, abilityId);
    if (!ab) return;
    if (!ab.targeted) {
      if (this.planner.active) {
        this.planner.add({ unitIds: [entityId], type: 'ability', abilityId, x: e.x, z: e.z, label: ab.name, units: summarize([e]) });
        return;
      }
      const r = this.m.useAbility(entityId, abilityId);
      if (!r.ok) this.emit('toast', { text: r.reason, kind: 'warn' });
      this.emit('selection');
      return;
    }
    const ring = new THREE.Mesh(new THREE.RingGeometry(ab.range - 1.5, ab.range, 96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: abilityId === 'nuclear' ? '#ffd43b' : '#ff8787', transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }));
    ring.position.set(e.x, 1, e.z);
    const cross = new THREE.Mesh(new THREE.RingGeometry(ab.splash * 0.9, ab.splash, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffe066', transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
    cross.visible = false;
    this.m.root.add(ring, cross);
    this.mode = { type: 'ability', entityId, abilityId, ring, cross, ab };
    this.emit('mode');
  }

  _hover(g) {
    const md = this.mode;
    if (md.type === 'place') {
      const ok = this.m.canPlace(this.m.local.index, md.defId, g.x, g.z).ok;
      md.ghost.visible = true;
      md.ghost.position.set(g.x, this.m.world.height(g.x, g.z), g.z);
      md.ghost.traverse((o) => { if (o.isMesh) o.material = ok ? ghostOk : ghostBad; });
    } else if (md.type === 'ability') {
      md.cross.visible = true;
      md.cross.position.set(g.x, Math.max(0, this.m.world.height(g.x, g.z)) + 1, g.z);
    }
  }

  // Called with a world point from a 3D tap or the Target Map.
  confirmMode(g) {
    const md = this.mode;
    if (!md) return;
    if (md.type === 'place') {
      const r = this.m.orderBuild(md.builderId, md.defId, g.x, g.z);
      if (!r.ok) { this._hover(g); this.emit('toast', { text: r.reason, kind: 'warn' }); return; }
      this.emit('toast', { text: `Building ${BUILDINGS[md.defId].name}`, kind: 'info' });
      this.cancelMode();
      return;
    }
    if (md.type === 'ability') {
      const e = this.m.get(md.entityId);
      if (!e) { this.cancelMode(); return; }
      if (Math.hypot(g.x - e.x, g.z - e.z) > md.ab.range) { this._hover(g); this.emit('toast', { text: 'Out of range', kind: 'warn' }); return; }
      if (this.planner.active) {
        this.planner.add({ unitIds: [e.id], type: 'ability', abilityId: md.abilityId, x: g.x, z: g.z, label: md.ab.name, units: summarize([e]) });
        this.emit('toast', { text: `Step added to plan: ${md.ab.name}`, kind: 'info' });
        this.cancelMode();
        return;
      }
      const r = this.m.useAbility(md.entityId, md.abilityId, g);
      if (!r.ok) { this.emit('toast', { text: r.reason, kind: 'warn' }); return; }
      this.cancelMode();
      if (r.projectile) this.emit('launched', r.projectile);
      this.emit('selection');
    }
  }

  cancelMode() {
    const md = this.mode;
    if (!md) return;
    if (md.ghost) this.m.root.remove(md.ghost);
    if (md.ring) { this.m.root.remove(md.ring, md.cross); md.ring.geometry.dispose(); md.cross.geometry.dispose(); }
    this.mode = null;
    this.emit('mode');
  }

  update() {
    let changed = false;
    for (const id of this.selection) if (!this.m.get(id)) { this.selection.delete(id); changed = true; }
    for (const e of this.m.entities.values()) e.ring.visible = this.selection.has(e.id) && e.obj.visible;
    if (this.mode?.type === 'ability') {
      const e = this.m.get(this.mode.entityId);
      if (!e) this.cancelMode();
      else this.mode.ring.position.set(e.x, 1, e.z);
    }
    if (changed) this.emit('selection');
  }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
}

function summarize(units) {
  const c = {};
  for (const u of units) c[u.def.name] = (c[u.def.name] || 0) + 1;
  return Object.entries(c).map(([n, k]) => (k > 1 ? `${k}× ${n}` : n)).join(', ');
}

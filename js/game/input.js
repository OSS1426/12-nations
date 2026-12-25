// Turns taps and clicks into selections and orders. Works the same with a
// finger or a mouse: tap a unit to select it, tap the ground to move there,
// tap an enemy to attack it. The order buttons switch the next tap to
// Attack (attack-move: fight anything on the way) or Patrol. Right-click also
// gives orders on desktop.

import * as THREE from 'three';
import { getGhost } from './models.js';
import { BUILDINGS, MINES } from '../data/buildings.js';
import { MOVE_ORDERS, smoothCourse, resample } from './match.js';

const ghostOk = new THREE.MeshBasicMaterial({ color: '#69db7c', transparent: true, opacity: 0.45, depthWrite: false });
const ghostBad = new THREE.MeshBasicMaterial({ color: '#ff6b6b', transparent: true, opacity: 0.45, depthWrite: false });
const PIN_COLOURS = { move: '#4dabf7', amove: '#ff6b6b', attack: '#ff6b6b', patrol: '#51cf66', unload: '#ffd43b', airdrop: '#ffd43b', board: '#ffd43b', strike: '#ffd43b', full: '#ff3b30' };
const ringCache = new Map();
function ringGeo(r, w = 1.4) {
  const key = `${Math.round(r)}:${w}`;
  if (!ringCache.has(key)) ringCache.set(key, new THREE.RingGeometry(Math.max(0.1, r - w), r, Math.min(128, 24 + Math.round(r))).rotateX(-Math.PI / 2));
  return ringCache.get(key);
}
const pinMats = {};
function pinMat(c) { return (pinMats[c] ||= new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide })); }
const courseMat = new THREE.LineBasicMaterial({ color: '#ff6b5a', transparent: true, opacity: 0.9, depthWrite: false });
const courseDot = new THREE.SphereGeometry(1, 8, 6);
const courseDotMat = new THREE.MeshBasicMaterial({ color: '#ff3b30', transparent: true, opacity: 0.75, depthWrite: false });
// mine course handles: start (green), end (red) and the pivots between (yellow)
const handleGeo = new THREE.SphereGeometry(1, 14, 10);
const handleRing = new THREE.RingGeometry(1.25, 1.7, 28).rotateX(-Math.PI / 2);
const handleMats = ['#51cf66', '#ffd43b', '#ff6b6b', '#ffffff'].map((c) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false }));
export const COURSE_PIVOTS = 5;
const pinHead = new THREE.ConeGeometry(1.3, 3.2, 10).rotateX(Math.PI);
const pinBall = new THREE.SphereGeometry(1.1, 12, 8);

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
    this.multi = false; // picking units of different kinds (see setMulti)
    this.box = null; // the box being dragged around them
    this.ray = new THREE.Raycaster();
    this.pointers = new Map();
    this.lastTap = { t: 0, id: null };
    this.marks = new THREE.Group();
    this.rings = new THREE.Group();
    this.pings = [];
    match.root.add(this.marks, this.rings);
    this.lines = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: '#ffffff', dashSize: 2.5, gapSize: 2, transparent: true, opacity: 0.55, depthWrite: false }));
    this.lines.frustumCulled = false;
    match.root.add(this.lines);
    this._on = {
      down: (e) => this._down(e),
      up: (e) => this._up(e),
      move: (e) => this._move(e),
      ctx: (e) => { e.preventDefault(); },
      key: (e) => this._key(e),
      grab: (e) => this._grabHandle(e),
      drag: (e) => this._dragHandle(e),
      drop: (e) => this._dropHandle(e),
    };
    // capture phase: a finger on a mine-course handle drags it instead of the map
    window.addEventListener('pointerdown', this._on.grab, true);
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
    window.removeEventListener('pointerdown', this._on.grab, true);
    this.cancelMode();
    this.setMulti(false);
    this.m.root.remove(this.marks, this.rings, this.lines);
  }

  _down(e) {
    if (this.steering) this.steerAt = this.ndc(e);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, t: performance.now(), button: e.button, moved: false });
    if (this.pointers.size > 1) { for (const p of this.pointers.values()) p.moved = true; this._box(null); }
    else if (this.multi && !this.mode && e.button === 0) this.box = { x0: e.clientX, y0: e.clientY, x1: e.clientX, y1: e.clientY, on: false };
  }

  _move(e) {
    const p = this.pointers.get(e.pointerId);
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 9) p.moved = true;
    if (this.steering) { this.steerAt = this.ndc(e); return; }
    if (this.box && p?.moved) { this._box({ ...this.box, x1: e.clientX, y1: e.clientY, on: true }); return; }
    if (this.mode && e.pointerType === 'mouse') {
      const g = this.pickGround(this.ndc(e));
      if (g) this._hover(g);
    }
  }

  _up(e) {
    const p = this.pointers.get(e.pointerId);
    this.pointers.delete(e.pointerId);
    const box = this.box;
    if (box) { this._box(null); if (box.on) { this._pickBox(box); return; } }
    if (!p || p.moved || performance.now() - p.t > 500) return;
    if (e.target !== this.dom) return;
    this.tap(this.ndc(e), { right: p.button === 2, shift: e.shiftKey });
  }

  _key(e) {
    if (e.target.closest?.('input,textarea')) return;
    const k = e.key.toLowerCase();
    if (k === 'escape') {
      if (this.mode) this.cancelMode();
      else if (this.multi) this.setMulti(false);
      else if (this.rig.follow) this.rig.stopFollow();
      else this.clearSelection();
    }
    if (k === 'q' && !e.ctrlKey && !e.metaKey && !this.m.over) this.setMulti(!this.multi);
    if (!this.ownUnits().length) return;
    if (k === 'delete' || (k === 'x' && !e.ctrlKey)) this.m.stop(this.ownUnits().map((u) => u.id));
    if (k === 'a' && e.shiftKey) this.beginOrder('attack');
    if (k === 'b' && e.shiftKey) this.m.recallAir(this.m.local.index, this.ownUnits().filter((u) => u.domain === 'air').map((u) => u.id));
    if (k === 'p' && e.shiftKey) this.beginOrder('patrol');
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

  pickRubble(ndc) {
    if (!this.m.rubble.length) return null;
    this.ray.setFromCamera(ndc, this.camera);
    const hits = this.ray.intersectObjects(this.m.rubble.filter((r) => r.obj.visible).map((r) => r.proxy), false);
    return hits.length ? this.m.rubbleById(hits[0].object.userData.rubbleId) : null;
  }

  pickGround(ndc) {
    this.ray.setFromCamera(ndc, this.camera);
    const hits = this.ray.intersectObjects([this.m.world.terrainMesh, this.m.world.waterMesh], true);
    if (!hits.length) return null;
    const p = hits[0].point;
    return { x: p.x, z: p.z };
  }

  // ------------------------------------------------------------ taps
  tap(ndc, { right = false, shift = false } = {}) {
    if (this.steering) return;
    if (this.pendingAttack) { this.pendingAttack = null; this.emit('pick-weapon', null); }
    if (this.mode) {
      const ent = this.mode.type !== 'place' && this.mode.type !== 'course' ? this.pickEntity(ndc) : null;
      const g = ent ? { x: ent.x, z: ent.z } : this.pickGround(ndc);
      if (g) this.confirmMode(g, ent);
      return;
    }
    const ent = this.pickEntity(ndc);
    const own = this.ownSelected();
    const L = this.m.local.index;
    if (this.multi && !right) {
      if (ent?.owner !== L) return;
      if (ent.kind !== 'unit') { this.emit('toast', { text: 'Pick units: tap them, or drag a box around them', kind: 'info' }); return; }
      const now = performance.now();
      if (now - this.lastTap.t < 380 && this.lastTap.id === ent.id) {
        for (const u of this.m.entities.values()) if (u.owner === L && u.defId === ent.defId && u.kind === 'unit' && !u.carrier) this.selection.add(u.id);
        this.emit('selection');
      } else this.select([ent.id], true);
      this.lastTap = { t: now, id: ent.id };
      return;
    }
    if (!ent) {
      const rb = this.pickRubble(ndc);
      if (rb && rb.owner === L) {
        const builders = own.filter((u) => u.def.builder);
        if (builders.length) {
          builders.forEach((b, i) => this.m.orderSalvage(b.id, rb.id, shift || i > 0));
          this.emit('toast', { text: 'Clearing the rubble: 70% of the cost comes back', kind: 'info' });
          this.ping(rb.x, rb.z, 'move');
          this.emit('order', { type: 'repair', point: rb });
        } else this.emit('toast', { text: 'Rubble: select a builder and tap it to recover 70% of the cost', kind: 'info' });
        return;
      }
    }
    if (ent) {
      if (ent.owner === L) {
        const units = own.filter((u) => u.kind === 'unit');
        const builders = own.filter((u) => u.def.builder || u.def.seaBuilder);
        if (!right && builders.length && builders.length === own.length && ent.kind === 'building' && (!ent.constructed || ent.hp < ent.maxHp) && builders.some((b) => this.m._worksOn(b, ent))) {
          for (const b of builders) if (this.m._worksOn(b, ent)) this.m.orderRepair(b.id, ent.id, shift);
          this.emit('toast', { text: ent.constructed ? 'Repairing' : 'Resuming construction', kind: 'info' });
          this.emit('order', { type: 'repair', point: ent });
          return;
        }
        // ground units tapping their own transport ship climb aboard
        const walkers = units.filter((u) => u.domain === 'ground');
        if (ent.cargo && walkers.length && walkers.length === units.length && !this.selection.has(ent.id)) {
          const r = this.m.boardTransport(walkers.map((u) => u.id), ent.id);
          if (r && r.ok === false) this.emit('toast', { text: r.reason, kind: 'warn' });
          else { this.emit('toast', { text: `Boarding the ${ent.def.name.toLowerCase()}`, kind: 'info' }); this.ping(ent.x, ent.z, 'board'); this.emit('order', { type: 'board' }); }
          return;
        }
        if (right && units.length) { this.command({ x: ent.x, z: ent.z }); return; }
        const now = performance.now();
        if (now - this.lastTap.t < 380 && this.lastTap.id === ent.id && ent.kind === 'unit') {
          this.selectAllOfType(ent.defId);
        } else {
          this.select([ent.id], shift);
        }
        this.lastTap = { t: now, id: ent.id };
        return;
      }
      // an ally is not a target: our units join them (double-tapping still looks at them)
      if (this.m.allied(ent.owner, L)) { if (right || own.some((u) => u.kind === 'unit')) this.command({ x: ent.x, z: ent.z }); else this.select([ent.id]); return; }
      if (own.some((u) => u.kind === 'unit')) { this.command({ x: ent.x, z: ent.z }, ent); return; }
      this.select([ent.id]);
      return;
    }
    const g = this.pickGround(ndc);
    if (!g) return;
    if (own.some((u) => u.kind === 'unit')) this.command(g);
    else if (own.length === 1 && own[0].kind === 'building' && own[0].def.produces) {
      this.m.setRally(own[0].id, g.x, g.z);
      this.ping(g.x, g.z, 'move');
      this.emit('toast', { text: 'Rally point set', kind: 'info' });
    } else this.clearSelection();
  }

  // Weapons the selected units could attack with: guns, and each missile type.
  attackOptions(units, target, point) {
    const opts = new Map();
    for (const u of units) {
      const guns = target ? this.m.canHit(u, target) : u.weapons.length > 0;
      if (guns) { const o = opts.get('guns') || { id: 'guns', name: 'Guns', n: 0 }; o.n++; opts.set('guns', o); }
      for (const ab of this.m.strikeAbilities(u, target, point)) {
        const o = opts.get(ab.id) || { id: ab.id, name: ab.name, n: 0, salvo: ab.salvo || 0 };
        o.n++;
        opts.set(ab.id, o);
      }
    }
    return [...opts.values()];
  }

  // The player picked a weapon in the attack picker (null: automatic).
  finishAttack(weapon) {
    const pa = this.pendingAttack;
    this.pendingAttack = null;
    this.emit('pick-weapon', null);
    if (pa) this.command(pa.point, pa.target && this.m.get(pa.target.id) ? pa.target : null, pa.kind, weapon || null);
  }

  // kind: 'move' | 'attack' (attack-move / attack a target) | 'patrol'
  // weapon: undefined asks the player when there is a choice of weapons.
  command(point, target = null, kind = null, weapon = undefined) {
    const units = this.ownUnits();
    if (!units.length) return;
    const ids = units.map((u) => u.id);
    kind ||= target ? 'attack' : 'move';
    if ((target || kind === 'attack') && weapon === undefined) {
      const options = this.attackOptions(units, target, point);
      if (options.length > 1) {
        this.pendingAttack = { point, target, kind };
        this.emit('pick-weapon', { options, target });
        return;
      }
      weapon = null;
    }
    if (this.planner.active) {
      let step;
      const wname = weapon && weapon !== 'guns' ? ` (${this.m.abilityFor(units.find((u) => this.m.abilityFor(u, weapon)), weapon)?.name || weapon})` : '';
      if (target) step = { unitIds: ids, type: 'attack', targetId: target.id, x: target.x, z: target.z, weapon, label: `Attack ${target.def.name}${wname}` };
      else if (kind === 'attack') step = { unitIds: ids, type: 'amove', x: point.x, z: point.z, weapon, label: `Attack this area${wname}` };
      else if (kind === 'patrol') step = { unitIds: ids, type: 'patrol', x: point.x, z: point.z, label: 'Patrol' };
      else step = { unitIds: ids, type: 'move', x: point.x, z: point.z, label: 'Move' };
      step.units = summarize(units);
      this.planner.add(step);
      this.emit('toast', { text: `Step added to plan: ${step.label}`, kind: 'info' });
      return;
    }
    let r;
    if (target) r = this.m.orderAttack(ids, target.id, weapon);
    else if (kind === 'attack') r = this.m.orderAttackMove(ids, point.x, point.z, weapon);
    else if (kind === 'patrol') r = this.m.orderPatrol(ids, point.x, point.z);
    else r = this.m.orderMove(ids, point.x, point.z);
    if (r && r.ok === false && r.reason) this.emit('toast', { text: r.reason, kind: 'warn' });
    this.ping(point.x, point.z, target ? 'attack' : kind === 'attack' ? 'amove' : kind);
    this.emit('order', { type: target ? 'attack' : kind, point });
  }

  // ------------------------------------------------------------ selection
  // Multi-select: every tap adds a unit of any kind or takes it out again, and
  // dragging a box adds everything inside it. Taps give no orders until it is
  // switched off; the group stays selected.
  setMulti(on) {
    if (on === this.multi) return;
    if (on) {
      this.cancelMode();
      this.pendingAttack = null;
      for (const e of this.selected()) if (e.owner !== this.m.local.index || e.kind !== 'unit') this.selection.delete(e.id);
    }
    this.multi = on;
    this._box(null);
    this.rig.setSelecting(on);
    this.emit('multi', { on });
    this.emit('selection');
  }

  _box(b) { if (!b && !this.box) return; this.box = b; this.emit('box', b?.on ? b : null); }

  _pickBox(b) {
    const r = this.dom.getBoundingClientRect(), L = this.m.local.index, v = new THREE.Vector3();
    const x0 = Math.min(b.x0, b.x1), x1 = Math.max(b.x0, b.x1), y0 = Math.min(b.y0, b.y1), y1 = Math.max(b.y0, b.y1);
    const ids = [];
    for (const e of this.m.entities.values()) {
      if (e.owner !== L || e.kind !== 'unit' || e.dead || e.carrier || !e.obj.visible) continue;
      v.copy(e.obj.position).project(this.camera);
      if (v.z > 1) continue;
      const x = r.left + ((v.x + 1) / 2) * r.width, y = r.top + ((1 - v.y) / 2) * r.height;
      if (x >= x0 && x <= x1 && y >= y0 && y <= y1) ids.push(e.id);
    }
    if (ids.length) { for (const id of ids) this.selection.add(id); this.emit('selection'); }
    return ids.length;
  }

  // Multi-select: all units of a kind join the group, or leave it when all of
  // them are in it already.
  toggleKind(defId) {
    const L = this.m.local.index, all = [...this.m.entities.values()].filter((u) => u.owner === L && u.defId === defId && u.kind === 'unit' && !u.carrier);
    const out = all.every((u) => this.selection.has(u.id));
    for (const u of all) if (out) this.selection.delete(u.id); else this.selection.add(u.id);
    this.emit('selection');
  }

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

  // Every unit of this kind we own, anywhere on the map.
  selectAllOfType(defId) {
    const L = this.m.local.index;
    const ids = [...this.m.entities.values()].filter((u) => u.owner === L && u.defId === defId && !u.carrier).map((u) => u.id);
    this.lastSelectAll = defId;
    this.select(ids);
    return ids.length;
  }

  clearSelection() {
    if (!this.selection.size) return;
    this.selection.clear();
    this.emit('selection');
  }

  selected() { return [...this.selection].map((id) => this.m.get(id)).filter((e) => e && !e.dead && !e.carrier); }
  ownSelected() { return this.selected().filter((e) => e.owner === this.m.local.index); }
  ownUnits() { return this.ownSelected().filter((e) => e.kind === 'unit' && !e.drop); }

  selectArmy(filter = (u) => u.weapons.length) {
    const L = this.m.local.index;
    this.select([...this.m.entities.values()].filter((u) => u.owner === L && u.kind === 'unit' && !u.carrier && filter(u)).map((u) => u.id));
  }

  // ------------------------------------------------------------ modes
  // (each of them ends the picking of units: the group is complete)
  beginOrder(kind) {
    if (!this.ownUnits().length) return;
    this.setMulti(false);
    this.cancelMode();
    this.mode = { type: 'order', order: kind };
    this.emit('mode');
  }

  // Full attack: the next tap picks the target for every capable unit and launcher.
  beginFullAttack() {
    this.setMulti(false);
    this.cancelMode();
    this.mode = { type: 'full' };
    this.emit('mode');
  }

  beginPlacement(defId, builderId) {
    this.setMulti(false);
    this.cancelMode();
    const ghost = getGhost(defId, ghostOk);
    ghost.visible = false;
    const def = BUILDINGS[defId];
    const extra = new THREE.Group();
    if (def.radar) extra.add(this._ring(def.radar, '#3bc9db', 1.6));
    if (def.weapon) extra.add(this._ring(def.weapon.range, '#ff8787', 1.2));
    if (def.vision) extra.add(this._ring(def.vision, '#ffffff', 0.6, 0.35));
    ghost.add(extra);
    this.m.root.add(ghost);
    this.mode = { type: 'place', defId, builderId, ghost };
    this.emit('mode');
  }

  beginAbility(entityId, abilityId) {
    this.setMulti(false);
    this.cancelMode();
    const e = this.m.get(entityId);
    const ab = this.m.abilityFor(e, abilityId);
    if (!ab) return;
    // (the mine course comes first: it is not a one-tap ability)
    if (ab.course) {
      // sea mines: tap the start and the end of the line; 5 pivots appear on it.
      // Drag any point (or tap it, then tap its new spot) to bend the course, then Apply.
      const line = new THREE.Line(new THREE.BufferGeometry(), courseMat);
      line.frustumCulled = false;
      line.renderOrder = 20;
      const dots = new THREE.InstancedMesh(courseDot, courseDotMat, MINES.max);
      dots.count = 0;
      dots.frustumCulled = false;
      const handles = new THREE.Group();
      handles.renderOrder = 30;
      this.m.root.add(line, dots, handles);
      this.mode = { type: 'course', stage: 'start', entityId, abilityId, ab, pts: [], line, dots, handles, sel: -1, pins: [] };
      this.emit('mode');
      return;
    }
    if (!ab.targeted) {
      if (this.planner.active && !ab.toggle && !ab.upgrade) {
        this.planner.add({ unitIds: [entityId], type: 'ability', abilityId, x: e.x, z: e.z, label: ab.name, units: summarize([e]) });
        return;
      }
      const r = this.m.useAbility(entityId, abilityId);
      if (r && r.ok === false) this.emit('toast', { text: r.reason, kind: 'warn' });
      this.emit('selection');
      return;
    }
    const ring = new THREE.Mesh(ringGeo(ab.range, Math.max(1.5, ab.range / 120)), new THREE.MeshBasicMaterial({ color: ab.nuke ? '#ffd43b' : '#ff8787', transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide }));
    ring.position.set(e.x, 1, e.z);
    const r = ab.splash ? ab.splash + (ab.spread || 0) : 8;
    const cross = new THREE.Mesh(ringGeo(r, Math.max(1, r * 0.1)), new THREE.MeshBasicMaterial({ color: '#ffe066', transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
    cross.visible = false;
    this.m.root.add(ring, cross);
    // salvo weapons: choose how many to fire (up to the maximum), then the targets
    this.mode = { type: 'ability', entityId, abilityId, ring, cross, ab, pts: [], pins: [], count: ab.salvo || 1 };
    this.emit('mode');
  }

  // The super weapon: tap to set the aim (tap again to move it), then Fire.
  beginSuper(def) {
    this.setMulti(false);
    this.cancelMode();
    const L = this.m.local.index;
    const mat = (o) => new THREE.MeshBasicMaterial({ color: def.color, transparent: true, opacity: o, depthWrite: false, depthTest: false, side: THREE.DoubleSide });
    const ring = new THREE.Group(), cross = new THREE.Group();
    const R = def.aim === 'steer' ? 14 : def.r;
    if (def.aim === 'line') {
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(def.r * 2, 9).rotateX(-Math.PI / 2), mat(0.45)), tip = new THREE.Mesh(ringGeo(5, 1.4), mat(0.95));
      cross.add(bar, tip);
    } else cross.add(new THREE.Mesh(ringGeo(R, Math.max(1.6, R * 0.05)), mat(0.95)), new THREE.Mesh(ringGeo(R * 0.55, 0.9), mat(0.6)), new THREE.Mesh(ringGeo(3.4, 1.3), mat(0.95)), new THREE.Mesh(new THREE.CircleGeometry(R, 48).rotateX(-Math.PI / 2), mat(0.12)));
    cross.traverse((o) => { o.renderOrder = 28; });
    cross.visible = false;
    this.m.root.add(ring, cross);
    this.mode = { type: 'super', def, ring, cross, at: null, a: null, owner: L };
    this.emit('mode');
  }
  _superAim(md, g) {
    md.cross.visible = true;
    md.cross.position.set(g.x, Math.max(0, this.m.world.height(g.x, g.z)) + 1.5, g.z);
    if (md.def.aim === 'line') { md.a = this.m.supers.bestCut(this.m.local.index, g.x, g.z); md.cross.rotation.y = -md.a; }
  }
  fireSuper() {
    const md = this.mode;
    if (md?.type !== 'super' || !md.at) return;
    const r = this.m.superWeapon(this.m.local.index, md.at.x, md.at.z, md.a);
    if (r && r.ok === false) { this.emit('toast', { text: r.reason || 'Not available', kind: 'warn' }); return; }
    this.cancelMode();
  }

  // Steering the ray: the pointer leads, the ray follows.
  _steer(dt) {
    const s = this.m.supers.live.find((q) => q.by === this.m.local.index && q.def.aim === 'steer');
    const age = s ? this.m.time - s.t0 - s.def.lead : -1, on = !!s && age > -0.8 && age < s.def.steer;
    if (on !== !!this.steering) { this.steering = on; this.rig.controls.enabled = !on; this.emit('steer', { on }); }
    if (!on || !this.steerAt) return;
    this.steerT = (this.steerT || 0) - dt;
    if (this.steerT > 0) return;
    this.steerT = this.m.role === 'client' ? 0.15 : 0.05;
    const g = this.pickGround(this.steerAt);
    if (g) this.m.superSteer(this.m.local.index, g.x, g.z);
  }

  // Salvo targeting: each tap adds a target; Fire launches the chosen number
  // of missiles, shared out over the targets (all at one target if only one).
  _addSalvoPoint(md, g) {
    md.pts.push({ x: g.x, z: g.z });
    const pin = new THREE.Mesh(ringGeo(md.ab.splash || 8, Math.max(1, (md.ab.splash || 8) * 0.18)), new THREE.MeshBasicMaterial({ color: '#ffd43b', transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }));
    pin.position.set(g.x, Math.max(0, this.m.world.height(g.x, g.z)) + 1.2 + md.pts.length * 0.15, g.z);
    this.m.root.add(pin);
    md.pins.push(pin);
    if (md.pts.length >= md.count) this.fireSalvo();
    else this.emit('mode');
  }

  // More or fewer missiles in this salvo.
  setSalvoCount(delta) {
    const md = this.mode;
    if (md?.type !== 'ability' || !md.ab.salvo) return;
    md.count = Math.max(1, Math.min(md.ab.salvo, md.count + delta));
    if (md.pts.length >= md.count) this.fireSalvo();
    else this.emit('mode');
  }

  fireSalvo() {
    const md = this.mode;
    if (md?.type !== 'ability' || !md.pts.length) return;
    const list = Array.from({ length: md.count }, (_, i) => md.pts[i % md.pts.length]);
    this._useAbilityAt(md, list);
  }

  // ---- sea mine course: start, end, and COURSE_PIVOTS points between them
  _coursePoint(md, g) {
    const p = { x: g.x, z: g.z };
    if (md.stage === 'start') {
      md.pts = [p];
      md.stage = 'end';
    } else if (md.stage === 'end') {
      const a = md.pts[0];
      if (Math.hypot(p.x - a.x, p.z - a.z) < MINES.spacing * 2) { this.emit('toast', { text: 'Tap the end point further from the start', kind: 'warn' }); return; }
      const n = COURSE_PIVOTS + 1;
      md.pts = Array.from({ length: n + 1 }, (_, i) => ({ x: a.x + ((p.x - a.x) * i) / n, z: a.z + ((p.z - a.z) * i) / n }));
      md.stage = 'edit';
    } else if (md.sel >= 0) {
      md.pts[md.sel] = p;
      md.sel = -1;
    } else {
      this.emit('toast', { text: 'Drag a point to move it, or tap a point and then its new spot', kind: 'info' });
      return;
    }
    this._drawCourse(md);
    this.emit('mode');
  }

  // Start over: tap a new start point.
  undoCourse() {
    const md = this.mode;
    if (md?.type !== 'course' || !md.pts.length) return;
    md.pts = [];
    md.stage = 'start';
    md.sel = -1;
    this._drawCourse(md);
    this.emit('mode');
  }

  // The smoothed course, its handles and where each mine will go.
  _drawCourse(md) {
    const curve = smoothCourse(md.pts);
    const pos = [];
    for (const q of curve) pos.push(q.x, 1.2, q.z);
    md.line.geometry.dispose();
    md.line.geometry = new THREE.BufferGeometry();
    md.line.geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    const mines = md.pts.length > 1 ? resample(curve, MINES.spacing).filter((q) => this.m.world.isSea(q.x, q.z)) : [];
    md.mines = mines.length;
    const M = new THREE.Matrix4();
    const n = Math.min(mines.length, MINES.max);
    for (let i = 0; i < n; i++) md.dots.setMatrixAt(i, M.makeTranslation(mines[i].x, 0.8, mines[i].z));
    md.dots.count = n;
    md.dots.instanceMatrix.needsUpdate = true;
    // handles
    const hs = md.handles;
    while (hs.children.length > md.pts.length) hs.remove(hs.children[hs.children.length - 1]);
    md.pts.forEach((q, i) => {
      let h = hs.children[i];
      if (!h) {
        h = new THREE.Group();
        h.add(new THREE.Mesh(handleGeo, handleMats[1]), new THREE.Mesh(handleRing, handleMats[3]));
        h.children.forEach((c) => { c.renderOrder = 30; });
        hs.add(h);
      }
      const last = md.stage === 'edit' && i === md.pts.length - 1;
      h.children[0].material = handleMats[i === 0 ? 0 : last ? 2 : 1];
      h.children[1].visible = i === md.sel;
      h.position.set(q.x, Math.max(0, this.m.world.height(q.x, q.z)) + 2, q.z);
    });
    this._scaleHandles(md);
  }

  // Handles keep the same size on screen at any zoom.
  _scaleHandles(md) {
    for (const h of md.handles.children) {
      const d = this.camera.position.distanceTo(h.position);
      h.scale.setScalar(THREE.MathUtils.clamp(d * 0.018, 1.2, 9));
    }
  }

  // The handle under a screen point (within a finger's reach), or -1.
  _handleAt(e) {
    const md = this.mode;
    if (md?.type !== 'course' || !md.pts.length) return -1;
    const r = this.dom.getBoundingClientRect();
    const reach = e.pointerType === 'mouse' ? 18 : 30;
    const v = new THREE.Vector3();
    let best = -1, bd = reach;
    md.handles.children.forEach((h, i) => {
      v.copy(h.position).project(this.camera);
      if (v.z > 1) return;
      const x = r.left + ((v.x + 1) / 2) * r.width, y = r.top + ((1 - v.y) / 2) * r.height;
      const d = Math.hypot(x - e.clientX, y - e.clientY);
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }

  _grabHandle(e) {
    const md = this.mode;
    if (md?.type !== 'course' || md.stage !== 'edit' || e.target !== this.dom || md.drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const i = this._handleAt(e);
    if (i < 0) return;
    // keep the map still: the camera never sees this finger
    e.stopPropagation();
    e.preventDefault();
    md.drag = { i, id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
    try { this.dom.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    window.addEventListener('pointermove', this._on.drag, true);
    window.addEventListener('pointerup', this._on.drop, true);
    window.addEventListener('pointercancel', this._on.drop, true);
  }

  _dragHandle(e) {
    const md = this.mode;
    const dr = md?.drag;
    if (!dr || e.pointerId !== dr.id) return;
    e.stopPropagation();
    if (!dr.moved && Math.hypot(e.clientX - dr.x, e.clientY - dr.y) < 6) return;
    dr.moved = true;
    const g = this.pickGround(this.ndc(e));
    if (!g) return;
    md.pts[dr.i] = { x: g.x, z: g.z };
    md.sel = -1;
    this._drawCourse(md);
    if (!dr.raf) dr.raf = requestAnimationFrame(() => { dr.raf = 0; if (this.mode === md) this.emit('mode'); });
  }

  _dropHandle(e) {
    const md = this.mode;
    const dr = md?.drag;
    if (dr && e.pointerId !== dr.id) return;
    window.removeEventListener('pointermove', this._on.drag, true);
    window.removeEventListener('pointerup', this._on.drop, true);
    window.removeEventListener('pointercancel', this._on.drop, true);
    if (!dr) return;
    e.stopPropagation();
    try { this.dom.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    md.drag = null;
    // a tap on a point (no drag) selects it: the next tap moves it there
    if (!dr.moved && e.type === 'pointerup') md.sel = md.sel === dr.i ? -1 : dr.i;
    this._drawCourse(md);
    this.emit('mode');
  }

  finishCourse() {
    const md = this.mode;
    if (md?.type !== 'course') return;
    if (md.stage !== 'edit') { this.emit('toast', { text: md.stage === 'start' ? 'Tap the start point on the sea' : 'Tap the end point on the sea', kind: 'warn' }); return; }
    this._useAbilityAt(md, md.pts);
  }

  _hover(g) {
    const md = this.mode;
    if (md.type === 'place') {
      const c = this.m.canPlace(this.m.local.index, md.defId, g.x, g.z);
      const ok = c.ok;
      md.ghost.visible = true;
      const at = c.x != null ? c : g;
      md.ghost.position.set(at.x, BUILDINGS[md.defId].sea ? 0 : this.m.world.height(at.x, at.z), at.z);
      md.ghost.rotation.y = Math.atan2(at.z, at.x) + Math.PI; // faces the middle of the map, as it will be built
      md.ghost.traverse((o) => { if (o.isMesh && o.parent !== md.ghost.children[md.ghost.children.length - 1]) o.material = ok ? ghostOk : ghostBad; });
    } else if (md.type === 'super') {
      if (!md.at) this._superAim(md, g);
    } else if (md.type === 'ability') {
      md.cross.visible = true;
      md.cross.position.set(g.x, Math.max(0, this.m.world.height(g.x, g.z)) + 1, g.z);
    }
  }

  // Called with a world point from a 3D tap or the Target Map.
  confirmMode(g, ent = null) {
    const md = this.mode;
    if (!md) return;
    const spared = ent && (md.type === 'full' || (md.type === 'order' && md.order === 'attack')) ? this.m.spared(this.m.local.index, ent.owner) : null;
    if (spared) { this.emit('toast', { text: spared, kind: 'warn' }); return; }
    if (md.type === 'full') {
      const target = ent && ent.owner !== this.m.local.index ? ent : null;
      this.cancelMode();
      if (this.planner.active) {
        this.planner.add({ unitIds: [], type: 'full', targetId: target?.id ?? null, x: g.x, z: g.z, label: 'Full attack', units: 'Every unit and launcher' });
        this.emit('toast', { text: 'Step added to plan: Full attack', kind: 'info' });
        return;
      }
      const r = this.m.fullAttack(this.m.local.index, g.x, g.z, target?.id ?? null);
      if (r && r.ok === false && r.reason) this.emit('toast', { text: r.reason, kind: 'warn' });
      this.ping(g.x, g.z, 'full');
      this.emit('order', { type: 'full', point: g });
      return;
    }
    if (md.type === 'super') {
      const c = this.m.supers.check(this.m.local.index, g.x, g.z);
      if (!c.ok) { this.emit('toast', { text: c.reason || 'Not available', kind: 'warn' }); return; }
      md.at = { x: g.x, z: g.z };
      this._superAim(md, g);
      this.emit('mode');
      return;
    }
    if (md.type === 'course') { this._coursePoint(md, g); return; }
    if (md.type === 'order') {
      const target = ent && ent.owner !== this.m.local.index && md.order === 'attack' ? ent : null;
      this.cancelMode();
      this.command(g, target, md.order);
      return;
    }
    if (md.type === 'place') {
      const r = this.m.orderBuild(md.builderId, md.defId, g.x, g.z);
      if (!r.ok) { this._hover(g); this.emit('toast', { text: r.reason, kind: 'warn' }); return; }
      this.emit('toast', { text: r.queued ? `${BUILDINGS[md.defId].name} added to the builder's jobs` : `Building ${BUILDINGS[md.defId].name}`, kind: 'info' });
      this.emit('built', { defId: md.defId });
      this.cancelMode();
      return;
    }
    if (md.type === 'ability') {
      const e = this.m.get(md.entityId);
      if (!e) { this.cancelMode(); return; }
      if (Math.hypot(g.x - e.x, g.z - e.z) > md.ab.range) { this._hover(g); this.emit('toast', { text: 'Out of range', kind: 'warn' }); return; }
      if (md.ab.salvo > 1 && !this.planner.active) { this._addSalvoPoint(md, g); return; }
      if (this.planner.active) {
        this.planner.add({ unitIds: [e.id], type: 'ability', abilityId: md.abilityId, x: g.x, z: g.z, label: md.ab.name, units: summarize([e]) });
        this.emit('toast', { text: `Step added to plan: ${md.ab.name}`, kind: 'info' });
        this.cancelMode();
        return;
      }
      this._useAbilityAt(md, g);
    }
  }

  _useAbilityAt(md, target) {
    const r = this.m.useAbility(md.entityId, md.abilityId, target);
    if (r && r.ok === false) {
      this.emit('toast', { text: r.reason, kind: 'warn' });
      if (Array.isArray(target)) this.cancelMode();
      return;
    }
    if (!md.ab.course) for (const g of Array.isArray(target) ? target : [target]) this.ping(g.x, g.z, md.ab.land ? 'unload' : 'attack');
    this.cancelMode();
    if (r?.projectile) this.emit('launched', r.projectile);
    else if (r?.pending) this.emit('launch-pending', { sourceId: md.entityId });
    this.emit('ability', { id: md.abilityId });
    this.emit('selection');
  }

  cancelMode() {
    const md = this.mode;
    if (!md) return;
    if (md.ghost) this.m.root.remove(md.ghost);
    if (md.ring) this.m.root.remove(md.ring, md.cross);
    if (md.drag) this._dropHandle({ pointerId: md.drag.id, type: 'cancel', stopPropagation() {} });
    if (md.line) { this.m.root.remove(md.line, md.dots, md.handles); md.line.geometry.dispose(); md.dots.dispose(); }
    for (const pin of md.pins || []) this.m.root.remove(pin);
    this.mode = null;
    this.emit('mode');
  }

  // ------------------------------------------------------------ markers
  _ring(r, color, w = 1.4, opacity = 0.75) {
    const m = new THREE.Mesh(ringGeo(r, w), new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }));
    m.position.y = 1.2;
    return m;
  }

  // A short expanding ring where an order was given.
  ping(x, z, type = 'move') {
    const m = new THREE.Mesh(ringGeo(4, 1), new THREE.MeshBasicMaterial({ color: PIN_COLOURS[type] || '#fff', transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide }));
    m.position.set(x, Math.max(0, this.m.world.height(x, z)) + 0.8, z);
    this.marks.add(m);
    this.pings.push({ m, t: 0 });
  }

  _updateMarkers(dt) {
    for (let i = this.pings.length - 1; i >= 0; i--) {
      const p = this.pings[i];
      p.t += dt;
      const k = p.t / 0.7;
      if (k >= 1) { this.marks.remove(p.m); p.m.material.dispose(); this.pings.splice(i, 1); continue; }
      p.m.scale.setScalar(0.6 + k * 1.4);
      p.m.material.opacity = 0.95 * (1 - k);
    }
    // destination pins for the selected units
    const own = this.ownUnits();
    const pins = new Map();
    const segs = [];
    for (const u of own) {
      const o = u.order;
      if (!o || !MOVE_ORDERS.has(o.type)) continue;
      let x = o.x, z = o.z;
      if (o.type === 'attack') { const t = this.m.get(o.targetId); if (t && t.obj.visible) { x = t.x; z = t.z; } else { x = o.lx; z = o.lz; } }
      if (x == null) continue;
      const key = `${Math.round(x / 5)},${Math.round(z / 5)}`;
      if (!pins.has(key)) pins.set(key, { x, z, type: o.type });
      if (own.length <= 16) segs.push(u.x, (u.domain === 'air' ? u.y : Math.max(0, this.m.world.height(u.x, u.z))) + 1, u.z, x, Math.max(0, this.m.world.height(x, z)) + 1, z);
      if (o.type === 'patrol' && own.length <= 16) {
        const k2 = `p${Math.round(o.ax / 5)},${Math.round(o.az / 5)}`;
        if (!pins.has(k2)) pins.set(k2, { x: o.ax, z: o.az, type: 'patrol' });
      }
    }
    const kids = this.rings.children.filter((c) => c.userData.pin);
    let n = 0;
    const bob = Math.sin(performance.now() / 220) * 0.6;
    for (const p of pins.values()) {
      if (n > 24) break;
      let pin = kids[n];
      if (!pin) {
        pin = new THREE.Group();
        pin.userData.pin = true;
        pin.add(new THREE.Mesh(pinHead, pinMat('#fff')), new THREE.Mesh(pinBall, pinMat('#fff')), new THREE.Mesh(ringGeo(3.2, 0.7), pinMat('#fff')));
        pin.children[0].position.y = 3.6;
        pin.children[1].position.y = 5.8;
        pin.children[2].position.y = 0.6;
        this.rings.add(pin);
      }
      const c = PIN_COLOURS[p.type] || '#fff';
      for (const ch of pin.children) ch.material = pinMat(c);
      pin.visible = true;
      pin.position.set(p.x, Math.max(0, this.m.world.height(p.x, p.z)), p.z);
      pin.children[0].position.y = 3.6 + bob;
      pin.children[1].position.y = 5.8 + bob;
      n++;
    }
    for (let i = n; i < kids.length; i++) kids[i].visible = false;
    const geo = this.lines.geometry;
    geo.setAttribute('position', new THREE.Float32BufferAttribute(segs, 3));
    this.lines.computeLineDistances();
    this.lines.visible = segs.length > 0;
  }

  // Sensor and weapon ranges around the selected unit or building.
  _updateRanges() {
    const sel = this.selected();
    const want = [];
    if (sel.length && sel.length <= 4) {
      for (const e of sel) {
        if (e.radar) want.push({ e, r: e.radar, c: '#3bc9db', w: 1.6, o: 0.75 });
        const wr = this.m.maxRange(e);
        if (wr) want.push({ e, r: wr, c: e.owner === this.m.local.index ? '#ff922b' : '#ff6b6b', w: 1.1, o: 0.7 });
        if (e.def.heal) want.push({ e, r: e.def.heal.radius, c: '#69db7c', w: 0.8, o: 0.7 });
      }
    }
    const rings = this.rings.children.filter((c) => c.userData.range);
    want.forEach((w, i) => {
      let m = rings[i];
      if (!m) { m = this._ring(10, '#fff'); m.userData.range = true; this.rings.add(m); }
      if (m.userData.r !== w.r || m.userData.w !== w.w) { m.geometry = ringGeo(w.r, w.w); m.userData.r = w.r; m.userData.w = w.w; }
      m.material.color.set(w.c);
      m.material.opacity = w.o;
      m.visible = true;
      m.position.set(w.e.x, Math.max(0, w.e.kind === 'building' ? w.e.y : this.m.world.height(w.e.x, w.e.z)) + 1.2, w.e.z);
    });
    for (let i = want.length; i < rings.length; i++) rings[i].visible = false;
  }

  update(dt = 0.016) {
    let changed = false;
    this._steer(dt);
    for (const id of this.selection) { const e = this.m.get(id); if (!e || e.carrier) { this.selection.delete(id); changed = true; } }
    for (const e of this.m.entities.values()) e.ring.visible = this.selection.has(e.id) && e.obj.visible;
    if (this.mode?.type === 'ability') {
      const e = this.m.get(this.mode.entityId);
      if (!e) this.cancelMode();
      else this.mode.ring.position.set(e.x, 1, e.z);
    }
    if (this.mode?.type === 'order' && !this.ownUnits().length) this.cancelMode();
    if (this.mode?.type === 'course') {
      if (!this.m.get(this.mode.entityId)) this.cancelMode();
      else this._scaleHandles(this.mode);
    }
    this._updateMarkers(dt);
    this._updateRanges();
    if (changed) this.emit('selection');
  }

  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }
}

export function summarize(units) {
  const c = {};
  for (const u of units) c[u.def.name] = (c[u.def.name] || 0) + 1;
  return Object.entries(c).map(([n, k]) => (k > 1 ? `${k}× ${n}` : n)).join(', ');
}

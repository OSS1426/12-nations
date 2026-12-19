// Strategic Battle Planner ("Command & Watch"). In plan mode, orders are not
// carried out straight away: each becomes a numbered step with an optional
// delay. Pressing Command launches every step at once (delays let you send
// scouts first, then bombers, then armour), and you can watch and reinforce
// while the operation unfolds.

import * as THREE from 'three';

const COLOURS = { move: '#4dabf7', attack: '#ff6b6b', amove: '#ff6b6b', patrol: '#51cf66', ability: '#ffd43b', full: '#ff3b30' };
const DELAYS = [0, 10, 20, 30, 45];
let nextStep = 1;

export class Planner extends EventTarget {
  constructor(match) {
    super();
    this.m = match;
    this.active = false;
    this.steps = [];
    this.scheduled = [];
    this.group = new THREE.Group();
    match.root.add(this.group);
    this.running = false;
  }

  toggle(on = !this.active) {
    this.active = on;
    this.changed();
  }

  // step: { unitIds, type, x, z, targetId?, abilityId?, label }
  add(step) {
    const units = step.unitIds.map((id) => this.m.get(id)).filter(Boolean);
    if (!units.length && step.type !== 'full') return null;
    const s = { id: nextStep++, delay: 0, ...step };
    s.marker = this._marker(s, units);
    this.steps.push(s);
    this.changed();
    return s;
  }

  remove(id) {
    const s = this.steps.find((x) => x.id === id);
    if (!s) return;
    this.group.remove(s.marker);
    this.steps = this.steps.filter((x) => x !== s);
    this.changed();
  }

  cycleDelay(id) {
    const s = this.steps.find((x) => x.id === id);
    if (!s) return;
    s.delay = DELAYS[(DELAYS.indexOf(s.delay) + 1) % DELAYS.length];
    this.changed();
  }

  clear() {
    for (const s of this.steps) this.group.remove(s.marker);
    this.steps = [];
    this.changed();
  }

  execute() {
    if (!this.steps.length) return 0;
    const now = this.m.time;
    for (const s of this.steps) {
      this.scheduled.push({ at: now + s.delay, step: s });
      this.group.remove(s.marker);
    }
    const n = this.steps.length;
    this.steps = [];
    this.active = false;
    this.running = true;
    this.changed();
    this.dispatchEvent(new CustomEvent('executed', { detail: n }));
    return n;
  }

  update() {
    if (!this.scheduled.length) { this.running = false; return; }
    const now = this.m.time;
    const due = this.scheduled.filter((x) => x.at <= now);
    this.scheduled = this.scheduled.filter((x) => x.at > now);
    for (const { step: s } of due) {
      const ids = s.unitIds.filter((id) => this.m.get(id));
      if (!ids.length && s.type !== 'full') continue;
      if (s.type === 'move') this.m.orderMove(ids, s.x, s.z);
      else if (s.type === 'amove') this.m.orderAttackMove(ids, s.x, s.z, s.weapon || null);
      else if (s.type === 'patrol') this.m.orderPatrol(ids, s.x, s.z);
      // the target may have moved or be out of sight: attack-move to where it was
      else if (s.type === 'attack') { if (this.m.get(s.targetId)) this.m.orderAttack(ids, s.targetId, s.weapon || null); else this.m.orderAttackMove(ids, s.x, s.z, s.weapon || null); }
      else if (s.type === 'full') this.m.fullAttack(this.m.local.index, s.x, s.z, s.targetId ?? null);
      else if (s.type === 'ability') {
        const r = this.m.useAbility(ids[0], s.abilityId, { x: s.x, z: s.z });
        if (r && r.ok === false) this.dispatchEvent(new CustomEvent('failed', { detail: `${s.label}: ${r.reason}` }));
      }
    }
    if (due.length) this.changed();
  }

  pendingCount() { return this.scheduled.length; }

  _marker(s, units) {
    const g = new THREE.Group();
    const color = COLOURS[s.type];
    const home = this.m.local.home || { x: s.x, z: s.z };
    const cx = units.length ? units.reduce((a, u) => a + u.x, 0) / units.length : home.x;
    const cz = units.length ? units.reduce((a, u) => a + u.z, 0) / units.length : home.z;
    const h = (x, z) => Math.max(0, this.m.world.height(x, z)) + 1.5;
    const pts = [];
    const N = 24;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const x = cx + (s.x - cx) * t, z = cz + (s.z - cz) * t;
      pts.push(new THREE.Vector3(x, h(x, z) + Math.sin(t * Math.PI) * (s.type === 'ability' ? 40 : 6), z));
    }
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineDashedMaterial({ color, dashSize: 3, gapSize: 2, transparent: true, opacity: 0.9 }));
    line.computeLineDistances();
    g.add(line);
    const ring = new THREE.Mesh(new THREE.RingGeometry(3, 4, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide }));
    ring.position.set(s.x, h(s.x, s.z), s.z);
    g.add(ring);
    this.group.add(g);
    s.anchor = new THREE.Vector3(s.x, h(s.x, s.z) + 4, s.z);
    return g;
  }

  changed() { this.dispatchEvent(new Event('change')); }

  dispose() { this.m.root.remove(this.group); }
}

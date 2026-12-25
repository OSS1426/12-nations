// Opening cinematic (about 24 seconds, skippable): a real battle staged with
// the game's own units and effects, a scripted camera and title cards.
//
// Shots: dawn over the ocean, a battle fleet under way, a tank column
// breaking through the border, a MIRV launch followed into the sky, six
// warheads falling on the enemy capitol, and the title.

import * as THREE from 'three';
import { Match } from './match.js';
import { esc } from '../ui/icons.js';

export const INTRO_LENGTH = 24;
const ASSAULT = 5, LAUNCH = 10.4, CHASE_END = 15.5, STRIKE_END = 19.5, TITLE = 19.8;
const CARDS = [
  [0.5, 3.2, 'Twelve nations.'],
  [3.7, 7.1, 'One fragile peace.'],
  [7.7, 10.3, 'Every shot has a price.'],
  [10.8, 14.4, 'Strike first.'],
];
const lerp = (a, b, k) => a + (b - a) * k;
const ease = (k) => k * k * (3 - 2 * k);
const V = (x, y, z) => new THREE.Vector3(x, y, z);

export class Intro {
  // capture: { onFx(t, name, x, y, z, size, kind) } when recording the video
  constructor({ scene, camera, root, sound, onDone, gate = true, capture = null, seed = 41375 }) {
    Object.assign(this, { scene, camera, root, sound, onDone, capture });
    this.t = 0;
    this.started = false;
    this.finished = false;
    this.match = new Match({
      scene, mode: 'real', seed, map: 1,
      players: [{ nationId: 'aquila', local: true }, { nationId: 'boreal', ai: true }],
    });
    const m = this.match;
    m.fog.revealAll = true;
    m.eye = camera.position;
    m.effects.onFx = (name, x, y, z, size, kind) => {
      if (this.capture) this.capture.onFx(this.t, name, x, y, z, size, kind);
      else this.sound?.fx(name, x, y, z, size, kind);
    };
    m.addEventListener('notify', (e) => e.stopImmediatePropagation?.());
    this._stage();
    this.look = new THREE.Vector3();

    root.innerHTML = `<div class="intro">
      <div class="bars top"></div><div class="bars bottom"></div>
      <p class="card" id="introCard"></p>
      <div class="intro-title" id="introTitle"><h1>12 Nations</h1><p>Command. Build. Conquer.</p></div>
      <button class="btn ghost skip" id="introSkip">Skip intro</button>
      <div class="gate" id="introGate" ${gate ? '' : 'hidden'}><button class="btn primary big">Tap to begin</button></div>
    </div>`;
    this.el = { card: root.querySelector('#introCard'), title: root.querySelector('#introTitle'), skip: root.querySelector('#introSkip'), gate: root.querySelector('#introGate') };
    this.el.skip.addEventListener('click', () => this.end());
    this._key = (e) => { if (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter') this.started ? this.end() : this.begin(); };
    window.addEventListener('keydown', this._key);
    if (gate && !(sound?.ctx && sound.ctx.state === 'running')) {
      this.el.gate.addEventListener('click', () => this.begin());
    } else this.begin();
    this._camera(0);
  }

  begin() {
    if (this.started) return;
    this.started = true;
    this.el.gate.hidden = true;
    this.sound?.unlock();
    this.sound?.setMood('intro');
  }

  // Positions and the forces for each shot.
  _stage() {
    const m = this.match, w = m.world;
    const A = m.players[0], B = m.players[1];
    for (const p of m.players) Object.assign(p.stocks, { treasury: 60000, minerals: 9000, oil: 9000 });
    const a = A.home, b = B.home;
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    const dir = { x: (b.x - a.x) / d, z: (b.z - a.z) / d };
    const perp = { x: -dir.z, z: dir.x };
    const at = (base, f, s) => ({ x: base.x + dir.x * f + perp.x * s, z: base.z + dir.z * f + perp.z * s });
    const ground = (p) => w.nearestPassable(p.x, p.z, 'ground', 60) || p;
    const sea = (p) => w.nearestPassable(p.x, p.z, 'sea', 90);
    this.dir = dir; this.perp = perp; this.a = a; this.b = b;

    // fleet: off the coast, sailing toward the enemy
    let fleet = null;
    for (const s of [90, -90, 130, -130, 60, -60]) { fleet = sea(at(a, 40, s)); if (fleet) break; }
    fleet ||= sea(at(a, d / 2, 0)) || at(a, d / 2, 80);
    this.fleet = fleet;
    const ships = [['carrier', 0, 0], ['destroyer', 16, 14], ['destroyer', 16, -14], ['corvette', 30, 6], ['corvette', -14, 18], ['submarine', 8, -26]];
    this.ships = ships.map(([id, f, s]) => {
      const p = sea({ x: fleet.x + dir.x * f + perp.x * s, z: fleet.z + dir.z * f + perp.z * s }) || fleet;
      return m.spawnUnit(0, id, p.x, p.z, { starting: true, heading: Math.atan2(dir.z, dir.x) });
    });
    const goal = sea(at(fleet, 160, 0)) || at(fleet, 160, 0);
    m.orderMove(this.ships.map((e) => e.id), goal.x, goal.z);
    this.jets = [0, 1, 2].map((k) => m.spawnUnit(0, 'fighter', fleet.x - dir.x * 40 + perp.x * (k - 1) * 10, fleet.z - dir.z * 40 + perp.z * (k - 1) * 10, { starting: true, heading: Math.atan2(dir.z, dir.x) }));
    const far = at(fleet, 300, 0);
    m.orderMove(this.jets.map((e) => e.id), far.x, far.z);

    // armour: a column crossing toward enemy defenders
    this.front = ground(at(a, d * 0.68, 0));
    const tanks = [];
    for (let k = 0; k < 8; k++) {
      const p = ground(at(this.front, (k < 6 ? -10 : -26) - (k >> 1) * 11, ((k & 1) - 0.5) * 15 + ((k >> 1) & 1) * 5));
      tanks.push(m.spawnUnit(0, k < 6 ? 'tank' : 'rocket_artillery', p.x, p.z, { starting: true, heading: Math.atan2(dir.z, dir.x) }));
    }
    this.tanks = tanks;
    const enemyLine = ground(at(this.front, 52, 0));
    this.enemyLine = enemyLine;
    this.defenders = [['tank', 0, -8], ['tank', 4, 8], ['soldiers', -6, 0], ['aa_gun', 10, 0], ['soldiers', 2, 16]].map(([id, f, s]) => {
      const p = ground(at(enemyLine, f, s));
      return m.spawnUnit(1, id, p.x, p.z, { starting: true, heading: Math.atan2(-dir.z, -dir.x) });
    });
    // both sides hold their fire until the shot begins
    this.push = at(enemyLine, 20, 0);
    for (const e of [...tanks, ...this.defenders]) e.retarget = ASSAULT + 0.6;

    // the missile base that opens the war
    const site = ground(at(a, -10, 34));
    this.base = m.spawnBuilding(0, 'missile_base', site.x, site.z, { constructed: true });
    const cap = m.get(B.capitolId);
    this.target = cap ? { x: cap.x, z: cap.z } : b;
  }

  _assault() {
    if (this.assaulted) return;
    this.assaulted = true;
    this.match.orderAttackMove(this.tanks.map((e) => e.id), this.push.x, this.push.z);
  }

  _launch() {
    if (this.launched) return;
    this.launched = true;
    const r = this.match.useAbility(this.base.id, 'mirv', { x: this.target.x, z: this.target.z });
    this.missile = r?.projectile || this.match.projectiles.find((p) => p.kind === 'mirv') || null;
  }

  // Camera per shot: position and look-at point.
  _camera(t) {
    const cam = this.camera, dir = this.dir, perp = this.perp, a = this.a;
    let pos, look;
    if (t < 3.6) {
      // dawn over the sea, drifting toward the coast
      const k = ease(t / 3.6);
      const c = { x: a.x - dir.x * 40 + perp.x * 220, z: a.z - dir.z * 40 + perp.z * 220 };
      pos = V(lerp(c.x, c.x - perp.x * 60, k), lerp(150, 95, k), lerp(c.z, c.z - perp.z * 60, k));
      look = V(a.x + dir.x * 60, 0, a.z + dir.z * 60);
    } else if (t < 7.6) {
      // low along the fleet
      const k = (t - 3.6) / 4;
      const c = this.ships[0];
      const side = { x: c.x + perp.x * lerp(46, 30, k) - dir.x * lerp(40, 5, k), z: c.z + perp.z * lerp(46, 30, k) - dir.z * lerp(40, 5, k) };
      pos = V(side.x, lerp(9, 16, k), side.z);
      look = V(c.x + dir.x * 25, 3, c.z + dir.z * 25);
    } else if (t < LAUNCH) {
      // the tank column breaks through
      const k = (t - 7.6) / (LAUNCH - 7.6);
      const tk = this.tanks.find((e) => !e.dead) || this.tanks[0];
      const f = this.front;
      pos = V(f.x - dir.x * lerp(30, 10, k) - perp.x * 34, Math.max(0, this.match.world.height(f.x, f.z)) + lerp(14, 22, k), f.z - dir.z * lerp(30, 10, k) - perp.z * 34);
      look = V(lerp(f.x, tk.x, 0.5) + dir.x * 22, Math.max(0, this.match.world.height(f.x, f.z)) + 2, lerp(f.z, tk.z, 0.5) + dir.z * 22);
    } else if (t < CHASE_END && this.missile) {
      // track the missile from the side: its trail streaks across the land below
      const p = this.missile.alive ? this.missile.pos : this.missile.obj.position;
      const vel = p.clone().sub(this._mp || p);
      this._mp = p.clone();
      if (vel.lengthSq() < 1e-4) vel.copy(this._mv || V(dir.x, 0.8, dir.z));
      vel.normalize();
      this._mv = (this._mv || vel.clone()).lerp(vel, 0.12).normalize();
      const k = (t - LAUNCH) / (CHASE_END - LAUNCH);
      pos = p.clone().addScaledVector(this._mv, -lerp(9, 15, k)).add(V(perp.x * lerp(19, 34, k), lerp(3, 10, k), perp.z * lerp(19, 34, k)));
      look = p.clone().addScaledVector(this._mv, 3);
      if (k < 0.42) { // first from beside the launch pad, watching it climb out of its cloud
        const gh = Math.max(0, this.match.world.height(this.base.x, this.base.z));
        const bp = V(this.base.x + perp.x * 85 - dir.x * 60, gh + 22, this.base.z + perp.z * 85 - dir.z * 60);
        const padLook = V(this.base.x, gh + 10, this.base.z).lerp(p, Math.min(1, k / 0.22) * 0.85);
        const e = ease(Math.max(0, (k - 0.26) / 0.16));
        pos = bp.lerp(pos, e);
        look = padLook.lerp(look, e);
      }
    } else if (t < STRIKE_END) {
      // warheads raining on the capitol, seen from low with sky above
      const k = (t - CHASE_END) / (STRIKE_END - CHASE_END);
      const g = this.target;
      const h = Math.max(0, this.match.world.height(g.x, g.z));
      pos = V(g.x - dir.x * lerp(96, 70, k) + perp.x * lerp(46, 34, k), h + lerp(36, 27, k), g.z - dir.z * lerp(96, 70, k) + perp.z * lerp(46, 34, k));
      look = V(g.x, h + lerp(22, 11, k), g.z);
    } else {
      // pull up and away for the title
      const k = ease(Math.min(1, (t - STRIKE_END) / (INTRO_LENGTH - STRIKE_END)));
      const g = this.target, h0 = Math.max(0, this.match.world.height(g.x, g.z));
      pos = V(g.x - dir.x * lerp(70, 260, k) + perp.x * lerp(34, 120, k), lerp(h0 + 27, 260, k), g.z - dir.z * lerp(70, 260, k) + perp.z * lerp(34, 120, k));
      look = V(lerp(g.x, (this.a.x + g.x) / 2, k), lerp(h0 + 11, 0, k), lerp(g.z, (this.a.z + g.z) / 2, k));
    }
    // smooth cuts slightly
    cam.position.copy(pos);
    this.look.copy(look);
    cam.lookAt(this.look);
  }

  update(dt) {
    if (this.finished) return;
    if (!this.started) { this.match.update(0); this._camera(0); return; }
    this.t += dt;
    const t = this.t;
    if (t >= ASSAULT) this._assault();
    if (t >= LAUNCH) this._launch();
    this.match.update(dt);
    this.match.world.update?.(dt);
    this._camera(t);
    this.sound?.setListener(this.camera, this.look);
    // title cards
    const card = CARDS.find(([a, b]) => t >= a && t < b);
    const text = card ? card[2] : '';
    if (text !== this.cardText) {
      this.cardText = text;
      this.el.card.classList.remove('on');
      if (text) { this.el.card.textContent = text; void this.el.card.offsetWidth; this.el.card.classList.add('on'); }
    }
    this.el.title.classList.toggle('on', t > TITLE);
    if (t > INTRO_LENGTH) this.end();
  }

  end() {
    if (this.finished) return;
    this.finished = true;
    this.sound?.setMood('menu');
    this.onDone?.();
  }

  dispose() {
    window.removeEventListener('keydown', this._key);
    this.match.dispose();
    this.root.innerHTML = '';
  }
}

export { esc };

// In-game tutorial: a real match against a computer that holds back while a
// coach card walks the player through the controls, step by step. Each step
// finishes by itself when the player does the thing it describes.

import { icon } from '../ui/icons.js';
import { STOCK_KEYS } from './match.js';

export const tap = matchMedia('(pointer: coarse)').matches;
export const T = (touch, mouse) => (tap ? touch : mouse);

export class Tutorial {
  constructor({ match, ctrl, rig, drill = null, onGuide = null }) {
    this.drill = drill;
    this.onGuide = onGuide;
    this.m = match;
    this.ctrl = ctrl;
    this.rig = rig;
    this.i = 0;
    this.t = 0;
    this.done = false;
    this.ack = false;
    this.base = null;
    this.steps = this._steps();
  }

  attach(hud) {
    this.hud = hud;
    this.show();
  }

  get local() { return this.m.local; }
  _side() {
    const me = this.local, foe = this.m.players.find((p) => p !== me);
    return !foe?.home || !me?.home ? 'west' : me.home.x <= foe.home.x ? 'west' : 'east';
  }
  mine(pred) { return [...this.m.entities.values()].filter((e) => e.owner === this.local.index && pred(e)); }

  _steps() {
    const m = this.m;
    return [
      {
        title: 'Welcome, Commander',
        text: `This drill teaches the basics in a real battle. The enemy holds back until training ends. Your nation is in the ${this._side()}; the capitol is the building with your flag.`,
        next: true,
      },
      {
        title: 'Look around',
        text: T('Drag with one finger to move the map, pinch to zoom, and twist or drag with two fingers to turn the view.', 'Drag to move the map, scroll to zoom, and right-drag to turn the view.'),
        start: () => { this.base = { x: this.rig.controls.target.x, z: this.rig.controls.target.z, d: this.rig.camera.position.distanceTo(this.rig.controls.target) }; },
        check: () => {
          const t = this.rig.controls.target, d = this.rig.camera.position.distanceTo(t);
          return Math.hypot(t.x - this.base.x, t.z - this.base.z) > 25 || Math.abs(d - this.base.d) > 30;
        },
      },
      {
        title: 'Select a unit',
        text: `${T('Tap', 'Click')} one of your fighting units, such as a tank or soldiers. Its orders and abilities appear at the bottom.`,
        check: () => [...this.ctrl.selection].some((id) => { const e = m.get(id); return e && e.kind === 'unit' && e.weapons?.length && e.owner === this.local.index; }),
      },
      {
        title: 'Move',
        text: `Press ${icon('move')} <b>Move</b>, then ${T('tap', 'click')} the ground. A pin marks where the unit is going. ${T('Tapping', 'Right-clicking')} the ground also moves it.`,
        check: () => this.mine((e) => e.order && ['move', 'amove'].includes(e.order.type)).length > 0,
      },
      {
        title: 'Command a whole group',
        text: `${T('Double-tap', 'Double-click')} a unit, or press ${icon('all')} <b>All</b>, to select every unit of that kind. Orders then go to all of them. ${icon('multi')} <b>Select</b> on the left groups units of different kinds.`,
        start: () => { this.ctrl.lastSelectAll = null; },
        check: () => {
          const ids = [...this.ctrl.selection].map((id) => m.get(id)).filter(Boolean);
          return !!this.ctrl.lastSelectAll || (ids.length >= 2 && ids.every((e) => e.defId === ids[0].defId));
        },
      },
      {
        title: 'Build',
        text: `Select your <b>Builder</b>, open the <b>Economy</b> tab and ${T('tap', 'click')} the <b>Power</b> tile (a power plant), then the ground. The ring shows its footprint; green means it fits. Hold a tile for its full details.`,
        start: () => { this.base = this.mine((e) => e.kind === 'building').length; },
        check: () => this.mine((e) => e.kind === 'building').length > this.base,
      },
      {
        title: 'Keep the builder busy',
        text: 'Place a second building while the first goes up: it joins the builder\'s job list and starts when the first is done. Press × on a job to cancel it with a refund.',
        start: () => { this.base = this.mine((e) => e.kind === 'building').length; },
        check: () => this.mine((e) => e.kind === 'building').length > this.base || this.mine((e) => e.jobs?.length).length > 0,
        next: true,
      },
      {
        title: 'Train units',
        text: 'Select a finished base, such as the <b>Army base</b>, and train a unit. The queue shows under the building; × cancels with a full refund if work hasn\'t started.',
        check: () => this.mine((e) => e.queue?.some((q) => q.defId)).length > 0,
      },
      {
        title: 'Watch your resources',
        text: 'The bar at the top shows money, water, food, oil, minerals and power. A resource blinks amber when it runs low and red when it is critical, with an alert.',
        next: true,
      },
      {
        title: 'Attack',
        text: `An enemy patrol has crossed the border (marked on the map). Select your units, press ${icon('attack')} <b>Attack</b> and ${T('tap', 'click')} the enemy. Attacking a spot makes units fight everything they meet on the way.`,
        start: () => this._spawnRaiders(),
        check: () => this.raiders && this.raiders.every((id) => !m.get(id)),
        next: true,
      },
      {
        title: 'Patrol',
        text: `Select a unit, press ${icon('patrol')} <b>Patrol</b> and ${T('tap', 'click')} a point. It loops between there and where it stands, engaging enemies, until you give it another order.`,
        check: () => this.mine((e) => e.order?.type === 'patrol').length > 0,
      },
      {
        title: 'Camera and Target Map',
        text: `With a unit or building selected, the ${icon('camera')} <b>360°</b> button in the corner follows it. The Target Map shows what your eyes and radars see; select a radar to see its range.`,
        next: true,
      },
      {
        title: 'Training complete',
        text: 'The enemy now goes on the offensive. Defend your capitol, grow your economy and destroy theirs to win. You can reopen the Field manual from the menu.',
        final: true,
      },
    ];
  }

  // Two enemy units appear near the border so the Attack step has a target.
  _spawnRaiders() {
    const m = this.m, me = this.local, enemy = m.players.find((p) => p !== me);
    if (!enemy || this.raiders) return;
    const home = me.home, dx = enemy.home.x - home.x, dz = enemy.home.z - home.z, d = Math.hypot(dx, dz) || 1;
    const spot = m.world.nearestPassable(home.x + (dx / d) * 62, home.z + (dz / d) * 62, 'ground') || home;
    this.raiders = [];
    for (let k = 0; k < 2; k++) {
      const p = m.world.nearestPassable(spot.x + (k ? 5 : -5), spot.z + (k ? -3 : 3), 'ground') || spot;
      const u = m.spawnUnit(enemy.index, 'soldiers', p.x, p.z, { starting: true });
      this.raiders.push(u.id);
      me.detected?.add?.(u.id);
    }
    this.rig.jumpTo(spot.x, spot.z);
    m.dispatchEvent(new CustomEvent('notify', { detail: { text: 'Enemy patrol spotted at the border', kind: 'alert' } }));
  }

  show() {
    const s = this.steps[this.i];
    if (!s || !this.hud) return;
    if (s.start && !s.started) { s.started = true; s.start(); }
    const n = this.steps.length;
    const buttons = s.final ? this.finalButtons()
      : `${this.look ? `<button class="btn" data-act="coach" data-v="look">${icon('target')} Show me</button>` : ''}${s.next ? '<button class="btn primary" data-act="coach" data-v="next">Next</button>' : '<span class="note">Do it to continue</span>'}<button class="btn ghost" data-act="coach" data-v="skip">${this.drill ? 'Skip this step' : 'Skip tutorial'}</button>`;
    const fold = `<button class="fold" data-act="coach" data-v="fold" aria-label="${this.min ? 'Show tutorial' : 'Hide tutorial'}">${this.min ? '+' : '–'}</button>`;
    this.hud.coach(`<div class="ct"><span>${this.drill ? 'Drill' : 'Tutorial'} ${this.i + 1} / ${n}</span>${this.ack ? '<span class="done">Done!</span>' : ''}${fold}</div>
      <h3>${s.title}</h3>${this.min ? '' : `<p>${s.text}</p><div class="row">${buttons}</div>`}
      <div class="prog"><i style="width:${Math.round(((this.i + (this.ack ? 1 : 0)) / n) * 100)}%"></i></div>`, this.min);
  }

  finalButtons() {
    return `<button class="btn primary" data-act="coach" data-v="finish">Play on</button><button class="btn" data-act="coach" data-v="guide">More training</button><button class="btn ghost" data-act="coach" data-v="menu">Main menu</button>`;
  }

  // The button this step is about blinks.
  _glow(sel) {
    for (const el of document.querySelectorAll('.coachglow')) if (!sel || !el.matches(sel)) el.classList.remove('coachglow');
    if (sel) for (const el of document.querySelectorAll(sel)) el.classList.add('coachglow');
  }

  act(v) {
    if (v === 'fold') { this.min = !this.min; this.show(); return; }
    if (v === 'next') this.advance();
    else if (v === 'look') { if (this.look) this.rig.jumpTo(this.look.x, this.look.z, 95); }
    else if (v === 'skip' && this.drill) this.advance();
    else if (v === 'guide') { this.finish(); this.onGuide?.(); }
    else if (v === 'skip' || v === 'finish') this.finish();
    else if (v === 'menu') { this.finish(); this.hud?.onQuit?.(); }
  }

  advance() {
    this.ack = false;
    this.min = false; // a new step opens the card again
    this.i++;
    if (this.i >= this.steps.length) { this.finish(); return; }
    this.show();
  }

  finish() {
    if (this.done) return;
    this.done = true;
    this._glow(null);
    this.hud?.coach(null);
    try { localStorage.setItem('12n-tutorial', '1'); } catch { /* storage unavailable */ }
    this.m.tutorial = false;
    // the computer stops holding back
    for (const ai of window.__game?.ais || []) ai.passive = false;
  }

  update(dt) {
    if (this.done || !this.hud) return;
    const s = this.steps[this.i];
    if (!s) return;
    this.t += dt;
    if ((this.g = (this.g || 0) + dt) > 0.3) { this.g = 0; this._glow(this.ack ? null : s.glow); }
    // the tutorial keeps the player stocked so mistakes don't stall it
    if (this.t > 2) {
      this.t = 0;
      const p = this.local;
      for (const k of STOCK_KEYS) p.stocks[k] = Math.max(p.stocks[k], k === 'treasury' ? 3000 : 600);
    }
    if (s.check && !this.ack && s.check()) {
      this.ack = true;
      this.show();
      this.hud.sound?.ui('good');
      setTimeout(() => { if (!this.done && this.steps[this.i] === s) this.advance(); }, 1300);
    }
  }

  dispose() { this._glow(null); this.hud?.coach(null); }
}

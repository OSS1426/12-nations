// Practice drills: one for every unit and building, and lessons on a subject.
// A drill is a quiet battlefield (nobody attacks, the stockpiles stay full)
// with practice targets. Its steps are put together from the catalogues: a new
// unit with weapons or abilities gets its drill by itself, and SPECIAL adds
// what is particular to one (healing, boarding, hauling gas...).

import * as THREE from 'three';
import { Tutorial, T } from './tutorial.js';
import { icon } from '../ui/icons.js';
import { UNITS } from '../data/units.js';
import { BUILDINGS } from '../data/buildings.js';
import { AB_SHORT } from '../ui/labels.js';

export const LESSONS = [
  { id: 'basics', icon: 'book', title: 'First steps', text: 'Camera, selecting, moving, building and your first fight.' },
  { id: 'economy', icon: 'treasury', title: 'Build an economy', text: 'Power, minerals, homes and the market.' },
  { id: 'defence', icon: 'stability', title: 'Air and missile defence', text: 'Radar, SAM and ABM batteries against a real raid.' },
  { id: 'attack', icon: 'target', title: 'Plan an attack', text: 'Whole armies, battle plans, full attack and recall.' },
  { id: 'gas', icon: 'gas_rig', title: 'Money from the sea', text: 'Find gas, build a rig and ship the gas home.' },
];

const DONE_KEY = '12n-drills';
export function drillsDone() { try { return new Set(JSON.parse(localStorage.getItem(DONE_KEY)) || []); } catch { return new Set(); } }
function markDone(id) { try { localStorage.setItem(DONE_KEY, JSON.stringify([...drillsDone().add(id)])); } catch { /* storage unavailable */ } }

const press = (ic, name) => `${icon(ic)} <b>${name}</b>`;
const tapWord = T('tap', 'click');

export class Drill extends Tutorial {
  // drill: a lesson id, 'u:<unit>' or 'b:<building>'
  constructor(opts) {
    super(opts);
    const m = this.m;
    // nobody can end the drill: both governments are out of danger
    for (const p of m.players) { const c = m.get(p.capitolId); if (c) c.hp = c.maxHp = 1e9; }
    for (const e of [...m.entities.values()]) if (e.owner === this.foe.index && e.kind === 'unit') this._still(e);
    this._stock();
    m.practice = [];
  }

  get L() { return this.local.index; }
  _stock() { for (const [k, v] of Object.entries({ treasury: 60000, minerals: 9000, oil: 9000, food: 4000, water: 4000, uranium: 600, enriched: 600 })) this.local.stocks[k] = Math.max(this.local.stocks[k] || 0, v); }

  // ------------------------------------------------------------ props
  _still(e) { e.weapons = []; e.weapon = null; e.kamikaze = true; return e; } // a target that does not shoot back
  _near(x, z, domain) {
    if (domain === 'air') return { x, z };
    if (domain === 'sea') { const c = this.m.world.coastNear(x, z) || { x, z }; return this.m.helm.berth(c.x, c.z, 12) || c; }
    return this.m.world.nearestPassable(x, z, 'ground') || { x, z };
  }

  _towards() { const h = this.local.home, f = this.foe.home, d = Math.hypot(f.x - h.x, f.z - h.z) || 1; return { x: (f.x - h.x) / d, z: (f.z - h.z) / d }; }

  // One of our units, placed where it can work; kept alive for the whole drill.
  unit(defId, k = 0) {
    const def = UNITS[defId], h = this.local.home, d = this._towards();
    if (def.domain === 'air' && !this.mine((e) => e.defId === 'airbase' && e.constructed).length) this.building('airbase');
    const reach = def.domain === 'sea' ? 95 : 24;
    const at = this._near(h.x + d.x * reach - d.z * (k * 7), h.z + d.z * reach + d.x * (k * 7), def.domain);
    return this.m.spawnUnit(this.L, defId, at.x, at.z, { starting: true, heading: Math.atan2(d.z, d.x) });
  }

  building(defId, owner = this.L, near = null) {
    const p = this.m.players[owner], s = this.m.findBuildSpot(owner, defId, near || p.home, near ? 0 : 16, near ? 30 : 70) || this.m.findBuildSpot(owner, defId, p.home, 10, 140);
    return s ? this.m.spawnBuilding(owner, defId, s.x, s.z, { constructed: true }) : null;
  }

  // The unit or building this drill is about (a new one if it was lost).
  hero() {
    let e = this.m.get(this.heroId);
    if (!e || e.dead) {
      e = this.kind === 'u' ? this.unit(this.key) : this.mine((x) => x.defId === this.key).pop() || null;
      if (e) this.heroId = e.id;
    }
    return e;
  }

  // Practice targets a unit can reach. letter: what kind (see units.js)
  target(letter, from, dist, defId = null) {
    const m = this.m, d = this._towards(), F = this.foe.index;
    let e;
    if (letter === 's') { const at = this._near(from.x + d.x * dist, from.z + d.z * dist, 'sea'); e = m.spawnUnit(F, defId || 'corvette', at.x, at.z, { starting: true }); }
    else if (letter === 'a') {
      e = m.spawnUnit(F, defId || 'drone', from.x + d.x * dist, from.z + d.z * dist, { starting: true });
      e.fuel = e.maxFuel = 1e6;
      m.orderPatrol([e.id], from.x - d.z * 14, from.z + d.x * 14);
    } else {
      const at = m.world.nearestPassable(from.x + d.x * dist, from.z + d.z * dist, 'ground', 120) || from;
      e = m.spawnUnit(F, defId || 'apc', at.x, at.z, { starting: true });
    }
    this._still(e);
    e.maxHp = Math.min(e.maxHp, 150); // a few hits are enough
    e.hp = e.maxHp;
    e.flares = 0;
    this._spot(e);
    return e;
  }

  // For missiles: something of the enemy's far away from our own people.
  farTarget(from, range, big = false) {
    const m = this.m, F = this.foe.index;
    const list = [...m.entities.values()].filter((e) => e.owner === F && e.kind === 'building' && (big || e.defId !== 'capitol') && Math.hypot(e.x - from.x, e.z - from.z) < range * 0.95)
      .sort((a, b) => Math.hypot(a.x - from.x, a.z - from.z) - Math.hypot(b.x - from.x, b.z - from.z));
    let e = list[0];
    if (!e) {
      const d = this._towards(), at = m.world.nearestPassable(from.x + d.x * Math.min(range * 0.7, 75), from.z + d.z * Math.min(range * 0.7, 75), 'ground', 160) || from;
      e = m.spawnBuilding(F, 'house', at.x, at.z, { constructed: true });
    }
    this._spot(e);
    return e;
  }

  _spot(e) {
    this.m.practice.push({ id: e.id });
    if (e.kind === 'building') this.local.known.set(e.id, { x: e.x, z: e.z, defId: e.defId, owner: e.owner });
    this.look = e;
  }

  gone(e) { return !e || !this.m.get(e.id); }
  selected(pred) { return [...this.ctrl.selection].some((id) => { const e = this.m.get(id); return e && e.owner === this.L && pred(e); }); }
  pick(e) { if (e) { this.ctrl.select([e.id]); this.rig.jumpTo(e.x, e.z, e.domain === 'air' ? 120 : 95); } }

  // ------------------------------------------------------------ building blocks
  _steps() {
    this.foe = this.m.players.find((p) => p !== this.local);
    const [kind, key] = this.drill.includes(':') ? this.drill.split(':') : ['l', this.drill];
    this.kind = kind; this.key = key;
    this.def = kind === 'u' ? UNITS[key] : kind === 'b' ? BUILDINGS[key] : null;
    const steps = kind === 'u' ? this._unitSteps() : kind === 'b' ? this._buildingSteps() : { economy: () => this._economy(), defence: () => this._defence(), attack: () => this._attack(), gas: () => this._gasLesson() }[key]();
    steps.push({ title: 'Drill complete', text: this.def ? 'You know how to use it now. Its page in the field guide shows what it beats and what beats it.' : 'Well done. Try the drill of any unit or building next: open its page in the field guide.', final: true, start: () => { markDone(this.drill); this.look = null; } });
    return steps;
  }

  _unitSteps() {
    const def = this.def, key = this.key, steps = [];
    steps.push({
      title: def.name, text: def.role, next: true,
      start: () => { const e = this.hero(); this.pick(e); this.ctrl.clearSelection(); },
    });
    steps.push({
      title: 'Select it', text: `${T('Tap', 'Click')} the unit on the map. Its orders and abilities appear at the bottom.`,
      start: () => { const e = this.hero(); this.look = e; this.rig.jumpTo(e.x, e.z, 95); },
      check: () => this.selected((e) => e.defId === key),
    });
    steps.push({
      title: 'Move it', text: `Press ${press('move', 'Move')} and ${tapWord} ${def.domain === 'sea' ? 'the sea' : def.domain === 'air' ? 'a place on the map' : 'the ground'}.`, glow: '[data-act="order"][data-kind="move"]',
      start: () => { this.look = null; this.from = { ...this._pos(this.hero()) }; },
      check: () => { const e = this.hero(), p = this._pos(e); return ['move', 'amove', 'patrol'].includes(e.order?.type) && Math.hypot(p.x - this.from.x, p.z - this.from.z) > 3; },
    });
    if (def.builder) return steps.concat(this._builder());
    const w = def.weapons || (def.weapon ? [def.weapon] : []);
    if (w.length) {
      const letters = w.map((x) => x.targets).join('');
      const letter = def.domain === 'sea' && letters.includes('s') ? 's' : letters.includes('g') ? 'g' : letters.includes('a') ? 'a' : 's';
      const range = Math.max(...w.filter((x) => x.targets.includes(letter)).map((x) => x.range)), min = Math.max(...w.map((x) => x.minRange || 0));
      steps.push({
        title: letter === 'a' ? 'Clear the sky' : 'Attack',
        text: letter === 'a'
          ? `A practice drone circles nearby. This unit shoots by itself when an enemy aircraft is in range: move closer, or press ${press('attack', 'Attack')} and ${tapWord} the drone.`
          : `A practice target stands nearby. Press ${press('attack', 'Attack')} and ${tapWord} it. It does not shoot back.`,
        glow: '[data-act="order"][data-kind="attack"]',
        start: () => { const e = this.hero(); this.t1 = this.target(letter, e, Math.max(min + 12, Math.min(44, Math.max(24, range * 0.95)))); },
        check: () => this.gone(this.t1),
      });
    }
    for (const id of SPECIAL[key] || []) steps.push(this[`_s_${id}`]());
    for (const ab of def.abilities || (def.ability ? [def.ability] : [])) steps.push(this._ability(ab));
    for (const ab of [def.nuclear, ...(def.bombs || [])]) if (ab && this.local.profile.nuclear) steps.push(this._ability(ab));
    return steps;
  }

  _pos(e) { return { x: e.x, z: e.z }; }

  _ability(ab) {
    const key = this.key;
    const name = AB_SHORT[ab.id] || ab.name;
    const lead = { dive: 'Under water it is almost invisible.', slbm_refit: 'One refit adds ballistic missiles for good.' }[ab.id] || ab.desc || '';
    const how = ab.course ? `Press <b>${name}</b>, ${tapWord} a start point and an end point on the sea, drag the points between them if you like, then press <b>Apply</b>.`
      : ab.salvo ? `Press <b>${name}</b>, choose how many with − and +, ${tapWord} the practice target, then press <b>Fire</b>.`
        : ab.targeted ? `Press <b>${name}</b> and ${tapWord} ${ab.id === 'airdrop' ? 'a spot on land' : 'the practice target'}.`
          : `Press <b>${name}</b>.`;
    return {
      title: ab.name, text: `${how}${lead ? ` <span class="note">${lead}</span>` : ''}`, glow: `[data-act="ability"][data-ab="${ab.id}"]`,
      start: () => {
        const e = this.hero();
        if (!this.selected((x) => x.id === e.id)) this.pick(e);
        this.look = null;
        const a = this.m.abilityFor(e, ab.id);
        if (a) { a.cd = 0; if (ab.id === 'slbm') a.locked = false; }
        e.salvoQ = [];
        if (ab.surfaced && e.dived) { e.dived = false; e.stealth = e.def.stealth ?? 1; }
        this.was = !!e.dived;
        if (ab.sea) this.target('s', e, Math.min(48, ab.range * 0.4));
        else if (ab.targeted && !ab.land) this.farTarget(e, ab.range, !!ab.nuke);
      },
      check: () => {
        const e = this.m.get(this.heroId), a = e && this.m.abilityFor(e, ab.id);
        if (ab.id === 'dive') return !!e && !!e.dived !== this.was;
        if (ab.course) return this.m.mines.some((q) => q.owner === this.L);
        if (ab.upgrade) return !!e && !this.m.abilityFor(e, ab.grants)?.locked;
        return !!a && a.cd > 0;
      },
      hero: key,
    };
  }

  // ------------------------------------------------------------ what is special about some units
  _builder() {
    return [
      this._place('mine', 'Economy'),
      { title: 'Give it a job list', text: 'Place another building while the first one goes up. It joins the list and starts when the first is done.', start: () => { this.base = this.mine((e) => e.kind === 'building').length; }, check: () => this.mine((e) => e.kind === 'building').length > this.base },
      { title: 'Repairs', text: 'One of your buildings is damaged. Builders repair by themselves when they have nothing else to do; you can also select the builder and tap the building.',
        start: () => { this.fix = this.mine((e) => e.kind === 'building' && e.constructed && e.defId !== 'capitol')[0]; if (this.fix) { this.m.damage(this.fix, this.fix.hp * 0.5 / (1 - this.fix.armor), this.foe.index); this.look = this.fix; } },
        check: () => this.gone(this.fix) || this.fix.hp > this.fix.maxHp * 0.75 },
    ];
  }

  _s_heal() {
    const sea = this.def.domain === 'sea', id = sea ? 'destroyer' : 'tank';
    return { title: 'Repair', text: sea ? 'A damaged ship waits nearby. Sail closer, or just wait: ships around you are repaired by themselves, and without orders you sail to damaged ones on your own.' : 'A damaged tank waits nearby. Drive closer, or just wait: everything on land around you is repaired by itself, and without orders you drive to damaged units on your own.',
      start: () => { const e = this.unit(id, 5); e.hp = e.maxHp * 0.35; this.ill = e; this.look = e; },
      check: () => this.gone(this.ill) || this.ill.hp > this.ill.maxHp * 0.6 };
  }

  _s_ram() {
    return { title: 'The last dive', text: 'When it is badly hit it does not turn back: it rams the nearest enemy and explodes. Watch.', next: true,
      start: () => { const e = this.hero(); this.pick(e); const t = this.target(e.domain === 'sea' ? 's' : 'g', e, 30); this.t1 = t; e.hp = e.maxHp * 0.3; this.ram = e.id; },
      check: () => !this.m.get(this.ram) };
  }

  _s_recall() {
    return { title: 'Send it home', text: `Press ${press('recall', 'Base')}: it lands, refuels, rearms and stays parked. Aircraft low on fuel fly home by themselves.`, glow: '[data-act="recall"]',
      start: () => { this.look = null; const e = this.hero(); if (!this.selected((x) => x.id === e.id)) this.pick(e); },
      check: () => { const e = this.hero(); return !!e.landed || e.order?.type === 'rtb'; } };
  }

  _s_deploy() {
    return { title: 'Up again', text: `Once it has landed, press ${press('deploy', 'Deploy')}: it takes off and waits for your orders. <b>Deploy air</b> on the left does it for all parked aircraft.`, glow: '[data-act="deploy"]',
      start: () => { this.look = null; const e = this.hero(); this.base = this.m.time; if (!this.selected((x) => x.id === e.id)) this.pick(e); },
      check: () => { const e = this.hero(); if (e.landed || e.order?.type === 'rtb') this.parked = true; return !!this.parked && !e.landed && e.order?.type !== 'rtb'; } };
  }

  _s_refuel() {
    return { title: 'Refuel in the air', text: 'A fighter nearby is almost out of fuel. Fly the tanker next to it.',
      start: () => { const e = this.unit('fighter', 9); e.fuel = e.maxFuel * 0.45; this.ill = e; this.look = e; this.m.orderPatrol([e.id], e.x + 12, e.z + 12); },
      check: () => { const e = this.ill; if (this.gone(e)) return true; if (e.fuel < e.maxFuel * 0.4) e.fuel = e.maxFuel * 0.4; return e.fuel > e.maxFuel * 0.7; } };
  }

  _s_scan() {
    return { title: 'Its radar', text: 'The wide ring is its radar: it sees aircraft, ships and missiles there, far beyond your eyes. A practice aircraft has just appeared at the edge. Find it on the Target Map.', next: true,
      start: () => { const e = this.hero(); this.pick(e); this.target('a', e, 100, 'fighter'); this.look = null; } };
  }

  _s_deck() {
    return { title: 'Launch aircraft', text: 'A carrier builds aircraft on its deck. Open <b>Produce</b> and train a fighter jet.', glow: '[data-act="queue"][data-def="fighter"]',
      start: () => this.pick(this.hero()),
      check: () => (this.hero().queue?.length || 0) > 0 };
  }

  _s_board() {
    return { title: 'Take troops on board', text: `Two squads and a tank wait on the beach. Select them (${T('double-tap', 'double-click')} selects a kind) and ${tapWord} the ship: they come on board.`,
      start: () => {
        const e = this.hero(), land = this.m.world.nearestPassable(e.x, e.z, 'ground', 90) || this.local.home;
        this.m.orderMove([e.id], ...Object.values(this._near(land.x, land.z, 'sea')));
        for (const [k, id] of ['soldiers', 'soldiers', 'tank'].entries()) { const at = this.m.world.nearestPassable(land.x + k * 5 - 5, land.z + 4, 'ground') || land; this.m.spawnUnit(this.L, id, at.x, at.z, { starting: true }); }
        this.look = { x: land.x, z: land.z };
      },
      check: () => (this.hero().cargo?.length || 0) > 0 };
  }

  _s_land() {
    return { title: 'Land them', text: `Select the ship, press <b>Unload</b> and ${tapWord} a shore. The ship sails there and lands the troops.`, glow: '[data-ab="unload"]',
      start: () => { this.pick(this.hero()); this.look = null; },
      check: () => { const e = this.hero(); return e.order?.type === 'unload' || !e.cargo?.length; } };
  }

  _s_sweep() {
    return { title: 'Clear the mines', text: 'There are enemy mines near your ship. Sail towards them: the ship finds them, stops and clears them one by one. Other ships must stay away until it is done.',
      start: () => {
        const e = this.hero(), d = this._towards();
        for (let k = 0; k < 3; k++) { const at = this._near(e.x + d.x * (34 + k * 9), e.z + d.z * (34 + k * 9), 'sea'); this.m.mines.push({ id: this.m._takeId({}), owner: this.foe.index, x: at.x, z: at.z, layer: 0, seen: new Set() }); this.look = at; }
      },
      check: () => !this.m.mines.some((q) => q.owner === this.foe.index) };
  }

  _s_rig() {
    return { title: 'Build a gas rig', text: `Bubbles on the sea show natural gas. Select the supply ship, press <b>Gas rig</b> and ${tapWord} the bubbles.`, glow: '[data-act="place"][data-def="gas_rig"]',
      start: () => { const f = this._gas(); this.local.gasFound.add(f.id); this.look = f; this.pick(this.hero()); },
      check: () => this.mine((e) => e.defId === 'gas_rig').length > 0 };
  }

  _s_haul() {
    return { title: 'The first load', text: 'Your rig has gas ready. The gas carrier loads, sails to the shipyard and sells the load by itself. You can follow it or carry on.', next: true,
      start: () => {
        if (!this.mine((e) => e.defId === 'shipyard' && e.constructed).length) this.building('shipyard');
        let rig = this.mine((e) => e.defId === 'gas_rig')[0];
        if (!rig) { const f = this._gas(); this.local.gasFound.add(f.id); rig = this.m.spawnBuilding(this.L, 'gas_rig', f.x, f.z, { constructed: true }); }
        rig.gas = 2;
        this.sold = this.local.stats.gas || 0;
        const e = this.hero(); this.pick(e); e.order = null; this.look = rig;
      },
      check: () => (this.local.stats.gas || 0) > this.sold };
  }

  _gas() { const h = this.local.home; return [...this.m.gasFields].sort((a, b) => Math.hypot(a.x - h.x, a.z - h.z) - Math.hypot(b.x - h.x, b.z - h.z))[0]; }

  // ------------------------------------------------------------ buildings
  _place(defId, tab = null, extra = '') {
    const b = BUILDINGS[defId];
    tab ||= b.cat;
    return {
      title: `Build: ${b.name}`,
      text: `With your <b>Builder</b> selected, open the <b>${tab}</b> tab, ${tapWord} the <b>${b.name}</b> tile, then your land${b.coastal ? ' at the edge of the sea' : ''}. A green ring means it fits.${extra ? ` ${extra}` : ''}`,
      glow: `[data-act="place"][data-def="${defId}"], [data-act="buildtab"][data-tab="${tab}"]:not(.on)`,
      start: () => {
        let u = this.mine((e) => e.defId === 'builder')[0];
        u ||= this.unit('builder', 2);
        this.pick(u);
        this.base = this.mine((e) => e.defId === defId).length;
      },
      check: () => this.mine((e) => e.defId === defId).length > this.base,
    };
  }

  _wait(defId) {
    return { title: 'Going up', text: 'The builder is at work. In this drill it goes faster than in a real battle.', check: () => !!this.m.get(this.heroId)?.constructed,
      start: () => { const e = this.mine((x) => x.defId === defId).sort((a, b) => a.id - b.id).pop(); this.heroId = e?.id; this.look = e; } };
  }

  _buildingSteps() {
    const def = this.def, key = this.key;
    const steps = [{ title: def.name, text: def.role, next: true }];
    if (key === 'capitol') steps[0].start = () => { const c = this.m.get(this.local.capitolId); this.heroId = c.id; this.rig.jumpTo(c.x, c.z, 95); };
    else if (key === 'gas_rig') {
      steps.push({ ...this._s_rig(), start: () => { const s = this.mine((e) => e.defId === 'supply_ship')[0] || this.unit('supply_ship'); const f = this._gas(); this.local.gasFound.add(f.id); this.pick(s); this.look = f; } }, this._wait(key));
      return steps.concat({ ...this._s_haul(), text: 'Now it needs a gas carrier. This one loads at the rig, sails to your shipyard and sells the gas for $5,000, again and again.', start: () => { this.building('shipyard'); const s = this.unit('gas_ship'), rig = this.mine((e) => e.defId === 'gas_rig')[0]; if (rig) rig.gas = 2; this.sold = this.local.stats.gas || 0; this.pick(s); } });
    } else if (key === 'camo_tower') steps.push({ ...this._place(key, null, 'Two towers already stand there: put the third one near them, so that they make a triangle.'), start: () => this._towers() }, this._wait(key));
    else steps.push(this._place(key), this._wait(key));

    if (def.produces) steps.push(...this._train(def.produces[0]));
    if (def.power > 0) steps.push(this._info('More electricity', 'The number with the lightning bolt in the top bar shows what you make and what you use. It just went up. When you use more than you make, everything slows down.', '.pill[data-k="power"]'));
    const made = def.produce && Object.keys(def.produce);
    if (made) steps.push(this._info('Watch it work', 'The green number next to each resource in the top bar shows what comes in every second. A red number means your stock is shrinking.', made.map((k) => `.pill[data-k="${k}"]`).join(', ')));
    if (def.convert) steps.push(this._info('From ore to fuel', 'It turns 5 units of ore into 1 unit of weapons-grade uranium. A nuclear missile needs 100: plan for a long battle, or build two plants.', '.pill[data-k="enriched"]'));
    if (def.homes) steps.push(this._info('Room for your army', 'Every unit takes one place, and homes make places. The top bar shows units against places. The most you can have is 200.', '.pill[data-k="units"]'));
    if (key === 'radar') steps.push(this._range('radar'), this._flyby());
    if (key === 'sam_site') steps.push(this._range('sam_site'), this._raid());
    if (key === 'abm_site') steps.push(this._ballistic(), this._info('Against nuclear missiles', 'One ABM only scratches a nuclear missile. Three must hit it together, and only the third destroys it: build three batteries with a radar, close to what you want to protect.'));
    if (key === 'camo_tower') steps.push({ title: 'The field', text: 'Three towers make a field. Everything of yours inside it has disappeared from the enemy\'s map.', next: true, start: () => { this.look = this.mine((e) => e.defId === key)[0]; } });
    if (def.research) steps.push(this._research(def.research[0]));
    for (const ab of def.abilities || []) steps.push(ab.id === 'hack' ? this._hack(ab) : { ...this._ability(ab), title: ab.name });
    if (def.nuclear && this.local.profile.nuclear) steps.push(this._ability(def.nuclear));
    if (def.index || key === 'capitol') steps.push(this._nation());
    return steps;
  }

  _info(title, text, glow = null) { return { title, text, next: true, glow, start: () => { this.look = null; } }; }

  _train(unitId) {
    return [
      { title: 'Train a unit', text: `${T('Tap', 'Click')} the building and choose <b>${UNITS[unitId].name}</b>. The queue shows below; × cancels it.`, glow: `[data-act="queue"][data-def="${unitId}"]`,
        start: () => { const e = this.hero(); this.look = e; if (e) this.rig.jumpTo(e.x, e.z, 95); this.base = this.mine((x) => x.defId === unitId).length; },
        check: () => !!this.hero()?.queue?.length || this.mine((x) => x.defId === unitId).length > this.base },
      { title: 'Where they gather', text: `With the building selected, ${tapWord} the map: new units go there by themselves.`, start: () => { const e = this.hero(); if (e) this.pick(e); }, check: () => !!this.hero()?.rally, next: true },
    ];
  }

  _range(defId) {
    return { title: 'What it covers', text: 'Select it. The ring shows how far it reaches: leave no gap over your power plants and your capitol.', start: () => { this.look = this.hero(); this.ctrl.clearSelection(); }, check: () => this.selected((e) => e.defId === defId) };
  }

  _flyby() {
    return { title: 'First contact', text: 'Enemy aircraft are flying past, far away. Your eyes cannot see them, but the radar does: look at the Target Map.', next: true,
      start: () => { const e = this.hero(); this.target('a', e, 90, 'fighter'); this.target('a', e, 105, 'drone'); this.m.practice = []; this.look = null; } };
  }

  _raid() {
    return { title: 'Raid!', text: 'Two practice drones are coming. The battery needs a radar to see them; one stands ready. It fires by itself: watch.',
      start: () => { if (!this.mine((e) => e.radar && e.constructed).length) this.building('radar'); const e = this.hero() || this.mine((x) => x.defId === 'sam_site')[0]; if (!e) return; this.t1 = this.target('a', e, 95); this.t2 = this.target('a', e, 105); this.m.orderMove([this.t1.id, this.t2.id], e.x, e.z); this.look = e; },
      check: () => this.gone(this.t1) && this.gone(this.t2) };
  }

  // A real ballistic missile with a harmless warhead, until one is shot down.
  _ballistic() {
    return { title: 'Incoming!', text: 'A ballistic practice missile is on its way to your battery. The radar follows it and the battery fires by itself. Every shot costs money, but far less than what it saves.',
      start: () => { if (!this.mine((e) => e.radar && e.constructed).length) this.building('radar'); this.shot = null; this.look = this.hero(); this.shots = 0; },
      check: () => {
        const s = this.shot;
        if (s && !s.alive) { if (s.t < 0.97) return true; this.shot = null; }
        if (!this.shot && this.shots < 8) {
          const e = this.hero(), f = this.foe.home;
          if (!e) return false;
          this.shots++;
          this.shot = this.m.spawnProjectile({ kind: 'ballistic', owner: this.foe.index, from: new THREE.Vector3(f.x, 4, f.z), to: new THREE.Vector3(e.x + 14, Math.max(0, this.m.world.height(e.x + 14, e.z)), e.z), dmg: 1, splash: 2 });
        }
        return this.shots >= 8 && !this.shot;
      } };
  }

  _towers() {
    const b = this.building('factory'), at = b || this.local.home;
    for (let k = 0; k < 2; k++) {
      const a = k * 2.4, s = this.m.findBuildSpot(this.L, 'camo_tower', { x: at.x + Math.cos(a) * 16, z: at.z + Math.sin(a) * 16 }, 0, 9) || this.m.findBuildSpot(this.L, 'camo_tower', at, 10, 26);
      if (s) this.m.spawnBuilding(this.L, 'camo_tower', s.x, s.z, { constructed: true });
    }
    let u = this.mine((e) => e.defId === 'builder')[0];
    u ||= this.unit('builder', 2);
    this.ctrl.select([u.id]);
    this.rig.jumpTo(at.x, at.z, 110);
    this.base = this.mine((e) => e.defId === 'camo_tower').length;
  }

  _research(rid) {
    return { title: 'Research', text: `Select the building and choose an upgrade. Each has three levels, and the whole nation gains from it.`, glow: '[data-act="research"]',
      start: () => { const e = this.hero(); this.look = e; if (e) this.pick(e); }, check: () => !!this.hero()?.queue?.some((q) => q.research), rid };
  }

  _hack(ab) {
    return { title: 'Hack a rival', text: 'Press <b>Hack</b> and answer the question about your rival. A right answer cuts their power and blinds their air defence for a minute: the moment to attack.', glow: '[data-ab="hack"]',
      start: () => { const e = this.hero(); this.local.hackAt = 0; this.local.treasury = Math.max(this.local.treasury, ab.cost.treasury || 0); if (e) { this.pick(e); const a = this.m.abilityFor(e, ab.id); if (a) a.cd = 0; } }, check: () => !!this.hero() && this.m.abilityFor(this.hero(), 'hack')?.cd > 0 && !this.local.hack };
  }

  _nation() {
    return { title: 'How your nation feels', text: `Open ${press('nation', 'Nation')} on the left. It shows health, education, morale, transport and stability, and what pulls each of them down.`, glow: '[data-act="panel"][data-panel="nation"]', check: () => this.hud?.panel === 'nation', start: () => { this.look = null; if (this.hud?.panel === 'nation') this.hud.togglePanel(null); } };
  }

  // ------------------------------------------------------------ lessons
  _economy() {
    return [
      { title: 'Build an economy', text: 'Soldiers do not win a long war, factories do. In this lesson you build what every strong nation needs in its first minutes.', next: true },
      this._place('power_plant'),
      this._info('Power first', 'Every building uses electricity. Look at the number with the lightning bolt before you build: when you use more than you make, everything slows down.', '.pill[data-k="power"]'),
      this._place('mine'),
      this._place('farm_water', null, 'People and soldiers drink and eat every second.'),
      this._place('house', 'Society', 'Every unit takes one place: homes make room for your army, and more people pay more taxes.'),
      { title: 'The market', text: `Open ${press('nation', 'Nation')} on the left and find the market. Sell something you have too much of, or buy what is missing.`, glow: '[data-act="panel"][data-panel="nation"], [data-act="trade"]',
        start: () => { this.base = this.local.stats.trades || 0; }, check: () => (this.local.stats.trades || 0) > this.base },
      this._place('factory', 'Military', 'It turns your minerals and oil into tanks.'),
      this._info('Spend, do not hoard', 'Money in the bank does not defend you. Keep every factory busy, keep a small reserve for shots and repairs, and build more when a stock grows.'),
    ];
  }

  _defence() {
    return [
      { title: 'Air and missile defence', text: 'Three layers protect a nation: anti-aircraft vehicles against what flies low, SAM batteries against aircraft and cruise missiles, ABM batteries against ballistic missiles. All of them need eyes.', next: true },
      this._place('radar'), this._wait('radar'),
      this._place('sam_site', null, 'Put it between your capitol and the sea.'), this._wait('sam_site'),
      this._raid(),
      this._place('abm_site'), this._wait('abm_site'),
      this._ballistic(),
      this._info('Against nuclear missiles', 'One ABM only scratches a nuclear missile. Three must hit it together, and only the third destroys it: build three batteries with a radar, close to what you want to protect.'),
      this._info('What nothing stops', 'Hypersonic missiles cannot be shot down. Spread your important buildings, hide them with camouflage towers and keep a builder ready.'),
    ];
  }

  _attack() {
    let army = [];
    return [
      { title: 'Plan an attack', text: 'You have an army: tanks, rocket launchers, anti-aircraft, a medic and helicopters. Together they beat a much larger force that comes one by one.', next: true,
        start: () => { ['tank', 'tank', 'tank', 'rocket_artillery', 'rocket_artillery', 'aa_gun', 'repair_medic', 'helicopter', 'helicopter'].forEach((id, k) => army.push(this.unit(id, k - 4).id)); const e = this.m.get(army[0]); this.rig.jumpTo(e.x, e.z, 120); } },
      { title: 'The whole army', text: `Press ${press('army', 'Army')} on the left: every fighting unit is selected.`, glow: '[data-act="army"]', check: () => this.ctrl.selection.size >= 5 },
      { title: 'Pick your own group', text: `Press ${press('multi', 'Select')} on the left. ${T('Tap', 'Click')} units of different kinds, drag a box around them, or add whole kinds from the list. Then press <b>Done</b>.`, glow: '#multiBtn, [data-act="multi-done"]',
        start: () => { this.ctrl.clearSelection(); this.picked = false; }, check: () => { if (this.ctrl.multi) this.picked = true; return !!this.picked && !this.ctrl.multi && this.ctrl.selection.size >= 2; } },
      { title: 'Advance together', text: `Enemy targets are marked. Press ${press('attack', 'Attack')} and ${tapWord} the ground near them: the army fights everything it meets on the way.`, glow: '[data-act="order"][data-kind="attack"]',
        start: () => { const e = this.m.get(army[0]) || this.hero() || this.local.home; this.ts = [this.target('g', e, 46), this.target('g', e, 56, 'soldiers')]; },
        check: () => this.ts.every((t) => this.gone(t)) },
      { title: 'Make a plan', text: `Open ${press('plan', 'Plan')} on the left and switch planning on. Now orders are not carried out: they become steps of the plan. Select units and give at least one order.`, glow: '[data-panel="plan"], [data-act="planmode"]',
        start: () => { const e = this.m.get(army[0]) || this.local.home; this.ts = [this.target('g', e, 50)]; }, check: () => this.hud.planner.steps.length > 0 },
      { title: 'Command', text: 'Press <b>Command</b>: all steps start at the same moment, or with the delay you give each of them.', glow: '[data-act="command"]', check: () => !this.hud.planner.steps.length },
      { title: 'Full attack', text: `Press ${press('full', 'Full attack')} on the left, then ${tapWord} the practice target: every unit and every launcher you have goes for it.`, glow: '[data-act="fullattack"]',
        start: () => { if (this.hud.planner.active) this.hud.planner.toggle(false); if (this.hud.panel) this.hud.togglePanel(null); const e = this.m.get(army[0]) || this.local.home; this.ts = [this.target('g', e, 52, 'tank')]; }, check: () => this.gone(this.ts[0]) },
      { title: 'Bring them home', text: `Press ${press('recall', 'Recall air')} on the left. All aircraft land at the nearest airbase or carrier and save fuel.`, glow: '.rail [data-act="recall"]',
        start: () => { this.look = null; }, check: () => this.mine((e) => e.domain === 'air' && (e.landed || e.order?.type === 'rtb')).length > 0 },
      { title: 'And up again', text: `Once they are parked, ${press('deploy', 'Deploy air')} appears on the left. Press it: they take off and wait for your orders.`, glow: '#deployBtn',
        start: () => { this.parked = false; }, check: () => { const air = this.mine((e) => e.domain === 'air'); if (air.some((e) => e.landed)) this.parked = true; return !air.length || (!!this.parked && air.some((e) => !e.landed && e.order?.type !== 'rtb')); } },
    ];
  }

  _gasLesson() {
    this.kind = 'u';
    return [
      { title: 'Money from the sea', text: 'There is natural gas under the sea. Every load you bring home is worth $5,000. First you have to find it.', next: true },
      { title: 'Find a gas field', text: 'Sail the corvette out to sea and look for bubbles on the water. Ships and aircraft both find them.',
        start: () => { this.key = 'corvette'; this.heroId = null; const e = this.hero(); this.local.gasFound.clear(); this.pick(e); this.look = this._gas(); }, check: () => this.local.gasFound.size > 0 },
      { ...this._s_rig(), start: () => { this.key = 'supply_ship'; this.heroId = null; const e = this.hero(); this.look = this._gas(); this.pick(e); } },
      this._wait('gas_rig'),
      { ...this._s_haul(), start: () => { this.key = 'gas_ship'; this.heroId = null; if (!this.mine((e) => e.defId === 'shipyard').length) this.building('shipyard'); const e = this.hero(), rig = this.mine((x) => x.defId === 'gas_rig')[0]; if (rig) rig.gas = 2; this.sold = this.local.stats.gas || 0; this.pick(e); } },
      this._info('Guard the route', 'Rigs and gas carriers cannot defend themselves. Two corvettes on patrol along the route keep the money coming, and mines keep the enemy away.'),
    ];
  }

  // ------------------------------------------------------------ every frame
  update(dt) {
    super.update(dt);
    if (this.done) return;
    this.t2nd = (this.t2nd || 0) + dt;
    if (this.t2nd < 0.25) return;
    const k = this.t2nd;
    this.t2nd = 0;
    this._stock();
    // building and training go faster here
    for (const e of [...this.m.entities.values()]) {
      if (e.owner !== this.L) continue;
      if (e.kind === 'building' && !e.constructed && (e.progress += k / 9) >= 1) this.m.completeBuilding(e);
      const q = e.queue?.[0];
      if (q) q.t += k * 4;
    }
  }

  finalButtons() {
    return `<button class="btn primary" data-act="coach" data-v="guide">${icon('book')} Back to training</button><button class="btn ghost" data-act="coach" data-v="finish">Keep practising</button>`;
  }
}
const SPECIAL = {
  repair_medic: ['heal'], supply_ship: ['heal', 'rig'], gas_ship: ['haul'], minesweeper: ['sweep'],
  drone: ['ram'], drone_boat: ['ram'], tanker: ['refuel'], aewc: ['scan'], fighter: ['recall', 'deploy'],
  carrier: ['deck'], landing_ship: ['board', 'land'],
};

// In-match interface: resources, selection and orders, build, production
// and research menus, the Target Map, battle planner, hotspots, missiles in
// flight, the corner camera button and match menus.

import * as THREE from 'three';
import { icon, esc, fmt } from './icons.js';
import { STOCKS, INDICES, MARKET, TRADE_LOT, formatCost } from '../data/resources.js';
import { UNITS } from '../data/units.js';
import { BUILDINGS, BUILDABLE, RESEARCH, researchCost, researchTime, MAX_BUILDINGS, MAX_POPULATION, MAX_CAPITOLS, MINES, GAS, CAMO } from '../data/buildings.js';
import { WORLD_SIZE, GRID } from '../game/world.js';
import { hackable } from '../game/match.js';
import { gfxPicker } from './graphics.js';

const HALF = WORLD_SIZE / 2;
const BUILD_GROUPS = ['Economy', 'Military', 'Defence', 'Strategic', 'Society'];
const GROUP_ICONS = { Economy: 'treasury', Military: 'army', Defence: 'abm_site', Strategic: 'nuke', Society: 'pop' };
// Short labels for icon tiles; the full name and details are in the tooltip.
const SHORT = {
  power_plant: 'Power', farm_water: 'Farms', oil_derrick: 'Oil', mine: 'Mine', uranium_mine: 'U mine', enrichment: 'Enrich', house: 'House',
  complex: 'Complex', army_base: 'Army', factory: 'Factory', shipyard: 'Shipyard', airbase: 'Airbase', radar: 'Radar', sam_site: 'SAM',
  abm_site: 'ABM', missile_base: 'Silo', camo_tower: 'Camo', hospital: 'Hospital', university: 'Univ.', stadium: 'Stadium', transit_hub: 'Transit',
  builder: 'Builder', soldiers: 'Soldiers', tank: 'Tank', aa_gun: 'AA', apc: 'APC', rocket_artillery: 'Rockets', repair_medic: 'Medic',
  missile_launcher: 'Launcher', carrier: 'Carrier', destroyer: 'Destroyer', submarine: 'Sub', ssbn: 'SSBN', supply_ship: 'Supply',
  corvette: 'Corvette', landing_ship: 'Landing', fighter: 'Fighter', helicopter: 'Heli', tanker: 'Tanker', aewc: 'AEW&C',
  airlifter: 'Airlift', drone: 'Drone', stealth_bomber: 'Bomber', capitol: 'Capitol', gas_rig: 'Gas rig', drone_boat: 'Drone boat',
  gas_ship: 'Gas ship', minesweeper: 'MSS',
};
const AB_ICON = {
  ballistic: 'ballistic', slbm: 'ballistic', bm_salvo: 'salvo', cruise: 'cruise', tomahawk: 'tomahawk', hpm: 'hpm', mirv: 'mirv', torpedo: 'torpedo',
  nuclear: 'nuke', dive: 'dive', slbm_refit: 'research', deploy: 'deploy', airdrop: 'deploy', unload: 'cargo', hack: 'hack', guns: 'guns',
  mines: 'mines', hbomb: 'hbomb', generator: 'generator',
};
const AB_SHORT = {
  ballistic: 'Ballistic', slbm: 'SLBM', bm_salvo: 'Salvo', cruise: 'Cruise', tomahawk: 'Tomahawk', hpm: 'HPM', mirv: 'MIRV', torpedo: 'Torpedo',
  nuclear: 'Nuke', dive: 'Dive', slbm_refit: 'Refit', deploy: 'Deploy', airdrop: 'Airdrop', unload: 'Unload', hack: 'Hack', guns: 'Guns',
  mines: 'Mines', hbomb: 'H-bomb', generator: 'Generator',
};
const fmtTime = (s) => (s >= 90 ? `${Math.floor(s / 60)}:${String(Math.ceil(s % 60) % 60).padStart(2, '0')}` : `${Math.ceil(s)}s`);
const kfmt = (v) => (v >= 10000 ? `${Math.round(v / 1000)}k` : v >= 1000 ? `${(v / 1000).toFixed(1).replace(/\.0$/, '')}k` : `${Math.round(v)}`);
// The money part of a cost, plus a mark when it also needs enriched uranium.
const shortCost = (c = {}) => `${c.treasury ? `$${kfmt(c.treasury)}` : ''}${c.enriched ? ' +U' : ''}`;
const tmpV = new THREE.Vector3();

export class HUD {
  constructor({ root, overlay, match, ctrl, rig, planner, camera, onQuit, onRematch, onSave = null, saves = null, onExitYes = null, sound = null, tutorial = null, picture = null }) {
    Object.assign(this, { root, overlay, m: match, ctrl, rig, planner, camera, onQuit, onRematch, onSave, saves, onExitYes, sound, tutorial, picture });
    this.panel = null;
    this.tags = new Map();
    this.t = 0;
    this.mmT = 0;
    this.selSig = '';
    this.buildTab = 'Economy';
    this.build();
    this.bind();
    this.renderSel();
    this.updateResources();
    if (!tutorial) this.maybeManual();
  }

  // ---------------------------------------------------------------- DOM
  build() {
    const L = this.m.local;
    this.root.innerHTML = `
    <div class="hud">
      <header class="topbar">
        <button class="me" data-act="panel" data-panel="nation" aria-label="Nation overview">
          <img class="flag" alt="" src="${L.flag.url}">
          <span><b>${esc(L.nation.name)}</b><small id="stab">Stability</small></span>
        </button>
        <div class="res" id="res">
          ${STOCKS.map((s) => `<div class="pill" data-k="${s.id}" title="${esc(s.name)}">${icon(s.id)}<b>0</b><small></small></div>`).join('')}
          <div class="pill" data-k="power" title="Electricity supply / demand">${icon('power')}<b>0</b><small>MW</small></div>
          <div class="pill" data-k="units" title="Units / unit limit. The capitol houses 150, each house 25 and each residential complex 100 (up to ${MAX_POPULATION})">${icon('units')}<b>0</b><small>units</small></div>
          <div class="pill" data-k="bld" title="Buildings / limit of ${MAX_BUILDINGS} per nation">${icon('build')}<b>0</b><small>bldg</small></div>
          <div class="pill" data-k="gas" title="Gas: loads ready at your rigs and aboard your gas carriers. Each load sells for $${GAS.payout.toLocaleString('en-US')} at the shipyard" hidden>${icon('gas')}<b>0</b><small>rigs</small></div>
        </div>
        <div class="clock" id="clock">0:00</div>
        <button class="ibtn" data-act="pause" aria-label="Menu">${icon('menu')}</button>
      </header>
      <nav class="rail">
        <button data-act="panel" data-panel="nation">${icon('nation')}<span>Nation</span></button>
        <button data-act="panel" data-panel="plan" id="planBtn">${icon('plan')}<span>Plan</span></button>
        <button data-act="panel" data-panel="hotspots">${icon('hotspot')}<span>Hotspots</span><i class="badge" id="hotBadge" hidden></i></button>
        <button data-act="army">${icon('army')}<span>Army</span></button>
        <button data-act="fullattack" class="danger" id="fullBtn">${icon('full')}<span>Full attack</span></button>
        <button data-act="recall">${icon('recall')}<span>Recall air</span></button>
        <button data-act="home">${icon('home')}<span>Capitol</span></button>
      </nav>
      <aside class="side" id="side" hidden></aside>
      <div class="inflight" id="inflight"></div>
      <div class="stack">
        <div class="banner" id="followbar" hidden></div>
        <div class="modebar" id="modebar" hidden></div>
        <div class="picker" id="picker" hidden></div>
        <div class="banner plan" id="planbanner" hidden>${icon('plan')}<span>Planning: orders become steps. Press <b>Command</b> to launch them.</span><button class="btn ghost" data-act="panel" data-panel="plan">Plan</button></div>
        <div class="toasts" id="toasts" aria-live="polite"></div>
      </div>
      <button class="camfab" id="camfab" data-act="follow" hidden aria-label="360 degree camera">${icon('camera')}<span>360°</span></button>
      <section class="sel" id="sel" hidden></section>
      <div class="minimap" id="mmwrap"><canvas id="mm" width="200" height="200" aria-label="Target Map"></canvas><span>Target Map</span></div>
      <div class="coach" id="coach" hidden></div>
      <div class="hackbox" id="hackbox" hidden></div>
      <div class="modal" id="modal" hidden></div>
    </div>`;
    const $ = (id) => this.root.querySelector(`#${id}`);
    this.el = {
      res: $('res'), stab: $('stab'), clock: $('clock'), side: $('side'), inflight: $('inflight'), toasts: $('toasts'),
      followbar: $('followbar'), modebar: $('modebar'), planbanner: $('planbanner'), sel: $('sel'), mm: $('mm'),
      modal: $('modal'), hotBadge: $('hotBadge'), planBtn: $('planBtn'), camfab: $('camfab'), coach: $('coach'),
      picker: $('picker'), hackbox: $('hackbox'),
    };
    this.mmBase = this.m.world.minimapImage(200);
    this.fogCanvas = document.createElement('canvas');
    this.fogCanvas.width = this.fogCanvas.height = GRID;
    this.fogImg = this.fogCanvas.getContext('2d').createImageData(GRID, GRID);
  }

  bind() {
    this._click = (e) => {
      if (this.held) { const h = this.held; this.held = null; if (h.contains(e.target)) return; }
      const b = e.target.closest('[data-act]');
      if (!b || !this.root.contains(b)) return;
      this.sound?.ui('click');
      this.act(b.dataset.act, b.dataset, b);
    };
    this.root.addEventListener('click', this._click);
    this._press = (e) => { this.pressing = e.type === 'pointerdown'; };
    this.root.addEventListener('pointerdown', this._press);
    window.addEventListener('pointerup', this._press);
    // Press and hold a button to read its full description (phones have no hover).
    this._hold = (e) => {
      clearTimeout(this.holdT);
      this.hideTip();
      const t = e.target.closest('.tile, .act, .rail button, .pill');
      if (!t || !t.title || !this.root.contains(t)) return;
      const x0 = e.clientX, y0 = e.clientY;
      this.holdMove = (ev) => { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 10) clearTimeout(this.holdT); };
      window.addEventListener('pointermove', this.holdMove, { passive: true });
      this.holdT = setTimeout(() => { this.held = t; this.showTip(t); }, 480);
    };
    this._unhold = () => { clearTimeout(this.holdT); window.removeEventListener('pointermove', this.holdMove); };
    this.root.addEventListener('pointerdown', this._hold);
    window.addEventListener('pointerup', this._unhold);
    window.addEventListener('pointercancel', this._unhold);
    this.root.addEventListener('contextmenu', (e) => { if (e.target.closest('.tile, .act, .rail button, .pill')) e.preventDefault(); });

    const mm = this.el.mm;
    const mmPoint = (e) => {
      const r = mm.getBoundingClientRect();
      return { x: ((e.clientX - r.left) / r.width) * WORLD_SIZE - HALF, z: ((e.clientY - r.top) / r.height) * WORLD_SIZE - HALF };
    };
    mm.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      const p = mmPoint(e);
      if (this.ctrl.mode) { this.ctrl.confirmMode(p); return; }
      this.mmDrag = true;
      mm.setPointerCapture(e.pointerId);
      this.rig.jumpTo(p.x, p.z);
    });
    mm.addEventListener('pointermove', (e) => {
      if (!this.mmDrag) return;
      const p = mmPoint(e);
      this.rig.jumpTo(p.x, p.z);
    });
    mm.addEventListener('pointerup', () => { this.mmDrag = false; });

    this.m.addEventListener('notify', (e) => this.toast(e.detail));
    this.m.addEventListener('end', (e) => this.endModal(e.detail));
    this.m.addEventListener('defeated', (e) => this.defeatModal(e.detail));
    this.m.addEventListener('last-capitol', () => this.lastCapitolModal());
    this.m.addEventListener('net-lost', (e) => this.lostModal(e.detail?.reason));
    this.ctrl.addEventListener('selection', () => this.renderSel(true));
    this.ctrl.addEventListener('mode', () => this.renderMode());
    this.ctrl.addEventListener('pick-weapon', (e) => this.renderPicker(e.detail));
    this.ctrl.addEventListener('toast', (e) => this.toast(e.detail));
    this.ctrl.addEventListener('launched', (e) => {
      const pr = e.detail;
      this.rig.startFollow(() => (pr.alive ? pr.pos.clone() : null), pr.name, 30);
    });
    // Rivals: the host launches; follow the missile once it shows up here.
    this.ctrl.addEventListener('launch-pending', (e) => { this.pendingFollow = { sourceId: e.detail.sourceId, until: performance.now() + 6000 }; });
    this.m.addEventListener('projectile', (e) => {
      const pr = e.detail, pf = this.pendingFollow;
      if (!pf || pr.sourceId !== pf.sourceId || performance.now() > pf.until || pr.owner !== this.m.local.index) return;
      this.pendingFollow = null;
      this.rig.startFollow(() => (pr.alive ? pr.pos.clone() : null), pr.name, 30);
    });
    this.planner.addEventListener('change', () => {
      this.el.planbanner.hidden = !this.planner.active;
      this.el.planBtn.classList.toggle('on', this.planner.active);
      if (this.panel === 'plan') this.renderSide();
    });
    this.planner.addEventListener('executed', (e) => this.toast({ text: `Operation launched: ${e.detail} step${e.detail > 1 ? 's' : ''}`, kind: 'good' }));
    this.planner.addEventListener('failed', (e) => this.toast({ text: e.detail, kind: 'warn' }));
    this.rig.onFollowChange = (f) => this.renderFollow(f);
  }

  showTip(el) {
    this.hideTip();
    const tip = document.createElement('div');
    tip.className = 'tip';
    tip.textContent = el.title;
    document.body.appendChild(tip);
    const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    const x = Math.max(6, Math.min(window.innerWidth - w - 6, r.left + r.width / 2 - w / 2));
    const y = r.top - h - 8 > 4 ? r.top - h - 8 : Math.min(window.innerHeight - h - 4, r.bottom + 8);
    tip.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    this.tipEl = tip;
    this.tipT = setTimeout(() => this.hideTip(), 3200);
  }

  hideTip() {
    clearTimeout(this.tipT);
    this.tipEl?.remove();
    this.tipEl = null;
  }

  dispose() {
    this.hideTip();
    clearTimeout(this.holdT);
    window.removeEventListener('pointerup', this._unhold);
    window.removeEventListener('pointercancel', this._unhold);
    this.root.removeEventListener('pointerdown', this._hold);
    this.root.removeEventListener('click', this._click);
    this.root.removeEventListener('pointerdown', this._press);
    window.removeEventListener('pointerup', this._press);
    this.root.innerHTML = '';
    this.overlay.innerHTML = '';
    this.tags.clear();
  }

  // ---------------------------------------------------------------- actions
  act(a, d) {
    const m = this.m, ctrl = this.ctrl;
    const sel = ctrl.ownSelected();
    const one = sel[0];
    const toastIf = (r) => { if (r && r.ok === false && r.reason) this.toast({ text: r.reason, kind: 'warn' }); };
    switch (a) {
      case 'panel': this.togglePanel(d.panel); break;
      case 'closeside': this.togglePanel(null); break;
      case 'army': ctrl.selectArmy(); if (!ctrl.selection.size) this.toast({ text: 'No combat units yet', kind: 'info' }); break;
      case 'home': { const c = m.get(m.local.capitolId); if (c) this.rig.jumpTo(c.x, c.z); break; }
      case 'pause': this.pauseModal(); break;
      case 'deselect': ctrl.clearSelection(); break;
      case 'follow': { const e = d.id ? m.get(+d.id) : ctrl.selected()[0]; if (e) this.followKey(`e:${e.id}`); break; }
      case 'stop': m.stop(ctrl.ownUnits().map((e) => e.id)); this.toast({ text: 'Orders cancelled', kind: 'info' }); break;
      case 'order': ctrl.beginOrder(d.kind); break;
      case 'alltype': { const n = ctrl.selectAllOfType(d.def); this.toast({ text: `${n} × ${(UNITS[d.def] || BUILDINGS[d.def]).name} selected`, kind: 'info' }); break; }
      case 'place': if (one?.def.builder || one?.def.seaBuilder) ctrl.beginPlacement(d.def, one.id); break;
      case 'demolish': { const b = m.get(+d.id); if (b) this.confirmDemolish(b); break; }
      case 'demolish-yes': { this.closeModal(); if (!m.multiplayer) m.paused = false; const r = m.demolish(+d.id); toastIf(r); if (r?.ok !== false) ctrl.clearSelection(); break; }
      case 'salvo': ctrl.setSalvoCount(+d.v); break;
      case 'course-undo': ctrl.undoCourse(); break;
      case 'course-lay': ctrl.finishCourse(); break;
      case 'fighton': this.closeModal(); if (!m.multiplayer) m.paused = false; m.fightOn(m.local.index); break;
      case 'buildtab': this.buildTab = d.tab; this.renderSel(true); break;
      case 'queue': toastIf(m.queueUnit(+d.id, d.def)); this.renderSel(true); break;
      case 'research': toastIf(m.queueResearch(+d.id, d.r)); this.renderSel(true); break;
      case 'cancelq': m.cancelQueued(+d.id, +d.i); this.renderSel(true); break;
      case 'cancelsite': { const r = m.cancelBuilding(+d.id); toastIf(r); if (r?.ok) ctrl.clearSelection(); break; }
      case 'ability': ctrl.beginAbility(+d.id, d.ab); break;
      case 'pickw': if (d.w === 'cancel') { ctrl.pendingAttack = null; this.renderPicker(null); } else ctrl.finishAttack(d.w === 'auto' ? null : d.w); break;
      case 'firesalvo': ctrl.fireSalvo(); break;
      case 'fullattack': if (!m.local.alive) break; ctrl.beginFullAttack(); break;
      case 'recall': {
        const air = ctrl.ownUnits().filter((u) => u.domain === 'air');
        const r = m.recallAir(m.local.index, air.map((u) => u.id));
        if (r && r.ok === false && r.reason) this.toast({ text: r.reason, kind: 'warn' });
        break;
      }
      case 'hackans': {
        const h = m.local.hack;
        if (!h) break;
        this.hackDone = h.q;
        const r = m.hackAnswer(m.local.index, +d.v);
        toastIf(r);
        this.renderHack();
        break;
      }
      case 'save': this.saveModal(); break;
      case 'save-slot': this.saveToSlot(+d.v, d.full === '1'); break;
      case 'exit-menu': this.closeModal(); this.onQuit?.(); break;
      case 'seltype': ctrl.select(ctrl.ownSelected().filter((e) => e.defId === d.def).map((e) => e.id)); break;
      case 'cancelmode': ctrl.cancelMode(); break;
      case 'exitcam': this.rig.stopFollow(); break;
      case 'planmode': this.planner.toggle(); break;
      case 'command': if (!this.planner.execute()) this.toast({ text: 'The plan is empty', kind: 'warn' }); break;
      case 'clearplan': this.planner.clear(); break;
      case 'rmstep': this.planner.remove(+d.id); break;
      case 'delay': this.planner.cycleDelay(+d.id); break;
      case 'hotview': this.rig.jumpTo(+d.x, +d.z, 110); break;
      case 'hotsend': {
        const units = ctrl.ownUnits();
        if (!units.length) { this.toast({ text: 'Select units to send as reinforcements', kind: 'warn' }); break; }
        m.orderAttackMove(units.map((u) => u.id), +d.x, +d.z);
        this.toast({ text: `${units.length} unit${units.length > 1 ? 's' : ''} sent to reinforce`, kind: 'good' });
        break;
      }
      case 'followp': this.followKey(`p:${d.id}`); break;
      case 'trade': {
        toastIf(m.trade(m.local.index, d.k, +d.lots));
        this.updateResources();
        this.renderSide();
        break;
      }
      case 'resume': this.closeModal(); if (!m.multiplayer) m.paused = false; break;
      case 'surrender': this.confirmSurrender(); break;
      case 'surrender-yes': this.closeModal(); m.paused = false; m.surrender(m.local.index); break;
      case 'quit': this.closeModal(); this.onQuit?.(); break;
      case 'rematch': this.closeModal(); this.onRematch?.(); break;
      case 'closemodal': this.closeModal(); break;
      case 'exit-no': this.closeModal(); if (!m.multiplayer) m.paused = false; break;
      case 'exit-yes': this.closeModal(); this.onExitYes?.(); break;
      case 'manual': this.manualModal(); break;
      case 'manual-ok': this.closeModal(); try { localStorage.setItem('12n-tutorial', '1'); } catch { /* storage unavailable */ } if (!m.multiplayer) m.paused = false; break;
      case 'sound': this.sound?.toggle(); this.pauseModal(); break;
      case 'music': this.sound?.toggleMusic(); this.pauseModal(); break;
      case 'gfx': this.picture?.set(d.v); this.pauseModal(); break;
      case 'coach': this.tutorial?.act(d.v); break;
    }
  }

  followKey(key) {
    const [kind, idStr] = key.split(':');
    const id = +idStr;
    if (kind === 'e') {
      const e = this.m.get(id);
      if (!e) return;
      const dist = e.kind === 'building' ? 40 : e.domain === 'sea' ? 34 : 18;
      this.rig.startFollow(() => {
        const x = this.m.get(id);
        return x && !x.carrier ? new THREE.Vector3(x.x, (x.landed ? Math.max(0, this.m.world.height(x.x, x.z)) + 2 : x.y) + 1.5, x.z) : null;
      }, e.def.name, dist);
    } else {
      const pr = this.m.projectiles.find((p) => p.id === id);
      if (pr) this.rig.startFollow(() => (pr.alive ? pr.pos.clone() : null), pr.name, pr.kind === 'ballistic' || pr.kind === 'mirv' ? 30 : 16);
    }
  }

  togglePanel(name) {
    this.panel = this.panel === name ? null : name;
    if (name === 'plan' && this.panel === 'plan' && !this.planner.active) this.planner.toggle(true);
    this.renderSide();
  }

  // ---------------------------------------------------------------- update
  update(dt) {
    this.updateOverlay();
    this.t += dt;
    if (this.t > 0.25) {
      this.t = 0;
      this.updateResources();
      this.renderSel(false);
      this.renderInflight();
      this.sideT = (this.sideT || 0) + 1;
      if (this.panel && this.panel !== 'plan' && !this.pressing && this.sideT % 2 === 0) this.renderSide();
      this.renderHack();
      const hs = this.m.getHotspots();
      this.el.hotBadge.hidden = !hs.length;
      this.el.hotBadge.textContent = hs.length;
      this.el.camfab.hidden = !this.ctrl.selected().length || !!this.rig.follow;
    }
    this.mmT += dt;
    if (this.mmT > 0.2) { this.mmT = 0; this.drawMinimap(); }
  }

  updateResources() {
    const p = this.m.local;
    for (const pill of this.el.res.children) {
      const k = pill.dataset.k;
      const b = pill.querySelector('b'), s = pill.querySelector('small');
      const lvl = p.low?.[k];
      pill.classList.toggle('low', lvl === 'low');
      pill.classList.toggle('crit', lvl === 'crit');
      if (k === 'units') {
        const n = this.m.unitCount(p.index), cap = this.m.unitCap(p.index);
        b.textContent = `${n}/${cap}`;
        pill.classList.toggle('bad', n >= cap);
        continue;
      }
      if (k === 'bld') {
        const n = this.m.buildingCount(p.index);
        b.textContent = `${n}/${MAX_BUILDINGS}`;
        pill.classList.toggle('bad', n >= MAX_BUILDINGS);
        continue;
      }
      if (k === 'gas') {
        pill.hidden = !(p.gasFound?.size || p.rigs);
        b.textContent = Math.floor(p.gas || 0);
        s.textContent = `${p.rigs || 0} rig${p.rigs === 1 ? '' : 's'}`;
        continue;
      }
      if (k === 'power') {
        b.textContent = `${p.power.supply}/${p.power.demand}`;
        pill.classList.toggle('bad', p.power.ratio < 1 && !lvl);
        continue;
      }
      if (k === 'uranium' || k === 'enriched') {
        // only once the nation mines or enriches uranium
        const show = (p.stocks[k] || 0) > 0.05 || Math.abs(p.rates[k] || 0) > 0.001;
        pill.hidden = !show;
        if (!show) continue;
      }
      b.textContent = fmt(p.stocks[k]);
      const r = p.rates[k] || 0;
      s.textContent = `${r >= 0 ? '+' : '−'}${Math.abs(r) >= 10 ? Math.round(Math.abs(r)) : Math.abs(r).toFixed(1)}/s`;
      s.className = r < -0.05 ? 'neg' : 'pos';
      pill.classList.toggle('bad', p.shortages.has(k) && !lvl);
    }
    const stab = Math.round(p.stability);
    this.el.stab.textContent = `Stability ${stab}% · Pop ${Math.round(p.population)}/${Math.max(15, Math.round(p.housing || 0))}${p.headless ? ' · NO CAPITOL' : ''}${this.m.isHacked(p.index) ? ' · HACKED' : ''}`;
    this.el.stab.className = stab < 35 ? 'bad' : stab < 55 ? 'warn' : '';
    const t = Math.floor(this.m.time);
    this.el.clock.textContent = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  }

  // ---------------------------------------------------------------- overlay
  project(x, y, z) {
    tmpV.set(x, y, z).project(this.camera);
    if (tmpV.z > 1 || tmpV.x < -1.1 || tmpV.x > 1.1 || tmpV.y < -1.1 || tmpV.y > 1.1) return null;
    return { x: (tmpV.x * 0.5 + 0.5) * this.overlay.clientWidth, y: (-tmpV.y * 0.5 + 0.5) * this.overlay.clientHeight };
  }

  tag(key, cls) {
    let t = this.tags.get(key);
    if (!t) {
      const el = document.createElement('div');
      el.className = `tag ${cls}`;
      el.innerHTML = '<div class="hp"><i></i></div>';
      this.overlay.appendChild(el);
      t = { el, hp: el.firstChild, bar: el.firstChild.firstChild, seen: 0 };
      this.tags.set(key, t);
    }
    t.seen = this.frame;
    return t;
  }

  // Health bars over damaged or selected units, and plan step numbers.
  updateOverlay() {
    this.frame = (this.frame || 0) + 1;
    const m = this.m, L = m.local;
    let n = 0;
    for (const e of m.entities.values()) {
      if (!e.obj.visible || n > 160) continue;
      const selected = this.ctrl.selection.has(e.id);
      const building = e.kind === 'building';
      const damaged = e.hp < e.maxHp - 1;
      if (!(selected || damaged || (building && !e.constructed))) continue;
      const lift = building ? 9 : e.domain === 'sea' ? 7 : e.domain === 'air' ? 4 : 4.5;
      const s = this.project(e.x, (e.landed ? Math.max(0, m.world.height(e.x, e.z)) + 2 : e.y) + lift, e.z);
      if (!s) continue;
      n++;
      const t = this.tag(`e:${e.id}`, e.owner === L.index ? 'own' : 'foe');
      t.el.style.transform = `translate3d(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px,0)`;
      const k = building && !e.constructed ? e.progress : e.hp / e.maxHp;
      t.bar.style.width = `${Math.max(0, k * 100).toFixed(0)}%`;
      t.hp.className = `hp ${building && !e.constructed ? 'build' : k < 0.35 ? 'low' : k < 0.65 ? 'mid' : ''}`;
    }
    for (const step of this.planner.steps) {
      const s = this.project(step.anchor.x, step.anchor.y, step.anchor.z);
      const key = `s:${step.id}`;
      let t = this.tags.get(key);
      if (!t) {
        const el = document.createElement('div');
        el.className = 'tag step';
        this.overlay.appendChild(el);
        t = { el };
        this.tags.set(key, t);
      }
      t.seen = this.frame;
      t.el.textContent = this.planner.steps.indexOf(step) + 1;
      t.el.hidden = !s;
      if (s) t.el.style.transform = `translate3d(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px,0)`;
    }
    for (const [k, t] of this.tags) {
      if (t.seen !== this.frame) { t.el.remove(); this.tags.delete(k); }
    }
  }

  // ---------------------------------------------------------------- selection
  renderSel(force) {
    const sel = this.ctrl.selected();
    const box = this.el.sel;
    if (!sel.length) { box.hidden = true; this.selSig = ''; this.el.camfab.hidden = true; return; }
    box.hidden = false;
    this.el.camfab.hidden = !!this.rig.follow;
    const p = this.m.local;
    const one = sel.length === 1 ? sel[0] : null;
    const affordable = (cost) => this.m.canAfford(p, cost);
    let sig = sel.map((e) => e.id).join(',') + `|${this.buildTab}|${!!this.ctrl.mode}|${this.planner.active}`;
    if (one) {
      sig += `|${one.constructed}|${(one.queue || []).map((q) => q.defId || q.research).join('.')}|${(one.jobs || []).join('.')}|${one.order?.buildingId}`;
      sig += `|${one.abilities.map((a) => `${a.id}${a.cd > 0}${a.locked}`).join('.')}|${one.dived}|${one.cargo?.length}|${one.flares}`;
      if (one.def.airCap) sig += `|air${this.m.airOnBoard(one)}`;
      if (one.def.builder) sig += `|b${this.m.buildingCount(p.index)}`;
      if (one.def.produces || one.def.launches) sig += `|u${this.m.unitCount(p.index)}/${this.m.unitCap(p.index)}`;
      if (one.defId === 'gas_rig') sig += `|g${Math.floor(one.gas || 0)}`;
      if (one.defId === 'gas_ship') sig += `|l${one.load || 0}`;
      if (one.def.seaBuilder) sig += `|f${p.gasFound?.size || 0}`;
      if (one.defId === 'corvette') sig += `|m${this.m.mines.filter((mn) => mn.layer === one.id).length}`;
      if (one.owner === p.index) {
        const items = one.def.builder ? BUILDABLE.map((id) => BUILDINGS[id].cost) : (one.def.produces || one.def.launches || []).map((id) => this.m.unitCost(p.index, id));
        sig += `|${items.map((c) => (affordable(c) ? 1 : 0)).join('')}|${one.abilities.map((a) => (affordable(a.cost) ? 1 : 0)).join('')}`;
        if (one.def.research) sig += `|${one.def.research.map((r) => p.upgrades[r]).join('.')}|${one.def.research.map((r) => (affordable(researchCost(r, p.upgrades[r])) ? 1 : 0)).join('')}`;
      }
    }
    if (!force && sig === this.selSig) { this.refreshSel(one); return; }
    this.selSig = sig;
    box.innerHTML = one ? this.single(one) : this.multi(sel);
    this.refreshSel(one);
  }

  refreshSel(one) {
    if (!one) return;
    const box = this.el.sel;
    const hp = box.querySelector('.bar.hpb i');
    if (hp) {
      const k = one.kind === 'building' && !one.constructed ? one.progress : one.hp / one.maxHp;
      hp.style.width = `${(k * 100).toFixed(1)}%`;
      box.querySelector('.bar.hpb span').textContent = one.kind === 'building' && !one.constructed
        ? `Under construction ${Math.round(one.progress * 100)}%` : `${Math.max(0, Math.round(one.hp))} / ${one.maxHp}`;
    }
    const fuel = box.querySelector('.bar.fuel i');
    if (fuel) {
      fuel.style.width = `${(one.fuel / one.maxFuel) * 100}%`;
      box.querySelector('.bar.fuel span').textContent = one.landed ? 'Refuelling and rearming' : `Fuel ${Math.round(one.fuel)}s${one.maxFlares ? ` · Flares ${one.flares}/${one.maxFlares}` : ''}`;
    }
    box.querySelectorAll('.qchip').forEach((c) => {
      const q = one.queue?.[+c.dataset.i];
      if (q) c.querySelector('i').style.width = `${Math.min(100, (q.t / q.total) * 100)}%`;
    });
    box.querySelectorAll('.jobchip').forEach((c) => {
      const b = this.m.get(+c.dataset.id);
      if (b) c.querySelector('i').style.width = `${Math.round((b.constructed ? b.hp / b.maxHp : b.progress) * 100)}%`;
    });
    box.querySelectorAll('[data-cd]').forEach((el) => {
      const ab = this.m.abilityFor(one, el.dataset.cd);
      el.textContent = ab && ab.cd > 0 ? fmtTime(ab.cd) : '';
      el.parentElement.classList.toggle('cool', !!(ab && ab.cd > 0));
    });
  }

  head(e) {
    const owner = this.m.players[e.owner];
    return `<div class="sel-head">
      <img class="flag sm" alt="" src="${owner.flag.url}">
      <div><b>${esc(e.def.name)}</b><small>${esc(e.def.cat)}${e.owner !== this.m.local.index ? ` · ${esc(owner.nation.name)}` : ''}${e.tier && e.tier !== 2 && this.m.mode === 'real' ? ` · Tier ${e.tier}` : ''}${e.dived ? ' · Submerged' : ''}</small></div>
      <button class="ibtn x" data-act="deselect" aria-label="Close">${icon('close')}</button>
    </div>
    <div class="bar hpb"><i></i><span></span></div>
    ${e.maxFuel ? '<div class="bar fuel"><i></i><span></span></div>' : ''}`;
  }

  costTag(cost, extra = '') {
    return `<small class="cost">${esc(formatCost(cost))}${extra}</small>`;
  }

  // Weapons and abilities as icon tiles: a short label, the price in money,
  // and a countdown while reloading. Full details are in the tooltip.
  abilityBtn(e, ab) {
    const ok = this.m.canAfford(this.m.local, ab.cost);
    const id = ab.id;
    const name = ab.toggle && e.dived ? ab.offName : AB_SHORT[id] || ab.name;
    const per = ab.salvo ? ` each (up to ${ab.salvo})` : '';
    const tip = [ab.toggle && e.dived ? ab.offName : ab.name, ab.desc, Object.keys(ab.cost || {}).length ? `${formatCost(ab.cost)}${per}` : '', ab.range ? `Range ${ab.range}` : '', ab.cooldown >= 60 ? `Reload ${fmtTime(ab.cooldown)}` : '']
      .filter(Boolean).join(' · ');
    return `<button class="tile ab ${ab.nuke ? 'danger' : ab.toggle || id === 'unload' ? '' : 'primary'} ${ok ? '' : 'poor'}" data-act="ability" data-id="${e.id}" data-ab="${id}" title="${esc(tip)}" aria-label="${esc(tip)}">
      ${icon(AB_ICON[id] || 'missile')}<b>${esc(name)}${ab.salvo ? `<i>×${ab.salvo}</i>` : ''}</b><small class="price">${shortCost(ab.cost)}</small><small class="cd" data-cd="${id}"></small></button>`;
  }

  orderBtns(units) {
    const fighting = units.some((u) => u.weapons.length || this.m.strikeAbilities(u).length);
    const air = units.some((u) => u.domain === 'air');
    const md = this.ctrl.mode?.type === 'order' ? this.ctrl.mode.order : null;
    return `<button class="act sq ${md === 'move' ? 'on' : ''}" data-act="order" data-kind="move" title="Move: tap the destination">${icon('move')}<span><b>Move</b></span></button>
      ${fighting ? `<button class="act sq ${md === 'attack' ? 'on' : ''}" data-act="order" data-kind="attack" title="Attack: tap an enemy or an area. Launchers and submarines fire their missiles">${icon('attack')}<span><b>Attack</b></span></button>` : ''}
      <button class="act sq ${md === 'patrol' ? 'on' : ''}" data-act="order" data-kind="patrol" title="Patrol: loops between here and the point you tap until you give another order">${icon('patrol')}<span><b>Patrol</b></span></button>
      ${air ? `<button class="act sq" data-act="recall" title="Back to the nearest airbase or carrier with room, and stay parked to save fuel">${icon('recall')}<span><b>Base</b></span></button>` : ''}
      <button class="act sq" data-act="stop" title="Stop">${icon('stop')}<span><b>Stop</b></span></button>`;
  }

  single(e) {
    const own = e.owner === this.m.local.index;
    const d = e.def;
    const p = this.m.local;
    let h = this.head(e);
    if (!own) {
      h += `<p class="role">${esc(d.role)}</p>`;
      if (e.weapon) h += `<p class="stats">Range ${Math.round(this.m.maxRange(e))} · Damage ${Math.round(this.m.dmgOf(e))}</p>`;
      return h;
    }
    const stats = [];
    if (e.weapons.length) stats.push(`Range ${Math.round(this.m.maxRange(e))}`, `Damage ${e.weapons.map((w) => Math.round(this.m.dmgOf(e, w)) * (w.stick || w.salvo || 1)).join(' + ')}`);
    if (e.kind === 'unit') stats.push(`Speed ${e.speed}`);
    stats.push(`Vision ${e.vision}`);
    if (e.radar) stats.push(`Radar ${e.radar}`);
    if (e.cargo) stats.push(`Cargo ${e.cargo.length}/${e.cargoCap}`);
    if (d.airCap) stats.push(`Aircraft ${this.m.airOnBoard(e)}/${d.airCap}`);
    if (d.housing) stats.push(`Homes ${d.housing}`);
    if (d.convert) stats.push(`Ore → U-235`);
    if (d.power > 0) stats.push(`Supplies ${d.power} MW`);
    if (d.power < 0) stats.push(`Uses ${-d.power} MW`);
    if (d.upkeep) stats.push(`Upkeep ${formatCost(d.upkeep)}/s`);
    if (e.defId === 'capitol') stats.push(`Capitols ${this.m.capitols(p.index).length}/${MAX_CAPITOLS}`);
    if (e.defId === 'gas_rig' && e.constructed) stats.push(`Gas ready ${Math.floor(e.gas || 0)}/${GAS.rigCap} loads`);
    if (e.defId === 'gas_ship') stats.push(e.load ? 'Carrying 1 load of gas' : 'Empty: sails to a rig with gas');
    if (d.abilities?.some((a) => a.course)) stats.push(`Mines laid ${this.m.mines.filter((mn) => mn.layer === e.id).length}`);
    if (d.camo) {
      const n = this.m.camoTowers(p.index).length, c = p.camo;
      stats.push(`Towers ${n}/${CAMO.max}`);
      stats.push(n < CAMO.min ? `Camouflage needs ${CAMO.min - n} more tower${CAMO.min - n > 1 ? 's' : ''}` : !c?.on ? 'Camouflage down: no power' : c.gen ? (p.camoGen > this.m.time ? `Camouflage on generator: ${Math.ceil(p.camoGen - this.m.time)}s` : 'Camouflage on generator') : 'Camouflage up');
      if (c?.on) stats.push(`Hiding ${c.hidden || 0}/${CAMO.buildings} buildings${c.over ? ` (${c.over} more inside, not hidden)` : ''}`);
    }
    h += `<p class="stats">${stats.map(esc).join(' · ')}</p>`;
    const acts = [];
    if (e.kind === 'unit') {
      acts.push(this.orderBtns([e]));
      const same = [...this.m.entities.values()].filter((u) => u.owner === p.index && u.defId === e.defId && !u.carrier).length;
      if (same > 1) acts.push(`<button class="act sq" data-act="alltype" data-def="${e.defId}" title="Select every ${esc(d.name)}">${icon('all')}<span><b>All ${same}</b></span></button>`);
    }
    for (const ab of e.abilities) if (!ab.locked && (e.kind === 'unit' || e.constructed)) acts.push(this.abilityBtn(e, ab));
    if (e.kind === 'building' && !e.constructed) acts.push(`<button class="act" data-act="cancelsite" data-id="${e.id}">${icon('close')}<span><b>Cancel construction</b><small>Refund ${e.progress < 0.02 ? 100 : Math.round((1 - 0.5 * e.progress) * 100)}%</small></span></button>`);
    if (e.kind === 'building' && e.constructed && e.defId !== 'capitol') acts.push(`<button class="act sq danger" data-act="demolish" data-id="${e.id}" title="Demolish: the rubble stays, and a builder can clear it to recover 70% of the cost">${icon('demolish')}<span><b>Demolish</b></span></button>`);
    if (acts.length) h += `<div class="acts">${acts.join('')}</div>`;
    if (e.cargo?.length) h += `<p class="stats">On board: ${esc(summarizeIds(this.m, e.cargo))}. Use Land troops and tap a shore.</p>`;
    else if (e.cargo) h += '<p class="hint">Select ground units and tap this ship to load them.</p>';

    if (d.builder) {
      const jobs = [e.order?.buildingId, ...(e.jobs || [])].filter((id) => id != null && this.m.get(id));
      if (jobs.length) {
        h += `<div class="queue">${jobs.map((id, i) => {
          const b = this.m.get(id);
          return `<span class="qchip jobchip" data-id="${id}"><i></i><span>${i === 0 ? '▶ ' : `${i + 1}. `}${esc(b.def.name)}${b.constructed ? ' (repair)' : ''}</span>${b.constructed ? '' : `<button class="mini" data-act="cancelsite" data-id="${id}" aria-label="Cancel construction">${icon('close')}</button>`}</span>`;
        }).join('')}</div>`;
      }
      const nb = this.m.buildingCount(p.index);
      h += `<div class="grid-title">Build <small class="${nb >= MAX_BUILDINGS ? 'bad' : ''}">${nb}/${MAX_BUILDINGS}</small></div>`;
      h += `<div class="tabs icons">${BUILD_GROUPS.map((g) => `<button class="tab ${this.buildTab === g ? 'on' : ''}" data-act="buildtab" data-tab="${g}" title="${g}" aria-label="${g}">${icon(GROUP_ICONS[g])}<span>${g}</span></button>`).join('')}</div><div class="tiles">`;
      h += BUILDABLE.filter((id) => BUILDINGS[id].cat === this.buildTab).map((id) => {
        const b = BUILDINGS[id];
        const ok = this.m.canAfford(p, b.cost) && nb < MAX_BUILDINGS;
        const tip = `${b.name}: ${b.role} · ${formatCost(b.cost)} · ${b.build}s${b.power ? ` · ${b.power > 0 ? '+' : ''}${b.power} MW` : ''}${b.housing ? ` · homes for ${b.housing}` : ''}`;
        return `<button class="tile ${ok ? '' : 'poor'}" data-act="place" data-def="${id}" title="${esc(tip)}" aria-label="${esc(tip)}">${icon(id)}<b>${esc(SHORT[id] || b.name)}</b><small class="price">${shortCost(b.cost)}</small></button>`;
      }).join('');
      h += '</div>';
    }
    if (d.seaBuilder) {
      const b = BUILDINGS.gas_rig;
      const ok = this.m.canAfford(p, b.cost) && this.m.buildingCount(p.index) < MAX_BUILDINGS;
      const tip = `${b.name}: ${b.role} · ${formatCost(b.cost)} · ${b.build}s`;
      h += `<div class="grid-title">Build at sea <small>${p.gasFound?.size ? 'Tap a gas field you found' : 'Find gas first: bubbles at sea'}</small></div><div class="tiles">`;
      h += `<button class="tile ${ok && p.gasFound?.size ? '' : 'poor'}" data-act="place" data-def="gas_rig" title="${esc(tip)}" aria-label="${esc(tip)}">${icon('gas_rig')}<b>Gas rig</b><small class="price">${shortCost(b.cost)}</small></button></div>`;
    }
    const produces = e.kind === 'building' ? d.produces : d.launches;
    if (produces && (e.kind === 'unit' || e.constructed)) {
      const nu = this.m.unitCount(p.index), cap = this.m.unitCap(p.index);
      h += `<div class="grid-title">Produce <small>${e.kind === 'building' ? 'Tap the map: rally point' : 'From the deck'} · <span class="${nu >= cap ? 'bad' : ''}">Units ${nu}/${cap}</span></small></div><div class="tiles">`;
      h += produces.map((id) => {
        const u = UNITS[id];
        const cost = this.m.unitCost(p.index, id);
        const limit = this.m.unitLimit(e, id);
        const ok = this.m.canAfford(p, cost) && !limit;
        const tip = `${u.name}: ${u.role} · ${formatCost(cost)} · ${u.build}s${limit ? ` · ${limit}` : ''}`;
        return `<button class="tile ${ok ? '' : 'poor'}" data-act="queue" data-id="${e.id}" data-def="${id}" title="${esc(tip)}" aria-label="${esc(tip)}">${icon(id)}<b>${esc(SHORT[id] || u.name)}</b><small class="price">${shortCost(cost)}</small></button>`;
      }).join('');
      h += '</div>';
    }
    if (d.research && e.constructed) {
      h += `<div class="grid-title">Research <small>Upgrades apply to the whole nation</small></div><div class="bgroup">`;
      h += d.research.map((rid) => {
        const R = RESEARCH[rid];
        const lvl = p.upgrades[rid];
        const done = lvl >= R.max;
        const cost = researchCost(rid, lvl);
        const ok = this.m.canAfford(p, cost);
        return `<button class="item ${done || !ok ? 'poor' : ''}" data-act="research" data-id="${e.id}" data-r="${rid}" title="${esc(R.effect)}" ${done ? 'disabled' : ''}>
          <b>${esc(R.name)} <span class="lvl">${'●'.repeat(lvl)}${'○'.repeat(R.max - lvl)}</span></b>
          <small class="cost">${done ? 'Fully researched' : `${esc(formatCost(cost))} · ${researchTime(rid, lvl)}s`}</small><small class="cost">${esc(R.effect)}</small></button>`;
      }).join('');
      h += '</div>';
    }
    if (e.queue?.length) {
      h += `<div class="queue">${e.queue.map((q, i) => `<button class="qchip" data-act="cancelq" data-id="${e.id}" data-i="${i}" title="Cancel (${q.t > 0 ? '80' : '100'}% refund)"><i></i>${q.research ? icon('research') : icon(q.defId)}<span>${esc(q.research ? RESEARCH[q.research].name : SHORT[q.defId] || UNITS[q.defId].name)}</span>${icon('close')}</button>`).join('')}</div>`;
    }
    if (e.kind === 'building' && !e.constructed) h += '<p class="hint">Select a builder and tap this site to keep building it.</p>';
    return h;
  }

  multi(sel) {
    const own = sel.filter((e) => e.owner === this.m.local.index);
    const units = own.filter((e) => e.kind === 'unit');
    const counts = {};
    for (const e of sel) counts[e.defId] = (counts[e.defId] || 0) + 1;
    return `<div class="sel-head">
        <div><b>${sel.length} selected</b><small>Tap the ground to move, an enemy to attack</small></div>
        <button class="ibtn x" data-act="deselect" aria-label="Close">${icon('close')}</button>
      </div>
      <div class="chips">${Object.entries(counts).map(([id, n]) => `<button class="chip" data-act="seltype" data-def="${id}">${n}× ${esc((UNITS[id] || BUILDINGS[id]).name)}</button>`).join('')}</div>
      <div class="acts">
        ${units.length ? this.orderBtns(units) : ''}
        <button class="act sq ${this.planner.active ? 'on' : ''}" data-act="planmode">${icon('plan')}<span><b>${this.planner.active ? 'Planning' : 'Plan'}</b></span></button>
      </div>`;
  }

  // ---------------------------------------------------------------- side panels
  renderSide() {
    const side = this.el.side;
    this.root.querySelectorAll('.rail [data-panel]').forEach((b) => b.classList.toggle('open', b.dataset.panel === this.panel));
    this.root.firstElementChild.classList.toggle('side-open', !!this.panel);
    if (!this.panel) { side.hidden = true; return; }
    side.hidden = false;
    const close = `<button class="ibtn x" data-act="closeside" aria-label="Close">${icon('close')}</button>`;
    if (this.panel === 'nation') side.innerHTML = this.nationPanel(close);
    if (this.panel === 'plan') side.innerHTML = this.planPanel(close);
    if (this.panel === 'hotspots') side.innerHTML = this.hotPanel(close);
  }

  nationPanel(close) {
    const p = this.m.local;
    const short = [...p.shortages];
    const ups = Object.entries(p.upgrades).filter(([, v]) => v > 0);
    return `<div class="side-head"><img class="flag" alt="" src="${p.flag.url}"><div><b>${esc(p.nation.name)}</b><small>${this.m.mode === 'real' ? 'Real Mode' : 'Equal Mode'} · Population ${Math.round(p.population)}M</small></div>${close}</div>
      <div class="kpis">
        <div><small>Stability</small><b class="${p.stability < 35 ? 'bad' : ''}">${Math.round(p.stability)}%</b></div>
        <div><small>Military</small><b>${fmt(p.military || 0)}</b></div>
        <div><small>Electricity</small><b class="${p.power.ratio < 1 ? 'bad' : ''}">${Math.round(p.power.ratio * 100)}%</b></div>
      </div>
      <p class="stats">${icon('pop')} Population ${Math.round(p.population)} · homes for ${Math.max(15, Math.round(p.housing || 0))} (max ${MAX_POPULATION}). Build houses and residential complexes to grow.</p>
      ${p.frustration > 1 ? `<p class="alert">Homes were destroyed: the people are frustrated (${Math.round(p.frustration)}%). Morale is down and new units take longer.</p>` : ''}
      ${this.m.isHacked(p.index) ? '<p class="alert">Cyber attack: power plants are down and air defence is blind.</p>' : ''}
      ${short.length ? `<p class="alert">Shortage: ${short.map((k) => esc(STOCKS.find((s) => s.id === k)?.name || k)).join(', ')}. Morale and output are falling.</p>` : ''}
      <div class="indices">${INDICES.map((ix) => {
        const v = p.indices[ix.id], t = p.indexTarget[ix.id] ?? v;
        return `<div class="ix"><div class="ix-top"><b>${esc(ix.name)}</b><span>${Math.round(v)}</span></div>
          <div class="ixbar"><i style="width:${v.toFixed(0)}%"></i><em style="left:${t.toFixed(0)}%"></em></div><small>${esc(ix.effect)}</small></div>`;
      }).join('')}</div>
      ${ups.length ? `<h4 class="sub">Research</h4><p class="stats">${ups.map(([k, v]) => `${esc(RESEARCH[k].name)} ${v}/${RESEARCH[k].max}`).join(' · ')}</p>` : ''}
      <p class="note">Hospitals, universities, stadiums and transit hubs raise these, but cost upkeep every second. Shortages of water, food, oil or money drag them down. War losses hurt morale.</p>
      <h4 class="sub">World market <small>lots of ${TRADE_LOT}</small></h4>
      <div class="trade">${Object.entries(MARKET).map(([k, pr]) => `<div>
        <span>${icon(k)}<b>${esc(STOCKS.find((x) => x.id === k).name)}</b><small>${fmt(p.stocks[k])}</small></span>
        <button class="chip" data-act="trade" data-k="${k}" data-lots="1" ${p.stocks[k] < TRADE_LOT ? 'disabled' : ''}>Sell +$${pr.sell * TRADE_LOT}</button>
        <button class="chip" data-act="trade" data-k="${k}" data-lots="-1" ${p.stocks.treasury < pr.buy * TRADE_LOT ? 'disabled' : ''}>Buy −$${pr.buy * TRADE_LOT}</button>
      </div>`).join('')}</div>
      <h4 class="sub">Effects now</h4>
      <p class="stats">Build speed ×${p.mods.build.toFixed(2)} · Unit speed ×${p.mods.speed.toFixed(2)} · Accuracy ${(p.mods.accuracy * 100).toFixed(0)}%</p>`;
  }

  planPanel(close) {
    const pl = this.planner;
    const steps = pl.steps;
    return `<div class="side-head">${icon('plan')}<div><b>Battle plan</b><small>Command &amp; Watch</small></div>${close}</div>
      <label class="switch"><input type="checkbox" id="planToggle" data-act="planmode" ${pl.active ? 'checked' : ''}><span>Plan mode ${pl.active ? 'on' : 'off'}</span></label>
      <p class="note">With plan mode on, select units and give orders: each becomes a step. Use <b>Attack</b> to send ground units in fighting. Give steps a delay to stage the operation, then press Command.</p>
      ${steps.length ? `<ol class="steps">${steps.map((s, i) => `<li>
          <span class="num ${s.type}">${i + 1}</span>
          <div><b>${esc(s.label)}</b><small>${esc(s.units || '')}</small></div>
          <button class="chip" data-act="delay" data-id="${s.id}">${icon('timer')} +${s.delay}s</button>
          <button class="ibtn" data-act="rmstep" data-id="${s.id}" aria-label="Remove step">${icon('close')}</button>
        </li>`).join('')}</ol>` : '<p class="empty">No steps yet.</p>'}
      ${pl.pendingCount() ? `<p class="note">${pl.pendingCount()} delayed step${pl.pendingCount() > 1 ? 's' : ''} still to launch.</p>` : ''}
      <div class="row">
        <button class="btn ghost" data-act="clearplan" ${steps.length ? '' : 'disabled'}>Clear</button>
        <button class="btn primary big" data-act="command" ${steps.length ? '' : 'disabled'}>Command</button>
      </div>`;
  }

  hotPanel(close) {
    const hs = this.m.getHotspots();
    const where = (h) => {
      const o = this.m.world.ownerAt(h.x, h.z);
      if (o < 0) return 'At sea';
      return o === this.m.local.index ? 'In our territory' : `Over ${this.m.players[o].nation.name}`;
    };
    return `<div class="side-head">${icon('hotspot')}<div><b>Hotspots</b><small>Where the fighting is</small></div>${close}</div>
      ${hs.length ? `<ul class="hots">${hs.map((h) => `<li>
        <div><b>${esc(where(h))}</b><div class="heat"><i style="width:${Math.min(100, h.heat / 4).toFixed(0)}%"></i></div>
        <small>${[...h.parties].map((i) => esc(this.m.players[i]?.nation.name || '')).join(' vs ')}</small></div>
        <button class="chip" data-act="hotview" data-x="${h.x.toFixed(1)}" data-z="${h.z.toFixed(1)}">${icon('eye')} Watch</button>
        <button class="chip" data-act="hotsend" data-x="${h.x.toFixed(1)}" data-z="${h.z.toFixed(1)}">${icon('army')} Reinforce</button>
      </li>`).join('')}</ul><p class="note">Reinforce sends your current selection in attack mode.</p>` : '<p class="empty">All quiet. Hotspots appear when fighting breaks out.</p>'}`;
  }

  renderInflight() {
    const L = this.m.local;
    const list = this.m.projectiles.filter((p) => p.alive && ['ballistic', 'cruise', 'mirv'].includes(p.kind) && (p.owner === L.index || this.m.trackOf(p) >= 1));
    if (!list.length) { this.el.inflight.innerHTML = ''; return; }
    this.el.inflight.innerHTML = list.slice(0, 5).map((p) => {
      const eta = p.kind === 'cruise' ? Math.hypot(p.to.x - p.pos.x, p.to.z - p.pos.z) / p.speed : (1 - p.t) * p.T;
      const mine = p.owner === L.index;
      const rough = !mine && this.m.trackOf(p) < 2;
      return `<button class="flight ${mine ? 'own' : 'foe'}" data-act="followp" data-id="${p.id}">${icon('camera')}<span><b>${esc(p.name)}</b><small>${mine ? 'Ours' : rough ? 'Incoming · rough radar track' : 'Incoming'} · impact ${Math.max(0, eta).toFixed(0)}s</small></span></button>`;
    }).join('');
  }

  renderMode() {
    const md = this.ctrl.mode;
    const bar = this.el.modebar;
    if (!md) { bar.hidden = true; this.renderSel(true); return; }
    bar.hidden = false;
    const salvo = md.type === 'ability' && md.ab.salvo > 1 && !this.planner.active;
    const minesCost = (md.mines || 0) * (MINES.cost.treasury || 0);
    const text = md.type === 'place' ? `Place ${esc(BUILDINGS[md.defId].name)}${BUILDINGS[md.defId].sea ? ' on a gas field you found' : ''}`
      : md.type === 'order' ? { move: 'Tap destination', attack: 'Tap target or area', patrol: 'Tap patrol point' }[md.order]
        : md.type === 'full' ? 'Full attack: tap the target'
          : md.type === 'course' ? (md.stage === 'start' ? 'Mine course: tap the start point on the sea' : md.stage === 'end' ? 'Mine course: tap the end point'
            : md.sel >= 0 ? 'Tap the new spot for this point' : `Drag points · Mines <b>${md.mines || 0}</b> · $${kfmt(minesCost)}`)
            : salvo ? `${esc(AB_SHORT[md.ab.id] || md.ab.name)}: ${md.pts.length ? `${md.pts.length} target${md.pts.length > 1 ? 's' : ''}` : 'tap targets'}`
              : `${esc(md.ab.name)}: tap target`;
    const ico = md.type === 'place' ? 'build' : md.type === 'order' ? (md.order === 'move' ? 'move' : md.order === 'patrol' ? 'patrol' : 'target') : md.type === 'full' ? 'full' : AB_ICON[md.ab?.id] || 'target';
    bar.className = `modebar ${md.type === 'order' ? md.order : md.type}`;
    // salvo weapons: pick how many to fire (not necessarily all), tap targets, then Fire
    let extra = '';
    if (salvo) {
      extra = `<span class="mstep"><button class="btn sm" data-act="salvo" data-v="-1" aria-label="Fewer" ${md.count <= 1 ? 'disabled' : ''}>−</button><b title="Missiles to fire">${md.count}</b><button class="btn sm" data-act="salvo" data-v="1" aria-label="More" ${md.count >= md.ab.salvo ? 'disabled' : ''}>+</button></span>`
        + `<button class="btn primary sm" data-act="firesalvo" ${md.pts.length ? '' : 'disabled'}>Fire ${md.count}</button>`;
    }
    if (md.type === 'course') {
      extra = `<button class="btn sm" data-act="course-undo" ${md.pts.length ? '' : 'disabled'}>Start over</button><button class="btn primary sm" data-act="course-lay" ${md.stage === 'edit' ? '' : 'disabled'}>Apply</button>`;
    }
    bar.innerHTML = `<span class="mi">${icon(ico)}</span><span class="mt">${text}</span>${extra}<button class="mx" data-act="cancelmode" aria-label="Cancel">${icon('close')}</button>`;
    this.renderSel(true);
  }

  // Choose the weapon when the selected units can attack in more than one way.
  renderPicker(d) {
    const el = this.el.picker;
    if (!d) { el.hidden = true; el.innerHTML = ''; return; }
    el.hidden = false;
    const total = this.ctrl.ownUnits().length;
    el.innerHTML = `<span class="pt">${icon('target')}<b>Attack with</b></span>${d.options.map((o) => `<button class="tile ${o.id === 'nuclear' ? 'danger' : ''}" data-act="pickw" data-w="${o.id}" title="${esc(o.name)}${total > 1 ? ` (${o.n} of ${total} units)` : ''}">${icon(AB_ICON[o.id] || 'missile')}<b>${esc(AB_SHORT[o.id] || o.name)}${o.salvo ? `<i>×${o.salvo}</i>` : ''}</b>${total > 1 ? `<small class="price">${o.n}/${total}</small>` : ''}</button>`).join('')}
      <button class="tile ghost" data-act="pickw" data-w="auto" title="Each unit uses its best weapon">${icon('all')}<b>Auto</b></button>
      <button class="mx" data-act="pickw" data-w="cancel" aria-label="Cancel">${icon('close')}</button>`;
  }

  // University hack: a question about a rival, three answers, 30 seconds.
  renderHack() {
    const h = this.m.local.hack;
    const box = this.el.hackbox;
    if (!h || h.q === this.hackDone) { if (!box.hidden) { box.hidden = true; box.innerHTML = ''; } this.hackShown = null; return; }
    const left = Math.max(0, Math.ceil(h.until - this.m.time));
    if (this.hackShown !== h.q) {
      this.hackShown = h.q;
      this.sound?.ui('alert');
      box.innerHTML = `<div class="hk-head">${icon('hack')}<b>Hack</b><span class="hk-t" id="hkT"></span></div><p>${esc(h.q)}</p>
        <div class="hk-opts">${h.options.map((v) => `<button class="btn" data-act="hackans" data-v="${v}">${v}</button>`).join('')}</div>
        <small>Right: their power plants go dark and their air defence is blind for 1 minute.</small>`;
      box.hidden = false;
    }
    const t = box.querySelector('#hkT');
    if (t) t.textContent = `${left}s`;
  }

  renderFollow(f) {
    const bar = this.el.followbar;
    this.el.camfab.hidden = !!f || !this.ctrl.selected().length;
    if (!f) { bar.hidden = true; return; }
    bar.hidden = false;
    bar.innerHTML = `${icon('camera')}<span><b>${esc(f.label)}</b><small> · drag to orbit 360°, pinch or scroll to zoom</small></span><button class="btn ghost" data-act="exitcam">Exit</button>`;
  }

  // ---------------------------------------------------------------- minimap
  drawMinimap() {
    const cv = this.el.mm, ctx = cv.getContext('2d');
    const W = cv.width, k = W / WORLD_SIZE;
    const m = this.m, L = m.local;
    ctx.drawImage(this.mmBase, 0, 0, W, W);
    const fog = m.fog, d = this.fogImg.data;
    for (let i = 0; i < GRID * GRID; i++) {
      d[i * 4] = 8; d[i * 4 + 1] = 12; d[i * 4 + 2] = 18;
      d[i * 4 + 3] = fog.revealAll || fog.visible[i] ? 0 : fog.explored[i] ? 110 : 235;
    }
    this.fogCanvas.getContext('2d').putImageData(this.fogImg, 0, 0);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this.fogCanvas, 0, 0, W, W);
    const X = (x) => (x + HALF) * k, Z = (z) => (z + HALF) * k;
    for (const [id, kb] of L.known) {
      ctx.fillStyle = m.get(id) ? '#ff5a4a' : '#7a3a35';
      ctx.fillRect(X(kb.x) - 3, Z(kb.z) - 3, 6, 6);
    }
    for (const e of m.entities.values()) {
      if (e.carrier) continue;
      const own = e.owner === L.index;
      if (!own && !(fog.revealAll || L.detected.has(e.id))) continue;
      ctx.fillStyle = own ? m.players[e.owner].color : '#ff3b30';
      if (e.kind === 'building' && m.isHacked(e.owner) && hackable(e) && (performance.now() / 250) % 2 < 1) ctx.fillStyle = '#c64dff';
      if (e.kind === 'building') ctx.fillRect(X(e.x) - 3, Z(e.z) - 3, 6, 6);
      else { ctx.beginPath(); ctx.arc(X(e.x), Z(e.z), e.domain === 'air' ? 1.6 : 2.2, 0, 7); ctx.fill(); }
    }
    // missiles: a precise track shows position and impact point; a rough
    // single-radar track only a fuzzy area
    for (const pr of m.projectiles) {
      if (!['ballistic', 'cruise', 'mirv', 'warhead'].includes(pr.kind)) continue;
      const mine = pr.owner === L.index;
      const q = fog.revealAll ? 2 : m.trackOf(pr);
      const eyes = fog.isVisible(pr.pos.x, pr.pos.z);
      if (q === 0 && !eyes) continue;
      const col = mine ? '#ffd43b' : '#ff6b6b';
      if (q >= 2 || eyes) {
        ctx.strokeStyle = col;
        if (pr.kind !== 'warhead') {
          ctx.setLineDash([3, 3]);
          ctx.beginPath(); ctx.moveTo(X(pr.pos.x), Z(pr.pos.z)); ctx.lineTo(X(pr.to.x), Z(pr.to.z)); ctx.stroke();
          ctx.setLineDash([]);
        }
        ctx.fillStyle = col;
        ctx.beginPath(); ctx.arc(X(pr.pos.x), Z(pr.pos.z), 2.5, 0, 7); ctx.fill();
      } else {
        const cx = X(pr.pos.x + pr.jx), cz = Z(pr.pos.z + pr.jz);
        const g = ctx.createRadialGradient(cx, cz, 0, cx, cz, 9);
        g.addColorStop(0, 'rgba(255,107,107,0.75)'); g.addColorStop(1, 'rgba(255,107,107,0)');
        ctx.fillStyle = g;
        ctx.beginPath(); ctx.arc(cx, cz, 9, 0, 7); ctx.fill();
      }
    }
    const pulse = 4 + (performance.now() / 120) % 6;
    ctx.strokeStyle = 'rgba(255,170,60,0.9)';
    for (const h of m.getHotspots()) { ctx.beginPath(); ctx.arc(X(h.x), Z(h.z), pulse, 0, 7); ctx.stroke(); }
    // selected radar coverage
    for (const e of this.ctrl.selected()) {
      if (!e.radar) continue;
      ctx.strokeStyle = 'rgba(59,201,219,0.8)';
      ctx.beginPath(); ctx.arc(X(e.x), Z(e.z), e.radar * k, 0, 7); ctx.stroke();
    }
    const ray = new THREE.Raycaster();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const pts = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => {
      ray.setFromCamera(new THREE.Vector2(x, y), this.camera);
      const out = new THREE.Vector3();
      return ray.ray.intersectPlane(plane, out) ? out : null;
    });
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 1.2;
    if (pts.every(Boolean)) {
      ctx.beginPath();
      pts.forEach((p, i) => (i ? ctx.lineTo(X(p.x), Z(p.z)) : ctx.moveTo(X(p.x), Z(p.z))));
      ctx.closePath(); ctx.stroke();
    } else {
      const t = this.rig.controls.target;
      ctx.strokeRect(X(t.x) - 10, Z(t.z) - 8, 20, 16);
    }
  }

  // ---------------------------------------------------------------- toasts & modals
  toast({ text, kind = 'info', entity = null }) {
    const el = document.createElement('button');
    el.className = `toast ${kind}`;
    el.textContent = text;
    if (entity) el.addEventListener('click', () => this.rig.jumpTo(entity.x, entity.z));
    this.el.toasts.prepend(el);
    while (this.el.toasts.children.length > 3) this.el.toasts.lastChild.remove();
    setTimeout(() => el.classList.add('out'), 3800);
    setTimeout(() => el.remove(), 4400);
    if (kind === 'alert' || kind === 'warn' || kind === 'good') this.sound?.ui(kind);
  }

  openModal(html) {
    this.el.modal.innerHTML = `<div class="card">${html}</div>`;
    this.el.modal.hidden = false;
  }

  closeModal() { this.el.modal.hidden = true; this.el.modal.innerHTML = ''; }

  pauseModal() {
    const mp = this.m.multiplayer;
    if (!mp) this.m.paused = true;
    const s = this.sound;
    this.openModal(`<h2>${mp ? 'Menu' : 'Paused'}</h2>
      <p class="note">${esc(this.m.local.nation.name)} · ${this.m.mode === 'real' ? 'Real Mode' : 'Equal Mode'} · ${mp ? 'Rivals: the battle keeps going' : this.m.tutorial ? 'Tutorial' : 'Solo'}</p>
      <div class="col">
        <button class="btn primary" data-act="resume">${icon('play')} ${mp ? 'Back to battle' : 'Resume'}</button>
        ${s ? `<div class="row tight"><button class="btn" data-act="sound">${icon(s.muted ? 'mute' : 'sound')} Sound ${s.muted ? 'off' : 'on'}</button><button class="btn" data-act="music">${icon(s.musicOn ? 'sound' : 'mute')} Music ${s.musicOn ? 'on' : 'off'}</button></div>` : ''}
        ${this.picture ? gfxPicker('act') : ''}
        ${!mp && this.saves && !this.m.over && this.m.local.alive ? `<button class="btn" data-act="save">${icon('save')} Save game</button>` : ''}
        <button class="btn" data-act="manual">${icon('book')} Field manual</button>
        ${this.m.local.alive ? `<button class="btn" data-act="surrender">${icon('flag')} Surrender</button>` : ''}
        <button class="btn ghost" data-act="quit">${mp && this.m.role === 'host' ? 'Leave (ends the match for everyone)' : mp ? 'Leave match' : 'Quit to menu'}</button>
      </div>`);
  }

  // The phone's back button (or the browser's): one step back, like an app.
  back() {
    const modal = this.el.modal;
    if (!modal.hidden) {
      const card = modal.querySelector('.card');
      // a choice that must be made, or the end of the battle: stay
      if (card?.querySelector('[data-act="fighton"]')) return;
      if (card?.querySelector('[data-act="rematch"], [data-act="quit"].primary') && this.m.over) { this.exitModal(); return; }
      this.closeModal();
      if (!this.m.multiplayer && !this.m.over) this.m.paused = false;
      return;
    }
    if (this.tipEl) { this.hideTip(); return; }
    if (!this.el.picker.hidden) { this.ctrl.pendingAttack = null; this.renderPicker(null); return; }
    if (this.ctrl.mode) { this.ctrl.cancelMode(); return; }
    if (this.rig.follow) { this.rig.stopFollow(); return; }
    if (this.panel) { this.togglePanel(null); return; }
    if (this.ctrl.selection.size) { this.ctrl.clearSelection(); return; }
    this.exitModal();
  }

  // Leaving the battle: back to the main menu, or out of the game.
  exitModal() {
    const mp = this.m.multiplayer;
    if (!mp) this.m.paused = true;
    const solo = !mp && this.onSave;
    this.openModal(`<h2>Exit the battle?</h2>
      <p>${mp ? (this.m.role === 'host' ? 'You are hosting: leaving ends the battle for everyone.' : 'You will leave this Rivals battle.') : solo ? 'Your battle is saved: CONTINUE on the start menu picks it up again.' : 'The tutorial ends here.'}</p>
      <div class="col">
        <button class="btn primary" data-act="exit-no">${icon('play')} Keep playing</button>
        <button class="btn" data-act="exit-menu">${icon('home')} Main menu</button>
        <button class="btn ghost" data-act="exit-yes">${icon('exit')} Exit the game</button>
      </div>`);
  }

  // Save to one of the 3 slots (online for signed-in players: load it on any device).
  async saveModal() {
    if (!this.saves) return;
    if (!this.m.multiplayer) this.m.paused = true;
    this.openModal(`<h2>${icon('save')} Save game</h2><p class="note">Loading your save slots…</p>`);
    let slots;
    try { slots = await this.saves.list(); } catch (err) {
      this.openModal(`<h2>${icon('save')} Save game</h2><p class="msg">${esc(err.message || 'Could not reach your saved games.')}</p>
        <div class="row"><button class="btn" data-act="pause">Back</button><button class="btn primary" data-act="save">Try again</button></div>`);
      return;
    }
    if (this.el.modal.hidden) return;
    this.openModal(`<h2>${icon('save')} Save game</h2>
      <p class="note">Pick a slot. Signed-in players can load it on any device from LOAD GAME.</p>
      <ul class="slots">${slots.map((o) => {
        const m = o.summary || {};
        return `<li class="slot ${o.empty ? 'empty' : ''}"><span class="num">${o.slot}</span>
          <div><b>SLOT ${o.slot}${o.empty ? '' : `: ${esc(m.you || '')} vs ${esc(m.foe || '')}`}</b><small>${o.empty ? 'Empty' : `${m.minutes ?? 0} min in · saved ${agoText(o.savedAt)}`}</small></div>
          <button class="btn ${o.empty ? 'primary' : ''}" data-act="save-slot" data-v="${o.slot}" data-full="${o.empty ? '0' : '1'}">${icon('save')} ${o.empty ? 'Save' : 'Replace'}</button></li>`;
      }).join('')}</ul>
      <p class="msg" id="saveMsg" role="status"></p>
      <div class="row"><button class="btn ghost" data-act="pause">Back</button></div>`);
  }

  async saveToSlot(slot, full) {
    const msg = this.el.modal.querySelector('#saveMsg');
    if (full && this.confirmSlot !== slot) {
      this.confirmSlot = slot;
      if (msg) { msg.className = 'msg'; msg.textContent = `Slot ${slot} has a saved battle. Tap Replace again to overwrite it.`; }
      return;
    }
    this.confirmSlot = null;
    this.el.modal.querySelectorAll('[data-act="save-slot"]').forEach((b) => { b.disabled = true; });
    if (msg) { msg.className = 'msg'; msg.textContent = 'Saving…'; }
    try {
      await this.saves.save(slot);
      this.closeModal();
      if (!this.m.multiplayer) this.m.paused = false;
      this.toast({ text: `Battle saved to slot ${slot}`, kind: 'good' });
    } catch (err) {
      if (!msg?.isConnected) return;
      msg.textContent = err.message || 'Could not save the battle.';
      this.el.modal.querySelectorAll('[data-act="save-slot"]').forEach((b) => { b.disabled = false; });
    }
  }

  confirmDemolish(b) {
    if (!this.m.multiplayer) this.m.paused = true;
    const back = formatCost(Object.fromEntries(Object.entries(b.paid || b.def.cost).map(([k, v]) => [k, Math.round(v * 0.7)])));
    this.openModal(`<h2>Demolish ${esc(b.def.name)}?</h2>
      <p>The building comes down and its rubble stays. A builder can clear the rubble to recover 70% of its cost.</p>
      <p class="refund"><b>${esc(back)}</b></p>
      <div class="row">
        <button class="btn ghost" data-act="exit-no">Cancel</button>
        <button class="btn danger" data-act="demolish-yes" data-id="${b.id}">${icon('demolish')} Demolish</button>
      </div>`);
  }

  // The last capitol fell: surrender, or fight on to the last unit.
  lastCapitolModal() {
    if (!this.m.local.alive) return;
    this.sound?.ui('alert');
    this.openModal(`<div class="end lose">
      <img class="flag lg" alt="" src="${this.m.local.flag.url}">
      <h2>Our last capitol has fallen</h2>
      <p>Surrender now, or fight on to the last unit. A builder can raise a new capitol to restore the government; until then taxes fall sharply.</p>
      <div class="row">
        <button class="btn ghost" data-act="surrender-yes">${icon('flag')} Surrender</button>
        <button class="btn primary" data-act="fighton">${icon('army')} Fight on</button>
      </div></div>`);
  }

  confirmSurrender() {
    this.openModal(`<h2>Surrender?</h2>
      <p>Your government will capitulate${this.m.multiplayer ? ' and you can watch the rest of the battle' : ' and the match ends in defeat'}. This cannot be undone.</p>
      <div class="row">
        <button class="btn ghost" data-act="pause">Keep fighting</button>
        <button class="btn danger" data-act="surrender-yes">Surrender</button>
      </div>`);
  }

  endModal({ localWon, winner, reason }) {
    const p = this.m.local;
    const t = Math.floor(this.m.time);
    const title = localWon ? 'Victory' : winner ? 'Defeat' : 'Match over';
    const sub = localWon ? `${esc(p.nation.name)} is the last nation standing.`
      : reason === 'surrendered' && !p.alive ? 'You surrendered.' : winner ? `${esc(winner.nation.name)} is the last nation standing.` : 'No nation is left standing.';
    this.sound?.ui(localWon ? 'victory' : 'defeat');
    this.openModal(`<div class="end ${localWon ? 'win' : 'lose'}">
      <img class="flag lg" alt="" src="${(winner || p).flag.url}">
      <h2>${title}</h2><p>${sub}</p>
      <div class="kpis">
        <div><small>Time</small><b>${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}</b></div>
        <div><small>Units built</small><b>${p.stats.built}</b></div>
        <div><small>Kills</small><b>${p.stats.kills}</b></div>
        <div><small>Losses</small><b>${p.stats.lost}</b></div>
      </div>
      <div class="row">
        <button class="btn ghost" data-act="closemodal">View battlefield</button>
        ${this.m.multiplayer ? '' : '<button class="btn" data-act="rematch">Play again</button>'}
        <button class="btn primary" data-act="quit">Main menu</button>
      </div></div>`);
  }

  defeatModal({ reason }) {
    this.sound?.ui('defeat');
    this.openModal(`<div class="end lose">
      <img class="flag lg" alt="" src="${this.m.local.flag.url}">
      <h2>Defeat</h2><p>${reason === 'surrendered' ? 'You surrendered.' : 'Your capitols and your last units have fallen.'} The other nations fight on.</p>
      <div class="row">
        <button class="btn ghost" data-act="closemodal">Watch the battle</button>
        <button class="btn primary" data-act="quit">Main menu</button>
      </div></div>`);
  }

  lostModal(reason) {
    this.openModal(`<h2>Connection lost</h2>
      <p>${reason ? esc(reason) : this.m.role === 'client' ? "We can't reach the host. The battle may continue if the connection comes back." : 'The game server stopped answering.'}</p>
      <div class="row">
        <button class="btn ghost" data-act="closemodal">Keep waiting</button>
        <button class="btn primary" data-act="quit">Main menu</button>
      </div>`);
  }

  manualModal() {
    this.openModal(`<h2>Field manual</h2>
      <ol class="manual">
        <li><b>Tap a unit</b> to select it. Tap the ground to move, tap an enemy to attack. Double-tap, or <b>All</b>, selects every unit of that type.</li>
        <li><b>Attack</b> sends units fighting through an area: they engage anything on the way. Launchers and submarines fire their missiles; when units can attack in more than one way you pick the weapon. <b>Patrol</b> loops until you give another order.</li>
        <li><b>Full attack</b> (left rail) sends every unit and fires every launcher and missile base at one target. <b>Recall air</b> parks aircraft at the nearest airbase or carrier to save fuel.</li>
        <li><b>Builders build everything.</b> Pick a building and tap your territory. Extra sites join the builder's job list; tap a site's × to cancel it with a refund. Builders also repair damaged buildings on their own.</li>
        <li><b>Everything costs.</b> Units, buildings, every shot and launch drain your stockpiles. Resource pills turn amber when running low and red when critical.</li>
        <li><b>Universities and hospitals</b> research upgrades. Universities can also <b>Hack</b> a rival: answer correctly to cut their power and blind their air defence for a minute.</li>
        <li><b>Homes set the unit limit</b>: the capitol houses 150 units, each house 25 and each residential complex 100, up to 500. The top bar shows units and buildings against their limits (50 buildings per nation). Losing homes frustrates your people.</li>
        <li><b>Demolish</b> any building except a capitol. Its rubble stays until a builder clears it, recovering 70% of the cost. Build up to 3 <b>capitols</b>, well apart, so the government survives if one falls.</li>
        <li><b>Gas</b>: aircraft and ships find bubbling gas fields at sea. A supply ship builds a rig on a field, and up to 3 gas carriers ship each load to your shipyard for $5,000.</li>
        <li><b>Sea mines</b>: a corvette lays mines along a course you set (only you see it): tap a start point and an end point, drag the 5 points between them to bend the line, then Apply. It replaces mines that go off. Minesweepers find and clear enemy mines for $400 each.</li>
        <li><b>Salvos</b>: before firing, set how many missiles to launch with − and +, tap one or more targets, then press Fire.</li>
        <li><b>Nuclear missiles</b> need enriched uranium (uranium mine, then enrichment plant) and each launcher fires one every 30 minutes.</li>
        <li><b>The 360° button</b> in the corner follows your selected unit. Drag to orbit.</li>
        <li><b>Radar</b> tracks missiles: one radar gives a rough fix, two or more a precise one. SAM and ABM batteries need a track to shoot.</li>
        <li><b>Plan</b> queues a coordinated operation, then launch it with <b>Command</b>. Destroy every enemy <b>capitol</b> and the nation must surrender or fight on to its last unit.</li>
      </ol>
      <div class="row"><button class="btn primary" data-act="manual-ok">Got it</button></div>`);
  }

  maybeManual() {
    let seen = false;
    try { seen = localStorage.getItem('12n-tutorial') === '1'; } catch { /* storage unavailable */ }
    if (seen || this.m.multiplayer) return;
    this.m.paused = true;
    this.manualModal();
  }

  // Coach card for the in-game tutorial.
  coach(html, folded = false) {
    const c = this.el.coach;
    if (!html) { c.hidden = true; c.innerHTML = ''; return; }
    c.hidden = false;
    c.classList.toggle('folded', !!folded);
    c.innerHTML = html;
  }
}

function agoText(at) {
  const ago = Math.round((Date.now() - at) / 60000);
  return ago < 1 ? 'just now' : ago < 60 ? `${ago} min ago` : ago < 1440 ? `${Math.round(ago / 60)} h ago` : `${Math.round(ago / 1440)} days ago`;
}

function summarizeIds(m, ids) {
  const c = {};
  for (const id of ids) { const u = m.get(id); if (u) c[u.def.name] = (c[u.def.name] || 0) + 1; }
  return Object.entries(c).map(([n, k]) => (k > 1 ? `${k}× ${n}` : n)).join(', ');
}

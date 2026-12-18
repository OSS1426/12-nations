// In-match interface: resources, selection and orders, build and production
// menus, the Target Map, battle planner, hotspots, missiles in flight, the
// 360-degree camera icons and match menus.

import * as THREE from 'three';
import { icon, esc, fmt } from './icons.js';
import { STOCKS, INDICES, MARKET, TRADE_LOT, formatCost } from '../data/resources.js';
import { UNITS } from '../data/units.js';
import { BUILDINGS, BUILDABLE } from '../data/buildings.js';
import { WORLD_SIZE, GRID } from '../game/world.js';

const HALF = WORLD_SIZE / 2;
const BUILD_GROUPS = ['Economy', 'Military', 'Defence', 'Strategic', 'Society'];
const tmpV = new THREE.Vector3();

export class HUD {
  constructor({ root, overlay, match, ctrl, rig, planner, camera, onQuit, onRematch }) {
    Object.assign(this, { root, overlay, m: match, ctrl, rig, planner, camera, onQuit, onRematch });
    this.panel = null;
    this.camsOn = true;
    this.tags = new Map();
    this.t = 0;
    this.mmT = 0;
    this.selSig = '';
    this.build();
    this.bind();
    this.renderSel();
    this.updateResources();
    this.maybeTutorial();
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
        </div>
        <div class="clock" id="clock">0:00</div>
        <button class="ibtn" data-act="pause" aria-label="Menu">${icon('menu')}</button>
      </header>
      <nav class="rail">
        <button data-act="panel" data-panel="nation">${icon('nation')}<span>Nation</span></button>
        <button data-act="panel" data-panel="plan" id="planBtn">${icon('plan')}<span>Plan</span></button>
        <button data-act="panel" data-panel="hotspots">${icon('hotspot')}<span>Hotspots</span><i class="badge" id="hotBadge" hidden></i></button>
        <button data-act="army">${icon('army')}<span>Army</span></button>
        <button data-act="home">${icon('home')}<span>Capitol</span></button>
        <button data-act="cams" class="on" id="camsBtn">${icon('camera')}<span>Cams</span></button>
      </nav>
      <aside class="side" id="side" hidden></aside>
      <div class="inflight" id="inflight"></div>
      <div class="stack">
        <div class="banner" id="followbar" hidden></div>
        <div class="banner mode" id="modebar" hidden></div>
        <div class="banner plan" id="planbanner" hidden>${icon('plan')}<span>Planning: orders become steps. Press <b>Command</b> to launch them all.</span><button class="btn ghost" data-act="panel" data-panel="plan">Open plan</button></div>
        <div class="toasts" id="toasts" aria-live="polite"></div>
      </div>
      <section class="sel" id="sel" hidden></section>
      <div class="minimap" id="mmwrap"><canvas id="mm" width="200" height="200" aria-label="Target Map"></canvas><span>Target Map</span></div>
      <div class="modal" id="modal" hidden></div>
    </div>`;
    const $ = (id) => this.root.querySelector(`#${id}`);
    this.el = {
      res: $('res'), stab: $('stab'), clock: $('clock'), side: $('side'), inflight: $('inflight'), toasts: $('toasts'),
      followbar: $('followbar'), modebar: $('modebar'), planbanner: $('planbanner'), sel: $('sel'), mm: $('mm'),
      modal: $('modal'), hotBadge: $('hotBadge'), camsBtn: $('camsBtn'), planBtn: $('planBtn'),
    };
    this.mmBase = this.m.world.minimapImage(200);
    this.fogCanvas = document.createElement('canvas');
    this.fogCanvas.width = this.fogCanvas.height = GRID;
    this.fogImg = this.fogCanvas.getContext('2d').createImageData(GRID, GRID);
  }

  bind() {
    this._click = (e) => {
      const b = e.target.closest('[data-act]');
      if (!b || !this.root.contains(b)) return;
      this.act(b.dataset.act, b.dataset, b);
    };
    this.root.addEventListener('click', this._click);
    this._press = (e) => { this.pressing = e.type === 'pointerdown'; };
    this.root.addEventListener('pointerdown', this._press);
    window.addEventListener('pointerup', this._press);
    this._overlayClick = (e) => {
      const b = e.target.closest('[data-follow]');
      if (b) this.followKey(b.dataset.follow);
    };
    this.overlay.addEventListener('click', this._overlayClick);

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
    this.ctrl.addEventListener('selection', () => this.renderSel(true));
    this.ctrl.addEventListener('mode', () => this.renderMode());
    this.ctrl.addEventListener('toast', (e) => this.toast(e.detail));
    this.ctrl.addEventListener('launched', (e) => {
      const pr = e.detail;
      this.rig.startFollow(() => (pr.alive ? pr.pos.clone() : null), pr.name, 30);
    });
    this.planner.addEventListener('change', () => {
      this.el.planbanner.hidden = !this.planner.active;
      this.el.planBtn.classList.toggle('on', this.planner.active);
      if (this.panel === 'plan') this.renderSide();
    });
    this.planner.addEventListener('executed', (e) => this.toast({ text: `Operation launched: ${e.detail} step${e.detail > 1 ? 's' : ''}`, kind: 'good' }));
    this.rig.onFollowChange = (f) => this.renderFollow(f);
  }

  dispose() {
    this.root.removeEventListener('click', this._click);
    this.root.removeEventListener('pointerdown', this._press);
    window.removeEventListener('pointerup', this._press);
    this.overlay.removeEventListener('click', this._overlayClick);
    this.root.innerHTML = '';
    this.overlay.innerHTML = '';
    this.tags.clear();
  }

  // ---------------------------------------------------------------- actions
  act(a, d) {
    const m = this.m, ctrl = this.ctrl;
    const sel = ctrl.ownSelected();
    const one = sel[0];
    switch (a) {
      case 'panel': this.togglePanel(d.panel); break;
      case 'closeside': this.togglePanel(null); break;
      case 'army': ctrl.selectArmy(); if (!ctrl.selection.size) this.toast({ text: 'No combat units yet', kind: 'info' }); break;
      case 'home': { const c = m.get(m.local.capitolId); if (c) this.rig.jumpTo(c.x, c.z); break; }
      case 'cams': this.camsOn = !this.camsOn; this.el.camsBtn.classList.toggle('on', this.camsOn); break;
      case 'pause': this.pauseModal(); break;
      case 'deselect': ctrl.clearSelection(); break;
      case 'follow': { const e = m.get(+d.id); if (e) this.followKey(`e:${e.id}`); break; }
      case 'stop': m.stop(sel.map((e) => e.id)); this.toast({ text: 'Orders cancelled', kind: 'info' }); break;
      case 'place': if (one?.def.builder) ctrl.beginPlacement(d.def, one.id); break;
      case 'queue': { const r = m.queueUnit(+d.id, d.def); if (!r.ok) this.toast({ text: r.reason, kind: 'warn' }); this.renderSel(true); break; }
      case 'cancelq': m.cancelQueued(+d.id, +d.i); this.renderSel(true); break;
      case 'ability': ctrl.beginAbility(+d.id, d.ab); break;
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
        const units = sel.filter((u) => u.kind === 'unit');
        if (!units.length) { this.toast({ text: 'Select units to send as reinforcements', kind: 'warn' }); break; }
        m.orderMove(units.map((u) => u.id), +d.x, +d.z);
        this.toast({ text: `${units.length} unit${units.length > 1 ? 's' : ''} sent to reinforce`, kind: 'good' });
        break;
      }
      case 'followp': this.followKey(`p:${d.id}`); break;
      case 'trade': {
        const r = m.trade(m.local.index, d.k, +d.lots);
        if (!r.ok) this.toast({ text: r.reason, kind: 'warn' });
        this.updateResources();
        this.renderSide();
        break;
      }
      case 'resume': this.closeModal(); m.paused = false; break;
      case 'surrender': this.confirmSurrender(); break;
      case 'surrender-yes': this.closeModal(); m.surrender(m.local.index); break;
      case 'quit': this.closeModal(); this.onQuit?.(); break;
      case 'rematch': this.closeModal(); this.onRematch?.(); break;
      case 'closemodal': this.closeModal(); break;
      case 'tut-ok': this.closeModal(); try { localStorage.setItem('12n-tutorial', '1'); } catch { /* storage unavailable */ } m.paused = false; break;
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
        return x ? new THREE.Vector3(x.x, (x.landed ? Math.max(0, this.m.world.height(x.x, x.z)) + 2 : x.y) + 1.5, x.z) : null;
      }, e.def.name, dist);
    } else {
      const pr = this.m.projectiles.find((p) => p.id === id);
      if (pr) this.rig.startFollow(() => (pr.alive ? pr.pos.clone() : null), pr.name, pr.kind === 'ballistic' ? 30 : 16);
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
      const hs = this.m.getHotspots();
      this.el.hotBadge.hidden = !hs.length;
      this.el.hotBadge.textContent = hs.length;
    }
    this.mmT += dt;
    if (this.mmT > 0.2) { this.mmT = 0; this.drawMinimap(); }
  }

  updateResources() {
    const p = this.m.local;
    for (const pill of this.el.res.children) {
      const k = pill.dataset.k;
      const b = pill.querySelector('b'), s = pill.querySelector('small');
      if (k === 'power') {
        b.textContent = `${p.power.supply}/${p.power.demand}`;
        pill.classList.toggle('bad', p.power.ratio < 1);
        continue;
      }
      b.textContent = fmt(p.stocks[k]);
      const r = p.rates[k] || 0;
      s.textContent = `${r >= 0 ? '+' : '−'}${Math.abs(r) >= 10 ? Math.round(Math.abs(r)) : Math.abs(r).toFixed(1)}/s`;
      s.className = r < -0.05 ? 'neg' : 'pos';
      pill.classList.toggle('bad', p.shortages.has(k));
    }
    const stab = Math.round(p.stability);
    this.el.stab.textContent = `Stability ${stab}%`;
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
      el.innerHTML = `<button class="cam" data-follow="${key}" aria-label="360 degree camera">${icon('camera')}</button><div class="hp"><i></i></div>`;
      this.overlay.appendChild(el);
      t = { el, cam: el.firstChild, hp: el.lastChild, bar: el.lastChild.firstChild, seen: 0 };
      this.tags.set(key, t);
    }
    t.seen = this.frame;
    return t;
  }

  updateOverlay() {
    this.frame = (this.frame || 0) + 1;
    const m = this.m, L = m.local;
    const camDist = this.camera.position.distanceTo(this.rig.controls.target);
    const showCams = this.camsOn && camDist < 230;
    const following = this.rig.follow;
    let n = 0;
    for (const e of m.entities.values()) {
      if (!e.obj.visible || n > 160) continue;
      const selected = this.ctrl.selection.has(e.id);
      const own = e.owner === L.index;
      const damaged = e.hp < e.maxHp - 1;
      const building = e.kind === 'building';
      const wantCam = !building && (selected || (showCams && (own || camDist < 140)));
      const wantHp = selected || damaged || (building && !e.constructed);
      if (!wantCam && !wantHp) continue;
      const lift = building ? 9 : e.domain === 'sea' ? 7 : e.domain === 'air' ? 4 : 4.5;
      const s = this.project(e.x, (e.landed ? Math.max(0, m.world.height(e.x, e.z)) + 2 : e.y) + lift, e.z);
      if (!s) continue;
      n++;
      const t = this.tag(`e:${e.id}`, own ? 'own' : 'foe');
      t.el.style.transform = `translate3d(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px,0)`;
      t.cam.hidden = !wantCam || !!following;
      t.hp.hidden = !wantHp;
      if (wantHp) {
        const k = building && !e.constructed ? e.progress : e.hp / e.maxHp;
        t.bar.style.width = `${Math.max(0, k * 100).toFixed(0)}%`;
        t.hp.className = `hp ${building && !e.constructed ? 'build' : k < 0.35 ? 'low' : k < 0.65 ? 'mid' : ''}`;
      }
    }
    for (const pr of m.projectiles) {
      if (!pr.camera || !pr.obj.visible || pr.kind === 'rocket') continue;
      const s = this.project(pr.pos.x, pr.pos.y + 2.5, pr.pos.z);
      if (!s) continue;
      const t = this.tag(`p:${pr.id}`, pr.owner === L.index ? 'own proj' : 'foe proj');
      t.el.style.transform = `translate3d(${s.x.toFixed(1)}px,${s.y.toFixed(1)}px,0)`;
      t.cam.hidden = !!following && following.label === pr.name;
      t.hp.hidden = true;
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
    if (!sel.length) { box.hidden = true; this.selSig = ''; return; }
    box.hidden = false;
    const p = this.m.local;
    const one = sel.length === 1 ? sel[0] : null;
    const affordable = (cost) => this.m.canAfford(p, cost);
    let sig = sel.map((e) => e.id).join(',');
    if (one) {
      sig += `|${one.constructed}|${(one.queue || []).map((q) => q.defId).join('.')}|${one.ability?.cd > 0}|${one.nuke?.cd > 0}|${!!this.ctrl.mode}`;
      if (one.owner === p.index) {
        const items = one.def.builder ? BUILDABLE.map((id) => BUILDINGS[id].cost) : (one.def.produces || []).map((id) => this.m.unitCost(p.index, id));
        sig += `|${items.map((c) => (affordable(c) ? 1 : 0)).join('')}|${one.ability ? affordable(one.ability.cost) : ''}`;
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
      box.querySelector('.bar.fuel span').textContent = one.landed ? 'Refuelling' : `Fuel ${Math.round(one.fuel)}s`;
    }
    box.querySelectorAll('.qchip').forEach((c, i) => {
      const q = one.queue?.[i];
      if (q) c.querySelector('i').style.width = `${Math.min(100, (q.t / q.total) * 100)}%`;
    });
    box.querySelectorAll('[data-cd]').forEach((el) => {
      const ab = this.m.abilityFor(one, el.dataset.cd);
      el.textContent = ab && ab.cd > 0 ? `Ready in ${Math.ceil(ab.cd)}s` : 'Ready';
    });
  }

  head(e) {
    const owner = this.m.players[e.owner];
    return `<div class="sel-head">
      <img class="flag sm" alt="" src="${owner.flag.url}">
      <div><b>${esc(e.def.name)}</b><small>${esc(e.kind === 'building' ? e.def.cat : e.def.cat)}${e.owner !== this.m.local.index ? ` · ${esc(owner.nation.name)}` : ''}${e.tier && e.tier !== 2 && this.m.mode === 'real' ? ` · Tier ${e.tier}` : ''}</small></div>
      <button class="ibtn x" data-act="deselect" aria-label="Close">${icon('close')}</button>
    </div>
    <div class="bar hpb"><i></i><span></span></div>
    ${e.maxFuel ? '<div class="bar fuel"><i></i><span></span></div>' : ''}`;
  }

  costTag(cost, extra = '') {
    return `<small class="cost">${esc(formatCost(cost))}${extra}</small>`;
  }

  abilityBtn(e, ab, id) {
    const ok = this.m.canAfford(this.m.local, ab.cost);
    return `<button class="act ${id === 'nuclear' ? 'danger' : 'primary'} ${ok ? '' : 'poor'}" data-act="ability" data-id="${e.id}" data-ab="${id}">
      ${icon(id === 'nuclear' ? 'nuke' : id === 'deploy' || id === 'airdrop' ? 'deploy' : 'missile')}
      <span><b>${esc(ab.name)}</b>${this.costTag(ab.cost)}<small data-cd="${id}"></small></span></button>`;
  }

  single(e) {
    const own = e.owner === this.m.local.index;
    const d = e.def;
    let h = this.head(e);
    h += `<p class="role">${esc(d.role)}</p>`;
    if (!own) {
      if (e.weapon) h += `<p class="stats">Range ${e.weapon.range} · Damage ${Math.round(e.weapon.dmg * e.dmgMult)}</p>`;
      return h;
    }
    const stats = [];
    if (e.weapon) stats.push(`Range ${e.weapon.range}`, `Damage ${Math.round(e.weapon.dmg * e.dmgMult)}`);
    if (e.kind === 'unit') stats.push(`Speed ${e.speed}`);
    stats.push(`Vision ${e.vision}`);
    if (e.radar) stats.push(`Radar ${e.radar}`);
    if (d.power > 0) stats.push(`Supplies ${d.power} MW`);
    if (d.power < 0) stats.push(`Uses ${-d.power} MW`);
    if (d.upkeep) stats.push(`Upkeep ${formatCost(d.upkeep)}/s`);
    h += `<p class="stats">${stats.map(esc).join(' · ')}</p>`;
    const acts = [];
    if (e.kind === 'unit') {
      acts.push(`<button class="act" data-act="follow" data-id="${e.id}">${icon('camera')}<span><b>360° camera</b></span></button>`);
      acts.push(`<button class="act" data-act="stop">${icon('stop')}<span><b>Stop</b></span></button>`);
    } else {
      acts.push(`<button class="act" data-act="follow" data-id="${e.id}">${icon('camera')}<span><b>360° view</b></span></button>`);
    }
    if (e.ability && (e.kind === 'unit' || e.constructed)) acts.push(this.abilityBtn(e, e.ability, e.ability.id));
    if (e.nuke && e.constructed) acts.push(this.abilityBtn(e, e.nuke, 'nuclear'));
    h += `<div class="acts">${acts.join('')}</div>`;

    if (d.builder) {
      h += `<div class="grid-title">Build <small>Select a building, then tap the map inside your territory</small></div><div class="builds">`;
      for (const g of BUILD_GROUPS) {
        const ids = BUILDABLE.filter((id) => BUILDINGS[id].cat === g || (g === 'Defence' && BUILDINGS[id].cat === 'Defence'));
        if (!ids.length) continue;
        h += `<div class="bgroup"><h4>${g}</h4>${ids.map((id) => {
          const b = BUILDINGS[id];
          const ok = this.m.canAfford(this.m.local, b.cost);
          return `<button class="item ${ok ? '' : 'poor'}" data-act="place" data-def="${id}" title="${esc(b.role)}"><b>${esc(b.name)}</b>${this.costTag(b.cost)}</button>`;
        }).join('')}</div>`;
      }
      h += '</div>';
    }
    const produces = e.kind === 'building' ? d.produces : d.airbase ? ['fighter'] : null;
    if (produces && (e.kind === 'unit' || e.constructed)) {
      h += `<div class="grid-title">Produce <small>${e.kind === 'building' ? 'Tap the map to set a rally point' : 'Launches from the deck'}</small></div><div class="builds"><div class="bgroup">`;
      h += produces.map((id) => {
        const u = UNITS[id];
        const cost = this.m.unitCost(this.m.local.index, id);
        const ok = this.m.canAfford(this.m.local, cost);
        return `<button class="item ${ok ? '' : 'poor'}" data-act="queue" data-id="${e.id}" data-def="${id}" title="${esc(u.role)}"><b>${esc(u.name)}</b>${this.costTag(cost, ` · ${u.build}s`)}</button>`;
      }).join('');
      h += '</div></div>';
      if (e.queue?.length) {
        h += `<div class="queue">${e.queue.map((q, i) => `<button class="qchip" data-act="cancelq" data-id="${e.id}" data-i="${i}" title="Cancel (80% refund)"><i></i><span>${esc(UNITS[q.defId].name)}</span>${icon('close')}</button>`).join('')}</div>`;
      }
    }
    if (e.kind === 'building' && !e.constructed) h += '<p class="hint">Select a builder and tap this site to keep building it.</p>';
    return h;
  }

  multi(sel) {
    const own = sel.filter((e) => e.owner === this.m.local.index);
    const counts = {};
    for (const e of sel) counts[e.defId] = (counts[e.defId] || 0) + 1;
    const first = sel.find((e) => e.kind === 'unit') || sel[0];
    return `<div class="sel-head">
        <div><b>${sel.length} selected</b><small>Tap the ground to move, an enemy to attack</small></div>
        <button class="ibtn x" data-act="deselect" aria-label="Close">${icon('close')}</button>
      </div>
      <div class="chips">${Object.entries(counts).map(([id, n]) => `<button class="chip" data-act="seltype" data-def="${id}">${n}× ${esc((UNITS[id] || BUILDINGS[id]).name)}</button>`).join('')}</div>
      <div class="acts">
        <button class="act" data-act="follow" data-id="${first.id}">${icon('camera')}<span><b>360° camera</b></span></button>
        ${own.length ? `<button class="act" data-act="stop">${icon('stop')}<span><b>Stop all</b></span></button>` : ''}
        <button class="act ${this.planner.active ? 'on' : ''}" data-act="planmode">${icon('plan')}<span><b>${this.planner.active ? 'Planning on' : 'Plan mode'}</b></span></button>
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
    return `<div class="side-head"><img class="flag" alt="" src="${p.flag.url}"><div><b>${esc(p.nation.name)}</b><small>${this.m.mode === 'real' ? 'Real Mode' : 'Equal Mode'} · Population ${Math.round(p.population)}M</small></div>${close}</div>
      <div class="kpis">
        <div><small>Stability</small><b class="${p.stability < 35 ? 'bad' : ''}">${Math.round(p.stability)}%</b></div>
        <div><small>Military</small><b>${fmt(p.military || 0)}</b></div>
        <div><small>Electricity</small><b class="${p.power.ratio < 1 ? 'bad' : ''}">${Math.round(p.power.ratio * 100)}%</b></div>
      </div>
      ${short.length ? `<p class="alert">Shortage: ${short.map((k) => esc(STOCKS.find((s) => s.id === k)?.name || k)).join(', ')}. Morale and output are falling.</p>` : ''}
      <div class="indices">${INDICES.map((ix) => {
        const v = p.indices[ix.id], t = p.indexTarget[ix.id] ?? v;
        return `<div class="ix"><div class="ix-top"><b>${esc(ix.name)}</b><span>${Math.round(v)}</span></div>
          <div class="ixbar"><i style="width:${v.toFixed(0)}%"></i><em style="left:${t.toFixed(0)}%"></em></div><small>${esc(ix.effect)}</small></div>`;
      }).join('')}</div>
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
      <p class="note">With plan mode on, select units and tap targets: each order becomes a step. Give steps a delay to stage the operation, then press Command.</p>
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
      </li>`).join('')}</ul><p class="note">Reinforce sends your current selection.</p>` : '<p class="empty">All quiet. Hotspots appear when fighting breaks out.</p>'}`;
  }

  renderInflight() {
    const L = this.m.local;
    const list = this.m.projectiles.filter((p) => p.alive && (p.kind === 'ballistic' || p.kind === 'cruise') && (p.owner === L.index || p.seenBy.has(L.index)));
    if (!list.length) { this.el.inflight.innerHTML = ''; return; }
    this.el.inflight.innerHTML = list.slice(0, 5).map((p) => {
      const eta = p.kind === 'ballistic' ? (1 - p.t) * p.T : Math.hypot(p.to.x - p.pos.x, p.to.z - p.pos.z) / p.speed;
      const mine = p.owner === L.index;
      return `<button class="flight ${mine ? 'own' : 'foe'}" data-act="followp" data-id="${p.id}">${icon('camera')}<span><b>${esc(p.name)}</b><small>${mine ? 'Ours' : 'Incoming'} · impact ${Math.max(0, eta).toFixed(0)}s</small></span></button>`;
    }).join('');
  }

  renderMode() {
    const md = this.ctrl.mode;
    const bar = this.el.modebar;
    if (!md) { bar.hidden = true; this.renderSel(true); return; }
    bar.hidden = false;
    const text = md.type === 'place'
      ? `Tap inside your territory to place <b>${esc(BUILDINGS[md.defId].name)}</b>`
      : `Tap a target in range for <b>${esc(md.ab.name)}</b>, on the map or the Target Map`;
    bar.innerHTML = `${icon(md.type === 'place' ? 'build' : 'missile')}<span>${text}</span><button class="btn ghost" data-act="cancelmode">Cancel</button>`;
  }

  renderFollow(f) {
    const bar = this.el.followbar;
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
    // remembered enemy structures (the target map)
    for (const [id, kb] of L.known) {
      ctx.fillStyle = m.get(id) ? '#ff5a4a' : '#7a3a35';
      ctx.fillRect(X(kb.x) - 3, Z(kb.z) - 3, 6, 6);
    }
    for (const e of m.entities.values()) {
      const own = e.owner === L.index;
      if (!own && !(fog.revealAll || L.detected.has(e.id))) continue;
      ctx.fillStyle = own ? m.players[e.owner].color : '#ff3b30';
      if (e.kind === 'building') ctx.fillRect(X(e.x) - 3, Z(e.z) - 3, 6, 6);
      else { ctx.beginPath(); ctx.arc(X(e.x), Z(e.z), e.domain === 'air' ? 1.6 : 2.2, 0, 7); ctx.fill(); }
    }
    for (const pr of m.projectiles) {
      if (!(pr.kind === 'ballistic' || pr.kind === 'cruise') || !pr.obj.visible) continue;
      ctx.strokeStyle = pr.owner === L.index ? '#ffd43b' : '#ff6b6b';
      ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.moveTo(X(pr.pos.x), Z(pr.pos.z)); ctx.lineTo(X(pr.to.x), Z(pr.to.z)); ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath(); ctx.arc(X(pr.pos.x), Z(pr.pos.z), 2.5, 0, 7); ctx.fill();
    }
    const pulse = 4 + (performance.now() / 120) % 6;
    ctx.strokeStyle = 'rgba(255,170,60,0.9)';
    for (const h of m.getHotspots()) { ctx.beginPath(); ctx.arc(X(h.x), Z(h.z), pulse, 0, 7); ctx.stroke(); }
    // camera footprint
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
  }

  openModal(html) {
    this.el.modal.innerHTML = `<div class="card">${html}</div>`;
    this.el.modal.hidden = false;
  }

  closeModal() { this.el.modal.hidden = true; this.el.modal.innerHTML = ''; }

  pauseModal() {
    this.m.paused = true;
    this.openModal(`<h2>Paused</h2>
      <p class="note">${esc(this.m.local.nation.name)} · ${this.m.mode === 'real' ? 'Real Mode' : 'Equal Mode'} · Solo</p>
      <div class="col">
        <button class="btn primary" data-act="resume">${icon('play')} Resume</button>
        <button class="btn" data-act="surrender">${icon('flag')} Surrender</button>
        <button class="btn ghost" data-act="quit">Quit to menu</button>
      </div>`);
  }

  confirmSurrender() {
    this.openModal(`<h2>Surrender?</h2>
      <p>Your government will capitulate and the match ends in defeat. This cannot be undone.</p>
      <div class="row">
        <button class="btn ghost" data-act="pause">Keep fighting</button>
        <button class="btn danger" data-act="surrender-yes">Surrender</button>
      </div>`);
  }

  endModal({ localWon, winner, reason }) {
    const p = this.m.local;
    const t = Math.floor(this.m.time);
    const title = localWon ? 'Victory' : 'Defeat';
    const sub = localWon ? `${esc(p.nation.name)} is the last nation standing.`
      : reason === 'surrendered' && !p.alive ? 'You surrendered.' : `${esc(winner?.nation.name || 'The enemy')} has taken your capitol.`;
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
        <button class="btn" data-act="rematch">Play again</button>
        <button class="btn primary" data-act="quit">Main menu</button>
      </div></div>`);
  }

  maybeTutorial() {
    let seen = false;
    try { seen = localStorage.getItem('12n-tutorial') === '1'; } catch { /* storage unavailable */ }
    if (seen) return;
    this.m.paused = true;
    this.openModal(`<h2>Field manual</h2>
      <ol class="manual">
        <li><b>Tap a unit</b> to select it. Tap the ground to move, tap an enemy to attack. Double-tap selects all of that type.</li>
        <li><b>Your Builder builds everything.</b> Select it, pick a building, then tap inside your territory.</li>
        <li><b>Everything costs.</b> Units, buildings, every shot and launch drain your stockpiles. Keep water, food, oil and money flowing or morale collapses.</li>
        <li><b>Camera icons</b> snap to any unit or missile for a 360° view. Drag to orbit.</li>
        <li><b>Plan</b> lets you queue a coordinated operation, then launch it with <b>Command</b>.</li>
        <li><b>Scouts and drones</b> lift the fog over what they fly across. Radar lets SAM and ABM batteries see what's coming.</li>
        <li>Destroy the enemy <b>Capitol</b> to win.</li>
      </ol>
      <div class="row"><button class="btn primary" data-act="tut-ok">Start</button></div>`);
  }
}

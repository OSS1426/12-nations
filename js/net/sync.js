// Rivals synchronisation. The host runs the one true simulation and sends
// each player a snapshot several times a second; players send their orders
// to the host, which checks them and carries them out. Clients draw the
// host's world, smoothing positions between snapshots.

import * as THREE from 'three';
import { UNITS } from '../data/units.js';
import { BUILDINGS, RESEARCH, researchCost } from '../data/buildings.js';

// Commands a player may send, and which arguments must be their own units.
const COMMANDS = {
  orderMove: { ids: 0 }, orderAttackMove: { ids: 0 }, orderPatrol: { ids: 0 }, orderAttack: { ids: 0 }, stop: { ids: 0 },
  boardTransport: { ids: 0, own: [1] },
  orderBuild: { own: [0] }, orderRepair: { own: [0, 1] }, cancelBuilding: { own: [0] },
  queueUnit: { own: [0] }, cancelQueued: { own: [0] }, queueResearch: { own: [0] }, setRally: { own: [0] },
  useAbility: { own: [0] }, trade: { seat: 0 }, surrender: { seat: 0 },
  fullAttack: { seat: 0 }, recallAir: { seat: 0, ids: 1 }, deployAir: { seat: 0, ids: 1 }, hackAnswer: { seat: 0 },
  demolish: { own: [0] }, orderSalvage: { own: [0] }, fightOn: { seat: 0 },
  allyOffer: { seat: 0 }, allyAnswer: { seat: 0 }, allyWithdraw: { seat: 0 }, allyBreak: { seat: 0 },
  superWeapon: { seat: 0 }, superSteer: { seat: 0 },
};
const LAUNCHES = new Set(['ballistic', 'nuclear', 'mirv', 'slbm', 'cruise', 'torpedo', 'tomahawk', 'hpm', 'bm_salvo']);
const r1 = (v) => Math.round(v * 10) / 10;
const r2 = (v) => Math.round(v * 100) / 100;

// ================================================================== host
export class HostSync {
  constructor(match, link) {
    this.m = match;
    this.link = link;
    this.seats = match.players.filter((p) => !p.local && !p.ai).map((p) => p.index);
    this.timers = new Map(this.seats.map((s) => [s, 0]));
    this.fx = [];
    this.fxSeq = 0;
    this.fxSent = new Map(this.seats.map((s) => [s, 0]));
    this.frame = 0;
    this.away = new Set();
    this.sid = Math.random().toString(36).slice(2, 8); // this browser session: it changes when the host comes back
    this.noHold = false; // the host chose to go on without the players who dropped out
    match.addEventListener('dig', () => { const n = match.craters.length; for (const s of this.seats) this.link.send(s, 'digs', { from: n - 1, list: match.craters.slice(n - 1) }); });
    match.outbox = (seat, note) => this.link.send(seat, 'note', note);
    match.effects.record = (name, args) => {
      this.fx.push([++this.fxSeq, name, args.map((v) => (typeof v === 'number' ? r1(v) : v))]);
      if (this.fx.length > 500) this.fx.splice(0, this.fx.length - 500);
    };
    link.addEventListener('message', (e) => this._message(e.detail));
    link.addEventListener('hello', (e) => { this.timers.set(e.detail.from, 0); this.fxSent.set(e.detail.from, this.fxSeq); });
  }

  _message({ from, kind, data }) {
    if (kind === 'cmd') this.exec(from, data);
    // someone wrote in the chat: everyone looks at the server sooner (the text itself never passes here)
    else if (kind === 'nudge') { for (const s of this.seats) if (s !== from) this.link.send(s, 'nudge', 0, true); this.link.poke(); }
    // a player who joined late or missed something: every terrain change from number `data`
    else if (kind === 'digs?') { const i = Math.max(0, +data || 0); this.link.send(from, 'digs', { from: i, list: this.m.craters.slice(i) }); }
  }

  exec(seat, msg) {
    const m = this.m;
    if (!Array.isArray(msg)) return;
    const [name, args] = msg;
    const spec = COMMANDS[name];
    if (!spec || !Array.isArray(args) || !m.players[seat]) return;
    if (!m.players[seat].alive || m.over) return;
    if (spec.ids != null) args[spec.ids] = (Array.isArray(args[spec.ids]) ? args[spec.ids] : []).filter((id) => m.get(id)?.owner === seat).slice(0, 400);
    for (const i of spec.own || []) if (m.get(args[i])?.owner !== seat) return;
    if (spec.seat != null) args[spec.seat] = seat;
    let r;
    try { r = m[name](...args); } catch (err) { console.warn('Rivals command failed', name, err); return; }
    if (r && r.ok === false && r.reason) this.link.send(seat, 'note', { text: r.reason, kind: 'warn' });
  }

  // Shared part of every snapshot, built once per frame.
  _entities() {
    if (this._entFrame === this.frame) return this._ent;
    const out = [];
    for (const e of this.m.entities.values()) {
      const bits = (e.constructed ? 1 : 0) | (e.landed ? 2 : 0) | (e.dived ? 4 : 0) | (e.drop ? 8 : 0) | (e.moving ? 16 : 0)
        | (e.carrier ? 32 : 0) | (e.working ? 64 : 0) | (e.kamikaze ? 128 : 0) | (e.onDeck ? 256 : 0);
      out.push([e.id, e.defId, e.owner, r1(e.x), r1(e.z), r1(e.y), r2(e.heading), Math.round(e.hp), bits, e.targetId || 0, e.kind === 'building' && !e.constructed ? r2(e.progress) : 0]);
    }
    const pr = [];
    for (const p of this.m.projectiles) {
      if (!p.alive) continue;
      pr.push([p.id, p.kind, p.owner, r1(p.pos.x), r1(p.pos.y), r1(p.pos.z), r1(p.to.x), r1(p.to.y), r1(p.to.z), p.targetId || 0, p.targetProjId || 0,
        Math.round(p.t * 1000) / 1000, r2(p.T), r1(p.from.x), r1(p.from.y), r1(p.from.z), (p.nuclear ? 1 : 0) | (p.heavy ? 2 : 0) | (p.hbomb ? 4 : 0) | (p.atomic ? 8 : 0), r1(p.vy), p.sourceId || 0]);
    }
    this._ent = { e: out, pr };
    this._entFrame = this.frame;
    return this._ent;
  }

  _mine(seat) {
    const out = {};
    for (const e of this.m.entities.values()) {
      if (e.owner !== seat) continue;
      const d = {};
      if (e.queue?.length) d.q = e.queue.map((q) => [q.defId || `r:${q.research}`, r1(q.t), q.total]);
      if (e.abilities.length) d.a = e.abilities.map((a) => [a.id, r1(a.cd), a.locked ? 1 : 0]);
      if (e.maxFuel) { d.f = Math.round(e.fuel); d.fl = e.flares; }
      if (e.cargo) d.c = e.cargo;
      if (e.jobs?.length) d.j = e.jobs;
      const o = e.order;
      if (o) d.o = [o.type, o.x != null ? r1(o.x) : null, o.z != null ? r1(o.z) : null, o.targetId || o.buildingId || 0, o.ax != null ? r1(o.ax) : null, o.az != null ? r1(o.az) : null, o.lx != null ? r1(o.lx) : null, o.lz != null ? r1(o.lz) : null];
      if (e.rally) d.r = [r1(e.rally.x), r1(e.rally.z)];
      if (e.gas) d.g = r2(e.gas);
      if (e.load) d.lo = e.load;
      if (e.layQ?.length) d.lq = e.layQ.length;
      if (Object.keys(d).length) out[e.id] = d;
    }
    return out;
  }

  _player(p) {
    const round = (o, f) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, f(v)]));
    return {
      s: round(p.stocks, r1), r: round(p.rates, r2), pw: p.power, sh: [...p.shortages], st: r1(p.stability), po: r1(p.population),
      ix: round(p.indices, r1), it: round(p.indexTarget, r1), md: round(p.mods, (v) => Math.round(v * 1000) / 1000), up: p.upgrades,
      sa: p.stats, mi: p.military || 0, lo: p.low, al: p.alive, fa: p.fallen || null, kn: [...p.known.keys()],
      fr: r1(p.frustration), hc: p.housing, gf: [...p.gasFound], hl: p.headless ? 1 : 0, fo: p.fightOn ? 1 : 0, gs: r1(p.gas || 0), su: r1(p.superUsed || 0), rg: p.rigs || 0,
      // the open hack question, without its answer
      hk: p.hack ? { q: p.hack.q, o: p.hack.options, left: r1(p.hack.until - this.m.time) } : null,
    };
  }

  snapshot(seat) {
    const m = this.m;
    const { e, pr } = this._entities();
    const since = this.fxSent.get(seat) || 0;
    const fx = this.fx.filter((f) => f[0] > since).slice(-160).map((f) => [f[1], f[2]]);
    this.fxSent.set(seat, this.fxSeq);
    return {
      t: r2(m.time), mv: m.world.version, sid: this.sid, dn: m.craters.length, hd: m.held ? 1 : 0, e, pr, mine: this._mine(seat), me: this._player(m.players[seat]),
      al: m.players.map((p) => (p.alive ? 1 : 0)), fx,
      cp: m.players.map((p) => p.capitolId || 0),
      // sea mines this player may see: their own and the ones their minesweepers found
      mn: m.mines.filter((mn) => m.mineVisibleTo(mn, seat)).map((mn) => [mn.id, mn.owner, r1(mn.x), r1(mn.z)]),
      rb: m.rubble.map((rb) => [rb.id, rb.owner, r1(rb.x), r1(rb.z), rb.r, rb.defId]),
      hx: m.players.map((p) => Math.max(0, r1(p.hackedUntil - m.time))),
      // camouflage fields: [on, generator, x0, z0, x1, z1, ...] or 0
      cf: m.players.map((p) => (p.camo ? [p.camo.on ? 1 : 0, p.camo.gen ? 1 : 0, ...p.camo.poly.flatMap((q) => [r1(q.x), r1(q.z)])] : 0)),
      dp: m.dip.view(seat),
      ow: m.over ? m.winners.map((p) => p.index) : undefined,
      ov: m.over ? (m.winner ? m.winner.index : -1) : null,
      st: m.over ? m.players.map((p) => p.stats) : null,
    };
  }

  update(dt) {
    this.frame++;
    for (const seat of this.seats) {
      const t = (this.timers.get(seat) || 0) - dt;
      if (t > 0) { this.timers.set(seat, t); continue; }
      const direct = this.link.isDirect(seat);
      this.timers.set(seat, direct ? 0.2 : 0.7);
      this.link.send(seat, 'snap', this.snapshot(seat), true);
    }
    // tell the host when a player stops answering
    const now = performance.now();
    for (const seat of this.seats) {
      const heard = this.link.lastHeard.get(seat) || now;
      const p = this.m.players[seat];
      if (now - heard > (this.link.isDirect(seat) ? 15000 : 25000) && !this.away.has(seat) && p.alive) {
        this.away.add(seat);
        this.m.dispatchEvent(new CustomEvent('notify', { detail: { text: `${p.name} lost connection`, kind: 'warn' } }));
      } else if (now - heard < 10000 && this.away.has(seat)) {
        this.away.delete(seat);
        this.m.dispatchEvent(new CustomEvent('notify', { detail: { text: `${p.name} is back`, kind: 'good' } }));
      }
    }
    // everyone else dropped out: the battle waits for them
    const rivals = this.seats.filter((s) => this.m.players[s].alive);
    const alone = rivals.length > 0 && rivals.every((s) => this.away.has(s));
    if (!alone) this.noHold = false;
    if (alone && !this.noHold && !this.m.held && !this.m.over) this.m.held = 'away';
    else if (this.m.held === 'away' && (!alone || this.noHold)) this.m.held = null;
  }
}

// ================================================================== client
export class ClientSync {
  constructor(match, link) {
    this.m = match;
    this.link = link;
    match.net = this;
    this.gone = new Set();
    this.lastSnap = performance.now();
    this.started = performance.now();
    this.interval = 0.25;
    this.lostShown = false;
    this.first = true;
    this.sid = null;
    this.askAt = 0;
    // orders go to the host instead of the local simulation
    for (const name of Object.keys(COMMANDS)) {
      match[name] = (...args) => this.command(name, args);
    }
    match.addEventListener('projectile-end', (e) => this.gone.add(e.detail.id));
    link.addEventListener('message', (e) => this._message(e.detail));
  }

  _message({ kind, data }) {
    if (kind === 'snap') this.apply(data);
    else if (kind === 'nudge') this.link.poke();
    else if (kind === 'digs') this._digs(data);
    else if (kind === 'bye') {
      if (!this.m.over) this.m.dispatchEvent(new CustomEvent('net-lost', { detail: { kind: data?.saved ? 'saved' : 'ended' } }));
      this.lostShown = true;
    } else if (kind === 'note') {
      const entity = data.entityId ? this.m.get(data.entityId) : null;
      this.m.dispatchEvent(new CustomEvent('notify', { detail: { text: data.text, kind: data.kind, entity } }));
    }
  }

  // Terrain changes from the host, in order: craters and levelled building sites.
  _digs({ from, list }) {
    const m = this.m, have = m.craters.length;
    if (from > have) return; // one is missing: apply() asks for it
    const news = list.slice(have - from);
    if (news.length > 3) m.world.digAll(news); else for (const d of news) m.world.dig(d);
    m.craters.push(...news);
  }

  command(name, args) {
    if (name.startsWith('ally')) args = [this.m.local.index, ...args.slice(1)];
    const pre = this.precheck(name, args);
    if (pre && pre.ok === false) return pre;
    this.link.send(0, 'cmd', [name, args]);
    if (name === 'setRally') { const b = this.m.get(args[0]); if (b) b.rally = { x: args[1], z: args[2] }; }
    if (name === 'stop') for (const id of args[0]) { const e = this.m.get(id); if (e) e.order = null; }
    if (name === 'hackAnswer') this.m.local.hack = null;
    return { ok: true, ...pre };
  }

  // Quick local checks so mistakes show at once; the host has the last word.
  precheck(name, args) {
    const m = this.m, p = m.local;
    const afford = (cost) => (m.canAfford(p, cost) ? null : { ok: false, reason: `Not enough ${m.missing(p, cost)}` });
    switch (name) {
      case 'superWeapon': return m.supers.check(p.index, args[1], args[2]);
      case 'orderBuild': {
        const [bid, defId, x, z] = args;
        const c = m.canPlace(p.index, defId, x, z);
        if (!c.ok) return c;
        const b = m.get(bid);
        return afford(BUILDINGS[defId].cost) || { ok: true, queued: !!(b && m._busy(b)) };
      }
      case 'queueUnit': {
        const [id, defId] = args;
        const b = m.get(id);
        if (!b || !m.canProduce(b, defId)) return { ok: false, reason: 'This site cannot build that' };
        if (b.kind === 'building' && !b.constructed) return { ok: false, reason: 'Still under construction' };
        if (b.queue.length >= 5) return { ok: false, reason: 'Queue is full' };
        return afford(m.unitCost(p.index, defId));
      }
      case 'queueResearch': {
        const [id, rid] = args;
        const b = m.get(id);
        if (!b?.constructed) return { ok: false, reason: 'Still under construction' };
        if (p.upgrades[rid] >= RESEARCH[rid].max) return { ok: false, reason: 'Fully researched' };
        return afford(researchCost(rid, p.upgrades[rid]));
      }
      case 'useAbility': {
        const [id, abId, pt] = args;
        const e = m.get(id);
        const ab = m.abilityFor(e, abId);
        if (!ab || ab.locked) return { ok: false, reason: 'Not available' };
        if (ab.cd > 0) return { ok: false, reason: `Ready in ${Math.ceil(ab.cd)}s` };
        const pts = Array.isArray(pt) ? pt : pt ? [pt] : [];
        const n = ab.salvo ? Math.max(1, pts.length) : 1;
        const a = afford(Object.fromEntries(Object.entries(ab.cost || {}).map(([k, v]) => [k, v * n])));
        if (a) return a;
        if (ab.targeted && pts.some((q) => Math.hypot(q.x - e.x, q.z - e.z) > ab.range)) return { ok: false, reason: 'Out of range' };
        if (abId === 'unload' && !e.cargo?.length) return { ok: false, reason: 'No troops on board' };
        return { ok: true, pending: LAUNCHES.has(abId) };
      }
      case 'trade': return null;
      case 'orderAttack': { const t = m.get(args[1]), no = t && m.spared(p.index, t.owner); return no ? { ok: false, reason: no } : null; }
    }
    return null;
  }

  // Smooth movement between snapshots.
  update(dt) {
    const m = this.m;
    for (const e of m.entities.values()) {
      const n = e.net;
      if (!n || n.k >= 1) continue;
      n.k = Math.min(1, n.k + dt / n.dur);
      const k = n.k;
      e.x = n.x0 + (n.x1 - n.x0) * k;
      e.z = n.z0 + (n.z1 - n.z0) * k;
      if (!e.drop) e.y = n.y0 + (n.y1 - n.y0) * k;
      let dh = n.h1 - n.h0;
      while (dh > Math.PI) dh -= Math.PI * 2;
      while (dh < -Math.PI) dh += Math.PI * 2;
      e.heading = n.h0 + dh * k;
      if (e.domain === 'air') e.bank += (Math.max(-0.5, Math.min(0.5, -dh / n.dur * 0.35)) - e.bank) * Math.min(1, dt * 3);
    }
    if (!this.lostShown && performance.now() - this.lastSnap > 15000 && !m.over) {
      this.lostShown = true;
      m.dispatchEvent(new Event('net-lost'));
    }
  }

  apply(s) {
    const m = this.m;
    // a saved match from an older version: the map has to be drawn the old way
    if ((s.mv || 1) !== m.world.version) {
      if (!this.wrongMap) { this.wrongMap = true; m.dispatchEvent(new CustomEvent('map-version', { detail: s.mv || 1 })); }
      return;
    }
    const now = performance.now();
    const gap = (now - this.lastSnap) / 1000;
    this.interval = this.first ? 0.25 : Math.max(0.08, Math.min(1.4, this.interval * 0.7 + gap * 0.3));
    this.lastSnap = now;
    if (this.lostShown) {
      this.lostShown = false;
      m.dispatchEvent(new Event('net-back'));
      m.dispatchEvent(new CustomEvent('notify', { detail: { text: 'Connection to the host restored', kind: 'good' } }));
    }
    if (s.sid !== this.sid) {
      // the host came back and continues from its last save: forget what came after it
      if (this.sid) {
        this.gone.clear();
        for (const pr of [...m.projectiles]) if (pr.alive) m._removeProjectile(pr);
        this.gone.clear();
        for (const p of m.players) p.noteCd = {};
        if (s.dn < m.craters.length) m.craters.length = s.dn;
      }
      this.sid = s.sid;
    }
    if (s.dn > m.craters.length && now > this.askAt) { this.askAt = now + 2500; this.link.send(0, 'digs?', m.craters.length); }
    m.held = s.hd ? 'host' : null;
    if (Math.abs(m.time - s.t) > 2) m.time = s.t; else m.time += (s.t - m.time) * 0.3;

    m.dip.show(s.dp);
    const seen = new Set();
    for (const a of s.e) {
      const [id, defId, owner, x, z, y, h, hp, bits, tid, prog] = a;
      seen.add(id);
      let e = m.entities.get(id);
      if (e && (e.defId !== defId || e.owner !== owner)) { m._remove(e); e = null; }
      if (!e) {
        if (UNITS[defId]) e = m.spawnUnit(owner, defId, x, z, { id, starting: true, heading: h });
        else if (BUILDINGS[defId]) e = m.spawnBuilding(owner, defId, x, z, { id, constructed: !!(bits & 1) });
        else continue;
        e.x = x; e.z = z; e.y = y; e.heading = h;
        e.net = { x0: x, z0: z, y0: y, h0: h, x1: x, z1: z, y1: y, h1: h, k: 1, dur: this.interval };
        if (!this.first && e.kind === 'unit' && owner === m.local.index && !(bits & 8)) m.dispatchEvent(new CustomEvent('produced', { detail: e }));
      } else {
        const n = e.net;
        Object.assign(n, { x0: e.x, z0: e.z, y0: e.y, h0: e.heading, x1: x, z1: z, y1: y, h1: h, k: 0, dur: this.interval * 1.1 });
        if (Math.hypot(x - e.x, z - e.z) > 60) { e.x = x; e.z = z; n.k = 1; }
      }
      e.hp = hp;
      if (e.kind === 'building') {
        const was = e.constructed;
        e.constructed = !!(bits & 1);
        e.progress = e.constructed ? 1 : prog;
        if (!was && e.constructed) { m._rising(e); m.dispatchEvent(new CustomEvent('constructed', { detail: e })); }
      }
      e.landed = !!(bits & 2);
      const dived = !!(bits & 4);
      if (dived !== !!e.dived) { e.dived = dived; e.stealth = dived ? 0.1 : (e.def.stealth ?? 1); }
      if (bits & 8) { if (!e.drop) m._startDrop(e, y); e.drop.vy = -7; }
      else if (e.drop) { e.drop = null; if (e.chute) { e.obj.remove(e.chute); e.chute = null; } }
      e.moving = !!(bits & 16);
      e.carrier = bits & 32 ? -1 : null;
      e.working = !!(bits & 64);
      e.kamikaze = !!(bits & 128);
      e.onDeck = !!(bits & 256);
      e.targetId = tid || null;
      if (tid) { const t = m.get(tid); if (t) e.aim = { x: t.x, y: t.y, z: t.z }; }
    }
    for (const e of [...m.entities.values()]) {
      if (seen.has(e.id)) continue;
      m._remove(e);
      m.dispatchEvent(new CustomEvent('death', { detail: e }));
    }

    // details of our own units
    for (const e of m.entities.values()) if (e.owner === m.local.index) { e.order = null; if (e.jobs) e.jobs = []; }
    for (const [idStr, d] of Object.entries(s.mine || {})) {
      const e = m.get(+idStr);
      if (!e) continue;
      if (d.q) e.queue = d.q.map(([what, t, total]) => (what.startsWith('r:') ? { research: what.slice(2), t, total, cost: {} } : { defId: what, t, total, cost: {} }));
      else if (e.queue) e.queue = [];
      if (d.a) for (const [aid, cd, locked] of d.a) { const ab = m.abilityFor(e, aid); if (ab) { ab.cd = cd; ab.locked = !!locked; } }
      if (d.a) e.abilities = e.abilities.filter((ab) => d.a.some((x) => x[0] === ab.id));
      if (d.f != null) { e.fuel = d.f; e.flares = d.fl; }
      if (d.c) e.cargo = d.c;
      if (d.j) e.jobs = d.j;
      if (d.o) {
        const [type, x, z, tid, ax, az, lx, lz] = d.o;
        e.order = { type, x, z, targetId: tid, buildingId: tid, ax, az, lx, lz };
      }
      if (d.r) e.rally = { x: d.r[0], z: d.r[1] };
      e.gas = d.g || 0;
      e.load = d.lo || 0;
      e.layN = d.lq || 0;
    }

    // capitols (the seat of government moves when one falls)
    (s.cp || []).forEach((id, i) => {
      const p = m.players[i];
      if (!p) return;
      p.capitolId = id || null;
      const c = id ? m.get(id) : null;
      if (c) p.home = { x: c.x, z: c.z };
    });
    // sea mines and rubble
    const L = m.local.index;
    m.mines = (s.mn || []).map(([id, owner, x, z]) => ({ id, owner, x, z, layer: 0, seen: new Set(owner === L ? [] : [L]) }));
    const rbs = new Set();
    for (const [id, owner, x, z, r, defId] of s.rb || []) {
      rbs.add(id);
      if (!m.rubbleById(id)) m.addRubble({ id, owner, x, z, r, defId });
    }
    for (const rb of [...m.rubble]) if (!rbs.has(rb.id)) m.removeRubble(rb);

    // our nation
    const p = m.local, me = s.me;
    if (me) {
      Object.assign(p.stocks, me.s);
      p.rates = me.r; p.power = me.pw; p.shortages = new Set(me.sh); p.stability = me.st; p.population = me.po;
      p.indices = me.ix; p.indexTarget = me.it; p.mods = me.md; p.upgrades = me.up; p.stats = me.sa; p.military = me.mi; p.low = me.lo || {};
      p.frustration = me.fr || 0; p.housing = me.hc ?? p.housing;
      p.gasFound = new Set(me.gf || []); p.gas = me.gs || 0; p.superUsed = me.su || 0; p.rigs = me.rg || 0; p.fightOn = !!me.fo;
      const hl = !!me.hl;
      if (hl && !p.headless && !this.first && p.alive) m.dispatchEvent(new CustomEvent('last-capitol', { detail: { owner: p.index } }));
      p.headless = hl;
      p.hack = me.hk ? { q: me.hk.q, options: me.hk.o, until: m.time + me.hk.left, target: -1 } : null;
      for (const id of me.kn || []) {
        if (p.known.has(id)) continue;
        const b = m.get(id);
        if (b) p.known.set(id, { x: b.x, z: b.z, defId: b.defId, owner: b.owner });
      }
      if (!p.alive && me.al) p.alive = true; // the host went back to a save from before our defeat
      if (p.alive && !me.al) {
        p.alive = false;
        m.dispatchEvent(new CustomEvent('defeated', { detail: { reason: me.fa } }));
      }
    }
    s.al.forEach((a, i) => { if (i !== m.local.index) m.players[i].alive = !!a; });
    (s.hx || []).forEach((left, i) => { m.players[i].hackedUntil = left > 0 ? m.time + left : 0; });
    (s.cf || []).forEach((c, i) => {
      const p = m.players[i];
      if (!p) return;
      if (!c) { p.camo = null; return; }
      const poly = [];
      for (let k = 2; k + 1 < c.length; k += 2) poly.push({ x: c[k], z: c[k + 1] });
      p.camo = { key: 'net', poly, on: !!c[0], gen: !!c[1] };
    });

    // missiles and shells
    const seenP = new Set();
    const V = THREE.Vector3;
    for (const a of s.pr) {
      const [id, kind, owner, px, py, pz, tx, ty, tz, tid, tpid, t, T, fx, fy, fz, flags, vy, src] = a;
      seenP.add(id);
      if (this.gone.has(id)) continue;
      let pr = m.projectiles.find((q) => q.id === id);
      if (!pr) {
        pr = m.spawnProjectile({ kind, owner, from: new V(fx, fy, fz), to: new V(tx, ty, tz), targetId: tid || null, targetProjId: tpid || null, dmg: 0, nuclear: !!(flags & 1), heavy: !!(flags & 2), hbomb: !!(flags & 4), atomic: !!(flags & 8), sourceId: src || null, id });
        pr.pos.set(px, py, pz); pr.t = t; pr.T = T; pr.vy = vy;
        pr.obj.position.copy(pr.pos);
      } else {
        pr.to.set(tx, ty, tz);
        pr.targetId = tid || null;
        if (pr.T) { pr.T = T; if (Math.abs(pr.t - t) > 0.05) pr.t = t; }
        if (pr.pos.distanceTo(new V(px, py, pz)) > 8) pr.pos.set(px, py, pz);
      }
    }
    for (const pr of [...m.projectiles]) if (pr.alive && !seenP.has(pr.id)) m._removeProjectile(pr);
    if (this.gone.size > 4000) this.gone = new Set([...this.gone].slice(-1000));

    for (const [name, args] of s.fx || []) { if (!this.first) m.effects.replay(name, args); }

    if (s.ov != null && !m.over) {
      m.over = true;
      m.winner = s.ov >= 0 ? m.players[s.ov] : null;
      m.winners = (s.ow || (s.ov >= 0 ? [s.ov] : [])).map((i) => m.players[i]);
      m.fog.revealAll = true;
      if (s.st) s.st.forEach((st, i) => { if (i !== m.local.index) m.players[i].stats = st; });
      m.dispatchEvent(new CustomEvent('end', { detail: { winner: m.winner, winners: m.winners, localWon: m.winners.includes(m.local), reason: 'capitol' } }));
    }
    this.first = false;
  }
}

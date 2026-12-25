// The twelve super weapons: when they may be used, how they strike (the host
// decides that) and when each one starts and ends for every player. How they
// look is in superfx.js.

import { SUPERS, SUPER_COST } from '../data/supers.js';
import { strikeGround } from './ground.js';
import { superView } from './superfx.js';

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const worth = (e) => (e.def.id === 'capitol' || e.defId === 'capitol' ? 16000 : (e.def.cost?.treasury || 800) + (e.def.cost?.minerals || 0) * 2);

// Where the tornado is at a given age, and where the dragon's spine runs.
export function tornadoAt(s, age) {
  const t = age - s.def.lead, k = s.x * 0.13 + s.z * 0.07;
  return { x: s.x + Math.cos(t * 0.46 + k) * 34 * Math.sin(t * 0.31 + 0.4) + Math.sin(t * 1.3) * 5, z: s.z + Math.sin(t * 0.53 + k * 1.7) * 34 * Math.sin(t * 0.27 + 0.6) + Math.cos(t * 1.1) * 5 };
}
export function dragonAt(s, age) {
  const lead = s.def.lead, a0 = s.a;
  if (age < lead) {
    const k = 1 - age / lead, d = 45 + 620 * k;
    const sway = Math.sin(age * 2.1) * 26 * Math.min(1, k * 3);
    return { x: s.x + Math.cos(a0) * d - Math.sin(a0) * sway, y: 44 + 60 * k * k + Math.sin(age * 3) * 7, z: s.z + Math.sin(a0) * d + Math.cos(a0) * sway };
  }
  const t = age - lead, w = a0 + t * 1.05, r = 45 + Math.sin(t * 0.8) * 9 * Math.min(1, t);
  return { x: s.x + Math.cos(w) * r, y: 44 + Math.sin(age * 3) * 7 * Math.max(0.4, 1 - t * 0.05), z: s.z + Math.sin(w) * r };
}

export class Supers {
  constructor(match) {
    this.m = match;
    this.live = [];
  }

  def(index) { return SUPERS[this.m.players[index]?.nation.id]; }

  // How close a nation is to affording its weapon (0 to 1).
  progress(index) {
    const p = this.m.players[index];
    let k = 1;
    for (const [r, v] of Object.entries(SUPER_COST)) k = Math.min(k, (p.stocks[r] || 0) / v);
    return clamp(k, 0, 1);
  }
  ready(index) {
    const p = this.m.players[index];
    return !!p?.alive && !p.superUsed && !this.m.tutorial && this.m.canAfford(p, SUPER_COST);
  }

  // The best direction for the blade: the line through (x, z) worth the most.
  bestCut(index, x, z) {
    const m = this.m, R = SUPERS.albion.r, eye = m.players[index];
    let best = Math.atan2(eye.home.z - z, eye.home.x - x) + Math.PI / 2, top = 0;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI, c = Math.cos(a), s = Math.sin(a);
      let v = 0;
      for (const e of m.entities.values()) {
        if (e.dead || e.carrier || !m.foes(e.owner, index) || !(eye.detected?.has(e.id) || eye.known.has(e.id))) continue;
        const dx = e.x - x, dz = e.z - z;
        if (Math.abs(dx * c + dz * s) < R && Math.abs(dz * c - dx * s) < 9 + (e.radius || 2) * 0.5) v += worth(e);
      }
      if (v > top) { top = v; best = a; }
    }
    return best;
  }

  // May this nation fire at that point now?
  check(index, x, z) {
    const m = this.m, p = m.players[index], d = this.def(index);
    if (!p?.alive || !d) return { ok: false };
    if (p.superUsed) return { ok: false, reason: `${d.name} was already used in this match` };
    if (!m.canAfford(p, SUPER_COST)) return { ok: false, reason: `Not enough ${m.missing(p, SUPER_COST)}` };
    if (![x, z].every(Number.isFinite) || !m.world.inBounds(x, z)) return { ok: false, reason: 'Aim inside the battlefield' };
    const o = m.world.ownerAt(x, z);
    if (o === index || (o >= 0 && m.allied(o, index))) return { ok: false, reason: 'Aim at an opponent, not at our own side' };
    if (['volcano', 'quake'].includes(d.id) && !m.world.isLand(x, z)) return { ok: false, reason: `${d.name} needs land under the target` };
    return { ok: true };
  }

  // An order from a player (or a computer nation): one shot for the whole match.
  fire(index, x, z, a = null) {
    const m = this.m, p = m.players[index], d = this.def(index), c = this.check(index, x, z);
    if (!c.ok) return c;
    m.pay(p, SUPER_COST);
    p.superUsed = Math.max(0.1, m.time);
    if (d.aim === 'line') a = Number.isFinite(a) ? a : this.bestCut(index, x, z);
    else a = Math.atan2(p.home.z - z, p.home.x - x);
    m.effects.super(p.nation.id, index, Math.round(x * 10) / 10, Math.round(z * 10) / 10, Math.round((a * 180) / Math.PI), Math.round(m.time * 10) / 10);
    return { ok: true };
  }

  // The player steers the ray.
  steer(index, x, z) {
    const s = this.live.find((q) => q.by === index && q.def.aim === 'steer');
    if (s && Number.isFinite(x) && Number.isFinite(z)) { s.tx = x; s.tz = z; s.steered = true; }
    return { ok: !!s };
  }

  // Everyone: a weapon was launched.
  start(nation, by, x, z, deg, t0) {
    const m = this.m, def = SUPERS[nation];
    if (!def) return;
    const s = { def, nation, by, x, z, a: (deg * Math.PI) / 180, t0, px: x, pz: z, tx: x, tz: z, tick: 0, n: 0, queue: [], done: new Set(), toll: new Map(), stolen: 0 };
    s.view = superView(m, s);
    this.live.push(s);
    this._clear(s);
    m.players[by].superUsed ||= t0 || 0.1;
    const L = m.local, near = [...m.entities.values()].some((e) => e.owner === L.index && !e.dead && Math.hypot(e.x - x, e.z - z) < def.r + 20);
    m.dispatchEvent(new CustomEvent('super', { detail: { def, by, x, z, mine: by === L.index, danger: near && by !== L.index } }));
  }

  // Host: everyone in danger starts to run (evac.js). The ray moves, and so
  // does the area around it.
  _clear(s) {
    const m = this.m, steer = s.def.aim === 'steer';
    if (m.role === 'client') return;
    m.evac.warn({ x: s.px, z: s.pz, r: steer ? 34 : s.def.r + 12, until: s.t0 + s.def.lead + s.def.dur + 1, by: s.by, key: `s${s.by}` });
  }

  // The host told us where the ray is.
  moved(by, x, z) { const s = this.live.find((q) => q.by === by && q.def.aim === 'steer'); if (s) { s.px = x; s.pz = z; } }

  update(dt) {
    const m = this.m;
    for (let i = this.live.length - 1; i >= 0; i--) {
      const s = this.live[i], age = m.time - s.t0;
      if (m.role !== 'client' && !m.over) {
        for (let q = s.queue.length - 1; q >= 0; q--) if (s.queue[q].t <= age) s.queue.splice(q, 1)[0].fn();
        if (age >= s.def.lead) STRIKE[s.def.id](m, s, age - s.def.lead, dt);
        if (s.def.aim === 'steer' && every(s, age, 0.5, 'warnT')) this._clear(s);
      }
      s.view.update(age, dt);
      if (age > s.def.lead + s.def.dur) { s.view.dispose(); this.live.splice(i, 1); }
    }
  }

  dispose() { for (const s of this.live) s.view.dispose(); this.live = []; }
}

// ------------------------------------------------------------------ strikes
// Everything within r of (x, z) that is not on the attacker's side.
function near(m, s, x, z, r, fn) {
  for (const e of [...m.entities.values()]) {
    if (e.dead || e.carrier || !m.foes(e.owner, s.by)) continue;
    const d = Math.hypot(e.x - x, e.z - z);
    if (d < r + (e.radius || 2) * 0.5) fn(e, d);
  }
}
// A super weapon never takes a healthy capitol down on its own: it can cost it
// three quarters of its strength, the army has to do the rest.
const hurt = (m, s, e, v) => {
  if (e.dead || !(v > 0)) return;
  if (e.defId === 'capitol') {
    const left = e.maxHp * 0.75 - (s.toll.get(e.id) || 0);
    v = Math.min(v, left / (1 - e.armor));
    if (v <= 0) return;
    s.toll.set(e.id, (s.toll.get(e.id) || 0) + v * (1 - e.armor));
  }
  m.damage(e, v, s.by, true);
};
// true once every `gap` seconds
const every = (s, t, gap, key = 'tick') => { if (t < (s[key] || 0)) return false; s[key] = t + gap; return true; };
const flying = (e) => e.domain === 'air' && !e.landed;
const groundY = (m, x, z) => Math.max(0, m.world.height(x, z));

const STRIKE = {
  // Six rods, each onto the best target that is left.
  rods(m, s, t) {
    while (s.n < 6 && t >= s.n * 0.62) {
      let best = null, top = 0;
      near(m, s, s.x, s.z, 55, (e) => { const v = s.done.has(e.id) || flying(e) ? 0 : worth(e); if (v > top) { top = v; best = e; } });
      const a = s.n * 1.047 + 0.4, x = best ? best.x : s.x + Math.cos(a) * 24 * (s.n > 0 ? 1 : 0), z = best ? best.z : s.z + Math.sin(a) * 24 * (s.n > 0 ? 1 : 0);
      if (best) s.done.add(best.id);
      const y = groundY(m, x, z);
      s.n++;
      m.effects.act('rod', x, y, z);
      s.queue.push({ t: s.def.lead + t + 0.45, fn: () => {
        near(m, s, x, z, 18, (e, d) => hurt(m, s, e, 4200 * (1 - 0.6 * Math.min(1, d / 18))));
        m.effects.explosion(x, y + 1, z, 12, '#ffd9a8');
        m.effects.quake(x, z, 0.75, 90);
        strikeGround(m, x, z, 7.5, 1);
        m.tsunamis.hit(x, z, { kind: 'ballistic', owner: s.by });
      } });
    }
  },

  sunray(m, s, t, dt) {
    if (t > SUPERS.palm_sands.steer) return;
    if (!s.steered) { // nobody steers: it looks for the nearest target itself
      let best = null, d0 = Infinity;
      near(m, s, s.px, s.pz, 90, (e, d) => { if (d < d0 && !flying(e)) { d0 = d; best = e; } });
      if (best) { s.tx = best.x; s.tz = best.z; }
    }
    const dx = s.tx - s.px, dz = s.tz - s.pz, d = Math.hypot(dx, dz), go = Math.min(d, 46 * dt);
    if (d > 0.01) { s.px += (dx / d) * go; s.pz += (dz / d) * go; }
    if (every(s, t, 0.1)) {
      near(m, s, s.px, s.pz, 12, (e, q) => hurt(m, s, e, 185 * (1 - 0.5 * Math.min(1, q / 12))));
      m.effects.act('ray', s.by, s.px, s.pz);
    }
    if (every(s, t, 0.45, 'melt')) {
      const y = groundY(m, s.px, s.pz);
      if (m.world.isLand(s.px, s.pz)) { strikeGround(m, s.px, s.pz, 4.4, 0.1); m.effects.burn(s.px, y + 0.4, s.pz, 3, 7); }
      m._heat(s.px, s.pz, 400, s.by, null);
    }
  },

  zero(m, s, t) {
    if (t < 20) {
      if (!every(s, t, 0.5)) return;
      near(m, s, s.x, s.z, s.def.r, (e) => {
        const first = !s.done.has(e.id);
        s.done.add(e.id);
        if (flying(e)) { if (first) hurt(m, s, e, e.maxHp * 0.6); return; }
        e.stun = Math.max(e.stun || 0, s.t0 + s.def.lead + 20);
        hurt(m, s, e, 9);
      });
    } else if (!s.broken) {
      s.broken = true;
      m.effects.act('shatter', s.x, s.z, s.def.r);
      near(m, s, s.x, s.z, s.def.r, (e) => { if (!flying(e)) { hurt(m, s, e, 180 + e.maxHp * 0.45); if (Math.random() < 0.3) m.effects.explosion(e.x, e.y + 2, e.z, 2.5, '#cfeeff'); } });
    }
  },

  // 120 drones dive in ten seconds.
  dragon(m, s, t) {
    s.load ||= new Map();
    while (s.n < 120 && t >= s.n * 0.085) {
      s.n++;
      let best = null, top = 0;
      near(m, s, s.x, s.z, s.def.r, (e) => {
        const left = e.hp - (s.load.get(e.id) || 0);
        const v = left > 0 ? worth(e) * (0.6 + Math.random() * 0.8) : 0;
        if (v > top) { top = v; best = e; }
      });
      const from = dragonAt(s, s.def.lead + t - 0.4), a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * s.def.r * 0.8;
      const x = best ? best.x + (Math.random() - 0.5) * best.radius : s.x + Math.cos(a) * r, z = best ? best.z + (Math.random() - 0.5) * best.radius : s.z + Math.sin(a) * r;
      const y = best ? best.y + (flying(best) ? 0 : best.kind === 'building' ? 3 : 1) : groundY(m, x, z);
      if (best) s.load.set(best.id, (s.load.get(best.id) || 0) + 230);
      m.effects.act('dart', from.x, from.y, from.z, x, y, z);
      s.queue.push({ t: s.def.lead + t + 0.55, fn: () => {
        if (best) { s.load.set(best.id, (s.load.get(best.id) || 0) - 230); hurt(m, s, best, 230); }
        near(m, s, x, z, 6, (e) => { if (e !== best) hurt(m, s, e, 70); });
        m.effects.explosion(x, y, z, 2.6, '#ffb060');
      } });
    }
  },

  monsoon(m, s, t, dt) {
    if (t > 14) return;
    const c = tornadoAt(s, t + s.def.lead);
    if (every(s, t, 0.2)) {
      near(m, s, c.x, c.z, 30, (e, d) => {
        hurt(m, s, e, (d < 15 ? 125 : 25) * (flying(e) ? 1.6 : 1));
        if (e.dead || e.kind === 'building' || flying(e) || d > 16) return;
        // thrown round the funnel, but never off its own ground
        const a = Math.atan2(e.z - c.z, e.x - c.x) + 0.45, r = Math.min(20, d + 1.5), x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r;
        if (e.domain === 'sea' ? m.world.isSea(x, z) : m.world.isLand(x, z)) { e.x = x; e.z = z; e.heading += 0.5; e.path = null; }
      });
      m._heat(c.x, c.z, 200, s.by, null);
    }
    if (every(s, t, 0.38, 'bolt')) {
      const list = [];
      near(m, s, s.x, s.z, s.def.r, (e) => list.push(e));
      const e = list[Math.floor(Math.random() * list.length)], a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * s.def.r;
      const x = e ? e.x : s.x + Math.cos(a) * r, z = e ? e.z : s.z + Math.sin(a) * r;
      m.effects.bolt(x, e ? e.y + (e.kind === 'building' ? 5 : 1) : groundY(m, x, z), z);
      if (e) hurt(m, s, e, 300);
    }
  },

  pulse(m, s) {
    if (s.broken) return;
    s.broken = true;
    const hit = new Map();
    near(m, s, s.x, s.z, s.def.r, (e) => {
      hit.set(e.owner, (hit.get(e.owner) || 0) + 1);
      if (e.def.infantry) return;
      if (flying(e)) { hurt(m, s, e, e.maxHp * 0.85 + 60); return; }
      e.stun = Math.max(e.stun || 0, m.time + 30);
      hurt(m, s, e, e.maxHp * (e.kind === 'building' ? 0.12 : 0.25));
    });
    for (const pr of [...m.projectiles]) {
      if (!pr.alive || !m.foes(pr.owner, s.by) || Math.hypot(pr.pos.x - s.x, pr.pos.z - s.z) > s.def.r) continue;
      m._removeProjectile(pr);
      m.effects.explosion(pr.pos.x, pr.pos.y, pr.pos.z, 2.5, '#9ff6ff');
    }
    const o = m.world.ownerAt(s.x, s.z);
    if (o >= 0 && m.foes(o, s.by)) hit.set(o, 99);
    for (const [i, n] of hit) if (n >= 5) { const p = m.players[i]; p.hackedUntil = Math.max(p.hackedUntil || 0, m.time + 60); }
    m.effects.quake(s.x, s.z, 0.4, s.def.r);
  },

  resonance(m, s, t) {
    while (s.n < 6 && t >= s.n * 1.25 + 0.5) {
      const k = 1 + s.n * 0.25;
      s.n++;
      let dust = 0;
      near(m, s, s.x, s.z, s.def.r, (e, d) => {
        const f = 1 - 0.6 * Math.min(1, d / s.def.r), b = e.kind === 'building';
        hurt(m, s, e, (b ? 120 + e.maxHp * 0.11 * k : 26 + e.maxHp * 0.07 * k) * f);
        if (b && dust++ < 7) m.effects.act('crumble', e.x, e.y, e.z, e.radius);
      });
      m.effects.quake(s.x, s.z, 0.25 + s.n * 0.05, s.def.r);
    }
  },

  blossom(m, s, t, dt) {
    if (t > 11) return;
    // the cloud drifts to where the machines are
    let best = null, d0 = Infinity;
    if (every(s, t, 0.5, 'look')) { near(m, s, s.px, s.pz, 95, (e, d) => { if (d < d0 && !e.def.infantry) { d0 = d; best = e; } }); if (best && Math.hypot(best.x - s.x, best.z - s.z) < 60) { s.tx = best.x; s.tz = best.z; } }
    const dx = s.tx - s.px, dz = s.tz - s.pz, d = Math.hypot(dx, dz);
    if (d > 3) { s.px += (dx / d) * 6 * dt; s.pz += (dz / d) * 6 * dt; }
    if (!every(s, t, 0.25)) return;
    const p = m.players[s.by];
    near(m, s, s.px, s.pz, 48, (e, q) => {
      const v = (e.kind === 'building' ? 42 : e.def.infantry ? 9 : 58) * (1 - 0.45 * Math.min(1, q / 48)), was = e.hp;
      hurt(m, s, e, v);
      s.stolen += Math.max(0, was - Math.max(0, e.hp));
    });
    const back = Math.min(6000, s.stolen * 0.25);
    if (back > (s.paid || 0)) { p.stocks.minerals += back - (s.paid || 0); s.paid = back; }
    if (t > 10.7 && !s.broken) { s.broken = true; m._notify(s.by, `The petals brought back ${Math.round(s.paid || 0)} minerals`, 'good', 'petals'); }
  },

  excalibur(m, s, t) {
    const R = s.def.r, c = Math.cos(s.a), q = Math.sin(s.a), sweep = 1.3, front = clamp(t / sweep, 0, 1) * 2 * R - R;
    if (t < sweep + 0.1) {
      near(m, s, s.x, s.z, R + 20, (e) => {
        const dx = e.x - s.x, dz = e.z - s.z, along = dx * c + dz * q, off = Math.abs(dz * c - dx * q) - (e.radius || 2) * 0.5;
        if (s.done.has(e.id) || along > front || along < -R - 6 || off > 19) return;
        s.done.add(e.id);
        hurt(m, s, e, off < 8 ? 5200 : 1300 * (1 - (off - 8) / 14));
      });
      if (every(s, t, 0.1)) { const x = s.x + c * front, z = s.z + q * front; m.effects.explosion(x, groundY(m, x, z) + 1, z, 5, '#ffe9a8'); }
    } else if (!s.broken) {
      s.broken = true;
      if (m.world.height(s.x, s.z) > -3) m.dig({ k: 'rift', x: s.x, z: s.z, r: R, a: s.a, y: 4.2 });
      m.effects.quake(s.x, s.z, 0.6, 110);
      for (let i = -3; i <= 3; i++) { const x = s.x + c * i * 20 + Math.random() * 4, z = s.z + q * i * 20 + Math.random() * 4; if (m.world.isLand(x, z)) m.effects.burn(x, groundY(m, x, z), z, 3, 12); }
    }
  },

  moonfall(m, s) {
    if (s.broken) return;
    s.broken = true;
    const y = groundY(m, s.x, s.z), wet = m.world.isSea(s.x, s.z);
    m.effects.act('impact', s.x, y, s.z, s.def.r);
    near(m, s, s.x, s.z, s.def.r, (e, d) => hurt(m, s, e, d < 30 ? 9000 : 3400 * (1 - (d - 30) / (s.def.r - 24))));
    m._heat(s.x, s.z, 7000, s.by, null);
    if (wet) m.tsunamis.raise(s.x, s.z, 24, s.by);
    else { m.dig({ x: s.x, z: s.z, r: 19 }); strikeGround(m, s.x, s.z, 15, 1); }
  },

  quake(m, s, t) {
    if (t > 10) return;
    if (every(s, t, 0.5)) {
      near(m, s, s.x, s.z, s.def.r, (e, d) => {
        if (flying(e)) return;
        const f = 1 - 0.55 * Math.min(1, d / s.def.r);
        hurt(m, s, e, (e.kind === 'building' ? 48 + e.maxHp * 0.036 : 10 + e.maxHp * 0.012) * f);
        if (e.kind === 'building' && !e.dead && Math.random() < 0.18) m.effects.act('crumble', e.x, e.y, e.z, e.radius);
      });
      m.effects.quake(s.x, s.z, 0.7, s.def.r);
      // mountains slide
      const a = Math.random() * 6.28, r = Math.sqrt(Math.random()) * s.def.r, x = s.x + Math.cos(a) * r, z = s.z + Math.sin(a) * r;
      if (m.world.height(x, z) > 8) strikeGround(m, x, z, 7, 0.6);
      m._heat(s.x, s.z, 500, s.by, null);
    }
    if (s.n < 3 && t > 1.4 + s.n * 2.6) {
      const a = s.a + 0.5 + s.n * 2.1, o = s.n * 2.1 + 1, x = s.x + Math.cos(o) * 20, z = s.z + Math.sin(o) * 20, R = 52, c = Math.cos(a), q = Math.sin(a);
      s.n++;
      m.effects.act('crack', x, z, R, Math.round((a * 180) / Math.PI));
      near(m, s, x, z, R + 6, (e) => {
        if (flying(e)) return;
        const dx = e.x - x, dz = e.z - z, along = Math.abs(dx * c + dz * q), off = Math.abs(dz * c - dx * q) - (e.radius || 2) * 0.4;
        if (along < R && off < 6) hurt(m, s, e, 3600);
      });
      if (m.world.isLand(x, z)) m.dig({ k: 'rift', x, z, r: R, a, y: 4.6 });
    }
  },

  volcano(m, s, t) {
    while (s.n < 4 && t >= s.n * 0.7) {
      s.n++;
      near(m, s, s.x, s.z, 27, (e, d) => { if (!flying(e)) hurt(m, s, e, d < 22 ? 2600 : 900); });
      m.dig({ k: 'cone', x: s.x, z: s.z, r: 24 + s.n * 2, y: 6.5 });
      m.effects.quake(s.x, s.z, 0.8, 110);
    }
    if (t > 17) return;
    if (t > 2.6 && every(s, t, 0.27, 'bomb')) {
      const list = [];
      near(m, s, s.x, s.z, s.def.r, (e) => { if (!flying(e)) list.push(e); });
      const e = Math.random() < 0.65 ? list[Math.floor(Math.random() * list.length)] : null, a = Math.random() * 6.28, r = 28 + Math.random() * (s.def.r - 28);
      const x = e ? e.x + (Math.random() - 0.5) * 5 : s.x + Math.cos(a) * r, z = e ? e.z + (Math.random() - 0.5) * 5 : s.z + Math.sin(a) * r, y = groundY(m, x, z), T = 1.7 + Math.random() * 0.6;
      m.effects.act('lava', s.x, m.world.height(s.x, s.z) + 2, s.z, x, y, z, T);
      s.queue.push({ t: s.def.lead + t + T, fn: () => {
        near(m, s, x, z, 9, (q, d) => hurt(m, s, q, 520 * (1 - 0.5 * Math.min(1, d / 9))));
        m.effects.explosion(x, y + 0.6, z, 4, '#ff8a3a');
        if (Math.random() < 0.35) m.effects.burn(x, y, z, 2.4, 8);
      } });
    }
    if (every(s, t, 0.5)) near(m, s, s.x, s.z, 38, (e) => { if (!flying(e)) hurt(m, s, e, 150); });
    m._heat(s.x, s.z, 20, s.by, null);
  },
};

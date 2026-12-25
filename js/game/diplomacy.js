// Alliances between Rivals players. The host's match decides everything here;
// the other players see the result in every snapshot (see net/sync.js).
//
// One ally at a time, three kinds:
//   target  together against one opponent; over by itself when that nation falls
//   team    a team of two until either side breaks it; the last two standing
//           win together
//   guard   resources or units in exchange for protection; the offer can be
//           accepted, countered or rejected
// Allies share what they see, cannot attack each other, and each one's air
// defence also shoots at missiles flying to the other. When an alliance ends,
// a short truce gives both sides time to pull back.

export const ALLIANCE = {
  minNations: 3,   // an alliance of the last two would end the battle at once
  offerTime: 120,  // seconds to answer an offer
  truce: 15,       // seconds without fire after an alliance ends
  guardTime: 300,  // the protector is bound this long after being paid
  maxUnits: 40,
  rounds: 8,       // counter offers before an offer lapses
  hintTime: 90,    // how long "team up" stays suggested after a joint takedown
};
// What can be paid, with the step of the + and − buttons.
export const GOODS = { treasury: 500, water: 100, food: 100, oil: 100, minerals: 100, uranium: 10, enriched: 1 };

const whole = (v) => Math.max(0, Math.min(1e7, Math.floor(Number(v) || 0)));

export class Diplomacy {
  constructor(match) {
    this.m = match;
    this.pacts = [];   // { id, a, b, kind, target, at, lock }: in a guard pact a pays and b protects
    this.offers = [];  // { id, from, to, kind, target, res, units: [ids], want: { defId: n } | null, turn, round, until }
    this.truces = [];  // { a, b, until }
    this.hints = [];   // { a, b, foe, until }
    this.damage = new Map(); // victim -> Map(attacker -> { sum, last })
    this.lastId = 0;
    this._index();
  }

  // ------------------------------------------------------------ questions
  _index() {
    const n = this.m.players.length;
    this.n = n;
    this.side = new Uint8Array(n * n); // 1 allies, 2 truce
    for (const t of this.truces) { this.side[t.a * n + t.b] = 2; this.side[t.b * n + t.a] = 2; }
    for (const p of this.pacts) { this.side[p.a * n + p.b] = 1; this.side[p.b * n + p.a] = 1; }
  }

  allied(a, b) { return this.side[a * this.n + b] === 1; }
  peace(a, b) { return this.side[a * this.n + b] !== 0; }
  pactOf(seat) { return this.pacts.find((p) => p.a === seat || p.b === seat) || null; }
  allyOf(seat) { const p = this.pactOf(seat); return p ? (p.a === seat ? p.b : p.a) : null; }
  truceWith(a, b) { return this.truces.find((t) => (t.a === a && t.b === b) || (t.a === b && t.b === a)) || null; }
  living() { return this.m.players.filter((p) => p.alive); }
  // offers waiting for this player's answer, and the one they sent
  inbox(seat) { return this.offers.filter((o) => o.turn === seat); }
  sent(seat) { return this.offers.filter((o) => (o.from === seat || o.to === seat) && o.turn !== seat); }
  giftable(e, owner) { return !!e && !e.dead && e.kind === 'unit' && e.owner === owner && !e.carrier && !e.drop && !e.kamikaze && !e.cargo?.length && !this.m.gasFull?.(e); }

  // Why `seat` cannot make an alliance with `other` (or with anyone) now.
  blocked(seat, other = null) {
    const P = this.m.players;
    if (!P[seat]?.alive) return 'Your nation has fallen';
    if (this.living().length < ALLIANCE.minNations) return 'Alliances need at least three nations in the battle';
    if (this.pactOf(seat)) return 'You already have an ally: one at a time';
    if (other == null) return null;
    if (other === seat || !P[other]?.alive || P[other].ai) return 'That player is out of the battle';
    if (this.pactOf(other)) return 'That player already has an ally';
    return null;
  }

  // ------------------------------------------------------------ offers
  // A new offer is announced by the banner in the HUD (hud.js, renderOffer).
  _payment(seat, spec) {
    const res = {};
    for (const k of Object.keys(GOODS)) { const v = whole(spec?.res?.[k]); if (v) res[k] = v; }
    const units = [...new Set(Array.isArray(spec?.units) ? spec.units : [])].filter((id) => this.giftable(this.m.get(id), seat)).slice(0, ALLIANCE.maxUnits);
    return { res, units };
  }

  _wanted(spec) {
    const want = {};
    let left = ALLIANCE.maxUnits;
    for (const [k, v] of Object.entries(spec?.want || {}).slice(0, 40)) {
      const n = Math.min(left, whole(v));
      if (n && this.m.unitDef(k)) { want[k] = n; left -= n; }
    }
    return want;
  }

  // spec: { to, kind, target, res: { treasury: 1000 }, units: [ids] }
  offer(seat, spec) {
    const m = this.m, to = Math.floor(Number(spec?.to));
    const no = this.blocked(seat, Number.isFinite(to) ? to : -1);
    if (no) return { ok: false, reason: no };
    const kind = ['target', 'team', 'guard'].includes(spec.kind) ? spec.kind : null;
    if (!kind) return { ok: false };
    const o = { id: ++this.lastId, from: seat, to, kind, target: null, res: {}, units: [], want: null, turn: to, round: 1, until: m.time + ALLIANCE.offerTime };
    if (kind === 'target') {
      const t = m.players[Math.floor(Number(spec.target))];
      if (!t?.alive || t.index === seat || t.index === to) return { ok: false, reason: 'Choose the opponent to take down together' };
      o.target = t.index;
    }
    if (kind === 'guard') {
      Object.assign(o, this._payment(seat, spec));
      if (!Object.keys(o.res).length && !o.units.length) return { ok: false, reason: 'Add resources or units to the offer first' };
      const short = Object.entries(o.res).find(([k, v]) => (m.players[seat].stocks[k] || 0) < v);
      if (short) return { ok: false, reason: `Not enough ${m.missing(m.players[seat], o.res)}` };
    }
    // a new offer replaces the one before it, and answers one that waits from the same player
    this.offers = this.offers.filter((x) => x.from !== seat && !(x.from === to && x.to === seat));
    this.offers.push(o);
    this._tell(seat, `Alliance offer sent to ${m.players[to].name}`, 'info', 'offer-sent');
    this.changed();
    return { ok: true };
  }

  // reply: 'accept', 'reject', or a counter offer { res, units } (from the one
  // who pays) or { res, want: { defId: n } } (from the one asked to protect)
  answer(seat, id, reply) {
    const m = this.m, o = this.offers.find((x) => x.id === id);
    if (!o || o.turn !== seat) return { ok: false, reason: 'This offer is no longer open' };
    const other = o.from === seat ? o.to : o.from;
    const me = m.players[seat], you = m.players[other];
    if (reply === 'reject') {
      this._drop(o);
      this._tell(other, `${me.name} rejected the alliance`, 'warn', 'offer-no');
      return { ok: true };
    }
    if (reply && typeof reply === 'object') {
      if (o.kind !== 'guard') return { ok: false };
      if (o.round >= ALLIANCE.rounds) return { ok: false, reason: 'That was the last round: accept or reject' };
      const next = seat === o.from ? { ...this._payment(seat, reply), want: null } : { ...this._payment(-1, reply), units: [], want: this._wanted(reply) };
      if (!Object.keys(next.res).length && !next.units.length && !Object.keys(next.want || {}).length) return { ok: false, reason: 'Add resources or units to the offer first' };
      if (seat === o.from && !m.canAfford(me, next.res)) return { ok: false, reason: `Not enough ${m.missing(me, next.res)}` };
      Object.assign(o, next, { turn: other, round: o.round + 1, until: m.time + ALLIANCE.offerTime });
      this.changed();
      return { ok: true };
    }
    if (reply !== 'accept') return { ok: false };
    const no = this.blocked(o.from, o.to) || this.blocked(o.to, o.from);
    if (no) { this._drop(o); return { ok: false, reason: no }; }
    if (o.kind === 'target' && !m.players[o.target].alive) { this._drop(o); return { ok: false, reason: 'That player is out of the battle' }; }
    if (o.kind === 'guard') {
      const r = this._settle(o);
      if (!r.ok) {
        this._tell(other, `The deal with ${me.name} fell through: ${r.reason[0].toLowerCase()}${r.reason.slice(1)}`, 'warn', 'offer-no');
        if (r.gone) this._drop(o);
        return { ok: false, reason: r.reason };
      }
    }
    this.pacts.push({ id: o.id, a: o.from, b: o.to, kind: o.kind, target: o.target, at: m.time, lock: o.kind === 'guard' ? m.time + ALLIANCE.guardTime : 0 });
    this.offers = this.offers.filter((x) => ![x.from, x.to].some((s) => s === o.from || s === o.to));
    this.hints = this.hints.filter((h) => ![h.a, h.b].some((s) => s === o.from || s === o.to));
    this.truces = this.truces.filter((t) => t !== this.truceWith(o.from, o.to));
    this._index();
    this._cease(o.from, o.to);
    // what each one has already found, the other now knows too
    for (const [x, y] of [[me, you], [you, me]]) for (const [k, v] of x.known) if (v.owner !== y.index && !y.known.has(k)) y.known.set(k, v);
    m._notifyAll(`${m.players[o.from].name} and ${m.players[o.to].name} are now allies`, 'info');
    this.changed();
    return { ok: true };
  }

  // The payment changes hands: resources first, then every unit under its new flag.
  _settle(o) {
    const m = this.m, from = m.players[o.from], to = m.players[o.to];
    let units = o.units.filter((id) => this.giftable(m.get(id), o.from));
    if (o.want) {
      // asked for by type: the healthiest ones go
      units = [];
      for (const [defId, n] of Object.entries(o.want)) {
        const have = [...m.entities.values()].filter((e) => e.defId === defId && this.giftable(e, o.from)).sort((a, b) => b.hp / b.maxHp - a.hp / a.maxHp);
        if (have.length < n) return { ok: false, reason: `Not enough units: ${m.unitDef(defId).name}` };
        units.push(...have.slice(0, n).map((e) => e.id));
      }
    } else if (units.length < o.units.length) return { ok: false, gone: true, reason: 'Some of the offered units are gone' };
    if (!m.canAfford(from, o.res)) return { ok: false, gone: !o.want, reason: `Not enough ${m.missing(from, o.res)}` };
    const room = m.maxUnits - m.unitCount(o.to);
    if (units.length > room) return { ok: false, reason: `No room for the units: the limit is ${m.maxUnits}` };
    for (const [k, v] of Object.entries(o.res)) { from.stocks[k] -= v; to.stocks[k] = (to.stocks[k] || 0) + v; }
    for (const id of units) m.transferUnit(m.get(id), o.to);
    if (units.length) {
      this._tell(o.to, `${units.length} unit${units.length > 1 ? 's' : ''} from ${from.name} joined our forces`, 'good', 'gift');
      this._tell(o.from, `${units.length} unit${units.length > 1 ? 's' : ''} now fight${units.length > 1 ? '' : 's'} under the flag of ${to.name}`, 'info', 'gift');
    }
    return { ok: true };
  }

  withdraw(seat, id) {
    const o = this.offers.find((x) => x.id === id && (x.from === seat || x.to === seat));
    if (!o) return { ok: false };
    this._drop(o);
    this._tell(o.from === seat ? o.to : o.from, `${this.m.players[seat].name} withdrew the offer`, 'info', 'offer-no');
    return { ok: true };
  }

  _drop(o) { this.offers = this.offers.filter((x) => x !== o); this.changed(); }

  // ------------------------------------------------------------ the end of an alliance
  break(seat) {
    const m = this.m, p = this.pactOf(seat);
    if (!p) return { ok: false };
    if (p.kind === 'guard' && seat === p.b && m.time < p.lock) {
      return { ok: false, reason: `You were paid to protect them: you can leave in ${Math.ceil((p.lock - m.time) / 60)} min` };
    }
    const other = p.a === seat ? p.b : p.a;
    this._end(p);
    m._notifyAll(`${m.players[seat].name} broke the alliance with ${m.players[other].name}. Truce for ${ALLIANCE.truce} s`, 'alert');
    return { ok: true };
  }

  _end(p, truce = true) {
    this.pacts = this.pacts.filter((x) => x !== p);
    if (truce) this.truces.push({ a: p.a, b: p.b, until: this.m.time + ALLIANCE.truce });
    this._index();
    this.changed();
  }

  // Both sides drop the orders they had against each other.
  _cease(a, b) {
    const m = this.m, other = (e) => (e.owner === a ? b : e.owner === b ? a : null);
    for (const e of m.entities.values()) {
      const o = other(e);
      if (o == null) continue;
      const hits = (id) => id != null && m.get(id)?.owner === o;
      if (hits(e.targetId)) e.targetId = null;
      for (const w of e.weapons || []) { if (hits(w.tid)) w.tid = null; if (w.tids) w.tids = w.tids.filter((id) => !hits(id)); }
      if (hits(e.order?.targetId)) { e.order = null; e.path = null; }
      if (hits(e.resume?.targetId)) e.resume = null;
    }
  }

  // Who hurts whom: decides who took a nation down together.
  hurt(victim, by, amount) {
    if (by == null || by === victim) return;
    let list = this.damage.get(victim);
    if (!list) this.damage.set(victim, list = new Map());
    const d = list.get(by) || { sum: 0, last: 0 };
    d.sum += amount; d.last = this.m.time;
    list.set(by, d);
  }

  // Called by the match when a nation is out, before it looks for a winner.
  fallen(index) {
    const m = this.m, name = (i) => m.players[i].name;
    this.offers = this.offers.filter((o) => o.from !== index && o.to !== index && o.target !== index);
    this.hints = this.hints.filter((h) => h.a !== index && h.b !== index);
    this.truces = this.truces.filter((t) => t.a !== index && t.b !== index);
    const own = this.pactOf(index);
    if (own) this._end(own, false);
    for (const p of [...this.pacts]) {
      if (p.kind !== 'target' || p.target !== index) continue;
      this._end(p);
      m._notifyAll(`${name(index)} is down: the alliance of ${name(p.a)} and ${name(p.b)} has done its job. Truce for ${ALLIANCE.truce} s`, 'alert');
    }
    // with two nations left only a team of two may stay together
    if (this.living().length === 2) {
      for (const p of [...this.pacts]) if (p.kind === 'guard') { this._end(p); m._notifyAll(`Only two nations are left: the protection deal is over. Truce for ${ALLIANCE.truce} s`, 'alert'); }
    } else if (this.living().length >= ALLIANCE.minNations) {
      // two free players who took it down together could team up
      const top = [...(this.damage.get(index) || [])].filter(([i, d]) => m.players[i].alive && !m.players[i].ai && !this.pactOf(i) && m.time - d.last < 300).sort((x, y) => y[1].sum - x[1].sum).slice(0, 2);
      if (top.length === 2 && top[1][1].sum > 0.2 * top[0][1].sum) {
        const [a, b] = [top[0][0], top[1][0]];
        this.hints.push({ a, b, foe: index, until: m.time + ALLIANCE.hintTime });
        for (const [x, y] of [[a, b], [b, a]]) this._tell(x, `You took down ${m.players[index].nation.name} together with ${name(y)}. Team up?`, 'good', 'hint');
      }
    }
    this.damage.delete(index);
    this._index();
    this.changed();
  }

  // The nations that win if `alive` are the only ones left.
  winners(alive) {
    if (alive.length === 1) return alive;
    if (alive.length === 2 && this.pacts.some((p) => p.kind === 'team' && [p.a, p.b].every((i) => alive.some((q) => q.index === i)))) return alive;
    return null;
  }

  update() {
    const t = this.m.time;
    const late = this.offers.filter((o) => o.until < t);
    if (late.length) {
      this.offers = this.offers.filter((o) => o.until >= t);
      for (const o of late) for (const s of [o.from, o.to]) this._tell(s, `The alliance offer between you and ${this.m.players[s === o.from ? o.to : o.from].name} ran out`, 'info', 'offer-no');
      this.changed();
    }
    if (this.truces.some((x) => x.until < t) || this.hints.some((x) => x.until < t)) {
      this.truces = this.truces.filter((x) => x.until >= t);
      this.hints = this.hints.filter((x) => x.until >= t);
      this._index();
      this.changed();
    }
  }

  // ------------------------------------------------------------ copies: saved matches and snapshots
  _tell(seat, text, kind, key) { this.m._notify(seat, text, kind, `ally-${key}`, null, 0); }
  changed() { this.m.dispatchEvent(new Event('diplomacy')); }

  save() {
    if (!this.pacts.length && !this.offers.length && !this.truces.length) return null;
    return { n: this.lastId, pacts: this.pacts, offers: this.offers, truces: this.truces };
  }

  load(d) {
    if (!d) return;
    this.lastId = d.n || 0;
    this.pacts = d.pacts || [];
    this.offers = d.offers || [];
    this.truces = d.truces || [];
    this._index();
  }

  // What one player may know: every alliance, but only their own offers.
  view(seat) {
    const o = this.offers.filter((x) => x.from === seat || x.to === seat), h = this.hints.filter((x) => x.a === seat || x.b === seat);
    if (!this.pacts.length && !o.length && !this.truces.length && !h.length) return 0;
    return { p: this.pacts, o, t: this.truces, h };
  }

  show(v) {
    const sig = v ? JSON.stringify(v) : '';
    if (sig === this.sig) return;
    this.sig = sig;
    this.pacts = v?.p || []; this.offers = v?.o || []; this.truces = v?.t || []; this.hints = v?.h || [];
    this._index();
    this.changed();
  }
}

// The alliances panel (handshake button): choose a player, choose the kind of
// alliance, put resources or units on the table, and answer offers.

import { icon, esc } from './icons.js';
import { STOCKS, formatCost } from '../data/resources.js';
import { UNITS } from '../data/units.js';
import { ALLIANCE, GOODS } from '../game/diplomacy.js';

const name = (p) => `<span translate="no">${esc(p.name)}</span>`;
const left = (sec) => { const s = Math.max(0, Math.ceil(sec)); return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s} s`; };
const KINDS = {
  target: { icon: 'target', title: 'Take down one opponent together', text: 'The alliance ends by itself when that nation has fallen.' },
  team: { icon: 'handshake', title: 'A team of two', text: 'It lasts until one of you breaks it. If you are the last two standing, you win together.' },
  guard: { icon: 'stability', title: 'Pay for protection', text: 'Offer resources or units. The other player can accept, make a counter offer or reject.' },
};
const fresh = () => ({ to: null, kind: null, target: null, tab: 'res', res: {}, picks: {}, type: null, want: {}, counter: null });

export class AllyPanel {
  constructor(hud) {
    this.hud = hud;
    this.m = hud.m;
    this.s = fresh();
    this._change = () => { this._tidy(); if (this.el) this.render(); this.hud.renderOffer?.(); };
    this.m.addEventListener('diplomacy', this._change);
  }

  get dip() { return this.m.dip; }
  get seat() { return this.m.local.index; }
  waiting() { return this.m.local.alive ? this.dip.inbox(this.seat).length : 0; }

  dispose() { this.close(); this.m.removeEventListener('diplomacy', this._change); }
  open(el, close) { this.el = el; this.closeBtn = close; this.sig = null; el.classList.add('tall'); this._listen(el); this._tidy(); this.render(); }
  close() { if (!this.el) return; this.el.classList.remove('tall'); this.el.removeEventListener('change', this._input); this.el.removeEventListener('input', this._input); this.el = null; }

  _listen(el) {
    this._input = (e) => {
      const k = e.target.dataset?.good;
      if (!k) return;
      const max = this._max(k), v = Math.max(0, Math.min(max, Math.floor(Number(e.target.value) || 0)));
      this.s.res[k] = v;
      if (e.type === 'change') { e.target.value = v; this.render(); }
      this._foot();
    };
    el.addEventListener('change', this._input);
    el.addEventListener('input', this._input);
  }

  // A choice that is no longer possible starts over.
  _tidy() {
    const s = this.s, P = this.m.players;
    if (s.counter != null && !this.dip.inbox(this.seat).some((o) => o.id === s.counter)) this.s = fresh();
    else if (s.counter == null && s.to != null && this.dip.blocked(this.seat, s.to)) this.s = fresh();
    else if (s.target != null && !P[s.target].alive) s.target = null;
  }

  // Units that can change hands, by type.
  _stock() {
    const by = {};
    for (const e of this.m.entities.values()) if (this.dip.giftable(e, this.seat)) (by[e.defId] ||= []).push(e);
    for (const list of Object.values(by)) list.sort((a, b) => b.hp / b.maxHp - a.hp / a.maxHp || a.id - b.id);
    return by;
  }

  _asking() { const o = this.dip.offers.find((x) => x.id === this.s.counter); return !!o && o.to === this.seat; } // we are the one asked to protect
  _max(k) { return this._asking() ? 1e6 : Math.floor(this.m.local.stocks[k] || 0); }

  act(d) {
    const s = this.s, m = this.m, say = (r, ok) => { if (r?.ok === false) { if (r.reason) this.hud.toast({ text: r.reason, kind: 'warn' }); return false; } if (ok) this.hud.toast({ text: ok, kind: 'good' }); return true; };
    switch (d.v) {
      case 'who': s.to = +d.i; s.kind = null; break;
      case 'kind': s.kind = d.k; break;
      case 'back': if (s.counter != null) this.s = fresh(); else if (s.kind) s.kind = null; else s.to = null; break;
      case 'target': s.target = +d.i; break;
      case 'tab': s.tab = d.k; break;
      case 'step': { const step = GOODS[d.k] * +d.n; s.res[d.k] = Math.max(0, Math.min(this._max(d.k), (s.res[d.k] || 0) + step)); break; }
      case 'type': {
        s.type = s.type === d.k ? null : d.k;
        if (s.type && !this._asking() && !s.picks[d.k]) s.picks[d.k] = { n: 1, ids: [] };
        break;
      }
      case 'count': {
        if (this._asking()) { s.want[d.k] = Math.max(0, Math.min(ALLIANCE.maxUnits, (s.want[d.k] || 0) + +d.n)); break; }
        const p = s.picks[d.k], have = this._stock()[d.k]?.length || 0;
        p.n = Math.max(0, Math.min(have, ALLIANCE.maxUnits, p.n + +d.n));
        p.ids = p.ids.slice(0, p.n);
        break;
      }
      case 'pick': {
        const p = s.picks[d.k], id = +d.i;
        if (p.ids.includes(id)) p.ids = p.ids.filter((x) => x !== id);
        else if (p.ids.length < p.n) p.ids.push(id);
        break;
      }
      case 'send': this._send(); return;
      case 'yes': say(m.allyAnswer(this.seat, +d.i, 'accept')); return;
      case 'no': say(m.allyAnswer(this.seat, +d.i, 'reject')); return;
      case 'counter': {
        const o = this.dip.offers.find((x) => x.id === +d.i);
        if (!o) return;
        this.s = { ...fresh(), counter: o.id, res: { ...o.res } };
        if (o.to === this.seat) { this.s.want = o.want ? { ...o.want } : this._types(o.units); } else {
          const have = this._stock();
          for (const [k, n] of Object.entries(o.want || this._types(o.units))) { const c = Math.min(n, have[k]?.length || 0); if (c) this.s.picks[k] = { n: c, ids: have[k].slice(0, c).map((e) => e.id) }; }
        }
        break;
      }
      case 'withdraw': say(m.allyWithdraw(this.seat, +d.i)); return;
      case 'break': this.asking = !this.asking; break;
      case 'break-yes': this.asking = false; say(m.allyBreak(this.seat)); return;
      case 'hint': say(m.allyOffer(this.seat, { to: +d.i, kind: 'team' })); return;
      case 'chat': this.hud.openTalk('ally'); return;
    }
    this.render();
  }

  _types(ids) { const by = {}; for (const id of ids) { const e = this.m.get(id); if (e) by[e.defId] = (by[e.defId] || 0) + 1; } return by; }

  _spec() {
    const s = this.s, res = Object.fromEntries(Object.entries(s.res).filter(([, v]) => v > 0));
    if (this._asking()) return { res, want: Object.fromEntries(Object.entries(s.want).filter(([, v]) => v > 0)) };
    return { res, units: Object.values(s.picks).flatMap((p) => p.ids) };
  }

  // What is missing before the offer can go out.
  _missing() {
    const s = this.s;
    if (s.kind === 'target' && s.target == null) return 'Choose the opponent';
    if (s.kind === 'target' || s.kind === 'team') return '';
    const open = Object.entries(s.picks).find(([, p]) => p.ids.length < p.n);
    if (open && !this._asking()) return `Pick ${open[1].n - open[1].ids.length} more: ${UNITS[open[0]].name}`;
    const spec = this._spec();
    return Object.keys(spec.res).length || spec.units?.length || Object.keys(spec.want || {}).length ? '' : 'Add resources or units';
  }

  _send() {
    if (this._missing()) return;
    const s = this.s, m = this.m, spec = this._spec();
    const r = s.counter != null ? m.allyAnswer(this.seat, s.counter, spec) : m.allyOffer(this.seat, { to: s.to, kind: s.kind, target: s.target, ...(s.kind === 'guard' ? spec : {}) });
    if (r?.ok === false) { if (r.reason) this.hud.toast({ text: r.reason, kind: 'warn' }); return; }
    this.s = fresh();
    if (this.el) this.render();
  }

  // ------------------------------------------------------------ drawing
  tick() {
    // countdowns, without touching a form somebody is filling in
    if (!this.el) return;
    for (const el of this.el.querySelectorAll('[data-until]')) { const t = left(+el.dataset.until - this.m.time); if (el.textContent !== t) el.textContent = t; }
    const p = this.dip.pactOf(this.seat), lock = p?.kind === 'guard' && p.b === this.seat && this.m.time < p.lock;
    if (!!lock !== !!this.lockShown || (this.s.kind == null && this.s.counter == null && this.sig !== this._sig())) this.render();
  }

  _sig() { return JSON.stringify([this.m.players.map((p) => p.alive), this.dip.sig, this.dip.lastId]); }

  render() {
    if (!this.el) return;
    this.sig = this._sig();
    const el = this.el, m = this.m, me = m.local, dip = this.dip, s = this.s, top = el.scrollTop;
    const pact = dip.pactOf(this.seat);
    this.lockShown = pact?.kind === 'guard' && pact.b === this.seat && m.time < pact.lock;
    const head = `<div class="side-head">${icon('handshake')}<div><b>Alliances</b><small>One ally at a time</small></div>${this.closeBtn}</div>`;
    let body = '';
    if (!me.alive) body = '<p class="empty">Your nation has fallen. Alliances are for nations still in the battle.</p>';
    else if (s.counter != null) body = this._builder();
    else {
      const inbox = dip.inbox(this.seat), sent = dip.sent(this.seat);
      body += inbox.map((o) => this._offer(o)).join('');
      if (pact) body += this._pact(pact);
      body += sent.map((o) => { const you = m.players[o.from === this.seat ? o.to : o.from]; return `<div class="deal wait"><div class="who"><img class="flag sm" alt="" src="${you.flag.url}"><div><b>${name(you)}</b><small>Waiting for the answer · <span data-until="${o.until}">${left(o.until - m.time)}</span></small></div><button class="chip" data-act="ally" data-v="withdraw" data-i="${o.id}">Withdraw</button></div></div>`; }).join('');
      if (!pact) {
        const no = dip.blocked(this.seat);
        const hint = dip.hints.find((h) => h.a === this.seat || h.b === this.seat);
        if (hint && !no) { const you = m.players[hint.a === this.seat ? hint.b : hint.a]; body += `<div class="deal"><p>You took down <b>${esc(m.players[hint.foe].nation.name)}</b> together with ${name(you)}.</p><button class="btn primary" data-act="ally" data-v="hint" data-i="${you.index}">${icon('handshake')} Offer a team of two</button></div>`; }
        body += no ? `<p class="empty">${esc(no)}.</p>` : s.to == null ? this._who() : !s.kind ? this._kinds() : this._builder();
      }
      if (!pact && s.to == null) body += '<p class="note">Allies share what they see and cannot attack each other. Their air defence covers both nations, and they get a secret chat.</p>';
    }
    el.innerHTML = head + body;
    el.scrollTop = top;
  }

  _who() {
    const m = this.m;
    return `<h4 class="sub">1. Choose a player</h4><div class="who-list">${m.players.filter((p) => p !== m.local && p.alive && !p.ai).map((p) => {
      const a = this.dip.allyOf(p.index);
      return `<button class="who" data-act="ally" data-v="who" data-i="${p.index}" ${a != null ? 'disabled' : ''}><img class="flag sm" alt="" src="${p.flag.url}"><div><b>${name(p)}</b><small>${esc(p.nation.name)}${a != null ? ` · Allied with ${name(m.players[a])}` : ''}</small></div></button>`;
    }).join('')}</div>`;
  }

  _chosen() {
    const s = this.s, p = this.m.players[s.to];
    return `<div class="deal head"><div class="who"><img class="flag sm" alt="" src="${p.flag.url}"><div><b>${name(p)}</b><small>${esc(p.nation.name)}</small></div><button class="chip" data-act="ally" data-v="back">${icon('back')} Back</button></div></div>`;
  }

  _kinds() {
    return `${this._chosen()}<h4 class="sub">2. Choose the kind of alliance</h4><div class="who-list">${Object.entries(KINDS).map(([k, d]) => {
      const off = k === 'target' && !this._targets().length;
      return `<button class="who kind" data-act="ally" data-v="kind" data-k="${k}" ${off ? 'disabled' : ''}>${icon(d.icon)}<div><b>${d.title}</b><small>${d.text}</small></div></button>`;
    }).join('')}</div>`;
  }

  _targets() { return this.m.players.filter((p) => p.alive && p.index !== this.seat && p.index !== this.s.to); }

  _builder() {
    const s = this.s, m = this.m, asking = this._asking();
    const miss = this._missing();
    let mid = '';
    if (s.counter == null) mid += this._chosen();
    else {
      const o = this.dip.offers.find((x) => x.id === s.counter), you = m.players[o.from === this.seat ? o.to : o.from];
      mid += `<div class="deal head"><div class="who"><img class="flag sm" alt="" src="${you.flag.url}"><div><b>${name(you)}</b><small>${asking ? 'Your price for protecting them' : 'What you pay for protection'}</small></div><button class="chip" data-act="ally" data-v="back">${icon('back')} Back</button></div></div>`;
    }
    if (s.kind === 'target') {
      mid += `<h4 class="sub">3. Which opponent?</h4><div class="who-list">${this._targets().map((p) => `<button class="who ${s.target === p.index ? 'on' : ''}" data-act="ally" data-v="target" data-i="${p.index}"><img class="flag sm" alt="" src="${p.flag.url}"><div><b>${name(p)}</b><small>${esc(p.nation.name)}</small></div>${s.target === p.index ? icon('check') : ''}</button>`).join('')}</div>`;
    } else if (s.kind === 'team') mid += `<p>${KINDS.team.text}</p>`;
    else {
      mid += `<div class="seg talk-tabs"><button class="${s.tab === 'res' ? 'on' : ''}" data-act="ally" data-v="tab" data-k="res">${icon('treasury')} Resources</button><button class="${s.tab === 'units' ? 'on' : ''}" data-act="ally" data-v="tab" data-k="units">${icon('army')} Units</button></div>`;
      mid += s.tab === 'res' ? this._goods() : asking ? this._wants() : this._units();
      mid += `<div class="deal sum" id="allySum">${this._summary()}</div>`;
      if (s.counter == null) mid += `<p class="note">They keep the payment. Paid protectors are bound for ${ALLIANCE.guardTime / 60} minutes; you can leave at any time.</p>`;
    }
    return `${mid}<div class="row tight"><button class="btn primary" id="allySend" data-act="ally" data-v="send" ${miss ? 'disabled' : ''}>${icon('check')} ${s.counter != null ? 'Send the counter offer' : 'Confirm and send'}</button></div><p class="note" id="allyMiss" ${miss ? '' : 'hidden'}>${esc(miss)}</p>`;
  }

  _summary() {
    const spec = this._spec(), by = spec.want || this._types(spec.units || []);
    const bits = [formatCost(spec.res), ...Object.entries(by).map(([k, n]) => `${n} × ${UNITS[k].name}`)].filter(Boolean);
    return `<small>${this._asking() ? 'They pay' : 'You pay'}</small><b>${bits.length ? bits.map(esc).join(' · ') : 'Nothing yet'}</b>`;
  }

  _foot() {
    const sum = this.el.querySelector('#allySum'), miss = this._missing(), b = this.el.querySelector('#allySend'), n = this.el.querySelector('#allyMiss');
    if (sum) sum.innerHTML = this._summary();
    if (b) b.disabled = !!miss;
    if (n) { n.textContent = miss; n.hidden = !miss; }
  }

  _goods() {
    const s = this.s, me = this.m.local, asking = this._asking();
    return `<div class="goods">${STOCKS.filter((x) => GOODS[x.id] && (asking ? !x.strategic || s.res[x.id] : !x.strategic || me.stocks[x.id] >= 1)).map((x) => {
      const v = s.res[x.id] || 0, max = this._max(x.id);
      return `<div>${icon(x.id)}<span><b>${esc(x.name)}</b>${asking ? '' : `<small>You have ${max.toLocaleString('en-US')}</small>`}</span>
        <button class="ibtn" data-act="ally" data-v="step" data-k="${x.id}" data-n="-1" ${v <= 0 ? 'disabled' : ''} aria-label="Less">−</button>
        <input type="number" inputmode="numeric" min="0" max="${max}" step="1" data-good="${x.id}" value="${v}" aria-label="${esc(x.name)}">
        <button class="ibtn" data-act="ally" data-v="step" data-k="${x.id}" data-n="1" ${v >= max ? 'disabled' : ''} aria-label="More">+</button></div>`;
    }).join('')}</div>`;
  }

  _units() {
    const s = this.s, by = this._stock(), types = Object.keys(by).sort((a, b) => UNITS[a].name.localeCompare(UNITS[b].name));
    if (!types.length) return '<p class="empty">You have no units to offer.</p>';
    let out = `<h4 class="sub">Which type?</h4><div class="chips">${types.map((k) => `<button class="chip ${s.type === k ? 'on' : ''}" data-act="ally" data-v="type" data-k="${k}">${icon(k)} ${esc(UNITS[k].name)} <b>${s.picks[k]?.ids.length ? `${s.picks[k].ids.length}/` : ''}${by[k].length}</b></button>`).join('')}</div>`;
    const t = s.type, p = t && s.picks[t];
    if (p && by[t]) {
      p.ids = p.ids.filter((id) => by[t].some((e) => e.id === id));
      out += `<div class="howmany"><span>How many?</span><button class="ibtn" data-act="ally" data-v="count" data-k="${t}" data-n="-1" aria-label="Less">−</button><b>${p.n}</b><button class="ibtn" data-act="ally" data-v="count" data-k="${t}" data-n="1" ${p.n >= by[t].length ? 'disabled' : ''} aria-label="More">+</button></div>
        <h4 class="sub">Pick them one by one <small>${p.ids.length} of ${p.n}</small></h4>
        <div class="picks">${by[t].map((e, i) => { const on = p.ids.includes(e.id); return `<button class="pick ${on ? 'on' : ''}" data-act="ally" data-v="pick" data-k="${t}" data-i="${e.id}" ${!on && p.ids.length >= p.n ? 'disabled' : ''}>${icon(t)}<span>#${i + 1}</span><i class="hpbar"><i style="width:${Math.round((e.hp / e.maxHp) * 100)}%"></i></i><small>${Math.round((e.hp / e.maxHp) * 100)}%</small></button>`; }).join('')}</div>`;
    }
    return out;
  }

  // Asking a price in units: how many of which type.
  _wants() {
    const s = this.s, types = Object.keys(UNITS).filter((k) => UNITS[k].cost);
    const shown = types.filter((k) => s.want[k] || s.type === k);
    return `<h4 class="sub">Which units do you want?</h4><div class="chips">${types.map((k) => `<button class="chip ${s.type === k || s.want[k] ? 'on' : ''}" data-act="ally" data-v="type" data-k="${k}">${icon(k)} ${esc(UNITS[k].name)}</button>`).join('')}</div>
      ${shown.map((k) => `<div class="howmany"><span>${esc(UNITS[k].name)}</span><button class="ibtn" data-act="ally" data-v="count" data-k="${k}" data-n="-1" ${s.want[k] ? '' : 'disabled'} aria-label="Less">−</button><b>${s.want[k] || 0}</b><button class="ibtn" data-act="ally" data-v="count" data-k="${k}" data-n="1" aria-label="More">+</button></div>`).join('')}`;
  }

  // An offer waiting for our answer.
  _offer(o) {
    const m = this.m, you = m.players[o.from === this.seat ? o.to : o.from], by = o.want || this._types(o.units);
    const pay = [formatCost(o.res), ...Object.entries(by).map(([k, n]) => `${n} × ${UNITS[k].name}`)].filter(Boolean).map(esc).join(' · ');
    const protect = o.to === this.seat;
    const what = o.kind === 'target' ? `<p>Wants to take down <b>${esc(m.players[o.target].nation.name)}</b> (${name(m.players[o.target])}) together with you. ${KINDS.target.text}</p>`
      : o.kind === 'team' ? `<p>Wants to form a team of two with you. ${KINDS.team.text}</p>`
        : `<p>${protect ? 'Asks for your protection and pays:' : 'Protects you if you pay:'}</p><p class="pay">${pay}</p>${protect ? `<p class="note">If you accept, you are bound to protect them for ${ALLIANCE.guardTime / 60} minutes.</p>` : ''}`;
    return `<div class="deal in"><div class="who"><img class="flag sm" alt="" src="${you.flag.url}"><div><b>${name(you)}</b><small>${o.round > 1 ? 'Counter offer' : KINDS[o.kind].title} · <span data-until="${o.until}">${left(o.until - m.time)}</span></small></div></div>${what}
      <div class="row tight"><button class="btn primary" data-act="ally" data-v="yes" data-i="${o.id}">${icon('check')} Accept</button>
      ${o.kind === 'guard' ? `<button class="btn" data-act="ally" data-v="counter" data-i="${o.id}">Counter offer</button>` : ''}
      <button class="btn ghost" data-act="ally" data-v="no" data-i="${o.id}">Reject</button></div></div>`;
  }

  _pact(p) {
    const m = this.m, you = m.players[p.a === this.seat ? p.b : p.a];
    const text = p.kind === 'target' ? `Together against <b>${esc(m.players[p.target].nation.name)}</b>. ${KINDS.target.text}` : p.kind === 'team' ? KINDS.team.text : p.b === this.seat ? 'They paid you: protect them.' : 'They protect you.';
    return `<div class="deal pact"><div class="who"><img class="flag" alt="" src="${you.flag.url}"><div><b>${name(you)}</b><small>${esc(you.nation.name)} · Your ally</small></div></div><p>${text}</p>
      <div class="row tight"><button class="btn" data-act="ally" data-v="chat">${icon('chat')} Secret chat</button>
      ${this.lockShown ? `<span class="note">You can leave in <span data-until="${p.lock}">${left(p.lock - m.time)}</span></span>` : `<button class="btn ghost" data-act="ally" data-v="break">Break the alliance</button>`}</div>
      ${this.asking && !this.lockShown ? `<p class="alert">Break the alliance now? After a truce of ${ALLIANCE.truce} seconds you can attack each other again.</p><div class="row tight"><button class="btn ghost" data-act="ally" data-v="break">Keep it</button><button class="btn danger" data-act="ally" data-v="break-yes">Break it</button></div>` : ''}</div>`;
  }
}

// Chat between Rivals players. Messages go through the game server, which
// translates them into the profile language of every reader (server/Code.gs)
// and hands a private message only to the two allies it belongs to: it never
// passes through the host's browser. New messages arrive with the relay's
// answers (net/link.js).

import { api } from './api.js';
import { currentLang } from '../i18n.js';

// Ready-made phrases: sent as a key, so every player reads them in their own
// language without a translation.
export const QUICK = {
  hello: 'Hello, commanders!',
  help: 'I need help!',
  attack: 'Let us attack together',
  peace: 'Let us make an alliance',
  hold: 'Hold your position',
  ready: 'I am ready',
  thanks: 'Thank you!',
  gg: 'Good game!',
};
export const MAX_TEXT = 240;

export class Chat extends EventTarget {
  constructor({ link, match }) {
    super();
    this.link = link;
    this.m = match;
    this.seat = match.local.index;
    this.list = [];      // { q, from, to, at, text, tr, failed, quick, mine, state: 'sending' | 'error' | undefined }
    this.held = [];      // private messages from someone who is not our ally (yet, as far as we know)
    this.unread = { all: 0, ally: 0 };
    this.watching = null; // the tab on screen: 'all' or 'ally'
    this.n = 0;
    link.chat = { after: 0, lang: currentLang };
    link.addEventListener('chat', (e) => this._in(e.detail));
    match.addEventListener('diplomacy', () => this._release());
  }

  ally() { const a = this.m.dip.allyOf(this.seat); return a == null ? null : this.m.players[a]; }
  // Only living allies whisper; a fallen player may still talk to everyone.
  canWhisper() { return this.m.local.alive && !!this.ally(); }

  of(tab) { return this.list.filter((x) => (tab === 'ally' ? x.to >= 0 : x.to < 0)); }

  _in({ list, now }) {
    const fresh = [];
    for (const m of list) {
      if (m.q > this.link.chat.after) this.link.chat.after = m.q;
      if (this.list.some((x) => x.q === m.q)) continue;
      const item = { q: m.q, from: m.f, to: m.to, at: Date.now() - Math.max(0, now - m.at), text: m.t || '', tr: m.x || null, failed: !!m.e, quick: m.k || null, mine: m.f === this.seat };
      if (item.mine) { const sent = this.list.find((x) => x.mine && !x.q && x.to === item.to && x.text === item.text && x.quick === item.quick); if (sent) { sent.q = item.q; sent.at = item.at; sent.state = undefined; continue; } }
      if (item.to >= 0 && !item.mine && !this._trusted(item)) { this.held.push({ item, until: Date.now() + 30000 }); continue; }
      fresh.push(item);
    }
    this._add(fresh);
  }

  _trusted(item) { return this.m.dip.allied(item.from, this.seat) && this.m.players[item.from]?.alive; }

  _release() {
    const ok = this.held.filter((h) => this._trusted(h.item)).map((h) => h.item);
    this.held = this.held.filter((h) => !ok.includes(h.item) && h.until > Date.now());
    this._add(ok);
    this.dispatchEvent(new Event('change'));
  }

  _add(items) {
    if (!items.length) return;
    this.list.push(...items);
    this.list.sort((a, b) => (a.q || Infinity) - (b.q || Infinity));
    if (this.list.length > 200) this.list.splice(0, this.list.length - 200);
    for (const item of items) {
      const tab = item.to >= 0 ? 'ally' : 'all';
      if (item.mine) continue;
      // what was said before we (re)joined is history, not news
      const news = Date.now() - item.at < 45000;
      if (this.watching !== tab && news) this.unread[tab]++;
      if (news) this.dispatchEvent(new CustomEvent('message', { detail: { item, tab } }));
    }
    this.dispatchEvent(new Event('change'));
  }

  watch(tab) {
    this.watching = tab;
    if (tab) this.unread[tab] = 0;
    this.dispatchEvent(new Event('change'));
  }

  // tab: 'all' or 'ally'
  async send(tab, text, quick = null) {
    text = quick ? '' : String(text || '').trim().slice(0, MAX_TEXT);
    if (!text && !quick) return;
    if (tab === 'ally' && !this.canWhisper()) throw new Error('You have no ally to talk to in secret.');
    const item = { q: 0, from: this.seat, to: tab === 'ally' ? this.ally().index : -1, at: Date.now(), text, quick, mine: true, state: 'sending' };
    this._add([item]);
    try {
      const { code, seat, token } = this.link;
      const r = await api.call('chat', { code, seat, token, to: item.to, ...(quick ? { quick } : { text }) });
      if (!item.q) { item.q = r.q; item.state = undefined; }
      if (this.link.host) for (const p of this.link.peers) this.link.send(p, 'nudge', 0, true); else this.link.send(0, 'nudge', 0, true);
    } catch (err) {
      item.state = 'error';
      item.error = err.code === 'bad_request' && /Unknown request/.test(err.message) ? 'Chat needs the newest game server script.' : err.message;
    }
    this.dispatchEvent(new Event('change'));
  }

  retry(item) {
    this.list = this.list.filter((x) => x !== item);
    return this.send(item.to >= 0 ? 'ally' : 'all', item.text, item.quick);
  }
}

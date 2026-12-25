// The chat panel of a Rivals battle: everyone, or the ally in secret. Every
// message shows in the reader's profile language with the original below it.

import { icon, esc } from './icons.js';
import { QUICK, MAX_TEXT } from '../net/chat.js';
import { langInfo } from '../i18n.js';

const touch = matchMedia('(pointer: coarse)').matches;
const raw = 'translate="no" dir="auto"'; // written by people: the interface translator leaves it alone
const clock = (at) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

export class TalkPanel {
  constructor(hud, chat) {
    this.hud = hud;
    this.chat = chat;
    this.tab = 'all';
    this.draft = { all: '', ally: '' };
    this._change = () => { if (this.el) this.refresh(); };
    chat.addEventListener('change', this._change);
  }

  open(el, close) {
    this.el = el;
    if (this.tab === 'ally' && !this.chat.canWhisper()) this.tab = 'all';
    el.innerHTML = `<div class="side-head">${icon('chat')}<div><b>Chat</b><small>Translated into ${esc(langInfo().name)} for you</small></div>${close}</div>
      <div class="talk ${touch ? 'flip' : ''}">
        <div class="seg talk-tabs">
          <button data-act="talk" data-v="tab" data-tab="all">${icon('globe')} Everyone</button>
          <button data-act="talk" data-v="tab" data-tab="ally">${icon('handshake')} Secret: ally</button>
        </div>
        <p class="note" id="talkNote"></p>
        <div class="talk-list" id="talkList" aria-live="polite"></div>
        <div class="chips talk-quick">${Object.entries(QUICK).map(([k, v]) => `<button class="chip" data-act="talk" data-v="quick" data-k="${k}">${esc(v)}</button>`).join('')}</div>
        <form class="talk-say"><input id="talkIn" type="text" maxlength="${MAX_TEXT}" autocomplete="off" enterkeyhint="send" dir="auto" placeholder="Write a message" aria-label="Write a message"><button class="btn primary" type="submit">Send</button></form>
      </div>`;
    this.list = el.querySelector('#talkList');
    this.note = el.querySelector('#talkNote');
    this.input = el.querySelector('#talkIn');
    this.sig = null;
    el.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); this.say(this.input.value); });
    this.input.addEventListener('input', () => { this.draft[this.tab] = this.input.value; });
    this.input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') this.input.blur(); });
    this.show(this.tab);
    if (!touch) this.input.focus();
  }

  close() {
    if (!this.el) return;
    this.el = null;
    this.chat.watch(null);
  }

  dispose() { this.close(); this.chat.removeEventListener('change', this._change); }

  show(tab) {
    this.tab = tab;
    this.input.value = this.draft[tab];
    this.sig = null;
    this.chat.watch(tab); // also refreshes
  }

  act(d) {
    if (d.v === 'tab') this.show(d.tab);
    if (d.v === 'quick') this.say('', d.k);
    if (d.v === 'retry') { const x = this.chat.list[+d.i]; if (x) this.chat.retry(x); }
    if (d.v === 'orig') { const x = this.chat.list.find((y) => y.q === +d.i); if (x) { x.open = !x.open; this.sig = null; this.refresh(); } }
  }

  async say(text, quick = null) {
    if (!quick && !text.trim()) return;
    if (!quick) { this.draft[this.tab] = ''; this.input.value = ''; }
    try { await this.chat.send(this.tab, text, quick); } catch (err) { this.hud.toast({ text: err.message, kind: 'warn' }); }
  }

  refresh() {
    const c = this.chat, m = c.m, ally = c.ally(), whisper = c.canWhisper();
    if (this.tab === 'ally' && !whisper) { this.tab = 'all'; this.input.value = this.draft.all; c.watching = 'all'; c.unread.all = 0; }
    for (const b of this.el.querySelectorAll('[data-tab]')) {
      const n = c.unread[b.dataset.tab];
      b.classList.toggle('on', b.dataset.tab === this.tab);
      if (b.dataset.tab === 'ally') { b.disabled = !whisper; b.title = whisper ? '' : m.local.alive ? 'Make an alliance to talk in secret' : 'Spectators cannot chat in secret'; }
      b.querySelector('.badge')?.remove();
      if (n && b.dataset.tab !== this.tab) b.insertAdjacentHTML('beforeend', `<i class="badge">${n}</i>`);
    }
    const note = this.tab === 'ally' ? 'Only you and your ally can read this.' : m.local.alive ? '' : 'You are watching: everyone can read what you write.';
    if (this.note.textContent !== note) this.note.textContent = note;
    this.note.hidden = !note;

    const items = c.of(this.tab).slice(-60);
    const sig = `${this.tab}|${items.map((x) => `${x.q}${x.state || ''}${x.open ? 'o' : ''}`).join()}`;
    if (sig === this.sig) return;
    this.sig = sig;
    const near = this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 60;
    const html = items.map((x) => {
      const p = m.players[x.from];
      const body = x.quick ? `<p>${esc(QUICK[x.quick] || '…')}</p>` : `<p ${raw}>${esc(x.tr || x.text)}</p>`;
      const more = x.tr && !x.quick ? `<button class="orig" data-act="talk" data-v="orig" data-i="${x.q}">${x.open ? 'Hide the original' : 'Translated · show the original'}</button>${x.open ? `<p class="was" ${raw}>${esc(x.text)}</p>` : ''}`
        : x.failed ? '<small class="bad">Could not be translated right now</small>' : '';
      const state = x.state === 'sending' ? '<small>Sending…</small>' : x.state === 'error' ? `<small class="bad">${esc(x.error || 'Not sent.')}</small><button class="orig" data-act="talk" data-v="retry" data-i="${c.list.indexOf(x)}">Try again</button>` : '';
      return `<div class="msgline ${x.mine ? 'mine' : ''} ${x.to >= 0 ? 'ally' : ''}">
        <img class="flag sm" alt="" src="${p.flag.url}">
        <div><small><b translate="no">${esc(x.mine ? '' : p.name)}</b>${x.mine ? '<b>You</b>' : ''}${p.alive ? '' : ' <i>Spectator</i>'} <span>${clock(x.at)}</span></small>${body}${more}${state}</div></div>`;
    });
    if (touch) html.reverse();
    this.list.innerHTML = html.join('') || `<p class="empty">${this.tab === 'ally' ? 'Nothing yet. Plan your next move together.' : 'Nobody has written yet. Say hello!'}</p>`;
    if (!touch && (near || items[items.length - 1]?.mine)) this.list.scrollTop = this.list.scrollHeight;
  }
}

// The chat panel of a Rivals battle: everyone, or the ally in secret. Every
// message shows in the reader's profile language with the original below it.
// The third tab is the voice chat: the group room and private calls (net/voice.js).

import { icon, esc } from './icons.js';
import { QUICK, MAX_TEXT } from '../net/chat.js';
import { langInfo } from '../i18n.js';

const touch = matchMedia('(pointer: coarse)').matches;
const raw = 'translate="no" dir="auto"'; // written by people: the interface translator leaves it alone
const clock = (at) => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

const lasted = (since) => { const s = Math.max(0, Math.round((Date.now() - since) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

// The microphone: bold green and open, or bold red and crossed out.
export const micButton = (live, attrs, label) => `<button class="micbtn ${live ? 'on' : 'off'}" ${attrs} aria-pressed="${live}" aria-label="${label}" title="${label}">${icon(live ? 'mic' : 'micoff')}<i>${live ? 'ON' : 'OFF'}</i></button>`;

export class TalkPanel {
  constructor(hud, chat, voice) {
    this.hud = hud;
    this.chat = chat;
    this.voice = voice;
    this.tab = 'all';
    this.draft = { all: '', ally: '' };
    this._change = () => { if (this.el) this.refresh(); };
    chat.addEventListener('change', this._change);
    voice.addEventListener('change', this._change);
    this._loud = () => { if (this.el) for (const c of this.voiceEl.querySelectorAll('[data-seat]')) c.classList.toggle('loud', voice.speaking.has(+c.dataset.seat)); };
    voice.addEventListener('speaking', this._loud);
  }

  open(el, close) {
    this.el = el;
    if (this.tab === 'ally' && !this.chat.canWhisper()) this.tab = 'all';
    el.innerHTML = `<div class="side-head">${icon('chat')}<div><b>Chat</b><small>Translated into ${esc(langInfo().name)} for you</small></div>${close}</div>
      <div class="talk ${touch ? 'flip' : ''}">
        <div class="seg talk-tabs">
          <button data-act="talk" data-v="tab" data-tab="all">${icon('globe')} Everyone</button>
          <button data-act="talk" data-v="tab" data-tab="ally">${icon('handshake')} Secret: ally</button>
          <button data-act="talk" data-v="tab" data-tab="voice">${icon('mic')} Voice</button>
        </div>
        <div class="voice" id="talkVoice" hidden></div>
        <p class="note" id="talkNote"></p>
        <div class="talk-list" id="talkList" aria-live="polite"></div>
        <div class="chips talk-quick">${Object.entries(QUICK).map(([k, v]) => `<button class="chip" data-act="talk" data-v="quick" data-k="${k}">${esc(v)}</button>`).join('')}</div>
        <form class="talk-say"><input id="talkIn" type="text" maxlength="${MAX_TEXT}" autocomplete="off" enterkeyhint="send" dir="auto" placeholder="Write a message" aria-label="Write a message"><button class="btn primary" type="submit">Send</button></form>
      </div>`;
    this.list = el.querySelector('#talkList');
    this.note = el.querySelector('#talkNote');
    this.voiceEl = el.querySelector('#talkVoice');
    this.voiceSig = null;
    this.clock = setInterval(() => { const t = this.voiceEl.querySelector('#callTime'); if (t && this.voice.hold) t.textContent = lasted(this.voice.call.since); }, 500);
    this.input = el.querySelector('#talkIn');
    this.sig = null;
    el.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); this.say(this.input.value); });
    this.input.addEventListener('input', () => { this.draft[this.tab] = this.input.value; });
    this.input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Escape') this.input.blur(); });
    this.show(this.tab);
    if (!touch && this.tab !== 'voice') this.input.focus();
  }

  close() {
    if (!this.el) return;
    this.el = null;
    clearInterval(this.clock);
    this.chat.watch(null);
  }

  dispose() {
    this.close();
    this.chat.removeEventListener('change', this._change);
    this.voice.removeEventListener('change', this._change);
    this.voice.removeEventListener('speaking', this._loud);
  }

  show(tab) {
    this.tab = tab;
    this.input.value = this.draft[tab] || '';
    this.sig = null;
    this.chat.watch(tab === 'voice' ? null : tab); // also refreshes
    this.hud.renderVoice();
  }

  act(d) {
    if (d.v === 'tab') this.show(d.tab);
    if (d.v === 'quick') this.say('', d.k);
    if (d.v === 'mic') this.voice.toggle();
    if (d.v === 'leave') this.voice.leave();
    if (d.v === 'dial') this.voice.dial(+d.i);
    if (d.v === 'accept') this.voice.accept();
    if (d.v === 'decline') this.voice.decline();
    if (d.v === 'hangup') this.voice.hangUp();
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
    const talking = this.tab === 'voice';
    this.voiceEl.hidden = !talking;
    this.el.querySelector('.talk').classList.toggle('speak', talking);
    if (talking) { this.renderVoice(); return; }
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

  renderVoice() {
    const v = this.voice, m = this.chat.m, c = v.call, g = v.group;
    const face = (p) => `<img class="flag sm" alt="" src="${p.flag.url}"><span translate="no">${esc(p.name)}</span>`;
    let html = '';
    if (c) {
      const p = m.players[c.seat], who = `<b translate="no">${esc(p.name)}</b>`;
      if (c.state === 'on') {
        html += `<section class="vroom call" data-seat="${c.seat}">${micButton(c.live, 'data-act="talk" data-v="mic"', c.live ? 'Switch my microphone off' : 'Switch my microphone on')}
          <div>${who}<small>Private call <span id="callTime">${lasted(c.since)}</span></small><small>${v.peers.get(`${c.id}:${c.seat}`)?.state !== 'on' ? 'Connecting…' : c.theirs ? 'Only the two of you can hear this.' : 'Their microphone is off.'}</small></div>
          <button class="btn hang" data-act="talk" data-v="hangup">${icon('hangup')} Hang up</button></section>`;
      } else {
        html += `<section class="vroom call">${icon('phone')}<div>${who}<small>${c.state === 'out' ? 'Calling… waiting for an answer' : 'wants a private voice call with you'}</small></div>
          ${c.state === 'in' ? `<button class="btn pick" data-act="talk" data-v="accept">${icon('phone')} Accept</button><button class="btn hang" data-act="talk" data-v="decline">${icon('hangup')} Decline</button>` : `<button class="btn hang" data-act="talk" data-v="hangup">Cancel</button>`}</section>`;
      }
    }
    const status = v.hold ? 'On hold during your private call' : !g.on ? 'Off. Tap the microphone to join and talk to everyone.' : g.live ? 'Everyone in the group hears you.' : 'You hear the group. Your microphone is off.';
    html += `<section class="vroom">${micButton(g.on && g.live && !v.hold, `data-act="talk" data-v="${v.hold ? '' : 'mic'}" ${v.hold ? 'disabled' : ''}`, !g.on ? 'Join the group voice chat' : g.live ? 'Switch my microphone off' : 'Switch my microphone on')}
      <div><b>Group voice chat</b><small>${status}</small></div>${g.on ? '<button class="btn ghost" data-act="talk" data-v="leave">Leave</button>' : ''}</section>`;
    const folk = [...v.members.keys()].map((s) => m.players[s]);
    html += `<div class="chips vfolk">${folk.map((p) => { const x = v.members.get(p.index), bad = g.on && v.peers.get(`g:${p.index}`)?.state === 'blocked'; return `<span class="chip ${x.live ? 'live' : 'mute'}" data-seat="${p.index}" ${bad ? 'title="No voice connection with this player"' : ''}>${face(p)}${icon(bad ? 'alert' : x.live ? 'mic' : 'micoff')}</span>`; }).join('') || `<small>${g.on ? 'Nobody else is here yet.' : 'Nobody is in the group voice chat yet.'}</small>`}</div>`;
    const people = v.people();
    html += `<h4>Private voice call</h4><p class="note">The other player has to accept first. Nobody else can hear you.</p>
      <div class="chips">${people.map((p) => `<button class="chip dial" data-act="talk" data-v="dial" data-i="${p.index}" ${c || !v.canCall(p.index) ? 'disabled' : ''}>${face(p)}${icon('phone')}</button>`).join('')}</div>`;
    if (html === this.voiceSig) return;
    this.voiceSig = html;
    this.voiceEl.innerHTML = html;
    this._loud();
  }
}

// Voice between Rivals players: one group room for everyone, and private calls
// that the other player has to accept. The sound goes straight from browser to
// browser (WebRTC audio) and never touches the game server or the Sheet. Only
// the small set-up messages travel over the match link: a client gives them to
// the host, and the host passes them on with the true sender's seat.
//
// Nobody is ever connected without a tap: the microphone opens only when the
// player joins the group, makes a call or accepts one.

import { ICE, gather } from './link.js';

const RING = 45000;    // an unanswered call
const BEAT = 10000;    // "still here"
const GONE = 35000;    // nothing heard for this long: they left
const PATIENCE = 20000; // for one try to connect
const TRIES = 3;
const LOUD = 0.012;    // speech, not room noise
const uid = () => Math.random().toString(36).slice(2, 10);

export class Voice extends EventTarget {
  constructor({ link, match }) {
    super();
    this.link = link;
    this.m = match;
    this.seat = match.local.index;
    this.sid = uid();
    this.group = { on: false, live: false };
    this.members = new Map();  // seat -> { at, live, sid }: who is in the group room, me not included
    this.call = null;          // { id, seat, state: 'out' | 'in' | 'on', live, theirs, at, since }
    this.peers = new Map();    // `${room}:${seat}` -> connection; room = 'g' or the call's id
    this.mic = null;           // the microphone's track
    this.speaking = new Set(); // seats that are talking right now
    this.beat = 0;
    this._msg = (e) => this._message(e.detail);
    link.addEventListener('message', this._msg);
    this._bye = () => this._leaveAll();
    window.addEventListener('pagehide', this._bye);
    // a browser may hold back sound until the next tap
    this._wake = () => { for (const p of this.peers.values()) if (p.audio?.paused) p.audio.play().catch(() => {}); };
    window.addEventListener('pointerdown', this._wake);
    this.timer = setInterval(() => this._tick(), 130);
  }

  get supported() { return typeof RTCPeerConnection !== 'undefined'; }
  get hold() { return this.call?.state === 'on'; } // the group waits during a private call
  // What the big microphone shows: am I being heard?
  get live() { return this.hold ? this.call.live : this.group.on && this.group.live; }
  get busy() { return this.hold || this.group.on; }

  people() { return this.m.players.filter((p) => !p.ai && p.index !== this.seat); }
  canCall(seat) { const p = this.m.players[seat]; return !!p && !p.ai && seat !== this.seat && p.alive && this.m.local.alive; }

  // ------------------------------------------------------------ the microphone
  async _openMic() {
    if (this.mic?.readyState === 'live') return this.mic;
    this.asking ||= (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('none');
        const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        const t = s.getAudioTracks()[0];
        t.onended = () => { if (this.mic !== t) return; this.mic = null; this.group.live = false; if (this.call) this.call.live = false; this._say('The microphone was switched off.'); this._sync(); };
        if (this.gone) { t.stop(); return null; }
        this.mic = t;
        return t;
      } catch (err) {
        this._say(err.name === 'NotAllowedError' || err.name === 'SecurityError' ? 'Your browser blocks the microphone. Allow it for this page, then try again.' : 'No microphone was found on this device.');
        return null;
      }
    })().finally(() => { this.asking = null; });
    return this.asking;
  }

  // Sends the microphone only where the player is speaking, and lets go of it when it isn't needed.
  _sync() {
    if (this.mic && !this.group.on && !this.call) { this.mic.stop(); this.mic = null; }
    if (this.mic) this.mic.enabled = this.live;
    for (const p of this.peers.values()) {
      const talk = p.room === 'g' ? this.group.live && !this.hold : !!this.call?.live;
      const track = talk ? this.mic : null;
      if (p.tx && p.sent !== track) { p.sent = track; p.tx.sender.replaceTrack(track).catch(() => {}); }
      if (p.audio) p.audio.muted = p.room === 'g' && this.hold;
    }
    this._change();
  }

  // The big button: join, or switch my microphone on and off.
  async toggle() {
    if (!this.hold && !this.group.on) return this.join();
    const room = this.hold ? this.call : this.group;
    if (!room.live && !(await this._openMic())) return undefined;
    if (room !== (this.hold ? this.call : this.group)) return undefined; // it ended while the browser was asking
    room.live = !room.live;
    this._sync();
    return this._beat();
  }

  // ------------------------------------------------------------ the group
  async join() {
    if (this.group.on || !this.supported) { if (!this.supported) this._say('This browser has no voice chat.'); return; }
    this.group.on = true;
    this.group.live = false;
    this.sid = uid();
    this._change();
    const mic = await this._openMic(); // without one the player can still listen
    if (!this.group.on) { this._sync(); return; }
    this.group.live = !!mic;
    this._sync();
    this._beat();
    for (const seat of this.members.keys()) if (this.seat < seat) this._offer('g', seat);
  }

  leave() {
    if (!this.group.on) return;
    this.group = { on: false, live: false };
    this._tell(-1, 'out');
    for (const p of [...this.peers.values()]) if (p.room === 'g') this._drop(p);
    this._sync();
  }

  // ------------------------------------------------------------ private calls
  async dial(seat) {
    if (this.call || !this.canCall(seat)) return;
    if (!this.supported) { this._say('This browser has no voice chat.'); return; }
    const c = { id: uid(), seat, state: 'out', live: false, theirs: false, at: Date.now() };
    this.call = c;
    this._change();
    const mic = await this._openMic();
    if (this.call !== c) return;
    if (!mic) { this.call = null; this._sync(); return; }
    c.at = Date.now();
    this._tell(seat, 'ring', { id: c.id });
    this._sync();
  }

  async accept() {
    const c = this.call;
    if (c?.state !== 'in') return;
    c.state = 'on';
    c.since = c.at = Date.now();
    this._sync();
    const mic = await this._openMic();
    if (this.call !== c) { this._sync(); return; }
    c.live = !!mic;
    this._tell(c.seat, 'yes', { id: c.id, live: c.live });
    this._sync();
    this._beat();
  }

  decline() { if (this.call?.state === 'in') { this._tell(this.call.seat, 'no', { id: this.call.id }); this._end(); } }
  hangUp(why = '') { if (this.call) { this._tell(this.call.seat, 'bye', { id: this.call.id }); this._end(why); } }

  _end(why = '') {
    const c = this.call;
    this.call = null;
    for (const p of [...this.peers.values()]) if (p.room === c.id) this._drop(p);
    if (why) this._say(why);
    this._sync();
    if (this.group.on) this._beat(); // my microphone is open to the group again
  }

  _started() {
    const c = this.call;
    c.state = 'on';
    c.since = c.at = Date.now();
    c.live = !!this.mic;
    this._sync();
    this._beat();
    this._offer(c.id, c.seat); // the caller opens the connection
  }

  // ------------------------------------------------------------ messages
  _tell(to, k, d = {}) {
    if (this.link.host) { for (const s of to < 0 ? this.link.peers : [to]) this.link.send(s, 'voice', { f: 0, k, d }); } else this.link.send(0, 'voice', { t: to, k, d });
    this.link.poke();
  }

  _message({ from, kind, data }) {
    if (kind !== 'voice' || !data) return;
    if (!this.link.host) { this._heard(data.f, data.k, data.d || {}); return; }
    const { t, k, d } = data;
    for (const s of this.link.peers) if (s !== from && (t < 0 || t === s)) this.link.send(s, 'voice', { f: from, k, d });
    if (t < 0 || t === 0) this._heard(from, k, d || {});
    this.link.poke();
  }

  _heard(from, k, d) {
    const p = this.m.players[from], c = this.call;
    if (!p || p.ai || from === this.seat) return;
    const mine = c && c.seat === from && c.id === d.id;
    switch (k) {
      case 'in': {
        const known = this.members.get(from), fresh = !known || known.sid !== d.sid;
        this.members.set(from, { at: Date.now(), live: !!d.live, sid: d.sid });
        if (!fresh) { if (known.live !== !!d.live) this._change(); break; }
        if (known) this._drop(this.peers.get(`g:${from}`)); // they reloaded the page
        if (this.group.on) { this._tell(from, 'in', { live: this.group.live, sid: this.sid }); if (this.seat < from) this._offer('g', from); }
        this.dispatchEvent(new CustomEvent('joined', { detail: p }));
        this._change();
        break;
      }
      case 'out': this.members.delete(from); this._drop(this.peers.get(`g:${from}`)); this._change(); break;
      case 'ring':
        if (c && c.seat === from && c.state === 'out') { // both called at the same moment: the lower seat's call counts
          if (this.seat < from) break;
          c.id = d.id;
          c.state = 'in';
          this.accept();
        } else if (c && c.seat === from && c.state === 'on') { // they reloaded the page and call again
          this._end();
          this._ring(from, d.id);
        } else if (c) this._tell(from, 'busy', { id: d.id });
        else if (!this.canCall(from) || !this.supported) this._tell(from, 'no', { id: d.id });
        else this._ring(from, d.id);
        break;
      case 'yes': if (mine && c.state === 'out') { c.theirs = !!d.live; this._started(); } break;
      case 'no': if (mine && c.state === 'out') this._end(`${p.name} declined the call.`); break;
      case 'busy': if (mine && c.state === 'out') this._end(`${p.name} is in another call.`); break;
      case 'bye': if (mine) this._end(c.state === 'in' ? `You missed a call from ${p.name}.` : 'The private call has ended.'); break;
      case 'still':
        if (mine) { c.at = Date.now(); if (c.theirs !== !!d.live) { c.theirs = !!d.live; this._change(); } } else this._tell(from, 'bye', { id: d.id });
        break;
      case 'offer': this._answer(from, d); break;
      case 'answer': this._accept(from, d); break;
      default:
    }
  }

  _ring(from, id) {
    this.call = { id, seat: from, state: 'in', live: false, theirs: true, at: Date.now() };
    this.dispatchEvent(new Event('ring'));
    this._change();
  }

  _beat() {
    this.beat = Date.now();
    if (this.group.on) this._tell(-1, 'in', { live: this.group.live && !this.hold, sid: this.sid });
    if (this.hold) this._tell(this.call.seat, 'still', { id: this.call.id, live: this.call.live });
  }

  _tick() {
    const now = Date.now();
    if (this.call && !this.canCall(this.call.seat)) this.hangUp('Private calls end when a player is out of the battle.');
    const c = this.call;
    if (this.busy && now - this.beat > BEAT) this._beat();
    if (c && c.state !== 'on' && now - c.at > RING) {
      if (c.state === 'out') this.hangUp('No answer.'); else this._end(`You missed a call from ${this.m.players[c.seat].name}.`);
    } else if (c?.state === 'on' && now - c.at > GONE && this.peers.get(`${c.id}:${c.seat}`)?.state !== 'on') this._end('The private call has ended.');
    for (const [seat, x] of this.members) {
      const p = this.peers.get(`g:${seat}`);
      if (now - x.at > GONE && p?.state !== 'on') { this.members.delete(seat); this._drop(p); this._change(); }
    }
    for (const p of [...this.peers.values()]) if (p.state === 'new' && now - p.started > PATIENCE) this._failed(p);
    // who is talking?
    const talk = new Set();
    for (const p of this.peers.values()) {
      if (p.state !== 'on' || !p.tx || p.audio?.muted) continue;
      const live = p.room === 'g' ? this.members.get(p.seat)?.live : this.call?.theirs;
      if (live && p.tx.receiver.getSynchronizationSources?.().some((s) => s.audioLevel > LOUD)) p.loud = now;
      if (live && now - (p.loud || 0) < 500) talk.add(p.seat);
    }
    if (talk.size !== this.speaking.size || [...talk].some((s) => !this.speaking.has(s))) { this.speaking = talk; this.dispatchEvent(new Event('speaking')); }
  }

  // ------------------------------------------------------------ connections
  _open(room, seat, oid, tries) {
    const key = `${room}:${seat}`, pc = new RTCPeerConnection({ iceServers: ICE });
    this._drop(this.peers.get(key));
    const p = { key, room, seat, oid, tries, pc, tx: null, sent: null, audio: null, state: 'new', started: Date.now() };
    this.peers.set(key, p);
    pc.ontrack = (ev) => {
      p.audio = new Audio();
      p.audio.autoplay = true;
      p.audio.srcObject = new MediaStream([ev.track]);
      p.audio.muted = room === 'g' && this.hold;
      p.audio.play().catch(() => {}); // the next tap starts it
    };
    pc.onconnectionstatechange = () => {
      if (this.peers.get(key) !== p) return;
      if (pc.connectionState === 'connected') { p.state = 'on'; p.tries = 0; this._change(); }
      if (pc.connectionState === 'failed') this._failed(p);
    };
    return p;
  }

  _drop(p) {
    if (!p) return;
    if (this.peers.get(p.key) === p) this.peers.delete(p.key);
    p.pc.ontrack = p.pc.onconnectionstatechange = null;
    try { p.pc.close(); } catch { /* closed */ }
    if (p.audio) { p.audio.pause(); p.audio.srcObject = null; }
  }

  // The side that opened the connection tries again; the other side waits for it.
  _failed(p) {
    const opener = p.room === 'g' ? this.seat < p.seat : p.opener;
    if (opener && p.tries < TRIES) { this._offer(p.room, p.seat, p.tries); return; }
    if (!opener && Date.now() - p.started < PATIENCE * TRIES) return;
    if (p.state === 'blocked') return;
    if (p.room !== 'g') { this.hangUp('The call could not connect: one of your networks blocks direct calls. Try another Wi-Fi or mobile data.'); return; }
    p.state = 'blocked';
    this._say(`No voice connection with ${this.m.players[p.seat].name}: one of your networks blocks it.`);
    this._change();
  }

  async _offer(room, seat, tries = 0) {
    try {
      const p = this._open(room, seat, uid(), tries + 1);
      p.opener = true;
      p.tx = p.pc.addTransceiver('audio', { direction: 'sendrecv' });
      this._sync();
      await p.pc.setLocalDescription(await p.pc.createOffer());
      await gather(p.pc);
      if (this.peers.get(p.key) === p) this._tell(seat, 'offer', { room, oid: p.oid, sdp: p.pc.localDescription.sdp });
    } catch { /* the next try, or the message that it can't connect */ }
  }

  async _answer(from, { room, oid, sdp }) {
    if (room === 'g' ? !this.group.on : !(this.hold && this.call.seat === from && this.call.id === room)) {
      if (room === 'g') this._tell(from, 'out');
      return;
    }
    try {
      const old = this.peers.get(`${room}:${from}`), p = this._open(room, from, oid, 0);
      if (old && !old.opener) p.started = old.started; // the same attempt, once more
      await p.pc.setRemoteDescription({ type: 'offer', sdp });
      p.tx = p.pc.getTransceivers()[0];
      p.tx.direction = 'sendrecv';
      this._sync();
      await p.pc.setLocalDescription(await p.pc.createAnswer());
      await gather(p.pc);
      if (this.peers.get(p.key) === p) this._tell(from, 'answer', { room, oid, sdp: p.pc.localDescription.sdp });
    } catch { /* the caller tries again */ }
  }

  async _accept(from, { room, oid, sdp }) {
    const p = this.peers.get(`${room}:${from}`);
    if (!p || p.oid !== oid || p.pc.signalingState !== 'have-local-offer') return;
    try { await p.pc.setRemoteDescription({ type: 'answer', sdp }); } catch { /* the next try */ }
  }

  // ------------------------------------------------------------
  _say(text) { this.dispatchEvent(new CustomEvent('note', { detail: text })); }
  _change() { this.dispatchEvent(new Event('change')); }

  _leaveAll() {
    if (this.call?.state === 'in') this.decline(); else this.hangUp();
    this.leave();
  }

  dispose() {
    this._leaveAll();
    this.gone = true;
    clearInterval(this.timer);
    for (const p of [...this.peers.values()]) this._drop(p);
    this.link.removeEventListener('message', this._msg);
    window.removeEventListener('pagehide', this._bye);
    window.removeEventListener('pointerdown', this._wake);
  }
}

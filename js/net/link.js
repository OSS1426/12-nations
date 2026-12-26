// Network link between Rivals players. The host (seat 0) talks to every
// other player. Messages go through the game server's relay mailbox (Google
// Apps Script) and, once a direct WebRTC data channel opens, peer to peer
// instead: the relay works everywhere, the direct channel is much faster.
//
// send(to, kind, data, latest): latest = only the newest message of this kind
// matters (snapshots), so older unsent ones are dropped.

import { api } from './api.js';
import { CONFIG } from '../config.js';

export const ICE = CONFIG.iceServers || [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
const CHUNK = 48000;

// Waits until the browser knows its own addresses (they travel inside the offer or answer).
export async function gather(pc) {
  if (pc.iceGatheringState === 'complete') return;
  await new Promise((resolve) => {
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') resolve(); });
    setTimeout(resolve, 3500);
  });
}

export class NetLink extends EventTarget {
  // peers: seat numbers this player talks to (host: every client; client: [0])
  constructor({ code, seat, token, peers, rtc = true }) {
    super();
    this.code = code;
    this.seat = seat;
    this.token = token;
    this.peers = peers;
    this.host = seat === 0;
    this.after = Object.fromEntries(peers.map((p) => [p, 0]));
    this.queue = [];
    this.direct = new Map(); // seat -> { pc, dc, open, oid, tries, started }
    this.chunks = new Map();
    this.useRtc = rtc && typeof RTCPeerConnection !== 'undefined';
    this.lastOk = performance.now();
    this.lastHeard = new Map(peers.map((p) => [p, performance.now()]));
    this.running = false;
    this.chat = null; // { after, lang() }: set by net/chat.js, whose messages come with the relay's answers
    this.stats = { relayIn: 0, relayOut: 0, directIn: 0, directOut: 0 };
  }

  start() {
    this.running = true;
    for (const p of this.peers) this.send(p, 'hello', { rtc: this.useRtc }, false, true);
    this._loop();
    this._timer = setInterval(() => this._watch(), 3000);
  }

  stop() {
    this.running = false;
    clearInterval(this._timer);
    for (const d of this.direct.values()) { try { d.pc.close(); } catch { /* already closed */ } }
    this.direct.clear();
  }

  // Don't wait for the next turn: ask the relay now.
  poke() { this._wake?.(); }
  _nap(ms) { return new Promise((r) => { const t = setTimeout(r, ms); this._wake = () => { clearTimeout(t); r(); }; }); }

  isDirect(to) { return !!this.direct.get(to)?.open; }

  // ------------------------------------------------------------ sending
  send(to, kind, data, latest = false, control = false) {
    if (!control && this.isDirect(to)) {
      const d = this.direct.get(to);
      if (latest && d.dc.bufferedAmount > 1_000_000) return; // the channel is backed up: skip this snapshot
      try { this._dcSend(d.dc, JSON.stringify({ k: kind, d: data })); this.stats.directOut++; return; } catch { this._closeDirect(to); }
    }
    if (latest) this.queue = this.queue.filter((m) => !(m.to === to && m.k === kind));
    this.queue.push({ to, k: kind, d: JSON.stringify(data), latest });
    if (this.queue.length > 200) this.queue.splice(0, this.queue.length - 200);
  }

  _dcSend(dc, text) {
    if (text.length <= CHUNK) { dc.send(`M${text}`); return; }
    const id = Math.random().toString(36).slice(2, 8);
    const n = Math.ceil(text.length / CHUNK);
    for (let i = 0; i < n; i++) dc.send(`C${id},${i},${n}|${text.slice(i * CHUNK, (i + 1) * CHUNK)}`);
  }

  _deliver(from, kind, data) {
    this.lastHeard.set(from, performance.now());
    if (kind === 'hello') {
      this.dispatchEvent(new CustomEvent('hello', { detail: { from } }));
      if (this.host) { if (data?.rtc && this.useRtc) this._offer(from); }
      // the host came back after a refresh: answer, so it opens a direct connection again
      else if (!data?.reply) { this._closeDirect(from); this.send(from, 'hello', { rtc: this.useRtc, reply: 1 }, false, true); }
      return;
    }
    if (kind === 'rtc-offer') { this._answer(from, data); return; }
    if (kind === 'rtc-answer') { this._accept(from, data); return; }
    if (kind === 'ping') return;
    this.dispatchEvent(new CustomEvent('message', { detail: { from, kind, data } }));
  }

  // ------------------------------------------------------------ relay
  async _loop() {
    let wait = 250;
    while (this.running) {
      const out = this.queue.splice(0, 40);
      const relayed = this.peers.some((p) => !this.isDirect(p));
      try {
        const res = await api.call('relay', { code: this.code, seat: this.seat, token: this.token, out: out.map(({ to, k, d, latest }) => ({ to, k, d, latest: latest ? 1 : 0 })), after: this.after, ...(this.chat ? { chat: this.chat.after, lang: this.chat.lang() } : {}) });
        this.lastOk = performance.now();
        this.stats.relayOut += out.length;
        if (this.lost) { this.lost = false; this.dispatchEvent(new Event('restored')); }
        for (const [fromStr, msgs] of Object.entries(res.inbox || {})) {
          const from = +fromStr;
          for (const [q, k, d] of msgs) {
            if (q <= (this.after[from] || 0)) continue;
            this.after[from] = q;
            this.stats.relayIn++;
            let data = null;
            try { data = JSON.parse(d); } catch { continue; }
            this._deliver(from, k, data);
          }
        }
        if (res.chat?.length) this.dispatchEvent(new CustomEvent('chat', { detail: { list: res.chat, now: res.t } }));
        wait = relayed || this.queue.length ? 200 : 1800;
      } catch (err) {
        // put the messages back (newer snapshots win) and try again shortly
        for (const m of out.reverse()) if (!(m.latest && this.queue.some((q) => q.to === m.to && q.k === m.k))) this.queue.unshift(m);
        if (err.code === 'match_gone' || err.code === 'bad_request') {
          this.dispatchEvent(new CustomEvent('gone', { detail: err.message }));
          this.stop();
          return;
        }
        wait = Math.min(4000, wait * 2 + 300);
      }
      await this._nap(wait);
    }
  }

  _watch() {
    const now = performance.now();
    if (!this.lost && now - this.lastOk > 12000 && !this.peers.every((p) => this.isDirect(p))) {
      this.lost = true;
      this.dispatchEvent(new Event('lost'));
    }
    // keep-alive so the other side knows we're still here
    this._tick = (this._tick || 0) + 1;
    for (const p of this.peers) {
      if (this.isDirect(p)) this.send(p, 'ping', 0);
      else if (!this.host && this._tick % 2 === 0) this.send(p, 'ping', 0, true);
    }
    // the host retries a direct connection that didn't open
    if (this.host && this.useRtc) {
      for (const [seat, d] of this.direct) if (!d.open && now - d.started > 30000 && d.tries < 3) this._offer(seat);
    }
  }

  // ------------------------------------------------------------ WebRTC
  _newPc(to) {
    const pc = new RTCPeerConnection({ iceServers: ICE });
    const d = { pc, dc: null, open: false, oid: null, tries: 0, started: performance.now() };
    pc.onconnectionstatechange = () => { if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) this._closeDirect(to, pc); };
    return d;
  }

  _wire(to, d, dc) {
    d.dc = dc;
    dc.onopen = () => { d.open = true; this.dispatchEvent(new CustomEvent('direct', { detail: { seat: to, open: true } })); };
    dc.onclose = () => this._closeDirect(to, d.pc);
    dc.onmessage = (ev) => {
      let text = ev.data;
      if (typeof text !== 'string') return;
      if (text[0] === 'C') {
        const bar = text.indexOf('|');
        const [id, i, n] = text.slice(1, bar).split(',');
        const c = this.chunks.get(id) || { parts: [], got: 0 };
        c.parts[+i] = text.slice(bar + 1);
        c.got++;
        this.chunks.set(id, c);
        if (c.got < +n) return;
        this.chunks.delete(id);
        text = `M${c.parts.join('')}`;
      }
      let msg;
      try { msg = JSON.parse(text.slice(1)); } catch { return; }
      this.stats.directIn++;
      this._deliver(to, msg.k, msg.d);
    };
  }

  _closeDirect(to, pc = null) {
    const d = this.direct.get(to);
    if (!d || (pc && d.pc !== pc)) return;
    const was = d.open;
    d.open = false;
    if (was) {
      try { d.pc.close(); } catch { /* closed */ }
      this.dispatchEvent(new CustomEvent('direct', { detail: { seat: to, open: false } }));
    }
  }

  async _offer(to) {
    try {
      const old = this.direct.get(to);
      if (old) { try { old.pc.close(); } catch { /* closed */ } }
      const d = this._newPc(to);
      d.tries = (old?.tries || 0) + 1;
      d.oid = Math.random().toString(36).slice(2, 10);
      this.direct.set(to, d);
      this._wire(to, d, d.pc.createDataChannel('game', { ordered: true }));
      await d.pc.setLocalDescription(await d.pc.createOffer());
      await gather(d.pc);
      this.send(to, 'rtc-offer', { oid: d.oid, sdp: d.pc.localDescription.sdp }, false, true);
    } catch { /* stay on the relay */ }
  }

  async _answer(from, { oid, sdp }) {
    if (!this.useRtc) return;
    try {
      const old = this.direct.get(from);
      if (old) { try { old.pc.close(); } catch { /* closed */ } }
      const d = this._newPc(from);
      d.oid = oid;
      this.direct.set(from, d);
      d.pc.ondatachannel = (ev) => this._wire(from, d, ev.channel);
      await d.pc.setRemoteDescription({ type: 'offer', sdp });
      await d.pc.setLocalDescription(await d.pc.createAnswer());
      await gather(d.pc);
      this.send(from, 'rtc-answer', { oid, sdp: d.pc.localDescription.sdp }, false, true);
    } catch { /* stay on the relay */ }
  }

  async _accept(from, { oid, sdp }) {
    const d = this.direct.get(from);
    if (!d || d.oid !== oid || d.pc.signalingState !== 'have-local-offer') return;
    try { await d.pc.setRemoteDescription({ type: 'answer', sdp }); } catch { /* stay on the relay */ }
  }
}

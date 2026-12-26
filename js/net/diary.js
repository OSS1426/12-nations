// What a signed-in player did today, for the "log" tab of the game's Sheet:
// the time spent with the game open, battles started, won and lost. The server
// notes sign-ins and sign-outs by itself (server/Code.gs).

import { api } from './api.js';
import { CONFIG } from '../config.js';

const EVERY = 300;       // seconds between reports
const AWAY = 300 * 1000; // no touch or key for this long outside a battle: not playing
const KEY = '12n-games';

export class Diary {
  // busy(): is a battle running?   active(): when was the last touch or key?
  constructor({ busy, active }) {
    this.busy = busy;
    this.active = active;
    this.seconds = 0;
    this.last = Date.now();
    this.old = false; // a game server from before build 12
    api.onLogout = () => ({ seconds: this._take() });
    setInterval(() => this._tick(), 5000);
    // the page goes away: the rest is sent without waiting for an answer
    document.addEventListener('visibilitychange', () => { if (document.hidden) { this._tick(); this._goodbye(); } else this.last = Date.now(); });
    window.addEventListener('pagehide', () => { this._tick(); this._goodbye(); });
  }

  _on() { return api.signedIn() && !this.old; }

  _tick() {
    const now = Date.now(), passed = (now - this.last) / 1000;
    this.last = now;
    if (!this._on()) { this.seconds = 0; return; }
    // a computer that slept, or nobody there
    if (passed > 60 || (document.hidden && !this.busy()) || (!this.busy() && now - this.active() > AWAY)) return;
    this.seconds += passed;
    if (this.seconds >= EVERY) this._send({});
  }

  _take() { const s = Math.round(this.seconds); this.seconds = 0; return s; }

  async _send(extra) {
    if (!this._on()) return;
    const seconds = this._take();
    try { await api.call('track', { seconds, ...extra }); } catch (err) {
      if (err.code === 'bad_request') { this.old = true; return; }
      this.seconds += seconds;
      if (extra.game && err.code !== 'signed_out') setTimeout(() => this._send(extra), 20000); // a result is never lost to a bad connection
    }
  }

  _goodbye() {
    if (!this._on() || this.seconds < 10 || !navigator.sendBeacon) return;
    const seconds = this._take();
    if (!navigator.sendBeacon(CONFIG.apiUrl, JSON.stringify({ action: 'track', session: api.account.session, seconds }))) this.seconds += seconds;
  }

  // ---- battles. A battle that is loaded again or rejoined counts once.
  _seen(id, what) {
    let all = [];
    try { all = JSON.parse(localStorage.getItem(KEY)) || []; } catch { /* storage unavailable */ }
    const k = `${what}:${id}`;
    if (all.includes(k)) return true;
    try { localStorage.setItem(KEY, JSON.stringify([...all, k].slice(-60))); } catch { /* storage unavailable */ }
    return false;
  }

  started(id) { if (this._on() && !this._seen(id, 'start')) this._send({ game: 'start' }); }
  ended(id, won, time) { if (this._on() && !this._seen(id, 'end')) this._send({ game: won ? 'won' : 'lost', time: Math.round(time) }); }
}

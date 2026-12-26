// Client for the game server: a Google Apps Script Web App backed by a
// Google Sheet (server/Code.gs). Requests are text/plain POSTs, which Apps
// Script accepts without a CORS preflight. Until CONFIG.apiUrl is set, the
// game runs offline and only Solo Mode works.

import { CONFIG } from '../config.js';

const SESSION_KEY = '12n-session';

export class ApiError extends Error {
  constructor(code, message, data = {}) {
    super(message);
    this.code = code;
    this.data = data;
  }
}

function load() {
  try { return JSON.parse(localStorage.getItem(SESSION_KEY)) || null; } catch { return null; }
}

export const api = {
  account: load(), // { session, player } while signed in

  online() { return !!CONFIG.apiUrl; },
  signedIn() { return !!(this.online() && this.account?.session); },
  player() { return this.account?.player ?? null; },

  _save(account) {
    this.account = account;
    try {
      if (account) localStorage.setItem(SESSION_KEY, JSON.stringify(account));
      else localStorage.removeItem(SESSION_KEY);
    } catch { /* storage unavailable: stay signed in for this visit */ }
  },

  async call(action, payload = {}) {
    if (!CONFIG.apiUrl) throw new ApiError('offline', 'The game server is not connected.');
    let res;
    try {
      res = await fetch(CONFIG.apiUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action, session: this.account?.session, ...payload }),
      });
    } catch {
      throw new ApiError('network', "Can't reach the game server. Check your connection and try again.");
    }
    let data;
    try { data = await res.json(); } catch { data = null; }
    if (!res.ok || !data) throw new ApiError('server', `The game server answered with an error (${res.status}).`);
    if (!data.ok) {
      if (data.error === 'signed_out') this._save(null);
      throw new ApiError(data.error, data.message || 'Something went wrong.', data);
    }
    return data;
  },

  async _signIn(promise) {
    const data = await promise;
    this._save({ session: data.session, player: data.player });
    return data.player;
  },

  // Accounts
  register(form) { return this._signIn(this.call('register', form)); },
  login(email, password) { return this._signIn(this.call('login', { email, password })); },
  requestCode(email) { return this.call('requestCode', { email }); },
  verifyCode(email, code) { return this.call('verifyCode', { email, code }); },
  resetPassword(email, resetToken, password) { return this._signIn(this.call('resetPassword', { email, resetToken, password })); },
  async refresh() {
    const { player } = await this.call('me');
    this._save({ ...this.account, player });
    return player;
  },
  // changes: a new nickname, or { nickname, lang }
  async updateProfile(changes) {
    const { player } = await this.call('updateProfile', typeof changes === 'string' ? { nickname: changes } : changes);
    this._save({ ...this.account, player });
    return player;
  },
  // why: 'idle' when the game does it by itself
  async logout(why = '') {
    try { await this.call('logout', { why, ...this.onLogout?.() }); } catch { /* signing out locally is enough */ }
    this._save(null);
  },

  // Rivals lobbies
  createLobby(expectedPlayers, powerMode) { return this.call('createLobby', { expectedPlayers, powerMode }).then((d) => d.lobby); },
  joinLobby(code) { return this.call('joinLobby', { code }).then((d) => d.lobby); },
  lobbyState(code) { return this.call('lobbyState', { code }).then((d) => d.lobby); },
  pickNation(code, nationId) { return this.call('pickNation', { code, nationId }).then((d) => d.lobby); },
  setApproval(code, approve) { return this.call('setApproval', { code, approve }).then((d) => d.lobby); },
  startLobby(code) { return this.call('startLobby', { code }).then((d) => d.lobby); },
  // The host gives an empty seat to the computer ({ on: true, level }), takes it
  // back ({ on: false, seat }) or changes how well it plays ({ seat, level }).
  async setAi(code, change) {
    try { return (await this.call('setAi', { code, ...change })).lobby; } catch (err) {
      if (err.code === 'bad_request' && /Unknown request/.test(err.message)) throw new ApiError('old_server', 'Computer players need the newest game server script.');
      throw err;
    }
  },
  leaveLobby(code) { return this.call('leaveLobby', { code }); },

  // Leaderboards: a win, and the best 12 of a mode
  submitScore(result) { return this.call('submitScore', result); },
  leaderboard(query) { return this.call('leaderboard', query); },

  // An idea or a problem for the developer
  async sendFeedback(message) {
    try { return await this.call('sendFeedback', message); } catch (err) {
      if (err.code === 'bad_request' && /Unknown request/.test(err.message)) throw new ApiError('old_server', 'Feedback needs the newest game server script.');
      throw err;
    }
  },
};

export function isInviteCode(s) {
  return /^[A-HJ-NP-Z2-9]{6}$/.test(String(s).toUpperCase());
}

// Brief, Rivals Mode: start with fewer players than declared only if every
// joined player approves; never with fewer than two. The server enforces the
// same rule; this copy drives the UI.
export function canStartLobby(lobby) {
  const n = lobby.players.length;
  if (n < 2) return false;
  if (n >= lobby.expectedPlayers) return true;
  return lobby.players.every((p) => p.approvedStart);
}

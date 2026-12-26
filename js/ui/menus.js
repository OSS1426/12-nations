// Menu flow from the brief: (account) -> Power Mode -> Game Mode -> Nation -> battle,
// plus the Rivals lobby. Accounts and lobbies need the game server (server/Code.gs);
// with it, playing needs an account; without it the game runs offline as a
// guest with Solo only. The start menu: CONTINUE, PLAY, LOAD GAME, TUTORIAL,
// PROFILE (or SIGN IN), WATCH INTRO and EXIT.

import { NATIONS, NATION_BY_ID, EQUAL_STATS, nationProfile } from '../data/nations.js';
import { UNITS } from '../data/units.js';
import { drawFlag } from '../flags.js';
import { icon, esc } from './icons.js';
import { api, canStartLobby, isInviteCode } from '../net/api.js';
import { rivalKey, readSave } from '../game/save.js';
import { SLOTS, listSlots, loadSlot, deleteSlot, savedAgo, listMatches, loadMatch, endMatch } from '../game/slots.js';
import { LANGS, currentLang, setLang } from '../i18n.js';
import { fetchBoard, BOARD_SIZE } from '../game/scores.js';
import { gfxPicker } from './graphics.js';
import { CONFIG } from '../config.js';
import { GuideView } from './guide.js';

const STEPS = ['power', 'game', 'nation'];
const STEP_NAMES = { power: 'Power mode', game: 'Game mode', nation: 'Nation' };
const BACK = {
  signin: 'title', register: 'title', forgot: 'signin', code: 'signin', newpass: 'signin', profile: 'title',
  power: 'title', game: 'power', nation: 'game', rivals: 'game', load: 'title', closed: 'title', graphics: 'title', guide: 'title', feedback: 'title',
};
const POLL_MS = 4000;

export class Menus {
  constructor(root, { stage = null, onStart, onIntro = null, onResume = null, onExit = null, sound = null, picture = null, state = {}, saved = null }) {
    this.root = root;
    this.picture = picture;
    this.stage = stage;
    this.onStart = onStart;
    this.onIntro = onIntro;
    this.onResume = onResume;
    this.onExit = onExit;
    this.saved = saved;     // a Solo checkpoint to offer on the title screen
    this.sound = sound;
    let level = 'normal';
    try { level = localStorage.getItem('12n-level') || 'normal'; } catch { /* storage unavailable */ }
    this.state = { screen: 'title', power: null, game: null, nationId: null, players: 4, level, board: { sort: 'time', view: 'players' }, ...state };
    this.boards = new Map(); // leaderboards fetched in this visit: key -> { data, err, busy, at }
    this.notice = state.notice ? { text: state.notice, kind: state.kind } : null; // one-time message shown on the next screen
    delete this.state.notice;
    delete this.state.kind;
    const rejoin = state.rejoin; // a Rivals match to go straight back into
    delete this.state.rejoin;
    this.resetToken = null; // kept out of state so it is never saved
    this.poll = null;
    const s = this.state;
    if (s.screen === 'newpass' || s.screen === 'code') s.screen = 'signin';
    if (s.screen === 'loading') s.screen = s.rivalsPlayers ? 'rivals' : 'nation';
    delete s.rivalsPlayers;
    delete s.tutorial;
    delete s.slots;
    delete s.matches;
    delete s.exitAsk;
    if (!api.online() && ['signin', 'register', 'forgot', 'profile', 'lobby', 'feedback'].includes(s.screen)) s.screen = 'title';
    // with the game server, battles need an account
    if (api.online() && !api.signedIn() && ['power', 'game', 'nation', 'rivals', 'load'].includes(s.screen)) s.screen = 'title';

    this._click = (e) => {
      const b = e.target.closest('[data-go]');
      if (b && this.root.contains(b) && !b.disabled) {
        this.sound?.ui('click');
        this.go(b.dataset.go, b.dataset, b);
      }
    };
    this._submit = (e) => {
      const f = e.target.closest('form[data-form]');
      if (!f || !this.root.contains(f)) return;
      e.preventDefault();
      this.submit(f.dataset.form, f);
    };
    root.addEventListener('click', this._click);
    root.addEventListener('submit', this._submit);
    this.render();
    if (rejoin && api.signedIn()) this.go('rejoin', { v: rejoin });

    if (api.signedIn()) {
      api.refresh().then(() => { this.followLang(); if (this.state.screen === 'title') this.render(); }).catch((err) => {
        if (err.code === 'signed_out') { this.notice = { text: err.message }; this.render(); }
      });
    }
  }

  dispose() {
    this.guide?.dispose();
    this.stopPolling();
    this.root.removeEventListener('click', this._click);
    this.root.removeEventListener('submit', this._submit);
    this.root.innerHTML = '';
    this.disposed = true;
  }

  // A lesson or a drill from the training screen.
  practise(drill) {
    const s = this.state, nuclear = NATIONS.filter((n) => nationProfile(n, 'equal').nuclear);
    const pool = drill === 'basics' ? NATIONS : nuclear; // drills show every ability, the nuclear ones too
    const a = pool[Math.floor(Math.random() * pool.length)], others = NATIONS.filter((n) => n !== a), b = others[Math.floor(Math.random() * others.length)];
    Object.assign(s, { screen: 'loading', nationId: a.id, opponentId: b.id, tutorial: true });
    this.render();
    setTimeout(() => this.onStart({ kind: 'tutorial', drill: drill === 'basics' ? null : drill, power: 'equal', nationId: a.id, opponentId: b.id, seed: Math.floor(Math.random() * 1e9) }), 60);
  }

  // The account's language follows the player to every device.
  followLang() {
    const want = api.player()?.lang;
    if (want === '' && currentLang() !== 'en') api.updateProfile({ lang: currentLang() }).catch(() => { /* next time */ }); // no choice saved yet: this one
    if (want && want !== currentLang()) setLang(want).then(() => { if (!this.disposed) this.render(); }).catch(() => {});
  }

  // Battles need an account when the game server is connected.
  needAccount(after) {
    if (!api.online() || api.signedIn()) return false;
    this.state.after = after;
    this.state.screen = 'signin';
    this.notice = { text: 'Sign in to play. New here? Create an account: it takes a minute.' };
    return true;
  }

  // The phone's back button: one step back, or the exit question on the start menu.
  back() {
    const s = this.state;
    if (s.exitAsk) { s.exitAsk = false; this.render(); return; }
    if (s.screen === 'loading' || s.screen === 'closed') return;
    if (s.screen === 'title') { s.exitAsk = true; this.render(); return; }
    this.go('back', {});
  }

  go(action, d, el) {
    const s = this.state;
    switch (action) {
      case 'play': case 'guest': if (!this.needAccount('power')) s.screen = 'power'; break;
      case 'load': if (!this.needAccount('load')) { s.screen = 'load'; s.slots = null; s.slotsErr = null; s.confirmDel = null; } break;
      case 'load-slot': this.task(el, () => loadSlot(+d.v), (save) => (save ? this.startSave(save) : this.say('That save slot is empty.'))); return;
      case 'del-slot': {
        if (s.confirmDel !== +d.v) { s.confirmDel = +d.v; break; }
        s.confirmDel = null;
        this.task(el, () => deleteSlot(+d.v), () => { s.slots = null; this.render(); });
        return;
      }
      case 'feedback':
        s.screen = 'feedback';
        if (!api.signedIn()) { s.after = 'feedback'; s.screen = 'signin'; this.notice = { text: 'Sign in to send feedback, so the developer can answer you.' }; }
        break;
      case 'fb-kind': s.fb = { ...s.fb, kind: d.v, text: this.root.querySelector('[data-form=feedback] textarea')?.value ?? s.fb?.text }; break;
      case 'exit': s.exitAsk = true; break;
      case 'exit-no': s.exitAsk = false; break;
      case 'exit-yes': s.exitAsk = false; this.render(); this.onExit?.(); return;
      case 'reopen': s.screen = 'title'; break;
      case 'language': s.langFrom = s.screen; s.screen = 'language'; break;
      case 'graphics': s.screen = 'graphics'; break;
      case 'gfx': this.picture?.set(d.v); break;
      case 'lang': {
        const id = d.v;
        setLang(id).then(() => {
          if (!this.disposed) this.render();
        }).catch(() => this.say('That language could not be loaded. Check your connection.'));
        if (api.signedIn()) api.updateProfile({ lang: id }).catch(() => { /* kept on this device */ });
        return;
      }
      case 'signin': s.after = d.after || null; s.screen = 'signin'; break;
      case 'register': s.screen = 'register'; break;
      case 'forgot': s.screen = 'forgot'; break;
      case 'profile': s.screen = 'profile'; break;
      case 'back':
        if (s.screen === 'lobby') { this.leaveLobby(); return; }
        s.screen = s.screen === 'language' ? s.langFrom || 'title' : BACK[s.screen] || 'title';
        break;
      case 'power': s.power = d.v; s.screen = 'game'; break;
      case 'game': s.game = d.v; s.screen = d.v === 'rivals' ? 'rivals' : 'nation'; s.matches = null; break;
      case 'nation': s.nationId = d.v; break;
      case 'level': s.level = d.v; try { localStorage.setItem('12n-level', d.v); } catch { /* storage unavailable */ } break;
      case 'board-sort': s.board = { ...s.board, sort: d.v }; this.renderBoards(); return;
      case 'board-view': s.board = { ...s.board, view: d.v }; this.renderBoards(); return;
      case 'board-level': s.level = d.v; try { localStorage.setItem('12n-level', d.v); } catch { /* storage unavailable */ } if (s.screen === 'nation') break; this.renderBoards(); return;
      case 'continue': if (this.saved) { Object.assign(s, { screen: 'loading', nationId: this.saved.nationId, opponentId: this.saved.opponentId, tutorial: false }); this.render(); setTimeout(() => this.onResume?.(this.saved), 60); } return;
      case 'not-now': this.saved = null; break;
      case 'players': s.players = Math.max(2, Math.min(12, s.players + Number(d.v))); break;
      case 'deploy': {
        if (!s.nationId) return;
        if (this.needAccount('power')) break;
        const others = NATIONS.filter((n) => n.id !== s.nationId);
        const opponentId = others[Math.floor(Math.random() * others.length)].id;
        s.screen = 'loading';
        s.tutorial = false;
        s.opponentId = opponentId;
        this.render();
        setTimeout(() => this.onStart({ kind: 'solo', power: s.power, nationId: s.nationId, opponentId, level: s.level || 'normal', seed: Math.floor(Math.random() * 1e9) }), 60);
        return;
      }
      case 'tutorial': s.screen = 'guide'; s.guide = { tab: 'train' }; break;
      case 'intro': this.onIntro?.({ screen: 'title' }); return;
      case 'sound': this.sound?.unlock(); this.sound?.toggle(); break;
      case 'music': this.sound?.unlock(); this.sound?.toggleMusic(); break;
      case 'enter-battle': if (s.lobby) this.enterBattle(s.lobby, true); return;
      case 'rejoin': {
        const code = d.v || this.savedBattle()?.code;
        if (code) this.task(el, () => api.lobbyState(code), (lobby) => this.openLobby(lobby));
        return;
      }
      case 'del-match': {
        if (s.confirmDel !== d.v) { s.confirmDel = d.v; break; }
        s.confirmDel = null;
        this.task(el, () => endMatch(d.v), () => { try { localStorage.removeItem(rivalKey(d.v)); } catch { /* storage unavailable */ } s.matches = null; this.render(); });
        return;
      }
      // Server actions
      case 'resend': this.task(el, () => api.requestCode(s.email), (r) => this.say(r.message || 'A new code is on its way.', 'ok')); return;
      case 'logout': this.task(el, () => api.logout(), () => { s.screen = 'title'; s.guest = false; this.notice = { text: 'You are signed out.', kind: 'ok' }; this.render(); }); return;
      case 'create-lobby': this.task(el, () => api.createLobby(s.players, s.power || 'equal'), (lobby) => this.openLobby(lobby)); return;
      case 'lobby-nation': this.task(el, () => api.pickNation(s.lobby.code, d.v), (lobby) => this.showLobby(lobby)); return;
      case 'approve': this.task(el, () => api.setApproval(s.lobby.code, d.v === '1'), (lobby) => this.showLobby(lobby)); return;
      case 'ai-on': this.task(el, () => api.setAi(s.lobby.code, { on: true, level: s.aiLevel || 'normal' }), (lobby) => this.showLobby(lobby)); return;
      case 'ai-off': this.task(el, () => api.setAi(s.lobby.code, { on: false, seat: +d.v }), (lobby) => this.showLobby(lobby)); return;
      case 'ai-level': s.aiLevel = d.l; this.task(el, () => api.setAi(s.lobby.code, { seat: +d.v, level: d.l }), (lobby) => this.showLobby(lobby)); return;
      case 'start-lobby': this.task(el, () => api.startLobby(s.lobby.code), (lobby) => this.showLobby(lobby)); return;
      case 'copy-code': this.copyCode(el); return;
      default: return;
    }
    this.render();
  }

  // Runs a server call for a button: disables it, shows errors in the screen's message line.
  async task(el, call, done) {
    if (el) el.disabled = true;
    this.say('');
    try {
      const result = await call();
      if (!this.disposed) done(result);
    } catch (err) {
      if (this.disposed) return;
      if (err.code === 'signed_out') return this.toSignIn(err.message);
      // A Rivals start that fails inside the server is the known build 3 bug: the fix is a server update.
      const old = err.code === 'server' && el?.dataset?.go === 'start-lobby';
      this.say(old ? `${err.message} If this keeps happening, the Apps Script needs the build 4 update: paste the new server/Code.gs, then Deploy > Manage deployments > Edit > New version.` : err.message);
    } finally {
      if (el && el.isConnected) el.disabled = false;
    }
  }

  async submit(kind, form) {
    const s = this.state;
    const f = Object.fromEntries(new FormData(form).entries());
    const btn = form.querySelector('button[type=submit]');
    const msg = form.querySelector('.msg');
    const fail = (text) => { if (msg) { msg.className = 'msg'; msg.textContent = text; } };
    if ((kind === 'register' || kind === 'newpass') && f.password !== f.confirm) return fail("The two passwords don't match.");
    if (kind === 'feedback' && f.text.trim().length < 3) return fail('Write your message first.');
    if (kind === 'join' && !isInviteCode(f.code)) return fail('Invitation codes are 6 letters and numbers.');
    if (msg) msg.textContent = '';
    btn.disabled = true;
    const label = btn.textContent;
    btn.textContent = 'Working…';
    try {
      switch (kind) {
        case 'signin':
          s.email = f.email.trim();
          await api.login(f.email, f.password);
          s.guest = false;
          s.screen = s.after || 'title';
          s.after = null;
          s.slots = null;
          this.followLang();
          break;
        case 'register':
          await api.register({ firstName: f.firstName, lastName: f.lastName, dob: f.dob, email: f.email, nickname: f.nickname, password: f.password, lang: currentLang() });
          s.guest = false;
          s.screen = s.after || 'title';
          s.after = null;
          this.notice = { text: `Welcome, ${api.player().nickname}. Your account is ready.`, kind: 'ok' };
          break;
        case 'forgot': {
          s.email = f.email.trim();
          const r = await api.requestCode(s.email);
          this.notice = { text: r.message, kind: 'ok' };
          s.screen = 'code';
          break;
        }
        case 'code': {
          const r = await api.verifyCode(s.email, f.code);
          this.resetToken = r.resetToken;
          this.notice = { text: `Code accepted. Choose a new password within ${r.minutes} minutes.`, kind: 'ok' };
          s.screen = 'newpass';
          break;
        }
        case 'newpass':
          await api.resetPassword(s.email, this.resetToken, f.password);
          this.resetToken = null;
          s.guest = false;
          s.screen = 'title';
          this.notice = { text: 'Password changed and account unlocked. You are signed in.', kind: 'ok' };
          break;
        case 'profile':
          await api.updateProfile(f.nickname);
          this.notice = { text: 'Nickname saved.', kind: 'ok' };
          break;
        case 'feedback':
          s.fb = { ...s.fb, text: f.text };
          await api.sendFeedback({ kind: s.fb.kind || 'idea', text: f.text, version: CONFIG.version, device: `${navigator.userAgent} · ${innerWidth} × ${innerHeight} · ${currentLang()}` });
          s.fb = null;
          s.screen = 'title';
          this.notice = { text: 'Thank you! Your message is on its way to the developer.', kind: 'ok' };
          break;
        case 'join': {
          const lobby = await api.joinLobby(f.code.trim().toUpperCase());
          this.openLobby(lobby);
          return;
        }
      }
      this.render();
    } catch (err) {
      if (this.disposed) return;
      if (kind === 'signin' && err.code === 'locked') {
        s.email = err.data.email || f.email;
        this.notice = { text: err.message };
        s.screen = 'code';
        return this.render();
      }
      if (err.code === 'signed_out') return this.toSignIn(err.message);
      if (err.code === 'reset_expired') {
        this.notice = { text: err.message };
        s.screen = 'forgot';
        return this.render();
      }
      if (form.isConnected) {
        btn.disabled = false;
        btn.textContent = label;
        fail(err.message);
        if (kind === 'signin' || kind === 'code') form.querySelector(kind === 'signin' ? '[name=password]' : '[name=code]').value = '';
      }
    }
  }

  toSignIn(text) {
    this.stopPolling();
    this.notice = { text };
    this.state.screen = 'signin';
    this.render();
  }

  // Message line of the current screen (outside forms).
  say(text, kind = '') {
    const el = this.root.querySelector('.screen-msg');
    if (!el) return;
    el.className = `screen-msg msg ${kind}`;
    el.textContent = text;
  }

  startSave(save) {
    const s = this.state;
    Object.assign(s, { screen: 'loading', nationId: save.nationId, opponentId: save.opponentId, tutorial: false });
    this.render();
    setTimeout(() => this.onResume?.(save), 60);
  }

  fetchSlots() {
    if (this.slotsBusy) return;
    this.slotsBusy = true;
    const s = this.state;
    listSlots().then((list) => { s.slots = list; s.slotsErr = null; }).catch((err) => {
      if (err.code === 'signed_out') { this.slotsBusy = false; this.toSignIn(err.message); return; }
      s.slots = [];
      s.slotsErr = err.message;
    }).finally(() => {
      this.slotsBusy = false;
      if (!this.disposed && s.screen === 'load') this.render();
    });
  }

  render() {
    const s = this.state;
    const html = {
      title: () => this.title(),
      load: () => this.loadGame(),
      language: () => this.language(),
      graphics: () => this.graphics(),
      closed: () => this.closed(),
      feedback: () => this.feedback(),
      signin: () => this.signin(),
      register: () => this.register(),
      forgot: () => this.forgot(),
      code: () => this.code(),
      newpass: () => this.newpass(),
      profile: () => this.profile(),
      power: () => this.power(),
      game: () => this.gameMode(),
      nation: () => this.nation(),
      rivals: () => this.rivals(),
      lobby: () => this.lobby(),
      loading: () => this.loading(),
      guide: () => `${this.backBar('Training and field guide')}<div id="guideBox"></div>`,
    }[s.screen]?.() ?? this.title();
    this.root.innerHTML = `<div class="menu screen-${s.screen}">${html}</div>${s.exitAsk ? this.exitAsk() : ''}`;
    this.notice = null;
    this.guide?.dispose();
    this.guide = null;
    if (s.screen === 'guide') this.guide = new GuideView({ el: this.root.querySelector('#guideBox'), at: s.guide, stage: this.stage, onPractice: (d) => this.practise(d), onMove: (at) => { s.guide = at; }, sound: this.sound });
    if (s.screen === 'load' && !s.slots) this.fetchSlots();
    if (s.screen === 'lobby' && s.lobby?.status === 'open') this.startPolling(); else this.stopPolling();
    const first = this.root.querySelector('form [autofocus]');
    if (first && matchMedia('(pointer: fine)').matches) first.focus();
  }

  noticeHtml() {
    const n = this.notice;
    return n ? `<p class="msg ${n.kind || ''}" role="status">${esc(n.text)}</p>` : '';
  }

  crumbs(current) {
    const idx = STEPS.indexOf(current);
    return `<div class="crumbs">
      <button class="ibtn" data-go="back" aria-label="Back">${icon('back')}</button>
      ${STEPS.map((st, i) => `<span class="${i === idx ? 'on' : i < idx ? 'done' : ''}">${i + 1}. ${STEP_NAMES[st]}</span>`).join('')}
    </div>`;
  }

  backBar(label) {
    return `<div class="crumbs"><button class="ibtn" data-go="back" aria-label="Back">${icon('back')}</button><span class="on">${esc(label)}</span></div>`;
  }

  // ---------------------------------------------------------------- title + accounts

  // The start menu.
  title() {
    const online = api.online();
    const player = api.signedIn() ? api.player() : null;
    const sv = this.saved && (!online || player) ? this.saved : null;
    const account = player
      ? `<button class="btn big" data-go="profile">${icon('user')}<span>PROFILE</span></button>`
      : online ? `<button class="btn big" data-go="signin">${icon('user')}<span>SIGN IN</span></button>
        <button class="btn big" data-go="register">${icon('plus')}<span>CREATE ACCOUNT</span></button>` : '';
    const who = player ? `${icon('user')} <span>Signed in as <b>${esc(player.nickname)}</b></span>`
      : online ? `${icon('user')} <span>Sign in or create an account to play</span>` : `${icon('nation')} <span>Playing offline: Solo only</span>`;
    return `<div class="title">
      <div class="brand">
        <div class="flags">${NATIONS.map((n) => `<img alt="" src="${drawFlag(n, 96).url}">`).join('')}</div>
        <h1>12 Nations</h1>
        <p class="tagline">Command one of twelve superpowers in a real-time war for survival. Every missile, every tank, every hospital has a price.</p>
      </div>
      <div class="startcol">
        ${this.noticeHtml()}
        <nav class="startmenu" aria-label="Start menu">
          ${sv ? `<button class="btn big cont" data-go="continue">${icon('play')}<span>CONTINUE<small>${esc(sv.summary?.you || '')} vs ${esc(sv.summary?.foe || '')} · ${sv.summary?.minutes ?? 0} min in · saved ${savedAgo(sv.at)}</small></span></button>` : ''}
          <button class="btn primary big" data-go="play">${icon('play')}<span>PLAY</span></button>
          <button class="btn big" data-go="load">${icon('load')}<span>LOAD GAME</span></button>
          <button class="btn big" data-go="tutorial">${icon('book')}<span>TUTORIAL</span></button>
          ${account}
          <button class="btn big" data-go="intro">${icon('film')}<span>WATCH INTRO</span></button>
          ${online ? `<button class="btn big" data-go="feedback">${icon('idea')}<span>SEND FEEDBACK</span></button>` : ''}
          <button class="btn big exit" data-go="exit">${icon('exit')}<span>EXIT</span></button>
        </nav>
        <div class="row center extras">
          <p class="guest">${who}</p>
          <button class="ibtn" data-go="language" aria-label="Language" title="Language">${icon('globe')}</button>
          ${this.picture ? `<button class="ibtn" data-go="graphics" aria-label="Graphics" title="Graphics">${icon('graphics')}</button>` : ''}
          <button class="ibtn" data-go="sound" aria-label="${this.sound?.muted ? 'Turn sound on' : 'Turn sound off'}" title="Sound effects">${icon(this.sound?.muted ? 'mute' : 'sound')}</button>
          <button class="ibtn ${this.sound && !this.sound.musicOn ? 'off' : ''}" data-go="music" aria-label="${this.sound?.musicOn ? 'Turn music off' : 'Turn music on'}" title="Music">${icon('music')}</button>
        </div>
        ${iphoneBrowser() ? '<p class="ioshint">On iPhone, tap Share, then Add to Home Screen, to play full screen.</p>' : ''}
      </div>
      <p class="credit corner">Developer: <b>Omar Sharkia</b></p>
    </div>`;
  }

  // "Exit 12 Nations?" over the start menu.
  exitAsk() {
    return `<div class="menu-modal" role="dialog" aria-modal="true"><div class="card">
      <h2>EXIT 12 NATIONS?</h2>
      <p>Your battles are saved. Come back any time.</p>
      <div class="row">
        <button class="btn ghost" data-go="exit-no">NO</button>
        <button class="btn primary" data-go="exit-yes">${icon('exit')} YES, EXIT</button>
      </div>
    </div></div>`;
  }

  // Ideas and problems for the developer: the Feedback tab of the Sheet, and an email.
  feedback() {
    const fb = this.state.fb || {}, kind = fb.kind || 'idea';
    const seg = (v, label, ic) => `<button type="button" class="${kind === v ? 'on' : ''}" data-go="fb-kind" data-v="${v}" aria-pressed="${kind === v}">${icon(ic)} ${label}</button>`;
    return `<div class="auth">
      ${this.backBar('Send feedback')}
      <h2>${icon('idea')} Send feedback</h2>
      ${this.noticeHtml()}
      <form class="form" data-form="feedback" novalidate>
        <p class="note">Tell the developer about a new idea or something that needs fixing.</p>
        <div class="seg wide" role="group" aria-label="Kind of message">${seg('idea', 'New idea', 'idea')}${seg('issue', 'Something is wrong', 'alert')}</div>
        <label>Your message<textarea name="text" rows="6" maxlength="2000" dir="auto" required placeholder="${kind === 'idea' ? 'What would make the game better?' : 'What happened, and what were you doing?'}">${esc(fb.text || '')}</textarea></label>
        <p class="msg" role="alert"></p>
        <button class="btn primary" type="submit">Send</button>
      </form>
      <p class="note">Your name, your email, the game version and your device type are sent with it, so the developer can answer you by email.</p>
    </div>`;
  }

  // After EXIT, when the browser keeps the page open.
  closed() {
    return `<div class="title closed">
      <h1>12 Nations</h1>
      <p class="tagline">You left the game. You can close this tab or app now.</p>
      <div class="row center"><button class="btn primary big" data-go="reopen">${icon('play')}<span>OPEN THE GAME AGAIN</span></button></div>
    </div>`;
  }

  // LOAD GAME: the autosave on this device and the save slots.
  loadGame() {
    const s = this.state;
    const sv = this.saved;
    const online = api.online();
    const where = online ? 'Saved online: load them on any device where you sign in.' : 'Saved in this browser.';
    let list;
    if (!s.slots) list = '<p class="empty">Loading your saved battles…</p>';
    else {
      list = s.slots.map((o) => {
        if (o.auto) {
          const m = o.summary || {};
          return `<li class="slot auto"><span class="num">${icon('save')}</span><div><b>AUTO SAVE (ONLINE): ${esc(m.you || '')} vs ${esc(m.foe || '')}</b><small>${m.minutes ?? 0} min in · saved ${savedAgo(o.savedAt)}</small></div>
            <button class="btn primary" data-go="load-slot" data-v="0">${icon('play')} LOAD</button></li>`;
        }
        if (o.empty) return `<li class="slot empty"><span class="num">${o.slot}</span><div><b>SLOT ${o.slot}</b><small>Empty. Save a Solo battle here from the battle menu.</small></div></li>`;
        const m = o.summary || {};
        const flags = [m.nationId, m.opponentId].map((id) => NATION_BY_ID[id]).filter(Boolean).map((n) => `<img class="flag sm" alt="" src="${drawFlag(n, 72).url}">`).join('');
        return `<li class="slot"><span class="num">${o.slot}</span>${flags ? `<span class="flags2">${flags}</span>` : ''}
          <div><b>SLOT ${o.slot}: ${esc(m.you || '')} vs ${esc(m.foe || '')}</b><small>${m.minutes ?? 0} min in · ${esc(m.level || 'normal')} · ${m.power === 'equal' ? 'Equal Mode' : 'Real Mode'} · saved ${savedAgo(o.savedAt)}</small></div>
          <button class="btn primary" data-go="load-slot" data-v="${o.slot}">${icon('play')} LOAD</button>
          <button class="btn ${s.confirmDel === o.slot ? 'danger' : 'ghost'}" data-go="del-slot" data-v="${o.slot}" aria-label="Delete slot ${o.slot}">${s.confirmDel === o.slot ? 'Delete?' : icon('close')}</button></li>`;
      }).join('');
      list = `<ul class="slots">${list}</ul>`;
    }
    const auto = sv && (!online || api.signedIn()) ? `<li class="slot auto"><span class="num">${icon('save')}</span>
        <div><b>AUTOSAVE: ${esc(sv.summary?.you || '')} vs ${esc(sv.summary?.foe || '')}</b><small>This device · ${sv.summary?.minutes ?? 0} min in · saved ${savedAgo(sv.at)}</small></div>
        <button class="btn primary" data-go="continue">${icon('play')} LOAD</button></li>` : '';
    return `<div class="auth wide">
      ${this.backBar('LOAD GAME')}
      <h2>LOAD GAME</h2>
      ${this.noticeHtml()}
      ${auto ? `<ul class="slots">${auto}</ul>` : ''}
      ${list}
      ${s.slotsErr ? `<p class="msg">${esc(s.slotsErr)}</p>` : ''}
      <p class="note">${where} Save from the battle menu (☰ > Save game). Up to ${SLOTS} saved battles, plus an auto save every 5 minutes.</p>
      <p class="screen-msg msg" role="status"></p>
    </div>`;
  }

  // Interface language.
  langPicker() {
    const cur = currentLang();
    return `<div class="langs">${LANGS.map((l) => `<button class="btn ${cur === l.id ? 'primary' : ''}" data-go="lang" data-v="${l.id}" lang="${l.id}">${esc(l.native)}${l.id !== 'en' ? `<small>${esc(l.name)}</small>` : ''}</button>`).join('')}</div>`;
  }

  language() {
    return `<div class="auth">
      ${this.backBar('Language')}
      <h2>${icon('globe')} Language</h2>
      ${this.langPicker()}
      <p class="note">${api.signedIn() ? 'Your choice is saved to your account and follows you to every device.' : 'Signed-in players keep their language on every device.'}</p>
      <p class="screen-msg msg" role="status"></p>
    </div>`;
  }

  graphics() {
    return `<div class="auth">
      ${this.backBar('Graphics')}
      <h2>${icon('graphics')} Graphics</h2>
      ${gfxPicker('go')}
      <p class="note">Saved on this device. You can also change it during a battle from the menu (☰).</p>
    </div>`;
  }

  savedBattle() {
    try {
      const b = JSON.parse(localStorage.getItem('12n-battle') || 'null');
      return b && Date.now() - b.at < 6 * 3600000 ? b : null;
    } catch { return null; }
  }

  // A started lobby: everyone goes into the battle. Seat 0 (the host) runs it.
  async enterBattle(L, manual = false) {
    if (L.players?.length && L.players[0].seat === undefined) { this.say('Live battles need the latest server: paste the new server/Code.gs into Apps Script and publish a new version (see README).'); return; }
    if (!L.matchToken || L.seat == null) { this.say('This browser has no seat in the match.'); return; }
    if (this.entered === L.code && !manual) return;
    this.entered = L.code;
    const s = this.state;
    this.stopPolling();
    s.screen = 'loading';
    s.rivalsPlayers = L.players.map((p) => ({ nationId: p.nationId, nickname: p.ai ? 'Computer' : p.nickname, you: p.you }));
    this.render();
    // the host's browser runs the battle: pick up the newest save of this match
    let restore = null;
    if (L.seat === 0) {
      restore = readSave(rivalKey(L.code));
      if (!(L.age < 60000)) {
        try {
          const online = await loadMatch(L.code);
          if (online && (!restore || online.at > restore.at)) restore = online;
        } catch (err) {
          if (!restore) {
            // never start over just because the saved match could not be fetched
            this.entered = null;
            delete s.rivalsPlayers;
            s.screen = 'rivals';
            this.notice = { text: `${err.message} Your match is safe: try again in a moment.` };
            this.render();
            return;
          }
        }
      }
      if (this.disposed) return;
    }
    setTimeout(() => this.onStart({
      kind: 'rivals', power: L.powerMode, seed: L.seed, restore,
      rivals: { code: L.code, seat: L.seat, token: L.matchToken, players: L.players.map((p) => ({ nickname: p.nickname, nationId: p.nationId, seat: p.seat, ai: p.ai || '' })) },
    }), 80);
  }

  // The matches this player can carry on with the same group (kept by the game server).
  savedMatches() {
    const s = this.state;
    if (!s.matches) {
      if (!this.fetching) {
        this.fetching = true;
        listMatches().then((list) => { s.matches = list; }, () => { s.matches = []; }).finally(() => {
          this.fetching = false;
          if (!this.disposed && s.screen === 'rivals') this.renderMatches();
        });
      }
      return '<p class="empty">Loading your saved matches…</p>';
    }
    if (!s.matches.length) return '<p class="empty">None yet. A match is saved by itself every 5 minutes, and when the host picks Save and finish later.</p>';
    return `<ul class="slots">${s.matches.map((m) => `<li class="slot">
      <span class="flags2">${m.players.slice(0, 4).map((p) => NATION_BY_ID[p.nationId]).filter(Boolean).map((n) => `<img class="flag sm" alt="" src="${drawFlag(n, 72).url}">`).join('')}</span>
      <div><b>${m.players.map((p) => esc(p.nickname)).join(' vs ')}</b><small>${esc(m.code)} · ${m.minutes} min in · saved ${savedAgo(m.savedAt)} · ${m.isHost ? 'You are the host' : `Host: ${esc(m.players.find((p) => p.host)?.nickname || '')}`}</small></div>
      <button class="btn primary" data-go="rejoin" data-v="${esc(m.code)}">${icon('play')} RESUME</button>
      ${m.isHost ? `<button class="btn ${s.confirmDel === m.code ? 'danger' : 'ghost'}" data-go="del-match" data-v="${esc(m.code)}" aria-label="End this match for everyone">${s.confirmDel === m.code ? 'End it?' : icon('close')}</button>` : ''}</li>`).join('')}</ul>`;
  }
  renderMatches() { const el = this.root.querySelector('#matches'); if (el) el.innerHTML = this.savedMatches(); }

  signin() {
    const s = this.state;
    return `<div class="auth">
      ${this.backBar('Sign in')}
      <h2>Sign in</h2>
      ${this.noticeHtml()}
      <form class="form" data-form="signin" novalidate>
        <label>Email<input name="email" type="email" autocomplete="username" required value="${esc(s.email || '')}" autofocus></label>
        <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
        <p class="msg" role="alert"></p>
        <button class="btn primary" type="submit">Sign in</button>
        <div class="links">
          <button class="linkbtn" type="button" data-go="forgot">Forgot password?</button>
          <button class="linkbtn" type="button" data-go="register">Create an account</button>
        </div>
      </form>
      <p class="note">Three wrong passwords in a row lock the account. We then email a 6-digit code so you can unlock it and choose a new password.</p>
    </div>`;
  }

  register() {
    return `<div class="auth">
      ${this.backBar('Create account')}
      <h2>Create your account</h2>
      ${this.noticeHtml()}
      <form class="form" data-form="register" novalidate>
        <div class="two">
          <label>First name<input name="firstName" autocomplete="given-name" maxlength="40" required autofocus></label>
          <label>Last name<input name="lastName" autocomplete="family-name" maxlength="40" required></label>
        </div>
        <label>Date of birth<input name="dob" type="date" autocomplete="bday" min="1900-01-01" max="${new Date().toISOString().slice(0, 10)}" required></label>
        <label>Email<input name="email" type="email" autocomplete="email" required></label>
        <label>Game nickname<input name="nickname" autocomplete="nickname" minlength="3" maxlength="16" required><small>3 to 16 characters. You can change it later in your profile.</small></label>
        <div class="two">
          <label>Password<input name="password" type="password" autocomplete="new-password" minlength="8" required></label>
          <label>Repeat password<input name="confirm" type="password" autocomplete="new-password" minlength="8" required></label>
        </div>
        <p class="msg" role="alert"></p>
        <button class="btn primary" type="submit">Create account</button>
        <div class="links"><button class="linkbtn" type="button" data-go="signin">I already have an account</button></div>
      </form>
    </div>`;
  }

  forgot() {
    return `<div class="auth">
      ${this.backBar('Forgot password')}
      <h2>Reset your password</h2>
      ${this.noticeHtml()}
      <form class="form" data-form="forgot" novalidate>
        <p class="note">Enter your account's email. We'll send a 6-digit code that lets you choose a new password.</p>
        <label>Email<input name="email" type="email" autocomplete="email" required value="${esc(this.state.email || '')}" autofocus></label>
        <p class="msg" role="alert"></p>
        <button class="btn primary" type="submit">Email me a code</button>
      </form>
    </div>`;
  }

  code() {
    return `<div class="auth">
      ${this.backBar('Enter code')}
      <h2>Check your email</h2>
      ${this.noticeHtml()}
      <form class="form" data-form="code" novalidate>
        <label>6-digit code sent to ${esc(this.state.email || 'your email')}
          <input class="code-input" name="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required autofocus></label>
        <p class="msg" role="alert"></p>
        <button class="btn primary" type="submit">Verify code</button>
        <div class="links"><button class="linkbtn" type="button" data-go="resend">Send a new code</button></div>
        <p class="screen-msg msg" role="status"></p>
      </form>
      <p class="note">The code works for 15 minutes. Check your spam folder if it doesn't arrive.</p>
    </div>`;
  }

  newpass() {
    return `<div class="auth">
      ${this.backBar('New password')}
      <h2>Choose a new password</h2>
      ${this.noticeHtml()}
      <form class="form" data-form="newpass" novalidate>
        <label>New password<input name="password" type="password" autocomplete="new-password" minlength="8" required autofocus></label>
        <label>Repeat new password<input name="confirm" type="password" autocomplete="new-password" minlength="8" required></label>
        <p class="msg" role="alert"></p>
        <button class="btn primary" type="submit">Save and sign in</button>
      </form>
      <p class="note">Saving unlocks your account and signs out your other devices. This page works once.</p>
    </div>`;
  }

  profile() {
    const p = api.player();
    if (!p) return this.signin();
    return `<div class="auth">
      ${this.backBar('Profile')}
      <h2>${esc(p.nickname)}</h2>
      ${this.noticeHtml()}
      <dl class="facts">
        <dt>Name</dt><dd>${esc(p.firstName)} ${esc(p.lastName)}</dd>
        <dt>Email</dt><dd>${esc(p.email)}</dd>
        <dt>Date of birth</dt><dd>${esc(p.dob)}</dd>
      </dl>
      <form class="form" data-form="profile" novalidate>
        <label>Game nickname<input name="nickname" value="${esc(p.nickname)}" minlength="3" maxlength="16" required></label>
        <p class="msg" role="alert"></p>
        <button class="btn primary" type="submit">Save nickname</button>
      </form>
      <h3 class="sub">${icon('globe')} Language</h3>
      ${this.langPicker()}
      <div class="row"><button class="btn ghost" data-go="logout">Sign out</button></div>
      <p class="screen-msg msg" role="status"></p>
    </div>`;
  }

  // ---------------------------------------------------------------- match setup

  power() {
    return `${this.crumbs('power')}
    <h2>Choose the balance of power</h2>
    <div class="cards two">
      <button class="mode-card" data-go="power" data-v="equal">
        <div class="art equal"><i></i><i></i></div>
        <h3>Equal Mode</h3>
        <p>A fair fight. Every nation gets the same resources, the same land, five identical buildings and five identical units.</p>
        <ul><li>Victory comes from strategy alone</li><li>Mirrored terrain</li></ul>
      </button>
      <button class="mode-card" data-go="power" data-v="real">
        <div class="art real"><i></i><i></i><i></i></div>
        <h3>Real Mode</h3>
        <p>The world as it is. Each nation starts with its real strengths and weaknesses: economy, oil, minerals, people, navy, air force and army.</p>
        <ul><li>Asymmetric units, stats and maps</li><li>Builder plus four signature units</li></ul>
      </button>
    </div>`;
  }

  gameMode() {
    const tag = !api.online() ? 'Needs game server' : api.signedIn() ? 'Lobbies open' : 'Sign in to play';
    return `${this.crumbs('game')}
    <h2>Choose how to play</h2>
    <div class="cards three">
      <div class="mode-col">
        <button class="mode-card" data-go="game" data-v="solo">
          <h3>Solo</h3>
          <p>One on one against the computer. You pick your nation; the AI picks its own.</p>
          <span class="pill-tag ok">Available</span>
        </button>
        <div class="mini-board" data-mini="solo">${this.miniBoard('solo')}</div>
      </div>
      <div class="mode-col">
        <button class="mode-card" data-go="game" data-v="rivals">
          <h3>Rivals</h3>
          <p>A private match for 2 to 12 players. Share a 6-character invitation code by email or WhatsApp.</p>
          <span class="pill-tag">${tag}</span>
        </button>
        <div class="mini-board" data-mini="rivals">${this.miniBoard('rivals')}</div>
      </div>
      <div class="mode-col">
        <button class="mode-card" disabled>
          <h3>Rivals Random</h3>
          <p>Matchmaking with players around the world.</p>
          <span class="pill-tag soon">Coming soon</span>
        </button>
      </div>
    </div>`;
  }

  statBars(n) {
    const s = this.state.power === 'equal' ? EQUAL_STATS : n.stats;
    const avg = (...k) => k.reduce((a, x) => a + s[x], 0) / k.length;
    const bars = [
      ['Economy', s.economy], ['Military', avg('naval', 'air', 'ground', 'missile')],
      ['Resources', avg('oil', 'minerals', 'land')], ['Society', avg('education', 'health', 'entertainment')],
    ];
    return `<div class="bars">${bars.map(([k, v]) => `<div><small>${k}</small><span><i style="width:${v.toFixed(0)}%"></i></span></div>`).join('')}</div>`;
  }

  nation() {
    const s = this.state;
    const sel = s.nationId ? NATION_BY_ID[s.nationId] : null;
    const equal = s.power === 'equal';
    const detail = sel ? `<div class="detail">
        <img class="flag xl" alt="" src="${drawFlag(sel, 240).url}">
        <div>
          <h3>${esc(sel.name)}</h3>
          ${equal ? '<p class="note">Equal Mode: every nation starts with identical resources, land, buildings and units.</p>' : `
          <div class="sw"><div><h4>Strengths</h4><ul>${sel.strengths.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>
          <div><h4>Weaknesses</h4><ul>${sel.weaknesses.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div></div>
          <p class="note">Starts with: Builder, ${sel.startUnits.map((u) => esc(UNITS[u].name)).join(', ')}${sel.nuclear ? ' · Nuclear power' : ''}</p>`}
          ${this.statBars(sel)}
        </div>
        <div class="levels" role="group" aria-label="Difficulty">
          ${[['easy', 'Easy', 'One attack at a time'], ['normal', 'Normal', 'Land, sea and air, adapts to you'], ['hard', 'Hard', 'Attacks from all sides, never gives up']].map(([v, n, t]) => `<button class="lvl-btn ${s.level === v ? 'on' : ''}" data-go="level" data-v="${v}" title="${t}"><b>${n}</b><small>${t}</small></button>`).join('')}
        </div>
        <button class="btn primary big" data-go="deploy">Deploy ${icon('play')}</button>
      </div>` : '<div class="detail empty"><p>Pick a nation to command. The computer will choose its own.</p></div>';
    return `${this.crumbs('nation')}
    <h2>Choose your nation <small>${equal ? 'Equal Mode' : 'Real Mode'} · Solo</small></h2>
    <div class="nations">${NATIONS.map((n) => `
      <button class="nation ${s.nationId === n.id ? 'on' : ''}" data-go="nation" data-v="${n.id}" style="--team:${n.color}">
        <img class="flag" alt="" src="${drawFlag(n, 120).url}">
        <b>${esc(n.name)}</b>
        ${equal ? '' : `<small>${esc(n.strengths[0])}</small>`}
      </button>`).join('')}
    </div>
    <section class="board" data-board="solo">${this.board('solo')}</section>
    ${detail}`;
  }

  // ---------------------------------------------------------------- Rivals

  rivals() {
    const s = this.state;
    const online = api.online();
    const signedIn = api.signedIn();
    const ready = online && signedIn;
    let alert = '';
    if (!online) alert = '<p class="msg">The game server is not connected, so Rivals is unavailable. Solo is fully playable.</p>';
    else if (!signedIn) alert = `<p class="msg">Sign in to create or join a Rivals lobby. <button class="linkbtn" data-go="signin" data-after="rivals">Sign in</button></p>`;
    const saved = ready ? this.savedBattle() : null;
    return `${this.backBar('Rivals')}
    <h2>Rivals: private match <small>${s.power === 'real' ? 'Real Mode' : 'Equal Mode'}</small></h2>
    ${alert}
    ${this.noticeHtml()}
    ${saved ? `<div class="row"><button class="btn primary" data-go="rejoin">${icon('play')} Return to battle ${esc(saved.code)}</button></div>` : ''}
    <div class="cards two">
      <div class="mode-card static">
        <h3>Create a lobby</h3>
        <p>Choose how many nations will fight. You'll get a 6-character code to share.</p>
        <div class="stepper">
          <button class="ibtn" data-go="players" data-v="-1" aria-label="Fewer players">−</button>
          <b>${s.players}</b><span>players</span>
          <button class="ibtn" data-go="players" data-v="1" aria-label="More players">${icon('plus')}</button>
        </div>
        <button class="btn primary" data-go="create-lobby" ${ready ? '' : 'disabled'}>Create lobby</button>
      </div>
      <form class="mode-card static" data-form="join" novalidate>
        <h3>Join with a code</h3>
        <p>Enter the code your host sent you.</p>
        <input class="code" name="code" maxlength="6" placeholder="ABC234" autocomplete="off" autocapitalize="characters" spellcheck="false" ${ready ? '' : 'disabled'}>
        <p class="msg" role="alert"></p>
        <button class="btn" type="submit" ${ready ? '' : 'disabled'}>Join</button>
      </form>
    </div>
    <p class="screen-msg msg" role="status"></p>
    ${ready ? `<section class="saved-matches"><h3>${icon('save')} Saved matches</h3>
      <p class="note">Carry on with the same group: the host presses Resume, then everyone else does.</p>
      <div id="matches">${this.savedMatches()}</div></section>` : ''}
    <ul class="rules">
      <li>2 to 12 players. Last nation standing wins.</li>
      <li>The host may start before everyone has joined only if every player who has joined approves. Never with fewer than 2.</li>
      <li>In the lobby the host can tick AI beside any free seat: the computer plays it with a random nation.</li>
      <li>Any player can surrender, after confirming.</li>
    </ul>
    <section class="board" data-board="rivals">${this.board('rivals')}</section>`;
  }

  // ---------------------------------------------------------------- leaderboards

  // Fetches a board once a minute at most; the screen updates when it arrives.
  boardData(mode, mini = false) {
    const s = this.state;
    const q = { mode, view: mini ? 'players' : s.board.view, sort: mini ? 'time' : s.board.sort, level: mode === 'solo' && !mini ? s.level : '' };
    const key = `${q.mode}:${q.view}:${q.sort}:${q.level}`;
    let c = this.boards.get(key);
    if (!c || (!c.busy && Date.now() - c.at > 60000)) {
      c = { busy: true, at: Date.now(), data: c?.data || null, err: null };
      this.boards.set(key, c);
      if (q.view === 'rivals' && !api.signedIn()) {
        c.busy = false;
        c.err = api.online() ? 'Sign in to see the players you have met in Rivals.' : 'My rivals needs the game server.';
      } else {
        fetchBoard(q).then((d) => { c.data = d; c.err = null; }).catch((err) => { c.err = err.message; })
          .finally(() => { c.busy = false; c.at = Date.now(); if (!this.disposed) this.renderBoards(); });
      }
    }
    return c;
  }

  // Refreshes only the leaderboards on screen (forms keep what was typed).
  renderBoards() {
    for (const el of this.root.querySelectorAll('[data-board]')) el.innerHTML = this.board(el.dataset.board);
    for (const el of this.root.querySelectorAll('[data-mini]')) el.innerHTML = this.miniBoard(el.dataset.mini);
  }

  miniBoard(mode) {
    const c = this.boardData(mode, true);
    const rows = c.data?.rows?.slice(0, 3) || [];
    const body = rows.length ? `<ol>${rows.map((r) => `<li class="${r.you ? 'you' : ''}"><span class="rk">${r.rank}</span><img class="flag" alt="" src="${drawFlag(NATION_BY_ID[r.nationId] || NATIONS[0], 40).url}"><b>${esc(r.name || 'You')}</b><span class="tm">${fmtClock(r.time)}</span><small>${r.lost} lost</small></li>`).join('')}</ol>`
      : `<p class="empty">${c.busy ? 'Loading…' : c.err ? esc(c.err) : 'No wins yet. Be the first.'}</p>`;
    return `<h4>${icon('trophy')} Fastest wins</h4>${body}`;
  }

  board(mode) {
    const s = this.state, b = s.board;
    const c = this.boardData(mode);
    const d = c.data && c.data.view === b.view && c.data.sort === b.sort ? c.data : null;
    const nations = b.view === 'nations';
    let rows = d?.rows || [];
    if (nations && d) {
      // all 12 nations: those with a win first, the rest after them
      const seen = new Set(rows.map((r) => r.nationId));
      rows = rows.concat(NATIONS.filter((n) => !seen.has(n.id)).map((n) => ({ rank: null, nationId: n.id, time: null, lost: null, wins: 0 })));
    }
    const seg = (act, v, label, on) => `<button class="${on ? 'on' : ''}" data-go="${act}" data-v="${v}" aria-pressed="${on}">${label}</button>`;
    const row = (r) => {
      const n = NATION_BY_ID[r.nationId] || NATIONS[0];
      const who = nations ? esc(n.name) : `${esc(r.name || 'You')}${r.you ? ' <i class="you-tag">You</i>' : ''}`;
      return `<tr class="${r.you ? 'you' : ''} ${r.rank == null ? 'none' : ''}"><td class="rk">${r.rank ?? '–'}</td><td class="who"><img class="flag" alt="" src="${drawFlag(n, 40).url}"><span>${who}${!nations && mode === 'solo' && r.level && !s.level ? ` <small>${esc(LEVEL_NAMES[r.level] || r.level)}</small>` : ''}</span></td><td>${r.time == null ? '–' : fmtClock(r.time)}</td><td>${r.lost == null ? '–' : r.lost}</td><td>${r.wins || '–'}</td></tr>`;
    };
    const status = c.err ? `<p class="board-msg">${esc(c.err)}${c.err.startsWith('Sign in') ? ` <button class="linkbtn" data-go="signin" data-after="${s.screen}">Sign in</button>` : ''}</p>`
      : !d ? '<p class="board-msg">Loading…</p>'
        : !d.rows.length ? `<p class="board-msg">${b.view === 'rivals' ? 'No wins yet among the players you have met in Rivals.' : 'No wins yet. Win a battle to take the first place.'}</p>` : '';
    return `<div class="board-head">
        <h3>${icon('trophy')} Leaderboard <small>${mode === 'solo' ? 'Solo' : 'Rivals'}</small></h3>
        <div class="seg" role="group" aria-label="Rank by">${seg('board-sort', 'time', 'Fastest win', b.sort === 'time')}${seg('board-sort', 'lost', 'Fewest units lost', b.sort === 'lost')}</div>
        <div class="seg" role="group" aria-label="Show">${seg('board-view', 'players', `Top ${BOARD_SIZE}`, b.view === 'players')}${seg('board-view', 'nations', '12 nations', nations)}${seg('board-view', 'rivals', 'My rivals', b.view === 'rivals')}</div>
        ${mode === 'solo' ? `<div class="seg" role="group" aria-label="Difficulty">${['easy', 'normal', 'hard'].map((l) => seg('board-level', l, LEVEL_NAMES[l], s.level === l)).join('')}</div>` : ''}
      </div>
      ${rows.length && !c.err ? `<table class="board-table">
        <thead><tr><th>#</th><th>${nations ? 'Nation' : 'Player'}</th><th>Best time</th><th>Fewest lost</th><th>Wins</th></tr></thead>
        <tbody>${rows.map(row).join('')}</tbody>
        ${d.me ? `<tfoot>${row(d.me)}</tfoot>` : ''}
      </table>` : ''}
      ${status}
      ${d?.local ? '<p class="board-note">No game server: these are the wins on this device.</p>' : ''}`;
  }

  openLobby(lobby) {
    this.state.lobby = lobby;
    this.state.screen = 'lobby';
    this.render();
    if (lobby.status === 'started') this.enterBattle(lobby);
  }

  showLobby(lobby) {
    if (this.state.screen !== 'lobby') return;
    this.state.lobby = lobby;
    this.render();
    if (lobby.status === 'started') this.enterBattle(lobby);
  }

  startPolling() {
    if (this.poll) return;
    this.poll = setInterval(async () => {
      const code = this.state.lobby?.code;
      if (!code || this.polling) return;
      this.polling = true;
      try {
        const lobby = await api.lobbyState(code);
        if (!this.disposed && this.state.screen === 'lobby' && JSON.stringify(lobby) !== JSON.stringify(this.state.lobby)) this.showLobby(lobby);
      } catch (err) {
        if (err.code === 'signed_out') this.toSignIn(err.message);
      } finally {
        this.polling = false;
      }
    }, POLL_MS);
  }

  stopPolling() {
    clearInterval(this.poll);
    this.poll = null;
  }

  async leaveLobby() {
    const s = this.state;
    const code = s.lobby?.code;
    this.stopPolling();
    s.lobby = null;
    s.screen = 'rivals';
    this.render();
    if (code) { try { await api.leaveLobby(code); } catch { /* the server clears old lobbies */ } }
  }

  inviteText(code) {
    const url = `${location.origin}${location.pathname}`;
    return `Join my 12 Nations Rivals match. Invitation code: ${code}. Play at ${url}`;
  }

  async copyCode(el) {
    const code = this.state.lobby?.code;
    try {
      await navigator.clipboard.writeText(code);
      this.say('Code copied.', 'ok');
    } catch {
      this.say(`Copy this code: ${code}`, 'ok');
    }
    if (el) el.blur();
  }

  lobby() {
    const s = this.state;
    const L = s.lobby;
    if (!L) return this.rivals();
    const joined = L.players.length;
    const me = L.players.find((p) => p.you) || {};
    const taken = new Map(L.players.filter((p) => p.nationId && !p.you && !p.ai).map((p) => [p.nationId, p.nickname]));
    const setup = L.isHost && L.status === 'open'; // the host may give seats to the computer
    const tick = (on, act, seat) => `<button class="tick ${on ? 'on' : ''}" role="checkbox" aria-checked="${on}" data-go="${act}" data-v="${seat ?? ''}" title="${on ? 'Take this seat back from the computer' : 'Give this seat to the computer'}"><i>${on ? icon('check') : ''}</i><span>AI</span></button>`;
    const text = this.inviteText(L.code);
    const players = L.players.map((p) => {
      const n = p.nationId ? NATION_BY_ID[p.nationId] : null;
      if (p.ai) {
        return `<li class="ai">
        ${n ? `<img class="flag" alt="" src="${drawFlag(n, 72).url}">` : '<span class="flag empty"></span>'}
        <div><b>${icon('robot')} Computer</b><small>${n ? esc(n.name) : ''}</small></div>
        ${setup ? `<div class="seg" role="group" aria-label="Difficulty">${Object.entries(LEVEL_NAMES).map(([l, name]) => `<button class="${p.ai === l ? 'on' : ''}" data-go="ai-level" data-v="${p.seat}" data-l="${l}" aria-pressed="${p.ai === l}">${name}</button>`).join('')}</div>${tick(true, 'ai-off', p.seat)}` : `<span class="state ok">${LEVEL_NAMES[p.ai] || ''}</span>`}
      </li>`;
      }
      const status = p.host ? 'Host' : p.approvedStart ? `${icon('check')} Approves early start` : 'Waiting';
      return `<li class="${p.you ? 'you' : ''}">
        ${n ? `<img class="flag" alt="" src="${drawFlag(n, 72).url}">` : '<span class="flag empty"></span>'}
        <div><b><span translate="no">${esc(p.nickname)}</span>${p.you ? ' <span>(you)</span>' : ''}</b><small>${n ? esc(n.name) : 'No nation yet'}</small></div>
        <span class="state ${p.approvedStart ? 'ok' : ''}">${status}</span>
      </li>`;
    }).join('');
    const open = Array.from({ length: Math.max(0, L.expectedPlayers - joined) }, () => `<li class="open"><span class="flag empty"></span><div><small>Open seat</small></div>${setup ? tick(false, 'ai-on') : ''}</li>`).join('');

    let actions = '';
    if (L.status === 'started') {
      actions = `<p class="msg ok">The battle has started: ${joined} nations, ${L.powerMode === 'real' ? 'Real' : 'Equal'} Mode. ${L.isHost ? 'You are the host: the battle runs in your browser, so keep the tab open.' : 'The host runs the battle; you join it live.'}</p>
        <div class="row"><button class="btn primary big" data-go="enter-battle">Enter battle ${icon('play')}</button><button class="btn" data-go="back">Back to Rivals</button></div>`;
    } else if (L.status === 'finished') {
      actions = `<p class="msg">This match is over.</p><div class="row"><button class="btn" data-go="back">Back to Rivals</button></div>`;
    } else if (L.status === 'closed') {
      actions = `<p class="msg">The host closed this lobby.</p><div class="row"><button class="btn" data-go="back">Back to Rivals</button></div>`;
    } else if (L.isHost) {
      const early = joined < L.expectedPlayers;
      const hint = joined < 2 ? 'Waiting for at least one more player. Tick AI beside a seat to let the computer play it.'
        : !early ? 'Everyone is here.'
        : canStartLobby(L) ? 'Everyone who joined approves an early start.'
        : 'Fewer players than declared, so every player who joined must approve an early start.';
      actions = `<div class="row"><button class="btn primary big" data-go="start-lobby" ${L.canStart ? '' : 'disabled'}>Start match ${icon('play')}</button></div>
        <p class="note">${hint} Players without a nation get a random one at the start.</p>`;
    } else {
      actions = `<div class="row">${me.approvedStart
        ? `<button class="btn" data-go="approve" data-v="0">${icon('check')} Early start approved (tap to withdraw)</button>`
        : '<button class="btn primary" data-go="approve" data-v="1">Approve early start</button>'}</div>
        <p class="note">If fewer players join than the host declared, the host can start only when everyone approves.</p>`;
    }

    const picker = L.status === 'open' ? `<h3 class="pick-title">Your nation</h3>
      <div class="nations small">${NATIONS.map((n) => {
        const by = taken.get(n.id);
        return `<button class="nation ${me.nationId === n.id ? 'on' : ''}" data-go="lobby-nation" data-v="${n.id}" style="--team:${n.color}" ${by ? `disabled title="Taken by ${esc(by)}"` : ''}>
          <img class="flag" alt="" src="${drawFlag(n, 120).url}"><b>${esc(n.name)}</b>${by ? `<small>${esc(by)}</small>` : ''}
        </button>`;
      }).join('')}</div>` : '';

    return `<div class="crumbs"><button class="ibtn" data-go="back" aria-label="Leave lobby">${icon('back')}</button><span class="on">Rivals lobby</span></div>
    <h2><span>Lobby</span> <span translate="no">${esc(L.code)}</span> <small>${L.powerMode === 'real' ? 'Real Mode' : 'Equal Mode'} · ${joined} of ${L.expectedPlayers} players joined</small></h2>
    <div class="lobby">
      <div class="invite">
        <small>Invitation code</small>
        <b class="bigcode" translate="no">${esc(L.code)}</b>
        <div class="row">
          <button class="btn" data-go="copy-code">${icon('copy')} Copy</button>
          <a class="btn" href="https://wa.me/?text=${encodeURIComponent(text)}" target="_blank" rel="noopener">${icon('chat')} WhatsApp</a>
          <a class="btn" href="mailto:?subject=${encodeURIComponent('Join my 12 Nations match')}&body=${encodeURIComponent(text)}">${icon('mail')} Email</a>
        </div>
        <p class="note">Friends sign in, choose Rivals and enter this code.</p>
      </div>
      <div>
        <ul class="seats">${players}${open}</ul>
        ${actions}
        <p class="screen-msg msg" role="status"></p>
      </div>
    </div>
    ${picker}`;
  }

  loading() {
    const s = this.state;
    if (s.rivalsPlayers) {
      return `<div class="versus many">${s.rivalsPlayers.map((p) => {
        const n = NATION_BY_ID[p.nationId];
        return `<div><img class="flag xl" alt="" src="${drawFlag(n, 160).url}"><b>${esc(n.name)}</b><small>${esc(p.nickname)}${p.you ? ' (you)' : ''}</small></div>`;
      }).join('')}</div>
      <p class="center note">Connecting the battle…</p>`;
    }
    const a = NATION_BY_ID[s.nationId], b = NATION_BY_ID[s.opponentId];
    return `<div class="versus">
      <div><img class="flag xl" alt="" src="${drawFlag(a, 240).url}"><b>${esc(a.name)}</b><small>You</small></div>
      <span class="vs">vs</span>
      <div><img class="flag xl" alt="" src="${drawFlag(b, 240).url}"><b>${esc(b.name)}</b><small>Computer</small></div>
    </div>
    ${s.tutorial ? '<p class="center note">Tutorial: the computer holds back while you learn.</p>' : ''}
    <p class="center note">Generating the theatre of war…</p>`;
  }
}

// Safari on iPhone has no full screen for web pages; a game added to the Home
// Screen opens without the browser bars.
function iphoneBrowser() {
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;
  return /iPhone|iPod/.test(navigator.userAgent) && !standalone;
}

const LEVEL_NAMES = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };

// 754 -> "12:34", 4000 -> "1:06:40"
function fmtClock(sec) {
  const t = Math.max(0, Math.round(sec));
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), x = t % 60;
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`;
}

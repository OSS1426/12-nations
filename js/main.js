// Boot: renderer, scene, menu backdrop, sound and the match lifecycle
// (Solo against the computer, the Tutorial, and live Rivals battles).

import * as THREE from 'three';
import { Menus } from './ui/menus.js';
import { HUD } from './ui/hud.js';
import { Match } from './game/match.js';
import { AIController } from './game/ai.js';
import { CameraRig } from './game/camera.js';
import { Controller } from './game/input.js';
import { Planner } from './game/planner.js';
import { LAYOUTS } from './game/mapgen.js';
import { World } from './game/world.js';
import { Tutorial } from './game/tutorial.js';
import { Drill } from './game/drills.js';
import { Stage } from './ui/stage.js';
import { Intro } from './game/intro.js';
import { setupScene } from './game/scene.js';
import { SkyFx } from './game/skyfx.js';
import { Picture, GFX, LEVEL_NAMES } from './game/gfx.js';
import { setModelLook, warmModels } from './game/models.js';
import { FLEET } from './game/models/fleet.js';
import { LIGHTS } from './game/particles.js';
import { Sound } from './audio/sound.js';
import { NetLink } from './net/link.js';
import { HostSync, ClientSync } from './net/sync.js';
import { Chat } from './net/chat.js';
import { NATIONS, nationProfile } from './data/nations.js';
import { api } from './net/api.js';
import { Diary } from './net/diary.js';
import { Voice } from './net/voice.js';
import { saveKey, rivalKey, readSave, writeSave, clearSave, serialize } from './game/save.js';
import { listSlots, saveSlot, autoSave, dropAutoSave, saveMatch, endMatch as closeMatch } from './game/slots.js';
import { recordWin } from './game/scores.js';
import { initLang, properNames } from './i18n.js';

const canvas = document.getElementById('scene');
const uiRoot = document.getElementById('ui');
const overlay = document.getElementById('overlay');
const mobile = matchMedia('(pointer: coarse)').matches;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: 'high-performance' });
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 1, 3200);
const look = setupScene(renderer, scene);
FLEET.attach(scene);
LIGHTS.attach(scene);
// Graphics quality (Auto, Low, Medium, High, Ultra) and the effect chain.
const picture = new Picture(renderer, scene, camera, look);
LIGHTS.quality(GFX.p.post);
picture.onChange = (p) => {
  setModelLook(p.standard);
  LIGHTS.quality(p.post);
  app.match?.applyQuality();
  app.preview?.world?.setQuality?.();
};
picture.onDrop = (level) => app.hud?.toast({ text: `Graphics set to ${LEVEL_NAMES[level]} to keep the game smooth. Change it in the menu.`, kind: 'info' });

const stage = new Stage(renderer, scene); // the turning models of the field guide
const sound = new Sound();
const unlock = () => sound.unlock();
window.addEventListener('pointerdown', unlock);
// Safari on iPhone and iPad only lets sound start when a touch ends
window.addEventListener('pointerup', unlock);
window.addEventListener('touchend', unlock);
window.addEventListener('keydown', unlock);

// Phones and tablets play in landscape: full screen and an orientation lock
// where the browser allows it; elsewhere a "turn your phone" screen in portrait.
if (mobile) {
  const landscape = () => {
    const el = document.documentElement;
    const lock = () => { try { screen.orientation?.lock?.('landscape')?.catch?.(() => {}); } catch { /* not supported */ } };
    const full = document.fullscreenElement || document.webkitFullscreenElement;
    // Safari on iPhone has no full screen for pages: add the game to the Home Screen instead
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!full && req) {
      try {
        const r = req.call(el, { navigationUI: 'hide' });
        if (r?.then) r.then(lock, lock); else lock();
      } catch { lock(); }
    } else lock();
  };
  window.addEventListener('pointerup', landscape, { once: true });
  const again = () => { if (!document.fullscreenElement && !document.webkitFullscreenElement) window.addEventListener('pointerup', landscape, { once: true }); };
  document.addEventListener('fullscreenchange', again);
  document.addEventListener('webkitfullscreenchange', again);
}

// Signed-in players are signed out after 2 hours without any activity,
// but never while a battle is running.
const IDLE_LIMIT = 2 * 3600 * 1000;
let lastActive = Date.now(), lastWrite = 0;
const markActive = () => {
  lastActive = Date.now();
  if (lastActive - lastWrite > 30000) {
    lastWrite = lastActive;
    try { localStorage.setItem('12n-active', String(lastActive)); } catch { /* storage unavailable */ }
  }
};
for (const ev of ['pointerdown', 'keydown', 'wheel']) window.addEventListener(ev, markActive, { passive: true });
// atBoot: the app was closed, so only the stored time of the last activity counts.
function idleCheck(atBoot = false) {
  if (app.match && !app.match.over) { markActive(); return false; }
  let stored = 0;
  try { stored = +localStorage.getItem('12n-active') || 0; } catch { /* storage unavailable */ }
  const last = atBoot ? stored || Date.now() : Math.max(lastActive, stored);
  if (!api.signedIn() || Date.now() - last <= IDLE_LIMIT) return false;
  const notice = 'You were signed out after 2 hours without activity.';
  api.logout('idle').then(() => {
    if (app.menus) { app.menus.dispose(); app.menus = null; showMenu({ screen: 'title', notice }); }
  });
  return notice;
}
setInterval(idleCheck, 60000);

const app = { menus: null, preview: null, match: null, rig: null, ctrl: null, hud: null, planner: null, ais: [], last: null, link: null, sync: null, tutorial: null, intro: null };
window.__game = app; // handy for debugging from the console
const diary = new Diary({ busy: () => !!app.match && !app.match.over && !app.match.paused, active: () => lastActive });
app.three = { renderer, scene, camera, look, picture };

// The battle HUD is laid out for a 1180 x 700 screen and scaled to fit the
// device: on a phone in landscape it ends up at about half size.
function fitUi(w, h) {
  const z = Math.max(0.5, Math.min(1, h / 700, w / 1180));
  document.documentElement.style.setProperty('--z', z.toFixed(3));
}
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  picture.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  fitUi(w, h);
}
window.addEventListener('resize', resize);
resize();

// ------------------------------------------------------------------ menu
function showMenu(state = {}) {
  document.body.classList.remove('in-match');
  sound.setMood('menu');
  if (!app.preview) {
    const picks = [...NATIONS].sort(() => Math.random() - 0.5).slice(0, 2);
    const world = new World({ players: picks.map((n) => ({ nation: n, profile: nationProfile(n, 'real') })), seed: Math.floor(Math.random() * 1e6), mode: 'real' });
    const root = new THREE.Group();
    root.add(world.buildMesh());
    world.decorate?.(root);
    scene.add(root);
    app.preview = { root, world, angle: 0 };
  }
  app.menus = new Menus(uiRoot, { stage, onStart: startMatch, onIntro: playIntro, onResume: resumeSaved, onExit: leaveSite, sound, picture, state, saved: savedGame() });
}

// ------------------------------------------------------------------ checkpoints
const currentKey = () => saveKey(api.signedIn() ? api.player() : null);
function savedGame() { return readSave(currentKey()); }
function canSave() { const m = app.match; return !!(m && m.role === 'solo' && !m.tutorial && !m.over && m.local.alive && app.last?.kind === 'solo'); }
function currentSave() {
  const o = app.last;
  return serialize(app.match, { power: o.power, nationId: o.nationId, opponentId: o.opponentId, level: o.level, ais: aiStates() });
}
function saveNow() {
  if (canSaveRivals()) return writeSave(rivalKey(app.last.rivals.code), rivalSave());
  if (!canSave()) return false;
  return writeSave(currentKey(), currentSave());
}
// A Rivals match lives in the host's browser: it is kept there, and on the
// game server so the same group can resume it later or on another device.
function canSaveRivals() { const m = app.match; return !!(m && m.role === 'host' && !m.over && app.last?.rivals); }
const aiStates = () => app.ais.map((a) => ({ index: a.index, state: a.state() }));
function rivalSave() { return serialize(app.match, { kind: 'rivals', power: app.last.power, code: app.last.rivals.code, ais: aiStates() }); }
async function saveRivalsOnline() {
  if (!canSaveRivals()) return false;
  const code = app.last.rivals.code, save = rivalSave();
  writeSave(rivalKey(code), save);
  await saveMatch(code, save);
  return true;
}
// Auto save: this browser every few seconds, the game server every 5 minutes.
const AUTOSAVE = { solo: 30, rivals: 15, online: 300 };
const autosave = { local: 0, online: 0, busy: false };
function autosaveTick(dt) {
  const m = app.match, rivals = canSaveRivals();
  if (!rivals && (!canSave() || m.paused)) return;
  autosave.local += dt; autosave.online += dt;
  if (autosave.local > (rivals ? AUTOSAVE.rivals : AUTOSAVE.solo)) { autosave.local = 0; saveNow(); }
  if (autosave.online <= AUTOSAVE.online || autosave.busy) return;
  autosave.online = 0;
  autosave.busy = true;
  const quiet = autosave.first;
  autosave.first = false;
  (rivals ? saveRivalsOnline() : autoSave(currentSave())).then(() => {
    if (app.match === m && !quiet) m.dispatchEvent(new CustomEvent('notify', { detail: { text: rivals ? 'Auto save: the match is safe, everyone can come back to it' : 'Battle auto-saved', kind: 'info' } }));
  }).catch((err) => {
    if (app.match !== m) return;
    const old = err.code === 'bad_request';
    if (!old || !autosave.told) m.dispatchEvent(new CustomEvent('notify', { detail: { text: old ? 'Saved on this device only: the game server needs its update to save online' : 'Auto save could not reach the game server. Saved on this device', kind: 'warn' } }));
    if (old) autosave.told = true;
  }).finally(() => { autosave.busy = false; });
}
// The save slots (online for signed-in players, so any device can load them).
const slotSaves = {
  list: () => listSlots(),
  save: async (slot) => {
    if (!canSave()) throw new Error('This battle cannot be saved now.');
    saveNow();
    return saveSlot(slot, currentSave());
  },
};
function resumeSaved(save = savedGame()) {
  if (!save) return false;
  startMatch({ kind: 'solo', power: save.power, nationId: save.nationId, opponentId: save.opponentId, seed: save.seed, level: save.level, restore: save });
  return true;
}

function hidePreview() {
  if (!app.preview) return;
  scene.remove(app.preview.root);
  app.preview.root.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  app.preview.world.dispose?.();
  app.preview = null;
}

// ------------------------------------------------------------------ intro
// extra: Intro options (gate, capture) for recording the intro video
function playIntro(then, extra = {}) {
  hidePreview();
  app.menus?.dispose();
  app.menus = null;
  document.body.classList.add('in-match');
  sound.unlock();
  app.intro = new Intro({ scene, camera, root: uiRoot, sound, onDone: () => {
    app.intro?.dispose();
    app.intro = null;
    try { localStorage.setItem('12n-intro', '1'); } catch { /* storage unavailable */ }
    showMenu(then || {});
  }, ...extra });
}

// ------------------------------------------------------------------ match
// opts: { kind: 'solo' | 'tutorial' | 'rivals', power, seed, nationId, opponentId, rivals }
app.playIntro = playIntro;

// Training happens on a small map with a sea; a saved battle keeps the map it started on.
function mapVersion(opts) {
  if (opts.kind === 'tutorial') return 1;
  if (opts.restore) return opts.restore.map || 1;
  return opts.map;
}

function startMatch(opts) {
  app.last = { ...opts, restore: null };
  hidePreview();
  app.menus?.dispose();
  app.menus = null;
  document.body.classList.add('in-match');
  const kind = opts.kind || 'solo';
  let players, localIndex = 0, role = 'solo';
  if (kind === 'rivals') {
    const r = opts.rivals;
    players = [...r.players].sort((a, b) => a.seat - b.seat)
      .map((p) => ({ nationId: p.nationId, local: p.seat === r.seat, ai: !!p.ai, remote: p.seat !== r.seat && !p.ai, name: p.nickname }));
    localIndex = r.seat;
    role = r.seat === 0 ? 'host' : 'client';
    // carrying on a saved match: the seats and nations are the ones it was saved with
    if (opts.restore && opts.restore.players.some((p, i) => p.nationId !== players[i]?.nationId)) opts = { ...opts, restore: null };
  } else {
    players = [{ nationId: opts.nationId, local: true }, { nationId: opts.opponentId, ai: true }];
  }
  const match = new Match({ scene, mode: opts.power, seed: opts.seed, players, localIndex, role, tutorial: kind === 'tutorial', restore: opts.restore || null, map: mapVersion(opts), layout: opts.layout || opts.restore?.layout || null });
  app.match = match;
  properNames(players.map((p) => p.name).filter(Boolean)); // nicknames are never translated
  match.eye = camera.position;
  look.mood(match.weather, true);
  app.sky = new SkyFx(scene, match.weather);
  app.rig = new CameraRig(camera, canvas);
  const home = match.local.home;
  // look toward the middle of the map, square to it, so the Target Map fills its frame
  app.rig.setView(home.x, home.z, 150, Math.round((Math.atan2(-home.z, -home.x) + Math.PI) / (Math.PI / 2)) * (Math.PI / 2));
  app.planner = new Planner(match);
  app.ctrl = new Controller({ match, rig: app.rig, camera, dom: canvas, planner: app.planner });
  if (kind === 'tutorial') app.tutorial = new (opts.drill ? Drill : Tutorial)({ match, ctrl: app.ctrl, rig: app.rig, drill: opts.drill || null, onGuide: () => toGuide(opts.drill) });
  app.hud = new HUD({ root: uiRoot, overlay, match, ctrl: app.ctrl, rig: app.rig, planner: app.planner, camera, onQuit: quit, onRematch: rematch, onSave: kind === 'solo' ? saveNow : null, onSuspend: role === 'host' ? suspend : null, onEndMatch: role === 'host' ? endForAll : null, saves: kind === 'solo' ? slotSaves : null, onExitYes: leaveSite, sound, tutorial: app.tutorial, picture, stage });
  app.tutorial?.attach(app.hud);
  const aiState = (i) => opts.restore?.ais?.find((a) => a.index === i)?.state || null;
  // nobody plays the other side in a drill; in Rivals the host's browser thinks for the computer nations
  const levelOf = (i) => (kind === 'rivals' ? opts.rivals.players.find((p) => p.seat === i)?.ai || 'normal' : opts.level || 'easy');
  app.ais = match.players.filter((p) => p.ai && !opts.drill && role !== 'client').map((p) => new AIController(match, p.index, { passive: kind === 'tutorial', level: levelOf(p.index), state: aiState(p.index) }));
  hookEffects(match);
  // the first online copy of a Rivals match follows soon, so it shows up under Saved matches
  Object.assign(autosave, { local: 0, online: kind === 'rivals' ? AUTOSAVE.online - 25 : 0, first: kind === 'rivals', busy: false, told: false });
  if (kind === 'solo') {
    try { sessionStorage.setItem('12n-live', '1'); } catch { /* storage unavailable */ }
    match.addEventListener('end', () => { clearSave(currentKey()); dropAutoSave().catch(() => { /* the next auto save replaces it */ }); });
    if (opts.restore) setTimeout(() => match.dispatchEvent(new CustomEvent('notify', { detail: { text: `Battle restored at ${Math.floor(match.time / 60)}:${String(Math.floor(match.time % 60)).padStart(2, '0')}`, kind: 'good' } })), 400);
  }
  hookSounds(match, app.ctrl);
  const land = LAYOUTS[match.world.layout];
  if (land && kind !== 'tutorial' && !opts.restore) setTimeout(() => match.dispatchEvent(new CustomEvent('notify', { detail: { text: `${land.name}: ${land.text}`, kind: 'info' } })), 2600);
  sound.setMood('battle');
  // a win goes on the leaderboard: the time it took and the units lost
  if (kind === 'solo' || kind === 'rivals') {
    const id = kind === 'rivals' ? opts.rivals.code : `${opts.seed}:${opts.nationId}`;
    if (!opts.restore) diary.started(id);
    match.addEventListener('defeated', () => diary.ended(id, false, match.time));
    match.addEventListener('end', (e) => {
      diary.ended(id, e.detail.localWon, match.time);
      if (!e.detail.localWon) return;
      const p = match.local;
      recordWin({ mode: kind, power: opts.power || 'equal', level: kind === 'solo' ? opts.level || 'easy' : '', nationId: p.nation.id, time: match.time, lost: p.stats.unitsLost || 0, code: opts.rivals?.code || '' })
        .then((r) => { if (r?.recorded && app.match === match) match.dispatchEvent(new CustomEvent('notify', { detail: { text: `Your win is on the ${kind === 'solo' ? 'Solo' : 'Rivals'} leaderboard`, kind: 'good' } })); });
    });
  }

  if (kind === 'rivals') {
    const r = opts.rivals;
    const peers = r.seat === 0 ? r.players.filter((p) => p.seat && !p.ai).map((p) => p.seat) : [0];
    app.link = new NetLink({ code: r.code, seat: r.seat, token: r.token, peers });
    app.sync = role === 'host' ? new HostSync(match, app.link) : new ClientSync(match, app.link);
    app.link.addEventListener('gone', (e) => { if (!match.over) match.dispatchEvent(new CustomEvent('net-lost', { detail: { kind: 'ended', reason: e.detail } })); });
    if (role === 'host') {
      // without a connection the battle waits, so nobody falls behind
      app.link.addEventListener('lost', () => { if (match.over) return; match.held = 'net'; saveNow(); match.dispatchEvent(new CustomEvent('net-lost', { detail: { kind: 'host-offline' } })); });
      app.link.addEventListener('restored', () => {
        if (match.held === 'net') match.held = null;
        match.dispatchEvent(new Event('net-back'));
        match.dispatchEvent(new CustomEvent('notify', { detail: { text: 'Connected again: the battle goes on', kind: 'good' } }));
      });
    }
    match.addEventListener('end', () => {
      try { localStorage.removeItem('12n-battle'); sessionStorage.removeItem('12n-live'); } catch { /* storage unavailable */ }
      if (role !== 'host') return;
      clearSave(rivalKey(r.code));
      // the other players still fetch the last update and the result
      setTimeout(() => closeMatch(r.code).catch(() => { /* old saves are cleared by the server */ }), 45000);
    });
    if (opts.restore) setTimeout(() => match.dispatchEvent(new CustomEvent('notify', { detail: { text: `Battle restored at ${Math.floor(match.time / 60)}:${String(Math.floor(match.time % 60)).padStart(2, '0')}`, kind: 'good' } })), 1200);
    app.link.addEventListener('direct', (e) => {
      if (e.detail.open && role === 'client') match.dispatchEvent(new CustomEvent('notify', { detail: { text: 'Direct connection to the host: faster updates', kind: 'good' } }));
    });
    match.addEventListener('map-version', (e) => setTimeout(() => { if (app.match === match) { endMatch({ now: 1 }); startMatch({ ...opts, map: e.detail }); } }, 0));
    app.hud.sync = app.sync;
    app.chat = new Chat({ link: app.link, match });
    app.voice = new Voice({ link: app.link, match });
    app.hud.setChat(app.chat, app.voice);
    app.link.start();
    setTimeout(() => match.dispatchEvent(new CustomEvent('notify', { detail: {
      text: role === 'host' ? 'You are hosting: the battle runs in this browser, so keep this tab open' : 'Connecting to the host…', kind: 'info' } })), 600);
    try {
      localStorage.setItem('12n-battle', JSON.stringify({ code: r.code, at: Date.now() }));
      sessionStorage.setItem('12n-live', `rivals:${r.code}`);
    } catch { /* storage unavailable */ }
  }
}

// Earthquakes, screen flashes and blast waves from the effects.
const flashEl = document.createElement('div');
flashEl.className = 'flash';
document.body.appendChild(flashEl);
function hookEffects(match) {
  const fx = match.effects;
  fx.onShake = (x, z, strength, seconds) => {
    const t = app.rig?.controls.target;
    if (!t) return;
    const d = Math.hypot(x - t.x, z - t.z);
    app.rig.shake(strength * Math.max(0.15, 1 - d / 500), seconds);
  };
  fx.onFlash = (strength) => {
    flashEl.style.transition = 'none';
    flashEl.style.opacity = String(Math.min(0.85, strength * 0.85));
    requestAnimationFrame(() => { flashEl.style.transition = 'opacity 1.6s ease-out'; flashEl.style.opacity = '0'; });
  };
}

// Sounds for orders, production and alerts.
function hookSounds(match, ctrl) {
  const fx = match.effects;
  fx.onFx = (name, x, y, z, size, kind) => sound.fx(name, x, y, z, size, kind);
  const mine = (e) => e.detail && e.detail.owner === match.local.index;
  match.addEventListener('produced', (e) => { if (mine(e)) sound.ui('produced'); });
  match.addEventListener('constructed', (e) => { if (mine(e)) sound.ui('constructed'); });
  match.addEventListener('researched', (e) => { if (mine(e)) sound.ui('research'); });
  ctrl.addEventListener('order', (e) => sound.ui({ attack: 'attack', amove: 'attack', patrol: 'patrol', stop: 'stop' }[e.detail?.type] || 'move'));
  ctrl.addEventListener('selection', () => { if (ctrl.selection.size) sound.ui('select'); });
  ctrl.addEventListener('built', () => sound.ui('build'));
  ctrl.addEventListener('launched', () => sound.ui('launch'));
  ctrl.addEventListener('launch-pending', () => sound.ui('launch'));
}

// bye: what the host tells the other players when it leaves
function endMatch(bye = { ended: 1 }) {
  const over = app.match?.over;
  app.voice?.dispose();
  if (app.link) {
    const link = app.link;
    if (app.match?.role === 'host') for (const p of link.peers) link.send(p, 'bye', bye);
    setTimeout(() => link.stop(), bye.now ? 0 : 2500);
  }
  const rivals = app.last?.rivals;
  app.tutorial?.dispose();
  app.hud?.dispose();
  app.ctrl?.dispose();
  app.planner?.dispose();
  app.rig?.controls.dispose();
  app.match?.dispose();
  app.sky?.dispose();
  look.mood(null, true);
  sound.weather(0, 0);
  Object.assign(app, { match: null, sky: null, rig: null, ctrl: null, hud: null, planner: null, ais: [], link: null, sync: null, chat: null, voice: null, tutorial: null });
  try {
    sessionStorage.removeItem('12n-live');
    // a player who leaves a running Rivals match can come back to it
    if (!rivals || over || bye.ended && rivals.seat === 0) localStorage.removeItem('12n-battle');
  } catch { /* storage unavailable */ }
}

// The host stops for today: the match is saved for the whole group.
async function suspend(exit = false) {
  await saveRivalsOnline();
  endMatch({ saved: 1 });
  if (exit) { leaveSite(); return; }
  showMenu({ screen: 'rivals', notice: 'Match saved. Anyone from the group can find it under Saved matches; it continues when you, the host, open it again.', kind: 'ok' });
}
// The host ends the match for good.
function endForAll() {
  const code = app.last?.rivals?.code;
  if (code) { clearSave(rivalKey(code)); closeMatch(code).catch(() => { /* cleared by the server later */ }); }
  endMatch({ ended: 1 });
  showMenu();
}

// Quitting a Solo battle keeps a checkpoint to continue later.
function quit() { saveNow(); const rivals = app.match?.multiplayer && !app.match.over; endMatch(app.match?.role === 'host' && rivals ? { saved: 1 } : undefined); showMenu(rivals ? { screen: 'rivals' } : {}); }
// From a drill back to the training screen, on the page it was started from.
function toGuide(drill) {
  endMatch();
  const id = drill?.includes(':') ? drill.split(':')[1] : null;
  showMenu({ screen: 'guide', guide: id ? { tab: drill[0] === 'u' ? 'units' : 'buildings', id } : { tab: 'train' } });
}
function rematch() { const o = app.last; dropAutoSave().catch(() => {}); clearSave(currentKey()); endMatch(); startMatch({ ...o, seed: Math.floor(Math.random() * 1e9) }); }

// ------------------------------------------------------------------ back button
// The game behaves like an app: the phone's back button (or the browser's
// back arrow) steps back inside the game: it closes a dialog, cancels an
// order, goes back one menu screen, or asks "Exit?" on the start menu and in
// battle. The page keeps up to two extra history entries for this. Each is
// added during a tap or key press, because browsers skip entries that a page
// adds on its own, which is why the back button used to leave the page.
const GUARDS = 2;
const nav = { depth: 0, leaving: false };
const depthNow = () => (history.state && typeof history.state.g12 === 'number' ? history.state.g12 : 0);
function arm(e) {
  if (nav.leaving) return;
  if (e.type === 'keydown' && (e.repeat || e.key === 'Escape' || e.key === 'Tab')) return;
  if (navigator.userActivation && !navigator.userActivation.isActive) return;
  nav.depth = depthNow();
  if (nav.depth >= GUARDS) return;
  try { history.pushState({ g12: nav.depth + 1 }, ''); nav.depth += 1; } catch { /* history unavailable (embedded) */ }
}
window.addEventListener('click', arm, true);
window.addEventListener('keydown', arm, true);
window.addEventListener('popstate', () => {
  const d = depthNow();
  const back = d < nav.depth;
  nav.depth = d;
  if (nav.leaving || !back) return;
  appBack();
});
window.addEventListener('pageshow', (e) => { if (e.persisted) { nav.leaving = false; nav.depth = depthNow(); } });
// Last line of defence in a battle: if the browser leaves some other way (the
// back button's history list, closing the tab), it asks first where it can.
// The battle is saved either way.
window.addEventListener('beforeunload', (e) => {
  if (nav.leaving || !app.match || app.match.over || (!app.match.local?.alive && app.match.role !== 'host')) return;
  saveNow();
  e.preventDefault();
  e.returnValue = '';
});

function appBack() {
  if (app.intro) { app.intro.end?.(); return; }
  if (app.match) { app.hud?.back(); return; }
  app.menus?.back();
}

// EXIT: save, then leave the page as the back button would. Where there is no
// page to go back to and the browser won't close the tab, say it's safe to.
function leaveSite() {
  saveNow();
  // stop the battle; the menu is only built if the page stays (see below)
  if (app.match) endMatch(app.match.role === 'host' && !app.match.over ? { saved: 1 } : undefined);
  nav.leaving = true;
  let gone = false;
  const off = () => { gone = true; };
  window.addEventListener('pagehide', off, { once: true });
  const steps = depthNow() + 1;
  try { if (history.length > steps) history.go(-steps); } catch { /* history unavailable */ }
  setTimeout(() => {
    if (gone) return;
    try { window.close(); } catch { /* not allowed */ }
    setTimeout(() => {
      if (gone) return;
      window.removeEventListener('pagehide', off);
      nav.leaving = false;
      app.menus?.dispose();
      app.menus = null;
      showMenu({ screen: 'closed' });
    }, 400);
  }, 700);
}

// Also saved whenever the page is hidden or closed.
document.addEventListener('visibilitychange', () => { if (document.hidden) saveNow(); });
window.addEventListener('pagehide', () => saveNow());

// ------------------------------------------------------------------ loop
function step(dt) {
  const m = app.match;
  for (const ai of app.ais) ai.update(m.paused || m.held ? 0 : dt);
  m.update(dt);
  autosaveTick(dt);
  if (app.sync instanceof HostSync) app.sync.update(dt);
  app.tutorial?.update(dt);
}

let lastFrame = performance.now();
function frame() {
  const now = performance.now();
  const dt = Math.min((now - lastFrame) / 1000, 0.1);
  lastFrame = now;
  if (app.match) {
    step(dt);
    app.planner.update();
    app.ctrl.update(dt);
    app.rig.update(dt);
    app.hud.update(dt);
    sound.setListener(camera, app.rig.controls.target);
  } else if (app.intro) {
    app.intro.update(dt);
  } else if (app.preview) {
    app.preview.angle += dt * 0.05;
    const a = app.preview.angle;
    camera.position.set(Math.cos(a) * 420, 230, Math.sin(a) * 420);
    camera.lookAt(0, 0, 0);
    app.preview.world.update?.(dt);
  }
  look.update(dt, camera);
  if (app.match) {
    app.match.world.update?.(dt);
    look.mood(app.match.weather);
    app.match.world.decorDetail(camera);
    app.sky.update(app.match.paused ? 0 : dt, camera);
    sound.weather(app.sky.rain, Math.max(app.sky.snow * 0.8, app.match.weather.kind === 'storm' ? app.match.weather.k : app.sky.rain * 0.35));
  }
  FLEET.update(camera, innerHeight);
  stage.draw(dt);
  picture.render(dt, { battle: !!app.match && !app.match.paused && !app.match.over });
  requestAnimationFrame(frame);
}

// A Rivals host keeps the battle running while its tab is in the background,
// where browsers pause drawing: a worker's timer keeps the simulation going.
let bgClock = null;
const ticker = (() => {
  try {
    const src = 'let t=null;onmessage=(e)=>{clearInterval(t);if(e.data)t=setInterval(()=>postMessage(0),e.data);};';
    return new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
  } catch { return null; }
})();
if (ticker) {
  ticker.onmessage = () => {
    if (!document.hidden || !app.match || app.match.role !== 'host') return;
    const now = performance.now();
    const dt = Math.min(0.25, (now - (bgClock ?? now)) / 1000);
    bgClock = now;
    if (dt > 0) step(dt);
  };
  document.addEventListener('visibilitychange', () => {
    bgClock = null;
    ticker.postMessage(document.hidden ? 50 : 0);
    lastFrame = performance.now();
  });
}

// Keep the menu position if the page is reloaded by a new version.
function boot(saved = {}) {
  document.getElementById('boot')?.remove();
  initLang();
  const keep = saved.menu && saved.menu.screen !== 'loading' ? saved.menu : {};
  let seen = true, live = '';
  try { seen = localStorage.getItem('12n-intro') === '1'; live = sessionStorage.getItem('12n-live') || ''; } catch { /* storage unavailable */ }
  const signedOut = idleCheck(true);
  warmModels();
  markActive();
  // the page was refreshed during a Solo battle: carry straight on
  if (live === '1' && !signedOut && savedGame()) { requestAnimationFrame(frame); resumeSaved(); return; }
  if (signedOut) showMenu({ screen: 'title', notice: signedOut });
  // refreshed during a Rivals match: straight back in
  else if (live.startsWith('rivals:') && api.signedIn()) showMenu({ screen: 'rivals', rejoin: live.slice(7) });
  else if (!seen && !keep.screen && !saved.menu) playIntro(); else showMenu(keep);
  window.claude?.hot?.snapshot?.(() => ({ menu: app.menus ? { ...app.menus.state } : null }));
  requestAnimationFrame(frame);
}
const hot = window.claude?.hot;
if (hot?.ready) hot.ready(boot); else boot(hot?.data ?? {});

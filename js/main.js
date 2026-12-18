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
import { World } from './game/world.js';
import { Tutorial } from './game/tutorial.js';
import { Intro } from './game/intro.js';
import { setupScene } from './game/scene.js';
import { Sound } from './audio/sound.js';
import { NetLink } from './net/link.js';
import { HostSync, ClientSync } from './net/sync.js';
import { NATIONS, nationProfile } from './data/nations.js';

const canvas = document.getElementById('scene');
const uiRoot = document.getElementById('ui');
const overlay = document.getElementById('overlay');
const mobile = matchMedia('(pointer: coarse)').matches;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, mobile ? 1.5 : 2));
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 1, 3200);
const look = setupScene(renderer, scene);

const sound = new Sound();
const unlock = () => sound.unlock();
window.addEventListener('pointerdown', unlock);
window.addEventListener('keydown', unlock);

const app = { menus: null, preview: null, match: null, rig: null, ctrl: null, hud: null, planner: null, ais: [], last: null, link: null, sync: null, tutorial: null, intro: null };
window.__game = app; // handy for debugging from the console
app.three = { renderer, scene, camera, look };

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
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
  app.menus = new Menus(uiRoot, { onStart: startMatch, onIntro: playIntro, sound, state });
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

function startMatch(opts) {
  app.last = opts;
  hidePreview();
  app.menus?.dispose();
  app.menus = null;
  document.body.classList.add('in-match');
  const kind = opts.kind || 'solo';
  let players, localIndex = 0, role = 'solo';
  if (kind === 'rivals') {
    const r = opts.rivals;
    players = [...r.players].sort((a, b) => a.seat - b.seat)
      .map((p) => ({ nationId: p.nationId, local: p.seat === r.seat, remote: p.seat !== r.seat, name: p.nickname }));
    localIndex = r.seat;
    role = r.seat === 0 ? 'host' : 'client';
  } else {
    players = [{ nationId: opts.nationId, local: true }, { nationId: opts.opponentId, ai: true }];
  }
  const match = new Match({ scene, mode: opts.power, seed: opts.seed, players, localIndex, role, tutorial: kind === 'tutorial' });
  app.match = match;
  app.rig = new CameraRig(camera, canvas);
  const home = match.local.home;
  app.rig.setView(home.x, home.z, 150, Math.atan2(-home.z, -home.x) + Math.PI);
  app.planner = new Planner(match);
  app.ctrl = new Controller({ match, rig: app.rig, camera, dom: canvas, planner: app.planner });
  if (kind === 'tutorial') app.tutorial = new Tutorial({ match, ctrl: app.ctrl, rig: app.rig });
  app.hud = new HUD({ root: uiRoot, overlay, match, ctrl: app.ctrl, rig: app.rig, planner: app.planner, camera, onQuit: quit, onRematch: rematch, sound, tutorial: app.tutorial });
  app.tutorial?.attach(app.hud);
  app.ais = match.players.filter((p) => p.ai).map((p) => new AIController(match, p.index, { passive: kind === 'tutorial' }));
  hookSounds(match, app.ctrl);
  sound.setMood('battle');

  if (kind === 'rivals') {
    const r = opts.rivals;
    const n = r.players.length;
    const peers = r.seat === 0 ? Array.from({ length: n - 1 }, (_, i) => i + 1) : [0];
    app.link = new NetLink({ code: r.code, seat: r.seat, token: r.token, peers });
    app.sync = role === 'host' ? new HostSync(match, app.link) : new ClientSync(match, app.link);
    app.link.addEventListener('gone', (e) => match.dispatchEvent(new CustomEvent('net-lost', { detail: { reason: e.detail } })));
    app.link.addEventListener('direct', (e) => {
      if (e.detail.open && role === 'client') match.dispatchEvent(new CustomEvent('notify', { detail: { text: 'Direct connection to the host: faster updates', kind: 'good' } }));
    });
    app.link.start();
    setTimeout(() => match.dispatchEvent(new CustomEvent('notify', { detail: {
      text: role === 'host' ? 'You are hosting: the battle runs in this browser, so keep this tab open' : 'Connecting to the host…', kind: 'info' } })), 600);
    try { localStorage.setItem('12n-battle', JSON.stringify({ code: r.code, at: Date.now() })); } catch { /* storage unavailable */ }
  }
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

function endMatch() {
  if (app.link) {
    const link = app.link;
    if (app.match?.role === 'host') for (const p of link.peers) link.send(p, 'bye', 0);
    setTimeout(() => link.stop(), 2500);
  }
  app.tutorial?.dispose();
  app.hud?.dispose();
  app.ctrl?.dispose();
  app.planner?.dispose();
  app.rig?.controls.dispose();
  app.match?.dispose();
  Object.assign(app, { match: null, rig: null, ctrl: null, hud: null, planner: null, ais: [], link: null, sync: null, tutorial: null });
  try { localStorage.removeItem('12n-battle'); } catch { /* storage unavailable */ }
}

function quit() { endMatch(); showMenu(); }
function rematch() { const o = app.last; endMatch(); startMatch({ ...o, seed: Math.floor(Math.random() * 1e9) }); }

// ------------------------------------------------------------------ loop
function step(dt) {
  const m = app.match;
  for (const ai of app.ais) ai.update(m.paused ? 0 : dt);
  m.update(dt);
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
  if (app.match) app.match.world.update?.(dt);
  renderer.render(scene, camera);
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
  const keep = saved.menu && saved.menu.screen !== 'loading' ? saved.menu : {};
  let seen = true;
  try { seen = localStorage.getItem('12n-intro') === '1'; } catch { /* storage unavailable */ }
  if (!seen && !keep.screen && !saved.menu) playIntro(); else showMenu(keep);
  window.claude?.hot?.snapshot?.(() => ({ menu: app.menus ? { ...app.menus.state } : null }));
  requestAnimationFrame(frame);
}
const hot = window.claude?.hot;
if (hot?.ready) hot.ready(boot); else boot(hot?.data ?? {});

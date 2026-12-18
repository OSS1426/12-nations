// Boot: renderer, scene, menu backdrop and the match lifecycle.

import * as THREE from 'three';
import { Menus } from './ui/menus.js';
import { HUD } from './ui/hud.js';
import { Match } from './game/match.js';
import { AIController } from './game/ai.js';
import { CameraRig } from './game/camera.js';
import { Controller } from './game/input.js';
import { Planner } from './game/planner.js';
import { World } from './game/world.js';
import { NATIONS, nationProfile } from './data/nations.js';

const canvas = document.getElementById('scene');
const uiRoot = document.getElementById('ui');
const overlay = document.getElementById('overlay');
const mobile = matchMedia('(pointer: coarse)').matches;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, mobile ? 1.5 : 2));

const scene = new THREE.Scene();
const SKY = new THREE.Color('#a8c6d6');
scene.background = SKY;
scene.fog = new THREE.Fog(SKY, 520, 1500);
scene.add(new THREE.HemisphereLight('#e4eef6', '#5b5242', 1.7));
const sun = new THREE.DirectionalLight('#fff1dc', 2.1);
sun.position.set(220, 320, 120);
scene.add(sun);

const camera = new THREE.PerspectiveCamera(50, 1, 1, 3000);

const app = { menus: null, preview: null, match: null, rig: null, ctrl: null, hud: null, planner: null, ais: [], last: null };
window.__game = app; // handy for debugging from the console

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
  if (!app.preview) {
    const picks = [...NATIONS].sort(() => Math.random() - 0.5).slice(0, 2);
    const world = new World({ players: picks.map((n) => ({ nation: n, profile: nationProfile(n, 'real') })), seed: Math.floor(Math.random() * 1e6), mode: 'real' });
    const mesh = world.buildMesh();
    scene.add(mesh);
    app.preview = { mesh, angle: 0 };
  }
  app.menus = new Menus(uiRoot, { onStart: startMatch, state });
}

function hidePreview() {
  if (!app.preview) return;
  scene.remove(app.preview.mesh);
  app.preview.mesh.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
  app.preview = null;
}

// ------------------------------------------------------------------ match
function startMatch(opts) {
  app.last = opts;
  hidePreview();
  app.menus?.dispose();
  app.menus = null;
  document.body.classList.add('in-match');
  const match = new Match({
    scene, mode: opts.power, seed: opts.seed,
    players: [{ nationId: opts.nationId, local: true }, { nationId: opts.opponentId, ai: true }],
  });
  app.match = match;
  app.rig = new CameraRig(camera, canvas);
  const home = match.local.home;
  app.rig.setView(home.x, home.z, 150, Math.atan2(-home.z, -home.x) + Math.PI);
  app.planner = new Planner(match);
  app.ctrl = new Controller({ match, rig: app.rig, camera, dom: canvas, planner: app.planner });
  app.hud = new HUD({ root: uiRoot, overlay, match, ctrl: app.ctrl, rig: app.rig, planner: app.planner, camera, onQuit: quit, onRematch: rematch });
  app.ais = match.players.filter((p) => p.ai).map((p) => new AIController(match, p.index));
}

function endMatch() {
  app.hud?.dispose();
  app.ctrl?.dispose();
  app.planner?.dispose();
  app.rig?.controls.dispose();
  app.match?.dispose();
  Object.assign(app, { match: null, rig: null, ctrl: null, hud: null, planner: null, ais: [] });
}

function quit() { endMatch(); showMenu(); }
function rematch() { const o = app.last; endMatch(); startMatch({ ...o, seed: Math.floor(Math.random() * 1e9) }); }

// ------------------------------------------------------------------ loop
const clock = new THREE.Clock();
function frame() {
  const dt = Math.min(clock.getDelta(), 0.1);
  if (app.match) {
    for (const ai of app.ais) ai.update(app.match.paused ? 0 : dt);
    app.match.update(dt);
    app.planner.update();
    app.ctrl.update();
    app.rig.update(dt);
    app.hud.update(dt);
  } else if (app.preview) {
    app.preview.angle += dt * 0.05;
    const a = app.preview.angle;
    camera.position.set(Math.cos(a) * 420, 230, Math.sin(a) * 420);
    camera.lookAt(0, 0, 0);
  }
  renderer.render(scene, camera);
  requestAnimationFrame(frame);
}

// Keep the menu position if the page is reloaded by a new version.
function boot(saved = {}) {
  document.getElementById('boot')?.remove();
  const keep = saved.menu && saved.menu.screen !== 'loading' ? saved.menu : {};
  showMenu(keep);
  window.claude?.hot?.snapshot?.(() => ({ menu: app.menus ? { ...app.menus.state } : null }));
  requestAnimationFrame(frame);
}
const hot = window.claude?.hot;
if (hot?.ready) hot.ready(boot); else boot(hot?.data ?? {});

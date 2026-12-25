// A small turntable for the field guide: one unit or building at a time,
// turning slowly, drawn by the game's own renderer in a corner of the picture
// (before the real frame covers it) and copied into the guide's canvas.

import * as THREE from 'three';
import { Fleet, FLEET } from '../game/models/fleet.js';
import { getUnitModel, getBuildingModel, animateModel } from '../game/models.js';
import { UNITS } from '../data/units.js';
import { BUILDINGS } from '../data/buildings.js';

export class Stage {
  constructor(renderer, mainScene) {
    this.renderer = renderer;
    this.main = mainScene;
    this.view = null; // { canvas, ctx, model, e, angle }
  }

  _setup() {
    if (this.scene) return;
    const s = this.scene = new THREE.Scene();
    s.background = new THREE.Color('#1a232d');
    s.environment = this.main.environment;
    s.environmentIntensity = 0.75;
    s.add(new THREE.HemisphereLight('#dbe8f5', '#5c5347', 1.4));
    const sun = new THREE.DirectionalLight('#fff0d8', 3);
    sun.position.set(-3, 5, 4);
    s.add(sun);
    this.disc = new THREE.Mesh(new THREE.CylinderGeometry(1, 1.03, 0.04, 56), new THREE.MeshStandardMaterial({ color: '#39434d', roughness: 0.9 }));
    this.sea = new THREE.MeshStandardMaterial({ color: '#17506b', roughness: 0.25, metalness: 0.1 });
    this.land = this.disc.material;
    s.add(this.disc);
    this.camera = new THREE.PerspectiveCamera(30, 1.6, 0.1, 400);
    this.fleet = new Fleet();
    this.fleet.attach(s);
  }

  // canvas: where to show it. id: a unit or building
  show(canvas, id, { team = '#4dabf7', biome } = {}) {
    this._setup();
    this.hide();
    const def = UNITS[id] || BUILDINGS[id];
    const unit = !!UNITS[id];
    const model = unit ? getUnitModel(id, { team, biome }) : getBuildingModel(id, { team, biome });
    model.state.seed = 0.4;
    this.scene.add(model);
    this.fleet.models.add(model);
    if (this.fleet.skin !== FLEET.skin) { this.fleet.skin = FLEET.skin; for (const b of this.fleet.batches.values()) if (b && !b.fx) { b.material = FLEET.skin; b.mesh.material = FLEET.skin; } }
    model.tpl.detail();
    const scale = model.scale.x, box = model.tpl.box, r = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) * 0.5 * scale, h = box.max.y * scale;
    const air = def.domain === 'air', sea = def.domain === 'sea' || def.sea;
    model.position.y = air ? r * 0.55 + 0.6 : 0;
    this.disc.material = sea ? this.sea : this.land;
    this.disc.scale.set(r * 1.35, 1, r * 1.35);
    this.disc.position.y = sea ? -0.05 : -0.03;
    const e = { model, kind: unit ? 'unit' : 'building', domain: def.domain || 'ground', defId: id, def, id: 1, hp: 1, maxHp: 1, constructed: true, x: 0, y: 0, z: 0, heading: 0, moving: false, landed: false, targetId: null };
    this.view = { canvas, ctx: canvas.getContext('2d'), model, e, angle: 0.7, t: 0, r: Math.max(r, h * 0.62), y: air ? model.position.y * 0.62 + h * 0.2 : h * 0.4, n: 0 };
    canvas.onpointerdown = (ev) => { this.view.drag = ev.clientX; canvas.setPointerCapture?.(ev.pointerId); };
    canvas.onpointermove = (ev) => { const v = this.view; if (v?.drag != null) { v.angle -= (ev.clientX - v.drag) * 0.012; v.drag = ev.clientX; } };
    canvas.onpointerup = canvas.onpointercancel = () => { if (this.view) this.view.drag = null; };
  }

  hide() {
    if (!this.view) return;
    this.scene.remove(this.view.model);
    this.fleet.models.delete(this.view.model);
    this.view = null;
  }

  // Called every frame before the game's own picture is drawn.
  draw(dt) {
    const v = this.view;
    if (!v) return;
    if (!v.canvas.isConnected) { this.hide(); return; }
    v.t += dt;
    if (v.drag == null) v.angle += dt * 0.45;
    animateModel(v.e, dt, v.t);
    if (v.n++ % 2) return; // every other frame is smooth enough
    const R = this.renderer, dpr = R.getPixelRatio();
    const size = R.getSize(new THREE.Vector2());
    const cw = v.canvas.clientWidth, ch = v.canvas.clientHeight;
    if (!cw || !ch) return;
    const w = Math.min(size.x, cw), h = Math.min(size.y, ch);
    if (v.canvas.width !== Math.round(w * dpr) || v.canvas.height !== Math.round(h * dpr)) { v.canvas.width = Math.round(w * dpr); v.canvas.height = Math.round(h * dpr); }
    const cam = this.camera, d = (v.r * 1.12) / Math.tan((cam.fov * Math.PI) / 360) / Math.min(1, (w / h) * 0.8);
    cam.aspect = w / h;
    cam.position.set(Math.cos(v.angle) * d * 0.94, v.y + d * 0.36, Math.sin(v.angle) * d * 0.94);
    cam.lookAt(0, v.y, 0);
    cam.near = d * 0.05; cam.far = d * 4;
    cam.updateProjectionMatrix();
    const tone = R.toneMapping, shadows = R.shadowMap.enabled, target = R.getRenderTarget();
    this.fleet.update(cam, h);
    R.setRenderTarget(null);
    if (tone === THREE.NoToneMapping) R.toneMapping = THREE.ACESFilmicToneMapping;
    R.setViewport(0, 0, w, h);
    R.setScissor(0, 0, w, h);
    R.setScissorTest(true);
    R.render(this.scene, cam);
    R.setScissorTest(false);
    R.setViewport(0, 0, size.x, size.y);
    R.toneMapping = tone;
    R.shadowMap.enabled = shadows;
    R.setRenderTarget(target);
    const src = R.domElement;
    v.ctx.drawImage(src, 0, src.height - v.canvas.height, v.canvas.width, v.canvas.height, 0, 0, v.canvas.width, v.canvas.height);
    v.drawn = true;
  }
}

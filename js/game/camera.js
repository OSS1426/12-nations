// Strategy camera with a cinematic follow mode. In strategy view one finger
// (or left mouse) pans the map, two fingers zoom and rotate. Pressing any
// camera icon snaps close to that unit or projectile; then dragging orbits
// 360 degrees around it while it moves.

import * as THREE from 'three';
import { OrbitControls } from '../lib/OrbitControls.js';
import { HALF } from './grid.js';

export class CameraRig {
  constructor(camera, dom) {
    this.camera = camera;
    this.controls = new OrbitControls(camera, dom);
    const c = this.controls;
    c.enableDamping = true;
    c.dampingFactor = 0.12;
    c.screenSpacePanning = false;
    c.zoomToCursor = true;
    this.follow = null;
    this.fly = null;
    this.keys = new Set();
    this.shakes = [];
    this.shakeOffset = new THREE.Vector3();
    this.setStrategy();
    window.addEventListener('keydown', (e) => { if (!e.target.closest('input,textarea')) this.keys.add(e.key.toLowerCase()); });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => this.keys.clear());
  }

  setStrategy() {
    const c = this.controls;
    c.mouseButtons = { LEFT: this.selecting ? null : THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
    c.touches = { ONE: this.selecting ? null : THREE.TOUCH.PAN, TWO: this.selecting ? THREE.TOUCH.DOLLY_PAN : THREE.TOUCH.DOLLY_ROTATE };
    c.minDistance = 30;
    c.maxDistance = Math.max(460, Math.min(620, HALF * 1.05));
    c.minPolarAngle = 0.2;
    c.maxPolarAngle = 1.32;
  }

  // While units are being picked, dragging draws a box around them instead of
  // moving the map; two fingers still move and zoom.
  setSelecting(on) {
    this.selecting = on;
    if (on) this.stopFollow();
    if (!this.follow) this.setStrategy();
  }

  setOrbit() {
    const c = this.controls;
    c.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
    c.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE };
    c.minDistance = 7;
    c.maxDistance = 120;
    c.minPolarAngle = 0.05;
    c.maxPolarAngle = 1.62;
  }

  // getter returns a Vector3 (or null once the subject is gone).
  startFollow(getter, label, distance = 24) {
    const p = getter();
    if (!p) return;
    this.fly = null;
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    if (dir.y < 0.25) dir.y = 0.35;
    dir.normalize();
    this.controls.target.copy(p);
    this.camera.position.copy(p).addScaledVector(dir, distance);
    this.follow = { getter, label, last: p.clone(), lost: 0 };
    this.setOrbit();
    this.onFollowChange?.(this.follow);
  }

  stopFollow() {
    if (!this.follow) return;
    this.follow = null;
    this.setStrategy();
    // pull back to a strategic height
    const t = this.controls.target;
    t.y = 0;
    const dir = this.camera.position.clone().sub(t).normalize();
    dir.y = Math.max(dir.y, 0.7);
    dir.normalize();
    this.camera.position.copy(t).addScaledVector(dir, 140);
    this.onFollowChange?.(null);
  }

  jumpTo(x, z, distance = null) {
    if (this.follow) this.stopFollow();
    const t = this.controls.target;
    const offset = this.camera.position.clone().sub(t);
    if (distance) offset.setLength(distance);
    this.fly = { from: t.clone(), to: new THREE.Vector3(x, 0, z), offset, t: 0 };
  }

  setView(x, z, distance = 170, angle = Math.PI * 0.5) {
    this.controls.target.set(x, 0, z);
    this.camera.position.set(x + Math.cos(angle) * distance * 0.55, distance * 0.8, z + Math.sin(angle) * distance * 0.55);
    this.controls.update();
  }

  // Earthquake: strength 0..1 at the camera, fading over `seconds`.
  shake(strength, seconds = 2) {
    if (strength < 0.02) return;
    this.shakes.push({ a: Math.min(1.2, strength), t: 0, dur: seconds });
    if (this.shakes.length > 6) this.shakes.shift();
  }

  update(dt) {
    const c = this.controls;
    this.camera.position.sub(this.shakeOffset); // undo last frame's jolt before the controls run
    this.shakeOffset.set(0, 0, 0);
    if (this.follow) {
      const p = this.follow.getter();
      if (p) {
        const delta = p.clone().sub(this.follow.last);
        this.camera.position.add(delta);
        c.target.add(delta);
        this.follow.last.copy(p);
        this.follow.lost = 0;
      } else {
        this.follow.lost += dt;
        if (this.follow.lost > 1.6) this.stopFollow();
      }
    } else if (this.fly) {
      const f = this.fly;
      f.t = Math.min(1, f.t + dt * 2.2);
      const k = 1 - (1 - f.t) ** 3;
      c.target.lerpVectors(f.from, f.to, k);
      this.camera.position.copy(c.target).add(f.offset);
      if (f.t >= 1) this.fly = null;
    } else if (this.keys.size) {
      const fwd = c.target.clone().sub(this.camera.position);
      fwd.y = 0;
      fwd.normalize();
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const v = new THREE.Vector3();
      const k = this.keys;
      if (k.has('w') || k.has('arrowup')) v.add(fwd);
      if (k.has('s') || k.has('arrowdown')) v.sub(fwd);
      if (k.has('d') || k.has('arrowright')) v.add(right);
      if (k.has('a') || k.has('arrowleft')) v.sub(right);
      if (v.lengthSq()) {
        v.normalize().multiplyScalar(dt * (60 + this.camera.position.distanceTo(c.target) * 0.8));
        c.target.add(v);
        this.camera.position.add(v);
      }
    }
    if (!this.follow) {
      const t = c.target;
      const cx = Math.max(-HALF, Math.min(HALF, t.x)), cz = Math.max(-HALF, Math.min(HALF, t.z));
      if (cx !== t.x || cz !== t.z) {
        this.camera.position.x += cx - t.x; this.camera.position.z += cz - t.z;
        t.x = cx; t.z = cz;
      }
    }
    c.update(dt);
    let amp = 0;
    for (let i = this.shakes.length - 1; i >= 0; i--) {
      const s = this.shakes[i];
      s.t += dt;
      if (s.t >= s.dur) { this.shakes.splice(i, 1); continue; }
      amp += s.a * (1 - s.t / s.dur) ** 1.5;
    }
    if (amp > 0) {
      const d = this.camera.position.distanceTo(c.target);
      const k = amp * Math.min(6, 0.6 + d * 0.012);
      this.shakeOffset.set((Math.random() - 0.5) * k, (Math.random() - 0.5) * k * 0.7, (Math.random() - 0.5) * k);
      this.camera.position.add(this.shakeOffset);
    }
  }
}

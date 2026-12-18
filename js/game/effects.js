// Short-lived visual effects: explosions, tracers, muzzle flashes, smoke
// trails and the nuclear blast. Pooled where it matters.

import * as THREE from 'three';

const flashGeo = new THREE.SphereGeometry(1, 12, 8);
const ringGeo = new THREE.RingGeometry(0.8, 1, 32).rotateX(-Math.PI / 2);
const smokeGeo = new THREE.IcosahedronGeometry(1, 0);

export class Effects {
  constructor(scene) {
    this.scene = scene;
    this.items = [];
    this.trails = [];
  }

  explosion(x, y, z, size = 3, color = '#ffb347') {
    const mat = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, depthWrite: false });
    const m = new THREE.Mesh(flashGeo, mat);
    m.position.set(x, y, z);
    m.scale.setScalar(size * 0.3);
    this.scene.add(m);
    this.items.push({ obj: m, t: 0, life: 0.55 + size * 0.03, kind: 'flash', size });
    for (let i = 0; i < Math.min(6, 2 + size / 3); i++) {
      const sm = new THREE.Mesh(smokeGeo, new THREE.MeshLambertMaterial({ color: '#3c3a38', transparent: true, opacity: 0.7, depthWrite: false }));
      sm.position.set(x + (Math.random() - 0.5) * size * 0.6, y + Math.random() * size * 0.3, z + (Math.random() - 0.5) * size * 0.6);
      sm.scale.setScalar(size * 0.25);
      this.scene.add(sm);
      this.items.push({ obj: sm, t: 0, life: 1.6 + Math.random(), kind: 'smoke', size, rise: 2 + Math.random() * 3 });
    }
    if (size > 6) {
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#ffe2b0', transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide }));
      ring.position.set(x, Math.max(y, 0.3) + 0.3, z);
      this.scene.add(ring);
      this.items.push({ obj: ring, t: 0, life: 0.9, kind: 'ring', size });
    }
  }

  nuke(x, y, z, radius) {
    this.explosion(x, y + 4, z, radius * 0.9, '#fff1c1');
    const stemMat = new THREE.MeshLambertMaterial({ color: '#d9b18a', emissive: '#6b3a12', transparent: true, opacity: 0.9, depthWrite: false });
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.12, radius * 0.22, 1, 12), stemMat);
    stem.position.set(x, y, z);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(radius * 0.45, 16, 10), stemMat.clone());
    cap.scale.y = 0.55;
    cap.position.set(x, y, z);
    this.scene.add(stem, cap);
    this.items.push({ obj: stem, t: 0, life: 7, kind: 'stem', radius, base: y });
    this.items.push({ obj: cap, t: 0, life: 7, kind: 'cap', radius, base: y });
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: '#fff5d6', transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }));
    ring.position.set(x, Math.max(0.5, y + 0.5), z);
    this.scene.add(ring);
    this.items.push({ obj: ring, t: 0, life: 2.2, kind: 'ring', size: radius * 2.4 });
  }

  tracer(from, to, color = '#ffe08a') {
    const g = new THREE.BufferGeometry().setFromPoints([from.clone(), to.clone()]);
    const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 }));
    this.scene.add(l);
    this.items.push({ obj: l, t: 0, life: 0.09, kind: 'line' });
    this.muzzle(from, 0.6);
  }

  muzzle(p, size = 0.8) {
    const m = new THREE.Mesh(flashGeo, new THREE.MeshBasicMaterial({ color: '#fff0b0', transparent: true, opacity: 0.9, depthWrite: false }));
    m.position.copy(p);
    m.scale.setScalar(size);
    this.scene.add(m);
    this.items.push({ obj: m, t: 0, life: 0.08, kind: 'flash', size: size * 2 });
  }

  // Smoke trail that follows a projectile's object.
  trail(obj, color = '#d7d7d7', length = 36) {
    const positions = new Float32Array(length * 3);
    for (let i = 0; i < length; i++) positions.set([obj.position.x, obj.position.y, obj.position.z], i * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const line = new THREE.Line(g, new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.75 }));
    line.frustumCulled = false;
    this.scene.add(line);
    const tr = { line, obj, length, alive: true, fade: 1 };
    this.trails.push(tr);
    return tr;
  }

  update(dt) {
    for (let i = this.items.length - 1; i >= 0; i--) {
      const it = this.items[i];
      it.t += dt;
      const k = it.t / it.life;
      if (k >= 1) {
        this.scene.remove(it.obj);
        if (it.obj.material && it.kind !== 'keep') it.obj.material.dispose();
        if (it.kind === 'line' || it.kind === 'stem' || it.kind === 'cap') it.obj.geometry.dispose();
        this.items.splice(i, 1);
        continue;
      }
      const o = it.obj;
      switch (it.kind) {
        case 'flash': o.scale.setScalar(it.size * (0.3 + k * 0.7)); o.material.opacity = 0.95 * (1 - k); break;
        case 'smoke': o.position.y += it.rise * dt; o.scale.setScalar(it.size * (0.25 + k * 0.5)); o.material.opacity = 0.6 * (1 - k); break;
        case 'ring': o.scale.setScalar(it.size * (0.2 + k * 1.6)); o.material.opacity = 0.8 * (1 - k); break;
        case 'line': o.material.opacity = 0.9 * (1 - k); break;
        case 'stem': o.scale.set(1, Math.min(1, k * 3) * it.radius * 1.3, 1); o.position.y = it.base + o.scale.y / 2; o.material.opacity = 0.9 * (1 - k * k); break;
        case 'cap': o.position.y = it.base + Math.min(1, k * 3) * it.radius * 1.3; o.scale.setScalar(0.4 + Math.min(1, k * 2)); o.scale.y *= 0.55; o.material.opacity = 0.9 * (1 - k * k); break;
      }
    }
    for (let i = this.trails.length - 1; i >= 0; i--) {
      const tr = this.trails[i];
      const arr = tr.line.geometry.attributes.position.array;
      if (tr.alive) {
        arr.copyWithin(3, 0, arr.length - 3);
        arr[0] = tr.obj.position.x; arr[1] = tr.obj.position.y; arr[2] = tr.obj.position.z;
        tr.line.geometry.attributes.position.needsUpdate = true;
      } else {
        tr.fade -= dt * 0.8;
        tr.line.material.opacity = 0.75 * Math.max(0, tr.fade);
        if (tr.fade <= 0) {
          this.scene.remove(tr.line);
          tr.line.geometry.dispose(); tr.line.material.dispose();
          this.trails.splice(i, 1);
        }
      }
    }
  }
}

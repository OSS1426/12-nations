// Particles and flying debris. Smoke is drawn from a sheet of modelled billows
// that catch the sunlight and break up into wisps as they age; it can carry
// heat, so a fireball glows from inside and cools into black smoke. Fire holds
// flames, soft glows and streaks (sparks, tracers, droplets). Each batch is
// one draw call however many particles there are.

import * as THREE from 'three';
import { SKY } from './scene.js';

// ------------------------------------------------------------- billow sheet
// 4 x 2 puffs. Red and green: which way the surface faces; blue: thickness;
// alpha: density.
let SHEET = null;
function puffSheet() {
  if (SHEET) return SHEET;
  const S = 128, W = S * 4, H = S * 2;
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const N = 64, noise = new Float32Array(N * N);
  for (let i = 0; i < noise.length; i++) noise[i] = rnd();
  const smooth = (t) => t * t * (3 - 2 * t);
  const vnoise = (x, y) => {
    const xi = Math.floor(x), yi = Math.floor(y), u = smooth(x - xi), v = smooth(y - yi);
    const at = (a, b) => noise[(b & 63) * N + (a & 63)];
    const p = at(xi, yi), q = at(xi + 1, yi), r = at(xi, yi + 1), s = at(xi + 1, yi + 1);
    return p + (q - p) * u + (r + (s - r) * u - p - (q - p) * u) * v;
  };
  const fbm = (x, y) => vnoise(x, y) * 0.5 + vnoise(x * 2.1, y * 2.1) * 0.27 + vnoise(x * 4.3, y * 4.3) * 0.15 + vnoise(x * 8.7, y * 8.7) * 0.08;
  const data = new Uint8Array(W * H * 4);
  const h = new Float32Array(S * S);
  for (let t = 0; t < 8; t++) {
    const balls = [[0, 0, 0.2, 0.52]];
    for (let i = 0; i < 17; i++) {
      const a = rnd() * 6.283, d = Math.sqrt(rnd()) * 0.46;
      balls.push([Math.cos(a) * d, Math.sin(a) * d, (0.5 - d) * 0.6 + rnd() * 0.12, 0.13 + rnd() * 0.2]);
    }
    const ox = rnd() * 50, oy = rnd() * 50;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const u = (x / S) * 2 - 1, v = (y / S) * 2 - 1;
      const n = fbm(ox + u * 3.2, oy + v * 3.2);
      const px = u + (n - 0.5) * 0.3, py = v + (fbm(oy + u * 3, ox + v * 3) - 0.5) * 0.3;
      let top = 0;
      for (const [bx, by, bz, br] of balls) {
        const q = br * br - (px - bx) ** 2 - (py - by) ** 2;
        if (q > 0) top = Math.max(top, bz + Math.sqrt(q));
      }
      const edge = Math.max(0, 1 - (u * u + v * v) * 1.08);
      h[y * S + x] = top * (0.72 + n * 0.5) * Math.min(1, edge * 2.4);
    }
    const x0 = (t % 4) * S, y0 = (t >> 2) * S;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const c = h[y * S + x];
      const nx = (h[y * S + Math.max(0, x - 1)] - h[y * S + Math.min(S - 1, x + 1)]) * 15;
      const ny = (h[Math.max(0, y - 1) * S + x] - h[Math.min(S - 1, y + 1) * S + x]) * 15;
      const l = Math.hypot(nx, ny, 1);
      const o = ((y0 + y) * W + x0 + x) * 4;
      data[o] = (nx / l) * 127 + 128;
      data[o + 1] = (ny / l) * 127 + 128;
      data[o + 2] = Math.min(255, c * 330);
      data[o + 3] = Math.min(255, Math.max(0, c * 1.75 - 0.03) ** 1.25 * 255);
    }
  }
  SHEET = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  SHEET.minFilter = THREE.LinearMipmapLinearFilter;
  SHEET.magFilter = THREE.LinearFilter;
  SHEET.generateMipmaps = true;
  SHEET.needsUpdate = true;
  return SHEET;
}

const SMOKE_SHADER = {
  vertexShader: `
    attribute vec4 iPos; attribute vec4 iCol; attribute vec4 iS;
    varying vec2 vUv; varying vec4 vCol; varying vec3 vK; varying vec3 vR;
    void main() {
      vec4 mv = modelViewMatrix * vec4(iPos.xyz, 1.0);
      float s = sin(iS.y), c = cos(iS.y), far = -mv.z;
      vec2 p = position.xy;
      vec2 o = vec2(p.x * c - p.y * s, p.x * s + p.y * c) * iS.x;
      mv.xy += o;
      gl_Position = projectionMatrix * mv;
      // drawn a little nearer than it is, and faded out where it meets the
      // ground, so it doesn't cut a hard line into it
      float bias = min(iS.x * 0.4, far * 0.3);
      vec4 nearer = projectionMatrix * (mv + vec4(0.0, 0.0, bias, 0.0));
      float above = iPos.y + dot(vec3(o, bias), viewMatrix[1].xyz) - iPos.w;
      gl_Position.z = nearer.z / nearer.w * gl_Position.w;
      float tile = floor(iS.w);
      vUv = (uv * 0.98 + 0.01 + vec2(mod(tile, 4.0), floor(tile / 4.0))) * vec2(0.25, 0.5);
      vCol = vec4(pow(max(iCol.rgb, 0.0), vec3(2.2)), iCol.a); vR = vec3(s, c, clamp(above / (iS.x * 0.3 + 0.05), 0.0, 1.0));
      vK = vec3(iS.z, fract(iS.w), smoothstep(3.0, 12.0, far));
    }`,
  fragmentShader: `
    uniform sampler2D uMap; uniform vec3 uSun;
    varying vec2 vUv; varying vec4 vCol; varying vec3 vK; varying vec3 vR;
    void main() {
      vec4 t = texture2D(uMap, vUv);
      float er = vK.x * vK.x * 0.62;
      float a = smoothstep(er * 0.75, er * 0.75 + 0.42, t.a) * vCol.a * vK.z * vR.z;
      if (a < 0.006) discard;
      vec2 n2 = t.rg * 2.0 - 1.0;
      n2 = vec2(n2.x * vR.y - n2.y * vR.x, n2.x * vR.x + n2.y * vR.y);
      float l = clamp(dot(vec3(n2, sqrt(max(0.0, 1.0 - dot(n2, n2)))), uSun) * 0.86 + 0.26, 0.0, 1.0);
      vec3 c = vCol.rgb * (vec3(0.3, 0.35, 0.42) + vec3(1.18, 1.06, 0.88) * l) * (0.72 + 0.4 * t.b);
      float heat = vK.y * 1.02;
      if (heat > 0.01) {
        float x = heat * (0.25 + 1.15 * t.b) * (0.75 + 0.5 * l);
        c = c * (1.0 - min(0.8, x)) + vec3(1.5, 0.34, 0.035) * x * x + vec3(1.1, 0.85, 0.32) * smoothstep(0.5, 1.2, x);
      }
      gl_FragColor = vec4(c, a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

// kinds after the 8 billows: 8 soft glow, 9 streak along the flight path
const FIRE_SHADER = {
  vertexShader: `
    attribute vec4 iPos; attribute vec4 iCol; attribute vec4 iS; attribute vec4 iV;
    varying vec2 vUv; varying vec2 vQ; varying vec4 vCol; varying vec4 vK;
    void main() {
      vec4 mv = modelViewMatrix * vec4(iPos.xyz, 1.0);
      vec2 p = position.xy;
      float far = -mv.z, above = 1.0;
      vec2 o = vec2(0.0);
      if (iS.w > 8.5) {
        vec3 v = (modelViewMatrix * vec4(iV.xyz, 0.0)).xyz * iV.w;
        float L = length(v.xy);
        vec2 d = L > 1e-4 ? v.xy / L : vec2(1.0, 0.0);
        float w = max(iS.x, far * 0.0016);
        mv.xyz += v * (p.x - 0.5);
        mv.xy += d * p.x * w + vec2(-d.y, d.x) * p.y * w;
      } else {
        float s = sin(iS.y), c = cos(iS.y);
        o = vec2(p.x * c - p.y * s, p.x * s + p.y * c) * iS.x;
        mv.xy += o;
      }
      gl_Position = projectionMatrix * mv;
      if (iS.w < 8.5) {
        float bias = min(iS.x * 0.4, far * 0.3);
        vec4 nearer = projectionMatrix * (mv + vec4(0.0, 0.0, bias, 0.0));
        above = clamp((iPos.y + dot(vec3(o, bias), viewMatrix[1].xyz) - iPos.w) / (iS.x * 0.3 + 0.05), 0.0, 1.0);
        gl_Position.z = nearer.z / nearer.w * gl_Position.w;
      }
      float tile = min(iS.w, 7.0);
      vUv = (uv * 0.98 + 0.01 + vec2(mod(tile, 4.0), floor(tile / 4.0))) * vec2(0.25, 0.5);
      vQ = uv * 2.0 - 1.0;
      vCol = vec4(pow(max(iCol.rgb, 0.0), vec3(2.2)), iCol.a);
      vK = vec4(iS.z, iS.w, smoothstep(2.0, 9.0, far), above);
    }`,
  fragmentShader: `
    uniform sampler2D uMap;
    varying vec2 vUv; varying vec2 vQ; varying vec4 vCol; varying vec4 vK;
    void main() {
      float a; vec3 c = vCol.rgb;
      if (vK.y > 8.5) {
        // (kept in range: at a triangle's edge, anti-aliasing can sample just outside it)
        float w = clamp(1.0 - abs(vQ.y), 0.0, 1.0), l = clamp(vQ.x * 0.5 + 0.5, 0.0, 1.0);
        a = w * w * l * l * (1.0 - smoothstep(0.9, 1.0, l));
        c = c * 1.6 + vec3(0.9) * pow(w, 6.0) * l;
      } else if (vK.y > 7.5) {
        float r = dot(vQ, vQ);
        a = max(0.0, exp(-r * 3.6) - 0.028);
        c += vec3(0.6, 0.5, 0.35) * pow(max(0.0, 1.0 - r), 9.0) * max(c.r, c.g);
      } else {
        vec4 t = texture2D(uMap, vUv);
        float er = vK.x * 0.7;
        a = smoothstep(er, er + 0.45, t.a) * (0.35 + 0.95 * t.b);
        c = c * 1.1 + vec3(0.45, 0.3, 0.1) * pow(t.b, 3.0) * (1.0 - vK.x) * step(c.b, c.r);
      }
      a *= vCol.a * vK.z * vK.w;
      if (a < 0.004) discard;
      gl_FragColor = vec4(c, a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

const FIELDS = ['px', 'py', 'pz', 'vx', 'vy', 'vz', 'age', 'life', 's0', 's1', 'a0', 'fin', 'drag', 'grav', 'r', 'g', 'b', 'r1', 'g1', 'b1', 'rot', 'vrot', 'type', 'wind', 'len', 'floor', 'gy', 'heat', 'cool'];
const WHITE = [1, 1, 1];
const _sun = new THREE.Vector3();

export class Particles {
  constructor(scene, cap, fire) {
    this.cap = cap;
    this.n = 0;
    this.fire = fire;
    this.heightAt = null; // (x, z) => ground, for soft edges where a puff meets it
    for (const f of FIELDS) this[f] = new Float32Array(cap);
    const geo = new THREE.InstancedBufferGeometry();
    const quad = new THREE.PlaneGeometry(1, 1);
    geo.index = quad.index;
    geo.setAttribute('position', quad.attributes.position);
    geo.setAttribute('uv', quad.attributes.uv);
    const att = (name, w) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(cap * w), w).setUsage(THREE.DynamicDrawUsage); geo.setAttribute(name, a); return a; };
    this.iPos = att('iPos', 4);
    this.iCol = att('iCol', 4);
    this.iS = att('iS', 4);
    if (fire) this.iV = att('iV', 4);
    geo.instanceCount = 0;
    const mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: puffSheet() }, uSun: { value: new THREE.Vector3(0, 1, 0) } },
      ...(fire ? FIRE_SHADER : SMOKE_SHADER),
      transparent: true, depthWrite: false,
      blending: fire ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = fire ? 5 : 3;
    this.mesh.onBeforeRender = (_r, _s, cam) => mat.uniforms.uSun.value.copy(_sun.copy(SKY.sunDir).transformDirection(cam.matrixWorldInverse));
    this.geo = geo;
    scene.add(this.mesh);
  }

  // o: { x,y,z, vx,vy,vz, life, s0, s1 (sizes), a (opacity), c0, c1 (colours),
  //      drag, grav, rot, vrot, fin (fade-in share), wind, floor (bounces there),
  //      heat (smoke, 0 to 1), cool (seconds until the glow is gone), soft (fire: plain glow), streak (fire: seconds of tail) }
  add(o) {
    let i = this.n;
    if (i >= this.cap) i = Math.floor(Math.random() * this.cap); // overwrite a random old one
    else this.n++;
    this.px[i] = o.x; this.py[i] = o.y; this.pz[i] = o.z;
    this.vx[i] = o.vx || 0; this.vy[i] = o.vy || 0; this.vz[i] = o.vz || 0;
    this.age[i] = -1; this.life[i] = o.life; // -1: new, shown for at least one frame
    this.s0[i] = o.s0; this.s1[i] = o.s1 ?? o.s0;
    this.a0[i] = o.a ?? 1; this.fin[i] = o.fin ?? (o.life < 0.4 ? 0 : 0.08); // short flashes start fully visible
    this.drag[i] = o.drag ?? 0; this.grav[i] = o.grav ?? 0;
    const c0 = o.c0 || WHITE, c1 = o.c1 || c0;
    this.r[i] = c0[0]; this.g[i] = c0[1]; this.b[i] = c0[2];
    this.r1[i] = c1[0]; this.g1[i] = c1[1]; this.b1[i] = c1[2];
    this.rot[i] = o.rot ?? Math.random() * 6.28; this.vrot[i] = o.vrot ?? (Math.random() - 0.5) * 0.6;
    this.type[i] = o.streak ? 9 : o.soft ? 8 : (Math.random() * 8) | 0;
    this.heat[i] = Math.min(0.98, o.heat || 0); this.cool[i] = o.cool ?? o.life * 0.62;
    this.len[i] = o.streak || 0;
    this.wind[i] = o.wind ?? (this.fire ? 0 : 1);
    this.floor[i] = o.floor ?? -1e4;
    this.gy[i] = this.heightAt && !o.streak ? this.heightAt(o.x, o.z) : -1e4;
  }

  update(dt) {
    const P = this.iPos.array, C = this.iCol.array, S = this.iS.array, V = this.iV?.array;
    for (let i = 0; i < this.n; i++) {
      this.age[i] = this.age[i] < 0 ? 0 : this.age[i] + dt;
      if (this.age[i] >= this.life[i]) { this.n--; if (i !== this.n) for (const f of FIELDS) this[f][i] = this[f][this.n]; i--; continue; }
      const k = this.age[i] / this.life[i];
      const dr = Math.max(0, 1 - this.drag[i] * dt), w = this.wind[i] * dt * 0.9;
      this.vx[i] = this.vx[i] * dr + (2.1 - this.vx[i]) * Math.min(1, w * 0.35);
      this.vz[i] = this.vz[i] * dr + (0.9 - this.vz[i]) * Math.min(1, w * 0.35);
      this.vy[i] = this.vy[i] * dr - this.grav[i] * dt;
      this.px[i] += this.vx[i] * dt; this.py[i] += this.vy[i] * dt; this.pz[i] += this.vz[i] * dt;
      if (this.py[i] < this.floor[i]) { this.py[i] = this.floor[i]; this.vy[i] *= -0.35; this.vx[i] *= 0.6; this.vz[i] *= 0.6; }
      this.rot[i] += this.vrot[i] * dt;
      const j = i * 4;
      P[j] = this.px[i]; P[j + 1] = this.py[i]; P[j + 2] = this.pz[i]; P[j + 3] = this.gy[i];
      const f = this.fin[i];
      const q = k < f ? 0 : (k - f) / (1 - f);
      C[j] = this.r[i] + (this.r1[i] - this.r[i]) * k;
      C[j + 1] = this.g[i] + (this.g1[i] - this.g[i]) * k;
      C[j + 2] = this.b[i] + (this.b1[i] - this.b[i]) * k;
      C[j + 3] = this.a0[i] * (k < f ? k / f : 1 - (this.fire ? q : q * q * (0.35 + 0.65 * q)));
      S[j] = this.s0[i] + (this.s1[i] - this.s0[i]) * Math.sqrt(k);
      S[j + 1] = this.rot[i];
      S[j + 2] = k;
      const h = this.heat[i], a = h ? Math.min(1, this.age[i] / this.cool[i]) : 1;
      S[j + 3] = this.type[i] + h * (1 - a * a * (3 - 2 * a));
      if (V) { V[j] = this.vx[i]; V[j + 1] = this.vy[i]; V[j + 2] = this.vz[i]; V[j + 3] = this.len[i]; }
    }
    this.geo.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (!this.n) return;
    for (const [att, w] of [[this.iPos, 4], [this.iCol, 4], [this.iS, 4], [this.iV, 4]]) {
      if (!att) continue;
      att.clearUpdateRanges();
      att.addUpdateRange(0, this.n * w);
      att.needsUpdate = true;
    }
  }

  dispose(scene) { scene.remove(this.mesh); this.geo.dispose(); this.mesh.material.dispose(); }
}

// ------------------------------------------------------------------- debris
// Chunks thrown by explosions: they tumble, bounce, come to rest and sink away.
const chunkGeo = (() => {
  const g = new THREE.BoxGeometry(1, 0.55, 0.8, 1, 1, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const h = (a) => { const s = Math.sin(p.getX(i) * 91.7 + p.getY(i) * 47.3 + p.getZ(i) * 29.1 + a) * 4375.5; return s - Math.floor(s) - 0.5; };
    p.setXYZ(i, p.getX(i) + h(1) * 0.4, p.getY(i) + h(2) * 0.3, p.getZ(i) + h(3) * 0.4);
  }
  g.computeVertexNormals();
  return g;
})();
const chunkMat = new THREE.MeshLambertMaterial({ color: '#ffffff' });
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color();

export class Chunks {
  constructor(scene, cap = 260) {
    this.cap = cap;
    this.list = [];
    this.mesh = new THREE.InstancedMesh(chunkGeo, chunkMat, cap);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.setColorAt(0, _c.set('#fff'));
    this.mesh.count = 0;
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
  }

  // hot: trails smoke and glows as it flies
  add(x, y, z, vx, vy, vz, size, color, hot = false) {
    if (this.list.length >= this.cap) this.list.shift();
    const a = Math.random() * 6.28, b = Math.acos(Math.random() * 2 - 1);
    this.list.push({ x, y, z, vx, vy, vz, size, color, hot, t: 0, acc: 0, life: 5 + Math.random() * 3, ax: new THREE.Vector3(Math.sin(b) * Math.cos(a), Math.cos(b), Math.sin(b) * Math.sin(a)), rot: Math.random() * 6, spin: 4 + Math.random() * 10, stretch: 0.6 + Math.random() * 1.1 });
  }

  update(dt, fx) {
    let n = 0;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const c = this.list[i];
      c.t += dt;
      if (c.t > c.life) { this.list.splice(i, 1); continue; }
      const g = fx.heightAt ? fx.heightAt(c.x, c.z) : 0;
      if (!c.still) {
        c.vy -= 24 * dt;
        c.x += c.vx * dt; c.y += c.vy * dt; c.z += c.vz * dt;
        c.rot += c.spin * dt;
        if (c.y < g + c.size * 0.2) {
          if (g <= 0) { this.list.splice(i, 1); fx.drip?.(c.x, c.z, c.size); continue; } // fell in the sea
          c.y = g + c.size * 0.2;
          c.vy = Math.abs(c.vy) * 0.32; c.vx *= 0.55; c.vz *= 0.55; c.spin *= 0.5;
          if (c.vy < 1.4) c.still = true;
        }
        if (c.hot && (c.acc += dt) > 0.026) {
          c.acc = 0;
          fx.smoke.add({ x: c.x, y: c.y, z: c.z, vy: 0.6, life: 1.1 + Math.random() * 0.7, s0: c.size * 1.7, s1: c.size * 4, c0: [0.16, 0.15, 0.14], c1: [0.36, 0.35, 0.34], a: 0.5, heat: c.t < 0.8 ? 0.85 : 0, cool: 0.3, drag: 1, fin: 0 });
        }
      } else if (c.t > c.life - 1) c.y -= dt * c.size * 0.7;
      _q.setFromAxisAngle(c.ax, c.rot);
      _m.compose(_p.set(c.x, c.y, c.z), _q, _s.set(c.size * c.stretch, c.size, c.size));
      this.mesh.setMatrixAt(n, _m);
      this.mesh.setColorAt(n, _c.set(c.color));
      n++;
    }
    this.mesh.count = n;
    this.mesh.visible = n > 0;
    if (n) { this.mesh.instanceMatrix.needsUpdate = true; this.mesh.instanceColor.needsUpdate = true; }
  }

  dispose(scene) { scene.remove(this.mesh); this.mesh.dispose(); this.list = []; }
}

// ------------------------------------------------------------------ lights
// Explosions, launches and muzzle flashes light up the ground and the models
// around them (High and Ultra). A few lights are shared, brightest first.
export const LIGHTS = {
  pool: [],
  attach(scene) { for (let i = 0; i < 3; i++) { const l = new THREE.PointLight('#ffb066', 0, 60, 2); l.position.y = -50; scene.add(l); this.pool.push({ l, t: 1, life: 1, k: 0 }); } },
  quality(on) { this.on = on; for (const s of this.pool) s.l.visible = on; },
  flash(x, y, z, range, power = 1, life = 0.35, color = '#ffb066') {
    if (!this.on) return;
    let best = this.pool[0];
    for (const s of this.pool) if (s.l.intensity < best.l.intensity) best = s;
    const k = power * range * range * 0.5;
    if (best.l.intensity > k) return;
    best.l.position.set(x, y, z);
    best.l.color.set(color);
    best.l.distance = range * 2.4;
    best.l.intensity = best.k = k;
    best.t = 0; best.life = life;
  },
  update(dt) {
    for (const s of this.pool) {
      if (s.t >= 1) { s.l.intensity = 0; continue; }
      s.t = Math.min(1, s.t + dt / s.life);
      s.l.intensity = s.k * (1 - s.t) ** 2;
    }
  },
  clear() { for (const s of this.pool) { s.t = 1; s.l.intensity = 0; } },
};

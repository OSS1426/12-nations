// How models look up close: painted metal with panel lines, rivets, chipped
// edges, rust streaks and dirt; camouflage; concrete, brick, glass fronts and
// running tank tracks; battle damage and scorching; buildings rising during
// construction. One material draws every unit and building of every nation:
// colours and state come per instance (see fleet.js).

import * as THREE from 'three';
import { withCloudShade, ATMOS } from '../scene.js';
import { GFX } from '../gfx.js';

// Camouflage patterns by climate: base tone, second tone, dark accent.
export const CAMO_INDEX = { temperate: 0, monsoon: 1, boreal: 2, desert: 3, arid: 4 };
const CAMO = [
  ['#66743f', '#454f2c', '#2b2a20'],
  ['#4e6a3a', '#35482a', '#6b5a38'],
  ['#c3c9c6', '#8b969a', '#4b555b'],
  ['#c2a772', '#a08150', '#77603c'],
  ['#a39764', '#77713f', '#57462c'],
];
const uCamo = { value: CAMO.flat().map((c) => new THREE.Color(c)) };

// Tiling detail map. R: panel height (lines and rivets), G: grime, B: rain
// streaks, A: speckle.
let detailTex = null;
function detailTexture() {
  if (detailTex) return detailTex;
  const S = 512, h = new Float32Array(S * S).fill(1);
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  // panels: split the tile again and again
  const lines = [];
  const split = (x, y, w, hh, d) => {
    if (d === 0 || (w < 90 && hh < 90) || (d < 3 && rnd() < 0.16)) { lines.push([x, y, w, hh]); return; }
    if (w > hh * (0.7 + rnd() * 0.6)) { const c = Math.round(w * (0.3 + rnd() * 0.4)); split(x, y, c, hh, d - 1); split(x + c, y, w - c, hh, d - 1); } else { const c = Math.round(hh * (0.3 + rnd() * 0.4)); split(x, y, w, c, d - 1); split(x, y + c, w, hh - c, d - 1); }
  };
  split(0, 0, S, S, 5);
  const put = (x, y, v) => { const i = ((y % S) + S) % S * S + (((x % S) + S) % S); h[i] = Math.min(h[i], v); };
  for (const [x, y, w, hh] of lines) {
    for (let i = 0; i < w; i++) { put(x + i, y, 0.05); put(x + i, y + 1, 0.3); put(x + i, y - 1, 0.55); }
    for (let i = 0; i < hh; i++) { put(x, y + i, 0.05); put(x + 1, y + i, 0.3); put(x - 1, y + i, 0.55); }
    const rivet = (rx, ry) => { put(rx, ry, 0.84); put(rx + 1, ry, 0.9); put(rx, ry + 1, 0.9); };
    for (let i = 14; i < w - 8; i += 21) { rivet(x + i, y + 8); rivet(x + i, y + hh - 9); }
    for (let i = 14; i < hh - 8; i += 21) { rivet(x + 8, y + i); rivet(x + w - 9, y + i); }
    // hatches and vents on some panels
    if (w > 60 && hh > 50 && rnd() < 0.5) {
      const hw = 22 + rnd() * 16, hy = 16 + rnd() * 12, cx = Math.round(x + w / 2 - hw / 2), cy = Math.round(y + hh / 2 - hy / 2);
      if (rnd() < 0.45) for (let r = 0; r < 5; r++) for (let i = 0; i < hw; i++) { put(cx + i, cy + r * 5, 0.12); put(cx + i, cy + r * 5 + 1, 0.4); }
      else { for (let i = 0; i < hw; i++) { put(cx + i, cy, 0.2); put(cx + i, cy + Math.round(hy), 0.2); } for (let i = 0; i < hy; i++) { put(cx, cy + i, 0.2); put(cx + Math.round(hw), cy + i, 0.2); } }
    }
  }
  const grid = (cells) => Float32Array.from({ length: cells * cells }, rnd);
  const noise = (g, cx, cy, x, y) => {
    const fx = (x / S) * cx, fy = (y / S) * cy, ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const n = Math.max(cx, cy), at = (a, b) => g[(b % cy) * n + (a % cx)];
    const p = at(ix, iy), q = at(ix + 1, iy), r = at(ix, iy + 1), s = at(ix + 1, iy + 1);
    return p + (q - p) * sx + (r - p) * sy + (p - q - r + s) * sx * sy;
  };
  const g8 = grid(8), g24 = grid(24), g64 = grid(64), g128 = grid(128), st = grid(96);
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x, k = i * 4;
    const grime = noise(g8, 8, 8, x, y) * 0.45 + noise(g24, 24, 24, x, y) * 0.33 + noise(g64, 64, 64, x, y) * 0.22;
    const streak = noise(st, 96, 3, x, y) * 0.65 + noise(g128, 128, 10, x, y) * 0.35;
    data[k] = h[i] * 255;
    data[k + 1] = grime * 255;
    data[k + 2] = streak * 255;
    data[k + 3] = (rnd() * 0.55 + noise(g128, 128, 128, x, y) * 0.45) * 255;
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  detailTex = t;
  return t;
}

const VERT_HEAD = `
attribute vec4 aCol;
attribute vec4 aDat;
attribute vec4 aDa2;
attribute vec3 aPiv;
#ifdef USE_INSTANCING
attribute vec4 iA;
attribute vec4 iB;
#else
uniform vec4 iA;
uniform vec4 iB;
#endif
varying vec4 vCol;
varying vec4 vDat;
varying vec4 vFx;
varying vec4 vSt;
varying vec3 vObj;
varying vec3 vObjN;
varying vec3 vTeam;
varying float vCut;
varying float vBelt;
`;
// iA: distance rolled, camouflage, damage (0 to 1, 2 = burnt out), seed.
// iB: team colour, world height a building has reached (large when finished).
const VERT_WHEEL = `
  vBelt = -1000.0;
  if (aPiv.z > 0.0) {
    float wa = -iA.x / aPiv.z, wc = cos(wa), ws = sin(wa);
    vec2 wp = transformed.xy - aPiv.xy;
    transformed.xy = aPiv.xy + vec2(wp.x * wc - wp.y * ws, wp.x * ws + wp.y * wc);
  } else if (aPiv.z < -1.5) { // a leg swinging from the hip
    float wa = sin(iA.x * 2.4 + aPiv.z * 3.14159 + iA.w * 5.0) * 0.5, wc = cos(wa), ws = sin(wa);
    vec2 wp = transformed.xy - aPiv.xy;
    transformed.xy = aPiv.xy + vec2(wp.x * wc - wp.y * ws, wp.x * ws + wp.y * wc);
  } else if (aPiv.z < 0.0) vBelt = aPiv.x + iA.x;
  vObj = position;
  vObjN = normal;
  vCol = vec4(pow(max(aCol.rgb, 0.0), vec3(2.2)), aCol.a);
  vDat = vec4(aDat.x, aDat.y / 255.0, aDat.z / 255.0, aDat.w);
  vTeam = iB.rgb;
  vCut = iB.w;
  vSt = iA;
  vFx = vec4(aDa2.x / 255.0, aDa2.y / 255.0, aDa2.z, aDa2.w);
`;

const FRAG_HEAD = `
varying vec4 vCol;
varying vec4 vDat;
varying vec4 vFx;
varying vec4 vSt;
varying vec3 vObj;
varying vec3 vObjN;
varying vec3 vTeam;
varying float vCut;
varying float vBelt;
uniform sampler2D uDetail;
uniform vec3 uCamo[15];
float gRough = 0.6; float gMetal = 0.1; float gH = 0.0; float gAo = 1.0; vec3 gGlow = vec3(0.0);
float hash21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
// a line of width w at every whole number, softened when far away
float gridLine(float x, float w) { float f = fwidth(x) * 1.2; float d = abs(fract(x - 0.5) - 0.5); return (1.0 - smoothstep(w, w + f, d)) * clamp(w * 6.0 / (f + 0.001), 0.0, 1.0); }
`;

const FRAG_COLOR = `
{
  if (vCloudW.y > vCut) discard;
  vec3 base = vCol.rgb;
  float kind = floor(vDat.x + 0.5), det = floor(vDat.w + 0.5);
  float seed = vSt.w;
  gRough = vDat.y; gMetal = vDat.z; gAo = vCol.a;
  vec3 an = abs(vObjN);
  bool top = an.y > max(an.x, an.z);
  vec2 uv = top ? vObj.xz : (an.x > an.z ? vObj.zy : vObj.xy);
  if (kind == 1.0) base = vTeam * vCol.rgb;
  else if (kind == 2.0 || kind == 3.0) {
    int ci = int(vSt.y + 0.5) * 3;
    base = uCamo[ci];
    if (kind == 2.0) {
      vec2 cp = vec2(vObj.x + vObj.y * 0.45, vObj.z + vObj.y * 0.8) * 0.052 + seed * 0.731;
      float c1 = texture2D(uCloudTex, cp).r, c2 = texture2D(uCloudTex, cp * 1.35 + 0.43).r;
      float e = 0.012 + fwidth(cp.x) * 3.0;
      base = mix(base, uCamo[ci + 1], smoothstep(0.5 - e, 0.5 + e, c1));
      base = mix(base, uCamo[ci + 2], smoothstep(0.585 - e, 0.585 + e, c2));
    }
    base *= vCol.rgb * 1.02;
  }
  vec4 dt = vec4(1.0, 0.5, 0.5, 0.5);
  float clean = vFx.x > 0.0 ? 0.0 : 1.0;
  if (det == 1.0 || det == 2.0) {
    float sc = det == 1.0 ? 0.24 : 0.105;
    dt = texture2D(uDetail, uv * sc + seed * 0.13);
    base *= mix(det == 1.0 ? 0.55 : 0.66, 1.0, dt.r) * (0.84 + 0.32 * dt.g);
    gH = dt.r * 0.012 * clamp(1.6 - fwidth(uv.x + uv.y) * 45.0, 0.0, 1.0);
    gRough = clamp(gRough + (dt.g - 0.5) * 0.3, 0.08, 1.0);
    if (!top) {
      float st = smoothstep(0.62, 0.9, dt.b) * (det == 2.0 ? 0.42 : 0.2);
      base = mix(base, base * vec3(0.6, 0.45, 0.33), st);
    }
  } else if (det == 3.0) {
    dt = texture2D(uDetail, uv * 0.11 + seed * 0.17);
    float j = max(gridLine(uv.x / 2.6, 0.012), gridLine(uv.y / 2.6, 0.012));
    base *= (0.8 + 0.34 * dt.g) * (0.93 + 0.14 * texture2D(uDetail, uv * 0.9).a) * (1.0 - j * 0.35);
    if (!top) base *= 1.0 - 0.22 * smoothstep(0.55, 0.95, dt.b);
    gH = -j * 0.03;
  } else if (det == 4.0) {
    vec2 b = uv * vec2(1.7, 3.6); b.x += 0.5 * mod(floor(b.y), 2.0);
    float m = max(gridLine(b.x, 0.05), gridLine(b.y, 0.08));
    base *= 0.82 + 0.3 * hash21(floor(b));
    base = mix(base, vec3(0.42, 0.4, 0.37), m * 0.75);
    gH = -m * 0.02;
  } else if (det == 5.0) {
    float x = uv.x * 3.4, f = clamp(1.0 - fwidth(x) * 1.1, 0.0, 1.0);
    float w = sin(x * 6.2832);
    base *= 1.0 + w * 0.13 * f;
    gH = w * 0.03 * f;
    dt = texture2D(uDetail, uv * 0.12 + seed * 0.21);
    base *= 0.8 + 0.36 * dt.g;
    if (!top) base = mix(base, base * vec3(0.68, 0.47, 0.34), smoothstep(0.6, 0.9, dt.b) * 0.45);
  } else if (det == 6.0) {
    float x = vBelt / 0.3, f = clamp(1.3 - fwidth(x), 0.0, 1.0);
    float p = fract(x), gap = smoothstep(0.1, 0.18, p) * smoothstep(1.0, 0.92, p);
    float pad = smoothstep(0.28, 0.34, p) * smoothstep(0.78, 0.72, p);
    base *= mix(1.0, mix(0.35, 1.0 + pad * 0.7, gap), f);
    gH = gap * 0.05 * f; gMetal = 0.55; gRough = 0.55 - pad * 0.1;
    base = mix(base, vec3(0.13, 0.1, 0.07), 0.35 * texture2D(uDetail, vObj.xy * 0.3).g);
  } else if (det == 7.0) {
    // glass front: panes, mullions, some with blinds, some lit
    vec2 c = uv * vec2(1.85, 1.72) + vec2(0.0, 0.1);
    float m = max(gridLine(c.x, 0.085), gridLine(c.y, 0.14));
    float h1 = hash21(floor(c) + floor(seed * 40.0));
    float far = clamp(fwidth(c.y) * 1.4, 0.0, 1.0);
    vec3 glass = mix(vec3(0.03, 0.05, 0.075), vec3(0.16, 0.2, 0.23), step(0.72, h1) * 0.7);
    float lit = step(0.93, h1) * (1.0 - far);
    base = mix(glass, base, m);
    gRough = mix(0.07, 0.6, m); gMetal = mix(0.65, 0.1, m);
    gGlow += vec3(1.0, 0.78, 0.45) * lit * 0.55 * (1.0 - m);
    gH = m * 0.03;
  } else if (det == 8.0) {
    float a = texture2D(uDetail, uv * 0.13 + seed).g, b = texture2D(uDetail, uv * 0.7).a;
    base *= 0.62 + 0.5 * a + 0.25 * b;
    gH = b * 0.05;
  } else if (det == 9.0) {
    float x = uv.x * 2.4, l = gridLine(x, 0.04);
    base *= (0.75 + 0.35 * hash21(vec2(floor(x + 0.5), 3.0))) * (1.0 - l * 0.6) * (0.85 + 0.3 * texture2D(uDetail, uv * vec2(0.9, 0.08)).g);
  } else if (det == 10.0) {
    dt = texture2D(uDetail, uv * 0.09 + seed * 0.3);
    base *= (0.72 + 0.45 * dt.g) * (0.86 + 0.28 * texture2D(uDetail, uv * 1.3).a);
  } else if (det == 11.0) {
    float x = (uv.x + uv.y) * 1.25, f = clamp(fwidth(x) * 1.5, 0.0, 1.0);
    base = mix(base, vec3(0.02), mix(smoothstep(0.47, 0.53, abs(fract(x) - 0.5) * 2.0), 0.5, f));
  } else if (det == 12.0) {
    vec2 c = uv * 1.6;
    float m = max(gridLine(c.x, 0.05), gridLine(c.y, 0.05));
    base = mix(vec3(0.012, 0.03, 0.09), vec3(0.35, 0.4, 0.45), m); gRough = 0.14; gMetal = 0.6;
  } else if (det == 13.0) {
    float x = uv.x * 1.5, f = clamp(1.0 - fwidth(x), 0.0, 1.0);
    float r = abs(fract(x) - 0.5) * 2.0;
    base = mix(base * 0.85, mix(vec3(0.09, 0.06, 0.035), base * (0.7 + 0.7 * r), smoothstep(0.2, 0.5, r)), f);
    base *= 0.72 + 0.56 * texture2D(uDetail, uv * vec2(0.6, 0.12)).g;
    gH = r * 0.12 * f;
  } else if (det == 14.0) {
    vec2 b = uv * vec2(2.2, 2.6); b.x += 0.5 * mod(floor(b.y), 2.0);
    float r = fract(b.y), f = clamp(1.0 - fwidth(b.y), 0.0, 1.0);
    base *= mix(1.0, (0.65 + 0.45 * r) * (0.88 + 0.24 * hash21(floor(b))), f);
    gH = r * 0.05 * f;
  } else if (clean > 0.0) {
    float g0 = texture2D(uDetail, uv * 0.16 + seed * 0.19).g;
    base *= 0.88 + 0.24 * g0;
    gRough = clamp(gRough + (g0 - 0.5) * 0.18, 0.05, 1.0);
  }
  // edges: bright worn paint, chipped to bare metal in places
  float edge = vFx.y * clean;
  if (edge > 0.01) {
    float ch = texture2D(uDetail, uv * 0.35 + seed * 0.4).g;
    base = mix(base * (1.0 + 0.42 * edge), vec3(0.42, 0.43, 0.44), smoothstep(0.6, 0.72, ch) * edge * 0.55);
    gRough = mix(gRough, 0.38, edge * 0.5);
  }
  // dust and mud toward the ground
  base = mix(base, vec3(0.2, 0.165, 0.12), clean * vFx.w * clamp(0.5 - vObj.y * 0.75, 0.0, 0.42) * (kind == 0.0 && det > 6.5 ? 0.0 : 1.0) * step(-0.05, vObj.y) * step(0.5, vSt.z + 1.0));
  // snow lies on roofs, decks and hulls; rain makes everything shine
  if (uSeason.x > 0.02 && clean > 0.0) {
    float up = normalize(vObjN).y;
    float lie = smoothstep(0.55, 0.85, up) * smoothstep(1.0 - uSeason.x * 0.85, 1.25 - uSeason.x * 0.85, texture2D(uDetail, uv * 0.13 + seed).g * 0.7 + texture2D(uCloudTex, uv * 0.05 + seed).r * 0.5);
    base = mix(base, vec3(0.66, 0.71, 0.78), lie * 0.9);
    gRough = mix(gRough, 0.9, lie); gMetal *= 1.0 - lie; gH *= 1.0 - lie;
  }
  gRough = mix(gRough, gRough * 0.45, uSeason.w * 0.8); base *= 1.0 - 0.14 * uSeason.w;
  // battle damage: soot patches, then a burnt-out shell with embers
  float dm = vSt.z;
  if (dm > 0.01) {
    float dn = texture2D(uCloudTex, (uv + vObj.y * 0.3) * 0.075 + seed * 0.61).r;
    float fine = texture2D(uDetail, uv * 0.5).g;
    if (dm < 1.5) {
      float s = smoothstep(0.66 - dm * 0.34, 0.76 - dm * 0.3, dn + (fine - 0.5) * 0.18);
      base = mix(base, vec3(0.018, 0.016, 0.014), s * 0.9);
      gRough = mix(gRough, 0.95, s); gMetal *= 1.0 - s;
    } else {
      base = mix(vec3(0.02, 0.018, 0.016), vec3(0.11, 0.075, 0.05), smoothstep(0.45, 0.7, fine)) * (0.7 + 0.5 * dn);
      float em = smoothstep(0.016, 0.0, abs(dn - 0.5)) * (dm - 1.5) * 1.6 * smoothstep(0.35, 0.65, fine);
      gGlow += vec3(1.6, 0.42, 0.06) * em;
      gRough = 0.95; gMetal = 0.1;
    }
  }
  // the building line while under construction
  if (vCut < 9000.0) {
    float cl = smoothstep(0.55, 0.0, vCut - vCloudW.y);
    base = mix(base, vec3(0.45, 0.42, 0.38), 0.35);
    gGlow += vec3(1.0, 0.62, 0.18) * cl * 0.9;
  }
  float blink = 1.0;
  if (vFx.z > 0.5) { float ph = fract(uAtmosT * (vFx.z > 1.5 ? 0.45 : 1.1) + seed * 7.0); blink = vFx.z > 2.5 ? 1.0 : smoothstep(0.0, 0.04, ph) * smoothstep(0.22, 0.12, ph); }
  gGlow += base * vFx.x * 5.0 * blink * step(vSt.z, 1.5);
  diffuseColor.rgb = base * (vFx.x > 0.0 ? 0.35 : 1.0);
}
`;

const FRAG_BUMP = `
#ifdef MODEL_BUMP
{
  vec3 bx = dFdx(-vViewPosition), by = dFdy(-vViewPosition);
  vec3 r1 = cross(by, normal), r2 = cross(normal, bx);
  float bd = dot(bx, r1) * faceDirection;
  float fade = 1.0 - smoothstep(60.0, 150.0, length(vViewPosition));
  vec3 gr = sign(bd) * (dFdx(gH) * r1 + dFdy(gH) * r2) * fade;
  vec3 bn = abs(bd) * normal - gr;
  float bl = dot(bn, bn);
  if (bl > 1e-24) normal = bn * inversesqrt(bl);
}
#endif
`;

const FRAG_AO = `
{
  reflectedLight.indirectDiffuse *= gAo;
  reflectedLight.directDiffuse *= 0.62 + 0.38 * smoothstep(0.1, 0.75, gAo);
  float nv = saturate(dot(normal, normalize(vViewPosition)));
  float rim = pow(1.0 - nv, 3.5) * (0.35 + 0.65 * saturate(normal.y * 0.5 + 0.6));
  reflectedLight.indirectDiffuse += vec3(0.62, 0.74, 0.9) * rim * 0.16 * gAo;
  #ifdef STANDARD
  reflectedLight.indirectSpecular *= smoothstep(0.05, 0.8, gAo);
  reflectedLight.directSpecular *= smoothstep(0.1, 0.6, gAo);
  #endif
}
`;

const plainState = { iA: { value: new THREE.Vector4(0, 0, 0, 0) }, iB: { value: new THREE.Vector4(0.8, 0.8, 0.8, 1e5) } };

function skin(material) {
  material.onBeforeCompile = (shader) => {
    withCloudShade(shader);
    shader.uniforms.uDetail = { value: detailTexture() };
    shader.uniforms.uCamo = uCamo;
    shader.uniforms.iA = plainState.iA;
    shader.uniforms.iB = plainState.iB;
    const bump = GFX.p.water > 1;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>${VERT_HEAD}`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        if (aPiv.z > 0.0) { float na = -iA.x / aPiv.z, nc = cos(na), ns = sin(na); objectNormal.xy = vec2(objectNormal.x * nc - objectNormal.y * ns, objectNormal.x * ns + objectNormal.y * nc); }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>${VERT_WHEEL}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `${bump ? '#define MODEL_BUMP 1\n' : ''}#include <common>${FRAG_HEAD}`)
      .replace('#include <color_fragment>', `#include <color_fragment>${FRAG_COLOR}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = gRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = gMetal;')
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>${FRAG_BUMP}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += gGlow;')
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>${FRAG_AO}`);
  };
  material.customProgramCacheKey = () => `model-${material.type}-v8-${GFX.p.water > 1 ? 1 : 0}`;
  return material;
}

export const SKIN = {
  standard: skin(new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.1, envMapIntensity: 1.05 })),
  simple: skin(new THREE.MeshLambertMaterial()),
};

// ------------------------------------------------------- see-through parts
// Spinning rotor and propeller discs. iA.x: spin (0 to 1).
export const DISC = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.DoubleSide,
  uniforms: { uT: ATMOS.uAtmosT },
  vertexShader: `attribute vec4 iA; attribute vec4 iB; varying vec2 vP; varying vec4 vA;
    void main() { vP = uv * 2.0 - 1.0; vA = iA; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
  fragmentShader: `uniform float uT; varying vec2 vP; varying vec4 vA;
    void main() {
      float r = length(vP);
      if (r > 1.0) discard;
      float a = atan(vP.y, vP.x) * vA.y - uT * 41.0 + vA.w * 6.0;
      float blade = pow(0.5 + 0.5 * cos(a), 5.0);
      float tip = smoothstep(1.0, 0.97, r) * smoothstep(0.86, 0.94, r);
      float al = (0.13 + 0.2 * blade + tip * 0.22) * smoothstep(0.04, 0.16, r) * smoothstep(1.0, 0.96, r) * vA.x;
      vec3 c = mix(vec3(0.05, 0.055, 0.06), vec3(0.75, 0.72, 0.55), tip * 0.55);
      gl_FragColor = vec4(c, al);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

// Exhaust flames: iA = power, hue (0 rocket, 1 jet, 2 nuclear green-white), stretch, seed.
export const PLUME = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, side: THREE.FrontSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
  uniforms: { uT: ATMOS.uAtmosT, uCloudTex: ATMOS.uCloudTex },
  vertexShader: `attribute vec4 iA; attribute vec4 iB; uniform float uT; varying vec2 vU; varying vec4 vA; varying float vN;
    void main() {
      vU = uv; vA = iA;
      vec3 p = position;
      float fl = 0.88 + 0.12 * sin(uT * 61.0 + iA.w * 20.0) + 0.07 * sin(uT * 97.0 + iA.w * 9.0);
      p.x *= iA.z * fl;
      vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
      vec3 n = normalize(mat3(modelViewMatrix) * mat3(instanceMatrix) * normal);
      vN = abs(dot(n, normalize(-mv.xyz)));
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `uniform float uT; uniform sampler2D uCloudTex; varying vec2 vU; varying vec4 vA; varying float vN;
    void main() {
      float k = vU.x; // 0 at the nozzle, 1 at the tip
      float n = texture2D(uCloudTex, vec2(vU.y * 1.0 + vA.w, k * 0.6 - uT * 2.7)).r;
      float edge = smoothstep(0.0, 0.75, vN);
      float body = edge * edge * (1.0 - smoothstep(0.15, 1.02, k + (n - 0.5) * 0.9 + (1.0 - edge) * 0.3));
      float heat = clamp(1.0 - k * 1.25 - (1.0 - edge) * 0.75 + (n - 0.5) * 0.5, 0.0, 1.0);
      bool jet = vA.y > 0.5 && vA.y < 1.5;
      vec3 hot = vA.y > 1.5 ? vec3(0.8, 1.0, 0.7) : jet ? vec3(0.8, 0.86, 1.0) : vec3(1.0, 0.88, 0.55);
      vec3 mid = vA.y > 1.5 ? vec3(0.4, 1.0, 0.25) : jet ? vec3(1.0, 0.55, 0.22) : vec3(1.0, 0.45, 0.08);
      vec3 cool = vA.y > 1.5 ? vec3(0.1, 0.5, 0.1) : jet ? vec3(0.35, 0.22, 0.5) : vec3(0.75, 0.12, 0.02);
      vec3 c = mix(mix(cool, mid, smoothstep(0.0, 0.4, heat)), hot * 1.7, smoothstep(0.42, 0.95, heat));
      if (jet) c *= 0.75 + 0.5 * cos(k * 34.0) * (1.0 - k);
      gl_FragColor = vec4(c * 1.5 * body * vA.x, body * 0.55 * vA.x);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

// White water behind and along a ship. iA.x: speed (0 to 1).
export const WAKE = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
  uniforms: { uT: ATMOS.uAtmosT, uCloudTex: ATMOS.uCloudTex },
  vertexShader: `attribute vec4 iA; attribute vec4 iB; varying vec2 vU; varying vec4 vA; varying vec3 vW;
    void main() { vU = uv; vA = iA; vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0); w.y = 0.16; vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
  // uv.x: 0 at the bow to 1 far astern; uv.y: -1 to 1 across. hull: iB = bow end, stern end, half width
  fragmentShader: `uniform float uT; uniform sampler2D uCloudTex; varying vec2 vU; varying vec4 vA; varying vec3 vW;
    void main() {
      float x = vU.x, y = abs(vU.y * 2.0 - 1.0);
      float n = texture2D(uCloudTex, vW.xz * 0.055 + uT * 0.02).r * 0.6 + texture2D(uCloudTex, vW.zx * 0.16 - uT * 0.035).r * 0.4;
      float arm = 0.1 + x * 0.86;
      float v = smoothstep(0.1 + x * 0.12, 0.0, abs(y - arm)) * smoothstep(1.0, 0.25, x);
      float hull = smoothstep(0.2, 0.08, abs(y - 0.17)) * smoothstep(0.42, 0.3, x) * smoothstep(0.0, 0.05, x);
      float churn = smoothstep(0.2, 0.05, y) * smoothstep(0.3, 0.36, x) * smoothstep(1.0, 0.36, x);
      float f = v * 0.8 + hull * 0.85 + churn * 1.05;
      float a = f * smoothstep(0.62 - f * 0.4, 0.78 - f * 0.22, n + f * 0.2) * vA.x;
      gl_FragColor = vec4(vec3(0.93, 0.97, 1.0), clamp(a, 0.0, 0.9));
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
});

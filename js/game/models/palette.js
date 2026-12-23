// Paints shared by the models, and a few parts that many of them carry.

import * as THREE from 'three';
import { paint, DET } from './kit.js';

export const P = {
  // vehicles
  camo: paint('#ffffff', { kind: 2, det: DET.panel, rough: 0.62, metal: 0.12 }),
  camoLt: paint('#ffffff', { kind: 3, det: DET.panel, rough: 0.6, metal: 0.12 }),
  camoDk: paint('#a8a8a8', { kind: 3, det: DET.panel, rough: 0.66, metal: 0.12 }),
  cloth: paint('#e8e8e8', { kind: 2, rough: 0.95, metal: 0, wear: 0.2 }),
  vest: paint('#8c8c8c', { kind: 3, rough: 0.95, metal: 0, wear: 0.3 }),
  team: paint('#ffffff', { kind: 1, rough: 0.42, metal: 0.1 }),
  teamP: paint('#ffffff', { kind: 1, det: DET.panel, rough: 0.45, metal: 0.12 }),
  teamDk: paint('#9a9a9a', { kind: 1, det: DET.panel, rough: 0.5, metal: 0.12 }),
  teamGlow: paint('#ffffff', { kind: 1, emis: 0.5, blink: 3 }),
  steel: paint('#7b838b', { rough: 0.38, metal: 0.65 }),
  steelP: paint('#737b83', { rough: 0.42, metal: 0.55, det: DET.panel }),
  gun: paint('#33383d', { rough: 0.36, metal: 0.7 }),
  dark: paint('#24282c', { rough: 0.6, metal: 0.35 }),
  black: paint('#0d0f11', { rough: 0.85, metal: 0.1, wear: 0 }),
  grille: paint('#2b2f33', { rough: 0.6, metal: 0.5, det: DET.ribs }),
  tyre: paint('#1b1c1e', { rough: 0.92, metal: 0, wear: 0.2 }),
  belt: paint('#4a4640', { rough: 0.6, metal: 0.5, det: DET.track, wear: 0.3 }),
  glass: paint('#16222c', { rough: 0.06, metal: 0.75, wear: 0.15 }),
  glassLt: paint('#5d8aa6', { rough: 0.05, metal: 0.6, wear: 0.2 }),
  canopy: paint('#2e3b2f', { rough: 0.04, metal: 0.85, wear: 0.2 }),
  amberGlass: paint('#7a5a1e', { rough: 0.05, metal: 0.9, wear: 0.2 }),
  lens: paint('#fff3cf', { emis: 0.35, blink: 3, rough: 0.2 }),
  red: paint('#ff2a1a', { emis: 1, blink: 2 }),
  green: paint('#26ff5a', { emis: 0.8, blink: 2 }),
  white: paint('#ffffff', { emis: 1, blink: 1 }),
  beacon: paint('#ff9a1a', { emis: 1, blink: 1 }),
  tail: paint('#c3170c', { emis: 0.3, blink: 3 }),
  brass: paint('#a5803a', { rough: 0.35, metal: 0.8 }),
  yellow: paint('#eab021', { rough: 0.5, metal: 0.1, det: DET.panel }),
  hazard: paint('#e8b41d', { rough: 0.6, metal: 0.1, det: DET.hazard }),
  orange: paint('#e06a1f', { rough: 0.55, metal: 0.1 }),
  tarp: paint('#6b6547', { rough: 1, metal: 0, wear: 0.4 }),
  crate: paint('#7a6240', { rough: 0.9, metal: 0, det: DET.wood }),
  skin: paint('#b98a66', { rough: 0.8, metal: 0, wear: 0 }),
  boot: paint('#2c241c', { rough: 0.9, metal: 0, wear: 0 }),
  medic: paint('#1f9d57', { rough: 0.5 }),
  whiteP: paint('#e7eaec', { rough: 0.42, metal: 0.08, det: DET.panel }),
  whiteS: paint('#eceff1', { rough: 0.4, metal: 0.05 }),
  // ships
  hull: paint('#7f8b94', { rough: 0.5, metal: 0.22, det: DET.plates }),
  hullDk: paint('#56616a', { rough: 0.52, metal: 0.25, det: DET.plates }),
  sup: paint('#919ca4', { rough: 0.48, metal: 0.2, det: DET.panel }),
  supDk: paint('#65707a', { rough: 0.5, metal: 0.22, det: DET.panel }),
  anti: paint('#7d2a22', { rough: 0.75, metal: 0.05, det: DET.plates }),
  gasHull: paint('#8f3f33', { rough: 0.55, metal: 0.12, det: DET.plates }),
  boot2: paint('#17191b', { rough: 0.7, metal: 0.1 }),
  deck: paint('#4d565d', { rough: 0.88, metal: 0.05, det: DET.asphalt }),
  deckG: paint('#5d766c', { rough: 0.9, metal: 0.05, det: DET.asphalt }),
  deckRed: paint('#7c4433', { rough: 0.9, metal: 0.05, det: DET.asphalt }),
  sub: paint('#23292e', { rough: 0.62, metal: 0.18, det: DET.plates }),
  subDk: paint('#191d21', { rough: 0.7, metal: 0.15, det: DET.panel }),
  paleM: paint('#d5dade', { rough: 0.5, metal: 0.05 }),
  // aircraft
  air: paint('#8f9ba5', { rough: 0.36, metal: 0.35, det: DET.panel }),
  airLt: paint('#aeb8c0', { rough: 0.36, metal: 0.32, det: DET.panel }),
  airDk: paint('#5f6a74', { rough: 0.4, metal: 0.35, det: DET.panel }),
  airW: paint('#dfe4e8', { rough: 0.3, metal: 0.15, det: DET.panel }),
  stealth: paint('#3b424a', { rough: 0.5, metal: 0.3, det: DET.panel }),
  stealthDk: paint('#262b30', { rough: 0.55, metal: 0.3, det: DET.panel }),
  burnt: paint('#5a4a3e', { rough: 0.32, metal: 0.85, det: DET.ribs }),
  hot: paint('#ff8a3a', { emis: 0.3, blink: 3 }),
  hotShell: paint('#ffb04a', { emis: 0.6, blink: 3 }),
  hotNose: paint('#d9441a', { emis: 0.22, blink: 3 }),
  hotEdge: paint('#c8401a', { emis: 0.2, blink: 3 }),
  // construction and ground works
  camoG: paint('#ffffff', { kind: 3, det: DET.soil, rough: 1, metal: 0, wear: 0 }),
  dust: paint('#857a6a', { rough: 1, metal: 0, det: DET.soil }),
  teamCloth: paint('#ffffff', { kind: 1, rough: 0.9, metal: 0, wear: 0 }),
  canvas: paint('#e6e0d0', { rough: 0.95, metal: 0, wear: 0 }),
  soilL: paint('#9a8a68', { rough: 1, metal: 0, det: DET.soil }),
  sand: paint('#b59f74', { rough: 1, metal: 0, wear: 0.3 }),
  ore: paint('#5b5450', { rough: 0.85, metal: 0.25, det: DET.soil, wear: 0.4 }),
  barn: paint('#8e3b2d', { rough: 0.9, metal: 0, det: DET.wood }),
  leafLt: paint('#64843c', { rough: 1, metal: 0, det: DET.soil, wear: 0 }),
  grassLt: paint('#6f9c47', { rough: 1, metal: 0, det: DET.soil }),
  waterFoam: paint('#dcebf0', { rough: 0.6, metal: 0, wear: 0 }),
  facadeS: paint('#dcd3be', { rough: 0.7, metal: 0, det: DET.windows }),
  copperD: paint('#5f9c86', { rough: 0.5, metal: 0.35, det: DET.panel }),
  tail0: paint('#b93a2c', { rough: 0.55, metal: 0.08 }),
  brown: paint('#6a4632', { rough: 0.35, metal: 0.1 }),
  lineYD: paint('#d8ac26', { rough: 0.6, metal: 0.15 }),
  brassB: paint('#c09a4c', { rough: 0.25, metal: 0.9 }),
  medicG: paint('#22b065', { rough: 0.5, emis: 0.12, blink: 3 }),
  array: paint('#3c4a52', { rough: 0.4, metal: 0.4, det: DET.solar }),
  seats: paint('#8b9298', { rough: 0.8, metal: 0 }),
  seatsT: paint('#ffffff', { kind: 1, rough: 0.7, metal: 0, det: DET.ribs }),
  seatsW: paint('#dde1e3', { rough: 0.7, metal: 0, det: DET.ribs }),
  screen: paint('#4fb4ff', { emis: 0.5, blink: 3 }),
  conc: paint('#a7a59c', { rough: 0.92, metal: 0, det: DET.concrete }),
  concLt: paint('#c9c5b8', { rough: 0.9, metal: 0, det: DET.concrete }),
  concDk: paint('#76766f', { rough: 0.94, metal: 0, det: DET.concrete }),
  stone: paint('#d9d0bb', { rough: 0.85, metal: 0, det: DET.concrete }),
  marble: paint('#ece8de', { rough: 0.45, metal: 0, det: DET.concrete }),
  plaster: paint('#e2d8c4', { rough: 0.9, metal: 0, det: DET.concrete }),
  brick: paint('#9a5a43', { rough: 0.92, metal: 0, det: DET.brick }),
  facade: paint('#bfc4c6', { rough: 0.5, metal: 0.1, det: DET.windows }),
  facadeW: paint('#e6e3da', { rough: 0.6, metal: 0.05, det: DET.windows }),
  facadeB: paint('#8b8174', { rough: 0.6, metal: 0.05, det: DET.windows }),
  sheet: paint('#8d959b', { rough: 0.5, metal: 0.45, det: DET.ribs }),
  sheetB: paint('#7c8a93', { rough: 0.5, metal: 0.4, det: DET.ribs }),
  sheetG: paint('#6d7560', { rough: 0.55, metal: 0.35, det: DET.ribs }),
  sheetT: paint('#ffffff', { kind: 1, rough: 0.5, metal: 0.3, det: DET.ribs }),
  roof: paint('#666c72', { rough: 0.8, metal: 0.1, det: DET.asphalt }),
  roofTile: paint('#a5523a', { rough: 0.85, metal: 0, det: DET.tiles }),
  roofTeam: paint('#ffffff', { kind: 1, rough: 0.8, metal: 0, det: DET.tiles }),
  asphalt: paint('#62666a', { rough: 0.95, metal: 0, det: DET.asphalt }),
  soil: paint('#6f5c45', { rough: 1, metal: 0, det: DET.soil }),
  soilDk: paint('#4a3d2f', { rough: 1, metal: 0, det: DET.soil }),
  gravel: paint('#8b8478', { rough: 1, metal: 0, det: DET.soil }),
  grass: paint('#5f8a3b', { rough: 1, metal: 0, det: DET.soil }),
  leaf: paint('#48682f', { rough: 1, metal: 0, det: DET.soil, wear: 0 }),
  crop: paint('#c2a53f', { rough: 1, metal: 0, det: DET.crops }),
  cropG: paint('#6f9a34', { rough: 1, metal: 0, det: DET.crops }),
  water: paint('#1e5f7a', { rough: 0.05, metal: 0.3 }),
  wood: paint('#8a6a45', { rough: 0.9, metal: 0, det: DET.wood }),
  line: paint('#f1f3f4', { rough: 0.7, metal: 0 }),
  lineY: paint('#f0c22c', { rough: 0.7, metal: 0 }),
  solar: paint('#1a2f5a', { rough: 0.12, metal: 0.6, det: DET.solar }),
  copper: paint('#6fa58f', { rough: 0.6, metal: 0.3 }),
  gold: paint('#d6a632', { rough: 0.25, metal: 0.95 }),
  rust: paint('#7a4a2e', { rough: 0.85, metal: 0.3, det: DET.plates }),
  uranium: paint('#a3bd2c', { rough: 0.6, emis: 0.06, blink: 3 }),
  glow: paint('#6ff5d2', { emis: 0.8, blink: 3 }),
  lamp: paint('#fff0c8', { emis: 0.7, blink: 3 }),
};

// ------------------------------------------------------- shared see-through shapes
export const SHAPES = {
  // unit disc lying flat (rotors) and one facing forward (propellers)
  rotor: new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
  prop: new THREE.PlaneGeometry(2, 2).rotateY(Math.PI / 2),
  // exhaust flame: opens at x = 0 and points to -X; uv.x runs along it
  plume: (() => {
    const pos = [], nor = [], uv = [], idx = [];
    const R = [[0, 0.72], [0.05, 0.9], [0.14, 1], [0.3, 0.9], [0.5, 0.68], [0.75, 0.36], [1, 0.03]], S = 14;
    R.forEach(([k, r]) => { for (let j = 0; j <= S; j++) { const a = (j / S) * Math.PI * 2; pos.push(-k, Math.cos(a) * r, Math.sin(a) * r); nor.push(0, Math.cos(a), Math.sin(a)); uv.push(k, j / S); } });
    for (let i = 0; i < R.length - 1; i++) for (let j = 0; j < S; j++) { const a = i * (S + 1) + j, b = a + S + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    return g;
  })(),
  // water around and behind a ship: x from the bow (0.5) astern
  wake: (() => {
    const g = new THREE.PlaneGeometry(1, 1, 1, 1).rotateX(-Math.PI / 2);
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 - p.getX(i), p.getZ(i) + 0.5);
    return g;
  })(),
};

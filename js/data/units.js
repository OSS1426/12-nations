import { NUCLEAR, HBOMB, ATOMIC, RELOAD } from './buildings.js';

// Unit catalogue. Numbers are the Equal Mode baseline; Real Mode scales them
// per nation (see nations.js -> unitModifiers). Every shot, launch and unit
// has a cost so that war always drains the economy.
//
// targets: letters a weapon can hit
//   g = ground units and buildings, s = ships, a = aircraft,
//   m = cruise missiles, rockets and bombs in flight, b = ballistic missiles

export const UNITS = {
  // ---------------------------------------------------------------- ground
  builder: {
    name: 'Builder', domain: 'ground', cat: 'Ground',
    role: 'Builds every structure. Identical for all nations.',
    hp: 260, armor: 0.1, speed: 7, vision: 30,
    cost: { treasury: 300, minerals: 40 }, build: 10, from: ['capitol', 'army_base'],
    upkeep: { treasury: 0.2 }, builder: true, fixed: true,
  },
  soldiers: {
    name: 'Soldiers', domain: 'ground', cat: 'Ground',
    role: 'Cheap infantry squad. Holds ground, eats food.',
    hp: 170, armor: 0, speed: 5, vision: 28,
    weapon: { kind: 'gun', range: 20, dmg: 10, rof: 1.2, targets: 'g', shotCost: { treasury: 1 } },
    cost: { treasury: 150, food: 30 }, build: 7, from: ['army_base'],
    upkeep: { treasury: 0.25, food: 0.08 }, infantry: true,
  },
  tank: {
    name: 'Tank', domain: 'ground', cat: 'Ground',
    role: 'Main battle tank. Heavy armour and gun.',
    hp: 720, armor: 0.45, speed: 8, vision: 32,
    weapon: { kind: 'shell', range: 28, dmg: 60, rof: 0.4, targets: 'gs', shotCost: { treasury: 4, minerals: 1 } },
    cost: { treasury: 650, minerals: 140, oil: 40 }, build: 15, from: ['factory'],
    upkeep: { treasury: 0.5, oil: 0.04 }, oilUse: 0.12,
  },
  aa_gun: {
    name: 'Anti-aircraft', domain: 'ground', cat: 'Ground',
    role: 'Mobile air defence. Shreds aircraft and drones.',
    hp: 400, armor: 0.25, speed: 7.5, vision: 36,
    weapon: { kind: 'flak', range: 38, dmg: 20, rof: 2.5, targets: 'am', shotCost: { treasury: 2 } },
    cost: { treasury: 520, minerals: 90, oil: 25 }, build: 13, from: ['factory'],
    upkeep: { treasury: 0.4, oil: 0.03 }, oilUse: 0.08,
  },
  sam_launcher: {
    name: 'Missile anti-aircraft', domain: 'ground', cat: 'Ground',
    role: 'Air defence missiles on wheels, with their own radar. Hits aircraft and cruise missiles from far away, one heavy missile at a time.',
    hp: 380, armor: 0.2, speed: 7, vision: 34, radar: 85,
    weapon: { kind: 'sam', range: 74, minRange: 12, dmg: 130, rof: 0.32, targets: 'am', shotCost: { treasury: 35, minerals: 5 } },
    cost: { treasury: 1050, minerals: 190, oil: 40 }, build: 19, from: ['factory'],
    upkeep: { treasury: 0.6, oil: 0.03 }, oilUse: 0.1,
  },
  apc: {
    name: 'Armored carrier', domain: 'ground', cat: 'Ground',
    role: 'Fast armoured transport. Deploys a soldier squad on the spot.',
    hp: 540, armor: 0.35, speed: 11, vision: 32,
    weapon: { kind: 'gun', range: 22, dmg: 12, rof: 1.5, targets: 'g', shotCost: { treasury: 1 } },
    cost: { treasury: 430, minerals: 80, oil: 30 }, build: 11, from: ['factory', 'army_base'],
    upkeep: { treasury: 0.35, oil: 0.03 }, oilUse: 0.1,
    ability: { id: 'deploy', name: 'Deploy squad', spawns: 'soldiers', count: 1, cost: { treasury: 120, food: 20 }, cooldown: 30 },
  },
  rocket_artillery: {
    name: 'Rocket launcher', domain: 'ground', cat: 'Ground',
    role: 'Long-range rocket salvos against ground targets.',
    hp: 340, armor: 0.15, speed: 7, vision: 30,
    weapon: { kind: 'rocket', range: 75, minRange: 14, dmg: 42, splash: 9, rof: 0.18, salvo: 4, targets: 'g', shotCost: { treasury: 30, minerals: 6 } },
    cost: { treasury: 820, minerals: 150, oil: 40 }, build: 17, from: ['factory'],
    upkeep: { treasury: 0.5, oil: 0.03 }, oilUse: 0.1,
  },
  repair_medic: {
    name: 'Repair & medic', domain: 'ground', cat: 'Ground',
    role: 'Repairs vehicles and treats soldiers around it, and drives to damaged units by itself.',
    hp: 320, armor: 0.2, speed: 9, vision: 28,
    heal: { rate: 14, radius: 32, domains: 'ground' },
    cost: { treasury: 460, minerals: 60, oil: 15 }, build: 11, from: ['factory'],
    upkeep: { treasury: 0.4, oil: 0.02 }, oilUse: 0.06,
  },
  missile_launcher: {
    name: 'Ballistic missile launcher', domain: 'ground', cat: 'Strategic',
    role: 'Mobile launcher. Fires ballistic missiles at any point in range.',
    hp: 460, armor: 0.2, speed: 6, vision: 30,
    cost: { treasury: 1800, minerals: 260, oil: 60 }, build: 24, from: ['factory'],
    upkeep: { treasury: 0.8, oil: 0.03 }, oilUse: 0.1,
    ability: { id: 'ballistic', name: 'Launch ballistic missile', range: 420, dmg: 650, splash: 18, cost: { treasury: 1500, minerals: 240, oil: 80 }, cooldown: RELOAD.ballistic, targeted: true },
  },

  // ----------------------------------------------------------------- naval
  carrier: {
    name: 'Aircraft carrier', domain: 'sea', cat: 'Naval',
    role: 'Floating airbase: Tomahawk salvos, SAMs and ABMs that engage 4 targets at once, and radar-guided CIWS guns. Holds up to 10 aircraft and 10 ground units.',
    hp: 6200, armor: 0.55, speed: 5, vision: 66, radar: 110, size: 2.2,
    weapons: [
      { kind: 'missile', range: 100, dmg: 120, rof: 0.35, salvo: 2, targets: 'gsa', shotCost: { treasury: 40, oil: 4 } },
      { kind: 'sam', range: 85, dmg: 140, rof: 0.5, targets: 'am', shotCost: { treasury: 40, minerals: 5 }, multi: 4 },
      { kind: 'abm', range: 100, dmg: 9999, rof: 0.3, targets: 'b', shotCost: { treasury: 300, minerals: 40 }, multi: 4 },
      { kind: 'flak', range: 34, dmg: 18, rof: 6, targets: 'amb', shotCost: { treasury: 1 }, ciws: true },
    ],
    abilities: [
      { id: 'tomahawk', name: 'Tomahawk salvo', range: 320, dmg: 260, splash: 9, cost: { treasury: 450, minerals: 60, oil: 20 }, cooldown: 40, targeted: true, salvo: 4, interval: 0.15, desc: 'Up to 4 cruise missiles at once, at one target or several' },
    ],
    cost: { treasury: 6200, minerals: 1200, oil: 500 }, build: 55, from: ['shipyard'],
    upkeep: { treasury: 3, oil: 0.3 }, oilUse: 0.5, airbase: true, launches: ['fighter', 'helicopter'],
    cargo: 10, airCap: 10,
  },
  destroyer: {
    name: 'Destroyer', domain: 'sea', cat: 'Naval',
    role: 'Multi-role warship with air and missile defence.',
    hp: 1700, armor: 0.4, speed: 9, vision: 52, radar: 80, size: 1.3,
    weapons: [
      { kind: 'missile', range: 58, dmg: 48, rof: 0.6, targets: 'gsam', shotCost: { treasury: 12, minerals: 2 } },
      { kind: 'flak', range: 28, dmg: 12, rof: 3, targets: 'amb', shotCost: { treasury: 1 }, ciws: true },
    ],
    cost: { treasury: 2400, minerals: 420, oil: 160 }, build: 30, from: ['shipyard'],
    upkeep: { treasury: 1.2, oil: 0.12 }, oilUse: 0.25,
  },
  submarine: {
    name: 'Submarine', domain: 'sea', cat: 'Naval',
    role: 'Fires torpedoes at ships automatically. Dives for stealth, launches heavy torpedoes and cruise missiles, and can be refitted to fire ballistic missiles from under water.',
    hp: 950, armor: 0.3, speed: 7, vision: 38, stealth: 0.35,
    weapon: { kind: 'torpedo', range: 69, dmg: 170, rof: 0.15, targets: 's', shotCost: { treasury: 60, minerals: 8 } },
    cost: { treasury: 2600, minerals: 380, oil: 120 }, build: 32, from: ['shipyard'],
    upkeep: { treasury: 1.2, oil: 0.08 }, oilUse: 0.2,
    abilities: [
      { id: 'dive', name: 'Dive', offName: 'Surface', toggle: true, cost: {}, cooldown: 3, desc: 'Submerged: almost invisible, 30% slower, no missile launches' },
      { id: 'torpedo', name: 'Heavy torpedo', range: 120, dmg: 420, splash: 6, cost: { treasury: 180, minerals: 25 }, cooldown: 14, targeted: true, sea: true },
      { id: 'cruise', name: 'Fire cruise missile', range: 255, dmg: 240, splash: 8, cost: { treasury: 450, minerals: 60, oil: 20 }, cooldown: 24, targeted: true, surfaced: true },
      { id: 'slbm_refit', name: 'Refit: ballistic missiles', upgrade: true, grants: 'slbm', cost: { treasury: 2400, minerals: 380, oil: 80 }, cooldown: 0, desc: 'One-time refit that adds an underwater ballistic missile launch' },
      { id: 'slbm', name: 'Launch ballistic missile', range: 520, dmg: 620, splash: 17, cost: { treasury: 1500, minerals: 240, oil: 80 }, cooldown: RELOAD.ballistic, targeted: true, locked: true },
    ],
  },
  ssbn: {
    name: 'Nuclear submarine', domain: 'sea', cat: 'Strategic',
    role: 'Big, quiet submarine. Its torpedoes hit twice as hard as the small submarine\'s; it also fires 2 Tomahawks, up to 6 ballistic missiles at once from under water, and one nuclear missile every 30 minutes. One per nation.',
    hp: 2600, armor: 0.4, speed: 6.5, vision: 42, stealth: 0.2, size: 1.7, unique: true,
    weapon: { kind: 'torpedo', range: 75, dmg: 340, rof: 0.15, targets: 's', shotCost: { treasury: 100, minerals: 14 } },
    cost: { treasury: 14000, minerals: 1800, oil: 400 }, build: 70, from: ['shipyard'],
    upkeep: { treasury: 3, oil: 0.1 }, oilUse: 0.15, nuclear: { ...NUCLEAR, name: 'Nuclear missile', range: 2100, underwater: true },
    abilities: [
      { id: 'dive', name: 'Dive', offName: 'Surface', toggle: true, cost: {}, cooldown: 3, desc: 'Submerged: almost undetectable' },
      { id: 'torpedo', name: 'Heavy torpedo', range: 130, dmg: 840, splash: 7, cost: { treasury: 320, minerals: 45 }, cooldown: 14, targeted: true, sea: true, desc: 'Twice the power of the small submarine\'s heavy torpedo' },
      { id: 'tomahawk', name: 'Tomahawk pair', range: 320, dmg: 260, splash: 9, cost: { treasury: 450, minerals: 60, oil: 20 }, cooldown: 40, targeted: true, salvo: 2, interval: 0.4, underwater: true, desc: 'Up to 2 cruise missiles at once, also from under water' },
      { id: 'bm_salvo', name: 'Ballistic salvo', range: 1100, dmg: 620, splash: 17, cost: { treasury: 1500, minerals: 240, oil: 80 }, cooldown: RELOAD.ballistic, targeted: true, salvo: 6, interval: 0.35, desc: 'Up to 6 ballistic missiles at once, at one target or several' },
    ],
  },
  supply_ship: {
    name: 'Supply & repair ship', domain: 'sea', cat: 'Naval',
    role: 'Repairs and resupplies ships around it, sails to damaged ones by itself, and builds gas rigs on gas fields you have found.',
    hp: 1250, armor: 0.25, speed: 8, vision: 38, size: 1.3,
    heal: { rate: 26, radius: 72, domains: 'sea' },
    cost: { treasury: 1500, minerals: 220, oil: 120 }, build: 24, from: ['shipyard'],
    upkeep: { treasury: 0.8, oil: 0.08 }, oilUse: 0.2, seaBuilder: true,
  },
  corvette: {
    name: 'Corvette', domain: 'sea', cat: 'Naval',
    role: 'Fast, cheap coastal patrol ship. Lays sea mines along a course you set (start, end and 5 pivot points), and replaces every mine that goes off.',
    hp: 720, armor: 0.25, speed: 13, vision: 46,
    weapon: { kind: 'gun', range: 40, dmg: 22, rof: 1, targets: 'gsam', shotCost: { treasury: 3 } },
    cost: { treasury: 900, minerals: 150, oil: 60 }, build: 16, from: ['shipyard'],
    upkeep: { treasury: 0.5, oil: 0.05 }, oilUse: 0.15,
    abilities: [
      { id: 'mines', name: 'Lay sea mines', cost: { treasury: 200 }, cooldown: 2, course: true, desc: 'Set a course on the sea (start, end, 5 pivots to drag), then Apply: a mine every half ship-width, $200 each. Your mines show as faint red flashes; the enemy cannot see them' },
    ],
  },
  minesweeper: {
    name: 'Minesweeper (MSS)', domain: 'sea', cat: 'Naval',
    role: 'Finds enemy sea mines around it and clears them, $400 a mine.',
    hp: 820, armor: 0.3, speed: 10, vision: 44, size: 1.1, sweeper: true,
    weapon: { kind: 'gun', range: 30, dmg: 10, rof: 1.2, targets: 'sa', shotCost: { treasury: 1 } },
    cost: { treasury: 1100, minerals: 170, oil: 60 }, build: 16, from: ['shipyard'],
    upkeep: { treasury: 0.5, oil: 0.05 }, oilUse: 0.12,
  },
  drone_boat: {
    name: 'Drone boat', domain: 'sea', cat: 'Naval',
    role: 'Unmanned fast boat. Scouts, fires small missiles, and when badly hit rams the nearest enemy ship.',
    hp: 160, armor: 0, speed: 22, vision: 62, stealth: 0.7, scout: true, size: 0.6,
    weapon: { kind: 'missile', range: 36, dmg: 34, rof: 0.35, targets: 'gs', shotCost: { treasury: 8, minerals: 1 } },
    kamikaze: { dmg: 320, splash: 9, below: 0.35 },
    cost: { treasury: 360, minerals: 30, oil: 10 }, build: 9, from: ['shipyard'],
    upkeep: { treasury: 0.2 }, oilUse: 0.05,
  },
  gas_ship: {
    name: 'Gas carrier', domain: 'sea', cat: 'Naval',
    role: 'Cargo ship that shuttles gas from your rigs to the nearest shipyard: $5,000 a load. Up to 3 per nation.',
    hp: 1000, armor: 0.2, speed: 9, vision: 36, size: 1.2, max: 3, hauler: true,
    cost: { treasury: 1400, minerals: 180, oil: 60 }, build: 20, from: ['shipyard'],
    upkeep: { treasury: 0.4, oil: 0.05 }, oilUse: 0.15,
  },
  landing_ship: {
    name: 'Landing ship', domain: 'sea', cat: 'Naval',
    role: 'Carries up to 5 ground units across the sea and lands them on another shore.',
    hp: 1100, armor: 0.3, speed: 10, vision: 40, size: 1.2,
    weapon: { kind: 'gun', range: 30, dmg: 10, rof: 1.5, targets: 'ga', shotCost: { treasury: 1 } },
    cost: { treasury: 1100, minerals: 180, oil: 70 }, build: 18, from: ['shipyard'],
    upkeep: { treasury: 0.5, oil: 0.05 }, oilUse: 0.15, cargo: 5,
  },

  // ------------------------------------------------------------------- air
  fighter: {
    name: 'Fighter jet', domain: 'air', cat: 'Air',
    role: 'Air superiority. Intercepts scouts, bombers and missiles.',
    hp: 330, armor: 0.15, speed: 38, vision: 56, fuel: 75, flares: 2,
    weapon: { kind: 'missile', range: 44, dmg: 50, rof: 0.5, targets: 'agsm', shotCost: { treasury: 15, minerals: 2 } },
    cost: { treasury: 1400, minerals: 160, oil: 60 }, build: 18, from: ['airbase', 'carrier'],
    upkeep: { treasury: 0.8 }, oilUse: 0.25,
  },
  helicopter: {
    name: 'Attack helicopter', domain: 'air', cat: 'Air',
    role: 'Hovers low over the battle with a chain gun and anti-tank missiles.',
    hp: 560, armor: 0.2, speed: 19, vision: 44, fuel: 110, flares: 2, hover: true,
    weapons: [
      { kind: 'gun', range: 28, dmg: 13, rof: 3, targets: 'g', shotCost: { treasury: 1 } },
      { kind: 'missile', range: 46, dmg: 75, rof: 0.25, salvo: 2, targets: 'gs', shotCost: { treasury: 20, minerals: 3 } },
    ],
    cost: { treasury: 1300, minerals: 150, oil: 50 }, build: 16, from: ['airbase', 'carrier'],
    upkeep: { treasury: 0.7 }, oilUse: 0.2,
  },
  tanker: {
    name: 'Refueling tanker', domain: 'air', cat: 'Air',
    role: 'Refuels aircraft in the air so they stay on station.',
    hp: 620, armor: 0.1, speed: 26, vision: 46, fuel: 170, flares: 2,
    refuel: { radius: 32, rate: 4 },
    cost: { treasury: 1600, minerals: 140, oil: 80 }, build: 20, from: ['airbase'],
    upkeep: { treasury: 0.8 }, oilUse: 0.3,
  },
  aewc: {
    name: 'AEW&C', domain: 'air', cat: 'Air',
    role: 'Flying radar. Spots aircraft and missiles from far away.',
    hp: 560, armor: 0.1, speed: 24, vision: 50, radar: 140, fuel: 150, flares: 2,
    cost: { treasury: 2200, minerals: 200, oil: 80 }, build: 24, from: ['airbase'],
    upkeep: { treasury: 1 }, oilUse: 0.3,
  },
  airlifter: {
    name: 'Airlifter', domain: 'air', cat: 'Air',
    role: 'Flies to a drop zone, drops paratrooper squads and heads straight back to base.',
    hp: 720, armor: 0.15, speed: 26, vision: 44, fuel: 140, flares: 2,
    cost: { treasury: 1500, minerals: 160, oil: 70 }, build: 20, from: ['airbase'],
    upkeep: { treasury: 0.8 }, oilUse: 0.3,
    ability: { id: 'airdrop', name: 'Airdrop squads', spawns: 'soldiers', count: 3, range: 420, cost: { treasury: 380, food: 60 }, cooldown: 25, targeted: true, land: true },
  },
  drone: {
    name: 'Armed drone', domain: 'air', cat: 'Air',
    role: 'Scouts and maps targets, fires small missiles, and when badly hit dives into the nearest enemy.',
    hp: 160, armor: 0, speed: 22, vision: 62, fuel: 200, stealth: 0.7, scout: true,
    weapon: { kind: 'missile', range: 36, dmg: 34, rof: 0.35, targets: 'gs', shotCost: { treasury: 8, minerals: 1 } },
    kamikaze: { dmg: 320, splash: 9, below: 0.35 },
    cost: { treasury: 360, minerals: 30, oil: 10 }, build: 9, from: ['airbase', 'army_base'],
    upkeep: { treasury: 0.2 }, oilUse: 0.05,
  },
  stealth_bomber: {
    name: 'Stealth bomber', domain: 'air', cat: 'Air',
    role: 'Nearly invisible to radar. Drops a stick of 5 heavy bombs in a row. Nuclear nations can arm it with an atomic bomb or a hydrogen bomb, dropped from high up.',
    hp: 900, armor: 0.2, speed: 30, vision: 42, fuel: 130, stealth: 0.3, flares: 2,
    weapon: { kind: 'bomb', range: 14, dmg: 300, splash: 12, rof: 0.1, stick: 5, targets: 'gs', shotCost: { treasury: 260, minerals: 40 } },
    cost: { treasury: 5000, minerals: 600, oil: 200 }, build: 40, from: ['airbase'],
    upkeep: { treasury: 2 }, oilUse: 0.5, bombs: [ATOMIC, HBOMB],
  },
};

export const UNIT_IDS = Object.keys(UNITS);

// Projectile behaviour per weapon kind.
export const PROJECTILES = {
  gun: { speed: 0, hitscan: true },
  flak: { speed: 0, hitscan: true },
  shell: { speed: 90, arc: 0.12 },
  rocket: { speed: 55, arc: 0.3, interceptable: 'm', camera: true },
  missile: { speed: 75, homing: true, camera: true, interceptable: 'm' },
  torpedo: { speed: 22, underwater: true, homing: true, camera: true },
  bomb: { speed: 30, drop: true, camera: true },
  cruise: { speed: 45, cruise: true, camera: true, interceptable: 'm' },
  ballistic: { speed: 70, arc: 0.45, camera: true, interceptable: 'b' },
  sam: { speed: 110, homing: true, camera: true, interceptor: true },
  abm: { speed: 140, homing: true, camera: true, interceptor: true },
  mirv: { speed: 70, arc: 0.45, camera: true, interceptable: 'b' },
  warhead: { speed: 80, arc: 0.05, camera: false, interceptable: 'b' },
  // hypersonic: very fast, weaves as it flies, and nothing can intercept it
  hpm: { speed: 150, hpm: true, arc: 0.1, camera: true },
};

// Weapons and abilities as arrays, whichever way a unit or building lists them.
export function weaponsOf(def) { return def.weapons || (def.weapon ? [def.weapon] : []); }
export function abilitiesOf(def) { return def.abilities || (def.ability ? [def.ability] : []); }

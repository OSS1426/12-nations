// Building catalogue. power > 0 supplies electricity, power < 0 consumes it.
// produce: resources added per second at full power.
// index: bonus to a national index while the building stands.

// Reload time in seconds, for every unit and building that carries the weapon.
export const RELOAD = { ballistic: 180, hypersonic: 300, mirv: 600 };

// A nuclear missile only falls to three ABMs launched together: the first two
// tear its shield open, the third one destroys it.
export const NUKE_SHIELD = { abms: 3, window: 3, reach: 1.5 };

// Nuclear strikes need enriched uranium, and each launcher can fire one every 30 minutes.
export const NUCLEAR_COOLDOWN = 1800;
export const NUCLEAR = { id: 'nuclear', name: 'Nuclear strike', range: 2100, dmg: 4025, splash: 39, cost: { treasury: 15000, minerals: 1200, oil: 300, enriched: 100 }, cooldown: NUCLEAR_COOLDOWN, targeted: true, stabilityHit: 25, nuke: true };

// Hydrogen bomb: dropped by a stealth bomber flying over the target. Twice the
// price of a nuclear missile and twice its power, with several shockwaves.
export const HBOMB = { id: 'hbomb', name: 'Hydrogen bomb', range: 2100, dmg: 8050, splash: 78, cost: { treasury: 22000, minerals: 2400, oil: 600, enriched: 200 }, cooldown: NUCLEAR_COOLDOWN, targeted: true, stabilityHit: 40, nuke: true, hbomb: true, desc: 'The bomber flies over the target and drops it: twice the blast of a nuclear missile, with several shockwaves' };

// Atomic bomb: the stealth bomber's other heavy bomb, halfway between the
// nuclear missile and the hydrogen bomb in price and power.
export const ATOMIC = { id: 'abomb', name: 'Atomic bomb', range: 2100, dmg: 5980, splash: 57, cost: { treasury: 18500, minerals: 1800, oil: 450, enriched: 150 }, cooldown: NUCLEAR_COOLDOWN, targeted: true, stabilityHit: 32, nuke: true, desc: 'The bomber flies over the target and drops it: stronger than a nuclear missile, weaker than the hydrogen bomb' };

// Limits per nation. Every unit (soldiers, vehicles, ships and aircraft) counts
// toward the population: each takes one place, and the capitol (60), houses
// (10) and residential complexes (40) provide them.
export const MAX_BUILDINGS = 70;
export const MAX_POPULATION = 200;
export const MAX_CAPITOLS = 3;
export const CAPITOL_SPACING = 90; // capitols can't stand closer than this to each other

// Sea mines laid by corvettes and cleared by minesweepers.
// Spacing: half a cargo ship's width, so no ship slips between two mines.
export const MINES = { cost: { treasury: 200 }, spacing: 7.5, dmg: 520, splash: 9, trigger: 6.5, max: 120, sweepCost: { treasury: 400 }, sweepTime: 2.5, sweepRange: 36 };

// Camouflage towers: 3 to 8 towers hide what stands inside the shape they
// make (up to 10 buildings, plus units) from enemy eyes and radar. Towers stand
// within `span` of each other, so a field covers about a 50 x 50 block: 10
// mid-sized buildings. The field needs electricity; one tower's backup
// generator keeps it up for 45 s in a blackout (or after a hack).
export const CAMO = { min: 3, max: 8, span: 60, buildings: 10, close: 10, genTime: 45, minPower: 0.5, margin: 4 };

// Natural gas: 2 hidden fields at sea per 2 players. Found by aircraft or
// ships (bubbles on the water), drilled by a rig the supply ship builds, and
// sold by gas carriers: every load they bring to a shipyard pays $5,000.
export const GAS = { fieldsPerPlayer: 2, payout: 5000, maxShips: 3, loadTime: 10, rigRate: 1 / 40, rigCap: 2, findRange: 0.85 };

export const BUILDINGS = {
  capitol: {
    name: 'Capitol', cat: 'Strategic', radius: 7, hp: 3800, armor: 0.4, vision: 55,
    role: 'Seat of government. Collects taxes and has an airstrip for refuelling. Up to 3, well apart: lose the last one and your nation can surrender or fight on to the last unit.',
    cost: { treasury: 9000, minerals: 1500, oil: 200 }, build: 60, power: -10, airbase: true, housing: 60, limit: 3,
    produces: ['builder'],
  },
  gas_rig: {
    name: 'Gas rig', cat: 'Economy', radius: 5, hp: 1500, armor: 0.3, vision: 34, sea: true,
    role: 'Drills a natural gas field at sea. Built by a supply ship on a field you have found. Gas carriers take the gas to a shipyard: $5,000 a load.',
    cost: { treasury: 2600, minerals: 420, oil: 80 }, build: 30, power: 0, buildable: false,
  },
  power_plant: {
    name: 'Power plant', cat: 'Economy', radius: 6, hp: 1300, armor: 0.3, vision: 30,
    role: 'Generates electricity. Burns oil.',
    cost: { treasury: 900, minerals: 200 }, build: 22, power: 70,
    upkeep: { oil: 0.45 },
  },
  farm_water: {
    name: 'Farms & waterworks', cat: 'Economy', radius: 6, hp: 900, armor: 0.1, vision: 26,
    role: 'Produces drinking water and food for the population and troops.',
    cost: { treasury: 600, minerals: 80 }, build: 16, power: -8,
    produce: { food: 3.2, water: 3.6 },
  },
  oil_derrick: {
    name: 'Oil field', cat: 'Economy', radius: 5, hp: 800, armor: 0.2, vision: 26,
    role: 'Pumps oil. Output depends on your national reserves.',
    cost: { treasury: 700, minerals: 120 }, build: 16, power: -5,
    produce: { oil: 2.6 },
  },
  mine: {
    name: 'Mine', cat: 'Economy', radius: 5, hp: 900, armor: 0.2, vision: 26,
    role: 'Extracts minerals. Output depends on your national reserves.',
    cost: { treasury: 650, minerals: 40 }, build: 16, power: -7,
    produce: { minerals: 2.6 },
  },
  uranium_mine: {
    name: 'Uranium mine', cat: 'Strategic', radius: 5, hp: 1000, armor: 0.25, vision: 26,
    role: 'Digs uranium ore for the enrichment plant.',
    cost: { treasury: 2500, minerals: 400 }, build: 30, power: -10,
    produce: { uranium: 0.5 },
  },
  enrichment: {
    name: 'Enrichment plant', cat: 'Strategic', radius: 6, hp: 1800, armor: 0.4, vision: 26,
    role: 'Spins uranium ore into weapons-grade uranium for nuclear missiles. Uses a lot of power.',
    cost: { treasury: 6000, minerals: 900, oil: 200 }, build: 45, power: -30,
    convert: { from: { uranium: 0.5 }, to: { enriched: 0.1 } },
  },
  house: {
    name: 'House', cat: 'Society', radius: 3, hp: 450, armor: 0.1, vision: 18,
    role: 'Homes for 10: more room for units, more taxes, more mouths to feed.',
    cost: { treasury: 350, minerals: 50 }, build: 10, power: -1, housing: 10, homes: true,
  },
  complex: {
    name: 'Residential complex', cat: 'Society', radius: 6, hp: 2400, armor: 0.3, vision: 24,
    role: 'Apartment towers: homes for 40.',
    cost: { treasury: 4200, minerals: 800, oil: 60 }, build: 36, power: -6, housing: 40, homes: true,
  },
  army_base: {
    name: 'Army base', cat: 'Military', radius: 6, hp: 1500, armor: 0.3, vision: 34,
    role: 'Trains soldiers, builders, carriers and drones.',
    cost: { treasury: 800, minerals: 150 }, build: 20, power: -6,
    produces: ['soldiers', 'builder', 'apc', 'drone'],
  },
  factory: {
    name: 'War factory', cat: 'Military', radius: 7, hp: 1800, armor: 0.35, vision: 30,
    role: 'Builds armour, artillery, air defence and missile launchers.',
    cost: { treasury: 1400, minerals: 320 }, build: 28, power: -14,
    produces: ['tank', 'aa_gun', 'sam_launcher', 'apc', 'rocket_artillery', 'repair_medic', 'missile_launcher'],
  },
  shipyard: {
    name: 'Shipyard', cat: 'Military', radius: 7, hp: 1800, armor: 0.3, vision: 36, coastal: true,
    role: 'Builds the navy. Must touch the sea.',
    cost: { treasury: 1600, minerals: 360 }, build: 30, power: -12,
    produces: ['corvette', 'destroyer', 'submarine', 'drone_boat', 'minesweeper', 'landing_ship', 'supply_ship', 'gas_ship', 'carrier', 'ssbn'],
  },
  airbase: {
    name: 'Airbase', cat: 'Military', radius: 8, hp: 1800, armor: 0.3, vision: 36,
    role: 'Builds, rearms and refuels aircraft and attack helicopters.',
    cost: { treasury: 1600, minerals: 300 }, build: 30, power: -12, airbase: true,
    produces: ['fighter', 'helicopter', 'drone', 'tanker', 'aewc', 'airlifter', 'stealth_bomber'],
  },
  radar: {
    name: 'Radar station', cat: 'Defence', radius: 4, hp: 700, armor: 0.2, vision: 30, radar: 150,
    role: 'Detects aircraft, ships and missiles far beyond eyesight. Feeds SAM and ABM sites.',
    cost: { treasury: 700, minerals: 120 }, build: 16, power: -9,
  },
  sam_site: {
    name: 'SAM battery', cat: 'Defence', radius: 4, hp: 800, armor: 0.3, vision: 30,
    role: 'Surface-to-air missiles. Downs aircraft and cruise missiles it can detect.',
    cost: { treasury: 950, minerals: 180 }, build: 18, power: -7,
    weapon: { kind: 'sam', range: 80, dmg: 140, rof: 0.5, targets: 'am', shotCost: { treasury: 40, minerals: 5 } },
  },
  abm_site: {
    name: 'ABM battery', cat: 'Defence', radius: 5, hp: 900, armor: 0.3, vision: 30,
    role: 'Anti-ballistic missiles. Needs radar to see incoming warheads.',
    cost: { treasury: 1800, minerals: 340 }, build: 26, power: -11,
    weapon: { kind: 'abm', range: 130, dmg: 9999, rof: 0.35, targets: 'b', shotCost: { treasury: 300, minerals: 40 } },
  },
  camo_tower: {
    name: 'Camouflage tower', cat: 'Defence', radius: 2.5, hp: 650, armor: 0.25, vision: 22, camo: true, limit: CAMO.max,
    role: 'Build 3 to 8, within 60 of each other: everything of yours inside the shape they make (up to 10 buildings) disappears from enemy eyes and radar. Needs power; a backup generator keeps it up for 45 s.',
    cost: { treasury: 5000 }, build: 22, power: -6,
    abilities: [
      { id: 'generator', name: 'Backup generator', cost: { oil: 30 }, cooldown: 150, desc: 'Keeps the camouflage up for 45 s without electricity. Starts by itself in a blackout when it is ready' },
    ],
  },
  missile_base: {
    name: 'Secret missile base', cat: 'Strategic', radius: 5, hp: 1600, armor: 0.5, vision: 24, hidden: true,
    role: 'Hidden silo. Enemies only find it with scouts flying right over it.',
    cost: { treasury: 3200, minerals: 600, oil: 100 }, build: 40, power: -9,
    abilities: [
      { id: 'ballistic', name: 'Conventional strike', range: 2100, dmg: 800, splash: 20, cost: { treasury: 1800, minerals: 280, oil: 90 }, cooldown: RELOAD.ballistic, targeted: true },
      { id: 'mirv', name: 'MIRV strike', range: 2100, dmg: 520, splash: 15, warheads: 6, spread: 26, cost: { treasury: 3400, minerals: 520, oil: 140 }, cooldown: RELOAD.mirv, targeted: true, desc: 'Our heaviest conventional missile: 6 warheads split before impact' },
      { id: 'hpm', name: 'HPM hypersonic', range: 2100, dmg: 563, splash: 11, cost: { treasury: 3000 }, cooldown: RELOAD.hypersonic, targeted: true, salvo: 4, interval: 3, desc: 'Very fast and manoeuvring: cannot be intercepted. Up to 4 in a row, 3 s apart' },
    ],
    nuclear: NUCLEAR,
  },
  hospital: {
    name: 'Hospital', cat: 'Society', radius: 5, hp: 800, armor: 0.1, vision: 24,
    role: 'Raises health: faster population growth and troop recovery. Research medicine and repair upgrades here.',
    cost: { treasury: 1000, minerals: 120 }, build: 18, power: -7,
    upkeep: { treasury: 1.6 }, index: { health: 14 }, research: ['medicine', 'repair'],
  },
  university: {
    name: 'University', cat: 'Society', radius: 5, hp: 800, armor: 0.1, vision: 24,
    role: 'Raises education: better accuracy and faster building. Research weapon upgrades here.',
    cost: { treasury: 1100, minerals: 120 }, build: 20, power: -7,
    upkeep: { treasury: 1.6 }, index: { education: 14 }, research: ['munitions', 'guidance', 'armor'],
    abilities: [
      { id: 'hack', name: 'Hack', cost: { treasury: 2000 }, cooldown: 900, desc: 'Answer a question about a rival correctly to cut their power plants and blind their air defence for 1 minute. Once every 15 minutes, however many universities you have' },
    ],
  },
  stadium: {
    name: 'Stadium', cat: 'Society', radius: 6, hp: 900, armor: 0.1, vision: 24,
    role: 'Entertainment keeps morale and stability up, and with them taxes.',
    cost: { treasury: 900, minerals: 140 }, build: 18, power: -6,
    upkeep: { treasury: 1.2 }, index: { entertainment: 16 },
  },
  transit_hub: {
    name: 'Transit hub', cat: 'Society', radius: 6, hp: 900, armor: 0.2, vision: 26,
    role: 'Rail and roads: faster units, cheaper upkeep, better infrastructure.',
    cost: { treasury: 1200, minerals: 220 }, build: 20, power: -9,
    upkeep: { treasury: 1.4 }, index: { logistics: 14, infrastructure: 8 },
  },
};

// Research at universities (weapons) and hospitals (medicine and repair).
// Each level costs more and takes longer; effects apply to the whole nation.
export const RESEARCH = {
  munitions: { name: 'Advanced munitions', at: 'university', max: 3, effect: '+15% weapon damage per level' },
  guidance: { name: 'Precision guidance', at: 'university', max: 3, effect: '+10% weapon range and +5% accuracy per level' },
  armor: { name: 'Composite armour', at: 'university', max: 3, effect: '−10% damage taken by units per level' },
  medicine: { name: 'Military medicine', at: 'hospital', max: 3, effect: 'Units heal out of combat; medics and supply ships heal +30% per level' },
  repair: { name: 'Rapid repair', at: 'hospital', max: 3, effect: 'Builders repair 40% faster and aircraft rearm faster per level' },
};
export function researchCost(id, level) {
  const k = level + 1;
  return { treasury: 1200 * k, minerals: 180 * k, ...(k > 1 ? { oil: 40 * k } : {}) };
}
export function researchTime(id, level) { return 30 + level * 15; }

export const BUILDABLE = Object.entries(BUILDINGS)
  .filter(([, b]) => b.buildable !== false)
  .map(([id]) => id);

// The five essential buildings every nation starts with, in both modes.
export const STARTING_BUILDINGS = ['capitol', 'power_plant', 'farm_water', 'oil_derrick', 'army_base'];

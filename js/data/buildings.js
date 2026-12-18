// Building catalogue. power > 0 supplies electricity, power < 0 consumes it.
// produce: resources added per second at full power.
// index: bonus to a national index while the building stands.

export const BUILDINGS = {
  capitol: {
    name: 'Capitol', cat: 'Core', radius: 7, hp: 3800, armor: 0.4, vision: 55,
    role: 'Seat of government. Collects taxes and has an airstrip for refuelling. Lose it and your nation falls.',
    cost: { treasury: 0 }, build: 1, power: -10, buildable: false, airbase: true,
    produces: ['builder'],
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
    produces: ['tank', 'aa_gun', 'apc', 'rocket_artillery', 'repair_medic', 'missile_launcher'],
  },
  shipyard: {
    name: 'Shipyard', cat: 'Military', radius: 7, hp: 1800, armor: 0.3, vision: 36, coastal: true,
    role: 'Builds the navy. Must touch the sea.',
    cost: { treasury: 1600, minerals: 360 }, build: 30, power: -12,
    produces: ['corvette', 'destroyer', 'submarine', 'supply_ship', 'carrier'],
  },
  airbase: {
    name: 'Airbase', cat: 'Military', radius: 8, hp: 1800, armor: 0.3, vision: 36,
    role: 'Builds, rearms and refuels aircraft.',
    cost: { treasury: 1600, minerals: 300 }, build: 30, power: -12, airbase: true,
    produces: ['fighter', 'drone', 'tanker', 'aewc', 'airlifter', 'stealth_bomber'],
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
  missile_base: {
    name: 'Secret missile base', cat: 'Strategic', radius: 5, hp: 1600, armor: 0.5, vision: 24, hidden: true,
    role: 'Hidden silo. Enemies only find it with scouts flying right over it.',
    cost: { treasury: 3200, minerals: 600, oil: 100 }, build: 40, power: -9,
    ability: { id: 'ballistic', name: 'Conventional strike', range: 900, dmg: 800, splash: 20, cost: { treasury: 1800, minerals: 280, oil: 90 }, cooldown: 45, targeted: true },
    nuclear: { id: 'nuclear', name: 'Nuclear strike', range: 900, dmg: 5000, splash: 55, cost: { treasury: 9000, minerals: 900, oil: 200 }, cooldown: 180, targeted: true, stabilityHit: 25 },
  },
  hospital: {
    name: 'Hospital', cat: 'Society', radius: 5, hp: 800, armor: 0.1, vision: 24,
    role: 'Raises health: faster population growth and troop recovery.',
    cost: { treasury: 1000, minerals: 120 }, build: 18, power: -7,
    upkeep: { treasury: 1.6 }, index: { health: 14 },
  },
  university: {
    name: 'University', cat: 'Society', radius: 5, hp: 800, armor: 0.1, vision: 24,
    role: 'Raises education: better accuracy and faster building.',
    cost: { treasury: 1100, minerals: 120 }, build: 20, power: -7,
    upkeep: { treasury: 1.6 }, index: { education: 14 },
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

export const BUILDABLE = Object.entries(BUILDINGS)
  .filter(([, b]) => b.buildable !== false)
  .map(([id]) => id);

// The five essential buildings every nation starts with, in both modes.
export const STARTING_BUILDINGS = ['capitol', 'power_plant', 'farm_water', 'oil_derrick', 'army_base'];

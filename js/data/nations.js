// The 12 nations. Names are fictional by design (brief: no real country
// names). Real Mode stats are 0-100 estimates of each nation's real-world
// standing; Equal Mode replaces them all with EQUAL_STATS.
//
// stats: economy, oil, minerals, population, education, health,
//        entertainment, infrastructure, logistics, naval, air, ground,
//        missile, tech, land
// terrain: continental | boreal | desert | peninsula | island | archipelago
// biome:   temperate | boreal | desert | arid | tropical | monsoon

export const NATIONS = [
  {
    id: 'aquila', name: 'Aquila Federation', color: '#2f6fe4', biome: 'temperate', terrain: 'continental', nuclear: true,
    stats: { economy: 100, oil: 82, minerals: 75, population: 60, education: 88, health: 74, entertainment: 100, infrastructure: 88, logistics: 100, naval: 100, air: 100, ground: 84, missile: 92, tech: 100, land: 85 },
    strengths: ['Carrier fleets and air supremacy', 'Richest treasury', 'Best logistics'],
    weaknesses: ['Most expensive upkeep', 'Mid-sized army on the ground'],
    startUnits: ['fighter', 'destroyer', 'tank', 'aewc'],
  },
  {
    id: 'boreal', name: 'Boreal Dominion', color: '#e9ecef', biome: 'boreal', terrain: 'boreal', nuclear: true,
    stats: { economy: 48, oil: 95, minerals: 100, population: 45, education: 74, health: 58, entertainment: 52, infrastructure: 58, logistics: 68, naval: 64, air: 76, ground: 90, missile: 100, tech: 80, land: 100 },
    strengths: ['Largest missile arsenal', 'Vast oil and minerals', 'Huge territory'],
    weaknesses: ['Smaller economy', 'Low morale and health'],
    startUnits: ['tank', 'rocket_artillery', 'aa_gun', 'submarine'],
  },
  {
    id: 'celestia', name: 'Celestial Union', color: '#e03131', biome: 'temperate', terrain: 'continental', nuclear: true,
    stats: { economy: 90, oil: 42, minerals: 90, population: 100, education: 80, health: 70, entertainment: 70, infrastructure: 95, logistics: 86, naval: 86, air: 80, ground: 90, missile: 88, tech: 86, land: 85 },
    strengths: ['Mass production makes units cheaper', 'Largest navy by hull count', 'Huge workforce'],
    weaknesses: ['Imports most of its oil', 'Big population to feed'],
    startUnits: ['destroyer', 'tank', 'rocket_artillery', 'drone'],
  },
  {
    id: 'lotus', name: 'Lotus Republic', color: '#f76707', biome: 'monsoon', terrain: 'peninsula', nuclear: true,
    stats: { economy: 55, oil: 30, minerals: 70, population: 100, education: 62, health: 50, entertainment: 76, infrastructure: 54, logistics: 60, naval: 62, air: 66, ground: 86, missile: 74, tech: 66, land: 62 },
    strengths: ['Enormous manpower', 'Cheap, fast infantry', 'Strong film and culture keep morale up'],
    weaknesses: ['Weaker infrastructure and health', 'Little oil'],
    startUnits: ['soldiers', 'tank', 'fighter', 'corvette'],
  },
  {
    id: 'morning_calm', name: 'Morning Calm Republic', color: '#15aabf', biome: 'temperate', terrain: 'peninsula', nuclear: false,
    stats: { economy: 62, oil: 4, minerals: 20, population: 30, education: 96, health: 90, entertainment: 92, infrastructure: 90, logistics: 82, naval: 58, air: 66, ground: 78, missile: 60, tech: 88, land: 20 },
    strengths: ['High-tech army', 'Top education and health', 'World-class entertainment'],
    weaknesses: ['No oil', 'Tiny territory'],
    startUnits: ['tank', 'aa_gun', 'destroyer', 'soldiers'],
  },
  {
    id: 'gallia', name: 'Gallic Concord', color: '#7950f2', biome: 'temperate', terrain: 'continental', nuclear: true,
    stats: { economy: 66, oil: 8, minerals: 34, population: 40, education: 82, health: 90, entertainment: 86, infrastructure: 86, logistics: 80, naval: 68, air: 72, ground: 62, missile: 74, tech: 84, land: 45 },
    strengths: ['Independent nuclear deterrent', 'Balanced, modern forces', 'Strong healthcare'],
    weaknesses: ['Almost no oil', 'Small ground army'],
    startUnits: ['fighter', 'submarine', 'tank', 'corvette'],
  },
  {
    id: 'sakura', name: 'Sakura Isles', color: '#e64980', biome: 'temperate', terrain: 'archipelago', nuclear: false,
    stats: { economy: 76, oil: 3, minerals: 14, population: 50, education: 92, health: 96, entertainment: 92, infrastructure: 96, logistics: 88, naval: 78, air: 66, ground: 48, missile: 46, tech: 92, land: 30 },
    strengths: ['Advanced navy and missile defence', 'Best health and infrastructure', 'High tech'],
    weaknesses: ['No oil or minerals', 'Small army'],
    startUnits: ['destroyer', 'submarine', 'aa_gun', 'drone'],
  },
  {
    id: 'albion', name: 'Albion Crown', color: '#343a40', biome: 'temperate', terrain: 'island', nuclear: true,
    stats: { economy: 66, oil: 34, minerals: 24, population: 40, education: 86, health: 80, entertainment: 92, infrastructure: 80, logistics: 76, naval: 74, air: 66, ground: 50, missile: 66, tech: 84, land: 25 },
    strengths: ['Elite submarines', 'Nuclear-armed', 'Strong intelligence'],
    weaknesses: ['Small island', 'Small army'],
    startUnits: ['submarine', 'destroyer', 'fighter', 'soldiers'],
  },
  {
    id: 'crescent', name: 'Crescent Straits', color: '#a0522d', biome: 'arid', terrain: 'peninsula', nuclear: false,
    stats: { economy: 46, oil: 10, minerals: 46, population: 52, education: 60, health: 66, entertainment: 62, infrastructure: 62, logistics: 62, naval: 56, air: 56, ground: 74, missile: 56, tech: 66, land: 45 },
    strengths: ['Drone warfare leader', 'Large standing army', 'Controls a vital strait'],
    weaknesses: ['Mid-sized economy', 'Imports oil'],
    startUnits: ['drone', 'tank', 'soldiers', 'corvette'],
  },
  {
    id: 'laurel', name: 'Laurel Peninsula', color: '#82c91e', biome: 'arid', terrain: 'peninsula', nuclear: false,
    stats: { economy: 56, oil: 10, minerals: 24, population: 36, education: 70, health: 86, entertainment: 82, infrastructure: 72, logistics: 66, naval: 62, air: 58, ground: 46, missile: 40, tech: 72, land: 30 },
    strengths: ['Capable navy and aircraft carriers', 'Long coastline', 'High morale'],
    weaknesses: ['Few natural resources', 'Small missile force'],
    startUnits: ['corvette', 'fighter', 'tank', 'soldiers'],
  },
  {
    id: 'rhine', name: 'Rhine Confederacy', color: '#fab005', biome: 'temperate', terrain: 'continental', nuclear: false,
    stats: { economy: 82, oil: 5, minerals: 30, population: 50, education: 86, health: 86, entertainment: 80, infrastructure: 92, logistics: 88, naval: 34, air: 50, ground: 58, missile: 34, tech: 86, land: 35 },
    strengths: ['Industrial powerhouse: builds fastest', 'Excellent tanks', 'Rich economy'],
    weaknesses: ['Small navy', 'No oil'],
    startUnits: ['tank', 'apc', 'aa_gun', 'soldiers'],
  },
  {
    id: 'palm_sands', name: 'Palm Sands Kingdom', color: '#2f9e44', biome: 'desert', terrain: 'desert', nuclear: false,
    stats: { economy: 50, oil: 100, minerals: 40, population: 20, education: 56, health: 60, entertainment: 50, infrastructure: 60, logistics: 56, naval: 30, air: 66, ground: 44, missile: 50, tech: 62, land: 70 },
    strengths: ['Oil wealth funds everything', 'Modern imported air force', 'Dense air defence'],
    weaknesses: ['Small population', 'Little water and food'],
    startUnits: ['fighter', 'aa_gun', 'tank', 'soldiers'],
  },
];

export const NATION_BY_ID = Object.fromEntries(NATIONS.map((n) => [n.id, n]));

export const EQUAL_STATS = {
  economy: 70, oil: 70, minerals: 70, population: 60, education: 70, health: 70, entertainment: 70,
  infrastructure: 70, logistics: 70, naval: 70, air: 70, ground: 70, missile: 70, tech: 70, land: 60,
};
export const EQUAL_START_UNITS = ['soldiers', 'tank', 'aa_gun', 'drone'];

const DOMAIN_STAT = { ground: 'ground', sea: 'naval', air: 'air' };

// Everything the simulation needs to know about one nation in one mode.
export function nationProfile(nation, mode) {
  const equal = mode === 'equal';
  const s = equal ? EQUAL_STATS : nation.stats;
  const pct = (v) => v / 100;
  const startUnits = equal ? EQUAL_START_UNITS : nation.startUnits;
  return {
    mode,
    stats: s,
    terrain: equal ? null : nation.terrain, // world.js picks a shared layout in Equal Mode
    biome: equal ? 'temperate' : nation.biome,
    nuclear: equal ? true : nation.nuclear,
    startUnits: ['builder', ...startUnits],
    population: Math.round(16 + s.population * 0.44),
    taxRate: 0.55 + pct(s.economy) * 0.8,
    output: {
      oil: 0.3 + pct(s.oil) * 1.4,
      minerals: 0.3 + pct(s.minerals) * 1.4,
      food: 0.7 + pct(s.land) * 0.5,
      water: 0.6 + pct(s.land) * 0.6,
    },
    startStocks: equal
      ? { treasury: 6800, water: 550, food: 520, oil: 560, minerals: 700 }
      : {
          treasury: Math.round(3600 + s.economy * 44),
          water: Math.round(260 + s.land * 3),
          food: Math.round(260 + s.land * 2 + s.economy),
          oil: Math.round(120 + s.oil * 7),
          minerals: Math.round(260 + s.minerals * 6),
        },
    indices: {
      infrastructure: s.infrastructure, education: s.education, health: s.health,
      entertainment: s.entertainment, logistics: s.logistics,
    },
    tech: 0.9 + pct(s.tech) * 0.2,
    // Per-domain strength: tougher, harder-hitting and cheaper units where the
    // nation is strong; the reverse where it is weak.
    domainPower(domain, isStrategic) {
      const v = isStrategic ? s.missile : s[DOMAIN_STAT[domain]] ?? 70;
      return {
        hp: 0.85 + pct(v) * 0.3,
        dmg: 0.85 + pct(v) * 0.3,
        cost: 1.15 - pct(v) * 0.3,
        tier: v >= 85 ? 3 : v >= 60 ? 2 : 1,
      };
    },
  };
}

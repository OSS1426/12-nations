// The national essentials from the brief. Stocks are stockpiles that rise and
// fall each second; indices are 0-100 levels that drift toward a target set
// by buildings, shortages and war.

export const STOCKS = [
  { id: 'treasury', name: 'Treasury', short: '$' },
  { id: 'water', name: 'Drinking water', short: 'Water' },
  { id: 'food', name: 'Food', short: 'Food' },
  { id: 'oil', name: 'Oil', short: 'Oil' },
  { id: 'minerals', name: 'Minerals', short: 'Min' },
  // Strategic stocks: shown once a nation mines or enriches uranium.
  { id: 'uranium', name: 'Uranium ore', short: 'U ore', strategic: true },
  { id: 'enriched', name: 'Enriched uranium', short: 'U-235', strategic: true },
];

export const INDICES = [
  { id: 'infrastructure', name: 'Infrastructure', effect: 'Construction and production speed' },
  { id: 'education', name: 'Education', effect: 'Weapon accuracy and build speed' },
  { id: 'health', name: 'Health', effect: 'Population growth and troop recovery' },
  { id: 'entertainment', name: 'Entertainment', effect: 'Morale, stability and tax income' },
  { id: 'logistics', name: 'Transport & logistics', effect: 'Unit speed and upkeep' },
];

// Display order for cost tags.
export const COST_ORDER = ['treasury', 'minerals', 'oil', 'food', 'water', 'uranium', 'enriched'];

export function formatCost(cost = {}) {
  return COST_ORDER.filter((k) => cost[k])
    .map((k) => {
      const v = cost[k] >= 10 ? Math.round(cost[k]) : Math.round(cost[k] * 10) / 10;
      return k === 'treasury' ? `$${v}` : `${v} ${k === 'enriched' ? 'U-235' : STOCKS.find((s) => s.id === k).short.toLowerCase()}`;
    })
    .join(' · ');
}

// World market: sell surplus or buy shortfalls, in lots, at a spread.
export const MARKET = {
  oil: { sell: 4, buy: 7 },
  minerals: { sell: 3, buy: 5.5 },
  food: { sell: 2, buy: 4 },
  water: { sell: 1.5, buy: 3 },
};
export const TRADE_LOT = 100;

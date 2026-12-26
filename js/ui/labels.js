// Short names for tiles and buttons where the full name does not fit.
export const SHORT = {
  power_plant: 'Power', farm_water: 'Farms', oil_derrick: 'Oil', mine: 'Mine', uranium_mine: 'U mine', enrichment: 'Enrich', house: 'House',
  complex: 'Complex', army_base: 'Army', factory: 'Factory', shipyard: 'Shipyard', airbase: 'Airbase', radar: 'Radar', sam_site: 'SAM',
  abm_site: 'ABM', missile_base: 'Silo', camo_tower: 'Camo', hospital: 'Hospital', university: 'Univ.', stadium: 'Stadium', transit_hub: 'Transit',
  builder: 'Builder', soldiers: 'Soldiers', tank: 'Tank', aa_gun: 'AA', sam_launcher: 'SAM truck', apc: 'APC', rocket_artillery: 'Rockets', repair_medic: 'Medic',
  missile_launcher: 'Launcher', carrier: 'Carrier', destroyer: 'Destroyer', submarine: 'Sub', ssbn: 'SSBN', supply_ship: 'Supply',
  corvette: 'Corvette', landing_ship: 'Landing', fighter: 'Fighter', helicopter: 'Heli', tanker: 'Tanker', aewc: 'AEW&C',
  airlifter: 'Airlift', drone: 'Drone', stealth_bomber: 'Bomber', capitol: 'Capitol', gas_rig: 'Gas rig', drone_boat: 'Drone boat',
  gas_ship: 'Gas ship', minesweeper: 'MSS',
};
export const AB_SHORT = {
  ballistic: 'Ballistic', slbm: 'SLBM', bm_salvo: 'Salvo', cruise: 'Cruise', tomahawk: 'Tomahawk', hpm: 'HPM', mirv: 'MIRV', torpedo: 'Torpedo',
  nuclear: 'Nuke', dive: 'Dive', slbm_refit: 'Refit', deploy: 'Deploy', airdrop: 'Airdrop', unload: 'Unload', hack: 'Hack', guns: 'Guns',
  mines: 'Mines', abomb: 'Atomic', hbomb: 'H-bomb', generator: 'Generator',
};

// 95 -> "1:35", 40 -> "40s"
export function fmtTime(sec) {
  const s = Math.max(0, Math.ceil(sec));
  return s >= 90 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s}s`;
}

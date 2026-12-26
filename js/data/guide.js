// The field guide: what every unit and building is for, how to use it, what it
// beats and what beats it. Names, prices and numbers come from the catalogues
// (units.js, buildings.js), so this file only holds advice.
//
// how:  short tips, in the order a new player needs them
// good: strong against (ids)      bad: watch out for (ids)
// with: works well with (ids)

export const GUIDE = {
  // ---------------------------------------------------------------- ground
  builder: {
    how: ['Select it, choose a building and tap your own land. More sites join its job list.', 'It repairs damaged buildings by itself and clears rubble: 70% of the price comes back.', 'Keep two or three. Without a builder you cannot recover from an attack.'],
    with: ['aa_gun', 'army_base'], bad: ['soldiers', 'drone', 'helicopter'],
  },
  soldiers: {
    how: ['Send them in groups: one squad alone falls fast.', 'Good for holding ground and for guarding buildings early in the battle.', 'They eat food, so build a second farm before you train many.'],
    good: ['builder', 'radar', 'repair_medic'], with: ['tank', 'apc'], bad: ['tank', 'rocket_artillery', 'helicopter'],
  },
  tank: {
    how: ['Put tanks in front: their armour takes the hits that would destroy anything else on land.', 'Double-tap one tank to select them all, then attack one target together.', 'Tanks cannot shoot at aircraft: bring an anti-aircraft vehicle.'],
    good: ['soldiers', 'apc', 'army_base'], with: ['aa_gun', 'repair_medic', 'rocket_artillery'], bad: ['helicopter', 'rocket_artillery', 'stealth_bomber'],
  },
  aa_gun: {
    how: ['It shoots at aircraft, drones and cruise missiles by itself.', 'Let it drive with your tanks, or park it next to your power plants.', 'It cannot hit anything on the ground: never send it alone.'],
    good: ['drone', 'helicopter', 'fighter'], with: ['tank', 'radar'], bad: ['tank', 'soldiers'],
  },
  sam_launcher: {
    how: ['It fires guided missiles at aircraft and cruise missiles up to 74 away: twice as far as the anti-aircraft gun.', 'Its own radar finds them, so it also works away from your base. Park it to move the shield where you need it.', 'It cannot hit what flies right above it: keep an anti-aircraft gun beside it.'],
    good: ['fighter', 'helicopter', 'airlifter'], with: ['aa_gun', 'tank', 'radar'], bad: ['tank', 'soldiers', 'rocket_artillery'],
  },
  apc: {
    how: ['Drive close to the target, then press Deploy: a squad of soldiers jumps out on the spot.', 'It is the fastest vehicle on land: use it to raid mines, oil fields and farms.', 'Do not duel with tanks.'],
    good: ['soldiers', 'builder', 'mine'], with: ['soldiers', 'tank'], bad: ['tank', 'helicopter'],
  },
  rocket_artillery: {
    how: ['Stay behind the tanks: the rockets fly far, but they cannot hit anything close.', 'It needs someone who sees the target. A drone over the enemy base is enough.', 'Four rockets a salvo: best against buildings and groups.'],
    good: ['army_base', 'sam_site', 'soldiers'], with: ['drone', 'tank'], bad: ['apc', 'helicopter', 'fighter'],
  },
  repair_medic: {
    how: ['Leave it just behind the front without orders: it repairs vehicles and treats soldiers in a wide circle, and drives to damaged units by itself.', 'It does not drive into enemy fire, so pull damaged tanks back a little.', 'It has no weapon, so keep it covered.'],
    with: ['tank', 'soldiers', 'aa_gun'], bad: ['soldiers', 'drone', 'rocket_artillery'],
  },
  missile_launcher: {
    how: ['Press Ballistic, then tap any point in range. You do not need to see the target.', 'Each launcher reloads for 3 minutes: several launchers firing together get past the defence.', 'It has no gun. Hide it behind your lines, far from the coast.'],
    good: ['factory', 'airbase', 'power_plant'], with: ['aa_gun', 'drone'], bad: ['fighter', 'stealth_bomber', 'abm_site'],
  },

  // ----------------------------------------------------------------- naval
  carrier: {
    how: ['A floating airbase: aircraft take off, refuel and rearm on its deck.', 'Its Tomahawk salvo sends up to 4 cruise missiles at one target or several.', 'It guards the ships around it against aircraft and missiles. Never let it sail alone: submarines hunt it.'],
    good: ['fighter', 'destroyer', 'shipyard'], with: ['destroyer', 'supply_ship', 'fighter'], bad: ['submarine', 'ssbn'],
  },
  destroyer: {
    how: ['The best all-round ship: it hits ships, land, aircraft and missiles.', 'Two or three around a carrier keep it alive.', 'Radar does not see submarines: only eyes close by do.'],
    good: ['corvette', 'drone_boat', 'drone'], with: ['carrier', 'supply_ship'], bad: ['submarine', 'carrier'],
  },
  submarine: {
    how: ['Press Dive: under water it is almost invisible, but slower.', 'Torpedoes sink ships by themselves; the heavy torpedo needs a target you tap.', 'Surface to fire cruise missiles. A refit adds ballistic missiles that also launch from under water.'],
    good: ['carrier', 'destroyer', 'landing_ship'], with: ['drone_boat'], bad: ['destroyer', 'ssbn'],
  },
  ssbn: {
    how: ['Dive and stay far from the coast: it does everything from under water.', 'Two Tomahawks, up to 6 ballistic missiles at once, and torpedoes twice as strong as the small submarine\'s.', 'It carries a nuclear missile if you have 100 enriched uranium. You can own only one.'],
    good: ['carrier', 'destroyer', 'missile_base'], with: ['enrichment', 'destroyer'], bad: ['destroyer', 'submarine'],
  },
  supply_ship: {
    how: ['It repairs and resupplies ships in a wide circle and sails to damaged ones by itself: keep it behind the fleet.', 'It also builds gas rigs. Find the bubbles on the sea with a ship or an aircraft first.', 'It has no weapon.'],
    with: ['carrier', 'destroyer', 'gas_ship'], bad: ['corvette', 'submarine', 'fighter'],
  },
  corvette: {
    how: ['Fast and cheap: patrol your coast and find gas fields with it.', 'Press Mines, tap a start and an end, bend the line with the 5 points, then Apply.', 'Only you see your mines. They sink ships that sail over them.'],
    good: ['drone_boat', 'landing_ship', 'gas_ship'], with: ['destroyer'], bad: ['destroyer', 'submarine', 'helicopter'],
  },
  minesweeper: {
    how: ['Sail it in front of your fleet: it finds enemy mines around it and clears them.', 'Each cleared mine costs $400, so keep some money.', 'Its gun is small: escort it.'],
    with: ['landing_ship', 'carrier'], bad: ['corvette', 'destroyer'],
  },
  drone_boat: {
    how: ['Cheap eyes at sea: it sees far and is hard to spot.', 'Send several at one big ship.', 'When it is badly hit it rams the nearest enemy ship and explodes.'],
    good: ['supply_ship', 'gas_ship', 'minesweeper'], with: ['submarine'], bad: ['destroyer', 'corvette'],
  },
  gas_ship: {
    how: ['It works by itself: it loads at your gas rig and sells at your shipyard for $5,000 a load.', 'You can have 3. Two rigs keep three ships busy.', 'Enemies love to sink it: patrol the route.'],
    with: ['gas_rig', 'shipyard', 'corvette'], bad: ['submarine', 'drone_boat', 'corvette'],
  },
  landing_ship: {
    how: ['Select up to 5 ground units and tap the ship: they drive on board.', 'Press Unload and tap a shore: the ship sails there and lands them.', 'Clear the beach first: troops on board are lost with the ship.'],
    with: ['tank', 'soldiers', 'destroyer'], bad: ['corvette', 'submarine', 'helicopter'],
  },

  // ------------------------------------------------------------------- air
  fighter: {
    how: ['The first answer to enemy aircraft: it also shoots down cruise missiles.', 'Watch the fuel bar: it flies home by itself to refuel. Patrol near an airbase or carrier.', 'Flares save it twice from missiles, then it has to land for more.'],
    good: ['stealth_bomber', 'drone', 'helicopter', 'airlifter'], with: ['tanker', 'aewc', 'airbase'], bad: ['sam_site', 'aa_gun', 'destroyer'],
  },
  helicopter: {
    how: ['The tank hunter: it hovers over the battle and fires anti-tank missiles.', 'Attack from the side where there is no anti-aircraft vehicle.', 'It flies from airbases and from carriers.'],
    good: ['tank', 'apc', 'missile_launcher'], with: ['tank', 'fighter'], bad: ['aa_gun', 'sam_site', 'fighter'],
  },
  tanker: {
    how: ['Aircraft near it are refuelled in the air and stay in the fight.', 'Give it a patrol halfway to the front.', 'It is slow and unarmed: a fighter should fly with it.'],
    with: ['fighter', 'aewc', 'stealth_bomber'], bad: ['fighter', 'sam_site'],
  },
  aewc: {
    how: ['A radar with wings: it sees aircraft, ships and missiles from very far away.', 'Patrol over your own land. One is enough for a whole front.', 'A second radar gives a precise fix on missiles, so your ABMs hit more often.'],
    with: ['sam_site', 'abm_site', 'fighter'], bad: ['fighter', 'sam_site'],
  },
  airlifter: {
    how: ['Press Airdrop and tap a spot on land: 3 squads jump out with parachutes.', 'Drop them next to undefended mines and power plants.', 'Clear the sky first: if it is shot down on the way, nobody jumps.'],
    good: ['mine', 'oil_derrick', 'missile_launcher'], with: ['fighter', 'soldiers'], bad: ['sam_site', 'fighter', 'aa_gun'],
  },
  drone: {
    how: ['Your eyes: cheap, far-seeing and hard to spot. Send one over the enemy base early.', 'Only scouts such as drones find a secret missile base.', 'When it is badly hit it dives into the nearest enemy.'],
    good: ['builder', 'missile_base', 'soldiers'], with: ['rocket_artillery', 'missile_launcher'], bad: ['aa_gun', 'fighter', 'sam_site'],
  },
  stealth_bomber: {
    how: ['Radar hardly sees it. It flies over the target and drops 5 heavy bombs in a row.', 'It drops a nuclear bomb from high up on a parachute and turns for home at full speed: it gets away in time.', 'Bomb the radar first, then the SAM batteries, then everything else.', 'Nuclear nations can load the atomic bomb or, twice as strong as a nuclear missile, the hydrogen bomb.'],
    good: ['radar', 'sam_site', 'missile_base', 'capitol'], with: ['tanker', 'enrichment'], bad: ['fighter', 'aa_gun'],
  },

  // ------------------------------------------------------------- buildings
  capitol: {
    how: ['Lose your last capitol and you must surrender or fight on to the last unit. Defend it first.', 'Build a second one far away: your government survives if one falls.', 'It collects taxes, trains builders and has homes for 60.'],
    with: ['abm_site', 'sam_site', 'camo_tower'], bad: ['stealth_bomber', 'missile_base', 'ssbn'],
  },
  gas_rig: {
    how: ['Find bubbles on the sea with a ship or an aircraft, then send a supply ship to build here.', 'Gas carriers collect the gas: each load is worth $5,000.', 'It holds 2 loads and then waits for a ship.'],
    with: ['supply_ship', 'gas_ship', 'shipyard'], bad: ['submarine', 'corvette', 'helicopter'],
  },
  power_plant: {
    how: ['Everything else needs electricity: look at the power number in the top bar before you build.', 'With too little power everything slows down: mines, factories and research.', 'It burns oil. Spread your plants: they are the first target of every enemy.'],
    with: ['oil_derrick', 'sam_site'], bad: ['missile_launcher', 'stealth_bomber', 'university'],
  },
  farm_water: {
    how: ['One feeds the nation at the start. Build another as soon as your population grows.', 'Without water or food people leave, health falls and stability with it.'],
    with: ['house', 'power_plant'], bad: ['apc', 'airlifter'],
  },
  oil_derrick: {
    how: ['Vehicles, ships, aircraft and power plants all burn oil.', 'Build a second one before your first ships and aircraft.', 'Sell what you do not need on the market in the Nation panel.'],
    with: ['power_plant', 'mine'], bad: ['apc', 'airlifter', 'stealth_bomber'],
  },
  mine: {
    how: ['Every building and every weapon needs minerals.', 'Build one in the first minutes: you start with a small stock and no income.'],
    with: ['factory', 'power_plant'], bad: ['apc', 'airlifter'],
  },
  uranium_mine: {
    how: ['It digs the ore that the enrichment plant turns into weapons-grade uranium.', 'Only worth it when your economy is strong: the whole chain costs a lot.'],
    with: ['enrichment', 'missile_base'], bad: ['stealth_bomber', 'missile_launcher'],
  },
  enrichment: {
    how: ['A nuclear missile needs 100 units: about 17 minutes of work for one plant.', 'It uses 30 MW, so build a power plant for it.', 'Hide it with camouflage towers and guard it with ABM batteries.'],
    with: ['uranium_mine', 'power_plant', 'camo_tower'], bad: ['stealth_bomber', 'missile_base'],
  },
  house: {
    how: ['Every unit needs a place: a house adds 10, up to 200.', 'More people pay more taxes, and need more water and food.', 'Your people become frustrated when homes are destroyed.'],
    with: ['farm_water', 'stadium'], bad: ['rocket_artillery', 'missile_launcher'],
  },
  complex: {
    how: ['Homes for 40 on the space of one building: best once you are close to the limit of 70 buildings.', 'It is strong, but expensive to lose.'],
    with: ['farm_water', 'power_plant'], bad: ['missile_launcher', 'stealth_bomber'],
  },
  army_base: {
    how: ['Trains soldiers, builders, armoured carriers and drones.', 'Select it and tap the map to set where new units gather.', 'A second base trains twice as fast.'],
    with: ['factory', 'house'], bad: ['tank', 'rocket_artillery'],
  },
  factory: {
    how: ['Builds everything on wheels and tracks, from tanks to missile launchers.', 'It eats minerals and oil: build a mine and an oil field first.'],
    with: ['mine', 'oil_derrick', 'power_plant'], bad: ['missile_launcher', 'stealth_bomber'],
  },
  shipyard: {
    how: ['It must touch the sea: the ring turns green on the coast.', 'Start with a corvette to scout, then destroyers.', 'Gas carriers sell their load here.'],
    with: ['oil_derrick', 'gas_rig'], bad: ['carrier', 'submarine', 'rocket_artillery'],
  },
  airbase: {
    how: ['Builds aircraft, and every aircraft returns here for fuel, ammunition and flares.', 'Protect it with a SAM battery: a lost airbase leaves your aircraft without a home.', 'Recall air on the left brings them all back. Deploy air sends them up again; you can also tap the aircraft parked here one kind at a time.'],
    with: ['sam_site', 'radar', 'oil_derrick'], bad: ['missile_launcher', 'rocket_artillery', 'stealth_bomber'],
  },
  radar: {
    how: ['SAM and ABM batteries only shoot at what a radar sees.', 'Two radars, well apart, give a precise fix on missiles.', 'A hack blinds it for a minute.'],
    with: ['sam_site', 'abm_site', 'power_plant'], bad: ['stealth_bomber', 'rocket_artillery', 'university'],
  },
  sam_site: {
    how: ['It shoots down aircraft and cruise missiles that your radar sees.', 'Two around an important place are much harder to break than one.', 'It cannot stop ballistic missiles: that is the job of the ABM battery.'],
    good: ['fighter', 'helicopter', 'airlifter'], with: ['radar', 'power_plant'], bad: ['rocket_artillery', 'missile_launcher', 'stealth_bomber'],
  },
  abm_site: {
    how: ['The only answer to ballistic missiles. It needs a radar that sees them coming.', 'A nuclear missile only falls to 3 ABMs launched together: build at least three batteries.', 'Hypersonic missiles cannot be stopped at all.'],
    good: ['missile_launcher', 'ssbn', 'missile_base'], with: ['radar', 'power_plant'], bad: ['rocket_artillery', 'stealth_bomber'],
  },
  camo_tower: {
    how: ['Three towers make a triangle: the enemy cannot see your buildings inside it.', 'Up to 8 towers and 10 buildings. Keep them within 60 of each other.', 'It needs power. The backup generator bridges 45 seconds of blackout.'],
    with: ['missile_base', 'enrichment', 'power_plant'], bad: ['university', 'drone'],
  },
  missile_base: {
    how: ['The enemy does not see it until a scout flies right over it.', 'Three missiles that reach the whole map: conventional, MIRV with 6 warheads, and hypersonic, which nothing can stop.', 'Nuclear nations with 100 enriched uranium can launch a nuclear strike from here.'],
    good: ['capitol', 'factory', 'abm_site'], with: ['camo_tower', 'enrichment'], bad: ['drone', 'stealth_bomber'],
  },
  hospital: {
    how: ['Healthy people multiply faster and troops recover sooner.', 'Research military medicine and rapid repair here.'],
    with: ['university', 'house'], bad: ['missile_launcher'],
  },
  university: {
    how: ['Better accuracy and faster building for the whole nation.', 'Research stronger ammunition, longer range and better armour here.', 'Hack a rival: a right answer cuts their power and blinds their air defence for a minute. Attack in that minute.'],
    with: ['hospital', 'missile_launcher'], bad: ['missile_launcher', 'stealth_bomber'],
  },
  stadium: {
    how: ['Happy people pay more taxes and stay calm when bombs fall.', 'Build one when stability drops below 60%.'],
    with: ['house', 'hospital'], bad: ['missile_launcher'],
  },
  transit_hub: {
    how: ['Units move faster and cost less upkeep.', 'It pays off once you have a large army.'],
    with: ['factory', 'army_base'], bad: ['missile_launcher'],
  },
};

// How to play, by subject.
export const TOPICS = [
  { id: 'control', icon: 'move', title: 'Moving and fighting', items: [
    '<b>Tap a unit</b> to select it. Tap the ground to move, tap an enemy to attack. Double-tap, or <b>All</b>, selects every unit of that type.',
    '<b>Select</b> (left rail) puts units of different kinds in one group: tap them one by one, drag a box around them, or add whole kinds from the list. Tap a unit again to take it out, then press <b>Done</b> and give the order.',
    '<b>Attack</b> sends units fighting through an area: they engage anything on the way. Launchers and submarines fire their missiles; when units can attack in more than one way you pick the weapon. <b>Patrol</b> loops until you give another order.',
    '<b>Full attack</b> (left rail) sends every unit and fires every launcher and missile base at one target. <b>Recall air</b> parks aircraft at the nearest airbase or carrier to save fuel, and <b>Deploy air</b> sends the parked ones up again, ready for your orders.',
    '<b>Plan</b> queues a coordinated operation, then launch it with <b>Command</b>. Destroy every enemy <b>capitol</b> and the nation must surrender or fight on to its last unit.',
    '<b>The 360° button</b> in the corner follows your selected unit. Drag to orbit.',
  ] },
  { id: 'solo', icon: 'robot', title: 'Playing against the computer', items: [
    'The computer starts calmly and grows bolder as the battle goes on: use the first minutes to build homes, industry and air defence.',
    'Easy sends one attack at a time, Normal adapts to you, Hard comes from land, sea and air at once.',
    'Attacks grow with time, and its nuclear missiles and super weapon come last. Strike its industry early to slow it down.',
  ] },
  { id: 'economy', icon: 'treasury', title: 'Economy and building', items: [
    '<b>The first five minutes</b>: a mine, a second farm, a power plant, then a war factory. Soldiers alone do not win.',
    '<b>Builders build everything.</b> Pick a building and tap your territory. Extra sites join the builder\'s job list; tap a site\'s × to cancel it with a refund. Builders also repair damaged buildings on their own.',
    '<b>Everything costs.</b> Units, buildings, every shot and launch drain your stockpiles. Resource pills turn amber when running low and red when critical.',
    '<b>Market</b>: sell what you have too much of and buy what is missing in the Nation panel.',
    '<b>Gas</b>: aircraft and ships find bubbling gas fields at sea. A supply ship builds a rig on a field, and up to 3 gas carriers ship each load to your shipyard for $5,000.',
    '<b>Demolish</b> any building except a capitol. Its rubble stays until a builder clears it, recovering 70% of the cost. Build up to 3 <b>capitols</b>, well apart, so the government survives if one falls.',
  ] },
  { id: 'people', icon: 'nation', title: 'People and research', items: [
    '<b>Population</b>: every unit counts, from a soldier squad to an aircraft carrier. The capitol has homes for 60, each house 10 and each residential complex 40, up to 200. The top bar shows population and buildings against their limits (70 buildings per nation). Losing homes frustrates your people.',
    '<b>Stability</b> falls with hunger, blackouts and heavy losses. Low stability means fewer taxes. Food, water, power and a stadium bring it back.',
    '<b>Universities and hospitals</b> research upgrades. Universities can also <b>Hack</b> a rival: answer correctly to cut their power and blind their air defence for a minute.',
  ] },
  { id: 'missiles', icon: 'missile', title: 'Missiles and defence', items: [
    '<b>Radar</b> tracks missiles: one radar gives a rough fix, two or more a precise one. SAM and ABM batteries need a track to shoot.',
    '<b>Salvos</b>: before firing, set how many missiles to launch with − and +, tap one or more targets, then press Fire.',
    '<b>Reloading</b>: every launcher needs 3 minutes for its next ballistic missile, 5 for hypersonic missiles and 10 for a MIRV.',
    '<b>Nuclear missiles</b> need enriched uranium (uranium mine, then enrichment plant) and each launcher fires one every 30 minutes. It takes <b>3 ABMs launched together</b> to stop one: only the third hit destroys it. A stealth bomber can carry an <b>atomic bomb</b> or a <b>hydrogen bomb</b>.',
    '<b>Clearing the area</b>: as soon as a nuclear weapon or a super weapon is on its way, units and ships in danger leave as fast as they can, on both sides. They come back when it is safe. An order from you always comes first, and buildings cannot run.',
    '<b>Layers</b>: anti-aircraft vehicles stop what flies low, SAM batteries stop aircraft and cruise missiles, ABM batteries stop ballistic missiles. You need all three.',
    '<b>Sea mines</b>: a corvette lays mines along a course you set (only you see it): tap a start point and an end point, drag the 5 points between them to bend the line, then Apply. It replaces mines that go off. Minesweepers find and clear enemy mines for $400 each.',
  ] },
  { id: 'world', icon: 'wx-storm', title: 'Land, weather and waves', items: [
    '<b>Every battle has its own land</b>: lands across the sea, island chains, one great continent, an inland sea, two lands along a strait, or one shared land with no sea at all. More players means a bigger map.',
    '<b>Seasons</b>: each one arrives with its own weather, followed by 10 calm minutes. Spring fills the wells, autumn brings the biggest harvest, winter the smallest.',
    '<b>Weather</b>: rain makes mud, storms slow ships and aircraft and lightning strikes, heat waves wear out soldiers, snow slows vehicles, fog halves what everyone sees. Tap the weather in the top bar for what it does now and what comes next.',
    '<b>The land takes damage</b>: every weapon marks the ground by its power. Missiles and bombs dig craters, wear mountains down until they are flat, and push the beach back. At sea they throw up a column of water and rings of waves that rock the ships. A building on ground that slides into the sea is lost.',
    '<b>Tsunami</b>: heavy missiles that hit the sea, one after the other or one nuclear missile, raise a wave. It floods low land, wrecks what stands on the beach, and lifts, turns and carries ships away with it. When the warning sounds, move units to high ground and ships out of its way.',
  ] },
  { id: 'supers', icon: 'super', title: 'Super weapons', supers: true, items: [
    '<b>Every nation has one super weapon</b>, and it works once in a match. It needs 5,000 each of water, food, oil and minerals.',
    'The <b>Super</b> button on the left rail fills up as your stores grow. When it glows light blue, press it, choose an opponent, tap the target and press Fire.',
    'A capitol at full strength survives a super weapon, but only just. Follow up with your army.',
  ] },
  { id: 'rivals', icon: 'handshake', title: 'Rivals: chat, voice and alliances', items: [
    '<b>Computer players</b>: in the lobby the host ticks <b>AI</b> beside an open seat. The computer takes a random nation there, and the host sets its level.',
    '<b>Chat</b> (left rail): write in your own language. Everyone reads it in the language of their profile, and can open the original.',
    '<b>Voice</b> (the microphone on the left rail): join the group voice chat. Green: everyone in it hears you. Red: your microphone is off.',
    '<b>Private voice call</b>: open Chat, then Voice, and choose a player. They have to accept first, and nobody else hears you.',
    '<b>Alliances</b> (the handshake on the left rail): choose a player and the kind of alliance. You can have one ally, and at least three nations must still be in the battle.',
    '<b>Take down one opponent together</b>: the alliance ends by itself when that nation has fallen.',
    '<b>A team of two</b> lasts until one of you breaks it. If you are the last two standing, you win together.',
    '<b>Pay for protection</b>: offer resources, or pick units one by one. The other player can accept, make a counter offer or reject.',
    '<b>Allies</b> share what they see, cannot attack each other, defend each other against missiles and get a <b>secret chat</b>. After an alliance ends there is a truce of 15 seconds.',
    '<b>If you lose</b> you can keep watching and write to everyone, but not in secret.',
    '<b>Lost connection</b>: the battle waits for you. Matches are saved every 5 minutes, and the same group can continue a saved match later.',
  ] },
];

// One super weapon for each nation. Each can be used once in a match, and
// needs a full war chest: 5,000 of water, food, oil and minerals.

export const SUPER_COST = { water: 5000, food: 5000, oil: 5000, minerals: 5000 };

// lead: seconds between the order and the first hit (the warning).
// r: metres around the aim that are in danger. aim: 'point', 'line' or 'steer'.
export const SUPERS = {
  aquila: {
    id: 'rods', name: 'Rods of God', color: '#8fd0ff', lead: 4, dur: 9, r: 60, aim: 'point',
    text: 'Six tungsten rods drop from a satellite, one after the other, each onto the most valuable target left in the area. Nothing can intercept them, and bunkers do not help.',
    how: 'Aim at a base: the satellite picks the six best targets inside the circle.',
  },
  palm_sands: {
    id: 'sunray', name: 'Sunfire Ray', color: '#ffc14d', lead: 3, dur: 8, r: 12, aim: 'steer', steer: 5,
    text: 'Mirrors in orbit gather the sun into one ray. You steer it for five seconds: whatever it crosses burns, and the ground melts.',
    how: 'Aim at the starting point. When the ray lands, move the mouse or your finger to steer it for 5 seconds.',
  },
  boreal: {
    id: 'zero', name: 'Absolute Zero', color: '#bfeaff', lead: 3.5, dur: 26, r: 72, aim: 'point',
    text: 'A pillar of polar air falls from the stratosphere. Everything in the circle freezes for 20 seconds: no moving, no firing, no production. Then the ice shatters, and what it holds breaks with it.',
    how: 'Aim at an army or a base, then attack while it is frozen.',
  },
  celestia: {
    id: 'dragon', name: 'Dragon Swarm', color: '#ff6b4a', lead: 5, dur: 17, r: 80, aim: 'point',
    text: 'Two hundred attack drones fly in as one glowing dragon, circle the target and dive on it one by one.',
    how: 'Aim at a base: the drones share out the targets inside the circle, the most valuable first.',
  },
  lotus: {
    id: 'monsoon', name: 'Monsoon Fury', color: '#8fb8ff', lead: 3, dur: 17, r: 78, aim: 'point',
    text: 'A giant tornado comes down in the middle of a wall of lightning. It wanders through the area for 14 seconds, throwing vehicles and tearing roofs off.',
    how: 'Aim at a crowded area: the storm stays within the circle.',
  },
  morning_calm: {
    id: 'pulse', name: 'Blackout Pulse', color: '#7df9ff', lead: 2.5, dur: 7, r: 115, aim: 'point',
    text: 'An electromagnetic pulse as wide as a city: vehicles, ships and defences go dead for 30 seconds, aircraft fall from the sky, missiles in the air are lost, and the nation is without electricity for a minute.',
    how: 'Aim at the enemy’s defences, then strike while they are dead.',
  },
  gallia: {
    id: 'resonance', name: 'Resonance', color: '#c9a7ff', lead: 3, dur: 10, r: 80, aim: 'point',
    text: 'Six giant sound waves tuned to steel and concrete. Every wave shakes the buildings harder, until they crumble. Soldiers are knocked down too.',
    how: 'Aim at the middle of a city: the more buildings, the better.',
  },
  sakura: {
    id: 'blossom', name: 'Blossom Storm', color: '#ff9ecb', lead: 3, dur: 15, r: 50, aim: 'point',
    text: 'A cloud of a million nano-petals. They take machines apart, atom by atom, and bring the minerals home to you.',
    how: 'Aim at tanks, ships or a factory: a quarter of all damage comes back as minerals.',
  },
  albion: {
    id: 'excalibur', name: 'Excalibur', color: '#ffe9a8', lead: 3.5, dur: 8, r: 80, aim: 'line',
    text: 'A sword of light, 150 metres long, comes down from orbit and cuts a burning trench through everything along its edge.',
    how: 'Aim at a base: the blade turns itself to cut through the most valuable line.',
  },
  crescent: {
    id: 'moonfall', name: 'Moonfall', color: '#ffb27a', lead: 7, dur: 13, r: 85, aim: 'point',
    text: 'A captured asteroid is pushed out of orbit. One impact, one huge crater, and a shock wave that flattens the surroundings. At sea it raises the biggest tsunami of all.',
    how: 'Aim at a base. You have to wait 7 seconds for it, and so does your opponent.',
  },
  rhine: {
    id: 'quake', name: 'Earthshaker', color: '#ffd05a', lead: 3, dur: 14, r: 100, aim: 'point',
    text: 'Charges deep underground set off an earthquake. The ground shakes for 10 seconds, mountains slide, and three deep cracks swallow whatever stands on them.',
    how: 'Aim at a base on land: buildings suffer most.',
  },
  laurel: {
    id: 'volcano', name: 'Vulcan’s Wake', color: '#ff7a3c', lead: 4, dur: 24, r: 85, aim: 'point',
    text: 'A volcano breaks through the ground. It grows, throws burning rocks at everything around it and pours out lava. The mountain stays for the rest of the match.',
    how: 'Aim at the middle of a base on land.',
  },
};
export const superOf = (nationId) => SUPERS[nationId] || null;

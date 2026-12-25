// Seasons and weather. The plan for the whole battle comes from the map's
// seed, so every player lives through the same storm at the same moment and a
// saved battle carries on in the same season. Only what a lightning bolt hits
// is decided by the host.

import { makeRng } from '../util/rng.js';

export const SEASONS = {
  spring: { name: 'Spring', text: 'Rain fills the wells.', water: 1.15 },
  summer: { name: 'Summer', text: 'Good for the fields, hard on the water supply.', food: 1.1, water: 0.92 },
  autumn: { name: 'Autumn', text: 'Harvest time, and the season of storms.', food: 1.2 },
  winter: { name: 'Winter', text: 'Little grows, and snow slows the armour.', food: 0.82 },
};
const ORDER = Object.keys(SEASONS);
// The battle opens in calm weather. After FIRST seconds a new season arrives
// and brings its weather (SPELL seconds of it), then the sky stays calm for
// CALM seconds until the next season does the same.
export const FIRST = 300, SPELL = 90, CALM = 600; // seconds
export const SEASON_TIME = SPELL + CALM;

// What each kind of weather does at full strength. `hardy`: nations from this
// climate feel only half of it.
export const WEATHER = {
  clear: { name: 'Clear sky', text: 'Good weather for everyone.' },
  rain: { name: 'Rain', text: 'Mud slows vehicles and soldiers by 10%. Waterworks give 40% more.', ground: 0.9, vision: 0.92, water: 1.4, hardy: ['monsoon'] },
  storm: { name: 'Thunderstorm', text: 'Lightning strikes. Ships 25% slower, aircraft 15% slower and thirstier, everyone sees less.', ground: 0.88, sea: 0.75, air: 0.85, vision: 0.78, fuel: 1.3, water: 1.4, bolts: 6.5, hardy: ['monsoon'] },
  heat: { name: 'Heat wave', text: 'People drink 60% more, harvests drop by 30%, soldiers slow down and suffer in the sun.', ground: 0.94, infantry: 0.72, food: 0.7, thirst: 1.6, burn: 0.004, hardy: ['desert', 'arid'] },
  snow: { name: 'Snowfall', text: 'Vehicles and soldiers 20% slower, harvests 20% smaller, engines burn more oil.', ground: 0.8, vision: 0.88, food: 0.8, oil: 1.3, hardy: ['boreal'] },
  blizzard: { name: 'Blizzard', text: 'Ground units 35% slower, aircraft 20% slower, and nobody sees far.', ground: 0.65, sea: 0.9, air: 0.8, vision: 0.62, fuel: 1.4, food: 0.65, oil: 1.5, hardy: ['boreal'] },
  fog: { name: 'Fog', text: 'Everyone sees half as far. Radar still works.', sea: 0.88, vision: 0.55 },
};
const LIKELY = {
  spring: { rain: 5, storm: 2, fog: 2 },
  summer: { heat: 5, storm: 2, rain: 1.5 },
  autumn: { storm: 4, rain: 3, fog: 2.5 },
  winter: { snow: 5, blizzard: 2.5, fog: 1 },
};
const FADE = 9; // seconds for the weather to roll in and out
export const FORECAST = 25;

export class Weather {
  constructor(match) {
    this.m = match;
    this.on = match.world.version >= 2 && !match.tutorial;
    this.rng = makeRng(`weather:${match.seed}`);
    this.first = this.rng.int(0, 3);
    this.spells = []; // { from, to, kind }
    this.kind = 'clear'; this.k = 0;
    this.season = ORDER[this.first];
    this.boltT = 5;
    this.told = '';
    this.now = {};
    this.update(0);
  }

  seasonAt(t) { return ORDER[(this.first + Math.max(0, Math.floor((t - FIRST) / SEASON_TIME) + 1)) % 4]; }

  // The plan is drawn up as time goes by, always in the same order.
  _plan(until) {
    const last = () => this.spells[this.spells.length - 1];
    while (!last() || last().from < until) {
      const from = last() ? last().from + SEASON_TIME : FIRST, w = LIKELY[this.seasonAt(from + 1)];
      let r = this.rng.next() * Object.values(w).reduce((s, v) => s + v, 0), kind = 'rain';
      for (const [id, v] of Object.entries(w)) { r -= v; if (r <= 0) { kind = id; break; } }
      this.spells.push({ from, to: from + SPELL, kind });
    }
  }

  update(dt) {
    if (!this.on) return;
    const m = this.m, t = m.time;
    this._plan(t + 60);
    this.season = this.seasonAt(t);
    const s = this.spells.find((q) => t < q.to);
    const inside = s && t >= s.from;
    this.kind = inside ? s.kind : 'clear';
    this.k = inside ? Math.min(1, (t - s.from) / FADE, (s.to - t) / FADE) : 0;
    this.left = inside ? s.to - t : 0;
    this.next = inside ? null : { kind: s.kind, in: s.from - t };
    this._news(s, inside);
    const w = WEATHER[this.kind];
    if (dt > 0 && w.bolts && this.k > 0.5 && m.role !== 'client' && !m.over) {
      this.boltT -= dt * this.k;
      if (this.boltT <= 0) { this.boltT = w.bolts * (0.6 + Math.random() * 0.9); this._bolt(); }
    }
  }

  // Tell the player what is coming and what it does.
  _news(s, inside) {
    const m = this.m;
    if (m.time < 1) { this.told = `${this.season}`; return; }
    const say = (key, text, kind) => { if (this.told === key || this.heard === key) return; this.heard = key; if (m.time - (this.sayT ?? -9) > 0.5) m.dispatchEvent(new CustomEvent('notify', { detail: { text, kind } })); this.sayT = m.time; };
    if (this.lastSeason && this.lastSeason !== this.season) m.dispatchEvent(new CustomEvent('notify', { detail: { text: `${SEASONS[this.season].name}: ${SEASONS[this.season].text}`, kind: 'info' } }));
    this.lastSeason = this.season;
    if (inside && m.time - s.from < 3) say(`on:${s.from}`, `${WEATHER[s.kind].name}: ${WEATHER[s.kind].text}`, ['storm', 'blizzard'].includes(s.kind) ? 'warn' : 'info');
    else if (!inside && s.from - m.time < FORECAST && s.from - m.time > FORECAST - 3) say(`soon:${s.from}`, `Forecast: ${WEATHER[s.kind].name} in ${FORECAST} s`, 'info');
  }

  // A multiplier of the current weather, for nation p (1: no effect).
  mult(key, p = null) {
    const v = WEATHER[this.kind][key];
    if (v == null || !this.k) return 1;
    const hardy = p && WEATHER[this.kind].hardy?.includes(p.profile.biome) ? 0.5 : 1;
    return 1 + (v - 1) * this.k * hardy;
  }
  speed(e, p) {
    let v = this.mult(e.domain, p);
    if (e.def.infantry) v *= this.mult('infantry', p);
    return v;
  }
  // Harvests and waterworks, by season and weather.
  output(k, p) {
    if (!this.on || (k !== 'food' && k !== 'water')) return 1;
    return (SEASONS[this.season][k] || 1) * this.mult(k, p);
  }

  // Once a second: soldiers suffer in a heat wave (never to death).
  tick() {
    const burn = WEATHER[this.kind].burn;
    if (!burn || this.k < 0.5) return;
    for (const e of this.m.entities.values()) {
      if (e.dead || !e.def.infantry || e.drop || e.hp <= e.maxHp * 0.6) continue;
      const hardy = WEATHER[this.kind].hardy.includes(this.m.players[e.owner].profile.biome) ? 0.5 : 1;
      e.hp = Math.max(e.maxHp * 0.6, e.hp - e.maxHp * burn * hardy);
    }
  }

  // Lightning looks for something tall: buildings, ships, vehicles, aircraft.
  _bolt() {
    const m = this.m, list = [...m.entities.values()].filter((e) => !e.dead && !e.carrier && !e.dived);
    const t = list.length && Math.random() < 0.45 ? list[Math.floor(Math.random() * list.length)] : null;
    const half = m.world.half();
    const x = t ? t.x : (Math.random() - 0.5) * half * 1.8, z = t ? t.z : (Math.random() - 0.5) * half * 1.8;
    const y = t ? t.y + (t.kind === 'building' ? 5 : 1) : Math.max(0, m.world.height(x, z));
    m.effects.bolt(x, y, z);
    if (!t) return;
    m.damage(t, t.domain === 'air' && !t.landed ? 200 : 150, null);
    m._notify(t.owner, `Lightning struck our ${t.def.name}`, 'warn', 'lightning', t, 6);
    if (!t.dead && t.kind === 'building' && Math.random() < 0.4) m.effects.burn(t.x, t.y + 3, t.z, 2.2, 9);
  }
}

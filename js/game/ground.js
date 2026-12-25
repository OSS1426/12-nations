// What missiles and bombs do to the land: craters, mountains that crumble a
// little more with every hit, and shores that give way to the sea.

// Crater radius and power (0 to 1) of each weapon that digs.
export const DIGS = {
  ballistic: { r: 5.6, p: 0.45 }, warhead: { r: 4.8, p: 0.4 }, hpm: { r: 4.6, p: 0.5 },
  cruise: { r: 3.3, p: 0.25 }, bomb: { r: 3.4, p: 0.25 },
};

// The host digs; every other player and every save gets the same change.
export function strikeGround(m, x, z, r, p) {
  if (m.role === 'client') return;
  const w = m.world, h = w.height(x, z);
  if (h < -7) return; // too deep to matter
  const reach = w._slump({ x, z, r });
  // the ground under buildings that still stand holds
  const keep = [];
  for (const e of m.entities.values()) {
    if (e.kind !== 'building' || e.dead || e.def.sea) continue;
    if (Math.hypot(e.x - x, e.z - z) < reach + e.radius + 5) keep.push(Math.round(e.x * 10) / 10, Math.round(e.z * 10) / 10, e.radius);
  }
  const foot = w._foot(x, z, reach).y;
  m.dig(keep.length ? { k: 'hit', x, z, r, p, keep } : { k: 'hit', x, z, r, p });
  if (h - foot > 5) m.effects.landslide(x, h, z, Math.min(9, r * 0.7 + (h - foot) * 0.14));
}

// The ground moved: units standing in new water are saved or lost, ships leave
// new land, and buildings whose ground is gone go down with it.
export function groundMoved(m, info) {
  if (info.coast) m._lands = null;
  if (m.role !== 'client' && info.coast) {
    const w = m.world, inside = (e, r) => e.x > info.x0 - r && e.x < info.x1 + r && e.z > info.z0 - r && e.z < info.z1 + r;
    for (const e of [...m.entities.values()]) {
      if (e.dead || e.carrier || !inside(e, 8)) continue;
      if (e.kind === 'building') {
        if (e.def.sea) continue;
        let gone = 0;
        for (let a = 0; a < 8; a++) if (!w.isLand(e.x + Math.cos(a * 0.785) * e.radius, e.z + Math.sin(a * 0.785) * e.radius)) gone++;
        if (gone >= 5) { m._notify(e.owner, `${e.def.name} slid into the sea`, 'alert', `slid-${e.id}`, e, 5); m.kill(e); }
      } else if (e.domain === 'ground') {
        if (w.isLand(e.x, e.z)) continue;
        const dry = w.nearestPassable(e.x, e.z, 'ground', 4);
        if (dry) { e.x = dry.x; e.z = dry.z; m.damage(e, e.maxHp * 0.3, null); } else m.kill(e);
      } else if (e.domain === 'sea' && !w.isSea(e.x, e.z)) {
        const c = w.chart.nearest(e.x, e.z, 2, 0, 12);
        if (c) { e.x = c.x; e.z = c.z; }
      }
    }
    m.mines = m.mines.filter((mn) => w.isSea(mn.x, mn.z));
  }
  m.dispatchEvent(new CustomEvent('terrain', { detail: info }));
}

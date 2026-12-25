// What missiles and bombs do to the land: craters, mountains that crumble a
// little more with every hit, and shores that give way to the sea.

// What each weapon that digs leaves behind at its usual damage `d`: the
// crater's radius r in metres and its power p (0 to 1: how deep, how much of
// a mountain or a shore it takes). More damage digs a wider hole.
export const DIGS = {
  ballistic: { r: 10.5, p: 0.55, d: 650 }, warhead: { r: 8.6, p: 0.45, d: 520 }, hpm: { r: 8.8, p: 0.6, d: 563 },
  cruise: { r: 6.4, p: 0.35, d: 250 }, bomb: { r: 6, p: 0.35, d: 300 }, torpedo: { r: 5.4, p: 0.35, d: 420 },
};

// The crater of one hit, or null for weapons that only scorch the ground.
export function holeOf(kind, dmg) {
  const h = DIGS[kind];
  return h ? { r: h.r * Math.max(0.75, Math.min(1.4, Math.cbrt(dmg / h.d))), p: h.p } : null;
}

// The host digs; every other player and every save gets the same change.
export function strikeGround(m, x, z, r, p) {
  if (m.role === 'client') return;
  const w = m.world, h = w.height(x, z);
  if (h < -7 - r * 0.25) return; // too deep to matter
  const d = { k: 'blast', x, z, r, p }, reach = w._slump(d);
  // the ground under buildings that still stand holds
  const keep = [];
  for (const e of m.entities.values()) {
    if (e.kind !== 'building' || e.dead || e.def.sea) continue;
    if (Math.hypot(e.x - x, e.z - z) < reach + e.radius + 5) keep.push(Math.round(e.x * 10) / 10, Math.round(e.z * 10) / 10, e.radius);
  }
  const foot = w._foot(x, z, reach).y;
  if (keep.length) d.keep = keep;
  m.dig(d);
  if (h - foot > 5) m.effects.landslide(x, h, z, Math.min(9, r * 0.45 + (h - foot) * 0.14));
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

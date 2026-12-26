// Checkpoints: the whole battle as plain data in this browser's storage, so a
// refresh, the back button or a closed tab can pick up where it left off.
// Solo: one checkpoint per account (or for guests) on each device. Rivals: the
// host keeps one per match (see slots.js for the copies on the game server).

const VERSION = 1;
const r2 = (v) => Math.round(v * 100) / 100;

export function saveKey(player) {
  return `12n-save:${player?.nickname || 'guest'}`;
}

export function rivalKey(code) { return `12n-rsave:${code}`; }

export function readSave(key) {
  try {
    const s = JSON.parse(localStorage.getItem(key) || 'null');
    return s && s.v === VERSION ? s : null;
  } catch { return null; }
}

export function clearSave(key) {
  try { localStorage.removeItem(key); } catch { /* storage unavailable */ }
}

export function writeSave(key, data) {
  try { localStorage.setItem(key, JSON.stringify(data)); return true; } catch { return false; }
}

// Orders are plain data; drop anything that isn't.
function plainOrder(o) {
  if (!o) return null;
  const out = {};
  for (const [k, v] of Object.entries(o)) if (v == null || ['number', 'string', 'boolean'].includes(typeof v)) out[k] = v;
  return out;
}

// meta: { kind, power, nationId, opponentId, level, ais: [{ index, state }], code }
export function serialize(m, meta) {
  const players = m.players.map((p) => ({
    nationId: p.nation.id, name: p.name,
    stocks: p.stocks, indices: p.indices, indexTarget: p.indexTarget, population: r2(p.population), stability: r2(p.stability),
    housing: p.housing, frustration: r2(p.frustration), outrage: r2(p.outrage), weariness: r2(p.weariness), upgrades: p.upgrades,
    stats: p.stats, alive: p.alive, fallen: p.fallen || null, capitolId: p.capitolId, home: p.home, hackedUntil: p.hackedUntil || 0, hackAt: r2(p.hackAt || 0), camoGen: p.camoGen || 0, superUsed: r2(p.superUsed || 0),
    known: [...p.known.entries()], gasFound: [...p.gasFound], met: [...p.met], headless: !!p.headless, fightOn: !!p.fightOn,
  }));
  const entities = [];
  for (const e of m.entities.values()) {
    const d = {
      id: e.id, k: e.kind === 'building' ? 'b' : 'u', def: e.defId, o: e.owner, x: r2(e.x), z: r2(e.z), y: r2(e.y), h: r2(e.heading), hp: r2(e.hp),
    };
    if (e.kind === 'building') {
      d.c = e.constructed ? 1 : 0;
      if (!e.constructed) d.pg = r2(e.progress);
      if (e.paid) d.paid = e.paid;
      if (e.scrambled) d.sc = 1;
    }
    if (e.queue?.length) d.q = e.queue.map((q) => ({ ...q }));
    if (e.rally) d.r = e.rally;
    if (e.abilities?.length) d.a = e.abilities.map((a) => [a.id, r2(a.cd), a.locked ? 1 : 0]);
    if (e.maxFuel) { d.f = r2(e.fuel); d.fl = e.flares; }
    if (e.order) d.ord = plainOrder(e.order);
    if (e.resume) d.res = plainOrder(e.resume);
    if (e.landed) d.ld = 1;
    if (e.onDeck) d.dk = 1;
    if (e.homeId) d.hm = e.homeId;
    if (e.fled) d.fd = { o: plainOrder(e.fled.order), j: e.fled.jobs, x: r2(e.fled.x), z: r2(e.fled.z), u: r2(e.fled.until) };
    if (e.dived) d.dv = 1;
    if (e.cargo?.length) d.cg = e.cargo;
    if (e.carrier) d.cr = e.carrier;
    if (e.jobs?.length) d.j = e.jobs;
    if (e.kamikaze) d.kz = 1;
    if (e.salvoQ?.length) d.sq = e.salvoQ;
    if (e.layQ?.length) d.lq = e.layQ;
    if (e.relay?.length) d.rl = e.relay;
    if (e.gas) d.gs = r2(e.gas);
    if (e.load) d.lo = e.load;
    entities.push(d);
  }
  return {
    v: VERSION, rules: 8, at: Date.now(), kind: meta.kind || 'solo', code: meta.code || null, last: m.lastId, power: meta.power, seed: m.seed, map: m.world.version, layout: m.world.layout, nationId: meta.nationId, opponentId: meta.opponentId,
    level: meta.level || 'normal', time: r2(m.time), players, entities, craters: m.craters || [],
    mines: m.mines.map((mn) => [mn.id, mn.owner, mn.x, mn.z, mn.layer, [...mn.seen]]),
    rubble: m.rubble.map((rb) => ({ id: rb.id, owner: rb.owner, x: rb.x, z: rb.z, r: rb.r, defId: rb.defId, value: rb.value, work: rb.work, progress: r2(rb.progress) })),
    dip: m.dip.save(),
    radZones: m.radZones.map((z) => ({ ...z, until: r2(z.until - m.time) })), ais: meta.ais || [],
    summary: { you: m.local.nation.name, foe: m.players.find((p) => p !== m.local)?.nation.name || '', minutes: Math.floor(m.time / 60) },
  };
}

// Rebuild a match from a checkpoint. The Match was constructed with
// `restore`, so it skipped the normal starting set-up.
export function restoreInto(m, s) {
  m.time = s.time;
  if (s.last) m._takeId({ id: s.last });
  m.world.digAll(s.craters || []);
  m.craters.push(...(s.craters || []));
  // buildings first, then units (carriers before their cargo does not matter: links are by id)
  const list = [...s.entities].sort((a, b) => (a.k === b.k ? 0 : a.k === 'b' ? -1 : 1));
  for (const d of list) {
    let e;
    if (d.k === 'b') {
      e = m.spawnBuilding(d.o, d.def, d.x, d.z, { id: d.id, constructed: !!d.c, paid: d.paid || null });
      e.progress = d.c ? 1 : d.pg || 0;
      e.scrambled = !!d.sc;
    } else {
      e = m.spawnUnit(d.o, d.def, d.x, d.z, { id: d.id, heading: d.h, starting: true });
      e.y = d.y;
      if (d.f != null) { e.fuel = d.f; e.flares = d.fl; }
      e.landed = !!d.ld; e.onDeck = !!d.dk; e.homeId = d.hm || null;
      if (d.dv) { e.dived = true; e.stealth = (e.def.stealth ?? 1) * 0.3; }
      if (d.cg) e.cargo = d.cg;
      if (d.cr) e.carrier = d.cr;
      if (d.j) e.jobs = d.j;
      e.kamikaze = !!d.kz;
      if (d.sq) { e.salvoQ = d.sq; e.salvoT = 0.5; }
      if (d.lq) e.layQ = d.lq;
      if (d.rl) e.relay = d.rl;
      if (d.lo) e.load = d.lo;
    }
    if (d.gs) e.gas = d.gs;
    e.heading = d.h;
    e.hp = d.hp;
    if (d.q) e.queue = d.q;
    if (d.r) e.rally = d.r;
    if (d.a) for (const [id, cd, locked] of d.a) { const ab = m.abilityFor(e, id); if (ab) { ab.cd = cd; ab.locked = !!locked; } }
    // a refit that was already done is gone from the list
    if (d.a) e.abilities = e.abilities.filter((ab) => !ab.upgrade || d.a.some((x) => x[0] === ab.id));
    e.order = d.ord || null;
    e.resume = d.res || null;
    if (d.fd) e.fled = { order: d.fd.o, jobs: d.fd.j, x: d.fd.x, z: d.fd.z, until: d.fd.u };
    m._place(e);
  }
  s.players.forEach((d, i) => {
    const p = m.players[i];
    if (!p) return;
    Object.assign(p, {
      stocks: { uranium: 0, enriched: 0, ...d.stocks }, indices: d.indices, indexTarget: d.indexTarget, population: d.population * (s.rules >= 8 ? 1 : 0.4), stability: d.stability,
      housing: d.housing, frustration: d.frustration || 0, outrage: d.outrage || 0, weariness: d.weariness || 0, upgrades: d.upgrades,
      stats: d.stats, alive: d.alive, fallen: d.fallen, capitolId: d.capitolId, home: d.home, hackedUntil: (d.hackedUntil || 0), hackAt: d.hackAt || 0, camoGen: (d.camoGen || 0), superUsed: d.superUsed || 0,
      known: new Map(d.known || []), gasFound: new Set(d.gasFound || []), met: new Set(d.met || []), headless: !!d.headless, fightOn: !!d.fightOn,
    });
  });
  m.dip.load(s.dip);
  m.mines = (s.mines || []).map(([id, owner, x, z, layer, seen]) => { m._takeId({ id }); return { id, owner, x, z, layer, seen: new Set(seen || []) }; });
  for (const rb of s.rubble || []) m.addRubble(rb);
  m.radZones = (s.radZones || []).map((z) => ({ ...z, until: m.time + z.until }));
  for (const p of m.players) if (p.alive) m._economyTick(p, 0);
}

// Five save slots per player. Signed-in players keep them on the game
// server, so a battle saved on a phone can be loaded on a computer. Offline
// (no game server) the slots live in this browser.
//
// A slot holds a whole Solo battle (see save.js), packed as gzip + base64
// where the browser can compress, or as plain JSON where it can't.

import { api } from '../net/api.js';

export const SLOTS = 5;
const AUTO = 0; // the auto save every 5 minutes: signed-in players can load it on any device

const localKey = (player, slot) => `12n-slot:${player?.nickname || 'guest'}:${slot}`;
const cloud = () => api.online() && api.signedIn();

// The short description shown on the Load Game screen.
export function summarize(save) {
  return {
    you: save.summary?.you || '', foe: save.summary?.foe || '', minutes: save.summary?.minutes ?? Math.floor((save.time || 0) / 60),
    level: save.level || 'normal', power: save.power || 'real', nationId: save.nationId, opponentId: save.opponentId,
  };
}

async function pack(obj) {
  const text = JSON.stringify(obj);
  if (typeof CompressionStream === 'undefined') return `j:${text}`;
  try {
    const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
    const buf = new Uint8Array(await new Response(stream).arrayBuffer());
    let bin = '';
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
    return `z:${btoa(bin)}`;
  } catch { return `j:${text}`; }
}

async function unpack(str) {
  if (!str) return null;
  if (str.startsWith('j:')) return JSON.parse(str.slice(2));
  if (!str.startsWith('z:')) return JSON.parse(str);
  if (typeof DecompressionStream === 'undefined') throw new Error('This browser is too old to open saved battles. Update it and try again.');
  const bin = atob(str.slice(2));
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'));
  return JSON.parse(await new Response(stream).text());
}

// [{ slot, empty } | { slot, summary, savedAt }] for slots 1..5, then the online
// auto save ({ slot: 0, auto: true, ... }) if there is one.
export async function listSlots() {
  const out = Array.from({ length: SLOTS }, (_, i) => ({ slot: i + 1, empty: true }));
  if (cloud()) {
    const { saves } = await api.call('listSaves');
    for (const s of saves || []) {
      if (Number(s.slot) === AUTO) { out.push({ slot: AUTO, auto: true, summary: s.summary || {}, savedAt: Number(s.savedAt) || 0 }); continue; }
      const i = Number(s.slot) - 1;
      if (i >= 0 && i < SLOTS) out[i] = { slot: i + 1, summary: s.summary || {}, savedAt: Number(s.savedAt) || 0 };
    }
    return out;
  }
  const player = api.player();
  for (const o of out) {
    try {
      const meta = JSON.parse(localStorage.getItem(`${localKey(player, o.slot)}:meta`) || 'null');
      if (meta) Object.assign(o, { empty: false, summary: meta.summary, savedAt: meta.savedAt });
    } catch { /* storage unavailable */ }
  }
  return out;
}

export async function saveSlot(slot, save) {
  const data = await pack(save);
  const summary = summarize(save);
  if (cloud()) {
    try { await api.call('putSave', { slot, data, summary }); } catch (err) {
      // a game server from before build 12 knows three slots
      if (slot > 3 && err.code === 'bad_request' && /1, 2 or 3/.test(err.message)) throw new Error('Slots 4 and 5 need the newest game server script. Use slot 1, 2 or 3 for now.');
      throw err;
    }
    return true;
  }
  const key = localKey(api.player(), slot);
  try {
    localStorage.setItem(key, data);
    localStorage.setItem(`${key}:meta`, JSON.stringify({ summary, savedAt: Date.now() }));
    return true;
  } catch {
    throw new Error('This browser has no room left to save. Free some space or sign in to save online.');
  }
}

// Every 5 minutes: the running Solo battle goes online, for signed-in players.
export async function autoSave(save) {
  if (!cloud()) return false;
  await api.call('putSave', { slot: AUTO, data: await pack(save), summary: summarize(save) });
  return true;
}
export async function dropAutoSave() {
  if (cloud()) await api.call('deleteSave', { slot: AUTO });
}

// ---- Rivals matches: the host's browser saves the whole match on the game
// server, so the same group can carry on after a lost connection or another day.
export async function saveMatch(code, save) {
  return api.call('putMatch', { code, data: await pack(save), summary: { minutes: save.summary?.minutes || 0, alive: save.players.map((p) => (p.alive ? 1 : 0)) } });
}
export async function loadMatch(code) {
  try {
    const { data } = await api.call('getMatch', { code });
    return await unpack(data);
  } catch (err) {
    // nothing saved yet, or a game server from before build 8
    if (err.code === 'not_found' || err.code === 'bad_request') return null;
    throw err;
  }
}
export async function listMatches() { return (await api.call('listMatches')).matches || []; }
export async function endMatch(code) { return api.call('endMatch', { code }); }

export async function loadSlot(slot) {
  if (cloud()) {
    const { data } = await api.call('getSave', { slot });
    return unpack(data);
  }
  let data = null;
  try { data = localStorage.getItem(localKey(api.player(), slot)); } catch { /* storage unavailable */ }
  return unpack(data);
}

export async function deleteSlot(slot) {
  if (cloud()) { await api.call('deleteSave', { slot }); return; }
  const key = localKey(api.player(), slot);
  try { localStorage.removeItem(key); localStorage.removeItem(`${key}:meta`); } catch { /* storage unavailable */ }
}

export function savedAgo(at) {
  const ago = Math.round((Date.now() - at) / 60000);
  return ago < 1 ? 'just now' : ago < 60 ? `${ago} min ago` : ago < 1440 ? `${Math.round(ago / 60)} h ago` : `${Math.round(ago / 1440)} days ago`;
}

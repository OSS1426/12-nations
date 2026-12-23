// Wins and leaderboards. A signed-in player's wins go to the game server,
// which ranks the best 12 of each mode by fastest win or fewest units lost.
// Every win is also kept on this device: without a game server, the
// leaderboard shows this device's wins.

import { api } from '../net/api.js';

const KEY = '12n-wins';
const MAX_LOCAL = 200;
export const BOARD_SIZE = 12;

export function localWins() {
  try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
}

// result: { mode: 'solo' | 'rivals', power, level, nationId, time (s), lost (units), code }
export async function recordWin(result) {
  const win = { ...result, time: Math.round(result.time), lost: Math.max(0, Math.round(result.lost)), at: Date.now(), name: api.player()?.nickname || '' };
  try {
    const list = localWins();
    list.push(win);
    localStorage.setItem(KEY, JSON.stringify(list.slice(-MAX_LOCAL)));
  } catch { /* storage unavailable */ }
  if (!api.signedIn() || win.time < 30) return { recorded: false };
  try { return await api.submitScore(result); } catch (err) { return { recorded: false, error: err.message }; }
}

// query: { mode, view: 'players' | 'nations' | 'rivals', sort: 'time' | 'lost', level }
export async function fetchBoard(query) {
  if (api.online()) return api.leaderboard(query);
  return localBoard(query);
}

// The same ranking as the server, over this device's wins.
export function localBoard({ mode = 'solo', view = 'players', sort = 'time', level = '' }) {
  const rows = localWins().filter((w) => w.mode === mode && (!level || mode !== 'solo' || w.level === level));
  const groups = new Map();
  for (const w of rows) {
    const k = view === 'nations' ? w.nationId : w.name || 'you';
    const g = groups.get(k) || { name: view === 'nations' ? '' : w.name, nationId: w.nationId, time: Infinity, lost: Infinity, wins: 0, level: '', you: view !== 'nations' };
    g.wins++;
    if (w.time < g.time) { g.time = w.time; g.level = w.level || ''; if (view !== 'nations') g.nationId = w.nationId; }
    if (w.lost < g.lost) g.lost = w.lost;
    groups.set(k, g);
  }
  const [a, b] = sort === 'lost' ? ['lost', 'time'] : ['time', 'lost'];
  const all = [...groups.values()].sort((x, y) => x[a] - y[a] || x[b] - y[b] || y.wins - x.wins).map((g, i) => ({ ...g, rank: i + 1 }));
  return { mode, view, sort, level, total: all.length, rows: all.slice(0, BOARD_SIZE), me: null, local: true };
}

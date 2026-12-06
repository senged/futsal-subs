// Local storage: IndexedDB with a localStorage mirror of the live game for crash safety.
import { BACKUP_APP, fromOldArtifact } from './migrate.js';

const DB = 'futsal-subs', VER = 1;
let dbp = null;
const idb = () => dbp || (dbp = new Promise((res, rej) => {
  if (!('indexedDB' in self)) return rej(new Error('no idb'));
  const r = indexedDB.open(DB, VER);
  r.onupgradeneeded = () => {
    const d = r.result;
    if (!d.objectStoreNames.contains('team')) d.createObjectStore('team');
    if (!d.objectStoreNames.contains('games')) d.createObjectStore('games', { keyPath: 'id' });
  };
  r.onsuccess = () => res(r.result);
  r.onerror = () => rej(r.error);
}));
const tx = async (store, mode, fn) => {
  const d = await idb();
  return new Promise((res, rej) => {
    const t = d.transaction(store, mode), s = t.objectStore(store);
    const out = fn(s);
    t.oncomplete = () => res(out && 'result' in out ? out.result : undefined);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
};
const LSK = { team: 'fs.team', games: 'fs.games', live: 'fs.live' };
const ls = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* full */ } },
};
let useLS = false;

export async function load() {
  let team = null, games = [];
  try {
    team = await tx('team', 'readonly', s => s.get('main'));
    games = (await tx('games', 'readonly', s => s.getAll())) || [];
  } catch {
    useLS = true;
    team = ls.get(LSK.team);
    games = ls.get(LSK.games) || [];
  }
  // a live-game mirror that is newer than the stored copy wins (crash between writes)
  const m = ls.get(LSK.live);
  if (m && m.id) {
    const i = games.findIndex(g => g.id === m.id);
    if (i < 0) games.push(m);
    else if ((m.updated || 0) > (games[i].updated || 0)) games[i] = m;
  }
  try { navigator.storage?.persist?.(); } catch { /* ignore */ }
  return { team, games, storage: useLS ? 'localStorage' : 'IndexedDB' };
}

export async function saveTeam(team) {
  if (useLS) return ls.set(LSK.team, team);
  try { await tx('team', 'readwrite', s => s.put(team, 'main')); } catch { useLS = true; ls.set(LSK.team, team); }
}
export async function saveGame(game, allGames) {
  game.updated = Date.now();
  ls.set(LSK.live, game);
  if (useLS) return ls.set(LSK.games, allGames);
  try { await tx('games', 'readwrite', s => s.put(game)); } catch { useLS = true; ls.set(LSK.games, allGames); }
}
export async function deleteGame(id, allGames) {
  const m = ls.get(LSK.live);
  if (m && m.id === id) localStorage.removeItem(LSK.live);
  if (useLS) return ls.set(LSK.games, allGames);
  await tx('games', 'readwrite', s => s.delete(id));
}

export function makeBackup(team, games) {
  return { app: BACKUP_APP, v: 1, exported: new Date().toISOString(), team, games };
}

// Accepts this app's backup or a dump from the old artifact.
export function parseBackup(text) {
  const d = JSON.parse(text);
  if (d.app === BACKUP_APP) return d;
  if (d.team && d.games && d.team.players) return fromOldArtifact(d);
  throw new Error('Not a backup file from this app.');
}

// Merge: players by id (keep existing details, add new), games by id (newer wins).
export function mergeBackup(team, games, b) {
  const t = team ? JSON.parse(JSON.stringify(team)) : { players: [], settings: {} };
  for (const p of b.team.players) if (!t.players.some(q => q.id === p.id)) t.players.push(p);
  if (!team || !team.players.length) t.settings = { ...(b.team.settings || {}) };
  const out = [...games];
  let added = 0;
  for (const g of b.games) {
    const i = out.findIndex(x => x.id === g.id);
    if (i < 0) { out.push(g); added++; }
    else if ((g.updated || 0) > (out[i].updated || 0)) out[i] = g;
  }
  return { team: t, games: out, added };
}

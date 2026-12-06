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
// Player matching by name: "Jonson" ~ "Johnson", "Milo" ~ "Milo K.", case and accents ignored.
const norm = s => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, '').trim();
function edits(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length];
}
export function sameName(a, b) {
  const x = norm(a).split(/\s+/), y = norm(b).split(/\s+/);
  if (!x[0] || !y[0]) return false;
  // last names must agree when both are given ("Milo K" vs "Milo Kane" ok, "Milo K" vs "Milo T" not)
  if (x[1] && y[1] && x[1][0] !== y[1][0]) return false;
  if (x[0] === y[0]) return true;
  const short = Math.min(x[0].length, y[0].length);
  return short >= 4 && edits(x[0], y[0]) <= (short >= 7 ? 2 : 1); // "Jonson" ~ "Johnson"
}
// Finds the one existing player that matches by name; null if none or more than one.
export function matchPlayer(players, name) {
  const exact = players.filter(q => norm(q.name) === norm(name));
  if (exact.length === 1) return exact[0];
  if (exact.length > 1) return null;
  const close = players.filter(q => sameName(q.name, name));
  return close.length === 1 ? close[0] : null;
}

// Rewrites player ids in a game (map: oldId -> newId).
export function remapGame(g, map) {
  const r = p => (p && map[p]) || p;
  g.avail = [...new Set((g.avail || []).map(r))];
  for (const k in g.gkPlan || {}) g.gkPlan[k] = r(g.gkPlan[k]);
  (g.pins || []).forEach(x => { x.out = r(x.out); x.in = r(x.in); });
  (g.events || []).forEach(e => {
    if (e.kind === 'line') { e.gk = r(e.gk); e.slots = e.slots.map(r); }
    else if (e.kind === 'goal') { e.scorer = r(e.scorer); e.assist = r(e.assist); }
    else if (e.kind === 'avail') e.p = r(e.p);
  });
  return g;
}

// Merges player `from` into player `into` across the team and all games.
export function mergePlayers(team, games, from, into) {
  const a = team.players.find(p => p.id === from), b = team.players.find(p => p.id === into);
  if (!a || !b || from === into) return [];
  b.pos = [...new Set([...(b.pos || []), ...(a.pos || [])])];
  b.gkOk = b.gkOk || a.gkOk;
  if (a.note && !(b.note || '').includes(a.note)) b.note = [b.note, a.note].filter(Boolean).join(' · ');
  if (a.active !== false) b.active = true;
  team.players = team.players.filter(p => p.id !== from);
  const changed = [];
  for (const g of games) {
    const before = JSON.stringify(g);
    remapGame(g, { [from]: into });
    if (JSON.stringify(g) !== before) changed.push(g);
  }
  return changed;
}

export function mergeBackup(team, games, b) {
  const t = team ? JSON.parse(JSON.stringify(team)) : { players: [], settings: {} };
  const map = {};
  for (const p of b.team.players) {
    if (t.players.some(q => q.id === p.id)) continue;
    const m = matchPlayer(t.players.filter(q => !Object.values(map).includes(q.id)), p.name);
    if (m) map[p.id] = m.id;
    else t.players.push(p);
  }
  if (!team || !team.players.length) t.settings = { ...(b.team.settings || {}) };
  const out = [...games];
  let added = 0, replaced = 0, restored = 0, skipped = 0;
  for (const g0 of b.games) {
    const g = Object.keys(map).length ? remapGame(JSON.parse(JSON.stringify(g0)), map) : g0;
    const i = out.findIndex(x => x.id === g.id);
    if (i < 0) { out.push(g); added++; }
    else if (out[i].deletedAt && !g.deletedAt) { out[i] = g; restored++; } // importing a deleted game brings it back
    else if ((g.updated || 0) > (out[i].updated || 0)) { out[i] = g; replaced++; }
    else skipped++;
  }
  return { team: t, games: out, added, replaced, restored, skipped, matched: Object.keys(map).length };
}

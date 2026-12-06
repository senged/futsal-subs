// App state, actions, clock and rendering.
import * as E from './engine.js';
import * as store from './store.js';
import { esc, mmss, clockLabel } from './ui/common.js';
import { live, actionBar } from './ui/live.js';
import { timeline } from './ui/timeline.js';
import { reportView, gamesView } from './ui/report.js';
import { teamView } from './ui/team.js';
import { sheet } from './ui/sheets.js';
import { simBar } from './ui/sim.js';

const VERSION = '2026.12.06-1';
const qs = new URLSearchParams(location.search);
// ?sim=1: a practice game in memory only. Nothing is saved: the real team and games are untouched.
const SIM = qs.has('sim');
const noop = () => {};
const DB = SIM ? { ...store, saveGame: noop, saveTeam: noop, deleteGame: noop } : store;
const LS = SIM ? { getItem: k => localStorage.getItem(k), setItem: noop, removeItem: noop } : localStorage;
const prefGet = k => { try { return localStorage.getItem(k); } catch { return null; } };
const prefSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };

const A = {
  team: { players: [], settings: {} }, games: [], gid: SIM ? null : localStorage.getItem('fs.gid'), tab: 'live',
  sel: null, sheet: null, speed: Math.max(1, +qs.get('speed') || 1), hview: prefGet('fs.hview') || 'lanes', sim: SIM ? { coach: 'plan', run: null } : null, toast: null, undo: [], confirm: null, storageKind: '', version: VERSION,
  importMsg: '', noteOpen: null, lastTouch: 0, updateReady: false, ready: false,
};
const $ = s => document.querySelector(s);
const copy = o => JSON.parse(JSON.stringify(o));
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const name = id => A.team.players.find(p => p.id === id)?.name || '?';
const cfg = () => E.cfg(A.team);

const kept = () => A.games.filter(g => !g.deletedAt);
function game() {
  const gs = kept();
  return gs.find(g => g.id === A.gid)
    || [...gs].filter(g => g.status !== 'done').sort((a, b) => b.seq - a.seq)[0]
    || [...gs].sort((a, b) => b.seq - a.seq)[0] || null;
}
function elapsed(g) {
  const c = cfg(), ck = g.clock || { half: 1, e: 0, s: null };
  const v = ck.e + (ck.s ? (Date.now() - ck.s) / 1000 * A.speed : 0);
  return Math.min(v, (ck.half || 1) * c.H);
}

// ---------- context for views ----------
function ctx() {
  const team = A.team, c = cfg(), g = game();
  const X = { A, team, c, g, name };
  if (!g) return X;
  const now = Math.floor(elapsed(g));
  const P = E.project(team, g, now, A.games);
  const L = P.R.L || (P.moves[0] && P.moves[0].kind === 'start' ? P.moves[0].after : null);
  const onc = L ? E.onCourtOf(L) : [];
  const ids = P.R.ids.filter(p => P.R.avail[p] || P.R.st[p].availSec > 0);
  const bench = ids.filter(p => !onc.includes(p) && P.R.avail[p]).sort((a, b) => (P.S.balance[a] ?? 0) - (P.S.balance[b] ?? 0));
  const order = [...onc.filter(p => ids.includes(p)), ...bench, ...ids.filter(p => !P.R.avail[p])];
  const HL = Object.fromEntries(E.health(P, now).map(r => [r.p, r]));
  return Object.assign(X, { now, P, L, order, HL, al: E.alerts(team, g, P) });
}

// ---------- saving / mutation ----------
function saveG(g) { DB.saveGame(g, A.games); }
// Undo history is kept per game in localStorage so it survives the app being closed.
const undoKey = id => 'fs.undo.' + id;
function loadUndo() {
  const g = game();
  try { A.undo = g ? JSON.parse(localStorage.getItem(undoKey(g.id)) || '[]') : []; } catch { A.undo = []; }
}
function saveUndo() {
  const g = game(); if (!g) return;
  for (let tries = 0; tries < 4; tries++) {
    try { LS.setItem(undoKey(g.id), JSON.stringify(A.undo)); return; }
    catch { A.undo.splice(0, Math.ceil(A.undo.length / 2)); } // storage full: keep the newest steps
  }
}
function saveT() { DB.saveTeam(A.team); }
function mut(fn, { noUndo = false } = {}) {
  const g = game();
  if (!g) return;
  if (!noUndo) { const s = copy(g); delete s.clock; A.undo.push(s); if (A.undo.length > 40) A.undo.shift(); saveUndo(); }
  fn(g);
  saveG(g);
  render();
}
const nextN = g => (g.n = (g.n || 0) + 1);

function logLine(g, L, t) {
  t = Math.round(t);
  const c = cfg();
  g.events = g.events || [];
  const ev = E.sortEv(g).filter(e => e.kind === 'line' && e.t <= t);
  const last = ev[ev.length - 1];
  const sameHalf = last && Math.floor(last.t / c.H) === Math.floor(t / c.H);
  let e;
  if (last && t - last.t <= 10 && sameHalf) {
    // two taps a few seconds apart are one change
    last.gk = L.gk; last.slots = [...L.slots]; e = last;
  } else {
    e = { id: uid('e'), n: nextN(g), t, kind: 'line', gk: L.gk, slots: [...L.slots] };
    g.events.push(e);
  }
  if (g.status === 'planned') g.status = 'live';
  g.holdUntil = null;
  // drop locks that this change fulfilled or made impossible
  const on = new Set(E.onCourtOf(L));
  g.pins = (g.pins || []).filter(p => !on.has(p.in) && on.has(p.out));
  return e;
}
function describe(before, after) {
  const b = new Set(E.onCourtOf(before)), a = E.onCourtOf(after);
  const inn = a.filter(p => !b.has(p)), out = [...b].filter(p => !a.includes(p));
  const parts = [];
  if (inn.length) parts.push(`${inn.map(name).join(', ')} in for ${out.map(name).join(', ')}`);
  if (before && after && before.gk !== after.gk) parts.push(`🧤 ${name(after.gk)}`);
  return parts.join(' · ') || 'Spots swapped';
}
function commit(L, X, label) {
  let ev;
  const before = X.L;
  mut(g => { ev = logLine(g, L, X.now); });
  const note = moveNote(before, L, X);
  toast(`${label || describe(before, L)} · ${clockLabel(ev.t, cfg())}${note ? ' · ' + note : ''}`, ev.id);
}
// Blunt check of a sub against health: a heads-up when it works against it, a ✓ when it fixes something.
function moveNote(before, after, X) {
  if (!before || !X.HL) return '';
  const c = cfg(), b = new Set(E.onCourtOf(before)), a = E.onCourtOf(after);
  const inn = a.filter(p => !b.has(p)), out = [...b].filter(p => !a.includes(p));
  const warn = [], good = [];
  for (const p of inn) {
    const r = X.HL[p]; if (!r) continue;
    if (r.restMin != null && r.restMin < c.minRestMin) warn.push(`${name(p)} only rested ${mmss(r.restMin * 60)}`);
    else if (r.diff >= 4) warn.push(`${name(p)} is already +${Math.round(r.diff)}`);
    else if (r.nowLv >= 2 || r.gameLv >= 2) good.push(`${name(p)} needed it`);
  }
  for (const p of out) {
    const r = X.HL[p]; if (!r) continue;
    if (r.where === 'field' && r.cur < 2) warn.push(`${name(p)} was only on ${mmss(r.cur * 60)}`);
    else if (r.gameLv >= 2) warn.push(`${name(p)} is ${Math.round(-r.diff)} behind`);
  }
  return warn.length ? '⚠ ' + warn.join(', ') : good.length ? '✓ ' + good.join(', ') : '';
}
function toast(text, evId) {
  A.toast = { text, evId, until: Date.now() + 8000 };
  render();
}

// ---------- clock ----------
function setE(g, e) {
  const c = cfg(), h = g.clock?.half || 1;
  g.clock = { half: h, e: E.clamp(e, (h - 1) * c.H, h * c.H), s: g.clock?.s ? Date.now() : null };
}
const parseClock = s => { const m = /^\s*(\d{1,2})(?:[:.](\d{1,2}))?\s*$/.exec(s || ''); return m ? +m[1] * 60 + (+m[2] || 0) : null; };
let wake = null;
async function wakeLock(on) {
  try {
    if (on && !wake && 'wakeLock' in navigator && document.visibilityState === 'visible') { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => (wake = null)); }
    if (!on && wake) { await wake.release(); wake = null; }
  } catch { wake = null; }
}

// ---------- actions ----------
const actions = {
  tab: d => { A.tab = d.v; A.sel = null; A.sheet = null; window.scrollTo(0, 0); },
  close: () => { A.sheet = null; A.confirm = null; },
  desel: () => { A.sel = null; },
  noop: () => {},
  sheet: d => {
    const g = game();
    if (d.v === 'editev') {
      const e = g.events.find(x => x.id === d.id);
      A.sheet = { type: 'editev', id: d.id, draft: e.kind === 'line' ? { gk: e.gk, slots: [...e.slots] } : {} };
    } else A.sheet = { type: d.v, id: d.id, i: d.i != null ? +d.i : undefined };
  },
  tap: (d, X) => {
    const p = d.p, L = X.L;
    if (!L || !A.sel || A.sel === p) { A.sel = A.sel === p ? null : p; if (A.sel) A.toast = null; return; }
    const a = A.sel;
    const where = q => !X.P.R.avail[q] ? 'away' : L.gk === q ? 'gk' : L.slots.includes(q) ? 'field' : 'bench';
    const wa = where(a), wb = where(p);
    if (wa === 'away' || wb === 'away' || (wa === 'bench' && wb === 'bench')) { A.sel = p; return; }
    const nl = { gk: L.gk, slots: [...L.slots] };
    const put = (q, v) => { if (nl.gk === q) nl.gk = v; else nl.slots = nl.slots.map(x => x === q ? v : x); };
    if (wa === 'bench' || wb === 'bench') {
      const bn = wa === 'bench' ? a : p, on = wa === 'bench' ? p : a;
      put(on, bn);
    } else {
      // both on court: swap spots (or goal)
      const ga = nl.gk === a, gb = nl.gk === p;
      const ia = nl.slots.indexOf(a), ib = nl.slots.indexOf(p);
      if (ga) { nl.gk = p; nl.slots[ib] = a; } else if (gb) { nl.gk = a; nl.slots[ia] = p; } else { nl.slots[ia] = p; nl.slots[ib] = a; }
    }
    A.sel = null;
    return commit(nl, X);
  },
  tapslot: (d, X) => {
    // fill an empty spot with the selected bench player
    if (!A.sel || !X.L) return;
    const nl = { gk: X.L.gk, slots: [...X.L.slots] };
    if (d.i === 'gk') nl.gk = A.sel; else nl.slots[+d.i] = A.sel;
    A.sel = null;
    return commit(nl, X);
  },
  togoal: (d, X) => {
    const p = A.sel, L = X.L;
    if (!p || !L) return;
    const nl = { gk: p, slots: L.slots.map(x => x === p ? L.gk : x) };
    A.sel = null;
    return commit(nl, X);
  },
  out: () => { A.sheet = { type: 'out', p: A.sel }; A.sel = null; },
  outrep: (d, X) => {
    const p = A.sheet.p, q = d.p, L = X.P.R.L;
    A.sheet = null;
    mut(g => {
      g.events.push({ id: uid('e'), n: nextN(g), t: X.now, kind: 'avail', p, on: false });
      if (L && E.onCourtOf(L).includes(p)) {
        const nl = { gk: L.gk === p ? (q || null) : L.gk, slots: L.slots.map(x => x === p ? (q || null) : x) };
        logLine(g, nl, X.now);
      }
    });
    toast(`${name(p)} out${q ? ', ' + name(q) + ' in' : ''}`);
  },
  back: (d, X) => {
    const p = A.sel; A.sel = null;
    mut(g => g.events.push({ id: uid('e'), n: nextN(g), t: X.now, kind: 'avail', p, on: true }));
  },
  arrive: (d, X) => {
    let id;
    mut(g => { id = uid('e'); g.events.push({ id, n: nextN(g), t: X.now, kind: 'avail', p: d.p, on: true }); });
    toast(`${X.name(d.p)} arrived · ${clockLabel(X.now, cfg())}`, id);
  },
  here: (d, X) => mut(g => {
    g.avail = (g.avail || []).includes(d.p) ? g.avail.filter(x => x !== d.p) : [...(g.avail || []), d.p];
    if (!(g.events || []).some(e => e.t > 0)) g.events = [];
  }),
  doit: (d, X) => {
    const m = X.P.moves[0];
    if (!m) return;
    if (m.kind === 'start') return commit(m.after, X, 'Starting five set');
    return commit(m.after, X);
  },
  laterfold: () => { A.laterOpen = !A.laterOpen; },
  later: (d, X) => { const m = X.P.moves[0]; if (m) mut(g => { g.holdUntil = Math.max(m.t, X.now) + 60; }, { noUndo: true }); },
  // do one swap (or the goalie change) from the plan, right now
  subone: (d, X) => {
    const i = +d.i, m = X.P.moves[i], L = X.P.R.L;
    if (!m || !L) return;
    const onc = E.onCourtOf(L);
    const benchOk = q => q && X.P.R.avail[q] && !onc.includes(q);
    const nl = { gk: L.gk, slots: [...L.slots] };
    let did;
    if (d.k === 'gk') {
      const to = m.gk.to, old = L.gk, k = L.slots.indexOf(to);
      if (k >= 0) { nl.gk = to; nl.slots[k] = old; }
      else if (benchOk(to)) {
        nl.gk = to;
        const v = m.swaps.find(s => s.viaGk);
        if (old && v && L.slots.includes(v.out)) nl.slots[L.slots.indexOf(v.out)] = old;
      } else return toast(`${name(to)} can't go in goal right now`);
      did = [m.swaps.find(s => s.viaGk)].filter(Boolean);
    } else {
      const s = m.swaps[+d.k];
      if (!s || !L.slots.includes(s.out) || !benchOk(s.in)) return toast('That swap no longer fits who is on court');
      nl.slots[L.slots.indexOf(s.out)] = s.in;
      did = [s];
    }
    const before = X.L;
    let ev;
    mut(g => {
      ev = logLine(g, nl, X.now);
      // the rest of this change stays due now, so doing kids one at a time doesn't push them back
      if (i === 0) {
        const rest = m.swaps.filter(s => !s.viaGk && !did.includes(s) && nl.slots.includes(s.out) && !E.onCourtOf(nl).includes(s.in));
        g.pins = (g.pins || []).filter(p => !rest.some(s => s.out === p.out || s.in === p.in));
        rest.forEach(s => g.pins.push({ id: uid('pin'), t: X.now, out: s.out, in: s.in, rest: true }));
      }
    });
    const note = moveNote(before, nl, X);
    toast(`${describe(before, nl)} · ${clockLabel(ev.t, cfg())}${note ? ' · ' + note : ''}`, ev.id);
  },
  editswap: (d, X) => {
    const i = +d.i, k = +d.k, m = X.P.moves[i], s = m && m.swaps[k];
    if (!s) return;
    A.sheet = { type: 'swap', i, t: m.t, orig: { out: s.out, in: s.in }, draft: { out: s.out, in: s.in } };
  },
  swout: d => { A.sheet.draft.out = d.p; },
  swin: d => { A.sheet.draft.in = d.p; },
  saveswap: (d, X) => {
    const s = A.sheet, t = Math.max(s.t, X.now), { out, in: inn } = s.draft;
    A.sheet = null;
    mut(g => {
      g.pins = (g.pins || []).filter(p => !(Math.abs(p.t - s.t) <= 60 && (p.out === s.orig.out || p.in === s.orig.in)) && p.out !== out && p.in !== inn);
      g.pins.push({ id: uid('pin'), t, out, in: inn });
    });
    toast(`Plan: ${name(inn)} for ${name(out)} 📌 · nobody moved yet`);
  },
  unpinswap: () => {
    const s = A.sheet; A.sheet = null;
    mut(g => { g.pins = (g.pins || []).filter(p => !(p.out === s.orig.out && p.in === s.orig.in)); });
    toast('Back to the suggested plan');
  },
  swapnow: (d, X) => {
    const s = A.sheet, L = X.P.R.L, { out, in: inn } = s.draft;
    A.sheet = null;
    if (!L || !L.slots.includes(out) || E.onCourtOf(L).includes(inn) || !X.P.R.avail[inn]) return toast('That swap no longer fits who is on court');
    const nl = { gk: L.gk, slots: L.slots.map(x => x === out ? inn : x) };
    const before = X.L;
    let ev;
    mut(g => { g.pins = (g.pins || []).filter(p => !(p.out === s.orig.out && p.in === s.orig.in)); ev = logLine(g, nl, X.now); });
    const note = moveNote(before, nl, X);
    toast(`${describe(before, nl)} · ${clockLabel(ev.t, cfg())}${note ? ' · ' + note : ''}`, ev.id);
  },
  clearpins: () => { A.sheet = null; mut(g => { g.pins = []; }); },
  setgk: d => { A.sheet = null; mut(g => { g.gkPlan = { ...(g.gkPlan || {}) }; if (d.p) g.gkPlan[d.i] = d.p; else delete g.gkPlan[d.i]; }); },
  goal: (d, X) => {
    let id;
    mut(g => { id = uid('e'); g.events.push({ id, n: nextN(g), t: X.now, kind: 'goal', side: d.v }); });
    if (d.v === 'us') A.sheet = { type: 'scorer', id };
    else toast(`Goal for them · ${clockLabel(X.now, cfg())}`, id);
  },
  setscorer: d => {
    const s = A.sheet, field = s.field || 'scorer';
    mut(g => { const e = g.events.find(x => x.id === s.id); if (e) e[field] = d.p || null; });
    A.sheet = field === 'scorer' && d.p && cfg().askAssist ? { type: 'scorer', id: s.id, field: 'assist' } : null;
  },
  scorermore: () => { A.sheet.more = true; },
  // goals added or fixed after the fact (Report tab)
  addgoal: (d, X) => {
    let id;
    const c = cfg(), t = Math.min(X.now, c.G);
    mut(g => { id = uid('e'); g.events.push({ id, n: nextN(g), t, kind: 'goal', side: d.v }); });
    A.sheet = { type: 'scorer', id };
  },
  themplus: (d, X) => {
    const t = Math.min(X.now, cfg().G);
    mut(g => g.events.push({ id: uid('e'), n: nextN(g), t, kind: 'goal', side: 'them' }));
  },
  themminus: () => mut(g => {
    const last = E.sortEv(g).filter(e => e.kind === 'goal' && e.side === 'them').pop();
    if (last) g.events = g.events.filter(e => e !== last);
  }),
  delgoal: d => {
    if (A.confirm !== 'ev' + d.id) { A.confirm = 'ev' + d.id; return; }
    A.confirm = null;
    mut(g => { g.events = g.events.filter(e => e.id !== d.id); });
  },
  goaltime: () => {
    const c = cfg(), v = parseClock($('#gt')?.value), h = +($('#gh')?.value || 1);
    if (v == null) return;
    const id = A.sheet.id;
    mut(g => { const e = g.events.find(x => x.id === id); if (e) e.t = Math.max((h - 1) * c.H, Math.min(h * c.H, h * c.H - v)); });
  },
  goalside: () => {
    const id = A.sheet.id;
    mut(g => { const e = g.events.find(x => x.id === id); if (e) { e.side = e.side === 'us' ? 'them' : 'us'; if (e.side === 'them') { e.scorer = null; e.assist = null; } } });
  },
  scorerassist: () => { A.sheet = { type: 'scorer', id: A.sheet.id, field: 'assist' }; },
  clock: (d, X) => mut(g => {
    const e = elapsed(g), h = g.clock?.half || 1;
    if (g.clock?.s) { g.clock = { half: h, e, s: null }; wakeLock(false); }
    else {
      if (!X.P.R.L && X.P.moves[0]?.kind === 'start') logLine(g, X.P.moves[0].after, e);
      g.clock = { half: h, e, s: Date.now() };
      g.status = 'live';
      wakeLock(true);
    }
  }, { noUndo: true }),
  adj: d => mut(g => setE(g, elapsed(g) - +d.v), { noUndo: true }),
  setclk: () => {
    const v = parseClock($('#clkin')?.value);
    if (v == null) return;
    A.sheet = null;
    mut(g => setE(g, (g.clock?.half || 1) * cfg().H - v), { noUndo: true });
    toast('Clock set');
  },
  sethalf: d => { A.sheet = null; mut(g => { g.clock = { half: +d.v, e: (+d.v - 1) * cfg().H, s: null }; }, { noUndo: true }); },
  half2: () => mut(g => { g.clock = { half: 2, e: cfg().H, s: null }; }, { noUndo: true }),
  finish: () => { mut(g => { g.clock = { ...(g.clock || {}), e: elapsed(g), s: null }; g.status = 'done'; }); wakeLock(false); A.sheet = { type: 'finished' }; },
  finishask: () => { if (A.confirm !== 'finish') { A.confirm = 'finish'; return; } A.confirm = null; actions.finish(); },
  reopen: () => mut(g => { g.status = 'live'; }),
  undo: () => {
    const u = A.undo.pop(), g = game();
    if (!u || !g) return;
    const ck = g.clock; Object.keys(g).forEach(k => delete g[k]); Object.assign(g, u, { clock: ck });
    saveG(g); saveUndo(); A.toast = null;
  },
  toastadj: d => {
    const id = A.toast?.evId; if (!id) return;
    mut(g => {
      const e = g.events.find(x => x.id === id); if (!e) return;
      const c = cfg(), hs = Math.floor(e.t / c.H) * c.H;
      const prev = E.sortEv(g).filter(x => x.kind === e.kind && x.id !== e.id && x.t < e.t).pop();
      e.t = Math.max(hs, prev ? prev.t + 1 : 0, e.t + +d.v);
    });
    const g = game(), e = g.events.find(x => x.id === id);
    if (e) A.toast = { ...A.toast, text: A.toast.text.replace(/ · \dH \d+:\d\d$/, '') + ' · ' + clockLabel(e.t, cfg()), until: Date.now() + 8000 };
  },
  toastundo: () => { A.toast = null; actions.undo(); },
  // log editing
  evtap: d => {
    // tap one kid, then another (or an empty spot) to swap places
    const dr = A.sheet.draft, c = cfg();
    const tv = $('#evt')?.value; if (tv != null) dr.time = tv;
    while (dr.slots.length < c.field) dr.slots.push(null);
    const where = p => dr.gk === p ? 'gk' : dr.slots.indexOf(p) >= 0 ? dr.slots.indexOf(p) : null;
    const put = (p, w) => { if (w === 'gk') dr.gk = p; else if (w != null) dr.slots[w] = p; };
    if (d.t != null) { // empty spot
      if (!dr.sel) return;
      const w = d.t === 'gk' ? 'gk' : +d.t;
      put(null, where(dr.sel)); put(dr.sel, w); dr.sel = null; return;
    }
    if (!dr.sel || dr.sel === d.p) { dr.sel = dr.sel === d.p ? null : d.p; return; }
    const a = dr.sel, b = d.p, wa = where(a), wb = where(b);
    put(b, wa); put(a, wb);
    if (wa == null && wb == null) { dr.sel = b; return; } // two bench kids: just move the selection
    dr.sel = null;
  },
  saveev: () => {
    const s = A.sheet, c = cfg();
    const v = parseClock($('#evt')?.value);
    const carry = $('#evcarry')?.checked;
    A.sheet = null;
    if (s.newT != null) {
      const h = s.newT >= c.H && c.halves > 1 ? 2 : 1;
      const t = v != null ? E.clamp(h * c.H - v, (h - 1) * c.H, h * c.H - 1) : s.newT;
      mut(g => g.events.push({ id: uid('e'), n: nextN(g), t, kind: 'line', gk: s.draft.gk, slots: [...s.draft.slots] }));
      return;
    }
    mut(g => {
      const e = g.events.find(x => x.id === s.id); if (!e) return;
      const h = e.t >= c.H && c.halves > 1 ? 2 : 1;
      if (e.kind === 'line') {
        const before = E.onCourtOf(e), after = [s.draft.gk, ...s.draft.slots].filter(Boolean);
        const rem = before.filter(p => !after.includes(p)), add = after.filter(p => !before.includes(p));
        if (carry && rem.length === 1 && add.length === 1) E.carryForward(g.events, e.t, rem[0], add[0]);
        e.gk = s.draft.gk; e.slots = [...s.draft.slots];
      }
      if (v != null) e.t = E.clamp(h * c.H - v, (h - 1) * c.H, h * c.H - (e.kind === 'line' && e.t === (h - 1) * c.H ? h * c.H : 1));
    });
  },
  // a sub that never got logged: pick the time, then the lineup from that moment on
  addline: () => { A.sheet = { type: 'addline' }; },
  addlinego: () => {
    const c = cfg(), v = parseClock($('#alt')?.value), h = +($('#alh')?.value || 1);
    if (v == null) return;
    const t = E.clamp(h * c.H - v, (h - 1) * c.H, h * c.H - 1);
    const prev = E.sortEv(game()).filter(e => e.kind === 'line' && e.t <= t).pop();
    A.sheet = { type: 'editev', id: null, newT: t, draft: prev ? { gk: prev.gk, slots: [...prev.slots] } : { gk: null, slots: [] } };
  },
  delev: d => {
    if (A.confirm !== 'ev' + d.id) { A.confirm = 'ev' + d.id; return; }
    A.confirm = null; A.sheet = null;
    mut(g => { g.events = g.events.filter(e => e.id !== d.id); });
  },
  // games
  open: d => { A.gid = d.id; LS.setItem('fs.gid', d.id); loadUndo(); A.tab = 'live'; },
  newgame: () => {
    const opp = $('#opp')?.value.trim(), date = $('#gdate')?.value || new Date().toISOString().slice(0, 10);
    const seq = Math.max(0, ...A.games.map(x => x.seq || 0)) + 1;
    const g = {
      id: uid('g'), seq, name: opp ? 'vs ' + opp : 'Game ' + seq, opp: opp || '', date, status: 'planned',
      avail: A.team.players.filter(p => p.active !== false).map(p => p.id), gkPlan: {}, pins: [], events: [], n: 0,
      clock: { half: 1, e: 0, s: null },
    };
    A.games.push(g); saveG(g);
    A.gid = g.id; LS.setItem('fs.gid', g.id); A.undo = []; saveUndo(); A.tab = 'live';
  },
  delgame: d => {
    if (A.confirm !== d.id) { A.confirm = d.id; return; }
    A.confirm = null;
    // soft delete: kept in "Recently deleted" for 30 days
    const g = A.games.find(x => x.id === d.id); if (!g) return;
    g.deletedAt = Date.now(); DB.saveGame(g, A.games);
    if (A.gid === d.id) { A.gid = null; loadUndo(); }
    toast(`Deleted ${g.name} · restore it from Recently deleted`);
  },
  restoregame: d => {
    const g = A.games.find(x => x.id === d.id); if (!g) return;
    delete g.deletedAt; DB.saveGame(g, A.games);
    toast(`Restored ${g.name}`);
  },
  share: async () => {
    const g = game(); if (!g) return;
    const text = E.shareText(A.team, g);
    try { if (navigator.share) await navigator.share({ text }); else { await navigator.clipboard.writeText(text); toast('Summary copied'); } }
    catch { /* cancelled */ }
  },
  backup: async () => {
    const data = JSON.stringify(store.makeBackup(A.team, A.games));
    const d0 = new Date(), p2 = x => String(x).padStart(2, '0');
    const fname = `futsal-backup-${d0.getFullYear()}-${p2(d0.getMonth() + 1)}-${p2(d0.getDate())}-${p2(d0.getHours())}${p2(d0.getMinutes())}.json`;
    const file = new File([data], fname, { type: 'application/json' });
    A.sheet = null;
    const done = () => { LS.setItem('fs.lastBackup', String(Date.now())); };
    try {
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file] }); done(); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    done();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file); a.download = fname; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  },
  dismisswarn: () => { A.warnDismissed = true; sessionStorage.setItem('fs.warnok', '1'); },
  reload: () => { navigator.serviceWorker?.getRegistration().then(r => r?.waiting?.postMessage('skip')); setTimeout(() => location.reload(), 300); },
  // team
  addp: () => {
    const v = $('#newp')?.value.trim(); if (!v) return;
    const id = uid('p');
    A.team.players.push({ id, name: v, pos: [], gkOk: false, rot: 2, note: '' });
    saveT();
    const g = game();
    if (g && g.status === 'planned') mut(x => { x.avail = [...(x.avail || []), id]; }, { noUndo: true });
    $('#newp').value = '';
  },
  pos: d => { const p = A.team.players.find(q => q.id === d.p); p.pos = (p.pos || []).includes(d.v) ? p.pos.filter(x => x !== d.v) : [...(p.pos || []), d.v]; saveT(); },
  gkok: d => { const p = A.team.players.find(q => q.id === d.p); p.gkOk = !p.gkOk; saveT(); },
  rot: d => { const p = A.team.players.find(q => q.id === d.p); p.rot = { 2: 3, 3: 1, 1: 2 }[p.rot || 2]; saveT(); },
  note: d => { A.noteOpen = A.noteOpen === d.p ? null : d.p; },
  archive: d => {
    if (A.confirm !== 'arch' + d.p) { A.confirm = 'arch' + d.p; return; }
    A.confirm = null;
    const p = A.team.players.find(q => q.id === d.p); p.active = false; saveT();
  },
  mergepick: () => { A.mergeSel = { open: true, from: $('#mfrom')?.value, into: $('#minto')?.value }; },
  mergep: d => {
    const k = 'merge' + d.from + d.into;
    if (A.confirm !== k) { A.confirm = k; return; }
    A.confirm = null;
    const from = A.team.players.find(p => p.id === d.from)?.name, into = A.team.players.find(p => p.id === d.into)?.name;
    const changed = store.mergePlayers(A.team, A.games, d.from, d.into);
    saveT(); changed.forEach(g => saveG(g));
    // undo stacks hold old ids; drop the ones for changed games
    changed.forEach(g => LS.removeItem(undoKey(g.id)));
    if (changed.some(g => g.id === A.gid)) A.undo = [];
    A.mergeSel = null;
    toast(`Merged ${from} into ${into}` + (changed.length ? ` · ${changed.length} game(s) updated` : ''));
  },
  unarchive: d => { const p = A.team.players.find(q => q.id === d.p); p.active = true; saveT(); },
  hview: d => { A.hview = d.v; prefSet('fs.hview', d.v); },
  // ---------- simulator ----------
  simspeed: d => {
    const g = game();
    if (g?.clock?.s) g.clock = { ...g.clock, e: elapsed(g), s: Date.now() };
    A.speed = +d.v;
  },
  simcoach: d => { A.sim.coach = d.v; },
  simnew: () => { A.sim.run = null; A.speed = 1; A.games = []; actions.newgame(); },
  // jump the clock to the next suggested change and stop there, so you can decide
  simjump: (d, X) => {
    A.sim.run = null;
    const g = X.g; if (!g || g.status === 'done') return;
    if (simHalfEnd(g)) return;
    if (!X.P.R.L) { actions.clock(d, X); }
    const P = ctx().P, m = P.moves.find(x => x.kind !== 'start');
    const now = elapsed(g);
    if (!m) { toast('No more changes planned'); return; }
    if (m.t <= now + 5) { toast('A change is due now'); return; }
    g.clock = { half: g.clock.half || 1, e: m.t, s: null };
    saveG(g);
    toast(`Jumped to ${clockLabel(m.t, cfg())} · change due`);
  },
  // auto-play fast, letting the chosen coach handle changes, until someone new needs a look
  simrun: (d, X) => {
    if (A.sim.run) { const sp = A.sim.run.prevSpeed; A.sim.run = null; pauseClock(); A.speed = sp || 1; return; }
    const g = X.g; if (!g || g.status === 'done') return;
    A.sim.run = { seen: new Set(Object.values(X.HL || {}).filter(r => r.lv >= 2).map(r => r.p)), prevSpeed: A.speed };
    actions.simspeed({ v: 60 });
  },
  demo: () => {
    const names = ['Ava', 'Ben', 'Cal', 'Dev', 'Eli', 'Finn', 'Gus', 'Hal'];
    A.team = { players: names.map((n, i) => ({ id: 'd' + i, name: n, pos: [['D'], ['W'], ['W'], ['P'], ['D', 'W'], ['W', 'P'], ['D'], ['W']][i], gkOk: i % 3 === 0, rot: 2, note: '' })), settings: {} };
    saveT();
    actions.newgame();
  },
};

function pauseClock() {
  const g = game();
  if (g?.clock?.s) { g.clock = { ...g.clock, e: elapsed(g), s: null }; saveG(g); }
}
// At the end of a half: start the next one (or stop at full time). True if it handled things.
function simHalfEnd(g) {
  const c = cfg(), h = g.clock?.half || 1;
  if (elapsed(g) < h * c.H) return false;
  if (h < c.halves) { g.clock = { half: h + 1, e: h * c.H, s: null }; saveG(g); toast('2nd half'); return false; }
  A.sim.run = null; toast('Full time'); return true;
}
const rnd = a => a[Math.floor(Math.random() * a.length)];
// One auto-play step: start the clock if needed, let the coach act on a due change, stop on a new concern.
function simStep() {
  const run = A.sim?.run, g = game();
  if (!run || !g) return;
  if (g.status === 'done' || simHalfEnd(g)) { A.sim.run = null; render(); return; }
  let X = ctx();
  if (!g.clock?.s) { actions.clock({}, X); X = ctx(); }
  const m = X.P.moves[0];
  if (m && m.kind !== 'start' && (m.due || m.t <= X.now + 5)) {
    const coach = A.sim.coach, L = X.P.R.L;
    const goalieOnly = m.kind === 'half' || (m.gk && m.gk.to);
    if (coach === 'ignore' && m.gk && m.gk.to && L) {
      // only the goalie turn: the new goalie swaps places with the old one (or the old one sits)
      const nl = { gk: m.gk.to, slots: L.slots.map(p => p === m.gk.to ? L.gk : p) };
      commit(nl, X);
    } else if (coach === 'plan' || (coach === 'ignore' && m.kind === 'half') || (coach === 'off' && (goalieOnly || Math.random() > 0.4))) commit(m.after, X);
    else if (coach === 'off' && L) {
      // a coach's own call: a random bench kid for a random court kid, keeping a favourite on
      const onc = E.onCourtOf(L), bench = X.P.R.ids.filter(p => X.P.R.avail[p] && !onc.includes(p));
      const fav = [...L.slots].filter(Boolean).sort((x, y) => (X.HL[y]?.diff ?? 0) - (X.HL[x]?.diff ?? 0))[0], outs = L.slots.filter(p => p && p !== fav);
      if (bench.length && outs.length) { const o = rnd(outs), i = rnd(bench); commit({ gk: L.gk, slots: L.slots.map(p => p === o ? i : p) }, X); }
      mut(gg => { gg.holdUntil = X.now + 60 * cfg().rhythmMin; }, { noUndo: true });
    } else mut(gg => { gg.holdUntil = Math.max(m.t, X.now) + 60; }, { noUndo: true });
    X = ctx();
  }
  const flagged = Object.values(X.HL).filter(r => r.lv >= 2);
  const fresh = flagged.filter(r => !run.seen.has(r.p));
  run.seen = new Set(flagged.map(r => r.p));
  if (fresh.length) {
    A.sim.run = null; pauseClock(); A.speed = run.prevSpeed || 1;
    toast(`Paused: ${fresh.map(r => `${name(r.p)} — ${r.tag}`).join(' · ')}`);
    return;
  }
  render();
}
if (SIM) setInterval(simStep, 250);

// ---------- events ----------
document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-act]');
  if (!b || b.disabled) return;
  A.lastTouch = Date.now();
  const d = b.dataset, a = d.act;
  if (!['delgame', 'delev', 'delgoal', 'archive', 'mergep', 'finishask'].includes(a)) A.confirm = null;
  const f = actions[a];
  if (!f) return;
  const r = f(d, ctx());
  if (r && r.then) r.then(() => render()); else render();
});
document.addEventListener('change', ev => {
  const t = ev.target, d = t.dataset, c = d.ch;
  if (!c) return;
  A.lastTouch = Date.now();
  if (c === 'gmeta') { const g = game(); if (g && (d.k !== 'name' || t.value.trim())) { g[d.k] = t.value.trim(); saveG(g); } }
  if (c === 'pname') { const p = A.team.players.find(q => q.id === d.p); if (t.value.trim()) p.name = t.value.trim(); saveT(); }
  if (c === 'note') { const p = A.team.players.find(q => q.id === d.p); p.note = t.value.trim(); saveT(); }
  if (c === 'set') {
    A.team.settings = { ...(A.team.settings || {}) };
    const v = +t.value;
    if (Number.isFinite(v)) A.team.settings[d.k] = v;
    saveT();
  }
  if (c === 'setb') { A.team.settings = { ...(A.team.settings || {}), [d.k]: t.checked }; saveT(); }
  if (c === 'import') {
    const f = t.files[0]; if (!f) return;
    f.text().then(txt => {
      try {
        const b = store.parseBackup(txt);
        const m = store.mergeBackup(A.team, A.games, b);
        A.team = m.team; A.games = m.games;
        saveT(); A.games.forEach(g => DB.saveGame(g, A.games));
        A.importMsg = 'Imported: ' + [m.added && `${m.added} new game(s)`, m.restored && `${m.restored} deleted game(s) restored`, m.replaced && `${m.replaced} game(s) updated`, m.skipped && `${m.skipped} game(s) already up to date (kept yours)`, `${b.team.players.length - m.matched} new player(s)`, m.matched && `${m.matched} matched to existing names`].filter(Boolean).join(', ') + '.';
      } catch (e) { A.importMsg = 'Could not import: ' + e.message; }
      render();
    });
    return;
  }
  render();
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.id === 'clkin') actions.setclk(); if (e.key === 'Enter' && e.target.id === 'newp') { actions.addp(); render(); } });
document.addEventListener('pointerdown', () => { A.lastTouch = Date.now(); }, { passive: true });
document.addEventListener('visibilitychange', () => {
  const g = game();
  if (document.visibilityState === 'visible') { if (g?.clock?.s) wakeLock(true); render(); }
});

// ---------- render ----------
function render() {
  if (!A.ready) return;
  const X = ctx(), g = X.g;
  const keep = {};
  ['opp', 'gdate', 'newp', 'clkin', 'evt'].forEach(i => { const el = document.getElementById(i); if (el) keep[i] = el.value; });
  let tab = A.tab;
  if (!A.team.players.length && tab !== 'team') tab = 'team';
  if (!g && (tab === 'live' || tab === 'timeline' || tab === 'report')) tab = A.team.players.length ? 'games' : 'team';
  const tabs = [['live', 'Live'], ['timeline', 'Timeline'], ['report', 'Report'], ['games', 'Games'], ['team', 'Team']];
  $('#nav').innerHTML = tabs.map(([v, l]) => `<button class="${tab === v ? 'sel' : ''}" data-act="tab" data-v="${v}">${l}</button>`).join('');
  $('#top').innerHTML = `${g ? `<button class="gname" data-act="tab" data-v="games">${esc(g.name)} <span class="mut">${esc(g.date || '')}${g.status === 'done' ? ' · final' : ''}</span></button>` : '<b>Futsal subs</b>'}${A.updateReady && !(g && g.clock?.s) ? '<button class="small" data-act="reload">Update ready ↻</button>' : ''}`;
  let main = '';
  if (tab === 'team') main = teamView(X);
  else if (tab === 'games') main = gamesView(X);
  else if (tab === 'timeline') main = timeline(X);
  else if (tab === 'report') main = reportView(X);
  else main = live(X);
  $('#app').innerHTML = (SIM ? simBar(A) : '') + banners(tab, g) + main;
  $('#abar').innerHTML = tab === 'live' && g ? actionBar(X) : '';
  $('#sheet').innerHTML = g || A.sheet?.type === 'update' ? sheet(X) : '';
  const t = A.toast && A.toast.until > Date.now() && !A.sel ? A.toast : null;
  $('#toast').innerHTML = t ? `<div class="toastin"><span>${esc(t.text)}</span>${t.evId ? `<span class="row"><button data-act="toastadj" data-v="-15">−15s</button><button data-act="toastadj" data-v="-30">−30s</button><button data-act="toastadj" data-v="-60">−1m</button><button data-act="toastundo">Undo</button></span>` : ''}</div>` : '';
  document.body.classList.toggle('has-abar', !!A.sel && tab === 'live');
  for (const i in keep) { const el = document.getElementById(i); if (el) el.value = keep[i]; }
  if (A.sheet?.type === 'setclock') setTimeout(() => $('#clkin')?.focus(), 50);
}

// ---------- safety banners ----------
const standalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;
const touchDevice = () => matchMedia('(pointer: coarse)').matches;
function unbackedGames() {
  const last = +localStorage.getItem('fs.lastBackup') || 0;
  return kept().filter(g => g.status === 'done' && (g.updated || 0) > last).length;
}
function banners(tab, g) {
  let h = '';
  if (!standalone() && touchDevice() && !A.warnDismissed && !qs.has('nowarn')) {
    h += `<div class="banner bad"><div><b>You're in a browser tab, not the Futsal Subs app.</b> Games saved in the app don't show up here, and games you start here won't show up there. Open <b>Futsal Subs from your Home Screen icon</b>. First time? Tap Share → Add to Home Screen.</div>
      <button class="small" data-act="dismisswarn">Use this tab anyway</button></div>`;
  }
  const running = g && g.clock && g.clock.s;
  const n = unbackedGames();
  if (n && !running && tab !== 'timeline') {
    h += `<div class="banner warn"><span>${n} finished game${n > 1 ? 's' : ''} not backed up</span><button class="small pri" data-act="backup">Save backup</button></div>`;
  }
  return h;
}

// ---------- tick ----------
let lastFull = 0;
setInterval(() => {
  if (!A.ready) return;
  const g = game();
  if (A.toast && A.toast.until <= Date.now()) { A.toast = null; $('#toast').innerHTML = ''; }
  if (!g || !g.clock?.s) return;
  const c = cfg(), now = elapsed(g), h = g.clock.half || 1;
  if (now >= h * c.H) { g.clock = { half: h, e: h * c.H, s: null }; saveG(g); wakeLock(false); render(); return; }
  const el = $('#clk'); if (el) el.textContent = mmss(h * c.H - now);
  let stale = false;
  document.querySelectorAll('[data-since]').forEach(x => { x.textContent = mmss(now - +x.dataset.since); });
  document.querySelectorAll('[data-until]').forEach(x => { const u = +x.dataset.until; if (u <= now) stale = true; else x.textContent = 'in ' + mmss(u - now); });
  const idle = Date.now() - A.lastTouch > 2000 && !A.sheet && !['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName);
  if (idle && (stale || Date.now() - lastFull > 5000 / Math.min(A.speed, 5))) { lastFull = Date.now(); render(); }
}, 1000);

// ---------- boot ----------
async function boot() {
  const d = await store.load();
  A.team = d.team || { players: [], settings: {} };
  A.games = d.games || [];
  A.storageKind = d.storage;
  const cutoff = Date.now() - 30 * 864e5;
  for (const g of A.games.filter(x => x.deletedAt && x.deletedAt < cutoff)) {
    A.games = A.games.filter(x => x.id !== g.id);
    DB.deleteGame(g.id, A.games);
    LS.removeItem(undoKey(g.id));
  }
  if (SIM) {
    // practice copy of the roster; real games stay out so nothing can be changed by mistake
    A.team = copy(A.team); A.games = [];
    if (!A.team.players.length) { A.ready = true; actions.demo(); } else actions.newgame();
    A.ready = false;
    game().name = 'Sim game';
  }
  if (!kept().some(g => g.id === A.gid)) A.gid = null;
  A.warnDismissed = sessionStorage.getItem('fs.warnok') === '1';
  loadUndo();
  A.ready = true;
  if (!A.team.players.length) A.tab = 'team';
  render();
  const g = game();
  if (g?.clock?.s) wakeLock(true);
  if ('serviceWorker' in navigator && location.protocol !== 'file:' && !qs.has('nosw')) {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      const flag = w => w && w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) { A.updateReady = true; render(); } });
      if (reg.waiting && navigator.serviceWorker.controller) { A.updateReady = true; render(); }
      reg.addEventListener('updatefound', () => flag(reg.installing));
    } catch { /* offline first load or unsupported */ }
  }
}
boot();
window.__A = A; // debugging in the browser console

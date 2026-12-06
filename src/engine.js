// Pure game logic: replay the log, fairness, and the rolling suggestion queue.
// No DOM, no storage. Times are game seconds from kickoff (half 2 starts at H).

export const DEFAULTS = {
  onCourt: 5,        // players on court including the goalie
  halfMin: 24,
  halves: 2,
  gkWeight: 0.6,     // a goalie minute counts this much toward fair share
  floorPct: 0.75,    // minimum minutes = this share of an even split of today's court time
  rhythmMin: 4,      // suggested minutes between changes
  maxSwaps: 2,       // swaps per change (more allowed at half start)
  maxSitMin: 5,      // amber badge for sitting this long
  maxStintMin: 6,    // amber badge for being on this long
  minRestMin: 1.5,   // do not suggest re-entry sooner than this
  gkSegs: 2,         // goalie segments per half
  closingMin: 3,     // "end of half" window for the rotation preference
  carry: true,       // carry part of past shortfalls into the next game
  askAssist: false,
  showPM: false,
};

// Hidden rotation preference. 3 = most, 1 = least. Kept deliberately small.
export const ROT_W = { 3: 1.07, 2: 1, 1: 0.93 };
const rotOf = p => (p && p.rot) || 2;

export const POS = ['D', 'W', 'P'];
export function slotNames(onCourt) {
  if (onCourt === 5) return ['Def', 'Left', 'Right', 'Pivot'];
  return Array.from({ length: onCourt - 1 }, (_, i) => 'F' + (i + 1));
}
const slotPos = (onCourt, i) => onCourt === 5 ? ['D', 'W', 'W', 'P'][i] : null;

export function cfg(team) {
  const s = { ...DEFAULTS, ...((team && team.settings) || {}) };
  const H = Math.round(s.halfMin * 60);
  return { ...s, H, G: H * s.halves, field: s.onCourt - 1, segLen: H / s.gkSegs };
}

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// The score is every goal logged for the game, wherever the clock happens to be.
export const scoreOf = g => {
  const s = { us: 0, them: 0 };
  for (const e of (g && g.events) || []) if (e.kind === 'goal' && s[e.side] != null) s[e.side]++;
  return s;
};
export const sortEv = g => [...((g && g.events) || [])].sort((a, b) => a.t - b.t || (a.n || 0) - (b.n || 0));
export const onCourtOf = L => L ? [L.gk, ...L.slots].filter(Boolean) : [];

// ---------- Replay ----------
// Walks the log up to `upto` and returns the lineup, per-player stats and segments.
export function replay(team, game, upto) {
  const c = cfg(team);
  const ids = team.players.map(p => p.id);
  const here = new Set(game.avail || ids);
  const avail = {};
  ids.forEach(p => (avail[p] = here.has(p)));
  let L = null;
  let lastChange = null, gkSince = null;
  const score = { us: 0, them: 0 };
  const goals = [];
  const st = {};
  ids.forEach(p => (st[p] = {
    field: 0, gk: 0, bench: 0, availSec: 0, stints: 0, pos: {},
    state: avail[p] ? 'bench' : 'away', since: 0, lastOff: null, segs: [],
    goals: 0, assists: 0, pm: 0,
  }));
  const stateOf = p => {
    if (!avail[p]) return 'away';
    if (L) { if (L.gk === p) return 'gk'; if (L.slots.includes(p)) return 'field'; }
    return 'bench';
  };
  let t = 0;
  const adv = t1 => {
    if (t1 <= t) return;
    const d = t1 - t;
    for (const p of ids) {
      const x = st[p], s = x.state;
      const slot = s === 'field' ? L.slots.indexOf(p) : -1;
      if (s !== 'away') {
        x.availSec += d;
        if (s === 'field') { x.field += d; x.pos[slot] = (x.pos[slot] || 0) + d; }
        else if (s === 'gk') x.gk += d;
        else x.bench += d;
      }
      const last = x.segs[x.segs.length - 1];
      if (last && last.s === s && last.b === t && last.slot === slot) last.b = t1;
      else x.segs.push({ a: t, b: t1, s, slot });
    }
    t = t1;
  };
  const restate = () => {
    for (const p of ids) {
      const x = st[p], s = stateOf(p);
      if (s !== x.state) {
        if (x.state === 'field' || x.state === 'gk') x.lastOff = t;
        if (s === 'field' && x.state !== 'field') x.stints++;
        // the clock restarts on every change: goal time is not tiring, so a goalie
        // moving out to the court starts fresh legs
        x.since = t;
        x.state = s;
      }
    }
  };
  for (const e of sortEv(game)) {
    if (e.t > upto) break;
    adv(e.t);
    if (e.kind === 'line') {
      const slots = Array.from({ length: c.field }, (_, i) => (e.slots || [])[i] || null);
      if (!L || L.gk !== (e.gk || null)) gkSince = e.t;
      L = { gk: e.gk || null, slots };
      lastChange = e.t;
    } else if (e.kind === 'avail') {
      avail[e.p] = !!e.on;
    } else if (e.kind === 'goal') {
      score[e.side]++;
      goals.push({ ...e });
      if (e.side === 'us') {
        if (e.scorer && st[e.scorer]) st[e.scorer].goals++;
        if (e.assist && st[e.assist]) st[e.assist].assists++;
      }
      onCourtOf(L).forEach(p => { if (st[p]) st[p].pm += e.side === 'us' ? 1 : -1; });
    }
    restate();
  }
  adv(upto);
  return { L, st, avail, score, goals, lastChange, gkSince, now: upto, ids, c };
}

// ---------- Fairness ----------
const credit = (x, c) => x.field + c.gkWeight * x.gk;
export const creditOf = credit;

// Per-player shares. weighted=false gives the plain even share used in reports.
export function shares(team, game, R, carry, weighted = true, final = false) {
  const c = R.c, G = final ? R.now : c.G, now = R.now;
  const ids = R.ids.filter(p => R.st[p].availSec > 0 || R.avail[p]);
  const projAvail = {}, w = {};
  ids.forEach(p => {
    projAvail[p] = R.st[p].availSec + (R.avail[p] ? Math.max(0, G - now) : 0);
    const pl = team.players.find(q => q.id === p);
    w[p] = (weighted ? ROT_W[rotOf(pl)] : 1) * projAvail[p] / (G || 1);
  });
  const cap = (c.field + c.gkWeight) * G;
  const sw = ids.reduce((a, p) => a + w[p], 0) || 1;
  const target = {};
  ids.forEach(p => (target[p] = cap * w[p] / sw));
  if (carry && weighted) {
    const adj = {};
    ids.forEach(p => (adj[p] = carry[p] || 0));
    const mean = ids.reduce((a, p) => a + adj[p], 0) / (ids.length || 1);
    ids.forEach(p => (target[p] += adj[p] - mean));
  }
  ids.forEach(p => (target[p] = clamp(target[p], 0, projAvail[p])));
  // even split of real court minutes among the kids here (late arrivals prorated),
  // and the minimum as a share of it
  const sa = ids.reduce((a, p) => a + projAvail[p], 0) || 1;
  const even = {}, floor = {}, evenCredit = {};
  ids.forEach(p => {
    even[p] = Math.min(projAvail[p], c.onCourt * G * projAvail[p] / sa);
    floor[p] = c.floorPct * even[p];
    // even share in credit (goal minutes count gkWeight), with no hidden weighting
    evenCredit[p] = Math.min(projAvail[p], cap * projAvail[p] / sa);
  });
  const accrued = {}, balance = {};
  ids.forEach(p => {
    accrued[p] = projAvail[p] ? target[p] * R.st[p].availSec / projAvail[p] : 0;
    balance[p] = credit(R.st[p], c) - accrued[p];
  });
  return { ids, target, accrued, balance, projAvail, cap, even, floor, evenCredit };
}

// ---------- Season ----------
export function season(team, games, exceptId) {
  const r = {};
  const done = games.filter(g => g.status === 'done' && !g.deletedAt && g.id !== exceptId).sort((a, b) => (a.date || '').localeCompare(b.date || '') || a.seq - b.seq);
  for (const g of done) {
    const c = cfg(team);
    const R = replay(team, g, gameEnd(g, c));
    const even = shares(team, g, R, null, false, true);
    const wt = shares(team, g, R, null, true, true);
    for (const p of even.ids) {
      const x = R.st[p];
      if (!x.availSec) continue;
      const s = r[p] || (r[p] = { games: 0, sec: 0, field: 0, gk: 0, availSec: 0, vsEven: 0, debt: [], goals: 0 });
      s.games++; s.sec += x.field + x.gk; s.field += x.field; s.gk += x.gk; s.availSec += x.availSec; s.goals += x.goals;
      s.vsEven += credit(x, c) - even.target[p];
      s.debt.push(wt.target[p] - credit(x, c));
    }
  }
  return r;
}
export function carryFrom(team, se) {
  const c = cfg(team), out = {};
  if (!c.carry) return out;
  for (const p in se) {
    const recent = se[p].debt.slice(-3);
    out[p] = clamp(recent.reduce((a, b) => a + b, 0) * 0.5, -180, 180);
  }
  return out;
}

// ---------- Goalie plan ----------
const segOf = (c, t) => Math.min(c.gkSegs * c.halves - 1, Math.floor(t / c.segLen));
export { segOf };

// Goalie for every segment: the pinned one if available, else an automatic pick.
export function goaliePlan(team, game, R, se) {
  const c = R.c, n = c.gkSegs * c.halves, plan = [], auto = [];
  const nowSeg = segOf(c, R.now);
  const used = {};
  R.ids.forEach(p => (used[p] = (se[p]?.gk || 0) + R.st[p].gk));
  const willing = R.ids.filter(p => R.avail[p] && team.players.find(q => q.id === p)?.gkOk);
  for (let s = 0; s < n; s++) {
    const pin = (game.gkPlan || {})[s];
    let p = null, isAuto = false;
    const started = R.L && R.L.gk && R.now > 0;
    if (s < nowSeg) { p = null; }
    // reality wins in the current segment, except right at its start when a change is due
    else if (s === nowSeg && started && (R.gkSince >= s * c.segLen || R.now - s * c.segLen > 90)) p = R.L.gk;
    else if (pin && R.avail[pin]) p = pin;
    else {
      const pool = willing.length ? willing : R.ids.filter(q => R.avail[q]);
      const prev = s > 0 ? plan[s - 1] || (R.L && R.L.gk) : null;
      // rotate: least goalie time so far, not the goalie of the previous segment
      p = [...pool].sort((a, b) => (a === prev) - (b === prev) || used[a] - used[b])[0] || null;
      isAuto = true;
    }
    plan[s] = p; auto[s] = isAuto;
    if (p) used[p] += c.segLen;
  }
  return { plan, auto };
}

// ---------- Suggestion queue ----------
// Simulates forward from now and returns upcoming moves plus a full projection.
export function project(team, game, now, games = []) {
  const R = replay(team, game, now);
  const c = R.c, G = c.G, H = c.H;
  const se = season(team, games, game.id);
  const carry = carryFrom(team, se);
  const S = shares(team, game, R, carry, true);
  const gp = goaliePlan(team, game, R, se);
  const pl = id => team.players.find(q => q.id === id);
  const rot = id => rotOf(pl(id));

  // simulation state
  const sim = {};
  R.ids.forEach(p => {
    const x = R.st[p];
    sim[p] = { field: x.field, gk: x.gk, availSec: x.availSec, state: x.state, since: x.since, lastOff: x.lastOff, segs: [] };
  });
  let L = R.L ? { gk: R.L.gk, slots: [...R.L.slots] } : null;
  let t = now;
  const avail = p => R.avail[p];
  const stOf = p => !avail(p) ? 'away' : L && L.gk === p ? 'gk' : L && L.slots.includes(p) ? 'field' : 'bench';
  const adv = t1 => {
    if (t1 <= t) return;
    const d = t1 - t;
    for (const p of R.ids) {
      const s = stOf(p), x = sim[p];
      if (s === 'away') continue;
      x.availSec += d;
      if (s === 'field') x.field += d; else if (s === 'gk') x.gk += d;
      const slot = s === 'field' ? L.slots.indexOf(p) : -1;
      const last = x.segs[x.segs.length - 1];
      if (last && last.s === s && last.b === t && last.slot === slot) last.b = t1;
      else x.segs.push({ a: t, b: t1, s, slot });
    }
    t = t1;
  };
  const restate = () => {
    for (const p of R.ids) {
      const x = sim[p], s = stOf(p);
      if (s !== x.state) {
        const onB = x.state === 'field' || x.state === 'gk', onN = s === 'field' || s === 'gk';
        if (onB && !onN) x.lastOff = t;
        x.since = t; // goal is not tiring: out of goal starts a fresh stint
        x.state = s;
      }
    }
  };
  const def = (p, tc) => {
    const pa = S.projAvail[p];
    const acc = pa ? S.target[p] * sim[p].availSec / pa : 0;
    return (acc - (sim[p].field + c.gkWeight * sim[p].gk)) / 60; // minutes owed
  };
  const floorBoost = (p, tc) => {
    const tot = sim[p].field + sim[p].gk;
    return ((S.floor[p] || 0) - tot) > 0.6 * (G - tc) ? 4 : 0;
  };
  const hsOf = tc => Math.min(c.halves - 1, Math.floor(tc / H)) * H;
  const sinceEff = (p, tc) => Math.max(sim[p].since, hsOf(tc));
  // the last change of a half picks who finishes it, even when it falls a bit before the closing window
  const closing = tc => (hsOf(tc) + H) - tc <= Math.max(c.closingMin * 60, c.rhythmMin * 60 + 45);
  const inS = (p, tc, kind) => {
    const sit = kind === 'start' ? 0 : (tc - sinceEff(p, tc)) / 60;
    let s = def(p, tc) + Math.min(2.5, 0.35 * sit) + (rot(p) - 2) * 0.25 + floorBoost(p, tc);
    if ((closing(tc) || kind === 'start') && rot(p) === 3) s += 1.5;
    if (kind === 'start' && rot(p) === 1) s -= 0.5;
    if (kind === 'start') s += (carry[p] || 0) / 60; // owed from past games
    const rested = sim[p].lastOff == null ? Infinity : tc - sim[p].lastOff;
    if (kind === 'sub' && rested < c.minRestMin * 60 && sim[p].lastOff >= hsOf(tc)) s -= 50;
    return s;
  };
  const outS = (p, tc, kind) => {
    const stint = kind === 'start' ? 0 : (tc - sinceEff(p, tc)) / 60;
    let s = -def(p, tc) + Math.min(2.5, 0.4 * Math.max(0, stint - c.rhythmMin)) - (rot(p) - 2) * 0.25 - floorBoost(p, tc);
    if (closing(tc) && rot(p) === 3) s -= 1.5;
    return s;
  };
  const fit = (p, slot) => {
    const want = slotPos(c.onCourt, slot), has = pl(p)?.pos || [];
    return !want || !has.length ? 0 : has.includes(want) ? 0.3 : -0.1;
  };

  // pins: [{id,t,out,in}]
  const pins = (game.pins || []).filter(x => x.t >= now - 300);
  const usedPins = new Set();
  const moves = [];

  const bench = () => R.ids.filter(p => avail(p) && stOf(p) === 'bench');
  const fieldPl = () => L.slots.filter(p => p && avail(p));

  // Builds the move at tc. kind: 'start' | 'half' | 'sub'
  const decide = (tc, kind, pinOnly = false) => {
    const before = L ? { gk: L.gk, slots: [...L.slots] } : null;
    const swaps = [];
    let gkMove = null;
    const wantGk = gp.plan[segOf(c, tc)];
    if (kind === 'start' && !L) {
      const gk = wantGk && avail(wantGk) ? wantGk : null;
      const pool = R.ids.filter(p => avail(p) && p !== gk).sort((a, b) => inS(b, tc, 'start') - inS(a, tc, 'start'));
      const chosen = pool.slice(0, c.field);
      // place by position fit
      const slots = Array(c.field).fill(null);
      const order = [...chosen];
      for (let i = 0; i < c.field; i++) {
        if (!order.length) break;
        order.sort((a, b) => fit(b, i) - fit(a, i));
        slots[i] = order.shift();
      }
      L = { gk, slots };
      return { t: tc, kind, before: null, after: { gk, slots: [...slots] }, swaps: [], gk: gk ? { from: null, to: gk } : null };
    }
    // goalie change
    if (wantGk && avail(wantGk) && L.gk !== wantGk) {
      const old = L.gk;
      const k = L.slots.indexOf(wantGk);
      if (k >= 0) { L.slots[k] = old; L.gk = wantGk; gkMove = { from: old, to: wantGk, swapSlot: k }; }
      else {
        L.gk = wantGk;
        gkMove = { from: old, to: wantGk };
        if (old) {
          // old goalie goes to the field if that helps, else to the bench
          const f = fieldPl().map(p => [p, outS(p, tc, kind)]).sort((a, b) => b[1] - a[1])[0];
          if (f && inS(old, tc, 'half') + f[1] > 0) {
            const slot = L.slots.indexOf(f[0]);
            L.slots[slot] = old;
            swaps.push({ out: f[0], in: old, slot, viaGk: true });
          }
        }
      }
    }
    // pinned swaps due by now
    for (const pin of pins) {
      if (usedPins.has(pin.id) || pin.t > tc + 60) continue;
      const slot = L.slots.indexOf(pin.out);
      if (slot < 0 || stOf(pin.in) !== 'bench' || !avail(pin.in)) { usedPins.add(pin.id); continue; }
      L.slots[slot] = pin.in;
      swaps.push({ out: pin.out, in: pin.in, slot, pinned: true });
      usedPins.add(pin.id);
    }
    // fill empty slots (injury holes)
    for (let i = 0; i < L.slots.length; i++) {
      if (L.slots[i] && avail(L.slots[i])) continue;
      const b = bench().filter(p => p !== L.gk).sort((x, y) => inS(y, tc, 'half') - inS(x, tc, 'half'))[0];
      if (b) { swaps.push({ out: L.slots[i], in: b, slot: i }); L.slots[i] = b; }
    }
    // greedy suggested swaps
    let max = pinOnly ? 0 : kind === 'half' ? 99 : Math.max(0, c.maxSwaps - swaps.filter(s => !s.viaGk).length);
    // one extra swap if a bench kid would otherwise sit well past the alert before the next change
    if (kind === 'sub' && !pinOnly) {
      const waiting = bench().filter(p => p !== L.gk).map(p => (tc + c.rhythmMin * 60 - sinceEff(p, tc)) / 60).sort((a, b) => b - a);
      if (waiting.length > max && waiting[max] >= c.maxSitMin + 2) max++;
    }
    const touched = new Set(swaps.flatMap(s => [s.in, s.out]).concat(gkMove ? [gkMove.to, gkMove.from] : []));
    const ins = bench().filter(p => p !== L.gk && !touched.has(p)).map(p => [p, inS(p, tc, kind === 'half' ? 'half' : 'sub')]).sort((a, b) => b[1] - a[1]);
    const outs = fieldPl().filter(p => !touched.has(p)).map(p => [p, outS(p, tc, kind)]).sort((a, b) => b[1] - a[1]);
    for (let k = 0; k < Math.min(max, ins.length, outs.length); k++) {
      const v = ins[k][1] + outs[k][1];
      if (v <= (k === 0 ? 1 : 1.6)) break;
      const slot = L.slots.indexOf(outs[k][0]);
      swaps.push({ out: outs[k][0], in: ins[k][0], slot });
    }
    // light position fit: with two suggested swaps, give each incoming player the better spot
    const free = swaps.filter(s => !s.pinned && !s.viaGk && L.slots[s.slot] === s.out);
    if (free.length === 2) {
      const [a, b] = free;
      if (fit(a.in, b.slot) + fit(b.in, a.slot) > fit(a.in, a.slot) + fit(b.in, b.slot)) { const x = a.in; a.in = b.in; b.in = x; }
    }
    for (const s of free) L.slots[s.slot] = s.in;
    if (!swaps.length && !gkMove) { return null; }
    return { t: tc, kind, before, after: { gk: L.gk, slots: [...L.slots] }, swaps, gk: gkMove };
  };

  // starting lineup if none yet
  let lastChange = R.lastChange;
  const hold = game.holdUntil && game.holdUntil > now ? game.holdUntil : null;
  if (!L && now < G) {
    const m = decide(now, 'start');
    if (m) { m.due = true; moves.push(m); restate(); lastChange = now; }
  }
  let guard = 0;
  while (L && t < G - 1 && guard++ < 200) {
    const hs = hsOf(t), he = hs + H;
    // half start?
    if (t === hs && hs > 0 && !(lastChange != null && lastChange >= hs)) {
      restate();
      const m = decide(t, 'half');
      if (m) { if (t <= now + 5) m.due = true; moves.push(m); }
      else moves.push({ due: t <= now + 5, t, kind: 'half', before: { gk: L.gk, slots: [...L.slots] }, after: { gk: L.gk, slots: [...L.slots] }, swaps: [], gk: null });
      restate();
      lastChange = t;
      continue;
    }
    const lc = Math.max(lastChange ?? hs, hs);
    let tc = Math.max(lc + c.rhythmMin * 60, t);
    // pull a change earlier only when someone is well past the alert level,
    // and never closer than half a rhythm to the previous change
    for (const p of R.ids) {
      if (!avail(p)) continue;
      const s = stOf(p), se0 = sinceEff(p, t);
      if (s === 'bench') tc = Math.min(tc, se0 + (c.maxSitMin + 3) * 60);
      if (s === 'field') tc = Math.min(tc, se0 + (c.maxStintMin + 3) * 60);
    }
    tc = Math.max(tc, t, lc + c.rhythmMin * 30);
    // a locked swap happens when you set it, even right after another change
    // (e.g. the other half of a two-kid change you did one at a time)
    let pinOnly = false;
    for (const pin of pins) {
      if (usedPins.has(pin.id) || stOf(pin.in) !== 'bench' || !L.slots.includes(pin.out)) continue;
      const pt = Math.max(Math.round(pin.t), t);
      if (pt < tc - 60) { tc = pt; pinOnly = true; }
    }
    // goalie boundary
    let nb = (segOf(c, t) + 1) * c.segLen;
    const curSeg = segOf(c, t), segStart = curSeg * c.segLen;
    const wantNow = gp.plan[curSeg];
    if (wantNow && L.gk !== wantNow && avail(wantNow) && t - segStart < 90 && moves.length === 0) tc = t;
    if (nb < he && nb <= tc) {
      const w = gp.plan[segOf(c, nb)];
      if (w && w !== L.gk) tc = nb;
    }
    if (moves.length === 0 && hold) { tc = Math.max(tc, hold); pinOnly = false; }
    tc = Math.round(tc);
    if (tc >= he - 45) {
      adv(he); restate();
      if (he >= G) break;
      continue;
    }
    adv(tc); restate();
    const m = decide(tc, 'sub', pinOnly);
    restate();
    if (m) { if (tc <= now + 5) m.due = true; moves.push(m); lastChange = tc; }
    else { adv(Math.min(tc + 60, he)); restate(); }
  }
  adv(G);

  const proj = {};
  R.ids.forEach(p => { const x = sim[p]; proj[p] = { field: x.field, gk: x.gk, total: x.field + x.gk, credit: x.field + c.gkWeight * x.gk }; });
  const future = {};
  R.ids.forEach(p => (future[p] = sim[p].segs));
  return { R, S, se, carry, gp, moves, proj, future, c };
}

// ---------- Alerts ----------
export function alerts(team, game, P) {
  const { R, c, S } = P, out = [], now = R.now;
  const name = id => team.players.find(p => p.id === id)?.name || '?';
  const add = (lv, p, text) => out.push({ lv, p, text });
  const hs = Math.min(c.halves - 1, Math.floor(Math.max(0, now - 1) / c.H)) * c.H;
  if (game.status === 'done') return out;
  if (R.L) {
    const n = onCourtOf(R.L).filter(p => R.avail[p]).length;
    const avail = R.ids.filter(p => R.avail[p]).length;
    if (n < Math.min(c.onCourt, avail)) add(3, null, `Only ${n} on court — log who went in.`);
    if (!R.L.gk) add(3, null, 'No goalie logged.');
  }
  if (R.L && now > hs) {
    for (const p of R.ids) {
      const x = R.st[p];
      if (!R.avail[p]) continue;
      const m = (now - Math.max(x.since, hs)) / 60;
      if (x.state === 'bench' && m >= c.maxSitMin) add(m >= c.maxSitMin + 3 ? 3 : 2, p, `${name(p)} has sat ${Math.floor(m)} min`);
      if (x.state === 'field' && m >= c.maxStintMin) add(m >= c.maxStintMin + 3 ? 2 : 1, p, `${name(p)} on ${Math.floor(m)} min straight`);
    }
  }
  for (const p of R.ids) {
    if (!R.avail[p] && !R.st[p].availSec) continue;
    const tot = P.proj[p].total, floor = S.floor[p] || 0;
    if (R.avail[p] && tot < floor - 30) add(3, p, `${name(p)} heading for ${Math.round(tot / 60)} min, under the ${Math.round(floor / 60)} min floor`);
  }
  const bal = R.ids.filter(p => R.avail[p]).map(p => S.balance[p] / 60);
  if (bal.length) {
    const lo = Math.min(...bal), who = R.ids.filter(p => R.avail[p]).find(p => S.balance[p] / 60 === lo);
    if (lo <= -4) add(2, who, `${name(who)} is ${Math.round(-lo)} min short`);
  }
  return out.sort((a, b) => b.lv - a.lv);
}

// How uneven the game is heading to finish: spread of projected end credit vs share, in minutes.
export function spread(P) {
  const { R, S } = P;
  const ids = R.ids.filter(p => S.target[p] != null && (R.avail[p] || R.st[p].availSec > 0));
  const b = ids.map(p => (P.proj[p].credit - S.target[p]) / 60);
  if (b.length < 2) return 0;
  return Math.max(...b) - Math.min(...b);
}

// ---------- Report numbers (even share, no hidden weighting) ----------
export const gameEnd = (g, c) => clamp(Math.max(g.clock && g.clock.e ? g.clock.e : c.G, lastEventT(g)), 0, c.G);

export function report(team, game, now) {
  const c = cfg(team);
  const done = game.status === 'done';
  const end = done ? gameEnd(game, c) : Math.max(clamp(now ?? (game.clock ? game.clock.e : 0), 0, c.G), lastEventT(game));
  const R = replay(team, game, end);
  const even = shares(team, game, R, null, false, done);
  const rows = R.ids.filter(p => R.st[p].availSec > 0 || (game.avail || []).includes(p)).map(p => {
    const x = R.st[p];
    let longestSit = 0;
    for (const s of x.segs) if (s.s === 'bench') {
      // split at halftime
      const parts = [[s.a, Math.min(s.b, c.H)], [Math.max(s.a, c.H), s.b]];
      for (const [a, b] of parts) if (b > a) longestSit = Math.max(longestSit, b - a);
    }
    return {
      p, field: x.field, gk: x.gk, total: x.field + x.gk, credit: credit(x, c), availSec: x.availSec,
      stints: x.stints, longestSit, pos: x.pos, goals: x.goals, assists: x.assists, pm: x.pm, segs: x.segs,
    };
  });
  rows.forEach(r => { r.vsEven = r.credit - (even.projAvail[r.p] ? even.target[r.p] * r.availSec / even.projAvail[r.p] : 0); });
  return { R, rows, c, score: scoreOf(game), goals: sortEv(game).filter(e => e.kind === 'goal') };
}
const lastEventT = g => sortEv(g).reduce((a, e) => Math.max(a, e.t), 0);

// ---------- Log editing helpers ----------
// Replace player a with b in line events after index k while a is present and b is not.
export function carryForward(events, fromT, a, b) {
  const ev = [...events].sort((x, y) => x.t - y.t || (x.n || 0) - (y.n || 0));
  for (const e of ev) {
    if (e.kind !== 'line' || e.t <= fromT) continue;
    const has = e.gk === a || e.slots.includes(a);
    const hasB = e.gk === b || e.slots.includes(b);
    if (!has || hasB) break;
    if (e.gk === a) e.gk = b; else e.slots = e.slots.map(x => x === a ? b : x);
  }
  return events;
}

// Plain text summary for the coach. Never includes the rotation field or +/-.
export function shareText(team, game) {
  const { rows, score, goals, c } = report(team, game);
  const name = id => team.players.find(p => p.id === id)?.name || '?';
  const m = s => Math.round(s / 60);
  const lines = [`${game.name}${game.date ? ' · ' + game.date : ''}`, `Score ${score.us}–${score.them}`];
  const scorers = goals.filter(g => g.side === 'us' && g.scorer).map(g => name(g.scorer));
  if (scorers.length) lines.push('Goals: ' + scorers.join(', '));
  lines.push('', 'Minutes (total · in goal):');
  [...rows].sort((a, b) => b.total - a.total).forEach(r => lines.push(`${name(r.p)}: ${m(r.total)}${r.gk ? ` · ${m(r.gk)} GK` : ''}`));
  return lines.join('\n');
}

// ---------- Health ----------
// One plain-language read per kid for the sideline: how long on/off right now,
// minutes so far vs an even share so far, and the one thing worth doing about it.
// lv: 3 act now, 2 soon, 1 note, 0 fine.
export function health(P, now) {
  const { R, S, c } = P;
  const hs = Math.min(c.halves - 1, Math.floor(Math.max(0, now - 1) / c.H)) * c.H;
  const started = !!R.L && now > hs;
  const out = [];
  for (const p of R.ids) {
    const x = R.st[p];
    if (!R.avail[p] && !x.availSec) continue; // never here this game
    const where = x.state, away = where === 'away';
    const cur = away ? (now - x.since) / 60 : started ? (now - Math.max(x.since, hs)) / 60 : 0;
    // whole game so far, while here: on court, in goal, sitting
    const fieldM = x.field / 60, gkM = x.gk / 60, sat = x.bench / 60, present = x.availSec / 60;
    const played = (x.field + x.gk) / 60;
    // even share so far, in real minutes, for the time this kid has been here
    const fairNow = S.projAvail[p] ? (S.even[p] || 0) * x.availSec / S.projAvail[p] / 60 : 0;
    // behind/ahead is judged on credit, so goalies (whose minutes count less) earn extra court time
    const fairCredit = S.projAvail[p] ? (S.evenCredit[p] || 0) * x.availSec / S.projAvail[p] / 60 : 0;
    const diff = (x.field + c.gkWeight * x.gk) / 60 - fairCredit;
    const endMin = P.proj[p].total / 60, floorMin = (S.floor[p] || 0) / 60;
    const restMin = x.lastOff != null && x.lastOff >= hs ? (now - x.lastOff) / 60 : null;
    // this half: minutes on (court or goal) against an even split of the half so far
    const hEl = Math.max(0, Math.min(now, hs + c.H) - hs) / 60;
    const hm = { field: 0, gk: 0, bench: 0 };
    for (const sg of x.segs) if (hm[sg.s] != null) hm[sg.s] += Math.max(0, Math.min(sg.b, now) - Math.max(sg.a, hs)) / 60;
    const half = hm.field + hm.gk, halfGk = hm.gk, halfSat = hm.bench;
    const here = R.ids.filter(q => R.avail[q]).length || 1;
    const halfFair = hEl * Math.min(1, c.onCourt / here);
    const halfLv = away ? 0 : hEl >= 8 && half === 0 && halfSat >= 8 ? 3 : half - halfFair <= -5 ? 2 : 0;
    const endLv = endMin < floorMin - 0.5 ? 3 : 0;
    const rd = Math.round(diff); // judge on the number shown
    const gameLv = away ? 0 : Math.max(endLv, rd <= -5 ? 3 : rd <= -3 ? 2 : 0);
    const nowLv = where === 'field' ? (cur >= c.maxStintMin + 3 ? 3 : cur >= c.maxStintMin ? 2 : 0)
      : where === 'bench' ? (cur >= c.maxSitMin + 3 ? 3 : cur >= c.maxSitMin ? 2 : 0) : 0;
    let lv = 0, tag = 'OK';
    const notes = [];
    const set = (l, t) => { notes.push([l, t]); if (l > lv) { lv = l; tag = t; } };
    if (where === 'field') {
      if (cur >= c.maxStintMin + 3) set(3, 'Tired · sub out');
      else if (cur >= c.maxStintMin) set(2, 'Getting tired');
    }
    if (where === 'bench') {
      if (cur >= c.maxSitMin + 3) set(3, 'Waiting too long');
      else if (cur >= c.maxSitMin) set(2, 'Ready to go in');
      else if (started && restMin != null && restMin < c.minRestMin) set(1, 'Just came off');
    }
    const satOf = ` · sat ${Math.round(sat)} of ${Math.round(present)}`;
    if (away) tag = 'Out · not counted while out';
    else {
      if (halfLv === 3) set(3, 'No time yet this half');
      if (endMin < floorMin - 0.5) set(3, `Heading under ${Math.round(floorMin)} min` + satOf);
      if (rd <= -5) set(3, `${-rd} min behind` + satOf);
      else if (rd <= -3) set(2, `${-rd} min behind` + satOf);
      else if (rd >= 4 && where === 'field') set(1, `${rd} min ahead`);
    }
    // the note lists every amber/red issue, worst first ("Waiting too long · 8 min behind · sat 13 of 20")
    if (lv >= 2) tag = notes.filter(n => n[0] >= 2).sort((a, b) => b[0] - a[0]).map(n => n[1]).join(' · ');
    // whole-game trend: even share of court time for the game, and what the plan still gives them
    const evenMin = (S.even[p] || 0) / 60, planMin = Math.max(0, endMin - played);
    out.push({ p, where, cur, played, fairNow, diff, lv, tag, evenMin, planMin, half, halfGk, halfSat, halfFair, hEl, nowLv, halfLv, gameLv, restMin, endMin, floorMin, fieldM, gkM, sat, present });
  }
  return out;
}

// ---------- Lanes ----------
// Balance over the whole game for each kid: credit played minus an even share earned while here,
// in minutes. 0 = exactly fair. The value at `now` is health().diff, and the last point of the
// plan is where the plan leaves them at the final whistle. Balance is piecewise linear, so the
// points are the segment ends: on court climbs, in goal climbs slower, sitting falls, out is flat.
export function lanes(P, now) {
  const { R, S, c } = P;
  const out = {};
  for (const p of R.ids) {
    const x = R.st[p];
    if (!R.avail[p] && !x.availSec) continue;
    const rate = S.projAvail[p] ? (S.evenCredit[p] || 0) / S.projAvail[p] : 0;
    const slope = s => s === 'field' ? 1 - rate : s === 'gk' ? c.gkWeight - rate : s === 'bench' ? -rate : 0;
    const walk = (segs, t0, b0, upto) => {
      const pts = [[t0, b0]];
      let t = t0, b = b0;
      for (const sg of segs) {
        const a = Math.max(sg.a, t0), e = Math.min(sg.b, upto);
        if (e <= a) continue;
        if (a > t) { pts.push([a, b]); t = a; } // gap = out, flat
        b += slope(sg.s) * (e - a) / 60;
        t = e;
        pts.push([t, b]);
      }
      if (t < upto) pts.push([upto, b]);
      return pts;
    };
    const past = walk(x.segs, 0, 0, now);
    const b = past[past.length - 1][1];
    const fut = R.avail[p] ? walk(P.future[p] || [], now, b, c.G) : [[now, b]];
    const gk = [
      ...x.segs.filter(s => s.s === 'gk' && s.a < now).map(s => ({ a: s.a, b: Math.min(s.b, now), fut: false })),
      ...(R.avail[p] ? (P.future[p] || []).filter(s => s.s === 'gk').map(s => ({ a: s.a, b: s.b, fut: true })) : []),
    ];
    out[p] = { p, past, fut, gk, now: b, end: fut[fut.length - 1][1] };
  }
  return out;
}

// ---------- Queue ----------
// Who most needs to go in (bench) and come off (court), with a plain reason.
// `next` marks kids already in the first suggested change.
export function queue(P, HL) {
  const { R, c } = P;
  const m = P.moves.find(x => x.kind !== 'start');
  const nIn = new Set(), nOut = new Set();
  if (m) {
    m.swaps.forEach(s => { nIn.add(s.in); nOut.add(s.out); });
    if (m.gk && m.gk.to) { nIn.add(m.gk.to); }
  }
  const rows = Object.values(HL).filter(r => r.where !== 'away');
  const bench = rows.filter(r => r.where === 'bench').map(r => {
    let why = 'rested';
    if (r.restMin != null && r.restMin < c.minRestMin) why = 'just off';
    if (r.cur >= c.maxSitMin) why = 'sat long';
    if (Math.round(r.diff) <= -3) why = `owed ${-Math.round(r.diff)}m`;
    return { ...r, why, next: nIn.has(r.p), score: -r.diff + 0.35 * Math.min(r.cur, 8) - (why === 'just off' ? 5 : 0) };
  }).sort((a, b) => b.score - a.score);
  const court = rows.filter(r => r.where === 'field').map(r => {
    let why = 'fresh';
    if (r.cur >= c.maxStintMin) why = 'tired';
    else if (r.cur >= c.rhythmMin) why = 'due a rest';
    if (Math.round(r.diff) >= 3) why = `ahead ${Math.round(r.diff)}m`;
    return { ...r, why, next: nOut.has(r.p), score: r.diff + 0.4 * Math.max(0, r.cur - c.rhythmMin) };
  }).sort((a, b) => b.score - a.score);
  const gk = rows.find(r => r.where === 'gk') || null;
  return { bench, court, gk, move: m || null };
}

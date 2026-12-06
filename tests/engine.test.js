import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { replay, project, shares, cfg, report, shareText, alerts, carryForward, goaliePlan, health, scoreOf } from '../src/engine.js';
import { fromOldArtifact } from '../src/migrate.js';

const mkTeam = (n = 7, extra = {}) => ({
  players: Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'Kid' + i, pos: [], gkOk: true, rot: 2, ...(extra[i] || {}) })),
  settings: {},
});
const mkGame = team => ({ id: 'g', seq: 1, name: 'Test', status: 'live', avail: team.players.map(p => p.id), gkPlan: {}, pins: [], events: [], n: 0 });
const addLine = (g, t, gk, slots) => g.events.push({ id: 'e' + (++g.n), n: g.n, t, kind: 'line', gk, slots });
const apply = (g, m, t) => addLine(g, t ?? m.t, m.after.gk, m.after.slots);

// Plays a whole game by always accepting the first suggestion when it is due.
function autoplay(team, g, { every = 15, onTick } = {}) {
  const c = cfg(team);
  for (let t = 0; t < c.G; t += every) {
    if (onTick) onTick(t, g);
    const P = project(team, g, t);
    const m = P.moves[0];
    if (m && m.t <= t) apply(g, m, t);
  }
  return replay(team, g, c.G);
}

test('replay sums field and goalie time', () => {
  const team = mkTeam(7), g = mkGame(team);
  addLine(g, 0, 'p0', ['p1', 'p2', 'p3', 'p4']);
  addLine(g, 600, 'p0', ['p5', 'p6', 'p3', 'p4']);
  const R = replay(team, g, 1200);
  assert.equal(R.st.p1.field, 600);
  assert.equal(R.st.p5.field, 600);
  assert.equal(R.st.p3.field, 1200);
  assert.equal(R.st.p0.gk, 1200);
  assert.equal(R.st.p1.bench, 600);
});

test('full autoplayed game is fair: spread of credit within ~3 min', () => {
  const team = mkTeam(7), g = mkGame(team);
  const R = autoplay(team, g);
  const c = cfg(team);
  const credits = team.players.map(p => R.st[p.id].field + c.gkWeight * R.st[p.id].gk);
  const spread = (Math.max(...credits) - Math.min(...credits)) / 60;
  assert.ok(spread <= 3.5, 'credit spread ' + spread.toFixed(1));
  const onTotal = team.players.reduce((a, p) => a + R.st[p.id].field + R.st[p.id].gk, 0);
  assert.equal(onTotal, 5 * c.G);
});

test('goalies end up with more total minutes (goalie credit < 1)', () => {
  const team = mkTeam(7), g = mkGame(team);
  g.gkPlan = { 0: 'p0', 1: 'p0', 2: 'p1', 3: 'p1' };
  const R = autoplay(team, g);
  const tot = p => (R.st[p].field + R.st[p].gk) / 60;
  const others = ['p2', 'p3', 'p4', 'p5', 'p6'].map(tot);
  const avg = others.reduce((a, b) => a + b, 0) / others.length;
  assert.ok(tot('p0') - avg > 4, `goalie ${tot('p0').toFixed(1)} vs avg ${avg.toFixed(1)}`);
  assert.ok(tot('p0') - avg < 13);
});

test('unplanned sub mid-rhythm: queue reflows from reality and stays fair', () => {
  const team = mkTeam(7), g = mkGame(team);
  const c = cfg(team);
  const R = autoplay(team, g, {
    onTick: (t, gg) => {
      // coach does random things at 5:00, 13:30, 30:10
      if (t === 300 || t === 810 || t === 1810) {
        const P = project(team, gg, t);
        const L = P.R.L, bench = P.R.ids.filter(p => P.R.st[p].state === 'bench');
        addLine(gg, t, L.gk, L.slots.map((p, i) => i === 3 ? bench[bench.length - 1] : p));
      }
    },
  });
  const credits = team.players.map(p => R.st[p.id].field + c.gkWeight * R.st[p.id].gk);
  assert.ok((Math.max(...credits) - Math.min(...credits)) / 60 <= 4.5);
  // after an unplanned sub the next move is timed from it, not from a grid
  const g2 = mkGame(team);
  addLine(g2, 0, 'p0', ['p1', 'p2', 'p3', 'p4']);
  addLine(g2, 200, 'p0', ['p5', 'p2', 'p3', 'p4']);
  const P = project(team, g2, 210);
  assert.ok(P.moves[0].t >= 200 + 60, 'next move not immediately after the unplanned sub');
});

test('catch-up after 21 minutes with no subs ends close to fair', () => {
  const team = mkTeam(8), g = mkGame(team);
  const c = cfg(team);
  const start = project(team, g, 0).moves[0];
  apply(g, start, 0);
  for (let t = 1275; t < c.G; t += 15) {
    const m = project(team, g, t).moves[0];
    if (m && m.t <= t) apply(g, m, t);
  }
  const R = replay(team, g, c.G);
  const S = shares(team, g, R, null, true);
  const gap = team.players.map(p => (R.st[p.id].field + c.gkWeight * R.st[p.id].gk - S.target[p.id]) / 60);
  // extreme case: three kids sat the first 21 minutes; fatigue limits a full catch-up
  assert.ok(Math.max(...gap) - Math.min(...gap) <= 7, 'end gap ' + (Math.max(...gap) - Math.min(...gap)).toFixed(1));
});

test('injury and late arrival prorate the fair share', () => {
  const team = mkTeam(8), g = mkGame(team);
  g.avail = team.players.map(p => p.id).filter(p => p !== 'p7');
  const c = cfg(team);
  const R = autoplay(team, g, {
    onTick: (t, gg) => {
      if (t === 1440) gg.events.push({ id: 'a1', n: ++gg.n, t, kind: 'avail', p: 'p7', on: true });
      if (t === 900) {
        gg.events.push({ id: 'a2', n: ++gg.n, t, kind: 'avail', p: 'p6', on: false });
      }
    },
  });
  const S = shares(team, g, R, null, false);
  assert.ok(R.st.p6.availSec === 900);
  assert.ok(R.st.p7.availSec === 1440);
  // late kid's share is about half of a full-game kid's
  assert.ok(Math.abs(S.target.p7 / S.target.p1 - 0.5) < 0.05);
  // everyone ends near their share
  for (const p of S.ids) {
    const cr = R.st[p].field + c.gkWeight * R.st[p].gk;
    assert.ok(Math.abs(cr - S.target[p]) / 60 < 4, p + ' off share by ' + ((cr - S.target[p]) / 60).toFixed(1));
  }
});

test('rotation nudge is subtle: ~1–4 min between top and low tiers, floor respected', () => {
  const team = mkTeam(7, { 0: { rot: 3, gkOk: false }, 1: { rot: 3, gkOk: false }, 5: { rot: 1, gkOk: false }, 6: { rot: 1, gkOk: false } });
  const g = mkGame(team);
  const R = autoplay(team, g);
  const tot = p => (R.st[p].field + R.st[p].gk) / 60;
  const hi = (tot('p0') + tot('p1')) / 2, lo = (tot('p5') + tot('p6')) / 2;
  assert.ok(hi - lo >= 1 && hi - lo <= 5, `tier gap ${(hi - lo).toFixed(1)}`);
  for (const p of team.players) assert.ok(tot(p.id) >= cfg(team).floorPct * 5 * 48 / 7 - 0.5, p.id + ' under floor');
});

test('pinned moves are respected', () => {
  const team = mkTeam(7), g = mkGame(team);
  addLine(g, 0, 'p0', ['p1', 'p2', 'p3', 'p4']);
  g.pins = [{ id: 'x', t: 240, out: 'p1', in: 'p6' }];
  const P = project(team, g, 100);
  const m = P.moves[0];
  assert.ok(m.swaps.some(s => s.out === 'p1' && s.in === 'p6' && s.pinned));
});

test('goalie plan pins are followed at segment boundaries', () => {
  const team = mkTeam(7), g = mkGame(team);
  g.gkPlan = { 0: 'p0', 1: 'p3', 2: 'p5', 3: 'p6' };
  const R = autoplay(team, g);
  assert.ok(R.st.p0.gk >= 700 && R.st.p3.gk >= 700 && R.st.p5.gk >= 700 && R.st.p6.gk >= 700);
});

test('starting lineup is suggested pre-game and second half start is suggested', () => {
  const team = mkTeam(7), g = mkGame(team);
  let P = project(team, g, 0);
  assert.equal(P.moves[0].kind, 'start');
  assert.equal(P.moves[0].after.slots.filter(Boolean).length, 4);
  assert.ok(P.moves.some(m => m.kind === 'half'));
});

test('share text never leaks hidden fields', () => {
  const team = mkTeam(7, { 0: { rot: 3 } }), g = mkGame(team);
  autoplay(team, g);
  g.status = 'done';
  const txt = shareText(team, g);
  assert.ok(!/rot|●|\+\/-/.test(txt));
  assert.ok(txt.includes('Kid0'));
});

test('carryForward replaces a wrong name in later entries', () => {
  const ev = [
    { kind: 'line', t: 0, gk: 'a', slots: ['b', 'c', 'd', 'e'] },
    { kind: 'line', t: 100, gk: 'a', slots: ['b', 'c', 'd', 'x'] },
    { kind: 'line', t: 200, gk: 'a', slots: ['b', 'c', 'y', 'x'] },
  ];
  carryForward(ev, 0, 'b', 'z');
  assert.deepEqual(ev[1].slots, ['z', 'c', 'd', 'x']);
  assert.deepEqual(ev[2].slots, ['z', 'c', 'y', 'x']);
});

test('alerts flag a kid sitting too long', () => {
  const team = mkTeam(7), g = mkGame(team);
  addLine(g, 0, 'p0', ['p1', 'p2', 'p3', 'p4']);
  const P = project(team, g, 9 * 60);
  const a = alerts(team, g, P);
  assert.ok(a.some(x => x.p === 'p5' && /sat/.test(x.text)));
});

const dump = new URL('../private/old-artifact-dump.json', import.meta.url);
test('old artifact game imports with the same minutes', { skip: !existsSync(dump) }, () => {
  const old = JSON.parse(readFileSync(dump, 'utf8'));
  const b = fromOldArtifact(old);
  const team = b.team, g = b.games[0];
  const R = replay(team, g, 2880);
  // independent count from old snapshots
  const ev = old.games[0].events.sort((a, b) => a.t - b.t), exp = {};
  ev.forEach((e, i) => { const end = i + 1 < ev.length ? ev[i + 1].t : 2880; [e.gk, ...e.on].forEach(p => (exp[p] = (exp[p] || 0) + end - e.t)); });
  for (const p in exp) assert.equal(R.st[p].field + R.st[p].gk, exp[p], p);
  assert.equal(g.status, 'done');
  const r = report(team, g);
  assert.equal(r.rows.length, 7);
});

test('a game finished early reports only the time played', () => {
  const team = mkTeam(7), g = mkGame(team);
  addLine(g, 0, 'p0', ['p1', 'p2', 'p3', 'p4']);
  g.status = 'done'; g.clock = { half: 1, e: 600, s: null };
  const r = report(team, g);
  assert.equal(r.rows.find(x => x.p === 'p1').total, 600);
  assert.ok(Math.abs(r.rows.find(x => x.p === 'p5').vsEven / 60 + 600 * 4.6 / 7 / 60) < 0.1);
});

test('backup merge adds games and keeps existing players', async () => {
  const { mergeBackup, parseBackup, makeBackup } = await import('../src/store.js');
  const team = mkTeam(3), g = mkGame(team);
  const b = parseBackup(JSON.stringify(makeBackup(mkTeam(5), [{ ...g, id: 'other' }])));
  const m = mergeBackup(team, [g], b);
  assert.equal(m.team.players.length, 5);
  assert.equal(m.games.length, 2);
  assert.equal(m.added, 1);
  assert.throws(() => parseBackup('{"x":1}'));
});

test('name matching: spelling variants match, different kids do not', async () => {
  const { sameName, matchPlayer } = await import('../src/store.js');
  assert.ok(sameName('Jonson', 'Johnson'));
  assert.ok(sameName('milo', 'Milo K.'));
  assert.ok(sameName('Theo', 'theo'));
  assert.ok(sameName('Zoe', 'Zoë'));
  assert.ok(!sameName('Owen', 'Omar'));
  assert.ok(!sameName('Nico', 'Nina'));
  assert.ok(!sameName('Milo K', 'Milo T'));
  assert.ok(!sameName('Ben', 'Ken'));
  // ambiguous: two possible matches → no match
  assert.equal(matchPlayer([{ id: 'a', name: 'Sam A' }, { id: 'b', name: 'Sam B' }], 'Sam'), null);
});

test('import matches players by name and remaps the game', async () => {
  const { mergeBackup, makeBackup } = await import('../src/store.js');
  const phone = { players: [{ id: 'x1', name: 'Kid0' }, { id: 'x2', name: 'kid1 ' }], settings: {} };
  const team = mkTeam(3), g = mkGame(team);
  addLine(g, 0, 'p0', ['p1', 'p2', 'p0', 'p1']);
  g.events.push({ id: 'gl', n: 9, t: 5, kind: 'goal', side: 'us', scorer: 'p1' });
  const m = mergeBackup(phone, [], makeBackup(team, [g]));
  assert.equal(m.matched, 2);
  assert.deepEqual(m.team.players.map(p => p.id), ['x1', 'x2', 'p2']);
  const ng = m.games[0];
  assert.equal(ng.events[0].gk, 'x1');
  assert.deepEqual(ng.events[0].slots, ['x2', 'p2', 'x1', 'x2']);
  assert.equal(ng.events[1].scorer, 'x2');
  assert.ok(ng.avail.includes('x1') && !ng.avail.includes('p0'));
  assert.equal(g.events[0].gk, 'p0', 'backup object not mutated');
});

test('merging two players moves all their game data', async () => {
  const { mergePlayers } = await import('../src/store.js');
  const team = mkTeam(7), g = mkGame(team);
  team.players.push({ id: 'dup', name: 'Kid1 copy', pos: ['W'], gkOk: true, rot: 2 });
  addLine(g, 0, 'p0', ['dup', 'p2', 'p3', 'p4']);
  g.avail.push('dup');
  const changed = mergePlayers(team, [g], 'dup', 'p1');
  assert.equal(changed.length, 1);
  assert.ok(!team.players.some(p => p.id === 'dup'));
  assert.equal(g.events[0].slots[0], 'p1');
  assert.equal(g.avail.filter(p => p === 'p1').length, 1);
  assert.ok(team.players.find(p => p.id === 'p1').pos.includes('W'));
});

test('importing a game that was deleted brings it back', async () => {
  const { mergeBackup, makeBackup } = await import('../src/store.js');
  const team = mkTeam(3), g = mkGame(team);
  const local = { ...g, deletedAt: 5, updated: 100 };
  const m = mergeBackup(team, [local], makeBackup(team, [{ ...g, updated: 50 }]));
  assert.equal(m.restored, 1);
  assert.ok(!m.games[0].deletedAt);
  const m2 = mergeBackup(team, [{ ...g, updated: 100 }], makeBackup(team, [{ ...g, updated: 50 }]));
  assert.equal(m2.skipped, 1);
});

test('minimum minutes scale with how many kids are here', () => {
  const at = n => { const team = mkTeam(n), g = mkGame(team); const P = project(team, g, 0); return P.S.floor.p0 / 60; };
  // 5 on court, 48 min: even share 240/n, minimum 75% of it
  assert.ok(Math.abs(at(7) - 0.75 * 240 / 7) < 0.01);
  assert.ok(Math.abs(at(10) - 0.75 * 240 / 10) < 0.01);
  assert.ok(at(7) > at(10));
});

test('doing one swap of a two-kid change keeps the other one due now', () => {
  const team = mkTeam(8), g = mkGame(team);
  const P0 = project(team, g, 0);
  apply(g, P0.moves[0], 0);
  // find a suggested change with two swaps
  let t = 0, m;
  for (; t < 1400; t += 15) { m = project(team, g, t).moves[0]; if (m && m.swaps.length >= 2 && m.t <= t + 5) break; }
  assert.ok(m && m.swaps.length >= 2, 'expected a two-swap change');
  const [a, b] = m.swaps;
  const L = replay(team, g, t).L;
  addLine(g, t, L.gk, L.slots.map(x => x === a.out ? a.in : x));
  g.pins = [{ id: 'k', t, out: b.out, in: b.in }];
  const n = project(team, g, t + 3).moves[0];
  assert.ok(n.t <= t + 5, 'next change should be due now, got +' + (n.t - t));
  assert.ok(n.swaps.some(s => s.out === b.out && s.in === b.in));
  assert.equal(n.swaps.length, 1, 'no extra swaps piled on');
});

test('health flags tired, waiting and behind', () => {
  const team = mkTeam(7), g = mkGame(team);
  addLine(g, 0, 'p0', ['p1', 'p2', 'p3', 'p4']);
  const P = project(team, g, 10 * 60);
  const h = Object.fromEntries(health(P, 10 * 60).map(r => [r.p, r]));
  assert.equal(h.p1.lv, 3); assert.match(h.p1.tag, /Tired/);
  assert.equal(h.p5.lv, 3); // sat 10 min and behind
  assert.ok(h.p5.diff < -5);
});

test('score counts every logged goal, even ones past where the clock sits', () => {
  const team = mkTeam(7), g = mkGame(team);
  addLine(g, 0, 'p0', ['p1', 'p2', 'p3', 'p4']);
  g.events.push({ id: 'a', n: 90, t: 100, kind: 'goal', side: 'them' });
  g.events.push({ id: 'b', n: 91, t: 2000, kind: 'goal', side: 'them' });
  g.events.push({ id: 'c', n: 92, t: 300, kind: 'goal', side: 'us' });
  g.clock = { half: 1, e: 400, s: null };
  assert.deepEqual(scoreOf(g), { us: 1, them: 2 });
  assert.deepEqual(report(team, g, 400).score, { us: 1, them: 2 });
});

test('a goalie moving out to the court starts with fresh legs', () => {
  const team = mkTeam(7), g = mkGame(team);
  addLine(g, 0, 'p0', ['p1', 'p2', 'p3', 'p4']);
  addLine(g, 8 * 60, 'p1', ['p0', 'p2', 'p3', 'p4']); // goalie p0 swaps to the court
  const t = 9 * 60, P = project(team, g, t);
  const h = Object.fromEntries(health(P, t).map(r => [r.p, r]));
  assert.ok(h.p0.cur < 1.1, 'stint should count from leaving goal, got ' + h.p0.cur.toFixed(1));
  assert.equal(h.p0.lv < 2, true, 'ex-goalie should not be flagged tired: ' + h.p0.tag);
  // 9 min with 8 in goal is credit 1 + 0.6*8 = 5.8 vs field kids 9: the goalie is not "ahead"
  assert.ok(h.p0.diff < h.p2.diff);
});

test('health shows total sit time and keeps kids who are out, without warnings', () => {
  const team = mkTeam(7), g = mkGame(team);
  addLine(g, 0, 'p0', ['p1', 'p2', 'p3', 'p4']);
  g.events.push({ id: 'o', n: 50, t: 120, kind: 'avail', p: 'p6', on: false });
  const t = 10 * 60, P = project(team, g, t);
  const h = Object.fromEntries(health(P, t).map(r => [r.p, r]));
  assert.ok(Math.abs(h.p5.sat - 10) < 0.01);
  assert.equal(h.p6.where, 'away');
  assert.equal(h.p6.lv, 0);
  assert.ok(Math.abs(h.p6.sat - 2) < 0.01, 'sat only while here');
  assert.match(h.p5.tag, /sat 10 of 10/);
});

test('health gives a whole-game trend: played now, what the plan adds, even share', () => {
  const team = mkTeam(7), g = mkGame(team);
  addLine(g, 0, 'p0', ['p1', 'p2', 'p3', 'p4']);
  g.events.push({ id: 'o', n: 50, t: 120, kind: 'avail', p: 'p6', on: false });
  const t = 10 * 60, P = project(team, g, t);
  const h = Object.fromEntries(health(P, t).map(r => [r.p, r]));
  for (const r of Object.values(h)) assert.ok(Math.abs(r.played + r.planMin - r.endMin) < 0.01, r.p);
  assert.equal(h.p6.planMin, 0, 'kid who is out gets nothing planned');
  assert.ok(h.p5.planMin > 15, 'bench kid gets court time planned: ' + h.p5.planMin.toFixed(1));
  // 6 kids here for most of the game share 5 spots: even share is a bit under 40 of 48 min
  assert.ok(h.p5.evenMin > 30 && h.p5.evenMin < 48, 'even ' + h.p5.evenMin.toFixed(1));
});

test('lanes: balance now matches health, dashed end matches the projection', async () => {
  const { lanes } = await import('../src/engine.js');
  const team = mkTeam(7), g = mkGame(team);
  autoplay(team, g, { every: 15 });
  // replay only the first 20 minutes, then compare
  const now = 1200;
  g.events = g.events.filter(e => e.t <= now);
  const P = project(team, g, now), HL = health(P, now), Ls = lanes(P, now);
  let sumEnd = 0;
  for (const r of HL) {
    assert.ok(Math.abs(Ls[r.p].now - r.diff) < 1e-6, `now ${r.p}`);
    const want = (P.proj[r.p].credit - P.S.evenCredit[r.p]) / 60;
    assert.ok(Math.abs(Ls[r.p].end - want) < 1e-6, `end ${r.p}`);
    sumEnd += Ls[r.p].end;
  }
  assert.ok(Math.abs(sumEnd) < 0.5, 'balances sum to ~0 with everyone here: ' + sumEnd);
});

test('queue ranks bench and court and marks the next change', async () => {
  const { queue } = await import('../src/engine.js');
  const team = mkTeam(7), g = mkGame(team);
  addLine(g, 0, 'p0', ['p1', 'p2', 'p3', 'p4']);
  const now = 400, P = project(team, g, now);
  const HL = Object.fromEntries(health(P, now).map(r => [r.p, r]));
  const Q = queue(P, HL);
  assert.deepEqual(Q.bench.map(r => r.p).sort(), ['p5', 'p6']);
  assert.equal(Q.court.length, 4);
  assert.equal(Q.gk.p, 'p0');
  assert.ok(Q.bench.some(r => r.next), 'a bench kid is in the next change');
});

import { esc, mmss, clockLabel, leftLabel, badge, strip, mins } from './common.js';
import { slotNames, onCourtOf, spread, health, scoreOf, sortEv } from '../engine.js';

// 📌 only for swaps the coach picked, not for the rest of a change being done one kid at a time
const isPinned = (g, s) => (g.pins || []).some(p => p.out === s.out && p.in === s.in && !p.rest);

// One row = one kid-for-kid swap (or one goalie change). Tap the words to change it,
// tap the button to do it. Nothing moves until a button is tapped.
function swapRow(m, i, k, X, act) {
  const n = X.name;
  let txt;
  if (k === 'gk') {
    const v = m.swaps.find(s => s.viaGk);
    txt = `<span class="gkc">🧤 ${esc(n(m.gk.to))} to goal</span>${m.gk.from ? ` <span class="mut">· ${esc(n(m.gk.from))} ${v ? `to court, ${esc(n(v.out))} off` : m.gk.swapSlot != null ? 'to court' : 'off'}</span>` : ''}`;
  } else {
    const s = m.swaps[k];
    txt = `<span class="in">▲ ${esc(n(s.in))}</span> <span class="mut">for</span> <span class="out">${esc(n(s.out))} ▼</span>${isPinned(X.g, s) ? ' <span class="pin" title="your pick">📌</span>' : ''}`;
  }
  const edit = k === 'gk' ? `data-act="tab" data-v="timeline"` : `data-act="editswap" data-i="${i}" data-k="${k}"`;
  return `<div class="srow"><button class="stxt" ${edit}>${txt}</button>${act ? `<button class="${m.due ? 'pri' : ''} sgo" data-act="subone" data-i="${i}" data-k="${k}">Sub ✓</button>` : ''}</div>`;
}
export const rowsOf = (m, i, X, act) => [
  ...(m.gk && m.gk.to && m.kind !== 'start' ? [swapRow(m, i, 'gk', X, act)] : []),
  ...m.swaps.map((s, k) => s.viaGk ? '' : swapRow(m, i, k, X, act)),
].join('');

function upNext(X) {
  const { P, g, c, now } = X;
  if (g.status === 'done') return '';
  const moves = P.moves;
  if (!moves.length) return `<section class="card next"><h2>Up next</h2><div class="mut">No more changes suggested this game.</div></section>`;
  const m = moves[0];
  let h;
  if (m.kind === 'start') {
    h = `<section class="card next due"><h2>Starting five</h2>
      <div class="lines"><div>🧤 <b>${esc(X.name(m.after.gk))}</b> · ${m.after.slots.map(p => esc(X.name(p))).join(', ')}</div></div>
      <div class="row"><button class="pri big" data-act="doit">Use this five</button><span class="mut small">or tap two tiles above to swap them</span></div>`;
  } else {
    const when = m.kind === 'half' ? '2nd half' : m.due || m.t <= now + 5 ? 'due now' : `in <span data-until="${m.t}">${mmss(m.t - now)}</span> <span class="mut">(~${leftLabel(m.t, c)})</span>`;
    h = `<section class="card next ${m.due ? 'due' : ''}"><div class="row sp"><h2>Up next · ${when}</h2>${m.kind === 'sub' ? `<button class="mini" data-act="later">Not yet +1m</button>` : ''}</div>`;
    const rows = rowsOf(m, 0, X, true);
    h += rows || '';
    if (!rows && m.kind === 'half') h += `<div class="srow"><span class="stxt mut">Same five as the end of the 1st half</span><button class="pri sgo" data-act="doit">Keep ✓</button></div>`;
  }
  const later = moves.slice(1, 3);
  if (later.length) {
    h += `<div class="later"><div class="mut small">Later</div>${later.map((r, j) => `<div class="lrow"><span class="lt mut">~${r.kind === 'half' ? '2H' : leftLabel(r.t, c)}</span><div class="lsw">${rowsOf(r, j + 1, X, false)}</div></div>`).join('')}</div>`;
  }
  h += `<div class="mut small">Tap a name to change the plan. Nobody moves until you tap <b>Sub</b>. ↶ Undo takes back any sub.</div>`;
  return h + '</section>';
}

// Plain read of every kid present: on/off clock, minutes vs an even share so far,
// and one word on what (if anything) to do.
function healthCard(X) {
  const { P, now, g, c } = X;
  const rows = health(P, now);
  if (!rows.length) return '';
  const order = { field: 0, gk: 0, bench: 1 };
  rows.sort((a, b) => b.lv - a.lv || order[a.where] - order[b.where] || a.diff - b.diff);
  const started = !!P.R.L && g.status !== 'done';
  // meter: how long on (or off) right now, against the alert time; the tick is the alert
  const meter = r => {
    const lim = r.where === 'field' ? c.maxStintMin : r.where === 'bench' ? c.maxSitMin : c.segLen / 60;
    const full = lim * 1.5, w = Math.min(100, 100 * r.cur / full);
    const tone = r.where === 'gk' ? 'gk' : r.cur >= lim + 3 ? 'bad' : r.cur >= lim ? 'warn' : r.where;
    const lbl = r.where === 'bench' ? 'sat' : r.where === 'gk' ? '🧤' : 'on';
    return `<span class="hmeter"><i class="hf ${tone}" style="width:${w.toFixed(1)}%"></i>${r.where === 'gk' ? '' : `<i class="hlim" style="left:${(100 / 1.5).toFixed(1)}%"></i>`}<span class="hl">${lbl} ${mmss(r.cur * 60)}</span></span>`;
  };
  const issues = rows.filter(r => r.lv >= 2).length;
  const sp = spread(P);
  const fair = sp <= 3 ? '<span class="okc">fair ✓</span>' : `<span class="${sp <= 5 ? 'warnc' : 'badc'}">ends ${Math.round(sp)}m apart</span>`;
  return `<section class="card"><div class="row sp"><h2>Health</h2><span class="small">${started ? `${issues ? `<span class="warnc">${issues} to look at</span> · ` : ''}${fair}` : ''}</span></div>
    <div class="health">${rows.map(r => `<button class="hrow lv${r.lv} ${X.A.sel === r.p ? 'sel' : ''}" data-act="tap" data-p="${r.p}">
      <span class="hn">${esc(X.name(r.p))}</span>${started ? meter(r) : '<span></span>'}
      <span class="ht">${r.lv ? esc(r.tag) : ''}</span></button>`).join('')}</div>
    <div class="mut small">Bar = time on court (green) or sitting (gray) right now; the line is the alert time. Notes call out who's tired, waiting or behind on minutes.</div></section>`;
}

function tile(p, X, where, slotName) {
  const { P, now, A, c } = X, x = P.R.st[p], n = X.name(p);
  const bal = P.S.balance[p] ?? 0;
  const hs = Math.min(c.halves - 1, Math.floor(Math.max(0, now - 1) / c.H)) * c.H;
  const since = Math.max(x.since, hs);
  const started = !!P.R.L;
  const len = (now - since) / 60;
  let warn = '';
  if (started && where === 'bench' && len >= c.maxSitMin) warn = len >= c.maxSitMin + 3 ? 'w-bad' : 'w-warn';
  if (started && where === 'field' && len >= c.maxStintMin) warn = len >= c.maxStintMin + 3 ? 'w-bad' : 'w-warn';
  const sub = where === 'away' ? 'out' : !started ? (where === 'bench' ? 'bench' : slotName || '') :
    where === 'bench' ? `sat <span data-since="${since}">${mmss(now - since)}</span>` :
    `${slotName ? slotName + ' · ' : ''}<span data-since="${since}">${mmss(now - since)}</span>`;
  return `<button class="tile ${where} ${warn} ${A.sel === p ? 'sel' : ''}" data-act="tap" data-p="${p}">
    <b>${where === 'gk' ? '🧤 ' : ''}${esc(n)}</b><span class="tsub">${sub}</span>${where === 'away' ? '' : badge(bal)}</button>`;
}

function court(X) {
  const { L, c } = X;
  const sn = slotNames(c.onCourt);
  const t = (i) => L.slots[i] ? tile(L.slots[i], X, 'field', sn[i]) : `<button class="tile empty" data-act="tapslot" data-i="${i}"><b>empty</b><span class="tsub">${sn[i]}</span></button>`;
  const gk = L.gk ? tile(L.gk, X, 'gk', 'Goal') : `<button class="tile empty" data-act="tapslot" data-i="gk"><b>no goalie</b></button>`;
  if (c.onCourt === 5) {
    return `<div class="court">
      <div class="c-p">${t(3)}</div><div class="c-l">${t(1)}</div><div class="c-r">${t(2)}</div><div class="c-d">${t(0)}</div><div class="c-g">${gk}</div></div>`;
  }
  return `<div class="tiles">${L.slots.map((_, i) => t(i)).join('')}${gk}</div>`;
}

export function activity(X, { big = false, full = false } = {}) {
  const { P, now, c, order } = X;
  const rows = order.map(p => {
    const past = P.R.st[p].segs.filter(s => s.s !== 'away');
    const fut = P.future[p];
    return `<button class="arow ${X.A.sel === p ? 'sel' : ''}" data-act="${big ? 'noop' : 'tap'}" data-p="${p}"><span class="an">${esc(X.name(p))}</span>${strip(past, fut, c, now, { upto: now, futUpto: full ? c.G : Math.min(c.G, now + 600), big })}${big ? `<span class="proj">${mins(P.proj[p].total)}${P.proj[p].gk ? `<small>${mins(P.proj[p].gk)}g</small>` : ''}</span>` : badge(P.S.balance[p] ?? 0)}</button>`;
  }).join('');
  return `<div class="activity">${rows}</div>`;
}

// The whole game at a glance: both halves, how far in, goalie turns (🧤 ticks),
// subs done (solid ticks), subs planned (hollow ticks) and goals (dots).
export function gameBar(X) {
  const { c, g, P, now } = X;
  const ev = sortEv(g);
  const lines = ev.filter(e => e.kind === 'line');
  const halves = [];
  for (let h = 0; h < c.halves; h++) {
    const a = h * c.H, b = a + c.H, pct = t => (100 * (t - a) / c.H).toFixed(2) + '%';
    const inH = t => t > a + 1 && t < b - 1;
    let x = `<div class="gh"><i class="gfill" style="width:${pct(Math.min(b, Math.max(a, now)))}"></i>`;
    for (let k = 1; k < c.gkSegs; k++) x += `<i class="gtk gk" style="left:${pct(a + k * c.segLen)}" title="goalie turn"></i>`;
    lines.forEach((e, i) => { if (i && inH(e.t)) x += `<i class="gtk done" style="left:${pct(e.t)}"></i>`; });
    if (g.status !== 'done') P.moves.forEach(m => { if (m.kind === 'sub' && inH(m.t) && m.t > now) x += `<i class="gtk plan" style="left:${pct(m.t)}"></i>`; });
    ev.forEach(e => { if (e.kind === 'goal' && e.t >= a && e.t <= b) x += `<i class="ggl ${e.side}" style="left:${pct(e.t)}"></i>`; });
    if (now > a && now < b) x += `<i class="gnow" style="left:${pct(now)}"></i>`;
    // shift marks: each half split into 4 (6 min for a 24-min half), labelled with the time left
    let marks = '';
    for (let k = 1; k < 4; k++) marks += `<span style="left:${k * 25}%">${Math.round(c.H * (4 - k) / 4 / 60)}</span>`;
    halves.push(x + `<i class="gmk">${marks}</i></div>`);
  }
  const nx = P.moves.find(m => m.t >= now - 5 && m.kind !== 'start');
  const gkNext = P.moves.find(m => m.gk && m.gk.to && m.kind !== 'start' && m.t > now + 5);
  const info = g.status === 'done' ? '' : [
    nx ? (nx.t <= now + 5 ? '<b>change due</b>' : `next change <b data-until="${nx.t}">in ${mmss(nx.t - now)}</b>`) : '',
    gkNext ? `🧤 swap ${gkNext.kind === 'half' ? 'at halftime' : '~' + clockLabel(gkNext.t, c)}` : '',
  ].filter(Boolean).join(' · ');
  return `<div class="gbar">${halves.join('<span class="ght">HT</span>')}</div>
    <div class="ginfo"><span class="mut small">${info}</span><button class="mini" data-act="sheet" data-v="more">More ⋯</button></div>`;
}

export function live(X) {
  const { g, c, now, A, P, L } = X;
  const ck = g.clock || { half: 1, e: 0, s: null };
  const halfEnd = (ck.half || 1) * c.H;
  const rem = halfEnd - now;
  const running = !!ck.s;
  let clockBtn;
  if (g.status === 'done') clockBtn = `<span class="mut">Final</span>`;
  else if (rem <= 0 && (ck.half || 1) < c.halves) clockBtn = `<button class="pri" data-act="half2">Start 2nd half</button>`;
  else if (rem <= 0) clockBtn = `<button class="pri" data-act="finish">Finish game</button>`;
  else clockBtn = `<button class="pri clockbtn ${running ? 'run' : ''}" data-act="clock">${running ? '⏸ Pause' : '▶ Start'}</button>`;
  let h = '';
  if (g.status === 'planned') {
    const n = X.team.players.filter(p => p.active !== false);
    h += `<section class="card"><div class="row sp"><h2>Who's here?</h2><span class="mut">${(g.avail || []).length} of ${n.length}</span></div>
      <div class="chips">${n.map(p => `<button class="chip ${(g.avail || []).includes(p.id) ? 'on' : ''}" data-act="here" data-p="${p.id}">${esc(p.name)}</button>`).join('')}</div>
      <div class="mut small">Goalies: ${P.gp.plan.map((p, i) => `${i % c.gkSegs === 0 ? (i ? ' · 2H ' : '1H ') : '/ '}${p ? esc(X.name(p)) : '?'}${P.gp.auto[i] ? '' : '📌'}`).join(' ')} <button class="link" data-act="tab" data-v="timeline">plan goalies</button></div></section>`;
  }
  const sc = scoreOf(g);
  const crit = X.al.filter(x => x.lv >= 3 && !x.p);
  h += `<section class="card clock">
    <div class="ctop">
      <button class="clk" data-act="sheet" data-v="more" aria-label="Clock and more"><small>${g.status === 'done' ? 'Final' : (ck.half || 1) + 'H'}</small><span id="clk">${mmss(rem)}</span></button>
      ${g.status !== 'done' && rem > 0 ? `<button class="cbtn ${running ? '' : 'pri'}" data-act="clock" aria-label="${running ? 'Pause' : 'Start'}">${running ? '⏸' : '▶'}</button>` : ''}
      <div class="scg"><button class="sbtn" data-act="goal" data-v="us">+Us</button><button class="sc" data-act="sheet" data-v="score" aria-label="Edit score"><b>${sc.us}</b>–<b>${sc.them}</b></button><button class="sbtn them" data-act="goal" data-v="them">+Them</button></div>
    </div>
    ${g.status !== 'done' && rem <= 0 ? `<button class="pri big" data-act="${(ck.half || 1) < c.halves ? 'half2' : 'finish'}">${(ck.half || 1) < c.halves ? 'Start 2nd half' : 'Finish game'}</button>` : ''}
    ${gameBar(X)}
    ${crit.map(a => `<div class="alert lv3">⚠ ${esc(a.text)}</div>`).join('')}
  </section>`;
  if (L) {
    const onc = new Set(onCourtOf(L));
    const bench = X.order.filter(p => !onc.has(p) && P.R.avail[p]);
    const away = X.team.players.filter(p => (g.avail || []).includes(p.id) || P.R.st[p.id]?.availSec).map(p => p.id).filter(p => !P.R.avail[p]);
    h += `<section class="card"><div class="row sp"><h2>Court</h2><button data-act="undo" ${A.undo.length ? '' : 'disabled'}>↶ Undo</button></div>${court(X)}
      <h2>Bench</h2><div class="tiles bench">${bench.map(p => tile(p, X, 'bench')).join('') || '<span class="mut">Nobody on the bench</span>'}${away.map(p => tile(p, X, 'away')).join('')}</div>`;
    // roster kids who weren't checked in: one tap when they show up
    const seen = new Set([...onc, ...bench, ...away]);
    const notHere = g.status === 'done' ? [] : X.team.players.filter(p => p.active !== false && !seen.has(p.id));
    if (notHere.length) h += `<div class="nothere"><span class="mut small">Not here yet · tap when they arrive</span><div class="chips">${notHere.map(p => `<button class="chip" data-act="arrive" data-p="${p.id}">+ ${esc(p.name)}</button>`).join('')}</div></div>`;
    h += `</section>`;
  }
  h += upNext(X);
  if (g.status !== 'planned' || P.R.L) h += healthCard(X);
  h += `<div class="row"><button data-act="tab" data-v="timeline">Whole-game timeline</button><button data-act="tab" data-v="report">Log &amp; report</button></div>`;
  return h;
}

// Bar shown while a player is selected.
export function actionBar(X) {
  const { A, L, P } = X;
  if (!A.sel) return '';
  const p = A.sel, n = esc(X.name(p));
  const onc = L && onCourtOf(L).includes(p);
  const isGk = L && L.gk === p;
  const away = !P.R.avail[p];
  if (away) return `<div class="abar"><span>${n} is out</span><button class="pri" data-act="back">Back in</button><button data-act="desel">Cancel</button></div>`;
  const hint = isGk ? 'Tap a bench or court player to put in goal' : onc ? 'Tap a bench player to sub in, or a court player to swap spots' : 'Tap a court player to swap with';
  return `<div class="abar"><div class="hint"><b>${n}</b> · ${hint}</div><div class="row">${!isGk && L ? '<button data-act="togoal">🧤 To goal</button>' : ''}<button data-act="out">Out (hurt / left)</button><button data-act="desel">Cancel</button></div></div>`;
}

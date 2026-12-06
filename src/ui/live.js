import { esc, mmss, clockLabel, leftLabel, badge, strip, mins } from './common.js';
import { slotNames, onCourtOf, spread, health, scoreOf, sortEv, lanes, queue } from '../engine.js';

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
    h = `<section class="card next ${m.due ? 'due' : ''}"><div class="nhead"><h2>Up next · ${when}</h2>${m.kind === 'sub' ? `<button class="mini" data-act="later">+1 min</button>` : ''}</div>`;
    const rows = rowsOf(m, 0, X, true);
    h += rows || '';
    if (!rows && m.kind === 'half') h += `<div class="srow"><span class="stxt mut">Same five as the end of the 1st half</span><button class="pri sgo" data-act="doit">Keep ✓</button></div>`;
  }
  const later = moves.slice(1, 4).filter(r => r.kind !== 'start');
  if (later.length) {
    const brief = r => {
      const parts = [];
      if (r.gk && r.gk.to) parts.push('🧤 ' + esc(X.name(r.gk.to)));
      r.swaps.filter(s => !s.viaGk).forEach(s => parts.push(`${esc(X.name(s.in))}→${esc(X.name(s.out))}`));
      return `<b>~${r.kind === 'half' ? '2H' : leftLabel(r.t, c)}</b> ${parts.join(', ') || 'same'}`;
    };
    if (X.A.laterOpen) {
      h += `<div class="later"><button class="lsum" data-act="laterfold">Later ▴</button>${later.map((r, j) => `<div class="lrow"><span class="lt mut">~${r.kind === 'half' ? '2H' : leftLabel(r.t, c)}</span><div class="lsw">${rowsOf(r, j + 1, X, false)}</div></div>`).join('')}</div>`;
    } else {
      h += `<button class="lsum" data-act="laterfold"><span class="mut">Later ▾</span> ${later.slice(0, 2).map(brief).join(' · ')}</button>`;
    }
  }
  return h + '</section>';
}

// Health answers one question per kid: will they end the game fair? The live on/sat timer and
// the ±N so far are on the court tiles; nowCell is only used in the tapped-kid bar.
// A plain-words note appears under a kid only when something is amber or red.
const tone = lv => lv >= 3 ? 'bad' : lv >= 2 ? 'warn' : '';
export function nowCell(r, c) {
  if (r.where === 'away') return `<span class="hc away"><span class="hl">out ${mmss(r.cur * 60)}</span></span>`;
  const lim = r.where === 'field' ? c.maxStintMin : r.where === 'bench' ? c.maxSitMin : c.segLen / 60;
  const w = Math.min(100, 100 * r.cur / (lim * 1.5));
  const lbl = r.where === 'bench' ? 'sat' : r.where === 'gk' ? '🧤' : 'on';
  return `<span class="hc ${tone(r.nowLv)}"><i class="hf ${r.where}" style="width:${w.toFixed(1)}%"></i>${r.where === 'gk' ? '' : '<i class="hlim" style="left:66.7%"></i>'}<span class="hl">${lbl} ${mmss(r.cur * 60)}</span></span>`;
}
// Whole-game trend for one kid, on a minute scale shared by every row so bars compare:
// court so far (green), goal so far (yellow), what the plan still gives them (faded), line = even share.
const endOf = r => r.played + r.planMin;
export const trendScale = rows => Math.max(1, ...rows.map(r => Math.max(endOf(r), r.evenMin))) * 1.04;
export function trendBar(r, scale) {
  const pc = v => (100 * Math.max(0, v) / scale).toFixed(1) + '%';
  return `<span class="hc tb ${r.where === 'away' ? '' : tone(r.gameLv)}"><i class="tf" style="width:${pc(r.fieldM)}"></i><i class="tg" style="left:${pc(r.fieldM)};width:${pc(r.gkM)}"></i><i class="tp" style="left:${pc(r.played)};width:${pc(r.planMin)}"></i><i class="hlim" style="left:${pc(r.evenMin)}"></i></span>`;
}
export const trendLabel = (r, live) => `<span class="tl">${live && r.where !== 'away' ? `${Math.round(r.played)}<span class="mut">→</span>${Math.round(endOf(r))}` : Math.round(r.played)}</span>`;
// ---------- Health views (trial: pick one with the chips) ----------
export const HVIEWS = [['lanes', 'Lanes'], ['strips', 'Strips'], ['queue', 'Queue'], ['bars', 'Bars']];
const sgn = v => { const m = Math.round(v); return m > 0 ? '+' + m : m < 0 ? '−' + -m : '0'; };
const zone = v => Math.round(v) <= -5 || Math.round(v) >= 6 ? 'bad' : Math.round(v) <= -3 || Math.round(v) >= 4 ? 'warn' : 'ok';

// A. Lanes: balance vs fair over the whole game. Midline = fair, shaded band = normal rotation
// swing (±3). Solid = happened, dashed = the plan for the rest, so the dashed end is the finish.
export function laneSvg(l, c, now, Y, k) {
  const W = 300, Hh = 34, mid = Hh / 2;
  const x = t => (W * t / c.G).toFixed(1);
  const y = b => (mid - (Math.max(-Y, Math.min(Y, b)) / Y) * (mid - 2)).toFixed(1);
  const pts = a => a.map(([t, b]) => `${x(t)},${y(b)}`).join(' ');
  const band = (v, cls) => `<rect class="${cls}" x="0" y="${y(v)}" width="${W}" height="${(y(-v) - y(v)).toFixed(1)}"/>`;
  const id = 'ln' + k;
  // clip regions outside ±3 (amber) and ±5 (red) so the line only takes a colour when it leaves the band
  const clip = (v, nm) => `<clipPath id="${id}${nm}"><rect x="0" y="0" width="${W}" height="${y(v)}"/><rect x="0" y="${y(-v)}" width="${W}" height="${Hh}"/></clipPath>`;
  const line = (a, cls, extra = '') => a.length > 1 ? `<polyline class="${cls}" points="${pts(a)}" ${extra} vector-effect="non-scaling-stroke"/>` : '';
  const both = (a, dash) => line(a, 'lnz' + dash) + line(a, 'lnw' + dash, `clip-path="url(#${id}w)"`) + line(a, 'lnb' + dash, `clip-path="url(#${id}b)"`);
  const last = l.fut[l.fut.length - 1];
  return `<svg class="lane" viewBox="0 0 ${W} ${Hh}" preserveAspectRatio="none" aria-hidden="true"><defs>${clip(3, 'w')}${clip(5, 'b')}</defs>
    ${band(3, 'lband')}${l.gk.map(g => `<rect class="lgk${g.fut ? ' fut' : ''}" x="${x(g.a)}" y="0" width="${(x(g.b) - x(g.a)).toFixed(1)}" height="${Hh}"/>`).join('')}<line class="lzero" x1="0" x2="${W}" y1="${mid}" y2="${mid}" vector-effect="non-scaling-stroke"/>
    <line class="lht" x1="${x(c.H)}" x2="${x(c.H)}" y1="0" y2="${Hh}" vector-effect="non-scaling-stroke"/>
    ${both(l.past, '')}${both(l.fut, ' dash')}
    ${now > 0 && now < c.G ? `<line class="lnow" x1="${x(now)}" x2="${x(now)}" y1="0" y2="${Hh}" vector-effect="non-scaling-stroke"/>` : ''}
    <circle class="lend ${zone(last[1])}" cx="${x(last[0])}" cy="${y(last[1])}" r="2.6"/></svg>`;
}
const laneLabel = (l, live) => `<span class="ll"><b class="${zone(l.now)}c">${sgn(l.now)}</b>${live ? `<small class="${zone(l.end)}c">end ${Math.abs(Math.round(l.end)) <= 1 ? '✓' : sgn(l.end)}</small>` : ''}</span>`;
const laneNote = (r, l) => {
  if (r.where === 'away') return r.tag;
  if (r.lv < 2) return '';
  const e = Math.round(l.end);
  const plan = e <= -3 ? ` · plan still leaves ${-e} short → get them in` : Math.round(r.diff) <= -3 ? ' · plan catches up' : '';
  return r.tag.replace(/ · sat \d+ of \d+/, '') + plan;
};
const laneY = Ls => Math.min(12, Math.max(6, ...Object.values(Ls).flatMap(l => [...l.past, ...l.fut].map(q => Math.abs(q[1])))));
function lanesView(X, rows, live) {
  const Ls = lanes(X.P, X.now), Y = laneY(Ls);
  return rows.map((r, k) => { const l = Ls[r.p]; const note = laneNote(r, l); return `<button class="hrow ln lv${r.lv} ${r.where === 'away' ? 'out' : ''} ${X.A.sel === r.p ? 'sel' : ''}" data-act="tap" data-p="${r.p}">
    <span class="hn">${r.where === 'gk' ? '🧤 ' : ''}${esc(X.name(r.p))}</span>${laneSvg(l, X.c, X.now, Y, k)}${laneLabel(l, live)}
    ${note ? `<span class="hnote">${esc(note)}</span>` : ''}</button>`; }).join('');
}

// B. Strips: the whole-game timeline, three flat colours, and only what's decided ahead:
// planned goalie turns and this kid's next planned change.
export function flatStrip(X, p) {
  const { P, c, now } = X, pc = t => (100 * t / c.G).toFixed(2) + '%';
  const col = { field: 'var(--f1)', gk: 'var(--gk)', bench: 'var(--bn)' };
  let h = '';
  for (const s of P.R.st[p].segs) { const b = Math.min(s.b, now); if (b > s.a && col[s.s]) h += `<i style="left:${pc(s.a)};width:${pc(b - s.a)};background:${col[s.s]}"></i>`; }
  if (P.R.avail[p] && X.g.status !== 'done') {
    for (const s of P.future[p] || []) if (s.s === 'gk') h += `<i class="sgk" style="left:${pc(s.a)};width:${pc(s.b - s.a)}"></i>`;
    const m = P.moves.find(m => m.kind !== 'start' && (m.swaps.some(s => s.in === p || s.out === p) || (m.gk && (m.gk.to === p || m.gk.from === p))));
    if (m) {
      const isIn = m.swaps.some(s => s.in === p) || (m.gk && m.gk.to === p);
      h += `<b class="snext ${isIn ? 'in' : 'out'}" style="left:${pc(Math.max(m.t, now))}">${isIn ? '▲' : '▼'}</b>`;
    }
  }
  if (now > 0 && now < c.G) h += `<i class="snow" style="left:${pc(now)}"></i>`;
  return `<span class="fstrip">${h}<i class="sht" style="left:50%"></i></span>`;
}
const stripLabel = r => `<span class="ll"><b>${Math.round(r.played)}m</b><small class="${zone(r.diff)}c">${sgn(r.diff)} vs fair</small></span>`;
function stripsView(X, rows) {
  return rows.map(r => `<button class="hrow ln lv${r.lv} ${r.where === 'away' ? 'out' : ''} ${X.A.sel === r.p ? 'sel' : ''}" data-act="tap" data-p="${r.p}">
    <span class="hn">${r.where === 'gk' ? '🧤 ' : ''}${esc(X.name(r.p))}</span>${flatStrip(X, r.p)}${stripLabel(r)}
    ${r.lv >= 2 || r.where === 'away' ? `<span class="hnote">${esc(r.tag)}</span>` : ''}</button>`).join('');
}

// C. Queue: who most needs to go in, and who most needs to come off, with why.
function queueView(X) {
  const Q = queue(X.P, X.HL), { c } = X;
  const item = (r, side) => `<button class="qrow ${r.next ? 'next' : ''} lv${r.lv} ${X.A.sel === r.p ? 'sel' : ''}" data-act="tap" data-p="${r.p}">
    <span class="qn">${r.next ? (side === 'in' ? '▲ ' : '▼ ') : ''}${esc(X.name(r.p))}</span>
    <span class="qs"><span class="${r.lv >= 3 ? 'badc' : r.lv >= 2 ? 'warnc' : 'mut'}">${side === 'in' ? 'sat' : 'on'} ${mmss(r.cur * 60)}</span> · <b class="${zone(r.diff)}c">${sgn(r.diff)}</b> · ${esc(r.why)}</span></button>`;
  const m = Q.move, nextGk = X.P.moves.find(x => x.gk && x.gk.to && x.kind !== 'start' && x.t > X.now + 5);
  const gk = Q.gk ? `<div class="small mut">🧤 ${esc(X.name(Q.gk.p))} in goal ${mmss(Q.gk.cur * 60)}${nextGk ? ` · next 🧤 ${esc(X.name(nextGk.gk.to))} ${nextGk.kind === 'half' ? 'at halftime' : '~' + leftLabel(nextGk.t, c)}` : ''}</div>` : '';
  const away = Object.values(X.HL).filter(r => r.where === 'away');
  return `<div class="queue"><div><h3>Next in</h3>${Q.bench.map(r => item(r, 'in')).join('') || '<div class="mut small">Nobody on the bench</div>'}</div>
    <div><h3>Next off</h3>${Q.court.map(r => item(r, 'out')).join('')}</div></div>${gk}
    ${away.length ? `<div class="small mut">Out: ${away.map(r => esc(X.name(r.p))).join(', ')}</div>` : ''}
    ${m && m.kind === 'sub' ? '<div class="small mut">▲▼ = in the next suggested change. ±N = minutes vs fair so far.</div>' : ''}`;
}

// D. Bars: whole-game bar per kid (previous version, kept to compare).
function barsView(X, rows, live) {
  const scale = trendScale(rows);
  return rows.map(r => `<button class="hrow lv${r.lv} ${r.where === 'away' ? 'out' : ''} ${X.A.sel === r.p ? 'sel' : ''}" data-act="tap" data-p="${r.p}">
      <span class="hn">${r.where === 'gk' ? '🧤 ' : ''}${esc(X.name(r.p))}</span>${trendBar(r, scale)}${trendLabel(r, live)}
      ${r.lv >= 2 || r.where === 'away' ? `<span class="hnote">${esc(r.tag)}</span>` : ''}</button>`).join('');
}

const HELP = {
  lanes: c => `Each lane is the whole game, left to right. The middle line is fair. Above it = ahead of an even share, below = behind.<br>
    The shaded band is normal rotation swing (±3 min): dips inside it are fine. The line turns amber/red only when it leaves the band.<br>
    Solid = what happened, dashed = what the plan does with the rest, so <b>where the dashed line ends is how they finish</b>. Yellow wash = in goal (faded = planned turn). Goal minutes count ${Math.round(c.gkWeight * 100)}%.<br>
    Numbers: now vs fair · <b>end</b> = where the plan leaves them.`,
  strips: () => `Whole game, left to right: on court (green), in goal (yellow), sitting (grey). Ahead of now only what's decided: planned goal turns (outlined) and the kid's next planned change (▲ in, ▼ off).<br>
    Numbers: minutes played · ahead/behind an even share so far.`,
  queue: () => `Bench kids ranked by who most needs to go in; court kids by who most needs a rest. ▲▼ marks kids already in the next suggested change. ±N = minutes vs fair so far (goal counts less).`,
  bars: c => `Minutes for the whole game: on court so far (green), in goal (yellow), and what the plan still gives them (faded). Numbers are minutes now → by the end.<br>
    The line is an even share of court time. Goal minutes count ${Math.round(c.gkWeight * 100)}%, so goalies end a little past it on purpose.`,
};

function healthCard(X) {
  const { P, g, c } = X;
  const rows = Object.values(X.HL);
  if (!rows.length || !P.R.L) return '';
  // problems first, then whoever the plan leaves furthest under an even share
  rows.sort((a, b) => (a.where === 'away') - (b.where === 'away') || b.lv - a.lv || (endOf(a) - a.evenMin) - (endOf(b) - b.evenMin));
  const live = g.status !== 'done';
  const v = HVIEWS.some(h => h[0] === X.A.hview) ? X.A.hview : 'lanes';
  const issues = rows.filter(r => r.lv >= 2).length;
  const sp = spread(P);
  const fair = sp <= 3 ? '<span class="okc">plan ends fair ✓</span>' : `<span class="${sp <= 5 ? 'warnc' : 'badc'}">plan ends ${Math.round(sp)}m apart</span>`;
  const head = issues ? `<span class="badc">${issues} need${issues > 1 ? '' : 's'} a look</span>` : '<span class="okc">everyone OK</span>';
  const body = v === 'queue' ? queueView(X) : `<div class="health">${v === 'lanes' ? lanesView(X, rows, live) : v === 'strips' ? stripsView(X, rows) : barsView(X, rows, live)}</div>`;
  return `<section class="card"><div class="row sp"><h2>Health</h2><span class="small">${live ? head + ' · ' : ''}${fair}</span></div>
    <div class="hviews">${HVIEWS.map(([k, l]) => `<button class="mini ${k === v ? 'on' : ''}" data-act="hview" data-v="${k}">${l}</button>`).join('')}</div>
    ${body}
    <details class="hk"><summary class="small">How to read this</summary><div class="small mut">${HELP[v](c)}<br>
      Kids marked out stay at the bottom. A note shows only when someone needs a look.</div></details></section>`;
}

function tile(p, X, where, slotName) {
  const { P, now, A, c } = X, x = P.R.st[p], n = X.name(p);
  const bal = (X.HL[p]?.diff ?? 0) * 60;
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
  const r = X.HL[p];
  const v = X.A.hview || 'lanes';
  let trend = r ? `${trendBar(r, trendScale(Object.values(X.HL)))}${trendLabel(r, X.g.status !== 'done')}` : '';
  if (r && v === 'lanes') { const Ls = lanes(X.P, X.now); trend = laneSvg(Ls[p], X.c, X.now, laneY(Ls), 'a') + laneLabel(Ls[p], X.g.status !== 'done'); }
  else if (r && v === 'strips') trend = flatStrip(X, p) + stripLabel(r);
  const facts = r ? `<div class="afacts">${nowCell(r, X.c)}<span class="atr ${v === 'lanes' || v === 'strips' ? 'ln' : ''}">${trend}</span><span class="small ${r.lv >= 3 ? 'badc' : r.lv >= 2 ? 'warnc' : 'mut'}">${r.lv >= 1 ? esc(r.tag) : `${Math.round(r.half)}m this half`}</span></div>` : '';
  return `<div class="abar"><div class="hint"><b>${n}</b> · ${hint}</div>${facts}<div class="row">${!isGk && L ? '<button data-act="togoal">🧤 To goal</button>' : ''}<button data-act="out">Out (hurt / left)</button><button data-act="desel">Cancel</button></div></div>`;
}

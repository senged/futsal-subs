import { esc, mmss, clockLabel, leftLabel, badge, strip, mins } from './common.js';
import { slotNames, onCourtOf, spread, segOf } from '../engine.js';

const moveTitle = (m, X) => {
  const { c, now } = X;
  if (m.kind === 'start') return 'Starting five';
  if (m.kind === 'half') return '2nd-half lineup';
  if (m.due || m.t <= now + 5) return 'Change due now';
  return `Next ~${leftLabel(m.t, c)} <span class="mut" data-until="${m.t}">in ${mmss(m.t - now)}</span>`;
};

function swapLines(m, X, compact) {
  const n = X.name, sn = slotNames(X.c.onCourt), out = [];
  if (m.gk && m.gk.to) out.push(`<span class="gkc">🧤 ${esc(n(m.gk.to))}</span>${m.gk.from ? ` <span class="mut">for ${esc(n(m.gk.from))}</span>` : ''}`);
  for (const s of m.swaps) {
    out.push(`<span class="in">▲ ${esc(n(s.in))}</span> <span class="mut">for</span> <span class="out">${esc(n(s.out))} ▼</span>${compact ? '' : ` <span class="mut small">${sn[s.slot] || ''}</span>`}${s.pinned ? ' 📌' : ''}`);
  }
  if (!out.length && m.kind === 'half') out.push('<span class="mut">Same five as the end of the 1st half</span>');
  return out;
}

function nextCard(X) {
  const { P, g, c } = X;
  if (g.status === 'done') return '';
  const moves = P.moves;
  if (!moves.length) return `<section class="card next"><div class="mut">No more changes suggested this game.</div></section>`;
  const m = moves[0];
  let h = `<section class="card next ${m.due ? 'due' : ''}"><div class="row sp"><h2>${moveTitle(m, X)}</h2></div>`;
  if (m.kind === 'start') {
    h += `<div class="lines"><div>🧤 <b>${esc(X.name(m.after.gk))}</b> · ${m.after.slots.map(p => esc(X.name(p))).join(', ')}</div></div>`;
    h += `<div class="row"><button class="pri big" data-act="doit">Use this five</button><span class="mut small">or tap tiles below to change it</span></div>`;
  } else {
    h += `<div class="lines">${swapLines(m, X).map(l => `<div>${l}</div>`).join('')}</div>`;
    h += `<div class="row"><button class="pri big" data-act="doit">Done ✓</button><button data-act="later">Later +1m</button><button data-act="editmove" data-i="0">Change</button></div>`;
  }
  const rest = moves.slice(1, 3);
  if (rest.length) h += `<div class="then">${rest.map((r, i) => `<button class="thenrow" data-act="editmove" data-i="${i + 1}"><span class="mut">then ~${r.kind === 'half' ? '2H start' : leftLabel(r.t, c)}</span> ${swapLines(r, X, true).join(' · ')}</button>`).join('')}</div>`;
  return h + '</section>';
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

export function alertLine(X) {
  const { al, P } = X;
  const sp = spread(P);
  const fair = sp <= 3 ? `<span class="okc">Fair ✓</span>` : sp <= 5 ? `<span class="warnc">Ends ${Math.round(sp)}m apart</span>` : `<span class="badc">Ends ${Math.round(sp)}m apart</span>`;
  if (!al.length) return `<button class="alert ok" data-act="sheet" data-v="alerts">${fair} <span class="mut">no alerts</span></button>`;
  const a = al[0];
  return `<button class="alert lv${a.lv}" data-act="sheet" data-v="alerts">${a.lv >= 3 ? '⚠' : '•'} ${esc(a.text)}${al.length > 1 ? ` <span class="mut">(${al.length - 1} more)</span>` : ''} · ${fair}</button>`;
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
  h += `<section class="card clock">
    <div class="row sp"><div class="half">${(ck.half || 1)}H</div><button class="bigclock" data-act="sheet" data-v="setclock" id="clk">${mmss(rem)}</button>${clockBtn}</div>
    <div class="row sp adj"><button data-act="adj" data-v="-60">−1m</button><button data-act="adj" data-v="-10">−10s</button><button data-act="adj" data-v="10">+10s</button><button data-act="adj" data-v="60">+1m</button></div>
    <div class="row sp score"><button class="sbtn" data-act="goal" data-v="us">+ Us</button><div class="sc" data-act="tab" data-v="report"><b>${P.R.score.us}</b> – <b>${P.R.score.them}</b></div><button class="sbtn them" data-act="goal" data-v="them">+ Them</button></div>
    ${alertLine(X)}
  </section>`;
  h += nextCard(X);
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
  h += `<section class="card"><div class="row sp"><h2>Activity</h2><span class="mut small"><i class="key f2"></i>field <i class="key gk"></i>goal <i class="key bn"></i>bench · − = short</span></div>${activity(X)}<div class="row"><button data-act="tab" data-v="timeline">Full timeline</button><button data-act="tab" data-v="report">Log &amp; report</button></div></section>`;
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

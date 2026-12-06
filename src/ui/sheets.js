import { esc, mmss, clockLabel } from './common.js';
import { onCourtOf, sortEv, slotNames } from '../engine.js';

const wrap = (title, body) => `<div class="scrim" data-act="close"></div><div class="sheet" role="dialog" aria-label="${esc(title)}"><div class="row sp"><h2>${title}</h2><button data-act="close">Close</button></div>${body}</div>`;

export function sheet(X) {
  const { A, g, c, P, now } = X;
  const s = A.sheet;
  if (!s) return '';
  const n = X.name;
  const avail = P.R.ids.filter(p => P.R.avail[p]);
  if (s.type === 'alerts') {
    return wrap('Watch', X.al.length ? X.al.map(a => `<div class="alert lv${a.lv}">${esc(a.text)}</div>`).join('') : '<div class="mut">Nothing to watch right now.</div>');
  }
  if (s.type === 'score') {
    const goals = sortEv(g).filter(e => e.kind === 'goal');
    const ours = goals.filter(e => e.side === 'us'), theirs = goals.length - ours.length;
    return wrap('Score', `
      <h3>Them</h3>
      <div class="row stepper"><button data-act="themminus" ${theirs ? '' : 'disabled'} aria-label="Remove a goal for them">−</button><b>${theirs}</b><button data-act="themplus" aria-label="Add a goal for them">+</button></div>
      <h3>Us · ${ours.length}</h3>
      ${ours.map(e => `<div class="row sp grow"><button class="link" data-act="sheet" data-v="scorer" data-id="${e.id}"><b>${clockLabel(e.t, c)}</b> ${e.scorer ? esc(n(e.scorer)) : '<span class="mut">no scorer</span>'}</button><button class="small danger" data-act="delgoal" data-id="${e.id}">${A.confirm === 'ev' + e.id ? 'Tap again to remove' : 'Remove'}</button></div>`).join('') || '<div class="mut small">No goals for us yet.</div>'}
      <div class="row"><button data-act="addgoal" data-v="us">+ Our goal</button><button class="pri" data-act="close">Done</button></div>
      <div class="mut small">Tap one of our goals to change the scorer or time. ↶ Undo works here too.</div>`);
  }
  if (s.type === 'more') {
    const ck = g.clock || { half: 1 }, h = ck.half || 1, done = g.status === 'done';
    return wrap('Clock & game', `
      ${done ? '' : `<h3>Nudge the clock</h3><div class="row sp adj"><button data-act="adj" data-v="-60">−1m</button><button data-act="adj" data-v="-10">−10s</button><button data-act="adj" data-v="10">+10s</button><button data-act="adj" data-v="60">+1m</button></div>
      <h3>Match the ref's clock</h3><div class="row"><input id="clkin" inputmode="numeric" placeholder="time left, e.g. 21:30" autocomplete="off"><button class="pri" data-act="setclk">Set</button></div>
      ${c.halves > 1 ? `<div class="row"><button data-act="sethalf" data-v="${h === 2 ? 1 : 2}">Switch to ${h === 2 ? '1st' : '2nd'} half</button></div>` : ''}`}
      <h3>Game</h3><div class="row"><button data-act="sheet" data-v="score">Edit score</button><button data-act="tab" data-v="timeline">Timeline &amp; goalies</button><button data-act="tab" data-v="report">Log &amp; report</button></div>
      ${done ? '<div class="row"><button data-act="reopen">Reopen game</button></div>' : `<div class="row"><button class="danger" data-act="finishask">${A.confirm === 'finish' ? 'Tap again to finish the game' : 'Finish game now'}</button></div>`}
      <div class="mut small">Game bar: shaded = played · 🧤 yellow tick = goalie turn · dark tick = sub done · faint tick = planned · dots = goals.</div>`);
  }
  if (s.type === 'setclock') {
    const ck = g.clock || { half: 1 };
    return wrap('Set the clock', `<div class="mut">Type the time left in the ${ck.half === 2 ? '2nd' : '1st'} half, as the ref's clock shows it.</div>
      <div class="row"><input id="clkin" inputmode="numeric" placeholder="m:ss e.g. 21:30" autocomplete="off" autofocus><button class="pri" data-act="setclk">Set</button></div>
      <div class="row">${c.halves > 1 ? `<button data-act="sethalf" data-v="${ck.half === 2 ? 1 : 2}">Switch to ${ck.half === 2 ? '1st' : '2nd'} half</button>` : ''}</div>`);
  }
  if (s.type === 'scorer') {
    const e = (g.events || []).find(x => x.id === s.id);
    if (!e) return '';
    // who was on court when the goal happened
    let onAt = [];
    for (const x of sortEv(g)) { if (x.t > e.t) break; if (x.kind === 'line') onAt = [...x.slots, x.gk].filter(Boolean); }
    const everyone = X.team.players.filter(p => p.active !== false || p.id === e.scorer || p.id === e.assist).map(p => p.id);
    const others = everyone.filter(p => !onAt.includes(p));
    const field = s.field || 'scorer';
    const cur = e[field];
    const h = e.t >= c.H && c.halves > 1 ? 2 : 1;
    const timeRow = `<div class="timerow"><span class="mut small">Time left</span><input id="gt" inputmode="numeric" value="${mmss(h * c.H - e.t)}" autocomplete="off">${c.halves > 1 ? `<select id="gh"><option value="1" ${h === 1 ? 'selected' : ''}>1st half</option><option value="2" ${h === 2 ? 'selected' : ''}>2nd half</option></select>` : ''}<button data-act="goaltime">Set time</button></div>`;
    const sideRow = `<div class="row"><button data-act="goalside">${e.side === 'us' ? 'It was their goal' : 'It was our goal'}</button><button class="danger" data-act="delev" data-id="${e.id}">${A.confirm === 'ev' + e.id ? 'Tap again to delete goal' : 'Delete goal'}</button></div>`;
    if (e.side !== 'us') return wrap(`Their goal · ${clockLabel(e.t, c)}`, timeRow + sideRow + '<div class="row"><button class="pri" data-act="close">Done</button></div>');
    return wrap(field === 'assist' ? 'Assist by?' : `Goal! ${clockLabel(e.t, c)} — who scored?`, `
      <div class="pick big">${onAt.map(p => `<button class="${cur === p ? 'on' : ''}" data-act="setscorer" data-p="${p}">${esc(n(p))}</button>`).join('')}</div>
      ${s.more || !onAt.length ? `<div class="pick">${others.map(p => `<button class="${cur === p ? 'on' : ''}" data-act="setscorer" data-p="${p}">${esc(n(p))}</button>`).join('')}</div>` : `<button data-act="scorermore">Bench / other…</button>`}
      <div class="row"><button data-act="setscorer" data-p="">${field === 'assist' ? 'No assist' : cur ? 'No scorer' : 'Skip'}</button>${field === 'scorer' && e.scorer ? '<button data-act="scorerassist">Add assist</button>' : ''}</div>
      ${field === 'scorer' ? timeRow + sideRow : ''}`);
  }
  if (s.type === 'gkseg') {
    const i = s.i, cur = (g.gkPlan || {})[i];
    return wrap(`Goalie · turn ${i + 1}`, `<div class="pick">${avail.map(p => {
      const pl = X.team.players.find(q => q.id === p);
      return `<button class="${cur === p ? 'on' : ''}" data-act="setgk" data-i="${i}" data-p="${p}">${esc(n(p))}${pl?.gkOk ? ' 🧤' : ''}</button>`;
    }).join('')}</div><div class="row"><button data-act="setgk" data-i="${i}" data-p="">Automatic</button></div>`);
  }
  if (s.type === 'swap') {
    const m = P.moves[s.i];
    if (!m || !m.before) return '';
    const before = m.before, onc = before.slots.filter(Boolean);
    const bench = avail.filter(p => p !== before.gk && !onc.includes(p) && !(m.gk && m.gk.to === p));
    const d = s.draft, changed = d.out !== s.orig.out || d.in !== s.orig.in;
    const pinned = (g.pins || []).some(p => p.out === s.orig.out && p.in === s.orig.in);
    const L = P.R.L, canNow = L && L.slots.includes(d.out) && !onCourtOf(L).includes(d.in);
    const when = s.i === 0 ? 'Up next' : `Planned ~${clockLabel(m.t, c)}`;
    return wrap(`${when}: ${esc(n(d.in))} for ${esc(n(d.out))}`, `
      <h3>Going on</h3><div class="pick">${bench.map(p => `<button class="${d.in === p ? 'on' : ''}" data-act="swin" data-p="${p}">${esc(n(p))}</button>`).join('')}</div>
      <h3>Coming off</h3><div class="pick">${onc.map(p => `<button class="${d.out === p ? 'on out' : ''}" data-act="swout" data-p="${p}">${esc(n(p))}</button>`).join('')}</div>
      <div class="mut small"><b>Save to plan</b> only changes the plan (📌), the rest re-plans around it. <b>Sub now</b> makes the swap on court. Both can be undone.</div>
      <div class="row"><button class="pri" data-act="saveswap" ${changed ? '' : 'disabled'}>Save to plan</button>${canNow ? '<button data-act="swapnow">Sub now</button>' : ''}${pinned ? '<button data-act="unpinswap">Back to suggestion</button>' : ''}</div>`);
  }
  if (s.type === 'out') {
    const p = s.p, L = P.R.L, onc = L && onCourtOf(L).includes(p);
    const bench = avail.filter(q => !(L && onCourtOf(L).includes(q)));
    return wrap(`${esc(n(p))} is out`, onc ? `<div class="mut">Who replaces ${esc(n(p))}?</div><div class="pick big">${bench.map(q => `<button data-act="outrep" data-p="${q}">${esc(n(q))}</button>`).join('')}</div><button data-act="outrep" data-p="">Nobody yet</button>` :
      `<div class="mut">${esc(n(p))} won't be suggested and their fair share stops counting until they're back.</div><button class="pri" data-act="outrep" data-p="">Mark out</button>`);
  }
  if (s.type === 'addline') {
    return wrap('Add a missed change', `<div class="mut">When did it happen? Next you'll set who was on from then.</div>
      <div class="timerow"><span class="mut small">Time left</span><input id="alt" inputmode="numeric" placeholder="m:ss" autocomplete="off">${c.halves > 1 ? `<select id="alh"><option value="1">1st half</option><option value="2">2nd half</option></select>` : ''}<button class="pri" data-act="addlinego">Next</button></div>`);
  }
  if (s.type === 'editev') {
    const isNew = s.newT != null;
    const e = isNew ? { id: '', kind: 'line', t: s.newT } : (g.events || []).find(x => x.id === s.id);
    if (!e) return '';
    const d = s.draft;
    const h = e.t >= c.H && c.halves > 1 ? 2 : 1;
    let body = `<div class="row"><label>Time left in ${h === 2 ? '2nd' : '1st'} half <input id="evt" inputmode="numeric" value="${d.time ?? mmss(h * c.H - e.t)}" size="6"></label></div>`;
    if (e.kind === 'line') {
      const sn = slotNames(c.onCourt);
      const kid = (p, label, slot) => p
        ? `<button class="${d.sel === p ? 'sel' : ''} ${slot === 'gk' ? 'gkb on' : slot != null ? 'on' : ''}" data-act="evtap" data-p="${p}">${esc(n(p))}${label ? `<small> ${label}</small>` : ''}</button>`
        : `<button class="empty" data-act="evtap" data-t="${slot}"><small>empty ${label}</small></button>`;
      const onc = [d.gk, ...d.slots];
      const bench = X.team.players.filter(p => p.active !== false && !onc.includes(p.id)).map(p => p.id);
      body += `<div class="mut small">Tap two kids to swap them${d.sel ? ` · <b>${esc(n(d.sel))}</b> selected` : ''}.</div>
        <h3>Goal</h3><div class="pick">${kid(d.gk, '', 'gk')}</div>
        <h3>Court</h3><div class="pick">${Array.from({ length: c.field }, (_, i) => kid(d.slots[i], sn[i], i)).join('')}</div>
        <h3>Bench</h3><div class="pick">${bench.map(p => kid(p, '', null)).join('') || '<span class="mut small">nobody</span>'}</div>
      ${isNew ? '<div class="mut small">This lineup holds until the next logged change.</div>' : '<label class="cb"><input type="checkbox" id="evcarry" checked> Fix later entries too (when one name was wrong)</label>'}`;
      const ok = d.gk && d.slots.filter(Boolean).length === c.field;
      body += `<div class="row"><button class="pri" data-act="saveev" ${ok ? '' : 'disabled'}>${ok ? 'Save' : `Pick 1 goalie and ${c.field} on court`}</button>`;
    } else body += `<div class="row"><button class="pri" data-act="saveev">Save time</button>`;
    body += isNew ? '</div>' : `<button class="danger" data-act="delev" data-id="${e.id}">${A.confirm === 'ev' + e.id ? 'Tap again to delete' : 'Delete entry'}</button></div>`;
    return wrap(`${isNew ? 'New change' : 'Fix entry'} · ${clockLabel(e.t, c)}`, body);
  }
  if (s.type === 'update') return wrap('Update ready', '<div>A new version is downloaded.</div><button class="pri" data-act="reload">Reload now</button>');
  if (s.type === 'finished') return wrap('Game finished', `<div>Save a backup to Files so this game is safe even if the phone is lost.</div><div class="row"><button class="pri" data-act="backup">Save backup</button><button data-act="share">Share summary</button><button data-act="close">Later</button></div>`);
  return '';
}

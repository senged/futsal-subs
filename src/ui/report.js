import { esc, mins, clockLabel, strip } from './common.js';
import { report, season, slotNames, sortEv, cfg, onCourtOf } from '../engine.js';

export function reportView(X) {
  const { team, g, c, now } = X;
  const r = report(team, g, now);
  const n = X.name;
  const sn = slotNames(c.onCourt);
  let h = `<section class="card"><div class="row sp"><h2>${esc(g.name)}</h2><span class="mut">${esc(g.date || '')} · ${g.status}</span></div>
    <details><summary class="small">Edit name / date</summary><div class="row"><input data-ch="gmeta" data-k="name" value="${esc(g.name)}" aria-label="Game name" autocomplete="off"><input type="date" data-ch="gmeta" data-k="date" value="${esc(g.date || '')}" aria-label="Date"></div></details>
    <button class="final" data-act="sheet" data-v="score" aria-label="Edit score"><b>${r.score.us}</b> – <b>${r.score.them}</b><small class="mut">edit</small></button>
    <div class="row">${g.status === 'done' ? '<button data-act="reopen">Reopen game</button>' : '<button data-act="finish">Finish game</button>'}<button class="pri" data-act="share">Share summary</button><button data-act="backup">Save backup</button></div></section>`;
  // goals
  h += `<section class="card"><h2>Goals</h2>${r.goals.length ? r.goals.map(e => `<button class="mrow" data-act="sheet" data-v="scorer" data-id="${e.id}"><b>${clockLabel(e.t, c)}</b> ${e.side === 'us' ? `⚽ Us — ${e.scorer ? esc(n(e.scorer)) : '<span class="warnc">? tap to add scorer</span>'}${e.assist ? ` <span class="mut">(assist ${esc(n(e.assist))})</span>` : ''}` : '<span class="mut">Them</span>'}</button>`).join('') : '<span class="mut">No goals logged.</span>'}
    <div class="row"><button data-act="addgoal" data-v="us">+ Our goal</button><button data-act="addgoal" data-v="them">+ Their goal</button><span class="mut small">tap a goal to fix time or scorer</span></div></section>`;
  // minutes
  const rows = [...r.rows].sort((a, b) => b.total - a.total);
  h += `<section class="card"><h2>Playing time</h2><div class="scroll"><table><tr><th>Player</th><th>Total</th><th>Field</th><th>Goal</th><th title="credit vs even share; goal minutes count ${Math.round(c.gkWeight * 100)}%">Fair ±</th><th>Shifts</th><th>Long sit</th><th>⚽</th>${c.showPM ? '<th>+/−</th>' : ''}</tr>
    ${rows.map(x => `<tr><td>${esc(n(x.p))}</td><td><b>${mins(x.total)}</b></td><td>${mins(x.field)}</td><td>${x.gk ? mins(x.gk) : ''}</td><td>${fmtBal(x.vsEven)}</td><td>${x.stints}</td><td>${mins(x.longestSit)}</td><td>${x.goals || ''}</td>${c.showPM ? `<td>${x.pm > 0 ? '+' : ''}${x.pm}</td>` : ''}</tr>`).join('')}</table></div>
    <div class="mut small">Fair ± compares to an even share of the time each kid was available. Goal minutes count ${Math.round(c.gkWeight * 100)}%, so goalies earn a little extra field time.</div>
    <div class="activity">${rows.map(x => `<div class="arow"><span class="an">${esc(n(x.p))}</span>${strip(x.segs.filter(s => s.s !== 'away'), null, c, null, { upto: r.R.now })}<span class="proj">${mins(x.total)}</span></div>`).join('')}</div>
    <details><summary>Minutes by position</summary>${rows.map(x => `<div class="small"><b>${esc(n(x.p))}</b> ${Object.entries(x.pos).filter(([, v]) => v > 30).map(([k, v]) => `${sn[k]} ${mins(v)}`).join(' · ') || '<span class="mut">—</span>'}${x.gk ? ` · Goal ${mins(x.gk)}` : ''}</div>`).join('')}</details></section>`;
  // log
  const ev = sortEv(g);
  let prev = null;
  h += `<section class="card"><div class="row sp"><h2>Log</h2><span class="mut small">tap an entry to fix it</span></div><div class="row"><button data-act="addline">+ Add a missed change</button></div>${ev.length ? ev.map(e => {
    let txt = '';
    if (e.kind === 'line') {
      const cur = [e.gk, ...e.slots].filter(Boolean);
      if (!prev) txt = `Start: 🧤 ${esc(n(e.gk))} · ${e.slots.filter(Boolean).map(p => esc(n(p))).join(', ')}`;
      else {
        const before = new Set(onCourtOf(prev)), inn = cur.filter(p => !before.has(p)), out = [...before].filter(p => !cur.includes(p));
        const parts = [];
        if (inn.length) parts.push(`<span class="in">IN</span> ${inn.map(p => esc(n(p))).join(', ')} <span class="out">OUT</span> ${out.map(p => esc(n(p))).join(', ')}`);
        if (prev.gk !== e.gk) parts.push(`🧤 ${esc(n(e.gk))}`);
        if (!parts.length) parts.push('<span class="mut">spots swapped</span>');
        txt = parts.join(' · ');
      }
      prev = e;
    } else if (e.kind === 'goal') txt = e.side === 'us' ? `⚽ Goal us${e.scorer ? ' — ' + esc(n(e.scorer)) : ''}` : '⚽ Goal them';
    else if (e.kind === 'avail') txt = `${esc(n(e.p))} ${e.on ? 'back in' : 'out (hurt/left)'}`;
    return `<button class="mrow" data-act="sheet" data-v="editev" data-id="${e.id}"><b>${clockLabel(e.t, c)}</b> ${txt}</button>`;
  }).join('') : '<span class="mut">Nothing logged yet.</span>'}</section>`;
  return h;
}
const fmtBal = s => { const m = Math.round(s / 60); return m > 0 ? `<span class="okc">+${m}</span>` : m < 0 ? `<span class="${m <= -3 ? 'badc' : 'warnc'}">−${-m}</span>` : '±0'; };

export function gamesView(X) {
  const { team, A } = X;
  const gone = A.games.filter(g => g.deletedAt).sort((a, b) => b.deletedAt - a.deletedAt);
  const games = [...A.games.filter(g => !g.deletedAt)].sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.seq - a.seq);
  const today = new Date().toISOString().slice(0, 10);
  let h = `<section class="card"><h2>New game</h2><div class="row"><input id="opp" placeholder="Opponent, e.g. Lions" autocomplete="off"><input id="gdate" type="date" value="${today}"><button class="pri" data-act="newgame">Create</button></div></section>`;
  h += `<section class="card"><h2>Games</h2>${games.map(x => {
    const sc = (x.events || []).filter(e => e.kind === 'goal');
    const us = sc.filter(e => e.side === 'us').length, them = sc.length - us;
    return `<div class="row sp grow ${x.id === X.g?.id ? 'cur' : ''}"><button class="link" data-act="open" data-id="${x.id}"><b>${esc(x.name)}</b> <span class="mut">${esc(x.date || '')} · ${x.status}${sc.length || x.status !== 'planned' ? ` · ${us}–${them}` : ''}</span></button><button class="small" data-act="delgame" data-id="${x.id}">${A.confirm === x.id ? 'Tap again to delete' : 'Delete'}</button></div>`;
  }).join('') || '<span class="mut">No games yet.</span>'}
    ${gone.length ? `<details><summary>Recently deleted (${gone.length})</summary>${gone.map(x => `<div class="row sp"><span>${esc(x.name)} <span class="mut small">${esc(x.date || '')} · gone for good in ${Math.max(1, 30 - Math.floor((Date.now() - x.deletedAt) / 864e5))} days</span></span><button class="small" data-act="restoregame" data-id="${x.id}">Restore</button></div>`).join('')}</details>` : ''}</section>`;
  const se = season(team, A.games);
  const c = cfg(team);
  const ids = team.players.map(p => p.id).filter(p => se[p]);
  h += `<section class="card"><h2>Season</h2><div class="mut small">Finished games only.</div>${ids.length ? `<div class="scroll"><table><tr><th>Player</th><th>Games</th><th>Avg min</th><th>% avail</th><th>Goal min</th><th>Fair ±</th><th>⚽</th></tr>${ids.map(p => { const s = se[p]; return `<tr><td>${esc(X.name(p))}</td><td>${s.games}</td><td>${Math.round(s.sec / s.games / 60)}</td><td>${Math.round(100 * s.sec / s.availSec)}%</td><td>${mins(s.gk)}</td><td>${fmtBal(s.vsEven)}</td><td>${s.goals || ''}</td></tr>`; }).join('')}</table></div>` : '<span class="mut">Finish a game to start the season record.</span>'}</section>`;
  return h;
}

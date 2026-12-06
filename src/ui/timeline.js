import { esc, leftLabel, clockLabel } from './common.js';
import { activity, rowsOf } from './live.js';
import { slotNames } from '../engine.js';

export function timeline(X) {
  const { P, c, g } = X;
  const n = c.gkSegs * c.halves;
  const segLabel = i => {
    const a = i * c.segLen, h = Math.floor(a / c.H) + 1;
    return `${h}H ${leftLabel(a, c)}`;
  };
  const actualGk = i => {
    const mid = (i + 0.5) * c.segLen;
    for (const p of P.R.ids) if (P.R.st[p].segs.some(s => s.s === 'gk' && s.a <= mid && s.b > mid)) return p;
    return null;
  };
  const nowSeg = Math.floor(Math.min(X.now, c.G - 1) / c.segLen);
  let h = `<section class="card"><div class="row sp"><h2>Goalie plan</h2><span class="mut small">tap to choose · 📌 = your pick</span></div><div class="gkplan">`;
  for (let i = 0; i < n; i++) {
    const past = i < nowSeg && P.R.L;
    const p = past ? actualGk(i) : P.gp.plan[i];
    const pinned = (g.gkPlan || {})[i];
    h += `<button class="gkseg ${past ? 'past' : ''} ${pinned && !past ? 'pinned' : ''}" ${past ? 'disabled' : `data-act="sheet" data-v="gkseg" data-i="${i}"`}><small>${segLabel(i)}</small><b>${p ? esc(X.name(p)) : '—'}</b><small>${past ? 'done' : pinned ? '📌' : 'auto'}</small></button>`;
  }
  h += `</div><div class="mut small">"auto" rotates through kids marked willing in Team, fewest goalie minutes first.</div></section>`;
  h += `<section class="card"><div class="row sp"><h2>Whole game</h2><span class="mut small">solid = happened · faded = projected · min (goal)</span></div>${activity(X, { big: true, full: true })}</section>`;
  const moves = P.moves;
  h += `<section class="card"><h2>Coming changes</h2>${moves.length ? moves.map((m, i) => {
    const when = m.kind === 'half' ? '2H start' : clockLabel(m.t, c);
    if (m.kind === 'start') return `<div class="lrow"><span class="lt mut">Start</span><div class="lsw">🧤 ${esc(X.name(m.after.gk))} · ${m.after.slots.map(p => esc(X.name(p))).join(', ')}</div></div>`;
    const rows = rowsOf(m, i, X, false);
    return `<div class="lrow"><span class="lt mut">${when}</span><div class="lsw">${rows || '<span class="mut">no change</span>'}</div></div>`;
  }).join('') : '<span class="mut">Nothing left.</span>'}<div class="mut small">Suggestions re-plan after every real change. Tap a swap to pick different kids (📌 = your pick).</div></section>`;
  return h;
}

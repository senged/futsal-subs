import { esc } from './common.js';
import { cfg, POS } from '../engine.js';
import { sameName } from '../store.js';

// e.g. "8 kids today: even share 30 min, minimum 23"
function floorHint(X) {
  const { P, c } = X, n = P.R.ids.filter(p => P.R.avail[p]).length;
  if (!n) return '';
  const even = Math.min(c.G, c.onCourt * c.G / n) / 60;
  return `${n} kids in the current game: even share ${Math.round(even)} min, minimum ${Math.round(even * c.floorPct)}`;
}
const dots = r => ['', '●○○', '●●○', '●●●'][r || 2];

export function teamView(X) {
  const { team, A } = X;
  const c = cfg(team);
  const act = team.players.filter(p => p.active !== false), arch = team.players.filter(p => p.active === false);
  let h = `<section class="card"><div class="row sp"><h2>Players</h2><span class="mut small">${act.length}</span></div>
    <div class="mut small">Positions: D defender · W wing · P pivot. 🧤 = willing to play goal.</div>${dupView(X, act)}`;
  h += act.map(p => `<div class="prow">
      <input data-ch="pname" data-p="${p.id}" value="${esc(p.name)}" aria-label="Name">
      <div class="row">${POS.map(k => `<button class="mini ${(p.pos || []).includes(k) ? 'on' : ''}" data-act="pos" data-p="${p.id}" data-v="${k}">${k}</button>`).join('')}
      <button class="mini ${p.gkOk ? 'on' : ''}" data-act="gkok" data-p="${p.id}">🧤</button>
      <button class="mini rot" data-act="rot" data-p="${p.id}" aria-label="rotation">${dots(p.rot)}</button>
      <button class="mini" data-act="note" data-p="${p.id}">${p.note ? '✎' : '+note'}</button>
      <button class="mini" data-act="archive" data-p="${p.id}">${A.confirm === 'arch' + p.id ? 'sure?' : '✕'}</button></div>
      ${A.noteOpen === p.id ? `<textarea data-ch="note" data-p="${p.id}" rows="2" placeholder="Coach note (private)">${esc(p.note || '')}</textarea>` : p.note ? `<div class="mut small">${esc(p.note)}</div>` : ''}
    </div>`).join('');
  h += `<div class="row"><input id="newp" placeholder="Add player" autocomplete="off"><button class="pri" data-act="addp">Add</button></div>
    ${arch.length ? `<details><summary>Removed (${arch.length})</summary>${arch.map(p => `<div class="row sp"><span>${esc(p.name)}</span><button class="small" data-act="unarchive" data-p="${p.id}">Restore</button></div>`).join('')}</details>` : ''}
    <details class="q"><summary>?</summary><div class="small mut">The dots are a quiet tie-breaker. ●●● kids get slightly preferred minutes and are favored to start and finish halves; ●○○ kids lose close calls. The effect is small (about 2–3 min a game), never goes below the minimum, and is never shown in reports or shared summaries.</div></details>
  </section>`;
  const num = (k, label, step = 1, min = 0, max = 99) => `<label>${label}<input type="number" inputmode="decimal" data-ch="set" data-k="${k}" value="${c[k]}" step="${step}" min="${min}" max="${max}"></label>`;
  h += `<section class="card"><h2>Game settings</h2><div class="grid2">
    ${num('onCourt', 'Players on court (incl. GK)', 1, 3, 11)}${num('halfMin', 'Half length (min)', 1, 5, 45)}
    ${num('rhythmMin', 'Change about every (min)', 0.5, 1, 15)}${num('maxSwaps', 'Swaps per change', 1, 1, 4)}
    ${num('maxSitMin', 'Sitting alert after (min)', 0.5, 1, 20)}${num('maxStintMin', 'On-court alert after (min)', 0.5, 1, 30)}
    ${num('minRestMin', 'Min rest before back in (min)', 0.5, 0, 10)}<label>Minimum time per kid<select data-ch="set" data-k="floorPct">${[0.6, 0.65, 0.7, 0.75, 0.8, 0.85, 0.9].map(v => `<option value="${v}" ${c.floorPct === v ? 'selected' : ''}>${Math.round(v * 100)}% of an even share</option>`).join('')}</select>${X.P ? `<small>${floorHint(X)}</small>` : ''}</label>
    ${num('gkSegs', 'Goalie turns per half', 1, 1, 4)}<label>Goal minute counts<select data-ch="set" data-k="gkWeight">${[0.5, 0.6, 0.7, 0.8, 1].map(v => `<option value="${v}" ${c.gkWeight === v ? 'selected' : ''}>${Math.round(v * 100)}%</option>`).join('')}</select></label>
    </div>
    <label class="cb"><input type="checkbox" data-ch="setb" data-k="carry" ${c.carry ? 'checked' : ''}> Carry part of last games' shortfall into the next game</label>
    <label class="cb"><input type="checkbox" data-ch="setb" data-k="askAssist" ${c.askAssist ? 'checked' : ''}> Ask for an assist after a goal</label>
    <label class="cb"><input type="checkbox" data-ch="setb" data-k="showPM" ${c.showPM ? 'checked' : ''}> Show on-court +/− in reports</label></section>`;
  h += `<section class="card"><h2>Backup</h2><div class="mut small">Everything lives only on this phone (${esc(A.storageKind)}). Save a backup after games. Use the app from the Home Screen icon: Safari tabs keep separate data.</div>
    <div class="row"><button class="pri" data-act="backup">Save backup</button><label class="btn">Import backup<input type="file" accept="application/json,.json" data-ch="import" hidden></label></div>
    ${A.importMsg ? `<div class="small">${esc(A.importMsg)}</div>` : ''}
    <div class="mut small">Version ${esc(A.version)}</div></section>`;
  if (!act.length) h += `<section class="card"><button data-act="demo">Load a demo team to try it</button></section>`;
  return h;
}

// Same kid entered twice (e.g. typed on the phone and imported): merge one into the other.
function dupView(X, act) {
  const { A } = X;
  const pairs = [];
  act.forEach((a, i) => act.slice(i + 1).forEach(b => { if (sameName(a.name, b.name)) pairs.push([b, a]); }));
  const btn = (from, into) => {
    const k = 'merge' + from.id + into.id;
    return `<button class="small ${A.confirm === k ? 'danger' : ''}" data-act="mergep" data-from="${from.id}" data-into="${into.id}">${A.confirm === k ? `Tap again: merge ${esc(from.name)} into ${esc(into.name)}` : `Merge ${esc(from.name)} → ${esc(into.name)}`}</button>`;
  };
  const sel = A.mergeSel || {};
  const opts = (id, v) => `<select id="${id}"><option value="">pick…</option>${act.map(p => `<option value="${p.id}" ${v === p.id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select>`;
  const fromP = act.find(p => p.id === sel.from), intoP = act.find(p => p.id === sel.into);
  return `${pairs.length ? `<div class="banner warn"><div><b>Same kid twice?</b> <span class="small">Merging moves all their minutes and goals to one name.</span></div><div class="row">${pairs.map(([f, t]) => btn(f, t)).join('')}</div></div>` : ''}
    <details ${sel.open ? 'open' : ''}><summary>Merge two players</summary><div class="mut small">For a kid who shows up twice. All games move to the second name; the first is removed.</div>
      <div class="row">${opts('mfrom', sel.from)}<span>into</span>${opts('minto', sel.into)}<button data-act="mergepick">Next</button></div>
      ${fromP && intoP && fromP !== intoP ? `<div class="row">${btn(fromP, intoP)}</div>` : ''}</details>`;
}

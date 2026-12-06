// Small shared view helpers.
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const mmss = s => { s = Math.max(0, Math.round(s)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
export const mins = s => Math.round(s / 60);

// Game time t shown as the referee clock: half and time left in it.
export const clockLabel = (t, c) => {
  const h = Math.min(c.halves, Math.floor(t / c.H) + 1);
  return `${h}H ${mmss(h * c.H - t)}`;
};
export const leftLabel = (t, c) => {
  const h = Math.min(c.halves, Math.floor(t / c.H) + 1);
  return mmss(h * c.H - t);
};

// Balance badge: minutes vs fair share so far. Negative = short.
export function badge(bal) {
  const m = Math.round(bal / 60);
  const cls = m <= -5 ? 'b-bad' : m <= -3 ? 'b-warn' : m >= 3 ? 'b-up' : 'b-ok';
  return `<span class="bdg ${cls}">${m > 0 ? '+' + m : m === 0 ? '±0' : '−' + -m}</span>`;
}

// Heat strip as a hard-stop gradient. past/future: [{a,b,s}] segments in game seconds.
// Field time darkens with stint length (energy), goal is yellow, bench gray.
export function stripBg(past, future, c, { upto = c.G, from = 0, futUpto = null } = {}) {
  const G = c.G, stops = [];
  const pct = t => (100 * t / G).toFixed(3) + '%';
  let cur = 0;
  const push = (a, b, col) => {
    if (b <= a) return;
    if (a > cur) stops.push(`transparent ${pct(cur)} ${pct(a)}`);
    stops.push(`${col} ${pct(a)} ${pct(b)}`);
    cur = Math.max(cur, b);
  };
  const paint = segs => {
    let stintStart = null, prevEnd = null;
    for (const sg of segs) {
      const a = Math.max(sg.a, from), b = Math.min(sg.b, sg.fut && futUpto != null ? futUpto : upto);
      if (sg.s !== 'field' || prevEnd !== sg.a) stintStart = sg.s === 'field' ? sg.a : null;
      if (sg.s === 'field' && sg.a === c.H) stintStart = sg.a;
      prevEnd = sg.b;
      if (b <= a) continue;
      const x = sg.fut ? 'x' : '';
      if (sg.s === 'gk') push(a, b, `var(--gk${x})`);
      else if (sg.s === 'bench') push(a, b, `var(--bn${x})`);
      else if (sg.s === 'field') {
        // split at halftime (fresh legs) and at 3 and 6 minutes into the stint
        let st = stintStart ?? sg.a;
        const cuts = [a, b];
        for (const k of [180, 360]) cuts.push(st + k);
        if (st < c.H && c.H > a && c.H < b) { cuts.push(c.H); }
        const pts = [...new Set(cuts.filter(v => v >= a && v <= b))].sort((u, v) => u - v);
        for (let i = 0; i + 1 < pts.length; i++) {
          const m = (pts[i] + pts[i + 1]) / 2;
          const base = m > c.H && st < c.H ? c.H : st;
          const age = m - base;
          push(pts[i], pts[i + 1], `var(--f${age < 180 ? 1 : age < 360 ? 2 : 3}${x})`);
        }
      }
    }
  };
  paint([...past.map(q => ({ ...q, fut: false })), ...(future || []).map(q => ({ ...q, fut: true }))]);
  if (!stops.length) return 'transparent';
  stops.push(`transparent ${pct(cur)} 100%`);
  return `linear-gradient(to right, ${stops.join(', ')})`;
}

export function strip(past, future, c, now, opts = {}) {
  const bg = stripBg(past, future, c, opts);
  return `<div class="strip${opts.big ? ' big' : ''}" style="background-image:${bg}">${now != null ? `<i class="now" style="left:${(100 * now / c.G).toFixed(2)}%"></i>` : ''}</div>`;
}

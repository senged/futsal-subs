// Converts data from the old "Futsal Sub Board" artifact into this app's backup format.
export const BACKUP_APP = 'futsal-subs';

export function fromOldArtifact(dump) {
  const ot = dump.team || {};
  const halfMin = Math.round((ot.halfSec || 1440) / 60);
  const team = {
    players: (ot.players || []).map(p => ({ id: p.id, name: p.name, pos: [], gkOk: false, rot: 2, note: '' })),
    settings: { halfMin, floorMin: ot.floorMin ?? 20, carry: ot.carry !== false },
  };
  const games = (dump.games || []).map((g, i) => {
    let n = 0;
    const events = [...(g.events || [])].sort((a, b) => a.t - b.t).map(e => ({
      id: 'e' + (++n), n, t: e.t, kind: 'line', gk: e.gk || null, slots: [...(e.on || [])],
    }));
    const gkPlan = {};
    (g.gk || []).forEach((p, k) => { if (p) gkPlan[k] = p; });
    return {
      id: g.id || 'old' + i, seq: g.seq || i + 1, name: g.name || 'Game ' + (i + 1),
      date: g.date || '', opp: '', status: g.status === 'live' && (g.clock?.e || 0) >= 2 * halfMin * 60 ? 'done' : (g.status || 'done'),
      avail: g.here || team.players.map(p => p.id), gkPlan, pins: [], events, n,
      clock: { half: g.clock?.half || 1, e: g.clock?.e || 0, s: null },
    };
  });
  return { app: BACKUP_APP, v: 1, exported: new Date().toISOString(), team, games };
}

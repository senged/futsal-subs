// Simulator bar (only with ?sim=1). Everything here runs on an in-memory copy of the team.

const COACH = { plan: 'follows plan', off: 'off-plan', ignore: 'ignores plan' };
const NEXT = { plan: 'off', off: 'ignore', ignore: 'plan' };
export function simBar(A) {
  const S = A.sim, run = !!S.run;
  const sp = v => `<button class="mini ${A.speed === v ? 'on' : ''}" data-act="simspeed" data-v="${v}">${v}×</button>`;
  return `<section class="simbar"><div class="row"><b>SIM</b><span class="small">not saved</span>${[1, 10, 30, 60].map(sp).join('')}<button class="mini" data-act="adj" data-v="-60">+1m</button></div>
    <div class="row"><button class="mini" data-act="simjump">→ change</button><button class="mini ${run ? 'on' : 'pri'}" data-act="simrun">${run ? '■ stop' : '▶▶ concern'}</button><button class="mini" data-act="simcoach" data-v="${NEXT[S.coach]}">coach: ${COACH[S.coach]}</button><button class="mini" data-act="simnew">new</button></div></section>`;
}

// Autopilot (docs/BOTPLAY.md): createBot({skill, seed}) -> { decide(game) -> P1 input }. Used by botplay, ?bot=1 and attract mode.
// skill 0 = a level-1 CPU (the novice: loses), 0 < skill < 1 interpolates the CPU level, skill >= 1 = the 'bot' profile (1-frame
// reactions) plus a look-ahead: when the opponent is close or a projectile is coming it simulates the CLONED game a few dozen frames
// (the opponent CPU is deterministic, so the clone is exact) and, if its plan gets hit, tries guarding / jumping out instead.
// Reads snapshot() and clone() only; types moves as motions through the same parser as a human.
import { createCpu } from '../lib/fighter-cpu.js';
import { ROSTER } from '../data/roster.js';
import { DT } from '../core/defs.js';

const NEUTRAL = Object.freeze({ x: 0, y: 0, lp: false, mp: false, hp: false, lk: false, mk: false, hk: false });
const ACTIONABLE = new Set(['idle', 'walkF', 'walkB', 'crouch', 'block']);

export function createBot({ skill = 1, seed = 1 } = {}) {
  const level = skill >= 1 ? 'bot' : Math.max(1, Math.min(8, 1 + Math.round(skill * 7)));
  const cpu = createCpu({ level, seed: (seed * 7 + 3) >>> 0, roster: ROSTER });
  const horizon = skill >= 1 ? Math.round(22 + 6 * Math.min(skill, 3)) : 0;
  let hold = null; // [inputFn, framesLeft]

  function simulate(game, alt) {
    const g = game.clone(), s0 = game.snapshot(), c = alt ? null : createCpu({ level, state: cpu.getState(), roster: ROSTER });
    for (let i = 0; i < horizon && !g.outcome; i++) {
      const s = g.snapshot();
      const inp = c ? c.next(s, 0) : i < alt.frames || s.fighters[0].state === 'block' ? alt.input(s) : NEUTRAL;
      g.update(DT, inp);
    }
    if (g.outcome) return g.outcome.win ? 1e6 : -1e6;
    const a = s0.fighters, b = g.snapshot().fighters;
    return (a[1].hp - b[1].hp) - (a[0].hp - b[0].hp) * 1.3;
  }
  const back = (crouch) => (s) => ({ ...NEUTRAL, x: -s.fighters[0].face, y: crouch ? -1 : 0 });
  const ALTS = [
    { frames: 99, input: back(true) },
    { frames: 99, input: back(false) },
    { frames: 2, input: (s) => ({ ...NEUTRAL, x: -s.fighters[0].face, y: 1 }) },
    { frames: 1, input: () => ({ ...NEUTRAL, lp: true }) },
  ];

  return {
    skill,
    decide(game) {
      const s = game.snapshot();
      if (horizon > 0 && s.phase === 'fight') {
        if (hold && hold[1] > 0) { hold[1]--; return hold[0](s); }
        const me = s.fighters[0], op = s.fighters[1];
        const danger = Math.abs(op.x - me.x) < 300 || s.projectiles.some((p) => p.owner === 1);
        if (danger && ACTIONABLE.has(me.state) && !(me.state === 'block' && me.animLen > me.animFrame)) {
          const base = simulate(game, null);
          if (base < 0) {
            let best = null, bestV = base;
            for (const alt of ALTS) { const v = simulate(game, alt); if (v > bestV + 1) { bestV = v; best = alt; } }
            if (best) { cpu.clearPlan(); hold = [best.input, Math.min(best.frames, 3) - 1]; return best.input(s); }
          }
        }
      }
      return cpu.next(s, 0);
    },
  };
}

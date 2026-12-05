// Versus game wrapper over the generic engine src/lib/fighter2d.js, keeping the factory BOTPLAY contract (docs/BOTPLAY.md):
//   createGame({seed, level, bus}) -> { update(dt, input), snapshot(), clone(), t, ticks, score, outcome, level }
// level = a ladder entry { id, p1, p2, stage, cpuLevel, rounds, roundTime, difficulty?, p2human?, introFrames? } (src/data/ladder.js
// = src/levels/*.json). `input` is P1's held input {x, y, lp, mp, hp, lk, mk, hk}; P2 is the CPU (src/lib/fighter-cpu.js) unless
// level.p2human, then input = [inP1, inP2]. outcome = null | {win: P1 won the match, reason: 'ko'|'time'|'draw'}.
// Pure, deterministic, DOM-free: botplay runs it headless and the autopilot clones it to look ahead.
import { createMatch } from '../lib/fighter2d.js';
import { createCpu } from '../lib/fighter-cpu.js';
import { ROSTER, getFighter } from '../data/roster.js';
import { getStage } from '../data/stages.js';
import { LADDER } from '../data/ladder.js';
import { DIFF_SHIFT } from '../core/defs.js';

/** The first ladder match (the browser default; same data as src/levels/level01.json). */
export const DEFAULT_LEVEL = LADDER[0];
export const cpuLevelFor = (level) => Math.max(1, Math.min(8, (level.cpuLevel ?? 4) + (DIFF_SHIFT[level.difficulty] ?? 0)));

export function createGame({ seed = 1, level = DEFAULT_LEVEL, bus = null } = {}) {
  const lv = { ...DEFAULT_LEVEL, ...level };
  const st = getStage(lv.stage);
  const match = createMatch({
    seed, fighters: [getFighter(lv.p1), getFighter(lv.p2)], stage: { halfWidth: st.halfWidth, maxGap: st.maxGap },
    rounds: lv.rounds ?? 2, roundTime: lv.roundTime ?? 60, introFrames: lv.introFrames ?? 90, bus,
  });
  const cpu = lv.p2human ? null : createCpu({ level: cpuLevelFor(lv), seed: (seed * 31 + 7919 + 1) >>> 0, roster: ROSTER });
  return wrap(match, cpu, lv);
}

function wrap(match, cpu, lv) {
  return {
    level: lv,
    update(dt, input) {
      const ins = Array.isArray(input) ? input : [input ?? null, null];
      if (cpu) ins[1] = cpu.next(match.snapshot(), 1);
      match.update(dt, ins);
    },
    snapshot() {
      const s = match.snapshot(), p = s.fighters[0];
      return { ...s, level: lv.id, stage: lv.stage, player: { x: p.x, y: p.y, hp: p.hp } };
    },
    clone: () => wrap(match.clone(), cpu ? createCpu({ level: cpu.level, state: cpu.getState(), roster: ROSTER }) : null, lv),
    get t() { return match.t; }, get ticks() { return match.ticks; },
    get outcome() { const o = match.outcome; return o ? { win: o.winner === 0, reason: o.reason } : null; },
    /** Round wins x 1000 + remaining health (per mille) + a speed bonus for a won match. */
    get score() {
      const s = match.snapshot(), p = s.fighters[0];
      return s.wins[0] * 1000 + Math.round((p.hp / p.maxHp) * 1000) + (s.outcome?.winner === 0 ? Math.max(0, 600 - Math.round(s.t * 2)) : 0);
    },
    get match() { return match; },
  };
}

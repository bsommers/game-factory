// Run a game's own bots over seeds. The game is reached through one small adapter:
//   { dt, seeds, limit, players: { name: { required, why, ...anything } }, start(def, player, seed) -> { step() } }
//   step() advances dt seconds and returns { x, lost, ko, end }: x of the hero, hearts lost in this step, true when knocked
//   out, and end = null while running, 'done' when this player got where it was going, any other word for leaving wrongly.
// A `required` player that fails makes an error; an advisory one only a warning.

export function createPlay({ dt, seeds = 4, limit = 120, players, start }) {
  if (!(dt > 0) || !Number.isInteger(seeds) || seeds < 1 || !(limit > 0) || typeof start !== 'function') throw new TypeError('play needs dt > 0, seeds >= 1, limit > 0 and start(def, player, seed)');
  if (!Object.values(players ?? {}).some((p) => p.required === true)) throw new TypeError('play.players needs at least one with required: true, or nothing proves a level can be finished');

  function playLevel(def, who, opts = {}) {
    const n = opts.seeds ?? seeds, max = opts.limit ?? limit, runs = [];
    for (let seed = 1; seed <= n; seed++) {
      const run = start(structuredClone(def), { name: who, ...players[who] }, seed), r = { seed, time: 0, lost: 0, ko: null, end: null, x: 0 };
      while (r.time < max && r.ko === null && r.end === null) {
        const s = run.step(); r.time += dt;
        const end = s?.end ?? null;
        if (!s || !(Number.isFinite(s.lost ?? 0)) || (end === null && !Number.isFinite(s.x)) || (end !== null && typeof end !== 'string')) throw new TypeError(`step() of player "${who}" returned no clear { x, lost, ko, end }`);
        r.lost += s.lost ?? 0;
        if (end !== null) r.end = end; else r.x = Math.round(s.x);
        if (s.ko) r.ko = r.x;
      }
      r.time = Math.round(r.time); r.done = r.end === 'done' && r.ko === null; runs.push(r);
    }
    return runs;
  }

  function play(def, opts) {
    const issues = [], summary = {};
    for (const [who, p] of Object.entries(players)) {
      const runs = playLevel(def, who, opts), bad = runs.find((r) => !r.done);
      summary[who] = { finished: runs.filter((r) => r.done).length, of: runs.length, heartsLost: Math.max(...runs.map((r) => r.lost)), seconds: Math.max(...runs.map((r) => r.time)) };
      if (!bad) continue;
      const at = bad.ko ?? bad.x;
      issues.push({ level: p.required ? 'error' : 'warn', code: bad.ko !== null ? 'too-hard' : bad.end ? 'knocked-out' : 'stuck', x: at,
        msg: `a bot ${p.why ?? `("${who}")`} ${bad.ko !== null ? 'loses all its hearts' : bad.end ? 'is knocked out of the level' : 'gets stuck'} at x=${at} (${runs.filter((r) => !r.done).length} of ${runs.length} tries)` });
    }
    return { issues, play: summary };
  }
  return { play, playLevel };
}

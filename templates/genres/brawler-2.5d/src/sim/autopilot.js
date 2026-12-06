// Reference brawler bot. decide(g) -> {dx, dy, attack} from g.snapshot() only (no sim internals, so a game can swap the sim).
// skill 0 = novice: walks right and never attacks (it must NOT clear the level: the level has teeth). skill >= 1: fights.
// The sim edge-detects the attack button, so the bot alternates press/release every call and the sim's 0.18 s buffer does the rest.
// skill < 1 (0 < skill < 1) is humanised: with probability 1-skill a decision is the novice walk (seeded, deterministic).
import { bossStandoffX, bossStandoffDx } from '../lib/brawler25d.js';

export function createBot({ skill = 1, seed = 1 } = {}) {
  let s = (seed | 0) || 1, n = 0;
  const rand = () => { s = (Math.imul(s, 1664525) + 1013904223) | 0; return (s >>> 0) / 4294967296; };
  return {
    skill,
    decide(g) {
      const sn = g.snapshot(), p = sn.player, walk = { dx: 1, dy: Math.sign(160 - p.z) * 0.3, attack: false };
      if (skill <= 0 || (skill < 1 && rand() > skill)) return walk;
      const foes = sn.foes.filter((f) => !f.dead);
      if (!foes.length) return { ...walk, dx: sn.wave.active ? 0 : 1 };
      let t = foes[0], best = Infinity;
      for (const f of foes) { const d = Math.abs(f.x - p.x) + Math.abs(f.z - p.z) * 2; if (d < best) { best = d; t = f; } }
      n++;
      if (t.boss && sn.cam.locked) { // locked boss fight: stand on the screen-centre side of the boss, never walk past it
        const spot = bossStandoffX({ x: sn.cam.x, viewW: sn.cam.lockHi - sn.cam.lockLo }, t.x, 65), dzB = t.z - p.z;
        const dxB = bossStandoffDx(p.x, t.x, spot);
        if (Math.abs(t.x - p.x) < 70 && Math.abs(dzB) < 12) return { dx: dxB, dy: 0, attack: n % 2 === 0 };
        return { dx: dxB, dy: Math.max(-1, Math.min(1, dzB / 14)), attack: false };
      }
      const side = Math.sign(p.x - t.x) || 1, goalX = t.x + side * 52, dxT = t.x - p.x, dzT = t.z - p.z;
      const aligned = Math.abs(dzT) < 12, inReach = Math.abs(dxT) < 70;
      if (aligned && inReach) return { dx: Math.sign(dxT) * 0.05, dy: 0, attack: n % 2 === 0 }; // tiny dx only turns to face the target
      return { dx: Math.max(-1, Math.min(1, (goalX - p.x) / 30)), dy: Math.max(-1, Math.min(1, dzT / 14)), attack: false };
    },
  };
}

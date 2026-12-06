// Boss standoff wiring: a pinned boss steps back from the frame edge, and the bot never stands past the boss toward the edge.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SRC = path.join(fileURLToPath(new URL('../../', import.meta.url)), 'src');
const imp = (f) => import(pathToFileURL(path.join(SRC, f)).href);

/** Run to the boss wave, with the boss entered and the camera locked. */
async function toBossFight(seed = 1) {
  const G = await imp('sim/game.js'), { DT } = await imp('core/defs.js');
  const s = G.initState(G.DEFAULT_LEVEL, seed);
  s.wd.i = 2; // skip straight to the boss wave
  s.p.x = 2500; s.cam.x = 2150; // camera past the wave trigger (at: 2000) s.p.hp = s.p.maxHp = 1e6;
  for (let i = 0; i < 1200 && !s.foes.some((f) => f.boss && f.entered); i++) G.step(s, DT, {});
  const boss = s.foes.find((f) => f.boss);
  assert.ok(boss && boss.entered && s.cam.locked, 'boss fight reached');
  return { G, s, DT, boss };
}

test('a boss pushed to the frame edge steps back toward the home line', async () => {
  const { G, s, DT, boss } = await toBossFight();
  const B = await imp('lib/brawler25d.js');
  s.foes = [boss]; s.p.x = s.cam.x + 100; // hero far away: only the home step moves the boss
  boss.state = 'recover'; boss.t = 0; boss.dur = 1e9; boss.hp = boss.maxHp = 1e6;
  boss.x = s.cam.x + 1280 * 0.9; // shoved past the edge line
  G.step(s, DT, {});
  const edge = s.cam.x + 1280 * B.BOSS_EDGE_FRAC;
  assert.ok(boss.retreat, 'retreat latched');
  for (let i = 0; i < 1200 && boss.retreat; i++) G.step(s, DT, {});
  assert.ok(!boss.retreat && boss.x < edge - 20, `boss home at ${boss.x}, edge ${edge}`);
});

test('the autopilot never stands past the boss toward the frame edge in a locked boss fight', async () => {
  const G = await imp('sim/game.js'), { createBot } = await imp('sim/autopilot.js'), { DT } = await imp('core/defs.js');
  for (const seed of [1, 2, 3]) {
    const g = G.createGame({ seed }), bot = createBot({ skill: 1, seed });
    let fights = 0;
    for (let i = 0; i < 120 / DT && !g.outcome; i++) {
      g.update(DT, bot.decide(g));
      const sn = g.snapshot(), boss = sn.foes.find((f) => f.boss && !f.dead);
      if (!boss || !sn.cam.locked) continue;
      fights++;
      const edgeSide = Math.sign(boss.x - (sn.cam.x + 640)) || 1;
      assert.ok((sn.player.x - boss.x) * edgeSide <= 12, `seed ${seed} t=${sn.t.toFixed(1)}: hero ${sn.player.x | 0} past boss ${boss.x | 0}`);
    }
    assert.ok(fights > 0, 'boss fight happened');
  }
});

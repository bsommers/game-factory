import test from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../templates/web-project/src/lib/brawler25d.js';

const cam = (x = 1000) => { const c = B.cameraCreate({ length: 4800 }); c.x = x; return c; };

test('bossHomeStep: a boss on the clamp line steps back to the home line, then stops', () => {
  const c = cam();
  let b = { x: c.x + 1280 * B.BOSS_EDGE_FRAC, retreat: false };
  const x0 = b.x;
  b = B.bossHomeStep(c, b, 1 / 60, { speed: 120 });
  assert.equal(b.retreat, true); assert.equal(b.moving, true); assert.ok(b.x < x0);
  for (let i = 0; i < 600 && b.moving; i++) b = B.bossHomeStep(c, b, 1 / 60, { speed: 120 });
  assert.equal(b.x, c.x + 1280 * B.BOSS_HOME_FRAC);
  assert.equal(b.retreat, false); assert.equal(b.moving, false);
});

test('bossHomeStep: a boss inside the home line is left alone; retreat latches until home', () => {
  const c = cam();
  const calm = B.bossHomeStep(c, { x: c.x + 600 }, 1 / 60);
  assert.deepEqual(calm, { x: c.x + 600, retreat: false, moving: false });
  const mid = B.bossHomeStep(c, { x: c.x + 1280 * 0.75, retreat: true }, 1 / 60, { speed: 60 });
  assert.equal(mid.retreat, true); assert.ok(mid.x < c.x + 960);
});

test('bossStandoffX: stands on the screen-centre side of the boss at reach distance', () => {
  const c = cam();
  assert.equal(B.bossStandoffX(c, c.x + 1000, 100), c.x + 1000 - 80);
  assert.equal(B.bossStandoffX(c, c.x + 200, 100), c.x + 200 + 80);
  assert.equal(B.bossStandoffX(c, c.x + 1000, 100, { factor: 0.5 }), c.x + 950);
});

test('bossStandoffDx: ramps toward the spot, idles with a nudge toward the boss in the dead zone', () => {
  assert.equal(B.bossStandoffDx(0, 500, 400), 1);
  assert.equal(B.bossStandoffDx(500, 500, 400), -1);
  const part = B.bossStandoffDx(390, 500, 400);
  assert.ok(part > 0 && part < 1);
  assert.equal(B.bossStandoffDx(400, 500, 400), 0.06);
  assert.equal(B.bossStandoffDx(600, 500, 604), -0.06);
});

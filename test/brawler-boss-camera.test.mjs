import test from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../templates/web-project/src/lib/brawler25d.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { buildRegistry } from '../factory-core/index.mjs';

const DT = 1 / 60;
const lockedCam = (lo = 1000, length = 4800) => { const c = B.cameraCreate({ length }); c.x = lo; B.cameraLock(c, lo); return c; };

test('bossCameraStep: unlocked camera is untouched and the offset resets', () => {
  const c = B.cameraCreate({ length: 4800 }); c.x = 500; c.bossOff = 99;
  assert.equal(B.bossCameraStep(c, { heroX: 900, bossX: 1500 }, DT), 0);
  assert.equal(c.x, 500); assert.equal(c.bossOff, 0);
});

test('bossCameraStep: slides toward the hero/boss midpoint, smoothed, bounded by range', () => {
  const c = lockedCam(1000);
  B.bossCameraStep(c, { heroX: 1900, bossX: 2200 }, DT);
  assert.ok(c.bossOff > 0 && c.bossOff <= 260 * DT + 1e-9, 'one step is at most speed*dt');
  for (let i = 0; i < 240; i++) B.bossCameraStep(c, { heroX: 1900, bossX: 2200 }, DT);
  assert.ok(c.bossOff <= 260 + 1e-9);
  const mid = (1900 + 2200) / 2 - 1280 / 2 - 1000; // 410 -> capped at range
  assert.equal(c.bossOff, Math.min(260, mid));
  assert.equal(c.x, 1000 + c.bossOff); assert.equal(c.lockHi, c.x + 1280);
  const small = lockedCam(1000);
  for (let i = 0; i < 400; i++) B.bossCameraStep(small, { heroX: 1100, bossX: 1500 }, DT, { range: 100 });
  assert.equal(small.bossOff, Math.min(100, Math.max(0, (1100 + 1500) / 2 - 640 - 1000)));
});

test('bossCameraStep: entering boss looks toward the entrance; no boss recentres; clamped to level bounds', () => {
  const c = lockedCam(1000);
  for (let i = 0; i < 300; i++) B.bossCameraStep(c, { heroX: 1100, bossX: 2400, entered: false }, DT);
  assert.equal(c.bossOff, 260);
  for (let i = 0; i < 300; i++) B.bossCameraStep(c, { heroX: 1100, bossX: null }, DT);
  assert.equal(c.bossOff, 0); assert.equal(c.x, 1000);
  const end = lockedCam(3500, 4800); // maxX = 3520: only 20 px of room
  for (let i = 0; i < 300; i++) B.bossCameraStep(end, { heroX: 4400, bossX: 4700 }, DT);
  assert.equal(end.bossOff, 20); assert.ok(end.x <= end.maxX);
});

test('bossKeepInFrame keeps a margin inside the window', () => {
  const c = lockedCam(1000);
  assert.equal(B.bossKeepInFrame(c, 900), 1110);
  assert.equal(B.bossKeepInFrame(c, 5000), 1000 + 1280 - 110);
  assert.equal(B.bossKeepInFrame(c, 1500), 1500);
  assert.equal(B.bossKeepInFrame(c, 5000, { margin: 40 }), 1000 + 1280 - 40);
});

test('bossCameraStep is deterministic and structuredClone-safe', () => {
  const run = () => { const c = lockedCam(800); const xs = []; for (let i = 0; i < 200; i++) { B.bossCameraStep(c, { heroX: 1500 + i, bossX: 2000 }, DT); xs.push(c.x); } return xs; };
  assert.deepEqual(run(), run());
  const c = lockedCam(800); B.bossCameraStep(c, { heroX: 1500, bossX: 2000 }, DT);
  assert.deepEqual(structuredClone(c), c);
});

test('genre sim: the boss stays inside the camera window after entering; camera is deterministic and in bounds', async () => {
  const root = mkdtempSync(join(tmpdir(), 'boss-cam-'));
  process.on('exit', () => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, 'g');
  const r = await buildRegistry().call('project.new', { dir, title: 'Boss Cam', web: true, solo: true, genre: 'brawler-2.5d' });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const { createGame, DEFAULT_LEVEL } = await import(pathToFileURL(join(dir, 'src/sim/game.js')).href);
  const { createBot } = await import(pathToFileURL(join(dir, 'src/sim/autopilot.js')).href);
  const trace = () => {
    const g = createGame({ seed: 3, level: DEFAULT_LEVEL }), bot = createBot({ skill: 1, seed: 3 });
    const xs = []; let sawBoss = false, entered = false;
    for (let i = 0; i < 60 * 180 && !g.outcome; i++) {
      g.update(DT, bot.decide(g));
      const s = g.snapshot(); xs.push(s.cam.x);
      const b = s.foes.find((f) => f.boss && !f.dead);
      if (!b) entered = false;
      else if (s.cam.locked) {
        sawBoss = true; const m = B.BOSS_CAM.margin;
        if (b.x >= s.cam.x + m - 1e-6 && b.x <= s.cam.x + 1280 - m + 1e-6) entered = true;
        else if (entered) assert.fail(`boss left the frame: x ${b.x} cam ${s.cam.x}`);
      }
    }
    return { xs, sawBoss, len: DEFAULT_LEVEL.length - 1280 };
  };
  const a = trace(), b = trace();
  assert.deepEqual(a.xs, b.xs);
  assert.ok(a.sawBoss, 'the bot-less hero walked into the boss lock');
  for (const x of a.xs) assert.ok(x >= 0 && x <= a.len + 1e-6);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import * as B from '../../src/lib/brawler25d.js';

test('rng: seeded, repeatable, clone-safe', () => {
  const a = B.rngCreate(5), b = B.rngCreate(5);
  assert.deepEqual([B.rngNext(a), B.rngNext(a)], [B.rngNext(b), B.rngNext(b)]);
  const c = structuredClone(a); assert.equal(B.rngNext(a), B.rngNext(c));
});
test('hit box needs facing and depth tolerance', () => {
  const src = B.makeActor({ x: 100, z: 100, face: 1 });
  assert.ok(B.hitsTarget(src, B.makeActor({ x: 150, z: 110 }), { reach: 60, depth: 18 }));
  assert.ok(!B.hitsTarget(src, B.makeActor({ x: 150, z: 130 }), { reach: 60, depth: 18 }));
  assert.ok(!B.hitsTarget(src, B.makeActor({ x: 40, z: 100 }), { reach: 60, depth: 18 }));
  assert.ok(B.hitsTarget({ ...src, face: -1 }, B.makeActor({ x: 40, z: 100 }), { reach: 60 }));
  assert.ok(!B.hitsTarget(src, B.makeActor({ x: 150, z: 100, y: 50 }), { reach: 60, maxY: 25 }));
});
test('kinematics: gravity lands, knock velocity decays, z clamps', () => {
  const a = B.makeActor({ y: 0, vy: 500, vx: 300, z: 10 }); let landed = null;
  for (let i = 0; i < 120 && !landed; i++) landed = B.stepKinematics(a, 1 / 60, { zMin: 20, zMax: 280 });
  assert.equal(landed, 'landed'); assert.equal(a.y, 0); assert.ok(a.vx < 300); assert.equal(a.z, 20);
});
test('token director caps holders and prunes the dead', () => {
  const tk = B.tokensCreate(2);
  assert.ok(B.tokenAcquire(tk, 1) && B.tokenAcquire(tk, 2) && !B.tokenAcquire(tk, 3) && B.tokenAcquire(tk, 1));
  B.tokenPrune(tk, [2, 3]); assert.deepEqual(tk.held, [2]); B.tokenRelease(tk, 2); assert.ok(B.tokenAcquire(tk, 3));
});
test('surround slots: distinct, both sides used', () => {
  const foes = [1, 2, 3, 4].map((uid) => B.makeActor({ uid, x: 500 + uid * 10 }));
  const m = B.assignSurround(foes, { x: 500, z: 150 }, {});
  const keys = [...m.values()].map((s) => s.x + ',' + s.z); assert.equal(new Set(keys).size, 4);
  assert.ok([...m.values()].some((s) => s.x < 500) && [...m.values()].some((s) => s.x > 500));
});
test('camera: follows in the 30-45% band, never scrolls back past minX, lock then unlock sets GO', () => {
  const cam = B.cameraCreate({ length: 5000 });
  for (let i = 0; i < 120; i++) B.cameraFollow(cam, 1000, 1 / 60); assert.equal(cam.x, 1000 - 1280 * 0.45);
  const x = cam.x; B.cameraFollow(cam, 700, 1 / 60); assert.ok(cam.x >= x - 120 - 1e-9 && cam.x <= x);
  B.cameraLock(cam, 800, 2080); assert.equal(cam.x, 800); B.cameraFollow(cam, 3000, 1 / 60); assert.equal(cam.x, 800);
  assert.equal(B.cameraClampX(cam, 5000, 40), 2040);
  B.cameraUnlock(cam); assert.ok(cam.go && !cam.locked);
});
test('wave director: trigger, staggered spawns, clears once', () => {
  const wd = B.waveCreate([{ at: 100, spawns: [{ type: 'a', count: 2, side: 'both', delay: 0 }] }]);
  assert.equal(B.waveTrigger(wd, 50), null);
  assert.ok(B.waveTrigger(wd, 100));
  assert.equal(B.waveDue(wd, 0.1).length, 1); assert.equal(B.waveDue(wd, 1).length, 1);
  assert.ok(!B.waveCleared(wd, 1)); assert.ok(B.waveCleared(wd, 0)); assert.ok(!B.waveCleared(wd, 0)); assert.ok(B.waveAllDone(wd));
});
test('dialogue queue: auto-advances, skip advances', () => {
  const q = B.dlgCreate(1); B.dlgPush(q, [{ who: 'a', text: 'x' }, { who: 'b', text: 'y' }]);
  assert.equal(B.dlgCurrent(q).who, 'a'); B.dlgStep(q, 1.1, false); assert.equal(B.dlgCurrent(q).who, 'b');
  B.dlgStep(q, 0.01, true); assert.equal(B.dlgCurrent(q), null);
});
test('projectile boomerang turns; props break after 3 hits; hazards expire', () => {
  const l = []; const p = B.projSpawn(l, 1, { vx: 100, turn: 0.5, life: 2 });
  for (let i = 0; i < 60; i++) B.projStep(p, 1 / 60); assert.ok(p.vx < 0);
  const pr = B.propCreate({}); assert.ok(!B.propHit(pr) && !B.propHit(pr) && B.propHit(pr)); assert.ok(pr.broken);
  const h = B.hazardCreate({ life: 0.1 }); assert.ok(B.hazardStep(h, 0.05)); assert.ok(!B.hazardStep(h, 0.1));
});

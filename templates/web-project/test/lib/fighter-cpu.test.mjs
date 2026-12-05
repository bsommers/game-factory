// CPU tests for src/lib/fighter-cpu.js with two small synthetic fighter defs (no game data): determinism, clone via getState,
// inputs go through the engine's motion parser (specials fire), and the round-robin win matrix shape.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../../src/lib/fighter2d.js';
import { createCpu, cpuProfile, playCpuMatch, winMatrix, analyse } from '../../src/lib/fighter-cpu.js';

const box = (x, y, w, h) => ({ x, y, w, h });
function mv(id, pose, s, a, r, dmg, o = {}) {
  return { id, pose, startup: s, active: a, recovery: r, damage: dmg, chip: 0, hitstun: 16, blockstun: 12, level: 'mid', pushback: 20,
    cancel: null, meterGain: 20, hitbox: box(10, 60, 70, 40), ...o };
}
function def(id, style) {
  const g = (p, lvl) => Object.fromEntries(F.BUTTONS.map((b, i) => [b, mv(`${id}.${p}${b}`, p === 'j' ? 'airKick' : p === '2' ? 'crouchKick' : 'jab', 4 + i, 3, 8 + i * 2, 30 + i * 12,
    { level: lvl, cancel: i < 3 ? 'special' : null, hitbox: p === '2' ? box(10, 0, 70 + i * 6, 24) : box(10, 60, 60 + i * 8, 40) })]));
  return {
    id, name: id, style, health: 600, walkF: 3, walkB: 2.5, jumpV: 13, jumpH: 3.5, gravity: 0.72, weight: 1,
    pushbox: { w: 70, h: 150, crouchH: 90 },
    hurtbox: { stand: [box(-35, 0, 70, 150)], crouch: [box(-35, 0, 70, 90)], air: [box(-35, 20, 70, 100)] },
    normals: { stand: g('5', 'mid'), crouch: g('2', 'low'), air: g('j', 'overhead') },
    specials: [
      { command: '236P', move: mv(`${id}.fb`, 'projectile', 12, 2, 24, 50, { chip: 8, hitbox: undefined, projectile: { speed: 7, life: 100, w: 30, h: 30, y: 90, kind: 'orb' } }) },
      { command: '623P', move: mv(`${id}.dp`, 'risingAttack', 3, 8, 24, 90, { invuln: [1, 5], knockdown: true, motion: [{ from: 1, to: 10, vx: 1, vy: 10 }], hitbox: box(5, 60, 60, 110) }) },
    ],
    super: { command: '236236P', move: mv(`${id}.sup`, 'super', 4, 12, 28, 40, { hits: 4, chip: 10 }) },
    throw: { range: 40, damage: 110, pose: 'grab' },
  };
}
const A = def('alpha', 'rushdown'), B = def('beta', 'zoner');

test('synthetic defs are valid', () => { for (const d of [A, B]) assert.deepEqual(F.validateFighterDef(d).errors, []); });
test('cpuProfile: levels clamp and get stronger', () => {
  assert.ok(cpuProfile(8).block > cpuProfile(1).block); assert.equal(cpuProfile(0).delay, cpuProfile(1).delay); assert.equal(cpuProfile('bot').delay, 1);
});
test('createCpu needs a roster and finds defs by id (object or function)', () => {
  assert.throws(() => createCpu({ level: 4 }), /roster/);
  const m = F.createMatch({ seed: 1, fighters: [A, B], introFrames: 1 }); m.update(F.DT, [null, null]);
  const c1 = createCpu({ level: 4, seed: 2, roster: { alpha: A, beta: B } }), c2 = createCpu({ level: 4, seed: 2, roster: (id) => ({ alpha: A, beta: B })[id] });
  assert.deepEqual(c1.next(m.snapshot(), 0), c2.next(m.snapshot(), 0));
  assert.throws(() => createCpu({ level: 4, roster: {} }).next(m.snapshot(), 0), /no fighter def/);
});
test('analyse classifies roles (projectile, antiAir)', () => {
  const roles = analyse(A).specials.map((m) => m.role);
  assert.deepEqual(roles, ['projectile', 'antiAir']);
});
test('playCpuMatch is deterministic and finishes', () => {
  const a = playCpuMatch({ defs: [A, B], seed: 3 }), b = playCpuMatch({ defs: [A, B], seed: 3 });
  assert.deepEqual(a, b);
  assert.ok(a.winner === 0 || a.winner === 1, JSON.stringify(a));
  assert.ok(a.events.hit > 0 && a.events.special > 0, 'the CPU lands hits and types specials through the motion parser');
});
test('getState / state round-trips a CPU mid-match (clone)', () => {
  const roster = { alpha: A, beta: B };
  const m = F.createMatch({ seed: 5, fighters: [A, B], introFrames: 1 }), c = createCpu({ level: 7, seed: 9, roster });
  for (let i = 0; i < 200; i++) m.update(F.DT, [c.next(m.snapshot(), 0), null]);
  const m2 = m.clone(), c2 = createCpu({ level: 7, state: c.getState(), roster });
  for (let i = 0; i < 200; i++) { m.update(F.DT, [c.next(m.snapshot(), 0), null]); m2.update(F.DT, [c2.next(m2.snapshot(), 0), null]); }
  assert.deepEqual(m.snapshot(), m2.snapshot());
});
test('winMatrix: shape, symmetry and overall', () => {
  const r = winMatrix([A, B], { seeds: [1, 2] });
  assert.deepEqual(r.ids, ['alpha', 'beta']); assert.equal(r.matrix[0][0], null); assert.equal(r.games, 2);
  assert.equal(Math.round((r.matrix[0][1] + r.matrix[1][0]) * 1000), 1000);
  assert.equal(r.overall.alpha, r.matrix[0][1]);
});

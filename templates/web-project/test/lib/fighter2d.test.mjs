// Engine tests for src/lib/fighter2d.js with synthetic fighter defs (no game data): motion parser, frame data, block rules,
// chip, throws + tech, combo scaling, projectile clash, rounds / timer / draw / sudden death, determinism and clone.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../../src/lib/fighter2d.js';

const DT = 1 / 60;
const N = { x: 0, y: 0 };
function mv(id, pose, s, a, r, dmg, o = {}) {
  return { id, pose, startup: s, active: a, recovery: r, damage: dmg, chip: 0, hitstun: 16, blockstun: 12, level: 'mid', pushback: 0,
    cancel: null, meterGain: 20, hitbox: { x: 10, y: 40, w: 70, h: 50 }, ...o };
}
function makeDef(id, extra = {}) {
  const st = { lp: mv(id + '5lp', 'jab', 4, 2, 7, 30, { cancel: 'special' }), mp: mv(id + '5mp', 'straight', 6, 3, 12, 55, { level: 'overhead' }),
    hp: mv(id + '5hp', 'hook', 9, 4, 19, 90), lk: mv(id + '5lk', 'midKick', 5, 3, 9, 35), mk: mv(id + '5mk', 'highKick', 8, 3, 15, 60),
    hk: mv(id + '5hk', 'roundhouse', 7, 8, 10, 100, { hits: 4, hitstun: 30 }) };
  const cr = { lp: mv(id + '2lp', 'crouchJab', 4, 2, 7, 25), mp: mv(id + '2mp', 'crouchPunch', 6, 3, 12, 50), hp: mv(id + '2hp', 'uppercut', 7, 5, 22, 85, { launch: { vx: 2, vy: 9 } }),
    lk: mv(id + '2lk', 'crouchKick', 5, 2, 9, 25, { level: 'low', hitbox: { x: 10, y: 0, w: 70, h: 20 } }), mk: mv(id + '2mk', 'lowKick', 7, 3, 14, 50, { level: 'low' }),
    hk: mv(id + '2hk', 'sweep', 10, 4, 24, 80, { level: 'low', knockdown: true }) };
  const air = Object.fromEntries(F.BUTTONS.map((b) => [b, mv(id + 'j' + b, 'airKick', 5, 6, 5, 40, { level: 'overhead', hitbox: { x: 5, y: -20, w: 60, h: 60 } })]));
  return {
    id, name: id.toUpperCase(), health: 1000, walkF: 3, walkB: 2.5, jumpV: 13, jumpH: 3.5, gravity: 0.72, weight: 1,
    pushbox: { w: 70, h: 140, crouchH: 85 },
    hurtbox: { stand: [{ x: -35, y: 0, w: 70, h: 140 }], crouch: [{ x: -35, y: 0, w: 70, h: 85 }], air: [{ x: -35, y: 20, w: 70, h: 100 }] },
    normals: { stand: st, crouch: cr, air },
    specials: [
      { command: '236P', move: mv(id + 'fb', 'projectile', 10, 2, 20, 60, { chip: 12, projectile: { speed: 8, life: 120, w: 30, h: 30, y: 90, kind: 'orb' } }) },
      { command: '623P', move: mv(id + 'dp', 'risingAttack', 3, 8, 20, 100, { chip: 15, invuln: [1, 6] }) },
      { command: '[4]6K', move: mv(id + 'ch', 'dashAttack', 8, 4, 16, 70, { chip: 10 }) },
      { command: '214K', move: mv(id + 'qcb', 'spinAttack', 8, 4, 16, 70, { chip: 10 }) },
      { command: '63214P', move: mv(id + 'cg', 'grab', 4, 2, 30, 0, { grab: { range: 40, damage: 150, hold: 10 }, hitbox: undefined }) },
    ],
    super: { command: '236236P', move: mv(id + 'sup', 'super', 4, 10, 20, 50, { hits: 5, chip: 10 }) },
    throw: { range: 40, damage: 120, pose: 'grab' },
    ...extra,
  };
}
function setup(o = {}) {
  const events = [];
  let m = null;
  const bus = { emit: (type, p) => events.push({ type, ...p, tick: m?.ticks ?? 0 }) };
  m = F.createMatch({ seed: o.seed ?? 1, fighters: [makeDef('a'), makeDef('b')], introFrames: 1, roundTime: o.roundTime ?? 99, rounds: o.rounds ?? 2, bus });
  m.update(DT, [N, N]); // intro -> fight
  if (o.gap != null) { m.state.fighters[0].x = -o.gap / 2; m.state.fighters[1].x = o.gap / 2; }
  return { m, events };
}
const run = (m, n, a = N, b = N) => { for (let i = 0; i < n; i++) m.update(DT, [typeof a === 'function' ? a(i) : a, typeof b === 'function' ? b(i) : b]); };
const ev = (events, type) => events.filter((e) => e.type === type);

// ---------------- motion parser ----------------
const H = (...dirs) => dirs.map(([x, y]) => ({ x, y, p: 0 }));
test('parseMotion: 236 facing right is 214 facing left (facing flip)', () => {
  const h = H([0, -1], [1, -1], [1, 0]);
  assert.ok(F.parseMotion(h, 1).includes('236'));
  assert.ok(!F.parseMotion(h, 1).includes('214'));
  assert.ok(F.parseMotion(h, -1).includes('214'));
  assert.ok(!F.parseMotion(h, -1).includes('236'));
});
test('parseMotion: 623, 41236, 63214, 22, 236236 and keyboard rolls without diagonals', () => {
  assert.ok(F.parseMotion(H([1, 0], [0, -1], [1, -1]), 1).includes('623'));
  assert.ok(F.parseMotion(H([-1, 0], [-1, -1], [0, -1], [1, -1], [1, 0]), 1).includes('41236'));
  assert.ok(F.parseMotion(H([1, 0], [1, -1], [0, -1], [-1, -1], [-1, 0]), 1).includes('63214'));
  assert.ok(F.parseMotion(H([0, -1], [0, 0], [0, -1]), 1).includes('22'));
  assert.ok(!F.parseMotion(H([0, -1], [0, -1], [0, -1]), 1).includes('22'));
  assert.ok(F.parseMotion(H([0, -1], [1, -1], [1, 0], [0, -1], [1, -1], [1, 0]), 1).includes('236236'));
  assert.ok(F.parseMotion(H([0, -1], [0, 0], [1, 0]), 1).includes('236'), 'down, neutral, forward still counts');
  assert.deepEqual(F.parseMotion(H([0, 0], [1, 0], [0, 0]), 1), []);
});
test('parseMotion: the last direction must be recent and the whole motion inside its window', () => {
  const stale = H([0, -1], [1, 0], ...Array(9).fill([0, 0]));
  assert.ok(!F.parseMotion(stale, 1).includes('236'));
  const slow = H([0, -1], ...Array(16).fill([0, 0]), [1, 0]);
  assert.ok(!F.parseMotion(slow, 1).includes('236'));
});
test('parseCommand accepts the genre commands and rejects junk', () => {
  assert.deepEqual(F.parseCommand('236P').motion, '236');
  assert.equal(F.parseCommand('[4]6K').motion, '[4]6');
  assert.equal(F.parseCommand('236236HP').button, 'HP');
  assert.equal(F.parseCommand('2369P'), null);
  assert.equal(F.parseCommand(''), null);
});
test('engine: typed 236+P fires the projectile; facing left the same raw inputs are 214', () => {
  const { m, events } = setup({ gap: 300 });
  run(m, 1, { x: 0, y: -1 }); run(m, 1, { x: 1, y: -1 }); run(m, 1, { x: 1, y: 0, lp: true });
  assert.equal(ev(events, 'special').length, 1);
  assert.equal(ev(events, 'special')[0].move, 'afb');
  run(m, 40);
  const { m: m2, events: e2 } = setup({ gap: 300 });
  run(m2, 1, N, { x: 0, y: -1 }); run(m2, 1, N, { x: 1, y: -1 }); run(m2, 1, N, { x: 1, y: 0, lk: true }); // P2 faces left: 2,1,4 + K
  assert.equal(ev(e2, 'special')[0]?.move, 'bqcb');
});
test('engine: charge [4]6 needs 45 frames of back', () => {
  for (const [hold, want] of [[20, 0], [50, 1]]) {
    const { m, events } = setup({ gap: 400 });
    run(m, hold, { x: -1, y: 0 }); run(m, 1, { x: 1, y: 0, lk: true });
    assert.equal(ev(events, 'special').length, want, `hold ${hold}`);
  }
});

// ---------------- frame data ----------------
test('frame data: first active frame = startup + 1; attacker actionable after startup+active+recovery', () => {
  const { m, events } = setup({ gap: 100 });
  const t0 = m.ticks + 1;
  run(m, 1, { lp: true });
  run(m, 30);
  const hit = ev(events, 'hit')[0];
  const lp = makeDef('a').normals.stand.lp;
  assert.ok(hit, 'jab connects');
  assert.equal(hit.tick - t0, lp.startup, 'hit lands on frame startup+1 (tick offset = startup)');
  assert.equal(hit.strength, 'light');
});
test('frame data: on-hit / on-block advantage = stun - active - recovery (hit on the first active frame, hitstop excluded)', () => {
  for (const blocked of [false, true]) {
    const { m } = setup({ gap: 100 });
    const lp = makeDef('a').normals.stand.lp;
    const back = blocked ? { x: 1, y: 0 } : N;
    const busy = [0, 0];
    for (let i = 0; i < 60; i++) {
      m.update(DT, [i === 0 ? { lp: true } : N, back]);
      const s = m.snapshot();
      s.fighters.forEach((f, k) => { if (f.state === 'attack' || f.state === 'hitstun' || (f.state === 'block' && f.animLen > f.animFrame)) busy[k] = m.ticks; });
    }
    const stun = blocked ? lp.blockstun : lp.hitstun;
    const adv = busy[1] - busy[0];
    assert.equal(adv, stun - lp.active - lp.recovery, `${blocked ? "block" : "hit"} advantage`);
  }
});

// ---------------- block rules ----------------
function blockCase(attackInput, defenderInput) {
  const { m, events } = setup({ gap: 100 });
  run(m, 20, (i) => (i === 0 ? attackInput : N), defenderInput);
  return ev(events, 'hit')[0];
}
test('blocking: stand guard blocks mid and overhead, not low; crouch guard blocks mid and low, not overhead', () => {
  const standBack = { x: 1, y: 0 }, crouchBack = { x: 1, y: -1 };
  assert.equal(blockCase({ lk: true }, standBack).blocked, true, 'mid vs stand');
  assert.equal(blockCase({ lk: true }, crouchBack).blocked, true, 'mid vs crouch');
  assert.equal(blockCase({ mp: true }, standBack).blocked, true, 'overhead vs stand');
  assert.equal(blockCase({ mp: true }, crouchBack).blocked, false, 'overhead vs crouch');
  assert.equal(blockCase({ y: -1, lk: true }, crouchBack).blocked, true, 'low vs crouch');
  assert.equal(blockCase({ y: -1, lk: true }, standBack).blocked, false, 'low vs stand');
  assert.equal(blockCase({ lk: true }, N).blocked, false, 'no guard');
  assert.equal(blockCase({ lk: true }, { x: -1, y: 0 }).blocked, false, 'holding forward');
});
test('chip: blocked specials chip, blocked normals do not', () => {
  const { m, events } = setup({ gap: 260 });
  run(m, 1, { x: 0, y: -1 }); run(m, 1, { x: 1, y: -1 }); run(m, 1, { x: 1, y: 0, lp: true });
  run(m, 60, N, { x: 1, y: 0 });
  const h = ev(events, 'hit')[0];
  assert.equal(h.blocked, true); assert.equal(h.damage, 12);
  assert.equal(m.snapshot().fighters[1].hp, 988);
  const n = blockCase({ lk: true }, { x: 1, y: 0 });
  assert.equal(n.damage, 0);
});

// ---------------- throws ----------------
test('throw: 6+HP in range throws (unblockable); lp+lk within 7 frames techs', () => {
  const { m, events } = setup({ gap: 100 });
  run(m, 1, { x: 1, y: 0, hp: true }); run(m, 40, N, { x: 1, y: 0 });
  assert.equal(ev(events, 'throw').length, 1);
  assert.equal(m.snapshot().fighters[1].hp, 880);
  const { m: m2, events: e2 } = setup({ gap: 100 });
  run(m2, 1, { x: 1, y: 0, hp: true }); run(m2, 2); run(m2, 1, N, { lp: true, lk: true }); run(m2, 30);
  assert.equal(ev(e2, 'tech').length, 1);
  assert.equal(m2.snapshot().fighters[1].hp, 1000);
  const { m: m3, events: e3 } = setup({ gap: 100 });
  run(m3, 1, { x: 1, y: 0, hp: true }); run(m3, 9); run(m3, 1, N, { lp: true, lk: true }); run(m3, 30);
  assert.equal(ev(e3, 'tech').length, 0, 'too late to tech');
  assert.equal(m3.snapshot().fighters[1].hp, 880);
});
test('throw: out of range 6+HP is a normal heavy punch', () => {
  const { m, events } = setup({ gap: 200 });
  run(m, 1, { x: 1, y: 0, hp: true }); run(m, 5);
  assert.equal(ev(events, 'throw').length, 0);
  assert.equal(m.snapshot().fighters[0].anim, 'hook');
});
test('command grab 63214P grabs close and ignores guarding', () => {
  const { m, events } = setup({ gap: 100 });
  for (const d of [[1, 0], [1, -1], [0, -1], [-1, -1]]) run(m, 1, { x: d[0], y: d[1] }, { x: 1, y: 0 });
  run(m, 1, { x: -1, y: 0, lp: true }, { x: 1, y: 0 }); run(m, 40, N, { x: 1, y: 0 });
  assert.equal(ev(events, 'special')[0]?.move, 'acg');
  assert.equal(m.snapshot().fighters[1].hp, 850);
});

// ---------------- combos ----------------
test('combo scaling: 100, 100, 80, 70 % on consecutive hits of one combo', () => {
  const { m, events } = setup({ gap: 100 });
  run(m, 1, { hk: true }); run(m, 60);
  const d = ev(events, 'hit').map((h) => h.damage);
  assert.deepEqual(d, [100, 100, 80, 70]);
  assert.deepEqual(ev(events, 'hit').map((h) => h.combo), [1, 2, 3, 4]);
  assert.equal(m.snapshot().fighters[1].hp, 650);
});
test('cancel: a jab that connects is cancelled into a special typed during hitstop; without a hit it is not', () => {
  const dp = (m) => { run(m, 1, { lp: true }); run(m, 3); run(m, 1, { x: 1, y: 0 }); run(m, 1, { x: 0, y: -1 }); run(m, 1, { x: 1, y: -1, mp: true }); run(m, 40); };
  const { m, events } = setup({ gap: 100 });
  dp(m);
  assert.equal(ev(events, 'special')[0]?.move, 'adp');
  assert.ok(ev(events, 'hit').length >= 2);
  const { m: m2, events: e2 } = setup({ gap: 400 });
  dp(m2);
  assert.equal(ev(e2, 'special').length, 0, 'a whiffed jab cannot be cancelled');
});

// ---------------- projectiles ----------------
test('projectiles: opposing projectiles clash and vanish; a lone one hits', () => {
  const { m, events } = setup({ gap: 400 });
  const fb = (i) => [{ x: 0, y: -1 }, { x: 1, y: -1 }, { x: 1, y: 0, lp: true }][i] ?? N;
  const fbL = (i) => [{ x: 0, y: -1 }, { x: -1, y: -1 }, { x: -1, y: 0, lp: true }][i] ?? N;
  run(m, 80, fb, fbL);
  assert.equal(ev(events, 'projectile').length, 2);
  assert.equal(ev(events, 'hit').length, 0, 'clash: nobody is hit');
  assert.equal(m.snapshot().projectiles.length, 0);
  const { m: m2, events: e2 } = setup({ gap: 400 });
  run(m2, 80, fb, N);
  assert.equal(ev(e2, 'hit').length, 1);
  assert.equal(m2.snapshot().fighters[1].hp, 940);
});
test('projectiles: one on screen per owner', () => {
  const { m, events } = setup({ gap: 500 });
  const fb = (i) => [{ x: 0, y: -1 }, { x: 1, y: -1 }, { x: 1, y: 0, lp: true }][i % 36] ?? N;
  run(m, 70, fb);
  assert.equal(ev(events, 'projectile').length, 1);
});

// ---------------- super, knockdown ----------------
test('super costs a full meter and is refused without it', () => {
  const seq = (i) => [{ x: 0, y: -1 }, { x: 1, y: -1 }, { x: 1, y: 0 }, { x: 0, y: -1 }, { x: 1, y: -1 }, { x: 1, y: 0, lp: true }][i] ?? N;
  const { m, events } = setup({ gap: 100 });
  run(m, 60, seq);
  assert.equal(ev(events, 'super').length, 0);
  const { m: m2, events: e2 } = setup({ gap: 100 });
  m2.state.fighters[0].meter = 1000;
  run(m2, 60, seq);
  assert.equal(ev(e2, 'super').length, 1);
  assert.equal(ev(e2, 'hit')[0].strength, 'super');
  assert.ok(m2.snapshot().fighters[0].meter < 1000);
});
test('sweep knocks down; the knocked-down fighter is invulnerable through wakeup', () => {
  const { m, events } = setup({ gap: 100 });
  run(m, 1, { y: -1, hk: true }); run(m, 30);
  assert.equal(ev(events, 'knockdown').length, 1);
  const s = m.snapshot().fighters[1];
  assert.ok(['knockdown', 'getup'].includes(s.state)); assert.equal(s.invuln, true);
});

// ---------------- rounds ----------------
test('KO -> roundEnd -> round 2 -> matchEnd with outcome', () => {
  const { m, events } = setup({ gap: 100 });
  for (let r = 0; r < 2; r++) {
    m.state.fighters[1].hp = 10;
    m.state.fighters[0].x = -50; m.state.fighters[1].x = 50;
    run(m, 1, { lk: true }); run(m, 400);
  }
  assert.deepEqual(ev(events, 'ko').map((e) => e.loser), [1, 1]);
  assert.deepEqual(ev(events, 'roundEnd').map((e) => [e.winner, e.reason]), [[0, 'ko'], [0, 'ko']]);
  assert.equal(ev(events, 'matchEnd')[0].winner, 0);
  assert.deepEqual(m.outcome, { winner: 0, reason: 'ko' });
  const s = m.snapshot();
  assert.equal(s.phase, 'matchEnd'); assert.deepEqual(s.wins, [2, 0]);
  assert.equal(s.fighters[0].state, 'win'); assert.equal(s.fighters[1].state, 'lose');
  assert.ok(ev(events, 'roundStart').length >= 1 && ev(events, 'fight').length >= 1);
});
test('timeout: higher health percentage wins the round', () => {
  const { m, events } = setup({ gap: 300, roundTime: 2 });
  m.state.fighters[0].hp = 500;
  run(m, 130);
  assert.equal(ev(events, 'timeUp').length, 1);
  assert.deepEqual(ev(events, 'roundEnd')[0], { type: 'roundEnd', winner: 1, reason: 'time', tick: ev(events, 'roundEnd')[0].tick });
  assert.deepEqual(m.snapshot().wins, [0, 1]);
});
test('draw gives both a point; a draw that would end the match goes to sudden death', () => {
  const { m, events } = setup({ gap: 300, roundTime: 1, rounds: 2 });
  run(m, 70);
  assert.equal(ev(events, 'roundEnd')[0].reason, 'draw');
  assert.deepEqual(m.snapshot().wins, [1, 1]);
  run(m, 150 + 2 + 70); // round 2: draw again -> would end 2-2 -> sudden death
  assert.equal(ev(events, 'roundEnd').length, 2);
  assert.deepEqual(m.snapshot().wins, [1, 1]);
  run(m, 160);
  assert.equal(m.state.suddenDeath, true);
  assert.equal(m.snapshot().round, 3);
  m.state.fighters[0].x = -50; m.state.fighters[1].x = 50; m.state.timer = 600;
  run(m, 1, { lk: true }); run(m, 300);
  assert.deepEqual(m.outcome, { winner: 0, reason: 'ko' }, 'any clean hit ends sudden death');
});
test('timer counts whole seconds; intro holds the fight', () => {
  const m = F.createMatch({ fighters: [makeDef('a'), makeDef('b')], roundTime: 99, introFrames: 90 });
  m.update(DT, [{ x: 1 }, N]);
  assert.equal(m.snapshot().phase, 'intro');
  assert.equal(m.snapshot().fighters[0].state, 'intro');
  for (let i = 0; i < 89; i++) m.update(DT, [{ x: 1 }, N]);
  assert.equal(m.snapshot().phase, 'fight');
  assert.equal(m.snapshot().timer, 99);
  assert.equal(m.snapshot().fighters[0].x, -150);
});

// ---------------- snapshot, walls, gap ----------------
test('snapshot has exactly the §4.3 shape', () => {
  const { m } = setup({ gap: 300 });
  const s = m.snapshot();
  assert.deepEqual(Object.keys(s).sort(), ['fighters', 'hitstop', 'outcome', 'phase', 'projectiles', 'round', 't', 'ticks', 'timer', 'wins'].sort());
  assert.deepEqual(Object.keys(s.fighters[0]).sort(), ['id', 'x', 'y', 'face', 'vx', 'vy', 'hp', 'maxHp', 'meter', 'stun', 'combo', 'state', 'anim', 'animFrame', 'animLen', 'blocking', 'crouching', 'airborne', 'invuln', 'flash'].sort());
  for (const f of s.fighters) { assert.ok(F.STATES.includes(f.state)); assert.ok(F.BASE_ANIMS.includes(f.anim) || F.POSES.includes(f.anim)); }
});
test('walls, pushboxes and maxGap hold', () => {
  const { m } = setup({ gap: 100 });
  run(m, 120, { x: 1 }, { x: -1 });
  let s = m.snapshot();
  assert.ok(Math.abs(s.fighters[1].x - s.fighters[0].x) >= 69.9, 'pushboxes never overlap');
  run(m, 400, { x: -1 }, { x: 1 });
  s = m.snapshot();
  assert.ok(Math.abs(s.fighters[1].x - s.fighters[0].x) <= 520.01, 'max gap');
  assert.ok(s.fighters.every((f) => Math.abs(f.x) <= 700 - 35 + 1e-6), 'walls');
});
test('jumping: neutral, forward and back arcs; one air attack per jump', () => {
  for (const [x, sign] of [[0, 0], [1, 1], [-1, -1]]) {
    const { m, events } = setup({ gap: 400 });
    const x0 = m.snapshot().fighters[0].x;
    run(m, 1, { x, y: 1 }); run(m, 10);
    assert.equal(m.snapshot().fighters[0].airborne, true);
    run(m, 60);
    assert.equal(ev(events, 'jump').length, 1); assert.equal(ev(events, 'land').length, 1);
    assert.equal(Math.sign(Math.round(m.snapshot().fighters[0].x - x0)), sign);
  }
});

// ---------------- determinism ----------------
function scripted(seed) {
  let s = seed;
  const r = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  return () => ({ x: Math.floor(r() * 3) - 1, y: Math.floor(r() * 3) - 1, lp: r() < 0.1, mp: r() < 0.05, hp: r() < 0.05, lk: r() < 0.08, mk: r() < 0.05, hk: r() < 0.04 });
}
test('determinism: same seed + inputs -> identical snapshots; clone is deep and replays identically', () => {
  const mk = () => F.createMatch({ seed: 9, fighters: [makeDef('a'), makeDef('b')], introFrames: 10 });
  const a = mk(), b = mk(), ia = scripted(5), ib = scripted(5);
  for (let i = 0; i < 1500; i++) { a.update(DT, [ia(), ia()]); b.update(DT, [ib(), ib()]); }
  assert.deepEqual(a.snapshot(), b.snapshot());
  const c = a.clone();
  assert.deepEqual(c.snapshot(), a.snapshot());
  assert.deepEqual(c.state, a.state);
  const ic = scripted(77), id = scripted(77);
  for (let i = 0; i < 600; i++) { const x = ic(), y = ic(); a.update(DT, [x, y]); }
  for (let i = 0; i < 600; i++) { const x = id(), y = id(); c.update(DT, [x, y]); }
  assert.deepEqual(c.snapshot(), a.snapshot());
  const t = a.t, d = a.clone(); d.update(DT, [N, N]);
  assert.equal(a.t, t, 'clone does not touch the original');
  d.state.fighters[0].hp = -5; assert.notEqual(a.state.fighters[0].hp, -5);
});
test('clone has events off', () => {
  const events = [];
  const m = F.createMatch({ fighters: [makeDef('a'), makeDef('b')], introFrames: 1, bus: { emit: (t) => events.push(t) } });
  const n = events.length, c = m.clone();
  for (let i = 0; i < 30; i++) c.update(DT, [N, N]);
  assert.equal(events.length, n);
});

// ---------------- validation ----------------
test('validateFighterDef catches malformed defs and passes a good one', () => {
  assert.deepEqual(F.validateFighterDef(makeDef('a')).errors, []);
  const bad = makeDef('a');
  bad.normals.stand.lp.pose = 'moonwalk'; bad.specials[0].command = '999P'; delete bad.throw; bad.health = 0;
  bad.normals.crouch.mk.level = 'sideways'; bad.normals.air.hk.startup = 0;
  const e = F.validateFighterDef(bad).errors.join('\n');
  for (const k of ['moonwalk', 'bad command', 'throw', 'health', 'level', 'startup']) assert.match(e, new RegExp(k));
  assert.ok(F.validateFighterDef(null).errors.length);
  assert.throws(() => F.createMatch({ fighters: [bad, makeDef('b')] }));
});

// ---------------- frame data table (factory addition) ----------------
test('frameDataTable: one row per move, advantage = stun - active - recovery, KD and - for special cases', () => {
  const d = makeDef('a'), rows = F.frameDataTable(d);
  assert.equal(rows.length, F.allMoves(d).length);
  const jab = rows.find((r) => r.input === '5LP');
  assert.equal(jab.advHit, '+' + (16 - 2 - 7)); assert.equal(jab.advBlock, '+' + (12 - 2 - 7));
  assert.equal(rows.find((r) => r.input === '2HK').advHit, 'KD');
  assert.equal(rows.find((r) => r.input === '236P').advHit, '-');
  assert.match(F.frameDataMarkdown(d), /^\| Input \| Name/);
});

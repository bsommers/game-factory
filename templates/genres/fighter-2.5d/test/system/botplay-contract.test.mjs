// The botplay contract (docs/BOTPLAY.md) for the fighter-2.5d genre: the 5 contract modules, one level JSON per ladder match equal to
// src/data/ladder.js, a bot that wins every match >= 80 % (medium and hard), a novice that does not, determinism + clone, the tools,
// and the smoke autostart convention (window.__game). Runs in a scaffolded game (tools/ present) and skips tool checks elsewhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SRC = path.join(ROOT, 'src');
const imp = (f) => import(pathToFileURL(path.join(SRC, f)).href);
const tool = (n) => (fs.existsSync(path.join(ROOT, 'tools', n)) ? path.join(ROOT, 'tools', n) : null);
const run = (t, ...a) => spawnSync(process.execPath, [t, ...a], { encoding: 'utf8', cwd: ROOT, timeout: 240000 });
const DT = 1 / 60;

function play(createGame, createBot, level, seed, skill) {
  const g = createGame({ seed, level }), bot = createBot({ skill, seed });
  for (let i = 0; i < 180 / DT && !g.outcome; i++) g.update(DT, bot.decide(g));
  return g;
}

test('the 5 contract modules exist and export what botplay imports', async () => {
  for (const f of ['levels/load-node.js', 'sim/game.js', 'sim/autopilot.js', 'core/events.js', 'core/defs.js']) assert.ok(fs.existsSync(path.join(SRC, f)), f);
  assert.equal(typeof (await imp('levels/load-node.js')).loadLevel, 'function');
  assert.equal(typeof (await imp('sim/game.js')).createGame, 'function');
  assert.equal(typeof (await imp('sim/autopilot.js')).createBot, 'function');
  assert.equal(typeof (await imp('core/events.js')).createBus, 'function');
  assert.equal((await imp('core/defs.js')).DT, DT);
});

test('src/levels/*.json are exactly the ladder (src/data/ladder.js), DEFAULT_LEVEL is match 1, every level validates', async () => {
  const { loadLevel, listLevels } = await imp('levels/load-node.js'), { LADDER } = await imp('data/ladder.js'), { DEFAULT_LEVEL } = await imp('sim/game.js');
  const { validateLevel } = await imp('levels/level.js');
  assert.deepEqual(listLevels(), LADDER.map((l) => l.id));
  for (const l of LADDER) { assert.deepEqual(loadLevel(l.id), JSON.parse(JSON.stringify(l))); assert.deepEqual(validateLevel(l), { ok: true, errors: [] }); }
  assert.equal(DEFAULT_LEVEL.id, LADDER[0].id);
  const bad = validateLevel({ id: 'x', p1: 'nobody', p2: 'red', cpuLevel: 9 });
  assert.equal(bad.ok, false); assert.equal(bad.errors.length, 2);
});

test('the bot wins every ladder match on >= 80 % of seeds (medium and hard); the novice (skill 0) loses match 1', async () => {
  const { createGame } = await imp('sim/game.js'), { createBot } = await imp('sim/autopilot.js'), { LADDER } = await imp('data/ladder.js');
  const { applyDifficulty } = await imp('levels/difficulty.js');
  const seeds = [1, 2, 3, 4, 5, 6];
  for (const lv of LADDER) for (const diff of ['medium', 'hard']) {
    const wins = seeds.filter((s) => play(createGame, createBot, applyDifficulty(lv, diff), s, 1).outcome?.win).length;
    assert.ok(wins / seeds.length >= 0.8, `${lv.id} ${diff}: bot won ${wins}/${seeds.length}`);
  }
  const novice = seeds.filter((s) => play(createGame, createBot, LADDER[0], s, 0).outcome?.win).length;
  assert.ok(novice / seeds.length < 0.5, `the CPU has teeth: novice won ${novice}/${seeds.length}`);
});

test('versus mode (level.p2human) takes [inP1, inP2] and P2 obeys its input', async () => {
  const { createGame } = await imp('sim/game.js');
  const g = createGame({ seed: 1, level: { p2human: true, introFrames: 1 } });
  const x0 = g.snapshot().fighters[1].x;
  for (let i = 0; i < 60; i++) g.update(DT, [null, { x: 1, y: 0 }]); // P2 faces left: x = +1 walks back toward its wall
  assert.ok(g.snapshot().fighters[1].x > x0 + 50, 'P2 walked');
});

test('snapshot carries what the view, HUD and smoke read', async () => {
  const { createGame } = await imp('sim/game.js');
  const g = createGame({ seed: 2 }); for (let i = 0; i < 200; i++) g.update(DT, { x: 1 });
  const s = g.snapshot();
  for (const k of ['phase', 'round', 'timer', 'wins', 'fighters', 'projectiles', 'player', 'level', 'stage']) assert.ok(k in s, k);
  for (const k of ['id', 'x', 'y', 'face', 'hp', 'maxHp', 'meter', 'anim', 'animFrame', 'animLen', 'state', 'flash', 'combo']) assert.ok(k in s.fighters[0], k);
  assert.equal(s.fighters[0].face, 1); assert.equal(s.fighters[1].face, -1);
});

test('game is deterministic, cloneable and clone() does not touch the original', async () => {
  const { createGame } = await imp('sim/game.js');
  const a = createGame({ seed: 7 }), b = createGame({ seed: 7 });
  for (let i = 0; i < 400; i++) { const inp = { x: i % 90 < 60 ? 1 : 0, lp: i % 20 === 0 }; a.update(DT, inp); b.update(DT, inp); }
  assert.deepEqual(a.snapshot(), b.snapshot());
  const t0 = a.t, s0 = JSON.stringify(a.snapshot()), c = a.clone();
  for (let i = 0; i < 120; i++) c.update(DT, { x: 1, hp: i % 10 === 0 });
  assert.equal(a.t, t0); assert.equal(JSON.stringify(a.snapshot()), s0); assert.ok(c.t > t0);
});

test('botplay.mjs passes on every ladder level and fighter-balance shows no pairing beyond 75/25', { skip: !tool('botplay.mjs') }, async () => {
  const { LADDER } = await imp('data/ladder.js');
  for (const l of LADDER) {
    const r = run(tool('botplay.mjs'), '--level', l.id, '--seeds', '1,2,3,4,5');
    assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /cleared [45]\/5/);
  }
  const b = run(tool('fighter-balance.mjs'), '--roster', 'src/data/roster.js', '--seeds', '6', '--strict');
  assert.equal(b.status, 0, b.stdout + b.stderr); assert.match(b.stdout, /no pairing beyond/);
});

test('verify.mjs fails when botplay exits nonzero (no `|| true`)', { skip: !fs.existsSync(path.join(ROOT, 'scripts/verify.mjs')) }, () => {
  const v = fs.readFileSync(path.join(ROOT, 'scripts/verify.mjs'), 'utf8');
  assert.doesNotMatch(v, /botplay[^\n]*\|\|\s*true/); assert.match(v, /process\.exit\(b\.status\)/);
});

// ---- smoke autostart convention: main.js honours ?autostart=1&seed=N&bot=1 and publishes window.__game (the view is optional) ----
test('main.js: ?autostart=1&seed=3&bot=1 starts without the menu, window.__game advances, the HUD gets the names', async () => {
  const noop = () => {};
  // fake DOM element: remembers assigned props, every unknown method is a no-op
  const node = () => new Proxy({ style: { setProperty: noop }, classList: { add: noop, remove: noop, toggle: noop, contains: () => false }, children: [], hidden: true, textContent: '', innerHTML: '' },
    { get: (o, k) => (k in o ? o[k] : typeof k === 'string' ? noop : undefined), set: (o, k, v) => { o[k] = v; return true; } });
  const ctx = new Proxy({}, { get: () => noop, set: () => true });
  const canvas = { width: 960, height: 540, getContext: () => ctx, addEventListener: noop, getBoundingClientRect: () => ({ left: 0, top: 0, width: 960, height: 540 }) };
  const hud = node(), made = [];
  let raf = null;
  const saved = Object.fromEntries(['document', 'location', 'addEventListener', 'requestAnimationFrame', 'window'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  Object.assign(globalThis, { window: globalThis, location: { search: '?autostart=1&seed=3&bot=1' }, addEventListener: noop, requestAnimationFrame: (f) => { raf = f; },
    document: { getElementById: (id) => (id === 'game' ? canvas : id === 'hud' ? hud : null), createElement: (tag) => { const n = node(); n.tag = tag; made.push(n); return n; }, body: { append: noop, appendChild: noop } } });
  const warn = console.warn; console.warn = noop;
  try {
    await import(pathToFileURL(path.join(SRC, 'main.js')).href + '?autostart-test');
    assert.ok(globalThis.__game, 'window.__game must exist right after autostart');
    assert.equal(globalThis.__game.seed, 3);
    assert.ok(!made.some((n) => n.id === 'startmenu'), 'no menu in autostart');
    assert.equal(hud.hidden, false, 'HUD shown');
    let now = 0; for (let i = 0; i < 60; i++) { now += 16.7; const f = raf; raf = null; f(now); }
    assert.ok(globalThis.__game.t > 0.5, 't must advance, got ' + globalThis.__game.t);
    assert.ok(globalThis.__game.ticks > 30);
    assert.equal(typeof globalThis.__game.snapshot().player.x, 'number');
    assert.equal(globalThis.__game.viewReady, false, 'no WebGL in Node: the view never claims ready');
  } finally {
    console.warn = warn;
    for (const [k, d] of Object.entries(saved)) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; }
    delete globalThis.__game;
  }
});

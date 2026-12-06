// The botplay contract (docs/BOTPLAY.md): 5 modules, a trivial level a lookahead bot clears >=80%, a novice that does not, and the
// smoke autostart convention. Runs in the factory template and in a scaffolded game (tools/botplay.mjs is found either way).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const SRC = path.join(ROOT, 'src');
const imp = (f) => import(pathToFileURL(path.join(SRC, f)).href);

// In a game the tools sit in <game>/tools; in the factory template they live in <factory>/tools/web and expect a sibling src/.
function toolPath(name) {
  const game = path.join(ROOT, 'tools', name);
  if (fs.existsSync(game)) return game;
  const fac = path.join(ROOT, '..', '..', 'tools', 'web', name);
  if (!fs.existsSync(fac)) return null;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-'));
  process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
  fs.mkdirSync(path.join(tmp, 'tools'));
  fs.symlinkSync(SRC, path.join(tmp, 'src'), 'dir');
  fs.copyFileSync(fac, path.join(tmp, 'tools', name));
  return path.join(tmp, 'tools', name);
}
const run = (tool, ...a) => spawnSync(process.execPath, [tool, ...a], { encoding: 'utf8', cwd: ROOT, timeout: 120000 });

test('the 5 contract modules exist and export what botplay imports', async () => {
  for (const f of ['levels/load-node.js', 'sim/game.js', 'sim/autopilot.js', 'core/events.js', 'core/defs.js']) assert.ok(fs.existsSync(path.join(SRC, f)), f);
  assert.equal(typeof (await imp('levels/load-node.js')).loadLevel, 'function');
  assert.equal(typeof (await imp('sim/game.js')).createGame, 'function');
  assert.equal(typeof (await imp('sim/autopilot.js')).createBot, 'function');
  assert.equal(typeof (await imp('core/events.js')).createBus, 'function');
  assert.ok((await imp('core/defs.js')).DT > 0);
});

test('levels/level01.json and the browser DEFAULT_LEVEL are the same level', async () => {
  const { loadLevel } = await imp('levels/load-node.js'), { DEFAULT_LEVEL } = await imp('sim/game.js');
  assert.deepEqual(JSON.parse(JSON.stringify(DEFAULT_LEVEL)), loadLevel('level01'));
});

test('brawler bot clears >=80% of seeds on every difficulty tier; the novice (skill 0, never attacks) does not clear', async () => {
  const { createGame } = await imp('sim/game.js'), { createBot } = await imp('sim/autopilot.js'), { loadLevel } = await imp('levels/load-node.js'), { DT } = await imp('core/defs.js');
  const { applyDifficulty } = await imp('levels/difficulty.js');
  const seeds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const rate = (skill, diff = 'medium') => seeds.filter((seed) => {
    const g = createGame({ seed, level: applyDifficulty(loadLevel('level01'), diff) }), bot = createBot({ skill, seed });
    for (let i = 0; i < 120 / DT && !g.outcome; i++) g.update(DT, bot.decide(g));
    return g.outcome?.win;
  }).length / seeds.length;
  assert.ok(rate(1) >= 0.8, 'skill 1 rate ' + rate(1));
  assert.ok(rate(1, 'hard') >= 0.8, 'hard rate ' + rate(1, 'hard'));
  assert.equal(rate(0), 0, 'the level has teeth: a bot that never fights loses');
});

test('bot never stalls: a level without waves is cleared at once', async () => {
  const { createGame } = await imp('sim/game.js'), { createBot } = await imp('sim/autopilot.js'), { DT } = await imp('core/defs.js');
  const g = createGame({ seed: 1, level: { id: 'e', length: 2000, waves: [] } }), bot = createBot({ skill: 1 });
  for (let i = 0; i < 5 / DT && !g.outcome; i++) g.update(DT, bot.decide(g));
  assert.equal(g.outcome?.win, true);
});

test('a wave locks the camera and the snapshot carries what the renderer draws', async () => {
  const { createGame } = await imp('sim/game.js'), { DT } = await imp('core/defs.js');
  const g = createGame({ seed: 2, level: { id: 't', length: 3000, player: { x: 100, z: 150 }, waves: [{ at: 0, spawns: [{ type: 'thug', count: 1, side: 'left', delay: 0 }] }] } });
  for (let i = 0; i < 40; i++) g.update(DT, {});
  const s = g.snapshot();
  assert.equal(s.foes.length, 1); assert.ok(s.cam.locked, 'camera locks during a wave');
  for (const k of ['x', 'y', 'z', 'face', 'hp', 'maxHp', 'pose', 'phase']) assert.ok(k in s.player, k);
  assert.ok(Array.isArray(s.props) && Array.isArray(s.pickups) && s.wave.total === 1);
});

test('the renderer draws a snapshot (toon and pixel16 paths) without throwing', async () => {
  const calls = { n: 0 }, ctx = new Proxy({}, { get: (_, k) => (k === 'createLinearGradient' ? () => ({ addColorStop() {} }) : () => { calls.n++; }), set: () => true });
  const { createRenderer } = await imp('render/renderer.js'), { createGame } = await imp('sim/game.js'), { DT } = await imp('core/defs.js');
  const g = createGame({ seed: 1 }); for (let i = 0; i < 30; i++) g.update(DT, { dx: 1, attack: i % 2 === 0 });
  for (const style of ['toon', 'pixel16']) {
    const canvas = { width: 0, height: 0, getContext: () => ctx };
    Object.assign(globalThis, { document: { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) } });
    try { const r = createRenderer(canvas, { style }); r.render(g.snapshot(), 0.5); assert.equal(r.style, style); } finally { delete globalThis.document; }
  }
  assert.ok(calls.n > 50, 'draw calls: ' + calls.n);
});

test('game is deterministic, cloneable and clone() does not touch the original', async () => {
  const { createGame } = await imp('sim/game.js'), { DT } = await imp('core/defs.js');
  const a = createGame({ seed: 7 }), b = createGame({ seed: 7 });
  for (let i = 0; i < 120; i++) { a.update(DT, { dx: 1, dy: 0.2 }); b.update(DT, { dx: 1, dy: 0.2 }); }
  assert.deepEqual(a.snapshot(), b.snapshot());
  const t0 = a.t, c = a.clone(); for (let i = 0; i < 60; i++) c.update(DT, { dx: 1, dy: 0 });
  assert.equal(a.t, t0); assert.ok(c.t > t0);
});

test('botplay.mjs passes on the shipped level (exit 0) and balance.mjs prints a skill x seed table', { skip: !toolPath('botplay.mjs') }, () => {
  const r = run(toolPath('botplay.mjs'), '--level', 'level01', '--seeds', '1,2,3,4,5');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /cleared \d+\/5/);
  const b = run(toolPath('balance.mjs'), '--level', 'level01', '--skills', '0,1', '--seeds', '1,2,3,4');
  assert.equal(b.status, 0, b.stdout + b.stderr);
  assert.match(b.stdout, /skill 0\s+skill 1/); assert.match(b.stdout, /level01\s+\d+%/);
});

test('botplay exits 1 below the 80% bar (what verify.sh now enforces); balance --strict flags a toothless level', { skip: !toolPath('botplay.mjs') }, () => {
  const r = run(toolPath('botplay.mjs'), '--level', 'level01', '--seeds', '1,2,3,4,5', '--skill', '0', '--diff', 'insane');
  assert.equal(r.status, 1, r.stdout + r.stderr);
  // Private sandbox with a REAL copy of src/: the level file must never appear in the shared src/levels, where concurrent
  // test files (and other runs) list and read every level.
  const box = fs.mkdtempSync(path.join(os.tmpdir(), 'bp-triv-'));
  try {
    fs.mkdirSync(path.join(box, 'tools'));
    fs.cpSync(SRC, path.join(box, 'src'), { recursive: true });
    fs.copyFileSync(toolPath('balance.mjs'), path.join(box, 'tools', 'balance.mjs'));
    fs.writeFileSync(path.join(box, 'src', 'levels', '__tmp-trivial.json'), '{"id":"__tmp-trivial"}');
    const b = spawnSync(process.execPath, [path.join(box, 'tools', 'balance.mjs'), '--level', '__tmp-trivial', '--skills', '0,1', '--seeds', '1,2,3', '--strict'], { encoding: 'utf8', cwd: box, timeout: 120000 });
    assert.equal(b.status, 1, b.stdout + b.stderr); assert.match(b.stdout, /skill 0 clears 100%.*untested for humans/);
  } finally { fs.rmSync(box, { recursive: true, force: true }); }
});

test('verify.mjs fails when botplay exits nonzero (no `|| true`)', () => {
  const v = fs.readFileSync(path.join(ROOT, 'scripts/verify.mjs'), 'utf8');
  assert.doesNotMatch(v, /botplay[^\n]*\|\|\s*true/);
  assert.match(v, /process\.exit\(b\.status\)/);
});

// ---- smoke autostart convention: main.js honours ?autostart=1&seed=N and publishes window.__game ----
test('main.js: ?autostart=1&seed=3 starts without the menu and window.__game advances', async () => {
  const noop = () => {};
  const ctx = new Proxy({}, { get: () => noop, set: () => true });
  const canvas = { width: 960, height: 540, getContext: () => ctx };
  let raf = null, menuMade = false;
  const saved = Object.fromEntries(['document', 'location', 'addEventListener', 'requestAnimationFrame', 'window'].map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  Object.assign(globalThis, { window: globalThis, location: { search: '?autostart=1&seed=3&bot=1' }, addEventListener: noop, requestAnimationFrame: (f) => { raf = f; },
    document: { getElementById: () => canvas, createElement: () => { menuMade = true; return { append: noop, addEventListener: noop, classList: { add: noop } }; }, body: { append: noop } } });
  try {
    await import(pathToFileURL(path.join(SRC, 'main.js')).href + '?autostart-test');
    assert.ok(globalThis.__game, 'window.__game must exist right after autostart');
    assert.equal(globalThis.__game.seed, 3);
    assert.equal(menuMade, false, 'no menu in autostart');
    assert.equal(globalThis.__game.t, 0);
    let now = 0; for (let i = 0; i < 30; i++) { now += 16.7; const f = raf; raf = null; f(now); }
    assert.ok(globalThis.__game.t > 0, 't must advance, got ' + globalThis.__game.t);
    assert.ok(globalThis.__game.ticks > 0);
    assert.equal(typeof globalThis.__game.snapshot().player.x, 'number');
  } finally {
    for (const [k, d] of Object.entries(saved)) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k]; }
    delete globalThis.__game;
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRegistry } from '../factory-core/index.mjs';
import { today, askClaude, checkShape, createForge, forgeWithModel, jumpReach, plainSchema } from '../factory-core/level-forge/index.mjs';
import adapter from './fixtures/level-forge-cavern/tools/level-forge.adapter.mjs';

const FIXTURE = fileURLToPath(new URL('./fixtures/level-forge-cavern/', import.meta.url));
const forge = createForge(adapter);
// Broken levels set their own ground, which the kit would also refuse, so the geometry rules are tested without it.
const bare = createForge({ ...adapter, kit: undefined });
const good = () => ({ id: 'try', name: 'Try', theme: 'damp', spans: 3, floor: [[[0, 120], [200, 120]]], bats: [300], torches: [150] });
const gap = (a, b, y = 120) => ({ spans: 1, bats: [], torches: [], floor: [[[0, 120], [a, 120]], [[b, y], [200, 120]]] });
const errors = (def, f = bare) => [...new Set(f.check(def).issues.filter((i) => i.level === 'error').map((i) => i.code))];
const project = (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'lforge-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  cpSync(FIXTURE, dir, { recursive: true });
  return dir;
};

test('a good level passes, and each broken one fails for its own reason only', () => {
  assert.deepEqual(errors(good()), []);
  const broken = {
    shape: [{ bats: '300' }, { spans: 9 }, { wolves: [100] }, { id: 'Bad Id' }, { floor: [] }, { floor: [[[0, NaN], [200, 120]]] }, { mud: [[100]] }],
    'ground-order': [{ floor: [[[0, 120], [120, 120], [90, 120], [200, 120]]] }], 'too-steep': [{ floor: [[[0, 120], [90, 120], [95, 60], [200, 60]]] }],
    backwards: [{ mud: [[120, 90]] }], 'no-ground-at-edge': [{ spans: 1, bats: [], torches: [], floor: [[[20, 120], [200, 120]]] }],
    'open-seam': [{ floor: [[[0, 120], [199, 120]]] }], outside: [{ torches: [700] }], 'in-the-air': [{ ...gap(100, 125), torches: [110] }],
    'loose-ladder': [{ ropes: [[100, 60, 120]] }], 'tiny-slab': [{ ...gap(90, 130), stones: [[108, 112, 120]] }],
    'sealed-floor': [{ spans: 1, bats: [], floor: [[[0, 80], [200, 80]], [[30, 140], [170, 140]]] }],
    'jump-too-far': [gap(90, 140), gap(90, 125, 95), { ...gap(90, 122), mud: [[60, 88]] }],
    'no-quiet-start': [{ bats: [30] }], crowded: [{ bats: [300, 330, 360] }],
  };
  for (const [code, cases] of Object.entries(broken)) for (const c of cases) assert.deepEqual(errors({ ...good(), ...c }), [code], JSON.stringify(c));
  assert.deepEqual(errors({ ...good(), bats: [30] }, createForge({ ...adapter, kit: undefined, rules: { ...adapter.rules, off: ['no-quiet-start'] } })), [], 'a rule can be turned off');
});

test('a rule that is on must have its limit, and a view with a bad number is refused', () => {
  const { quiet, ...rules } = adapter.rules;
  assert.throws(() => createForge({ ...adapter, rules }), /rules\.quiet/);
  assert.throws(() => createForge({ ...adapter, rules: { ...adapter.rules, off: ['nope'] } }), /not a rule/);
  assert.throws(() => createForge({ ...adapter, play: { ...adapter.play, players: { a: {} } } }), /required/);
  assert.throws(() => createForge({ ...adapter, view: (d) => ({ ...adapter.view(d), foes: [{ x: NaN }] }) }).check(good()), /foes\[0\]\.x/);
});

test('the bots catch what the rules cannot; advisory players only warn', () => {
  const hard = bare.check({ ...good(), spans: 4, bats: [200, 300, 400, 500, 600] });
  assert.equal(hard.ok, true);
  assert.deepEqual([...new Set(hard.issues.map((i) => `${i.level} ${i.code}`))], ['warn too-hard']);
  assert.deepEqual(errors({ ...good(), bats: [], gates: [250] }), ['stuck']);
});

test('the jump the rules allow is one the fixture sim can make, and a wider one is not', () => {
  for (const rise of [-20, 0, 10, 18]) {
    const def = (w) => ({ ...good(), ...gap(70, 70 + w, 120 - rise) }), fair = Math.floor(jumpReach(adapter.physics, rise)) - adapter.rules.margin;
    assert.ok(!errors(def(fair)).includes('jump-too-far'), `${rise}`);
    assert.ok(bare.playLevel(def(fair), 'swatter', { seeds: 1 })[0].done, `rise ${rise}, ${fair} px`);
    assert.ok(!bare.playLevel(def(fair + 15), 'swatter', { seeds: 1, limit: 8 })[0].done, `rise ${rise}, ${fair + 15} px`);
  }
});

test('the kit adds what is painted, refuses what does not suit, and a draft cannot bring its own', () => {
  const draft = (o) => ({ id: 'try', name: 'Try', theme: 'crystal', spans: 2, ...o });
  const codes = (d) => { const { def, errors: e } = forge.finish(d); assert.deepEqual(e, []); return forge.check(def).issues.map((i) => i.code); };
  const { def } = forge.finish(draft({ notes: 'n' }), { author: 'a' });
  assert.equal(def.glow, '#88ccff'); assert.deepEqual(def.origin, { author: 'a', notes: 'n' });
  assert.match(forge.finish(draft({ floor: [] })).errors[0], /floor is not a known field/);
  assert.equal(forge.finish(draft({ theme: 'atlantis' })).def, null);
  assert.deepEqual(codes(draft({ torches: [100] })), []);
  assert.deepEqual(codes(draft({ torches: [20] })), ['covers-the-art']);
  assert.deepEqual(codes(draft({ theme: 'chasm' })), ['repeats-too-much']);
  assert.deepEqual(codes(draft({ theme: 'chasm', spans: 1, mud: [[20, 40]] })).filter((c) => c === 'no-mud-here'), ['no-mud-here']);
  def.floor[0][0][1] = 100;
  assert.ok(forge.check(def).issues.some((i) => i.code === 'off-the-art'));
});

test('seeds reproduce, differ, and 100 of them pass every check', () => {
  assert.deepEqual(forge.seed(7).def, forge.seed(7).def);
  const seen = new Set();
  for (let s = 0; s < 100; s++) {
    const mood = s % 2 ? 'still' : 'wild', r = forge.seed(s, { mood });
    assert.ok(r.ok, `seed ${s}: ${JSON.stringify(r.result.issues)}`);
    seen.add(JSON.stringify({ ...r.def, id: 0, name: 0, origin: 0 }));
    if (mood === 'still') assert.equal(r.def.bats.length, 0);
  }
  assert.ok(seen.size > 60, `${seen.size}`);
  assert.throws(() => forge.seed(1, { mood: 'silly' }), RangeError);
});

test('dates are the local calendar date', () => {
  assert.equal(today(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
  assert.equal(today(new Date(2026, 11, 31, 0, 1)), '2026-12-31');
});
test('only a named person approves, and only a level that still passes', () => {
  assert.throws(() => forge.approve(good(), '  '), RangeError);
  const { def } = forge.finish({ id: 'ok', name: 'Ok', theme: 'damp' });
  assert.equal(forge.approve(def, 'A Player').def.origin.approvedBy, 'A Player');
  assert.equal(forge.approve({ ...def, bats: [10] }, 'A Player').ok, false);
});

test('the repair loop feeds the problems back to a fake model and stops', async () => {
  const bad = { id: 'try', name: 'Try', theme: 'damp', spans: 2, bats: [20] }, prompts = [];
  const reply = (...drafts) => async ({ prompt, system, maxUsd }) => { prompts.push({ prompt, system, maxUsd }); return { value: drafts[Math.min(prompts.length, drafts.length) - 1], costUsd: 0.5 }; };
  const r = await forge.draftWithModel('a damp cave', { ask: reply(bad, { ...bad, bats: [200] }), maxUsd: 0.1 });
  assert.equal(r.ok, true); assert.equal(r.costUsd, 1); assert.equal(r.def.origin.prompt, 'a damp cave');
  assert.match(prompts[0].system, /Cavern[\s\S]*Rules a checker enforces:[\s\S]*first 50 px/);
  assert.match(prompts[1].prompt, /1\. error no-quiet-start at x=20/);
  assert.equal(prompts[1].maxUsd, 0.1);
  prompts.length = 0;
  const same = await forge.draftWithModel('a damp cave', { ask: reply(bad), tries: 6 });
  assert.equal(same.ok, false); assert.equal(prompts.length, 2, 'stops on an identical failing draft');
});

test('anything unclear from the builder or checker is a failure', async () => {
  const run = (more) => forgeWithModel({ brief: 'b', system: 's', schema: {}, ask: async () => ({ value: {} }), build: (d) => ({ def: d, errors: [] }), check: () => ({ ok: true, issues: [] }), tries: 1, ...more });
  assert.equal((await run()).ok, true);
  for (const check of [() => { throw new Error('boom'); }, () => undefined, () => ({ ok: true }), () => ({ ok: 'yes', issues: [] }), () => ({ ok: true, issues: [{ level: 'error', code: 'c', msg: 'm' }] })]) assert.equal((await run({ check })).ok, false);
  assert.equal((await run({ build: () => ({ def: {} }) })).ok, false);
  await assert.rejects(run({ tries: 7 }), RangeError);
});

/** Write an executable stand-in for claude; `body` runs after it has read stdin. */
function fakeClaude(t, body) {
  const dir = mkdtempSync(join(tmpdir(), 'lforge-claude-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bin = join(dir, 'claude'), seen = join(dir, 'seen.json');
  writeFileSync(bin, `#!${process.execPath}
const fs = require('node:fs');
const stdin = fs.readFileSync(0, 'utf8');
fs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ args: process.argv.slice(2), env: process.env, cwd: process.cwd(), files: fs.readdirSync('.'), stdin }));
${body}
`, { mode: 0o755 });
  return { bin, seen: () => JSON.parse(readFileSync(seen, 'utf8')) };
}
const say = (reply) => `process.stdout.write(${JSON.stringify(typeof reply === 'string' ? reply : JSON.stringify(reply))});`;
const call = (bin, more) => askClaude({ system: 'sys', prompt: 'the prompt', schema: { type: 'object' }, bin, ...more });
const posix = { skip: process.platform === 'win32' };

test('askClaude runs with no tools, safe mode, a clean environment and an empty cwd', posix, async (t) => {
  const fake = fakeClaude(t, say({ total_cost_usd: 0.25, structured_output: { a: 1 } }));
  const before = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'sk-test-secret';
  t.after(() => { if (before === undefined) delete process.env.ANTHROPIC_API_KEY; else process.env.ANTHROPIC_API_KEY = before; });
  const r = await call(fake.bin), got = fake.seen();
  assert.deepEqual(r.value, { a: 1 }); assert.equal(r.costUsd, 0.25);
  assert.equal(got.args[got.args.indexOf('--tools') + 1], '');
  for (const flag of ['-p', '--safe-mode', '--strict-mcp-config', '--no-session-persistence', '--json-schema', '--max-budget-usd']) assert.ok(got.args.includes(flag), flag);
  assert.equal(got.env.ANTHROPIC_API_KEY, undefined);
  assert.equal(got.stdin, 'the prompt'); assert.deepEqual(got.files, []); assert.equal(existsSync(got.cwd), false);
});

test('askClaude fails clearly on every unclear reply and kills a slow one', posix, async (t) => {
  const cases = [
    ['process.stderr.write("nope"); process.exitCode = 3;', /status 3: nope/],
    [say('not json'), /not JSON/],
    [say({ is_error: true, subtype: 'error_max_budget_usd' }), /error_max_budget_usd/],
    [say({ result: 'sorry' }), /no structured value/],
    ['process.stdout.write("x".repeat(6 * 1024 * 1024));', /more than/],
  ];
  for (const [body, message] of cases) await assert.rejects(call(fakeClaude(t, body).bin), message);
  await assert.rejects(call('/no/such/claude'), /binary not found/);
  await assert.rejects(call(fakeClaude(t, 'setTimeout(() => {}, 60000);').bin, { timeoutMs: 1000 }), /timed out/);
  assert.deepEqual((await call(fakeClaude(t, say({ result: '```json\n{"a":2}\n```' })).bin)).value, { a: 2 });
});

test('the schema sent to Claude Code has nothing it refuses', () => {
  const text = JSON.stringify(plainSchema(forge.draftSchema));
  assert.doesNotMatch(text, /\$schema|prefixItems/);
  assert.match(plainSchema(forge.draftSchema).properties.mud.items.description, /exactly \[number 0 to 800, number 0 to 800\]/);
  assert.deepEqual(checkShape(1.5, { type: 'integer' }), ['level must be a finite integer']);
});

test('capabilities: kit, finish, seed, check and approve through the registry', async (t) => {
  const dir = project(t), reg = buildRegistry(), run = (name, input) => reg.call(`levelforge.${name}`, { project: dir, ...input });
  const kit = await run('kit');
  assert.equal(kit.ok, true, kit.error?.message); assert.ok(kit.data.draftSchema.properties.theme.enum.includes('chasm'));
  writeFileSync(join(dir, 'draft.json'), JSON.stringify({ id: 'mine', name: 'Mine', theme: 'damp', spans: 2, bats: [20] }));
  const bad = await run('finish', { file: 'draft.json' });
  assert.equal(bad.ok, false); assert.equal(bad.data.issues[0].code, 'no-quiet-start'); assert.ok(!existsSync(join(dir, 'levels')), 'a failing level is not saved');
  writeFileSync(join(dir, 'draft.json'), JSON.stringify({ id: 'mine', name: 'Mine', theme: 'damp', spans: 2, bats: [200] }));
  const done = await run('finish', { file: 'draft.json' });
  assert.equal(done.ok, true, done.error?.message); assert.equal(done.data.saved, join('levels', 'drafts', 'mine.json'));
  assert.equal((await run('check', { file: done.data.saved })).ok, true);
  const seeded = await run('seed', { seed: 3, count: 2, options: { mood: 'still' } });
  assert.equal(seeded.ok, true, seeded.error?.message); assert.equal(seeded.data.levels.length, 2);
  assert.equal((await run('seed', { seed: 3, options: { mood: 'silly' } })).error.code, 'BAD_INPUT');
  assert.equal((await run('approve', { file: 'draft.json', by: 'A Player' })).error.code, 'BAD_INPUT', 'only drafts');
  const yes = await run('approve', { file: done.data.saved, by: 'A Player' });
  assert.equal(yes.ok, true, yes.error?.message);
  assert.equal(JSON.parse(readFileSync(join(dir, 'levels/mine.json'))).origin.approvedBy, 'A Player');
  assert.ok(!existsSync(join(dir, 'levels/drafts/mine.json')));
});

test('capabilities: new only plans without yes, and with yes drafts through a fake claude', posix, async (t) => {
  const dir = project(t), reg = buildRegistry(), fake = fakeClaude(t, say({ total_cost_usd: 0.1, structured_output: { id: 'made', name: 'Made', theme: 'damp' } }));
  const before = process.env.FORGE_CLAUDE;
  process.env.FORGE_CLAUDE = fake.bin;
  t.after(() => { if (before === undefined) delete process.env.FORGE_CLAUDE; else process.env.FORGE_CLAUDE = before; });
  const plan = await reg.call('levelforge.new', { project: dir, brief: 'a cave' });
  assert.equal(plan.data.started, false); assert.throws(fake.seen, /ENOENT/, 'nothing was spent');
  const r = await reg.call('levelforge.new', { project: dir, brief: '--json', yes: true });
  assert.equal(r.ok, true, r.error?.message); assert.equal(r.data.costUsd, 0.1); assert.match(fake.seen().stdin, /<level_brief>\n--json\n/);
  const again = await reg.call('levelforge.new', { project: dir, brief: 'a cave', yes: true });
  assert.equal(again.data.saved, join('levels', 'drafts', 'made-2.json'), 'never overwrites');
});

test('capabilities: paths outside the project are refused, symlinks included', async (t) => {
  const dir = project(t), other = project(t), reg = buildRegistry();
  writeFileSync(join(other, 'x.json'), '{}');
  for (const input of [{ file: join(other, 'x.json') }, { file: '../x.json' }, { file: 'x.json', adapter: join(other, 'tools/level-forge.adapter.mjs') }]) {
    assert.equal((await reg.call('levelforge.check', { project: dir, ...input })).error.code, 'BAD_INPUT', JSON.stringify(input));
  }
  if (process.platform === 'win32') return;
  symlinkSync(other, join(dir, 'link'));
  assert.equal((await reg.call('levelforge.check', { project: dir, file: 'link/x.json' })).error.code, 'BAD_INPUT');
  mkdirSync(join(dir, 'levels'));
  symlinkSync(other, join(dir, 'levels/drafts'));
  const r = await reg.call('levelforge.seed', { project: dir, seed: 1 });
  assert.equal(r.error.code, 'BAD_INPUT'); assert.match(r.error.message, /inside the project/);
  assert.equal((await reg.call('levelforge.check', { project: join(dir, 'nope'), file: 'x.json' })).error.code, 'NOT_FOUND');
});

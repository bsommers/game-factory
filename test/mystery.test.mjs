import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildRegistry } from '../factory-core/index.mjs';
import { validateCase, simulateCase, routes } from '../factory-core/mystery/index.mjs';
import { riskOf } from '../factory-core/risk.mjs';
import { validate as schemaValidate } from '../factory-core/schema.mjs';

const reg = buildRegistry(), call = (n, i) => reg.call(n, i);
const EX = 'spec/v4/examples/mystery/';
const load = (f) => JSON.parse(readFileSync(new URL(`../${EX}${f}`, import.meta.url), 'utf8'));
const CASE = () => load('water-is-clean.json');
const DIALOG = () => load('okafor_interview.dialog.json');
const codes = (v) => v.errors.map((e) => e.code);

test('mystery capabilities are registered as read', () => {
  for (const n of ['mystery.validate', 'mystery.simulate']) { assert.ok(reg.has(n), n); assert.equal(riskOf(n), 'read'); }
});

test('schema file parses and accepts the example', () => {
  const schema = JSON.parse(readFileSync(new URL('../spec/v4/schemas/mystery-case.schema.json', import.meta.url), 'utf8'));
  assert.deepEqual(schemaValidate(schema, CASE()), []);
  assert.ok(schemaValidate(schema, { ...CASE(), schema: 'mystery/v2' }).length > 0);
});

test('mystery.validate: the example case passes with its dialog, with routes for every gating fact', async () => {
  const r = await call('mystery.validate', { file: `${EX}water-is-clean.json`, dialogFiles: [`${EX}okafor_interview.dialog.json`] });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.deepEqual(r.data.report.gatingFacts, ['ledgers_at_coles', 'motive', 'not_cholera', 'wharf_known']);
  for (const f of r.data.report.gatingFacts) assert.ok(r.data.report.routes[f].length >= 2, f);
  assert.deepEqual(r.data.report.sources.shabby_gentleman, ['dialog:okafor_interview']);
  assert.ok(r.data.report.reachable.accusations.includes('accuse_slade'));
});

test('independent routes: a superset derivation is not a second route', () => {
  const c = { schema: 'mystery/v1', id: 't', clues: { a: { name: 'a' }, b: { name: 'b' }, c: { name: 'c' } }, facts: { f: { name: 'f' } },
    deductions: [{ id: 'd1', requires: ['clue:a', 'clue:b'], yields: 'fact:f' }, { id: 'd2', requires: ['clue:a', 'clue:b', 'clue:c'], yields: 'fact:f' }], accusations: [] };
  assert.deepEqual(routes(c).derivations.f, [['a', 'b']]);
  c.deductions[1].requires = ['clue:b', 'clue:c'];
  assert.deepEqual(routes(c).derivations.f, [['a', 'b'], ['b', 'c']]);
});

test('seeded defect: single-route gating fact', () => {
  const c = CASE(); c.deductions = c.deductions.filter((d) => d.id !== 'd_wharf_mud');
  const v = validateCase(c, [DIALOG()]);
  assert.equal(v.ok, false);
  assert.ok(v.errors.some((e) => e.code === 'SINGLE_ROUTE' && e.path === 'facts.wharf_known'), JSON.stringify(v.errors));
});

test('seeded defect: a gating fact whose second route is a superset of the first still fails', () => {
  const c = CASE(); const d = c.deductions.find((x) => x.id === 'd_wharf_mud'); d.requires = ['clue:shabby_gentleman', 'clue:wharf_address', 'clue:river_mud'];
  assert.ok(codes(validateCase(c, [DIALOG()])).includes('SINGLE_ROUTE'));
});

test('seeded defect: orphan clue (no spot, no dialog reveal)', () => {
  const c = CASE(); c.clues.ghost = { name: 'A clue from nowhere' };
  const v = validateCase(c, [DIALOG()]);
  assert.ok(v.errors.some((e) => e.code === 'ORPHAN_CLUE' && e.path === 'clues.ghost'));
  // a clue whose dialog was supplied but never reveals it is a mismatch
  const c2 = CASE(); c2.clues.river_mud.source = 'dialog:okafor_interview'; delete c2.spots.pub_bench;
  assert.ok(codes(validateCase(c2, [DIALOG()])).includes('SOURCE_MISMATCH'));
  // without the dialog supplied, the declared source is taken on trust with a warning
  const v3 = validateCase(CASE(), []);
  assert.equal(v3.ok, true, JSON.stringify(v3.errors));
  assert.ok(v3.warnings.some((w) => w.code === 'UNVERIFIED_SOURCE' && w.path === 'clues.shabby_gentleman.source'));
});

test('seeded defect: deduction cycle', () => {
  const c = CASE();
  c.facts.loop_a = { name: 'a' }; c.facts.loop_b = { name: 'b' };
  c.deductions.push({ id: 'la', requires: ['fact:loop_b', 'clue:metal_cup'], yields: 'fact:loop_a' }, { id: 'lb', requires: ['fact:loop_a', 'clue:river_mud'], yields: 'fact:loop_b' });
  const v = validateCase(c, [DIALOG()]);
  const cyc = v.errors.find((e) => e.code === 'CYCLE');
  assert.ok(cyc, JSON.stringify(v.errors)); assert.match(cyc.message, /fact:loop_a -> fact:loop_b -> fact:loop_a|fact:loop_b -> fact:loop_a -> fact:loop_b/);
});

test('seeded defect: unreachable accusation', () => {
  const c = CASE(); c.facts.alibi_broken = { name: 'never derivable' };
  c.accusations.push({ id: 'accuse_hale', suspect: 'hale', requires: ['fact:alibi_broken', 'fact:not_cholera'], correct: false });
  const v = validateCase(c, [DIALOG()]);
  assert.ok(v.errors.some((e) => e.code === 'UNREACHABLE_ACCUSATION' && e.path === 'accusations.accuse_hale'));
  assert.ok(v.errors.some((e) => e.code === 'NO_ROUTE' && e.path === 'facts.alibi_broken'));
  // gated behind a location that never opens
  const c2 = CASE(); c2.gates.locations.coles_warehouse = ['fact:alibi_broken']; c2.facts.alibi_broken = { name: 'x' };
  const v2 = validateCase(c2, [DIALOG()]);
  assert.ok(v2.errors.some((e) => e.code === 'UNREACHABLE_ACCUSATION' && e.path === 'accusations.accuse_slade'));
  assert.ok(v2.warnings.some((w) => w.code === 'UNREACHABLE_LOCATION' && w.path === 'locations.coles_warehouse'));
});

test('mystery.validate: bad refs, schema errors and input errors are coded', async () => {
  const c = CASE(); c.deductions[0].requires.push('clue:nope');
  const r = await call('mystery.validate', { case: c }); assert.equal(r.ok, false); assert.equal(r.error.code, 'TASK_FAILED'); assert.ok(r.data.errors.some((e) => e.code === 'BAD_REF'));
  const s = await call('mystery.validate', { case: { schema: 'mystery/v1', id: 'x' } }); assert.equal(s.error.code, 'BAD_INPUT');
  assert.equal((await call('mystery.validate', {})).error.code, 'BAD_INPUT');
  assert.equal((await call('mystery.validate', { file: 'nope.json' })).error.code, 'NOT_FOUND');
  assert.equal((await call('mystery.validate', { case: CASE(), file: 'x' })).error.code, 'BAD_INPUT');
  const d = DIALOG(); d.nodes.n2.reveals = ['clue:unknown_thing'];
  assert.ok(codes(validateCase(CASE(), [d])).includes('UNKNOWN_CLUE'));
});

test('mystery.simulate: the example solves on every seed, deterministic, and reports the coin dead end', async () => {
  const a = await call('mystery.simulate', { file: `${EX}water-is-clean.json`, dialogFiles: [`${EX}okafor_interview.dialog.json`], seeds: 30 });
  assert.equal(a.ok, true, JSON.stringify(a.error));
  assert.equal(a.data.solved, 30); assert.deepEqual(a.data.softLocks, []);
  assert.ok(a.data.minSteps > 0 && a.data.maxSteps >= a.data.minSteps);
  // paying Mrs Okafor spends the only coin, so Finn's clue is lost; the second route keeps the case solvable
  assert.ok(a.data.deadEnds.some((d) => d.action === 'talk:okafor' && d.lost.includes('clue:ledgers_burned')));
  const b = await call('mystery.simulate', { file: `${EX}water-is-clean.json`, dialogFiles: [`${EX}okafor_interview.dialog.json`], seeds: 30 });
  assert.equal(a.data.hash, b.data.hash);
  const c = await call('mystery.simulate', { file: `${EX}water-is-clean.json`, dialogFiles: [`${EX}okafor_interview.dialog.json`], seeds: [31, 32] });
  assert.equal(c.data.seeds, 2);
});

test('mystery.simulate: removing the second route turns the coin dead end into a soft-lock', () => {
  const c = CASE(); c.deductions = c.deductions.filter((d) => d.id !== 'd_ledgers_scrap');
  const res = simulateCase(c, [DIALOG()], { seeds: Array.from({ length: 30 }, (_, i) => i + 1) });
  assert.ok(res.report.softLocks.length > 0);
  assert.ok(res.report.softLocks.every((s) => s.reason === 'solution_unreachable' && s.action === 'talk:okafor'));
  assert.equal(validateCase(c, [DIALOG()]).errors.find((e) => e.code === 'SINGLE_ROUTE').path, 'facts.ledgers_at_coles');
});

test('mystery.simulate: an unsolvable case fails with TASK_FAILED', async () => {
  const c = CASE(); c.gates.locations.coles_warehouse = ['fact:has_coin', 'flag:never']; c.deductions = c.deductions.filter((d) => d.id !== 'd_motive_payroll' && d.id !== 'd_motive_report');
  const r = await call('mystery.simulate', { case: c, seeds: 3 });
  assert.equal(r.ok, false); assert.equal(r.error.code, 'TASK_FAILED'); assert.equal(r.data.solved, 0);
});

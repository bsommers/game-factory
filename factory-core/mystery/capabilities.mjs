// mystery.validate / mystery.simulate over a mystery/v1 case (inline `case` or project-relative `file`)
// plus optional dialog/v1 dialogs (inline `dialogs` or `dialogFiles`). Docs: docs/MYSTERY.md.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ok, fail } from '../registry.mjs';
import { validateCase, simulateCase } from './case.mjs';

const out = { type: 'object', required: ['ok', 'data', 'error', 'next'], properties: { ok: { type: 'boolean' }, data: {}, error: { type: ['object', 'null'] }, next: { type: 'array', items: { type: 'string' } } } };
const obj = (properties, required = []) => ({ type: 'object', additionalProperties: false, required, properties });
const src = {
  case: { type: 'object', description: 'mystery/v1 case (spec/v4/schemas/mystery-case.schema.json)' },
  file: { type: 'string', description: 'path to a case .json (relative to project)' },
  dialogs: { type: 'array', items: { type: 'object' }, description: 'dialog/v1 documents whose reveals count as clue sources' },
  dialogFiles: { type: 'array', items: { type: 'string' }, description: 'paths to dialog .json files (relative to project)' },
  project: { type: 'string' },
};
const err = (code, message) => Object.assign(new Error(message), { code });
function readJson(project, f) {
  const abs = resolve(project || '.', f);
  if (!existsSync(abs)) throw err('NOT_FOUND', `file not found: ${f}`);
  try { return JSON.parse(readFileSync(abs, 'utf8')); } catch (e) { throw err('BAD_INPUT', `${f}: invalid JSON (${e.message})`); }
}
function load(i) {
  if (i.case && i.file) throw err('BAD_INPUT', 'pass case or file, not both');
  const c = i.case || (i.file ? readJson(i.project, i.file) : null);
  if (!c) throw err('BAD_INPUT', 'pass case (inline JSON) or file');
  const dialogs = [...(i.dialogs || []), ...(i.dialogFiles || []).map((f) => readJson(i.project, f))];
  return { c, dialogs };
}
const wrap = (fn) => async (i) => { try { const { c, dialogs } = load(i); return await fn(i, c, dialogs); } catch (e) { return fail(['NOT_FOUND', 'BAD_INPUT'].includes(e.code) ? e.code : 'FAILED', e.message); } };
const seedList = (s) => (s === undefined ? [1, 2, 3, 4, 5, 6, 7, 8] : Array.isArray(s) ? s : Array.from({ length: s }, (_, k) => k + 1));

export function registerMystery(r) {
  r.register({ name: 'mystery.validate', summary: 'Validate a mystery/v1 case graph: schema, references, no deduction cycles, every clue has a source (a clue spot or a reveals in the supplied dialogs), every gating fact (gates a location, NPC or accusation) has at least 2 independent routes (minimal clue sets, neither a subset of the other), and every accusation is reachable. Returns errors and warnings with paths, the routes per gating fact and the reachable sets.',
    inputSchema: obj(src), outputSchema: out,
    handler: wrap(async (i, c, dialogs) => {
      const v = validateCase(c, dialogs);
      if (v.ok) return ok(v, ['mystery.simulate {case, dialogs, seeds} to measure steps to solve and find soft-locks']);
      return { ok: false, data: v, error: { code: v.errors.some((e) => e.code === 'SCHEMA') ? 'BAD_INPUT' : 'TASK_FAILED', message: `${v.errors.length} problem(s): ${v.errors.slice(0, 3).map((e) => `${e.code} ${e.path}`).join('; ')}`, details: v.errors }, next: ['fix the listed problems (see docs/MYSTERY.md for each code), then re-run mystery.validate'] };
    }) });

  r.register({ name: 'mystery.simulate', summary: 'Seeded abstract investigator bot: explores locations, examines clue spots, talks (walking dialog choices and presses), attempts deductions (wrong links cost composure) and accuses. Reports solved runs, min/max/mean steps to solve, dead ends (an action that made clues or facts permanently unobtainable), soft-locks (the solution became unreachable or no action left) and timeouts. Deterministic per seed.',
    inputSchema: obj({ ...src,
      seeds: { anyOf: [{ type: 'integer', minimum: 1, maximum: 1000 }, { type: 'array', minItems: 1, maxItems: 1000, items: { type: 'integer' } }], description: 'seed list, or N for seeds 1..N (default 8)' },
      maxSteps: { type: 'integer', minimum: 10, maximum: 10000 }, focus: { type: 'number', minimum: 0, maximum: 1, description: 'chance the bot prefers a new action (default 0.85)' },
      talkRepeats: { type: 'integer', minimum: 1, maximum: 10 }, full: { type: 'boolean', description: 'include each run\'s action trail' } }), outputSchema: out,
    handler: wrap(async (i, c, dialogs) => {
      const res = simulateCase(c, dialogs, { seeds: seedList(i.seeds), maxSteps: i.maxSteps ?? 400, focus: i.focus ?? 0.85, talkRepeats: i.talkRepeats ?? 2, full: !!i.full });
      if (!res.ok) return fail('BAD_INPUT', 'case is structurally invalid; run mystery.validate', res.errors);
      const rep = res.report, bad = rep.softLocks.length > 0 || rep.solved === 0;
      if (!bad) return ok(rep, rep.deadEnds.length ? ['dead ends are survivable here; check they are intended (a spent item, a closed branch)'] : ['mystery.validate keeps the two-route rule enforced']);
      return { ok: false, data: rep, error: { code: 'TASK_FAILED', message: rep.solved === 0 ? 'no seed solved the case' : `${rep.softLocks.length} soft-lock(s): ${rep.softLocks.slice(0, 3).map((s) => `seed ${s.seed} after ${s.action}`).join('; ')}` }, next: ['add a second route around the action that soft-locks (another witness or clue spot), then re-run'] };
    }) });
}

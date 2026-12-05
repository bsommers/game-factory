// fighter capabilities (2.5D versus fighter genre): fighter.validate (schema + validateFighterDef) and fighter.simulate
// (scripted duel, or CPU-vs-CPU round robin over N seeds -> win matrix, plus a frame-data table per fighter).
// Libraries: templates/web-project/src/lib/fighter2d.js + fighter-cpu.js. Schema: spec/v4/schemas/fighter2d.schema.json.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ok, fail } from '../registry.mjs';
import { validate as schemaValidate } from '../schema.mjs';
import * as F from '../../templates/web-project/src/lib/fighter2d.js';
import { createCpu, winMatrix } from '../../templates/web-project/src/lib/fighter-cpu.js';

const SCHEMA_PATH = fileURLToPath(new URL('../../spec/v4/schemas/fighter2d.schema.json', import.meta.url));
const out = { type: 'object', required: ['ok', 'data', 'error', 'next'], properties: { ok: { type: 'boolean' }, data: {}, error: { type: ['object', 'null'] }, next: { type: 'array', items: { type: 'string' } } } };
const obj = (properties, required = []) => ({ type: 'object', additionalProperties: false, required, properties });
const inside = (root, p) => { const r = relative(root, p); return r === '' || (!r.startsWith('..') && !isAbsolute(r)); };
const pj = (i) => resolve(i.project || '.');
const fighterItem = { anyOf: [{ type: 'string' }, { type: 'object' }] };

let schemaCache;
// The bundled validator has no $ref; inline local "#/$defs/..." references once.
function schema() {
  if (schemaCache) return schemaCache;
  const root = JSON.parse(readFileSync(SCHEMA_PATH, 'utf8'));
  const inl = (n) => {
    if (Array.isArray(n)) return n.map(inl);
    if (n && typeof n === 'object') {
      if (typeof n.$ref === 'string') return inl(root.$defs[n.$ref.replace('#/$defs/', '')]);
      const o = {}; for (const [k, v] of Object.entries(n)) if (k !== '$defs') o[k] = inl(v); return o;
    }
    return n;
  };
  return (schemaCache = inl(root));
}
const bad = (message, code = 'BAD_INPUT') => Object.assign(new Error(message), { code });
function readJSON(project, p, base) {
  const abs = resolve(base || project, p);
  if (!inside(project, abs)) throw bad(`${p}: path must be inside the project dir (${project})`);
  if (!existsSync(abs) || !statSync(abs).isFile()) throw bad(`file not found: ${abs}`, 'NOT_FOUND');
  try { return { abs, json: JSON.parse(readFileSync(abs, 'utf8')) }; } catch (e) { throw bad(`${p}: invalid JSON (${e.message})`); }
}
// A file may hold one fighter, an array of fighters, or a roster object {fighters:[...]} / {id: def}.
function expand(json, src) {
  if (Array.isArray(json)) return json.map((d, i) => ({ src: `${src}[${i}]`, def: d }));
  if (json && Array.isArray(json.fighters) && json.fighters.every((x) => x && typeof x === 'object')) return json.fighters.map((d, i) => ({ src: `${src}.fighters[${i}]`, def: d }));
  if (json && typeof json === 'object' && !('normals' in json) && Object.values(json).length && Object.values(json).every((d) => d && typeof d === 'object' && 'normals' in d)) return Object.entries(json).map(([k, d]) => ({ src: `${src}.${k}`, def: d }));
  return [{ src, def: json }];
}
const loadFighters = (project, list, base) => list.flatMap((f, i) => (typeof f === 'string' ? expand(readJSON(project, f, base).json, f) : [{ src: `fighters[${i}]`, def: f }]));
function check(def, poses) {
  const errors = schemaValidate(schema(), def);
  const sem = errors.length ? { errors: [], warnings: [] } : F.validateFighterDef(def, poses ? { poses } : undefined);
  const specials = Array.isArray(def?.specials) ? def.specials.length : 0;
  return { id: def?.id ?? null, errors: [...errors, ...sem.errors], warnings: sem.warnings, moves: errors.length ? null : F.allMoves(def).length, specials, super: !!def?.super };
}
function checkAll(list, poses) {
  const results = list.map(({ src, def }) => ({ src, ...check(def, poses) }));
  const ids = new Map();
  for (const r of results) if (r.id) { if (ids.has(r.id)) r.errors.push(`duplicate fighter id "${r.id}" (also ${ids.get(r.id)})`); else ids.set(r.id, r.src); }
  return { results, errors: results.flatMap((x) => x.errors.map((e) => `${x.src}: ${e}`)), warnings: results.flatMap((x) => x.warnings.map((w) => `${x.src}: ${w}`)) };
}
const wrap = (fn) => async (i) => {
  try { return await fn(i); } catch (e) { return fail(e.code === 'NOT_FOUND' || e.code === 'BAD_INPUT' ? e.code : 'FAILED', e.message); }
};
const NEUTRAL = Object.freeze({ x: 0, y: 0, lp: false, mp: false, hp: false, lk: false, mk: false, hk: false });
const hashOf = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16);

// Scripted duel: script = { A|B|<fighterId>: [{ at, to?, input:{x,y,lp..hk} }] } with 1-based fight frames; a side without a script
// is idle, or a CPU when cpu[i] is a level. Returns the outcome, the event log (capped) and a hash over every event.
function scriptedDuel(defs, { script, seed, cpu, frames, rounds, roundTime, events: cap }) {
  const sideOf = (k) => (k === 'A' || k === '0' ? 0 : k === 'B' || k === '1' ? 1 : defs.findIndex((d) => d.id === k));
  const plans = [[], []];
  for (const [k, list] of Object.entries(script || {})) {
    const s = sideOf(k); if (s < 0) throw bad(`script key "${k}": not A, B or a fighter id`);
    if (!Array.isArray(list)) throw bad(`script.${k} must be an array of {at, to?, input}`);
    for (const e of list) { if (!Number.isInteger(e?.at) || e.at < 1) throw bad(`script.${k}: each entry needs an integer at >= 1`); plans[s].push({ from: e.at, to: Number.isInteger(e.to) ? e.to : e.at, input: { ...NEUTRAL, ...(e.input || {}) } }); }
  }
  const log = [];
  let m = null;
  m = F.createMatch({ seed, fighters: defs, rounds, roundTime, introFrames: 1, bus: { emit: (type, p) => log.push({ tick: m ? m.ticks : 0, type, ...p }) } });
  const roster = Object.fromEntries(defs.map((d) => [d.id, d]));
  const cpus = [0, 1].map((i) => (cpu?.[i] != null ? createCpu({ level: cpu[i], seed: (seed * 31 + i * 7919 + 1) >>> 0, roster }) : null));
  m.update(F.DT, [null, null]); // intro -> fight
  for (let fr = 1; fr <= frames && !m.outcome; fr++) {
    const snap = m.snapshot();
    const ins = [0, 1].map((i) => { const p = plans[i].find((e) => fr >= e.from && fr <= e.to); return p ? p.input : cpus[i] ? cpus[i].next(snap, i) : NEUTRAL; });
    m.update(F.DT, ins);
  }
  const s = m.snapshot(), counts = {};
  for (const e of log) counts[e.type] = (counts[e.type] || 0) + 1;
  const dealt = [0, 0]; for (const e of log) if (e.type === 'hit') dealt[e.attacker] += e.damage;
  return { mode: 'script', frames: m.ticks, outcome: m.outcome, phase: s.phase, wins: s.wins, hp: s.fighters.map((f) => f.hp), damage: dealt, counts,
    hash: hashOf(log), eventCount: log.length, events: log.slice(0, cap), eventsTruncated: log.length > cap };
}

export function registerFighter(r) {
  r.register({ name: 'fighter.validate', summary: 'Validate 2.5D versus-fighter definitions for the fighter2d engine: JSON-schema shape (spec/v4/schemas/fighter2d.schema.json) plus validateFighterDef semantics (pose vocabulary, motion commands, hitbox rules, hits <= active, duplicate move/fighter ids). Files may hold one fighter, an array, or a roster object.',
    inputSchema: obj({
      input: { type: 'string', description: 'path to a fighter (or roster) JSON file, relative to project' },
      fighters: { type: 'array', items: fighterItem, minItems: 1, description: 'fighter objects or JSON paths' },
      poses: { type: 'array', items: { type: 'string' }, description: 'allowed move pose names (default: the fighter2d POSES vocabulary)' },
      project: { type: 'string' },
    }),
    outputSchema: out,
    handler: wrap(async (i) => {
      const project = pj(i), list = [...(i.input ? [i.input] : []), ...(i.fighters || [])];
      if (!list.length) return fail('BAD_INPUT', 'pass input (a fighter JSON path) or fighters:[...]');
      const { results, errors, warnings } = checkAll(loadFighters(project, list), i.poses);
      if (errors.length) return fail('BAD_INPUT', `${errors.length} problem(s) in fighter definitions`, errors, ['fix the listed paths, then re-run fighter.validate']);
      return ok({ valid: true, fighters: results, warnings }, ['fighter.simulate {fighters:[...], seeds:8} for a CPU-vs-CPU win matrix and frame data']);
    }) });

  r.register({ name: 'fighter.simulate', summary: 'Run the deterministic fighter2d engine headless: a scripted duel between two fighters (script of held inputs per frame, optional CPU on the other side), or a CPU-vs-CPU round robin over N seeds (sides alternate) returning a win matrix, overall win rates and outliers beyond a bar; always returns a frame-data table per fighter.',
    inputSchema: obj({
      input: { type: 'string', description: 'sim JSON ({fighters:[paths], seeds, cpuLevel, maxSeconds, script, ...}); fighter paths resolve next to it' },
      fighters: { type: 'array', items: fighterItem, minItems: 1, description: 'fighter objects or JSON paths (override input.fighters); 2+ for a matrix, exactly 2 for a script' },
      script: { type: 'object', description: '{ A|B|<fighterId>: [{at, to?, input:{x,y,lp,mp,hp,lk,mk,hk}}] }, 1-based fight frames; turns on scripted-duel mode' },
      cpu: { type: 'array', items: { type: ['integer', 'null'], minimum: 1, maximum: 8 }, minItems: 2, maxItems: 2, description: 'script mode: CPU level per side for unscripted frames (null = idle)' },
      frames: { type: 'integer', minimum: 1, maximum: 36000, description: 'script mode: max fight frames (default 600)' },
      seeds: { anyOf: [{ type: 'integer', minimum: 1, maximum: 64 }, { type: 'array', items: { type: 'integer', minimum: 0 }, minItems: 1, maxItems: 64 }], description: 'matrix mode: seed count (1..N) or explicit seeds (default 4); script mode uses the first' },
      cpuLevel: { type: 'integer', minimum: 1, maximum: 8, description: 'matrix mode: both CPUs at this level (default 6)' },
      maxSeconds: { type: 'number', minimum: 1, maximum: 1200, description: 'matrix mode: per-match cap (default 300; unfinished = draw)' },
      bar: { type: 'number', minimum: 0.5, maximum: 1, description: 'flag pairings beyond bar/(1-bar) (default 0.75)' },
      rounds: { type: 'integer', minimum: 1, maximum: 5 }, roundTime: { type: 'integer', minimum: 0, maximum: 999 },
      events: { type: 'integer', minimum: 0, maximum: 5000, description: 'script mode: max events returned (default 200; hash covers all)' },
      project: { type: 'string' },
    }),
    outputSchema: out,
    handler: wrap(async (i) => {
      const project = pj(i); let cfg = {}, base = project;
      if (i.input) { const f = readJSON(project, i.input); cfg = f.json; base = dirname(f.abs); }
      const list = i.fighters || cfg.fighters;
      if (!Array.isArray(list) || !list.length) return fail('BAD_INPUT', 'need fighters (fighters:[...] or an input sim file with fighters)');
      const loaded = loadFighters(project, list, i.fighters ? undefined : base);
      const { errors, warnings } = checkAll(loaded);
      if (errors.length) return fail('BAD_INPUT', 'fighter definitions are invalid; run fighter.validate', errors);
      const defs = loaded.map((x) => x.def);
      const seedsIn = i.seeds ?? cfg.seeds ?? 4, seeds = Array.isArray(seedsIn) ? seedsIn : Array.from({ length: seedsIn }, (_, k) => k + 1);
      const rounds = i.rounds ?? cfg.rounds ?? 2, roundTime = i.roundTime ?? cfg.roundTime ?? 99;
      const frameData = Object.fromEntries(defs.map((d) => [d.id, F.frameDataTable(d)]));
      const frameDataMarkdown = Object.fromEntries(defs.map((d) => [d.id, F.frameDataMarkdown(d)]));
      const script = i.script ?? cfg.script;
      if (script) {
        if (defs.length !== 2) return fail('BAD_INPUT', 'a scripted duel needs exactly two fighters');
        const run = scriptedDuel(defs, { script, seed: seeds[0], cpu: i.cpu ?? cfg.cpu, frames: i.frames ?? cfg.frames ?? 600, rounds, roundTime, events: i.events ?? 200 });
        return ok({ ...run, ids: defs.map((d) => d.id), frameData, frameDataMarkdown, warnings }, ['same inputs always give the same hash; use it as a regression gate', 'fighter.simulate without script for a CPU win matrix']);
      }
      if (defs.length < 2) return fail('BAD_INPUT', 'a win matrix needs at least two fighters');
      const level = i.cpuLevel ?? cfg.cpuLevel ?? 6, maxSeconds = i.maxSeconds ?? cfg.maxSeconds ?? 300, bar = i.bar ?? cfg.bar ?? 0.75;
      const m = winMatrix(defs, { seeds, level, maxSeconds, bar, rounds, roundTime });
      return ok({ mode: 'matrix', ...m, seeds, cpuLevel: level, hash: hashOf(m.matrix), frameData, frameDataMarkdown, warnings },
        [m.outliers.length ? `rebalance: ${m.outliers.join(', ')} (tune damage/startup, re-run)` : `no pairing beyond ${Math.round(bar * 100)}/${Math.round((1 - bar) * 100)}`, 'node tools/fighter-balance.mjs --roster <module> in a game for the same matrix']);
    }) });
}

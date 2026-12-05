#!/usr/bin/env node
// CPU-vs-CPU balance matrix for a versus-fighter roster (fighter2d engine + fighter-cpu). Every fighter pair, both sides (sides
// alternate on even seeds), N seeds, both CPUs at the same level. Generic: the roster comes from a module you name.
//   node tools/fighter-balance.mjs --roster src/data/roster.js [--level 6] [--seeds 8] [--ids a,b,...] [--max-t 300] [--bar 0.75]
//        [--json] [--strict]
// The roster module exports ROSTER ({id: def} or [def]) or a default export of the same; ROSTER_IDS (optional) fixes the order.
// A JSON file (one def, an array, or {id: def}) works too. Prints row-vs-column win % and each fighter's overall win %; flags
// pairings beyond bar/(1-bar) (exit 1 with --strict). Factory side: fighter.simulate (same matrix from JSON defs).
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const args = { roster: null, level: 6, seeds: 8, ids: null, maxT: 300, bar: 0.75, json: false, strict: false };
const argv = process.argv.slice(2);
for (let i = 0; i < argv.length; i++) {
  const a = argv[i], v = argv[i + 1];
  if (a === '--roster') { args.roster = v; i++; } else if (a === '--level') { args.level = Number(v); i++; } else if (a === '--seeds') { args.seeds = Number(v); i++; }
  else if (a === '--ids') { args.ids = v.split(','); i++; } else if (a === '--max-t') { args.maxT = Number(v); i++; } else if (a === '--bar') { args.bar = Number(v); i++; }
  else if (a === '--json') args.json = true; else if (a === '--strict') args.strict = true;
  else if (a === '--help' || a === '-h') { console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 9).map((l) => l.replace(/^\/\/ ?/, '')).join('\n')); process.exit(0); }
  else { console.error('fighter-balance: unknown arg ' + a); process.exit(2); }
}
if (!args.roster) { console.error('fighter-balance: --roster <module.js|defs.json> is required'); process.exit(2); }
if (![args.level, args.seeds, args.maxT, args.bar].every(Number.isFinite) || args.seeds < 1) { console.error('fighter-balance: --level/--seeds/--max-t/--bar need numbers'); process.exit(2); }

/** Engine libs: the game's src/lib (tools/ -> ../src/lib), else the factory template (tools/web -> ../../templates/...). */
export async function loadFighterLibs(cwd = process.cwd()) {
  const dirs = [join(cwd, 'src/lib'), join(HERE, '../src/lib'), join(HERE, '../../templates/web-project/src/lib')];
  const dir = dirs.find((d) => existsSync(join(d, 'fighter2d.js')) && existsSync(join(d, 'fighter-cpu.js')));
  if (!dir) throw new Error('fighter2d.js + fighter-cpu.js not found in src/lib (add them: factory kits.add {libs:["fighter-cpu"]})');
  const [engine, cpu] = await Promise.all(['fighter2d.js', 'fighter-cpu.js'].map((f) => import(pathToFileURL(join(dir, f)).href)));
  return { engine, cpu, dir };
}
/** Roster defs (array, in ROSTER_IDS order when given) from a JS module or a JSON file. */
export async function loadRoster(path) {
  const abs = resolve(path);
  if (!existsSync(abs)) throw new Error(`roster not found: ${abs}`);
  const toList = (r, ids) => (Array.isArray(r) ? r : ids ? ids.map((id) => r[id]) : Object.values(r));
  if (abs.endsWith('.json')) { const j = JSON.parse(readFileSync(abs, 'utf8')); return 'normals' in j ? [j] : toList(j.fighters ?? j); }
  const m = await import(pathToFileURL(abs).href), r = m.ROSTER ?? m.default;
  if (!r) throw new Error(`${path}: export ROSTER (or default) as {id: def} or [def]`);
  return toList(r, m.ROSTER_IDS);
}

const { engine, cpu } = await loadFighterLibs();
let defs = await loadRoster(args.roster);
if (args.ids) { const by = Object.fromEntries(defs.map((d) => [d.id, d])); const miss = args.ids.filter((id) => !by[id]); if (miss.length) { console.error('fighter-balance: unknown ids ' + miss.join(',')); process.exit(2); } defs = args.ids.map((id) => by[id]); }
if (defs.length < 2) { console.error('fighter-balance: need at least two fighters'); process.exit(2); }
const bad = defs.flatMap((d) => engine.validateFighterDef(d).errors.map((e) => `${d.id}: ${e}`));
if (bad.length) { console.error('fighter-balance: invalid fighter defs\n  ' + bad.slice(0, 20).join('\n  ')); process.exit(2); }
const seeds = Array.from({ length: args.seeds }, (_, k) => k + 1);
const r = cpu.winMatrix(defs, { seeds, level: args.level, maxSeconds: args.maxT, bar: args.bar });
if (args.json) console.log(JSON.stringify({ level: args.level, seeds, ...r }, null, 2));
else {
  const short = (id) => id.slice(0, 7).padEnd(8);
  console.log(`fighter-balance: CPU level ${args.level} vs ${args.level}, ${args.seeds} seeds per pair (sides alternate); row win %`);
  console.log(''.padEnd(9) + r.ids.map(short).join('') + 'overall');
  r.ids.forEach((a, i) => console.log(short(a) + ' ' + r.matrix[i].map((p) => (p === null ? '   -    ' : `${String(Math.round(p * 100)).padStart(4)}%   `)).join('') + `${Math.round(r.overall[a] * 100)}%`));
  const b = `${Math.round(args.bar * 100)}/${Math.round((1 - args.bar) * 100)}`;
  console.log(r.outliers.length ? `beyond ${b}: ${r.outliers.length}\n  ${r.outliers.join('\n  ')}` : `no pairing beyond ${b}`);
}
process.exitCode = args.strict && r.outliers.length ? 1 : 0;

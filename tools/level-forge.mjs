#!/usr/bin/env node
// The level forge for any 2D side-view game. Docs: docs/LEVEL-FORGE.md
const USAGE = `node tools/level-forge.mjs <command> [--project dir] [--adapter tools/level-forge.adapter.mjs] [--json]
  check   --file <level.json>                  is it playable and fair?
  kit                                          the parts, the rules and the draft format
  finish  --file <draft.json>                  complete and check a hand or skill written draft
  seed    --seed <n> [--count k] [--option k=v]   no model: the same seed always gives the same level
  new     --brief "<what you want>" [--tries 3] [--model sonnet] [--max-usd 0.5]   spends your Claude usage
  approve --file <draft.json> --by <person>    a person has played it: re-check and move it to the approved levels
Exit 0 done, 1 the level does not pass, 2 usage, 3 not found, 4 already exists.`;
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createForge, today } from '../factory-core/level-forge/index.mjs';
import { DEFAULT_ADAPTER, within } from '../factory-core/level-forge/paths.mjs';

const FLAGS = { check: ['file'], kit: [], finish: ['file'], seed: ['seed', 'count', 'option'], new: ['brief', 'tries', 'model', 'max-usd'], approve: ['file', 'by'] };
const EXIT = { BAD_INPUT: 2, NOT_FOUND: 3, EXISTS: 4 };
const argv = process.argv.slice(2), json = argv.includes('--json');
class Stop extends Error { constructor(code, message, data) { super(message); this.code = code; this.data = data; } }

const describe = (r) => [`${r.ok ? 'PASSES' : 'FAILS '} ${r.name ?? '(no level)'}${r.seed === undefined ? '' : ` (seed ${r.seed})`}`,
  ...(Object.keys(r.play ?? {}).length ? [`  hearts lost at worst: ${Object.entries(r.play).map(([w, p]) => `${w} -${p.heartsLost}`).join(', ')}`] : []),
  ...(r.issues ?? []).map((i) => `  ${i.level}  ${i.code}: ${i.msg}`), ...(r.notes ? [`  notes: ${r.notes}`] : []), ...(r.saved ? [`  saved ${r.saved}`] : []), ...(r.approved ? [`  approved ${r.approved}`] : [])].join('\n');

/** Print the envelope last, so the game's own logging cannot hide it. */
function end(ok, data, error = null, next = []) {
  if (json) console.log(`\n${JSON.stringify({ ok, data, error, next })}`);
  else {
    for (const r of data?.levels ?? (data?.issues ? [data] : [])) console.log(describe(r));
    if (data?.handbook) console.log(`${data.handbook}\n\nDraft format (JSON Schema):\n${JSON.stringify(data.draftSchema)}`);
    if (data?.attempts) console.log(`  ${data.attempts} attempt(s)${data.costUsd ? `, about $${data.costUsd.toFixed(3)} at API prices` : ''}`);
    if (error) console.error(`${error.code}: ${error.message}${error.code === 'BAD_INPUT' ? `\n\n${USAGE}` : ''}`);
  }
  process.exitCode = ok ? 0 : EXIT[error?.code] ?? 1;
}

async function main() {
  const [cmd, ...rest] = argv.filter((a, i) => !(a === '--json' && argv[i - 1] !== '--brief' && argv[i - 1] !== '--by')), opt = {}, options = {};
  if (!Object.hasOwn(FLAGS, cmd)) throw new Stop('BAD_INPUT', 'no such command');
  for (let i = 0; i < rest.length; i += 2) {
    const k = rest[i].slice(2), v = rest[i + 1];
    if (!rest[i].startsWith('--') || ![...FLAGS[cmd], 'project', 'adapter'].includes(k) || v === undefined) throw new Stop('BAD_INPUT', `${rest[i]} is not an option of "${cmd}", or has no value`);
    if (k === 'option') { const [name, ...value] = v.split('='); options[name] = value.join('='); } else opt[k] = v;
  }
  const whole = (v, name, lo, hi) => { const n = Number(v); if (!/^\d+$/.test(v ?? '') || n < lo || n > hi) throw new Stop('BAD_INPUT', `${name} must be a whole number from ${lo} to ${hi}`); return n; };
  for (const k of FLAGS[cmd].filter((f) => ['file', 'by', 'brief', 'seed'].includes(f))) if (!opt[k]?.trim()) throw new Stop('BAD_INPUT', `${cmd} needs --${k}`);

  const root = resolve(opt.project ?? '.');
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new Stop('NOT_FOUND', `project not found: ${root}`);
  const inside = (p, what) => within(root, p) ?? (() => { throw new Stop('BAD_INPUT', `${what} must be inside the project dir`); })();
  const rel = (f) => relative(within(root, '.'), f);
  const file = opt.file === undefined ? null : inside(opt.file, 'file');
  const module = inside(opt.adapter ?? DEFAULT_ADAPTER, 'adapter');
  if (!existsSync(module)) throw new Stop('NOT_FOUND', `${rel(module)} not found; a game needs a level forge adapter (skill: level-forge)`);
  const loaded = await import(pathToFileURL(module)), adapter = loaded.default ?? loaded.adapter;
  const forge = createForge(adapter);
  const drafts = inside(adapter.drafts ?? 'levels/drafts', 'adapter.drafts'), approved = inside(adapter.approved ?? 'levels', 'adapter.approved');
  const read = () => {
    if (!existsSync(file)) throw new Stop('NOT_FOUND', `not found: ${rel(file)}`);
    try { return JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new Stop('BAD_INPUT', `cannot read ${rel(file)}: ${e.message}`); }
  };

  /** A level's id names its file, and a model may have written it, so only a plain name is taken. */
  const save = (def, { replace = false } = {}) => {
    const id = def.id;
    if (typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/.test(id)) throw new Stop('TASK_FAILED', `the level id ${JSON.stringify(id)} cannot name a file; use letters, digits, - and _`);
    mkdirSync(drafts, { recursive: true });
    let name = id;
    for (let n = 2; !replace && existsSync(resolve(drafts, `${name}.json`)); n++) name = `${id.slice(0, 36)}-${n}`;
    const to = inside(resolve(drafts, `${name}.json`), 'the draft file');
    writeFileSync(to, JSON.stringify({ ...def, id: name }, null, 1) + '\n', { flag: replace ? 'w' : 'wx' });
    return rel(to);
  };
  const report = (def, result, extra = {}) => ({ ok: result.ok, id: def?.id, name: def?.name ?? def?.id, issues: result.issues, play: result.play, ...(def?.origin?.notes && { notes: def.origin.notes }), ...extra });
  const verdict = (data, code = 'INVALID') => end(data.ok, data, data.ok ? null : { code, message: 'the level does not pass', details: data.issues }, data.saved ? [`play ${data.saved}, then a person runs levelforge.approve`] : []);
  const unbuilt = (errors) => ({ ok: false, issues: errors.map((msg) => ({ level: 'error', code: 'shape', msg })), play: {} });

  if (cmd === 'kit') return end(true, { handbook: forge.handbook(), draftSchema: forge.draftSchema }, null, ['write a draft, then levelforge.finish']);
  if (cmd === 'check') { const def = read(); return verdict(report(def, forge.check(def))); }
  if (cmd === 'finish') {
    const { def, errors } = forge.finish(read(), { author: 'draft', date: today() });
    if (errors.length) return verdict(report(null, unbuilt(errors)));
    const result = forge.check(def);
    return verdict(report(def, result, result.ok ? { saved: save(def, { replace: true }) } : {}));
  }
  if (cmd === 'seed') {
    const first = whole(opt.seed, '--seed', 0, 1e9), count = whole(opt.count ?? '1', '--count', 1, 200), levels = [];
    for (let s = first; s < first + count; s++) {
      let r;
      try { r = forge.seed(s, options); } catch (e) { if (e instanceof RangeError) throw new Stop('BAD_INPUT', e.message); throw e; }
      levels.push(report(r.def, r.result, { seed: s, ok: r.ok, ...(r.ok && { saved: save(r.def, { replace: true }) }) }));
    }
    const good = levels.every((l) => l.ok);
    return end(good, { levels }, good ? null : { code: 'INVALID', message: `${levels.filter((l) => !l.ok).length} of ${count} seeds gave no passing level` });
  }
  if (cmd === 'new') {
    const tries = whole(opt.tries ?? '3', '--tries', 1, 6), model = opt.model ?? 'sonnet', maxUsd = Number(opt['max-usd'] ?? 0.5);
    if (!(maxUsd > 0 && maxUsd <= 5) || !/^[A-Za-z0-9][A-Za-z0-9._:[\]-]*$/.test(model)) throw new Stop('BAD_INPUT', '--max-usd must be above 0 and at most 5, and --model a model name');
    if (opt.brief.length > 2000) throw new Stop('BAD_INPUT', 'describe the level in 1 to 2000 characters');
    const r = await forge.draftWithModel(opt.brief, { tries, model, maxUsd, log: (m) => console.error(m) })
      .catch((e) => { throw new Stop('TASK_FAILED', `the forge stopped: ${e.message}`, { costUsd: e.costUsd ?? 0 }); });
    const spent = { attempts: r.history.length, costUsd: r.costUsd };
    const data = r.def && r.result ? report(r.def, r.result, { ...spent, ok: r.ok, ...(r.ok && { saved: save(r.def) }) }) : { ...report(null, unbuilt(r.history.at(-1)?.problems ?? [])), ...spent };
    return verdict(data, 'TASK_FAILED');
  }
  if (cmd === 'approve') {
    const def = read();
    if (dirname(file) !== drafts) throw new Stop('BAD_INPUT', `only a level in ${rel(drafts)}/ can be approved`);
    let r;
    try { r = forge.approve(def, opt.by); } catch (e) { if (e instanceof RangeError) throw new Stop('BAD_INPUT', e.message); throw e; }
    if (!r.ok) return verdict(report(def, r.result));
    const to = inside(resolve(approved, basename(file)), 'the approved file');
    if (existsSync(to)) throw new Stop('EXISTS', `${rel(to)} already exists; rename the draft first`);
    mkdirSync(approved, { recursive: true }); writeFileSync(to, JSON.stringify(r.def, null, 1) + '\n', { flag: 'wx' }); rmSync(file);
    return end(true, report(r.def, r.result, { approved: rel(to), approvedBy: r.approvedBy }));
  }
}

await main().catch((e) => end(false, e.data ?? null, { code: e instanceof Stop ? e.code : 'TASK_FAILED', message: e.message }));

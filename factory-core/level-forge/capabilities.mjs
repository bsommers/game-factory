// levelforge.* capabilities. The game's adapter is project code, so it runs in a child process (tools/level-forge.mjs,
// execFile, no shell), the same way the web.* tools run a project's scripts.
import { execFile } from 'node:child_process';
import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ok, fail } from '../registry.mjs';
import { DEFAULT_ADAPTER, within } from './paths.mjs';

const TOOL = fileURLToPath(new URL('../../tools/level-forge.mjs', import.meta.url));
const out = { type: 'object', required: ['ok', 'data', 'error', 'next'], properties: { ok: { type: 'boolean' }, data: {}, error: { type: ['object', 'null'] }, next: { type: 'array', items: { type: 'string' } } } };
const str = (description) => ({ type: 'string', description });
const common = { project: str('game project directory (default .)'), adapter: str(`adapter module inside the project (default ${DEFAULT_ADAPTER})`) };
const obj = (properties, required = []) => ({ type: 'object', additionalProperties: false, required, properties: { ...common, ...properties } });

function locate(i) {
  const dir = resolve(i.project || '.');
  try { if (!statSync(dir).isDirectory()) throw new Error(); } catch { return fail('NOT_FOUND', `project not found: ${dir}`); }
  for (const k of ['adapter', 'file']) { const v = i[k] ?? (k === 'adapter' ? DEFAULT_ADAPTER : null); if (v !== null && !within(dir, v)) return fail('BAD_INPUT', `${k} must be inside the project dir`); }
  return { dir };
}

function forge(cmd, i, flags = [], timeout = 600000) {
  const t = locate(i); if (t.ok === false) return t;
  const args = [TOOL, cmd, '--json', '--project', t.dir, ...(i.adapter ? ['--adapter', i.adapter] : []), ...(i.file ? ['--file', i.file] : []), ...flags];
  return new Promise((done) => execFile(process.execPath, args, { cwd: t.dir, timeout, maxBuffer: 16 * 1024 * 1024 }, (err, stdout, stderr) => {
    let reply;
    try { reply = JSON.parse(String(stdout).trim().split('\n').pop()); } catch { /* handled below */ }
    if (typeof reply?.ok !== 'boolean' || (reply.ok && err)) return done(fail('TASK_FAILED', `level forge ${cmd} gave no clear result${err?.killed ? ' (timed out)' : ''}`, { output: String(stderr || stdout).slice(-4000) }));
    done({ ok: reply.ok, data: reply.data ?? null, error: reply.error ?? null, next: reply.next ?? [] });
  }));
}

const file = str('level or draft JSON inside the project');
export const capabilities = [
  { name: 'levelforge.check', summary: 'Is a 2D side-view level playable and fair? Shape, art, geometry and pacing rules, then the game\'s own bots. Runs the project\'s level forge adapter.',
    inputSchema: obj({ file }, ['file']), outputSchema: out, handler: (i) => forge('check', i) },
  { name: 'levelforge.kit', summary: 'What a draft writer needs: the game\'s parts, the checker\'s rules and the draft JSON Schema, from the project\'s level forge adapter.',
    inputSchema: obj({}), outputSchema: out, handler: (i) => forge('kit', i) },
  { name: 'levelforge.finish', summary: 'Complete and check a hand or skill written draft; only a passing level is saved, to the adapter\'s drafts directory.',
    inputSchema: obj({ file }, ['file']), outputSchema: out, handler: (i) => forge('finish', i) },
  { name: 'levelforge.seed', summary: 'Seeded levels with no model: the same seed and options give the same level. Passing ones are saved as drafts.',
    inputSchema: obj({ seed: { type: 'integer', minimum: 0, maximum: 1000000000 }, count: { type: 'integer', minimum: 1, maximum: 200 }, options: { type: 'object', additionalProperties: { type: 'string' }, description: 'the generator\'s own options, e.g. a mood' } }, ['seed']), outputSchema: out,
    handler: (i) => forge('seed', i, ['--seed', String(i.seed), ...(i.count ? ['--count', String(i.count)] : []), ...Object.entries(i.options ?? {}).flatMap(([k, v]) => ['--option', `${k}=${v}`])]) },
  { name: 'levelforge.new', summary: 'PAID: ask Claude Code to draft a level from a description, check it and repair it (spends your Claude usage). Confirm-first: without yes:true it only returns the plan and the most it may cost.',
    inputSchema: obj({ brief: { type: 'string', minLength: 1, maxLength: 2000 }, tries: { type: 'integer', minimum: 1, maximum: 6, description: 'model calls at most (default 3)' }, model: { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9._:\\[\\]-]*$', description: 'default sonnet' }, maxUsd: { type: 'number', minimum: 0.01, maximum: 5, description: 'budget per model call (default 0.5)' }, yes: { type: 'boolean', description: 'actually spend' } }, ['brief']), outputSchema: out,
    handler: (i) => {
      const t = locate(i); if (t.ok === false) return t;
      const tries = i.tries ?? 3, model = i.model ?? 'sonnet', maxUsd = i.maxUsd ?? 0.5;
      if (!i.yes) return ok({ started: false, plan: { model, tries, maxUsdPerCall: maxUsd, maxUsd: tries * maxUsd } }, ['call levelforge.new again with yes:true to spend Claude usage']);
      return forge('new', i, ['--brief', i.brief, '--tries', String(tries), '--model', model, '--max-usd', String(maxUsd)], tries * 200000 + 600000);
    } },
  { name: 'levelforge.approve', summary: 'Record that a named person played a draft and said yes: re-checks it and moves it from drafts to the approved levels. Never call it on your own judgment.',
    inputSchema: obj({ file, by: { type: 'string', minLength: 1, maxLength: 100, description: 'name of the person who played it; never an agent or model' } }, ['file', 'by']), outputSchema: out,
    handler: (i) => forge('approve', i, ['--by', i.by]) },
];

export function registerLevelForge(registry) { for (const c of capabilities) registry.register(c); return registry; }

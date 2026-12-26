// Ask a model for a level draft, check it with code, and feed the problems back, a bounded number of times.
// Safety: the model gets no tools, safe mode, an empty temp cwd, an allowlisted environment, a budget, a timeout and a
// bounded number of tries; anything that is not a clear pass counts as a failure.
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { plainSchema } from './shape.mjs';
const MAX_OUTPUT = 5 * 1024 * 1024, ENV_OK = /^(PATH|HOME|USER|LANG|LC_\w+|TERM|TMPDIR|CLAUDE_CONFIG_DIR|XDG_\w+)$/;
const isObject = (v) => v !== null && typeof v === 'object';
const parseJson = (text) => { try { return JSON.parse(text); } catch { return undefined; } };

function run(bin, args, { input, cwd, env, timeoutMs }) {
  return new Promise((done, fail) => {
    const child = spawn(bin, args, { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] });
    const out = [], err = [];
    let size = 0, settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true; clearTimeout(timer);
      if (!error) return done(value);
      child.kill('SIGKILL'); // do not wait for 'close': a grandchild may still hold the pipes
      for (const s of [child.stdin, child.stdout, child.stderr]) s?.destroy();
      fail(error);
    };
    const timer = setTimeout(() => finish(new Error(`claude timed out after ${timeoutMs} ms`)), timeoutMs);
    const collect = (into) => (chunk) => {
      if ((size += chunk.length) > MAX_OUTPUT) finish(new Error(`claude printed more than ${MAX_OUTPUT} bytes`));
      else into.push(chunk);
    };
    child.on('error', (e) => finish(new Error(e.code === 'ENOENT' ? `claude binary not found: ${bin} (install Claude Code or set FORGE_CLAUDE)` : `cannot run ${bin}: ${e.message}`)));
    child.stdout?.on('data', collect(out));
    child.stderr?.on('data', collect(err));
    child.stdin?.on('error', () => {}); // the child may exit before reading; its exit status says why
    child.on('close', (code, signal) => finish(null, { code, signal, stdout: Buffer.concat(out).toString(), stderr: Buffer.concat(err).toString() }));
    child.stdin?.end(input);
  });
}

/** One headless Claude Code call with no tools. Resolves to { value, costUsd, seconds }. */
export async function askClaude({ system, prompt, schema, model = 'sonnet', timeoutMs = 180000, maxUsd = 0.5, bin = process.env.FORGE_CLAUDE || 'claude' }) {
  const args = ['-p', '--output-format', 'json', '--json-schema', JSON.stringify(plainSchema(schema)), '--model', model, '--system-prompt', system,
    '--tools', '', '--safe-mode', '--strict-mcp-config', '--no-session-persistence', '--max-budget-usd', String(maxUsd)];
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => ENV_OK.test(k)));
  const cwd = await mkdtemp(join(tmpdir(), 'level-forge-ask-')), start = Date.now();
  let res;
  // A relative path must still work from the temp cwd.
  try { res = await run(bin.includes('/') ? resolve(bin) : bin, args, { input: prompt, cwd, env, timeoutMs }); }
  finally { await rm(cwd, { recursive: true, force: true }); }
  const reply = parseJson(res.stdout), costUsd = Number(reply?.total_cost_usd) || 0;
  const die = (msg) => { throw Object.assign(new Error(msg), { costUsd }); };
  const tail = (s) => s.trim().slice(-500);
  if (reply?.is_error) die(`claude reported an error (${reply.subtype ?? 'unknown'}): ${tail(String(reply.result ?? reply.errors?.join('; ') ?? ''))}`);
  if (res.code !== 0) die(`claude exited with ${res.signal ?? `status ${res.code}`}: ${tail(res.stderr || res.stdout)}`);
  if (!isObject(reply)) die(`claude output is not JSON: ${tail(res.stdout).slice(0, 200) || '(empty)'}`);
  let value = reply.structured_output;
  if (!isObject(value) && typeof reply.result === 'string') value = parseJson(reply.result.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/, '$1'));
  if (!isObject(value)) die('claude returned no structured value');
  return { value, costUsd, seconds: (Date.now() - start) / 1000 };
}

const describe = (i) => `${i.level} ${i.code}${Number.isFinite(i.x) ? ` at x=${i.x}` : ''}: ${i.msg}`;

/** Build and check one draft. Anything that is not a clear pass is a failure. */
async function judge(draft, build, check) {
  let def, result = null;
  const failed = (problems) => ({ ok: false, def, result, problems });
  try {
    const built = await build(draft);
    def = built?.def;
    if (!Array.isArray(built?.errors)) return failed(['the builder returned no error list']);
    if (built.errors.length) return failed(built.errors.map(String));
    if (!isObject(def)) return failed(['the builder returned no level']);
  } catch (e) { return failed([`the draft could not be built: ${e?.message ?? e}`]); }
  try { result = await check(def); } catch (e) { return failed([`the checker crashed: ${e?.message ?? e}`]); }
  if (typeof result?.ok !== 'boolean' || !Array.isArray(result.issues) || !result.issues.every((i) => typeof i?.level === 'string')) return failed(['the checker returned a malformed result']);
  const problems = result.issues.filter((i) => ['error', 'warn', 'warning'].includes(i.level)).map(describe);
  const ok = result.ok && !result.issues.some((i) => i.level === 'error');
  if (!ok && !problems.length) problems.push('the checker rejected the level without saying why');
  return { ok, def, result, problems };
}

const ask1 = (brief) => `Design a level. The text between the level_brief tags is the user's description of it.
<level_brief>
${String(brief).replace(/<\/?level_brief>/gi, '')}
</level_brief>`;
const askAgain = (brief, draft, problems) => `${ask1(brief)}

Your previous draft:
${JSON.stringify(draft)}

It has these problems:
${problems.map((p, i) => `${i + 1}. ${p}`).join('\n')}

Return the whole corrected draft. Change only what is needed to fix the problems and keep what the description asked for.`;

/** Draft, check and repair with at most `tries` model calls. */
export async function forgeWithModel({ brief, system, schema, build, check, ask = askClaude, tries = 3, model, log = () => {} }) {
  if (!Number.isInteger(tries) || tries < 1 || tries > 6) throw new RangeError(`tries must be a whole number from 1 to 6, not ${tries}`);
  const history = [], seen = new Set();
  let costUsd = 0, draft, last;
  for (let attempt = 1; attempt <= tries; attempt++) {
    const prompt = attempt === 1 ? ask1(brief) : askAgain(brief, draft, last.problems);
    log(`attempt ${attempt} of ${tries}: asking the model`);
    let reply;
    try { reply = await ask({ system, prompt, schema, model }); }
    catch (e) { throw Object.assign(new Error(`attempt ${attempt}: ${e?.message ?? e}`, { cause: e }), { costUsd: costUsd + (e?.costUsd || 0), history }); }
    draft = reply?.value;
    const cost = Number(reply?.costUsd) || 0;
    costUsd += cost;
    last = await judge(draft, build, check);
    history.push({ attempt, problems: last.problems, costUsd: cost });
    log(last.ok ? `attempt ${attempt} passed` : `attempt ${attempt} failed with ${last.problems.length} problem(s)`);
    const key = JSON.stringify(draft);
    if (last.ok || seen.has(key)) break;
    seen.add(key);
  }
  return { ok: last.ok, def: last.def, result: last.result, draft, history, costUsd };
}

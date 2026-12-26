// The level forge: one adapter from a game, and the same check, finish, seed, draft-by-model and approve for every game.
// Contract: docs/LEVEL-FORGE.md.
import { askClaude, forgeWithModel } from './agent.mjs';
import { createKit } from './kit.mjs';
import { createPlay } from './play.mjs';
import { checkShape } from './shape.mjs';
import { createSideRules } from './side.mjs';

export { askClaude, forgeWithModel } from './agent.mjs';
export { createKit } from './kit.mjs';
export { createPlay } from './play.mjs';
export { checkShape, plainSchema } from './shape.mjs';
export { createSideRules, jumpReach, SIDE_RULES } from './side.mjs';

/** The author's own calendar date, YYYY-MM-DD, not the UTC one. */
export const today = (d = new Date()) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');

export function createForge(adapter) {
  if (!adapter?.name || adapter.schema?.type !== 'object' || !adapter.schema.properties) throw new TypeError('the adapter needs a name and an object schema with properties');
  const side = createSideRules(adapter), bots = createPlay(adapter.play ?? {});
  const kit = adapter.kit ? createKit({ schema: adapter.schema, tile: adapter.tile, ...adapter.kit }) : null;
  const draftSchema = kit ? kit.draftSchema : adapter.draftSchema ?? adapter.schema;

  function check(def, opts) {
    let issues = checkShape(def, adapter.schema).map((msg) => ({ level: 'error', code: 'shape', msg }));
    if (!issues.length) {
      const own = [...(adapter.issues?.(def) ?? [])], said = new Set(own.map((i) => i?.code));
      own.push(...(kit?.issues(def) ?? []).filter((i) => !(i.code === 'unknown-backdrop' && said.has(i.code)))); // the game may say it first
      if (!own.every((i) => ['error', 'warn'].includes(i?.level) && i.code)) throw new TypeError('issues(def) must return [{ level: "error"|"warn", code, msg }]');
      issues = side.check(def, own);
    }
    let play = {};
    if (!issues.some((i) => i.level === 'error')) { const r = bots.play(def, opts); issues = [...issues, ...r.issues]; play = r.play; }
    return { ok: !issues.some((i) => i.level === 'error'), issues, play };
  }

  /** Draft -> { def, errors }. */
  function finish(draft, origin = {}) {
    if (kit) return kit.finishDraft(draft, origin);
    const errors = checkShape(draft, draftSchema, 'draft'); if (errors.length) return { def: null, errors };
    const def = adapter.complete ? adapter.complete(structuredClone(draft), origin) : structuredClone(draft);
    if (adapter.schema.properties.origin) def.origin = { ...def.origin, ...origin };
    return { def, errors: [] };
  }

  /** No model: the first level from this seed that passes everything, warnings included. Same seed and options, same level. */
  function seed(n, opts = {}) {
    const gen = adapter.generate;
    if (!gen?.draft) throw new TypeError('this adapter has no generate.draft(seed, options), so there is no seeded mode');
    for (const [k, v] of Object.entries(opts)) if (!gen.options?.[k]?.includes(v)) throw new RangeError(gen.options?.[k] ? `${k} must be one of: ${gen.options[k].join(', ')}` : `"${k}" is not an option of this game's generator${gen.options ? `; it has: ${Object.keys(gen.options).join(', ')}` : ''}`);
    let last = null;
    for (let i = 0; i < (gen.tries ?? 12); i++) {
      const draft = { ...gen.draft(n + i * 100003, opts) };
      if (typeof draft.id === 'string') draft.id = draft.id.replace(/\d+$/, String(n));
      const { def, errors } = finish(draft, { author: 'seeded remix', seed: n, attempt: i + 1, ...opts });
      const result = errors.length ? { ok: false, issues: errors.map((msg) => ({ level: 'error', code: 'shape', msg })), play: {} } : check(def);
      last = { ok: result.ok && !result.issues.length, def, result, attempts: i + 1 };
      if (last.ok) break;
    }
    return last;
  }

  /** What a draft writer needs to know: the game's own words, then the rules as configured, so it cannot drift from them. */
  function handbook() {
    const tied = adapter.kit?.tied ?? [];
    return [adapter.handbook?.() ?? '', 'Rules a checker enforces:', ...side.describe().map((l) => `- ${l}`),
      ...(tied.length ? [`- Do not set ${tied.join(', ')}: they come from the art, and the forge adds them.`] : []),
      'If the request needs something that does not exist, make the closest honest version and say so in notes. Notes are for the person who asked: describe the finished level, not your attempts or the checker.'].join('\n');
  }

  const system = () => `You design levels for ${adapter.name}. Answer with one level draft.\n\n${handbook()}`;

  /** A model writes the draft; code checks it and sends the problems back. */
  function draftWithModel(brief, { model = 'sonnet', tries = 3, maxUsd, ask = askClaude, log } = {}) {
    if (typeof brief !== 'string' || !brief.trim() || brief.length > 2000) throw new RangeError('describe the level in 1 to 2000 characters');
    return forgeWithModel({
      brief: brief.trim(), tries, model, log, system: system(), schema: draftSchema, check,
      ask: maxUsd === undefined ? ask : (a) => ask({ ...a, maxUsd }),
      build: (draft) => finish(draft, { author: `Claude Code (${model})`, prompt: brief.trim(), date: today() }),
    });
  }

  /** A person has played it. Re-checks, and records who said yes. */
  function approve(def, by) {
    const who = typeof by === 'string' ? by.trim() : '';
    if (!/\p{L}/u.test(who) || who.length > 100) throw new RangeError('approve needs the name of the person who played the level');
    const result = check(def);
    if (!result.ok) return { ok: false, def, result };
    const stamped = adapter.schema.properties.origin ? { ...def, origin: { ...def.origin, approvedBy: who, approved: today() } } : def;
    return { ok: true, def: stamped, result, approvedBy: who };
  }

  return { name: adapter.name, check, finish, seed, prompt: system, handbook, draftWithModel, approve, draftSchema, playLevel: bots.playLevel };
}

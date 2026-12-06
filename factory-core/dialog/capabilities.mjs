// dialog.validate / dialog.simulate / dialog.graph / dialog.export / dialog.import. Library: ./dialog.mjs. Format: docs/DIALOG.md.
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { ok, fail } from '../registry.mjs';
import * as D from './dialog.mjs';

const out = { type: 'object', required: ['ok', 'data', 'error', 'next'], properties: { ok: { type: 'boolean' }, data: {}, error: { type: ['object', 'null'] }, next: { type: 'array', items: { type: 'string' } } } };
const obj = (properties, required = []) => ({ type: 'object', additionalProperties: false, required, properties });
const strs = { type: 'array', items: { type: 'string' } };
const bad = (m, code = 'BAD_INPUT', details) => Object.assign(new Error(m), { code, details });
const inside = (root, p) => { const r = relative(root, p); return r === '' || (!r.startsWith('..') && !isAbsolute(r)); };
const rel = (root, p) => relative(root, p).split(sep).join('/');
const wrap = (fn) => async (i) => { try { return await fn(i); } catch (e) { return fail(['NOT_FOUND', 'BAD_INPUT', 'EXISTS'].includes(e.code) ? e.code : 'FAILED', e.message, e.details); } };

function readText(project, p) {
  const abs = resolve(project, p);
  if (!existsSync(abs) || !statSync(abs).isFile()) throw bad(`file not found: ${abs}`, 'NOT_FOUND');
  return readFileSync(abs, 'utf8');
}
function readJSON(project, p) { const t = readText(project, p); try { return JSON.parse(t); } catch (e) { throw bad(`${p}: invalid JSON (${e.message})`); } }
function load(i) {
  const project = resolve(i.project || '.');
  const n = ['dialog', 'file'].filter((k) => i[k] !== undefined).length; if (n !== 1) throw bad('pass exactly one of dialog (object) or file (path)');
  const dialog = i.dialog ?? readJSON(project, i.file);
  const kase = i.case === undefined ? null : typeof i.case === 'string' ? readJSON(project, i.case) : i.case;
  if (kase && kase.schema !== undefined && kase.schema !== 'mystery/v1') throw bad(`case schema is ${kase.schema}, expected mystery/v1`);
  return { project, dialog, kase };
}
function writeOut(project, i, content) {
  const dest = resolve(project, i.out);
  if (!inside(project, dest)) throw bad(`out must be inside the project dir (${project})`);
  if (existsSync(dest) && !i.overwrite) throw bad(`${rel(project, dest)} exists (pass overwrite:true)`, 'EXISTS');
  mkdirSync(dirname(dest), { recursive: true }); writeFileSync(dest, content);
  return rel(project, dest);
}
const invalid = (v) => fail('BAD_INPUT', `dialog is invalid (${v.schemaErrors.length + v.errors.length} problem(s)); run dialog.validate`, { schemaErrors: v.schemaErrors, errors: v.errors });

const src = {
  dialog: { type: 'object', description: 'dialog/v1 JSON (inline)' }, file: { type: 'string', description: 'path to a .dialog.json (relative to project)' },
  project: { type: 'string', description: 'project dir (default .)' },
};
const caseProp = { case: { type: ['object', 'string'], description: 'mystery/v1 case JSON (object) or its path; clue/fact ids are checked against it' } };

export function registerDialog(r) {
  r.register({ name: 'dialog.validate', summary: 'Validate a dialog/v1 conversation: JSON schema, dangling next/press/present targets, unreachable nodes, nodes with both choices and next, lines with no next (missing "end"), no path to end, unknown speakers, lines over 200 characters (text, choices, barks) and, with case (mystery/v1), unknown clue/fact ids. Returns {valid, schemaErrors, errors, warnings, stats}.',
    inputSchema: obj({ ...src, ...caseProp }), outputSchema: out,
    handler: wrap(async (i) => {
      const { dialog, kase } = load(i), v = D.validateDialog(dialog, { case: kase });
      const next = v.valid ? ['dialog.simulate {file, facts?, items?} to walk every path and list reveals and dead ends', 'dialog.graph {file} for a Mermaid review graph'] : ['fix the listed paths and re-run dialog.validate'];
      if (v.valid && !kase) next.push('pass case (the mystery/v1 JSON) to check clue and fact ids');
      return ok({ ...v, checkedAgainstCase: !!kase }, next);
    }) });

  r.register({ name: 'dialog.simulate', summary: 'Walk a dialog/v1 conversation from a starting casebook state (facts, clues, items, flags) using the runtime rules: if conditions (fact:/clue:/item:/flag:, ! negates), effects (fact:x, clue:x, item:x, item:-x, flag:x, composure:-1), reveals, press and present. Reports reachable reveals, facts set, dead ends, choices never available, unvisited nodes, whether end is reachable, missing required clues (case clues sourced from this dialog plus requireClues) and up to maxPaths concrete paths.',
    inputSchema: obj({ ...src, ...caseProp, facts: { ...strs, description: 'facts true at the start (case facts with initial:true are added)' }, clues: { ...strs, description: 'clues already held (ids or clue:id)' },
      items: { type: ['object', 'array'], description: '{item: count} or [item, ...]' }, flags: strs, composure: { type: 'integer', minimum: 0, maximum: 5 },
      requireClues: { ...strs, description: 'clues that must be revealable from this start state' }, maxPaths: { type: 'integer', minimum: 1, maximum: 10000, description: 'paths to list (default 100)' } }), outputSchema: out,
    handler: wrap(async (i) => {
      const { dialog, kase } = load(i), v = D.validateDialog(dialog, { case: kase }); if (!v.valid) return invalid(v);
      const facts = [...new Set([...(i.facts || []), ...(kase ? D.caseInitialFacts(kase) : [])].map((f) => f.replace(/^fact:/, '')))];
      const requireClues = [...(i.requireClues || []), ...(kase ? D.caseDialogClues(kase, dialog.id) : [])];
      const s = D.simulate(dialog, { facts, clues: i.clues, items: i.items, flags: (i.flags || []).map((f) => f.replace(/^flag:/, '')), composure: i.composure }, { maxPaths: i.maxPaths, requireClues });
      const problems = s.deadEnds.length + s.unavailableChoices.length + s.missingClues.length + (s.endReachable ? 0 : 1);
      const next = problems ? ['fix dead ends (give every choice node an always-available choice), gate or remove never-available choices, and make missing clues revealable', 'try other start states: facts/items/clues'] : ['dialog.export {file, format:"csv"} for the VO script'];
      return ok(s, next);
    }) });

  r.register({ name: 'dialog.graph', summary: 'Render a dialog/v1 conversation as a Mermaid flowchart for review: line nodes (speaker, text, if, reveals), choice nodes as diamonds, numbered choice edges with their conditions, dotted press/present edges, and the end node.',
    inputSchema: obj({ ...src }), outputSchema: out,
    handler: wrap(async (i) => {
      const { dialog } = load(i), v = D.validateDialog(dialog);
      if (v.schemaErrors.length) return invalid(v);
      return ok({ mermaid: D.toMermaid(dialog), nodes: v.stats.nodes, errors: v.errors }, ['paste mermaid into a ```mermaid block (docs, PR) to review the branches']);
    }) });

  r.register({ name: 'dialog.export', summary: 'Export every localisable string of a dialog/v1 conversation as CSV (key, kind, speaker, voice, text, translation, notes) or a PO template (msgctxt = key). Keys: <dialogId>.<nodeId> for lines (also the voice-line key), <dialogId>.<nodeId>.<i> for choices, <dialogId>.barks.<key>.<i> for barks. Returns the content; with out writes it inside the project.',
    inputSchema: obj({ ...src, format: { enum: ['csv', 'po'] }, lang: { type: 'string', description: 'PO Language header' }, out: { type: 'string', description: 'file to write (inside the project)' }, overwrite: { type: 'boolean' } }, ['format']), outputSchema: out,
    handler: wrap(async (i) => {
      const { project, dialog } = load(i), v = D.validateDialog(dialog); if (!v.valid) return invalid(v);
      const content = i.format === 'csv' ? D.exportCsv(dialog) : D.exportPo(dialog, i.lang || '');
      const es = D.entries(dialog), data = { format: i.format, entries: es.length, voiceLines: es.filter((e) => e.voice).length, keys: es.map((e) => e.key), content };
      if (i.out) data.file = writeOut(project, i, content);
      return ok(data, ['translate the translation column (CSV) or msgstr (PO), then dialog.import {file, table|tablePath, format, out}']);
    }) });

  r.register({ name: 'dialog.import', summary: 'Merge a translated CSV or PO table (from dialog.export) back into a dialog/v1 conversation by key. Skips empty translations; reports applied, stale (source text changed since export), unknown and untranslated keys; re-validates the result (200-character limit) and refuses to write an invalid dialog. Returns the merged dialog; with out writes it inside the project.',
    inputSchema: obj({ ...src, format: { enum: ['csv', 'po'] }, table: { type: 'string', description: 'CSV or PO text' }, tablePath: { type: 'string', description: 'path to the CSV or PO file' }, out: { type: 'string', description: 'merged .dialog.json to write (inside the project)' }, overwrite: { type: 'boolean' } }, ['format']), outputSchema: out,
    handler: wrap(async (i) => {
      const { project, dialog } = load(i), v0 = D.validateDialog(dialog); if (!v0.valid) return invalid(v0);
      if ((i.table === undefined) === (i.tablePath === undefined)) throw bad('pass exactly one of table or tablePath');
      const text = i.table ?? readText(project, i.tablePath);
      const rows = i.format === 'csv' ? D.parseCsv(text) : D.parsePo(text);
      const m = D.importTable(dialog, rows), v = D.validateDialog(m.dialog);
      const data = { applied: m.applied.length, stale: m.stale, unknownKeys: m.unknownKeys, untranslated: m.untranslated, dialog: m.dialog };
      if (!v.valid) return fail('BAD_INPUT', `merged dialog is invalid (${v.errors.length + v.schemaErrors.length} problem(s)); nothing was written`, { schemaErrors: v.schemaErrors, errors: v.errors, ...data });
      if (i.out) data.file = writeOut(project, i, JSON.stringify(m.dialog, null, 2) + '\n');
      const next = [m.stale.length ? 'stale keys: the source line changed after export; re-check those translations' : 'dialog.validate the merged file in the game'];
      if (m.untranslated.length) next.push(`${m.untranslated.length} key(s) still untranslated`);
      return ok(data, next);
    }) });
}

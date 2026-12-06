// dialog/v1 library: validate, simulate (path enumeration with the casebook condition grammar), Mermaid graph,
// CSV/PO export and import. Pure and deterministic; no I/O. Format: spec/v4/schemas/dialog.schema.json, docs/DIALOG.md.
import { readFileSync } from 'node:fs';
import { validate as schemaValidate } from '../schema.mjs';

export const SCHEMA = JSON.parse(readFileSync(new URL('../../spec/v4/schemas/dialog.schema.json', import.meta.url), 'utf8'));
export const MAX_LINE = 200;
export const MAX_COMPOSURE = 5;
export const END = 'end';

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
const nodesOf = (d) => (isObj(d?.nodes) ? d.nodes : {});
const refId = (ref) => String(ref).replace(/^[a-z]+:[+-]?/, '');
const refKind = (ref) => String(ref).replace(/^!/, '').split(':')[0];

/** Outgoing edges of a node: [{to, kind: next|press|present|choice, label, index?, clue?}]. */
export function edges(node) {
  const out = [];
  if (!isObj(node)) return out;
  if (Array.isArray(node.choices)) node.choices.forEach((c, index) => { if (isObj(c) && typeof c.next === 'string') out.push({ to: c.next, kind: 'choice', index, label: c.text, if: c.if, present: c.present }); });
  if (typeof node.next === 'string') out.push({ to: node.next, kind: 'next' });
  if (typeof node.press === 'string') out.push({ to: node.press, kind: 'press' });
  if (isObj(node.present)) for (const [clue, to] of Object.entries(node.present)) if (typeof to === 'string') out.push({ to, kind: 'present', clue });
  return out;
}

/** Ids a case (mystery/v1) declares. Clues/facts may be arrays of {id} or maps keyed by id. */
export function caseIds(c) {
  const ids = (v) => (Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : x?.id)).filter((x) => typeof x === 'string') : isObj(v) ? Object.keys(v) : []);
  return { clue: new Set(ids(c?.clues)), fact: new Set(ids(c?.facts)) };
}
/** Clues a case says come from this dialog (source "dialog:<id>", a list containing it, or {source:"dialog", dialog:"<id>"}). */
export function caseDialogClues(c, dialogId) {
  const list = Array.isArray(c?.clues) ? c.clues.map((x) => [x?.id, x]) : isObj(c?.clues) ? Object.entries(c.clues) : [];
  const from = (x) => [].concat(x?.source ?? []).some((src) => src === `dialog:${dialogId}` || (src === 'dialog' && x.dialog === dialogId));
  return list.filter(([id, x]) => typeof id === 'string' && isObj(x) && from(x)).map(([id]) => `clue:${id}`).sort();
}
/** Facts a case marks initial:true (seed for simulate). */
export function caseInitialFacts(c) {
  const list = Array.isArray(c?.facts) ? c.facts.map((x) => [x?.id, x]) : isObj(c?.facts) ? Object.entries(c.facts) : [];
  return list.filter(([id, x]) => typeof id === 'string' && x?.initial === true).map(([id]) => id).sort();
}

/** Every kind:id reference in the dialog with the JSON path it occurs at. */
export function references(d) {
  const refs = [];
  const add = (ref, path) => { if (typeof ref === 'string') refs.push({ ref: ref.replace(/^!/, ''), kind: refKind(ref), id: refId(ref.replace(/^!/, '')), path }); };
  for (const [nid, n] of Object.entries(nodesOf(d))) {
    if (!isObj(n)) continue;
    const p = `$.nodes.${nid}`;
    add(n.if, `${p}.if`);
    (Array.isArray(n.effects) ? n.effects : []).forEach((e, k) => add(e, `${p}.effects[${k}]`));
    (Array.isArray(n.reveals) ? n.reveals : []).forEach((e, k) => add(e, `${p}.reveals[${k}]`));
    if (isObj(n.present)) for (const k of Object.keys(n.present)) add(k, `${p}.present.${k}`);
    (Array.isArray(n.choices) ? n.choices : []).forEach((c, ci) => {
      if (!isObj(c)) return;
      add(c.if, `${p}.choices[${ci}].if`); add(c.present, `${p}.choices[${ci}].present`);
      (Array.isArray(c.effects) ? c.effects : []).forEach((e, k) => add(e, `${p}.choices[${ci}].effects[${k}]`));
    });
  }
  return refs;
}

/**
 * Static checks. opts.case: parsed mystery/v1 case for unknown clue/fact ids.
 * Returns {valid, schemaErrors, errors, warnings, stats}.
 */
export function validateDialog(d, opts = {}) {
  const schemaErrors = schemaValidate(SCHEMA, d);
  const errors = [], warnings = [];
  const nodes = nodesOf(d), ids = Object.keys(nodes);
  if (!isObj(d)) return { valid: false, schemaErrors: schemaErrors.length ? schemaErrors : ['$: expected object'], errors, warnings, stats: {} };
  const speakers = isObj(d.speakers) ? d.speakers : {};
  if (nodes[END]) errors.push(`$.nodes.${END}: '${END}' is reserved for "next": "${END}"`);
  if (typeof d.start === 'string' && !nodes[d.start]) errors.push(`$.start: node '${d.start}' does not exist`);
  const long = (text, path) => { if (typeof text === 'string' && text.length > MAX_LINE) errors.push(`${path}: line is ${text.length} characters (max ${MAX_LINE})`); };
  for (const id of ids) {
    const n = nodes[id], p = `$.nodes.${id}`;
    if (!isObj(n)) continue;
    const hasText = typeof n.text === 'string', hasChoices = Array.isArray(n.choices);
    if (!hasText && !hasChoices) errors.push(`${p}: node has neither text nor choices`);
    if (hasChoices && n.next !== undefined) errors.push(`${p}: node has both choices and next (pick one)`);
    if (hasChoices && n.if !== undefined) errors.push(`${p}: 'if' on a choice node is not allowed; put it on the choices`);
    if (!hasText && (n.press !== undefined || n.present !== undefined)) errors.push(`${p}: press/present need a line (text) to respond to`);
    if (hasText && !hasChoices && n.next === undefined) errors.push(`${p}: line has no next (missing "next": "${END}")`);
    if (hasText) {
      if (n.speaker === undefined) warnings.push(`${p}: line has no speaker (shown as narration)`);
      else if (!speakers[n.speaker]) errors.push(`${p}.speaker: unknown speaker '${n.speaker}'`);
    }
    long(n.text, `${p}.text`);
    if (/\b(TODO|TBD|FIXME)\b/.test(n.text || '')) warnings.push(`${p}.text: looks like a writer note; put it in notes`);
    for (const e of edges(n)) {
      if (e.to !== END && !nodes[e.to]) {
        const where = e.kind === 'choice' ? `${p}.choices[${e.index}].next` : e.kind === 'present' ? `${p}.present.${e.clue}` : `${p}.${e.kind}`;
        errors.push(`${where}: dangling ${e.kind === 'choice' ? 'next' : e.kind} -> '${e.to}'`);
      }
      if (e.to === id && e.kind !== 'choice') errors.push(`${p}: ${e.kind} points at itself`);
    }
    (hasChoices ? n.choices : []).forEach((c, ci) => {
      if (!isObj(c)) return;
      long(c.text, `${p}.choices[${ci}].text`);
      if (c.present && c.if) warnings.push(`${p}.choices[${ci}]: has both present and if; both must hold`);
    });
  }
  for (const [k, lines] of Object.entries(isObj(d.barks) ? d.barks : {})) (Array.isArray(lines) ? lines : []).forEach((t, i) => long(t, `$.barks.${k}[${i}]`));

  // Reachability from start over every edge kind.
  const seen = new Set(), stack = nodes[d.start] ? [d.start] : [];
  let endLinked = false;
  while (stack.length) {
    const id = stack.pop(); if (seen.has(id)) continue; seen.add(id);
    for (const e of edges(nodes[id])) { if (e.to === END) endLinked = true; else if (nodes[e.to] && !seen.has(e.to)) stack.push(e.to); }
  }
  for (const id of ids) if (!seen.has(id)) errors.push(`$.nodes.${id}: unreachable from start '${d.start}'`);
  if (nodes[d.start] && !endLinked) errors.push(`$: no reachable node leads to "${END}" (missing end)`);

  // Cross-check against the case.
  let refsChecked = 0;
  if (opts.case) {
    if (typeof d.case === 'string' && typeof opts.case.id === 'string' && d.case !== opts.case.id) warnings.push(`$.case: dialog names case '${d.case}' but was checked against '${opts.case.id}'`);
    const known = caseIds(opts.case);
    for (const r of references(d)) {
      if (r.kind !== 'clue' && r.kind !== 'fact') continue;
      refsChecked++;
      if (!known[r.kind].has(r.id)) errors.push(`${r.path}: unknown ${r.kind} '${r.id}' (not in case ${opts.case.id ?? ''})`.replace(/ \)$/, ')'));
    }
  }
  const lines = ids.filter((id) => typeof nodes[id]?.text === 'string').length;
  const choices = ids.reduce((s, id) => s + (Array.isArray(nodes[id]?.choices) ? nodes[id].choices.length : 0), 0);
  const stats = { nodes: ids.length, lines, choices, barks: Object.values(isObj(d.barks) ? d.barks : {}).reduce((s, a) => s + (Array.isArray(a) ? a.length : 0), 0), refsChecked };
  return { valid: schemaErrors.length === 0 && errors.length === 0, schemaErrors, errors, warnings, stats };
}

// ---------------------------------------------------------------- simulation
/** Casebook-equivalent state: facts/clues/flags sets, items counts, composure. */
export function makeState(init = {}) {
  const items = {};
  if (Array.isArray(init.items)) for (const x of init.items) items[x] = (items[x] || 0) + 1;
  else if (isObj(init.items)) for (const [k, v] of Object.entries(init.items)) items[k] = Math.max(0, Math.trunc(Number(v) || 0));
  return { facts: new Set(init.facts || []), clues: new Set((init.clues || []).map(refId)), flags: new Set(init.flags || []), items, composure: Number.isInteger(init.composure) ? init.composure : MAX_COMPOSURE };
}
const cloneState = (s) => ({ facts: new Set(s.facts), clues: new Set(s.clues), flags: new Set(s.flags), items: { ...s.items }, composure: s.composure });
const stateKey = (s) => [[...s.facts].sort().join(','), [...s.clues].sort().join(','), [...s.flags].sort().join(','), Object.keys(s.items).filter((k) => s.items[k] > 0).sort().map((k) => `${k}=${s.items[k]}`).join(','), s.composure].join('|');

/** Same grammar as Casebook.check: fact:/clue:/item:/flag:, leading ! negates, empty is true. */
export function check(s, cond) {
  if (cond === undefined || cond === null || cond === '') return true;
  const neg = cond.startsWith('!'), c = neg ? cond.slice(1) : cond, [kind, id = ''] = c.split(':');
  let v = false;
  if (kind === 'fact') v = s.facts.has(id); else if (kind === 'clue') v = s.clues.has(id); else if (kind === 'item') v = (s.items[id] || 0) > 0; else if (kind === 'flag') v = s.flags.has(id);
  return v !== neg;
}
/** Same grammar as Casebook.apply_effect, plus an optional '+' (fact:+x). Returns the clue revealed, if any. */
export function applyEffect(s, eff) {
  const i = eff.indexOf(':'), kind = eff.slice(0, i), raw = eff.slice(i + 1), minus = raw.startsWith('-'), id = raw.replace(/^[+-]/, '');
  if (kind === 'fact') s.facts.add(id);
  else if (kind === 'clue') { s.clues.add(id); return id; }
  else if (kind === 'flag') s.flags.add(id);
  else if (kind === 'item') s.items[id] = Math.max(0, (s.items[id] || 0) + (minus ? -1 : 1));
  else if (kind === 'composure') s.composure = Math.min(MAX_COMPOSURE, Math.max(0, s.composure + Number(raw)));
  return null;
}
const choiceOpen = (s, c) => check(s, c.if) && (!c.present || s.clues.has(refId(c.present)));

/**
 * Enter a node: returns {skipped, revealed[], state, moves[{to, action, choice?}]} where state already has reveals/effects
 * applied and each move carries the state after its own effects.
 */
function enter(d, id, s) {
  const n = nodesOf(d)[id];
  if (typeof n.text === 'string' && n.if && !check(s, n.if)) return { skipped: true, revealed: [], state: s, moves: n.next ? [{ to: n.next, action: 'skip', state: s }] : [] };
  const st = cloneState(s), revealed = [];
  for (const r of n.reveals || []) { const id2 = refId(r); if (!st.clues.has(id2)) revealed.push(id2); st.clues.add(id2); }
  for (const e of n.effects || []) { const c = applyEffect(st, e); if (c && !revealed.includes(c) && !s.clues.has(c)) revealed.push(c); }
  const moves = [];
  if (Array.isArray(n.choices)) {
    n.choices.forEach((c, k) => {
      if (!choiceOpen(st, c)) return;
      const s2 = cloneState(st); for (const e of c.effects || []) applyEffect(s2, e);
      moves.push({ to: c.next, action: `choice:${k}`, choice: k, state: s2 });
    });
  } else {
    if (n.next) moves.push({ to: n.next, action: 'next', state: st });
    if (n.press) moves.push({ to: n.press, action: 'press', state: st });
    for (const [clue, to] of Object.entries(isObj(n.present) ? n.present : {})) if (st.clues.has(refId(clue))) moves.push({ to, action: `present:${clue}`, state: st });
  }
  return { skipped: false, revealed, state: st, moves };
}

/**
 * Explore every reachable (node, state) pair, then enumerate up to maxPaths concrete paths.
 * init: {facts, clues, items, flags, composure}; opts: {maxPaths=100, maxStates=20000, maxDepth=200, requireClues[]}.
 */
export function simulate(d, init = {}, opts = {}) {
  const nodes = nodesOf(d), maxPaths = opts.maxPaths ?? 100, maxStates = opts.maxStates ?? 20000, maxDepth = opts.maxDepth ?? 200;
  const s0 = makeState(init);
  // 1. State-space exploration (complete up to maxStates).
  const seen = new Set(), visited = new Set(), reveals = new Set(), factsSet = new Set(), dead = new Map(), open = new Map();
  let endReachable = false, statesTruncated = false;
  const queue = [[d.start, s0]];
  while (queue.length) {
    const [id, s] = queue.shift();
    if (id === END) { endReachable = true; continue; }
    if (!nodes[id]) continue;
    const key = `${id}#${stateKey(s)}`; if (seen.has(key)) continue;
    if (seen.size >= maxStates) { statesTruncated = true; break; }
    seen.add(key); visited.add(id);
    const r = enter(d, id, s);
    for (const c of r.revealed) reveals.add(c);
    for (const m of r.moves) for (const f of m.state.facts) if (!s0.facts.has(f)) factsSet.add(f);
    if (Array.isArray(nodes[id].choices)) {
      for (const m of r.moves) open.set(`${id}#${m.choice}`, true);
      if (!r.moves.length && !dead.has(id)) dead.set(id, { node: id, reason: 'no choice is available', state: describe(r.state) });
    } else if (!r.moves.length && !dead.has(id)) dead.set(id, { node: id, reason: r.skipped ? 'line skipped by its if and has no next' : 'line has no next', state: describe(r.state) });
    for (const m of r.moves) queue.push([m.to, m.state]);
  }
  const unavailableChoices = [];
  for (const id of Object.keys(nodes).sort()) {
    if (!visited.has(id) || !Array.isArray(nodes[id].choices)) continue;
    nodes[id].choices.forEach((c, k) => { if (!open.has(`${id}#${k}`)) unavailableChoices.push({ node: id, index: k, text: c.text, needs: [c.if, c.present].filter(Boolean) }); });
  }
  // 2. Path enumeration (depth-first, choice order; a repeated (node,state) on the same path ends it as a loop).
  const paths = []; let pathsTruncated = false;
  const walk = (id, s, steps, onPath, revealed) => {
    if (paths.length >= maxPaths) { pathsTruncated = true; return; }
    if (id === END) { paths.push({ steps: [...steps, { node: END }], outcome: 'end', reveals: [...revealed] }); return; }
    if (!nodes[id]) { paths.push({ steps: [...steps, { node: id }], outcome: 'dangling', reveals: [...revealed] }); return; }
    const key = `${id}#${stateKey(s)}`;
    if (onPath.has(key)) { paths.push({ steps: [...steps, { node: id }], outcome: 'loop', reveals: [...revealed] }); return; }
    if (steps.length >= maxDepth) { paths.push({ steps: [...steps, { node: id }], outcome: 'too_long', reveals: [...revealed] }); return; }
    const r = enter(d, id, s), rev = [...revealed, ...r.revealed.map((c) => `clue:${c}`)];
    if (!r.moves.length) { paths.push({ steps: [...steps, { node: id }], outcome: 'dead_end', reveals: rev }); return; }
    onPath.add(key);
    for (const m of r.moves) { walk(m.to, m.state, [...steps, { node: id, action: m.action }], onPath, rev); if (paths.length >= maxPaths) { if (m !== r.moves[r.moves.length - 1]) pathsTruncated = true; break; } }
    onPath.delete(key);
  };
  if (nodes[d.start]) walk(d.start, s0, [], new Set(), []);
  const reachableReveals = [...reveals].sort().map((c) => `clue:${c}`);
  const require = [...new Set(opts.requireClues || [])].map((c) => (c.startsWith('clue:') ? c : `clue:${c}`)).sort();
  return {
    start: describe(s0), endReachable, reachableReveals, factsSet: [...factsSet].sort().map((f) => `fact:${f}`),
    missingClues: require.filter((c) => !reveals.has(refId(c)) && !s0.clues.has(refId(c))),
    deadEnds: [...dead.values()].sort((a, b) => (a.node < b.node ? -1 : a.node > b.node ? 1 : 0)), unavailableChoices,
    unvisitedNodes: Object.keys(nodes).filter((id) => !visited.has(id)).sort(),
    paths, pathCount: paths.length, pathsTruncated, statesExplored: seen.size, statesTruncated,
  };
}
function describe(s) {
  return { facts: [...s.facts].sort(), clues: [...s.clues].sort(), items: Object.fromEntries(Object.keys(s.items).filter((k) => s.items[k] > 0).sort().map((k) => [k, s.items[k]])), flags: [...s.flags].sort(), composure: s.composure };
}

// ---------------------------------------------------------------- Mermaid
const mmText = (t, n = 48) => { let s = String(t ?? '').replace(/\s+/g, ' ').trim(); if (s.length > n) s = s.slice(0, n - 1) + '…'; return s.replace(/&/g, '#amp;').replace(/"/g, '#quot;').replace(/</g, '#lt;').replace(/>/g, '#gt;'); };
const mmId = (id) => (id === END ? 'END' : `N_${id}`);
export function toMermaid(d) {
  const nodes = nodesOf(d), speakers = isObj(d.speakers) ? d.speakers : {}, L = ['flowchart TD'];
  L.push(`  START(("${mmText(d.id || 'start')}")) --> ${mmId(d.start)}`);
  for (const [id, n] of Object.entries(nodes)) {
    if (!isObj(n)) continue;
    const sp = n.speaker ? `${speakers[n.speaker]?.name ?? n.speaker}: ` : '';
    const extra = [n.if ? `if ${n.if}` : '', ...(n.reveals || []).map((r) => `+${r}`)].filter(Boolean).map((x) => mmText(x)).join('<br/>');
    if (typeof n.text === 'string') L.push(`  ${mmId(id)}["${mmText(id, 24)}: ${mmText(sp + n.text)}${extra ? '<br/>' + extra : ''}"]`);
    else L.push(`  ${mmId(id)}{"${mmText(id, 24)}"}`);
  }
  L.push(`  END(("end"))`);
  for (const [id, n] of Object.entries(nodes)) {
    for (const e of edges(n)) {
      const to = mmId(e.to);
      if (e.kind === 'next') L.push(`  ${mmId(id)} --> ${to}`);
      else if (e.kind === 'press') L.push(`  ${mmId(id)} -.->|"press"| ${to}`);
      else if (e.kind === 'present') L.push(`  ${mmId(id)} -.->|"present ${mmText(e.clue)}"| ${to}`);
      else { const cond = [e.if, e.present ? `has ${e.present}` : ''].filter(Boolean).join(', '); L.push(`  ${mmId(id)} -->|"${e.index + 1}. ${mmText(e.label, 32)}${cond ? ' [' + mmText(cond) + ']' : ''}"| ${to}`); }
    }
  }
  L.push('  classDef choice fill:#eef,stroke:#669;');
  const choiceIds = Object.entries(nodes).filter(([, n]) => isObj(n) && typeof n.text !== 'string').map(([id]) => mmId(id));
  if (choiceIds.length) L.push(`  class ${choiceIds.join(',')} choice;`);
  return L.join('\n') + '\n';
}

// ---------------------------------------------------------------- export / import
/** Localisable strings in a stable order: lines (<id>.<node>), choices (<id>.<node>.<i>), barks (<id>.barks.<key>.<i>). */
export function entries(d) {
  const out = [], speakers = isObj(d.speakers) ? d.speakers : {};
  for (const [nid, n] of Object.entries(nodesOf(d))) {
    if (!isObj(n)) continue;
    if (typeof n.text === 'string') out.push({ key: `${d.id}.${nid}`, kind: 'line', speaker: n.speaker ? (speakers[n.speaker]?.name ?? n.speaker) : '', text: n.text, notes: n.notes || '', voice: true });
    (Array.isArray(n.choices) ? n.choices : []).forEach((c, i) => out.push({ key: `${d.id}.${nid}.${i}`, kind: 'choice', speaker: '', text: c.text, notes: c.notes || '', voice: false }));
  }
  for (const [k, lines] of Object.entries(isObj(d.barks) ? d.barks : {})) (Array.isArray(lines) ? lines : []).forEach((t, i) => out.push({ key: `${d.id}.barks.${k}.${i}`, kind: 'bark', speaker: '', text: t, notes: '', voice: true }));
  return out;
}
const csvCell = (v) => { const s = String(v ?? ''); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const CSV_COLUMNS = ['key', 'kind', 'speaker', 'voice', 'text', 'translation', 'notes'];
export function exportCsv(d) {
  return [CSV_COLUMNS.join(','), ...entries(d).map((e) => [e.key, e.kind, e.speaker, e.voice ? 'yes' : 'no', e.text, '', e.notes].map(csvCell).join(','))].join('\n') + '\n';
}
const poStr = (s) => `"${String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t')}"`;
export function exportPo(d, lang = '') {
  const L = [`# dialog/v1 ${d.id}`, 'msgid ""', 'msgstr ""', '"Content-Type: text/plain; charset=UTF-8\\n"', `"Language: ${String(lang).replace(/[^A-Za-z0-9_-]/g, '')}\\n"`, ''];
  for (const e of entries(d)) {
    L.push(`#. ${e.kind}${e.speaker ? ` (${e.speaker})` : ''}${e.voice ? ' [voice]' : ''}`);
    if (e.notes) for (const line of e.notes.split('\n')) L.push(`#. ${line}`);
    L.push(`msgctxt ${poStr(e.key)}`, `msgid ${poStr(e.text)}`, 'msgstr ""', '');
  }
  return L.join('\n');
}
export function parseCsv(text) {
  const rows = []; let row = [], cell = '', q = false, i = 0;
  const s = String(text).replace(/^﻿/, '');
  while (i < s.length) {
    const ch = s[i];
    if (q) { if (ch === '"') { if (s[i + 1] === '"') { cell += '"'; i += 2; continue; } q = false; i++; continue; } cell += ch; i++; continue; }
    if (ch === '"' && cell === '') { q = true; i++; continue; }
    if (ch === ',') { row.push(cell); cell = ''; i++; continue; }
    if (ch === '\r' && s[i + 1] === '\n') i++;
    if (ch === '\n' || ch === '\r') { row.push(cell); rows.push(row); row = []; cell = ''; i++; continue; }
    cell += ch; i++;
  }
  if (q) throw Object.assign(new Error('CSV: unterminated quoted cell'), { code: 'BAD_INPUT' });
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  if (!rows.length) return [];
  const head = rows[0].map((h) => h.trim());
  if (!head.includes('key')) throw Object.assign(new Error('CSV: header must include a key column'), { code: 'BAD_INPUT' });
  return rows.slice(1).filter((r) => r.some((c) => c !== '')).map((r) => Object.fromEntries(head.map((h, k) => [h, r[k] ?? ''])));
}
const poUnq = (s) => { const m = /^"(.*)"$/.exec(s.trim()); if (!m) throw Object.assign(new Error(`PO: bad string ${s.trim().slice(0, 40)}`), { code: 'BAD_INPUT' }); return m[1].replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c === 't' ? '\t' : c)); };
export function parsePo(text) {
  const out = []; let cur = {}, field = null;
  const flush = () => { if (cur.msgid !== undefined && cur.msgctxt !== undefined) out.push({ key: cur.msgctxt, text: cur.msgid, translation: cur.msgstr ?? '' }); cur = {}; field = null; };
  for (const raw of String(text).replace(/^﻿/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) { flush(); continue; }
    if (line.startsWith('#')) continue;
    const m = /^(msgctxt|msgid|msgstr)\s+(".*")$/.exec(line);
    if (m) { if (m[1] === 'msgctxt' && cur.msgid !== undefined) flush(); field = m[1]; cur[field] = poUnq(m[2]); continue; }
    if (line.startsWith('"') && field) { cur[field] += poUnq(line); continue; }
    throw Object.assign(new Error(`PO: cannot parse line: ${line.slice(0, 60)}`), { code: 'BAD_INPUT' });
  }
  flush();
  return out;
}
/**
 * Merge a translated table into a copy of the dialog. Rows: [{key, text?, translation}] (text = source at export time).
 * Empty translations are skipped. Returns {dialog, applied, stale, unknownKeys, untranslated}.
 */
export function importTable(d, rows) {
  const copy = JSON.parse(JSON.stringify(d)), byKey = new Map(entries(copy).map((e) => [e.key, e]));
  const applied = [], stale = [], unknownKeys = [], done = new Set();
  for (const r of rows) {
    const key = String(r.key || '').trim(); if (!key) continue;
    const e = byKey.get(key);
    if (!e) { unknownKeys.push(key); continue; }
    const tr = String(r.translation ?? '');
    if (!tr) continue;
    if (r.text !== undefined && r.text !== '' && r.text !== e.text) stale.push(key);
    setText(copy, key, tr); applied.push(key); done.add(key);
  }
  const untranslated = [...byKey.keys()].filter((k) => !done.has(k));
  return { dialog: copy, applied, stale, unknownKeys, untranslated };
}
function setText(d, key, text) {
  const rest = key.slice(d.id.length + 1).split('.');
  if (rest[0] === 'barks' && rest.length === 3) { d.barks[rest[1]][Number(rest[2])] = text; return; }
  const n = d.nodes[rest[0]];
  if (rest.length === 1) n.text = text; else n.choices[Number(rest[1])].text = text;
}

/**
 * Replay player actions (next | press | choice:<json index> | present:clue:x) from a start state, as a runtime would.
 * Skipped lines need no action. Returns {nodes, reveals, ended, state} or throws BAD_INPUT on an impossible action.
 */
export function replay(d, init, actions) {
  let s = makeState(init), id = d.start; const nodes = [], reveals = [];
  for (let k = 0; ; ) {
    if (id === END) return { nodes: [...nodes, END], reveals, ended: true, state: describe(s) };
    const r = enter(d, id, s);
    reveals.push(...r.revealed.map((c) => `clue:${c}`)); nodes.push(id);
    if (r.skipped) { if (!r.moves.length) break; id = r.moves[0].to; continue; }
    if (k >= actions.length) return { nodes, reveals, ended: false, state: describe(r.state) };
    const m = r.moves.find((x) => x.action === actions[k]);
    if (!m) throw Object.assign(new Error(`replay: action ${actions[k]} is not available at ${id}`), { code: 'BAD_INPUT' });
    k++; s = m.state; id = m.to;
  }
  return { nodes, reveals, ended: false, state: describe(s) };
}

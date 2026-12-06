// mystery/v1 case graph: structural + semantic validation and a seeded explorer bot. Pure, no I/O.
// Docs: docs/MYSTERY.md. Schema: spec/v4/schemas/mystery-case.schema.json.
import { validate as schemaValidate } from '../schema.mjs';
import { readFileSync } from 'node:fs';
const SCHEMA = JSON.parse(readFileSync(new URL('../../spec/v4/schemas/mystery-case.schema.json', import.meta.url), 'utf8'));

export { SCHEMA };
export const ROUTE_CAP = 32; // max minimal derivations kept per fact (reported as truncated beyond this)
const KINDS = ['clue', 'fact', 'item', 'flag'];
const parseRef = (r) => { const m = /^([a-z]+):(-|\+)?([A-Za-z0-9_]+)$/.exec(String(r).trim().replace(/^!/, '')); return m ? { kind: m[1], sign: m[2] || '', id: m[3], neg: String(r).trim().startsWith('!') } : null; };
const asList = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const sortedKeys = (o) => Object.keys(o || {}).sort();

// ---------- state ----------
function initialState(c) {
  const facts = new Set(sortedKeys(c.facts).filter((f) => c.facts[f].initial));
  const items = new Map(sortedKeys(c.items).map((k) => [k, c.items[k].initial ?? 0]));
  return { clues: new Set(), facts, items, flags: new Set() };
}
const cloneState = (s) => ({ clues: new Set(s.clues), facts: new Set(s.facts), items: new Map(s.items), flags: new Set(s.flags) });
function holds(s, ref) {
  const p = parseRef(ref); if (!p) return false;
  const v = p.kind === 'clue' ? s.clues.has(p.id) : p.kind === 'fact' ? s.facts.has(p.id) : p.kind === 'item' ? (s.items.get(p.id) || 0) > 0 : p.kind === 'flag' ? s.flags.has(p.id) : false;
  return p.neg ? !v : v;
}
const holdsAll = (s, refs) => asList(refs).every((r) => holds(s, r));
// Apply an effect. monotone=true ignores removals (used for the reachability over-approximation).
function applyEffect(s, ref, monotone) {
  const p = parseRef(ref); if (!p) return false;
  const set = p.kind === 'clue' ? s.clues : p.kind === 'fact' ? s.facts : p.kind === 'flag' ? s.flags : null;
  if (set) { if (p.sign === '-') { if (monotone || !set.has(p.id)) return false; set.delete(p.id); return true; } if (set.has(p.id)) return false; set.add(p.id); return true; }
  if (p.kind === 'item') {
    const n = s.items.get(p.id) || 0;
    if (p.sign === '-') { if (monotone || n <= 0) return false; s.items.set(p.id, n - 1); return true; }
    if (monotone && n > 0) return false; s.items.set(p.id, n + 1); return true;
  }
  return false;
}

// ---------- dialogs ----------
const choiceOk = (s, ch) => holdsAll(s, ch.if) && (!ch.present || holds(s, ch.present));
function dialogInfo(d) { // static view: every reveal and fact effect in a dialog
  const reveals = new Set(), factEffects = new Set();
  for (const n of Object.values(d?.nodes || {})) {
    for (const r of asList(n.reveals)) { const p = parseRef(r); if (p?.kind === 'clue') reveals.add(p.id); }
    for (const e of [...asList(n.effects), ...asList(n.choices).flatMap((c) => asList(c.effects))]) { const p = parseRef(e); if (p?.kind === 'fact' && p.sign !== '-') factEffects.add(p.id); }
  }
  return { reveals, factEffects };
}
// Monotone exhaustive walk: every node reachable given the state (conditions checked, effects additive). Mutates s; returns changed.
function walkDialogMonotone(d, s) {
  let changed = false, again = true;
  while (again) {
    again = false; const seen = new Set(), q = [d.start];
    while (q.length) {
      const id = q.shift(); if (!id || id === 'end' || seen.has(id) || !d.nodes?.[id]) continue; seen.add(id);
      const n = d.nodes[id];
      if (n.if && !holdsAll(s, n.if)) continue;
      for (const r of asList(n.reveals)) if (applyEffect(s, r, true)) again = changed = true;
      for (const e of asList(n.effects)) if (applyEffect(s, e, true)) again = changed = true;
      if (n.next) q.push(n.next); if (n.press) q.push(n.press);
      for (const ch of asList(n.choices)) if (choiceOk(s, ch)) { for (const e of asList(ch.effects)) if (applyEffect(s, e, true)) again = changed = true; q.push(ch.next); }
    }
  }
  return changed;
}
// One concrete conversation chosen by rng. Mutates s; returns {nodes, gained}.
function walkDialogOnce(d, s, rng, pressP = 0.5) {
  let id = d.start, nodes = 0; const gained = [];
  while (id && id !== 'end' && d.nodes?.[id] && nodes < 200) {
    const n = d.nodes[id]; nodes++;
    if (n.if && !holdsAll(s, n.if)) break;
    for (const r of asList(n.reveals)) if (applyEffect(s, r, false)) gained.push(r);
    for (const e of asList(n.effects)) applyEffect(s, e, false);
    if (n.choices) {
      const open = asList(n.choices).filter((c) => choiceOk(s, c)); if (!open.length) break;
      const ch = open[Math.floor(rng() * open.length)];
      for (const e of asList(ch.effects)) applyEffect(s, e, false);
      id = ch.next;
    } else id = n.press && rng() < pressP ? n.press : n.next;
  }
  return { nodes, gained };
}

// ---------- model ----------
function model(c, dialogs) {
  const dlg = new Map(); for (const d of asList(dialogs)) if (d && d.id) dlg.set(d.id, d);
  const hasLocations = !!c.locations && Object.keys(c.locations).length > 0;
  const spotClues = new Map(sortedKeys(c.spots).map((s) => [s, new Set(c.spots[s].clues)]));
  const dialogClues = new Map(); // dialogId -> Set(clueId) declared by clue.source
  for (const cid of sortedKeys(c.clues)) for (const src of asList(c.clues[cid].source)) {
    const [k, id] = src.split(':');
    if (k === 'spot' && spotClues.has(id)) spotClues.get(id).add(cid);
    if (k === 'dialog') { if (!dialogClues.has(id)) dialogClues.set(id, new Set()); dialogClues.get(id).add(cid); }
  }
  const npcDialogs = (n) => asList(c.npcs?.[n]?.dialog);
  const start = c.start || sortedKeys(c.locations).find((l) => c.locations[l].start) || Object.keys(c.locations || {})[0] || null;
  return { c, dlg, hasLocations, spotClues, dialogClues, npcDialogs, start };
}
const locOpen = (m, s, loc) => holdsAll(s, m.c.gates?.locations?.[loc]);
const npcOpen = (m, s, npc) => holdsAll(s, m.c.gates?.npcs?.[npc]) && (!m.hasLocations || (m.c.locations[m.c.npcs[npc].location] && locOpen(m, s, m.c.npcs[npc].location)));
const spotOpen = (m, s, sp) => holdsAll(s, m.c.spots[sp].requires) && (!m.hasLocations || (m.c.locations[m.c.spots[sp].location] && locOpen(m, s, m.c.spots[sp].location)));
// Talking to an NPC: a supplied dialog is walked; a dialog that was not supplied yields the clues whose source names it.
function talkMonotone(m, s, npc) {
  let changed = false;
  for (const did of m.npcDialogs(npc)) {
    if (m.dlg.has(did)) changed = walkDialogMonotone(m.dlg.get(did), s) || changed;
    else for (const cid of m.dialogClues.get(did) || []) if (!s.clues.has(cid)) { s.clues.add(cid); changed = true; }
  }
  return changed;
}
function deduceAll(m, s) {
  let changed = false;
  for (const d of m.c.deductions) { const y = d.yields.slice(5); if (!s.facts.has(y) && holdsAll(s, d.requires)) { s.facts.add(y); changed = true; } }
  return changed;
}
// Least fixpoint of everything obtainable from state s (removals ignored). Mutates and returns s.
export function closure(m, s) {
  const npcs = sortedKeys(m.c.npcs), spots = sortedKeys(m.c.spots);
  // With no NPC model, dialog-sourced clues are taken as obtainable (nothing to gate them on).
  if (!npcs.length) for (const set of m.dialogClues.values()) for (const cid of set) s.clues.add(cid);
  let changed = true, guard = 0;
  while (changed && guard++ < 1000) {
    changed = false;
    for (const sp of spots) if (spotOpen(m, s, sp)) for (const cid of m.spotClues.get(sp)) if (!s.clues.has(cid)) { s.clues.add(cid); changed = true; }
    for (const n of npcs) if (npcOpen(m, s, n)) changed = talkMonotone(m, s, n) || changed;
    changed = deduceAll(m, s) || changed;
  }
  return s;
}

// ---------- routes ----------
const keyOf = (set) => set.join('|');
function minimize(sets) {
  const uniq = [...new Map(sets.map((x) => [keyOf(x), x])).values()].sort((a, b) => a.length - b.length || (keyOf(a) < keyOf(b) ? -1 : keyOf(a) > keyOf(b) ? 1 : 0));
  const out = [];
  for (const x of uniq) if (!out.some((y) => y.every((e) => x.includes(e)))) out.push(x);
  return out;
}
// derivations[fact] = minimal sets of base tokens (clue ids; dialog:<id> for facts set by dialog effects) that prove the fact.
export function routes(c, dialogs = []) {
  const der = {}; let truncated = [];
  for (const f of sortedKeys(c.facts)) der[f] = c.facts[f].initial ? [[]] : [];
  for (const d of asList(dialogs)) for (const f of dialogInfo(d).factEffects) if (der[f]) der[f] = minimize([...der[f], [`dialog:${d.id}`]]);
  const reqDer = (r) => { const p = parseRef(r); return p?.kind === 'clue' ? [[p.id]] : p?.kind === 'fact' ? der[p.id] || [] : []; };
  let changed = true, guard = 0;
  while (changed && guard++ < 200) {
    changed = false;
    for (const d of c.deductions) {
      const y = d.yields.slice(5); if (!der[y]) continue;
      let prod = [[]];
      for (const r of d.requires) { const opts = reqDer(r); const nx = []; for (const a of prod) for (const b of opts) nx.push([...new Set([...a, ...b])].sort()); prod = minimize(nx).slice(0, ROUTE_CAP * 4); if (!prod.length) break; }
      if (!prod.length) continue;
      let next = minimize([...der[y], ...prod]);
      if (next.length > ROUTE_CAP) { next = next.slice(0, ROUTE_CAP); if (!truncated.includes(y)) truncated.push(y); }
      if (keyOf(next.map(keyOf)) !== keyOf(der[y].map(keyOf))) { der[y] = next; changed = true; }
    }
  }
  return { derivations: der, truncated: truncated.sort() };
}

// ---------- validate ----------
function findCycles(c) {
  const adj = new Map(); for (const f of sortedKeys(c.facts)) adj.set(f, new Set());
  for (const d of c.deductions) { const y = d.yields.slice(5); for (const r of d.requires) { const p = parseRef(r); if (p?.kind === 'fact' && adj.has(p.id) && adj.has(y)) adj.get(p.id).add(y); } }
  const color = new Map(), stack = [], cycles = [], seen = new Set();
  const dfs = (u) => {
    color.set(u, 1); stack.push(u);
    for (const v of [...adj.get(u)].sort()) {
      if (color.get(v) === 1) { const cyc = stack.slice(stack.indexOf(v)); const k = [...cyc].sort().join('|'); if (!seen.has(k)) { seen.add(k); cycles.push([...cyc, v]); } }
      else if (!color.get(v)) dfs(v);
    }
    stack.pop(); color.set(u, 2);
  };
  for (const f of adj.keys()) if (!color.get(f)) dfs(f);
  return cycles;
}

export function gatingFacts(c) {
  const g = new Set();
  const add = (refs) => { for (const r of asList(refs)) { const p = parseRef(r); if (p?.kind === 'fact' && !c.facts?.[p.id]?.initial) g.add(p.id); } };
  for (const v of Object.values(c.gates?.locations || {})) add(v);
  for (const v of Object.values(c.gates?.npcs || {})) add(v);
  for (const a of c.accusations || []) add(a.requires);
  return [...g].sort();
}

export function validateCase(c, dialogs = []) {
  const errors = [], warnings = [];
  const E = (code, path, message) => errors.push({ code, path, message }), W = (code, path, message) => warnings.push({ code, path, message });
  for (const e of schemaValidate(SCHEMA, c)) E('SCHEMA', e.split(':')[0], e.slice(e.indexOf(':') + 2));
  if (errors.length) return { ok: false, errors, warnings };
  dialogs = asList(dialogs);
  const dlgIds = new Set(dialogs.map((d) => d?.id).filter(Boolean));
  for (const [i, d] of dialogs.entries()) if (!d || typeof d !== 'object' || !d.id || !d.nodes) E('BAD_DIALOG', `dialogs[${i}]`, 'dialog needs id and nodes');
  const has = { clue: (id) => !!c.clues[id], fact: (id) => !!c.facts[id], item: (id) => !!c.items?.[id], flag: () => true };
  const checkRef = (r, path) => { const p = parseRef(r); if (!p || !KINDS.includes(p.kind)) return E('BAD_REF', path, `malformed reference "${r}"`); if (!has[p.kind](p.id)) E('BAD_REF', path, `unknown ${p.kind} "${p.id}"`); };
  // ids
  const dedIds = new Set(); c.deductions.forEach((d, i) => { if (dedIds.has(d.id)) E('DUP_ID', `deductions[${i}].id`, `duplicate deduction id "${d.id}"`); dedIds.add(d.id); });
  const accIds = new Set(); c.accusations.forEach((a, i) => { if (accIds.has(a.id)) E('DUP_ID', `accusations[${i}].id`, `duplicate accusation id "${a.id}"`); accIds.add(a.id); });
  const clash = sortedKeys(c.clues).filter((k) => c.facts[k]); for (const k of clash) W('ID_CLASH', `clues.${k}`, `"${k}" is both a clue and a fact id`);
  // refs
  c.deductions.forEach((d, i) => {
    d.requires.forEach((r, j) => checkRef(r, `deductions[${i}].requires[${j}]`)); checkRef(d.yields, `deductions[${i}].yields`);
    if (c.facts[d.yields.slice(5)]?.initial) W('YIELDS_INITIAL', `deductions[${i}].yields`, `deduction yields "${d.yields}", which is already true at start`);
    if (d.requires.length < 2 || d.requires.length > 3) W('INPUT_COUNT', `deductions[${i}].requires`, `deductions should link 2-3 inputs (has ${d.requires.length})`);
    if (d.requires.includes(d.yields)) E('CYCLE', `deductions[${i}]`, `deduction "${d.id}" requires its own result`);
  });
  c.accusations.forEach((a, i) => a.requires.forEach((r, j) => checkRef(r, `accusations[${i}].requires[${j}]`)));
  if (!c.accusations.some((a) => a.correct)) E('NO_CORRECT_ACCUSATION', 'accusations', 'no accusation is marked correct');
  for (const [k, refs] of Object.entries(c.gates?.locations || {})) { if (c.locations && !c.locations[k]) E('BAD_REF', `gates.locations.${k}`, `unknown location "${k}"`); refs.forEach((r, j) => checkRef(r, `gates.locations.${k}[${j}]`)); }
  for (const [k, refs] of Object.entries(c.gates?.npcs || {})) { if (c.npcs && !c.npcs[k]) E('BAD_REF', `gates.npcs.${k}`, `unknown npc "${k}"`); refs.forEach((r, j) => checkRef(r, `gates.npcs.${k}[${j}]`)); }
  for (const [k, n] of Object.entries(c.npcs || {})) if (c.locations && !c.locations[n.location]) E('BAD_REF', `npcs.${k}.location`, `unknown location "${n.location}"`);
  for (const [k, sp] of Object.entries(c.spots || {})) {
    if (c.locations && !c.locations[sp.location]) E('BAD_REF', `spots.${k}.location`, `unknown location "${sp.location}"`);
    sp.clues.forEach((cid, j) => { if (!c.clues[cid]) E('BAD_REF', `spots.${k}.clues[${j}]`, `unknown clue "${cid}"`); });
    asList(sp.requires).forEach((r, j) => checkRef(r, `spots.${k}.requires[${j}]`));
  }
  if (c.start && c.locations && !c.locations[c.start]) E('BAD_REF', 'start', `unknown location "${c.start}"`);
  if (!c.locations || !Object.keys(c.locations).length) W('NO_LOCATIONS', 'locations', 'no locations: every spot and NPC is treated as reachable from the start');
  // dialogs: reveals and effects must name case ids
  for (const d of dialogs) for (const [nid, n] of Object.entries(d?.nodes || {})) {
    asList(n.reveals).forEach((r, j) => { const p = parseRef(r); if (p?.kind !== 'clue' || !c.clues[p.id]) E('UNKNOWN_CLUE', `dialog:${d.id}.nodes.${nid}.reveals[${j}]`, `reveals "${r}", not a clue in the case`); });
  }
  if (errors.length) return { ok: false, errors, warnings };

  // clue sources
  const m = model(c, dialogs);
  const revealedBy = new Map(); for (const d of dialogs) for (const cid of dialogInfo(d).reveals) { if (!revealedBy.has(cid)) revealedBy.set(cid, []); revealedBy.get(cid).push(d.id); }
  const sourcesOf = {};
  for (const cid of sortedKeys(c.clues)) {
    const srcs = new Set();
    for (const [sp, set] of m.spotClues) if (set.has(cid)) srcs.add(`spot:${sp}`);
    for (const did of revealedBy.get(cid) || []) srcs.add(`dialog:${did}`);
    for (const src of asList(c.clues[cid].source)) {
      const [k, id] = src.split(':');
      if (k === 'spot' && !c.spots?.[id]) E('BAD_REF', `clues.${cid}.source`, `source "${src}" names no clue spot in the case`);
      if (k === 'dialog') {
        if (dlgIds.has(id)) { if (!(revealedBy.get(cid) || []).includes(id)) E('SOURCE_MISMATCH', `clues.${cid}.source`, `dialog "${id}" was supplied but never reveals clue:${cid}`); }
        else { srcs.add(src); W('UNVERIFIED_SOURCE', `clues.${cid}.source`, `dialog "${id}" not supplied; source taken on trust`); }
      }
    }
    if (!srcs.size) E('ORPHAN_CLUE', `clues.${cid}`, `clue "${cid}" has no clue spot and no dialog reveals it`);
    sourcesOf[cid] = [...srcs].sort();
    if (c.npcs && Object.keys(c.npcs).length) for (const s of srcs) if (s.startsWith('dialog:') && !Object.keys(c.npcs).some((n) => m.npcDialogs(n).includes(s.slice(7)))) W('NO_SPEAKER', `clues.${cid}.source`, `no NPC carries ${s}`);
  }
  // cycles
  for (const cyc of findCycles(c)) E('CYCLE', 'deductions', `deduction cycle: ${cyc.map((f) => `fact:${f}`).join(' -> ')}`);
  // routes for gating facts
  const { derivations, truncated } = routes(c, dialogs);
  const gating = gatingFacts(c), routeReport = {};
  for (const f of gating) {
    const rs = derivations[f] || []; routeReport[f] = rs;
    if (rs.length === 0) E('NO_ROUTE', `facts.${f}`, `gating fact "${f}" cannot be derived by any deduction`);
    else if (rs.length < 2) E('SINGLE_ROUTE', `facts.${f}`, `gating fact "${f}" has only 1 independent route: {${rs[0].join(', ')}}; add a second deduction whose clue set is not a superset or subset of it`);
    else {
      const common = rs.reduce((acc, r) => acc.filter((x) => r.includes(x)), rs[0]);
      for (const x of common) if (!x.startsWith('dialog:') && (sourcesOf[x] || []).length < 2) W('BOTTLENECK_CLUE', `facts.${f}`, `every route to "${f}" needs clue "${x}", which has a single source (${(sourcesOf[x] || []).join(', ') || 'none'})`);
    }
  }
  for (const f of truncated) W('ROUTES_TRUNCATED', `facts.${f}`, `more than ${ROUTE_CAP} minimal routes; list truncated`);
  // reachability
  const reach = closure(m, initialState(c));
  const openLocs = sortedKeys(c.locations).filter((l) => locOpen(m, reach, l));
  for (const a of c.accusations) { const miss = a.requires.filter((r) => !holds(reach, r)); if (miss.length) E('UNREACHABLE_ACCUSATION', `accusations.${a.id}`, `accusation "${a.id}" can never be made; unreachable: ${miss.join(', ')}`); }
  for (const l of sortedKeys(c.locations)) if (!openLocs.includes(l)) W('UNREACHABLE_LOCATION', `locations.${l}`, `location "${l}" never opens`);
  for (const cid of sortedKeys(c.clues)) if (!reach.clues.has(cid) && sourcesOf[cid]?.length) W('UNREACHABLE_CLUE', `clues.${cid}`, `clue "${cid}" can never be obtained`);
  const used = new Set([...c.deductions.flatMap((d) => d.requires), ...c.accusations.flatMap((a) => a.requires), ...Object.values(c.gates?.locations || {}).flat(), ...Object.values(c.gates?.npcs || {}).flat()]);
  for (const cid of sortedKeys(c.clues)) if (!used.has(`clue:${cid}`)) W('UNUSED_CLUE', `clues.${cid}`, `clue "${cid}" feeds no deduction, accusation or gate`);
  const report = {
    gatingFacts: gating, routes: routeReport, sources: sourcesOf,
    reachable: { locations: openLocs, clues: [...reach.clues].sort(), facts: [...reach.facts].sort(), accusations: c.accusations.filter((a) => holdsAll(reach, a.requires)).map((a) => a.id) },
    counts: { clues: Object.keys(c.clues).length, facts: Object.keys(c.facts).length, deductions: c.deductions.length, accusations: c.accusations.length, locations: Object.keys(c.locations || {}).length, npcs: Object.keys(c.npcs || {}).length, spots: Object.keys(c.spots || {}).length, dialogs: dialogs.length },
  };
  return { ok: errors.length === 0, errors, warnings, report };
}

// ---------- simulate ----------
export function mulberry32(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function fnv(str) { let h1 = 0x811c9dc5, h2 = 0x01000193; for (let i = 0; i < str.length; i++) { const ch = str.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 16777619) >>> 0; h2 = Math.imul(h2 ^ ch, 2246822519) >>> 0; } return (h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')); }
const solvable = (m, s) => { const r = closure(m, cloneState(s)); return { ok: m.c.accusations.some((a) => a.correct && holdsAll(r, a.requires)), r }; };

function talkOnce(m, s, npc, rng) {
  const gained = [];
  for (const did of m.npcDialogs(npc)) {
    if (m.dlg.has(did)) gained.push(...walkDialogOnce(m.dlg.get(did), s, rng).gained);
    else for (const cid of m.dialogClues.get(did) || []) if (!s.clues.has(cid)) { s.clues.add(cid); gained.push(`clue:${cid}`); }
  }
  return gained;
}

function runOnce(m, seed, opts) {
  const c = m.c, rng = mulberry32(seed), s = initialState(c);
  let loc = m.start, steps = 0, composure = c.composure?.start ?? 3, wrongDeductions = 0, wrongAccusations = 0, composureZero = false;
  const visited = new Set(loc ? [loc] : []), examined = new Set(), talks = new Map(), tried = new Set(), trail = [], deadEnds = [];
  let reach = solvable(m, s);
  if (!reach.ok) return { seed, solved: false, steps: 0, softLock: { step: 0, action: null, reason: 'unsolvable_from_start' }, deadEnds, composure, trail };
  const here = (x) => !m.hasLocations || x === loc;
  while (steps < opts.maxSteps) {
    const acts = [];
    if (m.hasLocations) for (const l of sortedKeys(c.locations)) if (l !== loc && locOpen(m, s, l)) acts.push({ a: `move:${l}`, novel: !visited.has(l) });
    for (const sp of sortedKeys(c.spots)) if (here(c.spots[sp].location) && spotOpen(m, s, sp)) acts.push({ a: `examine:${sp}`, novel: !examined.has(sp) });
    for (const n of sortedKeys(c.npcs)) if (here(c.npcs[n].location) && npcOpen(m, s, n)) acts.push({ a: `talk:${n}`, novel: (talks.get(n) || 0) < opts.talkRepeats });
    for (const d of c.deductions) { const y = d.yields.slice(5); if (s.facts.has(y) || tried.has(`d:${d.id}`)) continue; const have = d.requires.filter((r) => holds(s, r)).length; if (have === d.requires.length) acts.push({ a: `deduce:${d.id}`, novel: true, sure: true }); else if (have >= d.requires.length - 1 && have > 0) acts.push({ a: `deduce:${d.id}`, novel: false }); }
    for (const a of c.accusations) if (!tried.has(`a:${a.id}`) && holdsAll(s, a.requires)) acts.push({ a: `accuse:${a.id}`, novel: true });
    if (!acts.length) return { seed, solved: false, steps, softLock: { step: steps, action: trail.at(-1) || null, reason: 'no_actions' }, deadEnds, composure, wrongDeductions, wrongAccusations, trail };
    const sure = acts.filter((x) => x.sure), novel = acts.filter((x) => x.novel);
    const pool = sure.length ? sure : novel.length && rng() < opts.focus ? novel : acts;
    const pick = pool[Math.floor(rng() * pool.length)].a; steps++; trail.push(pick);
    const [kind, id] = pick.split(':');
    const before = reach.r;
    if (kind === 'move') { loc = id; visited.add(id); }
    else if (kind === 'examine') { examined.add(id); for (const cid of m.spotClues.get(id)) s.clues.add(cid); }
    else if (kind === 'talk') { talks.set(id, (talks.get(id) || 0) + 1); talkOnce(m, s, id, rng); }
    else if (kind === 'deduce') { const d = c.deductions.find((x) => x.id === id); if (holdsAll(s, d.requires)) s.facts.add(d.yields.slice(5)); else { wrongDeductions++; composure = Math.max(0, composure - 1); tried.add(`d:${id}`); } }
    else if (kind === 'accuse') { const a = c.accusations.find((x) => x.id === id); tried.add(`a:${id}`); if (a.correct) return { seed, solved: true, steps, accusation: id, deadEnds, composure, wrongDeductions, wrongAccusations, trail }; wrongAccusations++; composure = Math.max(0, composure - 1); }
    if (composure === 0 && !composureZero) { composureZero = true; }
    // a failed deduction may be retried once the bot holds every input
    if (kind !== 'deduce') for (const t of [...tried]) if (t.startsWith('d:')) { const d = c.deductions.find((x) => x.id === t.slice(2)); if (holdsAll(s, d.requires)) tried.delete(t); }
    reach = solvable(m, s);
    const lost = [...before.clues].filter((x) => !reach.r.clues.has(x)).map((x) => `clue:${x}`).concat([...before.facts].filter((x) => !reach.r.facts.has(x)).map((x) => `fact:${x}`));
    if (lost.length) deadEnds.push({ step: steps, action: pick, lost: lost.sort() });
    if (!reach.ok) return { seed, solved: false, steps, softLock: { step: steps, action: pick, reason: 'solution_unreachable', lost }, deadEnds, composure, wrongDeductions, wrongAccusations, trail };
  }
  return { seed, solved: false, steps, timeout: true, deadEnds, composure, wrongDeductions, wrongAccusations, trail };
}

export function simulateCase(c, dialogs = [], { seeds = [1, 2, 3, 4, 5, 6, 7, 8], maxSteps = 400, focus = 0.85, talkRepeats = 2, full = false } = {}) {
  const v = validateCase(c, dialogs);
  if (v.errors.some((e) => ['SCHEMA', 'BAD_REF', 'DUP_ID', 'BAD_DIALOG', 'UNKNOWN_CLUE'].includes(e.code))) return { ok: false, errors: v.errors };
  const m = model(c, dialogs);
  const runs = seeds.map((sd) => runOnce(m, sd, { maxSteps, focus, talkRepeats }));
  const solved = runs.filter((r) => r.solved), steps = solved.map((r) => r.steps);
  const deMap = new Map();
  for (const r of runs) for (const d of r.deadEnds) { const k = `${d.action}|${d.lost.join(',')}`; if (!deMap.has(k)) deMap.set(k, { action: d.action, lost: d.lost, seeds: [] }); deMap.get(k).seeds.push(r.seed); }
  const out = {
    seeds: seeds.length, solved: solved.length, solveRate: seeds.length ? solved.length / seeds.length : 0,
    minSteps: steps.length ? Math.min(...steps) : null, maxSteps: steps.length ? Math.max(...steps) : null,
    meanSteps: steps.length ? +(steps.reduce((a, b) => a + b, 0) / steps.length).toFixed(2) : null,
    softLocks: runs.filter((r) => r.softLock).map((r) => ({ seed: r.seed, ...r.softLock })),
    timeouts: runs.filter((r) => r.timeout).map((r) => r.seed),
    deadEnds: [...deMap.values()].sort((a, b) => (a.action < b.action ? -1 : 1)),
    runs: runs.map(({ trail, deadEnds, ...r }) => ({ ...r, deadEnds: deadEnds.length, ...(full ? { trail } : {}) })),
    validation: { ok: v.ok, errors: v.errors.length, warnings: v.warnings.length },
  };
  out.hash = fnv(JSON.stringify(runs.map((r) => [r.seed, r.solved, r.steps, r.trail.join(',')])));
  return { ok: true, report: out };
}

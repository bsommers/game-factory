import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { buildRegistry } from '../factory-core/index.mjs';
import { riskOf } from '../factory-core/risk.mjs';
import * as D from '../factory-core/dialog/dialog.mjs';

// Golden vectors live in test/fixtures/dialog/. Regenerate after an intended change: UPDATE_GOLDEN=1 node --test test/dialog.test.mjs
const SCRATCH = process.env.FACTORY_TEST_TMP || (existsSync('/datanapps/claude-tmp') ? '/datanapps/claude-tmp' : tmpdir());
const tmp = () => mkdtempSync(join(existsSync(SCRATCH) ? SCRATCH : tmpdir(), 'fadialog-'));
const reg = buildRegistry(), call = (n, i) => reg.call(n, i);
const EX = new URL('../spec/v4/examples/dialog/', import.meta.url), GOLD = new URL('./fixtures/dialog/', import.meta.url);
const OKAFOR = JSON.parse(readFileSync(new URL('okafor_interview.dialog.json', EX), 'utf8'));
const CASE = JSON.parse(readFileSync(new URL('the_water_is_clean.case.json', EX), 'utf8'));
const clone = (x) => JSON.parse(JSON.stringify(x));
const golden = (name, actual) => {
  const url = new URL(name, GOLD), text = typeof actual === 'string' ? actual : JSON.stringify(actual, null, 2) + '\n';
  if (process.env.UPDATE_GOLDEN) writeFileSync(url, text);
  assert.equal(text, readFileSync(url, 'utf8'), `${name} drifted; if intended, UPDATE_GOLDEN=1`);
};
const FULL = { clues: ['metal_cup'], items: { coin: 1 }, facts: ['not_cholera'] };

test('registered names and risk classes', () => {
  const names = reg.list().map((c) => c.name);
  for (const n of ['dialog.validate', 'dialog.simulate', 'dialog.graph', 'dialog.export', 'dialog.import']) assert.ok(names.includes(n), n);
  assert.deepEqual(['validate', 'simulate', 'graph', 'export', 'import'].map((v) => riskOf(`dialog.${v}`)), ['read', 'read', 'read', 'write', 'write']);
});

test('golden: the Okafor example validates against the case', async () => {
  const r = await call('dialog.validate', { dialog: OKAFOR, case: CASE });
  assert.ok(r.ok); assert.equal(r.data.valid, true, JSON.stringify(r.data)); assert.equal(r.data.checkedAgainstCase, true);
  golden('validate.okafor.json', r.data);
  const byPath = await call('dialog.validate', { file: 'okafor_interview.dialog.json', case: 'the_water_is_clean.case.json', project: fileURLToPath(new URL('.', EX)) });
  assert.deepEqual(byPath.data, r.data);
});

test('golden: simulate from an empty and a full casebook', async () => {
  const empty = await call('dialog.simulate', { dialog: OKAFOR, case: CASE, maxPaths: 12 });
  assert.ok(empty.ok, JSON.stringify(empty));
  assert.deepEqual(empty.data.reachableReveals, ['clue:new_coins', 'clue:shabby_gentleman']);
  assert.deepEqual(empty.data.missingClues, []); assert.deepEqual(empty.data.deadEnds, []); assert.equal(empty.data.endReachable, true);
  assert.deepEqual(empty.data.unavailableChoices.map((c) => `${c.node}[${c.index}]`), ['c1[1]', 'c1[2]', 'c2[3]', 'c2[4]']);
  golden('simulate.okafor.empty.json', empty.data);
  const full = await call('dialog.simulate', { dialog: OKAFOR, ...FULL, maxPaths: 12 });
  assert.deepEqual(full.data.unavailableChoices, []); assert.deepEqual(full.data.unvisitedNodes, []);
  golden('simulate.okafor.full.json', full.data);
  const again = await call('dialog.simulate', { dialog: OKAFOR, ...FULL, maxPaths: 12 }); assert.deepEqual(again.data, full.data, 'deterministic');
});

test('golden: graph, CSV and PO', async () => {
  const g = await call('dialog.graph', { dialog: OKAFOR }); assert.ok(g.ok);
  assert.match(g.data.mermaid, /^flowchart TD\n/); assert.match(g.data.mermaid, /N_n_gent -\.->\|"press"\| N_n_gent_press/); assert.doesNotMatch(g.data.mermaid, /--> end\b/, 'end is a Mermaid keyword');
  golden('okafor.mmd', g.data.mermaid);
  const csv = await call('dialog.export', { dialog: OKAFOR, format: 'csv' }); assert.ok(csv.ok);
  assert.equal(csv.data.entries, 13 + 10 + 5); assert.equal(csv.data.voiceLines, 13 + 5); assert.ok(csv.data.keys.includes('okafor_interview.n_gent_press'));
  golden('okafor.csv', csv.data.content);
  golden('okafor.po', (await call('dialog.export', { dialog: OKAFOR, format: 'po', lang: 'fr' })).data.content);
});

// Seeded defects: each mutation must produce the matching error and nothing else breaks the validator.
const DEFECTS = [
  ['dangling next', (d) => { d.nodes.n_fear.next = 'ghost'; }, /n_fear\.next: dangling next -> 'ghost'/],
  ['dangling press', (d) => { d.nodes.n_gent.press = 'nowhere'; }, /n_gent\.press: dangling press -> 'nowhere'/],
  ['dangling choice next', (d) => { d.nodes.c2.choices[5].next = 'gone'; }, /c2\.choices\[5\]\.next: dangling next -> 'gone'/],
  ['dangling present', (d) => { d.nodes.n_gent.present['clue:metal_cup'] = 'void'; }, /n_gent\.present\.clue:metal_cup: dangling present -> 'void'/],
  ['unreachable node', (d) => { d.nodes.orphan = { speaker: 'okafor', text: 'Nobody hears this.', next: 'end' }; }, /nodes\.orphan: unreachable/],
  ['unknown clue (case)', (d) => { d.nodes.n_gent.reveals = ['clue:shabby_gentlman']; }, /n_gent\.reveals\[0\]: unknown clue 'shabby_gentlman'/],
  ['unknown fact (case)', (d) => { d.nodes.c2.choices[4].if = 'fact:not_colera'; }, /c2\.choices\[4\]\.if: unknown fact 'not_colera'/],
  ['unknown presented clue (case)', (d) => { d.nodes.c1.choices[2].present = 'clue:tin_cup'; }, /c1\.choices\[2\]\.present: unknown clue 'tin_cup'/],
  ['line over 200 chars', (d) => { d.nodes.n_fear.text = 'x'.repeat(201); }, /n_fear\.text: line is 201 characters/],
  ['choice over 200 chars', (d) => { d.nodes.c2.choices[0].text = 'y'.repeat(250); }, /c2\.choices\[0\]\.text: line is 250/],
  ['bark over 200 chars', (d) => { d.barks.idle.push('z'.repeat(201)); }, /barks\.idle\[3\]: line is 201/],
  ['choices and next', (d) => { d.nodes.c2.next = 'end'; }, /c2: node has both choices and next/],
  ['missing end (no next)', (d) => { delete d.nodes.n_bye.next; }, /n_bye: line has no next \(missing "next": "end"\)/],
  ['no path to end', (d) => { d.nodes.n_bye.next = 'c2'; }, /no reachable node leads to "end"/],
  ['unknown speaker', (d) => { d.nodes.n_fear.speaker = 'slade'; }, /n_fear\.speaker: unknown speaker 'slade'/],
  ['end used as node id', (d) => { d.nodes.end = { speaker: 'okafor', text: 'x', next: 'n1' }; }, /'end' is reserved/],
  ['missing start node', (d) => { d.start = 'n0'; }, /\$\.start: node 'n0' does not exist/],
];
for (const [name, mutate, re] of DEFECTS) {
  test(`seeded defect: ${name}`, async () => {
    const d = clone(OKAFOR); mutate(d);
    const r = await call('dialog.validate', { dialog: d, case: CASE }); assert.ok(r.ok);
    assert.equal(r.data.valid, false); assert.match(r.data.errors.join('\n'), re);
  });
}
test('seeded defect: schema errors (bad if grammar, bad effect, missing schema tag)', async () => {
  const d = clone(OKAFOR); d.nodes.c1.choices[1].if = 'has coin'; d.nodes.n1.effects = ['money:+1']; d.schema = 'dialog/v2';
  const r = await call('dialog.validate', { dialog: d }); assert.equal(r.data.valid, false);
  const s = r.data.schemaErrors.join('\n'); assert.match(s, /choices\[1\]\.if: does not match/); assert.match(s, /n1\.effects\[0\]: does not match/); assert.match(s, /\$\.schema: must equal/);
  assert.equal((await call('dialog.simulate', { dialog: d })).error.code, 'BAD_INPUT', 'simulate refuses invalid dialogs');
});
test('bad input: none or both sources, missing file, wrong case schema', async () => {
  assert.equal((await call('dialog.validate', {})).error.code, 'BAD_INPUT');
  assert.equal((await call('dialog.validate', { dialog: OKAFOR, file: 'x.json' })).error.code, 'BAD_INPUT');
  assert.equal((await call('dialog.validate', { file: 'nope.dialog.json', project: tmp() })).error.code, 'NOT_FOUND');
  assert.equal((await call('dialog.validate', { dialog: OKAFOR, case: { schema: 'level3d/v1' } })).error.code, 'BAD_INPUT');
});

test('simulate: seeded dead end, never-available choice and missing case clue', async () => {
  const d = clone(OKAFOR), c2 = d.nodes.c2.choices;
  Object.assign(c2[0], { if: '!flag:asked_gent', effects: ['flag:asked_gent'] }); c2[1].if = 'flag:never_set';
  Object.assign(c2[5], { text: 'Was it Slade?', if: 'flag:never_set' }); // the only exit is now gated shut: the hub dead-ends
  d.nodes.n_gent_press.if = 'flag:never_set'; // the press line is always skipped, so new_coins is never revealed
  const v = await call('dialog.validate', { dialog: d }); assert.equal(v.data.valid, true, JSON.stringify(v.data.errors));
  const r = await call('dialog.simulate', { dialog: d, case: CASE, maxPaths: 50 }); assert.ok(r.ok);
  assert.ok(r.data.deadEnds.some((x) => x.node === 'c2' && /no choice/.test(x.reason)), JSON.stringify(r.data.deadEnds));
  assert.deepEqual(r.data.unavailableChoices.filter((x) => x.node === 'c2').map((x) => x.index), [1, 3, 4, 5]);
  assert.deepEqual(r.data.missingClues, ['clue:new_coins']);
  assert.equal(r.data.endReachable, false);
  assert.ok(r.data.paths.some((p) => p.outcome === 'dead_end'));
  assert.ok(r.next[0].includes('dead ends'));
});

test('simulate: condition and effect grammar matches Casebook.check / apply_effect', () => {
  const s = D.makeState({ facts: ['a'], items: { coin: 1 } });
  assert.equal(D.check(s, ''), true); assert.equal(D.check(s, 'fact:a'), true); assert.equal(D.check(s, '!fact:a'), false);
  assert.equal(D.check(s, 'item:coin'), true); assert.equal(D.check(s, 'clue:x'), false); assert.equal(D.check(s, '!flag:f'), true);
  D.applyEffect(s, 'item:-coin'); D.applyEffect(s, 'item:-coin'); assert.equal(s.items.coin, 0, 'items floor at 0');
  D.applyEffect(s, 'fact:+b'); D.applyEffect(s, 'flag:f'); assert.equal(D.applyEffect(s, 'clue:x'), 'x');
  D.applyEffect(s, 'composure:-2'); D.applyEffect(s, 'composure:+9');
  assert.deepEqual([D.check(s, 'fact:b'), D.check(s, 'flag:f'), D.check(s, 'clue:x'), s.composure], [true, true, true, 5]);
});

test('simulate: present on a line node, press, skipped conditional line, maxPaths truncation', async () => {
  const d = { schema: 'dialog/v1', id: 't', speakers: { a: { name: 'A' } }, start: 'a1', nodes: {
    a1: { speaker: 'a', text: 'Hidden unless flagged.', if: 'flag:x', reveals: ['clue:hidden'], next: 'a2' },
    a2: { speaker: 'a', text: 'Claim.', press: 'a3', present: { 'clue:proof': 'a4' }, next: 'end' },
    a3: { speaker: 'a', text: 'Pressed.', reveals: ['clue:pressed'], next: 'end' },
    a4: { speaker: 'a', text: 'Caught out.', effects: ['fact:lied'], next: 'end' } } };
  const none = (await call('dialog.simulate', { dialog: d })).data;
  assert.deepEqual(none.reachableReveals, ['clue:pressed']); assert.deepEqual(none.unvisitedNodes, ['a4']);
  assert.deepEqual(none.paths.map((p) => p.steps.map((s) => s.action || s.node).join(' ')), ['skip next end', 'skip press next end']);
  const all = (await call('dialog.simulate', { dialog: d, flags: ['x'], clues: ['clue:proof'] })).data;
  assert.deepEqual(all.reachableReveals, ['clue:hidden', 'clue:pressed']); assert.deepEqual(all.factsSet, ['fact:lied']); assert.equal(all.pathCount, 3);
  const one = (await call('dialog.simulate', { dialog: d, flags: ['x'], clues: ['proof'], maxPaths: 1 })).data;
  assert.equal(one.pathCount, 1); assert.equal(one.pathsTruncated, true);
});

test('export/import CSV round trip: applied, stale, unknown and untranslated keys; writes only inside the project', async () => {
  const dir = tmp(); writeFileSync(join(dir, 'okafor.dialog.json'), JSON.stringify(OKAFOR));
  const ex = await call('dialog.export', { file: 'okafor.dialog.json', project: dir, format: 'csv', out: 'loc/okafor.csv' }); assert.ok(ex.ok); assert.equal(ex.data.file, 'loc/okafor.csv');
  assert.equal((await call('dialog.export', { file: 'okafor.dialog.json', project: dir, format: 'csv', out: 'loc/okafor.csv' })).error.code, 'EXISTS');
  assert.equal((await call('dialog.export', { file: 'okafor.dialog.json', project: dir, format: 'csv', out: '../escape.csv' })).error.code, 'BAD_INPUT');
  const rows = D.parseCsv(readFileSync(join(dir, 'loc/okafor.csv'), 'utf8'));
  assert.equal(rows.length, 28); assert.deepEqual(Object.keys(rows[0]), D.CSV_COLUMNS);
  const fr = { 'okafor_interview.n1': 'Vous n\'êtes pas de la police, et vous ne buvez pas. Alors, qui êtes-vous ?', 'okafor_interview.c1.0': 'Une amie de la sœur de M. Pell, "Annie".', 'okafor_interview.barks.idle.1': 'La pompe est fermée, ma belle.' };
  for (const r of rows) if (fr[r.key]) r.translation = fr[r.key];
  rows.find((r) => r.key === 'okafor_interview.n_bye').text = 'An older source line.'; rows.find((r) => r.key === 'okafor_interview.n_bye').translation = 'Prenez garde.';
  rows.push({ key: 'okafor_interview.zz', translation: 'orphan' });
  const csv = [D.CSV_COLUMNS.join(','), ...rows.map((r) => D.CSV_COLUMNS.map((c) => { const s = String(r[c] ?? ''); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; }).join(','))].join('\r\n');
  const im = await call('dialog.import', { file: 'okafor.dialog.json', project: dir, format: 'csv', table: csv, out: 'okafor.fr.dialog.json' });
  assert.ok(im.ok, JSON.stringify(im.error)); assert.equal(im.data.applied, 4); assert.deepEqual(im.data.stale, ['okafor_interview.n_bye']); assert.deepEqual(im.data.unknownKeys, ['okafor_interview.zz']);
  assert.equal(im.data.untranslated.length, 28 - 4);
  const merged = JSON.parse(readFileSync(join(dir, 'okafor.fr.dialog.json'), 'utf8'));
  assert.equal(merged.nodes.c1.choices[0].text, fr['okafor_interview.c1.0']); assert.equal(merged.barks.idle[1], fr['okafor_interview.barks.idle.1']);
  assert.equal((await call('dialog.validate', { dialog: merged })).data.valid, true);
  const long = `key,translation\nokafor_interview.n1,${'w'.repeat(201)}\n`;
  const tooLong = await call('dialog.import', { dialog: OKAFOR, format: 'csv', table: long, out: 'x.json', project: dir });
  assert.equal(tooLong.error.code, 'BAD_INPUT'); assert.match(tooLong.error.details.errors.join(), /n1\.text: line is 201/); assert.equal(existsSync(join(dir, 'x.json')), false);
});

test('export/import PO round trip with quotes, backslashes and newlines', async () => {
  const po = (await call('dialog.export', { dialog: OKAFOR, format: 'po' })).data.content;
  const tr = 'Il a dit "non",\npuis \\ rien.';
  const filled = po.replace('msgctxt "okafor_interview.n_fear"\nmsgid "Frightened? He kept a hand on his satchel all night, like it held the Crown jewels."\nmsgstr ""', `msgctxt "okafor_interview.n_fear"\nmsgid "Frightened? He kept a hand on his satchel all night, like it held the Crown jewels."\nmsgstr ""\n"${tr.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`);
  assert.notEqual(filled, po);
  const r = await call('dialog.import', { dialog: OKAFOR, format: 'po', table: filled }); assert.ok(r.ok, JSON.stringify(r.error));
  assert.equal(r.data.applied, 1); assert.deepEqual(r.data.stale, []); assert.equal(r.data.dialog.nodes.n_fear.text, tr);
  assert.equal(D.parsePo(po).length, 28);
  assert.equal((await call('dialog.import', { dialog: OKAFOR, format: 'po', table: 'garbage line' })).error.code, 'BAD_INPUT');
  assert.equal((await call('dialog.import', { dialog: OKAFOR, format: 'csv', table: 'a,b\n1,2' })).error.code, 'BAD_INPUT', 'CSV needs a key column');
});

test('golden: replay vectors (shared with the Godot DialogRunner tests) reproduce reveals and final casebook state', () => {
  const v = JSON.parse(readFileSync(new URL('okafor.replay.json', GOLD), 'utf8'));
  assert.equal(v.dialog, OKAFOR.id); assert.ok(v.paths.length >= 10);
  for (const p of v.paths) {
    const r = D.replay(OKAFOR, p.init, p.actions);
    assert.equal(r.ended, true); assert.deepEqual(r.nodes, p.nodes); assert.deepEqual(r.reveals, p.reveals); assert.deepEqual(r.state, p.final);
  }
  assert.throws(() => D.replay(OKAFOR, {}, ['next', 'choice:1']), /not available at c1/, 'coin choice is hidden without a coin');
});

test('case formats: clue map with a source list, initial facts, case-id mismatch warning', async () => {
  const kase = { schema: 'mystery/v1', id: 'other_case', clues: { shabby_gentleman: { source: 'dialog:okafor_interview' }, new_coins: { source: ['spot:bar', 'dialog:okafor_interview'] }, metal_cup: { source: 'spot:cup' }, ghost: { source: ['dialog:okafor_interview'] } },
    facts: { not_cholera: { initial: true } } };
  assert.deepEqual(D.caseDialogClues(kase, 'okafor_interview'), ['clue:ghost', 'clue:new_coins', 'clue:shabby_gentleman']);
  const v = await call('dialog.validate', { dialog: OKAFOR, case: kase }); assert.equal(v.data.valid, true); assert.match(v.data.warnings.join(), /names case 'the_water_is_clean' but was checked against 'other_case'/);
  const s = await call('dialog.simulate', { dialog: OKAFOR, case: kase, maxPaths: 1 });
  assert.deepEqual(s.data.start.facts, ['not_cholera']); assert.deepEqual(s.data.missingClues, ['clue:ghost']);
});

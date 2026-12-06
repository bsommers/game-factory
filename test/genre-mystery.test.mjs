// --genre mystery-action-3d: the first Godot genre (descriptor templates/genres/mystery-action-3d/genre.json, engine godot).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, readFileSync, readdirSync, statSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { buildRegistry } from '../factory-core/index.mjs';
import { GENRES, GENRE_IDS, loadGenreDescriptors } from '../factory-core/languages/scaffold.mjs';
import { godotSkip } from './helpers/godot-gate.mjs';

const reg = buildRegistry();
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OVERLAY = join(ROOT, 'templates/genres/mystery-action-3d');
const root = mkdtempSync(join(process.env.FACTORY_TEST_TMP || tmpdir(), 'genre-mystery-'));
process.on('exit', () => rmSync(root, { recursive: true, force: true }));
const walk = (d) => readdirSync(d).flatMap((n) => statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]);
const json = (p) => JSON.parse(readFileSync(p, 'utf8'));

test('genre descriptor: mystery-action-3d is a godot genre; built-in web genres stay web', () => {
  const d = loadGenreDescriptors();
  assert.equal(d['mystery-action-3d'].engine, 'godot');
  assert.equal(GENRES['mystery-action-3d'].style, 'victorian-gaslight');
  assert.equal(GENRES['mystery-action-3d'].skill, 'make-mystery-action-3d');
  assert.ok(existsSync(join(ROOT, GENRES['mystery-action-3d'].doc)));
  for (const id of ['brawler-2.5d', 'fighter-2.5d']) assert.equal(GENRES[id].engine, 'web', id);
  assert.ok(GENRE_IDS.includes('mystery-action-3d'));
  const schema = reg.list().find((c) => c.name === 'project.new').inputSchema;
  assert.ok(schema.properties.genre.enum.includes('mystery-action-3d'));
  const help = spawnSync(process.execPath, [join(ROOT, 'bin/factory.mjs'), '--help'], { encoding: 'utf8' });
  assert.match(help.stdout, /--genre mystery-action-3d/);
});

test('godot genre rejects web/lang and web-only options, leaving no directory', async () => {
  for (const extra of [{ web: true }, { lang: 'js' }, { lang: 'rust' }, { solo: true }, { menu: 'none' }, { with: 'kits=art' }]) {
    const dir = join(root, 'bad-' + Object.keys(extra)[0]);
    const r = await reg.call('project.new', { dir, genre: 'mystery-action-3d', ...extra });
    assert.equal(r.ok, false, JSON.stringify(extra)); assert.equal(r.error.code, 'BAD_INPUT', JSON.stringify(extra));
    assert.equal(existsSync(dir), false, JSON.stringify(extra));
  }
});

test('--genre mystery-action-3d scaffolds godot-action3d + the overlay in game/, tools/docs at the root, autoload and style', async () => {
  const dir = join(root, 'case');
  const r = await reg.call('project.new', { dir, title: 'Fog Test', genre: 'mystery-action-3d' });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.equal(r.data.kind, 'godot'); assert.equal(r.data.genre, 'mystery-action-3d');
  // godot-project layout: the Godot project lives in game/ (tools/run_tests.sh, shot.sh, godot.sh use --path game)
  assert.ok(existsSync(join(dir, 'game/project.godot')), 'game/project.godot');
  assert.equal(existsSync(join(dir, 'project.godot')), false, 'no project.godot at the repo root');
  const game = join(dir, 'game');
  // every overlay file except the descriptor lands in game/, byte-identical
  for (const f of walk(OVERLAY)) {
    const rel = relative(OVERLAY, f);
    if (rel === 'genre.json') { assert.equal(existsSync(join(game, rel)), false, 'descriptor must not be copied'); continue; }
    assert.ok(existsSync(join(game, rel)), rel);
    assert.deepEqual(readFileSync(join(game, rel)), readFileSync(f), rel);
  }
  // base Godot template is in game/, minus the factory-only parity suites (they read the factory's spec/v4/parity)
  for (const f of ['scripts/player.gd', 'scenes/main.tscn', 'tests/run_all.gd', 'tests/test_base.gd', 'tests/locomotion/test_core.gd', 'tests/level/test_level_loader.gd', 'scripts/locomotion/locomotion_core.gd']) assert.ok(existsSync(join(game, f)), f);
  for (const f of GENRES['mystery-action-3d'].exclude) assert.equal(existsSync(join(game, f)), false, `excluded ${f}`);
  assert.equal(readFileSync(join(game, 'tests/run_all.gd'), 'utf8'), readFileSync(join(OVERLAY, 'tests/run_all.gd'), 'utf8'), 'genre run_all.gd wins');
  for (const f of ['tools/run_tests.sh', 'tools/godot.sh', 'tools/install_godot.sh', 'docs/GENRE.md', 'docs/swarm/SWARM.md', 'config/style.json', 'README.md', '.gitignore', '.git']) assert.ok(existsSync(join(dir, f)), f);
  assert.match(readFileSync(join(dir, 'tools/run_tests.sh'), 'utf8'), /--path "\$ROOT\/game"/);
  assert.equal(readFileSync(join(dir, 'docs/GENRE.md'), 'utf8'), readFileSync(join(ROOT, 'docs/GENRE-MYSTERY-ACTION-3D.md'), 'utf8'));
  const proj = readFileSync(join(game, 'project.godot'), 'utf8');
  assert.match(proj, /config\/name="Fog Test"/); assert.doesNotMatch(proj, /__NAME__/);
  assert.match(proj, /\n\[autoload\]\n\nCasebook="\*res:\/\/scripts\/investigation\/casebook\.gd"\n$/);
  const cfg = json(join(dir, 'factory.config.json'));
  assert.equal(cfg.genre, 'mystery-action-3d'); assert.equal(cfg.engine, 'godot'); assert.equal(cfg.style.id, 'victorian-gaslight');
  assert.equal(json(join(dir, 'config/style.json')).id, 'victorian-gaslight');
  assert.ok(!existsSync(join(dir, 'package.json')) && !existsSync(join(dir, 'index.html')), 'no web files');
  for (const s of GENRES['mystery-action-3d'].exclude) assert.ok(existsSync(join(ROOT, 'templates/godot-action3d', s)), `stale exclude ${s}`);
  assert.ok(r.next.some((n) => /make-mystery-action-3d/.test(n)));
});

test('overlay data files parse and match their formats', () => {
  const look = json(join(OVERLAY, 'data/look/victorian-gaslight.json'));
  assert.equal(look.schema, 'look/v1');
  assert.equal(look.volumetric_fog.density, 0.035); assert.equal(look.volumetric_fog.anisotropy, 0.6); assert.equal(look.volumetric_fog.length, 64);
  assert.equal(look.glow.intensity, 0.9); assert.equal(look.glow.hdr_threshold, 0.9); assert.equal(look.tonemap.mode, 'agx'); assert.equal(look.tonemap.white, 6);
  for (const k of ['ssr', 'ssao', 'sdfgi']) assert.equal(look[k].enabled, true, k);

  const kase = json(join(OVERLAY, 'data/cases/demo_case.json'));
  assert.equal(kase.schema, 'mystery/v1');
  assert.equal(Object.keys(kase.clues).length, 4); assert.equal(kase.deductions.length, 2); assert.equal(kase.accusations.length, 1);
  const known = (ref) => { const [k, id] = ref.split(':'); return (k === 'clue' ? kase.clues : kase.facts)[id] !== undefined; };
  for (const d of kase.deductions) { assert.ok(d.requires.every(known), d.id); assert.ok(known(d.yields), d.id); }
  for (const a of kase.accusations) assert.ok(a.requires.every(known), a.id);

  const dlg = json(join(OVERLAY, 'data/dialog/demo.dialog.json'));
  assert.equal(dlg.schema, 'dialog/v1'); assert.ok(dlg.nodes[dlg.start]);
  const targets = Object.values(dlg.nodes).flatMap((n) => [n.next, n.press, ...(n.choices || []).map((c) => c.next)]).filter(Boolean);
  for (const t of targets) assert.ok(t === 'end' || dlg.nodes[t], `dangling next ${t}`);
  for (const n of Object.values(dlg.nodes)) {
    if (n.text) assert.ok(n.text.length < 200 && dlg.speakers[n.speaker], n.text);
    for (const c of n.reveals || []) assert.ok(known(c), c);
  }
});

test('demo scene: gas lamps at 2000 K with volumetric fog energy, a FogVolume, a player spawn, the look applier', () => {
  const s = readFileSync(join(OVERLAY, 'scenes/district_demo.tscn'), 'utf8');
  assert.match(s, /^\[gd_scene load_steps=\d+ format=3\]/);
  assert.equal((s.match(/type="OmniLight3D"/g) || []).length, 2);
  assert.equal((s.match(/light_temperature = 2000\.0/g) || []).length, 2);
  assert.equal((s.match(/light_volumetric_fog_energy = 2\.5/g) || []).length, 2);
  for (const re of [/type="FogVolume"/, /name="PlayerSpawn" type="Marker3D"/, /type="WorldEnvironment"/, /path="res:\/\/scripts\/look\/look_apply\.gd"/, /volumetric_fog_enabled = true/]) assert.match(s, re);
  // every res:// path the scene or scripts name exists in the overlay
  for (const m of s.matchAll(/res:\/\/([^"]+)/g)) assert.ok(existsSync(join(OVERLAY, m[1])), m[1]);
  const ids = [...s.matchAll(/(?:Sub|Ext)Resource\("([^"]+)"\)/g)].map((m) => m[1]);
  for (const id of ids) assert.match(s, new RegExp(`id="${id}"`), id);
});

test('GDScript stubs expose the casebook API and the look keys', () => {
  const cb = readFileSync(join(OVERLAY, 'scripts/investigation/casebook.gd'), 'utf8');
  assert.match(cb, /^extends Node/m); assert.doesNotMatch(cb, /^class_name/m);
  for (const f of ['add_clue', 'has_clue', 'add_fact', 'has_fact', 'check', 'apply', 'load_case', 'try_deduce', 'can_accuse']) assert.match(cb, new RegExp(`^func ${f}\\(`, 'm'), f);
  for (const sig of ['clue_added', 'fact_added', 'deduction_made']) assert.match(cb, new RegExp(`^signal ${sig}\\(`, 'm'), sig);
  const la = readFileSync(join(OVERLAY, 'scripts/look/look_apply.gd'), 'utf8');
  assert.match(la, /^extends WorldEnvironment/m);
  for (const p of ['volumetric_fog_enabled', 'volumetric_fog_anisotropy', 'glow_enabled', 'glow_hdr_threshold', 'tonemap_mode', 'ssr_enabled', 'ssao_enabled', 'sdfgi_enabled']) assert.match(la, new RegExp(`env\\.${p} =`), p);
  assert.doesNotMatch(cb + la, /^ {2,}\S/m, 'GDScript here is tab-indented');
});

const det = await reg.call('godot.detect', {});
test('scaffolded game: tools/run_tests.sh runs the genre suites green under Godot (incl. district_demo load)', { skip: godotSkip(det.data.installed, 'genre-mystery.test.mjs') }, async () => {
  const dir = join(root, 'headless');
  assert.equal((await reg.call('project.new', { dir, title: 'Headless', genre: 'mystery-action-3d' })).ok, true);
  const run = spawnSync('sh', [join(dir, 'tools/run_tests.sh')], { encoding: 'utf8', timeout: 600000, env: { ...process.env, GODOT_BIN: det.data.path } });
  const out = run.stdout + run.stderr;
  assert.equal(run.status, 0, out.slice(-3000));
  assert.match(out, /PASS investigation\/test_mystery\.gd::test_district_demo_loads/);
  assert.match(out, /PASS investigation\/test_mystery\.gd::test_demo_case_is_solvable/);
  assert.match(out, /RESULT \d+ passed, 0 failed/);
});

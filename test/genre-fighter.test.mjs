// --genre fighter-2.5d: the overlay scaffolds a playable 2.5D versus fighter (fighter2d + fighter-cpu, pose-lib poses on vendored three.js,
// two procedural GLB mannequins) that passes its own tests (incl. the headless posed-body checks) and botplay on every ladder match.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, existsSync, readFileSync, rmSync, statSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { buildRegistry } from '../factory-core/index.mjs';
import { GENRES } from '../factory-core/languages/scaffold.mjs';

const FACT = fileURLToPath(new URL('..', import.meta.url));
const OVERLAY = join(FACT, 'templates/genres/fighter-2.5d');
const reg = buildRegistry();
const root = mkdtempSync(join(tmpdir(), 'genre-fighter-'));
process.on('exit', () => rmSync(root, { recursive: true, force: true }));

test('GENRES lists fighter-2.5d with its libs, kits, style, doc, skill and the pose-lib copy; CLI help mentions it', () => {
  const g = GENRES['fighter-2.5d'];
  assert.ok(g, 'genre entry');
  assert.deepEqual(g.libs, ['fighter2d', 'fighter-cpu']);
  for (const k of ['audio', 'fx']) assert.ok(g.kits.includes(k), k);
  assert.equal(g.style, 'fighter-2.5d'); assert.equal(g.doc, 'docs/GENRE-FIGHTER-25D.md'); assert.equal(g.skill, 'make-versus-fighter');
  assert.ok(existsSync(join(FACT, g.doc)));
  for (const [from] of g.copy) assert.ok(existsSync(join(FACT, from)), from);
  const schema = reg.list().find((c) => c.name === 'project.new').inputSchema;
  assert.ok(schema.properties.genre.enum.includes('fighter-2.5d'));
  const help = spawnSync(process.execPath, [join(FACT, 'bin/factory.mjs'), '--help'], { encoding: 'utf8' });
  assert.match(help.stdout, /--genre fighter-2\.5d/);
});

test('overlay is original and self-contained: no names from the reference game, three.js vendored with its licence and import map', () => {
  const deny = /mams|ned the|cujo|kujo|colby|pete\b|melanie|bunny|jesse|fatniss|toilet|tripper|ferret|pharma/i;
  const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'vendor' ? [] : walk(join(d, e.name))) : [join(d, e.name)]));
  for (const f of walk(OVERLAY).filter((p) => /\.(js|mjs|json|html|css)$/.test(p))) assert.doesNotMatch(readFileSync(f, 'utf8'), deny, relative(OVERLAY, f));
  assert.match(readFileSync(join(OVERLAY, 'vendor/three/LICENSE'), 'utf8'), /MIT License/);
  const html = readFileSync(join(OVERLAY, 'index.html'), 'utf8');
  assert.match(html, /"three": "\.\/vendor\/three\/build\/three\.module\.js"/); assert.match(html, /"three\/addons\/": "\.\/vendor\/three\/examples\/jsm\/"/);
  for (const f of ['build/three.module.js', 'build/three.core.js', 'examples/jsm/loaders/GLTFLoader.js', 'examples/jsm/utils/SkeletonUtils.js', 'examples/jsm/utils/BufferGeometryUtils.js']) assert.ok(existsSync(join(OVERLAY, 'vendor/three', f)), f);
  for (const id of ['red', 'blue']) assert.ok(statSync(join(OVERLAY, `assets/models/${id}.glb`)).size < 500 * 1024, `${id}.glb < 500 KB`);
});

test('build-character-glb: spec "detail" shrinks the mesh (the overlay GLBs rely on it)', () => {
  const loader = pathToFileURL(join(FACT, 'tools/web/3d/three-node-loader.mjs')).href;
  const env = { ...process.env, THREE_VENDOR: join(OVERLAY, 'vendor/three') };
  const tris = (detail) => {
    const src = `import { buildCharacter } from ${JSON.stringify(pathToFileURL(join(FACT, 'tools/web/3d/build-character-glb.mjs')).href)};
      const ch = buildCharacter({ name: 'T', species: 'human', detail: ${detail} }); console.log(ch.primitives.reduce((s, p) => s + p.idx.length / 3, 0), ch.bones.length);`;
    const r = spawnSync(process.execPath, ['--import', loader, '--input-type=module', '-e', src], { encoding: 'utf8', env });
    assert.equal(r.status, 0, r.stderr); return r.stdout.trim().split(' ').map(Number);
  };
  const [full, bonesA] = tris(1), [lean, bonesB] = tris(0.45);
  assert.ok(lean < full * 0.5, `detail 0.45: ${lean} tris vs ${full}`); assert.equal(bonesA, bonesB);
});

test('--genre fighter-2.5d scaffolds a playable fighter that passes its own tests and botplay on every ladder match, style applied', async () => {
  const dir = join(root, 'fight');
  const r = await reg.call('project.new', { dir, title: 'Fight Test', web: true, solo: true, genre: 'fighter-2.5d' });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  assert.match(r.next.join(' '), /make-versus-fighter/);
  for (const f of ['src/lib/fighter2d.js', 'src/lib/fighter-cpu.js', 'src/sim/game.js', 'src/sim/autopilot.js', 'src/data/roster.js', 'src/data/ladder.js', 'src/levels/level01.json',
    'src/levels/level02.json', 'src/levels/level.js', 'src/render/view.js', 'src/render/fighter-view.js', 'src/render/pose/poser.js', 'src/ui/hud.js', 'src/input/input.js', 'src/audio/sfx.js',
    'src/kits/audio-kit/index.js', 'vendor/three/build/three.module.js', 'vendor/three/LICENSE', 'assets/models/manifest.json', 'assets/models/red.glb', 'assets/models/blue.glb',
    'assets/models/specs/red.json', 'scripts/build-models.mjs', 'fighter.css', 'docs/GENRE.md', 'config/style.json', 'test/lib/fighter2d.test.mjs', 'test/render/view.test.mjs',
    'tools/3d/build-character-glb.mjs', 'tools/fighter-balance.mjs', 'docs/screens/genre-fighter-25d.png']) assert.ok(existsSync(join(dir, f)), f);
  for (const f of ['bones.js', 'library.js', 'poser.js']) assert.equal(readFileSync(join(dir, 'src/render/pose', f), 'utf8'), readFileSync(join(FACT, 'tools/web/3d/pose-lib', f), 'utf8'), `pose/${f} = pose-lib`);
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  assert.equal(pkg.game.genre, 'fighter-2.5d'); assert.equal(pkg.scripts.models, 'node scripts/build-models.mjs');
  assert.equal(JSON.parse(readFileSync(join(dir, 'factory.config.json'), 'utf8')).style.id, 'fighter-2.5d');
  for (const f of ['src/main.js', 'index.html']) assert.doesNotMatch(readFileSync(join(dir, f), 'utf8'), /__NAME__/, f);
  assert.match(readFileSync(join(dir, 'index.html'), 'utf8'), /<title>Fight Test<\/title>[\s\S]*importmap[\s\S]*viewport-fit=cover|viewport-fit=cover[\s\S]*<title>Fight Test<\/title>[\s\S]*importmap/);
  assert.match(readFileSync(join(dir, 'src/main.js'), 'utf8'), /installResponsive\(/);
  const t = spawnSync(process.execPath, ['scripts/test.mjs'], { cwd: dir, encoding: 'utf8', timeout: 600000 });
  assert.equal(t.status, 0, (t.stdout + t.stderr).slice(-2500));
  assert.doesNotMatch(t.stdout, /# skipped [1-9]|ℹ skipped [1-9]/, 'the posed-view checks ran (tools/3d + vendor/three present)');
  for (const lv of ['level01', 'level02']) {
    const b = spawnSync(process.execPath, ['tools/botplay.mjs', '--level', lv, '--seeds', '1,2,3,4,5'], { cwd: dir, encoding: 'utf8' });
    assert.equal(b.status, 0, b.stdout + b.stderr); assert.match(b.stdout, /cleared [45]\/5/);
  }
  const m = spawnSync(process.execPath, ['scripts/build-models.mjs', 'red'], { cwd: dir, encoding: 'utf8' });
  assert.equal(m.status, 0, m.stdout + m.stderr); assert.match(m.stdout, /red\.glb: \d+ bytes/);
});

test('--genre fighter-2.5d with --menu none strips the menu and starts the first match at once', async () => {
  const dir = join(root, 'nomenu');
  const r = await reg.call('project.new', { dir, title: 'No Menu', web: true, solo: true, genre: 'fighter-2.5d', menu: 'none' });
  assert.equal(r.ok, true, JSON.stringify(r.error));
  const m = readFileSync(join(dir, 'src/main.js'), 'utf8');
  assert.doesNotMatch(m, /createStartMenu|startAttract\(\);\n  menu\.open/); assert.match(m, /^ {2}startGame\(\{ levelId: DEFAULT_LEVEL\.id \}\);/m);
  const c = spawnSync(process.execPath, ['tools/check-imports.mjs'], { cwd: dir, encoding: 'utf8' });
  assert.equal(c.status, 0, c.stdout);
});

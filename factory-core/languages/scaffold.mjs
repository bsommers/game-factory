// Template scaffolder: generic langs (go/rust/python), web (js), and Godot (gdscript).
// Literal __NAME__/__SLUG__/__FACTORY__ fill only — never sed/regex built from user input (RN-02 / RN-10).
import {
  cpSync, mkdirSync, readdirSync, readFileSync, writeFileSync, renameSync, existsSync,
  rmSync, unlinkSync, chmodSync, statSync,
} from 'node:fs';
import { fileURLToPath } from 'node:url';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { syncModules, CORE_LIBS } from '../webtools/modules.mjs';

const FACT = resolve(fileURLToPath(new URL('../..', import.meta.url)));
// Docs written into a game repo name the factory relative to the game, never by absolute path (games get published).
export const factRef = (dir, fact) => relative(resolve(dir), resolve(fact)) || '.';
export const slugify = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'game';
const isText = (buf) => !buf.subarray(0, 8000).includes(0);
const KIT_NAMES = ['art', 'character', 'audio', 'fx', 'docs', 'raytrace'];
const kitDir = (k) => `${k}-kit`;

function walk(dir, fn) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, fn); else fn(p);
  }
}

/** Literal placeholder fill. Never builds a regex from user strings. */
export function fillText(text, { name, slug, factory = '', agents = false, solo = false } = {}) {
  const s = slug ?? slugify(name ?? '');
  let out = String(text).split('__NAME__').join(name ?? '').split('__SLUG__').join(s).split('__FACTORY__').join(factory);
  if (agents) {
    const lines = out.split('\n');
    out = (solo
      ? lines.filter((l) => !l.includes('<!-- swarm -->'))
      : lines.map((l) => l.replace(/ *<!-- swarm -->/g, ''))
    ).join('\n');
  }
  return out;
}

function fillFile(path, opts) {
  writeFileSync(path, fillText(readFileSync(path, 'utf8'), opts));
}

function fillFiles(paths, opts) {
  for (const p of paths) if (existsSync(p) && statSync(p).isFile()) fillFile(p, opts);
}

function fillGlobJs(dir, opts) {
  if (!existsSync(dir)) return;
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isFile() && /\.(js|mjs|css|html|gd|tmpl)$/.test(n)) fillFile(p, opts);
  }
}

/** Parse kit list (comma-separated or array). Resolves character/fx → art. Throws Error on unknown. */
export function parseKits(input) {
  const raw = Array.isArray(input)
    ? input.flatMap((x) => String(x).split(','))
    : String(input || '').split(',');
  const set = new Set();
  for (let k of raw) {
    k = k.trim().replace(/-kit$/, '');
    if (!k || k === 'none') continue;
    if (k === 'all') { for (const a of KIT_NAMES) set.add(a); continue; }
    if (!KIT_NAMES.includes(k)) {
      throw Object.assign(new Error(`unknown kit "${k}"; valid: ${KIT_NAMES.join(',')},all`), { code: 'BAD_INPUT' });
    }
    set.add(k);
  }
  if (set.has('character') || set.has('fx')) set.add('art');
  return [...set];
}

export function syncTools(dir, { fact = FACT, swarm = true } = {}) {
  mkdirSync(join(dir, 'tools'), { recursive: true });
  if (swarm) mkdirSync(join(dir, 'tools/swarm-tracker'), { recursive: true });
  const tools = join(fact, 'tools');
  if (existsSync(tools)) {
    for (const f of readdirSync(tools)) {
      if (/\.(sh|mjs)$/.test(f)) cpSync(join(tools, f), join(dir, 'tools', f));
    }
  }
  if (swarm) {
    for (const d of ['bin', 'dashboard', 'lib']) {
      const src = join(fact, 'swarm', d);
      if (existsSync(src)) cpSync(src, join(dir, 'tools/swarm-tracker', d), { recursive: true });
    }
  }
}

export function syncWebPkg(dir, { fact = FACT } = {}) {
  mkdirSync(join(dir, 'tools'), { recursive: true });
  const pkg = join(fact, 'tools/web/pkg');
  for (const f of ['build-web.mjs', 'package-desktop.mjs', 'project-info.mjs']) {
    cpSync(join(pkg, f), join(dir, 'tools', f));
  }
  rmSync(join(dir, 'tools/desktop'), { recursive: true, force: true });
  cpSync(join(pkg, 'desktop'), join(dir, 'tools/desktop'), { recursive: true });
}

function copyWebTools(dir, { fact = FACT } = {}) {
  const tools = join(dir, 'tools');
  for (const f of readdirSync(tools)) {
    if (f.endsWith('.sh') || f === 'fetch_assets.mjs') unlinkSync(join(tools, f));
  }
  const web = join(fact, 'tools/web');
  for (const f of readdirSync(web)) {
    if (/\.(sh|mjs)$/.test(f)) cpSync(join(web, f), join(tools, f));
  }
  // 3D helpers (GLB inspect/export/preview, three.js-in-Node loader): tools/web/3d -> <game>/tools/3d
  if (existsSync(join(web, '3d'))) cpSync(join(web, '3d'), join(tools, '3d'), { recursive: true });
  // remote exec helper (docs/REMOTE.md): tools/remote/rexec.sh -> <game>/tools/remote/rexec.sh
  for (const n of ['rexec.sh', 'ragent.sh']) {
    const f = join(fact, 'tools/remote', n);
    if (existsSync(f)) { mkdirSync(join(tools, 'remote'), { recursive: true }); cpSync(f, join(tools, 'remote', n)); chmodSync(join(tools, 'remote', n), 0o755); }
  }
}

function pruneFactoryOnlyTests(testDir) {
  if (!existsSync(testDir)) return;
  const re = /(\.\.\/){4}(spec|test)\//;
  const kill = [];
  walk(testDir, (p) => {
    try {
      const buf = readFileSync(p);
      if (isText(buf) && re.test(buf.toString('utf8'))) kill.push(p);
    } catch { /* ignore */ }
  });
  for (const p of kill) unlinkSync(p);
}

function pruneKitTests(dir, kits) {
  const kd = join(dir, 'test/kits');
  if (!existsSync(kd)) return;
  for (const k of ['art', 'character', 'audio', 'fx', 'docs']) {
    if (!kits.includes(k)) {
      const f = join(kd, `${kitDir(k)}.test.mjs`);
      if (existsSync(f)) unlinkSync(f);
    }
  }
  try { if (!readdirSync(kd).length) rmSync(kd, { recursive: true }); } catch { /* ignore */ }
}

function copyKits(dir, kits, { fact = FACT } = {}) {
  if (!kits.length) return;
  const T = join(fact, 'templates/web-project/src/kits');
  mkdirSync(join(dir, 'src/kits/examples'), { recursive: true });
  for (const k of kits) cpSync(join(T, kitDir(k)), join(dir, 'src/kits', kitDir(k)), { recursive: true });
  const lines = ['// Kit barrel (only the kits this game opted into). Import by name: import { packSheet } from "./kits/index.js"'];
  for (const k of kits) {
    if (k !== 'raytrace') lines.push(`export * as ${k} from './${kitDir(k)}/index.js';`);
  }
  writeFileSync(join(dir, 'src/kits/index.js'), lines.join('\n') + '\n');
  const ex = join(T, 'examples');
  const has = (k) => kits.includes(k);
  if (has('art') && has('fx') && existsSync(join(ex, 'art-and-fx.mjs'))) cpSync(join(ex, 'art-and-fx.mjs'), join(dir, 'src/kits/examples/art-and-fx.mjs'));
  if (has('character') && existsSync(join(ex, 'colby-rig.mjs'))) cpSync(join(ex, 'colby-rig.mjs'), join(dir, 'src/kits/examples/colby-rig.mjs'));
  if (has('audio') && existsSync(join(ex, 'pawfall-songs.mjs'))) cpSync(join(ex, 'pawfall-songs.mjs'), join(dir, 'src/kits/examples/pawfall-songs.mjs'));
  if (has('docs') && existsSync(join(ex, 'docs-config.example.json'))) cpSync(join(ex, 'docs-config.example.json'), join(dir, 'src/kits/examples/docs-config.example.json'));
  try { if (!readdirSync(join(dir, 'src/kits/examples')).length) rmSync(join(dir, 'src/kits/examples'), { recursive: true }); } catch { /* ignore */ }
}

function finishPkg(dir, { title, solo }) {
  const p = join(dir, 'package.json');
  const j = JSON.parse(readFileSync(p, 'utf8'));
  j.name = slugify(title);
  if (solo) {
    delete j.scripts.plan;
    delete j.scripts.tracker;
    j.game = { ...j.game, solo: true };
  }
  writeFileSync(p, JSON.stringify(j, null, 2) + '\n');
}

function writeAgents(dir, { fact, title, solo }) {
  const tmpl = join(fact, 'templates/AGENTS.game.md');
  writeFileSync(join(dir, 'AGENTS.md'), fillText(readFileSync(tmpl, 'utf8'), {
    name: title, slug: slugify(title), factory: factRef(dir, fact), agents: true, solo,
  }));
}

function writeWebReadme(dir, { title, fact: factAbs, solo, kits }) {
  const fact = factRef(dir, factAbs);
  const kitline = kits.length
    ? kits.join(',')
    : `none (opt-in: re-scaffold with \`--with kits=art,audio,fx,character,docs\` or copy from \`${fact}/templates/web-project/src/kits/\`)`;
  const lines = [
    `# ${title}`,
    '',
    `Scaffolded by \`game-factory new --web${solo ? ' --solo' : ''}\`. \`npm start\` serves the game (port 4781), \`npm test\` runs the suites.`,
  ];
  if (!solo) lines.push('`npm run plan` then `npm run tracker` opens the swarm tracker (port 4780).');
  lines.push(
    '',
    `- Kits: ${kitline}. Catalogue and API: \`docs/KITS.md\`. Reuse a kit before writing a new system.`,
    `- Not sure what exists? \`${fact}/bin/factory guide route "<goal>" --json\` ranks skills, capabilities, kits and assets. \`AGENTS.md\` has the full loop.`,
    '',
  );
  writeFileSync(join(dir, 'README.md'), lines.join('\n'));
}

function gitInit(dir) {
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir });
}

/** Scaffold a browser (Canvas/ES-module) game. */
/** Remove the start/pause menu from a scaffolded web game (main.js starts the game directly). */
export function stripMenu(text) {
  const out = []; let skip = false;
  for (const l of String(text).split('\n')) {
    if (/^\/\/ menu:begin\s*$/.test(l)) { skip = true; continue; }
    if (/^\/\/ menu:end\s*$/.test(l)) { skip = false; continue; }
    if (skip) continue;
    out.push(l.replace(/^\/\/! /, '  '));
  }
  return out.join('\n');
}

/** Genre overlays: a template tree copied over a base scaffold, plus the libs/kits and style it needs.
 *  Built-in entries below are web genres (base templates/web-project). A genre directory may instead carry a `genre.json`
 *  descriptor ({id, engine: "web"|"godot", summary, style, doc, skill, base?, autoload?}); `engine: "godot"` genres overlay
 *  `base` (default templates/godot-action3d) and are scaffolded by scaffoldGodotGenre.
 *  Optional (web): `copy` [[factoryPath, gamePath]] files shared with factory tools (copied after the overlay), `scripts` extra npm scripts. */
const BUILTIN_GENRES = {
  'brawler-2.5d': {
    summary: 'playable 2.5D beat-em-up: brawler25d sim + bot, vector placeholder characters, one level, toon-2.5d-brawler style (docs/GENRE-BRAWLER-25D.md)',
    libs: ['brawler25d', 'view25d', 'vec-toon', 'biped-rig'], kits: ['art', 'character', 'audio', 'fx'], style: 'toon-2.5d-brawler', doc: 'docs/GENRE-BRAWLER-25D.md', skill: 'brawler-25d',
  },
  'fighter-2.5d': {
    summary: 'playable 2.5D versus fighter: fighter2d sim + fighter-cpu opponent + bot, two procedural GLB mannequins posed by pose-lib on vendored three.js, a 2-match ladder, fighter-2.5d style (docs/GENRE-FIGHTER-25D.md)',
    libs: ['fighter2d', 'fighter-cpu'], kits: ['audio', 'fx'], style: 'fighter-2.5d', doc: 'docs/GENRE-FIGHTER-25D.md', skill: 'make-versus-fighter',
    copy: [...['bones.js', 'library.js', 'poser.js'].map((f) => [`tools/web/3d/pose-lib/${f}`, `src/render/pose/${f}`]), ['docs/screens/genre-fighter-25d.png', 'docs/screens/genre-fighter-25d.png']],
    scripts: { models: 'node scripts/build-models.mjs' },
  },
};
export const GENRE_ENGINES = ['web', 'godot'];
const GENRE_DESCRIPTOR = 'genre.json';
/** Read templates/genres/<id>/genre.json descriptors. Throws on a malformed descriptor (a factory bug, caught by tests). */
export function loadGenreDescriptors(fact = FACT) {
  const root = join(fact, 'templates/genres'), out = {};
  if (!existsSync(root)) return out;
  for (const id of readdirSync(root).sort()) {
    const f = join(root, id, GENRE_DESCRIPTOR);
    if (!existsSync(f)) continue;
    const d = JSON.parse(readFileSync(f, 'utf8'));
    const missing = ['id', 'engine', 'summary', 'style', 'doc', 'skill'].filter((k) => typeof d[k] !== 'string' || !d[k]);
    if (missing.length) throw new Error(`${f}: missing ${missing.join(', ')}`);
    if (d.id !== id) throw new Error(`${f}: id "${d.id}" must equal its folder name "${id}"`);
    if (!GENRE_ENGINES.includes(d.engine)) throw new Error(`${f}: engine "${d.engine}" must be one of ${GENRE_ENGINES.join(', ')}`);
    const { schema, id: _id, ...rest } = d;
    out[id] = Object.freeze(rest);
  }
  return out;
}
export const GENRES = Object.freeze({
  ...Object.fromEntries(Object.entries(BUILTIN_GENRES).map(([id, g]) => [id, Object.freeze({ engine: 'web', ...g })])),
  ...loadGenreDescriptors(),
});
export const GENRE_IDS = Object.keys(GENRES);
export const genreEngine = (id) => GENRES[id]?.engine ?? null;
const notDescriptor = (src) => basename(src) !== GENRE_DESCRIPTOR;

export function scaffoldWeb({ dir, title, kits = [], libs = CORE_LIBS, solo = false, menu = 'default', genre = null, fact = FACT }) {
  if (genre && !GENRES[genre]) throw Object.assign(new Error(`unknown genre "${genre}"; valid: ${GENRE_IDS.join(', ')}`), { code: 'BAD_INPUT' });
  if (genre && GENRES[genre].engine !== 'web') throw Object.assign(new Error(`genre "${genre}" is a ${GENRES[genre].engine} genre, not a web one`), { code: 'BAD_INPUT' });
  if (!['default', 'none'].includes(menu)) throw Object.assign(new Error(`unknown menu "${menu}"; valid: default, none`), { code: 'BAD_INPUT' });
  const tpl = join(fact, 'templates/web-project');
  const fill = { name: title, slug: slugify(title), factory: factRef(dir, fact) };
  mkdirSync(join(dir, 'src'), { recursive: true });
  mkdirSync(join(dir, 'test'), { recursive: true });
  mkdirSync(join(dir, 'docs'), { recursive: true });
  mkdirSync(join(dir, 'tools'), { recursive: true });
  mkdirSync(join(dir, 'scripts'), { recursive: true });
  if (!solo) mkdirSync(join(dir, 'docs/swarm'), { recursive: true });

  syncTools(dir, { fact, swarm: !solo });
  if (solo) rmSync(join(dir, 'tools/swarm-tracker'), { recursive: true, force: true });
  copyWebTools(dir, { fact });
  syncWebPkg(dir, { fact });

  const verifyMjs = join(tpl, 'scripts/verify.mjs');
  const verifySh = join(tpl, 'scripts/verify.sh');
  if (existsSync(verifyMjs)) cpSync(verifyMjs, join(dir, 'scripts/verify.mjs'));
  else if (existsSync(verifySh)) {
    cpSync(verifySh, join(dir, 'scripts/verify.sh'));
    try { chmodSync(join(dir, 'scripts/verify.sh'), 0o755); } catch { /* win */ }
  }
  cpSync(join(tpl, 'scripts/test.mjs'), join(dir, 'scripts/test.mjs'));

  for (const f of ['index.html', 'style.css', 'src/main.js']) {
    cpSync(join(tpl, f), join(dir, f));
  }
  fillFiles([join(dir, 'index.html'), join(dir, 'style.css'), join(dir, 'src/main.js')], fill);

  cpSync(join(tpl, 'package.json'), join(dir, 'package.json'));
  cpSync(join(tpl, 'test'), join(dir, 'test'), { recursive: true });
  pruneFactoryOnlyTests(join(dir, 'test'));
  // Opt-in kits + 2D lib core (extra libs via --with libs=); prune unused kit/lib tests (RN-08).
  // Callers (project.new) should pass already-resolved kits/libs from resolveSelection.
  syncModules(dir, { kits, libs }, { prune: true, template: tpl });
  finishPkg(dir, { title, solo });

  for (const sub of ['core', 'levels', 'ui', 'sim', 'lore']) {
    cpSync(join(tpl, 'src', sub), join(dir, 'src', sub), { recursive: true });
  }
  { // lore/v1 stub: world.title is the project title
    const lp = join(dir, 'src/lore/lore.json'), lore = JSON.parse(readFileSync(lp, 'utf8'));
    lore.world.title = title; writeFileSync(lp, JSON.stringify(lore, null, 2) + '\n');
  }
  if (genre) { // overlay AFTER the base tree so its files win; before menu stripping so --menu none still works
    cpSync(join(fact, 'templates/genres', genre), dir, { recursive: true, force: true, filter: notDescriptor });
    for (const [from, to] of GENRES[genre].copy ?? []) { mkdirSync(dirname(join(dir, to)), { recursive: true }); cpSync(join(fact, from), join(dir, to)); }
    fillFiles([join(dir, 'src/main.js'), join(dir, 'index.html')], fill);
    const pj = join(dir, 'package.json'), pkg = JSON.parse(readFileSync(pj, 'utf8'));
    pkg.game = { ...(pkg.game || {}), genre }; if (GENRES[genre].scripts) pkg.scripts = { ...pkg.scripts, ...GENRES[genre].scripts };
    writeFileSync(pj, JSON.stringify(pkg, null, 2) + '\n');
    const gdoc = join(fact, GENRES[genre].doc); if (existsSync(gdoc)) cpSync(gdoc, join(dir, 'docs/GENRE.md'));
  }
  fillGlobJs(join(dir, 'src/core'), fill);
  fillGlobJs(join(dir, 'src/ui'), fill);
  if (menu === 'none') {
    // only the menu goes: main.js still imports src/ui/touch.js / fit.js (and a genre's HUD)
    rmSync(join(dir, 'src/ui/startmenu.js'), { force: true });
    rmSync(join(dir, 'test/ui/startmenu.test.mjs'), { force: true });
    const mj = join(dir, 'src/main.js');
    writeFileSync(mj, stripMenu(readFileSync(mj, 'utf8')));
  } else if (existsSync(join(tpl, 'docs/MENU.md'))) cpSync(join(tpl, 'docs/MENU.md'), join(dir, 'docs/MENU.md'));

  cpSync(join(fact, 'docs/KITS.md'), join(dir, 'docs/KITS.md'));
  if (existsSync(join(tpl, 'docs/BOTPLAY.md'))) cpSync(join(tpl, 'docs/BOTPLAY.md'), join(dir, 'docs/BOTPLAY.md'));
  cpSync(join(fact, 'swarm/templates/LEARNINGS.md'), join(dir, 'docs/LEARNINGS.md'));

  if (solo) {
    writeFileSync(join(dir, 'docs/SOLO.md'), [
      '# Solo mode', '',
      'This game was scaffolded with `--solo`: one author, no agent swarm. There is no swarm tracker, `docs/swarm/SWARM.md` or PLAYBOOK, and `package.json` has `"game": {"solo": true}`.',
      '`factory guide check` reports swarm gaps (tracker, ARCHITECTURE.md, manifest) as info instead of warnings.',
      '',
      'To go multi-agent later: remove `game.solo` from package.json, run `factory sync .`, copy `swarm/templates/SWARM.md` to `docs/swarm/SWARM.md`, and read `PLAYBOOK.md`.',
      '',
    ].join('\n'));
    writeFileSync(join(dir, '.gitignore'), '.tracker/\nout/\ndist/\nassets-cache/\n*.log\nnode_modules/\n');
  } else {
    cpSync(join(fact, 'swarm/templates/SWARM.md'), join(dir, 'docs/swarm/SWARM.md'));
    cpSync(join(fact, 'swarm/templates/CHECKPOINT.md'), join(dir, 'docs/CHECKPOINT.md'));
    cpSync(join(fact, 'swarm/PLAYBOOK.md'), join(dir, 'docs/PLAYBOOK.md'));
    writeFileSync(join(dir, '.gitignore'), '.tracker/\nout/\ndist/\nassets-cache/\n*.log\nnode_modules/\ndocs/CHECKPOINT.md\ndocs/swarm/prompts/\ndocs/swarm/progress/\n');
  }

  writeAgents(dir, { fact, title, solo });
  writeWebReadme(dir, { title, fact, solo, kits });
  gitInit(dir);
  return { slug: slugify(title), kind: 'web', log: `created web game ${dir}` };
}

/** Scaffold a Godot game project. */
export function scaffoldGodot({ dir, title, fact = FACT }) {
  const fill = { name: title, slug: slugify(title), factory: factRef(dir, fact) };
  mkdirSync(join(dir, 'game/autoload'), { recursive: true });
  mkdirSync(join(dir, 'game/tests'), { recursive: true });
  mkdirSync(join(dir, 'docs/swarm'), { recursive: true });
  mkdirSync(join(dir, 'assets-src'), { recursive: true });

  syncTools(dir, { fact, swarm: true });
  const godot = join(fact, 'templates/godot-project');
  for (const f of readdirSync(join(godot, 'autoload'))) {
    cpSync(join(godot, 'autoload', f), join(dir, 'game/autoload', f));
  }
  for (const f of readdirSync(join(godot, 'tests'))) {
    cpSync(join(godot, 'tests', f), join(dir, 'game/tests', f));
  }
  cpSync(join(godot, 'project.godot.tmpl'), join(dir, 'game/project.godot'));
  fillFile(join(dir, 'game/project.godot'), fill);

  cpSync(join(fact, 'swarm/templates/SWARM.md'), join(dir, 'docs/swarm/SWARM.md'));
  cpSync(join(fact, 'swarm/templates/CHECKPOINT.md'), join(dir, 'docs/CHECKPOINT.md'));
  cpSync(join(fact, 'swarm/templates/LEARNINGS.md'), join(dir, 'docs/LEARNINGS.md'));
  cpSync(join(fact, 'swarm/PLAYBOOK.md'), join(dir, 'docs/PLAYBOOK.md'));
  writeFileSync(join(dir, '.gitignore'), '.tools/\n.tracker/\n.godot/\nbuild/\ndist/\nout/\nassets-cache/\n*.log\nnode_modules/\ndocs/CHECKPOINT.md\ndocs/swarm/prompts/\ndocs/swarm/progress/\n');
  writeFileSync(join(dir, 'README.md'), `# ${title}\n\nScaffolded by game-factory. Next: tools/install_godot.sh, write ARCHITECTURE.md (the contract), edit docs/swarm/SWARM.md, then\n\`TRACKER_ROOT=$PWD node tools/swarm-tracker/bin/swarm-plan.mjs\` and \`TRACKER_ROOT=$PWD TRACKER_PORT=4790 node tools/swarm-tracker/dashboard/server.mjs\`.\n`);
  gitInit(dir);
  return { slug: slugify(title), kind: 'godot', log: `created ${dir}  (run: cd ${dir} && tools/install_godot.sh)` };
}

/** Scaffold a Godot genre with the godot-project layout: the genre's base Godot project (default templates/godot-action3d) in game/,
 *  the genre overlay on top of it (its files win), autoloads from the descriptor added to game/project.godot; tools/, docs/
 *  (docs/GENRE.md, swarm docs), README and factory.config.json at the repo root (tools/run_tests.sh etc. use --path game). */
export function scaffoldGodotGenre({ dir, title, genre, fact = FACT }) {
  const G = GENRES[genre];
  if (!G) throw Object.assign(new Error(`unknown genre "${genre}"; valid: ${GENRE_IDS.join(', ')}`), { code: 'BAD_INPUT' });
  if (G.engine !== 'godot') throw Object.assign(new Error(`genre "${genre}" is a ${G.engine} genre, not a Godot one`), { code: 'BAD_INPUT' });
  const base = join(fact, G.base || 'templates/godot-action3d');
  if (!existsSync(join(base, 'project.godot'))) throw new Error(`genre base ${base} has no project.godot`);
  const fill = { name: title, slug: slugify(title), factory: factRef(dir, fact) };
  const game = join(dir, 'game');
  mkdirSync(game, { recursive: true });
  cpSync(base, game, { recursive: true, filter: (src) => !(G.exclude || []).some((x) => src === join(base, x)) });
  cpSync(join(fact, 'templates/genres', genre), game, { recursive: true, force: true, filter: notDescriptor });
  const pg = join(game, 'project.godot');
  let proj = fillText(readFileSync(pg, 'utf8'), fill);
  const autoload = Object.entries(G.autoload || {});
  if (autoload.length) {
    if (/^\[autoload\]\s*$/m.test(proj)) throw new Error(`${base}/project.godot already has an [autoload] section; merge it in the descriptor`);
    proj = proj.replace(/\n*$/, '\n') + '\n[autoload]\n\n' + autoload.map(([k, v]) => `${k}="*${v}"`).join('\n') + '\n';
  }
  writeFileSync(pg, proj);

  mkdirSync(join(dir, 'docs/swarm'), { recursive: true });
  syncTools(dir, { fact, swarm: true });
  const gdoc = join(fact, G.doc); if (existsSync(gdoc)) cpSync(gdoc, join(dir, 'docs/GENRE.md'));
  cpSync(join(fact, 'swarm/templates/SWARM.md'), join(dir, 'docs/swarm/SWARM.md'));
  cpSync(join(fact, 'swarm/templates/CHECKPOINT.md'), join(dir, 'docs/CHECKPOINT.md'));
  cpSync(join(fact, 'swarm/templates/LEARNINGS.md'), join(dir, 'docs/LEARNINGS.md'));
  cpSync(join(fact, 'swarm/PLAYBOOK.md'), join(dir, 'docs/PLAYBOOK.md'));
  writeFileSync(join(dir, 'factory.config.json'), JSON.stringify({ genre, engine: 'godot' }, null, 2) + '\n');
  writeFileSync(join(dir, '.gitignore'), '.tools/\n.tracker/\n.godot/\nbuild/\ndist/\nout/\nassets-cache/\n*.log\nnode_modules/\ndocs/CHECKPOINT.md\ndocs/swarm/prompts/\ndocs/swarm/progress/\n');
  writeFileSync(join(dir, 'README.md'), `# ${title}\n\nScaffolded by \`game-factory new --genre ${genre}\` (Godot 4.7, base \`${G.base || 'templates/godot-action3d'}\`). The Godot project is \`game/\`. Install Godot with \`tools/install_godot.sh\`, run headless tests with \`tools/run_tests.sh\`.\nRead \`docs/GENRE.md\` first: it lists what the genre ships and how to extend it. Demo scene: \`game/scenes/district_demo.tscn\`.\n`);
  gitInit(dir);
  return { slug: slugify(title), kind: 'godot', genre, log: `created ${dir} (genre ${genre}, Godot)` };
}

/** Refresh tools/ (and web pkg tools if index.html present). */
export function syncProject(dir, { fact = FACT } = {}) {
  syncTools(dir, { fact, swarm: true });
  if (existsSync(join(dir, 'index.html'))) {
    copyWebTools(dir, { fact });
    syncWebPkg(dir, { fact });
  }
  return { dir, log: `synced tools into ${dir}` };
}

export function scaffoldFromTemplate({ templateDir, dir, title, fact = FACT }) {
  if (!existsSync(templateDir)) throw new Error(`template ${templateDir} missing`);
  const slug = slugify(title);
  cpSync(templateDir, dir, { recursive: true });
  const files = []; walk(dir, (p) => files.push(p));
  for (const p of files) {
    const buf = readFileSync(p);
    if (isText(buf)) writeFileSync(p, fillText(buf.toString('utf8'), { name: title, slug }));
    if (p.endsWith('.tmpl')) renameSync(p, p.slice(0, -5));
  }
  mkdirSync(join(dir, 'tools/swarm-tracker'), { recursive: true });
  mkdirSync(join(dir, 'docs/swarm'), { recursive: true });
  for (const f of readdirSync(join(fact, 'tools'))) if (/\.(sh|mjs)$/.test(f)) cpSync(join(fact, 'tools', f), join(dir, 'tools', f));
  for (const d of ['bin', 'dashboard', 'lib']) if (existsSync(join(fact, 'swarm', d))) cpSync(join(fact, 'swarm', d), join(dir, 'tools/swarm-tracker', d), { recursive: true });
  const cp = (a, b) => { if (existsSync(join(fact, a))) cpSync(join(fact, a), join(dir, b)); };
  cp('swarm/templates/SWARM.md', 'docs/swarm/SWARM.md'); cp('swarm/templates/CHECKPOINT.md', 'docs/CHECKPOINT.md');
  cp('swarm/templates/LEARNINGS.md', 'docs/LEARNINGS.md'); cp('swarm/PLAYBOOK.md', 'docs/PLAYBOOK.md');
  if (existsSync(join(fact, 'spec'))) cpSync(join(fact, 'spec'), join(dir, 'spec'), { recursive: true });
  const gi = join(dir, '.gitignore');
  if (!existsSync(gi)) writeFileSync(gi, '.tracker/\nout/\ndist/\n*.log\ntarget/\n__pycache__/\n.venv/\ndocs/CHECKPOINT.md\ndocs/swarm/prompts/\ndocs/swarm/progress/\n');
  if (!existsSync(join(dir, 'README.md'))) writeFileSync(join(dir, 'README.md'), `# ${title}\n\nScaffolded by game-factory.\n`);
  gitInit(dir);
  return { slug };
}

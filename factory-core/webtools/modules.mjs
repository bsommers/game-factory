// Web-game module selection: kits (src/kits/*-kit) and engine libs (src/lib/*.js), with dependency
// resolution, matching tests/examples, and generated barrels. Used by the scaffold and by kits.add.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, cpSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const FACTORY_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const TEMPLATE = join(FACTORY_ROOT, 'templates/web-project');

export const KIT_NAMES = ['art', 'character', 'audio', 'fx', 'docs', 'raytrace'];
const KIT_DEPS = { character: ['art'], fx: ['art'] };
const KIT_EXAMPLES = { 'art-and-fx.mjs': ['art', 'fx'], 'colby-rig.mjs': ['character'], 'pawfall-songs.mjs': ['audio'], 'docs-config.example.json': ['docs'] };
// The 2D core every game gets. Everything else in src/lib is opt-in via libs=.
export const CORE_LIBS = ['platformer-physics', 'hazard-kit', 'world-gen', 'autopilot-kit', 'collision2d', 'physics2d'];

const LIBDIR = (root) => join(root, 'src/lib');
const stem = (f) => f.replace(/\.js$/, '');

/** Lib stems available in a template tree, with their relative-import dependencies. */
export function libCatalog(template = TEMPLATE) {
  const dir = LIBDIR(template), cat = {};
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.js') && x !== 'index.js')) {
    const src = readFileSync(join(dir, f), 'utf8');
    cat[stem(f)] = [...src.matchAll(/from\s+'\.\/([a-z0-9-]+)\.js'/g)].map((m) => m[1]).filter((d) => d !== stem(f));
  }
  return cat;
}

/** Parse "a,b" / "3d" / "all" lists into resolved, validated names. Throws {code:'BAD_INPUT'} on unknowns. */
export function resolveSelection({ kits = [], libs = [] } = {}, template = TEMPLATE) {
  const bad = (m) => Object.assign(new Error(m), { code: 'BAD_INPUT' });
  const catalog = libCatalog(template), libNames = Object.keys(catalog), optional = libNames.filter((l) => !CORE_LIBS.includes(l));
  const k = new Set(), l = new Set(CORE_LIBS);
  for (let n of kits.flatMap((s) => String(s).split(/[,\s]+/)).map((s) => s.trim()).filter(Boolean)) {
    n = n.replace(/-kit$/, '');
    if (n === 'none') continue;
    if (n === 'all') KIT_NAMES.forEach((x) => k.add(x));
    else if (KIT_NAMES.includes(n)) k.add(n);
    else throw bad(`unknown kit "${n}"; valid: ${KIT_NAMES.join(',')},all`);
  }
  for (const kit of [...k]) for (const d of KIT_DEPS[kit] || []) k.add(d);
  for (let n of libs.flatMap((s) => String(s).split(/[,\s]+/)).map((s) => s.trim()).filter(Boolean)) {
    n = n.replace(/\.js$/, '');
    if (n === 'none') continue;
    if (n === 'all' || n === '3d') optional.forEach((x) => l.add(x));
    else if (libNames.includes(n)) l.add(n);
    else throw bad(`unknown lib "${n}"; valid: ${optional.join(',')},3d,all`);
  }
  const queue = [...l]; while (queue.length) for (const d of catalog[queue.pop()] || []) if (!l.has(d)) { l.add(d); queue.push(d); }
  return { kits: KIT_NAMES.filter((x) => k.has(x)), libs: libNames.filter((x) => l.has(x)) };
}

/**
 * Parse a `--with` string into {kits, libs}. Accepts several keys separated by spaces, `;` or `,`:
 * "kits=all,libs=3d", "kits=all;libs=3d", "kits=art,audio libs=bvh", "audio,fx" (no key = kits). A comma continues the
 * current key until the next `key=`. Unknown keys throw {code:'BAD_INPUT'}.
 */
export function parseWith(str) {
  const out = { kits: [], libs: [] };
  for (const part of String(str ?? '').split(/[\s;]+/).filter(Boolean)) {
    let key = 'kits';
    for (const tok of part.split(',').map((t) => t.trim()).filter(Boolean)) {
      const m = /^([a-z]+)=(.*)$/i.exec(tok);
      let v = tok;
      if (m) {
        key = m[1].toLowerCase();
        if (!(key in out)) throw Object.assign(new Error(`unknown --with key "${m[1]}"; valid: kits=..., libs=...`), { code: 'BAD_INPUT' });
        v = m[2];
      }
      if (v) out[key].push(v);
    }
  }
  return out;
}

/** What a project currently has (so add is additive). */
export function installedModules(project) {
  const kdir = join(project, 'src/kits'), ldir = LIBDIR(project);
  return {
    kits: existsSync(kdir) ? KIT_NAMES.filter((n) => existsSync(join(kdir, `${n}-kit`))) : [],
    libs: existsSync(ldir) ? readdirSync(ldir).filter((f) => f.endsWith('.js') && f !== 'index.js').map(stem) : [],
  };
}

const usesFactoryRoot = (file) => /(\.\.\/){4}(spec|test)\//.test(readFileSync(file, 'utf8'));
const rm = (p) => rmSync(p, { recursive: true, force: true });
const rmdirIfEmpty = (d) => { try { if (existsSync(d) && !readdirSync(d).length) rmSync(d, { recursive: true }); } catch { /* keep */ } };

/**
 * Make `project` contain exactly `want` (prune: true, used by the scaffold, which copied every test first)
 * or at least `want` (prune: false, used by kits.add). Returns what was added and removed.
 */
export function syncModules(project, want, { prune = false, template = TEMPLATE } = {}) {
  const added = { kits: [], libs: [] }, removed = { kits: [], libs: [] };
  const have = installedModules(project);
  const keepKits = new Set(prune ? want.kits : [...want.kits, ...have.kits]);
  const keepLibs = new Set(prune ? want.libs : [...want.libs, ...have.libs]);
  const cat = libCatalog(template);
  // --- kits
  for (const k of KIT_NAMES) {
    const dst = join(project, 'src/kits', `${k}-kit`), tst = join(project, 'test/kits', `${k}-kit.test.mjs`);
    if (keepKits.has(k)) {
      if (!existsSync(dst)) { mkdirSync(dirname(dst), { recursive: true }); cpSync(join(template, 'src/kits', `${k}-kit`), dst, { recursive: true }); added.kits.push(k); }
      const tsrc = join(template, 'test/kits', `${k}-kit.test.mjs`);
      if (!existsSync(tst) && existsSync(tsrc) && !usesFactoryRoot(tsrc)) { mkdirSync(dirname(tst), { recursive: true }); cpSync(tsrc, tst); }
    } else { if (existsSync(dst)) removed.kits.push(k); rm(dst); rm(tst); }
  }
  for (const [ex, needs] of Object.entries(KIT_EXAMPLES)) {
    const dst = join(project, 'src/kits/examples', ex);
    if (needs.every((n) => keepKits.has(n))) { if (!existsSync(dst)) { mkdirSync(dirname(dst), { recursive: true }); cpSync(join(template, 'src/kits/examples', ex), dst); } } else rm(dst);
  }
  rmdirIfEmpty(join(project, 'src/kits/examples')); rmdirIfEmpty(join(project, 'test/kits'));
  if (keepKits.size) {
    const lines = ['// Kit barrel (only the kits this game opted into). Import by name: import { packSheet } from "./kits/index.js"'];
    for (const k of KIT_NAMES) if (keepKits.has(k) && k !== 'raytrace') lines.push(`export * as ${k} from './${k}-kit/index.js';`);
    mkdirSync(join(project, 'src/kits'), { recursive: true }); writeFileSync(join(project, 'src/kits/index.js'), lines.join('\n') + '\n');
  } else rm(join(project, 'src/kits'));
  // --- libs
  const ldst = LIBDIR(project); mkdirSync(join(ldst, 'examples'), { recursive: true });
  for (const f of ['README.md']) if (!existsSync(join(ldst, f))) cpSync(join(LIBDIR(template), f), join(ldst, f));
  for (const l of Object.keys(cat)) {
    const dst = join(ldst, `${l}.js`), tst = join(project, 'test/lib', `${l}.test.mjs`), tsrc = join(template, 'test/lib', `${l}.test.mjs`);
    if (keepLibs.has(l)) {
      if (!existsSync(dst)) { cpSync(join(LIBDIR(template), `${l}.js`), dst); added.libs.push(l); }
      if (!existsSync(tst) && existsSync(tsrc) && !usesFactoryRoot(tsrc)) { mkdirSync(dirname(tst), { recursive: true }); cpSync(tsrc, tst); }
    } else { if (existsSync(dst)) removed.libs.push(l); rm(dst); rm(tst); }
  }
  // lib examples: keep those whose relative imports all resolve
  const exDir = join(LIBDIR(template), 'examples');
  if (existsSync(exDir)) for (const ex of readdirSync(exDir)) {
    const imports = [...readFileSync(join(exDir, ex), 'utf8').matchAll(/from\s+'\.\.\/([a-z0-9-]+)\.js'/g)].map((m) => m[1]);
    const dst = join(ldst, 'examples', ex);
    if (imports.every((i) => keepLibs.has(i))) { if (!existsSync(dst)) cpSync(join(exDir, ex), dst); } else rm(dst);
  }
  rmdirIfEmpty(join(ldst, 'examples')); rmdirIfEmpty(join(project, 'test/lib'));
  const barrel = readFileSync(join(LIBDIR(template), 'index.js'), 'utf8').split('\n')
    .filter((line) => { const m = /from '\.\/([a-z0-9-]+)\.js'/.exec(line); return !m || keepLibs.has(m[1]); });
  writeFileSync(join(ldst, 'index.js'), barrel.join('\n'));
  return { added, removed, kits: KIT_NAMES.filter((k) => keepKits.has(k)), libs: Object.keys(cat).filter((l) => keepLibs.has(l)) };
}

// textures.variant: procedural wet / soot / grime / damp variants of a PBR set via ImageMagick.
//   wet   = albedo darkened (pow + multiply, slight saturation boost), roughness scaled down with a floor
//   soot  = albedo x (1 - strength * mask); mask = vertical streak noise (per-column noise stretched down the tile)
//           x low-frequency breakup noise x a top-heavy gradient (soot runs down from ledges and sills)
//   damp  = rising-damp gradient from the bottom edge up to heightMeters (tileMeters = world height of the tile),
//           with a noisy tide line; darkens albedo and lowers roughness a little
//   grime = cavity-weighted darkening: (1 - AO)^gamma x breakup noise (AO falls back to inverted height, then luma)
// Determinism: every noise source is seeded (-seed) and PNG output carries no timestamps, so the same inputs and the
// same ImageMagick build give the same bytes. Different ImageMagick versions/quantum depths may differ by a few levels.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { magick, magickSize, coded, findMagick, PNG_OUT, IMAGE_EXTS } from './magick.mjs';

export const KINDS = ['wet', 'soot', 'grime', 'damp'];
export const DEFAULTS = {
  seed: 1,
  wet: { darken: 0.78, pow: 1.25, saturation: 112, roughScale: 0.45, roughFloor: 0.04 },
  soot: { strength: 0.65, streakCoverage: 0.45, topBias: 0.7 },
  damp: { heightMeters: 1.0, tileMeters: 2.0, strength: 0.45, roughDrop: 0.3 },
  grime: { strength: 0.55, gamma: 1.6 },
};
// Map-name aliases accepted when looking for a set's files.
export const ALIASES = { albedo: ['albedo', 'color', 'diffuse', 'diff', 'basecolor', 'base_color'], rough: ['rough', 'roughness'], ao: ['ao', 'ambientocclusion', 'occlusion'], height: ['height', 'disp', 'displacement'], normal: ['normal_gl', 'nor_gl', 'normal', 'normal_dx', 'nor_dx'] };

/** Find a set's maps in dir: {name, albedo, rough, ao, height}. name picks among several sets in one dir. */
export function findSet(dir, name) {
  const files = readdirSync(dir).filter((f) => IMAGE_EXTS.some((e) => f.toLowerCase().endsWith(e)));
  const re = new RegExp(`^(.+?)_(${ALIASES.albedo.join('|')})\\.[a-z]+$`, 'i');
  const bases = [...new Set(files.map((f) => (f.match(re) || [])[1]).filter(Boolean))].sort();
  const base = name || (bases.length === 1 ? bases[0] : null);
  if (!base) return { error: bases.length ? `several sets in ${dir} (${bases.join(', ')}); pass name` : `no *_albedo.* (or _color/_diffuse) image in ${dir}` };
  const find = (map) => { for (const a of ALIASES[map]) { const f = files.find((x) => x.toLowerCase().startsWith(`${base.toLowerCase()}_${a}.`)); if (f) return join(dir, f); } return null; };
  const set = { name: base, albedo: find('albedo'), rough: find('rough'), ao: find('ao'), height: find('height') };
  if (!set.albedo) return { error: `set ${base} has no albedo map in ${dir}` };
  return set;
}

const gray = ['-colorspace', 'Gray'];
const noise = (seed, w, h) => ['(', '-seed', String(seed), '-size', `${w}x${h}`, 'xc:gray50', '+noise', 'Random', '-channel', 'R', '-separate', '+channel', ')'];
const outGray = (p) => [...gray, '-type', 'Grayscale', '-depth', '8', ...PNG_OUT, `png:${p}`];
const outRgb = (p) => ['-alpha', 'off', '-depth', '8', ...PNG_OUT, `png24:${p}`];
const sizeOf = (s) => `${s.width}x${s.height}`;
const pct = (v) => `${(v * 100).toFixed(3)}%`;
const fmt = (v) => String(+v.toFixed(6));
/** Read src as a gray map resized to the albedo size. */
const grayIn = (file, s) => ['(', coded(file) + '[0]', '-alpha', 'off', ...gray, '-resize', `${sizeOf(s)}!`, ')'];
const darkenBy = (albedo, maskFile, strength, s) => [coded(albedo) + '[0]', '-alpha', 'off', '-colorspace', 'sRGB', '(', `png:${maskFile}`, ...gray, '-resize', `${sizeOf(s)}!`, '-evaluate', 'multiply', fmt(strength), '-negate', ')', '-compose', 'Multiply', '-composite'];

async function sootMask(s, p, seed, dest) {
  const { width: w, height: h } = s, cols = noise(seed, w, 1), blot = noise(seed + 1, Math.max(1, Math.ceil(w / 8)), Math.max(1, Math.ceil(h / 32)));
  const lo = 1 - p.streakCoverage;
  await magick([...cols, '-level', `${pct(lo)},100%`, '-scale', `${w}x${h}!`, ...blot, '-resize', `${w}x${h}!`, '-compose', 'Multiply', '-composite',
    '(', '-size', `${w}x${h}`, `gradient:gray100-gray${Math.round((1 - p.topBias) * 100)}`, ')', '-compose', 'Multiply', '-composite',
    '-blur', `0x${Math.max(0.6, w / 512).toFixed(2)}`, '-auto-level', ...outGray(dest)]);
}

async function dampMask(s, p, seed, dest) {
  const { width: w, height: h } = s, hp = Math.max(1, Math.round(h * Math.min(1, p.heightMeters / p.tileMeters)));
  await magick(['-size', `${w}x${hp}`, 'gradient:black-white', '-background', 'black', '-gravity', 'south', '-extent', `${w}x${h}`, '+gravity',
    ...noise(seed, Math.max(1, Math.ceil(w / 16)), Math.max(1, Math.ceil(h / 16))), '-resize', `${w}x${h}!`,
    '-compose', 'Blend', '-define', 'compose:args=30', '-composite', '-level', '30%,72%', ...outGray(dest)]);
}

async function grimeMask(set, s, p, seed, dest) {
  const src = set.ao ? { file: set.ao, invert: true, from: 'ao' } : set.height ? { file: set.height, invert: true, from: 'height' } : { file: set.albedo, invert: true, from: 'albedo-luma' };
  await magick([...grayIn(src.file, s), ...(src.invert ? ['-negate'] : []), '-evaluate', 'pow', fmt(p.gamma), '-level', '0,60%',
    ...noise(seed, Math.max(1, Math.ceil(s.width / 32)), Math.max(1, Math.ceil(s.height / 32))), '-resize', `${sizeOf(s)}!`, '+level', '50%,100%',
    '-compose', 'Multiply', '-composite', ...outGray(dest)]);
  return src.from;
}

const sha = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');

/**
 * Make variants. o = {dir (set directory), name?, kinds[], out (absolute dir), params?, overwrite?}.
 * Writes <out>/<name>_<kind>_albedo.png (+ _rough.png when the set has roughness, + _mask.png for soot/damp/grime)
 * and <out>/VARIANTS.json. Returns {set, outputs:[{kind, files}], warnings}.
 */
export async function makeVariants(o) {
  const im = findMagick();
  if (!im) return { error: { code: 'NOT_FOUND', message: 'ImageMagick not found (magick or convert); install it or set $MAGICK' } };
  const set = findSet(o.dir, o.name);
  if (set.error) return { error: { code: 'NOT_FOUND', message: set.error } };
  const params = o.params || {}, seed = Number.isInteger(params.seed) ? params.seed : DEFAULTS.seed;
  const s = await magickSize(set.albedo);
  mkdirSync(o.out, { recursive: true });
  const outputs = [], warnings = [];
  for (const [k, kind] of o.kinds.entries()) {
    const p = { ...DEFAULTS[kind], ...(params[kind] || {}) }, base = join(o.out, `${set.name}_${kind}`), files = {};
    const albedo = `${base}_albedo.png`, rough = `${base}_rough.png`, mask = `${base}_mask.png`;
    if (!o.overwrite && existsSync(albedo)) return { error: { code: 'EXISTS', message: `${albedo} exists (pass overwrite:true)` } };
    const kseed = seed * 101 + k * 7919 + KINDS.indexOf(kind);
    if (kind === 'wet') {
      await magick([coded(set.albedo) + '[0]', '-alpha', 'off', '-colorspace', 'sRGB', '-evaluate', 'pow', fmt(p.pow), '-evaluate', 'multiply', fmt(p.darken), '-modulate', `100,${fmt(p.saturation)}`, ...outRgb(albedo)]);
      files.albedo = albedo;
      if (set.rough) { await magick([...grayIn(set.rough, s), '-evaluate', 'multiply', fmt(p.roughScale), '-evaluate', 'max', pct(p.roughFloor), ...outGray(rough)]); files.rough = rough; }
      else warnings.push(`${kind}: set has no roughness map; only albedo written (set a material roughness of about ${p.roughScale * 0.6} when wet)`);
    } else if (kind === 'soot') {
      await sootMask(s, p, kseed, mask); files.mask = mask;
      await magick([...darkenBy(set.albedo, mask, p.strength, s), '-modulate', '100,85', ...outRgb(albedo)]); files.albedo = albedo;
    } else if (kind === 'damp') {
      if (!(p.tileMeters > 0)) return { error: { code: 'BAD_INPUT', message: 'damp.tileMeters must be > 0' } };
      await dampMask(s, p, kseed, mask); files.mask = mask;
      await magick([...darkenBy(set.albedo, mask, p.strength, s), '-modulate', '100,90', ...outRgb(albedo)]); files.albedo = albedo;
      if (set.rough) { await magick([...grayIn(set.rough, s), '(', `png:${mask}`, ...gray, '-evaluate', 'multiply', fmt(p.roughDrop), '-negate', ')', '-compose', 'Multiply', '-composite', ...outGray(rough)]); files.rough = rough; }
    } else if (kind === 'grime') {
      const from = await grimeMask(set, s, p, kseed, mask); files.mask = mask;
      if (from !== 'ao') warnings.push(`grime: no AO map; cavities estimated from ${from}`);
      await magick([...darkenBy(set.albedo, mask, p.strength, s), '-modulate', '100,92', ...outRgb(albedo)]); files.albedo = albedo;
    }
    outputs.push({ kind, params: p, seed: kseed, files: Object.fromEntries(Object.entries(files).map(([m, f]) => [m, { file: f.slice(o.out.length + 1), sha256: sha(f) }])) });
  }
  const rec = { generated_by: 'textures.variant', imagemagick: im.version, set: set.name, size: s, base: Object.fromEntries(Object.entries(set).filter(([k, v]) => k !== 'name' && v).map(([k, v]) => [k, v.replace(/^.*[\\/]/, '')])), variants: outputs };
  const vpath = join(o.out, 'VARIANTS.json');
  let all = {}; try { all = JSON.parse(readFileSync(vpath, 'utf8')); } catch { /* new */ }
  all.generated_by = 'textures.variant'; all.sets = { ...(all.sets || {}), [set.name]: rec };
  all.sets = Object.fromEntries(Object.entries(all.sets).sort(([a], [b]) => (a < b ? -1 : 1)));
  writeFileSync(vpath, JSON.stringify(all, null, 2) + '\n');
  return { set: set.name, size: s, out: o.out, variants: vpath, outputs, warnings, imagemagick: im.version };
}

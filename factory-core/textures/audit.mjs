// textures.audit: check a texture folder (or a MANIFEST.json's folder) for resolution budgets, power-of-two sizes,
// missing maps, licence records and the normal-map convention.
// Normal convention heuristic: a normal map baked from a height field is curl-free, so dR/dy and dG/dx are tied.
// With image y pointing down, OpenGL (+Y up) maps give corr(dR/dy, dG/dx) < 0 and DirectX (-Y) maps give > 0.
// The magnitude of the correlation is the confidence. It is a heuristic (photo-scanned or hand-painted maps can be
// weak), so a suspected mismatch is always a warning, never an error.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative } from 'node:path';
import { imageSize, decodePng } from './png.mjs';
import { findMagick, magickSize, readPixels, IMAGE_EXTS, toChannels } from './magick.mjs';
import { ALIASES } from './variant.mjs';

export const DEFAULT_BUDGETS = { targetSize: 2048, maxSize: 4096, requirePowerOfTwo: true, requiredMaps: ['albedo', 'normal', 'rough'], maxBytesPerSet: 64 * 1024 * 1024, normalMinConfidence: 0.12 };
const MAP_OF = Object.fromEntries([...Object.entries(ALIASES).flatMap(([m, as]) => as.map((a) => [a, m])), ['mask', 'mask'], ['metal', 'metal'], ['metallic', 'metal'], ['metalness', 'metal']]);
const MAP_RE = new RegExp(`^(.+?)_(${Object.keys(MAP_OF).sort((a, b) => b.length - a.length).join('|')})\\.([a-z0-9]+)$`, 'i');
const isPot = (v) => v > 0 && (v & (v - 1)) === 0;

function walk(dir, depth = 0, out = []) {
  if (depth > 5) return out;
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue;
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p, depth + 1, out); else out.push(p);
  }
  return out;
}

/** Correlation statistic for the normal convention. px = RGB 8-bit. */
export function normalConvention(px) {
  const { width: w, height: h, data } = px; let sxy = 0, sxx = 0, syy = 0, bsum = 0;
  const R = (x, y) => data[(y * w + x) * 3] / 255, G = (x, y) => data[(y * w + x) * 3 + 1] / 255;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const a = R(x, y + 1) - R(x, y - 1), b = G(x + 1, y) - G(x - 1, y);
    sxy += a * b; sxx += a * a; syy += b * b; bsum += data[(y * w + x) * 3 + 2] / 255;
  }
  const corr = sxy / Math.max(1e-12, Math.sqrt(sxx * syy)), blueMean = bsum / Math.max(1, (w - 2) * (h - 2));
  return { corr: +corr.toFixed(4), confidence: +Math.abs(corr).toFixed(4), guess: corr < 0 ? 'gl' : 'dx', blueMean: +blueMean.toFixed(4) };
}

async function sizeOf(file) {
  let s = null;
  try { const fd = readFileSync(file); s = imageSize(fd); } catch { /* unreadable */ }
  if (!s && findMagick()) { try { s = await magickSize(file); } catch { /* unreadable */ } }
  return s;
}

async function normalPixels(file, s) {
  if (/\.png$/i.test(file) && s && s.width * s.height <= 1024 * 1024) { try { return toChannels(decodePng(readFileSync(file)), 3); } catch { /* fall through */ } }
  if (!findMagick()) return null;
  const k = Math.max(1, Math.max(s?.width || 512, s?.height || 512) / 512);
  return readPixels(file, k > 1 ? { resize: { width: Math.max(4, Math.round(s.width / k)), height: Math.max(4, Math.round(s.height / k)) } } : {});
}

function licenceIndex(root, files) {
  const lic = new Map(); // set name -> {license, manifest}
  for (const f of files.filter((p) => basename(p) === 'MANIFEST.json')) {
    let m; try { m = JSON.parse(readFileSync(f, 'utf8')); } catch { continue; }
    for (const e of m.entries || []) if (e?.name) lic.set(e.name, { license: e.license || m.license || null, manifest: relative(root, f), sourceUrl: e.sourceUrl || e.source || null });
  }
  return lic;
}

/** o = {dir (abs) | manifest (abs), budgets}. Returns {root, sets, findings, summary}. */
export async function auditTextures(o) {
  const root = o.manifest ? dirname(o.manifest) : o.dir, b = { ...DEFAULT_BUDGETS, ...(o.budgets || {}) };
  const files = walk(root), lic = licenceIndex(root, files), findings = [];
  if (o.manifest) { try { JSON.parse(readFileSync(o.manifest, 'utf8')); } catch (e) { findings.push({ level: 'error', check: 'manifest', file: relative(root, o.manifest), message: `unreadable manifest: ${e.message}` }); } }
  const variantSets = new Map(), fromImage = new Map();
  for (const f of files) {
    if (basename(f) === 'VARIANTS.json') { try { const v = JSON.parse(readFileSync(f, 'utf8')); for (const [base, rec] of Object.entries(v.sets || {})) for (const x of rec.variants || []) variantSets.set(join(dirname(f), `${base}_${x.kind}`), base); } catch { /* ignore */ } }
    const m = basename(f).match(/^(.+)_FROM-IMAGE\.json$/); if (m) fromImage.set(join(dirname(f), m[1]), f);
  }
  const groups = new Map();
  for (const f of files.filter((p) => IMAGE_EXTS.some((e) => p.toLowerCase().endsWith(e)))) {
    const m = basename(f).match(MAP_RE);
    if (!m) { findings.push({ level: 'info', check: 'naming', file: relative(root, f), message: 'not named <set>_<map>.<ext>; skipped' }); continue; }
    const key = join(dirname(f), m[1]);
    if (!groups.has(key)) groups.set(key, { name: m[1], dir: relative(root, dirname(f)) || '.', maps: {} });
    const map = MAP_OF[m[2].toLowerCase()];
    groups.get(key).maps[map] = { file: relative(root, f), named: m[2].toLowerCase() };
  }
  const sets = [];
  for (const [key, g] of [...groups.entries()].sort(([a], [z]) => (a < z ? -1 : 1))) {
    const set = { ...g, variantOf: variantSets.get(key) || null, fromImage: fromImage.has(key), bytes: 0, license: null };
    const add = (level, check, message, file) => findings.push({ level, set: g.name, check, message, ...(file ? { file } : {}) });
    const sizes = new Set();
    for (const [map, info] of Object.entries(g.maps)) {
      const abs = join(root, info.file); info.bytes = statSync(abs).size; set.bytes += info.bytes;
      const s = await sizeOf(abs);
      if (!s) { add('warn', 'readable', 'cannot read image size (unknown format or ImageMagick missing)', info.file); continue; }
      info.width = s.width; info.height = s.height; sizes.add(`${s.width}x${s.height}`);
      if (b.requirePowerOfTwo && (!isPot(s.width) || !isPot(s.height))) add('error', 'power-of-two', `${s.width}x${s.height} is not power-of-two (mipmaps/GPU compression)`, info.file);
      const big = Math.max(s.width, s.height);
      if (big > b.maxSize) add('error', 'budget', `${big}px exceeds maxSize ${b.maxSize}`, info.file);
      else if (big > b.targetSize) add('warn', 'budget', `${big}px is above the ${b.targetSize}px target (fine for hero surfaces only)`, info.file);
      if (map === 'normal') {
        let px = null; try { px = await normalPixels(abs, s); } catch (e) { add('info', 'normal-convention', `skipped: ${e.message}`, info.file); }
        if (!px) { if (!findMagick()) add('info', 'normal-convention', 'skipped: needs ImageMagick for non-PNG normal maps', info.file); continue; }
        const nc = normalConvention(px), named = /dx/.test(info.named) ? 'dx' : /gl/.test(info.named) ? 'gl' : null;
        info.convention = { ...nc, named };
        if (nc.blueMean < 0.6) add('warn', 'normal-map', `blue channel mean ${nc.blueMean} is low for a tangent-space normal map`, info.file);
        if (nc.confidence < b.normalMinConfidence) add('info', 'normal-convention', `convention unclear (|corr| ${nc.confidence})`, info.file);
        else if (nc.guess === 'dx') add('warn', 'normal-convention', `looks like DirectX (-Y) normals (corr ${nc.corr}${named === 'gl' ? ', but named _gl' : ''}); Godot and three.js expect OpenGL: flip green`, info.file);
        else if (named === 'dx') add('warn', 'normal-convention', `named DirectX but looks OpenGL (corr ${nc.corr})`, info.file);
      }
    }
    if (sizes.size > 1) add('warn', 'sizes', `maps differ in size: ${[...sizes].join(', ')}`);
    if (!set.variantOf) {
      const miss = b.requiredMaps.filter((m) => !g.maps[m]);
      if (miss.length) add('error', 'missing-maps', `missing ${miss.join(', ')}`);
      const opt = ['ao', 'height'].filter((m) => !g.maps[m]); if (opt.length && !miss.length) add('info', 'missing-maps', `no ${opt.join(', ')} (optional)`);
    }
    if (set.bytes > b.maxBytesPerSet) add('warn', 'budget', `set is ${(set.bytes / 1048576).toFixed(1)} MB (> ${(b.maxBytesPerSet / 1048576).toFixed(0)} MB)`);
    const l = lic.get(g.name) || (set.variantOf && lic.get(set.variantOf));
    if (l?.license) set.license = { ...l, inherited: !lic.get(g.name) };
    else if (set.fromImage) add('warn', 'licence', 'made by textures.from-image: record the source image licence in a MANIFEST.json entry');
    else add('error', 'licence', 'no licence record (MANIFEST.json entry with license)');
    sets.push(set);
  }
  if (!groups.size) findings.push({ level: 'error', check: 'empty', message: `no texture sets found under ${root}` });
  const count = (lv) => findings.filter((f) => f.level === lv).length;
  return { root, budgets: b, sets, findings, summary: { sets: sets.length, errors: count('error'), warnings: count('warn'), info: count('info'), pass: count('error') === 0 } };
}

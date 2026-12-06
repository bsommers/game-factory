#!/usr/bin/env node
// relabel-art: paint new lettering over brand marks in reference art, deterministically, via ImageMagick (`magick`). Zero dependencies.
//
//   node tools/web/relabel-art.mjs spec.json [--dry-run] [--print] [--out FILE]
//
// Spec: { image, out, quality?, seed?, ops: [ ... ] }  (paths relative to the spec file; `out` defaults to <image>.relabeled.<ext>)
//   rect is [x, y, w, h] (top-left origin). Ops run in order, in ONE magick call.
//   { type: "strip", rect, radius=6, fill, stroke?, strokeWidth=1, flat?: "top"|"bottom", text?, font?, size=14, color="white" }
//       a rounded-rect header/footer strip; `flat` squares off that side's corners; text is centred in the strip.
//   { type: "patch", rect, feather=6, left?, right?, grain=0, text?, font?, size, color, lines? }
//       covers a mark with a gradient between the colours at the patch's left/right edges (sampled from the image unless
//       `left`/`right` are given), feathered into the surroundings, with optional faint grain (seeded: deterministic).
//       `text` (use "\n" for lines) is centred in the patch.
//   { type: "text", rect, text, font?, size=14, color="black", lineSpacing=0 }  centred text in a fixed-size box.
// Lessons baked in: -respect-parentheses so settings inside ( ) do not leak; text lives in a fixed-size transparent box with
// gravity center, composited at the box's top-left (that is what centres it); noise is seeded with -seed so output is stable.
import { spawnSync } from 'node:child_process';
import { readFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve, extname, basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const OP_TYPES = ['strip', 'patch', 'text'];
const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
const COLOR = /^[#\w(),.% -]+$/; // names, #hex, rgb(...) - nothing a shell or magick option parser could misread

export function validateSpec(spec) {
  const errors = [];
  const bad = (m) => errors.push(m);
  if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return ['spec must be a JSON object'];
  if (typeof spec.image !== 'string' || !spec.image) bad('image: required path string');
  if (spec.out !== undefined && (typeof spec.out !== 'string' || !spec.out)) bad('out: must be a path string');
  if (spec.seed !== undefined && !Number.isInteger(spec.seed)) bad('seed: must be an integer');
  if (spec.quality !== undefined && !(Number.isInteger(spec.quality) && spec.quality >= 1 && spec.quality <= 100)) bad('quality: integer 1..100');
  if (!Array.isArray(spec.ops) || !spec.ops.length) bad('ops: non-empty array required');
  (Array.isArray(spec.ops) ? spec.ops : []).forEach((op, i) => {
    const at = `ops[${i}]`;
    if (!op || typeof op !== 'object') return bad(`${at}: must be an object`);
    if (!OP_TYPES.includes(op.type)) return bad(`${at}.type: one of ${OP_TYPES.join('|')}`);
    const r = op.rect;
    if (!Array.isArray(r) || r.length !== 4 || !r.every(isNum) || r[0] < 0 || r[1] < 0 || r[2] < 1 || r[3] < 1) bad(`${at}.rect: [x, y, w, h] with x,y >= 0 and w,h >= 1`);
    for (const k of ['fill', 'stroke', 'color', 'left', 'right']) if (op[k] !== undefined && !(typeof op[k] === 'string' && COLOR.test(op[k]))) bad(`${at}.${k}: invalid colour`);
    for (const k of ['radius', 'strokeWidth', 'feather', 'grain', 'size', 'lineSpacing']) if (op[k] !== undefined && !(isNum(op[k]) && op[k] >= (k === 'lineSpacing' ? -100 : 0))) bad(`${at}.${k}: must be a non-negative number`);
    if (op.flat !== undefined && !['top', 'bottom'].includes(op.flat)) bad(`${at}.flat: top|bottom`);
    if (op.font !== undefined && typeof op.font !== 'string') bad(`${at}.font: string (font name or file path)`);
    if (op.text !== undefined && (typeof op.text !== 'string' || op.text.startsWith('@'))) bad(`${at}.text: string not starting with @ (magick reads that as a file)`);
    if (op.type === 'text' && !op.text) bad(`${at}.text: required for a text op`);
    if (op.type === 'strip' && !op.fill) bad(`${at}.fill: required for a strip`);
  });
  return errors;
}

/** Fill in defaults and the output path. Pure. */
export function normaliseSpec(spec, specDir = '.') {
  const image = resolve(specDir, spec.image);
  const ext = extname(image);
  const out = resolve(specDir, spec.out ?? join(dirname(spec.image), `${basename(spec.image, ext)}.relabeled${ext}`));
  return { image, out, quality: spec.quality ?? 92, seed: spec.seed ?? 1, ops: spec.ops };
}

// A fixed-size transparent box with the text centred in it, then composited at the box's top-left: this is what actually centres text.
function textBox([x, y, w, h], op, defaults) {
  const a = ['(', '-size', `${w}x${h}`, 'xc:none'];
  const font = op.font ?? defaults.font;
  if (font) a.push('-font', font);
  a.push('-pointsize', String(op.size ?? defaults.size), '-fill', op.color ?? defaults.color, '-gravity', 'center');
  if (op.lineSpacing) a.push('-interline-spacing', String(op.lineSpacing));
  a.push('-annotate', '+0+0', String(op.text), ')', '-gravity', 'northwest', '-geometry', `+${x}+${y}`, '-composite');
  return a;
}

const geo = (x, y) => `${x < 0 ? '' : '+'}${x}${y < 0 ? '' : '+'}${y}`;
const roundrect = ([x, y, w, h], r) => `roundrectangle ${x},${y} ${x + w - 1},${y + h - 1} ${r},${r}`;

/** Build the magick argv (without the leading "magick"). `colors[i]` = {left,right} sampled colours for patch op i. Pure. */
export function buildArgs(norm, colors = {}) {
  const a = ['-seed', String(norm.seed), '-respect-parentheses', norm.image];
  const fonts = norm.fonts ?? {};
  norm.ops.forEach((op, i) => {
    const [x, y, w, h] = op.rect;
    if (op.type === 'strip') {
      const r = op.radius ?? 6;
      if (op.stroke) a.push('-stroke', op.stroke, '-strokewidth', String(op.strokeWidth ?? 1));
      a.push('-fill', op.fill, '-draw', roundrect(op.rect, r));
      if (op.stroke) a.push('-stroke', 'none');
      if (op.flat) { const fy = op.flat === 'bottom' ? y + h - 1 - r : y; a.push('-fill', op.fill, '-draw', `rectangle ${x},${fy} ${x + w - 1},${fy + r}`); }
      if (op.text) a.push(...textBox(op.rect, op, { size: 14, color: 'white', font: fonts.bold }));
    } else if (op.type === 'patch') {
      // rect = the mark to hide: fully opaque over it, fading out over a 2*feather margin around it
      const c = colors[i] ?? {}, L = op.left ?? c.left ?? op.fill ?? 'white', R = op.right ?? c.right ?? L, f = op.feather ?? 6, m = 2 * f;
      const ow = w + 2 * m, oh = h + 2 * m;
      a.push('(', '-size', `${oh}x${ow}`, `gradient:${L}-${R}`, '-rotate', '-90');
      if (op.grain) a.push('-attenuate', String(op.grain), '+noise', 'Gaussian');
      a.push('(', '-size', `${ow}x${oh}`, 'xc:black', '-fill', 'white', '-draw', `rectangle ${m - f},${m - f} ${ow - 1 - (m - f)},${oh - 1 - (m - f)}`);
      if (f > 0) a.push('-blur', `0x${f / 2}`);
      a.push(')', '-alpha', 'off', '-compose', 'copyopacity', '-composite', ')', '-gravity', 'northwest', '-geometry', geo(x - m, y - m), '-compose', 'over', '-composite');
      if (op.text) a.push(...textBox(op.rect, op, { size: 16, color: 'black', font: fonts.regular }));
    } else {
      a.push(...textBox(op.rect, op, { size: 14, color: 'black', font: fonts.regular }));
    }
  });
  // PNG date chunks would make two runs differ by a second; drop them so the bytes are reproducible
  a.push('+set', 'date:create', '+set', 'date:modify', '+set', 'date:timestamp', '-quality', String(norm.quality), norm.out);
  return a;
}

/** Argv for averaging a small crop to one pixel (patch edge colour sampling). */
export const sampleArgs = (image, [x, y, w, h]) => [image, '-crop', `${w}x${h}+${x}+${y}`, '+repage', '-resize', '1x1!', '-format', '%[pixel:p{0,0}]', 'info:'];

/** Edge columns just outside the patch's outer (feathered) bounds, so the colours come from the surroundings, not the mark. */
export function sampleRects([x, y, w, h], { edge = 8, margin = 0 } = {}) {
  const e = Math.max(1, edge), lx = Math.max(0, x - margin - e);
  return { left: [lx, y, Math.max(1, Math.min(e, x - margin - lx) || 1), h], right: [x + w + margin, y, e, h] };
}

/** Plain sans fonts via fontconfig (bold for strips), so output never falls back to ImageMagick's serif/italic default. */
export function findFonts(run = spawnSync) {
  const m = (q) => { const r = run('fc-match', ['-f', '%{file}', q], { encoding: 'utf8' }); return !r.error && r.status === 0 && r.stdout.trim() ? r.stdout.trim() : undefined; };
  return { bold: m('sans:bold'), regular: m('sans') };
}

export function findMagick(run = spawnSync) {
  const r = run('magick', ['-version'], { encoding: 'utf8' });
  return !r.error && r.status === 0;
}

export function relabel(spec, { specDir = '.', dryRun = false, run = spawnSync } = {}) {
  const errors = validateSpec(spec);
  if (errors.length) return { ok: false, code: 'BAD_INPUT', errors };
  const norm = normaliseSpec(spec, specDir);
  if (!dryRun && !existsSync(norm.image)) return { ok: false, code: 'NOT_FOUND', errors: [`image not found: ${norm.image}`] };
  const colors = {};
  if (!dryRun) {
    for (const [i, op] of norm.ops.entries()) {
      if (op.type !== 'patch' || (op.left && op.right)) continue;
      const rects = sampleRects(op.rect, { margin: 2 * (op.feather ?? 6) }), got = {};
      for (const side of ['left', 'right']) {
        const r = run('magick', sampleArgs(norm.image, rects[side]), { encoding: 'utf8' });
        if (r.status === 0 && r.stdout.trim()) got[side] = r.stdout.trim();
      }
      colors[i] = got;
    }
  }
  if (!dryRun) norm.fonts = findFonts(run);
  const args = buildArgs(norm, colors);
  if (dryRun) return { ok: true, dryRun: true, out: norm.out, args };
  mkdirSync(dirname(norm.out), { recursive: true });
  const r = run('magick', args, { encoding: 'utf8' });
  if (r.status !== 0) return { ok: false, code: 'TASK_FAILED', errors: [String(r.stderr || r.error || 'magick failed').trim()], args };
  return { ok: true, out: norm.out, args };
}

function main(argv) {
  const flags = new Set(argv.filter((a) => a.startsWith('--') && a !== '--out'));
  const oi = argv.indexOf('--out');
  const file = argv.find((a, i) => !a.startsWith('--') && argv[i - 1] !== '--out');
  if (!file || flags.has('--help')) { console.error('usage: relabel-art.mjs spec.json [--dry-run] [--print] [--out FILE]'); return file ? 0 : 2; }
  let spec;
  try { spec = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { console.error(`cannot read spec: ${e.message}`); return 2; }
  if (oi >= 0 && argv[oi + 1]) spec.out = argv[oi + 1];
  const dry = flags.has('--dry-run');
  if (!dry && !findMagick()) {
    console.error('relabel-art: ImageMagick `magick` was not found on PATH, nothing was rendered. Install ImageMagick 7 (e.g. `pacman -S imagemagick`, `brew install imagemagick`, `choco install imagemagick`) or use --dry-run to print the command.');
    return 3;
  }
  const r = relabel(spec, { specDir: dirname(resolve(file)), dryRun: dry });
  if (!r.ok) { console.error(`relabel-art: ${r.code}\n  ${r.errors.join('\n  ')}`); return r.code === 'NOT_FOUND' ? 3 : r.code === 'BAD_INPUT' ? 2 : 1; }
  if (dry || flags.has('--print')) console.log(['magick', ...r.args.map((a) => (/[\s()!]/.test(a) ? JSON.stringify(a) : a))].join(' '));
  if (!dry) console.log(`wrote ${r.out}`);
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));

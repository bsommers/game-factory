#!/usr/bin/env node
// Labeled contact sheet. Captions are drawn here so they stay exact.
//   node tools/labeled-sheet.mjs manifest.json out.png
// manifest: { title?, columns?, cellW?, cellH?, labelH?, gap?, cells: [{ src, label }] }
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const BG = '#12100e';
const LABEL_BG = '#1c1814';
const LABEL_FG = '#f3e6c8';

export function sheetPlan(manifest) {
  if (!manifest || !Array.isArray(manifest.cells) || manifest.cells.length === 0) {
    throw new Error('manifest.cells must be a non-empty array');
  }
  const columns = manifest.columns ?? 3;
  if (!Number.isInteger(columns) || columns < 1) throw new Error('columns must be a positive integer');
  const cells = manifest.cells.map((cell, index) => {
    if (!cell || typeof cell.src !== 'string' || !cell.src) throw new Error(`cell ${index} needs src`);
    if (typeof cell.label !== 'string' || !cell.label.trim()) throw new Error(`cell ${index} needs a label`);
    return { src: cell.src, label: cell.label };
  });
  return {
    title: typeof manifest.title === 'string' ? manifest.title : '',
    columns,
    cellW: manifest.cellW ?? 640,
    cellH: manifest.cellH ?? 420,
    labelH: manifest.labelH ?? 36,
    gap: manifest.gap ?? 16,
    cells,
  };
}

function font() {
  const listed = spawnSync('magick', ['-list', 'font'], { encoding: 'utf8' });
  const text = listed.stdout || '';
  for (const name of ['DejaVu-Sans', 'Liberation-Sans', 'Nimbus-Sans']) if (text.includes(name)) return name;
  return null;
}

function run(cmd) {
  const result = spawnSync(cmd[0], cmd.slice(1), { env: { ...process.env, SOURCE_DATE_EPOCH: '0' }, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || result.stdout || `${cmd[0]} failed`);
}

export function renderSheet(manifest, dest, { base = process.cwd() } = {}) {
  const plan = sheetPlan(manifest);
  const listed = spawnSync('magick', ['-version'], { encoding: 'utf8' });
  if (listed.status !== 0) throw new Error('ImageMagick magick is required');
  const face = font();
  const out = resolve(dest);
  mkdirSync(dirname(out), { recursive: true });
  const work = mkdtempSync(resolve(tmpdir(), 'labeled-sheet-'));
  try {
    const labeled = plan.cells.map((cell, index) => {
      const src = isAbsolute(cell.src) ? cell.src : resolve(base, cell.src);
      const png = resolve(work, `${String(index).padStart(2, '0')}.png`);
      const cmd = [
        'magick', src,
        '-resize', `${plan.cellW}x${plan.cellH}`,
        '-background', BG, '-gravity', 'center', '-extent', `${plan.cellW}x${plan.cellH}`,
        '-gravity', 'south', '-background', LABEL_BG, '-splice', `0x${plan.labelH}`,
        '-fill', LABEL_FG,
      ];
      if (face) cmd.push('-font', face);
      cmd.push('-pointsize', '22', '-gravity', 'south', '-annotate', '+0+8', cell.label, png);
      run(cmd);
      return png;
    });
    const rows = Math.ceil(plan.cells.length / plan.columns);
    const montage = resolve(work, 'montage.png');
    run([
      'magick', 'montage', ...labeled,
      '-tile', `${plan.columns}x${rows}`,
      '-geometry', `+${Math.floor(plan.gap / 2)}+${Math.floor(plan.gap / 2)}`,
      '-background', BG, montage,
    ]);
    const title = [
      'magick', montage, '-gravity', 'north', '-background', BG, '-splice', '0x48', '-fill', LABEL_FG,
    ];
    if (face) title.push('-font', face);
    if (plan.title) title.push('-pointsize', '28', '-gravity', 'north', '-annotate', '+0+12', plan.title);
    title.push('-define', 'png:exclude-chunk=tIME,date,time', `PNG32:${out}`);
    run(title);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  return out;
}

function main() {
  const [manifestPath, dest] = process.argv.slice(2);
  if (!manifestPath || !dest) {
    console.error('usage: labeled-sheet.mjs manifest.json out.png');
    process.exit(2);
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const out = renderSheet(manifest, dest, { base: dirname(resolve(manifestPath)) });
  console.log(out);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main();

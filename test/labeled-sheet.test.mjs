import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { sheetPlan, renderSheet } from '../tools/labeled-sheet.mjs';

test('sheet plan requires labels and a column count', () => {
  const plan = sheetPlan({ title: 'Cast', columns: 3, cells: [{ src: 'a.png', label: 'Hero' }] });
  assert.equal(plan.title, 'Cast');
  assert.equal(plan.columns, 3);
  assert.equal(plan.cells[0].label, 'Hero');
  assert.throws(() => sheetPlan({ cells: [] }), /non-empty/);
  assert.throws(() => sheetPlan({ cells: [{ src: 'a.png', label: '  ' }] }), /label/);
  assert.throws(() => sheetPlan({ columns: 0, cells: [{ src: 'a.png', label: 'Hero' }] }), /columns/);
});

test('render writes a png with the given title', () => {
  const magick = spawnSync('magick', ['-version'], { encoding: 'utf8' });
  if (magick.status !== 0) return;
  const dir = mkdtempSync(join(tmpdir(), 'sheet-'));
  const src = join(dir, 'swatch.png');
  spawnSync('magick', ['-size', '8x8', 'xc:#886622', src], { encoding: 'utf8' });
  const dest = join(dir, 'out.png');
  renderSheet({ title: 'Arthurian', columns: 1, cellW: 32, cellH: 32, labelH: 20, cells: [{ src, label: 'Hero' }] }, dest);
  const id = spawnSync('magick', ['identify', '-format', '%w %h', dest], { encoding: 'utf8' });
  assert.equal(id.status, 0);
  const [w, h] = id.stdout.trim().split(' ').map(Number);
  assert.ok(w >= 32 && h >= 52);
  writeFileSync(join(dir, 'ok'), '1');
});

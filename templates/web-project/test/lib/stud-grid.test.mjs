import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  BRICK_PER_STUD_DEN, BRICK_PER_STUD_NUM, PARTS, PLATES_PER_BRICK, STUD_PITCH_UM, StudError,
  brickHeightUm, canPlace, footprint, occupiedCells, place, plateHeightUm, requirePart, studPitchM,
} from '../../src/lib/stud-grid.js';

test('brick ratio is exact and the source stays deterministic', () => {
  assert.equal(brickHeightUm(), (STUD_PITCH_UM * BRICK_PER_STUD_NUM) / BRICK_PER_STUD_DEN);
  assert.equal(brickHeightUm(), 240_000);
  assert.equal(plateHeightUm() * PLATES_PER_BRICK, brickHeightUm());
  assert.equal(studPitchM(), 0.2);
  const src = readFileSync(new URL('../../src/lib/stud-grid.js', import.meta.url), 'utf8');
  assert.equal(/Math\.random|Date\.now|new Date/.test(src), false);
});

test('a 1x1 plate occupies one cell', () => {
  assert.deepEqual(occupiedCells(PARTS['plate-1x1'], [0, 0, 0], 0), [[0, 0, 0]]);
});

test('yaw swaps the footprint and keeps the cell count', () => {
  const part = PARTS['brick-2x4'];
  assert.deepEqual(footprint(part, 0), [2, 4]);
  assert.deepEqual(footprint(part, 180), [2, 4]);
  assert.deepEqual(footprint(part, 90), [4, 2]);
  assert.deepEqual(footprint(part, 270), [4, 2]);
  const flat = occupiedCells(part, [0, 0, 0], 0);
  const turned = occupiedCells(part, [0, 0, 0], 90);
  assert.equal(flat.length, 24);
  assert.equal(turned.length, 24);
  assert.notDeepEqual(flat, turned);
});

test('occupancy is stable and a plate stacks on a brick', () => {
  const part = PARTS['brick-2x4'];
  assert.deepEqual(occupiedCells(part, [1, 2, 3], 0), occupiedCells(part, [1, 2, 3], 0));
  const world = place(new Set(), PARTS['brick-1x1'], [0, 0, 0], 0);
  assert.equal(canPlace(world, PARTS['plate-1x1'], [0, 3, 0], 0), true);
  const stacked = place(world, PARTS['plate-1x1'], [0, 3, 0], 0);
  assert.equal(stacked.has('0,3,0'), true);
  assert.equal(stacked.size, 4);
  assert.equal(world.size, 3);
});

test('overlap is rejected and bad input throws', () => {
  const world = place(new Set(), PARTS['brick-1x1'], [0, 0, 0], 0);
  assert.equal(canPlace(world, PARTS['plate-1x1'], [0, 0, 0], 0), false);
  assert.throws(() => place(world, PARTS['plate-1x1'], [0, 0, 0], 0), StudError);
  assert.equal(world.size, 3);
  assert.throws(() => footprint(PARTS['brick-1x1'], 45), StudError);
  assert.throws(() => occupiedCells(PARTS['plate-1x1'], [0, 0, 0.5], 0), StudError);
  assert.throws(() => requirePart('slime'), StudError);
  assert.throws(() => footprint({ name: 'bad', studsX: 0, studsZ: 1, plates: 1 }, 0), StudError);
});

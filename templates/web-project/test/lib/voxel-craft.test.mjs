import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOCKS, BLOCK_COLOR, VOXEL_M, createWorld, getBlock, setBlock, columnHeight,
  createInventory, tryMine, tryPlace, recipes, tryCraft, stampCost, tryStamp,
} from '../../src/lib/voxel-craft.js';

const SEED = 1234;

test('constants and colors', () => {
  assert.equal(VOXEL_M, 0.0625);
  for (const [name, id] of Object.entries(BLOCKS)) if (name !== 'air') assert.match(BLOCK_COLOR[id], /^#[0-9a-f]{6}$/);
});

test('columnHeight is stable for a seed and in range', () => {
  const a = [], b = [];
  for (let x = -20; x <= 20; x += 5) for (let z = -20; z <= 20; z += 5) { a.push(columnHeight(SEED, x, z)); b.push(columnHeight(SEED, x, z)); }
  assert.deepEqual(a, b);
  assert.ok(a.every((h) => h >= 16 && h <= 32));
  const w = createWorld(SEED), h = columnHeight(SEED, 3, 5);
  assert.notEqual(getBlock(w, 3, h, 5), BLOCKS.air);
  assert.equal(getBlock(w, 3, h + 12, 5), BLOCKS.air);
  assert.equal(getBlock(w, 3, -5, 5), BLOCKS.stone);
  assert.deepEqual(columnHeight(SEED, 3, 5), h);
});

test('mine air fails with empty', () => {
  const w = createWorld(SEED), inv = createInventory();
  assert.deepEqual(tryMine(w, inv, 3, 60, 5, { hasPick: true }), { ok: false, reason: 'empty' });
});

test('mine grass drops dirt', () => {
  const w = createWorld(SEED), inv = createInventory();
  setBlock(w, 0, 40, 40, BLOCKS.grass);
  const r = tryMine(w, inv, 0, 40, 40, { hasPick: false });
  assert.equal(r.ok, true);
  assert.equal(getBlock(w, 0, 40, 40), BLOCKS.air);
  assert.equal(inv[BLOCKS.dirt], 1);
  assert.equal(inv[BLOCKS.grass], 0);
});

test('mine stone without pick fails and block remains; with pick succeeds', () => {
  const w = createWorld(SEED), inv = createInventory();
  assert.equal(getBlock(w, 2, -3, 2), BLOCKS.stone);
  assert.deepEqual(tryMine(w, inv, 2, -3, 2, { hasPick: false }), { ok: false, reason: 'need-pick' });
  assert.equal(getBlock(w, 2, -3, 2), BLOCKS.stone);
  assert.equal(inv[BLOCKS.stone], 0);
  const r = tryMine(w, inv, 2, -3, 2, { hasPick: true });
  assert.equal(r.ok, true);
  assert.equal(getBlock(w, 2, -3, 2), BLOCKS.air);
  assert.equal(inv[BLOCKS.stone], 1);
});

test('leaves drop nothing', () => {
  const w = createWorld(SEED), inv = createInventory();
  setBlock(w, 0, 50, 50, BLOCKS.leaf);
  assert.equal(tryMine(w, inv, 0, 50, 50, {}).ok, true);
  assert.ok(Object.entries(inv).every(([, n]) => n === 0));
});

test('place floating fails; against a solid neighbor succeeds', () => {
  const w = createWorld(SEED), inv = createInventory();
  assert.deepEqual(tryPlace(w, inv, 0, 60, 60, BLOCKS.dirt), { ok: false, reason: 'no-item' });
  inv[BLOCKS.dirt] = 2;
  assert.deepEqual(tryPlace(w, inv, 0, 60, 60, BLOCKS.dirt), { ok: false, reason: 'floating' });
  assert.equal(getBlock(w, 0, 60, 60), BLOCKS.air);
  assert.equal(inv[BLOCKS.dirt], 2);
  assert.deepEqual(tryPlace(w, inv, 2, -3, 2, BLOCKS.dirt), { ok: false, reason: 'occupied' });
  const h = columnHeight(SEED, 40, 40);
  const r = tryPlace(w, inv, 40, h + 1, 40, BLOCKS.dirt);
  assert.equal(r.ok, true);
  assert.equal(getBlock(w, 40, h + 1, 40), BLOCKS.dirt);
  assert.equal(inv[BLOCKS.dirt], 1);
});

test('planks recipe: 1 log -> 4 plank by hand', () => {
  const inv = createInventory();
  assert.equal(tryCraft(inv, 'planks', {}).reason, 'need-materials');
  inv[BLOCKS.log] = 1;
  assert.equal(tryCraft(inv, 'planks', {}).ok, true);
  assert.equal(inv[BLOCKS.plank], 4);
  assert.equal(inv[BLOCKS.log], 0);
  assert.equal(tryCraft(inv, 'nope', {}).reason, 'unknown-recipe');
});

test('pick is stored as inventory key and needs a workbench', () => {
  const inv = createInventory();
  inv[BLOCKS.stone] = 3; inv[BLOCKS.stick] = 2;
  assert.equal(tryCraft(inv, 'pick', {}).reason, 'need-station');
  assert.equal(tryCraft(inv, 'pick', { nearWorkbench: true }).ok, true);
  assert.equal(inv.pick, 1);
});

test('pizza needs an oven', () => {
  const inv = createInventory();
  inv[BLOCKS.wheat] = 2; inv[BLOCKS.cheese] = 1;
  assert.equal(tryCraft(inv, 'pizza', { nearWorkbench: true }).reason, 'need-station');
  assert.equal(inv[BLOCKS.wheat], 2);
  assert.equal(tryCraft(inv, 'pizza', { nearOven: true }).ok, true);
  assert.equal(inv[BLOCKS.pizza], 1);
});

test('recipes list is exact and a copy', () => {
  const r = recipes();
  assert.deepEqual(r.map((x) => x.id), ['planks', 'sticks', 'workbench', 'pick', 'bricks', 'glass', 'oven', 'panels', 'pizza']);
  r[0].in[BLOCKS.log] = 99;
  assert.equal(recipes()[0].in[BLOCKS.log], 1);
});

test('microcenter stamp with 8 panel places glass; with 0 panel needs materials', () => {
  const w = createWorld(SEED), inv = createInventory();
  assert.deepEqual(stampCost('microcenter').in, { [BLOCKS.panel]: 8 });
  assert.deepEqual(tryStamp(w, inv, 'microcenter', 100, 40, 100), { ok: false, reason: 'need-materials' });
  assert.equal(getBlock(w, 101, 43, 100), BLOCKS.air);
  inv[BLOCKS.panel] = 8;
  const r = tryStamp(w, inv, 'microcenter', 100, 40, 100);
  assert.equal(r.ok, true);
  assert.equal(inv[BLOCKS.panel], 0);
  assert.equal(getBlock(w, 101, 43, 100), BLOCKS.glass);
  assert.equal(getBlock(w, 105, 41, 100), BLOCKS.air);
  assert.equal(getBlock(w, 103, 40, 103), BLOCKS.brick);
  assert.equal(getBlock(w, 100, 42, 103), BLOCKS.panel);
});

test('stamp is blocked by solid cells, grass may be overwritten', () => {
  const w = createWorld(SEED), inv = createInventory();
  inv[BLOCKS.panel] = 8;
  setBlock(w, 103, 42, 103, BLOCKS.stone);
  assert.deepEqual(tryStamp(w, inv, 'microcenter', 100, 40, 100), { ok: false, reason: 'blocked' });
  assert.equal(inv[BLOCKS.panel], 8);
  setBlock(w, 103, 42, 103, BLOCKS.grass);
  assert.equal(tryStamp(w, inv, 'microcenter', 100, 40, 100).ok, true);
});

test('pizza stamp spends oven, brick, plank and puts an oven inside', () => {
  const w = createWorld(SEED), inv = createInventory();
  inv[BLOCKS.oven] = 1; inv[BLOCKS.brick] = 4; inv[BLOCKS.plank] = 4;
  const r = tryStamp(w, inv, 'pizza', 100, 40, 100);
  assert.equal(r.ok, true);
  assert.equal(inv[BLOCKS.oven] + inv[BLOCKS.brick] + inv[BLOCKS.plank], 0);
  assert.equal(getBlock(w, 101, 41, 104), BLOCKS.oven);
  assert.equal(getBlock(w, 103, 41, 100), BLOCKS.air);
  assert.equal(getBlock(w, 103, 40, 103), BLOCKS.plank);
});

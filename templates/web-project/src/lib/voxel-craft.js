// voxel-craft.js: pure ESM voxel world, mine/place/craft/stamp rules. No DOM, no imports.
// Same API as microblocks/ARCHITECTURE.md "Voxel library". A voxel is 0.125 m.
// Inventory keys are block ids (numbers) plus the non-block key `pick`.
// Every try* returns { ok:true, ... } or { ok:false, reason } where reason is one of
// empty | need-pick | no-item | occupied | floating | unknown-recipe | need-station | need-materials | blocked.

export const VOXEL_M = 0.0625; // 16 blocks per metre. A Minecraft block is 1 m.
export const CHUNK = 16;

export const BLOCKS = {
  air: 0, grass: 1, dirt: 2, stone: 3, log: 4, leaf: 5, sand: 6, clay: 7,
  copper: 8, coal: 9, carrot: 10, wheat: 11, cheese: 12,
  plank: 13, stick: 14, brick: 15, glass: 16, workbench: 17,
  oven: 18, pizza: 19, panel: 20,
};

export const BLOCK_COLOR = {
  [BLOCKS.grass]: '#5a9e3a', [BLOCKS.dirt]: '#7a5230', [BLOCKS.stone]: '#7d8087',
  [BLOCKS.log]: '#5b3d22', [BLOCKS.leaf]: '#2f7a2c', [BLOCKS.sand]: '#e0cf8a',
  [BLOCKS.clay]: '#a8745c', [BLOCKS.copper]: '#c8703a', [BLOCKS.coal]: '#2a2a30',
  [BLOCKS.carrot]: '#f08a1c', [BLOCKS.wheat]: '#d8b84a', [BLOCKS.cheese]: '#f4c430',
  [BLOCKS.plank]: '#b98a4e', [BLOCKS.stick]: '#8a6a3a', [BLOCKS.brick]: '#a04a3a',
  [BLOCKS.glass]: '#a8d8e8', [BLOCKS.workbench]: '#8c5a2a', [BLOCKS.oven]: '#4a4a52',
  [BLOCKS.pizza]: '#e8a040', [BLOCKS.panel]: '#3a6a9a',
};

const NEEDS_PICK = new Set([BLOCKS.stone, BLOCKS.copper, BLOCKS.coal, BLOCKS.cheese]);
const BLOCK_IDS = Object.values(BLOCKS).filter((v) => v > 0);

// ---------- deterministic noise ----------
function hash(seed, a, b, c = 0) {
  let h = Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(a | 0, 0x85ebca6b) ^ Math.imul(b | 0, 0xc2b2ae35) ^ Math.imul(c | 0, 0x27d4eb2f);
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d); h ^= h >>> 12; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
  return h >>> 0;
}
const unit = (seed, a, b, c) => hash(seed, a, b, c) / 4294967296;
const smooth = (t) => t * t * (3 - 2 * t);
function valueNoise(seed, x, z, scale) {
  const fx = x / scale, fz = z / scale, x0 = Math.floor(fx), z0 = Math.floor(fz);
  const tx = smooth(fx - x0), tz = smooth(fz - z0);
  const a = unit(seed, x0, z0, 1), b = unit(seed, x0 + 1, z0, 1), c = unit(seed, x0, z0 + 1, 1), d = unit(seed, x0 + 1, z0 + 1, 1);
  return (a + (b - a) * tx) * (1 - tz) + (c + (d - c) * tx) * tz;
}

/** Surface y (top solid voxel) of column x,z: seeded value noise, 16..32 (about 1–2 m). Pure. */
export function columnHeight(seed, x, z) {
  const n = valueNoise(seed, x, z, 48) * 0.65 + valueNoise(seed + 7, x, z, 16) * 0.35;
  return 16 + Math.min(16, Math.floor(n * 17));
}

/** Perring Parkway: brick road at the surface for x -48..48, z -6..6 (the z === 0 centre line stays grass). */
export function isParkway(x, z) { return x >= -48 && x <= 48 && z >= -6 && z <= 6 && z !== 0; }

function isTreeOrigin(seed, x, z) {
  if (unit(seed, x, z, 2) >= 0.006) return false;
  if (x >= -52 && x <= 52 && z >= -8 && z <= 8) return false;
  return columnHeight(seed, x, z) > 9;
}

function treeBlock(seed, x, y, z) {
  for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
    const tx = x + dx, tz = z + dz;
    if (!isTreeOrigin(seed, tx, tz)) continue;
    const base = columnHeight(seed, tx, tz), ry = y - base;
    if (dx === 0 && dz === 0 && ry >= 1 && ry <= 4) return BLOCKS.log;
    const r = Math.max(Math.abs(dx), Math.abs(dz)), m = Math.abs(dx) + Math.abs(dz);
    if ((ry === 4 || ry === 5) && r <= 2 && m <= 3) return BLOCKS.leaf;
    if (ry === 6 && m <= 1) return BLOCKS.leaf;
  }
  return 0;
}

function generated(seed, x, y, z, h) {
  if (y > h) {
    const t = treeBlock(seed, x, y, z);
    if (t) return t;
    if (y === h + 1 && h > 18 && !isParkway(x, z) && !(z === 0 && x >= -48 && x <= 48)) {
      const r = unit(seed, x, z, 3);
      if (r < 0.012) return BLOCKS.carrot;
      if (r < 0.024) return BLOCKS.wheat;
    }
    return 0;
  }
  if (y === h) return isParkway(x, z) ? BLOCKS.brick : h <= 9 ? BLOCKS.sand : BLOCKS.grass;
  if (y >= h - 3) return BLOCKS.dirt;
  const r = unit(seed, x >> 1, y >> 1, (z >> 1) + 4096 * 5) * 1000;
  if (r < 14) return BLOCKS.coal;
  if (r < 24) return BLOCKS.copper;
  if (r < 31 && y < 6) return BLOCKS.cheese;
  if (r < 40 && y < 4) return BLOCKS.clay;
  return BLOCKS.stone;
}

function generateChunk(seed, cx, cy, cz) {
  const data = new Uint8Array(CHUNK * CHUNK * CHUNK);
  for (let lz = 0; lz < CHUNK; lz++) for (let lx = 0; lx < CHUNK; lx++) {
    const x = cx * CHUNK + lx, z = cz * CHUNK + lz, h = columnHeight(seed, x, z);
    for (let ly = 0; ly < CHUNK; ly++) data[(ly * CHUNK + lz) * CHUNK + lx] = generated(seed, x, cy * CHUNK + ly, z, h);
  }
  return data;
}

// ---------- world ----------
export function createWorld(seed = 1) { return { seed: seed | 0, chunks: new Map() }; }

function chunkFor(world, x, y, z) {
  const cx = Math.floor(x / CHUNK), cy = Math.floor(y / CHUNK), cz = Math.floor(z / CHUNK), key = `${cx},${cy},${cz}`;
  let c = world.chunks.get(key);
  if (!c) { c = generateChunk(world.seed, cx, cy, cz); world.chunks.set(key, c); }
  return c;
}
const idx = (x, y, z) => (((y & 15) * CHUNK + (z & 15)) * CHUNK) + (x & 15);

export function getBlock(world, x, y, z) { return chunkFor(world, x, y, z)[idx(x, y, z)]; }
export function setBlock(world, x, y, z, id) { chunkFor(world, x, y, z)[idx(x, y, z)] = id; }

// ---------- inventory, mine, place ----------
export function createInventory() {
  const inv = { pick: 0 };
  for (const id of BLOCK_IDS) inv[id] = 0;
  return inv;
}

export function tryMine(world, inv, x, y, z, { hasPick = false } = {}) {
  const id = getBlock(world, x, y, z);
  if (id === BLOCKS.air) return { ok: false, reason: 'empty' };
  if (NEEDS_PICK.has(id) && !hasPick) return { ok: false, reason: 'need-pick' };
  const drop = id === BLOCKS.grass ? BLOCKS.dirt : id === BLOCKS.leaf ? 0 : id;
  setBlock(world, x, y, z, BLOCKS.air);
  if (drop) inv[drop] = (inv[drop] || 0) + 1;
  return { ok: true, id, drop };
}

const NEIGHBORS = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
export function tryPlace(world, inv, x, y, z, id) {
  if (!(id > 0) || !((inv[id] || 0) > 0)) return { ok: false, reason: 'no-item' };
  if (getBlock(world, x, y, z) !== BLOCKS.air) return { ok: false, reason: 'occupied' };
  if (!NEIGHBORS.some(([dx, dy, dz]) => getBlock(world, x + dx, y + dy, z + dz) !== BLOCKS.air)) return { ok: false, reason: 'floating' };
  setBlock(world, x, y, z, id);
  inv[id] -= 1;
  return { ok: true, id };
}

// ---------- recipes ----------
const B = BLOCKS;
const RECIPES = [
  { id: 'planks', station: 'hand', in: { [B.log]: 1 }, out: { [B.plank]: 4 } },
  { id: 'sticks', station: 'hand', in: { [B.plank]: 2 }, out: { [B.stick]: 4 } },
  { id: 'workbench', station: 'hand', in: { [B.plank]: 4 }, out: { [B.workbench]: 1 } },
  { id: 'pick', station: 'workbench', in: { [B.stone]: 3, [B.stick]: 2 }, out: { pick: 1 } },
  { id: 'bricks', station: 'workbench', in: { [B.stone]: 2 }, out: { [B.brick]: 2 } },
  { id: 'glass', station: 'workbench', in: { [B.sand]: 2 }, out: { [B.glass]: 2 } },
  { id: 'oven', station: 'workbench', in: { [B.brick]: 4, [B.coal]: 1 }, out: { [B.oven]: 1 } },
  { id: 'panels', station: 'workbench', in: { [B.copper]: 4, [B.glass]: 2, [B.brick]: 4 }, out: { [B.panel]: 8 } },
  { id: 'pizza', station: 'oven', in: { [B.wheat]: 2, [B.cheese]: 1 }, out: { [B.pizza]: 1 } },
];
const copyRecipe = (r) => ({ id: r.id, station: r.station, in: { ...r.in }, out: { ...r.out } });
export function recipes() { return RECIPES.map(copyRecipe); }

const canAfford = (inv, cost) => Object.entries(cost).every(([k, n]) => (inv[k] || 0) >= n);
const spend = (inv, cost) => { for (const [k, n] of Object.entries(cost)) inv[k] = (inv[k] || 0) - n; };

export function tryCraft(inv, recipeId, { nearWorkbench = false, nearOven = false } = {}) {
  const r = RECIPES.find((x) => x.id === recipeId);
  if (!r) return { ok: false, reason: 'unknown-recipe' };
  if (r.station === 'workbench' && !nearWorkbench) return { ok: false, reason: 'need-station' };
  if (r.station === 'oven' && !nearOven) return { ok: false, reason: 'need-station' };
  if (!canAfford(inv, r.in)) return { ok: false, reason: 'need-materials' };
  spend(inv, r.in);
  for (const [k, n] of Object.entries(r.out)) inv[k] = (inv[k] || 0) + n;
  return { ok: true, recipe: r.id, out: { ...r.out } };
}

// ---------- stamps ----------
const STAMPS = {
  microcenter: { size: [12, 8, 7], in: { [B.panel]: 8 }, out: 'Microcenter: 12x8x7, panel walls, glass front, air door, brick floor' },
  pizza: { size: [8, 6, 6], in: { [B.oven]: 1, [B.brick]: 4, [B.plank]: 4 }, out: 'Pizza place: 8x6x6, brick walls, plank floor, oven inside, air door' },
};

export function stampCost(kind) {
  const s = STAMPS[kind];
  return s ? { in: { ...s.in }, out: s.out, size: [...s.size] } : null;
}

function stampBlock(kind, lx, ly, lz, [w, h, d]) {
  const edgeX = lx === 0 || lx === w - 1, edgeZ = lz === 0 || lz === d - 1;
  if (kind === 'microcenter') {
    if (ly === 0) return B.brick;
    if (ly === h - 1) return B.panel;
    if (!edgeX && !edgeZ) return B.air;
    if (lz === 0) {
      if ((lx === 5 || lx === 6) && ly <= 2) return B.air;
      return ly >= 2 && ly <= 5 && lx >= 1 && lx <= w - 2 ? B.glass : B.panel;
    }
    return B.panel;
  }
  if (ly === 0) return B.plank;
  if (ly === h - 1) return B.brick;
  if (lx === 1 && ly === 1 && lz === d - 2) return B.oven;
  if (!edgeX && !edgeZ) return B.air;
  if (lz === 0 && (lx === 3 || lx === 4) && ly <= 2) return B.air;
  return B.brick;
}

export function tryStamp(world, inv, kind, ox, oy, oz) {
  const s = STAMPS[kind];
  if (!s) return { ok: false, reason: 'unknown-stamp' };
  if (!canAfford(inv, s.in)) return { ok: false, reason: 'need-materials' };
  const [w, h, d] = s.size;
  for (let y = 0; y < h; y++) for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) {
    const cur = getBlock(world, ox + x, oy + y, oz + z);
    if (cur !== B.air && cur !== B.grass) return { ok: false, reason: 'blocked' };
  }
  spend(inv, s.in);
  for (let y = 0; y < h; y++) for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) setBlock(world, ox + x, oy + y, oz + z, stampBlock(kind, x, y, z, s.size));
  return { ok: true, kind, origin: [ox, oy, oz], size: [w, h, d] };
}

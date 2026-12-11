// stud-grid.js: construction-toy brick occupancy. No DOM, no imports, no clock, no unseeded rng.
// A stud is 0.20 m. Brick height is 6/5 of the pitch (real 8 mm / 9.6 mm). A plate is 1/3 of a brick.
// Cells are integer studs in x and z and integer plates in y. Yaw is a quarter turn only.
// This is not voxel-craft: a part has a footprint, and 90/270 swap width and depth.
// The Python twin lives in the Arthurian repo at src/arthurian/stud.py. Keep the numbers the same.

export const STUD_PITCH_UM = 200_000;
export const BRICK_PER_STUD_NUM = 6;
export const BRICK_PER_STUD_DEN = 5;
export const PLATES_PER_BRICK = 3;
export const YAWS = Object.freeze([0, 90, 180, 270]);

export class StudError extends Error {
  constructor(message) {
    super(message);
    this.name = 'StudError';
  }
}

export function brickHeightUm() {
  const height = STUD_PITCH_UM * BRICK_PER_STUD_NUM;
  if (height % BRICK_PER_STUD_DEN !== 0) throw new StudError('brick height is not an integer number of micrometers');
  return height / BRICK_PER_STUD_DEN;
}

export function plateHeightUm() {
  const height = brickHeightUm();
  if (height % PLATES_PER_BRICK !== 0) throw new StudError('plate height does not divide a brick');
  return height / PLATES_PER_BRICK;
}

export function studPitchM() {
  return STUD_PITCH_UM / 1_000_000;
}

export const PARTS = Object.freeze({
  'plate-1x1': Object.freeze({ name: 'plate-1x1', studsX: 1, studsZ: 1, plates: 1 }),
  'brick-1x1': Object.freeze({ name: 'brick-1x1', studsX: 1, studsZ: 1, plates: PLATES_PER_BRICK }),
  'brick-2x4': Object.freeze({ name: 'brick-2x4', studsX: 2, studsZ: 4, plates: PLATES_PER_BRICK }),
});

export function requirePart(name) {
  const part = PARTS[name];
  if (!part) throw new StudError(`unknown part ${name}`);
  return part;
}

export function footprint(part, yaw) {
  if (!YAWS.includes(yaw)) throw new StudError(`yaw must be one of ${YAWS.join(', ')}`);
  if (part.studsX < 1 || part.studsZ < 1 || part.plates < 1) throw new StudError(`${part.name} has a non-positive size`);
  if (yaw === 90 || yaw === 270) return [part.studsZ, part.studsX];
  return [part.studsX, part.studsZ];
}

export function occupiedCells(part, origin, yaw) {
  if (!Array.isArray(origin) || origin.length !== 3 || origin.some((v) => !Number.isInteger(v))) {
    throw new StudError('origin must be three ints (stud x, plate y, stud z)');
  }
  const [ox, oy, oz] = origin;
  const [width, depth] = footprint(part, yaw);
  const cells = [];
  for (let x = ox; x < ox + width; x += 1) {
    for (let z = oz; z < oz + depth; z += 1) {
      for (let y = oy; y < oy + part.plates; y += 1) cells.push([x, y, z]);
    }
  }
  return cells;
}

const key = (x, y, z) => `${x},${y},${z}`;

export function canPlace(world, part, origin, yaw) {
  for (const [x, y, z] of occupiedCells(part, origin, yaw)) if (world.has(key(x, y, z))) return false;
  return true;
}

export function place(world, part, origin, yaw) {
  const next = new Set(world);
  for (const [x, y, z] of occupiedCells(part, origin, yaw)) {
    const id = key(x, y, z);
    if (next.has(id)) throw new StudError(`${part.name} at ${origin.join(',')} yaw ${yaw} overlaps occupied cells`);
    next.add(id);
  }
  return next;
}

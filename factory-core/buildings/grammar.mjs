// Facade grammar: lot {footprint:{w,d}, storeys, style, seed} -> placements [{module,x,y,z,rotY,variant,custom?}].
// Pure and deterministic: no I/O, no Math.random, numbers rounded to 1e-6, a fixed emission order. Same lot -> same JSON bytes.
//   facade := groundFloor upperFloor{storeys-1} cornice roof        bay := window | blind | door (ground) | shopfront (ground)
// Lot space: metres, Y up. The front face runs along +X from (0,0,0) to (w,0,0) facing +Z (the street); the building fills
// z in [-d, 0]. Faces go round counter-clockwise seen from above: front (rotY 0), right (90), back (180), left (270).
import { CATALOGUE, GRID, STOREY, GROUND, CORNICE_H, COURSE_H, ROOF_RUN, ROOF_RISE, MANSARD_RISE, STYLES } from './kit.mjs';

export const q = (v) => { const r = Math.round(v * 1e6) / 1e6; return r === 0 ? 0 : r; };
export function fnv1a(str) { let h = 0x811c9dc5; for (const b of new TextEncoder().encode(str)) { h ^= b; h = Math.imul(h, 0x01000193) >>> 0; } return h >>> 0; }
/** mulberry32 stream seeded by FNV-1a of "<style>:<seed>"; integer maths only, so ports reproduce it exactly. */
export function rng(seedStr) {
  let a = fnv1a(seedStr);
  const nextU32 = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return (t ^ (t >>> 14)) >>> 0; };
  const next = () => nextU32() / 4294967296;
  return { next, int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)), chance: (p) => next() < p, pick: (arr) => arr[Math.floor(next() * arr.length)] };
}
export const storeyBase = (k) => (k === 0 ? 0 : q(GROUND + STOREY * (k - 1)));
export const storeyHeight = (k) => (k === 0 ? GROUND : STOREY);
export const wallTop = (storeys) => storeyBase(storeys);
const onGrid = (v, g = GRID) => Math.abs(v / g - Math.round(v / g)) < 1e-6;

/** Faces of a w x d footprint: origin (x,z), unit direction along the face, length, rotY. */
export function faces(w, d) {
  return {
    front: { rotY: 0, o: [0, 0], u: [1, 0], len: w },
    right: { rotY: 90, o: [w, 0], u: [0, -1], len: d },
    back: { rotY: 180, o: [w, -d], u: [-1, 0], len: w },
    left: { rotY: 270, o: [0, -d], u: [0, 1], len: d },
  };
}
const at = (f, s) => [q(f.o[0] + f.u[0] * s), q(f.o[1] + f.u[1] * s)];

/** Check and normalise a lot. Returns {lot, errors}. */
export function normalizeLot(lot) {
  const errors = [], L = lot && typeof lot === 'object' ? lot : {};
  const w = L.footprint?.w, d = L.footprint?.d, storeys = L.storeys, style = L.style;
  if (!(typeof w === 'number' && w >= 2 && w <= 200) || !onGrid(w)) errors.push(`lot.footprint.w must be a multiple of ${GRID} m in 2..200 (got ${w})`);
  if (!(typeof d === 'number' && d >= 4 && d <= 100) || !onGrid(d, 1)) errors.push(`lot.footprint.d must be a whole number of metres in 4..100 (pitched roof rows are 0.5 m per side) (got ${d})`);
  if (!(Number.isInteger(storeys) && storeys >= 1 && storeys <= 8)) errors.push(`lot.storeys must be an integer 1..8 (got ${storeys})`);
  if (!STYLES.includes(style)) errors.push(`lot.style must be one of ${STYLES.join(', ')} (got ${style})`);
  if (L.seed !== undefined && !(typeof L.seed === 'string' || Number.isInteger(L.seed))) errors.push('lot.seed must be an integer or a string');
  const out = { ...(L.id !== undefined ? { id: String(L.id) } : {}), footprint: { w: q(w), d: q(d) }, storeys, style, seed: L.seed ?? 0 };
  for (const k of ['origin', 'rotY', 'block']) if (L[k] !== undefined) out[k] = L[k];
  return { lot: out, errors };
}

// ---------------- style plans ----------------
const LOOK = {
  georgian_terrace: { stock: 0.8, stucco: 0.5, broken: 0.02 },
  early_victorian_shop: { stock: 0.6, stucco: 0, broken: 0.03 },
  warehouse: { stock: 0.3, stucco: 0, broken: 0.08 },
  workhouse: { stock: 0.5, stucco: 0, broken: 0.05 },
};
const win = (variant, custom = 0) => ({ module: 'wall_window_sash', width: 2, variant, custom });
const seg = (module, variant = 'default', custom = 0) => ({ module, width: CATALOGUE[module].width, variant, custom });

// Bay plan for the front face: rows[k] = list of bay items, each 2 m (shopfront_wide = 4 m, 2 bays).
function frontPlan(style, nb, storeys, R, look) {
  const rows = [], bits = (lit = 0.12) => (R.chance(lit) ? 1 : 0) | (R.chance(look.brokenP) ? 2 : 0);
  if (style === 'georgian_terrace') {
    const door = nb === 1 ? 0 : (R.chance(0.5) ? 0 : nb - 1), blind = Array.from({ length: nb }, (_, i) => i !== door && R.chance(0.1));
    rows.push(Array.from({ length: nb }, (_, i) => (i === door ? seg('wall_door_georgian', 'fanlight') : win('6over6', bits()))));
    for (let k = 1; k < storeys; k++) rows.push(Array.from({ length: nb }, (_, i) => (blind[i] && k > 0 ? { blind: true } : win(k === storeys - 1 && storeys > 3 ? '2over2' : '6over6', bits()))));
    return { rows, door };
  }
  if (style === 'early_victorian_shop') {
    const g = []; let i = 0, first = null;
    while (i < nb) { const sign = R.int(1, 5) << 2; if (nb - i >= 2 && R.chance(0.6)) { g.push(seg('shopfront_wide', 'default', sign)); first ??= i; i += 2; } else { g.push(seg('shopfront_narrow', 'default', sign)); first ??= i; i += 1; } }
    rows.push(g);
    const bay = nb >= 2 && R.chance(0.5) ? Math.floor(nb / 2) : -1;
    for (let k = 1; k < storeys; k++) rows.push(Array.from({ length: nb }, (_, j) => (k === 1 && j === bay ? seg('wall_window_bay', 'default', bits(0.2)) : win('2over2', bits()))));
    return { rows, door: -1, flap: 0 };
  }
  if (style === 'warehouse') {
    const door = R.int(0, nb - 1);
    for (let k = 0; k < storeys; k++) rows.push(Array.from({ length: nb }, (_, i) => (k === 0 && i === door ? seg('wall_door_georgian', 'plain') : win('6over6', bits(0.05)))));
    return { rows, door };
  }
  const door = Math.floor(nb / 2); // workhouse: symmetrical, central entrance
  for (let k = 0; k < storeys; k++) rows.push(Array.from({ length: nb }, (_, i) => (k === 0 && i === door ? seg('wall_door_georgian', 'fanlight') : win('6over6', bits(0.08)))));
  return { rows, door };
}
function backPlan(nb, storeys, R, look) {
  const rows = [];
  for (let k = 0; k < storeys; k++) rows.push(Array.from({ length: nb }, (_, i) => (k === 0 && i === 0 ? seg('wall_door_georgian', 'plain') : win('2over2', (R.chance(0.1) ? 1 : 0) | (R.chance(look.brokenP) ? 2 : 0)))));
  return rows;
}
// Expand a row of bays to wall segments along a face of length L: [pilaster?] bays [filler?] (filler: pilaster or wall_plain).
function expandRow(items, L, k, stuccoGround) {
  const nb = Math.floor(L / 2 + 1e-9), r = q(L - 2 * nb), out = [], plain = k === 0 && stuccoGround ? 'stucco_ground_floor' : 'wall_plain';
  if (r >= GRID) out.push(seg('pilaster'));
  for (const it of items) { if (it.blind) out.push(seg(plain), seg(plain)); else out.push(it); }
  if (r === 1) out.push(seg('pilaster')); else if (r === 1.5) out.push(seg(plain));
  return { segs: out, offset: r >= GRID ? GRID : 0 };
}

/** Run the grammar. Throws {code:'BAD_INPUT', details} on a bad lot. kit: optional catalogue (kit.json modules). */
export function facade(lotIn, { kit } = {}) {
  const { lot, errors } = normalizeLot(lotIn);
  if (errors.length) throw Object.assign(new Error(`bad lot: ${errors[0]}`), { code: 'BAD_INPUT', details: errors });
  const cat = kit || CATALOGUE, { w, d } = lot.footprint, { storeys, style } = lot, F = faces(w, d);
  const R = rng(`${style}:${lot.seed}`), base = LOOK[style];
  const look = { brick: R.chance(base.stock) ? 'brick_london_stock' : 'brick_red_flemish', soot: R.int(0, 3), stucco: R.chance(base.stucco) };
  look.brokenP = base.broken * (1 + look.soot);
  const H = wallTop(storeys), P = [];
  const put = (module, x, y, z, rotY, variant = 'default', custom = 0) => {
    if (!cat[module]) throw Object.assign(new Error(`kit has no module ${module} (needed by style ${style})`), { code: 'BAD_INPUT' });
    P.push({ module, x: q(x), y: q(y), z: q(z), rotY, variant, ...(custom ? { custom } : {}) });
  };
  const nbW = Math.floor(w / 2 + 1e-9);
  const front = frontPlan(style, nbW, storeys, R, look), back = backPlan(nbW, storeys, R, look);
  let doorS = -1, flapS = -1;
  // walls: front, right, back, left; storey by storey
  for (const [name, f] of Object.entries(F)) {
    for (let k = 0; k < storeys; k++) {
      let row;
      if (name === 'front' || name === 'back') {
        const items = name === 'front' ? front.rows[k] : back[k], ex = expandRow(items, f.len, k, name === 'front' && look.stucco);
        row = ex.segs;
        if (name === 'front' && k === 0) { let s = 0; for (const sg of row) { if (sg.module === 'wall_door_georgian') doorS = s; if (sg.module.startsWith('shopfront') && flapS < 0) flapS = s; s += sg.width; } }
      } else { row = []; let s = 0; while (s < f.len - 1e-9) { const m = f.len - s >= 1 ? 'wall_plain' : 'pilaster'; row.push(seg(m)); s += CATALOGUE[m].width; } }
      let s = 0;
      for (const sg of row) { const [x, z] = at(f, s); put(sg.module, x, storeyBase(k), z, f.rotY, sg.variant, sg.custom); s = q(s + (cat[sg.module]?.width ?? sg.width)); }
    }
  }
  // corners: quoins at the start of every face, every storey
  for (const f of Object.values(F)) for (let k = 0; k < storeys; k++) { const [x, z] = at(f, 0); put('corner_out', x, storeyBase(k), z, f.rotY); }
  // trims on front/back: string courses, cornice, parapet
  const strings = style === 'workhouse' ? Array.from({ length: storeys - 1 }, (_, k) => storeyBase(k + 1)) : style === 'warehouse' || storeys < 2 ? [] : [GROUND];
  const parapetOn = style === 'georgian_terrace' ? ['front'] : style === 'workhouse' ? ['front', 'back'] : [];
  for (const name of ['front', 'back']) {
    const f = F[name], tile = (module, y) => { for (let s = 0; s < f.len - 1e-9; s = q(s + GRID)) { const [x, z] = at(f, s); put(module, x, y, z, f.rotY); } };
    for (const y of strings) tile('string_course', y);
    tile('cornice', H);
    if (parapetOn.includes(name)) tile('parapet', q(H + CORNICE_H));
  }
  // roof: rows of 0.5 m tiles up each side from the cornice top to the ridge; workhouse has a mansard first row
  const RB = q(H + CORNICE_H), n = Math.round(d / 2 / ROOF_RUN), rows = [];
  let y = RB;
  for (let i = 0; i < n; i++) { const mans = style === 'workhouse' && i === 0; rows.push({ y, module: mans ? 'roof_slate_mansard' : 'roof_slate_slope', gable: mans ? 'mansard' : 'rake' }); y = q(y + (mans ? MANSARD_RISE : ROOF_RISE)); }
  const apex = y, cols = Math.round(w / GRID);
  rows.forEach((r, i) => { for (let c = 0; c < cols; c++) put(r.module, c * GRID, r.y, -i * ROOF_RUN, 0); });
  rows.forEach((r, i) => { for (let c = 0; c < cols; c++) put(r.module, (c + 1) * GRID, r.y, -d + i * ROOF_RUN, 180); });
  for (let c = 0; c < cols; c++) put('roof_slate_ridge', c * GRID, apex, -d / 2, 0);
  // gables on the side faces: courses from the wall top up to each roof row, then a raked (or mansard) top
  for (const name of ['right', 'left']) {
    const f = F[name];
    rows.forEach((r, i) => {
      for (const [s, dir] of [[i * ROOF_RUN, 'up'], [d - (i + 1) * ROOF_RUN, 'down']]) {
        const [x, z] = at(f, s), courses = Math.round((r.y - H) / COURSE_H);
        for (let k = 0; k < courses; k++) put('roof_slate_gable', x, H + k * COURSE_H, z, f.rotY, 'course');
        put('roof_slate_gable', x, r.y, z, f.rotY, `${r.gable}_${dir}`);
      }
    });
  }
  // chimney stacks on the party walls, astride the ridge
  const stack = { georgian_terrace: R.chance(0.5) ? 'chimney_stack_6' : 'chimney_stack_4', early_victorian_shop: R.chance(0.5) ? 'chimney_stack_4' : 'chimney_stack_2', warehouse: 'chimney_stack_2', workhouse: 'chimney_stack_6' }[style];
  put(stack, 0, apex, -d / 2, 0);
  if (style !== 'warehouse') put(stack, w, apex, -d / 2, 0);
  // street: area railings + steps (georgian), cellar flap (shop)
  if (style === 'georgian_terrace') {
    for (let s = 0; s < w - 1e-9; s = q(s + GRID)) if (!(s >= doorS - 1e-9 && s < doorS + 2 - 1e-9)) put('area_railing', s, 0, 1.5, 0);
    if (doorS >= 0) put('area_steps', doorS, 0, 0, 0);
  }
  if (style === 'early_victorian_shop' && flapS >= 0) put('cellar_flap', flapS, 0, 0.5, 0);
  // downpipe up the back wall
  for (let k = 0; k < storeys; k++) { const [x, z] = at(F.back, GRID); put('downpipe', x, storeyBase(k), z, 180); }
  const placements = P, json = JSON.stringify(placements), counts = {};
  for (const p of P) counts[p.module] = (counts[p.module] || 0) + 1;
  delete look.brokenP;
  return {
    format: 'building-placements/v1', lot, grid: GRID, storeyHeights: Array.from({ length: storeys }, (_, k) => storeyHeight(k)),
    wallTop: H, roofBase: RB, apex, look, counts: Object.fromEntries(Object.entries(counts).sort(([a], [b]) => (a < b ? -1 : 1))),
    hash: fnv1a(json).toString(16).padStart(8, '0'), placements,
  };
}

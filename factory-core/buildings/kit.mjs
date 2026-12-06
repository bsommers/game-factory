// Brick building kit: module catalogue (what the grammar and validator need) and module geometry as language-neutral
// "parts" (boxes and extruded polygons). The Node writer (glb.mjs) and the Blender script (tools/buildings/kit_gen.py)
// both build meshes from the same parts, so the two engines emit the same module set. Pure JS, no I/O.
// Module space: metres, Y up, the facade face is the plane z = 0 with outward +Z, the module runs along +X from x = 0.
// Wall bodies sit behind the face (z in [-WALL_T, 0]); trim, sills and bays project to +Z. See docs/BUILDINGS.md.
export const GRID = 0.5, STOREY = 3.2, GROUND = 3.6, WALL_T = 0.35, CORNICE_H = 0.25, COURSE_H = 0.25;
export const ROOF_RUN = 0.5, ROOF_RISE = 0.25, MANSARD_RISE = 1.5;
export const STYLES = ['georgian_terrace', 'early_victorian_shop', 'warehouse', 'workhouse'];
export const MATERIALS = {
  brick: { color: [0.62, 0.5, 0.36, 1], roughness: 0.9, metallic: 0, note: 'tiling brick (brick_london_stock / brick_red_flemish); 1 UV unit = 0.5 m' },
  stucco: { color: [0.86, 0.84, 0.78, 1], roughness: 0.8, metallic: 0, note: 'painted render' },
  stone: { color: [0.72, 0.7, 0.65, 1], roughness: 0.85, metallic: 0, note: 'Portland stone sills, copings, quoins' },
  wood: { color: [0.86, 0.85, 0.8, 1], roughness: 0.6, metallic: 0, note: 'painted joinery: frames, sashes, doors, shopfronts' },
  glass: { color: [0.16, 0.2, 0.22, 1], roughness: 0.1, metallic: 0, note: 'window glass; swap for the interior-mapped window shader' },
  iron: { color: [0.07, 0.07, 0.08, 1], roughness: 0.5, metallic: 0.8, note: 'cast iron railings, downpipes, cellar flaps' },
  slate: { color: [0.27, 0.29, 0.32, 1], roughness: 0.7, metallic: 0, note: 'Welsh slate' },
};
const BOTH = [GROUND, STOREY], G_ONLY = [GROUND];
// layer: wall (fills a storey row on a face), corner/attach (face overlays), trim (horizontal band tiled along a face),
// gable (side-wall infill under the roof), roof (0.5 x 0.5 plan tiles), roofcap/chimney (roof overlays), street (plan rect in front).
export const CATALOGUE = {
  wall_plain: { layer: 'wall', width: 1, heights: BOTH, variants: ['default'], summary: 'plain brick wall section' },
  pilaster: { layer: 'wall', width: 0.5, heights: BOTH, variants: ['default'], summary: 'brick wall with a stucco pilaster strip; fills odd 0.5 m' },
  stucco_ground_floor: { layer: 'wall', width: 1, heights: G_ONLY, groundOnly: true, variants: ['default'], summary: 'rusticated stucco ground-floor wall with a stone plinth' },
  wall_window_sash: { layer: 'wall', width: 2, heights: BOTH, variants: ['6over6', '2over2'], summary: 'bay with a recessed sash window, stone sill, flat-arch head' },
  wall_window_bay: { layer: 'wall', width: 2, heights: BOTH, variants: ['default'], summary: 'bay with a canted bay window projecting 0.6 m' },
  wall_door_georgian: { layer: 'wall', width: 2, heights: G_ONLY, groundOnly: true, variants: ['fanlight', 'plain'], summary: 'panelled door with semicircular fanlight and surround (plain: ledged loading/back door)' },
  shopfront_narrow: { layer: 'wall', width: 2, heights: G_ONLY, groundOnly: true, variants: ['default'], summary: 'timber shopfront: stall riser, display window, recessed door, fascia' },
  shopfront_wide: { layer: 'wall', width: 4, heights: G_ONLY, groundOnly: true, variants: ['default'], summary: 'two-window timber shopfront with a central door' },
  corner_out: { layer: 'corner', width: 0, heights: BOTH, variants: ['default'], summary: 'stone quoins wrapping an outside corner (placed at a face start)' },
  corner_in: { layer: 'corner', width: 0, heights: BOTH, variants: ['default'], summary: 'inside-corner trim strip (L-shaped plans)' },
  string_course: { layer: 'trim', width: 0.5, height: 0.15, variants: ['default'], summary: 'stone band centred on a storey line' },
  cornice: { layer: 'trim', width: 0.5, height: CORNICE_H, variants: ['default'], summary: 'moulded cornice capping the wall top' },
  parapet: { layer: 'trim', width: 0.5, height: 0.78, variants: ['default'], summary: 'brick parapet with stone coping above the cornice' },
  roof_slate_slope: { layer: 'roof', width: 0.5, run: ROOF_RUN, rise: ROOF_RISE, variants: ['default'], summary: 'slate roof tile, 0.5 x 0.5 m plan, rises 0.25 m toward -Z' },
  roof_slate_mansard: { layer: 'roof', width: 0.5, run: ROOF_RUN, rise: MANSARD_RISE, variants: ['default'], summary: 'steep mansard slate tile, rises 1.5 m over 0.5 m' },
  roof_slate_ridge: { layer: 'roofcap', width: 0.5, variants: ['default'], summary: 'ridge tiles with a roll, centred on the apex line' },
  roof_slate_gable: { layer: 'gable', width: 0.5, variants: ['course', 'rake_up', 'rake_down', 'mansard_up', 'mansard_down'], variantHeights: { course: COURSE_H, rake_up: ROOF_RISE, rake_down: ROOF_RISE, mansard_up: MANSARD_RISE, mansard_down: MANSARD_RISE }, summary: 'gable infill: brick courses and raked tops under the roof on side walls' },
  chimney_stack_2: { layer: 'chimney', width: 0.6, length: 1.0, variants: ['default'], summary: 'party-wall chimney stack, 2 pots, sits on the ridge' },
  chimney_stack_4: { layer: 'chimney', width: 0.6, length: 1.5, variants: ['default'], summary: 'party-wall chimney stack, 4 pots' },
  chimney_stack_6: { layer: 'chimney', width: 0.6, length: 2.0, variants: ['default'], summary: 'party-wall chimney stack, 6 pots' },
  area_railing: { layer: 'street', width: 0.5, rect: [0, 0.5, -0.15, 0.15], variants: ['default'], summary: 'cast-iron area railing on a stone kerb, 0.5 m' },
  area_steps: { layer: 'street', width: 2, rect: [0, 2, 0, 1.5], variants: ['default'], summary: 'stone bridge and steps over the basement area to the front door' },
  cellar_flap: { layer: 'street', width: 1, rect: [0, 1, 0, 1], variants: ['default'], summary: 'cast-iron coal/cellar flap in the pavement' },
  downpipe: { layer: 'attach', width: 0.5, heights: BOTH, variants: ['default'], summary: 'cast-iron downpipe segment for one storey, hopper head on top' },
};
export const MODULE_NAMES = Object.keys(CATALOGUE);
export const moduleHeights = (name, variant) => {
  const c = CATALOGUE[name];
  if (c.heights) return c.heights;
  if (c.variantHeights) return [c.variantHeights[variant]];
  return [c.height ?? 0];
};
// Every distinct mesh in the kit: module x variant x storey height. key = module|variant|h<cm>.
export const meshKey = (module, variant, h) => `${module}|${variant}|h${Math.round(h * 100)}`;
export const nodeBase = (module, variant, h) => `${module}__${variant}__h${Math.round(h * 100)}`;
export function meshList(modules = MODULE_NAMES) {
  const out = [];
  for (const m of modules) {
    const c = CATALOGUE[m];
    for (const v of c.variants) for (const h of (c.heights || (c.variantHeights ? [c.variantHeights[v]] : [c.height ?? 0]))) out.push({ module: m, variant: v, height: h, key: meshKey(m, v, h), node: nodeBase(m, v, h) });
  }
  return out;
}
// Modules each style's grammar can emit (kit-gen --style emits this subset).
const COMMON = ['wall_plain', 'pilaster', 'wall_window_sash', 'wall_door_georgian', 'corner_out', 'cornice', 'roof_slate_slope', 'roof_slate_ridge', 'roof_slate_gable', 'downpipe'];
export const STYLE_MODULES = {
  georgian_terrace: [...COMMON, 'stucco_ground_floor', 'string_course', 'parapet', 'chimney_stack_4', 'chimney_stack_6', 'area_railing', 'area_steps'],
  early_victorian_shop: [...COMMON, 'wall_window_bay', 'shopfront_narrow', 'shopfront_wide', 'string_course', 'chimney_stack_2', 'chimney_stack_4', 'cellar_flap'],
  warehouse: [...COMMON, 'chimney_stack_2'],
  workhouse: [...COMMON, 'string_course', 'parapet', 'roof_slate_mansard', 'chimney_stack_6'],
};
export const styleModules = (style) => (style === 'all' || !style ? MODULE_NAMES.slice() : MODULE_NAMES.filter((m) => STYLE_MODULES[style].includes(m)));

// ---------------- geometry parts ----------------
// box: {t:'box', a:[x,y,z], b:[x,y,z], m, lod, skip?:'z-'...}; prism: {t:'prism', axis:'x'|'y'|'z', poly:[[p,q],...], from, to, m, lod}
// prism poly coordinates: axis x -> (y,z), axis y -> (z,x), axis z -> (x,y). lod = highest LOD index that keeps the part.
const r6 = (v) => { const r = Math.round(v * 1e6) / 1e6; return r === 0 ? 0 : r; };
const box = (a, b, m, lod = 2, skip) => ({ t: 'box', a: a.map(r6), b: b.map(r6), m, lod, ...(skip ? { skip } : {}) });
const prism = (axis, poly, from, to, m, lod = 2) => ({ t: 'prism', axis, poly: poly.map((p) => p.map(r6)), from: r6(from), to: r6(to), m, lod });
const wall = (x0, y0, x1, y1, m = 'brick', lod = 2) => box([x0, y0, -WALL_T], [x1, y1, 0], m, lod, 'z-');
const arc = (cx, cy, r, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => { const a = a0 + (a1 - a0) * i / n; return [cx + r * Math.cos(a), cy + r * Math.sin(a)]; });
const octagon = (r) => Array.from({ length: 8 }, (_, i) => { const a = Math.PI * 2 * i / 8 + Math.PI / 8; return [r * Math.cos(a), r * Math.sin(a)]; });

// A wall bay of width w with a rectangular opening [ox0,ox1] x [oy0,oy1] (piers, apron, head) - reveals are the pier sides.
function openingWall(w, h, ox0, ox1, oy0, oy1, m = 'brick') {
  const p = [wall(0, 0, ox0, h, m), wall(ox1, 0, w, h, m), wall(ox0, oy1, ox1, h, m)];
  if (oy0 > 0) p.push(wall(ox0, 0, ox1, oy0, m));
  return p;
}
// Recessed window frame + sashes + glazing bars inside [x0,x1] x [y0,y1]; recess depth R behind the face.
function sashWindow(x0, x1, y0, y1, bars, R = 0.12) {
  const f = 0.06, zf0 = -R - 0.06, zf1 = -R, p = [];
  p.push(box([x0, y0 + 0.02, -R - 0.045], [x1, y1, -R - 0.035], 'glass', 2));
  p.push(box([x0, y0, zf0], [x0 + f, y1, zf1], 'wood', 1), box([x1 - f, y0, zf0], [x1, y1, zf1], 'wood', 1));
  p.push(box([x0 + f, y1 - f, zf0], [x1 - f, y1, zf1], 'wood', 1), box([x0 + f, y0, zf0], [x1 - f, y0 + f, zf1], 'wood', 1));
  const ym = (y0 + y1) / 2; p.push(box([x0 + f, ym - 0.03, zf0 + 0.02], [x1 - f, ym + 0.03, zf1 + 0.01], 'wood', 1)); // meeting rail
  const cols = bars === '6over6' ? 3 : 2, rows = bars === '6over6' ? 2 : 1, bw = 0.02;
  for (let c = 1; c < cols; c++) { const x = x0 + (x1 - x0) * c / cols; p.push(box([x - bw / 2, y0 + f, zf0 + 0.03], [x + bw / 2, y1 - f, zf1 - 0.005], 'wood', 0)); }
  for (const [a, b] of [[y0 + f, ym - 0.03], [ym + 0.03, y1 - f]]) for (let r = 1; r < rows; r++) { const y = a + (b - a) * r / rows; p.push(box([x0 + f, y - bw / 2, zf0 + 0.03], [x1 - f, y + bw / 2, zf1 - 0.005], 'wood', 0)); }
  return p;
}
const sill = (x0, x1, y) => box([x0 - 0.1, y - 0.1, -0.12], [x1 + 0.1, y, 0.06], 'stone', 1);
const flatArch = (x0, x1, y) => box([x0 - 0.05, y, 0], [x1 + 0.05, y + 0.25, 0.015], 'stone', 0);

function geoWindowSash(v, h) {
  const g = h > STOREY, y0 = g ? 0.9 : 0.8, y1 = y0 + (g ? 2.0 : 1.75);
  return [...openingWall(2, h, 0.5, 1.5, y0, y1), sill(0.5, 1.5, y0), flatArch(0.5, 1.5, y1), ...sashWindow(0.5, 1.5, y0, y1, v)];
}
function geoWindowBay(v, h) {
  const g = h > STOREY, y0 = g ? 0.6 : 0.5, y1 = y0 + (g ? 2.2 : 2.0), plan = [[0, 0.25], [0, 1.75], [0.6, 1.45], [0.6, 0.55]]; // (z,x) for axis y
  const inset = [[0, 0.3], [0, 1.7], [0.55, 1.42], [0.55, 0.58]];
  const p = [...openingWall(2, h, 0.25, 1.75, 0, y1), prism('y', plan, 0, y0, 'stone', 2), prism('y', inset, y0, y1, 'glass', 2)];
  for (const [z, x] of plan) p.push(box([x - 0.04, y0, z - 0.04], [x + 0.04, y1, z + 0.02], 'wood', 1)); // mullion posts
  p.push(prism('y', [[0, 0.2], [0, 1.8], [0.68, 1.48], [0.68, 0.52]], y1, y1 + 0.2, 'slate', 2));
  p.push(box([0.3, y0 + (y1 - y0) * 0.55, 0.0], [1.7, y0 + (y1 - y0) * 0.55 + 0.05, 0.56], 'wood', 0)); // transom rail
  return p;
}
function geoDoor(v, h) {
  if (v === 'plain') {
    const p = [...openingWall(2, h, 0.4, 1.6, 0, 2.6), box([0.4, 0, -0.2], [1.6, 2.6, -0.14], 'wood', 2), flatArch(0.4, 1.6, 2.6)];
    for (const y of [0.4, 1.3, 2.2]) p.push(box([0.45, y, -0.14], [1.55, y + 0.15, -0.11], 'wood', 0));
    return p;
  }
  const x0 = 0.55, x1 = 1.45, yd = 2.3, r = 0.45, cx = 1.0, top = yd + r + 0.05;
  const p = [wall(0, 0, x0, h), wall(x1, 0, 2, h), wall(x0, top, x1, h)];
  const left = [[x0, top], [x0, yd], ...arc(cx, yd, r, Math.PI, Math.PI / 2, 6).slice(1), [cx, top]];
  const right = [[cx, top], ...arc(cx, yd, r, Math.PI / 2, 0, 6), [x1, top]];
  p.push(prism('z', left, -WALL_T, 0, 'brick', 2), prism('z', right, -WALL_T, 0, 'brick', 2));
  p.push(prism('z', arc(cx, yd, r, 0, Math.PI, 8), -0.2, -0.19, 'glass', 2)); // fanlight glass
  for (let k = 1; k < 4; k++) { const a = Math.PI * k / 4, c = Math.cos(a), s = Math.sin(a), n = [-s * 0.012, c * 0.012]; p.push(prism('z', [[cx + n[0], yd + n[1]], [cx - n[0], yd - n[1]], [cx + c * r - n[0], yd + s * r - n[1]], [cx + c * r + n[0], yd + s * r + n[1]]], -0.19, -0.17, 'wood', 0)); }
  p.push(box([x0, yd - 0.06, -0.2], [x1, yd, -0.15], 'wood', 1)); // transom
  p.push(box([x0, 0, -0.24], [x1, yd - 0.06, -0.18], 'wood', 2)); // door leaf
  for (const [a, b] of [[0.15, 0.85], [0.95, 1.55], [1.65, 2.15]]) for (const [c, d] of [[0.62, 0.97], [1.03, 1.38]]) p.push(box([c, a, -0.18], [d, b, -0.16], 'wood', 0));
  p.push(box([0.3, 0, 0], [0.5, 2.9, 0.12], 'stucco', 1), box([1.5, 0, 0], [1.7, 2.9, 0.12], 'stucco', 1)); // surround pilasters
  p.push(box([0.2, 2.9, 0], [1.8, 3.12, 0.18], 'stucco', 1)); // entablature
  return p;
}
function geoShopfront(w, h) {
  const p = [wall(0, 3.35, w, h)], door = w > 2 ? [w / 2 - 0.45, w / 2 + 0.45] : [w - 0.65, w - 0.1];
  p.push(box([0, 2.85, 0], [w, 3.35, 0.15], 'wood', 2), box([-0.02, 3.35, 0], [w + 0.02, 3.45, 0.24], 'wood', 1)); // fascia + cornice
  p.push(box([0, 0, -0.02], [0.14, 3.35, 0.16], 'wood', 2), box([w - 0.14, 0, -0.02], [w, 3.35, 0.16], 'wood', 2)); // end pilasters
  const wins = w > 2 ? [[0.14, door[0]], [door[1], w - 0.14]] : [[0.14, door[0]]];
  for (const [a, b] of wins) {
    p.push(box([a, 0, -0.1], [b, 0.6, 0.06], 'wood', 2), box([a, 0.6, -0.06], [b, 2.85, -0.05], 'glass', 2));
    p.push(box([a, 0.6, -0.04], [b, 0.66, 0.04], 'wood', 1), box([a, 2.4, -0.04], [b, 2.45, 0.02], 'wood', 1));
    for (let k = 1; k < 3; k++) { const x = a + (b - a) * k / 3; p.push(box([x - 0.02, 0.66, -0.05], [x + 0.02, 2.85, 0.0], 'wood', 0)); }
  }
  p.push(box([door[0], 0, -0.9], [door[1], 2.85, -0.84], 'wood', 2)); // recessed door
  p.push(box([door[0] + 0.08, 1.3, -0.84], [door[1] - 0.08, 2.4, -0.83], 'glass', 1));
  p.push(box([door[0] - 0.04, 0, -0.9], [door[0], 2.85, 0.0], 'wood', 2), box([door[1], 0, -0.9], [door[1] + 0.04, 2.85, 0.0], 'wood', 2)); // lobby sides
  p.push(box([door[0], 2.45, -0.9], [door[1], 2.85, 0], 'glass', 1)); // fanlight over the lobby
  return p;
}
function geoStucco(h) {
  const p = [box([0, 0, -WALL_T], [1, h, 0], 'stucco', 2, 'z-'), box([0, 0, 0], [1, 0.3, 0.05], 'stone', 2)];
  for (let y = 0.3; y + 0.4 <= h + 1e-9; y += 0.4) p.push(box([0.01, y + 0.02, 0], [0.99, y + 0.38, 0.025], 'stucco', 0)); // rustication
  return p;
}
function geoQuoins(h, inside) {
  if (inside) return [box([-0.12, 0, 0], [0, h, 0.12], 'stone', 2)];
  const p = [box([0, 0, -0.04], [0.04, h, 0.04], 'stone', 2)];
  for (let y = 0, k = 0; y < h - 1e-9; y += 0.3, k++) {
    const t = Math.min(0.3, h - y) - 0.02, l = k % 2 ? 0.25 : 0.4;
    p.push(box([0, y, 0], [l, y + t, 0.04], 'stone', 1), box([-0.04, y, -l], [0, y + t, 0], 'stone', 1));
  }
  return p;
}
function geoGable(v) {
  if (v === 'course') return [wall(0, 0, 0.5, COURSE_H)];
  const rise = v.startsWith('mansard') ? MANSARD_RISE : ROOF_RISE, up = v.endsWith('_up');
  const tri = up ? [[0, 0], [0.5, 0], [0.5, rise]] : [[0, 0], [0.5, 0], [0, rise]];
  const edge = up ? [[0, 0], [0.5, rise], [0.5, rise + 0.05], [0, 0.05]] : [[0, rise], [0.5, 0], [0.5, 0.05], [0, rise + 0.05]];
  return [prism('z', tri, -WALL_T, 0, 'brick', 2), prism('z', edge, -WALL_T - 0.02, 0.04, 'stone', 1)];
}
function geoChimney(n) {
  const L = CATALOGUE[`chimney_stack_${n}`].length, ap = (L / 2) * (ROOF_RISE / ROOF_RUN) + 0.1, p = [];
  p.push(box([-0.3, -ap, -L / 2], [0.3, 1.2, L / 2], 'brick', 2), box([-0.35, 1.2, -L / 2 - 0.05], [0.35, 1.35, L / 2 + 0.05], 'stone', 1));
  for (let k = 0; k < n; k++) {
    const row = k % 2, col = Math.floor(k / 2), cols = n / 2, z = -L / 2 + (col + 0.5) * (L / cols), x = n > 2 ? (row ? 0.14 : -0.14) : 0, zz = n > 2 ? z : -L / 2 + (k + 0.5) * (L / n);
    p.push(prism('y', octagon(0.09).map(([a, b]) => [zz + a, x + b]), 1.35, 1.8, 'brick', 1));
  }
  return p;
}
function geoRailing() {
  const p = [box([0, 0, -0.15], [0.5, 0.2, 0.15], 'stone', 2), box([0, 1.0, -0.02], [0.5, 1.04, 0.02], 'iron', 2), box([0, 0.25, -0.02], [0.5, 0.28, 0.02], 'iron', 1)];
  for (const x of [0.0625, 0.1875, 0.3125, 0.4375]) {
    p.push(box([x - 0.012, 0.2, -0.012], [x + 0.012, 1.12, 0.012], 'iron', x === 0.0625 ? 2 : 1));
    p.push(prism('y', [[-0.025, x], [0, x - 0.025], [0.025, x], [0, x + 0.025]], 1.12, 1.2, 'iron', 0));
  }
  return p;
}
function geoSteps() {
  const p = [box([0.3, 0, 0], [1.7, 0.15, 1.5], 'stone', 2), box([0.4, 0.15, 0], [1.6, 0.3, 0.35], 'stone', 2)];
  for (const x of [0.3, 1.7]) {
    p.push(box([x - 0.04, 0, 1.36], [x + 0.04, 1.3, 1.44], 'iron', 2), box([x - 0.015, 1.0, 0.05], [x + 0.015, 1.04, 1.4], 'iron', 1));
    for (let z = 0.2; z < 1.35; z += 0.25) p.push(box([x - 0.01, 0.15, z - 0.01], [x + 0.01, 1.0, z + 0.01], 'iron', 0));
  }
  return p;
}
function geoDownpipe(h) {
  const p = [box([0.1, 0, 0.03], [0.2, h, 0.13], 'iron', 2)];
  for (let y = 0.8; y < h; y += 1.6) p.push(box([0.09, y, 0], [0.21, y + 0.05, 0.14], 'iron', 0));
  if (h < GROUND) p.push(box([0.04, h - 0.35, 0.02], [0.26, h - 0.05, 0.2], 'iron', 1)); // hopper head on upper segments
  return p;
}
const slab = (rise) => [[0, 0], [rise, -ROOF_RUN], [rise + 0.06, -ROOF_RUN], [0.06, 0]]; // (y,z) for axis x

/** Parts for one mesh: module x variant x height. */
export function moduleParts(module, variant = 'default', h = 0) {
  switch (module) {
    case 'wall_plain': return [wall(0, 0, 1, h)];
    case 'pilaster': return [wall(0, 0, 0.5, h), box([0.08, 0, 0], [0.42, h - 0.2, 0.06], 'stucco', 1), box([0.04, h - 0.2, 0], [0.46, h, 0.1], 'stucco', 0)];
    case 'stucco_ground_floor': return geoStucco(h);
    case 'wall_window_sash': return geoWindowSash(variant, h);
    case 'wall_window_bay': return geoWindowBay(variant, h);
    case 'wall_door_georgian': return geoDoor(variant, h);
    case 'shopfront_narrow': return geoShopfront(2, h);
    case 'shopfront_wide': return geoShopfront(4, h);
    case 'corner_out': return geoQuoins(h, false);
    case 'corner_in': return geoQuoins(h, true);
    case 'string_course': return [box([0, -0.075, -0.02], [0.5, 0.075, 0.06], 'stone', 2)];
    case 'cornice': return [box([0, 0, -WALL_T], [0.5, CORNICE_H, 0], 'stone', 2, 'z-'), prism('x', [[0, 0], [0, 0.05], [0.07, 0.05], [0.12, 0.15], [0.19, 0.24], [0.25, 0.3], [0.25, 0]], 0, 0.5, 'stone', 1)];
    case 'parapet': return [box([0, 0, -0.3], [0.5, 0.7, 0], 'brick', 2), box([0, 0.7, -0.34], [0.5, 0.78, 0.04], 'stone', 2)];
    case 'roof_slate_slope': return [prism('x', slab(ROOF_RISE), 0, 0.5, 'slate', 2)];
    case 'roof_slate_mansard': return [prism('x', [[0, 0], [MANSARD_RISE, -ROOF_RUN], [MANSARD_RISE, -ROOF_RUN - 0.08], [0, -0.08]], 0, 0.5, 'slate', 2)];
    case 'roof_slate_ridge': return [prism('x', [[0.06, -0.18], [0.14, 0], [0.06, 0.18], [0.03, 0]], 0, 0.5, 'slate', 2), prism('x', octagon(0.045).map(([a, b]) => [a + 0.15, b]), 0, 0.5, 'slate', 1)];
    case 'roof_slate_gable': return geoGable(variant);
    case 'chimney_stack_2': return geoChimney(2);
    case 'chimney_stack_4': return geoChimney(4);
    case 'chimney_stack_6': return geoChimney(6);
    case 'area_railing': return geoRailing();
    case 'area_steps': return geoSteps();
    case 'cellar_flap': return [box([0, -0.02, 0], [1, 0.01, 1], 'stone', 2), box([0.08, 0.01, 0.08], [0.92, 0.025, 0.92], 'iron', 2), box([0.49, 0.025, 0.1], [0.51, 0.03, 0.9], 'iron', 0)];
    case 'downpipe': return geoDownpipe(h);
    default: throw new Error(`unknown module ${module}`);
  }
}
export const partsForLod = (parts, lod) => parts.filter((p) => p.lod >= lod);
export function partsBounds(parts) {
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  const add = (x, y, z) => { const v = [x, y, z]; for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], v[k]); max[k] = Math.max(max[k], v[k]); } };
  for (const p of parts) {
    if (p.t === 'box') { add(...p.a); add(...p.b); continue; }
    for (const [a, b] of p.poly) for (const t of [p.from, p.to]) add(...(p.axis === 'x' ? [t, a, b] : p.axis === 'y' ? [b, t, a] : [a, b, t]));
  }
  return { min: min.map(r6), max: max.map(r6) };
}
/** Sockets in module space: where neighbours attach. Wall modules: left/right edges and top/bottom (storey lines). */
export function moduleSockets(module, variant, h) {
  const c = CATALOGUE[module];
  if (c.layer === 'wall') return [{ name: 'left', pos: [0, 0, 0], type: 'wall_edge', span: h }, { name: 'right', pos: [c.width, 0, 0], type: 'wall_edge', span: h }, { name: 'bottom', pos: [0, 0, 0], type: 'storey_line' }, { name: 'top', pos: [0, h, 0], type: 'storey_line' }];
  if (c.layer === 'trim' || c.layer === 'roofcap') return [{ name: 'left', pos: [0, 0, 0], type: `${c.layer}_edge` }, { name: 'right', pos: [c.width, 0, 0], type: `${c.layer}_edge` }];
  if (c.layer === 'roof') return [{ name: 'eave', pos: [0, 0, 0], type: 'roof_row' }, { name: 'up', pos: [0, c.rise, -c.run], type: 'roof_row' }];
  if (c.layer === 'gable') { const rh = c.variantHeights[variant]; return [{ name: 'bottom', pos: [0, 0, 0], type: 'gable_course' }, { name: 'top', pos: [0, variant === 'course' ? rh : 0, 0], type: variant === 'course' ? 'gable_course' : 'roof_line' }]; }
  if (c.layer === 'corner' || c.layer === 'attach') return [{ name: 'bottom', pos: [0, 0, 0], type: 'storey_line' }, { name: 'top', pos: [0, h, 0], type: 'storey_line' }];
  if (c.layer === 'chimney') return [{ name: 'ridge', pos: [0, 0, 0], type: 'ridge' }];
  return [{ name: 'origin', pos: [0, 0, 0], type: 'street' }];
}
/** The catalogue as kit.json "modules" (without mesh data): what facade/validate need from a custom kit. */
export function catalogueFor(modules = MODULE_NAMES) {
  return Object.fromEntries(modules.map((m) => [m, JSON.parse(JSON.stringify(CATALOGUE[m]))]));
}

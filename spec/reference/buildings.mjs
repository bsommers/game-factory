// Deterministic vector runner for the buildings facade grammar and placement validator (factory-core/buildings/,
// contract in spec/v4/buildings.md). ops:
//   {op:'facade', lot}            -> {hash, n, counts, look, wallTop, roofBase, apex, head: first 12 placements}
//   {op:'validate', lot, defect}  -> facade, apply a named defect, validate with the lot -> {errors: count, first: first 3 errors}
// Defects (fixtures a port implements too): none | overlap (duplicate placement 0) | offgrid (x of placement 0 += 0.25)
// | door_up (first wall_door_georgian y -> storey 2 base) | gap (remove placement 1) | storey (y of placement 0 += 0.4)
import { facade } from '../../factory-core/buildings/grammar.mjs';
import { validatePlacements } from '../../factory-core/buildings/validate.mjs';
import { storeyBase } from '../../factory-core/buildings/grammar.mjs';

function defect(P, kind) {
  const p = P.map((x) => ({ ...x }));
  if (kind === 'overlap') p.push({ ...p[0] });
  else if (kind === 'offgrid') p[0].x += 0.25;
  else if (kind === 'door_up') { const d = p.find((x) => x.module === 'wall_door_georgian'); d.y = storeyBase(2); }
  else if (kind === 'gap') p.splice(1, 1);
  else if (kind === 'storey') p[0].y += 0.4;
  return p;
}
export function run(input) {
  const f = facade(input.lot);
  if (input.op === 'facade') return { hash: f.hash, n: f.placements.length, counts: f.counts, look: f.look, wallTop: f.wallTop, roofBase: f.roofBase, apex: f.apex, head: f.placements.slice(0, 12) };
  if (input.op === 'validate') { const v = validatePlacements(defect(f.placements, input.defect), { lot: f.lot }); return { errors: v.errors.length, first: v.errors.slice(0, 3) }; }
  throw new Error('unknown op ' + input.op);
}

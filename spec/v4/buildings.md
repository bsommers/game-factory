# buildings spec (v4)

Reference: `factory-core/buildings/{grammar,validate,kit}.mjs`. Schemas: `spec/v4/schemas/building-lot.schema.json`, `building-placements.schema.json`, `building-kit.schema.json`. Examples: `spec/v4/examples/buildings/*.lot.json`. Vectors: `spec/vectors/buildings.json` (runner `spec/reference/buildings.mjs`). Capabilities: `buildings.facade`, `buildings.validate`, `buildings.kit-gen`, `buildings.bake`. Guide: `docs/BUILDINGS.md`.

Y-up, metres, degrees. `rotY` rotates about +Y with the Godot convention (x' = cos*x + sin*z, z' = -sin*x + cos*z) and is one of 0/90/180/270. Pure and deterministic: no Date/Math.random, every coordinate rounded to 1e-6 (`q`), emission order fixed.

## Constants
`GRID 0.5`, `STOREY 3.2`, `GROUND 3.6`, `WALL_T 0.35`, `CORNICE_H 0.25`, `COURSE_H 0.25`, `ROOF_RUN 0.5`, `ROOF_RISE 0.25`, `MANSARD_RISE 1.5`.
Storey base `b(0) = 0`, `b(k) = 3.6 + 3.2 (k-1)`; wall top `H = b(storeys)`; roof base `RB = H + CORNICE_H`.

## RNG
FNV-1a 32 over the UTF-8 bytes of `"<style>:<seed>"` seeds mulberry32: `a += 0x6D2B79F5; t = imul(a ^ a>>>15, a|1); t ^= t + imul(t ^ t>>>7, t|61); u32 = t ^ t>>>14`; `next = u32 / 2^32`; `int(lo,hi) = lo + floor(next*(hi-lo+1))`; `chance(p) = next < p`. Draw order is the order of the steps below.

## Grammar (`facade(lot)`)
1. Normalise and check the lot (`w` multiple of 0.5 in 2..200, `d` whole metres in 4..100, storeys 1..8, style known).
2. Look: `brick = chance(stock) ? london_stock : red_flemish`, `soot = int(0,3)`, `stucco = chance(stuccoP)`; broken-pane probability `broken * (1 + soot)`. Per style (stock, stuccoP, broken): georgian 0.8/0.5/0.02, shop 0.6/0/0.03, warehouse 0.3/0/0.08, workhouse 0.5/0/0.05.
3. Front plan (bays `nb = floor(w/2)`), then back plan (bay 0 ground = plain door, other bays 2-over-2 windows). Window custom bits: `chance(lit)` -> 1, `chance(brokenP)` -> 2.
4. Walls for faces front, right, back, left (origins (0,0), (w,0), (w,-d), (0,-d); directions +X, -Z, -X, +Z; rotY 0, 90, 180, 270), storey by storey. Front/back rows: `[pilaster if r >= 0.5] bays [pilaster if r = 1 | wall_plain if r = 1.5]` with `r = w - 2 nb`; blind bays become two `wall_plain`; on a stucco front ground row `wall_plain` is `stucco_ground_floor`. Side rows: `wall_plain` tiles (pilaster for a 0.5 remainder).
5. `corner_out` at every face start, every storey.
6. Front then back: string courses (georgian/shop: at 3.6 when storeys >= 2; workhouse: every inner storey line; warehouse: none), cornice at H, parapet at H + 0.25 (georgian: front; workhouse: front and back), all in 0.5 m tiles.
7. Roof: `n = d` rows per side (`d/2 / 0.5`). Row i rises 0.25 (workhouse row 0: mansard, 1.5). Front slope tiles at `(c*0.5, y_i, -i*0.5)` rotY 0, back slope at `((c+1)*0.5, y_i, -d + i*0.5)` rotY 180; ridge tiles at `(c*0.5, apex, -d/2)`.
8. Gables on the right then left face: for each row i, at `s = i*0.5` ("up") and `s = d - (i+1)*0.5` ("down"): `(y_i - H)/0.25` course tiles from H, then a `rake_*` (or `mansard_*`) tile at `y_i`.
9. Chimney stack (style table) at `(0, apex, -d/2)` and, except warehouses, `(w, apex, -d/2)`.
10. Street: georgian area railing tiles at z = 1.5 except over the door bay, `area_steps` at the door; shop `cellar_flap` at the first shopfront, z = 0.5.
11. `downpipe` on the back face at s = 0.5, every storey.
Output `{format:'building-placements/v1', lot, grid, storeyHeights, wallTop, roofBase, apex, look, counts, hash, placements}`; `hash` = FNV-1a 32 of `JSON.stringify(placements)` as 8 hex digits.

## Validation (`validatePlacements(placements, {kit, lot})`)
Face of a wall/trim/gable placement: key `rotY@(n . p)` with `n = (sin, cos)`, position along it `s = u . p` with `u = (cos, -sin)`. Checks, in order: per placement (known module and variant, rotY, x/z on 0.5, y on 0.05, ground-only at y = 0, storey line and mesh height for wall/corner/attach); per face (rows start at b(0), b(1), ... with no missing storey; each row tiles [start, end] with no gap or overlap); equal storey counts; trims (cornice at H, parapet at H + 0.25, string course on an inner storey line, span the face, no gap/overlap); roof cells unique and covering the bounding rectangle (or the footprint), y on 0.25 above the eaves; street rectangles disjoint; lot faces match `w`, `d` and `storeys`.

## Vector runner
`{op:'facade', lot}` -> `{hash, n, counts, look, wallTop, roofBase, apex, head (first 12 placements)}`; `{op:'validate', lot, defect}` with defect `none | overlap | offgrid | door_up | gap | storey` (see the runner) -> `{errors (count), first (first 3 messages)}`.

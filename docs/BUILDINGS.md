# Brick buildings: kit, facade grammar, validation, bake

`buildings.*` builds streets of period masonry buildings from a modular kit instead of hand-modelling each one.
Four capabilities, on every surface (CLI `bin/factory call buildings.<x> '<json>'`, HTTP `POST /api/buildings.<x>`, MCP `buildings_<x>`, import):

| Capability | Risk | What it does |
|---|---|---|
| `buildings.kit-gen {style?, out?, lods?, engine?, dryRun?}` | exec | Emits the kit: one GLB per module plus `kit.json` |
| `buildings.facade {lot, kit?}` | read | Grammar: lot -> placement list (pure JS, deterministic) |
| `buildings.validate {placements? , lot?, kit?}` | read | Grid, sockets, gaps, overlaps, storey heights, ground-only modules |
| `buildings.bake {lots \| buildings \| placements, kit?, out?, name?}` | write | Merges placements per block into a MultiMesh manifest for Godot |

Contract for ports: `spec/v4/buildings.md`. Schemas: `spec/v4/schemas/building-{lot,placements,kit}.schema.json`. Examples:
`spec/v4/examples/buildings/*.lot.json`. Golden vectors: `spec/vectors/buildings.json`. Code: `factory-core/buildings/`, `tools/buildings/kit_gen.py`.

![Georgian terrace, early Victorian shop, warehouse and workhouse from the Blender-built kit](screens/buildings-kit.png)

## Quick start
```bash
bin/factory call buildings.kit-gen '{"project":"mygame"}'                       # Blender headless (build host)
bin/factory call buildings.kit-gen '{"project":"mygame","engine":"node"}'       # same geometry, no Blender
bin/factory call buildings.facade '{"lot":{"footprint":{"w":6.5,"d":10},"storeys":4,"style":"georgian_terrace","seed":12}}'
bin/factory call buildings.validate '{"lot":{"footprint":{"w":6.5,"d":10},"storeys":4,"style":"georgian_terrace","seed":12}}'
bin/factory call buildings.bake '{"project":"mygame","kitFile":"assets/buildings/kit.json","name":"soho","lots":[...]}'
```

## Conventions
- Metres, +Y up. Grid 0.5 m. Ground storey 3.6 m, every upper storey 3.2 m (storey lines at 0, 3.6, 6.8, 10.0, ...).
- Lot space: the front face runs along +X from the origin and faces +Z (the street); the building fills z in [-d, 0].
  Faces go round counter-clockwise from above: front (rotY 0), right (90), back (180), left (270).
- Module space: the face is the plane z = 0 with outward +Z; the module runs along +X from x = 0; wall bodies sit behind the face (0.35 m).
- A placement is `{module, x, y, z, rotY, variant, custom?}`: the module origin in lot space and a rotation about +Y in degrees.
  `custom` (optional) is MultiMesh custom data: bit 0 lit window, bit 1 broken pane, bits 2-4 shop sign id.
- The mesh height of wall, corner and downpipe modules follows the storey: 3.6 m on the ground (y = 0), 3.2 m above.
- Lot footprint: `w` a multiple of 0.5 m (2..200), `d` whole metres (4..100) so each roof side has whole 0.5 m rows; 1..8 storeys.

## The kit
Modules (spec 08 list, plus the roof tiles the grammar needs). Every module has LOD0-2 and a convex collision box:

| Layer | Modules |
|---|---|
| wall (fills a storey row) | `wall_plain` (1 m), `pilaster` (0.5 m filler), `stucco_ground_floor`*, `wall_window_sash` (6-over-6, 2-over-2), `wall_window_bay`, `wall_door_georgian`* (fanlight, plain), `shopfront_narrow`* (2 m), `shopfront_wide`* (4 m) |
| corner | `corner_out` (quoins), `corner_in` |
| trim (0.5 m tiles) | `string_course`, `cornice`, `parapet` |
| roof | `roof_slate_slope` (0.5 x 0.5 m plan, rises 0.25 m), `roof_slate_mansard` (rises 1.5 m), `roof_slate_ridge`, `roof_slate_gable` (course, rake_up/down, mansard_up/down) |
| roof overlay | `chimney_stack_{2,4,6}` |
| street | `area_railing`, `area_steps`, `cellar_flap` |
| attach | `downpipe` |

\* ground floor only.

Geometry is simple, clean low-poly: recessed sash windows with frames, meeting rails, glazing bars (LOD0), stone sills and flat
arches; the door has a semicircular fanlight with radial bars and a stucco surround; shopfronts have stall risers, mullions, a
recessed lobby door and a fascia. LOD1 drops glazing bars and small mouldings, LOD2 keeps the wall, the glass and the big masses.

`kit.json` (schema `building-kit.schema.json`) lists per module: layer, width, heights, ground-only flag, variants, file and per mesh
(module x variant x height): key `module|variant|h<cm>`, bounds, LOD and collision node names, triangle counts, material slots and sockets.
GLB node names: `<module>__<variant>__h<cm>_LOD<n>` and `<module>__<variant>__h<cm>_col-convcolonly` (Godot builds a convex
`StaticBody3D` shape from the `-convcolonly` suffix on import).

Materials: every module uses the slots `brick stucco stone wood glass iron slate` (named materials with base colours; swap in the
real PBR sets: `brick_london_stock`, `brick_red_flemish`, soot/damp masks, the interior-mapped window shader). UVs are a box
projection in module space, 1 UV unit = 0.5 m, so tiling textures continue across modules placed on the grid. Brick courses do not
continue exactly across storey lines (3.6 and 3.2 are not multiples of 0.5); a world-space (triplanar) brick shader avoids that.

### Engines
- `engine: "blender"` (default): writes the parts list to a scratch file and runs `blender -b --factory-startup --python tools/buildings/kit_gen.py -- parts.json`.
  Blender is looked up in `$BLENDER`, `PATH`, `/snap/bin/blender`, `/usr/bin/blender`, or passed as `blender`. Missing: `NOT_AVAILABLE`.
- `engine: "node"`: the same parts through the built-in GLB writer (`factory-core/buildings/glb.mjs`). Byte-identical on every run.
Both engines build from one parts list (`moduleParts()` in `factory-core/buildings/kit.mjs`), so the kits match. After writing,
kit-gen parses every GLB with `mesh-io.js` and reports triangles per module. `dryRun:true` reports modules, meshes and files only.

## Grammar
```
facade := groundFloor upperFloor{storeys-1} cornice roof
bay    := window | blind | door (ground only) | shopfront (ground only)
style  := georgian_terrace | early_victorian_shop | warehouse | workhouse
```
Front and back faces are cut into 2 m bays; an odd remainder becomes a pilaster (0.5 m) and/or a plain wall (1 m). Side faces
(party walls) are plain wall. Quoins mark every face start. Trims run along the front and back. The roof is two slopes of 0.5 m
rows from the cornice top to the ridge with ridge tiles on the apex; gables fill the side walls under it; chimney stacks sit astride
the ridge on the party walls.

| Style | Ground floor | Upper floors | Trim and roof | Street |
|---|---|---|---|---|
| georgian_terrace | fanlight door at one end, 6-over-6 sashes, optional stucco | 6-over-6 (2-over-2 at the top of tall houses), blind windows | string course, cornice, parapet; 4 or 6-pot stacks | area railings, steps |
| early_victorian_shop | wide / narrow shopfronts with signs | 2-over-2, a bay window on the first floor | string course, cornice; 2 or 4-pot stacks | cellar flap |
| warehouse | plain loading door, small-pane sashes | small-pane sashes | cornice only; one 2-pot stack | - |
| workhouse | central fanlight door | regular 6-over-6 | string course on every storey line, cornice, parapets, mansard first row; 6-pot stacks | - |

The seed (integer or string) drives the variation: door end, blind windows, shopfront widths and signs, bay windows, brick
(`brick_london_stock` / `brick_red_flemish`), soot level 0-3, stucco, lit and broken windows. The RNG is mulberry32 seeded with
FNV-1a of `"<style>:<seed>"`; numbers are rounded to 1e-6 and emitted in a fixed order, so the same lot gives byte-identical JSON
(checked by `test/buildings.test.mjs` and the golden vectors).

## Validation
`buildings.validate` reports `errors` (fails with `BAD_INPUT` and the list in `error.details`) and a per-face report:
- grid: x and z on the 0.5 m grid, y on 0.05 m, rotY in {0, 90, 180, 270}, known module and variant;
- walls: every storey row tiles its face with no gap and no overlap (each right edge socket meets the next left socket), rows sit on
  storey lines and stack from the ground without a missing storey, every face has the same storey count, the kit has a mesh of that height;
- ground-only modules (doors, shopfronts, stucco ground floor) only at y = 0;
- trims span their face; the cornice sits on the wall top, the parapet on the cornice, string courses on inner storey lines;
- roof tiles cover each 0.5 m plan cell once (the whole footprint when a lot is given) on 0.25 m courses;
- street furniture does not overlap in plan; other overlays are not duplicated;
- with a lot: face lengths match the footprint and the storey count matches.

## Bake
`buildings.bake` validates every building, then groups instances per block and per mesh key and writes
`<out>/<name>.buildings.json` (format `building-bake/v1`, deterministic, with a hash) and `<name>.BAKE.md` with the Godot loading
steps (one `MultiMesh` per mesh key and LOD with visibility ranges, custom data bits, a `BoxShape3D` per building from `collision[]`).
Merge per block, not per district: a district-sized merged mesh defeats culling. Lots carry `origin`, `rotY` and `block`.

## Gotchas
- Keep everything on the 0.5 m grid or sockets drift; validate before baking (bake refuses invalid input unless `skipValidate`).
- Lot depth must be whole metres; odd half metres would leave a ridge off the grid.
- Terraces: every lot gets quoins at its face starts, including between neighbours. Use a stucco or plain look if that reads wrong.
- The Blender engine needs Blender 4.x or later; the node engine is the fallback and the test reference.

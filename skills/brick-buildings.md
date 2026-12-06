---
name: brick-buildings
description: Build period brick streets from a modular kit and a facade grammar, skinned with sooted PBR brick and interior-mapped windows.
triggers: [brick buildings, victorian street, terraced houses, building kit, facades, warehouse, georgian terrace, shopfront, workhouse, modular buildings, multimesh district]
needs: [Blender 4.x+ (or engine node), Node 22+, Godot 4.x]
outputs: [assets/buildings/kit/*.glb, assets/buildings/kit.json, assets/buildings/baked/*.buildings.json]
model: sonnet
cost: medium
capabilities: [buildings.kit-gen, buildings.facade, buildings.validate, buildings.bake]
---
# brick-buildings

## When to use
Any game that needs believable streets of masonry buildings without hand-modelling each one.

## Steps
1. `buildings.kit-gen {"lods":3}` on the build host (Blender headless); without Blender pass `"engine":"node"`. Check `verified` in the result.
2. Author lots `{id, footprint:{w,d}, storeys, style, seed, origin, rotY, block}`; `buildings.facade {lot}` previews the placements, look and counts.
3. `buildings.validate {lot}` (or `{placements, lot}` after hand edits), then `buildings.bake {lots, kitFile:"assets/buildings/kit.json", name:"soho"}`.
4. Load the bake in Godot with the steps in `<name>.BAKE.md`: one MultiMesh per mesh key and LOD, one node per block.
5. Swap the kit's material slots for the brick set (`brick_london_stock` / `brick_red_flemish`) with soot/damp masks; use the interior-mapped window shader on `glass`.
6. Screenshot the district at street level and from 40 m; compare against the look checklist.

## Gotchas
- Keep everything on the 0.5 m grid or sockets drift. Lot `w` is a multiple of 0.5 m, `d` whole metres.
- Ground floor is 3.6 m, upper floors 3.2 m: wall meshes come in both heights; the key is `module|variant|h<cm>`.
- Mortar needs a height or parallax term; a normal map alone reads flat under grazing lamp light. Brick courses only line up across storeys with a world-space brick shader.
- Merge per block, not per district: large merged meshes defeat culling.

## Verification
`buildings.validate` ok, same seed gives the same output (`hash`), the district screenshot shows no tiling at 5 m or 40 m. Docs: `docs/BUILDINGS.md`.

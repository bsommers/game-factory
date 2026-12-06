---
name: photoreal-textures
description: Fetch CC0 PBR texture sets (Poly Haven, ambientCG) with licence manifests, bake wet/soot/grime/damp variants, turn a photo into a seamless PBR set, and audit budgets and normal conventions.
triggers: [photoreal textures, pbr textures, pbr from photo, wet cobbles, grime, weathering, soot, rising damp, texture variants, texture audit, ambientcg, victorian textures, seamless texture from photo]
needs: [Node 22+, network for fetch, ImageMagick for variant and from-image]
outputs: [assets/textures/<set>/*, assets/textures/MANIFEST.json, variants/VARIANTS.json]
model: sonnet
cost: medium
capabilities: [textures.fetch, textures.variant, textures.audit, textures.from-image]
---
# photoreal-textures

## When to use
A 3D level needs believable, weathered PBR surfaces (brick, setts, planks, slate, plaster, iron, rope, canvas) with recorded CC0 licences. This skill extends `photoreal-pbr-levels`, which covers lighting, look presets and loading textures in the engine. Details: `docs/TEXTURES.md`.

## Steps
1. Plan the sets. Start from a preset (`victorian-london`) or list `sets:[{name, slugs, source}]` with three or more fallback slugs each, since slugs drift. `ambientcg:<Id>` lets a set fall back across sources. Run `textures.fetch` with `dryRun:true` to see which slug wins.
2. Fetch: `textures.fetch {preset|sets, res:"2k", out:"assets/textures"}`. Read `failed[]` and add slugs until it is empty. Re-runs reuse what is on disk.
3. Weather: run `textures.variant {set:"assets/textures/<name>", kinds:[...]}` with soot, damp and grime on brick and stucco, wet on setts, cobbles, flagstones, slate and planks, and grime on rope and canvas. Tune `params` (`damp.tileMeters` = the world height of one tile) and keep the seed fixed.
4. Photo reference (optional, experimental): `textures.from-image {image, out, size:1024}`. Check `seam.after` (about 1 means seamless) and record the source licence in a MANIFEST entry.
5. Gate: run `textures.audit {manifest:"assets/textures/MANIFEST.json"}`, then `textures.audit` on each variants folder. Fix errors such as non-POT sizes, missing maps, a missing licence or oversize maps. Read the warnings, especially DirectX-looking normals.
6. In the engine, blend the base and wet maps by a global `wetness` uniform (0 to 1) and use `_mask.png` for decals. Check at 5 m and 40 m for visible tiling (look-dev checklist).

## Gotchas
- Normal maps must be OpenGL (`normal_gl`) for Godot and three.js. Fetch never takes `nor_dx`/`NormalDX`. The audit's convention check is a heuristic warning, so flip green only when you know which convention the map uses.
- Variant bytes are equal only on the same ImageMagick build. Pin the version in CI or compare masks statistically.
- Damp height is relative to the tile. A 2 m tile with `heightMeters:1` darkens the bottom half. Set `tileMeters` from the material's UV scale.
- from-image takes luma as height, so dark bumps come out as dents. Use it for stand-ins and reference matching, not hero surfaces.
- Keep 2k for tiling sets and 4k only for hero ground. Large sets belong in the asset library, not git.

## Verification
- `MANIFEST.json` has `failed: []`, every entry has `license: CC0`, a `sourceUrl` and a sha256 for each file.
- `textures.audit` passes on the textures folder and each variants folder.
- `VARIANTS.json` records the seed and ImageMagick version.
- Screenshots show wet setts reflecting lamps, sooted brick and no visible tiling at 5 m or 40 m.

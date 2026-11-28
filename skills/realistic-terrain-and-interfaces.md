---
name: realistic-terrain-and-interfaces
description: Make 3D terrain and material boundaries (water/sand, lava/rock, road/dirt, props/ground) read as natural instead of flat shapes abutting, using the bevy-fps-project terrain module.
triggers: [terrain, heightfield, shoreline, lava edge, river, road, interface, blending, flat shapes, contact shadow, splat, fbm]
needs: [Rust + Bevy 0.20 game from templates/bevy-fps-project]
outputs: [src/terrain.rs, level terrain meshes, screenshots]
model: sonnet
cost: low
capabilities: []
---
# realistic-terrain-and-interfaces

## When to use
Any procedural 3D level where ground, liquid, roads or props are separate primitives that just touch. Copy `templates/bevy-fps-project/src/terrain.rs` (pure Rust; tests in `terrain_check/`, run `CARGO_TARGET_DIR=/datanapps/cargo-target/<game> cargo test` there).

## Module map
- Noise: `value_noise`, `fbm`, `ridged` (crests, cracks), `billow` (lumps).
- Mesh: `build_heightfield(grid, height_fn, colour_fn, uv_tile)` -> `HeightMesh` -> `.into_bevy_mesh()`; `slope_uv` blends planar and (height, contour) UVs so cliffs do not band.
- Material: `SplatRule` + `splat_colour` (height x slope x noise) into vertex colours.
- Channels: `polyline_distance` + `carve_channel` (flat bed, smootherstep banks) for rivers, roads, lava runs.
- Interfaces: `interface_sample` / `interface_colour` (rim, depth ramp, foam or heat glow).
- Grounding: `skirt_ring`, `contact_shadow` for half-buried props.

## Checklist
1. Depth cues: shallow-to-deep colour ramp (`depth`), darker and more saturated with depth; never one flat fluid colour.
2. Carved channels: sink the ground along the polyline first, then place the fluid surface below the bank lip. A fluid plane over unmodified terrain is the "flat shape" look.
3. Transition bands: every boundary gets a band on both sides (wet sand / cooled crust `rim`, foam or glow `foam`). Add `wobble` from low-frequency noise so the edge is never a clean contour.
4. Rim materials: tint and rough the rim differently (wet = darker, lower roughness; crust = dark with emissive cracks near the edge).
5. Contact grounding: skirt or bury props below grade, multiply nearby vertex colour by `contact_shadow`, scatter debris at bases.
6. Scale-varied noise: combine at least three scales (macro 100 m, meso 15 m, micro 2 m); use `ridged` for crests, `billow` for mounds; vary tint with low-frequency noise so splat edges are ragged.
7. Atmospheric layering: fog density rising with distance, tinted haze at horizon, darker/bluer far hills, heat shimmer or dust near the interface.
8. Perf caps: grid `n` <= ~256 per chunk (66k verts), chunk and cull beyond that; build meshes once at level spawn, never per frame; keep interface logic in vertex colours, not extra entities; cap scatter counts.
9. Slopes: use `slope_uv` or triplanar; never plain (x,z) UVs on steep terrain.
10. Prove it: screenshot from player height and a low grazing angle at each interface (skill headless-gpu-screenshots, `tools/shot_bevy.sh`), compare before/after, and read the images before declaring done.

## Gotchas
- Greyscale tint only darkens; fix hue with a complementary tint (see docs/LEARNINGS-CHEESEMAGEDDON.md).
- Carving changes the height function: sample the same function for gameplay collision and prop placement.
- Fluid mesh needs `NotShadowCaster` if unlit/emissive and a small depth bias to avoid z-fighting at the edge.

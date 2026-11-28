---
name: realistic-terrain-and-interfaces
description: Make 3D terrain and material boundaries (water/sand, lava/rock, road/dirt, props/ground) read as natural instead of flat shapes abutting, using the bevy-fps-project terrain module.
triggers: [terrain, heightfield, shoreline, lava edge, river, road, interface, blending, flat shapes, contact shadow, splat, fbm, water normal, edge distance]
needs: [Rust + Bevy 0.20 game from templates/bevy-fps-project]
outputs: [src/terrain.rs, level terrain meshes, screenshots]
model: sonnet
cost: low
capabilities: []
---
# realistic-terrain-and-interfaces

Copy `templates/bevy-fps-project/src/terrain.rs` (pure Rust, no game types; `into_bevy_mesh` and `water_normal_image` are the only engine bits, compiled out with feature `no_engine`). Tests live in `terrain_check/`: `CARGO_TARGET_DIR=/datanapps/cargo-target/<game> cargo test` there (20 tests). Part 2 of the module is generalised from two real Cheesemageddon levels (`src/levels/terrain.rs` desert, `terrain_lava.rs` volcano).

## Module map
- Noise: `value_noise`, `value_noise_p` (tileable), `fbm`, `ridged`, `ridged_weighted`, `billow`; shapes `terrace`, `strata`, `dune_profile`, `gully_mask`, `rock_detail`.
- Relief placement: `PeripheryRelief` keeps the walkable square flat and raises mounds only outside it.
- Mesh: `build_heightfield`, or `build_layers(grid, GridOpts{hole,skirt}, height, &[Layer])` for a base mesh plus alpha overlays sharing one height sampling; `slope_uv`/`slope_uv_arc` (arc-length UVs on cliffs); `HeightMesh::{orient_up, compute_smooth_normals, append}`; `height_mesh`, `rows_mesh`, `bank_rows`, `disc_mesh`.
- Material: `SplatRule`+`splat_colour` (data-driven) or `splat_weights4`/`Splat4` (base/coarse/soft/rock).
- Edge distance: `EdgeSrc::{Seg,Disc}` + `EdgeField` raster (O(1) lookup of signed distance to any river/crater/pool) feeds heights, colours and prop rejection.
- Banks: `BankProfile`, `rim_displace`, `carve_bank`, `under_offset`; polyline route `polyline_distance`+`carve_channel`.
- Interface colours: `interface_sample/colour`, `water_gradient`+`WaterPalette`, `wet_band_factor`, `heat_falloff`, `scorch_tint`, `ember_colour`.
- Grounding and dressing: `skirt_ring`, `contact_shadow`, `contact_skirt_mesh`, `drift_mesh`, `reed_clump`, `water_normal_pixels`/`water_normal_image`.

## Steps
1. Build the height function once (noise + `PeripheryRelief` + `carve_bank` from an `EdgeField`); gameplay collision and prop placement call the same function.
2. Emit meshes with `build_layers`: base layer plus alpha overlays (drifts, mud, gravel) with `min_alpha` and a small `y_lift`; add `hole`/`skirt` when a fine mesh (bank strip, arena) replaces part of the coarse one.
3. Add bank strips with `bank_rows`+`rows_mesh`, fluid with `disc_mesh` or a ribbon, coloured by `water_gradient` or `ember_colour`/`heat_falloff`; tint ground with `wet_band_factor` or `scorch_tint`.
4. Dress contacts: `contact_skirt_mesh` under half-buried rocks, `drift_mesh` on the lee side, `reed_clump` at shorelines, `contact_shadow` on nearby vertex colours.
5. Atmosphere: fog density rising with distance plus a far haze ring (see gotchas), tinted horizon.
6. Prove it: screenshots from player height and a grazing angle at each interface (`tools/shot_bevy.sh`), read them before declaring done.

## Checklist
- Depth cues: shallow-to-deep ramp, darker and more saturated with depth; never one flat fluid colour.
- Carve first, then place the fluid surface below the bank lip; a fluid plane over untouched terrain is the "flat shape" look.
- Every boundary gets a band on both sides (wet sand / cooled crust, foam / glow) with `wobble` or `rim_displace` so the edge is never a clean contour.
- Three noise scales (macro 100 m, meso 15 m, micro 2 m); `ridged` for crests, `billow` for mounds.
- Perf: grid `n` <= ~256 per chunk, build once at spawn, interface logic in vertex colours, cap scatter counts.
- Slopes: arc-length or triplanar UVs, never plain (x,z) on steep ground.

## Gotchas
- Shadow cascades plus volumetric fog drew grey, outlined patches on hills (cascade boundaries lit differently through the fog). Fix by lowering fog volume density or limiting cascade distance, and by not relying on fog to hide mesh seams; verify with a screenshot of distant hills.
- Keep the walkable zone flat (relief under ~0.1 m, colliders stay valid) and put big relief in a periphery ring that fades before landmarks.
- Alpha-layered overlays (base + sand drift + mud + gravel, each alpha-blended with `min_alpha`) fade naturally; a single hard vertex-colour splat stair-steps.
- A far haze ring (a large tinted ring or dome beyond the terrain edge) hides the world boundary better than pushing fog density up.
- Greyscale tint only darkens; fix hue with a complementary tint (see docs/LEARNINGS-CHEESEMAGEDDON.md).
- Fluid needs `NotShadowCaster` if unlit/emissive and a depth bias to avoid z-fighting at the edge; the coarse heightfield should sink (`under_offset`) under fine strips.
- Row/disc builders auto-orient winding to +Y; hand-built meshes need `orient_up` or they vanish under back-face culling. Reeds and skirts render two-sided.

## Verification
- `cargo test` in `templates/bevy-fps-project/terrain_check` passes (determinism, monotone bank/terrace, EdgeField vs exact distance, up-facing normals, tileable noise, flat-zone relief bound).
- Screenshots at each interface and distant hills show no grey outlined patches, no hard fluid/land contour, no floating props.

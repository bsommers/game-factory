# Learnings from building Cheesemageddon (Rust + Bevy 0.20 FPS, agent swarm)

First native Rust/Bevy 3D game built with the factory: photoreal post-apocalyptic FPS (3 levels, boss, Solari ray tracing with raster fallback). Starter: `templates/bevy-fps-project`; skills `rust-bevy-fps`, `headless-gpu-screenshots`, `photoreal-pbr-levels`, `asset-library-extraction`, `nvidia-windows-portability`. Generic rules: `docs/LEARNINGS.md`, `swarm/PLAYBOOK.md`.

## Bevy 0.20 API (older docs and model memory are wrong; read `~/.cargo/registry/src/*/bevy-0.20.x/` and its examples)
- `SceneRoot` is now `WorldAssetRoot(asset_server.load("models/x.glb#Scene0"))`.
- `DirectionalLight { shadow_maps_enabled: .. }` (was `shadows_enabled`).
- Events between systems are **Messages**: `#[derive(Message)]`, `app.add_message::<T>()` once, `MessageWriter<T>` / `MessageReader<T>`, `writer.write(..)`. `AppExit` is written the same way.
- `RenderCreation::Automatic(Box<WgpuSettings>)` (boxed). Solari needs `wgpu.features |= SolariPlugins::required_wgpu_features()` before device creation.
- `TextFont { font_size: FontSize::Px(..) }` (not a bare f32); `run_if(a.or(b))` is not available on `in_state(..)` conditions, use a closure with `matches!`.
- Observers: `On<Add<Camera3d>>` with `add_observer`; `Single<&mut CursorOptions>` for cursor grab; `children![..]` macro for UI.

## ECS traps
- **B0001** (conflicting queries in one system) shows up when `Added<T>`/`With` filters overlap `&mut` access on the same component. Fix: drop the `Added<>` filter and track `(suns.count, cams.count)` in a `Local<(usize, usize)>`; re-apply only when the count changes or the resource changed (`apply_look` in the template).
- Enable the bevy **`debug`** cargo feature: system-param errors then name the systems and queries instead of an opaque panic.
- Pause must not rebuild the level: `Playing -> Paused -> Playing` re-runs `OnEnter(Playing)`. Own a `FreshStart` resource, gate the `SpawnSet` chain with `run_if(FreshStart)`, flip it in `SpawnSet::Post`, set it true on teardown. Advancing a level uses an identity `next.set(Playing)` to re-run OnEnter.
- Contract-first modules: `core.rs` (states, `LevelSpec`, `SpawnSet`, messages) edited only by the integrator; one `Plugin` per module; levels early-return unless `*level == LevelId::X`; everything a level spawns carries `LevelEntity` so teardown is one query.
- Register each Message once (two plugins calling `add_message::<T>()` is harmless but hides ownership).
- Unlit meshes (sky dome, sun disc) must get `NotShadowCaster` or the enclosing dome blocks the sun and the level is dark.

## Rendering
- **Solari (`bevy_solari`) forces the deferred renderer for the whole app.** Add `SolariPlugins` only when `--rt` is passed; otherwise raster (SSAO + TAA + bloom + volumetric fog + AgX) stays on the cheaper forward path. With RT on: ambient brightness 0, shadow maps off.
- RT needs GPU ray-query + acceleration-structure features (RTX 20+, RDNA2+). Detect via `RenderDevice::features()`; if absent warn and fall back, never panic. Flags: `--rt`, `--no-rt`, F1 toggle.
- Exposure is per-level EV100 (desert 12.5, bunker 8, city 11). Interiors need an ambient floor in raster mode.

## Runtime and environment
- **Asset paths resolve relative to the executable dir**, not the cwd; with a shared `CARGO_TARGET_DIR` nothing loads. Set `AssetPlugin { file_path: asset_root(), .. }`: cwd `assets/` if present, else `concat!(env!("CARGO_MANIFEST_DIR"), "/assets")`; env `BEVY_ASSET_ROOT` overrides.
- **Rust >= 1.95 required** by Bevy 0.20 (`rust-toolchain.toml` stable, edition 2024). First build is several minutes; use `[profile.dev.package."*"] opt-level = 3`.
- Cargo builds serialize on the target-dir lock, so many agents building at once just queue. Never `cargo clean` in a shared target dir.
- **`pkill -f` / `pgrep -f` with a pattern that appears in your own command line kills your own shell** (exit 144). Kill by PID, or use the `[x]pattern` trick. Hit again with the tracker restart script.
- **`/tmp` is a RAM-backed tmpfs** (stray cargo targets and venvs once filled it to 72 GB). Temp and build output go on `/datanapps` (`CARGO_TARGET_DIR=/datanapps/cargo-target/<game>`, `CLAUDE_CODE_TMPDIR=/datanapps/claude-tmp`).

## Headless GPU screenshots: DeviceLost in Xvfb
- Symptom: the game crashed with wgpu `DeviceLost` when run inside a private Xvfb for `--shot`.
- Resolution so far: force winit onto X11 (`env -u WAYLAND_DISPLAY XDG_SESSION_TYPE=x11`), `WGPU_BACKEND=vulkan`, `MESA_VK_WSI_DEBUG=sw` (GPU renders, CPU presents). With that, `tools/shot.sh` produced screenshots of all three levels. This is in `tools/shot_bevy.sh`.
- Honest status: the Cheesemageddon gpu-debug agent was still working when this was written (its checkpoint listed it as pending), so extra causes may exist (RT features under Xvfb, driver-specific). Treat X11 forcing as the known-good fix and check the game's `docs/CHECKPOINT.md` for newer notes. Software Vulkan (lavapipe) cannot run Solari.

## Swarm and cost
- Per-task model routing paid off: sonnet for planning/research and all gameplay modules, haiku for mechanical work (texture fetcher, lint), opus nearly never. A hook enforcing cheap models for planning subagents (override token in the prompt) kept this honest.
- Agents must not edit `core.rs`; they list needed contract changes in their report, the integrator applies them between waves.
- Track token and dollar cost per agent: `swarm/bin/tokens.mjs` feeds the dashboard panel and header totals (committed in the factory as 9e6b01b). Start it with the tracker server; copy the updated `swarm/` into sibling games to get the panel.
- Procedural assets are a good first pass: Blender-built rigged glb (`tools/build_fatniss.py`: Idle/Run/Shoot), numpy-synth audio (`tools/gen_audio.py`), Poly Haven CC0 textures (`tools/fetch_textures.mjs`). Agents cannot judge feel or sound; a human reviews.
- Meshy glb rigs arrive in odd units (cm-ish) and orientation: normalise from computed bounds after load, and look up animation clips by name/index from the glb json.

## Realism pass: HDRI sky + PBR sets (desert/city)
- A grey murky sky was just the wrong HDRI: a sunset image drives both Skybox and IBL. Swap to a clear-midday Poly Haven HDRI (e.g. `goegap`, 2k; ~5 MB), take the sun direction from the sky (`sun_from_sky`), drop the synthetic sun gain (the disc is in the image), then retune `sky_brightness`/`env_intensity` (about 14000/11000 nits at EV100 13.7 with 100k lux sun). Pick the HDRI by Poly Haven categories (`clear`, `midday`), not by name.
- **Saturation-tint lesson:** multiplying a saturated albedo by a grey vertex colour or grey tint does NOT desaturate it, it only darkens. To neutralise an orange sand or a pink paver, tint with the complementary hue (e.g. bluish `srgb(0.76,0.8,0.9)` over orange sand, `srgb(0.8,0.88,1.0)` over brown pavers), or lerp the vertex colour toward its own luminance first.
- Dark source albedo (dry riverbed rock) renders near-black under a high sun; tints above 1.0 via `Color::linear_rgb(2.3,2.1,1.95)` are fine for brightening a PBR set.
- Planar (x,z) UVs on heightfield terrain smear on steep slopes and show as contour banding on distant hills; use triplanar or fade normal maps on slopes.
- Tool: `tools/fetch_textures.mjs` is now idempotent (reuses manifest entries whose files exist), supports `--force`, `--only <biome|sky|biome/name>` and per-sky `res`. Query `https://api.polyhaven.com/assets?t=textures|hdris` for categories/tags to choose candidates, always list fallback slugs.

## Terrain and material interfaces (flat shapes abutting look)
- Symptom: lava, water, roads and props looked like flat shapes dropped onto terrain. Fix is structural, not texture: carve the ground along a polyline, give every boundary a transition band on both sides (rim, depth ramp, foam/heat glow), ground props with skirts and contact shadow, and break contours with low-frequency noise.
- Planar UVs band on slopes: blend to a (height, contour) projection by normal.y.
- Packaged as `templates/bevy-fps-project/src/terrain.rs` (pure Rust, 20 unit tests via `terrain_check/`) and skill `realistic-terrain-and-interfaces`. Reconciled against the merged Cheesemageddon `src/levels/terrain.rs` (desert) and `terrain_lava.rs` (volcano): the module is now a game-agnostic superset (edge-distance raster, bank profile with rim displacement, heat/scorch/ember colours, water gradient, layered heightfield with hole/skirt/alpha overlays, contact skirt, drift, reeds, tileable water normals, strata, periphery relief).
- Honest lessons from the real levels:
  - Grey, outlined/posterised patches on hills (and a lilac band at the sky top) were NOT shadow cascades, biases, fog, SSAO, TAA or overlay layers: the cause was Bevy `ColorGrading.shadows.gamma` (1.18). Its luminance-weighted shadows section flips per pixel on sunlit terrain and CA/TAA/post resampling turn it into hard ragged patches. Fix: leave `shadows.gamma` at 1.0 and use `midtones.gamma` for lift. Diagnose by bisecting env toggles for every post stage including the colour grade (an `all post off` run was clean, then add stages back one by one); single-effect removals mislead because several stages amplify the same artefact.
  - Keep the walkable zone flat (relief < ~0.1 m so colliders and prop placement stay valid) and put the relief in a periphery ring that fades out before landmarks.
  - Alpha-layered splat overlays (base mesh + drift/mud/gravel meshes with alpha and a tiny y-lift) beat a single hard vertex-colour splat, which stair-steps at cell size.
  - A far haze ring hid the world edge better than raising fog density.
  - Arc-length (y / sin theta) UVs on steep triangles fix cliff stretching; flat triangles keep shared vertices so the mesh stays small.
  - The coarse heightfield must sink slightly (`under_offset`) under fine bank strips, and builders should auto-orient winding to +Y instead of reasoning about it per call.

## Visual polish and performance lessons (levels 1-5 final passes)
- **Far terrain wrong colour: check `DistanceFog` first.** Desert ridges looked lavender-white because cold fog (density 0.0007) covered 40-85% of anything past 800 m. Warmer fog colour, lower density (0.00052) and a terracotta rock tint fixed it; re-baking vertex haze and refining the mesh barely changed anything.
- Vertex colour multiplies albedo and texture: on a near-black base it does nothing visible. Raise albedo and add a small emissive (volcano ground) instead.
- A mesh with only top/bottom vertices (frustum beams) interpolates alpha linearly; do not add per-height fades, they zero a vertex and the mesh vanishes. Nest 3-4 shafts with falloff for soft volumetric-looking beams.
- Flat emissive slabs (neon signs) blow out to a pale mint after AgX; add an emissive LED-matrix texture (metric UVs, `uv_transform` scale for tile size) and lower the intensity.
- Voronoi crack textures read as straight polygons: domain-warp the cell coordinates and jitter the edge distance.
- `tools/shot.sh` style scripts run a specific binary (debug); building release changes nothing in the shots. Check which binary a screenshot tool launches.
- **Perf on a shared box:** under Xvfb software WSI with other GPU users, fps is bimodal (12/17/26/45-60) regardless of config, so fps cannot attribute cost. Add debug toggles (`NOSHADOW`, `NOSSAO`, `MAXLIGHTS=N`, `MESHDIV=K`, `--res WxH`) and A/B alternating binaries with medians (`ab_bench.sh`). Findings for the city: post effects (DoF, volumetric fog, bloom) dominate when the GPU is free; shadows ~+1 fps, light count, resolution and mesh count made no difference in the slow mode. Env toggles must carry the game prefix (`CHEESE_NOSSAO`): bare names do nothing and silently invalidate a sweep. Never `pgrep -f` inside a wait loop on its own pattern.
- Next perf step would be GPU timestamp queries per pass or an idle machine / real window.

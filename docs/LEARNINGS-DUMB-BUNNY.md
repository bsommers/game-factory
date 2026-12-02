# Learnings from The Adventures of Dumb Bunny (open-world three.js web game, 4-agent Sonnet swarm)

Source: https://github.com/bsommers/adventures-of-dumb-bunny (`docs/swarm/reports/`). Format: **what happened -> rule**.

## Contract
- **A web scaffold + three.js works** with no build step: vendor three (`vendor/three`, r187) and an import map in `index.html`. Load the
  renderer/HUD/audio with dynamic `import()` gated on `window.WebGLRenderingContext`, so the template's Node test that imports `main.js` with
  a fake DOM (botplay contract) still sees a pure sim loop and no menu.
- **Write the coordinate mapping as a checked formula, not prose.** Sim plane (x east, y north) -> three (x, h, -y); a +z-facing model
  faces sim heading `a` at `rotation.y = a + PI/2`. My first draft of the contract argued with itself; agents need the one-liner + a test.
- **Keep the generic botplay contract alive in an open-world sim**: level JSON with `world:'open'` + `chapters[]` plays the real game; levels
  without `world` (`width/height/player/goal/entities`) fall back to a flat arena so `test/system/*` passes unmodified. Botplay plays one
  chapter per level file (the test loop is 60 s), the browser plays the whole `CAMPAIGN`.
- **Shared static layout belongs to the orchestrator** (`terrain.js`: heightAt/zoneAt/roadX) so sim, renderer and minimap agree from minute 1.

## Swarm / tracker
- The SWARM.md template said `node <tracker>/bin/track.mjs` and nothing substituted it -> fixed with `{{tracker}}` in swarm-plan.
- `serve.mjs` printed `127.0.0.1` even when `SERVE_HOST` bound the LAN address -> now prints the bound host.
- LAN demo: `TRACKER_HOST=192.168.1.x TRACKER_PORT=4790 node tools/swarm-tracker/dashboard/server.mjs` and
  `SERVE_HOST=192.168.1.x node tools/serve.mjs 8091` (bind the LAN address, not 0.0.0.0, to stay off other interfaces).
- Four Sonnet agents (sim, world render, characters, UI/audio) with disjoint `owns:` finished in 2-10 min each; integration took one pass
  because every cross-module call was in ARCHITECTURE.md with its exact signature.

## 3D / art
- **GLB with separate part meshes and no skin** (a 3D-printed figurine) animates fine by re-parenting each part under a pivot Group at the
  joint end (top of arm/ear, top of foot) and rotating pivots; add squash-stretch on a parent. `tools/3d/glb-inspect.mjs` tells you which.
- **PBR without an environment map looks dead.** Dark source albedo (plush 0.23/0.14/0.06) read as a brown blob until a low-intensity
  `RoomEnvironment` PMREM (`scene.environmentIntensity = 0.35`) was added; the same model looked right in the preview tool that had one.
- **Third-person camera in a forest needs occlusion handling** or half the shots are canopy. Raycast head->camera against
  trunk/foliage/bush/rock InstancedMeshes every 2nd frame, pull in fast, ease out slow (`tools/web/3d/snippets/camera-occlusion.js`).
- `PCFSoftShadowMap` is gone in three r187: use `PCFShadowMap` + `shadow.radius`.
- **Exporting procedural characters to an asset library**: three's GLTFExporter needs FileReader/Blob; `tools/3d/group-to-glb.mjs` is a
  Node writer (bakes transforms, keeps indices, PBR + sheen + emissive strength). Keeping indices cut files 3.5x. Check exports with
  `glb-roundtrip-check.mjs` (GLTFLoader in Node via `three-node-loader.mjs`) and render previews with `glb-preview.mjs` (headless Chrome).
- `library.add` with plain GLB files writes no preview, but models require one: `tools/library-attach-previews.mjs` copies PNGs in and
  re-fingerprints with the library's own `fingerprint()`. The public-publish license gate then still needs a human `license-set`.

## Reusing an existing rigged character (Perring Parkway Pete)
- Search the sibling repos before modelling: `find ~/src/fun -iname '*<name>*'` found the boss as a rigged Meshy GLB (3 clips) in three repos
  plus a character bible (`pawedracer/tools/character-pipeline/bibles/pete.json`) and reference sheets.
- Meshy exports embed 4k PNG textures (45 MB). `tools/3d/glb-shrink-textures.mjs in.glb out.glb --max 1024` re-encodes them
  (JPEG when opaque) and repacks the BIN chunk: 4 MB, skin and animations byte-identical.
- `glb-roundtrip-check.mjs` cannot decode textures in Node (`self is not defined`); verify textured models with `glb-preview.mjs`.
- `glb-preview.mjs` writes next to the GLB unless `--outdir` is given; a directory as a positional arg fails with EISDIR.

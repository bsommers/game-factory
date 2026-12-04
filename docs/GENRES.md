# Genres

Games and asset libraries next to `game-factory` in `/home/bill/src/fun`, grouped by family. Family comes from each project's README (first 30 lines); an entry is `other` when the README does not say enough to place it. "Closest style" names a preset in [STYLES.md](STYLES.md) only where the comparison table or a README ties them; `-` means unknown.

Families: side-scroller, top-down pixel, 3d, first-person shooter, voxel block, photoreal, asset-library, demo, other.

| Directory | Family | Notes |
|---|---|---|
| `pawfall` | side-scroller | Pitfall! parody: run, jump and vine-swing through a 120-screen jungle. Closest style: `retro-8bit-sidescroller` (reference game). |
| `micromaze` | top-down pixel | "Zero-dependency, top-down pixel wave-defense game", Micro Center parody. Closest style: `top-down-arcade`. |
| `pawgger2` | top-down pixel | Blocky 8-bit Frogger parody, all art drawn in code. Closest style: `top-down-arcade` (lane-crossing, not a shooter). |
| `callofcheeseduty-ratops` | 3d | Third-person tactical shooter in Godot 4.7, six levels, generated models. Closest style: -. |
| `colbdysseus` | 3d | Third-person 3D action-adventure, vendored three.js. Closest style: `lowpoly-3d` or `cel-shaded-toon-3d` (unconfirmed). |
| `cheesemageddon` | first-person shooter | Post-apocalyptic 3D FPS in Rust + Bevy; README says "not yet fully photoreal". Closest style: `raycaster-fps` by camera only. |
| `duum` | first-person shooter | KÄSEKRIEG: Claws of Marmalade, Wolfenstein-style maze shooter with a WebGL2 ray tracer. Closest style: `raycaster-fps` (reference game). |
| `microblocks` | voxel block | Third-person, 0.125 m voxels; mine, craft, build. Characters Super Colby, Dumb Bunny, Perring Parkway Pete. Closest style: `hires-voxel-open-world` (reference game). In progress; contract in its `ARCHITECTURE.md`. |
| `adventures-of-dumb-bunny` | photoreal | Open-world 3D browser game: "Cartoon shapes, photoreal rendering" (PBR fur, soft shadows, IBL, ACES, bloom). Closest style: -. |
| `omega-ratrace-3d` | photoreal | "A photoreal 3D take" on Omega Race, vendored three.js, ACES, bloom, GTAO, SMAA. Closest style: -. |
| `character-library` | asset-library | Reusable Colby/Pete character art: turnaround sheets, bibles, prompts, billboards. CC0. |
| `cheesemageddon-assets` | asset-library | GLB models, Poly Haven PBR textures, HDRI skies, sfx and music for Cheesemageddon. |
| `dumb-bunny-assets` | asset-library | GLB models for Adventures of Dumb Bunny (Dumb Bunny, Pete, raccoons, ferrets, Fox, carrots, cones). CC0. |
| `pawfall-assets` | asset-library | Sprites, tiles, fx, sfx and chiptune songs extracted from PawFall. CC0. |
| `SuperColby-library` | asset-library | No README; folder of character jpegs, a Meshy rigged zip and a notes `.md`. Not in the factory library format. |
| `c64-retro-xmas-demo` | demo | Single-file C64-style Christmas demo, 384x272 canvas, 16 colours, WebAudio chiptune. |
| `catxzzon` | other | Zaxxon clone: isometric diagonally scrolling shooter. Closest style: `top-down-arcade` (reference game per STYLES.md; README says isometric). |
| `colbauralux` | other | Neon real-time strategy parody of Auralux, code-generated art and sound. Closest style: -. |
| `govee-` | other | Python tool for designing Govee curtain-light animations, not a game. |
| `grimalkin-1010` | other | Arcade space shooter with two renderers (Canvas 2D retro, WebGL2 2.5D) switchable with M. Closest style: -. |
| `lantern-run` | other | Collect embers with a dying lantern; README gives no camera or art style. Scaffolded with game-factory. |
| `movie` | other | No README; holds the "Adventures of Lady Melanie n Super Colby" comic zip. |
| `omega-ratrace` | other | Omega Race remake drawn with canvas paths, plus a 232x130 VIC-20 mode. Closest style: -. |
| `pawedracer` | other | Pod-racing parody with switchable retro, toon and ghibli looks; README gives no camera. |
| `pawgger` | other | Frogger parody with three switchable styles (retro 8-bit, ghibli, toon), Canvas 2D. Closest style: `top-down-arcade` (sibling of `pawgger2`). |

## Counts by family

| Family | Count |
|---|---|
| side-scroller | 1 |
| top-down pixel | 2 |
| 3d | 2 |
| first-person shooter | 2 |
| voxel block | 1 |
| photoreal | 2 |
| asset-library | 5 |
| demo | 1 |
| other | 9 |
| **Total** | **25** |

`game-factory`, `node_modules` and hidden directories are skipped.

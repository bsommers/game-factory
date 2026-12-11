# Genres

Games and asset libraries in the same parent directory as this repo, grouped by family. Family comes from each project's README (first 30 lines); an entry is `other` when the README does not say enough to place it. "Closest style" names a preset in [STYLES.md](STYLES.md) only where the comparison table or a README ties them; `-` means unknown.

Genre starters: `factory new <dir> "<Title>" --web --genre <id>` scaffolds a small playable game of a family, with its libs, kits and style preset. Godot genres (descriptor `templates/genres/<id>/genre.json` with `"engine": "godot"`) take no `--web`: `factory new <dir> "<Title>" --genre <id>`.

| `--genre` | Family | What you get | Doc |
|---|---|---|---|
| `brawler-2.5d` | brawler | side-scrolling beat-em-up: `brawler25d` sim + bot, vector placeholder characters, one level with three waves and a boss, style `toon-2.5d-brawler` | [GENRE-BRAWLER-25D.md](GENRE-BRAWLER-25D.md) |
| `fighter-2.5d` | versus fighter | one-on-one fighter: `fighter2d` + `fighter-cpu`, two procedural GLB mannequins (rushdown Red, zoner Blue) posed by pose-lib on vendored three.js, 2-match ladder, versus mode, HUD, style `fighter-2.5d` | [GENRE-FIGHTER-25D.md](GENRE-FIGHTER-25D.md) |
| `mystery-action-3d` | mystery-action | Godot 4.7 third-person investigation + action skeleton, Godot project in `game/` on `templates/godot-action3d`: `Casebook` autoload, `look/v1` applier (volumetric fog, glow, AgX, SSR/SSAO/SDFGI), fog-lit demo district with gas lamps, sample `mystery/v1` case and `dialog/v1` interview, style `victorian-gaslight` (wave 0: no clue spots, deduction board or dialog player yet) | [GENRE-MYSTERY-ACTION-3D.md](GENRE-MYSTERY-ACTION-3D.md) |

`stud-open-world` is not a `--genre` overlay. It is the optional lib `stud-grid` (`--libs stud-grid`) plus the skill of the same name. A playable starter waits until a Godot scene exists. See [GENRE-STUD-OPEN-WORLD.md](GENRE-STUD-OPEN-WORLD.md).

Families: side-scroller, brawler, versus fighter, top-down pixel, 3d, mystery-action (3D investigation + action), first-person shooter, voxel block, stud brick, photoreal, asset-library, demo, other.

| Directory | Family | Notes |
|---|---|---|
| `pawfall` | side-scroller | Pitfall! parody: run, jump and vine-swing through a 120-screen jungle. Closest style: `retro-8bit-sidescroller` (reference game). |
| `clubpharmacy` | brawler | "Mams Club: Ned the Pharmacist", a 2.5D browser beat-'em-up (lane brawler) through 13 warehouse-store departments. Closest style: `pixel-2.5d-parallax` (unconfirmed). |
| `super-mamsclub-fighter` | versus fighter | 2.5D one-on-one versus fighter: rigged 3D GLB characters on a side-on plane (vendored three.js), 12-fighter roster from the sibling casts, CPU levels 1-8, arcade ladder. Closest style: `fighter-2.5d` (reference game). Genre kit: `fighter2d` + `fighter-cpu` libs, `fighter.*` capabilities, skill `make-versus-fighter`, `examples/super-mamsclub-fighter/`. |
| `micromaze` | top-down pixel | "Zero-dependency, top-down pixel wave-defense game", Micro Center parody. Closest style: `top-down-arcade`. |
| `pawgger2` | top-down pixel | Blocky 8-bit Frogger parody, all art drawn in code. Closest style: `top-down-arcade` (lane-crossing, not a shooter). |
| `callofcheeseduty-ratops` | 3d | Third-person tactical shooter in Godot 4.7, six levels, generated models. Closest style: -. |
| `pharma3D` | 3d | "Mams Club 3D", a Godot 4.7 3D remake of `clubpharmacy` (same lane-brawler sim ported to GDScript, checked frame by frame; chase camera, rigged GLB hero). Closest style: -. |
| `colbdysseus` | 3d | Third-person 3D action-adventure, vendored three.js. Closest style: `lowpoly-3d` or `cel-shaded-toon-3d` (unconfirmed). |
| `baby-lewis` | mystery-action | "Fog & Gaslight", a third-person action mystery set in London, 1854; Godot 4.7, in design. Closest style: `victorian-gaslight` (reference game). Genre: `mystery-action-3d`. |
| `cheesemageddon` | first-person shooter | Post-apocalyptic 3D FPS in Rust + Bevy; README says "not yet fully photoreal". Closest style: `raycaster-fps` by camera only. |
| `duum` | first-person shooter | KÄSEKRIEG: Claws of Marmalade, Wolfenstein-style maze shooter with a WebGL2 ray tracer. Closest style: `raycaster-fps` (reference game). |
| `microblocks` | voxel block | Third-person, 0.125 m voxels; mine, craft, build. Characters Super Colby, Dumb Bunny, Perring Parkway Pete. Closest style: `hires-voxel-open-world` (reference game). In progress; contract in its `ARCHITECTURE.md`. |
| `arthurian` | stud brick | Construction-toy action and stud-grid building in an open world. The hero is a golden knight modeled on a local reference photo. Lib: `stud-grid`. Theme `medieval` (D dorian bed, sword clash) in `examples/medieval-audio` and in `arthurian-assets`. Not a voxel game. |
| `adventures-of-dumb-bunny` | photoreal | Open-world 3D browser game: "Cartoon shapes, photoreal rendering" (PBR fur, soft shadows, IBL, ACES, bloom). Closest style: -. |
| `omega-ratrace-3d` | photoreal | "A photoreal 3D take" on Omega Race, vendored three.js, ACES, bloom, GTAO, SMAA. Closest style: -. |
| `character-library` | asset-library | Reusable Colby/Pete character art: turnaround sheets, bibles, prompts, billboards. CC0. |
| `super-mamsclub-fighter-assets` | asset-library | Web-sized fighter GLBs, canonical bone manifest and procedural model specs for super-mamsclub-fighter. |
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
| brawler | 1 |
| versus fighter | 1 |
| top-down pixel | 2 |
| 3d | 3 |
| mystery-action | 1 |
| first-person shooter | 2 |
| voxel block | 1 |
| stud brick | 1 |
| photoreal | 2 |
| asset-library | 6 |
| demo | 1 |
| other | 9 |
| **Total** | **31** |

`game-factory`, `node_modules` and hidden directories are skipped.

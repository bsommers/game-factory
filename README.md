<p align="center"><img src="docs/assets/logo.png" alt="Game Factory" width="900"></p>

# game-factory

> **Bootstrap first.** Before using Game Factory tools in any game, read the [Game Factory Handbook](https://github.com/bilGameForge/game-factory-handbook#readme) and its [agent instructions](https://github.com/bilGameForge/game-factory-handbook/blob/main/AGENTS.md). Use its catalog to select tools, then follow the local setup instructions.

## Factory Console

Start with [bgf](docs/CONSOLE.md#bootstrap-with-bgf) to observe an existing game or scaffold a new repository.

Run `bin/gf serve --project examples/console` for the [local dashboard](http://127.0.0.1:8420). Read the [console guide](docs/CONSOLE.md) before scanning or launching. Store intent in the game's design/project.json, track observed work with FLX, and run `bin/gf design validate --project GAME` before a handoff. Keep inventory reports private. Builds and emulator commands preview by default.

<!-- game-skills:start -->
## Game skills: everything stays coordinated

This applies to people and AI agents alike. Skills for this game factory live in [game-skills](https://github.com/bilGameForge/game-skills). Its skills cover the factory, genres, gameplay, engines, art, audio, assets, testing and release.

When you change a command, flag, format, paid behaviour or workflow here, update the skills that describe it in [game-skills](https://github.com/bilGameForge/game-skills) and this repo's [handbook](https://github.com/bilGameForge/game-factory-handbook) page in the same working session. If you cannot, write "game-skills update needed" or "Handbook update needed" in your pull request or checkpoint.

Factory skills are still written here, in `skills/*.md`, and copied to [game-skills](https://github.com/bilGameForge/game-skills). After changing one, run `python3 scripts/import-game-factory.py` in game-skills and include the result in the same piece of work. Check the [skill catalog](https://github.com/bilGameForge/game-skills/blob/HEAD/docs/CATALOG.md) before writing a new skill; skills not tied to this repo's capabilities go in game-skills.
<!-- game-skills:end -->

Reusable tooling for building games with a swarm of AI coding agents: a task manifest and live dashboard, Godot test/screenshot/build scripts, asset fetching, procedural audio and Blender model generators, and notes on what went wrong so the next game goes faster.

> **Part of the Game Factory ecosystem** — see the [Game Factory Handbook](https://github.com/bilGameForge/game-factory-handbook) for how this repo fits with the others ([this repo's page](https://github.com/bilGameForge/game-factory-handbook/blob/HEAD/handbook/02-repos/game-factory.md)).

Extracted from **KÄSEKRIEG: RAT OPS** (Godot 4.7 third-person shooter): https://github.com/bsommers/callofcheeseduty-ratops

## Layout
| Path | What |
|---|---|
| `bin/factory` | CLI over the capability registry (`factory help`, `factory capabilities --json`, `--json` and stable exit codes everywhere); `factory new <dir> "<Title>" [--web]` scaffolds a game repo (`--web` = zero-dep browser game with the tracker; Godot otherwise); `factory sync <dir>` refreshes its tooling |
| `factory-core/` | Capability registry (styles, library/registry, guide, project, kits, swarm, docs): `{name, summary, inputSchema, outputSchema, handler}` returning `{ok,data,error,next}` |
| `api/`, `mcp/` | `factory serve --port N` (127.0.0.1 REST + OpenAPI + SSE) and `factory mcp` (stdio MCP tools + resources) generated from the registry; see `docs/SURFACES.md`, `AGENTS.md` |
| `swarm/` | Agent swarm tracker: `bin/swarm-plan.mjs` (manifest → per-agent prompts), `bin/track.mjs` (progress events), `dashboard/server.mjs` (live dashboard, serves `out/` and `dist/` images, follows symlinks), `PLAYBOOK.md`, `PROTOCOL.md`, templates |
| `tools/brand/gen.mjs` | Regenerates the brand kit (`assets/logo.*`, `docs/assets/{logo,icon,social}.*`, `docs/assets/icons/icon-*.*`; PNGs via inkscape, `--no-png` to skip) |
| `tools/` | `godot.sh`, `install_godot.sh`, `run_tests.sh` (headless Godot tests), `shot.sh` (GPU screenshots in a private Xvfb, no desktop window), `build.sh` (export linux/windows/macos), `qa.sh`, `fetch_assets.mjs` (CC0 Poly Haven/ambientCG fetcher), `blender_ipc/` (interactive Blender 5.0+ live GUI IPC bridge + sandbox-safe client), `print/stl_verify.py` (binary STL watertightness, 2-manifold & bilateral symmetry QA) |
| `factory-core/languages/` | Language axis: `languages.list/show`, `project.new --lang gdscript\|js\|go\|rust\|python` (see `docs/LANGUAGES.md`) |
| `templates/godot-project/` | Autoloads (events/settings/game/defs), test runner and screenshot harness, `project.godot` |
| `examples/super-mamsclub-fighter/` | Reference game for the `fighter-2.5d` genre (versus fighter): what the factory lifted from it and a sample fighter def |
| `factory-core/fighter/`, `spec/v4/fighter2d.md` | `fighter.validate` (schema + semantic checks over fighter JSON) and `fighter.simulate` (scripted duel or CPU-vs-CPU win matrix + frame-data table); engine contract and schema `spec/v4/schemas/fighter2d.schema.json` |
| `examples/ratops/` | Real specimens: SWARM.md manifest, procedural Blender character/prop builders, audio synth, level converter |
| `factory-core/dialog/`, `docs/DIALOG.md` | `dialog/v1` branching conversations: `dialog.validate` (against a mystery/v1 case), `dialog.simulate` (paths, reveals, dead ends), `dialog.graph` (Mermaid), `dialog.export` / `dialog.import` (CSV/PO voice and localisation keys) |
| `factory-core/level-forge/`, `docs/LEVEL-FORGE.md` | Levels for any 2D side-view game through one adapter: `levelforge.check` / `.kit` / `.finish` / `.seed` / `.new` (spends Claude usage) / `.approve` |
| `factory-core/ontology/`, `spec/ontology/`, `docs/ONTOLOGY.md` | Game-agnostic action catalog (implemented / partial / gap per verb) and ontology vocabulary: `ontology.actions`, `ontology.validate` (entities, relations, catalog action ids) |
| `docs/MODELS.md` | Generate/export 3D models (obj, stl, ply, glb/gltf, 3mf) for printing, Blender, engines: `models.*` capabilities, mesh library |
| `docs/PROPS.md` | Prop catalogues (`props/v1`): `props.validate/plan/ingest/sheet`, Meshy MCP batches with credit caps, seed list `examples/baby-lewis/props.catalog.json` |
| `docs/BUILDINGS.md` | Modular brick building kit (Blender or Node GLBs + `kit.json`), facade grammar for four period styles, validator, per-block MultiMesh bake: `buildings.*` |
| `docs/LEARNINGS.md` | Mistakes and fixes from the first build |
| `docs/LEARNINGS-PAWFALL.md` | Mistakes and fixes from the PawFall web-game swarm |
| `docs/LEARNINGS-SANTAS-HOLLOW.md` | Software-rendered TypeScript web game: Node-rendered frame sheets, whole-run bot balance matrix (soft lock, NaN health, bot-on-ice), touch audit in CSS pixels, stub-first parallel boss agents |
| `docs/LEARNINGS-CHEESEMAGEDDON.md` | Bevy 0.20 API changes, Solari RT, headless GPU shots, cost routing from the Rust FPS swarm |
| `templates/bevy-fps-project/` | Rust + Bevy 0.20 FPS starter (core contract, one Plugin per module, Solari RT + raster preset, `--shot`) |
| `docs/LEARNINGS-SUPER-MAMSCLUB-FIGHTER.md` | 2.5D versus fighter: multi-key `--with`, Meshy clip merges and texture shrink, rig-neutral poses across rigs, contract-first 5-agent swarm |
| `docs/LEARNINGS-DUMB-BUNNY.md` | three.js open-world web game: import map + dynamic render imports, part-pivot GLB animation, IBL, camera occlusion, GLB export for libraries |
| `docs/LEARNINGS-SANTAS-HOLLOW-STANDALONE.md` | Canvas-2D TypeScript fixed shooter (standalone build): style in the painter, one shared bot for attract mode, tests and balance, safe gaps by reachable position, hold-fire for touch |
| `docs/LEARNINGS-EMMAUS-TRAIL.md` | Zero-dependency TypeScript trail-survival sim (built outside the factory by a parallel swarm): one contract file, closed id lists, headless engine with a declarative view, bot-driven balance, checks that must not report OK on nothing, browser smoke run at three sizes |
| `docs/NEXT-GAME.md` | Plan for an outdoor/open-world follow-up |

## Web-game extras (`factory new <dir> "<Title>" --web`)
| Tool | What |
|---|---|
| `tools/serve.mjs`, `tools/shot.mjs` | zero-dep static server; headless-Chrome screenshots/frames/key-driving via CDP |
| `tools/sheet.mjs <artModule>` | validates a PixBuf art module against `defs.artManifest()` and renders a contact-sheet PNG |
| `tools/check-imports.mjs [src]` | integration lint: every relative import resolves and every named import is really exported (catches contract drift between parallel agents) |
| `tools/validate-level.mjs <level.json>`, `tools/botplay.mjs --level id --seeds 1,2,3` | generic level validator (JSON + `id`, plus the game's own `src/levels/level.js` `validateLevel` if present); bot-play harness over the game's `src/sim` (exit 2 when the game has none) |
| `src/lore/lore.json`, `tools/validate-lore.mjs` | game lore convention `lore/v1` (world + characters with owned `art[]`); the validator checks it against `ART`, and the library adapter reuses the descriptions |
| `templates/genres/brawler-2.5d/`, `src/lib/{brawler25d,view25d,vec-toon,biped-rig}.js` | `--genre brawler-2.5d`: playable 2.5D beat-em-up overlay (sim, bot, renderer, level, style `toon-2.5d-brawler`); see docs/GENRE-BRAWLER-25D.md and docs/LEARNINGS-CLUBPHARMACY.md |
| `templates/genres/fighter-2.5d/`, `src/lib/{fighter2d,fighter-cpu}.js` | `--genre fighter-2.5d`: playable 2.5D versus fighter overlay (two procedural GLB mannequins posed by pose-lib on vendored three.js, CPU opponent, bot, 2-match ladder, versus mode, HUD, style `fighter-2.5d`); see docs/GENRE-FIGHTER-25D.md |
| `templates/genres/mystery-action-3d/` (`genre.json` `engine: godot`), `styles/presets/victorian-gaslight/` | `--genre mystery-action-3d` (no `--web`): Godot 4.7 third-person investigation skeleton, Godot project in `game/` on `templates/godot-action3d` (Casebook autoload, look/v1 applier for volumetric fog/glow/AgX/SSR/SSAO/SDFGI, fog-lit demo district, sample mystery/v1 case and dialog/v1 interview, style `victorian-gaslight`); see docs/GENRE-MYSTERY-ACTION-3D.md |
| `tools/menu-smoke.mjs`, `src/ui/touch.js` | menu click-through smoke (headless Chrome, `--strict`); touch controls (floating stick, hold zone, tap buttons) |
| `scripts/verify.sh` (`npm run verify`) | post-build gate: lint:imports, tests, validate every `src/levels/*.json`, botplay each level |
| `web.*` capabilities | `web.validate-level`, `web.botplay`, `web.sheet`, `web.verify`, `web.serve` drive the tools above through CLI (`factory call`), HTTP, MCP and the generated clients; they run the *project's own* `tools/*.mjs`, so a game can customise them |
| `tools/3d/pose-lib/` (from `tools/web/3d/pose-lib`) | rig-neutral procedural humanoid poses for three.js (Mixamo, rigify, custom and part rigs from one pose library), plus `gallery.html?src=<glb>&pose=<name>&t=` for pose QA shots |
| `tools/build-pages.mjs`, `tools/fighter-balance.mjs`, `tools/fighter-frame-data.mjs` | GitHub Pages assembler (`docs/site` + the game under `/play/`); versus-fighter CPU-vs-CPU win matrix and frame-data doc from `--roster <module>` |
| `tools/3d/` (from `tools/web/3d`) | `glb-inspect.mjs` (parts/bbox/materials/rig), `three-node-loader.mjs` (run three.js import-map code in Node), `group-to-glb.mjs` (three Group -> GLB in Node), `glb-roundtrip-check.mjs` (GLTFLoader parse check), `glb-preview.mjs` + `.html` (headless preview PNGs), `glb-shrink-textures.mjs` (resize/re-encode embedded textures with ImageMagick: a 45 MB Meshy GLB -> 4 MB, rig and clips untouched), `snippets/camera-occlusion.js`; example exporter `examples/dumb-bunny/export-creatures.mjs` |
| `tools/remote/rexec.sh` | run heavy commands (tests, renders, sweeps) on a build host in a synced per-agent slot: `REXEC_HOST=om1 tools/remote/rexec.sh --slot a -- npm test`; host from `REXEC_HOST` or `factory.config.json` `remote.host`; see `docs/REMOTE.md` |
| `tools/vector-sheet.mjs`, `tools/model-to-sheet.mjs` | render a CHARS vector module or a GLB/glTF to per-character sprite sheets (`<id>.sheet.png` + `.sheet.json`, the sprite-override format) and a contact sheet; skill `sprite-sheets-from-vectors-and-models` |
| `tools/lan.sh` | serve the game + swarm tracker on the machine's LAN address (`lan.sh [gamePort] [trackerPort]`, `lan.sh stop`) |
| `tools/library-attach-previews.mjs` | attach preview PNGs to plain-file assets in a library (re-fingerprints with the library's own format.mjs) |
| `tools/build-web.mjs`, `tools/package-desktop.mjs`, `tools/desktop/` | `npm run build` (single-file + zip), `npm run package[:all]` (Neutralino desktop archives for linux/win/mac with launchers and installers), smoke tests; see `docs/BUILD-WEB.md` |
| `tools/contact_sheet.sh`, `tools/smoke_web.sh` | labelled contact sheet of screenshots (ImageMagick); smoke test of the shipped single-file build |
| `tools/swarm-tracker/bin/swarm-next.mjs` | scheduler: shows running/done, enforces concurrency + model-tier caps (`--cap 5 --fable 1 --opus 2`), prints the next spawn prompts |
| `templates/web-project/src/ui/startmenu.js` | default-on start/pause menu (play, levels, controls, options, scores, quit-to-title, on-screen pause button, keyboard + touch), themed via `--menu-*` CSS variables and `createStartMenu(opts)`; `--web --menu none` scaffolds without it (see the game's `docs/MENU.md`) |
| `templates/web-project/src/kits/` | content kits, opt-in via `--web --with kits=a,b` (none by default; `--solo` drops swarm tooling): art-kit, character-kit, audio-kit, fx-kit, docs-kit (see `docs/KITS.md`) |
| `templates/web-project/src/lib/` | gameplay engines copied by `--web`: platformer-physics, hazard-kit, world-gen (+ fairness validator), autopilot-kit; opt-in 3D and genre libs via `--with "libs=..."` / `--libs` (e.g. `fighter2d` + `fighter-cpu` for versus fighters); tests in `test/lib/` (see its README.md) |

## Quick start
```sh
scripts/bootstrap.sh                                  # check prerequisites, smoke-test the factory (--json for agents)
scripts/bootstrap.sh --new ~/src/fun/my-game "My Game"   # ...and scaffold a web game with its own AGENTS.md
```
Or by hand:
```sh
bin/factory new ~/src/fun/my-game "My Game"
cd ~/src/fun/my-game && tools/install_godot.sh && tools/run_tests.sh
# write ARCHITECTURE.md, edit docs/swarm/SWARM.md, then:
TRACKER_ROOT=$PWD node tools/swarm-tracker/bin/swarm-plan.mjs
TRACKER_ROOT=$PWD TRACKER_PORT=4790 node tools/swarm-tracker/dashboard/server.mjs   # http://127.0.0.1:4790/
```
Requires Node 18+, Godot 4.x (downloaded by `install_godot.sh`), Xvfb + a Vulkan GPU for `shot.sh`, Blender for model builders, Python 3 + numpy for audio.

## License
Apache-2.0 (see [LICENSE](LICENSE)). Textures/assets fetched by `fetch_assets.mjs` keep their own CC0 licenses. Asset libraries scaffolded by `library.new` get the same licence for their `tools/library/` code (assets keep their own licences).

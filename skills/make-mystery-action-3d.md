---
name: make-mystery-action-3d
description: Start a Godot 4.7 third-person investigation + action game (detective, noir, Victorian, steampunk, foggy city) from the mystery-action-3d genre: casebook, mystery/v1 case graph, dialog/v1 interviews, look/v1 fog and gaslight environment, demo district.
triggers: [mystery game, detective game, victorian mystery, noir game, investigation game, foggy city, gaslight, sherlock like, clue, deduction, casebook, dialog tree, mystery action 3d]
needs: [Node 22+, Godot 4.7 for headless tests and shots (see docs/GODOT.md)]
outputs: [game repo with the Godot project in game/ (godot-action3d + game/scenes/district_demo.tscn, game/scripts/investigation/casebook.gd, game/scripts/look/look_apply.gd, game/data/{cases,dialog,look}/*.json), tools/run_tests.sh, config/style.json]
model: sonnet
cost: high
capabilities: [project.new, styles.apply, styles.show, godot.test, godot.shot, godot.import-check]
kits: []
---
# make-mystery-action-3d

## When to use
A request for a 3D detective, mystery or noir game: explore a district, examine clue spots, interview witnesses, link clues into deductions,
accuse a suspect, with light brawling and chases. Reference game: `baby-lewis` ("Fog & Gaslight", London 1854). Run `game-router` first when the
request also covers assets, repos and Pages; this skill is the genre-specific part.

## Steps
1. **Scaffold**: `factory new <dir> "<Title>" --genre mystery-action-3d` (no `--web`; the genre's `genre.json` says `engine: "godot"`). You get
   the godot-project layout: `templates/godot-action3d` plus the overlay in `game/`, the `Casebook` autoload in `game/project.godot`, `tools/` at the root, style `victorian-gaslight` and
   `docs/GENRE.md` (= factory `docs/GENRE-MYSTERY-ACTION-3D.md`). Read it first.
2. **Contract** (`ARCHITECTURE.md`): autoloads and signals (`Casebook.clue_added`, `fact_added`, `deduction_made`), the `mystery/v1`,
   `dialog/v1` and `look/v1` formats, folder ownership, asset rules (GLB per prop, Meshy provenance).
3. **Case first**: write `data/cases/<id>.json` (clues, facts, deductions with `requires`/`yields`, accusations, gates). Give every gating fact
   two independent routes. Load it with `Casebook.load_case(...)`.
4. **Dialog**: one `dialog/v1` file per interview; conditions and effects use `clue:` / `fact:` / `item:`; `reveals` writes clues; `present`
   only checks. Lines under 200 characters, period-flavoured but readable.
5. **Look**: tune `data/look/<look>.json` on a GPU host (`godot.shot`) against the preset's verification list (`factory styles show
   victorian-gaslight`). Swap looks by swapping the JSON, not by editing scenes.
6. **Assets**: Meshy prompts end with the preset's `art.settings.meshyLookSuffix`; check every GLB with `godot.import-check`.
7. **Tests**: `tools/install_godot.sh` (or `GODOT_BIN`), then `tools/run_tests.sh` runs `game/tests/run_all.gd` (genre, locomotion, level,
   vfx suites); add case-solvable and dialog-reachable tests under `game/tests/investigation/` as the systems land.

## Gotchas
- Wave 0 ships the skeleton only: clue spots, the deduction board, the dialog player, chase AI and the `mystery.*` / `dialog.*` / `look.*`
  capabilities are later waves. Do not fake them in scene scripts; build them against the data formats.
- The factory-only parity suites (ai3d, animgraph, locomotion parity) are not in game repos; `combat/` and `boss/` tests skip without `FACTORY_SPEC_DIR`.
- Volumetric fog needs a GPU: headless Godot without one cannot verify the look, only that scenes load.
- Keep shadows on the nearest ~12 gas lamps; more costs the frame budget.
- The `Casebook` autoload has no `class_name` (an autoload name and a class name cannot match).

## Verification
`game/project.godot` lists the `Casebook` autoload; `game/data/**/*.json` parse and carry their `schema` tags; `tools/run_tests.sh` is green
(it loads `district_demo.tscn` headless); a GPU screenshot of the demo district shows lamp halos in fog and no pure-black regions.

# Genre: mystery-action-3d

```
factory new <dir> "<Title>" --genre mystery-action-3d     # no --web: this is a Godot genre
cd <dir> && tools/install_godot.sh                         # project-local Godot 4.7 in .tools/ (or set GODOT_BIN)
tools/run_tests.sh                                         # headless: game/tests/run_all.gd (genre, locomotion, level, vfx suites)
```
The first Godot 3D genre starter: a third-person investigation + action game (noir, Victorian, steampunk or modern procedural). The scaffold uses
the godot-project layout: the Godot project is `game/` (the `templates/godot-action3d/` project: locomotion, camera rigs, combat3d, ai3d, VFX,
level loader, their tests, with the overlay `templates/genres/mystery-action-3d/` copied on top), and `tools/` (`run_tests.sh`, `godot.sh`,
`shot.sh`, `install_godot.sh`, all using `--path game`), `docs/`, `config/style.json`, `factory.config.json` and the README sit at the repo root. It applies the style preset `victorian-gaslight` (`config/style.json`, see
`styles/presets/victorian-gaslight/THEMING.md`). Skill: `make-mystery-action-3d`.

**Status: wave-0 skeleton.** The data formats, the casebook autoload, the look applier and a fog-lit demo block are in place. Clue spots,
the deduction board, the dialog player, chase AI, the brawler move set and the `mystery.*` / `dialog.*` / `look.*` capabilities come in later
waves (plan: baby-lewis spec 03 and 10).

## How the genre is wired
`templates/genres/mystery-action-3d/genre.json` is the genre descriptor: `engine: "godot"` routes `project.new` to `scaffoldGodotGenre`
(`factory-core/languages/scaffold.mjs`) instead of the web scaffold; `base` names the Godot project copied into `game/` (default
`templates/godot-action3d`); `exclude` lists base paths not copied (the factory-only parity suites `tests/ai3d`, `tests/animgraph`, their
runners and `tests/locomotion/test_parity.gd` + helpers, which read the factory's `spec/v4/parity/`); `autoload` entries are appended to
`game/project.godot` as an `[autoload]` section; `style`, `doc` and `skill` work as
for the web genres. The descriptor itself is not copied into the game. Web genres keep their built-in entries and still need `--web`;
a Godot genre with `--web`, `--lang` other than gdscript, or web-only options (`--with`, `--kits`, `--libs`, `--menu`, `--solo`) is `BAD_INPUT`.

## What you get (on top of godot-action3d; paths under `game/`)
| Path | Role |
| --- | --- |
| `scenes/district_demo.tscn` | one street block: cobble ground with collision, two `OmniLight3D` gas lamps (`#FFB45A`, 2000 K, energy 1.2, range 8 m, `light_volumetric_fog_energy` 2.5, shadows), a box `FogVolume` bank, a cool low moon, a `PlayerSpawn` marker and a camera. Its `WorldEnvironment` runs `look_apply.gd` |
| `scripts/look/look_apply.gd` | `extends WorldEnvironment`; reads a `look/v1` JSON (`look_path`) and writes background/ambient, volumetric fog, glow levels and blend, tonemap (AgX), SSR, SSAO, SSIL and SDFGI onto the Environment. `static apply_look(env, look)` works from code too |
| `scripts/investigation/casebook.gd` | autoload `Casebook`: clues, facts, items; `add_clue`, `has_clue`, `add_fact`, `has_fact`, `check("fact:x" / "!clue:y")`, `apply(effect)`, `load_case(path)`, `try_deduce(id)`, `can_accuse(id)`, `snapshot()`; signals `clue_added`, `fact_added`, `item_changed`, `deduction_made` |
| `data/look/victorian-gaslight.json` | `look/v1`: palette, fog (density 0.035, river 0.05, anisotropy 0.6, length 64 m), glow (levels 2-5, intensity 0.9, strength 1.1, bloom 0.08, softlight, HDR threshold 0.9, scale 2), tonemap AgX (ACES fallback, white 6), SSR/SSAO/SSIL/SDFGI, gas lamp and moon values, grade, post, DOF |
| `data/cases/demo_case.json` | `mystery/v1` sample: 4 clues, 3 facts, 2 deductions (`requires` clue ids, `yields` a fact), 1 accusation, location gates |
| `data/dialog/demo.dialog.json` | `dialog/v1` sample interview: choices with `if` / `effects` / `present`, `reveals`, `press`, `shot` / `anim` hints, barks |
| `tests/run_all.gd` | replaces the base runner: runs `tests/test_*.gd` plus the `investigation`, `locomotion`, `level` and `vfx` suites. `combat/` and `boss/` need the factory's `spec/v4/examples` (run `res://tests/run_combat.gd` with `FACTORY_SPEC_DIR` set) |
| `tests/investigation/test_mystery.gd` | demo case solvable through the casebook, conditions/effects/signals, dialog parses, look/v1 applied to an Environment, `district_demo.tscn` loads with two lamps, spawn, fog volume and the look applied |
| `../docs/GENRE.md` | this file (repo root) |
| `../factory.config.json` | `{genre, engine: "godot", style}` (repo root) |

The base project's `scenes/main.tscn` stays the main scene; open `game/scenes/district_demo.tscn` for the look.

## Data formats
- **`mystery/v1`** (case graph): `clues{id: {name, source}}`, `facts{id: {name, initial?}}`, `deductions[{id, requires: ["clue:x"|"fact:y"], yields: "fact:z"}]`,
  `accusations[{id, suspect, requires, correct}]`, `gates{locations, npcs}` (fact lists). The casebook consumes it directly.
- **`dialog/v1`**: `speakers`, `start`, `nodes` (line nodes `{speaker, text, next, reveals?, press?, shot?, anim?}` or choice nodes
  `{choices: [{text, next, if?, effects?, present?}]}`), `barks`. Conditions and effects use the same `clue:` / `fact:` / `item:` prefixes as the casebook.
- **`look/v1`**: see `data/look/victorian-gaslight.json`; keys map one-to-one onto Godot `Environment` properties in `look_apply.gd`.
  Schemas (`spec/v4/schemas/{mystery-case,dialog,look}.schema.json`) and validators are later-wave work; until then the factory test checks
  that the files parse, carry their `schema` tag and have no dangling references, and `test_mystery.gd` solves the demo case.

## Extending it
- New look: copy `data/look/victorian-gaslight.json`, change values, point the scene's `WorldEnvironment.look_path` at it.
- New case: add `game/data/cases/<id>.json`, call `Casebook.load_case("res://data/cases/<id>.json")` when the case starts.
- Lamps: keep shadows on the nearest ~12 lamps only; give each a slow ±4 % flicker in script.
- Verify the look on a GPU host (`godot.shot`); headless Godot without a GPU cannot render fog.

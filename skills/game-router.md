---
name: game-router
description: Top-level router for "make me a game" requests. Turns one prompt (genre, hero, cast from sibling games, models, docs, repo, Pages) into an ordered, parallel plan, and routes each step to the right factory skill, capability, kit, tool and build host.
triggers: [make a game, build a game, new game like, game like, remake, fighting game, game with characters, use the glb, sibling games, asset library, github page, publish game, full documentation, game router, route game]
needs: [Node 22+, git, gh (for publishing)]
outputs: [game repo with ARCHITECTURE.md contract, dedicated asset library repo, factory tools/genre prototype, docs + GitHub Pages site, public repo, skill-update suggestions]
model: sonnet
cost: high
capabilities: [guide.route, guide.plan, guide.check, guide.skills, guide.show, styles.recommend, styles.apply, project.new, project.sync, kits.add, anim.inspect, anim.merge, library.index, docs.learnings, fighter.validate, fighter.simulate, remote.run, remote.doctor]
kits: [art-kit, character-kit, audio-kit, fx-kit, docs-kit]
---
# Game router: from one prompt to a shipped game

## When to use
A request names a game to build, usually with a reference genre ("like an old arcade X"), a hero, a cast reused from sibling
games, model files to use, and the full delivery chain (asset library, git, public repo, GitHub Pages, documentation, factory
tooling, skills, build infrastructure). Use this skill first; it decides which other skills run, in what order, and in parallel.

## Steps

### 0. Ground rules (apply to every step)
- **Original content.** A genre and its mechanics are fine; never recreate a specific existing game's names, characters, levels,
  art, music or UI. Use the user's own characters and the sibling games' casts.
- **Contract first, then parallel.** No agent writes game code before `ARCHITECTURE.md` fixes ids, data shapes, the snapshot/event
  API and disjoint file ownership. Agents never commit; the orchestrator commits and pushes.
- **Model tiers.** sonnet for planning, integration, review and each workstream; haiku for searches and mechanical edits; opus only
  for architecture or security work. Keep subagent replies short.
- **Hosts.** Heavy or parallel jobs go to remote builders listed in the git-ignored `~/.config/game-factory/hosts.json`
  (see `docs/REMOTE-BUILDS.md`, `tools/remote/run-remote.mjs`). Never write host names, addresses or home paths into public files.
- Scratch and build output go in `out/` or a disk-backed scratch dir, never a RAM `/tmp`.

### 1. Parse the prompt into a brief
Extract: title, genre and its reference ("like X" -> mechanics only), hero, cast list, model sources, sibling games to mine,
delivery list (library, git, public repo, Pages, docs, factory tools, genre prototype, router skill, infra). Write it at the top
of `ARCHITECTURE.md` as the pitch plus an "original content" note.

### 2. Survey (parallel, haiku/Explore)
- Genre: `factory guide route "<goal>"` and `docs/GENRES.md`. If no family fits, this is a **new genre**: plan step 8.
  Versus fighting games: `make-versus-fighter` (fighter2d engine, `fighter.validate` / `fighter.simulate`, style `fighter-2.5d`).
  Construction-toy studs (a brick has a footprint and quarter-turn yaw): `stud-open-world` and `--libs stud-grid`. Do not send that pitch to `hires-voxel-open-world`. There is no `--genre stud-open-world` flag.
  A construction-toy person from a picture or a sentence: `minifig-character`. A medieval loop and a sword clash with no paid API: `medieval-bed-and-clash`.
  Families with a genre starter (`--genre brawler-2.5d|fighter-2.5d`, table in `docs/GENRES.md`) scaffold playable from step 3.
- Models: `find <games root> -iname '*.glb'`, then `factory anim.inspect --input <glb>` for rig, joints and clips; group files
  that share a rig (`anim.merge` later). Note missing characters: they get new models (step 4).
- Looks and lore: sibling `ARCHITECTURE.md` character sections, `character-library/*/bible.json`, `STORY.md`.
- Reusable code: sibling games' sims, renderers and pose systems (e.g. procedural bone overlays on Mixamo rigs).

### 3. Scaffold and contract (orchestrator)
1. `factory styles recommend "<idea>"`, then `factory new <dir> "<Title>" --web --genre <id>` when a genre starter fits (versus fighter:
   `--genre fighter-2.5d`, brawler: `--genre brawler-2.5d`; playable, with libs, kits, style and vendored engines), else
   `factory new <dir> "<Title>" --web --with "kits=all,libs=3d"` (3D) or plain `--web`.
   `--with` takes several keys (`kits=..,libs=..`, `;`-separated, or repeat `--with`); `--libs a,b` still works.
2. Vendor engines the game needs (three.js: `--genre fighter-2.5d` ships `vendor/three` + the import map; otherwise copy a sibling's).
3. Write `ARCHITECTURE.md`: roster/content ids table, units and world mapping, the pure deterministic sim API, the snapshot and bus
   events, the asset manifest format, the view API, the shell (screens, input, audio), gates, and an ownership table.
4. Commit the scaffold so agents start from a clean base.

### 4. Workstreams (launch together, one message, sonnet each)
| Stream | Owns | Skills |
|---|---|---|
| sim | `src/lib/<genre-lib>.js` (generic), `src/sim`, `src/data`, `src/levels/*.json`, sim tests | `gameplay-3d-core`, `qa-with-bot` |
| assets | `assets/**`, sibling `<game>-assets` library repo, new factory model tools | `find-reuse-assets`, `animated-models`, `export-3d-models`, `asset-library-extraction`, `publish-library` |
| view | `src/render/**`, gallery tool, render tests | `animated-models`, `limb-vfx-level-3d`, `add-fx`, `headless-gpu-screenshots` |
| shell | `src/main.js`, `src/ui`, `src/input`, `src/audio`, `index.html`, `style.css` | `compose-music-sfx`, `verify-web-build` |
| infra | factory remote-build tools, VM profiles (`remote.doctor` to check hosts, `remote.run` for gates) | `setup-tracker`, (swe) `using-local-tool-registry` |
Each brief: what to read, what it owns, what others are writing concurrently, deliverables, the gate to run, "do not commit",
"look at your screenshots" for anything visual, and a 10-15 line reply format.

### 5. Integrate and verify (orchestrator, then a sonnet reviewer)
`npm run verify` (imports lint, tests, level validation, botplay), headless screenshots of menus and gameplay
(`tools/shot.mjs`, `tools/menu-smoke.mjs`), then a fresh-context review of the diff. Fan out the gate across hosts with
`tools/remote/run-remote.mjs --host all --parallel -- npm run verify` (or `remote.doctor`, then `remote.run`). Never weaken a gate to get green.

### 6. Documentation and site
README (pitch, screenshots, controls, roster, build), `docs/` (HOW-TO-PLAY, ARCHITECTURE pointer, FRAME-DATA or level docs,
ASSETS, DEVELOPMENT, LEARNINGS), then `ship-github-pages` + `write-docs-site`: a Pages site with the playable build under `/play/`.

### 7. Repo and publish (ask before the first public push if not already authorized)
`git init` (scaffold does it), commit in logical steps, `gh repo create <owner>/<name> --public --source . --push`, the same for the
asset library repo, enable Pages (Actions workflow or `docs/`), verify the live URL loads and a match starts.

### 8. Capture reuse back into the factory
- New genre: add the generic lib to `templates/web-project/src/lib/`, a spec in `spec/`, capabilities (`<genre>.validate`,
  `<genre>.simulate`) under `factory-core/<genre>/`, a genre skill in `skills/`, a row in `docs/GENRES.md`, and an example in
  `examples/<game>/`.
- New tools (model builders, pose libraries, sync scripts): generalize (no game names, inputs as JSON specs/flags), add under
  `tools/web/3d/` or `tools/`, document in `docs/`, add a test.
- `docs/LEARNINGS-<GAME>.md` with mistakes and fixes; `factory guide.index` to regenerate `skills/INDEX.json` and Claude skills.
- Suggest skill updates to the user (which skill, what changed, why) instead of silently editing global skills.

### 9. Infrastructure
Update VM profiles and build-host tooling only where the game needed something missing (a game-dev VM profile, remote runners).
Report reachability of each host; skip unreachable ones, never retry in a tight loop.

## Gotchas
- Meshy exports one clip per file: merge clips that share a rig before shipping. `anim.inspect` takes `--input <glb>` (not `--file`).
- 40-45 MB Meshy GLBs: shrink embedded textures (`tools/web/3d/glb-shrink-textures.mjs`) before Pages.
- Different rigs (Mixamo, rigify, custom, part-pivot) need a canonical bone map; drive procedural poses through it.
- Parallel agents drift on contracts: run `tools/check-imports.mjs` after integration.

## Verification
The game's `npm run verify` is green on at least one remote host, the Pages URL plays, both repos are public, the factory test suite
passes with the new genre/tool, and `guide.index --check` is clean.

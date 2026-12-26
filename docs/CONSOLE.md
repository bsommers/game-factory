# Game Factory Console

Start with the [handbook](https://github.com/bilGameForge/game-factory-handbook). The console ships in this checkout and needs Node 22 or newer. Run from the factory root, replacing GAME with a game directory. Windows users can run `node bin/gf`.

## See a complete example

```sh
bin/gf design validate --project examples/console
bin/gf status --project examples/console --json
bin/gf serve --project examples/console
```

Open [the dashboard](http://127.0.0.1:8420/). Beacon Run is fictional. Its three events are fixtures. The two missing files and absent builds demonstrate incomplete work. Change the example only in a copy. Press Ctrl+C to stop the server.

## Set up a real project

```sh
bin/gf init "Harbor rescue" --project GAME
bin/gf target add web --project GAME
bin/gf target add retro-gba --project GAME
bin/gf design add place.json --project GAME
bin/gf design add beat.json --project GAME
bin/gf design link beat.signal locatedIn place.tower --project GAME
bin/gf design validate --project GAME
```

Supply these two files in the working directory before running the add commands.

**place.json**
```json
{"id":"place.tower","kind":"place","name":"Lantern room"}
```

**beat.json**
```json
{"id":"beat.signal","kind":"beat","name":"First light"}
```

Commit `design/project.json` with the game. Init refuses an existing file. Edits validate before replacement. Use one writer at a time. For a batch, edit the JSON in your editor and rerun validation. See the [complete example](../examples/console/design/project.json) and [schema and semantic checks](../factory-core/console/design.mjs).

- Version 1 requires game, genres, styles, repos (owner/name), entities, tasks and targets. Use empty arrays before planning. The optional details map is keyed by entity id.
- The entities follow the [game ontology](ONTOLOGY.md). Use `beat` for story branches, `character` for cast, `place` for rooms, `loop` for gameplay, `action` for verbs, `asset` for files and `task` for work. The plan validates links independently of the files on disk.
- Attach arc, act, condition and consequence to a beat. Record character role, voice and relationships. Give a place its mood, encounters and exit. Include loop goal, feedback, progression, recovery, numeric tuning and playtest notes. Use relative `dataAt` paths for longer text, rigs, audio or test evidence.
- Bind task ids to a station and optionally a factory and owner. Room and narrative cycles are fine. Task cycles are rejected. Set a target's factory and station to correlate build status. Use the same ids as the FLX writer.

## Scan and monitor

```sh
umask 077
bin/gf scan --root WORKSPACE --depth 3 --github --checks --json > PRIVATE_REPORT
bin/gf serve --project GAME --inventory PRIVATE_REPORT --port 8420
bin/gf tui --project GAME --inventory PRIVATE_REPORT
bin/gf jobs --project GAME --follow --json
```

Choose a report location outside version control. The scanner defaults to the src directory under your home directory. Git reads local refs without fetching. The optional authenticated gh scan lists up to 1,000 repos per owner and stops at the limit. Default owners are bilGameForge and bsommers. Repeat `--owner` to override them. `--checks` gets the default commit's status rollup. The report includes counts, never issue bodies. Pass `--project GAME` when scanning to include linked repos.

The scanner considers names, descriptions, topics, local manifests and project markers. Set `.gamefactory.json` to `{"include":true}` or `{"include":false}` at a project root to override discovery. Matches use GitHub origin names, with separate rows for duplicate checkouts. Unverified means no matching remote in this scan. Remote-only means no observed checkout within scope. A missing upstream or failed Git inspection yields unknown counts. Refresh the report and restart the viewer after changes to inventory.

The browser and terminal reread the same snapshot every two seconds. Use the arrow keys to change view and scroll in the terminal, q to quit. By default the browser exposes only GET resources and `/api/status` on loopback. To view from another trusted device use an authenticated SSH tunnel, e.g. `ssh -N -L 8420:127.0.0.1:8420 USER@WORKSTATION`, then open the same local URL there.

## Bring in production events

Use the [Lines CLI](https://github.com/bilGameForge/game-factory-lines) on PATH. Run an adapter for each relevant source into a fresh staging directory. Inspect and validate output before copying a new writer file into GAME/.flx/events. Never replace a writer's live log.

```sh
flx adapt tracker GAME/.tracker --factory beacon --out STAGING
flx adapt game-pipeline GAME/build --factory beacon --out STAGING
flx adapt audio-build REPORT --factory beacon --out STAGING
flx validate STAGING
```

Read-only feed limits are 32 writers, the last 128 KiB each and 100 displayed events. Jobs follow emits changed snapshots, deduplicated by event id. Unknown and ambiguous station matches need investigation. The console is a recent activity view. Validate the full stream and run `flx project GAME` before retries. The asset view checks presence and flags newer linked files as possible stale inputs, without inferring build correctness from timestamps.

## Build and launch

```sh
bin/gf target list --project GAME
bin/gf build --project GAME --target all --builder ABSOLUTE_PATH
bin/gf run --project GAME --target retro-gba --profile dev
```

Build and run preview by default. Append `--execute` only after checking the executable, scope, cost and rights to the artifact. A trusted builder receives the target id and absolute plan path as two arguments in the project directory. It owns export presets, tool invocation, cost approval and packaging. It must exit zero and produce the named artifact. For a controlled test use a scratch build directory. The console does not prove that an old output was rebuilt.

Profiles cover web, iOS, Android, iPad, Android tablet, Windows, macOS, Linux, NES, SNES, GB, GBC, GBA, Genesis, N64, PS1, PS2 and Dreamcast. Use `gf --help` for ids. Retro defaults are example project budgets. Confirm them for the actual hardware, mapper and media. A limit covers **one file**. Choose the final package to check delivery size. RAM, VRAM, runtime performance, controls, signing and asset presets are planning constraints requiring separate evidence.

Run accepts named emulator profiles, picks a known binary from trusted PATH directories or accepts an operator's absolute `--executable`. It passes only the absolute artifact path and waits for exit. Missing, empty and over-budget artifacts block launch. At the warning threshold the CLI reports a warning. No downloaded emulators, firmware, shell fragments or project-supplied command flags are involved.

## Automation

Use `bin/factory call design.validate '{"plan":...}' --json` with an actual inline plan, HTTP POST to `/api/design.validate` on the separate factory service, or MCP `design_validate`. A valid call can report an invalid plan. Inspect `data.valid` and `data.errors`. The optional dashboard controls use a separate authenticated endpoint. Run `node --test test/console.test.mjs` for focused tests.

## Live controls

From the repository root, start a private offline demo on Unix.

```sh
demo=$(mktemp -d)
cp -R examples/console "$demo/game"
bin/gf serve --project "$demo/game" --control-file "$demo/operator.key" \
  --builder "$PWD/examples/console-demo.mjs" --worker "$PWD/examples/console-demo.mjs" \
  --allow-job web --allow-job task.validate
```

Open the generated key file privately and paste it into Unlock controls. Use Edit entry for names, summaries and tags or Edit plan for full JSON. Save checks the schema and revision. Copy unsaved changes before reopening a conflicting edit. Dispatch validation from Work queue and build a design review at `build/web/index.html` from Platform matrix. Lock clears the browser token. Stop the server to end the session.

For real jobs provide trusted absolute executables. A worker gets the task ID and absolute plan path in the project directory. A builder receives the target ID instead of the task ID. Restrict IDs with repeated `--allow-job` flags. Without a list all applicable plan IDs are eligible. Only one job runs at once. Cancel signals the direct child. Wrappers must manage descendants, enforce approvals and cost limits, and treat every plan value as untrusted data. History is local to this process.

Register a trusted emulator with `--emulator mgba=/absolute/path/to/mgba` and select Watch on an existing artifact. For CLI watch use `bin/gf run --project GAME --target retro-gba --profile dev --execute --watch --executable /absolute/path/to/mgba`. Set factory and station on the target for external FLX completion events. A successful matching build with a changed, nonempty artifact within budget triggers a restart of the session's child. Publish artifacts atomically before reporting success. Failed builds keep the current process. Reload loses unsaved emulator state.

## Bootstrap with bgf

Use Node 22+ on Unix. Clone game-factory and game-factory-handbook side by side or set BGF_HANDBOOK to the handbook root. Read its README and AGENTS first. From the Factory root run the following with a user bin directory on PATH.

```sh
mkdir -p ~/.local/bin
ln -s "$PWD/bin/bgf" ~/.local/bin/bgf
bgf ./existing-game --status
bgf ./existing-game --port 8421
# Alternatively, use authenticated GitHub CLI for a private shallow clone
bgf OWNER/REPO
bgf https://github.com/OWNER/REPO --plan
```

Existing paths take precedence. Prefix relative paths with ./ to prevent a missing directory being interpreted as GitHub coordinates. Remote clones are reused without automatic pulls. Read the source path in --status and refresh the clone yourself when appropriate.

The listener prints its loopback URL, key filename and private plan path. Open Assets for live source timestamps and asset index counts, Pipeline for FLX and Repositories to check the observed checkout. The source stays untouched. The observer reads named files and bounded events on requests. It never installs dependencies or runs source scripts. A game design/project.json seeds the private plan once. If absent, start with a validation task. Keep private state (default ~/.local/state/bgf, override BGF_HOME) outside the game. Reopening the same canonical path retains edits. Review and reconcile changes with the game owner before copying anything back.

Unlock with the private key and use Edit plan to add tasks and owners. Dispatch task.validate in Work queue or run `bgf ./existing-game --dispatch task.validate` for an independent offline check. A custom `--worker /absolute/path --allow-job task.id` replaces the default worker. It receives the task ID and private plan path with the private workspace as its working directory. Use trusted wrappers that enforce cost and approval policy. CLI dispatch has its own process and history. Avoid concurrent dispatch against the same resource.

### Scaffold a new repository

```sh
bgf new ./lantern "Lantern"
bgf new ./lantern-3d "Lantern 3D" --godot
bgf ./lantern
```

The parent must exist and the destination must be new. Factory initializes local Git and generates the native layout (web src/ and test/ or Godot game/ and game/tests/), docs/GAME-PLAN.md, spec/README.md, assets/README.md and design/project.json. No remote is created. Use factory new directly for genre, language or kit options.

### Shared characters and stories

Clone [game-universe](https://github.com/bilGameForge/game-universe) beside Factory or set BGF_UNIVERSE to its trusted checkout. With Python 3.10+, use `bgf universe init --root WORKSPACE` once, then `bgf universe serve` to browse privately on port 8422. Start empty by omitting the root. Add packs with `bgf universe add --import FILE`. Run `bgf universe refresh` after source changes and `bgf universe check` before handoff. This reads game sources separately from private console drafts. Coordinate canon edits with the game owner.

The bgf observer polls every two seconds while running. It exposes checkpoint status, game plan headings, sprite names and poses, and watched file timestamps to local viewers. Assets checks the first 250 indexed paths in assets/index.json. Only FLX events populate Pipeline. A polling timestamp confirms dashboard connectivity. A checkpoint is the author's last recorded status and can be stale. No agent session or terminal is monitored.

## Flow map and reporting

Choose Flow map, then Level, Story or Task. Select nodes to inspect them and follow their links. Drag nodes, nudge with arrow keys, pan the canvas, zoom, Fit or Reset layout. Layout coordinates stay in the browser. Play previews the first unvisited branch and stops at a dead end. Playback never launches jobs or changes game data.

For private plans, connect places with leadsTo, beats with nextBeat and tasks with requires (dependency first). The source observer also recognizes literal id/name/bg scene rows in the SCENES array in src/levels/scenes.js, numbered four-column chapter rows and numbered bold milestones under Milestones in docs/GAME-PLAN.md. These use document order. Proposals convey no execution state. No project code is evaluated. The local listener exposes those excerpts and watched filenames to local users.

The bgf process polls even when the browser closes. It checks selected src, test, levels and levels/drafts directories (up to 200 JS, TS or JSON files), plus the overview inputs. File events are sampled metadata changes. The observer records a baseline on startup and batches large changes. Dispatch events report actual worker starts and outcomes. To report your own task explicitly from a separate terminal, use the same source path and BGF_HOME.

```sh
bgf ./game --report task.art --state running
bgf ./game --report task.art --state succeeded
```

Report only observed states. Use queued, running, blocked, succeeded, failed or cancelled. Use a matching task ID to update an unbound or unknown private task. These self-reports have no execution authority. Pipeline merges recent source FLX with private FLX under the private plan directory in .flx/events/bgf.jsonl. It shows up to 100 events. Keep logs private. The reader is bounded, but the append-only log grows over time. Archive it with the observer stopped.

# Learnings from Mams Club: Ned the Pharmacist

A 2.5D brawler built by a parallel agent swarm (11 modules: sim, render-ui, audio, levels, lore-docs, 5 art modules, this factory) on a zero-dependency web stack. This file is the distilled, game-agnostic part of every agent report. The reusable code it produced is `brawler25d`, `view25d`, `vec-toon` and `biped-rig` in `src/lib` and the `--genre brawler-2.5d` overlay (docs/GENRE-BRAWLER-25D.md).

## Architecture and coordination
- **A binding contract beats good intentions.** One ARCHITECTURE.md (projection, snapshot shape, bus events, pose names, file ownership) let 11 agents build in parallel with almost no integration bugs. Fix shared names early and tell agents to code against the contract with fallbacks, because other modules are half-written while they work.
- **Disjoint file ownership**: agents may only edit their own files and write "Requests" for the rest. Stale requests (the sim emitting bus events AND `snapshot.fx`, so the renderer doubled effects) are the main residual bug class: pick ONE channel (events or snapshot fx) in the contract.
- **Sim is pure; render is a function of `snapshot()`.** Snapshot-only renderers and bots meant the sim could be swapped (a stub sim existed for days) without touching either. Keep extra snapshot fields additive.
- **Level data drives everything**: waves, props, pickups in JSON; one generated `levels/index.js` (re-run the generator after editing any JSON, a test fails when stale). Do not let a generated header contain `/*` (it broke the import linter's comment stripper).
- A new level shape needs its own branch in difficulty/size transforms. Legacy shapes stay untouched.

## Simulation (brawler25d)
- **Fixed step, seeded rng on a plain `{s}`, plain-data state**: `structuredClone(game)` is how the bot looks ahead, and determinism tests are trivial.
- **Attack tokens + surround slots** make a crowd readable and fair: at most 2 foes attack at once, the rest circle on assigned slots. This one mechanism did more for feel than any stat tuning.
- **Depth-tolerant hit boxes**: facing + reach + a |dz| tolerance (about 18-24 px) is what makes lane combat feel right. Charging attacks lock their lane at windup start, so a 40 px lane change dodges.
- **Camera lock + GO**: lock at wave start, unlock on clear, show GO until the camera has advanced about 260 px. Limit camera follow speed (700 px/s) or unlock snaps the screen by hundreds of px.
- **Input**: the sim must edge-detect the attack button and buffer presses (0.18 s); a bot then just alternates press/release each call.
- **Dialogue/outro/intro freeze play**; set the win outcome only after the outro finishes.
- Level length must exceed the last wave trigger plus one screen (camera max = length - viewW), or the final wave never triggers and boss lock windows are too short.
- Tune bosses by botplay time, not by feel: bosses first made the longest level 172 of 180 s; scaling boss hp by 0.78 fixed it.

## Bots and balance
- `botplay.mjs --level <id> --seeds 1,2,3,4,5` per level is the gate (>= 80 %); only medium is required, hard/insane may be unbeatable by a bot.
- Skill 0 (a bot that never fights) must NOT clear: that is the proof the level has teeth. Skill 1 clears, skill 2 strong.
- The bot reads `snapshot()` only; it picks the nearest foe, aligns the lane (|dz| < 12), faces by a tiny dx, then alternates attack.

## Rendering and art
- **One projection module** (`view25d`): world x/z/y to screen, `depthScale` 0.78 back to 1.0 front, perspective about screen centre. Renderer and every stage use it; no stage re-derives it.
- Draw order: back-to-front by z; characters at `ACTOR_SCALE` 1.3 and props 1.15 on top of depth scale, positions untouched. Soft shadows, render-only hit-stop, shake and hit-flash (CSS `brightness` filter) are cheap and sell the hits.
- **Every draw in try/catch**: a broken art module must never kill the frame (expose the last error on `globalThis.__xError`, rethrow under a STRICT flag in tests).
- **Mock-context smoke test** (a Proxy ctx that counts calls) catches NaN and throws for every character/stage/prop in milliseconds, before any screenshot. Count shapes as fill+stroke/2.
- Rig mistakes seen: hip joint offset (feet below ground), a cape drawn under the torso, a quadruped body drawn at the feet instead of the body centre, necks that read as bones. Use a recording ctx to verify placement numerically; gallery cells are narrow and neighbours overlap.
- Share one biped rig (`bipedPose`) so every humanoid animates with the same timing; characters are drawn facing +x and the renderer mirrors.
- Sprite sheets are an override hook (`SHEET_IDS` / `?sheets=`) fetched only for listed ids, to avoid 404 spam. Vector to sheet: tools/vector-sheet.mjs; GLB to sheet: tools/model-to-sheet.mjs.
- **pixel16 mode**: draw into a 384x216 offscreen canvas and upscale with `imageSmoothingEnabled = false`; palette-limited sprites at integer coordinates, no AA or gradients; discrete animation frames (4-frame walk, 3-frame attacks). The sim, levels, audio and HUD are shared.
- Stages: parallax layers scroll at `s < 1` via `screenXAt`; a level-end set piece only shows if the `length` passed to the stage is accurate; banner/foreground text must not repeat the back-wall sign; check overlaps (truck wheels hidden by the floor fill, banner over a sign) with one screenshot each.

## Audio
- Deterministic generated music (seeded) keeps songs reproducible; assert bars sum to the step count (the parser throws).
- Queued drum voices need a per-pass gain node disconnected on stop, or they cannot be silenced.
- Contract events: `level-start{levelId,music}`, `assist{id}`; call `audio.unlock()` on the first key/tap; menu calls `setMusic('title')`, `setVolume`, `mute`.

## UI / menu
- Fake-DOM tests: gradients and DOM calls may return undefined; guard `getContext`, `createLinearGradient`, `addEventListener`. Menus that capture arrays at creation must be mutated in place.
- Use `e.code` for movement keys (layout independent); keep the touch layout in CSS with a letterboxed 16:9 canvas.

## Docs and lore
- A lore validator (one role value per character; dual-role characters are marked boss) and a how-to-play written from the architecture (not from memory) kept docs honest. Do not tell users to `npm install` in a zero-dependency game. Keep one source of truth for the port.

## Tooling and workflow
- **Offload heavy commands** (screenshots, sweeps, the full suite) with `tools/remote/rexec.sh --slot <id> -- bash -c '...'` (wrap compound commands; rexec does not sync `.git` or `.claude/`, so checks that depend on them fail remotely and must be judged locally). The remote host may not have your /datanapps: use `SCRATCH=out/scratch` and write outputs under `out/` so they are pulled back. `--local-fallback` when the host is down. `tools/remote/ragent.sh` runs whole headless agents remotely (docs/REMOTE.md).
- Never spawnSync a child that needs the parent's event loop (headless Chrome against a Node static server froze it): use async spawn.
- Validate ssh/host strings (must start alphanumeric) before putting them on a command line.
- Checkpoints (`docs/swarm/progress/<id>.md`) and tracker events let a fresh agent resume after a usage limit; stamp times with `date -u`.
- Skills: after adding one, regenerate `skills/INDEX.json` (`writeGenerated()`); over-broad trigger words steal other skills' routes.
- Several agents committing to one repo: give each its own branch/worktree and never touch the main checkout.
- Re-screenshot after every visual fix: three agents shipped fixes they never looked at again.

## Second harvest
Four more pieces came out of the shipped game. They are now in the factory: `src/ui/fit.js`, the upgraded `src/ui/touch.js`, `bossCameraStep` in `brawler25d.js`, `tools/record-demo.mjs`, and `--stamps` / `--supersample` in `tools/model-to-sheet.mjs` (docs/GENRE-BRAWLER-25D.md).

### Responsive
- Fit the canvas from the visual viewport minus the safe-area insets, not from `innerWidth`: phones with notches and dynamic toolbars lie about both. Coalesce resize, orientationchange and visualViewport events through one rAF.
- Keep logical units in the draw code and let the renderer own the backing store (`setTransform(backW/logical.w, ...)`). Letting CSS stretch a fixed 1280x720 canvas is blurry on 4K and wasteful on phones; capping the store at 3840x2160 keeps big screens affordable.
- Touch buttons need to be shown by input history (touch last = show, keyboard or mouse last = hide), not by `'ontouchstart' in window`: iPads with keyboards and laptops with touchscreens both break that test.
- A letterbox gutter of 90 CSS px or more is free real estate for the thumbs: put the action column there, opaque. Without it, overlay buttons need ~0.55 opacity or they hide the playfield.
- Portrait phones get a "turn your phone" hint with a "Play anyway" escape; menus scale with the frame (`menuFit`) and only scroll as a last resort.

### Boss framing
- A locked arena that never moves makes a boss fight feel cramped: slide the locked window toward the hero/boss midpoint, bounded (about 260 px), speed-limited and clamped to the level bounds. It stays deterministic, so botplay and the bot's look-ahead clones are unaffected.
- Keep the boss a margin (about 110 px) inside the frame so knockdowns never fling it off screen, but not during its entrance, or it pops in at the edge. A boss that has not entered yet should pull the view toward the entrance.

### Demo video
- Games run on rAF with no frame-step hook, so capture is realtime. Skip boring lead-ins with `@start` offsets (waited on the game's own clock `window.__game.t`, not wall time) instead of recording and cutting.
- Record segments in parallel with `--jobs N`, one Chrome (own profile) per job; a 10-segment reel drops from the sum of the segments to roughly the longest.
- Temp frames and profiles go under the project's `out/`, never `/tmp`; remove them in a `finally`.

### Badge lettering and small details
- Render sprite sheets at 2x, then halve (`--supersample 2`): single-pass renders alias thin lines and 1-2 px features.
- Small text does not survive downscaling. Paint it as a pixel-snapped bitmap stamp on the final sheet pixels after the downscale (`--stamps`), at least 6 px tall, with a limited palette and 1 px outline; never let a resampler touch it.

### Reference art with someone else's marks
- Do not blur brand marks in reference renders: a blur reads as a smudge and still leaves the shape. Relabel instead: repaint the area (header/footer strips as rounded rects, a feathered gradient patch for fabric) and letter your own name over it. `tools/web/relabel-art.mjs` does this from a JSON spec.
- ImageMagick traps: settings inside `( )` leak into the rest of the command unless you pass `-respect-parentheses`. To centre text, draw it in a fixed-size transparent box with `-gravity center`, then composite the box at its top-left corner; annotating the whole image with a gravity does not centre it in the area you want.
- Random noise (grain) makes output differ run to run: seed it (`-seed N` before `+noise`) or skip noise, so the art can be regenerated and diffed.
- Sample the patch colour from the image edges (small crop, resize to 1x1) rather than hard-coding it, and feather the mask so the patch has no hard border.

### Boss edge-pinning and the bot standoff
- A boss clamped to a keep-in-frame line (about 80 % of the frame) looks stuck when knockback or the hero pushes it there. Fix: when it reaches the line it latches a retreat and walks back to a home line (about 70 %), then resumes (`bossHomeStep`).
- The bot made it worse by walking past the boss to "approach" it, shoving it into the edge. In a locked boss fight stand on the screen-centre side of the boss at reach distance (`bossStandoffX` / `bossStandoffDx`). Assert both in a sim test: the fraction of ticks the boss is pinned and the fraction the bot stands past the boss must both be small.
- Pixel styles that draw bosses from small shared sprites may need a per-style, per-boss draw scale (about 1.25-1.6x) so the boss still reads as a boss; toon art does not. Keep hit boxes and the frame margin consistent with what is drawn.

### Flaky tests under shared-machine load
- Tests that race the clock (timeouts around child processes, Chrome start-up, wall-clock waits, ports) pass alone and fail when several agents share one machine. Wait on a condition (the game's own clock, a ready line, a file) instead of a fixed sleep; give process-spawning tests generous timeouts; use ephemeral ports and per-test temp dirs; keep sim tests on the fixed-step clock so they never depend on wall time.
- When a test fails only in the full run, re-run that file alone before calling it a regression, then fix the wait rather than retrying blindly. Never loosen a gate to hide it.

### CI on Windows and macOS
- Build file URLs and paths with `fileURLToPath` / `pathToFileURL` and `path.join`; never slice `import.meta.url` by hand (a leading `/C:` breaks on Windows).
- Spawn `process.execPath` with argument arrays (no shell strings); CRLF checkouts change file bytes, so compare text after normalising `\r\n`.
- Optional external tools (ImageMagick, ffmpeg, Chrome) may be missing on hosted runners: tests that need them must skip with a stated reason, not fail.
- Windows exe and macOS app smoke tests need real machines or VMs (docs/REMOTE-BUILDS.md); hosted CI covers the sim, tooling and web build.
